// Все балансные коэффициенты игры в одном месте (легко калибровать без правки логики).

export const BALANCE = {
  // Логическая сетка: 1 клетка = area unit (ядро 2x2 px карты)
  drawPower: {
    baseCostPerCell: 9,
    // Бюджет Draw Power, выдаваемый картой Expand (в очках)
    expandSmall: 1800,
    expandMedium: 3600,
    expandLarge: 7200,
    newNation: 3600,
    newTribe: 3600,
    migration: 3600,
    refund: 0, // очки не переносятся на следующий ход
  },

  // Модификаторы стоимости по биомам (id = 1..8, 0 = вода)
  biomeCost: { 1: 1.0, 2: 1.15, 3: 1.25, 4: 1.6, 5: 1.3, 6: 1.2, 7: 1.05, 8: 1.25 },

  cost: {
    unclaimed: 1.0,          // ничейная земля — дешевле всего
    foreign: 1.6,            // захват чужой территории — дороже
    fortPerFort: 0.4,        // +40% за каждый форт, накрывающий клетку
    fortCap: 0.8,            // максимум +80%
    captureOwnNoop: 0,       // рисование по своей территории ничего не стоит и ничего не меняет
  },

  // Черты лидеров: множители стоимости рисования, Draw Power и веса карт.
  // traitCost: множитель стоимости (unclaimed — по пустой земле, foreign — по чужой, own — внутри своей)
  traits: {
    conqueror:    { cost: { unclaimed: 1.0, foreign: 0.65, own: 1.0 }, dp: 1.0,  cardW: { union: 1.7, expand_medium: 1.2, expand_large: 1.25, } },
    expansionist: { cost: { unclaimed: 0.8, foreign: 1.3,  own: 1.0 }, dp: 1.05, cardW: { expand_small: 1.35, expand_medium: 1.5, expand_large: 1.6, union: 0.85 } },
    the_great:    { cost: { unclaimed: 1.0, foreign: 1.0,  own: 1.0 }, dp: 1.25, cardW: { union: 1.15, expand_large: 1.15 } },
    divisive:     { cost: { unclaimed: 1.0, foreign: 1.0,  own: 1.0 }, dp: 1.0,  cardW: { split_regular: 2.0, split_small: 1.8 } },
    isolationist: { cost: { unclaimed: 1.1, foreign: 1.45, own: 0.8 }, dp: 1.0,  cardW: { union: 0.55, spread_religion: 0.6, expand_large: 0.85 } },
    uniter:       { cost: { unclaimed: 1.0, foreign: 1.0,  own: 1.0 }, dp: 1.0,  cardW: { union: 1.6 } },
    peaceful:     { cost: { unclaimed: 0.95, foreign: 1.3, own: 0.85 }, dp: 1.05, cardW: { disaster: 0.5, expand_large: 0.7, union: 0.9, found_religion: 1.2 } },
    tolerant:     { cost: { unclaimed: 1.0, foreign: 1.0,  own: 1.0 }, dp: 1.0,  cardW: { adopt_religion: 1.6, spread_religion: 1.4 } },
    zealous:      { cost: { unclaimed: 1.0, foreign: 0.9,  own: 1.0 }, dp: 1.0,  cardW: { found_religion: 1.6, spread_religion: 1.7, diverge_origin: 1.2 } },
    useless:      { cost: { unclaimed: 1.15, foreign: 1.2, own: 1.0 }, dp: 0.6,  cardW: { expand_small: 0.85, expand_medium: 0.85, expand_large: 0.85 } },
    coward:       { cost: { unclaimed: 1.25, foreign: 1.6, own: 0.9 }, dp: 0.9,  cardW: { union: 0.7, expand_large: 0.75 } },
  },

  // Веса появления черт (слайдеры; Useless/Coward выпадают, только если все остальные = 0)
  traitDefaultWeights: {
    conqueror: 14, expansionist: 14, the_great: 10, divisive: 10, isolationist: 10,
    uniter: 10, peaceful: 10, tolerant: 10, zealous: 10, useless: 0, coward: 0,
  },

  // Cards default weights (sliders 0..100)
  cardDefaultWeights: {
    expand_small: 12, expand_medium: 9, expand_large: 6,
    split_regular: 8, split_small: 6,
    union: 6, new_nation: 7, new_tribe: 4, settle_tribe: 3,
    build_castle: 6, marker: 5,
    found_religion: 5, adopt_religion: 5, spread_religion: 6,
    diverge_origin: 4, disaster: 4,
    age_conquest: 3, age_division: 3, age_unity: 3,
    // Новые карты колоды по умолчанию выключены (вес 0) — включаются пресетом или ползунком.
    council_of_sages: 0, harvest_festival: 0,
    // Волна 3 (п. 44–66, 74): оставшиеся карты колоды по умолчанию выключены; джокер — редкий, вес 1.
    great_discovery: 0, wonder: 0, naval_expedition: 0, imperial: 0, great_migration: 0,
    reformation: 0, crusade: 0, plague: 0, golden_age: 0, tribute: 0, border_pact: 0,
    intrigue: 0, royal_marriage: 0, secularization: 0, heir: 0, unrest: 0, annex_tribe: 0,
    grand_construction: 0, raid: 0, tolerance_edict: 0,
    age_faith: 0, age_discovery: 0, age_empire: 0,
    joker: 1,
  },

  // Эпохи: множители весов карт и черт, пока эпоха активна
  ages: {
    conquest: {
      name: 'Age of Conquest', ru: 'Эпоха завоеваний', color: '#d9534f',
      cardW: { expand_medium: 1.4, expand_large: 1.6, union: 1.4, disaster: 1.2, new_tribe: 1.2 },
      traitW: { conqueror: 1.8, expansionist: 1.5, zealous: 1.2, peaceful: 0.6, tolerant: 0.8 },
    },
    division: {
      name: 'Age of Division', ru: 'Эпоха разделения', color: '#b07be0',
      cardW: { split_regular: 1.8, split_small: 1.8, disaster: 1.4, diverge_origin: 1.5 },
      traitW: { divisive: 2.0, isolationist: 1.4, coward: 0.8, uniter: 0.6 },
    },
    unity: {
      name: 'Age of Unity', ru: 'Эпоха единства', color: '#5ad18a',
      cardW: { union: 1.8, found_religion: 1.3, adopt_religion: 1.3, spread_religion: 1.3 },
      traitW: { uniter: 1.9, tolerant: 1.4, peaceful: 1.2, divisive: 0.5 },
    },
    // 72. Новые эпохи: вера, открытия, империи.
    faith: {
      name: 'Age of Faith', ru: 'Эпоха веры', color: '#e0c05a',
      cardW: { found_religion: 1.6, adopt_religion: 1.4, spread_religion: 1.6, reformation: 1.5, crusade: 1.4, secularization: 1.2, tolerance_edict: 1.2 },
      traitW: { zealous: 2.0, tolerant: 1.5, uniter: 1.2, peaceful: 0.8 },
    },
    discovery: {
      name: 'Age of Discovery', ru: 'Эпоха открытий', color: '#5ac8e0',
      cardW: { great_discovery: 1.6, naval_expedition: 1.6, raid: 1.2, wonder: 1.2, grand_construction: 1.2 },
      traitW: { expansionist: 1.6, conqueror: 1.2, isolationist: 0.7 },
    },
    empire: {
      name: 'Age of Empires', ru: 'Эпоха империй', color: '#cf6fd0',
      cardW: { imperial: 1.7, wonder: 1.5, tribute: 1.5, border_pact: 1.3, royal_marriage: 1.3, grand_construction: 1.3 },
      traitW: { conqueror: 1.5, the_great: 1.5, uniter: 1.3, coward: 0.8, peaceful: 0.7 },
    },
  },

  disaster: { defaultMin: 40, defaultMax: 240 },   // клеток
  collapse: { defaultCount: 3 },                   // дополнительных расколов
  forts: { radius: 32, destroyChance: 0.35 },      // радиус в мировых px (v2: было 55)
  migration: { chance: 0.35 },
  religion: { limitFounding: 6 },                  // макс. число религий (0 = без ограничения)
  split: { smallMaxShare: 0.3, regularMaxShare: 0.65 }, // доля нации, которую можно выделить
  brush: { minRadius: 1, maxRadius: 24, defaultRadius: 4 },
  labels: { minFont: 9, maxFont: 46, minArea: 6 },
  audio: { defaultVolume: 0.5 },
  video: { defaultUiScale: 1, minUiScale: 0.75, maxUiScale: 1.5, defaultFpsLimit: 60 },
  // «Совет мудрецов»: сколько карт вытягивается на выбор.
  council: { options: 3 },
  // «Праздник урожая»: порог новых клеток за прошлый ход и бонус к запасу кисти следующего хода.
  harvest: { threshold: 20, bonus: 0.15 },
  // «Сжечь карту» (п. 65): пропуск карты даёт бонус к запасу кисти следующего хода.
  burn: { pct: 0.20 },
  // «Кривая темпа» (п. 73): после хода N веса «бурных» карт растут пропорционально «Стабильности мира» (0..100).
  tempo: {
    fromTurn: 10, rampTurns: 40, maxBoost: 0.8,
    cards: ['disaster', 'split_regular', 'split_small', 'diverge_origin'],
  },
  // «Колода эпохи» (п. 71): тематические карты эпохи получают доп. вес, уже сыгранные — чуть меньший.
  epochDeck: { boost: 1.35, playedPenalty: 0.35, minMult: 0.25 },
  // «Машина времени» (п. 4): сколько снимков мира хранится для отката.
  timeTravel: { maxSnaps: 10 },
  // ---- Приоритет B (разделы 2–3): всё опционально и по умолчанию выключено в DEFAULT_SETTINGS.mechanics.
  // Задача 13: правители стареют и умирают (1 ход = 1 год), преемник вступает сразу.
  // Возраст при вступлении/рождении — взрослый; кривая смертности — вероятность смерти за год.
  leader: {
    adultAgeMin: 20, adultAgeMax: 45, heirAgeMin: 18, heirAgeMax: 32,
    maxAge: 112,                 // жёсткий предохранитель: в этом возрасте правитель умирает гарантированно
    deathCurve: [[0, 0.004], [15, 0.003], [35, 0.004], [50, 0.012], [55, 0.02], [60, 0.035], [65, 0.055], [70, 0.085], [75, 0.125], [80, 0.18], [85, 0.25], [90, 0.35], [95, 0.5], [100, 0.7], [105, 0.9], [110, 1]],
    heirAgeBonus: true,          // наследник взрослеет, пока ждёт престола
  },
  // 14. Династии: новый лидер чаще продолжает дом (с римской цифрой), иногда — новая династия.
  dynasty: { continueChance: 0.7, numerals: ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'] },
  // 15. Титулы лидеров: пороги дел.
  titles: {
    conqueror: 60, peacemaker: 2, builder: 3, enlightener: 1, cultureMin: 10, schismatic: 2,
    names: { conqueror: 'Завоеватель', peacemaker: 'Миротворец', builder: 'Строитель', enlightener: 'Просветитель', schismatic: 'Раскольник' },
  },
  // 21. Столицы: защита от захвата, бонус к культуре, риск раскола при утрате.
  capitals: { costMult: 2.5, radiusPx: 18, noCapitalSplitBoost: 0.5, culturePerTurn: 2 },
  // 23. Пробуждение мёртвых: шанс за ход, размер восстания, радиус поиска свободных клеток.
  awaken: { chance: 0.15, cells: 24, radiusPx: 110, minTurnsAfterDeath: 2 },
  // 26. Прозвища наций.
  nicknames: {
    greatStreak: 5, ancientEpochs: 3, schismsSurvived: 3, youngTurns: 5,
    names: { great: 'Великая', ancient: 'Древняя', sacred: 'Священная', unbroken: 'Несокрушимая', young: 'Молодая' },
  },
  // 27. Приправы: ресурс клетки по биому. 0 — вода (побережье даёт рыбу отдельно).
  spices: {
    perCell: { 1: 'grain', 2: 'wood', 3: 'salt', 4: 'ore', 5: 'fur', 6: 'spice', 7: 'cattle', 8: 'fur' },
    coastal: 'fish',
    names: { grain: 'Зерно', wood: 'Дерево', ore: 'Руда', salt: 'Соль', cattle: 'Скот', spice: 'Пряности', fur: 'Меха', fish: 'Рыба' },
  },
  // 28. Население.
  population: { perCell: 20, fortBonus: 0.15, fortCap: 0.6, capitalBonus: 0.2, growthPerTurn: 0.03, disasterLoss: 0.5 },
  // 29. Культура: медленный счётчик за ход.
  culture: { perTurn: 1, fort: 0.25, religion: 0.5, capital: 2, trade: 0.5 },
  // 33. Сезоны и климат.
  seasons: {
    everyTurns: 8, duration: 4,
    list: [
      { id: 'drought', ru: 'Засуха', desc: 'Пустыни и саванны дороже', biomeCost: { 3: 1.25, 7: 1.25 } },
      { id: 'winter', ru: 'Суровая зима', desc: 'Тундра и тайга дороже', biomeCost: { 5: 1.4, 8: 1.4 } },
      { id: 'warm', ru: 'Тёплые годы', desc: 'Всё чуть дешевле', biomeCost: { 1: 0.9, 2: 0.9, 3: 0.9, 4: 0.9, 5: 0.9, 6: 0.9, 7: 0.9, 8: 0.9 } },
      { id: 'rain', ru: 'Сезон дождей', desc: 'Джунгли дороже', biomeCost: { 6: 1.3 } },
    ],
  },
  // 36. Бедствия по биомам: название и короткое описание для уведомления.
  biomeDisasters: {
    1: { ru: 'Засуха', short: 'засуха' },
    2: { ru: 'Лесной пожар', short: 'пожар' },
    3: { ru: 'Песчаная буря', short: 'буря' },
    4: { ru: 'Извержение вулкана', short: 'извержение' },
    5: { ru: 'Ледяной буран', short: 'буран' },
    6: { ru: 'Тропический шторм', short: 'шторм' },
    7: { ru: 'Нашествие саранчи', short: 'саранча' },
    8: { ru: 'Снежный обвал', short: 'обвал' },
  },
  // 38. Осада форта: стоимость в DP из текущего запаса кисти.
  siege: { cost: 900 },
  // 39. Пакты и дань.
  pacts: { borderTurns: 4, tributePct: 0.25, tradeCulture: 0.5 },
  // 41. «Котёл варится»: скорости автосимуляции (ходов в секунду) и размеры новых наций ИИ.
  cauldron: { speeds: [1, 3, 10], defaultSpeed: 3, spawnCells: 20, expandFrac: 0.5 },
  // 42. Прогноз: сколько ходов прогонять на копии мира.
  forecast: { steps: 8, maxSteps: 10 },
  // ---- Волна 3 (P2): опциональные механики разделов 2–4.
  // 19. Ереси: шанс за ход, минимум наций у религии, сопротивление обращению между родственными верами.
  heresies: { chance: 0.12, minNations: 3, resistChance: 0.5, suffixes: ['(ересь)', '(раскол)'] },
  // 20. Святыни: культура раз в N ходов, бонус к распространению.
  shrines: { radius: 90, cultureEvery: 4, culture: 3, name: 'Святыня', icon: '⛩' },
  // 22. Вассалы: доля запаса кисти вассала, уходящая сюзерену.
  vassals: { tributePct: 0.2, maxSuzerainBonus: 0.6 },
  // 30. Торговые пути: раз в N ходов приправы и культура обоим концам.
  tradeRoutes: {
    every: 3, spice: 6, culture: 1, maxDist: 320,
    markerWords: ['port', 'market', 'порт', 'рынок', 'гавань', 'торг', 'пристань'],
    icons: ['⚓', '⛵', '🏪', '💰'],
  },
  // 31. Открытия (технологии): стоимость в культуре и эффекты.
  techs: {
    cost: 8, autoCulture: 1,
    list: [
      { id: 'farming', ru: 'Земледелие', name: 'Farming', req: [], desc: 'Запас кисти +10%, расширения выпадают чаще.', cardW: { expand_small: 1.15, expand_medium: 1.15, expand_large: 1.15 }, budget: 1.1 },
      { id: 'writing', ru: 'Письменность', name: 'Writing', req: ['farming'], desc: 'Культура +1 за ход, религии чаще.', cardW: { found_religion: 1.2, adopt_religion: 1.2, spread_religion: 1.2 }, culture: 1 },
      { id: 'seafaring', ru: 'Мореходство', name: 'Seafaring', req: [], desc: 'Открывает «Морскую экспедицию» и заморские колонии.', cardW: { naval_expedition: 1.5 } },
      { id: 'masonry', ru: 'Каменное зодчество', name: 'Masonry', req: ['farming'], desc: 'Открывает чудеса света.', cardW: { wonder: 1.5, build_castle: 1.2 } },
      { id: 'gunpowder', ru: 'Порох', name: 'Gunpowder', req: ['writing', 'masonry'], desc: 'Захват чужой земли дешевле на 15%.', cardW: { expand_large: 1.15, raid: 1.4 }, foreignCost: 0.85 },
    ],
  },
  // 32. Морские переходы и колонии.
  naval: { maxWater: 3, colonyCells: 9, radiusPx: 40 },
  // 34. «Погода супа»: великие события мира.
  worldEvents: {
    everyTurns: 12, duration: 4,
    list: [
      { id: 'reformation', ru: 'Реформация', desc: 'Религии распространяются легче, ереси чаще', cardW: { found_religion: 1.3, adopt_religion: 1.3, spread_religion: 1.4, crusade: 1.3, reformation: 1.4 }, costMult: {} },
      { id: 'golden', ru: 'Золотой век', desc: 'Всё дешевле', cardW: { expand_small: 1.2, expand_medium: 1.2, expand_large: 1.2, wonder: 1.3, grand_construction: 1.3 }, costMult: { all: 0.9 } },
      { id: 'plague', ru: 'Великая чума', desc: 'Новые территории дороже, катастрофы чаще', cardW: { disaster: 1.4, plague: 1.5, split_regular: 1.2 }, costMult: { all: 1.15 } },
      { id: 'ice', ru: 'Ледниковый период', desc: 'Север дороже', cardW: { disaster: 1.15, raid: 1.2 }, costMult: { 5: 1.35, 8: 1.35, 2: 1.1 } },
    ],
  },
  // 35. Эпидемии.
  epidemics: { spreadPerTurn: 4, radiusCells: 3, turns: 3, quarantineCost: 400, maxActive: 3, jumpChance: 0.5 },
  // 37. Чудеса света (по одному каждого типа на партию).
  wonders: {
    radiusPx: 70, wallCostMult: 1.6, palaceMult: 1.5,
    // Задача 17: компактный экранно-постоянный маркер чуда (размер в CSS-px, не в мировых).
    // sizeMin/sizeMax — рамка размера маркера на экране; hitRadius — радиус попадания курсором/тапом; haloMult — ореол в радиусах маркера.
    marker: { sizeMin: 26, sizeMax: 28, hitRadius: 15, haloMult: 1.5 },
    list: [
      { id: 'great_wall', ru: 'Великая стена', icon: '🧱', art: 'wall', desc: 'Защищает область вокруг от захвата.' },
      { id: 'lighthouse', ru: 'Александрийский маяк', icon: '🗼', art: 'lighthouse', desc: 'Открывает морские переходы рядом.' },
      { id: 'library', ru: 'Великая библиотека', icon: '📚', art: 'library', desc: '+2 культуры за ход.' },
      { id: 'great_temple', ru: 'Великий храм', icon: '🏛', art: 'temple', desc: 'Усиливает распространение религии.' },
      { id: 'colossus', ru: 'Колосс', icon: '🗿', art: 'colossus', desc: 'Бонус к приправам портов.' },
      { id: 'gardens', ru: 'Висячие сады', icon: '🌿', art: 'gardens', desc: 'Население растёт быстрее.' },
      { id: 'palace', ru: 'Дворец', icon: '👑', art: 'palace', desc: 'Защита столицы.' },
    ],
  },
  // 47. Провозглашение империи.
  imperial: { minArea: 150, dp: 1.1, splitMult: 1.25, disasterMult: 1.2 },
  // 52. Золотой век.
  goldenAge: { turns: 3, dp: 1.25, ownCost: 0.85 },
  // 53–56. Дань, интрига, брак.
  tributeCard: { refuseBase: 0.35, immediateDp: 450 },
  intrigue: { baseChance: 0.6 },
  marriage: { turns: 6, unionMult: 2, borderCost: 0.8 },
  crusade: { maxTargets: 3, riskPerTarget: 0.15 },
  unrest: { share: 0.15 },
  raid: { share: 0.12, maxCells: 30, risk: 0.3 },

  // Пресеты весов («Рецепты супа», п. 67). Частичные надстройки над DEFAULT_SETTINGS():
  // cards/traits/mechanics накладываются поверх значений по умолчанию.
  presets: [
    { id: 'classic', ru: 'Классический', desc: 'Базовые веса игры, как задумано.', cards: {}, traits: {}, mechanics: {} },
    {
      id: 'calm', ru: 'Спокойный суп', desc: 'Мало катастроф и расколов — мир растёт неспешно.',
      cards: {
        disaster: 1, split_regular: 3, split_small: 2, age_division: 1, age_conquest: 2,
        union: 8, found_religion: 6, adopt_religion: 6, spread_religion: 7, expand_large: 8,
        council_of_sages: 4, harvest_festival: 6,
      },
      traits: { divisive: 4, conqueror: 8, zealous: 6, uniter: 14, peaceful: 16, tolerant: 12 },
      mechanics: { collapseCount: 2, destroyFortsChance: 0.2, disasterMin: 30, disasterMax: 120 },
    },
    {
      id: 'spicy', ru: 'Острый суп', desc: 'Много войн и расколов — мир кипит.',
      cards: {
        disaster: 9, split_regular: 12, split_small: 9, age_division: 6, age_conquest: 6,
        union: 4, expand_large: 10, council_of_sages: 5, harvest_festival: 4,
      },
      traits: { conqueror: 22, expansionist: 18, divisive: 20, the_great: 10, uniter: 5, peaceful: 4, tolerant: 6, zealous: 12 },
      mechanics: { collapseCount: 4, destroyFortsChance: 0.5, disasterMin: 60, disasterMax: 320 },
    },
    {
      id: 'faith', ru: 'Эпоха веры', desc: 'Религии, догматы и обращение душ — во главе угла.',
      cards: {
        found_religion: 14, adopt_religion: 12, spread_religion: 15, age_unity: 5, union: 8,
        council_of_sages: 6, harvest_festival: 5, disaster: 2,
      },
      traits: { tolerant: 18, zealous: 20, uniter: 14, peaceful: 12, conqueror: 8, divisive: 6 },
      mechanics: { limitFounding: 8 },
    },
    {
      id: 'primitive', ru: 'Первобытный', desc: 'Племена, миграции и основание новых наций.',
      cards: {
        new_tribe: 14, settle_tribe: 10, new_nation: 9, expand_small: 14, expand_medium: 9,
        build_castle: 3, found_religion: 3, council_of_sages: 4, harvest_festival: 7, disaster: 3,
      },
      traits: { expansionist: 18, conqueror: 8, the_great: 8, peaceful: 12, uniter: 8, tolerant: 8, zealous: 8, divisive: 6 },
      mechanics: { migrationChance: 0.55 },
    },
  ],
  // «Случайный суп» (п. 68): диапазоны для рандомизации ползунков.
  soupRandom: {
    cardMax: 14, traitMax: 22,
    mechanics: {
      collapseCount: [1, 5], destroyFortsChance: [0.15, 0.55], migrationChance: [0.15, 0.6],
      disasterMin: [20, 80], disasterMax: [140, 360], limitFounding: [3, 10],
    },
  },
};

export const DEFAULT_SETTINGS = () => ({
  cards: { ...BALANCE.cardDefaultWeights },
  traits: { ...BALANCE.traitDefaultWeights },
  mechanics: {
    collapseCount: BALANCE.collapse.defaultCount,
    destroyFortsChance: BALANCE.forts.destroyChance,
    migrationChance: BALANCE.migration.chance,
    disasterMin: BALANCE.disaster.defaultMin,
    disasterMax: BALANCE.disaster.defaultMax,
    limitFounding: BALANCE.religion.limitFounding,
    tribalStart: false,
    enableBorders: true,
    nameOverlay: false,
    tutorialMode: false,
    tooltips: true,
    fortRadius: BALANCE.forts.radius,
    // п. 70: одна и та же карта не выпадает два хода подряд (кроме карт эпох).
    noRepeatCards: true,
    // п. 71: колода эпохи (карты эпохи не повторяются, тематические получают вес).
    epochDeck: true,
    // п. 73: «Стабильность мира» 0..100 (0 — спокойно, 100 — бурлит ближе к финалу партии).
    stability: 50,
    // п. 141: ротация автосохранений (три слота).
    autosaveSlots: 3,
    // ---- Приоритет B: новые механики — по умолчанию выключены (включаются в настройках/пресетах).
    dynasties: false,          // 14
    leaderTitles: false,       // 15
    capitals: false,           // 21
    awakenDead: false,         // 23
    awakenChance: 0.15,        // 23: шанс за ход, если awakenDead включён
    langLeaders: 'any',        // 24: 'any' | 'anglo' | 'latin' | 'slavic' | 'eastern'
    langForts: 'any',
    langFaiths: 'any',
    langMarkers: 'any',
    nicknames: false,          // 26
    spices: false,             // 27
    population: false,         // 28
    culture: false,            // 29
    seasons: false,            // 33
    biomeDisasters: false,     // 36
    siege: false,              // 38
    pacts: false,              // 39
    cauldronSim: false,        // 41: режим «Котёл варится»
    cauldronAll: false,        // 41: ИИ играет за все нации (иначе — только за выбранную)
    cauldronSpeed: 3,          // 41: ходов в секунду (1/3/10)
    // ---- Волна 3 (P2): опциональные механики — по умолчанию выключены.
    hegemonyPressure: 0,       // 40: давление на гегемона, % суши порог (0 — выкл)
    heresies: false,           // 19
    shrines: false,            // 20
    vassals: false,            // 22
    tradeRoutes: false,        // 30
    techs: false,              // 31: автоисследование за культуру и строгие требования карт
    naval: false,              // 32: морские экспедиции без «Мореходства»
    worldEvents: false,        // 34: «Погода супа»
    epidemics: false,          // 35: самостоятельное распространение эпидемий
  },
  audio: { volume: BALANCE.audio.defaultVolume, master: true, sfx: true, sfxVolume: 1, musicVolume: 0, quietHour: false, vibrate: true },
  video: { uiScale: BALANCE.video.defaultUiScale, fpsLimit: BALANCE.video.defaultFpsLimit, motion: 'auto', theme: 'auto', mapStyle: 'atlas' },
  ui: { hiddenFirstRun: false, whatsNewSeen: '' },
});
