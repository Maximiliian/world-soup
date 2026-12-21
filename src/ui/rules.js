// Книга правил (п. 103): глоссарий игры с поиском и иллюстрациями-схемами.
// Справка горячих клавиш (п. 92) и страница «Что нового» (п. 150).
import { h, openModal, toast } from './dom.js';
import { openCreditsModal } from './credits.js';
import { T } from '../config/strings.js';
import * as content from '../config/content.js';
const APP_VERSION = content.APP_VERSION;
const WHATS_NEW = content.WHATS_NEW;

const ICONS = {
  brush: ['🖌️', '#e7d9a8'], card: ['🎴', '#d9c7ee'], epoch: ['⏳', '#c9e4f5'], trait: ['♛', '#ffe2a6'],
  origin: ['⑂', '#d6eadb'], faith: ['☥', '#f5d3d0'], union: ['⚭', '#d6eadb'], split: ['⑂', '#f5d3d0'],
  disaster: ['☄', '#ffd9b8'], fort: ['🏰', '#e2e2e2'], marker: ['⚑', '#d9e9c4'], book: ['📜', '#e7d9a8'],
  cuisine: ['🍲', '#ffe2a6'], atlas: ['🗺️', '#c9e4f5'], misc: ['✦', '#e2e2e2'],
};

export const RULES_ARTICLES = [
  { id: 'draw', cat: 'Основы', icon: 'brush', title: 'Запас кисти (Draw Power)', text: 'Запас кисти — бюджет хода на рисование территории. Каждая клетка новой земли стоит часть запаса: своя земля бесплатна, чужая дороже, а форты ещё сильнее удорожают захват. Когда запас кончился, нажмите «Завершить карту» в карточке хода.' },
  { id: 'turn', cat: 'Основы', icon: 'card', title: 'Карта хода и цикл партии', text: 'Каждый ход вы получаете карту из колоды. Разыграйте её — и нарисуйте то, что она просит: расширить страну, расколоть её, объединить с соседом, основать религию. После действия завершите карту кнопкой «Завершить карту» (она в том же слоте карточки хода, что и «Разыграть карту»; отдельной кнопки «Завершить ход» нет); если передумали — «Отмена» вернёт состояние до карты.' },
  { id: 'deck', cat: 'Основы', icon: 'card', title: 'Колода и веса', text: 'Вероятность каждой карты и черты задаётся ползунком в настройках (0 — отключить). Ноль по всем картам оставит вас со свободным рисованием. Карты эпох меняют веса на несколько ходов.' },
  { id: 'freedraw', cat: 'Основы', icon: 'brush', title: 'Свободное рисование', text: 'Бесконечное рисование без карт и запаса кисти: включается в «Настройках» → «Интерфейс» → «Быстрые действия» (кнопка «Свободное рисование»; там же кнопка «Меню игры»). Удобно для дорисовывания мира и творческих экспериментов; выключите — и колода вернётся.' },
  { id: 'epoch', cat: 'Ход', icon: 'epoch', title: 'Эпоха', text: 'Эпоха — временный «режим огня»: завоеваний, разделения, единства и другие. Пока она активна, одни карты и черты выпадают чаще, другие реже. Завершить её можно досрочно кнопкой «Завершить эпоху»; по итогам показывается сводка.' },
  { id: 'trait', cat: 'Нации', icon: 'trait', title: 'Черта лидера', text: 'У каждого лидера одна черта, которая меняет цену рисования, запас кисти или веса карт. Например, Завоеватель дешевле захватывает чужую землю, а Раскольник усиливает карты раскола. Сменился лидер — сменилась и черта (наследник сохраняет черту предыдущего правителя).' },
  { id: 'succession', cat: 'Нации', icon: 'trait', title: 'Правители: возраст, смерть и наследник', text: 'Один ход — один год. Правитель взрослеет и стареет; с возрастом растёт вероятность смерти, а в предельном возрасте он умирает гарантированно. Когда правитель умирает, преемник вступает в том же завершении хода — обычно из того же дома и региона; смерть и нового правителя записывает летопись. Карта «Наследник» заранее назначает преемника: он сохранит династию и одну черту предыдущего, а живой правитель при назначении не меняется (назначить можно повторно). Возраст, годы правления и наследник видны в инспекторе нации.' },
  { id: 'origin', cat: 'Нации', icon: 'origin', title: 'Происхождение', text: 'Происхождение — «родословная» нации: своё (основана сама) или от страны-родителя (выделилась расколом). Цепочка наследуется до корня: персы → османы → Месопотамия от персов. В режиме «Происхождения» карта красится по этому признаку.' },
  { id: 'faith', cat: 'Нации', icon: 'faith', title: 'Религия', text: 'Нация может основать религию, принять чужую или распространить свою на соседей. Религия отражается на карте в режиме «Религии», влияет на черты лидеров и события летописи. В мире действует настраиваемый лимит религий.' },
  { id: 'capital', cat: 'Нации', icon: 'fort', title: 'Столица', text: 'Столица — сердце нации: отмечает её на карте и в оверлее «Чудеса и столицы». Назначается из инспектора нации кнопкой «Столица» или при основании форта.' },
  { id: 'union', cat: 'Действия', icon: 'union', title: 'Уния и аннексия', text: 'Уния — мирное объединение: одна нация входит в состав другой, не исчезая как история, а становясь частью большего мира. Чаще выпадает у Объединителя и в эпоху единства.' },
  { id: 'split', cat: 'Действия', icon: 'split', title: 'Раскол', text: 'Раскол выделяет из нации новую: закрасьте часть её территории, и на этих клетках родится новая страна. Раскольник запускает серию случайных расколов. Мёртвую нацию можно возродить через раскол.' },
  { id: 'disaster', cat: 'Действия', icon: 'disaster', title: 'Катастрофа', text: 'Катастрофа стирает часть клеток нации со случайным разбросом. Размер задаётся в настройках («минимум/максимум»). Катастрофы реже у Миротворца и в «Спокойном супе».' },
  { id: 'migration', cat: 'Действия', icon: 'origin', title: 'Миграция (переселение)', text: 'У кочевых племён вместо расширения может выпасть переселение: две фазы — сначала сотрите часть своей земли, затем нарисуйте её в новом месте. Шанс переселения настраивается.' },
  { id: 'fort', cat: 'Карта', icon: 'fort', title: 'Форт и его радиус', text: 'Форт защищает территорию вокруг себя и повышает цену захвата чужих клеток. Радиус задаётся в настройках и виден в режиме «Форты». При захвате клетки форт может разрушиться.' },
  { id: 'marker', cat: 'Карта', icon: 'marker', title: 'Маркеры', text: 'Маркеры — небольшие метки на карте: лагерь, порт, храм, рынок, руины и другие. У маркера есть иконка и цвет; названия маркеров можно скрыть или показать в настройках.' },
  { id: 'notes', cat: 'История', icon: 'book', title: 'Заметки и шаблоны', text: 'У наций, происхождений, религий, фортов и маркеров есть заметки. Кнопка «Шаблон» вставит структуру «Основана… / Правители… / Войны… / Наследие…», а «Экспортировать все заметки» выгрузит их в Markdown. Заметки сохраняются вместе с партией.' },
  { id: 'chronicle', cat: 'История', icon: 'book', title: 'Летопись мира', text: 'Летопись — история партии: основание и гибель наций, унии, расколы, религии, лидеры, катастрофы и эпохи. Её можно фильтровать по типу, нации, эпохе и искать по тексту; клик по событию показывает место на карте. Экспорт — «Свиток HTML» или Markdown.' },
  { id: 'timemachine', cat: 'История', icon: 'epoch', title: 'Машина времени', text: 'Летопись хранит снимки мира по ходам: ползунок в окне летописи позволяет «отмотать» мир к прошлому ходу, чтобы посмотреть, как всё было, или ответвиться от него.' },
  { id: 'cuisine', cat: 'Настройки', icon: 'cuisine', title: 'Рецепты супа и «Случайный суп»', text: 'Готовые наборы весов: «Классический», «Спокойный», «Острый», «Эпоха веры», «Первобытный». «Случайный суп» перемешивает все ползунки и показывает «рецепт дня»; «Вернуть по умолчанию» сбрасывает веса карт, черт и правил.' },
  { id: 'atlas', cat: 'Карта', icon: 'atlas', title: 'Стили карты, тема и оверлеи', text: 'Пять стилей карты — «Атлас», «Пергамент», «Ночь», «Политическая», «Гравюра»; тёмная тема интерфейса включается автоматически по настройке системы или вручную. Оверлеи-кальки (биомы, приправы, торговые пути, чудеса, болезни) включаются поверх любого режима карты.' },
  { id: 'minimap', cat: 'Карта', icon: 'atlas', title: 'Мини-карта', text: 'Мини-карта в углу показывает весь мир и рамку текущего вида. Клик по ней переносит камеру в нужное место; её можно скрыть в настройках.' },
  { id: 'hotkeys', cat: 'Управление', icon: 'misc', title: 'Горячие клавиши', text: 'N — случайная нация, T — летопись, E — завершить эпоху, M — режим карты, F — центрировать на выбранной нации, Ctrl+Z — отмена карты, ? — эта справка. Пробел+ЛКМ — панорама, [ и ] — кисть.' },
  { id: 'sprites', cat: 'Управление', icon: 'misc', title: 'Пресеты и прогресс', text: 'Профиль летописца собирает статистику партий, медали, альбом встреченных имён, музей завершённых миров и «Спринт дня» — общую карту дня. Всё это необязательная полка, а не условие победы: мир остаётся песочницей.' },
  { id: 'tips', cat: 'Основы', icon: 'misc', title: 'Мир — песочница', text: 'В World Soup нет обязательной победы и поражения. Вы сами решаете, когда история закончена; главный результат партии — летопись, которой можно поделиться. Любую механику можно выключить в настройках.' },
];

export const HOTKEYS = [
  ['N', 'Случайная существующая нация'],
  ['T', 'Летопись мира'],
  ['E', 'Завершить текущую эпоху'],
  ['Ctrl+Z', 'Отменить разыгранную карту (если доступно)'],
  ['M', 'Сменить режим карты (страны → происхождения → религии → форты)'],
  ['F', 'Центрировать камеру на выбранной нации'],
  ['?', 'Эта справка по клавишам'],
  ['Esc', 'Закрыть окно / отменить действие'],
  ['Пробел + ЛКМ', 'Панорамирование карты'],
  ['[ и ]', 'Уменьшить / увеличить кисть'],
  ['Ctrl + колесо', 'Размер кисти'],
  ['Двойной тап', 'Сбросить приближение (телефон)'],
];

export function openHotkeysModal() {
  const body = h('div', { class: 'hotkeys-box' });
  body.appendChild(h('p', { class: 'small muted', text: 'Клавиши работают, когда вы не печатаете в поле ввода и не открыта модалка-диалог.' }));
  const table = h('table', { class: 'lb hotkeys-table' });
  const tb = h('tbody');
  for (const [k, d] of HOTKEYS) tb.appendChild(h('tr', {}, h('td', {}, h('kbd', { text: k })), h('td', { text: d })));
  table.appendChild(tb);
  body.appendChild(table);
  return openModal({ title: '⌨️ Горячие клавиши', body, buttons: [{ label: 'Закрыть', class: 'btn-primary', onClick: () => true }] });
}

export function openRulesModal(initialQ = '') {
  const body = h('div', { class: 'rules-box' });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Поиск по книге правил...', autocomplete: 'off', value: initialQ || '' });
  const list = h('div', { class: 'rules-list' });
  const cats = [...new Set(RULES_ARTICLES.map(a => a.cat))];
  const render = () => {
    const q = search.value.trim().toLowerCase();
    list.innerHTML = '';
    const items = RULES_ARTICLES.filter(a => !q || a.title.toLowerCase().includes(q) || a.text.toLowerCase().includes(q) || a.cat.toLowerCase().includes(q));
    if (!items.length) { list.appendChild(h('div', { class: 'empty-list', text: 'Статья не найдена. Попробуйте «кисть», «летопись», «эпоха», «религия».' })); return; }
    for (const cat of cats) {
      const group = items.filter(a => a.cat === cat);
      if (!group.length) continue;
      list.appendChild(h('div', { class: 'section-title', text: cat }));
      for (const a of group) {
        const [ico, bg] = ICONS[a.icon] || ICONS.misc;
        const art = h('span', { class: 'rules-ico', style: { background: bg }, 'aria-hidden': 'true', text: ico });
        const det = h('details', { class: 'rules-article', open: q ? true : undefined },
          h('summary', {}, art, h('span', { class: 'rules-title', text: a.title })),
          h('div', { class: 'rules-text', text: a.text }));
        list.appendChild(det);
      }
    }
  };
  search.addEventListener('input', render);
  render();
  body.append(search, list);
  const modal = openModal({
    title: '📖 Книга правил', body, wide: true,
    buttons: [
      { label: 'Горячие клавиши', onClick: () => { setTimeout(() => openHotkeysModal(), 30); return false; } },
      { label: T.tips.creditsBtn, onClick: () => { setTimeout(() => openCreditsModal(), 30); return false; } },
      { label: 'Закрыть', class: 'btn-primary', onClick: () => true },
    ],
  });
  setTimeout(() => { try { search.focus(); } catch { /* ignore */ } }, 30);
  return modal;
}

// ------------------------------------------------------------ «Что нового» (п. 150)
export const CURRENT_VERSION = (APP_VERSION || '1.2.0');
export function whatsNewItems() {
  return (Array.isArray(WHATS_NEW) && WHATS_NEW.length) ? WHATS_NEW : [
    { text: 'Летопись мира: история партии, фильтры, экспорт «Свиток HTML» и машина времени.' },
    { text: 'Гербы наций с девизами — в инспекторе, списках, рейтинге и у подписей на карте.' },
    { text: '«Рецепты супа» и «Случайный суп» в настройках.' },
    { text: 'Тёмная тема и пять стилей карты, мини-карта, оверлеи-кальки.' },
    { text: 'Горячие клавиши (?) и «Книга правил».' },
    { text: 'Профиль летописца, медали, альбом, музей миров и «Спринт дня».' },
  ];
}

export function openWhatsNewModal(game, { onDismiss } = {}) {
  const body = h('div', { class: 'whatsnew-box' });
  body.appendChild(h('div', { class: 'small muted', text: `Версия ${CURRENT_VERSION}` }));
  const ul = h('ul', { class: 'whatsnew-list' });
  for (const it of whatsNewItems()) ul.appendChild(h('li', { text: typeof it === 'string' ? it : it.text }));
  body.appendChild(ul);
  const seenKey = CURRENT_VERSION;
  const dontShow = h('input', { type: 'checkbox', checked: !!(game && game.settings && game.settings.ui && game.settings.ui.whatsNewDontShow) });
  const lbl = h('label', { class: 'check' }, dontShow, ' Больше не показывать');
  body.appendChild(lbl);
  const modal = openModal({
    title: '✨ Что нового', body,
    buttons: [{
      label: 'Понятно', class: 'btn-primary', onClick: () => {
        try {
          const s = game && game.settings;
          if (s) {
            s.ui = s.ui || {};
            s.ui.whatsNewSeen = seenKey;
            s.ui.whatsNewDontShow = !!dontShow.checked;
            game.applySettings?.();
          }
        } catch { /* ignore */ }
        if (onDismiss) onDismiss();
        return true;
      },
    }],
    onClose: () => { if (onDismiss) onDismiss(); },
  });
  return modal;
}
// Показывать страницу «Что нового» один раз после обновления версии.
export function maybeShowWhatsNew(game) {
  try {
    const s = game && game.settings;
    if (!s) return;
    s.ui = s.ui || {};
    if (s.ui.whatsNewDontShow) return;
    if (s.ui.whatsNewSeen === CURRENT_VERSION) return;
    if (game._whatsNewShown) return;
    game._whatsNewShown = true;
    setTimeout(() => {
      // Только когда реально открыто главное меню (при старте сразу в игру #menu скрыт — не перехватываем тапы)
      const menu = document.getElementById('menu');
      if (!menu || menu.classList.contains('hidden')) { game._whatsNewShown = false; return; }
      // Не поверх другой модалки/диалога: отложим до следующего refreshUI, когда меню будет свободно.
      if (document.querySelector('.modal-backdrop')) { game._whatsNewShown = false; return; }
      openWhatsNewModal(game);
    }, 900);
  } catch { /* ignore */ }
}
export { toast };
