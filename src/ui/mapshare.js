// Обмен картами (п. 137) и проверка карт (п. 138): валидация сетки, код WSMAP1.<base64(RLE)>,
// нормализация импортированных карт, запись из состояния редактора, копирование в буфер.
import { BIOME_NAMES, BIOME_LIST } from '../config/content.js';
import { buildCustomMapPolygons } from '../core/mapdata.js';

function gridToStr(grid) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < grid.length; i += chunk) {
    s += String.fromCharCode.apply(null, grid.subarray(i, i + chunk).map(v => 48 + v));
  }
  return s;
}
function strToGrid(str, n) {
  const g = new Uint8Array(n);
  if (!str) return g;
  for (let i = 0; i < n; i++) {
    const v = (str.charCodeAt(i) || 48) - 48;
    g[i] = v >= 1 && v <= 8 ? v : 0;
  }
  return g;
}

// ------------------------------------------------------------ Проверка карты (п. 138)
// Проверяет сетку биомов: ошибки (блокируют сохранение) и предупреждения (можно сохранить, но лучше исправить).
export function validateMapGrid(grid, width, height) {
  const w = Math.max(0, width | 0), h = Math.max(0, height | 0);
  const n = w * h;
  const errors = [], warnings = [], stats = { land: 0, landShare: 0, components: 0, smallComponents: 0, smallest: 0, edgeLand: 0, biomesUsed: 0, missingBiomes: [] };
  if (!n || !grid || grid.length !== n) {
    errors.push('Сетка карты повреждена: размер не совпадает с шириной и высотой.');
    return { ok: false, errors, warnings, stats };
  }
  // Компоненты суши (4-связность) + подсчёт клеток у края карты.
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  let edgeLand = 0;
  const used = new Uint8Array(9);
  for (let i = 0; i < n; i++) {
    const v = grid[i];
    if (v >= 1 && v <= 8) {
      stats.land++;
      used[v] = 1;
      const x = i % w, y = (i / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edgeLand++;
    }
  }
  for (let i = 0; i < n; i++) {
    if (!grid[i] || seen[i]) continue;
    let sp = 0, size = 0;
    stack[sp++] = i; seen[i] = 1;
    while (sp) {
      const cur = stack[--sp]; size++;
      const cx = cur % w, cy = (cur / w) | 0;
      const nb = [
        cx > 0 ? cur - 1 : -1, cx < w - 1 ? cur + 1 : -1,
        cy > 0 ? cur - w : -1, cy < h - 1 ? cur + w : -1,
      ];
      for (const k of nb) { if (k >= 0 && grid[k] && !seen[k]) { seen[k] = 1; stack[sp++] = k; } }
    }
    stats.components++;
    if (stats.components === 1 || size > stats.smallest) stats.smallest = stats.smallest === 0 ? size : Math.max(stats.smallest, size);
    if (stats.components > 1 && size < 6) stats.smallComponents++;
  }
  stats.landShare = stats.land / n;
  stats.edgeLand = edgeLand;
  stats.biomesUsed = BIOME_LIST.filter((b) => used[b]).length;
  stats.missingBiomes = BIOME_LIST.filter((b) => !used[b] && b !== 2 && b !== 3).map((b) => BIOME_NAMES[b].split('/')[0].toLowerCase());
  if (!stats.land) errors.push('На карте нет суши — нарисуйте хотя бы немного земли.');
  else {
    if (stats.landShare < 0.02) warnings.push(`Очень мало суши: всего ${stats.land} кл. (${(stats.landShare * 100).toFixed(1)}% карты). Добавьте земли, иначе играть будет почти негде.`);
    if (stats.components > 1) warnings.push(`Суша разорвана на ${stats.components} частей: «висячие» островки без связи с основной землёй${stats.smallComponents ? ` (мелких: ${stats.smallComponents})` : ''}. Соедините их или сотрите лишние клетки.`);
    if (stats.landShare > 0.2 && stats.biomesUsed < 3) warnings.push(`Использовано биомов: ${stats.biomesUsed} из 8. Пусто: ${stats.missingBiomes.slice(0, 5).join(', ')}${stats.missingBiomes.length > 5 ? '…' : ''}. Разнообразие биомов делает карту интереснее.`);
    if (edgeLand > 0) warnings.push(`Суша выходит к краю карты (${edgeLand} кл.) — добавьте воды вокруг берега, чтобы у континента была естественная граница.`);
  }
  return { ok: !errors.length, errors, warnings, stats };
}

// ------------------------------------------------------------ Обмен картой (п. 137): код WSMAP1.<base64(RLE)>
function utf8ToB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64ToUtf8(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
export function rleEncode(str) {
  let out = '';
  for (let i = 0; i < str.length;) {
    let j = i + 1;
    while (j < str.length && str[j] === str[i]) j++;
    out += (j - i).toString(36) + ':' + str[i];
    i = j;
  }
  return out;
}
export function rleDecode(str, maxLen = 2000000) {
  let out = '';
  for (let i = 0; i < str.length;) {
    const c = str.indexOf(':', i);
    if (c < 0) throw new Error('Повреждённый код карты.');
    const cnt = parseInt(str.slice(i, c), 36);
    if (!Number.isFinite(cnt) || cnt < 1 || cnt > maxLen) throw new Error('Повреждённый код карты.');
    out += str[c + 1].repeat(cnt);
    i = c + 2;
  }
  return out;
}
export function encodeMapCode(rec) {
  const grid = typeof rec.grid === 'string' ? rec.grid : gridToStr(rec.grid);
  const packed = JSON.stringify({ v: 1, name: rec.name || 'Моя карта', w: rec.width, h: rec.height, rle: rleEncode(grid) });
  return 'WSMAP1.' + utf8ToB64(packed);
}
export function decodeMapCode(raw) {
  let code = String(raw || '').trim();
  const m = code.match(/WSMAP1\.[A-Za-z0-9+/=]+/);
  if (!m) throw new Error('Это не код карты World Soup (ожидается WSMAP1.…).');
  code = m[0];
  let obj;
  try { obj = JSON.parse(b64ToUtf8(code.slice(7))); } catch { throw new Error('Не удалось разобрать код карты.'); }
  return normalizeImportedMap(obj);
}
// Общая нормализация импортированной карты (из JSON-файла или кода).
export function normalizeImportedMap(obj) {
  const src = obj && obj.data && obj.data.grid ? obj.data : obj;
  if (!src || typeof src !== 'object') throw new Error('Файл не содержит карты.');
  let grid = src.grid, width = Number(src.width ?? src.w), height = Number(src.height ?? src.h);
  if (src.rle) { if (!Number.isFinite(width) || !Number.isFinite(height)) throw new Error('В карте нет размеров.'); grid = rleDecode(src.rle, width * height * 2); }
  if (!Number.isFinite(width) || !Number.isFinite(height)) throw new Error('В карте нет размеров.');
  width = Math.round(width); height = Math.round(height);
  if (width < 100 || width > 1000 || height < 100 || height > 1000) throw new Error('Размер карты должен быть от 100 до 1000 px.');
  let gstr;
  if (typeof grid === 'string') gstr = grid;
  else if (Array.isArray(grid)) gstr = grid.join('');
  else throw new Error('В карте нет сетки биомов.');
  if (gstr.length !== width * height) throw new Error(`Размер сетки (${gstr.length}) не совпадает с ${width}×${height}.`);
  if (!/^[0-8]+$/.test(gstr)) throw new Error('Сетка содержит недопустимые значения биомов.');
  return {
    id: src.id || null,
    name: String(src.name || 'Импортированная карта').slice(0, 48),
    width, height, grid: gstr,
    polygons: Array.isArray(src.polygons) ? src.polygons : [],
    labels: Array.isArray(src.labels) ? src.labels : [],
    created: src.created || Date.now(),
    updated: Date.now(),
  };
}
// Запись карты из состояния редактора (для экспорта/кода/сохранения).
export function recordFromState(state, name, existing = null) {
  return {
    id: state.id || ('custom_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
    name, width: state.width, height: state.height,
    grid: gridToStr(state.grid),
    polygons: state.polygons && state.polygons.length ? state.polygons : buildCustomMapPolygons(state.grid, state.width, state.height),
    labels: existing?.labels || [], created: state.created || Date.now(), updated: Date.now(),
  };
}
export async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fallback ниже */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}
