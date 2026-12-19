// Главное меню: карты (официальные и пользовательские), сохранения, сценарии, Map Maker.
import { $, $$, h, toast, confirmDialog, esc } from './dom.js';
import { SPLASH_TEXTS, FACTS } from '../config/content.js';
import { MAP_INDEX } from '../core/mapdata.js';
import {
  listSaves, listScenarios, listCustomMaps, deleteSave, deleteScenario, deleteCustomMap,
  downloadJSON, slugify,
} from '../core/save.js';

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
    game.startMapFromMenu({ ...m, isCustom: false });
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
    game.startMapFromMenu({ ...m, isCustom: false });
  }
  const luckyBtn = $('#btn-lucky-map');
  if (luckyBtn) luckyBtn.addEventListener('click', luckyMap);
  const dayBtn = $('#btn-day-map');
  if (dayBtn) dayBtn.addEventListener('click', dayMap);

  function renderMaps() {
    mapList.innerHTML = '';
    const items = filteredMaps();
    if (!items.length) {
      mapList.appendChild(h('div', { class: 'empty-list', text: MAP_INDEX.length ? 'Карта не найдена.' : 'Нет загруженных карт.' }));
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
      item.addEventListener('click', () => game.startMapFromMenu({ ...m, isCustom: false }));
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
    if (!rows.length) { scenarioList.appendChild(h('div', { class: 'empty-list', text: 'Сценариев пока нет. Сохраните текущую партию как Scenario в окне сохранений.' })); return; }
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
      const del = h('button', { class: 'btn btn-sm btn-danger', text: 'Удалить' });
      del.addEventListener('click', async () => {
        const ok = await confirmDialog('Удалить карту?', `Карта «${r.name}» будет удалена безвозвратно.`, { okText: 'Удалить', danger: true });
        if (!ok) return;
        await deleteCustomMap(r.id);
        refreshCustom();
      });
      item.querySelector('.vactions').append(play, edit, exp, del);
      customList.appendChild(item);
    }
  }

  if (customSearch) customSearch.addEventListener('input', refreshCustom);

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
