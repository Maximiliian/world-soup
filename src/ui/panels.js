// Панели-инспекторы и модальные окна списков, Dead Nations, Notebook, Leaderboard, Settings.
import { BALANCE } from '../config/balance.js';
import {
  CARDS, CARD_MAP, TRAITS, TRAIT_MAP, MAP_MODES, BIOME_NAMES,
} from '../config/content.js';
import {
  h, toast, openModal, confirmDialog, formDialog, showTooltip, hideTooltip, setTooltipsEnabled,
} from './dom.js';
import { textColorFor } from '../core/colors.js';
import { validateName, downloadJSON } from '../core/save.js';
import { renderSettings } from './settings.js';
import { coatOfArmsEl, nationHeraldry, coatOfArmsInfo, HERALDRY_EMBLEM_NAMES } from './heraldry.js';
import { T } from '../config/strings.js';
import { openPactDialog } from './mechanicsUi.js';
import * as Mechanics from '../core/mechanics.js';

function swatch(color) {
  return h('span', { class: 'swatch', style: { background: color } });
}

function sectionTitle(text) { return h('h3', { text }); }

// Шаблоны заметок (п. 98): структура для нации, религии, происхождения, форта или маркера.
export function noteTemplate(kind, item, world = null) {
  const w = item || {};
  const name = w.name || '…';
  const turn = (world && world.turnNumber) || null;
  if (kind === 'nation') {
    return `Основана: ${turn ? 'ход ' + turn : '…'}, ${w.isTribe ? 'кочевое племя' : 'оседлая нация'}.\nПравители: ${w.leader && w.leader.name ? w.leader.name : '—'}.\nВойны и союзы: \nНаследие: `;
  }
  if (kind === 'faith') return `Основатель: ${w.founderName || '—'}.\nДогматы: \nПоследователи: \nНаследие: `;
  if (kind === 'origin') return `Корень: ${name}.\nОтветвления: \nЗемли: \nНаследие: `;
  if (kind === 'fort') return `Построен: \nКем: \nСобытия: `;
  return `Описание: \nСобытия: `;
}

function noteArea(world, kind, id, value, onSaved, item = null) {
  const wrapEl = h('div', { class: 'note-box' });
  const ta = h('textarea', { rows: 3, placeholder: 'Заметка...', value: value || '', style: { width: '100%' } });
  ta.addEventListener('change', () => {
    world.setNote(kind, id, ta.value);
    if (onSaved) onSaved();
  });
  const tpl = h('button', { class: 'btn btn-sm btn-ghost note-tpl', type: 'button', text: 'Шаблон', title: 'Вставить структуру заметки: основание, правители, войны, наследие' });
  tpl.addEventListener('click', () => {
    const text = noteTemplate(kind, item || (kind === 'nation' ? world.nations[id] : kind === 'faith' ? world.faiths[id] : kind === 'origin' ? world.origins[id] : kind === 'fort' ? (world.forts || []).find(f => f.id === id) : (world.markers || []).find(m => m.id === id)), world);
    if (ta.value.trim() && !ta.value.includes(text.split('\n')[0])) ta.value = ta.value.replace(/\s*$/, '') + '\n\n' + text;
    else ta.value = text;
    ta.focus();
    world.setNote(kind, id, ta.value);
    if (onSaved) onSaved();
  });
  wrapEl.append(ta, h('div', { class: 'row gap note-btns' }, tpl));
  return wrapEl;
}

// Быстрое действие «Столица» (п. 95): ставит столицу в центр клеток нации (n.capital = {x, y}).
export function nationCenterPoint(world, n) {
  if (!world || !n || !world.owner || !world.gridW || !world.gridH) return null;
  let sx = 0, sy = 0, cnt = 0;
  const total = world.gridW * world.gridH;
  for (let i = 0; i < total; i++) {
    if (world.owner[i] !== n.id) continue;
    const c = world.cellCenter ? world.cellCenter(i) : null;
    if (!c) continue;
    sx += c.x ?? c[0]; sy += c.y ?? c[1]; cnt++;
  }
  if (!cnt) return null;
  return { x: sx / cnt, y: sy / cnt };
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
  // Держим подсказки (HTML + нативные title) в согласии с настройкой «Подсказки при наведении».
  setTooltipsEnabled(game.settings?.mechanics?.tooltips !== false);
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
  else if (insp.kind === 'fort') { if (!world.forts.find(f => f.id === insp.id)) insp = { kind: 'none' }; }
  else if (insp.kind === 'marker') { if (!world.markers.find(m => m.id === insp.id)) insp = { kind: 'none' }; }
  game.inspector = insp;
  const inspKey = insp.kind + ':' + insp.id;
  if (game._inspKey !== inspKey) { game._inspKey = inspKey; game._inspExpanded = false; game._inspCollapsed = false; }
  if (insp.kind === 'none') {
    const touchUi = document.documentElement.classList.contains('m-layout');
    root.appendChild(h('div', { class: 'empty-hint', text: touchUi ? 'Коснитесь нации на карте, чтобы открыть инспектор.' : 'Кликните по нации на карте, чтобы открыть инспектор.' }));
    game.onInspectorRendered?.();
    return;
  }
  if (insp.kind === 'nation') renderNationInspector(game, root, world.nations[insp.id]);
  else if (insp.kind === 'origin') renderOriginInspector(game, root, world.origins[insp.id]);
  else if (insp.kind === 'faith') renderFaithInspector(game, root, world.faiths[insp.id]);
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

  // Герб нации (п. 12): щит с эмблемой по черте/вере/происхождению и девиз из названия.
  {
    const hd = nationHeraldry(n, world);
    const arm = coatOfArmsEl(n, world, { size: 46 });
    // Задача 16: у библиотечного герба показываем авторство и лицензию, у процедурного — эмблему и поле.
    const hinfo = coatOfArmsInfo(n, world);
    const subText = hinfo.source === 'library'
      ? (hinfo.caption || [hinfo.title, hinfo.author, hinfo.license].filter(Boolean).join(' — '))
      : `${HERALDRY_EMBLEM_NAMES[hd.emblem] || hd.emblem} · ${hd.division === 'plain' ? 'гладкое поле' : 'узорное поле'}`;
    const card = h('div', { class: 'heraldry-card', 'data-heraldry-source': hinfo.source },
      arm,
      h('div', { class: 'heraldry-text' },
        h('div', { class: 'heraldry-motto', text: `«${hd.motto}»` }),
        h('div', { class: 'heraldry-sub small muted', text: subText, title: hinfo.source === 'library' ? subText : '' })));
    root.appendChild(card);
  }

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
  // Задача 14: возраст и годы правления (старые лидеры без полей — терпим, показываем что есть).
  if (Number.isFinite(n.leader.age)) {
    const ageRow = h('div', { class: 'insp-row insp-age', title: T.tips && T.tips.leader ? T.tips.leader : 'Один ход = один год. С возрастом растёт риск смерти; преемник вступает в том же ходу.' },
      h('label', { text: 'Возраст' }),
      h('span', { class: 'val', text: `${n.leader.age} ${Mechanics.yearsWord(n.leader.age)}` }));
    root.appendChild(ageRow);
  }
  let years = 0;
  if (Number.isFinite(n.leader.yearsInPower)) years = Math.max(0, n.leader.yearsInPower);
  else if (Number.isFinite(n.leader.reignStartTurn)) years = Math.max(0, (world.turnNumber || 1) - n.leader.reignStartTurn);
  root.appendChild(h('div', { class: 'insp-row insp-years' },
    h('label', { text: 'Лет у власти' }),
    h('span', { class: 'val', text: `${years} ${Mechanics.yearsWord(years)}` })));
  if (n.heir && typeof n.heir === 'object' && n.heir.name) {
    const heirTxt = Number.isFinite(n.heir.age) ? (Mechanics.heirLabel(n) || n.heir.name) : n.heir.name;
    const heirRow = h('div', { class: 'insp-row insp-heir', title: 'Наследник вступит на престол при следующей смене правителя (карта «Наследник») и сохранит династию и черту' },
      h('label', { text: 'Наследник' }),
      h('span', { class: 'val', text: heirTxt }));
    root.appendChild(heirRow);
  }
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
  // Быстрые действия (п. 95): столица (поставить/снять) и история нации в летописи.
  const capBtn = h('button', { class: `btn btn-sm${n.capital ? ' active' : ''}`, type: 'button', text: n.capital ? '★ Столица стоит' : '☆ Сделать столицей', title: 'Отметить столицу нации (видна в слое «Чудеса и столицы»)' });
  capBtn.addEventListener('click', () => {
    if (n.capital) { delete n.capital; toast(`Столица «${n.name}» снята.`); }
    else {
      const pt = nationCenterPoint(world, n);
      if (!pt) { toast('У нации пока нет территории — столицу поставить некуда.', 'warn'); return; }
      n.capital = { x: pt.x, y: pt.y };
      toast(`Столица «${n.name}» отмечена.`, 'ok');
    }
    game.onWorldChanged?.({ borders: false, labels: false });
    game.renderer?.invalidateAll?.();
    renderInspector(game);
  });
  btnRow.appendChild(capBtn);
  const histBtn = h('button', { class: 'btn btn-sm', type: 'button', text: '📜 История', title: 'Открыть историю нации в летописи мира' });
  histBtn.addEventListener('click', async () => {
    try {
      const m = await import('./chronicle.js');
      if (m && typeof m.openNationHistoryModal === 'function') m.openNationHistoryModal(game, n);
      else toast('История нации пока недоступна.', 'warn');
    } catch (err) { console.warn('history', err); toast('Не удалось открыть историю нации.', 'err'); }
  });
  btnRow.appendChild(histBtn);
  // Приоритет B (механики): столица-механика, пакты/дань, сводка династии/населения/культуры.
  const mech = (game.settings && game.settings.mechanics) || {};
  const summ = typeof game.nationSummary === 'function' ? game.nationSummary(n.id) : null;
  if (summ) {
    const extra = [];
    if (summ.dynasty) extra.push(['Династия', summ.dynasty]);
    if (summ.title) extra.push(['Титул', summ.title]);
    if (summ.nickname) extra.push(['Прозвище', summ.nickname]);
    if (mech.population) extra.push(['Население', String(Math.round(summ.population))]);
    if (mech.culture) extra.push(['Культура', String(Math.round(summ.culture))]);
    if (summ.spices) {
      const names = (BALANCE.spices && BALANCE.spices.names) || {};
      let txt = '';
      if (typeof summ.spices === 'string') txt = summ.spices;
      else if (typeof summ.spices === 'object') {
        txt = Object.keys(summ.spices).filter(k => k !== 'total' && !k.startsWith('_') && Number(summ.spices[k]) > 0).sort((x, y) => summ.spices[y] - summ.spices[x]).slice(0, 4).map(k => `${names[k] || k} ${summ.spices[k]}`).join(', ') || 'нет';
      }
      extra.push(['Приправы', txt]);
    }
    if (summ.capital) extra.push(['Столица', summ.capital.lost ? 'потеряна' : 'есть']);
    else if (summ.capitalLost) extra.push(['Столица', 'потеряна']);
    if (extra.length) {
      const box = h('div', { class: 'insp-mech-summary' });
      for (const [k, v] of extra) box.appendChild(h('div', { class: 'insp-row' }, h('label', { text: k }), h('span', { class: 'val', text: v })));
      root.appendChild(box);
    }
    if (summ.pacts && summ.pacts.length) {
      const names = { border: 'границы', trade: 'торговля', tribute: 'дань' };
      const txt = summ.pacts.map(p => `${names[p.type] || p.type} с ${world.nations[p.a === n.id ? p.b : p.a]?.name || '—'}`).join('; ');
      root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Пакты' }), h('span', { class: 'val', text: txt })));
    }
  }
  if (mech.capitals && typeof game.setCapital === 'function') {
    const reloc = !!n.capital;
    const mechCapBtn = h('button', { class: 'btn btn-sm', type: 'button', text: reloc ? '↪ Перенести столицу' : '🏛 Назначить столицу', title: reloc ? 'Перенести столицу в центр территории (стоит DP)' : 'Назначить столицу государства в центре территории (п. 21)' });
    mechCapBtn.addEventListener('click', () => {
      if (game.setCapital(reloc, n.id)) { toast(reloc ? 'Столица перенесена.' : 'Столица назначена.', 'ok'); renderInspector(game); }
    });
    btnRow.appendChild(mechCapBtn);
  }
  if (mech.pacts && typeof game.makeBorderPact === 'function') {
    const pactBtn = h('button', { class: 'btn btn-sm', type: 'button', text: '🤝 Пакты и дань', title: 'Заключить пакт о границах, торговый пакт или наложить дань (п. 39)' });
    pactBtn.addEventListener('click', () => openPactDialog(game, n));
    btnRow.appendChild(pactBtn);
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
  root.appendChild(h('div', { class: 'insp-row' }, h('label', { text: 'Тип' }), h('span', { class: 'val', text: world.originTypeLabel(o) })));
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
  if (game.settings?.mechanics?.siege && typeof game.siegeFort === 'function') {
    const cost = BALANCE.siege?.cost ?? 900;
    const siegeBtn = h('button', { class: 'btn btn-sm', type: 'button', style: { marginTop: '0.6em', marginRight: '0.4em' }, text: `⚔ Осадить форт (−${cost} DP)`, title: 'Осада разрушает форт за DP выбранной нации (п. 38)' });
    siegeBtn.addEventListener('click', () => {
      if (game.siegeFort(f.id)) { toast(`Форт «${f.name}» осаждён и разрушен.`, 'ok'); game.inspector = null; renderInspector(game); }
    });
    root.appendChild(siegeBtn);
  }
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
  const body = h('div', { class: 'lists-body' });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Поиск по названиям...', autocomplete: 'off' });
  body.appendChild(search);
  const content = h('div', { class: 'lists-sections' });
  body.appendChild(content);

  const render = () => {
    const q = search.value.trim().toLowerCase();
    content.innerHTML = '';
    const match = (name) => !q || name.toLowerCase().includes(q);
    // Секция: заголовок + сетка в 2 колонки (.vlist), ограниченная по высоте.
    const section = (title, emptyText, rows) => {
      content.appendChild(h('div', { class: 'section-title', text: title }));
      if (!rows.length) { content.appendChild(h('div', { class: 'empty-list', text: emptyText })); return null; }
      const grid = h('div', { class: 'vlist lists-grid' });
      for (const r of rows) grid.appendChild(r);
      content.appendChild(grid);
      return grid;
    };
    // Нации
    const nations = Object.values(world.nations).filter(n => match(n.name)).sort((a, b) => b.area - a.area);
    section(`Нации (${Object.keys(world.nations).length})`, 'Нет наций.', nations.map(n => {
      const trait = TRAIT_MAP[n.leader.traits[0]];
      const row = h('button', { class: 'vitem', title: n.name },
        coatOfArmsEl(n, world, { size: 20 }), swatch(n.color),
        h('span', { class: 'vgrow' }, h('div', { class: 'vtitle', text: n.name + (n.isTribe ? ' ⛺' : '') }), h('div', { class: 'vsub', text: `${n.area} клеток · лидер ${n.leader.name}${Number.isFinite(n.leader.age) ? `, ${n.leader.age} ${Mechanics.yearsWord(n.leader.age)}` : ''} (${trait ? (trait.ru || trait.name) : '—'})` })));
      row.addEventListener('click', () => {
        world.selectNation(n.id);
        game.inspector = { kind: 'nation', id: n.id };
        game.audio.play('select');
        renderInspector(game);
        game.refreshUI();
        game.renderer?.flyToNation(n.id);
        modal.close();
      });
      return row;
    }));
    // Происхождения
    const origins = Object.values(world.origins).filter(o => match(o.name));
    section(`Происхождения (${Object.keys(world.origins).length})`, 'Происхождений пока нет.', origins.map(o => {
      const cnt = Object.values(world.nations).filter(n => n.originId === o.id).length;
      const row = h('button', { class: 'vitem', title: o.name }, swatch(o.color),
        h('span', { class: 'vgrow' }, h('div', { class: 'vtitle', text: o.name }), h('div', { class: 'vsub', text: `наций: ${cnt}` })));
      row.addEventListener('click', () => { game.inspector = { kind: 'origin', id: o.id }; renderInspector(game); modal.close(); });
      return row;
    }));
    // Религии
    const faiths = Object.values(world.faiths).filter(f => match(f.name));
    section(`Религии (${Object.keys(world.faiths).length})`, 'Религий пока нет.', faiths.map(f => {
      const cnt = Object.values(world.nations).filter(n => n.faithId === f.id).length;
      const row = h('button', { class: 'vitem', title: f.name }, swatch(f.color),
        h('span', { class: 'vgrow' }, h('div', { class: 'vtitle', text: f.name }), h('div', { class: 'vsub', text: `наций: ${cnt}` })));
      row.addEventListener('click', () => { game.inspector = { kind: 'faith', id: f.id }; renderInspector(game); modal.close(); });
      return row;
    }));
    // Форты и маркеры
    const forts = world.forts.filter(f => match(f.name));
    section(`Форты (${world.forts.length})`, 'Фортов нет.', forts.map(f => {
      const row = h('button', { class: 'vitem', title: f.name }, h('span', { class: 'vicon', text: '🏰' }),
        h('span', { class: 'vgrow' }, h('div', { class: 'vtitle', text: f.name }), h('div', { class: 'vsub', text: `владелец: ${world.nations[f.nationId]?.name || '—'} · радиус ${Math.round(f.radius)} px` })));
      row.addEventListener('click', () => { game.inspector = { kind: 'fort', id: f.id }; renderInspector(game); modal.close(); });
      return row;
    }));
    const markers = world.markers.filter(m => match(m.name));
    section(`Маркеры (${world.markers.length})`, 'Маркеров нет.', markers.map(m => {
      const row = h('button', { class: 'vitem', title: m.name }, h('span', { class: 'vicon', text: m.icon }),
        h('span', { class: 'vgrow' }, h('div', { class: 'vtitle', text: m.name }), h('div', { class: 'vsub', text: 'маркер' })));
      row.addEventListener('click', () => { game.inspector = { kind: 'marker', id: m.id }; renderInspector(game); modal.close(); });
      return row;
    }));
  };
  search.addEventListener('input', render);
  render();
  const modal = openModal({ title: 'Списки: нации, происхождения, религии, форты и маркеры', body, wide: true });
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
    if (viaDeathList) toast(`Возрождение «${dead.name}»: закрасьте часть территории нации кистью и завершите раскол.`, 'info', 4200);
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
    info.textContent = (game.settings?.mechanics?.awakenDead ? 'Кнопка «Пробудить» поднимает нацию из пепла в любой момент. ' : '') + (avail.kind ? 'Сейчас можно возродить нацию: нажмите «Возродить».' : 'Возрождение доступно, когда выпадет карта «Новая нация» или «Раскол».');
    const q = search.value.trim().toLowerCase();
    list.innerHTML = '';
    const rows = world.deadNations.map((d, idx) => ({ d, idx })).filter(({ d }) => !q || d.name.toLowerCase().includes(q));
    if (!rows.length) { list.appendChild(h('div', { class: 'empty-list', text: world.deadNations.length ? 'Ничего не найдено.' : 'Пока никто не исчез. Так держать!' })); return; }
    for (const { d, idx } of rows.sort((a, b) => b.d.diedTurn - a.d.diedTurn)) {
      const origin = world.origins[d.originId];
      const item = h('div', { class: 'vitem', style: { cursor: 'default' } },
        coatOfArmsEl(d, world, { size: 20 }), swatch(d.color),
        h('span', { class: 'vgrow' },
          h('div', { class: 'vtitle', text: d.name + (d.isTribe ? ' ⛺' : '') }),
          h('div', { class: 'vsub', text: `погибла на ходу ${d.diedTurn} · происхождение: ${origin ? origin.name : '—'} · лидер: ${d.leader?.name || '—'}` })),
        h('span', { class: 'vactions' }));
      const canAwaken = game.settings?.mechanics?.awakenDead && typeof game.awakenDead === 'function';
      if (canAwaken) {
        const aw = h('button', { class: 'btn btn-sm', type: 'button', text: '🔥 Пробудить', title: 'Ручное пробуждение: нация восстаёт из пепла и занимает клетки вокруг прежнего центра (п. 23)' });
        aw.addEventListener('click', () => { if (game.awakenDead(idx)) render(); });
        item.querySelector('.vactions').appendChild(aw);
      }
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
// Экспорт всех заметок мира в Markdown (п. 98).
export function notesMarkdown(world) {
  const lines = [`# Заметки: ${world.mapTitle || world.mapId || 'Мир'}`, '', `Ход: ${world.turnNumber || 1}`, ''];
  const blocks = [
    ['Нации', Object.values(world.nations || {})],
    ['Исчезнувшие нации', world.deadNations || []],
    ['Происхождения', Object.values(world.origins || {})],
    ['Религии', Object.values(world.faiths || {})],
    ['Форты', world.forts || []],
    ['Маркеры', world.markers || []],
  ];
  let any = false;
  for (const [title, items] of blocks) {
    const withNotes = items.filter(it => it && it.notes && String(it.notes).trim());
    if (!withNotes.length) continue;
    any = true;
    lines.push(`## ${title}`, '');
    for (const it of withNotes) {
      lines.push(`### ${it.name || 'Без имени'}`, '', String(it.notes).trim(), '');
    }
  }
  if (!any) lines.push('_Заметок пока нет._', '');
  return lines.join('\n');
}
export function exportAllNotes(world) {
  try {
    const blob = new Blob([notesMarkdown(world)], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `world-soup-notes-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('Заметки выгружены в файл .md', 'ok');
  } catch (err) { toast('Не удалось выгрузить заметки.', 'err'); }
}

export function openNotebookModal(game) {
  const world = game.world;
  const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.4em' } });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Поиск по заметкам и названиям...', autocomplete: 'off' });
  const expNotes = h('button', { class: 'btn btn-sm', type: 'button', text: '⬇ Экспортировать все заметки (.md)', title: 'Скачать все заметки мира одним файлом Markdown (п. 98)' });
  expNotes.addEventListener('click', () => exportAllNotes(world));
  body.append(h('div', { class: 'row gap wrap' }, search, expNotes));
  const content = h('div');
  body.appendChild(content);
  const blocks = [
    { title: 'Нации', kind: 'nation', items: Object.values(world.nations) },
    { title: 'Происхождения', kind: 'origin', items: Object.values(world.origins) },
    { title: 'Религии', kind: 'faith', items: Object.values(world.faiths) },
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
    { id: 'origins', label: 'Происхождения' },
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
        h('td', {}, state.kind === 'nations' && world.nations[r.id] ? coatOfArmsEl(world.nations[r.id], world, { size: 18 }) : null, swatch(r.color), r.name),
        h('td', { class: 'num', text: String(r.area) }),
        h('td', { class: 'num', text: `${(r.area / totalArea * 100).toFixed(1)}%` }),
        h('td', { class: 'num', text: String(r.members) }),
      );
      if (state.kind === 'nations') tr.style.cursor = 'pointer';
      tr.addEventListener('click', () => {
        const kindMap = { nations: 'nation', faiths: 'faith', origins: 'origin' };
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
    // Настройка «Подсказки при наведении» гасит и HTML-подсказки, и нативные title.
    setTooltipsEnabled(game.settings?.mechanics?.tooltips !== false);
    body.appendChild(renderSettings(game, () => {
      setTooltipsEnabled(game.settings?.mechanics?.tooltips !== false);
      game.applySettings();
    }, { onReset: rebuild }));
  };
  rebuild();
  return modal;
}
