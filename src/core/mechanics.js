// Опциональные механики разделов 2–3 UPDATES.md (п. 14, 15, 21, 23, 24, 26–29, 33, 36, 38, 39, 41, 42).
// Все функции включаются флагами settings.mechanics (по умолчанию выключены) и не меняют поведение игры,
// пока флаг не включён. Модуль не импортирует world.js (только BALANCE/content), чтобы не было циклов.
import { BALANCE } from '../config/balance.js';
import {
  LEADER_NAMES, LANGUAGES_FOR_NAMES, CARD_MAP, TRAIT_MAP,
  LEADER_NAMES_BY_LANG, DYNASTY_NAMES_BY_LANG, FAITH_PARTS_BY_LANG, MARKER_NAMES_BY_LANG,
} from '../config/content.js';

const mech = (w) => (w && w.settings && w.settings.mechanics) || {};
function langKey(w, key) {
  const v = mech(w)[key];
  return LANGUAGES_FOR_NAMES.includes(v) ? v : null;
}

// ---------------------------------------------------------------- 24. язык названий
function pickUnique(w, pool, taken = []) {
  const used = new Set(taken.filter(Boolean).map(s => String(s).toLowerCase()));
  for (let i = 0; i < 24; i++) {
    const v = w.rng.pick(pool);
    if (!used.has(String(v).toLowerCase())) return v;
  }
  return w.rng.pick(pool);
}
export function pickLeaderName(w) {
  const lang = langKey(w, 'langLeaders');
  const pool = lang ? LEADER_NAMES_BY_LANG[lang] : LEADER_NAMES;
  return pickUnique(w, pool, Object.values(w.nations).map(n => n.leader && n.leader.name));
}
export function pickFortLanguage(w) {
  return langKey(w, 'langForts') || w.rng.pick(LANGUAGES_FOR_NAMES);
}
export function pickMarkerName(w) {
  const lang = langKey(w, 'langMarkers');
  const pool = lang ? MARKER_NAMES_BY_LANG[lang] : null;
  if (!pool) return null;
  return pickUnique(w, pool, w.markers.map(m => m.name));
}
// Части имени религии по выбранному языку (или null — использовать старый английский пул).
export function faithParts(w) {
  const lang = langKey(w, 'langFaiths');
  return lang ? FAITH_PARTS_BY_LANG[lang] : null;
}
export function pickFaithName(w) {
  const parts = faithParts(w);
  if (!parts) return null;
  const taken = new Set(Object.values(w.faiths).map(f => f.name));
  for (let i = 0; i < 24; i++) {
    const n = w.rng.pick(parts[0]) + ' ' + w.rng.pick(parts[1]);
    if (!taken.has(n)) return n;
  }
  return w.rng.pick(parts[0]) + ' ' + w.rng.pick(parts[1]) + ' ' + w.rng.int(2, 99);
}
export function nameLanguageOf(w) {
  return {
    leaders: langKey(w, 'langLeaders') || 'any',
    forts: langKey(w, 'langForts') || 'any',
    faiths: langKey(w, 'langFaiths') || 'any',
    markers: langKey(w, 'langMarkers') || 'any',
  };
}

// ---------------------------------------------------------------- 14. династии
function pickDynasty(w, avoidName = null) {
  const lang = langKey(w, 'langLeaders');
  const pool = lang ? DYNASTY_NAMES_BY_LANG[lang] : Object.values(DYNASTY_NAMES_BY_LANG).flat();
  const taken = new Set();
  for (const n of Object.values(w.nations)) if (n.dynasty && n.dynasty.name) taken.add(n.dynasty.name);
  if (avoidName) taken.add(avoidName);
  for (let i = 0; i < 20; i++) {
    const v = w.rng.pick(pool);
    if (!taken.has(v) || i > 12) return v;
  }
  return w.rng.pick(pool);
}
function pluralRulers(n) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return 'правителей';
  if (b === 1) return 'правитель';
  if (b >= 2 && b <= 4) return 'правителя';
  return 'правителей';
}
export function assignDynasty(w, nation) {
  nation.dynasty = { name: pickDynasty(w), rulers: 1 };
  return nation.dynasty;
}
export function onNationCreated(w, nation) {
  if (mech(w).dynasties && !nation.dynasty) assignDynasty(w, nation);
  if (mech(w).leaderTitles && !nation.stats) nation.stats = {};
}
export function dynastyLabel(w, nation) {
  if (!nation || !nation.dynasty) return '';
  const n = nation.dynasty.rulers || 1;
  return `Дом ${nation.dynasty.name}, ${n} ${pluralRulers(n)}`;
}
export function romanFor(n) {
  const list = BALANCE.dynasty.numerals || [];
  return list[n - 2] || String(n);
}
// «Новый лидер»: с включёнными династиями чаще продолжает дом (имя с римской цифрой),
// иногда сменяет династию. С выключенными — прежнее поведение и прежний текст.
export function onNewLeader(w, nation) {
  if (!mech(w).dynasties) {
    nation.leader = w.generateLeader();
    const tt = TRAIT_MAP[nation.leader.traits[0]];
    w.notify(`Новый лидер ${nation.name}: ${nation.leader.name} (${tt ? tt.name : '—'}).`, 'info');
    return nation.leader;
  }
  if (!nation.dynasty) assignDynasty(w, nation);
  const base = pickLeaderName(w);
  const cont = w.rng.next() < (BALANCE.dynasty.continueChance ?? 0.7);
  let leader;
  let switchedFrom = null;
  if (cont) {
    nation.dynasty.rulers = (nation.dynasty.rulers || 1) + 1;
    leader = w.generateLeader();
    leader.name = `${base} ${romanFor(nation.dynasty.rulers)}`;
  } else {
    switchedFrom = nation.dynasty.name;
    nation.dynasty = { name: pickDynasty(w, switchedFrom), rulers: 1 };
    leader = w.generateLeader();
  }
  leader.title = null;
  leader.yearsInPower = 0;
  leader.areaGained = 0;
  nation.leader = leader;
  const tt = TRAIT_MAP[leader.traits[0]];
  w.notify(`Новый лидер ${nation.name}: ${leader.name} (${tt ? tt.name : '—'}), ${dynastyLabel(w, nation)}.`, 'info');
  if (switchedFrom) w.notify(`${nation.name}: династия сменилась — Дом ${switchedFrom} уступил место Дому ${nation.dynasty.name}.`, 'info');
  return leader;
}
const TRAIT_NAMES = {
  conqueror: 'Завоеватель', expansionist: 'Экспансионист', the_great: 'Великий', divisive: 'Раскольник',
  isolationist: 'Изоляционист', uniter: 'Объединитель', peaceful: 'Миротворец', tolerant: 'Толерантный',
  zealous: 'Фанатик', useless: 'Бесполезный', coward: 'Трус',
};

// ---------------------------------------------------------------- 15. титулы лидеров
export function recordStat(w, nation, key, n = 1) {
  if (!nation || !n) return;
  if (!mech(w).leaderTitles) return;
  nation.stats = nation.stats || {};
  nation.stats[key] = (nation.stats[key] || 0) + n;
  updateTitle(w, nation);
}
export function updateTitle(w, nation) {
  if (!mech(w).leaderTitles || !nation || !nation.leader) return null;
  const s = nation.stats || {};
  const T = BALANCE.titles;
  let title = null;
  const culture = Number(nation.culture) || 0;
  if ((s.captured || 0) >= T.conqueror) title = T.names.conqueror;
  else if ((s.unions || 0) >= T.peacemaker) title = T.names.peacemaker;
  else if ((s.built || 0) >= T.builder) title = T.names.builder;
  else if ((s.religions || 0) >= T.enlightener && culture >= T.cultureMin) title = T.names.enlightener;
  else if ((s.splits || 0) >= T.schismatic) title = T.names.schismatic;
  if (!title) return null;
  if (nation.leader.title === title) return title;
  nation.leader.title = title;
  nation.titleHistory = nation.titleHistory || [];
  nation.titleHistory.push({ title, leader: nation.leader.name, turn: w.turnNumber });
  w.notify(`${nation.name}: лидер ${nation.leader.name} получает титул «${title}».`, 'ok');
  return title;
}
export function leaderTitle(nation) {
  return (nation && nation.leader && nation.leader.title) || '';
}

// ---------------------------------------------------------------- 21. столицы
export function setCapital(w, nationId, wx, wy) {
  const n = w.nations[nationId];
  if (!n || !Number.isFinite(wx) || !Number.isFinite(wy)) return null;
  n.capital = { x: wx, y: wy };
  n.capitalLost = false;
  return n.capital;
}
export function setCapitalToCenter(w, nationId, { silent = false } = {}) {
  const n = w.nations[nationId];
  if (!n || n.area <= 0) return null;
  let sx = 0, sy = 0, cnt = 0;
  const { owner, gridW, cellW, cellH } = w;
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== nationId) continue;
    const gy = (i / gridW) | 0, gx = i - gy * gridW;
    sx += (gx + 0.5) * cellW; sy += (gy + 0.5) * cellH; cnt++;
  }
  if (!cnt) return null;
  const cap = setCapital(w, nationId, sx / cnt, sy / cnt);
  if (!silent) w.notify(`Столица ${n.name} перенесена в центр страны.`, 'info');
  return cap;
}
export function capitalMult(w, nation, idx) {
  if (!mech(w).capitals || !nation || !nation.capital) return 1;
  const c = w.cellCenter(idx);
  const dx = c.x - nation.capital.x, dy = c.y - nation.capital.y;
  const r = BALANCE.capitals.radiusPx || 18;
  return dx * dx + dy * dy <= r * r ? (BALANCE.capitals.costMult || 2.5) : 1;
}
export function onCellCaptured(w, painter, other, idx) {
  if (!other) return;
  recordStat(w, painter, 'captured');
  if (mech(w).capitals && other.capital) {
    const c = w.cellCenter(idx);
    const dx = c.x - other.capital.x, dy = c.y - other.capital.y;
    const r = BALANCE.capitals.radiusPx || 18;
    if (dx * dx + dy * dy <= r * r) {
      other.capital = null;
      other.capitalLost = true;
      other.capitalLostTurn = w.turnNumber;
      w.notify(`Столица ${other.name} пала! Риск раскола вырос, пока столица не перенесена.`, 'warn');
    }
  }
}
export function noCapitalSplitMult(w, nation, cardId) {
  if (!mech(w).capitals || !nation || !nation.capitalLost) return 1;
  if (cardId !== 'split_regular' && cardId !== 'split_small') return 1;
  return 1 + (BALANCE.capitals.noCapitalSplitBoost || 0.5);
}

// ---------------------------------------------------------------- 23. пробуждение мёртвых
function placeCellsAround(w, nation, center, maxCells, radiusPx) {
  if (!center) return 0;
  const { gridW, gridH, cellW, cellH, owner, biomes } = w;
  const cgy = Math.floor(center.y / cellH), cgx = Math.floor(center.x / cellW);
  const rgx = Math.ceil(radiusPx / cellW) + 1, rgy = Math.ceil(radiusPx / cellH) + 1;
  const cands = [];
  for (let gy = Math.max(0, cgy - rgy); gy <= Math.min(gridH - 1, cgy + rgy); gy++) {
    for (let gx = Math.max(0, cgx - rgx); gx <= Math.min(gridW - 1, cgx + rgx); gx++) {
      const idx = gy * gridW + gx;
      if (owner[idx] !== 0 || !biomes[idx]) continue;
      const x = (gx + 0.5) * cellW - center.x, y = (gy + 0.5) * cellH - center.y;
      const d2 = x * x + y * y;
      if (d2 > radiusPx * radiusPx) continue;
      cands.push([d2, idx]);
    }
  }
  cands.sort((a, b) => a[0] - b[0]);
  let added = 0;
  for (const [, idx] of cands) {
    if (added >= maxCells) break;
    owner[idx] = nation.id;
    nation.area++;
    added++;
  }
  return added;
}
function hasFreeLandNear(w, center, radiusPx) {
  const { gridW, gridH, cellW, cellH, owner, biomes } = w;
  const cgy = Math.floor(center.y / cellH), cgx = Math.floor(center.x / cellW);
  const rgx = Math.ceil(radiusPx / cellW) + 1, rgy = Math.ceil(radiusPx / cellH) + 1;
  for (let gy = Math.max(0, cgy - rgy); gy <= Math.min(gridH - 1, cgy + rgy); gy++) {
    for (let gx = Math.max(0, cgx - rgx); gx <= Math.min(gridW - 1, cgx + rgx); gx++) {
      const idx = gy * gridW + gx;
      if (owner[idx] !== 0 || !biomes[idx]) continue;
      const x = (gx + 0.5) * cellW - center.x, y = (gy + 0.5) * cellH - center.y;
      if (x * x + y * y <= radiusPx * radiusPx) return true;
    }
  }
  return false;
}
// Ручное пробуждение (кнопка «Пробудить» у исчезнувшей нации).
export function awakenDead(w, deadIndex) {
  const dead = w.deadNations[deadIndex];
  if (!dead) return null;
  const nation = w.reviveNation(deadIndex);
  if (!nation) return null;
  if (dead.dynasty) nation.dynasty = { ...dead.dynasty };
  let added = 0;
  if (dead.lastCenter) added = placeCellsAround(w, nation, dead.lastCenter, BALANCE.awaken.cells || 24, BALANCE.awaken.radiusPx || 110);
  w.lastAwaken = { nationId: nation.id, x: dead.lastCenter ? dead.lastCenter.x : null, y: dead.lastCenter ? dead.lastCenter.y : null, cells: added, turn: w.turnNumber };
  w.notify(`Восстание! Нация ${nation.name} пробудилась из пепла${added ? ' и заняла ' + added + ' клеток' : ''}.`, 'ok');
  return nation;
}
// Автоматическое пробуждение раз в несколько ходов (шанс из настроек).
export function tryAutoAwaken(w) {
  if (!mech(w).awakenDead) return null;
  if (!w.deadNations || !w.deadNations.length) return null;
  const raw = Number(mech(w).awakenChance);
  const chance = Number.isFinite(raw) ? Math.max(0, Math.min(1, raw)) : BALANCE.awaken.chance;
  if (chance <= 0) return null;
  // сначала проверяем, есть ли вообще кандидаты, и только потом бросаем кубик (детерминизм rng)
  const minAge = BALANCE.awaken.minTurnsAfterDeath || 2;
  const cands = [];
  w.deadNations.forEach((d, i) => {
    if (!d.lastCenter) return;
    if ((w.turnNumber - (d.diedTurn || 0)) < minAge) return;
    if (hasFreeLandNear(w, d.lastCenter, BALANCE.awaken.radiusPx || 110)) cands.push(i);
  });
  if (!cands.length) return null;
  if (w.rng.next() >= chance) return null;
  return awakenDead(w, w.rng.pick(cands));
}

// ---------------------------------------------------------------- 17. древо происхождений
export function originTree(w) {
  const nodes = new Map();
  for (const o of Object.values(w.origins || {})) {
    nodes.set(o.id, {
      id: o.id, name: o.name, color: o.color, kind: o.kind,
      parentNationId: o.parentNationId ?? null, parentName: o.parentName || '',
      nations: [], children: [],
    });
  }
  for (const n of Object.values(w.nations || {})) {
    const node = n.originId != null ? nodes.get(n.originId) : null;
    if (node) node.nations.push({ id: n.id, name: n.name, color: n.color, alive: true });
  }
  for (const d of w.deadNations || []) {
    const node = d.originId != null ? nodes.get(d.originId) : null;
    if (node) node.nations.push({ id: d.id, name: d.name, color: d.color, alive: false });
  }
  const originOfNation = (id) => {
    const n = (w.nations && w.nations[id]) || (w.deadNations || []).find(d => d.id === id);
    return n && n.originId != null ? n.originId : null;
  };
  const roots = [];
  for (const node of nodes.values()) {
    const parentOrigin = node.kind === 'from' && node.parentNationId != null ? originOfNation(node.parentNationId) : null;
    if (parentOrigin != null && parentOrigin !== node.id && nodes.has(parentOrigin)) {
      nodes.get(parentOrigin).children.push(node);
    } else {
      roots.push(node);
    }
  }
  // страховка от циклов: узлы, недостижимые из корней, добавляем в корни
  const seen = new Set();
  const mark = (node) => { if (seen.has(node)) return; seen.add(node); for (const ch of node.children) mark(ch); };
  for (const r of roots) mark(r);
  for (const node of nodes.values()) if (!seen.has(node)) { roots.push(node); mark(node); }
  return roots;
}

// ---------------------------------------------------------------- 26. прозвища наций
export function updateNicknames(w) {
  if (!mech(w).nicknames) return;
  const N = BALANCE.nicknames;
  const ids = w.activeNationIds;
  if (!ids.length) return;
  let top = null, topArea = -1;
  for (const id of ids) {
    const n = w.nations[id];
    if (n.area > topArea) { topArea = n.area; top = n; }
  }
  const faithCount = {};
  for (const id of ids) {
    const f = w.nations[id].faithId;
    if (f && w.faiths[f]) faithCount[f] = (faithCount[f] || 0) + 1;
  }
  for (const id of ids) {
    const n = w.nations[id];
    if (!n.firstTurn) n.firstTurn = w.turnNumber;
    if (w.epoch) {
      if (!Array.isArray(n.epochsSeen)) n.epochsSeen = [];
      if (!n.epochsSeen.includes(w.epoch)) n.epochsSeen.push(w.epoch);
    }
    n.topStreak = (n === top && ids.length > 1) ? (n.topStreak || 0) + 1 : 0;
    let nick = null;
    if ((n.topStreak || 0) >= N.greatStreak) nick = N.names.great;
    else if ((n.epochsSeen || []).length >= N.ancientEpochs) nick = N.names.ancient;
    else if (n.faithId && ids.length >= 2 && (faithCount[n.faithId] || 0) * 2 > ids.length) nick = N.names.sacred;
    else if ((n.survivedCollapses || 0) >= N.schismsSurvived) nick = N.names.unbroken;
    else if ((w.turnNumber - n.firstTurn) < N.youngTurns) nick = N.names.young;
    if (nick !== (n.nickname || null)) {
      n.nickname = nick;
      if (nick) w.notify(`Нация ${n.name} получает прозвище «${nick}».`, 'info');
    }
  }
}
export function nationLabel(nation) {
  if (!nation) return '';
  return nation.nickname ? `${nation.name} «${nation.nickname}»` : nation.name;
}

// ---------------------------------------------------------------- 27. приправы (ресурсы биомов)
export function recomputeSpices(w) {
  const cfg = BALANCE.spices;
  const keys = Object.keys(cfg.names);
  const empty = () => { const o = {}; for (const k of keys) o[k] = 0; return o; };
  for (const n of Object.values(w.nations)) n.spices = empty();
  const { owner, biomes, gridW, gridH } = w;
  for (let i = 0; i < owner.length; i++) {
    const id = owner[i];
    if (!id) continue;
    const n = w.nations[id];
    if (!n) continue;
    if (!n.spices) n.spices = empty();
    const b = biomes[i];
    if (!b) continue;
    const res = cfg.perCell[b];
    if (res) n.spices[res] = (n.spices[res] || 0) + 1;
    // побережье: клетка суши рядом с водой
    const gx = i % gridW, gy = (i / gridW) | 0;
    let coast = false;
    if (gx > 0 && !biomes[i - 1]) coast = true;
    else if (gx < gridW - 1 && !biomes[i + 1]) coast = true;
    else if (gy > 0 && !biomes[i - gridW]) coast = true;
    else if (gy < gridH - 1 && !biomes[i + gridW]) coast = true;
    if (coast) n.spices[cfg.coastal] = (n.spices[cfg.coastal] || 0) + 1;
  }
  for (const n of Object.values(w.nations)) {
    let t = 0;
    for (const k of keys) t += n.spices[k] || 0;
    n.spices.total = t;
  }
  w._spicesTurn = w.turnNumber;
}
export function nationSpices(w, nation) {
  if (!nation) return null;
  if (!mech(w).spices) return nation.spices || null;
  if (!nation.spices || w._spicesTurn !== w.turnNumber) recomputeSpices(w);
  return nation.spices || null;
}
export function spicesText(nation) {
  if (!nation || !nation.spices) return '';
  const names = BALANCE.spices.names;
  return Object.keys(names).filter(k => nation.spices[k] > 0).map(k => `${names[k]} ${nation.spices[k]}`).join(', ');
}

// ---------------------------------------------------------------- 28. население
export function populationLoss(w, nation, erased, areaBefore) {
  if (!nation || !mech(w).population) return;
  const frac = areaBefore > 0 ? erased / areaBefore : 0;
  const k = (BALANCE.population.disasterLoss ?? 0.5) * frac;
  nation.population = Math.max(0, Math.round((Number(nation.population) || 0) * (1 - k)));
}
export function computePopulation(w, nation) {
  if (!nation) return 0;
  const P = BALANCE.population;
  const { owner, biomes } = w;
  let total = 0;
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== nation.id) continue;
    total += BALANCE.biomeCost[biomes[i]] || 1;
  }
  const fortCount = w.forts.filter(f => f.nationId === nation.id).length;
  const fortMult = 1 + Math.min(P.fortCap ?? 0.6, fortCount * (P.fortBonus ?? 0.15));
  const capMult = (mech(w).capitals && nation.capital) ? 1 + (P.capitalBonus ?? 0.2) : 1;
  return Math.round(total * (P.perCell ?? 20) * fortMult * capMult);
}
function tickPopulation(w) {
  if (!mech(w).population) return;
  const P = BALANCE.population;
  const sums = {};
  const { owner, biomes } = w;
  for (let i = 0; i < owner.length; i++) {
    const id = owner[i];
    if (!id || !w.nations[id]) continue;
    sums[id] = (sums[id] || 0) + (BALANCE.biomeCost[biomes[i]] || 1);
  }
  for (const n of Object.values(w.nations)) {
    if (n.area <= 0) { n.population = 0; continue; }
    const fortCount = w.forts.filter(f => f.nationId === n.id).length;
    const fortMult = 1 + Math.min(P.fortCap ?? 0.6, fortCount * (P.fortBonus ?? 0.15));
    const capMult = (mech(w).capitals && n.capital) ? 1 + (P.capitalBonus ?? 0.2) : 1;
    const target = Math.round((sums[n.id] || 0) * (P.perCell ?? 20) * fortMult * capMult);
    const cur = Number(n.population) || 0;
    if (!cur) n.population = Math.min(target, Math.round(target * (P.growthPerTurn ?? 0.03)) + 1);
    else if (cur < target) n.population = Math.min(target, Math.round(cur + target * (P.growthPerTurn ?? 0.03)));
    else n.population = target;
  }
}

// ---------------------------------------------------------------- 29. культура
export function spendCulture(w, nationId, amount) {
  const n = w.nations[nationId];
  const cost = Number(amount) || 0;
  if (!n || cost < 0 || (Number(n.culture) || 0) < cost) return false;
  n.culture = Math.round(((Number(n.culture) || 0) - cost) * 10) / 10;
  return true;
}
function tickCulture(w) {
  if (!mech(w).culture) return;
  const C = BALANCE.culture;
  const tradePacts = {};
  for (const p of (w.pacts || [])) {
    if (p.type !== 'trade') continue;
    tradePacts[p.a] = (tradePacts[p.a] || 0) + 1;
    tradePacts[p.b] = (tradePacts[p.b] || 0) + 1;
  }
  for (const n of Object.values(w.nations)) {
    const forts = w.forts.filter(f => f.nationId === n.id).length;
    let gain = C.perTurn + forts * C.fort + (n.faithId && w.faiths[n.faithId] ? C.religion : 0) + (tradePacts[n.id] || 0) * (C.trade ?? 0.5);
    if (mech(w).capitals && n.capital) gain += C.capital;
    n.culture = Math.round(((Number(n.culture) || 0) + gain) * 10) / 10;
    if (mech(w).leaderTitles) updateTitle(w, n);
  }
}

// ---------------------------------------------------------------- 33. сезоны и климат
function tickSeasons(w) {
  if (!mech(w).seasons) return;
  const S = BALANCE.seasons;
  if (w.season && w.turnNumber >= (w.season.untilTurn || 0)) {
    w.notify(`Сезон «${w.season.ru}» закончился. Погода снова спокойная.`, 'info');
    w.season = null;
  }
  const nextTurn = w._nextSeasonTurn || 1;
  if (!w.season && w.turnNumber >= nextTurn) {
    const def = w.rng.pick(S.list);
    w.season = { id: def.id, ru: def.ru, desc: def.desc, sinceTurn: w.turnNumber, untilTurn: w.turnNumber + (S.duration || 4) };
    w._nextSeasonTurn = w.turnNumber + (S.everyTurns || 8);
    w.notify(`Сезон: «${def.ru}» — ${def.desc}. (до хода ${w.season.untilTurn})`, 'info');
  }
}
export function seasonCostMult(w, idx) {
  if (!mech(w).seasons || !w.season) return 1;
  const def = BALANCE.seasons.list.find(s => s.id === w.season.id);
  return (def && def.biomeCost && def.biomeCost[w.biomes[idx]]) || 1;
}

// ---------------------------------------------------------------- 36. бедствия по биомам
export function disasterFlavor(w, chunk) {
  if (!mech(w).biomeDisasters) return null;
  const counts = {};
  for (const idx of chunk) {
    const b = w.biomes[idx];
    if (b) counts[b] = (counts[b] || 0) + 1;
  }
  let best = 0, bestN = -1;
  for (const k of Object.keys(counts)) {
    if (counts[k] > bestN) { bestN = counts[k]; best = Number(k); }
  }
  const def = BALANCE.biomeDisasters[best];
  if (!def) return null;
  return { biome: best, ru: def.ru, short: def.short };
}

// ---------------------------------------------------------------- 38. осада форта
export function canSiegeFort(w, fortId) {
  if (!mech(w).siege) return { ok: false, reason: 'off' };
  const fort = (w.forts || []).find(f => f.id === fortId);
  if (!fort) return { ok: false, reason: 'none' };
  const nation = w.selectedNation();
  if (!nation) return { ok: false, reason: 'no-nation' };
  if (fort.nationId === nation.id) return { ok: false, reason: 'own' };
  const a = w.turn.action;
  if (w.freeDraw || w.turn.phase !== 'active' || !a || a.kind !== 'draw' || a.mode !== 'expand') return { ok: false, reason: 'phase' };
  const cost = BALANCE.siege.cost;
  if (w.turn.budget < cost) return { ok: false, reason: 'budget' };
  return { ok: true, fort, nation, cost };
}
const SIEGE_TEXT = {
  off: 'Осада фортов выключена в настройках механик.',
  none: 'Форт не найден.',
  'no-nation': 'Сначала выберите нацию.',
  own: 'Нельзя осадить собственный форт.',
  phase: 'Осада доступна только во время рисования картой расширения (запас кисти).',
  budget: 'Недостаточно запаса кисти для осады форта.',
};
export function siegeFort(w, fortId) {
  const r = canSiegeFort(w, fortId);
  if (!r.ok) {
    if (r.reason !== 'off') w.notify(SIEGE_TEXT[r.reason] || 'Осада невозможна.', 'warn');
    return false;
  }
  w.turn.budget -= r.cost;
  w.forts = w.forts.filter(f => f.id !== r.fort.id);
  const ownerN = w.nations[r.fort.nationId];
  w.notify(`${r.nation.name} осадила и разрушила форт «${r.fort.name}»${ownerN ? ' нации ' + ownerN.name : ''} (−${r.cost} DP).`, 'ok');
  return true;
}

// ---------------------------------------------------------------- 39. пакты и дань
export function borderBlocks(w, aId, bId) {
  if (!mech(w).pacts || !aId || !bId) return false;
  const p = (w.pacts || []).find(x => x.type === 'border' && ((x.a === aId && x.b === bId) || (x.a === bId && x.b === aId)));
  return !!p && (p.untilTurn || 0) >= w.turnNumber;
}
export function makeBorderPact(w, aId, bId) {
  if (!mech(w).pacts) return null;
  const a = w.nations[aId], b = w.nations[bId];
  if (!a || !b || a.id === b.id) return null;
  if (borderBlocks(w, aId, bId)) { w.notify(`Пакт о границах между ${a.name} и ${b.name} уже действует.`, 'info'); return null; }
  const pact = {
    id: (w.nextPacts = (w.nextPacts || 0) + 1), type: 'border', a: aId, b: bId,
    sinceTurn: w.turnNumber, untilTurn: w.turnNumber + (BALANCE.pacts.borderTurns || 4),
  };
  w.pacts.push(pact);
  w.notify(`Пакт о границах между ${a.name} и ${b.name} заключён (до хода ${pact.untilTurn}).`, 'ok');
  return pact;
}
export function takeTribute(w, fromId, toId) {
  if (!mech(w).pacts) return false;
  const from = w.nations[fromId], to = w.nations[toId];
  if (!from || !to || from.id === to.id) return false;
  if (from.tributeOwed && from.tributeOwed.turn === w.turnNumber + 1) { w.notify(`${from.name} уже платит дань в следующем ходу.`, 'warn'); return false; }
  const pct = BALANCE.pacts.tributePct || 0.25;
  const turn = w.turnNumber + 1;
  from.tributeOwed = { to: toId, pct, turn };
  to.tributeIn = { from: fromId, pct, turn };
  w.notify(`${to.name} наложила дань на ${from.name}: ${Math.round(pct * 100)}% запаса кисти следующего хода.`, 'ok');
  return true;
}
export function makeTradePact(w, aId, bId) {
  if (!mech(w).pacts) return null;
  const a = w.nations[aId], b = w.nations[bId];
  if (!a || !b || a.id === b.id) return null;
  const ex = (w.pacts || []).find(p => p.type === 'trade' && ((p.a === aId && p.b === bId) || (p.a === bId && p.b === aId)));
  if (ex) return ex;
  const pact = { id: (w.nextPacts = (w.nextPacts || 0) + 1), type: 'trade', a: aId, b: bId, sinceTurn: w.turnNumber, untilTurn: 0 };
  w.pacts.push(pact);
  w.notify(`Торговое соглашение между ${a.name} и ${b.name} заключено.`, 'ok');
  return pact;
}
export function tributeMult(w, nation) {
  if (!nation) return 1;
  let m = 1;
  const t = w.turnNumber;
  if (nation.tributeOwed && nation.tributeOwed.turn === t) m *= 1 - (nation.tributeOwed.pct || 0);
  if (nation.tributeIn && nation.tributeIn.turn === t) m *= 1 + (nation.tributeIn.pct || 0);
  return m;
}
export function activePacts(w) {
  return (w.pacts || []).filter(p => p.type !== 'border' || (p.untilTurn || 0) >= w.turnNumber);
}
export function nationPacts(w, nationId) {
  return activePacts(w).filter(p => p.a === nationId || p.b === nationId);
}
function tickPacts(w) {
  if (!Array.isArray(w.pacts)) w.pacts = [];
  const before = w.pacts.length;
  for (const p of w.pacts.slice()) {
    if (p.type === 'border' && (p.untilTurn || 0) < w.turnNumber) {
      const a = w.nations[p.a], b = w.nations[p.b];
      w.notify(`Пакт о границах${a && b ? ` между ${a.name} и ${b.name}` : ''} истёк.`, 'info');
    }
  }
  w.pacts = w.pacts.filter(p => !(p.type === 'border' && (p.untilTurn || 0) < w.turnNumber));
  for (const n of Object.values(w.nations)) {
    if (n.tributeOwed && n.tributeOwed.turn < w.turnNumber) n.tributeOwed = null;
    if (n.tributeIn && n.tributeIn.turn < w.turnNumber) n.tributeIn = null;
  }
  return before !== w.pacts.length;
}

// ---------------------------------------------------------------- общий тик в конце хода
export function onTurnFinished(w) {
  if (mech(w).culture) tickCulture(w);
  if (mech(w).population) tickPopulation(w);
  if (mech(w).spices) recomputeSpices(w);
  if (mech(w).nicknames) updateNicknames(w);
  if (mech(w).seasons) tickSeasons(w);
  if (mech(w).capitals) {
    for (const n of Object.values(w.nations)) {
      if (!n.capital && !n.capitalLost && n.area > 0) setCapitalToCenter(w, n.id, { silent: true });
    }
  }
  tickPacts(w);
  if (mech(w).awakenDead) tryAutoAwaken(w);
}

// ---------------------------------------------------------------- 41. «Котёл варится»: ИИ-ходы
const STRATEGY = {
  conqueror: ['expand_large', 'expand_medium', 'union', 'expand_small'],
  expansionist: ['expand_large', 'expand_medium', 'expand_small', 'union'],
  the_great: ['expand_medium', 'union', 'expand_large'],
  divisive: ['split_regular', 'split_small', 'diverge_origin'],
  isolationist: ['expand_small', 'expand_medium', 'build_castle'],
  uniter: ['union', 'expand_small', 'found_religion'],
  peaceful: ['union', 'expand_small', 'found_religion', 'adopt_religion'],
  tolerant: ['adopt_religion', 'spread_religion', 'union'],
  zealous: ['found_religion', 'spread_religion', 'expand_small'],
  useless: ['expand_small', 'expand_medium'],
  coward: ['expand_small', 'union'],
};
function pickStrategyCard(w, nation, list) {
  const trait = (nation && nation.leader && nation.leader.traits && nation.leader.traits[0]) || '';
  for (const id of (STRATEGY[trait] || [])) if (list.includes(id)) return id;
  return w.rng.pick(list);
}
function randomOwnedCell(w, nationId) {
  const cells = [];
  for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === nationId && w.biomes[i]) cells.push(i);
  if (!cells.length) return null;
  return w.cellCenter(w.rng.pick(cells));
}
function randomLandCell(w) {
  const cells = [];
  for (let i = 0; i < w.biomes.length; i++) if (w.biomes[i]) cells.push(i);
  if (!cells.length) return null;
  return w.cellCenter(w.rng.pick(cells));
}
// ИИ-расширение: растёт от границы нации, пока хватает запаса кисти (учитывает цену клеток, форты, пакты, столицы).
export function autoExpand(w, nation) {
  const { owner, biomes, gridW, gridH } = w;
  const seen = new Set();
  const frontier = [];
  const tryAdd = (idx) => {
    if (idx < 0 || idx >= owner.length || seen.has(idx)) return;
    if (!biomes[idx]) return;
    const o = owner[idx];
    if (o === nation.id) return;
    if (o !== 0) {
      const other = w.nations[o];
      if (!other || !w._canCapture(nation, other)) return;
      if (borderBlocks(w, nation.id, o)) return;
    }
    seen.add(idx);
    frontier.push(idx);
  };
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== nation.id) continue;
    const gx = i % gridW, gy = (i / gridW) | 0;
    if (gx > 0) tryAdd(i - 1);
    if (gx < gridW - 1) tryAdd(i + 1);
    if (gy > 0) tryAdd(i - gridW);
    if (gy < gridH - 1) tryAdd(i + gridW);
  }
  let guard = 0;
  while (frontier.length && w.turn.budget > 0 && guard++ < 6000) {
    let bi = 0, bc = Infinity;
    const probes = Math.min(frontier.length, 6);
    for (let k = 0; k < probes; k++) {
      const j = w.rng.int(0, frontier.length - 1);
      const c = w.computeCellCost(frontier[j], nation);
      if (c < bc) { bc = c; bi = j; }
    }
    const idx = frontier[bi];
    frontier.splice(bi, 1);
    const cost = w.computeCellCost(idx, nation);
    if (cost > w.turn.budget + 1e-9) continue;
    const old = owner[idx];
    if (old !== 0 && w.nations[old] && borderBlocks(w, nation.id, old)) continue;
    if (old !== 0 && w.nations[old]) {
      w.nations[old].area--;
      onCellCaptured(w, nation, w.nations[old], idx);
    }
    owner[idx] = nation.id;
    nation.area++;
    w.turn.budget -= cost;
    if (nation.leader) nation.leader.areaGained = (nation.leader.areaGained || 0) + 1;
    w.turnGrowth[nation.id] = (w.turnGrowth[nation.id] || 0) + 1;
    if (old !== 0) {
      const other = w.nations[old];
      if (other && other.area <= 0) w.killNation(old);
    }
    const gx = idx % gridW, gy = (idx / gridW) | 0;
    if (gx > 0) tryAdd(idx - 1);
    if (gx < gridW - 1) tryAdd(idx + 1);
    if (gy > 0) tryAdd(idx - gridW);
    if (gy < gridH - 1) tryAdd(idx + gridW);
  }
  w.turn.phase = 'done';
  w._markSet = new Set();
}
function autoSpawnNation(w, isTribe) {
  const { owner, biomes, gridW, gridH } = w;
  const cands = [];
  for (let i = 0; i < owner.length; i++) {
    const o = owner[i];
    if (!o || !w.nations[o]) continue;
    const gx = i % gridW, gy = (i / gridW) | 0;
    const nb = [gx > 0 ? i - 1 : -1, gx < gridW - 1 ? i + 1 : -1, gy > 0 ? i - gridW : -1, gy < gridH - 1 ? i + gridW : -1];
    for (const j of nb) if (j >= 0 && owner[j] === 0 && biomes[j]) cands.push(j);
  }
  let center = null;
  if (cands.length) center = w.cellCenter(w.rng.pick(cands));
  else {
    const free = [];
    for (let i = 0; i < owner.length; i += 5) if (!owner[i] && biomes[i]) free.push(i);
    if (free.length) center = w.cellCenter(w.rng.pick(free));
  }
  if (!center) { w.turn.phase = 'done'; return null; }
  const nation = w.createNation({ isTribe: !!isTribe });
  const want = Math.max(6, (BALANCE.cauldron.spawnCells || 20) | 0);
  const radiusPx = Math.max(w.cellW, w.cellH) * Math.sqrt(want) * 1.1;
  const added = placeCellsAround(w, nation, center, want, radiusPx);
  if (!added) { delete w.nations[nation.id]; w.turn.phase = 'done'; return null; }
  w.selectedNationId = nation.id;
  w.notify(`Основана нация ${nation.name}${isTribe ? ' (племя)' : ''}.`, 'ok');
  w.turn.phase = 'done';
  return nation;
}
function completeAutoAction(w, nation) {
  const a = w.turn.action;
  if (!a) { if (w.turn.phase === 'active') w.turn.phase = 'done'; return; }
  if (a.mode === 'expand') { autoExpand(w, nation); return; }
  if (a.kind === 'split' && a.mode === 'mark') {
    const limit = Math.max(1, a.limit || 1);
    const chunk = w.randomChunk(nation.id, limit, 1, { keepRemainderConnected: true });
    if (!chunk.length) { w.cancelAction(); return; }
    a.marked = chunk.slice();
    w._markSet = new Set(a.marked);
    w.completeSplit({});
    return;
  }
  if (a.kind === 'union' && a.mode === 'pick') {
    const others = w.activeNationIds.filter(id => id !== nation.id);
    if (!others.length) { w.cancelAction(); return; }
    w.resolveUnion(w.rng.pick(others));
    return;
  }
  if (a.kind === 'spread' && a.mode === 'pick') {
    const targets = w.activeNationIds.filter(id => id !== nation.id && w.nations[id].faithId !== nation.faithId);
    if (!targets.length) { w.cancelAction(); return; }
    w.resolveSpread(w.rng.pick(targets));
    return;
  }
  if (a.kind === 'place_fort') {
    const p = randomOwnedCell(w, nation.id);
    if (p) w.placeFort(p.x, p.y); else w.turn.phase = 'done';
    return;
  }
  if (a.kind === 'place_marker') {
    const p = randomLandCell(w);
    if (p) w.placeMarker(p.x, p.y); else w.turn.phase = 'done';
    return;
  }
  if (a.kind === 'found_religion') { w.foundReligion(w.randomFaithName(), w.randomFaithColor()); return; }
  if (a.kind === 'adopt_religion') {
    const ids = Object.keys(w.faiths).map(Number);
    if (!ids.length) { w.cancelAction(); return; }
    w.adoptReligion(w.rng.pick(ids));
    return;
  }
  if (a.kind === 'diverge_origin') { w.divergeOrigin(); return; }
  if (a.kind === 'await_create') { autoSpawnNation(w, a.cardKind === 'new_tribe'); return; }
  if (a.kind === 'migration') { w.cancelAction(); return; }
  w.turn.phase = 'done';
}
// Один ИИ-ход за нацию nationId (по умолчанию — за выбранную): карта по стратегии черты, авто-действие, завершение хода.
export function autoPlayTurn(w, nationId = null) {
  if (!w || !w.turn) return null;
  const idsActive = w.activeNationIds.filter(id => w.nations[id].area > 0);
  if (!idsActive.length) return null;
  if (w.freeDraw || (w.turn.action && w.turn.action.firstNation)) return null;
  if (nationId == null || !w.nations[nationId]) nationId = w.nations[w.selectedNationId] ? w.selectedNationId : idsActive[0];
  w.selectedNationId = nationId;
  const nation = w.nations[nationId];
  if (!nation) return null;
  let cardId = w.turn.cardId || null;
  let guard = 0;
  if (w.turn.phase === 'offer') {
    cardId = w.drawOffer();
    const ok = w.playCard();
    if (!ok) w.turn.phase = 'done';
  }
  while (w.turn.phase === 'council' && guard++ < 3) {
    const opts = (w.turn.action && w.turn.action.options) || [];
    if (!opts.length) { w.cancelAction(); break; }
    const choice = pickStrategyCard(w, nation, opts);
    const r = w.resolveCouncil(choice);
    if (!r.ok) { w.cancelAction(); break; }
    cardId = choice;
  }
  guard = 0;
  while (w.turn.phase === 'active' && guard++ < 3) completeAutoAction(w, nation);
  if (w.turn.phase === 'offer') { if (!w.burnCard()) w.turn.phase = 'done'; }
  if (w.turn.phase === 'council') { w.cancelAction(); if (w.turn.phase === 'offer' && !w.burnCard()) w.turn.phase = 'done'; }
  if (w.turn.phase !== 'done' && w.turn.phase !== 'active') return { cardId, nationId, ok: false, finished: false };
  if (w.turn.phase === 'active') { guard = 0; while (w.turn.phase === 'active' && guard++ < 3) completeAutoAction(w, nation); }
  if (w.turn.phase === 'offer') { if (!w.burnCard()) w.turn.phase = 'done'; }
  let finished = false;
  if (w.turn.phase === 'done') finished = !!w.finishTurn();
  return { cardId, nationId, ok: true, finished };
}

// ---------------------------------------------------------------- 42. «Заглянуть в котёл»: прогноз
export function forecast(w, steps = BALANCE.forecast.steps || 8) {
  if (!w || typeof w.toJSON !== 'function' || typeof w.constructor.fromJSON !== 'function') return null;
  const n = Math.max(1, Math.min(BALANCE.forecast.maxSteps || 10, steps | 0));
  const startIds = w.activeNationIds.filter(id => w.nations[id].area > 0);
  if (!startIds.length) return null;
  let sim = null;
  try {
    const settings = JSON.parse(JSON.stringify(w.settings));
    settings.mechanics = { ...settings.mechanics, cauldronSim: false };
    sim = w.constructor.fromJSON(JSON.parse(JSON.stringify(w.toJSON())), settings);
  } catch (err) { console.warn('forecast clone', err); return null; }
  sim.timeTravel = { snaps: [] };
  sim.chronicle = null;
  sim.notices = [];
  sim.owner = sim.owner.slice();
  const start = {};
  for (const id of startIds) start[id] = { name: sim.nations[id].name, area: sim.nations[id].area };
  const startEpoch = sim.epoch;
  const deaths = [];
  const created = [];
  let turns = 0;
  for (let t = 0; t < n; t++) {
    const live = sim.activeNationIds.filter(id => sim.nations[id].area > 0);
    if (!live.length) break;
    // выбираем нацию пропорционально площади (крупные чаще получают карты — как в живой партии)
    const total = live.reduce((s, id) => s + sim.nations[id].area, 0);
    let r = sim.rng.next() * total, pick = live[0];
    for (const id of live) { r -= sim.nations[id].area; if (r <= 0) { pick = id; break; } }
    // через 2 шага иногда пропускаем карту (сжечь) — небольшая вариативность
    let res = null;
    try { res = autoPlayTurn(sim, pick); } catch (err) { console.warn('forecast step', err); break; }
    if (!res) break;
    turns++;
    for (const id of Object.keys(sim.nations)) {
      if (!start[id] && !created.some(c => c.id === Number(id))) created.push({ id: Number(id), name: sim.nations[id].name });
    }
    if (sim.turn.phase === 'council' || sim.turn.phase === 'active') { try { autoPlayTurn(sim, pick); } catch { /* ignore */ } }
  }
  // итоги
  const nations = [];
  for (const id of Object.keys(start)) {
    const numId = Number(id);
    const alive = !!sim.nations[numId];
    const areaEnd = alive ? sim.nations[numId].area : 0;
    const areaStart = start[id].area;
    const deltaPct = areaStart > 0 ? Math.round(((areaEnd - areaStart) / areaStart) * 100) : 0;
    nations.push({ id: numId, name: start[id].name, alive, areaStart, areaEnd, deltaPct });
    if (!alive) deaths.push(start[id].name);
  }
  const lines = [];
  if (deaths.length) lines.push(`могут исчезнуть: ${deaths.join(', ')}`);
  const grown = nations.filter(x => x.alive && x.deltaPct >= 15).sort((a, b) => b.deltaPct - a.deltaPct).slice(0, 3);
  for (const g of grown) lines.push(`${g.name} вырастет на ${g.deltaPct}%`);
  const shrink = nations.filter(x => x.alive && x.deltaPct <= -15).sort((a, b) => a.deltaPct - b.deltaPct).slice(0, 2);
  for (const s of shrink) lines.push(`${s.name} потеряет ${Math.abs(s.deltaPct)}% земли`);
  const epochChanged = !!sim.epoch && sim.epoch !== startEpoch;
  if (epochChanged) {
    const info = BALANCE.ages[sim.epoch];
    lines.push(`вероятна ${info ? (info.ru || info.name) : ('эпоха «' + sim.epoch + '»')}`);
  }
  if (created.length) lines.push(`появятся новые нации: ${created.map(c => c.name).join(', ')}`);
  if (!lines.length) lines.push('мир останется примерно таким же');
  const text = `Через ${turns} ${pluralTurns(turns)}: ${lines.join('; ')}.`;
  return {
    steps: turns, text, lines, nations, deaths: deaths.map(name => ({ name })),
    created, epoch: sim.epoch || null, epochChanged, startEpoch: startEpoch || null,
    at: Date.now(), worldTurn: w.turnNumber,
  };
}
function pluralTurns(n) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return 'ходов';
  if (b === 1) return 'ход';
  if (b >= 2 && b <= 4) return 'хода';
  return 'ходов';
}
