// Геопривязка культур: регион мира → культура для авто-выбора Origin.
// Боксы заданы в градусах [lonMin, lonMax, latMin, latMax] в порядке приоритета
// (первое совпадение выигрывает). Проекция карт с bbox — equirect.

export const CULTURE_REGIONS = [
  // Британские острова → Anglo-Saxon
  { culture: 'anglo_saxon', boxes: [[-11.5, 1.8, 50, 61.5]] },
  // США / Канада, Гренландия → Anglo-American
  { culture: 'anglo_american', boxes: [[-170, -50, 24, 74], [-75, -10, 58, 85]] },
  // Мексика / Центральная Америка → Mesoamerican
  { culture: 'mesoamerican', boxes: [[-118, -76, 6.5, 33]] },
  // Италия, Иберия, Галлия и Южная Америка → Latin
  { culture: 'latin', boxes: [[-10, 10, 35.5, 51.8], [6.5, 14.5, 37.3, 47.5], [-82, -33, -57, 13]] },
  // Левант / Месопотамия / Аравия → Mesopotamian
  { culture: 'mesopotamian', boxes: [[34, 48, 29, 37.5], [34, 60, 12, 30]] },
  // Греция / Балканы / Анатолия / Северная Африка / Персия / Средняя Азия → Historical
  { culture: 'historical', boxes: [
    [13, 35, 34, 48.5], [35, 45, 37.5, 43], [46, 64, 25, 40], [47, 90, 36, 57], [-17, 35, 15, 37.8],
  ] },
  // Индия / Южная Азия → South Asian
  { culture: 'south_asian', boxes: [[60, 97, 5, 37]] },
  // Китай / Корея / Япония / Индокитай → Chinese
  { culture: 'chinese', boxes: [[92, 146, 4, 54]] },
  // Восточная Европа / Россия / Сибирь → Slavic
  { culture: 'slavic', boxes: [[12, 180, 44, 82]] },
  // Африка южнее Сахары → Mande
  { culture: 'mande', boxes: [[-18, 52, -36, 15]] },
];

/** Культура по координатам (lon, lat) или null, если точка вне известных регионов. */
export function cultureForLonLat(lon, lat) {
  for (const reg of CULTURE_REGIONS) {
    for (const b of reg.boxes) {
      if (lon >= b[0] && lon <= b[1] && lat >= b[2] && lat <= b[3]) return reg.culture;
    }
  }
  return null;
}

/** Градусы для клетки логической сетки карты (только equirect с bbox). */
export function cellToLonLat(map, gx, gy) {
  if (!map || map.projection !== 'equirect' || !map.bbox) return null;
  const [lonMin, latMin, lonMax, latMax] = map.bbox;
  const fx = (gx + 0.5) / map.gridW;
  const fy = (gy + 0.5) / map.gridH;
  return [lonMin + fx * (lonMax - lonMin), latMax - fy * (latMax - latMin)];
}

export function cultureForCellIndex(map, idx) {
  if (!map || map.projection !== 'equirect' || !map.bbox) return null;
  const gy = (idx / map.gridW) | 0;
  const gx = idx - gy * map.gridW;
  const ll = cellToLonLat(map, gx, gy);
  return ll ? cultureForLonLat(ll[0], ll[1]) : null;
}

/** Культура по центроиду набора клеток (индексы сетки). Для local-карт — null (fallback). */
export function cultureForCells(map, cells) {
  if (!map || map.projection !== 'equirect' || !map.bbox || !cells || !cells.length) return null;
  let sx = 0, sy = 0;
  const gw = map.gridW;
  for (let i = 0; i < cells.length; i++) {
    const idx = cells[i];
    const gy = (idx / gw) | 0;
    sx += (idx - gy * gw) + 0.5;
    sy += gy + 0.5;
  }
  const [lonMin, latMin, lonMax, latMax] = map.bbox;
  const fx = (sx / cells.length) / map.gridW;
  const fy = (sy / cells.length) / map.gridH;
  const lon = lonMin + fx * (lonMax - lonMin);
  const lat = latMax - fy * (latMax - latMin);
  return cultureForLonLat(lon, lat);
}
