// Браузерная QA (часть D): главное меню (поиск карт, окно первой нации с Случайный цвет / Случайное имя),
// Collapse (Divisive + Split) через UI, удаление нации из инспектора с подтверждением,
// инспекторы Origin / Faith / Group / Fort / Marker через «Списки», переключатели Tribe и запрета религии.
// Запуск: node tools/qa_browser4.mjs   (нужен сервер на 127.0.0.1:8123)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { launchAndOpen } from './cdp_client.mjs';

const BASE = process.env.QA_BASE || 'http://127.0.0.1:8123/index.html';
const OUT = process.env.QA_OUT || path.join(os.tmpdir(), 'mapgame_qa');
fs.mkdirSync(OUT, { recursive: true });

const { page, close } = await launchAndOpen({ port: 9348, width: 1440, height: 900, gpu: process.env.QA_SOFTWARE !== '1' });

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
        nations: ns.length, nationIds: ns.map(n => n.id), nationNames: ns.map(n => n.name),
        areas: Object.fromEntries(ns.map(n => [n.name, n.area])),
        totalArea: ns.reduce((s, n) => s + n.area, 0),
        selectedId: w.selectedNationId, selectedName: w.selectedNation() ? w.selectedNation().name : null,
        forts: w.forts.length, markers: w.markers.length, dead: w.deadNations.length,
        faiths: Object.keys(w.faiths).length, origins: Object.keys(w.origins).length, groups: Object.keys(w.groups).length,
        inspector: g.inspector ? g.inspector.kind : null, inspectorId: g.inspector ? g.inspector.id : null,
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
    await page.sleep(180);
  },
  async clickRow(text, scope = LAST) {
    const r = await page.eval(`(() => {
      const root = document.querySelector(${JSON.stringify(scope)});
      if (!root) return null;
      const rows = [...root.querySelectorAll('.vitem')];
      const b = rows.find(x => x.innerText.includes(${JSON.stringify(text)}));
      if (!b) return null;
      b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + Math.min(r.height / 2, 12) };
    })()`);
    if (!r) throw new Error('Строка не найдена: "' + text + '"');
    await page.click(r.x, r.y);
    await page.sleep(220);
  },
  async clickFootDanger() {
    const r = await page.eval(`(() => { const root = document.querySelector('${LAST}'); if (!root) return null; const b = root.querySelector('.modal-foot .btn-danger'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!r) throw new Error('Нет .btn-danger в .modal-foot');
    await page.click(r.x, r.y);
    await page.sleep(220);
  },
  async setVal(sel, value, evt = 'input') {
    const done = await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.focus(); el.value = ${JSON.stringify(String(value))}; el.dispatchEvent(new Event(${JSON.stringify(evt)}, { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    if (!done) throw new Error('Поле не найдено: ' + sel);
    await page.sleep(80);
  },
  async openPanel(name) { await page.clickSel(`#side-buttons button[data-panel="${name}"]`); await page.sleep(200); },
  async thetaCells(nationId) {
    for (const radius of [2, 1, 0]) {
      const cell = await page.eval(`window.__qa.screenCell({ nationId: ${nationId}, inland: ${radius > 0 ? 'true' : 'false'}, radius: ${radius} })`);
      if (cell) return cell;
    }
    throw new Error('Нет клетки нации ' + nationId + ' на экране');
  },
  async play(cardId) { await qa.forceCard(cardId); await page.clickSel('#btn-play-card'); await page.sleep(210); return qa.state(); },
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
    const before = s.turn;
    await page.clickSel('#btn-end-turn');
    await page.sleep(160);
    s = await qa.state();
    ok(s.phase === 'offer' && s.turn === before + 1, 'Завершить ход: turn ' + before + ' → ' + s.turn + ', фаза offer');
    return s;
  },
};

try {
  // ============================================================ D0: главное меню, поиск карт, окно первой нации
  await step('D0: главное меню — поиск по картам, окно первой нации с Случайный цвет / Случайное имя', async () => {
    await page.navigate(BASE, { waitMs: 250 });
    await page.waitFor('window.__game && window.__game._booted', { label: 'boot' });
    await page.sleep(400);
    await qa.installHelpers();
    ok(await page.eval(`!document.querySelector('#menu').classList.contains('hidden')`), 'главное меню открыто');
    const menuTxt = await page.eval(`document.querySelector('#menu').innerText`);
    ok(menuTxt.includes('World Soup'), 'в меню есть название игры');
    ok(await page.eval(`document.querySelectorAll('#map-list .vitem').length`) === 8, 'в списке карт 8 карт');
    // поиск карт
    await qa.setVal('#map-search', 'Пангея', 'input');
    await page.sleep(200);
    let mapTxt = await page.eval(`document.querySelector('#map-list').innerText`);
    let mapCount = await page.eval(`document.querySelectorAll('#map-list .vitem').length`);
    ok(mapCount === 1 && mapTxt.includes('Пангея'), 'поиск «Пангея» оставляет 1 карту: ' + mapCount);
    await qa.setVal('#map-search', 'zzz', 'input');
    await page.sleep(200);
    ok((await page.eval(`document.querySelectorAll('#map-list .vitem').length`)) === 0 && /не найдена|ничего|нет/i.test(await page.eval(`document.querySelector('#map-list').innerText`)), 'поиск без совпадений показывает пустой список');
    await qa.setVal('#map-search', '', 'input');
    await page.sleep(200);
    ok(await page.eval(`document.querySelectorAll('#map-list .vitem').length`) === 8, 'очистка поиска возвращает все 8 карт');
    await shot('50_menu_fresh');
    // первая карта (Earth)
    await page.clickSel('#map-list .vitem', { waitMs: 230 });
    await page.waitFor('window.__game.world && document.querySelectorAll("#modal-root .modal-backdrop").length > 0', { label: 'first nation dialog' });
    await page.sleep(350);
    ok((await qa.modalTitle() || '').includes('первую нацию'), 'открыто окно «Создайте первую нацию»');
    const dlg = await page.eval(`(() => { const r = document.querySelector('${LAST}'); const btns = [...r.querySelectorAll('button')].map(b => b.textContent.trim()); return { btns, name: r.querySelector('input[type=text]').value, color: r.querySelector('input[type=color]').value }; })()`);
    ok(dlg.btns.includes('Случайное имя') && dlg.btns.includes('Случайный цвет'), 'в окне есть кнопки Случайное имя и Случайный цвет: ' + JSON.stringify(dlg.btns));
    ok(!!dlg.name && /^#[0-9a-f]{6}$/i.test(dlg.color), 'имя и цвет сгенерированы: ' + dlg.name + ' ' + dlg.color);
    const nameBefore = dlg.name;
    let changed = false;
    for (let i = 0; i < 8 && !changed; i++) {
      await qa.clickIn('Случайное имя');
      const v = await page.eval(`document.querySelector('${LAST} input[type=text]').value`);
      if (v !== nameBefore) changed = true;
    }
    ok(changed, 'Случайное имя меняет имя в поле ввода');
    await qa.setVal(`${LAST} input[type=color]`, '#3fa7d6');
    await qa.setVal(`${LAST} input[type=text]`, 'Roma');
    await qa.clickIn('Начать игру');
    await page.waitFor('window.__game.world && !document.querySelector("#modal-root .modal-backdrop")', { label: 'game started' });
    await page.sleep(450);
    await page.eval("(() => { const g = window.__game, w = g.world; let idx = -1; for (let i = 0; i < w.biomes.length && idx < 0; i++) { if (!w.biomes[i] || w.owner[i] !== 0) continue; const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW; if (gx > w.gridW * 0.3 && gx < w.gridW * 0.7 && gy > w.gridH * 0.3 && gy < w.gridH * 0.7) idx = i; } const c = w.cellCenter(idx); for (let k = 0; k < 5; k++) { w.startStroke(c.x + k * 14, c.y, 20, {}); w.endStroke(); } g.onWorldChanged({ borders: true, labels: true }); g.refreshUI(); return true; })()");
    await page.sleep(200);
    await page.clickSel('#btn-play-card');
    await page.sleep(350);
    await page.eval("(() => { const b = [...document.querySelectorAll('.modal-foot .btn')].find(x => x.textContent.trim() === 'Пропустить'); if (b) b.click(); return !!b; })()");
    await page.sleep(250);
    const s = await qa.state();
    ok(s && s.selectedName === 'Roma' && s.phase === 'offer', 'нация Roma создана с выбранным цветом: ' + await page.eval(`window.__game.world.nations[window.__game.world.selectedNationId].color`));
    ok(await page.eval(`window.__game.world.nations[window.__game.world.selectedNationId].color.toLowerCase() === '#3fa7d6'`), 'цвет из окна первой нации применился');
    await errorsClean('D0');
  });

  // ============================================================ D1: Collapse через UI
  await step('D1: Collapse — Divisive + Split запускает расколы', async () => {
    await qa.installHelpers();
    let s = await qa.play('expand_large');
    ok(s.phase === 'active', 'Expand Large активен');
    await qa.drawUnclaimed(9, 5);
    await qa.drawUnclaimed(9, 5);
    await qa.drawUnclaimed(7, 4);
    s = await qa.state();
    const romaId = s.selectedId;
    info('площадь Roma до Collapse: ' + s.areas.Roma);
    ok(s.areas.Roma > 100, 'нация достаточно велика для Collapse: ' + s.areas.Roma);
    await qa.endTurn();
    // ставим черту Divisive (инспектор черту не редактирует — она выдаётся лидеру случайно)
    await page.eval(`(() => { const w = window.__game.world; w.nations[${romaId}].leader.traits[0] = 'divisive'; window.__game.refreshUI(); })()`);
    const before = await qa.state();
    s = await qa.play('split_regular');
    ok(s.phase === 'done' && s.action === null && s.mode === null, 'Split с Divisive сразу завершает ход (Collapse), без режима выделения: ' + JSON.stringify({ phase: s.phase, action: s.action }));
    ok(s.modal === 0, 'окно Split не открывается при Collapse');
    ok(s.nations > before.nations, 'появились отколовшиеся нации: ' + before.nations + ' → ' + s.nations + ' (' + s.nationNames.join(', ') + ')');
    ok(s.areas.Roma < before.areas.Roma, 'площадь Roma уменьшилась: ' + before.areas.Roma + ' → ' + s.areas.Roma);
    const toastTxt = await page.eval(`document.querySelector('#toasts').innerText`);
    ok(toastTxt.includes('Раскол') && toastTxt.includes('Раскольник'), 'уведомление о серии расколов показано: ' + JSON.stringify(toastTxt.split('\n')[0]));
    // инспектор не сломался, если был открыт на Roma
    await shot('51_collapse');
    await qa.endTurn();
    await errorsClean('D1');
  });

  // ============================================================ D2: удаление нации из инспектора с подтверждением
  await step('D2: удаление нации из Nation Inspector (кнопка + подтверждение)', async () => {
    let s = await qa.state();
    const victimId = s.selectedId;
    const victimName = s.selectedName;
    const pt = await qa.thetaCells(victimId);
    await page.click(pt.x, pt.y);
    await page.sleep(160);
    s = await qa.state();
    ok(s.inspector === 'nation' && s.inspectorId === victimId, 'инспектор открыт на нации «' + victimName + '»');
    // компактный инспектор: раскрываем параметры нации
    if (await page.eval("!!document.querySelector('#inspector .insp-more')")) { await page.clickSel('#inspector .insp-more'); await page.sleep(180); }
    const before = await qa.state();
    const scrollDel = () => page.eval("(() => { const b = [...document.querySelectorAll('#inspector button')].find(x => x.textContent.trim() === 'Удалить нацию'); if (b) b.scrollIntoView({ block: 'center', behavior: 'instant' }); return !!b; })()");
    await scrollDel(); await page.sleep(150);
    await qa.clickIn('Удалить нацию', '#inspector');
    await page.sleep(200);
    ok((await qa.modalTitle() || '').includes('Удалить нацию'), 'открылось подтверждение «Удалить нацию?»');
    ok((await page.eval(`document.querySelector('${LAST} .modal-body').innerText`)).includes(victimName), 'в подтверждении названа удаляемая нация');
    await page.key('Escape');
    await page.sleep(180);
    s = await qa.state();
    ok(s.modal === 0 && s.nationIds.includes(victimId), 'Esc отменяет удаление — нация на месте');
    await scrollDel(); await page.sleep(80);
    await qa.clickIn('Удалить нацию', '#inspector');
    await page.sleep(200);
    await qa.clickFootDanger();
    await page.sleep(280);
    s = await qa.state();
    ok(!s.nationIds.includes(victimId) && s.nations === before.nations - 1, 'нация «' + victimName + '» удалена: наций ' + before.nations + ' → ' + s.nations);
    ok(s.dead === before.dead + 1, 'удалённая нация в Dead Nations: ' + await page.eval(`window.__game.world.deadNations.map(d => d.name).join(', ')`));
    ok(s.inspector === 'nation' && s.inspectorId !== victimId && s.nationIds.includes(s.inspectorId), 'инспектор переключился на другую нацию (' + s.selectedName + ')');
    ok(s.totalArea === s.areas[s.selectedName] + Object.entries(s.areas).filter(([k]) => k !== s.selectedName).reduce((a, [, v]) => a + v, 0), 'площади консистентны после удаления');
    await errorsClean('D2');
  });

  // ============================================================ D3: инспекторы Origin / Faith / Group / Fort / Marker через «Списки»
  await step('D3: инспекторы Origin / Faith / Group / Fort / Marker, правка имён, статусы группы, переключатели Tribe / запрета религии', async () => {
    // подготовим сущности мира
    const prep = await page.eval(`(() => {
      const g = window.__game, w = g.world;
      const cell = window.__qa.screenCell({ unclaimed: true, inland: true, radius: 1 });
      const faith = w.foundReligion('Тест-вера', '#ffaa00');
      const grp = w.createGroup({ name: 'Тест-союз', state: 'neutral', members: [w.selectedNationId], color: '#66ccff' });
      const fort = cell ? w.placeFort(cell.wx, cell.wy, 'Форт-тест') : null;
      const marker = cell ? w.placeMarker(cell.wx + 10, cell.wy + 10, 'Маркер-тест', '◆') : null;
      g.refreshUI();
      return { faith: faith ? faith.id : null, grp: grp ? grp.id : null, fort: fort ? fort.id : null, marker: marker ? marker.id : null, origin: w.nations[w.selectedNationId] ? w.nations[w.selectedNationId].originId : null, sel: w.selectedNationId };
    })()`);
    ok(prep.faith != null && prep.grp != null && prep.fort != null && prep.marker != null && prep.origin != null, 'подготовлены вера, группа, форт, маркер, происхождение: ' + JSON.stringify(prep));
    const originName = await page.eval(`window.__game.world.origins[${prep.origin}].name`);

    // --- Faith Inspector
    await qa.openPanel('lists');
    ok((await qa.modalTitle() || '').startsWith('Списки'), 'панель «Списки» открыта');
    const listsTxt = (await page.eval(`document.querySelector('${LAST} .modal-body').innerText`)).toLowerCase();
    ok(listsTxt.includes('происхождения') && listsTxt.includes('религии') && listsTxt.includes('группы') && listsTxt.includes('форты') && listsTxt.includes('маркеры'), 'в «Списках» есть разделы Происхождения / Религии / Группы / Форты / Маркеры');
    // поиск в списках
    await qa.setVal(`${LAST} input[type=search]`, 'Тест-вера');
    await page.sleep(150);
    const searchTxt = await page.eval(`document.querySelector('${LAST} .modal-body').innerText`);
    ok(searchTxt.includes('Тест-вера') && !searchTxt.includes('Форт-тест'), 'поиск в «Списках» фильтрует сущности');
    await qa.setVal(`${LAST} input[type=search]`, '');
    await page.sleep(150);
    await qa.clickRow('Тест-вера');
    let s = await qa.state();
    ok(s.modal === 0 && s.inspector === 'faith' && s.inspectorId === prep.faith, 'клик по религии в «Списках» открывает Faith Inspector');
    ok((await page.eval(`document.querySelector('#inspector h2').innerText`)).includes('Религия'), 'заголовок Faith Inspector');
    await qa.setVal('#inspector input[type=text]', 'Вера-2', 'change');
    await page.sleep(120);
    ok(await page.eval(`window.__game.world.faiths[${prep.faith}].name`) === 'Вера-2', 'имя религии изменено через инспектор');

    // --- Origin Inspector
    await qa.openPanel('lists');
    await qa.clickRow(originName);
    s = await qa.state();
    ok(s.modal === 0 && s.inspector === 'origin' && s.inspectorId === prep.origin, 'клик по происхождению открывает Origin Inspector');
    await qa.setVal('#inspector input[type=text]', 'Народ-тест', 'change');
    await page.sleep(120);
    ok(await page.eval(`window.__game.world.origins[${prep.origin}].name`) === 'Народ-тест', 'имя происхождения изменено через инспектор');

    // --- Group Inspector
    await qa.openPanel('lists');
    await qa.clickRow('Тест-союз');
    s = await qa.state();
    ok(s.modal === 0 && s.inspector === 'group' && s.inspectorId === prep.grp, 'клик по группе открывает Group Inspector');
    const gTxt0 = await page.eval(`document.querySelector('#inspector').innerText`);
    ok(gTxt0.includes('Крупнейшая нация') && gTxt0.includes('лидер'), 'Group Inspector показывает крупнейшую нацию и её лидера');
    ok(await page.eval(`document.querySelector('#inspector select').options.length`) === 3, 'в Group Inspector три статуса (Alliance / Crisis / Neutral)');
    await qa.setVal('#inspector select', 'alliance', 'change');
    await page.sleep(140);
    let grp = await page.eval(`(() => { const g = window.__game.world.groups[${prep.grp}]; return { state: g.state, members: g.members.length }; })()`);
    ok(grp.state === 'alliance' && grp.members === 1, 'статус группы → Alliance, участник добавлен: ' + JSON.stringify(grp));
    ok((await page.eval(`document.querySelector('#inspector').innerText`)).includes('Нельзя расширяться в территорию союзников'), 'описание Alliance показано');
    await shot('52_group_inspector');
    await qa.setVal('#inspector select', 'crisis', 'change');
    await page.sleep(140);
    grp = await page.eval(`(() => { const g = window.__game.world.groups[${prep.grp}]; return { state: g.state }; })()`);
    ok(grp.state === 'crisis', 'статус группы → Crisis');
    ok((await page.eval(`document.querySelector('#inspector').innerText`)).includes('только в территорию участников'), 'описание Crisis показано');
    await qa.setVal('#inspector select', 'neutral', 'change');
    await page.sleep(140);
    ok(await page.eval(`window.__game.world.groups[${prep.grp}].state`) === 'neutral', 'статус группы → Neutral');

    // --- Fort Inspector и Marker Inspector
    await qa.openPanel('lists');
    await qa.clickRow('Форт-тест');
    s = await qa.state();
    ok(s.modal === 0 && s.inspector === 'fort' && s.inspectorId === prep.fort, 'клик по форту открывает Fort Inspector');
    const fortTxt = await page.eval(`document.querySelector('#inspector').innerText`);
    ok(/радиус/i.test(fortTxt), 'Fort Inspector показывает радиус защиты');
    await qa.openPanel('lists');
    await qa.clickRow('Маркер-тест');
    s = await qa.state();
    ok(s.modal === 0 && s.inspector === 'marker' && s.inspectorId === prep.marker, 'клик по маркеру открывает Marker Inspector');
    // возврат к Nation Inspector через списки
    await qa.openPanel('lists');
    const selName = s.selectedName || await page.eval(`window.__game.world.nations[${prep.sel}].name`);
    const nName = await page.eval(`window.__game.world.nations[${prep.sel}].name`);
    await qa.clickRow(nName);
    s = await qa.state();
    ok(s.inspector === 'nation' && s.inspectorId === prep.sel, 'клик по нации в «Списках» открывает Nation Inspector');

    // --- переключатели в Nation Inspector (раскрываем компактный инспектор)
    if (await page.eval("!!document.querySelector('#inspector .insp-more')")) { await page.clickSel('#inspector .insp-more'); await page.sleep(180); }
    const chk = async (label) => page.eval(`(() => { const lbls = [...document.querySelectorAll('#inspector label.check')]; const l = lbls.find(x => x.textContent.includes(${JSON.stringify(label)})); if (!l) return null; const c = l.querySelector('input[type=checkbox]'); c.click(); return c.checked; })()`);
    let tribe = await chk('Кочевое племя');
    await page.sleep(140);
    ok(tribe === true && await page.eval(`window.__game.world.nations[${prep.sel}].isTribe === true`), 'переключатель Tribe (племя) включает isTribe');
    await page.eval(`(() => { const n = window.__game.world.nations[${prep.sel}]; n.isTribe = true; window.__game.refreshUI(); })()`);
    tribe = await chk('Кочевое племя');
    await page.sleep(140);
    ok(tribe === false && await page.eval(`window.__game.world.nations[${prep.sel}].isTribe === false`), 'переключатель Tribe (племя) выключает isTribe');
    let noFaith = await chk('Не может основывать религию');
    await page.sleep(140);
    ok(noFaith === true && await page.eval(`window.__game.world.nations[${prep.sel}].noFoundReligion === true`), 'флаг «Не может основывать религию» включается');
    noFaith = await chk('Не может основывать религию');
    await page.sleep(140);
    ok(noFaith === false && await page.eval(`window.__game.world.nations[${prep.sel}].noFoundReligion === false`), 'флаг «Не может основывать религию» выключается');
    await shot('53_nation_inspector_final');
    await errorsClean('D3');
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) console.log('Failures:\n' + failures.slice(0, 40).map(f => ' - ' + f).join('\n'));
} finally {
  await close();
}
process.exit(failed ? 1 : 0);
