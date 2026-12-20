// Unit-тесты реестра географических регионов (задача 5). Без браузера и Chrome: файлы читаются с диска,
// загрузчик проверяется через подменённый fetch.
// Запуск: node tools/test_regions.mjs (входит в npm test)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateRegistry, loadRegionRegistry, clearRegionsCache, loadCultures, listCultures, loadRegionsIndex,
  regionAtCell, regionAtGrid, regionAtWorld, regionById, regionIndexById, regionCellIndex,
  regionMaskChar, regionMaskCharIndex, maskArray, REGIONS_BASE, MAX_REGIONS, MASK_WATER, REGION_ID_RE, ANCHOR_KINDS,
} from '../src/core/regions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REG_DIR = path.join(ROOT, 'maps', 'regions');
const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; failures.push(msg); console.error('  FAIL:', msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`); }
const clone = (o) => JSON.parse(JSON.stringify(o));

const MAP_ID = 'europe';
const culturesData = readJSON(path.join(REG_DIR, 'cultures.json'));
const cultures = culturesData.cultures;
const map = readJSON(path.join(ROOT, 'maps', 'processed', MAP_ID + '.json'));
const reg = readJSON(path.join(REG_DIR, MAP_ID + '.json'));
const gw = reg.gridW, gh = reg.gridH, n = gw * gh;
const cw = map.width / gw, ch = map.height / gh;
let waterIdx = -1;
for (let i = 0; i < n; i++) if (map.biomes[i] === '0') { waterIdx = i; break; }

// ============================================================ 1. cultures.json
{
  ok(Array.isArray(cultures) && cultures.length >= 20, 'cultures.json: список культур загружен (≥ 20)');
  const ids = new Set(cultures.map((c) => c.id));
  eq(ids.size, cultures.length, 'cultures: id уникальны');
  ok(cultures.every((c) => REGION_ID_RE.test(c.id) && c.ru && c.macro), 'cultures: у каждой id латиницей, ru и macro непусты');
  for (const need of ['british_isles', 'gallic', 'germanic', 'italic', 'hellenic', 'slavic', 'steppe', 'scandinavian', 'berber', 'levantine']) ok(ids.has(need), `cultures: есть культура «${need}»`);
  // id из cultures.json должны покрывать все культуры прикладного конфига src/config/cultures.js (задачи 9, 12–14)
  try {
    const cfg = await import('../src/config/cultures.js');
    const have = new Set(cultures.map((c) => c.id));
    const missing = (cfg.CULTURES || []).map((c) => c.id).filter((id) => !have.has(id));
    ok(missing.length === 0, 'cultures.json покрывает все id из src/config/cultures.js' + (missing.length ? ' (нет: ' + missing.join(', ') + ')' : ''));
  } catch (e) { console.warn('  (src/config/cultures.js ещё не готов — сверка пропущена)'); }
}

// ============================================================ 2. валидатор образца
{
  const v = validateRegistry(reg, { cultures, map });
  ok(v.ok, 'europe: validateRegistry без ошибок' + (v.ok ? '' : ' — ' + v.errors.slice(0, 3).join('; ')));
  eq(v.errors.length, 0, 'europe: ошибок валидатора 0');
  ok(reg.regions.length >= 15, `europe: регионов ≥ 15 (${reg.regions.length})`);
  ok(reg.regions.length <= MAX_REGIONS, 'europe: регионов ≤ 35');
  eq(reg.mask.length, n, 'europe: mask.length == gridW*gridH');
  eq(reg.gridW, map.gridW, 'europe: gridW совпадает с картой');
  eq(reg.gridH, map.gridH, 'europe: gridH совпадает с картой');
  eq(v.stats.coveragePct, 100, 'europe: покрытие суши 100%');
  ok(v.stats.minArea > 0 && v.stats.maxArea >= v.stats.minArea, 'europe: площади > 0, min ≤ max');
  // Независимая проверка маски по biomes
  let land = 0, landAssigned = 0, waterAssigned = 0, bad = 0;
  for (let i = 0; i < n; i++) {
    const chr = reg.mask[i];
    const isWater = map.biomes[i] === '0';
    const idx = regionMaskCharIndex(chr);
    if (chr !== MASK_WATER && idx === -1) bad++;
    if (isWater) { if (idx !== -1) waterAssigned++; }
    else { land++; if (idx !== -1 && idx < reg.regions.length) landAssigned++; }
  }
  eq(bad, 0, 'europe: в маске нет недопустимых символов');
  eq(waterAssigned, 0, 'europe: вода не назначена регионам');
  eq(landAssigned, land, 'europe: каждая суша-клетка назначена ровно одному региону');
  ok(land > 1000, 'europe: суша не пуста');
  // id/ru/culture/states/rulerNames/anchors
  eq(new Set(reg.regions.map((r) => r.id)).size, reg.regions.length, 'europe: id регионов уникальны');
  eq(new Set(reg.regions.map((r) => r.ru)).size, reg.regions.length, 'europe: ru-имена уникальны');
  ok(reg.regions.every((r) => REGION_ID_RE.test(r.id)), 'europe: id регионов валидны');
  ok(reg.regions.every((r) => r.ru && r.ru.trim()), 'europe: ru-имена непусты');
  const cset = new Set(cultures.map((c) => c.id));
  ok(reg.regions.every((r) => cset.has(r.culture)), 'europe: culture каждого региона есть в cultures.json');
  ok(reg.regions.every((r) => Array.isArray(r.states) && r.states.length > 0 && r.states.every((s) => s.ru && Number.isFinite(s.from) && Number.isFinite(s.to) && s.from <= s.to)), 'europe: states непусты, годы корректны');
  ok(reg.regions.every((r) => Array.isArray(r.rulerNames) && r.rulerNames.length > 0), 'europe: пулы имён правителей непусты');
  ok(reg.regions.every((r) => Array.isArray(r.anchors) && r.anchors.length > 0), 'europe: у каждого региона есть якоря');
  ok(reg.regions.every((r) => r.anchors.every((a) => ANCHOR_KINDS.includes(a.kind) && Number.isFinite(a.x) && Number.isFinite(a.y) && a.x >= 0 && a.x <= map.width && a.y >= 0 && a.y <= map.height)), 'europe: якоря в мировых координатах и допустимых kind');
  ok(reg.regions.every((r) => r.anchors.some((a) => a.kind === 'capital')), 'europe: у каждого региона есть столица (capital)');
  ok(reg.regions.every((r) => r.seedCells.length === r.seeds.length), 'europe: seedCells соответствуют seeds');
}

// ============================================================ 3. хелперы
{
  eq(regionMaskChar(0), '1', 'regionMaskChar(0)');
  eq(regionMaskChar(8), '9', 'regionMaskChar(8)');
  eq(regionMaskChar(9), 'a', 'regionMaskChar(9)');
  eq(regionMaskChar(34), 'z', 'regionMaskChar(34)');
  eq(regionMaskChar(35), '0', 'regionMaskChar(35) — за пределом');
  for (let i = 0; i < MAX_REGIONS; i++) eq(regionMaskCharIndex(regionMaskChar(i)), i, `regionMaskCharIndex ↔ regionMaskChar для ${i}`);
  eq(regionMaskCharIndex('0'), -1, 'regionMaskCharIndex("0") = -1');
  eq(regionMaskCharIndex('?'), -1, 'regionMaskCharIndex("?") = -1');

  const arr = maskArray(reg);
  ok(arr && arr.length === n, 'maskArray: длина gridW*gridH');
  ok(maskArray(reg) === arr, 'maskArray: кэшируется тем же массивом');
  eq(arr[0] >= 0 && arr[0] <= reg.regions.length, true, 'maskArray: значения — индексы+1 в пределах регионов');

  const r0 = reg.regions[0];
  const [sx, sy] = r0.seedCells[0];
  const seedIdx = regionCellIndex(reg, sx, sy);
  eq(seedIdx, sy * gw + sx, 'regionCellIndex: gy*gridW+gx');
  eq(regionAtCell(reg, seedIdx), r0, 'regionAtCell: seed-клетка → свой регион');
  eq(regionAtGrid(reg, sx, sy), r0, 'regionAtGrid: seed-клетка → свой регион');
  eq(regionAtCell(reg, -1), null, 'regionAtCell(-1) → null');
  eq(regionAtCell(reg, n), null, 'regionAtCell(n) → null');
  eq(regionCellIndex(reg, -1, 0), -1, 'regionCellIndex вне сетки → -1');
  eq(regionCellIndex(reg, gw, 0), -1, 'regionCellIndex(gw,0) → -1');
  eq(regionAtGrid(reg, gw, 0), null, 'regionAtGrid вне сетки → null');

  // Вода → null
  ok(waterIdx >= 0, 'в карте есть вода');
  eq(regionAtCell(reg, waterIdx), null, 'regionAtCell: вода → null');

  // regionAtWorld
  const world = { cellW: cw, cellH: ch };
  eq(regionAtWorld(world, reg, (sx + 0.5) * cw, (sy + 0.5) * ch), r0, 'regionAtWorld: центр seed-клетки → свой регион');
  eq(regionAtWorld(world, reg, -5, -5), null, 'regionAtWorld: вне мира → null');
  eq(regionAtWorld(world, reg, (gw + 3) * cw, 10), null, 'regionAtWorld: за правой границей → null');
  // все якоря разрешаются в свой регион через regionAtWorld
  let anchorBad = 0;
  for (const r of reg.regions) for (const a of r.anchors) { if (regionAtWorld(world, reg, a.x, a.y) !== r) anchorBad++; }
  eq(anchorBad, 0, 'regionAtWorld: каждый якорь попадает в свой регион');

  eq(regionById(reg, r0.id), r0, 'regionById: находит регион');
  eq(regionById(reg, 'нет_такого'), null, 'regionById: неизвестный id → null');
  eq(regionIndexById(reg, r0.id), 0, 'regionIndexById: индекс 0');
  eq(regionIndexById(reg, 'нет_такого'), -1, 'regionIndexById: -1 для неизвестного');
  eq(regionAtCell(null, 0), null, 'regionAtCell(null) → null');
  eq(regionAtWorld(null, reg, 10, 10), null, 'regionAtWorld(null) → null');
}

// ============================================================ 4. негативные проверки валидатора
{
  const base = validateRegistry(clone(reg), { cultures, map });
  ok(base.ok, 'негативные тесты: исходная копия валидна');
  const expectErr = (mut, needle, label) => {
    const d = clone(reg);
    mut(d);
    const v = validateRegistry(d, { cultures, map });
    ok(!v.ok && v.errors.some((e) => e.includes(needle)), `валидатор ловит: ${label}` + (v.ok ? ' (ошибок нет)' : ` (ошибки: ${v.errors.slice(0, 2).join(' | ')})`));
  };
  // незанятая суша
  expectErr((d) => {
    let landIdx = -1;
    for (let i = 0; i < n; i++) if (map.biomes[i] !== '0' && d.mask[i] !== '0') { landIdx = i; break; }
    const ri = regionMaskCharIndex(d.mask[landIdx]);
    d.mask = d.mask.slice(0, landIdx) + '0' + d.mask.slice(landIdx + 1);
    d.regions[ri].area -= 1;
  }, 'не назначены', 'суша без региона');
  // вода назначена
  expectErr((d) => { d.mask = d.mask.slice(0, waterIdx) + '1' + d.mask.slice(waterIdx + 1); d.regions[0].area += 1; }, 'водных клеток', 'вода назначена региону');
  // длина маски
  expectErr((d) => { d.mask = d.mask.slice(0, -1); }, 'длина mask', 'неверная длина mask');
  // < 15 регионов
  expectErr((d) => { d.regions = d.regions.slice(0, 14); }, '< 15', '< 15 регионов');
  // дубли id / ru / culture
  expectErr((d) => { d.regions[1].id = d.regions[0].id; }, 'повторяется', 'дубль id');
  expectErr((d) => { d.regions[1].ru = d.regions[0].ru; }, 'повторяется', 'дубль ru');
  expectErr((d) => { d.regions[0].culture = 'марсианская'; }, 'отсутствует в cultures.json', 'неизвестная культура');
  expectErr((d) => { d.regions[0].id = 'Плохой-id'; }, 'латиницей', 'невалидный id');
  expectErr((d) => { d.regions[0].ru = '  '; }, 'ru-имя пусто', 'пустое ru');
  expectErr((d) => { d.regions[0].area = 0; }, 'area должна быть > 0', 'area = 0');
  expectErr((d) => { d.regions[0].area += 5; }, 'фактической площади', 'area не совпадает с маской');
  expectErr((d) => { d.regions[0].anchor = null; d.regions[0].states = []; }, 'states', 'пустые states');
  expectErr((d) => { d.regions[0].states[0].from = 2000; d.regions[0].states[0].to = 1000; }, 'from', 'from > to');
  expectErr((d) => { d.regions[0].rulerNames = []; }, 'rulerNames пуст', 'пустой пул правителей');
  expectErr((d) => { d.regions[0].anchors.push({ ru: 'Чужой якорь', kind: 'city', x: (d.regions[1].seedCells[0][0] + 0.5) * cw, y: (d.regions[1].seedCells[0][1] + 0.5) * ch }); }, 'принадлежит региону', 'якорь в чужом регионе');
  expectErr((d) => { d.regions[0].anchors.push({ ru: 'Без координат', kind: 'city' }); }, 'x,y должны быть числами', 'якорь без координат');
  expectErr((d) => { d.regions[0].anchors.push({ ru: 'Вода', kind: 'city', x: (waterIdx % gw + 0.5) * cw, y: (Math.floor(waterIdx / gw) + 0.5) * ch }); }, 'воду', 'якорь в воде');
  expectErr((d) => { d.regions[0].seedCells[0] = d.regions[1].seedCells[0]; }, 'не принадлежит региону в маске', 'seed вне своего региона');
  expectErr((d) => { d.regions[0].seedCells = []; }, 'seedCells не заполнены', 'пустые seedCells');
  expectErr((d) => { d.regions[0].seeds = []; }, 'seeds', 'пустые seeds');
  expectErr((d) => { d.gridW = gw + 1; }, 'gridW', 'gridW не совпадает с картой');
  expectErr((d) => {
    while (d.regions.length <= MAX_REGIONS) d.regions.push({ id: 'x' + d.regions.length, ru: 'Икс ' + d.regions.length, culture: 'paleo', seeds: [[0, 0]], seedCells: [[0, 0]], area: 1, states: [{ ru: 'Тест', from: 1, to: 2 }], rulerNames: ['А'], anchors: [{ ru: 'А', kind: 'city', x: 1, y: 1 }] });
  }, '> 35', '> 35 регионов');
  // пул культуры вместо rulerNames
  {
    const d = clone(reg);
    d.regions[0].rulerNames = [];
    const c2 = clone(cultures);
    c2.find((c) => c.id === d.regions[0].culture).rulerNames = ['Пул культуры'];
    ok(validateRegistry(d, { cultures: c2, map }).ok, 'rulerNames может браться из пула культуры (cultures.json)');
  }
}

// ============================================================ 5. index.json
{
  const idx = readJSON(path.join(REG_DIR, 'index.json'));
  ok(Array.isArray(idx.maps) && idx.maps.length >= 1, 'index.json: есть список карт');
  const e = idx.maps.find((m) => m.id === MAP_ID);
  ok(!!e, 'index.json: europe присутствует');
  if (e) {
    eq(e.regionCount, reg.regions.length, 'index.json: regionCount == фактическим регионам');
    eq(e.version, reg.version, 'index.json: version совпадает');
    eq(e.titleRu, reg.titleRu, 'index.json: titleRu совпадает');
  }
  const files = fs.readdirSync(REG_DIR).filter((f) => f.endsWith('.json') && f !== 'index.json' && f !== 'cultures.json').map((f) => f.replace(/\.json$/, ''));
  eq(new Set(files).size, files.length, 'maps/regions: нет дублирующихся имён файлов');
  for (const f of files) ok(idx.maps.some((m) => m.id === f), `index.json: перечислена карта ${f}`);
}

// ============================================================ 6. загрузчик (fetch → дисковые файлы)
{
  const urlToFile = (url) => path.join(ROOT, String(url).replace(/^\/+/, ''));
  let fetchCalls = 0;
  const fakeFetch = async (url) => {
    fetchCalls++;
    const p = urlToFile(url);
    if (!fs.existsSync(p)) return { ok: false, status: 404, async json() { throw new Error('404'); } };
    return { ok: true, status: 200, async json() { return readJSON(p); } };
  };
  clearRegionsCache();
  const cultures2 = await loadCultures(false, { fetch: fakeFetch });
  ok(cultures2.list.length === cultures.length && cultures2.byId.has('slavic'), 'loadCultures: читает cultures.json и строит byId');
  ok((await listCultures({ fetch: fakeFetch })).some((c) => c.id === 'gallic' && c.ru), 'listCultures: отдаёт { id, ru, macro }');
  const idx = await loadRegionsIndex(false, { fetch: fakeFetch });
  ok(idx.byId.has(MAP_ID) && idx.maps.length >= 1, 'loadRegionsIndex: читает index.json');
  const callsBefore = fetchCalls;
  const r1 = await loadRegionRegistry(MAP_ID, { fetch: fakeFetch });
  ok(!!r1 && r1.mapId === MAP_ID && r1.regions.length === reg.regions.length && r1.__validated === true, 'loadRegionRegistry: возвращает валидный реестр europe');
  const callsAfterFirst = fetchCalls;
  const r2 = await loadRegionRegistry(MAP_ID, { fetch: fakeFetch });
  eq(r2, r1, 'loadRegionRegistry: повторный вызов отдаёт тот же объект из кэша');
  eq(fetchCalls, callsAfterFirst, 'loadRegionRegistry: кэш не делает повторных fetch');
  ok(callsAfterFirst - callsBefore >= 1, 'loadRegionRegistry: первый вызов сходил в fetch');
  // 404 → null и не кэшируется как ошибка
  clearRegionsCache();
  eq(await loadRegionRegistry('no_such_map', { fetch: fakeFetch, silent: true }), null, 'loadRegionRegistry: 404 → null');
  eq(await loadRegionRegistry('no_such_map', { fetch: fakeFetch, silent: true }), null, 'loadRegionRegistry: 404 повторно → null');
  // битый реестр → null (silent) / throw (strict)
  clearRegionsCache();
  const badFetch = async (url) => {
    if (String(url).endsWith('europe.json')) { const d = clone(reg); d.regions[0].ru = ''; return { ok: true, status: 200, async json() { return d; } }; }
    return fakeFetch(url);
  };
  const warns = [];
  const origWarn = console.warn; console.warn = (...a) => { warns.push(a.join(' ')); };
  try {
    eq(await loadRegionRegistry(MAP_ID, { fetch: badFetch, silent: true }), null, 'loadRegionRegistry: невалидный реестр → null');
    let threw = false;
    try { await loadRegionRegistry(MAP_ID, { fetch: badFetch, strict: true }); } catch { threw = true; }
    ok(threw, 'loadRegionRegistry: strict → бросает ошибку на невалидном реестре');
  } finally { console.warn = origWarn; }
  // карта без реестра (несуществующий id) — 404 → null
  clearRegionsCache();
  eq(await loadRegionRegistry('no_such_map_xyz', { fetch: fakeFetch, silent: true }), null, 'loadRegionRegistry: карта без реестра → null');
  clearRegionsCache();
  // реальный загрузчик по умолчанию использует globalThis.fetch
  const origFetch = globalThis.fetch;
  globalThis.fetch = fakeFetch;
  try {
    const r3 = await loadRegionRegistry(MAP_ID);
    ok(!!r3 && r3.mapId === MAP_ID, 'loadRegionRegistry: без opts.fetch использует globalThis.fetch');
  } finally { globalThis.fetch = origFetch; clearRegionsCache(); }
}

// ============================================================ summary
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  console.error('Failures:\n' + failures.slice(0, 40).map((f) => ' - ' + f).join('\n'));
  process.exit(1);
}
