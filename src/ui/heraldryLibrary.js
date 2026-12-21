// Задача 16: локальная библиотека гербов (assets/heraldry/index.json + SVG).
// Выбор герба детерминирован: культура региона нации → государство региона, активное в году →
// годы действия герба → хеш id/имени нации. Нет культуры/записей/индекса — null (вызывающий
// код рисует процедурный герб). Чистые функции работают в Node; загрузка индекса — только в браузере.
import { resolveRegion } from '../core/leaderNames.js';

export const HERALDRY_BASE = 'assets/heraldry/';
export const HERALDRY_INDEX_URL = HERALDRY_BASE + 'index.json';

// Группы лицензий из index.json (licenseGroup) → подписи для интерфейса и экрана благодарностей.
export const HERALDRY_LICENSE_GROUPS = {
  pd: 'Общественное достояние',
  cc0: 'CC0',
  ccby: 'CC BY',
  ccbysa: 'CC BY-SA',
};

const FILE_RE = /^heraldry\/[a-z0-9_]+\/[a-z0-9_-]+\.svg$/i;

function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function isObj(v) { return v != null && typeof v === 'object'; }

// ------------------------------------------------------------------ индекс: кэш и загрузка
let cachedIndex = null;
let indexPromise = null;

/** Приводит сырые данные index.json к массиву валидных записей (или null). */
export function normalizeHeraldryIndex(data) {
  const raw = Array.isArray(data) ? data : (isObj(data) && Array.isArray(data.records) ? data.records : null);
  if (!raw) return null;
  const out = [];
  for (const e of raw) {
    if (!isObj(e)) continue;
    if (typeof e.id !== 'string' || !e.id) continue;
    if (typeof e.culture !== 'string' || !e.culture) continue;
    if (typeof e.file !== 'string' || !FILE_RE.test(e.file)) continue;
    out.push({
      ...e,
      from: Number.isFinite(e.from) ? e.from : null,
      to: Number.isFinite(e.to) ? e.to : null,
    });
  }
  return out;
}

/** Синхронный доступ к загруженному индексу (null, пока не загружен). */
export function getHeraldryIndex() {
  return cachedIndex;
}

/** Загрузить index.json один раз (single-flight). В Node без fetch вернёт null. Никогда не бросает. */
export function loadHeraldryIndex(opts = {}) {
  if (cachedIndex) return Promise.resolve(cachedIndex);
  if (indexPromise) return indexPromise;
  const f = typeof opts.fetch === 'function' ? opts.fetch : (typeof fetch === 'function' ? fetch : null);
  if (!f) return Promise.resolve(null);
  const url = opts.url || HERALDRY_INDEX_URL;
  indexPromise = Promise.resolve()
    .then(() => f(url))
    .then((r) => {
      if (!r || r.ok === false) return null;
      if (typeof r.json === 'function') return r.json();
      return r;
    })
    .then((data) => {
      const arr = normalizeHeraldryIndex(data);
      if (!arr || !arr.length) return null;
      cachedIndex = arr;
      return arr;
    })
    .catch(() => null)
    .finally(() => { indexPromise = null; });
  return indexPromise;
}

/** Задать индекс напрямую (тесты, предзагрузка). Возвращает нормализованный массив или null. */
export function setHeraldryIndex(data) {
  cachedIndex = data == null ? null : normalizeHeraldryIndex(data);
  if (cachedIndex && !cachedIndex.length) cachedIndex = null;
  return cachedIndex;
}

export function clearHeraldryIndex() {
  cachedIndex = null;
  indexPromise = null;
}

// ------------------------------------------------------------------ имена и годы
/** Нормализация названия государства: нижний регистр, без скобочных уточнений, только слова/числа. */
export function normalizeHeraldryName(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[–—−]/g, '-')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function nameTokens(s) {
  const n = normalizeHeraldryName(s);
  return n ? n.split(' ').filter(Boolean) : [];
}

// ------------------------------------------------------------------ сравнение названий государств
// Названия региона и записи библиотеки редко совпадают дословно («Греция» и «Греческая Республика»,
// «Россия» и «Российская Федерация», «Япония (Мэйдзи)» и «Японская империя»). Поэтому сравнение
// двухступенчатое:
//  1) строгое: все слова более короткого названия встречаются в более длинном («Чили» ⊂ «Республика
//     Чили», «Бруней» ⊂ «Бруней-Даруссалам»);
//  2) по основам слов (учитывает окончания, беглые и чередующиеся гласные, г/ж/к/ч/ц/ш/т/д), с двумя
//     ограничителями против ложных срабатываний:
//     - каждое слово каждого названия должно быть либо «покрыто» словом другого названия (по основе),
//       либо быть служебным/формой правления (STATE_FORM_WORDS / GENERIC_WORDS). Поэтому
//       «Германия» не совпадает с «Германская Демократическая Республика», а «Республика Корея» —
//       с «Корейская Народно-Демократическая Республика»: слова «демократическая»/«народно» не
//       служебные и ничем не покрыты;
//     - если в обоих названиях есть форма правления и они разные — это разные государства
//       («Графство Португалия» ≠ «Королевство Португалия», «Княжество Албания» ≠ «Албанская
//       Республика»).
const STATE_FORM_WORDS = [
  'республика', 'королевство', 'корона', 'империя', 'царство', 'княжество', 'герцогство', 'графство',
  'ханство', 'каганат', 'султанат', 'эмират', 'халифат', 'рейх', 'союз', 'федерация', 'конфедерация',
  'содружество', 'государство', 'правительство', 'доминион', 'самоуправление', 'автономия', 'территория',
  'колония', 'протекторат', 'эялет', 'бейлик', 'полис', 'деспотат',
];
// Служебные слова и неотличительные определения: их можно не «покрывать» словами другого названия
// («Греческая Республика» ≈ «Греция», «Украинская Советская Социалистическая Республика» ≈ «Украина»).
// «демократическая» сюда намеренно НЕ входит — она отличает ГДР от Германии и КНДР от Республики Корея.
const GENERIC_WORDS = new Set([
  ...STATE_FORM_WORDS, 'великое', 'независимое', 'объединенная', 'объединенное', 'федеративная',
  'советская', 'социалистическая', 'народная', 'народно', 'арабская', 'арабский', 'арабское',
  'исламская', 'исламский', 'исламское', 'и', 'об', 'в', 'на', 'де',
]);
const WORD_ENDINGS = [
  'ическая', 'ический', 'ическое', 'ические', 'ических', 'ической', 'ического',
  'еская', 'еский', 'еское', 'еские', 'еских', 'еской', 'еского', 'ескую',
  'ческая', 'ческий', 'ческое', 'ческие', 'ческих', 'ческой', 'ческого',
  'ская', 'ский', 'ское', 'ские', 'ских', 'ской', 'ского', 'скую',
  'кая', 'кий', 'кое', 'кие', 'ких', 'кой', 'кого', 'кую',
  'ая', 'яя', 'ое', 'ее', 'ые', 'ие', 'ых', 'их', 'ой', 'ей', 'ую', 'юю', 'ый', 'ий', 'ия', 'ие', 'ии', 'ию',
  'а', 'я', 'о', 'е', 'ы', 'и', 'у', 'ю', 'й', 'ь',
];
const CONSONANT_RE = /[бвгджзклмнпрстфхцчшщ]/;
const VOWEL_RE = /[аеёиоуыэюя]/;

/** Отсекает одно словообразовательное/падежное окончание (корень не короче 3 букв). */
function stripWordEnding(s) {
  for (const e of WORD_ENDINGS) {
    if (s.length - e.length >= 3 && s.endsWith(e)) return s.slice(0, -e.length);
  }
  return s;
}

/** Основа слова: окончание + конечные й/ь/и после согласной (отношения «россия → российская → росси»). */
function stemWord(w) {
  let s = stripWordEnding(w);
  if (s === w) return s;
  if (s.endsWith('й')) s = s.slice(0, -1);
  if (s.endsWith('ь')) s = s.slice(0, -1);
  if (s.length >= 4 && s.endsWith('и') && CONSONANT_RE.test(s[s.length - 2] || '')) s = s.slice(0, -1);
  return s;
}

/** Фонетический костяк: схлопывает чередования г/ж/з, к/ч/ц/т/д, х/ш/щ/с. */
function skeleton(s) {
  return s
    .replace(/[чктд]/g, 'ц')
    .replace(/[шщх]/g, 'с')
    .replace(/[жг]/g, 'з');
}

function withoutVowels(s) { return s.replace(/[аеёиоуыэюя]/g, ''); }

function dropOneVowel(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    if (VOWEL_RE.test(s[i])) out.push(s.slice(0, i) + s.slice(i + 1));
  }
  return out;
}

const STATE_FORM_STEMS = new Set(STATE_FORM_WORDS.map((w) => stemWord(w)));
const GENERIC_STEMS = new Set([...GENERIC_WORDS].map((w) => stemWord(w)));

function isGenericWord(t) {
  return GENERIC_WORDS.has(t) || GENERIC_STEMS.has(t) || STATE_FORM_STEMS.has(stemWord(t));
}

/** Совпадают ли два слова названия по основе (точное слово — тоже совпадение). */
function wordStemMatch(a, b) {
  if (a === b) return true;
  const sa = stemWord(a), sb = stemWord(b);
  // Одно слово без окончания, другое с длинным словообразовательным суффиксом
  // («Хиджаз» / «Хиджазское»): допустимо. Короткие окончания («Нигер» / «Нигерия» — 'ия')
  // отождествлять нельзя.
  const rawA = sa === a, rawB = sb === b;
  if (rawA !== rawB) {
    const stripped = rawA ? b.length - sb.length : a.length - sa.length;
    if (stripped < 3) return false;
  }
  if (sa.length < 3 || sb.length < 3) return false;
  if (sa === sb) return true;
  // Чередования согласных при равной длине: «грец»/«греч», «чех»/«чеш», «норвег»/«норвеж».
  if (sa.length === sb.length && skeleton(sa) === skeleton(sb)) return true;
  // Беглая гласная: «литв»/«литов», «венгр»/«венгер», «турц»/«турец» (обе основы не короче 4 букв).
  if (sa.length >= 4 && sb.length >= 4) {
    if (sa.length + 1 === sb.length && dropOneVowel(sb).includes(sa)) return true;
    if (sb.length + 1 === sa.length && dropOneVowel(sa).includes(sb)) return true;
  }
  // Чередование гласных в корне при равной длине и том же костяке согласных: «беларус»/«белорус».
  if (sa.length >= 5 && sa.length === sb.length) {
    const ca = skeleton(withoutVowels(sa)), cb = skeleton(withoutVowels(sb));
    if (ca.length >= 4 && ca === cb) return true;
  }
  return false;
}

function nameStateForms(tokens) {
  const out = new Set();
  for (const t of tokens) {
    const st = stemWord(t);
    if (STATE_FORM_STEMS.has(t) || STATE_FORM_STEMS.has(st)) out.add(st);
  }
  return out;
}

function exactNamesMatch(ta, tb) {
  const [shortT, longT] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const longSet = new Set(longT);
  return shortT.every((t) => longSet.has(t));
}

function stemNamesMatch(ta, tb) {
  const fa = nameStateForms(ta), fb = nameStateForms(tb);
  if (fa.size && fb.size) {
    if (fa.size !== fb.size) return false;
    for (const x of fa) if (!fb.has(x)) return false;
  }
  const covered = (src, dst) => src.every((t) => isGenericWord(t) || dst.some((u) => wordStemMatch(t, u)));
  return covered(ta, tb) && covered(tb, ta);
}

/**
 * Совпадают ли названия государств (региона и записи библиотеки). Учитывает скобочные уточнения
 * («Бруней (султанат)» → «бруней»), краткие формы («Чили» ⊂ «Республика Чили») и словоизменение
 * («Греция» ≈ «Греческая Республика», «Россия» ≈ «Российская Федерация», «Япония (Мэйдзи)» ≈
 * «Японская империя»). Не отождествляет разные государства: «Германия» ≉ «Германская
 * Демократическая Республика», «Республика Корея» ≉ «Корейская Народно-Демократическая
 * Республика», «Графство Португалия» ≉ «Королевство Португалия», «Нигер» ≉ «Нигерия»,
 * «Латвия» ≉ «Литовская Республика», «Словения» ≉ «Словацкая Республика».
 */
export function heraldryStateNamesMatch(a, b) {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return false;
  return exactNamesMatch(ta, tb) || stemNamesMatch(ta, tb);
}

/** Действует ли герб в году year (from/to включительно; null — без границы). */
export function recordActiveInYear(rec, year) {
  if (!rec || !Number.isFinite(year)) return true;
  const from = Number.isFinite(rec.from) ? rec.from : -Infinity;
  const to = Number.isFinite(rec.to) ? rec.to : Infinity;
  return year >= from && year <= to;
}

/** Активное государство региона в году (по from/to из реестра). */
export function activeRegionState(states, year) {
  if (!Array.isArray(states) || !Number.isFinite(year)) return null;
  return states.find((s) => s && Number.isFinite(s.from) && Number.isFinite(s.to) && year >= s.from && year <= s.to) || null;
}

// ------------------------------------------------------------------ выбор записи
function compareRecords(a, b) {
  const fa = Number.isFinite(a.from) ? a.from : -Infinity, fb = Number.isFinite(b.from) ? b.from : -Infinity;
  if (fa !== fb) return fa - fb;
  const ta = Number.isFinite(a.to) ? a.to : Infinity, tb = Number.isFinite(b.to) ? b.to : Infinity;
  if (ta !== tb) return ta - tb;
  const c = String(a.culture || '').localeCompare(String(b.culture || ''));
  if (c) return c;
  return String(a.id || '').localeCompare(String(b.id || '')) || String(a.file || '').localeCompare(String(b.file || ''));
}

/**
 * Детерминированный выбор герба из индекса.
 * @param {Array|object} index — массив записей (или сырой index.json)
 * @param {{ culture?: string|null, states?: Array|null, stateRu?: string|null, year?: number|null, seed?: string|number }} opts
 * @returns {object|null} запись библиотеки или null
 */
export function pickHeraldryRecord(index, opts = {}) {
  if (!isObj(opts)) return null;
  const list = Array.isArray(index) ? index : normalizeHeraldryIndex(index);
  if (!list || !list.length) return null;
  const culture = typeof opts.culture === 'string' && opts.culture ? opts.culture : null;
  if (!culture) return null;
  let cands = list.filter((e) => e && e.culture === culture && typeof e.file === 'string' && FILE_RE.test(e.file));
  if (!cands.length) return null;
  const year = Number.isFinite(opts.year) ? opts.year : null;

  // 1) Государство региона, активное в году (или явно переданное stateRu).
  let stateRu = typeof opts.stateRu === 'string' && opts.stateRu ? opts.stateRu : null;
  if (!stateRu && Array.isArray(opts.states) && year != null) {
    const st = activeRegionState(opts.states, year);
    if (st && st.ru) stateRu = st.ru;
  }
  if (stateRu) {
    const m = cands.filter((e) => heraldryStateNamesMatch(stateRu, e.stateRu));
    if (m.length) cands = m;
  }

  // 2) Годы действия: если в этот год ничего не действует — не отбрасываем культуру/государство целиком.
  if (year != null) {
    const inYear = cands.filter((e) => recordActiveInYear(e, year));
    if (inYear.length) cands = inYear;
  }

  cands = cands.slice().sort(compareRecords);
  let h;
  if (typeof opts.seed === 'number' && Number.isFinite(opts.seed)) h = Math.abs(Math.trunc(opts.seed)) >>> 0;
  else {
    const seedStr = opts.seed != null ? String(opts.seed) : [opts.nationId ?? '', opts.nationName ?? '', culture].join('|');
    h = hashStr(seedStr);
  }
  return cands[h % cands.length] || null;
}

// ------------------------------------------------------------------ контекст нации
/** Культура/государства/год нации: { culture, states, year, regionId }. Никогда не бросает. */
export function heraldryContext(world, nation, opts = {}) {
  const year = Number.isFinite(opts.year) ? opts.year : (world && Number.isFinite(world.turnNumber) ? world.turnNumber : null);
  let res = null;
  try { res = world && nation ? resolveRegion(world, nation, {}) : null; } catch { res = null; }
  const culture = (res && res.culture) || (nation && nation.leader && nation.leader.culture) || null;
  const states = res && res.region && Array.isArray(res.region.states) ? res.region.states : null;
  const regionId = (res && res.regionId) || (nation && nation.leader && nation.leader.regionId) || (nation && nation.regionId) || null;
  return { culture, states, year, regionId };
}

/**
 * Герб библиотеки для нации (или null → процедурный герб). Мир может отсутствовать (тогда только
 * сохранённые leader.culture/regionId нации). Племена библиотеку не используют.
 */
export function pickHeraldryForNation(world, nation, opts = {}) {
  const index = opts.index || cachedIndex;
  if (!index || !index.length || !isObj(nation) || nation.isTribe) return null;
  const ctx = heraldryContext(world, nation, opts);
  if (!ctx.culture) return null;
  const seed = opts.seed != null ? opts.seed : `${nation.id ?? ''}|${nation.name ?? ''}`;
  return pickHeraldryRecord(index, { culture: ctx.culture, states: ctx.states, year: ctx.year, seed });
}

// ------------------------------------------------------------------ URL и подписи
/** URL файла герба относительно корня игры (record.file уже начинается с «heraldry/…»); null для небезопасного пути. */
export function heraldryFileUrl(rec) {
  if (!isObj(rec) || typeof rec.file !== 'string' || !FILE_RE.test(rec.file)) return null;
  return 'assets/' + rec.file;
}

/** Подпись авторства для подсказки и экрана благодарностей. */
export function heraldryRecordCaption(rec) {
  if (!isObj(rec)) return '';
  const parts = [];
  if (rec.titleRu) parts.push(rec.titleRu);
  const who = [rec.author, rec.license].filter(Boolean).join(', ');
  if (who) parts.push(who);
  return parts.join(' — ');
}

/** Название группы лицензии (pd/ccby/ccbysa/cc0) для экрана благодарностей. */
export function heraldryLicenseLabel(group, fallback = '') {
  return HERALDRY_LICENSE_GROUPS[group] || fallback || String(group || '');
}
