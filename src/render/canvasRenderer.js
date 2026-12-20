// Сглаженный Canvas-рендерер: биомы, территории, векторные берега, границы, подписи, форты, маркеры.
// Все тяжёлые данные держим в offscreen-канвасах и перерисовываем только при изменениях (dirty-флаги).
import { BALANCE } from '../config/balance.js';
import { BIOME_COLORS, BIOME_NAMES } from '../config/content.js';
import { hexToRgb, withAlpha, lighten } from '../core/colors.js';
import { chaikinClosed } from '../core/contours.js';
import { clamp } from '../core/rng.js';
import { MAP_INDEX } from '../core/mapdata.js';
import { chronicleMarkdown, worldTotals } from '../core/chronicle.js';

const INF = 1 << 30;
const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Кэш PNG-подложек рельефа (terrain.png) по URL: одна загрузка на карту за сессию.
const TERRAIN_IMAGES = new Map();
function terrainImage(url, onReady) {
  let img = TERRAIN_IMAGES.get(url);
  if (!img) {
    img = new Image();
    img.decoding = 'async';
    TERRAIN_IMAGES.set(url, img);
    img.src = url;
  }
  if (img.complete && img.naturalWidth > 0) { onReady(img); return img; }
  if (!img.complete) img.addEventListener('load', () => onReady(img), { once: true });
  return img.complete && img.naturalWidth > 0 ? img : null;
}

// Толщина линий рек по классу Natural Earth (scalerank 1 — крупнейшие) в мировых пикселях.
// Та же величина используется и в подложке (масштабируется через zRef), и при приближении.
const RIVER_CLASSES = [
  { maxRank: 2, width: 1.05 },
  { maxRank: 4, width: 0.72 },
  { maxRank: 7, width: 0.48 },
];
const RIVER_CSS = 'rgba(48, 108, 168, 0.52)';
const LAKE_CSS = 'rgba(40, 92, 140, 0.94)';

// Стили (темы) карты (п. 75): «Атлас» (текущий светлый), «Пергамент», «Ночь», «Политическая», «Гравюра».
// Меняют только палитру отрисовки (биомы, океан, заливки владений, чернила подписей) — логика не затрагивается.
export const MAP_STYLES = [
  { id: 'atlas', ru: 'Атлас', title: 'Классический светлый атлас' },
  { id: 'parchment', ru: 'Пергамент', title: 'Старая карта, сепия' },
  { id: 'night', ru: 'Ночь', title: 'Тёмная карта' },
  { id: 'political', ru: 'Политическая', title: 'Плоские яркие цвета, как в учебнике' },
  { id: 'engraving', ru: 'Гравюра', title: 'Ч/б штриховка с цветными границами' },
];
const MAP_STYLE_IDS = new Set(MAP_STYLES.map((s) => s.id));

// Оверлеи-«кальки» (п. 82): включаются независимо от режима карты (политика/религии/происхождения/форты).
export const MAP_OVERLAYS = [
  { id: 'biomes', ru: 'Биомы', title: 'Природные зоны: границы и названия' },
  { id: 'spices', ru: 'Приправы', title: 'Тепловая карта ресурсов (данные overlayData.spices)' },
  { id: 'trade', ru: 'Торговые пути', title: 'Пунктирные дуги торговых путей (overlayData.trade)' },
  { id: 'wonders', ru: 'Чудеса и столицы', title: 'Чудеса, столицы и форты (overlayData.wonders, nation.capital)' },
  { id: 'disease', ru: 'Болезни', title: 'Очаги эпидемий (overlayData.disease)' },
];
const OVERLAY_IDS = new Set(MAP_OVERLAYS.map((o) => o.id));

// Кисти-перья (п. 79): визуальный инструмент заливки территорий. Меняет только отрисовку —
// логика и стоимость клеток не зависят от выбора. Ключ настройки: settings.video.brushTool.
export const MAP_BRUSHES = [
  { id: 'pen', ru: 'Перо', title: 'Ровный чёткий край (по умолчанию)' },
  { id: 'charcoal', ru: 'Уголь', title: 'Зернистый штрих поверх заливки' },
  { id: 'watercolor', ru: 'Акварель', title: 'Мягкий полупрозрачный край' },
  { id: 'stamp', ru: 'Штамп', title: 'Фактурные отпечатки' },
];
const BRUSH_IDS = new Set(MAP_BRUSHES.map((b) => b.id));

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const lumOf = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b;
function mixRgb(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function saturateRgb([r, g, b], k) {
  const l = lumOf([r, g, b]);
  return [clampByte(l + (r - l) * k), clampByte(l + (g - l) * k), clampByte(l + (b - l) * k)];
}
function clampByte(v) { return Math.max(0, Math.min(255, Math.round(v))); }

function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) ^ 0x5f356495;
  h = (h ^ (h >> 13)) * 1274126177;
  h = h ^ (h >> 16);
  return ((h >>> 0) % 1000) / 1000;
}

// Полюс недоступности для набора клеток (по ограничивающему прямоугольнику — быстро и без лишней памяти).
function polylabelCells(cells, gw, minX, maxX, minY, maxY) {
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const inComp = new Uint8Array(bw * bh);
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    const y = (c / gw) | 0;
    const x = c - y * gw - minX;
    inComp[(y - minY) * bw + x] = 1;
  }
  const dist = new Int32Array(bw * bh);
  const q = new Int32Array(bw * bh);
  let tail = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const i = y * bw + x;
      if (!inComp[i]) continue;
      const edge = x === 0 || y === 0 || x === bw - 1 || y === bh - 1 ||
        !inComp[i - 1] || !inComp[i + 1] || !inComp[i - bw] || !inComp[i + bw];
      if (edge) { dist[i] = 1; q[tail++] = i; } else dist[i] = INF;
    }
  }
  let head = 0;
  while (head < tail) {
    const cur = q[head++];
    const cy = (cur / bw) | 0;
    const cx = cur - cy * bw;
    const d = dist[cur] + 1;
    if (cx > 0) { const ni = cur - 1; if (inComp[ni] && dist[ni] > d) { dist[ni] = d; q[tail++] = ni; } }
    if (cx < bw - 1) { const ni = cur + 1; if (inComp[ni] && dist[ni] > d) { dist[ni] = d; q[tail++] = ni; } }
    if (cy > 0) { const ni = cur - bw; if (inComp[ni] && dist[ni] > d) { dist[ni] = d; q[tail++] = ni; } }
    if (cy < bh - 1) { const ni = cur + bw; if (inComp[ni] && dist[ni] > d) { dist[ni] = d; q[tail++] = ni; } }
  }
  let bestI = -1, bestD = -1;
  for (let i = 0; i < inComp.length; i++) {
    if (inComp[i] && dist[i] > bestD && dist[i] < INF) { bestD = dist[i]; bestI = i; }
  }
  if (bestI < 0) return { x: minX + 0.5, y: minY + 0.5, radius: 1 };
  const by = (bestI / bw) | 0;
  const bx = bestI - by * bw;
  return { x: minX + bx + 0.5, y: minY + by + 0.5, radius: bestD };
}

// ---------------------------------------------------------------- иконки (векторные, в screen-координатах)
export function drawYurt(ctx, cx, cy, r, fill = '#ffffff', stroke = '#0b2429') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineWidth = Math.max(1, r * 0.24);
  ctx.strokeStyle = stroke;
  ctx.fillStyle = fill;
  ctx.lineJoin = 'round';
  // крыша
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.05);
  ctx.lineTo(r * 1.0, 0);
  ctx.lineTo(-r * 1.0, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // основание
  ctx.beginPath();
  ctx.rect(-r * 0.72, 0, r * 1.44, r * 0.72);
  ctx.fill();
  ctx.stroke();
  // дверь
  ctx.beginPath();
  ctx.rect(-r * 0.2, r * 0.28, r * 0.4, r * 0.44);
  ctx.fillStyle = stroke;
  ctx.fill();
  ctx.restore();
}

export function drawFortIcon(ctx, cx, cy, r, fill = '#f0b24a', stroke = '#0b2429') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineWidth = Math.max(1, r * 0.22);
  ctx.strokeStyle = stroke;
  ctx.fillStyle = fill;
  ctx.lineJoin = 'round';
  const bodyBottom = r * 0.95, bodyTop = -r * 0.1;
  // основная башня
  ctx.beginPath();
  ctx.rect(-r * 0.62, bodyTop, r * 1.24, bodyBottom - bodyTop);
  ctx.fill();
  ctx.stroke();
  // зубцы
  const merlons = [-0.62, -0.2, 0.22];
  for (const mx of merlons) {
    ctx.beginPath();
    ctx.rect(mx * r, bodyTop - r * 0.34, r * 0.4, r * 0.34);
    ctx.fill();
    ctx.stroke();
  }
  // ворота
  ctx.beginPath();
  ctx.moveTo(-r * 0.2, bodyBottom);
  ctx.lineTo(-r * 0.2, bodyBottom - r * 0.36);
  ctx.arc(0, bodyBottom - r * 0.36, r * 0.2, Math.PI, 0);
  ctx.lineTo(r * 0.2, bodyBottom);
  ctx.closePath();
  ctx.fillStyle = stroke;
  ctx.fill();
  // флаг
  ctx.beginPath();
  ctx.moveTo(r * 0.5, bodyTop - r * 0.34);
  ctx.lineTo(r * 0.5, bodyTop - r * 1.0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(r * 0.5, bodyTop - r * 1.0);
  ctx.lineTo(r * 1.05, bodyTop - r * 0.82);
  ctx.lineTo(r * 0.5, bodyTop - r * 0.64);
  ctx.closePath();
  ctx.fillStyle = '#e2574c';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

export function drawMarkerIcon(ctx, cx, cy, r, glyph = '★', color = '#f3c969', stroke = '#0b2429') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineWidth = Math.max(1, r * 0.22);
  ctx.strokeStyle = stroke;
  ctx.fillStyle = '#0b2429';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = `700 ${Math.round(r * 1.25)}px "Segoe UI Symbol", "Segoe UI", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, 0, r * 0.08);
  ctx.restore();
}

// ---------------------------------------------------------------- чудеса света (задача 17): компактные векторные иллюстрации
// Рисуются в экранных координатах: size — сторона маркера в CSS-px (экранно-постоянная), art — ключ иллюстрации из BALANCE.wonders.list[].art.
export function drawWonderIcon(ctx, cx, cy, size, art = 'palace', opts = {}) {
  const hover = !!opts.hover;
  const half = size / 2;
  const rr = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  ctx.save();
  ctx.translate(cx, cy);
  // Ореол: не больше ~1.5 радиуса маркера (в hover — 1.75), без пятен на полкарты.
  const haloMult = BALANCE.wonders.marker && BALANCE.wonders.marker.haloMult ? BALANCE.wonders.marker.haloMult : 1.5;
  const haloR = half * (hover ? Math.min(1.8, haloMult + 0.25) : haloMult);
  const hg = ctx.createRadialGradient(0, 0, half * 0.55, 0, 0, haloR);
  hg.addColorStop(0, hover ? 'rgba(255,238,176,0.5)' : 'rgba(255,224,148,0.3)');
  hg.addColorStop(0.65, hover ? 'rgba(255,226,150,0.2)' : 'rgba(255,224,148,0.1)');
  hg.addColorStop(1, 'rgba(255,224,148,0)');
  ctx.fillStyle = hg;
  ctx.beginPath(); ctx.arc(0, 0, haloR, 0, Math.PI * 2); ctx.fill();
  // Лёгкая рамка-подложка в палитре World Soup (тёмный морской + золото).
  if (hover) {
    rr(-half - 1.5, -half - 1.5, size + 3, size + 3, half * 0.4);
    ctx.strokeStyle = 'rgba(255,236,170,0.55)'; ctx.lineWidth = 1.5; ctx.stroke();
  }
  const bg = ctx.createLinearGradient(0, -half, 0, half);
  if (hover) { bg.addColorStop(0, '#2b5866'); bg.addColorStop(1, '#143540'); }
  else { bg.addColorStop(0, '#1a3d48'); bg.addColorStop(1, '#0b1e26'); }
  rr(-half, -half, size, size, half * 0.32);
  ctx.fillStyle = bg; ctx.fill();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = hover ? '#fff0b8' : '#eccb78';
  ctx.lineWidth = hover ? 2.1 : 1.7;
  ctx.stroke();
  rr(-half + 2.8, -half + 2.8, size - 5.6, size - 5.6, half * 0.24);
  ctx.strokeStyle = hover ? 'rgba(255,246,200,0.42)' : 'rgba(255,240,190,0.24)';
  ctx.lineWidth = 0.8; ctx.stroke();
  // Иллюстрация (нормированные координаты [-1, 1]).
  ctx.save();
  rr(-half * 0.78, -half * 0.78, size * 0.78, size * 0.78, half * 0.2);
  ctx.clip();
  const sc = half * 0.72;
  ctx.scale(sc, sc);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const IVORY = '#f6ecd2', GOLD = '#f2c96b', GOLD_D = '#d99a3e', TEAL = '#7fd0dc', LEAF = '#8fd07a', LEAF_D = '#5fae62', INK = '#12303a', ROSE = '#e78a72', BRONZE = '#e8b06a';
  const poly = (pts, fill, stroke = INK, lw = 0.08) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  };
  const rect = (x, y, w, h, fill, stroke = null, lw = 0.06) => {
    ctx.beginPath(); ctx.rect(x, y, w, h);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  };
  const circle = (x, y, r, fill, stroke = null, lw = 0.06) => {
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  };
  const line = (x1, y1, x2, y2, stroke, lw = 0.08) => {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
    ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke();
  };
  switch (art) {
    case 'wall': {
      // Великая стена: зубчатая стена с воротами
      for (let i = 0; i < 5; i++) rect(-0.95 + i * 0.42, -0.34, 0.24, 0.32, GOLD, INK, 0.07);
      rect(-0.95, -0.02, 1.9, 0.74, '#ecc58a', INK, 0.08);
      line(-0.95, 0.3, 0.95, 0.3, 'rgba(18,48,58,0.5)', 0.06);
      line(-0.48, 0.3, -0.48, 0.72, 'rgba(18,48,58,0.5)', 0.06);
      line(0.48, 0.3, 0.48, 0.72, 'rgba(18,48,58,0.5)', 0.06);
      ctx.beginPath(); ctx.moveTo(-0.26, 0.72); ctx.lineTo(-0.26, 0.42); ctx.arc(0, 0.42, 0.26, Math.PI, 0); ctx.lineTo(0.26, 0.72); ctx.closePath();
      ctx.fillStyle = INK; ctx.fill();
      break;
    }
    case 'lighthouse': {
      // Александрийский маяк: башня с фонарём и лучами
      poly([[-0.8, 0.88], [0.8, 0.88], [0.46, 0.6], [-0.46, 0.6]], '#5f8a8f', INK, 0.07);
      poly([[-0.26, -0.34], [0.26, -0.34], [0.46, 0.62], [-0.46, 0.62]], IVORY, INK, 0.08);
      poly([[-0.33, 0.04], [0.33, 0.04], [0.39, 0.24], [-0.39, 0.24]], ROSE, null);
      poly([[-0.41, 0.4], [0.41, 0.4], [0.45, 0.56], [-0.45, 0.56]], ROSE, null);
      rect(-0.42, -0.46, 0.84, 0.14, GOLD_D, INK, 0.07);
      rect(-0.22, -0.78, 0.44, 0.34, GOLD, INK, 0.07);
      circle(0, -0.61, 0.11, '#fff6c0');
      poly([[-0.3, -0.78], [0.3, -0.78], [0, -1.0]], GOLD_D, INK, 0.07);
      line(-0.34, -0.62, -0.85, -0.78, '#ffe9a6', 0.1);
      line(-0.34, -0.56, -0.85, -0.46, 'rgba(255,233,166,0.85)', 0.08);
      line(0.34, -0.62, 0.85, -0.78, '#ffe9a6', 0.1);
      line(0.34, -0.56, 0.85, -0.46, 'rgba(255,233,166,0.85)', 0.08);
      break;
    }
    case 'library': {
      // Великая библиотека: раскрытая книга с закладкой
      ctx.beginPath(); ctx.moveTo(0, -0.22); ctx.quadraticCurveTo(-0.45, -0.54, -0.94, -0.34);
      ctx.lineTo(-0.94, 0.48); ctx.quadraticCurveTo(-0.45, 0.3, 0, 0.64); ctx.closePath();
      ctx.fillStyle = IVORY; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 0.08; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -0.22); ctx.quadraticCurveTo(0.45, -0.54, 0.94, -0.34);
      ctx.lineTo(0.94, 0.48); ctx.quadraticCurveTo(0.45, 0.3, 0, 0.64); ctx.closePath();
      ctx.fillStyle = IVORY; ctx.fill(); ctx.stroke();
      line(0, -0.22, 0, 0.64, GOLD_D, 0.1);
      for (let i = 0; i < 3; i++) {
        const y = -0.12 + i * 0.2;
        line(-0.78, y, -0.2, y + 0.09, '#5aa7b5', 0.07);
        line(0.2, y + 0.09, 0.78, y, '#5aa7b5', 0.07);
      }
      rect(0.28, -0.46, 0.13, 0.44, ROSE, INK, 0.06);
      break;
    }
    case 'great_temple':
    case 'temple': {
      // Великий храм: фронтон, колонны, ступени
      rect(-0.95, 0.64, 1.9, 0.2, GOLD_D, INK, 0.07);
      rect(-0.82, 0.48, 1.64, 0.16, GOLD, INK, 0.06);
      for (const x of [-0.63, -0.27, 0.09, 0.45]) rect(x, -0.06, 0.18, 0.54, IVORY, INK, 0.06);
      rect(-0.84, -0.22, 1.68, 0.16, GOLD, INK, 0.07);
      poly([[-0.94, -0.22], [0.94, -0.22], [0, -0.86]], GOLD, INK, 0.08);
      poly([[-0.56, -0.29], [0.56, -0.29], [0, -0.68]], TEAL, null);
      break;
    }
    case 'colossus': {
      // Колосс: статуя с факелом
      rect(-0.5, 0.86, 1.0, 0.08, GOLD_D, null);
      rect(-0.24, 0.22, 0.2, 0.66, BRONZE, INK, 0.07);
      rect(0.04, 0.22, 0.2, 0.66, BRONZE, INK, 0.07);
      poly([[-0.34, -0.34], [0.34, -0.34], [0.27, 0.26], [-0.27, 0.26]], BRONZE, INK, 0.07);
      rect(-0.48, -0.32, 0.15, 0.52, BRONZE, INK, 0.07);
      rect(0.32, -0.84, 0.15, 0.54, BRONZE, INK, 0.07);
      circle(0.395, -0.9, 0.13, '#fff0a8', GOLD_D, 0.06);
      circle(0, -0.55, 0.2, IVORY, INK, 0.07);
      poly([[-0.22, -0.64], [0, -0.84], [0.22, -0.64], [0.16, -0.6], [0, -0.72], [-0.16, -0.6]], GOLD, null);
      break;
    }
    case 'gardens': {
      // Висячие сады: ярусные террасы с арками и зеленью
      rect(-0.9, 0.32, 1.8, 0.56, '#e8c98a', INK, 0.07);
      for (const x of [-0.69, -0.13, 0.43]) {
        ctx.beginPath(); ctx.moveTo(x, 0.88); ctx.lineTo(x, 0.56); ctx.arc(x + 0.13, 0.56, 0.13, Math.PI, 0); ctx.lineTo(x + 0.26, 0.88); ctx.closePath();
        ctx.fillStyle = INK; ctx.fill();
      }
      rect(-0.72, -0.14, 1.44, 0.48, '#e3bf7f', INK, 0.07);
      for (const x of [-0.42, 0.16]) {
        ctx.beginPath(); ctx.moveTo(x, 0.34); ctx.lineTo(x, 0.08); ctx.arc(x + 0.13, 0.08, 0.13, Math.PI, 0); ctx.lineTo(x + 0.26, 0.34); ctx.closePath();
        ctx.fillStyle = INK; ctx.fill();
      }
      rect(-0.5, -0.58, 1.0, 0.46, '#dbae6c', INK, 0.07);
      ctx.beginPath(); ctx.moveTo(-0.13, -0.12); ctx.lineTo(-0.13, -0.35); ctx.arc(0, -0.35, 0.13, Math.PI, 0); ctx.lineTo(0.13, -0.12); ctx.closePath();
      ctx.fillStyle = INK; ctx.fill();
      for (const [x, y, r] of [[-0.82, 0.3, 0.12], [-0.5, 0.28, 0.13], [-0.16, 0.3, 0.12], [0.2, 0.29, 0.13], [0.55, 0.28, 0.12], [0.84, 0.3, 0.11],
        [-0.66, -0.16, 0.11], [-0.34, -0.15, 0.12], [0.05, -0.16, 0.11], [0.4, -0.15, 0.12], [0.68, -0.16, 0.1],
        [-0.42, -0.6, 0.11], [-0.12, -0.62, 0.12], [0.2, -0.6, 0.11], [0.46, -0.6, 0.1], [0, -0.74, 0.16]]) {
        circle(x, y, r, r > 0.14 ? LEAF : LEAF_D);
      }
      line(-0.7, 0.32, -0.7, 0.5, LEAF_D, 0.06);
      line(0.36, 0.32, 0.36, 0.48, LEAF_D, 0.06);
      break;
    }
    case 'palace':
    default: {
      // Дворец: купол, башенки, арки
      rect(-0.95, -0.12, 0.32, 0.98, '#e8c98a', INK, 0.07);
      rect(0.63, -0.12, 0.32, 0.98, '#e8c98a', INK, 0.07);
      poly([[-1.0, -0.12], [-0.58, -0.12], [-0.79, -0.64]], GOLD_D, INK, 0.07);
      poly([[0.58, -0.12], [1.0, -0.12], [0.79, -0.64]], GOLD_D, INK, 0.07);
      rect(-0.85, 0.18, 1.7, 0.68, IVORY, INK, 0.07);
      for (const x of [-0.63, 0.14]) {
        ctx.beginPath(); ctx.moveTo(x, 0.86); ctx.lineTo(x, 0.56); ctx.arc(x + 0.13, 0.56, 0.13, Math.PI, 0); ctx.lineTo(x + 0.26, 0.86); ctx.closePath();
        ctx.fillStyle = INK; ctx.fill();
      }
      ctx.beginPath(); ctx.moveTo(-0.15, 0.86); ctx.lineTo(-0.15, 0.6); ctx.arc(0, 0.6, 0.15, Math.PI, 0); ctx.lineTo(0.15, 0.86); ctx.closePath();
      ctx.fillStyle = INK; ctx.fill();
      ctx.beginPath(); ctx.moveTo(-0.44, 0.18);
      ctx.bezierCurveTo(-0.52, -0.34, -0.2, -0.5, 0, -0.82);
      ctx.bezierCurveTo(0.2, -0.5, 0.52, -0.34, 0.44, 0.18);
      ctx.closePath(); ctx.fillStyle = GOLD; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 0.07; ctx.stroke();
      line(0, -0.78, 0, 0.16, 'rgba(18,48,58,0.45)', 0.06);
      line(0, -0.82, 0, -0.96, GOLD_D, 0.08);
      circle(0, -0.97, 0.07, '#fff0a8');
      break;
    }
  }
  ctx.restore();
  ctx.restore();
}

// ================================================================ CanvasRenderer
export class CanvasRenderer {
  constructor(canvas, world, settings = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.world = world;
    this.settings = settings || world.settings;
    this.viewW = 1;
    this.viewH = 1;
    this.dpr = 1;
    this.mode = 'political';
    this.cam = { x: world.width / 2, y: world.height / 2, zoom: 1 };
    this.minZoom = 0.3;
    this.maxZoom = 48;
    // Ограничение DPR и адаптивное качество (включено для всех устройств; mobile.js может уточнить dprCap)
    this.dprCap = 2;
    this.adaptiveDpr = true;
    this._perfPrev = 0;
    this._perfAcc = 0;
    this._perfFrames = 0;
    this._lowDetail = false;       // постоянное упрощение кадра на медленных (софтверных) устройствах
    // Интерактивный («облегчённый») кадр: пока идёт жест/штрих, рисуем без тени, сглаживания high и векторных берегов.
    this._fastDeadline = 0;
    this._wasFast = false;
    this._bgGrad = null;
    this._terrPending = false;     // территория крупной нации ещё не пересобрана после штриха
    this._baseToken = 0;
    this._baseTimer = 0;
    this._basePending = null;
    this._baseStage = null;
    this._lblVal = null; this._lblSeen = null; this._lblQueue = null;
    // Отступы, которые занимает HUD (fitMap и перелёты камеры не прячут карту под панели)
    this.fitMargin = { top: 104, bottom: 40, x: 20 };
    this.pointer = { sx: 0, sy: 0, wx: 0, wy: 0, inside: false };
    this.brush = { r: 0, visible: false, color: '#ffffff' };
    this.ghost = null; // { type:'fort'|'marker'|'brush', wx, wy, radius }
    this.hoverNationId = null;
    this._hoverFortId = null;
    this._hoverMarkerId = null;
    this._hoverWonderId = null;   // ключ чуда под курсором (задача 17)
    this._wonderList = [];        // [{ key, kind:'wonder'|'capital', x, y, name, art, ... }]
    this._wonderTip = null;       // компактная карточка чуда: { key, title, owner, desc, until }
    this._wonderSize = 26;        // экранный размер маркера чуда в CSS-px (обновляется при отрисовке)
    this._dirty = true;
    this._raf = null;
    this._lastFrame = 0;
    this._fpsLimit = 60;
    // флаги отложенных пересчётов
    this._terrDirty = true;
    this._bordersDirty = true;
    this._labelsDirty = true;
    this._labelDebounce = false;
    this._labelTimer = 0;
    this._borderTimer = 0;
    this._camAnim = null;
    this._labels = [];
    this.labelsEnabled = true; // показывать подписи (Name Overlay решает окончательно)
    this._exporting = false;   // идёт рендер листа PNG (п. 83): без курсоров, выделения и зон-калек
    this._exportLabels = null; // в экспорте: показывать ли подписи (по opts.labels)
    this._terrVersion = 0;     // счётчик пересборок территорий (ключ кэша мини-карты, п. 81)
    this._miniCanvas = null; this._miniKey = ''; this._miniRect = null;
    this._modeFade = null;     // кроссфейд смены режима (п. 85)
    // Стиль карты (п. 75) и оверлеи-кальки (п. 82)
    this._style = 'atlas';
    this._styleBiomeCache = new Map();
    this._oceanCss = 'rgb(30,62,104)';
    this._landBaseCss = 'rgb(148,178,106)';
    this.overlays = { biomes: false, spices: false, trade: false, wonders: false, disease: false };
    this.overlayData = { spices: null, trade: null, wonders: null, disease: null };
    this._biomePath = null; this._biomePathKey = ''; this._biomeLabels = [];
    this._overlayCanvas = null; this._overlayKey = '';
    // Анимации событий (п. 78) и камера-режиссёр (п. 89)
    this._fx = [];
    this.directorEnabled = false;
    this._director = null;
    // Кисти-перья (п. 79) и картографическая штриховка (п. 77)
    this._brush = 'pen';
    this._grainPatterns = {};
    this._hatch = null; this._hatchBiomes = null; this._hatchKey = '';
    this._buildStatic();
    this._recomputeBorders();
    this.resize();
    this._recomputeLabels();
  }

  setWorld(world, settings = null) {
    this.world = world;
    if (settings) this.settings = settings;
    this._buildStatic();
    this._terrDirty = true;
    this._bordersDirty = true;
    this._labelsDirty = true;
    this._labelDebounce = false;
    this.hoverNationId = null;
    this._hoverFortId = null;
    this._hoverMarkerId = null;
    this._hoverWonderId = null;
    this._wonderTip = null;
    this.ghost = null;
    this._recommend = null;
    this.fitMap();
    this._recomputeBorders();
    this._recomputeLabels();
    this.requestRender();
  }

  setSettings(settings) {
    this.settings = settings;
    this.requestRender();
  }

  setMode(mode) {
    if (this.mode === mode) return;
    // Плавный переход режима карты (п. 85): снимок текущего кадра плавно растворяется поверх нового.
    this._startModeFade();
    this.mode = mode;
    this._terrDirty = true;
    this._labelsDirty = true;
    this._labelDebounce = false;
    this._recomputeLabels();
    this.requestRender();
  }

  // Плавный переход режима карты (п. 85): снимок текущего кадра растворяется поверх нового за ~240 мс.
  // Уважает prefers-reduced-motion (тогда переключение мгновенное).
  _startModeFade(duration = 240) {
    if (this._exporting || typeof document === 'undefined' || !this.canvas) return;
    if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (this._modeFade && this._modeFade.snap && this._modeFade.snap.width === this.canvas.width && this._modeFade.snap.height === this.canvas.height) {
      // повторное переключение во время перехода: начинаем растворять уже почти растворённый снимок («продолжаем с того же места»)
      // — простая замена снимка на текущий канвас не нужна: оставляем старый, но с текущей альфой.
      const f = this._modeFade;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const e = clamp((now - f.t0) / f.dur, 0, 1);
      f.fromAlpha = (1 - e) * f.fromAlpha;
      f.t0 = now;
      f.dur = duration * 0.8;
      this.requestRender();
      return;
    }
    if (!this.canvas.width || !this.canvas.height) return;
    try {
      const snap = document.createElement('canvas');
      snap.width = this.canvas.width; snap.height = this.canvas.height;
      snap.getContext('2d').drawImage(this.canvas, 0, 0);
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this._modeFade = { snap, t0: now, dur: duration, fromAlpha: 1 };
    } catch { this._modeFade = null; }
  }

  // Отметка «идёт интерактивный жест/штрих»: облегчённый кадр действует ~140 мс после последнего вызова,
  // затем следующий кадр рисуется в полном качестве.
  touchInteractive(ms = 140) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this._fastDeadline = Math.max(this._fastDeadline, now + ms);
  }
  isInteractive() {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return now < this._fastDeadline;
  }

  // ============================================================ стили карты (п. 75)
  // Ключ настройки: settings.video.mapStyle (если задан), иначе this._style. См. MAP_STYLES.
  _styleOf() {
    const st = this.settings;
    const s = st && st.video && st.video.mapStyle;
    if (s && MAP_STYLE_IDS.has(s)) return s;
    return MAP_STYLE_IDS.has(this._style) ? this._style : 'atlas';
  }

  // Палитра стиля: ocean/land + функция biome(b) → [r,g,b] (без учёта outdoor-карты рельефа).
  _stylePaint(style) {
    const bc = (b) => (BIOME_COLORS[b] ? BIOME_COLORS[b].slice() : [148, 178, 106]);
    const SEPIA = [222, 198, 150], PAPER = [234, 226, 206], NIGHT_SEA = [12, 26, 48], NIGHT_LAND = [30, 44, 62];
    const paint = { ocean: [30, 62, 104], land: [148, 178, 106], biome: null, sepia: false, ink: null };
    if (style === 'parchment') {
      paint.ocean = [168, 146, 106];
      paint.land = [214, 192, 150];
      paint.biome = (b) => {
        const c = bc(b);
        const m = mixRgb(c, SEPIA, 0.55);
        return saturateRgb(m, 0.55).map((v) => 255 - (255 - v) * 0.86);
      };
      paint.sepia = true;
      paint.ink = { fill: '#3a2a16', stroke: 'rgba(250, 240, 214, 0.86)' };
    } else if (style === 'night') {
      paint.ocean = [11, 24, 46];
      paint.land = NIGHT_LAND;
      paint.biome = (b) => {
        const c = bc(b);
        return mixRgb(c, NIGHT_SEA, 0.60).map((v) => v * 0.82);
      };
      paint.ink = { fill: '#eaf1ff', stroke: 'rgba(4, 8, 20, 0.9)' };
    } else if (style === 'political') {
      paint.ocean = [158, 202, 232];
      paint.land = [232, 236, 216];
      paint.biome = (b) => saturateRgb(bc(b), 1.45).map((v) => v * 0.5 + 128);
      paint.ink = { fill: '#ffffff', stroke: 'rgba(10, 14, 28, 0.86)' };
    } else if (style === 'engraving') {
      paint.ocean = [228, 222, 204];
      paint.land = PAPER;
      paint.biome = (b) => {
        const c = bc(b);
        const l = lumOf(c);
        const v = 196 + (l - 138) * 0.42;
        return [v, v * 0.985, v * 0.952];
      };
      paint.ink = { fill: '#15130f', stroke: 'rgba(252, 250, 242, 0.9)' };
    } else {
      // atlas — текущий светлый вид
      paint.biome = (b) => bc(b);
    }
    return paint;
  }

  // Смена стиля карты. Пересобирает подложку, палитру владений и подписи.
  setStyle(id) {
    if (!MAP_STYLE_IDS.has(id)) return false;
    if (this.settings && this.settings.video) this.settings.video.mapStyle = id;
    if (this._styleOf() === id && this._style === id) { this.requestRender(); return true; }
    this._style = id;
    this._styleBiomeCache.clear();
    this._baseCanvas = null;
    this._buildStatic();
    this._fillCache.clear();
    this._fillPaths = new Map(); this._borderPaths = new Map();
    this._terrDirty = true; this._bordersDirty = true; this._labelsDirty = true;
    this._labelDebounce = false;
    this._overlayCanvas = null; this._overlayKey = '';
    this._depthCanvas = null;
    this._recomputeLabels();
    this.requestRender();
    return true;
  }

  // Оверлеи-кальки (п. 82): включить/выключить слой; opts — данные слоя (spices/trade/wonders/disease).
  setOverlay(id, on, data = undefined) {
    if (!OVERLAY_IDS.has(id)) return false;
    this.overlays[id] = !!on;
    if (data !== undefined) { this.overlayData[id] = data; this._overlayKey = ''; }
    // «Политическая» тема при включённых кальках поверх политики всё равно рисует владения — ок.
    this.requestRender();
    return true;
  }

  setOverlays(map = {}) {
    for (const [id, on] of Object.entries(map)) this.setOverlay(id, on);
    return { ...this.overlays };
  }
  // Подсветка рекомендуемой области для новой нации (задачи 10–11):
  // rec = null | { cells: Uint32Array|number[], regionId?, color? }. Клетки — индексы gy*gridW+gx.
  setRecommend(rec) {
    if (!rec || !rec.cells || !rec.cells.length) {
      if (this._recommend) { this._recommend = null; this.requestRender(); }
      return false;
    }
    const n = (this.world?.gridW | 0) * (this.world?.gridH | 0);
    const cells = rec.cells instanceof Uint32Array ? rec.cells : Uint32Array.from(rec.cells);
    const inSet = new Uint8Array(n);
    for (let k = 0; k < cells.length; k++) { const i = cells[k]; if (i >= 0 && i < n) inSet[i] = 1; }
    this._recommend = { cells, inSet, regionId: rec.regionId || '', color: rec.color || null, _built: null };
    this.requestRender();
    return true;
  }
  // Отрисовка подсветки в мировых координатах (вызывается из render() после оверлеев).
  _drawRecommend(ctx, zoom) {
    const rec = this._recommend, w = this.world;
    if (!rec || !w || !rec.cells.length) return;
    const gw = w.gridW | 0, gh = w.gridH | 0, cw = w.cellW, ch = w.cellH;
    if (!(gw > 0 && gh > 0)) return;
    if (!rec._built || rec._built.gw !== gw || rec._built.gh !== gh) {
      const set = rec.inSet;
      const fill = new Path2D();
      const edge = new Path2D();
      const cells = rec.cells;
      // заливка: горизонтальные пробеги клеток в каждой строке (одна фигура на пробег)
      const rows = new Map();
      for (let k = 0; k < cells.length; k++) {
        const i = cells[k];
        const gy = (i / gw) | 0, gx = i - gy * gw;
        let arr = rows.get(gy);
        if (!arr) { arr = []; rows.set(gy, arr); }
        arr.push(gx);
      }
      for (const [gy, xs] of rows) {
        xs.sort((a, b) => a - b);
        let s = xs[0], p = xs[0];
        const flush = () => { fill.rect(s * cw, gy * ch, (p - s + 1) * cw, ch); };
        for (let j = 1; j < xs.length; j++) {
          if (xs[j] === p + 1) { p = xs[j]; continue; }
          flush(); s = p = xs[j];
        }
        flush();
      }
      // контур: только рёбра, выходящие за пределы множества
      const eps = 0.02;
      for (let k = 0; k < cells.length; k++) {
        const i = cells[k];
        const gy = (i / gw) | 0, gx = i - gy * gw;
        const x = gx * cw, y = gy * ch, x2 = x + cw, y2 = y + ch;
        if (gy === 0 || !set[i - gw]) { edge.moveTo(x, y - eps); edge.lineTo(x2, y - eps); }
        if (gy === gh - 1 || !set[i + gw]) { edge.moveTo(x, y2 + eps); edge.lineTo(x2, y2 + eps); }
        if (gx === 0 || !set[i - 1]) { edge.moveTo(x - eps, y); edge.lineTo(x - eps, y2); }
        if (gx === gw - 1 || !set[i + 1]) { edge.moveTo(x2 + eps, y); edge.lineTo(x2 + eps, y2); }
      }
      rec._built = { gw, gh, cw, ch, fill, edge };
    }
    const b = rec._built;
    if (b.cw !== cw || b.ch !== ch) return;
    ctx.save();
    ctx.globalAlpha = 0.26;
    ctx.fillStyle = rec.color || '#ffd166';
    ctx.fill(b.fill);
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = rec.color || '#ffe2a0';
    ctx.lineWidth = Math.max(1.2, 1.8 / Math.max(0.2, zoom || 1));
    ctx.lineJoin = 'round';
    ctx.stroke(b.edge);
    ctx.restore();
  }

  // ============================================================ Кисти-перья (п. 79)
  // Ключ настройки: settings.video.brushTool (если задан), иначе this._brush. См. MAP_BRUSHES.
  _brushOf() {
    const st = this.settings;
    const b = st && st.video && st.video.brushTool;
    if (b && BRUSH_IDS.has(b)) return b;
    return BRUSH_IDS.has(this._brush) ? this._brush : 'pen';
  }

  // Смена кисти. Пересчитывает палитру заливок и сбрасывает кэш путей (цвета с иной прозрачностью).
  setBrush(id) {
    if (!BRUSH_IDS.has(id)) return false;
    if (this.settings && this.settings.video) this.settings.video.brushTool = id;
    this._brush = id;
    this._fillCache.clear();
    this._terrDirty = true;
    this.requestRender();
    return true;
  }

  // Текстуры для «Угля» (зерно) и «Штампа» (отпечатки): маленькие бесшовные канвасы-паттерны.
  // Рисуются один раз на контекст; масштабируются в экранных пикселях (см. pattern.setTransform).
  _getBrushPatterns(ctx) {
    const key = ctx && ctx.canvas ? (ctx.canvas.width + 'x' + ctx.canvas.height) : '';
    if (this._grainPatterns.key === key && this._grainPatterns.grain) return this._grainPatterns;
    try {
      const mk = () => { const c = document.createElement('canvas'); c.width = 32; c.height = 32; return c; };
      const g = mk(), gc = g.getContext('2d');
      // зерно угля: тёмные и светлые крупинки
      for (let i = 0; i < 90; i++) {
        const x = hash2(i, 1) * 32, y = hash2(i, 2) * 32, r = 0.5 + hash2(i, 3) * 1.1;
        const dark = hash2(i, 4) < 0.72;
        gc.fillStyle = dark ? `rgba(12, 10, 8, ${0.18 + hash2(i, 5) * 0.3})` : `rgba(255, 250, 235, ${0.12 + hash2(i, 5) * 0.22})`;
        gc.beginPath(); gc.arc(x, y, r, 0, Math.PI * 2); gc.fill();
      }
      const s = mk(), sc = s.getContext('2d');
      // штамп: короткие штрихи-отпечатки и точки, сгруппированные в «ряды»
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 4; col++) {
          const h = hash2(col + 11, row + 7);
          if (h < 0.28) continue;
          const x = col * 8 + 1 + hash2(col, row + 3) * 3, y = row * 8 + 2 + hash2(row, col + 5) * 4;
          sc.strokeStyle = `rgba(16, 14, 12, ${0.28 + h * 0.3})`;
          sc.lineWidth = 1.1 + h * 0.9;
          sc.lineCap = 'round';
          sc.beginPath();
          sc.moveTo(x, y);
          sc.lineTo(x + 2.2 + hash2(col + 2, row) * 2.5, y + (hash2(col, row + 9) - 0.5) * 1.8);
          sc.stroke();
          if (h > 0.7) { sc.fillStyle = 'rgba(16, 14, 12, 0.3)'; sc.beginPath(); sc.arc(x + 3.2, y + 2.6, 0.8, 0, Math.PI * 2); sc.fill(); }
        }
      }
      const grain = ctx.createPattern(g, 'repeat');
      const stamp = ctx.createPattern(s, 'repeat');
      this._grainPatterns = { key, grain, stamp, g, s };
    } catch { this._grainPatterns = { key, grain: null, stamp: null }; }
    return this._grainPatterns;
  }

  // Видимая область мира при текущей камере (для ограничения штриховки/текстур).
  _visibleWorldRect() {
    const vw = this.viewW || (this.canvas && this.canvas.clientWidth) || 1200;
    const vh = this.viewH || (this.canvas && this.canvas.clientHeight) || 800;
    const z = this.cam.zoom || 1;
    return { x: this.cam.x - vw / (2 * z), y: this.cam.y - vh / (2 * z), w: vw / z, h: vh / z };
  }

  // ============================================================ Картографическая штриховка (п. 77)
  // В стилях «Атлас»/«Гравюра» на крупном зуме: горы — пиками, леса/тайга/джунгли — деревьями,
  // пустыни — дюнами и точками, саванна/тундра — пучками травы. Полностью отключается настройкой
  // settings.video.mapHatching === false. Пути процедурные, в мировых координатах, кэшируются.
  _hatchEnabled() {
    const st = this.settings;
    return !(st && st.video && (st.video.mapHatching === false || st.video.hatching === false));
  }

  _buildHatchPaths() {
    const w = this.world;
    const gw = w.gridW, gh = w.gridH, cw = w.cellW, ch = w.cellH, biomes = w.biomes;
    const paths = { mountains: new Path2D(), crowns: new Path2D(), trunks: new Path2D(), firs: new Path2D(), dunes: new Path2D(), dots: new Path2D(), tufts: new Path2D() };
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const b = biomes[gy * gw + gx];
        if (!b || b === 5) continue;
        const h1 = hash2(gx, gy), h2 = hash2(gx + 17, gy + 31), h3 = hash2(gx + 53, gy + 71);
        if (b === 4) {
          // горы: пик «∧» + штриховка правого склона
          if (h1 > 0.82) continue;
          const cx = (gx + 0.5 + (h2 - 0.5) * 0.3) * cw, cy = (gy + 0.5 + (h3 - 0.5) * 0.25) * ch;
          const s = Math.min(cw, ch) * (0.42 + h2 * 0.16);
          paths.mountains.moveTo(cx - s, cy + s * 0.55);
          paths.mountains.lineTo(cx + (h3 - 0.5) * s * 0.3, cy - s * 0.8);
          paths.mountains.lineTo(cx + s, cy + s * 0.55);
          paths.mountains.moveTo(cx + s * 0.12, cy - s * 0.25);
          paths.mountains.lineTo(cx + s * 0.52, cy + s * 0.3);
          paths.mountains.moveTo(cx + s * 0.02, cy + s * 0.12);
          paths.mountains.lineTo(cx + s * 0.3, cy + s * 0.46);
        } else if (b === 2 || b === 6) {
          // леса и джунгли: округлая крона + ствол; в джунглях — гуще и крупнее
          const jungle = b === 6;
          if (h1 > (jungle ? 0.78 : 0.62)) continue;
          const cx = (gx + 0.5 + (h2 - 0.5) * 0.6) * cw, cy = (gy + 0.42 + (h3 - 0.5) * 0.4) * ch;
          const r = Math.min(cw, ch) * (jungle ? 0.3 : 0.25) * (0.8 + h2 * 0.4);
          paths.crowns.moveTo(cx + r, cy);
          paths.crowns.arc(cx, cy, r, 0, Math.PI * 2);
          paths.crowns.moveTo(cx + r * 0.02, cy);
          paths.crowns.lineTo(cx - r, cy);
          paths.trunks.moveTo(cx, cy + r * 0.8);
          paths.trunks.lineTo(cx, cy + r * 1.75);
        } else if (b === 8) {
          // тайга: ёлочки «▲» с коротким стволом
          if (h1 > 0.7) continue;
          const cx = (gx + 0.5 + (h2 - 0.5) * 0.5) * cw, cy = (gy + 0.48 + (h3 - 0.5) * 0.35) * ch;
          const s = Math.min(cw, ch) * (0.24 + h2 * 0.1);
          paths.firs.moveTo(cx - s, cy + s * 0.3);
          paths.firs.lineTo(cx, cy - s * 1.2);
          paths.firs.lineTo(cx + s, cy + s * 0.3);
          paths.firs.moveTo(cx - s * 0.72, cy + s * 0.1);
          paths.firs.lineTo(cx, cy - s * 0.65);
          paths.firs.lineTo(cx + s * 0.72, cy + s * 0.1);
          paths.trunks.moveTo(cx, cy + s * 0.35);
          paths.trunks.lineTo(cx, cy + s * 0.95);
        } else if (b === 3) {
          // пустыня: дюны-дуги и редкие точки
          if (h1 > 0.5) {
            const cx = (gx + 0.5 + (h2 - 0.5) * 0.4) * cw, cy = (gy + 0.55 + (h3 - 0.5) * 0.3) * ch;
            const s = Math.min(cw, ch) * (0.34 + h2 * 0.14);
            paths.dunes.moveTo(cx - s, cy);
            paths.dunes.quadraticCurveTo(cx, cy - s * 0.85, cx + s, cy);
          } else {
            const cx = (gx + 0.2 + h2 * 0.6) * cw, cy = (gy + 0.2 + h3 * 0.6) * ch;
            const r = Math.min(cw, ch) * 0.07;
            paths.dots.moveTo(cx + r, cy);
            paths.dots.arc(cx, cy, r, 0, Math.PI * 2);
            paths.dots.moveTo(cx + r * 1.6, cy + ch * 0.25);
            paths.dots.arc(cx + r * 1.6, cy + ch * 0.25, r * 0.8, 0, Math.PI * 2);
          }
        } else if (b === 7 || b === 5) {
          // саванна/тундра: пучки травы «∨»
          if (h1 > 0.34) continue;
          const cx = (gx + 0.5 + (h2 - 0.5) * 0.6) * cw, cy = (gy + 0.5 + (h3 - 0.5) * 0.6) * ch;
          const s = Math.min(cw, ch) * 0.2;
          paths.tufts.moveTo(cx - s, cy - s * 0.6); paths.tufts.lineTo(cx, cy);
          paths.tufts.lineTo(cx + s, cy - s * 0.7);
          paths.tufts.moveTo(cx - s * 0.35, cy - s * 0.95); paths.tufts.lineTo(cx - s * 0.1, cy);
        }
      }
    }
    this._hatch = paths;
    this._hatchBiomes = biomes;
    this._hatchKey = `${w.mapId || ''}|${gw}x${gh}|${cw.toFixed(2)}x${ch.toFixed(2)}`;
  }

  _drawHatching(ctx, zoom, style, vw, vh) {
    const w = this.world;
    if (!w || !w.biomes) return;
    const gw = w.gridW, gh = w.gridH;
    if (this._hatchBiomes !== w.biomes || !this._hatch || this._hatchKey !== `${w.mapId || ''}|${gw}x${gh}|${w.cellW.toFixed(2)}x${w.cellH.toFixed(2)}`) {
      this._buildHatchPaths();
    }
    // Символ имеет смысл, когда клетка на экране уже различима (иначе выходит «шум»).
    const cellScreen = Math.min(w.cellW, w.cellH) * zoom;
    if (cellScreen < 2.4) return;
    // Видимая часть мира (с запасом в 2 клетки).
    const pad = 2;
    const x0 = Math.max(0, Math.floor((this.cam.x - vw / (2 * zoom)) / w.cellW) - pad);
    const x1 = Math.min(gw - 1, Math.ceil((this.cam.x + vw / (2 * zoom)) / w.cellW) + pad);
    const y0 = Math.max(0, Math.floor((this.cam.y - vh / (2 * zoom)) / w.cellH) - pad);
    const y1 = Math.min(gh - 1, Math.ceil((this.cam.y + vh / (2 * zoom)) / w.cellH) + pad);
    if (x1 < x0 || y1 < y0) return;
    const wx = x0 * w.cellW, wy = y0 * w.cellH, ww = (x1 - x0 + 1) * w.cellW, wh = (y1 - y0 + 1) * w.cellH;
    const engraving = style === 'engraving';
    ctx.save();
    // ограничиваем рисование видимым прямоугольником (Path2D общий на всю карту)
    ctx.beginPath(); ctx.rect(wx, wy, ww, wh); ctx.clip();
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const h = this._hatch;
    const ink = engraving ? [42, 38, 32] : [60, 50, 34];
    const inkCss = (rgb, a) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`;
    const lw = 1.05 / zoom;
    // горы — пиками (чуть толще)
    if (cellScreen >= 3.4) {
      ctx.strokeStyle = inkCss(ink, engraving ? 0.62 : 0.5);
      ctx.lineWidth = lw * 1.15;
      ctx.stroke(h.mountains);
    }
    // леса — кронами и стволами
    if (cellScreen >= 2.8) {
      if (!engraving) {
        ctx.fillStyle = 'rgba(52, 96, 48, 0.16)';
        ctx.fill(h.crowns);
      }
      ctx.strokeStyle = engraving ? inkCss(ink, 0.56) : 'rgba(34, 78, 40, 0.6)';
      ctx.lineWidth = lw;
      ctx.stroke(h.crowns);
      ctx.strokeStyle = engraving ? inkCss(ink, 0.5) : 'rgba(72, 52, 32, 0.6)';
      ctx.stroke(h.trunks);
      ctx.strokeStyle = engraving ? inkCss(ink, 0.56) : 'rgba(28, 70, 44, 0.62)';
      ctx.stroke(h.firs);
    }
    // пустыня — дюнами и точками
    ctx.strokeStyle = engraving ? inkCss(ink, 0.42) : 'rgba(150, 112, 56, 0.52)';
    ctx.lineWidth = lw;
    ctx.stroke(h.dunes);
    if (cellScreen >= 2.8) {
      ctx.fillStyle = engraving ? inkCss(ink, 0.45) : 'rgba(130, 96, 48, 0.55)';
      ctx.fill(h.dots);
    }
    // травы (саванна/тундра)
    ctx.strokeStyle = engraving ? inkCss(ink, 0.4) : 'rgba(104, 122, 52, 0.5)';
    ctx.lineWidth = lw * 0.9;
    ctx.stroke(h.tufts);
    ctx.restore();
  }

  // ------------------------------------------------------------ build static layers
  _buildStatic() {
    const w = this.world;
    this._bgGrad = null;
    this._terrPending = false;
    this._fastDeadline = 0;
    this._baseToken++;
    this._basePending = null;
    this._baseStage = null;
    this._terrPending = false;
    if (this._baseTimer) { clearTimeout(this._baseTimer); this._baseTimer = 0; }
    const gw = w.gridW, gh = w.gridH, n = gw * gh;
    // 1) Канвас биомов (логическая сетка) — потом растягивается с билинейным сглаживанием.
    //    Вода в этой канве заменяется базовым цветом суши, чтобы у берега не было синего ореола:
    //    океан рисуется отдельной заливкой, а этот слой накладывается только внутри векторного контура суши.
    const style = this._styleOf();
    this._style = style;
    const paint = this._stylePaint(style);
    const LAND_BASE = paint.land;
    const bc = document.createElement('canvas');
    bc.width = gw; bc.height = gh;
    const bg = bc.getContext('2d');
    const img = bg.createImageData(gw, gh);
    const data = img.data;
    const N = gw * gh;
    const R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N);
    const biomeRgb = [];
    for (let b = 0; b <= 8; b++) biomeRgb[b] = paint.biome(b);
    for (let i = 0; i < N; i++) {
      const b = w.biomes[i];
      const base = b && biomeRgb[b] ? biomeRgb[b] : LAND_BASE;
      R[i] = base[0]; G[i] = base[1]; B[i] = base[2];
    }
    // Лёгкое сглаживание цветового поля биомов (2 прохода [1,2,1]/4 по горизонтали и вертикали):
    // убирает «шахматку» из одиночных клеток, превращая её в мягкие переходы (только для отображения).
    const tmp = new Float32Array(N);
    const blurH = (src, dst) => {
      for (let y = 0; y < gh; y++) {
        const row = y * gw;
        for (let x = 0; x < gw; x++) {
          const l = src[row + (x > 0 ? x - 1 : 0)];
          const c = src[row + x];
          const r = src[row + (x < gw - 1 ? x + 1 : gw - 1)];
          dst[row + x] = (l + 2 * c + r) * 0.25;
        }
      }
    };
    const blurV = (src, dst) => {
      for (let y = 0; y < gh; y++) {
        const row = y * gw;
        const up = (y > 0 ? y - 1 : 0) * gw, dn = (y < gh - 1 ? y + 1 : gh - 1) * gw;
        for (let x = 0; x < gw; x++) {
          dst[row + x] = (src[up + x] + 2 * src[row + x] + src[dn + x]) * 0.25;
        }
      }
    };
    for (const ch of [R, G, B]) {
      for (let pass = 0; pass < 2; pass++) { blurH(ch, tmp); blurH(tmp, ch); blurV(ch, tmp); blurV(tmp, ch); }
    }
    for (let i = 0; i < N; i++) {
      const p = i * 4;
      data[p] = R[i]; data[p + 1] = G[i]; data[p + 2] = B[i]; data[p + 3] = 255;
    }
    bg.putImageData(img, 0, 0);
    this._biomeCanvas = bc;
    this._landBaseCss = `rgb(${LAND_BASE.map(Math.round).join(',')})`;
    const ocean = paint.ocean;
    this._oceanCss = `rgb(${ocean.map(Math.round).join(',')})`;
    this._depthCanvas = null; this._depthKey = '';
    this._biomePathKey = ''; this._miniKey = '';

    // 2) Векторные берега из polygons (мировые координаты).
    //    Один и тот же Path2D используется для заливки суши (evenodd: кольца-озёра остаются водой) и для обводки.
    const coast = new Path2D();
    let ringCount = 0;
    for (const poly of (w.polygons || [])) {
      for (const ring of poly) {
        if (!ring || ring.length < 3) continue;
        coast.moveTo(ring[0][0], ring[0][1]);
        for (let k = 1; k < ring.length; k++) coast.lineTo(ring[k][0], ring[k][1]);
        coast.closePath();
        ringCount++;
      }
    }
    this._coastPath = coast;
    this._hasPolygons = ringCount > 0;
    this._baseCanvas = null;
    this._baseDirty = true;
    // Кэш сглаженных векторных заливок территорий: id нации → { count, path }
    this._fillCache = new Map();
    this._fillPaths = new Map();
    this._palette = new Uint8Array(16);

    // 2b) Векторы воды: озёра (заливка evenodd) и реки (полилинии по классам).
    const lakePath = new Path2D();
    let lakeCount = 0;
    for (const poly of (w.lakes || [])) {
      if (!poly) continue;
      for (const ring of poly) {
        if (!ring || ring.length < 6) continue;
        lakePath.moveTo(ring[0], ring[1]);
        for (let k = 2; k + 1 < ring.length; k += 2) lakePath.lineTo(ring[k], ring[k + 1]);
        lakePath.closePath();
        lakeCount++;
      }
    }
    this._lakePath = lakeCount ? lakePath : null;
    const riverPaths = RIVER_CLASSES.map((c) => ({ maxRank: c.maxRank, width: c.width, path: new Path2D(), count: 0 }));
    for (const rv of (w.rivers || [])) {
      const pts = rv && rv.p;
      if (!pts || pts.length < 4) continue;
      const rank = rv.r | 0;
      let cls = riverPaths[riverPaths.length - 1];
      for (const c of riverPaths) { if (rank <= c.maxRank) { cls = c; break; } }
      cls.path.moveTo(pts[0], pts[1]);
      for (let k = 2; k + 1 < pts.length; k += 2) cls.path.lineTo(pts[k], pts[k + 1]);
      cls.count++;
    }
    this._riverPaths = riverPaths.filter((c) => c.count > 0);
    this._riverCount = this._riverPaths.reduce((s, c) => s + c.count, 0);

    // 2c) PNG-подложка рельефа (2× мира). Грузится асинхронно; до загрузки и при ошибке —
    //     fallback на сглаженную сетку биомов (_biomeCanvas).
    this._terrainImg = null;
    this._terrainUrl = null;
    const ter = w.terrain;
    if (ter && ter.src) {
      const url = (w.assetBase || 'maps/processed/') + ter.src;
      this._terrainUrl = url;
      const ready = terrainImage(url, (img) => {
        if (this._terrainUrl !== url) return;
        this._terrainImg = img;
        this._baseDirty = true;
        this.requestRender();
      });
      this._terrainImg = ready;
    }

    // 3) Контур карты (рамка)
    this._labels = [];
  }

  // Статическая подложка карты (океан, векторная суша, сглаженные биомы, тонкий контур берегов)
  // рисуется один раз в offscreen-канвас с запасом по разрешению: кадр стоит один drawImage,
  // а не заливку/клип/обводку 11 тысяч вершин.
  // Отложенная сборка подложки: старт карты не ждёт её синхронно (первый кадр рисуется
  // упрощённым путём — векторный берег + биомы), затем подложка строится в следующем тике и подменяется.
  _scheduleBase() {
    if (this._baseTimer || this._basePending || !this._hasPolygons) return;
    const token = this._baseToken;
    // Шаг 1 — после первого кадра мира; шаг 2 — следующим тиком, чтобы ни один тик не блокировал UI надолго.
    this._baseTimer = setTimeout(() => {
      this._baseTimer = 0;
      if (token !== this._baseToken || !this.world) return;
      this._baseDirty = false;
      if (!this._basePart1()) return;
      this._basePending = { token };
      this._baseTimer = setTimeout(() => {
        this._baseTimer = 0;
        const p = this._basePending; this._basePending = null;
        if (!p || p.token !== this._baseToken || !this.world) return;
        this._buildBaseFinish();
        this.requestRender();
      }, 60);
    }, 60);
  }

  // Шаг 1: океан + суша + биомы (самая тяжёлая часть: clip + drawImage рельефа).
  _basePart1() {
    const w = this.world;
    if (!this._hasPolygons) { this._baseCanvas = null; return false; }
    // Подложка 2× мира: на high-DPI (dpr 2) это ровно 1:1 к пикселям экрана при масштабе 1,
    // а при приближении контур дорисовывается вектором. Раньше при dpr≥2 брали 3× (3000×1500 = 4,5 млн px).
    const scale = 2;
    const zRef = Math.max(0.4, Math.min((this.viewW - 40) / w.width, (this.viewH - 144) / w.height));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w.width * scale));
    cv.height = Math.max(1, Math.round(w.height * scale));
    const b = cv.getContext('2d');
    b.scale(scale, scale);
    // океан с лёгким градиентом глубины
    b.fillStyle = this._oceanCss;
    b.fillRect(0, 0, w.width, w.height);
    const seaGrad = b.createLinearGradient(0, 0, 0, w.height);
    seaGrad.addColorStop(0, 'rgba(8, 38, 46, 0.26)');
    seaGrad.addColorStop(0.5, 'rgba(120, 200, 210, 0.10)');
    seaGrad.addColorStop(1, 'rgba(8, 38, 46, 0.26)');
    b.fillStyle = seaGrad;
    b.fillRect(0, 0, w.width, w.height);
    // суша: базовая заливка по векторным кольцам, затем биомы только внутри контура
    b.fillStyle = this._landBaseCss;
    b.fill(this._coastPath, 'evenodd');
    b.save();
    b.clip(this._coastPath, 'evenodd');
    b.imageSmoothingEnabled = true;
    b.imageSmoothingQuality = 'high';
    const ter = this._terrainImg;
    if (ter && ter.naturalWidth > 0) {
      // без canvas-фильтра blur (на софтверном растре это дорого): мягкость даёт билинейное растяжение 2×
      // Стиль карты (п. 75) тонирует рельефную подложку: сепия/ночь/учебник/гравюра. Если filter не поддержан — рисуется как есть.
      const filt = { parchment: 'sepia(0.9) saturate(0.72) brightness(1.04)', night: 'brightness(0.5) saturate(0.65) hue-rotate(180deg) invert(0.04)', political: 'saturate(1.7) brightness(1.12)', engraving: 'grayscale(1) contrast(1.18) brightness(1.22)', atlas: 'none' }[this._style] || 'none';
      if (filt !== 'none') {
        try {
          b.filter = filt;
          b.drawImage(ter, 0, 0, w.width, w.height);
          b.filter = 'none';
        } catch { b.drawImage(ter, 0, 0, w.width, w.height); }
      } else {
        b.drawImage(ter, 0, 0, w.width, w.height);
      }
    } else {
      b.drawImage(this._biomeCanvas, 0, 0, w.width, w.height);
    }
    this._baseStage = { cv, b, scale, zRef };
    return true;
  }

  // Шаг 2: озёра, реки, контур берегов — и публикация подложки.
  _buildBaseFinish() {
    const st = this._baseStage;
    if (!st) return;
    this._baseStage = null;
    const w = this.world;
    const { cv, b, scale, zRef } = st;
    // озёра — внутри клипа суши (даже если контур озера выходит за берег)
    if (this._lakePath) {
      b.fillStyle = LAKE_CSS;
      b.fill(this._lakePath, 'evenodd');
      b.strokeStyle = 'rgba(10, 52, 62, 0.42)';
      b.lineWidth = 0.7 / zRef;
      b.lineJoin = 'round';
      b.stroke(this._lakePath);
    }
    // реки — поверх биомов/озёр, но под территориями и границами
    if (this._riverPaths.length) {
      b.lineCap = 'round';
      b.lineJoin = 'round';
      b.strokeStyle = RIVER_CSS;
      for (const c of this._riverPaths) {
        b.lineWidth = Math.max(0.35, c.width / zRef);
        b.stroke(c.path);
      }
    }
    b.restore();
    // контур берегов (тёмная линия + светлый блик); ширина подобрана под масштаб просмотра
    b.lineJoin = 'round';
    b.lineCap = 'round';
    b.strokeStyle = 'rgba(8, 40, 48, 0.42)';
    b.lineWidth = 1.25 / zRef;
    b.stroke(this._coastPath);
    b.strokeStyle = 'rgba(236, 246, 255, 0.18)';
    b.lineWidth = 0.6 / zRef;
    b.stroke(this._coastPath);
    this._baseCanvas = cv;
    this._baseScale = scale;
    this._baseZRef = zRef;
    this._miniKey = ''; // подложка обновилась — мини-карта пересоберётся при следующей отрисовке
  }

  // Синхронная сборка (для прямых вызовов вне цикла отрисовки).
  _buildBase() {
    this._baseDirty = false;
    this._basePending = null; this._baseStage = null;
    if (!this._basePart1()) return;
    this._buildBaseFinish();
  }

  _rebuildPalette() {
    const w = this.world;
    const mode = this.mode;
    const style = this._styleOf();
    const need = Math.max(w.nextIds.nation + 2, (this._palette?.length || 0) / 4);
    if (this._palette.length < need * 4) this._palette = new Uint8Array(need * 4 + 16);
    const pal = this._palette;
    pal.fill(0);
    for (const n of Object.values(w.nations)) {
      const base = n.id * 4;
      if (base + 3 >= pal.length) continue;
      let rgb = [150, 150, 150], a = 0;
      if (mode === 'political') {
        rgb = hexToRgb(n.color); a = 228;
      } else if (mode === 'origin') {
        const o = w.origins[n.originId];
        rgb = o ? hexToRgb(o.color) : [140, 146, 160]; a = 226;
      } else if (mode === 'faith') {
        const f = n.faithId ? w.faiths[n.faithId] : null;
        if (f) { rgb = hexToRgb(f.color); a = 228; }
        else { rgb = [126, 134, 152]; a = 172; }
      } else if (mode === 'fort') {
        rgb = [206, 220, 246]; a = 28;
      }
      // Стиль карты (п. 75) тонирует заливки владений, не меняя логику и цвета данных.
      if (mode !== 'fort') {
        if (style === 'political') { rgb = saturateRgb(rgb, 1.35).map((v) => v * 0.5 + 128); a = 236; }
        else if (style === 'parchment') { rgb = saturateRgb(mixRgb(rgb, [210, 180, 128], 0.42), 0.72); a = 196; }
        else if (style === 'night') { rgb = mixRgb(rgb, [16, 28, 52], 0.38); a = 224; }
        else if (style === 'engraving') {
          // гравюра: территории почти прозрачной серой тушью, цвет остаётся за границами (см. render, шаг 4)
          const l = lumOf(rgb);
          rgb = [l, l, l]; a = 46;
        }
      }
      // Кисти-перья (п. 79): акварель — мягче и полупрозрачнее, уголь/штамп — чуть приглушённее,
      // чтобы фактура читалась поверх заливки (цвет данных не меняется).
      if (mode !== 'fort' && style !== 'engraving') {
        const brush = this._brushOf();
        if (brush === 'watercolor') a = Math.round(a * 0.78);
        else if (brush === 'charcoal') a = Math.round(a * 0.9);
        else if (brush === 'stamp') a = Math.round(a * 0.94);
      }
      pal[base] = rgb[0]; pal[base + 1] = rgb[1]; pal[base + 2] = rgb[2]; pal[base + 3] = a;
    }
  }

  // Сглаженная векторная заливка территории одной нации по рёбрам клеток общей сетки:
  // контур идёт по границам клеток (углы сетки), поэтому общий участок границы двух наций
  // строится из одних и тех же рёбер и после Chaikin совпадает точка-в-точку — щелей между
  // заливками соседей нет. Результат — Path2D в мировых координатах (evenodd: дырки/озёра исключаются).
  _buildNationFill(id, list) {
    const w = this.world;
    const gw = w.gridW, gh = w.gridH, cw = w.cellW, ch = w.cellH;
    const owner = w.owner, biomes = w.biomes;
    const vw = gw + 1;
    const ex1 = [], ey1 = [], ex2 = [], ey2 = [];
    const out = new Map(); // ключ угла сетки → исходящее ребро (число) или список рёбер (диагональное касание)
    const addEdge = (x1, y1, x2, y2) => {
      const i = ex1.length;
      ex1.push(x1); ey1.push(y1); ex2.push(x2); ey2.push(y2);
      const k = y1 * vw + x1;
      const cur = out.get(k);
      if (cur === undefined) out.set(k, i);
      else if (typeof cur === 'number') out.set(k, [cur, i]);
      else cur.push(i);
    };
    const mine = (x, y) => {
      if (x < 0 || y < 0 || x >= gw || y >= gh) return false;
      const j = y * gw + x;
      return owner[j] === id && biomes[j] !== 0;
    };
    for (let n = 0; n < list.length; n++) {
      const idx = list[n];
      const gy = (idx / gw) | 0, gx = idx - gy * gw;
      // обход по часовой стрелке (в экранных координатах): внутренность клетки справа
      if (!mine(gx, gy - 1)) addEdge(gx, gy, gx + 1, gy);
      if (!mine(gx, gy + 1)) addEdge(gx + 1, gy + 1, gx, gy + 1);
      if (!mine(gx - 1, gy)) addEdge(gx, gy + 1, gx, gy);
      if (!mine(gx + 1, gy)) addEdge(gx + 1, gy, gx + 1, gy + 1);
    }
    const E = ex1.length;
    const used = new Uint8Array(E);
    const dirOf = (dx, dy) => (dx === 1 ? 0 : dy === 1 ? 1 : dx === -1 ? 2 : 3); // E, S, W, N
    const path = new Path2D();
    for (let s = 0; s < E; s++) {
      if (used[s]) continue;
      used[s] = 1;
      const sx = ex1[s], sy = ey1[s];
      const pts = [[sx, sy]];
      let ax = sx, ay = sy, bx = ex2[s], by = ey2[s];
      for (let guard = 0; guard < 2000000; guard++) {
        if (bx === sx && by === sy) break;
        pts.push([bx, by]);
        const cand = out.get(by * vw + bx);
        if (cand === undefined) break;
        let next = -1;
        if (typeof cand === 'number') {
          if (!used[cand]) next = cand;
        } else {
          // перекрёсток (клетки нации касаются по диагонали): сворачиваем вправо, огибая свою клетку
          const d1 = dirOf(bx - ax, by - ay);
          let best = 9;
          for (let q = 0; q < cand.length; q++) {
            const c = cand[q];
            if (used[c]) continue;
            const d2 = dirOf(ex2[c] - ex1[c], ey2[c] - ey1[c]);
            const turn = (d2 - d1 + 4) & 3; // 0 прямо, 1 направо, 2 назад, 3 налево
            const sc = turn === 1 ? 0 : turn === 0 ? 1 : turn === 3 ? 2 : 3;
            if (sc < best) { best = sc; next = c; }
          }
        }
        if (next < 0) break;
        used[next] = 1;
        ax = ex1[next]; ay = ey1[next]; bx = ex2[next]; by = ey2[next];
      }
      if (pts.length < 3) continue;
      const wp = new Array(pts.length);
      for (let q = 0; q < pts.length; q++) wp[q] = [pts[q][0] * cw, pts[q][1] * ch];
      const sm = chaikinClosed(wp, 2);
      path.moveTo(sm[0][0], sm[0][1]);
      for (let q = 1; q < sm.length; q++) path.lineTo(sm[q][0], sm[q][1]);
      path.closePath();
    }
    return path;
  }

  _rebuildTerritory() {
    const w = this.world;
    const gw = w.gridW, gh = w.gridH, n = gw * gh;
    this._rebuildPalette();
    const pal = this._palette;
    const plen = pal.length;
    const owner = w.owner, biomes = w.biomes;
    // группируем клетки по нациям (только суша: вода владельца не отображает)
    const groups = new Map();
    for (let i = 0; i < n; i++) {
      const o = owner[i];
      if (!o || !biomes[i] || o * 4 + 3 >= plen) continue;
      let g = groups.get(o);
      if (!g) { g = { list: [], hash: 0 }; groups.set(o, g); }
      g.list.push(i);
      g.hash = (Math.imul(g.hash, 31) + i) | 0;
    }
    const cache = this._fillCache;
    const fills = new Map();
    const borders = new Map(); // id → Path2D (границы = те же пути, что и заливки)
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const interactive = now < this._fastDeadline;
    for (const [id, g] of groups) {
      let ent = cache.get(id);
      if (!ent || ent.count !== g.list.length || ent.hash !== g.hash) {
        // Большая нация во время штриха: контур всей империи (тысячи клеток + Chaikin) пересобираем
        // не чаще раза в _PAINT_REBUILD_MS, чтобы рисование не давало фризов; старый контур
        // показывается ещё мгновение, а точный пересчёт выполняется сразу после отпускания кисти.
        const heavy = !!ent && g.list.length > 1200;
        if (heavy && interactive && (now - (ent.builtAt || 0)) < 70) {
          this._terrPending = true;
        } else {
          ent = { count: g.list.length, hash: g.hash, path: this._buildNationFill(id, g.list), builtAt: now };
          cache.set(id, ent);
        }
      }
      const b = id * 4;
      fills.set(id, { path: ent.path, css: `rgba(${pal[b]},${pal[b + 1]},${pal[b + 2]},${(pal[b + 3] / 255).toFixed(3)})` });
      borders.set(id, ent.path);
    }
    // чистим кэш от исчезнувших наций
    for (const id of cache.keys()) if (!groups.has(id)) cache.delete(id);
    this._fillPaths = fills;
    this._borderPaths = borders;
    this._terrDirty = false;
    this._terrVersion = (this._terrVersion || 0) + 1;
  }

  // ------------------------------------------------------------ borders (сглаженные петли заливок)
  // Отдельного пересчёта нет: _borderPaths — это те же Path2D, что и _fillPaths (см. _rebuildTerritory).
  _recomputeBorders() {
    if (this._terrDirty) this._rebuildTerritory();
    if (!this._borderPaths) this._borderPaths = new Map();
    this._bordersDirty = false;
  }


  // ------------------------------------------------------------ labels
  _recomputeLabels() {
    this._labelsDirty = false;
    const w = this.world;
    const mode = this.mode;
    if (mode === 'fort') { this._labels = []; return; }
    const gw = w.gridW, gh = w.gridH, n = gw * gh;
    const owner = w.owner;
    // Буферы переиспользуются между вызовами (раньше каждый пересчёт подписей аллоцировал 3 массива по n).
    if (!this._lblVal || this._lblVal.length !== n) {
      this._lblVal = new Uint16Array(n);
      this._lblSeen = new Int32Array(n);
      this._lblQueue = new Int32Array(n);
    }
    const val = this._lblVal; val.fill(0);
    const meta = new Map();
    let any = false;
    for (let i = 0; i < n; i++) {
      const oid = owner[i];
      if (!oid) continue;
      const nat = w.nations[oid];
      if (!nat) continue;
      let key = 0;
      if (mode === 'political') key = oid;
      else if (mode === 'origin') key = nat.originId || 0;
      else if (mode === 'faith') key = nat.faithId || 0;
      if (!key) continue;
      val[i] = key;
      any = true;
      if (!meta.has(key)) {
        if (mode === 'political') meta.set(key, { name: nat.name, color: nat.color, isTribe: !!nat.isTribe, kind: 'nation' });
        else if (mode === 'origin') { const o = w.origins[key]; meta.set(key, { name: o ? o.name : '—', color: o ? o.color : '#999999', kind: 'origin' }); }
        else if (mode === 'faith') { const f = w.faiths[key]; meta.set(key, { name: f ? f.name : '—', color: f ? f.color : '#999999', kind: 'faith' }); }
      }
    }
    if (!any) { this._labels = []; return; }
    const seen = this._lblSeen; seen.fill(-1);
    const queue = this._lblQueue;
    const best = new Map();
    for (let start = 0; start < n; start++) {
      if (seen[start] !== -1) continue;
      const k = val[start];
      if (!k) { seen[start] = -2; continue; }
      let head = 0, tail = 0;
      queue[tail++] = start; seen[start] = 1;
      let minX = gw, maxX = -1, minY = gh, maxY = -1;
      while (head < tail) {
        const cur = queue[head++];
        const cy = (cur / gw) | 0;
        const cx = cur - cy * gw;
        if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
        if (cx > 0) { const ni = cur - 1; if (seen[ni] === -1 && val[ni] === k) { seen[ni] = 1; queue[tail++] = ni; } }
        if (cx < gw - 1) { const ni = cur + 1; if (seen[ni] === -1 && val[ni] === k) { seen[ni] = 1; queue[tail++] = ni; } }
        if (cy > 0) { const ni = cur - gw; if (seen[ni] === -1 && val[ni] === k) { seen[ni] = 1; queue[tail++] = ni; } }
        if (cy < gh - 1) { const ni = cur + gw; if (seen[ni] === -1 && val[ni] === k) { seen[ni] = 1; queue[tail++] = ni; } }
      }
      const prev = best.get(k);
      if (!prev || tail > prev.count) {
        best.set(k, { count: tail, cells: queue.slice(0, tail), minX, maxX, minY, maxY });
      }
    }
    const minArea = BALANCE.labels.minArea;
    const labels = [];
    const cellSize = (w.cellW + w.cellH) / 2;
    for (const [key, comp] of best) {
      if (comp.count < minArea) continue;
      const info = meta.get(key);
      if (!info) continue;
      const p = polylabelCells(comp.cells, gw, comp.minX, comp.maxX, comp.minY, comp.maxY);
      labels.push({
        key, name: info.name, color: info.color, kind: info.kind, isTribe: !!info.isTribe,
        count: comp.count,
        wx: p.x * w.cellW, wy: p.y * w.cellH,
        radiusWorld: Math.max(cellSize, p.radius * cellSize),
      });
    }
    labels.sort((a, b) => b.count - a.count);
    this._labels = labels;
  }

  // ------------------------------------------------------------ camera
  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.viewW = Math.max(1, Math.round(rect.width || window.innerWidth || 800));
    this.viewH = Math.max(1, Math.round(rect.height || window.innerHeight || 600));
    this.dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    const cw = Math.round(this.viewW * this.dpr);
    const ch = Math.round(this.viewH * this.dpr);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
      this._bgGrad = null; // градиент фона привязан к размерам вьюпорта
    }
    this._clampCamera();
    this.requestRender();
  }

  // Задаёт отступы HUD (в экранных px): сверху, снизу и по бокам.
  setFitMargin(top, bottom, x = 20, right = x) {
    this.fitMargin = { top: Math.max(0, top), bottom: Math.max(0, bottom), x: Math.max(0, x), right: Math.max(0, right) };
  }

  fitMap() {
    this._camAnim = null;
    const w = this.world;
    const marginTop = this.fitMargin.top, marginBottom = this.fitMargin.bottom, marginX = this.fitMargin.x, marginR = this.fitMargin.right ?? marginX;
    const availW = Math.max(120, this.viewW - marginX - marginR);
    const availH = Math.max(120, this.viewH - marginTop - marginBottom);
    const z = Math.min(availW / w.width, availH / w.height);
    this.cam.zoom = clamp(z, 0.12, this.maxZoom);
    this.minZoom = this.cam.zoom * 0.7;
    this.cam.x = w.width / 2 + (marginR - marginX) / 2 / this.cam.zoom;
    this.cam.y = w.height / 2 - (marginTop - marginBottom) / 2 / this.cam.zoom;
    if (w.height / w.width > (this.viewH - marginTop - marginBottom) / (this.viewW - marginX - marginR)) this.cam.y = w.height / 2;
    this._clampCamera();
    this.requestRender();
  }

  // Телефон: карта заполняет доступную высоту (по ширине прокручивается), центр — на выбранной нации.
  fitCoverHeight(focusX = null, focusY = null) {
    this._camAnim = null;
    const w = this.world;
    const m = this.fitMargin;
    const availH = Math.max(120, this.viewH - m.top - m.bottom);
    const availW = Math.max(120, this.viewW - m.x - (m.right ?? m.x));
    const zH = availH / w.height;
    const z = clamp(Math.max(zH, Math.min(availW / w.width, zH)), 0.12, this.maxZoom);
    this.cam.zoom = z;
    this.minZoom = Math.min(this.cam.zoom, zH * 0.75);
    this.cam.x = Number.isFinite(focusX) ? focusX : w.width / 2;
    this.cam.y = Number.isFinite(focusY) ? focusY : w.height / 2 - (m.top - m.bottom) / 2 / z;
    this._clampCamera();
    this.requestRender();
  }

  _clampCamera() {
    const w = this.world;
    this.cam.zoom = clamp(this.cam.zoom, Math.max(0.05, this.minZoom), this.maxZoom);
    const mx = Math.min(w.width * 0.25, (this.viewW / this.cam.zoom) * 0.35);
    const my = Math.min(w.height * 0.25, (this.viewH / this.cam.zoom) * 0.35);
    this.cam.x = clamp(this.cam.x, -mx, w.width + mx);
    this.cam.y = clamp(this.cam.y, -my, w.height + my);
  }

  screenToWorld(sx, sy) {
    return {
      x: this.cam.x + (sx - this.viewW / 2) / this.cam.zoom,
      y: this.cam.y + (sy - this.viewH / 2) / this.cam.zoom,
    };
  }

  worldToScreen(wx, wy) {
    return {
      x: (wx - this.cam.x) * this.cam.zoom + this.viewW / 2,
      y: (wy - this.cam.y) * this.cam.zoom + this.viewH / 2,
    };
  }

  zoomAt(sx, sy, factor) {
    this._camAnim = null;
    this.touchInteractive(120);
    const before = this.screenToWorld(sx, sy);
    this.cam.zoom = clamp(this.cam.zoom * factor, Math.max(0.05, this.minZoom), this.maxZoom);
    const after = this.screenToWorld(sx, sy);
    this.cam.x += before.x - after.x;
    this.cam.y += before.y - after.y;
    this._clampCamera();
    this.requestRender();
  }

  panBy(dxScreen, dyScreen) {
    this._camAnim = null;
    this.touchInteractive(120);
    this.cam.x -= dxScreen / this.cam.zoom;
    this.cam.y -= dyScreen / this.cam.zoom;
    this._clampCamera();
    this.requestRender();
  }

  // ------------------------------------------------------------ camera animation (v2)
  cancelCameraAnim() { this._camAnim = null; }

  _clampedPos(x, y, z) {
    const w = this.world;
    z = clamp(z, Math.max(0.05, this.minZoom), this.maxZoom);
    const mx = Math.min(w.width * 0.25, (this.viewW / z) * 0.35);
    const my = Math.min(w.height * 0.25, (this.viewH / z) * 0.35);
    return { x: clamp(x, -mx, w.width + mx), y: clamp(y, -my, w.height + my), zoom: z };
  }

  // Плавный перелёт камеры к точке (x, y) в мировых координатах.
  flyToPoint(x, y, { zoom = null, duration = 650, minSpan = 60, maxZoom = 5.5 } = {}) {
    const w = this.world;
    if (!w || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    const availW = Math.max(120, this.viewW - this.fitMargin.x - (this.fitMargin.right ?? this.fitMargin.x));
    const availH = Math.max(120, this.viewH - this.fitMargin.top - this.fitMargin.bottom);
    let z = zoom;
    if (z == null) {
      // без заданного зума — приближаемся, но не сильнее 1.1× от зума «вся карта»
      z = Math.max(this.minZoom * 1.15, Math.min(1.15, maxZoom));
      if (this.cam.zoom > z * 1.6) z = this.cam.zoom * 0.8;
    }
    z = clamp(z, Math.max(0.05, this.minZoom), Math.min(this.maxZoom, maxZoom));
    const to = this._clampedPos(x, y, z);
    return this._startCameraAnim(to, duration);
  }

  // Плавный перелёт к территории нации с подбором зума (по bbox клеток).
  flyToNation(id, { duration = 650 } = {}) {
    const w = this.world;
    if (!w) return false;
    const nid = Number(id);
    const nation = w.nations ? w.nations[nid] : null;
    if (!nation) return false;
    const gw = w.gridW, cw = w.cellW, ch = w.cellH, owner = w.owner;
    let minX = gw, maxX = -1, minY = w.gridH, maxY = -1, count = 0;
    for (let i = 0; i < owner.length; i++) {
      if (owner[i] !== nid) continue;
      const gy = (i / gw) | 0, gx = i - gy * gw;
      if (gx < minX) minX = gx;
      if (gx > maxX) maxX = gx;
      if (gy < minY) minY = gy;
      if (gy > maxY) maxY = gy;
      count++;
    }
    if (!count) {
      if (nation.lastCenter) return this.flyToPoint(nation.lastCenter.x, nation.lastCenter.y, { duration });
      // У нации ещё нет территории (первый шаг): наводим камеру на центр карты с заметным приближением.
      const zc = clamp(Math.max(this.minZoom * 1.15, 1.35), Math.max(0.05, this.minZoom), Math.min(this.maxZoom, 5.5));
      return this.flyToPoint(w.width / 2, w.height / 2, { zoom: zc, duration });
    }
    const x0 = minX * cw, x1 = (maxX + 1) * cw;
    const y0 = minY * ch, y1 = (maxY + 1) * ch;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const span = Math.max(cw * 10, ch * 10, Math.min(x1 - x0, y1 - y0));
    const bw = Math.max(cw * 10, x1 - x0), bh = Math.max(ch * 10, y1 - y0);
    const availW = Math.max(120, this.viewW - this.fitMargin.x - (this.fitMargin.right ?? this.fitMargin.x));
    const availH = Math.max(120, this.viewH - this.fitMargin.top - this.fitMargin.bottom);
    let z = Math.min((availW * 0.72) / bw, (availH * 0.72) / bh);
    z = clamp(z, Math.max(this.minZoom, 0.12), Math.min(5.5, this.maxZoom));
    const to = this._clampedPos(cx, cy, z);
    return this._startCameraAnim(to, duration);
  }

  _startCameraAnim(to, duration = 650) {
    const reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = { x: this.cam.x, y: this.cam.y, zoom: this.cam.zoom };
    if (reduce || !(duration > 0)) {
      this.cam.x = to.x; this.cam.y = to.y; this.cam.zoom = to.zoom;
      this._camAnim = null;
      this.requestRender();
      return true;
    }
    this._camAnim = {
      t0: (typeof performance !== 'undefined' ? performance.now() : Date.now()),
      dur: duration, from, to,
    };
    this.requestRender();
    return true;
  }

  _stepCamAnim(now) {
    const a = this._camAnim;
    if (!a) return true;
    const t = clamp((now - a.t0) / a.dur, 0, 1);
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    this.cam.x = a.from.x + (a.to.x - a.from.x) * e;
    this.cam.y = a.from.y + (a.to.y - a.from.y) * e;
    this.cam.zoom = Math.exp(Math.log(a.from.zoom) + (Math.log(a.to.zoom) - Math.log(a.from.zoom)) * e);
    this._clampCamera();
    return t >= 1;
  }

  // ------------------------------------------------------------ dirty hooks
  requestRender() { this._dirty = true; }

  // Изменились территории (рисование, карты): пересчёт территории и границ с небольшой задержкой.
  markTerritoryDirty({ borders = true, labels = true } = {}) {
    this._terrDirty = true;
    this.touchInteractive(120); // рисование/изменение territories = интерактивный жест → облегчённый кадр
    this.requestRender();
    if (borders && !this._borderTimer) {
      this._borderTimer = setTimeout(() => {
        this._borderTimer = 0;
        this._bordersDirty = true;
        this.requestRender();
      }, 140);
    }
    if (labels) this.scheduleLabels();
  }

  scheduleLabels(delay = 160) {
    this._labelsDirty = true;
    this._labelDebounce = true;
    if (this._labelTimer) clearTimeout(this._labelTimer);
    this._labelTimer = setTimeout(() => {
      this._labelTimer = 0;
      this._labelDebounce = false;
      this.requestRender();
    }, delay);
  }

  // Полный немедленный пересчёт (после смены хода, загрузки и т.п.)
  invalidateAll({ borders = true, labels = true } = {}) {
    this._terrDirty = true;
    this._bordersDirty = true;
    if (labels) {
      this._labelsDirty = true;
      this._labelDebounce = false;
      if (this._labelTimer) { clearTimeout(this._labelTimer); this._labelTimer = 0; }
    }
    if (borders && this._borderTimer) { clearTimeout(this._borderTimer); this._borderTimer = 0; }
    this.requestRender();
  }

  setPointer(sx, sy, inside = true) {
    this.pointer.sx = sx; this.pointer.sy = sy; this.pointer.inside = inside;
    const p = this.screenToWorld(sx, sy);
    this.pointer.wx = p.x; this.pointer.wy = p.y;
  }

  // ------------------------------------------------------------ animation loop
  start(fpsLimit = 60) {
    this._fpsLimit = fpsLimit;
    if (this._raf) return;
    this._perfPrev = 0; this._perfAcc = 0; this._perfFrames = 0;
    const tick = (ts) => {
      this._raf = requestAnimationFrame(tick);
      const minDt = this._fpsLimit > 0 ? 1000 / this._fpsLimit - 0.5 : 0;
      if (minDt > 0 && ts - this._lastFrame < minDt) return;
      this._lastFrame = ts;
      if (this._camAnim) {
        if (this._stepCamAnim(ts)) this._camAnim = null;
        this._dirty = true;
      }
      // Камера-режиссёр (п. 89): возврат камеры после паузы у события
      if (this._director) { this._stepDirector(ts); if (this._camAnim) this._dirty = true; }
      // Анимации событий (п. 78): пока есть активные эффекты — кадр перерисовывается
      if (this._fx && this._fx.length) this._dirty = true;
      // Пульс оверлея болезней (п. 82) — лёгкая перерисовка, пока включён
      if (this.overlays && this.overlays.disease && this.overlayData && this.overlayData.disease && this.overlayData.disease.length) this._dirty = true;
      // Жест/штрих закончился: один точный кадр (досчёт отложенной территории крупной нации + полное качество).
      if (ts >= this._fastDeadline) {
        if (this._terrPending) {
          this._terrPending = false;
          this._terrDirty = true;
          this._bordersDirty = true;
          this._dirty = true;
        }
        if (this._wasFast) {
          this._wasFast = false;
          this._dirty = true;
        }
      }
      if (this._dirty) {
        this._dirty = false;
        const dt = this._perfPrev ? ts - this._perfPrev : 0;
        this._perfPrev = ts;
        this.render(ts);
        // Адаптивное качество (включено для всех устройств, в т.ч. ПК с программным рендером):
        // если кадры стабильно медленные — упрощаем кадр и снижаем DPR до 1.
        if (this.adaptiveDpr && dt > 0 && dt < 800) {
          this._perfAcc += dt;
          this._perfFrames++;
          if (this._perfFrames >= 40) {
            const avg = this._perfAcc / this._perfFrames;
            this._perfAcc = 0; this._perfFrames = 0;
            if (avg > 34) {
              this._lowDetail = true;
              if (this.dprCap > 1) {
                this.dprCap = 1;
                this.resize();
              }
            }
          }
        }
      }
    };
    this._raf = requestAnimationFrame(tick);
  }

  stop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
  }

  setFpsLimit(fps) { this._fpsLimit = fps; }

  // ------------------------------------------------------------ render
  render(ts = 0) {
    const ctx = this.ctx;
    const w = this.world;
    const st = this.settings;
    const vw = this.viewW, vh = this.viewH;
    // Стиль карты (п. 75) мог смениться через settings.video.mapStyle — подхватываем и пересобираем подложку.
    if (!this._exporting) {
      const wantStyle = this._styleOf();
      if (wantStyle !== this._style) this.setStyle(wantStyle);
    }
    // Облегчённый кадр: во время жеста/штриха и на медленных устройствах (_lowDetail)
    // убираем дорогой растр — тень shadowBlur на весь мир, high-сглаживание и векторные берега.
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const fast = this._lowDetail || now < this._fastDeadline;
    const smooth = fast ? 'low' : 'high';
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = smooth;

    // Фон за картой: градиент создаётся один раз на размер вьюпорта (раньше — каждый кадр)
    if (!this._bgGrad) {
      const g = ctx.createLinearGradient(0, 0, 0, vh);
      g.addColorStop(0, '#0b2a32');
      g.addColorStop(1, '#0f343d');
      this._bgGrad = g;
    }
    ctx.fillStyle = this._bgGrad;
    ctx.fillRect(0, 0, vw, vh);

    // Подложка строится отложенно (в два шага после первого кадра), первый кадр не ждёт её синхронно.
    if (this._baseDirty && !this._baseTimer && !this._basePending) this._scheduleBase();
    if (this._terrDirty) this._rebuildTerritory();
    if (this._bordersDirty) this._recomputeBorders();
    if (this._labelsDirty && !this._labelDebounce) this._recomputeLabels();

    const { zoom, x: cx, y: cy } = this.cam;
    ctx.save();
    ctx.translate(vw / 2, vh / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-cx, -cy);

    // Тень под картой: в облегчённом кадре shadowBlur (очень дорогой на софтверном растре) не рисуем
    if (!fast) {
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 26 / zoom;
      ctx.shadowOffsetY = 6 / zoom;
      ctx.fillStyle = '#2a7482';
      ctx.fillRect(0, 0, w.width, w.height);
      ctx.restore();
    }

    // 1. Карта: океан + векторная суша + сглаженные биомы внутри векторного контура (без «квадратных» берегов)
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = smooth;
    if (this._hasPolygons && this._baseCanvas) {
      // готовая подложка: океан + суша + сглаженные биомы + контур берегов
      ctx.drawImage(this._baseCanvas, 0, 0, w.width, w.height);
    } else if (this._hasPolygons) {
      ctx.fillStyle = this._oceanCss;
      ctx.fillRect(0, 0, w.width, w.height);
      // лёгкая глубина океана: светлее у экватора, темнее к полюсам
      const seaGrad = ctx.createLinearGradient(0, 0, 0, w.height);
      seaGrad.addColorStop(0, 'rgba(8, 38, 46, 0.26)');
      seaGrad.addColorStop(0.5, 'rgba(120, 200, 210, 0.10)');
      seaGrad.addColorStop(1, 'rgba(8, 38, 46, 0.26)');
      ctx.fillStyle = seaGrad;
      ctx.fillRect(0, 0, w.width, w.height);
      // суша: базовая заливка по векторным кольцам, затем биомы только внутри контура
      ctx.fillStyle = this._landBaseCss;
      ctx.fill(this._coastPath, 'evenodd');
      ctx.save();
      ctx.clip(this._coastPath, 'evenodd');
      ctx.drawImage(this._biomeCanvas, 0, 0, w.width, w.height);
      ctx.restore();
    } else {
      // Запасной вариант без векторных контуров (на всякий случай): сглаженная сетка биомов
      ctx.drawImage(this._biomeCanvas, 0, 0, w.width, w.height);
    }

    // 1b. Глубины и берега (п. 87): оттенок океана по terrain.png (мелководье светлее, глубины темнее)
    //     и тонкая линия прибоя у берегов. Только если есть рельефная подложка; в облегчённом кадре пропускаем.
    const styleNow = this._style;
    if (!fast && this._terrainImg && this._terrainImg.naturalWidth > 0 && this._hasPolygons) {
      this._drawDepths(ctx, zoom, styleNow);
    }
    // 1c. Гравюра (п. 75): лёгкая косая штриховка по океану, чтобы тема читалась как гравюра.
    if (styleNow === 'engraving' && !fast) this._drawEngravingSea(ctx, zoom);
    // 1d. День/ночь стиля не трогают; пергамент/ночь — лёгкая рамка-виньетка у краёв подложки (в самом листе она уже есть)

    // 2. Территории: сглаженная векторная заливка (петли marching squares), обрезанная по векторному контуру берега
    if (this._fillPaths && this._fillPaths.size) {
      const brush = this._brushOf();
      ctx.save();
      if (this._hasPolygons) ctx.clip(this._coastPath, 'evenodd');
      if (brush === 'watercolor') {
        // Акварель (п. 79): полупрозрачная заливка + мягкий растекающийся край (широкая полупрозрачная обводка).
        ctx.save();
        ctx.globalAlpha = 0.82;
        for (const f of this._fillPaths.values()) { ctx.fillStyle = f.css; ctx.fill(f.path, 'evenodd'); }
        ctx.restore();
        ctx.lineJoin = 'round';
        const edge = clamp(2.6 / zoom + 0.5, 0.6, 4.5);
        for (const f of this._fillPaths.values()) {
          ctx.strokeStyle = f.css;
          ctx.globalAlpha = 0.22;
          ctx.lineWidth = edge * 2.2;
          ctx.stroke(f.path);
          ctx.globalAlpha = 0.3;
          ctx.lineWidth = edge;
          ctx.stroke(f.path);
        }
        ctx.globalAlpha = 1;
      } else {
        for (const f of this._fillPaths.values()) {
          ctx.fillStyle = f.css;
          ctx.fill(f.path, 'evenodd');
        }
      }
      // Уголь и Штамп: зернистая/фактурная текстура поверх заливки (клип по контуру нации), экранно-постоянная.
      if ((brush === 'charcoal' || brush === 'stamp') && !fast) {
        const pats = this._getBrushPatterns(ctx);
        const pat = brush === 'charcoal' ? pats.grain : pats.stamp;
        if (pat) {
          try { if (pat.setTransform) pat.setTransform(new DOMMatrix([1 / zoom, 0, 0, 1 / zoom, 0, 0])); } catch { /* старый браузер */ }
          const r = this._visibleWorldRect();
          ctx.save();
          ctx.globalAlpha = brush === 'charcoal' ? 0.72 : 0.8;
          ctx.fillStyle = pat;
          for (const f of this._fillPaths.values()) {
            ctx.save();
            ctx.clip(f.path, 'evenodd');
            ctx.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
            ctx.restore();
          }
          ctx.restore();
        }
      }
      ctx.restore();
    }
    // 2a. Картографическая штриховка (п. 77): только «Атлас»/«Гравюра», крупный зум, выключается в настройках.
    if (!fast && (styleNow === 'atlas' || styleNow === 'engraving') && zoom >= 1.15 && this._hatchEnabled()) {
      this._drawHatching(ctx, zoom, styleNow, vw, vh);
    }
    // 2b. Оверлеи-кальки (п. 82): биомы, приправы, торговые пути, чудеса/столицы, болезни
    this._drawOverlays(ctx, zoom, fast, ts);
    // 2c. Подсветка рекомендуемой области (задачи 10–11): только в интерактиве, не в экспорте
    if (this._recommend && !this._exporting) this._drawRecommend(ctx, zoom);

    // 3. Векторные берега (тонкая обводка «хрустящим» путём поверх подложки) — только при сильном приближении,
    //    когда увеличенная подложка начала бы размывать контур; в обычном масштабе контур уже в подложке.
    //    В облегчённом кадре (_fast) векторные берега/реки/озёра пропускаем — их дорисует финальный кадр.
    if (!fast && this._hasPolygons && zoom > Math.max(1.9, (this._baseZRef || 1.3) * 1.35)) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      // реки и озёра «хрустящим» вектором при приближении (та же мировая толщина, что в подложке)
      if (this._riverPaths.length) {
        const zRef = this._baseZRef || 1.3;
        // при сильном приближении реки растут медленнее зума, чтобы не «заливать» карту
        const grow = Math.pow(Math.max(1, zoom / zRef), 0.3);
        ctx.strokeStyle = RIVER_CSS;
        for (const c of this._riverPaths) {
          ctx.lineWidth = Math.max(0.3, c.width * grow / zoom);
          ctx.stroke(c.path);
        }
      }
      if (this._lakePath) {
        ctx.fillStyle = LAKE_CSS;
        ctx.fill(this._lakePath, 'evenodd');
      }
      ctx.strokeStyle = 'rgba(10, 22, 40, 0.42)';
      ctx.lineWidth = 1.25 / zoom;
      ctx.stroke(this._coastPath);
      ctx.strokeStyle = 'rgba(236, 246, 255, 0.18)';
      ctx.lineWidth = 0.6 / zoom;
      ctx.stroke(this._coastPath);
    }

    // 4. Границы владений (сглаженные петли marching squares)
    const bordersOn = !!st.mechanics.enableBorders;
    if (bordersOn && this._borderPaths && this._borderPaths.size) {
      if (this.mode !== 'fort') {
        ctx.strokeStyle = 'rgba(10, 14, 24, 0.62)';
        ctx.lineWidth = 1.35 / zoom;
      } else {
        ctx.strokeStyle = 'rgba(10, 16, 28, 0.28)';
        ctx.lineWidth = 1.1 / zoom;
      }
      if (styleNow === 'engraving' && this.mode !== 'fort') {
        // гравюра: границы владений цветные (цвет данных нации/религии/происхождения) — «цветные границы» темы
        for (const [id, p] of this._borderPaths) {
          const n = w.nations[id];
          let col = n ? n.color : '#444444';
          if (this.mode === 'origin') { const o = w.origins && w.origins[n && n.originId]; col = o ? o.color : '#666666'; }
          else if (this.mode === 'faith') { const f = n && n.faithId && w.faiths ? w.faiths[n.faithId] : null; col = f ? f.color : '#666666'; }
          const rgb = hexToRgb(col);
          ctx.strokeStyle = `rgba(${Math.round(rgb[0] * 0.72)},${Math.round(rgb[1] * 0.72)},${Math.round(rgb[2] * 0.72)},0.92)`;
          ctx.lineWidth = 2.1 / zoom;
          ctx.stroke(p);
        }
      } else {
        for (const p of this._borderPaths.values()) ctx.stroke(p);
      }
    }

    // 5. Выделение: выбранная нация и нация под курсором
    this._wasFast = fast;
    this._lastWasFast = fast;
    const selId = this._exporting ? 0 : w.selectedNationId;
    if (selId && this._borderPaths && this._borderPaths.get(selId)) {
      ctx.strokeStyle = 'rgba(255, 226, 130, 0.95)';
      ctx.lineWidth = 2.6 / zoom;
      ctx.stroke(this._borderPaths.get(selId));
    }
    if (!this._exporting && this.hoverNationId && this.hoverNationId !== selId && this._borderPaths && this._borderPaths.get(this.hoverNationId)) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2.0 / zoom;
      ctx.stroke(this._borderPaths.get(this.hoverNationId));
    }

    // 6. Режим фортов: зоны защиты (в экспорт PNG зоны-кальки не попадают — только иконки фортов)
    if (this.mode === 'fort' && !this._exporting) {
      for (const f of w.forts) {
        const g = ctx.createRadialGradient(f.x, f.y, f.radius * 0.15, f.x, f.y, f.radius);
        g.addColorStop(0, 'rgba(240, 170, 70, 0.34)');
        g.addColorStop(0.7, 'rgba(224, 140, 50, 0.22)');
        g.addColorStop(1, 'rgba(224, 140, 50, 0.10)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = f.nationId === selId ? 'rgba(255, 232, 160, 0.95)' : 'rgba(240, 178, 74, 0.85)';
        ctx.lineWidth = 1.8 / zoom;
        ctx.setLineDash([6 / zoom, 4 / zoom]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // 7. Помеченные клетки (Split)
    const action = this._exporting ? null : (w.turn && w.turn.action);
    if (action && action.kind === 'split' && action.marked && action.marked.length) {
      const cw = w.cellW, ch = w.cellH, gw = w.gridW;
      const pulse = 0.55 + 0.18 * Math.sin(ts / 180);
      for (const idx of action.marked) {
        const gy = (idx / gw) | 0;
        const gx = idx - gy * gw;
        ctx.fillStyle = `rgba(255, 236, 150, ${pulse})`;
        ctx.fillRect(gx * cw, gy * ch, cw + 0.15, ch + 0.15);
      }
      ctx.strokeStyle = 'rgba(255, 240, 180, 0.95)';
      ctx.lineWidth = 2.2 / zoom;
      ctx.stroke(this._markOutline(action.marked));
    }

    // 8. Курсор кисти / призрак размещения
    if (this.brush.visible && action && (action.mode === 'expand' || action.mode === 'mark' || action.mode === 'erase')) {
      const r = this.brush.r;
      if (r > 0) {
        ctx.beginPath();
        ctx.arc(this.pointer.wx, this.pointer.wy, r, 0, Math.PI * 2);
        ctx.strokeStyle = this.brush.color || 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 1.6 / zoom;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(this.pointer.wx, this.pointer.wy, r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fill();
      }
    }
    if (!this._exporting && this.ghost && this.ghost.type === 'fort') {
      ctx.beginPath();
      ctx.arc(this.ghost.wx, this.ghost.wy, this.ghost.radius, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(240, 178, 74, 0.85)';
      ctx.lineWidth = 1.8 / zoom;
      ctx.setLineDash([6 / zoom, 4 / zoom]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();

    // 8b. День и ночь (п. 88): очень мягкий оттенок карты по фазе партии («утро мира» → «сумерки»),
    //     отключаемый (settings.mechanics.dayNight / video.dayNight), в экспорт не попадает.
    if (!this._exporting) this._drawDayNight(ctx, vw, vh);
    // 8c. Анимации событий (п. 78): кляксы, волны, трещины, вспышки — поверх карты, в экранных координатах.
    if (!this._exporting) this._drawFx(ctx, vw, vh, ts);

    // 9. Иконки фортов, маркеров, призрак и подписи — в экранных координатах
    this._drawIconsAndLabels(ctx, ts);

    // 10. Рамка карты
    const tl = this.worldToScreen(0, 0);
    const br = this.worldToScreen(w.width, w.height);
    ctx.strokeStyle = 'rgba(220, 232, 255, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

    // 11. Кроссфейд смены режима карты (п. 85): старый кадр растворяется поверх нового.
    if (this._modeFade && !this._exporting) {
      const f = this._modeFade;
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const e = clamp((nowMs - f.t0) / f.dur, 0, 1);
      if (e >= 1) {
        this._modeFade = null;
      } else {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = Math.max(0, Math.min(1, (1 - e) * f.fromAlpha));
        ctx.drawImage(f.snap, 0, 0);
        ctx.restore();
        this._dirty = true;
      }
    }
  }

  // ============================================================ Мини-карта (п. 81)
  // Рисует маленькую карту всего мира в прямоугольник (x, y, mw, mh) переданного контекста:
  // подложка + территории текущего режима + рамка. Возвращает геометрию { x, y, w, h, k } (k — px мини-карты на мировой px),
  // по ней контроллер рисует прямоугольник текущего вида и переводит клик в мировые координаты.
  drawMiniMap(ctx, x, y, mw, mh) {
    const w = this.world;
    if (!w || !ctx) return null;
    const k = Math.min(mw / w.width, mh / w.height);
    const dw = w.width * k, dh = w.height * k;
    const ox = x + (mw - dw) / 2, oy = y + (mh - dh) / 2;
    // --- кэш основы мини-карты (пересобирается при смене режима/территорий/размера)
    const key = `${this.mode}|${this._terrVersion}|${Math.round(dw)}x${Math.round(dh)}`;
    if (!this._miniCanvas || this._miniKey !== key) {
      try {
        const ms = 2; // разрешение мини-карты ×2 для чёткости на HiDPI
        const mc = document.createElement('canvas');
        mc.width = Math.max(1, Math.round(dw * ms));
        mc.height = Math.max(1, Math.round(dh * ms));
        const mctx = mc.getContext('2d');
        const mz = Math.min(mc.width / w.width, mc.height / w.height);
        const mox = (mc.width - w.width * mz) / 2, moy = (mc.height - w.height * mz) / 2;
        mctx.imageSmoothingEnabled = true;
        mctx.imageSmoothingQuality = 'high';
        mctx.fillStyle = '#0d303c';
        mctx.fillRect(0, 0, mc.width, mc.height);
        if (this._terrDirty) this._rebuildTerritory();
        mctx.save();
        mctx.translate(mox, moy);
        mctx.scale(mz, mz);
        if (this._hasPolygons && this._baseCanvas) {
          mctx.drawImage(this._baseCanvas, 0, 0, w.width, w.height);
        } else if (this._hasPolygons) {
          mctx.fillStyle = this._oceanCss; mctx.fillRect(0, 0, w.width, w.height);
          mctx.fillStyle = this._landBaseCss; mctx.fill(this._coastPath, 'evenodd');
          mctx.save(); mctx.clip(this._coastPath, 'evenodd');
          mctx.imageSmoothingEnabled = true;
          mctx.drawImage(this._biomeCanvas, 0, 0, w.width, w.height);
          mctx.restore();
        } else {
          mctx.drawImage(this._biomeCanvas, 0, 0, w.width, w.height);
        }
        if (this._fillPaths && this._fillPaths.size) {
          mctx.save();
          if (this._hasPolygons) mctx.clip(this._coastPath, 'evenodd');
          for (const f of this._fillPaths.values()) { mctx.fillStyle = f.css; mctx.fill(f.path, 'evenodd'); }
          mctx.restore();
        }
        // тонкие границы владений, чтобы нации читались на маленьком размере
        if (this._borderPaths && this._borderPaths.size && this.mode !== 'fort') {
          mctx.strokeStyle = 'rgba(10, 14, 24, 0.55)';
          mctx.lineWidth = 1 / mz;
          for (const p of this._borderPaths.values()) mctx.stroke(p);
        }
        mctx.restore();
        this._miniCanvas = mc; this._miniKey = key;
      } catch { this._miniCanvas = null; this._miniKey = ''; }
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, mw, mh); ctx.clip();
    ctx.fillStyle = '#0b2833';
    ctx.fillRect(x, y, mw, mh);
    if (this._miniCanvas) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this._miniCanvas, ox, oy, dw, dh);
    }
    ctx.restore();
    this._miniRect = { x: ox, y: oy, w: dw, h: dh, k };
    return this._miniRect;
  }

  // Прямоугольник текущего вида на мини-карте (в координатах контекста мини-карты) и его отрисовка.
  // rect — результат drawMiniMap; opts: { minSize: 6, fill, stroke }.
  drawMiniMapView(ctx, rect, opts = {}) {
    if (!this._miniRect || !ctx) return;
    const r = rect || this._miniRect;
    const w = this.world;
    const z = this.cam.zoom;
    const vwW = this.viewW / z, vhW = this.viewH / z;
    let vx = (this.cam.x - vwW / 2) * r.k + r.x;
    let vy = (this.cam.y - vhW / 2) * r.k + r.y;
    let vw = vwW * r.k, vh = vhW * r.k;
    const minS = opts.minSize || 6;
    if (vw < minS) { vx -= (minS - vw) / 2; vw = minS; }
    if (vh < minS) { vy -= (minS - vh) / 2; vh = minS; }
    ctx.save();
    ctx.fillStyle = opts.fill || 'rgba(255, 226, 130, 0.14)';
    ctx.strokeStyle = opts.stroke || 'rgba(255, 232, 160, 0.95)';
    ctx.lineWidth = opts.lineWidth || 1.5;
    ctx.beginPath();
    ctx.rect(Math.round(vx) + 0.5, Math.round(vy) + 0.5, Math.round(vw), Math.round(vh));
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Удобная обёртка: нарисовать мини-карту (x, y, mw, mh) вместе с прямоугольником текущего вида.
  // Возвращает геометрию { x, y, w, h, k } для обработки кликов (miniMapToWorld).
  drawMiniMapWithView(ctx, x, y, mw, mh, opts = {}) {
    const rect = this.drawMiniMap(ctx, x, y, mw, mh);
    if (rect) this.drawMiniMapView(ctx, rect, opts);
    return rect;
  }

  // Перевод точки на мини-карте (в координатах её контекста) в мировые координаты карты.
  miniMapToWorld(px, py, rect = null) {
    const r = rect || this._miniRect;
    if (!r || !r.k) return null;
    const w = this.world;
    const wx = (px - r.x) / r.k;
    const wy = (py - r.y) / r.k;
    return { x: clamp(wx, 0, w.width), y: clamp(wy, 0, w.height) };
  }

  // Мгновенный переход камеры к мировой точке (клик по мини-карте): без анимации, по центру вида.
  jumpToPoint(x, y) {
    const w = this.world;
    if (!w || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    this._camAnim = null;
    this.cam.x = x; this.cam.y = y;
    this._clampCamera();
    this.requestRender();
    return true;
  }

  // ============================================================ Глубины и берега (п. 87)
  // Цветовой разбор terrain.png (яркость = высота/глубина): мелководье светлее, глубины темнее,
  // у самой кромки суши — тонкая светлая линия прибоя. Результат кэшируется по (URL/style).
  _drawDepths(ctx, zoom, style) {
    const w = this.world;
    const key = `${this._terrainUrl}|${style}`;
    if (!this._depthCanvas || this._depthKey !== key) {
      const img = this._terrainImg;
      if (!img || !img.naturalWidth) return;
      try {
        const gw = w.gridW, gh = w.gridH, n = gw * gh;
        const cv = document.createElement('canvas'); cv.width = gw; cv.height = gh;
        const c = cv.getContext('2d');
        const out = c.createImageData(gw, gh);
        const data = out.data;
        const biomes = w.biomes;
        const isLand = (i) => biomes[i] !== 0;
        // глубина океана: чем тёмнее пиксель рельефа под водой, тем глубже
        // (terrain.png — 2× мира, каждая логическая клетка = 2×2 px; берём усреднённые значения 2×2)
        const tw = img.naturalWidth, th = img.naturalHeight;
        let tmp = null;
        try {
          const tc = document.createElement('canvas'); tc.width = gw; tc.height = gh;
          const tx = tc.getContext('2d', { willReadFrequently: true });
          tx.drawImage(img, 0, 0, gw, gh);
          tmp = tx.getImageData(0, 0, gw, gh).data;
        } catch { tmp = null; }
        if (!tmp) return;
        const sea = style === 'night' ? [6, 16, 36] : style === 'parchment' ? [124, 104, 72] : style === 'engraving' ? [176, 170, 152] : style === 'political' ? [130, 184, 222] : [22, 70, 104];
        const shallow = style === 'night' ? [54, 110, 140] : style === 'parchment' ? [178, 158, 118] : style === 'engraving' ? [226, 220, 200] : style === 'political' ? [200, 230, 246] : [104, 186, 190];
        for (let i = 0; i < n; i++) {
          const p = i * 4;
          if (isLand(i)) { data[p + 3] = 0; continue; }
          const tx = (i % gw), ty = ((i / gw) | 0);
          const r = tmp[p], g = tmp[p + 1], b = tmp[p + 2];
          const l = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
          // на terrain.png океан синий и тёмный; суша (светлая) под водой не встречается
          // нормализуемсиневу: чем меньше яркость, тем глубже
          const depth = Math.max(0, Math.min(1, (l - 0.16) / 0.42));
          const t = Math.pow(depth, 1.2);
          data[p] = sea[0] + (shallow[0] - sea[0]) * t;
          data[p + 1] = sea[1] + (shallow[1] - sea[1]) * t;
          data[p + 2] = sea[2] + (shallow[2] - sea[2]) * t;
          data[p + 3] = 255;
        }
        c.putImageData(out, 0, 0);
        this._depthCanvas = cv; this._depthKey = key;
      } catch { this._depthCanvas = null; this._depthKey = ''; return; }
    }
    // depth-канвас натягиваем на весь мир под «маской океана» (clip evenodd: прямоугольник минус суша).
    ctx.save();
    const mask = new Path2D();
    mask.rect(0, 0, w.width, w.height);
    if (this._hasPolygons) {
      // добавляем кольца суши как отверстия: evenodd вырезает их из прямоугольника
      for (const poly of (w.polygons || [])) {
        for (const ring of poly) {
          if (!ring || ring.length < 3) continue;
          mask.moveTo(ring[0][0], ring[0][1]);
          for (let k = 1; k < ring.length; k++) mask.lineTo(ring[k][0], ring[k][1]);
          mask.closePath();
        }
      }
    }
    ctx.clip(mask, 'evenodd');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this._depthCanvas, 0, 0, w.width, w.height);
    ctx.restore();
    // Линия прибоя: светлая тонкая кромка у берегов (только на среднем/крупном плане, чтобы не рябило)
    if (zoom >= 0.55 && this._hasPolygons) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = style === 'night' ? 'rgba(150, 220, 235, 0.34)' : style === 'engraving' ? 'rgba(90, 84, 70, 0.35)' : 'rgba(236, 250, 255, 0.42)';
      ctx.lineWidth = 2.2 / zoom;
      ctx.stroke(this._coastPath);
      ctx.restore();
    }
  }

  // Гравюра: косая штриховка океана (только при среднем/крупном масштабе для скорости)
  _drawEngravingSea(ctx, zoom) {
    const w = this.world;
    const step = 9 / Math.max(0.6, Math.min(2.2, zoom));
    ctx.save();
    if (this._hasPolygons) {
      const mask = new Path2D();
      mask.rect(0, 0, w.width, w.height);
      for (const poly of (w.polygons || [])) {
        for (const ring of poly) {
          if (!ring || ring.length < 3) continue;
          mask.moveTo(ring[0][0], ring[0][1]);
          for (let k = 1; k < ring.length; k++) mask.lineTo(ring[k][0], ring[k][1]);
          mask.closePath();
        }
      }
      ctx.clip(mask, 'evenodd');
    }
    ctx.strokeStyle = 'rgba(90, 80, 60, 0.16)';
    ctx.lineWidth = 0.8 / zoom;
    ctx.beginPath();
    for (let d = -w.height; d < w.width; d += step) {
      ctx.moveTo(d, 0);
      ctx.lineTo(d + w.height, w.height);
    }
    ctx.stroke();
    ctx.restore();
  }

  // ============================================================ Оверлеи-кальки (п. 82)
  // Слои: biomes (границы и названия природных зон), spices (теплокарта ресурсов), trade (дуги путей),
  // wonders (чудеса/столицы), disease (очаги болезней). Всё — в мировых координатах, поверх заливок, под подписями.
  _allOverlaysOff() {
    const o = this.overlays;
    return !o || !(o.biomes || o.spices || o.trade || o.wonders || o.disease);
  }

  _drawOverlays(ctx, zoom, fast, ts) {
    if (this._allOverlaysOff()) return;
    const o = this.overlays;
    if (o.biomes) this._drawBiomeOverlay(ctx, zoom, fast);
    if (o.spices) this._drawSpiceOverlay(ctx, zoom);
    if (o.trade) this._drawTradeOverlay(ctx, zoom);
    // Чудеса и столицы (задача 17) рисуются в экранных координатах в _drawIconsAndLabels — компактными маркерами.
    if (o.disease) this._drawDiseaseOverlay(ctx, zoom, ts);
  }

  // Границы природных зон (по сетке биомов): рёбра между клетками разных биомов + подписи зон.
  _drawBiomeOverlay(ctx, zoom, fast) {
    const w = this.world;
    const gw = w.gridW, gh = w.gridH, cw = w.cellW, ch = w.cellH, biomes = w.biomes;
    const key = `${w.mapId || ''}|${gw}x${gh}|b${this._terrVersion}`;
    // Границы зон меняются только вместе с миром → кэшируем Path2D и подписи.
    if (this._biomePathKey !== key || !this._biomePath) {
      const path = new Path2D();
      const add = (x1, y1, x2, y2) => { path.moveTo(x1, y1); path.lineTo(x2, y2); };
      for (let y = 0; y < gh; y++) {
        const row = y * gw;
        for (let x = 0; x < gw; x++) {
          const b = biomes[row + x];
          if (b === 0) continue;
          const x0 = x * cw, x1 = (x + 1) * cw, y0 = y * ch, y1 = (y + 1) * ch;
          if (y > 0) { const nb = biomes[row - gw + x]; if (nb !== 0 && nb !== b) add(x0, y0, x1, y0); }
          if (y < gh - 1) { const nb = biomes[row + gw + x]; if (nb !== 0 && nb !== b) add(x0, y1, x1, y1); }
          if (x > 0) { const nb = biomes[row + x - 1]; if (nb !== 0 && nb !== b) add(x0, y0, x0, y1); }
          if (x < gw - 1) { const nb = biomes[row + x + 1]; if (nb !== 0 && nb !== b) add(x1, y0, x1, y1); }
        }
      }
      this._biomePath = path;
      // Подписи: крупнейшие связные области каждого биома → метка в центре (упрощённо — центр масс).
      const acc = new Map(); // biome → { sx, sy, n, minX, maxX, minY, maxY }
      const seen = new Uint8Array(gw * gh);
      const q = new Int32Array(gw * gh);
      const comps = [];
      for (let s = 0; s < gw * gh; s++) {
        if (seen[s]) continue;
        const b = biomes[s];
        seen[s] = 1;
        if (b === 0) continue;
        let head = 0, tail = 0; q[tail++] = s;
        let minX = gw, maxX = 0, minY = gh, maxY = 0;
        while (head < tail) {
          const cur = q[head++];
          const cy = (cur / gw) | 0, cx = cur - cy * gw;
          if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
          if (cx > 0) { const ni = cur - 1; if (!seen[ni] && biomes[ni] === b) { seen[ni] = 1; q[tail++] = ni; } }
          if (cx < gw - 1) { const ni = cur + 1; if (!seen[ni] && biomes[ni] === b) { seen[ni] = 1; q[tail++] = ni; } }
          if (cy > 0) { const ni = cur - gw; if (!seen[ni] && biomes[ni] === b) { seen[ni] = 1; q[tail++] = ni; } }
          if (cy < gh - 1) { const ni = cur + gw; if (!seen[ni] && biomes[ni] === b) { seen[ni] = 1; q[tail++] = ni; } }
        }
        const e = acc.get(b) || { n: 0, minX: gw, maxX: -1, minY: gh, maxY: -1 };
        e.n += tail;
        if (minX < e.minX) e.minX = minX; if (maxX > e.maxX) e.maxX = maxX;
        if (minY < e.minY) e.minY = minY; if (maxY > e.maxY) e.maxY = maxY;
        acc.set(b, e);
        comps.push({ b, count: tail, minX, maxX, minY, maxY });
      }
      comps.sort((a, c) => c.count - a.count);
      const bestPer = new Map();
      for (const c of comps) {
        const cur = bestPer.get(c.b);
        if (!cur || c.count > cur.count) bestPer.set(c.b, c);
      }
      const labels = [];
      for (const [b, c] of bestPer) {
        if (c.count < Math.max(4, gw * gh * 0.004)) continue;
        // центр — середина ограничивающего прямоугольника, смещённая к «полюсу недоступности» упрощённо: центр bbox
        const wx = (c.minX + c.maxX + 1) / 2 * cw;
        const wy = (c.minY + c.maxY + 1) / 2 * ch;
        labels.push({ name: BIOME_NAMES[b] || 'Зона', wx, wy, count: c.count });
      }
      labels.sort((a, c) => c.count - a.count);
      this._biomeLabels = labels;
      this._biomePathKey = key;
    }
    if (!fast && this._biomePath) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 250, 230, 0.62)';
      ctx.lineWidth = 1.1 / zoom;
      ctx.setLineDash([4 / zoom, 3 / zoom]);
      ctx.stroke(this._biomePath);
      ctx.restore();
    }
    // Подписи зон — в экранных координатах (рисуем в _drawIconsAndLabels через _drawOverlayLabels)
  }

  // Подписи биомных зон (вызывается из _drawIconsAndLabels после подписей наций)
  _drawBiomeLabels(ctx) {
    if (!this.overlays.biomes || !this._biomeLabels || !this._biomeLabels.length) return;
    if (this.mode === 'fort') return;
    const fs = 11;
    ctx.save();
    ctx.font = `italic 600 ${fs}px Georgia, "Times New Roman", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const lb of this._biomeLabels) {
      const p = this.worldToScreen(lb.wx, lb.wy);
      if (p.x < -60 || p.y < -20 || p.x > this.viewW + 60 || p.y > this.viewH + 20) continue;
      ctx.strokeStyle = 'rgba(10, 18, 26, 0.75)';
      ctx.lineWidth = 2.6;
      ctx.strokeText(lb.name, p.x, p.y);
      ctx.fillStyle = 'rgba(255, 246, 214, 0.92)';
      ctx.fillText(lb.name, p.x, p.y);
    }
    ctx.restore();
  }

  // Тепловая карта «приправ» (ресурсов): overlayData.spices = Float32Array|number[] по клеткам сетки (0..1)
  // или { grid: Float32Array, min?, max? }. Ячейки с высоким значением подсвечиваются тёплым цветом.
  _drawSpiceOverlay(ctx, zoom) {
    const w = this.world;
    const data = this.overlayData && this.overlayData.spices;
    const grid = data && (data.grid || data);
    if (!grid || !grid.length) return;
    const gw = w.gridW, gh = w.gridH, cw = w.cellW, ch = w.cellH;
    if (grid.length !== gw * gh) return;
    const n = gw * gh;
    let maxV = 0;
    for (let i = 0; i < n; i++) { const v = +grid[i] || 0; if (v > maxV) maxV = v; }
    if (maxV <= 0) return;
    // рисуем в offscreen-сетке (дешевле, чем тысячи Rect) с кэшем по ссылке данных
    const key = `sp|${this.mode}`;
    if (!this._spiceCanvas || this._spiceSrc !== grid || this._spiceKey !== key) {
      try {
        const cv = document.createElement('canvas'); cv.width = gw; cv.height = gh;
        const c = cv.getContext('2d');
        const img = c.createImageData(gw, gh);
        const d = img.data;
        for (let i = 0; i < n; i++) {
          const v = Math.max(0, Math.min(1, (+grid[i] || 0) / maxV));
          const p = i * 4;
          if (v <= 0.04) { d[p + 3] = 0; continue; }
          // градиент: жёлтый → оранжевый → красно-коричневый (пряности)
          const a = Math.min(1, 0.18 + v * 0.72);
          d[p] = 255; d[p + 1] = Math.round(214 - 120 * v); d[p + 2] = Math.round(90 - 70 * v); d[p + 3] = Math.round(a * 255);
        }
        c.putImageData(img, 0, 0);
        this._spiceCanvas = cv; this._spiceSrc = grid; this._spiceKey = key;
      } catch { this._spiceCanvas = null; return; }
    }
    ctx.save();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
    ctx.globalAlpha = 0.85;
    ctx.drawImage(this._spiceCanvas, 0, 0, w.width, w.height);
    ctx.restore();
  }

  // Торговые пути: overlayData.trade = [{ from:{x,y}|[x,y], to:{x,y}|[x,y], via?:[{x,y}], label? }]
  // (или уже готовая палитра в виде дуг) — рисуем пунктирные дуги поверх заливки, под подписями.
  // Виды линий (п. 80): trade — торговые пути (пунктир, золото), migration — стрелки миграций
  // (точечная оранжевая), expedition — морские экспедиции (штрих-пунктир, голубая), dynasty — династические
  // браки (тонкая розовая линия с ромбом-союзом посередине). Данные: overlayData.trade (или routes) —
  // массив { from, to, kind?, color?, bend?, via?, label? }; from/to — {x,y} или [x,y] в мировых координатах.
  // Дополнительно можно задать overlayData.migrations / expeditions / marriages — массивы того же вида.
  _drawTradeOverlay(ctx, zoom) {
    const d = this.overlayData || {};
    const base = [];
    if (Array.isArray(d.trade)) base.push(...d.trade);
    if (Array.isArray(d.routes)) base.push(...d.routes);
    if (Array.isArray(d.migrations)) for (const r of d.migrations) if (r) base.push({ kind: 'migration', ...r });
    if (Array.isArray(d.expeditions)) for (const r of d.expeditions) if (r) base.push({ kind: 'expedition', ...r });
    if (Array.isArray(d.marriages)) for (const r of d.marriages) if (r) base.push({ kind: 'dynasty', ...r });
    if (!base.length) return;
    const pt = (q) => (Array.isArray(q) ? { x: q[0], y: q[1] } : q);
    const STYLES = {
      trade: { color: 'rgba(255, 214, 130, 0.85)', dash: [7, 5], lw: 1.7, arrow: true },
      migration: { color: 'rgba(255, 160, 90, 0.92)', dash: [2, 6], lw: 2.2, arrow: true },
      expedition: { color: 'rgba(110, 200, 255, 0.92)', dash: [10, 4, 2, 4], lw: 1.9, arrow: true },
      dynasty: { color: 'rgba(240, 150, 200, 0.92)', dash: [], lw: 1.6, arrow: false, diamond: true },
    };
    ctx.save();
    ctx.lineCap = 'round';
    let idx = 0;
    for (const r of base) {
      if (!r) continue;
      const kind = STYLES[r.kind] ? r.kind : 'trade';
      const st = STYLES[kind];
      const col = r.color || st.color;
      const a = pt(r.from || r.a || r.start), b = pt(r.to || r.b || r.end);
      if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(b.x) || !Number.isFinite(a.y) || !Number.isFinite(b.y)) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) continue;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const defBend = kind === 'expedition' ? Math.min(0.3, 110 / Math.max(80, dist)) : Math.min(0.22, 60 / Math.max(60, dist));
      const bend = r.bend != null ? r.bend : defBend * (idx % 2 ? -1 : 1);
      const cx = mx - dy * bend, cy = my + dx * bend;
      ctx.strokeStyle = col;
      ctx.lineWidth = (st.lw + (r.width || 0)) / zoom;
      if (st.dash.length) ctx.setLineDash(st.dash.map((v) => v / zoom)); else ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(cx, cy, b.x, b.y);
      ctx.stroke();
      if (st.arrow) {
        // стрелка на конце дуги
        const t = 0.92;
        const ex = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * cx + t * t * b.x;
        const ey = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * cy + t * t * b.y;
        const ang = Math.atan2(b.y - ey, b.x - ex);
        const ah = Math.max(4.5, 7.5 / zoom);
        ctx.setLineDash([]);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - ah * Math.cos(ang - 0.42), b.y - ah * Math.sin(ang - 0.42));
        ctx.lineTo(b.x - ah * Math.cos(ang + 0.42), b.y - ah * Math.sin(ang + 0.42));
        ctx.closePath();
        ctx.fill();
      } else if (st.diamond) {
        // династический брак: ромб-союз в середине дуги
        const t = 0.5;
        const px = (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * cx + t * t * b.x;
        const py = (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * cy + t * t * b.y;
        const r0 = Math.max(3.5, 6 / zoom);
        ctx.setLineDash([]);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(px, py - r0); ctx.lineTo(px + r0, py); ctx.lineTo(px, py + r0); ctx.lineTo(px - r0, py);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(20, 12, 24, 0.7)'; ctx.lineWidth = 1 / zoom; ctx.stroke();
      }
      idx++;
    }
    ctx.restore();
  }

  // Чудеса и столицы (задача 17): компактные экранные маркеры.
  // Список строится из мира (world.wonders + nation.capital); overlayData.wonders — запасной вариант для внешних данных.
  _collectWonderList() {
    const w = this.world;
    const list = [];
    const defs = (BALANCE.wonders && BALANCE.wonders.list) || [];
    const byId = new Map(defs.map(d => [d.id, d]));
    const worldWonders = Array.isArray(w && w.wonders) ? w.wonders : null;
    if (worldWonders) {
      // мир хранит чудеса (в т.ч. пустой список) — он источник истины; overlayData.wonders нужен лишь без world.wonders
      for (const q of worldWonders) {
        if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
        const def = byId.get(q.wonderId) || null;
        const n = w.nations ? w.nations[q.nationId] : null;
        list.push({
          x: q.x, y: q.y, kind: 'wonder',
          key: 'w:' + (q.wonderId || q.id),
          wonderId: q.wonderId || null,
          name: (def && def.ru) || q.ru || 'Чудо',
          art: (def && def.art) || 'palace',
          desc: (def && def.desc) || '',
          nationId: q.nationId ?? null,
          owner: n ? (n.name || '') : '',
          icon: q.icon || (def && def.icon) || '',
          color: '#f2c96b',
        });
      }
    } else {
      const d = this.overlayData && this.overlayData.wonders;
      if (Array.isArray(d)) for (const q of d) {
        if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
        const def = (q.wonderId && byId.get(q.wonderId)) || defs.find(x => x.ru === q.name) || null;
        list.push({
          x: q.x, y: q.y, kind: 'wonder',
          key: 'w:' + (q.wonderId || q.id || q.name || 'wonder'),
          wonderId: q.wonderId || (def && def.id) || null,
          name: q.name || (def && def.ru) || 'Чудо',
          art: q.art || (def && def.art) || 'palace',
          desc: q.desc || (def && def.desc) || '',
          nationId: q.nationId ?? null, owner: q.owner || '', icon: q.icon || '', color: '#f2c96b',
        });
      }
    }
    // столицы наций
    for (const n of Object.values((w && w.nations) || {})) {
      const cap = n && n.capital;
      if (!cap) continue;
      const x = Array.isArray(cap) ? cap[0] : cap.x, y = Array.isArray(cap) ? cap[1] : cap.y;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      list.push({ x, y, kind: 'capital', key: 'c:' + n.id, name: n.name || 'Столица', nationId: n.id ?? null, owner: n.name || '', color: n.color });
    }
    return list;
  }

  // Чудо под экранной точкой (sx, sy): hit-зона = видимому маркеру (BALANCE.wonders.marker.hitRadius).
  // Работает только при включённом оверлее «Чудеса и столицы».
  wonderAtScreen(sx, sy) {
    if (!this.overlays || !this.overlays.wonders) return null;
    const list = this._wonderList;
    if (!Array.isArray(list) || !list.length) return null;
    const hit = (BALANCE.wonders.marker && BALANCE.wonders.marker.hitRadius) || 15;
    const r2 = hit * hit;
    let best = null, bestD = Infinity;
    for (const q of list) {
      if (!q || q.kind !== 'wonder') continue;
      const p = this.worldToScreen(q.x, q.y);
      if (p.x < -hit || p.y < -hit || p.x > this.viewW + hit || p.y > this.viewH + hit) continue;
      const dx = sx - p.x, dy = sy - p.y, d = dx * dx + dy * dy;
      if (d <= r2 && d < bestD) { bestD = d; best = q; }
    }
    return best;
  }

  // Экранно-постоянный размер маркера чуда (CSS-px): слегка растёт с зумом в пределах sizeMin..sizeMax.
  _wonderMarkerSize(zoom) {
    const m = BALANCE.wonders.marker || {};
    const min = m.sizeMin || 26, max = m.sizeMax || 28;
    return clamp(25 + zoom * 0.8, min, max);
  }

  // Отрисовка оверлея «Чудеса и столицы» в экранных координатах (вызывается из _drawIconsAndLabels).
  _drawWondersScreen(ctx) {
    const list = this._collectWonderList();
    this._wonderList = list;
    if (!list.length) return;
    const zoom = this.cam.zoom;
    const size = this._wonderMarkerSize(zoom);
    this._wonderSize = size;
    const capR = clamp(7 + zoom * 0.6, 8.5, 10);
    const pad = 24;
    // сначала столицы (под чудесами), затем чудеса
    for (const q of list) {
      if (q.kind !== 'capital') continue;
      const p = this.worldToScreen(q.x, q.y);
      if (p.x < -pad || p.y < -pad || p.x > this.viewW + pad || p.y > this.viewH + pad) continue;
      const hovered = this._hoverWonderId === q.key;
      const r = hovered ? capR + 1.5 : capR;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = 'rgba(8,16,24,0.55)';
      ctx.beginPath(); ctx.arc(0, 0, r * 1.35, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = q.color || '#ffe08a';
      ctx.strokeStyle = 'rgba(10, 14, 24, 0.88)';
      ctx.lineWidth = 1.6;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const rad = k % 2 === 0 ? r : r * 0.45;
        const a = -Math.PI / 2 + k * Math.PI / 5;
        const px = Math.cos(a) * rad, py = Math.sin(a) * rad;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    for (const q of list) {
      if (q.kind !== 'wonder') continue;
      const p = this.worldToScreen(q.x, q.y);
      if (p.x < -pad - size || p.y < -pad - size || p.x > this.viewW + pad + size || p.y > this.viewH + pad + size) continue;
      drawWonderIcon(ctx, p.x, p.y, size, q.art, { hover: this._hoverWonderId === q.key });
    }
  }

  // Компактная карточка-подсказка о чуде (клик по маркеру): рисуется в экранных координатах рядом с маркером.
  _drawWonderTip(ctx) {
    const tip = this._wonderTip;
    if (!tip) return;
    if (tip.until && Date.now() > tip.until) { this._wonderTip = null; return; }
    const q = (this._wonderList || []).find(x => x && x.key === tip.key && x.kind === 'wonder');
    if (!q) { this._wonderTip = null; return; }
    const p = this.worldToScreen(q.x, q.y);
    if (p.x < -60 || p.y < -60 || p.x > this.viewW + 60 || p.y > this.viewH + 60) return;
    const pad = 10;
    const titleFont = '700 13px Inter, "Segoe UI", Roboto, Arial, sans-serif';
    const ownerFont = '600 11px Inter, "Segoe UI", Roboto, Arial, sans-serif';
    const descFont = '12px Inter, "Segoe UI", Roboto, Arial, sans-serif';
    const maxTextW = 236;
    ctx.save();
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.font = titleFont;
    const tw = ctx.measureText(tip.title || '').width;
    ctx.font = ownerFont;
    const ow = ctx.measureText(tip.owner || '').width;
    ctx.font = descFont;
    const lines = [];
    for (const para of String(tip.desc || '').split('\n')) {
      let cur = '';
      for (const word of para.split(/\s+/)) {
        if (!word) continue;
        const test = cur ? cur + ' ' + word : word;
        if (cur && ctx.measureText(test).width > maxTextW) { lines.push(cur); cur = word; } else cur = test;
      }
      if (cur) lines.push(cur);
    }
    let dw = 0;
    for (const l of lines) dw = Math.max(dw, ctx.measureText(l).width);
    const w = Math.min(maxTextW + pad * 2, Math.ceil(Math.max(tw, ow, dw, 120)) + pad * 2);
    const lineH = 16, titleH = 18, ownerH = tip.owner ? 15 : 0;
    const h = pad + titleH + ownerH + 4 + Math.max(1, lines.length) * lineH + pad - 3;
    const half = (this._wonderSize || 26) / 2;
    let x = p.x + half + 12;
    if (x + w > this.viewW - 8) x = p.x - half - 12 - w;
    x = clamp(x, 8, Math.max(8, this.viewW - w - 8));
    const y = clamp(p.y - h / 2, 8, Math.max(8, this.viewH - h - 8));
    const rr = (rx, ry, rw, rh, r) => {
      ctx.beginPath();
      ctx.moveTo(rx + r, ry);
      ctx.arcTo(rx + rw, ry, rx + rw, ry + rh, r);
      ctx.arcTo(rx + rw, ry + rh, rx, ry + rh, r);
      ctx.arcTo(rx, ry + rh, rx, ry, r);
      ctx.arcTo(rx, ry, rx + rw, ry, r);
      ctx.closePath();
    };
    // соединительная линия от маркера к карточке
    const right = x > p.x;
    ctx.strokeStyle = 'rgba(240,204,116,0.85)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(p.x + (right ? half * 0.6 : -half * 0.6), p.y);
    ctx.lineTo(right ? x : x + w, clamp(p.y, y + 12, y + h - 12));
    ctx.stroke();
    ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
    rr(x, y, w, h, 8); ctx.fillStyle = 'rgba(9,24,31,0.95)'; ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    rr(x, y, w, h, 8); ctx.strokeStyle = '#e3bd68'; ctx.lineWidth = 1.4; ctx.stroke();
    let ty = y + pad;
    ctx.fillStyle = '#ffe4a3'; ctx.font = titleFont; ctx.fillText(tip.title || '', x + pad, ty); ty += titleH;
    if (tip.owner) { ctx.fillStyle = '#a9cdd4'; ctx.font = ownerFont; ctx.fillText(tip.owner, x + pad, ty); ty += ownerH; }
    ty += 4;
    ctx.fillStyle = '#eef4ee'; ctx.font = descFont;
    for (const l of lines) { ctx.fillText(l, x + pad, ty); ty += lineH; }
    ctx.restore();
  }

  // Очаги болезней: overlayData.disease = [{ x, y, radius, intensity? }] — пульсирующие фиолетовые ореолы.
  _drawDiseaseOverlay(ctx, zoom, ts) {
    const list = this.overlayData && this.overlayData.disease;
    if (!Array.isArray(list) || !list.length) return;
    const t = (ts || 0) / 1000;
    for (const q of list) {
      if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
      const rad = Math.max(8, +q.radius || 28);
      const pulse = 0.82 + 0.18 * Math.sin(t * 2.2 + q.x * 0.01);
      const inten = Math.max(0.15, Math.min(1, q.intensity != null ? q.intensity : 0.7));
      const g = ctx.createRadialGradient(q.x, q.y, rad * 0.1, q.x, q.y, rad * pulse);
      g.addColorStop(0, `rgba(150, 70, 190, ${(0.42 * inten).toFixed(3)})`);
      g.addColorStop(0.6, `rgba(120, 50, 160, ${(0.26 * inten).toFixed(3)})`);
      g.addColorStop(1, 'rgba(120, 50, 160, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(q.x, q.y, rad * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(214, 160, 240, ${(0.6 * inten).toFixed(3)})`;
      ctx.lineWidth = 1.4 / zoom;
      ctx.setLineDash([3 / zoom, 3 / zoom]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  // ============================================================ Анимации событий (п. 78)
  // addEventFx(type, x, y, opts): type = 'found' (чернильная клякса), 'crack' (трещина/раскол),
  // 'union' (слияние цветов), 'religion' (волна), 'disaster' (тряска + вспышка), 'age' (свечение).
  // Уважает prefers-reduced-motion и settings.video.eventFx === false. В экспорт не попадает.
  addEventFx(type, x, y, opts = {}) {
    if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    const st = this.settings;
    if (st && st.video && st.video.eventFx === false) return null;
    const w = this.world;
    if (!w) return null;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    // длительность по типу события
    const dur = { found: 900, crack: 850, union: 1100, religion: 1200, disaster: 1100, age: 1400 }[type] || 800;
    const fx = { type, x: Number.isFinite(x) ? x : w.width / 2, y: Number.isFinite(y) ? y : w.height / 2, t0: now, dur, color: opts.color || null, color2: opts.color2 || null, r: opts.radius || null };
    this._fx.push(fx);
    if (this._fx.length > 12) this._fx.splice(0, this._fx.length - 12);
    // камера-режиссёр (п. 89): при важном событии плавно навести камеру и вернуться
    if (this.directorEnabled && (type === 'age' || type === 'union' || type === 'disaster' || type === 'found')) {
      this._directorFocus(fx);
    }
    const animate = () => this.requestRender();
    if (typeof raf !== 'undefined') raf(animate); else animate();
    return fx;
  }

  // Камера-режиссёр (п. 89): навестись на точку события (если она вне экрана или событие важное) и через ~2.2 с вернуться.
  _directorFocus(fx) {
    if (this._exporting || this._director) return;
    const w = this.world;
    const save = { x: this.cam.x, y: this.cam.y, zoom: this.cam.zoom };
    const p = this.worldToScreen(fx.x, fx.y);
    const margin = 120;
    const visible = p.x > margin && p.y > margin && p.x < this.viewW - margin && p.y < this.viewH - margin;
    if (visible) return; // событие и так на экране — не дёргаем камеру
    const zTarget = Math.max(this.cam.zoom, Math.min(this.maxZoom, Math.max(this.minZoom * 1.1, 1.1)));
    this._director = { save, until: (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 2400, active: false };
    this.flyToPoint(fx.x, fx.y, { zoom: zTarget, duration: 650 });
  }

  _stepDirector(now) {
    const d = this._director;
    if (!d) return;
    if (!d.active) {
      if (!this._camAnim) d.active = true; // долетели — ждём паузу
      return;
    }
    if (now >= d.until && !this._camAnim) {
      const s = d.save;
      this._director = null;
      this._startCameraAnim(this._clampedPos(s.x, s.y, s.zoom), 650);
    }
  }

  _drawFx(ctx, vw, vh, ts) {
    if (!this._fx || !this._fx.length) return;
    const w = this.world;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const zoom = this.cam.zoom;
    // world→screen
    const toS = (x, y) => ({ x: (x - this.cam.x) * zoom + vw / 2, y: (y - this.cam.y) * zoom + vh / 2 });
    ctx.save();
    for (let i = this._fx.length - 1; i >= 0; i--) {
      const f = this._fx[i];
      const t = (now - f.t0) / f.dur;
      if (t >= 1) { this._fx.splice(i, 1); continue; }
      if (t < 0) continue;
      const e = 1 - Math.pow(1 - t, 2); // ease-out
      const p = toS(f.x, f.y);
      if (f.type === 'found') {
        // чернильная клякса при основании нации: расползающееся пятно цвета нации с мягким краем
        const rad = (18 + 46 * e) * Math.max(0.7, Math.min(2.2, zoom * 0.9));
        const a = (1 - t) * 0.55;
        const col = f.color || '#5ad18a';
        const g = ctx.createRadialGradient(p.x, p.y, rad * 0.15, p.x, p.y, rad);
        g.addColorStop(0, withAlpha(col, a)); g.addColorStop(0.7, withAlpha(col, a * 0.6)); g.addColorStop(1, withAlpha(col, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = withAlpha(col, a * 1.1); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, rad * 0.72, 0, Math.PI * 2); ctx.stroke();
      } else if (f.type === 'religion') {
        // расходящаяся волна при основании религии
        const col = f.color || '#e6d18a';
        for (let k = 0; k < 2; k++) {
          const tt = e - k * 0.18;
          if (tt <= 0) continue;
          const rad = (12 + 80 * tt) * Math.max(0.7, Math.min(2.2, zoom * 0.9));
          ctx.strokeStyle = withAlpha(col, (1 - t) * 0.7 * (1 - k * 0.35));
          ctx.lineWidth = 3 * (1 - t * 0.5);
          ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.stroke();
        }
      } else if (f.type === 'union') {
        // слияние цветов: два круга сходятся и сливаются
        const c1 = f.color || '#e05a5a', c2 = f.color2 || '#5a9fe0';
        const d = (34 * (1 - e)) * Math.max(0.7, Math.min(2, zoom * 0.9));
        const rad = 20 * Math.max(0.8, Math.min(2, zoom * 0.9));
        const a = (1 - t) * 0.6;
        for (const [dx, col] of [[-d, c1], [d, c2]]) {
          const g = ctx.createRadialGradient(p.x + dx, p.y, rad * 0.2, p.x + dx, p.y, rad);
          g.addColorStop(0, withAlpha(col, a)); g.addColorStop(1, withAlpha(col, 0));
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x + dx, p.y, rad, 0, Math.PI * 2); ctx.fill();
        }
        ctx.strokeStyle = withAlpha('#ffe6a0', a * 0.9); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(p.x, p.y, rad * (0.7 + e * 0.7), 0, Math.PI * 2); ctx.stroke();
      } else if (f.type === 'crack') {
        // трещина по границе при расколе: ломаная с расхождением
        const len = (30 + 46 * e) * Math.max(0.7, Math.min(2, zoom * 0.9));
        ctx.strokeStyle = withAlpha('#ffb070', (1 - t) * 0.9);
        ctx.lineWidth = 2.4 * (1 - t * 0.4);
        ctx.lineJoin = 'miter';
        ctx.beginPath();
        const segs = 6;
        for (let k = 0; k <= segs; k++) {
          const yy = p.y - len / 2 + (len * k) / segs;
          const xx = p.x + Math.sin(k * 2.3 + f.x * 0.01) * 7 * (0.4 + e);
          if (k === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
        }
        ctx.stroke();
        ctx.strokeStyle = withAlpha('#20140c', (1 - t) * 0.5); ctx.lineWidth = 1;
        ctx.stroke();
      } else if (f.type === 'disaster') {
        // катастрофа: тёмно-красная вспышка-удар и короткая тряска карты
        const shake = (1 - e) * 7 * Math.sin(t * 40);
        ctx.translate(shake, shake * 0.6);
        const rad = (20 + 64 * e) * Math.max(0.7, Math.min(2, zoom * 0.9));
        const a = (1 - t) * 0.5;
        const g = ctx.createRadialGradient(p.x, p.y, rad * 0.1, p.x, p.y, rad);
        g.addColorStop(0, `rgba(255, 90, 60, ${a})`); g.addColorStop(0.6, `rgba(200, 40, 30, ${a * 0.5})`); g.addColorStop(1, 'rgba(120, 20, 20, 0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.fill();
      } else if (f.type === 'age') {
        // свечение эпохи: тёплый золотой ореол и расходящееся кольцо
        const a = (1 - t) * 0.45;
        const rad = (50 + 150 * e);
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
        g.addColorStop(0, `rgba(255, 226, 150, ${a})`); g.addColorStop(1, 'rgba(255, 226, 150, 0)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, vw, vh);
        ctx.strokeStyle = withAlpha(f.color || '#ffe29a', (1 - t) * 0.6); ctx.lineWidth = 3 * (1 - t * 0.5);
        ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();
    if (this._fx.length) this._dirty = true;
  }

  // Мягкий оттенок «времени суток» по ходу партии (п. 88). Период — 24 хода: утро → день → вечер → ночь.
  // Включение: settings.mechanics.dayNight === true (или settings.video.dayNight === true). По умолчанию выключено.
  _drawDayNight(ctx, vw, vh) {
    const st = this.settings;
    if (!st) return;
    const on = st.mechanics && st.mechanics.dayNight === true || (st.video && st.video.dayNight === true);
    if (!on) return;
    const turn = (this.world && this.world.turnNumber) || 1;
    const phase = ((turn - 1) % 24) / 24; // 0 = рассвет, 0.25 = полдень, 0.5 = закат, 0.75 = полночь
    const wave = Math.cos(phase * Math.PI * 2); // 1 в полдень, -1 в полночь
    const night = Math.max(0, -wave);             // 0..1
    const dawn = Math.max(0, Math.sin(phase * Math.PI * 2)); // тёплый отсвет утром/вечером
    ctx.save();
    if (night > 0.01) {
      ctx.fillStyle = `rgba(12, 22, 58, ${(night * 0.20).toFixed(3)})`;
      ctx.fillRect(0, 0, vw, vh);
    }
    if (dawn > 0.01) {
      const g = ctx.createLinearGradient(0, 0, vw, vh);
      g.addColorStop(0, `rgba(255, 170, 92, ${(dawn * 0.07).toFixed(3)})`);
      g.addColorStop(1, `rgba(160, 120, 200, ${(dawn * 0.05).toFixed(3)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, vw, vh);
    }
    ctx.restore();
  }

  _markOutline(marked) {
    const w = this.world;
    const gw = w.gridW, cw = w.cellW, ch = w.cellH;
    const set = new Set(marked);
    const path = new Path2D();
    const add = (x1, y1, x2, y2) => { path.moveTo(x1, y1); path.lineTo(x2, y2); };
    for (const idx of marked) {
      const gy = (idx / gw) | 0;
      const gx = idx - gy * gw;
      const x0 = gx * cw, x1 = (gx + 1) * cw, y0 = gy * ch, y1 = (gy + 1) * ch;
      if (!set.has(gy > 0 ? idx - gw : -1)) add(x0, y0, x1, y0);
      if (!set.has(gy < w.gridH - 1 ? idx + gw : -1)) add(x0, y1, x1, y1);
      if (!set.has(gx > 0 ? idx - 1 : -1)) add(x0, y0, x0, y1);
      if (!set.has(gx < gw - 1 ? idx + 1 : -1)) add(x1, y0, x1, y1);
    }
    return path;
  }

  _drawIconsAndLabels(ctx, ts) {
    const w = this.world;
    const st = this.settings;
    const zoom = this.cam.zoom;

    // --- Иконки фортов
    for (const f of w.forts) {
      const p = this.worldToScreen(f.x, f.y);
      if (p.x < -30 || p.y < -30 || p.x > this.viewW + 30 || p.y > this.viewH + 30) continue;
      const selected = this.mode === 'fort' && f.id === this._hoverFortId;
      drawFortIcon(ctx, p.x, p.y - 2, selected ? 11 : 9, f.nationId === w.selectedNationId ? '#ffd47a' : '#f0b24a');
    }

    // --- Маркеры (п. 86): иконка и цвет из данных маркера, размер растёт с масштабом
    const markerBaseR = clamp(6.5 + zoom * 2.4, 8, 15);
    for (const m of w.markers) {
      const p = this.worldToScreen(m.x, m.y);
      if (p.x < -30 || p.y < -30 || p.x > this.viewW + 30 || p.y > this.viewH + 30) continue;
      drawMarkerIcon(ctx, p.x, p.y, m.id === this._hoverMarkerId ? markerBaseR + 2 : markerBaseR, m.icon || '★', m.color || '#f3c969');
    }

    // --- Призрак размещения (форт/маркер) — не в экспорте
    if (this._exporting) {
      // nothing
    } else if (this.ghost && this.ghost.type === 'fort') {
      const p = this.worldToScreen(this.ghost.wx, this.ghost.wy);
      ctx.globalAlpha = 0.72;
      drawFortIcon(ctx, p.x, p.y - 2, 9, '#ffd47a');
      ctx.globalAlpha = 1;
    } else if (this.ghost && this.ghost.type === 'marker') {
      const p = this.worldToScreen(this.ghost.wx, this.ghost.wy);
      ctx.globalAlpha = 0.72;
      drawMarkerIcon(ctx, p.x, p.y, markerBaseR, this.ghost.icon || '★', this.ghost.color || '#f3c969');
      ctx.globalAlpha = 1;
    }

    // --- Чудеса и столицы (задача 17): компактные экранные маркеры поверх карты
    if (this.overlays && this.overlays.wonders) this._drawWondersScreen(ctx);

    // --- Подписи зон биомов (оверлей «Биомы», п. 82) — под подписями наций
    if (!this._exporting) this._drawBiomeLabels(ctx);

    // --- Подписи (Name Overlay). В экспорте PNG имена наций показываются по opts.labels (переключатель имён не мешает атласу)
    const showNames = this._exporting ? this._exportLabels !== false : !!st.mechanics.nameOverlay;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';

    if (this.mode === 'fort') {
      // Названия фортов в Fort Mode
      this._drawSmallTagLabels(ctx, w.forts.map(f => ({ name: f.name, wx: f.x, wy: f.y, color: '#ffd9a0' })), 12, 10);
    } else if (showNames) {
      this._drawNationLabels(ctx);
    }

    // Подписи маркеров и фортов (переключатель showMarkerLabels).
    // В экспорте — все подписи; на экране при отдалении подписи маркеров скрываются (п. 86), фортов — остаются.
    if (this._exporting ? this._exportLabels !== false : st.mechanics.showMarkerLabels !== false) {
      const showMarkerTags = this._exporting || zoom >= 0.85;
      this._drawSmallTagLabels(ctx, [
        ...w.forts.map(f => ({ name: f.name, wx: f.x, wy: f.y, color: '#ffd9a0' })),
        ...(showMarkerTags ? w.markers.map(m => ({ name: m.name, wx: m.x, wy: m.y, color: '#d7e6ff' })) : []),
      ], 11.5, 12);
    }

    // --- Компактная карточка чуда (клик по маркеру; не в экспорте)
    if (!this._exporting && this._wonderTip) this._drawWonderTip(ctx);

    // --- Название нации под курсором / подсказка в углу не нужны: этим занимается контроллер
  }

  _drawSmallTagLabels(ctx, items, fontSize, yOffset) {
    const placed = [];
    ctx.font = `600 ${fontSize}px "Segoe UI", Roboto, Arial, sans-serif`;
    for (const it of items) {
      const p = this.worldToScreen(it.wx, it.wy);
      if (p.x < -20 || p.y < -20 || p.x > this.viewW + 60 || p.y > this.viewH + 30) continue;
      const text = it.name;
      const tw = ctx.measureText(text).width + 10;
      const th = fontSize + 5;
      const x = p.x - tw / 2, y = p.y + yOffset - th / 2;
      let overlap = false;
      for (const r of placed) {
        if (x < r.x + r.w && x + tw > r.x && y < r.y + r.h && y + th > r.y) { overlap = true; break; }
      }
      if (overlap) continue;
      placed.push({ x, y, w: tw, h: th });
      ctx.fillStyle = 'rgba(10, 15, 28, 0.72)';
      this._roundRect(ctx, x, y, tw, th, 5);
      ctx.fill();
      ctx.fillStyle = it.color || '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, p.x, p.y + yOffset + 0.5);
    }
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  _drawNationLabels(ctx) {
    const zoom = this.cam.zoom;
    const { minFont, maxFont } = BALANCE.labels;
    const placed = [];
    const labels = this._labels;
    const zoomFactor = clamp(zoom, 0.75, 1.4);
    for (const lb of labels) {
      const p = this.worldToScreen(lb.wx, lb.wy);
      if (p.x < -80 || p.y < -40 || p.x > this.viewW + 80 || p.y > this.viewH + 40) continue;
      const radiusScreen = lb.radiusWorld * zoom;
      if (radiusScreen < 5) continue;
      let fontWorld = clamp(minFont, lb.radiusWorld * 0.72, maxFont);
      let font = clamp(9.5, fontWorld * zoomFactor, maxFont * 1.15);
      // допустимая ширина/высота
      const maxW = Math.max(46, radiusScreen * 1.9 + 30);
      const words = lb.name.split(/\s+/).filter(Boolean);
      const twoLines = words.length > 1 && radiusScreen * 2 < ctx.measureText(lb.name).width;
      let lines = twoLines ? this._splitLines(ctx, words, font, maxW) : [lb.name];
      // подгоняем шрифт под ширину
      ctx.font = `700 ${font}px "Segoe UI", Roboto, Arial, sans-serif`;
      let width = Math.max(...lines.map(l => ctx.measureText(l).width));
      if (width > maxW) {
        font *= Math.max(0.55, maxW / width);
        if (font < 8.5) continue;
        ctx.font = `700 ${font}px "Segoe UI", Roboto, Arial, sans-serif`;
        width = Math.max(...lines.map(l => ctx.measureText(l).width));
      }
      // если двух строк мало и всё ещё шире — пробуем разбить на две
      if (lines.length === 1 && words.length > 1 && width > maxW * 0.95) {
        lines = this._splitLines(ctx, words, font, maxW);
        width = Math.max(...lines.map(l => ctx.measureText(l).width));
      }
      const lineH = font * 1.06;
      const totalH = lineH * lines.length;
      const yurtSize = lb.isTribe ? font * 0.42 : 0;
      const extraW = yurtSize * 2.1;
      const boxW = width + extraW;
      let placedOk = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        const x = p.x - boxW / 2, y = p.y - totalH / 2;
        let overlap = false;
        for (const r of placed) {
          if (x < r.x + r.w + 4 && x + boxW > r.x - 4 && y < r.y + r.h + 2 && y + totalH > r.y - 2) { overlap = true; break; }
        }
        if (!overlap) {
          placed.push({ x, y, w: boxW, h: totalH });
          placedOk = true;
          break;
        }
        // вторая попытка — уменьшить шрифт
        font *= 0.8;
        if (font < 8.5) break;
        ctx.font = `700 ${font}px "Segoe UI", Roboto, Arial, sans-serif`;
      }
      if (!placedOk) continue;
      const fpx = parseFloat(ctx.font.match(/(\d+(\.\d+)?)px/)?.[1] || String(font));
      // рисуем
      const textX = p.x + (lb.isTribe ? yurtSize * 0.75 : 0);
      ctx.font = `700 ${fpx}px "Segoe UI", Roboto, Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(8, 12, 22, 0.82)';
      ctx.lineWidth = Math.max(2.2, fpx * 0.22);
      ctx.strokeText(lb.name, textX, p.y);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(lb.name, textX, p.y);
      if (lb.isTribe) {
        const tx = p.x - width / 2 - yurtSize * 0.35;
        drawYurt(ctx, tx, p.y, yurtSize, '#ffffff', '#0b2429');
      }
      if (lb.kind === 'faith' || lb.kind === 'origin') {
        // цветная точка под именем не нужна — цвет уже виден на территории
      }
    }
  }

  _splitLines(ctx, words, font, maxW) {
    ctx.font = `700 ${font}px "Segoe UI", Roboto, Arial, sans-serif`;
    let best = [words.join(' ')];
    for (let cut = 1; cut < words.length; cut++) {
      const l1 = words.slice(0, cut).join(' ');
      const l2 = words.slice(cut).join(' ');
      const w = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width);
      const cur = Math.max(...best.map(l => ctx.measureText(l).width));
      if (w < cur) best = [l1, l2];
    }
    return best;
  }

  // ============================================================ PNG-экспорт (п. 83)
  // Легенда карты: строки { name, color, count, isTribe } и общее число занятых клеток.
  // В политическом режиме — по нациям, в религиях/происхождениях — по названиям (объединённо).
  _exportLegend() {
    const w = this.world;
    const mode = this.mode;
    const counts = new Map();
    let total = 0;
    for (let i = 0; i < w.owner.length; i++) {
      const o = w.owner[i];
      if (!o || !w.biomes[i]) continue;
      counts.set(o, (counts.get(o) || 0) + 1);
      total++;
    }
    const merged = new Map();
    for (const [id, count] of counts) {
      const n = w.nations[id];
      if (!n) continue;
      let name = n.name, color = n.color, isTribe = !!n.isTribe;
      if (mode === 'origin') {
        const o = w.origins ? w.origins[n.originId] : null;
        name = o ? o.name : '—'; color = o ? o.color : '#8c92a0'; isTribe = false;
      } else if (mode === 'faith') {
        const f = n.faithId && w.faiths ? w.faiths[n.faithId] : null;
        name = f ? f.name : 'Без веры'; color = f ? f.color : '#7e8698'; isTribe = false;
      } else if (mode === 'fort') {
        color = '#f0b24a';
      }
      const key = (mode === 'political' || mode === 'fort') ? 'n' + id : name;
      const cur = merged.get(key);
      if (cur) cur.count += count;
      else merged.set(key, { name, color, count, isTribe });
    }
    const rows = [...merged.values()].sort((a, b) => b.count - a.count);
    return { rows, total };
  }

  // Отрисовка всего мира/текущего вида в offscreen-канвас с временной подменой состояния рендерера.
  // Возвращает канвас карты (логический размер mapW×mapH, пиксели × scale).
  _renderForExport(mapW, mapH, scale, scope, withLabels = true) {
    const w = this.world;
    const mapCanvas = document.createElement('canvas');
    mapCanvas.width = Math.max(1, Math.round(mapW * scale));
    mapCanvas.height = Math.max(1, Math.round(mapH * scale));
    const mapCtx = mapCanvas.getContext('2d', { alpha: false });
    const saved = {
      canvas: this.canvas, ctx: this.ctx, viewW: this.viewW, viewH: this.viewH, dpr: this.dpr,
      camX: this.cam.x, camY: this.cam.y, camZoom: this.cam.zoom,
      bgGrad: this._bgGrad, fastDeadline: this._fastDeadline, lowDetail: this._lowDetail,
      hoverNationId: this.hoverNationId, hoverFortId: this._hoverFortId, hoverMarkerId: this._hoverMarkerId,
      hoverWonderId: this._hoverWonderId, wonderTip: this._wonderTip,
      exporting: this._exporting, exportLabels: this._exportLabels,
    };
    try {
      this.canvas = mapCanvas;
      this.ctx = mapCtx;
      this.viewW = mapW;
      this.viewH = mapH;
      this.dpr = scale;
      if (scope === 'world') {
        // весь мир целиком, с небольшим полем под тень/рамку
        const z = Math.min(mapW / w.width, mapH / w.height) * 0.985;
        this.cam.x = w.width / 2;
        this.cam.y = w.height / 2;
        this.cam.zoom = z;
      } else {
        // текущий вид: та же область мира, что видна на экране (кадрируем по канвасу листа)
        const vw = Math.max(1, saved.viewW);
        this.cam.zoom = saved.camZoom * (mapW / vw);
      }
      this._bgGrad = null;
      this._fastDeadline = 0;
      this._lowDetail = false;
      this.hoverNationId = null;
      this._hoverFortId = null;
      this._hoverMarkerId = null;
      this._hoverWonderId = null;
      this._wonderTip = null;
      this._exporting = true;
      this._exportLabels = withLabels;
      // Актуальные слои: подложка, территории, границы, подписи (как в обычном кадре, но синхронно).
      if (this._hasPolygons && !this._baseCanvas && !this._baseStage) this._basePart1();
      if (this._baseStage) this._buildBaseFinish();
      this._baseDirty = false;
      if (this._terrDirty || !this._fillPaths || !this._fillPaths.size) this._rebuildTerritory();
      if (this._bordersDirty) this._recomputeBorders();
      this._recomputeLabels();
      this.render(0);
    } finally {
      this.canvas = saved.canvas;
      this.ctx = saved.ctx;
      this.viewW = saved.viewW;
      this.viewH = saved.viewH;
      this.dpr = saved.dpr;
      this.cam.x = saved.camX;
      this.cam.y = saved.camY;
      this.cam.zoom = saved.camZoom;
      this._bgGrad = saved.bgGrad;
      this._fastDeadline = saved.fastDeadline;
      this._lowDetail = saved.lowDetail;
      this.hoverNationId = saved.hoverNationId;
      this._hoverFortId = saved.hoverFortId;
      this._hoverMarkerId = saved.hoverMarkerId;
      this._hoverWonderId = saved.hoverWonderId;
      this._wonderTip = saved.wonderTip;
      this._exporting = saved.exporting;
      this._exportLabels = saved.exportLabels;
    }
    return mapCanvas;
  }

  // Полноценный «лист атласа»: заголовок (карта, ход, эпоха), карта, легенда, подвал.
  // opts: { scope: 'world'|'view', scale: 2|3, legend: true, labels: true, title, turnLabel, epochLabel }
  // Возвращает { canvas, width, height, filename, scale, scope } — сам синхронный, без скачивания.
  exportPng(opts = {}) {
    const w = this.world;
    if (!w || typeof document === 'undefined') return null;
    const scope = opts.scope === 'view' ? 'view' : 'world';
    const withLegend = opts.legend !== false;
    let scale = clamp(Number(opts.scale) || 2, 1, 4);
    const modeNames = { political: 'Политическая карта', origin: 'Карта происхождений', faith: 'Карта религий', fort: 'Карта фортов' };
    const epochInfo = w.epoch && BALANCE.ages ? BALANCE.ages[w.epoch] : null;
    // Название карты для листа: русское из индекса карт (если есть), иначе mapTitle мира.
    let ruTitle = '';
    try {
      const rec = (MAP_INDEX || []).find((m) => m && m.id === w.mapId);
      if (rec && rec.titleRu) ruTitle = rec.titleRu;
    } catch { /* ignore */ }
    const mapTitle = opts.title || ruTitle || w.mapTitle || w.mapId || 'Мир';
    const turnLabel = opts.turnLabel || `Ход ${w.turnNumber || 1}`;
    const epochLabel = opts.epochLabel != null ? opts.epochLabel : (epochInfo ? epochInfo.name : '');
    const subtitle = epochLabel ? `${turnLabel} · ${epochLabel}` : turnLabel;
    // --- геометрия листа (логические px; итоговые пиксели = × scale)
    const P = 44, HEADER = 112, FOOT = 48, GAP = 32, LEGEND_W = 400, MAX_MAP_W = 1200, MAX_MAP_H = 900;
    const aspect = scope === 'view'
      ? (Math.max(1, this.viewW) / Math.max(1, this.viewH))
      : (w.width / Math.max(1, w.height));
    let mapW = MAX_MAP_W, mapH = mapW / aspect;
    if (mapH > MAX_MAP_H) { mapH = MAX_MAP_H; mapW = mapH * aspect; }
    mapW = Math.round(mapW); mapH = Math.round(mapH);
    const sheetW = Math.round(P * 2 + mapW + (withLegend ? GAP + LEGEND_W : 0));
    const sheetH = Math.round(P * 2 + HEADER + mapH + FOOT);
    // ограничение общего числа пикселей (память на слабых устройствах / мобильных)
    const MAX_PX = 36e6;
    if (sheetW * sheetH * scale * scale > MAX_PX) {
      scale = Math.max(1, Math.floor(Math.sqrt(MAX_PX / (sheetW * sheetH)) * 4) / 4);
    }
    const mapCanvas = this._renderForExport(mapW, mapH, scale, scope, opts.labels !== false);

    const sheet = document.createElement('canvas');
    sheet.width = Math.max(1, Math.round(sheetW * scale));
    sheet.height = Math.max(1, Math.round(sheetH * scale));
    const sc = sheet.getContext('2d');
    sc.setTransform(scale, 0, 0, scale, 0, 0);
    sc.textBaseline = 'alphabetic';
    // фон листа — глубокий «атласный» градиент
    const bg = sc.createLinearGradient(0, 0, 0, sheetH);
    bg.addColorStop(0, '#0b2a32');
    bg.addColorStop(1, '#113a45');
    sc.fillStyle = bg;
    sc.fillRect(0, 0, sheetW, sheetH);
    // тонкая золотистая рамка листа
    sc.strokeStyle = 'rgba(214, 190, 130, 0.38)';
    sc.lineWidth = 2;
    sc.strokeRect(14, 14, sheetW - 28, sheetH - 28);

    // --- шапка: название карты, ход · эпоха слева; логотип и режим справа
    sc.textAlign = 'left';
    sc.fillStyle = '#f3e7c8';
    sc.font = '700 52px Georgia, "Times New Roman", serif';
    sc.fillText(String(mapTitle), P, P + 46);
    sc.font = '500 24px "Segoe UI", Roboto, Arial, sans-serif';
    sc.fillStyle = 'rgba(243, 231, 200, 0.80)';
    sc.fillText(subtitle, P, P + 86);
    sc.textAlign = 'right';
    sc.fillStyle = '#d9b76a';
    sc.font = '700 28px Georgia, "Times New Roman", serif';
    sc.fillText('World Soup', sheetW - P, P + 40);
    sc.fillStyle = 'rgba(243, 231, 200, 0.62)';
    sc.font = '500 20px "Segoe UI", Roboto, Arial, sans-serif';
    sc.fillText(modeNames[this.mode] || '', sheetW - P, P + 72);
    // разделительная линия под шапкой
    sc.strokeStyle = 'rgba(214, 190, 130, 0.28)';
    sc.lineWidth = 1;
    sc.beginPath();
    sc.moveTo(P, P + HEADER - 14);
    sc.lineTo(sheetW - P, P + HEADER - 14);
    sc.stroke();

    // --- карта в рамке с мягкой тенью
    const mapX = P, mapY = P + HEADER;
    sc.save();
    sc.shadowColor = 'rgba(0, 0, 0, 0.55)';
    sc.shadowBlur = 24;
    sc.shadowOffsetY = 8;
    sc.fillStyle = '#0b2a32';
    sc.fillRect(mapX, mapY, mapW, mapH);
    sc.restore();
    sc.imageSmoothingEnabled = true;
    sc.imageSmoothingQuality = 'high';
    sc.drawImage(mapCanvas, mapX, mapY, mapW, mapH);
    sc.strokeStyle = 'rgba(220, 232, 255, 0.38)';
    sc.lineWidth = 1.5;
    sc.strokeRect(mapX + 0.5, mapY + 0.5, mapW - 1, mapH - 1);

    // --- легенда наций (в режимах религий/происхождений — их список)
    if (withLegend) {
      const lx = mapX + mapW + GAP, ly = mapY, lw = LEGEND_W, lh = mapH;
      const legend = this._exportLegend();
      const rows = legend.rows;
      const headText = this.mode === 'origin' ? 'Происхождения' : this.mode === 'faith' ? 'Религии' : this.mode === 'fort' ? 'Государства у фортов' : 'Нации';
      sc.textAlign = 'left';
      sc.fillStyle = '#f3e7c8';
      sc.font = '700 26px Georgia, "Times New Roman", serif';
      sc.fillText(headText, lx, ly + 26);
      sc.strokeStyle = 'rgba(214, 190, 130, 0.28)';
      sc.lineWidth = 1;
      sc.beginPath();
      sc.moveTo(lx, ly + 42);
      sc.lineTo(lx + lw, ly + 42);
      sc.stroke();
      const top = ly + 54;
      if (!rows.length) {
        sc.fillStyle = 'rgba(243, 231, 200, 0.6)';
        sc.font = 'italic 500 19px Georgia, serif';
        sc.fillText('Пока никто не основал государство', lx, top + 22);
      } else {
        const rowH = 30;
        const cols = rows.length > 22 ? 2 : 1;
        const gapCols = 14;
        const colW = (lw - gapCols * (cols - 1)) / cols;
        const perCol = Math.max(1, Math.floor((lh - 58 - 12) / rowH));
        const capacity = perCol * cols;
        const shown = rows.length > capacity ? rows.slice(0, capacity - 1) : rows;
        const more = rows.length - shown.length;
        const total = Math.max(1, legend.total);
        for (let i = 0; i < shown.length; i++) {
          const r = shown[i];
          const col = Math.floor(i / perCol), row = i % perCol;
          const x = lx + col * (colW + gapCols);
          let y = top + row * rowH;
          // цветной образец с обводкой
          sc.fillStyle = r.color || '#8c92a0';
          this._roundRect(sc, x, y + 2, 20, 20, 4);
          sc.fill();
          sc.strokeStyle = 'rgba(10, 16, 28, 0.55)';
          sc.lineWidth = 1;
          sc.stroke();
          // название (с обрезкой по ширине колонки) + доля площади
          const share = `${Math.round(r.count / total * 100)}%`;
          sc.font = '500 18px "Segoe UI", Roboto, Arial, sans-serif';
          sc.textAlign = 'right';
          const shareW = sc.measureText(share).width;
          sc.fillStyle = 'rgba(243, 231, 200, 0.55)';
          sc.fillText(share, x + colW, y + 18);
          sc.textAlign = 'left';
          sc.fillStyle = '#f3e7c8';
          let name = String(r.name || '—');
          const maxNameW = colW - 30 - shareW - 8;
          if (sc.measureText(name).width > maxNameW) {
            while (name.length > 1 && sc.measureText(name + '…').width > maxNameW) name = name.slice(0, -1);
            name += '…';
          }
          sc.fillText(name, x + 28, y + 18);
        }
        if (more > 0) {
          const idx = shown.length;
          const col = Math.floor(idx / perCol), row = idx % perCol;
          sc.fillStyle = 'rgba(243, 231, 200, 0.6)';
          sc.font = 'italic 500 18px "Segoe UI", Roboto, Arial, sans-serif';
          sc.textAlign = 'left';
          sc.fillText(`… и ещё ${more}`, lx + col * (colW + gapCols) + 28, top + row * rowH + 18);
        }
      }
    }

    // --- подвал: подпись и дата
    const fy = P + HEADER + mapH + 30;
    sc.textAlign = 'left';
    sc.fillStyle = 'rgba(243, 231, 200, 0.55)';
    sc.font = '500 17px "Segoe UI", Roboto, Arial, sans-serif';
    const seedText = w.seed != null ? ` · сид ${w.seed}` : '';
    sc.fillText(`World Soup · ${mapTitle}${seedText}`, P, fy);
    sc.textAlign = 'right';
    let dateText = '';
    try { dateText = new Date().toLocaleDateString('ru-RU'); } catch { dateText = ''; }
    sc.fillText(dateText, sheetW - P, fy);

    const safeId = String(w.mapId || 'map').replace(/[^a-z0-9_-]+/gi, '-');
    const filename = `world-soup-${safeId}-turn${w.turnNumber || 1}${scope === 'view' ? '-view' : ''}.png`;
    return { canvas: sheet, width: sheet.width, height: sheet.height, filename, scale, scope };
  }

  // Экспорт PNG с немедленным скачиванием файла (кнопка «Сохранить карту»).
  // Возвращает результат exportPng (или null); само скачивание асинхронное (canvas.toBlob).
  downloadPng(opts = {}) {
    const res = this.exportPng(opts);
    if (!res) return null;
    try {
      res.canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }, 'image/png');
    } catch (err) {
      console.warn('Не удалось сохранить PNG:', err);
      return null;
    }
    return res;
  }

  // ============================================================ Печатный «Атлас мира» (п. 84)
  // Вёрстка для печати/PDF по итогам партии: страница-карта (тот же лист, что exportPng), страница-летопись,
  // страница-рейтинг, список религий и происхождений. Возвращает HTML-документ с @media print (A4 альбомная,
  // каждая страница — .page с разрывом). Печать/PDF — printAtlas(); скачать HTML — downloadAtlas().
  _atlasStats() {
    const w = this.world;
    const owner = w.owner, biomes = w.biomes, n = w.nations || {};
    const counts = new Map();
    let total = 0;
    for (let i = 0; i < owner.length; i++) {
      const o = owner[i];
      if (!o || !biomes[i]) continue;
      counts.set(o, (counts.get(o) || 0) + 1);
      total++;
    }
    const nations = [];
    const faithAcc = new Map(), originAcc = new Map();
    for (const nt of Object.values(n)) {
      const area = counts.get(nt.id) || nt.area || 0;
      const faith = nt.faithId && w.faiths ? w.faiths[nt.faithId] : null;
      const origin = nt.originId && w.origins ? w.origins[nt.originId] : null;
      nations.push({
        name: nt.name, color: nt.color, area, share: total ? area / total : 0,
        isTribe: !!nt.isTribe, leader: nt.leader ? nt.leader.name : '',
        foundedTurn: nt.foundedTurn || null,
        faith: faith ? faith.name : 'Без веры', origin: origin ? origin.name : '—',
      });
      const add = (map, key, color, name) => {
        let e = map.get(key);
        if (!e) { e = { name, color, area: 0, nations: [] }; map.set(key, e); }
        e.area += area; e.nations.push(name);
      };
      add(faithAcc, faith ? faith.id : 'none', faith ? faith.color : '#7e8698', faith ? faith.name : 'Без веры');
      add(originAcc, origin ? origin.id : 'none', origin ? origin.color : '#8c92a0', origin ? origin.name : 'Без происхождения');
    }
    nations.sort((a, b) => b.area - a.area || a.name.localeCompare(b.name));
    const list = (m) => [...m.values()].sort((a, b) => b.area - a.area).map((e) => ({ ...e, share: total ? e.area / total : 0 }));
    let summary = null;
    try { summary = worldTotals(w); } catch { summary = null; }
    return {
      nations, total, faiths: list(faithAcc), origins: list(originAcc),
      dead: (w.deadNations || []).map((d) => ({ name: d.name, color: d.color, endTurn: d.endTurn || d.deadTurn || null })),
      forts: (w.forts || []).length, markers: (w.markers || []).length, summary,
    };
  }

  // Мини-конвертер markdown летописи (chronicleMarkdown) в HTML для печатной страницы.
  _atlasMdToHtml(md) {
    const out = [];
    let inList = false;
    const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };
    const inline = (s) => escHtml(s)
      .replace(/&lt;strong&gt;/g, '<strong>') // на случай уже размеченного
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/_(.+?)_/g, '<em>$1</em>');
    const lines = String(md || '').split(/\r?\n/);
    let tableRows = null;
    const flushTable = () => {
      if (!tableRows) return;
      out.push('<table class="tbl"><thead><tr>' + tableRows[0].map((c) => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>');
      for (let i = 2; i < tableRows.length; i++) out.push('<tr>' + tableRows[i].map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>');
      out.push('</tbody></table>');
      tableRows = null;
    };
    for (const raw of lines) {
      const line = raw.replace(/\s+$/, '');
      if (/^\s*\|.*\|\s*$/.test(line)) {
        closeList();
        const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
        if (!tableRows) tableRows = []; tableRows.push(cells);
        continue;
      }
      flushTable();
      if (!line.trim()) { closeList(); continue; }
      let m;
      if ((m = /^#\s+(.+)/.exec(line))) { closeList(); out.push(`<h2>${inline(m[1])}</h2>`); continue; }
      if ((m = /^##\s+(.+)/.exec(line))) { closeList(); out.push(`<h3>${inline(m[1])}</h3>`); continue; }
      if ((m = /^###\s+(.+)/.exec(line))) { closeList(); out.push(`<h4>${inline(m[1])}</h4>`); continue; }
      if ((m = /^\s{2,}-\s+(.+)/.exec(line))) { if (!inList) { out.push('<ul>'); inList = true; } out.push(`<li class="sub">${inline(m[1])}</li>`); continue; }
      if ((m = /^-\s+(.+)/.exec(line))) { if (!inList) { out.push('<ul>'); inList = true; } out.push(`<li>${inline(m[1])}</li>`); continue; }
      if (/^\s*[/_*]{1}/.test(line) && !/^[а-яa-z0-9]/i.test(line.trim())) { closeList(); out.push(`<p class="meta">${inline(line.trim())}</p>`); continue; }
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
    flushTable(); closeList();
    return out.join('\n');
  }

  // Собирает атлас: { html, filename, title, pages, mapPng, stats }.
  // opts: { scale (1..3, по умолчанию 2), labels (true), style ('chronicle'|'dry'|...), title, include: {map, chronicle, rating, religions} }
  buildAtlas(opts = {}) {
    const w = this.world;
    if (!w || typeof document === 'undefined') return null;
    const stats = this._atlasStats();
    const mapSheet = this.exportPng({
      scope: 'world', scale: clamp(Number(opts.scale) || 2, 1, 3), legend: true, labels: opts.labels !== false,
      title: opts.title, turnLabel: opts.turnLabel, epochLabel: opts.epochLabel,
    });
    const mapPng = mapSheet ? mapSheet.canvas.toDataURL('image/png') : '';
    let ruTitle = '';
    try { const rec = (MAP_INDEX || []).find((m) => m && m.id === w.mapId); if (rec && rec.titleRu) ruTitle = rec.titleRu; } catch { /* ignore */ }
    const mapTitle = opts.title || ruTitle || w.mapTitle || w.mapId || 'Мир';
    const epochInfo = w.epoch && BALANCE.ages ? BALANCE.ages[w.epoch] : null;
    const epochLabel = opts.epochLabel != null ? opts.epochLabel : (epochInfo ? epochInfo.name : '');
    const turnLabel = opts.turnLabel || `Ход ${w.turnNumber || 1}`;
    const seedText = w.seed != null ? ` · сид ${w.seed}` : '';
    const dateText = new Date().toLocaleDateString('ru-RU');
    const safeId = String(w.mapId || 'map').replace(/[^a-z0-9_-]+/gi, '-');
    const filename = `world-soup-atlas-${safeId}-turn${w.turnNumber || 1}.html`;
    const inc = { map: true, chronicle: true, rating: true, religions: true, ...(opts.include || {}) };
    const pages = [];

    // --- Страница 1: карта (атласный лист)
    if (inc.map && mapPng) {
      pages.push({
        kind: 'map', title: 'Карта мира',
        html: `<div class="page cover">
  <div class="fig"><img src="${mapPng}" alt="${escHtml(mapTitle)}"></div>
  <div class="credit">World Soup · ${escHtml(mapTitle)}${escHtml(seedText)} · ${escHtml(dateText)}</div>
</div>`,
      });
    }

    // --- Страница 2: летопись
    if (inc.chronicle) {
      let md = '';
      try { md = chronicleMarkdown(w, { style: opts.style || 'chronicle' }); } catch { md = ''; }
      pages.push({
        kind: 'chronicle', title: 'Летопись мира',
        html: `<div class="page text">
  <h1>Летопись мира</h1>
  <div class="sub">${escHtml(mapTitle)} · ${escHtml(turnLabel)}${epochLabel ? ' · ' + escHtml(epochLabel) : ''}</div>
  <div class="md">${md ? this._atlasMdToHtml(md) : '<p class="meta">Событий пока нет.</p>'}</div>
</div>`,
      });
    }

    // --- Страница 3: рейтинг наций
    if (inc.rating) {
      const rows = stats.nations.map((r, i) => `<tr>
  <td class="num">${i + 1}</td>
  <td><span class="sw" style="background:${escHtml(r.color || '#888')}"></span>${escHtml(r.name)}${r.isTribe ? ' <span class="tag">племя</span>' : ''}</td>
  <td class="num">${r.area}</td><td class="num">${(r.share * 100).toFixed(1)}%</td>
  <td>${escHtml(r.faith || '—')}</td><td>${escHtml(r.origin || '—')}</td><td>${escHtml(r.leader || '—')}</td>
  <td class="num">${r.foundedTurn != null ? r.foundedTurn : '—'}</td></tr>`).join('\n');
      const deadRows = stats.dead.length
        ? `<h3>Угасшие нации</h3><p class="dead">${stats.dead.map((d) => `<span class="sw" style="background:${escHtml(d.color || '#888')}"></span>${escHtml(d.name)}${d.endTurn != null ? ' <span class="meta">(ход ' + escHtml(d.endTurn) + ')</span>' : ''}`).join(' · ')}</p>`
        : '';
      pages.push({
        kind: 'rating', title: 'Рейтинг наций',
        html: `<div class="page text">
  <h1>Рейтинг наций</h1>
  <div class="sub">${escHtml(mapTitle)} · ${escHtml(turnLabel)} · наций на карте: ${stats.nations.length} · занято клеток: ${stats.total}</div>
  <table class="tbl wide"><thead><tr><th>#</th><th>Нация</th><th class="num">Клеток</th><th class="num">Доля</th><th>Вера</th><th>Происхождение</th><th>Лидер</th><th class="num">Основана</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="8" class="meta">На карте пока никто не живёт.</td></tr>'}</tbody></table>
  ${deadRows}
  <p class="foot">Фортов: ${stats.forts} · маркеров: ${stats.markers}${stats.summary && stats.summary.events != null ? ' · событий летописи: ' + stats.summary.events : ''}</p>
</div>`,
      });
    }

    // --- Страница 4: религии и происхождения
    if (inc.religions) {
      const listHtml = (arr, title, empty) => `<h2>${title}</h2>` + (arr.length
        ? `<table class="tbl"><thead><tr><th>Название</th><th class="num">Клеток</th><th class="num">Доля</th><th>Нации</th></tr></thead><tbody>${arr.map((e) => `<tr>
  <td><span class="sw" style="background:${escHtml(e.color || '#888')}"></span>${escHtml(e.name)}</td>
  <td class="num">${e.area}</td><td class="num">${(e.share * 100).toFixed(1)}%</td>
  <td class="small">${escHtml(e.nations.slice(0, 8).join(', '))}${e.nations.length > 8 ? ' …' : ''}</td></tr>`).join('')}</tbody></table>`
        : `<p class="meta">${empty}</p>`);
      pages.push({
        kind: 'religions', title: 'Религии и происхождения',
        html: `<div class="page text">
  <h1>Религии и происхождения</h1>
  <div class="sub">${escHtml(mapTitle)} · ${escHtml(turnLabel)}</div>
  <div class="cols">
    <div>${listHtml(stats.faiths, 'Религии', 'Религий пока нет.')}</div>
    <div>${listHtml(stats.origins, 'Происхождения', 'Происхождений пока нет.')}</div>
  </div>
</div>`,
      });
    }

    const css = `
@page { size: A4 landscape; margin: 8mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #e9e4d6; color: #2a2118; font-family: Georgia, "Times New Roman", serif; }
.page { width: 297mm; min-height: 210mm; padding: 12mm 14mm; margin: 10mm auto; background: #f7f1e3; box-shadow: 0 6px 24px rgba(30,24,12,0.25); page-break-after: always; break-after: page; position: relative; display: flex; flex-direction: column; overflow: hidden; }
.page:last-child { page-break-after: auto; break-after: auto; }
h1 { font-size: 22pt; margin: 0 0 2mm; color: #2c2114; letter-spacing: 0.01em; border-bottom: 0.6mm solid #b89a5e; padding-bottom: 2mm; }
h2 { font-size: 14pt; margin: 5mm 0 2mm; color: #3a2a16; }
h3 { font-size: 12pt; margin: 4mm 0 1.5mm; color: #4a3620; border-bottom: 0.2mm solid #c9b48a; padding-bottom: 0.8mm; }
h4 { font-size: 10.5pt; margin: 3mm 0 1mm; }
.sub { font-size: 10.5pt; color: #6b5a42; margin-bottom: 4mm; }
.meta { color: #7a6a52; font-style: italic; font-size: 9.5pt; }
.cover { align-items: center; justify-content: center; }
.cover .fig { flex: 1; display: flex; align-items: center; justify-content: center; width: 100%; min-height: 0; }
.cover .fig img { max-width: 100%; max-height: 170mm; object-fit: contain; box-shadow: 0 2mm 6mm rgba(20,14,4,0.3); }
.credit { margin-top: 3mm; font-size: 9pt; color: #7a6a52; letter-spacing: 0.04em; }
.md { flex: 1; font-size: 9.5pt; line-height: 1.42; column-count: 2; column-gap: 9mm; column-rule: 0.2mm solid #d8c8a4; }
.md h2, .md h3 { break-after: avoid; }
.md ul { margin: 0 0 2.2mm; padding-left: 5mm; }
.md li { margin-bottom: 0.9mm; break-inside: avoid; }
.md li.sub { list-style: circle; color: #5a4a34; font-size: 8.8pt; }
.md p { margin: 0 0 1.6mm; }
.tbl { width: 100%; border-collapse: collapse; font-size: 9.5pt; margin: 2mm 0 3mm; }
.tbl th { text-align: left; font-weight: 700; color: #3a2a16; border-bottom: 0.4mm solid #b89a5e; padding: 1.2mm 1.6mm; }
.tbl td { border-bottom: 0.15mm solid #d8c8a4; padding: 1.1mm 1.6mm; vertical-align: top; }
.tbl tr { break-inside: avoid; }
.tbl .num { text-align: right; white-space: nowrap; }
.tbl.wide { font-size: 9.5pt; }
.small { font-size: 8.4pt; color: #5a4a34; }
.sw { display: inline-block; width: 3.2mm; height: 3.2mm; border: 0.2mm solid rgba(20,14,6,0.55); margin-right: 1.6mm; vertical-align: -0.4mm; }
.tag { font-size: 8pt; color: #7a5a2a; border: 0.2mm solid #c9a86a; border-radius: 1mm; padding: 0 1mm; margin-left: 1mm; }
.cols { display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; flex: 1; }
.foot { margin-top: auto; font-size: 9pt; color: #6b5a42; border-top: 0.3mm solid #c9b48a; padding-top: 2mm; }
.dead { font-size: 9.5pt; line-height: 1.5; }
@media print { body { background: #fff; } .page { margin: 0; box-shadow: none; width: auto; min-height: 0; height: 194mm; padding: 4mm 6mm; background: #f7f1e3; -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
`;
    const html = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><title>Атлас мира · ${escHtml(mapTitle)}</title><style>${css}</style></head>
<body>
${pages.map((p) => p.html).join('\n')}
</body></html>`;
    return { html, filename, title: `Атлас мира · ${mapTitle}`, pages: pages.map((p) => ({ kind: p.kind, title: p.title })), mapPng, stats };
  }

  // Печать атласа / сохранение в PDF: открывает окно с вёрсткой и вызывает печать (в диалоге — «Сохранить как PDF»).
  // Возвращает true, если окно открылось (иначе — false; тогда используйте downloadAtlas).
  printAtlas(opts = {}) {
    const atlas = this.buildAtlas(opts);
    if (!atlas || typeof window === 'undefined') return false;
    let win = null;
    try { win = window.open('', '_blank'); } catch { win = null; }
    if (!win) return false;
    try {
      win.document.open();
      win.document.write(atlas.html);
      win.document.close();
      win.focus();
      const doPrint = () => { try { win.print(); } catch { /* пользователь закроет вручную */ } };
      setTimeout(doPrint, 350);
      return true;
    } catch { return false; }
  }

  // Скачать печатный атлас как автономный HTML-файл (открывается в браузере, печатается в PDF через Ctrl+P).
  downloadAtlas(opts = {}) {
    const atlas = this.buildAtlas(opts);
    if (!atlas) return null;
    try {
      const blob = new Blob([atlas.html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = atlas.filename; a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) { console.warn('Не удалось сохранить атлас:', err); return null; }
    return atlas;
  }
}
