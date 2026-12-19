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
    conqueror:    { cost: { unclaimed: 1.0, foreign: 0.65, own: 1.0 }, dp: 1.0,  cardW: { union: 1.7, expand_medium: 1.2, expand_large: 1.25, new_leader: 0.9 } },
    expansionist: { cost: { unclaimed: 0.8, foreign: 1.3,  own: 1.0 }, dp: 1.05, cardW: { expand_small: 1.35, expand_medium: 1.5, expand_large: 1.6, union: 0.85 } },
    the_great:    { cost: { unclaimed: 1.0, foreign: 1.0,  own: 1.0 }, dp: 1.25, cardW: { union: 1.15, expand_large: 1.15 } },
    divisive:     { cost: { unclaimed: 1.0, foreign: 1.0,  own: 1.0 }, dp: 1.0,  cardW: { split_regular: 2.0, split_small: 1.8 } },
    isolationist: { cost: { unclaimed: 1.1, foreign: 1.45, own: 0.8 }, dp: 1.0,  cardW: { union: 0.55, spread_religion: 0.6, expand_large: 0.85 } },
    uniter:       { cost: { unclaimed: 1.0, foreign: 1.0,  own: 1.0 }, dp: 1.0,  cardW: { union: 1.6, new_leader: 1.15 } },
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
    new_leader: 7, build_castle: 6, marker: 5,
    found_religion: 5, adopt_religion: 5, spread_religion: 6,
    diverge_origin: 4, disaster: 4,
    age_conquest: 3, age_division: 3, age_unity: 3,
    // Новые карты колоды по умолчанию выключены (вес 0) — включаются пресетом или ползунком.
    council_of_sages: 0, harvest_festival: 0,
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
    cards: ['disaster', 'split_regular', 'split_small', 'new_leader', 'diverge_origin'],
  },
  // «Колода эпохи» (п. 71): тематические карты эпохи получают доп. вес, уже сыгранные — чуть меньший.
  epochDeck: { boost: 1.35, playedPenalty: 0.35, minMult: 0.25 },
  // «Машина времени» (п. 4): сколько снимков мира хранится для отката.
  timeTravel: { maxSnaps: 10 },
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
        union: 4, new_leader: 10, expand_large: 10, council_of_sages: 5, harvest_festival: 4,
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
  },
  audio: { volume: BALANCE.audio.defaultVolume, master: true, sfx: true, sfxVolume: 1, musicVolume: 0, quietHour: false, vibrate: true },
  video: { uiScale: BALANCE.video.defaultUiScale, fpsLimit: BALANCE.video.defaultFpsLimit, motion: 'auto', theme: 'auto', mapStyle: 'atlas' },
  ui: { hiddenFirstRun: false, whatsNewSeen: '' },
});
