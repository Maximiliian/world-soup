// Worker 3: зонд производительности (только замеры, код игры не меняет).
// Запуск: node tools/worker3_perf.mjs [mobile] [--map=earth] [--turns=30]
// Требуется сервер на 127.0.0.1:8123 (npm run serve) или QA_BASE / QA_DIST=1 (8124).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launchAndOpen } from './cdp_client.mjs';

const MOBILE = process.argv.includes('mobile');
const MAP = (process.argv.find(a => a.startsWith('--map=')) || '--map=earth').split('=')[1];
const TURNS = Number((process.argv.find(a => a.startsWith('--turns=')) || '--turns=30').split('=')[1]);
const MODE = process.env.QA_DIST ? 'dist' : 'dev';
const BASE = process.env.QA_BASE || (MODE === 'dist' ? 'http://127.0.0.1:8124/index.html' : 'http://127.0.0.1:8123/index.html');
const PORT = MOBILE ? 9352 : 9351;
const out = {};
const stageFile = path.join(process.cwd(), 'reports', 'worker3-data', 'stage-' + (MOBILE ? 'mobile' : 'desktop') + '.txt');
try { fs.writeFileSync(stageFile, ''); } catch {}
const stage = (s) => { try { fs.appendFileSync(stageFile, s + '\n'); } catch {} };
const log = (k, v) => { out[k] = v; console.log(k + ': ' + JSON.stringify(v)); stage('log ' + k); };

const GPU = process.argv.includes('--gpu');
const { page, close } = await launchAndOpen({ port: PORT, width: MOBILE ? 390 : 1440, height: MOBILE ? 844 : 900, touch: MOBILE, gpu: GPU });
if (MOBILE) {
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  } catch (e) { console.log('metrics override failed: ' + e.message); }
}
await page.send('Page.addScriptToEvaluateOnNewDocument', {
  source: `
    try { localStorage.setItem('ws.tutorialDone', '1'); } catch (e) {}
    window.__lt = [];
    try {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push({ t: Math.round(e.startTime), d: Math.round(e.duration) }); })
        .observe({ type: 'longtask', buffered: true });
    } catch (e) {}
  `,
});

try {
  stage('start');
  // ---------- 1. Загрузка
  const navStart = Date.now();
  stage('navigating ' + BASE);
  page.send('Page.navigate', { url: BASE }).then(() => stage('navigate ack')).catch(e => stage('navigate err ' + e.message));
  for (let i = 0; i < 200; i++) {
    await page.sleep(150);
    try {
      const st = await Promise.race([page.eval(`(() => ({ rs: document.readyState, boot: !!(window.__game && window.__game._booted), href: location.href.slice(0, 60) }))()`), new Promise(r => setTimeout(() => r('EVAL-TIMEOUT'), 3000))]);
      if (i % 10 === 0) stage('poll ' + JSON.stringify(st));
      if (st && st.boot) break;
    } catch (e) { stage('poll err ' + e.message.slice(0, 80)); }
  }
  await page.sleep(400);
  stage('booted');
  out.bootWaitMs = Date.now() - navStart;
  await page.sleep(400);
  out.nav = await page.eval(`(() => {
    const n = performance.getEntriesByType('navigation')[0] || {};
    const res = performance.getEntriesByType('resource').map(r => ({ n: r.name.split('/').pop(), d: Math.round(r.duration), kb: Math.round((r.transferSize || r.decodedBodySize || 0) / 1024) }));
    res.sort((a, b) => b.d - a.d);
    return { dcl: Math.round(n.domContentLoadedEventEnd || 0), load: Math.round(n.loadEventEnd || 0), resCount: res.length,
      resKb: res.reduce((s, r) => s + r.kb, 0), slowest: res.slice(0, 6) };
  })()`);
  stage('nav done');
  out.bootLongTasks = await page.eval(`(() => { const a = window.__lt.splice(0); return { n: a.length, total: a.reduce((s, x) => s + x.d, 0), items: a.slice(0, 8) }; })()`);
  stage('bootLT done');
  out.bootDclTitle = await page.eval(`(() => ({ title: document.title, vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio, ua: navigator.userAgent.includes('Mobile') ? 'mobile-ua' : 'desktop-ua' }))()`);
  stage('bootTitle done ' + JSON.stringify(out.bootDclTitle));

  // ---------- 2. Старт карты
  await page.eval(`(() => { window.__bootMark = performance.now(); return true; })()`);
  const openMap = async () => {
    // клик по карте в списке меню (по data-id или по подписи)
    const r = await page.eval(`(() => {
      const items = [...document.querySelectorAll('#map-list .vitem')];
      const el = items.find(x => (x.dataset.mapId || x.getAttribute('data-id') || '') === ${JSON.stringify(MAP)})
        || items.find(x => x.textContent.toLowerCase().includes(${JSON.stringify(MAP === 'earth' ? 'земля' : MAP)}));
      if (!el) return null; el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!r) throw new Error('map item not found: ' + MAP);
    stage('map item rect ' + JSON.stringify(r));
    const t = await page.eval(`performance.now()`);
    if (MOBILE) {
      // на телефоне синтетический mouse-клик через CDP с touch-эмуляцией зависает — тапаем DOM-событием
      await page.eval(`(() => { const items = [...document.querySelectorAll('#map-list .vitem')]; const el = items.find(x => x.textContent.toLowerCase().includes(${JSON.stringify(MAP === 'earth' ? 'земля' : MAP)})) || items[0]; el.click(); return true; })()`);
    } else {
      await page.click(r.x, r.y);
    }
    stage('clicked map');
    await page.waitFor(`window.__game.world && document.querySelectorAll('#modal-root .modal-backdrop').length > 0`, { timeoutMs: 15000, label: 'first-nation modal' });
    stage('modal shown');
    const modalAt = await page.eval(`performance.now()`);
    await page.sleep(150);
    await page.eval(`(() => { const b = [...document.querySelectorAll('#modal-root .modal-foot .btn')].find(x => /Начать игру/.test(x.textContent)); if (!b) throw new Error('no start btn'); b.click(); return true; })()`);
    await page.waitFor(`!document.querySelector('#modal-root .modal-backdrop') && window.__game.world && Object.keys(window.__game.world.nations).length >= 1`, { timeoutMs: 15000, label: 'world ready' });
    const readyAt = await page.eval(`performance.now()`);
    return { clickToModalMs: Math.round(modalAt - t), startToWorldMs: Math.round(readyAt - modalAt), worldGrid: await page.eval(`[window.__game.world.gridW, window.__game.world.gridH]`) };
  };
  out.startMap = await openMap();
  await page.sleep(700); // дать отрисоваться подложке/подписям
  out.startLongTasks = await page.eval(`(() => { const a = window.__lt.splice(0); return { n: a.length, total: a.reduce((s, x) => s + x.d, 0), items: a.slice(0, 6) }; })()`);
  out.rendererInfo = await page.eval(`(() => { const g = window.__game, r = g.renderer; return { hasBase: !!r._baseCanvas, hasPolygons: !!r._hasPolygons, dpr: r.dpr, dprCap: r.dprCap, viewW: r.viewW, viewH: r.viewH, fpsLimit: r._fpsLimit, adaptive: !!r.adaptiveDpr, baseCanvas: r._baseCanvas ? [r._baseCanvas.width, r._baseCanvas.height] : null, fills: r._fillPaths ? r._fillPaths.size : 0, borders: r._borderPaths ? r._borderPaths.size : 0, labels: (r._labels || []).length }; })()`);

  // ---------- 3. Инструментирование
  await page.eval(`(() => {
    window.__prof = {};
    const g = window.__game;
    const names = ['render', '_rebuildTerritory', '_recomputeLabels', '_buildBase', '_recomputeBorders', '_drawIconsAndLabels', '_buildNationFill', 'setPointer', 'panBy', 'zoomAt', 'resize', 'invalidateAll', 'markTerritoryDirty', '_rebuildPalette'];
    const wrap = (obj, name) => {
      const orig = obj[name];
      if (typeof orig !== 'function' || orig.__w) return;
      const f = function (...a) {
        const t = performance.now();
        try { return orig.apply(this, a); } finally {
          const d = performance.now() - t;
          const p = window.__prof[name] || (window.__prof[name] = { n: 0, t: 0, max: 0 });
          p.n++; p.t += d; if (d > p.max) p.max = d;
        }
      };
      f.__w = true; obj[name] = f;
    };
    const proto = Object.getPrototypeOf(g.renderer);
    for (const n of names) {
      if (Object.prototype.hasOwnProperty.call(g.renderer, n)) wrap(g.renderer, n);
      else if (proto && typeof proto[n] === 'function') wrap(proto, n);
    }
    // методы мира и игры (рисуем через свои обёртки, чтобы видеть, где уходит время кадра)
    const wNames = ['startStroke', 'continueStroke', 'endStroke', 'paintAt', 'cellOfWorld', 'computeCellCost', 'fortCostMult', 'finishTurn', 'playCard', 'drawOffer', 'randomChunk', 'collapseNation', 'disaster'];
    for (const n of wNames) if (typeof g.world[n] === 'function') wrap(g.world, n);
    const wProto = Object.getPrototypeOf(g.world);
    for (const n of wNames) { if (!Object.prototype.hasOwnProperty.call(g.world, n) && wProto && typeof wProto[n] === 'function') wrap(wProto, n); }
    const gNames = ['updateCursorHint', '_updateBrushAndGhost', '_updateHoverIcons', 'refreshUI', '_updateDPOnly', '_setModeButtons', 'syncCheckboxes', '_updateHint', 'onWorldChanged'];
    const gProto = Object.getPrototypeOf(g);
    for (const n of gNames) {
      if (Object.prototype.hasOwnProperty.call(g, n)) wrap(g, n);
      else if (gProto && typeof gProto[n] === 'function') wrap(gProto, n);
    }
    window.__readProf = (reset = true) => {
      const o = {};
      for (const k of Object.keys(window.__prof)) { const p = window.__prof[k]; o[k] = { n: p.n, total: +p.t.toFixed(1), avg: +(p.t / Math.max(1, p.n)).toFixed(2), max: +p.max.toFixed(1) }; }
      if (reset) window.__prof = {};
      return o;
    };
    // rAF-сэмплер
    window.__fps = { on: false, frames: [] };
    const loop = (ts) => {
      if (!window.__fps.on) return;
      const a = window.__fps.frames;
      if (a.length) a[a.length - 1].gap = ts - a[a.length - 1].t;
      a.push({ t: ts, gap: 0 });
      window.__fps.raf = requestAnimationFrame(loop);
    };
    window.__startFps = () => { window.__fps.frames = []; window.__fps.on = true; requestAnimationFrame(loop); };
    window.__stopFps = () => {
      window.__fps.on = false;
      const f = window.__fps.frames;
      const gaps = f.slice(1).map(x => x.gap).sort((a, b) => a - b);
      const sum = gaps.reduce((s, x) => s + x, 0);
      const q = (p) => gaps.length ? +gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * p))].toFixed(1) : 0;
      return { frames: f.length, dur: f.length ? Math.round(f[f.length - 1].t - f[0].t) : 0,
        avgGap: +(sum / Math.max(1, gaps.length)).toFixed(1), p50: q(0.5), p95: q(0.95), max: gaps.length ? +gaps[gaps.length - 1].toFixed(1) : 0,
        over33: gaps.filter(x => x > 33).length, over50: gaps.filter(x => x > 50).length, over100: gaps.filter(x => x > 100).length };
    };
    window.__ltClear = () => { window.__lt.length = 0; };
    window.__ltRead = () => { const a = window.__lt.splice(0); return { n: a.length, max: a.reduce((m, x) => Math.max(m, x.d), 0), total: a.reduce((s, x) => s + x.d, 0) }; };
    return Object.keys(window.__prof);
  })()`);

  const canvasRect = await page.rect('#map-canvas');
  const cx = canvasRect ? Math.round(canvasRect.cx) : Math.round((MOBILE ? 390 : 1440) / 2);
  const cy = canvasRect ? Math.round(canvasRect.cy) : Math.round((MOBILE ? 844 : 900) / 2);

  const scenario = async (name, fn) => {
    stage('scenario start ' + name);
    await page.eval(`window.__startFps(); true`);
    await page.sleep(120);
    await fn();
    await page.sleep(120);
    const fps = await page.eval(`window.__stopFps()`);
    const lt = await page.eval(`window.__ltRead()`);
    const prof = await page.eval(`window.__readProf(true)`);
    log('scenario_' + name, { fps, lt, prof });
  };

  await scenario('idle', async () => { await page.sleep(1500); });

  // 1) первое рисование (ход «Дорисуй стартовую территорию») — рисуем и смотрим кадры
  await scenario('draw', async () => {
    if (MOBILE) {
      // телефон: тот же путь, что у _beginTouchDraw/_onTouchMove (мир + рендер), без синтетических событий мыши
      await page.eval(`(() => {
        const g = window.__game, w = g.world, r = g.renderer;
        return new Promise((res) => {
          let i = 0; const cx0 = ${cx}, cy0 = ${cy};
          const step = () => {
            if (i === 0) { r.setPointer(cx0 - 100, cy0, true); w.startStroke(r.pointer.wx, r.pointer.wy, g.brushRadius, g._touchMods ? g._touchMods() : {}); }
            else {
              const x = cx0 - 100 + i * 5, y = cy0 + Math.sin(i / 4) * 25;
              r.setPointer(x, y, true);
              w.continueStroke(r.pointer.wx, r.pointer.wy, g.brushRadius, g._touchMods ? g._touchMods() : {});
              g.onWorldChanged({ borders: true, labels: true }); r.requestRender();
            }
            if (++i <= 40) setTimeout(step, 14); else { w.endStroke(); setTimeout(res, 300); }
          };
          step();
        });
      })()`);
    } else {
      await page.mouseMove(cx - 120, cy);
      await page.mouseDown(cx - 120, cy);
      for (let i = 1; i <= 40; i++) { await page.mouseMove(Math.round(cx - 120 + i * 6), cy + Math.round(Math.sin(i / 4) * 25), 1); await page.sleep(12); }
      await page.mouseUp(cx + 120, cy);
      await page.sleep(250);
    }
  });
  // 2) завершить первый ход → фаза offer (панорама/зум без рисования)
  await page.eval(`(() => { const g = window.__game; g.onPlayCard(); return g.world.turn.phase; })()`);
  await page.sleep(400);
  out.afterFirstDraw = { phase: await page.eval(`window.__game.world.turn.phase`) };

  await scenario('pan', async () => {
    const pts = [];
    for (let i = 0; i <= 36; i++) pts.push([Math.round(cx - 180 + (i * 360) / 36), cy]);
    if (MOBILE) {
      // касание: свайп одним пальцем (в фазе offer это панорама)
      await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts[0][0], y: pts[0][1], id: 1, radiusX: 6, radiusY: 6, force: 1 }] });
      for (let i = 1; i < pts.length; i++) {
        await page.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pts[i][0], y: pts[i][1], id: 1, radiusX: 6, radiusY: 6, force: 1 }] });
        await page.sleep(16);
      }
      await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.drag(pts, { stepDelay: 16, button: 'right' });
    }
  });

  await scenario('zoom', async () => {
    for (let i = 0; i < 24; i++) { await page.wheel(cx, cy, i % 2 === 0 ? -240 : 240); await page.sleep(30); }
  });

  // 3) рисование во второй фазе (после розыгрыша карты) — если карта не рисуется, ход пропускаем
  await scenario('draw2', async () => {
    const has = await page.eval(`(() => { const g = window.__game; g.onPlayCard(); return !!g.world.turn.action; })()`);
    await page.sleep(150);
    if (MOBILE || !has) {
      if (has) await page.eval(`(() => {
        const g = window.__game, w = g.world, r = g.renderer;
        return new Promise((res) => {
          let i = 0; const cx0 = ${cx}, cy0 = ${cy};
          const step = () => {
            if (i === 0) { r.setPointer(cx0 - 80, cy0 - 30, true); w.startStroke(r.pointer.wx, r.pointer.wy, g.brushRadius, g._touchMods ? g._touchMods() : {}); }
            else {
              const x = cx0 - 80 + i * 4, y = cy0 - 30 + Math.sin(i / 5) * 22;
              r.setPointer(x, y, true);
              w.continueStroke(r.pointer.wx, r.pointer.wy, g.brushRadius, g._touchMods ? g._touchMods() : {});
              g.onWorldChanged({ borders: true, labels: true }); r.requestRender();
            }
            if (++i <= 40) setTimeout(step, 14); else { w.endStroke(); setTimeout(res, 300); }
          };
          step();
        });
      })()`);
      return;
    }
    await page.mouseMove(cx - 100, cy - 40);
    await page.mouseDown(cx - 100, cy - 40);
    for (let i = 1; i <= 40; i++) { await page.mouseMove(Math.round(cx - 100 + i * 5), cy - 40 + Math.round(Math.sin(i / 5) * 22), 1); await page.sleep(12); }
    await page.mouseUp(cx + 100, cy - 40);
    await page.sleep(250);
  });

  // ---------- 4. Микробенчмарки в странице
  out.micro = await page.eval(`(() => {
    const g = window.__game, r = g.renderer, w = g.world;
    const res = {};
    // (a) полная пересборка территорий всех наций (сброс кэша фигур) + подписи + кадр
    r._fillCache.clear(); r._terrDirty = true; r._bordersDirty = true; r._labelsDirty = true; r._labelDebounce = false;
    let t = performance.now(); r.render(performance.now()); res.fullRebuildFrameMs = +(performance.now() - t).toFixed(1);
    res.fullRebuildProf = window.__readProf(true);
    // (b) повторный кадр без изменений (кэш фигур)
    t = performance.now(); r.render(performance.now()); res.cachedFrameMs = +(performance.now() - t).toFixed(1);
    res.cachedProf = window.__readProf(true);
    // (c) только пересчёт подписей
    r._labelsDirty = true; r._labelDebounce = false; r._bordersDirty = false; r._terrDirty = false;
    t = performance.now(); r.render(performance.now()); res.labelsOnlyMs = +(performance.now() - t).toFixed(1);
    res.labelsProf = window.__readProf(true);
    // (d) только территории (территория помечена грязной, фигуры в кэше)
    r._terrDirty = true;
    t = performance.now(); r.render(performance.now()); res.territoryFromCacheMs = +(performance.now() - t).toFixed(1);
    res.territoryProf = window.__readProf(true);
    // (e) снимок состояния (отмена карты)
    if (w._captureSnapshot) { t = performance.now(); for (let i = 0; i < 5; i++) w._captureSnapshot(); res.snapshot5xMs = +((performance.now() - t) / 5).toFixed(2); }
    // (f) серия штрихов кистью (как при рисовании)
    const st = w.startStroke(w.width * 0.5, w.height * 0.5, 18, {});
    t = performance.now();
    const N = 120;
    for (let i = 1; i <= N; i++) w.continueStroke(w.width * 0.5 + i * 2.5, w.height * 0.5 + Math.sin(i / 5) * 10, 18, {});
    res.stroke120Ms = +(performance.now() - t).toFixed(1); res.stroke120Avg = +((performance.now() - t) / N).toFixed(2);
    w.endStroke();
    r.invalidateAll(); r._labelDebounce = false; r.render(performance.now()); window.__readProf(true);
    res.cells = w.gridW * w.gridH;
    return res;
  })()`);

  // ---------- 5. Стресс-тест ходов + память
  out.turns = await page.eval(`(() => {
    const g = window.__game, w = g.world, r = g.renderer;
    const mem = () => (performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null);
    const res = { heapBefore: mem(), turns: [], maxTurnMs: 0, slow: [] };
    const N = ${TURNS};
    for (let i = 0; i < N; i++) {
      const t = performance.now();
      let guard = 0;
      // разыграть карту (если есть), затем завершить ход
      if (w.turn.phase === 'offer') { try { w.playCard(); } catch (e) {} }
      if (w.turn.phase === 'active') {
        // для карт рисования — просто завершаем
        if (!w.finishTurn()) { w.cancelAction(); w.finishTurn(); }
      } else if (w.turn.phase === 'done') {
        w.finishTurn();
      } else {
        w.cancelAction();
      }
      if (w.turn.phase !== 'offer') { try { w.cancelAction(); } catch (e) {} }
      // если всё ещё не offer — принудительно
      if (w.turn.phase !== 'offer') { w.drawOffer(); }
      const logic = +(performance.now() - t).toFixed(1);
      const t2 = performance.now();
      r.invalidateAll({ borders: true, labels: true }); r._labelDebounce = false; r.render(performance.now());
      const draw = +(performance.now() - t2).toFixed(1);
      const t3 = performance.now();
      try { g.refreshUI(); } catch (e) {}
      const ui = +(performance.now() - t3).toFixed(1);
      const total = +(performance.now() - t).toFixed(1);
      res.turns.push({ i, logic, draw, ui, total, phase: w.turn.phase, nations: Object.keys(w.nations).length, dead: w.deadNations.length });
      if (total > res.maxTurnMs) res.maxTurnMs = total;
    }
    res.heapAfter = mem();
    res.refreshProf = window.__readProf(true);
    res.final = { nations: Object.keys(w.nations).length, dead: w.deadNations.length, forts: w.forts.length, markers: w.markers.length, origins: Object.keys(w.origins).length, faiths: Object.keys(w.faiths).length, turn: w.turnNumber, fillCache: r._fillCache ? r._fillCache.size : 0 };
    return res;
  })()`);
  out.turns.short = await page.eval(`(() => null)()`);
  const tt = out.turns.turns;
  const avg = (k) => +(tt.reduce((s, x) => s + x[k], 0) / Math.max(1, tt.length)).toFixed(1);
  out.turnsSummary = {
    count: tt.length, avgLogic: avg('logic'), avgDraw: avg('draw'), avgUi: avg('ui'), avgTotal: avg('total'), maxTurnMs: out.turns.maxTurnMs,
    slowest: tt.slice().sort((a, b) => b.total - a.total).slice(0, 5),
    heapBefore: out.turns.heapBefore, heapAfter: out.turns.heapAfter,
    final: out.turns.final, phases: tt.slice(0, 8).map(x => x.phase),
  };
  delete out.turns.turns; delete out.turns.refreshProf;

  // ---------- 6. Память и консоль
  out.consoleErrors = page.errors.map(e => '[' + e.kind + '] ' + e.text).slice(0, 15);
  out.consoleWarnings = page.console.filter(c => c.type === 'warning' || c.type === 'warning-dup').length;
  const cdpMetrics = await page.send('Performance.getMetrics').catch(() => null);
  if (cdpMetrics && cdpMetrics.metrics) {
    const m = Object.fromEntries(cdpMetrics.metrics.map(x => [x.name, x.value]));
    out.cdpMetrics = { JSHeapUsedMB: +(m.JSHeapUsedSize / 1048576).toFixed(1), JSHeapTotalMB: +(m.JSHeapTotalSize / 1048576).toFixed(1), Nodes: m.Nodes, Listeners: m.JSEventListeners, LayoutCount: m.LayoutCount, RecalcStyleCount: m.RecalcStyleCount, LayoutDurationMs: +(m.LayoutDuration * 1000).toFixed(1), RecalcStyleDurationMs: +(m.RecalcStyleDuration * 1000).toFixed(1), ScriptDurationMs: +(m.ScriptDuration * 1000).toFixed(1), TaskDurationMs: +(m.TaskDuration * 1000).toFixed(1) };
  }

  const dir = path.join(process.cwd(), 'reports', 'worker3-data');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, (MOBILE ? 'mobile' : 'desktop') + (GPU ? '-gpu' : '') + '-' + MAP + '.json');
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log('saved: ' + file);
} catch (e) {
  console.log('PROBE ERROR: ' + (e && e.stack || e));
  try { console.log('console errors: ' + page.formatErrors()); } catch {}
  process.exitCode = 1;
} finally {
  await close();
}
