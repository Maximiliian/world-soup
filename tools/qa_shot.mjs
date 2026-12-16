// Быстрые скриншоты карт v2 (CDP, headless Chrome). Запуск: node tools/qa_shot.mjs [map ids...|all]
// Требуется локальный сервер: python -m http.server 8123 --bind 127.0.0.1
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launchAndOpen } from './cdp_client.mjs';

const BASE = process.env.QA_BASE || 'http://127.0.0.1:8123/index.html';
const OUT = process.env.QA_OUT || path.join(os.tmpdir(), 'opencode', 'shots');
fs.mkdirSync(OUT, { recursive: true });
const ALL = ['earth', 'flooded_earth', 'afro_eurasia', 'east_asia', 'north_sea', 'west_africa', 'north_america', 'pangea'];
const args = process.argv.slice(2);
const ids = (!args.length || args[0] === 'all') ? ALL : args;

const { page, close } = await launchAndOpen({ port: 9345, width: 1440, height: 900 });
try {
  await page.navigate(BASE + '?map=earth&quick=1', { waitMs: 300 });
  await page.waitFor('window.__game && window.__game._booted', { label: 'boot' });
  await page.sleep(400);
  for (const id of ids) {
    await page.navigate(BASE + '?map=' + id + '&quick=1', { waitMs: 250 });
    await page.waitFor('window.__game && window.__game._booted && window.__game.world && window.__game.world.mapId === ' + JSON.stringify(id), { label: 'map ' + id, timeoutMs: 15000 });
    // ждём загрузки terrain.png (или таймаут для карт без него)
    try {
      await page.waitFor('window.__game.renderer && window.__game.renderer._terrainImg && window.__game.renderer._terrainImg.naturalWidth > 0', { label: 'terrain ' + id, timeoutMs: 6000 });
    } catch { console.log(id + ': terrain image not loaded (fallback)'); }
    await page.sleep(350);
    const info = await page.eval(`(() => { const g = window.__game, r = g.renderer, w = g.world; const t0 = performance.now(); for (let i = 0; i < 20; i++) r.render(); const ms = (performance.now() - t0) / 20; return { map: w.mapId, terrain: !!r._terrainImg, rivers: r._riverCount, lakes: !!r._lakePath, renderMs: Math.round(ms * 100) / 100 }; })()`);
    const file = path.join(OUT, id + '.png');
    await page.screenshot(file);
    console.log(id, JSON.stringify(info), '->', file);
    // QA_ZOOM="fx,fy,z" — приближение: fx,fy — доли ширины/высоты карты, z — зум
    if (process.env.QA_ZOOM) {
      const [fx, fy, z] = process.env.QA_ZOOM.split(',').map(Number);
      await page.eval(`(() => { const g = window.__game, r = g.renderer, w = g.world; r.cam.x = w.width * ${fx}; r.cam.y = w.height * ${fy}; r.cam.zoom = ${z}; r._clampCamera(); r.requestRender(); return true; })()`);
      await page.sleep(300);
      const zfile = path.join(OUT, id + '_zoom.png');
      await page.screenshot(zfile);
      console.log(id + '_zoom ->', zfile);
    }
  }
  if (page.errors.length) console.log('ERRORS:\n' + page.formatErrors());
} finally {
  await close();
}
