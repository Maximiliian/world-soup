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
    // Альянс: бюджет умножается на (1 + perMember * (участников - 1)), но не выше cap
    alliancePerMember: 0.12,
    allianceCap: 2.4,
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
    uniter:       { cost: { unclaimed: 1.0, foreign: 1.0,  own: 1.0 }, dp: 1.0,  cardW: { union: 1.6, new_leader: 1.15 }, allianceBonus: 0.2 },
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
  },
  audio: { volume: BALANCE.audio.defaultVolume, master: true, sfx: true },
  video: { uiScale: BALANCE.video.defaultUiScale, fpsLimit: BALANCE.video.defaultFpsLimit },
});
