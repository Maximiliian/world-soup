// Сглаженный Canvas-рендерер: биомы, территории, векторные берега, границы, подписи, форты, маркеры.
// Все тяжёлые данные держим в offscreen-канвасах и перерисовываем только при изменениях (dirty-флаги).
import { BALANCE } from '../config/balance.js';
import { BIOME_COLORS } from '../config/content.js';
import { hexToRgb, withAlpha, lighten } from '../core/colors.js';
import { chaikinClosed } from '../core/contours.js';
import { clamp } from '../core/rng.js';
import { MAP_INDEX } from '../core/mapdata.js';

const INF = 1 << 30;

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
    this.ghost = null;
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
    const LAND_BASE = [148, 178, 106];
    const bc = document.createElement('canvas');
    bc.width = gw; bc.height = gh;
    const bg = bc.getContext('2d');
    const img = bg.createImageData(gw, gh);
    const data = img.data;
    const N = gw * gh;
    const R = new Float32Array(N), G = new Float32Array(N), B = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const b = w.biomes[i];
      const base = b && BIOME_COLORS[b] ? BIOME_COLORS[b] : LAND_BASE;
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
    this._landBaseCss = `rgb(${LAND_BASE.join(',')})`;
    const ocean = BIOME_COLORS[0] || [30, 62, 104];
    this._oceanCss = `rgb(${ocean.join(',')})`;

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
      b.drawImage(ter, 0, 0, w.width, w.height);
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

    // 2. Территории: сглаженная векторная заливка (петли marching squares), обрезанная по векторному контуру берега
    if (this._fillPaths && this._fillPaths.size) {
      ctx.save();
      if (this._hasPolygons) ctx.clip(this._coastPath, 'evenodd');
      for (const f of this._fillPaths.values()) {
        ctx.fillStyle = f.css;
        ctx.fill(f.path, 'evenodd');
      }
      ctx.restore();
    }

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
      for (const p of this._borderPaths.values()) ctx.stroke(p);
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
}
