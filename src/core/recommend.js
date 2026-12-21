// Движок рекомендаций для окон «Новая нация» / «Новое племя» (задачи 10–11).
//
// Что делает:
//   1) находит СВЯЗНЫЕ незахваченные области суши (компоненты 4-связности клеток, где
//      biomes[i] > 0 и owner[i] === 0);
//   2) для каждой области считает биомы, выход к воде, соседей (нации по границе) и
//      раздробленность (сколько мелких/разных наций вокруг);
//   3) сопоставляет области с регионами реестра карты (maps/regions/<mapId>.json) и
//      возвращает ТОП-3 региона: счёт 0..100, причины, клетки для подсветки и координаты
//      для перелёта камеры;
//   4) выдаёт 5–8 названий для выбранного региона (государства региона → пул культуры →
//      названия народов), исключая уже занятые имена.
//
// Модуль без DOM: чистые функции, тестируется в Node (tools/test_recommend.mjs).
import { BIOME_NAMES } from '../config/content.js';
import { stateNamesFor, nationNamesFor } from '../config/cultures.js';
import { regionAtCell, maskArray } from './regions.js';

export const RECOMMEND = {
  minAreaCells: 10,       // область меньше — не рассматриваем
  maxAreas: 600,          // предохранитель от лавины мелких областей
  topN: 3,                // сколько регионов рекомендуем
  namesMin: 5,
  namesMax: 8,
};

const isInt = (v) => Number.isInteger(v);
const clamp01 = (v) => (v < 0 ? 0 : (v > 1 ? 1 : v));

function normName(s) {
  return String(s || '').trim().toLowerCase().replace(/ё/g, 'е');
}

// ---------------------------------------------------------------- 1. свободные области
/**
 * Связные незахваченные области суши.
 * @param {object} world — World (gridW, gridH, cellW, cellH, biomes, owner, nations)
 * @param {{ minCells?: number, maxAreas?: number }} [opts]
 * @returns {Array<{id, cells: Uint32Array, size, centroid:{gx,gy,x,y}, bbox:{x0,y0,x1,y1},
 *   biomes: Array<{id,name,share,cells}>, coastShare, borderEdges, borderNations: Array<{id,name,edges,size}>,
 *   neighborsCount, weakNeighbors, fragmentation }>}
 */
export function findFreeAreas(world, opts = {}) {
  const gw = world.gridW | 0, gh = world.gridH | 0, n = gw * gh;
  if (!(gw > 0 && gh > 0) || !world.biomes || !world.owner) return [];
  const minCells = Math.max(1, opts.minCells != null ? opts.minCells | 0 : RECOMMEND.minAreaCells);
  const maxAreas = Math.max(1, opts.maxAreas != null ? opts.maxAreas | 0 : RECOMMEND.maxAreas);
  const biomes = world.biomes, owner = world.owner;
  // Размеры наций (для «слабых соседей»).
  const nationSize = new Map();
  for (let i = 0; i < n; i++) {
    const o = owner[i];
    if (o) nationSize.set(o, (nationSize.get(o) || 0) + 1);
  }
  const nationName = (id) => {
    const nt = world.nations && world.nations[id];
    return (nt && nt.name) || ('Нация ' + id);
  };
  const seen = new Uint8Array(n);
  const queue = new Int32Array(n);
  const areas = [];
  for (let start = 0; start < n; start++) {
    if (seen[start] || !biomes[start] || owner[start] !== 0) continue;
    // BFS
    let qh = 0, qt = 0;
    queue[qt++] = start; seen[start] = 1;
    const cells = [];
    const biomeCounts = new Int32Array(9);
    let sumGx = 0, sumGy = 0, x0 = gw, y0 = gh, x1 = -1, y1 = -1;
    let borderEdges = 0, waterEdges = 0;
    const edgeNations = new Map();
    while (qh < qt) {
      const cur = queue[qh++];
      cells.push(cur);
      const gx = cur % gw, gy = (cur / gw) | 0;
      sumGx += gx; sumGy += gy;
      if (gx < x0) x0 = gx; if (gx > x1) x1 = gx;
      if (gy < y0) y0 = gy; if (gy > y1) y1 = gy;
      const b = biomes[cur];
      if (b >= 0 && b < 9) biomeCounts[b]++;
      // 4 соседа: граница области — всё, что не входит в область (вода, чужое владение, кромка карты)
      for (let d = 0; d < 4; d++) {
        let nb;
        if (d === 0) nb = gx > 0 ? cur - 1 : -1;
        else if (d === 1) nb = gx < gw - 1 ? cur + 1 : -1;
        else if (d === 2) nb = gy > 0 ? cur - gw : -1;
        else nb = gy < gh - 1 ? cur + gw : -1;
        if (nb < 0) { borderEdges++; waterEdges++; continue; } // кромка карты — как вода
        const o = owner[nb];
        const isLand = biomes[nb] > 0;
        if (!isLand) { borderEdges++; waterEdges++; continue; }
        if (o !== 0) {
          borderEdges++;
          edgeNations.set(o, (edgeNations.get(o) || 0) + 1);
          continue;
        }
        if (!seen[nb]) { seen[nb] = 1; queue[qt++] = nb; }
      }
    }
    if (cells.length < minCells) continue;
    const size = cells.length;
    const biomesList = [];
    for (let b = 1; b <= 8; b++) {
      if (biomeCounts[b] > 0) biomesList.push({ id: b, name: BIOME_NAMES[b] || ('Биом ' + b), cells: biomeCounts[b], share: biomeCounts[b] / size });
    }
    biomesList.sort((a, b2) => b2.cells - a.cells);
    const borderNations = [...edgeNations.entries()]
      .map(([id, edges]) => ({ id, name: nationName(id), edges, size: nationSize.get(id) || 0 }))
      .sort((a, b2) => b2.edges - a.edges);
    const neighborsCount = borderNations.length;
    const weakNeighbors = borderNations.filter((x) => x.size <= 40).length;
    // Раздробленность окружения 0..1: много разных соседей на границе + среди них есть мелкие.
    let fragmentation = 0;
    if (neighborsCount > 0) {
      const topEdges = borderNations[0].edges;
      const spread = 1 - topEdges / Math.max(1, borderNations.reduce((s, x) => s + x.edges, 0));
      const many = clamp01((neighborsCount - 1) / 5);
      const weak = clamp01(weakNeighbors / Math.max(1, neighborsCount));
      fragmentation = clamp01(0.45 * spread + 0.35 * many + 0.20 * weak);
    }
    const cgx = sumGx / size, cgy = sumGy / size;
    const cw = world.cellW || 1, ch = world.cellH || 1;
    areas.push({
      id: areas.length,
      cells: Uint32Array.from(cells),
      size,
      centroid: { gx: cgx, gy: cgy, x: (cgx + 0.5) * cw, y: (cgy + 0.5) * ch },
      bbox: { x0, y0, x1, y1 },
      biomes: biomesList,
      coastShare: borderEdges > 0 ? waterEdges / borderEdges : 0,
      borderEdges,
      borderNations,
      neighborsCount,
      weakNeighbors,
      fragmentation,
    });
    if (areas.length >= maxAreas) break;
  }
  areas.sort((a, b2) => b2.size - a.size);
  return areas;
}

// ---------------------------------------------------------------- 2. связь областей с регионами
/** Раскладывает области по регионам: для каждого региона — сколько свободных клеток и лучшая связная область. */
function collectRegionStats(world, reg, areas) {
  const n = (world.gridW | 0) * (world.gridH | 0);
  const mask = maskArray(reg);
  const stats = reg.regions.map((r) => ({
    region: r, freeCells: 0, ownedCells: 0, best: null, bestCells: 0,
    chunks: [], ownerIds: new Set(),
  }));
  // одноразовый проход по владельцам внутри регионов
  const owner = world.owner;
  if (owner && mask) {
    for (let i = 0; i < n; i++) {
      const ri = mask[i];
      if (ri && owner[i]) { stats[ri - 1].ownedCells++; stats[ri - 1].ownerIds.add(owner[i]); }
    }
  }
  const cw = world.cellW || 1, ch = world.cellH || 1;
  for (const area of areas) {
    const per = new Map(); // ri → { cells: number[], }
    for (let k = 0; k < area.cells.length; k++) {
      const idx = area.cells[k];
      const ri = mask ? mask[idx] : 0;
      if (!ri) continue;
      const st = stats[ri - 1];
      if (!st) continue;
      st.freeCells++;
      let p = per.get(ri);
      if (!p) { p = []; per.set(ri, p); }
      p.push(idx);
    }
    for (const [ri, cells] of per) {
      const st = stats[ri - 1];
      // суммарный вклад области в регион (для выбора лучшей связной области)
      st.chunks.push({ area, cells: Uint32Array.from(cells), count: cells.length });
      // область может заходить в регион несколькими кусками: лучший кусок = максимум по региону
      if (cells.length > st.bestCells) {
        st.bestCells = cells.length;
        st.best = { area, cells: Uint32Array.from(cells), count: cells.length, centroid: chunkCentroid(cells, world.gridW, cw, ch) };
      }
    }
  }
  return stats;
}

function chunkCentroid(cells, gw, cw, ch) {
  let sx = 0, sy = 0;
  for (let k = 0; k < cells.length; k++) { sx += cells[k] % gw; sy += (cells[k] / gw) | 0; }
  const gx = sx / cells.length, gy = sy / cells.length;
  return { gx, gy, x: (gx + 0.5) * cw, y: (gy + 0.5) * ch };
}

/**
 * Граница конкретного куска (связной свободной части региона): вода, нации-соседи.
 * Клетки свободной суши за пределами куска (соседние регионы) границей не считаются.
 */
export function chunkContext(cells, world, nationSize = null) {
  const gw = world.gridW | 0, gh = world.gridH | 0;
  const biomes = world.biomes, owner = world.owner;
  let borderEdges = 0, waterEdges = 0;
  const edgeNations = new Map();
  for (let k = 0; k < cells.length; k++) {
    const cur = cells[k];
    const gx = cur % gw, gy = (cur / gw) | 0;
    for (let d = 0; d < 4; d++) {
      let nb;
      if (d === 0) nb = gx > 0 ? cur - 1 : -1;
      else if (d === 1) nb = gx < gw - 1 ? cur + 1 : -1;
      else if (d === 2) nb = gy > 0 ? cur - gw : -1;
      else nb = gy < gh - 1 ? cur + gw : -1;
      if (nb < 0) { borderEdges++; waterEdges++; continue; }
      if (biomes[nb] === 0) { borderEdges++; waterEdges++; continue; }
      const o = owner[nb];
      if (o !== 0) { borderEdges++; edgeNations.set(o, (edgeNations.get(o) || 0) + 1); }
    }
  }
  const nationName = (id) => {
    const nt = world.nations && world.nations[id];
    return (nt && nt.name) || ('Нация ' + id);
  };
  const borderNations = [...edgeNations.entries()]
    .map(([id, edges]) => ({ id, name: nationName(id), edges, size: nationSize ? (nationSize.get(id) || 0) : 0 }))
    .sort((a, b2) => b2.edges - a.edges);
  return {
    borderEdges,
    coastShare: borderEdges > 0 ? waterEdges / borderEdges : 0,
    borderNations,
    neighborsCount: borderNations.length,
    weakNeighbors: borderNations.filter((x) => x.size > 0 && x.size <= 40).length,
  };
}

/** Итоговый счёт региона 0..100 и человекочитаемые причины. */
function scoreCandidate(st, world, nationSize = null) {
  const region = st.region;
  const regionArea = Math.max(1, st.region.area || (st.freeCells + st.ownedCells) || 1);
  const best = st.best;
  if (!best || best.count < 1) return null;
  const bestArea = st.best.area;
  const freeShare = clamp01(st.freeCells / regionArea);
  // Главное: насколько крупная связная свободная область помещается в регион.
  const chunkShare = clamp01(best.count / regionArea);
  const chunkRel = clamp01(best.count / Math.max(1, bestArea.size));
  // Вода и соседи — по границе самого куска внутри региона.
  const cc = chunkContext(best.cells, world, nationSize);
  const coast = clamp01(cc.coastShare);
  // Биомы: пригодность (равнины/леса/саванна/джунгли лучше пустыни/гор/льдов) и разнообразие.
  const good = new Set([1, 2, 6, 7]);
  let goodShare = 0, biomeDiversity = 0;
  for (const b of bestArea.biomes) {
    if (good.has(b.id)) goodShare += b.share;
  }
  biomeDiversity = clamp01((bestArea.biomes.length - 1) / 3);
  // Соседи: 1–3 нации рядом — хорошо (есть с кем взаимодействовать); полная пустота или толпа — хуже.
  const nc = cc.neighborsCount;
  const neighborFactor = nc === 0 ? 0.45 : (nc <= 3 ? 1 : Math.max(0.4, 1 - (nc - 3) * 0.1));
  // Раздробленность окружения 0..1: много разных соседей на границе куска + среди них есть мелкие.
  let frag = 0;
  if (nc > 0) {
    const totalEdges = cc.borderNations.reduce((s, x) => s + x.edges, 0);
    const spread = 1 - cc.borderNations[0].edges / Math.max(1, totalEdges);
    const many = clamp01((nc - 1) / 5);
    const weak = clamp01(cc.weakNeighbors / Math.max(1, nc));
    frag = clamp01(0.45 * spread + 0.35 * many + 0.20 * weak);
  }
  // Занятость самого региона: если регион уже плотно захвачен — минус.
  const occupied = clamp01(st.ownedCells / regionArea);

  let score = 0;
  score += 38 * chunkShare;                          // связная свободная область в регионе
  score += 14 * freeShare;                           // сколько всего свободно в регионе
  score += 10 * coast;                               // выход к воде
  score += 8 * goodShare + 4 * biomeDiversity;       // пригодные и разнообразные биомы
  score += 10 * neighborFactor;                      // соседи
  score += 10 * frag;                                // раздробленность соседей
  score += 6 * chunkRel;                             // область целиком лежит в регионе
  score -= 12 * occupied;                            // регион уже занят другими
  score = Math.max(0, Math.min(100, Math.round(score)));

  const reasons = [];
  reasons.push(`свободная область ${best.count} кл. (${Math.round(chunkShare * 100)}% региона, ${Math.round(freeShare * 100)}% свободно)`);
  if (bestArea.biomes.length) {
    reasons.push('биомы: ' + bestArea.biomes.slice(0, 3).map((b) => `${b.name} ${Math.round(b.share * 100)}%`).join(', '));
  }
  if (coast >= 0.08) reasons.push(`выход к воде: ${Math.round(coast * 100)}% границы`);
  if (nc === 0) reasons.push('соседей нет — можно расти свободно');
  else {
    const names = cc.borderNations.slice(0, 3).map((x) => x.name).join(', ');
    reasons.push(`соседи: ${nc} (${names}${nc > 3 ? '…' : ''})`);
    if (cc.weakNeighbors > 0) reasons.push(`слабых соседей: ${cc.weakNeighbors}`);
    if (frag >= 0.45) reasons.push(`раздробленное окружение (${Math.round(frag * 100)}%)`);
  }
  if (st.ownedCells > 0) {
    reasons.push(`в регионе уже ${st.ownerIds.size} нац${st.ownerIds.size === 1 ? 'ия' : 'ий'}, занято ${Math.round(occupied * 100)}%`);
  }
  return {
    regionId: region.id,
    ru: region.ru,
    culture: region.culture || null,
    score,
    regionArea,
    freeCells: st.freeCells,
    freeShare,
    chunkCells: best.count,
    chunkShare,
    chunkRel,
    coast,
    goodShare,
    biomeDiversity,
    neighborsCount: nc,
    weakNeighbors: cc.weakNeighbors,
    fragmentation: frag,
    occupied,
    neighbors: cc.borderNations.slice(0, 6).map((x) => ({ id: x.id, name: x.name, edges: x.edges, size: x.size })),
    regionNations: st.ownerIds.size,
    biomes: bestArea.biomes.slice(0, 4).map((b) => ({ id: b.id, name: b.name, share: b.share })),
    reasons,
    center: best.centroid,
    highlightCells: best.cells,
    highlightAreaId: bestArea.id,
  };
}

/**
 * ТОП-N рекомендуемых регионов для основания новой нации/племени.
 * @param {object} world — World
 * @param {object|null} registry — реестр карты (loadRegionRegistry)
 * @param {{ topN?: number, minCells?: number, maxAreas?: number, areas?: Array }} [opts]
 * @returns {{ ok: boolean, reason?: string, topN: number, totalFreeCells: number, areasCount: number,
 *   candidates: Array<object>, areas: Array<object> }}
 */
export function recommendRegions(world, registry, opts = {}) {
  const topN = Math.max(1, opts.topN != null ? opts.topN | 0 : RECOMMEND.topN);
  const empty = { ok: false, topN, totalFreeCells: 0, areasCount: 0, candidates: [], areas: [] };
  if (!world || !world.gridW || !registry || !Array.isArray(registry.regions) || !registry.regions.length) {
    return { ...empty, reason: 'no-registry' };
  }
  if (registry.gridW !== world.gridW || registry.gridH !== world.gridH) {
    return { ...empty, reason: 'grid-mismatch' };
  }
  const areas = opts.areas || findFreeAreas(world, opts);
  const totalFreeCells = areas.reduce((s, a) => s + a.size, 0);
  if (!areas.length) return { ...empty, reason: 'no-free-land', areas: [] };
  const stats = collectRegionStats(world, registry, areas);
  // размеры наций (для «слабых соседей» куска)
  const nationSize = new Map();
  const ownerArr = world.owner;
  if (ownerArr) for (let i = 0; i < ownerArr.length; i++) { const o = ownerArr[i]; if (o) nationSize.set(o, (nationSize.get(o) || 0) + 1); }
  const candidates = [];
  for (const st of stats) {
    const c = scoreCandidate(st, world, nationSize);
    if (c && c.chunkCells > 0) candidates.push(c);
  }
  candidates.sort((a, b) => b.score - a.score || b.chunkCells - a.chunkCells || b.freeCells - a.freeCells);
  return {
    ok: candidates.length > 0,
    reason: candidates.length ? undefined : 'no-region-overlap',
    topN,
    totalFreeCells,
    areasCount: areas.length,
    candidates: candidates.slice(0, topN),
    allCandidatesCount: candidates.length,
    areas,
  };
}

// ---------------------------------------------------------------- 3. названия для региона
/** Детерминированный «сдвиг» по строке (чтобы список имён не был всегда одинаковым). */
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * 5–8 названий для региона: сам регион, государства региона, пул культуры (государства/народы).
 * Уже существующие (и исчезнувшие, если excludeDead) имена исключаются.
 * @param {object} registry
 * @param {string|object} regionOrId — id региона или объект региона
 * @param {{ world?: object, exclude?: Iterable<string>, excludeDead?: boolean, seed?: number, min?: number, max?: number }} [opts]
 * @returns {string[]}
 */
export function suggestRegionNames(registry, regionOrId, opts = {}) {
  const region = typeof regionOrId === 'string'
    ? (registry && Array.isArray(registry.regions) ? registry.regions.find((r) => r && r.id === regionOrId) : null)
    : regionOrId;
  if (!region) return [];
  const min = Math.max(1, opts.min != null ? opts.min | 0 : RECOMMEND.namesMin);
  const max = Math.max(min, opts.max != null ? opts.max | 0 : RECOMMEND.namesMax);
  const taken = new Set();
  const addTaken = (nm) => { const k = normName(nm); if (k) taken.add(k); };
  if (opts.exclude) for (const nm of opts.exclude) addTaken(nm);
  const world = opts.world || null;
  if (world) {
    for (const id of Object.keys(world.nations || {})) addTaken(world.nations[id] && world.nations[id].name);
    if (opts.excludeDead !== false) {
      for (const d of (world.deadNations || [])) addTaken(d && d.name);
    }
  }
  // Источники по приоритету: регион → государства региона → пул «государства» → пул «народы».
  // Алиасы в скобках: имя региона («Бохай (Пархэ)», «Тибет (У-Цанг)») оставляем как есть (если не длиннее 34),
  // а у государств региона отбрасываем уточнение в скобках («Бруней (султанат)» → «Бруней»).
  const aliasBase = (nm) => String(nm || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  const regionRuRaw = String(region.ru || '').trim();
  // Слишком длинное имя региона сокращаем: перечисление — до первого имени, фразу — до слов в пределах 34 знаков.
  let regionShort = regionRuRaw.length > 34 ? regionRuRaw.split(',')[0].trim() : regionRuRaw;
  if (regionShort.length > 34) {
    const words = regionShort.split(/\s+/);
    let acc = '';
    for (const wd of words) {
      const cand = acc ? acc + ' ' + wd : wd;
      if (cand.length > 34) break;
      acc = cand;
    }
    if (acc) regionShort = acc;
  }
  const srcRegion = [regionShort];
  const srcStates = (region.states || []).map((s) => s && s.ru).map(aliasBase).filter(Boolean);
  const srcCultureStates = stateNamesFor(region.culture || null) || [];
  const srcCultureNations = nationNamesFor(region.culture || null) || [];
  const rot = (arr, off) => {
    const a = arr.filter(Boolean);
    if (!a.length) return [];
    const k = ((off % a.length) + a.length) % a.length;
    return a.slice(k).concat(a.slice(0, k));
  };
  const seed = (opts.seed != null ? opts.seed : 0) + hashStr(String(region.id || region.ru || 'r'));
  const ordered = [
    ...rot(srcRegion, 0),
    ...rot(srcStates, seed % 3),
    ...rot(srcCultureStates, (seed >>> 3) % 7),
    ...rot(srcCultureNations, (seed >>> 7) % 7),
  ];
  const out = [];
  const used = new Set();
  for (const nm of ordered) {
    const k = normName(nm);
    if (!k || used.has(k) || taken.has(k)) continue;
    const clean = String(nm).trim();
    // Слишком длинные описательные конструкции (палео-регионы) для имени нации не берём;
    // скобки допустимы только у имени самого региона.
    if (clean.length > 34 || (clean.includes('(') && nm !== regionRuRaw)) continue;
    used.add(k);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

/** Короткая строка-сводка для отчёта/летописи (не для UI-обязательств). */
export function describeCandidate(c) {
  if (!c) return '';
  return `${c.ru}: ${c.score}/100 — ${c.reasons.join('; ')}`;
}
