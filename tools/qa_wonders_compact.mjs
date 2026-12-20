// Р1 (задача 17): компактные чудеса света — регрессия маркера, ореола, масштабов, ховера и клика.
// Запуск: node tools/qa_wonders_compact.mjs   (dev 8123; QA_DIST=1 → dist 8124; QA_BASE=<url>)
import { launchAndOpen } from './cdp_client.mjs';

const MODE = process.env.QA_DIST ? 'dist' : 'dev';
const MAP = process.env.QA_MAP || 'earth';
const BASE = process.env.QA_BASE || (MODE === 'dist' ? 'http://127.0.0.1:8124/index.html' : 'http://127.0.0.1:8123/index.html');

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; console.log('  ok  ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL ' + msg); }
}

// ---------- page-side helpers ----------
const DRAW_FN = `(() => {
  const g = window.__game, w = g.world;
  if (!w.isFirstDraw()) return 'not-first-draw';
  let idx = -1;
  for (let i = 0; i < w.biomes.length && idx < 0; i++) {
    if (!w.biomes[i] || w.owner[i] !== 0) continue;
    const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW;
    if (gx > w.gridW * 0.40 && gx < w.gridW * 0.60 && gy > w.gridH * 0.38 && gy < w.gridH * 0.62) idx = i;
  }
  if (idx < 0) return 'no-cell';
  const c = w.cellCenter(idx);
  for (let k = 0; k < 6; k++) { w.startStroke(c.x + (k % 3) * 14 - 14, c.y + ((k / 3) | 0) * 14 - 7, 34, {}); w.endStroke(); }
  g.onWorldChanged({ borders: true, labels: true });
  g.refreshUI();
  return 'ok';
})()`;

async function closeModals(page) {
  for (let i = 0; i < 5; i++) {
    const had = await page.eval(`(() => { const m = document.querySelector('.modal-backdrop'); if (!m) return false; const b = m.querySelector('.modal-head button'); if (b) b.click(); else m.remove(); return true; })()`).catch(() => false);
    if (!had) break;
    await page.sleep(250);
  }
}

async function startGame(page) {
  for (let i = 0; i < 80; i++) {
    const step = await page.eval(`(() => {
      const g = window.__game;
      if (g.world && g.world.isFirstDraw()) return 'done';
      const menu = document.getElementById('menu');
      const menuOpen = menu && !menu.classList.contains('hidden');
      const modals = [...document.querySelectorAll('.modal-backdrop')];
      if (modals.length) {
        const top = modals[modals.length - 1];
        const t = (top.querySelector('.modal-head h2')?.textContent || '').trim();
        const b = top.querySelector('.modal-foot .btn-primary');
        if (b && /перв/i.test(t)) { b.click(); return 'first'; }
        if (b) { b.click(); return 'modal:' + t; }
        const x = top.querySelector('.modal-head button');
        if (x) x.click(); else top.remove();
        return 'close';
      }
      if (menuOpen) { const first = document.querySelector('#map-list .vitem'); if (first) { first.click(); return 'map'; } }
      return 'wait';
    })()`).catch(e => 'err:' + e.message);
    if (step === 'done') return true;
    await page.sleep(300);
  }
  return false;
}

// Надёжно завершить стартовое рисование и выйти в фазу offer.
async function finishFirstDraw(page) {
  const draw = await page.eval(DRAW_FN).catch(e => 'err ' + e.message);
  await page.sleep(150);
  const played = await page.eval(`(() => { const g = window.__game; const b = document.getElementById('btn-play-card'); if (!b || b.disabled) return 'disabled'; b.click(); return 'clicked'; })()`).catch(e => 'err ' + e.message);
  await page.sleep(400);
  await closeModals(page);
  await page.sleep(200);
  return { draw, played };
}

// Построить все 7 чудес на своих клетках (реальный w.buildWonder), разнести их по карте.
const SETUP_WONDERS_FN = `(() => {
  const g = window.__game, w = g.world;
  const nid = w.selectedNationId || (w.activeNationIds && w.activeNationIds[0]);
  if (!nid) return { err: 'no-nation' };
  w.selectNation ? w.selectNation(nid) : (w.selectedNationId = nid);
  const list = (window.__BALANCE && window.__BALANCE.wonders ? window.__BALANCE.wonders.list : null) || [];
  const ids = list.length ? list.map(x => x.id) : ['great_wall','lighthouse','library','great_temple','colossus','gardens','palace'];
  // клетки своей территории, разнесённые друг от друга
  const cells = [];
  for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === nid && w.biomes[i]) cells.push(i);
  if (!cells.length) return { err: 'no-cells' };
  const centers = cells.map(i => w.cellCenter(i));
  // столица: если ещё не назначена — штатным путём (нужна для замера звёздочки)
  if (w.nations[nid] && !w.nations[nid].capital && typeof w.makeCapital === 'function') {
    try { w.makeCapital(nid); } catch (e) { /* ignore */ }
  }
  const cap = w.nations[nid] && w.nations[nid].capital;
  // первое чудо — в клетке, максимально удалённой от столицы и центра карты
  const mid = { x: w.width / 2, y: w.height / 2 };
  let bestFirst = centers[0], bestScore = -Infinity;
  for (const c of centers) {
    const dCap = cap ? Math.hypot(c.x - cap.x, c.y - cap.y) : 0;
    const dMid = Math.hypot(c.x - mid.x, c.y - mid.y);
    const sc = Math.min(dCap, 260) - dMid * 0.6;
    if (sc > bestScore) { bestScore = sc; bestFirst = c; }
  }
  // остальные — дальше всего от уже выбранных (чтобы маркеры не накладывались друг на друга)
  const chosen = [bestFirst];
  const pool = centers.filter(c => c !== bestFirst);
  while (chosen.length < ids.length && pool.length) {
    let bi = 0, bd = -1;
    for (let i = 0; i < pool.length; i++) {
      let minD = Infinity;
      for (const q of chosen) minD = Math.min(minD, Math.hypot(pool[i].x - q.x, pool[i].y - q.y));
      if (minD > bd) { bd = minD; bi = i; }
    }
    chosen.push(pool.splice(bi, 1)[0]);
  }
  const built = [];
  for (let i = 0; i < ids.length; i++) {
    const c = chosen[i % chosen.length];
    const q = w.buildWonder(ids[i], c.x, c.y);
    if (q) built.push({ wonderId: q.wonderId, x: q.x, y: q.y, nationId: q.nationId, ru: q.ru });
  }
  const capNow = w.nations[nid] && w.nations[nid].capital;
  g.refreshUI();
  return { built, capital: capNow || null, nid, nationName: w.nations[nid] ? w.nations[nid].name : '' };
})()`;

// Включить оверлей «Чудеса и столицы» штатным путём (renderer.overlays + refreshUI → _syncOverlays).
const OVERLAY_ON_FN = `(() => {
  const g = window.__game, r = g.renderer;
  r.overlays.wonders = true;
  g.refreshUI();
  r.render(performance.now());
  return { overlays: { ...r.overlays }, list: (r._wonderList || []).map(q => ({ kind: q.kind, key: q.key, wonderId: q.wonderId || null, name: q.name, art: q.art || null, nationId: q.nationId ?? null })) };
})()`;

// Дифф-замер маркера/ореола: рендер с оверлеем и без, в одном кадре (синхронно через r.render).
// Возвращает bbox добавленных пикселей: strong (Δ≥70) — сам маркер, soft (Δ≥7) — маркер+ореол.
const MEASURE_FN = (idxExpr, zoomExpr) => `(() => {
  const g = window.__game, r = g.renderer, w = g.world;
  const list = (r._wonderList || []).filter(q => q.kind === 'wonder');
  const idx = ${idxExpr};
  const q = list[idx < 0 ? list.length + idx : idx];
  if (!q) return { err: 'no-wonder', n: list.length };
  const zoom = ${zoomExpr};
  // камера: центр вида — на маркере чуда
  r.cam.zoom = Math.max(r.minZoom, Math.min(r.maxZoom, zoom));
  r.cam.x = q.x; r.cam.y = q.y;
  const p = r.worldToScreen(q.x, q.y);
  const dpr = r.dpr;
  const half = Math.min(170, Math.floor(Math.min(r.viewW, r.viewH) / 2) - 2);
  const px0 = Math.round((p.x - half) * dpr), py0 = Math.round((p.y - half) * dpr);
  const pw = Math.round(half * 2 * dpr), ph = Math.round(half * 2 * dpr);
  const ctx = r.ctx;
  const grab = () => ctx.getImageData(px0, py0, pw, ph).data;
  // изоляция замера: временно оставляем в мире только это чудо и убираем столицы,
  // чтобы в окно замера не попадали соседние маркеры
  const wasOn = r.overlays.wonders;
  const savedWonders = Array.isArray(w.wonders) ? w.wonders : null;
  const savedCaps = [];
  for (const n of Object.values(w.nations || {})) { if (n && n.capital) { savedCaps.push([n, n.capital]); n.capital = null; } }
  if (savedWonders) w.wonders = savedWonders.filter(x => x.wonderId === q.wonderId);
  // без оверлея
  r.overlays.wonders = false;
  r.render(performance.now());
  const off = grab();
  // с оверлеем (тот же кадр, без анимаций)
  r.overlays.wonders = true;
  r._hoverWonderId = null;
  r.render(performance.now());
  const on = grab();
  // вернуть как было и перерисовать (и восстановить _wonderList)
  if (savedWonders) w.wonders = savedWonders;
  for (const [n, c] of savedCaps) n.capital = c;
  r.overlays.wonders = wasOn;
  r.render(performance.now());
  let strong = null, soft = null;
  const upd = (b, x, y) => { if (!b) return { x0: x, y0: y, x1: x, y1: y }; b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); return b; };
  const wBal = window.__BALANCE || null;
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const i = (y * pw + x) * 4;
      const d = Math.max(Math.abs(on[i] - off[i]), Math.abs(on[i + 1] - off[i + 1]), Math.abs(on[i + 2] - off[i + 2]));
      if (d >= 7) soft = upd(soft, x, y);
      if (d >= 70) strong = upd(strong, x, y);
    }
  }
  const css = (b) => b ? { x0: b.x0 / dpr, y0: b.y0 / dpr, x1: (b.x1 + 1) / dpr, y1: (b.y1 + 1) / dpr, w: (b.x1 - b.x0 + 1) / dpr, h: (b.y1 - b.y0 + 1) / dpr } : null;
  const sCss = css(strong), sofCss = css(soft);
  // радиусы относительно центра маркера в CSS px
  const cx = half, cy = half;
  const rad = (b) => b ? Math.max(Math.abs(b.x0 - cx), Math.abs(b.x1 - cx), Math.abs(b.y0 - cy), Math.abs(b.y1 - cy)) : null;
  const res = {
    zoom: r.cam.zoom, dpr, marker: q.key, name: q.name,
    strong: sCss ? { w: +sCss.w.toFixed(1), h: +sCss.h.toFixed(1), rx: +(sCss.w / 2).toFixed(1) } : null,
    soft: sofCss ? { w: +sofCss.w.toFixed(1), h: +sofCss.h.toFixed(1), r: +(rad(sofCss)).toFixed(1) } : null,
  };
  if (sCss && sofCss) res.ratio = +(rad(sofCss) / (sCss.w / 2)).toFixed(2);
  // пиксели по горизонтали/вертикали через центр маркера (профиль), чтобы поймать ореол без порога
  if (wBal && wBal.wonders) res.cfg = wBal.wonders.marker || null;
  return res;
})()`;

// Позиция маркера чуда на экране (центр вида — на маркере) + подготовка камеры.
function focusWonder(page, key, zoom) {
  return page.eval(`(() => {
    const g = window.__game, r = g.renderer;
    const q = (r._wonderList || []).find(x => x.key === ${JSON.stringify(key)});
    if (!q) return null;
    r.cam.zoom = Math.max(r.minZoom, Math.min(r.maxZoom, ${Number(zoom)}));
    r.cam.x = q.x; r.cam.y = q.y;
    r._hoverWonderId = null;
    r.render(performance.now());
    const p = r.worldToScreen(q.x, q.y);
    return { x: p.x, y: p.y, zoom: r.cam.zoom, name: q.name, wonderId: q.wonderId || null };
  })()`);
}

let port = 9433;
const { page, close } = await launchAndOpen({ port: port++, width: 1366, height: 768, touch: false });
page.clearErrors();
try {
  await page.navigate(BASE + '?map=' + MAP, { waitMs: 400 });
  await page.waitFor('window.__game && window.__game._booted && window.__game.renderer', { timeoutMs: 45000 });
  const started = await startGame(page);
  await page.sleep(400);
  await closeModals(page);
  const fin = await finishFirstDraw(page);
  console.log(`  .. setup started=${started} draw=${JSON.stringify(fin.draw)} play=${JSON.stringify(fin.played)}`);
  ok(started, `партия запущена на ${MAP}`);

  // Баланс: список чудес и параметры компактного маркера
  const wonderDefs = await page.eval(`(async () => {
    const mod = await import('./src/config/balance.js');
    window.__BALANCE = mod.BALANCE;
    return { list: mod.BALANCE.wonders.list.map(x => ({ id: x.id, ru: x.ru, desc: x.desc, art: x.art || null })), marker: mod.BALANCE.wonders.marker || null };
  })()`).catch(e => ({ err: e.message }));
  console.log('  .. balance: ' + JSON.stringify(wonderDefs));
  ok(Array.isArray(wonderDefs.list) && wonderDefs.list.length === 7, `в BALANCE.wonders.list 7 чудес (${wonderDefs.list ? wonderDefs.list.length : '—'})`);
  ok(wonderDefs.list && wonderDefs.list.every(x => !!x.desc), 'у каждого чуда есть описание эффекта');
  ok(!!wonderDefs.marker && wonderDefs.marker.hitRadius >= 14 && wonderDefs.marker.hitRadius <= 16, `BALANCE.wonders.marker.hitRadius в 14–16 px (${wonderDefs.marker && wonderDefs.marker.hitRadius})`);

  // --- (a) строим чудеса и включаем оверлей
  console.log('\n== (a) Построение чудес и оверлей wonders');
  const setup = await page.eval(SETUP_WONDERS_FN);
  console.log('  .. built: ' + JSON.stringify(setup.built));
  ok(setup && !setup.err && Array.isArray(setup.built) && setup.built.length === 7, `построено 7 чудес (${setup && setup.built ? setup.built.length : JSON.stringify(setup)})`);
  const ov = await page.eval(OVERLAY_ON_FN);
  const wl = (ov.list || []).filter(q => q.kind === 'wonder');
  console.log('  .. overlay list: ' + JSON.stringify(ov.list));
  ok(ov.overlays && ov.overlays.wonders === true, 'оверлей wonders включён');
  ok(wl.length === 7, `_wonderList содержит 7 чудес (${wl.length})`);
  ok(wl.every(q => q.wonderId && q.name && q.art), 'у элементов _wonderList есть wonderId, name, art');
  ok((ov.list || []).some(q => q.kind === 'capital'), 'в _wonderList есть столицы');
  ok(wl.every(q => q.nationId === setup.nid), 'у чудес указан nationId владельца');

  // --- (b) размеры маркера и ореола на зумах 1 / 2 / 4
  console.log('\n== (b) Масштабы: маркер 20–30 px, ореол ≤ 3 радиусов маркера');
  const firstKey = wl[0].key;
  const zooms = [1.0, 2.0, 4.0];
  const before = [];
  // индекс первого чуда в _wonderList (порядок = порядок w.wonders)
  const wonderIdx = await page.eval(`(() => { const r = window.__game.renderer; return (r._wonderList || []).filter(q => q.kind === 'wonder').findIndex(q => q.key === ${JSON.stringify(firstKey)}); })()`);
  for (const z of zooms) {
    const idx = wonderIdx;
    const m = await page.eval(MEASURE_FN(String(idx), String(z)));
    console.log(`  .. zoom ${z}: ` + JSON.stringify(m));
    ok(!m.err, `zoom ${z}: чудо найдено для замера`);
    if (!m.err && m.strong && m.soft) {
      before.push({ zoom: m.zoom, w: m.strong.w, h: m.strong.h, softR: m.soft.r, ratio: m.ratio });
      ok(m.strong.w >= 20 && m.strong.w <= 31 && m.strong.h >= 20 && m.strong.h <= 31, `zoom ${z}: маркер на экране ${m.strong.w}×${m.strong.h} px в диапазоне 20–31 px`);
      ok(Math.abs(m.strong.w - m.strong.h) <= 3, `zoom ${z}: маркер почти квадратный (${m.strong.w}×${m.strong.h})`);
      ok(m.ratio <= 3.0, `zoom ${z}: ореол/светлый ореол ≤ 3 радиусов маркера (r=${m.soft.r} px, радиус маркера ${(m.strong.w / 2).toFixed(1)}, отношение ${m.ratio})`);
      ok(m.soft.r <= 46, `zoom ${z}: светлый ореол компактный, радиус ${m.soft.r} px (≤ 46 px)`);
    } else {
      before.push({ zoom: z, err: m.err || 'no-diff' });
      ok(false, `zoom ${z}: не удалось измерить маркер (${m.err || 'нет диффа'})`);
    }
  }
  // стабильность размера между зумами
  const sizes = before.filter(b => b.w).map(b => b.w);
  if (sizes.length === 3) ok(Math.max(...sizes) - Math.min(...sizes) <= 8, `размер маркера почти не зависит от зума (${sizes.join(' / ')} px при 1×/2×/4×)`);
  // крайние зумы карты: от минимального до максимального
  const zRange = await page.eval(`({ min: window.__game.renderer.minZoom, max: window.__game.renderer.maxZoom })`);
  for (const z of [zRange.min, zRange.max]) {
    const m = await page.eval(MEASURE_FN(String(wonderIdx), String(z)));
    console.log(`  .. крайний зум ${z.toFixed(2)}: ` + JSON.stringify(m));
    ok(!m.err && m.strong && m.soft, `крайний зум ${z.toFixed(2)}: маркер измерен`);
    if (!m.err && m.strong && m.soft) {
      ok(m.strong.w >= 20 && m.strong.w <= 31 && m.strong.h >= 20 && m.strong.h <= 31, `крайний зум ${z.toFixed(2)}: маркер ${m.strong.w}×${m.strong.h} px в диапазоне 20–31 px`);
      ok(m.soft.r <= 46 && m.ratio <= 3.0, `крайний зум ${z.toFixed(2)}: ореол компактный (r=${m.soft.r} px, отношение ${m.ratio})`);
    }
  }

  // --- сравнение с «до» (по формуле старого рендера): rBase = clamp(7 + zoom*1.6, 7, 13) в мировых px, ореол 2.4*rBase
  const oldCalc = zooms.map(z => { const rb = Math.max(7, Math.min(13, 7 + z * 1.6)); return { zoom: z, markerPx: +(2 * rb * z).toFixed(1), haloR: +(2.4 * rb * z).toFixed(1) }; });
  console.log('  .. было (старая формула, мировые px × zoom): ' + JSON.stringify(oldCalc));

  // --- (c) pointermove: ховер и курсор
  console.log('\n== (c) Наведение на маркер чуда');
  const f1 = await focusWonder(page, firstKey, 2.0);
  await page.sleep(250);
  await page.mouseMove(Math.round(f1.x), Math.round(f1.y));
  await page.sleep(250);
  let hov = await page.eval(`(() => { const g = window.__game, r = g.renderer; const q = (r._wonderList || []).find(x => x.key === ${JSON.stringify(firstKey)}); const p = r.worldToScreen(q.x, q.y); return { hoverId: r._hoverWonderId, cursor: g.el.canvas.style.cursor, hint: (document.getElementById('draw-cursor-hint')?.textContent || ''), hintHidden: document.getElementById('draw-cursor-hint')?.classList.contains('hidden'), p }; })()`);
  console.log('  .. hover: ' + JSON.stringify({ hoverId: hov.hoverId, cursor: hov.cursor, hint: hov.hint, p: hov.p }));
  ok(hov.hoverId === firstKey, `pointermove в центр маркера → renderer._hoverWonderId = ${JSON.stringify(firstKey)} (${JSON.stringify(hov.hoverId)})`);
  ok(hov.cursor === 'pointer' || hov.cursor === 'help', `курсор над маркером: ${hov.cursor}`);
  ok(!hov.hintHidden && /Великая стена|маяк|библиотека|храм|Колосс|сады|Дворец/i.test(hov.hint), `подсказка у курсора называет чудо («${hov.hint}»)`);
  // подсветка маркера: рендер в hover-состоянии ярче/крупнее обычного
  const hovPx = await page.eval(`(() => {
    const r = window.__game.renderer; const ctx = r.ctx; const q = (r._wonderList || []).find(x => x.key === ${JSON.stringify(firstKey)});
    const p = r.worldToScreen(q.x, q.y); const dpr = r.dpr;
    const S = Math.round(36 * dpr);
    const x0 = Math.round(p.x * dpr) - S, y0 = Math.round(p.y * dpr) - S, sz = S * 2;
    const grab = () => { r.render(performance.now()); return ctx.getImageData(x0, y0, sz, sz).data; };
    r._hoverWonderId = null; const off = grab();
    r._hoverWonderId = ${JSON.stringify(firstKey)}; const on = grab();
    r._hoverWonderId = ${JSON.stringify(firstKey)}; r.render(performance.now());
    let diff = 0, lumOn = 0, lumOff = 0;
    for (let i = 0; i < off.length; i += 4) {
      const d = Math.abs(on[i] - off[i]) + Math.abs(on[i+1] - off[i+1]) + Math.abs(on[i+2] - off[i+2]);
      if (d > 24) diff++;
      lumOn += on[i] + on[i+1] + on[i+2]; lumOff += off[i] + off[i+1] + off[i+2];
    }
    return { diff, lumOn: Math.round(lumOn / (off.length / 4)), lumOff: Math.round(lumOff / (off.length / 4)) };
  })()`);
  console.log('  .. hover highlight: ' + JSON.stringify(hovPx));
  ok(hovPx.diff > 20 && hovPx.lumOn > hovPx.lumOff, `подсветка маркера при наведении меняет пиксели (${hovPx.diff} px, яркость ${hovPx.lumOff}→${hovPx.lumOn})`);
  // в сторону
  await page.mouseMove(Math.round(f1.x) + 120, Math.round(f1.y) + 90);
  await page.sleep(250);
  hov = await page.eval(`(() => { const g = window.__game, r = g.renderer; return { hoverId: r._hoverWonderId, cursor: g.el.canvas.style.cursor }; })()`);
  ok(hov.hoverId === null, `уход курсора в сторону → _hoverWonderId сброшен (${JSON.stringify(hov.hoverId)})`);
  ok(hov.cursor === 'crosshair' || hov.cursor === '' || hov.cursor === 'default', `курсор вне маркера вернулся (${hov.cursor})`);

  // --- (d) клик по маркеру → компактная карточка/подсказка с названием, владельцем и эффектом
  console.log('\n== (d) Клик по маркеру чуда');
  const f2 = await focusWonder(page, firstKey, 2.0);
  await page.sleep(200);
  const phaseBefore = await page.eval(`({ phase: window.__game.world.turn.phase, insp: JSON.stringify(window.__game.inspector || null), modal: !!document.querySelector('.modal-backdrop') })`);
  await page.mouseMove(Math.round(f2.x), Math.round(f2.y));
  await page.sleep(150);
  await page.click(Math.round(f2.x), Math.round(f2.y));
  await page.sleep(350);
  const info = await page.eval(`(() => {
    const g = window.__game, r = g.renderer, w = g.world;
    const tip = r._wonderTip || null;
    return {
      info: g._wonderInfo || null,
      tip: tip ? { key: tip.key, title: tip.title, owner: tip.owner, desc: tip.desc, until: tip.until } : null,
      phase: w.turn.phase, insp: JSON.stringify(g.inspector || null), modal: !!document.querySelector('.modal-backdrop'),
      tipUntil: tip && tip.until ? tip.until - Date.now() : null,
      tooltipDom: (document.getElementById('tooltip')?.textContent || '').trim(),
      toastTexts: [...document.querySelectorAll('#toasts .toast')].map(e => e.textContent.trim()),
    };
  })()`);
  console.log('  .. click info: ' + JSON.stringify(info));
  const def0 = (wonderDefs.list || [])[0] || {};
  ok(!!info.info || !!info.tip, 'клик по маркеру показал подсказку о чуде (_wonderInfo / _wonderTip)');
  const titleText = (info.tip && info.tip.title) || (info.info && info.info.name) || '';
  const descText = (info.tip && info.tip.desc) || (info.info && info.info.desc) || '';
  const ownerText = (info.tip && info.tip.owner) || (info.info && info.info.owner) || '';
  ok(titleText === (wonderDefs.list[0] && wonderDefs.list[0].ru), `в подсказке название чуда: «${titleText}»`);
  ok(descText && descText === (def0.desc || ''), `в подсказке описание эффекта: «${descText}»`);
  ok(ownerText && ownerText.includes(setup.nationName), `в подсказке нация-владелец: «${ownerText}» (${setup.nationName})`);
  ok(info.phase === phaseBefore.phase && info.insp === phaseBefore.insp && !info.modal, 'клик по чуду не запускает игровых действий и не открывает модалок');
  ok(info.tip && info.tipUntil > 1000 && info.tipUntil <= 6500, `подсказка сама скрывается через ~${info.tipUntil ? Math.round(info.tipUntil / 1000) : '?'} с`);
  // карточка реально нарисована на canvas: пиксели рядом с маркером изменились после клика
  const drawn = await page.eval(`(() => {
    const g = window.__game, r = g.renderer, ctx = r.ctx, dpr = r.dpr;
    const q = (r._wonderList || []).find(x => x.key === ${JSON.stringify(firstKey)}); const p = r.worldToScreen(q.x, q.y);
    const x0 = Math.max(0, Math.round((p.x - 150) * dpr)), y0 = Math.max(0, Math.round((p.y - 120) * dpr));
    const w0 = Math.min(r.canvas.width - x0, Math.round(300 * dpr)), h0 = Math.min(r.canvas.height - y0, Math.round(240 * dpr));
    r.render(performance.now()); const withTip = ctx.getImageData(x0, y0, w0, h0).data;
    const saved = r._wonderTip; r._wonderTip = null; r.render(performance.now()); const noTip = ctx.getImageData(x0, y0, w0, h0).data; r._wonderTip = saved; r.render(performance.now());
    let diff = 0; for (let i = 0; i < noTip.length; i += 4) if (Math.abs(withTip[i]-noTip[i]) + Math.abs(withTip[i+1]-noTip[i+1]) + Math.abs(withTip[i+2]-noTip[i+2]) > 30) diff++;
    return { diff, area: (w0 / dpr) * (h0 / dpr) };
  })()`);
  console.log('  .. tip card pixels: ' + JSON.stringify(drawn));
  ok(drawn.diff > 150, `карточка чуда нарисована на карте (изменено ${drawn.diff} px в окне вокруг маркера)`);

  // --- (e) чужие клики: форт, маркер, нация/пустая земля
  console.log('\n== (e) Форты, маркеры, земля — как раньше');
  const others = await page.eval(`(() => {
    const g = window.__game, r = g.renderer, w = g.world;
    r.render(performance.now());
    const q = (r._wonderList || []).find(x => x.key === ${JSON.stringify(firstKey)});
    const p = r.worldToScreen(q.x, q.y);
    const pw = r.screenToWorld(p.x, p.y + 84), pm = r.screenToWorld(p.x + 84, p.y);
    w.forts.push({ id: 9901, nationId: ${setup.nid}, x: pw.x, y: pw.y, name: 'Тест-форт', radius: 20 });
    w.markers.push({ id: 9902, nationId: ${setup.nid}, x: pm.x, y: pm.y, name: 'Тест-маркер', icon: '★', color: '#f3c969' });
    // вода для «пустого» клика
    let waterIdx = -1;
    for (let i = Math.floor(w.biomes.length * 0.35); i < w.biomes.length; i++) { if (!w.biomes[i] && w.owner[i] === 0) { const c = w.cellCenter(i); const pp = r.worldToScreen(c.x, c.y); if (pp.x > 80 && pp.x < r.viewW - 220 && pp.y > 120 && pp.y < r.viewH - 140 && Math.hypot(pp.x - p.x, pp.y - p.y) > 150) { waterIdx = i; break; } } }
    r.render(performance.now());
    return { fort: { sx: p.x, sy: p.y + 84 - 2 }, marker: { sx: p.x + 84, sy: p.y }, waterIdx };
  })()`);
  await page.eval(`(() => { const g = window.__game; g.inspector = null; g._wonderInfo = null; g.renderer._wonderTip = null; g.refreshUI(); return true; })()`);
  await page.mouseMove(Math.round(others.fort.sx), Math.round(others.fort.sy));
  await page.sleep(150);
  await page.click(Math.round(others.fort.sx), Math.round(others.fort.sy));
  await page.sleep(250);
  let r1 = await page.eval(`({ insp: window.__game.inspector, info: window.__game._wonderInfo || null })`);
  ok(r1.insp && r1.insp.kind === 'fort' && r1.insp.id === 9901, `клик по форту открывает инспектор форта (${JSON.stringify(r1.insp)})`);
  ok(!r1.info, 'клик по форту не показывает подсказку чуда');
  await page.eval(`(() => { const g = window.__game; g.inspector = null; g.refreshUI(); return true; })()`);
  await page.mouseMove(Math.round(others.marker.sx), Math.round(others.marker.sy));
  await page.sleep(150);
  await page.click(Math.round(others.marker.sx), Math.round(others.marker.sy));
  await page.sleep(250);
  r1 = await page.eval(`({ insp: window.__game.inspector, info: window.__game._wonderInfo || null })`);
  ok(r1.insp && r1.insp.kind === 'marker' && r1.insp.id === 9902, `клик по маркеру открывает инспектор маркера (${JSON.stringify(r1.insp)})`);
  ok(!r1.info, 'клик по маркеру не показывает подсказку чуда');
  // клик по пустой воде: ничего не падает, подсказка чуда скрывается, инспектор не меняется на чудо
  const wpos = await page.eval(`(() => { const r = window.__game.renderer, w = window.__game.world; const c = w.cellCenter(${others.waterIdx}); const p = r.worldToScreen(c.x, c.y); return { x: p.x, y: p.y, owner: w.owner[${others.waterIdx}], biome: w.biomes[${others.waterIdx}] }; })()`);
  await page.eval(`(() => { const g = window.__game; g.inspector = { kind: 'nation', id: 1 }; g._wonderInfo = null; g.renderer._wonderTip = { key: 'x', title: 't', owner: '', desc: '', until: Date.now() + 9000 }; g.refreshUI(); return true; })()`);
  await page.mouseMove(Math.round(wpos.x), Math.round(wpos.y));
  await page.sleep(120);
  await page.click(Math.round(wpos.x), Math.round(wpos.y));
  await page.sleep(250);
  r1 = await page.eval(`({ insp: window.__game.inspector, tip: window.__game.renderer._wonderTip || null, errs: 0 })`);
  ok(r1.insp && r1.insp.kind === 'nation', `клик по пустой земле не открывает подсказку чуда и не ломает инспектор (${JSON.stringify(r1.insp)}, вода=${wpos.owner}/${wpos.biome})`);
  ok(r1.tip === null, 'клик мимо чуда скрывает карточку чуда');

  // --- (e2) режим размещения чуда: клик по карте строит чудо, а не показывает подсказку
  console.log('\n== (e2) Размещение чуда (режим place)');
  const place = await page.eval(`(() => {
    const g = window.__game, r = g.renderer, w = g.world;
    // убираем одно чудо, чтобы было что строить, и ставим карту размещения
    w.wonders = (w.wonders || []).filter(q => q.wonderId !== 'palace');
    w.turn.phase = 'active';
    w.turn.action = { kind: 'wonder', mode: 'place', options: ['palace'] };
    g._wonderInfo = null; r._wonderTip = null; r._hoverWonderId = null;
    // камера — на территорию нации, с увеличением, чтобы клетки были просторнее
    const own = [];
    for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === ${setup.nid} && w.biomes[i]) own.push(w.cellCenter(i));
    let mx = 0, my = 0; for (const c of own) { mx += c.x; my += c.y; } mx /= Math.max(1, own.length); my /= Math.max(1, own.length);
    r.cam.zoom = Math.max(r.minZoom, Math.min(r.maxZoom, 2.2));
    r.cam.x = mx; r.cam.y = my;
    g.refreshUI();
    r.render(performance.now());
    // своя клетка в центре вида, подальше от маркеров чудес и тестовых форта/маркера
    const list = (r._wonderList || []).filter(q => q.kind === 'wonder');
    let pick = null;
    for (const c of own) {
      const p = r.worldToScreen(c.x, c.y);
      if (p.x < 120 || p.x > r.viewW - 200 || p.y < 140 || p.y > r.viewH - 180) continue;
      if (list.some(q => { const pp = r.worldToScreen(q.x, q.y); return Math.hypot(pp.x - p.x, pp.y - p.y) < 22; })) continue;
      if (w.forts.some(f => { const fp = r.worldToScreen(f.x, f.y); return Math.hypot(fp.x - p.x, fp.y - p.y - 2) < 26; })) continue;
      if (w.markers.some(m => { const mp = r.worldToScreen(m.x, m.y); return Math.hypot(mp.x - p.x, mp.y - p.y) < 26; })) continue;
      pick = { sx: p.x, sy: p.y, wx: c.x, wy: c.y }; break;
    }
    return pick;
  })()`);
  if (place) {
    await page.mouseMove(Math.round(place.sx), Math.round(place.sy));
    await page.sleep(150);
    const hovPlace = await page.eval(`({ hover: window.__game.renderer._hoverWonderId, cursor: window.__game.el.canvas.style.cursor })`);
    ok(hovPlace.hover === null && hovPlace.cursor !== 'pointer', `в режиме размещения чуда нет ховера чужих маркеров (hover=${JSON.stringify(hovPlace.hover)}, cursor=${hovPlace.cursor})`);
    await page.click(Math.round(place.sx), Math.round(place.sy));
    await page.sleep(350);
    const after = await page.eval(`(() => { const g = window.__game, w = g.world; return { built: (w.wonders || []).some(q => q.wonderId === 'palace'), phase: w.turn.phase, action: w.turn.action ? w.turn.action.kind : null, info: g._wonderInfo || null }; })()`);
    console.log('  .. place result: ' + JSON.stringify(after));
    ok(after.built, 'клик в режиме размещения построил чудо «Дворец»');
    ok(!after.info, 'клик в режиме размещения не показывает подсказку чуда');
  } else {
    ok(false, 'не найдена свободная своя клетка для размещения чуда');
  }

  // --- (g) компактность столиц и повтор после перестройки (оставшиеся чудеса — разные иконки)
  console.log('\n== (g) Столицы и все 7 иллюстраций');
  const icons = await page.eval(`(() => {
    const r = window.__game.renderer;
    r.overlays.wonders = true; window.__game.refreshUI(); r.render(performance.now());
    return (r._wonderList || []).map(q => ({ kind: q.kind, key: q.key, art: q.art || null, name: q.name, wonderId: q.wonderId || null }));
  })()`);
  const arts = icons.filter(q => q.kind === 'wonder').map(q => q.art);
  console.log('  .. arts: ' + JSON.stringify(arts));
  ok(new Set(arts).size >= 6, `у чудес разные иллюстрации (${arts.length} шт., уникальных ${new Set(arts).size})`);
  // столица: звёздочка компактная (по диффу оверлея в районе столицы)
  const capM = await page.eval(`(() => {
    const g = window.__game, r = g.renderer, w = g.world;
    const n = w.nations[${setup.nid}];
    if (!n || !n.capital) return { err: 'no-capital' };
    const c = n.capital;
    r.cam.zoom = 2.0; r.cam.x = c.x; r.cam.y = c.y; r._hoverWonderId = null;
    const p = r.worldToScreen(c.x, c.y); const dpr = r.dpr; const half = 60;
    const x0 = Math.round((p.x - half) * dpr), y0 = Math.round((p.y - half) * dpr), sz = Math.round(half * 2 * dpr);
    const ctx = r.ctx; const grab = () => ctx.getImageData(x0, y0, sz, sz).data;
    // изоляция: на время замера убираем чудеса, чтобы в окно попала только звезда столицы
    const savedWonders = Array.isArray(w.wonders) ? w.wonders : null;
    if (savedWonders) w.wonders = [];
    r.overlays.wonders = false; r.render(performance.now()); const off = grab();
    r.overlays.wonders = true; r.render(performance.now()); const on = grab();
    if (savedWonders) w.wonders = savedWonders;
    r.render(performance.now());
    let b = null; const upd = (x, y) => { if (!b) b = { x0: x, y0: y, x1: x, y1: y }; b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y); };
    for (let y = 0; y < sz; y++) for (let x = 0; x < sz; x++) { const i = (y * sz + x) * 4; const d = Math.max(Math.abs(on[i]-off[i]), Math.abs(on[i+1]-off[i+1]), Math.abs(on[i+2]-off[i+2])); if (d >= 7) upd(x, y); }
    if (!b) return { err: 'no-diff' };
    const rad = Math.max(Math.abs(b.x0 / dpr - half), Math.abs((b.x1 + 1) / dpr - half), Math.abs(b.y0 / dpr - half), Math.abs((b.y1 + 1) / dpr - half));
    return { w: +((b.x1 - b.x0 + 1) / dpr).toFixed(1), h: +((b.y1 - b.y0 + 1) / dpr).toFixed(1), r: +rad.toFixed(1) };
  })()`);
  console.log('  .. capital: ' + JSON.stringify(capM));
  if (!capM.err) {
    ok(capM.w <= 44 && capM.h <= 44, `столица компактна (${capM.w}×${capM.h} px на зуме 2)`);
  } else ok(false, `столица не найдена для замера (${capM.err})`);

  // --- (f) консоль без ошибок
  const errs = (page.errors || []).filter(e => !/kaspersky-labs\.com/i.test(e.text || '')).map(e => `[${e.kind}] ${e.text}`);
  ok(errs.length === 0, `консоль без ошибок${errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''}`);

  console.log('\n  .. ИТОГО по замерам: ' + JSON.stringify(before));
} catch (e) {
  failed++;
  failures.push('исключение: ' + e.message);
  console.log('  FAIL исключение: ' + String(e.message).split('\n').slice(0, 4).join(' | '));
} finally {
  await close();
}

console.log(`\nИтог: ${passed} passed, ${failed} failed`);
if (failed) { console.log('Провалы:'); for (const f of failures) console.log('  - ' + f); }
process.exit(failed ? 1 : 0);
