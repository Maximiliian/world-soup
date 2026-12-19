// Worker 3: CPU-профиль запуска карты (меню → мир → первая отрисовка). Только замеры.
// Запуск: node tools/worker3_profile.mjs [--map=earth] [--gpu] ; сервер на 127.0.0.1:8123
import fs from 'node:fs';
import path from 'node:path';
import { launchAndOpen } from './cdp_client.mjs';

const MAP = (process.argv.find(a => a.startsWith('--map=')) || '--map=earth').split('=')[1];
const GPU = process.argv.includes('--gpu');
const MODE = process.env.QA_DIST ? 'dist' : 'dev';
const BASE = process.env.QA_BASE || (MODE === 'dist' ? 'http://127.0.0.1:8124/index.html' : 'http://127.0.0.1:8123/index.html');
const { page, close } = await launchAndOpen({ port: 9353, width: 1440, height: 900, gpu: GPU });

try {
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('ws.tutorialDone', '1'); } catch (e) {}` });
  if (GPU) {
    const info = await page.eval(`(() => { const c = document.createElement('canvas'); const gl = c.getContext('webgl'); if (!gl) return 'no-webgl'; const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'webgl'; })()`).catch(e => 'err ' + e.message);
    console.log('gpu renderer: ' + info);
  }
  await page.send('Page.navigate', { url: BASE });
  await page.waitFor('window.__game && window.__game._booted', { timeoutMs: 30000, label: 'boot' });
  await page.sleep(500);
  const r = await page.eval(`(() => {
    const items = [...document.querySelectorAll('#map-list .vitem')];
    const el = items.find(x => x.textContent.toLowerCase().includes(${JSON.stringify(MAP === 'earth' ? 'земля' : MAP)})) || items[0];
    el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  await page.click(r.x, r.y);
  await page.waitFor(`window.__game.world && document.querySelectorAll('#modal-root .modal-backdrop').length > 0`, { timeoutMs: 15000, label: 'modal' });
  await page.sleep(300);

  await page.send('Profiler.enable');
  await page.send('Profiler.setSamplingInterval', { interval: 200 });
  await page.send('Profiler.start');
  const t0 = Date.now();
  await page.eval(`(() => { const b = [...document.querySelectorAll('#modal-root .modal-foot .btn')].find(x => /Начать игру/.test(x.textContent)); b.click(); return true; })()`);
  await page.waitFor(`!document.querySelector('#modal-root .modal-backdrop') && window.__game.world`, { timeoutMs: 15000, label: 'world' });
  const tWorld = Date.now() - t0;
  await page.sleep(1400);
  const tAll = Date.now() - t0;
  const { profile } = await page.send('Profiler.stop');
  await page.send('Profiler.disable');

  const byId = new Map(profile.nodes.map(n => [n.id, n]));
  const self = new Map();
  let total = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    const dt = (profile.timeDeltas[i] || 0) / 1000; // ms
    const n = byId.get(profile.samples[i]);
    if (!n) continue;
    const cf = n.callFrame || {};
    const url = (cf.url || '').split('/').slice(-2).join('/');
    const key = (cf.functionName || '(anonymous)') + ' @' + url + ':' + (cf.lineNumber + 1);
    self.set(key, (self.get(key) || 0) + dt);
    total += dt;
  }
  const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 28).map(([k, v]) => ({ fn: k, ms: +v.toFixed(1), pct: +(v / total * 100).toFixed(1) }));
  console.log(`map=${MAP} gpu=${GPU} tWorld=${tWorld}ms profileTotal=${tAll}ms sampled=${total.toFixed(0)}ms`);
  for (const x of top) console.log(`  ${String(x.ms).padStart(7)}ms ${String(x.pct).padStart(5)}%  ${x.fn}`);
  const dir = path.join(process.cwd(), 'reports', 'worker3-data');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'profile-' + MAP + (GPU ? '-gpu' : '') + '.json'), JSON.stringify({ MAP, GPU, tWorld, tAll, total, top }, null, 2));
} catch (e) {
  console.log('PROFILE ERROR: ' + (e && e.stack || e));
} finally { await close(); }
