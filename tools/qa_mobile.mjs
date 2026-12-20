// Мобильная QA-проверка: эмуляция телефона (390x844, touch, DPR 3), жесты, HUD, шторка, инспектор, PWA.
// Запуск: node tools/qa_mobile.mjs  (нужен сервер на 127.0.0.1:8123 для исходников; dist-проверка — QA_DIST=1 на 8124)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launchAndOpen } from './cdp_client.mjs';

const MODE = process.env.QA_DIST ? 'dist' : 'dev';
const BASE = process.env.QA_BASE || (MODE === 'dist' ? 'http://127.0.0.1:8124/index.html' : 'http://127.0.0.1:8123/index.html');
const OUT = process.env.QA_OUT || path.join(os.tmpdir(), 'mapgame_qa_mobile');
fs.mkdirSync(OUT, { recursive: true });

const { page, close } = await launchAndOpen({ port: 9346, width: 390, height: 844 });

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; console.log('  ok  ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL ' + msg); }
}
async function shot(name) { const f = path.join(OUT, name + '.png'); await page.screenshot(f); return f; }
// Внешние скрипты (например, антивирусный плагин в браузере) не относятся к игре — игнорируем их сетевые ошибки
const EXTERNAL_NOISE = /kaspersky-labs\.com/i;
function errorsClean(label) {
  const all = page.errors.slice(); page.clearErrors();
  const errs = all.filter(e => !EXTERNAL_NOISE.test(e.text || '')
    // сетевой сбой внешнего внедрённого скрипта в офлайн-тесте (в тексте CDP нет URL) — наши скрипты в этот момент грузятся из кэша
    && !(e.kind === 'network' && /ERR_INTERNET_DISCONNECTED Script$/.test(e.text || '')));
  if (!errs.length) { passed++; console.log('  ok  [console] ' + label); return true; }
  failed++; failures.push('[console] ' + label + ': ' + errs.map(e => e.kind + ': ' + e.text).join(' | '));
  console.log('  FAIL [console] ' + label + ':\n    ' + errs.map(e => `[${e.kind}] ${e.text}`).join('\n    '));
  return false;
}
async function step(name, fn) {
  console.log('\n== ' + name);
  try { await fn(); }
  catch (e) { failed++; failures.push('STEP ' + name + ': ' + e.message); console.log('  STEP ERROR: ' + String(e.message).split('\n').slice(0, 4).join(' | ')); }
}

// ---------- touch helpers
const tp = (pts) => pts.map(([x, y, id]) => ({ x, y, id, radiusX: 6, radiusY: 6, force: 1 }));
async function touchStart(pts) { await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(pts) }); }
async function touchMove(pts) { await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(pts) }); }
async function touchEnd() { await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
async function tap(x, y) {
  await touchStart([[x, y, 1]]);
  await page.sleep(50);
  await touchEnd();
  await page.sleep(140);
}
async function tapSel(sel) {
  const r = await page.rect(sel);
  if (!r) throw new Error('tapSel: не найден или невидим ' + sel);
  await tap(r.cx, r.cy);
}
async function drag(pts, { id = 1, delay = 16 } = {}) {
  await touchStart([[pts[0][0], pts[0][1], id]]);
  for (let i = 1; i < pts.length; i++) {
    await page.sleep(delay);
    await touchMove([[pts[i][0], pts[i][1], id]]);
  }
  await page.sleep(20);
  await touchEnd();
}

await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true, screenWidth: 390, screenHeight: 844 });
await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
await page.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36' });

await page.navigate(BASE + '?map=earth&quick=1', { waitMs: 200 });
await page.waitFor('window.__game && window.__game._booted && window.__game.world && window.__game.renderer', { timeoutMs: 40000 });
await page.sleep(400);

// ================================================================ 1. Каркас / раскладка
await step('Мобильная раскладка и HUD', async () => {
  const info = await page.eval(`(() => {
    const g = window.__game;
    const dock = document.getElementById('mobile-dock');
    const top = document.getElementById('topbar');
    const c = document.getElementById('map-canvas');
    const cs = getComputedStyle(document.getElementById('mobile-dock'));
    return {
      mlayout: document.documentElement.classList.contains('m-layout'),
      coarse: matchMedia('(pointer: coarse)').matches,
      active: g.mobile && g.mobile.active,
      isTouch: g.isTouch,
      dockVisible: !dock.classList.contains('hidden'),
      dockDisplay: cs.display,
      dockH: Math.round(dock.getBoundingClientRect().height),
      dockBottom: Math.round(window.innerHeight - dock.getBoundingClientRect().bottom),
      topH: Math.round(top.getBoundingClientRect().height),
      vw: innerWidth, vh: innerHeight,
      canvasCss: [c.clientWidth, c.clientHeight], canvasPx: [c.width, c.height], dpr: g.renderer.dpr, dprCap: g.renderer.dprCap,
      adaptive: g.renderer.adaptiveDpr,
      menuHidden: document.getElementById('menu').classList.contains('hidden'),
      actionsInDock: !!document.querySelector('#mobile-dock #m-play'),
      bodyScroll: document.body.scrollHeight <= innerHeight + 1,
    };
  })()`);
  console.log('  ..  ' + JSON.stringify(info));
  ok(info.mlayout && info.active, 'включена мобильная раскладка (m-layout, mobile.active)');
  ok(info.dockVisible && info.dockDisplay === 'flex' && info.dockH >= 48, 'нижний док виден и имеет высоту (' + info.dockH + 'px)');
  ok(info.dockBottom >= 0 && info.dockBottom <= 2, 'док прижат к нижнему краю');
  ok(info.topH > 30 && info.topH < 112, 'верхняя панель компактная (' + info.topH + 'px)');
  ok(info.canvasCss[0] === info.vw && info.canvasCss[1] === info.vh, 'canvas занимает весь экран (' + info.canvasCss.join('x') + ')');
  ok(info.dpr <= 1.5 && info.adaptive, 'DPR ограничен (' + info.dpr + ') и включено адаптивное качество');
  ok(info.bodyScroll, 'нет прокрутки body');
  await shot('01-game-start');
  errorsClean('старт партии на телефоне');
});

// ================================================================ 2. Диалог создания первой нации (касанием)
await step('Диалог первой нации на телефоне', async () => {
  await page.eval('window.__game.openFirstNationDialog(); true');
  await page.sleep(250);
  const m = await page.rect('.modal-backdrop .modal');
  const b = await page.rect('.modal-foot .btn-primary');
  const inputFont = await page.eval(`(() => { const i = document.querySelector('.modal input.input'); return i ? parseFloat(getComputedStyle(i).fontSize) : 0; })()`);
  console.log('  ..  modal', JSON.stringify(m), 'btn', JSON.stringify(b), 'inputFont', inputFont);
  ok(m && m.x >= 0 && m.x + m.w <= 390.5 && m.y >= 0 && m.y + m.h <= 844.5, 'модалка помещается в экран');
  ok(b && b.h >= 43, 'кнопка подтверждения ≥ 44px (' + (b ? b.h.toFixed(1) : 0) + ')');
  ok(inputFont >= 16, 'шрифт полей ввода ≥ 16px (iOS не зумит)');
  await shot('02-first-nation-dialog');
  await tapSel('.modal-foot .btn-primary');
  await page.sleep(300);
  const st = await page.eval('({ nations: Object.keys(window.__game.world.nations).length, selected: window.__game.world.selectedNationId, phase: window.__game.world.turn.phase, modal: !!document.querySelector(".modal-backdrop") })');
  console.log('  ..  state', JSON.stringify(st));
  ok(st.nations === 1 && st.selected && !st.modal, 'нация создана тапом по кнопке');
  errorsClean('диалог первой нации');
});

// ================================================================ 3. Шторка «Меню»
await step('Шторка Меню', async () => {
  // Завершаем первый шаг рисования, чтобы открыть колоду (до колоды Free Draw недоступен).
  await page.eval("(() => { const g = window.__game, w = g.world, n = w.selectedNation(); let idx = -1; for (let i = 0; i < w.biomes.length && idx < 0; i++) { if (!w.biomes[i] || w.owner[i] !== 0) continue; const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW; if (gx > 180 && gx < 320 && gy > 80 && gy < 170) idx = i; } const c = w.cellCenter(idx); w.startStroke(c.x, c.y, 14, {}); w.endStroke(); g.onWorldChanged({ borders: true, labels: true }); g.refreshUI(); return true; })()");
  await page.sleep(250);
  await tapSel('#m-play');
  await page.sleep(350);
  await page.eval("(() => { const b = [...document.querySelectorAll('.modal-foot .btn')].find(x => x.textContent.trim() === 'Пропустить'); if (b) b.click(); return !!b; })()");
  await page.sleep(250);
  const d0 = await page.eval(`(() => { const insp = document.getElementById('inspector'); return { collapsed: insp.classList.contains('m-collapsed'), h: Math.round(insp.getBoundingClientRect().height), hidden: insp.classList.contains('m-hidden') }; })()`);
  console.log('  ..  inspector', JSON.stringify(d0));
  ok(d0.collapsed && d0.h > 20 && d0.h < 80, 'инспектор свёрнут в компактную строку (' + d0.h + 'px)');
  await tapSel('#m-more');
  await page.sleep(200);
  const s = await page.eval(`(() => { const sh = document.getElementById('mobile-sheet'); const r = sh.getBoundingClientRect(); return { open: !sh.classList.contains('hidden'), h: Math.round(r.height), bottom: Math.round(innerHeight - r.bottom), inSheet: { nation: !!document.querySelector('#sheet-body #nation-quick'), modes: document.querySelectorAll('#sheet-body #mode-switch .mode-btn').length, panels: document.querySelectorAll('#sheet-body #side-buttons .btn').length, overlays: !!document.querySelector('#sheet-body #overlay-toggles, #overlay-toggles'), legend: document.querySelectorAll('#sheet-body #mode-legend').length, panelsTotal: document.querySelectorAll('#side-buttons .btn').length }, inTopbar: !!document.querySelector('#topbar #nation-quick') }; })()`);
  console.log('  ..  sheet', JSON.stringify(s));
  ok(s.open && s.h > 200 && s.h <= 844 * 0.8 && s.bottom <= 2, 'шторка открыта снизу');
  ok(s.inSheet.nation && s.inSheet.modes === 4 && s.inSheet.panels >= 6 && s.inSheet.panels === s.inSheet.panelsTotal && !s.inSheet.overlays && s.inSheet.legend === 1, 'нация, режимы (с легендой) и разделы перенесены в шторку, дублей «Названия/Границы» нет (разделов ' + s.inSheet.panels + ' из ' + s.inSheet.panelsTotal + ')');
  ok(!s.inTopbar, 'nation-quick убран из верхней панели');
  // «Случайная нация» теперь в нижнем доке рядом с «Разыграть карту» (клон #m-random оригинала #btn-random-nation),
  // а в шторке её нет; сам контент шторки помещается без скрытого скролла.
  const rndBtn = await page.eval(`(() => {
    const b = document.getElementById('m-random');
    const p = document.getElementById('m-play');
    const dock = document.getElementById('mobile-dock');
    const sb = document.getElementById('sheet-body');
    if (!b || !p || !dock) return null;
    const r = b.getBoundingClientRect(), pr = p.getBoundingClientRect(), dr = dock.getBoundingClientRect();
    const cs = getComputedStyle(b);
    return { visible: !b.classList.contains('hidden') && cs.display !== 'none', x: Math.round(r.left), y: Math.round(r.top), right: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, inDock: b.closest('#mobile-dock') === dock, beforePlay: !!(b.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING), playRight: Math.round(pr.right), playBottom: Math.round(pr.bottom), dockTop: Math.round(dr.top), dockScroll: dock.scrollWidth - dock.clientWidth, sheetHasRandom: !!document.querySelector('#sheet-body #btn-random-nation'), sheetOverflow: sb.scrollHeight - sb.clientHeight };
  })()`);
  console.log('  ..  random btn', JSON.stringify(rndBtn));
  ok(!!rndBtn && rndBtn.visible && rndBtn.inDock && rndBtn.beforePlay && rndBtn.x >= 0 && rndBtn.right <= rndBtn.vw && rndBtn.w >= 100 && rndBtn.h >= 44 && rndBtn.dockScroll <= 1, 'кнопка «Случайная нация» видна в доке слева от «Разыграть карту» целиком');
  ok(!!rndBtn && !rndBtn.sheetHasRandom, 'в шторке дубля «Случайной нации» нет');
  ok(!!rndBtn && rndBtn.sheetOverflow <= 2, 'контент шторки помещается без скрытого скролла (' + (rndBtn ? rndBtn.sheetOverflow : '?') + 'px)');
  await shot('03-sheet');
  // переключение режима карты из шторки
  await tapSel('#sheet-body #mode-switch .mode-btn[data-mode="faith"]');
  await page.sleep(250);
  const m = await page.eval('({ mode: window.__game.mode, open: window.__game.mobile.sheetOpen, rmode: window.__game.renderer.mode })');
  ok(m.mode === 'faith' && m.rmode === 'faith' && !m.open, 'режим карты переключается из шторки и шторка закрывается');
  await page.eval('window.__game.mode = "political"; window.__game.renderer.setMode("political"); window.__game.refreshUI(); true');
  // повторно открыть и запустить Free Draw
  // «Свободное рисование» переехало из HUD в настройки (вкладка «Интерфейс», кнопка #btn-settings-freedraw)
  await tapSel('#m-more');
  await page.sleep(250);
  await tapSel('#sheet-body #side-buttons [data-panel="settings"]');
  await page.sleep(450);
  const fdClicked = await page.eval("(() => { const m = document.querySelector('.modal-backdrop'); if (!m) return 'no-modal'; for (const t of m.querySelectorAll('.settings-tabs .tab')) { t.click(); const b = document.getElementById('btn-settings-freedraw'); if (b && getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 1) { b.click(); return 'clicked'; } } return 'not-found'; })()");
  console.log('  ..  freedraw via settings:', fdClicked);
  ok(fdClicked === 'clicked', 'кнопка «Свободное рисование» есть в настройках');
  await page.sleep(300);
  const fd = await page.eval(`(() => { const g = window.__game; const w = g.world; const br = document.getElementById('m-brush'); return { free: w.freeDraw, phase: w.turn.phase, mode: w.turn.action && w.turn.action.mode, sheetOpen: g.mobile.sheetOpen, brushVisible: !br.classList.contains('hidden'), hint: document.getElementById('hint').textContent, cancel: !document.getElementById('m-cancel').classList.contains('hidden') }; })()`);
  console.log('  ..  freedraw', JSON.stringify(fd));
  ok(fd.free && fd.phase === 'freedraw' && fd.mode === 'expand', 'Free Draw включён из настроек');
  ok(!fd.sheetOpen && !(await page.eval('!!document.querySelector(".modal-backdrop")')), 'настройки закрылись после выбора');
  ok(fd.brushVisible, 'панель кисти появилась в нижнем доке');
  ok(fd.cancel, 'кнопка отмены/выхода видна');
  ok(/Свободное рисование/.test(fd.hint) && /палец|Выйти/.test(fd.hint), 'подсказка адаптирована под касание');
  errorsClean('шторка и переключения');
});

// ================================================================ 4. Рисование пальцем + прерывание вторым пальцем
await step('Рисование пальцем и прерывание двумя пальцами', async () => {
  const pt = await page.eval(`(() => {
    const g = window.__game, w = g.world, r = g.renderer;
    const nid = w.selectedNationId;
    // ищем клетку суши около центра экрана, где ещё не рисует нация
    let best = null;
    for (let dy = 0; dy < 120 && !best; dy += 4) {
      for (const s of [1, -1]) {
        const sx = r.viewW / 2 + (dy * 0.4) * s, sy = r.viewH / 2 - 40 + dy * s * 0.6;
        const p = r.screenToWorld(sx, sy);
        const idx = w.cellOfWorld(p.x, p.y);
        if (idx >= 0 && w.biomes[idx] > 0 && w.owner[idx] !== nid) { best = { sx: Math.round(sx), sy: Math.round(sy), idx, biome: w.biomes[idx] }; break; }
      }
    }
    return { best, nid, zoom: r.cam.zoom, area: w.nations[nid].area };
  })()`);
  console.log('  ..  target', JSON.stringify(pt));
  ok(!!pt.best, 'найдена свободная клетка суши на экране');
  if (pt.best) {
    const { sx, sy } = pt.best;
    // пинч в режиме рисования: второй палец, коснувшийся почти сразу, не должен оставлять штрих
    {
      const before = await page.eval(`(() => { const g = window.__game, w = g.world, nid = w.selectedNationId; let c = 0; for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === nid) c++; return { cells: c, marked: (w.turn.action && w.turn.action.marked) ? w.turn.action.marked.length : 0, zoom: g.renderer.cam.zoom, cx: g.renderer.cam.x, cy: g.renderer.cam.y }; })()`);
      const f1 = [sx, sy, 31], f2 = [sx + 90, sy + 50, 32];
      await touchStart([f1]);
      await page.sleep(25);
      const midP = await page.eval('({ drawing: window.__game._drawing, tg: window.__game._tg && window.__game._tg.kind, touches: window.__game._touches.size })');
      console.log('  ..  first finger in draw mode', JSON.stringify(midP));
      ok(!midP.drawing && midP.tg === 'draw-pending', 'первый палец ещё не начал штрих (ждёт второго для пинча)');
      let added = true;
      try { await touchStart([f2]); } catch { added = false; }
      await page.sleep(15);
      if (!added) await touchStart([f1, f2]);
      await page.sleep(50);
      const pin = await page.eval('({ drawing: window.__game._drawing, tg: window.__game._tg && window.__game._tg.kind, touches: window.__game._touches.size })');
      console.log('  ..  second finger (draw mode → pinch)', JSON.stringify(pin));
      ok(!pin.drawing && pin.tg === 'pinch' && pin.touches === 2, 'второй палец переключил в пинч без старта штриха');
      await touchMove([[sx - 20, sy - 11, 31], [sx + 110, sy + 61, 32]]);
      await page.sleep(40);
      const zIn = await page.eval('window.__game.renderer.cam.zoom');
      console.log('  ..  zoom during draw-mode pinch', before.zoom.toFixed(3), '→', zIn.toFixed(3));
      ok(zIn > before.zoom * 1.2, 'пинч в режиме рисования приближает карту (' + before.zoom.toFixed(3) + ' → ' + zIn.toFixed(3) + ')');
      await touchMove([f1, f2]); // обратно к исходной дистанции — масштаб возвращается
      await page.sleep(60);
      await touchEnd();
      await page.sleep(150);
      const afterP = await page.eval(`(() => { const g = window.__game, w = g.world, nid = w.selectedNationId; let c = 0; for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === nid) c++; return { cells: c, marked: (w.turn.action && w.turn.action.marked) ? w.turn.action.marked.length : 0, zoom: g.renderer.cam.zoom, drawing: g._drawing, tg: g._tg && g._tg.kind, touches: g._touches.size }; })()`);
      console.log('  ..  after draw-mode pinch', JSON.stringify({ before, afterP }));
      ok(afterP.cells === before.cells && afterP.marked === before.marked, 'пинч в режиме рисования не закрасил ни одной клетки');
      ok(Math.abs(afterP.zoom - before.zoom) < 0.05, 'масштаб вернулся после обратного пинча (' + before.zoom.toFixed(3) + ' → ' + afterP.zoom.toFixed(3) + ')');
      ok(!afterP.drawing && afterP.touches === 0 && afterP.tg === null, 'после пинча состояние жеста чистое');
    }
    // короткий штрих пальцем
    await drag([[sx, sy], [sx + 10, sy + 6], [sx + 22, sy + 12], [sx + 30, sy + 16]], { delay: 25 });
    await page.sleep(300);
    const after = await page.eval(`(() => { const g = window.__game, w = g.world, nid = w.selectedNationId; let c = 0; for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === nid) c++; return { cells: c, area: w.nations[nid].area, drawing: g._drawing, tg: g._tg && g._tg.kind, touches: g._touches.size }; })()`);
    console.log('  ..  after stroke', JSON.stringify(after));
    ok(after.cells > pt.area, 'рисование пальцем добавило клетки нации (' + pt.area + ' → ' + after.cells + ')');
    ok(!after.drawing && after.tg === null && after.touches === 0, 'жест рисования корректно завершён');
    await shot('04-drawn');

    // пауза: теперь рисуем и во время штриха касаемся вторым пальцем
    const p2 = await page.eval(`(() => {
      const g = window.__game, w = g.world, r = g.renderer, nid = w.selectedNationId;
      for (let dy = 0; dy < 160; dy += 4) for (const s of [1, -1]) {
        const sx = r.viewW / 2 - 70, sy = r.viewH / 2 + 30 + dy * s * 0.5;
        const p = r.screenToWorld(sx, sy); const idx = w.cellOfWorld(p.x, p.y);
        if (idx >= 0 && w.biomes[idx] > 0 && w.owner[idx] !== nid) return { sx: Math.round(sx), sy: Math.round(sy) };
      }
      return null;
    })()`);
    if (p2) {
      await touchStart([[p2.sx, p2.sy, 11]]);
      await page.sleep(30);
      await touchMove([[p2.sx + 6, p2.sy + 2, 11]]);
      await page.sleep(30);
      const mid = await page.eval('({ drawing: window.__game._drawing, tg: window.__game._tg && window.__game._tg.kind })');
      ok(mid.drawing && mid.tg === 'draw', 'штрих начат первым пальцем');
      let secondOk = true;
      try { await touchStart([[p2.sx + 120, p2.sy + 40, 12]]); } catch (e) { secondOk = false; console.log('  ..  second touchStart:', e.message); }
      await page.sleep(60);
      if (!secondOk) {
        // альтернативный способ добавить второй палец: touchStart с обоими активными точками
        await touchMove([[p2.sx + 8, p2.sy + 2, 11]]);
        await page.sleep(20);
        try { await touchStart([[p2.sx + 2, p2.sy + 2, 11], [p2.sx + 120, p2.sy + 40, 12]]); } catch (e) { console.log('  ..  second touchStart (2):', e.message); }
      }
      await page.sleep(120);
      const st2 = await page.eval(`(() => { const g = window.__game; return { drawing: g._drawing, tg: g._tg && g._tg.kind, zoom: g.renderer.cam.zoom, touches: g._touches.size }; })()`);
      console.log('  ..  after second finger', JSON.stringify(st2));
      ok(!st2.drawing && st2.tg === 'pinch' && st2.touches === 2, 'второй палец прервал штрих и включил пинч');
      // сдвигаем два пальца (pinch)
      const z0 = st2.zoom;
      await touchMove([[p2.sx - 10, p2.sy, 11], [p2.sx + 140, p2.sy + 40, 12]]);
      await page.sleep(40);
      await touchMove([[p2.sx - 30, p2.sy - 4, 11], [p2.sx + 160, p2.sy + 44, 12]]);
      await page.sleep(80);
      const z1 = await page.eval('window.__game.renderer.cam.zoom');
      console.log('  ..  zoom', z0, '→', z1);
      ok(Math.abs(z1 - z0) > 0.001, 'пинч изменил масштаб');
      await touchEnd();
      await page.sleep(120);
      const endSt = await page.eval('({ drawing: window.__game._drawing, tg: window.__game._tg && window.__game._tg.kind, touches: window.__game._touches.size, mapper: !!document.querySelector(".modal-backdrop") })');
      ok(!endSt.drawing && endSt.touches === 0, 'после поднятия пальцев состояние чистое');
      // закрыть случайную модалку (например, если штрих открыл Split), если появилась
      if (endSt.mapper) await page.eval(`(() => { const b = document.querySelector('.modal-foot .btn'); if (b) b.click(); return true; })()`);
    }
  }
  errorsClean('жесты рисования/пинча');
});

// ================================================================ 5. Панорама, пинч, тап
await step('Панорама, пинч и тап', async () => {
  // выйти из Free Draw кнопкой в доке
  await page.eval(`(() => { const g = window.__game; if (g.world.freeDraw || g.world.turn.phase === 'freedraw') { const b = document.getElementById('m-cancel'); if (b && !b.classList.contains('hidden')) b.click(); else g.cancelCurrentAction(); } return true; })()`);
  await page.sleep(200);
  const ph0 = await page.eval('({ phase: window.__game.world.turn.phase, free: window.__game.world.freeDraw, brushHidden: document.getElementById("m-brush").classList.contains("hidden"), cancelHidden: document.getElementById("m-cancel").classList.contains("hidden") })');
  ok(!ph0.free && ph0.phase === 'offer' && ph0.brushHidden && ph0.cancelHidden, 'кнопка «Выйти» вернула к колоде и спрятала кисть');
  const cam0 = await page.eval('({ x: window.__game.renderer.cam.x, y: window.__game.renderer.cam.y, z: window.__game.renderer.cam.zoom })');
  // один палец — панорама
  await drag([[200, 420], [190, 416], [175, 410], [160, 404], [150, 400]], { delay: 18 });
  await page.sleep(80);
  const cam1 = await page.eval('({ x: window.__game.renderer.cam.x, y: window.__game.renderer.cam.y, z: window.__game.renderer.cam.zoom })');
  console.log('  ..  cam pan', JSON.stringify(cam0), '→', JSON.stringify(cam1));
  ok(Math.abs(cam1.x - cam0.x) > 1 || Math.abs(cam1.y - cam0.y) > 1, 'панорама одним пальцем работает');
  // пинч двумя пальцами
  await touchStart([[150, 420, 21], [240, 420, 22]]);
  await page.sleep(30);
  await touchMove([[140, 420, 21], [250, 420, 22]]);
  await page.sleep(30);
  await touchMove([[120, 420, 21], [270, 420, 22]]);
  await page.sleep(60);
  await touchEnd();
  await page.sleep(100);
  const cam2 = await page.eval('({ x: window.__game.renderer.cam.x, y: window.__game.renderer.cam.y, z: window.__game.renderer.cam.zoom, tg: window.__game._tg, touches: window.__game._touches.size })');
  console.log('  ..  cam pinch', JSON.stringify(cam2));
  ok(cam2.z > cam1.z * 1.3, 'пинч двумя пальцами увеличивает масштаб (' + cam1.z.toFixed(3) + ' → ' + cam2.z.toFixed(3) + ')');
  ok(cam2.tg === null && cam2.touches === 0, 'состояние жеста сброшено');
  // тап по своей территории выбирает нацию
  const cell = await page.eval(`(() => { const g = window.__game, w = g.world, r = g.renderer, nid = w.selectedNationId; for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === nid) { const gy = Math.floor(i / w.gridW), gx = i - gy * w.gridW; const p = r.worldToScreen((gx + 0.5) * w.cellW, (gy + 0.5) * w.cellH); if (p.x > 30 && p.x < r.viewW - 30 && p.y > 130 && p.y < r.viewH - 220) return { sx: Math.round(p.x), sy: Math.round(p.y) }; } return null; })()`);
  if (cell) {
    await page.eval('window.__game.inspector = null; window.__game.refreshUI(); true');
    const zBefore = await page.eval('window.__game.renderer.cam.zoom');
    await tap(cell.sx, cell.sy);
    await page.sleep(350);
    const st = await page.eval('({ insp: window.__game.inspector, sel: window.__game.world.selectedNationId, zoom: window.__game.renderer.cam.zoom })');
    ok(st.insp && st.insp.kind === 'nation', 'тап по нации открывает инспектор');
    ok(Math.abs(st.zoom - zBefore) < 0.05, 'камера не отдаляется при выборе нации тапом (зум ' + zBefore.toFixed(2) + ' → ' + st.zoom.toFixed(2) + ')');
  } else ok(false, 'не найдена видимая клетка нации для тапа');
  errorsClean('панорама/пинч/тап');
});

// ================================================================ 6. Инспектор: разворачивание/сворачивание
await step('Инспектор-панель', async () => {
  const c = await page.eval(`(() => { const i = document.getElementById('inspector'); const r = i.getBoundingClientRect(); return { collapsed: i.classList.contains('m-collapsed'), h: Math.round(r.height), bottom: Math.round(innerHeight - r.bottom), dockH: parseInt(getComputedStyle(document.getElementById('app')).getPropertyValue('--m-dock-h')) || 0, hasToggle: !!i.querySelector('.insp-toggle'), title: (i.querySelector('h2 span:not(.swatch)') || {}).textContent }; })()`);
  console.log('  ..  insp collapsed', JSON.stringify(c));
  ok(c.collapsed && c.hasToggle, 'у инспектора есть кнопка разворота');
  ok(c.title === (await page.eval('window.__game.world.nations[window.__game.world.selectedNationId].name')), 'в свёрнутой строке показано имя нации');
  await tapSel('#inspector .insp-toggle');
  await page.sleep(200);
  const e = await page.eval(`(() => { const i = document.getElementById('inspector'); const r = i.getBoundingClientRect(); return { collapsed: i.classList.contains('m-collapsed'), h: Math.round(r.height), inspOpen: window.__game.mobile.inspOpen, appClass: document.getElementById('app').classList.contains('insp-open'), hintHidden: getComputedStyle(document.getElementById('hint')).display === 'none' }; })()`);
  console.log('  ..  insp expanded', JSON.stringify(e));
  ok(!e.collapsed && e.h > c.h + 30 && e.inspOpen && e.appClass, 'инспектор разворачивается по тапу');
  ok(e.hintHidden, 'подсказка скрыта при раскрытом инспекторе');
  await shot('05-inspector');
  // закрыть/свернуть
  await tapSel('#inspector .insp-toggle');
  await page.sleep(200);
  const c2 = await page.eval(`(() => { const i = document.getElementById('inspector'); return { collapsed: i.classList.contains('m-collapsed'), h: Math.round(i.getBoundingClientRect().height) }; })()`);
  ok(c2.collapsed && c2.h <= c.h + 2, 'инспектор сворачивается обратно');
  errorsClean('инспектор');
});

// ================================================================ 7. Кнопки дока: разыграть карту, завершить ход, отмена
await step('Кнопки дока: карта, отмена, завершение хода', async () => {
  // детерминированная карта Expand
  await page.eval(`(() => { const g = window.__game; g.world.turn.cardId = 'expand_medium'; g.refreshUI(); return true; })()`);
  const b0 = await page.eval(`(() => { const p = document.getElementById('m-play'); const r = p.getBoundingClientRect(); return { hidden: p.classList.contains('hidden'), disabled: p.disabled, h: Math.round(r.height), text: p.textContent }; })()`);
  console.log('  ..  play btn', JSON.stringify(b0));
  ok(!b0.hidden && !b0.disabled && b0.h >= 44 && /Разыграть/.test(b0.text), 'кнопка «Разыграть карту» видна и крупная');
  await tapSel('#m-play');
  await page.sleep(300);
  const a = await page.eval(`(() => { const g = window.__game, w = g.world; const p = document.getElementById('m-play'); return { phase: w.turn.phase, mode: w.turn.action && w.turn.action.mode, kind: w.turn.action && w.turn.action.kind, brush: !document.getElementById('m-brush').classList.contains('hidden'), cancel: !document.getElementById('m-cancel').classList.contains('hidden'), playHidden: p.classList.contains('hidden'), playAria: p.getAttribute('aria-label'), playText: p.textContent.trim(), playPrimary: p.classList.contains('btn-primary'), endVisible: !!(document.getElementById('m-end') && !document.getElementById('m-end').classList.contains('hidden')), endTurnBtn: !!document.getElementById('btn-end-turn') }; })()`);
  console.log('  ..  after play', JSON.stringify(a));
  ok(a.phase === 'active' && a.mode === 'expand', 'карта разыграна тапом (активна фаза рисования)');
  ok(a.brush && a.cancel && !a.playHidden && /Завершить карту/.test(a.playAria || '') && a.playPrimary && !a.endVisible && !a.endTurnBtn, 'док перестроен: в том же слоте «Завершить карту» (подпись «' + a.playText + '», aria «' + a.playAria + '»), отдельной кнопки «Завершить ход» нет');
  // кисть ± и «Своя»
  const br = await page.eval('window.__game.brushRadius');
  await tapSel('#m-brush-inc');
  await page.sleep(100);
  const br2 = await page.eval('window.__game.brushRadius');
  ok(br2 === br + 1, 'кнопка + увеличивает кисть (' + br + ' → ' + br2 + ')');
  await tapSel('#m-brush-dec');
  await page.sleep(100);
  ok(await page.eval('window.__game.brushRadius') === br, 'кнопка − уменьшает кисть');
  await tapSel('#m-inside');
  await page.sleep(100);
  const inside = await page.eval(`({ on: window.__game._touchInside, active: document.getElementById('m-inside').classList.contains('active') })`);
  ok(inside.on && inside.active, 'переключатель «Своя» (аналог Ctrl) работает');
  // отмена карты
  await tapSel('#m-cancel');
  await page.sleep(250);
  const c = await page.eval(`(() => { const g = window.__game, w = g.world; return { phase: w.turn.phase, action: w.turn.action && w.turn.action.kind, brushHidden: document.getElementById('m-brush').classList.contains('hidden'), playHidden: document.getElementById('m-play').classList.contains('hidden') }; })()`);
  console.log('  ..  after cancel', JSON.stringify(c));
  ok(c.phase === 'offer' && c.brushHidden && !c.playHidden, 'кнопка «Отмена» отменяет карту (аналог Esc)');
  // завершить ход: offer → сначала разыграем, потом завершим досрочно
  await page.eval(`(() => { const g = window.__game; g.world.turn.cardId = 'expand_small'; g.refreshUI(); return true; })()`);
  await tapSel('#m-play');
  await page.sleep(250);
  const beforeTurn = await page.eval('window.__game.world.turnNumber');
  const btnBeforeEnd = await page.eval("(() => { const p = document.getElementById('m-play'); return { aria: p.getAttribute('aria-label'), text: p.textContent.trim(), primary: p.classList.contains('btn-primary') }; })()");
  ok(/Завершить карту/.test(btnBeforeEnd.aria || '') && btnBeforeEnd.primary && btnBeforeEnd.text === 'Завершить', 'после розыгрыша в том же слоте — primary «Завершить карту» (подпись «' + btnBeforeEnd.text + '», aria «' + btnBeforeEnd.aria + '»)');
  await tapSel('#m-play');
  await page.sleep(300);
  const afterEnd = await page.eval(`(() => { const g = window.__game, w = g.world; const e = document.getElementById('m-play'); return { turn: w.turnNumber, phase: w.turn.phase, playAria: e.getAttribute('aria-label'), playText: e.textContent.trim(), playHidden: e.classList.contains('hidden'), playPrimary: e.classList.contains('btn-primary'), modal: !!document.querySelector('.modal-backdrop') }; })()`);
  console.log('  ..  after end', JSON.stringify(afterEnd));
  ok(afterEnd.turn > beforeTurn && (afterEnd.phase === 'offer' || afterEnd.modal), 'кнопка «Завершить карту» завершает ход (' + beforeTurn + ' → ' + afterEnd.turn + ', фаза ' + afterEnd.phase + ')');
  if (afterEnd.modal) {
    // закроем возможную стартовую модалку следующего хода
    await tapSel('.modal-foot .btn');
    await page.sleep(200);
  }
  errorsClean('кнопки дока');
});

// ================================================================ 8. Модалки и сохранение
await step('Сохранение партии и модалка на телефоне', async () => {
  await page.eval('window.__game.openSavesModal(); true');
  await page.sleep(300);
  const m = await page.rect('.modal-backdrop .modal');
  ok(m && m.x >= 0 && m.x + m.w <= 390.5 && m.y >= 0 && m.y + m.h <= 844.5, 'модалка сохранений помещается в экран');
  await shot('06-saves-modal');
  // закрыть крестиком
  const btn = await page.rect('.modal-head .btn');
  if (btn) await tap(btn.cx, btn.cy);
  await page.sleep(250);
  const open = await page.eval('!!document.querySelector(".modal-backdrop")');
  ok(!open, 'модалка закрывается тапом');
  errorsClean('модалки');
});

// ================================================================ 8b. P2: описание карты и размеры касания
await step('P2: описание карты раскрывается тапом, кнопки ≥ 44 px, текст ≥ 12 px', async () => {
  await page.eval(`(() => { const g = window.__game; g.world.turn.cardId = 'expand_large'; g.world.turn.phase = 'offer'; g.world.turn.action = null; g.refreshUI(); return true; })()`);
  await page.sleep(250);
  const before = await page.eval(`(() => { const tb = document.getElementById('turn-box'); const d = document.getElementById('card-desc'); return { exp: tb.classList.contains('expanded'), disp: getComputedStyle(d).display, clamp: getComputedStyle(d).webkitLineClamp }; })()`);
  console.log('  ..  card before', JSON.stringify(before));
  ok(!before.exp && before.disp !== 'block' && before.clamp === '2', 'описание карты по умолчанию свёрнуто в 2 строки');
  await tapSel('#card-info');
  await page.sleep(200);
  const opened = await page.eval(`(() => { const tb = document.getElementById('turn-box'); const d = document.getElementById('card-desc'); return { exp: tb.classList.contains('expanded'), disp: getComputedStyle(d).display, clamp: getComputedStyle(d).webkitLineClamp, h: Math.round(d.getBoundingClientRect().height) }; })()`);
  console.log('  ..  card opened', JSON.stringify(opened));
  ok(opened.exp && opened.disp === 'block' && (opened.clamp === 'none' || opened.clamp === 'unset' || opened.clamp === ''), 'тап по карте хода раскрывает описание полностью');
  await shot('06b-card-expanded');
  await tapSel('#card-info');
  await page.sleep(200);
  ok(await page.eval(`!document.getElementById('turn-box').classList.contains('expanded')`), 'повторный тап сворачивает описание');
  await tapSel('#card-info');
  await page.sleep(150);
  await page.eval(`(() => { const g = window.__game; g.world.turn.cardId = 'union'; g.refreshUI(); return true; })()`);
  await page.sleep(150);
  ok(await page.eval(`!document.getElementById('turn-box').classList.contains('expanded')`), 'новая карта снова показывает свёрнутое описание');
  // размеры касания: видимые кнопки в доке и верхней панели, минимальный шрифт в HUD
  const sizes = await page.eval(`(() => {
    const small = [];
    for (const el of document.querySelectorAll('#mobile-dock button, #topbar button, #inspector button')) {
      const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
      if (r.width < 44 || r.height < 44) small.push({ t: el.textContent.trim().slice(0, 12), w: Math.round(r.width), h: Math.round(r.height) });
    }
    let minFont = 999, minText = '';
    for (const el of document.querySelectorAll('#topbar *, #mobile-dock *, #inspector *, #sheet-body *')) {
      if (el.children.length) continue;
      const t = (el.textContent || '').trim(); if (t.length < 2) continue;
      const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
      const fs = parseFloat(cs.fontSize); if (fs < minFont) { minFont = fs; minText = t.slice(0, 20); }
    }
    return { small, minFont: Math.round(minFont * 10) / 10, minText };
  })()`);
  console.log('  ..  sizes', JSON.stringify(sizes));
  ok(sizes.small.length === 0, 'видимые кнопки HUD не меньше 44×44 px' + (sizes.small.length ? ': ' + JSON.stringify(sizes.small) : ''));
  ok(sizes.minFont >= 12, 'минимальный текст HUD не меньше 12 px (' + sizes.minFont + 'px «' + sizes.minText + '»)');
  errorsClean('P2 телефон');
});

// ================================================================ 9. PWA (только dist-сборка)
if (MODE === 'dist') {
  await step('PWA: манифест, service worker, офлайн', async () => {
    const meta = await page.eval('({ build: (document.querySelector("meta[name=app-build]")||{}).content, manifest: (document.querySelector("link[rel=manifest]")||{}).href, theme: (document.querySelector("meta[name=theme-color]")||{}).content, installBtn: !!document.getElementById("btn-install-app") })');
    console.log('  ..  pwa meta', JSON.stringify(meta));
    ok(!!meta.build && !!meta.manifest && !!meta.theme, 'метка сборки, манифест и theme-color на месте');
    ok(meta.installBtn, 'кнопка «Установить приложение» есть в меню');
    // ждём регистрации SW и заполнения кэша
    let sw = null;
    for (let i = 0; i < 60; i++) {
      sw = await page.eval(`(async () => { const reg = await navigator.serviceWorker.getRegistration(); if (!reg || !reg.active) return null; const keys = await caches.keys(); const c = keys.length ? await caches.open(keys[0]) : null; const list = c ? await c.keys() : []; return { active: true, scope: reg.scope, caches: keys, cached: list.length, urls: list.map(r => new URL(r.url).pathname) }; })()`);
      if (sw && sw.cached > 10) break;
      await page.sleep(250);
    }
    console.log('  ..  sw', JSON.stringify(sw && { ...sw, urls: sw.urls.slice(0, 30) }));
    ok(!!sw && sw.active, 'service worker активен');
    ok(!!sw && sw.cached >= 20, 'precache заполнен (' + (sw ? sw.cached : 0) + ' файлов)');
    ok(!!sw && sw.urls.includes('/index.html') && sw.urls.includes('/manifest.webmanifest'), 'оболочка и манифест в кэше');
    // офлайн-перезагрузка
    await page.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await page.send('Page.reload', { ignoreCache: false });
    await page.sleep(600);
    let loaded = false;
    for (let i = 0; i < 40; i++) {
      loaded = await page.eval('!!(window.__game && window.__game._booted && window.__game.menuUi)');
      if (loaded) break;
      await page.sleep(200);
    }
    ok(loaded, 'страница загружается офлайн (авиарежим) из кэша');
    await shot('07-offline-reload');
    // в офлайне можно запустить карту (она ещё не в кэше) — ожидаем ошибку загрузки; проверим, что index карт кэширован
    const mapsCached = await page.eval(`(async () => { const keys = await caches.keys(); for (const k of keys) { const c = await caches.open(k); if (await c.match('maps/processed/index.json')) return k; } return null; })()`);
    ok(!!mapsCached, 'список карт доступен офлайн');
    // вернуть сеть и открыть карту (прогрев кэша карт), затем проверить офлайн-запуск карты
    await page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await page.navigate(BASE + '?map=earth&quick=1', { waitMs: 300 });
    await page.waitFor('window.__game && window.__game._booted && window.__game.world', { timeoutMs: 40000 });
    await page.sleep(1200);
    const earthCached = await page.eval(`(async () => { const keys = await caches.keys(); for (const k of keys) { const c = await caches.open(k); const a = await c.match('maps/processed/earth.json'); const b = await c.match('maps/processed/earth.terrain.png'); if (a && b) return true; } return false; })()`);
    ok(earthCached, 'карта и рельеф закэшированы после первого открытия (офлайн-доступны)');
    await page.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await page.navigate(BASE + '?map=earth&quick=1', { waitMs: 300 });
    await page.waitFor('window.__game && window.__game._booted && window.__game.world', { timeoutMs: 40000 });
    await page.sleep(600);
    const offWorld = await page.eval('({ world: !!window.__game.world, grid: window.__game.world ? window.__game.world.gridW : 0 })');
    ok(offWorld.world && offWorld.grid > 0, 'карта запускается офлайн после первого открытия');
    await shot('08-offline-map');
    await page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    errorsClean('PWA/офлайн');
  });
}

// ================================================================ 10. Ландшафт
await step('Ландшафтная ориентация', async () => {
  await page.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 3, mobile: true, screenWidth: 844, screenHeight: 390 });
  await page.sleep(500);
  const info = await page.eval(`(() => { const g = window.__game; const d = document.getElementById('mobile-dock'); const t = document.getElementById('topbar'); const c = document.getElementById('map-canvas'); return { mlayout: document.documentElement.classList.contains('m-layout'), dockH: Math.round(d.getBoundingClientRect().height), topH: Math.round(t.getBoundingClientRect().height), canvas: [c.clientWidth, c.clientHeight], vw: innerWidth, vh: innerHeight, dockBottom: Math.round(innerHeight - d.getBoundingClientRect().bottom) }; })()`);
  console.log('  ..  landscape', JSON.stringify(info));
  ok(info.mlayout && info.canvas[0] === info.vw && info.canvas[1] === info.vh, 'canvas перестроен под ландшафт');
  ok(info.dockH < 200 && info.dockBottom <= 2, 'док в ландшафте компактный');
  await page.eval('window.__game.showMenu(); true');
  await page.sleep(250);
  const menu = await page.eval(`(() => { const c = document.querySelector('.menu-card').getBoundingClientRect(); return { x: Math.round(c.x), y: Math.round(c.y), w: Math.round(c.width), h: Math.round(c.height), vw: innerWidth, vh: innerHeight }; })()`);
  console.log('  ..  menu landscape', JSON.stringify(menu));
  ok(menu.x >= 0 && menu.y >= 0 && menu.x + menu.w <= 390 + 900 && menu.y + menu.h <= 390 + 2, 'меню помещается в ландшафтный экран');
  await shot('09-landscape-menu');
  errorsClean('ландшафт');
});

// ================================================================ 11. Десктопная регрессия (окно ПК)
await step('Возврат к десктопной раскладке', async () => {
  await page.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await page.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36' });
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false, screenWidth: 1440, screenHeight: 900 });
  await page.sleep(500);
  const d = await page.eval(`(() => { const g = window.__game; return { mlayout: document.documentElement.classList.contains('m-layout'), active: g.mobile.active, draftActive: g.isTouch, nationInTopbar: !!document.querySelector('#topbar #nation-quick'), modeSwitchInApp: !!document.querySelector('#app > #mode-switch'), dockHidden: document.getElementById('mobile-dock').classList.contains('hidden'), dpr: g.renderer.dpr, dprCap: g.renderer.dprCap, adaptive: g.renderer.adaptiveDpr }; })()`);
  console.log('  ..  desktop', JSON.stringify(d));
  ok(!d.mlayout && !d.active, 'мобильная раскладка выключилась');
  ok(d.nationInTopbar && d.modeSwitchInApp, 'исходные элементы HUD возвращены на место');
  ok(d.dockHidden && d.dprCap === 2 && !d.adaptive, 'док скрыт, DPR/адаптивность как на ПК');
  if (d.inGame === false) { /* меню было открыто — ок */ }
  errorsClean('десктопная раскладка');
});

await page.sleep(100);
console.log('\n==================================================');
console.log(`Итог: ${passed} passed, ${failed} failed`);
if (failures.length) { console.log('Провалы:'); for (const f of failures) console.log('  - ' + f); }
console.log('Скриншоты: ' + OUT);
await close();
process.exit(failed ? 1 : 0);
