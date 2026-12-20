// Р1: регрессия единого слота кнопки хода (#btn-play-card) и правок main.js (задачи 1–3).
// Запуск: node tools/r1_turn_flow_test.mjs   (dev 8123; QA_DIST=1 → dist 8124; QA_BASE=<url>)
import { launchAndOpen } from './cdp_client.mjs';

const MODE = process.env.QA_DIST ? 'dist' : 'dev';
const BASE = process.env.QA_BASE || (MODE === 'dist' ? 'http://127.0.0.1:8124/index.html' : 'http://127.0.0.1:8123/index.html');

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; console.log('  ok  ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL ' + msg); }
}

const CLOSE_MODAL_FN = `(() => {
  const m = document.querySelector('.modal-backdrop');
  if (!m) return false;
  const b = m.querySelector('.modal-head button, .modal-close, .modal-x, [data-close]') || m.querySelector('.modal-foot .btn');
  if (b) b.click(); else m.remove();
  return true;
})()`;

const DRAW_FN = `(() => {
  const g = window.__game, w = g.world;
  if (!w.isFirstDraw()) return 'not-first-draw';
  let idx = -1;
  for (let i = 0; i < w.biomes.length && idx < 0; i++) {
    if (!w.biomes[i] || w.owner[i] !== 0) continue;
    const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW;
    if (gx > w.gridW * 0.36 && gx < w.gridW * 0.64 && gy > w.gridH * 0.34 && gy < w.gridH * 0.66) idx = i;
  }
  if (idx < 0) return 'no-cell';
  const c = w.cellCenter(idx);
  for (let k = 0; k < 5; k++) { w.startStroke(c.x + k * 12, c.y, 26, {}); w.endStroke(); }
  g.onWorldChanged({ borders: true, labels: true });
  g.refreshUI();
  return 'ok';
})()`;

const STATE_FN = `(() => {
  const g = window.__game, w = g.world;
  const b = document.getElementById('btn-play-card');
  const c = document.getElementById('btn-cancel');
  return {
    turn: w.turnNumber, phase: w.turn.phase, firstDraw: w.isFirstDraw(), cardId: w.turn.cardId,
    action: w.turn.action ? { kind: w.turn.action.kind, mode: w.turn.action.mode || null, marked: w.turn.action.marked ? w.turn.action.marked.length : 0 } : null,
    freeDraw: !!w.freeDraw,
    label: b ? b.textContent.trim() : null,
    hidden: b ? b.classList.contains('hidden') : null,
    disabled: b ? b.disabled : null,
    primary: b ? b.classList.contains('btn-primary') : null,
    title: b ? b.title : null,
    modal: !!document.querySelector('.modal-backdrop'),
    cancel: c ? { hidden: c.classList.contains('hidden'), disabled: c.disabled, text: c.textContent.trim() } : null,
  };
})()`;

async function closeModals(page) {
  for (let i = 0; i < 5; i++) {
    const had = await page.eval(CLOSE_MODAL_FN).catch(() => false);
    if (!had) break;
    await page.sleep(300);
  }
}

// Надёжный старт партии: открыть карту (если меню), подтвердить окно первой нации, дождаться firstDraw.
async function startGame(page) {
  for (let i = 0; i < 60; i++) {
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
        if (b && /перв/i.test(t)) { b.click(); return 'first-nation'; }
        if (b) { b.click(); return 'modal-primary:' + t; }
        const x = top.querySelector('.modal-head button');
        if (x) { x.click(); return 'modal-close:' + t; }
        top.remove(); return 'modal-remove';
      }
      if (menuOpen) {
        const first = document.querySelector('#map-list .vitem');
        if (first) { first.click(); return 'map-click'; }
      }
      return 'wait';
    })()`).catch(e => 'err:' + e.message);
    if (step === 'done') return true;
    await page.sleep(350);
  }
  return false;
}

// Принудительно выставляем состояние хода (для проверки подписей/клика в редких фазах).
async function forceTurn(page, { cardId = 'expand_small', phase = 'offer', action = null } = {}) {
  await page.eval(`(() => {
    const g = window.__game, w = g.world;
    if (!w.selectedNation()) {
      const ids = w.activeNationIds || Object.keys(w.nations).map(Number).filter(id => w.nations[id] && w.nations[id].area > 0);
      if (ids.length) w.selectedNationId = ids[0];
    }
    w.freeDraw = false;
    w.turnNumber = (w.turnNumber || 1);
    w.turn.phase = ${JSON.stringify(phase)};
    w.turn.cardId = ${JSON.stringify(cardId)};
    w.turn.action = ${JSON.stringify(action)};
    w.turn.budget = 100;
    w.turn.budgetMax = 100;
    g.refreshUI();
    return true;
  })()`);
  await page.sleep(120);
}

async function clickPlay(page) {
  const r = await page.eval(`(() => { const b = document.getElementById('btn-play-card'); if (!b) return 'no-btn'; if (b.classList.contains('hidden')) return 'hidden'; if (b.disabled) return 'disabled'; b.click(); return 'clicked'; })()`);
  await page.sleep(300);
  return r;
}

let port = 9411;
const { page, close } = await launchAndOpen({ port: port++, width: 1366, height: 768, touch: false });
page.clearErrors();
try {
  await page.navigate(BASE + '?map=earth', { waitMs: 400 });
  await page.waitFor('window.__game && window.__game._booted && window.__game.renderer', { timeoutMs: 45000 });
  const gameStarted = await startGame(page);
  await page.sleep(500);
  await closeModals(page);
  await page.sleep(250);
  ok(gameStarted, 'партия запущена (первая нация создана)');

  // --- 0) Удалённые элементы и привязки
  console.log('\n== Удалённые элементы');
  const gone = await page.eval(`(() => {
    const g = window.__game;
    const ids = ['btn-burn', 'btn-end-turn', 'overlay-toggles', 'chk-name-overlay', 'chk-borders', 'btn-free-draw', 'btn-menu'];
    return { present: ids.filter(id => document.getElementById(id)), btnBurn: 'btnBurn' in g.el, btnEndTurn: 'btnEndTurn' in g.el, btnFreeDraw: 'btnFreeDraw' in g.el, btnMenu: 'btnMenu' in g.el, chk: 'chkNameOverlay' in g.el || 'chkBorders' in g.el, sync: typeof g.syncCheckboxes };
  })()`);
  ok(gone.present.length === 0, `в DOM нет удалённых элементов (${gone.present.join(',') || '—'})`);
  ok(!gone.btnBurn && !gone.btnEndTurn && !gone.btnFreeDraw && !gone.btnMenu && !gone.chk, 'в game.el нет ссылок на удалённые элементы');
  ok(gone.sync === 'undefined', 'syncCheckboxes удалён');

  // --- 1) firstDraw
  console.log('\n== firstDraw');
  let s = await page.eval(STATE_FN);
  console.log('  .. ' + JSON.stringify(s));
  ok(s.firstDraw === true, 'старт в фазе первого рисования');
  ok(s.label === 'Готово', `firstDraw: подпись «Готово» (${s.label})`);
  // блокировка свободного рисования в firstDraw
  const fdBlocked = await page.eval(`(() => { const g = window.__game; g.onToggleFreeDraw(); return { freeDraw: !!g.world.freeDraw, phase: g.world.turn.phase, label: document.getElementById('btn-play-card').textContent.trim() }; })()`);
  ok(fdBlocked.freeDraw === false && fdBlocked.phase !== 'freedraw', 'firstDraw: свободное рисование заблокировано');

  const drawRes = await page.eval(DRAW_FN);
  await page.sleep(200);
  s = await page.eval(STATE_FN);
  ok(drawRes === 'ok', `стартовая территория нарисована (${drawRes})`);
  ok(s.label === 'Готово' && s.disabled === false, `firstDraw после рисования: «Готово» активна (${s.label}, disabled=${s.disabled})`);
  let clk = await clickPlay(page);
  await page.sleep(300);
  s = await page.eval(STATE_FN);
  ok(clk === 'clicked' && s.phase === 'offer', `«Готово» открывает колоду (${clk}, phase=${s.phase})`);
  if (s.phase === 'offer') {
    ok(s.label === 'Разыграть карту' && s.disabled === false && s.primary === true, `offer: «Разыграть карту» активна и primary (${s.label}, disabled=${s.disabled}, primary=${s.primary})`);
  }

  // --- 2) Легенда режимов и title
  console.log('\n== Режимы карты');
  const expectedLegend = {
    political: 'Страны: границы и цвета наций',
    origin: 'Происхождения: своё или от страны-родителя',
    faith: 'Религии: вера каждой нации',
    fort: 'Форты: зоны защиты крепостей',
  };
  for (const [mode, text] of Object.entries(expectedLegend)) {
    const res = await page.eval(`(() => {
      const b = document.querySelector('.mode-btn[data-mode="${mode}"]');
      if (!b) return { err: 'no-btn' };
      b.click();
      const legend = document.getElementById('mode-legend');
      return { text: legend ? legend.textContent.trim() : null, hasLegend: !!legend, title: b.getAttribute('title') || '' };
    })()`);
    await page.sleep(100);
    ok(res.hasLegend !== false && res.text === text, `легенда режима ${mode}: «${text}» (${JSON.stringify(res.text)})`);
    ok(!!res.title, `у кнопки режима ${mode} остался короткий title (${res.title})`);
  }
  await page.eval(`document.querySelector('.mode-btn[data-mode="political"]')?.click()`);
  const tipCheck = await page.eval(`(() => {
    const b = document.querySelector('.mode-btn[data-mode="faith"]');
    b.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', clientX: 20, clientY: 20, bubbles: false }));
    b.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: 22, clientY: 22, bubbles: false }));
    const tip = document.getElementById('tooltip');
    const txt = tip ? tip.textContent.trim() : '';
    const visible = tip ? !tip.classList.contains('hidden') && getComputedStyle(tip).display !== 'none' : false;
    b.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    return { txt, visible };
  })()`);
  ok(!(tipCheck.visible && /режим|страны|происхожд|религии|форты/i.test(tipCheck.txt)), `infoTip у .mode-btn не всплывает (txt="${tipCheck.txt}", visible=${tipCheck.visible})`);
  const dpTip = await page.eval(`(() => { const dp = document.querySelector('#dp-box .dp-title'); if (!dp) return { ok: false }; dp.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse', clientX: 20, clientY: 20 })); const tip = document.getElementById('tooltip'); const res = { ok: true, txt: tip ? tip.textContent.trim().slice(0, 60) : '', visible: tip ? !tip.classList.contains('hidden') && getComputedStyle(tip).display !== 'none' : false }; dp.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })); return res; })()`);
  ok(dpTip.ok && dpTip.visible && /Запас кисти/i.test(dpTip.txt), `подсказка запаса кисти у #dp-box сохранена (${dpTip.txt})`);

  // --- 3) offer → active draw (expand_small) → Завершить карту
  console.log('\n== offer → active (draw) → завершение');
  await forceTurn(page, { cardId: 'expand_small', phase: 'offer', action: null });
  s = await page.eval(STATE_FN);
  ok(s.label === 'Разыграть карту' && !s.disabled, `force offer: «Разыграть карту» (${s.label})`);
  clk = await clickPlay(page);
  await page.sleep(400);
  s = await page.eval(STATE_FN);
  ok(clk === 'clicked' && s.phase === 'active' && s.action && s.action.kind === 'draw', `клик по карте расширения → active/draw (${clk}, ${JSON.stringify(s.action)})`);
  ok(s.label === 'Завершить карту' && !s.disabled && s.primary, `active/draw: «Завершить карту» активна и primary (${s.label}, disabled=${s.disabled}, primary=${s.primary})`);
  ok(/Завершить карту и перейти к следующему ходу/.test(s.title || ''), `active/draw: title кнопки (${s.title})`);
  const turnBefore = s.turn;
  clk = await clickPlay(page);
  await page.sleep(400);
  s = await page.eval(STATE_FN);
  ok(clk === 'clicked' && s.turn === turnBefore + 1 && s.phase === 'offer', `«Завершить карту» в active/draw завершает ход (turn ${turnBefore}→${s.turn}, phase=${s.phase})`);

  // --- 4) active: pick / mark / place / migration / split без выделения → Завершить карту
  console.log('\n== active: pick/mark/place/migration/split(0)');
  const activeCases = [
    { name: 'pick (union)', action: { kind: 'union', mode: 'pick' } },
    { name: 'pick (spread)', action: { kind: 'spread', mode: 'pick' } },
    { name: 'place (fort)', action: { kind: 'place_fort', mode: 'place' } },
    { name: 'mark', action: { kind: 'split', mode: 'mark', marked: [], limit: 10 } },
    { name: 'migration erase', action: { kind: 'migration', mode: 'erase', phase: 'erase', marked: [] } },
    { name: 'migration draw', action: { kind: 'migration', mode: 'expand', phase: 'draw' } },
    { name: 'active без action', action: null },
  ];
  for (const c of activeCases) {
    await forceTurn(page, { phase: 'active', action: c.action });
    s = await page.eval(STATE_FN);
    const labelOk = s.label === 'Завершить карту' && !s.disabled && s.primary;
    const t0 = s.turn;
    clk = labelOk ? await clickPlay(page) : 'skip';
    await page.sleep(350);
    const s2 = await page.eval(STATE_FN);
    ok(labelOk && clk === 'clicked' && s2.turn === t0 + 1 && s2.phase === 'offer', `${c.name}: «Завершить карту» → следующий ход (label=${s.label}, ${clk}, turn ${t0}→${s2.turn}, phase=${s2.phase})`);
  }

  // --- 5) active: await_create / found_religion / adopt_religion / diverge_origin → свои подписи
  console.log('\n== active: окна карт');
  await forceTurn(page, { phase: 'active', action: { kind: 'await_create', mode: 'modal', cardKind: 'new_nation' } });
  s = await page.eval(STATE_FN);
  ok(s.label === 'Создать нацию' && !s.disabled, `await_create: «Создать нацию» (${s.label})`);
  clk = await clickPlay(page);
  await page.sleep(400);
  const modalCreate = await page.eval(`!!document.querySelector('.modal-backdrop')`);
  ok(clk === 'clicked' && modalCreate, `await_create: клик открывает окно (${clk}, modal=${modalCreate})`);
  await closeModals(page);

  for (const kind of ['found_religion', 'adopt_religion', 'diverge_origin']) {
    await forceTurn(page, { phase: 'active', action: { kind, mode: 'modal' } });
    s = await page.eval(STATE_FN);
    ok(s.label === 'Открыть окно' && !s.disabled && s.primary, `${kind}: «Открыть окно» активна (${s.label})`);
  }

  // --- 6) split с выделением и onEndTurn
  console.log('\n== split');
  await forceTurn(page, { phase: 'active', action: { kind: 'split', mode: 'mark', marked: [1, 2], limit: 10 } });
  s = await page.eval(STATE_FN);
  ok(s.label === 'Завершить раскол' && !s.disabled, `split с marked>0: «Завершить раскол» (${s.label})`);
  clk = await clickPlay(page);
  await page.sleep(400);
  const splitModal = await page.eval(`!!document.querySelector('.modal-backdrop')`);
  ok(clk === 'clicked' && splitModal, `split с marked>0: клик открывает окно раскола (modal=${splitModal})`);
  await closeModals(page);
  await page.sleep(250);
  // onEndTurn при split с marked>0 (например, с мобильного дока до обновления): очищает marked и завершает ход
  await forceTurn(page, { phase: 'active', action: { kind: 'split', mode: 'mark', marked: [3, 4, 5], limit: 10 } });
  const beforeEnd = await page.eval(STATE_FN);
  const endRes = await page.eval(`(() => { const g = window.__game; g.onEndTurn(); return { phase: g.world.turn.phase, turn: g.world.turnNumber }; })()`);
  await page.sleep(250);
  s = await page.eval(STATE_FN);
  ok(endRes.turn === beforeEnd.turn + 1 && s.phase === 'offer' && !(s.action && s.action.marked > 0), `onEndTurn при split+marked завершает ход без ошибок (turn ${beforeEnd.turn}→${s.turn}, phase=${s.phase})`);

  // --- 7) phase done → Завершить карту
  console.log('\n== done');
  await forceTurn(page, { phase: 'done', cardId: 'new_leader', action: null });
  s = await page.eval(STATE_FN);
  ok(s.label === 'Завершить карту' && !s.disabled && s.primary, `phase done: «Завершить карту» активна (${s.label})`);
  const tDone = s.turn;
  clk = await clickPlay(page);
  await page.sleep(400);
  s = await page.eval(STATE_FN);
  ok(clk === 'clicked' && s.turn === tDone + 1 && s.phase === 'offer', `phase done: клик завершает ход (turn ${tDone}→${s.turn})`);

  // --- 8) Совет мудрецов
  console.log('\n== Совет мудрецов');
  await forceTurn(page, { cardId: 'council_of_sages', phase: 'offer', action: null });
  s = await page.eval(STATE_FN);
  ok(s.label === 'Разыграть карту' && !s.hidden, `council: перед розыгрышем «Разыграть карту» (${s.label})`);
  clk = await clickPlay(page);
  await page.sleep(500);
  s = await page.eval(STATE_FN);
  const modalTitle = await page.eval(`(document.querySelector('.modal-backdrop .modal-title, .modal-backdrop h2, .modal-backdrop .modal-head')?.textContent || '').trim()`);
  ok(clk === 'clicked' && s.phase === 'council' && s.modal, `council: открыто окно совета (phase=${s.phase}, modal=${s.modal}, title="${modalTitle}")`);
  ok(s.label === 'Разыграть карту' && s.disabled === true, `council: кнопка disabled «Разыграть карту» (${s.label}, disabled=${s.disabled})`);
  // закрытие окна без выбора возвращает предложение карты
  await page.eval(CLOSE_MODAL_FN);
  await page.sleep(450);
  s = await page.eval(STATE_FN);
  ok(!s.modal && s.phase === 'offer' && s.label === 'Разыграть карту' && !s.disabled, `council: закрытие без выбора возвращает offer (phase=${s.phase}, label=${s.label}, disabled=${s.disabled})`);
  // выбор карты в совете: детерминированные варианты через реальное окно
  const councilChoose = await page.eval(`(() => {
    const g = window.__game, w = g.world;
    w.turn.phase = 'council';
    w.turn.action = { kind: 'council', mode: 'choose', options: ['new_leader', 'expand_small'] };
    g.refreshUI();
    g.openCouncilDialog();
    const before = { label: document.getElementById('btn-play-card').textContent.trim(), disabled: document.getElementById('btn-play-card').disabled };
    const btn = document.querySelector('.modal-backdrop .modal-body button.btn');
    if (!btn) return { err: 'no-option', before };
    btn.click();
    return { before, after: { phase: w.turn.phase, action: w.turn.action ? w.turn.action.kind : null, cardId: w.turn.cardId } };
  })()`);
  await page.sleep(350);
  s = await page.eval(STATE_FN);
  ok(councilChoose.before && councilChoose.before.disabled === true, 'council: до выбора кнопка disabled');
  ok(!councilChoose.err && s.phase === 'done' && !s.modal, `council: выбор new_leader завершает карту (${JSON.stringify(councilChoose.after)}, modal=${s.modal})`);
  ok(s.label === 'Завершить карту' && s.disabled === false && s.primary, `council→done: кнопка «Завершить карту» активна (${s.label}, disabled=${s.disabled})`);
  const tCouncil = s.turn;
  clk = await clickPlay(page);
  await page.sleep(400);
  s = await page.eval(STATE_FN);
  ok(clk === 'clicked' && s.turn === tCouncil + 1 && s.phase === 'offer', `council: «Завершить карту» завершает ход (turn ${tCouncil}→${s.turn})`);
  // совет → карта с рисованием: кнопка снова «Завершить карту» и работает
  const councilDraw = await page.eval(`(() => {
    const g = window.__game, w = g.world;
    w.turn.phase = 'council';
    w.turn.action = { kind: 'council', mode: 'choose', options: ['expand_small', 'new_leader'] };
    g.openCouncilDialog();
    const btn = document.querySelector('.modal-backdrop .modal-body button.btn');
    if (!btn) return { err: 'no-option' };
    btn.click();
    return { ok: true };
  })()`);
  await page.sleep(350);
  s = await page.eval(STATE_FN);
  ok(!councilDraw.err && s.phase === 'active' && s.action && s.action.kind === 'draw', `council→expand_small: active/draw (phase=${s.phase}, action=${JSON.stringify(s.action)})`);
  ok(s.label === 'Завершить карту' && s.disabled === false && s.primary, `council→draw: кнопка «Завершить карту» активна (${s.label})`);
  const tCd = s.turn;
  clk = await clickPlay(page);
  await page.sleep(400);
  s = await page.eval(STATE_FN);
  ok(clk === 'clicked' && s.turn === tCd + 1 && s.phase === 'offer', `council→draw: «Завершить карту» завершает ход (turn ${tCd}→${s.turn})`);

  // --- 9) Дикая карта (джокер)
  console.log('\n== Дикая карта');
  await forceTurn(page, { cardId: 'joker', phase: 'offer', action: null });
  clk = await clickPlay(page);
  await page.sleep(500);
  s = await page.eval(STATE_FN);
  ok(clk === 'clicked' && s.phase === 'joker' && s.modal, `joker: открыто окно выбора (phase=${s.phase}, modal=${s.modal})`);
  ok(s.label === 'Разыграть карту' && s.disabled === true, `joker: кнопка disabled «Разыграть карту» (${s.label}, disabled=${s.disabled})`);
  const jokerPick = await page.eval(`(() => {
    const btns = document.querySelectorAll('.modal-backdrop .modal-body button.btn');
    if (!btns.length) return { err: 'no-option' };
    const name = btns[0].querySelector('strong')?.textContent || '';
    btns[0].click();
    return { ok: true, name };
  })()`);
  await page.sleep(450);
  s = await page.eval(STATE_FN);
  ok(!jokerPick.err && (s.phase === 'done' || s.phase === 'active'), `joker: выбор карты «${jokerPick.name}» даёт корректную фазу (${s.phase}, action=${JSON.stringify(s.action)})`);
  if (s.modal) { await closeModals(page); await page.sleep(250); s = await page.eval(STATE_FN); }
  const jokerFinishable = (s.phase === 'done' && !s.modal) || (s.phase === 'active' && s.action && !['await_create', 'found_religion', 'adopt_religion', 'diverge_origin'].includes(s.action.kind) && !(s.action.kind === 'split' && s.action.marked > 0));
  const jokerLabelOk = s.disabled === false && ((s.label === 'Завершить карту') || (s.phase === 'active' && ['Создать нацию', 'Завершить раскол', 'Открыть окно'].includes(s.label)));
  ok(jokerLabelOk, `joker: после выбора кнопка активна с корректной подписью (${s.label}, disabled=${s.disabled})`);
  if (jokerFinishable) {
    const tJ = s.turn;
    clk = await clickPlay(page);
    await page.sleep(400);
    s = await page.eval(STATE_FN);
    ok(clk === 'clicked' && s.turn === tJ + 1 && s.phase === 'offer', `joker: «Завершить карту» завершает ход (turn ${tJ}→${s.turn})`);
  }
  // детерминированный джокер → new_leader (done) и → expand_small (active/draw)
  const jokerDet = await page.eval(`(() => {
    const g = window.__game, w = g.world;
    const out = [];
    for (const pickId of ['new_leader', 'expand_small']) {
      w.turn.phase = 'joker';
      w.turn.action = { kind: 'joker', mode: 'choose', options: [pickId, 'new_leader'] };
      g.openJokerDialog();
      const btn = document.querySelector('.modal-backdrop .modal-body button.btn');
      if (!btn) { out.push({ pickId, err: 'no-option' }); continue; }
      btn.click();
      const b = document.getElementById('btn-play-card');
      out.push({ pickId, phase: w.turn.phase, action: w.turn.action ? w.turn.action.kind : null, label: b.textContent.trim(), disabled: b.disabled });
    }
    return out;
  })()`);
  await page.sleep(300);
  ok(!jokerDet[0].err && jokerDet[0].phase === 'done' && jokerDet[0].label === 'Завершить карту' && !jokerDet[0].disabled, `joker→new_leader: done + «Завершить карту» (${JSON.stringify(jokerDet[0])})`);
  ok(!jokerDet[1].err && jokerDet[1].phase === 'active' && jokerDet[1].label === 'Завершить карту' && !jokerDet[1].disabled, `joker→expand_small: active/draw + «Завершить карту» (${JSON.stringify(jokerDet[1])})`);
  clk = await clickPlay(page);
  await page.sleep(400);
  s = await page.eval(STATE_FN);
  ok(clk === 'clicked' && s.phase === 'offer', `joker→expand_small: «Завершить карту» завершает ход (phase=${s.phase})`);

  // --- 10) Свободное рисование
  console.log('\n== Свободное рисование');
  await forceTurn(page, { cardId: 'expand_small', phase: 'offer', action: null });
  const offerCard = (await page.eval(STATE_FN)).cardId;
  await page.eval(`window.__game.onToggleFreeDraw()`);
  await page.sleep(350);
  s = await page.eval(STATE_FN);
  ok(s.freeDraw === true && s.phase === 'freedraw', `freeDraw включён (freeDraw=${s.freeDraw}, phase=${s.phase})`);
  ok(s.hidden === true, `freeDraw: #btn-play-card скрыта (hidden=${s.hidden})`);
  ok(s.cancel && !s.cancel.hidden && s.cancel.text === 'Выйти', `freeDraw: #btn-cancel «Выйти» (${JSON.stringify(s.cancel)})`);
  // клик по скрытой кнопке программно не должен завершать ход
  const beforeFd = s.turn;
  await page.eval(`(() => { const g = window.__game; g.onPlayCard(); g.onEndTurn(); return true; })()`);
  await page.sleep(200);
  s = await page.eval(STATE_FN);
  ok(s.turn === beforeFd && s.phase === 'freedraw' && s.freeDraw === true, `freeDraw: onPlayCard/onEndTurn не завершают ход (turn ${s.turn}, phase=${s.phase})`);
  // выход через #btn-cancel
  await page.eval(`document.getElementById('btn-cancel').click()`);
  await page.sleep(350);
  s = await page.eval(STATE_FN);
  ok(s.freeDraw === false && s.phase === 'offer' && s.cardId === offerCard, `выход из freeDraw возвращает offer с той же картой (phase=${s.phase}, card=${s.cardId}/${offerCard})`);
  ok(s.hidden === false && s.label === 'Разыграть карту' && !s.disabled, `после freeDraw: кнопка видна «Разыграть карту» (hidden=${s.hidden}, label=${s.label})`);

  // --- 11) Консоль без ошибок
  const errs = (page.errors || []).filter(e => !/kaspersky-labs\.com/i.test(e.text || '')).map(e => `[${e.kind}] ${e.text}`);
  ok(errs.length === 0, `консоль без ошибок${errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''}`);
} catch (e) {
  failed++;
  failures.push('исключение: ' + e.message);
  console.log('  FAIL исключение: ' + String(e.message).split('\n').slice(0, 4).join(' | '));
} finally {
  await close();
}

console.log(`\nИтог: ${passed} passed, ${failed} failed`);
if (failed) {
  console.log('Провалы:');
  for (const f of failures) console.log('  - ' + f);
}
process.exit(failed ? 1 : 0);
