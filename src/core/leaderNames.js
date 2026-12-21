// Региональные имена правителей и династий (задача 12).
// Приоритет: регион (его культура из реестра maps/regions/<mapId>.json) → глобальная настройка языка
// (mechanics.langLeaders / LEADER_NAMES_BY_LANG) только как запасной вариант для карт без реестра/региона.
// Модуль не трогает world.js/mechanics.js: Р1 вызывает эти функции из generateLeader/randomLeaderName/heir.
import {
  NAME_POOLS, NEUTRAL_POOL,
} from '../config/cultures.js';
import {
  LEADER_NAMES, LEADER_NAMES_BY_LANG, DYNASTY_NAMES_BY_LANG, LANGUAGES_FOR_NAMES,
} from '../config/content.js';
import {
  loadRegionRegistry, regionAtWorld, regionAtGrid, regionAtCell, regionById,
} from './regions.js';

// ------------------------------------------------------------------ синхронный кэш реестров
// generateLeader синхронный, а реестр грузится через fetch, поэтому реестр один раз кладётся в sync-кэш
// (ensureRegionalNames / primeRegionRegistry / setRegionRegistry), а дальше читается синхронно.
const syncRegistries = new Map(); // mapId → registry | null
const pendingLoads = new Map();   // mapId → Promise<registry|null>

const isObj = (v) => !!v && typeof v === 'object';
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isRegistry = (r) => isObj(r) && Array.isArray(r.regions) && typeof r.mask === 'string' && r.regions.length > 0;

/** Положить реестр в синхронный кэш (для тестов/офлайн-режима). Возвращает его же или null. */
export function setRegionRegistry(mapId, registry) {
  if (typeof mapId !== 'string' || !mapId) return null;
  const reg = isRegistry(registry) ? registry : null;
  syncRegistries.set(mapId, reg);
  return reg;
}

/** Реестр из синхронного кэша (или null). */
export function getRegionRegistrySync(mapId) {
  return (typeof mapId === 'string' && syncRegistries.get(mapId)) || null;
}

/** Очистить синхронный кэш (для тестов). Без аргумента — весь. */
export function clearLeaderNamesCache(mapId = null) {
  if (mapId == null) { syncRegistries.clear(); pendingLoads.clear(); return; }
  syncRegistries.delete(mapId);
  pendingLoads.delete(mapId);
}

/**
 * Асинхронно загрузить реестр карты и положить в sync-кэш. Никогда не бросает.
 * opts: { fetch?, force?, registry?, cultures?, silent?, strict? }
 * @returns {Promise<object|null>} реестр или null (нет реестра/ошибка/валидация не прошла)
 */
export async function primeRegionRegistry(mapId, opts = {}) {
  if (typeof mapId !== 'string' || !mapId) return null;
  if (opts.registry !== undefined) return setRegionRegistry(mapId, opts.registry);
  if (!opts.force && syncRegistries.has(mapId)) return syncRegistries.get(mapId);
  if (!opts.force && pendingLoads.has(mapId)) return pendingLoads.get(mapId);
  const p = (async () => {
    try {
      const reg = await loadRegionRegistry(mapId, { silent: true, ...opts });
      const clean = isRegistry(reg) ? reg : null;
      if (clean || !opts.force) syncRegistries.set(mapId, clean);
      return clean;
    } catch {
      syncRegistries.set(mapId, null);
      return null;
    } finally {
      pendingLoads.delete(mapId);
    }
  })();
  pendingLoads.set(mapId, p);
  return p;
}

/**
 * Прогреть региональные имена для мира (fire-and-forget из World constructor/fromJSON).
 * Никогда не бросает и не ждёт; возвращает Promise<registry|null>.
 */
export function ensureRegionalNames(world, opts = {}) {
  try {
    const mapId = world && world.mapId;
    if (typeof mapId !== 'string' || !mapId) return Promise.resolve(null);
    if (opts.registry !== undefined) return Promise.resolve(setRegionRegistry(mapId, opts.registry));
    if (!opts.force && syncRegistries.has(mapId)) return Promise.resolve(syncRegistries.get(mapId));
    return primeRegionRegistry(mapId, opts).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}

// ------------------------------------------------------------------ внутренние хелперы
function worldRegistry(world, opts = {}) {
  if (opts.registry !== undefined) return isRegistry(opts.registry) ? opts.registry : null;
  if (isObj(world)) {
    for (const key of ['regionRegistry', 'regionsRegistry', 'registry']) {
      if (isRegistry(world[key])) return world[key];
    }
    if (typeof world.mapId === 'string' && syncRegistries.has(world.mapId)) {
      const r = syncRegistries.get(world.mapId);
      return isRegistry(r) ? r : null;
    }
  }
  return null;
}

function makeRng(world, opts = {}) {
  if (opts.rng && typeof opts.rng.pick === 'function') return opts.rng;
  if (isObj(world) && world.rng && typeof world.rng.pick === 'function') return world.rng;
  const pick = (arr) => (arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : undefined);
  return { pick, next: () => Math.random() };
}

function langKeyOf(world) {
  const v = world && world.settings && world.settings.mechanics && world.settings.mechanics.langLeaders;
  return LANGUAGES_FOR_NAMES.includes(v) ? v : null;
}

// База имени без римской цифры/номера в конце («Генрих II» → «Генрих»), для проверки занятости.
export function leaderBaseName(name) {
  if (typeof name !== 'string') return '';
  return name.replace(/\s+(?:[IVXLCDM]+|\d+)$/u, '').trim();
}

function pickUnique(rng, pool, avoid) {
  if (!Array.isArray(pool) || !pool.length) return null;
  const taken = avoid instanceof Set ? avoid : new Set(avoid || []);
  for (let i = 0; i < 24; i++) {
    const v = rng.pick(pool);
    if (v && !taken.has(String(v).toLowerCase())) return v;
  }
  return rng.pick(pool) || pool[0];
}

function takenNames(world, opts, target) {
  const out = new Set();
  const add = (v) => { if (typeof v === 'string' && v.trim()) out.add(leaderBaseName(v).toLowerCase()); };
  if (Array.isArray(opts && opts.avoid)) for (const v of opts.avoid) add(v);
  if (isObj(target)) {
    if (target.leader && target.leader.name) add(target.leader.name);
    if (target.heir && target.heir.name) add(target.heir.name);
  }
  if (isObj(world) && isObj(world.nations)) {
    for (const n of Object.values(world.nations)) {
      if (n && n.leader && n.leader.name) add(n.leader.name);
      if (n && n.heir && n.heir.name) add(n.heir.name);
    }
  }
  return out;
}

function takenDynasties(world, opts, target) {
  const out = new Set();
  const add = (v) => { if (typeof v === 'string' && v.trim()) out.add(v.trim().toLowerCase()); };
  if (isObj(opts)) {
    if (Array.isArray(opts.avoidDynasties)) for (const v of opts.avoidDynasties) add(v);
    if (opts.switchedFrom) add(opts.switchedFrom);
  }
  if (isObj(target) && target.dynasty && target.dynasty.name) add(target.dynasty.name);
  if (isObj(world) && isObj(world.nations)) {
    for (const n of Object.values(world.nations)) if (n && n.dynasty && n.dynasty.name) add(n.dynasty.name);
  }
  return out;
}

function cellSize(world, reg) {
  const gw = (reg && reg.gridW | 0) || (world && world.gridW | 0) || 0;
  const gh = (reg && reg.gridH | 0) || (world && world.gridH | 0) || 0;
  // Геометрия реестра приоритетна (если передан opts.registry/regionRegistry с другой сеткой), иначе — мир.
  const cw = (reg && isNum(reg.width) && reg.width > 0 && gw) ? reg.width / gw
    : ((isObj(world) && isNum(world.cellW) && world.cellW > 0) ? world.cellW
      : ((isObj(world) && isNum(world.width) && gw) ? world.width / gw : 0));
  const ch = (reg && isNum(reg.height) && reg.height > 0 && gh) ? reg.height / gh
    : ((isObj(world) && isNum(world.cellH) && world.cellH > 0) ? world.cellH
      : ((isObj(world) && isNum(world.height) && gh) ? world.height / gh : 0));
  return { cw, ch };
}

// Регион по мировой точке с зажимом к сетке (как в validateRegistry: якорь на правой/нижней границе мира).
function regionAtPoint(world, reg, x, y) {
  if (!isNum(x) || !isNum(y) || !isObj(reg)) return null;
  const gw = reg.gridW | 0, gh = reg.gridH | 0;
  const { cw, ch } = cellSize(world, reg);
  if (!(gw > 0 && gh > 0 && cw > 0 && ch > 0)) return null;
  const W = gw * cw, H = gh * ch;
  const eps = Math.max(cw, ch) * 1e-6;
  if (x < -eps || y < -eps || x > W + eps || y > H + eps) return null;
  const gx = Math.min(gw - 1, Math.max(0, Math.floor(x / cw)));
  const gy = Math.min(gh - 1, Math.max(0, Math.floor(y / ch)));
  return regionAtGrid(reg, gx, gy);
}

// Регион по id (строка) внутри реестра.
function hit(reg, region, extra = {}) {
  if (!region) return null;
  return {
    registry: reg,
    region,
    regionId: region.id || null,
    regionRu: region.ru || null,
    culture: region.culture || null,
    ...extra,
  };
}

// Центроид клеток нации по world.owner (мировые координаты) или null.
function nationCentroid(world, nationId) {
  const owner = world && world.owner;
  const gw = world && (world.gridW | 0);
  const gh = world && (world.gridH | 0);
  if (!owner || !gw || !gh || !isNum(nationId)) return null;
  const { cw, ch } = cellSize(world, null);
  if (!(cw > 0 && ch > 0)) return null;
  const n = Math.min(owner.length, gw * gh);
  let sx = 0, sy = 0, cnt = 0;
  for (let i = 0; i < n; i++) {
    if (owner[i] !== nationId) continue;
    const gy = (i / gw) | 0;
    const gx = i - gy * gw;
    sx += (gx + 0.5) * cw;
    sy += (gy + 0.5) * ch;
    cnt++;
  }
  return cnt ? { x: sx / cnt, y: sy / cnt, cells: cnt } : null;
}

function resolveNation(world, reg, nation, opts = {}) {
  if (!isObj(nation)) return null;
  // 1) столица (мировые координаты)
  if (isObj(nation.capital) && isNum(nation.capital.x) && isNum(nation.capital.y)) {
    const r = regionAtPoint(world, reg, nation.capital.x, nation.capital.y);
    if (r) return hit(reg, r, { source: 'capital', x: nation.capital.x, y: nation.capital.y });
  }
  // 2) центроид клеток нации
  if (isNum(nation.id)) {
    const c = nationCentroid(world, nation.id);
    if (c) {
      const r = regionAtPoint(world, reg, c.x, c.y);
      if (r) return hit(reg, r, { source: 'cells', x: c.x, y: c.y });
    }
  }
  // 3) последний центр (у исчезнувших/возрождённых)
  if (isObj(nation.lastCenter) && isNum(nation.lastCenter.x) && isNum(nation.lastCenter.y)) {
    const r = regionAtPoint(world, reg, nation.lastCenter.x, nation.lastCenter.y);
    if (r) return hit(reg, r, { source: 'lastCenter', x: nation.lastCenter.x, y: nation.lastCenter.y });
  }
  // 4) сохранённый regionId (если координат нет/они вне суши)
  if (typeof nation.regionId === 'string') {
    const r = regionById(reg, nation.regionId);
    if (r) return hit(reg, r, { source: 'stored' });
  }
  return null;
}

/**
 * Универсальное определение региона: nation | nationId | {x,y} | {cellIndex} | {gx,gy} | regionId | {regionId}.
 * @returns {{registry, region, regionId, regionRu, culture, source?, x?, y?}|null}
 */
export function resolveRegion(world, target, opts = {}) {
  try {
    if (!isObj(world) || target == null) return null;
    const reg = worldRegistry(world, opts);
    if (!reg) return null;
    if (typeof target === 'string') return hit(reg, regionById(reg, target));
    if (typeof target === 'number') {
      if (isObj(world.nations) && world.nations[target]) {
        return resolveNation(world, reg, world.nations[target], opts);
      }
      return hit(reg, regionAtCell(reg, target));
    }
    if (!isObj(target)) return null;
    if (typeof target.regionId === 'string') {
      const h = hit(reg, regionById(reg, target.regionId), { source: 'regionId' });
      if (h) return h;
    }
    if (isNum(target.cellIndex)) return hit(reg, regionAtCell(reg, target.cellIndex));
    if (isNum(target.gx) && isNum(target.gy)) return hit(reg, regionAtGrid(reg, target.gx | 0, target.gy | 0));
    if (isNum(target.x) && isNum(target.y) && !target.id && !target.capital && !target.lastCenter) {
      return hit(reg, regionAtPoint(world, reg, target.x, target.y));
    }
    // объект нации (или nationId в поле id)
    const nation = (isNum(target.id) && isObj(world.nations) && world.nations[target.id] === target) ? target : target;
    if (isObj(world.nations) && isNum(target.id) && !world.nations[target.id] && (isNum(target.x) || isNum(target.y))) {
      // обычный объект координат {x,y,id}
      return hit(reg, regionAtPoint(world, reg, target.x, target.y));
    }
    return resolveNation(world, reg, nation, opts);
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ публичные хелперы региона
export function regionForPoint(world, x, y, opts = {}) {
  try {
    if (!isNum(x) || !isNum(y)) return null;
    const reg = worldRegistry(world, opts);
    if (!reg) return null;
    return hit(reg, regionAtPoint(world, reg, x, y));
  } catch { return null; }
}

export function regionForCellIndex(world, cellIndex, opts = {}) {
  try {
    if (!isNum(cellIndex)) return null;
    const reg = worldRegistry(world, opts);
    if (!reg) return null;
    return hit(reg, regionAtCell(reg, cellIndex));
  } catch { return null; }
}

export function regionForNation(world, nation, opts = {}) {
  try {
    if (!isObj(world) || nation == null) return null;
    const reg = worldRegistry(world, opts);
    if (!reg) return null;
    let n = nation;
    if (typeof nation === 'number' || typeof nation === 'string') {
      n = (isObj(world.nations) && world.nations[nation]) || null;
    }
    if (!n) return null;
    return resolveNation(world, reg, n, opts);
  } catch { return null; }
}

// ------------------------------------------------------------------ пулы
/**
 * Региональный пул имён правителей/династий/титулов для региона нации (или null, если региона нет).
 * Источник — NAME_POOLS[culture региона] (или NEUTRAL_POOL, если культуры нет в прикладном конфиге).
 * opts.includeRegionRulerNames — добавить исторические region.rulerNames из реестра (по умолчанию НЕТ:
 * пул культуры остаётся чистым, «чужих» имён быть не должно).
 */
export function regionalLeaderPool(world, target, opts = {}) {
  try {
    const res = resolveRegion(world, target, opts);
    if (!res) return null;
    const region = res.region;
    const culture = region.culture || null;
    const base = (culture && NAME_POOLS[culture]) || null;
    const p = base || NEUTRAL_POOL;
    const extraNames = (opts.includeRegionRulerNames && Array.isArray(region.rulerNames)) ? region.rulerNames : [];
    return {
      regional: true,
      regionId: res.regionId,
      regionRu: res.regionRu,
      culture: base ? culture : 'neutral',
      regionCulture: culture,
      male: [...extraNames, ...p.male],
      female: [...p.female],
      dynasties: [...p.dynasties],
      titlesM: [...(p.titlesM || NEUTRAL_POOL.titlesM)],
      titlesF: [...(p.titlesF || NEUTRAL_POOL.titlesF)],
      states: [...(p.states || NEUTRAL_POOL.states)],
      source: res.source || null,
    };
  } catch { return null; }
}

// Активное государство региона по году (если opts.year передан), иначе null.
function activeState(pool, region, opts) {
  const year = isNum(opts && opts.year) ? opts.year : null;
  if (year == null || !region || !Array.isArray(region.states)) return null;
  return region.states.find((s) => s && isNum(s.from) && isNum(s.to) && year >= s.from && year <= s.to) || null;
}

function identityFromPool(world, res, pool, opts, target) {
  const rng = makeRng(world, opts);
  const avoid = takenNames(world, opts, target);
  const avoidDyn = takenDynasties(world, opts, target);
  let gender = opts.gender === 'f' || opts.gender === 'female' ? 'f' : (opts.gender === 'm' || opts.gender === 'male' ? 'm' : null);
  if (!gender) gender = rng.next() < 0.15 ? 'f' : 'm';
  const list = gender === 'f' ? pool.female : pool.male;
  let name = pickUnique(rng, list, avoid);
  if (!name) name = pickUnique(rng, pool.male, avoid);
  let dynasty = null;
  if (typeof opts.dynasty === 'string' && opts.dynasty.trim()) {
    dynasty = opts.dynasty; // переданная династия возвращается без подмены
  } else {
    dynasty = (opts.dynasty === false) ? null : pickUnique(rng, pool.dynasties, avoidDyn);
  }
  const out = {
    name,
    dynasty,
    dynastyName: dynasty,
    gender,
    titlesM: pool.titlesM,
    titlesF: pool.titlesF,
    regional: true,
    culture: pool.culture,
    regionCulture: pool.regionCulture,
    regionId: pool.regionId,
    regionRu: pool.regionRu,
    activeState: activeState(pool, res && res.region, opts),
  };
  return out;
}

// Глобальный запасной вариант (точь-в-точь прежнее поведение mechanics.pickLeaderName/pickDynasty).
function globalIdentity(world, opts = {}, target = null) {
  const rng = makeRng(world, opts);
  const lang = langKeyOf(world);
  const namePool = lang ? LEADER_NAMES_BY_LANG[lang] : LEADER_NAMES;
  const dynPool = lang ? DYNASTY_NAMES_BY_LANG[lang] : Object.values(DYNASTY_NAMES_BY_LANG).flat();
  const name = pickUnique(rng, namePool, takenNames(world, opts, target));
  let dynasty = null;
  if (typeof opts.dynasty === 'string' && opts.dynasty.trim()) dynasty = opts.dynasty;
  else if (opts.dynasty !== false) dynasty = pickUnique(rng, dynPool, takenDynasties(world, opts, target));
  return {
    name,
    dynasty,
    dynastyName: dynasty,
    gender: null,
    regional: false,
    culture: null,
    regionCulture: null,
    regionId: null,
    regionRu: null,
    activeState: null,
    fallbackLang: lang || 'any',
  };
}

// ------------------------------------------------------------------ выбор имени
/**
 * Имя/династия правителя ТОЛЬКО по региону. null — если региона нет (тогда вызывающий идёт глобальным путём).
 * @returns {{name, dynasty, dynastyName, gender, regional:true, culture, regionCulture, regionId, regionRu, titlesM, titlesF}|null}
 */
export function pickRegionalLeaderName(world, target, opts = {}) {
  try {
    const pool = regionalLeaderPool(world, target, opts);
    if (!pool) return null;
    const res = resolveRegion(world, target, opts);
    return identityFromPool(world, res, pool, opts || {}, target);
  } catch { return null; }
}

/** Династия только по региону (строка) или null, если региона нет. */
export function pickRegionalDynasty(world, target, opts = {}) {
  try {
    const pool = regionalLeaderPool(world, target, opts);
    if (!pool) return null;
    if (typeof opts.dynasty === 'string' && opts.dynasty.trim()) return opts.dynasty;
    if (opts.dynasty === false) return null;
    const rng = makeRng(world, opts);
    return pickUnique(rng, pool.dynasties, takenDynasties(world, opts, target));
  } catch { return null; }
}

/**
 * Имя/династия правителя: регион > глобальная настройка языка (запасной вариант).
 * Всегда возвращает объект (если только не передан opts.regionalOnly — тогда null без региона).
 * opts: { dynasty?, switchedFrom?, avoid?, avoidDynasties?, gender?, rng?, registry?, year?, regionalOnly? }
 */
export function pickLeaderIdentity(world, target = null, opts = {}) {
  const o = opts || {};
  try {
    const reg = pickRegionalLeaderName(world, target, o);
    if (reg) return reg;
  } catch { /* fallback ниже */ }
  if (o.regionalOnly) return null;
  return globalIdentity(world, o, target);
}

/**
 * Имя/династия наследника (контракт Р1: heir = { name, trait, age, dynastyName, designatedTurn }).
 * Династия по умолчанию — nation.heir.dynastyName || nation.dynasty.name (если задана, возвращается как есть);
 * если её нет — подбирается из пула региона. Имя всегда из пула культуры региона.
 * null — если региона нет (вызывающий использует прежний путь).
 */
export function pickHeirIdentity(world, nation, opts = {}) {
  try {
    const o = opts || {};
    const target = nation;
    const pool = regionalLeaderPool(world, target, o);
    if (!pool) return null;
    const res = resolveRegion(world, target, o);
    let inherited = null;
    if (isObj(nation)) {
      inherited = (nation.heir && nation.heir.dynastyName) || (nation.dynasty && nation.dynasty.name) || null;
    }
    const o2 = { ...o };
    if (o2.dynasty === undefined) o2.dynasty = inherited || null; // null → подберём из пула региона
    const id = identityFromPool(world, res, pool, o2, target);
    return id;
  } catch { return null; }
}

export const _internal = { worldRegistry, resolveNation, nationCentroid, globalIdentity };
