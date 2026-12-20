// QA P0: первый шаг с рисованием, «Отмена» со снапшотом, «Другая карта», автосохранение и «Продолжить».
// Запуск: node tools/qa_p0.mjs (нужен сервер на 127.0.0.1:8123)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launchAndOpen } from './cdp_client.mjs';

const BASE = process.env.QA_BASE || 'http://127.0.0.1:8123/index.html';
const OUT = process.env.QA_OUT || path.join(os.tmpdir(), 'opencode', 'shots-p0');
fs.mkdirSync(OUT, { recursive: true });

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) { if (cond) { passed++; console.log('  ok  ' + msg); } else { failed++; failures.push(msg); console.log('  FAIL ' + msg); } }
function eq(a, b, msg) { ok(a === b, msg + (a === b ? '' : ` (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`)); }
async function shot(page, name) { const f = path.join(OUT, name + '.png'); await page.screenshot(f); return f; }

const { page, close } = await launchAndOpen({ port: 9350, width: 1440, height: 900 });
try {
  console.log('== 1. Первый шаг: диалог → рисование → Готово → колода');
  await page.navigate(BASE, { waitMs: 250 });
  await page.waitFor('window.__game && window.__game._booted', { label: 'boot' });
  await page.sleep(500);
  // очистка IndexedDB от прошлых запусков
  await page.eval(`new Promise(res => { try { const r = indexedDB.deleteDatabase('world-soup-web'); r.onsuccess = r.onerror = r.onblocked = () => res(true); } catch { res(false); } })`);
  await page.navigate(BASE, { waitMs: 250 });
  await page.waitFor('window.__game && window.__game._booted', { label: 'boot2' });
  await page.sleep(500);
  ok(await page.eval(`document.querySelector('#continue-box').classList.contains('hidden')`), 'без автосохранения «Продолжить» скрыта');
  await page.clickSel('#map-list .vitem');
  await page.waitFor('window.__game.world && !document.querySelector(".modal-backdrop") === false', { label: 'first dialog' });
  await page.sleep(200);
  ok(await page.eval(`!!document.querySelector('.modal-backdrop')`), 'открылось окно первой нации');
  const btns = await page.eval(`[...document.querySelectorAll('.modal-foot .btn')].map(b => b.textContent.trim())`);
  ok(btns.includes('Начать игру'), 'кнопка «Начать игру»: ' + JSON.stringify(btns));
  const randTexts = await page.eval(`[...document.querySelectorAll('.modal .form-row .btn')].map(b => b.textContent.trim())`);
  ok(randTexts.join('|').includes('Случайное имя') && randTexts.join('|').includes('Случайный цвет'), 'кнопки имени/цвета переведены: ' + randTexts.join(', '));
  await shot(page, '01-first-nation-dialog');
  await page.eval(`document.querySelector('.modal-foot .btn-primary').click(); true`);
  await page.sleep(500);
  const st = await page.eval(`(() => { const g = window.__game, w = g.world; const b = id => { const el = document.getElementById(id); return { hidden: el.classList.contains('hidden'), disabled: el.disabled, text: el.textContent.trim() }; }; return {
    phase: w.turn.phase, card: w.turn.cardId, first: w.isFirstDraw(), nations: Object.keys(w.nations).length,
    budgetMax: w.turn.budgetMax, budget: w.turn.budget, area: w.selectedNation().area,
    play: b('btn-play-card'), refresh: b('btn-refresh'), end: b('btn-end-turn'), cancel: b('btn-cancel'),
    cardName: document.getElementById('card-name').textContent, kicker: document.querySelector('.card-kicker').textContent,
    modal: !!document.querySelector('.modal-backdrop'), fly: g.renderer.cam.zoom,
  }; })()`);
  console.log('  .. state', JSON.stringify(st));
  ok(st.first && st.phase === 'active', 'после «Начать игру» — шаг рисования (active), не offer');
  eq(st.card, null, 'карта ещё не предложена');
  eq(st.nations, 1, 'первая нация создана');
  ok(Math.abs(st.budgetMax - 3600) < 1e-6, 'запас первого рисования = 3600 (Medium Expand): ' + st.budgetMax);
  ok(st.area === 0, 'территория пока пустая');
  ok(st.play.text === 'Готово' && st.play.disabled && !st.play.hidden, 'кнопка «Готово» видна и неактивна до рисования');
  ok(st.refresh.hidden, '«Другая карта» скрыта до колоды');
  ok(st.end.hidden, '«Завершить ход» скрыт на первом рисовании');
  ok(st.cancel.hidden, '«Отмена» скрыта на первом рисовании');
  ok(st.cardName.includes('Нарисуйте свою страну'), 'на карте хода: ' + st.cardName);
  ok(st.kicker.includes('Основание страны'), 'подпись хода: ' + st.kicker);
  ok(!st.modal, 'окно закрыто');
  await page.sleep(500);
  const zoomAfterFly = await page.eval(`window.__game.renderer.cam.zoom`);
  ok(zoomAfterFly > 1.2, 'камера приближена к первой стране (zoom ' + zoomAfterFly.toFixed(2) + ')');
  await shot(page, '02-first-draw-empty');

  // рисуем штрих в центре карты через мировые координаты
  const drew = await page.eval(`(() => {
    const g = window.__game, w = g.world, r = g.renderer;
    const n = w.selectedNation();
    // ищем клетку суши около центра экрана
    const cx = innerWidth / 2, cy = innerHeight / 2;
    let idx = -1;
    for (let dy = 0; dy < 260 && idx < 0; dy += 12) for (let dx = 0; dx < 360 && idx < 0; dx += 12) {
      for (const [sx, sy] of [[cx + dx, cy + dy], [cx - dx, cy - dy], [cx + dx, cy - dy], [cx - dx, cy + dy]]) {
        r.setPointer(sx, sy, true);
        const i = w.cellOfWorld(r.pointer.wx, r.pointer.wy);
        if (i >= 0 && w.biomes[i] && w.owner[i] === 0) { idx = i; break; }
      }
    }
    if (idx < 0) return { ok: false };
    const c = w.cellCenter(idx);
    w.startStroke(c.x, c.y, 30, {});
    w.continueStroke(c.x + 40, c.y + 20, 30, {});
    w.endStroke();
    g.onWorldChanged({ borders: true, labels: true });
    g.refreshUI();
    return { ok: true, area: n.area, budget: w.turn.budget };
  })()`);
  ok(drew.ok && drew.area > 0 && drew.budget < 3600, 'территория нарисована: клеток ' + drew.area + ', запас ' + drew.budget);
  const st2 = await page.eval(`(() => { const g = window.__game, w = g.world; const p = document.getElementById('btn-play-card'); return { playDisabled: p.disabled, playText: p.textContent.trim(), refreshHidden: document.getElementById('btn-refresh').classList.contains('hidden') }; })()`);
  ok(!st2.playDisabled && st2.playText === 'Готово', '«Готово» активировалась после рисования');
  ok(st2.refreshHidden, '«Другая карта» по-прежнему скрыта до «Готово»');
  await shot(page, '03-first-draw-drawn');

  await page.clickSel('#btn-play-card');
  await page.sleep(300);
  await page.eval(`(() => { const b = [...document.querySelectorAll('.modal-foot .btn')].find(x => x.textContent.trim() === 'Пропустить'); if (b) b.click(); return !!b; })()`);
  await page.sleep(200);
  const st3 = await page.eval(`(() => { const g = window.__game, w = g.world; const b = id => { const el = document.getElementById(id); return { hidden: el.classList.contains('hidden'), disabled: el.disabled, text: el.textContent.trim() }; }; return { phase: w.turn.phase, card: w.turn.cardId, def: w.cardDef() && w.cardDef().id, turn: w.turnNumber, play: b('btn-play-card'), refresh: b('btn-refresh'), cancel: b('btn-cancel'), first: w.isFirstDraw() }; })()`);
  console.log('  .. offer', JSON.stringify(st3));
  eq(st3.phase, 'offer', 'после «Готово» — фаза offer');
  ok(!!st3.card && !!st3.def, 'колода выдала карту: ' + st3.card);
  eq(st3.turn, 1, 'первая карта всё ещё ход 1');
  ok(!st3.first, 'шаг первого рисования завершён');
  ok(st3.play.text === 'Разыграть карту' && !st3.play.disabled, 'кнопка снова «Разыграть карту»');
  ok(!st3.refresh.hidden && st3.refresh.text === 'Другая карта', '«Другая карта» видна в offer');
  ok(st3.cancel.hidden, '«Отмена» скрыта до розыгрыша');
  await shot(page, '04-offer');

  console.log('== 2. «Другая карта» только до розыгрыша');
  const refreshed = await page.eval(`(() => { const g = window.__game, w = g.world; const c0 = w.turn.cardId; let c1 = c0; for (let i = 0; i < 8 && c1 === c0; i++) { document.getElementById('btn-refresh').click(); c1 = w.turn.cardId; } return { c0, c1, phase: w.turn.phase }; })()`);
  ok(refreshed.c1 !== refreshed.c0 && refreshed.phase === 'offer', `«Другая карта» меняет карту в offer (${refreshed.c0} → ${refreshed.c1})`);

  console.log('== 3. Розыгрыш expand → «Отмена» возвращает состояние, площади, запас и ту же карту');
  const undo = await page.eval(`(() => {
    const g = window.__game, w = g.world;
    // принудительно ставим expand_small для предсказуемости
    w.turn.phase = 'offer'; w.turn.cardId = 'expand_small'; w.turn.budget = 0; w.turn.budgetMax = 0; w.turn.action = null; w._prePlay = null;
    g.refreshUI();
    const card = w.turn.cardId;
    const n = w.selectedNation();
    const area0 = n.area;
    document.getElementById('btn-play-card').click();
    const afterPlay = { phase: w.turn.phase, budget: w.turn.budget, budgetMax: w.turn.budgetMax };
    const ui = { cancelHidden: document.getElementById('btn-cancel').classList.contains('hidden'), cancelText: document.getElementById('btn-cancel').textContent.trim(), refreshHidden: document.getElementById('btn-refresh').classList.contains('hidden') };
    // ищем свободную землю рядом с территорией
    let idx = -1;
    for (let i = 0; i < w.owner.length && idx < 0; i++) {
      if (w.owner[i] !== 0 || !w.biomes[i]) continue;
      const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW;
      let adj = false;
      for (const d of [-1, 1, -w.gridW, w.gridW]) { const j = i + d; if (j >= 0 && j < w.owner.length && w.owner[j] === n.id) { adj = true; break; } }
      if (adj) idx = i;
    }
    const c = w.cellCenter(idx);
    w.startStroke(c.x, c.y, 8, {});
    w.endStroke();
    g.onWorldChanged({ borders: true, labels: true });
    g.refreshUI();
    const painted = { area: n.area, budget: w.turn.budget, owner: w.owner[idx] };
    const rBefore = w.refresh();
    const refreshBlocked = rBefore === null && w.turn.phase === 'active' && w.turn.cardId === card;
    g.cancelCurrentAction();
    const n2 = w.selectedNation();
    return { card, area0, afterPlay, ui, painted, refreshBlocked,
      after: { phase: w.turn.phase, cardId: w.turn.cardId, area: n2.area, budget: w.turn.budget, owner: w.owner[idx], cancelHidden: document.getElementById('btn-cancel').classList.contains('hidden'), refreshHidden: document.getElementById('btn-refresh').classList.contains('hidden') } };
  })()`);
  console.log('  .. undo', JSON.stringify(undo));
  eq(undo.afterPlay.phase, 'active', 'expand разыгран → active');
  ok(!undo.ui.cancelHidden && undo.ui.cancelText === 'Отмена', 'кнопка «Отмена» видна на ПК после розыгрыша');
  ok(undo.ui.refreshHidden, '«Другая карта» скрыта после розыгрыша');
  ok(undo.painted.owner === 1 || undo.painted.owner !== 0, 'клетка закрашена');
  ok(undo.painted.area > undo.area0 && undo.painted.budget < undo.afterPlay.budget, 'рисование изменило площадь и запас');
  ok(undo.refreshBlocked, 'refresh() не сбрасывает активную карту');
  eq(undo.after.phase, 'offer', 'после «Отмены» — снова offer');
  eq(undo.after.cardId, undo.card, 'вернулась та же карта');
  eq(undo.after.area, undo.area0, 'площадь восстановлена');
  eq(undo.after.budget, 0, 'запас восстановлен к значению до розыгрыша');
  eq(undo.after.owner, 0, 'клетка снова свободна');
  ok(undo.after.cancelHidden && !undo.after.refreshHidden, 'кнопки: «Отмена» скрыта, «Другая карта» снова видна');
  await shot(page, '05-after-undo');

  console.log('== 4. Автосохранение и «Продолжить»');
  const auto = await page.eval(`(async () => {
    const g = window.__game, w = g.world;
    g.flushAutosave();
    await new Promise(r => setTimeout(r, 250));
    const s = await import('./src/core/save.js');
    const rec = await s.loadAutosave();
    const saves = await s.listSaves();
    return { hasRec: !!rec, dataOk: !!(rec && rec.data && rec.data.nations && rec.data.nations[1]), turn: rec && rec.turn, saves: saves.length, info: !!g._autosaveInfo, area: w.selectedNation().area };
  })()`);
  console.log('  .. autosave', JSON.stringify(auto));
  ok(auto.hasRec && auto.dataOk, 'автосохранение записано в kv');
  eq(auto.saves, 0, 'автосохранение не попадает в список ручных сохранений');
  ok(auto.info, 'состояние автосохранения в памяти обновлено');
  const beforeReload = await page.eval(`({ turn: window.__game.world.turnNumber, card: window.__game.world.turn.cardId, area: window.__game.world.selectedNation().area, name: window.__game.world.selectedNation().name })`);
  await page.navigate(BASE, { waitMs: 250 });
  await page.waitFor('window.__game && window.__game._booted', { label: 'boot3' });
  await page.sleep(600);
  const menuState = await page.eval(`(() => { const b = document.getElementById('continue-box'), btn = document.getElementById('btn-continue-game'); return { hidden: b.classList.contains('hidden'), text: btn.textContent.trim(), meta: document.getElementById('continue-meta').textContent.trim(), menuVisible: !document.getElementById('menu').classList.contains('hidden'), firstItem: b.compareDocumentPosition(document.querySelector('.menu-tabs')) & Node.DOCUMENT_POSITION_FOLLOWING ? 'before-tabs' : 'after' }; })()`);
  console.log('  .. menu', JSON.stringify(menuState));
  ok(!menuState.hidden && menuState.text === 'Продолжить', '«Продолжить» видна в главном меню');
  ok(menuState.firstItem === 'before-tabs', '«Продолжить» расположена над вкладками (первой)');
  ok(menuState.meta.includes('ход'), 'мета автосохранения: ' + menuState.meta);
  await shot(page, '06-menu-continue');
  await page.clickSel('#btn-continue-game');
  await page.waitFor('window.__game.world && window.__game.world.turnNumber >= 1 && document.querySelector("#menu").classList.contains("hidden")', { label: 'continue' });
  await page.sleep(500);
  const afterLoad = await page.eval(`({ turn: window.__game.world.turnNumber, card: window.__game.world.turn.cardId, area: window.__game.world.selectedNation().area, name: window.__game.world.selectedNation().name, phase: window.__game.world.turn.phase, modal: !!document.querySelector('.modal-backdrop') })`);
  console.log('  .. reloaded', JSON.stringify(afterLoad), 'expected', JSON.stringify(beforeReload));
  eq(afterLoad.turn, beforeReload.turn, '«Продолжить» восстановила номер хода');
  eq(afterLoad.card, beforeReload.card, '«Продолжить» восстановила карту хода');
  eq(afterLoad.area, beforeReload.area, '«Продолжить» восстановила территорию');
  ok(!afterLoad.modal, '«Продолжить» не открывает окно создания нации');
  await shot(page, '07-continued');

  console.log('== 5. Подтверждение перед заменой партии');
  await page.eval(`window.__game.showMenu(); true`);
  await page.sleep(300);
  ok(await page.eval(`!document.getElementById('btn-resume-game').classList.contains('hidden')`), '«← Вернуться к игре» видна при активной партии');
  await page.clickSel('#map-list .vitem');
  await page.sleep(350);
  const confirm = await page.eval(`(() => { const m = document.querySelector('.modal-backdrop'); return { open: !!m, title: m ? m.querySelector('.modal-title, h3, h2')?.textContent : '', text: m ? m.textContent : '' }; })()`);
  console.log('  .. confirm', JSON.stringify({ open: confirm.open, title: confirm.title }));
  ok(confirm.open && confirm.text.includes('Начать новую партию'), 'перед заменой партии показано подтверждение');
  await shot(page, '08-confirm-new-game');
  // «Остаться» — партия и автосохранение не тронуты
  const cancelled = await page.eval(`(() => { const btns = [...document.querySelectorAll('.modal-foot .btn')]; const stay = btns.find(b => b.textContent.trim() === 'Остаться'); if (!stay) return { stay: false }; stay.click(); return { stay: true }; })()`);
  await page.sleep(300);
  const still = await page.eval(`(async () => { const s = await import('./src/core/save.js'); const rec = await s.loadAutosave(); const m = document.querySelector('.modal-backdrop'); return { modal: !!m, auto: !!rec, world: !!window.__game.world, menu: !document.getElementById('menu').classList.contains('hidden') }; })()`);
  ok(cancelled.stay && !still.modal && still.auto && still.world && still.menu, '«Остаться» — автосохранение и партия на месте');

  // «Начать новую» на пустой карте (очищаем мир) — автосохранение остаётся до первой нации
  await page.eval(`(() => { window.__game.world = null; window.__game.showMenu(); window.__game._refreshContinueBtn(); return true; })()`);
  await page.sleep(200);
  await page.clickSel('#map-list .vitem');
  await page.sleep(350);
  const confirm2 = await page.eval(`(() => { const m = document.querySelector('.modal-backdrop'); return { open: !!m, text: m ? m.textContent : '' }; })()`);
  ok(confirm2.open && confirm2.text.includes('автосохранение'), 'при одном автосохранении (без активной партии) тоже спрашиваем подтверждение');
  const go = await page.eval(`(() => { const b = [...document.querySelectorAll('.modal-foot .btn')].find(x => x.textContent.trim() === 'Начать новую'); if (!b) return false; b.click(); return true; })()`);
  await page.sleep(900);
  await page.waitFor('window.__game.world && window.__game.world.turn.phase', { label: 'new map' });
  await page.sleep(400);
  const fresh = await page.eval(`(async () => { const g = window.__game; const w = g.world; const s = await import('./src/core/save.js'); const rec = await s.loadAutosave(); return { nations: Object.keys(w.nations).length, modal: !!document.querySelector('.modal-backdrop'), autoStill: !!rec }; })()`);
  console.log('  .. fresh', JSON.stringify(fresh));
  ok(fresh.nations === 0 && fresh.modal, 'новая карта → окно первой нации');
  ok(fresh.autoStill, 'старое автосохранение не удалено, пока не создана первая нация');
  // закрываем вкладку-сценарий: создаём нацию и проверяем, что автосохранение перезаписалось
  await page.eval(`document.querySelector('.modal-foot .btn-primary').click(); true`);
  await page.sleep(500);
  const overwritten = await page.eval(`(async () => { const g = window.__game; g.flushAutosave(); await new Promise(r => setTimeout(r, 200)); const s = await import('./src/core/save.js'); const rec = await s.loadAutosave(); return { turn: rec && rec.turn, nations: rec && rec.nations, phase: rec && rec.data && rec.data.turn && rec.data.turn.phase, first: rec && rec.data && rec.data.turn && rec.data.turn.action && rec.data.turn.action.firstNation }; })()`);
  console.log('  .. overwritten', JSON.stringify(overwritten));
  ok(overwritten.nations === 1 && overwritten.first && overwritten.phase === 'active', 'после основания нации автосохранение перезаписано новой партией (первый шаг)');

  // Автосохранение на шаге первого рисования продолжается в тот же шаг
  await page.eval(`(() => { const g = window.__game, w = g.world, n = w.selectedNation(); let idx = -1; for (let i = 0; i < w.biomes.length && idx < 0; i++) if (w.biomes[i] && w.owner[i] === 0) idx = i; const c = w.cellCenter(idx); w.startStroke(c.x, c.y, 14, {}); w.endStroke(); g.refreshUI(); g.flushAutosave(); return true; })()`);
  await page.sleep(200);
  await page.navigate(BASE, { waitMs: 250 });
  await page.waitFor('window.__game && window.__game._booted', { label: 'boot4' });
  await page.sleep(500);
  await page.clickSel('#btn-continue-game');
  await page.waitFor('window.__game.world && document.querySelector("#menu").classList.contains("hidden")', { label: 'continue first' });
  await page.sleep(400);
  const contFirst = await page.eval(`(() => { const g = window.__game, w = g.world; return { first: w.isFirstDraw(), phase: w.turn.phase, area: w.selectedNation().area, playText: document.getElementById('btn-play-card').textContent.trim(), playDisabled: document.getElementById('btn-play-card').disabled }; })()`);
  console.log('  .. cont first', JSON.stringify(contFirst));
  ok(contFirst.first && contFirst.phase === 'active' && contFirst.area > 0 && contFirst.playText === 'Готово' && !contFirst.playDisabled, '«Продолжить» возвращает на шаг первого рисования с нарисованной территорией');

  console.log('== 6. Ошибки консоли (ПК)');
  const errs = page.errors ? page.errors.slice() : [];
  if (errs.length) console.log('  errors:', page.formatErrors ? page.formatErrors() : errs.slice(0, 5).join('\n'));
  ok(errs.length === 0, 'ошибок в консоли нет');
} catch (err) {
  failed++;
  failures.push('exception: ' + (err && err.stack ? err.stack : err));
  console.error('EXCEPTION', err);
  try { console.log('errors:', page.formatErrors ? page.formatErrors() : ''); } catch {}
} finally {
  await close();
}

// ============================================================ мобильный док 390×664
{
  const { page: mp, close: mclose } = await launchAndOpen({ port: 9351, width: 390, height: 664 });
  try {
    console.log('== 7. Мобильный док (390×664): Готово / Другая карта / Отмена');
    await mp.navigate(BASE, { waitMs: 250 });
    await mp.waitFor('window.__game && window.__game._booted', { label: 'mobile boot' });
    await mp.sleep(500);
    await mp.eval(`new Promise(res => { try { const r = indexedDB.deleteDatabase('world-soup-web'); r.onsuccess = r.onerror = r.onblocked = () => res(true); } catch { res(false); } })`);
    await mp.navigate(BASE, { waitMs: 250 });
    await mp.waitFor('window.__game && window.__game._booted', { label: 'mobile boot2' });
    await mp.sleep(500);
    await mp.eval(`document.querySelector('#map-list .vitem').click(); true`);
    await mp.waitFor('!!document.querySelector(".modal-foot .btn-primary")', { label: 'mobile dialog' });
    await mp.sleep(200);
    await mp.eval(`document.querySelector('.modal-foot .btn-primary').click(); true`);
    await mp.sleep(500);
    const m = await mp.eval(`(() => { const g = window.__game; const v = id => { const el = document.getElementById(id); return { hidden: el.classList.contains('hidden'), text: el.textContent.trim(), disabled: el.disabled }; }; return { active: g.mobile.active, phase: g.world.turn.phase, play: v('m-play'), refresh: v('m-refresh'), end: v('m-end'), cancel: v('m-cancel'), more: v('m-more') }; })()`);
    console.log('  .. mobile first', JSON.stringify(m));
    ok(m.active, 'мобильная раскладка активна на 390px');
    ok(m.phase === 'active', 'на телефоне первый шаг — рисование');
    ok(m.play.hidden || m.play.disabled, '«Готово» неактивна/скрыта до рисования');
    ok(m.refresh.hidden, 'в доке «Другая карта» скрыта до колоды');
    ok(m.cancel.hidden, 'в доке «Отмена» скрыта на первом рисовании');
    // рисуем нацию
    await mp.eval(`(() => { const g = window.__game, w = g.world, n = w.selectedNation(); let idx = -1; for (let i = 0; i < w.biomes.length && idx < 0; i++) { if (!w.biomes[i] || w.owner[i] !== 0) continue; const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW; if (gx > 180 && gx < 320 && gy > 80 && gy < 170) idx = i; } const c = w.cellCenter(idx); w.startStroke(c.x, c.y, 14, {}); w.endStroke(); g.onWorldChanged({ borders: true, labels: true }); g.refreshUI(); return true; })()`);
    await mp.sleep(250);
    const m1 = await mp.eval(`(() => { const el = document.getElementById('m-play'); return { hidden: el.classList.contains('hidden'), text: el.textContent.trim(), disabled: el.disabled }; })()`);
    ok(!m1.hidden && m1.text === 'Готово' && !m1.disabled, 'в доке появилась активная «Готово»');
    await shot(mp, '09-mobile-first-draw');
    await mp.eval(`document.getElementById('m-play').click(); true`);
    await mp.sleep(350);
    await mp.eval(`(() => { const b = [...document.querySelectorAll('.modal-foot .btn')].find(x => x.textContent.trim() === 'Пропустить'); if (b) b.click(); return !!b; })()`);
    await mp.sleep(200);
    const m2 = await mp.eval(`(() => { const v = id => { const el = document.getElementById(id); return { hidden: el.classList.contains('hidden'), text: el.textContent.trim() }; }; return { phase: window.__game.world.turn.phase, play: v('m-play'), refresh: v('m-refresh'), cancel: v('m-cancel'), end: v('m-end') }; })()`);
    console.log('  .. mobile offer', JSON.stringify(m2));
    eq(m2.phase, 'offer', 'моб. «Готово» открывает колоду');
    // в мобильном доке короткая подпись («Другая»), полный текст — в title/aria-label (mobile.js SHORT_LABELS)
    ok(!m2.refresh.hidden && m2.refresh.text === 'Другая', 'в доке видна «Другая карта» (короткая подпись «Другая»)');
    ok(m2.cancel.hidden, 'в доке «Отмена» скрыта в offer');
    await mp.eval(`(() => { const g = window.__game, w = g.world; w.turn.cardId = 'expand_small'; w.turn.phase = 'offer'; w._prePlay = null; g.refreshUI(); return true; })()`);
    await mp.sleep(150);
    await mp.eval(`document.getElementById('m-play').click(); true`);
    await mp.sleep(300);
    const m3 = await mp.eval(`(() => { const v = id => { const el = document.getElementById(id); return { hidden: el.classList.contains('hidden'), text: el.textContent.trim() }; }; return { phase: window.__game.world.turn.phase, refresh: v('m-refresh'), cancel: v('m-cancel') }; })()`);
    console.log('  .. mobile active', JSON.stringify(m3));
    eq(m3.phase, 'active', 'карта разыграна на телефоне');
    ok(!m3.cancel.hidden && m3.cancel.text === 'Отмена', 'в доке видна «Отмена»');
    ok(m3.refresh.hidden, 'в доке «Другая карта» скрыта после розыгрыша');
    await mp.eval(`document.getElementById('m-cancel').click(); true`);
    await mp.sleep(250);
    const m4 = await mp.eval(`({ phase: window.__game.world.turn.phase, card: window.__game.world.turn.cardId })`);
    ok(m4.phase === 'offer' && m4.card === 'expand_small', 'мобильная «Отмена» вернула offer и ту же карту');
    const merrs = mp.errors ? mp.errors.slice() : [];
    ok(merrs.length === 0, 'ошибок в консоли (моб.) нет');
  } catch (err) {
    failed++;
    failures.push('mobile exception: ' + (err && err.stack ? err.stack : err));
    console.error('MOBILE EXCEPTION', err);
  } finally {
    await mclose();
  }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failures.length) console.log('Failures:\n' + failures.map(f => ' - ' + f).join('\n'));
process.exit(failed ? 1 : 0);
