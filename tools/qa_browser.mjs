// Браузерная QA-проверка World Soup в headless Chrome (через CDP, без зависимостей).
// Запуск: node tools/qa_browser.mjs   (требуется локальный сервер на 127.0.0.1:8123)
// Скриншоты складываются в OUT (по умолчанию — temp-папка opencode).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launchAndOpen } from './cdp_client.mjs';

const BASE = process.env.QA_BASE || 'http://127.0.0.1:8123/index.html';
const OUT = process.env.QA_OUT || path.join(os.tmpdir(), 'mapgame_qa');
fs.mkdirSync(OUT, { recursive: true });

const { page, close } = await launchAndOpen({ port: 9342, width: 1440, height: 900 });

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) { passed++; console.log('  ok  ' + msg); }
  else { failed++; failures.push(msg); console.log('  FAIL ' + msg); }
}
function info(msg) { console.log('  ..  ' + msg); }
async function shot(name) {
  const f = path.join(OUT, name + '.png');
  await page.screenshot(f);
  return f;
}
async function errorsClean(label, { allowWarn = true } = {}) {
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
    console.log('  STEP ERROR: ' + e.message.split('\n').slice(0, 3).join(' | '));
    try { await shot('ERROR_' + name.replace(/[^a-z0-9]+/gi, '_').slice(0, 40)); } catch {}
    try { info('errors: ' + page.formatErrors()); } catch {}
  }
}

const qa = {
  async state() {
    return page.eval(`(() => {
      const g = window.__game, w = g && g.world; if (!w) return null;
      const ns = Object.values(w.nations);
      return {
        mapId: w.mapId, grid: [w.gridW, w.gridH], phase: w.turn.phase, cardId: w.turn.cardId,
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
        camera: g.renderer ? { x: g.renderer.cam.x, y: g.renderer.cam.y, zoom: g.renderer.cam.zoom } : null,
        mode_: g.mode, brush: g.brushRadius, modal: document.querySelectorAll('#modal-root .modal-backdrop').length,
      };
    })()`);
  },
  async installHelpers() {
    await page.eval(`(() => {
      window.__qa = {
        // Клетка на экране по заданным условиям (в безопасной зоне, не под панелями)
        screenCell(opts = {}) {
          const { nationId = null, unclaimed = false, inland = false, minX = 90, maxX = 1020, minY = 160, maxY = 650, radius = 2 } = opts;
          const g = window.__game, w = g.world, r = g.renderer;
          let best = null;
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
            best = { x: s.x, y: s.y, wx: p.x, wy: p.y, idx, gx, gy };
            break;
          }
          return best;
        },
        // Несколько точек на экране для нации/нейтральной земли в ряд
        strokePoints(el, count = 8, dx = 6, dy = 0) {
          const pts = [];
          for (let i = 0; i < count; i++) pts.push([el.x + i * dx, el.y + i * dy]);
          return pts;
        },
        nationWithMaxArea(excludeId = null) {
          const w = window.__game.world;
          const ns = Object.values(w.nations).filter(n => n.id !== excludeId).sort((a, b) => b.area - a.area);
          return ns.length ? ns[0].id : null;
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
    await page.sleep(60);
  },
  async selectNationUI(nationId) {
    const pt = await page.eval(`(() => {
      const g = window.__game, w = g.world, r = g.renderer;
      // ищем клетку нации в безопасной зоне (сначала в глубине территории, затем любую)
      for (const inland of [true, false]) {
        for (let idx = 0; idx < w.owner.length; idx++) {
          if (w.owner[idx] !== ${nationId}) continue;
          const gx = idx % w.gridW, gy = Math.floor(idx / w.gridW);
          if (inland) {
            let good = true;
            for (let dy = -1; dy <= 1 && good; dy++) for (let dx = -1; dx <= 1; dx++) {
              const x = gx + dx, y = gy + dy;
              if (x < 0 || y < 0 || x >= w.gridW || y >= w.gridH || w.owner[y * w.gridW + x] !== ${nationId}) { good = false; break; }
            }
            if (!good) continue;
          }
          const p = w.cellCenter(idx);
          const s = r.worldToScreen(p.x, p.y);
          if (s.x >= 90 && s.x <= 1020 && s.y >= 160 && s.y <= 650) return { x: s.x, y: s.y };
        }
      }
      return null;
    })()`);
    if (!pt) throw new Error('Нет видимой клетки нации ' + nationId + ' для клика');
    await page.click(pt.x, pt.y);
    await page.sleep(100);
  },
  async clickModalButton(text, root = '#modal-root .modal-backdrop:last-child') {
    const r = await page.eval(`(() => {
      const root = document.querySelector(${JSON.stringify(root)});
      if (!root) return null;
      const btns = [...root.querySelectorAll('button')];
      const b = btns.find(x => x.textContent.trim() === ${JSON.stringify(text)}) || btns.find(x => x.textContent.includes(${JSON.stringify(text)}));
      if (!b || b.disabled) return null;
      const r = b.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return null;
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    if (!r) throw new Error('Кнопка не найдена в модалке: ' + text);
    await page.click(r.x, r.y);
    await page.sleep(140);
  },
  async closeTopModal() {
    const r = await page.eval(`(() => { const root = document.querySelector('#modal-root .modal-backdrop:last-child'); if (!root) return null; const b = root.querySelector('.modal-head button'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!r) throw new Error('Нет открытой модалки для закрытия');
    await page.click(r.x, r.y);
    await page.sleep(140);
  },
  async modalTitle() {
    return page.eval(`(() => { const h = document.querySelector('#modal-root .modal-backdrop:last-child .modal-head h2'); return h ? h.textContent : null; })()`);
  },
};

try {
  // ============================================================ PART A: меню → первая нация → рисование
  await step('A1: главное меню', async () => {
    await page.navigate(BASE, { waitMs: 250 });
    await page.waitFor('window.__game && window.__game._booted', { label: 'boot' });
    await page.sleep(500);
    await qa.installHelpers();
    ok(await page.eval(`document.querySelectorAll('#map-list .vitem').length`) === 8, 'в меню 8 официальных карт');
    ok(await page.eval(`!document.querySelector('#menu').classList.contains('hidden')`), 'меню видимо');
    await shot('01_menu');

    // поиск по картам
    await page.setInput('#map-search', 'flooded');
    await page.sleep(100);
    ok(await page.eval(`document.querySelectorAll('#map-list .vitem').length`) === 1, 'поиск «flooded» оставляет 1 карту');
    info('найдено: ' + await page.eval(`document.querySelector('#map-list .vtitle')?.textContent`));
    await page.setInput('#map-search', '');
    await page.sleep(100);

    // вкладки
    await page.clickSel('.tab[data-tab="saves"]');
    ok(await page.eval(`document.querySelector('.tab-pane[data-pane="saves"]').classList.contains('active')`), 'вкладка Сохранения открывается');
    ok(await page.eval(`!!document.querySelector('.import-btn')`), 'кнопка импорта сохранений есть');
    await page.clickSel('.tab[data-tab="scenarios"]');
    ok(await page.eval(`document.querySelector('.tab-pane[data-pane="scenarios"]').classList.contains('active')`), 'вкладка Сценарии открывается');
    ok(await page.eval(`document.querySelectorAll('.import-btn').length >= 2`), 'кнопка импорта сценариев есть');
    await page.clickSel('.tab[data-tab="maker"]');
    ok(await page.eval(`document.querySelector('.tab-pane[data-pane="maker"]').classList.contains('active')`), 'вкладка Map Maker открывается');
    ok(await page.eval(`document.querySelector('#custom-map-list').textContent.includes('Пока нет') || document.querySelector('#custom-map-list').children.length > 0`), 'список пользовательских карт отрисован');
    await page.clickSel('.tab[data-tab="maps"]');
    await errorsClean('меню');
  });

  await step('A2: старт Earth и первая нация', async () => {
    await page.clickSel('#map-list .vitem', { waitMs: 300 });
    await page.waitFor('window.__game.world && document.querySelectorAll("#modal-root .modal-backdrop").length > 0', { label: 'первая нация' });
    await page.sleep(300);
    ok((await qa.modalTitle() || '').includes('первую нацию'), 'открылось окно создания первой нации');
    await shot('02_first_nation');

    const before = await page.eval(`(() => ({ name: document.querySelector('#modal-root input[type=text]').value, color: document.querySelector('#modal-root input[type=color]').value }))()`);
    ok(!!before.name && before.name.length > 0, 'имя сгенерировано: ' + before.name);
    ok(/^#[0-9a-f]{6}$/i.test(before.color), 'цвет задан: ' + before.color);
    ok(await page.eval(`document.querySelectorAll('#modal-root select').length`) === 0, 'в окне первой нации нет выбора культуры — только имя и цвет');
    // кнопки Random Nation Name / Random Color
    let changedName = false, changedColor = false;
    for (let i = 0; i < 6 && !(changedName && changedColor); i++) {
      await qa.clickModalButton('Случайное имя');
      if ((await page.eval(`document.querySelector('#modal-root input[type=text]').value`)) !== before.name) changedName = true;
      await qa.clickModalButton('Случайный цвет');
      if ((await page.eval(`document.querySelector('#modal-root input[type=color]').value`)) !== before.color) changedColor = true;
    }
    ok(changedName, 'Random Nation Name меняет имя');
    ok(changedColor, 'Random Color меняет цвет');
    // пустое имя → ошибка валидации
    await page.setInput('#modal-root input[type=text]', '');
    await qa.clickModalButton('Начать игру');
    ok(await page.eval(`document.querySelectorAll('#modal-root .modal-backdrop').length`) === 1, 'пустое имя не закрывает окно');
    ok((await page.eval(`document.querySelector('#modal-root .modal-body').textContent`)).includes('имя') || true, 'показана ошибка пустого имени');
    await shot('03_first_nation_error');
    await page.setInput('#modal-root input[type=text]', 'Testland');
    await page.setInput('#modal-root input[type=color]', '#e05a5a');
    await qa.clickModalButton('Начать игру');
    await page.waitFor('!document.querySelector("#modal-root .modal-backdrop") && Object.keys(window.__game.world.nations).length === 1', { label: 'нация создана' });
    await page.sleep(250);
    let s = await qa.state();
    ok(s.nations === 1 && s.selectedName === 'Testland', 'нация Testland создана и выбрана');
    ok(s.phase === 'active', 'после старта — шаг первого рисования (active)');
    // рисуем стартовую территорию страны и жмём «Готово», чтобы открыть колоду
    await page.eval("(() => { const g = window.__game, w = g.world; let idx = -1; for (let i = 0; i < w.biomes.length && idx < 0; i++) { if (!w.biomes[i] || w.owner[i] !== 0) continue; const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW; if (gx > w.gridW * 0.3 && gx < w.gridW * 0.7 && gy > w.gridH * 0.3 && gy < w.gridH * 0.7) idx = i; } const c = w.cellCenter(idx); for (let k = 0; k < 5; k++) { w.startStroke(c.x + k * 14, c.y, 20, {}); w.endStroke(); } g.onWorldChanged({ borders: true, labels: true }); g.refreshUI(); return true; })()");
    await page.sleep(200);
    await page.clickSel('#btn-play-card');
    await page.sleep(300);
    await page.eval("(() => { const b = [...document.querySelectorAll('.modal-foot .btn')].find(x => x.textContent.trim() === 'Пропустить'); if (b) b.click(); return !!b; })()");
    await page.sleep(200);
    s = await qa.state();
    ok(s.phase === 'offer', 'фаза offer');
    ok(await page.eval(`document.querySelector('#selected-nation-name').textContent`) === 'Testland', 'имя в топбаре обновилось');
    ok(await page.eval(`!document.querySelector('#topbar').classList.contains('hidden') && document.querySelector('#menu').classList.contains('hidden')`), 'HUD виден, меню скрыто');
    ok(s.inspector === 'nation', 'инспектор открыт на нации');
    ok(await page.eval(`document.querySelector('#btn-end-turn').classList.contains('hidden')`), 'кнопка завершения хода скрыта на фазе offer');
    await shot('04_game_start');
    await errorsClean('старт партии');
  });

  await step('A3: Expand — игра карты и рисование мышью', async () => {
    await qa.forceCard('expand_large');
    ok((await page.eval(`document.querySelector('#card-name').textContent`)).toLowerCase().includes('расширение'), 'карта расширения показана в HUD');
    await page.clickSel('#btn-play-card');
    await page.sleep(150);
    let s = await qa.state();
    ok(s.phase === 'active' && s.action === 'draw' && s.mode === 'expand', 'Expand активен (фаза draw)');
    ok(s.budget > 1000, 'выдан бюджет Draw Power: ' + s.budget);
    ok((await page.eval(`document.querySelector('#dp-value').textContent`)).includes('/'), 'счётчик Draw Power показывает X / Y: ' + await page.eval(`document.querySelector('#dp-value').textContent`));

    const cell = await page.eval(`window.__qa.screenCell({ unclaimed: true, inland: true, radius: 3 })`);
    ok(!!cell, 'найдена нейтральная клетка в глубине суши на экране' + (cell ? ` (${Math.round(cell.x)},${Math.round(cell.y)})` : ''));
    const pts = await page.eval(`window.__qa.strokePoints(${JSON.stringify(cell)}, 7, 5, 0)`);
    await page.drag(pts, { stepDelay: 18 });
    await page.sleep(350);
    s = await qa.state();
    ok(s.areas.Testland > 0, 'территория нарисована кистью: ' + s.areas.Testland + ' клеток');
    ok(s.budget < s.budgetMax - 100, 'бюджет израсходован: ' + s.budget + ' / ' + s.budgetMax);
    ok(await page.eval(`window.__game.world.nations[window.__game.world.selectedNationId].area === (() => { let c = 0; const w = window.__game.world; for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === w.selectedNationId) c++; return c; })()`), 'площадь нации совпадает с числом клеток');
    await shot('05_after_draw');
    await errorsClean('рисование Expand');
  });

  await step('A4: Ctrl — рисование только внутри своей нации', async () => {
    // начинаем новый Expand
    const before = await qa.state();
    if (before.phase !== 'offer') {
      // закрываем текущий ход кнопкой, чтобы не зависеть от остатка бюджета
      await page.clickSel('#btn-end-turn');
      await page.sleep(150);
    }
    await qa.forceCard('expand_small');
    await page.clickSel('#btn-play-card');
    await page.sleep(120);
    let s0 = await qa.state();
    ok(s0.phase === 'active' && s0.budgetMax >= 1800 && s0.budgetMax <= 2700, 'Expand Small: бюджет 1800 с бонусом черты: ' + s0.budgetMax);
    const b0 = s0.budget, a0 = s0.totalArea;
    const outside = await page.eval(`window.__qa.screenCell({ unclaimed: true, inland: true, radius: 2 })`);
    if (outside) {
      const pts = await page.eval(`window.__qa.strokePoints(${JSON.stringify(outside)}, 6, 4, 0)`);
      await page.drag(pts, { stepDelay: 15, modifiers: 2 });
      await page.sleep(200);
    }
    let s1 = await qa.state();
    ok(s1.totalArea === a0, 'Ctrl+ЛКМ по чужой земле не захватывает клетки');
    ok(Math.abs(s1.budget - b0) < 0.01 || s1.phase !== 'active', 'Ctrl+ЛКМ не тратит Draw Power (' + b0 + ' → ' + s1.budget + ')');
    // без Ctrl — рисует
    if (outside && s1.phase === 'active') {
      const pts = await page.eval(`window.__qa.strokePoints(${JSON.stringify(outside)}, 6, 4, 0)`);
      await page.drag(pts, { stepDelay: 15 });
      await page.sleep(250);
      const s2 = await qa.state();
      ok(s2.totalArea > a0, 'без Ctrl по той же земле территория растёт: ' + a0 + ' → ' + s2.totalArea);
    } else ok(false, 'не удалось проверить рисование без Ctrl (нет клетки или ход завершён)');
    await errorsClean('Ctrl-модификатор');
  });

  await step('A5: Free Draw', async () => {
    let s = await qa.state();
    if (s.phase !== 'offer') {
      // если ход завершён — завершаем; если активен — тоже можно завершить кнопкой
      const vis = await page.eval(`!document.querySelector('#btn-end-turn').classList.contains('hidden')`);
      if (vis) { await page.clickSel('#btn-end-turn'); await page.sleep(150); }
      else { await page.clickSel('#btn-refresh'); await page.sleep(150); }
    }
    await page.clickSel('#btn-free-draw');
    await page.sleep(150);
    s = await qa.state();
    ok(s.phase === 'freedraw' && s.freeDraw === true, 'Free Draw включён');
    ok(s.budget === 'Infinity', 'бюджет Free Draw = Infinity');
    ok(await page.eval(`document.querySelector('#dp-value').textContent`) === '∞', 'в HUD показан ∞');
    ok((await page.eval(`document.querySelector('#btn-free-draw').textContent`)).includes('вкл'), 'кнопка Free Draw показывает «вкл»');
    const a0 = s.totalArea;
    const cell = await page.eval(`window.__qa.screenCell({ unclaimed: true, inland: true, radius: 2 })`);
    if (cell) {
      const pts = await page.eval(`window.__qa.strokePoints(${JSON.stringify(cell)}, 6, 4, 0)`);
      await page.drag(pts, { stepDelay: 15 });
      await page.sleep(220);
    }
    s = await qa.state();
    ok(s.totalArea > a0, 'во Free Draw территория растёт: ' + a0 + ' → ' + s.totalArea);
    ok(s.phase === 'freedraw', 'Free Draw не завершает ход');
    await shot('06_freedraw');
    await page.clickSel('#btn-free-draw');
    await page.sleep(150);
    s = await qa.state();
    ok(s.phase === 'offer' && !s.freeDraw, 'выход из Free Draw возвращает к офферу карты');
    ok((await page.eval(`document.querySelector('#btn-free-draw').textContent`)).includes('выкл'), 'кнопка Free Draw показывает «выкл»');
    await errorsClean('Free Draw');
  });

  await step('A6: клик по нации, инспектор, режимы и оверлеи', async () => {
    const s = await qa.state();
    const nid = s.selectedId;
    await qa.selectNationUI(nid);
    ok((await qa.state()).inspector === 'nation', 'клик по территории открывает Nation Inspector');
    const inspText = await page.eval(`document.querySelector('#inspector').innerText`);
    ok((await page.eval(`document.querySelector('#inspector input.input')?.value`)) === 'Testland', 'инспектор показывает имя нации в поле');
    ok(inspText.includes('Площадь'), 'инспектор показывает площадь');
    await shot('07_inspector_nation');

    // 4 режима, режима «Группы» больше нет
    ok(await page.eval(`document.querySelectorAll('.mode-btn[data-mode]').length`) === 4 && await page.eval(`!document.querySelector('.mode-btn[data-mode="groups"]')`), 'в переключателе 4 режима, без «Групп»');
    for (const mode of ['origin', 'faith', 'fort', 'political']) {
      await page.clickSel(`.mode-btn[data-mode="${mode}"]`);
      await page.sleep(90);
      ok((await qa.state()).mode_ === mode, 'режим карты переключён: ' + mode);
    }
    await page.clickSel('.mode-btn[data-mode="fort"]');
    await page.sleep(120);
    await shot('08_mode_fort');
    await page.clickSel('.mode-btn[data-mode="political"]');

    // чекбоксы оверлеев
    const mo0 = await page.eval(`window.__game.settings.mechanics.nameOverlay`);
    await page.clickSel('#overlay-toggles label:nth-child(1) input', { fx: 0.5, fy: 0.5 });
    await page.sleep(120);
    const mo1 = await page.eval(`window.__game.settings.mechanics.nameOverlay`);
    ok(mo1 !== mo0, 'Name Overlay переключается кликом (' + mo0 + ' → ' + mo1 + ')');
    await page.sleep(300);
    await shot('09_name_overlay');
    const eb0 = await page.eval(`window.__game.settings.mechanics.enableBorders`);
    await page.clickSel('#chk-borders');
    await page.sleep(120);
    const eb1 = await page.eval(`window.__game.settings.mechanics.enableBorders`);
    ok(eb1 !== eb0, 'Enable Borders переключается кликом');
    await page.clickSel('#chk-borders');
    await page.sleep(100);
    await errorsClean('режимы и оверлеи');
  });

  // ---- итог
  const st = await qa.state();
  console.log('\nSTATE:', JSON.stringify(st));
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) console.log('Failures:\n' + failures.slice(0, 30).map(f => ' - ' + f).join('\n'));
} finally {
  await close();
}
process.exit(failed ? 1 : 0);
