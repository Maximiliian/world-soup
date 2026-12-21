// Задача 13: механика правителей — возраст, ежегодная проверка смерти, немедленный преемник,
// «Наследник» как назначение наследника, удаление «Нового лидера» из колоды.
// Детерминированный ГПСЧ (сид мира) + симуляция на сотни лет.
// Запуск: node tools/test_leaders.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BALANCE, DEFAULT_SETTINGS } from '../src/config/balance.js';
import { CARDS, CARD_MAP, TRAITS } from '../src/config/content.js';
import { World } from '../src/core/world.js';
import * as Mechanics from '../src/core/mechanics.js';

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

const LC = BALANCE.leader;
const clone = (o) => JSON.parse(JSON.stringify(o));

// Мир с несколькими нациями и территорией (3 нации по 40 клеток).
function makeWorld(seed, { dynasties = true, titles = true, nations = 3 } = {}) {
  const s = DEFAULT_SETTINGS();
  s.mechanics.dynasties = dynasties;
  s.mechanics.leaderTitles = titles;
  const w = new World(earth, s, seed);
  const lands = [];
  for (let i = 0; i < w.biomes.length && lands.length < 120; i++) if (w.biomes[i] === 1 || w.biomes[i] === 2 || w.biomes[i] === 3) lands.push(i);
  for (let k = 0; k < nations; k++) {
    const n = w.createNation({ name: 'Nation' + (k + 1), color: '#aa000' + k });
    for (let j = 0; j < 40; j++) { const idx = lands[k * 40 + j]; w.owner[idx] = n.id; n.area++; }
  }
  w.selectedNationId = w.nations[1].id;
  return w;
}
// Завершить ход, даже если сейчас фаза offer (после drawOffer).
function endTurn(w) {
  if (w.turn.phase === 'offer') w.turn.phase = 'done';
  return w.finishTurn();
}
// Временно отключаем смертность (для тестов роста возраста).
function withNoDeath(fn) {
  const saved = clone(BALANCE.leader.deathCurve);
  BALANCE.leader.deathCurve = [[0, 0], [LC.maxAge, 0]];
  try { return fn(); } finally { BALANCE.leader.deathCurve = saved; }
}
function forceDeathOnNextTurn(w, nation) {
  nation.leader.age = LC.maxAge - 1; // на следующем ходу возраст = maxAge → смерть гарантирована
  nation.leader.yearsInPower = 7;
}

// ============================================================ 1. конфиг и кривая смертности
section('BALANCE.leader: кривая смертности и предохранитель');
{
  ok(LC && Number.isFinite(LC.maxAge) && LC.maxAge >= 100 && LC.maxAge <= 120, 'maxAge sane fuse: ' + LC.maxAge);
  ok(LC.adultAgeMin >= 16 && LC.adultAgeMax > LC.adultAgeMin && LC.adultAgeMax <= 60, 'adult age range sane');
  const p = (a) => Mechanics.deathChanceAt(a);
  ok(p(20) > 0 && p(20) < 0.01, 'young adult death chance small: ' + p(20));
  ok(p(40) < 0.01, 'before 50 still small: ' + p(40));
  ok(p(60) > p(50) && p(50) > p(45), 'grows after 50');
  ok(p(75) > p(60) && p(80) > p(70) && p(90) > p(80), 'grows in old age');
  ok(p(60) >= 0.03 && p(80) >= 0.15 && p(90) >= 0.3, 'noticeable by 60-80, high after 90');
  eq(p(LC.maxAge), 1, 'hard fuse: guaranteed death at maxAge');
  eq(p(LC.maxAge + 20), 1, 'beyond maxAge: 1');
  ok(p(70) > 0.05 && p(70) < 0.2, 'old-age chance moderate: ' + p(70));
}

// ============================================================ 2. возраст растёт
section('возраст при вступлении и рост за ход');
{
  const w = makeWorld(101);
  const n = w.nations[1];
  ok(Number.isFinite(n.leader.age), 'leader has numeric age at creation');
  ok(n.leader.age >= LC.adultAgeMin && n.leader.age <= LC.adultAgeMax, 'initial age within adult range: ' + n.leader.age);
  const a0 = n.leader.age, y0 = n.leader.yearsInPower || 0;
  withNoDeath(() => { endTurn(w); });
  eq(n.leader.age, a0 + 1, 'age +1 per turn');
  eq(n.leader.yearsInPower, y0 + 1, 'yearsInPower +1 per turn');
  withNoDeath(() => { endTurn(w); });
  eq(n.leader.age, a0 + 2, 'age grows each turn');
}

// ============================================================ 3. вероятностная смерть и немедленный преемник
section('смерть по возрасту и немедленный преемник в том же finishTurn');
{
  const w = makeWorld(202);
  const n = w.nations[1];
  // Династии вкл: запоминаем дом и правителя.
  const old = n.leader;
  const oldName = old.name;
  const oldDyn = n.dynasty.name;
  const rulersBefore = n.dynasty.rulers;
  forceDeathOnNextTurn(w, n);
  const noticesBefore = w.notices.length;
  const okTurn = endTurn(w);
  ok(okTurn, 'finishTurn with death returns true');
  ok(n.leader !== old, 'leader replaced immediately in same finishTurn');
  const nl = n.leader;
  ok(!!nl && typeof nl.name === 'string' && nl.name.length > 0, 'successor has name');
  ok(Number.isFinite(nl.age) && nl.age >= LC.adultAgeMin && nl.age <= LC.adultAgeMax, 'successor age adult: ' + nl.age);
  eq(nl.yearsInPower, 0, 'successor yearsInPower = 0');
  eq(nl.areaGained, 0, 'successor areaGained = 0');
  ok(nl.traits && nl.traits.length >= 1 && !!TRAITS.find(t => t.id === nl.traits[0]), 'successor has valid trait');
  // Наследник не назначен → дом может продолжиться (continueChance) или смениться; проверяем согласованность.
  if (n.dynasty.name === oldDyn) {
    eq(n.dynasty.rulers, rulersBefore + 1, 'dynasty.rulers +1 when house continues');
    ok(nl.name.endsWith(' ' + Mechanics.romanFor(rulersBefore + 1)), 'successor name has Roman numeral: ' + nl.name);
  } else {
    eq(n.dynasty.rulers, 1, 'new dynasty starts at 1 ruler');
    ok(!nl.name.includes(oldDyn), 'new dynasty successor named plainly');
  }
  const msgs = w.notices.slice(noticesBefore).map(x => (typeof x === 'string' ? x : x.text || '')).join('\n');
  ok(/умер в возрасте \d+/.test(msgs), 'death notice with age: ' + msgs.slice(0, 120));
  ok(msgs.includes('Новый правитель'), 'successor notice present');
  ok(Array.isArray(w.lastLeaderChanges) && w.lastLeaderChanges.some(c => c.nationId === n.id && c.age >= LC.maxAge - 1 && c.successor === nl.name), 'lastLeaderChanges records death');
  // Повторяемость: с тем же сидом — тот же результат.
  const w2 = makeWorld(202);
  forceDeathOnNextTurn(w2, w2.nations[1]);
  endTurn(w2);
  eq(w2.nations[1].leader.name, nl.name, 'deterministic successor with same seed');
  eq(w2.nations[1].dynasty.name, n.dynasty.name, 'deterministic dynasty with same seed');
  // Без смерти (малый возраст, кривая) — правитель остаётся.
  const w3 = makeWorld(303);
  const keep = w3.nations[1].leader;
  withNoDeath(() => { endTurn(w3); });
  ok(w3.nations[1].leader === keep, 'no death → same leader');
}

// ============================================================ 4. жёсткий предохранитель
section('предохранитель: бессмертных нет');
{
  const w = makeWorld(404);
  const n = w.nations[1];
  withNoDeath(() => {
    n.leader.age = LC.maxAge - 2;
    endTurn(w); // возраст maxAge - 1: кривая нулевая → жив
    ok(n.leader.age === LC.maxAge - 1, 'alive one year before fuse');
  });
  // Возвращаем кривую; на следующем ходу возраст = maxAge → смерть гарантирована даже с нулевой вероятностью до этого.
  const saved = clone(BALANCE.leader.deathCurve);
  const oldName = n.leader.name;
  endTurn(w);
  BALANCE.leader.deathCurve = saved;
  ok(n.leader.name !== oldName || n.dynasty.rulers > 2, 'fuse triggered at maxAge');
  ok(Number.isFinite(n.leader.age) && n.leader.age < LC.maxAge, 'new leader after fuse has sane age');
  // Титул пересчитывается по статистике нации; yearsInPower/areaGained сброшены.
  eq(n.leader.yearsInPower, 0, 'fuse successor yearsInPower 0');
}

// ============================================================ 5. «Наследник» — назначение, а не замена
section('карта «Наследник»: назначение наследника и его вступление при смене');
{
  for (const dynasties of [true, false]) {
    const w = makeWorld(505, { dynasties });
    w.settings.cards.heir = 5;
    const n = w.nations[1];
    const living = n.leader;
    const oldTrait = living.traits[0];
    const dynName = n.dynasty ? n.dynasty.name : null;
    w.turn.phase = 'offer'; w.turn.cardId = 'heir'; w.turn.action = null;
    ok(w.cardAvailable('heir'), 'heir available with nation (dynasties=' + dynasties + ')');
    const noticesBefore = w.notices.length;
    ok(w.playCard(), 'play heir (dynasties=' + dynasties + ')');
    eq(w.turn.phase, 'done', 'heir finishes the turn');
    ok(n.leader === living, 'living leader NOT replaced by heir card (dynasties=' + dynasties + ')');
    eq(n.leader.yearsInPower, living.yearsInPower, 'living leader state untouched');
    const h = n.heir;
    ok(h && typeof h === 'object' && typeof h.name === 'string' && h.name.length > 0, 'heir designated: ' + JSON.stringify(h));
    eq(h.trait, oldTrait, 'heir keeps one trait of the ruler');
    ok(Number.isFinite(h.age) && h.age >= 16 && h.age <= LC.heirAgeMax, 'heir age sane: ' + h.age);
    eq(h.dynastyName, dynName, 'heir remembers dynasty');
    eq(h.designatedTurn, w.turnNumber, 'heir designatedTurn set');
    const msgs = w.notices.slice(noticesBefore).map(x => (typeof x === 'string' ? x : x.text || '')).join('\n');
    ok(/назначает наследника/.test(msgs), 'designation notice: ' + msgs.slice(0, 100));
    ok(Mechanics.heirLabel(n).includes(h.name), 'heirLabel shows heir');
    // Повторное назначение заменяет прежнего, лидера не трогает.
    w.turn.phase = 'offer'; w.turn.cardId = 'heir'; w.turn.action = null;
    ok(w.playCard(), 'play heir again');
    ok(n.leader === living, 'living leader still in place after re-designation');
    ok(n.heir && n.heir.name, 'heir still designated');
    eq(n.heir.trait, oldTrait, 'replacement heir keeps trait too');
    const heirNow = { ...n.heir };
    // Смена правителя (смерть на следующем ходу): наследник вступает, дом сохранён, черта сохранена.
    const rulersBefore = n.dynasty ? n.dynasty.rulers : 1;
    const turnAtDesignation = w.turnNumber;
    forceDeathOnNextTurn(w, n);
    endTurn(w);
    const nl = n.leader;
    ok(nl !== living, 'death triggers succession (dynasties=' + dynasties + ')');
    eq(nl.traits[0], oldTrait, 'successor inherited heir trait (dynasties=' + dynasties + ')');
    if (dynName) {
      eq(nl.name, heirNow.name + ' ' + Mechanics.romanFor(rulersBefore + 1), 'successor name from heir with Roman numeral: ' + nl.name);
      eq(n.dynasty.name, dynName, 'same house name kept');
      eq(n.dynasty.rulers, rulersBefore + 1, 'dynasty.rulers +1 for heir');
    } else {
      eq(nl.name, heirNow.name, 'heir enters with his own name when no dynasty');
    }
    eq(n.heir, null, 'heir consumed after accession');
    eq(nl.yearsInPower, 0, 'heir starts with 0 years in power');
    eq(nl.areaGained, 0, 'heir starts with 0 areaGained');
    ok(Number.isFinite(nl.age) && nl.age >= 16 && nl.age <= LC.maxAge, 'heir age at accession sane: ' + nl.age);
    ok(nl.age >= heirNow.age, 'heir aged while waiting: ' + heirNow.age + ' -> ' + nl.age);
    const waitedYears = Math.max(0, w.turnNumber - 1 - heirNow.designatedTurn);
    eq(nl.age, Math.min(LC.maxAge - 1, heirNow.age + waitedYears), 'heir waited years counted');
    void turnAtDesignation;
    const msgs2 = w.notices.map(x => (typeof x === 'string' ? x : x.text || '')).join('\n');
    ok(/— наследник/.test(msgs2), 'death notice marks heir accession');
    // После вступления наследника повторная карта назначает нового.
    w.turn.phase = 'offer'; w.turn.cardId = 'heir'; w.turn.action = null;
    ok(w.playCard(), 'play heir after succession');
    ok(n.heir && n.heir.name && n.heir.designatedTurn === w.turnNumber, 'new heir designated after succession');
  }
}

// Наследник взрослеет, пока ждёт престола; назначение не мешает править дальше.
{
  const w = makeWorld(511, { dynasties: true });
  const n = w.nations[1];
  const living = n.leader;
  w.turn.phase = 'offer'; w.turn.cardId = 'heir'; w.turn.action = null;
  w.playCard();
  const h0 = { ...n.heir };
  withNoDeath(() => { for (let i = 0; i < 3; i++) endTurn(w); });
  ok(n.leader === living, 'ruler alive during waiting turns');
  eq(n.leader.yearsInPower, (living.yearsInPower | 0), 'yearsInPower consistent while heir waits');
  eq(n.heir.age, h0.age, 'heir record itself keeps age at designation');
  forceDeathOnNextTurn(w, n);
  endTurn(w);
  eq(n.leader.age, Math.min(LC.maxAge - 1, h0.age + 3), 'heir aged by waiting turns at accession');
  eq(n.leader.traits[0], h0.trait, 'heir trait survives waiting');
}

// ============================================================ 6. титулы при преемнике
section('титул пересчитывается при смене правителя');
{
  const w = makeWorld(606, { titles: true });
  const n = w.nations[1];
  n.stats = { captured: (BALANCE.titles.conqueror || 10) + 5 };
  Mechanics.updateTitle(w, n);
  const t0 = n.leader.title;
  ok(!!t0, 'ruler has title before succession');
  forceDeathOnNextTurn(w, n);
  endTurn(w);
  eq(n.leader.title, t0, 'successor recalculated title from nation stats');
  eq(n.leader.yearsInPower, 0, 'title successor yearsInPower 0');
}

// ============================================================ 7. «Новый лидер» убран из колоды
section('«Новый лидер» отсутствует в колоде, весах, эпохах, пресетах и автоигре');
{
  ok(!CARDS.some(c => c.id === 'new_leader' || c.kind === 'new_leader'), 'new_leader not in CARDS');
  ok(CARD_MAP.new_leader && CARD_MAP.new_leader.kind === 'new_leader', 'new_leader kept in CARD_MAP only for old saves');
  const s = DEFAULT_SETTINGS();
  ok(!('new_leader' in s.cards), 'new_leader not in default card weights');
  ok(!('new_leader' in BALANCE.cardDefaultWeights), 'new_leader not in BALANCE.cardDefaultWeights');
  for (const [id, tr] of Object.entries(BALANCE.traits)) ok(!tr.cardW || !('new_leader' in tr.cardW), 'trait cardW has no new_leader: ' + id);
  ok(!(BALANCE.tempo.cards || []).includes('new_leader'), 'tempo.cards has no new_leader');
  for (const [id, age] of Object.entries(BALANCE.ages)) ok(!age.cardW || !('new_leader' in age.cardW), 'age cardW has no new_leader: ' + id);
  for (const [id, p] of Object.entries(BALANCE.presets || {})) {
    if (p && p.cards) ok(!('new_leader' in p.cards), 'preset cards has no new_leader: ' + id);
  }
  ok(!!CARD_MAP.heir && /наследник/i.test(CARD_MAP.heir.desc), 'heir card describes designation: ' + CARD_MAP.heir.desc);
  ok(CARD_MAP.heir.kind === 'heir' && CARD_MAP.heir.ru === 'Наследник', 'heir card shape kept');
  // Колода: 600 раздач — ни одного new_leader.
  const w = makeWorld(707, { dynasties: true });
  w.settings.cards.joker = 0;
  w.settings.cards.council_of_sages = 0;
  let seenNew = 0, offers = 0;
  for (let i = 0; i < 600; i++) {
    w.settings.mechanics.noRepeatCards = false;
    w.drawOffer();
    if (w.turn.cardId === 'new_leader') seenNew++;
    if (w.turn.cardId) offers++;
  }
  eq(seenNew, 0, '600 draws never offer new_leader');
  ok(offers > 300, 'deck still offers cards: ' + offers);
  eq(w.rollCouncilOptions(3).filter(x => x === 'new_leader').length, 0, 'council options exclude new_leader');
  eq((Mechanics.rollJokerOptions(w) || []).filter(x => x === 'new_leader').length, 0, 'joker options exclude new_leader');
  // Автоигра: 80 ходов — карта не выбирается.
  const wa = makeWorld(708, { dynasties: true });
  for (const k of Object.keys(wa.settings.cards)) wa.settings.cards[k] = 0;
  wa.settings.cards.expand_small = 10; wa.settings.cards.heir = 4; wa.settings.cards.market ||= 0;
  let autoNew = 0, autoTurns = 0;
  for (let i = 0; i < 80; i++) {
    wa.turn.phase = 'offer'; wa.turn.cardId = null; wa.turn.action = null;
    const r = Mechanics.autoPlayTurn(wa, 1);
    if (r) { autoTurns++; if (wa.turn.cardId === 'new_leader' || r.cardId === 'new_leader') autoNew++; }
    if (wa.turn.phase === 'offer' || wa.turn.phase === 'active') wa.turn.phase = 'done';
    wa.finishTurn();
  }
  eq(autoNew, 0, 'autoplay never picks new_leader');
  ok(autoTurns > 0, 'autoplay made turns: ' + autoTurns);
  // Старое сохранение с картой new_leader в раздаче всё ещё играбельно (совместимость).
  const wo = makeWorld(709, { dynasties: true });
  const oldLeader = wo.nations[1].leader;
  wo.turn.phase = 'offer'; wo.turn.cardId = 'new_leader'; wo.turn.action = null;
  ok(wo.playCard(), 'legacy new_leader card from old save still playable');
  ok(wo.nations[1].leader !== oldLeader, 'legacy card replaces leader');
  ok(Number.isFinite(wo.nations[1].leader.age), 'legacy replacement has age');
}

// ============================================================ 8. миграция старых сохранений
section('старые сохранения без age/heir загружаются');
{
  const w = makeWorld(808, { dynasties: true });
  for (const n of Object.values(w.nations)) {
    delete n.leader.age;
    n.leader.yearsInPower = 12;
    delete n.heir;
  }
  w.nations[2].heir = true; // мусор из гипотетического старого сейва
  const json = JSON.parse(JSON.stringify(w.toJSON()));
  const w2 = World.fromJSON(json);
  for (const n of Object.values(w2.nations)) {
    ok(Number.isFinite(n.leader.age), 'migrated age for ' + n.name + ': ' + n.leader.age);
    ok(n.leader.age >= LC.adultAgeMin && n.leader.age <= LC.maxAge, 'migrated age sane: ' + n.leader.age);
    eq(n.leader.yearsInPower, 12, 'yearsInPower preserved');
  }
  ok(w2.nations[2].heir === undefined || w2.nations[2].heir === null, 'junk heir removed on load');
  ok(endTurn(w2), 'finishTurn works on migrated save');
  ok(Number.isFinite(w2.nations[1].leader.age), 'age finite after turn on migrated save');
  // Старый сейв без поля age у мёртвых наций.
  const json2 = JSON.parse(JSON.stringify(w.toJSON()));
  json2.deadNations = [{ name: 'Deadia', color: '#123456', originId: 1, leader: { name: 'Old', traits: ['useless'], yearsInPower: 3, areaGained: 0 } }];
  const w3 = World.fromJSON(json2);
  ok(Number.isFinite(w3.deadNations[0].leader.age), 'dead nation leader migrated age');
}

// ============================================================ 9. симуляция на 500 лет
section('симуляция 500 ходов (лет) × несколько сидов');
{
  const SEEDS = [1, 7, 42, 123, 2026];
  const TURNS = 500;
  const stats = [];
  for (const seed of SEEDS) {
    const w = makeWorld(seed, { dynasties: true, titles: true, nations: 4 });
    w.settings.cards.heir = 4;
    const ids = Object.keys(w.nations).map(Number);
    let changes = 0, viaHeir = 0, maxAgeSeen = 0, maxAgeAtDeath = 0, heirPlays = 0;
    const perNation = {};
    let bad = 0;
    try {
      for (let t = 0; t < TURNS; t++) {
        // Иногда разыгрываем «Наследник» для случайной нации (проверка интеграции с картой).
        if (t > 0 && t % 37 === 0) {
          const id = ids[w.rng.int(0, ids.length - 1)];
          if (w.nations[id] && w.nations[id].area > 0) {
            w.selectedNationId = id;
            w.turn.phase = 'offer'; w.turn.cardId = 'heir'; w.turn.action = null;
            if (w.playCard()) heirPlays++;
          }
        }
        w.turn.phase = w.turn.phase === 'offer' ? 'done' : w.turn.phase;
        w.finishTurn();
        for (const id of ids) {
          const n = w.nations[id];
          if (!n || !n.leader) continue;
          const l = n.leader;
          if (!Number.isFinite(l.age) || l.age > LC.maxAge || l.age < 15 || !Number.isFinite(l.yearsInPower) || !l.traits || !l.traits.length) bad++;
          if (!Number.isFinite(n.area)) bad++;
          if (n.dynasty && !Number.isFinite(n.dynasty.rulers)) bad++;
          if (n.leader.age > maxAgeSeen) maxAgeSeen = n.leader.age;
        }
        const ch = w.lastLeaderChanges || [];
        changes += ch.length;
        for (const c of ch) {
          if (c.fromHeir) viaHeir++;
          if (c.age > maxAgeAtDeath) maxAgeAtDeath = c.age;
          perNation[c.nationId] = (perNation[c.nationId] || 0) + 1;
        }
      }
    } catch (err) {
      failed++; failures.push('simulation seed ' + seed + ' threw: ' + err.message);
      console.error('  FAIL: simulation threw', err);
    }
    // У каждой живой нации есть корректный правитель.
    for (const id of ids) {
      const n = w.nations[id];
      if (n && n.area > 0) ok(!!(n.leader && n.leader.name && Number.isFinite(n.leader.age) && n.leader.traits && n.leader.traits.length), `seed ${seed}: nation ${id} has valid ruler after 500 turns`);
    }
    eq(bad, 0, `seed ${seed}: no NaN/invalid leaders during simulation`);
    ok(changes > 3, `seed ${seed}: rulers change over 500 years (${changes} changes)`);
    ok(maxAgeSeen <= LC.maxAge, `seed ${seed}: no ruler exceeded maxAge (${maxAgeSeen} ≤ ${LC.maxAge})`);
    ok(maxAgeAtDeath <= LC.maxAge, `seed ${seed}: max age at death ≤ maxAge (${maxAgeAtDeath})`);
    ok(heirPlays > 0, `seed ${seed}: heir card played ${heirPlays} times`);
    stats.push({ seed, changes, viaHeir, maxAgeSeen, maxAgeAtDeath, heirPlays, perNation });
  }
  console.log('  симуляция (500 ходов, 4 нации):');
  for (const s of stats) console.log(`    сид ${s.seed}: смен правителей ${s.changes} (из них по наследнику ${s.viaHeir}), макс. возраст живого ${s.maxAgeSeen}, макс. возраст смерти ${s.maxAgeAtDeath}, назначений наследника ${s.heirPlays}`);
  const totalChanges = stats.reduce((a, s) => a + s.changes, 0);
  const globalMax = Math.max(...stats.map(s => Math.max(s.maxAgeSeen, s.maxAgeAtDeath)));
  ok(globalMax <= LC.maxAge, `no immortal ruler across all seeds (max ${globalMax} ≤ ${LC.maxAge})`);
  // Смертность не нулевая и не мгновенная: за 500 лет на нацию приходится разумное число смен.
  for (const s of stats) {
    const per = Object.values(s.perNation);
    ok(per.every(c => c >= 1), `seed ${s.seed}: every nation saw at least one ruler change: ${JSON.stringify(s.perNation)}`);
  }
  ok(totalChanges >= SEEDS.length * 4, 'total ruler changes across seeds: ' + totalChanges);
  stats.maxAge = globalMax; stats.totalChanges = totalChanges;
  globalThis.__leaderSim = stats;
}

// ============================================================ 10. выключенные династии/титулы
section('механика работает и с выключенными династиями');
{
  const w = makeWorld(909, { dynasties: false, titles: false });
  const n = w.nations[1];
  ok(Number.isFinite(n.leader.age), 'age present without dynasties');
  forceDeathOnNextTurn(w, n);
  endTurn(w);
  ok(n.leader && n.leader.name && Number.isFinite(n.leader.age), 'successor exists without dynasties');
  eq(n.leader.yearsInPower, 0, 'successor yearsInPower 0 without dynasties');
  // Наследник и без династий сохраняет черту и дом (если он был запомнен при назначении).
  const w2 = makeWorld(910, { dynasties: true });
  const n2 = w2.nations[1];
  const tr = n2.leader.traits[0];
  w2.turn.phase = 'offer'; w2.turn.cardId = 'heir'; w2.turn.action = null;
  w2.playCard();
  w2.settings.mechanics.dynasties = false;
  forceDeathOnNextTurn(w2, n2);
  endTurn(w2);
  ok(n2.leader && n2.leader.traits[0] === tr, 'heir trait kept even if dynasties switched off before succession');
}

console.log(`\n[правители] ${passed} passed, ${failed} failed`);
if (failed) { console.error('Failures:\n - ' + failures.join('\n - ')); process.exit(1); }
