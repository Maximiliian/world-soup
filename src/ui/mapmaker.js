// Map Maker: редактор пользовательских карт 100–1000 px.
// Кисти биомов, ластик воды, Bucket (scanline flood fill), Undo/Redo, сглаженный предпросмотр.
import { BALANCE } from '../config/balance.js';
import { BIOME_COLORS, BIOME_NAMES, BIOME_LIST } from '../config/content.js';
import { buildCustomMapPolygons } from '../core/mapdata.js';
import { saveCustomMap, validateName, downloadJSON, readJSONFile, slugify } from '../core/save.js';
import { h, openModal, toast, confirmDialog } from './dom.js';
import {
  validateMapGrid, encodeMapCode, decodeMapCode, normalizeImportedMap, recordFromState, copyText,
} from './mapshare.js';
import { MAP_TEMPLATES, generateRandomMap } from '../core/mapdata.js';

function rgbCss(b) {
  const c = BIOME_COLORS[b] || BIOME_COLORS[0];
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function gridToStr(grid) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < grid.length; i += chunk) {
    s += String.fromCharCode.apply(null, grid.subarray(i, i + chunk).map(v => 48 + v));
  }
  return s;
}
function strToGrid(str, n) {
  const g = new Uint8Array(n);
  if (!str) return g;
  for (let i = 0; i < n; i++) {
    const v = (str.charCodeAt(i) || 48) - 48;
    g[i] = v >= 1 && v <= 8 ? v : 0;
  }
  return g;
}

// Заливка (Bucket) 4-связная, сканлайновая
function bucketFill(grid, w, h, sx, sy, newVal) {
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return false;
  const startIdx = sy * w + sx;
  const target = grid[startIdx];
  if (target === newVal) return false;
  const stack = [[sx, sy]];
  while (stack.length) {
    let [x, y] = stack.pop();
    let idx = y * w + x;
    if (grid[idx] !== target) continue;
    // влево
    let xl = x;
    while (xl > 0 && grid[idx - 1] === target) { xl--; idx--; }
    // вправо
    let xr = x;
    while (xr < w - 1 && grid[idx + 1] === target) { xr++; idx++; }
    for (let i = xl; i <= xr; i++) grid[y * w + i] = newVal;
    // соседние строки
    for (const ny of [y - 1, y + 1]) {
      if (ny < 0 || ny >= h) continue;
      let i = xl;
      while (i <= xr) {
        if (grid[ny * w + i] === target) {
          stack.push([i, ny]);
          while (i <= xr && grid[ny * w + i] === target) i++;
        } else i++;
      }
    }
  }
  return true;
}

export function openMapMaker(game, existing = null, onSaved = null) {
  const isEdit = !!existing;
  const state = {
    id: existing ? existing.id : null,
    name: existing ? existing.name : 'Моя карта',
    width: existing ? existing.width : 400,
    height: existing ? existing.height : 300,
    created: existing ? existing.created : null,
    grid: existing ? strToGrid(existing.grid, existing.width * existing.height) : null,
    tool: 1, // 1..8 биомы, 0 — вода-ластик, 'bucket'
    brush: 6,
    undo: [],
    redo: [],
    polygons: existing && existing.polygons ? existing.polygons : [],
    dirty: false,
  };
  if (!state.grid) state.grid = new Uint8Array(state.width * state.height);

  const body = h('div', { class: 'maker-wrap' });
  const toolbar = h('div', { class: 'maker-toolbar' });
  body.appendChild(toolbar);
  const group = (label) => {
    const g = h('div', { class: 'maker-group' }, h('span', { class: 'maker-group-label', text: label }));
    toolbar.appendChild(g);
    return g;
  };

  // ---- Группа «Карта»: имя и размер
  const mapGroup = group('Карта');
  const nameInp = h('input', { class: 'input', type: 'text', value: state.name, maxlength: 48, placeholder: 'Название карты', style: { width: '12em' } });
  mapGroup.appendChild(nameInp);

  // ---- Размеры (только для новой карты)
  const sizeWrap = h('span', { class: 'row gap' });
  const wInp = h('input', { class: 'input', type: 'number', min: 100, max: 1000, step: 1, value: state.width, style: { width: '5.2em' }, title: 'Ширина (100–1000 px)' });
  const hInp = h('input', { class: 'input', type: 'number', min: 100, max: 1000, step: 1, value: state.height, style: { width: '5.2em' }, title: 'Высота (100–1000 px)' });
  const applySize = h('button', { class: 'btn btn-sm', text: 'Применить размер', type: 'button' });
  if (isEdit) { wInp.disabled = true; hInp.disabled = true; applySize.disabled = true; applySize.title = 'Размер существующей карты изменить нельзя'; }
  sizeWrap.append(h('span', { class: 'small muted', text: 'Размер:' }), wInp, h('span', { class: 'small muted', text: '×' }), hInp, applySize);
  mapGroup.appendChild(sizeWrap);

  // ---- Группа «Кисти»
  const brushWrap = h('div', { class: 'row gap wrap' });
  group('Кисти').appendChild(brushWrap);
  const toolBtns = [];
  const addToolBtn = (val, text, color) => {
    const b = h('button', { class: `btn btn-sm biome-btn${state.tool === val ? ' active' : ''}`, type: 'button', text, title: val === 'bucket' ? 'Заливка: залить область выбранным биомом (ПКМ — водой)' : (val === 0 ? 'Ластик воды' : BIOME_NAMES[val]) });
    b.style.setProperty('--biome-color', color);
    b.addEventListener('click', () => {
      state.tool = val;
      for (const x of toolBtns) x.classList.toggle('active', x === b);
      updateCursorHint();
    });
    toolBtns.push(b);
    brushWrap.appendChild(b);
    return b;
  };
  addToolBtn(0, 'Вода', rgbCss(0));
  for (const b of BIOME_LIST) addToolBtn(b, BIOME_NAMES[b].split('/')[0], rgbCss(b));
  addToolBtn('bucket', 'Заливка', '#9aa7c2');

  // ---- Группа «Размер кисти»
  const brushSizeGroup = group('Размер кисти');
  const sizeSlider = h('input', { type: 'range', min: 1, max: 40, step: 1, value: state.brush, style: { width: '8em' }, title: 'Размер кисти в px карты' });
  const sizeOut = h('span', { class: 'small', text: String(state.brush), style: { minWidth: '2em', display: 'inline-block' } });
  sizeSlider.addEventListener('input', () => { state.brush = Number(sizeSlider.value); sizeOut.textContent = String(state.brush); updateCursorHint(); });
  brushSizeGroup.append(sizeSlider, sizeOut);

  // ---- Группа «Действия»: Undo / Redo / Очистить
  const actsGroup = group('Действия');
  const undoBtn = h('button', { class: 'btn btn-sm', type: 'button', text: '↩ Отменить', title: 'Отменить (Ctrl+Z)' });
  const redoBtn = h('button', { class: 'btn btn-sm', type: 'button', text: '↪ Повторить', title: 'Повторить (Ctrl+Y)' });
  const clearBtn = h('button', { class: 'btn btn-sm', type: 'button', text: 'Очистить в воду' });
  actsGroup.append(undoBtn, redoBtn, clearBtn);

  // ---- Канвас
  const box = h('div', { class: 'maker-canvas-box' });
  const canvas = h('canvas', { id: 'maker-canvas' });
  box.appendChild(canvas);
  body.appendChild(box);
  const cursorInfo = h('div', { class: 'small muted', text: 'ЛКМ — рисовать, ПКМ — вода. Горячие клавиши: Ctrl+Z / Ctrl+Y.' });
  body.appendChild(cursorInfo);

  // скрытый канвас сетки (w×h)
  const gridCanvas = document.createElement('canvas');
  const gctx = gridCanvas.getContext('2d');
  let gridImg = null;

  function rebuildGridCanvasFull() {
    gridCanvas.width = state.width;
    gridCanvas.height = state.height;
    gridImg = gctx.createImageData(state.width, state.height);
    for (let i = 0; i < state.grid.length; i++) {
      const c = BIOME_COLORS[state.grid[i]] || BIOME_COLORS[0];
      const p = i * 4;
      gridImg.data[p] = c[0]; gridImg.data[p + 1] = c[1]; gridImg.data[p + 2] = c[2]; gridImg.data[p + 3] = 255;
    }
    gctx.putImageData(gridImg, 0, 0);
  }
  function updateGridPixels(cells) {
    if (!gridImg) { rebuildGridCanvasFull(); return; }
    for (const idx of cells) {
      const c = BIOME_COLORS[state.grid[idx]] || BIOME_COLORS[0];
      const p = idx * 4;
      gridImg.data[p] = c[0]; gridImg.data[p + 1] = c[1]; gridImg.data[p + 2] = c[2]; gridImg.data[p + 3] = 255;
    }
    gctx.putImageData(gridImg, 0, 0);
  }

  // Отображаемый размер
  let viewScale = 1, viewW = 400, viewH = 300, dirtyPreview = true;
  function computeView() {
    const maxW = Math.max(200, Math.min(880, window.innerWidth * 0.78));
    const maxH = Math.max(160, Math.min(460, window.innerHeight * 0.46));
    viewScale = Math.min(maxW / state.width, maxH / state.height);
    viewW = Math.max(1, Math.round(state.width * viewScale));
    viewH = Math.max(1, Math.round(state.height * viewScale));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = viewW + 'px';
    canvas.style.height = viewH + 'px';
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
  }

  function recomputeCoast() {
    try {
      state.polygons = buildCustomMapPolygons(state.grid, state.width, state.height);
    } catch (err) {
      console.warn('Не удалось построить контуры:', err);
    }
  }

  const ctx = canvas.getContext('2d');
  function renderPreview() {
    if (!dirtyPreview) return;
    dirtyPreview = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, viewW, viewH);
    // фон-вода + сглаженное растягивание сетки (без квадратных пикселей)
    ctx.fillStyle = rgbCss(0);
    ctx.fillRect(0, 0, viewW, viewH);
    ctx.drawImage(gridCanvas, 0, 0, state.width, state.height, 0, 0, viewW, viewH);
    // лёгкая сглаженная подложка (второй проход с половинной прозрачностью для мягкости краёв)
    ctx.globalAlpha = 0.35;
    ctx.drawImage(gridCanvas, 0, 0, state.width, state.height, 0, 0, viewW, viewH);
    ctx.globalAlpha = 1;
    // векторные берега (marching squares) поверх
    if (state.polygons && state.polygons.length) {
      const sx = viewW / state.width, sy = viewH / state.height;
      const path = new Path2D();
      for (const poly of state.polygons) {
        for (const ring of poly) {
          if (!ring || ring.length < 3) continue;
          path.moveTo((ring[0][0] - 0.5) * sx, (ring[0][1] - 0.5) * sy);
          for (let k = 1; k < ring.length; k++) path.lineTo((ring[k][0] - 0.5) * sx, (ring[k][1] - 0.5) * sy);
          path.closePath();
        }
      }
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(9, 20, 38, 0.55)';
      ctx.lineWidth = 1.3;
      ctx.stroke(path);
      ctx.strokeStyle = 'rgba(236, 246, 255, 0.22)';
      ctx.lineWidth = 0.6;
      ctx.stroke(path);
    }
    // мини-сетка? нет: предпросмотр должен быть без квадратной пиксельности
  }

  function updateUndoButtons() {
    undoBtn.disabled = state.undo.length === 0;
    redoBtn.disabled = state.redo.length === 0;
  }
  const MAX_HISTORY = 18;
  function pushUndo() {
    state.undo.push(state.grid.slice());
    if (state.undo.length > MAX_HISTORY) state.undo.shift();
    state.redo = [];
    state.dirty = true;
    updateUndoButtons();
  }
  function restoreFrom(arr) {
    state.grid = arr.slice();
    rebuildGridCanvasFull();
    recomputeCoast();
    dirtyPreview = true;
    state.dirty = true;
  }
  function doUndo() {
    if (!state.undo.length) return;
    state.redo.push(state.grid.slice());
    restoreFrom(state.undo.pop());
    updateUndoButtons();
  }
  function doRedo() {
    if (!state.redo.length) return;
    state.undo.push(state.grid.slice());
    restoreFrom(state.redo.pop());
    updateUndoButtons();
  }
  undoBtn.addEventListener('click', doUndo);
  redoBtn.addEventListener('click', doRedo);

  // ---- рисование кистью
  let painting = false, paintVal = 1, lastCell = null, strokeCells = null;
  const hover = { x: 0, y: 0, inside: false };

  function eventToMap(e) {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left) / r.width * state.width);
    const y = Math.floor((e.clientY - r.top) / r.height * state.height);
    return { x, y };
  }

  function stampAt(cx, cy, val) {
    const r = state.brush;
    const changed = [];
    const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(state.width - 1, Math.ceil(cx + r + 1));
    const y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(state.height - 1, Math.ceil(cy + r + 1));
    const r2 = r * r;
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        if (dx * dx + dy * dy > r2) continue;
        const idx = y * state.width + x;
        if (state.grid[idx] === val) continue;
        state.grid[idx] = val;
        changed.push(idx);
      }
    }
    return changed;
  }

  function stampLine(x0, y0, x1, y1, val) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / Math.max(1, state.brush * 0.5)));
    const changed = [];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const ch = stampAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, val);
      if (ch.length) for (const c of ch) changed.push(c);
    }
    return changed;
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    const p = eventToMap(e);
    if (p.x < 0 || p.y < 0 || p.x >= state.width || p.y >= state.height) return;
    if (state.tool === 'bucket') {
      pushUndo();
      const val = e.button === 2 ? 0 : biomeValForBucket();
      if (bucketFill(state.grid, state.width, state.height, p.x, p.y, val)) {
        rebuildGridCanvasFull();
        recomputeCoast();
        dirtyPreview = true;
      } else {
        state.undo.pop();
        updateUndoButtons();
      }
      return;
    }
    pushUndo();
    painting = true;
    paintVal = e.button === 2 ? 0 : state.tool;
    lastCell = { x: p.x + 0.5, y: p.y + 0.5 };
    const ch = stampAt(lastCell.x, lastCell.y, paintVal);
    updateGridPixels(ch);
    dirtyPreview = true;
  });
  function biomeValForBucket() {
    // Для Bucket используем последний выбранный биом (если выбран «Вода» — вода)
    return state.lastBiomeVal ?? 1;
  }
  canvas.addEventListener('pointermove', (e) => {
    const p = eventToMap(e);
    hover.x = p.x; hover.y = p.y; hover.inside = p.x >= 0 && p.y >= 0 && p.x < state.width && p.y < state.height;
    if (!painting) return;
    const nx = p.x + 0.5, ny = p.y + 0.5;
    if (lastCell && (nx !== lastCell.x || ny !== lastCell.y)) {
      const ch = stampLine(lastCell.x, lastCell.y, nx, ny, paintVal);
      updateGridPixels(ch);
      lastCell = { x: nx, y: ny };
      dirtyPreview = true;
    }
  });
  const endPaint = () => {
    if (!painting) return;
    painting = false;
    lastCell = null;
    // пересчёт контуров после окончания штриха (debounce не нужен — один раз на отпускание)
    recomputeCoast();
    dirtyPreview = true;
  };
  canvas.addEventListener('pointerup', endPaint);
  canvas.addEventListener('pointercancel', endPaint);
  canvas.addEventListener('pointerleave', () => { hover.inside = false; });

  // Для Bucket запоминаем выбранный биом отдельно
  const origAddToolClick = toolBtns.slice();
  origAddToolClick.forEach((btn, i) => {
    const val = i === 0 ? 0 : (i <= 8 ? BIOME_LIST[i - 1] : 'bucket');
    btn.addEventListener('click', () => { if (val !== 'bucket') state.lastBiomeVal = val; });
  });

  // ---- Применить размер (новая карта)
  applySize.addEventListener('click', () => {
    const w = Math.max(100, Math.min(1000, Math.round(Number(wInp.value) || 400)));
    const hh = Math.max(100, Math.min(1000, Math.round(Number(hInp.value) || 300)));
    wInp.value = w; hInp.value = hh;
    state.width = w; state.height = hh;
    state.grid = new Uint8Array(w * hh);
    state.undo = []; state.redo = [];
    state.polygons = [];
    rebuildGridCanvasFull();
    computeView();
    dirtyPreview = true;
    updateUndoButtons();
  });

  // ---- Очистить
  clearBtn.addEventListener('click', () => {
    pushUndo();
    state.grid.fill(0);
    rebuildGridCanvasFull();
    recomputeCoast();
    dirtyPreview = true;
  });


  // ---- Группа «Проверка и обмен» (п. 137, 138): проверка карты, экспорт/импорт JSON, код карты, «поделиться»
  const shareGroup = group('Карта: проверка и обмен');
  const checkBtn = h('button', { class: 'btn btn-sm', type: 'button', text: '✓ Проверить', title: 'Проверить карту: мало суши, висячие клетки, пустые биомы, вода вокруг берега' });
  const exportBtn = h('button', { class: 'btn btn-sm', type: 'button', text: '⬇ Экспорт JSON', title: 'Скачать карту файлом .map.json' });
  const importBtn = h('button', { class: 'btn btn-sm', type: 'button', text: '⬆ Импорт', title: 'Загрузить карту из файла или вставить код карты' });
  const codeBtn = h('button', { class: 'btn btn-sm', type: 'button', text: '📋 Код карты', title: 'Скопировать короткий код карты для чата' });
  const shareBtn = h('button', { class: 'btn btn-sm', type: 'button', text: '🔗 Поделиться', title: 'Отправить карту через меню «Поделиться» (или скопировать код)' });
  shareGroup.append(checkBtn, exportBtn, importBtn, codeBtn, shareBtn);

  function currentRecord() {
    const nm = validateName(nameInp.value, { max: 40, label: 'Название карты' });
    const rec = recordFromState(state, nm.ok ? nm.value : (state.name || 'Моя карта'), existing);
    rec.id = state.id || rec.id;
    return rec;
  }
  function runCheck(showToast) {
    const res = validateMapGrid(state.grid, state.width, state.height);
    if (showToast) {
      if (res.errors.length) toast('Ошибка карты: ' + res.errors[0], 'err', 5000);
      else if (res.warnings.length) toast(`Замечания (${res.warnings.length}): ${res.warnings[0]}`, 'warn', 5000);
      else toast(`Карта в порядке: суша ${(res.stats.landShare * 100).toFixed(0)}%, биомов ${res.stats.biomesUsed}/8, частей суши ${res.stats.components}.`, 'ok', 4000);
    }
    return res;
  }
  // Окно со списком замечаний. resolve(true) — «продолжить/сохранить», false — «исправить/закрыть».
  function issuesDialog(title, res, okText, cancelText) {
    return new Promise((resolve) => {
      let answered = false;
      const blocks = [];
      if (res.errors.length) blocks.push(h('div', {}, h('b', { text: 'Ошибки:' }), h('ul', { class: 'issue-list' }, ...res.errors.map((e) => h('li', { text: e })))));
      if (res.warnings.length) blocks.push(h('div', {}, h('b', { text: 'Замечания:' }), h('ul', { class: 'issue-list' }, ...res.warnings.map((w) => h('li', { text: w })))));
      if (!blocks.length) blocks.push(h('p', { text: `Всё хорошо: суша ${res.stats.land} кл. (${(res.stats.landShare * 100).toFixed(1)}%), частей суши: ${res.stats.components}, биомов: ${res.stats.biomesUsed} из 8.` }));
      const buttons = [];
      if (cancelText) buttons.push({ label: cancelText, onClick: () => { answered = true; resolve(false); } });
      buttons.push({ label: okText || 'Понятно', class: 'btn-primary', onClick: () => { answered = true; resolve(true); } });
      openModal({ title, narrow: true, body: h('div', { class: 'col gap' }, ...blocks), buttons, onClose: () => { if (!answered) resolve(false); } });
    });
  }
  // Возвращает true, если можно сохранять (ошибок нет и игрок согласился с предупреждениями).
  async function confirmWarnings() {
    const res = runCheck(false);
    if (res.errors.length) { toast(res.errors[0], 'err', 5000); return false; }
    if (res.warnings.length) return issuesDialog('Проверка карты нашла замечания', res, 'Всё равно сохранить', 'Исправить');
    return true;
  }
  // Загрузить импортированную запись в состояние редактора.
  function loadRecordIntoState(rec, fromWhere) {
    pushUndo();
    state.id = isEdit ? state.id : null;
    state.name = rec.name || state.name;
    state.width = rec.width; state.height = rec.height;
    state.grid = strToGrid(rec.grid, rec.width * rec.height);
    state.polygons = rec.polygons && rec.polygons.length ? rec.polygons : [];
    if (!state.polygons.length) recomputeCoast();
    state.undo = []; state.redo = [];
    nameInp.value = state.name;
    wInp.value = rec.width; hInp.value = rec.height;
    rebuildGridCanvasFull();
    computeView();
    dirtyPreview = true;
    updateUndoButtons();
    updateCursorHint();
    toast(`Карта «${state.name}» загружена${fromWhere ? ' ' + fromWhere : ''}: ${rec.width}×${rec.height} px.`, 'ok');
    runCheck(true);
  }
  checkBtn.addEventListener('click', async () => {
    const res = runCheck(false);
    await issuesDialog('Проверка карты', res, 'Понятно', null);
  });
  exportBtn.addEventListener('click', () => {
    const rec = currentRecord();
    const nm = validateName(nameInp.value, { max: 40, label: 'Название карты' });
    if (!nm.ok) { toast(nm.error, 'warn'); nameInp.focus(); return; }
    downloadJSON(`${slugify(rec.name)}.map.json`, rec);
    toast('Карта выгружена в файл .map.json — его можно импортировать на другом устройстве.', 'ok', 4000);
  });
  codeBtn.addEventListener('click', async () => {
    const rec = currentRecord();
    const code = encodeMapCode(rec);
    const ok = await copyText(code);
    toast(ok ? 'Код карты скопирован в буфер — вставьте его в чат.' : 'Не удалось скопировать автоматически — скопируйте код из окна.', ok ? 'ok' : 'warn', 3500);
    const ta = h('textarea', { class: 'input', rows: 5, readonly: true, value: code, style: { width: '100%', fontFamily: 'monospace', fontSize: '0.82em' } });
    ta.addEventListener('focus', () => ta.select());
    const copyBtn = h('button', { class: 'btn btn-primary', type: 'button', text: 'Скопировать' });
    copyBtn.addEventListener('click', async () => { const r = await copyText(code); toast(r ? 'Скопировано.' : 'Скопируйте вручную (Ctrl+C).', r ? 'ok' : 'warn'); });
    openModal({ title: `Код карты «${rec.name}»`, body: h('div', { class: 'col gap' }, h('div', { class: 'small muted', text: `Размер кода: ${code.length} симв. Вёрстка сжата (RLE). Получатель: Редактор → «⬆ Импорт» → вставить код.` }), ta, h('div', { class: 'row gap' }, copyBtn)), buttons: [{ label: 'Закрыть', class: 'btn-primary' }] });
  });
  shareBtn.addEventListener('click', async () => {
    const rec = currentRecord();
    const code = encodeMapCode(rec);
    if (navigator.share) {
      try { await navigator.share({ title: `Карта World Soup: ${rec.name}`, text: `Карта «${rec.name}» (${rec.width}×${rec.height}). Код для импорта в Редакторе:\n${code}` }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
    }
    const ok = await copyText(`Карта World Soup «${rec.name}» (${rec.width}×${rec.height}). Код для импорта в Редакторе:\n${code}`);
    toast(ok ? 'Код карты скопирован — отправьте его другу.' : 'Не удалось скопировать код.', ok ? 'ok' : 'warn');
  });
  importBtn.addEventListener('click', () => {
    const ta = h('textarea', { class: 'input', rows: 4, placeholder: 'Вставьте код карты WSMAP1.… или оставьте пустым и выберите файл', style: { width: '100%', fontFamily: 'monospace', fontSize: '0.82em' } });
    const fileInp = h('input', { type: 'file', accept: '.json,application/json', class: 'input' });
    const msg = h('div', { class: 'small muted', text: 'Можно загрузить файл .map.json или код карты (WSMAP1.…). Текущая карта в редакторе будет заменена.' });
    const apply = async () => {
      try {
        let rec;
        if (ta.value.trim()) rec = decodeMapCode(ta.value);
        else if (fileInp.files && fileInp.files[0]) rec = normalizeImportedMap(await readJSONFile(fileInp.files[0]));
        else { toast('Вставьте код карты или выберите файл.', 'warn'); return; }
        loadRecordIntoState(rec, ta.value.trim() ? 'из кода' : 'из файла');
        impModal.close(true);
      } catch (err) { toast('Не удалось импортировать карту: ' + (err && err.message ? err.message : err), 'err', 4500); }
    };
    const impModal = openModal({
      title: 'Импорт карты', body: h('div', { class: 'col gap' }, msg, fileInp, ta),
      buttons: [{ label: 'Отмена' }, { label: 'Загрузить в редактор', class: 'btn-primary', close: false, onClick: apply }],
    });
  });

  // ---- Группа «Генератор карт» (п. 136): случайная карта по шаблону и сиду.
  const genGroup = group('Генератор карт');
  const genTpl = h('select', { class: 'input', 'aria-label': 'Шаблон случайной карты', title: 'Шаблон рельефа для генератора' },
    ...MAP_TEMPLATES.map((t) => h('option', { value: t.id, text: t.ru || t.id, title: t.title || '' })));
  const genSeed = h('input', { class: 'input', type: 'text', placeholder: 'Сид', style: { width: '7em' }, title: 'Сид генератора: одинаковый сид даёт одинаковую карту' });
  const genBtn = h('button', { class: 'btn btn-sm', type: 'button', text: '🎲 Сгенерировать', title: 'Сгенерировать случайную карту выбранного размера и шаблона (текущая карта заменится)' });
  genGroup.append(genTpl, genSeed, genBtn);
  genBtn.addEventListener('click', () => {
    const W = Math.max(100, Math.min(1000, Number(wInp.value) || state.width || 400));
    const H = Math.max(100, Math.min(1000, Number(hInp.value) || state.height || 300));
    if (isEdit && (W !== state.width || H !== state.height)) { toast('Размер существующей карты изменить нельзя: генератор использует её текущий размер.', 'warn', 4000); }
    if (!isEdit && (W !== state.width || H !== state.height)) {
      state.width = W; state.height = H;
      gridImg = null;
      state.undo = []; state.redo = [];
    }
    const seedStr = genSeed.value.trim() || (String(Date.now() % 1000000007) + '-' + Math.floor(Math.random() * 100000));
    let res = null;
    try { res = generateRandomMap({ width: state.width, height: state.height, template: genTpl.value, seed: seedStr }); } catch (err) { console.warn('generateRandomMap', err); }
    if (!res || !res.grid || res.grid.length !== state.width * state.height) { toast('Не удалось сгенерировать карту — попробуйте другой сид или размер.', 'err', 4000); return; }
    pushUndo();
    state.grid = res.grid instanceof Uint8Array ? res.grid.slice() : new Uint8Array(res.grid);
    state.polygons = Array.isArray(res.polygons) && res.polygons.length ? res.polygons : [];
    if (!state.polygons.length) recomputeCoast();
    genSeed.value = seedStr;
    const curName = nameInp.value.trim();
    if (!curName || curName === 'Моя карта') nameInp.value = 'Карта: ' + (res.title || genTpl.value) + ' · ' + seedStr.slice(0, 18);
    rebuildGridCanvasFull();
    dirtyPreview = true;
    state.dirty = true;
    updateUndoButtons();
    const st = res.stats || {};
    const land = st.landShare != null ? Math.round(st.landShare * 100) : Math.round((Array.from(state.grid).filter(Boolean).length / state.grid.length) * 100);
    toast(`Карта сгенерирована: шаблон «${genTpl.options[genTpl.selectedIndex]?.text || genTpl.value}», сид ${seedStr}, суша ${land}%${st.components != null ? ', частей суши: ' + st.components : ''}.`, 'ok', 4200);
  });

  // ---- Undo/Redo с клавиатуры (только пока открыт редактор)
  const onKey = (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) doRedo(); else doUndo();
    } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
      e.preventDefault();
      doRedo();
    }
  };
  window.addEventListener('keydown', onKey);

  function updateCursorHint() {
    if (state.tool === 'bucket') cursorInfo.textContent = 'Заливка: ЛКМ заливает выбранным биомом, ПКМ — водой. Ctrl+Z / Ctrl+Y — отмена/повтор.';
    else cursorInfo.textContent = `Инструмент: ${state.tool === 0 ? 'Вода (ластик)' : BIOME_NAMES[state.tool]} · размер ${state.brush} px. ПКМ — вода. Ctrl+Z / Ctrl+Y — отмена/повтор.`;
  }
  updateCursorHint();

  // ---- Сохранение
  const modal = openModal({
    title: isEdit ? `Редактор карт — редактирование «${existing.name}»` : 'Редактор карт — новая карта',
    body, wide: true, dismissible: false, className: 'maker-modal', backdropClass: 'maker-backdrop',
    buttons: [
      { label: 'Отмена', onClick: () => { modal.close(null); } },
      {
        label: 'Сохранить карту', class: 'btn-primary', close: false,
        onClick: async () => {
          const nameCheck = validateName(nameInp.value, { max: 40, label: 'Название карты' });
          if (!nameCheck.ok) { toast(nameCheck.error, 'warn'); nameInp.focus(); return false; }
          if (state.width < 100 || state.width > 1000 || state.height < 100 || state.height > 1000) {
            toast('Размер карты должен быть от 100 до 1000 px.', 'warn');
            return false;
          }
          if (!(await confirmWarnings())) return false;
          const rec = {
            id: state.id || ('custom_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
            name: nameCheck.value,
            width: state.width,
            height: state.height,
            grid: gridToStr(state.grid),
            polygons: state.polygons && state.polygons.length ? state.polygons : buildCustomMapPolygons(state.grid, state.width, state.height),
            labels: existing?.labels || [],
            created: state.created || Date.now(),
            updated: Date.now(),
          };
          try {
            await saveCustomMap(rec);
          } catch (err) {
            console.error(err);
            toast('Не удалось сохранить карту: ' + (err && err.message ? err.message : err), 'err');
            return false;
          }
          state.id = rec.id;
          state.created = rec.created;
          state.dirty = false;
          toast(`Карта «${rec.name}» сохранена.`, 'ok');
          game.audio.play('ok');
          if (onSaved) onSaved(rec);
          modal.close(rec);
          return true;
        },
      },
      { label: 'Сохранить и играть', class: 'btn-primary', close: false, onClick: async () => {
        // Сначала сохраняем, затем запускаем карту
        const saveBtn = modal.footEl.querySelector('.btn-primary');
        const nameCheck = validateName(nameInp.value, { max: 40, label: 'Название карты' });
        if (!nameCheck.ok) { toast(nameCheck.error, 'warn'); return false; }
        if (!(await confirmWarnings())) return false;
        const rec = recordFromState(state, nameCheck.value, existing);
        try { await saveCustomMap(rec); } catch (err) { toast('Не удалось сохранить карту: ' + err.message, 'err'); return false; }
        modal.close(rec);
        if (onSaved) onSaved(rec);
        game.startMapFromMenu({ id: 'custom:' + rec.id, title: rec.name, titleRu: '', desc: 'Пользовательская карта', customId: rec.id, isCustom: true });
        return true;
      } },
    ],
    onClose: () => {
      window.removeEventListener('keydown', onKey);
    },
  });

  // ---- анимация предпросмотра (курсор кисти)
  let raf = 0;
  let alive = true;
  const origClose = modal.close;
  modal.close = (res) => { alive = false; cancelAnimationFrame(raf); origClose(res); };
  // перехватываем закрытие через кнопку ✕ / Esc тоже: onClose выставит alive=false
  const loop = () => {
    if (!alive || !document.body.contains(canvas)) { alive = false; return; }
    if (dirtyPreview) renderPreview();
    // курсор кисти
    if (hover.inside && state.tool !== 'bucket' && painting) {
      const sx = (hover.x + 0.5) * (viewW / state.width), sy = (hover.y + 0.5) * (viewH / state.height);
      const sr = Math.max(2, state.brush * (viewW / state.width));
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    raf = requestAnimationFrame(loop);
  };

  // ---- первичная инициализация
  requestAnimationFrame(() => {
    computeView();
    rebuildGridCanvasFull();
    if (!state.polygons || !state.polygons.length) recomputeCoast();
    dirtyPreview = true;
    updateUndoButtons();
    updateCursorHint();
    loop();
  });
  // при изменении размера окна
  const onResize = () => { if (!alive) { window.removeEventListener('resize', onResize); return; } computeView(); dirtyPreview = true; };
  window.addEventListener('resize', onResize);

  // предупреждение о несохранённых изменениях при отмене
  const origOnClose = modal;
  return modal;
}
