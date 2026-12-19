// UI механик приоритета B: «Котёл варится» (41), «Сон оракула» / прогноз (42),
// «Древо происхождений» (17), окно пактов и дани (39). Всё поверх публичных методов game.
import { h, openModal, toast } from './dom.js';
import { BALANCE } from '../config/balance.js';

const PACT_RU = { border: 'Пакт о границах', trade: 'Торговый пакт', tribute: 'Дань' };

function nationName(world, id) {
  return world.nations?.[id]?.name || world.deadNations?.find?.((d) => d.id === id)?.name || '—';
}

// ------------------------------------------------------------ 41. «Котёл варится»
export function openCauldronModal(game) {
  if (!game.world) { toast('«Котёл варится» доступен в партии: начните мир.', 'info'); return; }
  const m = game.settings.mechanics || (game.settings.mechanics = {});
  const speeds = (BALANCE.cauldron && BALANCE.cauldron.speeds) || [1, 3, 10];
  const speedSel = h('select', { class: 'input', 'aria-label': 'Скорость котла' },
    ...speeds.map((v) => h('option', { value: String(v), text: `${v} ход${v === 1 ? '' : 'а'}/с`, selected: Number(m.cauldronSpeed) === v })));
  if (![...speedSel.options].some((o) => o.selected)) speedSel.value = String(BALANCE.cauldron?.defaultSpeed || 3);
  const allChk = h('input', { type: 'checkbox' });
  allChk.checked = m.cauldronAll === true;
  const status = h('div', { class: 'cauldron-status', 'aria-live': 'polite' });
  const hint = h('div', { class: 'small muted', text: 'ИИ сам разыгрывает карты за выбранную нацию или за все нации. Остановить можно в любой момент — мир останется таким, каким стал.' });

  const btn = (text, cls, title) => h('button', { class: `btn ${cls || ''}`, type: 'button', text, title: title || '' });
  const startBtn = btn('▶ Запустить котёл', 'btn-primary', 'Начать автоигру с выбранной скоростью');
  const pauseBtn = btn('⏸ Пауза', '', 'Приостановить автоигру');
  const resumeBtn = btn('▶ Продолжить', '', 'Продолжить с места паузы');
  const stepBtn = btn('⏭ +1 ход', '', 'Сделать один ход вручную');
  const step5Btn = btn('⏭ +5 ходов', '', 'Сделать пять ходов вручную');
  const stopBtn = btn('⏹ Стоп', 'btn-danger', 'Полностью остановить котёл');

  const refresh = () => {
    const running = !!game.cauldronRunning?.();
    const hasC = !!game._cauldron;
    status.textContent = running
      ? `Котёл варится: ход ${game.world?.turnNumber ?? '—'}, шагов сделано ${game._cauldron?.steps ?? 0}.`
      : hasC ? 'Котёл на паузе — нажмите «Продолжить» или «Стоп».' : 'Котёл стоит. Нажмите «Запустить котёл», чтобы ИИ сыграл за нацию.';
    status.classList.toggle('is-running', running);
    startBtn.disabled = running;
    pauseBtn.disabled = !running;
    resumeBtn.disabled = !(hasC && !running);
    stopBtn.disabled = !hasC;
    stepBtn.disabled = running;
    step5Btn.disabled = running;
    speedSel.disabled = running;
    allChk.disabled = running;
  };
  const applyOpts = () => {
    m.cauldronSpeed = Number(speedSel.value) || 3;
    m.cauldronAll = allChk.checked;
    m.cauldronSim = true;
  };
  startBtn.addEventListener('click', () => {
    applyOpts();
    try { game.applySettings?.(); } catch { /* ignore */ }
    if (!game.cauldronStart(m.cauldronSpeed, { all: m.cauldronAll })) toast('Не удалось запустить котёл.', 'warn');
    refresh();
  });
  pauseBtn.addEventListener('click', () => { game.cauldronPause?.(); refresh(); });
  resumeBtn.addEventListener('click', () => {
    applyOpts();
    if (m.cauldronSpeed !== Number(speedSel.value)) m.cauldronSpeed = Number(speedSel.value);
    game.cauldronResume?.();
    refresh();
  });
  stopBtn.addEventListener('click', () => { game.cauldronStop?.(); refresh(); });
  stepBtn.addEventListener('click', () => { const n = game.cauldronStep?.(1) || 0; if (!n) toast('Ход невозможен: мир затих или карта не разыгрывается.', 'info'); refresh(); });
  step5Btn.addEventListener('click', () => { const n = game.cauldronStep?.(5) || 0; toast(n ? `Сделано ходов: ${n}.` : 'Ход невозможен.', n ? 'ok' : 'info'); refresh(); });

  const body = h('div', { class: 'col gap cauldron-box' },
    h('p', { text: '«Котёл варится» — режим наблюдателя: ИИ разыгрывает карты за нации, пока вы смотрите (п. 41).' }),
    h('div', { class: 'row gap wrap' },
      h('label', { class: 'row gap' }, h('span', { class: 'small muted', text: 'Скорость' }), speedSel),
      h('label', { class: 'row gap' }, allChk, h('span', { class: 'small muted', text: 'ИИ играет за все нации (а не только за выбранную)' }))),
    h('div', { class: 'row gap wrap' }, startBtn, pauseBtn, resumeBtn, stepBtn, step5Btn, stopBtn),
    status, hint,
  );
  refresh();
  const ui = { refresh };
  game._cauldronUi = ui;
  const timer = setInterval(() => { try { refresh(); } catch { /* ignore */ } }, 350);
  const modal = openModal({
    title: '🍲 Котёл варится', body, narrow: true,
    onClose: () => { clearInterval(timer); if (game._cauldronUi === ui) game._cauldronUi = null; },
  });
  return modal;
}

// ------------------------------------------------------------ 42. «Сон оракула» (прогноз)
export function openForecastModal(game) {
  if (!game.world) { toast('Прогноз доступен в партии: начните мир.', 'info'); return; }
  const maxSteps = BALANCE.forecast?.maxSteps || 10;
  const defSteps = Math.min(maxSteps, BALANCE.forecast?.steps || 8);
  const stepsSel = h('select', { class: 'input', 'aria-label': 'На сколько ходов прогноз' });
  for (const v of [3, 5, 8, 10].filter((x) => x <= maxSteps)) stepsSel.appendChild(h('option', { value: String(v), text: `${v} ходов`, selected: v === defSteps }));
  if (!stepsSel.value) stepsSel.value = String(Math.min(maxSteps, 8));
  const runBtn = h('button', { class: 'btn btn-primary', type: 'button', text: '🔮 Заглянуть в котёл', title: 'Разыграть несколько ходов на копии мира — оригинал не изменится' });
  const result = h('div', { class: 'forecast-result col gap', 'aria-live': 'polite' });

  const run = () => {
    result.innerHTML = '';
    result.appendChild(h('div', { class: 'small muted', text: 'Оракул всматривается в будущее…' }));
    setTimeout(() => {
      const steps = Number(stepsSel.value) || defSteps;
      let res = null;
      try { res = game.forecast?.(steps); } catch (err) { console.warn('forecast', err); }
      result.innerHTML = '';
      if (!res) { result.appendChild(h('div', { class: 'empty-list', text: 'Не удалось построить прогноз: в мире пока некому играть.' })); return; }
      result.appendChild(h('div', { class: 'forecast-text', text: res.text }));
      if (res.lines && res.lines.length) {
        result.appendChild(h('ul', { class: 'forecast-lines' }, ...res.lines.map((l) => h('li', { text: l }))));
      }
      const warn = res.deaths && res.deaths.length;
      result.appendChild(h('div', { class: 'small muted', text: `Проверено ходов: ${res.steps}. Наций сейчас: ${res.nations?.length || 0}.${warn ? ` Могут исчезнуть: ${res.deaths.length}.` : ''} ${res.created?.length ? `Появятся: ${res.created.length}.` : ''} Оригинал партии не изменён.` }));
      if (res.nations && res.nations.length) {
        const rows = res.nations.slice().sort((a, b) => b.deltaPct - a.deltaPct);
        result.appendChild(h('div', { class: 'forecast-nations' }, ...rows.map((r) => {
          const cls = !r.alive ? 'is-dead' : r.deltaPct > 0 ? 'is-up' : r.deltaPct < 0 ? 'is-down' : '';
          const delta = !r.alive ? 'исчезнет' : `${r.deltaPct > 0 ? '+' : ''}${r.deltaPct}%`;
          return h('div', { class: `forecast-row ${cls}` },
            h('span', { class: 'grow', text: r.name }),
            h('span', { class: 'small muted', text: `${r.areaStart} → ${r.areaEnd} кл.` }),
            h('span', { class: 'forecast-delta', text: delta }));
        })));
      }
    }, 40);
  };
  runBtn.addEventListener('click', run);
  const body = h('div', { class: 'col gap forecast-box' },
    h('p', { text: '«Сон оракула»: оракул разыгрывает несколько ходов на копии мира и рассказывает, что может случиться. Ваша партия при этом не меняется.' }),
    h('div', { class: 'row gap wrap' },
      h('label', { class: 'row gap' }, h('span', { class: 'small muted', text: 'Заглянуть на' }), stepsSel), runBtn),
    result,
  );
  const modal = openModal({ title: '🔮 Сон оракула — прогноз', body });
  run();
  return modal;
}

// ------------------------------------------------------------ 17. Древо происхождений
function originKindRu(kind) {
  if (kind === 'from') return 'откол';
  if (kind === 'tribe') return 'племя';
  return kind || '';
}

export function buildOriginTreeBody(game) {
  const world = game.world;
  const roots = game.originTree?.() || [];
  const wrap = h('div', { class: 'origin-tree col gap' });
  if (!world || !roots.length) {
    wrap.appendChild(h('div', { class: 'empty-list', text: 'Происхождений пока нет — они появятся вместе с первыми нациями.' }));
    return wrap;
  }
  let totalNations = 0, alive = 0;
  const renderNode = (node, depth) => {
    const box = h('div', { class: 'origin-node', style: { marginLeft: `${Math.min(depth, 8) * 1.05}em` } });
    const head = h('div', { class: 'origin-node-head' },
      h('span', { class: 'swatch', style: { background: node.color || '#888' } }),
      h('span', { class: 'origin-node-name', text: node.name || '—' }),
      h('span', { class: 'origin-kind small muted', text: originKindRu(node.kind) + (node.parentName ? ` от ${node.parentName}` : '') }));
    box.appendChild(head);
    if (node.nations && node.nations.length) {
      totalNations += node.nations.length;
      alive += node.nations.filter((n) => n.alive).length;
      box.appendChild(h('div', { class: 'origin-nations' }, ...node.nations.map((n) =>
        h('span', { class: `origin-nation-chip${n.alive ? '' : ' is-dead'}`, title: n.alive ? 'Существует сейчас' : 'Исчезла', style: { borderColor: n.color || '#888' } },
          h('span', { class: 'swatch', style: { background: n.color || '#888' } }),
          (n.alive ? '' : '🪦 ') + n.name))));
    }
    for (const ch of node.children || []) box.appendChild(renderNode(ch, depth + 1));
    return box;
  };
  for (const r of roots) wrap.appendChild(renderNode(r, 0));
  wrap.appendChild(h('div', { class: 'small muted', text: `Всего происхождений: ${roots.length}. Наций в дереве: ${totalNations} (живых ${alive}, исчезших ${totalNations - alive}).` }));
  return wrap;
}

export function openOriginTreeModal(game) {
  if (!game.world) { toast('Древо происхождений доступно в партии: начните мир.', 'info'); return; }
  const body = h('div', { class: 'col gap origin-tree-box' },
    h('p', { text: 'Кто от кого произошёл: корни — первые народы и племена, ветви — отколы и новые нации. 🪦 — исчезнувшие нации.' }),
    buildOriginTreeBody(game));
  return openModal({ title: '🌳 Древо происхождений', body });
}

// ------------------------------------------------------------ 39. пакты и дань (диалог из инспектора)
export function openPactDialog(game, nation) {
  const w = game.world;
  if (!w || !nation) return;
  const mech = game.settings.mechanics || {};
  if (!mech.pacts) {
    toast('Пакты и дань выключены. Включите их: Настройки → «Механика» → «Пакты и дань».', 'warn', 4200);
    return;
  }
  const others = Object.values(w.nations).filter((n) => n.id !== nation.id && (n.area || 0) > 0);
  if (!others.length) { toast('Пока нет других наций, с которыми можно заключить пакт.', 'info'); return; }

  const targetSel = h('select', { class: 'input', 'aria-label': 'Вторая нация' },
    ...others.map((n) => h('option', { value: String(n.id), text: `${n.name} (${n.area} кл.)` })));
  const typeSel = h('select', { class: 'input', 'aria-label': 'Тип соглашения' },
    h('option', { value: 'border', text: 'Пакт о границах — не нападать друг на друга' }),
    h('option', { value: 'trade', text: 'Торговый пакт — обеим нациям бонус культуры' }),
    h('option', { value: 'tribute', text: 'Дань — вторая нация платит первой 25% запаса кисти' }));
  const note = h('div', { class: 'small muted' });
  const updateNote = () => {
    if (typeSel.value === 'border') note.textContent = `Границы: ${nation.name} и ${targetSel.options[targetSel.selectedIndex]?.text || '…'} не будут захватывать клетки друг друга ${BALANCE.pacts?.borderTurns || 4} хода.`;
    else if (typeSel.value === 'trade') note.textContent = `Торговля: ${nation.name} и ${targetSel.options[targetSel.selectedIndex]?.text || '…'} получают бонус культуры каждый ход, пока пакт действует.`;
    else note.textContent = `Дань: ${targetSel.options[targetSel.selectedIndex]?.text || '…'} отдаст ${nation.name} ${Math.round((BALANCE.pacts?.tributePct || 0.25) * 100)}% запаса кисти в следующем ходу.`;
  };
  targetSel.addEventListener('change', updateNote);
  typeSel.addEventListener('change', updateNote);
  updateNote();

  // Действующие пакты нации
  const active = w.activePacts ? w.activePacts(nation.id) : [];
  const listBox = h('div', { class: 'pact-list col gap' });
  if (!active.length) listBox.appendChild(h('div', { class: 'small muted', text: 'Действующих пактов у нации нет.' }));
  for (const p of active) {
    const otherId = p.a === nation.id ? p.b : p.a;
    const extra = p.type === 'border' ? `до хода ${p.untilTurn}` : p.type === 'trade' ? 'постоянный' : `${Math.round((p.pct || BALANCE.pacts?.tributePct || 0.25) * 100)}%`;
    listBox.appendChild(h('div', { class: 'pact-row small' },
      h('b', { text: PACT_RU[p.type] || p.type }), ` · ${nationName(w, otherId)} · ${extra}`));
  }
  if (nation.tributeOwed) listBox.appendChild(h('div', { class: 'pact-row small' }, `Платит дань: ${nationName(w, nation.tributeOwed.to)} (${Math.round((nation.tributeOwed.pct || 0) * 100)}%, ход ${nation.tributeOwed.turn})`));
  if (nation.tributeIn) listBox.appendChild(h('div', { class: 'pact-row small' }, `Получает дань от: ${nationName(w, nation.tributeIn.from)} (${Math.round((nation.tributeIn.pct || 0) * 100)}%, ход ${nation.tributeIn.turn})`));

  const applyBtn = h('button', { class: 'btn btn-primary', type: 'button', text: 'Заключить' });
  let modal = null;
  applyBtn.addEventListener('click', () => {
    const otherId = Number(targetSel.value);
    let ok = false;
    if (typeSel.value === 'border') ok = !!game.makeBorderPact?.(nation.id, otherId);
    else if (typeSel.value === 'trade') ok = !!game.makeTradePact?.(nation.id, otherId);
    else ok = !!game.takeTribute?.(otherId, nation.id);
    if (!ok) toast('Соглашение не заключено: условия уже действуют или невозможны.', 'warn');
    else toast(`Соглашение (${PACT_RU[typeSel.value]}) заключено.`, 'ok');
    modal?.close?.();
    try { game.refreshUI?.(); } catch { /* ignore */ }
  });

  const body = h('div', { class: 'col gap pact-box' },
    h('p', { text: `Пакты и дань для нации «${nation.name}» (п. 39).` }),
    h('div', { class: 'form-row' }, h('label', { text: 'С кем' }), targetSel),
    h('div', { class: 'form-row' }, h('label', { text: 'Тип' }), typeSel),
    note,
    h('div', { class: 'section-title', text: 'Действующие договорённости' }), listBox,
  );
  modal = openModal({ title: '🤝 Пакты и дань', body, buttons: [{ label: 'Закрыть' }, { label: 'Заключить', class: 'btn-primary', onClick: () => applyBtn.click() }] });
  return modal;
}
