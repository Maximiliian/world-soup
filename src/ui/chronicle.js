// Летопись мира (раздел 1 UPDATES.md): окно с фильтрами, поиском, свёрткой по эпохам, переходом на карту и экспортом.
import { h, openModal } from './dom.js';
import { BALANCE } from '../config/balance.js';
import {
  CHRONICLE_TYPES, filterEvents, groupByEpoch, ensureChronicle, chronicleMarkdown, chronicleHTML,
  chronicleFileName, timeline, summaryToText, nationChronicle, CHRONICLE_STYLES, styleText,
  noteDrafts, worldTotals,
} from '../core/chronicle.js';

function downloadText(filename, text, mime = 'text/plain;charset=utf-8') {
  try {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: filename, style: { display: 'none' } });
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 400);
    return true;
  } catch { return false; }
}

// Переход из летописи на карту: выбирает сущность, открывает инспектор и плавно наводит камеру.
export function focusChronicleEvent(game, ev, { closeModal = null } = {}) {
  const w = game.world;
  if (!w || !ev) return;
  if (closeModal) closeModal();
  const r = ev.primary || (ev.refs || [])[0] || null;
  if (!r) return;
  if (r.kind === 'nation') {
    if (r.id != null && w.nations[r.id]) {
      w.selectedNationId = r.id;
      game.inspector = { kind: 'nation', id: r.id };
      game.renderer?.flyToNation(r.id);
      game.refreshUI?.();
      game.audio?.play?.('select');
      return;
    }
    const dead = (w.deadNations || []).find(d => d.name === r.name);
    if (dead) {
      if (dead.lastCenter) game.renderer?.flyToPoint?.(dead.lastCenter.x, dead.lastCenter.y);
      game.inspector = { kind: 'none' };
      game.refreshUI?.();
    }
    return;
  }
  if (r.kind === 'faith' && w.faiths[r.id]) {
    game.inspector = { kind: 'faith', id: r.id };
    const holder = Object.values(w.nations).find(n => n.faithId === r.id);
    if (holder) game.renderer?.flyToNation(holder.id);
  } else if (r.kind === 'origin' && w.origins[r.id]) {
    game.inspector = { kind: 'origin', id: r.id };
    const holder = Object.values(w.nations).find(n => n.originId === r.id);
    if (holder) game.renderer?.flyToNation(holder.id);
  } else if (r.kind === 'fort') {
    const f = w.forts.find(x => x.id === r.id);
    if (f) { game.inspector = { kind: 'fort', id: f.id }; game.renderer?.flyToPoint?.(f.x, f.y); }
  } else if (r.kind === 'marker') {
    const m = w.markers.find(x => x.id === r.id);
    if (m) { game.inspector = { kind: 'marker', id: m.id }; game.renderer?.flyToPoint?.(m.x, m.y); }
  }
  game.refreshUI?.();
  game.audio?.play?.('select');
}

// Открыть летопись (по умолчанию вся партия; opts: {nationId, nationName, type, epochKey, q, title}).
export function openChronicleModal(game, opts = {}) {
  const w = game.world;
  if (!w) return null;
  const ch = ensureChronicle(w);
  const state = {
    type: opts.type || 'all',
    nation: opts.nationId != null || opts.nationName ? String(opts.nationId ?? 'name:' + opts.nationName) : '',
    epoch: opts.epochKey || 'any',
    q: opts.q || '',
    style: (game.settings && game.settings.chronicler && game.settings.chronicler.style) || 'dry',
  };
  const nations = [
    ...Object.values(w.nations || {}).map(n => ({ key: String(n.id), label: n.name })),
    ...(w.deadNations || []).map(d => ({ key: 'name:' + d.name, label: '† ' + d.name })),
  ];
  const root = h('div', { class: 'chron' });

  // ---- панель фильтров
  const search = h('input', { class: 'input chron-search', type: 'search', placeholder: 'Поиск по летописи...', autocomplete: 'off' });
  search.value = state.q;
  const typeSel = h('select', { class: 'input chron-type', title: 'Тип события' },
    ...CHRONICLE_TYPES.map(t => h('option', { value: t.id, text: `${t.icon} ${t.label}` })));
  typeSel.value = state.type;
  const nationSel = h('select', { class: 'input chron-nation', title: 'Нация' },
    h('option', { value: '', text: 'Все нации' }), ...nations.map(n => h('option', { value: n.key, text: n.label })));
  nationSel.value = state.nation;
  if (nationSel.value !== state.nation) nationSel.value = '';
  const epochSel = h('select', { class: 'input chron-epoch', title: 'Эпоха' },
    h('option', { value: 'any', text: 'Все эпохи' }),
    h('option', { value: 'none', text: 'Вне эпох' }),
    ...Object.entries(BALANCE.ages || {}).map(([k, v]) => h('option', { value: k, text: v.ru || v.name })));
  epochSel.value = state.epoch;
  if (epochSel.value !== state.epoch) epochSel.value = 'any';
  const styleSel = h('select', { class: 'input chron-style', title: 'Тон летописца' },
    ...CHRONICLE_STYLES.map(st => h('option', { value: st.id, text: st.label })));
  styleSel.value = state.style;
  const filters = h('div', { class: 'chron-filters' }, search, typeSel, nationSel, epochSel, styleSel);
  const timelineEl = h('div', { class: 'chron-timeline' });
  const statsEl = h('div', { class: 'chron-stats' });
  const content = h('div', { class: 'chron-list' });
  // Машина времени (п. 4): ползунок «откатиться к ходу N», если игра предоставляет снимки ходов.
  const ttRow = h('div', { class: 'chron-timetravel hidden' });
  root.append(filters, timelineEl, ttRow, statsEl, content);

  const renderTimeTravel = () => {
    ttRow.innerHTML = '';
    let snaps = [];
    try { snaps = (typeof game.timeTravelSnapshots === 'function' ? game.timeTravelSnapshots() : []) || []; } catch { snaps = []; }
    if (!snaps.length) { ttRow.classList.add('hidden'); return; }
    ttRow.classList.remove('hidden');
    const label = h('span', { class: 'chron-tt-label', text: 'Машина времени:' });
    const sel = h('select', { class: 'input chron-tt-turn', title: 'Откатиться к снимку, сделанному перед завершением этого хода' },
      ...snaps.map(sn => h('option', { value: String(sn.turn ?? sn.turnNumber ?? ''), text: `к ходу ${sn.turn ?? sn.turnNumber}${sn.label ? ' · ' + sn.label : ''}` })));
    const btn = h('button', { class: 'btn btn-sm', text: 'Откатиться' });
    btn.addEventListener('click', async () => {
      const turn = Number(sel.value);
      if (!Number.isFinite(turn) || typeof game.timeTravelTo !== 'function') return;
      const ok = await game.timeTravelTo(turn);
      if (ok) modal.close();
    });
    ttRow.append(label, sel, btn);
  };

  const renderTimeline = () => {
    timelineEl.innerHTML = '';
    const segs = timeline(ch, w);
    const total = Math.max(1, (w.turnNumber || 1) - (segs.length ? segs[0].from - 1 : 0));
    if (!segs.length) { timelineEl.classList.add('hidden'); return; }
    timelineEl.classList.remove('hidden');
    for (const s of segs) {
      const width = Math.max(10, ((s.to - s.from + 1) / total) * 100);
      const seg = h('button', {
        class: 'chron-seg' + (s.current ? ' current' : ''),
        style: { width: width + '%', borderColor: s.color, background: s.color + '22' },
        title: `${s.label}: ходы ${s.from}–${s.to}${s.summary ? ' · ' + summaryToText(s.summary) : ' · идёт сейчас'}`,
        text: `${s.label} · ${s.from}–${s.to}`,
      });
      seg.addEventListener('click', () => {
        state.epoch = s.current ? 'none' : (s.key || 'any');
        epochSel.value = state.epoch;
        render();
      });
      timelineEl.appendChild(seg);
    }
  };

  const render = () => {
    let nationId = null, nationName = null;
    if (state.nation && !state.nation.startsWith('name:')) nationId = Number(state.nation);
    else if (state.nation.startsWith('name:')) nationName = state.nation.slice(5);
    const events = filterEvents(ch, { type: state.type, nationId, nationName, epochKey: state.epoch, q: state.q });
    statsEl.textContent = `Ходов: ${w.turnNumber || 1} · событий в летописи: ${ch.events.length} · показано: ${events.length}`;
    content.innerHTML = '';
    if (!events.length) {
      content.appendChild(h('div', { class: 'empty-list', text: ch.events.length ? 'По этому фильтру ничего не найдено.' : 'Летопись пока пуста — сыграйте несколько ходов, и здесь появится история мира.' }));
      return;
    }
    const groups = groupByEpoch(ch, events);
    for (const g of groups) {
      const collapse = g.events.length > 20;
      const det = h('details', { class: 'chron-epoch' });
      if (!collapse) det.open = true;
      const sum = h('summary', { class: 'chron-epoch-head' },
        h('span', { class: 'chron-bar', style: { background: g.color } }),
        h('span', { class: 'chron-epoch-title', text: g.label }),
        h('span', { class: 'chron-epoch-meta', text: `${g.events.length} соб. · ходы ${g.events[0].turn}–${g.events[g.events.length - 1].turn}` }));
      if (collapse) sum.title = 'Нажмите, чтобы развернуть эпоху';
      const ul = h('div', { class: 'chron-rows' });
      for (const e of g.events) {
        const clickable = !!(e.primary || (e.refs && e.refs.length));
        const row = h('div', {
          class: `chron-row t-${e.type}${clickable ? ' clickable' : ''}${e.summaryText ? ' summary-row' : ''}`,
          title: clickable ? 'Показать на карте' : null,
        },
          h('span', { class: 'chron-turn', text: 'Ход ' + e.turn }),
          h('span', { class: 'chron-ico', text: e.icon || '✦' }),
          e.primary && e.primary.color ? h('span', { class: 'chron-dot', style: { background: e.primary.color } }) : null,
          h('span', { class: 'chron-text', text: styleText(e.text, state.style, e.type) }),
        );
        const nationRef = (e.refs || []).find(r => r.kind === 'nation') || (e.primary && e.primary.kind === 'nation' ? e.primary : null);
        if (nationRef) {
          const pen = h('button', { class: 'btn btn-ghost btn-sm chron-pen', title: 'Черновик заметки (Летописец)', text: '✎' });
          pen.addEventListener('click', (ev) => { ev.stopPropagation(); openNoteDrafts(game, e, nationRef); });
          row.appendChild(pen);
        }
        if (clickable) row.addEventListener('click', () => focusChronicleEvent(game, e, { closeModal: () => modal.close() }));
        ul.appendChild(row);
        if (e.summaryText) ul.appendChild(h('div', { class: 'chron-summary-text', text: e.summaryText }));
      }
      det.append(sum, ul);
      content.appendChild(det);
    }
  };

  styleSel.addEventListener('change', () => {
    state.style = styleSel.value;
    if (game.settings) { game.settings.chronicler = { ...(game.settings.chronicler || {}), style: state.style }; game.applySettings?.(); }
    render();
  });
  search.addEventListener('input', () => { state.q = search.value; render(); });
  typeSel.addEventListener('change', () => { state.type = typeSel.value; render(); });
  nationSel.addEventListener('change', () => { state.nation = nationSel.value; render(); });
  epochSel.addEventListener('change', () => { state.epoch = epochSel.value; render(); });

  const exportMd = () => {
    if (downloadText(chronicleFileName(w, 'md'), chronicleMarkdown(w, { style: state.style }), 'text/markdown;charset=utf-8')) game.audio?.play?.('click');
  };
  const exportHtml = () => {
    if (downloadText(chronicleFileName(w, 'html'), chronicleHTML(w, { style: state.style }), 'text/html;charset=utf-8')) game.audio?.play?.('click');
  };
  const copyMd = async () => {
    try {
      await navigator.clipboard.writeText(chronicleMarkdown(w, { style: state.style }));
      game.audio?.play?.('click');
      statsEl.textContent = 'Летопись скопирована в буфер обмена в формате Markdown.';
    } catch { statsEl.textContent = 'Не удалось скопировать — браузер запретил доступ к буферу обмена.'; }
  };

  const modal = openModal({
    title: opts.title || 'Летопись мира',
    body: root,
    wide: true,
    className: 'chronicle-modal',
    buttons: [
      { label: 'Итоги мира', title: 'Чем закончился суп (п. 10)', onClick: () => { setTimeout(() => openWorldTotalsModal(game), 30); } },
      { label: 'Копировать Markdown', onClick: () => { copyMd(); return false; } },
      { label: 'Свиток HTML', title: 'Скачать летопись как красивый HTML-файл', onClick: exportHtml },
      { label: 'Скачать .md', title: 'Скачать летопись в Markdown', onClick: exportMd },
      { label: 'Закрыть', class: 'btn-primary', onClick: () => true },
    ],
  });
  renderTimeline();
  renderTimeTravel();
  render();
  return modal;
}

// Сводка завершившейся эпохи (п. 9). Возвращает узел для openModal.
export function epochSummaryNode(summary) {
  const s = summary || {};
  const rows = [
    ['Родилось наций', s.born], ['Исчезло наций', s.fell], ['Уний', s.unions], ['Расколов', s.splits],
    ['Основано религий', s.religions], ['Катастроф', s.disasters], ['Новых происхождений', s.origins ?? 0],
    ['Сменилось лидеров', s.leaders ?? 0], ['Наций в мире', s.nationsAlive],
  ];
  const box = h('div', { class: 'epoch-summary' });
  box.appendChild(h('div', { class: 'epoch-summary-head' },
    h('b', { text: s.name || 'Эпоха' }),
    h('span', { class: 'epoch-summary-turns', text: `ходы ${s.fromTurn}–${s.toTurn} (${s.turns} х.)` })));
  const table = h('div', { class: 'epoch-summary-grid' });
  for (const [k, v] of rows) table.appendChild(h('div', { class: 'epoch-summary-cell' }, h('span', { text: k }), h('b', { text: String(v ?? 0) })));
  box.appendChild(table);
  if (s.topGrower) box.appendChild(h('div', { class: 'epoch-summary-line' }, 'Больше всех выросла ', h('b', { text: s.topGrower.name }), ` (+${s.topGrower.gain} кл.)`));
  if (s.topNation) box.appendChild(h('div', { class: 'epoch-summary-line' }, 'Крупнейшая нация сейчас: ', h('b', { text: s.topNation.name }), ` (${s.topNation.area} кл.)`));
  if (s.topCard) box.appendChild(h('div', { class: 'epoch-summary-line' }, 'Чаще выпадала карта: ', h('b', { text: `«${s.topCard.title}»` }), ` (${s.topCard.count})`));
  box.appendChild(h('div', { class: 'epoch-summary-note', text: 'Сводка сохранена в летописи (боковая панель → Летопись).' }));
  return box;
}

export { nationChronicle };


// Черновики заметок Летописца (п. 7): 2–3 литературных варианта для заметки нации.
export function openNoteDrafts(game, ev, nationRef) {
  const w = game.world;
  const nation = nationRef && nationRef.id != null ? w.nations[nationRef.id] : Object.values(w.nations).find(n => n.name === (nationRef && nationRef.name));
  if (!nation) return null;
  const drafts = noteDrafts(ev, w);
  const body = h('div', { class: 'chron-drafts' });
  body.appendChild(h('div', { class: 'chron-drafts-note', text: `Заметка нации «${nation.name}». Выберите вариант — он добавится в заметки и его можно будет дописать.` }));
  for (const d of drafts) {
    const row = h('div', { class: 'chron-draft' });
    const ta = h('textarea', { class: 'input chron-draft-text', rows: 2 });
    ta.value = d;
    const addBtn = h('button', { class: 'btn btn-sm btn-primary', text: 'В заметки' });
    addBtn.addEventListener('click', () => {
      const text = ta.value.trim();
      if (!text) return;
      nation.notes = nation.notes && nation.notes.trim() ? nation.notes.replace(/\s+$/, '') + '\n' + text : text;
      game.refreshUI?.();
      game.requestAutosave?.();
      addBtn.textContent = 'Добавлено ✓';
      addBtn.disabled = true;
    });
    row.append(ta, addBtn);
    body.appendChild(row);
  }
  return openModal({
    title: 'Летописец предлагает',
    body, narrow: false, className: 'chron-drafts-modal',
    buttons: [{ label: 'Готово', class: 'btn-primary', onClick: () => true }],
  });
}

// Итоги мира (п. 10): «Чем закончился суп» по желанию игрока.
export function openWorldTotalsModal(game) {
  const w = game.world;
  if (!w) return null;
  const t = worldTotals(w);
  const line = (label, val, sub = '') => h('div', { class: 'chron-total-line' }, h('span', { class: 'chron-total-label', text: label }), h('b', { text: val || '—' }), sub ? h('span', { class: 'chron-total-sub', text: ' ' + sub }) : null);
  const body = h('div', { class: 'chron-totals' });
  body.appendChild(h('div', { class: 'chron-totals-kicker', text: `Чем закончился суп · карта «${t.mapTitle}» · ходов: ${t.turns}` }));
  body.appendChild(line('Крупнейшая нация', t.largest ? t.largest.name : '', t.largest ? `(${t.largest.area} кл.)` : ''));
  body.appendChild(line('Самая старая нация', t.oldest ? t.oldest.name : '', t.oldest ? `(у власти с хода ${t.oldest.since})` : ''));
  body.appendChild(line('Больше всех пережила расколов', t.mostSplits ? t.mostSplits.name : '', t.mostSplits ? `(${t.mostSplits.v})` : ''));
  body.appendChild(line('Самая религиозная', t.mostReligious ? t.mostReligious.name : '', t.mostReligious ? `(религиозных событий: ${t.mostReligious.v})` : ''));
  body.appendChild(line('Нация-феникс', t.phoenix || '—', t.phoenix ? '(возродилась после гибели)' : '(возрождений не было)'));
  body.appendChild(line('Живых / исчезнувших наций', `${t.alive} / ${t.deadCount}`));
  body.appendChild(line('Религий / происхождений', `${t.faiths} / ${t.origins}`));
  body.appendChild(line('Фортов и маркеров', String(t.relics)));
  body.appendChild(line('Событий в летописи / завершено эпох', `${t.events} / ${t.epochs}`));
  body.appendChild(h('div', { class: 'chron-drafts-note', text: 'Партия не заканчивается: можно продолжить игру или открыть летопись и сохранить её как свиток HTML.' }));
  return openModal({
    title: 'Чем закончился суп', body, className: 'chron-totals-modal',
    buttons: [
      { label: 'Открыть летопись', onClick: () => { setTimeout(() => openChronicleModal(game), 30); } },
      { label: 'Продолжить партию', class: 'btn-primary', onClick: () => true },
    ],
  });
}

// Автобиография нации (п. 11): персональная хроника из общей летописи.
export function openNationHistoryModal(game, nation) {
  const w = game.world;
  if (!w || !nation) return null;
  const { events, stats } = nationChronicle(w, nation);
  const body = h('div', { class: 'chron' });
  const head = h('div', { class: 'chron-stats' });
  head.textContent = `Основана: ${stats.foundedTurn != null ? 'ход ' + stats.foundedTurn : '—'} · ходов у власти: ${stats.turns} · лидеров: ${stats.leaders} · расколов: ${stats.splits} · уний: ${stats.unions} · религиозных событий: ${stats.religions} · катастроф: ${stats.disasters} · фортов: ${stats.forts}`;
  body.appendChild(head);
  if (!events.length) body.appendChild(h('div', { class: 'empty-list', text: 'В летописи пока нет событий этой нации.' }));
  const list = h('div', { class: 'chron-list' });
  for (const e of events) {
    const row = h('div', { class: `chron-row t-${e.type}` },
      h('span', { class: 'chron-turn', text: 'Ход ' + e.turn }),
      h('span', { class: 'chron-ico', text: e.icon || '✦' }),
      h('span', { class: 'chron-text', text: e.text }));
    row.addEventListener('click', () => focusChronicleEvent(game, e, { closeModal: () => modal.close() }));
    list.appendChild(row);
  }
  body.appendChild(list);
  const modal = openModal({ title: `История: ${nation.name}`, body, wide: true, className: 'chronicle-modal' });
  return modal;
}
