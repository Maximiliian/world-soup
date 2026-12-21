// Опциональные механики разделов 2–3 UPDATES.md (п. 14, 15, 21, 23, 24, 26–29, 33, 36, 38, 39, 41, 42).
// Все функции включаются флагами settings.mechanics (по умолчанию выключены) и не меняют поведение игры,
// пока флаг не включён. Модуль не импортирует world.js (только BALANCE/content), чтобы не было циклов.
import { BALANCE } from '../config/balance.js';
import {
  CARDS, LEADER_NAMES, LANGUAGES_FOR_NAMES, CARD_MAP, TRAIT_MAP,
  LEADER_NAMES_BY_LANG, DYNASTY_NAMES_BY_LANG, FAITH_PARTS_BY_LANG, MARKER_NAMES_BY_LANG,
} from '../config/content.js';
import { pickLeaderIdentity, pickHeirIdentity } from './leaderNames.js';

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
  if (nation.leader && !Number.isFinite(nation.leader.age)) nation.leader.age = rollAdultAge(w);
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
// ---------------------------------------------------------------- 14б. правители: возраст, смерть, преемник (задача 13)
// Один ход = один год. Правитель взрослеет, раз в год проверяется вероятность смерти (кривая
// BALANCE.leader.deathCurve + жёсткий предохранитель maxAge), преемник вступает сразу в том же
// завершении хода. Карта «Наследник» назначает наследника (nation.heir), который ждёт следующей смены.
const LEADER_CFG = () => BALANCE.leader || {};
function traitRu(id) { return (id && TRAIT_MAP[id] && TRAIT_MAP[id].name) || '—'; }
export function yearsWord(n) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return 'лет';
  if (b === 1) return 'год';
  if (b >= 2 && b <= 4) return 'года';
  return 'лет';
}
export function rollAdultAge(w, min = null, max = null) {
  const c = LEADER_CFG();
  const lo = min != null ? min : (c.adultAgeMin ?? 20);
  const hi = Math.max(lo, max != null ? max : (c.adultAgeMax ?? 45));
  return w.rng.int(lo, hi);
}
// Возраст для старого сохранения без age: взрослый возраст + уже прожитые годы правления.
export function initialLeaderAge(w, yearsInPower = 0) {
  const c = LEADER_CFG();
  const base = rollAdultAge(w);
  const cap = Math.max(base, (c.maxAge ?? 112) - 10);
  return Math.min(cap, base + Math.max(0, yearsInPower | 0));
}
// Вероятность смерти за год по возрасту (линейная интерполяция точек кривой).
export function deathChanceAt(age) {
  const c = LEADER_CFG();
  const a = Number(age);
  if (!Number.isFinite(a)) return 0;
  if (a >= (c.maxAge ?? 112)) return 1;
  const curve = c.deathCurve || [];
  if (!curve.length) return 0;
  if (a <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const a0 = curve[i - 1][0], p0 = curve[i - 1][1], a1 = curve[i][0], p1 = curve[i][1];
    if (a <= a1) {
      const t = (a - a0) / Math.max(1e-9, a1 - a0);
      return p0 + (p1 - p0) * t;
    }
  }
  return 1;
}

// Региональные имена (задача 12): при создании нации территории ещё нет, поэтому регион лидера
// уточняется один раз, когда у нации появляется первая клетка (вызывается из World.paintAt).
// Без реестра/региона ничего не меняет (regional:false) и ставит метку, чтобы не крутить ГПСЧ повторно.
export function refreshRegionalIdentity(w, nation) {
  if (!nation || !nation.leader || nation._regionalTried) return false;
  if (nation.leader.regionId) { nation._regionalTried = true; return false; }
  let id = null;
  try { id = pickLeaderIdentity(w, nation, {}); } catch { id = null; }
  nation._regionalTried = true;
  if (!id || !id.regional || !id.name) return false;
  const cnt = nation.dynasty ? (nation.dynasty.rulers || 1) : 1;
  nation.leader.name = cnt > 1 ? `${id.name} ${romanFor(cnt)}` : id.name;
  if (id.regionId) { nation.leader.regionId = id.regionId; nation.regionId = id.regionId; }
  if (id.culture) nation.leader.culture = id.culture;
  // Первый правитель только что основанной нации: и дом подбираем из пула региона.
  if (id.dynastyName && cnt <= 1) {
    if (nation.dynasty) nation.dynasty.name = id.dynastyName;
    else if (mech(w).dynasties) nation.dynasty = { name: id.dynastyName, rulers: 1 };
  }
  return true;
}

// «Наследник» (задача 13): назначает наследника, живого правителя НЕ меняет.
// Повторное назначение заменяет прежнего наследника. Наследник расходуется при следующей смене правителя.
export function designateHeir(w, nation) {
  if (!nation) return null;
  if (mech(w).dynasties && !nation.dynasty) assignDynasty(w, nation);
  const c = LEADER_CFG();
  const ruler = nation.leader || {};
  const rulerAge = Number.isFinite(ruler.age) ? ruler.age : rollAdultAge(w);
  const oldTrait = (ruler.traits && ruler.traits[0]) || null;
  // Региональные имена (задача 12): pickHeirIdentity вернёт null без реестра/региона — тогда старый путь.
  let base = null, hRegion = null, hCulture = null, hDyn = null;
  try {
    const hid = pickHeirIdentity(w, nation);
    if (hid && hid.name) { base = hid.name; hRegion = hid.regionId || null; hCulture = hid.culture || null; hDyn = hid.dynastyName || null; }
  } catch { /* fallback */ }
  if (!base) base = pickLeaderName(w);
  const lo = Math.max(16, Math.min(c.heirAgeMin ?? 18, rulerAge - 16));
  const hi = Math.max(lo, Math.min(c.heirAgeMax ?? 32, rulerAge - 16));
  const age = w.rng.int(lo, hi);
  const replaced = !!nation.heir;
  nation.heir = {
    name: base,
    trait: oldTrait,
    age,
    dynastyName: nation.dynasty ? (hDyn || nation.dynasty.name) : null,
    designatedTurn: w.turnNumber || 1,
  };
  if (hRegion) nation.heir.regionId = hRegion;
  if (hCulture) nation.heir.culture = hCulture;
  const tt = oldTrait && TRAIT_MAP[oldTrait] ? `, черта «${TRAIT_MAP[oldTrait].name}»` : '';
  w.notify(`${nation.name}: ${ruler.name || 'правитель'} назначает наследника — ${base} (${age} ${yearsWord(age)}${tt})${replaced ? ' вместо прежнего' : ''}.`, 'ok');
  return nation.heir;
}
export function heirLabel(nation) {
  const h = nation && nation.heir;
  if (!h || typeof h !== 'object' || !h.name) return '';
  const tt = h.trait && TRAIT_MAP[h.trait] ? `, черта «${TRAIT_MAP[h.trait].name}»` : '';
  return `${h.name} (${h.age} ${yearsWord(h.age)}${tt})`;
}
// Новый правитель (без уведомлений — их шлют обёртки ниже). opts: { reason, oldLeader, nextTurn }
export function onLeaderSuccession(w, nation, opts = {}) {
  const c = LEADER_CFG();
  const dynOn = !!mech(w).dynasties;
  const heir = (nation.heir && typeof nation.heir === 'object' && nation.heir.name) ? nation.heir : null;
  if (!nation.dynasty && (dynOn || (heir && heir.dynastyName))) {
    if (heir && heir.dynastyName) nation.dynasty = { name: heir.dynastyName, rulers: Math.max(1, (nation.dynasty && nation.dynasty.rulers) || 1) };
    else assignDynasty(w, nation);
  }
  const makeName = (base) => {
    const n = nation.dynasty ? (nation.dynasty.rulers || 1) : 1;
    return n > 1 ? `${base} ${romanFor(n)}` : base;
  };
  let leader, switchedFrom = null, fromHeir = false;
  if (heir) {
    // Наследник: сохраняем династию и одну черту, вступает по заявке.
    fromHeir = true;
    if (nation.dynasty) nation.dynasty.rulers = (nation.dynasty.rulers || 1) + 1;
    leader = w.generateLeader();
    if (heir.trait) leader.traits = [heir.trait];
    if (heir.regionId) leader.regionId = heir.regionId;
    if (heir.culture) leader.culture = heir.culture;
    const waited = Math.max(0, (w.turnNumber || 1) - (heir.designatedTurn || w.turnNumber || 1));
    let age = (Number.isFinite(Number(heir.age)) ? Number(heir.age) : (c.heirAgeMin ?? 18)) + (c.heirAgeBonus !== false ? waited : 0);
    age = Math.max(16, Math.min(age, (c.maxAge ?? 112) - 1));
    leader.age = age;
    leader.name = makeName(heir.name);
    nation.heir = null;
  } else if (nation.dynasty) {
    // Естественная смена: при включённых династиях дом чаще продолжается, иногда сменяется.
    // Региональные имена (задача 12): pickLeaderIdentity учитывает регион нации; без реестра — старый пул.
    const cont = !dynOn || w.rng.next() < (BALANCE.dynasty.continueChance ?? 0.7);
    if (cont) {
      nation.dynasty.rulers = (nation.dynasty.rulers || 1) + 1;
      let id = null;
      try { id = pickLeaderIdentity(w, nation, { dynasty: nation.dynasty.name }); } catch { id = null; }
      leader = w.generateLeader(nation, { identity: id, dynasty: nation.dynasty.name });
      leader.name = makeName((id && id.name) || leader.name);
    } else {
      switchedFrom = nation.dynasty.name;
      let sid = null;
      try { sid = pickLeaderIdentity(w, nation, { switchedFrom }); } catch { sid = null; }
      const newDyn = (sid && sid.dynastyName) || pickDynasty(w, switchedFrom);
      nation.dynasty = { name: newDyn, rulers: 1 };
      leader = w.generateLeader(nation, { identity: sid, dynasty: newDyn });
      if (sid && sid.name) leader.name = sid.name;
    }
  } else {
    leader = w.generateLeader(nation);
  }
  if (!Number.isFinite(leader.age)) leader.age = rollAdultAge(w);
  if (leader.regionId) nation.regionId = leader.regionId;
  delete leader.dynastyName;
  leader.title = null;
  leader.yearsInPower = 0;
  leader.areaGained = 0;
  leader.reignStartTurn = opts.nextTurn != null ? opts.nextTurn : (w.turnNumber || 1);
  nation.leader = leader;
  // Титул пересчитывается по статистике нации (если механика титулов включена).
  if (mech(w).leaderTitles && typeof updateTitle === 'function') {
    try { updateTitle(w, nation); } catch (e) { /* ignore */ }
  }
  return { leader, switchedFrom, fromHeir };
}
// Смена правителя не по возрасту (устаревшая карта «Новый лидер» из старых сохранений, инстант-эффекты).
export function onNewLeader(w, nation) {
  if (!nation) return null;
  const res = onLeaderSuccession(w, nation, { reason: 'card', nextTurn: (w.turnNumber || 1) + 1 });
  const nl = res.leader;
  const dyn = dynastyLabel(w, nation);
  w.notify(`Новый лидер ${nation.name}: ${nl.name} (${traitRu(nl.traits && nl.traits[0])})${res.fromHeir ? ' — наследник' : ''}${dyn ? ', ' + dyn : ''}.`, 'info');
  if (res.switchedFrom) w.notify(`${nation.name}: династия сменилась — Дом ${res.switchedFrom} уступил место Дому ${nation.dynasty.name}.`, 'info');
  return nl;
}
// Ежегодная проверка (вызывается из World.finishTurn для каждого действующего правителя):
// +1 год правления и возраста, бросок смерти; при смерти преемник вступает сразу.
export function ageLeadersForTurn(w) {
  const c = LEADER_CFG();
  const maxAge = c.maxAge ?? 112;
  const out = [];
  for (const n of Object.values(w.nations)) {
    const l = n.leader;
    if (!l) continue;
    if (l.yearsInPower == null) l.yearsInPower = 0;
    l.yearsInPower += 1;
    if (!Number.isFinite(l.age)) l.age = initialLeaderAge(w, l.yearsInPower - 1);
    l.age += 1;
    const p = l.age >= maxAge ? 1 : deathChanceAt(l.age);
    if (p < 1 && w.rng.next() >= p) continue;
    const dead = l;
    const deadAge = dead.age;
    const deadYears = dead.yearsInPower;
    const deadName = dead.name;
    const res = onLeaderSuccession(w, n, { reason: 'death', oldLeader: dead, nextTurn: (w.turnNumber || 1) + 1 });
    const nl = res.leader;
    const dyn = dynastyLabel(w, n);
    w.notify(`${n.name}: правитель ${deadName} умер в возрасте ${deadAge} ${yearsWord(deadAge)} (правил ${deadYears} ${yearsWord(deadYears)}). Новый правитель ${n.name}: ${nl.name} (${traitRu(nl.traits && nl.traits[0])})${res.fromHeir ? ' — наследник' : ''}${dyn ? ', ' + dyn : ''}.`, 'warn');
    if (res.switchedFrom) w.notify(`${n.name}: династия сменилась — Дом ${res.switchedFrom} уступил место Дому ${n.dynasty.name}.`, 'info');
    out.push({ nationId: n.id, name: n.name, oldName: deadName, age: deadAge, successor: nl.name, fromHeir: res.fromHeir });
  }
  return out;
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
  // Волна 3: ереси, святыни, торговые пути, открытия, погода супа, эпидемии, чудеса, дипломатия.
  tickWave3(w);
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


// ================================================================ ВОЛНА 3 (P2): ереси, святыни, вассалы, торговые пути,
// открытия, морские переходы, «погода супа», эпидемии, чудеса света, новые карты колоды и джокер.
// Как и выше: всё опционально, флаги — settings.mechanics (по умолчанию выключены).
const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
function hexToRgbArr(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return [200, 170, 90];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function siblingColor(hex, salt = 0) {
  const [r, g, b] = hexToRgbArr(hex);
  const shift = salt % 2 ? 20 : -20;
  const f = (v) => Math.max(30, Math.min(240, Math.round(v * 0.82 + shift)));
  return '#' + [f(r), f(g), f(b)].map(v => v.toString(16).padStart(2, '0')).join('');
}
function cellWorld(w, idx) { return w.cellCenter(idx); }
function nationAtCell(w, idx) { return idx >= 0 && w.owner[idx] ? w.nations[w.owner[idx]] || null : null; }
function cellsOfNation(w, nationId) {
  const out = [];
  for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === nationId) out.push(i);
  return out;
}
function eraseCells(w, nation, cells) {
  let n = 0;
  for (const idx of cells) {
    if (w.owner[idx] !== nation.id) continue;
    w.owner[idx] = 0; nation.area--; n++;
  }
  if (nation.area <= 0) w.killNation(nation.id);
  return n;
}

// ---------------------------------------------------------------- 19. ереси
export function faithRoot(w, faithId) {
  let f = w.faiths[faithId], guard = 0;
  while (f && f.parentFaithId != null && w.faiths[f.parentFaithId] && guard++ < 12) f = w.faiths[f.parentFaithId];
  return f ? f.id : faithId;
}
export function faithsRelated(w, aId, bId) {
  if (!aId || !bId || !w.faiths[aId] || !w.faiths[bId]) return false;
  return aId === bId || faithRoot(w, aId) === faithRoot(w, bId);
}
// Отделить ересь от религии: новое вероучение с тем же корнем и родственным цветом.
export function splitHeresy(w, parentFaithId, opts = {}) {
  const parent = w.faiths[parentFaithId];
  if (!parent) return null;
  const H = BALANCE.heresies;
  const suffix = w.rng.pick(H.suffixes || ['(ересь)']);
  let name = opts.name || `${parent.name} ${suffix}`;
  const taken = new Set(Object.values(w.faiths).map(f => f.name));
  if (!opts.name && taken.has(name)) name = `${parent.name} ${suffix} ${Object.values(w.faiths).filter(f => f.parentFaithId === parent.id).length + 1}`;
  const color = opts.color || siblingColor(parent.color, (w.nextIds.faith || 1));
  const child = w.createFaith({ name, color, foundedBy: opts.nationId ?? parent.foundedBy ?? null });
  child.parentFaithId = parent.id;
  child.heresy = true;
  parent.heresyCount = (parent.heresyCount || 0) + 1;
  const nation = opts.nationId != null ? w.nations[opts.nationId] : null;
  if (nation) nation.faithId = child.id;
  w.notify(`От религии «${parent.name}» откололась ересь «${child.name}»${nation ? ' — её приняла ' + nation.name : ''}.`, 'warn');
  return child;
}
function tickHeresies(w) {
  if (!mech(w).heresies) return null;
  if (w.turnNumber % 2 !== 1 || w.turnNumber < 3) return null;
  const H = BALANCE.heresies;
  const counts = {};
  for (const id of w.activeNationIds) {
    const n = w.nations[id];
    const f = n.faithId && w.faiths[n.faithId];
    if (!f || f.heresy) continue;
    counts[f.id] = counts[f.id] || { n: 0, best: null };
    counts[f.id].n++;
    if (!counts[f.id].best || n.area > counts[f.id].best.area) counts[f.id].best = n;
  }
  const cands = Object.keys(counts).map(Number).filter(fid => counts[fid].n >= (H.minNations || 3) && (w.faiths[fid].heresyCount || 0) < 2);
  if (!cands.length) return null;
  if (w.rng.next() >= (H.chance ?? 0.12)) return null;
  const pick = w.rng.pick(cands);
  const best = counts[pick].best;
  return splitHeresy(w, pick, { nationId: best ? best.id : undefined });
}
// Можно ли обратить цель в веру (ереси сопротивляются, светские страны защищены).
export function canConvert(w, nation, target) {
  if (!target) return { ok: false };
  if ((target.secularUntil || 0) >= w.turnNumber || (target.toleranceUntil || 0) >= w.turnNumber) {
    return { ok: false, msg: `${target.name}: указ о свободе веры не даёт обратить страну.` };
  }
  if (mech(w).heresies && nation && target.faithId && nation.faithId && faithsRelated(w, nation.faithId, target.faithId)) {
    const rc = BALANCE.heresies.resistChance ?? 0.5;
    if (w.rng.next() < rc) return { ok: false, msg: `${target.name} сопротивляется родственной вере: обращение не удалось.` };
  }
  return { ok: true };
}
export function onConverted(w, nation, target, faith) {
  if (mech(w).heresies && faith && faith.heresy) w.notify(`${target.name} приняла ересь «${faith.name}».`, 'info');
}

// ---------------------------------------------------------------- 20. святыни и паломничества
export function placeShrine(w, wx, wy, nationId = null) {
  const idx = w.cellOfWorld(wx, wy);
  if (idx < 0 || !w.biomes[idx]) { w.notify('Святыню можно поставить только на суше.', 'warn'); return null; }
  const owner = w.owner[idx] ? w.nations[w.owner[idx]] : null;
  const marker = {
    id: w.nextIds.marker++, name: BALANCE.shrines.name || 'Святыня', x: wx, y: wy, icon: BALANCE.shrines.icon || '⛩',
    notes: '', shrine: true, nationId: nationId != null ? nationId : (owner ? owner.id : 0),
  };
  w.markers.push(marker);
  w.notify(`Основана святыня «${marker.name}»${owner ? ' на земле ' + owner.name : ''}.`, 'ok');
  if (owner) recordStat(w, owner, 'built');
  if (w.turn.action && (w.turn.action.kind === 'place_shrine')) w.turn.phase = 'done';
  return marker;
}
export function shrineCount(w, nationId) {
  return (w.markers || []).filter(m => m && m.shrine && m.nationId === nationId).length;
}
function tickShrines(w) {
  if (!mech(w).shrines) return;
  const S = BALANCE.shrines;
  if (w.turnNumber % Math.max(1, S.cultureEvery || 4) !== 1) return;
  for (const m of (w.markers || [])) {
    if (!m || !m.shrine) continue;
    const n = w.nations[m.nationId];
    if (!n || n.area <= 0) continue;
    n.culture = Math.round(((Number(n.culture) || 0) + (S.culture || 3)) * 10) / 10;
    w.notify(`Паломники принесли ${S.culture} культуры в ${n.name} (святыня).`, 'info');
  }
}

// ---------------------------------------------------------------- 22. вассалы и автономии
export function suzerainOf(w, nation) {
  if (!nation || !nation.vassalOf) return null;
  return w.nations[nation.vassalOf] || null;
}
export function vassalsOf(w, suzerainId) {
  return Object.values(w.nations).filter(n => n.vassalOf === suzerainId && n.area > 0);
}
export function shouldVassalize(w, into, target) {
  if (!mech(w).vassals || !into || !target) return false;
  return target.area > 0 && target.area > into.area * 0.6;
}
export function makeVassal(w, suzerainId, vassalId) {
  const s = w.nations[suzerainId], v = w.nations[vassalId];
  if (!s || !v || s.id === v.id) return false;
  v.vassalOf = s.id;
  if (s.vassalOf === v.id) s.vassalOf = null;
  w.notify(`${v.name} становится вассалом ${s.name}: сохраняет имя и цвет, но платит ${Math.round((BALANCE.vassals.tributePct || 0.2) * 100)}% запаса кисти.`, 'ok');
  return true;
}
export function releaseVassal(w, vassalId) {
  const v = w.nations[vassalId];
  if (!v || !v.vassalOf) return false;
  const s = w.nations[v.vassalOf];
  v.vassalOf = null;
  w.notify(`${v.name} освобождается от вассальной зависимости${s ? ' от ' + s.name : ''}.`, 'info');
  return true;
}
export function vassalLabel(w, nation) {
  const s = suzerainOf(w, nation);
  return s ? `вассал ${s.name}` : '';
}
// Можно ли поглотить цель: вассала нельзя присоединить к третьим силам.
export function unionBlocked(w, into, target) {
  if (mech(w).vassals && target.vassalOf && target.vassalOf !== into.id) {
    return `Вассал ${target.name} не может быть присоединён к третьей силе (сюзерен — ${w.nations[target.vassalOf] ? w.nations[target.vassalOf].name : '—'}).`;
  }
  return null;
}
function tickVassals(w) {
  for (const n of Object.values(w.nations)) {
    if (!n.vassalOf) continue;
    if (!w.nations[n.vassalOf] || w.nations[n.vassalOf].area <= 0) n.vassalOf = null;
  }
}

// ---------------------------------------------------------------- 30. торговые пути
function markerNation(w, m) {
  const idx = w.cellOfWorld(m.x, m.y);
  const o = idx >= 0 ? w.owner[idx] : 0;
  return o && w.nations[o] ? o : 0;
}
export function isHarborMarker(m) {
  if (!m) return false;
  const cfg = BALANCE.tradeRoutes;
  const nm = String(m.name || '').toLowerCase();
  if (cfg.markerWords.some(x => nm.includes(x))) return true;
  if ((cfg.icons || []).includes(String(m.icon || ''))) return true;
  return m.shrine !== true && m.harbor === true;
}
export function tradeRoutes(w) {
  const cfg = BALANCE.tradeRoutes;
  const pts = [];
  for (const m of (w.markers || [])) {
    if (!isHarborMarker(m)) continue;
    const nid = markerNation(w, m) || m.nationId || 0;
    if (!nid || !w.nations[nid] || w.nations[nid].area <= 0) continue;
    pts.push({ id: m.id, x: m.x, y: m.y, nationId: nid, name: m.name });
  }
  const used = new Set(), routes = [];
  const pairs = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    if (pts[i].nationId === pts[j].nationId) continue;
    const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
    if (d <= (cfg.maxDist || 320) && d > 1) pairs.push({ a: pts[i], b: pts[j], d });
  }
  pairs.sort((p, q) => p.d - q.d);
  for (const p of pairs) {
    if (used.has(p.a.id) || used.has(p.b.id)) continue;
    used.add(p.a.id); used.add(p.b.id);
    routes.push({
      id: `${p.a.id}-${p.b.id}`, a: p.a.id, b: p.b.id, nationA: p.a.nationId, nationB: p.b.nationId,
      from: { x: p.a.x, y: p.a.y }, to: { x: p.b.x, y: p.b.y },
      label: `${p.a.name} — ${p.b.name}`,
    });
  }
  return routes;
}
function tickTrade(w) {
  if (!mech(w).tradeRoutes) return;
  const cfg = BALANCE.tradeRoutes;
  if (w.turnNumber % Math.max(1, cfg.every || 3) !== 1) return;
  for (const r of tradeRoutes(w)) {
    for (const nid of [r.nationA, r.nationB]) {
      const n = w.nations[nid];
      if (!n) continue;
      n.culture = Math.round(((Number(n.culture) || 0) + (cfg.culture || 1)) * 10) / 10;
      n.tradeSpices = (n.tradeSpices || 0) + (cfg.spice || 6);
    }
    const a = w.nations[r.nationA], b = w.nations[r.nationB];
    if (a && b) w.notify(`Торговый путь ${a.name} — ${b.name} принёс приправы и культуру обоим концам.`, 'info');
  }
}

// ---------------------------------------------------------------- 31. открытия (технологии)
export function hasTech(nation, id) { return !!(nation && Array.isArray(nation.techs) && nation.techs.includes(id)); }
export function techDef(id) { return (BALANCE.techs.list || []).find(t => t.id === id) || null; }
export function availableTechs(nation) {
  return (BALANCE.techs.list || []).filter(t => !hasTech(nation, t.id) && (t.req || []).every(r => hasTech(nation, r)));
}
export function researchTech(w, nation, id) {
  if (!nation) return null;
  const def = techDef(id);
  if (!def || hasTech(nation, id)) return null;
  if (!(def.req || []).every(r => hasTech(nation, r))) { w.notify(`Сначала нужно открытие «${techDef(def.req[0])?.ru || def.req[0]}».`, 'warn'); return null; }
  if (!Array.isArray(nation.techs)) nation.techs = [];
  nation.techs.push(id);
  w.notify(`${nation.name} открывает «${def.ru}»: ${def.desc}`, 'ok');
  return def;
}
export function canResearch(w, nation) {
  // «Мореходство» и чудеса: при включённых открытиях чудеса требуют «Каменное зодчество»
  return availableTechs(nation);
}
function tickTechs(w) {
  for (const n of Object.values(w.nations)) {
    if (n.area <= 0) continue;
    if (!Array.isArray(n.techs)) n.techs = [];
    if (!mech(w).techs) continue;
    if (!n.research || hasTech(n, n.research)) {
      const av = availableTechs(n);
      n.research = av.length ? av[0].id : null;
    }
    if (!n.research) continue;
    if (n.researchProgress == null) n.researchProgress = 0;
    n.researchProgress += Math.max(1, BALANCE.techs.autoCulture || 1);
    if (n.researchProgress >= (BALANCE.techs.cost || 8)) {
      n.researchProgress = 0;
      if (researchTech(w, n, n.research)) {
        const av = availableTechs(n);
        n.research = av.length ? av[0].id : null;
      }
    }
  }
}

// ---------------------------------------------------------------- 32. морские переходы и колонии
export function hasLighthouseNear(w, nation, wx, wy) {
  return (w.wonders || []).some(q => q.wonderId === 'lighthouse' && q.nationId === nation.id &&
    Math.hypot(q.x - wx, q.y - wy) <= (BALANCE.wonders.radiusPx || 70) * 1.6);
}
// Есть ли путь по воде (не длиннее maxWater клеток) от владений нации до клетки idx.
function waterDistance(w, nationId, idx) {
  const { gridW, gridH, owner, biomes } = w;
  const maxW = BALANCE.naval.maxWater || 3;
  const startX = idx % gridW, startY = (idx / gridW) | 0;
  const q = [[startX, startY, 0]], seen = new Set([idx]);
  while (q.length) {
    const [x, y, d] = q.shift();
    const i = y * gridW + x;
    if (owner[i] === nationId) return d;
    if (biomes[i] && d > 0) continue; // суша без владельца — не пропускаем (кроме старта)
    if (d >= maxW) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= gridW || ny >= gridH) continue;
      const ni = ny * gridW + nx;
      if (seen.has(ni)) continue;
      seen.add(ni);
      q.push([nx, ny, d + 1]);
    }
  }
  return -1;
}
export function placeNavalColony(w, wx, wy) {
  const action = w.turn.action;
  const nation = w.selectedNation();
  if (!nation || !action || action.kind !== 'naval_expedition') return false;
  const idx = w.cellOfWorld(wx, wy);
  if (idx < 0 || !w.biomes[idx]) { w.notify('Колонию можно основать только на суше за водой.', 'warn'); return false; }
  if (w.owner[idx] === nation.id) { w.notify('Эта земля уже ваша.', 'info'); return false; }
  if (w.owner[idx] !== 0 && !hasLighthouseNear(w, nation, wx, wy)) { w.notify('Заморский плацдарм можно основать только на свободной земле.', 'warn'); return false; }
  const strict = !!(mech(w).techs && w.settings?.mechanics?.naval !== true);
  const seafaring = hasTech(nation, 'seafaring') || hasLighthouseNear(w, nation, wx, wy);
  if (strict && !seafaring) { w.notify('Для морской экспедиции нужно открытие «Мореходство» (или Маяк рядом).', 'warn'); return false; }
  const wd = waterDistance(w, nation.id, idx);
  if (wd < 0 && !seafaring) { w.notify('Слишком далеко: колония должна быть за водой не дальше ' + (BALANCE.naval.maxWater || 3) + ' клеток от ваших владений.', 'warn'); return false; }
  const center = w.cellCenter(idx);
  const want = Math.max(1, BALANCE.naval.colonyCells || 9);
  const radiusPx = Math.max(w.cellW, w.cellH) * Math.sqrt(want) * 1.05;
  const { gridW, gridH, cellW, cellH, owner, biomes } = w;
  const cgy = Math.floor(center.y / cellH), cgx = Math.floor(center.x / cellW);
  const rgx = Math.ceil(radiusPx / cellW) + 1, rgy = Math.ceil(radiusPx / cellH) + 1;
  const cands = [];
  for (let gy = Math.max(0, cgy - rgy); gy <= Math.min(gridH - 1, cgy + rgy); gy++) {
    for (let gx = Math.max(0, cgx - rgx); gx <= Math.min(gridW - 1, cgx + rgx); gx++) {
      const i = gy * gridW + gx;
      if (!biomes[i] || owner[i] !== 0) continue;
      const d = Math.hypot((gx + 0.5) * cellW - center.x, (gy + 0.5) * cellH - center.y);
      if (d > radiusPx) continue;
      cands.push([d, i]);
    }
  }
  cands.sort((a, b) => a[0] - b[0]);
  let added = 0;
  for (const [, i] of cands) {
    if (added >= want) break;
    owner[i] = nation.id; nation.area++; added++;
  }
  if (!added) { w.notify('Рядом нет свободной земли для колонии.', 'warn'); return false; }
  // маршрут-стрелка от ближайшей своей клетки к колонии
  let best = null, bd = Infinity;
  for (let i = 0; i < owner.length; i += 1) {
    if (owner[i] !== nation.id) continue;
    const c = w.cellCenter(i);
    const d = Math.hypot(c.x - center.x, c.y - center.y);
    if (d > 0 && d < bd) { bd = d; best = c; }
  }
  if (!Array.isArray(nation.navalRoutes)) nation.navalRoutes = [];
  if (best) nation.navalRoutes.push({ x1: best.x, y1: best.y, x2: center.x, y2: center.y, turn: w.turnNumber });
  nation.colonies = (nation.colonies || 0) + 1;
  w.notify(`${nation.name} основала заморскую колонию (${added} клеток).`, 'ok');
  recordStat(w, nation, 'built');
  w.turn.phase = 'done';
  return true;
}

// ---------------------------------------------------------------- 34. «Погода супа»: великие события мира
export function worldEventDef(id) { return (BALANCE.worldEvents.list || []).find(e => e.id === id) || null; }
function tickWorldEvents(w) {
  if (!mech(w).worldEvents) {
    if (w.worldEvent) w.worldEvent = null;
    return;
  }
  const E = BALANCE.worldEvents;
  if (w.worldEvent && w.turnNumber >= (w.worldEvent.untilTurn || 0)) {
    w.notify(`Великое событие «${w.worldEvent.ru}» завершилось.`, 'info');
    w.worldEvent = null;
  }
  if (!w.worldEvent && w.turnNumber >= (w._nextEventTurn || 1) && w.turnNumber >= 3) {
    const def = w.rng.pick(E.list);
    w.worldEvent = { id: def.id, ru: def.ru, desc: def.desc, sinceTurn: w.turnNumber, untilTurn: w.turnNumber + (E.duration || 4) };
    w._nextEventTurn = w.turnNumber + (E.everyTurns || 12);
    w.notify(`Погода супа: «${def.ru}» — ${def.desc}. (до хода ${w.worldEvent.untilTurn})`, 'ok');
  }
}

// ---------------------------------------------------------------- 35. эпидемии
export function activeEpidemics(w) {
  return (w.epidemics || []).filter(e => e && (e.turnsLeft || 0) > 0);
}
export function startEpidemic(w, wx, wy, opts = {}) {
  const idx = w.cellOfWorld(wx, wy);
  const nation = idx >= 0 ? nationAtCell(w, idx) : null;
  if (!nation) { w.notify('Очаг эпидемии нужно указать на территории нации.', 'warn'); return null; }
  if (!Array.isArray(w.epidemics)) w.epidemics = [];
  if ((mech(w).epidemics) && w.epidemics.length >= (BALANCE.epidemics.maxActive || 3)) w.epidemics.shift();
  const c = w.cellCenter(idx);
  const ep = {
    id: (w.nextIds.epidemic = (w.nextIds.epidemic || 0) + 1), x: c.x, y: c.y, nationId: nation.id,
    turnsLeft: (BALANCE.epidemics.turns || 3) + (opts.extraTurns || 0),
    radius: Math.max(w.cellW, w.cellH) * (BALANCE.epidemics.radiusCells || 3),
  };
  w.epidemics.push(ep);
  w.notify(`Эпидемия вспыхнула в ${nation.name}! Очаг будет расползаться по границам и торговым путям.`, 'warn');
  return ep;
}
export function quarantine(w, epId = null) {
  const list = activeEpidemics(w);
  if (!list.length) return false;
  const ep = epId == null ? list[0] : list.find(e => e.id === epId);
  if (!ep) return false;
  const cost = BALANCE.epidemics.quarantineCost || 400;
  const nation = w.selectedNation();
  if (!nation || nation.id !== ep.nationId) { w.notify('Карантин может объявить только пострадавшая нация.', 'warn'); return false; }
  if (w.turn.phase === 'active' && w.turn.budget >= cost) w.turn.budget -= cost;
  else if ((Number(nation.culture) || 0) >= 0 && w.turn.phase !== 'active') { /* бесплатно вне хода рисования */ }
  else if (w.turn.phase === 'active') { w.notify('Недостаточно запаса кисти для карантина.', 'warn'); return false; }
  w.epidemics = (w.epidemics || []).filter(e => e.id !== ep.id);
  w.notify(`${nation.name} сожгла карантин: волна эпидемии остановлена.`, 'ok');
  return true;
}
function tickEpidemics(w) {
  if (!Array.isArray(w.epidemics) || !w.epidemics.length) return;
  const cfg = BALANCE.epidemics;
  const spread = !!mech(w).epidemics;
  const routes = mech(w).tradeRoutes ? tradeRoutes(w) : [];
  const next = [];
  for (const ep of w.epidemics) {
    if (!ep || (ep.turnsLeft || 0) <= 0) continue;
    const victim = w.nations[ep.nationId];
    if (!victim || victim.area <= 0) { continue; }
    // стираем до spreadPerTurn клеток рядом с очагом
    const cells = cellsOfNation(w, victim.id)
      .map(i => { const c = w.cellCenter(i); return [Math.hypot(c.x - ep.x, c.y - ep.y), i]; })
      .filter(([d]) => d <= ep.radius)
      .sort((a, b) => a[0] - b[0]);
    let erased = 0;
    const pool = cells.map(x => x[1]);
    const want = Math.min(pool.length, Math.max(1, spread ? (cfg.spreadPerTurn || 4) : 3));
    const picked = [];
    for (let k = 0; k < want && pool.length; k++) {
      const j = w.rng.int(0, pool.length - 1);
      picked.push(pool.splice(j, 1)[0]);
    }
    erased = eraseCells(w, victim, picked);
    if (erased) w.notify(`Эпидемия в ${victim.name}: стёрто ${erased} клеток.`, 'warn');
    const didn = w.nations[victim.id];
    if (spread && didn && didn.area > 0) {
      // перескок по торговым путям
      if (routes.length && w.rng.next() < (cfg.jumpChance ?? 0.5)) {
        const via = routes.find(r => (r.nationA === didn.id || r.nationB === didn.id));
        if (via) {
          const otherId = via.nationA === didn.id ? via.nationB : via.nationA;
          const other = w.nations[otherId];
          if (other && other.area > 0 && !w.epidemics.some(e => e.nationId === otherId) && !next.some(e => e.nationId === otherId)) {
            const oc = cellsOfNation(w, otherId);
            if (oc.length) {
              const c = w.cellCenter(w.rng.pick(oc));
              next.push({ id: (w.nextIds.epidemic = (w.nextIds.epidemic || 0) + 1), x: c.x, y: c.y, nationId: otherId, turnsLeft: Math.max(1, (cfg.turns || 3) - 1), radius: ep.radius });
              w.notify(`Эпидемия перекинулась по торговому пути на ${other.name}.`, 'warn');
            }
          }
        }
      }
      // соседняя нация по границе
      if (didn && didn.area > 0 && !next.some(e => e.nationId === didn.id) && w.rng.next() < 0.35) {
        const adj = new Set();
        for (const i of picked) {
          const gx = i % w.gridW, gy = (i / w.gridW) | 0;
          for (const j of [gx > 0 ? i - 1 : -1, gx < w.gridW - 1 ? i + 1 : -1, gy > 0 ? i - w.gridW : -1, gy < w.gridH - 1 ? i + w.gridW : -1]) {
            if (j >= 0 && w.owner[j] && w.owner[j] !== didn.id) adj.add(w.owner[j]);
          }
        }
        const adjIds = [...adj].filter(id => w.nations[id] && w.nations[id].area > 0);
        if (adjIds.length) {
          const nid = w.rng.pick(adjIds);
          const c = w.cellCenter(picked[0]);
          next.push({ id: (w.nextIds.epidemic = (w.nextIds.epidemic || 0) + 1), x: c.x, y: c.y, nationId: nid, turnsLeft: Math.max(1, (cfg.turns || 3) - 1), radius: ep.radius });
          w.notify(`Зараза перешла по границе на ${w.nations[nid].name}.`, 'warn');
        }
      }
    }
    ep.turnsLeft--;
    if (ep.turnsLeft > 0) next.push(ep);
    else w.notify(`Эпидемия${w.nations[ep.nationId] ? ' в ' + w.nations[ep.nationId].name : ''} угасла.`, 'info');
  }
  w.epidemics = next;
}
export function epidemicOverlay(w) {
  return activeEpidemics(w).map(e => ({ x: e.x, y: e.y, radius: e.radius || 30, intensity: 0.85, nationId: e.nationId }));
}

// ---------------------------------------------------------------- 37. чудеса света
export function availableWonders(w) {
  const built = new Set((w.wonders || []).map(q => q.wonderId));
  return (BALANCE.wonders.list || []).filter(x => !built.has(x.id));
}
export function hasWonder(w, nation, wonderId) {
  return !!nation && (w.wonders || []).some(q => q.wonderId === wonderId && q.nationId === nation.id);
}
export function buildWonder(w, wonderId, wx, wy) {
  const nation = w.selectedNation();
  if (!nation) return null;
  const idx = w.cellOfWorld(wx, wy);
  if (idx < 0 || w.owner[idx] !== nation.id) { w.notify('Чудо света можно построить только на своей территории.', 'warn'); return null; }
  const def = (BALANCE.wonders.list || []).find(x => x.id === wonderId);
  if (!def) return null;
  if ((w.wonders || []).some(q => q.wonderId === wonderId)) { w.notify(`«${def.ru}» уже построено в другом месте мира.`, 'warn'); return null; }
  if (!Array.isArray(w.wonders)) w.wonders = [];
  const c = w.cellCenter(idx);
  const q = { id: w.nextIds.wonder = (w.nextIds.wonder || 0) + 1, wonderId: def.id, ru: def.ru, icon: def.icon, nationId: nation.id, x: c.x, y: c.y, turn: w.turnNumber };
  w.wonders.push(q);
  w.notify(`${nation.name} возводит чудо света «${def.ru}»: ${def.desc}`, 'ok');
  recordStat(w, nation, 'built');
  w.turn.phase = 'done';
  return q;
}
function tickWonders(w) {
  for (const q of (w.wonders || [])) {
    const n = w.nations[q.nationId];
    if (!n || n.area <= 0) continue;
    if (q.wonderId === 'library' && (q.lastCultureTurn || 0) !== w.turnNumber) {
      q.lastCultureTurn = w.turnNumber;
      if (mech(w).culture || true) n.culture = Math.round(((Number(n.culture) || 0) + 2) * 10) / 10;
    }
  }
}

// ---------------------------------------------------------------- общие множители
export function budgetMult(w, nation) {
  if (!nation) return 1;
  let m = 1;
  if (nation.imperial) m *= BALANCE.imperial.dp || 1.1;
  if (nation.goldenAge && (nation.goldenAge.untilTurn || 0) >= w.turnNumber) m *= BALANCE.goldenAge.dp || 1.25;
  if (mech(w).techs) {
    for (const t of (BALANCE.techs.list || [])) if (t.budget && hasTech(nation, t.id)) m *= t.budget;
  }
  if (mech(w).vassals) {
    const s = suzerainOf(w, nation);
    if (s) m *= 1 - (BALANCE.vassals.tributePct || 0.2);
    else {
      const vs = vassalsOf(w, nation.id).length;
      if (vs) m *= 1 + Math.min(BALANCE.vassals.maxSuzerainBonus || 0.6, vs * (BALANCE.vassals.tributePct || 0.2));
    }
  }
  return m;
}
export function cellCostMult(w, idx, painter, oldNation) {
  let m = 1;
  const c = w.cellCenter(idx);
  // чудеса-защитники (Великая стена, Дворец у столицы) — обороняющегося
  if (oldNation) {
    for (const q of (w.wonders || [])) {
      if (q.nationId !== oldNation.id || q.wonderId !== 'great_wall') continue;
      if (Math.hypot(c.x - q.x, c.y - q.y) <= (BALANCE.wonders.radiusPx || 70)) m *= BALANCE.wonders.wallCostMult || 1.6;
    }
    if (oldNation.capital && hasWonder(w, oldNation, 'palace')) {
      const r = (BALANCE.capitals.radiusPx || 18) * (BALANCE.wonders.palaceMult || 1.5);
      if (Math.hypot(c.x - oldNation.capital.x, c.y - oldNation.capital.y) <= r) m *= BALANCE.capitals.costMult || 2.5;
    }
    if (painter && mech(w).techs && hasTech(painter, 'gunpowder')) m *= 0.85;
    // королевский брак: общая граница дешевле для обеих
    const mb = painter && painter.marriage;
    if (mb && mb.withId === oldNation.id && (mb.untilTurn || 0) >= w.turnNumber) m *= BALANCE.marriage.borderCost || 0.8;
  }
  if (mech(w).techs && painter) {
    for (const t of (BALANCE.techs.list || [])) if (t.foreignCost && hasTech(painter, t.id) && oldNation) m *= t.foreignCost;
  }
  if (w.worldEvent) {
    const def = worldEventDef(w.worldEvent.id);
    if (def && def.costMult) {
      if (def.costMult.all) m *= def.costMult.all;
      if (def.costMult[w.biomes[idx]]) m *= def.costMult[w.biomes[idx]];
    }
  }
  return m;
}
export function drawWeightMult(w, cardId) {
  let m = 1;
  const nation = w.selectedNation ? w.selectedNation() : null;
  if (nation) {
    if (nation.imperial && ['split_regular', 'split_small', 'disaster'].includes(cardId)) m *= BALANCE.imperial.splitMult || 1.25;
    if (cardId === 'disaster' && nation.imperial) m *= (BALANCE.imperial.disasterMult || 1.2) / (BALANCE.imperial.splitMult || 1.25) || 1;
    if (mech(w).techs) {
      for (const t of (BALANCE.techs.list || [])) if (t.cardW && t.cardW[cardId] && hasTech(nation, t.id)) m *= t.cardW[cardId];
      if (cardId === 'wonder' && !hasTech(nation, 'masonry') && (BALANCE.traitW || true)) m *= 0.6;
      if (cardId === 'naval_expedition' && !hasTech(nation, 'seafaring') && !hasWonder(w, nation, 'lighthouse')) m *= 0.75;
    }
    if (cardId === 'union' && nation.marriage && (nation.marriage.untilTurn || 0) >= w.turnNumber) m *= BALANCE.marriage.unionMult || 2;
    if (cardId === 'heir' && !nation.heir && (mech(w).dynasties || (nation.dynasty && nation.dynasty.rulers > 1))) m *= 1.2;
  }
  if (w.worldEvent) {
    const def = worldEventDef(w.worldEvent.id);
    if (def && def.cardW && def.cardW[cardId]) m *= def.cardW[cardId];
  }
  return m;
}

// ---------------------------------------------------------------- 44–66, 74. новые карты колоды
function otherNations(w, nation) {
  return w.activeNationIds.filter(id => id !== nation.id && w.nations[id].area > 0).map(id => w.nations[id]);
}
function randomOtherCell(w, nation, pred = null) {
  const cands = [];
  for (let i = 0; i < w.owner.length; i++) {
    const o = w.owner[i];
    if (!o || o === nation.id || !w.nations[o] || w.nations[o].area <= 0) continue;
    if (pred && !pred(w.nations[o], i)) continue;
    cands.push(i);
  }
  return cands.length ? w.cellCenter(w.rng.pick(cands)) : null;
}
function smallUnrest(w, nation, share = null, label = 'Смута') {
  if (!nation || nation.area < 4) return 0;
  const frac = share != null ? share : (BALANCE.unrest.share || 0.15);
  const want = Math.max(1, Math.floor(nation.area * frac));
  const chunk = w.randomChunk(nation.id, want, 1, { keepRemainderConnected: true });
  if (!chunk.length) return 0;
  const n = eraseCells(w, nation, chunk);
  if (n) w.notify(`${label}: ${nation.name} теряет ${n} клеток окраин.`, 'warn');
  return n;
}
function forceTribute(w, from, to, pct = BALANCE.tributeCard && 0.25) {
  const turn = w.turnNumber + 1;
  from.tributeOwed = { to: to.id, pct, turn };
  to.tributeIn = { from: from.id, pct, turn };
  w.notify(`${from.name} обязуется платить дань ${to.name}: ${Math.round(pct * 100)}% запаса кисти следующего хода.`, 'ok');
}
function forceBorderPact(w, a, b) {
  if (!Array.isArray(w.pacts)) w.pacts = [];
  const ex = w.pacts.find(p => p.type === 'border' && ((p.a === a.id && p.b === b.id) || (p.a === b.id && p.b === a.id)) && (p.untilTurn || 0) >= w.turnNumber);
  if (ex) { w.notify(`Пакт о границах между ${a.name} и ${b.name} уже действует.`, 'info'); return ex; }
  const pact = { id: (w.nextPacts = (w.nextPacts || 0) + 1), type: 'border', a: a.id, b: b.id, sinceTurn: w.turnNumber, untilTurn: w.turnNumber + (BALANCE.pacts.borderTurns || 4) };
  w.pacts.push(pact);
  w.notify(`Пакт о границах между ${a.name} и ${b.name} заключён (до хода ${pact.untilTurn}).`, 'ok');
  return pact;
}
function provokeSplit(w, target, share = 0.2) {
  if (!target || target.area < 12) return null;
  const want = Math.max(3, Math.min(target.area - 8, Math.floor(target.area * share)));
  const chunk = w.randomChunk(target.id, want, 3, { keepRemainderConnected: true });
  if (!chunk.length) return null;
  const origin = w.originFromNation(target);
  const child = w.createNation({ name: w.randomNationName(), color: w.randomColor(), originId: origin.id, faithId: target.faithId });
  for (const idx of chunk) {
    if (w.owner[idx] !== target.id) continue;
    w.owner[idx] = child.id; target.area--; child.area++;
  }
  recordStat(w, target, 'splits');
  w.notify(`Интрига удалась: от ${target.name} откололась ${child.name}.`, 'warn');
  return child;
}
// Применить карту волны 3: возвращает true, если вид карты обработан (аналог switch в world._applyPlayedCard).
export function applyCard(w, nation, def) {
  const kind = def.kind;
  const needNation = () => { if (!nation) { w.notify('Сначала выберите нацию.', 'warn'); return false; } return true; };
  switch (kind) {
    case 'great_discovery': {
      if (!needNation()) return false;
      if (!Array.isArray(nation.techs)) nation.techs = [];
      const opts = availableTechs(nation);
      if (!opts.length) { w.notify(`Все открытия уже сделаны — ${nation.name} получает 3 культуры.`, 'info'); nation.culture = Math.round(((Number(nation.culture) || 0) + 3) * 10) / 10; w.turn.phase = 'done'; return true; }
      const want = opts.find(t => t.id === nation.research) || opts[0];
      researchTech(w, nation, want.id);
      w.turn.phase = 'done';
      return true;
    }
    case 'wonder': {
      if (!needNation()) return false;
      const av = availableWonders(w);
      if (!av.length) {
        // «Великая стройка»: чудеса закончились — культура и приправы нации
        nation.culture = (Number(nation.culture) || 0) + 4;
        w.notify(`Все чудеса света уже построены: ${nation.name} получает 4 культуры.`, 'info');
        w.turn.phase = 'done';
        return true;
      }
      w.turn.phase = 'active';
      w.turn.action = { kind: 'wonder', mode: 'place', options: av.map(x => x.id) };
      return true;
    }
    case 'naval_expedition': {
      if (!needNation()) return false;
      w.turn.phase = 'active';
      w.turn.action = { kind: 'naval_expedition', mode: 'place' };
      return true;
    }
    case 'imperial': {
      if (!needNation()) return false;
      const minArea = BALANCE.imperial.minArea || 150;
      nation.imperial = true;
      w.notify(`${nation.name} провозглашает себя империей! +10% к запасу кисти навсегда, но расколы и катастрофы станут чаще.`, 'ok');
      w.turn.phase = 'done';
      return true;
    }
    case 'great_migration': {
      if (!needNation()) return false;
      if (nation.area < 2) { w.notify('Нечего переселять: у нации слишком мало земли.', 'warn'); return false; }
      w.turn.phase = 'active';
      w.turn.budget = 0; w.turn.budgetMax = 0;
      w.turn.action = { kind: 'migration', mode: 'erase', phase: 'erase', erased: 0, areaBefore: nation.area, great: true };
      return true;
    }
    case 'reformation': {
      if (!needNation()) return false;
      if (!nation.faithId || !w.faiths[nation.faithId]) { w.notify('У нации нет религии — реформировать нечего.', 'warn'); return false; }
      if (!reformReligion(w)) { w.turn.phase = 'done'; return false; }
      return true;
    }
    case 'crusade': {
      if (!needNation()) return false;
      if (!nation.faithId || !w.faiths[nation.faithId]) { w.notify('Для крестового похода нужна религия.', 'warn'); return false; }
      if (!otherNations(w, nation).some(n => n.faithId !== nation.faithId)) { w.notify('Все соседи уже исповедуют вашу веру.', 'info'); w.turn.phase = 'done'; return true; }
      w.turn.phase = 'active';
      w.turn.action = { kind: 'crusade', mode: 'pick', left: BALANCE.crusade.maxTargets || 3, done: 0 };
      return true;
    }
    case 'plague': {
      w.turn.phase = 'active';
      w.turn.action = { kind: 'plague', mode: 'place' };
      return true;
    }
    case 'golden_age': {
      if (!needNation()) return false;
      nation.goldenAge = { untilTurn: w.turnNumber + (BALANCE.goldenAge.turns || 3) };
      w.notify(`Золотой век ${nation.name}: +25% к запасу кисти и дешевле развитие своей земли (до хода ${nation.goldenAge.untilTurn}).`, 'ok');
      w.turn.phase = 'done';
      return true;
    }
    case 'tribute': {
      if (!needNation()) return false;
      w.turn.phase = 'active';
      w.turn.action = { kind: 'tribute', mode: 'pick' };
      return true;
    }
    case 'border_pact': {
      if (!needNation()) return false;
      w.turn.phase = 'active';
      w.turn.action = { kind: 'border_pact', mode: 'pick' };
      return true;
    }
    case 'intrigue': {
      if (!needNation()) return false;
      w.turn.phase = 'active';
      w.turn.action = { kind: 'intrigue', mode: 'pick' };
      return true;
    }
    case 'royal_marriage': {
      if (!needNation()) return false;
      w.turn.phase = 'active';
      w.turn.action = { kind: 'royal_marriage', mode: 'pick' };
      return true;
    }
    case 'secularization': {
      if (!needNation()) return false;
      nation.secularUntil = w.turnNumber + 3;
      nation.faithId = null;
      nation.culture = Math.round(((Number(nation.culture) || 0) + 4) * 10) / 10;
      w.notify(`${nation.name} становится светским государством: религия утрачена, +4 культуры, 3 хода иммунитета к обращению.`, 'ok');
      w.turn.phase = 'done';
      return true;
    }
    case 'heir': {
      // Задача 13: «Наследник» назначает преемника (nation.heir), не убивая и не меняя живого правителя.
      if (!needNation()) return false;
      designateHeir(w, nation);
      w.turn.phase = 'done';
      return true;
    }
    case 'unrest': {
      if (!needNation()) return false;
      smallUnrest(w, nation, BALANCE.unrest.share || 0.15, 'Смута');
      w.turn.phase = 'done';
      return true;
    }
    case 'annex_tribe': {
      if (!needNation()) return false;
      if (!otherNations(w, nation).some(n => n.isTribe)) { w.notify('Поблизости нет племён для присоединения.', 'info'); w.turn.phase = 'done'; return true; }
      w.turn.phase = 'active';
      w.turn.action = { kind: 'annex_tribe', mode: 'pick' };
      return true;
    }
    case 'grand_construction': {
      if (!needNation()) return false;
      w.turn.phase = 'active';
      w.turn.action = { kind: 'grand_construction', mode: 'place', point: null };
      return true;
    }
    case 'raid': {
      if (!needNation()) return false;
      w.turn.phase = 'active';
      w.turn.action = { kind: 'raid', mode: 'pick' };
      return true;
    }
    case 'tolerance_edict': {
      if (!needNation()) return false;
      nation.toleranceUntil = w.turnNumber + 3;
      w.notify(`${nation.name}: указ о веротерпимости — все религии дают культуру, чужое обращение не действует (3 хода).`, 'ok');
      if (mech(w).culture) nation.culture = Math.round(((Number(nation.culture) || 0) + 1) * 10) / 10;
      w.turn.phase = 'done';
      return true;
    }
    case 'joker': {
      const options = rollJokerOptions(w);
      w.turn.phase = 'joker';
      w.turn.action = { kind: 'joker', mode: 'choose', options };
      return true;
    }
    default: return false;
  }
}
// Доступность карт волны 3 (вызывается из world.cardAvailable как запасной вариант).
export function cardAvailable(w, cardId) {
  const def = CARD_MAP[cardId];
  if (!def) return false;
  const nation = w.selectedNation();
  const kind = def.kind;
  const other = !!nation && otherNations(w, nation).length > 0;
  switch (kind) {
    case 'great_discovery': return !!nation;
    case 'wonder': return !!nation;
    case 'naval_expedition': return !!nation && nation.area > 0;
    case 'imperial': return !!nation && !nation.imperial && nation.area >= Math.floor((BALANCE.imperial.minArea || 150) * 0.5);
    case 'great_migration': return !!nation && nation.area >= 2;
    case 'reformation': return !!nation && !!nation.faithId && !!w.faiths[nation.faithId];
    case 'crusade': return !!nation && !!nation.faithId && !!w.faiths[nation.faithId] && otherNations(w, nation).some(n => n.faithId !== nation.faithId);
    case 'plague': return w.activeNationIds.length > 0;
    case 'golden_age': return !!nation;
    case 'tribute':
    case 'border_pact':
    case 'intrigue':
    case 'royal_marriage':
    case 'raid': return !!nation && other;
    case 'secularization': return !!nation && (!!nation.faithId || true);
    case 'heir': return !!nation;
    case 'unrest': return !!nation && nation.area >= 6;
    case 'annex_tribe': return !!nation && otherNations(w, nation).some(n => n.isTribe);
    case 'grand_construction': return !!nation && nation.area >= 4;
    case 'tolerance_edict': return !!nation;
    case 'joker': return true;
    default: return false;
  }
}
// Варианты для джокера: все доступные карты с ненулевым весом (кроме самого джокера, совета и миграции).
export function rollJokerOptions(w) {
  const entries = [];
  for (const c of CARDS) {
    if (!c || c.id === 'joker' || c.kind === 'council' || c.kind === 'joker' || c.id === 'migration') continue;
    if (c.kind === 'age' && !BALANCE.ages[c.age]) continue;
    if (!w.cardAvailable(c.id)) continue;
    const wt = w.cardWeight(c.id);
    if (wt > 0) entries.push({ key: c.id, weight: wt });
  }
  if (!entries.length) {
    for (const id of ['expand_small', 'expand_medium', 'expand_large', 'new_nation', 'new_tribe', 'marker', 'disaster']) {
      if (w.cardAvailable(id)) entries.push({ key: id, weight: 1 });
    }
  }
  // сортируем по весу убыв. и возвращаем до 12 вариантов
  entries.sort((a, b) => b.weight - a.weight);
  return entries.slice(0, 12).map(e => e.key);
}
export function resolveJoker(w, cardId) {
  const action = w.turn.action;
  if (w.turn.phase !== 'joker' || !action || action.kind !== 'joker') return { ok: false, reason: 'none' };
  const options = action.options || [];
  if (!options.includes(cardId)) return { ok: false, reason: 'invalid' };
  const def = w.cardDef(cardId);
  if (!def || !w.cardAvailable(cardId)) return { ok: false, reason: 'unplayable' };
  w.turn.cardId = cardId;
  w.turn.phase = 'offer';
  w.turn.action = null;
  const ok = w._applyPlayedCard(def);
  if (!ok) {
    w.turn.cardId = 'joker';
    w.turn.phase = 'joker';
    w.turn.action = action;
    return { ok: false, reason: 'unplayable' };
  }
  return { ok: true, def, action: w.turn.action };
}
// Реформация: отделить ересь от религии нации (имя и цвет — по выбору игрока или случайные).
export function reformReligion(w, name = null, color = null) {
  const nation = w.selectedNation();
  if (!nation || !nation.faithId || !w.faiths[nation.faithId]) { w.notify('У нации нет религии для реформации.', 'warn'); return null; }
  const parentId = nation.faithId;
  const child = splitHeresy(w, parentId, { nationId: nation.id, name: name || null, color: color || null });
  if (!child) return null;
  nation.culture = Math.round(((Number(nation.culture) || 0) + 2) * 10) / 10;
  w.turn.phase = 'done';
  return child;
}
// Клик по карте для карт волны 3 (режимы pick/place).
export function handlePick(w, wx, wy) {
  const action = w.turn.action, nation = w.selectedNation();
  if (!action || !nation) return false;
  const idx = w.cellOfWorld(wx, wy);
  const target = idx >= 0 ? nationAtCell(w, idx) : null;
  const kind = action.kind;
  if (kind === 'crusade') {
    if (!target || target.id === nation.id) { w.notify('Кликните по территории другой нации.', 'warn'); return false; }
    if (!nation.faithId || !w.faiths[nation.faithId]) return false;
    if (target.faithId === nation.faithId) { w.notify(`${target.name} уже исповедует вашу веру.`, 'info'); return false; }
    const chk = canConvert(w, nation, target);
    if (!chk.ok) { w.notify(chk.msg || 'Обращение не удалось.', 'warn'); return false; }
    target.faithId = nation.faithId;
    action.left = (action.left || 1) - 1;
    action.done = (action.done || 0) + 1;
    w.notify(`Крестовый поход: ${target.name} обратилась в «${w.faiths[nation.faithId].name}» (осталось целей: ${Math.max(0, action.left)}).`, 'ok');
    const risk = (BALANCE.crusade.riskPerTarget || 0.15) * action.done;
    if (w.rng.next() < risk) smallUnrest(w, nation, 0.1, 'Крестовый поход обернулся катастрофой');
    const more = otherNations(w, nation).some(n => n.faithId !== nation.faithId);
    if (action.left <= 0 || !more) w.turn.phase = 'done';
    return true;
  }
  if (!target || target.id === nation.id) { w.notify('Кликните по территории другой нации.', 'warn'); return false; }
  switch (kind) {
    case 'tribute': {
      const p = clamp01((BALANCE.tributeCard.refuseBase || 0.35) + (target.area > nation.area ? 0.2 : -0.15) + (target.leader && target.leader.traits[0] === 'conqueror' ? 0.15 : 0));
      if (w.rng.next() < p) {
        w.notify(`${target.name} отказалась платить дань ${nation.name}!`, 'warn');
        smallUnrest(w, target, 0.1, 'Отказ от дани');
      } else forceTribute(w, target, nation, 0.25);
      w.turn.phase = 'done';
      return true;
    }
    case 'border_pact': forceBorderPact(w, nation, target); w.turn.phase = 'done'; return true;
    case 'intrigue': {
      const p = clamp01((BALANCE.intrigue.baseChance || 0.6) + (nation.area - target.area) / Math.max(1, nation.area + target.area) * 0.4);
      if (w.rng.next() < p && target.area >= 12) provokeSplit(w, target, 0.2);
      else { w.notify(`Интрига против ${target.name} провалилась: заговор раскрыт.`, 'warn'); smallUnrest(w, nation, 0.1, 'Провал интриги'); }
      w.turn.phase = 'done';
      return true;
    }
    case 'royal_marriage': {
      nation.marriage = { withId: target.id, untilTurn: w.turnNumber + (BALANCE.marriage.turns || 6) };
      target.marriage = { withId: nation.id, untilTurn: w.turnNumber + (BALANCE.marriage.turns || 6) };
      w.notify(`Династический союз: ${nation.name} и ${target.name} породнились (до хода ${nation.marriage.untilTurn}). Шанс унии вырос, общая граница дешевле.`, 'ok');
      w.turn.phase = 'done';
      return true;
    }
    case 'annex_tribe': {
      if (!target.isTribe) { w.notify('Кликните по племени.', 'warn'); return false; }
      for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === target.id) w.owner[i] = nation.id;
      nation.area += target.area;
      w.notify(`${nation.name} мирно присоединила племя ${target.name}.`, 'ok');
      recordStat(w, nation, 'unions');
      w.killNation(target.id);
      w.turn.phase = 'done';
      return true;
    }
    case 'raid': {
      const share = BALANCE.raid.share || 0.12;
      const want = Math.min(BALANCE.raid.maxCells || 30, Math.max(1, Math.floor(target.area * share)));
      const chunk = w.randomChunk(target.id, want, 1, { keepRemainderConnected: true });
      if (!chunk.length) { w.notify('Набег не удался: не удалось захватить клетки.', 'info'); w.turn.phase = 'done'; return true; }
      let got = 0;
      for (const i of chunk) { if (w.owner[i] !== target.id) continue; w.owner[i] = nation.id; target.area--; nation.area++; got++; }
      w.notify(`Набег ${nation.name} на ${target.name}: захвачено ${got} клеток.`, 'ok');
      if (target.area <= 0) w.killNation(target.id);
      if (w.rng.next() < (BALANCE.raid.risk || 0.3)) smallUnrest(w, nation, 0.08, 'Набег обернулся катастрофой');
      w.turn.phase = 'done';
      return true;
    }
    default: return false;
  }
}
export function handlePlace(w, wx, wy) {
  const action = w.turn.action, nation = w.selectedNation();
  if (!action) return false;
  switch (action.kind) {
    case 'wonder': {
      if (!nation) return false;
      const opts = action.options || [];
      const free = opts.filter(id => !(w.wonders || []).some(q => q.wonderId === id));
      if (!free.length) { w.turn.phase = 'done'; return true; }
      return !!buildWonder(w, free[0], wx, wy);
    }
    case 'plague': {
      const ep = startEpidemic(w, wx, wy);
      if (!ep) return false;
      w.turn.phase = 'done';
      return true;
    }
    case 'naval_expedition': return placeNavalColony(w, wx, wy);
    case 'grand_construction': {
      if (!nation) return false;
      const idx = w.cellOfWorld(wx, wy);
      if (idx < 0 || w.owner[idx] !== nation.id) { w.notify('Дорогу можно проложить только по своей территории.', 'warn'); return false; }
      const c = w.cellCenter(idx);
      if (!action.point) {
        action.point = { x: c.x, y: c.y };
        w.notify('Первый конец дороги отмечен. Укажите второй на своей территории (или тот же — отмена).', 'info');
        return true;
      }
      const d = Math.hypot(c.x - action.point.x, c.y - action.point.y);
      const nodes = Math.max(1, Math.round(d / Math.max(w.cellW, w.cellH)));
      const gain = Math.min(10, 1 + nodes);
      nation.culture = Math.round(((Number(nation.culture) || 0) + gain) * 10) / 10;
      nation.tradeSpices = (nation.tradeSpices || 0) + gain * 2;
      nation.roads = (nation.roads || 0) + 1;
      const mx = (action.point.x + c.x) / 2, my = (action.point.y + c.y) / 2;
      if (mx !== c.x || my !== c.y) {
        w.markers.push({ id: w.nextIds.marker++, name: 'Дорога', x: mx, y: my, icon: '🛤', notes: '', nationId: nation.id });
      }
      w.notify(`Великая стройка в ${nation.name}: дорога на ${nodes} узлов принесла ${gain} культуры и ${gain * 2} припасов.`, 'ok');
      w.turn.phase = 'done';
      return true;
    }
    default: return false;
  }
}
// Авто-действие ИИ для карт волны 3 (для «Котла» и прогноза).
function autoWave3(w, nation, a) {
  const other = otherNations(w, nation);
  const tryPick = (list) => {
    for (const n of list) {
      const cells = cellsOfNation(w, n.id);
      for (let k = 0; k < Math.min(6, cells.length); k++) {
        const c = w.cellCenter(w.rng.pick(cells));
        if (handlePick(w, c.x, c.y)) return true;
      }
    }
    return false;
  };
  const own = cellsOfNation(w, nation.id);
  const ownPoint = () => own.length ? w.cellCenter(w.rng.pick(own)) : randomLandCell(w);
  switch (a.kind) {
    case 'great_discovery': {
      const id = ((a.options && a.options[0]) || null);
      if (id && researchTech(w, nation, id)) w.turn.phase = 'done';
      else w.turn.phase = 'done';
      return;
    }
    case 'joker': {
      const choice = pickStrategyCard(w, nation, a.options || []);
      if (!choice || !resolveJoker(w, choice).ok) { w.turn.phase = 'done'; }
      return;
    }
    case 'wonder': {
      const p = ownPoint();
      if (!p || !handlePlace(w, p.x, p.y)) w.turn.phase = 'done';
      return;
    }
    case 'naval_expedition':
    case 'plague': {
      // ищем сушу за водой / свободную землю
      let done = false;
      for (let k = 0; k < 30 && !done; k++) {
        const i = w.rng.int(0, w.owner.length - 1);
        if (!w.biomes[i]) continue;
        const c = w.cellCenter(i);
        if (handlePlace(w, c.x, c.y)) done = true;
      }
      if (!done) w.turn.phase = 'done';
      return;
    }
    case 'grand_construction': {
      const p1 = ownPoint(), p2 = ownPoint();
      if (!p1) { w.turn.phase = 'done'; return; }
      handlePlace(w, p1.x, p1.y);
      if (w.turn.phase === 'active') { if (!p2 || !handlePlace(w, p2.x, p2.y)) w.turn.phase = 'done'; }
      return;
    }
    case 'crusade': {
      let guard = 0;
      while (w.turn.phase === 'active' && guard++ < 5) {
        if (!tryPick(other)) break;
      }
      w.turn.phase = 'done';
      return;
    }
    case 'annex_tribe': {
      const tribes = other.filter(n => n.isTribe);
      if (!tryPick(tribes)) w.turn.phase = 'done';
      return;
    }
    case 'raid': {
      const cands = other.slice().sort((x, y) => x.area - y.area);
      if (!tryPick(cands)) w.turn.phase = 'done';
      return;
    }
    default: {
      if (!tryPick(other)) w.turn.phase = 'done';
    }
  }
}
// Общий тик дипломатии волны 3 в конце хода.
function tickDiplomacy(w) {
  for (const n of Object.values(w.nations)) {
    if (n.goldenAge && (n.goldenAge.untilTurn || 0) < w.turnNumber) { n.goldenAge = null; }
    if (n.marriage && ((n.marriage.untilTurn || 0) < w.turnNumber || !w.nations[n.marriage.withId])) n.marriage = null;
    if (n.secularUntil && n.secularUntil < w.turnNumber) n.secularUntil = 0;
    if (n.toleranceUntil && n.toleranceUntil < w.turnNumber) n.toleranceUntil = 0;
  }
  tickVassals(w);
}
// Оверлей-данные для рендерера: торговые пути (с морскими экспедициями и династическими браками),
// чудеса, очаги болезней, тепловая сетка приправ.
export function overlayData(w) {
  const trade = [];
  if (mech(w).tradeRoutes) {
    for (const r of tradeRoutes(w)) trade.push({ from: r.from, to: r.to, label: r.label, kind: 'trade' });
  }
  for (const n of Object.values(w.nations || {})) {
    for (const r of (n.navalRoutes || [])) trade.push({ from: { x: r.x1, y: r.y1 }, to: { x: r.x2, y: r.y2 }, kind: 'expedition' });
    if (n.marriage && w.nations[n.marriage.withId] && n.id < n.marriage.withId) {
      const a = n.capital || n.lastCenter, b = w.nations[n.marriage.withId].capital || w.nations[n.marriage.withId].lastCenter;
      if (a && b) trade.push({ from: { x: a.x, y: a.y }, to: { x: b.x, y: b.y }, kind: 'dynasty' });
    }
  }
  const wonders = (w.wonders || []).map(q => ({ x: q.x, y: q.y, name: q.ru, icon: q.icon }));
  let spices = null;
  if (mech(w).spices) {
    if (w._spicesTurn !== w.turnNumber) recomputeSpices(w);
    const grid = new Float32Array(w.gridW * w.gridH);
    let max = 0;
    for (const n of Object.values(w.nations || {})) max = Math.max(max, (n.spices && n.spices.total) || 0);
    if (max > 0) {
      for (let i = 0; i < w.owner.length; i++) {
        const n = w.owner[i] ? w.nations[w.owner[i]] : null;
        if (n && n.spices) grid[i] = Math.min(1, (n.spices.total || 0) / max);
      }
      spices = grid;
    }
  }
  return { trade, wonders, disease: epidemicOverlay(w), spices };
}
// Общий тик волны 3 (вызывается из onTurnFinished).
function tickWave3(w) {
  try { tickHeresies(w); } catch (err) { console.warn('heresies', err); }
  try { tickShrines(w); } catch (err) { console.warn('shrines', err); }
  try { tickTrade(w); } catch (err) { console.warn('tradeRoutes', err); }
  try { tickTechs(w); } catch (err) { console.warn('techs', err); }
  try { tickWorldEvents(w); } catch (err) { console.warn('worldEvents', err); }
  try { tickEpidemics(w); } catch (err) { console.warn('epidemics', err); }
  try { tickWonders(w); } catch (err) { console.warn('wonders', err); }
  try { tickDiplomacy(w); } catch (err) { console.warn('diplomacy', err); }
}
