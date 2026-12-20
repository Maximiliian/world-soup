// Р3: скриншоты «до/после» + аудит адаптива. Запуск: node tools/w3_shots.mjs before|after [outDir]
// Требуется dev-сервер на 127.0.0.1:8123 (QA_BASE — переопределить).
import fs from 'node:fs';
import path from 'node:path';
import { launchAndOpen } from './cdp_client.mjs';

const TAG = process.argv[2] || 'before';
const OUT = process.argv[3] || path.join(process.cwd(), 'shots', 'audit-' + TAG);
fs.mkdirSync(OUT, { recursive: true });
const BASE = process.env.QA_BASE || 'http://127.0.0.1:8123/index.html';

const MOBILE = [
  { name: 'm360', w: 360, h: 800 }, { name: 'm375', w: 375, h: 812 }, { name: 'm390', w: 390, h: 844 }, { name: 'm430', w: 430, h: 932 },
  { name: 'l800', w: 800, h: 360 }, { name: 'l844', w: 844, h: 390 }, { name: 'l932', w: 932, h: 430 },
];
const DESK = [
  { name: 'd1280', w: 1280, h: 720 }, { name: 'd1366', w: 1366, h: 768 }, { name: 'd1440', w: 1440, h: 900 }, { name: 'd1920', w: 1920, h: 1080 }, { name: 'd2560', w: 2560, h: 1440 },
  { name: 'd1024', w: 1024, h: 640 },
];

const { page, close } = await launchAndOpen({ port: 9351, width: 390, height: 844 });
const log = [];
try {
  for (const d of MOBILE) {
    await page.send('Emulation.setDeviceMetricsOverride', { width: d.w, height: d.h, deviceScaleFactor: 2, mobile: true, screenWidth: d.w, screenHeight: d.h });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await page.send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36' });
    await page.navigate(BASE + '?map=earth&quick=1', { waitMs: 200 });
    await page.waitFor('window.__game && window.__game._booted && window.__game.world && window.__game.renderer', { timeoutMs: 40000 });
    await page.sleep(500);
    await page.screenshot(path.join(OUT, `${d.name}-game.png`));
    await page.eval(`(() => { const m = window.__game.mobile; if (m && m.openSheet) m.openSheet(); return true; })()`);
    await page.sleep(250);
    await page.screenshot(path.join(OUT, `${d.name}-sheet.png`));
    await page.eval(`(() => { const m = window.__game.mobile; if (m && m.closeSheet) m.closeSheet(); return true; })()`);
    await page.sleep(120);
    // меню
    await page.eval(`(() => { try { window.__game.showMenu(); } catch (e) { return String(e); } return true; })()`);
    await page.sleep(500);
    await page.screenshot(path.join(OUT, `${d.name}-menu.png`));
    const m = await page.eval(`(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, sh: document.documentElement.scrollHeight, ih: window.innerHeight }))()`);
    log.push(`${d.name} menu overflowX=${m.sw - m.iw} overflowY=${m.sh - m.ih}`);
  }
  for (const d of DESK) {
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await page.send('Emulation.setUserAgentOverride', { userAgent: '' });
    await page.send('Emulation.setDeviceMetricsOverride', { width: d.w, height: d.h, deviceScaleFactor: 1, mobile: false, screenWidth: d.w, screenHeight: d.h });
    await page.navigate(BASE + '?map=earth&quick=1', { waitMs: 200 });
    await page.waitFor('window.__game && window.__game._booted && window.__game.world && window.__game.renderer', { timeoutMs: 40000 });
    await page.sleep(600);
    await page.screenshot(path.join(OUT, `${d.name}-game.png`));
    await page.eval(`(() => { window.__game.showMenu(); return true; })()`);
    await page.sleep(500);
    await page.screenshot(path.join(OUT, `${d.name}-menu.png`));
    const m = await page.eval(`(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, sh: document.documentElement.scrollHeight, ih: window.innerHeight }))()`);
    log.push(`${d.name} menu overflowX=${m.sw - m.iw} overflowY=${m.sh - m.ih}`);
  }
} finally {
  await close();
}
console.log(log.join('\n'));
if (page.errors.length) console.log('ERR: ' + page.errors.length + '\n' + page.formatErrors().slice(0, 1500));
console.log('OUT=' + OUT);
