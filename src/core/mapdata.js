// Загрузка карт: официальные из maps/processed/, пользовательские из IndexedDB (Map Maker).
import { marchingSquares, chaikinClosed, simplifyClosed, polygonArea, pointInPolygon } from './contours.js';
import { getCustomMap } from './save.js';

export let MAP_INDEX = [];

const BASE = 'maps/processed/';

export async function loadMapIndex() {
  try {
    const res = await fetch(BASE + 'index.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    MAP_INDEX = data.maps || [];
  } catch (err) {
    console.warn('Не удалось загрузить индекс карт:', err);
    // Резервный список на случай открытия через file:// без fetch (ES-модули всё равно требуют http)
    // Порядок и названия совпадают с maps/processed/index.json (обновлять при добавлении карт).
    MAP_INDEX = [
      { id: 'earth', title: 'Earth', titleRu: 'Земля' },
      { id: 'europe', title: 'Europe', titleRu: 'Европа' },
      { id: 'flooded_earth', title: 'Flooded Earth +70m', titleRu: 'Затопленная Земля +70 м' },
      { id: 'afro_eurasia', title: 'Afro-Eurasia', titleRu: 'Афро-Евразия' },
      { id: 'east_asia', title: 'East Asia', titleRu: 'Восточная Азия' },
      { id: 'north_sea', title: 'North Sea', titleRu: 'Северное море' },
      { id: 'pangea', title: 'Pangea', titleRu: 'Пангея' },
      { id: 'west_africa', title: 'West Africa', titleRu: 'Западная Африка' },
      { id: 'north_america', title: 'North America', titleRu: 'Северная Америка' },
      { id: 'mediterranean', title: 'Mediterranean', titleRu: 'Средиземноморье' },
      { id: 'british_isles', title: 'British Isles', titleRu: 'Британские острова' },
      { id: 'scandinavia', title: 'Scandinavia', titleRu: 'Скандинавия' },
      { id: 'iberia', title: 'Iberia', titleRu: 'Иберия' },
      { id: 'italy', title: 'Italy', titleRu: 'Италия' },
      { id: 'balkans', title: 'Balkans', titleRu: 'Балканы' },
      { id: 'anatolia', title: 'Anatolia & Levant', titleRu: 'Анатолия и Левант' },
      { id: 'middle_east', title: 'Middle East', titleRu: 'Ближний Восток' },
      { id: 'africa', title: 'Africa', titleRu: 'Африка' },
      { id: 'south_asia', title: 'South Asia', titleRu: 'Южная Азия' },
      { id: 'southeast_asia', title: 'Southeast Asia', titleRu: 'Юго-Восточная Азия' },
      { id: 'china', title: 'China', titleRu: 'Китай' },
      { id: 'japan_korea', title: 'Japan & Korea', titleRu: 'Япония и Корея' },
      { id: 'central_asia', title: 'Central Asia', titleRu: 'Центральная Азия' },
      { id: 'south_america', title: 'South America', titleRu: 'Южная Америка' },
      { id: 'central_america', title: 'Central America', titleRu: 'Центральная Америка' },
      { id: 'caribbean', title: 'Caribbean', titleRu: 'Карибы' },
      { id: 'australia', title: 'Australia & New Zealand', titleRu: 'Австралия и Новая Зеландия' },
      { id: 'greenland_arctic', title: 'Greenland & Arctic', titleRu: 'Гренландия и Арктика' },
      { id: 'himalaya', title: 'Himalaya & Tibet', titleRu: 'Гималаи и Тибет' },
      { id: 'doggerland', title: 'Doggerland -70m', titleRu: 'Доггерленд (−70 м)' },
      { id: 'sundaland', title: 'Sundaland -70m', titleRu: 'Сундаланд (−70 м)' },
    ];
  }
  return MAP_INDEX;
}

function normalizeMap(m) {
  if (!m.gridW || !m.gridH) throw new Error('Карта без логической сетки');
  if (typeof m.biomes !== 'string' || m.biomes.length !== m.gridW * m.gridH) {
    throw new Error('Повреждённая сетка биомов карты ' + m.id);
  }
  return {
    ...m,
    polygons: m.polygons || [],
    labels: m.labels || [],
    projection: m.projection || 'local',
    bbox: m.bbox || [0, 0, m.width, m.height],
  };
}

export async function loadOfficialMap(id) {
  const res = await fetch(BASE + id + '.json');
  if (!res.ok) throw new Error(`Не удалось загрузить карту «${id}» (HTTP ${res.status})`);
  const m = await res.json();
  m.assetBase = BASE; // база для terrain.png / прочих ассетов официальной карты
  return normalizeMap(m);
}

// Собирает полигоны берегов из сетки биомов (marching squares + сглаживание Chaikin).
export function buildCustomMapPolygons(biomes, w, h) {
  // поле с лёгким сглаживанием: значение = доля суши в окрестности 3×3
  const field = new Float32Array(w * h);
  const landAt = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    return biomes[y * w + x] > 0 ? 1 : 0;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = landAt(x, y) * 4;
      s += landAt(x - 1, y) + landAt(x + 1, y) + landAt(x, y - 1) + landAt(x, y + 1);
      s += (landAt(x - 1, y - 1) + landAt(x + 1, y - 1) + landAt(x - 1, y + 1) + landAt(x + 1, y + 1)) * 0.5;
      field[y * w + x] = s / 10;
    }
  }
  const loops = marchingSquares(field, w, h, 0.5);
  // 1) Сглаживаем каждую петлю и считаем площадь.
  const rings = [];
  for (const loop of loops) {
    if (loop.length < 4) continue;
    let pts = simplifyClosed(loop, 0.35);
    if (pts.length < 3) continue;
    pts = chaikinClosed(pts, 1);
    // координаты узлов → мировые пиксели (центр клетки x+0.5)
    const world = pts.map(([x, y]) => [x + 0.5, y + 0.5]);
    rings.push({ ring: world, area: Math.abs(polygonArea(world)), parent: -1, depth: 0 });
  }
  // 2) Сортируем от больших к малым и определяем вложенность (остров → озеро → островок…).
  rings.sort((a, b) => b.area - a.area);
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    const [px, py] = r.ring[0];
    let best = -1;
    for (let j = i - 1; j >= 0; j--) {
      const o = rings[j];
      if (o.area <= r.area) continue;
      if (pointInPolygon(px, py, o.ring)) { best = j; break; } // ближайший по площади контейнер
    }
    r.parent = best;
    r.depth = best >= 0 ? rings[best].depth + 1 : 0;
  }
  // 3) Чётная глубина — внешнее кольцо (новый полигон), нечётная — дырка в родительском полигоне.
  const polys = [];
  const polyOf = new Map();
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i];
    if (r.depth % 2 === 0) {
      const p = [r.ring];
      polys.push(p);
      polyOf.set(i, p);
    } else {
      const parentPoly = polyOf.get(r.parent);
      if (parentPoly) parentPoly.push(r.ring);
      else { const p = [r.ring]; polys.push(p); polyOf.set(i, p); }
    }
  }
  return polys;
}

// Запись пользовательской карты → объект карты в формате World.
// grid — строка base-49 длиной width*height (каждый символ = биом 0..8).
export function customMapToMapData(rec) {
  const w = rec.width | 0, h = rec.height | 0;
  let grid = rec.grid;
  let biomes = '';
  if (typeof rec.gridB64 === 'string' && typeof atob === 'function') {
    const bin = atob(rec.gridB64);
    let s = '';
    for (let i = 0; i < bin.length; i++) s += String.fromCharCode(48 + (bin.charCodeAt(i) & 15));
    grid = s;
  }
  if (typeof grid !== 'string' || grid.length !== w * h) {
    biomes = '0'.repeat(w * h);
  } else {
    biomes = grid;
  }
  const arr = new Uint8Array(w * h);
  for (let i = 0; i < arr.length; i++) {
    const v = (biomes.charCodeAt(i) - 48);
    arr[i] = v >= 1 && v <= 8 ? v : 0;
  }
  let clean = '';
  for (let i = 0; i < arr.length; i++) clean += String.fromCharCode(48 + arr[i]);
  return normalizeMap({
    id: 'custom:' + rec.id,
    customId: rec.id,
    title: rec.name || 'Custom Map',
    mapTitle: rec.name || 'Custom Map',
    width: w, height: h,
    gridW: w, gridH: h,
    biomes: clean,
    polygons: rec.polygons || buildCustomMapPolygons(arr, w, h),
    labels: rec.labels || [],
    projection: 'local',
    bbox: [0, 0, w, h],
    isCustom: true,
  });
}

export async function loadCustomMapData(id) {
  const rec = await getCustomMap(id);
  if (!rec) throw new Error('Пользовательская карта не найдена');
  return customMapToMapData(rec);
}

export async function loadWorldMap(descriptor) {
  if (typeof descriptor === 'string') {
    if (descriptor.startsWith('custom:')) return loadCustomMapData(descriptor.slice(7));
    return loadOfficialMap(descriptor);
  }
  if (descriptor && descriptor.customId) return loadCustomMapData(descriptor.customId);
  if (descriptor && descriptor.isCustom && descriptor.biomes) return normalizeMap(descriptor);
  return loadOfficialMap(descriptor.id);
}

export function mapDisplayTitle(desc) {
  if (!desc) return '';
  return desc.titleRu ? `${desc.title} (${desc.titleRu})` : (desc.title || desc.id);
}
