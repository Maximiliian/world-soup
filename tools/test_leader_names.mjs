// Unit-тесты региональных имён правителей и династий (задача 12). Без браузера.
// Запуск: node tools/test_leader_names.mjs (входит в npm test)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  pickLeaderIdentity, pickRegionalLeaderName, pickRegionalDynasty, pickHeirIdentity, regionalLeaderPool,
  regionForPoint, regionForCellIndex, regionForNation, resolveRegion,
  ensureRegionalNames, primeRegionRegistry, setRegionRegistry, getRegionRegistrySync, clearLeaderNamesCache,
  leaderBaseName,
} from '../src/core/leaderNames.js';
import { NAME_POOLS, NEUTRAL_POOL } from '../src/config/cultures.js';
import { LEADER_NAMES, LEADER_NAMES_BY_LANG, DYNASTY_NAMES_BY_LANG } from '../src/config/content.js';
import { RNG } from '../src/core/rng.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REG_DIR = path.join(ROOT, 'maps', 'regions');
const readJSON = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; failures.push(msg); console.error('  FAIL:', msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`); }

const MAPS = ['europe', 'earth', 'japan_korea', 'british_isles', 'australia', 'caribbean', 'arctic', 'antarctica'];

// Мир-заглушка: только поля, которые читает leaderNames.js (mapId, settings, rng, nations, сетка, owner).
function mockWorld(mapId, { langLeaders = null, seed = 20261220 } = {}) {
  const reg = getRegionRegistrySync(mapId);
  const w = {
    mapId,
    settings: { mechanics: langLeaders ? { langLeaders } : {} },
    rng: new RNG(seed),
    nations: {},
    gridW: reg ? reg.gridW : 0,
    gridH: reg ? reg.gridH : 0,
    width: reg ? reg.width : 0,
    height: reg ? reg.height : 0,
    owner: null,
  };
  w.cellW = w.gridW ? w.width / w.gridW : 0;
  w.cellH = w.gridH ? w.height / w.gridH : 0;
  w.owner = new Uint16Array(w.gridW * w.gridH);
  return w;
}

function anchorsOf(region) {
  const a = Array.isArray(region.anchors) ? region.anchors : [];
  return a.find((x) => x && x.kind === 'capital') || a[0] || null;
}

const inPool = (name, pool) => pool.male.includes(name) || pool.female.includes(name);
const lowerSet = (arr) => new Set(arr.map((s) => String(s).toLowerCase()));

// ============================================================ 1. загрузка реестров с диска в sync-кэш
const regs = {};
for (const id of MAPS) {
  ok(fs.existsSync(path.join(REG_DIR, id + '.json')), `${id}: реестр существует`);
  regs[id] = readJSON(path.join(REG_DIR, id + '.json'));
  const r = setRegionRegistry(id, regs[id]);
  ok(!!r && getRegionRegistrySync(id) === regs[id], `${id}: setRegionRegistry кладёт реестр в sync-кэш`);
}
{
  // мусор в setRegionRegistry не ломает кэш
  eq(setRegionRegistry('bad_map', { foo: 1 }), null, 'setRegionRegistry: не-реестр → null');
  eq(getRegionRegistrySync('bad_map'), null, 'setRegionRegistry: не-реестр не кладётся');
  eq(setRegionRegistry('x', null), null, 'setRegionRegistry: null допустим');
}

// ============================================================ 2. приоритет региона: имена/династии ∈ пул культуры региона
for (const id of MAPS) {
  const reg = regs[id];
  // langLeaders специально задаём чужой ('anglo'), чтобы поймать подмену глобальным языком.
  const world = mockWorld(id, { langLeaders: 'anglo' });
  const anglo = lowerSet([...LEADER_NAMES_BY_LANG.anglo]);
  let checkedRegions = 0, checkedNames = 0, checkedDyn = 0, badNames = [], badDyn = [], badRegion = [];
  for (const region of reg.regions) {
    const a = anchorsOf(region);
    if (!a) { badRegion.push(`${region.id}: нет якорей`); continue; }
    const pool = NAME_POOLS[region.culture];
    if (!pool) { badRegion.push(`${region.id}: нет пула для культуры ${region.culture}`); continue; }
    const allowedM = new Set([...pool.male, ...pool.female]);
    const allowedD = new Set(pool.dynasties);
    const pt = { x: a.x, y: a.y };
    const resolved = regionForPoint(world, a.x, a.y);
    if (!resolved || resolved.regionId !== region.id) { badRegion.push(`${region.id}: якорь «${a.ru}» → ${resolved && resolved.regionId}`); continue; }
    const rp = regionalLeaderPool(world, pt);
    if (!rp || rp.regionId !== region.id || rp.culture !== region.culture) { badRegion.push(`${region.id}: regionalLeaderPool неверен`); continue; }
    if (rp.male.some((m) => !pool.male.includes(m)) || rp.dynasties.some((d) => !pool.dynasties.includes(d))) {
      badRegion.push(`${region.id}: пул региона не совпадает с NAME_POOLS[${region.culture}] (rulerNames не подмешиваются)`);
    }
    checkedRegions++;
    for (let i = 0; i < 30; i++) {
      const r = pickRegionalLeaderName(world, pt);
      if (!r) { badNames.push(`${region.id}: null`); continue; }
      checkedNames++;
      if (!allowedM.has(r.name)) badNames.push(`${region.id}/${region.culture}: имя «${r.name}» вне пула культуры`);
      if (!allowedD.has(r.dynasty)) badD.push(`${region.id}/${region.culture}: династия «${r.dynasty}» вне пула культуры`);
      if (!r.regional || r.regionId !== region.id || r.culture !== region.culture) badNames.push(`${region.id}: неверные метаданные (${r.regionId}/${r.culture})`);
      if (!r.titlesM || !r.titlesM.length) badNames.push(`${region.id}: нет титулов`);
      checkedDyn++;
    }
    // pickLeaderIdentity с тем же таргетом обязан вести себя как региональный (не глобальный)
    for (let i = 0; i < 10; i++) {
      const r = pickLeaderIdentity(world, pt);
      checkedNames++;
      if (!r || !r.regional || !allowedM.has(r.name)) badNames.push(`${region.id}: pickLeaderIdentity вернул «${r && r.name}» (regional=${r && r.regional})`);
      if (r && !allowedD.has(r.dynasty)) badD.push(`${region.id}: pickLeaderIdentity династия «${r.dynasty}» вне пула`);
    }
    // «нет чужих имён»: ни одно выбранное имя не должно быть из англо-пула, если оно не входит в пул культуры
    for (let i = 0; i < 15; i++) {
      const r = pickRegionalLeaderName(world, pt);
      if (r && anglo.has(r.name) && !allowedM.has(r.name)) badNames.push(`${region.id}: чужое англо-имя «${r.name}» при культуре ${region.culture}`);
    }
  }
  ok(badRegion.length === 0, `${id}: регионы/якоря/пулы без расхождений` + (badRegion.length ? ' — ' + badRegion.slice(0, 5).join('; ') : ''));
  ok(checkedRegions === reg.regions.length, `${id}: проверены все регионы (${checkedRegions}/${reg.regions.length})`);
  ok(badNames.length === 0, `${id}: все имена (${checkedNames}) ∈ пул культуры своего региона` + (badNames.length ? ' — ' + badNames.slice(0, 6).join('; ') : ''));
  ok(badDyn.length === 0, `${id}: все династии (${checkedDyn}) ∈ пул культуры своего региона` + (badDyn.length ? ' — ' + badDyn.slice(0, 6).join('; ') : ''));
}

// ============================================================ 3. приоритет региона над глобальным langLeaders
{
  // earth: регион west_africa (west_african), langLeaders='slavic' — имена строго из west_african
  const world = mockWorld('earth', { langLeaders: 'slavic' });
  const reg = regs.earth.regions.find((r) => r.culture === 'west_african');
  ok(!!reg, 'earth: найден регион культуры west_african');
  const a = anchorsOf(reg);
  const pool = NAME_POOLS.west_african;
  const slav = lowerSet(LEADER_NAMES_BY_LANG.slavic);
  let fromOwn = 0, fromSlav = 0, foreign = 0;
  let cur = { x: a.x, y: a.y };
  for (let i = 0; i < 200; i++) {
    const r = pickRegionalLeaderName(world, cur);
    if (inPool(r.name, pool)) fromOwn++;
    else foreign++;
    if (slav.has(r.name) && !inPool(r.name, pool)) fromSlav++;
  }
  ok(fromOwn === 200 && foreign === 0, `приоритет региона: 200/200 имён из west_african при langLeaders=slavic (своих ${fromOwn}, чужих ${foreign})`);
  eq(fromSlav, 0, 'приоритет региона: славянских имён нет');
  // japanese при langLeaders='anglo'
  const w2 = mockWorld('japan_korea', { langLeaders: 'anglo' });
  const jp = regs.japan_korea.regions.find((r) => r.culture === 'japanese');
  const ja = anchorsOf(jp);
  let jpOk = 0;
  for (let i = 0; i < 100; i++) {
    const r = pickLeaderIdentity(w2, { x: ja.x, y: ja.y });
    if (r && r.regional && inPool(r.name, NAME_POOLS.japanese)) jpOk++;
  }
  eq(jpOk, 100, 'приоритет региона: 100/100 имён japanese при langLeaders=anglo');
}

// ============================================================ 4. fallback: карта без реестра → глобальный язык
{
  const world = mockWorld('no_such_map_xyz', { langLeaders: 'slavic' });
  eq(regionalLeaderPool(world, { x: 10, y: 10 }), null, 'fallback: regionalLeaderPool → null для карты без реестра');
  eq(pickRegionalLeaderName(world, { x: 10, y: 10 }), null, 'fallback: pickRegionalLeaderName → null');
  eq(pickRegionalDynasty(world, { x: 10, y: 10 }), null, 'fallback: pickRegionalDynasty → null');
  eq(pickLeaderIdentity(world, { x: 10, y: 10 }, { regionalOnly: true }), null, 'fallback: regionalOnly → null');
  const slavNames = new Set(LEADER_NAMES_BY_LANG.slavic);
  const slavDyn = new Set(DYNASTY_NAMES_BY_LANG.slavic);
  let bad = 0, globalFlag = 0;
  for (let i = 0; i < 200; i++) {
    const r = pickLeaderIdentity(world, { x: 10, y: 10 });
    if (!r || r.regional !== false) { bad++; continue; }
    if (r.fallbackLang === 'slavic') globalFlag++;
    if (!slavNames.has(r.name)) bad++;
    if (!slavDyn.has(r.dynasty)) bad++;
  }
  ok(bad === 0, `fallback: langLeaders=slavic → имена и династии из славянского пула (${bad} нарушений)`);
  eq(globalFlag, 200, 'fallback: помечен fallbackLang=slavic');

  const wNo = mockWorld('no_such_map_xyz', { langLeaders: null });
  const allDyn = new Set(Object.values(DYNASTY_NAMES_BY_LANG).flat());
  const allNames = new Set(LEADER_NAMES);
  let bad2 = 0;
  for (let i = 0; i < 100; i++) {
    const r = pickLeaderIdentity(wNo, null);
    if (!r || r.regional !== false || !allNames.has(r.name) || !allDyn.has(r.dynasty)) bad2++;
  }
  ok(bad2 === 0, 'fallback: без langLeaders → общий пул LEADER_NAMES / DYNASTY_NAMES_BY_LANG');
  eq(pickLeaderIdentity(wNo, null).fallbackLang, 'any', 'fallback: fallbackLang=any без langLeaders');
}

// ============================================================ 5. терпимость к отсутствию реестра/региона/координат
{
  const world = mockWorld('europe');
  eq(resolveRegion(world, 'no_such_region'), null, 'resolveRegion: неизвестный регион → null');
  {
    let wi = -1; for (let i = 0; i < regs.europe.mask.length; i++) if (regs.europe.mask[i] === '0') { wi = i; break; }
    const wgx = wi % regs.europe.gridW, wgy = (wi / regs.europe.gridW) | 0;
    eq(regionForPoint(world, (wgx + 0.5) * world.cellW, (wgy + 0.5) * world.cellH), null, 'regionForPoint: клетка воды → null');
  }
  eq(regionForPoint(world, -50, -50), null, 'regionForPoint: точка вне мира → null');
  eq(regionForPoint(world, world.width + 50, world.height + 50), null, 'regionForPoint: точка за правым/нижним краем → null');
  eq(regionForPoint(world, NaN, 10), null, 'regionForPoint: NaN → null');
  eq(regionForCellIndex(world, -5), null, 'regionForCellIndex: вне сетки → null');
  eq(regionForCellIndex(world, 10 ** 9), null, 'regionForCellIndex: за пределами → null');
  eq(regionForNation(world, null), null, 'regionForNation: null → null');
  eq(regionForNation(world, 99999), null, 'regionForNation: неизвестная нация → null');
  eq(regionForNation(world, { id: 5 }), null, 'regionForNation: нация без координат → null');
  const wNoReg = mockWorld('no_such_map_xyz');
  eq(regionForPoint(wNoReg, 10, 10), null, 'regionForPoint: карта без реестра → null');
  eq(resolveRegion(null, 'x'), null, 'resolveRegion: без мира → null');
  eq(regionalLeaderPool(null, { x: 1, y: 1 }), null, 'regionalLeaderPool: без мира → null');
  eq(pickHeirIdentity(world, null), null, 'pickHeirIdentity: без нации → null');
  // пустой мир: pickLeaderIdentity не бросает и даёт глобальный пул
  let threw = false, r = null;
  try { r = pickLeaderIdentity(null, null); } catch { threw = true; }
  ok(!threw && r && r.regional === false && LEADER_NAMES.includes(r.name), 'pickLeaderIdentity: без мира не бросает, глобальный пул');
  // неизвестная культура в реестре → NEUTRAL_POOL (не чужие имена)
  const fakeReg = {
    mapId: 'fake_map', gridW: 2, gridH: 1, width: 20, height: 10,
    mask: '11', regions: [
      { id: 'a', ru: 'А', culture: 'no_such_culture', anchors: [{ ru: 'X', kind: 'capital', x: 5, y: 5 }] },
      { id: 'b', ru: 'Б', culture: 'no_such_culture', anchors: [{ ru: 'Y', kind: 'capital', x: 15, y: 5 }] },
    ],
  };
  world.regionRegistry = null;
  const wf = { ...mockWorld('no_such_map_xyz'), gridW: 2, gridH: 1, width: 20, height: 10, cellW: 10, cellH: 10, regionRegistry: fakeReg };
  const rp = regionalLeaderPool(wf, { x: 5, y: 5 });
  ok(!!rp && rp.regionId === 'a' && rp.culture === 'neutral', 'неизвестная культура: пул NEUTRAL_POOL (culture=neutral)');
  let neutralOk = 0;
  for (let i = 0; i < 60; i++) {
    const rr = pickRegionalLeaderName(wf, { x: 5, y: 5 });
    if (rr && inPool(rr.name, NEUTRAL_POOL) && NEUTRAL_POOL.dynasties.includes(rr.dynasty)) neutralOk++;
  }
  eq(neutralOk, 60, 'неизвестная культура: имена и династии из NEUTRAL_POOL');
  // opts.registry имеет приоритет над кэшем
  const rr0 = pickRegionalLeaderName(world, { x: 5, y: 5 }, { registry: fakeReg });
  ok(!!rr0 && rr0.regionId === 'a' && rr0.culture === 'neutral', 'opts.registry: используется переданный реестр');
}

// ============================================================ 6. опции: dynasty, switchedFrom, avoid, gender, year/activeState
{
  const world = mockWorld('japan_korea');
  const jp = regs.japan_korea.regions.find((r) => r.culture === 'japanese');
  const a = anchorsOf(jp);
  const pt = { x: a.x, y: a.y };
  const pool = NAME_POOLS.japanese;

  const keep = pickRegionalLeaderName(world, pt, { dynasty: 'Токугава' });
  eq(keep.dynasty, 'Токугава', 'opts.dynasty: переданная династия возвращается без подмены');
  ok(inPool(keep.name, pool), 'opts.dynasty: имя всё равно из пула региона');

  let swBad = 0;
  for (let i = 0; i < 100; i++) {
    const r = pickRegionalLeaderName(world, pt, { switchedFrom: pool.dynasties[0] });
    if (r.dynasty === pool.dynasties[0] || !pool.dynasties.includes(r.dynasty)) swBad++;
  }
  eq(swBad, 0, 'opts.switchedFrom: прежняя династия не выбирается повторно (100 испытаний)');

  // avoid: имя текущего лидера не повторяется
  const first = pickRegionalLeaderName(world, pt);
  let repeat = 0;
  for (let i = 0; i < 60; i++) {
    const r = pickRegionalLeaderName(world, pt, { avoid: [first.name] });
    if (r.name === first.name) repeat++;
  }
  eq(repeat, 0, 'opts.avoid: занятое имя не выбирается (60 испытаний)');

  // avoid из world.nations (для target-нации)
  world.nations[1] = { id: 1, name: 'Ямато', capital: { x: a.x, y: a.y }, leader: { name: `${pool.male[0]} II` }, dynasty: { name: pool.dynasties[0] } };
  let collision = 0, dynCollision = 0;
  for (let i = 0; i < 80; i++) {
    const r = pickLeaderIdentity(world, 1);
    if (leaderBaseName(r.name) === pool.male[0]) collision++;
    if (r.dynasty === pool.dynasties[0]) dynCollision++;
    if (!r.regional || !inPool(r.name, pool)) collision++;
  }
  eq(collision, 0, 'world.nations: имя действующего лидера не повторяется (target = nationId)');
  eq(dynCollision, 0, 'world.nations: династия действующей нации не повторяется');

  // gender
  const f = pickRegionalLeaderName(world, pt, { gender: 'f' });
  ok(f.gender === 'f' && pool.female.includes(f.name), 'opts.gender=f: женское имя из пула культуры');
  const m = pickRegionalLeaderName(world, pt, { gender: 'm' });
  ok(m.gender === 'm' && pool.male.includes(m.name), 'opts.gender=m: мужское имя из пула культуры');

  // activeState по году (если у региона есть states с годами)
  const st = (jp.states || []).find((s) => Number.isFinite(s.from) && Number.isFinite(s.to));
  if (st) {
    const r = pickRegionalLeaderName(world, pt, { year: (st.from + st.to) / 2 });
    ok(r.activeState && r.activeState.ru === st.ru, 'opts.year: activeState соответствует периоду государства региона');
  }
  // детерминизм по rng
  const wA = mockWorld('japan_korea', { seed: 777 });
  const wB = mockWorld('japan_korea', { seed: 777 });
  const seqA = [], seqB = [];
  for (let i = 0; i < 10; i++) { seqA.push(pickRegionalLeaderName(wA, pt).name); seqB.push(pickRegionalLeaderName(wB, pt).name); }
  eq(seqA.join('|'), seqB.join('|'), 'детерминизм: одинаковый seed/rng → одинаковая последовательность имён');
  // pickRegionalDynasty
  const d = pickRegionalDynasty(world, pt);
  ok(pool.dynasties.includes(d), 'pickRegionalDynasty: династия из пула культуры');
  eq(pickRegionalDynasty(world, pt, { dynasty: 'Мой Дом' }), 'Мой Дом', 'pickRegionalDynasty: переданная династия без подмены');
  eq(pickRegionalDynasty(world, pt, { dynasty: false }), null, 'pickRegionalDynasty: dynasty=false → null');
}

// ============================================================ 7. наследник (контракт Р1)
{
  const world = mockWorld('japan_korea', { langLeaders: 'anglo' });
  const reg = regs.japan_korea;
  const jp = reg.regions.find((r) => r.culture === 'japanese');
  const a = anchorsOf(jp);
  const pool = NAME_POOLS.japanese;
  const nation = {
    id: 7, name: 'Ямато', capital: { x: a.x, y: a.y },
    leader: { name: 'Ода Нобунага' }, dynasty: { name: 'Токугава', rulers: 3 },
    heir: { name: 'Токугава Иэмицу', dynastyName: 'Токугава', designatedTurn: 12 },
  };
  world.nations[7] = nation;
  let bad = 0, dynOk = 0, metaOk = 0;
  for (let i = 0; i < 60; i++) {
    const h = pickHeirIdentity(world, nation);
    if (!h || !inPool(h.name, pool)) bad++;
    if (h && h.dynastyName === 'Токугава') dynOk++;
    if (h && h.regionId === jp.id && h.culture === 'japanese' && h.regional === true) metaOk++;
    if (h && leaderBaseName(h.name) === 'Токугава Иэмицу') bad++; // имя занятого наследника не повторяется
  }
  eq(bad, 0, 'pickHeirIdentity: имя наследника из пула культуры региона (и не совпадает с текущим наследником)');
  eq(dynOk, 60, 'pickHeirIdentity: dynastyName = nation.heir.dynastyName (без подмены)');
  eq(metaOk, 60, 'pickHeirIdentity: возвращает regionId/culture региона нации');

  // наследник без назначенной династии → dynastyName = nation.dynasty.name
  const n2 = { id: 8, capital: { x: a.x, y: a.y }, leader: { name: 'X' }, dynasty: { name: 'Минамото', rulers: 1 }, heir: null };
  world.nations[8] = n2;
  let d2 = 0;
  for (let i = 0; i < 40; i++) {
    const h = pickHeirIdentity(world, n2);
    if (h && h.dynastyName === 'Минамото' && inPool(h.name, pool)) d2++;
  }
  eq(d2, 40, 'pickHeirIdentity: dynastyName наследуется из nation.dynasty.name');

  // наследник без династии вообще → подбор из пула региона
  const n3 = { id: 9, capital: { x: a.x, y: a.y }, leader: { name: 'X' }, dynasty: null, heir: null };
  world.nations[9] = n3;
  let d3 = 0, n3bad = 0;
  for (let i = 0; i < 40; i++) {
    const h = pickHeirIdentity(world, n3);
    if (h && pool.dynasties.includes(h.dynastyName) && inPool(h.name, pool)) d3++; else n3bad++;
  }
  eq(n3bad, 0, 'pickHeirIdentity: без династии — подбор из пула региона (40 испытаний)');
  eq(d3, 40, 'pickHeirIdentity: подобранная династия ∈ пул культуры региона');

  // явная династия в opts
  const h4 = pickHeirIdentity(world, n3, { dynasty: 'Фудзивара' });
  eq(h4.dynastyName, 'Фудзивара', 'pickHeirIdentity: opts.dynasty без подмены');

  // карта без реестра → null (старый путь)
  const wNo = mockWorld('no_such_map_xyz');
  eq(pickHeirIdentity(wNo, nation), null, 'pickHeirIdentity: карта без реестра → null');
  // nation без координат → null
  eq(pickHeirIdentity(world, { id: 10 }), null, 'pickHeirIdentity: нация без координат → null');
}

// ============================================================ 8. определение региона: точка, клетка, нация (миграция Р3)
{
  const world = mockWorld('europe', { langLeaders: 'anglo' });
  const reg = regs.europe;
  const brit = reg.regions.find((r) => r.id === 'britannia') || reg.regions[0];
  const a = anchorsOf(brit);
  // точка
  const p = regionForPoint(world, a.x, a.y);
  ok(!!p && p.regionId === brit.id && p.culture === brit.culture && p.regionRu === brit.ru, 'regionForPoint: регион/культура/название по мировым координатам');
  // клетка
  const gx = Math.floor(a.x / world.cellW), gy = Math.floor(a.y / world.cellH);
  const c = regionForCellIndex(world, gy * world.gridW + gx);
  ok(!!c && c.regionId === brit.id, 'regionForCellIndex: регион по индексу клетки (gy*gridW+gx)');
  // нация: capital
  const nCap = { id: 1, capital: { x: a.x, y: a.y } };
  world.nations[1] = nCap;
  const rn1 = regionForNation(world, nCap);
  ok(!!rn1 && rn1.regionId === brit.id && rn1.source === 'capital', 'regionForNation: по столице (source=capital)');
  ok(!!resolveRegion(world, 1) && resolveRegion(world, 1).regionId === brit.id, 'resolveRegion: nationId числом');
  ok(!!resolveRegion(world, nCap) && resolveRegion(world, nCap).regionId === brit.id, 'resolveRegion: объект нации');
  ok(resolveRegion(world, { regionId: brit.id }).regionId === brit.id, 'resolveRegion: {regionId}');
  ok(resolveRegion(world, brit.id).regionId === brit.id, 'resolveRegion: строка regionId');
  // нация без столицы: центроид клеток из owner
  const nCells = { id: 2 };
  world.nations[2] = nCells;
  // закрасим несколько клеток вокруг якоря
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = gx + dx, y = gy + dy;
    if (x >= 0 && y >= 0 && x < world.gridW && y < world.gridH) world.owner[y * world.gridW + x] = 2;
  }
  const rn2 = regionForNation(world, nCells);
  ok(!!rn2 && rn2.regionId === brit.id && rn2.source === 'cells', 'regionForNation: по центроиду клеток nation (source=cells)');
  // нация без клеток и столицы, но с lastCenter (исчезнувшие)
  const dead = { name: 'Погибшая', lastCenter: { x: a.x, y: a.y } };
  const rn3 = regionForNation(world, dead);
  ok(!!rn3 && rn3.regionId === brit.id && rn3.source === 'lastCenter', 'regionForNation: по lastCenter (source=lastCenter)');
  // сохранённый regionId, когда координат нет
  const rn4 = regionForNation(world, { id: 55, regionId: brit.id });
  ok(!!rn4 && rn4.regionId === brit.id && rn4.source === 'stored', 'regionForNation: по сохранённому nation.regionId (source=stored)');
  // миграция старого лидера: по столице определяется культура → имя из её пула
  const oldNation = { id: 3, capital: { x: a.x, y: a.y }, leader: { name: 'Старое Имя' }, dynasty: null };
  world.nations[3] = oldNation;
  const mig = regionForNation(world, oldNation);
  ok(!!mig && mig.culture === brit.culture, 'миграция: регион и культура старой нации определяются по столице');
  const newName = pickLeaderIdentity(world, oldNation);
  ok(newName.regional && inPool(newName.name, NAME_POOLS[brit.culture]), 'миграция: новое имя старой нации ∈ пул культуры её региона');

  // последний якорь каждого региона europe разрешается в свой регион
  let wrong = 0, total = 0;
  for (const r of reg.regions) {
    for (const an of (r.anchors || [])) {
      if (!Number.isFinite(an.x) || !Number.isFinite(an.y)) continue;
      total++;
      const h = regionForPoint(world, an.x, an.y);
      if (!h || h.regionId !== r.id) wrong++;
    }
  }
  eq(wrong, 0, `regionForPoint: все якоря europe (${total}) попадают в свой регион`);
}

// ============================================================ 9. ensureRegionalNames / primeRegionRegistry (async загрузка)
{
  clearLeaderNamesCache('europe');
  ok(getRegionRegistrySync('europe') === null, 'clearLeaderNamesCache: кэш mapId очищен');
  const fakeFetch = async (url) => {
    const m = String(url).match(/regions\/([a-z0-9_]+)\.json$/);
    if (!m || !fs.existsSync(path.join(REG_DIR, m[1] + '.json'))) return { ok: false, status: 404, json: async () => ({}) };
    if (m[1] === 'cultures') return { ok: true, status: 200, json: async () => readJSON(path.join(REG_DIR, 'cultures.json')) };
    const data = readJSON(path.join(REG_DIR, m[1] + '.json'));
    return { ok: true, status: 200, json: async () => data };
  };
  const world = mockWorld('europe', { langLeaders: 'anglo' });
  world.gridW = regs.europe.gridW; world.gridH = regs.europe.gridH; world.width = regs.europe.width; world.height = regs.europe.height;
  world.cellW = world.width / world.gridW; world.cellH = world.height / world.gridH;
  world.owner = new Uint16Array(world.gridW * world.gridH);
  eq(regionalLeaderPool(world, { x: 10, y: 10 }), null, 'до ensureRegionalNames: регион не найден → null (глобальный путь)');
  let before = pickLeaderIdentity(world, { x: 10, y: 10 });
  eq(before.regional, false, 'до загрузки реестра: pickLeaderIdentity → глобальный fallback');
  const reg = await ensureRegionalNames(world, { fetch: fakeFetch });
  ok(!!reg && reg.mapId === 'europe', 'ensureRegionalNames: реестр загружен через fetch и закэширован');
  const brit = regs.europe.regions.find((r) => r.id === 'britannia') || regs.europe.regions[0];
  const a = anchorsOf(brit);
  const after = pickLeaderIdentity(world, { x: a.x, y: a.y });
  ok(after.regional && after.culture === brit.culture && inPool(after.name, NAME_POOLS[brit.culture]), 'после ensureRegionalNames: имя из пула культуры региона');
  const reg2 = await ensureRegionalNames(world, { fetch: fakeFetch });
  ok(reg2 === reg, 'ensureRegionalNames: повторно отдаёт тот же реестр');
  // карта без реестра
  const wNo = mockWorld('no_such_map_xyz');
  const none = await ensureRegionalNames(wNo, { fetch: fakeFetch });
  eq(none, null, 'ensureRegionalNames: карта без реестра → null (не бросает)');
  eq(await ensureRegionalNames(null), null, 'ensureRegionalNames: без мира → null');
  // primeRegionRegistry без force не перезагружает
  clearLeaderNamesCache('japan_korea');
  const p1 = await primeRegionRegistry('japan_korea', { fetch: fakeFetch });
  ok(!!p1 && p1.mapId === 'japan_korea' && getRegionRegistrySync('japan_korea') === p1, 'primeRegionRegistry: реестр в sync-кэше');
  const p2 = await primeRegionRegistry('japan_korea', { fetch: async () => { throw new Error('не должен вызываться'); } });
  ok(p2 === p1, 'primeRegionRegistry: повторный вызов берёт из кэша без fetch');
  // восстановим кэш карт для остальных проверок
  for (const id of MAPS) setRegionRegistry(id, regs[id]);
}

// ============================================================ 10. leaderBaseName
{
  eq(leaderBaseName('Токугава Иэясу II'), 'Токугава Иэясу', 'leaderBaseName: убирает римскую цифру');
  eq(leaderBaseName('Ода Нобунага'), 'Ода Нобунага', 'leaderBaseName: имя без цифры не меняется');
  eq(leaderBaseName('Генрих VIII'), 'Генрих', 'leaderBaseName: VIII убирается');
  eq(leaderBaseName(''), '', 'leaderBaseName: пустая строка');
  eq(leaderBaseName(null), '', 'leaderBaseName: null → пустая строка');
}

// ============================================================ summary
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  console.error('Failures:\n' + failures.slice(0, 40).map((f) => ' - ' + f).join('\n'));
  process.exit(1);
}
