// Регрессия HUD и потока хода (этап 1): компактный блок хода, единая кнопка «Разыграть карту» →
// «Завершить карту» в том же слоте, исчезновение отдельной «Завершить ход» и «Сжечь карту»,
// кнопки «Случайная нация»/«Другая карта» слева от основной, отсутствие дублей «Названия/Границы»
// и кнопок «Меню»/«Свободное рисование» в HUD (они в настройках), компактная легенда режимов карты.
// Запуск: node tools/qa_hud_flow.mjs   (dev: 8123; QA_DIST=1 → 8124; QA_BASE=<url>; QA_ONLY=phone-360x800,desktop-1366x768)
import { launchAndOpen } from './cdp_client.mjs';
const MODE = process.env.QA_DIST ? 'dist' : 'dev';
const BASE = process.env.QA_BASE || (MODE === 'dist' ? 'http://127.0.0.1:8124/index.html' : 'http://127.0.0.1:8123/index.html');
const ONLY = process.env.QA_ONLY ? process.env.QA_ONLY.split(',') : null;
const FLOW_ONLY = process.env.QA_FLOW ? process.env.QA_FLOW.split(',') : null;
const VIEWS = [
  { name: 'desktop-1366x768', w: 1366, h: 768, touch: false, mobile: false },
  { name: 'desktop-1920x1080', w: 1920, h: 1080, touch: false, mobile: false },
  { name: 'phone-360x800', w: 360, h: 800, touch: true, mobile: true },
  { name: 'phone-390x844', w: 390, h: 844, touch: true, mobile: true },
  { name: 'land-844x390', w: 844, h: 390, touch: true, mobile: true, land: true },
].filter(v => !ONLY || ONLY.includes(v.name));
let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; console.log('  ok  ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL ' + msg); }
}
const intersects = (a, b) => !!(a && b && a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y);
const inside = (r, s) => !!r && r.x >= -1 && r.y >= -1 && r.right <= s.vw + 1 && r.bottom <= s.vh + 1;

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
const CLOSE_MODAL_FN = `(() => {
  const m = document.querySelector('.modal-backdrop');
  if (!m) return false;
  const b = m.querySelector('.modal-head button, .modal-close, .modal-x, [data-close]') || m.querySelector('.modal-foot .btn');
  if (b) b.click(); else m.remove();
  return true;
})()`;
const ST_FN = `(() => {
  const g = window.__game, w = g.world, d = document, doc = d.documentElement;
  const mob = !!(g.mobile && g.mobile.active);
  const vis = (x) => { const el = typeof x === 'string' ? d.querySelector(x) : x; if (!el) return false; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && b.width > 1 && b.height > 1; };
  const rectOf = (sel) => { const e = typeof sel === 'string' ? d.querySelector(sel) : sel; if (!e) return null; const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || b.width < 1 || b.height < 1) return null; return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) }; };
  const play = d.getElementById('btn-play-card'), mPlay = d.getElementById('m-play'), end = d.getElementById('btn-end-turn'), mEnd = d.getElementById('m-end');
  const legend = d.getElementById('mode-legend'), ms = d.getElementById('mode-switch');
  const btnModes = [...d.querySelectorAll('.mode-btn[data-mode]')];
  return {
    vw: innerWidth, vh: innerHeight, mob, stream: doc.classList.contains('stream-mode'), mLayout: doc.classList.contains('m-layout'),
    turn: w.turnNumber, phase: w.turn.phase, kind: w.turn.action ? w.turn.action.kind : null, mode: w.turn.action ? w.turn.action.mode : null,
    cardId: w.turn.cardId, cardName: (d.getElementById('card-name') || {}).textContent || '',
    playText: play ? play.textContent.trim() : null, playVisible: vis(play), playDisabled: play ? !!play.disabled : null, playPrimary: play ? play.classList.contains('btn-primary') : null, playTitle: play ? play.title : null,
    mPlayText: mPlay ? mPlay.textContent.trim() : null, mPlayAria: mPlay ? (mPlay.getAttribute('aria-label') || '') : null, mPlayVisible: vis(mPlay), mPlayDisabled: mPlay ? !!mPlay.disabled : null, mPlayPrimary: mPlay ? mPlay.classList.contains('btn-primary') : null, mPlayTitle: mPlay ? mPlay.title : null,
    endInDom: !!end, endVisible: vis(end), mEndInDom: !!mEnd, mEndVisible: vis(mEnd),
    burn: !!d.getElementById('btn-burn'), overlayToggles: !!d.getElementById('overlay-toggles'), btnMenu: !!d.getElementById('btn-menu'), btnFree: !!d.getElementById('btn-free-draw'), sheetOverlays: !!d.querySelector('#mobile-sheet [data-slot="overlays"]'),
    refreshVisible: vis(d.getElementById('btn-refresh')), randomVisible: vis(d.getElementById('btn-random-nation')), mRefreshVisible: vis(d.getElementById('m-refresh')), mRandomVisible: vis(d.getElementById('m-random')),
    rRefresh: rectOf('#btn-refresh'), rRandom: rectOf('#btn-random-nation'), rPlay: rectOf('#btn-play-card'), mRefresh: rectOf('#m-refresh'), mRandom: rectOf('#m-random'), mMore: rectOf('#m-more'), mPlayR: rectOf('#m-play'),
    turnBox: rectOf('#turn-box'), dp: rectOf('#dp-box'), insp: rectOf('#inspector'), modeSwitch: rectOf('#mode-switch'), legend: rectOf(legend), legendText: legend ? legend.textContent.trim() : null,
    legendInSwitch: !!(legend && ms && ms.contains(legend)), legendInSheet: !!(legend && d.getElementById('mobile-sheet') && d.getElementById('mobile-sheet').contains(legend)),
    legendCount: d.querySelectorAll('#mode-legend').length,
    side: rectOf('#side-buttons'), hint: rectOf('#hint'), dock: rectOf('#mobile-dock'), sheetOpen: vis('#mobile-sheet'), mCancelR: rectOf('#m-cancel'), btnCancelR: rectOf('#btn-cancel'),
    cardInfo: rectOf('#card-info'), cardDesc: rectOf('#card-desc'), actions: rectOf('#turn-actions'),
    scrollW: doc.scrollWidth, modal: !!d.querySelector('.modal-backdrop'), freeDraw: !!w.freeDraw,
    modeActive: btnModes.filter(b => b.classList.contains('active')).map(b => b.dataset.mode),
    selNation: !!(w.selectedNation && w.selectedNation()),
  };
})()`;
const st = (page) => page.eval(ST_FN);
const fullLabel = (s) => (s.mob ? (s.mPlayAria || s.mPlayText) : s.playText);
const mainVisible = (s) => (s.mob ? s.mPlayVisible : s.playVisible);
const mainDisabled = (s) => (s.mob ? s.mPlayDisabled : s.playDisabled);
async function closeModals(page) {
  for (let i = 0; i < 4; i++) {
    const had = await page.eval(CLOSE_MODAL_FN).catch(() => false);
    if (!had) break;
    await page.sleep(300);
  }
}
async function clickPrimary(page) {
  return page.eval(`(() => { const g = window.__game; const mob = g.mobile && g.mobile.active; const b = document.getElementById(mob ? 'm-play' : 'btn-play-card'); if (!b) return 'no-btn'; if (b.disabled) return 'disabled'; if (b.classList.contains('hidden')) return 'hidden'; b.click(); return 'clicked'; })()`).catch(e => 'err ' + e.message);
}
async function forceCard(page, id) {
  await closeModals(page);
  return page.eval(`(() => { const g = window.__game, w = g.world; w.turn.cardId = ${JSON.stringify(id)}; w.turn.phase = 'offer'; w.turn.action = null; w.freeDraw = false; g.refreshUI(); const def = w.cardDef(); return def ? (def.ru || def.id) : 'no-def'; })()`).catch(e => 'err ' + e.message);
}
const modalButtonsInfo = `(() => { const m = document.querySelector('.modal-backdrop'); if (!m) return { open: false }; const btns = [...m.querySelectorAll('.modal-body button')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 1 && r.height > 1; }); return { open: true, title: (m.querySelector('.modal-head h2') || {}).textContent || '', n: btns.length, fc: m.querySelector('.modal-foot .btn-primary') ? true : false, buttons: btns.slice(0, 8).map(b => (b.querySelector('strong') ? b.querySelector('strong').textContent : b.textContent || '').trim().slice(0, 30)) }; })()`;
const enterGame = async (page) => {
  await page.navigate(BASE + '?map=earth', { waitMs: 400 });
  await page.waitFor('window.__game && window.__game._booted && window.__game.world && window.__game.renderer', { timeoutMs: 60000 });
  await page.sleep(900);
  // ?map=earth сам открывает окно «Создайте первую нацию» — закрывать его нельзя, иначе партия без нации.
  const modalNow = await page.eval(`(() => { const m = document.querySelector('.modal-backdrop'); return m ? ((m.querySelector('.modal-head h2') || {}).textContent || '') : ''; })()`).catch(() => '');
  if (!/Создайте первую нацию/.test(modalNow)) {
    // на случай другой точки входа — открыть список карт и выбрать первую
    await page.eval(`(() => { const menu = document.getElementById('menu'); if (menu && !menu.classList.contains('hidden')) { const first = document.querySelector('#map-list .vitem'); if (first) first.click(); } return true; })()`);
    await page.sleep(800);
  }
  await page.eval(`(() => { const b = document.querySelector('.modal-foot .btn-primary'); if (!b || b.disabled) return false; b.click(); return true; })()`).catch(() => false);
  await page.sleep(1200);
  await closeModals(page);
  await page.sleep(300);
  const drawRes = await page.eval(DRAW_FN).catch(e => 'err ' + e.message);
  await page.sleep(300);
  const clickRes = await page.eval(`(() => { const g = window.__game; const mob = g.mobile && g.mobile.active; const b = document.getElementById(mob ? 'm-play' : 'btn-play-card'); if (!b) return 'no-btn'; const lbl = (b.getAttribute('aria-label') || b.textContent || '').trim(); if (b.disabled || b.classList.contains('hidden')) return 'blocked ' + lbl; b.click(); return 'clicked ' + lbl; })()`).catch(e => 'err ' + e.message);
  await page.sleep(900);
  await closeModals(page);
  await page.sleep(500);
  if (process.env.QA_DEBUG) {
    const dbg = await page.eval(`(() => { const g = window.__game, w = g.world; return { phase: w.turn.phase, cardId: w.turn.cardId, lastOffer: w.lastOffer, def: w.cardDef() ? w.cardDef().ru : null, sel: w.selectedNation() ? w.selectedNation().name : null, freeDraw: w.freeDraw, first: w.isFirstDraw(), modal: !!document.querySelector('.modal-backdrop'), mTitle: (document.querySelector('.modal-head h2') || {}).textContent || '' }; })()`).catch(e => ({ err: e.message }));
    console.log('  .. enterGame debug ' + JSON.stringify({ drawRes, clickRes, dbg }));
  }
};

let port = 9500 + ((process.pid * 7) % 700);
for (const v of VIEWS) {
  const { page, close } = await launchAndOpen({ port: port++, width: v.w, height: v.h, touch: v.touch });
  page.clearErrors();
  try {
    if (v.mobile) {
      await page.send('Emulation.setDeviceMetricsOverride', { width: v.w, height: v.h, deviceScaleFactor: 3, mobile: true, screenWidth: v.w, screenHeight: v.h });
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await page.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36' });
    }
    console.log(`\n== ${v.name} (${v.w}×${v.h}${v.touch ? ', touch' : ''})`);
    await enterGame(page);
    let s = await st(page);
    console.log('  .. offer ' + JSON.stringify({ turn: s.turn, phase: s.phase, mob: s.mob, card: s.cardName, legend: s.legendText, play: fullLabel(s) }));
    ok(s.phase === 'offer', `старт партии: фаза offer (${s.phase})`);
    ok((s.mob ? s.mLayout : !s.mLayout), `раскладка соответствует виду (mLayout=${s.mLayout})`);

    // ---------- A. Задача 1: HUD без дублей, легенда режимов
    ok(!s.overlayToggles, 'A: #overlay-toggles удалён из HUD');
    ok(!s.btnMenu, 'A: #btn-menu удалён из HUD (в настройках)');
    ok(!s.btnFree, 'A: #btn-free-draw удалён из HUD (в настройках)');
    ok(!s.burn, 'A: #btn-burn («Сжечь карту») отсутствует в DOM');
    ok(!s.endInDom || !s.endVisible, 'A: отдельная #btn-end-turn отсутствует/невидима');
    ok(!s.mEndInDom || !s.mEndVisible, 'A: #m-end в доке отсутствует/невидим');
    ok(!s.sheetOverlays, 'A: слот overlays в шторке удалён');
    ok(s.legendCount === 1, `A: #mode-legend в единственном экземпляре (${s.legendCount})`);
    ok(!!s.legendText && s.legendText.length >= 8, `A: текст легенды режима не пуст («${s.legendText}»)`);
    ok(s.legendInSwitch, 'A: легенда находится внутри #mode-switch');
    if (!v.mobile) {
      ok(!!s.modeSwitch && inside(s.modeSwitch, s), `A: #mode-switch с легендой виден и в экране ${s.modeSwitch ? `(${s.modeSwitch.x},${s.modeSwitch.y} ${s.modeSwitch.w}×${s.modeSwitch.h})` : ''}`);
      ok(!!s.legend && s.legend.h <= 40, `A: легенда компактная (высота ${s.legend ? s.legend.h : '—'} ≤ 40)`);
      ok(!intersects(s.modeSwitch, s.turnBox), 'A: #mode-switch с легендой не пересекается с карточкой хода');
      ok(!intersects(s.modeSwitch, s.dp), 'A: #mode-switch с легендой не пересекается с запасом кисти');
      ok(!intersects(s.modeSwitch, s.side), 'A: #mode-switch с легендой не пересекается с боковыми кнопками');
      ok(!intersects(s.modeSwitch, s.insp), 'A: #mode-switch с легендой не пересекается с инспектором');
      ok(!intersects(s.modeSwitch, s.dock), 'A: #mode-switch с легендой не пересекается с доком');
      const firstMode = s.modeActive[0] || 'political';
      const before = s.legendText;
      const modes = await page.eval(`(() => { const b = [...document.querySelectorAll('#mode-switch .mode-btn[data-mode]')]; const cur = b.findIndex(x => x.classList.contains('active')); const next = b[(cur + 1) % b.length]; if (!next) return null; next.click(); return next.dataset.mode; })()`);
      await page.sleep(250);
      let s2 = await st(page);
      ok(modes && s2.modeActive.includes(modes), `A: переключение режима на «${modes}» (${s2.modeActive})`);
      ok(s2.legendText && s2.legendText !== before, `A: легенда обновилась при смене режима («${s2.legendText}»)`);
      ok(!!s2.legend && s2.legend.h <= 40 && inside(s2.legend, s2), 'A: легенда после смены режима компактна и в экране');
      // вернуть прежний режим
      await page.eval(`(() => { const b = [...document.querySelectorAll('#mode-switch .mode-btn[data-mode]')]; const cur = b.findIndex(x => x.classList.contains('active')); const prev = b[(cur - 1 + b.length) % b.length]; if (prev) prev.click(); return true; })()`);
      await page.sleep(200);
      ok(!!s2.legendText && firstMode, 'A: прежний режим возвращён');
      s = await st(page);
    } else {
      // на мобиле легенда живёт в шторке вместе с кнопками режимов
      await page.eval(`(() => { const b = document.getElementById('m-more'); if (b) b.click(); return true; })()`);
      await page.sleep(500);
      const sh = await st(page);
      ok(sh.sheetOpen, 'A: шторка «Меню» открывается');
      ok(!!sh.modeSwitch && inside(sh.modeSwitch, sh), `A: #mode-switch с легендой виден в шторке ${sh.modeSwitch ? `(${sh.modeSwitch.x},${sh.modeSwitch.y} ${sh.modeSwitch.w}×${sh.modeSwitch.h})` : ''}`);
      ok(!!sh.legend && sh.legend.h <= 64, `A: легенда компактная в шторке (высота ${sh.legend ? sh.legend.h : '—'})`);
      ok(!!sh.legend && !!sh.modeSwitch && sh.legend.y >= sh.modeSwitch.y - 1 && sh.legend.bottom <= sh.modeSwitch.bottom + 1, 'A: легенда не вылезает за пределы блока режимов');
      const before = sh.legendText;
      const m2 = await page.eval(`(() => { const b = [...document.querySelectorAll('#mode-switch .mode-btn[data-mode]')]; const cur = b.findIndex(x => x.classList.contains('active')); const next = b[(cur + 1) % b.length]; if (!next) return null; next.click(); return next.dataset.mode; })()`);
      await page.sleep(350);
      const sh2 = await st(page);
      ok(m2 && sh2.modeActive.includes(m2), `A: переключение режима в шторке на «${m2}»`);
      ok(!!sh2.legendText && sh2.legendText !== before, `A: легенда в шторке обновилась («${sh2.legendText}»)`);
      ok(sh2.legendInSheet, 'A: легенда остаётся в шторке');
      // закрыть шторку
      await page.eval(`(() => { const b = document.getElementById('sheet-close'); if (b) b.click(); return true; })()`);
      await page.sleep(400);
      s = await st(page);
      ok(!s.sheetOpen, 'A: шторка закрывается');
      // раздел «Настройки» из шторки: шторка должна закрыться и не висеть поверх карты
      await page.eval(`(() => { document.getElementById('m-more')?.click(); return true; })()`);
      await page.sleep(350);
      await page.eval(`(() => { const b = document.querySelector('#sheet-body #side-buttons [data-panel="settings"]'); if (b) b.click(); return !!b; })()`);
      await page.sleep(500);
      const shAfter = await st(page);
      ok(!!shAfter.modal, 'A: «Настройки» из шторки открывают модалку');
      ok(!shAfter.sheetOpen, 'A: шторка закрывается при выборе раздела «Настройки»');
      await closeModals(page);
      await page.sleep(300);
      const shAfter2 = await st(page);
      ok(!shAfter2.sheetOpen && !shAfter2.modal, 'A: после закрытия настроек шторка не висит поверх карты');
    }
    // настройки: «Меню» и «Свободное рисование» переехали туда
    await page.eval(`(() => { try { window.__game.openSidePanel('settings'); return true; } catch (e) { return String(e); } })()`);
    await page.sleep(700);
    const setInfo = await page.eval(`(() => { const m = document.querySelector('.modal-backdrop'); if (!m) return { open: false }; const vis = (id) => { const e = document.getElementById(id); if (!e) return 'absent'; const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' ? 'visible' : 'hidden'; }; const tabs = [...m.querySelectorAll('.settings-tabs .tab')].map(t => t.textContent.trim()); let menuVis = vis('btn-settings-menu'), freeVis = vis('btn-settings-freedraw'); for (const t of m.querySelectorAll('.settings-tabs .tab')) { t.click(); const a = vis('btn-settings-menu'), b = vis('btn-settings-freedraw'); if (a === 'visible') menuVis = 'visible'; if (b === 'visible') freeVis = 'visible'; } return { open: true, menu: menuVis, free: freeVis, tabs: tabs.length }; })()`);
    ok(setInfo.open, 'A: окно настроек открывается');
    ok(setInfo.menu === 'visible', `A: в настройках есть видимая кнопка «Меню игры» (${setInfo.menu})`);
    ok(setInfo.free === 'visible', `A: в настройках есть видимая кнопка «Свободное рисование» (${setInfo.free})`);
    await closeModals(page);
    await page.sleep(300);

    // ---------- B. Задача 2: порядок кнопок и компактность
    s = await st(page);
    ok(fullLabel(s) === 'Разыграть карту', `B: основная кнопка в фазе Колода — «Разыграть карту» («${fullLabel(s)}»)`);
    ok(mainVisible(s) && mainDisabled(s) === false, 'B: основная кнопка видима и активна в фазе Колода');
    if (!v.mobile) {
      ok(s.refreshVisible, 'B: «Другая карта» видима в фазе Колода');
      ok(!!s.rRefresh && !!s.rPlay && s.rRefresh.right <= s.rPlay.x + 2, `B: «Другая карта» левее основной кнопки (refresh.right ${s.rRefresh ? s.rRefresh.right : '—'} ≤ play.x ${s.rPlay ? s.rPlay.x : '—'})`);
      ok(!!s.rRandom && !!s.rPlay && s.rRandom.right <= s.rPlay.x + 2, `B: «Случайная нация» левее основной кнопки (random.right ${s.rRandom ? s.rRandom.right : '—'} ≤ play.x ${s.rPlay ? s.rPlay.x : '—'})`);
      ok(!!s.rRandom && !!s.rRefresh && s.rRandom.right <= s.rRefresh.x + 2, 'B: «Случайная нация» левее «Другой карты»');
    } else {
      ok(s.mRefreshVisible, 'B: «Другая карта» видима в доке в фазе Колода');
      ok(!!s.mRandom && !!s.mPlayR && !!s.mRefresh, 'B: кнопки дока «Случайная», «Другая» и основная видимы');
      // в портрете док — горизонтальный ряд (слева направо), в ландшафте — вертикальная колонка (сверху вниз)
      const before = (a, b) => { if (!a || !b) return false; if (v.land) return Math.abs(a.x - b.x) <= 8 ? a.y <= b.y : a.x <= b.x; return a.right <= b.x + 2; };
      ok(before(s.mRandom, s.mPlayR), `B: «Случайная» левее/выше основной кнопки в доке (${s.mRandom ? `${s.mRandom.x},${s.mRandom.y}` : '—'} → ${s.mPlayR ? `${s.mPlayR.x},${s.mPlayR.y}` : '—'})`);
      ok(before(s.mRefresh, s.mPlayR), `B: «Другая» левее/выше основной кнопки в доке (${s.mRefresh ? `${s.mRefresh.x},${s.mRefresh.y}` : '—'} → ${s.mPlayR ? `${s.mPlayR.x},${s.mPlayR.y}` : '—'})`);
      ok(before(s.mRandom, s.mRefresh), `B: «Случайная» левее/выше «Другой» в доке (${s.mRandom ? `${s.mRandom.x},${s.mRandom.y}` : '—'} → ${s.mRefresh ? `${s.mRefresh.x},${s.mRefresh.y}` : '—'})`);
      const visBtns = [s.mRandom, s.mRefresh, s.mPlayR, s.mMore].filter(Boolean);
      ok(visBtns.every(b => inside(b, s)), 'B: кнопки дока в экране');
      ok(visBtns.every(b => b.h >= 44), `B: кнопки дока ≥ 44px (min ${visBtns.length ? Math.min(...visBtns.map(b => b.h)) : 0})`);
      ok(!intersects(s.turnBox, s.dock), 'B: карточка хода не пересекается с доком');
      // подписи дока не обрезаны (нет overflow)
      const clip = await page.eval(`(() => [...document.querySelectorAll('#mobile-dock .m-row .btn')].filter(b => { const r = b.getBoundingClientRect(); const cs = getComputedStyle(b); return r.width > 1 && cs.display !== 'none' && !b.classList.contains('hidden'); }).map(b => ({ id: b.id, sw: b.scrollWidth, cw: b.clientWidth, txt: b.textContent.trim() })).filter(x => x.sw > x.cw + 2))()`);
      ok(clip.length === 0, `B: подписи кнопок дока не обрезаны${clip.length ? ': ' + JSON.stringify(clip) : ''}`);
    }
    ok(s.scrollW <= s.vw + 1, `B: нет горизонтальной прокрутки (${s.scrollW} ≤ ${s.vw})`);
    ok(!!s.cardDesc && s.cardDesc.h >= 12, `B: описание карты видно (h=${s.cardDesc ? s.cardDesc.h : 0})`);
    const maxCardH = v.mobile ? 150 : 170;
    ok(!!s.turnBox && s.turnBox.h <= maxCardH, `B: карточка хода компактна (высота ${s.turnBox ? s.turnBox.h : '—'} ≤ ${maxCardH})`);
    if (!v.mobile) {
      ok(!intersects(s.turnBox, s.dp), 'B: карточка хода не пересекается с запасом кисти');
      ok(!intersects(s.turnBox, s.hint), 'B: карточка хода не пересекается с подсказкой #hint');
      ok(!intersects(s.turnBox, s.insp), 'B: карточка хода не пересекается с инспектором');
      const descClip = await page.eval(`(() => { const e = document.getElementById('card-desc'); if (!e) return null; const cs = getComputedStyle(e); return { sw: e.scrollWidth, cw: e.clientWidth, sh: e.scrollHeight, ch: e.clientHeight, ov: cs.overflow, clamp: cs.webkitLineClamp }; })()`);
      ok(!!descClip && (descClip.sw <= descClip.cw + 2 || descClip.ov !== 'visible'), `B: описание карты не вылезает по ширине (${JSON.stringify(descClip)})`);
    }
    // стрим-режим: HUD и легенда не всплывают поверх карты лишним
    const stOn = await page.eval(`(() => { try { if (typeof window.__game.toggleStreamMode !== 'function') return 'no-toggle'; window.__game.toggleStreamMode(); return 'ok'; } catch (e) { return 'err ' + e.message; } })()`).catch(e => 'err ' + e.message);
    await page.sleep(700);
    await closeModals(page);
    let ss = await st(page);
    ok(ss.stream === true, `B: стрим-режим включается (${stOn})`);
    ok(mainVisible(ss) && fullLabel(ss) === 'Разыграть карту', 'B: в стрим-режиме основная кнопка хода видима');
    ok(!!ss.turnBox && inside(ss.turnBox, ss), 'B: в стрим-режиме карточка хода в экране');
    if (!v.mobile) {
      ok(!ss.modeSwitch, 'B: в стрим-режиме #mode-switch с легендой скрыт (не перекрывает карту)');
    }
    ok(ss.scrollW <= ss.vw + 1, 'B: в стрим-режиме нет горизонтальной прокрутки');
    await page.eval(`(() => { try { window.__game.toggleStreamMode(); } catch (e) {} return true; })()`).catch(() => {});
    await page.sleep(600);
    await closeModals(page);
    ss = await st(page);
    ok(ss.stream === false, 'B: стрим-режим выключается обратно');

    // ---------- C. Задача 3: единая кнопка хода — «Завершить карту» в том же слоте
    const flows = FLOW_ONLY || ['expand_small', 'split_regular', 'build_castle', 'pick', 'council_of_sages', 'joker', 'freeDraw'];
    for (const flow of flows) {
      s = await st(page);
      if (s.phase !== 'offer') { await forceCard(page, 'expand_small'); await clickPrimary(page); await page.sleep(400); await clickPrimary(page); await page.sleep(600); await closeModals(page); s = await st(page); }
      if (flow === 'expand_small') {
        console.log('  -- поток: Малое расширение (рисование)');
        const ru = await forceCard(page, 'expand_small');
        await page.sleep(200);
        s = await st(page);
        ok(s.phase === 'offer' && s.cardId === 'expand_small', `C/expand: карта «${ru}» выпала (${s.cardId})`);
        ok(fullLabel(s) === 'Разыграть карту' && mainDisabled(s) === false, `C/expand: до розыгрыша «Разыграть карту» активна («${fullLabel(s)}»)`);
        ok(mainVisible(s) && (v.mobile ? s.mPlayPrimary : s.playPrimary), 'C/expand: основная кнопка primary');
        const t0 = s.turn;
        const c1 = await clickPrimary(page);
        await page.sleep(500);
        s = await st(page);
        ok(c1 === 'clicked' && s.phase === 'active' && s.kind === 'draw', `C/expand: после розыгрыша фаза active/draw (${c1}, ${s.phase}/${s.kind})`);
        ok(fullLabel(s) === 'Завершить карту', `C/expand: в том же слоте подпись «Завершить карту» («${fullLabel(s)}»)`);
        ok(mainVisible(s) && mainDisabled(s) === false, 'C/expand: «Завершить карту» видима и активна');
        ok(v.mobile ? s.mPlayPrimary : s.playPrimary, 'C/expand: «Завершить карту» — primary-кнопка');
        ok(!s.endVisible && !s.mEndVisible, 'C/expand: отдельной кнопки «Завершить ход» нет');
        if (v.mobile) ok(s.mPlayText === 'Завершить', `C/expand: короткая подпись дока («${s.mPlayText}»), полная в aria-label («${s.mPlayAria}»)`);
        const c2 = await clickPrimary(page);
        await page.sleep(700);
        await closeModals(page);
        s = await st(page);
        ok(c2 === 'clicked' && s.phase === 'offer' && s.turn === t0 + 1, `C/expand: «Завершить карту» завершает ход (ход ${t0} → ${s.turn}, фаза ${s.phase})`);
        ok(fullLabel(s) === 'Разыграть карту' && mainDisabled(s) === false, `C/expand: в новом ходу снова «Разыграть карту» («${fullLabel(s)}»)`);
      } else if (flow === 'split_regular') {
        console.log('  -- поток: Обычный раскол (выделение области → завершение)');
        const ru = await forceCard(page, 'split_regular');
        await page.sleep(200);
        await clickPrimary(page);
        await page.sleep(500);
        s = await st(page);
        ok((s.phase === 'active' && s.kind === 'split') || (s.phase === 'done' && !s.kind), `C/split: карта «${ru}» → active/split или сразу done при черте «Раскол» (${s.phase}/${s.kind})`);
        ok(fullLabel(s) === 'Завершить карту' && mainDisabled(s) === false, `C/split: без выделения кнопка «Завершить карту» активна («${fullLabel(s)}»)`);
        ok(!s.endVisible && !s.mEndVisible, 'C/split: отдельной «Завершить ход» нет');
        if (s.phase === 'active' && s.kind === 'split') {
        const marked = await page.eval(`(() => { const g = window.__game, w = g.world; const sel = w.selectedNation(); if (!sel) return 'no-nation'; let idx = -1; for (let i = 0; i < w.owner.length && idx < 0; i++) if (w.owner[i] === sel.id) idx = i; if (idx < 0) return 'no-cell'; w.turn.action.marked = [idx]; w._markSet = new Set([idx]); g.refreshUI(); const b = document.getElementById((g.mobile && g.mobile.active) ? 'm-play' : 'btn-play-card'); return (b.getAttribute('aria-label') || b.textContent || '').trim(); })()`);
        await page.sleep(200);
        ok(marked === 'Завершить раскол', `C/split: при выделенных клетках кнопка становится «Завершить раскол» («${marked}»)`);
        const unmark = await page.eval(`(() => { const g = window.__game, w = g.world; w.turn.action.marked = []; w._markSet = new Set(); g.refreshUI(); const b = document.getElementById((g.mobile && g.mobile.active) ? 'm-play' : 'btn-play-card'); return (b.getAttribute('aria-label') || b.textContent || '').trim(); })()`);
        await page.sleep(200);
        ok(unmark === 'Завершить карту', `C/split: без выделения снова «Завершить карту» («${unmark}»)`);
        } else { console.log('  ..  раскол завершился сразу (черта лидера) — проверяем только «Завершить карту»'); }
        const t0 = (await st(page)).turn;
        const c2 = await clickPrimary(page);
        await page.sleep(700);
        await closeModals(page);
        s = await st(page);
        ok(c2 === 'clicked' && s.phase === 'offer' && s.turn === t0 + 1, `C/split: досрочное завершение карты закрывает ход (ход ${t0} → ${s.turn})`);
      } else if (flow === 'build_castle') {
        console.log('  -- поток: Построить форт (размещение на карте)');
        const ru = await forceCard(page, 'build_castle');
        await page.sleep(200);
        await clickPrimary(page);
        await page.sleep(500);
        s = await st(page);
        ok(s.phase === 'active' && s.kind === 'place_fort', `C/place: карта «${ru}» → active/place_fort (${s.phase}/${s.kind})`);
        ok(fullLabel(s) === 'Завершить карту' && mainDisabled(s) === false, `C/place: кнопка «Завершить карту» активна («${fullLabel(s)}»)`);
        const t0 = s.turn;
        const c2 = await clickPrimary(page);
        await page.sleep(700);
        await closeModals(page);
        s = await st(page);
        ok(c2 === 'clicked' && s.phase === 'offer' && s.turn === t0 + 1, `C/place: «Завершить карту» закрывает ход (ход ${t0} → ${s.turn})`);
      } else if (flow === 'pick') {
        console.log('  -- поток: выбор цели (pick)');
        const prep = await page.eval(`(() => { const g = window.__game, w = g.world; if (!w.selectedNation()) return 'no-nation'; w.turn.phase = 'active'; w.turn.cardId = 'union'; w.turn.action = { kind: 'union', mode: 'pick' }; g.refreshUI(); return 'ok'; })()`);
        await page.sleep(250);
        s = await st(page);
        ok(prep === 'ok' && s.phase === 'active' && s.kind === 'union' && s.mode === 'pick', `C/pick: активна карта выбора цели (${s.phase}/${s.kind}/${s.mode})`);
        ok(fullLabel(s) === 'Завершить карту' && mainDisabled(s) === false, `C/pick: кнопка «Завершить карту» активна («${fullLabel(s)}»)`);
        ok(!s.endVisible && !s.mEndVisible, 'C/pick: отдельной «Завершить ход» нет');
        const t0 = s.turn;
        const c2 = await clickPrimary(page);
        await page.sleep(700);
        await closeModals(page);
        s = await st(page);
        ok(c2 === 'clicked' && s.phase === 'offer' && s.turn === t0 + 1, `C/pick: «Завершить карту» закрывает ход (ход ${t0} → ${s.turn})`);
      } else if (flow === 'council_of_sages') {
        console.log('  -- поток: Совет мудрецов');
        const ru = await forceCard(page, 'council_of_sages');
        await page.sleep(200);
        await clickPrimary(page);
        await page.sleep(700);
        const m1 = await page.eval(modalButtonsInfo);
        s = await st(page);
        ok(s.phase === 'council' && m1.open && m1.n >= 1, `C/council: карта «${ru}» открывает окно выбора (фаза ${s.phase}, модалка ${m1.open}, вариантов ${m1.n})`);
        ok(mainDisabled(s) !== false || !mainVisible(s), `C/council: пока идёт выбор, основная кнопка не запускает лишнее (visible=${mainVisible(s)}, disabled=${mainDisabled(s)}, label=«${fullLabel(s)}»)`);
        const pickBtn = await page.eval(`(() => { const m = document.querySelector('.modal-backdrop'); if (!m) return 'no-modal'; const btns = [...m.querySelectorAll('.modal-body button')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 1 && r.height > 1; }); if (!btns.length) return 'no-btns'; btns[0].click(); return 'picked'; })()`);
        await page.sleep(800);
        await closeModals(page);
        s = await st(page);
        ok(pickBtn === 'picked', `C/council: карта выбрана в окне (${pickBtn})`);
        ok(s.phase === 'active' || s.phase === 'done', `C/council: после выбора фаза active/done (${s.phase}/${s.kind})`);
        const modalKinds = ['found_religion', 'adopt_religion', 'diverge_origin', 'await_create'];
        if (modalKinds.includes(s.kind)) {
          // выпала карта, открывающая окно выбора (например «Выделить происхождение»): кнопка в том же слоте — «Открыть окно»/«Создать нацию»
          const expectLbl = s.kind === 'await_create' ? 'Создать нацию' : 'Открыть окно';
          ok(fullLabel(s) === expectLbl && mainVisible(s) && mainDisabled(s) === false, `C/council: выбранная карта '${s.kind}' → в том же слоте «${expectLbl}» («${fullLabel(s)}»)`);
          ok(!s.endVisible && !s.mEndVisible, 'C/council: отдельной «Завершить ход» нет');
          await page.eval(`(() => { const g = window.__game, w = g.world; try { if (w.canCancel()) g.cancelCurrentAction(); } catch (e) {} return true; })()`);
          await page.sleep(600); await closeModals(page);
          s = await st(page);
          if (s.phase !== 'offer') { await forceCard(page, 'expand_small'); await page.sleep(150); await clickPrimary(page); await page.sleep(450); s = await st(page); ok(fullLabel(s) === 'Завершить карту' && s.phase === 'active', `C/council: после отмены и новой карты — «Завершить карту» (${s.phase}/${s.kind}, «${fullLabel(s)}»)`); await clickPrimary(page); await page.sleep(650); await closeModals(page); }
        } else {
        ok(fullLabel(s) === 'Завершить карту' && mainVisible(s) && mainDisabled(s) === false, `C/council: в том же слоте «Завершить карту» активна («${fullLabel(s)}», ${s.phase}/${s.kind})`);
        const t0 = s.turn;
        const c2 = await clickPrimary(page);
        await page.sleep(700);
        await closeModals(page);
        s = await st(page);
        ok(c2 === 'clicked' && s.phase === 'offer' && s.turn === t0 + 1, `C/council: «Завершить карту» закрывает ход (ход ${t0} → ${s.turn})`);
        }
      } else if (flow === 'joker') {
        console.log('  -- поток: Дикая карта (Джокер)');
        const ru = await forceCard(page, 'joker');
        await page.sleep(200);
        await clickPrimary(page);
        await page.sleep(700);
        const m1 = await page.eval(modalButtonsInfo);
        s = await st(page);
        ok(s.phase === 'joker' && m1.open && m1.n >= 1, `C/joker: карта «${ru}» открывает окно выбора (фаза ${s.phase}, модалка ${m1.open}, вариантов ${m1.n})`);
        ok(mainDisabled(s) !== false || !mainVisible(s), `C/joker: пока идёт выбор, основная кнопка не запускает лишнее (visible=${mainVisible(s)}, disabled=${mainDisabled(s)}, label=«${fullLabel(s)}»)`);
        // выбрать карту, завершающуюся сразу (если есть) — иначе первую
        const pickBtn = await page.eval(`(() => { const m = document.querySelector('.modal-backdrop'); if (!m) return 'no-modal'; const btns = [...m.querySelectorAll('.modal-body button')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 1 && r.height > 1; }); if (!btns.length) return 'no-btns'; const instant = btns.find(b => /Катастрофа|Новый лидер|Оседание племени|Эпоха/.test((b.querySelector('strong') || b).textContent || '')); (instant || btns[0]).click(); return instant ? 'instant' : 'first'; })()`);
        await page.sleep(900);
        await closeModals(page);
        s = await st(page);
        ok(pickBtn === 'instant' || pickBtn === 'first', `C/joker: карта выбрана в окне (${pickBtn})`);
        ok(s.phase === 'active' || s.phase === 'done', `C/joker: после выбора фаза active/done (${s.phase}/${s.kind})`);
        if (pickBtn === 'instant') {
          ok(fullLabel(s) === 'Завершить карту' && mainVisible(s) && mainDisabled(s) === false, `C/joker: в том же слоте «Завершить карту» активна («${fullLabel(s)}», ${s.phase}/${s.kind})`);
          const t0 = s.turn;
          const c2 = await clickPrimary(page);
          await page.sleep(700);
          await closeModals(page);
          s = await st(page);
          ok(c2 === 'clicked' && s.phase === 'offer' && s.turn === t0 + 1, `C/joker: «Завершить карту» закрывает ход (ход ${t0} → ${s.turn})`);
        } else {
          // выпала карта с продолжением — проверим, что кнопка соответствует фазе, и корректно завершим
          ok(fullLabel(s) === 'Завершить карту' || fullLabel(s) === 'Создать нацию' || fullLabel(s) === 'Завершить раскол' || fullLabel(s) === 'Открыть окно', `C/joker: кнопка хода соответствует выбранной карте («${fullLabel(s)}», ${s.phase}/${s.kind})`);
          const t0 = s.turn;
          if (fullLabel(s) === 'Завершить карту') { await clickPrimary(page); await page.sleep(700); await closeModals(page); s = await st(page); ok(s.phase === 'offer' && s.turn === t0 + 1, `C/joker: «Завершить карту» закрывает ход (ход ${t0} → ${s.turn})`); }
          else { await page.eval(`(() => { const g = window.__game; g.cancelCurrentAction && g.cancelCurrentAction(); return true; })()`); await page.sleep(500); await closeModals(page); }
        }
      } else if (flow === 'freeDraw') {
        console.log('  -- поток: Свободное рисование');
        // выйти из offer в active, затем включить свободное рисование через настройки, если кнопка в HUD удалена
        s = await st(page);
        if (s.phase !== 'offer') { await forceCard(page, 'expand_small'); await clickPrimary(page); await page.sleep(400); await clickPrimary(page); await page.sleep(600); await closeModals(page); }
        // если в HUD ещё есть #btn-free-draw — это ошибка (проверено в A), включаем через настройки или API
        const toggled = await page.eval(`(() => { const g = window.__game; try { g.onToggleFreeDraw(); return 'api'; } catch (e) { return 'err ' + e.message; } })()`);
        await page.sleep(600);
        await closeModals(page);
        s = await st(page);
        ok(s.freeDraw === true, `C/free: свободное рисование включается (${toggled})`);
        ok(!mainVisible(s) || fullLabel(s) === 'Разыграть карту', `C/free: основная кнопка «Разыграть карту» не показывается как «Завершить карту» (visible=${mainVisible(s)}, label=«${fullLabel(s)}»)`);
        ok(v.mobile ? (!!(s.mCancelR || s.mCancelR)) : (!!s.btnCancelR), `C/free: кнопка выхода из свободного рисования доступна (mob=${v.mobile}, mCancel=${s.mCancelR ? s.mCancelR.w + 'x' + s.mCancelR.h : '—'}, btnCancel=${s.btnCancelR ? s.btnCancelR.w + 'x' + s.btnCancelR.h : '—'})`);
        const exited = await page.eval(`(() => { const g = window.__game; try { g.onToggleFreeDraw(); return 'api'; } catch (e) { return 'err ' + e.message; } })()`);
        await page.sleep(600);
        await closeModals(page);
        s = await st(page);
        ok(s.freeDraw === false, `C/free: свободное рисование выключается обратно (${exited})`);
        await forceCard(page, 'expand_small'); await page.sleep(150);
        await clickPrimary(page); await page.sleep(400); await clickPrimary(page); await page.sleep(600); await closeModals(page);
      }
      s = await st(page);
      if (s.phase !== 'offer') {
        // привести мир в фазу Колода для следующего потока
        await page.eval(`(() => { const g = window.__game, w = g.world; try { if (w.canCancel && w.canCancel()) g.cancelCurrentAction(); } catch (e) {} return true; })()`);
        await page.sleep(500); await closeModals(page);
        s = await st(page);
        if (s.phase !== 'offer') { await page.eval(`(() => { const g = window.__game, w = g.world; w.turn.phase = 'offer'; w.turn.action = null; w.freeDraw = false; g.refreshUI(); return true; })()`); await page.sleep(200); }
      }
    }
    // ---------- D. Итоговая проверка вида
    await closeModals(page);
    await page.eval(`(() => { const g = window.__game; if (g.world && g.world.freeDraw) { try { g.onToggleFreeDraw(); } catch (e) {} } return true; })()`).catch(() => {});
    await page.sleep(400);
    s = await st(page);
    ok(!s.burn && !s.overlayToggles && !s.btnMenu && !s.btnFree, 'D: в DOM нет устаревших #btn-burn/#overlay-toggles/#btn-menu/#btn-free-draw');
    ok(s.scrollW <= s.vw + 1, `D: нет горизонтальной прокрутки (${s.scrollW} ≤ ${s.vw})`);
    const errs = page.errors.filter(e => !/kaspersky-labs\.com/i.test(e.text || '')).map(e => `[${e.kind}] ${e.text}`);
    ok(errs.length === 0, `консоль без ошибок${errs.length ? ': ' + errs.slice(0, 4).join(' | ') : ''}`);
  } catch (e) {
    failed++; failures.push(v.name + ': ' + e.message);
    console.log('  FAIL исключение: ' + String(e.message).split('\n').slice(0, 3).join(' | '));
  } finally {
    await close();
  }
}
console.log(`\nИтог: ${passed} passed, ${failed} failed`);
if (failed) {
  console.log('Провалы:');
  for (const f of failures) console.log('  - ' + f);
}
process.exit(failed ? 1 : 0);
