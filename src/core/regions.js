// Реестр географических регионов карт (задача 5): загрузка по карте, кэш, валидация и хелперы
// определения региона по клетке/мировым координатам. Без UI: только данные и чистые функции.
//
// Файлы:
//   maps/regions/cultures.json  — допустимые культуры: { cultures: [{ id, ru, macro, rulerNames? }] }
//   maps/regions/index.json     — список карт с реестром: { version, maps: [{ id, titleRu, regionCount, version }] }
//   maps/regions/<mapId>.json   — реестр карты (см. validateRegistry).
//
// Схема реестра карты:
//   mapId, version, titleRu?, gridW, gridH, width, height, projection, bbox,
//   mask: строка длины gridW*gridH ('0' — вода/не назначено, далее base36-цифра = индекс региона + 1:
//         '1'..'9' → 0..8, 'a'..'z' → 9..34; максимум 35 регионов на карту),
//   regions: [{ id, ru, culture, seeds: [[lon,lat]| [fx,fy]], seedCells: [[gx,gy]], area,
//               states: [{ ru, from, to, note? }], rulerNames: [...],
//               anchors: [{ ru, kind: 'capital'|'city'|'landmark', x, y, lon?, lat? }],
//               exclude?: [[lon,lat]], excludeRadius?: число }].
//
// seeds задаются автором в градусах [lon,lat] (для карт с projection !== 'local' и bbox) либо
// нормированными долями [fx,fy] 0..1 (для projection === 'local', например pangea).
// seedCells (логические клетки) и anchors.x/y (мировые координаты) проставляет tools/regions_build.mjs.

export const REGIONS_BASE = 'maps/regions/';
export const MAX_REGIONS = 35;
export const MASK_WATER = '0';
export const ANCHOR_KINDS = ['capital', 'city', 'landmark'];
export const REGION_ID_RE = /^[a-z0-9_]+$/;

const registryCache = new Map(); // mapId → Promise<object|null>
let culturesPromise = null;
let indexPromise = null;
const maskCache = new WeakMap(); // реестр → Uint8Array индексов (0 = вода, k = индекс региона k-1)

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;

function doFetch(opts, url, init) {
  const f = opts && typeof opts.fetch === 'function' ? opts.fetch : globalThis.fetch;
  if (typeof f !== 'function') throw new Error('fetch недоступен');
  return f(url, init);
}

// ------------------------------------------------------------------ маска
/** Символ маски для индекса региона (0..34): '1'..'9','a'..'z'. */
export function regionMaskChar(index) {
  const v = index + 1;
  return v >= 1 && v <= MAX_REGIONS ? v.toString(36) : MASK_WATER;
}

/** Индекс региона (0..34) по символу маски; -1 для воды. */
export function regionMaskCharIndex(ch) {
  if (!ch || ch === MASK_WATER) return -1;
  const v = parseInt(ch, 36);
  return Number.isFinite(v) && v >= 1 && v <= MAX_REGIONS ? v - 1 : -1;
}

/** Декодированная маска реестра: Uint8Array(gridW*gridH), 0 — вода, k — индекс региона k-1. Кэшируется. */
export function maskArray(reg) {
  if (!reg || typeof reg.mask !== 'string') return null;
  let arr = maskCache.get(reg);
  if (arr && arr.length === reg.mask.length) return arr;
  arr = new Uint8Array(reg.mask.length);
  for (let i = 0; i < reg.mask.length; i++) {
    const c = reg.mask.charCodeAt(i);
    if (c === 48) continue; // '0'
    const v = parseInt(reg.mask[i], 36);
    if (Number.isFinite(v) && v >= 1 && v <= MAX_REGIONS) arr[i] = v;
  }
  maskCache.set(reg, arr);
  return arr;
}

// ------------------------------------------------------------------ культуры и индекс
/** Загрузка списка допустимых культур (кэш). Возвращает { list, byId }. */
export async function loadCultures(force = false, opts = {}) {
  if (culturesPromise && !force) return culturesPromise;
  const p = (async () => {
    const res = await doFetch(opts, REGIONS_BASE + 'cultures.json', { cache: 'no-cache' });
    if (!res || !res.ok) throw new Error('cultures.json: HTTP ' + (res ? res.status : 'нет ответа'));
    const data = await res.json();
    const list = Array.isArray(data) ? data : (Array.isArray(data && data.cultures) ? data.cultures : []);
    const byId = new Map(list.filter((c) => c && isStr(c.id)).map((c) => [c.id, c]));
    return { list, byId };
  })();
  culturesPromise = p.catch((err) => { culturesPromise = null; throw err; });
  return culturesPromise;
}

/** Загрузка индекса реестров (кэш). Возвращает { version, maps, byId }. */
export async function loadRegionsIndex(force = false, opts = {}) {
  if (indexPromise && !force) return indexPromise;
  const p = (async () => {
    const res = await doFetch(opts, REGIONS_BASE + 'index.json', { cache: 'no-cache' });
    if (!res || !res.ok) throw new Error('regions/index.json: HTTP ' + (res ? res.status : 'нет ответа'));
    const data = await res.json();
    const maps = Array.isArray(data && data.maps) ? data.maps : [];
    const byId = new Map(maps.filter((m) => m && isStr(m.id)).map((m) => [m.id, m]));
    return { version: data && data.version, maps, byId };
  })();
  indexPromise = p.catch((err) => { indexPromise = null; throw err; });
  return indexPromise;
}

/** Список допустимых культур в виде [{ id, ru, macro }] (id/ru для UI и валидатора). */
export async function listCultures(opts = {}) {
  const { list } = await loadCultures(false, opts);
  return list.map((c) => ({ id: c.id, ru: c.ru || c.id, macro: c.macro || '' }));
}

// ------------------------------------------------------------------ валидация
function cultureHasPool(culturesById, cultureId) {
  if (!culturesById) return false;
  const c = culturesById.get(cultureId);
  return !!(c && Array.isArray(c.rulerNames) && c.rulerNames.length > 0);
}

/**
 * Чистая валидация реестра карты.
 * @param {object} data — объект реестра (см. схему выше)
 * @param {{ cultures?: Array|Map, map?: object }} [opts] — cultures: список/Map культур (id→запись);
 *        map: данные карты maps/processed/<id>.json (biomes/gridW/gridH/width/height) для проверки покрытия суши.
 * @returns {{ ok: boolean, errors: string[], warnings: string[], stats: object }}
 */
export function validateRegistry(data, opts = {}) {
  const errors = [];
  const warnings = [];
  const err = (m) => { errors.push(m); };
  const stats = { regions: 0, landCells: 0, coveredCells: 0, coveragePct: 0, minArea: 0, maxArea: 0 };
  if (!data || typeof data !== 'object') {
    return { ok: false, errors: ['реестр не объект'], warnings, stats };
  }
  let culturesById = null;
  if (opts.cultures) {
    culturesById = opts.cultures instanceof Map ? opts.cultures : new Map(opts.cultures.filter((c) => c && isStr(c.id)).map((c) => [c.id, c]));
  }
  const gw = data.gridW | 0, gh = data.gridH | 0;
  if (!isStr(data.mapId)) err('mapId пуст');
  if (!(gw > 0 && gh > 0)) err('gridW/gridH должны быть положительными целыми');
  if (!(data.version >= 1)) err('version должен быть ≥ 1');
  const map = opts.map || null;
  if (map) {
    if ((map.gridW | 0) !== gw || (map.gridH | 0) !== gh) err(`gridW×gridH реестра (${gw}×${gh}) ≠ карты (${map.gridW}×${map.gridH})`);
    if (data.mapId && map.id && data.mapId !== map.id) err(`mapId реестра (${data.mapId}) ≠ id карты (${map.id})`);
  }
  const regions = Array.isArray(data.regions) ? data.regions : [];
  stats.regions = regions.length;
  if (!Array.isArray(data.regions)) err('regions должен быть массивом');
  if (regions.length < 15) err(`регионов ${regions.length} < 15 (нужно ≥ 15)`);
  if (regions.length > MAX_REGIONS) err(`регионов ${regions.length} > ${MAX_REGIONS} (маска хранит индексы 0..${MAX_REGIONS - 1})`);

  const n = gw > 0 && gh > 0 ? gw * gh : 0;
  if (typeof data.mask !== 'string') err('mask должен быть строкой');
  else if (data.mask.length !== n) err(`длина mask ${data.mask.length} ≠ gridW*gridH = ${n}`);

  // --- регионы: id, ru, culture, area, states, rulerNames, anchors, seeds
  const seenId = new Set(), seenRu = new Set();
  const areas = [];
  for (let ri = 0; ri < regions.length; ri++) {
    const r = regions[ri];
    const tag = `regions[${ri}]${r && r.id ? ' (' + r.id + ')' : ''}`;
    if (!r || typeof r !== 'object') { err(`${tag}: не объект`); continue; }
    if (!isStr(r.id) || !REGION_ID_RE.test(r.id)) err(`${tag}: id должен быть латиницей/цифрами/_ (^[a-z0-9_]+$)`);
    else if (seenId.has(r.id)) err(`${tag}: id «${r.id}» повторяется`);
    else seenId.add(r.id);
    if (!isStr(r.ru) || !r.ru.trim()) err(`${tag}: ru-имя пусто`);
    else if (seenRu.has(r.ru.trim())) err(`${tag}: ru-имя «${r.ru}» повторяется`);
    else seenRu.add(r.ru.trim());
    if (!isStr(r.culture)) err(`${tag}: culture пуст`);
    else if (culturesById && !culturesById.has(r.culture)) err(`${tag}: culture «${r.culture}» отсутствует в cultures.json`);
    if (!isNum(r.area) || r.area <= 0) err(`${tag}: area должна быть > 0 (сейчас ${JSON.stringify(r.area)})`);
    else areas.push(r.area);
    // states
    if (!Array.isArray(r.states) || r.states.length === 0) err(`${tag}: states должен быть непустым массивом`);
    else {
      for (let si = 0; si < r.states.length; si++) {
        const st = r.states[si];
        const stag = `${tag}.states[${si}]`;
        if (!st || typeof st !== 'object') { err(`${stag}: не объект`); continue; }
        if (!isStr(st.ru) || !st.ru.trim()) err(`${stag}: ru пуст`);
        if (!isNum(st.from) || !isNum(st.to)) err(`${stag}: from/to должны быть числами (годы)`);
        else if (st.from > st.to) err(`${stag}: from (${st.from}) > to (${st.to})`);
        if (st.note != null && typeof st.note !== 'string') err(`${stag}: note должен быть строкой`);
      }
    }
    // rulerNames
    if (r.rulerNames != null && !Array.isArray(r.rulerNames)) err(`${tag}: rulerNames должен быть массивом строк`);
    else {
      const pool = Array.isArray(r.rulerNames) ? r.rulerNames : [];
      if (pool.some((x) => !isStr(x) || !x.trim())) err(`${tag}: rulerNames содержит пустые/нестроковые имена`);
      if (pool.length === 0 && !cultureHasPool(culturesById, r.culture)) err(`${tag}: rulerNames пуст (нужен пул имён правителей или пул культуры в cultures.json)`);
    }
    // seeds / seedCells
    if (!Array.isArray(r.seeds) || r.seeds.length === 0) err(`${tag}: seeds должен быть непустым массивом`);
    else if (r.seeds.some((s) => !Array.isArray(s) || s.length < 2 || !isNum(s[0]) || !isNum(s[1]))) err(`${tag}: seeds должны быть парами чисел [lon,lat] / [fx,fy]`);
    if (!Array.isArray(r.seedCells) || !r.seedCells.length) err(`${tag}: seedCells не заполнены (запусти tools/regions_build.mjs)`);
    else {
      if (Array.isArray(r.seeds) && r.seedCells.length !== r.seeds.length) err(`${tag}: seedCells.length (${r.seedCells.length}) ≠ seeds.length (${r.seeds.length})`);
      for (let k = 0; k < r.seedCells.length; k++) {
        const sc = r.seedCells[k];
        if (!Array.isArray(sc) || sc.length < 2 || !Number.isInteger(sc[0]) || !Number.isInteger(sc[1])) { err(`${tag}.seedCells[${k}]: не [gx,gy]`); continue; }
        const idx = sc[1] * gw + sc[0];
        if (sc[0] < 0 || sc[1] < 0 || sc[0] >= gw || sc[1] >= gh) err(`${tag}.seedCells[${k}]: [${sc[0]},${sc[1]}] вне сетки`);
        else if (typeof data.mask === 'string' && data.mask.length === n && regionMaskCharIndex(data.mask[idx]) !== ri) err(`${tag}.seedCells[${k}]: клетка [${sc[0]},${sc[1]}] не принадлежит региону в маске`);
        if (map && typeof map.biomes === 'string' && map.biomes.length === n && map.biomes[idx] === '0') err(`${tag}.seedCells[${k}]: клетка [${sc[0]},${sc[1]}] — вода`);
      }
    }
    // anchors
    if (!Array.isArray(r.anchors) || r.anchors.length === 0) err(`${tag}: anchors должен быть непустым массивом`);
    else {
      for (let ai = 0; ai < r.anchors.length; ai++) {
        const a = r.anchors[ai];
        const atag = `${tag}.anchors[${ai}]`;
        if (!a || typeof a !== 'object') { err(`${atag}: не объект`); continue; }
        if (!isStr(a.ru) || !a.ru.trim()) err(`${atag}: ru пуст`);
        if (!ANCHOR_KINDS.includes(a.kind)) err(`${atag}: kind «${a.kind}» не из ${ANCHOR_KINDS.join('|')}`);
        if (!isNum(a.x) || !isNum(a.y)) { err(`${atag}: x,y должны быть числами (мировые координаты)`); continue; }
        const W = data.width || (map && map.width), H = data.height || (map && map.height);
        if (W && H && (a.x < 0 || a.y < 0 || a.x > W || a.y > H)) { err(`${atag}: x,y (${a.x},${a.y}) вне мира ${W}×${H}`); continue; }
        if (W && H && gw > 0 && gh > 0 && typeof data.mask === 'string' && data.mask.length === n) {
          const gx = Math.min(gw - 1, Math.max(0, Math.floor(a.x / (W / gw))));
          const gy = Math.min(gh - 1, Math.max(0, Math.floor(a.y / (H / gh))));
          const got = regionMaskCharIndex(data.mask[gy * gw + gx]);
          if (got === -1) err(`${atag}: якорь «${a.ru}» попал в воду/неназначенную клетку [${gx},${gy}]`);
          else if (got !== ri) err(`${atag}: якорь «${a.ru}» в клетке [${gx},${gy}] принадлежит региону «${(regions[got] && regions[got].id) || got}», а не «${r.id}»`);
        }
      }
    }
  }

  // --- маска: покрытие суши, вода не назначена, площади
  let landCells = 0, coveredCells = 0;
  if (typeof data.mask === 'string' && data.mask.length === n && map && typeof map.biomes === 'string' && map.biomes.length === n && n > 0) {
    const counts = new Array(regions.length).fill(0);
    let waterAssigned = 0, landMissing = 0, badChar = 0;
    for (let i = 0; i < n; i++) {
      const ch = data.mask[i];
      const v = regionMaskCharIndex(ch);
      const isWater = map.biomes[i] === '0';
      if (ch !== MASK_WATER && v === -1) { badChar++; continue; }
      if (isWater) {
        if (v !== -1) waterAssigned++;
        continue;
      }
      landCells++;
      if (v === -1) landMissing++;
      else { coveredCells++; if (v < counts.length) counts[v]++; }
    }
    if (badChar) err(`mask: ${badChar} недопустимых символов (разрешены '0' и base36-цифры индексов регионов +1)`);
    if (waterAssigned) err(`mask: ${waterAssigned} водных клеток назначены региону (вода должна быть '0')`);
    if (landMissing) err(`mask: ${landMissing} клеток суши не назначены ни одному региону`);
    for (let ri = 0; ri < regions.length; ri++) {
      const r = regions[ri];
      if (!r) continue;
      const real = counts[ri] || 0;
      if (real === 0) err(`regions[${ri}] (${r.id}): регион не занимает ни одной клетки в маске`);
      if (isNum(r.area) && real > 0 && r.area !== real) err(`regions[${ri}] (${r.id}): area=${r.area} ≠ фактической площади в маске ${real} (пересобери mask: regions_build.mjs)`);
    }
    stats.landCells = landCells;
    stats.coveredCells = coveredCells;
    stats.coveragePct = landCells ? +((coveredCells / landCells) * 100).toFixed(2) : 0;
    stats.minArea = counts.length ? Math.min(...counts) : 0;
    stats.maxArea = counts.length ? Math.max(...counts) : 0;
  } else if (typeof data.mask === 'string' && data.mask.length === n) {
    warnings.push('карта не передана — проверка покрытия суши/воды и площадей по biomes пропущена');
    if (areas.length) { stats.minArea = Math.min(...areas); stats.maxArea = Math.max(...areas); }
  }

  return { ok: errors.length === 0, errors, warnings, stats };
}

// ------------------------------------------------------------------ загрузчик по карте
/**
 * Загрузка реестра регионов для карты (fetch maps/regions/<mapId>.json) с кэшем и валидацией.
 * 404 → null (у карты пока нет реестра). Ошибки валидации → console.warn и null (или throw при opts.strict).
 * @param {string} mapId
 * @param {{ force?: boolean, strict?: boolean, silent?: boolean, fetch?: Function, cultures?: Array|Map }} [opts]
 * @returns {Promise<object|null>}
 */
export async function loadRegionRegistry(mapId, opts = {}) {
  if (!isStr(mapId) || !/^[a-zA-Z0-9_]+$/.test(mapId)) return null;
  if (!opts.force && registryCache.has(mapId)) return registryCache.get(mapId);
  const p = (async () => {
    let res;
    try {
      res = await doFetch(opts, REGIONS_BASE + mapId + '.json', { cache: 'no-cache' });
    } catch (error) {
      if (!opts.silent) console.warn(`[regions] не удалось загрузить реестр «${mapId}»:`, error && error.message ? error.message : error);
      return { __failed: true, error };
    }
    if (res && res.status === 404) return null;
    if (!res || !res.ok) throw new Error(`regions/${mapId}.json: HTTP ${res ? res.status : 'нет ответа'}`);
    const data = await res.json();
    let cultures = opts.cultures || null;
    if (!cultures) {
      try { cultures = (await loadCultures(false, opts)).list; } catch { cultures = null; }
    }
    const v = validateRegistry(data, { cultures });
    if (!v.ok) {
      const msg = `[regions] реестр «${mapId}» не прошёл валидацию (${v.errors.length}): ${v.errors.slice(0, 5).join('; ')}`;
      if (opts.strict) throw new Error(msg);
      if (!opts.silent) console.warn(msg);
      return null;
    }
    try { Object.defineProperty(data, '__validated', { value: true, enumerable: false }); } catch { /* ignore */ }
    return data;
  })();
  const cached = p.then((r) => {
    if (r && r.__failed) { registryCache.delete(mapId); return null; }
    if (r === null) registryCache.delete(mapId); // 404/ошибку не кэшируем: карта может появиться позже
    return r;
  });
  registryCache.set(mapId, cached);
  return cached;
}

/** Сброс кэша загрузчика (для тестов/горячей перезагрузки). */
export function clearRegionsCache() {
  registryCache.clear();
  maskCacheClear();
  culturesPromise = null;
  indexPromise = null;
}
function maskCacheClear() { /* WeakMap очистить нельзя — просто перестаём использовать старые ссылки */ }

// ------------------------------------------------------------------ хелперы
/** Индекс клетки в сетке реестра или -1, если вне сетки. */
export function regionCellIndex(reg, gx, gy) {
  if (!reg) return -1;
  const gw = reg.gridW | 0, gh = reg.gridH | 0;
  if (!(gw > 0 && gh > 0) || !Number.isInteger(gx) || !Number.isInteger(gy)) return -1;
  if (gx < 0 || gy < 0 || gx >= gw || gy >= gh) return -1;
  return gy * gw + gx;
}

/** Регион по индексу клетки (idx = gy*gridW+gx); null для воды/вне сетки. */
export function regionAtCell(reg, idx) {
  if (!reg || !Array.isArray(reg.regions) || !Number.isInteger(idx) || idx < 0 || idx >= reg.mask.length) return null;
  const arr = maskArray(reg);
  const v = arr ? arr[idx] : 0;
  return v ? (reg.regions[v - 1] || null) : null;
}

/** Регион по логическим координатам клетки (gx,gy). */
export function regionAtGrid(reg, gx, gy) {
  const idx = regionCellIndex(reg, gx, gy);
  return idx < 0 ? null : regionAtCell(reg, idx);
}

/** Регион по мировым координатам (wx,wy). world — объект с cellW/cellH (или width/gridW, height/gridH). */
export function regionAtWorld(world, reg, wx, wy) {
  if (!world || !reg || !isNum(wx) || !isNum(wy)) return null;
  const gw = reg.gridW | 0, gh = reg.gridH | 0;
  const cw = world.cellW || (reg.width || world.width) / gw;
  const ch = world.cellH || (reg.height || world.height) / gh;
  if (!(cw > 0 && ch > 0)) return null;
  const gx = Math.floor(wx / cw), gy = Math.floor(wy / ch);
  return regionAtGrid(reg, gx, gy);
}

/** Регион по id (или null). */
export function regionById(reg, id) {
  if (!reg || !Array.isArray(reg.regions) || !isStr(id)) return null;
  return reg.regions.find((r) => r && r.id === id) || null;
}

/** Индекс региона в массиве regions по id (-1, если нет). */
export function regionIndexById(reg, id) {
  if (!reg || !Array.isArray(reg.regions) || !isStr(id)) return -1;
  return reg.regions.findIndex((r) => r && r.id === id);
}
