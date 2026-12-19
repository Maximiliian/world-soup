// Редактор сценариев (п. 139): выбрать карту, расставить нации (имя, цвет, территория, столица, племя),
// форты и религии, выбрать стартовую эпоху и сохранить как сценарий (запись «scenarios»), запустить сразу.
import { h, openModal, toast, confirmDialog } from './dom.js';
import { BALANCE } from '../config/balance.js';
import { BIOME_COLORS, BIOME_NAMES, RANDOM_COLORS, NATION_NAMES } from '../config/content.js';
import { World } from '../core/world.js';
import { MAP_INDEX, loadWorldMap, mapDisplayTitle } from '../core/mapdata.js';
import { listCustomMaps, makeScenarioRecord, saveScenarioRecord, validateName } from '../core/save.js';

const FAITH_IDEAS = ['Культ Солнца', 'Вера Предков', 'Поклонение Огню', 'Небесный Путь', 'Дети Моря', 'Священный Лес', 'Культ Луны', 'Братство Камня'];

function randColor(taken) {
  const list = RANDOM_COLORS || ['#d9534f', '#4f8fd9', '#5cae5c', '#d9a441', '#9b59b6', '#2aa198', '#e07a5f', '#767676'];
  for (let k = 0; k < 30; k++) {
    const c = list[Math.floor(Math.random() * list.length)];
    if (!taken.has(c)) return c;
  }
  return list[Math.floor(Math.random() * list.length)];
}

export function openScenarioEditor(game) {
  const state = {
    desc: null, world: null, seed: 1,
    tool: 'nation', radius: 8, // радиус территории в клетках
    epoch: 'conquest', name: 'Мой сценарий',
    activeFaith: null, busy: false,
  };
  let gridCanvas = null, gctx = null, imgData = null, viewW = 640, viewH = 320;
  let modal = null;

  const body = h('div', { class: 'scen-editor' });
  const setup = h('div', { class: 'scen-setup panel' });
  const main = h('div', { class: 'scen-main' });
  const side = h('div', { class: 'scen-side' });
  const canvasBox = h('div', { class: 'scen-canvas-box' });
  const canvas = h('canvas', { class: 'scen-canvas', 'aria-label': 'Карта сценария' });
  const hint = h('div', { class: 'small muted scen-hint', text: 'Выберите карту и нажмите «Создать основу».' });
  canvasBox.append(canvas, hint);
  main.append(canvasBox, side);
  body.append(setup, main);

  // ------------------------------------------------------------ карта-основа
  const mapSel = h('select', { class: 'input', 'aria-label': 'Карта сценария' });
  const epochSel = h('select', { class: 'input', 'aria-label': 'Стартовая эпоха' });
  for (const [key, age] of Object.entries(BALANCE.ages || {})) epochSel.appendChild(h('option', { value: key, text: age.ru || age.name || key, selected: key === state.epoch }));
  const seedInp = h('input', { class: 'input', type: 'text', placeholder: 'Сид (необязательно)', style: { width: '9em' } });
  const buildBtn = h('button', { class: 'btn btn-primary', type: 'button', text: '🗺 Создать основу' });
  setup.append(
    h('div', { class: 'row gap wrap' },
      h('label', { class: 'row gap' }, h('span', { class: 'small muted', text: 'Карта' }), mapSel),
      h('label', { class: 'row gap' }, h('span', { class: 'small muted', text: 'Эпоха' }), epochSel),
      seedInp, buildBtn),
    h('div', { class: 'small muted', text: 'Основа — обычный мир на выбранной карте. Дальше кликайте по суше, чтобы ставить нации и форты; эпоха и названия сохранятся в сценарии.' }),
  );

  (async () => {
    const opts = [];
    for (const m of MAP_INDEX) opts.push({ id: m.id, title: `${m.titleRu || m.title}${m.titleRu && m.title ? ' — ' + m.title : ''}`, desc: { id: m.id } });
    try {
      const customs = await listCustomMaps();
      for (const c of customs) opts.push({ id: 'custom:' + c.id, title: `✏️ ${c.name} (своя карта)`, desc: { id: 'custom:' + c.id, customId: c.id, title: c.name, isCustom: true } });
    } catch { /* ignore */ }
    for (const o of opts) mapSel.appendChild(h('option', { value: o.id, text: o.title }));
    mapSel._opts = opts;
    // Предпочесть карту текущей партии, если она есть.
    if (game.world && game.world.mapId) { const i = opts.findIndex(o => o.id === game.world.mapId || o.id === 'custom:' + game.world.mapId); if (i >= 0) mapSel.selectedIndex = i; }
  })();

  function hashSeed(s) {
    let x = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); }
    return x >>> 0 || 1;
  }

  buildBtn.addEventListener('click', async () => {
    if (state.busy) return;
    const opt = (mapSel._opts || []).find(o => o.id === mapSel.value) || { id: mapSel.value, desc: { id: mapSel.value } };
    if (!opt || !opt.id) return;
    state.busy = true; buildBtn.disabled = true; buildBtn.textContent = 'Загрузка…';
    try {
      const mapData = await loadWorldMap(opt.desc);
      const seedStr = seedInp.value.trim();
      const seed = seedStr ? hashSeed(seedStr) : Math.floor(Math.random() * 0x7fffffff) + 1;
      const w = new World(mapData, game.settings, seed);
      w.epoch = epochSel.value || null;
      w.epochState = null; w.epochTurnsLeft = 0; w.turnNumber = 1; w.freeDraw = false;
      w.turn.phase = 'offer'; w.turn.cardId = null; w.selectedNationId = null;
      state.world = w; state.desc = opt;
      state.seed = seed;
      if (seedStr) w.seedInput = seedStr;
      resizeCanvas();
      redraw();
      renderSide();
      hint.textContent = 'Клик по суше — поставить выбранный инструмент. Нация занимает сушу в радиусе кисти (в клетках).';
    } catch (err) {
      console.error(err);
      toast('Не удалось загрузить карту: ' + (err && err.message ? err.message : err), 'err', 4500);
    } finally { state.busy = false; buildBtn.disabled = false; buildBtn.textContent = '🗺 Создать основу'; }
  });

  // ------------------------------------------------------------ отрисовка
  function resizeCanvas() {
    const w = state.world;
    if (!w) return;
    const maxW = Math.min(720, Math.max(260, window.innerWidth - 420));
    const maxH = Math.max(180, Math.min(460, window.innerHeight * 0.46));
    const sc = Math.min(maxW / w.gridW, maxH / w.gridH);
    viewW = Math.max(120, Math.round(w.gridW * sc));
    viewH = Math.max(60, Math.round(w.gridH * sc));
    canvas.style.width = viewW + 'px';
    canvas.style.height = viewH + 'px';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
  }

  function hexRgb(color) {
    const m = /^#?([0-9a-f]{6})$/i.exec(color || '');
    if (!m) return [200, 80, 80];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function redraw() {
    const w = state.world;
    if (!w) return;
    if (!imgData || imgData.width !== w.gridW || imgData.height !== w.gridH) {
      gridCanvas = document.createElement('canvas');
      gridCanvas.width = w.gridW; gridCanvas.height = w.gridH;
      gctx = gridCanvas.getContext('2d');
      imgData = gctx.createImageData(w.gridW, w.gridH);
    }
    const d = imgData.data;
    const nationRgb = new Map();
    for (const n of Object.values(w.nations)) nationRgb.set(n.id, hexRgb(n.color));
    const N = w.gridW * w.gridH;
    for (let i = 0; i < N; i++) {
      const p = i * 4;
      const o = w.owner[i], b = w.biomes[i];
      let r, g, bl;
      if (b) {
        const c = BIOME_COLORS[b] || BIOME_COLORS[0];
        r = c[0]; g = c[1]; bl = c[2];
        if (o && nationRgb.has(o)) {
          const nc = nationRgb.get(o);
          r = Math.round(r * 0.42 + nc[0] * 0.58); g = Math.round(g * 0.42 + nc[1] * 0.58); bl = Math.round(bl * 0.42 + nc[2] * 0.58);
        } else { r = Math.round(r * 0.72); g = Math.round(g * 0.72); bl = Math.round(bl * 0.72); }
      } else { r = 22; g = 58; bl = 84; }
      d[p] = r; d[p + 1] = g; d[p + 2] = bl; d[p + 3] = 255;
    }
    gctx.putImageData(imgData, 0, 0);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(gridCanvas, 0, 0, canvas.width, canvas.height);
    // Столицы и форты
    const sx = canvas.width / w.gridW, sy = canvas.height / w.gridH;
    for (const n of Object.values(w.nations)) {
      if (!n.capital) continue;
      const cx = (n.capital.x / w.cellW) * sx, cy = (n.capital.y / w.cellH) * sy;
      ctx.beginPath(); ctx.arc(cx, cy, Math.max(4, sx * 2.2), 0, Math.PI * 2);
      ctx.fillStyle = '#ffd75e'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#1a1408'; ctx.stroke();
    }
    for (const f of w.forts) {
      const fx = (f.x / w.cellW) * sx, fy = (f.y / w.cellH) * sy;
      ctx.fillStyle = '#f0b24a'; ctx.strokeStyle = '#1a1408'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.rect(fx - 4, fy - 4, 8, 8); ctx.fill(); ctx.stroke();
    }
  }

  // ------------------------------------------------------------ инструменты
  function cellFromEvent(ev) {
    const w = state.world;
    const b = canvas.getBoundingClientRect();
    const fx = (ev.clientX - b.left) / b.width, fy = (ev.clientY - b.top) / b.height;
    if (fx < 0 || fy < 0 || fx >= 1 || fy >= 1) return -1;
    const gx = Math.floor(fx * w.gridW), gy = Math.floor(fy * w.gridH);
    return gy * w.gridW + gx;
  }
  function nextName() {
    const w = state.world;
    const used = new Set(Object.values(w.nations).map(n => n.name.toLowerCase()));
    const src = NATION_NAMES || [];
    for (let k = 0; k < 40; k++) { const nm = src[Math.floor(Math.random() * src.length)] || ('Народ ' + (Object.keys(w.nations).length + 1)); if (nm && !used.has(nm.toLowerCase())) return nm; }
    return 'Народ ' + (Object.keys(w.nations).length + 1);
  }
  function removeNation(nationId) {
    const w = state.world;
    const n = w.nations[nationId];
    if (!n) return;
    for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === nationId) w.owner[i] = 0;
    delete w.nations[nationId];
    w.forts = w.forts.filter(f => f.nationId !== nationId);
    w.markers = w.markers.filter(m => !(n.capital && Math.abs(m.x - n.capital.x) < 0.01 && Math.abs(m.y - n.capital.y) < 0.01 && m.icon === '★'));
    // Происхождение без владельца тоже убираем, чтобы не висело в списках.
    if (n.originId && !Object.values(w.nations).some(x => x.originId === n.originId)) delete w.origins[n.originId];
    if (w.selectedNationId === nationId) w.selectedNationId = Object.values(w.nations)[0]?.id || null;
  }
  function claimArea(nation, centerIdx, radiusCells) {
    const w = state.world;
    const r = Math.max(1, radiusCells);
    const out = new Uint16Array(w.gridW * w.gridH);
    const q = [centerIdx]; out[centerIdx] = 1;
    let head = 0, count = 0;
    const maxCells = Math.round(Math.PI * r * r * 0.85);
    while (head < q.length && count < maxCells) {
      const cur = q[head++];
      if (!w.biomes[cur]) continue; // воду не занимаем и сквозь неё не растём
      const cx = cur % w.gridW, cy = (cur / w.gridW) | 0;
      const prev = w.owner[cur];
      if (prev !== nation.id) {
        if (prev && w.nations[prev]) w.nations[prev].area = Math.max(0, (w.nations[prev].area || 1) - 1);
        w.owner[cur] = nation.id; nation.area++;
      }
      count++;
      if (Math.hypot(cx - (centerIdx % w.gridW), cy - ((centerIdx / w.gridW) | 0)) > r) continue;
      const nb = [cx > 0 ? cur - 1 : -1, cx < w.gridW - 1 ? cur + 1 : -1, cy > 0 ? cur - w.gridW : -1, cy < w.gridH - 1 ? cur + w.gridW : -1];
      for (const k of nb) { if (k >= 0 && !out[k]) { out[k] = 1; q.push(k); } }
    }
    return count;
  }
  function placeNationAt(idx) {
    const w = state.world;
    if (idx < 0 || !w.biomes[idx]) { toast('Нации можно ставить только на сушу.', 'warn'); return; }
    const c = w.cellCenter(idx);
    // Не ставим поверх другой нации ближе, чем её столица? — допускаем: новая нация забирает часть клеток.
    const taken = new Set(Object.values(w.nations).map(n => n.color));
    const name = nextName();
    const color = randColor(taken);
    const origin = w.createOrigin({ name, color });
    const nation = w.createNation({ name, color, originId: origin.id, faithId: state.activeFaith || null, isTribe: false });
    nation.area = 0;
    nation.capital = { x: c.x, y: c.y };
    nation.capitalLost = false;
    claimArea(nation, idx, state.radius);
    const marker = w.placeMarker(c.x, c.y, name, '★');
    if (marker) { marker.color = color; w.notices.length = 0; }
    w.selectedNationId = nation.id;
    redraw(); renderSide();
  }
  function placeFortAt(idx) {
    const w = state.world;
    if (idx < 0 || !w.biomes[idx]) { toast('Форт можно поставить только на суше.', 'warn'); return; }
    const c = w.cellCenter(idx);
    const prevSel = w.selectedNationId;
    w.selectedNationId = prevSel || Object.values(w.nations)[0]?.id || null;
    const fort = w.placeFort(c.x, c.y, null);
    w.selectedNationId = prevSel;
    w.notices.length = 0;
    if (fort) fort.nationId = w.selectedNationId || 0;
    redraw(); renderSide();
  }
  canvas.addEventListener('click', (ev) => {
    const w = state.world;
    if (!w) { toast('Сначала создайте основу: выберите карту и нажмите «Создать основу».', 'info'); return; }
    const idx = cellFromEvent(ev);
    if (idx < 0) return;
    if (state.tool === 'nation') placeNationAt(idx);
    else if (state.tool === 'fort') placeFortAt(idx);
    else if (state.tool === 'erase') {
      const o = w.owner[idx];
      if (o && w.nations[o]) { w.owner[idx] = 0; w.nations[o].area = Math.max(0, w.nations[o].area - 1); redraw(); renderSide(); }
    }
  });

  // ------------------------------------------------------------ боковая панель
  function renderSide() {
    side.innerHTML = '';
    const w = state.world;
    if (!w) { side.appendChild(h('div', { class: 'empty-list', text: 'Здесь появятся нации, форты, религии и кнопки сохранения.' })); return; }
    // Инструменты
    const tools = h('div', { class: 'scen-tools' });
    const toolBtn = (id, text, title) => {
      const b = h('button', { class: `btn btn-sm${state.tool === id ? ' active' : ''}`, type: 'button', text, title });
      b.addEventListener('click', () => { state.tool = id; renderSide(); });
      return b;
    };
    tools.append(
      toolBtn('nation', '🏳 Нация', 'Клик по суше — основать нацию с центром в этой точке'),
      toolBtn('fort', '🏰 Форт', 'Клик по суше — поставить форт'),
      toolBtn('erase', '🧽 Стереть', 'Клик — убрать клетку у её владельца'),
    );
    side.appendChild(tools);
    const rad = h('input', { type: 'range', min: 2, max: 40, step: 1, value: state.radius, style: { flex: '1', minWidth: '0' } });
    const radOut = h('span', { class: 'small', text: `${state.radius} кл.` });
    rad.addEventListener('input', () => { state.radius = Number(rad.value); radOut.textContent = `${state.radius} кл.`; });
    side.append(h('div', { class: 'row gap scen-radius' }, h('span', { class: 'small muted', text: 'Территория новой нации:' }), rad, radOut));

    // Религии
    const faithBox = h('div', { class: 'scen-faiths' });
    const faithSel = h('select', { class: 'input', 'aria-label': 'Религия для новых наций' });
    faithSel.appendChild(h('option', { value: '', text: '— без веры —', selected: !state.activeFaith }));
    for (const f of Object.values(w.faiths)) faithSel.appendChild(h('option', { value: String(f.id), text: f.name, selected: state.activeFaith === f.id }));
    faithSel.addEventListener('change', () => { state.activeFaith = faithSel.value ? Number(faithSel.value) : null; });
    const newFaith = h('button', { class: 'btn btn-sm', type: 'button', text: '＋ Вера', title: 'Создать религию и назначить её новым нациям' });
    newFaith.addEventListener('click', () => {
      const name = (FAITH_IDEAS.find(n => !Object.values(w.faiths).some(f => f.name === n))) || ('Вера ' + (Object.keys(w.faiths).length + 1));
      const f = w.createFaith({ name, color: randColor(new Set(Object.values(w.faiths).map(x => x.color))), foundedBy: null });
      w.notices.length = 0;
      state.activeFaith = f.id;
      renderSide();
    });
    faithBox.append(h('div', { class: 'row gap wrap' }, h('span', { class: 'small muted', text: 'Религия новых наций:' }), faithSel, newFaith));
    side.appendChild(faithBox);

    // Нации
    const nations = Object.values(w.nations);
    side.appendChild(h('div', { class: 'section-title', text: `Нации (${nations.length})` }));
    if (!nations.length) side.appendChild(h('div', { class: 'empty-list', text: 'Наций пока нет: выберите «🏳 Нация» и кликните по суше.' }));
    for (const n of nations) {
      const colorInp = h('input', { type: 'color', value: n.color, title: 'Цвет нации', style: { width: '2.2em', height: '1.8em', padding: '0' } });
      colorInp.addEventListener('input', () => { n.color = colorInp.value; const o = w.origins[n.originId]; if (o) o.color = n.color; const m = w.markers.find(mk => mk.icon === '★' && n.capital && Math.abs(mk.x - n.capital.x) < 0.01 && Math.abs(mk.y - n.capital.y) < 0.01); if (m) m.color = n.color; redraw(); });
      const nameInp = h('input', { class: 'input', type: 'text', value: n.name, maxlength: 28, style: { flex: '1', minWidth: '5em' } });
      nameInp.addEventListener('change', () => { const v = validateName(nameInp.value, { max: 28, label: 'Имя нации' }); if (!v.ok) { toast(v.error, 'warn'); nameInp.value = n.name; return; } const old = n.name; n.name = v.value; const o = w.origins[n.originId]; if (o && o.name === old) o.name = v.value; const m = w.markers.find(mk => mk.name === old && mk.icon === '★'); if (m && n.capital && Math.abs(m.x - n.capital.x) < 0.01) m.name = v.value; });
      const fSel = h('select', { class: 'input', title: 'Религия нации' });
      fSel.appendChild(h('option', { value: '', text: '— без веры —', selected: !n.faithId }));
      for (const f of Object.values(w.faiths)) fSel.appendChild(h('option', { value: String(f.id), text: f.name, selected: n.faithId === f.id }));
      fSel.addEventListener('change', () => { n.faithId = fSel.value ? Number(fSel.value) : null; });
      const tribe = h('label', { class: 'row gap small' }, (() => { const ch = h('input', { type: 'checkbox' }); ch.checked = !!n.isTribe; ch.addEventListener('change', () => { n.isTribe = ch.checked; }); return ch; })(), 'племя');
      const del = h('button', { class: 'btn btn-sm btn-danger', type: 'button', text: '✕', title: 'Убрать нацию' });
      del.addEventListener('click', () => { removeNation(n.id); redraw(); renderSide(); });
      side.appendChild(h('div', { class: 'scen-nation' },
        h('div', { class: 'row gap' }, colorInp, nameInp, h('span', { class: 'small muted', text: `${n.area || 0} кл.` }), del),
        h('div', { class: 'row gap wrap' }, fSel, tribe)));
    }

    // Форты
    side.appendChild(h('div', { class: 'section-title', text: `Форты (${w.forts.length})` }));
    if (!w.forts.length) side.appendChild(h('div', { class: 'small muted', text: 'Фортов нет: выберите «🏰 Форт» и кликните по суше.' }));
    for (const f of w.forts) {
      const ownerSel = h('select', { class: 'input', title: 'Владелец форта' });
      ownerSel.appendChild(h('option', { value: '0', text: '— ничей —', selected: !f.nationId }));
      for (const n of nations) ownerSel.appendChild(h('option', { value: String(n.id), text: n.name, selected: f.nationId === n.id }));
      ownerSel.addEventListener('change', () => { f.nationId = Number(ownerSel.value) || 0; });
      const del = h('button', { class: 'btn btn-sm btn-danger', type: 'button', text: '✕', title: 'Убрать форт' });
      del.addEventListener('click', () => { const prev = w.selectedNationId; w.selectedNationId = f.nationId || prev; w.removeFort(f.id); w.notices.length = 0; redraw(); renderSide(); });
      side.appendChild(h('div', { class: 'row gap scen-fort' }, h('span', { class: 'small', text: '🏰 ' + f.name }), h('span', { class: 'grow' }), ownerSel, del));
    }
  }

  // ------------------------------------------------------------ сохранение
  async function saveScenario(play) {
    const w = state.world;
    if (!w) { toast('Сначала создайте основу и расставьте нации.', 'warn'); return; }
    const v = validateName(nameInp.value, { max: 40, label: 'Название сценария' });
    if (!v.ok) { toast(v.error, 'warn'); nameInp.focus(); return; }
    const nations = Object.values(w.nations);
    if (!nations.length) { toast('Добавьте хотя бы одну нацию: инструмент «🏳 Нация», затем клик по суше.', 'warn'); return; }
    const empty = nations.filter(n => !n.area);
    if (empty.length) {
      const ok = await confirmDialog('Нации без территории', `Без клеток остались: ${empty.map(n => n.name).join(', ')}. Они исчезнут при старте. Продолжить?`, { okText: 'Продолжить', cancelText: 'Назад' });
      if (!ok) return;
      for (const n of empty) removeNation(n.id);
    }
    // Подготовка мира к старту: выбранная эпоха, первая нация выбрана, карта хода вытянута.
    w.epoch = epochSel.value || null;
    w.epochState = null; w.epochTurnsLeft = 0; w.turnNumber = 1; w.freeDraw = false;
    w.turn.phase = 'offer'; w.turn.cardId = null; w.turn.budget = 0; w.turn.budgetMax = 0; w.turn.action = null;
    w.selectedNationId = Object.values(w.nations)[0]?.id || null;
    try { w.drawOffer(); } catch (err) { console.warn('drawOffer', err); }
    w.notices.length = 0;
    let rec;
    try {
      rec = makeScenarioRecord(w, v.value, { cover: { mapId: state.desc?.id || w.mapId, epoch: w.epoch, seed: state.seed, color: Object.values(w.nations)[0]?.color || '#d9a441' } });
      await saveScenarioRecord(rec);
    } catch (err) { console.error(err); toast('Не удалось сохранить сценарий: ' + (err && err.message ? err.message : err), 'err', 4500); return; }
    toast(`Сценарий «${rec.name}» сохранён: наций ${rec.nations}.`, 'ok');
    try { game.menuUi?.refreshScenarios?.(); } catch { /* ignore */ }
    if (play) {
      modal.close(rec);
      await game.loadSaveRecord(rec, 'scenario');
    }
  }

  const nameInp = h('input', { class: 'input grow', type: 'text', value: state.name, maxlength: 40, placeholder: 'Название сценария' });
  nameInp.addEventListener('input', () => { state.name = nameInp.value; });
  const foot = h('div', { class: 'scen-foot row gap wrap' },
    h('label', { class: 'row gap grow' }, h('span', { class: 'small muted', text: 'Название' }), nameInp),
    (() => { const b = h('button', { class: 'btn btn-primary', type: 'button', text: '💾 Сохранить сценарий', title: 'Сценарий появится в меню → «Сценарии»' }); b.addEventListener('click', () => saveScenario(false)); return b; })(),
    (() => { const b = h('button', { class: 'btn btn-accent', type: 'button', text: '▶ Сохранить и играть' }); b.addEventListener('click', () => saveScenario(true)); return b; })(),
  );
  body.appendChild(foot);

  renderSide();
  modal = openModal({
    title: 'Редактор сценариев', body, wide: true, className: 'scen-modal',
    onClose: () => { window.removeEventListener('resize', onResize); },
  });
  function onResize() { if (state.world) { resizeCanvas(); redraw(); } }
  window.addEventListener('resize', onResize);
  redraw();
  return modal;
}
