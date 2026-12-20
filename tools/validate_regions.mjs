// Валидатор реестра географических регионов (задача 5).
// Запуск: node tools/validate_regions.mjs [--map=<id>] [--json]
// Выход: 0 — ошибок нет; 1 — есть ошибки (печатает их списком).
//
// Проверяет:
//  • cultures.json: массив культур, уникальные id латиницей, непустые ru/macro;
//  • index.json: согласован с файлами maps/regions/*.json (каждая карта с реестром в индексе,
//    каждый пункт индекса имеет файл, regionCount/version/titleRu совпадают);
//  • каждую карту из index.json: gridW×gridH == processed-карте, mask.length == gridW*gridH,
//    каждая суша-клетка назначена ровно одному региону, вода не назначена, регионов ≥ 15,
//    id уникальны и валидны, ru-имена уникальны и непусты, culture из cultures.json, area > 0
//    и совпадает с маской, seeds/seedCells внутри региона, anchors в клетках своего региона,
//    states непуст (годы from ≤ to), rulerNames непуст (или пул культуры).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRegistry, REGION_ID_RE } from '../src/core/regions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REG_DIR = path.join(ROOT, 'maps', 'regions');
const PROC_DIR = path.join(ROOT, 'maps', 'processed');
const args = process.argv.slice(2);
const MAP_ARG = (() => {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--map' && args[i + 1]) return args[i + 1];
    if (args[i].startsWith('--map=')) return args[i].slice(6);
  }
  return null;
})();
const JSON_OUT = args.includes('--json');
const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

const problems = []; // { map, errors: [] }
let totalErrors = 0;
let totalWarnings = 0;

function addErrors(mapId, list) { if (list && list.length) { problems.push({ map: mapId, errors: list }); totalErrors += list.length; } }

// ---------------------------------------------------------------- cultures.json
const culturesPath = path.join(REG_DIR, 'cultures.json');
let cultures = [];
if (!fs.existsSync(culturesPath)) {
  addErrors('cultures.json', ['файл maps/regions/cultures.json не найден']);
} else {
  const cErr = [];
  try {
    const cdata = readJSON(culturesPath);
    cultures = Array.isArray(cdata) ? cdata : (Array.isArray(cdata.cultures) ? cdata.cultures : null);
    if (!Array.isArray(cultures)) cErr.push('нет массива cultures');
    else if (cultures.length === 0) cErr.push('список культур пуст');
    else {
      const seen = new Set();
      for (let i = 0; i < cultures.length; i++) {
        const c = cultures[i];
        if (!c || typeof c !== 'object') { cErr.push(`cultures[${i}]: не объект`); continue; }
        if (typeof c.id !== 'string' || !REGION_ID_RE.test(c.id)) cErr.push(`cultures[${i}]: id «${c.id}» не латиницей/цифрами/_`);
        else if (seen.has(c.id)) cErr.push(`cultures[${i}]: id «${c.id}» повторяется`);
        else seen.add(c.id);
        if (typeof c.ru !== 'string' || !c.ru.trim()) cErr.push(`cultures[${i}] (${c.id}): ru пуст`);
        if (typeof c.macro !== 'string' || !c.macro.trim()) cErr.push(`cultures[${i}] (${c.id}): macro пуст`);
      }
    }
  } catch (e) { cErr.push('не читается JSON: ' + e.message); }
  addErrors('cultures.json', cErr);
}

// ---------------------------------------------------------------- index.json
const index = { maps: [] };
const indexErrors = [];
const registryFiles = fs.existsSync(REG_DIR)
  ? fs.readdirSync(REG_DIR).filter((f) => f.endsWith('.json') && f !== 'index.json' && f !== 'cultures.json').map((f) => f.replace(/\.json$/, ''))
  : [];
if (!fs.existsSync(path.join(REG_DIR, 'index.json'))) indexErrors.push('maps/regions/index.json не найден');
else {
  try {
    const idx = readJSON(path.join(REG_DIR, 'index.json'));
    if (!Array.isArray(idx.maps)) indexErrors.push('index.json: нет массива maps');
    else {
      index.maps = idx.maps;
      const seen = new Set();
      for (let i = 0; i < idx.maps.length; i++) {
        const m = idx.maps[i];
        const tag = `index.maps[${i}]${m && m.id ? ' (' + m.id + ')' : ''}`;
        if (!m || typeof m !== 'object') { indexErrors.push(`${tag}: не объект`); continue; }
        if (typeof m.id !== 'string' || !m.id) { indexErrors.push(`${tag}: id пуст`); continue; }
        if (seen.has(m.id)) indexErrors.push(`${tag}: id «${m.id}» повторяется`);
        seen.add(m.id);
        if (!Number.isInteger(m.regionCount) || m.regionCount < 15) indexErrors.push(`${tag}: regionCount должен быть ≥ 15 (${JSON.stringify(m.regionCount)})`);
        if (!(m.version >= 1)) indexErrors.push(`${tag}: version должен быть ≥ 1`);
        if (typeof m.titleRu !== 'string' || !m.titleRu.trim()) indexErrors.push(`${tag}: titleRu пуст`);
        if (!registryFiles.includes(m.id)) indexErrors.push(`${tag}: нет файла maps/regions/${m.id}.json`);
      }
      for (const f of registryFiles) {
        if (MAP_ARG && f !== MAP_ARG) continue;
        if (!idx.maps.some((m) => m && m.id === f)) indexErrors.push(`файл maps/regions/${f}.json отсутствует в index.json (добавь после сборки/валидации)`);
      }
    }
  } catch (e) { indexErrors.push('не читается JSON: ' + e.message); }
}
addErrors('index.json', indexErrors);

// ---------------------------------------------------------------- карты
const maps = index.maps.filter((m) => m && typeof m.id === 'string' && (!MAP_ARG || m.id === MAP_ARG));
if (MAP_ARG && !maps.length) addErrors(MAP_ARG, [`карта ${MAP_ARG} не найдена в index.json`]);
const results = [];
for (const m of maps) {
  const id = m.id;
  const procPath = path.join(PROC_DIR, id + '.json');
  const regPath = path.join(REG_DIR, id + '.json');
  if (!fs.existsSync(regPath)) { addErrors(id, [`нет maps/regions/${id}.json`]); continue; }
  if (!fs.existsSync(procPath)) { addErrors(id, [`нет карты maps/processed/${id}.json`]); continue; }
  let data, map;
  try { data = readJSON(regPath); } catch (e) { addErrors(id, ['реестр не читается JSON: ' + e.message]); continue; }
  try { map = readJSON(procPath); } catch (e) { addErrors(id, ['карта не читается JSON: ' + e.message]); continue; }
  const v = validateRegistry(data, { cultures, map });
  const e = [...v.errors];
  // согласованность с index.json
  if (data.mapId !== id) e.push(`mapId реестра (${data.mapId}) ≠ id в index.json (${id})`);
  if (v.stats.regions !== m.regionCount) e.push(`index.json: regionCount ${m.regionCount} ≠ фактических регионов ${v.stats.regions}`);
  if ((data.version || 1) !== m.version) e.push(`index.json: version ${m.version} ≠ версии реестра ${data.version}`);
  const titleRu = data.titleRu || m.titleRu;
  if (data.titleRu && m.titleRu && data.titleRu !== m.titleRu) e.push(`index.json: titleRu «${m.titleRu}» ≠ titleRu реестра «${data.titleRu}»`);
  if (!titleRu) e.push('titleRu пуст');
  addErrors(id, e);
  totalWarnings += v.warnings.length;
  results.push({ id, titleRu, regions: v.stats.regions, landCells: v.stats.landCells, coveredCells: v.stats.coveredCells, coveragePct: v.stats.coveragePct, minArea: v.stats.minArea, maxArea: v.stats.maxArea, maskLength: typeof data.mask === 'string' ? data.mask.length : 0, errors: e.length, warnings: v.warnings });
}

// ---------------------------------------------------------------- отчёт
if (JSON_OUT) {
  console.log(JSON.stringify({ ok: totalErrors === 0, errors: totalErrors, warnings: totalWarnings, problems, maps: results, indexMaps: index.maps.length, registryFiles: registryFiles.length }, null, 2));
} else {
  console.log('Валидация реестра регионов\n');
  console.log('Карта'.padEnd(22) + 'Регионов'.padStart(9) + 'Суша'.padStart(9) + 'Покрытие'.padStart(10) + 'Мин.площ.'.padStart(11) + 'Макс.площ.'.padStart(11) + '  Статус');
  for (const r of results) {
    console.log(
      String(r.id).padEnd(22) + String(r.regions).padStart(9) + String(r.landCells).padStart(9) +
      (String(r.coveragePct).replace('.', ',') + '%').padStart(10) + String(r.minArea).padStart(11) + String(r.maxArea).padStart(11) +
      '  ' + (r.errors ? `ОШИБКИ: ${r.errors}` : 'OK')
    );
  }
  console.log('');
  if (problems.length) {
    console.log(`Ошибки (${totalErrors}):`);
    for (const p of problems) {
      console.log(`  ${p.map}:`);
      for (const e of p.errors.slice(0, 60)) console.log('    - ' + e);
      if (p.errors.length > 60) console.log(`    … ещё ${p.errors.length - 60}`);
    }
  }
  const withMask = results.filter((r) => r.landCells > 0);
  const totalLand = withMask.reduce((s, r) => s + r.landCells, 0);
  const totalCov = withMask.reduce((s, r) => s + r.coveredCells, 0);
  console.log(`Карт в index.json: ${index.maps.length}, файлов реестров: ${registryFiles.length}, проверено карт: ${results.length}`);
  if (withMask.length) console.log(`Суммарно: суша ${totalLand} клеток, покрыто ${totalCov} (${totalLand ? ((totalCov / totalLand) * 100).toFixed(2) : 0}%)`);
  console.log(totalErrors === 0 ? `ИТОГ: 0 ошибок${totalWarnings ? `, предупреждений ${totalWarnings}` : ''}` : `ИТОГ: ${totalErrors} ошибок — реестр не пройден`);
}
process.exit(totalErrors === 0 ? 0 : 1);
