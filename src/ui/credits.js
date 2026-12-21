// Задача 16: экран благодарностей и атрибуции библиотеки гербов (assets/heraldry/credits.json).
// Вход: настройки → «О игре и благодарности» и книга правил (Р3); модалка самодостаточна.
// Чистые функции (сводка, группировка, поиск) работают в Node; загрузка credits.json — в браузере/по fetch.
import { h, openModal } from './dom.js';
import { HERALDRY_LICENSE_GROUPS, normalizeHeraldryName } from './heraldryLibrary.js';
import * as content from '../config/content.js';

export const HERALDRY_CREDITS_URL = 'assets/heraldry/credits.json';

// Обязательства по группам лицензий (по CREDITS.md; PD/CC0 — атрибуция не обязательна, но показана).
export const HERALDRY_GROUP_NOTES = {
  pd: 'Общественное достояние (public domain): авторские права истекли, исключены законом или переданы в общественное достояние. Указываем источник и автора для полноты.',
  cc0: 'CC0: автор отказался от прав (Creative Commons Zero). Атрибуция не требуется, указываем источник.',
  ccby: 'CC BY: требуется указание автора и лицензии. Файлы используются без изменений.',
  ccbysa: 'CC BY-SA: требуется указание автора и лицензии; производные работы распространяются под той же лицензией. Файлы используются без изменений и собраны в отдельном каталоге.',
};
// Порядок показа групп: сначала требующие атрибуции, затем остальные.
export const HERALDRY_GROUP_ORDER = ['ccbysa', 'ccby', 'cc0', 'pd'];

/** Приводит credits.json к массиву записей (или null). */
export function normalizeHeraldryCredits(data) {
  const raw = Array.isArray(data) ? data : (data && Array.isArray(data.records) ? data.records : null);
  if (!raw) return null;
  const out = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) continue;
    if (typeof r.author !== 'string' || !r.author || typeof r.license !== 'string' || !r.license) continue;
    out.push({
      id: r.id,
      file: typeof r.file === 'string' ? r.file : '',
      titleRu: typeof r.titleRu === 'string' ? r.titleRu : r.stateRu || r.id,
      author: r.author,
      license: r.license,
      licenseGroup: r.licenseGroup || 'pd',
      sourceUrl: typeof r.sourceUrl === 'string' ? r.sourceUrl : '',
      culture: typeof r.culture === 'string' ? r.culture : '',
      stateRu: typeof r.stateRu === 'string' ? r.stateRu : '',
      from: Number.isFinite(r.from) ? r.from : null,
      to: Number.isFinite(r.to) ? r.to : null,
    });
  }
  return out;
}

/** Группировка по лицензиям для экрана: [{ group, label, note, records }] в порядке HERALDRY_GROUP_ORDER. */
export function groupHeraldryCredits(records) {
  if (!Array.isArray(records) || !records.length) return [];
  const by = new Map();
  for (const r of records) {
    const g = HERALDRY_LICENSE_GROUPS[r.licenseGroup] ? r.licenseGroup : 'pd';
    if (!by.has(g)) by.set(g, []);
    by.get(g).push(r);
  }
  const order = [...HERALDRY_GROUP_ORDER.filter((g) => by.has(g)), ...[...by.keys()].filter((g) => !HERALDRY_GROUP_ORDER.includes(g))];
  return order.map((g) => ({
    group: g,
    label: HERALDRY_LICENSE_GROUPS[g] || g,
    note: HERALDRY_GROUP_NOTES[g] || '',
    records: by.get(g).slice().sort((a, b) => a.titleRu.localeCompare(b.titleRu, 'ru') || a.id.localeCompare(b.id)),
  }));
}

/** Краткая сводка: всего записей, культур, лицензий, файлов. */
export function summarizeHeraldryCredits(records) {
  const list = Array.isArray(records) ? records : [];
  const groups = {};
  const cultures = new Set();
  const licenses = new Set();
  for (const r of list) {
    const g = HERALDRY_LICENSE_GROUPS[r.licenseGroup] ? r.licenseGroup : 'pd';
    groups[g] = (groups[g] || 0) + 1;
    if (r.culture) cultures.add(r.culture);
    if (r.license) licenses.add(r.license);
  }
  return { total: list.length, cultures: cultures.size, licenses: licenses.size, groups };
}

// Запрос-название группы лицензий («CC BY-SA», «CC BY», «CC0», «PD», «общественное достояние») фильтрует по группе.
const GROUP_QUERIES = {
  'cc by-sa': 'ccbysa', 'cc by sa': 'ccbysa', ccbysa: 'ccbysa', 'cc-by-sa': 'ccbysa',
  'cc by': 'ccby', ccby: 'ccby', 'cc-by': 'ccby',
  cc0: 'cc0',
  'общественное достояние': 'pd', 'public domain': 'pd',
};

/** Поиск по автору, названию, лицензии, культуре (пустой запрос — все записи). */
export function filterHeraldryCredits(records, query) {
  const list = Array.isArray(records) ? records : [];
  const qRaw = String(query ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!qRaw) return list.slice();
  const gq = GROUP_QUERIES[qRaw];
  if (gq && qRaw !== 'pd') return list.filter((r) => (HERALDRY_LICENSE_GROUPS[r.licenseGroup] ? r.licenseGroup : 'pd') === gq);
  const q = normalizeHeraldryName(query);
  if (!q) return list.slice();
  const words = q.split(' ').filter(Boolean);
  return list.filter((r) => {
    const hay = normalizeHeraldryName([r.titleRu, r.stateRu, r.author, r.license, r.culture, r.id].join(' '));
    return words.every((w) => hay.includes(w));
  });
}

// ------------------------------------------------------------------ загрузка
let cachedCredits = null;
let creditsPromise = null;

export function getHeraldryCredits() { return cachedCredits; }
export function clearHeraldryCredits() { cachedCredits = null; creditsPromise = null; }

/** Загрузить credits.json один раз. При ошибке/отсутствии — null (экран покажет только текст об игре). */
export function loadHeraldryCredits(opts = {}) {
  if (cachedCredits) return Promise.resolve(cachedCredits);
  if (creditsPromise) return creditsPromise;
  const f = typeof opts.fetch === 'function' ? opts.fetch : (typeof fetch === 'function' ? fetch : null);
  if (!f) return Promise.resolve(null);
  const url = opts.url || HERALDRY_CREDITS_URL;
  creditsPromise = Promise.resolve()
    .then(() => f(url))
    .then((r) => {
      if (!r || r.ok === false) return null;
      return typeof r.json === 'function' ? r.json() : r;
    })
    .then((data) => {
      const arr = normalizeHeraldryCredits(data);
      if (!arr || !arr.length) return null;
      cachedCredits = arr;
      return arr;
    })
    .catch(() => null)
    .finally(() => { creditsPromise = null; });
  return creditsPromise;
}

export function setHeraldryCredits(data) {
  cachedCredits = data == null ? null : normalizeHeraldryCredits(data);
  if (cachedCredits && !cachedCredits.length) cachedCredits = null;
  return cachedCredits;
}

// ------------------------------------------------------------------ интерфейс
function creditRow(r) {
  const label = r.titleRu || r.stateRu || r.id;
  const link = r.sourceUrl
    ? h('a', { class: 'credits-link', href: r.sourceUrl, target: '_blank', rel: 'noopener noreferrer', text: label })
    : h('span', { text: label });
  return h('li', { class: 'credits-row' },
    link,
    h('span', { class: 'credits-meta small muted', text: ` — ${r.author}, ${r.license}` }));
}

/** Тело экрана благодарностей (без загрузки): игра + библиотека гербов. */
export function renderCreditsBody(records, opts = {}) {
  const version = opts.version || content.APP_VERSION || '1.2.0';
  const body = h('div', { class: 'credits-box' });

  body.appendChild(h('div', { class: 'credits-about' },
    h('div', { class: 'credits-title', text: 'World Soup — симулятор мира в кастрюле' }),
    h('div', { class: 'small muted', text: `Версия ${version}. Игра, движок, карты и интерфейс сделаны командой проекта.` })));

  const list = Array.isArray(records) ? records : [];
  if (!list.length) {
    body.appendChild(h('div', { class: 'empty-list', text: 'Библиотека гербов ещё не загружена: гербы рисуются процедурно. Список авторов появится, когда библиотека станет доступна.' }));
    return body;
  }

  const sum = summarizeHeraldryCredits(list);
  body.appendChild(h('div', { class: 'credits-section-title', text: 'Гербы государств и народов' }));
  body.appendChild(h('p', { class: 'small muted credits-intro', text:
    `Библиотека гербов (${sum.total} файлов, ${sum.cultures} культур) собрана из свободных изображений Wikimedia Commons. `
    + 'Файлы используются без изменений; лицензия и автор каждого файла указаны ниже, ссылка ведёт на страницу файла с условиями. '
    + 'PD — общественное достояние, CC0 — отказ от прав, CC BY — требуется указание автора и лицензии, CC BY-SA — требуется указание автора и лицензии, а производные работы распространяются под той же лицензией.' }));

  // Поиск по авторам/названиям/лицензиям.
  const search = h('input', { class: 'input credits-search', type: 'search', placeholder: 'Поиск: автор, государство, лицензия…', autocomplete: 'off', 'aria-label': 'Поиск по благодарностям' });
  const results = h('div', { class: 'credits-results' });
  const renderList = () => {
    results.innerHTML = '';
    const found = filterHeraldryCredits(list, search.value);
    if (!found.length) {
      results.appendChild(h('div', { class: 'empty-list', text: 'Ничего не найдено. Попробуйте имя автора или название государства.' }));
      return;
    }
    for (const g of groupHeraldryCredits(found)) {
      const det = h('details', { class: 'credits-group' },
        h('summary', {}, h('b', { text: g.label }), h('span', { class: 'small muted', text: ` — ${g.records.length} шт.` })),
        g.note ? h('div', { class: 'small muted credits-note', text: g.note }) : null,
        h('ul', { class: 'credits-list' }, ...g.records.map(creditRow)));
      if (search.value.trim()) det.open = true;
      det.dataset.group = g.group;
      results.appendChild(det);
    }
  };
  search.addEventListener('input', renderList);
  // При первом открытии раскрываем группы, требующие атрибуции (CC BY-SA, CC BY).
  renderList();
  for (const det of results.querySelectorAll('details.credits-group')) {
    if (det.dataset.group === 'ccbysa' || det.dataset.group === 'ccby') det.open = true;
  }
  body.append(search, results);
  body.appendChild(h('p', { class: 'small muted credits-foot', text:
    'Полный список атрибуции также лежит в файле assets/heraldry/CREDITS.md рядом с библиотекой гербов.' }));
  return body;
}

/**
 * Модалка «О игре и благодарности». Открывается сразу; список авторов подгружается из credits.json
 * (если не загружен) и заменяет заглушку. Никогда не бросает наружу.
 */
export function openCreditsModal() {
  const holder = h('div', { class: 'credits-holder' }, renderCreditsBody(getHeraldryCredits() || [], {}));
  const modal = openModal({
    title: '💛 О игре и благодарности',
    body: holder,
    wide: true,
    buttons: [{ label: 'Закрыть', class: 'btn-primary', onClick: () => true }],
  });
  if (!getHeraldryCredits()) {
    loadHeraldryCredits().then((recs) => {
      if (recs && holder.isConnected !== false) {
        holder.innerHTML = '';
        holder.appendChild(renderCreditsBody(recs, {}));
      }
    });
  }
  return modal;
}
