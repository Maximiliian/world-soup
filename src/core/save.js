// Сохранения, сценарии, пользовательские карты и настройки: IndexedDB + экспорт/импорт JSON.
import { DEFAULT_SETTINGS, BALANCE } from '../config/balance.js';
import { ensureRegionalNames, regionForNation, resolveRegion } from './leaderNames.js';

const DB_NAME = 'world-soup-web';
const DB_VERSION = 1;
const STORES = ['saves', 'scenarios', 'customs', 'kv'];

let _dbPromise = null;
const memory = { saves: new Map(), scenarios: new Map(), customs: new Map(), kv: new Map() };

function hasIDB() {
  return typeof indexedDB !== 'undefined';
}

function openDB() {
  if (!hasIDB()) return Promise.resolve(null);
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve) => {
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      console.warn('IndexedDB недоступна:', err);
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { console.warn('IndexedDB не открылась:', req.error); resolve(null); };
    req.onblocked = () => resolve(null);
  });
  return _dbPromise;
}

async function dbGetAll(store) {
  const db = await openDB();
  if (!db) return Array.from(memory[store].values());
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(store, id) {
  const db = await openDB();
  if (!db) return memory[store].get(id) ?? null;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(id);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(store, value) {
  const db = await openDB();
  if (!db) { memory[store].set(value.id, value); return value; }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error);
  });
}

async function dbDelete(store, id) {
  const db = await openDB();
  if (!db) { memory[store].delete(id); return; }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ------------------------------------------------------------ миграция правителей (задача 14)
// Старые сохранения без regionId/culture у лидера/наследника: определяем регион по столице/клеткам/
// последнему центру (regionForNation) или по уже записанному regionId. Идемпотентно: заполняет только
// пустые поля и не трогает записи, если реестра карты нет (regionForNation вернёт null).
function leaderRegionHit(world, holder, leader) {
  try {
    if (leader && typeof leader.regionId === 'string' && leader.regionId) {
      const r = resolveRegion(world, leader.regionId);
      if (r) return r;
    }
  } catch { /* fallback ниже */ }
  try { return regionForNation(world, holder) || null; } catch { return null; }
}

export function migrateWorldLeaders(world) {
  if (!world || typeof world !== 'object') return 0;
  let changed = 0;
  const migrateHolder = (holder) => {
    if (!holder || typeof holder !== 'object') return;
    const l = holder.leader && typeof holder.leader === 'object' ? holder.leader : null;
    if (l) {
      if (!l.regionId || !l.culture) {
        const hit = leaderRegionHit(world, holder, l);
        if (hit) {
          if (!l.regionId && hit.regionId) { l.regionId = hit.regionId; changed++; }
          if (!l.culture && hit.culture) { l.culture = hit.culture; changed++; }
        }
      }
      if (holder.id != null && !holder.regionId && l.regionId) { holder.regionId = l.regionId; changed++; }
    }
    const h = holder.heir;
    if (h && typeof h === 'object' && h.name) {
      if (!Number.isFinite(h.age)) {
        const c = BALANCE.leader || {};
        const min = Number.isFinite(c.heirAgeMin) ? c.heirAgeMin : 18;
        const max = Number.isFinite(c.heirAgeMax) ? c.heirAgeMax : 32;
        h.age = min + Math.floor(Math.random() * (Math.max(min, max) - min + 1));
        changed++;
      }
      if (!h.regionId || !h.culture) {
        const hit = leaderRegionHit(world, holder, h);
        if (hit) {
          if (!h.regionId && hit.regionId) { h.regionId = hit.regionId; changed++; }
          if (!h.culture && hit.culture) { h.culture = hit.culture; changed++; }
        }
      }
    }
  };
  for (const n of Object.values(world.nations || {})) migrateHolder(n);
  for (const d of world.deadNations || []) migrateHolder(d);
  return changed;
}

// Подготовка мира после загрузки старого сохранения: сначала ждём реестр регионов карты
// (ensureRegionalNames), затем мигрируем регион/культуру старых правителей. Ошибки сети не ломают загрузку.
export async function prepareWorldLeaders(world, opts = {}) {
  if (!world) return world;
  try { await ensureRegionalNames(world, opts); } catch { /* нет реестра/офлайн — регион не заполняем */ }
  try { migrateWorldLeaders(world); } catch (err) { console.warn('migrateWorldLeaders:', err); }
  return world;
}

// ------------------------------------------------------------ names
export function validateName(name, { min = 1, max = 48, label = 'Имя' } = {}) {
  const raw = String(name ?? '');
  const s = raw.trim();
  if (!s) return { ok: false, error: `${label}: имя не может быть пустым.` };
  if (s.length < min) return { ok: false, error: `${label}: слишком короткое имя (минимум ${min} симв.).` };
  if (s.length > max) return { ok: false, error: `${label}: слишком длинное имя (максимум ${max} симв.).` };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f<>\\/|*?"]/.test(s)) {
    return { ok: false, error: `${label}: недопустимые символы (управляющие, кавычки, слэши, < >).` };
  }
  if (/^\s|\s$/.test(raw)) {
    return { ok: false, error: `${label}: имя не должно начинаться или заканчиваться пробелом.` };
  }
  return { ok: true, value: s };
}

export function slugify(s) {
  return String(s).trim().toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'file';
}

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

// ------------------------------------------------------------ saves & scenarios
export function makeSaveRecord(world, name, extra = {}) {
  return {
    id: makeId('save'),
    name,
    savedAt: Date.now(),
    turn: world.turnNumber,
    mapTitle: world.mapTitle || world.mapId,
    mapId: world.mapId,
    nations: Object.keys(world.nations).length,
    ...extra,
    data: world.toJSON(),
  };
}

export function makeScenarioRecord(world, name, extra = {}) {
  const json = world.toJSON();
  return {
    id: makeId('scen'),
    name,
    savedAt: Date.now(),
    turn: world.turnNumber,
    mapTitle: world.mapTitle || world.mapId,
    mapId: world.mapId,
    nations: Object.keys(world.nations).length,
    deadNations: world.deadNations.length,
    ...extra,
    // Scenario = сохранение + список исчезнувших наций (они уже внутри мира, дублируем явно)
    data: { ...json, deadNations: world.deadNations },
  };
}

export async function listSaves() {
  const rows = await dbGetAll('saves');
  return rows.sort((a, b) => b.savedAt - a.savedAt);
}
export async function listScenarios() {
  const rows = await dbGetAll('scenarios');
  return rows.sort((a, b) => b.savedAt - a.savedAt);
}
export async function listCustomMaps() {
  const rows = await dbGetAll('customs');
  return rows.sort((a, b) => (b.updated || 0) - (a.updated || 0));
}
export const saveRecord = (rec) => dbPut('saves', rec);
export const saveScenarioRecord = (rec) => dbPut('scenarios', rec);
export const saveCustomMap = (rec) => dbPut('customs', rec);
export const deleteSave = (id) => dbDelete('saves', id);
export const deleteScenario = (id) => dbDelete('scenarios', id);
export const deleteCustomMap = (id) => dbDelete('customs', id);
export const getSave = (id) => dbGet('saves', id);
export const getScenario = (id) => dbGet('scenarios', id);
export const getCustomMap = (id) => dbGet('customs', id);

// ------------------------------------------------------------ autosave (отдельно от ручных сохранений)
const AUTOSAVE_ID = 'autosave';

export function makeAutosaveRecord(world) {
  return {
    id: AUTOSAVE_ID,
    savedAt: Date.now(),
    turn: world.turnNumber,
    mapTitle: world.mapTitle || world.mapId,
    mapId: world.mapId,
    nations: Object.keys(world.nations).length,
    data: world.toJSON(),
  };
}

// Ротация автосохранений (п. 141): последний слот + два предыдущих.
const AUTOSAVE_SLOTS = ['autosave', 'autosave_p1', 'autosave_p2'];
export function autosaveSlotCount() { return AUTOSAVE_SLOTS.length; }
async function readAutoSlot(i) {
  try {
    const rec = await dbGet('kv', AUTOSAVE_SLOTS[i]);
    if (!rec || !rec.value || !rec.value.data) return null;
    return rec.value;
  } catch { return null; }
}
export async function loadAutosave() {
  return readAutoSlot(0);
}
// Список слотов автосохранения: [{slot, savedAt, turn, mapTitle, mapId, nations}].
export async function loadAutosaveSlots() {
  const out = [];
  for (let i = 0; i < AUTOSAVE_SLOTS.length; i++) {
    const r = await readAutoSlot(i);
    if (!r) continue;
    out.push({ slot: i, savedAt: r.savedAt || 0, turn: r.turn || 1, mapTitle: r.mapTitle || r.mapId || '—', mapId: r.mapId || '—', nations: r.nations || 0 });
  }
  return out;
}
export async function loadAutosaveSlot(slot) {
  const i = Number(slot);
  if (i < 0 || i >= AUTOSAVE_SLOTS.length) return null;
  return readAutoSlot(i);
}
export async function writeAutosave(rec) {
  try {
    const prev0 = await dbGet('kv', AUTOSAVE_SLOTS[0]);
    const old = prev0 && prev0.value && prev0.value.data ? prev0.value : null;
    // Сдвигаем слоты только когда это действительно другой ход/карта — иначе дублируем один и тот же ход.
    const samePoint = old && old.turn === rec.turn && old.mapId === rec.mapId && old.savedAt === rec.savedAt;
    if (!samePoint) {
      for (let i = AUTOSAVE_SLOTS.length - 1; i >= 1; i--) {
        const from = await dbGet('kv', AUTOSAVE_SLOTS[i - 1]);
        if (from && from.value && from.value.data) await dbPut('kv', { id: AUTOSAVE_SLOTS[i], value: from.value });
      }
    }
    await dbPut('kv', { id: AUTOSAVE_SLOTS[0], value: rec });
    return true;
  } catch (err) { console.warn('Автосохранение не удалось:', err); return false; }
}
export async function clearAutosave() {
  let ok = true;
  for (const id of AUTOSAVE_SLOTS) {
    try { await dbDelete('kv', id); } catch { ok = false; }
  }
  return ok;
}

export function validateSaveData(obj) {
  if (!obj || typeof obj !== 'object') return { ok: false, error: 'Файл не содержит объект сохранения.' };
  const d = obj.data && obj.data.map ? obj.data : obj;
  if (!d.map || !d.map.id || !d.map.gridW || !d.map.gridH) return { ok: false, error: 'В файле нет описания карты.' };
  if (typeof d.ownerB64 !== 'string') return { ok: false, error: 'В файле нет данных территорий (ownerB64).' };
  if (typeof d.map.biomes !== 'string' || d.map.biomes.length !== d.map.gridW * d.map.gridH) {
    return { ok: false, error: 'Повреждённая сетка биомов.' };
  }
  return { ok: true, data: d };
}

// ------------------------------------------------------------ export / import
export function downloadJSON(filename, obj) {
  const blob = new Blob([JSON.stringify(obj)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.json') ? filename : filename + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function readJSONFile(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      try { resolve(JSON.parse(String(fr.result))); }
      catch (err) { reject(new Error('Не удалось разобрать JSON: ' + err.message)); }
    };
    fr.onerror = () => reject(new Error('Не удалось прочитать файл.'));
    fr.readAsText(file);
  });
}

export function pickFile(accept = '.json,application/json') {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.style.display = 'none';
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      inp.remove();
      resolve(f || null);
    };
    document.body.appendChild(inp);
    inp.click();
  });
}

// ------------------------------------------------------------ единый файл партии и настроек (п. 142, .wsoup.json)
export const WSOUP_FORMAT = 'wsoup';
export function makeWsoupFile(world, settings, extra = {}) {
  return {
    format: WSOUP_FORMAT,
    version: 1,
    savedAt: Date.now(),
    mapTitle: world.mapTitle || world.mapId || '',
    turn: world.turnNumber || 1,
    ...extra,
    data: world.toJSON(),
    settings: settings ? JSON.parse(JSON.stringify(settings)) : null,
  };
}
// Разбирает .wsoup.json (или обычный файл сохранения / сценария / сырые данные мира).
export function parseWsoupFile(obj) {
  if (!obj || typeof obj !== 'object') return { ok: false, error: 'Файл не содержит объект.' };
  let data = null, settings = null;
  if (obj.format === WSOUP_FORMAT && obj.data) { data = obj.data; settings = obj.settings || null; }
  else if (obj.data && obj.data.map) { data = obj.data; settings = obj.settings || null; }
  else if (obj.map) { data = obj; settings = obj.settings || null; }
  if (!data) return { ok: false, error: 'В файле нет данных партии.' };
  const v = validateSaveData({ data });
  if (!v.ok) return { ok: false, error: v.error };
  return { ok: true, data: v.data, settings, name: obj.name || null, kind: obj.format === WSOUP_FORMAT ? 'wsoup' : 'save' };
}
// ------------------------------------------------------------ settings
export async function loadStoredSettings() {
  try {
    const rec = await dbGet('kv', 'settings');
    return mergeSettings(DEFAULT_SETTINGS(), rec && rec.value);
  } catch {
    return DEFAULT_SETTINGS();
  }
}

export async function persistSettings(settings) {
  try { await dbPut('kv', { id: 'settings', value: settings }); } catch (err) { console.warn(err); }
}

export function mergeSettings(base, saved) {
  if (!saved || typeof saved !== 'object') return base;
  for (const key of ['cards', 'traits', 'mechanics', 'audio', 'video', 'ui']) {
    if (saved[key] && typeof saved[key] === 'object') {
      base[key] = { ...base[key], ...saved[key] };
    }
  }
  // v2-миграция: старый дефолт радиуса форта (55) → новый дефолт (BALANCE.forts.radius = 32).
  if (saved.mechanics && Number(saved.mechanics.fortRadius) === 55) base.mechanics.fortRadius = BALANCE.forts.radius;
  return base;
}
