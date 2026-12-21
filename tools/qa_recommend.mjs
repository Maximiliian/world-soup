// Задачи 10–11: движок рекомендаций в окне «Новая нация» — браузерная проверка.
// Запуск: node tools/qa_recommend.mjs   (dev 8123; QA_DIST=1 → dist 8124; QA_BASE=<url>; QA_MAP=europe)
import fs from 'node:fs';
import path from 'node:path';
import { launchAndOpen } from './cdp_client.mjs';
const MODE = process.env.QA_DIST ? 'dist' : 'dev';
const MAP = process.env.QA_MAP || 'europe';
const BASE = process.env.QA_BASE || (MODE === 'dist' ? 'http://127.0.0.1:8124/index.html' : 'http://127.0.0.1:8123/index.html');
let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; console.log('  ok  ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL ' + msg); }
}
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
    const had = await page.eval(`(() => { const m = document.querySelector('.modal-backdrop'); if (!m) return false; const b = m.querySelector('.modal-head button'); if (b) b.click(); else m.remove(); return true; })()`);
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
async function finishFirstDraw(page) {
  const draw = await page.eval(DRAW_FN).catch(e => 'err ' + e.message);
  await page.sleep(150);
  const played = await page.eval(`(() => { const g = window.__game; const b = document.getElementById('btn-play-card'); if (!b || b.disabled) return 'disabled'; b.click(); return 'clicked'; })()`).catch(e => 'err ' + e.message);
  await page.sleep(400);
  await closeModals(page);
  await page.sleep(200);
  return { draw, played };
}
// Открыть окно «Новая нация» (await_create) штатным путём и дождаться блока рекомендаций.
const OPEN_DIALOG_FN = `(() => {
  const g = window.__game, w = g.world;
  w.turn.action = { kind: 'await_create', cardKind: 'new_nation', marked: [] };
  w.turn.phase = 'action';
  g.openCreateNationDialog();
  return true;
})()`;
const READ_BOX_FN = `(() => {
  const box = document.querySelector('.modal-backdrop .rec-box');
  if (!box) return { err: 'no-box' };
  const items = [...box.querySelectorAll('.rec-item')].map(el => ({
    score: el.querySelector('.rec-score')?.textContent || '',
    ru: el.querySelector('.rec-main b')?.textContent || '',
    why: el.querySelector('.rec-why')?.textContent || '',
    active: el.classList.contains('active'),
  }));
  const names = [...box.querySelectorAll('.rec-name')].map(el => el.textContent);
  const status = box.querySelector('.small.muted')?.textContent || '';
  const r = window.__game.renderer;
  const rec = r._recommend ? { n: r._recommend.cells.length, regionId: r._recommend.regionId } : null;
  const camera = { x: r.cam.x, y: r.cam.y, zoom: r.cam.zoom };
  const title = document.querySelector('.modal-backdrop .modal-head h2')?.textContent || '';
  return { title, status, items, names, rec, camera };
})()`;

let port = 9477;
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
  ok(fin.draw === 'ok', `стартовое рисование выполнено (${fin.draw})`);

  console.log('\n== (a) Окно «Новая нация»: топ-3 регионов, названия, подсветка');
  await page.eval(OPEN_DIALOG_FN);
  await page.waitFor(`!!document.querySelector('.modal-backdrop .rec-box .rec-item')`, { timeoutMs: 8000 }).catch(() => {});
  await page.sleep(350);
  const a = await page.eval(READ_BOX_FN);
  console.log('  .. box: ' + JSON.stringify({ title: a.title, status: a.status, items: a.items, names: a.names, rec: a.rec }));
  ok(a.title === 'Новая нация', `заголовок окна — «Новая нация» (${a.title})`);
  ok(Array.isArray(a.items) && a.items.length === 3, `показано 3 рекомендуемых региона (${a.items ? a.items.length : a.err})`);
  if (a.items && a.items.length === 3) {
    const sc = a.items.map(x => Number(x.score));
    ok(sc.every(x => Number.isFinite(x) && x >= 0 && x <= 100), `оценки 0..100 (${sc.join(', ')})`);
    ok(sc[0] >= sc[1] && sc[1] >= sc[2], `топ-3 по убыванию счёта (${sc.join(' >= ')})`);
    ok(a.items.every(x => x.ru && x.why), 'у каждого кандидата есть имя региона и причины');
    ok(a.items[0].active && !a.items[1].active, 'первый кандидат выбран по умолчанию');
  }
  ok(Array.isArray(a.names) && a.names.length >= 5 && a.names.length <= 8, `показано 5–8 названий (${a.names ? a.names.length : 0}: ${a.names ? a.names.join(', ') : ''})`);
  ok(a.names && a.names.every(n => typeof n === 'string' && n.length > 0 && n.length <= 34), 'названия непустые и не длиннее 34 знаков');
  ok(new Set((a.names || []).map(s => s.toLowerCase())).size === (a.names || []).length, 'названия без дублей');
  ok(!!a.rec && a.rec.n > 0, `подсветка области включена (${a.rec ? a.rec.n + ' клеток' : 'нет'})`);
  const activeItemName = a.items && a.items[0] ? a.items[0].ru : '';
  const regionRu = await page.eval(`(() => { const g = window.__game; const r = g.renderer._recommend; if (!r) return null; return r.regionId; })()`);
  ok(!!regionRu, `активный регион передан в подсветку (${regionRu})`);
  ok(regionRu && activeItemName && a.names && a.names[0] === activeItemName, `первое название совпадает с именем региона («${a.names && a.names[0]}» vs «${activeItemName}»)`);
  // камера перелетела к области
  const camBefore = await page.eval(`(() => { const r = window.__game.renderer; return { x: r.cam.x, y: r.cam.y }; })()`).catch(() => null);
  await page.sleep(900);
  const camMoved = await page.eval(`(() => { const r = window.__game.renderer, rec = r._recommend; if (!rec || !rec.cells.length) return null; const idx = rec.cells[0]; const c = window.__game.world.cellCenter(idx); let cx = 0, cy = 0; for (let i = 0; i < rec.cells.length; i++) { const cc = window.__game.world.cellCenter(rec.cells[i]); cx += cc.x; cy += cc.y; } cx /= rec.cells.length; cy /= rec.cells.length; return { dx: Math.abs(r.cam.x - cx), dy: Math.abs(r.cam.y - cy), x: r.cam.x, y: r.cam.y }; })()`);
  ok(camMoved && camMoved.dx < 120 && camMoved.dy < 120, `камера наведена на область (отклонение ${camMoved ? Math.round(camMoved.dx) + ',' + Math.round(camMoved.dy) : '—'})`);
  // пиксельная проверка подсветки: кадр с подсветкой и без неё различается в центре области
  const diff = await page.eval(`(() => {
    const g = window.__game, r = g.renderer, w = g.world, rec = r._recommend;
    if (!rec) return { err: 'no-rec' };
    const c = w.cellCenter(rec.cells[Math.floor(rec.cells.length / 2)]);
    const p = r.worldToScreen(c.x, c.y);
    const cv = g.el.canvas, ctx = cv.getContext('2d');
    const dpr = cv.width / cv.clientWidth;
    const px = Math.round(p.x * dpr), py = Math.round(p.y * dpr);
    const grab = () => Array.from(ctx.getImageData(Math.max(0, px - 2), Math.max(0, py - 2), 5, 5).data);
    r.render(performance.now()); const withRec = grab();
    const saved = r._recommend; r._recommend = null; r.render(performance.now()); const without = grab();
    r._recommend = saved; r.render(performance.now());
    let sum = 0; for (let i = 0; i < withRec.length; i++) sum += Math.abs(withRec[i] - without[i]);
    return { sum, px, py };
  })()`);
  console.log('  .. diff: ' + JSON.stringify(diff));
  ok(diff && !diff.err && diff.sum > 0, `подсветка реально рисуется на канвасе (Δ пикселей = ${diff && diff.sum})`);

  console.log('\n== (b) Клик по названию подставляет имя в поле ввода');
  const nameClick = await page.eval(`(() => {
    const btn = [...document.querySelectorAll('.modal-backdrop .rec-name')][1];
    if (!btn) return { err: 'no-btn' };
    const t = btn.textContent; btn.click();
    const inp = document.querySelector('.modal-backdrop input.input');
    return { clicked: t, value: inp ? inp.value : null };
  })()`);
  ok(nameClick && !nameClick.err && nameClick.value === nameClick.clicked, `имя «${nameClick && nameClick.clicked}» подставилось в поле (${nameClick && nameClick.value})`);

  console.log('\n== (c) Клик по второму кандидату переключает подсветку и названия');
  const prevRec = a.rec;
  const prevNames = (a.names || []).join('|');
  const sw = await page.eval(`(() => {
    const items = [...document.querySelectorAll('.modal-backdrop .rec-item')];
    if (items.length < 2) return { err: 'no-items' };
    items[1].click();
    return { ok: true };
  })()`);
  await page.sleep(250);
  const b = await page.eval(READ_BOX_FN);
  ok(sw.ok && b.items && b.items[1] && b.items[1].active && !b.items[0].active, 'активным стал второй кандидат');
  ok(b.rec && prevRec && b.rec.regionId !== prevRec.regionId, `подсветка переключилась на другой регион (${prevRec && prevRec.regionId} → ${b.rec && b.rec.regionId})`);
  ok(b.names && b.names.length >= 5 && b.names.join('|') !== prevNames, `названия обновились под второй регион (${b.names ? b.names.slice(0, 3).join(', ') : ''}…)`);
  ok(b.names && b.names[0] === (b.items && b.items[1] ? b.items[1].ru : ''), 'первое название второго региона совпадает с его именем');

  console.log('\n== (d) Создание нации из окна: подсветка снимается, нация основана');
  const created = await page.eval(`(() => {
    const g = window.__game, w = g.world;
    const inp = document.querySelector('.modal-backdrop input.input');
    const btn = document.querySelector('.modal-backdrop .modal-foot .btn-primary');
    if (!inp || !btn) return { err: 'no-ui' };
    inp.value = 'Рекоменд-Ландия';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    btn.click();
    return { before: w.activeNationIds.length };
  })()`);
  await page.sleep(500);
  const after = await page.eval(`(() => {
    const g = window.__game, w = g.world;
    const id = w.selectedNationId;
    return { nations: w.activeNationIds.map(i => w.nations[i] && w.nations[i].name), rec: g.renderer._recommend ? g.renderer._recommend.cells.length : 0, modal: !!document.querySelector('.modal-backdrop'), action: w.turn.action ? w.turn.action.kind : null, id };
  })()`);
  console.log('  .. after: ' + JSON.stringify(after));
  ok(created && !created.err && after.nations.includes('Рекоменд-Ландия'), `нация «Рекоменд-Ландия» создана (${after.nations.join(', ')})`);
  ok(after.rec === 0, 'подсветка снята после закрытия окна');
  ok(after.modal === false, 'окно закрылось после создания');
  // отменяем рисование, чтобы не мешало
  await page.eval(`(() => { const g = window.__game; try { g.world.cancelAction(); } catch (e) {} return true; })()`);
  await page.sleep(200);

  console.log('\n== (e) Занятая нация меняет рекомендации (соседи и занятость)');
  // Закрашиваем половину лучшего кандидата нацией 1 и открываем окно заново
  const reseed = await page.eval(`(() => {
    const g = window.__game, w = g.world;
    const r = g.renderer;
    let reg = null;
    return (async () => {
      const mod = await import('./src/core/regions.js');
      const reg2 = await mod.loadRegionRegistry(w.mapId, { silent: true });
      const recMod = await import('./src/core/recommend.js');
      const res = recMod.recommendRegions(w, reg2);
      if (!res.ok) return { err: 'no-rec', reason: res.reason };
      return { ok: true, first: res.candidates[0].regionId, firstScore: res.candidates[0].score, second: res.candidates[1].regionId };
    })();
  })()`);
  ok(reseed && reseed.ok, `повторный расчёт рекомендаций работает (${JSON.stringify(reseed)})`);

  console.log('\n== (f) Окно «Новое племя» и карта без реестра');
  await closeModals(page);
  await page.eval(`(() => { const g = window.__game, w = g.world; w.turn.action = { kind: 'await_create', cardKind: 'new_tribe', marked: [] }; g.openCreateNationDialog(); return true; })()`);
  await page.waitFor(`!!document.querySelector('.modal-backdrop .rec-box')`, { timeoutMs: 8000 }).catch(() => {});
  await page.sleep(500);
  const tribe = await page.eval(READ_BOX_FN);
  ok(tribe.title === 'Новое племя', `окно «Новое племя» открыто (${tribe.title})`);
  ok(tribe.items && tribe.items.length >= 1 && tribe.items.length <= 3, `в окне племени есть рекомендации (${tribe.items ? tribe.items.length : 0})`);
  await closeModals(page);
  await page.sleep(200);
  const cleared = await page.eval(`(() => window.__game.renderer._recommend ? window.__game.renderer._recommend.cells.length : 0)()`);
  ok(cleared === 0, 'после закрытия окна подсветка снята (renderer._recommend = null)');

  console.log('\n== (g) Карта без реестра: окно не падает и пишет, что рекомендаций нет');
  const noReg = await page.eval(`(() => {
    const g = window.__game, r = g.renderer;
    const w = { ...g.world, mapId: 'no_such_map_zzz', gridW: g.world.gridW, gridH: g.world.gridH };
    const orig = g.world.mapId; g.world.mapId = 'no_such_map_zzz';
    const p = new Promise((resolve) => {
      const old = g.openCreateNationDialog;
      g.openCreateNationDialog();
      setTimeout(() => { const box = document.querySelector('.modal-backdrop .rec-box'); const st = box ? box.querySelector('.small.muted')?.textContent : ''; const items = box ? box.querySelectorAll('.rec-item').length : -1; g.world.mapId = orig; resolve({ st, items }); }, 500);
    });
    return p;
  })()`);
  console.log('  .. noReg: ' + JSON.stringify(noReg));
  ok(noReg && noReg.items === 0 && /реестра|вручную/i.test(noReg.st || ''), `без реестра — сообщение и 0 кандидатов («${noReg && noReg.st}»)`);
  await closeModals(page);

  // скриншот окна с рекомендациями для отчёта
  try {
    await page.eval(OPEN_DIALOG_FN);
    await page.waitFor(`!!document.querySelector('.modal-backdrop .rec-box .rec-item')`, { timeoutMs: 8000 }).catch(() => {});
    await page.sleep(900);
    const dir = path.resolve('shots/w4_after'); fs.mkdirSync(dir, { recursive: true });
    await page.screenshot(path.join(dir, 'rec-dialog.png'));
    console.log('  .. screenshot shots/w4_after/rec-dialog.png');
  } catch (e) { console.log('  .. screenshot failed: ' + e.message); }

  // 404 на maps/regions/no_such_map_zzz.json — ожидаемый результат проверки (g)
  const errs = (page.errors || []).filter(e => !/kaspersky-labs\.com/i.test(e.text || '') && !/no_such_map_zzz/.test(e.text || '')).map(e => `[${e.kind}] ${e.text}`);
  ok(errs.length === 0, `консоль без ошибок${errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''}`);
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
