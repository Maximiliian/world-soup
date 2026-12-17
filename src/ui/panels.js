// Панели-инспекторы и модальные окна списков, Dead Nations, Notebook, Leaderboard, Settings.
import { BALANCE } from '../config/balance.js';
import {
  CARDS, CARD_MAP, TRAITS, TRAIT_MAP, GROUP_STATES, CULTURES, MAP_MODES, BIOME_NAMES,
} from '../config/content.js';
import {
  h, toast, openModal, confirmDialog, promptDialog, formDialog, showTooltip, hideTooltip,
} from './dom.js';
import { textColorFor } from '../core/colors.js';
import { validateName } from '../core/save.js';
import { renderSettings } from './settings.js';
import { T } from '../config/strings.js';

function swatch(color) {
  return h('span', { class: 'swatch', style: { background: color } });
}

function sectionTitle(text) { return h('h3', { text }); }

function noteArea(world, kind, id, value, onSaved) {
  const ta = h('textarea', { rows: 3, placeholder: 'Заметка...', value: value || '', style: { width: '100%' } });
  ta.addEventListener('change', () => {
    world.setNote(kind, id, ta.value);
    if (onSaved) onSaved();
  });
  return ta;
}

export function infoTip(el, text) {
  // ПК: подсказка по наведению. Телефон: по долгому нажатию (≈0.5 с), без мешающего контекстного меню.
  el.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') showTooltip(text, e.clientX, e.clientY); });
  el.addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') showTooltip(text, e.clientX, e.clientY); });
  el.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') hideTooltip(); });
  let timer = null;
  const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } hideTooltip(); };
  el.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    if (!t) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      showTooltip(text, t.clientX, t.clientY);
      try { el.classList.add('tip-open'); } catch {}
    }, 480);
  }, { passive: true });
  el.addEventListener('touchmove', cancel, { passive: true });
  el.addEventListener('touchend', () => { setTimeout(cancel, 2200); }, { passive: true });
  el.addEventListener('touchcancel', cancel, { passive: true });
  el.addEventListener('contextmenu', (e) => { if (e.pointerType === 'touch' || 'ontouchstart' in window) e.preventDefault(); });
}

// ================================================================ Inspector
export function renderInspector(game) {
  const root = document.getElementById('inspector');
  if (!root) return;
  const world = game.world;
  if (!world) { root.classList.add('hidden'); root.innerHTML = ''; game.onInspectorRendered?.(); return; }
  root.classList.remove('hidden');
  root.innerHTML = '';
  let insp = game.inspector;
  if (!insp) insp = { kind: 'nation', id: world.selectedNationId };
  if (insp.kind === 'nation') {
    if (!world.nations[insp.id]) {
      // если нация исчезла — показываем выбранную или пусто
      if (world.selectedNationId && world.nations[world.selectedNationId]) insp = { kind: 'nation', id: world.selectedNationId };
      else insp = { kind: 'none' };
    }
  } else if (insp.kind === 'origin') { if (!world.origins[insp.id]) insp = { kind: 'none' }; }
  else if (insp.kind === 'faith') { if (!world.faiths[insp.id]) insp = { kind: 'none' }; }
  else if (insp.kind === 'group') { if (!world.groups[insp.id]) insp = { kind: 'none' }; }
  else if (insp.kind === 'fort') { if (!world.forts.find(f => f.id === insp.id)) insp = { kind: 'none' }; }
  else if (insp.kind === 'marker') { if (!world.markers.find(m => m.id === insp.id)) insp = { kind: 'none' }; }
  game.inspector = insp;
  const inspKey = insp.kind + ':' + insp.id;
  if (game._inspKey !== inspKey) { game._inspKey = inspKey; game._inspExpanded = false; game._inspCollapsed = false; }
  if (insp.kind === 'none') {
    root.appendChild(h('div', { class: 'empty-hint', text: 'Кликните по нации на карте, чтобы открыть инспектор.' }));
    game.onInspectorRendered?.();
    return;
  }
  if (insp.kind === 'nation') renderNationInspector(game, root, world.nations[insp.id]);
  else if (insp.kind === 'origin') renderOriginInspector(game, root, world.origins[insp.id]);
  else if (insp.kind === 'faith') renderFaithInspector(game, root, world.faiths[insp.id]);
  else if (insp.kind === 'group') renderGroupInspector(game, root, world.groups[insp.id]);
  else if (insp.kind === 'fort') renderFortInspector(game, root, world.forts.find(f => f.id === insp.id));
  else if (insp.kind === 'marker') renderMarkerInspector(game, root, world.markers.find(m => m.id === insp.id));
  game.onInspectorRendered?.();
}

function inspectorHeader(game, title, color, kind, id) {
  const world = game.world;
  // На мобильной раскладке в свёрнутой панели показываем имя нации вместо заголовка «Nation Inspector».
  let headTitle = title;
  if (kind === 'nation' && game.mobile && game.mobile.active) {
    const n = world && world.nations && world.nations[id];
    if (n) headTitle = n.name;
  }
  const head = h('h2', {}, color ? swatch(color) : null, h('span', { text: headTitle }));
  const collapse = h('button', { class: 'btn btn-ghost btn-sm insp-collapse', type: 'button', text: game._inspCollapsed ? '▸' : '▾', title: game._inspCollapsed ? 'Развернуть' : 'Свернуть', 'aria-label': game._inspCollapsed ? 'Развернуть' : 'Свернуть' });
  collapse.addEventListener('click', (e) => { e.stopPropagation(); game._inspCollapsed = !game._inspCollapsed; renderInspector(game); });
  head.insertBefore(collapse, null);
  const close = h('button', { class: 'btn btn-ghost btn-sm close-x', text: '✕', title: 'Закрыть инспектор' });
  close.addEventListener('click', () => {
    if (kind === 'nation') {
      if (world.selectedNationId) { game.inspector = { kind: 'nation', id: world.selectedNationId }; }
      else game.inspector = null;
    } else game.inspector = null;
    renderInspector(game);
  });
  head.appendChild(close);
  return head;
}

function renderNationInspector(game, root, n) {
  const world = game.world;
  root.appendChild(inspectorHeader(game, T.nation, n.color, 'nation', n.id));
  if (game._inspCollapsed) return;

  // Имя
  const nameRow = h('div', { class: 'insp-row' });
  const nameInp = h('input', { class: 'input grow', type: 'text', value: n.name, maxlength: 48, title: 'Имя нации' });
  nameInp.addEventListener('change', () => {
    const v = validateName(nameInp.value, { max: 48, label: 'Имя нации' });
    if (!v.ok) { toast(v.error, 'warn'); nameInp.value = n.name; return; }
    n.name = v.value;
    game.onWorldChanged({ borders: false, labels: true });
    renderInspector(game);
  });
  nameRow.append(h('label', { text: 'Имя' }), nameInp);
  root.appendChild(nameRow);

  // Цвет
  const colorRow = h('div', { class: 'insp-row' });
  const colorInp = h('input', { type: 'color', value: n.color, title: 'Цвет нации' });
  colorInp.addEventListener('input', () => {
    n.color = colorInp.value;
    game.onWorldChanged({ borders: false, labels: true, fullTerritory: true });
  });
  colorInp.addEventListener('change', () => renderInspector(game));
  colorRow.append(h('label', { text: 'Цвет' }), colorInp);
  root.appendChild(colorRow);

  // Площадь и статус
  const statusRow = h('div', { class: 'insp-row' });
  const statusTxt = n.isTribe ? 'Племя (кочевое)' : 'Оседлая нация';
  statusRow.append(h('label', { text: 'Площадь' }), h('span', { class: 'val', text: `${n.area} клеток · ${statusTxt}` }));
  root.appendChild(statusRow);

  // Лидер
  root.appendChild(sectionTitle('Лидер'));
  const traitId = n.leader.traits[0];
  const trait = TRAIT_MAP[traitId] || { name: traitId, ru: traitId, desc: '' };
  const traitBal = BALANCE.traits[traitId] || {};
  const chip = h('span', { class: 'trait-chip', text: trait.ru || trait.name });
  infoTip(chip, `<b>${trait.ru || trait.name}</b><br>${trait.desc}`);
  root.appendChild(h('div', { class: 'insp-row' },
    h('label', { text: 'Имя' }),
    h('span', { class: 'val', text: n.leader.name })));
  root.appendChild(h('div', { class: 'insp-row' },
    h('label', { text: 'Черта' }), chip));
  // Компактный вид по умолчанию: имя, площадь и лидер; остальное — по кнопке «Подробнее».
  if (!game._inspExpanded && !(game.mobile && game.mobile.active)) {
    const moreBtn = h('button', { class: 'btn btn-sm insp-more', type: 'button', text: 'Подробнее ▾', title: 'Показать все параметры нации' });
    moreBtn.addEventListener('click', () => { game._inspExpanded = true; renderInspector(game); });
    root.appendChild(moreBtn);
    return;
  }
  const dpMult = traitBal.dp ?? 1;
  root.appendChild(h('div', { class: 'insp-row' },
    h('label', { text: T.drawPower }),
    h('span', { class: 'val', text: `×${dpMult.toFixed(2)}` })));
  root.appendChild(h('div', { class: 'insp-row' },
    h('label', { text: 'Лет у власти' }),
    h('span', { class: 'val', text: String(n.leader.yearsInPower || 0) })));
  root.appendChild(h('div', { class: 'insp-row' },
    h('label', { text: 'Присоединено клеток' }),
    h('span', { class: 'val', text: String(n.leader.areaGained || 0) })));

  // Tribe / settled
  const tribeLbl = h('label', { class: 'check' });
  const tribeChk = h('input', { type: 'checkbox', checked: !!n.isTribe });
  tribeChk.addEventListener('change', () => {
    n.isTribe = tribeChk.checked;
    world.notify(n.isTribe ? `${n.name} становится кочевым племенем.` : `${n.name} оседает и становится обычной нацией.`, 'info');
    game.audio.play('click');
    game.refreshUI();
  });
  tribeLbl.append(tribeChk, ' Кочевое племя');
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Тип' }), tribeLbl));

  // Запрет религии
  const noFaithLbl = h('label', { class: 'check' });
  const noFaithChk = h('input', { type: 'checkbox', checked: !!n.noFoundReligion });
  noFaithChk.addEventListener('change', () => {
    n.noFoundReligion = noFaithChk.checked;
    game.audio.play('click');
    game.refreshUI();
  });
  noFaithLbl.append(noFaithChk, ' Не может основывать религию');
  root.appendChild(noFaithLbl);

  // Origin
  const originSel = h('select', {});
  for (const o of Object.values(world.origins)) originSel.appendChild(h('option', { value: String(o.id), text: o.name, selected: o.id === n.originId }));
  originSel.addEventListener('change', () => {
    n.originId = Number(originSel.value);
    game.onWorldChanged({ borders: false, labels: true, fullTerritory: true });
    renderInspector(game);
  });
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: T.origin }), originSel));

  // Faith
  const faithSel = h('select', {});
  faithSel.appendChild(h('option', { value: '0', text: '— нет религии —', selected: !n.faithId }));
  for (const f of Object.values(world.faiths)) faithSel.appendChild(h('option', { value: String(f.id), text: f.name, selected: f.id === n.faithId }));
  faithSel.addEventListener('change', () => {
    n.faithId = Number(faithSel.value) || null;
    game.onWorldChanged({ borders: false, labels: true, fullTerritory: true });
    renderInspector(game);
  });
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: T.faith }), faithSel));

  // Group
  const groupSel = h('select', {});
  groupSel.appendChild(h('option', { value: '0', text: '— без группы —', selected: !n.groupId }));
  for (const g of Object.values(world.groups)) groupSel.appendChild(h('option', { value: String(g.id), text: `${g.name} (${GROUP_STATES[g.state].name})`, selected: g.id === n.groupId }));
  groupSel.addEventListener('change', () => {
    const gid = Number(groupSel.value);
    if (n.groupId) world.removeFromGroup(n.groupId, n.id);
    if (gid) world.addToGroup(gid, n.id);
    game.onWorldChanged({ borders: false, labels: true, fullTerritory: true });
    renderInspector(game);
  });
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: T.group }), groupSel));

  // Заметка
  root.appendChild(sectionTitle('Заметка'));
  root.appendChild(noteArea(world, 'nation', n.id, n.notes));

  // Кнопки
  const btnRow = h('div', { class: 'row gap wrap', style: { marginTop: '0.6em' } });
  if (world.selectedNationId !== n.id) {
    const selBtn = h('button', { class: 'btn btn-primary btn-sm', text: T.select });
    selBtn.addEventListener('click', () => {
      world.selectNation(n.id);
      game.audio.play('select');
      game.refreshUI();
      game.renderer?.flyToNation(n.id);
    });
    btnRow.appendChild(selBtn);
  }
  const delBtn = h('button', { class: 'btn btn-danger btn-sm', text: 'Удалить нацию' });
  delBtn.addEventListener('click', async () => {
    const ok = await confirmDialog('Удалить нацию?', `Нация «${n.name}» будет стёрта с карты и перемещена в список исчезнувших. Это действие нельзя отменить.`, { okText: 'Удалить', danger: true });
    if (!ok) return;
    world.deleteNation(n.id);
    game.inspector = null;
    game.onWorldChanged({ borders: true, labels: true });
    game.refreshUI();
  });
  btnRow.appendChild(delBtn);
  root.appendChild(btnRow);
  if (game._inspExpanded && !(game.mobile && game.mobile.active)) {
    const lessBtn = h('button', { class: 'btn btn-sm btn-ghost insp-more', type: 'button', text: 'Свернуть ▴', title: 'Оставить только имя, площадь и лидера' });
    lessBtn.addEventListener('click', () => { game._inspExpanded = false; renderInspector(game); });
    root.appendChild(lessBtn);
  }
}

function renderOriginInspector(game, root, o) {
  const world = game.world;
  root.appendChild(inspectorHeader(game, T.origin, o.color, 'origin', o.id));
  const nameInp = h('input', { class: 'input grow', type: 'text', value: o.name, maxlength: 48 });
  nameInp.addEventListener('change', () => {
    const v = validateName(nameInp.value, { max: 48, label: 'Имя происхождения' });
    if (!v.ok) { toast(v.error, 'warn'); nameInp.value = o.name; return; }
    o.name = v.value;
    game.onWorldChanged({ borders: false, labels: true });
    renderInspector(game);
  });
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Имя' }), nameInp));
  const colorInp = h('input', { type: 'color', value: o.color, title: 'Цвет происхождения' });
  colorInp.addEventListener('input', () => { o.color = colorInp.value; game.onWorldChanged({ borders: false, labels: true, fullTerritory: true }); });
  colorInp.addEventListener('change', () => renderInspector(game));
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Цвет' }), colorInp));
  const cul = CULTURES.find(c => c.id === o.cultureId);
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Культура' }), h('span', { class: 'val', text: cul ? (cul.ru || cul.name) : '—' })));
  const members = Object.values(world.nations).filter(n => n.originId === o.id);
  const area = members.reduce((s, n) => s + n.area, 0);
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Наций / площадь' }), h('span', { class: 'val', text: `${members.length} / ${area} клеток` })));
  root.appendChild(sectionTitle('Нации'));
  if (!members.length) root.appendChild(h('div', { class: 'empty-hint', text: 'Нет наций с этим происхождением.' }));
  for (const n of members) {
    const b = h('button', { class: 'btn btn-sm btn-ghost', style: { margin: '0.1em 0.15em 0.1em 0' } }, swatch(n.color), n.name);
    b.addEventListener('click', () => { game.inspector = { kind: 'nation', id: n.id }; renderInspector(game); });
    root.appendChild(b);
  }
  root.appendChild(sectionTitle('Заметка'));
  root.appendChild(noteArea(world, 'origin', o.id, o.notes));
}

function renderFaithInspector(game, root, f) {
  const world = game.world;
  root.appendChild(inspectorHeader(game, T.faith, f.color, 'faith', f.id));
  const nameInp = h('input', { class: 'input grow', type: 'text', value: f.name, maxlength: 48 });
  nameInp.addEventListener('change', () => {
    const v = validateName(nameInp.value, { max: 48, label: 'Имя религии' });
    if (!v.ok) { toast(v.error, 'warn'); nameInp.value = f.name; return; }
    f.name = v.value;
    game.onWorldChanged({ borders: false, labels: true });
    renderInspector(game);
  });
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Имя' }), nameInp));
  const colorInp = h('input', { type: 'color', value: f.color, title: 'Цвет религии' });
  colorInp.addEventListener('input', () => { f.color = colorInp.value; game.onWorldChanged({ borders: false, labels: true, fullTerritory: true }); });
  colorInp.addEventListener('change', () => renderInspector(game));
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Цвет' }), colorInp));
  const founder = f.foundedBy ? world.nations[f.foundedBy] || world.deadNations.find(d => d.name && false) : null;
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Основана' }), h('span', { class: 'val', text: founder ? founder.name : '—' })));
  const members = Object.values(world.nations).filter(n => n.faithId === f.id);
  const area = members.reduce((s, n) => s + n.area, 0);
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Наций / площадь' }), h('span', { class: 'val', text: `${members.length} / ${area} клеток` })));
  root.appendChild(sectionTitle('Нации'));
  if (!members.length) root.appendChild(h('div', { class: 'empty-hint', text: 'Нет наций с этой религией.' }));
  for (const n of members) {
    const b = h('button', { class: 'btn btn-sm btn-ghost', style: { margin: '0.1em 0.15em 0.1em 0' } }, swatch(n.color), n.name);
    b.addEventListener('click', () => { game.inspector = { kind: 'nation', id: n.id }; renderInspector(game); });
    root.appendChild(b);
  }
  root.appendChild(sectionTitle('Заметка'));
  root.appendChild(noteArea(world, 'faith', f.id, f.notes));
}

function largestNationOf(world, members) {
  let best = null;
  for (const id of members) {
    const n = world.nations[id];
    if (!n) continue;
    if (!best || n.area > best.area) best = n;
  }
  return best;
}

function renderGroupInspector(game, root, g) {
  const world = game.world;
  root.appendChild(inspectorHeader(game, T.group, g.color, 'group', g.id));
  const nameInp = h('input', { class: 'input grow', type: 'text', value: g.name, maxlength: 48 });
  nameInp.addEventListener('change', () => {
    const v = validateName(nameInp.value, { max: 48, label: 'Имя группы' });
    if (!v.ok) { toast(v.error, 'warn'); nameInp.value = g.name; return; }
    g.name = v.value;
    game.onWorldChanged({ borders: false, labels: true });
    renderInspector(game);
  });
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Имя' }), nameInp));
  const colorInp = h('input', { type: 'color', value: g.color, title: 'Цвет группы' });
  colorInp.addEventListener('input', () => { g.color = colorInp.value; game.onWorldChanged({ borders: false, labels: true, fullTerritory: true }); });
  colorInp.addEventListener('change', () => renderInspector(game));
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Цвет' }), colorInp));

  // Состояние
  const stateSel = h('select', {});
  for (const [sid, st] of Object.entries(GROUP_STATES)) stateSel.appendChild(h('option', { value: sid, text: `${st.name} (${st.ru})`, selected: sid === g.state }));
  stateSel.addEventListener('change', () => {
    world.setGroupState(g.id, stateSel.value);
    world.notify(`Группа ${g.name}: статус ${GROUP_STATES[stateSel.value].name}.`, 'info');
    game.onWorldChanged({ borders: false, labels: true, fullTerritory: true });
    renderInspector(game);
  });
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Статус' }), stateSel));
  root.appendChild(h('div', { class: 'small muted', text: GROUP_STATES[g.state].desc }));

  // Крупнейшая нация / лидер
  const members = g.members.filter(id => world.nations[id]);
  const largest = largestNationOf(world, members);
  root.appendChild(h('div', { class: 'insp-row' },
    h('label', { text: 'Крупнейшая нация' }),
    h('span', { class: 'val', text: largest ? `${largest.name} — лидер ${largest.leader.name}` : '—' })));
  const area = members.reduce((s, id) => s + world.nations[id].area, 0);
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Участников / площадь' }), h('span', { class: 'val', text: `${members.length} / ${area} клеток` })));

  root.appendChild(sectionTitle('Участники'));
  if (!members.length) root.appendChild(h('div', { class: 'empty-hint', text: 'В группе пока нет наций.' }));
  for (const n of members.map(id => world.nations[id])) {
    const row = h('div', { class: 'insp-row' },
      h('button', { class: 'btn btn-sm btn-ghost', onclick: () => { game.inspector = { kind: 'nation', id: n.id }; renderInspector(game); } }, swatch(n.color), n.name),
      h('button', { class: 'btn btn-sm btn-ghost', text: '✕', title: 'Исключить из группы' }));
    row.lastChild.addEventListener('click', () => {
      world.removeFromGroup(g.id, n.id);
      world.notify(`${n.name} исключена из группы ${g.name}.`, 'info');
      game.onWorldChanged({ borders: false, labels: true, fullTerritory: true });
      renderInspector(game);
    });
    root.appendChild(row);
  }
  // Добавить нацию
  const addRow = h('div', { class: 'row gap', style: { marginTop: '0.3em' } });
  const addSel = h('select', { class: 'grow' });
  const free = Object.values(world.nations).filter(n => n.groupId !== g.id);
  addSel.appendChild(h('option', { value: '', text: free.length ? '— добавить нацию —' : '— все нации уже в группе —' }));
  for (const n of free) addSel.appendChild(h('option', { value: String(n.id), text: `${n.name}${n.groupId ? ' (перевести из другой группы)' : ''}` }));
  const addBtn = h('button', { class: 'btn btn-sm', text: 'Добавить' });
  addBtn.addEventListener('click', () => {
    const nid = Number(addSel.value);
    if (!nid) return;
    world.addToGroup(g.id, nid);
    world.notify(`${world.nations[nid].name} добавлена в группу ${g.name}.`, 'info');
    game.onWorldChanged({ borders: false, labels: true, fullTerritory: true });
    renderInspector(game);
  });
  addRow.append(addSel, addBtn);
  root.appendChild(addRow);

  root.appendChild(sectionTitle('Заметка'));
  root.appendChild(noteArea(world, 'group', g.id, g.notes));

  const delBtn = h('button', { class: 'btn btn-danger btn-sm', style: { marginTop: '0.6em' }, text: 'Удалить группу' });
  delBtn.addEventListener('click', async () => {
    const ok = await confirmDialog('Удалить группу?', `Группа «${g.name}» будет удалена. Нации останутся на карте без группы.`, { okText: 'Удалить', danger: true });
    if (!ok) return;
    world.deleteGroup(g.id);
    world.notify(`Группа ${g.name} удалена.`, 'info');
    game.inspector = null;
    game.onWorldChanged({ borders: false, labels: true, fullTerritory: true });
    game.refreshUI();
  });
  root.appendChild(delBtn);
}

function renderFortInspector(game, root, f) {
  const world = game.world;
  root.appendChild(inspectorHeader(game, T.fort, '#f0b24a', 'fort', f.id));
  const owner = f.nationId ? world.nations[f.nationId] : null;
  const nameInp = h('input', { class: 'input grow', type: 'text', value: f.name, maxlength: 48 });
  nameInp.addEventListener('change', () => { f.name = nameInp.value.trim() || f.name; game.onWorldChanged({ borders: false, labels: true }); });
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Имя' }), nameInp));
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Владелец' }), h('span', { class: 'val', text: owner ? owner.name : '—' })));
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Радиус защиты' }), h('span', { class: 'val', text: `${Math.round(f.radius)} px (+${Math.round(BALANCE.cost.fortPerFort * 100)}% за форт, макс +${Math.round(BALANCE.cost.fortCap * 100)}%)` })));
  root.appendChild(sectionTitle('Заметка'));
  root.appendChild(noteArea(world, 'fort', f.id, f.notes));
  const del = h('button', { class: 'btn btn-danger btn-sm', style: { marginTop: '0.6em' }, text: 'Снести форт' });
  del.addEventListener('click', () => {
    world.removeFort(f.id);
    world.notify(`Форт «${f.name}» снесён.`, 'info');
    game.inspector = null;
    game.onWorldChanged({ borders: false, labels: true });
    game.refreshUI();
  });
  root.appendChild(del);
}

function renderMarkerInspector(game, root, m) {
  const world = game.world;
  root.appendChild(inspectorHeader(game, T.marker, '#6fb3ff', 'marker', m.id));
  const nameInp = h('input', { class: 'input grow', type: 'text', value: m.name, maxlength: 48 });
  nameInp.addEventListener('change', () => { m.name = nameInp.value.trim() || m.name; game.onWorldChanged({ borders: false, labels: true }); });
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Имя' }), nameInp));
  const iconSel = h('select', {});
  for (const ic of ['★', '◆', '▲', '●', '✦', '⚑']) iconSel.appendChild(h('option', { value: ic, text: ic, selected: ic === m.icon }));
  iconSel.addEventListener('change', () => { m.icon = iconSel.value; game.onWorldChanged({ borders: false, labels: true }); });
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Иконка' }), iconSel));
  root.appendChild(sectionTitle('Заметка'));
  root.appendChild(noteArea(world, 'marker', m.id, m.notes));
  const del = h('button', { class: 'btn btn-danger btn-sm', style: { marginTop: '0.6em' }, text: 'Удалить маркер' });
  del.addEventListener('click', () => {
    world.removeMarker(m.id);
    game.inspector = null;
    game.onWorldChanged({ borders: false, labels: true });
    game.refreshUI();
  });
  root.appendChild(del);
}

// ================================================================ Lists modal
export function openListsModal(game) {
  const world = game.world;
  if (!world) return;
  const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Поиск по названиям...', autocomplete: 'off' });
  body.appendChild(search);
  const content = h('div');
  body.appendChild(content);

  const render = () => {
    const q = search.value.trim().toLowerCase();
    content.innerHTML = '';
    const match = (name) => !q || name.toLowerCase().includes(q);
    // Нации
    content.appendChild(h('div', { class: 'section-title', text: `Нации (${Object.keys(world.nations).length})` }));
    const nations = Object.values(world.nations).filter(n => match(n.name)).sort((a, b) => b.area - a.area);
    if (!nations.length) content.appendChild(h('div', { class: 'empty-list', text: 'Нет наций.' }));
    for (const n of nations) {
      const trait = TRAIT_MAP[n.leader.traits[0]];
      const row = h('button', { class: 'vitem' },
        swatch(n.color),
        h('span', { class: 'vgrow' }, h('div', { class: 'vtitle', text: n.name + (n.isTribe ? ' ⛺' : '') }), h('div', { class: 'vsub', text: `${n.area} клеток · лидер ${n.leader.name} (${trait ? trait.name : '—'})` })));
      row.addEventListener('click', () => {
        world.selectNation(n.id);
        game.inspector = { kind: 'nation', id: n.id };
        game.audio.play('select');
        renderInspector(game);
        game.refreshUI();
        game.renderer?.flyToNation(n.id);
        modal.close();
      });
      content.appendChild(row);
    }
    // Происхождения
    content.appendChild(h('div', { class: 'section-title', text: `Происхождения (${Object.keys(world.origins).length})` }));
    for (const o of Object.values(world.origins).filter(o => match(o.name))) {
      const cnt = Object.values(world.nations).filter(n => n.originId === o.id).length;
      const row = h('button', { class: 'vitem' }, swatch(o.color),
        h('span', { class: 'vgrow' }, h('div', { class: 'vtitle', text: o.name }), h('div', { class: 'vsub', text: `наций: ${cnt}` })));
      row.addEventListener('click', () => { game.inspector = { kind: 'origin', id: o.id }; renderInspector(game); modal.close(); });
      content.appendChild(row);
    }
    // Религии
    content.appendChild(h('div', { class: 'section-title', text: `Религии (${Object.keys(world.faiths).length})` }));
    if (!Object.keys(world.faiths).length) content.appendChild(h('div', { class: 'empty-list', text: 'Религий пока нет.' }));
    for (const f of Object.values(world.faiths).filter(f => match(f.name))) {
      const cnt = Object.values(world.nations).filter(n => n.faithId === f.id).length;
      const row = h('button', { class: 'vitem' }, swatch(f.color),
        h('span', { class: 'vgrow' }, h('div', { class: 'vtitle', text: f.name }), h('div', { class: 'vsub', text: `наций: ${cnt}` })));
      row.addEventListener('click', () => { game.inspector = { kind: 'faith', id: f.id }; renderInspector(game); modal.close(); });
      content.appendChild(row);
    }
    // Группы
    const head = h('div', { class: 'row gap', style: { marginTop: '0.7em' } },
      h('div', { class: 'section-title grow', style: { margin: 0 }, text: `Группы (${Object.keys(world.groups).length})` }));
    const addBtn = h('button', { class: 'btn btn-sm btn-primary', text: '+ Новая группа' });
    addBtn.addEventListener('click', async () => {
      const res = await promptDialog({
        title: 'Новая группа', label: 'Название группы', value: `Союз ${Object.keys(world.groups).length + 1}`,
        validate: (v) => validateName(v, { max: 40, label: 'Название группы' }),
      });
      if (res == null) return;
      const g = world.createGroup({ name: res });
      world.notify(`Создана группа ${g.name}.`, 'ok');
      game.inspector = { kind: 'group', id: g.id };
      game.onWorldChanged({ borders: false, labels: true, fullTerritory: true });
      renderInspector(game);
      modal.close();
    });
    head.appendChild(addBtn);
    content.appendChild(head);
    if (!Object.keys(world.groups).length) content.appendChild(h('div', { class: 'empty-list', text: 'Групп пока нет. Создайте группу и добавьте в неё нации.' }));
    for (const g of Object.values(world.groups).filter(g => match(g.name))) {
      const row = h('button', { class: 'vitem' }, swatch(g.color),
        h('span', { class: 'vgrow' }, h('div', { class: 'vtitle', text: g.name }), h('div', { class: 'vsub', text: `${GROUP_STATES[g.state].ru} · участников: ${g.members.length}` })));
      row.addEventListener('click', () => { game.inspector = { kind: 'group', id: g.id }; renderInspector(game); modal.close(); });
      content.appendChild(row);
    }
    // Форты и маркеры
    content.appendChild(h('div', { class: 'section-title', text: `Форты (${world.forts.length})` }));
    if (!world.forts.length) content.appendChild(h('div', { class: 'empty-list', text: 'Фортов нет.' }));
    for (const f of world.forts.filter(f => match(f.name))) {
      const row = h('button', { class: 'vitem' }, h('span', { class: 'vicon', text: '🏰' }),
        h('span', { class: 'vgrow' }, h('div', { class: 'vtitle', text: f.name }), h('div', { class: 'vsub', text: `владелец: ${world.nations[f.nationId]?.name || '—'} · радиус ${Math.round(f.radius)} px` })));
      row.addEventListener('click', () => { game.inspector = { kind: 'fort', id: f.id }; renderInspector(game); modal.close(); });
      content.appendChild(row);
    }
    content.appendChild(h('div', { class: 'section-title', text: `Маркеры (${world.markers.length})` }));
    if (!world.markers.length) content.appendChild(h('div', { class: 'empty-list', text: 'Маркеров нет.' }));
    for (const m of world.markers.filter(m => match(m.name))) {
      const row = h('button', { class: 'vitem' }, h('span', { class: 'vicon', text: m.icon }),
        h('span', { class: 'vgrow' }, h('div', { class: 'vtitle', text: m.name }), h('div', { class: 'vsub', text: 'маркер' })));
      row.addEventListener('click', () => { game.inspector = { kind: 'marker', id: m.id }; renderInspector(game); modal.close(); });
      content.appendChild(row);
    }
  };
  search.addEventListener('input', render);
  render();
  const modal = openModal({ title: 'Списки: нации, происхождения, религии, группы, форты и маркеры', body, wide: true });
}

// ================================================================ Dead Nations
export function revivalAvailability(world) {
  const a = world.turn && world.turn.action;
  if (!a) return { kind: null };
  if (a.kind === 'await_create' && a.cardKind === 'new_nation') return { kind: 'new_nation' };
  if (a.kind === 'split') return { kind: 'split' };
  return { kind: null };
}

export async function reviveFromDead(game, deadIndex, viaDeathList = true) {
  const world = game.world;
  const avail = revivalAvailability(world);
  const dead = world.deadNations[deadIndex];
  if (!dead) return null;
  if (avail.kind === 'new_nation') {
    const nation = world.reviveNation(deadIndex);
    if (!nation) return null;
    world.beginNationDrawing(nation.id, BALANCE.drawPower.newNation);
    game.audio.play('ok');
    game.onWorldChanged({ borders: true, labels: true });
    game.refreshUI();
    game.renderer?.flyToNation(nation.id);
    return nation;
  }
  if (avail.kind === 'split') {
    game.pendingSplitRevive = deadIndex;
    if (viaDeathList) toast(`Возрождение «${dead.name}»: закрасьте часть территории нации кистью и завершите Split.`, 'info', 4200);
    return dead;
  }
  toast(T.reviveOnlyCard, 'warn');
  return null;
}

export function openDeadModal(game) {
  const world = game.world;
  const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
  const info = h('div', { class: 'small muted' });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Поиск исчезнувших наций...', autocomplete: 'off' });
  const list = h('div', { class: 'vlist', style: { marginTop: '0' } });
  body.append(info, search, list);
  const render = () => {
    const avail = revivalAvailability(world);
    info.textContent = avail.kind ? 'Сейчас можно возродить нацию: нажмите «Возродить».' : 'Возрождение доступно, когда выпадет карта New Nation или Split.';
    const q = search.value.trim().toLowerCase();
    list.innerHTML = '';
    const rows = world.deadNations.map((d, idx) => ({ d, idx })).filter(({ d }) => !q || d.name.toLowerCase().includes(q));
    if (!rows.length) { list.appendChild(h('div', { class: 'empty-list', text: world.deadNations.length ? 'Ничего не найдено.' : 'Пока никто не исчез. Так держать!' })); return; }
    for (const { d, idx } of rows.sort((a, b) => b.d.diedTurn - a.d.diedTurn)) {
      const origin = world.origins[d.originId];
      const item = h('div', { class: 'vitem', style: { cursor: 'default' } },
        swatch(d.color),
        h('span', { class: 'vgrow' },
          h('div', { class: 'vtitle', text: d.name + (d.isTribe ? ' ⛺' : '') }),
          h('div', { class: 'vsub', text: `погибла на ходу ${d.diedTurn} · происхождение: ${origin ? origin.name : '—'} · лидер: ${d.leader?.name || '—'}` })),
        h('span', { class: 'vactions' }));
      const btn = h('button', { class: 'btn btn-sm btn-primary', text: 'Возродить', disabled: !avail.kind });
      btn.addEventListener('click', async () => {
        const nation = await reviveFromDead(game, idx, true);
        if (nation) render();
      });
      item.querySelector('.vactions').appendChild(btn);
      list.appendChild(item);
    }
  };
  search.addEventListener('input', render);
  render();
  const modal = openModal({ title: `${T.deadNations} (${world.deadNations.length})`, body });
  return modal;
}

// ================================================================ Notebook
export function openNotebookModal(game) {
  const world = game.world;
  const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.4em' } });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Поиск по заметкам и названиям...', autocomplete: 'off' });
  body.appendChild(search);
  const content = h('div');
  body.appendChild(content);
  const blocks = [
    { title: 'Нации', kind: 'nation', items: Object.values(world.nations) },
    { title: 'Происхождения', kind: 'origin', items: Object.values(world.origins) },
    { title: 'Религии', kind: 'faith', items: Object.values(world.faiths) },
    { title: 'Группы', kind: 'group', items: Object.values(world.groups) },
    { title: 'Форты', kind: 'fort', items: world.forts },
    { title: 'Маркеры', kind: 'marker', items: world.markers },
  ];
  const render = () => {
    const q = search.value.trim().toLowerCase();
    content.innerHTML = '';
    let any = false;
    for (const b of blocks) {
      const items = b.items.filter(it => !q || (it.name || '').toLowerCase().includes(q) || (it.notes || '').toLowerCase().includes(q));
      const withNotes = items.filter(it => q || (it.notes && it.notes.trim()));
      if (!withNotes.length) continue;
      any = true;
      content.appendChild(h('div', { class: 'section-title', text: `${b.title} (${withNotes.length})` }));
      for (const it of withNotes) {
        const row = h('div', { class: 'vitem', style: { cursor: 'default', flexDirection: 'column', alignItems: 'stretch', gap: '0.25em' } });
        const top = h('div', { class: 'row gap' }, it.color ? swatch(it.color) : null, h('span', { class: 'vtitle', text: it.name }));
        const openBtn = h('button', { class: 'btn btn-sm btn-ghost', style: { marginLeft: 'auto' }, text: 'Открыть' });
        openBtn.addEventListener('click', () => { game.inspector = { kind: b.kind, id: it.id }; renderInspector(game); modal.close(); });
        top.appendChild(openBtn);
        row.append(top, noteArea(world, b.kind, it.id, it.notes));
        content.appendChild(row);
      }
    }
    if (!any) content.appendChild(h('div', { class: 'empty-list', text: q ? 'Ничего не найдено.' : 'Заметок пока нет — откройте инспектор любой сущности и напишите заметку.' }));
  };
  search.addEventListener('input', render);
  render();
  const modal = openModal({ title: T.notebook, body, wide: true });
  return modal;
}

// ================================================================ Leaderboard
export function openLeaderboardModal(game) {
  const world = game.world;
  const state = { kind: 'nations', sort: 'area' };
  const kinds = [
    { id: 'nations', label: 'Нации' }, { id: 'faiths', label: 'Религии' },
    { id: 'origins', label: 'Происхождения' }, { id: 'groups', label: 'Группы' },
  ];
  const kindRow = h('div', { class: 'row gap wrap' });
  const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
  const tableWrap = h('div', { style: { overflowX: 'auto' } });
  body.append(kindRow, tableWrap);
  const render = () => {
    kindRow.innerHTML = '';
    for (const k of kinds) {
      const b = h('button', { class: `btn btn-sm ${state.kind === k.id ? 'active' : ''}`, text: k.label });
      b.addEventListener('click', () => { state.kind = k.id; render(); });
      kindRow.appendChild(b);
    }
    const rows = world.leaderboard(state.kind);
    const totalArea = rows.reduce((s, r) => s + r.area, 0) || 1;
    if (state.sort === 'members') rows.sort((a, b) => b.members - a.members || b.area - a.area || a.name.localeCompare(b.name));
    tableWrap.innerHTML = '';
    if (!rows.length) { tableWrap.appendChild(h('div', { class: 'empty-list', text: 'Нет данных.' })); return; }
    const table = h('table', { class: 'lb' });
    const thead = h('thead', {}, h('tr', {},
      h('th', { text: '#' }),
      h('th', { text: 'Название' }),
      h('th', { class: 'num', text: `Площадь (${state.sort === 'area' ? '▼' : 'сорт.'})`, title: 'Сортировать по площади', onclick: () => { state.sort = 'area'; render(); } }),
      h('th', { class: 'num', text: `Доля` }),
      h('th', { class: 'num', text: `Участники (${state.sort === 'members' ? '▼' : 'сорт.'})`, title: 'Сортировать по числу участников', onclick: () => { state.sort = 'members'; render(); } }),
    ));
    const tbody = h('tbody');
    rows.forEach((r, i) => {
      const tr = h('tr', {},
        h('td', { text: String(i + 1) }),
        h('td', {}, swatch(r.color), r.name),
        h('td', { class: 'num', text: String(r.area) }),
        h('td', { class: 'num', text: `${(r.area / totalArea * 100).toFixed(1)}%` }),
        h('td', { class: 'num', text: String(r.members) }),
      );
      if (state.kind === 'nations') tr.style.cursor = 'pointer';
      tr.addEventListener('click', () => {
        const kindMap = { nations: 'nation', faiths: 'faith', origins: 'origin', groups: 'group' };
        game.inspector = { kind: kindMap[state.kind], id: r.id };
        renderInspector(game);
        modal.close();
      });
      tbody.appendChild(tr);
    });
    table.append(thead, tbody);
    tableWrap.appendChild(table);
    tableWrap.appendChild(h('div', { class: 'small muted', style: { marginTop: '0.4em' }, text: 'Клик по строке открывает инспектор. Щелчок по заголовку «Площадь» или «Участники» меняет сортировку.' }));
  };
  render();
  const modal = openModal({ title: T.leaderboard, body, wide: true });
  return modal;
}

// ================================================================ Settings
export function openSettingsModal(game) {
  const body = h('div', {});
  const modal = openModal({ title: T.settings, body, wide: true });
  const rebuild = () => {
    body.innerHTML = '';
    body.appendChild(renderSettings(game, () => game.applySettings(), { onReset: rebuild }));
  };
  rebuild();
  return modal;
}
