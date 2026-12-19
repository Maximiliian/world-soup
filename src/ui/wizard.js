// «Мастер партии» (п. 93): три шага перед стартом — карта, рецепт супа, стартовые условия.
// «Быстрый старт» запоминает последний выбор (localStorage 'ws_wizard_v1').
import { h, openModal, toast } from './dom.js';
import { MAP_INDEX } from '../core/mapdata.js';
import { BALANCE, DEFAULT_SETTINGS } from '../config/balance.js';
import { NATION_NAMES, RANDOM_COLORS } from '../config/content.js';
import { applyPresetInPlace } from './settings.js';
import { notePresetUsed } from './meta.js';

export const WIZARD_KEY = 'ws_wizard_v1';

function defaultState() {
  return { mapId: '', presetId: 'classic', difficulty: 'normal', count: 0, freeDraw: false, seed: '', tribe: false, clusters: true };
}
export function loadWizardState() {
  try {
    const raw = JSON.parse(localStorage.getItem(WIZARD_KEY) || 'null');
    if (raw && typeof raw === 'object') return { ...defaultState(), ...raw };
  } catch { /* ignore */ }
  return defaultState();
}
export function saveWizardState(st) {
  try { localStorage.setItem(WIZARD_KEY, JSON.stringify(st)); } catch { /* ignore */ }
}

function presets() {
  const list = Array.isArray(BALANCE.presets) ? BALANCE.presets : [];
  if (list.length) return list;
  return [{ id: 'classic', ru: 'Классический', desc: 'Базовые веса игры.' }];
}

const DIFFICULTIES = [
  { id: 'easy', ru: 'Спокойная', desc: 'Меньше катастроф и расколов.' },
  { id: 'normal', ru: 'Обычная', desc: 'Как в пресете.' },
  { id: 'hard', ru: 'Жёсткая', desc: 'Чаще катастрофы и расколы.' },
];

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// Стартовые нации для opts.startNations: count штук со случайными именами и цветами.
export function makeStartNations(count, { tribeFirst = false } = {}) {
  const used = new Set();
  const out = [];
  const n = Math.max(0, Math.min(24, count | 0));
  for (let i = 0; i < n; i++) {
    let name = '';
    for (let k = 0; k < 30; k++) { name = pick(NATION_NAMES); if (!used.has(name)) break; }
    if (used.has(name)) name = `${name} ${i + 1}`;
    used.add(name);
    const color = RANDOM_COLORS[(i * 3 + Math.floor(Math.random() * 2)) % RANDOM_COLORS.length];
    out.push({ name, color, isTribe: i === 0 && !!tribeFirst });
  }
  return out;
}

function hashSeed(str) {
  let x = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619); }
  return x >>> 0;
}
export function randomSeedString() {
  const words = ['soup', 'salt', 'pepper', 'broth', 'herb', 'spice', 'onion', 'garlic', 'bay', 'thyme'];
  return `${pick(words)}-${pick(words)}-${Math.floor(Math.random() * 9000 + 1000)}`;
}

// Применяет к game.settings пресет + поправку сложности (на месте, ссылки main.js валидны).
export function applyRecipe(game, presetId, difficulty = 'normal') {
  const s = game && game.settings;
  if (!s) return;
  const p = presets().find(x => x.id === presetId) || presets()[0];
  applyPresetInPlace(s, p);
  const d = DEFAULT_SETTINGS();
  const m = s.mechanics;
  if (difficulty === 'easy') {
    s.cards.disaster = Math.max(0, Math.round((s.cards.disaster || 0) * 0.5));
    s.cards.split_regular = Math.max(0, Math.round((s.cards.split_regular || 0) * 0.6));
    m.collapseCount = Math.max(1, (m.collapseCount || d.mechanics.collapseCount) - 1);
    m.disasterMin = Math.round((m.disasterMin ?? d.mechanics.disasterMin) * 0.75);
    m.disasterMax = Math.round((m.disasterMax ?? d.mechanics.disasterMax) * 0.75);
  } else if (difficulty === 'hard') {
    s.cards.disaster = Math.min(100, Math.round((s.cards.disaster ?? d.cards.disaster) * 1.6) + 1);
    s.cards.split_regular = Math.min(100, Math.round((s.cards.split_regular ?? d.cards.split_regular) * 1.4) + 1);
    m.collapseCount = Math.min(10, (m.collapseCount || d.mechanics.collapseCount) + 1);
    m.disasterMin = Math.round((m.disasterMin ?? d.mechanics.disasterMin) * 1.25);
    m.disasterMax = Math.round((m.disasterMax ?? d.mechanics.disasterMax) * 1.25);
  }
}

// Запуск партии по состоянию мастера.
export function launchFromWizard(game, st) {
  const desc = (MAP_INDEX || []).find(m => m.id === st.mapId) || (MAP_INDEX || [])[0];
  if (!desc) { toast('Нет доступных карт.', 'err'); return; }
  applyRecipe(game, st.presetId, st.difficulty);
  notePresetUsed(st.presetId);
  const n = Math.max(0, Math.min(24, Number(st.count) || 0));
  const seedVal = String(st.seed || '').trim();
  const opts = {
    skipConfirm: true,
    seed: seedVal ? (/^\d+$/.test(seedVal) ? Number(seedVal) : seedVal) : undefined,
    freeDraw: !!st.freeDraw,
  };
  if (n > 0) {
    if (st.clusters !== false) opts.startClusters = n; // placeStartClusters в main.js (п. 132)
    else opts.startNations = makeStartNations(n, { tribeFirst: !!st.tribe });
    opts.skipFirstDialog = true;
  }
  try { game.applySettings?.(); } catch { /* ignore */ }
  game.startMapFromMenu({ ...desc, isCustom: false }, opts);
}

export function openPartyWizard(game, { step = 0 } = {}) {
  const st = loadWizardState();
  // Если карта не выбрана или пропала — берём первую.
  if (!(MAP_INDEX || []).some(m => m.id === st.mapId)) st.mapId = (MAP_INDEX || [])[0]?.id || '';
  let cur = Math.max(0, Math.min(2, step));
  const stepsBar = h('div', { class: 'wizard-steps' });
  const content = h('div', { class: 'wizard-body' });
  const nav = h('div', { class: 'row gap wrap wizard-nav' });
  let modal = null;

  const go = (k) => { cur = Math.max(0, Math.min(2, k)); render(); };

  const renderSteps = () => {
    stepsBar.innerHTML = '';
    const names = ['1. Карта и сценарий', '2. Рецепт супа', '3. Стартовые условия'];
    names.forEach((nm, i) => {
      const b = h('button', { class: `wizard-step${i === cur ? ' active' : ''}${i < cur ? ' done' : ''}`, type: 'button', text: nm });
      b.addEventListener('click', () => go(i));
      stepsBar.appendChild(b);
    });
  };

  const renderStep0 = () => {
    const sel = h('select', { class: 'input', 'aria-label': 'Карта' });
    for (const m of MAP_INDEX || []) sel.appendChild(h('option', { value: m.id, text: m.titleRu ? `${m.title} — ${m.titleRu}` : m.title, selected: m.id === st.mapId }));
    sel.addEventListener('change', () => { st.mapId = sel.value; renderInfo(); });
    const info = h('div', { class: 'small muted wizard-info' });
    const renderInfo = () => {
      const m = (MAP_INDEX || []).find(x => x.id === st.mapId);
      info.textContent = m ? (m.desc || (m.titleRu ? `${m.title} — ${m.titleRu}` : m.title)) : '';
    };
    renderInfo();
    const rnd = h('button', { class: 'btn', type: 'button', text: '🎲 Случайная карта', title: 'Выбрать случайную карту' });
    rnd.addEventListener('click', () => {
      const items = MAP_INDEX || [];
      if (!items.length) return;
      st.mapId = pick(items).id; sel.value = st.mapId; renderInfo();
    });
    content.append(
      h('div', { class: 'form-row' }, h('label', { text: 'Карта' }), sel),
      h('div', { class: 'row gap wrap' }, rnd),
      info,
      h('p', { class: 'small muted', text: 'Сценарий — это сохранённый мир или ваш собственный сценарий: их можно загрузить из вкладок «Сохранения» и «Сценарии» главного меню. Мастер создаёт новую партию на выбранной карте.' }),
    );
  };

  const renderStep1 = () => {
    const wrap = h('div', { class: 'wizard-presets' });
    for (const p of presets()) {
      const card = h('button', { class: `wizard-preset${st.presetId === p.id ? ' active' : ''}`, type: 'button' },
        h('b', { text: p.ru || p.id }), h('small', { text: p.desc || '' }));
      card.addEventListener('click', () => { st.presetId = p.id; render(); });
      wrap.appendChild(card);
    }
    const df = h('div', { class: 'wizard-diffs' });
    for (const d of DIFFICULTIES) {
      const b = h('button', { class: `btn btn-sm${st.difficulty === d.id ? ' active' : ''}`, type: 'button', text: d.ru, title: d.desc });
      b.addEventListener('click', () => { st.difficulty = d.id; render(); });
      df.appendChild(b);
    }
    content.append(
      h('div', { class: 'section-title', text: 'Рецепт супа (веса карт, черт и правил)' }),
      wrap,
      h('div', { class: 'section-title', text: 'Сложность' }),
      df,
      h('div', { class: 'small muted', text: '«Спокойная» уменьшает катастрофы и расколы, «Жёсткая» — учащает их. Веса можно подправить позже в настройках.' }),
    );
  };

  const renderStep2 = () => {
    const count = h('input', { type: 'number', min: 0, max: 24, step: 1, value: String(st.count || 0), class: 'input', style: { width: '6em' } });
    count.addEventListener('input', () => { st.count = Math.max(0, Math.min(24, Number(count.value) || 0)); });
    const seed = h('input', { type: 'text', class: 'input grow', value: st.seed || '', placeholder: 'пусто — случайный', autocomplete: 'off' });
    seed.addEventListener('input', () => { st.seed = seed.value; });
    const seedBtn = h('button', { class: 'btn', type: 'button', text: '🎲', title: 'Случайный сид' });
    seedBtn.addEventListener('click', () => { st.seed = randomSeedString(); seed.value = st.seed; });
    const fd = h('input', { type: 'checkbox', checked: !!st.freeDraw });
    fd.addEventListener('change', () => { st.freeDraw = fd.checked; });
    const tr = h('input', { type: 'checkbox', checked: !!st.tribe });
    tr.addEventListener('change', () => { st.tribe = tr.checked; });
    const cl = h('input', { type: 'checkbox', checked: st.clusters !== false });
    cl.addEventListener('change', () => { st.clusters = cl.checked; });
    const hint = h('div', { class: 'small muted' },
      st.count > 0
        ? `Будет сразу создано наций: ${st.count}. Их имена и цвета случайны; вы сможете переименовать их в инспекторе.`
        : 'Если оставить 0, после загрузки откроется обычный диалог первой нации.');
    content.append(
      h('div', { class: 'form-row' }, h('label', { text: 'Сколько наций расставить' }), count),
      h('label', { class: 'check' }, tr, ' Первая нация — кочевое племя'),
      h('label', { class: 'check', title: 'Нации сразу появляются с территориями, столицами и религиями (п. 132)' }, cl, ' Стартовые кластеры: нации сразу с территориями, столицами и религиями'),
      hint,
      h('div', { class: 'form-row' }, h('label', { text: 'Сид мира' }), seed, seedBtn),
      h('label', { class: 'check' }, fd, ' Свободное рисование (без карт и запаса кисти)'),
      h('div', { class: 'small muted', text: 'Один и тот же сид при тех же карте и весах даёт похожую партию — удобно для честных сравнений и «Спринта дня».' }),
    );
  };

  const render = () => {
    renderSteps();
    content.innerHTML = '';
    if (cur === 0) renderStep0(); else if (cur === 1) renderStep1(); else renderStep2();
    nav.innerHTML = '';
    const back = h('button', { class: 'btn', type: 'button', text: '← Назад' });
    back.disabled = cur === 0;
    back.addEventListener('click', () => go(cur - 1));
    const next = h('button', { class: 'btn btn-primary', type: 'button', text: cur === 2 ? '🚀 Начать партию' : 'Далее →' });
    next.addEventListener('click', () => {
      if (cur < 2) { go(cur + 1); return; }
      finish(false);
    });
    const fast = h('button', { class: 'btn btn-accent', type: 'button', text: '⚡ Быстрый старт', title: 'Запустить партию с последними выбранными настройками' });
    fast.addEventListener('click', () => finish(true));
    nav.append(back, next, h('span', { class: 'grow' }), fast);
  };

  const finish = (quick) => {
    saveWizardState(st);
    modal?.close(true);
    setTimeout(() => {
      try { launchFromWizard(game, st); } catch (err) { console.error(err); toast('Не удалось запустить партию: ' + (err && err.message ? err.message : err), 'err'); }
    }, 40);
  };

  const body = h('div', { class: 'wizard-box' }, stepsBar, content, nav);
  modal = openModal({
    title: '🧙 Мастер партии', body, wide: true,
    buttons: [{ label: 'Отмена', onClick: () => { saveWizardState(st); return true; } }],
  });
  render();
  return modal;
}
