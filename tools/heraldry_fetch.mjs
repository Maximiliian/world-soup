// Загрузка библиотеки гербов с Wikimedia Commons (задача 15).
//
// Читает tools/heraldry_catalog.json (курируемый список: культура, id, государство,
// годы, файл на Commons), проверяет лицензию КАЖДОГО файла через API Commons
// (шаблоны лицензий в wikitext), скачивает SVG в assets/heraldry/<культура>/<id>.svg,
// после чего перезаписывает assets/heraldry/index.json и assets/heraldry/CREDITS.md
// ровно по тем файлам, что реально лежат на диске.
//
// Запуск:
//   node tools/heraldry_fetch.mjs            # скачать/проверить всё, пересобрать index.json и CREDITS.md
//   node tools/heraldry_fetch.mjs --dry      # только проверка (ничего не пишет на диск)
//   node tools/heraldry_fetch.mjs --force    # перекачать существующие файлы
//   node tools/heraldry_fetch.mjs --only id1,id2
//
// Требуется сеть до commons.wikimedia.org и upload.wikimedia.org.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CATALOG = path.join(ROOT, 'tools', 'heraldry_catalog.json');
const OUT_DIR = path.join(ROOT, 'assets', 'heraldry');
const UA = 'WorldSoupGame/1.0 (https://example.org; heraldry-library)';
const API = 'https://commons.wikimedia.org/w/api.php';
const DOWNLOADED_AT = '2026-12-20';
const MAX_SVG_BYTES = 500 * 1000; // файлы тяжелее не берём (цель — до 300 КБ; бюджет библиотеки 25–30 МБ)
const HARD_MAX_BYTES = 1600 * 1000; // абсолютный предел (записи тяжелее отсекаются ещё до скачивания)
const BATCH = 20;

const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const FORCE = args.includes('--force');
const onlyArg = args.find((a) => a.startsWith('--only'));
const ONLY = onlyArg
  ? new Set((onlyArg.includes('=') ? onlyArg.split('=')[1] : args[args.indexOf(onlyArg) + 1]).split(','))
  : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(params) {
  const url = API + '?' + new URLSearchParams({ format: 'json', formatversion: '2', ...params });
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      lastErr = e;
      await sleep(700 * (attempt + 1));
    }
  }
  throw new Error('Commons API: ' + (lastErr && lastErr.message));
}

// ---------- разбор wikitext: шаблоны верхнего уровня ----------
function splitTopLevel(s, sep = '|') {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '{' && s[i + 1] === '{') { depth++; cur += '{{'; i++; continue; }
    if (ch === '}' && s[i + 1] === '}') { depth--; cur += '}}'; i++; continue; }
    if (ch === '[' && s[i + 1] === '[') { depth++; cur += '[['; i++; continue; }
    if (ch === ']' && s[i + 1] === ']') { depth--; cur += ']]'; i++; continue; }
    if (depth === 0 && ch === sep) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  parts.push(cur);
  return parts;
}

// Возвращает ВСЕ шаблоны (в т.ч. вложенные — на Commons шаблон лицензии часто
// стоит внутри {{Information|...|Permission=...}} или {{COAInformation|...|permission=...}}).
function allTemplates(wt) {
  const out = [];
  let i = 0;
  while (i < wt.length - 1) {
    if (wt[i] === '{' && wt[i + 1] === '{') {
      if (wt[i + 2] === '{') { // {{{param}}} — пропускаем
        const end = wt.indexOf('}}}', i + 3);
        i = end < 0 ? wt.length : end + 3;
        continue;
      }
      let depth = 1;
      let j = i + 2;
      let buf = '';
      while (j < wt.length && depth > 0) {
        if (wt[j] === '{' && wt[j + 1] === '{') { depth++; buf += '{{'; j += 2; continue; }
        if (wt[j] === '}' && wt[j + 1] === '}') { depth--; if (depth > 0) buf += '}}'; j += 2; continue; }
        buf += wt[j];
        j++;
      }
      out.push(buf);
      i = i + 2; // продолжаем внутри, чтобы поймать вложенные шаблоны
    } else {
      i++;
    }
  }
  return out;
}

const normName = (n) => n.trim().replace(/_/g, ' ').toLowerCase().replace(/\s+/g, ' ');

// Канонические подписи лицензий (те же ключи проверяет tools/validate_heraldry.mjs).
export const LICENSE_GROUPS = {
  'PD-old-100': 'pd', 'PD-old-70': 'pd', 'PD-old-75': 'pd', 'PD-old-80': 'pd', 'PD-old-90': 'pd', 'PD-old-95': 'pd',
  'PD-old': 'pd', 'PD-self': 'pd', 'PD-user': 'pd', 'PD-user-en': 'pd', 'PD-user-w': 'pd', 'PD-author': 'pd',
  'PD-US': 'pd', 'PD-US-expired': 'pd', 'PD-USGov': 'pd', 'PD-1996': 'pd', 'PD-1923': 'pd', 'PD-old-1923': 'pd',
  'PD-anon': 'pd', 'PD-anon-70': 'pd', 'PD-EU': 'pd', 'PD-EU-anonymous': 'pd',
  'PD-Coa-Germany': 'pd', 'PD-Coa': 'pd', 'PD-ineligible': 'pd', 'PD-shape': 'pd', 'PD-simple': 'pd',
  'PD-Turkey': 'pd', 'PD-Italy': 'pd', 'PD-Russia': 'pd', 'PD-Russia-1996': 'pd', 'PD-Soviet': 'pd', 'PD-Ukraine': 'pd',
  'PD-Poland': 'pd', 'PD-China': 'pd', 'PD-Japan': 'pd', 'PD-Canada': 'pd', 'PD-Australia': 'pd', 'PD-India': 'pd',
  'PD-Brazil': 'pd', 'PD-Mexico': 'pd', 'PD-Peru': 'pd', 'PD-Argentina': 'pd', 'PD-Switzerland': 'pd',
  'PD-Art': 'pd', 'PD-scan': 'pd', 'PD-retouched-user': 'pd', 'PD-old-100-expired': 'pd',
  'CC0': 'cc0',
  'CC BY 1.0': 'ccby', 'CC BY 2.0': 'ccby', 'CC BY 2.5': 'ccby', 'CC BY 3.0': 'ccby', 'CC BY 4.0': 'ccby',
  'CC BY-SA 1.0': 'ccbysa', 'CC BY-SA 2.0': 'ccbysa', 'CC BY-SA 2.0 fr': 'ccbysa', 'CC BY-SA 2.0 de': 'ccbysa',
  'CC BY-SA 2.5': 'ccbysa', 'CC BY-SA 3.0': 'ccbysa', 'CC BY-SA 4.0': 'ccbysa',
};

const PD_LABEL = {
  'pd-old-100': 'PD-old-100', 'pd-old-70': 'PD-old-70', 'pd-old-75': 'PD-old-75', 'pd-old-80': 'PD-old-80',
  'pd-old-90': 'PD-old-90', 'pd-old-95': 'PD-old-95', 'pd-old': 'PD-old', 'pd-self': 'PD-self', 'pd-user': 'PD-user',
  'pd-user-en': 'PD-user-en', 'pd-user-w': 'PD-user-w', 'pd-author': 'PD-author', 'pd-us': 'PD-US',
  'pd-us-expired': 'PD-US-expired', 'pd-usgov': 'PD-USGov', 'pd-1996': 'PD-1996', 'pd-1923': 'PD-1923',
  'pd-old-1923': 'PD-old-1923', 'pd-anon': 'PD-anon', 'pd-anon-70': 'PD-anon-70', 'pd-eu': 'PD-EU',
  'pd-eu-anonymous': 'PD-EU-anonymous', 'pd-coa-germany': 'PD-Coa-Germany', 'pd-coa': 'PD-Coa',
  'pd-ineligible': 'PD-ineligible', 'pd-shape': 'PD-shape', 'pd-simple': 'PD-simple', 'pd-turkey': 'PD-Turkey',
  'pd-italy': 'PD-Italy', 'pd-russia': 'PD-Russia', 'pd-russia-1996': 'PD-Russia-1996', 'pd-soviet': 'PD-Soviet',
  'pd-ukraine': 'PD-Ukraine', 'pd-poland': 'PD-Poland', 'pd-china': 'PD-China', 'pd-japan': 'PD-Japan',
  'pd-canada': 'PD-Canada', 'pd-australia': 'PD-Australia', 'pd-india': 'PD-India', 'pd-brazil': 'PD-Brazil',
  'pd-mexico': 'PD-Mexico', 'pd-peru': 'PD-Peru', 'pd-argentina': 'PD-Argentina', 'pd-switzerland': 'PD-Switzerland',
  'pd-art': 'PD-Art', 'pd-scan': 'PD-scan', 'pd-retouched-user': 'PD-retouched-user',
  'pd-old-100-expired': 'PD-old-100-expired',
  'pd-austriangov': 'PD-AustrianGov', 'pd-austria': 'PD-Austria', 'pd-czech': 'PD-Czech', 'pd-cze': 'PD-Czech',
  'pd-hungary': 'PD-Hungary', 'pd-hun': 'PD-Hungary', 'pd-romania': 'PD-Romania', 'pd-serbia': 'PD-Serbia',
  'pd-bulgaria': 'PD-Bulgaria', 'pd-greece': 'PD-Greece', 'pd-egypt': 'PD-Egypt', 'pd-israel': 'PD-Israel',
  'pd-iran': 'PD-Iran', 'pd-iraq': 'PD-Iraq', 'pd-syria': 'PD-Syria', 'pd-taiwan': 'PD-Taiwan', 'pd-korea': 'PD-Korea',
  'pd-southkorea': 'PD-South Korea', 'pd-south korea': 'PD-South Korea', 'pd-northkorea': 'PD-North Korea',
  'pd-vietnam': 'PD-Vietnam', 'pd-thailand': 'PD-Thailand', 'pd-indonesia': 'PD-Indonesia', 'pd-malaysia': 'PD-Malaysia',
  'pd-philippines': 'PD-Philippines', 'pd-pakistan': 'PD-Pakistan', 'pd-bangladesh': 'PD-Bangladesh',
  'pd-srilanka': 'PD-Sri Lanka', 'pd-southafrica': 'PD-South Africa', 'pd-kenya': 'PD-Kenya', 'pd-nigeria': 'PD-Nigeria',
  'pd-ghana': 'PD-Ghana', 'pd-turkey': 'PD-Turkey', 'pd-trturkey': 'PD-Turkey', 'pd-georgia': 'PD-Georgia',
  'pd-armenia': 'PD-Armenia', 'pd-azerbaijan': 'PD-Azerbaijan', 'pd-kazakhstan': 'PD-Kazakhstan',
  'pd-uzbekistan': 'PD-Uzbekistan', 'pd-mongolia': 'PD-Mongolia', 'pd-albania': 'PD-Albania', 'pd-croatia': 'PD-Croatia',
  'pd-slovenia': 'PD-Slovenia', 'pd-slovakia': 'PD-Slovakia', 'pd-netherlands': 'PD-Netherlands', 'pd-belgium': 'PD-Belgium',
  'pd-spain': 'PD-Spain', 'pd-portugal': 'PD-Portugal', 'pd-france': 'PD-France', 'pd-uk': 'PD-UK', 'pd-ukgov': 'PD-UKGov',
  'pd-sweden': 'PD-Sweden', 'pd-norway': 'PD-Norway', 'pd-denmark': 'PD-Denmark', 'pd-finland': 'PD-Finland',
  'pd-iceland': 'PD-Iceland', 'pd-estonia': 'PD-Estonia', 'pd-latvia': 'PD-Latvia', 'pd-lithuania': 'PD-Lithuania',
  'pd-ireland': 'PD-Ireland', 'pd-egypt': 'PD-Egypt', 'pd-lebanon': 'PD-Lebanon', 'pd-jordan': 'PD-Jordan',
  'pd-old-50': 'PD-old-50', 'pd-old-60': 'PD-old-60', 'pd-old-70-expired': 'PD-old-70', 'pd-usgov-nasa': 'PD-USGov',
  'pd-usgov-military': 'PD-USGov', 'pd-usgov-military-army': 'PD-USGov', 'pd-usgov-military-navy': 'PD-USGov',
  'pd-shape': 'PD-shape', 'pd-textlogo': 'PD-textlogo', 'pd-text': 'PD-text',
};
const PD_PRIORITY = [
  'pd-self', 'pd-user', 'pd-user-en', 'pd-user-w', 'pd-author', 'pd-old-100', 'pd-old-95', 'pd-old-90', 'pd-old-80',
  'pd-old-75', 'pd-old-70', 'pd-old', 'pd-us', 'pd-us-expired', 'pd-usgov', 'pd-coa-germany', 'pd-coa',
  'pd-ineligible', 'pd-shape', 'pd-simple', 'pd-turkey', 'pd-italy', 'pd-russia', 'pd-russia-1996', 'pd-soviet',
  'pd-ukraine', 'pd-poland', 'pd-china', 'pd-japan', 'pd-canada', 'pd-australia', 'pd-india', 'pd-brazil',
  'pd-mexico', 'pd-peru', 'pd-argentina', 'pd-switzerland', 'pd-art', 'pd-scan', 'pd-retouched-user',
  'pd-1996', 'pd-1923', 'pd-old-1923', 'pd-anon', 'pd-anon-70', 'pd-eu', 'pd-eu-anonymous', 'pd-old-100-expired',
];

const ccLabel = (tok, kind) => {
  // cc-by-sa-3.0 -> CC BY-SA 3.0 ; cc-by-3.0 -> CC BY 3.0 ; cc-by-sa-2.0-fr -> CC BY-SA 2.0 fr
  // cc-by-sa-3.0-migrated -> CC BY-SA 3.0 (суффикс -migrated означает старую миграцию лицензии)
  const t = tok.replace(/(?:-migrated|-all)$/i, '');
  const m = t.match(/^cc-(by-sa|by)-(\d\.\d)(?:-([a-z]{2}))?$/);
  if (!m) return null;
  const head = m[1] === 'by-sa' ? 'CC BY-SA' : 'CC BY';
  const k = m[1] === 'by-sa' ? 'ccbysa' : 'ccby';
  return k === kind ? `${head} ${m[2]}${m[3] ? ' ' + m[3] : ''}` : null;
};

// Служебные/ограничительные шаблоны, которые лицензией не являются.
const NON_LICENSE = /^(insignia|restriction|non-copyright restrictions|fop|trademarked|trademark|logo|coat of arms|coatofarms|warning|delet|db-|copyvio|no license|no permission|no source|no source since|speedy|nld|nsd|npd|dnf|cc-by-sa-[0-9.]+|cc-by-[0-9.]+|copy to wikimedia|information|information2|coainformation|coa info|artwork|svg|en|de|fr|ru|ref|reflist|reflinks|cite|int:|category|defaultsort|derivativeversions|derivative versions|derivat|igen|license migration|license migration redundant|gfdl|self|self2|personality|personality rights|convert to svg|should be svg|bad jpg|semicolon)/;
const REJECT = /^(non-free|nonfree|fair|fairuse|copyright|copyrighted|attribution|cc-by-sa|cc-by$|gfdl|gpl|lgpl|fal|fdl|free ?art|apache|mit|bsd|permission|logo|insignia|coat of arms|coatofarms|warning|delet|db-|copyvio|no license|no permission|no source|speedy|nld|nsd|npd|dnf|noncommercial|nc$|nd$)/;

function classifyLicense(wt) {
  const clean = wt.replace(/<!--[\s\S]*?-->/g, '');
  const toks = [];
  const push = (raw, orig) => {
    const t = normName(raw);
    if (t) toks.push({ key: t, orig: (orig || raw || '').trim() });
  };
  for (const tpl of allTemplates(clean)) {
    const parts = splitTopLevel(tpl);
    const rawName = parts[0].replace(/^(template:|subst:|subst:template:|msgnw:)/i, '').trim();
    const name = normName(rawName);
    const isWrapper = name === 'self' || name === 'self2' || name.startsWith('licensed-') || name === 'cc' || name === 'licensing' || name === 'license' || name === 'cc-zero';
    if (isWrapper) {
      for (const p of parts.slice(1)) {
        const idx = p.indexOf('=');
        if (idx >= 0) {
          const k = p.slice(0, idx).trim();
          if (!/^\d+$/.test(k)) continue; // author=, date= и т.п. пропускаем
          push(p.slice(idx + 1));
        } else push(p);
      }
      if (name === 'cc') for (const p of parts.slice(1)) { const v = normName(p).replace(/^=/, ''); if (v === 'zero') push('cc-zero'); }
      if (name === 'self' || name === 'self2') {
        // {{self|cc-by-sa-3.0|cc-by-sa-2.5}} уже разобраны выше как позиционные параметры
      }
    } else push(name, rawName);
  }
  const pd = []; // {key, orig}
  const sa = [];
  const by = [];
  const cc0 = [];
  const other = [];
  const seen = new Set();
  const addToken = (rawKey, rawOrig) => {
    if (seen.has(rawKey)) return;
    seen.add(rawKey);
    if (rawKey.startsWith('pd-') || rawKey === 'pd') { pd.push({ key: rawKey, orig: rawOrig }); return; }
    if (rawKey === 'cc-zero' || rawKey === 'cc0' || rawKey === 'cc-zero-1.0' || rawKey === 'cc0-1.0' || rawKey === 'cc-zero-1.0') { cc0.push(rawKey); return; }
    if (/^cc-by-sa-/.test(rawKey)) {
      if (ccLabel(rawKey.replace(/\s+/g, '-'), 'ccbysa')) sa.push(rawKey.replace(/\s+/g, '-'));
      else other.push(rawKey);
      return;
    }
    if (/^cc-by-/.test(rawKey)) {
      if (ccLabel(rawKey.replace(/\s+/g, '-'), 'ccby')) by.push(rawKey.replace(/\s+/g, '-'));
      else other.push(rawKey);
      return;
    }
    if (REJECT.test(rawKey)) other.push(rawKey);
  };
  for (const { key: t, orig } of toks) {
    if (t.startsWith('cc-') && t.includes(',')) {
      // {{Cc-by-sa-2.5,2.0,1.0}} — список версий через запятую
      for (const part of t.split(',')) {
        const p = part.trim();
        if (!p) continue;
        addToken(/^\d/.test(p) ? 'cc-by-sa-' + p : p, orig);
      }
      continue;
    }
    addToken(t, orig);
  }
  const rejectReason = other.length ? 'посторонний/несвободный шаблон: ' + [...new Set(other)].slice(0, 3).join(', ') : '';
  if (pd.length) {
    const uniq = [...new Map(pd.map((p) => [p.key, p])).values()];
    const score = (t) => { const i = PD_PRIORITY.indexOf(t); return i < 0 ? 500 : i; };
    const sorted = uniq.sort((a, b) => score(a.key) - score(b.key));
    const pick = sorted.find((t) => PD_LABEL[t.key]) || sorted.find((t) => t.key !== 'pd-because') || null;
    if (pick) {
      if (other.some((o) => /^(non-free|nonfree|fair|fairuse|copyright|copyrighted|permission|logo|attribution)$/.test(o))) return { group: null, reason: rejectReason || 'конфликт шаблонов', templates: pd.map((p) => p.key), other };
      const label = PD_LABEL[pick.key] || pick.orig || pick.key.toUpperCase().replace(/^PD-/, 'PD-');
      return { group: 'pd', license: label, templates: pd.map((p) => p.key), other };
    }
    return { group: null, reason: 'PD-шаблон только PD-because (без обоснования): ' + pd.map((p) => p.key).join(', '), templates: pd.map((p) => p.key), other };
  }
  if (cc0.length) {
    if (other.some((o) => /^(non-free|nonfree|fair|fairuse|copyright|copyrighted|permission|logo|attribution)$/.test(o))) return { group: null, reason: rejectReason || 'конфликт шаблонов', templates: cc0, other };
    return { group: 'cc0', license: 'CC0', templates: cc0, other };
  }
  if (sa.length) return { group: 'ccbysa', license: ccLabel([...new Set(sa)].sort().reverse()[0], 'ccbysa'), templates: sa, other };
  if (by.length) return { group: 'ccby', license: ccLabel([...new Set(by)].sort().reverse()[0], 'ccby'), templates: by, other };
  return { group: null, reason: other.length ? 'нет свободного шаблона (' + [...new Set(other)].slice(0, 3).join(', ') + ')' : 'шаблон лицензии не найден', templates: [], other };
}

// ---------- очистка HTML из метаданных ----------
function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}
function stripHtml(html) {
  if (!html) return '';
  let s = String(html)
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  s = decodeEntities(s).replace(/\s+/g, ' ').trim();
  return s.slice(0, 200);
}

function cleanWiki(s) {
  let t = String(s || '');
  for (let k = 0; k < 4; k++) t = t.replace(/\{\{[^{}]*\|([^{}]*)\}\}/g, '$1').replace(/\{\{[^{}|]*\}\}/g, ' ');
  t = t.replace(/\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1');
  t = t.replace(/\[(https?:\/\/[^\s\]]+)\s+([^\]]+)\]/g, '$2').replace(/\[(https?:\/\/[^\s\]]+)\]/g, '$1');
  return stripHtml(t).replace(/\s+/g, ' ').trim();
}

// Приводит автора из метаданных/wikitext к человекочитаемому виду; пустое/«Own work» → ''.
function normalizeAuthor(raw) {
  let a = cleanWiki(raw);
  a = a.replace(/^No machine-readable author provided\.?\s*(.+?)\s+assumed.*$/i, '$1');
  a = a.replace(/^Own work\b[\s,.;:–-]*/i, '').replace(/^own work\b[\s,.;:–-]*/i, '');
  a = a.replace(/\s*\(?\s*https?:\/\/[^\s)]+\s*\)?/g, ' ').replace(/\s+/g, ' ').trim(); // URL внутри авторства убираем
  if (/^see (file|image) history/i.test(a)) a = 'см. историю правок файла на Wikimedia Commons';
  if (/^(own work|self-made|не указан|unknown)$/i.test(a)) a = '';
  return a.slice(0, 170).trim();
}

const wikitext = (page) => {
  const rev = page.revisions && page.revisions[0];
  if (!rev || !rev.slots || !rev.slots.main) return '';
  return rev.slots.main['*'] ?? rev.slots.main.content ?? '';
};

const wikiUrl = (title) => 'https://commons.wikimedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':');

// ---------- основной проход ----------
const catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
let entries = catalog.entries;
if (ONLY) entries = entries.filter((e) => ONLY.has(e.id));
for (const e of entries) {
  if (!e.id || !e.culture || !e.commons) throw new Error('Некорректная запись каталога: ' + JSON.stringify(e));
}
const idSeen = new Set();
for (const e of catalog.entries) { if (idSeen.has(e.id)) throw new Error('Дублирующийся id в каталоге: ' + e.id); idSeen.add(e.id); }

const titles = [...new Set(entries.map((e) => e.commons))];
const info = new Map(); // requested title -> { page, finalTitle }
for (let i = 0; i < titles.length; i += BATCH) {
  const chunk = titles.slice(i, i + BATCH);
  const j = await api({
    action: 'query', redirects: '1',
    titles: chunk.join('|'),
    prop: 'imageinfo|revisions', iiprop: 'url|size|mime|extmetadata',
    iiextmetadatafilter: 'LicenseShortName|License|Artist|Credit|ObjectName|Restriction|UsageTerms',
    rvprop: 'content', rvslots: 'main',
  });
  const map = new Map();
  for (const n of j.query?.normalized || []) map.set(n.from, n.to);
  const redir = new Map();
  for (const r of j.query?.redirects || []) redir.set(r.from, r.to);
  const resolve = (t) => { let x = map.get(t) || t; if (redir.has(x)) x = redir.get(x); return x; };
  const pages = new Map();
  for (const p of j.query?.pages || []) pages.set(p.title, p);
  for (const t of chunk) info.set(t, pages.get(resolve(t)) || null);
  process.stderr.write(`\rAPI ${Math.min(i + BATCH, titles.length)}/${titles.length}`);
  await sleep(180);
}
process.stderr.write('\n');

const results = [];
const skipped = [];
for (const e of entries) {
  const page = info.get(e.commons);
  const fail = (reason) => skipped.push({ id: e.id, culture: e.culture, commons: e.commons, reason });
  if (!page) { fail('страница не найдена'); continue; }
  if (page.missing) { fail('файл отсутствует на Commons'); continue; }
  const ii = page.imageinfo && page.imageinfo[0];
  if (!ii) { fail('нет imageinfo'); continue; }
  if (ii.mime !== 'image/svg+xml') { fail('не SVG: ' + ii.mime); continue; }
  if (/logo/i.test(page.title)) { fail('логотип'); continue; }
  const wt = wikitext(page);
  const lic = classifyLicense(wt);
  if (!lic.group) { fail(lic.reason); continue; }
  const meta = ii.extmetadata || {};
  const val = (k) => (meta[k] && meta[k].value != null ? String(meta[k].value) : '');
  const wtAuthor = (() => {
    const m = wt.slice(0, 4000).match(/\|[ \t]*(?:author|artist)[ \t]*=[ \t]*([^\n]*?)[ \t]*(?=\n|\}\})/i);
    if (m && m[1] && m[1].trim()) return m[1];
    // многострочный author= (например, с <br/> или несколькими строками {{...}})
    const m2 = wt.slice(0, 4000).match(/\|[ \t]*(?:author|artist)[ \t]*=[ \t]*\n((?:[^\n]*\n)+?)(?=[ \t]*\|)/i);
    return m2 ? m2[1] : '';
  })();
  let author = normalizeAuthor(val('Artist'));
  if (!author) author = normalizeAuthor(wtAuthor);
  if (!author) author = normalizeAuthor(val('Credit'));
  // страховка от мусора из wikitext (строки других параметров шаблона)
  if (/^[|]/.test(author) || /^[A-Za-z]+=/.test(author)) author = '';
  author = author.replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
  if (!author) author = 'автор не указан (Wikimedia Commons)';
  const url = String(ii.url || '').split('?')[0];
  if (!/^https:\/\/upload\.wikimedia\.org\//.test(url)) { fail('неожиданный URL файла: ' + url); continue; }
  const size = ii.size || 0;
  if (size <= 0) { fail('пустой файл'); continue; }
  if (size > MAX_SVG_BYTES || size > HARD_MAX_BYTES) {
    fail(`слишком большой (${Math.round(size / 1024)} КБ > ${Math.round(MAX_SVG_BYTES / 1024)} КБ)`);
    // подчищаем ранее скачанную копию, если она есть
    if (!DRY) { try { fs.unlinkSync(path.join(OUT_DIR, e.culture, e.id + '.svg')); } catch { /* нет файла */ } }
    continue;
  }
  results.push({ e, page, ii, url, size, lic, author, title: page.title });
}

// Скачивание
const downloaded = [];
for (const r of results) {
  const { e, ii, url, size, lic, author, title } = r;
  const rel = `heraldry/${e.culture}/${e.id}.svg`;
  const abs = path.join(OUT_DIR, e.culture, e.id + '.svg');
  if (DRY) { downloaded.push({ ...r, rel }); continue; }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  if (!FORCE && fs.existsSync(abs) && fs.statSync(abs).size > 20) {
    const sz = fs.statSync(abs).size;
    if (sz > MAX_SVG_BYTES) { try { fs.unlinkSync(abs); } catch { /* ignore */ } }
    else { downloaded.push({ ...r, rel, actualSize: sz }); continue; }
  }
  let ok = false; let lastErr = '';
  for (let attempt = 0; attempt < 4 && !ok; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 20) throw new Error('пустой ответ');
      const head = buf.subarray(0, 4000).toString('utf8');
      if (!/<svg[\s>]/i.test(head)) throw new Error('не похоже на SVG');
      const tmp = abs + '.part';
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, abs);
      ok = true;
    } catch (err) {
      lastErr = err.message;
      await sleep(900 * (attempt + 1));
    }
  }
  if (ok) downloaded.push({ ...r, rel, actualSize: fs.statSync(abs).size });
  else skipped.push({ id: e.id, culture: e.culture, commons: e.commons, reason: 'ошибка скачивания: ' + lastErr });
  await sleep(120);
}

// ---------- index.json + CREDITS.md ----------
const records = downloaded
  .map(({ e, title, author, lic, rel, actualSize }) => ({
    id: e.id,
    file: rel,
    titleRu: e.titleRu || e.stateRu,
    author,
    sourceUrl: wikiUrl(title),
    license: lic.license,
    licenseGroup: lic.group,
    downloadedAt: DOWNLOADED_AT,
    culture: e.culture,
    stateRu: e.stateRu,
    from: e.from ?? null,
    to: e.to ?? null,
    kind: e.kind,
    sizeKb: Math.round(actualSize / 102.4) / 10,
    heavy: actualSize > 300 * 1024,
    _bytes: actualSize,
  }))
  .sort((a, b) => a.culture.localeCompare(b.culture) || a.id.localeCompare(b.id));

const esc = (s) => String(s).replace(/\|/g, '/').replace(/\n/g, ' ').trim();
const rowOf = (r) =>
  `| ${r.file} | ${esc(r.titleRu)} | ${esc(r.author)} | ${r.sourceUrl} | ${esc(r.license)} | ${r.downloadedAt} | нет |`;

function buildCredits(list, skipped) {
  const pdcc0 = list.filter((r) => r.licenseGroup === 'pd' || r.licenseGroup === 'cc0');
  const by = list.filter((r) => r.licenseGroup === 'ccby');
  const sa = list.filter((r) => r.licenseGroup === 'ccbysa');
  const totalKB = Math.round(list.reduce((s, r) => s + (r._bytes || 0), 0) / 1024);
  const cultures = new Set(list.map((r) => r.culture));
  const L = [];
  L.push('# Атрибуция библиотеки гербов (assets/heraldry)');
  L.push('');
  L.push('Библиотека собрана автоматически скриптом `tools/heraldry_fetch.mjs` из файлов Wikimedia Commons.');
  L.push('Лицензия каждого файла проверена через API Commons (шаблоны лицензий в wikitext страницы файла);');
  L.push('URL в колонке «Источник» ведёт на страницу файла, где указаны автор и условия лицензии.');
  L.push('');
  L.push(`- Файлов в библиотеке: **${list.length}** (SVG как есть, без изменений; PNG-превью 256×256 отсутствуют — в окружении сборки нет рендерера SVG).`);
  L.push(`- Культур: **${cultures.size}**; суммарный вес SVG: **${totalKB} КБ** (${(totalKB / 1024).toFixed(1)} МБ).`);
  L.push(`- Лицензии: PD — ${pdcc0.filter((r) => r.licenseGroup === 'pd').length}, CC0 — ${pdcc0.filter((r) => r.licenseGroup === 'cc0').length}, CC BY — ${by.length}, CC BY-SA — ${sa.length}.`);
  L.push(`- Дата скачивания всех файлов: ${DOWNLOADED_AT}.`);
  L.push('');
  L.push('## Как читать лицензии');
  L.push('');
  L.push('- **PD** (public domain, включая `PD-self`, `PD-old-100`, `PD-old`, `PD-US`, `PD-user-en`, `PD-Coa-Germany`, `PD-ineligible` и др.) — общественное достояние, атрибуция не обязательна, но указана по внутренней политике.');
  L.push('- **CC0** — отказ от прав (Creative Commons Zero).');
  L.push('- **CC BY** — требуется указание автора и лицензии; файлы используются без изменений.');
  L.push('- **CC BY-SA** — требуется указание автора и лицензии, производные — под той же лицензией. Такие файлы собраны в отдельном разделе «SA-файлы» ниже, хранятся без изменений и не смешиваются с процедурными гербами `src/ui/heraldry.js`.');
  L.push('- Белый список из RESEARCH.md 4.3 расширен только реально встретившимися свободными шаблонами: `PD-self`, `PD-user`, `PD-old-*`, `PD-US*`, `PD-Coa-Germany`, `PD-AustrianGov`, `PD-IrishGov`, `PD-UA-exempt`/`PD-RU-exempt`/др. PD-exempt (официальные символы), `PD-ineligible`, `PD-shape`, `PD-Turkey` и др. PD-шаблоны; `CC0`; `CC BY 3.0/2.5/2.0`; `CC BY-SA 3.0/2.5/4.0/2.0`. Шаблоны NC/ND, GFDL-only, non-free и «Attribution» без версии отклоняются.');
  L.push('- PD-exempt (официальные государственные символы) означает отсутствие авторского права по закону соответствующей страны; отдельные не-копирайтные ограничения на использование официальной символики (Non-copyright restrictions) могут действовать — см. RESEARCH.md 4.4.');
  L.push('- Файлы, у которых в шаблоне лицензии указан только GFDL без CC/PD, в библиотеку не включены.');
  L.push('- «Изменения: нет» — файл сохранён байт-в-байт; переименовано только имя файла (`<культура>/<id>.svg`).');
  L.push('');
  L.push('## Не вошедшие в библиотеку файлы (кандидаты из каталога, отклонённые при проверке)');
  L.push('');
  const sk = skipped || [];
  if (!sk.length) L.push('_Таких файлов нет._');
  else {
    L.push('Файлы из `tools/heraldry_catalog.json`, не прошедшие проверку лицензии/размера или отсутствующие на Commons (в игру НЕ попали, только для прозрачности отбора):');
    L.push('');
    for (const s of sk) L.push(`- \`${s.culture}/${s.id}\` — ${s.commons.replace(/^File:/, '')} — ${s.reason}`);
  }
  L.push('');
  L.push('PNG-превью 256×256 не создавались: в окружении сборки нет рендерера SVG (rsvg-convert / inkscape / ImageMagick); при необходимости их можно догенерировать позже.');
  L.push('');
  L.push('## PD и CC0 — общественное достояние');
  L.push('');
  L.push('| Файл в игре | Название герба | Автор / правообладатель | Источник (URL страницы файла) | Лицензия | Дата скачивания | Изменения |');
  L.push('|---|---|---|---|---|---|---|');
  for (const r of pdcc0) L.push(rowOf(r));
  L.push('');
  L.push('## CC BY — с указанием автора');
  L.push('');
  if (by.length === 0) L.push('_Файлов под CC BY нет._');
  else {
    L.push('| Файл в игре | Название герба | Автор / правообладатель | Источник (URL страницы файла) | Лицензия | Дата скачивания | Изменения |');
    L.push('|---|---|---|---|---|---|---|');
    for (const r of by) L.push(rowOf(r));
  }
  L.push('');
  L.push('## SA-файлы — CC BY-SA (отдельный подсписок, не смешивать с процедурными гербами)');
  L.push('');
  L.push('Использование: только как отдельные изображения без перерисовки и изменений; при распространении — та же лицензия CC BY-SA и указание автора.');
  L.push('');
  if (sa.length === 0) L.push('_Файлов под CC BY-SA нет._');
  else {
    L.push('| Файл в игре | Название герба | Автор / правообладатель | Источник (URL страницы файла) | Лицензия | Дата скачивания | Изменения |');
    L.push('|---|---|---|---|---|---|---|');
    for (const r of sa) L.push(rowOf(r));
  }
  L.push('');
  return L.join('\n');
}

if (!DRY) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // чистим записи о файлах, которых больше нет на диске
  const onDisk = records.filter((r) => { try { return fs.statSync(path.join(OUT_DIR, r.file.slice('heraldry/'.length))).size > 20; } catch { return false; } });
  // подчищаем осиротевшие SVG (например, после переноса культуры), не описанные текущими записями
  const keep = new Set(onDisk.map((r) => r.file.slice('heraldry/'.length)));
  for (const d of fs.readdirSync(OUT_DIR, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    for (const f of fs.readdirSync(path.join(OUT_DIR, d.name))) {
      const rel = `${d.name}/${f}`;
      if (/\.svg$/i.test(f) && !keep.has(rel)) { fs.unlinkSync(path.join(OUT_DIR, d.name, f)); console.log('удалён осиротевший файл:', 'heraldry/' + rel); }
    }
    if (fs.readdirSync(path.join(OUT_DIR, d.name)).length === 0) fs.rmdirSync(path.join(OUT_DIR, d.name));
  }
  fs.writeFileSync(path.join(OUT_DIR, 'index.json'), JSON.stringify(onDisk.map(({ _bytes, ...r }) => r), null, 1) + '\n');
  // credits.json — тот же список в компактном виде для экрана благодарностей (задача 16, UI)
  const credits = onDisk.map((r) => ({
    id: r.id, file: r.file, titleRu: r.titleRu, author: r.author, license: r.license, licenseGroup: r.licenseGroup,
    sourceUrl: r.sourceUrl, culture: r.culture, stateRu: r.stateRu, from: r.from, to: r.to,
  }));
  fs.writeFileSync(path.join(OUT_DIR, 'credits.json'), JSON.stringify(credits, null, 1) + '\n');
  // coverage.json — какие культуры NAME_POOLS покрыты (id файлов), каких нет; сводка по лицензиям
  const { NAME_POOLS } = await import('../src/config/cultures.js');
  const ALL_CULTURES = Object.keys(NAME_POOLS);
  const covered = {}; for (const r of onDisk) (covered[r.culture] = covered[r.culture] || []).push(r.id);
  fs.writeFileSync(path.join(OUT_DIR, 'coverage.json'), JSON.stringify({
    note: 'Сгенерировано tools/heraldry_fetch.mjs. Ключи — культуры из src/config/cultures.js (NAME_POOLS).',
    covered, missing: ALL_CULTURES.filter((k) => !covered[k]),
  }, null, 1) + '\n');
  fs.writeFileSync(path.join(OUT_DIR, 'CREDITS.md'), buildCredits(onDisk, skipped));
  const groups = { pd: 0, cc0: 0, ccby: 0, ccbysa: 0 };
  for (const r of onDisk) groups[r.licenseGroup]++;
  const bytes = onDisk.reduce((s, r) => s + r._bytes, 0);
  console.log(`OK: ${onDisk.length} файлов, ${new Set(onDisk.map((r) => r.culture)).size} культур, ${(bytes / 1024 / 1024).toFixed(2)} МБ`);
  console.log(`Лицензии: PD ${groups.pd}, CC0 ${groups.cc0}, CC BY ${groups.ccby}, CC BY-SA ${groups.ccbysa}; пропущено ${skipped.length}`);
} else {
  console.log(`DRY: прошло проверку ${downloaded.length}, пропущено ${skipped.length}`);
}
if (skipped.length) {
  const byReason = {};
  for (const s of skipped) { const k = s.reason.replace(/\(.*?\)/, '(...)').replace(/: .*/, ': ...'); (byReason[k] = byReason[k] || []).push(s); }
  console.log('--- пропуски ---');
  for (const [k, arr] of Object.entries(byReason)) {
    console.log(`[${arr.length}] ${k}`);
    for (const s of arr.slice(0, 40)) console.log(`   ${s.culture}/${s.id} — ${s.commons.replace('File:', '')}${arr.length <= 40 ? '' : ''}`);
    if (arr.length > 40) console.log(`   ... ещё ${arr.length - 40}`);
  }
  if (args.includes('--verbose')) for (const s of skipped) console.log(`  ! ${s.id}: ${s.commons} — ${s.reason}`);
}
