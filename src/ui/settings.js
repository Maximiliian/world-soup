// Содержимое окна настроек: вкладки «Колода», «Черты», «Механика», «Интерфейс», рецепты супа и сброс по умолчанию.
import { BALANCE, DEFAULT_SETTINGS } from '../config/balance.js';
import { CARDS, TRAITS } from '../config/content.js';
import { h, setTooltipsEnabled, toast } from './dom.js';
import { downloadJSON, readJSONFile, pickFile } from '../core/save.js';
import { T } from '../config/strings.js';

function sliderRow(labelText, value, { min = 0, max = 100, step = 1, fmt = (v) => String(v), onInput, title = '' } = {}) {
  const range = h('input', { type: 'range', min, max, step, value: String(value), title });
  const out = h('output', { text: fmt(value) });
  range.addEventListener('input', () => {
    const v = Number(range.value);
    out.textContent = fmt(v);
    onInput(v);
  });
  return h('div', { class: 'slider-row' }, h('label', { text: labelText, title }), range, out);
}

function checkRow(labelText, checked, onInput, title = '') {
  const chk = h('input', { type: 'checkbox', checked: !!checked });
  chk.addEventListener('change', () => onInput(chk.checked));
  const lbl = h('label', { class: 'check', title }, chk, ' ' + labelText);
  return h('div', { class: 'slider-row', style: { gridTemplateColumns: '1fr' } }, lbl);
}

function section(title) {
  return h('div', { class: 'section-title', text: title });
}

const SETTINGS_TABS = [
  { id: 'deck', label: 'Колода' },
  { id: 'traits', label: 'Черты' },
  { id: 'mech', label: 'Механика' },
  { id: 'ui', label: 'Интерфейс' },
];

// ------------------------------------------------------------ тема / карта / слои (п. 75, 76, 82, 106, 89)
const THEME_OPTS = [
  { id: 'auto', ru: 'Как в системе' }, { id: 'light', ru: 'Светлая' }, { id: 'dark', ru: 'Тёмная' },
];
const MAP_STYLE_OPTS = [
  { id: 'atlas', ru: 'Атлас' }, { id: 'parchment', ru: 'Пергамент' }, { id: 'night', ru: 'Ночь' },
  { id: 'political', ru: 'Политическая' }, { id: 'engraving', ru: 'Гравюра' },
];
const MAP_OVERLAY_OPTS = [
  { id: 'biomes', ru: 'Биомы', title: 'Природные зоны: границы и названия' },
  { id: 'spices', ru: 'Приправы', title: 'Тепловая карта ресурсов поверх карты' },
  { id: 'trade', ru: 'Торговые пути', title: 'Пунктирные дуги торговых путей' },
  { id: 'wonders', ru: 'Чудеса и столицы', title: 'Чудеса, столицы и форты' },
  { id: 'disease', ru: 'Болезни', title: 'Очаги эпидемий' },
];
export const SETTINGS_EXPORT_KIND = 'ws-settings';
function uiOf(s) { return s.ui || (s.ui = {}); }
function applyThemeNow(s) {
  if (typeof document === 'undefined') return;
  const pref = (s.video && s.video.theme) || 'auto';
  let dark = pref === 'dark';
  if (pref === 'auto') { try { dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches); } catch { dark = false; } }
  document.documentElement.classList.toggle('theme-dark', dark);
  document.documentElement.classList.toggle('theme-light', !dark);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
export function exportSettings(settings) {
  const d = DEFAULT_SETTINGS();
  const copy = JSON.parse(JSON.stringify(settings || d));
  downloadJSON(`world-soup-settings-${new Date().toISOString().slice(0, 10)}.json`, { kind: SETTINGS_EXPORT_KIND, version: 1, settings: copy });
}
// Импорт настроек: заменяет содержимое НА МЕСТЕ. Возвращает {ok, error?}.
export function importSettingsObject(settings, obj) {
  const raw = obj && obj.kind === SETTINGS_EXPORT_KIND ? obj.settings : (obj && obj.settings ? obj.settings : obj);
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Это не файл настроек World Soup.' };
  const d = DEFAULT_SETTINGS();
  for (const k of ['cards', 'traits', 'mechanics', 'audio', 'video', 'ui']) {
    const src = raw[k];
    if (!src || typeof src !== 'object') continue;
    const dst = settings[k] || (settings[k] = {});
    for (const key of Object.keys(dst)) delete dst[key];
    Object.assign(dst, d[k] || {}, src);
  }
  // Значения карт/черт — числа в диапазоне 0..100.
  for (const c of CARDS) settings.cards[c.id] = Math.max(0, Math.min(100, Number(settings.cards[c.id]) || 0));
  for (const t of TRAITS) settings.traits[t.id] = Math.max(0, Math.min(100, Number(settings.traits[t.id]) || 0));
  applyThemeNow(settings);
  applyMotionPreference(settings);
  return { ok: true };
}

// ------------------------------------------------------------ reduced motion (п. 124)
let _motionPref = 'auto';
const _motionMQ = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
if (_motionMQ) {
  const onChange = () => { try { applyMotionPreference({ video: { motion: _motionPref } }); } catch {} };
  if (_motionMQ.addEventListener) _motionMQ.addEventListener('change', onChange);
  else if (_motionMQ.addListener) _motionMQ.addListener(onChange);
}
export function motionReduced(settings) {
  const pref = (settings && settings.video && settings.video.motion) || _motionPref || 'auto';
  if (pref === 'on') return true;
  if (pref === 'off') return false;
  return !!(_motionMQ && _motionMQ.matches);
}
export function applyMotionPreference(settings) {
  _motionPref = (settings && settings.video && settings.video.motion) || 'auto';
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('reduce-motion', motionReduced({ video: { motion: _motionPref } }));
}
if (typeof document !== 'undefined') applyMotionPreference(null);

// ------------------------------------------------------------ рецепты супа (п. 67–68)
function presetList() {
  const list = Array.isArray(BALANCE.presets) ? BALANCE.presets : [];
  if (list.length) return list;
  // Запасной набор, если ядро ещё не отдало пресеты.
  const d = DEFAULT_SETTINGS();
  const on = { council_of_sages: 5, harvest_festival: 5 };
  return [
    { id: 'classic', ru: 'Классический', desc: 'Как сейчас: привычный баланс карт и черт.', cards: { ...d.cards, ...on }, traits: {}, mechanics: {} },
    { id: 'calm', ru: 'Спокойный суп', desc: 'Мало катастроф и расколов.', cards: { disaster: 1, split_regular: 3, split_small: 2, union: 8, expand_medium: 12, expand_large: 9 }, traits: { peaceful: 18, uniter: 14, divisive: 3, conqueror: 8 }, mechanics: { collapseCount: 1, disasterMin: 20, disasterMax: 120, destroyFortsChance: 0.2 } },
    { id: 'spicy', ru: 'Острый суп', desc: 'Много войн, расколов и катастроф.', cards: { disaster: 10, split_regular: 14, split_small: 10, expand_large: 12, expand_medium: 11 }, traits: { conqueror: 22, expansionist: 18, divisive: 18, zealous: 14, peaceful: 3 }, mechanics: { collapseCount: 4, disasterMin: 60, disasterMax: 320, destroyFortsChance: 0.55 } },
    { id: 'faith', ru: 'Эпоха веры', desc: 'Чаще религии, пророки и ревнители.', cards: { found_religion: 14, adopt_religion: 12, spread_religion: 16, age_unity: 5 }, traits: { zealous: 24, tolerant: 20, peaceful: 14 }, mechanics: { limitFounding: 10 } },
    { id: 'primitive', ru: 'Первобытный', desc: 'Племена, переселения и расколы.', cards: { new_tribe: 14, settle_tribe: 10, new_nation: 10, split_regular: 10, split_small: 8, union: 3 }, traits: { expansionist: 20, divisive: 16, conqueror: 12 }, mechanics: { tribalStart: true, migrationChance: 0.6, limitFounding: 3 } },
  ];
}

// Смешивает веса пресета в объект настроек НА МЕСТЕ (ссылки из main.js остаются валидными).
function mergeWeights(target, defaults, partial, knownIds) {
  // Сначала умолчания (включая новые ключи и карты/черты с весом 0 по умолчанию), затем частичные значения пресета.
  for (const k of Object.keys(defaults)) target[k] = defaults[k];
  for (const id of knownIds || []) if (!(id in target)) target[id] = defaults[id] ?? 0;
  for (const [k, v] of Object.entries(partial || {})) target[k] = v;
  return target;
}

export function applyPresetInPlace(settings, preset) {
  const d = DEFAULT_SETTINGS();
  const p = preset || {};
  mergeWeights(settings.cards, d.cards, p.cards, CARDS.map(c => c.id));
  mergeWeights(settings.traits, d.traits, p.traits, TRAITS.map(t => t.id));
  // Механика: пресет задаёт только свои ключи, остальные возвращаются к умолчанию (в т.ч. новые ключи ядра).
  for (const k of Object.keys(d.mechanics)) {
    if (k in (p.mechanics || {})) settings.mechanics[k] = p.mechanics[k];
    else settings.mechanics[k] = d.mechanics[k];
  }
  // Значения механики из пресета приводим к тем же типам, что и умолчания.
  for (const [k, v] of Object.entries(p.mechanics || {})) {
    if (typeof d.mechanics[k] === 'number' && typeof v !== 'number') settings.mechanics[k] = Number(v);
  }
}

function randInt(min, max) { return min + Math.floor(Math.random() * (max - min + 1)); }
function randStep(min, max, step) { const n = randInt(Math.round(min / step), Math.round(max / step)); return Number((n * step).toFixed(2)); }
function pickOne(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// «Случайный суп»: рандомизирует веса карт/черт и числовые правила. Возвращает описание «рецепта дня».
export function randomizeSoupInPlace(settings) {
  const d = DEFAULT_SETTINGS();
  for (const c of CARDS) if (!(c.id in settings.cards)) settings.cards[c.id] = d.cards[c.id] ?? 0;
  for (const k of Object.keys(settings.cards)) settings.cards[k] = 0;
  const rnd = BALANCE.soupRandom || { cardMax: 14, traitMax: 20 };
  const ageIds = CARDS.filter(c => c.kind === 'age').map(c => c.id);
  const chosenAge = Math.random() < 0.45 ? pickOne(ageIds) : null;
  let anyExpand = false;
  for (const c of CARDS) {
    if (!(c.id in settings.cards)) continue;
    let w;
    if (c.id === chosenAge) w = randInt(3, 7);
    else if (c.kind === 'age') w = Math.random() < 0.7 ? 0 : randInt(1, 3);
    else if (c.kind === 'expand') { w = randInt(2, rnd.cardMax || 14); anyExpand = anyExpand || w > 0; }
    else w = Math.random() < 0.22 ? 0 : randInt(1, rnd.cardMax || 14);
    settings.cards[c.id] = w;
  }
  if (!anyExpand) settings.cards.expand_small = randInt(3, 8);
  for (const t of TRAITS) {
    if (!(t.id in settings.traits)) settings.traits[t.id] = 0;
    if (t.id === 'useless' || t.id === 'coward') { settings.traits[t.id] = 0; continue; }
    settings.traits[t.id] = Math.random() < 0.15 ? 0 : randInt(2, rnd.traitMax || 20);
  }
  for (const k of Object.keys(d.mechanics)) if (!(k in settings.mechanics)) settings.mechanics[k] = d.mechanics[k];
  const m = settings.mechanics;
  const mr = rnd.mechanics || {};
  const range = (k, lo, hi) => { const r = Array.isArray(mr[k]) ? mr[k] : [lo, hi]; return [Math.min(r[0], r[1]), Math.max(r[0], r[1])]; };
  m.collapseCount = randInt(...range('collapseCount', 1, 5));
  m.destroyFortsChance = randStep(...range('destroyFortsChance', 0.1, 0.6), 0.05);
  m.fortRadius = randInt(4, 9) * 10;
  m.migrationChance = randStep(...range('migrationChance', 0.15, 0.65), 0.05);
  const [dminLo, dminHi] = range('disasterMin', 20, 80);
  m.disasterMin = randInt(Math.round(dminLo / 5), Math.round(dminHi / 5)) * 5;
  const [dmaxLo, dmaxHi] = range('disasterMax', 140, 360);
  m.disasterMax = Math.max(m.disasterMin + 20, randInt(Math.round(dmaxLo / 5), Math.round(dmaxHi / 5)) * 5);
  m.limitFounding = randInt(...range('limitFounding', 3, 10));
  m.tribalStart = Math.random() < 0.3;

  // Текст «рецепта дня»: 2–3 самых частых карты, эпоха и характер катастроф.
  const total = Object.values(settings.cards).reduce((s, v) => s + v, 0) || 1;
  const topCards = CARDS.map(c => ({ c, w: settings.cards[c.id] || 0 })).filter(x => x.w > 0)
    .sort((a, b) => b.w - a.w).slice(0, 3)
    .map(x => `${x.c.ru} ${Math.round((x.w / total) * 100)}%`).join(', ');
  let ageTxt = 'без эпох';
  if (chosenAge) {
    const ac = CARDS.find(c => c.id === chosenAge);
    ageTxt = ac ? `эпоха «${ac.ru}»` : 'эпоха';
  }
  const dis = m.disasterMax <= 160 ? 'катастроф мало' : (m.disasterMax >= 300 ? 'катастрофы частые' : 'катастрофы умеренные');
  const splitTxt = m.collapseCount >= 4 ? 'расколы частые' : (m.collapseCount <= 1 ? 'расколы редки' : 'расколы умеренные');
  return `Рецепт дня: ${topCards}; ${ageTxt}; ${splitTxt}, ${dis}.`;
}

// Вернуть к умолчанию только карты, черты и правила (настройки звука/видео не трогаем).
function resetWeightsInPlace(settings) {
  const d = DEFAULT_SETTINGS();
  for (const k of Object.keys(d.cards)) settings.cards[k] = d.cards[k];
  for (const k of Object.keys(d.traits)) settings.traits[k] = d.traits[k];
  for (const c of CARDS) if (!(c.id in settings.cards)) settings.cards[c.id] = d.cards[c.id] ?? 0;
  for (const t of TRAITS) if (!(t.id in settings.traits)) settings.traits[t.id] = d.traits[t.id] ?? 0;
  for (const k of Object.keys(d.mechanics)) settings.mechanics[k] = d.mechanics[k];
}

export function renderSettings(game, onChange, { onReset } = {}) {
  const s = game.settings;
  const wrap = h('div', { class: 'settings-wrap' });
  const tabs = h('div', { class: 'settings-tabs', role: 'tablist', 'aria-label': 'Разделы настроек' });
  const panes = {};
  let active = 'deck';
  let recipeNote = null;

  const build = () => {
    wrap.innerHTML = '';
    for (const k of Object.keys(panes)) delete panes[k];
    tabs.innerHTML = '';
    for (const t of SETTINGS_TABS) {
      const b = h('button', { class: 'tab', type: 'button', role: 'tab', 'data-tab': t.id, text: t.label });
      b.addEventListener('click', () => setTab(t.id));
      tabs.appendChild(b);
    }
    wrap.appendChild(buildSearchBar());
    wrap.appendChild(tabs);
    buildRecipeBar();
    buildPanes();
    setTab(active);
    applySearch();
  };

  // ---- Поиск по настройкам (п. 99): фильтрует строки во всех вкладках сразу
  let searchQ = '';
  const buildSearchBar = () => {
    const bar = h('div', { class: 'settings-search' });
    const inp = h('input', { class: 'input grow', type: 'search', placeholder: 'Поиск по настройкам: катастрофа, тема, звук, карта…', autocomplete: 'off', 'aria-label': 'Поиск по настройкам', value: searchQ });
    inp.addEventListener('input', () => { searchQ = inp.value; applySearch(); });
    const clr = h('button', { class: 'btn btn-sm', type: 'button', text: '✕', title: 'Очистить поиск' });
    clr.addEventListener('click', () => { searchQ = ''; inp.value = ''; applySearch(); inp.focus(); });
    bar.append(inp, clr);
    return bar;
  };
  const applySearch = () => {
    const q = searchQ.trim().toLowerCase();
    wrap.classList.toggle('searching', !!q);
    let total = 0;
    for (const k of Object.keys(panes)) {
      const p = panes[k];
      let hits = 0;
      for (const child of Array.from(p.children)) {
        const isTitle = child.classList.contains('section-title');
        if (!child.matches('.slider-row, .form-row, .settings-links')) { child.classList.toggle('hidden', !!q); continue; }
        const txt = (child.textContent || '').toLowerCase();
        const ok = !q || txt.includes(q) || (child.dataset.slabel || '').toLowerCase().includes(q);
        child.classList.toggle('hidden', !ok);
        if (ok) hits++;
      }
      total += hits;
      p.classList.toggle('hidden', q ? hits === 0 : k !== active);
      for (const t of Array.from(p.querySelectorAll('.section-title'))) {
        if (!q) { t.classList.remove('hidden'); continue; }
        let sib = t.nextElementSibling, shown = false;
        while (sib && !sib.classList.contains('section-title')) { if (sib.matches('.slider-row, .form-row, .settings-links') && !sib.classList.contains('hidden')) { shown = true; break; } sib = sib.nextElementSibling; }
        t.classList.toggle('hidden', !shown);
      }
    }
    if (q && total === 0) {
      if (!wrap.querySelector('.settings-no-hits')) wrap.appendChild(h('div', { class: 'empty-list settings-no-hits', text: 'Ничего не найдено. Попробуйте «звук», «катастрофа», «тема», «карта», «слои».' }));
    } else { const nh = wrap.querySelector('.settings-no-hits'); if (nh) nh.remove(); }
  };

  const pane = (id) => {
    const p = h('div', { class: 'settings-pane', role: 'tabpanel', 'data-pane': id });
    panes[id] = p;
    return p;
  };

  const setTab = (id) => {
    active = id;
    for (const b of tabs.querySelectorAll('.tab')) {
      const on = b.dataset.tab === id;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const k of Object.keys(panes)) panes[k].classList.toggle('hidden', k !== id);
    applySearch();
  };

  // ---- Рецепты супа: пресеты, «Случайный суп» и возврат к умолчанию рядом с ползунками
  const applyAndRebuild = (note = '') => {
    onChange && onChange();
    recipeNote = note;
    build();
  };
  const buildRecipeBar = () => {
    const bar = h('div', { class: 'recipe-bar', role: 'group', 'aria-label': 'Рецепты супа' });
    bar.appendChild(h('span', { class: 'recipe-cap', text: 'Рецепты супа:' }));
    for (const p of presetList()) {
      const b = h('button', { class: 'btn btn-sm recipe-btn', type: 'button', text: p.ru || p.id, title: `${p.desc || ''} Применяет набор весов карт, черт и правил.` });
      b.addEventListener('click', () => {
        applyPresetInPlace(s, p);
        applyAndRebuild(`Выбран рецепт «${p.ru || p.id}»${p.desc ? ': ' + p.desc : ''}`);
      });
      bar.appendChild(b);
    }
    const rnd = h('button', { class: 'btn btn-sm btn-accent recipe-btn', type: 'button', text: '🎲 Случайный суп', title: 'Случайно перемешать все веса карт, черт и правила' });
    rnd.addEventListener('click', () => {
      const note = randomizeSoupInPlace(s);
      applyAndRebuild(note);
    });
    bar.appendChild(rnd);
    const def = h('button', { class: 'btn btn-sm recipe-btn', type: 'button', text: 'Вернуть по умолчанию', title: 'Сбросить веса карт, черты и правила к исходным (звук и изображение не меняются)' });
    def.addEventListener('click', () => {
      resetWeightsInPlace(s);
      applyAndRebuild('Веса карт, черт и правила возвращены к значениям по умолчанию.');
    });
    bar.appendChild(def);
    wrap.appendChild(bar);
    wrap.appendChild(h('div', { class: 'recipe-note small', text: recipeNote || '' }));
  };

  const buildPanes = () => {
    // ---- Колода: вероятности карт
    {
      const p = pane('deck');
      p.appendChild(section('Карты колоды (вероятность появления, 0 — отключить)'));
      for (const c of CARDS) {
        p.appendChild(sliderRow(`${c.name} · ${c.ru}`, s.cards[c.id] ?? 0, {
          min: 0, max: 100, step: 1, title: c.desc,
          onInput: (v) => { s.cards[c.id] = v; onChange && onChange(); },
        }));
      }
      wrap.appendChild(p);
    }

    // ---- Черты лидеров
    {
      const p = pane('traits');
      p.appendChild(section('Вероятность выпадения черты (0 — отключить)'));
      for (const t of TRAITS) {
        p.appendChild(sliderRow(`${t.ru || t.name}`, s.traits[t.id] ?? 0, {
          min: 0, max: 100, step: 1, title: t.desc,
          onInput: (v) => { s.traits[t.id] = v; onChange && onChange(); },
        }));
      }
      p.appendChild(h('div', { class: 'small muted', text: '«Бесполезный» и «Трус» выпадают, только если все остальные черты выставлены в 0.' }));
      wrap.appendChild(p);
    }

    // ---- Механика
    {
      const p = pane('mech');
      const mech = s.mechanics;
      p.appendChild(section('Правила'));
      p.appendChild(sliderRow('Число расколов', mech.collapseCount, {
        min: 1, max: 10, step: 1, title: 'Сколько случайных расколов происходит при расколе у черты «Раскольник»',
        onInput: (v) => { mech.collapseCount = v; onChange && onChange(); },
      }));
      p.appendChild(sliderRow('Шанс разрушить форт', mech.destroyFortsChance, {
        min: 0, max: 1, step: 0.05, fmt: (v) => Number(v).toFixed(2), title: 'Шанс разрушения форта при захвате его клетки',
        onInput: (v) => { mech.destroyFortsChance = v; onChange && onChange(); },
      }));
      p.appendChild(sliderRow('Радиус форта', mech.fortRadius, {
        min: 12, max: 160, step: 1, title: 'Радиус действия форта в мировых px (применяется ко всем фортам сразу)',
        onInput: (v) => { mech.fortRadius = v; onChange && onChange(); },
      }));
      p.appendChild(sliderRow('Шанс переселения', mech.migrationChance, {
        min: 0, max: 1, step: 0.05, fmt: (v) => Number(v).toFixed(2), title: 'Шанс, что вместо расширения у племени выпадет переселение',
        onInput: (v) => { mech.migrationChance = v; onChange && onChange(); },
      }));
      p.appendChild(sliderRow('Катастрофа — минимум', mech.disasterMin, {
        min: 0, max: 500, step: 5, title: 'Минимум стираемых клеток при катастрофе',
        onInput: (v) => { mech.disasterMin = v; if (mech.disasterMax < mech.disasterMin) mech.disasterMax = mech.disasterMin; onChange && onChange(); },
      }));
      p.appendChild(sliderRow('Катастрофа — максимум', mech.disasterMax, {
        min: 0, max: 1000, step: 5, title: 'Максимум стираемых клеток при катастрофе',
        onInput: (v) => { mech.disasterMax = v; if (mech.disasterMax < mech.disasterMin) mech.disasterMin = mech.disasterMax; onChange && onChange(); },
      }));
      p.appendChild(sliderRow('Лимит религий', mech.limitFounding, {
        min: 0, max: 20, step: 1, title: 'Максимум религий в мире (0 — без ограничения)',
        onInput: (v) => { mech.limitFounding = v; onChange && onChange(); },
      }));
      p.appendChild(section('Глубокие механики (по желанию)'));
      p.appendChild(h('div', { class: 'small muted', text: 'Все пункты ниже по умолчанию выключены: включайте по одному, чтобы усложнять партию. Кнопки этих механик появятся в инспекторе нации/форта и в боковой панели.' }));
      const deep = [
        ['dynasties', 'Династии', 'Династии лидеров и смена династий (п. 14)'],
        ['leaderTitles', 'Титулы правителей', 'Правители получают титулы: король, вождь, император… (п. 15)'],
        ['capitals', 'Столицы', 'Столица государства даёт бонус культуры и влияет на расколы (п. 21)'],
        ['awakenDead', 'Пробуждение исчезнувших наций', 'Погибшие нации иногда восстают из пепла; в окне «Исчезнувшие» появится кнопка «Пробудить» (п. 23)'],
        ['nicknames', 'Прозвища наций', 'Нации получают исторические прозвища за дела (п. 26)'],
        ['spices', 'Приправы', 'Ресурсы на карте: тепловая карта и бонусы нации (п. 27)'],
        ['population', 'Население', 'Население наций растёт и страдает от катастроф (п. 28)'],
        ['culture', 'Культура', 'Культура копится от фортов, религии, столиц и торговли (п. 29)'],
        ['seasons', 'Сезоны', 'Времена года сменяются и влияют на мир (п. 33)'],
        ['biomeDisasters', 'Катастрофы по биомам', 'Пожары в лесу, засухи в пустыне, наводнения на равнинах (п. 36)'],
        ['siege', 'Осада фортов', 'Форт можно осадить и разрушить за DP (п. 38)'],
        ['pacts', 'Пакты и дань', 'Пакты о границах, торговые пакты и дань между нациями (п. 39)'],
        ['cauldronSim', 'Котёл варится', 'Режим наблюдателя: ИИ играет за нации (п. 41)'],
        ['dayNight', 'Смена дня и ночи', 'Лёгкое затемнение карты по игровому времени суток'],
      ];
      for (const [id, label, title] of deep) {
        p.appendChild(checkRow(label, !!mech[id], (v) => { mech[id] = v; onChange && onChange(); }, title));
      }
      p.appendChild(sliderRow('Шанс пробуждения за ход', mech.awakenChance ?? 0.15, {
        min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`, title: 'Вероятность, что исчезнувшая нация пробудится за ход (при включённом пробуждении)',
        onInput: (v) => { mech.awakenChance = v; onChange && onChange(); },
      }));
      const langOpts = [['any', 'Любой'], ['anglo', 'Английские'], ['latin', 'Латинские'], ['slavic', 'Славянские'], ['eastern', 'Восточные']];
      for (const [key, label] of [['langLeaders', 'Язык имён лидеров'], ['langForts', 'Язык названий фортов'], ['langFaiths', 'Язык названий религий'], ['langMarkers', 'Язык названий маркеров']]) {
        const sel = h('select', { 'aria-label': label });
        for (const [id, ru] of langOpts) sel.appendChild(h('option', { value: id, text: ru, selected: (mech[key] || 'any') === id }));
        sel.addEventListener('change', () => { mech[key] = sel.value; onChange && onChange(); });
        p.appendChild(h('div', { class: 'form-row' }, h('label', { text: label, title: 'Из какого языка брать имена (п. 24)' }), sel));
      }
      p.appendChild(section('Мир и подсказки'));
      p.appendChild(checkRow('Старт племенем (первая нация — племя)', mech.tribalStart, (v) => { mech.tribalStart = v; onChange && onChange(); }));
      p.appendChild(checkRow('Границы (обводка)', mech.enableBorders, (v) => { mech.enableBorders = v; onChange && onChange(); }));
      p.appendChild(checkRow('Названия (подписи на карте)', mech.nameOverlay, (v) => { mech.nameOverlay = v; onChange && onChange(); }));
      p.appendChild(checkRow('Подписи маркеров', mech.showMarkerLabels !== false, (v) => { mech.showMarkerLabels = v; onChange && onChange(); }));
      p.appendChild(checkRow('Подсказки по ходу игры', mech.tutorialMode, (v) => { mech.tutorialMode = v; onChange && onChange(); }));
      p.appendChild(checkRow('Подсказки при наведении', mech.tooltips, (v) => {
        mech.tooltips = v; setTooltipsEnabled(v); onChange && onChange();
      }));
      wrap.appendChild(p);
    }

    // ---- Интерфейс: звук, изображение, тема, карта, слои, подсказки
    {
      const p = pane('ui');
      const aud = s.audio || (s.audio = {});
      const vid = s.video || (s.video = {});
      const u = uiOf(s);
      // Быстрые действия: кнопки «Меню» и «Свободное рисование» убраны из HUD и живут здесь.
      p.appendChild(section('Быстрые действия'));
      {
        const closeSettings = () => {
          try { game._lastSettingsModal?.close?.(); } catch { /* ignore */ }
          // Настройки могли открыть из мобильной шторки «Меню» — закрываем и её, чтобы не висела поверх карты.
          try { game.mobile?.closeAll?.(); } catch { /* ignore */ }
        };
        const quick = h('div', { class: 'row gap wrap settings-links' });
        const menuBtn = h('button', { id: 'btn-settings-menu', class: 'btn btn-sm', type: 'button', text: '☰ Меню игры', title: 'Закрыть настройки и открыть меню игры и списки' });
        menuBtn.addEventListener('click', () => { closeSettings(); game.showMenu?.(); });
        const fdOn = !!(game.world && game.world.freeDraw);
        const fdBtn = h('button', { id: 'btn-settings-freedraw', class: 'btn btn-sm', type: 'button', text: `✏️ Свободное рисование: ${fdOn ? 'вкл' : 'выкл'}`, title: 'Бесконечное рисование без карт: включить или выключить' });
        fdBtn.setAttribute('aria-pressed', fdOn ? 'true' : 'false');
        fdBtn.addEventListener('click', () => { closeSettings(); game.onToggleFreeDraw?.(); });
        quick.append(menuBtn, fdBtn);
        p.appendChild(quick);
      }
      p.appendChild(section('Звук'));
      p.appendChild(sliderRow('Громкость', aud.volume ?? 1, {
        min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`,
        onInput: (v) => { aud.volume = v; onChange && onChange(); },
      }));
      p.appendChild(sliderRow('Общая громкость (всё вместе)', aud.overallVolume ?? aud.volume ?? 1, {
        min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`, title: 'Общий множитель громкости для эффектов, музыки и голоса',
        onInput: (v) => { aud.overallVolume = v; onChange && onChange(); },
      }));
      p.appendChild(checkRow('Общий звук', aud.master !== false, (v) => { aud.master = v; onChange && onChange(); }));
      p.appendChild(checkRow('Фоновые звуки природы (ветер, прибой)', aud.ambience === true, (v) => { aud.ambience = v; onChange && onChange(); }, 'Тихий эмбиент-шум, выключен по умолчанию'));
      p.appendChild(checkRow('Голос летописца (озвучка событий)', aud.voice === true, (v) => { aud.voice = v; onChange && onChange(); }, 'Чтение важных событий вслух через голос браузера (Web Speech), по умолчанию выключено'));
      p.appendChild(sliderRow('Громкость голоса', aud.voiceVolume ?? 0.8, {
        min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`,
        onInput: (v) => { aud.voiceVolume = v; onChange && onChange(); },
      }));
      p.appendChild(checkRow('Эффекты', aud.sfx !== false, (v) => { aud.sfx = v; onChange && onChange(); }));
      p.appendChild(sliderRow('Громкость эффектов', aud.sfxVolume ?? 1, {
        min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`,
        onInput: (v) => { aud.sfxVolume = v; onChange && onChange(); },
      }));
      p.appendChild(sliderRow('Громкость музыки', aud.musicVolume ?? 0, {
        min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`,
        onInput: (v) => { aud.musicVolume = v; onChange && onChange(); },
      }));
      p.appendChild(checkRow('Тихий час (не шуметь ночью)', !!aud.quietHour, (v) => { aud.quietHour = v; onChange && onChange(); }));
      p.appendChild(checkRow('Вибрация на телефоне', aud.vibrate !== false, (v) => { aud.vibrate = v; onChange && onChange(); }));

      p.appendChild(section('Изображение и тема'));
      p.appendChild(sliderRow('Масштаб интерфейса', vid.uiScale ?? 1, {
        min: BALANCE.video.minUiScale, max: BALANCE.video.maxUiScale, step: 0.05,
        fmt: (v) => `${Number(v).toFixed(2)}×`,
        onInput: (v) => { vid.uiScale = v; onChange && onChange(); },
      }));
      const fpsSel = h('select', {});
      for (const v of [30, 60, 120, 0]) fpsSel.appendChild(h('option', { value: String(v), text: v === 0 ? 'Без ограничения' : `${v} FPS`, selected: Number(vid.fpsLimit) === v }));
      fpsSel.addEventListener('change', () => { vid.fpsLimit = Number(fpsSel.value); onChange && onChange(); });
      p.appendChild(h('div', { class: 'form-row' }, h('label', { text: 'Ограничение кадров' }), fpsSel));
      // Тема интерфейса (п. 76): авто / светлая / тёмная.
      const themeSel = h('select', {}, THEME_OPTS.map(o => h('option', { value: o.id, text: o.ru, selected: (vid.theme || 'auto') === o.id })));
      themeSel.addEventListener('change', () => { vid.theme = themeSel.value; applyThemeNow(s); onChange && onChange(); });
      p.appendChild(h('div', { class: 'form-row' }, h('label', { text: 'Тема оформления', title: 'Светлая или тёмная панель; «Как в системе» следует настройке ОС' }), themeSel));
      // Уважение prefers-reduced-motion: системная настройка + ручной переключатель.
      p.appendChild(checkRow('Уменьшить движение (без анимаций и плавных переходов)', motionReduced(s), (v) => {
        vid.motion = v ? 'on' : 'off';
        applyMotionPreference(s);
        onChange && onChange();
      }, 'Отключает анимации карточек, тосты, вспышки и плавные переходы. Системная настройка «уменьшить движение» тоже учитывается.'));
      p.appendChild(h('div', { class: 'small muted', text: 'Системная настройка «уменьшить движение» учитывается автоматически; переключатель позволяет включить или отключить её вручную.' }));

      p.appendChild(section('Карта и слои'));
      const styleSel = h('select', {}, MAP_STYLE_OPTS.map(o => h('option', { value: o.id, text: o.ru, selected: (vid.mapStyle || 'atlas') === o.id })));
      styleSel.addEventListener('change', () => {
        vid.mapStyle = styleSel.value;
        try { if (game.renderer && typeof game.renderer.setStyle === 'function') game.renderer.setStyle(styleSel.value); } catch { /* ignore */ }
        onChange && onChange();
      });
      p.appendChild(h('div', { class: 'form-row' }, h('label', { text: 'Стиль карты', title: 'Оформление подложки карты (п. 75)' }), styleSel));
      const ov = u.overlays || (u.overlays = {});
      for (const o of MAP_OVERLAY_OPTS) {
        p.appendChild(checkRow(`Слой: ${o.ru}`, !!ov[o.id], (v) => {
          ov[o.id] = v;
          try { if (game.renderer && typeof game.renderer.setOverlay === 'function') game.renderer.setOverlay(o.id, v); } catch { /* ignore */ }
          onChange && onChange();
        }, o.title));
      }
      // Кисть-перо (п. 79) и штриховка карты (п. 80): чисто оформление отрисовки.
      const brushSel = h('select', { 'aria-label': 'Кисть для рисования территорий' });
      for (const br of [{ id: 'pen', ru: 'Перо' }, { id: 'charcoal', ru: 'Уголь' }, { id: 'watercolor', ru: 'Акварель' }, { id: 'stamp', ru: 'Штамп' }]) {
        brushSel.appendChild(h('option', { value: br.id, text: br.ru, selected: (vid.brushTool || 'pen') === br.id }));
      }
      brushSel.addEventListener('change', () => {
        vid.brushTool = brushSel.value;
        try { if (game.renderer && typeof game.renderer.setBrush === 'function') game.renderer.setBrush(brushSel.value); } catch { /* ignore */ }
        onChange && onChange();
      });
      p.appendChild(h('div', { class: 'form-row' }, h('label', { text: 'Кисть рисования', title: 'Как выглядит заливка территории: ровный край пера, зерно угля, акварель или штампы (п. 79)' }), brushSel));
      p.appendChild(checkRow('Штриховка карты', vid.mapHatching !== false, (v) => {
        vid.mapHatching = v;
        try { if (game.renderer && typeof game.renderer.invalidateAll === 'function') game.renderer.invalidateAll(); } catch { /* ignore */ }
        onChange && onChange();
      }, 'Тонкая процедурная штриховка на стилях «Атлас» и «Гравюра» при приближении; выключите для ровного фона (п. 80)'));
      p.appendChild(checkRow('Мини-карта в углу', u.minimap !== false, (v) => { u.minimap = v; onChange && onChange(); }, 'Маленькая карта всего мира; клик по ней переносит камеру в нужное место'));
      p.appendChild(checkRow('Смена дня и ночи на карте', s.mechanics.dayNight === true, (v) => { s.mechanics.dayNight = v; onChange && onChange(); }, 'Лёгкое затемнение карты по игровому времени суток'));
      p.appendChild(checkRow('Камера-режиссёр', !!u.director, (v) => { u.director = v; try { if (game.renderer) game.renderer.directorEnabled = v; } catch { /* ignore */ } onChange && onChange(); }, 'Камера сама наводится на важные события: эпохи, унии, катастрофы, основания (п. 89)'));
      p.appendChild(checkRow('Режим стрима (скрыть лишние панели, крупные подписи)', !!u.streamMode, (v) => { u.streamMode = v; document.documentElement.classList.toggle('stream-mode', v); onChange && onChange(); }, 'Для показа партии зрителям или урока: прячет второстепенный хром и увеличивает карточку хода (п. 106)'));

      p.appendChild(section('Подсказки и обучение'));
      p.appendChild(checkRow('Квест новичка', u.questHidden !== true, (v) => { u.questHidden = !v; onChange && onChange(); }, 'Список первых шагов в углу экрана (п. 102)'));
      p.appendChild(checkRow('Подсказки первого раза', u.hintsOff !== true, (v) => { u.hintsOff = !v; onChange && onChange(); }, 'Одноразовые советы при первом появлении ситуации (п. 104)'));
      const links = h('div', { class: 'row gap wrap settings-links' });
      const hk = h('button', { class: 'btn btn-sm', type: 'button', text: '⌨️ Горячие клавиши', title: 'Список всех горячих клавиш (п. 92)' });
      hk.addEventListener('click', () => import('./rules.js').then(m => m.openHotkeysModal()));
      const rb = h('button', { class: 'btn btn-sm', type: 'button', text: '📖 Книга правил', title: 'Глоссарий игры (п. 103)' });
      rb.addEventListener('click', () => import('./rules.js').then(m => m.openRulesModal()));
      const wn = h('button', { class: 'btn btn-sm', type: 'button', text: '✨ Что нового', title: 'Что изменилось в этой версии (п. 150)' });
      wn.addEventListener('click', () => import('./rules.js').then(m => m.openWhatsNewModal(game)));
      const cr = h('button', { class: 'btn btn-sm', type: 'button', text: T.tips.creditsBtn, title: T.tips.creditsHint });
      cr.addEventListener('click', () => import('./credits.js').then(m => m.openCreditsModal()));
      links.append(hk, rb, wn, cr);
      p.appendChild(links);
      wrap.appendChild(p);
    }

    // ---- Сброс по умолчанию
    const foot = h('div', { class: 'settings-foot' });
    const resetBtn = h('button', { class: 'btn', type: 'button', text: 'Сбросить по умолчанию', title: 'Вернуть значения карт, черт, правил, звука и изображения как при первом запуске' });
    resetBtn.addEventListener('click', () => {
      const d = DEFAULT_SETTINGS();
      // Меняем содержимое на месте: ссылки на game.settings и вложенные объекты остаются согласованными.
      for (const k of Object.keys(d)) {
        if (s[k] && typeof s[k] === 'object') {
          for (const key of Object.keys(s[k])) delete s[k][key];
          Object.assign(s[k], d[k]);
        } else s[k] = d[k];
      }
      applyMotionPreference(s);
      recipeNote = 'Все настройки возвращены к значениям по умолчанию.';
      onChange && onChange();
      if (onReset) onReset(); else build();
    });
    const expBtn = h('button', { class: 'btn', type: 'button', text: 'Экспорт настроек', title: 'Скачать все настройки (веса, правила, звук, изображение, интерфейс) в JSON' });
    expBtn.addEventListener('click', () => { exportSettings(s); toast('Настройки выгружены в файл.', 'ok'); });
    const impBtn = h('button', { class: 'btn', type: 'button', text: 'Импорт настроек', title: 'Загрузить настройки из JSON-файла' });
    impBtn.addEventListener('click', async () => {
      try {
        const file = await pickFile('.json,application/json');
        if (!file) return;
        const obj = await readJSONFile(file);
        const res = importSettingsObject(s, obj);
        if (!res.ok) { toast(res.error, 'err'); return; }
        recipeNote = 'Настройки загружены из файла.';
        onChange && onChange();
        build();
        toast('Настройки импортированы.', 'ok');
      } catch (err) { toast('Не удалось импортировать настройки: ' + (err && err.message ? err.message : err), 'err'); }
    });
    foot.append(expBtn, impBtn, resetBtn);
    foot.appendChild(resetBtn);
    wrap.appendChild(foot);
  };

  build();
  return wrap;
}
