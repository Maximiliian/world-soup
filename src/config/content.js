// Контент игры: черты, карты колоды, эпохи, названия, тексты.

// Общий пул имён для случайных наций (без привязки к культурам и регионам).
export const NATION_NAMES = [
  'Wessex', 'Mercia', 'Northumbria', 'East Anglia', 'Kent', 'Sussex', 'Essex', 'Lindsey', 'Deira', 'Bernicia',
  'Roma', 'Latium', 'Etruria', 'Campania', 'Apulia', 'Sicilia', 'Gallia', 'Hispania', 'Lusitania', 'Corsica',
  'Sumer', 'Akkad', 'Babylon', 'Assur', 'Uruk', 'Lagash', 'Ur', 'Eridu', 'Nippur', 'Kish',
  'Zhou', 'Qin', 'Han', 'Tang', 'Song', 'Ming', 'Yan', 'Qi', 'Chu', 'Zhao',
  'Persia', 'Macedon', 'Carthage', 'Numidia', 'Pontus', 'Bactria', 'Scythia', 'Illyria', 'Thrace', 'Dacia',
  'Liberty', 'Concord', 'Pioneer', 'Frontier', 'Mayflower', 'Hamilton', 'Jefferson', 'Revere', 'Plymouth', 'Yukon',
  'Tlaxcala', 'Tenochtitlan', 'Maya', 'Zapotec', 'Mixtec', 'Olmec', 'Toltec', 'Chichen', 'Tikal', 'Copan',
  'Magadha', 'Kosala', 'Kuru', 'Pandya', 'Chola', 'Chera', 'Pallava', 'Gandhara', 'Vanga', 'Avanti',
  'Novgorod', 'Kiev', 'Pskov', 'Smolensk', 'Polotsk', 'Tver', 'Ryazan', 'Krakow', 'Prague', 'Lviv',
  'Mali', 'Ghana', 'Songhai', 'Mande', 'Bambara', 'Mandinka', 'Sosso', 'Kangaba', 'Niani', 'Jenne',
];

export const TRAITS = [
  { id: 'conqueror', name: 'Conqueror', ru: 'Завоеватель', desc: 'Захват чужой земли дешевле на 35%, чаще выпадают «Уния» и крупные расширения.' },
  { id: 'expansionist', name: 'Expansionist', ru: 'Экспансионист', desc: 'Ничейная земля дешевле на 20%, чаще выпадают карты расширения.' },
  { id: 'the_great', name: 'The Great', ru: 'Великий', desc: 'Запас кисти увеличен на 25%.' },
  { id: 'divisive', name: 'Divisive', ru: 'Раскольник', desc: 'Если выпадает «Раскол» — срабатывает серия случайных расколов нации.' },
  { id: 'isolationist', name: 'Isolationist', ru: 'Изоляционист', desc: 'Внутри своей нации рисование дешевле, захват чужих земель дороже.' },
  { id: 'uniter', name: 'Uniter', ru: 'Объединитель', desc: 'Чаще выпадает «Уния».' },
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
  { id: 'new_nation', name: 'New Nation', ru: 'Новая нация', desc: 'Создайте новую нацию со своим происхождением или возродите нацию из исчезнувших, затем нарисуйте её территорию.', kind: 'new_nation' },
  { id: 'new_tribe', name: 'New Tribe', ru: 'Новое племя', desc: 'Создайте кочевое племя (иконка юрты) и нарисуйте его территорию.', kind: 'new_tribe' },
  { id: 'settle_tribe', name: 'Settle Tribe', ru: 'Оседание племени', desc: 'Оседлое превращение выбранного племени в обычную нацию.', kind: 'settle_tribe' },
  { id: 'build_castle', name: 'Build Castle (Fort)', ru: 'Построить форт', desc: 'Укажите место на карте и имя форта. Вокруг форта растёт стоимость захвата территории.', kind: 'build_castle' },
  { id: 'marker', name: 'Markers', ru: 'Маркер', desc: 'Поставьте именованный маркер на карте.', kind: 'marker' },
  { id: 'found_religion', name: 'Found Religion', ru: 'Основать религию', desc: 'Основать новую религию для выбранной нации (имя и цвет).', kind: 'found_religion' },
  { id: 'adopt_religion', name: 'Adopt Religion', ru: 'Принять религию', desc: 'Выбранная нация принимает одну из существующих религий.', kind: 'adopt_religion' },
  { id: 'spread_religion', name: 'Spread Religion', ru: 'Распространить религию', desc: 'Распространите религию выбранной нации на другую нацию (клик по нации на карте).', kind: 'spread_religion' },
  { id: 'diverge_origin', name: 'Diverge Origin', ru: 'Выделить происхождение', desc: 'Выбранная нация выделяет своё новое происхождение и переходит в него.', kind: 'diverge_origin' },
  { id: 'disaster', name: 'Disaster', ru: 'Катастрофа', desc: 'Случайный объём занятой территории стирается обратно в ничейную пустошь.', kind: 'disaster' },
  { id: 'age_conquest', name: 'Age of Conquest', ru: 'Эпоха завоеваний', desc: 'Карта эпохи: завоевания. Глобально повышает шансы завоевательных карт и агрессивных черт.', kind: 'age', age: 'conquest' },
  { id: 'age_division', name: 'Age of Division', ru: 'Эпоха разделения', desc: 'Карта эпохи: расколы, катастрофы и черта «Раскольник» выпадают чаще.', kind: 'age', age: 'division' },
  { id: 'age_unity', name: 'Age of Unity', ru: 'Эпоха единства', desc: 'Карта эпохи: унии, религии и черта «Объединитель» выпадают чаще.', kind: 'age', age: 'unity' },
  { id: 'age_faith', name: 'Age of Faith', ru: 'Эпоха веры', desc: 'Карта эпохи: религии, догматы и ереси выпадают чаще.', kind: 'age', age: 'faith' },
  { id: 'age_discovery', name: 'Age of Discovery', ru: 'Эпоха открытий', desc: 'Карта эпохи: технологии, морские экспедиции и колонии выпадают чаще.', kind: 'age', age: 'discovery' },
  { id: 'age_empire', name: 'Age of Empires', ru: 'Эпоха империй', desc: 'Карта эпохи: империи, чудеса и дань выпадают чаще.', kind: 'age', age: 'empire' },
  { id: 'council_of_sages', name: 'Council of Sages', ru: 'Совет мудрецов', desc: 'Вытяните три карты и выберите одну — остальные сгорят.', kind: 'council' },
  { id: 'harvest_festival', name: 'Harvest Festival', ru: 'Праздник урожая', desc: 'Если с прошлого хода нация освоила хотя бы 20 новых клеток, следующий запас кисти вырастет на 15%.', kind: 'harvest_festival' },
  { id: 'great_discovery', name: 'Great Discovery', ru: 'Великое открытие', desc: 'Выберите одно из трёх открытий и получите его сразу, не тратя культуру.', kind: 'great_discovery' },
  { id: 'wonder', name: 'Wonder of the World', ru: 'Чудо света', desc: 'Постройте одно из свободных чудес света на своей территории.', kind: 'wonder' },
  { id: 'naval_expedition', name: 'Naval Expedition', ru: 'Морская экспедиция', desc: 'С «Мореходством»: укажите берег за водой и основайте заморский плацдарм.', kind: 'naval_expedition' },
  { id: 'imperial', name: 'Proclaim Empire', ru: 'Провозглашение империи', desc: 'Нация с большой площадью получает титул Империи: +10% к запасу кисти навсегда, но расколы и катастрофы станут чаще.', kind: 'imperial' },
  { id: 'great_migration', name: 'Great Migration', ru: 'Переселение народов', desc: 'Две фазы: сотрите часть своей земли, затем нарисуйте её в новом месте.', kind: 'great_migration' },
  { id: 'reformation', name: 'Reformation', ru: 'Реформация', desc: 'Отделите от религии нации ересь — новую веру с родственным цветом.', kind: 'reformation' },
  { id: 'crusade', name: 'Crusade', ru: 'Крестовый поход', desc: 'Обратите до трёх соседних наций в свою веру; каждая цель повышает риск катастрофы для инициатора.', kind: 'crusade' },
  { id: 'plague', name: 'Plague', ru: 'Чума', desc: 'Укажите очаг эпидемии: она расползётся по границам и торговым путям.', kind: 'plague' },
  { id: 'golden_age', name: 'Golden Age', ru: 'Золотой век', desc: 'Личная эпоха нации на 3 хода: +25% к запасу кисти и дешевле развитие своей земли.', kind: 'golden_age' },
  { id: 'tribute', name: 'Tribute', ru: 'Дань', desc: 'Сосед отдаёт часть будущего запаса кисти. Если откажется — на его границе начнётся смута.', kind: 'tribute' },
  { id: 'border_pact', name: 'Border Pact', ru: 'Пакт о границах', desc: 'Договор с соседом на 4 хода: кисть обоих не может стирать территорию друг друга.', kind: 'border_pact' },
  { id: 'intrigue', name: 'Intrigue', ru: 'Интрига', desc: 'Заговор против соседа: спровоцируйте раскол на его краю. При провале пострадает инициатор.', kind: 'intrigue' },
  { id: 'royal_marriage', name: 'Royal Marriage', ru: 'Королевский брак', desc: 'Династический союз с соседом: шанс унии между нациями растёт.', kind: 'royal_marriage' },
  { id: 'secularization', name: 'Secularization', ru: 'Секуляризация', desc: 'Нация становится светской: теряет религию, получает культуру и защиту от чужого обращения на 3 хода.', kind: 'secularization' },
  { id: 'heir', name: 'Heir', ru: 'Наследник', desc: 'Назначить наследника: при следующей смене правителя он сохранит династию и одну черту предыдущего. Живого правителя карта не меняет.', kind: 'heir' },
  { id: 'unrest', name: 'Unrest', ru: 'Смута', desc: 'Окраины нации теряют часть территории в пользу ничейной земли.', kind: 'unrest' },
  { id: 'annex_tribe', name: 'Annex Tribe', ru: 'Присоединение племени', desc: 'Мирно присоедините соседнее племя к выбранной нации.', kind: 'annex_tribe' },
  { id: 'grand_construction', name: 'Grand Construction', ru: 'Великая стройка', desc: 'Проложите дорогу между двумя своими областями: культура и приправы за каждый узел.', kind: 'grand_construction' },
  { id: 'raid', name: 'Raid', ru: 'Набег', desc: 'Быстрый захват небольшого участка у соседа в обход фортов, но с риском катастрофы.', kind: 'raid' },
  { id: 'tolerance_edict', name: 'Edict of Tolerance', ru: 'Указ о веротерпимости', desc: 'Свобода веры на 3 хода: все религии на земле дают культуру, чужое обращение не действует.', kind: 'tolerance_edict' },
  { id: 'joker', name: 'Wild Card', ru: 'Дикая карта', desc: 'Сыграйте любую карту колоды по выбору.', kind: 'joker' },
];

// Снятые с колоды карты (задача 13: «Новый лидер» больше не выпадает; смена правителя происходит
// сама по возрасту). Определение оставлено только для совместимости со старыми сохранениями.
export const RETIRED_CARDS = [
  { id: 'new_leader', name: 'New Leader', ru: 'Новый лидер', desc: 'Смените лидера выбранной нации и сгенерируйте его черты.', kind: 'new_leader' },
];

export const CARD_MAP = Object.fromEntries([...CARDS, ...RETIRED_CARDS].map(c => [c.id, c]));

export const MAP_MODES = [
  { id: 'political', name: 'Political Mode', ru: 'Политическая', color: '#e05a5a' },
  { id: 'origin', name: 'Origin Mode', ru: 'Происхождения', color: '#b07be0' },
  { id: 'faith', name: 'Faith Mode', ru: 'Религии', color: '#5aa7e0' },
  { id: 'fort', name: 'Fort Mode', ru: 'Форты', color: '#e0a13a' },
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
  'Факт: происхождение нации — или своё, или от страны, от которой она откололась.',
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

// ---- Приоритет B (п. 14, 24): пулы имён по языкам названий (anglo/latin/slavic/eastern).
export const LEADER_NAMES_BY_LANG = {
  anglo: ['Aldric', 'Baldwin', 'Cedric', 'Edmund', 'Godwin', 'Hilda', 'Ivar', 'Leofric', 'Matilda', 'Osric', 'Rowena', 'Sigurd', 'Thea', 'Ulric', 'Wulfgar', 'Eadric', 'Aethelred', 'Gisela', 'Harald', 'Ingrid', 'Edwin', 'Ethel', 'Harold', 'Alfred', 'Beorn', 'Cynewulf'],
  latin: ['Valeria', 'Cyrus', 'Daria', 'Gaius', 'Aurelius', 'Claudia', 'Flavius', 'Julia', 'Marcus', 'Octavia', 'Sextus', 'Tullia', 'Livia', 'Cornelius', 'Agrippa', 'Faustus', 'Helena', 'Justinian', 'Lucia', 'Maximus'],
  slavic: ['Olga', 'Pavel', 'Rurik', 'Svetlana', 'Viktor', 'Yaroslav', 'Zbigniew', 'Jadwiga', 'Bogdan', 'Miroslava', 'Vladimir', 'Zora', 'Kazimir', 'Ludmila', 'Ratimir', 'Svyatopolk', 'Vseslav', 'Dobrynya', 'Yelena', 'Stanislav'],
  eastern: ['Amir', 'Batu', 'Chandragupta', 'Darius', 'Enlil', 'Farah', 'Hattusili', 'Ishme', 'Ashur', 'Zarina', 'Rustam', 'Timur', 'Nadir', 'Shirin', 'Arslan', 'Gulnar', 'Bahram', 'Karim', 'Leila', 'Mehmed'],
};
export const DYNASTY_NAMES_BY_LANG = {
  anglo: ['Aldricson', 'Ashford', 'Blackwood', 'Cedric', 'Dunmore', 'Eastwick', 'Fairfax', 'Godwin', 'Harrow', 'Irving', 'Kenrick', 'Langley', 'Moorland', 'Norwood', 'Osric', 'Pembroke', 'Ravensworth', 'Stafford', 'Thornfield', 'Wexley'],
  latin: ['Aurelius', 'Brutus', 'Cassius', 'Cornelius', 'Dominus', 'Fabius', 'Gratius', 'Julius', 'Livius', 'Manlius', 'Octavius', 'Plinius', 'Quintus', 'Sextus', 'Tullius', 'Valerius', 'Vergilius', 'Aemilius', 'Horatius', 'Marcellus'],
  slavic: ['Bogdanov', 'Chernov', 'Dobrynin', 'Gromov', 'Ivanov', 'Kazimir', 'Lebedev', 'Miroslav', 'Novikov', 'Orlov', 'Pavlov', 'Ratimir', 'Sokolov', 'Stanislav', 'Tverskoy', 'Vladimirov', 'Volkov', 'Yaroslav', 'Zorin', 'Zverev'],
  eastern: ['Abbas', 'Bahram', 'Darius', 'Farah', 'Gulnar', 'Hakim', 'Iskander', 'Karim', 'Mansur', 'Nadir', 'Osman', 'Rashid', 'Rustam', 'Salim', 'Shirin', 'Suleiman', 'Tamerlane', 'Timur', 'Yusuf', 'Zarina'],
};
export const FAITH_PARTS_BY_LANG = {
  anglo: [['Order of', 'Church of', 'Way of', 'Light of'], ['the Sun', 'the Flame', 'the Dawn', 'the Storm', 'the Deep']],
  latin: [['Cultus', 'Ordo', 'Ecclesia', 'Via'], ['Solis', 'Ignis', 'Lucis', 'Caeli', 'Maris']],
  slavic: [['Орден', 'Церковь', 'Путь', 'Братство'], ['Солнца', 'Пламени', 'Зари', 'Грозы', 'Глубин']],
  eastern: [['Sect of', 'Path of', 'Circle of', 'House of'], ['the Moon', 'the Stars', 'the River', 'the Mountain', 'the Wind']],
};
export const MARKER_NAMES_BY_LANG = {
  anglo: ['Camp', 'Ford', 'Watch', 'Crossing', 'Hollow', 'Mill', 'Bar', 'Pike'],
  latin: ['Castra', 'Portus', 'Fons', 'Via', 'Turris', 'Vallis', 'Pons', 'Arx'],
  slavic: ['Стан', 'Брод', 'Городище', 'Курган', 'Пристань', 'Межа', 'Острог', 'Яр'],
  eastern: ['Caravanserai', 'Serai', 'Well', 'Gate', 'Oasis', 'Ribat', 'Bazaar', 'Kala'],
};
export const MIGRATION_CARD = {
  id: 'migration', name: 'Migration', ru: 'Миграция',
  desc: 'Кочевое племя: сначала зажмите ЛКМ и сотрите часть своей территории, затем отпустите кнопку и нарисуйте территорию в новом месте.',
  kind: 'migration',
};
