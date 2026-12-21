// Проверка библиотеки гербов assets/heraldry (задача 15).
//
//   node tools/validate_heraldry.mjs          # 0 ошибок — библиотека валидна
//   node tools/validate_heraldry.mjs --quiet  # только итог
//
// Что проверяется:
//  1. assets/heraldry/index.json — массив записей с полным набором полей;
//  2. каждый файл из index.json есть на диске, не пустой, является валидным SVG (или PNG-превью);
//  3. в assets/heraldry нет файлов без записи в index.json и записей без файла;
//  4. нет дубликатов id и файлов;
//  5. лицензия входит в белый список (PD / CC0 / CC BY / CC BY-SA), licenseGroup согласован с license;
//  6. CREDITS.md — для каждого файла есть строка таблицы с непустыми полями
//     (файл, название, автор, URL источника, лицензия, дата, изменения); SA-файлы — в отдельном разделе;
//     в CREDITS.md нет строк на файлы, которых нет в index.json;
//  7. culture — ключ из NAME_POOLS (src/config/cultures.js), файл лежит в heraldry/<culture>/;
//  8. assets/heraldry/credits.json согласован с index.json (если существует);
//  9. coverage.json согласован с index.json (если существует).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAME_POOLS } from '../src/config/cultures.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'assets', 'heraldry');
const quiet = process.argv.includes('--quiet');

// ---- белый список лицензий --------------------------------------------------
// Ядро из RESEARCH.md 4.3: {PD-old-100, PD-old, PD-self, PD-US, CC0, CC BY 4.0, CC BY-SA 4.0}
// плюс реально встретившиеся свободные шаблоны Commons (см. CREDITS.md, раздел «Как читать лицензии»).
export const PD_LICENSES = [
  'PD-old-100', 'PD-old', 'PD-self', 'PD-US', 'PD-US-expired', 'PD-USGov', 'PD-1996', 'PD-1923', 'PD-old-1923',
  'PD-old-70', 'PD-old-75', 'PD-old-80', 'PD-old-90', 'PD-old-95', 'PD-old-50', 'PD-old-60',
  'PD-user', 'PD-user-en', 'PD-user-w', 'PD-author', 'PD-anon', 'PD-anon-70', 'PD-EU', 'PD-EU-anonymous',
  'PD-Coa', 'PD-Coa-Germany', 'PD-Coa-Switzerland', 'PD-Coa-Mexico', 'PD-Coa-Brazil',
  'PD-AustrianGov', 'PD-Austria', 'PD-IrishGov', 'PD-UKGov', 'PD-CzechGov', 'PD-SlovakGov', 'PD-SerbiaGov', 'PD-MneGov', 'PD-SCGgov',
  'PD-UA-exempt', 'PD-RU-exempt', 'PD-BY-exempt', 'PD-AM-exempt', 'PD-AZ-exempt', 'PD-GE-exempt', 'PD-EE-exempt', 'PD-LT-exempt', 'PD-LV-exempt',
  'PD-MD-exempt', 'PD-RO-exempt', 'PD-BH-exempt', 'PD-AL-exempt', 'PD-MK-exempt', 'PD-KZ-exempt', 'PD-KG-exempt', 'PD-UZ-exempt', 'PD-TJ-exempt', 'PD-TM-exempt',
  'PD-RO-exempt', 'PD-PRC-exempt', 'PD-ROC-exempt', 'PD-Japan-exempt', 'PD-Korea-exempt', 'PD-South Korea-exempt', 'PD-Mongolia',
  'PD-VietnamGov', 'PD-South VietnamGov', 'PD-CambodiaGov', 'PD-Myanmar-exempt', 'PD-Thailand', 'PD-Indonesia', 'PD-Malaysia', 'PD-PhilippinesGov',
  'PD-India', 'PD-Pakistan', 'PD-Bangladesh', 'PD-Sri Lanka', 'PD-Nepal', 'PD-Afghanistan',
  'PD-Iran', 'PD-Iraq', 'PD-Syria', 'PD-Israel', 'PD-Jordan', 'PD-Lebanon', 'PD-Egypt', 'PD-Saudi Arabia', 'PD-Kuwait', 'PD-Oman', 'PD-Qatar', 'PD-UAE', 'PD-Bahrain', 'PD-Yemen',
  'PD-Morocco-exempt', 'PD-Algeria', 'PD-Tunisia', 'PD-Libya', 'PD-Sudan-exempt', 'PD-Sudan', 'PD-Somalia', 'PD-Ethiopia', 'PD-Eritrea', 'PD-Kenya', 'PD-Nigeria', 'PD-GhanaGov', 'PD-South Africa', 'PD-Zimbabwe',
  'PD-Turkey', 'PD-Italy', 'PD-SanMarino', 'PD-SpainGov', 'PD-Portugal', 'PD-Colombia', 'PD-Chile', 'PD-Mexico', 'PD-BrazilGov', 'PD-Guatemala-exempt', 'PD-XRMAP',
  'PD-AustraliaGov', 'PD-Canada', 'PD-Australia', 'PD-New Zealand', 'PD-Tonga', 'PD-US-no notice', 'PD-Russia', 'PD-Russia-1996', 'PD-Soviet', 'PD-Ukraine', 'PD-Poland', 'PD-China', 'PD-Japan', 'PD-Peru', 'PD-Argentina', 'PD-Switzerland',
  'PD-ineligible', 'PD-shape', 'PD-simple', 'PD-text', 'PD-textlogo', 'PD-Art', 'PD-scan', 'PD-retouched-user', 'PD-old-100-expired', 'PD-old-70-expired',
  'PD-OpenClipart', 'PD-Kansallisarkisto', 'PD-Because', 'PD-flag', 'PD-old-100-1923', 'PD-old-50-1923', 'PD-EdictGov', 'PD-US-no-renewal',
  'PD-IndiaGov', 'PD-Mauritius', 'PD-South Korea', 'PD-North Korea', 'PD-Taiwan', 'PD-Macau', 'PD-Hong Kong', 'PD-Iceland', 'PD-Norway', 'PD-Sweden', 'PD-Denmark', 'PD-Finland',
  'PD-Armenia', 'PD-Azerbaijan', 'PD-Bulgaria', 'PD-Greece', 'PD-Hungary', 'PD-Croatia', 'PD-Slovenia', 'PD-Slovakia', 'PD-Netherlands', 'PD-Belgium', 'PD-France', 'PD-UK', 'PD-Estonia', 'PD-Latvia', 'PD-Lithuania', 'PD-Ireland', 'PD-Albania',
  'PD-Egypt', 'PD-Serbia', 'PD-Romania', 'PD-Belarus', 'PD-Uzbekistan', 'PD-Kazakhstan', 'PD-Russia-1996', 'PD-Turkey', 'PD-Israel',
];
export const CC0_LICENSES = ['CC0'];
export const CCBY_LICENSES = ['CC BY 1.0', 'CC BY 2.0', 'CC BY 2.5', 'CC BY 3.0', 'CC BY 4.0'];
export const CCBYSA_LICENSES = ['CC BY-SA 1.0', 'CC BY-SA 2.0', 'CC BY-SA 2.0 fr', 'CC BY-SA 2.0 de', 'CC BY-SA 2.5', 'CC BY-SA 3.0', 'CC BY-SA 4.0', 'CC BY-SA 3.0 migrated'];

export function licenseGroupOf(license) {
  if (PD_LICENSES.includes(license) || /^PD-[A-Za-z0-9-]+( [A-Za-z0-9-]+)*$/.test(license)) return 'pd';
  if (CC0_LICENSES.includes(license)) return 'cc0';
  if (CCBY_LICENSES.includes(license)) return 'ccby';
  if (CCBYSA_LICENSES.includes(license)) return 'ccbysa';
  return null;
}
// Запрещённые лицензии (NC / ND / только GFDL / без версии / «Attribution» и т.п.)
const FORBIDDEN = /(^|\b)(nc|nd|non-?commercial|no-?deriv|gfdl|gpl|fal|fdl|fair|fairuse|non-?free|copyright|all rights reserved|attribution$)/i;

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);

const relPosix = (p) => p.split(path.sep).join('/');
const toAbs = (rel) => path.join(DIR, rel.replace(/^heraldry\//, ''));

// ---- 1. index.json ----------------------------------------------------------
const INDEX_PATH = path.join(DIR, 'index.json');
if (!fs.existsSync(INDEX_PATH)) {
  console.error('ОШИБКА: нет assets/heraldry/index.json');
  process.exit(1);
}
let index;
try { index = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8')); } catch (e) { console.error('ОШИБКА: index.json не парсится: ' + e.message); process.exit(1); }
if (!Array.isArray(index)) { console.error('ОШИБКА: index.json должен быть массивом'); process.exit(1); }
if (index.length === 0) err('index.json пуст');

const REQUIRED = ['id', 'file', 'titleRu', 'author', 'sourceUrl', 'license', 'licenseGroup', 'downloadedAt', 'culture', 'stateRu', 'from', 'to', 'kind'];
const seenId = new Map();
const seenFile = new Map();
const CULTURES = new Set(Object.keys(NAME_POOLS));
const byId = new Map();

for (const [i, r] of index.entries()) {
  const tag = r && r.id ? r.id : `#${i}`;
  if (!r || typeof r !== 'object') { err(`index[${i}]: не объект`); continue; }
  for (const k of REQUIRED) if (!(k in r)) err(`${tag}: нет поля ${k}`);
  if (typeof r.id !== 'string' || !/^[a-z0-9][a-z0-9_]*$/.test(r.id)) err(`${tag}: id должен быть snake_case [a-z0-9_]: ${JSON.stringify(r.id)}`);
  if (typeof r.file !== 'string' || !/^heraldry\/[a-z0-9_]+\/[a-z0-9_]+\.(svg|png)$/.test(r.file)) err(`${tag}: некорректный путь file: ${JSON.stringify(r.file)}`);
  else if (!r.file.startsWith(`heraldry/${r.culture}/`)) err(`${tag}: file ${r.file} не в папке культуры ${r.culture}`);
  else if (path.posix.basename(r.file) !== `${r.id}.svg` && path.posix.basename(r.file) !== `${r.id}.png`) err(`${tag}: имя файла ${r.file} не совпадает с id ${r.id}`);
  for (const k of ['titleRu', 'author', 'stateRu', 'kind']) if (typeof r[k] !== 'string' || !r[k].trim()) err(`${tag}: пустое поле ${k}`);
  if (typeof r.culture !== 'string' || !CULTURES.has(r.culture)) err(`${tag}: culture ${JSON.stringify(r.culture)} не из NAME_POOLS (src/config/cultures.js)`);
  if (typeof r.sourceUrl !== 'string' || !/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(r.sourceUrl)) err(`${tag}: sourceUrl должен вести на страницу файла Commons: ${JSON.stringify(r.sourceUrl)}`);
  if (typeof r.downloadedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.downloadedAt)) err(`${tag}: downloadedAt не в формате YYYY-MM-DD: ${JSON.stringify(r.downloadedAt)}`);
  if (r.from !== null && !Number.isInteger(r.from)) err(`${tag}: from должен быть целым годом или null`);
  if (r.to !== null && !Number.isInteger(r.to)) err(`${tag}: to должен быть целым годом или null`);
  if (Number.isInteger(r.from) && Number.isInteger(r.to) && r.from > r.to) err(`${tag}: from ${r.from} > to ${r.to}`);
  if (typeof r.id === 'string' && /[|\\\n]/.test(r.titleRu || '') || /[|\n]/.test(r.author || '')) err(`${tag}: в titleRu/author есть символы таблицы (| или перевод строки)`);

  // лицензия
  if (typeof r.license === 'string') {
    if (FORBIDDEN.test(r.license)) err(`${tag}: запрещённая лицензия ${r.license}`);
    const g = licenseGroupOf(r.license);
    if (!g) err(`${tag}: лицензия ${JSON.stringify(r.license)} не в белом списке`);
    else if (g !== r.licenseGroup) err(`${tag}: licenseGroup ${r.licenseGroup} не согласован с license ${r.license} (ожидается ${g})`);
  }
  if (!['pd', 'cc0', 'ccby', 'ccbysa'].includes(r.licenseGroup)) err(`${tag}: licenseGroup ${JSON.stringify(r.licenseGroup)} не из {pd, cc0, ccby, ccbysa}`);

  if (seenId.has(r.id)) err(`дубликат id: ${r.id} (${seenId.get(r.id)} и ${r.file})`); else seenId.set(r.id, r.file);
  if (seenFile.has(r.file)) err(`дубликат file: ${r.file} (${seenFile.get(r.file)} и ${r.id})`); else seenFile.set(r.file, r.id);
  byId.set(r.id, r);

  // ---- 2. файл на диске ----
  const abs = toAbs(r.file);
  if (!fs.existsSync(abs)) { err(`${tag}: файл ${r.file} отсутствует на диске`); continue; }
  const buf = fs.readFileSync(abs);
  if (buf.length < 30) { err(`${tag}: файл ${r.file} пустой/слишком мал (${buf.length} Б)`); continue; }
  if (r.file.endsWith('.svg')) {
    const head = buf.subarray(0, 20000).toString('utf8');
    if (/<!DOCTYPE\s+html|<html[\s>]/i.test(head.slice(0, 2000))) err(`${tag}: ${r.file} — HTML, а не SVG`);
    if (!/<svg[\s>]/i.test(head)) err(`${tag}: ${r.file} не содержит <svg>`);
    if (!/<\/svg>\s*$/i.test(buf.subarray(Math.max(0, buf.length - 4096)).toString('utf8').trim())) err(`${tag}: ${r.file} не содержит закрывающий </svg>`);
    if (/<script[\s>]/i.test(buf.toString('utf8'))) err(`${tag}: ${r.file} содержит <script>`);
    if (buf.length > 550 * 1024) warn(`${tag}: ${r.file} тяжёлый (${Math.round(buf.length / 1024)} КБ > 550 КБ)`);
  } else {
    const sig = buf.subarray(0, 8).toString('hex');
    if (sig !== '89504e470d0a1a0a') err(`${tag}: ${r.file} не PNG (сигнатура ${sig})`);
    else { const w = buf.readUInt32BE(16); const h = buf.readUInt32BE(20); if (w !== 256 || h !== 256) warn(`${tag}: PNG-превью ${r.file} имеет размер ${w}x${h}, ожидается 256x256`); }
  }
}

// ---- 3. файлы на диске без записи в index.json ------------------------------
const diskFiles = [];
const walk = (dir) => {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p);
    else {
      const rel = 'heraldry/' + relPosix(path.relative(DIR, p));
      if (rel === 'heraldry/index.json' || rel === 'heraldry/CREDITS.md' || rel === 'heraldry/credits.json' || rel === 'heraldry/coverage.json') continue;
      if (ent.name.startsWith('.') || ent.name.endsWith('.part') || ent.name === 'README.md') continue;
      diskFiles.push(rel);
    }
  }
};
if (fs.existsSync(DIR)) walk(DIR);
for (const rel of diskFiles) {
  if (!seenFile.has(rel)) {
    // PNG-превью без записи в index.json (допустимо: превью — производный файл того же герба)
    if (/@256\.png$/.test(rel)) { const svgRel = rel.replace(/@256\.png$/, '.svg'); if (seenFile.has(svgRel)) continue; }
    err(`файл ${rel} лежит на диске, но не записан в index.json`);
  }
}
const svgCount = index.filter((r) => r && typeof r.file === 'string' && r.file.endsWith('.svg')).length;
const pngCount = index.filter((r) => r && typeof r.file === 'string' && r.file.endsWith('.png')).length;
const previews = diskFiles.filter((f) => /@256\.png$/.test(f)).length;

// ---- 4. CREDITS.md ----------------------------------------------------------
const CREDITS_PATH = path.join(DIR, 'CREDITS.md');
if (!fs.existsSync(CREDITS_PATH)) err('нет assets/heraldry/CREDITS.md');
else {
  const lines = fs.readFileSync(CREDITS_PATH, 'utf8').split(/\r?\n/);
  const COLS = ['Файл в игре', 'Название герба', 'Автор / правообладатель', 'Источник (URL страницы файла)', 'Лицензия', 'Дата скачивания', 'Изменения'];
  const rows = new Map(); // file -> {cols, section, line}
  let section = '';
  let headerSeen = 0;
  let inTable = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^##\s+/.test(l)) { section = l.replace(/^##\s+/, '').trim(); inTable = false; continue; }
    if (!l.startsWith('|')) { inTable = false; continue; }
    const cells = l.split('|').slice(1, -1).map((c) => c.trim());
    if (cells[0] === COLS[0]) { // шапка таблицы
      inTable = true; headerSeen++;
      if (cells.length !== COLS.length) err(`CREDITS.md:${i + 1}: в шапке ${cells.length} колонок, ожидается ${COLS.length}`);
      if (cells.some((c, k) => c !== COLS[k])) err(`CREDITS.md:${i + 1}: шапка таблицы не по шаблону 4.3`);
      continue;
    }
    if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue; // разделитель
    if (!inTable) continue;
    if (cells.length !== COLS.length) { err(`CREDITS.md:${i + 1}: строка имеет ${cells.length} колонок, ожидается ${COLS.length}`); continue; }
    const [file, title, author, url, lic, date, changes] = cells;
    const rowTag = `CREDITS.md:${i + 1} (${file})`;
    for (let k = 0; k < COLS.length; k++) if (!cells[k]) err(`${rowTag}: пустое поле «${COLS[k]}»`);
    if (title === 'образец' || file.startsWith('образец')) continue;
    if (!/^heraldry\/[a-z0-9_]+\/[a-z0-9_]+\.(svg|png)$/.test(file)) err(`${rowTag}: некорректный путь файла`);
    if (rows.has(file)) err(`${rowTag}: файл ${file} описан в CREDITS.md дважды`);
    rows.set(file, { title, author, url, lic, date, changes, section, line: i + 1 });
    if (!/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(url)) err(`${rowTag}: URL источника не ведёт на страницу файла Commons`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) err(`${rowTag}: дата скачивания не в формате YYYY-MM-DD`);
    if (FORBIDDEN.test(lic)) err(`${rowTag}: запрещённая лицензия ${lic}`);
    if (!licenseGroupOf(lic)) err(`${rowTag}: лицензия ${JSON.stringify(lic)} не в белом списке`);
    if (changes !== 'нет') warn(`${rowTag}: изменения «${changes}» — файл изменён (для CC BY-SA недопустимо без указания производной лицензии)`);
  }
  if (headerSeen === 0) err('CREDITS.md: нет ни одной таблицы по шаблону 4.3');
  // каждому файлу из index.json — строка
  for (const r of index) {
    if (!r || typeof r.file !== 'string') continue;
    const row = rows.get(r.file);
    if (!row) { err(`CREDITS.md: нет строки для файла ${r.file} (${r.id})`); continue; }
    if (row.title !== (r.titleRu || r.stateRu)) err(`CREDITS.md:${row.line}: название «${row.title}» не совпадает с titleRu «${r.titleRu}»`);
    if (row.author !== r.author) err(`CREDITS.md:${row.line}: автор «${row.author}» не совпадает с index.json «${r.author}»`);
    if (row.url !== r.sourceUrl) err(`CREDITS.md:${row.line}: URL ${row.url} не совпадает с index.json ${r.sourceUrl}`);
    if (row.lic !== r.license) err(`CREDITS.md:${row.line}: лицензия ${row.lic} не совпадает с index.json ${r.license}`);
    if (row.date !== r.downloadedAt) err(`CREDITS.md:${row.line}: дата ${row.date} не совпадает с index.json ${r.downloadedAt}`);
    if (r.licenseGroup === 'ccbysa') {
      if (!/SA/i.test(row.section)) err(`CREDITS.md:${row.line}: файл ${r.file} под CC BY-SA должен быть в отдельном разделе «SA-файлы» (сейчас «${row.section}»)`);
    } else if (/^SA-файлы/.test(row.section)) {
      err(`CREDITS.md:${row.line}: файл ${r.file} (${r.license}) не должен быть в разделе SA-файлов`);
    }
  }
  // строки CREDITS.md на несуществующие файлы
  for (const [file, row] of rows) {
    if (!seenFile.has(file)) err(`CREDITS.md:${row.line}: строка для ${file}, которого нет в index.json`);
    else if (!fs.existsSync(toAbs(file))) err(`CREDITS.md:${row.line}: строка для ${file}, которого нет на диске`);
  }
  // для CC BY и CC BY-SA автор и URL обязательны (уже проверено выше — непустые поля);
  // SA-файлы лежат только в разделе «SA-файлы» и не смешиваются с PD/CC0/CC BY (проверено выше).
}

// ---- 6. credits.json (для экрана благодарностей, задача 16) -------------------
const CREDITS_JSON = path.join(DIR, 'credits.json');
if (fs.existsSync(CREDITS_JSON)) {
  let cj;
  try { cj = JSON.parse(fs.readFileSync(CREDITS_JSON, 'utf8')); } catch (e) { err('credits.json не парсится: ' + e.message); }
  if (cj) {
    if (!Array.isArray(cj)) err('credits.json: должен быть массивом');
    else {
      const CJ_REQ = ['id', 'file', 'titleRu', 'author', 'license', 'licenseGroup', 'sourceUrl', 'culture', 'stateRu', 'from', 'to'];
      if (cj.length !== index.length) err(`credits.json: ${cj.length} записей, в index.json ${index.length}`);
      const cjByFile = new Map(cj.map((r) => [r && r.file, r]));
      for (const r of index) {
        const c = cjByFile.get(r.file);
        if (!c) { err(`credits.json: нет записи для ${r.file}`); continue; }
        for (const k of CJ_REQ) if (!(k in c)) err(`credits.json (${r.id}): нет поля ${k}`);
        for (const k of ['id', 'titleRu', 'author', 'license', 'licenseGroup', 'sourceUrl', 'culture', 'stateRu', 'from', 'to']) {
          if (JSON.stringify(c[k]) !== JSON.stringify(r[k])) err(`credits.json (${r.id}): поле ${k} («${c[k]}») не совпадает с index.json («${r[k]}»)`);
        }
      }
      for (const c of cj) if (c && !seenFile.has(c.file)) err(`credits.json: запись ${c.file} отсутствует в index.json`);
    }
  }
} else warn('нет assets/heraldry/credits.json (для экрана благодарностей задачи 16)');

// ---- 7. coverage.json -------------------------------------------------------
const COVERAGE_PATH = path.join(DIR, 'coverage.json');
if (fs.existsSync(COVERAGE_PATH)) {
  try {
    const cov = JSON.parse(fs.readFileSync(COVERAGE_PATH, 'utf8'));
    const covered = {};
    for (const r of index) (covered[r.culture] = covered[r.culture] || []).push(r.id);
    for (const k of Object.keys(covered)) if (!cov.covered || !Array.isArray(cov.covered[k])) err(`coverage.json: культура ${k} не указана как покрытая`);
    for (const k of Object.keys(cov.covered || {})) if (!covered[k]) err(`coverage.json: культура ${k} указана покрытой, но файлов нет`);
    for (const k of cov.missing || []) if (covered[k]) err(`coverage.json: культура ${k} указана непокрытой, но файлы есть`);
  } catch (e) { err('coverage.json не парсится: ' + e.message); }
} else warn('нет assets/heraldry/coverage.json');

// ---- итог -------------------------------------------------------------------
const lic = { pd: 0, cc0: 0, ccby: 0, ccbysa: 0 };
const cultures = new Map();
let bytes = 0;
for (const r of index) {
  if (!r) continue;
  if (r.licenseGroup in lic) lic[r.licenseGroup]++;
  if (r.culture) cultures.set(r.culture, (cultures.get(r.culture) || 0) + 1);
  try { bytes += fs.statSync(toAbs(r.file)).size; } catch { /* уже отмечено ошибкой */ }
}

if (!quiet) {
  console.log('Библиотека гербов assets/heraldry:');
  console.log(`  записей в index.json: ${index.length} (SVG ${svgCount}${pngCount ? ', PNG ' + pngCount : ''}, PNG-превью на диске: ${previews}); файлов на диске: ${diskFiles.length}`);
  console.log(`  культур NAME_POOLS: покрыто ${cultures.size} из ${CULTURES.size}; без гербов: ${[...CULTURES].filter((k) => !cultures.has(k)).join(', ') || 'нет'}`);
  console.log(`  лицензии: PD ${lic.pd}, CC0 ${lic.cc0}, CC BY ${lic.ccby}, CC BY-SA ${lic.ccbysa}`);
  console.log(`  общий вес: ${(bytes / 1048576).toFixed(1)} МБ (${Math.round(bytes / 1024)} КБ)`);
  const top = [...cultures.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k}:${v}`).join(', ');
  console.log(`  больше всего: ${top}`);
  if (lic.ccbysa) console.log(`  SA-файлы (${lic.ccbysa}) — отдельный раздел CREDITS.md; не смешивать с процедурными гербами.`);
  if (warnings.length) { console.log(`\nПредупреждения (${warnings.length}):`); for (const w of warnings.slice(0, 30)) console.log('  ~ ' + w); if (warnings.length > 30) console.log(`  ... ещё ${warnings.length - 30}`); }
  if (errors.length) { console.log(`\nОШИБКИ (${errors.length}):`); for (const e of errors.slice(0, 60)) console.log('  ✗ ' + e); if (errors.length > 60) console.log(`  ... ещё ${errors.length - 60}`); }
}
if (errors.length) {
  console.log(`\nИТОГ: ОШИБОК ${errors.length}, предупреждений ${warnings.length} — библиотека НЕ прошла проверку.`);
  process.exit(1);
}
console.log(`\nИТОГ: 0 ошибок, ${warnings.length} предупреждений — библиотека гербов валидна (${index.length} файлов, ${cultures.size}/${CULTURES.size} культур).`);
