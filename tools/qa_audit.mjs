// Многозадачный аудит адаптивности: набор разрешений (телефоны портрет/ландшафт, десктоп),
// меню, игровой HUD, шторка «Меню», инспектор, модалка.
// Запуск: node tools/qa_audit.mjs [baseUrl] [outDir]  (по умолчанию http://127.0.0.1:8123/index.html)
// QA_AUDIT_SHOTS=1 — сохранять скриншоты в outDir.
import fs from 'node:fs';
import path from 'node:path';
import { launchAndOpen } from './cdp_client.mjs';

const BASE = process.argv[2] || process.env.QA_BASE || 'http://127.0.0.1:8123/index.html';
const OUT = process.argv[3] || process.env.QA_OUT || '';
const SHOTS = !!process.env.QA_AUDIT_SHOTS && !!OUT;
if (OUT) fs.mkdirSync(OUT, { recursive: true });

const VIEWS = [
  // мобильные, портрет
  { name: 'm360x800', w: 360, h: 800, touch: true },
  { name: 'm375x812', w: 375, h: 812, touch: true },
  { name: 'm390x844', w: 390, h: 844, touch: true },
  { name: 'm412x915', w: 412, h: 915, touch: true },
  { name: 'm430x932', w: 430, h: 932, touch: true },
  // мобильные, ландшафт
  { name: 'l800x360', w: 800, h: 360, touch: true },
  { name: 'l844x390', w: 844, h: 390, touch: true },
  { name: 'l915x412', w: 915, h: 412, touch: true },
  { name: 'l932x430', w: 932, h: 430, touch: true },
  // десктоп
  { name: 'd1280x720', w: 1280, h: 720 },
  { name: 'd1366x768', w: 1366, h: 768 },
  { name: 'd1440x900', w: 1440, h: 900 },
  { name: 'd1920x1080', w: 1920, h: 1080 },
  { name: 'd2560x1440', w: 2560, h: 1440 },
  // маленькое окно десктопа
  { name: 'd1024x600', w: 1024, h: 600 },
  { name: 'd760x700', w: 760, h: 700 },
];

// Снимок видимых интерактивных элементов и вылезающих за экран узлов.
function snap() {
  const vw = window.innerWidth, vh = window.innerHeight;
  const visible = (el) => {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    if (r.bottom <= 0 || r.right <= 0 || r.top >= vh || r.left >= vw) return false;
    return true;
  };
  const out = { vw, vh, scrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth, smallBtns: [], offscreen: [], tinyText: [] };
  const sel = 'button, [role="button"], .tab, .mode-btn, input[type="range"], .vitem, .menu-tabs .tab';
  const skip = (el) => { if (el.closest('#loading-screen, #toasts, #tooltip')) return true; for (let a = el; a && a !== document.body; a = a.parentElement) { if (a.classList && a.classList.contains('hidden')) return true; const cs = getComputedStyle(a); if (cs.display === 'none' || cs.visibility === 'hidden') return true; } return false; };
  for (const el of document.querySelectorAll(sel)) {
    if (!visible(el) || skip(el)) continue;
    let r = el.getBoundingClientRect();
    const isRange = el.matches('input[type="range"]');
    // для range берём фактическую область ползунка
    if (isRange) { r = { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; }
    const label = (el.id ? '#' + el.id : (el.getAttribute('data-mode') ? '[data-mode=' + el.getAttribute('data-mode') + ']' : (el.getAttribute('data-tab') ? '[data-tab=' + el.getAttribute('data-tab') + ']' : ''))) + ' "' + (el.textContent || '').trim().slice(0, 24) + '"';
    if (el.matches('button, .tab, .mode-btn, .vitem')) {
      // для .vitem важна высота строки; для кнопок — обе стороны
      if (r.height < 43.5 || (el.matches('button') && r.width < 43.5)) out.smallBtns.push(label + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    }
    const scroller = (() => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const cs = getComputedStyle(a); if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') return a; } return null; })();
    const horiz = r.left < -1 || r.right > vw + 1;
    const vert = (r.top < -1 || r.bottom > vh + 1) && !scroller;
    if (horiz || vert) out.offscreen.push(label + ' ' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  const mem = out.smallBtns.map((s) => s.split(' ')[0]);
  out.smallBtns = Array.from(new Set(out.smallBtns));
  // горизонтальное переполнение внутренних контейнеров верхнего уровня
  out.overflows = [];
  for (const el of document.querySelectorAll('#app > *, header > *, #mobile-dock, #mobile-sheet, #mobile-dock > *, #mobile-sheet > *, .sheet-sec, .sheet-slot > *, #inspector, #mode-switch, #overlay-toggles, #side-buttons, #topbar > *, .menu-card, .menu-card *')) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 || r.left < -1) out.overflows.push((el.id ? '#' + el.id : el.className || el.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
  }
  out.overflows = Array.from(new Set(out.overflows)).slice(0, 8);
  return out;
}

let totalOk = 0, totalFail = 0;
const failedViews = [];
let curView = { ok: 0, fail: 0 }; // счётчики текущей попытки вида (вид может быть повторён при отказе dev-сервера)
function check(cond, msg, bucket) {
  if (cond) { curView.ok++; } else { curView.fail++; bucket.push(msg); }
}

const results = [];
let port = 9390;

// Устойчивость к флейкам dev-сервера. `python -m http.server` слушает с backlog = 5
// (socketserver.TCPServer.request_queue_size), поэтому при параллельной загрузке модулей, карт и
// превью часть запросов получает ERR_CONNECTION_REFUSED — это отказ сервера, а не ошибка игры.
// Если страница не догрузилась или в консоли есть ТОЛЬКО такие сетевые ошибки, повторяем загрузку
// страницы (до 2 повторов с паузой). Ошибки игры (исключения, console.error, http 4xx/5xx) не
// прощаются и не скрываются; проверяемые свойства и сами проверки не меняются.
const CONN_ERR_RE = /net::ERR_(CONNECTION_REFUSED|CONNECTION_RESET|CONNECTION_CLOSED|CONNECTION_FAILED|EMPTY_RESPONSE|SOCKET_NOT_CONNECTED|NAME_NOT_RESOLVED)|ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE/i;
const isConnErr = (e) => CONN_ERR_RE.test((e.kind || '') + ' ' + (e.text || ''));
async function waitBooted(page, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    let st = null;
    try { st = await page.eval('(() => ({ booted: !!(window.__game && window.__game._booted), hasGame: !!window.__game }))()'); } catch { /* документ ещё перезагружается */ }
    if (st && st.booted) return true;
    // main.js не загрузился из-за отказа соединения — не ждём таймаут впустую.
    if (st && !st.hasGame && page.errors.some(isConnErr)) return false;
    await page.sleep(150);
  }
  return false;
}
async function loadGame(page, url, { attempts = 3 } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const errBefore = page.errors.length;
    let booted = false, failErr = null;
    try {
      await page.navigate(url, { waitMs: 250 });
      booted = await waitBooted(page, attempt === 1 ? 25000 : 45000);
      if (!booted) failErr = new Error('waitFor timeout: window.__game && window.__game._booted');
    } catch (e) {
      failErr = e;
    }
    const added = page.errors.slice(errBefore);
    const connOnly = added.length > 0 && added.every(isConnErr);
    const canRetry = added.length === 0 || connOnly;
    if (booted && !failErr) {
      if (connOnly && attempt < attempts) { lastErr = new Error('transient connection errors при загрузке: ' + added.length); page.clearErrors(); await page.sleep(attempt * 600); continue; }
      return { attempts: attempt };
    }
    lastErr = failErr || new Error('игра не загрузилась');
    if (attempt < attempts && canRetry && (connOnly || added.length === 0)) {
      page.clearErrors();
      await page.sleep(attempt * 700);
      continue;
    }
    throw lastErr;
  }
  throw lastErr || new Error('игра не загрузилась');
}
const ONLY = (process.env.QA_AUDIT_ONLY || "").split(",").filter(Boolean);
for (const v of VIEWS) {
  if (ONLY.length && !ONLY.includes(v.name)) continue;
  // Вид целиком повторяется (новый Chrome), только если в ходе попытки в консоли/сети были отказы
  // соединения dev-сервера (см. CONN_ERR_RE) и при этом есть провалы. Ошибки игры без отказов
  // соединения ретрай не вызывают и фиксируются как есть.
  let bucket = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
  bucket = [];
  curView = { ok: 0, fail: 0 };
  const { page, close } = await launchAndOpen({ port: port++, width: v.w, height: v.h, touch: !!v.touch });
  let connErrInView = false;
  try {
    if (v.touch) {
      await page.send('Emulation.setDeviceMetricsOverride', { width: v.w, height: v.h, deviceScaleFactor: 2, mobile: true, screenWidth: v.w, screenHeight: v.h });
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await page.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36' });
    } else {
      await page.send('Emulation.setDeviceMetricsOverride', { width: v.w, height: v.h, deviceScaleFactor: 1, mobile: false, screenWidth: v.w, screenHeight: v.h });
    }
    const shot = async (n) => { if (SHOTS) { try { await page.screenshot(path.join(OUT, `${v.name}-${n}.png`)); } catch {} } };
    const boot = await loadGame(page, BASE + '?map=earth&quick=1');
    if (boot.attempts > 1) console.log(`    (загрузка страницы повторена из-за отказа dev-сервера: попыток ${boot.attempts})`);
    await page.sleep(350);
    const isMobileLayout = await page.eval('document.documentElement.classList.contains("m-layout")');
    // ---- 1. Главное меню
    await page.eval(`window.__game.world && window.__game.showMenu ? (window.__game.showMenu(), true) : true`);
    await page.sleep(350);
    let s = await page.eval(`(${snap.toString()})()`);
    shot('1-menu');
    check(s.scrollW <= s.vw + 1 && s.bodyScrollW <= s.vw + 1, `меню: горизонтальная прокрутка (${s.scrollW}/${s.bodyScrollW} > ${s.vw})`, bucket);
    check(s.offscreen.length === 0, 'меню: за экран ' + s.offscreen.slice(0, 3).join('; '), bucket);
    check(s.overflows.length === 0, 'меню: переполнение ' + s.overflows.slice(0, 3).join('; '), bucket);
    if (v.touch) check(s.smallBtns.length === 0, 'меню: мелкие кнопки ' + s.smallBtns.slice(0, 5).join('; '), bucket);
    // прокрутка меню: карточка должна быть доступна целиком (последний элемент в пределах карточки)
    const menuScroll = await page.eval(`(() => { const m = document.getElementById('menu'); const card = document.querySelector('.menu-card'); if (!card) return {ok:true}; const c = card.getBoundingClientRect(); const root = card.closest('.overlay-screen') || m || document.scrollingElement; const canScroll = (el) => el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowY); const sc = canScroll(m) ? m : (canScroll(card) ? card : (canScroll(document.documentElement) ? document.documentElement : null)); if (sc) { sc.scrollTop = sc.scrollHeight; } return { ok: true, scroller: sc ? (sc.id || sc.className || 'html') : 'none', cardBottom: Math.round(card.getBoundingClientRect().bottom), vh: innerHeight }; })()`);
    check(menuScroll.ok, 'меню: недоступно', bucket);
    // ---- 2. Игра (после quick=1)
    await page.eval(`(() => { try { const g = window.__game; if (g.el && g.el.menu) g.el.menu.classList.add('hidden'); g.world && g.refreshUI && g.refreshUI(); } catch {} return true; })()`);
    await page.sleep(250);
    await shot('2-game');
    s = await page.eval(`(${snap.toString()})()`);
    check(s.scrollW <= s.vw + 1, `игра: горизонтальная прокрутка (${s.scrollW} > ${s.vw})`, bucket);
    check(s.offscreen.length === 0, 'игра: за экран ' + s.offscreen.slice(0, 4).join('; '), bucket);
    check(s.overflows.length === 0, 'игра: переполнение ' + s.overflows.slice(0, 4).join('; '), bucket);
    if (v.touch) check(s.smallBtns.length === 0, 'игра: мелкие кнопки ' + s.smallBtns.slice(0, 6).join('; '), bucket);
    // док и верхняя панель не пересекаются
    const layout = await page.eval(`(() => { const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || e.classList.contains('hidden')) return null; const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), h: Math.round(b.height) } : null; }; return { top: r('#topbar'), dock: r('#mobile-dock'), insp: r('#inspector'), mode: r('#mode-switch'), side: r('#side-buttons'), ml: document.documentElement.classList.contains('m-layout'), vw: innerWidth, vh: innerHeight }; })()`);
    const overlap = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    const vis = [['topbar', layout.top], ['dock', layout.dock], ['inspector', layout.insp]].filter(([, x]) => x);
    for (let i = 0; i < vis.length; i++) for (let j = i + 1; j < vis.length; j++) {
      if (vis[i][0] === 'topbar' && vis[j][0] === 'inspector' && !isMobileLayout) continue;
      if (overlap(vis[i][1], vis[j][1])) check(false, `игра: пересекаются ${vis[i][0]} и ${vis[j][0]}`, bucket);
    }
    if (layout.top && layout.dock) {
      const free = (layout.dock.t - layout.top.b) / layout.vh;
      check(free > 0.35, `игра: поле карты сжато (свободно ${Math.round(free * 100)}% высоты между topbar и доком)`, bucket);
    }
    // ---- 3. Шторка «Меню» (мобильная раскладка)
    if (isMobileLayout) {
      const sheet = await page.eval(`(() => { try { const g = window.__game; const m = g.mobile; if (!m) return {no:true}; m.openSheet && m.openSheet(); } catch (e) { return {err:String(e)}; } return true; })()`);
      await page.sleep(350);
      s = await page.eval(`(${snap.toString()})()`);
      shot('3-sheet');
      const sh = await page.eval(`(() => { const sh = document.getElementById('mobile-sheet'); const b = sh.getBoundingClientRect(); const body = document.getElementById('sheet-body'); return { hidden: sh.classList.contains('hidden'), t: Math.round(b.top), b: Math.round(b.bottom), h: Math.round(b.height), vh: innerHeight, vw: innerWidth, l: Math.round(b.left), r: Math.round(b.right), scrollable: body.scrollHeight > body.clientHeight + 1, scrollH: body.scrollHeight, clientH: body.clientHeight, closeVisible: !!document.querySelector('#sheet-close') && document.querySelector('#sheet-close').getBoundingClientRect().height >= 30 }; })()`);
      check(!sh.hidden && sh.h > 120 && sh.t >= 0 && sh.b <= sh.vh + 1 && sh.l >= -1 && sh.r <= sh.vw + 1, `шторка: геометрия ${JSON.stringify(sh)}`, bucket);
      check(sh.closeVisible, 'шторка: кнопка закрытия не видна/мала', bucket);
      check(s.scrollW <= s.vw + 1, `шторка: горизонтальная прокрутка (${s.scrollW} > ${s.vw})`, bucket);
      check(s.offscreen.filter((x) => !/^#sheet-body/.test(x)).length === 0, 'шторка: за экран ' + s.offscreen.slice(0, 4).join('; '), bucket);
      if (v.touch) check(s.smallBtns.length === 0, 'шторка: мелкие кнопки ' + s.smallBtns.slice(0, 6).join('; '), bucket);
      await page.eval(`window.__game.mobile && window.__game.mobile.closeSheet && window.__game.mobile.closeSheet(); true`);
      await page.sleep(150);
    }
    // ---- 4. Инспектор (содержимое: выбрать нацию и открыть инспектор)
    await page.eval(`(() => { try { const g = window.__game; const ids = Object.keys(g.world.nations || {}); if (!ids.length) { g.openFirstNationDialog && g.openFirstNationDialog(); } else { g.world.selectedNationId = +ids[0]; g.refreshUI && g.refreshUI(); if (g.toggleInspector) g.toggleInspector(true); } } catch (e) {} return true; })()`);
    await page.sleep(350);
    s = await page.eval(`(${snap.toString()})()`);
    shot('4-inspector');
    check(s.scrollW <= s.vw + 1, `инспектор: горизонтальная прокрутка`, bucket);
    if (v.touch) check(s.smallBtns.length <= 0, 'инспектор/модалка: мелкие кнопки ' + s.smallBtns.slice(0, 6).join('; '), bucket);
    // ---- 5. Модалка (настройки через книгу правил/панель, если есть)
    const modal = await page.eval(`(() => { try { const b = document.querySelector('#side-buttons [data-panel="rules"]'); if (b) b.click(); return true; } catch { return false; } })()`);
    await page.sleep(400);
    s = await page.eval(`(${snap.toString()})()`);
    shot('5-modal');
    const mr = await page.eval(`(() => { const m = document.querySelector('.modal-backdrop .modal'); if (!m) return null; const b = m.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height), vw: innerWidth, vh: innerHeight }; })()`);
    if (mr) check(mr.l >= -1 && mr.t >= 0 && mr.r <= mr.vw + 1 && mr.b <= mr.vh + 1, `модалка не помещается ${JSON.stringify(mr)}`, bucket);
    check(s.scrollW <= s.vw + 1, 'модалка: горизонтальная прокрутка', bucket);
    if (v.touch) check(s.smallBtns.length === 0, 'модалка: мелкие кнопки ' + s.smallBtns.slice(0, 6).join('; '), bucket);
    // ---- 5b. Карточка хода с длинным названием/описанием (и режим стрима)
    await page.eval(`(() => { document.querySelectorAll('.modal-backdrop .modal-head button').forEach(b => b.click()); try { window.__game.mobile && window.__game.mobile.closeSheet && window.__game.mobile.closeSheet(); } catch {} return true; })()`);
    await page.sleep(200);
    // после закрытия модалки вернуть игровой HUD (он мог быть скрыт, пока открыта панель/модалка)
    await page.eval(`(() => { try { const g = window.__game; if (g.el && g.el.menu) g.el.menu.classList.add('hidden'); g.el && g.el.topbar && g.el.topbar.classList.remove('hidden'); g.el && g.el.turnBox && g.el.turnBox.classList.remove('hidden'); document.querySelectorAll('#app > .hidden').forEach(e => { if (e.id === 'topbar' || e.id === 'turn-box') e.classList.remove('hidden'); }); g.refreshUI && g.refreshUI(); } catch {} return true; })()`);
    await page.sleep(250);
    await page.eval(`(() => { try { const n = document.getElementById('card-name'), d = document.getElementById('card-desc'); if (n) n.textContent = 'Обычный раскол'; if (d) d.textContent = 'Зажмите ЛКМ и закрасьте часть территории выбранной нации, чтобы отделить её в новую нацию. Отпустите — раскол закрепится.'; const tb = document.getElementById('turn-box'); if (tb) tb.dataset.family = 'split'; } catch {} return true; })()`);
    await page.sleep(300);
    shot('5b-card');
    const rects = `(() => { const R = (sel) => { const e = document.querySelector(sel); if (!e) return null; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || e.classList.contains('hidden')) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; }; return { vw: innerWidth, vh: innerHeight, ml: document.documentElement.classList.contains('m-layout'), stream: document.documentElement.classList.contains('stream-mode'), turn: R('#turn-box'), info: R('#card-info'), desc: R('#card-desc'), actions: R('#turn-actions'), insp: R('#inspector'), side: R('#side-buttons'), mini: R('#minimap-wrap'), modes: R('#mode-switch'), top: R('#topbar'), dp: R('#dp-box'), quick: R('#nation-quick'), dock: R('#mobile-dock'), hint: R('#hint') }; })()`;
    const ov2 = (a, b) => a && b && a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;
    const card = await page.eval(rects);
    if (process.env.QA_AUDIT_DEBUG) console.log('  ..  card', JSON.stringify(card));
    if (card.ml) {
      check(card.turn && card.turn.h <= 150, `карточка хода: слишком высокая на телефоне (${card.turn && card.turn.h}px)`, bucket);
      check(card.info && card.info.w >= 150, `карточка хода: текст сжат (ширина ${card.info && card.info.w}px)`, bucket);
      check(!card.hint || !ov2(card.hint, card.turn), 'карточка хода: подсказка перекрывает карточку', bucket);
    } else {
      check(card.info && card.info.w >= 240, `карточка хода: текст сжат в колонку (ширина ${card.info && card.info.w}px)`, bucket);
      check(card.turn && card.turn.h <= 160, `карточка хода: слишком высокая (${card.turn && card.turn.h}px)`, bucket);
      check(!card.turn || (card.turn.t >= 0 && card.turn.b <= card.vh + 1), 'карточка хода: за экраном', bucket);
      check(!card.actions || (card.actions.r <= card.turn.r + 1 && card.actions.b <= card.turn.b + 1), 'карточка хода: кнопки выходят за карточку', bucket);
      for (const [k, label] of [['insp', 'инспектор'], ['side', 'правая колонка'], ['mini', 'мини-карта'], ['modes', 'режимы']]) {
        check(!ov2(card.turn, card[k]), `карточка хода перекрывает: ${label} ${JSON.stringify(card.turn)} × ${JSON.stringify(card[k])}`, bucket);
      }
      check(!ov2(card.hint, card.actions), 'подсказка перекрывает кнопки карточки хода', bucket);
    }
    // Режим стрима: интерфейс не должен разваливаться ни на ПК, ни на телефоне
    const hadStream = await page.eval(`(() => { const g = window.__game; if (!g.toggleStreamMode) return null; if (!document.documentElement.classList.contains('stream-mode')) g.toggleStreamMode(); return true; })()`);
    await page.sleep(450);
    shot('5c-stream');
    const st = await page.eval(rects);
    if (process.env.QA_AUDIT_DEBUG) console.log('  ..  stream', JSON.stringify(st));
    if (hadStream) {
      check(st.turn && st.turn.w >= (st.ml ? 180 : 380), `режим стрима: карточка хода сжата (${st.turn && st.turn.w}×${st.turn && st.turn.h})`, bucket);
      check(st.turn && st.turn.t >= 0 && st.turn.b <= st.vh + 1 && st.turn.l >= 0 && st.turn.r <= st.vw + 1, `режим стрима: карточка хода за экраном ${JSON.stringify(st.turn)}`, bucket);
      check(!st.turn || st.turn.h <= 170, `режим стрима: карточка хода слишком высокая (${st.turn && st.turn.h}px)`, bucket);
      if (!st.ml) check(!ov2(st.turn, st.top), 'режим стрима: карточка хода перекрывает верхнюю панель', bucket);
      if (st.ml) {
        check(!!st.dp, 'режим стрима (телефон): пропала панель «Запас кисти»', bucket);
        check(!!st.dock && st.dock.w > 100, 'режим стрима (телефон): пропал нижний док', bucket);
        check(!!st.top && st.top.w >= st.vw - 2, `режим стрима (телефон): верхняя панель сжата (${st.top && st.top.w}px из ${st.vw})`, bucket);
        check(!st.info || st.info.w >= 150, `режим стрима (телефон): текст карточки в колонку (${st.info && st.info.w}px)`, bucket);
      } else {
        check(st.info && st.info.w >= 240, `режим стрима (ПК): текст сжат в колонку (${st.info && st.info.w}px)`, bucket);
      }
      await page.eval(`(() => { window.__game.toggleStreamMode && window.__game.toggleStreamMode(); return true; })()`);
      await page.sleep(250);
    }
    // ---- 6. Ошибки консоли
    const errs = page.errors.filter((e) => !/kaspersky-labs\.com/i.test(e.text || ''));
    check(errs.length === 0, 'ошибки консоли: ' + errs.slice(0, 2).map((e) => e.kind + ':' + e.text).join(' | ').slice(0, 200), bucket);
    results.push({ view: v.name, ok: bucket.length === 0, fails: bucket, info: { ml: isMobileLayout, layout } });
  } catch (e) {
    bucket.push('STEP: ' + String(e.message).split('\n')[0].slice(0, 160));
    curView.fail++;
    results.push({ view: v.name, ok: false, fails: bucket });
  } finally {
    connErrInView = page.errors.some(isConnErr);
    await close();
  }
  if (bucket.length && attempt < 2 && connErrInView) {
    console.log(`    (вид ${v.name} повторён целиком: в попытке ${attempt} были отказы соединения dev-сервера)`);
    continue;
  }
  totalOk += curView.ok;
  totalFail += curView.fail;
  const tag = bucket.length ? 'FAIL' : ' ok ';
  console.log(`${tag} ${v.name}${bucket.length ? '\n    - ' + bucket.join('\n    - ') : ''}`);
  if (bucket.length) failedViews.push(v.name);
  break;
  }
}
console.log(`\nАудит адаптивности: ${totalOk} проверок пройдено, ${totalFail} провалено; виды с провалами: ${failedViews.length ? failedViews.join(', ') : 'нет'}`);
if (OUT) fs.writeFileSync(path.join(OUT, 'audit-result.json'), JSON.stringify({ totalOk, totalFail, failedViews, results }, null, 1));
process.exit(failedViews.length ? 1 : 0);
