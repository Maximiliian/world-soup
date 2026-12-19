// Содержимое окна настроек: вкладки «Колода», «Черты», «Механика», «Интерфейс», рецепты супа и сброс по умолчанию.
import { BALANCE, DEFAULT_SETTINGS } from '../config/balance.js';
import { CARDS, TRAITS } from '../config/content.js';
import { h, setTooltipsEnabled } from './dom.js';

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
    wrap.appendChild(tabs);
    buildRecipeBar();
    buildPanes();
    setTab(active);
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

    // ---- Интерфейс: звук и изображение
    {
      const p = pane('ui');
      p.appendChild(section('Звук'));
      const aud = s.audio;
      p.appendChild(sliderRow('Громкость', aud.volume, {
        min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`,
        onInput: (v) => { aud.volume = v; onChange && onChange(); },
      }));
      p.appendChild(checkRow('Общий звук', aud.master, (v) => { aud.master = v; onChange && onChange(); }));
      p.appendChild(checkRow('Эффекты', aud.sfx, (v) => { aud.sfx = v; onChange && onChange(); }));

      p.appendChild(section('Изображение'));
      const vid = s.video;
      p.appendChild(sliderRow('Масштаб интерфейса', vid.uiScale, {
        min: BALANCE.video.minUiScale, max: BALANCE.video.maxUiScale, step: 0.05,
        fmt: (v) => `${Number(v).toFixed(2)}×`,
        onInput: (v) => { vid.uiScale = v; onChange && onChange(); },
      }));
      const fpsSel = h('select', {});
      for (const v of [30, 60, 120, 0]) fpsSel.appendChild(h('option', { value: String(v), text: v === 0 ? 'Без ограничения' : `${v} FPS`, selected: Number(vid.fpsLimit) === v }));
      fpsSel.addEventListener('change', () => { vid.fpsLimit = Number(fpsSel.value); onChange && onChange(); });
      p.appendChild(h('div', { class: 'form-row' }, h('label', { text: 'Ограничение кадров' }), fpsSel));
      // Уважение prefers-reduced-motion: системная настройка + ручной переключатель.
      p.appendChild(checkRow('Уменьшить движение (без анимаций и плавных переходов)', motionReduced(s), (v) => {
        vid.motion = v ? 'on' : 'off';
        applyMotionPreference(s);
        onChange && onChange();
      }, 'Отключает анимации карточек, тосты, вспышки и плавные переходы. Системная настройка «уменьшить движение» тоже учитывается.'));
      p.appendChild(h('div', { class: 'small muted', text: 'Системная настройка «уменьшить движение» учитывается автоматически; переключатель позволяет включить или отключить её вручную.' }));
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
    foot.appendChild(resetBtn);
    wrap.appendChild(foot);
  };

  build();
  return wrap;
}
