// Загрузка карт: официальные из maps/processed/, пользовательские из IndexedDB (Map Maker).
import { marchingSquares, chaikinClosed, simplifyClosed, polygonArea, pointInPolygon } from './contours.js';
import { getCustomMap } from './save.js';
import { World } from './world.js';
import { RNG, randomSeed } from './rng.js';
import { BALANCE } from '../config/balance.js';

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

// ============================================================ Сценарии (п. 131)
// Готовые стартовые сценарии лежат в maps/processed/scenarios.json (декларативно: карта, эпоха,
// нации с координатами [долгота, широта], религии, столицы-маркеры, форты). Здесь — загрузка и
// применение к новому миру.
export let SCENARIOS = [];

export async function loadScenarios(force = false) {
  if (SCENARIOS.length && !force) return SCENARIOS;
  try {
    const res = await fetch(BASE + 'scenarios.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    SCENARIOS = Array.isArray(data.scenarios) ? data.scenarios : [];
  } catch (err) {
    console.warn('Не удалось загрузить сценарии:', err);
    SCENARIOS = [];
  }
  return SCENARIOS;
}

export function getScenario(id) {
  return SCENARIOS.find((s) => s && s.id === id) || null;
}

// Долгота/широта → мировые координаты. Для equirect-карт — по bbox карты; для локальных (пангея,
// пользовательские) координаты задаются долями 0..1 от ширины/высоты.
export function lonLatToWorld(map, lon, lat) {
  const w = map.width, h = map.height;
  const b = map.bbox;
  const proj = map.projection || 'equirect';
  if (proj !== 'local' && Array.isArray(b) && b.length === 4 && b[2] > b[0] && b[3] > b[1]) {
    const [lonMin, latMin, lonMax, latMax] = b;
    return {
      x: Math.max(0, Math.min(w, (lon - lonMin) / (lonMax - lonMin) * w)),
      y: Math.max(0, Math.min(h, (latMax - lat) / (latMax - latMin) * h)),
    };
  }
  return { x: Math.max(0, Math.min(w, lon * w)), y: Math.max(0, Math.min(h, lat * h)) };
}

// Ближайшая подходящая клетка суши к мировой точке (спиральный поиск в радиусе rings клеток).
export function findLandCell(world, wx, wy, rings = 14, preferUnowned = true, avoid = null) {
  const gw = world.gridW, gh = world.gridH;
  const biomes = world.biomes, owner = world.owner;
  const gx = Math.max(0, Math.min(gw - 1, Math.floor(wx / world.cellW)));
  const gy = Math.max(0, Math.min(gh - 1, Math.floor(wy / world.cellH)));
  let fallback = -1;
  for (let r = 0; r <= rings; r++) {
    let best = -1, bestD = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      const y = gy + dy;
      if (y < 0 || y >= gh) continue;
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = gx + dx;
        if (x < 0 || x >= gw) continue;
        const i = y * gw + x;
        if (!biomes[i]) continue;
        if (avoid && avoid.has(i)) continue;
        const d = Math.hypot((x - gx) * world.cellW, (y - gy) * world.cellH);
        if (preferUnowned && owner[i] === 0) {
          if (d < bestD) { bestD = d; best = i; }
        } else if (fallback < 0 && owner[i] === 0) fallback = i;
      }
    }
    if (best >= 0) return best;
    if (!preferUnowned && fallback >= 0) return fallback;
  }
  return fallback;
}

// Выращивает компактную область владения от клетки-семени: случайный обход границы (frontier)
// с ограничением радиуса. Захватывает только свободную сушу; возвращает число клеток.
// Состояние роста одного кластера (чтобы несколько наций росли поочерёдно и честно делили землю).
export function createClusterGrower(world, seedCell, want, reserved = null, reserveKey = null) {
  const gw = world.gridW, gh = world.gridH, n = gw * gh;
  if (seedCell < 0 || seedCell >= n || !world.biomes[seedCell] || world.owner[seedCell]) return null;
  if (reserved && reserved.size) {
    const rv = reserved.get(seedCell);
    if (rv != null && rv !== reserveKey) return null;
  }
  const seen = new Uint8Array(n);
  seen[seedCell] = 1;
  const w = Math.max(1, want | 0);
  return {
    frontier: [seedCell], seen, count: 0, want: w,
    sx: seedCell % gw, sy: (seedCell / gw) | 0,
    maxR: Math.max(2.2, Math.sqrt(w / Math.PI) * 1.45),
    reserved, reserveKey, done: false,
  };
}

// Один шаг роста кластера (захват одной клетки). Возвращает true, пока кластер может расти.
export function stepClusterGrower(world, g, nationId, rng) {
  const gw = world.gridW, gh = world.gridH, biomes = world.biomes, owner = world.owner;
  const reserved = g.reserved, reserveKey = g.reserveKey;
  while (g.frontier.length && g.count < g.want) {
    let j = Math.floor(rng.next() * g.frontier.length);
    if (j >= g.frontier.length) j = g.frontier.length - 1;
    const cur = g.frontier[j];
    g.frontier[j] = g.frontier[g.frontier.length - 1];
    g.frontier.pop();
    if (owner[cur] || !biomes[cur]) continue;
    if (reserved && reserved.size) {
      const rv = reserved.get(cur);
      if (rv != null && rv !== reserveKey) continue;
    }
    const x = cur % gw, y = (cur / gw) | 0;
    if (Math.hypot(x - g.sx, y - g.sy) > g.maxR) continue;
    owner[cur] = nationId;
    g.count++;
    const push = (i) => { if (!g.seen[i]) { g.seen[i] = 1; g.frontier.push(i); } };
    if (x > 0) push(cur - 1);
    if (x < gw - 1) push(cur + 1);
    if (y > 0) push(cur - gw);
    if (y < gh - 1) push(cur + gw);
    return true;
  }
  g.done = true;
  return false;
}

// Жадный рост одного кластера до предела (без чередования).
export function claimCluster(world, seedCell, nationId, want, rng, reserved = null, reserveKey = nationId) {
  const g = createClusterGrower(world, seedCell, want, reserved, reserveKey);
  if (!g) return 0;
  while (!g.done) stepClusterGrower(world, g, nationId, rng);
  return g.count;
}

// Чередующийся рост нескольких кластеров: каждая нация получает по клетке за раунд, поэтому
// близкие друг к другу столицы делят землю примерно поровну, а не достаются первой нации.
// items: [{ nationId, seed, want, reserved?, reserveKey? }] → массив захваченных клеток.
export function growClusters(world, items, rng) {
  const growers = [];
  for (const it of items) {
    const g = createClusterGrower(world, it.seed, it.want, it.reserved || null, it.reserveKey != null ? it.reserveKey : it.nationId);
    if (g) growers.push({ g, nationId: it.nationId });
  }
  let active = growers.length > 0;
  while (active) {
    active = false;
    for (const gr of growers) {
      if (gr.g.done) continue;
      if (stepClusterGrower(world, gr.g, gr.nationId, rng)) active = true;
    }
  }
  const counts = new Array(items.length).fill(0);
  for (let i = 0; i < items.length; i++) {
    const gr = growers.find((x) => x.nationId === items[i].nationId);
    counts[i] = gr ? gr.g.count : 0;
  }
  return counts;
}

// Применяет декларативный сценарий к только что созданному миру (world): нации, происхождения,
// религии, территории, столицы-маркеры, форты, эпоха; готовит колоду первого хода.
export function applyScenario(world, scenario, opts = {}) {
  if (!world || !scenario) return null;
  const rng = new RNG(((scenario.seed || 1) * 31 + 7) >>> 0);
  world.epoch = scenario.epoch && BALANCE.ages[scenario.epoch] ? scenario.epoch : null;
  world.epochTurnsLeft = 0;
  world.turnNumber = Math.max(1, scenario.turn || 1);
  world.epochState = null;
  const byName = new Map();
  const faithByName = new Map();
  const created = [];
  const list = (scenario.nations || []).filter((sn) => sn && sn.name);
  // Проход 1: находим и резервируем клетки-семена (столицы) всех наций, чтобы растущие территории
  // соседей не «съели» чужую столицу до её основания.
  const reserved = new Map(); // cellIdx → имя нации
  const seedOf = new Map();   // имя нации → cellIdx
  for (const sn of list) {
    let idx = -1;
    if (sn.capital && Number.isFinite(sn.capital.lon) && Number.isFinite(sn.capital.lat)) {
      const cp = lonLatToWorld(world, sn.capital.lon, sn.capital.lat);
      idx = findLandCell(world, cp.x, cp.y, 12, true, reserved);
    }
    if (idx < 0 && Array.isArray(sn.at) && sn.at.length === 2) {
      const p = lonLatToWorld(world, sn.at[0], sn.at[1]);
      idx = findLandCell(world, p.x, p.y, 16, true, reserved);
    }
    if (idx >= 0) { reserved.set(idx, sn.name); seedOf.set(sn.name, idx); }
  }
  // Проход 2: нации, религии, территории.
  const toGrow = [];
  for (const sn of list) {
    const origin = world.createOrigin({ name: sn.origin || sn.name, color: sn.color });
    let faithId = null;
    const f = sn.faith;
    if (f && f.name) {
      let faith = faithByName.get(f.name);
      if (!faith) {
        faith = world.createFaith({ name: f.name, color: f.color, foundedBy: null });
        faithByName.set(f.name, faith);
      }
      faithId = faith.id;
    }
    const nation = world.createNation({ name: sn.name, color: sn.color, originId: origin.id, faithId, isTribe: false });
    byName.set(sn.name, nation);
    const faith = faithId ? world.faiths[faithId] : null;
    if (faith && faith.foundedBy == null) faith.foundedBy = nation.id;
    // Территория: от столицы (если задана), иначе от точки «at».
    let startIdx = seedOf.has(sn.name) ? seedOf.get(sn.name) : -1;
    if (startIdx < 0 || world.owner[startIdx]) {
      startIdx = -1;
      if (Array.isArray(sn.at) && sn.at.length === 2) {
        const p = lonLatToWorld(world, sn.at[0], sn.at[1]);
        startIdx = findLandCell(world, p.x, p.y, 16, true, reserved);
      }
    }
    toGrow.push({ nationId: nation.id, seed: startIdx, want: Math.max(1, sn.cells || 500), reserveKey: sn.name, key: sn.name });
    // Столица: маркер-звезда в цвете нации (виден в т.ч. на оверлее «Чудеса и столицы»).
    if (sn.capital && Number.isFinite(sn.capital.lon) && Number.isFinite(sn.capital.lat)) {
      const cp = lonLatToWorld(world, sn.capital.lon, sn.capital.lat);
      const cm = world.placeMarker(cp.x, cp.y, sn.capital.name || sn.name, '★');
      if (cm) cm.color = sn.color || '#f3c969';
      // Столица для механики «столицы» (п. 95, nation.capital = {x, y} у W1) — та же точка.
      nation.capital = { x: cp.x, y: cp.y };
      nation.capitalLost = false;
    }
    created.push(nation);
  }
  // Территории растут поочерёдно (чередование), чтобы соседние нации делили землю честно.
  const growItems = toGrow.map((it) => ({ nationId: it.nationId, seed: it.seed, want: it.want, reserved, reserveKey: it.reserveKey }));
  const growCounts = growClusters(world, growItems, rng);
  toGrow.forEach((it, i) => { const n = world.nations[it.nationId]; if (n) n.area = growCounts[i] || 0; });
  // Форты: владелец — нация из поля nation (если указана), иначе первая нация сценария.
  for (const f of (scenario.forts || [])) {
    if (!f || !Number.isFinite(f.lon) || !Number.isFinite(f.lat)) continue;
    const fp = lonLatToWorld(world, f.lon, f.lat);
    const ownerNation = f.nation ? byName.get(f.nation) : null;
    const prevSel = world.selectedNationId;
    world.selectedNationId = ownerNation ? ownerNation.id : (created[0] ? created[0].id : prevSel);
    const fort = world.placeFort(fp.x, fp.y, f.name);
    if (fort && ownerNation) fort.nationId = ownerNation.id;
  }
  world.selectedNationId = created.length ? created[0].id : null;
  world.notices.length = 0; // технические уведомления о расстановке игроку не нужны
  if (typeof opts.onApplied === 'function') { try { opts.onApplied(world, created); } catch { /* ignore */ } }
  world.drawOffer();
  return { nations: created, selectedNationId: world.selectedNationId };
}

// Собирает готовый мир по id сценария или объекту сценария: { world, scenario, desc }.
// Для main.js: const { world } = await buildScenarioWorld('antiquity', game.settings); game.startWorld(world, { skipFirstDialog: true });
export async function buildScenarioWorld(scenarioOrId, settings = null, opts = {}) {
  let sc = typeof scenarioOrId === 'string' ? getScenario(scenarioOrId) : scenarioOrId;
  if (!sc && typeof scenarioOrId === 'string') { await loadScenarios(); sc = getScenario(scenarioOrId); }
  if (!sc) throw new Error('Сценарий не найден');
  const mapData = await loadOfficialMap(sc.mapId);
  const world = new World(mapData, settings, (sc.seed || 1) >>> 0);
  if (opts.seedInput != null) world.seedInput = String(opts.seedInput);
  applyScenario(world, sc, opts);
  const desc = MAP_INDEX.find((m) => m && m.id === sc.mapId) || { id: sc.mapId, title: sc.mapId, titleRu: sc.title };
  return { world, scenario: sc, desc };
}

// ============================================================ Стартовые кластеры (п. 132)
// Для любой карты: N наций (по умолчанию 3–5) появляются в подходящих местах с именами, цветами,
// происхождениями, религиями и стартовой территорией. Возвращает массив созданных наций.
// opts: { seed?, rng?, cells?, epoch?, names? }
export function placeStartClusters(world, count = 4, opts = {}) {
  if (!world) return [];
  const want = Math.max(1, Math.min(8, Math.round(Number(count) || 4)));
  const gw = world.gridW, gh = world.gridH, biomes = world.biomes, owner = world.owner;
  const rng = opts.rng || new RNG((opts.seed != null ? Number(opts.seed) >>> 0 : randomSeed()) || 1);
  const land = [];
  for (let i = 0; i < biomes.length; i++) if (biomes[i] && owner[i] === 0) land.push(i);
  if (!land.length) return [];
  // Семена подальше друг от друга: сначала с радиусом minD, затем — ослабляя требование.
  const seeds = [];
  const span = Math.hypot(gw, gh);
  for (const relax of [0, 1, 2]) {
    const minD = span * (relax === 0 ? 0.16 : relax === 1 ? 0.08 : 0.02);
    for (let tries = 0; tries < 500 && seeds.length < want; tries++) {
      const i = land[Math.floor(rng.next() * land.length)];
      if (owner[i]) continue;
      const x = i % gw, y = (i / gw) | 0;
      if (seeds.every((s) => Math.hypot(s.x - x, s.y - y) >= minD)) seeds.push({ i, x, y });
    }
    if (seeds.length >= want) break;
  }
  const per = opts.cells != null ? Math.max(20, opts.cells | 0) : Math.max(120, Math.min(900, Math.round(land.length * 0.042)));
  // Резервируем клетки-семена всех кластеров, чтобы ранние кластеры не «съели» поздние.
  const reserved = new Map();
  seeds.forEach((s, k) => reserved.set(s.i, k));
  const out = [];
  const growItems = [];
  for (let k = 0; k < seeds.length; k++) {
    const s = seeds[k];
    if (owner[s.i]) continue;
    const color = world.randomColor();
    const name = world.randomNationName();
    const origin = world.createOrigin({ name, color });
    const faith = world.createFaith({ name: world.randomFaithName(), color: world.randomFaithColor() });
    const nation = world.createNation({ name, color, originId: origin.id, faithId: faith.id, isTribe: !!opts.isTribe });
    faith.foundedBy = nation.id;
    growItems.push({ nation, seed: s.i, want: per, key: k });
    out.push(nation);
  }
  // Чередующийся рост: близкие кластеры делят землю, а не достаются первому.
  const growCounts = growClusters(world, growItems.map((it) => ({ nationId: it.nation.id, seed: it.seed, want: it.want, reserved, reserveKey: it.key })), rng);
  growItems.forEach((it, i) => {
    const claimed = growCounts[i] || 0;
    it.nation.area = claimed;
    if (claimed > 0) {
      const seedCell = it.seed;
      const wx = ((seedCell % gw) + 0.5) * world.cellW, wy = (((seedCell / gw) | 0) + 0.5) * world.cellH;
      const cm = world.placeMarker(wx, wy, `Столица ${it.nation.name}`, '★');
      if (cm) cm.color = it.nation.color;
    }
  });
  if (opts.epoch && BALANCE.ages[opts.epoch]) world.epoch = opts.epoch;
  if (out.length) world.selectedNationId = out[0].id;
  world.notices.length = 0;
  return out;
}

// ============================================================ Quick Soup (п. 140)
// Случайный стартовый набор для «Быстрой партии»: карта + пресет + число стартовых наций + сид.
// Возвращает { desc, mapId, presetId, preset, seed, seedUint, nations, startNations }.
// startNations можно передать в game.startMapFromMenu(desc, { seed, startNations, skipFirstDialog: true }),
// либо собрать мир целиком через buildQuickSoupWorld(soup, settings).
export function pickQuickSoup(opts = {}) {
  const rng = opts.rng || new RNG((opts.seed != null ? (Number(opts.seed) >>> 0) || 1 : randomSeed()) >>> 0);
  const all = (MAP_INDEX || []).filter((m) => m && m.id && !m.isCustom && !m.customId);
  const maps = opts.mapId ? all.filter((m) => m.id === opts.mapId) : all;
  const desc = maps.length ? maps[Math.floor(rng.next() * maps.length)] : { id: 'europe', title: 'Europe', titleRu: 'Европа' };
  const presets = (BALANCE.presets || []).filter((p) => p && p.id);
  const preset = opts.presetId ? (presets.find((p) => p.id === opts.presetId) || presets[0]) : presets[Math.floor(rng.next() * presets.length)];
  const n = opts.nations != null ? Math.max(1, Math.min(8, opts.nations | 0)) : rng.int(3, 5);
  const seedUint = opts.seed != null ? seedUintFrom(opts.seed) : rng.int(100000, 999999999) >>> 0;
  const startNations = Array.from({ length: n }, () => ({ name: null, color: null, isTribe: false }));
  return {
    desc, mapId: desc.id,
    presetId: preset ? preset.id : 'classic', preset: preset || null,
    seed: String(seedUint), seedUint, nations: n, startNations,
  };
}

// Строковый/числовой сид → uint32 (как в main.js: seedToUint — для числовых строк число, иначе хеш).
function seedUintFrom(seed) {
  const s = String(seed);
  if (/^\d+$/.test(s)) return Number(s) >>> 0;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Полный мир для Quick Soup: карта + N стартовых кластеров + колода первого хода.
// main.js: const world = await buildQuickSoupWorld(soup, game.settings); game.startWorld(world, { skipFirstDialog: true });
export async function buildQuickSoupWorld(soup, settings = null) {
  if (!soup || !soup.desc) throw new Error('Quick Soup: не выбран набор');
  const mapData = await loadWorldMap(soup.desc);
  const seedNum = soup.seedUint != null ? soup.seedUint : seedUintFrom(soup.seed != null ? soup.seed : randomSeed());
  const world = new World(mapData, settings, seedNum);
  world.seedInput = String(soup.seed != null ? soup.seed : seedNum);
  const n = Math.max(1, Math.min(8, soup.nations || 4));
  placeStartClusters(world, n, { seed: (seedNum ^ 0x9e3779b9) >>> 0 });
  world.drawOffer();
  return world;
}

// ============================================================ Генератор случайных карт (п. 136)
// Фрактальный шум с сидом + шаблоны «континент», «архипелаг», «кольцо», «речные долины»; биомы по
// широте, влажности и «высоте» (шуму). Возвращает { width, height, grid: Uint8Array(w*h) (0..8),
// biomes: строка цифр, polygons, labels, template, seed, stats: { landShare, biomesUsed, components } }.
// Для Map Maker (src/ui/mapmaker.js): state.grid = res.grid; state.width = res.width; state.height = res.height;
// state.polygons = res.polygons; перерисовать. Без внешних источников и лицензий.
export const MAP_TEMPLATES = [
  { id: 'continent', ru: 'Континент', title: 'Один большой материк с заливами и полуостровами' },
  { id: 'archipelago', ru: 'Архипелаг', title: 'Много островов и проливов' },
  { id: 'ring', ru: 'Кольцо', title: 'Материк-кольцо вокруг внутреннего моря' },
  { id: 'river_valleys', ru: 'Речные долины', title: 'Материк с речными долинами-низинами' },
];

function hashInt(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function valueNoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hashInt(xi, yi, seed), b = hashInt(xi + 1, yi, seed);
  const c = hashInt(xi, yi + 1, seed), d = hashInt(xi + 1, yi + 1, seed);
  return (a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy;
}
// Фрактальный шум (fBm) в 0..1: октавы value-noise с затуханием; период по x (для бесшовности по краям).
function fbm(x, y, seed, octaves = 5, lacunarity = 2.03, gain = 0.5) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * freq, y * freq, seed + o * 1013);
    norm += amp; amp *= gain; freq *= lacunarity;
  }
  return sum / norm;
}

// Сид → uint32 (строки хешируются, числа берутся как есть).
export function mapSeedToUint(seed) { return seedUintFrom(seed == null ? randomSeed() : seed); }

export function generateRandomMap(opts = {}) {
  const width = Math.max(64, Math.min(1000, Math.round(Number(opts.width) || 400)));
  const height = Math.max(64, Math.min(1000, Math.round(Number(opts.height) || Math.round(width * 0.62))));
  const seed = opts.seedUint != null ? (opts.seedUint >>> 0) : mapSeedToUint(opts.seed);
  const tid = MAP_TEMPLATES.some((t) => t.id === opts.template) ? opts.template : 'continent';
  const n = width * height;
  const grid = new Uint8Array(n);
  const aspect = width / height;
  // параметры шаблона: freq — масштаб шума, threshold — доля суши, warp — искажение берега
  const P = {
    continent: { freq: 2.1, threshold: 0.14, warp: 0.55, islands: 0.18, ring: 0, valleys: 0 },
    archipelago: { freq: 4.6, threshold: 0.2, warp: 0.4, islands: 0.46, ring: 0, valleys: 0 },
    ring: { freq: 2.6, threshold: 0.13, warp: 0.5, islands: 0.12, ring: 1, valleys: 0 },
    river_valleys: { freq: 2.3, threshold: 0.16, warp: 0.5, islands: 0.1, ring: 0, valleys: 1 },
  }[tid];
  const elev = new Float32Array(n);
  const moist = new Float32Array(n);
  const wx0 = hashInt(7, 11, seed) * 100, wy0 = hashInt(13, 17, seed) * 100;
  // Поля высоты и влажности (с лёгким растяжением шума по горизонтали — карта не «квадратная»).
  for (let y = 0; y < height; y++) {
    const ny = (y + 0.5) / height; // 0..1 сверху вниз
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width;
      // бесшовность по горизонтали: искажение по косинусу/синусу угла
      const ang = nx * Math.PI * 2;
      const cx = Math.cos(ang) * 0.5 / Math.PI * P.freq * 2 + wx0; // круг радиуса ~freq/π
      const cy = Math.sin(ang) * 0.5 / Math.PI * P.freq * 2 + wy0;
      const sx = cx * aspect * 0.5, sy = (ny - 0.5) * P.freq * 0.5 + wy0 * 0.0 + 1.7;
      const base = fbm(sx + 3.1, sy + cy * 0.15, seed, 5);
      // искажение береговой линии (domain warp)
      const w1 = fbm(sx * 1.7 + 20, sy * 1.7 + cy * 0.25, seed + 555, 3) - 0.5;
      const w2 = fbm(sx * 1.7 + 40, sy * 1.7 + cy * 0.25, seed + 777, 3) - 0.5;
      let v = fbm((sx + w1 * P.warp) * 1.0 + 11, (sy + w2 * P.warp) * 1.0 + 23, seed + 31, 5);
      let e = (v - 0.5) * 1.9 + 0.5;
      // радиальная маска: к краям карты — океан (суша не упирается в рамку)
      const dx = (nx - 0.5) * 2, dy = (ny - 0.5) * 2;
      const dist = Math.min(1.25, Math.sqrt(dx * dx * 0.92 + dy * dy * 1.08));
      const edge = Math.max(0, Math.min(1, (1.02 - dist) / 0.34));
      const mask = edge * edge * (3 - 2 * edge);
      if (P.ring) {
        // кольцо: суша там, где расстояние от центра близко к радиусу 0.56 (с шумом)
        const rr = 0.56 + (fbm(nx * 3.1 + 2, ny * 3.1 + 5, seed + 91, 3) - 0.5) * 0.28;
        const band = 1 - Math.min(1, Math.abs(dist - rr) / 0.26);
        e = band * 0.85 + e * 0.42;
      } else {
        e = e * (0.62 + 0.38 * mask) + (mask - 0.62) * 0.42;
        if (P.islands > 0) e += (fbm(nx * 7.3 + 5, ny * 7.3 + 9, seed + 131, 3) - 0.5) * P.islands * 0.9;
      }
      if (P.valleys) {
        // речные долины: узкие «низины» по линиям нулевого уровня ridged-шума (вода прорезает сушу)
        const r = Math.abs(fbm(nx * 2.6 + 9, ny * 2.6 + 4, seed + 211, 4) - 0.5) * 2;
        if (r < 0.055) e -= (0.055 - r) * 3.2;
      }
      elev[y * width + x] = e;
      const m = fbm(nx * 3.2 + 50, ny * 3.2 + 70, seed + 401, 4);
      const latBelt = 1 - Math.min(1, Math.abs(ny - 0.5) * 2); // 1 на экваторе, 0 у полюсов
      moist[y * width + x] = Math.max(0, Math.min(1, m * 0.85 + latBelt * 0.22 - (ny < 0.09 || ny > 0.91 ? 0.15 : 0)));
    }
  }
  // вода/суша: порог подбираем так, чтобы доля суши была примерно заданной (0.30–0.46)
  const wantLand = opts.landShare != null ? Math.max(0.05, Math.min(0.85, opts.landShare)) : (tid === 'archipelago' ? 0.3 : 0.4);
  const sorted = Float32Array.from(elev).sort();
  let thr = sorted[Math.min(n - 1, Math.floor(n * (1 - wantLand)))];
  // рамка карты — всегда вода (1 клетка), чтобы берега замыкались и было «море вокруг»
  const isLand = (x, y) => x >= 0 && y >= 0 && x < width && y < height && elev[y * width + x] > thr;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) { grid[i] = 0; continue; }
      if (elev[i] <= thr) { grid[i] = 0; continue; }
      const ny = (y + 0.5) / height;
      const latAbs = Math.abs(ny - 0.5) * 2; // 0 экватор … 1 полюс
      const m = moist[i];
      const h = elev[i];
      // «высота»: центр суши выше (elevation выше порога) → горы; пики на стыках плит (отдельный шум)
      const ridge = fbm((x / width) * 5.1 + 3, (y / height) * 5.1 + 8, seed + 811, 3);
      const high = (h - thr) / (1 - thr + 1e-6) + (ridge - 0.5) * 0.35;
      let b;
      if (latAbs > 0.86) b = 5; // полярные льды/тундра
      else if (high > 0.58) b = 4; // горы
      else if (latAbs > 0.68) b = (m > 0.5 ? 8 : 5); // тайга / тундра
      else if (latAbs < 0.2) b = (m > 0.52 ? 6 : m < 0.3 ? 7 : 2); // джунгли / саванна / леса у экватора
      else if (m < 0.3) b = 3; // пустыня
      else if (m < 0.42) b = 7; // саванна
      else if (m > 0.62 || latAbs > 0.55) b = (latAbs > 0.5 && m > 0.66 ? 8 : 2); // леса / тайга
      else b = 1; // равнины
      grid[i] = b;
    }
  }
  // Убираем одиночные «висячие» клетки суши без соседей (снижает число «сломанных» карт, п. 138).
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (!grid[i]) continue;
      const nb = (grid[i - 1] ? 1 : 0) + (grid[i + 1] ? 1 : 0) + (grid[i - width] ? 1 : 0) + (grid[i + width] ? 1 : 0);
      if (nb === 0) grid[i] = 0;
    }
  }
  let land = 0; const used = new Set();
  let biomes = '';
  const chars = new Array(n);
  for (let i = 0; i < n; i++) { const b = grid[i]; if (b) { land++; used.add(b); } chars[i] = String.fromCharCode(48 + b); }
  biomes = chars.join('');
  const polygons = buildCustomMapPolygons(grid, width, height);
  const tmeta = MAP_TEMPLATES.find((t) => t.id === tid);
  let minX = width, maxX = 0, minY = height, maxY = 0;
  for (let i = 0; i < n; i++) if (grid[i]) { const x = i % width, y = (i / width) | 0; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  const labels = land ? [{ text: tmeta ? tmeta.ru : 'Земля', x: (minX + maxX + 1) / 2, y: (minY + maxY + 1) / 2, size: 16 }] : [];
  return {
    width, height, grid, biomes, polygons, labels,
    template: tid, title: tmeta ? tmeta.ru : 'Карта', seed: String(opts.seed != null ? opts.seed : seed), seedUint: seed,
    stats: { land, landShare: land / n, biomesUsed: used.size, components: polygons.length },
  };
}
