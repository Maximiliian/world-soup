// Работа с цветами без внешних зависимостей.

export function hexToRgb(hex) {
  let h = String(hex || '#888888').replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  const n = parseInt(h, 16);
  if (Number.isNaN(n)) return [136, 136, 136];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(r, g, b) {
  const f = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${f(r)}${f(g)}${f(b)}`;
}

export function mixRgb(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

export function shadeRgb(rgb, f) {
  // f < 0 темнее, f > 0 светлее
  if (f >= 0) return mixRgb(rgb, [255, 255, 255], Math.min(1, f));
  return mixRgb(rgb, [0, 0, 0], Math.min(1, -f));
}

export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  s = Math.max(0, Math.min(1, s));
  l = Math.max(0, Math.min(1, l));
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255];
}

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

export function randomVividColor(rng, avoidHs = []) {
  for (let tries = 0; tries < 24; tries++) {
    const h = Math.floor(rng.next() * 360);
    let clash = false;
    for (const ah of avoidHs) {
      const d = Math.abs(((h - ah + 540) % 360) - 180);
      if (d > 150) { clash = true; break; }
    }
    if (clash) continue;
    const s = 0.55 + rng.next() * 0.3;
    const l = 0.42 + rng.next() * 0.16;
    const [r, g, b] = hslToRgb(h, s, l);
    return { hex: rgbToHex(r, g, b), hue: h };
  }
  const [r, g, b] = hslToRgb(rng.next() * 360, 0.65, 0.5);
  return { hex: rgbToHex(r, g, b), hue: 0 };
}

export function textColorFor(hex) {
  const [r, g, b] = hexToRgb(hex);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 150 ? '#132a30' : '#ffffff';
}

export function withAlpha(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function darken(hex, amount = 0.35) {
  const [r, g, b] = hexToRgb(hex);
  const c = shadeRgb([r, g, b], -amount);
  return rgbToHex(c[0], c[1], c[2]);
}

export function lighten(hex, amount = 0.3) {
  const [r, g, b] = hexToRgb(hex);
  const c = shadeRgb([r, g, b], amount);
  return rgbToHex(c[0], c[1], c[2]);
}
