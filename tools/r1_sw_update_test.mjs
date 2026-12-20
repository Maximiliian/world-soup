// Р1: тест обновления Service Worker (сценарий рассинхрона версий).
// 1) собирает dist во временную папку v1 и раздаёт её; открывает игру, ждёт активации SW;
// 2) «деплоит» v2 (новые index.html meta, sw.js VERSION, version.json, styles/main.css);
// 3) reg.update() → новый SW ставится, забирает страницу → страница сама перезагружается;
// 4) проверяет: HTML новой версии, старый кэш удалён, в кэше новой версии НОВЫЙ CSS и НОВЫЙ JS;
// 5) «частичный деплой» (sw.js новой версии, а index.html старой) — установка падает, версия не ломается.
// Запуск: node tools/r1_sw_update_test.mjs
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launchAndOpen } from './cdp_client.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(os.tmpdir(), 'r1_sw_update_test');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
const V1 = path.join(TMP, 'v1');
execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build_dist.mjs'), '--out', V1], { cwd: ROOT, stdio: 'pipe' });
const SITE = path.join(TMP, 'site');
fs.cpSync(V1, SITE, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(u.pathname);
  if (rel === '/') rel = '/index.html';
  let file = path.join(SITE, rel);
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  res.setHeader('Cache-Control', 'no-cache');
  if (rel === '/sw.js') res.setHeader('Service-Worker-Allowed', '/');
  if (!fs.existsSync(file)) { res.statusCode = 404; res.end('nf'); return; }
  res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}/index.html`;

let passed = 0, failed = 0;
const ok = (c, m) => { if (c) { passed++; console.log('  ok  ' + m); } else { failed++; console.log('  FAIL ' + m); } };

// --- deploy v2: меняем версию и содержимое CSS/JS одновременно
const V2 = 'v2test0001';
function deployV2() {
  const idx = path.join(SITE, 'index.html');
  let html = fs.readFileSync(idx, 'utf8');
  html = html.replace(/<meta name="app-build" content="[^"]+">/, `<meta name="app-build" content="${V2}">`);
  fs.writeFileSync(idx, html);
  const swp = path.join(SITE, 'sw.js');
  let sw = fs.readFileSync(swp, 'utf8');
  sw = sw.replace(/const VERSION = '[^']+';/, `const VERSION = '${V2}';`);
  fs.writeFileSync(swp, sw);
  fs.appendFileSync(path.join(SITE, 'styles', 'main.css'), '\n/* R1_V2_CSS_MARKER */\n');
  fs.appendFileSync(path.join(SITE, 'src', 'main.js'), '\n/* R1_V2_JS_MARKER */\n');
  const vj = JSON.parse(fs.readFileSync(path.join(SITE, 'version.json'), 'utf8'));
  vj.version = V2; fs.writeFileSync(path.join(SITE, 'version.json'), JSON.stringify(vj, null, 2));
}

const { page, close } = await launchAndOpen({ port: 9353, width: 1280, height: 800 });
try {
  await page.navigate(BASE + '?map=earth', { waitMs: 300 });
  await page.waitFor('window.__game && window.__game._booted', { timeoutMs: 40000 });
  await page.waitFor('navigator.serviceWorker.controller && caches.keys().then(k => k.length > 0)', { timeoutMs: 20000 });
  await page.sleep(1500);
  const s1 = await page.eval(`(async () => { const keys = await caches.keys(); const out = {}; for (const k of keys) { const c = await caches.open(k); out[k] = { css: await (await c.match('styles/main.css'))?.text() || '', js: await (await c.match('src/main.js'))?.text() || '', hasIndex: !!(await c.match('./')) }; } return { build: document.querySelector('meta[name=app-build]').content, keys, out }; })()`);
  ok(s1.build !== V2, 'старт: страница на версии v1 (' + s1.build + ')');
  ok(s1.keys.length === 1 && s1.keys[0] === 'de-' + s1.build, 'старт: один кэш de-' + s1.build + ' → ' + JSON.stringify(s1.keys));
  ok(s1.out[s1.keys[0]].hasIndex, 'старт: в кэше есть канонический ключ навигации ./');

  // --- деплой v2
  deployV2();
  await page.eval(`(() => { window.__dbg = { cc: 0, updates: 0 }; navigator.serviceWorker.addEventListener('controllerchange', () => { window.__dbg.cc++; }); navigator.serviceWorker.getRegistration().then(r => { r.addEventListener('updatefound', () => { window.__dbg.updates++; const w = r.installing; if (w) w.addEventListener('statechange', () => { (window.__dbg.states = window.__dbg.states || []).push(w.state); }); }); }); return true; })()`);
  await page.eval(`(async () => { const reg = await navigator.serviceWorker.getRegistration(); await reg.update(); return true; })()`);
  // ждём контроллер новой версии и автоперезагрузку страницы
  let build = '';
  let sawReload = false;
  let clickedClose = false;
  for (let i = 0; i < 100; i++) {
    await page.sleep(300);
    try {
      const b = await page.eval(`(() => { const sw = navigator.serviceWorker.controller; return { build: document.querySelector('meta[name=app-build]')?.content || '', controlled: !!sw, modal: !!document.querySelector('.modal-backdrop'), toasts: (document.getElementById('toasts')?.textContent || '').slice(0, 80) }; })()`);
      if (i % 5 === 0 || b.build === V2) console.log('    .. poll', i, JSON.stringify(b));
      // Игрок вернулся в меню (как и в реальности) — обновление должно примениться само.
      if (i === 8 && b.build !== V2) { await page.eval(`(() => { try { window.__game.showMenu(); } catch (e) {} return true; })()`); }
      // Пока открыт диалог («Что нового» и т.п.), перезагрузка отложена — закрываем его, как это сделал бы игрок.
      if (b.modal && !clickedClose) { clickedClose = true; await page.eval(`(() => { const m = document.querySelector('.modal-backdrop'); const b = m && (m.querySelector('.modal-close, .modal-x, [data-close]') || m.querySelector('.modal-foot .btn')); if (b) b.click(); else if (m) m.remove(); return true; })()`); }
      if (b.build === V2) { build = b.build; sawReload = true; break; }
    } catch { sawReload = true; /* контекст уничтожен при перезагрузке */ }
  }
  ok(sawReload, 'новая версия установилась и страница перезагрузилась');
  await page.waitFor('window.__game && window.__game._booted', { timeoutMs: 40000 });
  await page.sleep(1200);
  build = await page.eval(`document.querySelector('meta[name=app-build]').content`);
  ok(build === V2, 'после обновления HTML — версии v2 (' + build + ')');
  const s2 = await page.eval(`(async () => { const keys = await caches.keys(); const out = {}; for (const k of keys) { const c = await caches.open(k); out[k] = { css: await (await c.match('styles/main.css', {ignoreSearch:true}))?.text() || '', js: await (await c.match('src/main.js', {ignoreSearch:true}))?.text() || '' }; } const reg = await navigator.serviceWorker.getRegistration(); const sws = reg ? [reg.active, reg.waiting, reg.installing].filter(Boolean).map(w => w.state) : []; const resp = await fetch('styles/main.css'); const liveCss = await resp.text(); return { keys, out, sws, liveCss }; })()`);
  ok(s2.keys.length === 1 && s2.keys[0] === 'de-' + V2, 'старый кэш удалён, остался только de-' + V2 + ' → ' + JSON.stringify(s2.keys));
  const c2 = s2.out['de-' + V2] || { css: '', js: '' };
  ok(c2.css.includes('R1_V2_CSS_MARKER'), 'CSS в кэше — новый (v2), не старый');
  ok(c2.js.includes('R1_V2_JS_MARKER'), 'JS в кэше — новый (v2), не старый');
  ok(s2.liveCss.includes('R1_V2_CSS_MARKER'), 'страница реально получает новый CSS');
  const jsErr = await page.eval(`fetch('src/main.js').then(r => r.text()).then(t => t.includes('R1_V2_JS_MARKER'))`);
  ok(jsErr, 'страница реально получает новый JS');
  // офлайн-перезагрузка после обновления отдаёт v2
  await page.send('Network.enable', {});
  await page.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  try {
    await page.navigate(BASE + '?map=earth', { waitMs: 600 });
    await page.waitFor('window.__game && window.__game._booted', { timeoutMs: 40000 });
    const off = await page.eval(`document.querySelector('meta[name=app-build]').content`);
    ok(off === V2, 'офлайн-перезагрузка отдаёт согласованную v2 (' + off + ')');
  } catch (e) { ok(false, 'офлайн-перезагрузка v2: ' + e.message); }
  await page.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

  // --- частичный деплой: sw.js v3 уже на сервере, а index.html ещё v2 → установка должна упасть
  {
    const swp = path.join(SITE, 'sw.js');
    fs.writeFileSync(swp, fs.readFileSync(swp, 'utf8').replace(/const VERSION = '[^']+';/, `const VERSION = 'v3partial01';`));
    await page.eval(`(async () => { const reg = await navigator.serviceWorker.getRegistration(); try { await reg.update(); } catch (e) {} return true; })()`);
    await page.sleep(3000);
    const s3 = await page.eval(`(async () => { const keys = await caches.keys(); const reg = await navigator.serviceWorker.getRegistration(); return { keys, active: reg && reg.active ? true : false, waiting: reg && reg.waiting ? reg.waiting.state : null, build: document.querySelector('meta[name=app-build]').content }; })()`);
    ok(!s3.keys.includes('de-v3partial01'), 'частичный деплой: недособранный кэш v3 не остался → ' + JSON.stringify(s3.keys));
    ok(s3.keys.includes('de-' + V2), 'частичный деплой: рабочий кэш v2 цел');
    const st = await page.eval(`fetch('src/main.js').then(r=>r.text()).then(t=>t.includes('R1_V2_JS_MARKER'))`);
    ok(st === true, 'частичный деплой: страница продолжает работать на v2');
  }
  // автосохранение пережило обновление: в меню есть «Продолжить»
  {
    const cont = await page.eval(`(async () => { const b = document.getElementById('btn-continue-game'); const box = document.getElementById('continue-box'); return { visible: !!(b && box && !box.classList.contains('hidden')), info: window.__game && window.__game._autosaveInfo ? { map: window.__game._autosaveInfo.mapId, turn: window.__game._autosaveInfo.turn } : null }; })()`).catch(() => null);
    ok(!!cont && cont.visible, 'после обновления автосохранение на месте («Продолжить» доступно) → ' + JSON.stringify(cont));
  }
  const errs = page.errors.filter(e => !/kaspersky|ERR_INTERNET_DISCONNECTED/i.test(e.text || ''));
  ok(errs.length === 0, 'нет ошибок консоли (' + errs.map(e => e.text).slice(0, 3).join(' | ') + ')');
} catch (e) {
  failed++; console.log('  FAIL исключение: ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
} finally {
  await close();
  server.close();
}
console.log(`Итог: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
