// UI-надстройки волны 2: вкладки боковой панели (90), горячие клавиши (92), хлебные крошки хода (94),
// «Что дальше?» (101), онбординг-квест (102), подсказки первого раза (104), мини-карта (81),
// режим стрима (106), камера-режиссёр (89), тема/стиль карты/оверлеи (76, 75, 82), связка мета-окон.
// Подключается одной строкой в main.js: setupUiExtras(this) в конце boot().
import { h, $, $$, toast, setTooltipsEnabled, openModal } from './dom.js';
import { BALANCE } from '../config/balance.js';
import { CARD_MAP } from '../config/content.js';
import { ensureChronicle } from '../core/chronicle.js';
import { openPalette } from './palette.js';
import { openRulesModal, openHotkeysModal, openWhatsNewModal, maybeShowWhatsNew, HOTKEYS } from './rules.js';
import { openPartyWizard } from './wizard.js';
import { openScenarioEditor } from './scenarioEditor.js';
import { openCauldronModal, openForecastModal, openOriginTreeModal } from './mechanicsUi.js';
import { openProfileModal, openMuseumModal, openSprintModal, recordWorld, trackSprint, loadProfile, saveProfile } from './meta.js';
import { openNationHistoryModal } from './chronicle.js';

const W = typeof window !== 'undefined' ? window : null;
const HINTS_KEY = 'ws_hints_v1';
const QUEST_KEY = 'ws_quest_v1';

function ui(game) {
  const s = game.settings || (game.settings = {});
  return s.ui || (s.ui = {});
}

// ------------------------------------------------------------ тема (п. 76)
let _themeMQ = null;
export function themeIsDark(settings) {
  const pref = (settings && settings.video && settings.video.theme) || 'auto';
  if (pref === 'dark') return true;
  if (pref === 'light') return false;
  return !!(_themeMQ && _themeMQ.matches);
}
export function applyTheme(settings) {
  if (typeof document === 'undefined') return;
  const dark = themeIsDark(settings);
  const root = document.documentElement;
  root.classList.toggle('theme-dark', dark);
  root.classList.toggle('theme-light', !dark);
  root.dataset.theme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0b1418' : '#0f343d');
}
if (W && W.matchMedia) {
  _themeMQ = W.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => { try { if (W.__game) applyTheme(W.__game.settings); } catch { /* ignore */ } };
  if (_themeMQ.addEventListener) _themeMQ.addEventListener('change', onChange);
  else if (_themeMQ.addListener) _themeMQ.addListener(onChange);
}

// ------------------------------------------------------------ стиль карты, оверлеи, стрим, режиссёр
export function applyLook(game) {
  const r = game.renderer;
  const s = game.settings || {};
  const u = ui(game);
  if (r) {
    const style = s.video && s.video.mapStyle;
    if (style && typeof r.setStyle === 'function' && r._style !== style && typeof r._styleOf === 'function' && r._styleOf() !== style) {
      try { r.setStyle(style); } catch (err) { console.warn('extras style', err); }
    }
    const ov = u.overlays || {};
    if (typeof r.setOverlays === 'function') {
      try { r.setOverlays(Object.fromEntries(Object.keys(ov).map(k => [k, !!ov[k]]))); } catch { /* ignore */ }
    }
    r.directorEnabled = !!u.director;
  }
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('stream-mode', !!u.streamMode);
    const mm = document.getElementById('minimap-wrap');
    if (mm) mm.classList.toggle('hidden', u.minimap === false || !!u.streamMode || !game.world);
  }
}

// ------------------------------------------------------------ обёртка методов
function wrap(game, name, after) {
  const orig = game[name];
  if (typeof orig !== 'function' || orig._xWrapped) return false;
  const fn = function (...args) {
    const r = orig.apply(this, args);
    try { after.call(this, r, args); } catch (err) { console.warn('extras:' + name, err); }
    return r;
  };
  fn._xWrapped = true;
  fn._orig = orig;
  game[name] = fn;
  return true;
}

// ------------------------------------------------------------ вкладки боковой панели (п. 90)
let _tabs = null;
function ensureTabs(game) {
  if (_tabs || typeof document === 'undefined') return _tabs;
  const insp = document.getElementById('inspector');
  if (!insp) return null;
  const bar = h('div', { id: 'insp-tabs', class: 'insp-tabs hidden', role: 'tablist', 'aria-label': 'Боковая панель' });
  const mk = (id, ico, label, title) => {
    const b = h('button', { class: 'insp-tab', type: 'button', role: 'tab', dataset: { tab: id }, title },
      h('span', { 'aria-hidden': 'true', text: ico }), h('span', { text: label }));
    b.addEventListener('click', () => {
      if (id === 'inspector') { setActiveTab('inspector'); return; }
      if (id === 'chronicle') { setActiveTab('chronicle'); game.openChronicle(); return; }
      if (id === 'notebook') { setActiveTab('notebook'); game.openSidePanel('notebook'); }
    });
    return b;
  };
  bar.append(
    mk('inspector', '📋', 'Инспектор', 'Выбранная сущность'),
    mk('chronicle', '📜', 'Летопись', 'Последние события мира'),
    mk('notebook', '🗒️', 'Заметки', 'Быстрые заметки'),
  );
  insp.parentNode.insertBefore(bar, insp);
  _tabs = bar;
  return bar;
}
function setActiveTab(id) {
  if (!_tabs) return;
  for (const b of _tabs.querySelectorAll('.insp-tab')) {
    const on = b.dataset.tab === id;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  }
}

// ------------------------------------------------------------ хлебные крошки хода (п. 94)
let _crumbs = null;
function updateCrumbs(game) {
  const box = document.getElementById('turn-box');
  if (!box) return;
  if (!_crumbs || !_crumbs.isConnected) {
    _crumbs = h('div', { id: 'turn-crumbs', class: 'turn-crumbs', 'aria-label': 'Ход партии' });
    box.appendChild(_crumbs);
  }
  const w = game.world;
  if (!w) { _crumbs.classList.add('hidden'); return; }
  _crumbs.classList.remove('hidden');
  const age = w.epoch && BALANCE.ages && BALANCE.ages[w.epoch];
  const ageRu = age ? (age.ru || age.name || w.epoch) : '';
  const phase = w.turn.phase;
  const def = w.turn.cardId ? (CARD_MAP[w.turn.cardId] || null) : null;
  let phaseTxt = '';
  if (w.freeDraw || phase === 'freedraw') phaseTxt = 'Свободное рисование';
  else if (phase === 'offer') phaseTxt = def ? `Карта: ${def.ru || def.name || def.id}` : 'Выбор карты';
  else if (phase === 'active') phaseTxt = 'Ход идёт';
  else if (phase === 'council') phaseTxt = 'Совет мудрецов';
  else if (phase === 'done') phaseTxt = 'Ход завершён';
  else phaseTxt = phase || '';
  const parts = [];
  parts.push(`🗺️ ${w.mapTitle || w.mapId || 'Карта'}`);
  parts.push(`Ход ${w.turnNumber || 1}`);
  if (ageRu) parts.push(`⏳ ${ageRu}${w.epochTurnsLeft > 0 ? ` · ещё ${w.epochTurnsLeft}` : ''}`);
  if (phaseTxt) parts.push(phaseTxt);
  _crumbs.innerHTML = '';
  parts.forEach((p, i) => {
    if (i) _crumbs.appendChild(h('span', { class: 'crumb-sep', 'aria-hidden': 'true', text: '›' }));
    const [a, ...rest] = p.split(' ');
    const last = i === parts.length - 1;
    const c = h('span', { class: `crumb${last ? ' cur' : ''}` }, h('span', { class: 'crumb-ico', 'aria-hidden': 'true', text: a }), ' ', rest.join(' '));
    if (i === 1) c.title = `Номер хода: ${w.turnNumber || 1}`;
    _crumbs.appendChild(c);
  });
}

// ------------------------------------------------------------ «Что дальше?» (п. 101)
let _nextEl = null;
let _nextKey = '';
let _nextDismissed = '';
function phaseKeyOf(game) {
  const w = game.world;
  if (!w) return '';
  return `${w.turnNumber}|${w.turn.phase}|${w.freeDraw ? 'fd' : ''}|${w.turn.action ? w.turn.action.kind + ':' + (w.turn.action.mode || '') : ''}|${w.isFirstDraw && w.isFirstDraw() ? 'first' : ''}`;
}
function nextInfo(game) {
  const w = game.world;
  const T = !!game.isTouch;
  const out = { title: '', steps: [], actions: [] };
  if (!w) return out;
  const phase = w.turn.phase;
  if (w.isFirstDraw && w.isFirstDraw() && !w.freeDraw) {
    out.title = 'Основать первую нацию';
    out.steps.push(T ? 'Коснитесь карты или нажмите «Случайная нация».' : 'Кликните по карте в подходящем месте или нажмите «Случайная нация».');
    out.steps.push('Потом разыграйте карту хода и нарисуйте её территорию.');
    return out;
  }
  if (w.freeDraw || phase === 'freedraw') {
    out.title = 'Свободное рисование';
    out.steps.push('Выберите нацию и рисуйте без карт и запаса кисти. Когда закончите — выключите свободное рисование.');
    out.actions.push({ label: 'Выключить свободное рисование', run: () => document.getElementById('btn-free-draw')?.click() });
    return out;
  }
  if (phase === 'offer') {
    const def = w.turn.cardId ? CARD_MAP[w.turn.cardId] : null;
    out.title = def ? `Карта хода: ${def.ru || def.name}` : 'Разыграйте карту хода';
    if (def && def.desc) out.steps.push(def.desc);
    out.steps.push('Не нравится карта? Нажмите «Другая карта», «Сжечь карту» (даст +20% запаса кисти) или «Разыграть карту».');
    out.actions.push({ label: '▶ Разыграть карту', primary: true, run: () => game.onPlayCard?.() });
    out.actions.push({ label: 'Другая карта', run: () => game.onRefresh?.() });
    return out;
  }
  if (phase === 'council') {
    out.title = 'Совет мудрецов';
    out.steps.push('Выберите одну из вытянутых карт в открывшемся окне — остальные сгорят.');
    return out;
  }
  if (phase === 'active') {
    const a = w.turn.action;
    const dp = w.turn.budgetMax > 0 ? `Запас кисти: ${Math.ceil(Math.max(0, w.turn.budget))} / ${Math.round(w.turn.budgetMax)}.` : '';
    const mode = a ? a.mode : '';
    if (mode === 'expand') {
      out.title = 'Нарисуйте территорию';
      out.steps.push(T ? 'Зажмите палец на карте: своя земля бесплатна, чужая — дороже (вне своей земли нужен переключатель «Только по своей земле»).' : 'Зажмите ЛКМ и ведите по карте: своя земля бесплатна, чужая — дороже (вне своей территории удерживайте Ctrl).');
      if (dp) out.steps.push(dp);
    } else if (mode === 'mark') {
      out.title = 'Отметьте клетки для раскола';
      out.steps.push('Заштрихуйте часть территории нации — на этих клетках родится новая страна.');
      if (dp) out.steps.push(dp);
    } else if (mode === 'erase') {
      out.title = 'Сотрите клетки';
      out.steps.push('Проведите по своей земле, чтобы стереть её часть (например, при переселении племени).');
      if (dp) out.steps.push(dp);
    } else if (mode === 'pick') {
      out.title = 'Выберите цель на карте';
      out.steps.push(a && a.kind === 'union' ? 'Кликните по соседней нации, с которой хотите объединиться.' : 'Кликните по нации, на которую хотите распространить религию.');
    } else if (mode === 'place') {
      out.title = (a && a.kind === 'place_fort') ? 'Поставьте форт' : 'Поставьте маркер';
      out.steps.push('Кликните по своей территории в подходящем месте.');
    } else {
      out.title = 'Выполните действие карты';
      out.steps.push(game._hintText || 'Следуйте подсказке на карте хода.');
    }
    if (w.epoch && w.epochTurnsLeft > 0) out.steps.push(`Эпоха закончится через ${w.epochTurnsLeft} ${plural(w.epochTurnsLeft, 'ход', 'хода', 'ходов')} (или досрочно — «Завершить эпоху»).`);
    out.actions.push({ label: '⏭ Завершить ход', primary: true, run: () => game.onEndTurn?.() });
    if (w.canCancel && w.canCancel()) out.actions.push({ label: '↩ Отмена карты', run: () => game.cancelCurrentAction?.() });
    return out;
  }
  if (phase === 'done') {
    out.title = 'Ход завершён';
    out.steps.push('Нажмите «Завершить ход», чтобы получить следующую карту.');
    out.actions.push({ label: '⏭ Завершить ход', primary: true, run: () => game.onEndTurn?.() });
  }
  return out;
}
function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}
function showWhatNext(game) {
  if (!_nextEl || !_nextEl.isConnected) return;
  const w = game.world;
  if (!w || ui(game).streamMode) { _nextEl.classList.add('hidden'); return; }
  const info = nextInfo(game);
  if (!info.title) { _nextEl.classList.add('hidden'); return; }
  _nextEl.innerHTML = '';
  const close = h('button', { class: 'btn btn-ghost btn-sm whatnext-close', type: 'button', text: '✕', title: 'Скрыть подсказку до смены этапа хода' });
  close.addEventListener('click', () => { _nextDismissed = _nextKey; _nextEl.classList.add('hidden'); });
  _nextEl.append(
    h('div', { class: 'whatnext-head' }, h('span', { class: 'whatnext-kicker', text: 'Что дальше?' }), h('b', { class: 'whatnext-title', text: info.title }), close),
  );
  if (info.steps.length) {
    const ul = h('ul', { class: 'whatnext-steps' });
    for (const s of info.steps) ul.appendChild(h('li', { text: s }));
    _nextEl.appendChild(ul);
  }
  if (info.actions.length) {
    const row = h('div', { class: 'row gap wrap whatnext-actions' });
    for (const a of info.actions) {
      const b = h('button', { class: `btn btn-sm${a.primary ? ' btn-primary' : ''}`, type: 'button', text: a.label });
      b.addEventListener('click', () => { try { a.run(); } catch (err) { console.warn(err); } });
      row.appendChild(b);
    }
    _nextEl.appendChild(row);
  }
  _nextEl.classList.toggle('hidden', _nextDismissed === _nextKey);
}

// ------------------------------------------------------------ онбординг-квест (п. 102)
const QUEST = [
  { id: 'found', ru: 'Основать первую нацию', hint: 'Кликните по карте', done: (c) => c.nations >= 1 },
  { id: 'play', ru: 'Разыграть первую карту', hint: 'Кнопка «Разыграть карту»', done: (c) => c.cardPlays >= 1 },
  { id: 'expand', ru: 'Расширить границы (8+ клеток)', hint: 'Нарисуйте землю после карты расширения', done: (c) => c.maxArea >= 8 },
  { id: 'faith', ru: 'Основать или принять религию', hint: 'Карты религии или инспектор нации', done: (c) => c.faiths >= 1 },
  { id: 'fort', ru: 'Построить форт', hint: 'Карта форта или инспектор нации', done: (c) => c.forts >= 1 },
  { id: 'epoch', ru: 'Увидеть смену эпохи', hint: 'Доиграйте эпоху или завершите её', done: (c) => c.epochs >= 2 },
  { id: 'note', ru: 'Оставить заметку', hint: 'Разверните инспектор нации → «Заметка»', done: (c) => c.notes >= 1 },
  { id: 'save', ru: 'Сохранить мир', hint: 'Кнопка «Сохранить» или автосохранение', done: (c, g) => !!c.saved || !!g._autosaveInfo },
];
function questCounter(game) {
  const w = game.world;
  const ch = w ? ensureChronicle(w) : null;
  const nations = w ? Object.values(w.nations || {}) : [];
  const dead = w ? (w.deadNations || []) : [];
  const notes = nations.reduce((s, n) => s + (n.notes && n.notes.trim() ? 1 : 0), 0)
    + Object.values(w?.origins || {}).reduce((s, o) => s + (o.notes && o.notes.trim() ? 1 : 0), 0)
    + Object.values(w?.faiths || {}).reduce((s, f) => s + (f.notes && f.notes.trim() ? 1 : 0), 0)
    + (w?.forts || []).reduce((s, f) => s + (f.notes && f.notes.trim() ? 1 : 0), 0)
    + (w?.markers || []).reduce((s, m) => s + (m.notes && m.notes.trim() ? 1 : 0), 0);
  return {
    nations: nations.length + dead.length,
    cardPlays: ch ? (ch.cardPlays || []).length : 0,
    maxArea: Math.max(0, ...nations.map(n => n.area || 0), ...dead.map(d => d.area || 0)),
    faiths: Object.keys(w?.faiths || {}).length,
    forts: (w?.forts || []).length,
    epochs: ch ? Math.max(1, (ch.epochs || []).length + (w?.epoch ? 1 : 0)) : 0,
    notes,
    saved: !!(loadProfile().session && loadProfile().session.saved),
  };
}
function loadQuest() {
  try { return JSON.parse(localStorage.getItem(QUEST_KEY) || '{}') || {}; } catch { return {}; }
}
function saveQuest(q) { try { localStorage.setItem(QUEST_KEY, JSON.stringify(q)); } catch { /* ignore */ } }
let _questEl = null;
function updateQuest(game) {
  if (!_questEl || !_questEl.isConnected) return;
  const w = game.world;
  const u = ui(game);
  if (!w || u.questHidden || u.streamMode) { _questEl.classList.add('hidden'); return; }
  const q = loadQuest();
  const c = questCounter(game);
  let allDone = true;
  let newly = 0;
  for (const step of QUEST) {
    let ok = !!q[step.id];
    if (!ok) { try { ok = !!step.done(c, game); } catch { ok = false; } if (ok) { q[step.id] = Date.now(); newly++; } }
    if (!ok) allDone = false;
  }
  if (newly) {
    saveQuest(q);
    for (const step of QUEST) if (q[step.id] && Date.now() - q[step.id] < 1500) toast(`✅ Квест: ${step.ru}`, 'ok', 3200);
  }
  if (allDone) {
    if (!q._completed) { q._completed = Date.now(); saveQuest(q); toast('🎓 Онбординг пройден! Дальше — просто играйте и пишите свою историю.', 'ok', 5200); }
    _questEl.classList.add('hidden');
    return;
  }
  _questEl.classList.remove('hidden');
  const doneCount = QUEST.filter(step => q[step.id]).length;
  _questEl.innerHTML = '';
  const collapseBtn = h('button', { class: 'btn btn-ghost btn-sm quest-collapse', type: 'button', text: q._collapsed ? '▸' : '▾', title: q._collapsed ? 'Развернуть квест' : 'Свернуть квест' });
  collapseBtn.addEventListener('click', () => { const qq = loadQuest(); qq._collapsed = !qq._collapsed; saveQuest(qq); updateQuest(game); });
  const hideBtn = h('button', { class: 'btn btn-ghost btn-sm quest-hide', type: 'button', text: '✕', title: 'Скрыть квест новичка (можно вернуть в настройках)' });
  hideBtn.addEventListener('click', () => { ui(game).questHidden = true; game.applySettings?.(); updateQuest(game); });
  _questEl.append(h('div', { class: 'quest-head' }, collapseBtn, h('b', { text: 'Квест новичка' }), h('span', { class: 'quest-count', text: `${doneCount}/${QUEST.length}` }), hideBtn));
  if (!q._collapsed) {
    const ul = h('ul', { class: 'quest-list' });
    for (const step of QUEST) {
      const ok = !!q[step.id];
      ul.appendChild(h('li', { class: ok ? 'done' : '' }, h('span', { class: 'quest-ico', text: ok ? '✅' : '○' }), h('span', { text: step.ru }), !ok ? h('small', { text: step.hint }) : null));
    }
    _questEl.appendChild(ul);
  }
}

// ------------------------------------------------------------ подсказки первого раза (п. 104)
function maybeHint(key, text) {
  let seen = {};
  try { seen = JSON.parse(localStorage.getItem(HINTS_KEY) || '{}') || {}; } catch { seen = {}; }
  if (seen[key]) return false;
  seen[key] = Date.now();
  try { localStorage.setItem(HINTS_KEY, JSON.stringify(seen)); } catch { /* ignore */ }
  toast(`💡 ${text}`, 'info', 6500);
  return true;
}
function runHints(game) {
  const w = game.world;
  if (!w || ui(game).hintsOff) return;
  if (w.turn.phase === 'offer' && !w.freeDraw) maybeHint('offer', 'Разыграйте карту хода кнопкой «Разыграть карту» (ПК: Enter? нет — кнопка; ещё можно «Другая карта» или «Сжечь карту»).');
  const a = w.turn.action;
  if (w.turn.phase === 'active' && a && a.mode === 'expand') maybeHint('expand', game.isTouch ? 'Рисуйте пальцем по карте: своя земля бесплатна, чужая дороже.' : 'Рисуйте, зажав ЛКМ. Своя земля бесплатна, чужая — дороже; вне своей земли удерживайте Ctrl.');
  if (w.turn.phase === 'active' && a && a.mode === 'mark') maybeHint('mark', 'Заштрихуйте часть территории нации — на этих клетках появится новая страна.');
  if (w.turn.phase === 'active' && a && a.mode === 'pick') maybeHint('pick', 'Кликните по нации на карте, чтобы выбрать цель.');
  if (w.turn.phase === 'active' && a && a.mode === 'place') maybeHint('place', 'Кликните по своей территории, чтобы разместить объект.');
  if ((w.turnNumber || 1) >= 3) maybeHint('hotkeys', 'Подсказка: Ctrl+K — командная палитра, ? — все горячие клавиши, T — летопись.');
  if (game.settings?.mechanics?.tutorialMode && !window.__loreHintShown) { window.__loreHintShown = true; }
}

// ------------------------------------------------------------ мини-карта (п. 81)
let _mm = null, _mmLastRect = null, _mmTimer = 0;
function ensureMinimap(game) {
  if (_mm || typeof document === 'undefined') return _mm;
  const app = document.getElementById('app');
  if (!app) return null;
  const canvas = h('canvas', { class: 'minimap-canvas', width: 220, height: 130, 'aria-label': 'Мини-карта мира' });
  const wrapEl = h('div', { id: 'minimap-wrap', class: 'panel hidden', title: 'Мини-карта: клик — перейти к месту' }, canvas);
  app.appendChild(wrapEl);
  canvas.addEventListener('click', (ev) => {
    const r = game.renderer;
    if (!r || typeof r.miniMapToWorld !== 'function') return;
    const b = canvas.getBoundingClientRect();
    const px = (ev.clientX - b.left) * (canvas.width / b.width);
    const py = (ev.clientY - b.top) * (canvas.height / b.height);
    const p = r.miniMapToWorld(px, py, _mmLastRect);
    if (p) { try { r.jumpToPoint(p.x, p.y); game.audio?.play?.('click'); } catch { /* ignore */ } }
  });
  _mm = wrapEl;
  const tick = () => {
    const g = W && W.__game;
    try {
      if (g && g._booted && _mm) {
        const vis = g.world && !_mm.classList.contains('hidden');
        if (vis) {
          const r = g.renderer;
          if (r && typeof r.drawMiniMapWithView === 'function') {
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            _mmLastRect = r.drawMiniMapWithView(ctx, 0, 0, canvas.width, canvas.height, { minSize: 2 }) || _mmLastRect;
          }
        }
      }
    } catch { /* ignore */ }
    _mmTimer = W.requestAnimationFrame ? W.requestAnimationFrame(() => setTimeout(tick, 180)) : 0;
  };
  if (W) tick();
  return wrapEl;
}

// ------------------------------------------------------------ сводное обновление
let _lastPhaseKey = '', _lastProfileAt = 0;
function updateExtras(game) {
  if (!game.world) {
    if (_tabs) _tabs.classList.add('hidden');
    _nextEl?.classList.add('hidden');
    _questEl?.classList.add('hidden');
    updateCrumbs(game);
    applyLook(game);
    return;
  }
  const tabs = ensureTabs(game);
  if (tabs) tabs.classList.remove('hidden');
  updateCrumbs(game);
  // «Что дальше?»: показываем при смене этапа хода.
  const pk = phaseKeyOf(game);
  if (pk !== _lastPhaseKey) {
    const w = game.world;
    const oldTurn = _lastPhaseKey.split('|')[0];
    const newTurn = pk.split('|')[0];
    const phase = w.turn.phase;
    _lastPhaseKey = pk;
    _nextKey = pk;
    if (phase === 'active' || phase === 'provide' || phase === 'done') { _nextDismissed = ''; }
    if (phase === 'done' && oldTurn && oldTurn !== newTurn) _nextDismissed = '';
  }
  showWhatNext(game);
  updateQuest(game);
  runHints(game);
  applyLook(game);
  // Профиль/медали/спринт — не чаще раза в 2.5 с.
  const now = Date.now();
  if (now - _lastProfileAt > 2500) {
    _lastProfileAt = now;
    try { recordWorld(game); trackSprint(game); } catch (err) { console.warn('extras meta', err); }
  }
  try { maybeShowWhatsNew(game); } catch { /* ignore */ }
}

// ------------------------------------------------------------ горячие клавиши (п. 92)
function isTyping(ev) {
  const t = ev.target;
  if (!t) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}
function bindHotkeys(game) {
  if (W.__wsHotkeysBound) return;
  W.__wsHotkeysBound = true;
  W.addEventListener('keydown', (ev) => {
    if (ev.defaultPrevented) return;
    if (isTyping(ev)) return;
    const mod = ev.ctrlKey || ev.metaKey;
    const key = ev.key;
    const lower = key.length === 1 ? key.toLowerCase() : key;
    const hasModal = !!document.querySelector('.modal-backdrop');
    // Ctrl+K и «/» — палитра (даже поверх окна меню, но не поверх другой модалки).
    if (mod && lower === 'k') {
      if (hasModal) return;
      ev.preventDefault(); ev.stopPropagation();
      openPalette(game);
      return;
    }
    if (hasModal) return;
    if (mod && lower === 'z' && !ev.shiftKey && !ev.altKey) {
      const w = game.world;
      if (w && typeof w.canCancel === 'function' && w.canCancel()) { ev.preventDefault(); game.cancelCurrentAction?.(); }
      return;
    }
    if (mod || ev.altKey) return;
    if (key === '/') { ev.preventDefault(); ev.stopPropagation(); openPalette(game); return; }
    if (key === '?') { ev.preventDefault(); ev.stopPropagation(); openHotkeysModal(); return; }
    const w = game.world;
    if (!w) return;
    if (key === 'Escape') return;
    switch (lower) {
      case 'n': ev.preventDefault(); document.getElementById('btn-random-nation')?.click(); break;
      case 't': ev.preventDefault(); game.openChronicle?.(); break;
      case 'e': if (w.epoch) { ev.preventDefault(); game.onEndAge?.(); } break;
      case 'm': {
        ev.preventDefault();
        const btns = $$('.mode-btn[data-mode]');
        if (!btns.length) break;
        const idx = btns.findIndex(b => b.classList.contains('active'));
        btns[(idx + 1 + btns.length) % btns.length].click();
        break;
      }
      case 'f': {
        const sel = w.selectedNation ? w.selectedNation() : (w.nations[w.selectedNationId] || null);
        if (sel) { ev.preventDefault(); game.renderer?.flyToNation?.(sel.id); }
        break;
      }
      default: break;
    }
  }, true);
}

// ------------------------------------------------------------ редактор: настройки/тема/стрим
function bindMenuButtons(game) {
  const wiz = document.getElementById('btn-party-wizard');
  if (wiz && !wiz._bound) {
    wiz._bound = true;
    wiz.addEventListener('click', () => openPartyWizard(game));
  }
  const pal = document.getElementById('btn-menu-palette');
  if (pal && !pal._bound) {
    pal._bound = true;
    pal.addEventListener('click', () => openPalette(game));
  }
  const rulesBtn = document.getElementById('btn-menu-rules');
  if (rulesBtn && !rulesBtn._bound) {
    rulesBtn._bound = true;
    rulesBtn.addEventListener('click', () => openRulesModal());
  }
  const scenBtn = document.getElementById('btn-menu-scenario-editor');
  if (scenBtn && !scenBtn._bound) {
    scenBtn._bound = true;
    scenBtn.addEventListener('click', () => openScenarioEditor(game));
  }
  const quick = document.getElementById('btn-quick-soup');
  if (quick && !quick._bound) {
    quick._bound = true;
    quick.addEventListener('click', () => startQuickSoup(game, quick));
  }
}

// ------------------------------------------------------------ Быстрая партия / Quick Soup (п. 140)
// Случайная карта + рецепт супа + сид + 3–5 стартовых наций одним нажатием.
export async function startQuickSoup(game, btn = null) {
  if (!game) return false;
  const old = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = '🍜 Варим…'; }
  try {
    const md = await import('../core/mapdata.js');
    const soup = md.pickQuickSoup();
    if (soup.preset) {
      try {
        const st = await import('./settings.js');
        if (typeof st.applyPresetInPlace === 'function' && game.settings) {
          st.applyPresetInPlace(game.settings, soup.preset);
          game.applySettings?.();
        }
      } catch (err) { console.warn('quick soup preset', err); }
    }
    const world = await md.buildQuickSoupWorld(soup, game.settings);
    game.startWorld(world, { skipFirstDialog: true });
    toast(`Быстрая партия: ${soup.desc.titleRu || soup.desc.title || soup.mapId} · ${soup.preset ? (soup.preset.ru || soup.preset.id) : 'классика'} · сид ${soup.seed} · наций ${soup.nations}.`, 'ok', 4800);
    return true;
  } catch (err) {
    console.error(err);
    toast('Не удалось собрать быструю партию: ' + (err && err.message ? err.message : err), 'err', 4500);
    return false;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = old || '🍜 Быстрая партия'; }
  }
}

// ------------------------------------------------------------ Печатный «Атлас мира» (п. 84)
// Вёрстку делает renderer.buildAtlas/printAtlas/downloadAtlas (п. 84): карта, летопись, рейтинг, религии и происхождения.
export function openAtlasModal(game) {
  const r = game && game.renderer;
  if (!game.world || !r || typeof r.buildAtlas !== 'function') {
    toast('Атлас доступен внутри партии: начните мир и откройте кнопку «Атлас».', 'info');
    return;
  }
  const labelsChk = h('input', { type: 'checkbox' });
  labelsChk.checked = true;
  const scaleSel = h('select', {}, [1, 2, 3].map(v => h('option', { value: String(v), text: `${v}×`, selected: v === 2 })));
  const opts = () => ({ labels: labelsChk.checked, scale: Number(scaleSel.value) || 2 });
  const printBtn = h('button', { class: 'btn btn-primary', type: 'button', text: '🖨 Печать / PDF', title: 'Открыть вёрстку в новом окне и вызвать печать; в диалоге выберите «Сохранить как PDF»' });
  printBtn.addEventListener('click', () => {
    let ok = false;
    try { ok = r.printAtlas(opts()); } catch (err) { console.warn('printAtlas', err); }
    if (!ok) {
      toast('Браузер заблокировал новое окно — сохраняем атлас HTML-файлом.', 'warn', 4500);
      const a = r.downloadAtlas(opts());
      if (a) toast('Атлас сохранён как HTML: откройте его и нажмите Ctrl+P → «Сохранить как PDF».', 'ok', 5000);
      else toast('Не удалось построить атлас.', 'err');
    }
  });
  const htmlBtn = h('button', { class: 'btn', type: 'button', text: '⬇ Скачать HTML', title: 'Автономный HTML-файл атласа: карта, летопись, рейтинг, религии; печатается из браузера' });
  htmlBtn.addEventListener('click', () => {
    const a = r.downloadAtlas(opts());
    if (a) toast('Атлас сохранён: откройте HTML-файл и нажмите Ctrl+P → «Сохранить как PDF».', 'ok', 5000);
    else toast('Не удалось построить атлас.', 'err');
  });
  const w = game.world;
  const pages = ['Страница-карта: весь мир с подписями, легендой наций и гербами', 'Страница-летопись: главные события партии', 'Страница-рейтинг: нации по площади и площади с долями', 'Религии и происхождения', 'Исчезнувшие нации'];
  const body = h('div', { class: 'col gap atlas-box' },
    h('p', { text: `Сувенирный атлас мира «${w.mapTitle || w.mapId || 'Мир'}» (ход ${w.turnNumber || 1}). Вёрстка A4 с разрывами страниц — для печати или PDF.` }),
    h('ul', { class: 'atlas-pages' }, ...pages.map(p => h('li', { text: p }))),
    h('div', { class: 'row gap wrap' },
      h('label', { class: 'row gap' }, h('span', { class: 'small muted', text: 'Масштаб карты' }), scaleSel),
      h('label', { class: 'row gap' }, labelsChk, h('span', { class: 'small muted', text: 'Подписи наций на карте' }))),
    h('div', { class: 'row gap wrap' }, printBtn, htmlBtn),
    h('div', { class: 'small muted', text: 'Если после нажатия «Печать / PDF» окно не открылось — разрешите всплывающие окна или воспользуйтесь «Скачать HTML».' }),
  );
  openModal({ title: '🖨 Печатный «Атлас мира»', body, buttons: [{ label: 'Закрыть' }] });
}

// ------------------------------------------------------------ мобильные жесты (п. 105)
function bindGestures(game) {
  if (typeof document === 'undefined' || W.__wsGesturesBound) return;
  W.__wsGesturesBound = true;
  // Свайп вниз по шторке «Меню» — закрыть.
  const sheet = document.getElementById('mobile-sheet');
  if (sheet) {
    let sy = null, dy = 0;
    sheet.addEventListener('touchstart', (ev) => { if (ev.touches.length === 1) { sy = ev.touches[0].clientY; dy = 0; } }, { passive: true });
    sheet.addEventListener('touchmove', (ev) => {
      if (sy == null || ev.touches.length !== 1) return;
      const y = ev.touches[0].clientY;
      const body = document.getElementById('sheet-body');
      const atTop = !body || body.scrollTop <= 0;
      if (atTop && y > sy) { dy = y - sy; sheet.style.transform = `translateY(${Math.min(dy, 120)}px)`; }
    }, { passive: true });
    const end = () => {
      if (sy == null) return;
      sheet.style.transform = '';
      sheet.style.transition = '';
      if (dy > 70) document.getElementById('sheet-close')?.click();
      sy = null; dy = 0;
    };
    sheet.addEventListener('touchend', end, { passive: true });
    sheet.addEventListener('touchcancel', () => { sheet.style.transform = ''; sy = null; dy = 0; }, { passive: true });
  }
  // Двойной тап по карте — сброс масштаба к обзору (только без активного рисования и не по кнопкам).
  const canvas = document.getElementById('map-canvas');
  if (canvas) {
    let lastTap = 0, lastX = 0, lastY = 0;
    canvas.addEventListener('touchend', (ev) => {
      if (!ev.changedTouches || ev.changedTouches.length !== 1) return;
      const t = ev.changedTouches[0];
      const now = Date.now();
      const w = game.world;
      const drawing = w && (w.turn.action && ['expand', 'mark', 'erase'].includes(w.turn.action.mode) && (w.turn.phase === 'active' || w.freeDraw));
      if (now - lastTap < 320 && Math.hypot(t.clientX - lastX, t.clientY - lastY) < 30 && !drawing) {
        lastTap = 0;
        try { game.renderer?.cancelCameraAnim?.(); game.renderer?.fitMap?.(); toast('Масштаб сброшен к обзору.', 'info', 1800); } catch { /* ignore */ }
      } else { lastTap = now; lastX = t.clientX; lastY = t.clientY; }
    }, { passive: true });
  }
}

// ------------------------------------------------------------ точка входа
export function setupUiExtras(game) {
  if (!game || game._extrasInstalled) return;
  game._extrasInstalled = true;
  if (W) W.__game = W.__game || game;

  // Тема, стиль, оверлеи.
  applyTheme(game.settings);
  ensureMinimap(game);

  // Элементы-контейнеры.
  if (typeof document !== 'undefined') {
    const app = document.getElementById('app');
    if (app) {
      _nextEl = h('section', { id: 'what-next', class: 'panel whatnext hidden', 'aria-live': 'polite', 'aria-label': 'Что дальше?' });
      _questEl = h('section', { id: 'quest-panel', class: 'panel quest hidden', 'aria-label': 'Квест новичка' });
      app.append(_nextEl, _questEl);
    }
  }

  // Режим стрима.
  game.toggleStreamMode = function () {
    const u = ui(game);
    u.streamMode = !u.streamMode;
    if (u.streamMode) { const q = loadQuest(); if (!q._collapsed) { q._collapsed = true; saveQuest(q); } }
    applyLook(game);
    toast(u.streamMode ? 'Режим стрима включён: второстепенные панели скрыты.' : 'Режим стрима выключен.', 'info');
    try { game.applySettings?.(); } catch { /* ignore */ }
    if (game.refreshUI) game.refreshUI();
    return u.streamMode;
  };

  // Стили/тема применяются и после applySettings.
  wrap(game, 'applySettings', function () {
    applyTheme(this.settings);
    applyLook(this);
  });

  // openSidePanel: новые разделы + синхронизация вкладок.
  wrap(game, 'openSidePanel', function (r, args) {
    const panel = args[0];
    if (panel === 'settings' || panel === 'notebook' || panel === 'saves' || panel === 'lists' || panel === 'dead' || panel === 'leaderboard') setActiveTab('inspector');
  });
  const origOpenSidePanel = game.openSidePanel;
  const EXTRA_PANELS = {
    atlas: (g) => openAtlasModal(g),
    scenario: (g) => openScenarioEditor(g),
    cauldron: (g) => { setActiveTab("inspector"); openCauldronModal(g); },
    forecast: (g) => { setActiveTab("inspector"); openForecastModal(g); },
    origintree: (g) => { setActiveTab("inspector"); openOriginTreeModal(g); },
    rules: (g) => openRulesModal(),
    hotkeys: (g) => openHotkeysModal(),
    whatsnew: (g) => openWhatsNewModal(g),
    profile: (g) => { setActiveTab('inspector'); openProfileModal(g); },
    museum: (g) => { setActiveTab('inspector'); openMuseumModal(g); },
    sprint: (g) => openSprintModal(g),
    wizard: (g) => openPartyWizard(g),
    palette: (g) => openPalette(g),
  };
  game.openSidePanel = function (panel, ...rest) {
    if (EXTRA_PANELS[panel]) {
      try { this.audio?.unlock?.(); } catch { /* ignore */ }
      EXTRA_PANELS[panel](this);
      return;
    }
    return origOpenSidePanel.call(this, panel, ...rest);
  };

  // Старт мира: стиль, оверлеи, режиссёр, «Что нового».
  wrap(game, 'startWorld', function () {
    applyLook(this);
  });
  // Завершение хода: обновить «Что дальше?» сразу после.
  wrap(game, 'onEndTurn', function () { setTimeout(() => { try { this.refreshUI(); } catch { /* ignore */ } }, 60); });
  // Летопись: подсветить вкладку.
  wrap(game, 'openChronicle', function () { setActiveTab('chronicle'); });
  // showMenu: кнопки мастера/палитры.
  wrap(game, 'showMenu', function () { bindMenuButtons(this); });
  // refreshUI: всё сводное.
  wrap(game, 'refreshUI', function () { updateExtras(this); });

  bindHotkeys(game);
  bindMenuButtons(game);
  bindGestures(game);

  // Если мир уже есть (хук поставлен после старта) — обновить.
  if (game.world) { try { updateExtras(game); } catch (err) { console.warn(err); } }
}

export { openNationHistoryModal, openPalette, openPartyWizard, openRulesModal, openHotkeysModal, openWhatsNewModal, openProfileModal, openMuseumModal, openSprintModal, HOTKEYS };
