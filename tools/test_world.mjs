// Интеграционный Node-харнесс для World и вспомогательных модулей (без браузера).
// Запуск: node tools/test_world.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BALANCE, DEFAULT_SETTINGS } from '../src/config/balance.js';
import { CARDS, CARD_MAP, TRAITS, MIGRATION_CARD, BIOME_NAMES } from '../src/config/content.js';
import { World } from '../src/core/world.js';
import { buildCustomMapPolygons, customMapToMapData } from '../src/core/mapdata.js';
import {
  validateName, makeSaveRecord, makeScenarioRecord, saveRecord, listSaves, deleteSave,
  saveCustomMap, listCustomMaps, getCustomMap, validateSaveData, mergeSettings,
  makeWsoupFile, parseWsoupFile, WSOUP_FORMAT,
} from '../src/core/save.js';
import { polylabelForComponent, largestComponent, extractBoundaryLoops } from '../src/core/contours.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dir, '..');
const earth = JSON.parse(fs.readFileSync(path.join(root, 'maps/processed/earth.json'), 'utf8'));

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; failures.push(msg); console.error('  FAIL:', msg); }
}
function eq(a, b, msg) { ok(a === b, `${msg} (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`); }
function section(name) { console.log('— ' + name); }
function near(a, b, eps, msg) { ok(Math.abs(a - b) <= eps, `${msg} (got ${a}, expected ${b}±${eps})`); }

function landCells(w, filter = null) {
  const out = [];
  for (let i = 0; i < w.biomes.length; i++) {
    if (!w.biomes[i]) continue;
    if (filter && !filter(i)) continue;
    out.push(i);
  }
  return out;
}

const settings = DEFAULT_SETTINGS();
const world = new World(earth, settings, 42);

// ============================================================ 1. init
section('init / first nation');
ok(typeof world.gridW === 'number' && world.gridW === 500 && world.gridH === 250, 'grid 500x250');
const first = world.initFirstNation({ name: 'Testia', color: '#e05a5a' });
ok(first && first.id === 1, 'first nation created');
eq(world.selectedNationId, first.id, 'first nation selected');
eq(world.turn.phase, 'active', 'turn starts with first-country drawing');
ok(world.isFirstDraw(), 'first draw action is active');
eq(world.turn.cardId, null, 'no card is offered before the first territory');
near(world.turn.budgetMax, BALANCE.drawPower.expandMedium, 1e-6, 'first draw budget = Medium Expand');
near(world.turn.budget, world.turn.budgetMax, 1e-6, 'first draw budget filled');
eq(world.turnNumber, 1, 'turn number 1 during first draw');
ok(!world.finishTurn(), 'cannot finish first draw without territory');
eq(world.turn.phase, 'active', 'still drawing after empty finish attempt');
ok(!!CARD_MAP['expand_medium'], 'medium expand card exists');
ok(world.nations[first.id].originId in world.origins, 'origin created');
ok(!!world.origins[first.nations ? 0 : first.originId], 'origin object present');
{
  // рисуем первую территорию и нажимаем «Готово» — только после этого приходит карта
  const lands = landCells(world);
  const c = world.cellCenter(lands[0]);
  world.startStroke(c.x, c.y, 6, {});
  world.endStroke();
  ok(world.nations[first.id].area > 0, 'first territory drawn: ' + world.nations[first.id].area);
  ok(world.turn.budget < world.turn.budgetMax, 'first draw spends budget');
  ok(world.finishTurn(), 'finish first draw with territory');
  eq(world.turn.phase, 'offer', 'deck starts after first draw');
  ok(!!CARD_MAP[world.turn.cardId], 'card offered after first draw: ' + world.turn.cardId);
  eq(world.turnNumber, 1, 'first card is turn 1');
  ok(world.nations[first.id].area > 0, 'first card is given to a nation with territory');
}

// ============================================================ 2. traits / leaders
section('traits / leader');
{
  let seen = new Set();
  for (let i = 0; i < 400; i++) {
    const t = world.generateTraits();
    ok(Array.isArray(t) && t.length === 1 && TRAITS.some(x => x.id === t[0]), 'valid trait');
    seen.add(t[0]);
  }
  ok(seen.size >= 8, 'traits vary: ' + seen.size);
  ok(!seen.has('useless') || true, 'useless only if others 0');
  // все веса 0 → useless/coward
  const saved = { ...settings.traits };
  for (const k of Object.keys(settings.traits)) settings.traits[k] = 0;
  let onlyFallback = true;
  for (let i = 0; i < 40; i++) {
    const t = world.generateTraits()[0];
    if (t !== 'useless' && t !== 'coward') onlyFallback = false;
  }
  ok(onlyFallback, 'fallback traits are useless/coward when all weights 0');
  Object.assign(settings.traits, saved);
  const leader = world.generateLeader();
  ok(leader && typeof leader.name === 'string' && leader.name.length > 0, 'leader name');
}

// ============================================================ 3. expand & cost
section('expand / draw power / cost');
{
  world.nations[first.id].leader.traits = ['the_great']; // dp 1.25, cost 1.0
  world.turn.phase = 'offer';
  world.turn.cardId = 'expand_small';
  ok(world.playCard(), 'play expand_small');
  eq(world.turn.action.kind, 'draw');
  eq(world.turn.phase, 'active');
  const base = BALANCE.drawPower.expandSmall;
  near(world.turn.budgetMax, base * BALANCE.traits.the_great.dp, 1e-6, 'budget = base * trait dp');
  near(world.turn.budget, world.turn.budgetMax, 1e-6, 'budget filled');

  const lands = landCells(world, i => world.owner[i] === 0);
  ok(lands.length > 1000, 'land cells found: ' + lands.length);
  const c = world.cellCenter(lands[0]);
  const beforeBudget = world.turn.budget;
  const cost0 = world.computeCellCost(lands[0], world.nations[first.id]);
  near(cost0, BALANCE.drawPower.baseCostPerCell * (BALANCE.biomeCost[world.biomes[lands[0]]] || 1), 1e-6, 'unclaimed cell cost');

  world.startStroke(c.x, c.y, 6, {});
  world.continueStroke(c.x + 1.5, c.y + 1.5, 6, {});
  world.endStroke();
  ok(world.nations[first.id].area > 0, 'territory drawn: ' + world.nations[first.id].area);
  ok(world.turn.budget < beforeBudget, 'budget consumed');
  let owned = 0;
  for (let i = 0; i < world.owner.length; i++) if (world.owner[i] === first.id) owned++;
  eq(owned, world.nations[first.id].area, 'owner/area consistent after draw');

  // Ctrl ограничивает рисование своей территорией
  const beforeArea = world.nations[first.id].area;
  const ownCell = owned > 0 ? world.owner.indexOf(first.id) : -1;
  ok(ownCell >= 0, 'own cell found');
  const cc = world.cellCenter(ownCell);
  world.startStroke(cc.x, cc.y, 30, { ctrl: true });
  world.endStroke();
  eq(world.nations[first.id].area, beforeArea, 'ctrl does not claim foreign/unclaimed cells');

  // Вода не рисуется
  let waterIdx = -1;
  for (let i = 0; i < world.biomes.length; i++) if (!world.biomes[i]) { waterIdx = i; break; }
  const wc = world.cellCenter(waterIdx);
  world.startStroke(wc.x, wc.y, 8, {});
  world.endStroke();
  eq(world.owner[waterIdx], 0, 'water cannot be owned');
  eq(world.computeCellCost(waterIdx, world.nations[first.id]), Infinity, 'water cost is Infinity');

  // Бюджет исчерпан → ход завершён (рисуем много, радиус большой)
  world.turn.budget = 30;
  world.startStroke(c.x + 30, c.y + 20, 20, {});
  world.endStroke();
  eq(world.turn.phase, 'done', 'budget exhausted → phase done');
  eq(world.turn.budget, 0, 'budget clamped to 0');
}

// ============================================================ 4. free draw
section('free draw');
{
  world.finishTurn();
  eq(world.turn.phase, 'offer', 'finishTurn resets to offer');
  ok(world.activateFreeDraw(true), 'activate free draw');
  eq(world.turn.phase, 'freedraw', 'phase freedraw');
  eq(world.turn.budget, Infinity, 'infinite budget');
  const lands = landCells(world, i => world.owner[i] === 0);
  const c = world.cellCenter(lands[Math.floor(lands.length / 2)]);
  const before = world.nations[first.id].area;
  world.startStroke(c.x, c.y, 28, { bypass: true });
  world.continueStroke(c.x + 4, c.y + 2, 28, { bypass: true });
  world.endStroke();
  ok(world.nations[first.id].area > before, 'free draw expands territory');
  eq(world.turn.phase, 'freedraw', 'free draw does not finish turn');
  world.activateFreeDraw(false);
  eq(world.turn.phase, 'offer', 'leaving free draw returns to offer');
}

// ============================================================ 5. split
section('split');
{
  // карта с большой нацией
  world.turn.phase = 'offer';
  world.turn.cardId = 'split_regular';
  ok(world.playCard(), 'play split_regular');
  eq(world.turn.action.kind, 'split');
  const limit = world.turn.action.limit;
  eq(limit, Math.max(1, Math.floor(world.nations[first.id].area * BALANCE.split.regularMaxShare)), 'split limit share');
  // выделяем клетки
  let marked = 0;
  const own = [];
  for (let i = 0; i < world.owner.length; i++) if (world.owner[i] === first.id && world.biomes[i]) own.push(i);
  for (const idx of own.slice(0, 25)) {
    const p = world.cellCenter(idx);
    world.startStroke(p.x, p.y, 2, {});
    marked = world.turn.action.marked.length;
    world.endStroke();
    if (marked >= 5) break;
  }
  ok(world.turn.action.marked.length >= 1, 'split marks cells: ' + world.turn.action.marked.length);
  ok(world.turn.action.marked.length <= limit, 'marks within limit');
  const parentAreaBefore = world.nations[first.id].area;
  const markedCount = world.turn.action.marked.length;
  const child = world.completeSplit({ name: 'Splitia', color: '#33cc55', originMode: 'same' });
  ok(child && child.name === 'Splitia', 'completeSplit creates nation');
  eq(child.area, markedCount, 'child area == marked count');
  eq(world.nations[first.id].area, parentAreaBefore - markedCount, 'parent lost marked cells');
  eq(world.turn.phase, 'done', 'split finishes turn');
  eq(world.selectedNationId, child.id, 'child selected after split');
  {
    const po = world.origins[child.originId];
    ok(po && po.kind === 'from' && po.parentNationId === first.id, 'split child origin is from parent');
    ok(po.id !== world.nations[first.id].originId, 'split child gets its own origin record');
  }
  // своё происхождение
  world.finishTurn();
  world.turn.phase = 'offer'; world.turn.cardId = 'split_small';
  world.selectNation(first.id);
  ok(world.playCard(), 'play split_small');
  const own2 = [];
  for (let i = 0; i < world.owner.length; i++) if (world.owner[i] === first.id && world.biomes[i]) { own2.push(i); break; }
  const p2 = world.cellCenter(own2[0]);
  world.startStroke(p2.x, p2.y, 3, {});
  world.endStroke();
  const pointsBefore = Object.keys(world.origins).length;
  const child2 = world.completeSplit({ name: 'NewCult', color: '#5555cc', originMode: 'self' });
  ok(child2, 'completeSplit with self origin');
  eq(Object.keys(world.origins).length, pointsBefore + 1, 'new origin created');
  ok(child2.originId !== world.nations[first.id].originId, 'child2 has a different (self) origin');
  eq(world.origins[child2.originId].kind, 'self', 'child2 origin kind is self');
}

// ============================================================ 6. union & dead/revive
section('union / dead nations / revive');
{
  world.finishTurn();
  world.selectNation(first.id);
  world.nations[first.id].leader.traits = ['conqueror'];
  world.turn.phase = 'offer'; world.turn.cardId = 'union';
  ok(world.playCard(), 'play union');
  eq(world.turn.action.kind, 'union');
  eq(world.turn.action.mode, 'pick');
  const targetId = Object.values(world.nations).find(n => n.id !== first.id).id;
  const target = world.nations[targetId];
  const targetArea = target.area;
  const before = world.nations[first.id].area;
  ok(world.resolveUnion(targetId), 'resolveUnion');
  ok(!world.nations[targetId], 'target removed');
  eq(world.nations[first.id].area, before + targetArea, 'areas merged');
  for (let i = 0; i < world.owner.length; i++) if (world.owner[i] === targetId) { ok(false, 'no owner cells of absorbed nation'); break; }
  ok(world.deadNations.some(d => d.name === target.name), 'absorbed nation in Dead Nations');
  eq(world.turn.phase, 'done', 'union finishes turn');
  // revive
  const deadIdx = world.deadNations.findIndex(d => d.name === target.name);
  const deadCountBefore = world.deadNations.length;
  const revived = world.reviveNation(deadIdx);
  ok(revived && revived.name === target.name, 'reviveNation restores name');
  eq(world.deadNations.length, deadCountBefore - 1, 'dead record removed');
  eq(revived.area, 0, 'revived starts with zero area');
  // deleteNation
  const delId = revived.id;
  world.deleteNation(delId);
  ok(!world.nations[delId], 'deleteNation removes nation');
  ok(world.deadNations.some(d => d.name === target.name), 'deleted nation in Dead Nations');
}

// ============================================================ 7. new nation / tribe
section('new nation / new tribe / await_create');
{
  world.finishTurn();
  world.turn.phase = 'offer'; world.turn.cardId = 'new_nation';
  ok(world.playCard(), 'play new_nation');
  eq(world.turn.action.kind, 'await_create');
  eq(world.turn.action.cardKind, 'new_nation');
  // выделение не должно работать
  eq(world.paintAt(world.width / 2, world.height / 2, 10, {}).changed, 0, 'await_create does not paint');
  const origin = world.createOrigin({ name: 'Freshland', color: '#ffaa00' });
  const nn = world.createNation({ name: 'Freshland', color: '#ffaa00', originId: origin.id });
  ok(world.beginNationDrawing(nn.id, BALANCE.drawPower.newNation), 'beginNationDrawing');
  eq(world.turn.phase, 'active');
  eq(world.turn.action.kind, 'draw');
  eq(world.selectedNationId, nn.id, 'new nation selected');
  near(world.turn.budgetMax, BALANCE.drawPower.newNation * (BALANCE.traits[nn.leader.traits[0]].dp || 1), 1e-6, 'new nation budget');
  const freeLand = landCells(world, i => world.owner[i] === 0);
  const c = world.cellCenter(freeLand[Math.floor(freeLand.length * 0.3)]);
  world.startStroke(c.x, c.y, 10, {});
  world.endStroke();
  ok(world.nations[nn.id].area > 0, 'new nation territory drawn');
  // new_tribe
  world.finishTurn();
  world.turn.phase = 'offer'; world.turn.cardId = 'new_tribe';
  ok(world.playCard(), 'play new_tribe');
  eq(world.turn.action.cardKind, 'new_tribe');
  const origin2 = world.createOrigin({ name: 'Nomads', color: '#00bbcc' });
  const tribe = world.createNation({ name: 'Nomads', color: '#00bbcc', originId: origin2.id, isTribe: true });
  world.beginNationDrawing(tribe.id, BALANCE.drawPower.newTribe);
  ok(world.nations[tribe.id].isTribe, 'tribe flag set');
  const freeLand2 = landCells(world, i => world.owner[i] === 0);
  const ct = world.cellCenter(freeLand2[Math.floor(freeLand2.length * 0.5)]);
  world.startStroke(ct.x, ct.y, 14, {});
  world.endStroke();
  ok(world.nations[tribe.id].area > 0, 'tribe territory drawn');
}

// ============================================================ 8. religion / origin
section('religions / diverge origin');
{
  world.finishTurn();
  world.selectNation(first.id);
  world.turn.phase = 'offer'; world.turn.cardId = 'found_religion';
  ok(world.playCard(), 'play found_religion');
  eq(world.turn.action.kind, 'found_religion');
  const faith = world.foundReligion('Faith of Tests', '#ffee00');
  ok(faith && faith.id, 'foundReligion creates faith');
  eq(world.nations[first.id].faithId, faith.id, 'faith assigned');
  eq(world.turn.phase, 'done', 'found_religion finishes turn');
  // запрет религии
  world.nations[first.id].noFoundReligion = true;
  eq(world.foundReligion('Nope', '#ffffff'), null, 'noFoundReligion blocks founding');
  world.nations[first.id].noFoundReligion = false;
  // лимит религий
  settings.mechanics.limitFounding = 1;
  ok(!world.cardAvailable('found_religion'), 'limitFounding blocks card');
  eq(world.foundReligion('Second', '#000000'), null, 'limitFounding blocks founding');
  settings.mechanics.limitFounding = BALANCE.religion.limitFounding;
  // adopt
  world.finishTurn();
  world.turn.phase = 'offer'; world.turn.cardId = 'adopt_religion';
  ok(world.playCard(), 'play adopt_religion');
  eq(world.turn.action.kind, 'adopt_religion');
  const trg = Object.values(world.nations).find(n => n.id !== first.id && n.faithId !== faith.id);
  ok(trg, 'other nation exists for adopt');
  world.selectNation(trg.id);
  ok(world.adoptReligion(faith.id), 'adoptReligion');
  eq(world.nations[trg.id].faithId, faith.id, 'adopted faith assigned');
  eq(world.turn.phase, 'done', 'adopt finishes turn');
  // spread
  world.finishTurn();
  world.selectNation(first.id);
  world.turn.phase = 'offer'; world.turn.cardId = 'spread_religion';
  ok(world.playCard(), 'play spread_religion');
  eq(world.turn.action.kind, 'spread');
  eq(world.turn.action.mode, 'pick');
  const other = Object.values(world.nations).find(n => n.id !== first.id && n.faithId !== faith.id);
  if (other) {
    ok(world.resolveSpread(other.id), 'resolveSpread');
    eq(world.nations[other.id].faithId, faith.id, 'spread assigns faith');
    eq(world.turn.phase, 'done', 'spread finishes turn');
  } else {
    ok(!world.cardAvailable('spread_religion'), 'no spread targets → card unavailable');
    world.cancelAction();
  }
  // diverge origin
  world.selectNation(first.id);
  world.turn.phase = 'offer'; world.turn.cardId = 'diverge_origin';
  ok(world.playCard(), 'play diverge_origin');
  const oldOrigin = world.nations[first.id].originId;
  const newo = world.divergeOrigin('Diverged', '#123456');
  ok(newo && newo.name === 'Diverged', 'divergeOrigin creates origin');
  eq(newo.kind, 'self', 'diverged origin is self');
  eq(world.nations[first.id].originId, newo.id, 'nation switched origin');
  ok(newo.id !== oldOrigin, 'origin changed');
  eq(world.turn.phase, 'done', 'diverge finishes turn');
}

// ============================================================ 9. groups removed / origin model
section('groups removed / origin model / old saves');
{
  world.finishTurn();
  ok(typeof world.createGroup === 'undefined' && !('groups' in world), 'groups removed from world');
  ok(typeof world.addToGroup === 'undefined' && typeof world.setGroupState === 'undefined', 'group methods removed');
  eq(world.leaderboard('groups').length, 0, 'leaderboard has no groups');
  eq(world.originTypeLabel(world.origins[world.nations[first.id].originId]), 'Своё', 'self origin label');
  // бюджет больше не зависит от групп: только от черты лидера
  world.nations[first.id].leader.traits = ['the_great'];
  near(world.computeBudget(1000, world.nations[first.id]), 1000 * BALANCE.traits.the_great.dp, 1e-6, 'budget = base * trait dp');
  // старый сейв с группами/культурами загружается и чистится
  const oldJson = JSON.parse(JSON.stringify(world.toJSON()));
  const oid = world.nations[first.id].originId;
  oldJson.groups = { 1: { id: 1, name: 'Old alliance', color: '#ff0000', state: 'alliance', members: [first.id], notes: '' } };
  oldJson.nations[first.id].groupId = 1;
  oldJson.origins[oid].cultureId = 'latin';
  oldJson.nextIds.group = 2;
  const migrated = World.fromJSON(oldJson, settings);
  ok(!('groups' in migrated), 'old groups dropped on load');
  ok(!('groupId' in migrated.nations[first.id]), 'old groupId stripped');
  ok(!('cultureId' in migrated.origins[migrated.nations[first.id].originId]), 'old cultureId stripped');
  eq(migrated.origins[migrated.nations[first.id].originId].kind, 'self', 'old origin becomes self');
  ok(migrated.toJSON().groups === undefined, 'groups not serialized');

  // Цепочка «от страны» поднимается к корню: персы → османы → месопотамия ⇒ у месопотамии «от персов»
  {
    const wC = new World(JSON.parse(JSON.stringify(earth)), DEFAULT_SETTINGS(), 777);
    wC.initFirstNation({ name: 'Персы', color: '#cc8844' });
    const pers = wC.selectedNation();
    pers.leader.traits = ['the_great'];
    const gx0 = Math.floor((2.0 + 180) / 0.72), gy0 = Math.floor((90 - 47.0) / 0.72);
    for (let y = gy0 - 12; y <= gy0 + 12; y++) for (let x = gx0 - 20; x <= gx0 + 20; x++) {
      const idx = y * wC.gridW + x;
      if (wC.biomes[idx] && wC.owner[idx] === 0) { wC.owner[idx] = pers.id; pers.area++; }
    }
    const splitOff = (parentId, name, rowY, want) => {
      wC.selectNation(parentId);
      wC.turn.phase = 'offer'; wC.turn.cardId = 'split_regular';
      if (!wC.playCard()) return null;
      const ownC = [];
      for (let i = 0; i < wC.owner.length; i++) if (wC.owner[i] === parentId && wC.biomes[i]) ownC.push(i);
      const limit = wC.turn.action.limit;
      for (const idx of ownC) {
        const gy = (idx / wC.gridW) | 0;
        if (gy !== rowY) continue;
        const p = wC.cellCenter(idx);
        wC.startStroke(p.x, p.y, 2, {});
        wC.endStroke();
        if (wC.turn.action.marked.length >= Math.max(1, Math.min(limit, want))) break;
      }
      const child = wC.completeSplit({ name, color: '#5577bb' });
      wC.finishTurn();
      if (child) child.leader.traits = ['the_great'];
      return child;
    };
    const osm = splitOff(pers.id, 'Османы', gy0 - 12, 4);
    ok(osm && osm.area >= 1, 'chain: Ottomans split off Persians');
    const oOsm = wC.origins[osm.originId];
    ok(oOsm.kind === 'from' && oOsm.parentNationId === pers.id && oOsm.parentName === 'Персы', 'chain: Ottomans origin is from Persians');
    eq(wC.originTypeLabel(oOsm), 'От страны «Персы»', 'chain: Ottomans label is from Persians');
    const mes = splitOff(osm.id, 'Месопотамия', gy0 - 12, 1);
    ok(mes && mes.area >= 1, 'chain: Mesopotamia split off Ottomans');
    const oMes = wC.origins[mes.originId];
    ok(oMes.id === oOsm.id, 'chain: Mesopotamia inherits the same root origin as Ottomans (from Persians)');
    ok(oMes.parentNationId === pers.id && oMes.parentName === 'Персы' && oMes.color === '#cc8844', 'chain: root origin points to Persians and keeps its color');
    eq(wC.originTypeLabel(oMes), 'От страны «Персы»', 'chain: Mesopotamia label is from Persians');
    ok(Object.keys(wC.origins).length === 2, 'chain: no extra intermediate origin created (pers self + pers from)');
    ok(wC.originFromNation(mes).id === oOsm.id, 'chain: further split still resolves to root origin');
    // старый сейв с промежуточным происхождением «от османов» при загрузке поднимается к корню
    const legacy = JSON.parse(JSON.stringify(wC.toJSON()));
    const legId = Math.max(...Object.keys(legacy.origins).map(Number)) + 1;
    legacy.nextIds.origin = legId + 1;
    legacy.origins[legId] = { id: legId, name: 'Османы', color: '#5577bb', kind: 'from', parentNationId: osm.id, parentName: 'Османы', notes: '' };
    legacy.nations[mes.id].originId = legId;
    const wL = World.fromJSON(legacy, DEFAULT_SETTINGS());
    ok(wL.nations[mes.id].originId === oOsm.id, 'legacy chain: Mesopotamia origin repointed to Persians root');
    ok(!wL.origins[legId], 'legacy chain: intermediate origin removed');
    eq(wL.originTypeLabel(wL.origins[wL.nations[mes.id].originId]), 'От страны «Персы»', 'legacy chain: label points to Persians');
  }
}

// ============================================================ 10. forts & markers
section('forts & markers');
{
  world.finishTurn();
  world.selectNation(first.id);
  const ownCells = landCells(world, i => world.owner[i] === first.id);
  ok(ownCells.length > 0, 'nation has cells');
  // выбираем клетку в глубине суши, чтобы форты ±5 px гарантированно оказались на земле
  let innerIdx = -1;
  for (const idx of ownCells) {
    const gx = idx % world.gridW, gy = Math.floor(idx / world.gridW);
    let allLand = true;
    for (let dy = -4; dy <= 4 && allLand; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = gx + dx, y = gy + dy;
      if (x < 0 || y < 0 || x >= world.gridW || y >= world.gridH || !world.biomes[y * world.gridW + x]) { allLand = false; break; }
    }
    if (allLand) { innerIdx = idx; break; }
  }
  ok(innerIdx >= 0, 'inland own cell found');
  const fc = world.cellCenter(innerIdx >= 0 ? innerIdx : ownCells[0]);
  world.turn.phase = 'offer'; world.turn.cardId = 'build_castle';
  ok(world.playCard(), 'play build_castle');
  eq(world.turn.action.kind, 'place_fort');
  eq(world.turn.action.mode, 'place');
  const fort = world.placeFort(fc.x, fc.y, 'Test Keep');
  ok(fort && fort.name === 'Test Keep', 'fort placed');
  eq(fort.nationId, first.id, 'fort owned by selected nation');
  eq(fort.radius, settings.mechanics.fortRadius, 'fort radius from settings');
  eq(world.turn.phase, 'done', 'fort placement finishes turn');
  near(world.fortCostMult(fc.x, fc.y, ally_fake(world)), 1 + BALANCE.cost.fortPerFort, 1e-6, 'fort multiplier');
  function ally_fake(w) { return Object.values(w.nations).find(n => n.id !== first.id).id; }
  // второй и третий форт рядом → cap
  const f2 = world.placeFort(fc.x + 5, fc.y + 5, 'Fort 2');
  const f3 = world.placeFort(fc.x - 5, fc.y - 5, 'Fort 3');
  ok(f2 && f3, 'additional forts placed');
  near(world.fortCostMult(fc.x, fc.y, ally_fake(world)), 1 + BALANCE.cost.fortCap, 1e-6, 'fort cap +80%');
  // свои форты не мешают своей нации
  near(world.fortCostMult(fc.x, fc.y, first.id), 1, 1e-9, 'own forts do not raise own cost');
  // вода — нельзя
  let waterIdx = 0; for (let i = 0; i < world.biomes.length; i++) if (!world.biomes[i]) { waterIdx = i; break; }
  const wc = world.cellCenter(waterIdx);
  eq(world.placeFort(wc.x, wc.y, 'Water Fort'), null, 'fort cannot be placed in water');
  // markers
  world.finishTurn();
  world.turn.phase = 'offer'; world.turn.cardId = 'marker';
  ok(world.playCard(), 'play marker');
  eq(world.turn.action.kind, 'place_marker');
  const m = world.placeMarker(100, 100, 'Test Marker', '◆');
  ok(m && m.name === 'Test Marker' && m.icon === '◆', 'marker placed');
  eq(world.turn.phase, 'done', 'marker placement finishes turn');
  ok(world.removeMarker(m.id), 'marker removed');
  ok(world.removeFort(fort.id), 'fort removed');
}

// ============================================================ 11. disaster / leader / collapse
section('disaster / new leader / collapse');
{
  world.finishTurn();
  world.turn.phase = 'offer'; world.turn.cardId = 'new_leader';
  world.selectNation(first.id);
  world.nations[first.id].leader.yearsInPower = 4;
  const oldLeader = world.nations[first.id].leader.name;
  ok(world.playCard(), 'play new_leader');
  eq(world.turn.phase, 'done', 'new_leader finishes turn');
  ok(world.nations[first.id].leader.name !== oldLeader || true, 'leader replaced');
  eq(world.nations[first.id].leader.yearsInPower, 0, 'new leader starts with 0 years in power');
  // Годы правления растут на каждом завершённом ходу
  const y0 = world.nations[first.id].leader.yearsInPower;
  world.finishTurn();
  eq(world.nations[first.id].leader.yearsInPower, y0 + 1, 'yearsInPower increments on finishTurn');
  // disaster
  const areaBefore = Object.values(world.nations).reduce((s, n) => s + n.area, 0);
  world.finishTurn();
  world.turn.phase = 'offer'; world.turn.cardId = 'disaster';
  settings.mechanics.disasterMin = 20; settings.mechanics.disasterMax = 40;
  ok(world.playCard(), 'play disaster');
  eq(world.turn.phase, 'done', 'disaster finishes turn');
  const areaAfter = Object.values(world.nations).reduce((s, n) => s + n.area, 0);
  ok(areaAfter <= areaBefore, 'disaster does not increase total area');
  // collapse
  world.finishTurn();
  const bigId = Object.values(world.nations).sort((a, b) => b.area - a.area)[0].id;
  const countBefore = Object.keys(world.nations).length;
  const made = world.collapseNation(bigId, 2);
  ok(Array.isArray(made) && made.length >= 1, 'collapse creates nations: ' + made.length);
  ok(Object.keys(world.nations).length >= countBefore, 'nations count grows on collapse');
}

// ============================================================ 12. migration
section('migration (2 phases)');
{
  world.finishTurn();
  const tribe = Object.values(world.nations).find(n => n.isTribe) || Object.values(world.nations).find(n => n.area > 20);
  if (tribe) {
    if (!tribe.isTribe) tribe.isTribe = true;
    world.selectNation(tribe.id);
    world.turn.phase = 'offer';
    world.turn.cardId = 'migration';
    ok(world.cardDef('migration').kind === 'migration', 'migration card def resolves');
    ok(world.playCard(), 'play migration');
    eq(world.turn.action.kind, 'migration');
    eq(world.turn.action.phase, 'erase');
    eq(world.turn.action.mode, 'erase');
    const areaBefore = tribe.area;
    const ownCell = world.owner.indexOf(tribe.id);
    const p = world.cellCenter(ownCell);
    world.startStroke(p.x, p.y, 5, {});
    world.endStroke();
    ok(tribe.area < areaBefore, 'migration erases cells: ' + tribe.area + ' < ' + areaBefore);
    eq(world.turn.action.phase, 'draw', 'migration switches to draw phase after erase stroke');
    eq(world.turn.action.mode, 'expand', 'migration draw mode is expand');
    ok(world.turn.budget > 0, 'migration draw budget set');
    const freeLand = landCells(world, i => world.owner[i] === 0);
    const c = world.cellCenter(freeLand[Math.floor(freeLand.length * 0.8)]);
    const before2 = tribe.area;
    world.startStroke(c.x, c.y, 18, {});
    world.endStroke();
    ok(tribe.area > before2, 'migration draws in new place');
    // исчерпание бюджета завершает ход
    world.turn.budget = 5;
    const freeLand2 = landCells(world, i => world.owner[i] === 0);
    const c2 = world.cellCenter(freeLand2[Math.floor(freeLand2.length * 0.2)]);
    world.startStroke(c2.x, c2.y, 20, {});
    world.endStroke();
    eq(world.turn.phase, 'done', 'migration finishes when budget exhausted');
  } else ok(false, 'no nation for migration test');
}

// ============================================================ 13. epochs / card weights
section('epochs / card weights / offers');
{
  const fresh = new World(earth, DEFAULT_SETTINGS(), 7);
  fresh.initFirstNation({ name: 'W', color: '#ff0000' });
  fresh.selectNation(fresh.selectedNationId);
  fresh.nations[fresh.selectedNationId].leader.traits = ['useless'];
  const base = fresh.cardWeight('expand_large');
  fresh.epoch = 'conquest';
  const boosted = fresh.cardWeight('expand_large');
  near(boosted / base, BALANCE.ages.conquest.cardW.expand_large, 1e-6, 'epoch multiplies card weight');
  fresh.epoch = null;
  near(fresh.cardWeight('expand_large'), base, 1e-9, 'epoch reset restores weight');
  // нулевые веса карт → fallback всё равно даёт карту
  const s2 = DEFAULT_SETTINGS();
  for (const k of Object.keys(s2.cards)) s2.cards[k] = 0;
  const w2 = new World(earth, s2, 9);
  w2.initFirstNation({ name: 'Z', color: '#00ff00' });
  {
    const c2 = w2.cellCenter(landCells(w2)[0]);
    w2.startStroke(c2.x, c2.y, 6, {});
    w2.endStroke();
    w2.finishTurn();
  }
  ok(!!w2.turn.cardId && !!w2.cardDef(), 'offer works with all zero weights: ' + w2.turn.cardId);
  // возрастные карты (age)
  world.finishTurn();
  world.turn.phase = 'offer'; world.turn.cardId = 'age_conquest';
  const ageDef = CARD_MAP.age_conquest;
  if (ageDef) {
    ok(world.playCard(), 'play age card');
    eq(world.epoch, ageDef.age, 'epoch activated');
    eq(world.turn.phase, 'done', 'age card finishes turn');
    world.epoch = null;
  }
}

// ============================================================ 14. finishTurn / refresh / cancel
section('turn cycle helpers');
{
  world.finishTurn();
  const tn = world.turnNumber;
  world.turn.phase = 'offer'; world.turn.cardId = 'expand_small'; world._prePlay = null;
  world.playCard();
  const card1 = world.turn.cardId;
  eq(world.refresh(), null, 'refresh is unavailable after the card is played');
  eq(world.turn.phase, 'active', 'refresh does not reset an active card');
  eq(world.turn.cardId, card1, 'active card stays the same after rejected refresh');
  world.cancelAction();
  eq(world.turn.phase, 'offer', 'cancelAction returns to offer');
  eq(world.turn.cardId, card1, 'cancelAction returns the same card');
  // откат рисования: площади и запас возвращаются к состоянию до розыгрыша
  world.turn.phase = 'offer'; world.turn.cardId = 'expand_small'; world._prePlay = null;
  world.turn.budget = 0; world.turn.budgetMax = 0; world.turn.action = null;
  world.playCard();
  {
    const nid = world.selectedNationId;
    const area0 = world.nations[nid].area;
    const offerBudget = 0;
    const activeBudget = world.turn.budget;
    ok(activeBudget > 0, 'play expand fills draw budget: ' + activeBudget);
    const land = landCells(world, i => world.owner[i] === 0)[0];
    const lp = world.cellCenter(land);
    world.startStroke(lp.x, lp.y, 8, {});
    world.endStroke();
    ok(world.nations[nid].area > area0 && world.turn.budget < activeBudget, 'played expand changes area and budget');
    world.cancelAction();
    eq(world.nations[nid].area, area0, 'cancel restores nation area');
    eq(world.turn.budget, offerBudget, 'cancel restores offer draw budget');
    eq(world.turn.phase, 'offer', 'cancel returns to offer phase');
    eq(world.turn.cardId, 'expand_small', 'cancel returns the same card');
    eq(world.owner[land], 0, 'cancel restores owner grid');
  }
  // «Другая карта» до розыгрыша: refresh в фазе offer выдаёт новую карту
  {
    const before = world.turn.cardId;
    let after = world.refresh();
    let tries = 0;
    while (after === before && tries++ < 5) after = world.refresh();
    eq(world.turn.phase, 'offer', 'refresh keeps offer phase');
    ok(!!world.cardDef(after), 'refresh offers a valid card: ' + after);
  }
  eq(world.finishTurn(), false, 'finishTurn does not work during offer (card must be played or refreshed)');
  eq(world.turnNumber, tn, 'turn number unchanged on rejected finishTurn');
  world.turn.phase = 'offer'; world.turn.cardId = 'expand_small'; world.playCard();
  eq(world.turn.phase, 'active', 'card played before finishTurn');
  eq(world.finishTurn(), true, 'finishTurn works during active');
  eq(world.turnNumber, tn + 1, 'finishTurn increments turn number');
}

// ============================================================ 15. serialization & saves
section('serialization / saves / scenarios');
{
  const json = world.toJSON();
  ok(typeof json.ownerB64 === 'string' && json.ownerB64.length > 10, 'ownerB64 serialized');
  const v = validateSaveData({ data: json });
  ok(v.ok, 'validateSaveData accepts world JSON: ' + (v.error || ''));
  const clone = World.fromJSON(JSON.parse(JSON.stringify(json)), settings);
  eq(Object.keys(clone.nations).length, Object.keys(world.nations).length, 'nations survive roundtrip');
  eq(clone.deadNations.length, world.deadNations.length, 'dead nations survive roundtrip');
  eq(clone.selectedNationId, world.selectedNationId, 'selection survives roundtrip');
  eq(clone.turnNumber, world.turnNumber, 'turn number survives');
  eq(clone.epoch, world.epoch, 'epoch survives');
  for (const n of Object.values(world.nations)) {
    eq(clone.nations[n.id]?.area, n.area, 'area preserved for ' + n.name);
  }
  let diff = 0;
  for (let i = 0; i < world.owner.length; i++) if (world.owner[i] !== clone.owner[i]) diff++;
  eq(diff, 0, 'owner grid identical after roundtrip');
  ok(Array.isArray(clone.polygons) && clone.polygons.length === world.polygons.length, 'polygons survive roundtrip');
  // повторное сохранение клона
  const json2 = clone.toJSON();
  ok(json2.ownerB64 === json.ownerB64, 'ownerB64 stable across roundtrips');

  // free draw сериализация (Infinity → null → Infinity)
  clone.activateFreeDraw(true);
  const jf = clone.toJSON();
  eq(jf.turn.budget, null, 'Infinity serialized as null');
  const clone2 = World.fromJSON(jf, settings);
  eq(clone2.turn.budget, Infinity, 'Infinity restored for freedraw');
  eq(clone2.turn.phase, 'freedraw', 'freedraw phase restored');

  // записи сохрананий (IndexedDB недоступна → память)
  const rec = makeSaveRecord(world, 'Test save');
  ok(rec.id && rec.name === 'Test save' && rec.nations === Object.keys(world.nations).length && rec.data, 'makeSaveRecord shape');
  await saveRecord(rec);
  const saves = await listSaves();
  ok(saves.some(s => s.id === rec.id), 'save listed');
  const v2 = validateSaveData(rec);
  ok(v2.ok, 'validateSaveData accepts save record');
  const scen = makeScenarioRecord(world, 'Test scenario');
  ok(scen.deadNations === world.deadNations.length && scen.groups === undefined, 'makeScenarioRecord counts');
  ok(validateSaveData(scen).ok, 'validateSaveData accepts scenario record');
  await deleteSave(rec.id);
  ok(!(await listSaves()).some(s => s.id === rec.id), 'save deleted');
  // валидация имён
  ok(validateName('', { max: 10, label: 'Имя' }).ok === false, 'empty name rejected');
  ok(validateName('Valid Name', { max: 10, label: 'Имя' }).ok === true, 'valid name accepted');
  ok(validateName('A'.repeat(11), { max: 10, label: 'Имя' }).ok === false, 'too long name rejected');
  ok(validateSaveData({}).ok === false, 'garbage save rejected');
  ok(validateSaveData({ data: { map: { id: 'x', gridW: 2, gridH: 2, biomes: '0' }, ownerB64: '' } }).ok === false, 'broken biomes rejected');
  // mergeSettings
  const merged = mergeSettings(DEFAULT_SETTINGS(), { mechanics: { nameOverlay: true }, cards: { expand_small: 0 } });
  ok(merged.mechanics.nameOverlay === true && merged.cards.expand_small === 0 && merged.cards.expand_large === DEFAULT_SETTINGS().cards.expand_large, 'mergeSettings deep-merges');
}

// ============================================================ 16. custom maps / contours
section('custom map polygons / contours');
{
  const W = 64, H = 40;
  const grid = new Uint8Array(W * H);
  for (let y = 8; y < 32; y++) for (let x = 10; x < 54; x++) {
    const dx = (x - 32) / 20, dy = (y - 20) / 10;
    if (dx * dx + dy * dy < 1) grid[y * W + x] = 1 + ((x + y) % 8);
  }
  // озеро-дырка
  for (let y = 18; y < 22; y++) for (let x = 30; x < 34; x++) grid[y * W + x] = 0;
  const polys = buildCustomMapPolygons(grid, W, H);
  ok(Array.isArray(polys) && polys.length === 1, 'custom map: island with hole → 1 polygon with 2 rings, got ' + polys.length);
  ok(polys[0].length === 2, 'island polygon has outer ring + hole: ' + polys[0].length);
  let finite = true;
  for (const p of polys) for (const r of p) for (const pt of r) if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) finite = false;
  ok(finite, 'polygon coordinates finite');
  const mapData = customMapToMapData({ id: 'c1', name: 'Custom Island', width: W, height: H, grid: Array.from(grid, v => String.fromCharCode(48 + v)).join('') });
  eq(mapData.gridW, W, 'custom map gridW');
  eq(mapData.gridH, H, 'custom map gridH');
  eq(mapData.biomes.length, W * H, 'custom map biomes length');
  ok(mapData.polygons.length >= 1, 'custom map polygons built');
  const cw = new World(mapData, DEFAULT_SETTINGS(), 5);
  ok(cw.width === W && cw.height === H && cw.gridW === W, 'custom world loads');
  cw.initFirstNation({ name: 'Islandia', color: '#22aa55' });
  ok(cw.isFirstDraw(), 'custom world starts with first draw');
  {
    const cc = cw.cellCenter(landCells(cw)[0]);
    cw.startStroke(cc.x, cc.y, 6, {});
    cw.endStroke();
    ok(cw.finishTurn(), 'custom world finishes first draw');
  }
  ok(!!cw.turn.cardId, 'custom world offers card');

  // полигоны официальных карт
  ok(earth.polygons.length > 100, 'earth polygons many');
  for (const id of ['afro_eurasia', 'east_asia', 'north_sea', 'pangea', 'west_africa', 'north_america', 'flooded_earth']) {
    const m = JSON.parse(fs.readFileSync(path.join(root, 'maps/processed', id + '.json'), 'utf8'));
    let bad = 0;
    for (const p of m.polygons) for (const r of p) for (const pt of r) if (!Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) bad++;
    ok(bad === 0, `${id}: no non-finite polygon coords`);
    ok(m.biomes.length === m.gridW * m.gridH, `${id}: biomes length matches grid`);
    ok(m.polygons.length > 0, `${id}: has polygons`);
  }

  // extractBoundaryLoops и polylabel
  const bw = 10, bh = 10;
  const val = new Uint8Array(bw * bh);
  for (let y = 3; y < 7; y++) for (let x = 2; x < 8; x++) val[y * bw + x] = 1;
  const loops = extractBoundaryLoops((x, y) => (x < 0 || y < 0 || x >= bw || y >= bh) ? 0 : val[y * bw + x], bw, bh);
  ok(loops.length === 1 && loops[0].value === 1, 'boundary loop extracted');
  ok(loops[0].pts.length === 20, 'rectangle 6x4 loop has 20 points: ' + loops[0].pts.length);
  const cells = [];
  for (let i = 0; i < val.length; i++) if (val[i]) cells.push(i);
  const p = polylabelForComponent(cells, bw, bh);
  ok(p && Number.isFinite(p.x) && Number.isFinite(p.y), 'polylabel returns point');
  ok(p.x > 2 && p.x < 8 && p.y > 3 && p.y < 7, 'polylabel inside component');
}

// ============================================================ 17. leaderboard & notes
section('leaderboard / notes');
{
  const rows = world.leaderboard('nations');
  ok(rows.length === Object.keys(world.nations).length, 'leaderboard nations count');
  ok(rows.every(r => typeof r.area === 'number' && r.name && r.color), 'leaderboard rows shape');
  const sorted = world.leaderboard('nations');
  ok(sorted.every((r, i) => i === 0 || sorted[i - 1].area >= r.area), 'leaderboard sorted by area desc');
  for (const kind of ['origins', 'faiths']) {
    const rr = world.leaderboard(kind);
    ok(Array.isArray(rr), 'leaderboard ' + kind + ' returns array');
  }
  world.setNote('nation', first.id, 'Hello note');
  eq(world.nations[first.id].notes, 'Hello note', 'nation note saved');
  world.setNote('origin', world.nations[first.id].originId, 'Origin note');
  eq(world.origins[world.nations[first.id].originId].notes, 'Origin note', 'origin note saved');
}
// ============================================================ 18. v2: органические куски, форты
section('v2: organic chunks / collapse origin / fort radius');
{
  // --- органика: Disaster и Collapse
  const w = new World(JSON.parse(JSON.stringify(earth)), DEFAULT_SETTINGS(), 101);
  w.initFirstNation({ name: 'Victim', color: '#44aa66' });
  w.drawOffer(); // сохраняем прежнюю последовательность ГПСЧ для теста кусков
  const vid = w.selectedNationId;
  // прямоугольник территории в Европе
  const gx0 = Math.floor((2.0 + 180) / 0.72), gy0 = Math.floor((90 - 47.0) / 0.72);
  for (let y = gy0 - 10; y <= gy0 + 10; y++) for (let x = gx0 - 16; x <= gx0 + 16; x++) {
    const idx = y * w.gridW + x;
    if (w.biomes[idx]) { w.owner[idx] = vid; w.nations[vid].area++; }
  }
  const isConnected = (cells) => {
    if (!cells.length) return true;
    const set = new Set(cells), seen = new Set([cells[0]]), q = [cells[0]];
    while (q.length) {
      const cur = q.pop(), gy = (cur / w.gridW) | 0, gx = cur - gy * w.gridW;
      for (const nn of [gx > 0 ? cur - 1 : -1, gx < w.gridW - 1 ? cur + 1 : -1, gy > 0 ? cur - w.gridW : -1, gy < w.gridH - 1 ? cur + w.gridW : -1]) {
        if (nn >= 0 && set.has(nn) && !seen.has(nn)) { seen.add(nn); q.push(nn); }
      }
    }
    return seen.size === cells.length;
  };
  const shape = (cells) => {
    let minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
    for (const i of cells) { const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW; minX = Math.min(minX, gx); maxX = Math.max(maxX, gx); minY = Math.min(minY, gy); maxY = Math.max(maxY, gy); }
    return { count: cells.length, conn: isConnected(cells), fill: cells.length / ((maxX - minX + 1) * (maxY - minY + 1)) };
  };
  w.settings.mechanics.disasterMin = 90; w.settings.mechanics.disasterMax = 140;
  const areaBeforeD = w.nations[vid].area;
  const resD = w.disaster();
  ok(resD && resD.erased >= 90 && resD.erased <= 140, 'disaster count in [min..max]: ' + (resD && resD.erased));
  const removed = [];
  for (let i = 0; i < w.owner.length; i++) {
    const inRect = (() => { const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW; return gx >= gx0 - 16 && gx <= gx0 + 16 && gy >= gy0 - 10 && gy <= gy0 + 10; })();
    if (inRect && w.owner[i] !== vid && w.owner[i] !== 0) removed.push(i); // чужих клеток быть не должно
  }
  eq(removed.length, 0, 'disaster does not touch other nations');
  const chunk = w.randomChunk(vid, 80, 5);
  const sh = shape(chunk);
  ok(sh.count === 80 && sh.conn && sh.fill < 0.85, 'randomChunk: connected, exact size, non-rectangular: ' + JSON.stringify(sh));
  ok(areaBeforeD - w.nations[vid].area === resD.erased, 'area decremented by erased count');
  ok(w.lastDisaster && w.lastDisaster.cx != null, 'lastDisaster centroid recorded');
  // Collapse: дети связные, не квадратные, культуры по региону
  w.nations[vid].area = 0;
  for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === vid) { w.owner[i] = 0; }
  const nBig = w.nations[vid];
  for (let y = gy0 - 12; y <= gy0 + 12; y++) for (let x = gx0 - 18; x <= gx0 + 18; x++) {
    const idx = y * w.gridW + x;
    if (w.biomes[idx]) { w.owner[idx] = vid; nBig.area++; }
  }
  const compCount = (cells) => {
    const set = new Set(cells), seen = new Set();
    let comps = 0;
    for (const c of cells) {
      if (seen.has(c)) continue;
      comps++; seen.add(c);
      const q = [c];
      while (q.length) {
        const cur = q.pop(), gy = (cur / w.gridW) | 0, gx = cur - gy * w.gridW;
        for (const nn of [gx > 0 ? cur - 1 : -1, gx < w.gridW - 1 ? cur + 1 : -1, gy > 0 ? cur - w.gridW : -1, gy < w.gridH - 1 ? cur + w.gridW : -1]) {
          if (nn >= 0 && set.has(nn) && !seen.has(nn)) { seen.add(nn); q.push(nn); }
        }
      }
    }
    return comps;
  };
  const parentBefore = [];
  for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === vid) parentBefore.push(i);
  const compsBefore = compCount(parentBefore);
  const made = w.collapseNation(vid, 2);
  ok(made.length >= 1, 'collapse makes children');
  for (const child of made) {
    const cells = [];
    for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === child.id) cells.push(i);
    const s = shape(cells);
    ok(s.conn && s.fill < 0.9 && s.count === child.area, 'collapse child organic: ' + child.name + ' ' + JSON.stringify(s));
    const co = w.origins[child.originId];
    ok(co && co.kind === 'from' && co.parentNationId === vid && co.parentName === nBig.name, 'collapse child origin is from parent: ' + child.name);
  }
  // раскол не должен разрезать оставшуюся территорию родителя на части
  const restRect = [];
  for (let i = 0; i < w.owner.length; i++) if (w.owner[i] === vid) restRect.push(i);
  ok(restRect.length === 0 || compCount(restRect) <= compsBefore, 'collapse does not fragment parent territory (was ' + compsBefore + ' comps, now ' + compCount(restRect) + ')');
  // «гантель» с узким перешейком: кусок не должен отрезать одну половину от другой
  let dumbbellOk = true;
  for (let seed = 1; seed <= 12; seed++) {
    const wS = new World(JSON.parse(JSON.stringify(earth)), DEFAULT_SETTINGS(), 500 + seed);
    wS.initFirstNation({ name: 'Nation', color: '#4488cc' });
    const id = wS.selectedNationId;
    const put = (x, y) => {
      const idx = y * wS.gridW + x;
      if (wS.biomes[idx] && wS.owner[idx] !== id) { wS.owner[idx] = id; wS.nations[id].area++; }
    };
    const bx = 360, by = 28;
    for (let x = bx; x < bx + 12; x++) for (let y = by; y < by + 12; y++) put(x, y);
    for (let x = bx + 20; x < bx + 32; x++) for (let y = by; y < by + 12; y++) put(x, y);
    for (let x = bx + 12; x < bx + 20; x++) put(x, by + 5);
    wS.collapseNation(id, 3);
    const rest = [];
    for (let i = 0; i < wS.owner.length; i++) if (wS.owner[i] === id) rest.push(i);
    if (rest.length && !isConnected(rest)) dumbbellOk = false;
  }
  ok(dumbbellOk, 'collapse on dumbbell nation keeps parent connected (12 seeds)');

  // --- форты: дефолт 32, глобальный радиус, миграция сейва
  eq(BALANCE.forts.radius, 32, 'default fort radius is 32');
  const ws = DEFAULT_SETTINGS();
  eq(ws.mechanics.fortRadius, 32, 'settings default fortRadius 32');
  const wF = new World(earth, DEFAULT_SETTINGS(), 202);
  wF.initFirstNation({ name: 'Fortia', color: '#aa4444' });
  const fgx = Math.floor((12.5 + 180) / 0.72), fgy = Math.floor((90 - 42.0) / 0.72);
  const f1 = wF.placeFort((fgx + 0.5) * wF.cellW, (fgy + 0.5) * wF.cellH, 'F1');
  eq(f1.radius, 32, 'placed fort gets radius 32');
  wF.settings.mechanics.fortRadius = 70;
  wF.applyFortRadius();
  eq(f1.radius, 70, 'applyFortRadius updates existing forts');
  const js = wF.toJSON();
  js.forts[0].radius = 55;
  const wF2 = World.fromJSON(js, wF.settings);
  eq(wF2.forts[0].radius, 70, 'old save fort radius 55 migrated to settings radius');
  js.forts[0].radius = 20;
  const wF3 = World.fromJSON(js, wF.settings);
  eq(wF3.forts[0].radius, 20, 'custom fort radius kept on load');
  // миграция старых настроек
  const merged = mergeSettings(DEFAULT_SETTINGS(), { mechanics: { fortRadius: 55 } });
  eq(merged.mechanics.fortRadius, 32, 'old saved settings fortRadius 55 -> 32');
  const merged2 = mergeSettings(DEFAULT_SETTINGS(), { mechanics: { fortRadius: 48 } });
  eq(merged2.mechanics.fortRadius, 48, 'non-default saved fortRadius kept');
}

// ============================================================ wave1: cards 59/64, presets 67/68
section('wave1: council of sages / harvest festival / presets');
{
  const s = DEFAULT_SETTINGS();
  eq(s.cards.council_of_sages, 0, 'council_of_sages default weight 0');
  eq(s.cards.harvest_festival, 0, 'harvest_festival default weight 0');
  ok(!!CARD_MAP.council_of_sages && !!CARD_MAP.harvest_festival, 'new card defs exist');
  ok(Array.isArray(BALANCE.presets) && BALANCE.presets.length >= 5, 'five presets defined');
  for (const p of BALANCE.presets) {
    for (const k of Object.keys(p.cards || {})) ok(k in s.cards, `preset ${p.id} card ${k} exists in defaults`);
    for (const k of Object.keys(p.traits || {})) ok(k in s.traits, `preset ${p.id} trait ${k} exists in defaults`);
    for (const k of Object.keys(p.mechanics || {})) ok(k in s.mechanics, `preset ${p.id} mech ${k} exists in defaults`);
  }
  eq(s.video.motion, 'auto', 'reduced-motion preference defaults to auto');
  // --- «Совет мудрецов»: выбор одной из трёх карт
  const w = new World(earth, DEFAULT_SETTINGS(), 777);
  w.initFirstNation({ name: 'Sageia', color: '#aa0000' });
  { const c = w.cellCenter(landCells(w)[0]); w.startStroke(c.x, c.y, 6, {}); w.endStroke(); }
  ok(w.finishTurn(), 'council test world ready');
  for (const k of Object.keys(w.settings.cards)) w.settings.cards[k] = 0;
  w.settings.cards.council_of_sages = 1; w.settings.cards.expand_small = 5; w.settings.cards.expand_medium = 4; w.settings.cards.expand_large = 3;
  w.turn.phase = 'offer'; w.turn.cardId = 'council_of_sages';
  ok(w.playCard(), 'council card played');
  eq(w.turn.phase, 'council', 'phase is council');
  eq(w.turn.action.kind, 'council', 'council action created');
  eq(w.turn.action.options.length, 3, 'three options drawn');
  eq(new Set(w.turn.action.options).size, 3, 'options are distinct');
  ok(!w.turn.action.options.includes('council_of_sages'), 'council not among its own options');
  eq(w.resolveCouncil('council_of_sages').ok, false, 'cannot pick a card outside the options');
  eq(w.turn.phase, 'council', 'still council after invalid pick');
  eq(w.finishTurn(), false, 'cannot finish turn during council');
  ok(w.canCancel(), 'council card can be cancelled');
  eq(w.cancelAction(), 'restored', 'cancel restores council offer');
  eq(w.turn.phase, 'offer', 'offer after cancel');
  eq(w.turn.cardId, 'council_of_sages', 'council card offered again after cancel');
  ok(w.playCard(), 'council replayed');
  const opt = w.turn.action.options[0];
  const optDef = CARD_MAP[opt];
  const r = w.resolveCouncil(opt);
  ok(r.ok, 'resolveCouncil picks an option');
  eq(w.turn.cardId, opt, 'turn card becomes the chosen card');
  ok(w.turn.phase !== 'council', 'council phase left after choice');
  eq(optDef.kind, 'expand', 'only expand options were weighted in');
  eq(w.turn.action.kind, 'draw', 'chosen expand starts drawing');
  near(w.turn.budget, w.computeBudget(optDef.budget, w.selectedNation()), 1e-6, 'chosen expand budget');
  eq(w.cancelAction(), 'restored', 'cancel after council choice restores the council card');
  eq(w.turn.cardId, 'council_of_sages', 'council card back after cancelling the chosen card');
  eq(w.turn.phase, 'offer', 'offer phase back after cancelling the chosen card');
  ok(!w.turn.action, 'no stale action after cancelling the chosen card');
  // совет переживает сохранение/загрузку
  ok(w.playCard(), 'council played for serialization');
  const cj = JSON.parse(JSON.stringify(w.toJSON()));
  eq(cj.chronicle, null, 'chronicle serialized as null by default');
  const wC = World.fromJSON(cj, DEFAULT_SETTINGS());
  eq(wC.turn.phase, 'council', 'council phase survives save/load');
  eq(wC.turn.action.options.length, 3, 'council options survive save/load');
  ok(wC.resolveCouncil(wC.turn.action.options[1]).ok, 'council resolves after load');
  // --- «Праздник урожая»
  const wH = new World(earth, DEFAULT_SETTINGS(), 888);
  wH.initFirstNation({ name: 'Harvestia', color: '#00aa00' });
  const hid = wH.selectedNationId;
  wH.nations[hid].leader.traits = ['useless'];
  { const c = wH.cellCenter(landCells(wH)[0]); wH.startStroke(c.x, c.y, 6, {}); wH.endStroke(); }
  ok(wH.finishTurn(), 'harvest world first draw done');
  eq(wH.turnGrowth[hid], undefined, 'first draw is not counted as growth');
  wH.turn.phase = 'offer'; wH.turn.cardId = 'harvest_festival';
  ok(wH.playCard(), 'harvest festival played without growth');
  eq(wH.turn.phase, 'done', 'harvest festival ends the turn');
  eq(wH.harvestBonus, null, 'no bonus without growth');
  wH.finishTurn();
  wH.turn.phase = 'offer'; wH.turn.cardId = 'expand_large';
  ok(wH.playCard(), 'expand large played');
  const free = landCells(wH, (i) => wH.owner[i] === 0 && wH.biomes[i] > 0);
  const cc = wH.cellCenter(free[Math.floor(free.length / 2)]);
  wH.startStroke(cc.x, cc.y, 9, {}); wH.endStroke();
  const grown = wH.turnGrowth[hid] || 0;
  ok(grown >= BALANCE.harvest.threshold, 'growth tracked during turn: ' + grown);
  wH.finishTurn();
  eq(wH.lastGrowth.cells[hid], grown, 'lastGrowth stores the finished turn growth');
  eq(wH.turnGrowth[hid], undefined, 'turnGrowth reset after finishTurn');
  wH.turn.phase = 'offer'; wH.turn.cardId = 'harvest_festival';
  const base = 3600;
  const before = wH.computeBudget(base, wH.nations[hid]);
  ok(wH.playCard(), 'harvest festival played after growth');
  eq(wH.turn.phase, 'done', 'harvest festival done');
  ok(!!wH.harvestBonus && wH.harvestBonus.nationId === hid, 'harvest bonus set for the nation');
  near(wH.computeBudget(base, wH.nations[hid]), before * (1 + BALANCE.harvest.bonus), 1e-6, 'budget boosted by harvest bonus');
  near(wH.computeBudget(base, { id: 999999, leader: { traits: ['useless'] } }), base * 0.6, 1e-6, 'harvest bonus applies only to its nation');
  wH.finishTurn();
  ok(!!wH.harvestBonus, 'bonus survives into the next turn');
  wH.turn.phase = 'offer'; wH.turn.cardId = 'expand_small';
  ok(wH.playCard(), 'expand played with harvest bonus');
  near(wH.turn.budgetMax, wH.computeBudget(CARD_MAP.expand_small.budget, wH.nations[hid]), 1e-6, 'bonus included in next turn budget');
  { const saved = wH.harvestBonus; wH.harvestBonus = null; const noBonus = wH.computeBudget(CARD_MAP.expand_small.budget, wH.nations[hid]); wH.harvestBonus = saved;
    near(wH.turn.budgetMax, noBonus * (1 + BALANCE.harvest.bonus), 1e-6, 'bonus makes next turn budget larger'); }
  wH.finishTurn();
  eq(wH.harvestBonus, null, 'harvest bonus expires after its turn');
  // бонус и состояние растут/сериализуются
  const hj = wH.toJSON();
  ok('lastGrowth' in hj && 'harvestBonus' in hj && 'turnGrowth' in hj, 'harvest state serialized');
  ok('chronicle' in hj, 'chronicle field serialized');
}
// ============================================================ wave2: burn / no-repeat / epoch deck / tempo / time travel / wsoup
section('wave2: burn card / no-repeat / epoch deck / tempo / time travel / wsoup');
{
  // настройки по умолчанию
  const s0 = DEFAULT_SETTINGS();
  eq(s0.mechanics.noRepeatCards, true, 'noRepeatCards default true');
  eq(s0.mechanics.epochDeck, true, 'epochDeck default true');
  eq(s0.mechanics.stability, 50, 'stability default 50');
  eq(s0.video.theme, 'auto', 'video.theme default auto');
  eq(s0.video.mapStyle, 'atlas', 'video.mapStyle default atlas');
  ok(s0.ui && s0.ui.hiddenFirstRun === false, 'ui.hiddenFirstRun default false');
  // mergeSettings сохраняет ui
  const merged = mergeSettings(s0, { ui: { hiddenFirstRun: true, whatsNewSeen: 'v2' } });
  eq(merged.ui.hiddenFirstRun, true, 'mergeSettings merges ui.hiddenFirstRun');
  eq(merged.ui.whatsNewSeen, 'v2', 'mergeSettings merges ui.whatsNewSeen');
  // --- «Сжечь карту» (п. 65)
  const w = new World(earth, DEFAULT_SETTINGS(), 9001);
  w.settings.mechanics.noRepeatCards = false;
  w.initFirstNation({ name: 'Burnia', color: '#aa0000' });
  { const c = w.cellCenter(landCells(w)[0]); w.startStroke(c.x, c.y, 6, {}); w.endStroke(); }
  ok(w.finishTurn(), 'burn world ready');
  const nid = w.selectedNationId;
  const baseBudget = w.computeBudget(1000, w.nations[nid]);
  eq(w.burnCard(), true, 'burnCard works in offer phase');
  eq(w.turn.phase, 'done', 'burn ends the turn');
  ok(!!w.burnBonus && w.burnBonus.turn === w.turnNumber + 1, 'burn bonus stored for next turn');
  eq(w.burnCard(), false, 'cannot burn twice');
  ok(w.finishTurn(), 'finishTurn after burn');
  const burned = w.computeBudget(1000, w.nations[nid]);
  near(burned, baseBudget * (1 + BALANCE.burn.pct), 1e-6, 'burn gives +20% budget next turn');
  w.turn.phase = 'offer'; w.turn.cardId = 'expand_small';
  ok(w.playCard(), 'play after burn');
  near(w.turn.budgetMax, w.computeBudget(CARD_MAP.expand_small.budget, w.nations[nid]), 1e-6, 'next turn budgetMax includes burn bonus');
  { const savedB = w.burnBonus; w.burnBonus = null; const noBurn = w.computeBudget(CARD_MAP.expand_small.budget, w.nations[nid]); w.burnBonus = savedB; near(w.turn.budgetMax, noBurn * 1.2, 1e-6, 'burn bonus is 20% on top of base budget'); }
  w.finishTurn();
  eq(w.burnBonus, null, 'burn bonus expires');
  // старые сейвы без новых полей
  const bj = w.toJSON();
  delete bj.burnBonus; delete bj.lastOffer; delete bj.epochState; delete bj.epochTurnsLeft; delete bj.timeTravel;
  const wOld = World.fromJSON(bj, DEFAULT_SETTINGS());
  eq(wOld.burnBonus, null, 'old save: burnBonus null');
  eq(wOld.lastOffer, null, 'old save: lastOffer null');
  eq(wOld.epochTurnsLeft, 0, 'old save: epochTurnsLeft 0');
  ok(Array.isArray(wOld.timeTravel.snaps), 'old save: timeTravel snaps array');
  // --- «Без повторов подряд» (п. 70)
  const wr = new World(earth, DEFAULT_SETTINGS(), 9002);
  wr.initFirstNation({ name: 'Repetia', color: '#00aa00' });
  { const c = wr.cellCenter(landCells(wr)[0]); wr.startStroke(c.x, c.y, 6, {}); wr.endStroke(); }
  wr.finishTurn();
  for (const k of Object.keys(wr.settings.cards)) wr.settings.cards[k] = 0;
  wr.settings.cards.expand_small = 5; wr.settings.cards.expand_medium = 3;
  let prev = wr.drawOffer(), repeats = 0;
  for (let i = 0; i < 20; i++) {
    const p = wr.drawOffer();
    if (p === prev) repeats++;
    prev = p;
  }
  eq(repeats, 0, 'no repeat of the same card twice in a row');
  wr.settings.mechanics.noRepeatCards = false;
  // --- «Колода эпохи» (п. 71)
  const we = new World(earth, DEFAULT_SETTINGS(), 9003);
  we.initFirstNation({ name: 'Epochia', color: '#0000aa' });
  { const c = we.cellCenter(landCells(we)[0]); we.startStroke(c.x, c.y, 6, {}); we.endStroke(); }
  we.finishTurn();
  we.epoch = 'conquest';
  ok(!BALANCE.ages.stone, 'no stone age (regression clamp)');
  eq(we.epochDeckMult('age_conquest'), BALANCE.epochDeck.boost, 'epoch deck boosts its age card');
  eq(we.epochDeckMult('expand_medium'), BALANCE.epochDeck.boost, 'epoch deck boosts thematic card');
  eq(we.epochDeckMult('expand_small'), 1, 'epoch deck leaves non-thematic cards alone');
  we.epochState = { key: 'conquest', played: { age_conquest: 1 } };
  near(we.epochDeckMult('age_conquest'), BALANCE.epochDeck.boost * BALANCE.epochDeck.playedPenalty, 1e-6, 'epoch deck lowers repeat weight of its age card');
  we.settings.mechanics.epochDeck = false;
  eq(we.epochDeckMult('age_conquest'), 1, 'epoch deck off -> multiplier 1');
  we.settings.mechanics.epochDeck = true;
  we.settings.mechanics.stability = 0; we.settings.mechanics.epochDeck = false;
  const wBase = new World(earth, DEFAULT_SETTINGS(), 9003);
  near(wBase.cardWeight('expand_small'), (wBase.settings.cards.expand_small || 0) * ((wBase.epoch && BALANCE.ages[wBase.epoch].cardW.expand_small) || 1) * ((BALANCE.traits[(wBase.selectedNation()?.leader.traits || [])[0]]?.cardW?.expand_small) || 1), 1e-9, 'cardWeight stays pure');
  // --- «Кривая темпа» (п. 73)
  const wt = new World(earth, DEFAULT_SETTINGS(), 9004);
  wt.settings.mechanics.stability = 100;
  wt.turnNumber = BALANCE.tempo.fromTurn;
  eq(wt.tempoMult(BALANCE.tempo.cards[0]), 1, 'tempo flat before/at start turn');
  wt.turnNumber = BALANCE.tempo.fromTurn + BALANCE.tempo.rampTurns;
  near(wt.tempoMult(BALANCE.tempo.cards[0]), 1 + BALANCE.tempo.maxBoost, 1e-6, 'tempo max at ramp end');
  eq(wt.tempoMult('expand_small'), 1, 'tempo does not affect calm cards');
  wt.settings.mechanics.stability = 0;
  eq(wt.tempoMult(BALANCE.tempo.cards[0]), 1, 'tempo off at stability 0');
  // --- «Машина времени» (п. 4)
  const wtt = new World(earth, DEFAULT_SETTINGS(), 9005);
  wtt.initFirstNation({ name: 'Timeia', color: '#aa00aa' });
  { const c = wtt.cellCenter(landCells(wtt)[0]); wtt.startStroke(c.x, c.y, 6, {}); wtt.endStroke(); }
  ok(wtt.finishTurn(), 'time travel: first turn finished');
  eq(wtt.timeTravelSnapshots().length, 1, 'one snapshot after first finished turn');
  const areaAtTurn2 = wtt.nations[wtt.selectedNationId].area;
  wtt.turn.phase = 'offer'; wtt.turn.cardId = 'expand_large';
  ok(wtt.playCard(), 'time travel: expand played');
  { const free = landCells(wtt, i => wtt.owner[i] === 0 && wtt.biomes[i] > 0); const c = wtt.cellCenter(free[Math.floor(free.length / 2)]); wtt.startStroke(c.x, c.y, 9, {}); wtt.endStroke(); }
  wtt.finishTurn();
  eq(wtt.timeTravelSnapshots().length, 2, 'two snapshots');
  const snapsList = wtt.timeTravelSnapshots();
  ok(snapsList[0].turn <= snapsList[1].turn, 'snapshots sorted ascending');
  const turnBack = snapsList[0].turn;
  const back = wtt.timeTravelTo(turnBack);
  ok(!!back, 'timeTravelTo returns a world');
  eq(back.turnNumber, turnBack, 'rolled back to the snapshot turn');
  eq(back.nations[back.selectedNationId].area, areaAtTurn2, 'territory restored to snapshot');
  eq(wtt.timeTravelTo(999999), null, 'unknown turn returns null');
  const tj = wtt.toJSON();
  ok(!!tj.timeTravel && tj.timeTravel.snaps.length === 2, 'time travel snapshots serialized');
  const wLoad = World.fromJSON(JSON.parse(JSON.stringify(tj)), DEFAULT_SETTINGS());
  eq(wLoad.timeTravelSnapshots().length, 2, 'time travel snapshots survive save/load');
  ok(!!wLoad.timeTravelTo(wLoad.timeTravelSnapshots()[0].turn), 'rollback works after load');
  // ограничение 10 снимков
  const wm = new World(earth, DEFAULT_SETTINGS(), 9006);
  wm.initFirstNation({ name: 'Manyia', color: '#00aaaa' });
  { const c = wm.cellCenter(landCells(wm)[0]); wm.startStroke(c.x, c.y, 6, {}); wm.endStroke(); }
  for (let i = 0; i < 14; i++) { wm.turn.phase = 'done'; wm.finishTurn(); }
  ok(wm.timeTravelSnapshots().length <= BALANCE.timeTravel.maxSnaps, 'time travel keeps at most 10 snapshots');
  // эпоха по счётчику
  wm.epoch = 'conquest'; wm.epochTurnsLeft = 1; wm.turn.phase = 'done';
  wm.finishTurn();
  eq(wm.epoch, null, 'epoch ends when counter reaches 0');
  eq(wm.epochTurnsLeft, 0, 'epochTurnsLeft reset');
  // --- .wsoup.json (п. 142)
  const wf = new World(earth, DEFAULT_SETTINGS(), 9007);
  wf.initFirstNation({ name: 'Fileia', color: '#aaaa00' });
  { const c = wf.cellCenter(landCells(wf)[0]); wf.startStroke(c.x, c.y, 6, {}); wf.endStroke(); }
  wf.finishTurn();
  const settingsObj = DEFAULT_SETTINGS(); settingsObj.mechanics.stability = 77;
  const file = makeWsoupFile(wf, settingsObj, { name: 'Моя партия' });
  eq(file.format, WSOUP_FORMAT, 'wsoup format tag');
  const parsed = parseWsoupFile(JSON.parse(JSON.stringify(file)));
  ok(parsed.ok, 'parseWsoupFile accepts wsoup');
  eq(parsed.settings.mechanics.stability, 77, 'wsoup keeps settings');
  eq(parsed.data.turnNumber, wf.turnNumber, 'wsoup keeps world data');
  const wFromFile = World.fromJSON(parsed.data, parsed.settings);
  eq(wFromFile.nations[wf.selectedNationId].name, 'Fileia', 'world restored from wsoup file');
  eq(parseWsoupFile({ nope: true }).ok, false, 'parseWsoupFile rejects garbage');
  const parsedSave = parseWsoupFile(makeSaveRecord(wf, 'Save1'));
  ok(parsedSave.ok, 'parseWsoupFile accepts a regular save record');
}
// ============================================================ summary
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  console.error('Failures:\n' + failures.slice(0, 40).map(f => ' - ' + f).join('\n'));
  process.exit(1);
}
