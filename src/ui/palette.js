// Командная палитра (п. 91): окно быстрого поиска и действий (Ctrl+K или «/»).
// Ищет по нациям, происхождениям, религиям, картам и действиям; всё — поверх публичных методов game.
import { h, openModal, toast } from './dom.js';
import { MAP_INDEX } from '../core/mapdata.js';
import { BALANCE } from '../config/balance.js';
import { MAP_MODES } from '../config/content.js';
import { openRulesModal, openHotkeysModal } from './rules.js';
import { openProfileModal, openMuseumModal, openSprintModal } from './meta.js';
import { openPartyWizard } from './wizard.js';
import { openScenarioEditor } from './scenarioEditor.js';
import { startQuickSoup } from './extras.js';

function norm(s) { return String(s ?? '').toLowerCase().replace(/ё/g, 'е'); }

// Все команды палитры: { id, group, icon, title, hint?, keywords?, run() }
export function paletteItems(game) {
  const items = [];
  const w = game && game.world;
  const add = (group, icon, title, run, hint = '', keywords = '') => items.push({ id: `${group}:${title}`, group, icon, title, hint, keywords: norm(keywords + ' ' + title), run });
  const inGame = !!w;

  // ---- Действия
  add('Действие', '⚙️', 'Открыть настройки', () => game.openSidePanel('settings'), 'клавиши, тема, карта, звук, веса', 'settings настройки параметры');
  add('Действие', '🎲', 'Мастер партии', () => openPartyWizard(game), 'карта + рецепт супа + старт');
  add('Действие', '📖', 'Книга правил', () => openRulesModal(), 'глоссарий, как играть', 'правила помощь глоссарий справка');
  add('Действие', '⌨️', 'Горячие клавиши', () => openHotkeysModal(), 'справка по клавишам', 'клавиши хоткеи help');
  add('Действие', '👤', 'Профиль летописца', () => openProfileModal(game), 'медали, альбом, статистика', 'профиль медали альбом');
  add('Действие', '🏛️', 'Музей миров', () => openMuseumModal(game), 'витрина партий', 'музей');
  add('Действие', '🏁', 'Спринт дня', () => openSprintModal(game), 'карта и сид дня', 'спринт день челлендж');
  add('Действие', '✨', 'Что нового', () => import('./rules.js').then(m => m.openWhatsNewModal(game)), 'список изменений версии', 'новости версия changelog');
  add('Действие', '🍜', 'Быстрая партия (Quick Soup)', () => startQuickSoup(game), 'случайная карта, рецепт супа, сид, 3–5 наций', 'быстрая партия quick soup случайная');
  add('Действие', '🎬', 'Редактор сценариев', () => openScenarioEditor(game), 'расставить нации, форты, религии и эпоху', 'сценарий редактор конструктор');
  add('Действие', '🖨️', 'Печатный атлас мира', () => game.openSidePanel('atlas'), 'карта, летопись, рейтинг, религии — печать/PDF', 'атлас печать pdf книга мира');
  add('Действие', '🖥️', 'Режим стрима', () => game.toggleStreamMode?.(), 'скрыть хром, крупные подписи', 'стрим презентация');
  add('Действие', '🎥', 'Камера-режиссёр', () => { if (game.renderer) { game.renderer.directorEnabled = !game.renderer.directorEnabled; toast('Камера-режиссёр: ' + (game.renderer.directorEnabled ? 'вкл' : 'выкл')); } }, 'авто-кадр на событиях', 'режиссер камера');

  if (inGame) {
    add('Действие', '📜', 'Летопись мира', () => game.openChronicle(), 'история партии', 'летопись история хроника');
    add('Действие', '🍲', 'Котёл варится', () => game.openSidePanel('cauldron'), 'ИИ играет за нации, автоигра', 'котел автоигра наблюдатель ai');
    add('Действие', '🔮', 'Сон оракула — прогноз', () => game.openSidePanel('forecast'), 'что будет через несколько ходов', 'прогноз оракул предсказание');
    add('Действие', '🌳', 'Древо происхождений', () => game.openSidePanel('origintree'), 'кто от кого произошёл', 'древо происхождения родословная');
    add('Действие', '🗒️', 'Заметки', () => game.openSidePanel('notebook'), 'заметки и шаблоны', 'заметки блокнот');
    add('Действие', '📋', 'Списки сущностей', () => game.openSidePanel('lists'), 'нации, религии, форты', 'списки');
    add('Действие', '🗂️', 'Исчезнувшие нации', () => game.openSidePanel('dead'), '', 'исчезнувшие мертвые');
    add('Действие', '🏆', 'Рейтинг наций', () => game.openSidePanel('leaderboard'), 'площадь, рейтинг', 'рейтинг таблица');
    add('Действие', '💾', 'Сохранить / загрузить', () => game.openSidePanel('saves'), 'сохранения и сценарии', 'сохранить загрузить сейв');
    add('Действие', '🎲', 'Случайная нация', () => { document.querySelector('#btn-random-nation')?.click(); }, 'выбрать и показать', 'случайная нация');
    add('Действие', '▶️', 'Разыграть карту', () => game.onPlayCard?.(), 'текущая карта хода', 'разыграть карту play');
    add('Действие', '🔄', 'Другая карта', () => game.onRefresh?.(), 'пропустить карту', 'другая карта refresh');
    add('Действие', '⏭️', 'Завершить ход', () => game.onEndTurn?.(), 'закрыть ход', 'завершить ход end turn');
    add('Действие', '↩️', 'Отменить карту', () => game.cancelCurrentAction?.(), 'вернуть состояние до карты', 'отмена отменить');
    if (w && w.epoch) add('Действие', '⏳', 'Завершить эпоху', () => game.onEndAge?.(), BALANCE.ages?.[w.epoch]?.name || '', 'эпоха end age');
    add('Действие', '🖌️', 'Свободное рисование', () => game.onToggleFreeDraw?.(), 'вкл/выкл бесконечную кисть', 'свободное рисование freedraw');
    for (const m of MAP_MODES) {
      add('Режим карты', '🗺️', `Режим карты: ${m.ru || m.name || m.id}`, () => document.querySelector(`.mode-btn[data-mode="${m.id}"]`)?.click(), '', 'режим карты ' + m.id);
    }
    // Нации
    for (const n of Object.values(w.nations || {})) {
      add('Нация', '🏳️', n.name, () => { w.selectNation(n.id); game.inspector = { kind: 'nation', id: n.id }; game.refreshUI?.(); game.renderer?.flyToNation?.(n.id); }, `${n.area || 0} клеток`, 'нация страна');
    }
    for (const d of w.deadNations || []) {
      if (!d || !d.name) continue;
      add('Исчезнувшая нация', '🪦', d.name, () => { game.openSidePanel('dead'); }, 'исчезла', 'мертвая нация');
    }
    for (const o of Object.values(w.origins || {})) {
      add('Происхождение', '⑂', o.name, () => { game.inspector = { kind: 'origin', id: o.id }; game.refreshUI?.(); }, 'происхождение', 'происхождение');
    }
    for (const f of Object.values(w.faiths || {})) {
      add('Религия', '☥', f.name, () => { game.inspector = { kind: 'faith', id: f.id }; game.refreshUI?.(); }, 'религия', 'религия вера');
    }
    for (const f of w.forts || []) {
      add('Форт', '🏰', f.name || 'Форт', () => { game.inspector = { kind: 'fort', id: f.id }; game.refreshUI?.(); game.renderer?.jumpToPoint?.(f.x, f.y); }, 'форт', 'форт крепость');
    }
  }
  // Карты
  for (const m of MAP_INDEX || []) {
    add('Карта', '🗺️', m.titleRu ? `${m.title} — ${m.titleRu}` : m.title, () => {
      const menu = document.querySelector('#menu');
      if (menu && !menu.classList.contains('hidden')) { document.querySelectorAll('.modal-backdrop').forEach(b => b.remove()); }
      game.startMapFromMenu({ ...m, isCustom: false }, {});
    }, m.desc || '', 'карта map ' + (m.id || ''));
  }
  return items;
}

export function searchPalette(items, query, limit = 14) {
  const q = norm(query).trim();
  if (!q) {
    // Без запроса: сначала действия, потом карты.
    const order = { 'Действие': 0, 'Режим карты': 1, 'Нация': 3, 'Карта': 4 };
    return [...items].sort((a, b) => (order[a.group] ?? 2) - (order[b.group] ?? 2)).slice(0, limit);
  }
  // «нация:» и подобные префиксы с двоеточием трактуем как слово без двоеточия.
  const tokens = q.split(/\s+/).map(t => t.replace(/:+$/, '')).filter(Boolean);
  const scored = [];
  for (const it of items) {
    const t = norm(it.title);
    const key = it.keywords || t;
    let score = 0;
    let ok = true;
    for (const tok of tokens) {
      if (t.startsWith(tok)) score += 10;
      else if (t.includes(tok)) score += 6;
      else if (key.includes(tok)) score += 3;
      else if (norm(it.group).includes(tok)) score += 1;
      else { ok = false; break; }
    }
    if (!ok) continue;
    if (t === q) score += 20;
    // Префикс группы: «нация: Рим», «карта: Европа», «религия: ...»
    scored.push({ it, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(x => x.it);
}

export function openPalette(game, { initial = '', onWizard = null } = {}) {
  const body = h('div', { class: 'palette-box' });
  const input = h('input', {
    class: 'input palette-input', type: 'search', placeholder: 'Нация, религия, карта или действие…  (например: нация: Рим)',
    autocomplete: 'off', spellcheck: 'false', value: initial || '', 'aria-label': 'Командная палитра',
  });
  const list = h('div', { class: 'palette-list', role: 'listbox' });
  const foot = h('div', { class: 'palette-foot small muted', text: '↑↓ — выбор · Enter — выполнить · Esc — закрыть' });
  body.append(input, list, foot);
  let items = [];
  let shown = [];
  let sel = 0;
  let modal = null;

  const run = (it) => {
    if (!it) return;
    modal?.close(true);
    // выполняем после закрытия модалки, чтобы действия могли открыть своё окно
    setTimeout(() => { try { it.run(); } catch (err) { console.error(err); toast('Не удалось выполнить: ' + (err && err.message ? err.message : err), 'err'); } }, 40);
  };
  const render = () => {
    list.innerHTML = '';
    shown = searchPalette(items, input.value, 16);
    if (!shown.length) {
      list.appendChild(h('div', { class: 'empty-list', text: 'Ничего не найдено. Попробуйте «нация», «карта», «настройки», «летопись».' }));
      return;
    }
    if (sel >= shown.length) sel = 0;
    let lastGroup = null;
    shown.forEach((it, idx) => {
      if (it.group !== lastGroup) { lastGroup = it.group; list.appendChild(h('div', { class: 'palette-group', text: it.group })); }
      const row = h('button', {
        class: `palette-row${idx === sel ? ' sel' : ''}`, type: 'button', role: 'option', 'aria-selected': idx === sel ? 'true' : 'false',
        title: it.hint || it.title,
      }, h('span', { class: 'palette-ico', text: it.icon }), h('span', { class: 'palette-title', text: it.title }), it.hint ? h('span', { class: 'palette-hint small muted', text: it.hint }) : null);
      row.addEventListener('mouseenter', () => { if (sel !== idx) { sel = idx; syncSel(); } });
      row.addEventListener('click', () => run(it));
      list.appendChild(row);
    });
  };
  const syncSel = () => {
    const rows = list.querySelectorAll('.palette-row');
    rows.forEach((r, i) => { r.classList.toggle('sel', i === sel); r.setAttribute('aria-selected', i === sel ? 'true' : 'false'); });
    rows[sel]?.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('input', () => { sel = 0; render(); });
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); syncSel(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); sel = Math.max(0, sel - 1); syncSel(); }
    else if (ev.key === 'Enter') { ev.preventDefault(); run(shown[sel]); }
  });
  items = paletteItems(game);
  render();
  modal = openModal({
    title: '⌘ Командная палитра', body, wide: true, backdropClass: 'palette-backdrop', dialogClass: 'palette-dialog',
    buttons: [{ label: 'Закрыть', onClick: () => true }],
  });
  setTimeout(() => { try { input.focus(); input.select(); } catch { /* ignore */ } }, 30);
  return modal;
}
