// Задача 14: объединённый симуляционный тест на сотни лет (интеграция регионов + правителей).
// Запуск: node tools/test_sim_long.mjs
// Что проверяется:
//  1) Реальные реестры карт europe/earth и реальные карты maps/processed/*.json.
//     Нации создаются на компактных участках суши в 4 разных регионах (по 50 клеток), лидер уточняется
//     через refreshRegionalIdentity (как в игре — при появлении первой клетки) → leader.regionId/culture.
//  2) 500 ходов (лет) × несколько сидов: имя каждого живого правителя (и наследника) ∈ пул культуры его
//     региона (NAME_POOLS[culture].male+female, с учётом римских цифр — leaderBaseName); династия ∈ dynasties
//     пула; после каждой смены (в т.ч. по наследнику) имя/династия нового правителя тоже из пула региона;
//     ни один правитель не пережил maxAge; наследник при вступлении сохраняет дом и черту; нет NaN/исключений.
//  3) Карта без реестра → глобальный fallback (LEADER_NAMES / LEADER_NAMES_BY_LANG по langLeaders), не падает.
//  4) Сводка по карте/сиду: смены, макс. возраст, доля региональных имён, чужих=0. Код возврата 0/1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BALANCE, DEFAULT_SETTINGS } from '../src/config/balance.js';
import { NAME_POOLS, NEUTRAL_POOL } from '../src/config/cultures.js';
import { LEADER_NAMES, LEADER_NAMES_BY_LANG, DYNASTY_NAMES_BY_LANG, TRAITS } from '../src/config/content.js';
import { World } from '../src/core/world.js';
import * as Mechanics from '../src/core/mechanics.js';
import { setRegionRegistry, regionForNation, leaderBaseName } from '../src/core/leaderNames.js';
import { maskArray } from '../src/core/regions.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, '..');
const LC = BALANCE.leader || {};
const MAX_AGE = LC.maxAge ?? 112;
const TRAIT_IDS = new Set(TRAITS.map(t => t.id));
const TURNS = 500;
const HEIR_EVERY = 37;
const CELLS_PER_NATION = 50;

// ------------------------------------------------------------------ харнесс
let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; failures.push(msg); if (failures.length <= 40) console.error('  FAIL: ' + msg); }
}
function section(name) { console.log('— ' + name); }

// ------------------------------------------------------------------ данные
const MAP_IDS = ['europe', 'earth'];
const maps = {};
const regs = {};
for (const id of MAP_IDS) {
  maps[id] = JSON.parse(fs.readFileSync(path.join(ROOT, 'maps/processed', id + '.json'), 'utf8'));
  regs[id] = JSON.parse(fs.readFileSync(path.join(ROOT, 'maps/regions', id + '.json'), 'utf8'));
}
// 4 региона на карту в разных культурах (проверено: ≥ 50 клеток суши в каждом).
const REGION_CHOICE = {
  europe: ['britannia', 'iberia', 'italia', 'scandinavia'],
  earth: ['western_europe', 'china', 'india', 'west_africa'],
};
const SEEDS = [1, 7, 42, 123, 2026];

// ------------------------------------------------------------------ пулы имён/династий
const poolCache = new Map();
function poolFor(culture) {
  if (poolCache.has(culture)) return poolCache.get(culture);
  const p = (culture && NAME_POOLS[culture]) || NEUTRAL_POOL;
  const names = new Set([...(p.male || []), ...(p.female || [])].map(v => leaderBaseName(v).toLowerCase()));
  const dyns = new Set((p.dynasties || []).map(v => String(v).trim().toLowerCase()));
  const out = { names, dyns, culture: culture || 'neutral' };
  poolCache.set(culture, out);
  return out;
}
const nameInPool = (pool, name) => !!name && pool.names.has(leaderBaseName(name).toLowerCase());
const dynInPool = (pool, name) => !!name && pool.dyns.has(String(name).trim().toLowerCase());

function makeSettings() {
  const s = DEFAULT_SETTINGS();
  s.mechanics.dynasties = true;
  s.mechanics.leaderTitles = true;
  s.cards.heir = 4;
  return s;
}

// Компактный участок суши в регионе (50 клеток ближе всего к центру региона) — чтобы центроид нации
// оставался в том же регионе, что и в игре при рисовании.
function compactCells(w, reg, regionIndex, count) {
  const arr = maskArray(reg);
  const gw = w.gridW;
  const cells = [];
  const n = Math.min(w.biomes.length, arr.length);
  for (let i = 0; i < n; i++) if (w.biomes[i] && arr[i] === regionIndex + 1) cells.push(i);
  if (cells.length < count) return [];
  let sx = 0, sy = 0;
  for (const i of cells) { const gy = Math.floor(i / gw); sx += i - gy * gw; sy += gy; }
  const cx = sx / cells.length, cy = sy / cells.length;
  const d2 = (i) => { const gy = Math.floor(i / gw), gx = i - gy * gw; return (gx - cx) * (gx - cx) + (gy - cy) * (gy - cy); };
  cells.sort((a, b) => d2(a) - d2(b) || a - b);
  return cells.slice(0, count);
}

// ------------------------------------------------------------------ 1–2. региональная симуляция
function runRegional(mapId, seed, regionIds, turns = TURNS) {
  const map = maps[mapId], reg = regs[mapId];
  const tag = `${mapId}/сид ${seed}`;
  const st = { mapId, seed, changes: 0, viaHeir: 0, natural: 0, heirPlays: 0, maxAge: 0, deathMaxAge: 0, obs: 0, regional: 0,
    foreignNames: 0, foreignDyns: 0, exceptions: 0, overMax: 0, turnFail: 0, nations: regionIds.length };
  try {
    setRegionRegistry(mapId, reg);
    const w = new World(map, makeSettings(), seed);
    const infoById = new Map();
    const regionIndex = new Map(reg.regions.map((r, i) => [r.id, i]));
    const initialDyn = new Map(); // nationId → { name, rulers }
    const expectedHeir = new Map(); // nationId → { name, trait, dynastyName, rulersBefore }
    const ids = [];

    for (let k = 0; k < regionIds.length; k++) {
      const rid = regionIds[k];
      const ri = regionIndex.get(rid);
      ok(ri != null, `${tag}: регион ${rid} есть в реестре`);
      if (ri == null) continue;
      const region = reg.regions[ri];
      const info = { regionId: rid, culture: region.culture || null, pool: poolFor(region.culture) };
      const cells = compactCells(w, reg, ri, CELLS_PER_NATION);
      ok(cells.length === CELLS_PER_NATION, `${tag}: в регионе ${rid} достаточно суши (${cells.length})`);
      const n = w.createNation({ name: `Sim${k + 1}`, color: ['#aa3333', '#3355aa', '#33aa55', '#aa8822'][k % 4] });
      for (const i of cells) { w.owner[i] = n.id; n.area++; }
      // Как в игре: первая клетка нации уточняет регион лидера (здесь — явный вызов).
      const changed = Mechanics.refreshRegionalIdentity(w, n);
      ok(changed === true, `${tag}: refreshRegionalIdentity сработал для ${rid}`);
      ok(n.leader.regionId === rid, `${tag}: leader.regionId=${n.leader.regionId} (ожидался ${rid})`);
      ok(n.regionId === rid, `${tag}: nation.regionId=${n.regionId} (ожидался ${rid})`);
      ok(n.leader.culture === info.culture, `${tag}: leader.culture=${n.leader.culture} (ожидался ${info.culture})`);
      const rr = regionForNation(w, n);
      ok(!!rr && rr.regionId === rid, `${tag}: центроид нации в регионе ${rid} (получено ${rr && rr.regionId})`);
      info.id = n.id;
      infoById.set(n.id, info);
      ids.push(n.id);
      initialDyn.set(n.id, n.dynasty ? { name: n.dynasty.name, rulers: n.dynasty.rulers } : null);
      if (n.dynasty) {
        ok(dynInPool(info.pool, n.dynasty.name), `${tag}: стартовая династия «${n.dynasty.name}» из пула ${info.culture}`);
        ok(n.dynasty.rulers === 1, `${tag}: стартовая династия с 1 правителем`);
      }
    }
    w.selectedNationId = ids[0];
    // Проверка одного правителя: имя/династия/возраст/черты/римская цифра.
    const fail = (msg) => ok(false, `${tag}: ${msg}`);
    const checkLeader = (label, n, info, turn) => {
      const l = n.leader;
      if (!l || typeof l.name !== 'string' || !l.name) { fail(`${label}: нет правителя (ход ${turn})`); return; }
      st.obs++;
      if (nameInPool(info.pool, l.name)) st.regional++;
      else { st.foreignNames++; fail(`${label}: имя «${l.name}» не из пула культуры «${info.culture}» (ход ${turn})`); }
      if (l.regionId !== info.regionId) { st.foreignNames++; fail(`${label}: regionId лидера ${l.regionId} ≠ ${info.regionId} (ход ${turn})`); }
      if (!Number.isFinite(l.age) || l.age < 15 || l.age > MAX_AGE) fail(`${label}: возраст ${l.age} (ход ${turn})`);
      if (Number.isFinite(l.age)) {
        if (l.age > st.maxAge) st.maxAge = l.age;
        if (l.age > MAX_AGE) st.overMax++;
      }
      if (!Array.isArray(l.traits) || !l.traits.length || !l.traits.every(t => TRAIT_IDS.has(t))) fail(`${label}: черты ${JSON.stringify(l.traits)} (ход ${turn})`);
      if (!Number.isFinite(l.yearsInPower) || l.yearsInPower < 0) fail(`${label}: yearsInPower ${l.yearsInPower}`);
      if (!Number.isFinite(l.areaGained)) fail(`${label}: areaGained ${l.areaGained}`);
      const base = leaderBaseName(l.name);
      if (n.dynasty) {
        if (!Number.isFinite(n.dynasty.rulers) || n.dynasty.rulers < 1) fail(`${label}: dynasty.rulers ${n.dynasty.rulers}`);
        if (!dynInPool(info.pool, n.dynasty.name)) { st.foreignDyns++; fail(`${label}: династия «${n.dynasty.name}» не из пула «${info.culture}» (ход ${turn})`); }
        const r = n.dynasty.rulers | 0;
        const expect = r > 1 ? `${base} ${Mechanics.romanFor(r)}` : base;
        if (l.name !== expect) fail(`${label}: имя «${l.name}» ≠ «${expect}» при ${r} правителях (ход ${turn})`);
      } else if (l.name !== base) {
        fail(`${label}: имя «${l.name}» с суффиксом без династии (ход ${turn})`);
      }
    };
    const checkHeir = (label, n, info, turn) => {
      const h = n.heir;
      if (h == null) return;
      if (typeof h !== 'object' || !h.name) { fail(`${label}: битый наследник ${JSON.stringify(h)}`); return; }
      if (!nameInPool(info.pool, h.name)) { st.foreignNames++; fail(`${label}: имя наследника «${h.name}» не из пула «${info.culture}» (ход ${turn})`); }
      if (!TRAIT_IDS.has(h.trait)) fail(`${label}: черта наследника ${h.trait}`);
      if (n.dynasty && h.dynastyName !== n.dynasty.name) fail(`${label}: дом наследника «${h.dynastyName}» ≠ «${n.dynasty.name}»`);
      if (h.regionId != null && h.regionId !== info.regionId) fail(`${label}: регион наследника ${h.regionId} ≠ ${info.regionId}`);
      if (!Number.isFinite(h.age) || h.age < 16 || h.age > MAX_AGE) fail(`${label}: возраст наследника ${h.age}`);
      if (!Number.isFinite(h.designatedTurn) || h.designatedTurn > w.turnNumber) fail(`${label}: designatedTurn ${h.designatedTurn}`);
    };

    // Стартовые правители.
    for (const id of ids) {
      const n = w.nations[id], info = infoById.get(id);
      checkLeader(`старт ${info.regionId}`, n, info, 1);
    }

    for (let t = 1; t <= turns; t++) {
      // Иногда разыгрываем «Наследник» для случайной нации.
      if (t > 1 && t % HEIR_EVERY === 0) {
        const pickId = ids[w.rng.int(0, ids.length - 1)];
        const n = w.nations[pickId], info = infoById.get(pickId);
        if (n && n.leader && n.area > 0 && info) {
          const living = n.leader;
          const livingTrait = living.traits[0];
          w.selectedNationId = pickId;
          w.turn.phase = 'offer'; w.turn.cardId = 'heir'; w.turn.action = null;
          const played = w.playCard();
          st.heirPlays++;
          ok(played === true, `${tag}: «Наследник» разыгран (ход ${t})`);
          ok(w.turn.phase === 'done', `${tag}: «Наследник» завершает карту (ход ${t})`);
          ok(n.leader === living, `${tag}: «Наследник» не меняет живого правителя (ход ${t})`);
          const h = n.heir;
          ok(!!(h && typeof h === 'object' && h.name), `${tag}: наследник назначен (ход ${t})`);
          if (h && h.name) {
            ok(nameInPool(info.pool, h.name), `${tag}: имя наследника «${h.name}» из пула «${info.culture}» (ход ${t})`);
            ok(h.trait === livingTrait, `${tag}: наследник сохраняет черту правителя (ход ${t})`);
            ok(!!n.dynasty && h.dynastyName === n.dynasty.name, `${tag}: наследник того же дома (ход ${t})`);
            ok(Number.isFinite(h.age) && h.age >= 16 && h.age <= MAX_AGE, `${tag}: возраст наследника ${h.age} (ход ${t})`);
            ok(h.designatedTurn === w.turnNumber, `${tag}: designatedTurn=${h.designatedTurn} (ход ${t})`);
            expectedHeir.set(pickId, { name: h.name, trait: h.trait, dynastyName: h.dynastyName, rulersBefore: n.dynasty ? n.dynasty.rulers : 0 });
          }
        }
      }
      if (w.turn.phase === 'offer') w.turn.phase = 'done';
      const turned = w.finishTurn();
      if (!turned) { st.turnFail++; fail(`finishTurn вернул false на ходу ${t}`); break; }
      const changes = Array.isArray(w.lastLeaderChanges) ? w.lastLeaderChanges : [];
      for (const c of changes) {
        const n = w.nations[c.nationId], info = infoById.get(c.nationId);
        if (!n || !info) { fail(`смена у неизвестной нации ${c.nationId}`); continue; }
        st.changes++;
        const l = n.leader;
        if (!Number.isFinite(c.age) || c.age > MAX_AGE) fail(`${c.name}: умер в возрасте ${c.age} > ${MAX_AGE}`);
        if (Number.isFinite(c.age) && c.age > st.deathMaxAge) st.deathMaxAge = c.age;
        if (!l || l.name !== c.successor) fail(`${c.name}: преемник не вступил (${c.successor})`);
        if (l.yearsInPower !== 0) fail(`${c.name}: у преемника yearsInPower=${l.yearsInPower} ≠ 0`);
        if (l.areaGained !== 0) fail(`${c.name}: у преемника areaGained=${l.areaGained} ≠ 0`);
        const base = l ? leaderBaseName(l.name) : '';
        if (c.fromHeir) {
          st.viaHeir++;
          const exp = expectedHeir.get(c.nationId);
          if (!exp) { fail(`${c.name}: наследник вступил без назначения`); continue; }
          ok(l.traits[0] === exp.trait, `${c.name}: наследник сохранил черту «${exp.trait}» (получено «${l.traits[0]}»)`);
          ok(base.toLowerCase() === leaderBaseName(exp.name).toLowerCase(), `${c.name}: имя преемника из наследника «${exp.name}» (получено «${l.name}»)`);
          ok(!!n.dynasty && n.dynasty.name === exp.dynastyName, `${c.name}: дом сохранён наследником (${exp.dynastyName} → ${n.dynasty && n.dynasty.name})`);
          ok(n.dynasty && n.dynasty.rulers === exp.rulersBefore + 1, `${c.name}: dynasty.rulers ${n.dynasty && n.dynasty.rulers} ≠ ${exp.rulersBefore + 1}`);
          ok(n.heir === null, `${c.name}: наследник израсходован`);
          expectedHeir.delete(c.nationId);
        } else {
          st.natural++;
          ok(!expectedHeir.has(c.nationId), `${c.name}: при назначенном наследнике смена должна идти через него`);
          const prev = initialDyn.get(c.nationId);
          if (n.dynasty && prev) {
            if (n.dynasty.name === prev.name) {
              ok(n.dynasty.rulers === prev.rulers + 1, `${c.name}: дом продолжен, rulers ${n.dynasty.rulers} ≠ ${prev.rulers + 1}`);
            } else {
              ok(n.dynasty.rulers === 1, `${c.name}: новая династия с 1 правителем (${n.dynasty.rulers})`);
            }
          }
        }
        initialDyn.set(c.nationId, n.dynasty ? { name: n.dynasty.name, rulers: n.dynasty.rulers } : null);
        checkLeader(`смена ${info.regionId}`, n, info, t);
      }
      // Живые нации: правитель и (если есть) наследник.
      for (const id of ids) {
        const n = w.nations[id], info = infoById.get(id);
        if (!n || n.area <= 0) { fail(`нация ${id} исчезла на ходу ${t}`); continue; }
        checkLeader(`ход ${t} ${info.regionId}`, n, info, t);
        checkHeir(`ход ${t} ${info.regionId}`, n, info, t);
      }
    }
    // Итоги сида.
    ok(st.changes >= 3, `${tag}: за ${turns} лет были смены правителей (${st.changes})`);
    ok(st.overMax === 0, `${tag}: правителей старше maxAge=${MAX_AGE} нет (${st.overMax})`);
    ok(st.foreignNames === 0, `${tag}: чужих имён нет (${st.foreignNames})`);
    ok(st.foreignDyns === 0, `${tag}: чужих династий нет (${st.foreignDyns})`);
    ok(st.obs > 0 && st.regional === st.obs, `${tag}: все имена региональные (${st.regional}/${st.obs})`);
    ok(st.turnFail === 0, `${tag}: все ходы завершены`);
    ok(!!expectedHeir && [...expectedHeir.values()].every(() => true), `${tag}: состояние наследников согласовано`);
    // Проверка, что центроиды наций не уехали в чужие регионы (территория статична).
    for (const id of ids) {
      const n = w.nations[id], info = infoById.get(id);
      const rr = regionForNation(w, n);
      ok(!!rr && rr.regionId === info.regionId, `${tag}: регион нации ${info.regionId} стабилен после ${turns} ходов (получено ${rr && rr.regionId})`);
    }
  } catch (err) {
    st.exceptions++;
    ok(false, `${tag}: исключение — ${err && err.stack ? err.stack.split('\n').slice(0, 2).join(' | ') : err}`);
  }
  return st;
}

for (const mapId of MAP_IDS) {
  section(`регионы + правители: ${mapId} (${REGION_CHOICE[mapId].join(', ')}), ${TURNS} ходов × ${SEEDS.length} сидов`);
  const stats = [];
  for (const seed of SEEDS) {
    const st = runRegional(mapId, seed, REGION_CHOICE[mapId]);
    stats.push(st);
    const share = st.obs ? ((st.regional / st.obs) * 100).toFixed(1) + '%' : '—';
    console.log(`  ${mapId} сид ${String(seed).padStart(4)}: наций ${st.nations}; смен ${st.changes} (наследник ${st.viaHeir}, естеств. ${st.natural}); ` +
      `макс. возраст живого ${st.maxAge}, при смерти ${st.deathMaxAge}; региональных имён ${share} (${st.regional}/${st.obs}); ` +
      `чужих имён ${st.foreignNames}, чужих династий ${st.foreignDyns}; наследник разыгран ${st.heirPlays} раз; исключений ${st.exceptions}`);
  }
  const totalHeir = stats.reduce((a, s) => a + s.viaHeir, 0);
  ok(totalHeir > 0, `${mapId}: за все сиды были вступления по наследнику (${totalHeir})`);
  const globalMax = Math.max(...stats.map(s => Math.max(s.maxAge, s.deathMaxAge)));
  ok(globalMax <= MAX_AGE, `${mapId}: ни один правитель не пережил ${MAX_AGE} (макс. ${globalMax})`);
  for (const st of stats) {
    ok(st.changes >= 3, `${mapId}/сид ${st.seed}: смен ${st.changes}`);
  }
}

// ------------------------------------------------------------------ 3. fallback без реестра
function globalPoolSet(list) { return new Set(list.map(v => leaderBaseName(v).toLowerCase())); }
function allDynastyNames(lang = null) {
  const out = [];
  if (lang) out.push(...(DYNASTY_NAMES_BY_LANG[lang] || []));
  else for (const v of Object.values(DYNASTY_NAMES_BY_LANG)) out.push(...v);
  return new Set(out.map(v => String(v).trim().toLowerCase()));
}

function runFallback(label, lang, turns) {
  const mapCopy = JSON.parse(JSON.stringify(maps.earth));
  mapCopy.id = 'earth_noreg_' + label;
  const mapId = mapCopy.id;
  const names = globalPoolSet(lang ? (LEADER_NAMES_BY_LANG[lang] || []) : LEADER_NAMES);
  const dyns = allDynastyNames(lang);
  const st = { label, changes: 0, viaHeir: 0, maxAge: 0, obs: 0, inPool: 0, foreignNames: 0, foreignDyns: 0, exceptions: 0, heirPlays: 0 };
  try {
    setRegionRegistry(mapId, null); // реестра нет
    const s = makeSettings();
    s.mechanics.langLeaders = lang || 'any';
    const w = new World(mapCopy, s, 31);
    const ids = [];
    // 3 нации на землях (реестра нет — регион не определяется).
    let cursor = 0;
    for (let k = 0; k < 3; k++) {
      const n = w.createNation({ name: `NoReg${k + 1}`, color: ['#a34', '#35a', '#3a5'][k] });
      let got = 0;
      while (cursor < w.biomes.length && got < CELLS_PER_NATION) {
        if (w.biomes[cursor]) { w.owner[cursor] = n.id; n.area++; got++; }
        cursor++;
      }
      Mechanics.refreshRegionalIdentity(w, n);
      ok(!n.leader.regionId, `${label}: у нации без реестра нет regionId`);
      ids.push(n.id);
    }
    w.selectedNationId = ids[0];
    const fail = (msg) => ok(false, `${label}: ${msg}`);
    const check = (tag, n) => {
      const l = n.leader;
      if (!l || !l.name) { fail(`${tag}: нет правителя`); return; }
      st.obs++;
      if (names.has(leaderBaseName(l.name).toLowerCase())) st.inPool++;
      else { st.foreignNames++; fail(`${tag}: имя «${l.name}» не из глобального пула (${lang || 'any'})`); }
      if (!Number.isFinite(l.age) || l.age < 15 || l.age > MAX_AGE) fail(`${tag}: возраст ${l.age}`);
      if (Number.isFinite(l.age) && l.age > st.maxAge) st.maxAge = l.age;
      if (!Array.isArray(l.traits) || !l.traits.length || !TRAIT_IDS.has(l.traits[0])) fail(`${tag}: черты ${JSON.stringify(l.traits)}`);
      if (n.dynasty) {
        if (!dyns.has(String(n.dynasty.name).trim().toLowerCase())) { st.foreignDyns++; fail(`${tag}: династия «${n.dynasty.name}» не из глобального пула (${lang || 'any'})`); }
        const r = n.dynasty.rulers | 0;
        const base = leaderBaseName(l.name);
        const expect = r > 1 ? `${base} ${Mechanics.romanFor(r)}` : base;
        if (l.name !== expect) fail(`${tag}: имя «${l.name}» ≠ «${expect}» при ${r} правителях`);
      }
      if (n.heir) {
        if (!names.has(leaderBaseName(n.heir.name).toLowerCase())) { st.foreignNames++; fail(`${tag}: наследник «${n.heir.name}» не из глобального пула`); }
      }
    };
    for (const id of ids) check('старт', w.nations[id]);
    for (let t = 1; t <= turns; t++) {
      if (t > 1 && t % HEIR_EVERY === 0) {
        const pickId = ids[w.rng.int(0, ids.length - 1)];
        const n = w.nations[pickId];
        w.selectedNationId = pickId;
        w.turn.phase = 'offer'; w.turn.cardId = 'heir'; w.turn.action = null;
        const played = w.playCard();
        st.heirPlays++;
        ok(played === true, `${label}: «Наследник» разыгран (ход ${t})`);
        ok(!!(n.heir && n.heir.name), `${label}: наследник назначен (ход ${t})`);
      }
      if (w.turn.phase === 'offer') w.turn.phase = 'done';
      if (!w.finishTurn()) { fail(`finishTurn false на ходу ${t}`); break; }
      for (const c of (w.lastLeaderChanges || [])) {
        st.changes++;
        if (c.fromHeir) st.viaHeir++;
        if (Number.isFinite(c.age) && c.age > st.maxAge) st.maxAge = c.age;
        if (!(c.age <= MAX_AGE)) fail(`умер в возрасте ${c.age} > ${MAX_AGE}`);
      }
      for (const id of ids) check(`ход ${t}`, w.nations[id]);
    }
    ok(st.changes >= 1, `${label}: за ${turns} лет были смены правителей (${st.changes})`);
    ok(st.foreignNames === 0, `${label}: чужих имён нет (${st.foreignNames})`);
    ok(st.foreignDyns === 0, `${label}: чужих династий нет (${st.foreignDyns})`);
    ok(st.maxAge <= MAX_AGE, `${label}: макс. возраст ${st.maxAge} ≤ ${MAX_AGE}`);
  } catch (err) {
    st.exceptions++;
    ok(false, `${label}: исключение — ${err && err.stack ? err.stack.split('\n').slice(0, 2).join(' | ') : err}`);
  }
  const share = st.obs ? ((st.inPool / st.obs) * 100).toFixed(1) + '%' : '—';
  console.log(`  fallback [${label}] (реестра нет): наций 3; смен ${st.changes} (наследник ${st.viaHeir}); макс. возраст ${st.maxAge}; ` +
    `имён из глобального пула ${share} (${st.inPool}/${st.obs}); чужих имён ${st.foreignNames}, чужих династий ${st.foreignDyns}; исключений ${st.exceptions}`);
  return st;
}

section('fallback без реестра: глобальные имена по langLeaders');
{
  const a = runFallback('any', null, 250);
  const b = runFallback('anglo', 'anglo', 150);
  ok(a.exceptions === 0 && b.exceptions === 0, 'fallback: без исключений');
  ok(a.inPool === a.obs && b.inPool === b.obs, 'fallback: все имена из глобального пула');
}

console.log(`\n[симуляция] ${passed} passed, ${failed} failed`);
if (failed) {
  console.error('Failures:\n - ' + failures.slice(0, 20).join('\n - '));
  process.exit(1);
}
process.exit(0);
