// Модель мира World Soup: нации, территории, колода карт, религии, происхождения, форты.
import { BALANCE, DEFAULT_SETTINGS } from '../config/balance.js';
import {
  NATION_NAMES, CARDS, CARD_MAP, TRAITS, TRAIT_MAP, FORT_NAMES, MARKER_NAMES,
  MIGRATION_CARD, LEADER_NAMES, LANGUAGES_FOR_NAMES,
} from '../config/content.js';
import { RNG, randomSeed } from './rng.js';
import * as Mechanics from './mechanics.js';
import { ensureRegionalNames, pickLeaderIdentity } from './leaderNames.js';
import { hexToRgb, rgbToHex, hslToRgb, rgbToHsl, randomVividColor } from './colors.js';

function bytesToB64(bytes) {
  if (typeof btoa === 'function') {
    let s = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(s);
  }
  return Buffer.from(bytes).toString('base64');
}
function b64ToBytes(b64) {
  if (typeof atob === 'function') {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}
// structuredClone быстрее JSON-цикла и сохраняет Infinity/undefined; запасной путь — JSON (старые движки).
const _hasStructuredClone = typeof structuredClone === 'function';
function deepClone(o) {
  if (_hasStructuredClone) { try { return structuredClone(o); } catch { /* fallthrough */ } }
  return JSON.parse(JSON.stringify(o));
}

// Сжатие владельца клеток (RLE: пары [id, повторений]) для лёгких снимков «Машины времени».
function encodeOwnerRle(owner) {
  const pairs = [];
  let cur = owner[0] | 0, cnt = 0;
  for (let i = 0; i < owner.length; i++) {
    const v = owner[i] | 0;
    if (v === cur) { cnt++; }
    else { pairs.push(cur, cnt); cur = v; cnt = 1; }
  }
  if (cnt) pairs.push(cur, cnt);
  const arr = new Uint32Array(pairs);
  return bytesToB64(new Uint8Array(arr.buffer));
}
function decodeOwnerRle(b64, length) {
  const out = new Uint16Array(length);
  if (!b64) return out;
  const bytes = b64ToBytes(b64);
  const pairs = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >>> 2);
  let pos = 0;
  for (let i = 0; i + 1 < pairs.length && pos < length; i += 2) {
    const v = pairs[i] & 0xFFFF, n = Math.min(pairs[i + 1], length - pos);
    if (v) out.fill(v, pos, pos + n);
    pos += n;
  }
  return out;
}
export class World {
  constructor(mapData, settings = null, seed = randomSeed()) {
    this.rng = new RNG(seed);
    this.seed = seed;
    this.settings = settings || DEFAULT_SETTINGS();
    this.loadMap(mapData);
    // Региональные имена правителей (задача 12): прогреваем sync-кэш реестра карты.
    try { ensureRegionalNames(this).catch(() => null); } catch { /* ignore */ }

    this.nations = {};
    this.deadNations = [];
    this.origins = {};
    this.faiths = {};
    this.forts = [];
    this.markers = [];
    this.nextIds = { nation: 1, origin: 1, faith: 1, fort: 1, marker: 1 };

    this.owner = new Uint16Array(this.gridW * this.gridH);
    this.selectedNationId = null;
    this.epoch = null;
    this.freeDraw = false;
    this.turnNumber = 1;
    this.turn = { cardId: null, phase: 'offer', budget: 0, budgetMax: 0, action: null };
    this.notices = [];
    // Задача 13: смены правителей за последний завершённый ход (для интерфейса/тестов).
    this.lastLeaderChanges = [];
    this._markSet = new Set();
    this._stroke = null;
    this._demandRecalc = true;
    // Летопись мира (заполняется обёрткой в main.js; в старых сейвах null).
    this.chronicle = null;
    // «Праздник урожая»: рост наций за ход и бонус к запасу кисти следующего хода.
    this.turnGrowth = {};   // nationId -> клеток освоено в текущем ходу
    this.lastGrowth = null; // { turn, cells: { nationId: клеток } } — итог прошлого завершённого хода
    this.harvestBonus = null; // { nationId, pct, turn } — бонус для нации, действует в ходу turn+1
    // «Сжечь карту» (п. 65): бонус к запасу кисти следующего хода после пропуска карты.
    this.burnBonus = null; // { pct, turn }
    // Эпоха: сколько ходов осталось до автозавершения (0 — бессрочно).
    this.epochTurnsLeft = 0;
    // Колода эпохи (п. 71): какие карты уже выпадали в текущей эпохе.
    this.epochState = null; // { key, played: { cardId: count } }
    // «Без повторов подряд» (п. 70): последняя предложенная карта.
    this.lastOffer = null;
    // «Машина времени» (п. 4): снимки мира перед завершёнными ходами.
    this.timeTravel = { snaps: [] };
    // Приоритет B (разделы 2–3): пакты, сезон, пробуждение, счётчик пактов.
    this.pacts = [];        // 39: [{id, type:'border'|'trade', a, b, sinceTurn, untilTurn}]
    this.nextPacts = 0;
    this.season = null;     // 33: {id, ru, desc, sinceTurn, untilTurn}
    this._nextSeasonTurn = 1;
    this.lastAwaken = null; // 23: {nationId, x, y, cells, turn} — для анимации «искра»
    // Волна 3 (P2): эпидемии, чудеса света, «погода супа».
    this.epidemics = [];    // 35: [{id, x, y, nationId, turnsLeft, radius}]
    this.wonders = [];      // 37: [{id, wonderId, ru, icon, nationId, x, y, turn}]
    this.worldEvent = null; // 34: {id, ru, desc, sinceTurn, untilTurn}
    this._nextEventTurn = 1;
    this._timeTravelDirty = false;
  }

  loadMap(mapData) {
    this.map = mapData;
    this.mapId = mapData.id;
    this.mapTitle = mapData.title;
    this.width = mapData.width;
    this.height = mapData.height;
    this.gridW = mapData.gridW;
    this.gridH = mapData.gridH;
    this.polygons = mapData.polygons || [];
    this.labels = mapData.labels || [];
    this.projection = mapData.projection || 'local';
    this.bbox = mapData.bbox || null;
    this.terrain = mapData.terrain || null;
    this.rivers = mapData.rivers || [];
    this.lakes = mapData.lakes || [];
    this.assetBase = mapData.assetBase || '';
    const n = this.gridW * this.gridH;
    this.biomes = new Uint8Array(n);
    const s = mapData.biomes || '';
    for (let i = 0; i < n; i++) this.biomes[i] = (s.charCodeAt(i) || 48) - 48;
    this.land = new Uint8Array(n);
    for (let i = 0; i < n; i++) this.land[i] = this.biomes[i] > 0 ? 1 : 0;
    this.cellW = this.width / this.gridW;
    this.cellH = this.height / this.gridH;
  }

  // ------------------------------------------------------------- notifications
  notify(text, kind = 'info') {
    this.notices.push({ text, kind, turn: this.turnNumber });
    if (this.notices.length > 60) this.notices.shift();
  }

  // ------------------------------------------------------------- grid helpers
  cellOfWorld(wx, wy) {
    const gx = Math.floor(wx / this.cellW);
    const gy = Math.floor(wy / this.cellH);
    if (gx < 0 || gy < 0 || gx >= this.gridW || gy >= this.gridH) return -1;
    return gy * this.gridW + gx;
  }
  cellCenter(idx) {
    const gy = (idx / this.gridW) | 0;
    const gx = idx - gy * this.gridW;
    return { x: (gx + 0.5) * this.cellW, y: (gy + 0.5) * this.cellH };
  }
  ownerAtWorld(wx, wy) {
    const idx = this.cellOfWorld(wx, wy);
    return idx < 0 ? 0 : this.owner[idx];
  }
  // Индексы клеток, чьи центры лежат в радиусе radiusWorld от точки (wx, wy).
  cellsInRadius(wx, wy, radiusWorld) {
    const out = [];
    const rCellsX = Math.ceil(radiusWorld / this.cellW) + 1;
    const rCellsY = Math.ceil(radiusWorld / this.cellH) + 1;
    const cgx = Math.floor(wx / this.cellW), cgy = Math.floor(wy / this.cellH);
    const r2 = radiusWorld * radiusWorld;
    for (let gy = Math.max(0, cgy - rCellsY); gy <= Math.min(this.gridH - 1, cgy + rCellsY); gy++) {
      for (let gx = Math.max(0, cgx - rCellsX); gx <= Math.min(this.gridW - 1, cgx + rCellsX); gx++) {
        const dx = (gx + 0.5) * this.cellW - wx, dy = (gy + 0.5) * this.cellH - wy;
        if (dx * dx + dy * dy <= r2) out.push(gy * this.gridW + gx);
      }
    }
    return out;
  }
  get activeNationIds() {
    return Object.keys(this.nations).map(Number);
  }
  getNation(id) { return this.nations[id] || null; }
  selectedNation() { return this.nations[this.selectedNationId] || null; }

  // ------------------------------------------------------------- names & colors
  randomColor() {
    const used = [];
    for (const n of Object.values(this.nations)) used.push(rgbToHsl(...hexToRgb(n.color))[0]);
    for (const o of Object.values(this.origins)) used.push(rgbToHsl(...hexToRgb(o.color))[0]);
    return randomVividColor(this.rng, used).hex;
  }

  randomNationName(excludeName = null) {
    const taken = new Set();
    for (const n of Object.values(this.nations)) {
      if (n.name && n.name !== excludeName) taken.add(n.name.toLowerCase());
    }
    for (const d of this.deadNations) {
      if (d.name && d.name !== excludeName) taken.add(d.name.toLowerCase());
    }
    for (let tries = 0; tries < 80; tries++) {
      const base = this.rng.pick(NATION_NAMES);
      if (!taken.has(base.toLowerCase())) return base;
      const variants = ['New ' + base, base + ' II', base + ' III', 'Greater ' + base, 'Little ' + base];
      const v = this.rng.pick(variants);
      if (!taken.has(v.toLowerCase())) return v;
    }
    return this.rng.pick(NATION_NAMES) + ' ' + this.rng.int(2, 99);
  }

  randomLeaderName(target = null) {
    try {
      const id = pickLeaderIdentity(this, target, {});
      if (id && id.name) return id.name;
    } catch { /* fallback */ }
    return Mechanics.pickLeaderName(this);
  }

  randomFortName() {
    const lang = Mechanics.pickFortLanguage(this);
    const list = FORT_NAMES[lang];
    const base = this.rng.pick(list);
    const taken = new Set(this.forts.map(f => f.name));
    if (!taken.has(base)) return base;
    return base + ' ' + this.rng.pick(['Keep', 'Hall', 'Hold', 'Gate', 'Watch']);
  }

  randomMarkerName() {
    const custom = Mechanics.pickMarkerName(this);
    if (custom) return custom;
    const base = this.rng.pick(MARKER_NAMES);
    const taken = new Set(this.markers.map(m => m.name));
    if (!taken.has(base)) return base;
    return base + ' ' + this.rng.int(2, 99);
  }

  // ------------------------------------------------------------- origins / faiths / leaders
  // Происхождение: 'self' — своё (нация основана сама), 'from' — от страны-родителя (после раскола).
  createOrigin({ name = null, color = null, kind = 'self', parentNationId = null, parentName = '' } = {}) {
    const id = this.nextIds.origin++;
    const k = kind === 'from' ? 'from' : 'self';
    const baseName = k === 'from'
      ? (parentName || 'Происхождение')
      : (name || `Происхождение ${id}`);
    let finalName = name || baseName;
    if (!name) {
      const used = new Set(Object.values(this.origins).map(o => o.name.toLowerCase()));
      let n = 2;
      while (used.has(finalName.toLowerCase())) {
        finalName = `${baseName} ${['II', 'III', 'IV', 'V', 'VI'][Math.min(4, n - 2)] || n}`;
        n++;
      }
    }
    const origin = {
      id,
      name: finalName,
      color: color || this.randomColor(),
      kind: k,
      parentNationId: k === 'from' ? (parentNationId ?? null) : null,
      parentName: k === 'from' ? (parentName || '') : '',
      notes: '',
    };
    this.origins[id] = origin;
    return origin;
  }

  // Происхождение «от страны»: одно на родителя (общее для всех его расколов).
  // Цепочка поднимается к корню: если страна-родитель сама произошла от другой страны
  // (персы → османы → месопотамия), то ребёнок получает корневое происхождение («от персов»).
  originFromNation(parent) {
    if (!parent) return this.createOrigin();
    const parentOrigin = parent.originId ? this.origins[parent.originId] : null;
    if (parentOrigin && parentOrigin.kind === 'from') return this._rootOrigin(parentOrigin);
    const existing = Object.values(this.origins).find(o => o.kind === 'from' && o.parentNationId === parent.id);
    if (existing) return existing;
    return this.createOrigin({
      name: parent.name, color: parent.color, kind: 'from',
      parentNationId: parent.id, parentName: parent.name,
    });
  }

  // Корневое происхождение цепочки «от страны»: идём по parentNationId, пока родитель
  // сам имеет происхождение «от страны»; останавливаемся на стране со «своим» происхождением.
  _rootOrigin(o) {
    const seen = new Set();
    let cur = o;
    while (cur && cur.kind === 'from' && cur.parentNationId != null && !seen.has(cur.id)) {
      seen.add(cur.id);
      const p = this.nations[cur.parentNationId] || this.deadNations.find(d => d.id === cur.parentNationId);
      const po = p && p.originId != null ? this.origins[p.originId] : null;
      if (!po || po.kind !== 'from' || seen.has(po.id)) break;
      cur = po;
    }
    return cur || o;
  }

  createFaith({ name, color, foundedBy = null }) {
    const id = this.nextIds.faith++;
    const faith = { id, name: name || 'Faith ' + id, color: color || '#d6c16a', foundedBy, notes: '' };
    this.faiths[id] = faith;
    return faith;
  }

  randomFaithName() {
    const custom = Mechanics.pickFaithName(this);
    if (custom) return custom;
    const parts1 = ['Order of', 'Church of', 'Way of', 'Path of', 'Cult of', 'Light of', 'Circle of', 'Children of'];
    const parts2 = ['the Sun', 'the Moon', 'the Flame', 'the Deep', 'the Storm', 'the Ancestors', 'the Dawn', 'the Mountain', 'the River', 'the Stars'];
    const taken = new Set(Object.values(this.faiths).map(f => f.name));
    for (let i = 0; i < 30; i++) {
      const n = this.rng.pick(parts1) + ' ' + this.rng.pick(parts2);
      if (!taken.has(n)) return n;
    }
    return this.rng.pick(parts1) + ' Eternity ' + this.rng.int(2, 99);
  }

  randomFaithColor() {
    const [r, g, b] = hslToRgb(this.rng.next() * 360, 0.55, 0.62);
    return rgbToHex(r, g, b);
  }

  generateTraits() {
    const w = { ...this.settings.traits };
    const special = ['useless', 'coward'];
    const normal = TRAITS.filter(t => !special.includes(t.id));
    const normalSum = normal.reduce((s, t) => s + (w[t.id] || 0), 0);
    const age = this.epoch ? BALANCE.ages[this.epoch] : null;
    const entries = [];
    if (normalSum <= 0) {
      // Useless / Coward выпадают, если все остальные слайдеры на 0
      const u = Math.max(0, w.useless || 0) + 1;
      const c = Math.max(0, w.coward || 0) + 1;
      entries.push({ key: 'useless', weight: u });
      if ((w.coward || 0) > 0 || (w.useless || 0) === 0) entries.push({ key: 'coward', weight: c });
    } else {
      for (const t of normal) {
        let weight = w[t.id] || 0;
        if (age && age.traitW && age.traitW[t.id]) weight *= age.traitW[t.id];
        entries.push({ key: t.id, weight });
      }
    }
    const picked = this.rng.weighted(entries) || 'useless';
    return [picked];
  }

  generateLeader(target = null, opts = {}) {
    // Задача 13: правитель вступает взрослым (BALANCE.leader.adultAgeMin..adultAgeMax).
    const c = BALANCE.leader || {};
    const age = this.rng.int(c.adultAgeMin ?? 20, Math.max(c.adultAgeMin ?? 20, c.adultAgeMax ?? 45));
    // Региональные имена (задача 12): opts.identity — уже выбранная идентичность (чтобы не крутить ГПСЧ дважды).
    let id = opts && opts.identity ? opts.identity : null;
    if (!id) {
      try { id = pickLeaderIdentity(this, target, { dynasty: opts && opts.dynasty }); } catch { id = null; }
    }
    const name = (id && id.name) ? id.name : this.randomLeaderName(target);
    const leader = { name, traits: this.generateTraits(), age, yearsInPower: 0, areaGained: 0 };
    if (id && id.dynastyName) leader.dynastyName = id.dynastyName;
    if (id && id.regionId) leader.regionId = id.regionId;
    if (id && id.culture) leader.culture = id.culture;
    return leader;
  }

  // ------------------------------------------------------------- nations
  createNation({ name, color, originId, faithId = null, isTribe = false, noFoundReligion = false, notes = '' }) {
    const id = this.nextIds.nation++;
    const finalName = name || this.randomNationName();
    const finalColor = color || this.randomColor();
    const origin = originId && this.origins[originId]
      ? originId
      : this.createOrigin({ name: finalName, color: finalColor }).id;
    const nation = {
      id,
      name: finalName,
      color: finalColor,
      originId: origin,
      faithId: faithId || null,
      leader: null,
      isTribe: !!isTribe,
      noFoundReligion: !!noFoundReligion,
      notes: notes || '',
      area: 0,
    };
    // Лидер генерируется после сборки nation, чтобы региональные имена (задача 12) видели регион нации.
    nation.leader = this.generateLeader(nation);
    this.nations[id] = nation;
    if (nation.leader && nation.leader.regionId) nation.regionId = nation.leader.regionId;
    Mechanics.onNationCreated(this, nation);
    return nation;
  }

  initFirstNation({ name = null, color = null } = {}) {
    const nm = name || this.randomNationName();
    const col = color || this.randomColor();
    const origin = this.createOrigin({ name: nm, color: col });
    const nation = this.createNation({
      name: nm, color: col, originId: origin.id,
      isTribe: !!this.settings.mechanics.tribalStart,
    });
    this.selectedNationId = nation.id;
    this.turnNumber = 1;
    this.beginFirstDraw();
    return nation;
  }

  // Первый шаг партии: бесплатное рисование территории первой нации (по бюджету Medium Expand).
  beginFirstDraw() {
    const nation = this.selectedNation();
    if (!nation) return false;
    const budget = this.computeBudget(BALANCE.drawPower.expandMedium, nation);
    this.turn = {
      cardId: null, phase: 'active', budget, budgetMax: budget,
      action: { kind: 'draw', mode: 'expand', free: false, firstNation: true },
    };
    this.freeDraw = false;
    this._markSet = new Set();
    this._prePlay = null;
    this._freeDrawReturn = null;
    return true;
  }

  isFirstDraw() {
    return !!(this.turn && this.turn.action && this.turn.action.firstNation && (this.turn.phase === 'active' || this.turn.phase === 'done'));
  }

  finishFirstDraw() {
    const action = this.turn.action;
    if (!action || !action.firstNation) return false;
    const nation = this.selectedNation();
    if (!nation || nation.area <= 0) {
      this.notify('Сначала нарисуйте территорию своей страны.', 'warn');
      return false;
    }
    this.drawOffer();
    // Снимок «Машины времени» на старте первого хода.
    this.pushTimeTravelSnapshot();
    return true;
  }

  selectNation(id) {
    if (this.nations[id]) this.selectedNationId = id;
    return this.selectedNation();
  }

  randomNation() {
    const ids = this.activeNationIds;
    if (!ids.length) return null;
    const pick = this.rng.pick(ids);
    this.selectedNationId = pick;
    return this.nations[pick];
  }

  killNation(id, { keepCells = false } = {}) {
    const nation = this.nations[id];
    if (!nation) return;
    // запоминаем центр территории для Dead Nations (камера при возрождении)
    let sx = 0, sy = 0, cnt = 0;
    for (let i = 0; i < this.owner.length; i++) {
      if (this.owner[i] !== id) continue;
      const gy = (i / this.gridW) | 0;
      sx += ((i - gy * this.gridW) + 0.5) * this.cellW;
      sy += (gy + 0.5) * this.cellH;
      cnt++;
    }
    const lastCenter = cnt ? { x: sx / cnt, y: sy / cnt } : null;
    if (!keepCells) {
      for (let i = 0; i < this.owner.length; i++) if (this.owner[i] === id) this.owner[i] = 0;
      nation.area = 0;
    }
    // форты исчезнувшей нации разрушаются
    const before = this.forts.length;
    this.forts = this.forts.filter(f => f.nationId !== id);
    if (this.forts.length !== before) this.notify(`Форты нации ${nation.name} разрушены вместе с нацией.`, 'warn');
    this.deadNations.push({
      name: nation.name, color: nation.color, originId: nation.originId, faithId: nation.faithId,
      isTribe: nation.isTribe, noFoundReligion: nation.noFoundReligion, notes: nation.notes,
      leader: nation.leader, area: 0, diedTurn: this.turnNumber, lastCenter,
      dynasty: nation.dynasty ? { ...nation.dynasty } : null,
      titleHistory: nation.titleHistory ? deepClone(nation.titleHistory) : null,
    });
    this.notify(`Нация ${nation.name} исчезла и попала в список исчезнувших.`, 'warn');
    delete this.nations[id];
    if (this.selectedNationId === id) {
      const ids = this.activeNationIds;
      this.selectedNationId = ids.length ? this.rng.pick(ids) : null;
    }
  }

  deleteNation(id) {
    if (!this.nations[id]) return;
    const nation = this.nations[id];
    // стираем клетки
    for (let i = 0; i < this.owner.length; i++) if (this.owner[i] === id) this.owner[i] = 0;
    nation.area = 0;
    this.notify(`Нация ${nation.name} удалена.`, 'warn');
    this.killNation(id);
    if (this.turn.action && this.turn.action.kind !== 'mark') {
      if (!this.nations[this.selectedNationId]) { this.cancelAction(); }
    }
  }

  reviveNation(deadIndex, { color = null, name = null } = {}) {
    const dead = this.deadNations[deadIndex];
    if (!dead) return null;
    this.deadNations.splice(deadIndex, 1);
    // происхождение и вера могли исчезнуть — проверяем
    if (!dead.originId || !this.origins[dead.originId]) {
      dead.originId = this.createOrigin({ name: name || dead.name, color: color || dead.color }).id;
    }
    if (dead.faithId && !this.faiths[dead.faithId]) dead.faithId = null;
    const nation = this.createNation({
      name: name || dead.name, color: color || dead.color, originId: dead.originId, faithId: dead.faithId,
      isTribe: dead.isTribe, noFoundReligion: dead.noFoundReligion, notes: dead.notes,
    });
    if (dead.lastCenter) nation.lastCenter = { ...dead.lastCenter };
    if (dead.dynasty) nation.dynasty = { ...dead.dynasty };
    if (dead.titleHistory) nation.titleHistory = deepClone(dead.titleHistory);
    this.notify(`Нация ${nation.name} возрождена из списка исчезнувших.`, 'ok');
    return nation;
  }

  // ------------------------------------------------------------- costs & budget
  computeBudget(baseBudget, nation) {
    if (!nation) return baseBudget;
    const trait = BALANCE.traits[nation.leader.traits[0]] || BALANCE.traits.useless;
    let budget = baseBudget * (trait.dp || 1);
    if (this.harvestBonus && this.harvestBonus.nationId === nation.id) {
      budget *= 1 + (this.harvestBonus.pct || 0);
    }
    if (this.burnBonus && (this.burnBonus.turn || 0) === this.turnNumber) {
      budget *= 1 + (this.burnBonus.pct || 0);
    }
    // Пакты и дань (п. 39): часть запаса кисти уходит сюзерену / приходит данником.
    budget *= Mechanics.tributeMult(this, nation);
    // Волна 3: империя/золотой век/открытия/вассалы.
    budget *= Mechanics.budgetMult(this, nation);
    return budget;
  }

  fortCostMult(wx, wy, painterId) {
    let count = 0;
    for (const f of this.forts) {
      if (f.nationId === painterId) continue; // свои форты не мешают
      const dx = wx - f.x, dy = wy - f.y;
      if (dx * dx + dy * dy <= f.radius * f.radius) count++;
    }
    if (!count) return 1;
    return 1 + Math.min(BALANCE.cost.fortCap, BALANCE.cost.fortPerFort * count);
  }

  // Минимально возможная стоимость одной клетки для нации (без учёта фортов — они только дороже).
  _minCellCost(painter) {
    const trait = BALANCE.traits[painter?.leader?.traits?.[0]] || BALANCE.traits.useless;
    const traitMin = Math.min(
      (trait.cost && trait.cost.unclaimed) || 1,
      (trait.cost && trait.cost.foreign) || 1,
    );
    let biomeMin = Infinity;
    for (const k of Object.keys(BALANCE.biomeCost)) biomeMin = Math.min(biomeMin, BALANCE.biomeCost[k]);
    if (!Number.isFinite(biomeMin)) biomeMin = 1;
    return BALANCE.drawPower.baseCostPerCell * traitMin * biomeMin;
  }

  computeCellCost(idx, painter) {
    const biome = this.biomes[idx];
    if (!biome) return Infinity;
    const old = this.owner[idx];
    const state = old === 0 ? 'unclaimed' : 'foreign';
    let mult = state === 'unclaimed' ? BALANCE.cost.unclaimed : BALANCE.cost.foreign;
    const trait = BALANCE.traits[painter.leader.traits[0]] || BALANCE.traits.useless;
    mult *= (trait.cost && trait.cost[state]) || 1;
    mult *= BALANCE.biomeCost[biome] || 1;
    const c = this.cellCenter(idx);
    mult *= this.fortCostMult(c.x, c.y, painter.id);
    // Столицы (п. 21): клетки у столицы дороже захватывать.
    mult *= Mechanics.capitalMult(this, old !== 0 ? this.nations[old] : null, idx);
    // Сезоны и климат (п. 33): стоимость биома зависит от погоды мира.
    mult *= Mechanics.seasonCostMult(this, idx);
    // Волна 3: Великая стена/Дворец, Порох, королевский брак, великие события мира.
    mult *= Mechanics.cellCostMult(this, idx, painter, old !== 0 ? this.nations[old] : null);
    return BALANCE.drawPower.baseCostPerCell * mult;
  }

  // ------------------------------------------------------------- turn & deck
  cardDef(cardId = this.turn.cardId) {
    if (cardId === 'migration') return MIGRATION_CARD;
    return CARD_MAP[cardId] || null;
  }

  cardAvailable(cardId) {
    const nation = this.selectedNation();
    const kind = CARD_MAP[cardId]?.kind;
    if (!kind) return false;
    switch (kind) {
      case 'expand':
      case 'split':
      case 'new_leader':
      case 'build_castle':
      case 'marker':
      case 'diverge_origin':
      case 'disaster':
        if (kind === 'disaster') return this.activeNationIds.length > 0;
        return !!nation;
      case 'union':
        return !!nation && this.activeNationIds.some(id => id !== nation.id);
      case 'new_nation':
      case 'new_tribe':
      case 'age':
        return true;
      case 'settle_tribe':
        return !!nation && nation.isTribe;
      case 'found_religion': {
        if (!nation || nation.noFoundReligion) return false;
        const limit = this.settings.mechanics.limitFounding;
        if (limit > 0 && Object.keys(this.faiths).length >= limit) return false;
        return true;
      }
      case 'adopt_religion':
        return !!nation && Object.keys(this.faiths).length > 0;
      case 'spread_religion':
        return !!nation && !!nation.faithId &&
          this.activeNationIds.some(id => id !== nation.id && this.nations[id].faithId !== nation.faithId);
      case 'council':
        return true;
      case 'harvest_festival':
        return !!nation;
      default:
        // Волна 3: карты ересей, чудес, открытий, дипломатии и джокер.
        return Mechanics.cardAvailable(this, cardId);
    }
  }

  // Множитель «Кривой темпа» (п. 73): после хода N «бурные» карты постепенно тяжелеют
  // пропорционально настройке «Стабильность мира» (0 — спокойно, 100 — бурлит).
  tempoMult(cardId) {
    const cfg = BALANCE.tempo;
    const stab = Number(this.settings?.mechanics?.stability) || 0;
    if (stab <= 0 || !cfg.cards.includes(cardId)) return 1;
    const n = this.turnNumber || 1;
    if (n <= cfg.fromTurn) return 1;
    const ramp = Math.min(1, (n - cfg.fromTurn) / Math.max(1, cfg.rampTurns));
    return 1 + (stab / 100) * (cfg.maxBoost || 0) * ramp;
  }
  // Множитель «Колоды эпохи» (п. 71): пока эпоха активна, её тематические карты получают
  // доп. вес, а уже выпадавшие карты самой эпохи — пониженный (не повторяются).
  epochDeckMult(cardId) {
    if (!this.settings?.mechanics?.epochDeck || !this.epoch) return 1;
    const cfg = BALANCE.epochDeck;
    const def = CARD_MAP[cardId];
    const age = BALANCE.ages[this.epoch];
    const st = this.epochState && this.epochState.key === this.epoch ? this.epochState : null;
    let m = 1;
    const thematic = (age && age.cardW && age.cardW[cardId] > 1) || (def && def.kind === 'age' && def.age === this.epoch);
    if (thematic) m *= cfg.boost || 1.35;
    if (def && def.kind === 'age' && def.age === this.epoch && st && st.played[cardId] > 0) m *= cfg.playedPenalty || 0.35;
    return Math.max(cfg.minMult || 0.25, m);
  }
  // Множитель «давления на гегемона» (п. 40): если одна нация занимает больше доли суши,
  // у всех растут «бурные» карты. Возвращает 1, пока настройка выключена (0).
  hegemonFactor() {
    const share = Number(this.settings?.mechanics?.hegemonyPressure) || 0;
    if (share <= 0) return 0;
    let total = 0, max = 0;
    for (let i = 0; i < this.owner.length; i++) {
      const o = this.owner[i];
      if (o && this.nations[o]) { total++; if (this.nations[o].area > max) max = this.nations[o].area; }
    }
    if (!total || total < 200) return 0;
    const frac = max / total;
    const thr = Math.max(0.2, Math.min(0.95, share / 100));
    if (frac <= thr) return 0;
    return Math.min(1, (frac - thr) / Math.max(0.02, 1 - thr));
  }
  hegemonyMult(cardId) {
    const factor = this.hegemonFactor();
    if (factor <= 0) return 1;
    if (!['union', 'split_regular', 'split_small', 'disaster', 'unrest'].includes(cardId)) return 1;
    return 1 + factor * 0.8;
  }
  cardWeight(cardId) {
    let w = this.settings.cards[cardId] || 0;
    if (w <= 0) return 0;
    const nation = this.selectedNation();
    if (this.epoch && BALANCE.ages[this.epoch].cardW[cardId]) w *= BALANCE.ages[this.epoch].cardW[cardId];
    if (nation) {
      const trait = BALANCE.traits[nation.leader.traits[0]];
      if (trait && trait.cardW && trait.cardW[cardId]) w *= trait.cardW[cardId];
    }
    return w;
  }

  drawOffer() {
    this.turn = { cardId: null, phase: 'offer', budget: 0, budgetMax: 0, action: null };
    this._markSet = new Set();
    this.freeDraw = false;
    this._prePlay = null;
    this._freeDrawReturn = null;
    const entries = [];
    for (const c of CARDS) {
      if (!this.cardAvailable(c.id)) continue;
      // cardWeight — чистый вес (настройки × эпоха × черта), как и раньше; тематические множители
      // (кривая темпа, колода эпохи, давление на гегемона) применяются только при выпадении карты.
      const w = this.cardWeight(c.id) * this.tempoMult(c.id) * this.epochDeckMult(c.id) * this.hegemonyMult(c.id) * Mechanics.noCapitalSplitMult(this, this.selectedNation(), c.id) * Mechanics.drawWeightMult(this, c.id);
      if (w > 0) entries.push({ key: c.id, weight: w });
    }
    // «Без повторов подряд» (п. 70): та же карта не выпадает два хода подряд (кроме карт эпох).
    const noRepeat = !!this.settings?.mechanics?.noRepeatCards;
    const prevOffer = this.lastOffer;
    let pool = entries;
    if (noRepeat && prevOffer && entries.length > 1) {
      const filtered = entries.filter(e => e.key !== prevOffer || (CARD_MAP[e.key] && CARD_MAP[e.key].kind === 'age'));
      if (filtered.length) pool = filtered;
    }
    let picked = pool.length ? this.rng.weighted(pool) : null;
    if (!picked) {
      picked = 'expand_small';
      if (!this.cardAvailable('expand_small')) picked = 'new_nation';
    }
    // Племя и Expand: с шансом Migration Chance выпадает Migration
    const nation = this.selectedNation();
    const def = CARD_MAP[picked];
    if (def && def.kind === 'expand' && nation && nation.isTribe) {
      if (this.rng.next() < this.settings.mechanics.migrationChance) picked = 'migration';
    }
    this.turn.cardId = picked;
    this.lastOffer = picked;
    if (this.epoch && this.settings?.mechanics?.epochDeck) {
      if (!this.epochState || this.epochState.key !== this.epoch) this.epochState = { key: this.epoch, played: {} };
      this.epochState.played[picked] = (this.epochState.played[picked] || 0) + 1;
    }
    return picked;
  }
  // «Сжечь карту» (п. 65): официальный пропуск карты с пользой — +20% к запасу кисти следующего хода.
  burnCard() {
    if (this.turn.phase !== 'offer' || this.freeDraw) return false;
    const def = this.cardDef();
    const pct = BALANCE.burn.pct;
    this.burnBonus = { pct, turn: this.turnNumber + 1 };
    this.notify(`Карта${def ? ' «' + def.ru + '»' : ''} сожжена: запас кисти следующего хода +${Math.round(pct * 100)}%.`, 'info');
    this.turn.phase = 'done';
    this._prePlay = null;
    return true;
  }
  computeDrawBudget(base) {
    return this.computeBudget(base, this.selectedNation());
  }

  // Снимок изменяемого состояния мира (для отмены разыгранной карты).
  _captureSnapshot() {
    return {
      owner: new Uint16Array(this.owner),
      nations: deepClone(this.nations),
      deadNations: deepClone(this.deadNations),
      origins: deepClone(this.origins),
      faiths: deepClone(this.faiths),
      forts: deepClone(this.forts),
      markers: deepClone(this.markers),
      nextIds: { ...this.nextIds },
      selectedNationId: this.selectedNationId,
      epoch: this.epoch,
      turnNumber: this.turnNumber,
      turn: deepClone(this.turn),
      freeDraw: this.freeDraw,
      rngS: this.rng.s,
      turnGrowth: { ...this.turnGrowth },
      lastGrowth: this.lastGrowth ? deepClone(this.lastGrowth) : null,
      harvestBonus: this.harvestBonus ? { ...this.harvestBonus } : null,
      burnBonus: this.burnBonus ? { ...this.burnBonus } : null,
      epochTurnsLeft: this.epochTurnsLeft || 0,
      epochState: this.epochState ? deepClone(this.epochState) : null,
      pacts: Array.isArray(this.pacts) ? deepClone(this.pacts) : [],
      season: this.season ? deepClone(this.season) : null,
      nextSeasonTurn: this._nextSeasonTurn || 1,
      epidemics: deepClone(this.epidemics || []),
      wonders: deepClone(this.wonders || []),
      worldEvent: this.worldEvent ? deepClone(this.worldEvent) : null,
      nextEventTurn: this._nextEventTurn || 1,
    };
  }
  _restoreSnapshot(s) {
    this.owner.set(s.owner);
    this.nations = deepClone(s.nations);
    this.deadNations = deepClone(s.deadNations);
    this.origins = deepClone(s.origins);
    this.faiths = deepClone(s.faiths);
    this.forts = deepClone(s.forts);
    this.markers = deepClone(s.markers);
    this.nextIds = { ...s.nextIds };
    this.selectedNationId = s.selectedNationId;
    this.epoch = s.epoch;
    this.turnNumber = s.turnNumber;
    this.turn = deepClone(s.turn);
    this.freeDraw = s.freeDraw;
    this.rng.s = s.rngS;
    this.turnGrowth = { ...(s.turnGrowth || {}) };
    this.lastGrowth = s.lastGrowth ? deepClone(s.lastGrowth) : null;
    this.harvestBonus = s.harvestBonus ? { ...s.harvestBonus } : null;
    this.burnBonus = s.burnBonus ? { ...s.burnBonus } : null;
    this.epochTurnsLeft = s.epochTurnsLeft || 0;
    this.epochState = s.epochState ? deepClone(s.epochState) : null;
    this.pacts = Array.isArray(s.pacts) ? deepClone(s.pacts) : [];
    this.season = s.season ? deepClone(s.season) : null;
    this._nextSeasonTurn = s.nextSeasonTurn || 1;
    this.epidemics = deepClone(s.epidemics || []);
    this.wonders = deepClone(s.wonders || []);
    this.worldEvent = s.worldEvent ? deepClone(s.worldEvent) : null;
    this._nextEventTurn = s.nextEventTurn || 1;
    this._markSet = new Set(this.turn.action && this.turn.action.marked ? this.turn.action.marked : []);
    this._stroke = null;
    this._lastPaint = null;
  }

  canCancel() {
    if (this.freeDraw || this.turn.phase === 'freedraw') return true;
    if (this.turn.action && this.turn.action.firstNation) return false;
    return !!this._prePlay && (this.turn.phase === 'active' || this.turn.phase === 'done' || this.turn.phase === 'council' || this.turn.phase === 'joker');
  }

  playCard() {
    if (this.turn.phase !== 'offer') return false;
    const def = this.cardDef();
    if (!def) return false;
    const snapshot = this._captureSnapshot();
    const ok = this._applyPlayedCard(def);
    if (ok) this._prePlay = snapshot;
    return ok;
  }

  _applyPlayedCard(def) {
    const nation = this.selectedNation();
    const kind = def.kind;
    switch (kind) {
      case 'expand': {
        if (!nation) { this.notify('Сначала выберите нацию.', 'warn'); return false; }
        const budget = this.computeDrawBudget(def.budget || BALANCE.drawPower.expandSmall);
        this.turn.phase = 'active';
        this.turn.budgetMax = budget;
        this.turn.budget = budget;
        this.turn.action = { kind: 'draw', mode: 'expand', free: false };
        return true;
      }
      case 'split': {
        if (!nation) { this.notify('Сначала выберите нацию.', 'warn'); return false; }
        const trait = nation.leader.traits[0];
        if (trait === 'divisive') {
          this.collapseNation(nation.id, this.settings.mechanics.collapseCount);
          this.turn.phase = 'done';
          return true;
        }
        const limit = Math.max(1, Math.floor(nation.area * (def.share || 0.5)));
        this.turn.phase = 'active';
        this.turn.action = { kind: 'split', mode: 'mark', marked: [], limit };
        this._markSet = new Set();
        return true;
      }
      case 'union':
      case 'spread_religion': {
        if (!nation) return false;
        if (kind === 'union' && !this.activeNationIds.some(id => id !== nation.id)) {
          this.notify('Нет другой нации для унии.', 'warn');
          return false;
        }
        if (kind === 'spread_religion' && !nation.faithId) {
          this.notify('У выбранной нации нет религии.', 'warn');
          return false;
        }
        this.turn.phase = 'active';
        this.turn.action = { kind: kind === 'union' ? 'union' : 'spread', mode: 'pick' };
        return true;
      }
      case 'settle_tribe': {
        if (!nation || !nation.isTribe) { this.notify('Выбранная нация не является племенем.', 'warn'); return false; }
        this.settleTribe();
        this.turn.phase = 'done';
        return true;
      }
      case 'new_leader': {
        if (!nation) return false;
        this.newLeader(nation.id);
        this.turn.phase = 'done';
        return true;
      }
      case 'disaster': {
        this.disaster();
        this.turn.phase = 'done';
        return true;
      }
      case 'age': {
        this.epoch = def.age;
        this.epochTurnsLeft = 0;
        this.epochState = null;
        const info = BALANCE.ages[def.age];
        this.notify(info ? `Началась ${info.ru || info.name}.` : `Началась эпоха «${def.ru}».`, 'ok');
        this.turn.phase = 'done';
        return true;
      }
      case 'new_nation':
      case 'new_tribe': {
        this.turn.phase = 'active';
        this.turn.action = { kind: 'await_create', mode: 'await_create', cardKind: kind };
        return true;
      }
      case 'migration': {
        // 2 фазы: сначала стираем часть территории племени (mode 'erase'),
        // после отпускания ЛКМ endStroke переводит в фазу рисования (mode 'expand').
        if (!nation) { this.notify('Сначала выберите племя.', 'warn'); return false; }
        this.turn.phase = 'active';
        this.turn.budget = 0;
        this.turn.budgetMax = 0;
        this.turn.action = { kind: 'migration', mode: 'erase', phase: 'erase', erased: 0, areaBefore: nation.area };
        return true;
      }
      case 'build_castle':
      case 'marker': {
        if (kind === 'build_castle' && !nation) { this.notify('Сначала выберите нацию.', 'warn'); return false; }
        this.turn.phase = 'active';
        this.turn.action = { kind: kind === 'build_castle' ? 'place_fort' : 'place_marker', mode: 'place' };
        return true;
      }
      case 'found_religion':
      case 'adopt_religion':
      case 'diverge_origin': {
        if (!nation) return false;
        this.turn.phase = 'active';
        this.turn.action = { kind, mode: 'modal' };
        return true;
      }
      case 'council': {
        // «Совет мудрецов»: тянем несколько разных карт — игрок выбирает одну, остальные сгорают.
        const options = this.rollCouncilOptions();
        this.turn.phase = 'council';
        this.turn.action = { kind: 'council', mode: 'choose', options };
        return true;
      }
      case 'harvest_festival': {
        // «Праздник урожая»: награда за рост прошлого хода — бонус к запасу кисти следующего.
        if (!nation) { this.notify('Сначала выберите нацию.', 'warn'); return false; }
        const need = Math.max(1, BALANCE.harvest.threshold | 0);
        const grown = (this.lastGrowth && this.lastGrowth.cells && this.lastGrowth.cells[nation.id]) || 0;
        if (grown >= need) {
          const pct = BALANCE.harvest.bonus;
          this.harvestBonus = { nationId: nation.id, pct, turn: this.turnNumber };
          this.notify(`Праздник урожая в ${nation.name}: освоено ${grown} новых клеток — запас кисти следующего хода +${Math.round(pct * 100)}%.`, 'ok');
        } else {
          this.notify(`Праздник урожая в ${nation.name} не задался: освоено ${grown} новых клеток из нужных ${need}.`, 'info');
        }
        this.turn.phase = 'done';
        return true;
      }
      default:
        // Волна 3: ереси, чудеса, открытия, дипломатия, джокер и остальные карты колоды.
        return Mechanics.applyCard(this, nation, def);
    }
  }
  // Случайные варианты для «Совета мудрецов» (взвешенный выбор без повторов).
  rollCouncilOptions(count = BALANCE.council.options || 3) {
    const entries = [];
    for (const c of CARDS) {
      if (c.kind === 'council' || c.id === 'joker') continue;
      if (!this.cardAvailable(c.id)) continue;
      const w = this.cardWeight(c.id);
      if (w > 0) entries.push({ key: c.id, weight: w });
    }
    const options = [];
    const pool = entries.slice();
    while (options.length < count && pool.length) {
      const pick = this.rng.weighted(pool);
      if (pick == null) break;
      options.push(pick);
      const idx = pool.findIndex(e => e.key === pick);
      if (idx >= 0) pool.splice(idx, 1);
    }
    if (!options.length) {
      // Все веса нулевые (или ничего не доступно) — простой набор расширений.
      for (const id of ['expand_small', 'expand_medium', 'expand_large']) {
        if (this.cardAvailable(id)) options.push(id);
        if (options.length >= count) break;
      }
    }
    if (!options.length) options.push('new_nation');
    return options;
  }
  // Игрок выбрал карту из «Совета мудрецов»: разыгрываем её как обычную карту хода.
  resolveCouncil(cardId) {
    const action = this.turn.action;
    if (this.turn.phase !== 'council' || !action || action.kind !== 'council') return { ok: false, reason: 'none' };
    const options = action.options || [];
    if (!options.includes(cardId)) return { ok: false, reason: 'invalid' };
    const def = this.cardDef(cardId);
    if (!def || !this.cardAvailable(cardId)) return { ok: false, reason: 'unplayable' };
    // Снимок _prePlay остаётся от «Совета мудрецов»: отмена вернёт карту совета в предложение.
    this.turn.cardId = cardId;
    this.turn.phase = 'offer';
    this.turn.action = null;
    const ok = this._applyPlayedCard(def);
    if (!ok) {
      this.turn.cardId = 'council_of_sages';
      this.turn.phase = 'council';
      this.turn.action = action;
      return { ok: false, reason: 'unplayable' };
    }
    return { ok: true, def, action: this.turn.action };
  }

  // Вызывается после того, как игрок создал нацию по карте New Nation / New Tribe / Migration-племя.
  beginNationDrawing(nationId, baseBudget) {
    const nation = this.nations[nationId];
    if (!nation) return false;
    this.selectedNationId = nationId;
    const budget = this.computeBudget(baseBudget, nation);
    this.turn.phase = 'active';
    this.turn.budgetMax = budget;
    this.turn.budget = budget;
    this.turn.action = { kind: 'draw', mode: 'expand', free: false };
    return true;
  }

  finishTurn() {
    if (this.turn.phase !== 'done' && this.turn.phase !== 'active') return false;
    if (this.turn.phase === 'council') return false;
    if (this.turn.action && this.turn.action.firstNation) return this.finishFirstDraw();
    if (this.turn.action && this.turn.action.kind === 'split' && this.turn.action.marked.length && this.turn.phase === 'done') {
      // ничего не делаем: marked очистятся
    }
    if (this.turn.phase === 'active' && !this.freeDraw) {
      // незавершённую карту можно закрыть кнопкой «Завершить ход»
    }
    // Задача 13: один ход = один год. Годы правления и возраст растут у всех действующих правителей,
    // затем ежегодная проверка смерти; преемник вступает сразу в этом же завершении хода.
    const leaderDeaths = Mechanics.ageLeadersForTurn(this);
    this.lastLeaderChanges = leaderDeaths;
    // «Праздник урожая»: фиксируем рост наций за завершённый ход; бонус, выданный в прошлом ходу, истекает.
    this.lastGrowth = { turn: this.turnNumber, cells: { ...this.turnGrowth } };
    this.turnGrowth = {};
    if (this.harvestBonus && (this.harvestBonus.turn || 0) < this.turnNumber) this.harvestBonus = null;
    if (this.burnBonus && (this.burnBonus.turn || 0) <= this.turnNumber) this.burnBonus = null;
    this.turnNumber++;
    // Эпоха по счётчику (п. «Итоги эпохи»): если задана длительность и ходы вышли — завершаем.
    if (this.epoch && this.epochTurnsLeft > 0) {
      this.epochTurnsLeft--;
      if (this.epochTurnsLeft <= 0) {
        const info = BALANCE.ages[this.epoch];
        const nm = info ? (info.ru || info.name) : this.epoch;
        this.epoch = null;
        this.epochTurnsLeft = 0;
        this.epochState = null;
        this.notify('Эпоха «' + nm + '» завершена.', 'info');
      }
    }
    // Приоритет B: культура, население, приправы, прозвища, сезоны, столицы, пакты, пробуждение мёртвых.
    Mechanics.onTurnFinished(this);
    this.freeDraw = false;
    this._markSet = new Set();
    this.drawOffer();
    // «Машина времени»: снимок начала нового хода — к нему можно откатиться и переиграть развилку.
    this.pushTimeTravelSnapshot();
    return true;
  }
  // ------------------------------------------------------------- машина времени (п. 4)
  // Лёгкий снимок: владелец клеток в RLE + мелкие структуры (нации, происхождения, религии,
  // форты, маркеры, ход, ГПСЧ). Хранятся последние BALANCE.timeTravel.maxSnaps снимков.
  makeTimeTravelSnapshot() {
    const json = this.toJSON();
    const snap = {
      turn: this.turnNumber,
      label: `Ход ${this.turnNumber}${this.epoch && BALANCE.ages[this.epoch] ? ' · ' + BALANCE.ages[this.epoch].ru : ''}`,
      savedAt: Date.now(),
      data: {
        version: json.version,
        seed: json.seed,
        ownerRle: encodeOwnerRle(this.owner),
        nations: json.nations,
        deadNations: json.deadNations,
        origins: json.origins,
        faiths: json.faiths,
        forts: json.forts,
        markers: json.markers,
        nextIds: json.nextIds,
        selectedNationId: json.selectedNationId,
        epoch: json.epoch,
        epochTurnsLeft: this.epochTurnsLeft || 0,
        epochState: this.epochState ? deepClone(this.epochState) : null,
        lastOffer: this.lastOffer || null,
        turnNumber: json.turnNumber,
        turn: json.turn,
        freeDraw: json.freeDraw,
        chronicle: json.chronicle,
        lastGrowth: json.lastGrowth,
        turnGrowth: json.turnGrowth,
        harvestBonus: json.harvestBonus,
        burnBonus: this.burnBonus ? { ...this.burnBonus } : null,
        epidemics: deepClone(this.epidemics || []),
        wonders: deepClone(this.wonders || []),
        worldEvent: this.worldEvent ? deepClone(this.worldEvent) : null,
        nextEventTurn: this._nextEventTurn || 1,
        rngS: this.rng.s,
      },
    };
    return snap;
  }
  pushTimeTravelSnapshot() {
    try {
      const snap = this.makeTimeTravelSnapshot();
      if (!this.timeTravel || !Array.isArray(this.timeTravel.snaps)) this.timeTravel = { snaps: [] };
      const max = BALANCE.timeTravel.maxSnaps || 10;
      const snaps = this.timeTravel.snaps;
      // Если снимок с тем же ходом уже есть (например, после отката и повторного хода) — заменяем.
      const same = snaps.findIndex(x => x.turn === snap.turn);
      if (same >= 0) snaps.splice(same, 1);
      snaps.push(snap);
      snaps.sort((a, b) => a.turn - b.turn);
      while (snaps.length > max) snaps.shift();
      this._timeTravelDirty = true;
      return snap;
    } catch (err) { console.warn('timeTravel snapshot', err); return null; }
  }
  timeTravelSnapshots() {
    const snaps = this.timeTravel && Array.isArray(this.timeTravel.snaps) ? this.timeTravel.snaps : [];
    return snaps.map(s => ({ turn: s.turn, label: s.label || ('Ход ' + s.turn), savedAt: s.savedAt || 0, epoch: s.data ? s.data.epoch || null : null })).sort((a, b) => a.turn - b.turn);
  }
  timeTravelTo(turn) {
    const snaps = this.timeTravel && Array.isArray(this.timeTravel.snaps) ? this.timeTravel.snaps : [];
    const snap = snaps.find(s => s.turn === Number(turn));
    if (!snap || !snap.data) return null;
    const d = snap.data;
    const json = {
      version: d.version || 1, seed: d.seed,
      map: {
        id: this.mapId, title: this.mapTitle, width: this.width, height: this.height,
        gridW: this.gridW, gridH: this.gridH, biomes: this.map.biomes,
        polygons: this.polygons, labels: this.labels, projection: this.projection, bbox: this.bbox,
        terrain: this.terrain, rivers: this.rivers, lakes: this.lakes, assetBase: this.assetBase,
      },
      ownerB64: bytesToB64(new Uint8Array(d.ownerRle ? decodeOwnerRle(d.ownerRle, this.gridW * this.gridH).buffer : new Uint16Array(this.gridW * this.gridH).buffer)),
      nations: deepClone(d.nations), deadNations: deepClone(d.deadNations), origins: deepClone(d.origins),
      faiths: deepClone(d.faiths), forts: deepClone(d.forts), markers: deepClone(d.markers),
      nextIds: { ...d.nextIds }, selectedNationId: d.selectedNationId, epoch: d.epoch,
      turnNumber: d.turnNumber, turn: deepClone(d.turn), freeDraw: d.freeDraw,
      chronicle: d.chronicle ? deepClone(d.chronicle) : null,
      lastGrowth: d.lastGrowth ? deepClone(d.lastGrowth) : null,
      turnGrowth: d.turnGrowth ? { ...d.turnGrowth } : {},
      harvestBonus: d.harvestBonus ? { ...d.harvestBonus } : null,
      epidemics: d.epidemics ? deepClone(d.epidemics) : [],
      wonders: d.wonders ? deepClone(d.wonders) : [],
      worldEvent: d.worldEvent ? deepClone(d.worldEvent) : null,
      nextEventTurn: d.nextEventTurn || 1,
    };
    const w = World.fromJSON(json, this.settings);
    w.rng.s = d.rngS || 1;
    w.burnBonus = d.burnBonus ? { ...d.burnBonus } : null;
    w.epochTurnsLeft = d.epochTurnsLeft || 0;
    w.epochState = d.epochState ? deepClone(d.epochState) : null;
    w.lastOffer = d.lastOffer || null;
    w.chronicle = d.chronicle ? deepClone(d.chronicle) : null;
    // Снимки новее выбранного хода больше не актуальны (переигрываем развилку), но текущий и более ранние оставляем.
    const keep = snaps.filter(s => s.turn < snap.turn).map(s => deepClone(s));
    keep.push(deepClone(snap));
    w.timeTravel = { snaps: keep };
    return w;
  }

  refresh() {
    // «Другая карта» — только до розыгрыша текущей карты.
    if (this.turn.phase !== 'offer') return null;
    this._markSet = new Set();
    this.freeDraw = false;
    this._prePlay = null;
    this.drawOffer();
    return this.turn.cardId;
  }

  activateFreeDraw(on) {
    if (on) {
      const nation = this.selectedNation();
      if (!nation) { this.notify('Для свободного рисования нужна хотя бы одна нация.', 'warn'); return false; }
      // Запоминаем предложение карты, чтобы вернуться к той же карте после выхода.
      this._freeDrawReturn = { turn: deepClone(this.turn) };
      this.freeDraw = true;
      this.turn.phase = 'freedraw';
      this.turn.action = { kind: 'draw', mode: 'expand', free: true };
      this.turn.budget = Infinity;
      this.turn.budgetMax = Infinity;
      return true;
    }
    if (this.freeDraw) {
      this.freeDraw = false;
      this._markSet = new Set();
      if (this._freeDrawReturn) {
        this.turn = deepClone(this._freeDrawReturn.turn);
        this._freeDrawReturn = null;
      } else {
        this.drawOffer();
      }
      return true;
    }
    return false;
  }

  cancelAction() {
    this._markSet = new Set();
    this._stroke = null;
    this._lastPaint = null;
    // Выход из Free Draw: это не карта, откат не нужен — возвращаем то же предложение карты.
    if (this.freeDraw || this.turn.phase === 'freedraw') {
      this.activateFreeDraw(false);
      return 'freedraw';
    }
    // Отмена разыгранной карты: возвращаем состояние мира и ту же карту.
    if (this._prePlay && !(this.turn.action && this.turn.action.firstNation)) {
      this._restoreSnapshot(this._prePlay);
      this._prePlay = null;
      return 'restored';
    }
    return 'none';
  }

  // ------------------------------------------------------------- painting
  startStroke(wx, wy, radiusWorld, mods = {}) {
    this._stroke = { capturedForts: new Set(), depletedNotified: false };
    return this.paintAt(wx, wy, radiusWorld, mods);
  }

  continueStroke(wx, wy, radiusWorld, mods = {}) {
    if (!this._stroke) return { changed: 0 };
    const prev = this._lastPaint;
    if (!prev) return this.paintAt(wx, wy, radiusWorld, mods);
    const dx = wx - prev.x, dy = wy - prev.y;
    const dist = Math.hypot(dx, dy);
    const step = Math.max(1.5, radiusWorld * 0.35);
    const n = Math.max(1, Math.ceil(dist / step));
    let res = { changed: 0 };
    for (let i = 1; i <= n; i++) {
      res = this.paintAt(prev.x + (dx * i) / n, prev.y + (dy * i) / n, radiusWorld, mods);
    }
    return res;
  }

  endStroke() {
    if (!this._stroke) return;
    // шанс разрушения фортов при захвате
    const action = this.turn.action;
    const painterId = this.selectedNationId;
    if (this._stroke.capturedForts.size) {
      const chance = this.settings.mechanics.destroyFortsChance;
      const destroyed = [];
      for (const fid of this._stroke.capturedForts) {
        const fort = this.forts.find(f => f.id === fid);
        if (!fort) continue;
        const idx = this.cellOfWorld(fort.x, fort.y);
        if (idx >= 0 && this.owner[idx] === painterId && fort.nationId !== painterId) {
          if (this.rng.next() < chance) destroyed.push(fid);
        }
      }
      if (destroyed.length) {
        const names = this.forts.filter(f => destroyed.includes(f.id)).map(f => f.name);
        this.forts = this.forts.filter(f => !destroyed.includes(f.id));
        this.notify(`Захват разрушил форты: ${names.join(', ')}.`, 'warn');
      }
    }
    this._stroke = null;
    this._lastPaint = null;
    // Migration: конец фазы стирания → переход к фазе рисования на новом месте
    if (this.turn.phase === 'active' && action && action.kind === 'migration' && action.phase === 'erase') {
      if (action.erased > 0) {
        const nation = this.selectedNation();
        const budget = this.computeBudget(BALANCE.drawPower.migration, nation);
        action.phase = 'draw';
        action.mode = 'expand';
        this.turn.budgetMax = budget;
        this.turn.budget = budget;
        this.notify(`Племя ${nation ? nation.name : ''} снялось с места (стёрто ${action.erased} клеток). Теперь нарисуйте территорию в новом месте.`, 'info');
      } else {
        this.notify('Сотрите часть территории племени кистью, затем отпустите кнопку.', 'info');
      }
      return;
    }
    // если бюджет закончился (или его остатка уже не хватит даже на самую дешёвую клетку) — ход завершён
    // (для Expand и для 2-й фазы Migration)
    const spendKind = this.turn.action && (this.turn.action.kind === 'draw' || (this.turn.action.kind === 'migration' && this.turn.action.phase === 'draw'));
    if (this.turn.phase === 'active' && spendKind && !this.turn.action.free) {
      const painter = this.selectedNation();
      const minCost = painter ? this._minCellCost(painter) : 0;
      if (this.turn.budget <= 0.0001 || (painter && this.turn.budget < minCost - 1e-9)) {
        this.turn.budget = 0;
        this.turn.phase = 'done';
        if (this.turn.action && this.turn.action.firstNation) {
          this.notify('Запас кисти исчерпан — нажмите «Готово», чтобы получить первую карту.', 'info');
        } else {
          this.notify('Запас кисти исчерпан — ход завершён.', 'info');
        }
      }
    }
    if (this.turn.action && this.turn.action.kind === 'split' && this.turn.action.marked.length && !this.turn.action._inited) {
      // ничего
    }
  }

  paintAt(wx, wy, radiusWorld, mods = {}) {
    const action = this.turn.action;
    if (!action) return { changed: 0 };
    if (action.mode !== 'expand' && action.mode !== 'mark' && action.mode !== 'erase') return { changed: 0 };
    const painter = this.selectedNation();
    if (!painter) return { changed: 0 };
    const { gridW, gridH, cellW, cellH, owner, biomes } = this;
    const rCellsX = Math.ceil(radiusWorld / cellW) + 1;
    const rCellsY = Math.ceil(radiusWorld / cellH) + 1;
    const cgx = Math.floor(wx / cellW), cgy = Math.floor(wy / cellH);
    const cells = [];
    for (let gy = Math.max(0, cgy - rCellsY); gy <= Math.min(gridH - 1, cgy + rCellsY); gy++) {
      for (let gx = Math.max(0, cgx - rCellsX); gx <= Math.min(gridW - 1, cgx + rCellsX); gx++) {
        const x = (gx + 0.5) * cellW - wx, y = (gy + 0.5) * cellH - wy;
        const d2 = x * x + y * y;
        if (d2 <= radiusWorld * radiusWorld) cells.push([d2, gy * gridW + gx]);
      }
    }
    cells.sort((a, b) => a[0] - b[0]);
    let changed = 0;
    let depleted = false;
    let pactBlocked = false;
    this._lastPaint = { x: wx, y: wy };
    const ctrl = !!mods.ctrl;
    const mode = action.mode;
    const bypass = !!mods.bypass; // Free Draw без ограничений стоимости

    for (const [, idx] of cells) {
      const old = owner[idx];
      const biome = biomes[idx];
      if (!biome) continue;
      if (ctrl && old !== painter.id) continue;

      if (mode === 'mark') {
        if (action.kind !== 'split') continue;
        if (old !== painter.id || this._markSet.has(idx)) continue;
        if (action.marked.length >= action.limit) {
          if (!this._stroke.depletedNotified) {
            this.notify(`Можно выделить не больше ${action.limit} клеток (лимит карты).`, 'warn');
            this._stroke.depletedNotified = true;
          }
          break;
        }
        this._markSet.add(idx);
        action.marked.push(idx);
        changed++;
        continue;
      }
      if (mode === 'erase') {
        if (action.kind !== 'migration') continue;
        if (old !== painter.id) continue;
        if (painter.area <= 1) continue;
        owner[idx] = 0;
        painter.area--;
        if (action.kind === 'migration') action.erased = (action.erased || 0) + 1;
        changed++;
        continue;
      }
      // mode === 'expand'
      if (old === painter.id) continue;
      if (old !== 0) {
        const other = this.nations[old];
        if (other && !this._canCapture(painter, other)) continue;
        // Пакт о границах (п. 39): нельзя стирать территорию друг друга, пока пакт действует.
        if (Mechanics.borderBlocks(this, painter.id, old)) { pactBlocked = true; continue; }
      }
      const cost = bypass ? 0 : this.computeCellCost(idx, painter);
      if (!bypass && this.turn.budget < cost - 1e-9) {
        depleted = true;
        break;
      }
      // применяем
      const otherN = old !== 0 ? this.nations[old] : null;
      if (otherN) {
        otherN.area--;
      }
      owner[idx] = painter.id;
      painter.area++;
      // Региональные имена (задача 12): первая клетка нации уточняет регион её лидера.
      if (painter.area === 1) Mechanics.refreshRegionalIdentity(this, painter);
      if (otherN) Mechanics.onCellCaptured(this, painter, otherN, idx);
      if (action.mode === 'expand') {
        painter.leader.areaGained = (painter.leader.areaGained || 0) + 1;
        if (!bypass && !action.firstNation) this.turnGrowth[painter.id] = (this.turnGrowth[painter.id] || 0) + 1;
      }
      if (!bypass) this.turn.budget -= cost;
      changed++;
      if (old !== 0) {
        // фиксируем форты, которые могут быть разрушены
        for (const f of this.forts) {
          if (f.nationId !== painter.id && (old === f.nationId || owner[idx] === old)) {
            const fc = this.cellOfWorld(f.x, f.y);
            if (fc === idx) this._stroke.capturedForts.add(f.id);
          }
        }
        const other = this.nations[old];
        if (other && other.area <= 0) {
          this.killNation(old);
        }
      }
    }
    if (pactBlocked && this._stroke && !this._stroke.pactNotified) {
      this.notify('Пакт о границах не позволяет стирать территорию союзника, пока он действует.', 'warn');
      this._stroke.pactNotified = true;
    }
    if (depleted && !this._stroke.depletedNotified) {
      this.notify('Запас кисти исчерпан — отпустите кнопку, ход завершится.', 'warn');
      this._stroke.depletedNotified = true;
    }
    return { changed, depleted };
  }

  _canCapture(painter, other) {
    return painter.id !== other.id;
  }

  // Завершение ручного Split: создать нацию из помеченных клеток
  // originMode: 'from' — происхождение от страны-родителя (по умолчанию), 'self' — своё происхождение.
  completeSplit({ name = null, color = null, originMode = 'from', originName = null, originColor = null, reviveIndex = -1 } = {}) {
    const action = this.turn.action;
    if (!action || action.kind !== 'split') return null;
    const parent = this.selectedNation();
    if (!parent) return null;
    const marked = action.marked.slice();
    if (!marked.length) { this.notify('Ничего не выделено: зажмите ЛКМ и закрасьте часть территории нации.', 'warn'); return null; }
    let nation = null;
    if (reviveIndex >= 0) {
      nation = this.reviveNation(reviveIndex);
      if (!nation) return null;
      if (color) nation.color = color;
    } else {
      const mode = (originMode === 'from' || originMode === 'same') ? 'from' : 'self';
      const cl = color || this.randomColor();
      const nm = name || this.randomNationName();
      let originId;
      if (mode === 'from') {
        originId = this.originFromNation(parent).id;
      } else {
        originId = this.createOrigin({ name: originName || nm, color: originColor || cl, kind: 'self' }).id;
      }
      nation = this.createNation({ name: nm, color: cl, originId, faithId: parent.faithId });
    }
    for (const idx of marked) {
      if (this.owner[idx] !== parent.id) continue;
      this.owner[idx] = nation.id;
      parent.area--;
      nation.area++;
    }
    action.marked = [];
    this._markSet = new Set();
    this.selectedNationId = nation.id;
    this.notify(`Новая нация ${nation.name} выделена из ${parent.name}.`, 'ok');
    Mechanics.recordStat(this, parent, 'splits');
    this.turn.phase = 'done';
    return nation;
  }

  // Collapse: серия случайных расколов нации
  collapseNation(nationId, count = 3) {
    const nation = this.nations[nationId];
    if (!nation) return [];
    const made = [];
    const times = Math.max(1, count | 0);
    this.notify(`Раскол! Лидер ${nation.name} с чертой «Раскольник» запускает серию расколов (${times}).`, 'warn');
    for (let k = 0; k < times; k++) {
      const cur = this.nations[nationId];
      if (!cur || cur.area < 8) break;
      const frac = 0.18 + this.rng.next() * 0.14;
      // Кусок, который откалывается, не должен разрезать оставшуюся территорию на несколько частей.
      const chunk = this.randomChunk(nationId, Math.max(3, Math.floor(cur.area * frac)), 3, { keepRemainderConnected: true });
      if (!chunk.length) break;
      const origin = this.originFromNation(cur);
      const child = this.createNation({
        name: this.randomNationName(), color: this.randomColor(), originId: origin.id, faithId: cur.faithId,
      });
      for (const idx of chunk) {
        if (this.owner[idx] !== cur.id) continue;
        this.owner[idx] = child.id;
        cur.area--;
        child.area++;
      }
      made.push(child);
      Mechanics.recordStat(this, cur, 'splits');
      cur.survivedCollapses = (cur.survivedCollapses || 0) + 1;
      this.notify(`В результате раскола откололась нация ${child.name}.`, 'warn');
    }
    this.lastCollapse = { parentId: nation.id, ids: made.map(n => n.id) };
    return made;
  }

  // Органический связный кусок территории нации (Disaster / Collapse):
  // рост от случайной граничной клетки по приоритету «близости к центру» с шумовой
  // лопастной границей и анизотропией; результат связный и ровно из maxCells клеток.
  // opts.keepRemainderConnected — браковать куски, разделяющие остаток нации на изолированные части
  // (с повторами и, при необходимости, с уменьшением куска).
  randomChunk(nationId, maxCells, minCells = 1, opts = null) {
    const { owner, gridW, gridH } = this;
    const inNation = new Set();
    for (let i = 0; i < owner.length; i++) if (owner[i] === nationId) inNation.add(i);
    if (!inNation.size) return [];
    const all = Array.from(inNation);
    if (Math.floor(maxCells) >= inNation.size) return all.length >= minCells ? all : [];
    // крупнейшая связная компонента территории — кусок растёт только в ней
    const comp = new Map();
    let bestComp = -1, bestSize = 0, compId = 0;
    for (const seed of all) {
      if (comp.has(seed)) continue;
      let size = 0;
      const q = [seed];
      comp.set(seed, compId);
      while (q.length) {
        const cur = q.pop();
        size++;
        const gy = (cur / gridW) | 0, gx = cur - gy * gridW;
        if (gx > 0 && inNation.has(cur - 1) && !comp.has(cur - 1)) { comp.set(cur - 1, compId); q.push(cur - 1); }
        if (gx < gridW - 1 && inNation.has(cur + 1) && !comp.has(cur + 1)) { comp.set(cur + 1, compId); q.push(cur + 1); }
        if (gy > 0 && inNation.has(cur - gridW) && !comp.has(cur - gridW)) { comp.set(cur - gridW, compId); q.push(cur - gridW); }
        if (gy < gridH - 1 && inNation.has(cur + gridW) && !comp.has(cur + gridW)) { comp.set(cur + gridW, compId); q.push(cur + gridW); }
      }
      if (size > bestSize) { bestSize = size; bestComp = compId; }
      compId++;
    }
    const inMain = new Set();
    for (const [idx, c] of comp) if (c === bestComp) inMain.add(idx);
    const keepRest = !!(opts && opts.keepRemainderConnected);
    const minWant = Math.max(1, Math.floor(minCells));
    const scales = keepRest ? [1, 0.65, 0.4] : [1];
    const border = [];
    for (const idx of inMain) {
      const gy = (idx / gridW) | 0, gx = idx - gy * gridW;
      if ((gx > 0 && owner[idx - 1] !== nationId) || (gx < gridW - 1 && owner[idx + 1] !== nationId) ||
          (gy > 0 && owner[idx - gridW] !== nationId) || (gy < gridH - 1 && owner[idx + gridW] !== nationId)) border.push(idx);
    }
    const starts = border.length ? border : Array.from(inMain);
    const maxAttempts = keepRest ? 10 : 4;
    for (const scale of scales) {
    const want = Math.max(1, Math.min(Math.floor(maxCells * scale), inMain.size));
    if (keepRest && want < minWant) continue;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const start = this.rng.pick(starts);
      const cx = (start % gridW) + 0.5, cy = ((start / gridW) | 0) + 0.5;
      const asp = 1 + this.rng.next() * 0.55;
      const rot = this.rng.next() * Math.PI;
      const cr = Math.cos(rot), sr = Math.sin(rot);
      const p1 = this.rng.next() * Math.PI * 2, p2 = this.rng.next() * Math.PI * 2, p3 = this.rng.next() * Math.PI * 2;
      const a1 = 0.10 + this.rng.next() * 0.12, a2 = 0.06 + this.rng.next() * 0.09, a3 = 0.03 + this.rng.next() * 0.04;
      const score = (idx) => {
        const gy = (idx / gridW) | 0, gx = idx - gy * gridW;
        const dx = gx + 0.5 - cx, dy = gy + 0.5 - cy;
        const u = dx * cr + dy * sr;
        const v = (-dx * sr + dy * cr) / asp;
        const d = Math.sqrt(u * u + v * v);
        const th = Math.atan2(v, u);
        const f = 1 + a1 * Math.sin(2 * th + p1) + a2 * Math.sin(3 * th + p2) + a3 * Math.sin(5 * th + p3);
        return d / Math.max(0.35, f);
      };
      // двоичная куча [score, idx]
      const heap = [];
      const push = (s, idx) => {
        heap.push([s, idx]);
        let k = heap.length - 1;
        while (k > 0) {
          const par = (k - 1) >> 1;
          if (heap[par][0] <= heap[k][0]) break;
          const tmp = heap[par]; heap[par] = heap[k]; heap[k] = tmp; k = par;
        }
      };
      const pop = () => {
        const top = heap[0];
        const last = heap.pop();
        if (heap.length) {
          heap[0] = last;
          let k = 0;
          for (;;) {
            const l = k * 2 + 1, r = l + 1;
            let m = k;
            if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
            if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
            if (m === k) break;
            const tmp = heap[m]; heap[m] = heap[k]; heap[k] = tmp; k = m;
          }
        }
        return top;
      };
      const seen = new Set([start]);
      const addNb = (cur) => {
        const gy = (cur / gridW) | 0, gx = cur - gy * gridW;
        const nb = [];
        if (gx > 0) nb.push(cur - 1);
        if (gx < gridW - 1) nb.push(cur + 1);
        if (gy > 0) nb.push(cur - gridW);
        if (gy < gridH - 1) nb.push(cur + gridW);
        for (const n of nb) {
          if (seen.has(n) || !inMain.has(n)) continue;
          seen.add(n);
          push(score(n), n);
        }
      };
      const out = [start];
      addNb(start);
      while (heap.length && out.length < want) {
        const idx = pop()[1];
        out.push(idx);
        if (out.length < want) addNb(idx);
      }
      if (out.length >= Math.max(1, minCells)) {
        if (!keepRest || this._chunkKeepsRestConnected(inMain, out)) return out;
      }
    }
    }
    return [];
  }

  // Связен ли остаток inMain после изъятия куска chunk (в 4-связности по клеткам сетки).
  _chunkKeepsRestConnected(inMain, chunk) {
    const removed = new Set(chunk);
    const rest = inMain.size - removed.size;
    if (rest <= 1) return true;
    let start = -1;
    for (const c of inMain) if (!removed.has(c)) { start = c; break; }
    if (start < 0) return true;
    const gw = this.gridW;
    const seen = new Set([start]);
    const q = [start];
    while (q.length) {
      const cur = q.pop();
      const gy = (cur / gw) | 0, gx = cur - gy * gw;
      if (gx > 0) { const n = cur - 1; if (inMain.has(n) && !removed.has(n) && !seen.has(n)) { seen.add(n); q.push(n); } }
      if (gx < gw - 1) { const n = cur + 1; if (inMain.has(n) && !removed.has(n) && !seen.has(n)) { seen.add(n); q.push(n); } }
      if (gy > 0) { const n = cur - gw; if (inMain.has(n) && !removed.has(n) && !seen.has(n)) { seen.add(n); q.push(n); } }
      if (gy < this.gridH - 1) { const n = cur + gw; if (inMain.has(n) && !removed.has(n) && !seen.has(n)) { seen.add(n); q.push(n); } }
    }
    return seen.size === rest;
  }

  // ------------------------------------------------------------- instant effects
  newLeader(nationId = this.selectedNationId) {
    const nation = this.nations[nationId];
    if (!nation) return null;
    // Задача 13: единая точка смены правителя (наследник / династия / возраст нового лидера).
    return Mechanics.onNewLeader(this, nation);
  }

  settleTribe() {
    const nation = this.selectedNation();
    if (!nation || !nation.isTribe) return false;
    nation.isTribe = false;
    this.notify(`Племя ${nation.name} осело и стало обычной нацией.`, 'ok');
    return true;
  }

  disaster() {
    const ids = this.activeNationIds.filter(id => this.nations[id].area > 0);
    if (!ids.length) return null;
    const total = ids.reduce((s, id) => s + this.nations[id].area, 0);
    let r = this.rng.next() * total, victimId = ids[0];
    for (const id of ids) { r -= this.nations[id].area; if (r <= 0) { victimId = id; break; } }
    const victim = this.nations[victimId];
    const min = Math.max(1, this.settings.mechanics.disasterMin | 0);
    const max = Math.max(min, this.settings.mechanics.disasterMax | 0);
    const want = this.rng.int(min, max);
    const maxErase = Math.max(0, Math.floor(victim.area * 0.8));
    const count = Math.min(want, maxErase);
    if (count <= 0) { this.notify('Катастрофе нечего уничтожить.', 'info'); return null; }
    const chunk = this.randomChunk(victimId, count, 1);
    const flavor = Mechanics.disasterFlavor(this, chunk);
    const areaBefore = victim.area;
    let sx = 0, sy = 0;
    for (const idx of chunk) {
      const gy = (idx / this.gridW) | 0, gx = idx - gy * this.gridW;
      sx += (gx + 0.5) * this.cellW;
      sy += (gy + 0.5) * this.cellH;
      if (this.owner[idx] === victimId) this.owner[idx] = 0;
    }
    victim.area -= chunk.length;
    if (flavor) this.notify(`${flavor.ru} обрушилась на ${victim.name}: стёрто ${chunk.length} клеток территории.`, 'warn');
    else this.notify(`Катастрофа обрушилась на ${victim.name}: стёрто ${chunk.length} клеток территории.`, 'warn');
    Mechanics.populationLoss(this, victim, chunk.length, areaBefore);
    if (victim.area <= 0) this.killNation(victimId);
    const cx = chunk.length ? sx / chunk.length : null;
    const cy = chunk.length ? sy / chunk.length : null;
    this.lastDisaster = { nationId: victimId, erased: chunk.length, cx, cy, kind: flavor ? flavor.ru : null, biome: flavor ? flavor.biome : null };
    return { nationId: victimId, erased: chunk.length };
  }

  foundReligion(name, color) {
    const nation = this.selectedNation();
    if (!nation) return null;
    if (nation.noFoundReligion) { this.notify(`${nation.name} запрещено основывать религию.`, 'warn'); return null; }
    const limit = this.settings.mechanics.limitFounding;
    if (limit > 0 && Object.keys(this.faiths).length >= limit) {
      this.notify(`Достигнут лимит числа религий (${limit}).`, 'warn');
      return null;
    }
    const faith = this.createFaith({ name: name || this.randomFaithName(), color: color || this.randomFaithColor(), foundedBy: nation.id });
    nation.faithId = faith.id;
    this.notify(`${nation.name} основала религию «${faith.name}».`, 'ok');
    Mechanics.recordStat(this, nation, 'religions');
    this.turn.phase = 'done';
    return faith;
  }

  adoptReligion(faithId, nationId = this.selectedNationId) {
    const nation = this.nations[nationId];
    const faith = this.faiths[faithId];
    if (!nation || !faith) return false;
    nation.faithId = faith.id;
    this.notify(`${nation.name} приняла религию «${faith.name}».`, 'ok');
    this.turn.phase = 'done';
    return true;
  }

  resolveSpread(targetId) {
    const nation = this.selectedNation();
    const target = this.nations[targetId];
    if (!nation || !target || target.id === nation.id) return false;
    if (!nation.faithId || !this.faiths[nation.faithId]) { this.notify('У выбранной нации нет религии.', 'warn'); return false; }
    const faith = this.faiths[nation.faithId];
    if (target.faithId === faith.id) { this.notify(`${target.name} уже исповедует «${faith.name}».`, 'info'); return false; }
    // Волна 3: светские страны и родственные веры сопротивляются обращению.
    const chk = Mechanics.canConvert(this, nation, target);
    if (!chk.ok) { if (chk.msg) this.notify(chk.msg, 'warn'); return false; }
    target.faithId = faith.id;
    Mechanics.onConverted(this, nation, target, faith);
    this.notify(`Религия «${faith.name}» распространена на ${target.name}.`, 'ok');
    this.turn.phase = 'done';
    return true;
  }

  divergeOrigin(name, color) {
    const nation = this.selectedNation();
    if (!nation) return null;
    let nm = name || nation.name;
    if (!name) {
      const used = new Set(Object.values(this.origins).map(o => o.name.toLowerCase()));
      let k = 2;
      while (used.has(nm.toLowerCase())) { nm = `${nation.name} ${['II', 'III', 'IV', 'V'][Math.min(3, k - 2)]}`; k++; }
    }
    const origin = this.createOrigin({ name: nm, color: color || this.randomColor(), kind: 'self' });
    nation.originId = origin.id;
    this.notify(`${nation.name} выделила новое происхождение: ${origin.name}.`, 'ok');
    this.turn.phase = 'done';
    return origin;
  }

  resolveUnion(targetId) {
    const into = this.selectedNation();
    const target = this.nations[targetId];
    if (!into || !target || target.id === into.id) return false;
    // Волна 3: вассал не может уйти к третьей силе; малую нацию большая делает вассалом.
    const blocked = Mechanics.unionBlocked(this, into, target);
    if (blocked) { this.notify(blocked, 'warn'); return false; }
    if (Mechanics.shouldVassalize(this, into, target)) {
      Mechanics.makeVassal(this, into.id, target.id);
      this.turn.phase = 'done';
      return true;
    }
    const { owner } = this;
    for (let i = 0; i < owner.length; i++) {
      if (owner[i] === target.id) { owner[i] = into.id; }
    }
    into.area += target.area;
    target.area = 0;
    // форты и вера переходят к поглотившей нации
    for (const f of this.forts) if (f.nationId === target.id) f.nationId = into.id;
    const oldFortsFilter = this.forts.length;
    // killNation удалит форты этой нации — поэтому временно меняем nationId (уже сделано)
    this.notify(`${into.name} аннексировала ${target.name}!`, 'ok');
    Mechanics.recordStat(this, into, 'unions');
    if (Array.isArray(this.pacts)) this.pacts = this.pacts.filter(p => p.a !== target.id && p.b !== target.id);
    this.killNation(target.id);
    this.turn.phase = 'done';
    return true;
  }

  // ------------------------------------------------------------- forts & markers
  // Глобальный радиус фортов из настроек (живо применяется ко всем фортам).
  applyFortRadius() {
    const r = Number(this.settings && this.settings.mechanics ? this.settings.mechanics.fortRadius : NaN);
    if (!Number.isFinite(r) || r <= 0) return;
    for (const f of this.forts) f.radius = r;
  }

  placeFort(x, y, name = null) {
    const nation = this.selectedNation();
    const idx = this.cellOfWorld(x, y);
    if (idx < 0 || !this.biomes[idx]) { this.notify('Форт можно поставить только на суше.', 'warn'); return null; }
    const fort = {
      id: this.nextIds.fort++, name: name || this.randomFortName(), x, y,
      radius: this.settings.mechanics.fortRadius, nationId: nation ? nation.id : 0, notes: '',
    };
    this.forts.push(fort);
    this.notify(`Построен форт «${fort.name}».`, 'ok');
    if (nation) Mechanics.recordStat(this, nation, 'built');
    if (this.turn.action && this.turn.action.kind === 'place_fort') this.turn.phase = 'done';
    return fort;
  }

  removeFort(id) {
    const before = this.forts.length;
    this.forts = this.forts.filter(f => f.id !== id);
    return this.forts.length !== before;
  }

  placeMarker(x, y, name = null, icon = null) {
    const marker = {
      id: this.nextIds.marker++, name: name || this.randomMarkerName(), x, y,
      icon: icon || '★', notes: '',
    };
    this.markers.push(marker);
    this.notify(`Поставлен маркер «${marker.name}».`, 'info');
    if (this.turn.action && this.turn.action.kind === 'place_marker') this.turn.phase = 'done';
    return marker;
  }

  removeMarker(id) {
    const before = this.markers.length;
    this.markers = this.markers.filter(m => m.id !== id);
    return this.markers.length !== before;
  }

  // ------------------------------------------------------------- notes
  setNote(kind, id, text) {
    switch (kind) {
      case 'nation': { const n = this.nations[id]; if (n) n.notes = text; break; }
      case 'origin': { const o = this.origins[id]; if (o) o.notes = text; break; }
      case 'faith': { const f = this.faiths[id]; if (f) f.notes = text; break; }
      case 'fort': { const f = this.forts.find(x => x.id === id); if (f) f.notes = text; break; }
      case 'marker': { const m = this.markers.find(x => x.id === id); if (m) m.notes = text; break; }
    }
  }

  // Подпись типа происхождения для интерфейса.
  originTypeLabel(o) {
    if (!o) return '—';
    if (o.kind === 'from') {
      const parent = o.parentNationId ? this.nations[o.parentNationId] : null;
      return `От страны «${parent ? parent.name : (o.parentName || '—')}»`;
    }
    return 'Своё';
  }

  // ------------------------------------------------------------- leaderboard
  leaderboard(kind) {
    const rows = [];
    const areaOfNation = (n) => n.area || 0;
    if (kind === 'nations') {
      for (const n of Object.values(this.nations)) {
        rows.push({ id: n.id, name: n.name, color: n.color, area: areaOfNation(n), members: 1, isTribe: n.isTribe, detail: n.leader.name });
      }
    } else if (kind === 'origins') {
      for (const o of Object.values(this.origins)) {
        const list = Object.values(this.nations).filter(n => n.originId === o.id);
        const base = list.length ? 'наций: ' + list.length : 'нет наций';
        rows.push({ id: o.id, name: o.name, color: o.color, area: list.reduce((s, n) => s + n.area, 0), members: list.length, detail: `${base} · ${this.originTypeLabel(o)}` });
      }
    } else if (kind === 'faiths') {
      for (const f of Object.values(this.faiths)) {
        const list = Object.values(this.nations).filter(n => n.faithId === f.id);
        rows.push({ id: f.id, name: f.name, color: f.color, area: list.reduce((s, n) => s + n.area, 0), members: list.length, detail: list.length ? 'наций: ' + list.length : 'нет наций' });
      }
    }
    rows.sort((a, b) => b.area - a.area || b.members - a.members || a.name.localeCompare(b.name));
    return rows;
  }

  // ------------------------------------------------------------- приоритет B: механики (п. 14–42)
  dynastyLabel(nationId = this.selectedNationId) {
    const n = nationId && typeof nationId === 'object' ? nationId : this.nations[nationId];
    return Mechanics.dynastyLabel(this, n || this.selectedNation());
  }
  leaderTitle(nationId = this.selectedNationId) {
    const n = nationId && typeof nationId === 'object' ? nationId : this.nations[nationId];
    return Mechanics.leaderTitle(n || this.selectedNation());
  }
  nationLabel(nationId = this.selectedNationId) {
    const n = nationId && typeof nationId === 'object' ? nationId : this.nations[nationId];
    return Mechanics.nationLabel(n || this.selectedNation());
  }
  makeCapital(nationId = this.selectedNationId, wx = null, wy = null) {
    if (Number.isFinite(wx) && Number.isFinite(wy)) { const c = Mechanics.setCapital(this, nationId, wx, wy); if (c) this.notify(`Назначена новая столица: ${this.nations[nationId] ? this.nations[nationId].name : ''}.`, 'ok'); return c; }
    return Mechanics.setCapitalToCenter(this, nationId);
  }
  relocateCapital(nationId = this.selectedNationId) { return Mechanics.setCapitalToCenter(this, nationId); }
  awakenDead(deadIndex) { return Mechanics.awakenDead(this, deadIndex); }
  originTree() { return Mechanics.originTree(this); }
  nationSpices(nationId = this.selectedNationId) {
    const n = nationId && typeof nationId === 'object' ? nationId : this.nations[nationId];
    return Mechanics.nationSpices(this, n || this.selectedNation());
  }
  computePopulation(nation) { return Mechanics.computePopulation(this, nation || this.selectedNation()); }
  spendCulture(nationId, amount) { return Mechanics.spendCulture(this, nationId, amount); }
  siegeFort(fortId) { return Mechanics.siegeFort(this, fortId); }
  canSiegeFort(fortId) { return Mechanics.canSiegeFort(this, fortId); }
  siegeFortAt(wx, wy) {
    let best = null, bd = Infinity;
    for (const f of this.forts) {
      const d = (f.x - wx) * (f.x - wx) + (f.y - wy) * (f.y - wy);
      const r = Math.max(f.radius || 24, 40);
      if (d <= r * r && d < bd) { bd = d; best = f; }
    }
    return best ? this.siegeFort(best.id) : false;
  }
  makeBorderPact(aId, bId) { return Mechanics.makeBorderPact(this, aId, bId); }
  takeTribute(fromId, toId) { return Mechanics.takeTribute(this, fromId, toId); }
  makeTradePact(aId, bId) { return Mechanics.makeTradePact(this, aId, bId); }
  activePacts(nationId = null) {
    const list = nationId == null ? Mechanics.activePacts(this) : Mechanics.nationPacts(this, nationId);
    return deepClone(list);
  }
  updateNicknames() { Mechanics.updateNicknames(this); }
  recomputeSpices() { Mechanics.recomputeSpices(this); }
  autoPlayTurn(nationId = null) { return Mechanics.autoPlayTurn(this, nationId); }
  forecast(steps) { return Mechanics.forecast(this, steps); }
  nameLanguages() { return Mechanics.nameLanguageOf(this); }
  // Волна 3 (P2): обёртки новых механик.
  overlayData() { return Mechanics.overlayData(this); }
  handlePickAction(wx, wy) { return Mechanics.handlePick(this, wx, wy); }
  handlePlaceAction(wx, wy) { return Mechanics.handlePlace(this, wx, wy); }
  resolveJoker(cardId) { return Mechanics.resolveJoker(this, cardId); }
  makeShrine(wx, wy, nationId = null) { return Mechanics.placeShrine(this, wx, wy, nationId); }
  buildWonder(wonderId, wx, wy) { return Mechanics.buildWonder(this, wonderId, wx, wy); }
  startEpidemic(wx, wy, opts = {}) { return Mechanics.startEpidemic(this, wx, wy, opts); }
  quarantine(epId = null) { return Mechanics.quarantine(this, epId); }
  reformReligion(name = null, color = null) { return Mechanics.reformReligion(this, name, color); }
  researchTech(nationId, id) {
    const n = nationId && typeof nationId === 'object' ? nationId : this.nations[nationId];
    return Mechanics.researchTech(this, n, id);
  }
  tradeRoutes() { return Mechanics.tradeRoutes(this); }
  activeEpidemics() { return Mechanics.activeEpidemics(this); }
  availableTechs(nation = this.selectedNation()) { return Mechanics.availableTechs(nation); }
  availableWonders() { return Mechanics.availableWonders(this); }
  heritage(nationId) { return Mechanics.vassalLabel(this, this.nations[nationId]); }
  // ------------------------------------------------------------- serialization
  toJSON() {
    return {
      version: 1,
      seed: this.seed,
      map: {
        id: this.mapId, title: this.mapTitle, width: this.width, height: this.height,
        gridW: this.gridW, gridH: this.gridH, biomes: this.map.biomes,
        polygons: this.polygons, labels: this.labels, projection: this.projection, bbox: this.bbox,
        terrain: this.terrain, rivers: this.rivers, lakes: this.lakes, assetBase: this.assetBase,
      },
      ownerB64: bytesToB64(new Uint8Array(this.owner.buffer)),
      nations: deepClone(this.nations),
      deadNations: deepClone(this.deadNations),
      origins: deepClone(this.origins),
      faiths: deepClone(this.faiths),
      forts: deepClone(this.forts),
      markers: deepClone(this.markers),
      nextIds: { ...this.nextIds },
      selectedNationId: this.selectedNationId,
      epoch: this.epoch,
      turnNumber: this.turnNumber,
      turn: {
        cardId: this.turn.cardId, phase: this.turn.phase,
        budget: this.turn.budget === Infinity ? null : this.turn.budget,
        budgetMax: this.turn.budgetMax === Infinity ? null : this.turn.budgetMax,
        action: this.turn.action ? deepClone(this.turn.action) : null,
      },
      freeDraw: this.freeDraw,
      chronicle: this.chronicle ? deepClone(this.chronicle) : null,
      lastGrowth: this.lastGrowth ? deepClone(this.lastGrowth) : null,
      turnGrowth: { ...this.turnGrowth },
      harvestBonus: this.harvestBonus ? { ...this.harvestBonus } : null,
      burnBonus: this.burnBonus ? { ...this.burnBonus } : null,
      epochTurnsLeft: this.epochTurnsLeft || 0,
      epochState: this.epochState ? deepClone(this.epochState) : null,
      lastOffer: this.lastOffer || null,
      // Машина времени: последние снимки (лёгкие, RLE-территория).
      timeTravel: this.timeTravel && Array.isArray(this.timeTravel.snaps) && this.timeTravel.snaps.length
        ? { snaps: deepClone(this.timeTravel.snaps) } : null,
      pacts: Array.isArray(this.pacts) ? deepClone(this.pacts) : [],
      nextPacts: this.nextPacts || 0,
      season: this.season ? deepClone(this.season) : null,
      nextSeasonTurn: this._nextSeasonTurn || 1,
      lastAwaken: this.lastAwaken ? { ...this.lastAwaken } : null,
      epidemics: Array.isArray(this.epidemics) ? deepClone(this.epidemics) : [],
      wonders: Array.isArray(this.wonders) ? deepClone(this.wonders) : [],
      worldEvent: this.worldEvent ? deepClone(this.worldEvent) : null,
      nextEventTurn: this._nextEventTurn || 1,
    };
  }
  static fromJSON(obj, settings = null) {
    const w = new World(obj.map, settings || DEFAULT_SETTINGS(), obj.seed || 1);
    const ownerBytes = b64ToBytes(obj.ownerB64);
    w.owner = new Uint16Array(ownerBytes.buffer, ownerBytes.byteOffset, ownerBytes.byteLength / 2).slice();
    w.nations = deepClone(obj.nations || {});
    w.deadNations = deepClone(obj.deadNations || []);
    w.origins = deepClone(obj.origins || {});
    w.faiths = deepClone(obj.faiths || {});
    // Группы и культуры удалены: старые сейвы чистим от groupId / cultureId / autoCulture.
    for (const n of Object.values(w.nations)) {
      delete n.groupId; delete n.autoCulture; delete n.autoName;
    }
    for (const o of Object.values(w.origins)) {
      if (o.kind !== 'from' && o.kind !== 'self') o.kind = 'self';
      if (o.kind !== 'from') { o.parentNationId = null; o.parentName = ''; }
      delete o.cultureId;
    }
    for (const d of w.deadNations) {
      if (d.leader && d.leader.yearsInPower == null) d.leader.yearsInPower = 0;
      if (d.leader && !Number.isFinite(d.leader.age)) d.leader.age = Mechanics.rollAdultAge(w);
    }
    w.forts = deepClone(obj.forts || []);
    // Миграция старых сейвов: радиус фортов теперь глобальный из настроек (дефолт 32 вместо 55).
    for (const f of w.forts) {
      if (!Number.isFinite(f.radius) || f.radius === 55) f.radius = w.settings.mechanics.fortRadius;
    }
    w.markers = deepClone(obj.markers || []);
    w.nextIds = { nation: 1, origin: 1, faith: 1, fort: 1, marker: 1, wonder: 1, epidemic: 1, ...(obj.nextIds || {}) };
    delete w.nextIds.group;
    // У каждой нации должно быть существующее происхождение.
    for (const n of Object.values(w.nations)) {
      if (!w.origins[n.originId]) {
        const o = w.createOrigin({ name: n.name, color: n.color, kind: 'self' });
        n.originId = o.id;
      }
      if (n.leader && n.leader.yearsInPower == null) n.leader.yearsInPower = 0;
      // Задача 13: старые сейвы без возраста — взрослый возраст + прожитые годы правления.
      if (n.leader && !Number.isFinite(n.leader.age)) n.leader.age = Mechanics.initialLeaderAge(w, n.leader.yearsInPower || 0);
      // Наследник из старых/битых сейвов: только объект с именем.
      if (n.heir != null && (typeof n.heir !== 'object' || !n.heir.name)) delete n.heir;
    }
    // Старые сейвы: цепочка «от страны» поднимается к корню (османы от персов → месопотамия от османов
    // получает то же происхождение «от персов»), промежуточные происхождения без ссылок удаляются.
    const bypassed = new Set();
    const migrateOrigin = (holder) => {
      const o = w.origins[holder.originId];
      if (!o || o.kind !== 'from') return;
      const root = w._rootOrigin(o);
      if (root && root.id !== o.id) { bypassed.add(o.id); holder.originId = root.id; }
    };
    for (const n of Object.values(w.nations)) migrateOrigin(n);
    for (const d of w.deadNations) migrateOrigin(d);
    if (bypassed.size) {
      const usedOrigins = new Set();
      for (const n of Object.values(w.nations)) usedOrigins.add(n.originId);
      for (const d of w.deadNations) if (d.originId != null) usedOrigins.add(d.originId);
      for (const id of bypassed) {
        const o = w.origins[id];
        if (o && o.kind === 'from' && !usedOrigins.has(id)) delete w.origins[id];
      }
    }
    for (const o of Object.values(w.origins)) {
      w.nextIds.origin = Math.max(w.nextIds.origin, (o.id | 0) + 1);
    }
    w.selectedNationId = obj.selectedNationId ?? null;
    w.epoch = obj.epoch ?? null;
    w.turnNumber = obj.turnNumber || 1;
    w.turn = {
      cardId: obj.turn?.cardId ?? null,
      phase: obj.turn?.phase || 'offer',
      budget: obj.turn?.budget == null ? (obj.turn?.phase === 'freedraw' ? Infinity : 0) : obj.turn.budget,
      budgetMax: obj.turn?.budgetMax == null ? (obj.turn?.phase === 'freedraw' ? Infinity : 0) : obj.turn.budgetMax,
      action: obj.turn?.action ? deepClone(obj.turn.action) : null,
    };
    w.freeDraw = !!obj.freeDraw;
    w._markSet = new Set(w.turn.action?.marked || []);
    w.chronicle = obj.chronicle || null;
    w.lastGrowth = obj.lastGrowth ? deepClone(obj.lastGrowth) : null;
    w.turnGrowth = obj.turnGrowth && typeof obj.turnGrowth === 'object' ? { ...obj.turnGrowth } : {};
    w.harvestBonus = obj.harvestBonus && typeof obj.harvestBonus === 'object' ? { ...obj.harvestBonus } : null;
    w.burnBonus = obj.burnBonus && typeof obj.burnBonus === 'object' ? { ...obj.burnBonus } : null;
    w.epochTurnsLeft = Number(obj.epochTurnsLeft) || 0;
    w.epochState = obj.epochState && typeof obj.epochState === 'object' ? deepClone(obj.epochState) : null;
    w.lastOffer = obj.lastOffer || null;
    const tt = obj.timeTravel && Array.isArray(obj.timeTravel.snaps) ? obj.timeTravel.snaps : [];
    w.timeTravel = { snaps: tt.filter(x => x && x.data).map(x => deepClone(x)).slice(-(BALANCE.timeTravel.maxSnaps || 10)) };
    w.pacts = Array.isArray(obj.pacts) ? deepClone(obj.pacts) : [];
    w.nextPacts = Number(obj.nextPacts) || 0;
    w.season = obj.season && typeof obj.season === 'object' ? deepClone(obj.season) : null;
    w._nextSeasonTurn = Number.isFinite(Number(obj.nextSeasonTurn)) ? Number(obj.nextSeasonTurn) : 1;
    w.lastAwaken = obj.lastAwaken && typeof obj.lastAwaken === 'object' ? { ...obj.lastAwaken } : null;
    w.epidemics = Array.isArray(obj.epidemics) ? deepClone(obj.epidemics) : [];
    w.wonders = Array.isArray(obj.wonders) ? deepClone(obj.wonders) : [];
    w.worldEvent = obj.worldEvent && typeof obj.worldEvent === 'object' ? deepClone(obj.worldEvent) : null;
    w._nextEventTurn = Number(obj.nextEventTurn) || 1;
    // Пересчёт площадей (защита от рассинхрона)
    for (const n of Object.values(w.nations)) n.area = 0;
    for (let i = 0; i < w.owner.length; i++) {
      const id = w.owner[i];
      if (id && w.nations[id]) w.nations[id].area++;
    }
    return w;
  }
}
