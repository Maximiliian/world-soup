// DOM-хелперы: элементы, тосты, модальные окна, подтверждения, тултипы, экран загрузки.
import { FACTS } from '../config/content.js';

export function $(sel, root = document) { return root.querySelector(sel); }
export function $$(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// h('div', {class:'x', text:'...', onclick: fn, dataset:{k:v}, style:{...}, title:'...'}, child1, child2)
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'onclick' || k === 'oninput' || k === 'onchange' || k === 'onkeydown' || k === 'onkeyup' || k === 'onpointerdown' || k === 'onpointermove' || k === 'onpointerup') {
        el.addEventListener(k.slice(2), v);
      } else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'value' || k === 'type' || k === 'placeholder' || k === 'min' || k === 'max' || k === 'step' || k === 'for' || k === 'id' || k === 'title' || k === 'autocomplete' || k === 'spellcheck') {
        if (k === 'value') el.value = v; else el[k] = v;
      } else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const ch of children.flat(Infinity)) {
    if (ch == null || ch === false) continue;
    el.appendChild(typeof ch === 'string' || typeof ch === 'number' ? document.createTextNode(String(ch)) : ch);
  }
  return el;
}

// ------------------------------------------------------------ toasts
let toastLimit = 4;
export function setToastLimit(n) { toastLimit = Math.max(1, n | 0); }
export function toast(text, kind = 'info', ms = 3200) {
  const root = document.getElementById('toasts');
  if (!root) return;
  // Дедупликация: одинаковый тост не копится — обновляем таймер уже показанного.
  let el = Array.from(root.children).find((c) => c.dataset.toastText === String(text) && c.dataset.toastKind === kind);
  if (el) {
    if (el._toastTimer) clearTimeout(el._toastTimer);
    if (el._toastHideTimer) clearTimeout(el._toastHideTimer);
    el.style.opacity = '';
    el.style.transition = '';
  } else {
    while (root.children.length >= toastLimit) root.firstChild.remove();
    el = h('div', { class: `toast ${kind === 'info' ? '' : kind}`, text });
    el.dataset.toastText = String(text);
    el.dataset.toastKind = kind;
    root.appendChild(el);
  }
  el._toastHideTimer = setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; }, Math.max(300, ms - 250));
  el._toastTimer = setTimeout(() => el.remove(), ms);
}

// ------------------------------------------------------------ подсказки при наведении (настройка «Подсказки при наведении»)
let _tipsEnabled = true;
let _titleObserver = null;
export function tooltipsEnabled() { return _tipsEnabled; }
// Включает/выключает и HTML-подсказки (infoTip), и нативные title: при выключении title
// временно переносятся в data-tip-title (включая появляющиеся позже), при включении — возвращаются.
export function setTooltipsEnabled(v) {
  const on = v !== false;
  if (_tipsEnabled === on) return;
  _tipsEnabled = on;
  document.documentElement.classList.toggle('no-tips', !on);
  if (!on) {
    hideTooltip();
    for (const el of document.querySelectorAll('[title]')) {
      if (!el.hasAttribute('data-tip-title')) el.setAttribute('data-tip-title', el.getAttribute('title'));
      el.removeAttribute('title');
    }
    if (!_titleObserver && typeof MutationObserver !== 'undefined') {
      const scrub = (el) => {
        if (!el || el.nodeType !== 1 || !el.hasAttribute('title')) return;
        if (!el.hasAttribute('data-tip-title')) el.setAttribute('data-tip-title', el.getAttribute('title'));
        el.removeAttribute('title');
      };
      _titleObserver = new MutationObserver((muts) => {
        if (_tipsEnabled) return;
        for (const m of muts) {
          if (m.type === 'attributes') { scrub(m.target); continue; }
          for (const n of m.addedNodes || []) {
            if (n.nodeType !== 1) continue;
            scrub(n);
            for (const el of n.querySelectorAll ? n.querySelectorAll('[title]') : []) scrub(el);
          }
        }
      });
      _titleObserver.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
    }
  } else {
    if (_titleObserver) { _titleObserver.disconnect(); _titleObserver = null; }
    for (const el of document.querySelectorAll('[data-tip-title]')) {
      const t = el.getAttribute('data-tip-title');
      el.removeAttribute('data-tip-title');
      if (t != null && !el.hasAttribute('title')) el.setAttribute('title', t);
    }
  }
}

export function showTooltip(text, x, y) {
  const tip = document.getElementById('tooltip');
  if (!tip) return;
  if (!_tipsEnabled || !text) { tip.classList.add('hidden'); return; }
  tip.innerHTML = text;
  tip.classList.remove('hidden');
  const r = tip.getBoundingClientRect();
  const ax = Math.min(window.innerWidth - r.width - 8, x + 14);
  const ay = Math.min(window.innerHeight - r.height - 8, y + 16);
  tip.style.left = Math.max(4, ax) + 'px';
  tip.style.top = Math.max(4, ay) + 'px';
}
export function hideTooltip() {
  const tip = document.getElementById('tooltip');
  if (tip) tip.classList.add('hidden');
}

// ------------------------------------------------------------ flash / loading
export function flashScreen() {
  const root = document.getElementById('screen-flash');
  if (!root) return;
  const clone = root.cloneNode(true);
  clone.classList.remove('hidden');
  root.parentNode.replaceChild(clone, root);
  setTimeout(() => clone.classList.add('hidden'), 750);
}

// Короткие подсказки по управлению для экрана загрузки (п. 100).
const CONTROL_TIPS = [
  'Пробел + ЛКМ — панорама карты.',
  'Ctrl + колесо мыши — размер кисти, [ и ] — тоже.',
  'Двойной тап по карте сбрасывает приближение.',
  'Колесо мыши приближает карту к курсору.',
  '«Другая карта» заменяет карту хода, пока вы её не разыграли.',
  'Выбранную нацию можно сменить кликом по её территории.',
  'ПКМ по нации открывает инспектор, не меняя выбранную.',
  'Фильтр в «Списках» ищет нации, происхождения и религии по названию.',
  'Пресеты «Рецепты супа» в настройках меняют характер партии одной кнопкой.',
  'Заметки нации сохраняются вместе с партией.',
  'Режимы карты справа внизу переключают страны, происхождения, религии и форты.',
  'Рисование по своей территории бесплатно и ничего не меняет.',
];
let _lastLoadingLine = '';
function nextLoadingLine() {
  const pool = [];
  for (const f of FACTS) pool.push(f);
  for (const t of CONTROL_TIPS) pool.push('Совет: ' + t);
  if (pool.length < 2) return pool[0] || '';
  let line = pool[Math.floor(Math.random() * pool.length)];
  if (line === _lastLoadingLine) line = pool[(pool.indexOf(line) + 1) % pool.length];
  _lastLoadingLine = line;
  return line;
}

let _loadingHideTimer = null;
export function showLoading(title, text = '', pct = 0) {
  const scr = document.getElementById('loading-screen');
  if (!scr) return;
  if (_loadingHideTimer) { clearTimeout(_loadingHideTimer); _loadingHideTimer = null; }
  scr.classList.remove('hidden');
  const t = document.getElementById('loading-title');
  const x = document.getElementById('loading-text');
  const f = document.getElementById('loading-fill');
  if (t) t.textContent = title;
  if (x) x.textContent = text;
  if (f) f.style.width = Math.max(0, Math.min(100, pct)) + '%';
  // Факт или подсказка по управлению: новый на каждом этапе загрузки.
  const fact = document.getElementById('loading-fact');
  if (fact) fact.textContent = nextLoadingLine();
}
export function hideLoading(delay = 0) {
  const scr = document.getElementById('loading-screen');
  if (!scr) return;
  const doHide = () => scr.classList.add('hidden');
  if (delay > 0) { _loadingHideTimer = setTimeout(doHide, delay); }
  else doHide();
}

// ------------------------------------------------------------ modals
const modalStack = [];
export function hasOpenModal() { return modalStack.length > 0; }

export function openModal({
  title = '', body = null, buttons = [], wide = false, narrow = false,
  dismissible = true, onClose = null, className = '', backdropClass = '',
} = {}) {
  const root = document.getElementById('modal-root');
  const backdrop = h('div', { class: `modal-backdrop${backdropClass ? ' ' + backdropClass : ''}` });
  const modal = h('div', { class: `modal${wide ? ' wide' : ''}${narrow ? ' narrow' : ''}${className ? ' ' + className : ''}`, role: 'dialog', 'aria-modal': 'true' });
  const head = h('div', { class: 'modal-head' }, h('h2', { text: title }));
  const closeBtn = h('button', { class: 'btn btn-ghost btn-sm', style: { marginLeft: 'auto' }, title: 'Закрыть', text: '✕' });
  head.appendChild(closeBtn);
  const bodyEl = h('div', { class: 'modal-body' });
  if (body instanceof Node) bodyEl.appendChild(body); else if (typeof body === 'string') bodyEl.innerHTML = body;
  const foot = h('div', { class: 'modal-foot' });
  modal.append(head, bodyEl, foot);
  backdrop.appendChild(modal);
  root.appendChild(backdrop);

  let closed = false;
  const api = {
    el: modal, bodyEl, footEl: foot,
    close(result) {
      if (closed) return;
      closed = true;
      backdrop.remove();
      const idx = modalStack.indexOf(api);
      if (idx >= 0) modalStack.splice(idx, 1);
      document.removeEventListener('keydown', onKey, true);
      if (onClose) onClose(result);
    },
    setTitle(t) { head.querySelector('h2').textContent = t; },
  };
  const onKey = (e) => {
    if (e.key === 'Escape' && dismissible && modalStack[modalStack.length - 1] === api) {
      e.stopPropagation();
      api.close(null);
    }
  };
  document.addEventListener('keydown', onKey, true);
  closeBtn.addEventListener('click', () => api.close(null));
  backdrop.addEventListener('pointerdown', (e) => {
    if (e.target === backdrop && dismissible) api.close(null);
  });
  for (const b of buttons) {
    const btn = h('button', { class: `btn ${b.class || ''}`, text: b.label, title: b.title || null });
    btn.addEventListener('click', async () => {
      if (b.onClick) {
        const res = await b.onClick(api);
        if (res === false) return;
      }
      if (b.close !== false) api.close(b.value ?? true);
    });
    foot.appendChild(btn);
  }
  if (!buttons.length) foot.remove();
  modalStack.push(api);
  // автофокус на первый input/кнопку
  setTimeout(() => {
    const f = modal.querySelector('input:not([type=hidden]), select, textarea');
    if (f) { f.focus(); if (f.select && f.type !== 'color' && f.type !== 'checkbox' && f.type !== 'range') f.select(); }
  }, 30);
  return api;
}

export function confirmDialog(title, text, { okText = 'Подтвердить', cancelText = 'Отмена', danger = false } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const modal = openModal({
      title, narrow: true, body: h('p', { text, style: { margin: 0 } }),
      buttons: [
        { label: cancelText, onClick: () => { answered = true; resolve(false); } },
        { label: okText, class: danger ? 'btn-danger' : 'btn-primary', onClick: () => { answered = true; resolve(true); } },
      ],
      onClose: () => { if (!answered) resolve(false); },
    });
    setTimeout(() => { const b = modal.footEl.lastChild; if (b) b.focus(); }, 40);
  });
}

// Диалог с одним полем ввода. validate(value) → {ok, value, error}
export function promptDialog({
  title, label = 'Имя', value = '', placeholder = '', maxLength = 48,
  validate = null, extra = null, okText = 'OK', cancelText = 'Отмена', narrow = true, wide = false,
  onExtraChange = null,
} = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const input = h('input', { class: 'input grow', type: 'text', value, placeholder, maxlength: maxLength, autocomplete: 'off' });
    const errEl = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.1em' } });
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
    if (extra) body.appendChild(extra);
    body.appendChild(h('div', { class: 'form-row' }, h('label', { text: label }), input));
    body.appendChild(errEl);
    const check = () => {
      if (!validate) return { ok: true, value: input.value };
      const r = validate(input.value);
      if (!r.ok) { errEl.textContent = r.error || 'Некорректное значение'; return r; }
      errEl.textContent = '';
      return r;
    };
    if (onExtraChange) onExtraChange(input);
    const submit = (modal) => {
      const r = check();
      if (!r.ok) { input.focus(); return false; }
      answered = true;
      modal.close(true);
      resolve(r.value);
      return true;
    };
    const modal = openModal({
      title, body, narrow, wide,
      buttons: [
        { label: cancelText, onClick: () => { answered = true; resolve(null); } },
        { label: okText, class: 'btn-primary', onClick: (m) => submit(m) },
      ],
      onClose: () => { if (!answered) resolve(null); },
    });
    input.addEventListener('input', () => { errEl.textContent = ''; if (onExtraChange) onExtraChange(input); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); submit(modal); }
    });
    setTimeout(() => { input.focus(); input.select(); }, 40);
    modal.inputEl = input;
  });
}

// Простая форма: fields = [{name, label, type, value, options?, min, max, step, placeholder, colorPair?}]
// Возвращает Promise<{name: value}|null>; validate(values) → строка ошибки или ''
export function formDialog({ title, fields, okText = 'OK', cancelText = 'Отмена', validate = null, note = '', wide = true, extra = null, onChange = null } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
    if (note) body.appendChild(h('p', { class: 'muted small', style: { margin: 0 }, text: note }));
    if (extra) body.appendChild(extra);
    const inputs = {};
    for (const f of fields) {
      let ctrl;
      if (f.type === 'select') {
        ctrl = h('select', { class: 'grow' }, (f.options || []).map(o => h('option', { value: String(o.value), text: o.label, selected: String(o.value) === String(f.value) })));
      } else if (f.type === 'textarea') {
        ctrl = h('textarea', { class: 'grow', rows: f.rows || 3, placeholder: f.placeholder || '', value: f.value ?? '' });
      } else if (f.type === 'checkbox') {
        ctrl = h('input', { type: 'checkbox', checked: !!f.value });
      } else if (f.type === 'color') {
        ctrl = h('input', { type: 'color', value: f.value || '#888888', style: { width: '3.2em', height: '2em', padding: '0', border: '1px solid var(--line)', borderRadius: '6px', background: 'transparent' } });
      } else {
        ctrl = h('input', { class: 'input grow', type: f.type || 'text', value: f.value ?? '', placeholder: f.placeholder || '', min: f.min ?? null, max: f.max ?? null, step: f.step ?? null, maxlength: f.maxLength || 60, autocomplete: 'off' });
      }
      inputs[f.name] = ctrl;
      const row = h('div', { class: 'form-row' }, f.label != null ? h('label', { text: f.label }) : null, ctrl);
      if (f.type === 'checkbox') row.querySelector('label')?.remove();
      if (f.hint) row.appendChild(h('span', { class: 'small muted', text: f.hint }));
      body.appendChild(row);
      if (f.after) body.appendChild(f.after);
      if (onChange) ctrl.addEventListener('change', () => onChange(f.name, ctrl.value, inputs));
    }
    const errEl = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.1em' } });
    body.appendChild(errEl);
    const collect = () => {
      const out = {};
      for (const f of fields) {
        const c = inputs[f.name];
        if (f.type === 'checkbox') out[f.name] = c.checked;
        else if (f.type === 'number' || f.type === 'range') out[f.name] = Number(c.value);
        else out[f.name] = f.type === 'color' ? c.value : c.value.trim();
      }
      return out;
    };
    const submit = (modal) => {
      const vals = collect();
      if (validate) {
        const err = validate(vals);
        if (err) { errEl.textContent = err; return false; }
      }
      answered = true;
      modal.close(true);
      resolve(vals);
      return true;
    };
    const modal = openModal({
      title, body, wide,
      buttons: [
        { label: cancelText, onClick: () => { answered = true; resolve(null); } },
        { label: okText, class: 'btn-primary', onClick: (m) => submit(m) },
      ],
      onClose: () => { if (!answered) resolve(null); },
    });
    modal.el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); submit(modal); }
    });
  });
}

// Цветовой набор: цвет + кнопка «случайный цвет»
export function colorPickerRow(value, { randomize = null } = {}) {
  const wrap = h('div', { class: 'row gap' });
  const inp = h('input', { type: 'color', value: value || '#e05a5a', style: { width: '3.2em', height: '2em', padding: '0', border: '1px solid var(--line)', borderRadius: '6px', background: 'transparent' } });
  wrap.appendChild(inp);
  if (randomize) {
    const btn = h('button', { class: 'btn btn-sm', type: 'button', text: 'Случайный цвет' });
    btn.addEventListener('click', () => { const c = randomize(); if (c) inp.value = c; });
    wrap.appendChild(btn);
  }
  return { wrap, input: inp };
}
