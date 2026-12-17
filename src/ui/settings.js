// Содержимое окна настроек: вероятности карт, Leadership (черты), Mechanics, Audio, Video.
import { BALANCE } from '../config/balance.js';
import { CARDS, TRAITS } from '../config/content.js';
import { h } from './dom.js';

function sliderRow(labelText, value, { min = 0, max = 100, step = 1, fmt = (v) => String(v), onInput, title = '' } = {}) {
  const range = h('input', { type: 'range', min, max, step, value: String(value), title });
  const out = h('output', { text: fmt(value) });
  range.addEventListener('input', () => {
    const v = Number(range.value);
    out.textContent = fmt(v);
    onInput(v);
  });
  return h('div', { class: 'slider-row' }, h('label', { text: labelText, title }), range, out);
}

function checkRow(labelText, checked, onInput, title = '') {
  const chk = h('input', { type: 'checkbox', checked: !!checked });
  chk.addEventListener('change', () => onInput(chk.checked));
  const lbl = h('label', { class: 'check', title }, chk, ' ' + labelText);
  return h('div', { class: 'slider-row', style: { gridTemplateColumns: '1fr' } }, lbl);
}

function section(title) {
  return h('div', { class: 'section-title', text: title });
}

export function renderSettings(game, onChange) {
  const s = game.settings;
  const root = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.2em' } });

  // ---- Вероятности карт
  root.appendChild(section('Карты колоды (вероятности появления, 0 — отключить)'));
  for (const c of CARDS) {
    root.appendChild(sliderRow(`${c.name} · ${c.ru}`, s.cards[c.id] ?? 0, {
      min: 0, max: 100, step: 1, title: c.desc,
      onInput: (v) => { s.cards[c.id] = v; onChange && onChange(); },
    }));
  }

  // ---- Leadership (черты)
  root.appendChild(section('Черты лидеров — вероятность выпадения (0 — отключить)'));
  for (const t of TRAITS) {
    root.appendChild(sliderRow(`${t.ru || t.name}`, s.traits[t.id] ?? 0, {
      min: 0, max: 100, step: 1, title: t.desc,
      onInput: (v) => { s.traits[t.id] = v; onChange && onChange(); },
    }));
  }
  root.appendChild(h('div', { class: 'small muted', text: '«Бесполезный» и «Трус» выпадают, только если все остальные черты выставлены в 0.' }));

  // ---- Mechanics
  root.appendChild(section('Механика'));
  const mech = s.mechanics;
  root.appendChild(sliderRow('Число расколов', mech.collapseCount, {
    min: 1, max: 10, step: 1, title: 'Сколько случайных расколов происходит при расколе у черты «Раскольник»',
    onInput: (v) => { mech.collapseCount = v; onChange && onChange(); },
  }));
  root.appendChild(sliderRow('Шанс разрушить форт', mech.destroyFortsChance, {
    min: 0, max: 1, step: 0.05, fmt: (v) => Number(v).toFixed(2), title: 'Шанс разрушения форта при захвате его клетки',
    onInput: (v) => { mech.destroyFortsChance = v; onChange && onChange(); },
  }));
  root.appendChild(sliderRow('Радиус форта', mech.fortRadius, {
    min: 12, max: 160, step: 1, title: 'Радиус действия форта в мировых px (применяется ко всем фортам сразу)',
    onInput: (v) => { mech.fortRadius = v; onChange && onChange(); },
  }));
  root.appendChild(sliderRow('Шанс переселения', mech.migrationChance, {
    min: 0, max: 1, step: 0.05, fmt: (v) => Number(v).toFixed(2), title: 'Шанс, что вместо расширения у племени выпадет переселение',
    onInput: (v) => { mech.migrationChance = v; onChange && onChange(); },
  }));
  const clampDisaster = () => {
    if (mech.disasterMax < mech.disasterMin) mech.disasterMax = mech.disasterMin;
    onChange && onChange();
  };
  root.appendChild(sliderRow('Катастрофа — минимум', mech.disasterMin, {
    min: 0, max: 500, step: 5, title: 'Минимум стираемых клеток при катастрофе',
    onInput: (v) => { mech.disasterMin = v; clampDisaster(); },
  }));
  root.appendChild(sliderRow('Катастрофа — максимум', mech.disasterMax, {
    min: 0, max: 1000, step: 5, title: 'Максимум стираемых клеток при катастрофе',
    onInput: (v) => { mech.disasterMax = v; if (mech.disasterMax < mech.disasterMin) mech.disasterMin = mech.disasterMax; onChange && onChange(); },
  }));
  root.appendChild(sliderRow('Лимит религий', mech.limitFounding, {
    min: 0, max: 20, step: 1, title: 'Максимум религий в мире (0 — без ограничения)',
    onInput: (v) => { mech.limitFounding = v; onChange && onChange(); },
  }));
  root.appendChild(checkRow('Старт племенем (первая нация — племя)', mech.tribalStart, (v) => { mech.tribalStart = v; onChange && onChange(); }));
  root.appendChild(checkRow('Границы (обводка)', mech.enableBorders, (v) => { mech.enableBorders = v; onChange && onChange(); }));
  root.appendChild(checkRow('Названия (подписи на карте)', mech.nameOverlay, (v) => { mech.nameOverlay = v; onChange && onChange(); }));
  root.appendChild(checkRow('Подписи маркеров', mech.showMarkerLabels !== false, (v) => { mech.showMarkerLabels = v; onChange && onChange(); }));
  root.appendChild(checkRow('Подсказки по ходу игры', mech.tutorialMode, (v) => { mech.tutorialMode = v; onChange && onChange(); }));
  root.appendChild(checkRow('Подсказки при наведении', mech.tooltips, (v) => { mech.tooltips = v; onChange && onChange(); }));

  // ---- Audio
  root.appendChild(section('Звук'));
  const aud = s.audio;
  root.appendChild(sliderRow('Громкость', aud.volume, {
    min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`,
    onInput: (v) => { aud.volume = v; onChange && onChange(); },
  }));
  root.appendChild(checkRow('Общий звук', aud.master, (v) => { aud.master = v; onChange && onChange(); }));
  root.appendChild(checkRow('Эффекты', aud.sfx, (v) => { aud.sfx = v; onChange && onChange(); }));

  // ---- Video
  root.appendChild(section('Изображение'));
  const vid = s.video;
  root.appendChild(sliderRow('Масштаб интерфейса', vid.uiScale, {
    min: BALANCE.video.minUiScale, max: BALANCE.video.maxUiScale, step: 0.05,
    fmt: (v) => `${Number(v).toFixed(2)}×`,
    onInput: (v) => { vid.uiScale = v; onChange && onChange(); },
  }));
  const fpsSel = h('select', {});
  for (const v of [30, 60, 120, 0]) fpsSel.appendChild(h('option', { value: String(v), text: v === 0 ? 'Без ограничения' : `${v} FPS`, selected: Number(vid.fpsLimit) === v }));
  fpsSel.addEventListener('change', () => { vid.fpsLimit = Number(fpsSel.value); onChange && onChange(); });
  root.appendChild(h('div', { class: 'form-row' }, h('label', { text: 'Ограничение кадров' }), fpsSel));

  return root;
}
