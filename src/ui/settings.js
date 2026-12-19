// Содержимое окна настроек: вкладки «Колода», «Черты», «Механика», «Интерфейс» и сброс по умолчанию.
import { BALANCE, DEFAULT_SETTINGS } from '../config/balance.js';
import { CARDS, TRAITS } from '../config/content.js';
import { h, setTooltipsEnabled } from './dom.js';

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

const SETTINGS_TABS = [
  { id: 'deck', label: 'Колода' },
  { id: 'traits', label: 'Черты' },
  { id: 'mech', label: 'Механика' },
  { id: 'ui', label: 'Интерфейс' },
];

export function renderSettings(game, onChange, { onReset } = {}) {
  const s = game.settings;
  const wrap = h('div', { class: 'settings-wrap' });
  const tabs = h('div', { class: 'settings-tabs', role: 'tablist', 'aria-label': 'Разделы настроек' });
  const panes = {};
  let active = 'deck';

  const pane = (id) => {
    const p = h('div', { class: 'settings-pane', role: 'tabpanel', 'data-pane': id });
    panes[id] = p;
    return p;
  };

  const setTab = (id) => {
    active = id;
    for (const b of tabs.querySelectorAll('.tab')) {
      const on = b.dataset.tab === id;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const k of Object.keys(panes)) panes[k].classList.toggle('hidden', k !== id);
  };

  for (const t of SETTINGS_TABS) {
    const b = h('button', { class: 'tab', type: 'button', role: 'tab', 'data-tab': t.id, text: t.label });
    b.addEventListener('click', () => setTab(t.id));
    tabs.appendChild(b);
  }
  wrap.appendChild(tabs);

  // ---- Колода: вероятности карт
  {
    const p = pane('deck');
    p.appendChild(section('Карты колоды (вероятность появления, 0 — отключить)'));
    for (const c of CARDS) {
      p.appendChild(sliderRow(`${c.name} · ${c.ru}`, s.cards[c.id] ?? 0, {
        min: 0, max: 100, step: 1, title: c.desc,
        onInput: (v) => { s.cards[c.id] = v; onChange && onChange(); },
      }));
    }
    wrap.appendChild(p);
  }

  // ---- Черты лидеров
  {
    const p = pane('traits');
    p.appendChild(section('Вероятность выпадения черты (0 — отключить)'));
    for (const t of TRAITS) {
      p.appendChild(sliderRow(`${t.ru || t.name}`, s.traits[t.id] ?? 0, {
        min: 0, max: 100, step: 1, title: t.desc,
        onInput: (v) => { s.traits[t.id] = v; onChange && onChange(); },
      }));
    }
    p.appendChild(h('div', { class: 'small muted', text: '«Бесполезный» и «Трус» выпадают, только если все остальные черты выставлены в 0.' }));
    wrap.appendChild(p);
  }

  // ---- Механика
  {
    const p = pane('mech');
    const mech = s.mechanics;
    p.appendChild(section('Правила'));
    p.appendChild(sliderRow('Число расколов', mech.collapseCount, {
      min: 1, max: 10, step: 1, title: 'Сколько случайных расколов происходит при расколе у черты «Раскольник»',
      onInput: (v) => { mech.collapseCount = v; onChange && onChange(); },
    }));
    p.appendChild(sliderRow('Шанс разрушить форт', mech.destroyFortsChance, {
      min: 0, max: 1, step: 0.05, fmt: (v) => Number(v).toFixed(2), title: 'Шанс разрушения форта при захвате его клетки',
      onInput: (v) => { mech.destroyFortsChance = v; onChange && onChange(); },
    }));
    p.appendChild(sliderRow('Радиус форта', mech.fortRadius, {
      min: 12, max: 160, step: 1, title: 'Радиус действия форта в мировых px (применяется ко всем фортам сразу)',
      onInput: (v) => { mech.fortRadius = v; onChange && onChange(); },
    }));
    p.appendChild(sliderRow('Шанс переселения', mech.migrationChance, {
      min: 0, max: 1, step: 0.05, fmt: (v) => Number(v).toFixed(2), title: 'Шанс, что вместо расширения у племени выпадет переселение',
      onInput: (v) => { mech.migrationChance = v; onChange && onChange(); },
    }));
    p.appendChild(sliderRow('Катастрофа — минимум', mech.disasterMin, {
      min: 0, max: 500, step: 5, title: 'Минимум стираемых клеток при катастрофе',
      onInput: (v) => { mech.disasterMin = v; if (mech.disasterMax < mech.disasterMin) mech.disasterMax = mech.disasterMin; onChange && onChange(); },
    }));
    p.appendChild(sliderRow('Катастрофа — максимум', mech.disasterMax, {
      min: 0, max: 1000, step: 5, title: 'Максимум стираемых клеток при катастрофе',
      onInput: (v) => { mech.disasterMax = v; if (mech.disasterMax < mech.disasterMin) mech.disasterMin = mech.disasterMax; onChange && onChange(); },
    }));
    p.appendChild(sliderRow('Лимит религий', mech.limitFounding, {
      min: 0, max: 20, step: 1, title: 'Максимум религий в мире (0 — без ограничения)',
      onInput: (v) => { mech.limitFounding = v; onChange && onChange(); },
    }));
    p.appendChild(section('Мир и подсказки'));
    p.appendChild(checkRow('Старт племенем (первая нация — племя)', mech.tribalStart, (v) => { mech.tribalStart = v; onChange && onChange(); }));
    p.appendChild(checkRow('Границы (обводка)', mech.enableBorders, (v) => { mech.enableBorders = v; onChange && onChange(); }));
    p.appendChild(checkRow('Названия (подписи на карте)', mech.nameOverlay, (v) => { mech.nameOverlay = v; onChange && onChange(); }));
    p.appendChild(checkRow('Подписи маркеров', mech.showMarkerLabels !== false, (v) => { mech.showMarkerLabels = v; onChange && onChange(); }));
    p.appendChild(checkRow('Подсказки по ходу игры', mech.tutorialMode, (v) => { mech.tutorialMode = v; onChange && onChange(); }));
    p.appendChild(checkRow('Подсказки при наведении', mech.tooltips, (v) => {
      mech.tooltips = v; setTooltipsEnabled(v); onChange && onChange();
    }));
    wrap.appendChild(p);
  }

  // ---- Интерфейс: звук и изображение
  {
    const p = pane('ui');
    p.appendChild(section('Звук'));
    const aud = s.audio;
    p.appendChild(sliderRow('Громкость', aud.volume, {
      min: 0, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%`,
      onInput: (v) => { aud.volume = v; onChange && onChange(); },
    }));
    p.appendChild(checkRow('Общий звук', aud.master, (v) => { aud.master = v; onChange && onChange(); }));
    p.appendChild(checkRow('Эффекты', aud.sfx, (v) => { aud.sfx = v; onChange && onChange(); }));

    p.appendChild(section('Изображение'));
    const vid = s.video;
    p.appendChild(sliderRow('Масштаб интерфейса', vid.uiScale, {
      min: BALANCE.video.minUiScale, max: BALANCE.video.maxUiScale, step: 0.05,
      fmt: (v) => `${Number(v).toFixed(2)}×`,
      onInput: (v) => { vid.uiScale = v; onChange && onChange(); },
    }));
    const fpsSel = h('select', {});
    for (const v of [30, 60, 120, 0]) fpsSel.appendChild(h('option', { value: String(v), text: v === 0 ? 'Без ограничения' : `${v} FPS`, selected: Number(vid.fpsLimit) === v }));
    fpsSel.addEventListener('change', () => { vid.fpsLimit = Number(fpsSel.value); onChange && onChange(); });
    p.appendChild(h('div', { class: 'form-row' }, h('label', { text: 'Ограничение кадров' }), fpsSel));
    wrap.appendChild(p);
  }

  // ---- Сброс по умолчанию
  const foot = h('div', { class: 'settings-foot' });
  const resetBtn = h('button', { class: 'btn', type: 'button', text: 'Сбросить по умолчанию', title: 'Вернуть значения карт, черт, правил, звука и изображения как при первом запуске' });
  resetBtn.addEventListener('click', () => {
    const d = DEFAULT_SETTINGS();
    // Меняем содержимое на месте: ссылки на game.settings и вложенные объекты остаются согласованными.
    for (const k of Object.keys(d)) {
      if (s[k] && typeof s[k] === 'object') {
        for (const key of Object.keys(s[k])) delete s[k][key];
        Object.assign(s[k], d[k]);
      } else s[k] = d[k];
    }
    onChange && onChange();
    if (onReset) onReset();
  });
  foot.appendChild(resetBtn);
  wrap.appendChild(foot);

  setTab(active);
  return wrap;
}
