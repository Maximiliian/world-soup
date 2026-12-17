// Браузерная QA (часть B): все типы карт через UI, панели, настройки, сохранения/сценарии,
// Map Maker, остальные карты, зум/производительность. Headless Chrome через CDP.
// Запуск: node tools/qa_browser2.mjs   (нужен сервер на 127.0.0.1:8123)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launchAndOpen } from './cdp_client.mjs';

const BASE = process.env.QA_BASE || 'http://127.0.0.1:8123/index.html';
const OUT = process.env.QA_OUT || path.join(os.tmpdir(), 'mapgame_qa');
fs.mkdirSync(OUT, { recursive: true });

const { page, close } = await launchAndOpen({ port: 9344, width: 1440, height: 900, gpu: process.env.QA_SOFTWARE !== '1' });

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; console.log('  ok  ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL ' + msg); }
}
function info(msg) { console.log('  ..  ' + msg); }
async function shot(name) { const f = path.join(OUT, name + '.png'); await page.screenshot(f); return f; }
function errorsClean(label) {
  const errs = page.errors.slice();
  page.clearErrors();
  if (!errs.length) { passed++; console.log('  ok  [console] ' + label + ': ошибок нет'); return true; }
  failed++; failures.push('[console] ' + label + ': ' + errs.map(e => e.kind + ': ' + e.text).join(' | '));
  console.log('  FAIL [console] ' + label + ':\n    ' + errs.map(e => `[${e.kind}] ${e.text}`).join('\n    '));
  return false;
}
async function step(name, fn) {
  console.log('\n== ' + name);
  try { await fn(); }
  catch (e) {
    failed++; failures.push('STEP ' + name + ': ' + e.message);
    console.log('  STEP ERROR: ' + String(e.message).split('\n').slice(0, 3).join(' | '));
    try { await shot('ERR_' + name.replace(/[^a-z0-9]+/gi, '_').slice(0, 40)); } catch {}
    try { info('errors: ' + page.formatErrors()); } catch {}
  }
}

const LAST = '#modal-root .modal-backdrop:last-child';

const qa = {
  async state() {
    return page.eval(`(() => {
      const g = window.__game, w = g && g.world; if (!w) return null;
      const ns = Object.values(w.nations);
      let land = 0; for (let i = 0; i < w.biomes.length; i++) if (w.biomes[i]) land++;
      return {
        mapId: w.mapId, grid: [w.gridW, w.gridH], land, phase: w.turn.phase, cardId: w.turn.cardId,
        action: w.turn.action ? w.turn.action.kind : null,
        mode: w.turn.action ? w.turn.action.mode : null,
        migPhase: w.turn.action && w.turn.action.kind === 'migration' ? w.turn.action.phase : null,
        budget: Number.isFinite(w.turn.budget) ? Math.round(w.turn.budget * 100) / 100 : String(w.turn.budget),
        budgetMax: Number.isFinite(w.turn.budgetMax) ? Math.round(w.turn.budgetMax * 100) / 100 : String(w.turn.budgetMax),
        nations: ns.length, nationIds: ns.map(n => n.id), nationNames: ns.map(n => n.name),
        areas: Object.fromEntries(ns.map(n => [n.name, n.area])),
        totalArea: ns.reduce((s, n) => s + n.area, 0),
        selectedId: w.selectedNationId, selectedName: w.selectedNation() ? w.selectedNation().name : null,
        forts: w.forts.length, markers: w.markers.length, dead: w.deadNations.length,
        faiths: Object.keys(w.faiths).length, origins: Object.keys(w.origins).length, hasGroups: 'groups' in w,
        turn: w.turnNumber, epoch: w.epoch, freeDraw: !!w.freeDraw,
        inspector: g.inspector ? g.inspector.kind : null,
        camera: g.renderer ? { x: Math.round(g.renderer.cam.x), y: Math.round(g.renderer.cam.y), zoom: Math.round(g.renderer.cam.zoom * 1000) / 1000 } : null,
        mode_: g.mode, modal: document.querySelectorAll('#modal-root .modal-backdrop').length,
      };
    })()`);
  },
  async installHelpers() {
    await page.eval(`(() => {
      window.__qa = {
        screenCell(opts = {}) {
          const { nationId = null, unclaimed = false, inland = false, minX = 90, maxX = 1020, minY = 160, maxY = 650, radius = 2 } = opts;
          const g = window.__game, w = g.world, r = g.renderer;
          for (let idx = 0; idx < w.owner.length; idx++) {
            if (!w.biomes[idx]) continue;
            if (unclaimed && w.owner[idx] !== 0) continue;
            if (nationId != null && w.owner[idx] !== nationId) continue;
            const gx = idx % w.gridW, gy = Math.floor(idx / w.gridW);
            if (inland) {
              let good = true;
              for (let dy = -radius; dy <= radius && good; dy++) for (let dx = -radius; dx <= radius; dx++) {
                const x = gx + dx, y = gy + dy;
                if (x < 0 || y < 0 || x >= w.gridW || y >= w.gridH || !w.biomes[y * w.gridW + x]) { good = false; break; }
                if (unclaimed && w.owner[y * w.gridW + x] !== 0) { good = false; break; }
                if (nationId != null && w.owner[y * w.gridW + x] !== nationId) { good = false; break; }
              }
              if (!good) continue;
            }
            const p = w.cellCenter(idx);
            const s = r.worldToScreen(p.x, p.y);
            if (s.x < minX || s.x > maxX || s.y < minY || s.y > maxY) continue;
            // точка и конец будущего штриха не должны попадать под панели (инспектор слева, turn-box, подсказки)
            const hitA = document.elementFromPoint(s.x, s.y), hitB = document.elementFromPoint(s.x + 40, s.y);
            if (!hitA || hitA.id !== 'map-canvas' || !hitB || hitB.id !== 'map-canvas') continue;
            return { x: s.x, y: s.y, wx: p.x, wy: p.y, idx, gx, gy };
          }
          return null;
        },
        strokePoints(el, count = 8, dx = 6, dy = 0) {
          const pts = []; for (let i = 0; i < count; i++) pts.push([el.x + i * dx, el.y + i * dy]); return pts;
        },
      };
      return true;
    })()`);
  },
  async forceCard(cardId) {
    await page.eval(`(() => {
      const g = window.__game, w = g.world;
      w.freeDraw = false;
      w.turn.phase = 'offer'; w.turn.cardId = ${JSON.stringify(cardId)};
      w.turn.budget = 0; w.turn.budgetMax = 0; w.turn.action = null;
      w._markSet = new Set();
      g.refreshUI();
      return true;
    })()`);
    await page.sleep(70);
  },
  async modalTitle() {
    return page.eval(`(() => { const h = document.querySelector('${LAST} .modal-head h2'); return h ? h.textContent : null; })()`);
  },
  async modalCount() { return page.eval(`document.querySelectorAll('#modal-root .modal-backdrop').length`); },
  async clickIn(text, scope = LAST) {
    const r = await page.eval(`(() => {
      const root = document.querySelector(${JSON.stringify(scope)});
      if (!root) return null;
      const btns = [...root.querySelectorAll('button')];
      const b = btns.find(x => x.textContent.trim() === ${JSON.stringify(text)}) || btns.find(x => x.textContent.includes(${JSON.stringify(text)}));
      if (!b || b.disabled) return null;
      const r = b.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return null;
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!r) throw new Error('Кнопка не найдена: "' + text + '" в ' + scope);
    await page.click(r.x, r.y);
    await page.sleep(150);
  },
  async clickFootOk() {
    const r = await page.eval(`(() => { const root = document.querySelector('${LAST}'); if (!root) return null; const f = root.querySelector('.modal-foot'); if (!f) return null; const bs = [...f.querySelectorAll('button')]; const b = bs[bs.length - 1]; if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!r) throw new Error('Нет .modal-foot в верхней модалке');
    await page.click(r.x, r.y);
    await page.sleep(180);
  },
  async clickFootDanger() {
    const r = await page.eval(`(() => { const root = document.querySelector('${LAST}'); if (!root) return null; const b = root.querySelector('.modal-foot .btn-danger'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!r) throw new Error('Нет .btn-danger в .modal-foot');
    await page.click(r.x, r.y);
    await page.sleep(200);
  },
  async closeAllModals() {
    for (let i = 0; i < 6; i++) {
      const r = await page.eval(`(() => { const root = document.querySelector('${LAST}'); if (!root) return null; const b = root.querySelector('.modal-head button'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      if (!r) break;
      await page.click(r.x, r.y);
      await page.sleep(110);
    }
  },
  async setVal(sel, value, evt = 'input') {
    const done = await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.focus(); el.value = ${JSON.stringify(String(value))}; el.dispatchEvent(new Event(${JSON.stringify(evt)}, { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    if (!done) throw new Error('Поле не найдено: ' + sel);
    await page.sleep(60);
  },
  async panel(name) { await page.clickSel(`#side-buttons button[data-panel="${name}"]`); await page.sleep(180); },
  async selectNationPoint(nationId, { minX = 90, maxX = 1020, minY = 160, maxY = 650 } = {}) {
    const pt = await page.eval(`(() => {
      const g = window.__game, w = g.world, r = g.renderer;
      for (const inland of [true, false]) {
        for (let idx = 0; idx < w.owner.length; idx++) {
          if (w.owner[idx] !== ${nationId}) continue;
          const gx = idx % w.gridW, gy = Math.floor(idx / w.gridW);
          if (inland) {
            let good = true;
            for (let dy = -2; dy <= 2 && good; dy++) for (let dx = -2; dx <= 2; dx++) {
              const x = gx + dx, y = gy + dy;
              if (x < 0 || y < 0 || x >= w.gridW || y >= w.gridH || w.owner[y * w.gridW + x] !== ${nationId} || !w.biomes[y * w.gridW + x]) { good = false; break; }
            }
            if (!good) continue;
          }
          const p = w.cellCenter(idx);
          const s = r.worldToScreen(p.x, p.y);
          const hit = document.elementFromPoint(s.x, s.y);
          if (hit && hit.id === 'map-canvas' && s.x >= ${minX} && s.x <= ${maxX} && s.y >= ${minY} && s.y <= ${maxY}) return { x: s.x, y: s.y };
        }
      }
      return null;
    })()`);
    if (!pt) throw new Error('Нет видимой клетки нации ' + nationId);
    return pt;
  },
  async selectNation(nationId) {
    const hasCells = await page.eval(`(() => { const w = window.__game.world; for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === ${nationId}) return true; return false; })()`);
    if (hasCells) {
      const pt = await qa.selectNationPoint(nationId).catch(() => null);
      if (pt) {
        await page.click(pt.x, pt.y);
        await page.sleep(110);
        if ((await qa.state()).selectedId === nationId) return true;
      }
    }
    for (let i = 0; i < 40; i++) {
      await page.clickSel('#btn-random-nation', { waitMs: 45 });
      if ((await qa.state()).selectedId === nationId) return true;
    }
    throw new Error('Не удалось выбрать нацию id=' + nationId);
  },
  async endTurn() {
    let s = await qa.state();
    if (s.phase === 'offer') return s;
    if (s.freeDraw) { await page.clickSel('#btn-free-draw'); await page.sleep(150); return qa.state(); }
    const can = await page.eval(`(() => { const b = document.querySelector('#btn-end-turn'); return b && !b.classList.contains('hidden') && !b.disabled; })()`);
    if (!can) throw new Error('Кнопка Завершить ход недоступна в фазе ' + s.phase);
    const turnBefore = s.turn;
    await page.clickSel('#btn-end-turn');
    await page.sleep(140);
    s = await qa.state();
    ok(s.phase === 'offer' && s.turn === turnBefore + 1, 'Завершить ход: turn ' + turnBefore + ' → ' + s.turn + ', фаза offer, новая карта ' + s.cardId);
    return s;
  },
  async play(cardId) { await qa.forceCard(cardId); await page.clickSel('#btn-play-card'); await page.sleep(190); return qa.state(); },
  async drawUnclaimed(count = 7, dx = 5) {
    const cell = await page.eval(`window.__qa.screenCell({ unclaimed: true, inland: true, radius: 3 })`);
    if (!cell) throw new Error('Нет нейтральной клетки в глубине суши на экране');
    const pts = await page.eval(`window.__qa.strokePoints(${JSON.stringify(cell)}, ${count}, ${dx}, 0)`);
    await page.drag(pts, { stepDelay: 16 });
    await page.sleep(280);
    return cell;
  },
  async thetaCells(nationId) {
    for (const radius of [2, 1, 0]) {
      const cell = await page.eval(`window.__qa.screenCell({ nationId: ${nationId}, inland: ${radius > 0 ? 'true' : 'false'}, radius: ${radius} })`);
      if (cell) return cell;
    }
    throw new Error('Нет клетки нации ' + nationId + ' на экране');
  },
  async importSave() {
    return `(async () => { const m = await import('./src/core/save.js'); return m; })()`;
  },
};

try {
  // ============================================================ B0: старт
  await step('B0: загрузка, единственное окно первой нации, старт Roma', async () => {
    await page.navigate(BASE, { waitMs: 250 });
    await page.waitFor('window.__game && window.__game._booted', { label: 'boot' });
    await page.sleep(400);
    await qa.installHelpers();
    await page.clickSel('#map-list .vitem', { waitMs: 200 });
    await page.waitFor('window.__game.world && document.querySelectorAll("#modal-root .modal-backdrop").length > 0', { label: 'first nation dialog' });
    await page.sleep(350);
    ok(await qa.modalCount() === 1, 'окно «Создайте первую нацию» открыто ровно один раз (нет двойного boot): ' + await qa.modalCount());
    ok((await qa.modalTitle() || '').includes('первую нацию'), 'заголовок окна первой нации');
    await page.setInput(`${LAST} input[type=text]`, 'Roma');
    await qa.clickIn('Начать игру');
    await page.waitFor('window.__game.world && !document.querySelector("#modal-root .modal-backdrop")', { label: 'modal closed' });
    await page.sleep(350);
    let s = await qa.state();
    ok(s.selectedName === 'Roma', 'нация Roma создана');
    ok(s.phase === 'active', 'после старта — шаг первого рисования');
    // рисуем стартовую территорию Roma и нажимаем «Готово», чтобы открыть колоду
    await page.eval("(() => { const g = window.__game, w = g.world; let idx = -1; for (let i = 0; i < w.biomes.length && idx < 0; i++) { if (!w.biomes[i] || w.owner[i] !== 0) continue; const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW; if (gx > w.gridW * 0.3 && gx < w.gridW * 0.7 && gy > w.gridH * 0.3 && gy < w.gridH * 0.7) idx = i; } const c = w.cellCenter(idx); for (let k = 0; k < 5; k++) { w.startStroke(c.x + k * 14, c.y, 20, {}); w.endStroke(); } g.onWorldChanged({ borders: true, labels: true }); g.refreshUI(); return true; })()");
    await page.sleep(200);
    await page.clickSel('#btn-play-card');
    await page.sleep(300);
    await page.eval("(() => { const b = [...document.querySelectorAll('.modal-foot .btn')].find(x => x.textContent.trim() === 'Пропустить'); if (b) b.click(); return !!b; })()");
    await page.sleep(200);
    s = await qa.state();
    ok(s.phase === 'offer', 'нация Roma создана, фаза offer');
    ok(s.mapId === 'earth' && s.grid[0] === 500 && s.grid[1] === 250 && s.land > 30000, 'карта Earth 500×250, суши клеток: ' + s.land);
    await errorsClean('B0 старт');
  });

  let romaId = null;

  // ============================================================ B1: панели и настройки
  await step('B1: панели Списки / Dead Nations / Notebook / Leaderboard / Настройки', async () => {
    let s = await qa.state();
    romaId = s.selectedId;

    // --- Списки
    await qa.panel('lists');
    ok((await qa.modalTitle() || '').startsWith('Списки'), 'открыта панель Списки');
    let txt = await page.eval(`document.querySelector('${LAST} .modal-body').innerText`);
    ok(txt.includes('Roma'), 'в списках есть нация Roma');
    ok(txt.includes('Происхождения') && !txt.includes('Группы') && !txt.includes('Новая группа') && (await page.eval(`[...document.querySelectorAll('${LAST} .modal-body button')].every(b => !b.textContent.includes('групп') && !b.textContent.includes('Групп'))`)), 'в «Списках» нет раздела «Группы»');
    ok(s.hasGroups === false && (await page.eval(`typeof window.__game.world.createGroup === 'undefined'`)), 'групп нет в мире и API');
    await qa.closeAllModals();
    ok(await qa.modalCount() === 0, 'все модалки закрыты');

    // --- Dead Nations
    await qa.panel('dead');
    ok((await qa.modalTitle() || '') === 'Исчезнувшие (0)', 'открыта панель Dead Nations');
    txt = await page.eval(`document.querySelector('${LAST} .modal-body').innerText`);
    ok(txt.includes('Пока никто'), 'пустой список Dead Nations с пояснением: ' + JSON.stringify(txt.slice(0, 60)));
    await qa.closeAllModals();

    // --- Notebook: заметка нации
    await qa.panel('notebook');
    ok((await qa.modalTitle() || '').includes('Заметки'), 'открыта панель Notebook');
    txt = await page.eval(`document.querySelector('${LAST} .modal-body').innerText`);
    ok(txt.includes('Заметок пока нет'), 'Notebook пуст до появления заметок');
    await qa.setVal(`${LAST} input[type=search]`, 'Roma');
    await page.sleep(120);
    // «Roma» находится и как нация, и как её происхождение (оно по умолчанию называется так же)
    ok(await page.eval(`document.querySelectorAll('${LAST} textarea').length`) >= 1 && (await page.eval(`document.querySelector('${LAST} .modal-body').innerText`)).includes('Нации (1)'), 'поиск в Notebook находит Roma и показывает поле заметки нации');
    await qa.setVal(`${LAST} textarea`, 'Великая столица', 'change');
    ok((await page.eval(`Object.values(window.__game.world.nations)[0].notes`)) === 'Великая столица', 'заметка нации сохранена в world.setNote');
    await qa.closeAllModals();
    await qa.panel('notebook');
    txt = await page.eval(`document.querySelector('${LAST} .modal-body').innerText`);
    ok(await page.eval(`[...document.querySelectorAll('${LAST} textarea')].some(t => t.value.includes('Великая столица'))`), 'повторно открытый Notebook показывает заметку без поиска');
    await qa.clickIn('Открыть');
    ok(await qa.modalCount() === 0 && (await qa.state()).inspector === 'nation', 'кнопка «Открыть» в Notebook закрывает окно и открывает инспектор нации');
    await qa.panel('notebook'); await qa.closeAllModals();

    // --- Leaderboard
    await qa.panel('leaderboard');
    ok((await qa.modalTitle() || '').includes('Рейтинг'), 'открыта панель Leaderboard');
    txt = await page.eval(`document.querySelector('${LAST} .modal-body').innerText`);
    ok(txt.includes('Roma'), 'рейтинг наций содержит Roma');
    ok(!(await page.eval(`document.querySelector('${LAST} .modal-body').innerText`)).includes('Группы') && await page.eval(`![...document.querySelectorAll('${LAST} .modal-body button')].some(t => t.textContent.trim() === 'Группы')`), 'в Leaderboard нет вкладки «Группы»');
    for (const tab of ['Религии', 'Происхождения', 'Нации']) { await qa.clickIn(tab); }
    txt = await page.eval(`document.querySelector('${LAST} .modal-body').innerText`);
    ok(txt.includes('Roma') && txt.includes('1'), 'переключение вкладок Leaderboard работает');
    await qa.closeAllModals();

    // --- Настройки
    await qa.panel('settings');
    ok((await qa.modalTitle() || '') === 'Настройки', 'открыта панель Настройки');
    const counts = await page.eval(`(() => { const r = document.querySelector('${LAST} .modal-body'); return { ranges: r.querySelectorAll('input[type=range]').length, checks: r.querySelectorAll('input[type=checkbox]').length, selects: r.querySelectorAll('select').length }; })()`);
    info('элементов настроек: ' + JSON.stringify(counts));
    ok(counts.ranges === 40 && counts.checks === 8 && counts.selects === 1, 'в настройках 40 слайдеров (вкл. Fort Radius), 8 чекбоксов, 1 селект (FPS)');
    // вкладки настроек: Колода / Черты / Механика / Интерфейс
    const setTabs = await page.eval(`(() => { const ts = [...document.querySelectorAll('${LAST} .settings-tabs .tab')]; return ts.map(t => t.textContent.trim()); })()`);
    ok(JSON.stringify(setTabs) === JSON.stringify(['Колода', 'Черты', 'Механика', 'Интерфейс']), 'в настройках 4 вкладки: ' + JSON.stringify(setTabs));
    ok(await page.eval(`!document.querySelector('${LAST} .settings-pane[data-pane="deck"]').classList.contains('hidden') && document.querySelector('${LAST} .settings-pane[data-pane="mech"]').classList.contains('hidden')`), 'по умолчанию открыта вкладка «Колода»');
    ok(await page.eval(`!!document.querySelector('${LAST} .settings-foot .btn') && document.querySelector('${LAST} .settings-foot .btn').textContent.trim() === 'Сбросить по умолчанию'`), 'есть кнопка «Сбросить по умолчанию»');
    // слайдер карты Small Expand → 0
    const cardOrig = await page.eval(`window.__game.settings.cards.expand_small`);
    await page.eval(`(() => { const rows = [...document.querySelectorAll('${LAST} .slider-row')]; const row = rows.find(r => r.querySelector('label')?.textContent.includes('Small Expand')); const inp = row.querySelector('input[type=range]'); inp.value = '0'; inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await page.sleep(80);
    ok(await page.eval(`window.__game.settings.cards.expand_small === 0`), 'слайдер вероятности карты меняет settings.cards.expand_small (было ' + cardOrig + ' → 0)');
    await page.eval(`(() => { const rows = [...document.querySelectorAll('${LAST} .slider-row')]; const row = rows.find(r => r.querySelector('label')?.textContent.includes('Small Expand')); const inp = row.querySelector('input[type=range]'); inp.value = '${cardOrig}'; inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    // вкладка «Механика»
    await page.eval(`(() => { const b = [...document.querySelectorAll('${LAST} .settings-tabs .tab')].find(x => x.textContent.trim() === 'Механика'); b.click(); return true; })()`);
    await page.sleep(60);
    ok(await page.eval(`!document.querySelector('${LAST} .settings-pane[data-pane="mech"]').classList.contains('hidden') && document.querySelector('${LAST} .settings-pane[data-pane="deck"]').classList.contains('hidden')`), 'вкладка «Механика» открывает свой раздел');
    // слайдер Mechanics → Migration Chance
    await page.eval(`(() => { const rows = [...document.querySelectorAll('${LAST} .slider-row')]; const row = rows.find(r => r.querySelector('label')?.textContent.includes('Шанс переселения')); const inp = row.querySelector('input[type=range]'); inp.value = '0.75'; inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    ok(Math.abs(await page.eval(`window.__game.settings.mechanics.migrationChance`) - 0.75) < 1e-6, 'слайдер Migration Chance меняет settings.mechanics.migrationChance');
    await page.eval(`(() => { const rows = [...document.querySelectorAll('${LAST} .slider-row')]; const row = rows.find(r => r.querySelector('label')?.textContent.includes('Шанс переселения')); const inp = row.querySelector('input[type=range]'); inp.value = '0.6'; inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    // чекбокс Show Marker Labels
    await page.eval(`(() => { const rows = [...document.querySelectorAll('${LAST} .slider-row')]; const row = rows.find(r => r.querySelector('label')?.textContent.includes('Подписи маркеров')); const c = row.querySelector('input[type=checkbox]'); c.click(); })()`);
    await page.sleep(80);
    ok(await page.eval(`window.__game.settings.mechanics.showMarkerLabels === false`), 'чекбокс Show Marker Labels выключается');
    await page.eval(`(() => { const rows = [...document.querySelectorAll('${LAST} .slider-row')]; const row = rows.find(r => r.querySelector('label')?.textContent.includes('Подписи маркеров')); const c = row.querySelector('input[type=checkbox]'); c.click(); })()`);
    // вкладка «Интерфейс»
    await page.eval(`(() => { const b = [...document.querySelectorAll('${LAST} .settings-tabs .tab')].find(x => x.textContent.trim() === 'Интерфейс'); b.click(); return true; })()`);
    await page.sleep(60);
    ok(await page.eval(`!document.querySelector('${LAST} .settings-pane[data-pane="ui"]').classList.contains('hidden')`), 'вкладка «Интерфейс» открывает звук и изображение');
    // UI Scale
    await page.eval(`(() => { const rows = [...document.querySelectorAll('${LAST} .slider-row')]; const row = rows.find(r => r.querySelector('label')?.textContent.includes('Масштаб интерфейса')); const inp = row.querySelector('input[type=range]'); inp.value = '1.25'; inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await page.sleep(80);
    ok(await page.eval(`document.documentElement.style.getPropertyValue('--ui-scale')`) === '1.25', 'UI Scale применяется к :root (--ui-scale = 1.25)');
    await page.eval(`(() => { const rows = [...document.querySelectorAll('${LAST} .slider-row')]; const row = rows.find(r => r.querySelector('label')?.textContent.includes('Масштаб интерфейса')); const inp = row.querySelector('input[type=range]'); inp.value = '1'; inp.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    // FPS select
    await qa.setVal(`${LAST} select`, '30', 'change');
    ok(await page.eval(`window.__game.settings.video.fpsLimit === 30`), 'FPS Limit переключается на 30');
    await qa.setVal(`${LAST} select`, '60', 'change');
    await page.sleep(350);
    const persisted = await page.eval(`(async () => { const m = await import('./src/core/save.js'); const st = await m.loadStoredSettings(); return { fps: st.video.fpsLimit, ui: st.video.uiScale, mig: st.mechanics.migrationChance, f: st.cards.expand_small, s: st.mechanics.showMarkerLabels }; })()`);
    ok(persisted.fps === 60 && persisted.ui === 1 && Math.abs(persisted.mig - 0.6) < 1e-6 && persisted.f === cardOrig && persisted.s !== false, 'настройки сохранены в localStorage (persistSettings): ' + JSON.stringify(persisted));
    // сброс по умолчанию: меняем значение и жмём кнопку
    await page.eval(`window.__game.settings.cards.expand_small = 3`);
    await page.eval(`(() => { const b = document.querySelector('${LAST} .settings-foot .btn'); b.click(); return true; })()`);
    await page.sleep(120);
    const afterReset = await page.eval(`(async () => { const m = await import('./src/config/balance.js'); const d = m.DEFAULT_SETTINGS(); const s = window.__game.settings; return { ok: s.cards.expand_small === d.cards.expand_small && Math.abs(s.mechanics.migrationChance - d.mechanics.migrationChance) < 1e-9 && s.video.fpsLimit === d.video.fpsLimit && s.video.uiScale === d.video.uiScale, f: s.cards.expand_small, d: d.cards.expand_small, fps: s.video.fpsLimit }; })()`);
    ok(afterReset.ok, '«Сбросить по умолчанию» возвращает значения по умолчанию: ' + JSON.stringify(afterReset));
    ok(await page.eval(`!!document.querySelector('${LAST} .settings-pane[data-pane="deck"]') && document.querySelectorAll('${LAST} .settings-tabs .tab').length === 4`), 'после сброса окно настроек перестроено и вкладки на месте');
    await qa.closeAllModals();
    const saved = await page.eval(`(async () => { const m = await import('./src/core/save.js'); const st = await m.loadStoredSettings(); return st.cards.expand_small; })()`);
    info('persisted expand_small=' + saved);
    await errorsClean('B1 панели');
  });

  // ============================================================ B2: Expand Large
  await step('B2: Expand Large — бюджет, рисование, счётчик DP', async () => {
    let s = await qa.play('expand_large');
    ok(s.phase === 'active' && s.action === 'draw' && s.mode === 'expand', 'Expand Large активен');
    ok(s.budgetMax >= 7200 && s.budgetMax <= 9100, 'бюджет Expand Large = 7200 × поправка черты (до 1.25): ' + s.budgetMax);
    const dp0 = await page.eval(`document.querySelector('#dp-value').textContent`);
    ok(/^\d+ \/ \d+$/.test(dp0), 'HUD DP показывает «X / Y»: ' + dp0);
    const a0 = s.totalArea, b0 = s.budget;
    await qa.drawUnclaimed(8, 5);
    s = await qa.state();
    ok(s.totalArea > a0, 'территория растёт: ' + a0 + ' → ' + s.totalArea);
    ok(s.budget < b0, 'бюджет тратится: ' + b0 + ' → ' + s.budget);
    await qa.endTurn();
    await errorsClean('B2 Expand Large');
  });

  // ============================================================ B3: New Leader
  await step('B3: New Leader', async () => {
    const before = await page.eval(`JSON.stringify(window.__game.world.nations[${romaId}].leader)`);
    const s = await qa.play('new_leader');
    ok(s.phase === 'done', 'New Leader завершает карту (фаза done)');
    const after = await page.eval(`JSON.stringify(window.__game.world.nations[${romaId}].leader)`);
    ok(before !== after, 'лидер сменился');
    ok(await page.eval(`document.querySelector('#btn-end-turn').classList.contains('hidden') === false`), 'кнопка «Завершить ход» видна в фазе done');
    await qa.endTurn();
    await errorsClean('B3 New Leader');
  });

  // ============================================================ B4: Build Castle
  await step('B4: Build Castle — клик по своей земле, диалог, форт', async () => {
    let s = await qa.play('build_castle');
    ok(s.phase === 'active' && s.action === 'place_fort', 'Build Castle: режим размещения форта');
    const cell = await qa.thetaCells(romaId);
    await page.click(cell.x, cell.y);
    await page.sleep(250);
    ok((await qa.modalTitle() || '').includes('Построить форт'), 'клик по территории открыл диалог «Построить форт»');
    const nameVal = await page.eval(`document.querySelector('${LAST} input[type=text]').value`);
    ok(!!nameVal && nameVal.length > 0, 'имя форта сгенерировано: ' + nameVal);
    await qa.clickIn('Случайное имя'); // не должно ломать
    await qa.clickFootOk();
    s = await qa.state();
    ok(s.forts === 1 && s.phase === 'done' && s.modal === 0, 'форт построен, карта завершена');
    ok(await page.eval(`(() => { const w = window.__game.world, f = w.forts[0]; return f.radius === w.settings.mechanics.fortRadius && f.nationId === ${romaId}; })()`), 'форт получил радиус из настроек и принадлежит нации');
    await shot('10_fort_built');
    // клик по иконке форта открывает инспектор форта
    const fp = await page.eval(`(() => { const g = window.__game, r = g.renderer, f = g.world.forts[0]; const p = r.worldToScreen(f.x, f.y - 4 / r.cam.zoom); return { x: p.x, y: p.y }; })()`);
    await qa.endTurn();
    await page.click(fp.x, fp.y);
    await page.sleep(150);
    ok((await qa.state()).inspector === 'fort', 'клик по иконке форта открывает инспектор форта');
    await errorsClean('B4 Build Castle');
  });

  // ============================================================ B5: Markers
  await step('B5: Markers — размещение маркера', async () => {
    let s = await qa.play('marker');
    ok(s.phase === 'active' && s.action === 'place_marker', 'Markers: режим размещения');
    const cell = await qa.thetaCells(romaId);
    await page.click(cell.x, cell.y);
    await page.sleep(250);
    ok((await qa.modalTitle() || '').includes('Поставить маркер'), 'клик открыл диалог «Поставить маркер»');
    ok(await page.eval(`document.querySelectorAll('${LAST} select option').length`) >= 6, 'в диалоге есть выбор иконки');
    await qa.setVal(`${LAST} input[type=text]`, 'Столица мира');
    await qa.clickFootOk();
    s = await qa.state();
    ok(s.markers === 1 && s.phase === 'done', 'маркер поставлен: ' + await page.eval(`window.__game.world.markers[0].name + ' ' + window.__game.world.markers[0].icon`));
    await qa.endTurn();
    await errorsClean('B5 Markers');
  });

  // ============================================================ B6: Found Religion
  await step('B6: Found Religion', async () => {
    let s = await qa.play('found_religion');
    ok((await qa.modalTitle() || '').includes('Основать религию'), 'диалог Found Religion открылся автоматически');
    const fname = await page.eval(`document.querySelector('${LAST} input[type=text]').value`);
    ok(!!fname, 'имя религии сгенерировано: ' + fname);
    await qa.clickIn('Случайное имя'); await qa.clickIn('Случайный цвет');
    await qa.setVal(`${LAST} input[type=text]`, 'Солнечный культ');
    await qa.clickIn('Основать');
    s = await qa.state();
    ok(s.faiths === 1 && s.phase === 'done' && s.modal === 0, 'религия основана');
    ok(await page.eval(`window.__game.world.nations[${romaId}].faithId === Number(Object.keys(window.__game.world.faiths)[0])`) === true, 'Roma исповедует новую религию');
    await qa.endTurn();
    await errorsClean('B6 Found Religion');
  });

  // ============================================================ B7: New Nation
  let novaId = null;
  await step('B7: New Nation — создание и рисование территории', async () => {
    let s = await qa.play('new_nation');
    ok(s.phase === 'active' && s.action === 'await_create', 'New Nation ждёт создания нации');
    ok((await qa.modalTitle() || '') === 'Новая нация', 'диалог «Новая нация (New Nation)» открылся');
    await qa.setVal(`${LAST} input[type=text]`, 'Nova');
    await qa.setVal(`${LAST} input[type=color]`, '#4a9fe0');
    await qa.clickIn('Создать и рисовать');
    s = await qa.state();
    ok(s.modal === 0 && s.nations === 2 && s.selectedName === 'Nova', 'нация Nova создана и выбрана');
    novaId = s.selectedId;
    ok(s.phase === 'active' && s.action === 'draw' && s.budget > 1000, 'начато рисование для Nova, бюджет: ' + s.budget);
    const a0 = s.totalArea;
    await qa.drawUnclaimed(7, 5);
    s = await qa.state();
    ok(s.totalArea > a0 && s.areas.Nova > 0, 'Nova нарисовала территорию: ' + s.areas.Nova + ' клеток');
    await shot('11_two_nations');
    await qa.endTurn();
    await errorsClean('B7 New Nation');
  });

  // ============================================================ B8: Adopt Religion
  await step('B8: Adopt Religion (Nova принимает религию Roma)', async () => {
    await qa.selectNation(novaId);
    ok((await qa.state()).selectedName === 'Nova', 'Nova выбрана кликом по территории');
    let s = await qa.play('adopt_religion');
    ok((await qa.modalTitle() || '').includes('Принять религию'), 'диалог «Принять религию» открылся');
    ok(await page.eval(`document.querySelectorAll('${LAST} select option').length`) === 1, 'в списке 1 религия (Солнечный культ)');
    await qa.clickIn('Принять');
    s = await qa.state();
    ok(s.phase === 'done' && s.modal === 0, 'религия принята');
    ok(await page.eval(`window.__game.world.nations[${novaId}].faithId === window.__game.world.nations[${romaId}].faithId`) === true, 'Nova приняла религию Roma');
    await qa.endTurn();
    await errorsClean('B8 Adopt Religion');
  });

  // ============================================================ B9: Found Religion #2 (Roma) → Spread Religion
  await step('B9: Found Religion #2 (Roma) и Spread Religion (Nova → Roma)', async () => {
    await qa.selectNation(romaId);
    await qa.play('found_religion');
    await qa.setVal(`${LAST} input[type=text]`, 'Культ Луны');
    await qa.clickIn('Основать');
    let s = await qa.state();
    ok(s.faiths === 2 && s.phase === 'done', 'основана вторая религия: ' + await page.eval(`Object.values(window.__game.world.faiths).map(f => f.name).join(', ')`));
    const oldFaith = await page.eval(`window.__game.world.nations[${novaId}].faithId`);
    const newFaith = await page.eval(`window.__game.world.nations[${romaId}].faithId`);
    ok(oldFaith !== newFaith, 'у Roma и Nova теперь разные религии');
    await qa.endTurn();
    // Nova распространяет свою религию на Roma
    await qa.selectNation(novaId);
    s = await qa.play('spread_religion');
    ok(s.phase === 'active' && s.action === 'spread' && s.mode === 'pick', 'Spread Religion: выбор цели на карте');
    const target = await qa.selectNationPoint(romaId);
    await page.click(target.x, target.y);
    await page.sleep(220);
    s = await qa.state();
    ok(s.phase === 'done', 'Spread Religion завершён после клика по цели');
    ok(await page.eval(`window.__game.world.nations[${romaId}].faithId === window.__game.world.nations[${novaId}].faithId`) === true, 'Roma приняла религию Nova (Культ Луны)');
    await qa.endTurn();
    await errorsClean('B9 Spread Religion');
  });

  // ============================================================ B10: Diverge Origin
  await step('B10: Diverge Origin', async () => {
    await qa.selectNation(romaId);
    const origins0 = (await qa.state()).origins;
    const s = await qa.play('diverge_origin');
    ok((await qa.modalTitle() || '').includes('Новое происхождение'), 'диалог «Новое происхождение» открылся');
    ok(await page.eval(`document.querySelectorAll('${LAST} select').length`) === 0, 'в диалоге нет выбора культуры — только имя и цвет');
    await qa.clickIn('Выделить');
    const s2 = await qa.state();
    ok(s2.origins === origins0 + 1 && s2.phase === 'done' && s2.modal === 0, 'новое происхождение создано: ' + await page.eval(`window.__game.world.origins[window.__game.world.nations[${romaId}].originId].name`));
    ok(await page.eval(`window.__game.world.origins[window.__game.world.nations[${romaId}].originId].kind`) === 'self', 'новое происхождение — «своё»');
    ok(s.phase === 'active' && s.modal === 1, 'фаза active до подтверждения в диалоге');
    await qa.endTurn();
    await errorsClean('B10 Diverge Origin');
  });

  // ============================================================ B11: Zoom & FPS (пока 2 нации)
  await step('B11: зум колесом мыши, скриншоты, плавность (rAF)', async () => {
    const z0 = (await qa.state()).camera.zoom;
    for (let i = 0; i < 4; i++) { await page.wheel(700, 450, -240); await page.sleep(60); }
    await page.sleep(250);
    const z1 = (await qa.state()).camera.zoom;
    ok(z1 > z0 * 1.3, 'колесо мыши приближает карту: zoom ' + z0 + ' → ' + z1);
    await shot('20_zoom_in');
    for (let i = 0; i < 8; i++) { await page.wheel(700, 450, 240); await page.sleep(50); }
    await page.sleep(250);
    const z2 = (await qa.state()).camera.zoom;
    ok(z2 < z1, 'колесо мыши отдаляет карту: zoom ' + z1 + ' → ' + z2);
    await shot('21_zoom_out');
    // плавность: среднее время кадра при анимации камеры/перерисовке
    const fps = await page.eval(`new Promise((resolve) => { const g = window.__game; let n = 0, t0 = 0, last = 0, maxDt = 0; function tick(t) { if (n === 0) t0 = t; if (n > 0) { const dt = t - last; if (dt > maxDt) maxDt = dt; } last = t; g.renderer.requestRender(); n++; if (n <= 50) requestAnimationFrame(tick); else resolve({ avg: (t - t0) / 50, max: maxDt }); } requestAnimationFrame(tick); })`);
    info('кадры (headless, 50 шт): avg=' + fps.avg.toFixed(1) + 'ms max=' + fps.max.toFixed(1) + 'ms');
    ok(fps.avg < 45, 'кадры рисуются без стабильных задержек (avg < 45ms): ' + fps.avg.toFixed(1) + 'ms');
    await page.clickSel('#btn-random-nation');
    await page.sleep(100);
    await page.waitFor('window.__game.renderer && !window.__game.renderer._camAnim', { label: 'камера после Random Nation' });
    await errorsClean('B11 зум');
  });

  // ============================================================ B12: Union
  await step('B12: Union — Roma аннексирует Nova', async () => {
    await qa.selectNation(romaId);
    const before = await qa.state();
    const to = await qa.selectNationPoint(novaId);
    const s = await qa.play('union');
    ok(s.phase === 'active' && s.action === 'union' && s.mode === 'pick', 'Union: выбор цели');
    await page.click(to.x, to.y);
    await page.sleep(280);
    const s2 = await qa.state();
    ok(s2.nations === before.nations - 1 && s2.dead === before.dead + 1, 'Nova поглощена, попала в Dead Nations');
    ok(s2.areas.Roma === before.totalArea, 'площадь Roma = сумме площадей: ' + s2.areas.Roma);
    ok(s2.phase === 'done', 'Union завершён');
    await qa.endTurn();
    await errorsClean('B12 Union');
  });

  // ============================================================ B13: Revive из Dead Nations
  await step('B13: Возрождение нации из Dead Nations', async () => {
    // Разыгрываем New Nation, окно создания отменяем → состояние await_create
    await qa.forceCard('new_nation');
    await page.clickSel('#btn-play-card');
    await page.sleep(200);
    ok((await qa.modalTitle() || '') === 'Новая нация', 'окно New Nation открыто');
    await qa.clickIn('Отменить карту');
    await page.sleep(150);
    let s = await qa.state();
    ok(s.modal === 0 && s.phase === 'offer' && s.nations === 1, '«Отменить карту» в окне New Nation возвращает к офферу');
    // переводим в состояние ожидания создания (как после нажатия «Разыграть карту»)
    await page.eval(`(() => { const g = window.__game, w = g.world; w.turn.phase = 'active'; w.turn.action = { kind: 'await_create', mode: 'await_create', cardKind: 'new_nation' }; g.refreshUI(); })()`);
    await qa.panel('dead');
    ok((await qa.modalTitle() || '') === 'Исчезнувшие (1)', 'в Dead Nations 1 нация');
    const deadName = await page.eval(`window.__game.world.deadNations[0].name`);
    await qa.clickIn('Возродить');
    await page.sleep(200);
    await page.waitFor('window.__game.renderer && !window.__game.renderer._camAnim', { label: 'камера после возрождения' });
    s = await qa.state();
    ok(s.nations === 2 && s.dead === 0, 'нация возрождена из Dead Nations');
    ok(await page.eval(`window.__game.world.nations[window.__game.world.selectedNationId].name`) === deadName, 'возрождена именно «' + deadName + '»');
    ok(s.phase === 'active' && s.action === 'draw' && s.budget > 1000, 'возрождённая нация сразу может рисовать (фаза active, бюджет ' + s.budget + ')');
    await qa.closeAllModals();
    const a0 = s.totalArea;
    await qa.drawUnclaimed(6, 5);
    s = await qa.state();
    ok(s.totalArea > a0, 'возрождённая нация рисует территорию: +' + (s.totalArea - a0));
    await qa.endTurn();
    await errorsClean('B13 Возрождение');
  });

  // ============================================================ B14: New Tribe + Migration
  let tribeId = null;
  await step('B14: New Tribe → Migration (2 фазы) → Settle Tribe', async () => {
    // --- New Tribe
    let s = await qa.play('new_tribe');
    ok((await qa.modalTitle() || '') === 'Новое племя', 'диалог «Новое племя (New Tribe)» открылся');
    await qa.setVal(`${LAST} input[type=text]`, 'Tribe');
    await qa.clickIn('Создать и рисовать');
    s = await qa.state();
    tribeId = s.selectedId;
    ok(s.nations === 3 && s.selectedName === 'Tribe' && s.phase === 'active', 'племя Tribe создано, можно рисовать');
    ok(await page.eval(`window.__game.world.nations[${tribeId}].isTribe === true`), 'Tribe помечено как племя');
    let a0 = s.totalArea;
    await qa.drawUnclaimed(8, 5);
    s = await qa.state();
    ok(s.areas.Tribe > 0, 'племя нарисовало территорию: ' + s.areas.Tribe + ' клеток');
    await shot('12_tribe');
    await qa.endTurn();

    // --- Migration: фаза стирания
    s = await qa.play('migration');
    ok(s.phase === 'active' && s.action === 'migration' && s.migPhase === 'erase', 'Migration: фаза 1 (стирание)');
    ok((await page.eval(`document.querySelector('#card-desc').textContent`)).includes('стирание'), 'подсказка карты описывает фазу стирания');
    ok((await page.eval(`document.querySelector('#card-info .card-kicker').textContent`)).includes('Migration'), 'кикер карты показывает Migration');
    const areaT = s.areas.Tribe;
    const own = await qa.thetaCells(tribeId);
    const beforeErase = await page.eval(`(() => { const w = window.__game.world; let c = 0; for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === ${tribeId}) c++; return c; })()`);
    const pts = await page.eval(`window.__qa.strokePoints(${JSON.stringify(own)}, 6, 4, 0)`);
    await page.drag(pts, { stepDelay: 18, modifiers: 2 });
    await page.sleep(320);
    s = await qa.state();
    ok(s.migPhase === 'draw' && s.mode === 'expand', 'после отпускания ЛКМ Migration перешла в фазу 2 (рисование): ' + s.migPhase);
    ok(s.areas.Tribe < areaT, 'часть территории стёрта: ' + areaT + ' → ' + s.areas.Tribe);
    ok(s.budget > 1000, 'выдан бюджет на переселение: ' + s.budget);
    ok((await page.eval(`document.querySelector('#card-desc').textContent`)).includes('переселение'), 'подсказка карты переключилась на фазу переселения');
    info('клеток до стирания ' + beforeErase + ', после ' + s.areas.Tribe);
    // фаза рисования
    const a2 = s.areas.Tribe, tot2 = s.totalArea, b2 = s.budget;
    await qa.drawUnclaimed(7, 5);
    s = await qa.state();
    ok(s.areas.Tribe > a2 || s.phase === 'done' || s.budget < b2, 'в фазе 2 племя рисует: площадь ' + a2 + ' → ' + s.areas.Tribe + ', бюджет ' + b2 + ' → ' + s.budget);
    if (s.phase !== 'offer') await qa.endTurn();

    // --- Settle Tribe
    await qa.selectNation(tribeId);
    s = await qa.play('settle_tribe');
    ok(s.phase === 'done', 'Settle Tribe завершает карту');
    ok(await page.eval(`window.__game.world.nations[${tribeId}].isTribe === false`), 'племя осело: isTribe = false');
    await qa.endTurn();
    await errorsClean('B14 Migration / Settle Tribe');
  });

  // ============================================================ B15: Split
  await step('B15: Split Regular — выделение, диалог, новая нация', async () => {
    await qa.selectNation(romaId);
    const before = await qa.state();
    // черта Divisive превращает Split в Collapse (автоматические расколы) — для ручного выделения она не нужна
    await page.eval(`(() => { const w = window.__game.world; w.nations[${romaId}].leader.traits = ['the_great']; return true; })()`);
    let s = await qa.play('split_regular');
    ok(s.phase === 'active' && s.action === 'split' && s.mode === 'mark', 'Split: режим выделения (mark)');
    const limit = await page.eval(`window.__game.world.turn.action.limit`);
    ok(limit === Math.max(1, Math.floor(before.areas.Roma * 0.65)), 'лимит выделения = 65% площади нации: ' + limit);
    ok((await page.eval(`document.querySelector('#card-desc').textContent`)).includes('Выделено клеток: 0'), 'описание показывает счётчик выделенных клеток');
    let marked = 0;
    for (let attempt = 0; attempt < 3 && marked === 0; attempt++) {
      const own = await qa.thetaCells(romaId);
      const pts = await page.eval(`window.__qa.strokePoints(${JSON.stringify(own)}, 7, 5, 0)`);
      await page.drag(pts, { stepDelay: 18 });
      await page.sleep(320);
      marked = await page.eval(`(() => { const a = window.__game.world.turn.action; return a && a.kind === 'split' ? a.marked.length : -1; })()`);
      if (marked > 0) break;
      // если диалог не открылся — открываем кнопкой «Завершить Split»
    }
    info('выделено клеток: ' + marked);
    if (marked > 0) {
      ok((await qa.modalTitle() || '').includes('Завершить раскол'), 'после отпускания ЛКМ открылся диалог «Завершить раскол»');
    } else {
      await qa.clickIn('Завершить раскол');
      ok((await qa.modalTitle() || '').includes('Завершить раскол'), 'диалог раскола открыт кнопкой');
    }
    ok(await page.eval(`document.querySelectorAll('${LAST} input[type=radio]').length`) >= 2, 'в диалоге Split есть выбор происхождения (радио)');
    await qa.setVal(`${LAST} input[type=text]`, 'Colonia');
    // проверка «Продолжить выделение» не закрывает нацию
    await qa.clickIn('Продолжить выделение');
    ok(await qa.modalCount() === 0 && (await qa.state()).phase === 'active', '«Продолжить выделение» закрывает окно, оставляя ход активным');
    await page.clickSel('#btn-play-card'); // кнопка «Завершить Split»
    await page.sleep(200);
    ok((await qa.modalTitle() || '').includes('Завершить раскол'), 'кнопка снова открывает диалог раскола');
    await qa.setVal(`${LAST} input[type=text]`, 'Colonia');
    await qa.clickIn('Создать нацию');
    s = await qa.state();
    ok(s.nations === before.nations + 1 && s.modal === 0, 'новая нация создана из выделенных клеток (наций ' + before.nations + ' → ' + s.nations + ')');
    ok(s.areas.Roma < before.areas.Roma && s.areas.Colonia > 0, 'площади: Roma ' + before.areas.Roma + ' → ' + s.areas.Roma + ', Colonia ' + s.areas.Colonia);
    ok(await page.eval(`(() => { const w = window.__game.world; const c = Object.values(w.nations).find(n => n.name === 'Colonia'); if (!c || w.selectedNationId !== c.id) return false; const o = w.origins[c.originId]; return !!o && o.kind === 'from' && o.parentNationId === ${romaId} && o.parentName === 'Roma' && c.originId !== w.nations[${romaId}].originId; })()`), 'Colonia получила происхождение «От страны Roma» и стала выбранной');
    ok(s.phase === 'done', 'ход завершён (done)');
    await shot('13_after_split');
    await qa.endTurn();
    await errorsClean('B15 Split');
  });

  // ============================================================ B16: Disaster + Age-карта
  await step('B16: Disaster и Age-карты + кнопка End Age', async () => {
    const before = (await qa.state()).totalArea;
    let s = await qa.play('disaster');
    ok(s.phase === 'done', 'Disaster завершает карту');
    ok(s.totalArea < before, 'Disaster стирает клетки: ' + before + ' → ' + s.totalArea);
    await qa.endTurn();

    for (const [cardId, ageKey] of [['age_conquest', 'conquest'], ['age_division', 'division'], ['age_unity', 'unity']]) {
      s = await qa.play(cardId);
      ok(s.epoch === ageKey && s.phase === 'done', cardId + ' → эпоха ' + s.epoch);
      const age = await page.eval(`document.querySelector('#btn-end-age')`);
      const btn = await page.eval(`(() => { const b = document.querySelector('#btn-end-age'); return { hidden: b.classList.contains('hidden'), text: b.textContent }; })()`);
      ok(!btn.hidden && btn.text.includes('Завершить эпоху'), 'кнопка End Age видна: ' + btn.text);
      ok((await page.eval(`document.querySelector('#card-info .card-kicker').textContent`)).includes('Ход'), 'кикер показывает эпоху: ' + await page.eval(`document.querySelector('#card-info .card-kicker').textContent`));
      if (cardId === 'age_conquest') await shot('14_age_conquest');
      await qa.endTurn();
      s = await qa.state();
      ok(s.epoch === ageKey, 'эпоха сохраняется после завершения хода');
      await page.clickSel('#btn-end-age');
      await page.sleep(160);
      s = await qa.state();
      ok(s.epoch === null, 'End Age завершает эпоху (' + cardId + ')');
      ok(await page.eval(`document.querySelector('#btn-end-age').classList.contains('hidden')`), 'кнопка End Age скрыта после завершения эпохи');
    }
    await errorsClean('B16 Disaster / Ages');
  });

  // ============================================================ B17: Refresh, Escape, Random Nation
  await step('B17: Refresh, отмена карты Esc, Random Nation', async () => {
    // Refresh в offer
    await qa.forceCard('expand_small');
    let t0 = (await qa.state()).turn;
    await page.clickSel('#btn-refresh');
    await page.sleep(160);
    let s = await qa.state();
    ok(s.phase === 'offer' && s.cardId && s.turn === t0, 'Refresh в фазе offer выдаёт карту без смены хода: ' + s.cardId);
    // Refresh в active
    await qa.play('expand_small');
    ok((await qa.state()).phase === 'active', 'Expand Small активен');
    ok(await page.eval("document.getElementById('btn-refresh').classList.contains('hidden')"), '«Другая карта» скрыта после розыгрыша (только до розыгрыша)');
    // Esc отменяет карту
    await qa.play('expand_medium');
    ok((await page.eval(`!document.querySelector('#hint').classList.contains('hidden') && document.querySelector('#hint').textContent.includes('ЛКМ') && !document.querySelector('#hint').textContent.includes('Ctrl')`)), 'подсказка в фазе рисования про ЛКМ, без Ctrl');
    await page.key('Escape');
    await page.sleep(160);
    s = await qa.state();
    ok(s.phase === 'offer' && s.action === null, 'Esc отменяет активную карту и возвращает к офферу');
    // [ и ] меняют размер кисти
    const br0 = await page.eval(`window.__game.brushRadius`);
    await page.key(']'); await page.sleep(60); await page.key(']'); await page.sleep(60);
    const br1 = await page.eval(`window.__game.brushRadius`);
    await page.key('['); await page.sleep(60);
    const br2 = await page.eval(`window.__game.brushRadius`);
    ok(br1 === br0 + 2 && br2 === br0 + 1, 'клавиши [ / ] меняют размер кисти: ' + br0 + ' → ' + br1 + ' → ' + br2);
    // Random Nation
    const sel0 = (await qa.state()).selectedId;
    let changed = false;
    for (let i = 0; i < 12 && !changed; i++) { await page.clickSel('#btn-random-nation'); await page.sleep(60); if ((await qa.state()).selectedId !== sel0) changed = true; }
    ok(changed, 'Random Nation переключает выбранную нацию');
    ok((await qa.state()).inspector === 'nation', 'Random Nation открывает инспектор нации');
    await errorsClean('B17 Refresh/Esc/Random');
  });

  // ============================================================ B18: Панель сохранений, сохранение/сценарий, загрузка из меню
  await step('B18: сохранить игру/сценарий, меню, загрузка, удаление', async () => {
    const st0 = await qa.state();
    await qa.panel('saves');
    ok((await qa.modalTitle() || '') === 'Сохранения и сценарии', 'панель «Сохранить» открыла окно сохранений');
    await qa.setVal(`${LAST} .modal-body input[type=text]`, 'QA Save');
    await qa.clickIn('Сохранить игру');
    await page.sleep(300);
    let db = await page.eval(`(async () => { const m = await import('./src/core/save.js'); return { s: (await m.listSaves()).map(x => x.name), sc: (await m.listScenarios()).map(x => x.name) }; })()`);
    ok(db.s.length === 1 && db.s[0] === 'QA Save', 'сохранение «QA Save» записано в IndexedDB: ' + JSON.stringify(db));
    await qa.setVal(`${LAST} .modal-body input[type=text]`, 'QA Scen');
    await qa.clickIn('Сохранить как Scenario');
    await page.sleep(300);
    db = await page.eval(`(async () => { const m = await import('./src/core/save.js'); return { s: (await m.listSaves()).map(x => x.name), sc: (await m.listScenarios()).map(x => x.name) }; })()`);
    ok(db.sc.length === 1 && db.sc[0] === 'QA Scen', 'сценарий «QA Scen» записан: ' + JSON.stringify(db));
    await page.sleep(200);
    let listTxt = await page.eval(`document.querySelector('${LAST} .modal-body').innerText`);
    ok(listTxt.includes('QA Save') && listTxt.includes('QA Scen'), 'список в окне сохранений обновился и показывает обе записи');
    await shot('15_saves_modal');
    // валидация пустого имени
    await qa.setVal(`${LAST} .modal-body input[type=text]`, '   ');
    await qa.clickIn('Сохранить игру');
    await page.sleep(150);
    db = await page.eval(`(async () => { const m = await import('./src/core/save.js'); return (await m.listSaves()).length; })()`);
    ok(db === 1, 'пустое имя сохранения отклоняется (записей по-прежнему 1)');
    ok(await qa.modalCount() === 1, 'окно сохранений осталось открытым после ошибки валидации');
    await qa.closeAllModals();

    // Выход в меню из игры кнопкой «Меню»
    await page.clickSel('#btn-menu');
    await page.sleep(300);
    ok(await page.eval(`!document.querySelector('#menu').classList.contains('hidden')`), 'кнопка «Меню» открывает главное меню поверх игры');
    ok(await page.eval(`!!document.querySelector('#btn-resume-game')`), 'в меню есть кнопка «← Вернуться к игре»');
    await page.clickSel('#btn-resume-game');
    await page.sleep(250);
    ok(await page.eval(`document.querySelector('#menu').classList.contains('hidden')`), '«Вернуться к игре» закрывает меню');
    await page.clickSel('#btn-menu');
    await page.sleep(250);

    // Вкладка Сохранения в меню
    await page.clickSel('.tab[data-tab="saves"]');
    await page.sleep(250);
    ok((await page.eval(`document.querySelector('#save-list').innerText`)).includes('QA Save'), 'вкладка «Сохранения» показывает QA Save');
    await page.setInput('#save-search', 'zzz');
    await page.sleep(180);
    ok((await page.eval(`document.querySelector('#save-list').innerText`)).includes('нет'), 'поиск сохранений фильтрует список');
    await page.setInput('#save-search', 'QA');
    await page.sleep(180);
    ok(await page.eval(`document.querySelectorAll('#save-list .vitem').length`) === 1, 'поиск «QA» находит 1 сохранение');
    await shot('16_menu_saves');
    // Загрузка сохранения из меню
    const savedTurn = st0.turn;
    await qa.clickIn('Загрузить', '#save-list .vitem');
    await page.waitFor('window.__game.world && document.querySelector("#menu").classList.contains("hidden")', { label: 'save loaded' });
    await page.sleep(500);
    let s = await qa.state();
    ok(s && s.turn === savedTurn && s.mapId === 'earth', 'сохранение загружено из меню: ход ' + s.turn + ' (ожидался ' + savedTurn + ')');
    ok(s.nations === st0.nations && s.hasGroups === false, 'состояние восстановлено: наций ' + s.nations);
    ok(await page.eval(`document.querySelector('#menu').classList.contains('hidden') && !document.querySelector('.modal-backdrop')`), 'меню скрыто после загрузки');
    // Инспектор/панели работают после загрузки
    ok(await page.eval(`window.__game.renderer && window.__game.renderer.world === window.__game.world`), 'рендерер переключён на загруженный мир');

    // Вкладка Сценарии: загрузка сценария
    await page.clickSel('#btn-menu');
    await page.sleep(250);
    await page.clickSel('.tab[data-tab="scenarios"]');
    await page.sleep(250);
    ok((await page.eval(`document.querySelector('#scenario-list').innerText`)).includes('QA Scen'), 'вкладка «Сценарии» показывает QA Scen');
    await qa.clickIn('Загрузить', '#scenario-list .vitem');
    await page.waitFor('window.__game.world && document.querySelector("#menu").classList.contains("hidden")', { label: 'scenario loaded' });
    await page.sleep(500);
    s = await qa.state();
    ok(s.turn === savedTurn && s.nations === st0.nations && s.hasGroups === false, 'сценарий загружен: ход ' + s.turn + ', наций ' + s.nations);
    ok(await page.eval(`window.__game.world.forts.length >= 1 && window.__game.world.markers.length >= 1`), 'форты и маркеры восстановлены из сценария');

    // Удаление из меню: сценарий и сохранение
    await page.clickSel('#btn-menu');
    await page.sleep(250);
    await page.clickSel('.tab[data-tab="saves"]');
    await page.sleep(250);
    await qa.clickIn('Удалить', '#save-list .vitem');
    ok((await qa.modalTitle() || '').includes('Удалить сохранение'), 'подтверждение удаления сохранения');
    await qa.clickFootDanger();
    await page.sleep(250);
    ok((await page.eval(`document.querySelector('#save-list').innerText`)).includes('Сохранений пока нет'), 'сохранение удалено из списка меню');
    await page.clickSel('.tab[data-tab="scenarios"]');
    await page.sleep(250);
    await qa.clickIn('Удалить', '#scenario-list .vitem');
    ok((await qa.modalTitle() || '').includes('Удалить сценарий'), 'подтверждение удаления сценария');
    await qa.clickFootDanger();
    await page.sleep(250);
    ok((await page.eval(`document.querySelector('#scenario-list').innerText`)).includes('Сценариев пока нет'), 'сценарий удалён из списка меню');
    db = await page.eval(`(async () => { const m = await import('./src/core/save.js'); return { s: (await m.listSaves()).length, sc: (await m.listScenarios()).length }; })()`);
    ok(db.s === 0 && db.sc === 0, 'IndexedDB: сохранений и сценариев 0');
    await errorsClean('B18 сохранения');
  });

  // ============================================================ B19: Map Maker
  await step('B19: Map Maker — создание, кисти, Bucket/очистка, Undo/Redo, сохранение, игра, удаление', async () => {
    // из главного меню (сейчас меню открыто)
    await page.clickSel('.tab[data-tab="maker"]');
    await page.sleep(200);
    await page.clickSel('#btn-open-maker');
    await page.sleep(350);
    ok((await qa.modalTitle() || '') === 'Редактор карт — новая карта', 'Map Maker открыт из меню: «новая карта»');
    ok(await page.eval(`document.querySelectorAll('${LAST} .biome-btn').length`) === 10, 'в палитре 10 кнопок: Вода + 8 биомов + Bucket');
    ok(await page.eval(`!!document.querySelector('${LAST} #maker-canvas')`), 'канвас редактора #maker-canvas на месте');
    await shot('17_mapmaker_empty');
    // размер 120×90
    await page.eval(`(() => { const r = document.querySelector('${LAST} .maker-toolbar'); const nums = r.querySelectorAll('input[type=number]'); nums[0].value = '120'; nums[1].value = '100'; })()`);
    await qa.clickIn('Применить размер');
    await page.sleep(250);
    // имя
    await page.setInput(`${LAST} .maker-toolbar input[type=text]`, 'QA Island');
    // выбираем биом (вторая кнопка — первый биом) и рисуем мышью
    await page.clickSel(`${LAST} .biome-btn:nth-of-type(2)`);
    await page.sleep(80);
    let rect = await page.eval(`(() => { const r = document.querySelector('${LAST} #maker-canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    info('канвас редактора: ' + JSON.stringify(rect));
    await page.drag([[rect.x + rect.w * 0.3, rect.y + rect.h * 0.5], [rect.x + rect.w * 0.35, rect.y + rect.h * 0.52], [rect.x + rect.w * 0.42, rect.y + rect.h * 0.5], [rect.x + rect.w * 0.5, rect.y + rect.h * 0.46]], { stepDelay: 25 });
    await page.sleep(200);
    // сохранить при наличии суши? Сначала проверим, что пустая карта не сохраняется
    await qa.clickIn('Очистить в воду');
    await page.sleep(120);
    await qa.clickIn('Сохранить карту');
    await page.sleep(200);
    let toastTxt = await page.eval(`document.querySelector('#toasts')?.innerText || ''`);
    ok((await qa.modalTitle() || '').includes('Редактор карт') && toastTxt.includes('нет суши'), 'очищенная карта не сохраняется: «' + toastTxt.trim().split('\n').pop() + '»');
    // Undo кнопкой — возвращаем нарисованное
    await qa.clickIn('↩ Отменить');
    await page.sleep(120);
    // Ctrl+Z (клавиатура) — снова пусто
    await page.key('z', { modifiers: 2 });
    await page.sleep(150);
    await qa.clickIn('Сохранить карту');
    await page.sleep(200);
    ok((await qa.modalTitle() || '').includes('Редактор карт'), 'после Ctrl+Z (отмена возврата) карта снова без суши и не сохраняется');
    // Ctrl+Y (redo) — суша вернулась, сохранение проходит
    await page.key('y', { modifiers: 2 });
    await page.sleep(150);
    await qa.clickIn('Сохранить карту');
    await page.waitFor(`!document.querySelector('${LAST}') || !document.querySelector('${LAST}').textContent.includes('Редактор карт')`, { label: 'saved' });
    await page.sleep(350);
    ok(await qa.modalCount() === 0, 'карта сохранена (модалка закрылась): Undo/Redo работают');
    let recs = await page.eval(`(async () => { const m = await import('./src/core/save.js'); const rs = await m.listCustomMaps(); const full = []; for (const r of rs) full.push(await m.getCustomMap(r.id)); return full.map(r => ({ id: r.id, name: r.name, w: r.width, h: r.height, polys: r.polygons ? r.polygons.length : 0, land: [...r.grid].filter(c => c !== '0').length })); })()`);
    ok(recs.length === 1 && recs[0].name === 'QA Island', 'пользовательская карта «QA Island» в IndexedDB');
    ok(recs[0].w === 120 && recs[0].h === 100, 'применён размер 120×100: ' + recs[0].w + '×' + recs[0].h);
    ok(recs[0].land > 0 && recs[0].polys > 0, 'у карты есть суша (' + recs[0].land + ' клеток) и векторные полигоны (' + recs[0].polys + ')');
    await page.sleep(250);
    let cTxt = await page.eval(`document.querySelector('#custom-map-list').innerText`);
    ok(cTxt.includes('QA Island') && cTxt.includes('120×100'), 'список пользовательских карт в меню обновился: ' + JSON.stringify(cTxt.slice(0, 80)));
    await shot('18_menu_custom_map');

    // редактирование
    await qa.clickIn('Редактировать', '#custom-map-list .vitem');
    await page.sleep(350);
    ok((await qa.modalTitle() || '') === 'Редактор карт — редактирование «QA Island»', 'повторное открытие: «редактирование QA Island»');
    ok(await page.eval(`document.querySelector('${LAST} .maker-toolbar input[type=number]').disabled === true`), 'в режиме редактирования размер заблокирован');
    // рисуем ещё и проверяем кнопку Redo/Undo в edit + отмена
    rect = await page.eval(`(() => { const r = document.querySelector('${LAST} #maker-canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    await page.drag([[rect.x + rect.w * 0.6, rect.y + rect.h * 0.3], [rect.x + rect.w * 0.7, rect.y + rect.h * 0.35]], { stepDelay: 25 });
    await page.sleep(120);
    await qa.clickIn('Сохранить карту');
    await page.sleep(450);
    ok(await qa.modalCount() === 0, 'изменённая карта сохранена');
    recs = await page.eval(`(async () => { const m = await import('./src/core/save.js'); const rs = await m.listCustomMaps(); return rs.length; })()`);
    ok(recs === 1, 'редактирование обновляет ту же запись, а не создаёт новую (карт: ' + recs + ')');

    // игра на пользовательской карте
    await page.sleep(200);
    await qa.clickIn('Играть', '#custom-map-list .vitem');
    await page.sleep(350);
    if (await qa.modalCount() > 0 && (await qa.modalTitle() || '').includes('Начать новую')) { await qa.clickIn('Начать новую'); await page.sleep(500); }
    await page.waitFor('window.__game.world && document.querySelectorAll("#modal-root .modal-backdrop").length > 0', { label: 'custom map first nation' });
    await page.sleep(400);
    ok((await qa.modalTitle() || '').includes('первую нацию'), 'на пользовательской карте открылось окно первой нации');
    await page.setInput(`${LAST} input[type=text]`, 'Islanders');
    await qa.clickIn('Начать игру');
    await page.waitFor('window.__game.world && !document.querySelector("#modal-root .modal-backdrop")', { label: 'custom game' });
    await page.sleep(450);
    let s = await qa.state();
    ok(s && s.grid[0] === 120 && s.grid[1] === 100, 'мир на пользовательской карте 120×100: ' + JSON.stringify(s && s.grid));
    ok(s.land === recs.land || s.land > 0, 'суша пользовательской карты загружена: ' + s.land + ' клеток');
    info('world.mapId=' + s.mapId);
    ok(await page.eval(`window.__game.renderer._hasPolygons === true || (window.__game.renderer._coastPath && true)`) === true, 'рендерер использует векторные берега пользовательской карты');
    // завершаем первый шаг рисования и открываем колоду
    await page.eval("(() => { const g = window.__game, w = g.world; let idx = -1; for (let i = 0; i < w.biomes.length && idx < 0; i++) { if (!w.biomes[i] || w.owner[i] !== 0) continue; const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW; if (gx > w.gridW * 0.2 && gx < w.gridW * 0.8 && gy > w.gridH * 0.2 && gy < w.gridH * 0.8) idx = i; } const c = w.cellCenter(idx); for (let k = 0; k < 5; k++) { w.startStroke(c.x + k * 6, c.y, 12, {}); w.endStroke(); } g.onWorldChanged({ borders: true, labels: true }); g.refreshUI(); return true; })()");
    await page.sleep(200);
    await page.clickSel('#btn-play-card');
    await page.sleep(350);
    await page.eval("(() => { const b = [...document.querySelectorAll('.modal-foot .btn')].find(x => x.textContent.trim() === 'Пропустить'); if (b) b.click(); return !!b; })()");
    await page.sleep(250);
    // рисуем Expand
    s = await qa.play('expand_large');
    const a0 = s.totalArea;
    await qa.drawUnclaimed(6, 4);
    s = await qa.state();
    ok(s.totalArea > a0, 'на пользовательской карте можно рисовать: +' + (s.totalArea - a0) + ' клеток');
    await shot('19_custom_map_game');
    await qa.endTurn();
    // выйти в меню и удалить карту
    await page.clickSel('#btn-menu');
    await page.sleep(300);
    await page.clickSel('.tab[data-tab="maker"]');
    await page.sleep(250);
    await qa.clickIn('Удалить', '#custom-map-list .vitem');
    ok((await qa.modalTitle() || '').includes('Удалить карту'), 'подтверждение удаления пользовательской карты');
    await qa.clickFootDanger();
    await page.sleep(250);
    ok((await page.eval(`document.querySelector('#custom-map-list').innerText.toLowerCase()`)).includes('пока нет'), 'пользовательская карта удалена, список пуст');
    recs = await page.eval(`(async () => { const m = await import('./src/core/save.js'); return (await m.listCustomMaps()).length; })()`);
    ok(recs === 0, 'IndexedDB: пользовательских карт 0');
    await errorsClean('B19 Map Maker');
  });

  // ============================================================ B20: остальные 7 карт
  await step('B20: остальные 7 официальных карт (загрузка, суша, берега, рисование)', async () => {
    const maps = ['flooded_earth', 'pangea', 'afro_eurasia', 'east_asia', 'north_sea', 'west_africa', 'north_america'];
    for (const id of maps) {
      page.clearErrors();
      await page.navigate(BASE + '?map=' + id, { waitMs: 300 });
      await page.waitFor('window.__game && window.__game.world', { timeoutMs: 15000, label: 'world ' + id });
      await page.sleep(600);
      await qa.installHelpers();
      let s = await qa.state();
      // окно первой нации могло открыться поверх — закрываем через «Начать игру»
      if (await qa.modalCount() > 0) {
        await shot('map_' + id + '_dialog');
        await qa.clickIn('Начать игру');
        await page.waitFor('window.__game.world && !document.querySelector("#modal-root .modal-backdrop")', { timeoutMs: 8000, label: 'start ' + id });
        await page.sleep(400);
        s = await qa.state();
      }
      ok(s.mapId === id && s.grid[0] >= 100 && s.land > 0 && s.land / (s.grid[0] * s.grid[1]) > 0.08, id + ': карта ' + s.grid.join('×') + ', суша ' + (100 * s.land / (s.grid[0] * s.grid[1])).toFixed(1) + '%');
      const rinfo = await page.eval(`(() => { const g = window.__game, r = g.renderer; return { polys: r._hasPolygons === true, coast: !!r.coastPath || !!r._coastPath, canvas: [document.querySelector('#map-canvas').width, document.querySelector('#map-canvas').height] }; })()`);
      ok(rinfo.polys, id + ': рендерер построил векторные берега (rendered ' + rinfo.canvas.join('×') + ')');
      if (s.nations === 0) {
        await page.eval(`(() => { window.__game.openFirstNationDialog(); })()`);
        await page.sleep(350);
        if (await qa.modalCount() > 0) { await qa.clickIn('Начать игру'); await page.sleep(350); }
        s = await qa.state();
      }
      ok(s.nations >= 1 && s.selectedId, id + ': нация создана для игры (' + s.selectedName + ')');
      // первый шаг: рисуем стартовую территорию, «Готово», пропускаем обучение
      if (await page.eval('window.__game.world.isFirstDraw()')) {
        await page.eval("(() => { const g = window.__game, w = g.world; let idx = -1; for (let i = 0; i < w.biomes.length && idx < 0; i++) { if (!w.biomes[i] || w.owner[i] !== 0) continue; const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW; if (gx > w.gridW * 0.3 && gx < w.gridW * 0.7 && gy > w.gridH * 0.3 && gy < w.gridH * 0.7) idx = i; } if (idx < 0) return false; const c = w.cellCenter(idx); for (let k = 0; k < 5; k++) { w.startStroke(c.x + k * 6, c.y, 12, {}); w.endStroke(); } g.onWorldChanged({ borders: true, labels: true }); g.refreshUI(); return true; })()");
        await page.sleep(200);
        await page.clickSel('#btn-play-card');
        await page.sleep(350);
        await page.eval("(() => { const b = [...document.querySelectorAll('.modal-foot .btn')].find(x => x.textContent.trim() === 'Пропустить'); if (b) b.click(); return !!b; })()");
        await page.sleep(250);
        s = await qa.state();
      }
      let s2 = await qa.play('expand_large');
      const a0 = s2.totalArea;
      const cell = await page.eval(`window.__qa.screenCell({ unclaimed: true, inland: true, radius: 2, minX: 60, maxX: 1100, minY: 140, maxY: 720 })`);
      if (cell) {
        const pts = await page.eval(`window.__qa.strokePoints(${JSON.stringify(cell)}, 6, 5, 0)`);
        await page.drag(pts, { stepDelay: 16 });
        await page.sleep(300);
        const s3 = await qa.state();
        ok(s3.totalArea > a0, id + ': рисование Expand работает (+' + (s3.totalArea - a0) + ' клеток)');
        // клик по своей территории → инспектор
        await qa.selectNation(s3.selectedId);
        ok((await qa.state()).inspector === 'nation', id + ': клик по территории открывает инспектор');
      } else {
        await shot('map_' + id + '_no_cell');
        ok(false, id + ': не найдена нейтральная клетка в глубине суши на экране');
      }
      if (['pangea', 'flooded_earth', 'afro_eurasia', 'north_america'].includes(id)) await shot('30_map_' + id);
      const errs = page.errors.slice(); page.clearErrors();
      ok(errs.length === 0, id + ': ошибок консоли/сети нет' + (errs.length ? ' — ' + errs.map(e => e.text).join(' | ').slice(0, 300) : ''));
    }
  });

  // ---- итог
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) console.log('Failures:\n' + failures.slice(0, 40).map(f => ' - ' + f).join('\n'));
} finally {
  await close();
}
process.exit(failed ? 1 : 0);
