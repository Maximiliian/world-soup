// Задача 16: библиотека гербов (src/ui/heraldryLibrary.js) + интеграция в src/ui/heraldry.js.
// Запуск: node tools/test_heraldry.mjs
// Проверяется: формат и целостность assets/heraldry/index.json (файлы на диске, культуры из cultures.js,
// лицензии/авторы), детерминированный выбор герба (культура → государство региона и год → годы действия →
// хеш id/имени), сужение по году, совпадение названий государств, fallback (нет культуры/года/индекса,
// племена), безопасность URL, процедурный герб и библиотечный SVG/DOM-хелперы, старые сигнатуры.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SETTINGS } from '../src/config/balance.js';
import { NAME_POOLS } from '../src/config/cultures.js';
import { World } from '../src/core/world.js';
import * as Mechanics from '../src/core/mechanics.js';
import { setRegionRegistry } from '../src/core/leaderNames.js';
import { maskArray } from '../src/core/regions.js';
import * as L from '../src/ui/heraldryLibrary.js';
import { nationHeraldry, coatOfArmsSVG, coatOfArmsDataURL, coatOfArmsInfo, HERALDRY_INFO } from '../src/ui/heraldry.js';
import * as C from '../src/ui/credits.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, '..');
const IDX_PATH = path.join(ROOT, 'assets', 'heraldry', 'index.json');
const CREDITS_PATH = path.join(ROOT, 'assets', 'heraldry', 'credits.json');

let passed = 0, failed = 0;
const failures = [];
function ok(cond, msg) {
  if (cond) passed++;
  else { failed++; failures.push(msg); if (failures.length <= 40) console.error('  FAIL: ' + msg); }
}
function section(name) { console.log('— ' + name); }

const raw = JSON.parse(fs.readFileSync(IDX_PATH, 'utf8'));
const idx = L.normalizeHeraldryIndex(raw);
const cultures = [...new Set(idx.map(e => e.culture))];

// ------------------------------------------------------------------ 1. индекс
section('индекс библиотеки: формат, файлы, культуры, лицензии');
ok(Array.isArray(idx) && idx.length >= 100, `записей в индексе ≥ 100 (${idx && idx.length})`);
ok(Array.isArray(raw) && idx.length === raw.length, 'все записи индекса валидны (id/culture/file)');
ok(cultures.length >= 40, `культур в индексе ≥ 40 (${cultures.length})`);
ok(cultures.every(c => !!NAME_POOLS[c]), 'все культуры индекса есть в NAME_POOLS');
for (const e of idx) {
  const f = path.join(ROOT, 'assets', e.file);
  if (!fs.existsSync(f) || fs.statSync(f).size < 20) { ok(false, `файл герба существует: ${e.file}`); break; }
  if (!/^heraldry\/[a-z0-9_]+\/[a-z0-9_-]+\.svg$/.test(e.file) || !e.file.startsWith(`heraldry/${e.culture}/`)) { ok(false, `путь файла корректен: ${e.id} → ${e.file}`); break; }
}
ok(idx.every(e => fs.existsSync(path.join(ROOT, 'assets', e.file))), 'все файлы из index.json есть на диске');
ok(idx.every(e => typeof e.titleRu === 'string' && e.titleRu && typeof e.author === 'string' && e.author && typeof e.license === 'string' && e.license), 'у всех записей есть название, автор и лицензия');
ok(idx.every(e => e.from == null || e.to == null || e.from <= e.to), 'годы from ≤ to у всех записей');
ok(idx.every(e => typeof e.sourceUrl === 'string' && e.sourceUrl.startsWith('https://commons.wikimedia.org/')), 'у всех записей ссылка на Wikimedia Commons');
const ids = idx.map(e => e.id);
ok(new Set(ids).size === ids.length, 'id записей уникальны');
const groups = new Set(idx.map(e => e.licenseGroup));
ok([...groups].every(g => !!L.HERALDRY_LICENSE_GROUPS[g]), `группы лицензий известны (${[...groups].join(', ')})`);
if (fs.existsSync(CREDITS_PATH)) {
  const cr = JSON.parse(fs.readFileSync(CREDITS_PATH, 'utf8'));
  const arr = Array.isArray(cr) ? cr : (cr && Array.isArray(cr.records) ? cr.records : null);
  ok(!!arr && arr.length > 0, 'credits.json (если есть) содержит записи');
  if (arr && arr.length) ok(arr.every(r => r && r.id && r.license), 'credits.json: у записей есть id и лицензия');
} else {
  console.log('  .. credits.json ещё не готов (Р2) — проверка отложена');
}

// ------------------------------------------------------------------ 2. нормализация и совпадение имён
section('названия государств и годы');
ok(L.normalizeHeraldryName('Королевство Англия') === 'королевство англия', 'нормализация: регистр и пробелы');
ok(L.normalizeHeraldryName('Кувейт (1921–1940)') === 'кувейт', 'нормализация: скобочное уточнение отбрасывается');
ok(L.heraldryStateNamesMatch('Бруней (султанат)', 'Бруней-Даруссалам'), 'Бруней (султанат) ≈ Бруней-Даруссалам');
ok(L.heraldryStateNamesMatch('Франция', 'Королевство Франция'), 'Франция ≈ Королевство Франция');
ok(L.heraldryStateNamesMatch('Королевство Англия', 'Королевство Англия'), 'точное совпадение');
ok(L.heraldryStateNamesMatch('Тибет (Ганден Пходранг)', 'Королевство Тибет'), 'Тибет (…) ≈ Королевство Тибет');
ok(!L.heraldryStateNamesMatch('Римская Британия', 'Великобритания'), 'Римская Британия ≉ Великобритания');
ok(!L.heraldryStateNamesMatch('', 'Королевство Англия') && !L.heraldryStateNamesMatch(null, null), 'пустые названия не совпадают');
// Словоизменение: краткое название ≈ полное официальное (основы слов + форма правления).
const stemTrue = [
  ['Греция', 'Греческая Республика'],
  ['Россия', 'Российская Федерация'],
  ['Россия', 'Российская империя'],
  ['Россия', 'Российская Советская Федеративная Социалистическая Республика'],
  ['Китай', 'Китайская Народная Республика'],
  ['Германия', 'Федеративная Республика Германия'],
  ['Япония (Мэйдзи)', 'Японская империя'],
  ['Япония', 'Правительство Японии'],
  ['Австрия', 'Австрийская Республика'],
  ['Австралия', 'Австралийский Союз'],
  ['Албания', 'Албанская Республика'],
  ['Аргентина', 'Аргентинская Республика'],
  ['Венгрия', 'Венгерская Народная Республика'],
  ['Гавайи', 'Гавайское королевство'],
  ['Канада', 'Канадский доминион'],
  ['Латвия', 'Латвийская Республика'],
  ['Литва', 'Литовская Республика'],
  ['Монголия', 'Монгольская Народная Республика'],
  ['Украина', 'Украинская Советская Социалистическая Республика'],
  ['Финляндия', 'Финляндская Республика'],
  ['Швейцария', 'Швейцарская Конфедерация'],
  ['Эстония', 'Эстонская Республика'],
  ['Эфиопия', 'Эфиопская империя'],
  ['Сербское королевство', 'Королевство Сербия (Неманичи)'],
  ['Хиджазское королевство', 'Королевство Хиджаз'],
  ['Корона Кастилии', 'Корона Кастилия'],
  ['Сирия', 'Сирийская Арабская Республика'],
  ['Турция', 'Турецкая Республика'],
  ['Египет', 'Арабская Республика Египет'],
  ['Чехия', 'Чешская Республика'],
  ['Словакия', 'Словацкая Республика'],
  ['Беларусь', 'Белорусская Советская Социалистическая Республика'],
];
for (const [a, b] of stemTrue) ok(L.heraldryStateNamesMatch(a, b), `${a} ≈ ${b}`);
// Разные государства не отождествляются, даже если корни близки.
const stemFalse = [
  ['Германия', 'Германская Демократическая Республика'],
  ['Республика Корея', 'Корейская Народно-Демократическая Республика'],
  ['Республика Корея', 'Корейская империя'],
  ['КНДР', 'Республика Корея'],
  ['Словения', 'Словацкая Республика'],
  ['Словения', 'Словакия'],
  ['Графство Португалия', 'Королевство Португалия'],
  ['Княжество Албания', 'Албанская Республика'],
  ['Королевства Норвегия и Швеция', 'Королевство Швеция'],
  ['Лаос (королевство)', 'Лаосская Народно-Демократическая Республика'],
  ['Королевство Кастилия', 'Корона Кастилия'],
  ['Нигер', 'Нигерия'],
  ['Мали', 'Малайя'],
  ['Мали', 'Малайзия'],
  ['Мали', 'Сомали'],
  ['Индия', 'Индонезия'],
  ['Иран', 'Ирак'],
  ['Латвия', 'Литовская Республика'],
  ['Кастилия', 'Корона Кастилии и Леона'],
  ['Антарктида', 'Система Договора об Антарктике'],
  ['Франция', 'Французский Алжир'],
  ['Германия', 'Германская Восточная Африка (Ост-Африканская компания)'],
];
for (const [a, b] of stemFalse) ok(!L.heraldryStateNamesMatch(a, b), `${a} ≉ ${b}`);
ok(L.recordActiveInYear({ from: 927, to: 1707 }, 927) && L.recordActiveInYear({ from: 927, to: 1707 }, 1707), 'границы from/to включительны');
ok(!L.recordActiveInYear({ from: 927, to: 1707 }, 1708) && !L.recordActiveInYear({ from: 927, to: 1707 }, 926), 'вне from/to не действует');
ok(L.recordActiveInYear({ from: 1889, to: null }, 5000) && L.recordActiveInYear({ from: null, to: null }, 1), 'null в from/to — без границы');
ok(L.recordActiveInYear({ from: 927, to: 1707 }, null), 'без года — не фильтруем');

// ------------------------------------------------------------------ 3. выбор записи
section('pickHeraldryRecord: культура, государство, год, детерминизм');
{
  const S = (culture, extra = {}) => L.pickHeraldryRecord(idx, { culture, seed: 'Тестовая|1', ...extra });
  const first = L.pickHeraldryRecord(idx, { culture: cultures[0], seed: 'n1' });
  ok(!!first && first.culture === cultures[0], 'для первой культуры герб находится');
  for (let k = 0; k < 20; k++) {
    const a = L.pickHeraldryRecord(idx, { culture: cultures[0], seed: 'n' + k });
    const b = L.pickHeraldryRecord(idx, { culture: cultures[0], seed: 'n' + k });
    if (!a || a.id !== b.id) { ok(false, `детерминизм для сида n${k}`); break; }
  }
  ok(true, 'выбор детерминирован по сиду (20 сидов)');
  const order1 = idx.slice();
  const order2 = idx.slice().reverse();
  const p1 = L.pickHeraldryRecord(order1, { culture: cultures[0], seed: 'same' });
  const p2 = L.pickHeraldryRecord(order2, { culture: cultures[0], seed: 'same' });
  ok(p1 && p2 && p1.id === p2.id, 'порядок записей в индексе не влияет на выбор');
  const numeric = L.pickHeraldryRecord(idx, { culture: cultures[0], seed: 12345 });
  ok(!!numeric && numeric.id === L.pickHeraldryRecord(idx, { culture: cultures[0], seed: 12345 }).id, 'числовой сид работает и детерминирован');
  ok(L.pickHeraldryRecord(idx, { culture: 'нет_такой_культуры' }) === null, 'неизвестная культура → null');
  ok(L.pickHeraldryRecord(idx, { culture: null }) === null && L.pickHeraldryRecord(idx, {}) === null, 'без культуры → null');
  ok(L.pickHeraldryRecord(null, { culture: cultures[0] }) === null && L.pickHeraldryRecord([], { culture: cultures[0] }) === null, 'пустой/отсутствующий индекс → null');
  ok(L.pickHeraldryRecord({ records: raw }, { culture: cultures[0], seed: 'n1' })?.id === first.id, 'сырой объект {records} принимается');
  // Все культуры индекса дают запись своей культуры.
  let badCulture = 0;
  for (const c of cultures) for (const s of ['a', 'b', 'c']) { const r = L.pickHeraldryRecord(idx, { culture: c, seed: s }); if (!r || r.culture !== c) badCulture++; }
  ok(badCulture === 0, `все культуры индекса выбирают герб своей культуры (ошибок ${badCulture})`);
  // Разные сиды дают разные гербы, если в культуре > 1 записи.
  const multi = cultures.find(c => idx.filter(e => e.culture === c).length >= 3);
  const seen = new Set();
  for (let k = 0; k < 40; k++) seen.add(L.pickHeraldryRecord(idx, { culture: multi, seed: 'v' + k }).id);
  ok(seen.size >= 2, `в культуре «${multi}» разные сиды выбирают разные гербы (${seen.size})`);
}

section('сужение по государству региона и году');
{
  // Синтетический индекс для точных проверок.
  const syn = [
    { id: 'a_old', culture: 'test', file: 'heraldry/test/a_old.svg', stateRu: 'Королевство Старое', from: 100, to: 300, titleRu: 'А1', author: 'X', license: 'PD' },
    { id: 'a_new', culture: 'test', file: 'heraldry/test/a_new.svg', stateRu: 'Новая Республика', from: 301, to: null, titleRu: 'А2', author: 'X', license: 'CC BY-SA 4.0' },
    { id: 'b_any', culture: 'test', file: 'heraldry/test/b_any.svg', stateRu: 'Другое', from: null, to: null, titleRu: 'Б', author: 'X', license: 'PD' },
  ];
  const states = [{ ru: 'Королевство Старое', from: 100, to: 300 }, { ru: 'Новая Республика', from: 301, to: 2000 }];
  const r200 = L.pickHeraldryRecord(syn, { culture: 'test', states, year: 200, seed: 'x' });
  ok(r200 && r200.id === 'a_old', `год 200: государство «Королевство Старое» → a_old (${r200 && r200.id})`);
  const r500 = L.pickHeraldryRecord(syn, { culture: 'test', states, year: 500, seed: 'x' });
  ok(r500 && r500.id === 'a_new', `год 500: государство «Новая Республика» → a_new (${r500 && r500.id})`);
  // Год вне диапазона государства: записи государства остаются (не откатываемся ко всей культуре).
  const r50 = L.pickHeraldryRecord(syn, { culture: 'test', states, year: 50, seed: 'x' });
  ok(r50 && r50.id === 'b_any', `год 50 (государство ещё не активно): вся культура, выбор по сиду (${r50 && r50.id})`);
  // Государство есть, но записей с таким названием нет → вся культура.
  const rOther = L.pickHeraldryRecord(syn, { culture: 'test', states: [{ ru: 'Неизвестное царство', from: 1, to: 999 }], year: 500, seed: 'x' });
  ok(!!rOther && rOther.culture === 'test', 'нет совпадений по государству → вся культура');
  // Год без активного герба → не отбрасываем всё.
  const syn2 = syn.map(e => ({ ...e, from: 1000, to: 1500 }));
  const rEarly = L.pickHeraldryRecord(syn2, { culture: 'test', year: 5, seed: 'x' });
  ok(!!rEarly && rEarly.culture === 'test', 'год раньше всех записей → герб всё равно выбирается');
  const rIn = L.pickHeraldryRecord(syn2, { culture: 'test', year: 1200, seed: 'x' });
  ok(!!rIn && L.recordActiveInYear(rIn, 1200), 'год 1200 → только действующие в этот год');
  // stateRu напрямую.
  const rDirect = L.pickHeraldryRecord(syn, { culture: 'test', stateRu: 'Новая Республика (с 301)', year: 500, seed: 'x' });
  ok(rDirect && rDirect.id === 'a_new', 'stateRu напрямую (со скобками) → a_new');
  // Реальный индекс: государство «Королевство Англия» в 1300 → запись england.
  const eng = L.pickHeraldryRecord(idx, { culture: 'british_isles', stateRu: 'Королевство Англия', year: 1300, seed: 'любой' });
  ok(!!eng && eng.id === 'england', `реальный индекс: «Королевство Англия» в 1300 → england (${eng && eng.id})`);
  // Активное государство региона из реестра.
  const st = L.activeRegionState([{ ru: 'A', from: 1, to: 10 }, { ru: 'B', from: 11, to: 20 }], 15);
  ok(st && st.ru === 'B', 'activeRegionState: выбирает государство по году');
  ok(L.activeRegionState(null, 5) === null && L.activeRegionState([{ ru: 'A', from: 1, to: 10 }], null) === null, 'activeRegionState: null без данных/года');
}

// ------------------------------------------------------------------ 4. контекст нации и интеграция
section('нация: культура региона/лидера, интеграция в гербы');
{
  L.clearHeraldryIndex();
  const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'maps/processed/europe.json'), 'utf8'));
  const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'maps/regions/europe.json'), 'utf8'));
  const mapId = map.id || 'europe';
  setRegionRegistry(mapId, reg);
  const s = DEFAULT_SETTINGS(); s.mechanics.dynasties = true;
  const w = new World(map, s, 9);
  const ri = reg.regions.findIndex(r => r.id === 'britannia');
  const arr = maskArray(reg);
  const cells = [];
  for (let i = 0; i < w.biomes.length; i++) if (w.biomes[i] && arr[i] === ri + 1) cells.push(i);
  // Компактный участок из 50 клеток ближе всего к центру региона (как при рисовании в игре).
  const gw = w.gridW;
  let sx = 0, sy = 0; for (const i of cells) { const gy = (i / gw) | 0; sx += i - gy * gw; sy += gy; }
  const cx = sx / cells.length, cy = sy / cells.length;
  cells.sort((a, b) => { const ay = (a / gw) | 0, by = (b / gw) | 0; return ((a - ay * gw - cx) ** 2 + (ay - cy) ** 2) - ((b - by * gw - cx) ** 2 + (by - cy) ** 2) || a - b; });
  const n = w.createNation({ name: 'Гербовка', color: '#aa3333' });
  for (const i of cells.slice(0, 50)) { w.owner[i] = n.id; n.area++; }
  ok(Mechanics.refreshRegionalIdentity(w, n) === true, 'refreshRegionalIdentity: регион лидера определён');
  ok(n.leader.regionId === 'britannia' && n.leader.culture === 'british_isles', `культура региона — british_isles (${n.leader.regionId}/${n.leader.culture})`);

  // Без индекса — процедурный герб.
  const hd0 = nationHeraldry(n, w);
  ok(hd0.library === null && hd0.coatUrl === null, 'индекс не загружен → процедурный герб');
  ok(coatOfArmsSVG(n, w, { size: 24 }).includes('class="heraldry-svg') && !coatOfArmsSVG(n, w, { size: 24 }).includes('data-heraldry="library"'), 'SVG без индекса — процедурный');
  ok(coatOfArmsInfo(n, w).source === 'procedural' && coatOfArmsInfo(n, w).emblem === hd0.emblem, 'coatOfArmsInfo: процедурный источник');

  // С индексом — герб библиотеки культуры british_isles.
  L.setHeraldryIndex(raw);
  const hd1 = nationHeraldry(n, w);
  ok(!!hd1.library && hd1.library.culture === 'british_isles', `с индексом выбран герб культуры british_isles (${hd1.library && hd1.library.id})`);
  ok(!!hd1.library && hd1.coatUrl === 'assets/' + hd1.library.file, 'URL герба = assets/ + file');
  if (!hd1.library) { console.log('  .. библиотечный герб не выбран — дальнейшие проверки зависят от него'); }
  ok(hd1.caption.includes(hd1.library.titleRu) && hd1.caption.includes(hd1.library.author) && hd1.caption.includes(hd1.library.license), 'подпись: название — автор, лицензия');
  if (hd1.library) {
  const hd1b = nationHeraldry(n, w);
  ok(hd1b.library.id === hd1.library.id && hd1b.coatUrl === hd1.coatUrl, 'повторный вызов (как после перезагрузки) даёт тот же герб');
  const svgLib = coatOfArmsSVG(n, w, { size: 20 });
  ok(svgLib.includes('data-heraldry="library"') && svgLib.includes('href="assets/' + hd1.library.file + '"') && svgLib.includes('width="20"'), 'SVG: библиотечный герб встроен в щит того же размера');
  ok(svgLib.includes(`stroke-width="1.7"`) && svgLib.includes(HERALDRY_INFO.SHIELD_PATH.slice(0, 20)), 'SVG: та же рамка-щит, что у процедурного');
  ok(!svgLib.includes('data-heraldry="procedural"') && nationHeraldry(n, w, { procedural: true }).library === null, ' opts.procedural → принудительно процедурный');
  const svgProc = coatOfArmsSVG(n, w, { size: 20, procedural: true });
  ok(!svgProc.includes('data-heraldry="library"') && svgProc.includes('class="heraldry-svg'), 'принудительно процедурный SVG не содержит библиотеку');
  const url = coatOfArmsDataURL(n, w, { size: 20 });
  ok(url.startsWith('data:image/svg+xml') && !decodeURIComponent(url).includes('data-heraldry="library"'), 'data-URL всегда процедурный');
  const info = coatOfArmsInfo(n, w);
  ok(info.source === 'library' && info.title === hd1.library.titleRu && info.author === hd1.library.author && info.license === hd1.library.license, 'coatOfArmsInfo: библиотечные название/автор/лицензия');
  ok(Number.isFinite(hd0.seed) && hd0.motto === hd1.motto, 'процедурные поля (девиз, seed) сохранены для fallback');
  }

  // Племя — всегда процедурный герб.
  const tribe = { ...n, id: 99, name: 'Племя', isTribe: true };
  ok(nationHeraldry(tribe, w).library === null, 'племя не использует библиотеку');

  // Нация без региона → процедурный (null).
  const noreg = { id: 5, name: 'Безземелье', color: '#336699', leader: { traits: ['peaceful'] } };
  ok(nationHeraldry(noreg, null).library === null, 'нация без культуры/региона → процедурный герб');

  // Нет мира (сохранение), но есть leader.culture → библиотечный герб по культуре.
  const saved = { id: 7, name: 'Сохранённая', color: '#336699', leader: { traits: ['peaceful'], culture: 'italic', regionId: 'italia' } };
  const hdSaved = nationHeraldry(saved, null);
  ok(!!hdSaved.library && hdSaved.library.culture === 'italic', `без мира, но с leader.culture → герб культуры italic (${hdSaved.library && hdSaved.library.id})`);
  ok(!!hdSaved.library && hdSaved.coatUrl === 'assets/' + hdSaved.library.file, 'URL герба без мира корректен');

  // Смена года/эпохи: выбор не ломается и остаётся гербом культуры.
  let yearBad = 0;
  for (const y of [1, 100, 500, 927, 1300, 1707, 1708, 1900, 2026]) {
    w.turnNumber = y;
    const hdy = nationHeraldry(n, w);
    if (!hdy.library || hdy.library.culture !== 'british_isles') yearBad++;
  }
  ok(yearBad === 0, 'в любом году (1…2026) выбирается герб культуры региона');
  w.turnNumber = 1300;
  const hd1300 = nationHeraldry(n, w);
  ok(!!hd1300.library && hd1300.library.culture === 'british_isles', 'в 1300 герб культуры british_isles');
}

// ------------------------------------------------------------------ 5. URL, подписи, DOM-хелперы
section('URL, подписи, загрузка индекса, DOM-хелпер');
{
  ok(L.heraldryFileUrl({ file: 'heraldry/italian/rome.svg' }) === 'assets/heraldry/italian/rome.svg', 'heraldryFileUrl: обычный путь');
  ok(L.heraldryFileUrl({ file: '../secret.svg' }) === null && L.heraldryFileUrl({ file: 'heraldry/../x.svg' }) === null && L.heraldryFileUrl({ file: 'heraldry/italian/rome.png' }) === null, 'heraldryFileUrl: небезопасные пути отклоняются');
  ok(L.heraldryFileUrl(null) === null && L.heraldryFileUrl({}) === null, 'heraldryFileUrl: null без file');
  ok(L.normalizeHeraldryIndex([{ id: 'x', culture: 'c', file: '../x.svg' }, { id: 'y', culture: 'c', file: 'heraldry/c/y.svg', from: '1' }, null, { id: 'z' }]).length === 1, 'normalizeHeraldryIndex отбрасывает битые записи');
  ok(L.heraldryLicenseLabel('ccbysa') === 'CC BY-SA' && L.heraldryLicenseLabel('pd') === 'Общественное достояние' && L.heraldryLicenseLabel('unknown_group') === 'unknown_group', 'heraldryLicenseLabel: подписи групп лицензий');
  const cap = L.heraldryRecordCaption({ titleRu: 'Королевство Англия', author: 'User: X', license: 'CC BY-SA 4.0' });
  ok(cap === 'Королевство Англия — User: X, CC BY-SA 4.0', 'heraldryRecordCaption: «название — автор, лицензия»');

  // Загрузка: успех, ошибка, single-flight, без fetch.
  L.clearHeraldryIndex();
  let calls = 0;
  const arr = await L.loadHeraldryIndex({ fetch: async (url) => { calls++; if (!/assets\/heraldry\/index\.json$/.test(url)) throw new Error('url'); return { ok: true, json: async () => raw }; } });
  ok(Array.isArray(arr) && arr.length === idx.length && calls === 1, 'loadHeraldryIndex: загружает index.json по относительному URL');
  ok(L.getHeraldryIndex() && L.getHeraldryIndex().length === idx.length, 'getHeraldryIndex: синхронный кэш после загрузки');
  const arr2 = await L.loadHeraldryIndex({ fetch: async () => { calls++; throw new Error('no'); } });
  ok(arr2 === arr && calls === 1, 'loadHeraldryIndex: повторно не скачивает (кэш)');
  L.clearHeraldryIndex();
  const bad1 = await L.loadHeraldryIndex({ fetch: async () => ({ ok: false, status: 404 }) });
  ok(bad1 === null && L.getHeraldryIndex() === null, 'loadHeraldryIndex: 404 → null, без исключения');
  const bad2 = await L.loadHeraldryIndex({ fetch: async () => { throw new Error('network'); } });
  ok(bad2 === null, 'loadHeraldryIndex: сетевая ошибка → null');
  const bad3 = await L.loadHeraldryIndex({ fetch: async () => ({ ok: true, json: async () => ({ nope: 1 }) }) });
  ok(bad3 === null, 'loadHeraldryIndex: мусор вместо массива → null');
  let sfCalls = 0; let release = null;
  const gate = new Promise(r => { release = r; });
  const p1 = L.loadHeraldryIndex({ fetch: async () => { sfCalls++; await gate; return { ok: true, json: async () => raw }; } });
  const p2 = L.loadHeraldryIndex({ fetch: async () => { sfCalls++; return { ok: true, json: async () => raw }; } });
  release();
  const [r1, r2] = await Promise.all([p1, p2]);
  ok(sfCalls === 1 && !!r1 && r1 === r2, 'loadHeraldryIndex: два одновременных вызова → один запрос (single-flight)');
  // Восстановление после ошибки + нормализация.
  L.clearHeraldryIndex();
  const okAgain = await L.loadHeraldryIndex({ fetch: async () => ({ ok: true, json: async () => raw }) });
  ok(!!okAgain && okAgain.length === idx.length, 'loadHeraldryIndex: после clear() снова загружает');
  ok(L.setHeraldryIndex([{ id: 'bad', culture: 'c', file: 'x' }]) === null, 'setHeraldryIndex: мусор → null (индекс не установлен)');
  L.clearHeraldryIndex();

  // DOM-хелпер с фейковым document.
  const mkEl = (tag) => {
    const el = { tagName: tag.toUpperCase(), className: '', title: '', innerHTML: '', attrs: {}, children: [], listeners: {}, classList: { set: new Set(), add(c) { if (!this.set.has(c)) { this.set.add(c); el.className = (el.className ? el.className + ' ' : '') + c; } } },
      setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); }, addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); } };
    return el;
  };
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: mkEl };
  try {
    const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'maps/processed/europe.json'), 'utf8'));
    const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'maps/regions/europe.json'), 'utf8'));
    const n = { id: 3, name: 'Эль', color: '#aa3333', leader: { traits: ['peaceful'], culture: 'british_isles', regionId: 'britannia' } };
    L.setHeraldryIndex(raw);
    const { coatOfArmsEl } = await import('../src/ui/heraldry.js');
    // Библиотечный: <img> в span с размером size×size*1.12, alt, data-heraldry, title-подпись.
    const el = coatOfArmsEl(n, null, { size: 46 });
    ok(el && el.className.startsWith('heraldry') && el.children.length === 1, 'coatOfArmsEl: span.heraldry с одним дочерним элементом');
    const img = el.children[0];
    ok(img.tagName === 'IMG' && img.className === 'heraldry-img' && img.src === 'assets/' + L.pickHeraldryRecord(raw, { culture: 'british_isles', seed: '3|Эль' }).file, 'coatOfArmsEl: <img class="heraldry-img"> с файлом герба');
    ok(img.width === 46 && img.height === Math.round(46 * 1.12) && img.attrs['data-heraldry'] === 'library' && /^Герб: /.test(img.alt), 'coatOfArmsEl: размер size×size*1.12, alt, data-heraldry');
    ok(el.title.includes('Эль') && el.title.includes(' — '), 'coatOfArmsEl: подсказка с названием и авторством');
    ok(typeof img.listeners.error?.[0] === 'function', 'coatOfArmsEl: onerror-обработчик установлен');
    img.listeners.error[0]();
    ok(el.className.includes('heraldry-fallback') && el.innerHTML.includes('class="heraldry-svg') && !el.innerHTML.includes('data-heraldry="library"'), 'coatOfArmsEl: ошибка загрузки → процедурный герб (fallback)');
    ok(el.title.includes('Vivat') || el.title.includes('Эль — '), 'coatOfArmsEl: после fallback подсказка с девизом');
    // Без индекса — сразу процедурный inline SVG.
    L.clearHeraldryIndex();
    const el2 = coatOfArmsEl(n, null, { size: 20 });
    ok(el2 && el2.children.length === 0 && el2.innerHTML.includes('class="heraldry-svg') && el2.title.includes('Эль — '), 'coatOfArmsEl: без индекса — процедурный SVG inline');
    ok(el2.innerHTML.includes('width="20"'), 'coatOfArmsEl: процедурный SVG сохраняет size');
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    L.clearHeraldryIndex();
  }
}

// ------------------------------------------------------------------ 6. благодарности и credits.json
section('благодарности: credits.json, сводка, группировка, поиск, загрузка, рендер');
{
  const creditsRaw = JSON.parse(fs.readFileSync(CREDITS_PATH, 'utf8'));
  const credits = C.normalizeHeraldryCredits(creditsRaw);
  ok(Array.isArray(credits) && credits.length === idx.length, `credits.json: столько же записей, сколько в index.json (${credits && credits.length}/${idx.length})`);
  ok(credits.every(r => r.titleRu && r.author && r.license && r.sourceUrl.startsWith('https://commons.wikimedia.org/')), 'credits.json: у всех записей название, автор, лицензия, ссылка на Commons');
  ok(credits.every(r => !!L.HERALDRY_LICENSE_GROUPS[r.licenseGroup]), 'credits.json: все группы лицензий известны');
  const idxIds = new Set(idx.map(e => `${e.culture}/${e.id}`));
  ok(credits.every(r => idxIds.has(`${r.culture}/${r.id}`)), 'credits.json: записи соответствуют index.json (культура/id)');
  ok(credits.every(r => (r.from == null || r.to == null || r.from <= r.to)), 'credits.json: годы from ≤ to');

  const sum = C.summarizeHeraldryCredits(credits);
  ok(sum.total === credits.length && sum.cultures === cultures.length, `сводка: ${sum.total} записей, ${sum.cultures} культур`);
  ok(Object.values(sum.groups).reduce((a, b) => a + b, 0) === credits.length, 'сводка: суммы по группам = всего записей');
  ok(Object.keys(sum.groups).every(g => !!L.HERALDRY_LICENSE_GROUPS[g]), `сводка: только известные группы (${Object.keys(sum.groups).join(', ')})`);
  ok(sum.licenses >= 5, `сводка: различных лицензий ≥ 5 (${sum.licenses})`);

  const grouped = C.groupHeraldryCredits(credits);
  ok(grouped.reduce((a, g) => a + g.records.length, 0) === credits.length, 'группировка: все записи попали в группы');
  ok(grouped.map(g => g.group).join(',') === C.HERALDRY_GROUP_ORDER.filter(g => grouped.some(x => x.group === g)).join(','), `группировка: порядок ${grouped.map(g => g.group).join(', ')}`);
  ok(grouped.every(g => g.label && g.note && g.records.every(r => r.licenseGroup === g.group)), 'группировка: подпись и пояснение обязательств у каждой группы');
  ok(grouped.filter(g => g.group === 'ccbysa' || g.group === 'ccby').every(g => /требуется указание автора/.test(g.note)), 'группировка: у CC BY/CC BY-SA пояснение про обязательную атрибуцию');
  ok(C.filterHeraldryCredits(credits, 'общественное достояние').length === sum.groups.pd && C.filterHeraldryCredits(credits, 'CC0').length === sum.groups.cc0 && C.filterHeraldryCredits(credits, 'CC BY').length === sum.groups.ccby, 'поиск по названию группы лицензий (CC0, CC BY, общественное достояние) → только эта группа');
  ok(grouped.every(g => g.records.every((r, i) => i === 0 || g.records[i - 1].titleRu.localeCompare(r.titleRu, 'ru') <= 0)), 'группировка: записи отсортированы по названию');
  ok(C.groupHeraldryCredits([]).length === 0 && C.summarizeHeraldryCredits(null).total === 0 && C.filterHeraldryCredits(null, 'x').length === 0, 'пустые/битые входы не роняют функции');
  ok(C.normalizeHeraldryCredits([{ id: 'x' }, { id: 'y', author: 'A', license: 'PD' }, null]).length === 1, 'normalizeHeraldryCredits отбрасывает неполные записи');
  ok(C.normalizeHeraldryCredits({ records: creditsRaw }).length === credits.length, 'normalizeHeraldryCredits принимает {records}');

  // Поиск.
  const ccBySa = credits.find(r => r.licenseGroup === 'ccbysa');
  const byAuthor = C.filterHeraldryCredits(credits, ccBySa.author.split(/\s+/)[0]);
  ok(byAuthor.some(r => r.id === ccBySa.id), 'поиск: по слову из имени автора находит запись');
  const byLicense = C.filterHeraldryCredits(credits, 'CC BY-SA');
  ok(byLicense.length === sum.groups.ccbysa && byLicense.every(r => r.licenseGroup === 'ccbysa'), `поиск «CC BY-SA» → только CC BY-SA (${byLicense.length})`);
  const byTitle = C.filterHeraldryCredits(credits, ccBySa.titleRu);
  ok(byTitle.some(r => r.id === ccBySa.id), 'поиск: по названию государства находит запись');
  ok(C.filterHeraldryCredits(credits, '  ').length === credits.length, 'пустой запрос → все записи');
  ok(C.filterHeraldryCredits(credits, 'ЦЦЦ-несуществующее').length === 0, 'несуществующий запрос → пусто');

  // Загрузка.
  C.clearHeraldryCredits();
  let calls = 0;
  const loaded = await C.loadHeraldryCredits({ fetch: async (url) => { calls++; if (!/assets\/heraldry\/credits\.json$/.test(url)) throw new Error('url'); return { ok: true, json: async () => creditsRaw }; } });
  ok(Array.isArray(loaded) && loaded.length === credits.length && calls === 1, 'loadHeraldryCredits: загружает credits.json по относительному URL');
  ok(C.getHeraldryCredits() === loaded, 'getHeraldryCredits: кэш после загрузки');
  await C.loadHeraldryCredits({ fetch: async () => { calls++; throw new Error('no'); } });
  ok(calls === 1, 'loadHeraldryCredits: повторно не скачивает');
  C.clearHeraldryCredits();
  ok(await C.loadHeraldryCredits({ fetch: async () => ({ ok: false, status: 404 }) }) === null, 'loadHeraldryCredits: 404 → null');
  ok(await C.loadHeraldryCredits({ fetch: async () => { throw new Error('net'); } }) === null, 'loadHeraldryCredits: сетевая ошибка → null');
  ok(await C.loadHeraldryCredits({ fetch: async () => ({ ok: true, json: async () => ({ foo: 1 }) }) }) === null, 'loadHeraldryCredits: мусор → null');
  let sf = 0; let rel = null; const gate = new Promise(r => { rel = r; });
  const q1 = C.loadHeraldryCredits({ fetch: async () => { sf++; await gate; return { ok: true, json: async () => creditsRaw }; } });
  const q2 = C.loadHeraldryCredits({ fetch: async () => { sf++; return { ok: true, json: async () => creditsRaw }; } });
  rel();
  const [w1, w2] = await Promise.all([q1, q2]);
  ok(sf === 1 && w1 === w2 && !!w1, 'loadHeraldryCredits: single-flight');
  ok(C.setHeraldryCredits([{ id: 'bad' }]) === null, 'setHeraldryCredits: мусор → null');
  C.clearHeraldryCredits();

  // Рендер с мини-DOM.
  const mkNode = (tag) => {
    const el = {
      tagName: tag.toUpperCase(), className: '', textContent: '', title: '', value: '', open: false, attrs: {}, style: {}, dataset: {}, children: [], listeners: {},
      isConnected: true,
      classList: { add() {}, remove() {}, contains() { return false; } },
      setAttribute(k, v) { this.attrs[k] = v; if (k === 'class') this.className = v; },
      getAttribute(k) { return this.attrs[k]; },
      addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); },
      appendChild(c) { this.children.push(c); return c; },
      append(...cs) { for (const c of cs) this.children.push(c); },
      _all(out = []) { for (const c of this.children) { if (c && c.tagName) { out.push(c); c._all(out); } } return out; },
      querySelectorAll(sel) { const m = sel.match(/^([a-z]+)\.([a-z-]+)$/i); if (m) return this._all().filter(n => n.tagName === m[1].toUpperCase() && String(n.className).split(/\s+/).includes(m[2])); return this._all().filter(n => n.tagName === sel.toUpperCase()); },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    };
    Object.defineProperty(el, 'innerHTML', { get() { return ''; }, set(v) { if (v === '') this.children = []; } });
    return el;
  };
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: mkNode, createTextNode: (t) => ({ text: t }) };
  try {
    const bodyEmpty = C.renderCreditsBody([], {});
    const bodyEmptyTxt = JSON.stringify(bodyEmpty._all().map(n => n.textContent).filter(Boolean));
    ok(/процедурно/.test(bodyEmptyTxt), 'renderCreditsBody без записей: заглушка про процедурные гербы');
    const bodyEl = C.renderCreditsBody(credits, {});
    const all = bodyEl._all();
    const searchEl = bodyEl.querySelector('input.credits-search');
    ok(!!searchEl, 'renderCreditsBody: есть поле поиска');
    const groupsEls = bodyEl.querySelectorAll('details.credits-group');
    ok(groupsEls.length === C.groupHeraldryCredits(credits).length, `renderCreditsBody: групп ${groupsEls.length}`);
    const rowCount = bodyEl.querySelectorAll('li.credits-row').length;
    ok(rowCount === credits.length, `renderCreditsBody: строк с авторами = ${rowCount} (все записи)`);
    const links = all.filter(n => n.tagName === 'A');
    ok(links.length === credits.length && links.every(a => /^https:\/\/commons\.wikimedia\.org\//.test(a.attrs.href || '') && a.attrs.target === '_blank' && /noopener/.test(a.attrs.rel || '')), 'renderCreditsBody: каждая запись — ссылка на Commons (target=_blank, rel=noopener)');
    const opened = groupsEls.filter(d => d.open).map(d => d.dataset.group);
    ok(opened.includes('ccbysa') && opened.includes('ccby') && opened.length === 2, `renderCreditsBody: раскрыты только группы с обязательной атрибуцией (${opened.join(', ')})`);
    const introTxt = all.filter(n => n.textContent).map(n => n.textContent).join(' ');
    ok(/CC BY-SA/.test(introTxt) && /Wikimedia Commons/.test(introTxt) && /общественное достояние/i.test(introTxt), 'renderCreditsBody: вводный текст объясняет лицензии и источник');
    // Поиск в интерфейсе: ввод «CC BY-SA» → только группа CC BY-SA, все раскрыты.
    searchEl.value = 'CC BY-SA';
    searchEl.listeners.input[0]();
    const g2 = bodyEl.querySelectorAll('details.credits-group');
    const l2 = bodyEl.querySelectorAll('li.credits-row');
    ok(g2.length === 1 && l2.length === sum.groups.ccbysa && g2[0].open === true, `renderCreditsBody: поиск «CC BY-SA» → 1 группа, ${l2.length} строк, раскрыта`);
    searchEl.value = 'нет-такого-автора-12345'; searchEl.listeners.input[0]();
    ok(bodyEl.querySelectorAll('li.credits-row').length === 0 && bodyEl._all().some(n => /Ничего не найдено/.test(n.textContent || '')), 'renderCreditsBody: пустой результат поиска — сообщение');
  } finally {
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  }
}

console.log(`\n[гербы] ${passed} passed, ${failed} failed`);
if (failed) {
  console.error('Failures:\n - ' + failures.slice(0, 20).join('\n - '));
  process.exit(1);
}
process.exit(0);
