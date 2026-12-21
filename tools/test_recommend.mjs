// Unit-тесты движка рекомендаций (задачи 10–11): свободные области, топ-3 регионов,
// причины, подсветка, названия. Без браузера.
// Запуск: node tools/test_recommend.mjs (входит в npm test)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findFreeAreas, recommendRegions, suggestRegionNames, describeCandidate, RECOMMEND } from '../src/core/recommend.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; failures.push(msg); console.error('  FAIL:', msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`); }

// ---------------------------------------------------------------- синтетический мир 20×10
// Суша: x 0..11, y 0..9 (биом 1 «Равнины»), вода: x 12..19 кроме острова x 15..16, y=5 (биом 2 «Леса»).
// Владелец: нация 1 занимает x 10..11, все y (20 клеток).
// Регион A: x 0..5 (60 клеток), регион B: x 6..11 (60 клеток), остров — вне регионов (маска '0').
const GW = 20, GH = 10, N = GW * GH;
function makeWorld() {
  const biomes = new Uint8Array(N), owner = new Uint16Array(N);
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const i = y * GW + x;
      if (x <= 11) biomes[i] = 1;
      if ((x === 15 || x === 16) && y === 5) biomes[i] = 2;
      if (x >= 10 && x <= 11) owner[i] = 1;
    }
  }
  return {
    gridW: GW, gridH: GH, cellW: 10, cellH: 10, biomes, owner,
    nations: { 1: { id: 1, name: 'Тестландия' } }, deadNations: [{ name: 'Лоскут' }],
  };
}
function makeRegistry() {
  let mask = '';
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      if (x <= 5) mask += '1';
      else if (x <= 11) mask += '2';
      else mask += '0';
    }
  }
  return {
    mapId: 'test', version: 1, gridW: GW, gridH: GH, width: GW * 10, height: GH * 10, mask,
    regions: [
      { id: 'alpha', ru: 'Альфа', culture: 'gallic', area: 60, states: [{ ru: 'Столица-1', from: 1, to: 2 }, { ru: 'Вторая', from: 3, to: 4 }] },
      { id: 'beta', ru: 'Бета', culture: 'italic', area: 60, states: [{ ru: 'Третья', from: 1, to: 2 }] },
    ],
  };
}

// ---------------------------------------------------------------- свободные области
{
  const w = makeWorld();
  const areas = findFreeAreas(w, { minCells: 1 });
  eq(areas.length, 2, 'findFreeAreas: две области (материк и остров)');
  eq(areas[0].size, 100, 'findFreeAreas: материк 100 клеток (x0..9)');
  eq(areas[1].size, 2, 'findFreeAreas: остров 2 клетки');
  const main = areas[0];
  ok(main.cells instanceof Uint32Array, 'findFreeAreas: cells — Uint32Array');
  ok([...main.cells].every((i) => w.biomes[i] > 0 && w.owner[i] === 0), 'findFreeAreas: только свободная суша');
  eq(main.borderNations.length, 1, 'findFreeAreas: один сосед');
  eq(main.borderNations[0].id, 1, 'findFreeAreas: сосед — нация 1');
  eq(main.borderNations[0].name, 'Тестландия', 'findFreeAreas: имя соседа');
  eq(main.neighborsCount, 1, 'findFreeAreas: neighborsCount = 1');
  eq(main.weakNeighbors, 1, 'findFreeAreas: нация из 20 клеток — слабый сосед');
  ok(main.coastShare > 0 && main.coastShare < 1, 'findFreeAreas: coastShare между 0 и 1');
  eq(main.biomes[0].id, 1, 'findFreeAreas: главный биом — равнины');
  eq(main.biomes[0].name, 'Равнины', 'findFreeAreas: имя биома');
  ok(main.centroid.x > 0 && main.centroid.y > 0, 'findFreeAreas: центроид в мировых координатах');
  // minCells по умолчанию отсекает остров (2 < 10)
  eq(findFreeAreas(w).length, 1, 'findFreeAreas: minCells=10 отсекает остров');
  // раздробленность: одна нация — низкая
  ok(main.fragmentation >= 0 && main.fragmentation <= 1, 'findFreeAreas: fragmentation 0..1');
  // вода и захваченное не считаются свободными
  eq(findFreeAreas(w, { minCells: 1 }).reduce((s, a) => s + a.size, 0), 102, 'findFreeAreas: всего 102 свободных клетки');
}

// ---------------------------------------------------------------- рекомендации регионов
{
  const w = makeWorld(), reg = makeRegistry();
  const r = recommendRegions(w, reg, { topN: 3, minCells: 1 });
  ok(r.ok, 'recommendRegions: ok');
  eq(r.candidates.length, 2, 'recommendRegions: два региона-кандидата (остров вне регионов)');
  eq(r.candidates[0].regionId, 'alpha', 'recommendRegions: топ-1 — полностью свободная Альфа');
  eq(r.candidates[0].chunkCells, 60, 'recommendRegions: связная область Альфы 60 клеток');
  eq(r.candidates[0].freeCells, 60, 'recommendRegions: свободно в Альфе 60');
  eq(r.candidates[0].regionNations, 0, 'recommendRegions: в Альфе наций нет');
  ok(r.candidates[0].score > r.candidates[1].score, 'recommendRegions: Альфа оценена выше Беты');
  const beta = r.candidates[1];
  eq(beta.regionId, 'beta', 'recommendRegions: топ-2 — Бета');
  eq(beta.freeCells, 40, 'recommendRegions: в Бете свободно 40');
  eq(beta.chunkCells, 40, 'recommendRegions: связная область Беты 40');
  eq(beta.regionNations, 1, 'recommendRegions: в Бете уже 1 нация');
  ok(beta.occupied > 0.3 && beta.occupied < 0.35, 'recommendRegions: занятость Беты ≈ 20/60');
  ok(beta.score < r.candidates[0].score && beta.score > 0, 'recommendRegions: счёт Беты в (0, счёт Альфы)');
  ok(beta.neighborsCount === 1 && beta.neighbors[0].name === 'Тестландия', 'recommendRegions: сосед Беты — Тестландия');
  ok(beta.reasons.some((s) => s.includes('свободная область 40')), 'recommendRegions: причина про размер области');
  ok(beta.reasons.some((s) => s.includes('уже 1 нация')), 'recommendRegions: причина про занятость региона');
  ok(r.candidates[0].reasons.some((s) => s.includes('соседей нет')), 'recommendRegions: причина «соседей нет»');
  // подсветка: клетки Альфы — все свободные и все принадлежат Альфе
  const hc = r.candidates[0].highlightCells;
  eq(hc.length, 60, 'highlight: 60 клеток');
  ok([...hc].every((i) => (i % GW) <= 5 && w.owner[i] === 0), 'highlight: только клетки Альфы');
  ok(Number.isFinite(r.candidates[0].center.x) && Number.isFinite(r.candidates[0].center.y), 'highlight: точка перелёта камеры');
  eq(r.totalFreeCells, 102, 'recommendRegions: всего свободных клеток 102');
  eq(r.areasCount, 2, 'recommendRegions: областей 2');
  ok(typeof describeCandidate(r.candidates[0]) === 'string' && describeCandidate(r.candidates[0]).includes('Альфа'), 'describeCandidate');
  // topN=1
  eq(recommendRegions(w, reg, { topN: 1, minCells: 1 }).candidates.length, 1, 'recommendRegions: topN=1 → один кандидат');
  eq(RECOMMEND.topN, 3, 'RECOMMEND: topN по умолчанию 3');
  // детерминизм
  const r2 = recommendRegions(w, reg, { topN: 3, minCells: 1 });
  eq(JSON.stringify(r2.candidates.map((c) => [c.regionId, c.score])), JSON.stringify(r.candidates.map((c) => [c.regionId, c.score])), 'recommendRegions: детерминирован');
  // полностью захваченный мир → нет свободной суши
  const wFull = makeWorld(); wFull.owner.fill(9, 0, 0);
  for (let i = 0; i < N; i++) if (wFull.biomes[i]) wFull.owner[i] = 2;
  const rFull = recommendRegions(wFull, reg, { minCells: 1 });
  ok(!rFull.ok && rFull.reason === 'no-free-land', 'recommendRegions: вся суша занята → no-free-land');
  eq(rFull.candidates.length, 0, 'recommendRegions: нет кандидатов при занятой суше');
  // нет реестра / несовпадение сетки
  const rNo = recommendRegions(w, null);
  ok(!rNo.ok && rNo.reason === 'no-registry' && rNo.candidates.length === 0, 'recommendRegions: без реестра → no-registry');
  const rMis = recommendRegions(w, { ...reg, gridW: 5 });
  ok(!rMis.ok && rMis.reason === 'grid-mismatch', 'recommendRegions: другая сетка → grid-mismatch');
  // нет пересечения с регионами (все клетки острова вне маски): мир только с островом
  const wIsl = makeWorld();
  for (let i = 0; i < N; i++) if (!((i % GW === 15 || i % GW === 16) && ((i / GW) | 0) === 5)) wIsl.biomes[i] = 0;
  wIsl.owner.fill(0);
  const rIsl = recommendRegions(wIsl, reg, { minCells: 1 });
  ok(!rIsl.ok && rIsl.reason === 'no-region-overlap', 'recommendRegions: свободная суша вне регионов → no-region-overlap');
}

// ---------------------------------------------------------------- названия
{
  const w = makeWorld(), reg = makeRegistry();
  const names = suggestRegionNames(reg, 'alpha', { world: w });
  ok(names.length >= 5 && names.length <= 8, `names: 5..8 (got ${names.length})`);
  eq(new Set(names.map((s) => s.toLowerCase())).size, names.length, 'names: без дублей');
  eq(names[0], 'Альфа', 'names: первым идёт имя региона');
  ok(names.includes('Столица-1') && names.includes('Вторая'), 'names: государства региона в списке');
  ok(!names.includes('Тестландия') && !names.includes('Лоскут'), 'names: занятые и исчезнувшие имена исключены');
  ok(names.every((s) => typeof s === 'string' && s.length > 0 && s.length <= 34), 'names: непустые и не слишком длинные');
  // принимает и объект региона
  const byObj = suggestRegionNames(reg, reg.regions[1], { world: w });
  eq(byObj[0], 'Бета', 'names: объект региона тоже принимается');
  // без мира — без исключений, всё равно 5..8
  const noWorld = suggestRegionNames(reg, 'alpha');
  ok(noWorld.length >= 5 && noWorld.length <= 8, 'names: без мира 5..8');
  // exclude вручную
  const ex = suggestRegionNames(reg, 'alpha', { exclude: ['Альфа', 'Столица-1', 'Вторая'] });
  ok(!ex.includes('Альфа') && !ex.includes('Столица-1') && !ex.includes('Вторая'), 'names: exclude работает');
  ok(ex.length >= 5, 'names: пул культуры добирает до 5');
  // seed меняет порядок/набор (при достаточном пуле)
  const s1 = suggestRegionNames(reg, 'alpha', { seed: 1 }), s2 = suggestRegionNames(reg, 'alpha', { seed: 5 });
  ok(s1.length >= 5 && s2.length >= 5, 'names: seed не ломает список');
  // лимиты
  eq(suggestRegionNames(reg, 'alpha', { max: 5, world: w }).length, 5, 'names: max=5 ограничивает');
  // неизвестный регион
  eq(suggestRegionNames(reg, 'nope', { world: w }).length, 0, 'names: неизвестный регион → []');
  eq(suggestRegionNames(reg, null, { world: w }).length, 0, 'names: null → []');
  // культура без пула → нейтральный fallback, список всё равно 5..8
  const regPaleo = makeRegistry();
  regPaleo.regions[0].culture = 'unknown_culture';
  regPaleo.regions[0].states = [];
  const paleo = suggestRegionNames(regPaleo, 'alpha', { world: w });
  ok(paleo.length >= 5 && paleo.length <= 8, 'names: fallback нейтрального пула даёт 5..8');
}

// ---------------------------------------------------------------- алиасы в именах регионов/государств
{
  const w = makeWorld();
  const reg = makeRegistry();
  reg.regions[0].ru = 'Альфа (Старая Альфа)';
  reg.regions[0].states = [{ ru: 'Первая (царство)', from: 1, to: 3 }, { ru: 'Вторая (союз)', from: 4, to: 5 }];
  const names = suggestRegionNames(reg, 'alpha', { world: w });
  eq(names[0], 'Альфа (Старая Альфа)', 'алиас: имя региона остаётся целиком');
  ok(names.includes('Первая') && names.includes('Вторая'), 'алиас: у государств скобочное уточнение отбрасывается');
  ok(!names.some((n) => n.includes('царство') || n.includes('союз')), 'алиас: уточнений в скобках в списке нет');
  // слишком длинное имя региона сокращается до первого перечисления / слов в пределах 34 знаков
  reg.regions[0].ru = 'Сен-Мартен, Ангилья, Саба и Синт-Эстатиус';
  const short = suggestRegionNames(reg, 'alpha', { world: w });
  eq(short[0], 'Сен-Мартен', 'длинное перечисление: имя региона сокращено до первого');
  ok(short.every((n) => n.length <= 34), 'длинное перечисление: все имена ≤34');
  reg.regions[0].ru = 'Центральная низменность Доггерленда';
  const words = suggestRegionNames(reg, 'alpha', { world: w });
  eq(words[0], 'Центральная низменность', 'длинная фраза: имя региона сокращено по словам');
  ok(words.every((n) => n.length <= 34), 'длинная фраза: все имена ≤34');
}

// ---------------------------------------------------------------- реальные реестры (европа + земля)
{
  const real = ['europe', 'earth'];
  for (const id of real) {
    const mapPath = path.join(ROOT, 'maps', 'processed', id + '.json');
    const regPath = path.join(ROOT, 'maps', 'regions', id + '.json');
    if (!fs.existsSync(mapPath) || !fs.existsSync(regPath)) continue;
    const m = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
    const reg = JSON.parse(fs.readFileSync(regPath, 'utf8'));
    const n = m.gridW * m.gridH;
    const biomes = new Uint8Array(n);
    for (let i = 0; i < n; i++) biomes[i] = (m.biomes.charCodeAt(i) || 48) - 48;
    const w = { gridW: m.gridW, gridH: m.gridH, cellW: m.width / m.gridW, cellH: m.height / m.gridH, biomes, owner: new Uint16Array(n), nations: {}, deadNations: [] };
    const r = recommendRegions(w, reg);
    ok(r.ok, `${id}: рекомендации есть`);
    eq(r.candidates.length, 3, `${id}: ровно 3 кандидата`);
    ok(r.candidates[0].score >= r.candidates[1].score && r.candidates[1].score >= r.candidates[2].score, `${id}: кандидаты по убыванию счёта`);
    ok(r.candidates.every((c) => c.score >= 0 && c.score <= 100), `${id}: счёт 0..100`);
    ok(r.candidates.every((c) => c.highlightCells.length > 0 && c.reasons.length >= 2), `${id}: подсветка и причины заполнены`);
    const names = suggestRegionNames(reg, r.candidates[0].regionId, { world: w });
    ok(names.length >= 5 && names.length <= 8, `${id}: 5..8 названий для топ-1`);
  }
}

// ============================================================ summary
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  console.error('Failures:\n' + failures.slice(0, 40).map((f) => ' - ' + f).join('\n'));
  process.exit(1);
}
