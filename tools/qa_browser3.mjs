// Браузерная QA (часть C): крайние случаи и вёрстка —
//   раскладка инспектора/боковых кнопок/тостов, End Turn в фазе offer, нулевой бюджет,
//   рисование в фазе done, Esc/повторное открытие Split и New Nation, удаление нации с открытым инспектором,
//   fortRadius из настроек, подписи маркеров, панорамирование ПКМ и пробел+ЛКМ.
// Запуск: node tools/qa_browser3.mjs   (нужен сервер на 127.0.0.1:8123)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launchAndOpen } from './cdp_client.mjs';

const BASE = process.env.QA_BASE || 'http://127.0.0.1:8123/index.html';
const OUT = process.env.QA_OUT || path.join(os.tmpdir(), 'mapgame_qa');
fs.mkdirSync(OUT, { recursive: true });

const { page, close } = await launchAndOpen({ port: 9346, width: 1440, height: 900, gpu: process.env.QA_SOFTWARE !== '1' });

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
      return {
        phase: w.turn.phase, cardId: w.turn.cardId, turn: w.turnNumber,
        action: w.turn.action ? w.turn.action.kind : null,
        mode: w.turn.action ? w.turn.action.mode : null,
        budget: Number.isFinite(w.turn.budget) ? Math.round(w.turn.budget * 100) / 100 : String(w.turn.budget),
        nations: ns.length, nationIds: ns.map(n => n.id), nationNames: ns.map(n => n.name),
        areas: Object.fromEntries(ns.map(n => [n.name, n.area])),
        totalArea: ns.reduce((s, n) => s + n.area, 0),
        selectedId: w.selectedNationId, selectedName: w.selectedNation() ? w.selectedNation().name : null,
        forts: w.forts.length, markers: w.markers.length, dead: w.deadNations.length,
        inspector: g.inspector ? g.inspector.kind : null, inspectorId: g.inspector ? g.inspector.id : null,
        camera: g.renderer ? { x: Math.round(g.renderer.cam.x), y: Math.round(g.renderer.cam.y), zoom: Math.round(g.renderer.cam.zoom * 1000) / 1000 } : null,
        modal: document.querySelectorAll('#modal-root .modal-backdrop').length,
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
        strokePoints(el, count = 8, dx = 5, dy = 0) {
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
    await page.sleep(160);
  },
  async clickFootOk() {
    const r = await page.eval(`(() => { const root = document.querySelector('${LAST}'); if (!root) return null; const f = root.querySelector('.modal-foot'); if (!f) return null; const bs = [...f.querySelectorAll('button')]; const b = bs[bs.length - 1]; if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!r) throw new Error('Нет .modal-foot в верхней модалке');
    await page.click(r.x, r.y);
    await page.sleep(200);
  },
  async closeTopModalX() {
    const r = await page.eval(`(() => { const root = document.querySelector('${LAST}'); if (!root) return null; const b = root.querySelector('.modal-head button'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!r) throw new Error('Нет кнопки ✕');
    await page.click(r.x, r.y);
    await page.sleep(170);
  },
  async setVal(sel, value, evt = 'input') {
    const done = await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.focus(); el.value = ${JSON.stringify(String(value))}; el.dispatchEvent(new Event(${JSON.stringify(evt)}, { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    if (!done) throw new Error('Поле не найдено: ' + sel);
    await page.sleep(70);
  },
  async thetaCells(nationId) {
    for (const radius of [2, 1, 0]) {
      const cell = await page.eval(`window.__qa.screenCell({ nationId: ${nationId}, inland: ${radius > 0 ? 'true' : 'false'}, radius: ${radius} })`);
      if (cell) return cell;
    }
    throw new Error('Нет клетки нации ' + nationId + ' на экране');
  },
  async clickNation(nationId) {
    const pt = await qa.thetaCells(nationId);
    await page.click(pt.x, pt.y);
    await page.sleep(130);
    return pt;
  },
  async play(cardId) { await qa.forceCard(cardId); await page.clickSel('#btn-play-card'); await page.sleep(200); return qa.state(); },
  async drawUnclaimed(count = 7, dx = 5) {
    const cell = await page.eval(`window.__qa.screenCell({ unclaimed: true, inland: true, radius: 3 })`);
    if (!cell) throw new Error('Нет нейтральной клетки в глубине суши на экране');
    const pts = await page.eval(`window.__qa.strokePoints(${JSON.stringify(cell)}, ${count}, ${dx}, 0)`);
    await page.drag(pts, { stepDelay: 16 });
    await page.sleep(300);
    return cell;
  },
  async endTurn() {
    let s = await qa.state();
    if (s.phase === 'offer') return s;
    const turnBefore = s.turn;
    await page.clickSel('#btn-end-turn');
    await page.sleep(150);
    s = await qa.state();
    ok(s.phase === 'offer' && s.turn === turnBefore + 1, 'Завершить ход: turn ' + turnBefore + ' → ' + s.turn + ', фаза offer');
    return s;
  },
  async openPanel(name) { await page.clickSel(`#side-buttons button[data-panel="${name}"]`); await page.sleep(200); },
  async closeAllModals() {
    for (let i = 0; i < 6; i++) {
      const r = await page.eval(`(() => { const root = document.querySelector('${LAST}'); if (!root) return null; const b = root.querySelector('.modal-head button'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      if (!r) break;
      await page.click(r.x, r.y);
      await page.sleep(120);
    }
  },
};

function intersects(a, b) {
  if (!a || !b) return false;
  const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
  const h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
  return w > 0.5 && h > 0.5;
}
function getRects() {
  return page.eval(`(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e || e.classList.contains('hidden')) return null; const b = e.getBoundingClientRect(); if (b.width < 1 || b.height < 1) return null; return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) }; };
    const toastsTop = Math.round(parseFloat(getComputedStyle(document.querySelector('#toasts')).top) || 0);
    return { insp: r('#inspector'), side: r('#side-buttons'), mode: r('#mode-switch'), top: r('#topbar'), toastsTop, ovl: r('#overlay-toggles'), hint: r('#hint') };
  })()`);
}

let romaId = null, coloniaId = null;

try {
  // ============================================================ C0: старт и раскладка
  await step('C0: старт Earth, раскладка инспектора / боковых кнопок / тостов', async () => {
    await page.navigate(BASE + '?map=earth', { waitMs: 250 });
    await page.waitFor('window.__game && window.__game.world', { label: 'world' });
    await page.sleep(500);
    await qa.installHelpers();
    if (await qa.modalCount() > 0) {
      ok((await qa.modalTitle() || '').includes('первую нацию'), 'окно первой нации открыто');
      await page.setInput(`${LAST} input[type=text]`, 'Roma');
      await qa.clickIn('Начать игру');
      await page.waitFor('window.__game.world && !document.querySelector("#modal-root .modal-backdrop")', { label: 'started' });
      await page.sleep(450);
    }
    if (await page.eval('window.__game.world.isFirstDraw()')) {
      await page.eval("(() => { const g = window.__game, w = g.world; let idx = -1; for (let i = 0; i < w.biomes.length && idx < 0; i++) { if (!w.biomes[i] || w.owner[i] !== 0) continue; const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW; if (gx > w.gridW * 0.3 && gx < w.gridW * 0.7 && gy > w.gridH * 0.3 && gy < w.gridH * 0.7) idx = i; } if (idx < 0) return false; const c = w.cellCenter(idx); for (let k = 0; k < 5; k++) { w.startStroke(c.x + k * 14, c.y, 20, {}); w.endStroke(); } g.onWorldChanged({ borders: true, labels: true }); g.refreshUI(); return true; })()"); await page.sleep(200); await page.clickSel('#btn-play-card'); await page.sleep(350); await page.eval("(() => { const b = [...document.querySelectorAll('.modal-foot .btn')].find(x => x.textContent.trim() === 'Пропустить'); if (b) b.click(); return !!b; })()"); await page.sleep(250);
    }
    let s = await qa.state();
    romaId = s.selectedId;
    ok(s.nations === 1 && s.selectedName === 'Roma' && s.phase === 'offer', 'игра начата: Roma, фаза offer');
    // у первой нации ещё нет территории (игрок рисует её первым ходом), поэтому выбираем её кнопкой Random Nation
    if (!(await page.eval(`document.querySelector('#inspector') && !document.querySelector('#inspector').classList.contains('hidden') && window.__game.inspector && window.__game.inspector.kind === 'nation'`))) {
      await page.clickSel('#btn-random-nation');
      await page.sleep(180);
    }
    s = await qa.state();
    ok(s.inspector === 'nation' && s.inspectorId === romaId, 'клик по территории открывает инспектор нации');
    const rc = await getRects();
    info('rects: ' + JSON.stringify(rc));
    ok(rc.insp && rc.side, 'инспектор и колонка боковых кнопок видны');
    ok(!intersects(rc.insp, rc.side), 'инспектор не перекрывает кнопки Списки / Dead Nations / …');
    ok(!intersects(rc.insp, rc.mode), 'инспектор не перекрывает переключатель режимов');
    ok(!intersects(rc.insp, rc.top), 'инспектор не заходит под верхнюю панель');
    ok(!intersects(rc.mode, rc.side), 'переключатель режимов не перекрывает боковые кнопки');
    ok(rc.toastsTop >= rc.top.b - 1, 'тосты ниже верхней панели: toasts.top=' + rc.toastsTop + ', topbar.bottom=' + rc.top.b);
    // показать тост и снять скриншот
    await page.eval(`(() => { const w = window.__game.world; w.notify('Проверка уведомления: раскладка интерфейса.', 'info'); window.__game.drainNotices(); })()`);
    await page.sleep(150);
    await shot('40_layout_inspector');
    await errorsClean('C0');
  });

  // ============================================================ C1: offer / нулевой бюджет / done
  await step('C1: End Turn в offer, нулевой бюджет, рисование в фазе done', async () => {
    let s = await qa.state();
    ok(s.phase === 'offer', 'фаза offer');
    ok(await page.eval(`document.querySelector('#btn-end-turn').classList.contains('hidden')`), 'в фазе offer кнопка «Завершить ход» скрыта');
    // onEndTurn в offer защищён
    await page.eval(`window.__game.onEndTurn()`);
    await page.sleep(120);
    s = await qa.state();
    ok(s.phase === 'offer' && s.turn === 1, 'onEndTurn в фазе offer не завершает ход');
    ok((await page.eval(`document.querySelector('#toasts').innerText`)).includes('Сначала разыграйте карту'), 'показан предупреждающий тост «Сначала разыграйте карту»');
    // Expand с нулевым бюджетом
    s = await qa.play('expand_small');
    ok(s.phase === 'active' && s.action === 'draw', 'Expand Small активен');
    const a0 = s.totalArea;
    await page.eval(`(() => { const w = window.__game.world; w.turn.budget = 0; window.__game.refreshUI(); })()`);
    const cell = await page.eval(`window.__qa.screenCell({ unclaimed: true, inland: true, radius: 3 })`);
    await page.drag(await page.eval(`window.__qa.strokePoints(${JSON.stringify(cell)}, 7, 5, 0)`), { stepDelay: 16 });
    await page.sleep(320);
    s = await qa.state();
    ok(s.totalArea === a0, 'при нулевом бюджете территория не растёт: ' + a0 + ' → ' + s.totalArea);
    ok(s.phase === 'done', 'после отпускания ЛКМ с пустым бюджетом ход завершается (done): ' + s.phase);
    ok(await page.eval(`!document.querySelector('#btn-end-turn').classList.contains('hidden') && !document.querySelector('#btn-end-turn').disabled`), 'кнопка «Завершить ход» доступна в фазе done');
    ok((await page.eval(`document.querySelector('#dp-value').textContent`)) === '0', 'DP показывает 0');
    // рисование в фазе done ничего не делает
    const cell2 = await page.eval(`window.__qa.screenCell({ unclaimed: true, inland: true, radius: 3 })`);
    if (cell2) {
      await page.drag(await page.eval(`window.__qa.strokePoints(${JSON.stringify(cell2)}, 7, 5, 0)`), { stepDelay: 16 });
      await page.sleep(250);
      s = await qa.state();
      ok(s.totalArea === a0 && s.phase === 'done', 'в фазе done перетаскивание по карте не рисует и не меняет фазу');
    } else info('нет свободной клетки для проверки drag в done (пропуск)');
    await qa.endTurn();
    // снова появляется оффер с новой картой
    s = await qa.state();
    ok(s.phase === 'offer' && !!s.cardId && s.turn === 2, 'новый ход 2, оффер с картой ' + s.cardId);
    await errorsClean('C1');
  });

  // ============================================================ C2: Split — Esc, повторное открытие, отмена
  await step('C2: Split — Esc закрывает окно, «Завершить Split» открывает снова, затем создание нации', async () => {
    // расширяем Roma, чтобы было что выделять
    let s = await qa.play('expand_large');
    ok(s.phase === 'active', 'Expand Large активен');
    await qa.drawUnclaimed(9, 5);
    await qa.drawUnclaimed(9, 5);
    s = await qa.state();
    info('площадь Roma после расширения: ' + s.areas.Roma);
    await qa.endTurn();
    // если Roma перестала быть выбранной — выбираем кликом
    if ((await qa.state()).selectedId !== romaId) {
      await qa.thetaCells(romaId).then(p => page.click(p.x, p.y));
      await page.sleep(140);
    }
    // Черта Divisive запускает Collapse вместо выделения — для проверки режима mark ставим нейтральную черту
    await page.eval(`(() => { const w = window.__game.world, n = w.selectedNation(); if (n && n.leader && n.leader.traits[0] === 'divisive') n.leader.traits[0] = 'uniter'; })()`);
    s = await qa.play('split_regular');
    ok(s.phase === 'active' && s.action === 'split' && s.mode === 'mark', 'Split Regular: режим mark (' + JSON.stringify({ phase: s.phase, action: s.action, mode: s.mode }) + ')');
    // выделяем часть территории
    const own = await qa.thetaCells(romaId);
    await page.drag(await page.eval(`window.__qa.strokePoints(${JSON.stringify(own)}, 8, 4, 0)`), { stepDelay: 18 });
    await page.sleep(330);
    let marked = await page.eval(`(() => { const a = window.__game.world.turn.action; return a && a.kind === 'split' ? a.marked.length : -1; })()`);
    info('выделено клеток: ' + marked);
    if (marked > 0) ok((await qa.modalTitle() || '').includes('Завершить раскол'), 'после отпускания ЛКМ открылось окно «Завершить Split»');
    else { await page.clickSel('#btn-play-card'); await page.sleep(200); marked = await page.eval(`window.__game.world.turn.action.marked.length`); }
    ok(marked > 0, 'клетки выделены (' + marked + ')');
    // Esc закрывает окно, но оставляет выделение
    await page.key('Escape');
    await page.sleep(200);
    s = await qa.state();
    ok(s.modal === 0 && s.phase === 'active' && s.action === 'split', 'Esc закрывает окно Split, фаза active и выделение сохраняются');
    ok(await page.eval(`window.__game.world.turn.action.marked.length`) === marked, 'выделенные клетки не потеряны после Esc');
    const btn = await page.eval(`(() => { const b = document.querySelector('#btn-play-card'); return { text: b.textContent, disabled: b.disabled }; })()`);
    ok(btn.text === 'Завершить раскол' && !btn.disabled, 'кнопка «Завершить Split» активна: ' + JSON.stringify(btn));
    // повторное открытие
    await page.clickSel('#btn-play-card');
    await page.sleep(220);
    ok(await qa.modalCount() === 1 && (await qa.modalTitle() || '').includes('Завершить раскол'), 'кнопка повторно открывает ровно одно окно Split');
    await page.key('Escape');
    await page.sleep(200);
    await page.clickSel('#btn-play-card');
    await page.sleep(220);
    ok(await qa.modalCount() === 1, 'повторное открытие после второго Esc — снова одно окно');
    await qa.setVal(`${LAST} input[type=text]`, 'Colonia');
    await qa.clickIn('Создать нацию');
    s = await qa.state();
    ok(s.nations === 2 && s.modal === 0 && s.phase === 'done', 'Colonia создана, ход завершён: наций ' + s.nations);
    coloniaId = s.selectedId;
    ok(s.selectedName === 'Colonia' && s.areas.Colonia === marked, 'Colonia — выбранная нация, площадь = выделенным клеткам (' + s.areas.Colonia + ' = ' + marked + ')');
    await shot('41_after_split_c');
    await qa.endTurn();
    await errorsClean('C2');
  });

  // ============================================================ C3: New Nation — закрытие крестиком и повторное открытие
  await step('C3: New Nation — закрытие ✕, повторное открытие кнопкой «Создать нацию», «Отменить карту»', async () => {
    let s = await qa.play('new_nation');
    ok(s.phase === 'active' && s.action === 'await_create' && s.modal === 1, 'New Nation: окно открыто, состояние await_create');
    ok((await qa.modalTitle() || '') === 'Новая нация', 'заголовок окна New Nation');
    // пробуем «Создать и рисовать» с пустым именем — ошибка валидации, окно остаётся
    await qa.setVal(`${LAST} input[type=text]`, '   ');
    await qa.clickIn('Создать и рисовать');
    await page.sleep(150);
    s = await qa.state();
    ok(s.modal === 1 && s.nations === 2, 'пустое имя отклоняется: окно открыто, наций по-прежнему ' + s.nations);
    info('текст ошибки: ' + JSON.stringify(await page.eval(`document.querySelector('${LAST} .modal-body').innerText.split('\\n').filter(x => x.includes('Имя') || x.includes('пуст')).slice(-1)[0] || ''`)));
    // закрываем крестиком
    await qa.closeTopModalX();
    s = await qa.state();
    ok(s.modal === 0 && s.phase === 'active' && s.action === 'await_create', '✕ закрывает окно, состояние await_create сохраняется');
    const btn = await page.eval(`(() => { const b = document.querySelector('#btn-play-card'); return { text: b.textContent, disabled: b.disabled }; })()`);
    ok(btn.text === 'Создать нацию' && !btn.disabled, 'кнопка «Создать нацию» активна после закрытия окна: ' + JSON.stringify(btn));
    await page.clickSel('#btn-play-card');
    await page.sleep(220);
    ok(await qa.modalCount() === 1 && (await qa.modalTitle() || '') === 'Новая нация', 'кнопка открывает окно создания заново (одно окно)');
    // «Отменить карту» возвращает оффер
    await qa.clickIn('Отменить карту');
    await page.sleep(180);
    s = await qa.state();
    ok(s.modal === 0 && s.phase === 'offer' && s.action === null && s.nations === 2, '«Отменить карту» возвращает к офферу без создания нации');
    await errorsClean('C3');
  });

  // ============================================================ C4: удаление нации с открытым инспектором
  await step('C4: удаление нации (Colonia) при открытом инспекторе', async () => {
    // выбираем Colonia кликом по её территории
    const hadCells = await page.eval(`(() => { const w = window.__game.world; for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === ${coloniaId}) return true; return false; })()`);
    ok(hadCells, 'у Colonia есть клетки на карте');
    for (let i = 0; i < 40; i++) {
      const p = await page.eval(`(() => { const g = window.__game, w = g.world, r = g.renderer; for (let idx = 0; idx < w.owner.length; idx++) { if (w.owner[idx] !== ${coloniaId}) continue; const p = w.cellCenter(idx); const s = r.worldToScreen(p.x, p.y); if (s.x >= 90 && s.x <= 1020 && s.y >= 160 && s.y <= 650) return { x: s.x, y: s.y }; } return null; })()`);
      if (p) { await page.click(p.x, p.y); await page.sleep(130); }
      if ((await qa.state()).selectedId === coloniaId) break;
      await page.clickSel('#btn-random-nation');
      await page.sleep(70);
    }
    let s = await qa.state();
    ok(s.selectedId === coloniaId && s.inspector === 'nation' && s.inspectorId === coloniaId, 'Colonia выбрана, её инспектор открыт');
    // удаляем нацию (как если бы она была удалена из мира, пока инспектор открыт)
    await page.eval(`(() => { const g = window.__game, w = g.world; w.deleteNation(${coloniaId}); g.refreshUI(); })()`);
    await page.sleep(250);
    s = await qa.state();
    ok(!s.nationIds.includes(coloniaId) && s.nations === 1, 'Colonia удалена из мира (наций ' + s.nations + ')');
    ok(s.dead === 1, 'Colonia попала в Dead Nations: ' + await page.eval(`window.__game.world.deadNations.map(d => d.name).join(', ')`));
    const inspOk = await page.eval(`(() => { const g = window.__game, w = g.world; if (!g.inspector) return true; if (g.inspector.kind === 'nation') return !!w.nations[g.inspector.id]; return true; })()`);
    ok(inspOk, 'инспектор не ссылается на удалённую нацию');
    const inspTxt = await page.eval(`(() => { const e = document.querySelector('#inspector'); return e && !e.classList.contains('hidden') ? e.innerText.slice(0, 120) : '(скрыт)'; })()`);
    info('инспектор после удаления: ' + JSON.stringify(inspTxt.replace(/\n/g, ' | ')));
    ok(!inspTxt.includes('Colonia,') && !/Имя\s*\n\s*Colonia/.test(inspTxt), 'в инспекторе не осталось данных удалённой Colonia');
    ok(s.selectedName === 'Roma' && s.totalArea === s.areas.Roma, 'выбранной снова стала Roma, площадь консистентна: ' + s.totalArea);
    // карта и клики работают
    const pt = await qa.thetaCells(romaId);
    await page.click(pt.x, pt.y);
    await page.sleep(130);
    ok((await qa.state()).inspectorId === romaId, 'клик по территории Roma снова открывает её инспектор');
    await errorsClean('C4');
  });

  // ============================================================ C5: fortRadius, подписи маркеров, панорамирование
  await step('C5: радиус форта из настроек, переключатель подписей маркеров, панорамирование ПКМ и пробел+ЛКМ', async () => {
    await page.eval(`(() => { const g = window.__game, w = g.world; w.settings.mechanics.fortRadius = 75; w.settings.mechanics.showMarkerLabels = false; g.applySettings(); g.refreshUI(); })()`);
    await page.sleep(150);
    // Build Castle с новым радиусом
    let s = await qa.play('build_castle');
    ok(s.action === 'place_fort', 'Build Castle: режим размещения');
    let cell = await qa.thetaCells(romaId);
    await page.click(cell.x, cell.y);
    await page.sleep(250);
    ok((await qa.modalTitle() || '').includes('Построить форт'), 'окно Build Castle открыто');
    await qa.clickFootOk();
    s = await qa.state();
    ok(s.phase === 'done' && s.forts === 1, 'форт построен');
    ok(await page.eval(`window.__game.world.forts[0].radius`) === 75, 'форт получил radius = 75 из настроек (было бы 55 по умолчанию)');
    await qa.endTurn();
    // Маркер + переключатель подписей
    s = await qa.play('marker');
    cell = await qa.thetaCells(romaId);
    await page.click(cell.x, cell.y);
    await page.sleep(250);
    ok((await qa.modalTitle() || '').includes('Поставить маркер'), 'окно Markers открыто');
    await qa.clickFootOk();
    s = await qa.state();
    ok(s.markers === 1 && s.phase === 'done', 'маркер поставлен: ' + await page.eval(`window.__game.world.markers[0].name + ' ' + window.__game.world.markers[0].icon`));
    await page.sleep(200);
    await shot('42_marker_labels_off');
    // включаем подписи через панель настроек
    await qa.openPanel('settings');
    ok((await qa.modalTitle() || '') === 'Настройки', 'панель настроек открыта');
    await page.eval(`(() => { const rows = [...document.querySelectorAll('${LAST} .slider-row')]; const row = rows.find(r => r.querySelector('label')?.textContent.includes('Подписи маркеров')); const c = row.querySelector('input[type=checkbox]'); if (!c.checked) c.click(); })()`);
    await page.sleep(120);
    ok(await page.eval(`window.__game.settings.mechanics.showMarkerLabels === true`), 'чекбокс «Подписи маркеров» включает подписи (settings.mechanics.showMarkerLabels = true)');
    await qa.closeAllModals();
    await page.sleep(180);
    await shot('43_marker_labels_on');
    await qa.endTurn();
    // Панорамирование: ПКМ-перетаскивание
    await page.wheel(700, 450, -240); await page.sleep(70);
    await page.wheel(700, 450, -240); await page.sleep(200);
    let cam0 = (await qa.state()).camera;
    const areaBefore = (await qa.state()).totalArea;
    await page.drag([[700, 450], [640, 420], [560, 400], [500, 390]], { button: 'right', stepDelay: 25 });
    await page.sleep(220);
    let cam1 = (await qa.state()).camera;
    ok(cam1.x !== cam0.x || cam1.y !== cam0.y, 'ПКМ-перетаскивание панорамирует карту: ' + JSON.stringify(cam0) + ' → ' + JSON.stringify(cam1));
    ok((await qa.state()).totalArea === areaBefore, 'ПКМ-перетаскивание не рисует и не меняет территорию');
    // Панорамирование: пробел + ЛКМ
    await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
    await page.sleep(80);
    await page.drag([[500, 390], [560, 420], [620, 440], [680, 455]], { stepDelay: 25 });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 });
    await page.sleep(220);
    const cam2 = (await qa.state()).camera;
    ok((cam2.x !== cam1.x || cam2.y !== cam1.y) && (await qa.state()).totalArea === areaBefore, 'пробел + ЛКМ панорамирует карту, не рисуя: ' + JSON.stringify(cam1) + ' → ' + JSON.stringify(cam2));
    // возвращаем исходный масштаб и снимаем итоговый скриншот
    await page.eval(`window.__game.renderer.fitMap()`);
    await page.sleep(250);
    await shot('44_final_state');
    await errorsClean('C5');
  });

  // ---- итог
  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) console.log('Failures:\n' + failures.slice(0, 40).map(f => ' - ' + f).join('\n'));
} finally {
  await close();
}
process.exit(failed ? 1 : 0);
