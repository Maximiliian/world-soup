// Детерминированный ГПСЧ (mulberry32) с хелперами.

export class RNG {
  constructor(seed = 1) {
    this.s = (seed >>> 0) || 1;
  }
  next() {
    let t = (this.s += 0x6D2B79F5) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min, max) { // inclusive
    return Math.floor(this.next() * (max - min + 1)) + min;
  }
  pick(arr) {
    if (!arr || !arr.length) return undefined;
    return arr[Math.floor(this.next() * arr.length)];
  }
  shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  weighted(entries) { // entries: [{key, weight}]
    let total = 0;
    for (const e of entries) if (e.weight > 0) total += e.weight;
    if (total <= 0) return null;
    let r = this.next() * total;
    for (const e of entries) {
      if (e.weight <= 0) continue;
      r -= e.weight;
      if (r <= 0) return e.key;
    }
    return entries[entries.length - 1].key;
  }
}

let uidCounter = 0;
export function uid(prefix = 'id') {
  uidCounter++;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter}`;
}

export function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

export function randomSeed() {
  return (Math.random() * 0x7FFFFFFF) >>> 0;
}
