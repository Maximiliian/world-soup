// Векторные операции: изолинии (marching squares), границы владений, подписи (polylabel).

export function polygonArea(pts) {
  let s = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s * 0.5;
}

export function pointInPolygon(x, y, ring) {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function rdpOpen(points, eps) {
  const n = points.length;
  if (n < 3) return points.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  const eps2 = eps * eps;
  while (stack.length) {
    const [i, j] = stack.pop();
    if (j <= i + 1) continue;
    const ax = points[i][0], ay = points[i][1];
    const bx = points[j][0], by = points[j][1];
    const dx = bx - ax, dy = by - ay;
    const den = dx * dx + dy * dy;
    let maxD = -1, maxK = -1;
    for (let k = i + 1; k < j; k++) {
      const px = points[k][0], py = points[k][1];
      let d;
      if (den === 0) d = (px - ax) ** 2 + (py - ay) ** 2;
      else {
        const cross = dy * px - dx * py + bx * ay - by * ax;
        d = (cross * cross) / den;
      }
      if (d > maxD) { maxD = d; maxK = k; }
    }
    if (maxD > eps2) {
      keep[maxK] = 1;
      stack.push([i, maxK], [maxK, j]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i]);
  return out;
}

export function simplifyClosed(points, eps) {
  const n = points.length;
  if (n < 8 || eps <= 0) return points.slice();
  let ia = 0;
  let best = -1, ib = 0;
  for (let i = 0; i < n; i++) {
    const d = (points[i][0] - points[ia][0]) ** 2 + (points[i][1] - points[ia][1]) ** 2;
    if (d > best) { best = d; ib = i; }
  }
  ia = 0; best = -1;
  for (let i = 0; i < n; i++) {
    const d = (points[i][0] - points[ib][0]) ** 2 + (points[i][1] - points[ib][1]) ** 2;
    if (d > best) { best = d; ia = i; }
  }
  if (ia === ib) return points.slice();
  const c1 = [], c2 = [];
  for (let k = 0; k < (ib - ia + n) % n + 1; k++) c1.push(points[(ia + k) % n]);
  for (let k = 0; k < (ia - ib + n) % n + 1; k++) c2.push(points[(ib + k) % n]);
  const s1 = rdpOpen(c1, eps), s2 = rdpOpen(c2, eps);
  s1.pop(); s2.pop();
  return s1.concat(s2);
}

export function chaikinClosed(points, iterations = 1) {
  let pts = points;
  for (let it = 0; it < iterations; it++) {
    const out = new Array(pts.length * 2);
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      out[2 * i] = [0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]];
      out[2 * i + 1] = [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]];
    }
    pts = out;
  }
  return pts;
}

// Изолинии по полю field (Float32Array шириной w, высотой h; узлы в точках (x, y)).
// Возвращает замкнутые петли [[x,y], ...] в координатах узлов.
export function marchingSquares(field, w, h, iso = 0.5) {
  const segs = [];
  const at = (x, y) => field[y * w + x];
  const add = (p, q) => segs.push([p[0], p[1], q[0], q[1]]);
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const a = at(x, y), b = at(x + 1, y), c = at(x + 1, y + 1), d = at(x, y + 1);
      const ha = a >= iso, hb = b >= iso, hc = c >= iso, hd = d >= iso;
      const ca = (ha ? 1 : 0) | (hb ? 2 : 0) | (hc ? 4 : 0) | (hd ? 8 : 0);
      if (ca === 0 || ca === 15) continue;
      let T, R, B, L;
      if (ha !== hb) T = [x + (iso - a) / (b - a), y];
      if (hb !== hc) R = [x + 1, y + (iso - b) / (c - b)];
      if (hd !== hc) B = [x + (iso - d) / (c - d), y + 1];
      if (ha !== hd) L = [x, y + (iso - a) / (d - a)];
      switch (ca) {
        case 1: add(L, T); break;
        case 2: add(T, R); break;
        case 3: add(L, R); break;
        case 4: add(R, B); break;
        case 5:
          if ((a + b + c + d) * 0.25 >= iso) { add(T, R); add(L, B); }
          else { add(L, T); add(R, B); }
          break;
        case 6: add(T, B); break;
        case 7: add(L, B); break;
        case 8: add(B, L); break;
        case 9: add(T, B); break;
        case 10:
          if ((a + b + c + d) * 0.25 >= iso) { add(L, T); add(R, B); }
          else { add(T, R); add(L, B); }
          break;
        case 11: add(R, B); break;
        case 12: add(L, R); break;
        case 13: add(T, R); break;
        case 14: add(T, L); break;
      }
    }
  }
  return stitchSegments(segs);
}

function stitchSegments(segs) {
  const key = (x, y) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
  const adj = new Map();
  const addAdj = (k, i, other) => {
    let a = adj.get(k);
    if (!a) { a = []; adj.set(k, a); }
    a.push([i, other[0], other[1]]);
  };
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    addAdj(key(s[0], s[1]), i, [s[2], s[3]]);
    addAdj(key(s[2], s[3]), i, [s[0], s[1]]);
  }
  const used = new Uint8Array(segs.length);
  const loops = [];
  for (let si = 0; si < segs.length; si++) {
    if (used[si]) continue;
    used[si] = 1;
    const s = segs[si];
    const sk = key(s[0], s[1]);
    const pts = [[s[0], s[1]]];
    let cx = s[2], cy = s[3];
    let guard = 0;
    while (guard++ < 1e6) {
      pts.push([cx, cy]);
      if (key(cx, cy) === sk) { pts.pop(); break; }
      const list = adj.get(key(cx, cy));
      let next = null;
      if (list) {
        for (const cand of list) {
          if (!used[cand[0]]) { next = cand; break; }
        }
      }
      if (!next) break;
      used[next[0]] = 1;
      cx = next[1]; cy = next[2];
    }
    if (pts.length >= 3) loops.push(pts);
  }
  return loops;
}

// Петли границ владений: между клетками с разным значением (0 = вне/вода).
// Значения возвращаются в координатах углов клеток (клетка (x,y) = квадрат [x,x+1]x[y,y+1]).
// Возвращает [{value, pts}] — только замкнутые петли.
export function extractBoundaryLoops(getValue, w, h) {
  const segs = [];
  const push = (v, x1, y1, x2, y2) => segs.push([v, x1, y1, x2, y2]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = getValue(x, y);
      if (!v) continue;
      if (getValue(x, y - 1) !== v) push(v, x, y, x + 1, y);
      if (getValue(x, y + 1) !== v) push(v, x + 1, y + 1, x, y + 1);
      if (getValue(x - 1, y) !== v) push(v, x, y + 1, x, y);
      if (getValue(x + 1, y) !== v) push(v, x + 1, y, x + 1, y + 1);
    }
  }
  // группируем по value
  const byValue = new Map();
  for (const s of segs) {
    let arr = byValue.get(s[0]);
    if (!arr) { arr = []; byValue.set(s[0], arr); }
    arr.push([s[1], s[2], s[3], s[4]]);
  }
  const out = [];
  for (const [value, list] of byValue) {
    // stitch
    const key = (x, y) => `${x},${y}`;
    const adj = new Map();
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const ka = key(s[0], s[1]), kb = key(s[2], s[3]);
      if (!adj.has(ka)) adj.set(ka, []);
      if (!adj.has(kb)) adj.set(kb, []);
      adj.get(ka).push([i, s[2], s[3]]);
      adj.get(kb).push([i, s[0], s[1]]);
    }
    const used = new Uint8Array(list.length);
    for (let i = 0; i < list.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const s = list[i];
      const sk = key(s[0], s[1]);
      const pts = [[s[0], s[1]]];
      let cx = s[2], cy = s[3];
      let guard = 0;
      while (guard++ < 1000000) {
        pts.push([cx, cy]);
        if (key(cx, cy) === sk) { pts.pop(); break; }
        // На перекрёстке (диагональные клетки) выбираем ребро, которое «закрывает» угол
        const list2 = adj.get(key(cx, cy));
        let next = null;
        if (list2) {
          for (const cand of list2) if (!used[cand[0]]) { next = cand; break; }
        }
        if (!next) break;
        used[next[0]] = 1;
        cx = next[1]; cy = next[2];
      }
      if (pts.length >= 4) out.push({ value, pts });
    }
  }
  return out;
}

// Крупнейшая связная компонента области, где valueFn(x,y) === wanted.
export function largestComponent(valueFn, w, h) {
  const seen = new Int32Array(w * h).fill(-1);
  let best = null;
  const queue = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (seen[idx] !== -1) continue;
      if (!valueFn(x, y)) { seen[idx] = -2; continue; }
      let sp = 0, cnt = 0, head = 0, tail = 0;
      stack[sp++] = idx; seen[idx] = 1;
      while (sp > 0) {
        const cur = stack[--sp];
        queue[tail++] = cur; cnt++;
        const cy = Math.floor(cur / w), cx = cur - cy * w;
        const nb = [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]];
        for (const [nx, ny] of nb) {
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const ni = ny * w + nx;
          if (seen[ni] !== -1) continue;
          if (valueFn(nx, ny)) { seen[ni] = 1; stack[sp++] = ni; }
          else seen[ni] = -2;
        }
      }
      if (!best || cnt > best.count) {
        best = { count: cnt, cells: Array.from(queue.subarray(0, tail)) };
      }
    }
  }
  return best;
}

// Полюс недоступности: клетка крупнейшей компоненты, максимально удалённая от края.
// Возвращает {x, y, radius} в координатах клеток (центр клетки).
export function polylabelForComponent(cells, w, h) {
  if (!cells || !cells.length) return { x: 0, y: 0, radius: 0 };
  const total = w * h;
  const dist = new Int32Array(total).fill(-1);
  const queue = new Int32Array(cells.length + total);
  let head = 0, tail = 0;
  // очередь BFS: все клетки компоненты — источники, но BFS от границы
  // Отметим клетки компоненты как 0 и запустим BFS только по ним.
  const inComp = new Uint8Array(total);
  for (const c of cells) inComp[c] = 1;
  for (const c of cells) { dist[c] = 0; queue[tail++] = c; }
  // Настоящие границы: клетки компоненты, у которых сосед вне компоненты/карты.
  // Проще: инициализировать BFS от «внешних» клеток нулём нельзя; используем подход
  // с двумя проходами (расстояние до ближайшей не-компоненты в 4-связности).
  const INF = 1 << 30;
  for (const c of cells) dist[c] = INF;
  for (const c of cells) {
    const cy = (c / w) | 0, cx = c - cy * w;
    const edge = cx === 0 || cy === 0 || cx === w - 1 || cy === h - 1 ||
      !inComp[c - 1] || !inComp[c + 1] || !inComp[c - w] || !inComp[c + w];
    if (edge) { dist[c] = 1; queue[tail++] = c; }
  }
  head = 0;
  while (head < tail) {
    const cur = queue[head++];
    const cy = (cur / w) | 0, cx = cur - cy * w;
    const d = dist[cur] + 1;
    const nb = [cx > 0 ? cur - 1 : -1, cx < w - 1 ? cur + 1 : -1, cy > 0 ? cur - w : -1, cy < h - 1 ? cur + w : -1];
    for (const ni of nb) {
      if (ni < 0 || !inComp[ni]) continue;
      if (dist[ni] > d) { dist[ni] = d; queue[tail++] = ni; }
    }
  }
  let bestC = cells[0], bestD = -1;
  for (const c of cells) {
    if (dist[c] > bestD) { bestD = dist[c]; bestC = c; }
    // при равенстве — ближе к центроиду компоненты
  }
  const cy = (bestC / w) | 0, cx = bestC - cy * w;
  return { x: cx + 0.5, y: cy + 0.5, radius: bestD };
}
