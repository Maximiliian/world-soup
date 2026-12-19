// Мета-слой (раздел 9): профиль летописца (116), медали (115), альбом наций (117),
// «Спринт дня» (118), музей миров (114), экспорт/импорт профиля (120).
// Всё хранится локально в localStorage 'ws_profile_v1'; песочницу не меняет — только полка и витрина.
import { h, openModal, toast, confirmDialog } from './dom.js';
import { downloadJSON, readJSONFile, pickFile } from '../core/save.js';
import { ensureChronicle } from '../core/chronicle.js';
import { coatOfArmsEl, nationHeraldry } from './heraldry.js';
import { MAP_INDEX } from '../core/mapdata.js';

export const PROFILE_KEY = 'ws_profile_v1';
let _mem = null; // запасное хранилище, если localStorage недоступен

function emptyProfile() {
  return {
    version: 1,
    games: 0, turns: 0, cardPlays: 0,
    splits: 0, unions: 0, religionsFounded: 0, disasters: 0, notes: 0, forts: 0, revivals: 0, nationsBorn: 0,
    maps: {}, presets: {}, traits: {}, epochs: {},
    maxNations: 0, maxForts: 0, maxReligions: 0, longest: { turns: 0, mapTitle: '' },
    medals: {}, album: { nations: [], leaders: [], religions: [], origins: [], forts: [] },
    museum: [], sprint: {}, session: null, updatedAt: 0,
  };
}

function normalizeProfile(p) {
  const base = emptyProfile();
  if (!p || typeof p !== 'object') return base;
  const out = { ...base, ...p };
  for (const k of ['maps', 'presets', 'traits', 'epochs', 'medals']) out[k] = (p[k] && typeof p[k] === 'object') ? { ...p[k] } : {};
  out.album = { ...base.album, ...(p.album && typeof p.album === 'object' ? p.album : {}) };
  for (const k of Object.keys(base.album)) if (!Array.isArray(out.album[k])) out.album[k] = [];
  out.museum = Array.isArray(p.museum) ? p.museum : [];
  out.sprint = (p.sprint && typeof p.sprint === 'object') ? { ...p.sprint } : {};
  return out;
}

export function loadProfile() {
  if (_mem) return _mem;
  let p = null;
  try { p = JSON.parse(localStorage.getItem(PROFILE_KEY) || 'null'); } catch { /* ignore */ }
  _mem = normalizeProfile(p);
  return _mem;
}

export function saveProfile(p) {
  _mem = p;
  try { p.updatedAt = Date.now(); localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch { /* переполнение или приватный режим */ }
}

function addSet(arr, value, limit = 400) {
  if (!value) return false;
  const v = String(value).trim();
  if (!v || arr.includes(v)) return false;
  arr.push(v);
  if (arr.length > limit) arr.splice(0, arr.length - limit);
  return true;
}

// ------------------------------------------------------------ медали (п. 115)
export const MEDALS = [
  { id: 'first_game', icon: '🥄', ru: 'Первая ложка', desc: 'Начать первую партию.', check: p => p.games >= 1 },
  { id: 'traveler', icon: '🧭', ru: 'Путешественник', desc: 'Прожить 10 ходов.', check: p => p.turns >= 10 },
  { id: 'blood_ink', icon: '🩸', ru: 'Кровь и чернила', desc: 'Стать свидетелем 100 расколов.', check: p => p.splits >= 100 },
  { id: 'peacemaker', icon: '🕊️', ru: 'Миротворец', desc: 'Пережить 10 уний.', check: p => p.unions >= 10 },
  { id: 'heresiarch', icon: '🔥', ru: 'Ересиарх', desc: 'Основать 5 религий.', check: p => p.religionsFounded >= 5 },
  { id: 'chronicler', icon: '✒️', ru: 'Летописец', desc: 'Оставить 50 заметок.', check: p => p.notes >= 50 },
  { id: 'phoenix', icon: '🪽', ru: 'Феникс', desc: 'Возродить исчезнувшую нацию.', check: p => p.revivals >= 1 },
  { id: 'longliver', icon: '🕰️', ru: 'Долгожитель', desc: 'Довести партию до 50-го хода.', check: p => p.longest.turns >= 50 },
  { id: 'builder', icon: '🏰', ru: 'Зодчий', desc: 'Построить 10 фортов.', check: p => p.forts >= 10 },
  { id: 'cardmaster', icon: '🃏', ru: 'Мастер колоды', desc: 'Разыграть 50 карт.', check: p => p.cardPlays >= 50 },
  { id: 'council', icon: '🧙', ru: 'Полиглот', desc: 'Увидеть 10 религий в одном мире.', check: p => p.maxReligions >= 10 },
  { id: 'motley', icon: '🎨', ru: 'Пёстрый мир', desc: 'Увидеть 15 наций одновременно.', check: p => p.maxNations >= 15 },
  { id: 'cartographer', icon: '🗺️', ru: 'Картограф', desc: 'Сыграть на 8 разных картах.', check: p => Object.keys(p.maps).length >= Math.min(8, Math.max(1, MAP_INDEX.length || 8)) },
  { id: 'globe', icon: '🌍', ru: 'Вокруг света', desc: 'Сыграть на 15 разных картах.', check: p => Object.keys(p.maps).length >= Math.min(15, Math.max(1, MAP_INDEX.length || 15)) },
  { id: 'collector', icon: '📚', ru: 'Коллекционер', desc: 'Собрать 60 имён в альбоме.', check: p => albumTotal(p) >= 60 },
  { id: 'alchemist', icon: '🍲', ru: 'Алхимик', desc: 'Попробовать 4 разных рецепта супа.', check: p => Object.keys(p.presets).length >= 4 },
  { id: 'disaster', icon: '🌪️', ru: 'Гроза миров', desc: 'Пережить 10 катастроф.', check: p => p.disasters >= 10 },
  { id: 'newborn', icon: '🌱', ru: 'Демиург', desc: 'Стать свидетелем рождения 30 наций.', check: p => p.nationsBorn >= 30 },
];

export function albumTotal(p) {
  const a = (p && p.album) || {};
  return ['nations', 'leaders', 'religions', 'origins', 'forts'].reduce((s, k) => s + ((a[k] && a[k].length) || 0), 0);
}

function checkMedals(p) {
  const unlocked = [];
  for (const m of MEDALS) {
    if (p.medals[m.id]) continue;
    let ok = false;
    try { ok = !!m.check(p); } catch { ok = false; }
    if (ok) { p.medals[m.id] = Date.now(); unlocked.push(m); }
  }
  return unlocked;
}

export function medalById(id) { return MEDALS.find(m => m.id === id) || null; }

// ------------------------------------------------------------ учёт мира (профиль + альбом + медали)
function worldCounters(w) {
  const ch = ensureChronicle(w);
  const ev = ch.events || [];
  const countType = (t) => ev.filter(e => e.type === t).length;
  const nations = Object.values(w.nations || {});
  const faiths = Object.values(w.faiths || {});
  const notes = nations.reduce((s, n) => s + (n.notes && n.notes.trim() ? 1 : 0), 0)
    + Object.values(w.origins || {}).reduce((s, o) => s + (o.notes && o.notes.trim() ? 1 : 0), 0)
    + faiths.reduce((s, f) => s + (f.notes && f.notes.trim() ? 1 : 0), 0)
    + (w.forts || []).reduce((s, f) => s + (f.notes && f.notes.trim() ? 1 : 0), 0)
    + (w.markers || []).reduce((s, m) => s + (m.notes && m.notes.trim() ? 1 : 0), 0);
  return {
    turns: w.turnNumber || 0,
    cardPlays: (ch.cardPlays || []).length,
    splits: countType('split'),
    unions: countType('union'),
    religionsFounded: ev.filter(e => e.type === 'religion' && /основала религию/.test(e.text || '')).length,
    disasters: countType('disaster'),
    revivals: countType('revival'),
    nationsBorn: countType('founding') + countType('split'),
    notes,
    forts: (w.forts || []).length,
    nations: nations.length,
    religions: faiths.length,
  };
}

// Синхронизирует статистику текущего мира с профилем. Возвращает список новых медалей.
export function recordWorld(game, { silent = false } = {}) {
  const w = game && game.world;
  if (!w) return [];
  const p = loadProfile();
  const key = `${w.mapId || 'map'}|${w.seed ?? ''}|${w.turnNumber === 1 ? (w._profileStamp || (w._profileStamp = Date.now())) : (w._profileStamp || 'x')}`;
  // Сессия привязана к миру: при смене мира начинаем новый отсчёт.
  if (!p.session || p.session.world !== (w._profileId || (w._profileId = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)))) {
    p.session = { world: w._profileId || (w._profileId = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)), base: {}, started: false };
  }
  const cur = worldCounters(w);
  const base = p.session.base || {};
  const delta = (k) => Math.max(0, (cur[k] || 0) - (base[k] || 0));
  const d = {};
  for (const k of Object.keys(cur)) d[k] = delta(k);

  if (!p.session.started && (cur.nations > 0 || cur.turns > 1)) {
    p.session.started = true;
    p.games += 1;
  }
  p.turns += d.turns; p.cardPlays += d.cardPlays; p.splits += d.splits; p.unions += d.unions;
  p.religionsFounded += d.religionsFounded; p.disasters += d.disasters; p.revivals += d.revivals; p.nationsBorn += d.nationsBorn;
  // «Заметки» и «форты» — максимум, а не сумма: заметку можно переписать.
  p.notes += d.notes;
  p.forts += d.forts;
  p.session.base = cur;
  p.maxNations = Math.max(p.maxNations || 0, cur.nations);
  p.maxForts = Math.max(p.maxForts || 0, cur.forts);
  p.maxReligions = Math.max(p.maxReligions || 0, cur.religions);
  if (cur.turns > (p.longest?.turns || 0)) p.longest = { turns: cur.turns, mapTitle: w.mapTitle || w.mapId || '' };
  if (w.mapId) p.maps[w.mapId] = Math.max(p.maps[w.mapId] || 0, cur.turns || 1);

  // Альбом имён.
  for (const n of Object.values(w.nations || {})) {
    addSet(p.album.nations, n.name);
    if (n.leader && n.leader.name) addSet(p.album.leaders, n.leader.name);
  }
  for (const dd of w.deadNations || []) { addSet(p.album.nations, dd.name); if (dd.leader && dd.leader.name) addSet(p.album.leaders, dd.leader.name); }
  for (const f of Object.values(w.faiths || {})) addSet(p.album.religions, f.name);
  for (const o of Object.values(w.origins || {})) addSet(p.album.origins, o.name);
  for (const f of w.forts || []) addSet(p.album.forts, f.name);

  const unlocked = checkMedals(p);
  saveProfile(p);
  if (!silent && unlocked.length) {
    for (const m of unlocked.slice(0, 3)) toast(`🏅 Медаль «${m.ru}»: ${m.desc}`, 'ok', 4200);
  }
  return unlocked;
}

export function notePresetUsed(id) {
  const p = loadProfile();
  if (!id) return;
  p.presets[id] = (p.presets[id] || 0) + 1;
  const unlocked = checkMedals(p);
  saveProfile(p);
  for (const m of unlocked.slice(0, 2)) toast(`🏅 Медаль «${m.ru}»: ${m.desc}`, 'ok', 3800);
}

// ------------------------------------------------------------ спринт дня (п. 118)
export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function hashDay(str) {
  let hsh = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { hsh ^= str.charCodeAt(i); hsh = Math.imul(hsh, 16777619); }
  return hsh >>> 0;
}
// Детерминированный ГПСЧ для условий дня (mulberry32).
function seeded(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function sprintConditions(key = dayKey()) {
  const seed = hashDay('sprint:' + key);
  const rnd = seeded(seed);
  const maps = (MAP_INDEX && MAP_INDEX.length) ? MAP_INDEX : [{ id: 'earth', title: 'Earth', titleRu: 'Земля' }];
  const map = maps[hashDay('map:' + key) % maps.length];
  const ageIds = ['age_conquest', 'age_division', 'age_unity'];
  const age = ageIds[Math.floor(rnd() * ageIds.length)];
  return { key, seed, map, age };
}
export function openSprintModal(game) {
  const c = sprintConditions();
  const p = loadProfile();
  const rec = p.sprint[c.key] || null;
  const body = h('div', { class: 'sprint-box' });
  body.appendChild(h('div', { class: 'small muted', text: `Спринт дня · ${c.key}` }));
  body.appendChild(h('h3', { text: `Карта: ${c.map.titleRu ? `${c.map.title} — ${c.map.titleRu}` : c.map.title}` }));
  body.appendChild(h('p', { text: 'Одна карта, одинаковый сид и стартовая эпоха для всех, кто играет в этот день. Без сервера — условия выводятся из даты. Цель — площадь крупнейшей нации на 30-м ходу или скорость до 3 уний.' }));
  body.appendChild(h('div', { class: 'small', text: `Сид дня: ${c.seed}. Стартовая эпоха: ${c.age === 'age_conquest' ? 'завоеваний' : c.age === 'age_division' ? 'разделения' : 'единства'}.` }));
  body.appendChild(h('div', { class: 'small', text: rec ? `Ваш рекорд дня: площадь ${rec.area || 0} клеток на ходу ${rec.turn || 0}${rec.unions ? `, уний: ${rec.unions}` : ''}${rec.done ? ' — засчитан' : ' (идёт)'}.` : 'Сегодня вы ещё не играли спринт.' }));
  const start = h('button', { class: 'btn btn-primary', type: 'button', text: 'Начать спринт дня', title: 'Запустит карту дня с сидом дня и эпохой; ваши веса останутся и вернутся после' });
  start.addEventListener('click', () => {
    modal.close();
    game._sprint = { key: c.key, seed: c.seed, age: c.age, unions: 0, bestArea: 0 };
    game.startMapFromMenu({ ...c.map, isCustom: false }, { seed: c.seed, skipConfirm: true });
    game._sprintPendingAge = c.age;
  });
  body.appendChild(h('div', { class: 'row gap wrap', style: { marginTop: '0.5em' } }, start));
  const modal = openModal({ title: '🏁 Спринт дня', body, narrow: false });
  return modal;
}
// Вызывается после каждого завершённого хода/старта мира, пока спринт активен.
export function trackSprint(game) {
  const sp = game && game._sprint;
  const w = game && game.world;
  if (!sp || !w) return;
  if (sp.key !== dayKey()) { game._sprint = null; return; }
  if (game._sprintPendingAge && w.turnNumber === 1) {
    w.epoch = game._sprintPendingAge;
    game._sprintPendingAge = null;
    delete w.epochEndsTurn;
  }
  const ch = ensureChronicle(w);
  sp.unions = (ch.events || []).filter(e => e.type === 'union').length;
  const top = Object.values(w.nations || {}).reduce((mx, n) => Math.max(mx, n.area || 0), 0);
  sp.bestArea = Math.max(sp.bestArea || 0, top);
  if (w.turnNumber >= 2 || top > 0) {
    const p = loadProfile();
    const prev = p.sprint[sp.key] || {};
    const cur = { area: Math.max(prev.area || 0, sp.bestArea), unions: Math.max(prev.unions || 0, sp.unions), turn: Math.max(prev.turn || 0, w.turnNumber), done: w.turnNumber >= 30 || sp.unions >= 3 };
    if ((cur.area || 0) > (prev.area || 0) || cur.done !== prev.done) {
      p.sprint[sp.key] = cur;
      // храним только последние 14 дней
      const keys = Object.keys(p.sprint).sort().slice(-14);
      for (const k of Object.keys(p.sprint)) if (!keys.includes(k)) delete p.sprint[k];
      saveProfile(p);
    }
  }
}

// ------------------------------------------------------------ музей миров (п. 114)
function museumSnapshot(w) {
  // Лёгкая копия: без летописи-черновиков и тяжёлых кэшей; полные данные — через toJSON.
  const json = w.toJSON();
  return json;
}
export function addToMuseum(game, { silent = false } = {}) {
  const w = game && game.world;
  if (!w || !Object.keys(w.nations || {}).length) { if (!silent) toast('Сначала создайте хотя бы одну нацию.', 'warn'); return null; }
  const p = loadProfile();
  const top = Object.values(w.nations || {}).reduce((a, n) => (n.area || 0) > (a ? a.area || 0 : -1) ? n : a, null);
  let data;
  try { data = museumSnapshot(w); } catch { data = null; }
  if (!data) { if (!silent) toast('Не удалось снять слепок мира.', 'err'); return null; }
  const entry = {
    id: 'mus_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    name: `${w.mapTitle || w.mapId} · ход ${w.turnNumber}`,
    mapId: w.mapId, mapTitle: w.mapTitle || w.mapId, savedAt: Date.now(), turn: w.turnNumber || 1,
    nations: Object.keys(w.nations || {}).length, dead: (w.deadNations || []).length,
    top: top ? { name: top.name, color: top.color, area: top.area || 0 } : null,
    events: ensureChronicle(w).events.length, data,
  };
  p.museum.unshift(entry);
  if (p.museum.length > 12) p.museum.length = 12;
  saveProfile(p);
  if (!silent) toast(`Мир «${entry.name}» сохранён в музей.`, 'ok');
  return entry;
}

export function openMuseumModal(game) {
  const body = h('div', { class: 'museum-box' });
  const list = h('div', { class: 'vlist' });
  const render = () => {
    const p = loadProfile();
    list.innerHTML = '';
    if (!p.museum.length) { list.appendChild(h('div', { class: 'empty-list', text: 'Музей пуст. Завершив партию (или в любой момент), нажмите «В музей» — обложка, статистика и летопись останутся здесь.' })); return; }
    for (const e of p.museum) {
      const row = h('div', { class: 'vitem museum-item', style: { cursor: 'default' } },
        e.top ? h('span', { class: 'museum-cover', style: { background: e.top.color || '#2a7482' }, text: (e.top.name || '?').slice(0, 1) }) : h('span', { class: 'museum-cover', text: '🌍' }),
        h('span', { class: 'vgrow' },
          h('div', { class: 'vtitle', text: e.name }),
          h('div', { class: 'vsub', text: `${new Date(e.savedAt).toLocaleString('ru-RU')} · наций: ${e.nations} · исчезнувших: ${e.dead} · событий: ${e.events}${e.top ? ` · крупнейшая: ${e.top.name} (${e.top.area})` : ''}` })),
        h('span', { class: 'vactions' }));
      const openBtn = h('button', { class: 'btn btn-sm btn-primary', text: 'Возобновить' });
      openBtn.addEventListener('click', () => {
        modal.close();
        game.loadSaveRecord({ id: e.id, name: e.name, data: e.data, mapTitle: e.mapTitle, turn: e.turn }, 'save');
      });
      const del = h('button', { class: 'btn btn-sm btn-danger', text: 'Убрать' });
      del.addEventListener('click', async () => {
        const ok = await confirmDialog('Убрать мир из музея?', `«${e.name}» исчезнет из витрины. Сохранения в списках не затрагиваются.`, { okText: 'Убрать', danger: true });
        if (!ok) return;
        const p2 = loadProfile(); p2.museum = p2.museum.filter(x => x.id !== e.id); saveProfile(p2); render();
      });
      row.querySelector('.vactions').append(openBtn, del);
      list.appendChild(row);
    }
  };
  const addBtn = h('button', { class: 'btn btn-primary', type: 'button', text: 'В музей: сохранить текущий мир', title: 'Сохранить слепок текущей партии в витрину музея' });
  addBtn.addEventListener('click', () => { if (addToMuseum(game)) render(); else { render(); } });
  body.append(
    h('p', { class: 'small muted', text: 'Музей — витрина завершённых историй (до 12 миров): обложка, статистика и возможность возобновить мир. В отличие от сохранений, музей не занимает список сохранений.' }),
    h('div', { class: 'row gap wrap' }, addBtn), list);
  render();
  const modal = openModal({ title: '🏛️ Музей миров', body, wide: true });
  return modal;
}

// ------------------------------------------------------------ профиль, медали, альбом (п. 115–117)
export function openProfileModal(game) {
  recordWorld(game, { silent: true });
  const tabs = [
    { id: 'profile', label: 'Профиль' }, { id: 'medals', label: 'Медали' }, { id: 'album', label: 'Альбом' },
  ];
  let active = 'profile';
  const tabRow = h('div', { class: 'row gap wrap' });
  const content = h('div', { class: 'profile-content' });
  const render = () => {
    tabRow.innerHTML = '';
    for (const t of tabs) {
      const b = h('button', { class: `btn btn-sm ${active === t.id ? 'active' : ''}`, text: t.label });
      b.addEventListener('click', () => { active = t.id; render(); });
      tabRow.appendChild(b);
    }
    content.innerHTML = '';
    const p = loadProfile();
    if (active === 'profile') {
      const favMap = Object.entries(p.maps).sort((a, b) => b[1] - a[1])[0];
      const favTrait = Object.entries(p.traits || {}).sort((a, b) => b[1] - a[1])[0];
      const favEpoch = Object.entries(p.epochs || {}).sort((a, b) => b[1] - a[1])[0];
      const mapTitle = (id) => { const m = MAP_INDEX.find(x => x.id === id); return m ? (m.titleRu || m.title) : id; };
      const cells = [
        ['Партий', p.games], ['Ходов', p.turns], ['Карт разыграно', p.cardPlays], ['Наций родилось', p.nationsBorn],
        ['Расколов', p.splits], ['Уний', p.unions], ['Религий основано', p.religionsFounded], ['Катастроф', p.disasters],
        ['Фортов построено', p.forts], ['Заметок', p.notes], ['Имён в альбоме', albumTotal(p)], ['Медалей', Object.keys(p.medals).length + ' / ' + MEDALS.length],
      ];
      const grid = h('div', { class: 'profile-grid' });
      for (const [label, val] of cells) grid.appendChild(h('div', { class: 'profile-cell' }, h('b', { text: String(val) }), h('span', { text: label })));
      content.appendChild(grid);
      content.append(
        h('div', { class: 'profile-line', text: `Любимая карта: ${favMap ? mapTitle(favMap[0]) + ` (${favMap[1]} ход.)` : '—'}` }),
        h('div', { class: 'profile-line', text: `Самая долгая партия: ${p.longest && p.longest.turns ? `${p.longest.turns} ходов · ${p.longest.mapTitle}` : '—'}` }),
        h('div', { class: 'profile-line', text: `Карт освоено: ${Object.keys(p.maps).length}` }),
      );
    } else if (active === 'medals') {
      const grid = h('div', { class: 'medal-grid' });
      let got = 0;
      for (const m of MEDALS) {
        const on = !!p.medals[m.id];
        if (on) got++;
        grid.appendChild(h('div', { class: `medal ${on ? 'on' : 'off'}`, title: m.desc },
          h('span', { class: 'medal-ico', text: m.icon }), h('span', { class: 'medal-txt' }, h('b', { text: m.ru }), h('small', { text: m.desc }))));
      }
      content.append(h('div', { class: 'small muted', text: `Открыто ${got} из ${MEDALS.length}. Медали — просто полка: никаких наград и штрафов.` }), grid);
    } else {
      const sec = (title, arr) => {
        const wrap = h('div', { class: 'album-sec' }, h('div', { class: 'section-title', text: `${title} (${arr.length})` }));
        wrap.appendChild(arr.length ? h('div', { class: 'album-chips' }, arr.map(x => h('span', { class: 'album-chip', text: x }))) : h('div', { class: 'empty-list', text: 'Пока пусто.' }));
        return wrap;
      };
      content.append(
        h('div', { class: 'small muted', text: `Открыто ${albumTotal(p)} имён: нации, лидеры, религии, происхождения и форты, встреченные в ваших партиях.` }),
        sec('Нации', p.album.nations), sec('Лидеры', p.album.leaders), sec('Религии', p.album.religions), sec('Происхождения', p.album.origins), sec('Форты', p.album.forts));
    }
  };
  render();
  const body = h('div', { class: 'profile-box' }, tabRow, content);
  const modal = openModal({
    title: '👤 Профиль летописца', body, wide: true,
    buttons: [
      { label: 'Экспорт профиля', title: 'Скачать профиль, медали и альбом в JSON', onClick: () => { exportProfile(); return false; } },
      { label: 'Импорт профиля', title: 'Загрузить профиль из JSON', onClick: async () => { await importProfileFile(); render(); return false; } },
      { label: 'Сбросить профиль', class: '', title: 'Очистить профиль, медали, альбом и музей', onClick: async () => {
        const ok = await confirmDialog('Сбросить профиль?', 'Статистика, медали, альбом и музей будут очищены. Сохранения партий не затрагиваются.', { okText: 'Сбросить', danger: true });
        if (!ok) return false;
        _mem = null; try { localStorage.removeItem(PROFILE_KEY); } catch { /* ignore */ }
        render();
        return false;
      } },
      { label: 'Закрыть', class: 'btn-primary', onClick: () => true },
    ],
  });
  return modal;
}

// ------------------------------------------------------------ экспорт/импорт профиля (п. 120)
export function exportProfile() {
  const p = loadProfile();
  const copy = { ...p, museum: p.museum.map(e => ({ ...e, data: undefined })) };
  downloadJSON(`world-soup-profile-${dayKey()}.json`, { kind: 'ws-profile', version: 1, profile: copy });
  toast('Профиль выгружен в файл (без слепков музея).', 'ok');
}
export async function importProfileFile() {
  try {
    const file = await pickFile('.json,application/json');
    if (!file) return false;
    const obj = await readJSONFile(file);
    const raw = obj && obj.kind === 'ws-profile' ? obj.profile : obj;
    if (!raw || typeof raw !== 'object' || !('medals' in raw || 'album' in raw)) { toast('Это не файл профиля World Soup.', 'err'); return false; }
    const cur = loadProfile();
    // Слепки музея из старого профиля сохраняем, остальное заменяем импортированным.
    const next = normalizeProfile({ ...raw, museum: Array.isArray(raw.museum) && raw.museum.length ? raw.museum : cur.museum });
    saveProfile(next);
    toast('Профиль загружен из файла.', 'ok');
    return true;
  } catch (err) {
    toast('Не удалось импортировать профиль: ' + (err && err.message ? err.message : err), 'err');
    return false;
  }
}

export { coatOfArmsEl, nationHeraldry };
