// Регрессия HUD в фазе «Колода» (offer): после «Готово» карточка хода, запас кисти, док, инспектор
// и режим стрима должны оставаться читаемыми и в экране. Проверка на телефонах (touch) и ПК.
// Запуск: node tools/qa_hud_offer.mjs   (dev: сервер 8123; dist: QA_DIST=1 → 8124; или QA_BASE=<url>)
import { launchAndOpen } from './cdp_client.mjs';

const MODE = process.env.QA_DIST ? 'dist' : 'dev';
const BASE = process.env.QA_BASE || (MODE === 'dist' ? 'http://127.0.0.1:8124/index.html' : 'http://127.0.0.1:8123/index.html');
const ONLY = process.env.QA_ONLY ? process.env.QA_ONLY.split(',') : null;

const VIEWS = [
  { name: 'phone-360x800', w: 360, h: 800, touch: true, mobile: true },
  { name: 'phone-390x844', w: 390, h: 844, touch: true, mobile: true },
  { name: 'phone-430x932', w: 430, h: 932, touch: true, mobile: true },
  { name: 'land-844x390', w: 844, h: 390, touch: true, mobile: true, land: true },
  { name: 'desktop-1366x768', w: 1366, h: 768, touch: false, mobile: false },
  { name: 'desktop-1920x1080', w: 1920, h: 1080, touch: false, mobile: false },
].filter(v => !ONLY || ONLY.includes(v.name));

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
  const b = m.querySelector('.modal-close, .modal-x, [data-close]') || m.querySelector('.modal-foot .btn');
  if (b) b.click(); else m.remove();
  return true;
})()`;

const MEASURE_FN = `(() => {
  const rect = (sel) => {
    const e = document.querySelector(sel); if (!e) return null;
    const b = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || b.width < 1 || b.height < 1) return null;
    return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom) };
  };
  const m = window.__game && window.__game.mobile && window.__game.mobile.active;
  const dock = rect('#mobile-dock');
  let dockRows = 0, dockBtnMin = null;
  if (dock) {
    const btns = [...document.querySelectorAll('#mobile-dock .m-row .btn')].filter(e => { const b = e.getBoundingClientRect(); const cs = getComputedStyle(e); return b.width > 1 && b.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden' && !e.classList.contains('hidden'); });
    const ys = new Set(btns.map(e => Math.round(e.getBoundingClientRect().top / 10)));
    dockRows = ys.size;
    for (const e of btns) { const b = e.getBoundingClientRect(); dockBtnMin = dockBtnMin === null ? Math.min(b.width, b.height) : Math.min(dockBtnMin, b.width, b.height); }
  }
  // ландшафт: #mobile-dock — контейнер нулевой высоты, кнопки — это .m-row:not(#m-brush) в position:fixed
  const landRowEl = document.querySelector('#mobile-dock > .m-row:not(#m-brush)');
  let landRow = null, landBtns = [];
  if (landRowEl) {
    const b = landRowEl.getBoundingClientRect(); const cs = getComputedStyle(landRowEl);
    if (cs.display !== 'none' && cs.visibility !== 'hidden' && b.width > 1 && b.height > 1) landRow = { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height), right: Math.round(b.right), bottom: Math.round(b.bottom), pos: cs.position };
    landBtns = [...landRowEl.querySelectorAll('.btn')].filter(e => { const bb = e.getBoundingClientRect(); const c = getComputedStyle(e); return bb.width > 1 && bb.height > 1 && c.display !== 'none' && c.visibility !== 'hidden' && !e.classList.contains('hidden'); }).map(e => { const bb = e.getBoundingClientRect(); return { id: e.id || e.textContent.trim().slice(0, 12), x: Math.round(bb.x), y: Math.round(bb.y), w: Math.round(bb.width), h: Math.round(bb.height), right: Math.round(bb.right), bottom: Math.round(bb.bottom), top: Math.round(bb.top) }; });
  }
  const mBrushEl = document.querySelector('#mobile-dock > #m-brush');
  let mBrush = null;
  if (mBrushEl && !mBrushEl.classList.contains('hidden')) { const bb = mBrushEl.getBoundingClientRect(); const c = getComputedStyle(mBrushEl); if (c.display !== 'none' && bb.width > 1 && bb.height > 1) mBrush = { x: Math.round(bb.x), y: Math.round(bb.y), w: Math.round(bb.width), h: Math.round(bb.height), right: Math.round(bb.right), bottom: Math.round(bb.bottom) }; }
  const insp = rect('#inspector');
  const dp = rect('#dp-box');
  const dpLabels = document.querySelector('#dp-box .dp-labels');
  const dpLines = dpLabels ? Math.round(dpLabels.getBoundingClientRect().height / parseFloat(getComputedStyle(dpLabels).lineHeight || 18)) : 0;
  return {
    vw: innerWidth, vh: innerHeight, mLayout: document.documentElement.classList.contains('m-layout'), mobileActive: !!m,
    stream: document.documentElement.classList.contains('stream-mode'),
    scrollW: document.documentElement.scrollWidth,
    dp, dpLabelsH: dpLabels ? Math.round(dpLabels.getBoundingClientRect().height) : 0,
    turn: rect('#turn-box'), cardInfo: rect('#card-info'), cardName: rect('#card-name'), cardDesc: rect('#card-desc'), actions: rect('#turn-actions'),
    dock, dockRows, dockBtnMin: dockBtnMin === null ? null : Math.round(dockBtnMin),
    landRow, landBtns, mBrush,
    playBtn: rect(m ? '#m-play' : '#btn-play-card'),
    insp,
    phase: window.__game.world && window.__game.world.turn && window.__game.world.turn.phase,
    modal: !!document.querySelector('.modal-backdrop'),
    turnText: (document.getElementById('turn-box')?.innerText || '').replace(/\\s+/g, ' ').slice(0, 90),
  };
})()`;

const intersects = (a, b) => a && b && a.x < b.right && a.right > b.x && a.y < b.bottom && a.bottom > b.y;
const inside = (r, s) => !!r && r.x >= -1 && r.y >= -1 && r.right <= s.vw + 1 && r.bottom <= s.vh + 1;

function checkHud(label, s, isMobile, isLandscape) {
  const minText = isMobile ? 150 : 240;
  const maxCardH = isMobile ? 150 : 160;
  // 1) запас кисти
  ok(!!s.dp, `${label}: #dp-box видим`);
  ok(!!s.dp && s.dp.h <= 90, `${label}: #dp-box не раздут (высота ${s.dp ? s.dp.h : '—'} ≤ 90, подписи ${s.dpLabelsH}px)`);
  if (s.dp) ok(inside(s.dp, s), `${label}: #dp-box в экране (${s.dp.x},${s.dp.y} ${s.dp.w}×${s.dp.h})`);
  // 2) карточка хода
  ok(!!s.turn && inside(s.turn, s), `${label}: #turn-box видим и в экране ${s.turn ? `(${s.turn.x},${s.turn.y} ${s.turn.w}×${s.turn.h})` : ''}`);
  ok(!!s.cardInfo && s.cardInfo.w >= minText, `${label}: текст карточки #card-info широкий (${s.cardInfo ? s.cardInfo.w : 0} ≥ ${minText})`);
  ok(!!s.turn && s.turn.h <= maxCardH, `${label}: карточка хода не гигантская (высота ${s.turn ? s.turn.h : '—'} ≤ ${maxCardH})`);
  ok(!!s.cardDesc && s.cardDesc.h >= 12, `${label}: описание карточки видно (h=${s.cardDesc ? s.cardDesc.h : 0})`);
  // 3) кнопка «Разыграть карту»/«Готово»
  ok(!!s.playBtn && inside(s.playBtn, s), `${label}: кнопка хода видима и в экране ${s.playBtn ? `(${s.playBtn.x},${s.playBtn.y} ${s.playBtn.w}×${s.playBtn.h})` : ''}`);
  // 4) мобильный док
  if (isMobile && isLandscape) {
    // ландшафт: сам #mobile-dock — контейнер-подложка нулевой высоты; кнопки — .m-row:not(#m-brush) в fixed-колонке слева
    const row = s.landRow;
    ok(!!row, `${label}: строка действий .m-row видима (${row ? `${row.x},${row.y} ${row.w}×${row.h}` : '—'})`);
    ok(!!row && row.w > 40 && row.h > 120, `${label}: колонка действий не вырождена (w ${row ? row.w : 0} > 40, h ${row ? row.h : 0} > 120)`);
    ok(!!row && inside(row, s), `${label}: колонка действий в экране`);
    const btns = s.landBtns || [];
    ok(btns.length >= 2, `${label}: в колонке есть видимые кнопки (${btns.length})`);
    ok(btns.length > 0 && btns.every(b => inside(b, s)), `${label}: все кнопки колонки в экране${btns.length ? ' (' + btns.map(b => b.id + ' ' + b.w + '×' + b.h).join(', ').slice(0, 120) + ')' : ''}`);
    ok(btns.length > 0 && btns.every(b => b.h >= 44), `${label}: все кнопки колонки ≥ 44px по высоте (min ${btns.length ? Math.min(...btns.map(b => b.h)) : 0})`);
    ok(!intersects(row, s.insp), `${label}: колонка действий не пересекается с инспектором${s.insp ? ` (row ${row ? row.right : '—'}, insp ${s.insp.x})` : ' (инспектор скрыт)'}`);
    ok(!intersects(row, s.turn), `${label}: колонка действий не пересекается с карточкой хода (row ${row ? row.right : '—'}, turn ${s.turn ? s.turn.x : '—'})`);
    ok(!s.mBrush || !intersects(row, s.mBrush), `${label}: колонка действий не пересекается с кистью${s.mBrush ? ` (brush x=${s.mBrush.x})` : ' (кисть скрыта)'}`);
    const playInRow = btns.some(b => b.id === 'm-play');
    ok(playInRow || !!s.playBtn, `${label}: кнопка хода в колонке действий (${btns.map(b => b.id).join(',')})`);
    if (s.insp) ok(inside(s.insp, s), `${label}: инспектор в экране`);
  } else if (isMobile) {
    ok(!!s.dock, `${label}: #mobile-dock видим`);
    ok(!!s.dock && inside(s.dock, s), `${label}: док в экране (${s.dock ? `${s.dock.x},${s.dock.y} ${s.dock.w}×${s.dock.h}` : '—'})`);
    ok(!!s.dock && s.dockRows === 1, `${label}: кнопки дока в один ряд (рядов: ${s.dockRows})`);
    ok(!!s.dock && s.dock.h <= 84, `${label}: док не раздут (высота ${s.dock ? s.dock.h : '—'} ≤ 84)`);
    ok(s.dockBtnMin === null || s.dockBtnMin >= 44, `${label}: кнопки дока ≥ 44px (min ${s.dockBtnMin})`);
    ok(!intersects(s.insp, s.dock), `${label}: инспектор не пересекается с доком${s.insp ? ` (insp ${s.insp.y}..${s.insp.bottom}, dock ${s.dock ? s.dock.y : '—'})` : ' (инспектор скрыт)'}`);
    if (s.insp) ok(inside(s.insp, s), `${label}: инспектор в экране`);
  } else {
    ok(!s.dock, `${label}: на ПК мобильный док скрыт`);
  }
  ok(s.scrollW <= s.vw + 1, `${label}: нет горизонтальной прокрутки (${s.scrollW} ≤ ${s.vw})`);
  ok(s.phase === 'offer', `${label}: фаза «Колода»/offer (${s.phase})`);
  ok(!s.modal, `${label}: модалка не перекрывает карточку хода`);
}

async function closeModals(page) {
  for (let i = 0; i < 4; i++) {
    const had = await page.eval(CLOSE_MODAL_FN).catch(() => false);
    if (!had) break;
    await page.sleep(350);
  }
}

let port = 9395;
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
    await page.navigate(BASE + '?map=earth', { waitMs: 400 });
    await page.waitFor('window.__game && window.__game._booted && window.__game.world && window.__game.renderer', { timeoutMs: 45000 });
    await page.sleep(700);
    await closeModals(page);
    await page.sleep(400);
    // начать партию: выбрать карту в списке и создать первую нацию
    const mapClicked = await page.eval(`(() => { const first = document.querySelector('#map-list .vitem'); const menu = document.getElementById('menu'); if (!first || !menu || menu.classList.contains('hidden')) return false; first.click(); return true; })()`).catch(() => false);
    await page.sleep(700);
    const nationBtn = await page.eval(`(() => { const b = document.querySelector('.modal-foot .btn-primary'); if (!b) return false; b.click(); return true; })()`).catch(() => false);
    await page.sleep(1000);
    await closeModals(page);
    await page.sleep(300);
    const drawn = await page.eval(DRAW_FN).catch(e => 'err ' + e.message);
    await page.sleep(300);
    const pre = await page.eval(`({ phase: window.__game.world.turn.phase, firstDraw: window.__game.world.isFirstDraw(), mapClicked: ${mapClicked}, nationBtn: ${nationBtn} })`).catch(e => ({ err: e.message }));
    // нажать «Готово» (моб: #m-play, ПК: #btn-play-card)
    const played = await page.eval(`(() => { const g = window.__game; const b = (g.mobile && g.mobile.active) ? document.getElementById('m-play') : document.getElementById('btn-play-card'); if (!b) return 'no-btn'; if (b.disabled) return 'disabled'; b.click(); return 'clicked'; })()`).catch(e => 'err ' + e.message);
    await page.sleep(900);
    await closeModals(page);
    await page.sleep(500);
    console.log(`  .. setup drawn=${JSON.stringify(drawn)} pre=${JSON.stringify(pre)} played=${JSON.stringify(played)}`);

    // --- обычный вид
    const s1 = await page.eval(MEASURE_FN);
    console.log('  .. hud ' + JSON.stringify({ dp: s1.dp, turn: s1.turn, cardInfo: s1.cardInfo, dock: s1.dock, dockRows: s1.dockRows, landRow: s1.landRow, landBtns: (s1.landBtns || []).map(b => b.id + ':' + b.w + 'x' + b.h), insp: s1.insp, stream: s1.stream }));
    checkHud('offer', s1, v.mobile, !!v.land);

    // --- режим стрима вкл
    const toggled = await page.eval(`(() => { try { if (typeof window.__game.toggleStreamMode !== 'function') return 'no-toggle'; const r = window.__game.toggleStreamMode(); return 'on=' + r; } catch (e) { return 'err ' + e.message; } })()`).catch(e => 'err ' + e.message);
    await page.sleep(700);
    await closeModals(page);
    await page.sleep(300);
    const s2 = await page.eval(MEASURE_FN);
    console.log(`  .. stream ${toggled} hud ` + JSON.stringify({ dp: s2.dp, turn: s2.turn, cardInfo: s2.cardInfo, dock: s2.dock, dockRows: s2.dockRows, insp: s2.insp, stream: s2.stream }));
    ok(s2.stream === true, 'stream-mode: класс включён');
    checkHud('stream-on', s2, v.mobile, !!v.land);

    // --- режим стрима выкл
    await page.eval(`(() => { try { window.__game.toggleStreamMode(); } catch (e) {} return true; })()`).catch(() => {});
    await page.sleep(600);
    await closeModals(page);
    await page.sleep(300);
    const s3 = await page.eval(MEASURE_FN);
    ok(s3.stream === false, 'stream-mode: класс выключен обратно');
    checkHud('stream-off', s3, v.mobile, !!v.land);

    // --- ошибки консоли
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
