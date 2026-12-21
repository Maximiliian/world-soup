// Летопись мира (раздел 1 UPDATES.md): структурированная история партии.
// Чистый модуль без DOM: классификация уведомлений, привязка к сущностям, сводки эпох и экспорт.
// Хранится вместе с партией в world.chronicle (см. world.toJSON / fromJSON).
import { BALANCE } from '../config/balance.js';

export const CHRONICLE_TYPES = [
  { id: 'all', label: 'Все', icon: '≡' },
  { id: 'founding', label: 'Основание', icon: '✚' },
  { id: 'split', label: 'Расколы', icon: '⑂' },
  { id: 'union', label: 'Унии', icon: '⚭' },
  { id: 'fall', label: 'Гибель', icon: '✝' },
  { id: 'revival', label: 'Возрождение', icon: '↺' },
  { id: 'leader', label: 'Лидеры', icon: '♛' },
  { id: 'religion', label: 'Религия', icon: '☥' },
  { id: 'origin', label: 'Происхождения', icon: '⑂' },
  { id: 'fort', label: 'Форты и маркеры', icon: '⚑' },
  { id: 'disaster', label: 'Катастрофы', icon: '☄' },
  { id: 'epoch', label: 'Эпохи', icon: '⏳' },
  { id: 'event', label: 'События', icon: '✦' },
];
const TYPE_MAP = Object.fromEntries(CHRONICLE_TYPES.map(t => [t.id, t]));
export function typeMeta(id) { return TYPE_MAP[id] || TYPE_MAP.event; }

// ------------------------------------------------------------------ классификация
// Служебные подсказки/ошибки в летопись не попадают.
const HINTS = [
  /^Сначала /, /^Нет другой нации/, /^У выбранной нации/, /^Выбранная нация/, /^Сотрите часть/,
  /^Запас кисти/, /^Можно выделить/, /^Ничего не выделено/, /^Катастрофе нечего/, /^Достигнут лимит/,
  /запрещено основывать религию/, /уже исповедует/, /^Для свободного рисования/, /^Форт можно поставить/,
  /^Территория готова/, /^Свободное рисование/, /^Не удалось/, /^Автосохранение/, /^Партия продолжена/,
  /^Карта отменена/, /^Сохранение «/, /^Сценарий «/, /^Файл /, /^Ошибка загрузки/, /^Некорректный файл/,
  /^Импорт не удался/, /^Повреждённая запись/, /^Не найдено/, /^Кликните по территории/,
  /^«Другая карта»/, /^Сначала разыграйте/, /^В мире пока нет религий/, /^Нарисуйте территорию/,
  /^Кочевой старт/, /^Выберите /, /^Некому /, /^Все нации/,
];

const RULES = [
  { type: 'epoch', re: /^Эпоха «.*» завершена/ },
  { type: 'epoch', re: /^Началась / },
  { type: 'religion', re: /основала религию|приняла религию|Религия «.*» распространена|ересь|Святын|паломнич/i },
  { type: 'origin', re: /выделила новое происхождение|происхождени[ея] .* откол|древо происхождений/i },
  { type: 'split', re: /^Раскол!|В результате раскола|Новая нация .* выделена из|откол/i },
  { type: 'union', re: /аннексировала|уни[яию]|присоединил|в состав .* вошл/i },
  { type: 'fall', re: /исчезла и попала|^Нация .* удалена/ },
  { type: 'revival', re: /возрождена|пробужден|восстани/i },
  { type: 'disaster', re: /^Катастрофа|Захват разрушил форты|разрушены вместе с нацией|эпидеми|мор\b|наводнен|чума/i },
  { type: 'leader', re: /^Новый лидер|новый правител|династи|умер в возрасте|Новый правитель|назначает наследника|династия сменилась/i },
  { type: 'fort', re: /^Построен форт|^Поставлен маркер|^Построен|столиц/i },
  { type: 'founding', re: /основана|основан |^Племя .* (осело|появил)/i },
  { type: 'event', re: /осело и стало|снялось с места/ },
];

export function classifyNotice(text, kind = 'info') {
  const s = String(text || '').trim();
  if (!s) return null;
  for (const hint of HINTS) if (hint.test(s)) return null;
  for (const r of RULES) if (r.re.test(s)) return r.type;
  if (kind === 'err') return null;
  return 'event';
}

// ------------------------------------------------------------------ сущности
function countAreas(world) {
  const areas = {};
  const owner = world.owner;
  if (!owner || !world.nations) return areas;
  for (let i = 0; i < owner.length; i++) {
    const id = owner[i];
    if (id) areas[id] = (areas[id] || 0) + 1;
  }
  return areas;
}

function findNation(world, name) {
  for (const n of Object.values(world.nations || {})) if (n.name === name) return { kind: 'nation', id: n.id, name: n.name, color: n.color };
  return null;
}
function findDead(world, name) {
  for (const d of world.deadNations || []) if (d.name === name) return { kind: 'nation', id: null, name: d.name, color: d.color, dead: true };
  return null;
}
function findFaith(world, name) {
  for (const f of Object.values(world.faiths || {})) if (f.name === name) return { kind: 'faith', id: f.id, name: f.name, color: f.color };
  return null;
}
function findOrigin(world, name) {
  for (const o of Object.values(world.origins || {})) if (o.name === name) return { kind: 'origin', id: o.id, name: o.name, color: o.color };
  return null;
}
function findFort(world, name) {
  const f = (world.forts || []).find(x => x.name === name);
  return f ? { kind: 'fort', id: f.id, name: f.name, color: null } : null;
}
function findMarker(world, name) {
  const m = (world.markers || []).find(x => x.name === name);
  return m ? { kind: 'marker', id: m.id, name: m.name, color: null } : null;
}
function nationRef(world, name) { return findNation(world, name) || null; }

// Персональные шаблоны: кто главное действующее лицо события.
const PRIMARY_PATTERNS = [
  { kind: 'nation', re: /^Новая нация (.+?) выделена из (.+?)\.?$/ },
  { kind: 'nation', re: /^В результате раскола откололась нация (.+?)\.?$/ },
  { kind: 'nation', re: /^Раскол! Лидер (.+?) с чертой/ },
  { kind: 'nation', re: /^Новый лидер (.+?): / },
  { kind: 'nation', re: /^(.+?): правитель .+? умер в возрасте / },
  { kind: 'nation', re: /^(.+?): .+? назначает наследника/ },
  { kind: 'nation', re: /^(.+?): династия сменилась/ },
  { kind: 'nation', re: /^Племя (.+?) (?:осело|снялось)/ },
  { kind: 'nation', re: /^Катастрофа обрушилась на (.+?):/ },
  { kind: 'nation', re: /^(.+?) основала религию «/ },
  { kind: 'nation', re: /^(.+?) приняла религию «/ },
  { kind: 'nation', re: /^(.+?) выделила новое происхождение: / },
  { kind: 'nation', re: /^(.+?) аннексировала (.+?)!?$/ },
  { kind: 'nation', re: /^Нация (.+?) (?:исчезла|удалена|возрождена)/ },
  { kind: 'nation', re: /^Племя (.+?) основана/ },
  { kind: 'nation', re: /^Нация (.+?) основана/ },
  { kind: 'nation', re: /^Форты нации (.+?) разрушены/ },
  { kind: 'faith', re: /^Религия «(.+?)» распространена на/ },
  { kind: 'faith', re: /религию «(.+?)»/ },
  { kind: 'origin', re: /происхождение: (.+?)\)/ },
  { kind: 'origin', re: /новое происхождение: (.+?)\.?$/ },
  { kind: 'fort', re: /^Построен форт «(.+?)»/ },
  { kind: 'marker', re: /^Поставлен маркер «(.+?)»/ },
];
const SECONDARY_PATTERNS = [
  { kind: 'nation', re: /выделена из (.+?)\.?$/ },
  { kind: 'nation', re: /распространена на (.+?)\.?$/ },
  { kind: 'nation', re: /^(.+?) аннексировала (.+?)!?$/ },
  { kind: 'faith', re: /религию «(.+?)»/ },
];

function resolveRef(world, kind, name) {
  if (!name) return null;
  if (kind === 'nation') return findNation(world, name) || findDead(world, name);
  if (kind === 'faith') return findFaith(world, name);
  if (kind === 'origin') return findOrigin(world, name);
  if (kind === 'fort') return findFort(world, name);
  if (kind === 'marker') return findMarker(world, name);
  return null;
}

export function extractRefs(world, text) {
  const refs = [];
  const seen = new Set();
  const push = (r) => { if (r && !seen.has(r.kind + ':' + r.name)) { seen.add(r.kind + ':' + r.name); refs.push(r); } };
  for (const p of PRIMARY_PATTERNS) {
    const m = p.re.exec(text);
    if (!m) continue;
    const name = p.kind === 'nation' && /аннексировала/.test(text) ? m[1] : m[1];
    push(resolveRef(world, p.kind, name));
    break;
  }
  for (const p of SECONDARY_PATTERNS) {
    const m = p.re.exec(text);
    if (!m) continue;
    const name = /аннексировала/.test(p.re.source) ? m[2] : m[1];
    push(resolveRef(world, p.kind, name));
  }
  // Общий скан: названия из текста (страховка от незнакомых формулировок).
  if (!refs.length) {
    const cands = [];
    const scan = (kind, list, key = 'name', colorKey = 'color') => {
      for (const it of list) {
        const nm = it && it[key];
        if (nm && String(nm).length >= 3 && text.includes(nm)) cands.push({ kind, name: nm, idx: text.indexOf(nm), len: String(nm).length, id: it.id, color: colorKey ? (it[colorKey] ?? null) : null });
      }
    };
    scan('nation', Object.values(world.nations || {}));
    scan('faith', Object.values(world.faiths || {}));
    scan('origin', Object.values(world.origins || {}));
    scan('fort', world.forts || [], 'name', null);
    scan('marker', world.markers || [], 'name', null);
    cands.sort((a, b) => a.idx - b.idx || b.len - a.len);
    for (const c of cands) push({ kind: c.kind, id: c.id, name: c.name, color: c.color });
  }
  return refs;
}

// ------------------------------------------------------------------ состояние
function epochKeyByRuName(name) {
  for (const [key, info] of Object.entries(BALANCE.ages || {})) {
    if (info.ru === name || info.name === name || (info.ru && name.includes(info.ru.replace(/^Эпоха /, '')))) return key;
  }
  return null;
}
export function epochLabel(key) {
  const info = key && BALANCE.ages ? BALANCE.ages[key] : null;
  return info ? (info.ru || info.name) : 'Вне эпох';
}
export function epochColor(key) {
  const info = key && BALANCE.ages ? BALANCE.ages[key] : null;
  return info ? info.color : '#8b94a3';
}

export function ensureChronicle(world) {
  let ch = world.chronicle;
  if (!ch || !Array.isArray(ch.events)) {
    ch = { version: 1, events: [], epochs: [], cardPlays: [], nextId: 1, currentEpoch: null, lastEpochSummary: null };
    world.chronicle = ch;
  }
  if (!Array.isArray(ch.epochs)) ch.epochs = [];
  if (!Array.isArray(ch.cardPlays)) ch.cardPlays = [];
  if (!ch.nextId) ch.nextId = ch.events.length + 1;
  ch.mapTitle = world.mapTitle || '';
  ch.mapId = world.mapId || '';
  if (ch.currentEpoch === undefined) ch.currentEpoch = null;
  if (!ch.currentEpoch && world.epoch) {
    ch.currentEpoch = { key: world.epoch, fromTurn: world.turnNumber, areas: countAreas(world) };
  }
  return ch;
}

function startEpoch(world, ch, key, turn) {
  ch.currentEpoch = { key, fromTurn: turn, areas: countAreas(world) };
}

function cardsInRange(ch, fromTurn, toTurn) {
  const map = new Map();
  for (const p of ch.cardPlays) {
    if (p.turn < fromTurn || p.turn > toTurn) continue;
    const cur = map.get(p.cardId) || { id: p.cardId, title: p.title || p.cardId, count: 0 };
    cur.count++;
    map.set(p.cardId, cur);
  }
  return [...map.values()].sort((a, b) => b.count - a.count);
}

function buildEpochSummary(world, ch, entry) {
  const fromTurn = entry.fromTurn;
  const toTurn = world.turnNumber;
  const evs = ch.events.filter(e => e.turn >= fromTurn && e.turn <= toTurn && e.type !== 'epoch');
  const count = (t) => evs.filter(e => e.type === t).length;
  const died = (e) => /исчезла|удалена/.test(e.text);
  const born = evs.filter(e => e.type === 'founding' || (e.type === 'split' && /выделена из|откололась/.test(e.text))).length;
  const fell = evs.filter(e => e.type === 'fall' && died(e)).length;
  const religions = evs.filter(e => e.type === 'religion' && /основала религию/.test(e.text)).length;
  // Кто вырос больше всех: разница площадей с начала эпохи.
  const nowAreas = countAreas(world);
  const startAreas = entry.areas || {};
  let topGrower = null;
  for (const n of Object.values(world.nations || {})) {
    const gain = (nowAreas[n.id] || 0) - (startAreas[n.id] || 0);
    if (gain > 0 && (!topGrower || gain > topGrower.gain)) topGrower = { id: n.id, name: n.name, color: n.color, gain };
  }
  let topNation = null;
  for (const n of Object.values(world.nations || {})) {
    const area = nowAreas[n.id] || 0;
    if (!topNation || area > topNation.area) topNation = { id: n.id, name: n.name, color: n.color, area };
  }
  const cards = cardsInRange(ch, fromTurn, toTurn);
  return {
    key: entry.key || null, name: entry.name || epochLabel(entry.key),
    fromTurn, toTurn, turns: Math.max(1, toTurn - fromTurn + 1),
    born, fell, splits: count('split'), unions: count('union'), religions, disasters: count('disaster'),
    forts: count('fort'), origins: count('origin'), leaders: count('leader'), revivals: count('revival'),
    nationsAlive: Object.keys(world.nations || {}).length,
    topGrower, topNation, topCard: cards[0] || null,
  };
}

export function summaryToText(s) {
  const parts = [];
  parts.push(`родилось наций: ${s.born}`);
  parts.push(`исчезло: ${s.fell}`);
  if (s.unions) parts.push(`уний: ${s.unions}`);
  if (s.splits) parts.push(`расколов: ${s.splits}`);
  if (s.religions) parts.push(`основано религий: ${s.religions}`);
  if (s.disasters) parts.push(`катастроф: ${s.disasters}`);
  if (s.topGrower) parts.push(`больше всех выросла ${s.topGrower.name} (+${s.topGrower.gain} кл.)`);
  if (s.topCard) parts.push(`чаще выпадала карта «${s.topCard.title}» (${s.topCard.count})`);
  return parts.join('; ');
}

// Запись события из уведомления мира. Возвращает запись или null (служебные подсказки).
export function recordNotice(world, notice) {
  if (!notice || !notice.text) return null;
  const ch = ensureChronicle(world);
  const text = String(notice.text).trim();
  const type = classifyNotice(text, notice.kind);
  if (!type) return null;
  let refs = extractRefs(world, text);
  const meta = typeMeta(type);
  const turn = notice.turn ?? world.turnNumber ?? 1;

  if (type === 'epoch' && /^Началась /.test(text)) {
    const name = text.replace(/^Началась\s+/, '').replace(/\.$/, '');
    const key = epochKeyByRuName(name) || world.epoch || null;
    startEpoch(world, ch, key, turn);
    refs = [];
    const ev = pushEvent(world, ch, { turn, epochKey: key, type, icon: meta.icon, kind: notice.kind || 'info', text, refs, primary: null });
    return ev;
  }
  if (type === 'epoch' && /завершена/.test(text)) {
    const m = /^Эпоха «(.*?)» завершена/.exec(text);
    const name = (m && m[1]) || '';
    const entry = ch.currentEpoch || { key: epochKeyByRuName(name), fromTurn: ch.events.length ? 1 : turn, areas: {} };
    const key = epochKeyByRuName(name) || entry.key || null;
    const summary = buildEpochSummary(world, ch, { ...entry, key, name: name || epochLabel(key) });
    ch.epochs.push({ ...summary });
    ch.currentEpoch = null;
    ch.lastEpochSummary = ch.epochs[ch.epochs.length - 1];
    const ev = pushEvent(world, ch, {
      turn, epochKey: key, type: 'epoch', icon: '⏳', kind: 'info', text, refs: [], primary: null,
      data: { summaryKey: ch.epochs.length - 1, summary },
      summaryText: `Итоги эпохи «${summary.name}» (ходы ${summary.fromTurn}–${summary.toTurn}): ${summaryToText(summary)}.`,
    });
    return ev;
  }
  // При смене эпохи картой «age» без явного «завершена» — закрываем прошлую эпоху молча.
  if (world.epoch && ch.currentEpoch && ch.currentEpoch.key !== world.epoch && type !== 'epoch') {
    const entry = ch.currentEpoch;
    const summary = buildEpochSummary(world, ch, entry);
    ch.epochs.push({ ...summary });
    ch.currentEpoch = { key: world.epoch, fromTurn: turn, areas: countAreas(world) };
  }
  const primary = refs[0] || null;
  return pushEvent(world, ch, { turn, epochKey: world.epoch || null, type, icon: meta.icon, kind: notice.kind || 'info', text, refs, primary });
}

function pushEvent(world, ch, ev) {
  const e = { id: ch.nextId++, ...ev };
  ch.events.push(e);
  // Летопись растёт всю партию, но защищаемся от бесконечного разрастания сейва.
  if (ch.events.length > 6000) ch.events.splice(0, ch.events.length - 6000);
  return e;
}

export function recordCardPlayed(world, cardId, title, nationName = '') {
  const ch = ensureChronicle(world);
  ch.cardPlays.push({ turn: world.turnNumber || 1, cardId, title: title || cardId, nation: nationName || '' });
  if (ch.cardPlays.length > 800) ch.cardPlays.splice(0, ch.cardPlays.length - 800);
}

// ------------------------------------------------------------------ выборки
export function filterEvents(ch, { type = 'all', nationId = null, nationName = null, epochKey = 'any', q = '' } = {}) {
  const query = String(q || '').trim().toLowerCase();
  return (ch.events || []).filter((e) => {
    if (type && type !== 'all' && e.type !== type) return false;
    if (epochKey && epochKey !== 'any') {
      if (epochKey === 'none' ? e.epochKey != null : e.epochKey !== epochKey) return false;
    }
    if (nationId != null || nationName) {
      const hit = (e.refs || []).some(r => r.kind === 'nation' && ((nationId != null && r.id === nationId) || (nationName && r.name === nationName)));
      if (!hit) return false;
    }
    if (query && !String(e.text || '').toLowerCase().includes(query)) return false;
    return true;
  });
}

export function groupByEpoch(ch, events) {
  const groups = [];
  let cur = null;
  for (const e of events) {
    const key = e.epochKey || null;
    if (!cur || cur.key !== key) {
      cur = { key, label: epochLabel(key), color: epochColor(key), events: [] };
      groups.push(cur);
    }
    cur.events.push(e);
  }
  return groups;
}

// Персональная хроника нации: выборка из общей летописи (п. 11).
export function nationChronicle(world, nation) {
  if (!nation) return { events: [], stats: null };
  const ch = ensureChronicle(world);
  const events = filterEvents(ch, { nationId: nation.id, nationName: nation.name });
  const has = (e, re) => re.test(e.text);
  const founded = events.find(e => e.type === 'founding' || (e.type === 'split' && /выделена из|откололась нация/.test(e.text)));
  const stats = {
    foundedTurn: founded ? founded.turn : null,
    leaders: events.filter(e => e.type === 'leader').length + (founded ? 1 : 0),
    splits: events.filter(e => e.type === 'split').length,
    unions: events.filter(e => e.type === 'union').length,
    falls: events.filter(e => e.type === 'fall' && has(e, /исчезла|удалена/)).length,
    religions: events.filter(e => e.type === 'religion').length,
    disasters: events.filter(e => e.type === 'disaster').length,
    forts: events.filter(e => e.type === 'fort').length,
    turns: Math.max(0, (world.turnNumber || 1) - (founded ? founded.turn : 1)),
  };
  return { events, stats };
}

// Лента времени эпох для полосы в летописи (п. 5).
export function timeline(ch, world) {
  const segs = [];
  for (const ep of ch.epochs || []) segs.push({ key: ep.key || null, from: ep.fromTurn, to: ep.toTurn, label: ep.name, color: epochColor(ep.key), summary: ep });
  const cur = ch.currentEpoch;
  if (cur) segs.push({ key: cur.key || 'none', from: cur.fromTurn, to: world.turnNumber || cur.fromTurn, label: epochLabel(cur.key), color: epochColor(cur.key), current: true });
  return segs;
}

// ------------------------------------------------------------------ экспорт
function htmlEsc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function rankingRows(world) {
  const rows = Object.values(world.nations || {}).map(n => ({ name: n.name, color: n.color, area: n.area || 0, isTribe: n.isTribe, leader: n.leader ? n.leader.name : '' }));
  rows.sort((a, b) => b.area - a.area || a.name.localeCompare(b.name));
  return rows;
}

export function chronicleMarkdown(world, { style = 'chronicle' } = {}) {
  const ch = ensureChronicle(world);
  const title = ch.mapTitle || world.mapTitle || 'Карта';
  const lines = [];
  lines.push(`# Хроника мира на карте «${title}»`);
  lines.push('');
  lines.push(`_Летопись партии · ходов: ${world.turnNumber || 1} · событий: ${ch.events.length}_`);
  lines.push('');
  const events = ch.events;
  let lastEpochCell = '§';
  let group = [];
  const flush = () => {
    if (!group.length) return;
    lines.push(...group);
    lines.push('');
    group = [];
  };
  for (const e of events) {
    const key = e.epochKey || null;
    if (key !== lastEpochCell) {
      flush();
      lastEpochCell = key;
      group.push(`## ${epochLabel(key)}`);
      group.push('');
      group.push(`_Ходы: ${(filterEvents(ch, { epochKey: key === null ? 'none' : key })[0] || {}).turn ?? '—'}–${(filterEvents(ch, { epochKey: key === null ? 'none' : key }).slice(-1)[0] || {}).turn ?? '—'}_`);
      group.push('');
    }
    group.push(`- **Ход ${e.turn}** ${e.icon || '✦'} ${styleText(e.text, style, e.type)}`);
    if (e.summaryText) group.push(`  - ${e.summaryText}`);
  }
  flush();
  if (ch.epochs && ch.epochs.length) {
    lines.push('## Итоги эпох');
    lines.push('');
    for (const ep of ch.epochs) lines.push(`- **${ep.name}** (ходы ${ep.fromTurn}–${ep.toTurn}): ${summaryToText(ep)}`);
    lines.push('');
  }
  const rows = rankingRows(world);
  if (rows.length) {
    lines.push('## Итоговый рейтинг');
    lines.push('');
    lines.push('| # | Нация | Площадь | Лидер |');
    lines.push('|---|---|---|---|');
    rows.forEach((r, i) => lines.push(`| ${i + 1} | ${r.name} | ${r.area} | ${r.leader || '—'} |`));
    lines.push('');
  }
  lines.push(`_Экспортировано из World Soup · ${new Date().toLocaleDateString('ru-RU')}_`);
  return lines.join('\n');
}

export function chronicleHTML(world, { style = 'chronicle' } = {}) {
  const ch = ensureChronicle(world);
  const title = ch.mapTitle || world.mapTitle || 'Карта';
  const groups = groupByEpoch(ch, ch.events);
  const rows = rankingRows(world);
  const blocks = groups.map((g) => {
    const items = g.events.map((e) => {
      const dot = e.primary && e.primary.color ? `<span class="dot" style="background:${htmlEsc(e.primary.color)}"></span>` : '';
      const summary = e.summaryText ? `<div class="sum">${htmlEsc(e.summaryText)}</div>` : '';
      return `<li class="t-${htmlEsc(e.type)}"><span class="turn">Ход ${e.turn}</span><span class="ico" style="color:${htmlEsc(g.color)}">${htmlEsc(e.icon || '✦')}</span>${dot}<span class="txt">${htmlEsc(styleText(e.text, style, e.type))}</span>${summary}</li>`;
    }).join('\n');
    return `<section class="epoch"><h2><span class="bar" style="background:${htmlEsc(g.color)}"></span>${htmlEsc(g.label)} <small>· событий: ${g.events.length} · ходы ${g.events[0].turn}–${g.events[g.events.length - 1].turn}</small></h2><ul>${items}</ul></section>`;
  }).join('\n');
  const epochs = (ch.epochs || []).map(ep => `<li><b>${htmlEsc(ep.name)}</b> (ходы ${ep.fromTurn}–${ep.toTurn}): ${htmlEsc(summaryToText(ep))}</li>`).join('\n');
  const rank = rows.map((r, i) => `<tr><td>${i + 1}</td><td><span class="dot" style="background:${htmlEsc(r.color)}"></span>${htmlEsc(r.name)}${r.isTribe ? ' <em>(племя)</em>' : ''}</td><td>${r.area}</td><td>${htmlEsc(r.leader || '—')}</td></tr>`).join('\n');
  return `<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Хроника мира на карте «${htmlEsc(title)}»</title>
<style>
:root{color-scheme:light}
body{margin:0;background:#f4ecd8;color:#2b2118;font:16px/1.5 Georgia,'Times New Roman',serif}
main{max-width:820px;margin:0 auto;padding:2.2em 1.2em 3em}
h1{font-size:2em;margin:0 0 .2em;letter-spacing:.01em}
.sub{color:#6b5a44;font-style:italic;margin-bottom:1.6em}
.epoch{margin:1.8em 0}
.epoch h2{font-size:1.25em;border-bottom:1px solid #c9b892;padding-bottom:.25em;display:flex;align-items:center;gap:.5em}
.epoch h2 small{font-weight:normal;color:#6b5a44;font-size:.75em}
.bar{display:inline-block;width:.55em;height:1.1em;border-radius:2px}
ul{list-style:none;padding:0;margin:.6em 0}
li{display:flex;flex-wrap:wrap;align-items:baseline;gap:.45em;padding:.3em 0;border-bottom:1px dotted #d8c8a6}
.turn{font-variant-numeric:tabular-nums;color:#8a7457;font-size:.85em;min-width:4.2em}
.ico{width:1.2em;text-align:center}
.dot{display:inline-block;width:.7em;height:.7em;border-radius:50%;margin-right:.35em;flex:none}
.txt{flex:1 1 60%}
.sum{flex:1 1 100%;padding-left:6.4em;color:#5a4a36;font-size:.9em;font-style:italic}
table{border-collapse:collapse;width:100%;font-size:.95em}
td,th{padding:.35em .5em;border-bottom:1px solid #d8c8a6;text-align:left}
footer{margin-top:2.4em;color:#8a7457;font-size:.85em;text-align:center}
</style></head>
<body><main>
<h1>Хроника мира на карте «${htmlEsc(title)}»</h1>
<div class="sub">Летопись партии · ходов: ${world.turnNumber || 1} · событий: ${ch.events.length}</div>
${blocks || '<p>Событий пока нет — история только начинается.</p>'}
${epochs ? `<section class="epoch"><h2><span class="bar" style="background:#8a7457"></span>Итоги эпох</h2><ul>${epochs}</ul></section>` : ''}
${rank ? `<section class="epoch"><h2><span class="bar" style="background:#8a7457"></span>Итоговый рейтинг</h2><table><tr><th>#</th><th>Нация</th><th>Площадь</th><th>Лидер</th></tr>${rank}</table></section>` : ''}
<footer>Экспортировано из World Soup · ${new Date().toLocaleDateString('ru-RU')}</footer>
</main></body></html>`;
}

export function chronicleFileName(world, ext) {
  const ch = ensureChronicle(world);
  const base = String(ch.mapId || 'world').replace(/[^a-z0-9_-]+/gi, '_');
  return `world-soup-chronicle-${base}-turn${world.turnNumber || 1}.${ext}`;
}


// ------------------------------------------------------------------ стиль летописца (п. 8)
export const CHRONICLE_STYLES = [
  { id: 'dry', label: 'Сухо и документально' },
  { id: 'epic', label: 'Эпично' },
  { id: 'ironic', label: 'С иронией' },
];
function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
export function styleText(text, style = 'dry', type = 'event') {
  const t = String(text || '');
  if (!style || style === 'dry') return t;
  if (style === 'epic') {
    if (type === 'split') return `Великий раскол сотряс мир: ${t.replace(/\.$/, '')}. Так рождаются новые знамёна.`;
    if (type === 'union') return `Под одной короной: ${t.replace(/\.$/, '')}. История запомнит этот день.`;
    if (type === 'fall') return `Пепел и забвение: ${t.replace(/\.$/, '')}. Память о былом величии останется в веках.`;
    if (type === 'religion') return `Свет новой веры: ${t.replace(/\.$/, '')}.`;
    if (type === 'disaster') return `Небеса разверзлись: ${t.replace(/\.$/, '')}!`;
    if (type === 'founding') return `Из искры — пламя: ${t.replace(/\.$/, '')}.`;
    return cap(t.replace(/\.$/, '')) + ' — и мир уже не будет прежним.';
  }
  // ironic
  if (type === 'split') return `Ну конечно, без этого никак: ${t.replace(/\.$/, '')}.`;
  if (type === 'union') return `Слоны женились на слонах: ${t.replace(/\.$/, '')}.`;
  if (type === 'fall') return `Бывает: ${t.replace(/\.$/, '')}.`;
  if (type === 'religion') return `Ещё один повод для споров: ${t.replace(/\.$/, '')}.`;
  if (type === 'disaster') return `Упс: ${t.replace(/\.$/, '')}.`;
  if (type === 'founding') return `Очередной претендент на величие: ${t.replace(/\.$/, '')}.`;
  return `Как и ожидалось: ${t.replace(/\.$/, '')}.`;
}

// ------------------------------------------------------------------ черновики заметок летописца (п. 7)
export function noteDrafts(ev, world) {
  const name = (ev && ev.primary && ev.primary.name) || 'Нация';
  const t = ev ? ev.type : 'event';
  const turn = ev ? ev.turn : (world ? world.turnNumber : 1);
  const out = [];
  if (t === 'split') out.push(
    `Ход ${turn}. Чаша терпения переполнилась: ${name} решила идти своим путём.`,
    `Ход ${turn}. На карте стало на одно знамя больше — ${name} отделилась.`,
    `Ход ${turn}. Так распадаются империи: ${name} больше не подчиняется прежней воле.`);
  else if (t === 'union') out.push(
    `Ход ${turn}. Две короны стали одной: ${name} приняла чужую волю.`,
    `Ход ${turn}. Мир стало нельзя поделить прежними границами.`,
    `Ход ${turn}. Уния скреплена печатью — и не одной жизнью.`);
  else if (t === 'religion') out.push(
    `Ход ${turn}. Вера вошла в дома ${name} — тихо, как рассвет.`,
    `Ход ${turn}. ${name} молится иначе, чем вчера.`,
    `Ход ${turn}. Зажглась новая лампада над землями ${name}.`);
  else if (t === 'disaster') out.push(
    `Ход ${turn}. Беда не спрашивает имён — и ${name} заплатила за это.`,
    `Ход ${turn}. Земля под ${name} дрогнула, и старые карты стали неверны.`,
    `Ход ${turn}. Летописцы ${name} записали этот год чёрными чернилами.`);
  else if (t === 'fall') out.push(
    `Ход ${turn}. ${name} ушла с карты, но осталась в памяти.`,
    `Ход ${turn}. Последний правитель ${name} не оставил наследника престолу.`,
    `Ход ${turn}. Над бывшей столицей ${name} теперь только ветер.`);
  else if (t === 'founding') out.push(
    `Ход ${turn}. ${name} заявила о себе миру.`,
    `Ход ${turn}. Первый колышек вбит — ${name} стоит.`,
    `Ход ${turn}. История ${name} начинается с этой строки.`);
  else if (t === 'leader') out.push(
    `Ход ${turn}. Новый правитель ${name} принял державу из рук предшественника.`,
    `Ход ${turn}. Корона ${name} нашла новую голову.`,
    `Ход ${turn}. Да здравствует новый лидер ${name}!`);
  else if (t === 'revival') out.push(
    `Ход ${turn}. ${name} восстала из пепла.`,
    `Ход ${turn}. Потерянное знамя ${name} вновь поднято.`,
    `Ход ${turn}. Никто не ждал возвращения ${name} — и всё же оно случилось.`);
  else out.push(
    `Ход ${turn}. ${ev ? ev.text : 'Событие'} — стоит запомнить.`,
    `Ход ${turn}. День, о котором ещё вспомнят.`,
    `Ход ${turn}. В хронике появилась новая строка.`);
  return out;
}

// ------------------------------------------------------------------ итоги мира (п. 10)
export function worldTotals(world) {
  const ch = ensureChronicle(world);
  const nations = Object.values(world.nations || {});
  const byArea = [...nations].sort((a, b) => (b.area || 0) - (a.area || 0));
  const areas = countAreas(world);
  const oldest = [...nations].sort((a, b) => (a.foundedTurn || 0) - (b.foundedTurn || 0))[0] || null;
  const foundTurn = (n) => { const ev = ch.events.find(e => e.type === 'founding' && e.primary && e.primary.kind === 'nation' && e.primary.name === n.name); return ev ? ev.turn : (n.foundedTurn || 1); };
  const oldestN = [...nations].sort((a, b) => foundTurn(a) - foundTurn(b))[0] || null;
  const splitsBy = {}, faithBy = {};
  for (const e of ch.events) {
    for (const r of e.refs || []) {
      if (r.kind !== 'nation') continue;
      if (e.type === 'split') splitsBy[r.name] = (splitsBy[r.name] || 0) + 1;
      if (e.type === 'religion') faithBy[r.name] = (faithBy[r.name] || 0) + 1;
    }
  }
  const topKey = (obj) => { let best = null; for (const [k, v] of Object.entries(obj)) if (!best || v > best.v) best = { name: k, v }; return best; };
  const mostSplits = topKey(splitsBy);
  const mostReligious = topKey(faithBy);
  const revived = [...new Set(ch.events.filter(e => e.type === 'revival').flatMap(e => (e.refs || []).filter(r => r.kind === 'nation').map(r => r.name)))];
  const dead = world.deadNations || [];
  const relics = (world.forts || []).length + (world.markers || []).length;
  return {
    turns: world.turnNumber || 1, mapTitle: world.mapTitle || '',
    largest: byArea[0] ? { name: byArea[0].name, color: byArea[0].color, area: areas[byArea[0].id] || byArea[0].area || 0 } : null,
    oldest: oldestN ? { name: oldestN.name, color: oldestN.color, since: foundTurn(oldestN) } : null,
    mostSplits, mostReligious, revived, deadCount: dead.length, alive: nations.length,
    faiths: Object.keys(world.faiths || {}).length, origins: Object.keys(world.origins || {}).length,
    relics, events: ch.events.length, epochs: (ch.epochs || []).length,
    phoenix: revived[0] || null,
  };
}
