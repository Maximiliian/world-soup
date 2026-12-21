// Сборка статического сайта в dist/ для публикации на Vercel (и любой статический хостинг).
// Копирует только нужное для игры (без maps/raw), генерирует sw.js с precache-списком и версией сборки.
// Запуск: node tools/build_dist.mjs [--out dist]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outArgIdx = args.indexOf('--out');
const OUT = path.resolve(ROOT, outArgIdx >= 0 && args[outArgIdx + 1] ? args[outArgIdx + 1] : 'dist');

const COPY_FILES = ['index.html', 'manifest.webmanifest'];
const COPY_DIRS = [
  ['styles', 'styles'],
  ['src', 'src'],
  ['icons', 'icons'],
  ['maps/processed', 'maps/processed'],
  ['maps/regions', 'maps/regions'],
  // Задача 15/16: библиотека гербов (SVG + index.json + credits.json + CREDITS.md).
  ['assets/heraldry', 'assets/heraldry'],
];

function rmrf(p) { fs.rmSync(p, { recursive: true, force: true }); }
function mkdirp(p) { fs.mkdirSync(p, { recursive: true }); }

function copyDir(src, dst) {
  if (!fs.existsSync(src)) return;
  mkdirp(dst);
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyDir(s, d);
    else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}

function walk(dir, base = dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, base, out);
    else if (ent.isFile()) out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

function fail(msg) { console.error('build_dist: ' + msg); process.exit(1); }

// ---------------------------------------------------------------- sanity checks
if (!fs.existsSync(path.join(ROOT, 'index.html'))) fail('index.html не найден');
if (!fs.existsSync(path.join(ROOT, 'web', 'sw.js'))) fail('web/sw.js не найден');
if (!fs.existsSync(path.join(ROOT, 'maps', 'processed', 'index.json'))) fail('maps/processed/index.json не найден');
if (!fs.existsSync(path.join(ROOT, 'assets', 'heraldry', 'index.json'))) fail('assets/heraldry/index.json не найден');

// ---------------------------------------------------------------- copy
rmrf(OUT);
mkdirp(OUT);
for (const f of COPY_FILES) {
  const s = path.join(ROOT, f);
  if (!fs.existsSync(s)) fail('не найден обязательный файл: ' + f);
  fs.copyFileSync(s, path.join(OUT, f));
}
for (const [srcRel, dstRel] of COPY_DIRS) {
  const s = path.join(ROOT, srcRel);
  if (!fs.existsSync(s)) fail('не найдена папка: ' + srcRel);
  copyDir(s, path.join(OUT, dstRel));
}

// ---------------------------------------------------------------- version hash (до генерации sw.js и meta)
const allFiles = walk(OUT).sort();
const hash = crypto.createHash('sha1');
let totalBytes = 0;
for (const rel of allFiles) {
  const buf = fs.readFileSync(path.join(OUT, rel));
  totalBytes += buf.length;
  hash.update(rel);
  hash.update('\0');
  hash.update(buf);
  hash.update('\0');
}
const VERSION = hash.digest('hex').slice(0, 10);

// ---------------------------------------------------------------- index.html: метка сборки
{
  const idxPath = path.join(OUT, 'index.html');
  let html = fs.readFileSync(idxPath, 'utf8');
  html = html.replace(/<meta name="app-build"[^>]*>\s*/i, '');
  if (!html.includes('</head>')) fail('в index.html нет </head>');
  html = html.replace('</head>', `  <meta name="app-build" content="${VERSION}">\n</head>`);
  fs.writeFileSync(idxPath, html, 'utf8');
}

// ---------------------------------------------------------------- precache list
// Карты (JSON и terrain.png) не precache-им целиком: они кэшируются по мере скачивания.
// index.json карт входит в precache, чтобы список карт был доступен офлайн.
const precache = ['./'];
for (const rel of allFiles) {
  if (rel === 'sw.js') continue;
  if (rel.startsWith('maps/processed/') && rel !== 'maps/processed/index.json') continue;
  // Реестры регионов (маски) — как и карты: в precache только index.json, остальное кэшируется по мере скачивания.
  if (rel.startsWith('maps/regions/') && rel !== 'maps/regions/index.json' && rel !== 'maps/regions/cultures.json') continue;
  // Гербы (SVG ~30 МБ) не precache-им целиком: в precache только индекс и список атрибуции,
  // сами SVG кэшируются по мере скачивания (cache-first в sw.js).
  if (rel.startsWith('assets/heraldry/') && rel !== 'assets/heraldry/index.json' && rel !== 'assets/heraldry/credits.json') continue;
  precache.push(rel);
}

// ---------------------------------------------------------------- sw.js
{
  const tpl = fs.readFileSync(path.join(ROOT, 'web', 'sw.js'), 'utf8');
  if (!tpl.includes('__BUILD_VERSION__') || !tpl.includes('__PRECACHE_LIST__')) fail('шаблон sw.js без плейсхолдеров');
  const sw = tpl
    .replace('__BUILD_VERSION__', VERSION)
    .replace('__PRECACHE_LIST__', JSON.stringify(precache, null, 2));
  fs.writeFileSync(path.join(OUT, 'sw.js'), sw, 'utf8');
}

// ---------------------------------------------------------------- version.json (диагностика деплоя)
fs.writeFileSync(path.join(OUT, 'version.json'), JSON.stringify({
  version: VERSION,
  builtAt: new Date().toISOString(),
  precacheFiles: precache.length,
  files: allFiles.length + 2,
  bytes: totalBytes,
}, null, 2), 'utf8');

// ---------------------------------------------------------------- проверка согласованности сборки
// Сборка считается годной только если HTML, sw.js и version.json говорят об одной версии,
// а каждый файл из precache реально лежит в dist/ (иначе SW упадёт на install или отдаст дыру).
{
  const problems = [];
  const idxHtml = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
  const m = idxHtml.match(/<meta name="app-build" content="([^"]+)">/i);
  if (!m) problems.push('в dist/index.html нет метки app-build');
  else if (m[1] !== VERSION) problems.push(`app-build в HTML (${m[1]}) ≠ VERSION (${VERSION})`);
  const swJs = fs.readFileSync(path.join(OUT, 'sw.js'), 'utf8');
  if (!swJs.includes(`const VERSION = '${VERSION}';`)) problems.push('VERSION в sw.js не совпадает');
  if (swJs.includes('__BUILD_VERSION__') || swJs.includes('__PRECACHE_LIST__')) problems.push('в sw.js остались незаполненные плейсхолдеры');
  const vj = JSON.parse(fs.readFileSync(path.join(OUT, 'version.json'), 'utf8'));
  if (vj.version !== VERSION) problems.push('version.json.version не совпадает');
  // Каждый precache-файл должен существовать в dist (кроме './' — это корень/навигация).
  for (const u of precache) {
    if (u === './') continue;
    if (!fs.existsSync(path.join(OUT, u))) problems.push('precache-файл отсутствует в dist: ' + u);
  }
  // meta app-build должна быть единственной.
  if ((idxHtml.match(/name="app-build"/g) || []).length !== 1) problems.push('метка app-build в HTML не уникальна');
  if (problems.length) fail('сборка несогласована:\n  - ' + problems.join('\n  - '));
  console.log(`  проверка согласованности: OK (HTML meta = sw.js VERSION = version.json = ${VERSION}, precache ${precache.length} файлов на месте)`);
}

const total = walk(OUT).reduce((s, rel) => s + fs.statSync(path.join(OUT, rel)).size, 0);
console.log(`dist готов: ${OUT}`);
console.log(`  версия: ${VERSION}`);
console.log(`  файлов: ${walk(OUT).length}, размер: ${(total / 1048576).toFixed(2)} МБ`);
console.log(`  precache: ${precache.length} файлов (карты кэшируются по мере скачивания)`);
