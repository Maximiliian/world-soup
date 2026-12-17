// Контент игры: культуры, черты, карты колоды, эпохи, названия, тексты.

export const CULTURES = [
  { id: 'anglo_saxon', name: 'Anglo-Saxon', ru: 'Англосаксы', color: '#c96a5a',
    names: ['Wessex', 'Mercia', 'Northumbria', 'East Anglia', 'Kent', 'Sussex', 'Essex', 'Lindsey', 'Deira', 'Bernicia'] },
  { id: 'latin', name: 'Latin', ru: 'Латиняне', color: '#d4a24a',
    names: ['Roma', 'Latium', 'Etruria', 'Campania', 'Apulia', 'Sicilia', 'Gallia', 'Hispania', 'Lusitania', 'Corsica'] },
  { id: 'mesopotamian', name: 'Mesopotamian', ru: 'Месопотамцы', color: '#b58b4c',
    names: ['Sumer', 'Akkad', 'Babylon', 'Assur', 'Uruk', 'Lagash', 'Ur', 'Eridu', 'Nippur', 'Kish'] },
  { id: 'chinese', name: 'Chinese', ru: 'Китайцы', color: '#c9564f',
    names: ['Zhou', 'Qin', 'Han', 'Tang', 'Song', 'Ming', 'Yan', 'Qi', 'Chu', 'Zhao'] },
  { id: 'historical', name: 'Historical', ru: 'Исторические', color: '#8e7cc3',
    names: ['Persia', 'Macedon', 'Carthage', 'Numidia', 'Pontus', 'Bactria', 'Scythia', 'Illyria', 'Thrace', 'Dacia'] },
  { id: 'anglo_american', name: 'Anglo-American', ru: 'Англо-американцы', color: '#5b8fd9',
    names: ['Liberty', 'Concord', 'Pioneer', 'Frontier', 'Mayflower', 'Hamilton', 'Jefferson', 'Revere', 'Plymouth', 'Yukon'] },
  { id: 'mesoamerican', name: 'Mesoamerican', ru: 'Мезоамериканцы', color: '#5ba879',
    names: ['Tlaxcala', 'Tenochtitlan', 'Maya', 'Zapotec', 'Mixtec', 'Olmec', 'Toltec', 'Chichen', 'Tikal', 'Copan'] },
  { id: 'south_asian', name: 'South Asian', ru: 'Южноазиатские', color: '#d98a3f',
    names: ['Magadha', 'Kosala', 'Kuru', 'Pandya', 'Chola', 'Chera', 'Pallava', 'Gandhara', 'Vanga', 'Avanti'] },
  { id: 'slavic', name: 'Slavic', ru: 'Славяне', color: '#6f9e5a',
    names: ['Novgorod', 'Kiev', 'Pskov', 'Smolensk', 'Polotsk', 'Tver', 'Ryazan', 'Krakow', 'Prague', 'Lviv'] },
  { id: 'mande', name: 'Mande', ru: 'Манде', color: '#c7a34a',
    names: ['Mali', 'Ghana', 'Songhai', 'Mande', 'Bambara', 'Mandinka', 'Sosso', 'Kangaba', 'Niani', 'Jenne'] },
];

export const TRAITS = [
  { id: 'conqueror', name: 'Conqueror', ru: 'Завоеватель', desc: 'Захват чужой земли дешевле на 35%, чаще выпадают «Уния» и крупные расширения.' },
  { id: 'expansionist', name: 'Expansionist', ru: 'Экспансионист', desc: 'Ничейная земля дешевле на 20%, чаще выпадают карты расширения.' },
  { id: 'the_great', name: 'The Great', ru: 'Великий', desc: 'Запас кисти увеличен на 25%.' },
  { id: 'divisive', name: 'Divisive', ru: 'Раскольник', desc: 'Если выпадает «Раскол» — срабатывает серия случайных расколов нации.' },
  { id: 'isolationist', name: 'Isolationist', ru: 'Изоляционист', desc: 'Внутри своей нации рисование дешевле, захват чужих земель дороже.' },
  { id: 'uniter', name: 'Uniter', ru: 'Объединитель', desc: 'Чаще выпадает «Уния»; бонус союза увеличен.' },
  { id: 'peaceful', name: 'Peaceful', ru: 'Миротворец', desc: 'Дешевле развитие своей земли и основание религии, реже выпадает «Катастрофа».' },
  { id: 'tolerant', name: 'Tolerant', ru: 'Толерантный', desc: 'Чаще выпадают карты религий.' },
  { id: 'zealous', name: 'Zealous', ru: 'Ревнитель веры', desc: 'Чаще выпадают основание и распространение религии, дешевле обращение чужих земель.' },
  { id: 'useless', name: 'Useless', ru: 'Бесполезный', desc: 'Запас кисти снижен на 40%. Выпадает, только если все прочие черты отключены.' },
  { id: 'coward', name: 'Coward', ru: 'Трус', desc: 'Рисование дороже, особенно на чужой земле. Выпадает, только если все прочие черты отключены.' },
];

export const TRAIT_MAP = Object.fromEntries(TRAITS.map(t => [t.id, t]));

// Карты колоды. kind используется логикой, mode — подсказка интерфейсу.
export const CARDS = [
  { id: 'expand_small', name: 'Small Expand', ru: 'Малое расширение', desc: 'Нарисуйте немного новой территории для выбранной нации (небольшой запас кисти).', kind: 'expand', budget: 1800 },
  { id: 'expand_medium', name: 'Medium Expand', ru: 'Среднее расширение', desc: 'Нарисуйте новую территорию для выбранной нации (средний запас кисти).', kind: 'expand', budget: 3600 },
  { id: 'expand_large', name: 'Large Expand', ru: 'Большое расширение', desc: 'Нарисуйте много новой территории для выбранной нации (большой запас кисти).', kind: 'expand', budget: 7200 },
  { id: 'split_regular', name: 'Regular Split', ru: 'Обычный раскол', desc: 'Зажмите ЛКМ и закрасьте часть территории выбранной нации, чтобы выделить из неё новую нацию (или возродить мёртвую).', kind: 'split', share: 0.65 },
  { id: 'split_small', name: 'Small Split', ru: 'Малый раскол', desc: 'Выделите небольшую часть территории выбранной нации в новую нацию (до 30% площади).', kind: 'split', share: 0.3 },
  { id: 'union', name: 'Union', ru: 'Уния', desc: 'Полностью присоедините другую нацию к выбранной.', kind: 'union' },
  { id: 'new_nation', name: 'New Nation', ru: 'Новая нация', desc: 'Создайте новую нацию с новой культурной группой или возродите нацию из исчезнувших, затем нарисуйте её территорию.', kind: 'new_nation' },
  { id: 'new_tribe', name: 'New Tribe', ru: 'Новое племя', desc: 'Создайте кочевое племя (иконка юрты) и нарисуйте его территорию.', kind: 'new_tribe' },
  { id: 'settle_tribe', name: 'Settle Tribe', ru: 'Оседание племени', desc: 'Оседлое превращение выбранного племени в обычную нацию.', kind: 'settle_tribe' },
  { id: 'new_leader', name: 'New Leader', ru: 'Новый лидер', desc: 'Смените лидера выбранной нации и сгенерируйте его черты.', kind: 'new_leader' },
  { id: 'build_castle', name: 'Build Castle (Fort)', ru: 'Построить форт', desc: 'Укажите место на карте и имя форта. Вокруг форта растёт стоимость захвата территории.', kind: 'build_castle' },
  { id: 'marker', name: 'Markers', ru: 'Маркер', desc: 'Поставьте именованный маркер на карте.', kind: 'marker' },
  { id: 'found_religion', name: 'Found Religion', ru: 'Основать религию', desc: 'Основать новую религию для выбранной нации (имя и цвет).', kind: 'found_religion' },
  { id: 'adopt_religion', name: 'Adopt Religion', ru: 'Принять религию', desc: 'Выбранная нация принимает одну из существующих религий.', kind: 'adopt_religion' },
  { id: 'spread_religion', name: 'Spread Religion', ru: 'Распространить религию', desc: 'Распространите религию выбранной нации на другую нацию (клик по нации на карте).', kind: 'spread_religion' },
  { id: 'diverge_origin', name: 'Diverge Origin', ru: 'Выделить происхождение', desc: 'Выделите новую культурную группу из выбранной нации.', kind: 'diverge_origin' },
  { id: 'disaster', name: 'Disaster', ru: 'Катастрофа', desc: 'Случайный объём занятой территории стирается обратно в ничейную пустошь.', kind: 'disaster' },
  { id: 'age_conquest', name: 'Age of Conquest', ru: 'Эпоха завоеваний', desc: 'Карта эпохи: завоевания. Глобально повышает шансы завоевательных карт и агрессивных черт.', kind: 'age', age: 'conquest' },
  { id: 'age_division', name: 'Age of Division', ru: 'Эпоха разделения', desc: 'Карта эпохи: расколы, катастрофы и черта «Раскольник» выпадают чаще.', kind: 'age', age: 'division' },
  { id: 'age_unity', name: 'Age of Unity', ru: 'Эпоха единства', desc: 'Карта эпохи: унии, религии и черта «Объединитель» выпадают чаще.', kind: 'age', age: 'unity' },
];

export const CARD_MAP = Object.fromEntries(CARDS.map(c => [c.id, c]));

export const MAP_MODES = [
  { id: 'political', name: 'Political Mode', ru: 'Политическая', color: '#e05a5a' },
  { id: 'origin', name: 'Origin Mode', ru: 'Происхождения', color: '#b07be0' },
  { id: 'faith', name: 'Faith Mode', ru: 'Религии', color: '#5aa7e0' },
  { id: 'fort', name: 'Fort Mode', ru: 'Форты', color: '#e0a13a' },
  { id: 'groups', name: 'Groups Mode', ru: 'Группы', color: '#5ad18a' },
];

export const BIOME_COLORS = {
  0: [42, 116, 130],  // water (#2a7482)
  1: [156, 191, 106], // plains
  2: [79, 138, 75],   // forest
  3: [217, 194, 122], // desert
  4: [168, 154, 134], // mountains
  5: [215, 227, 232], // tundra
  6: [47, 125, 58],   // jungle
  7: [201, 191, 98],  // savanna
  8: [63, 111, 94],   // taiga
};

export const BIOME_NAMES = {
  0: 'Вода', 1: 'Равнины', 2: 'Леса', 3: 'Пустыня', 4: 'Горы',
  5: 'Тундра/лёд', 6: 'Джунгли', 7: 'Саванна', 8: 'Тайга',
};

export const GROUP_STATES = {
  neutral: { name: 'Neutral', ru: 'Нейтральная', desc: 'Без ограничений на расширение.' },
  alliance: { name: 'Alliance', ru: 'Альянс', desc: 'Нельзя расширяться в территорию союзников; Запас кисти зависит от суммарного размера группы.' },
  crisis: { name: 'Crisis', ru: 'Кризис', desc: 'Расширяться можно только в территорию участников этой группы.' },
};

export const BIOME_LIST = [1, 2, 3, 4, 5, 6, 7, 8];

export const RANDOM_COLORS = [
  '#e05a5a', '#e0894a', '#e0b84a', '#a8c94f', '#5ecb7a', '#3fb8a8', '#4a9fe0', '#6f7fe8',
  '#9a6fe0', '#cf6fd0', '#e06a9a', '#c9885a', '#7f9b6a', '#5d8f9e', '#b5563f', '#8a6f4a',
];

export const SPLASH_TEXTS = [
  'Рисуй империи — история подождёт!',
  'Теперь с картой Северного моря!',
  'Пангея ждёт своих завоевателей!',
  'Запас кисти не бесконечен. Свободное рисование — бесконечное.',
  'Одна кисточка — тысяча судеб.',
  'Не забудь закончить эпоху!',
  'Кто владеет фортом — владеет окрестностями.',
  'Каждая нация когда-нибудь исчезает.',
  'Раскол — это тоже история.',
  'Затопленная Земля: +70 метров, и всё изменилось.',
];

export const FACTS = [
  'Факт: нации можно возрождать из списка исчезнувших.',
  'Факт: черты Useless и Coward выпадают, только если все остальные вероятности черт выставлены в 0.',
  'Факт: у черты Divisive есть особый эффект — она превращает Split в Collapse.',
  'Факт: в режиме Alliance нельзя рисовать по территории союзников.',
  'Факт: у племён вместо Expand может выпасть Migration: сначала стирание, затем рисование в новом месте.',
  'Факт: карты нарисованы по открытым данным Natural Earth и NOAA ETOPO 2022 .',
];

export const FORT_NAMES = {
  anglo: ['Bamburgh', 'Dover', 'Warwick', 'Tintagel', 'Bodiam', 'Kenilworth', 'Conwy', 'Arundel', 'Caernarfon', 'Rochester'],
  latin: ['Castrum', 'Castellum', 'Aurelia', 'Valeria', 'Fortuna', 'Nova', 'Antiqua', 'Maxima', 'Vespera', 'Solana'],
  slavic: ['Kremlin', 'Detinets', 'Ostrog', 'Gord', 'Krom', 'Kremyan', 'Zamok', 'Tver', 'Izborsk', 'Belgorod'],
  eastern: ['Bastion', 'Citadel', 'Qal\'a', 'Hisar', 'Kala', 'Darbar', 'Burj', 'Kale', 'Kalat', 'Ribat'],
};

export const MARKER_NAMES = ['Camp', 'Forum', 'Port', 'Pass', 'Ruins', 'Temple', 'Market', 'Mine', 'Bridge', 'Oasis', 'Shrine', 'Tower'];

export const MARKER_ICONS = ['★', '◆', '▲', '●', '✦', '⚑'];

export const LANGUAGES_FOR_NAMES = ['anglo', 'latin', 'slavic', 'eastern'];

export const LEADER_NAMES = [
  'Aldric', 'Baldwin', 'Cedric', 'Dagmar', 'Edmund', 'Freya', 'Godwin', 'Hilda', 'Ivar', 'Jolene',
  'Kaspar', 'Leofric', 'Matilda', 'Norbert', 'Osric', 'Petra', 'Quentin', 'Rowena', 'Sigurd', 'Thea',
  'Ulric', 'Valeria', 'Wulfgar', 'Xenia', 'Yorick', 'Zora', 'Aethelred', 'Brunhild', 'Cyrus', 'Daria',
  'Eadric', 'Falk', 'Gisela', 'Harald', 'Ingrid', 'Jorund', 'Katarina', 'Ludwig', 'Maud', 'Nils',
  'Olga', 'Pavel', 'Rurik', 'Svetlana', 'Torsten', 'Ulla', 'Viktor', 'Wilhelmina', 'Yaroslav', 'Zbigniew',
  'Amir', 'Batu', 'Chandragupta', 'Darius', 'Enlil', 'Farah', 'Gaius', 'Hattusili', 'Ishme', 'Jadwiga',
];

export const MIGRATION_CARD = {
  id: 'migration', name: 'Migration', ru: 'Миграция',
  desc: 'Кочевое племя: сначала зажмите ЛКМ и сотрите часть своей территории, затем отпустите кнопку и нарисуйте территорию в новом месте.',
  kind: 'migration',
};
