// Скриншоты главных состояний для сравнения «до/после».
// node tools/qa_shots_p0.mjs <baseUrl> <outDir>
import fs from 'node:fs';
import path from 'node:path';
import { launchAndOpen } from './cdp_client.mjs';

const BASE = process.argv[2] || 'http://127.0.0.1:8123/index.html';
const OUT = process.argv[3] || 'shots';
fs.mkdirSync(OUT, { recursive: true });
const SIZES = [
  { name: 'desktop-1440x900', w: 1440, h: 900 },
  { name: 'laptop-1280x650', w: 1280, h: 650 },
  { name: 'phone-390x664', w: 390, h: 664 },
  { name: 'land-844x340', w: 844, h: 340 },
];
let port = 9360;
for (const s of SIZES) {
  const { page, close } = await launchAndOpen({ port: port++, width: s.w, height: s.h, touch: s.w < 900 });
  try {
    const shot = async (n) => { await page.screenshot(path.join(OUT, `${s.name}-${n}.png`)); };
    await page.navigate(BASE, { waitMs: 300 });
    await page.waitFor('window.__game && window.__game._booted', { label: 'boot ' + s.name });
    await page.sleep(500);
    await shot('1-menu');
    await page.eval(`document.querySelector('#map-list .vitem').click(); true`);
    await page.waitFor(`!!document.querySelector('.modal-foot .btn-primary')`, { label: 'dialog ' + s.name, timeoutMs: 15000 });
    await page.sleep(300);
    await shot('2-first-nation');
    await page.eval(`document.querySelector('.modal-foot .btn-primary').click(); true`);
    await page.sleep(900);
    await shot('3-after-start');
    // нарисовать территорию, если доступно
    const okDraw = await page.eval(`(() => { try { const g = window.__game, w = g.world; if (!w || !w.isFirstDraw || !w.isFirstDraw()) return false; let idx = -1; for (let i = 0; i < w.biomes.length && idx < 0; i++) { if (!w.biomes[i] || w.owner[i] !== 0) continue; const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW; if (gx > w.gridW * 0.32 && gx < w.gridW * 0.68 && gy > w.gridH * 0.3 && gy < w.gridH * 0.7) idx = i; } if (idx < 0) return false; const c = w.cellCenter(idx); for (let k = 0; k < 4; k++) { w.startStroke(c.x + k * 12, c.y, 22, {}); w.endStroke(); } g.onWorldChanged({ borders: true, labels: true }); g.refreshUI(); return true; } catch { return false; } })()`);
    if (okDraw) { await page.sleep(300); await shot('4-drawn'); await page.eval(`document.getElementById('btn-play-card').click(); true`); await page.sleep(500); await shot('5-card-offer'); }
    else {
      // «до»: сразу предложена карта; разыгрываем первую кнопку
      await page.eval(`(() => { const b = document.getElementById('btn-play-card'); if (b && !b.classList.contains('hidden')) b.click(); return true; })()`);
      await page.sleep(500);
      await shot('4-card-played');
    }
  } catch (e) {
    console.error('FAIL', s.name, e && e.message ? e.message : e);
  } finally {
    await close();
  }
}
console.log('done', OUT);
