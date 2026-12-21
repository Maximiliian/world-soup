// Процедурные гербы наций (п. 12): щит цвета нации с эмблемой по черте лидера,
// происхождению и вере. Детерминированы по нации: одна нация — один герб.
// Задача 16: если в локальной библиотеке (heraldryLibrary.js) для культуры/года нации есть герб,
// используется он (тот же бокс и размер, что у процедурного); нет данных/ошибка загрузки → процедурный.
// Чистые функции (работают и в Node для тестов) + DOM-хелперы для интерфейса и карты.
import { hexToRgb, rgbToHsl, hslToRgb, rgbToHex, darken, lighten } from '../core/colors.js';
import { pickHeraldryForNation, heraldryFileUrl, heraldryRecordCaption } from './heraldryLibrary.js';

function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function colorDist(a, b) {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
}

const TRAIT_EMBLEM = {
  conqueror: 'sword', expansionist: 'arrow', the_great: 'crown', divisive: 'bolt',
  isolationist: 'tower', uniter: 'rings', peaceful: 'leaf', tolerant: 'scales',
  zealous: 'flame', useless: 'dot', coward: 'diamond',
};
const FAITH_EMBLEMS = ['sun', 'star', 'moon', 'diamond'];
const DIVISIONS = ['plain', 'fess', 'pale', 'chief', 'bend', 'chevron', 'cross', 'saltire', 'quarterly', 'paly', 'barry', 'plain'];
const TRAIT_MOTTOS = {
  conqueror: (n) => `Vincit ${n}`, expansionist: (n) => `Plus ultra ${n}`,
  the_great: (n) => `Gloria ${n}`, divisive: (n) => `Divide ${n}`,
  isolationist: (n) => `Domus ${n}`, uniter: (n) => `Unus pro ${n}`,
  peaceful: (n) => `Pax et ${n}`, tolerant: (n) => `Omnes pro ${n}`,
  zealous: (n) => `Fides ${n}`, useless: (n) => `Sic ${n}`, coward: (n) => `Cave ${n}`,
};

const SHIELD_PATH = 'M5 2 H27 V13.5 C27 21.5 21.4 27.4 16 31.8 C10.6 27.4 5 21.5 5 13.5 Z';

export function nationMotto(nation, world) {
  const name = (nation && nation.name ? String(nation.name) : 'Нация').trim();
  if (!nation) return '';
  if (nation.isTribe) return `Terra ${name}`;
  const traitId = nation.leader && nation.leader.traits && nation.leader.traits[0];
  const fn = TRAIT_MOTTOS[traitId];
  if (fn) return fn(name);
  return `Vivat ${name}`;
}

function monogramOf(name) {
  const parts = String(name || '?').trim().split(/[\s-]+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return parts[0].slice(0, 2).toUpperCase();
}

// Все параметры герба: цвета, деление поля, эмблема, девиз.
export function nationHeraldry(nation, world, opts = {}) {
  const n = nation || { name: 'Нация', color: '#888888' };
  // Герб из локальной библиотеки (задача 16): только для настоящих наций и если индекс уже загружен.
  let library = null, coatUrl = null, caption = '';
  if (!opts.procedural && nation && !n.isTribe) {
    try {
      library = pickHeraldryForNation(world, n, {});
      coatUrl = library ? heraldryFileUrl(library) : null;
      caption = library ? heraldryRecordCaption(library) : '';
      if (!coatUrl) library = null;
    } catch { library = null; coatUrl = null; caption = ''; }
  }
  const orig = world && world.origins && n.originId != null ? world.origins[n.originId] : null;
  const faith = world && world.faiths && n.faithId != null ? world.faiths[n.faithId] : null;
  const traitId = (n.leader && n.leader.traits && n.leader.traits[0]) || '';
  const base = /^#[0-9a-f]{6}$/i.test(n.color || '') ? n.color : '#7a8a8f';
  const baseRgb = hexToRgb(base);
  const [bh, bs, bl] = rgbToHsl(baseRgb[0], baseRgb[1], baseRgb[2]);
  const isLight = bl > 0.58;
  // Металл эмблемы: на тёмном поле — золото, на светлом — тёмная бронза/чернила.
  const metal = isLight ? '#22343a' : (hashStr(String(n.name || '') + ':' + traitId) % 3 === 0 ? '#e9edf0' : '#f3c75a');
  const ink = isLight ? '#f6f2e6' : '#0c1c20';

  // Акцент деления: цвет происхождения, если он заметно отличается, иначе сдвиг оттенка цвета нации.
  let accent;
  const origRgb = orig ? hexToRgb(orig.color) : null;
  if (origRgb && colorDist(origRgb, baseRgb) > 110) accent = orig.color;
  else {
    const [ah, as, al] = isLight ? [bh + 0.5, Math.min(1, bs + 0.15), Math.max(0.22, bl - 0.32)] : [bh + 0.5, Math.min(1, bs + 0.1), Math.min(0.86, Math.max(0.62, bl + 0.28))];
    accent = rgbToHex(...hslToRgb(ah, as, al));
  }
  if (colorDist(hexToRgb(accent), baseRgb) < 60) accent = metal;
  if (colorDist(hexToRgb(accent), hexToRgb(metal)) < 50) accent = isLight ? darken(base, 0.35) : lighten(base, 0.4);

  const seedSrc = [n.name || '', n.id ?? '', traitId, orig ? orig.name : '', faith ? faith.name : '', n.isTribe ? 't' : 's'].join('|');
  const seed = hashStr(seedSrc);

  // Эмблема: племя → шатёр; иначе черта лидера; иначе вера; иначе простая фигура.
  let emblem;
  if (n.isTribe) emblem = 'tent';
  else if (TRAIT_EMBLEM[traitId]) emblem = TRAIT_EMBLEM[traitId];
  else if (/импер|empire/i.test(String(n.title || ''))) emblem = 'crown';
  else if (faith) emblem = FAITH_EMBLEMS[hashStr(faith.name || '') % FAITH_EMBLEMS.length];
  else emblem = FAITH_EMBLEMS[seed % FAITH_EMBLEMS.length];

  // Деление поля: у племён и «простых» наций поле чаще гладкое.
  let division = DIVISIONS[seed % DIVISIONS.length];
  if (traitId === 'useless' && division !== 'plain' && seed % 2 === 0) division = 'plain';

  return {
    seed, uid: 'h' + seed.toString(36),
    base, accent, metal, ink,
    division, emblem,
    motto: nationMotto(n, world),
    monogram: monogramOf(n.name),
    shieldPath: SHIELD_PATH,
    library, coatUrl, caption,
  };
}

/** Подпись герба для инспектора: авторство библиотечного герба или процедурное описание. */
export function coatOfArmsInfo(nation, world) {
  const hd = nationHeraldry(nation, world);
  if (hd.library) {
    return {
      source: 'library',
      library: hd.library,
      caption: hd.caption,
      title: hd.library.titleRu || '',
      author: hd.library.author || '',
      license: hd.library.license || '',
      licenseGroup: hd.library.licenseGroup || '',
      from: hd.library.from, to: hd.library.to,
      emblem: null, division: null,
    };
  }
  return {
    source: 'procedural', library: null, caption: '',
    title: '', author: '', license: '', licenseGroup: '', from: null, to: null,
    emblem: hd.emblem, division: hd.division,
  };
}

function emblemSvg(kind, fill, ink) {
  const st = `stroke="${ink}" stroke-width="0.9" stroke-linejoin="round"`;
  const strokeOnly = `fill="none" stroke="${fill}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
  switch (kind) {
    case 'crown':
      return `<path d="M9.6 22.6 L9 13.2 L12.8 16.6 L16 11 L19.2 16.6 L23 13.2 L22.4 22.6 Z" fill="${fill}" ${st}/>`
        + `<rect x="9.8" y="23.2" width="12.4" height="2.3" rx="0.6" fill="${fill}" ${st}/>`;
    case 'sword':
      return `<path d="M14.7 7.6 H17.3 V19 H14.7 Z M11 19 H21 V20.7 H11 Z M15 21.6 H17 V24.4 H15 Z" fill="${fill}" ${st}/>`;
    case 'star': {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 7.2 : 3;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        pts.push(`${(16 + r * Math.cos(a)).toFixed(2)},${(17.6 + r * Math.sin(a)).toFixed(2)}`);
      }
      return `<polygon points="${pts.join(' ')}" fill="${fill}" ${st}/>`;
    }
    case 'sun': {
      let rays = '';
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const x1 = 16 + 5.3 * Math.cos(a), y1 = 17.6 + 5.3 * Math.sin(a);
        const x2 = 16 + 7.8 * Math.cos(a), y2 = 17.6 + 7.8 * Math.sin(a);
        rays += `M${x1.toFixed(2)} ${y1.toFixed(2)} L${x2.toFixed(2)} ${y2.toFixed(2)} `;
      }
      return `<path d="${rays}" fill="none" stroke="${fill}" stroke-width="1.9" stroke-linecap="round"/>`
        + `<circle cx="16" cy="17.6" r="4.1" fill="${fill}" ${st}/>`;
    }
    case 'moon':
      return `<path d="M19.7 10.6 A7.4 7.4 0 1 0 19.7 24.6 A6 6 0 1 1 19.7 10.6 Z" fill="${fill}" ${st}/>`;
    case 'flame':
      return `<path d="M16 8.4 C19.8 12.4 21.6 15.2 21.6 18.4 A5.6 5.6 0 0 1 10.4 18.4 C10.4 15.6 12.4 12.6 16 8.4 Z" fill="${fill}" ${st}/>`
        + `<path d="M16 16.4 C17.7 18.3 18.3 19.4 18.3 20.5 A2.3 2.3 0 0 1 13.7 20.5 C13.7 19.3 14.4 18.2 16 16.4 Z" fill="${ink}" opacity="0.55"/>`;
    case 'tower':
      return `<path d="M10.6 24 V11 H12.7 V13.1 H14.6 V11 H17.4 V13.1 H19.3 V11 H21.4 V24 Z" fill="${fill}" ${st}/>`
        + `<path d="M16 24 V17.8 A2 2 0 0 1 16 17.8 Z" fill="${ink}" opacity="0.5"/><rect x="14.9" y="18.6" width="2.2" height="5.4" rx="1.1" fill="${ink}" opacity="0.55"/>`;
    case 'arrow':
      return `<path d="M9.4 24.6 L21.6 12.4 M21.6 12.4 H15.4 M21.6 12.4 V18.6" fill="none" stroke="${fill}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`
        + `<path d="M9.4 24.6 L21.6 12.4 M21.6 12.4 H15.4 M21.6 12.4 V18.6" fill="none" stroke="${ink}" stroke-width="0.7" stroke-linecap="round" stroke-linejoin="round" transform="translate(0.8 0.8)" opacity="0.5"/>`;
    case 'scales':
      return `<path d="M16 9.6 V24 M9.6 12.4 H22.4" ${strokeOnly}/>`
        + `<path d="M6.4 19.6 L9.8 13.2 L13.2 19.6 Z M18.8 19.6 L22.2 13.2 L25.6 19.6 Z" fill="${fill}" ${st}/>`
        + `<circle cx="16" cy="24.6" r="1.5" fill="${fill}" ${st}/>`;
    case 'rings':
      return `<circle cx="12.6" cy="17.4" r="4.1" fill="none" stroke="${fill}" stroke-width="2.2"/>`
        + `<circle cx="19.4" cy="17.4" r="4.1" fill="none" stroke="${fill}" stroke-width="2.2"/>`;
    case 'bolt':
      return `<path d="M18 8.4 L11 18.6 H15.6 L13.8 25.6 L21.2 15 H16.4 Z" fill="${fill}" ${st}/>`;
    case 'leaf':
      return `<path d="M16 8.6 C21.6 12 22.4 18.6 16 24.2 C9.6 18.6 10.4 12 16 8.6 Z" fill="${fill}" ${st}/>`
        + `<path d="M16 12 V25.6" fill="none" stroke="${ink}" stroke-width="0.9" stroke-linecap="round"/>`;
    case 'diamond':
      return `<path d="M16 9.6 L22 17.6 L16 25.6 L10 17.6 Z" fill="${fill}" ${st}/>`;
    case 'tent':
      return `<path d="M16 8.6 L24 24.4 H8 Z" fill="${fill}" ${st}/>`
        + `<path d="M16 16.2 L19.4 24.4 H12.6 Z" fill="${ink}" opacity="0.6"/>`;
    case 'dot':
    default:
      return `<circle cx="16" cy="17.6" r="3.4" fill="${fill}" ${st}/>`;
  }
}

function divisionSvg(kind, color, ink) {
  const c = color;
  switch (kind) {
    case 'fess': return `<rect x="0" y="13" width="32" height="5.4" fill="${c}"/>`;
    case 'pale': return `<rect x="13.3" y="0" width="5.4" height="36" fill="${c}"/>`;
    case 'chief': return `<rect x="0" y="0" width="32" height="7.2" fill="${c}"/>`;
    case 'bend': return `<rect x="-6" y="14.4" width="44" height="5.2" fill="${c}" transform="rotate(40 16 17)"/>`;
    case 'chevron': return `<path d="M2 26 L16 10 L30 26 L30 32 L16 16.5 L2 32 Z" fill="${c}"/>`;
    case 'cross': return `<rect x="0" y="13" width="32" height="5.4" fill="${c}"/><rect x="13.3" y="0" width="5.4" height="36" fill="${c}"/>`;
    case 'saltire': return `<rect x="-6" y="14.4" width="44" height="5.2" fill="${c}" transform="rotate(45 16 17)"/><rect x="-6" y="14.4" width="44" height="5.2" fill="${c}" transform="rotate(-45 16 17)"/>`;
    case 'quarterly': return `<rect x="0" y="0" width="16" height="17" fill="${c}"/><rect x="16" y="17" width="16" height="19" fill="${c}"/>`;
    case 'paly': return `<rect x="4" y="0" width="5.2" height="36" fill="${c}"/><rect x="13.4" y="0" width="5.2" height="36" fill="${c}"/><rect x="22.8" y="0" width="5.2" height="36" fill="${c}"/>`;
    case 'barry': return `<rect x="0" y="3" width="32" height="5" fill="${c}"/><rect x="0" y="12.5" width="32" height="5" fill="${c}"/><rect x="0" y="22" width="32" height="5" fill="${c}"/>`;
    case 'plain':
    default: return '';
  }
}

// SVG-строка герба. opts: { size, shape: 'shield'|'flag', title, motto (bool), className }.
export function coatOfArmsSVG(nation, world, opts = {}) {
  const { size = 40, shape = 'shield', title = true, motto = false } = opts;
  const hd = nationHeraldry(nation, world, { procedural: !!opts.procedural });
  const clipId = hd.uid + 'c';
  const W = 32, H = 36;
  const height = Math.round(size * (motto ? 1.42 : 1.12));
  const t = title ? `<title>${escXml(hd.library ? (hd.caption || hd.motto) : hd.motto)}</title>` : '';
  // Библиотечный герб (задача 16): тот же щит/рамка/бокс, внутри — <image> с SVG из assets/heraldry.
  if (hd.library && hd.coatUrl) {
    const extra = (opts.className ? ' ' + opts.className : '');
    const label = escXml(nation && nation.name ? nation.name : '');
    if (shape === 'flag') {
      return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${motto ? H + 3 : H}" width="${size}" height="${height}" role="img" aria-label="Герб: ${label}" class="heraldry-svg${extra}" data-heraldry="library">${t}`
        + `<defs><clipPath id="${clipId}"><rect x="2" y="5" width="28" height="20" rx="2"/></clipPath></defs>`
        + `<rect x="2" y="5" width="28" height="20" rx="2" fill="${hd.base}"/>`
        + `<g clip-path="url(#${clipId})"><image href="${escXml(hd.coatUrl)}" x="2" y="5" width="28" height="20" preserveAspectRatio="xMidYMid meet"/></g>`
        + `<rect x="2" y="5" width="28" height="20" rx="2" fill="none" stroke="${hd.ink}" stroke-width="1.5"/></svg>`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${motto ? H + 3 : H}" width="${size}" height="${height}" role="img" aria-label="Герб: ${label}" class="heraldry-svg${extra}" data-heraldry="library">${t}`
      + `<defs><clipPath id="${clipId}"><path d="${SHIELD_PATH}"/></clipPath></defs>`
      + `<g clip-path="url(#${clipId})"><rect x="0" y="0" width="32" height="36" fill="${hd.base}"/>`
      + `<image href="${escXml(hd.coatUrl)}" x="2" y="1.5" width="28" height="32" preserveAspectRatio="xMidYMid meet"/></g>`
      + `<path d="${SHIELD_PATH}" fill="none" stroke="${hd.ink}" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
  }
  let body;
  if (shape === 'flag') {
    body = `<rect x="2" y="5" width="28" height="20" rx="2" fill="${hd.base}"/>`
      + `<g clip-path="url(#${clipId})">${divisionSvg(hd.division, hd.accent, hd.ink)}</g>`
      + `<rect x="2" y="5" width="28" height="20" rx="2" fill="none" stroke="${hd.ink}" stroke-width="1.5"/>`;
  } else {
    body = `<g clip-path="url(#${clipId})"><rect x="0" y="0" width="32" height="36" fill="${hd.base}"/>${divisionSvg(hd.division, hd.accent, hd.ink)}</g>`
      + `<path d="${SHIELD_PATH}" fill="none" stroke="${hd.ink}" stroke-width="1.7" stroke-linejoin="round"/>`
      + `<path d="M7.2 3.6 H24.8 V13.2" fill="none" stroke="${hd.metal}" stroke-width="0.8" opacity="0.55"/>`;
  }
  const emblem = `<g transform="${shape === 'flag' ? 'translate(5.6 0) scale(0.65)' : ''}">${emblemSvg(hd.emblem, hd.metal, hd.ink)}</g>`;
  const mottoText = motto
    ? `<text x="16" y="35.4" text-anchor="middle" font-size="4.4" font-family="Inter, Arial, sans-serif" font-weight="700" fill="${isLightHex(hd.base) ? '#f6f2e6' : '#e9edf0'}" style="paint-order:stroke" stroke="#0c1c20" stroke-width="1.1">${escXml(hd.motto)}</text>`
    : '';
  const viewH = motto ? H + 3 : H;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${viewH}" width="${size}" height="${height}" role="img" aria-label="Герб: ${escXml(nation && nation.name ? nation.name : '')}" class="heraldry-svg${opts.className ? ' ' + opts.className : ''}">${t}`
    + `<defs><clipPath id="${clipId}">${shape === 'flag' ? '<rect x="2" y="5" width="28" height="20" rx="2"/>' : `<path d="${SHIELD_PATH}"/>`}</clipPath></defs>`
    + body + emblem + mottoText + '</svg>';
}

function isLightHex(hex) {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62;
}

function escXml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// DOM-хелпер: <span class="heraldry">SVG</span> с подсказкой-девизом. Безопасно при отсутствии document.
// Библиотечный герб (задача 16): <img> в том же боксе size×size*1.12; при ошибке загрузки — процедурный.
export function coatOfArmsEl(nation, world, opts = {}) {
  if (typeof document === 'undefined') return null;
  const span = document.createElement('span');
  span.className = 'heraldry' + (opts.className ? ' ' + opts.className : '');
  const hd = nationHeraldry(nation, world, { procedural: !!opts.procedural });
  if (hd.library && hd.coatUrl) {
    const size = opts.size || 40;
    const img = document.createElement('img');
    img.className = 'heraldry-img';
    img.src = hd.coatUrl;
    img.width = size;
    img.height = Math.round(size * 1.12);
    img.alt = 'Герб: ' + (nation && nation.name ? nation.name : '');
    img.draggable = false;
    img.decoding = 'async';
    img.loading = 'lazy'; // тяжёлые SVG (есть файлы >300 КБ) грузятся только когда видны
    img.setAttribute('data-heraldry', 'library');
    span.title = `${nation && nation.name ? nation.name + ' — ' : ''}${hd.caption || hd.motto}`;
    img.addEventListener('error', () => {
      span.classList.add('heraldry-fallback');
      span.title = `${nation && nation.name ? nation.name + ' — ' : ''}${hd.motto}`;
      span.innerHTML = coatOfArmsSVG(nation, world, { ...opts, procedural: true });
    }, { once: true });
    span.appendChild(img);
    return span;
  }
  span.title = `${nation && nation.name ? nation.name + ' — ' : ''}${hd.motto}`;
  span.innerHTML = coatOfArmsSVG(nation, world, { ...opts, procedural: true });
  return span;
}

// data-URL для canvas (флажки у подписей на карте, экспорт PNG): всегда процедурный —
// внешние SVG внутри data:-URL не загружаются браузером.
export function coatOfArmsDataURL(nation, world, opts = {}) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(coatOfArmsSVG(nation, world, { title: false, ...opts, procedural: true }));
}

// Русские названия эмблем и делений — для подписей в интерфейсе.
export const HERALDRY_EMBLEM_NAMES = {
  crown: 'корона', sword: 'меч', star: 'звезда', sun: 'солнце', moon: 'полумесяц',
  flame: 'пламя', tower: 'башня', arrow: 'стрела', scales: 'весы', rings: 'кольца',
  bolt: 'молния', leaf: 'лист', diamond: 'ромб', tent: 'шатёр', dot: 'точка',
};
export const HERALDRY_DIVISION_NAMES = {
  plain: 'гладкое поле', fess: 'пояс', pale: 'столб', chief: 'глава', bend: 'перевязь',
  chevron: 'стропило', cross: 'крест', saltire: 'косой крест', quarterly: 'четверочастное',
  paly: 'столбы', barry: 'пояса',
};

// Компактный список эмблем/делений — для тестов и отладки.
export const HERALDRY_INFO = { TRAIT_EMBLEM, FAITH_EMBLEMS, DIVISIONS, SHIELD_PATH };
