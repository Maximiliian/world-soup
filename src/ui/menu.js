// Главное меню: карты (официальные и пользовательские), сохранения, сценарии, Map Maker.
import { $, $$, h, toast, confirmDialog, esc } from './dom.js';
import { SPLASH_TEXTS, FACTS } from '../config/content.js';
import { MAP_INDEX } from '../core/mapdata.js';
import {
  listSaves, listScenarios, listCustomMaps, deleteSave, deleteScenario, deleteCustomMap,
  saveCustomMap, downloadJSON, slugify, readJSONFile, pickFile,
} from '../core/save.js';
import { encodeMapCode, normalizeImportedMap, copyText, validateMapGrid } from './mapshare.js';
import { loadScenarios, SCENARIOS, buildScenarioWorld } from '../core/mapdata.js';
import { BALANCE } from '../config/balance.js';
import { openModal } from './dom.js';

function fmtDate(ts) {
  try {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch { return '—'; }
}

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

export async function setupMenu(game) {
  const mapList = $('#map-list');
  const saveList = $('#save-list');
  const scenarioList = $('#scenario-list');
  const customList = $('#custom-map-list');
  const mapSearch = $('#map-search');
  const saveSearch = $('#save-search');
  const scenarioSearch = $('#scenario-search');
  const customSearch = $('#custom-map-search');

  $('#splash-text').textContent = pick(SPLASH_TEXTS);
  $('#menu-fact').textContent = pick(FACTS);

  // Вкладки
  for (const tab of $$('.tab[data-tab]')) {
    tab.addEventListener('click', () => showTab(tab.dataset.tab));
  }
  // Кнопка открытия Map Maker
  const openMakerBtn = $('#btn-open-maker');
  if (openMakerBtn) openMakerBtn.addEventListener('click', () => game.openMaker(null));
  function showTab(name) {
    for (const t of $$('.tab[data-tab]')) t.classList.toggle('active', t.dataset.tab === name);
    for (const p of $$('.tab-pane[data-pane]')) p.classList.toggle('active', p.dataset.pane === name);
    if (name === 'saves') refreshSaves();
    if (name === 'scenarios') refreshScenarios();
    if (name === 'maker') refreshCustom();
  }

  // Кнопки импорта в строках поиска
  const importBtnFor = (searchEl, kind) => {
    const row = searchEl.parentElement;
    if (!row || row.querySelector('.import-btn')) return;
    const btn = h('button', { class: 'btn import-btn', text: 'Импорт из файла', title: 'Загрузить JSON-файл сохранения/сценария' });
    btn.addEventListener('click', () => game.importSaveFile(kind));
    row.appendChild(btn);
  };
  importBtnFor(saveSearch, 'save');
  importBtnFor(scenarioSearch, 'scenario');
  // Импорт пользовательской карты (п. 137): файл .map.json из «Редактора карт → Экспорт JSON».
  if (customSearch) {
    const row = customSearch.parentElement;
    if (row && !row.querySelector('.import-map-btn')) {
      const btn = h('button', { class: 'btn import-map-btn', text: 'Импорт карты', title: 'Загрузить файл карты .map.json, выгруженный из Редактора карт' });
      btn.addEventListener('click', async () => {
        try {
          const file = await pickFile('.json,application/json');
          if (!file) return;
          const rec = normalizeImportedMap(await readJSONFile(file));
          rec.id = 'custom_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
          rec.created = Date.now();
          await saveCustomMap(rec);
          toast(`Карта «${rec.name}» импортирована.`, 'ok');
          refreshCustom();
        } catch (err) { toast('Не удалось импортировать карту: ' + (err && err.message ? err.message : err), 'err', 4500); }
      });
      row.appendChild(btn);
    }
  }

  // ------------------------------ maps
  function filteredMaps() {
    const q = (mapSearch.value || '').trim().toLowerCase();
    return MAP_INDEX.filter(m => !q || (m.title || '').toLowerCase().includes(q) || (m.titleRu || '').toLowerCase().includes(q) || (m.desc || '').toLowerCase().includes(q));
  }
  // «Мне повезёт» и «Карта дня» (п. 97): выбор карты за игрока с учётом фильтра поиска.
  function luckyMap() {
    const items = filteredMaps();
    if (!items.length) { toast('Нет карт под текущий поиск.', 'warn'); return; }
    const m = items[Math.floor(Math.random() * items.length)];
    toast(`Мне повезёт: ${m.titleRu ? `${m.title} — ${m.titleRu}` : m.title}`);
    startFromMenu(m);
  }
  function hashStr(s) {
    let hsh = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { hsh ^= s.charCodeAt(i); hsh = Math.imul(hsh, 16777619); }
    return hsh >>> 0;
  }
  function dayMap() {
    const items = filteredMaps();
    if (!items.length) { toast('Нет карт под текущий поиск.', 'warn'); return; }
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const key = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    const m = items[hashStr(key) % items.length];
    toast(`Карта дня (${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}): ${m.titleRu ? `${m.title} — ${m.titleRu}` : m.title}`);
    startFromMenu(m);
  }
  const luckyBtn = $('#btn-lucky-map');
  if (luckyBtn) luckyBtn.addEventListener('click', luckyMap);
  const dayBtn = $('#btn-day-map');
  if (dayBtn) dayBtn.addEventListener('click', dayMap);

  // Коллекции и фильтры карт (п. 96): избранное, недавние и тематические подборки.
  const MAPS_KEY = 'ws_maps_v1';
  const loadMapMeta = () => { try { return Object.assign({ fav: [], recent: [] }, JSON.parse(localStorage.getItem(MAPS_KEY) || '{}')); } catch { return { fav: [], recent: [] }; } };
  const saveMapMeta = (meta) => { try { localStorage.setItem(MAPS_KEY, JSON.stringify(meta)); } catch { /* ignore */ } };
  const COLLECTIONS = [
    { id: 'all', ru: 'Все' },
    { id: 'fav', ru: '★ Избранное' },
    { id: 'recent', ru: '🕘 Недавние' },
    { id: 'world', ru: '🌍 Мир и континенты' },
    { id: 'regions', ru: '🧭 Регионы' },
    { id: 'ancient', ru: '🦴 Древние миры' },
  ];
  const WORLD_IDS = new Set(['earth', 'afro_eurasia', 'africa', 'north_america', 'south_america', 'australia', 'greenland_arctic', 'caribbean', 'pangea', 'flooded_earth']);
  const ANCIENT_IDS = new Set(['pangea', 'flooded_earth', 'doggerland', 'sundaland']);
  const mapCollection = (m) => (ANCIENT_IDS.has(m.id) ? 'ancient' : WORLD_IDS.has(m.id) ? 'world' : 'regions');
  function recordRecent(id) {
    if (!id) return;
    const meta = loadMapMeta();
    meta.recent = [id, ...meta.recent.filter(x => x !== id)].slice(0, 8);
    saveMapMeta(meta);
  }
  let mapFilter = 'all';
  const filterRow = h('div', { class: 'map-filters', role: 'group', 'aria-label': 'Подборки карт' });
  const luckyRow = document.querySelector('.lucky-row');
  if (luckyRow && luckyRow.parentNode) luckyRow.parentNode.insertBefore(filterRow, luckyRow.nextSibling);
  function renderFilters() {
    filterRow.innerHTML = '';
    const meta = loadMapMeta();
    for (const c of COLLECTIONS) {
      let n = 0;
      if (c.id === 'all') n = MAP_INDEX.length;
      else if (c.id === 'fav') n = meta.fav.length;
      else if (c.id === 'recent') n = meta.recent.length;
      else n = MAP_INDEX.filter(m => mapCollection(m) === c.id).length;
      const b = h('button', { class: `btn btn-sm chip${mapFilter === c.id ? ' active' : ''}`, type: 'button', text: `${c.ru}${n ? ` (${n})` : ''}`, title: `Показать: ${c.ru}` });
      b.addEventListener('click', () => { mapFilter = c.id; renderFilters(); renderMaps(); });
      filterRow.appendChild(b);
    }
  }
  function startFromMenu(m) {
    recordRecent(m.id);
    const meta = loadMapMeta();
    if (meta.recent) saveMapMeta(meta);
    game.startMapFromMenu({ ...m, isCustom: false });
  }

  function renderMaps() {
    mapList.innerHTML = '';
    let items = filteredMaps();
    const meta = loadMapMeta();
    if (mapFilter === 'fav') items = items.filter(m => meta.fav.includes(m.id));
    else if (mapFilter === 'recent') items = meta.recent.map(id => items.find(m => m.id === id)).filter(Boolean);
    else if (mapFilter !== 'all') items = items.filter(m => mapCollection(m) === mapFilter);
    if (!items.length) {
      const msg = mapFilter === 'fav' ? 'В избранном пока пусто: нажмите ☆ на карте, чтобы добавить её сюда.'
        : mapFilter === 'recent' ? 'Вы ещё не запускали карт — недавние появятся здесь.'
        : MAP_INDEX.length ? 'Карта не найдена.' : 'Нет загруженных карт.';
      mapList.appendChild(h('div', { class: 'empty-list', text: msg }));
      return;
    }
    for (const m of items) {
      const thumb = h('span', { class: 'vthumb', 'aria-hidden': 'true' });
      if (!m.isCustom && m.id) {
        // Лёгкая миниатюра из индекса карт (thumb), иначе — старый terrain.png; при ошибке загрузки — откат на terrain.png.
        const fallbackSrc = `maps/processed/${m.terrain || `${m.id}.terrain.png`}`;
        const thumbSrc = `maps/processed/${m.thumb || `${m.id}.thumb.png`}`;
        const img = h('img', { src: thumbSrc || fallbackSrc, alt: '', loading: 'lazy', draggable: 'false' });
        if (thumbSrc) {
          img.addEventListener('error', () => {
            if (img.dataset.fb) return;
            img.dataset.fb = '1';
            img.src = fallbackSrc;
          });
        }
        thumb.appendChild(img);
      }
      const item = h('button', { class: 'vitem', title: 'Начать партию на этой карте' },
        thumb,
        h('span', { class: 'vgrow' },
          h('div', { class: 'vtitle', text: m.titleRu ? `${m.title} — ${m.titleRu}` : m.title }),
          m.desc ? h('div', { class: 'vsub', text: m.desc }) : null),
      );
      const favNow = loadMapMeta().fav.includes(m.id);
      const favBtn = h('span', { class: `map-fav${favNow ? ' on' : ''}`, title: favNow ? 'Убрать из избранного' : 'Добавить в избранное', role: 'button', 'aria-label': 'Избранное', 'aria-pressed': favNow ? 'true' : 'false', text: favNow ? '★' : '☆' });
      favBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const meta = loadMapMeta();
        meta.fav = meta.fav.includes(m.id) ? meta.fav.filter(x => x !== m.id) : [...meta.fav, m.id];
        saveMapMeta(meta);
        renderFilters();
        renderMaps();
      });
      item.append(favBtn);
      item.addEventListener('click', () => startFromMenu(m));
      mapList.appendChild(item);
    }
  }
  mapSearch.addEventListener('input', renderMaps);

  // ------------------------------ saves
  async function refreshSaves() {
    const q = (saveSearch.value || '').trim().toLowerCase();
    let rows = [];
    try { rows = await listSaves(); } catch (err) { console.warn(err); }
    rows = rows.filter(r => !q || (r.name || '').toLowerCase().includes(q) || (r.mapTitle || '').toLowerCase().includes(q));
    saveList.innerHTML = '';
    if (!rows.length) { saveList.appendChild(h('div', { class: 'empty-list', text: 'Сохранений пока нет. В игре нажмите «Сохранить».' })); return; }
    for (const r of rows) {
      const item = h('div', { class: 'vitem', style: { cursor: 'default' } },
        h('span', { class: 'vicon', text: '💾' }),
        h('span', { class: 'vgrow' },
          h('div', { class: 'vtitle', text: r.name }),
          h('div', { class: 'vsub', text: `${r.mapTitle || r.mapId} · ход ${r.turn} · наций: ${r.nations} · ${fmtDate(r.savedAt)}` })),
        h('span', { class: 'vactions' }));
      const load = h('button', { class: 'btn btn-sm btn-primary', text: 'Загрузить' });
      load.addEventListener('click', () => game.loadSaveRecord(r, 'save'));
      const exp = h('button', { class: 'btn btn-sm', text: 'Экспорт' });
      exp.addEventListener('click', () => { downloadJSON(`${slugify(r.name)}.save.json`, r); toast('Файл сохранения выгружен.', 'ok'); });
      const del = h('button', { class: 'btn btn-sm btn-danger', text: 'Удалить' });
      del.addEventListener('click', async () => {
        const ok = await confirmDialog('Удалить сохранение?', `Сохранение «${r.name}» будет удалено безвозвратно.`, { okText: 'Удалить', danger: true });
        if (!ok) return;
        await deleteSave(r.id);
        refreshSaves();
      });
      item.querySelector('.vactions').append(load, exp, del);
      saveList.appendChild(item);
    }
  }
  saveSearch.addEventListener('input', refreshSaves);

  // ------------------------------ scenarios
  async function refreshScenarios() {
    const q = (scenarioSearch.value || '').trim().toLowerCase();
    let rows = [];
    try { rows = await listScenarios(); } catch (err) { console.warn(err); }
    rows = rows.filter(r => !q || (r.name || '').toLowerCase().includes(q) || (r.mapTitle || '').toLowerCase().includes(q));
    scenarioList.innerHTML = '';
    // Готовые исторические сценарии (п. 131): 6 декларативных наборов из maps/processed/scenarios.json.
    let builtin = [];
    try { await loadScenarios(); builtin = SCENARIOS || []; } catch (err) { console.warn(err); }
    builtin = builtin.filter(sc => !q || `${sc.title || ''} ${sc.subtitle || ''} ${sc.desc || ''}`.toLowerCase().includes(q));
    if (builtin.length) {
      scenarioList.appendChild(h('div', { class: 'section-title scen-builtin-title', text: 'Готовые сценарии' }));
      for (const sc of builtin) {
        const age = sc.epoch && BALANCE.ages && BALANCE.ages[sc.epoch] ? (BALANCE.ages[sc.epoch].ru || BALANCE.ages[sc.epoch].name) : '';
        const item = h('div', { class: 'vitem scen-builtin-item', style: { cursor: 'default' } },
          h('span', { class: 'vicon', style: { borderColor: sc.accent || undefined }, text: '🏛' }),
          h('span', { class: 'vgrow' },
            h('div', { class: 'vtitle', text: sc.title || sc.id }),
            h('div', { class: 'vsub', text: [sc.subtitle, age ? 'эпоха: ' + age : '', sc.nations ? 'наций: ' + sc.nations.length : ''].filter(Boolean).join(' · ') })),
          h('span', { class: 'vactions' }));
        const play = h('button', { class: 'btn btn-sm btn-primary', type: 'button', text: '▶ Играть', title: sc.desc || 'Начать партию по этому сценарию' });
        play.addEventListener('click', async () => {
          play.disabled = true; play.textContent = 'Загрузка…';
          try {
            const { world } = await buildScenarioWorld(sc.id, game.settings);
            game.startWorld(world, { skipFirstDialog: true });
            toast(`Сценарий «${sc.title || sc.id}» начат.`, 'ok');
          } catch (err) { console.error(err); toast('Не удалось запустить сценарий: ' + (err && err.message ? err.message : err), 'err', 4500); play.disabled = false; play.textContent = '▶ Играть'; }
        });
        item.querySelector('.vactions').appendChild(play);
        scenarioList.appendChild(item);
      }
    }
    if (rows.length) scenarioList.appendChild(h('div', { class: 'section-title scen-builtin-title', text: 'Ваши сценарии' }));
    if (!rows.length && !builtin.length) { scenarioList.appendChild(h('div', { class: 'empty-list', text: 'Сценариев нет. Создайте свой в «Редакторе сценариев» или сохраните партию как Scenario в окне сохранений.' })); return; }
    for (const r of rows) {
      const item = h('div', { class: 'vitem', style: { cursor: 'default' } },
        h('span', { class: 'vicon', text: '📜' }),
        h('span', { class: 'vgrow' },
          h('div', { class: 'vtitle', text: r.name }),
          h('div', { class: 'vsub', text: `${r.mapTitle || r.mapId} · ход ${r.turn} · наций: ${r.nations} · исчезнувших: ${r.deadNations ?? 0} · ${fmtDate(r.savedAt)}` })),
        h('span', { class: 'vactions' }));
      const load = h('button', { class: 'btn btn-sm btn-primary', text: 'Загрузить' });
      load.addEventListener('click', () => game.loadSaveRecord(r, 'scenario'));
      const exp = h('button', { class: 'btn btn-sm', text: 'Экспорт' });
      exp.addEventListener('click', () => { downloadJSON(`${slugify(r.name)}.scenario.json`, r); toast('Файл сценария выгружен.', 'ok'); });
      const del = h('button', { class: 'btn btn-sm btn-danger', text: 'Удалить' });
      del.addEventListener('click', async () => {
        const ok = await confirmDialog('Удалить сценарий?', `Сценарий «${r.name}» будет удалён безвозвратно.`, { okText: 'Удалить', danger: true });
        if (!ok) return;
        await deleteScenario(r.id);
        refreshScenarios();
      });
      item.querySelector('.vactions').append(load, exp, del);
      scenarioList.appendChild(item);
    }
  }
  scenarioSearch.addEventListener('input', refreshScenarios);

  // ------------------------------ custom maps
  async function refreshCustom() {
    const q = (customSearch && customSearch.value ? customSearch.value : '').trim().toLowerCase();
    let rows = [];
    try { rows = await listCustomMaps(); } catch (err) { console.warn(err); }
    rows = rows.filter(r => !q || (r.name || '').toLowerCase().includes(q));
    customList.innerHTML = '';
    if (!rows.length) { customList.appendChild(h('div', { class: 'empty-list', text: q ? 'Карта не найдена.' : 'Пользовательских карт пока нет.' })); return; }
    for (const r of rows) {
      const item = h('div', { class: 'vitem', style: { cursor: 'default' } },
        h('span', { class: 'vicon', text: '✏️' }),
        h('span', { class: 'vgrow' },
          h('div', { class: 'vtitle', text: r.name }),
          h('div', { class: 'vsub', text: `${r.width}×${r.height} px · изменена ${fmtDate(r.updated)}` })),
        h('span', { class: 'vactions' }));
      const play = h('button', { class: 'btn btn-sm btn-primary', text: 'Играть' });
      play.addEventListener('click', () => game.startMapFromMenu({ id: 'custom:' + r.id, title: r.name, titleRu: '', desc: 'Пользовательская карта', customId: r.id, isCustom: true }));
      const edit = h('button', { class: 'btn btn-sm', text: 'Редактировать' });
      edit.addEventListener('click', () => game.openMaker(r));
      const exp = h('button', { class: 'btn btn-sm', text: 'Экспорт' });
      exp.addEventListener('click', () => { downloadJSON(`${slugify(r.name)}.map.json`, r); toast('Карта выгружена в файл.', 'ok'); });
      const code = h('button', { class: 'btn btn-sm', text: 'Код', title: 'Скопировать код карты для чата (WSMAP1.…)' });
      code.addEventListener('click', async () => {
        const c = encodeMapCode(r);
        const ok = await copyText(c);
        toast(ok ? 'Код карты скопирован в буфер.' : 'Не удалось скопировать код.', ok ? 'ok' : 'warn');
        const ta = h('textarea', { class: 'input', rows: 4, readonly: true, value: c, style: { width: '100%', fontFamily: 'monospace', fontSize: '0.82em' } });
        ta.addEventListener('focus', () => ta.select());
        openModal({ title: `Код карты «${r.name}»`, narrow: true, body: h('div', { class: 'col gap' }, h('div', { class: 'small muted', text: 'Вставьте код в чат или в Редактор карт → «⬆ Импорт».' }), ta), buttons: [{ label: 'Закрыть', class: 'btn-primary' }] });
      });
      const chk = h('button', { class: 'btn btn-sm', text: 'Проверка', title: 'Проверить карту: суша, связность, биомы, берега' });
      chk.addEventListener('click', () => {
        const g = new Uint8Array(r.width * r.height);
        for (let i = 0; i < g.length; i++) { const v = (r.grid.charCodeAt(i) || 48) - 48; g[i] = v >= 1 && v <= 8 ? v : 0; }
        const res = validateMapGrid(g, r.width, r.height);
        const blocks = [];
        if (res.errors.length) blocks.push(h('div', {}, h('b', { text: 'Ошибки:' }), h('ul', {}, ...res.errors.map((e) => h('li', { text: e })))));
        if (res.warnings.length) blocks.push(h('div', {}, h('b', { text: 'Замечания:' }), h('ul', {}, ...res.warnings.map((w) => h('li', { text: w })))));
        if (!blocks.length) blocks.push(h('p', { text: 'Карта в порядке: суша есть, биомы разнообразны, берега в воде.' }));
        openModal({ title: `Проверка карты «${r.name}»`, narrow: true, body: h('div', { class: 'col gap' }, ...blocks), buttons: [{ label: 'Понятно', class: 'btn-primary' }] });
      });
      const del = h('button', { class: 'btn btn-sm btn-danger', text: 'Удалить' });
      del.addEventListener('click', async () => {
        const ok = await confirmDialog('Удалить карту?', `Карта «${r.name}» будет удалена безвозвратно.`, { okText: 'Удалить', danger: true });
        if (!ok) return;
        await deleteCustomMap(r.id);
        refreshCustom();
      });
      item.querySelector('.vactions').append(play, edit, exp, code, chk, del);
      customList.appendChild(item);
    }
  }

  if (customSearch) customSearch.addEventListener('input', refreshCustom);

  renderFilters();
  renderMaps();
  return {
    showTab,
    refreshMaps: renderMaps,
    refreshSaves,
    refreshScenarios,
    refreshCustom,
    async refreshAll() {
      renderMaps();
      await Promise.allSettled([refreshSaves(), refreshScenarios(), refreshCustom()]);
    },
  };
}
