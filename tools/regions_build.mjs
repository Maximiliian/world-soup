// Сборка масок реестра регионов из seeds (задача 5).
// Запуск: node tools/regions_build.mjs --all   |   node tools/regions_build.mjs --map=europe
//
// Что делает для каждой карты maps/regions/<id>.json:
//   1) берёт seeds регионов в градусах [lon,lat] (для projection==='local' — доли [fx,fy] 0..1),
//      переводит в мировые координаты (lonLatToWorld) и прилипает к ближайшей клетке суши (≤ 8 колец);
//      результат пишет в seedCells: [[gx,gy],...];
//   2) строит mask (строка gridW*gridH): каждая клетка суши → ближайший seed своего региона
//      (евклидово расстояние в логических клетках, Voronoi), вода = '0'; код = индекс региона+1 в base36;
//      у региона может быть exclude: [[lon,lat],...] и excludeRadius (клетки в радиусе исключаются из
//      этого региона и уходят следующему ближайшему — удобно для эксклавов/островов);
//   3) считает area (число клеток региона), конвертирует якоря с lon/lat в мировые x/y (и сохраняет lon/lat),
//      проверяет, что якоря и seeds лежат в клетках своего региона;
//   4) пишет реестр обратно и обновляет maps/regions/index.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRegistry, regionMaskChar } from '../src/core/regions.js';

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
const ALL = args.includes('--all') || (!MAP_ARG && !args.includes('--help'));
if (args.includes('--help')) {
  console.log('Использование: node tools/regions_build.mjs --all | --map=<id>');
  process.exit(0);
}

const round2 = (v) => Math.round(v * 100) / 100;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function readJSON(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

// lon/lat → мировые координаты (та же формула, что lonLatToWorld в src/core/mapdata.js).
function lonLatToWorld(map, lon, lat) {
  const w = map.width, h = map.height;
  const b = map.bbox;
  const proj = map.projection || 'equirect';
  if (proj !== 'local' && Array.isArray(b) && b.length === 4 && b[2] > b[0] && b[3] > b[1]) {
    return {
      x: Math.max(0, Math.min(w, (lon - b[0]) / (b[2] - b[0]) * w)),
      y: Math.max(0, Math.min(h, (b[3] - lat) / (b[3] - b[1]) * h)),
    };
  }
  return { x: Math.max(0, Math.min(w, lon * w)), y: Math.max(0, Math.min(h, lat * h)) };
}

function nearestLand(biomes, gw, gh, gx, gy, rings = 8) {
  gx = Math.max(0, Math.min(gw - 1, gx | 0));
  gy = Math.max(0, Math.min(gh - 1, gy | 0));
  if (biomes[gy * gw + gx] !== '0') return [gx, gy];
  let best = null, bestD = Infinity;
  for (let r = 1; r <= rings; r++) {
    for (let dy = -r; dy <= r; dy++) {
      const y = gy + dy;
      if (y < 0 || y >= gh) continue;
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = gx + dx;
        if (x < 0 || x >= gw) continue;
        if (biomes[y * gw + x] === '0') continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = [x, y]; }
      }
    }
    if (best) return best; // нашли на ближайшем кольце — этого достаточно
  }
  return null;
}

function seedToCell(map, biomes, gw, gh, seed) {
  const [a, b] = seed;
  const p = lonLatToWorld(map, a, b);
  const gx = Math.floor(p.x / (map.width / gw));
  const gy = Math.floor(p.y / (map.height / gh));
  return nearestLand(biomes, gw, gh, gx, gy, 8);
}

function buildRegistry(id) {
  const regPath = path.join(REG_DIR, id + '.json');
  const mapPath = path.join(PROC_DIR, id + '.json');
  const out = { ok: false, errors: [], notes: [] };
  if (!fs.existsSync(regPath)) { out.errors.push(`нет реестра ${regPath}`); return out; }
  if (!fs.existsSync(mapPath)) { out.errors.push(`нет карты ${mapPath}`); return out; }
  const data = readJSON(regPath);
  const map = readJSON(mapPath);
  const gw = map.gridW | 0, gh = map.gridH | 0, n = gw * gh;
  const biomes = map.biomes || '';
  if (biomes.length !== n) { out.errors.push(`biomes карты длины ${biomes.length} ≠ gridW*gridH=${n}`); return out; }
  if (Array.isArray(data.regions) && data.regions.length > 35) { out.errors.push(`регионов ${data.regions.length} > 35 (маска base36)`); return out; }
  const errors = [];
  data.mapId = id;
  data.version = data.version || 1;
  data.gridW = gw; data.gridH = gh;
  data.width = map.width; data.height = map.height;
  data.projection = map.projection || 'equirect';
  if (Array.isArray(map.bbox)) data.bbox = map.bbox;
  if (!data.titleRu && map.title) data.titleRu = map.title;
  const regions = Array.isArray(data.regions) ? data.regions : [];
  if (regions.length < 15) errors.push(`регионов ${regions.length} < 15`);

  // 1) seeds → клетки суши
  const usedSeed = new Map(); // cellIdx → region id
  for (const r of regions) {
    r.seedCells = [];
    if (!Array.isArray(r.seeds) || !r.seeds.length) { errors.push(`регион ${r.id}: нет seeds`); continue; }
    for (const s of r.seeds) {
      if (!Array.isArray(s) || !isNum(s[0]) || !isNum(s[1])) { errors.push(`регион ${r.id}: seed не пара чисел`); r.seedCells.push(null); continue; }
      const c = seedToCell(map, biomes, gw, gh, s);
      if (!c) { errors.push(`регион ${r.id}: seed [${s[0]},${s[1]}] — рядом нет суши (8 клеток) и точка в воде/вне карты`); r.seedCells.push(null); continue; }
      r.seedCells.push(c);
      const key = c[1] * gw + c[0];
      if (usedSeed.has(key)) errors.push(`регион ${r.id}: seed [${s[0]},${s[1]}] прилип к клетке [${c[0]},${c[1]}], уже занятой регионом ${usedSeed.get(key)}`);
      else usedSeed.set(key, r.id);
    }
  }
  // 2) исключения → клетки + радиус
  const exclusions = regions.map((r) => {
    const list = [];
    const rad = isNum(r.excludeRadius) ? r.excludeRadius : 1.5;
    if (Array.isArray(r.exclude)) {
      for (const e of r.exclude) {
        if (!Array.isArray(e) || !isNum(e[0]) || !isNum(e[1])) continue;
        const c = seedToCell(map, biomes, gw, gh, e);
        if (c) list.push({ x: c[0], y: c[1], r2: rad * rad });
      }
    }
    return list;
  });

  // 3) Voronoi по суше
  const counts = new Array(regions.length).fill(0);
  const maskArr = new Array(n).fill('0');
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const i = gy * gw + gx;
      if (biomes[i] === '0') continue;
      let best = -1, bestD = Infinity;
      for (let ri = 0; ri < regions.length; ri++) {
        const sc = regions[ri] && regions[ri].seedCells;
        if (!sc || !sc.length) continue;
        let d2 = Infinity;
        for (const c of sc) {
          if (!c) continue;
          const dx = gx - c[0], dy = gy - c[1];
          const v = dx * dx + dy * dy;
          if (v < d2) d2 = v;
        }
        if (d2 === Infinity) continue;
        const ex = exclusions[ri];
        if (ex && ex.length) {
          let excluded = false;
          for (const e of ex) { const dx = gx - e.x, dy = gy - e.y; if (dx * dx + dy * dy <= e.r2) { excluded = true; break; } }
          if (excluded) continue;
        }
        if (d2 < bestD) { bestD = d2; best = ri; }
      }
      if (best < 0) continue;
      maskArr[i] = regionMaskChar(best);
      counts[best]++;
    }
  }
  for (let ri = 0; ri < regions.length; ri++) {
    const r = regions[ri];
    if (!r) continue;
    r.area = counts[ri];
    if (counts[ri] === 0) errors.push(`регион ${r.id}: в маске 0 клеток (seed вне суши или полностью исключён)`);
  }

  // 4) якоря: lon/lat → мировые x/y
  const cw = map.width / gw, ch = map.height / gh;
  for (const r of regions) {
    if (!Array.isArray(r.anchors)) { errors.push(`регион ${r.id}: нет anchors`); continue; }
    for (const a of r.anchors) {
      if (!a || typeof a !== 'object') { errors.push(`регион ${r.id}: якорь не объект`); continue; }
      if (!isNum(a.x) || !isNum(a.y)) {
        if (isNum(a.lon) && isNum(a.lat)) {
          const p = lonLatToWorld(map, a.lon, a.lat);
          a.x = round2(p.x); a.y = round2(p.y);
        } else { errors.push(`регион ${r.id}, якорь «${a.ru}»: нет ни x/y, ни lon/lat`); continue; }
      }
      const gx = Math.max(0, Math.min(gw - 1, Math.floor(a.x / cw)));
      const gy = Math.max(0, Math.min(gh - 1, Math.floor(a.y / ch)));
      const got = maskArr[gy * gw + gx];
      const ri = regions.indexOf(r);
      const gotIdx = got === '0' ? -1 : parseInt(got, 36) - 1;
      if (gotIdx === -1) errors.push(`регион ${r.id}, якорь «${a.ru}»: попал в воду/неназначенную клетку [${gx},${gy}] (${a.x},${a.y})`);
      else if (gotIdx !== ri) errors.push(`регион ${r.id}, якорь «${a.ru}»: клетка [${gx},${gy}] принадлежит региону «${regions[gotIdx] && regions[gotIdx].id}»`);
    }
  }

  data.mask = maskArr.join('');
  data.regions = regions;

  // 5) финальная проверка тем же валидатором
  const cultures = readJSON(path.join(REG_DIR, 'cultures.json')).cultures || [];
  const v = validateRegistry(data, { cultures, map });
  for (const e of v.errors) if (!errors.includes(e)) errors.push(e);

  out.errors = errors;
  out.data = data;
  out.stats = v.stats;
  out.ok = errors.length === 0;
  return out;
}

// Пишет реестр в удобном для редактирования виде: каждая запись regions — многострочная (по 2 пробела
// на уровень вложенности), mask — одной строкой. Ровно такой файл читают загрузчик и валидатор.
function indentBlock(obj, base) {
  const s = JSON.stringify(obj, null, 2);
  return s.split('\n').map((l, i) => (i === 0 ? l : base + l)).join('\n');
}

function writeRegistry(id, data) {
  const keys = ['mapId', 'version', 'titleRu', 'gridW', 'gridH', 'width', 'height', 'projection', 'bbox', 'mask', 'regions'];
  const allKeys = [...keys.filter((k) => data[k] !== undefined), ...Object.keys(data).filter((k) => !keys.includes(k) && data[k] !== undefined)];
  const lines = ['{'];
  allKeys.forEach((k, ki) => {
    const comma = ki < allKeys.length - 1 ? ',' : '';
    if (k === 'regions') {
      lines.push('  "regions": [');
      data.regions.forEach((r, i) => {
        lines.push('    ' + indentBlock(r, '    ') + (i < data.regions.length - 1 ? ',' : ''));
      });
      lines.push('  ]' + comma);
    } else {
      lines.push(`  ${JSON.stringify(k)}: ${JSON.stringify(data[k])}${comma}`);
    }
  });
  lines.push('}');
  fs.writeFileSync(path.join(REG_DIR, id + '.json'), lines.join('\n') + '\n', 'utf8');
}

function rebuildIndex() {
  const procIdx = readJSON(path.join(PROC_DIR, 'index.json'));
  const order = procIdx.maps.map((m) => m.id);
  const files = fs.readdirSync(REG_DIR).filter((f) => f.endsWith('.json') && f !== 'index.json' && f !== 'cultures.json').map((f) => f.replace(/\.json$/, ''));
  const maps = [];
  for (const id of order) {
    if (!files.includes(id)) continue;
    let reg;
    try { reg = readJSON(path.join(REG_DIR, id + '.json')); } catch { continue; }
    const pm = procIdx.maps.find((m) => m.id === id);
    maps.push({
      id,
      titleRu: reg.titleRu || (pm && (pm.titleRu || pm.title)) || id,
      regionCount: Array.isArray(reg.regions) ? reg.regions.length : 0,
      version: reg.version || 1,
    });
  }
  for (const id of files) if (!order.includes(id)) {
    try { const reg = readJSON(path.join(REG_DIR, id + '.json')); maps.push({ id, titleRu: reg.titleRu || id, regionCount: reg.regions.length, version: reg.version || 1 }); } catch { /* ignore */ }
  }
  fs.writeFileSync(path.join(REG_DIR, 'index.json'), JSON.stringify({ version: 1, maps }, null, 2) + '\n', 'utf8');
  return maps.length;
}

// ------------------------------------------------------------------ main
const targets = MAP_ARG ? [MAP_ARG] : fs.readdirSync(REG_DIR)
  .filter((f) => f.endsWith('.json') && f !== 'index.json' && f !== 'cultures.json')
  .map((f) => f.replace(/\.json$/, ''))
  .filter((id) => fs.existsSync(path.join(PROC_DIR, id + '.json')));

if (!targets.length) { console.error('regions_build: нет карт с реестром в maps/regions'); process.exit(1); }

let failed = 0;
for (const id of targets) {
  const r = buildRegistry(id);
  if (!r.ok) {
    failed++;
    console.error(`✗ ${id}: ${r.errors.length} ошибок`);
    for (const e of r.errors.slice(0, 30)) console.error('   - ' + e);
    continue;
  }
  writeRegistry(id, r.data);
  const st = r.stats;
  const bytes = fs.statSync(path.join(REG_DIR, id + '.json')).size;
  console.log(`✓ ${id}: регионов ${st.regions}, суша ${st.landCells}, покрыто ${st.coveragePct}% (${st.coveredCells}), площадь мин ${st.minArea} / макс ${st.maxArea}, mask ${r.data.mask.length} симв., файл ${(bytes / 1024).toFixed(1)} КБ`);
}
if (failed) { console.error(`regions_build: ${failed} карт(ы) с ошибками — index.json не обновлён`); process.exit(1); }
const cnt = rebuildIndex();
console.log(`regions_build: готово, карт в index.json: ${cnt}`);
