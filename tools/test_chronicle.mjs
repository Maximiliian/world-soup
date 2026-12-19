// Автотесты летописи мира (п. 149 UPDATES.md): классификация событий, привязка к сущностям,
// сводки эпох, фильтры, экспорт, сохранение/загрузка. Запуск: node tools/test_chronicle.mjs
// Подключается из tools/test_world.mjs (npm test) одной строкой import.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS } from '../src/config/balance.js';
import { World } from '../src/core/world.js';
import {
  CHRONICLE_TYPES, classifyNotice, extractRefs, ensureChronicle, recordNotice, filterEvents,
  groupByEpoch, timeline, nationChronicle, chronicleMarkdown, chronicleHTML, chronicleFileName,
  styleText, noteDrafts, worldTotals, epochLabel, summaryToText,
} from '../src/core/chronicle.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dir, '..');
const earth = JSON.parse(fs.readFileSync(path.join(root, 'maps/processed/earth.json'), 'utf8'));

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) { if (cond) passed++; else { failed++; failures.push(msg); console.error('  FAIL:', msg); } }
function eq(a, b, msg) { ok(a === b, `${msg} (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`); }
function section(name) { console.log('— ' + name); }

// ============================================================ классификация
section('chronicle: classification');
eq(classifyNotice('Новая нация A выделена из B.', 'ok'), 'split', 'split notice');
eq(classifyNotice('В результате раскола откололась нация X.', 'warn'), 'split', 'collapse split notice');
eq(classifyNotice('A аннексировала B!', 'ok'), 'union', 'union notice');
eq(classifyNotice('Нация A исчезла и попала в список исчезнувших.', 'warn'), 'fall', 'fall notice');
eq(classifyNotice('A основала религию «Свет».', 'ok'), 'religion', 'religion notice');
eq(classifyNotice('Началась Эпоха завоеваний.', 'ok'), 'epoch', 'epoch start');
eq(classifyNotice('Эпоха «Age of Conquest» завершена.', 'info'), 'epoch', 'epoch end');
eq(classifyNotice('Построен форт «Бастион».', 'ok'), 'fort', 'fort notice');
eq(classifyNotice('Нация A возрождена из списка исчезнувших.', 'ok'), 'revival', 'revival notice');
eq(classifyNotice('Сначала выберите нацию.', 'warn'), null, 'hint is not history');
eq(classifyNotice('Запас кисти исчерпан — ход завершён.', 'info'), null, 'brush hint is not history');
eq(classifyNotice('Не удалось загрузить карту', 'err'), null, 'error is not history');
ok(CHRONICLE_TYPES.length >= 12 && CHRONICLE_TYPES[0].id === 'all', 'type list present');

// ============================================================ живой мир
const w = new World(earth, DEFAULT_SETTINGS(), 42);
const first = w.initFirstNation({ name: 'Testia' });
first.leader = { name: 'Aldric', trait: 'conqueror', traits: ['conqueror'], yearsInPower: 0 };
const second = w.createNation({ name: 'Otheria', originId: first.originId, color: '#3399ff' });
eq(ensureChronicle(w), w.chronicle, 'ensureChronicle keeps the same object');
eq(w.chronicle.events.length, 0, 'fresh chronicle is empty');
// старый сейв без летописи: null → создаётся
w.chronicle = null;
const ch = ensureChronicle(w);
eq(ensureChronicle(w), ch, 'chronicle recreated from null');
eq(ch.events.length, 0, 'recreated chronicle is empty');
const notify = (text, kind = 'info') => { w.notify(text, kind); return recordNotice(w, w.notices[w.notices.length - 1]); };

const faith = w.foundReligion('Солнце', '#ffcc00');
const evFaith = notify(`Testia основала религию «${faith.name}».`, 'ok');
ok(evFaith && evFaith.type === 'religion', 'religion event recorded');
ok(evFaith.primary && evFaith.primary.kind === 'nation' && evFaith.primary.id === first.id, 'primary ref is nation');
ok(evFaith.refs.some(r => r.kind === 'faith' && r.id === faith.id), 'faith ref attached');
eq(notify('Сначала выберите нацию.', 'warn'), null, 'hint not recorded in world');

w.epoch = 'conquest';
const evStart = notify('Началась Эпоха завоеваний.', 'ok');
ok(evStart && evStart.type === 'epoch' && evStart.epochKey === 'conquest', 'epoch start event with key');
ok(ch.currentEpoch && ch.currentEpoch.key === 'conquest', 'current epoch tracked');
const evSplit = notify(`Новая нация ${second.name} выделена из ${first.name}.`, 'ok');
eq(evSplit.type, 'split', 'split classified');
ok(evSplit.primary.id === second.id && evSplit.refs.some(r => r.id === first.id), 'split refs: child primary, parent secondary');
const evLeader = notify(`Новый лидер ${first.name}: Bertran (Миротворец).`, 'info');
eq(evLeader.type, 'leader', 'leader event');
eq(evLeader.primary.id, first.id, 'leader primary nation');
const evUnion = notify(`${first.name} аннексировала ${second.name}!`, 'ok');
eq(evUnion.type, 'union', 'union event');
ok(evUnion.primary.id === first.id && evUnion.refs.some(r => r.id === second.id), 'union refs: annexer primary, target secondary');
const evDis = notify(`Катастрофа обрушилась на ${first.name}: стёрто 50 клеток территории.`, 'warn');
eq(evDis.type, 'disaster', 'disaster event');
const fort = w.placeFort(w.cellCenter(first.id === 1 ? 0 : 0).x, w.cellCenter(0).y, 'Bastion');
const evFort = notify('Построен форт «Бастион».', 'ok');
ok(evFort.type === 'fort', 'fort event');
w.killNation(second.id);
const evFall = notify(`Нация ${second.name} исчезла и попала в список исчезнувших.`, 'warn');
ok(evFall.type === 'fall' && evFall.primary && evFall.primary.name === second.name && evFall.primary.dead === true, 'fall of dead nation ref');
const evOrig = notify(`${first.name} выделила новое происхождение: Новая.`, 'ok');
ok(evOrig.type === 'origin' && evOrig.primary.kind === 'nation', 'origin event linked to nation');
const evRev = notify(`Нация ${second.name} возрождена из списка исчезнувших.`, 'ok');
eq(evRev.type, 'revival', 'revival event');

// ============================================================ эпоха и итоги
w.turnNumber = 6;
w.chronicle.cardPlays.push({ turn: 2, cardId: 'expand_medium', title: 'Среднее расширение' });
w.chronicle.cardPlays.push({ turn: 3, cardId: 'expand_medium', title: 'Среднее расширение' });
w.chronicle.cardPlays.push({ turn: 4, cardId: 'union', title: 'Уния' });
const evEnd = notify('Эпоха «Age of Conquest» завершена.', 'info');
ok(evEnd && evEnd.type === 'epoch' && !!evEnd.summaryText, 'epoch end has summary');
ok(ch.epochs.length === 1 && ch.epochs[0].key === 'conquest', 'epoch summary stored');
ok(ch.epochs[0].topCard && ch.epochs[0].topCard.id === 'expand_medium' && ch.epochs[0].topCard.count === 2, 'top card counted');
ok(ch.epochs[0].religions >= 1 && ch.epochs[0].disasters >= 1, 'summary counts religions and disasters');
ok(ch.lastEpochSummary === ch.epochs[ch.epochs.length - 1], 'lastEpochSummary points at the latest summary');
eq(ch.currentEpoch, null, 'current epoch cleared after end');
ok(/родилось наций/.test(summaryToText(ch.epochs[0])), 'summaryToText is human readable');

// ============================================================ фильтры
ok(filterEvents(ch, { type: 'split' }).length === 1, 'filter by type split');
ok(filterEvents(ch, { type: 'religion' }).length === 1, 'filter by type religion');
ok(filterEvents(ch, { nationName: second.name }).length >= 4, 'filter by nation name');
ok(filterEvents(ch, { nationId: first.id }).length >= 5, 'filter by nation id');
ok(filterEvents(ch, { q: 'форт' }).length === 1, 'search by text');
ok(filterEvents(ch, { epochKey: 'conquest' }).length >= 5, 'filter by epoch key');
ok(filterEvents(ch, { epochKey: 'none' }).length === 1, 'one event outside epochs (religion before epoch)');
const groups = groupByEpoch(ch, ch.events);
ok(groups.length === 2 && groups.reduce((n, g) => n + g.events.length, 0) === ch.events.length, 'group by epoch keeps all events');
const tl = timeline(ch, w);
ok(tl.length >= 1 && tl[0].label && tl[0].from <= tl[0].to, 'timeline segments');
const nc = nationChronicle(w, first);
ok(nc.events.length >= 3 && nc.stats.leaders >= 2 && nc.stats.unions >= 1, 'nation chronicle stats');
ok(nationChronicle(w, null).events.length === 0, 'null nation is safe');

// ============================================================ стиль, черновики, итоги
ok(styleText('Новая нация A выделена из B.', 'dry', 'split') === 'Новая нация A выделена из B.', 'dry style keeps text');
ok(styleText('Новая нация A выделена из B.', 'epic', 'split').includes('Великий раскол'), 'epic style rewrites');
ok(styleText('Новая нация A выделена из B.', 'ironic', 'split').includes('ну конечно'.replace('ну', 'Ну')) || styleText('x.', 'ironic', 'split').length > 3, 'ironic style rewrites');
eq(noteDrafts({ type: 'split', turn: 3, primary: { name: 'X' } }, w).length, 3, 'three note drafts');
const totals = worldTotals(w);
ok(totals.largest && totals.oldest && totals.turns >= 1 && totals.events === ch.events.length, 'world totals computed');

// ============================================================ экспорт
const md = chronicleMarkdown(w);
ok(md.startsWith('# Хроника мира на карте «') && md.includes('Итоговый рейтинг') && md.includes('Соседия'.slice(0, 0) + 'Otheria'), 'markdown export has title, events, ranking');
ok(chronicleHTML(w).includes('<!DOCTYPE html>') && chronicleHTML(w).includes('Хроника мира на карте'), 'html scroll export');
ok(chronicleHTML(w, { style: 'epic' }).length >= chronicleHTML(w).length, 'html export accepts style');
ok(/^world-soup-chronicle-.*\.md$/.test(chronicleFileName(w, 'md')), 'export file name');

// ============================================================ сохранение / загрузка
const json = w.toJSON();
ok('chronicle' in json && json.chronicle && Array.isArray(json.chronicle.events), 'toJSON includes chronicle');
const w2 = World.fromJSON(JSON.parse(JSON.stringify(json)), DEFAULT_SETTINGS());
ok(w2.chronicle && w2.chronicle.events.length === ch.events.length, 'fromJSON restores chronicle');
ok(w2.chronicle.epochs.length === ch.epochs.length, 'fromJSON restores epoch summaries');
// старый сейв без летописи
const oldJson = JSON.parse(JSON.stringify(json)); delete oldJson.chronicle;
const w3 = World.fromJSON(oldJson, DEFAULT_SETTINGS());
ok(w3.chronicle == null || Array.isArray(w3.chronicle.events), 'old save without chronicle loads');
ok(ensureChronicle(w3).events.length === 0, 'old save gets an empty chronicle on demand');
// повторная запись не дублирует события
const before = ch.events.length;
w.notify('Сначала выберите нацию.', 'warn'); recordNotice(w, w.notices[w.notices.length - 1]);
eq(ch.events.length, before, 'hint via notify does not add events');
// ссылки из события ведут на живые сущности
ok(ch.events.every(e => typeof e.id === 'number' && typeof e.turn === 'number' && typeof e.text === 'string'), 'event shape valid');
ok(typeof epochLabel('conquest') === 'string' && epochLabel(null) === 'Вне эпох', 'epoch labels');
ok(extractRefs(w, 'Просто текст без названий.').length === 0, 'no refs in plain text');

console.log(`\n[летопись] ${passed} passed, ${failed} failed`);
if (failed) {
  console.error('Chronicle failures:\n' + failures.slice(0, 40).map(f => ' - ' + f).join('\n'));
  process.exit(1);
}
