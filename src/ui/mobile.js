// Мобильная оболочка: нижний док с действиями, шторка «Меню», сворачиваемый инспектор и перенос HUD-элементов.
// Десктопный интерфейс не меняется: вся перестройка происходит только при мобильной раскладке
// (грубый указатель / сенсорный экран или узкое окно <= 760px).
import { $, h, setToastLimit } from './dom.js';

// Переключатели «Названия/Границы» (#overlay-toggles) переехали в «Настройки» — в мобильной шторке их больше нет.
const MOVE_SELECTORS = [
  ['#nation-quick', 'nation'],
  ['#mode-switch', 'modes'],
  ['#side-buttons', 'panels'],
];

export function setupMobile(game) {
  const app = $('#app');
  const dock = $('#mobile-dock');
  const sheet = $('#mobile-sheet');
  const backdrop = $('#sheet-backdrop');
  const sheetBody = $('#sheet-body');
  const mPlay = $('#m-play');
  const mRefresh = $('#m-refresh');
  // Старая отдельная кнопка «Завершить ход» больше не используется: её роль играет основная #m-play
  // («Разыграть карту» → «Завершить карту»). Элемент может отсутствовать в разметке — все обращения через ?.
  const mEnd = $('#m-end');
  const mCancel = $('#m-cancel');
  const mMore = $('#m-more');
  const mBrush = $('#m-brush');
  const mBrushRange = $('#m-brush-range');
  const mBrushVal = $('#m-brush-val');
  const mBrushDec = $('#m-brush-dec');
  const mBrushInc = $('#m-brush-inc');
  const mInside = $('#m-inside');
  const sheetClose = $('#sheet-close');
  const mMainMenu = $('#m-main-menu');
  // Клон «Случайной нации» рядом с «Разыграть карту» (оригинал #btn-random-nation живёт в #turn-actions,
  // который в мобильной раскладке скрыт). Клик переадресуется оригиналу, видимость — в sync().
  const mRandom = h('button', {
    id: 'm-random', class: 'btn hidden', type: 'button',
    title: 'Случайная существующая нация', text: 'Случайная нация',
  });
  // Порядок кнопок дока (слева направо): «Случайная», «Другая», «Отмена», затем основная
  // «Разыграть / Завершить карту» (primary, m-grow) и «☰ Меню». Переставляем в DOM один раз при старте.
  if (mPlay && mPlay.parentNode) {
    const row = mPlay.parentNode;
    const anchor = mMore && mMore.parentNode === row ? mMore : null;
    for (const btn of [mRandom, mRefresh, mCancel, mPlay]) {
      if (btn && btn.parentNode !== row) row.insertBefore(btn, anchor);
    }
    for (const btn of [mRandom, mRefresh, mCancel, mPlay]) {
      if (btn) row.insertBefore(btn, anchor);
    }
    // Старая #m-end остаётся в разметке скрытой (тесты/скрипты могут на неё ссылаться), но никогда не показывается.
    if (mEnd) mEnd.classList.add('hidden');
  }

  const state = {
    active: false,
    sheetOpen: false,
    inspOpen: false,
    moved: [],
    raf: 0,
    worldRef: null,
    cardKey: '',
  };

  function coarsePointer() {
    try { return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); } catch { return false; }
  }
  function shouldBeMobile() {
    return coarsePointer() || window.innerWidth <= 760;
  }
  // Короткие подписи кнопок нижнего дока: на 360px четыре полных подписи не влезают в один ряд.
  // Полный текст остаётся в aria-label (и в title), так что смысл кнопки не теряется.
  const SHORT_LABELS = {
    'Разыграть карту': 'Разыграть',
    'Случайная нация': 'Случайная',
    'Другая карта': 'Другая',
    'Завершить ход': 'Завершить',
    'Завершить карту': 'Завершить',
    'Завершить досрочно': 'Завершить',
  };
  function setDockLabel(btn, full) {
    if (!btn) return;
    const text = full || '';
    btn.textContent = SHORT_LABELS[text] || text;
    btn.setAttribute('aria-label', text);
  }
  function inGame() {
    return !!(game.world && game.el && game.el.menu && game.el.menu.classList.contains('hidden'));
  }

  // ------------------------------------------------------------ move DOM in/out of sheet
  function moveToSheet() {
    if (state.moved.length) return;
    for (const [sel, slot] of MOVE_SELECTORS) {
      const el = $(sel);
      const target = sheetBody && sheetBody.querySelector(`.sheet-slot[data-slot="${slot}"]`);
      // Если элемента или слота нет (разметка поменялась) — просто пропускаем, не падая.
      if (!el || !target) continue;
      state.moved.push({ el, parent: el.parentNode, next: el.nextSibling });
      target.appendChild(el);
    }
  }
  // Советник («Что дальше?» и «Квест новичка» создаются в extras.js позже setupMobile): на телефоне
  // эти плавающие панели перекрывали карту, док и инспектор — переносим их в отдельную секцию шторки.
  const ADVICE_IDS = ['#what-next', '#quest-panel'];
  function ensureAdviceSlot() {
    if (!sheetBody) return null;
    let sec = sheetBody.querySelector('.sheet-advice');
    if (!sec) {
      // Свёрнутая секция: в развёрнутом виде подсказка + квест занимают больше экрана, чем вся остальная шторка.
      sec = h('details', { class: 'sheet-sec sheet-advice' },
        h('summary', { class: 'sheet-cap sheet-advice-sum', text: 'Советник · что дальше и квест новичка' }),
        h('div', { class: 'sheet-slot sheet-advice-slot' }));
      const end = sheetBody.querySelector('[data-slot="menu-end"]');
      const endSec = end ? end.closest('.sheet-sec') : null;
      if (endSec && endSec.parentNode === sheetBody) sheetBody.insertBefore(sec, endSec);
      else sheetBody.appendChild(sec);
    }
    return sec.querySelector('.sheet-advice-slot');
  }
  function moveAdvice() {
    if (!state.active || !sheetBody) return;
    for (const sel of ADVICE_IDS) {
      const el = document.querySelector(sel);
      if (!el || sheetBody.contains(el)) continue;
      state.moved.push({ el, parent: el.parentNode, next: el.nextSibling });
      ensureAdviceSlot()?.appendChild(el);
    }
    // плавающие панели вне шторки на телефоне не нужны (на случай, если появились после переноса)
    const movedIn = state.moved.filter(m => m.el.isConnected && sheetBody.contains(m.el));
    if (movedIn.length) {
      const slot = ensureAdviceSlot();
      const sec = slot?.parentNode;
      if (sec) sec.classList.remove('hidden');
      // точка-индикатор на свёрнутой секции, если внутри есть активная подсказка
      const anyVisible = movedIn.some(m => !m.el.classList.contains('hidden'));
      sec?.classList.toggle('has-new', anyVisible);
    } else {
      const sec = sheetBody.querySelector('.sheet-advice');
      if (sec) sec.classList.add('hidden');
    }
  }

  function restoreFromSheet() {
    for (const m of state.moved.slice().reverse()) {
      if (!m.parent) continue;
      if (m.next && m.next.parentNode === m.parent) m.parent.insertBefore(m.el, m.next);
      else m.parent.appendChild(m.el);
    }
    state.moved = [];
    sheetBody?.querySelector('.sheet-advice')?.classList.add('hidden');
    sheetBody?.querySelectorAll('.sheet-sec.hidden').forEach(s => s.classList.remove('hidden'));
  }

  // ------------------------------------------------------------ sheet
  function openSheet() {
    if (!state.active || !inGame() || !sheet) return;
    moveAdvice();
    state.sheetOpen = true;
    sheet.classList.remove('hidden');
    backdrop?.classList.remove('hidden');
    app?.classList.add('sheet-open');
    mMore?.classList.add('active');
  }
  function closeSheet() {
    state.sheetOpen = false;
    sheet?.classList.add('hidden');
    backdrop?.classList.add('hidden');
    app?.classList.remove('sheet-open');
    mMore?.classList.remove('active');
  }

  // ------------------------------------------------------------ inspector (collapsible bottom bar)
  function applyInspector() {
    const root = document.getElementById('inspector');
    if (!root) return;
    if (!state.active) {
      root.classList.remove('m-collapsed', 'm-no-header', 'm-hidden');
      app?.classList.remove('insp-open');
      return;
    }
    const show = inGame() && !!game.world;
    const hasHeader = !!root.querySelector('h2');
    // Без заголовка (пустой инспектор) сворачивать нечего — показываем подсказку целиком
    const collapsed = hasHeader && !state.inspOpen;
    root.classList.toggle('m-hidden', !show);
    root.classList.toggle('m-no-header', !hasHeader);
    root.classList.toggle('m-collapsed', collapsed);
    app?.classList.toggle('insp-open', show && hasHeader && state.inspOpen);
    updateMetrics();
  }
  function toggleInspector(force = null) {
    const root = document.getElementById('inspector');
    if (!root) return;
    const hasHeader = !!root.querySelector('h2');
    if (!hasHeader) return;
    state.inspOpen = force == null ? !state.inspOpen : !!force;
    applyInspector();
    for (const b of root.querySelectorAll('.insp-toggle')) b.textContent = state.inspOpen ? '▾' : '▴';
  }
  function onInspectorRendered() {
    if (!state.active) return;
    const root = document.getElementById('inspector');
    if (!root) return;
    const head = root.querySelector('h2');
    if (head && !head.querySelector('.insp-toggle')) {
      const btn = h('button', {
        class: 'btn btn-ghost btn-sm insp-toggle', type: 'button', title: 'Развернуть или свернуть',
        'aria-label': 'Развернуть или свернуть', text: state.inspOpen ? '▾' : '▴',
      });
      btn.addEventListener('click', (e) => { e.stopPropagation(); toggleInspector(); });
      head.insertBefore(btn, head.firstChild);
      head.addEventListener('click', (e) => {
        if (e.target.closest('button, input, select, textarea, a')) return;
        toggleInspector();
      });
    }
    applyInspector();
  }
  function resetInspector() {
    state.inspOpen = false;
    applyInspector();
  }

  // ------------------------------------------------------------ metrics / renderer margins
  function updateMetrics() {
    if (!state.active) return;
    const topbar = $('#topbar');
    const dock = $('#mobile-dock');
    const topH = topbar && !topbar.classList.contains('hidden') ? Math.round(topbar.getBoundingClientRect().bottom) : 0;
    const dockRect = dock && !dock.classList.contains('hidden') ? dock.getBoundingClientRect() : null;
    const dockH = dockRect ? Math.round(window.innerHeight - dockRect.top) : 0;
    // Высота видимой панели инспектора (для позиционирования подсказки над ней)
    const inspEl = document.getElementById('inspector');
    let inspH = 0;
    if (inspEl && !inspEl.classList.contains('hidden') && !inspEl.classList.contains('m-hidden')) {
      const rc = inspEl.getBoundingClientRect();
      if (rc.height > 0) inspH = Math.round(rc.height);
    }
    if (app) {
      app.style.setProperty('--m-top-h', Math.max(0, topH) + 'px');
      app.style.setProperty('--m-dock-h', Math.max(0, dockH) + 'px');
      app.style.setProperty('--m-insp-h', Math.max(0, inspH) + 'px');
    }
    const r = game.renderer;
    if (r && r.setFitMargin) {
      // В горизонтали док становится боковыми колонками: действия слева, кисть справа.
      const land = window.innerWidth > window.innerHeight;
      let left = 8, right = 8, bottom = (dockH || 60) + 6;
      if (land && dockRect) {
        // Левая колонка действий — это .m-row (сам #mobile-dock в ландшафте нулевой высоты и во всю ширину).
        const actionsRow = dock ? dock.querySelector('.m-row:not(#m-brush)') : null;
        const ar = actionsRow && actionsRow.getBoundingClientRect();
        left = ar && ar.width > 0 ? Math.max(8, Math.round(ar.right) + 4) : 116;
        const br = mBrush && !mBrush.classList.contains('hidden') ? mBrush.getBoundingClientRect() : null;
        right = br && br.width > 0 ? Math.max(8, Math.round(window.innerWidth - br.left) + 4) : 8;
        bottom = 8;
      }
      r.setFitMargin((topH || 40) + 6, bottom, left, right);
    }
  }

  function focusOnNation(w) {
    const sel = w && (w.selectedNation ? w.selectedNation() : null) || (w && w.nations && w.nations[w.selectedNationId]);
    let fx = null, fy = null;
    if (sel) {
      const gw = w.gridW; let sx = 0, sy = 0, cnt = 0;
      for (let i = 0; i < w.owner.length; i++) {
        if (w.owner[i] !== sel.id) continue;
        const gy = (i / gw) | 0, gx = i - gy * gw;
        sx += gx; sy += gy; cnt++;
      }
      if (cnt) { fx = (sx / cnt + 0.5) * w.cellW; fy = (sy / cnt + 0.5) * w.cellH; }
      else if (sel.lastCenter) { fx = sel.lastCenter.x; fy = sel.lastCenter.y; }
    }
    if (game.renderer && game.renderer.fitCoverHeight) game.renderer.fitCoverHeight(fx, fy);
  }

  // ------------------------------------------------------------ sync controls with game state
  function sync() {
    if (!state.active) return;
    const w = game.world;
    const show = inGame() && !!w;
    dock?.classList.toggle('hidden', !show);
    if (!show) { closeSheet(); }
    applyInspector();
    if (!show) return;
    moveAdvice();

    const e = game.el;
    const phase = w.turn.phase;
    const action = w.turn.action;

    // Новая карта — описание снова свёрнуто.
    const cardNameEl = document.getElementById('card-name');
    const cardKey = cardNameEl ? cardNameEl.textContent : '';
    if (cardKey !== state.cardKey) {
      state.cardKey = cardKey;
      const tb = document.getElementById('turn-box');
      if (tb) tb.classList.remove('expanded');
    }

    // 1) Главная кнопка — единая #m-play полностью отражает десктопную #btn-play-card:
    // «Разыграть карту» в offer → «Завершить карту» после розыгрыша (подпись, disabled, title).
    const playShown = !!(e.btnPlayCard && !e.btnPlayCard.classList.contains('hidden'));
    const playEnabled = playShown && !e.btnPlayCard.disabled;
    const playLabel = e.btnPlayCard ? (e.btnPlayCard.textContent || '').trim() : 'Разыграть карту';
    // Карта в offer, но нация не выбрана (например ?map=earth&quick=1): главная кнопка остаётся видимой,
    // но неактивной с пояснением; «Другая карта» в этом состоянии не показывается.
    const noNationOffer = playShown && !playEnabled && !w.isFirstDraw() && phase === 'offer';
    const playVisible = playShown && (playEnabled || w.isFirstDraw() || noNationOffer);
    if (mPlay) {
      mPlay.classList.toggle('hidden', !playVisible);
      mPlay.disabled = !playEnabled;
      setDockLabel(mPlay, noNationOffer ? 'Разыграть карту' : (playLabel || 'Разыграть карту'));
      mPlay.title = noNationOffer ? 'Сначала выберите или создайте нацию' : (e.btnPlayCard ? (e.btnPlayCard.title || '') : '');
      mPlay.classList.toggle('btn-primary', playEnabled);
      mPlay.classList.toggle('m-grow', playEnabled || !playShown);
    }

    // 1б) «Случайная нация» — только в игре и когда есть выбранная нация (в меню/без нации скрыта)
    const origRandom = document.getElementById('btn-random-nation');
    const selNation = w.selectedNation ? w.selectedNation() : null;
    const randomVisible = !!(
      origRandom && !origRandom.disabled && !origRandom.classList.contains('hidden') &&
      !(document.getElementById('turn-actions')?.classList.contains('hidden')) &&
      selNation && w.activeNationIds && w.activeNationIds.length
    );
    if (mRandom) {
      mRandom.classList.toggle('hidden', !randomVisible);
      mRandom.disabled = !randomVisible;
      setDockLabel(mRandom, origRandom && origRandom.textContent ? origRandom.textContent.trim() : 'Случайная нация');
      if (origRandom && origRandom.title) mRandom.title = origRandom.title;
    }

    // 2) Отдельной кнопки «Завершить ход» в доке больше нет: завершение хода теперь делает основная
    // #m-play («Завершить карту»). Старая #m-end всегда скрыта.
    if (mEnd) {
      mEnd.classList.add('hidden');
      mEnd.disabled = true;
    }

    // 3) «Другая карта» — только пока карта не разыграна (в активной фазе её заменяет «Отмена»)
    const refreshHidden = noNationOffer || !e.btnRefresh || !!(e.btnRefresh.disabled) || e.btnRefresh.classList.contains('hidden') || phase !== 'offer';
    if (mRefresh) {
      mRefresh.classList.toggle('hidden', refreshHidden);
      if (e.btnRefresh && e.btnRefresh.textContent) setDockLabel(mRefresh, e.btnRefresh.textContent.trim());
    }

    // 4) Отмена действия (аналог Esc / кнопки «Отмена» на ПК)
    const canCancel = !!(e.btnCancel && !e.btnCancel.classList.contains('hidden') && !e.btnCancel.disabled);
    if (mCancel) {
      mCancel.classList.toggle('hidden', !canCancel);
      const isFree = (w.freeDraw || phase === 'freedraw');
      mCancel.textContent = isFree ? 'Выйти' : 'Отмена';
      mCancel.title = isFree ? 'Выйти из свободного рисования' : 'Отменить карту и вернуть состояние до неё';
    }

    // 5) Кисть (видна только когда есть что рисовать)
    // Камеру при выборе нации тапом не трогаем: пользователь сам решает, когда приближать карту.
    // Начальный фокус — при входе в мир/смене размера, к другой нации — через flyToNation (случайная нация, списки).
    const sel = w.selectedNation();
    const drawish = !!sel && !!action && (phase === 'active' || phase === 'freedraw') &&
      ['expand', 'mark', 'erase'].includes(action.mode);
    const drawingNow = (phase === 'active' || phase === 'freedraw') && (w.isFirstDraw() || (!!action && ['expand', 'mark', 'erase', 'draw'].includes(action.mode)));
    app?.classList.toggle('m-drawing', !!drawingNow);
    document.documentElement.classList.toggle('m-drawing', !!drawingNow);
    if (mBrush) {
      mBrush.classList.toggle('hidden', !drawish);
      if (Number(mBrushRange.value) !== game.brushRadius) mBrushRange.value = String(game.brushRadius);
      mBrushVal.textContent = String(game.brushRadius);
      mInside.classList.toggle('active', !!game._touchInside);
      mInside.setAttribute('aria-pressed', game._touchInside ? 'true' : 'false');
    }

    updateMetrics();
  }
  function syncBrushOnly() {
    if (!state.active) return;
    if (mBrushRange && Number(mBrushRange.value) !== game.brushRadius) mBrushRange.value = String(game.brushRadius);
    if (mBrushVal) mBrushVal.textContent = String(game.brushRadius);
  }

  // ------------------------------------------------------------ activate / deactivate layout
  function layout() {
    const m = shouldBeMobile();
    game.isTouch = coarsePointer() || m;
    const renderer = game.renderer;
    if (m && !state.active) {
      state.active = true;
      setToastLimit(2);
      document.documentElement.classList.add('m-layout');
      moveToSheet();
      if (renderer) {
        renderer.dprCap = (window.devicePixelRatio || 1) > 1.5 ? 1.5 : 2;
        renderer.adaptiveDpr = true;
      }
      resetInspector();
      sync();
      if (renderer) renderer.resize();
      game.refreshUI?.();
      updateMetrics();
      if (inGame()) { state.worldRef = game.world; setTimeout(() => { if (state.active && inGame()) focusOnNation(game.world); }, 60); }
    } else if (!m && state.active) {
      state.active = false;
      setToastLimit(4);
      document.documentElement.classList.remove('m-layout');
      closeSheet();
      restoreFromSheet();
      dock?.classList.add('hidden');
      state.worldRef = null;
      state.viewKey = '';

      app?.classList.remove('m-drawing');
      document.documentElement.classList.remove('m-drawing');
      state.inspOpen = false;
      applyInspector();
      if (renderer) { renderer.dprCap = 2; renderer.adaptiveDpr = false; renderer.setFitMargin?.(104, 40, 20); renderer.resize(); }
      game.refreshUI?.();
    } else if (m) {
      if (renderer) {
        renderer.dprCap = (window.devicePixelRatio || 1) > 1.5 ? 1.5 : 2;
        renderer.adaptiveDpr = true;
      }
      sync();
      const key = `${window.innerWidth}x${window.innerHeight}`;
      const viewChanged = state.viewKey && state.viewKey !== key;
      state.viewKey = key;
      if (inGame() && (state.worldRef !== game.world || viewChanged)) {
        state.worldRef = game.world;
        updateMetrics();
        requestAnimationFrame(() => { if (state.active && inGame() && game.world === state.worldRef) focusOnNation(game.world); });
      }
    }
  }

  function scheduleLayout() {
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = requestAnimationFrame(() => {
      state.raf = 0;
      layout();
      if (game.renderer) game.renderer.resize();
    });
  }

  // ------------------------------------------------------------ bindings
  // Клики дока переадресуются десктопным кнопкам (#btn-play-card/#btn-refresh/#btn-cancel/…):
  // так мобильная кнопка всегда делает ровно то же действие, что и её оригинал в карточке хода.
  const clickOrig = (id, fallback) => {
    const orig = document.getElementById(id);
    if (orig && !orig.disabled && orig.isConnected) { orig.click(); return; }
    if (typeof fallback === 'function') fallback();
  };
  mPlay?.addEventListener('click', () => { game.audio?.unlock?.(); clickOrig('btn-play-card', () => game.onPlayCard?.()); sync(); });
  mRandom.addEventListener('click', () => {
    game.audio?.unlock?.();
    clickOrig('btn-random-nation');
    sync();
  });
  mRefresh?.addEventListener('click', () => { game.audio?.unlock?.(); clickOrig('btn-refresh', () => game.onRefresh?.()); sync(); });
  mCancel?.addEventListener('click', () => { game.audio?.unlock?.(); clickOrig('btn-cancel', () => game.cancelCurrentAction?.()); sync(); });
  mMore?.addEventListener('click', () => { if (state.sheetOpen) closeSheet(); else openSheet(); });
  mMainMenu?.addEventListener('click', () => { closeSheet(); game.audio?.unlock?.(); if (game.world) game.showMenu(); });
  sheetClose?.addEventListener('click', closeSheet);
  backdrop?.addEventListener('click', closeSheet);
  mBrushRange?.addEventListener('input', () => game.setBrushRadius(Number(mBrushRange.value)));
  mBrushDec?.addEventListener('click', () => game.setBrushRadius(game.brushRadius - 1));
  // Описание карты на телефоне: тап по карте хода раскрывает/сворачивает текст.
  const cardInfo = $('#card-info');
  cardInfo?.addEventListener('click', () => {
    if (!state.active) return;
    const tb = $('#turn-box');
    if (tb) tb.classList.toggle('expanded');
  });
  mBrushInc?.addEventListener('click', () => game.setBrushRadius(game.brushRadius + 1));
  mInside?.addEventListener('click', () => {
    game._touchInside = !game._touchInside;
    mInside.classList.toggle('active', game._touchInside);
    mInside.setAttribute('aria-pressed', game._touchInside ? 'true' : 'false');
    game.audio?.unlock?.();
  });
  sheet?.addEventListener('click', (e) => {
    // клик по кнопке в шторке (режим карты, раздел) закрывает шторку, кроме инпутов/слайдеров
    const btn = e.target.closest('button');
    if (!btn) return;
    // Разделы (#side-buttons [data-panel]: «Настройки», «Летопись», «Статистика» и т.д.) тоже закрывают шторку:
    // модалка открывается поверх, а после её закрытия шторка не должна перекрывать док и карту.
    if (btn.closest('#nation-quick') || btn.classList.contains('mode-btn') || btn.closest('#side-buttons [data-panel]')) setTimeout(closeSheet, 60);
    // «Советник»: сворачивание/скрытие панели оставляет шторку открытой, остальные действия её закрывают
    else if (btn.closest('.sheet-advice') && !btn.classList.contains('quest-collapse') && !btn.classList.contains('quest-hide')) setTimeout(closeSheet, 80);
  });
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && state.sheetOpen) closeSheet();
  });

  window.addEventListener('resize', scheduleLayout);
  window.addEventListener('orientationchange', () => setTimeout(scheduleLayout, 250));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', scheduleLayout);

  game.mobile = {
    layout: (force) => { layout(); if (force && game.renderer) game.renderer.resize(); },
    scheduleLayout,
    sync,
    syncBrushOnly,
    openSheet,
    closeSheet,
    closeAll: () => { closeSheet(); },
    onInspectorRendered,
    focusWorld: () => { if (game.world) { updateMetrics(); focusOnNation(game.world); } },
    resetInspector,
    toggleInspector,
    get active() { return state.active; },
    get sheetOpen() { return state.sheetOpen; },
    get inspOpen() { return state.inspOpen; },
  };

  // Начальная раскладка (класс на <html> ставим сразу, чтобы не мигало десктопным HUD на телефоне)
  if (shouldBeMobile()) document.documentElement.classList.add('m-layout');
  layout();
  return game.mobile;
}
