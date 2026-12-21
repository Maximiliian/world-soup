// Точка входа: инициализация игры, обработка ввода, ходы, диалоги карт, меню и синхронизация UI.
import { BALANCE, DEFAULT_SETTINGS } from './config/balance.js';
import {
  CARDS, CARD_MAP, TRAIT_MAP, MAP_MODES, MIGRATION_CARD, BIOME_NAMES,
} from './config/content.js';
import { World } from './core/world.js';
import { clamp } from './core/rng.js';
import {
  loadMapIndex, loadWorldMap, MAP_INDEX, mapDisplayTitle,
  loadScenarios, buildScenarioWorld, placeStartClusters,
} from './core/mapdata.js';
import {
  validateName, makeSaveRecord, makeScenarioRecord, saveRecord, saveScenarioRecord,
  listSaves, listScenarios, deleteSave, deleteScenario, validateSaveData, downloadJSON,
  readJSONFile, pickFile, slugify, loadStoredSettings, persistSettings,
  makeAutosaveRecord, loadAutosave, writeAutosave,
  loadAutosaveSlots, loadAutosaveSlot, makeWsoupFile, parseWsoupFile, WSOUP_FORMAT,
  prepareWorldLeaders,
} from './core/save.js';
import { loadRegionRegistry } from './core/regions.js';
import { loadHeraldryIndex } from './ui/heraldryLibrary.js';
import { recommendRegions, suggestRegionNames } from './core/recommend.js';
import { CanvasRenderer } from './render/canvasRenderer.js';
import { AudioSystem } from './audio/audio.js';
import {
  $, $$, h, toast, openModal, confirmDialog, promptDialog, formDialog,
  showTooltip, hideTooltip, flashScreen, showLoading, hideLoading,
} from './ui/dom.js';
import {
  renderInspector, openListsModal, openDeadModal, openNotebookModal,
  openLeaderboardModal, openSettingsModal, revivalAvailability, infoTip,
} from './ui/panels.js';
import { setupMenu } from './ui/menu.js';
import { applyMotionPreference, applyPresetInPlace } from './ui/settings.js';
import { setupUiExtras } from './ui/extras.js';
import { openMapMaker } from './ui/mapmaker.js';
import { setupMobile } from './ui/mobile.js';
import { setupPwa } from './ui/pwa.js';
import { recordNotice, ensureChronicle, recordCardPlayed } from './core/chronicle.js';
import { openChronicleModal, epochSummaryNode } from './ui/chronicle.js';
import { T, TUTORIAL_STEPS } from './config/strings.js';

// Сид партии (п. 43): число или строка → uint32; исходное значение сохраняем отдельно.
function seedToUint(seed) {
  if (seed == null || seed === '') return null;
  if (typeof seed === 'number' && Number.isFinite(seed)) return (seed >>> 0) || 1;
  const str = String(seed).trim();
  if (/^\d+$/.test(str)) return (Number(str) >>> 0) || 1;
  let hsh = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { hsh ^= str.charCodeAt(i); hsh = Math.imul(hsh, 16777619); }
  return (hsh >>> 0) || 1;
}
// Ссылка-приглашение (п. 143): #w=<base64 UTF-8 JSON> с партией.
function encodeInvite(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeInvite(str) {
  try {
    let b64 = String(str).replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch { return null; }
}
class Game {
  constructor() {
    this.world = null;
    this.settings = DEFAULT_SETTINGS();
    this.renderer = null;
    this.audio = null;
    this.menuUi = null;
    this.inspector = null;
    this.mapDesc = null;
    this.brushRadius = BALANCE.brush.defaultRadius;
    this.mode = 'political';
    this._lastNotice = null;
    this.pendingSplitRevive = null;
    this._pan = null;
    this._drawing = false;
    this._spaceDown = false;
    this._ctxMods = { ctrl: false };
    this._pointer = { sx: 0, sy: 0, inside: false };
    this._lastSettingsModal = null;
    this._booted = false;
    this._turnEnding = false;
    // Мобильный ввод: реестр касаний и текущий жест (pan / pinch / draw / pending-tap)
    this._touches = new Map();
    this._tg = null;
    this._drawPendingTimer = 0;
    this._DRAW_SLOP_PX = 5;
    this._DRAW_HOLD_MS = 120;
    this._penId = null;
    this._touchInside = false; // аналог Ctrl на сенсорном экране: рисовать только внутри своей территории
    this.isTouch = false;
    this.mobile = null;
    // Автосохранение (отдельная запись в IndexedDB, не в списке ручных сохранений)
    this._autosaveInfo = null;
    this._autosaveTimer = 0;
    this._autosaveBusy = false;
    this._autosaveAgain = false;
  }

  // ================================================================ boot
  async boot() {
    if (this._booted || this._booting) return;
    this._booting = true;
    this.settings = await loadStoredSettings();
    this.audio = new AudioSystem(this.settings.audio);
    this.applyUiScale();
    applyMotionPreference(this.settings);

    // Элементы
    this.el = {
      canvas: $('#map-canvas'),
      topbar: $('#topbar'), inspector: $('#inspector'),
      modeSwitch: $('#mode-switch'), sideButtons: $('#side-buttons'),
      menu: $('#menu'), hint: $('#hint'), cursorHint: $('#draw-cursor-hint'),
      dpValue: $('#dp-value'), dpFill: $('#dp-fill'), btnEndAge: $('#btn-end-age'),
      cardName: $('#card-name'), cardDesc: $('#card-desc'), cardKicker: $('#card-info .card-kicker'),
      btnPlayCard: $('#btn-play-card'), btnRefresh: $('#btn-refresh'),
      btnCancel: $('#btn-cancel'),
      selectedNationName: $('#selected-nation-name'),
      btnRandomNation: $('#btn-random-nation'),
      brushCtl: $('#brush-ctl'), brushRange: $('#brush-range'), brushValue: $('#brush-value'),
    };

    await loadMapIndex();
    // Задача 16: предзагрузка библиотеки гербов (assets/heraldry/index.json) один раз при старте.
    // Не ждём: старт не блокируется; в Node/офлайн вернёт null — гербы остаются процедурными.
    this._heraldryReady = loadHeraldryIndex().then((arr) => {
      if (arr && arr.length && this.world) {
        try { this.renderer?.invalidateAll?.(); this.refreshUI?.(); } catch { /* ignore */ }
      }
      return arr;
    }).catch(() => null);
    this._autosaveInfo = await loadAutosave();
    this.menuUi = await setupMenu(this);

    // Рендерер (создаём сразу с пустым миром-заглушкой? создаём при старте партии)
    this._bindMenuExtra();
    this._bindHud();
    this._bindCanvas();
    this._bindKeys();
    window.addEventListener('resize', () => { if (this.renderer) { this._updateFitMargins?.(); this.renderer.resize(); } this.mobile?.scheduleLayout(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.flushAutosave(); });
    window.addEventListener('pagehide', () => this.flushAutosave());
    window.addEventListener('beforeunload', () => this.flushAutosave());
    this.mobile = setupMobile(this);
    // Хук для panels.renderInspector: мобильная оболочка дорисовывает кнопку сворачивания
    this.onInspectorRendered = () => this.mobile?.onInspectorRendered();
    setupPwa(this);
    this.showMenu();
    hideLoading();
    this._booting = false;
    this._booted = true;
    try { setupUiExtras(this); } catch (err) { console.warn('setupUiExtras', err); }

    // Диагностическая панель ?debug=1 (п. 147).
    this._setupDebugPanel();
    // Ссылки (п. 43, 143): ?map=id&seed=...&preset=...&continue=1, а также #w=<партия в base64>.
    try {
      const qs = new URLSearchParams(location.search);
      if (qs.get('continue') === '1') {
        await this.continueAutosave();
      }
      const inviteRaw = this._readInviteHash();
      if (inviteRaw) {
        await this.openInvite(inviteRaw);
      } else if (qs.get('map')) {
        const id = qs.get('map');
        const desc = (MAP_INDEX.find(m => m.id === id) || { id, title: id });
        const presetId = qs.get('preset');
        if (presetId) {
          const preset = (BALANCE.presets || []).find(p => p.id === presetId);
          if (preset) {
            applyPresetInPlace(this.settings, preset);
            this.applySettings();
            toast(`Рецепт супа: ${preset.ru}`, 'info', 3200);
          }
        }
        const seed = qs.get('seed');
        await this.startMapFromMenu({ ...desc, isCustom: false }, { skipFirstDialog: qs.get('quick') === '1', skipConfirm: true, seed: seed != null && seed !== '' ? seed : undefined });
      }
    } catch { /* ignore */ }
  }
  // Диагностическая панель ?debug=1 (п. 147): FPS, время кадра, клетки/полигоны, сид, размер сохранения,
  // версия сборки; кнопка «Скопировать лог» для баг-репортов. Включается только параметром в адресе.
  _setupDebugPanel() {
    try {
      const qs = new URLSearchParams(location.search);
      if (qs.get('debug') !== '1' || this._debugPanel) return;
      const BUILD = (typeof window !== 'undefined' && window.__WSOUP_BUILD__) || 'v1.3 (волна 3)';
      const box = document.createElement('div');
      box.id = 'debug-panel';
      box.style.cssText = 'position:fixed;right:8px;bottom:8px;z-index:99999;font:11px/1.35 ui-monospace,monospace;background:rgba(15,25,28,0.86);color:#d9f0e6;padding:8px 10px;border-radius:8px;max-width:360px;white-space:pre-wrap;pointer-events:auto;box-shadow:0 2px 10px rgba(0,0,0,0.35);';
      const pre = document.createElement('div');
      const btn = document.createElement('button');
      btn.type = 'button'; btn.textContent = 'Скопировать лог';
      btn.style.cssText = 'margin-top:6px;font:11px monospace;padding:2px 8px;cursor:pointer;';
      box.append(pre, btn);
      document.body.appendChild(box);
      this._debugPanel = box;
      let frames = 0, lastT = performance.now(), fps = 0, frameMs = 0;
      const tick = (t) => { frames++; frameMs = t - lastT; lastT = t; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      const render = () => {
        fps = Math.round(frames * 2); frames = 0;
        const w = this.world, r = this.renderer;
        let saveKb = 0, nations = 0, turn = '—', epoch = '—', seed = '—', cells = '—', polys = '—', phase = '—';
        try {
          if (w) {
            saveKb = Math.round(JSON.stringify(w.toJSON()).length / 1024);
            nations = w.activeNationIds.length; turn = w.turnNumber; epoch = w.epoch || '—';
            seed = w.seed; cells = w.gridW + '×' + w.gridH; polys = (w.polygons || []).length; phase = w.turn ? w.turn.phase : '—';
          }
        } catch { /* ignore */ }
        const lines = [
          `World Soup · диагностика · сборка ${BUILD}`,
          `FPS: ${fps} · кадр: ${frameMs.toFixed(1)} мс`,
          `Карта: ${w ? (w.mapId || '—') : 'не загружена'} · клетки ${cells} · полигонов ${polys}`,
          `Сид: ${seed} · ход ${turn} · эпоха ${epoch} · фаза ${phase}`,
          `Наций: ${nations} · сохранение: ~${saveKb} КБ`,
          `Экран: ${window.innerWidth}×${window.innerHeight} · dpr ${window.devicePixelRatio || 1}`,
        ];
        box._log = lines.join('\n');
        pre.textContent = box._log;
      };
      btn.addEventListener('click', () => {
        const text = box._log || '';
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
          else { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
          btn.textContent = 'Скопировано';
          setTimeout(() => { btn.textContent = 'Скопировать лог'; }, 1200);
        } catch { /* ignore */ }
      });
      this._debugTimer = setInterval(render, 500);
      render();
    } catch (err) { console.warn('debug panel', err); }
  }
  // ---- ссылка-приглашение (п. 143)
  _readInviteHash() {
    try {
      const raw = String(location.hash || '');
      const m = raw.match(/(?:^#|&)w=([^&]+)/);
      return m ? m[1] : null;
    } catch { return null; }
  }
  // Открыть партию из ссылки-приглашения #w=... (мир + необязательные настройки).
  async openInvite(b64, { silent = false } = {}) {
    const obj = decodeInvite(b64);
    if (!obj) { if (!silent) toast('Ссылка-приглашение повреждена или нечитаема.', 'err', 4500); return false; }
    const parsed = parseWsoupFile(obj);
    if (!parsed.ok) { if (!silent) toast('Ссылка не содержит корректной партии: ' + parsed.error, 'err', 4500); return false; }
    try {
      showLoading('Открытие партии по ссылке...', parsed.data.map?.title || parsed.data.map?.id || '', 40);
      await new Promise(r => setTimeout(r, 20));
      if (parsed.settings) {
        for (const key of ['cards', 'traits', 'mechanics', 'audio', 'video', 'ui']) {
          if (parsed.settings[key] && typeof parsed.settings[key] === 'object') this.settings[key] = { ...this.settings[key], ...parsed.settings[key] };
        }
        this.applySettings();
      }
      const world = World.fromJSON(parsed.data, this.settings);
      await prepareWorldLeaders(world);
      this.startWorld(world, { skipFirstDialog: true });
      this.audio?.play?.('turn');
      toast(`Партия по ссылке открыта: ${world.mapTitle || world.mapId}, ход ${world.turnNumber}.`, 'ok', 3600);
      hideLoading(100);
      return true;
    } catch (err) {
      console.error(err);
      hideLoading();
      if (!silent) toast('Не удалось открыть партию по ссылке: ' + (err && err.message ? err.message : err), 'err', 5000);
      return false;
    }
  }
  // Ссылка-приглашение на текущую партию.
  makeInviteLink() {
    const w = this.world;
    if (!w) return '';
    const obj = makeWsoupFile(w, null, { invite: true });
    const base = location.href.split('#')[0];
    return `${base}#w=${encodeInvite(obj)}`;
  }

  applyUiScale() {
    const v = clamp(Number(this.settings.video.uiScale) || 1, BALANCE.video.minUiScale, BALANCE.video.maxUiScale);
    document.documentElement.style.setProperty('--ui-scale', String(v));
    const app = $('#app');
    if (app) app.dataset.uiScale = String(v);
  }

  _bindMenuExtra() {
    // Кнопка «Вернуться к игре» в главном меню (если партия активна)
    const tabs = $('.menu-tabs');
    if (tabs && !$('#btn-resume-game')) {
      const btn = h('button', { id: 'btn-resume-game', class: 'btn btn-sm', style: { marginLeft: 'auto' }, text: '← Вернуться к игре', title: 'Закрыть меню и продолжить текущую партию' });
      btn.addEventListener('click', () => { if (this.world) this.hideMenu(); });
      tabs.appendChild(btn);
    }
    const cont = $('#btn-continue-game');
    if (cont) cont.addEventListener('click', () => this.continueAutosave());
    this._refreshContinueBtn();
  }

  _refreshContinueBtn() {
    const box = $('#continue-box');
    if (!box) return;
    const info = this._autosaveInfo;
    box.classList.toggle('hidden', !info);
    const meta = $('#continue-meta');
    if (meta && info) {
      let when = '';
      try { when = new Date(info.savedAt).toLocaleString('ru-RU'); } catch { /* ignore */ }
      meta.textContent = `${info.mapTitle || info.mapId || 'Карта'} · ход ${info.turn || 1}${when ? ' · ' + when : ''}`;
    }
  }

  // ================================================================ autosave
  // Автосохранение: дебаунс + запуск в простое (requestIdleCallback), чтобы сериализация
  // 600+ КБ мира не попадала в жест/штрих. Во время рисования запись откладывается.
  requestAutosave(delay = 350) {
    if (!this.world) return;
    if (this._autosaveTimer) { clearTimeout(this._autosaveTimer); this._autosaveTimer = 0; }
    if (this._autosaveIdle && typeof cancelIdleCallback === 'function') { cancelIdleCallback(this._autosaveIdle); this._autosaveIdle = 0; }
    this._autosaveTimer = setTimeout(() => {
      this._autosaveTimer = 0;
      const run = () => {
        this._autosaveIdle = 0;
        if (this._drawing) { this.requestAutosave(1200); return; }
        this._writeAutosaveNow();
      };
      if (typeof requestIdleCallback === 'function') this._autosaveIdle = requestIdleCallback(run, { timeout: 2000 });
      else run();
    }, delay);
  }

  async _writeAutosaveNow() {
    const w = this.world;
    if (!w || !Object.keys(w.nations).length) return;
    if (this._autosaveBusy) { this._autosaveAgain = true; return; }
    this._autosaveBusy = true;
    try {
      const rec = makeAutosaveRecord(w);
      const ok = await writeAutosave(rec);
      if (ok) {
        this._autosaveInfo = rec;
        this._refreshContinueBtn();
      }
    } catch (err) { console.warn('Автосохранение:', err); }
    this._autosaveBusy = false;
    if (this._autosaveAgain) { this._autosaveAgain = false; this.requestAutosave(120); }
  }

  flushAutosave() {
    if (this._autosaveTimer) { clearTimeout(this._autosaveTimer); this._autosaveTimer = 0; }
    if (this._autosaveIdle && typeof cancelIdleCallback === 'function') { cancelIdleCallback(this._autosaveIdle); this._autosaveIdle = 0; }
    if (!this.world || !Object.keys(this.world.nations).length) return;
    this._writeAutosaveNow();
  }

  // Автосохранение: последний слот; если он повреждён — пробуем предыдущие (ротация, п. 141).
  async continueAutosave(slot = null) {
    let candidates = [];
    if (slot != null) {
      const r = await loadAutosaveSlot(slot);
      if (r) candidates.push(r);
    } else {
      if (this._autosaveInfo) candidates.push(this._autosaveInfo);
      const slots = await loadAutosaveSlots();
      for (const s of slots) {
        const r = await loadAutosaveSlot(s.slot);
        if (r && !candidates.some(c => c.savedAt === r.savedAt)) candidates.push(r);
      }
      if (!candidates.length) {
        const r = await loadAutosave();
        if (r) candidates.push(r);
      }
    }
    if (!candidates.length) {
      this._autosaveInfo = null;
      this._refreshContinueBtn();
      toast('Автосохранение не найдено.', 'warn');
      return;
    }
    let lastErr = '';
    for (let ci = 0; ci < candidates.length; ci++) {
      const rec = candidates[ci];
      if (!rec || !rec.data) continue;
      try {
        showLoading('Загрузка автосохранения...', rec.mapTitle || '', 25);
        await new Promise(r => setTimeout(r, 20));
        const v = validateSaveData(rec.data);
        if (!v.ok) { lastErr = v.error; hideLoading(); continue; }
        showLoading('Восстановление мира...', rec.mapTitle || '', 65);
        await new Promise(r => setTimeout(r, 20));
        const world = World.fromJSON(v.data, this.settings);
        await prepareWorldLeaders(world);
        this.startWorld(world, { skipFirstDialog: true });
        this.audio.play('turn');
        if (ci > 0) toast('Последнее автосохранение повреждено — восстановлено предыдущее.', 'warn', 4200);
        toast(`Партия продолжена: ${rec.mapTitle || world.mapTitle || ''}, ход ${world.turnNumber}.`, 'ok');
        hideLoading(120);
        return;
      } catch (err) { console.error(err); lastErr = err && err.message ? err.message : String(err); hideLoading(); }
    }
    toast('Не удалось продолжить партию: ' + (lastErr || 'автосохранение повреждено.'), 'err', 5000);
  }
  // «Восстановить предыдущее» (п. 141): загрузить более ранний слот автосохранения.
  async restorePreviousAutosave() {
    const slots = await loadAutosaveSlots();
    if (!slots.length) { toast('Слотов автосохранения нет.', 'warn'); return; }
    const cur = this.world ? this.world.turnNumber : -1;
    const prev = slots.find(s => s.slot !== 0) || slots[0];
    if (!prev) { toast('Предыдущих автосохранений нет.', 'warn'); return; }
    await this.continueAutosave(prev.slot);
  }

  showMenu() {
    if (!this.el.menu) return;
    this.el.menu.classList.remove('hidden');
    for (const k of ['topbar', 'inspector', 'modeSwitch', 'sideButtons', 'hint', 'cursorHint']) {
      if (this.el[k]) this.el[k].classList.add('hidden');
    }
    const resume = $('#btn-resume-game');
    if (resume) resume.classList.toggle('hidden', !this.world);
    this._refreshContinueBtn();
    this.mobile?.closeAll();
    this.mobile?.sync?.();
    if (this.renderer) this.renderer.stop();
    if (this.menuUi) this.menuUi.refreshAll();
    if (this.world) this.flushAutosave();
  }

  hideMenu() {
    if (this.el.menu) this.el.menu.classList.add('hidden');
    for (const k of ['topbar', 'modeSwitch', 'sideButtons']) {
      if (this.el[k]) this.el[k].classList.remove('hidden');
    }
    this.mobile?.closeAll();
    this.mobile?.layout?.();
    if (this.renderer) {
      this.renderer.resize();
      this.renderer.start(this.settings.video.fpsLimit);
      this.renderer.requestRender();
    }
    this.refreshUI();
  }

  // ================================================================ start game
  async startMapFromMenu(desc, opts = {}) {
    if (!desc) return;
    if (document.pointerLockElement) document.exitPointerLock?.();
    // Подтверждение перед заменой текущей партии / автосохранения.
    if (!opts.skipConfirm) {
      const hasActive = !!(this.world && Object.keys(this.world.nations).length > 0);
      const hasAuto = !!(this._autosaveInfo || await loadAutosave());
      if (hasActive || hasAuto) {
        const ok = await confirmDialog(
          'Начать новую партию?',
          hasActive ? 'Текущая партия и автосохранение будут заменены новой игрой.' : 'Сохранённое автосохранение будет заменено новой игрой.',
          { okText: 'Начать новую', cancelText: 'Остаться' },
        );
        if (!ok) return;
      }
      // Старое автосохранение остаётся до тех пор, пока в новой партии не появится первая нация:
      // так его можно будет продолжить, если игрок передумает на экране создания страны.
    }
    try {
      showLoading('Загрузка карты...', mapDisplayTitle(desc), 12);
      await new Promise(r => setTimeout(r, 20));
      const mapData = await loadWorldMap(desc);
      showLoading('Подготовка мира...', mapDisplayTitle(desc), 55);
      await new Promise(r => setTimeout(r, 20));
      const seedNum = seedToUint(opts.seed);
      const world = new World(mapData, this.settings, seedNum == null ? undefined : seedNum);
      // Задача 14: дожидаемся реестра регионов карты до создания первых правителей,
      // чтобы имена и династии сразу брались из своего региона (офлайн — не блокирует).
      await prepareWorldLeaders(world);
      if (opts.seed != null && opts.seed !== '') world.seedInput = String(opts.seed);
      // Стартовые кластеры (п. 132): N наций сразу с территориями, столицами и религиями.
      if (opts.startClusters && !(Array.isArray(opts.startNations) && opts.startNations.length)) {
        try {
          placeStartClusters(world, Math.max(1, Math.min(8, Number(opts.startClusters) || 3)), { seed: seedNum == null ? undefined : (seedNum >>> 0) });
          world.drawOffer();
        } catch (err) { console.warn('placeStartClusters', err); }
      }
      // Сценарий/карта с заранее заданными стартовыми нациями (без диалога первой нации).
      if (Array.isArray(opts.startNations) && opts.startNations.length) {
        opts.startNations.forEach((sn, i) => {
          if (!sn) return;
          if (i === 0) {
            const n = world.initFirstNation({ name: sn.name || null, color: sn.color || null });
            if (sn.isTribe) n.isTribe = true;
          } else {
            const origin = sn.color ? world.createOrigin({ name: sn.name, color: sn.color }) : world.createOrigin();
            world.createNation({ name: sn.name || null, color: sn.color || null, originId: origin.id, isTribe: !!sn.isTribe });
          }
        });
        world.selectedNationId = world.activeNationIds[0] || null;
      }
      const hasSeedNations = (Array.isArray(opts.startNations) && opts.startNations.length > 0) || !!opts.startClusters;
      this.startWorld(world, { skipFirstDialog: !!opts.skipFirstDialog || hasSeedNations });
      if (opts.freeDraw && world.selectedNationId) {
        world.activateFreeDraw(true);
        world._freeDrawReturn = null; // выход из стартового свободного рисования ведёт к колоде
        this.renderer?.invalidateAll?.();
        this.refreshUI();
      }
      if (opts.seed != null && opts.seed !== '') toast(`Сид партии: ${opts.seed}`, 'info', 3200);
    } catch (err) {
      console.error(err);
      hideLoading();
      toast('Не удалось загрузить карту: ' + (err && err.message ? err.message : err), 'err', 5000);
    }
  }

  // Исторический сценарий (п. 131): id из maps/processed/scenarios.json.
  async startScenario(id) {
    try {
      showLoading('Загрузка сценария...', String(id), 15);
      await new Promise(r => setTimeout(r, 20));
      const res = await buildScenarioWorld(id, this.settings);
      await prepareWorldLeaders(res.world);
      this.startWorld(res.world, { skipFirstDialog: true });
      hideLoading(150);
      toast(`Сценарий «${res.scenario.title}»: ${res.scenario.subtitle || ''}`, 'ok', 3600);
    } catch (err) { console.error(err); hideLoading(); toast('Не удалось загрузить сценарий: ' + (err && err.message ? err.message : err), 'err', 5000); }
  }
  // Точка события для анимаций (п. 78): центр нации или заданные координаты.
  _fx(kind, opts = {}) {
    const r = this.renderer, w = this.world;
    if (!r || typeof r.addEventFx !== 'function' || !w) return;
    let x = opts.x, y = opts.y;
    const n = opts.nation || (opts.nationId != null ? w.nations[opts.nationId] : null);
    if ((x == null || y == null) && n) {
      const gw = w.gridW, owner = w.owner; let sx = 0, sy = 0, c = 0;
      for (let i = 0; i < owner.length; i++) if (owner[i] === n.id) { sx += i % gw; sy += (i / gw) | 0; c++; }
      if (c) { x = (sx / c + 0.5) * w.cellW; y = (sy / c + 0.5) * w.cellH; }
      else if (n.lastCenter) { x = n.lastCenter.x; y = n.lastCenter.y; }
    }
    if (x == null || y == null) { x = w.width / 2; y = w.height / 2; }
    r.addEventFx(kind, x, y, { color: (n && n.color) || null });
  }

  startWorld(world, { skipFirstDialog = false } = {}) {
    if (this._cauldron) this.cauldronStop();
    this._clearDrawPending();
    this.world = world;
    this._attachChronicle(world);
    this.inspector = null;
    this._lastNotice = null;
    this.pendingSplitRevive = null;
    world.settings = this.settings;
    if (!this.renderer) {
      this.renderer = new CanvasRenderer(this.el.canvas, world, this.settings);
    }
    this.renderer.setWorld(world, this.settings);
    this.renderer.setMode(this.mode);
    this.mobile?.resetInspector();
    this.hideMenu();
    this.mobile?.layout?.();
    this.renderer.resize();
    this._updateFitMargins();
    // Телефон: камера вписывает карту по высоте и наводится на выбранную нацию; ПК — обычное вписывание.
    if (this.mobile && this.mobile.active) this.mobile.focusWorld();
    else this.renderer.fitMap();
    hideLoading();
    this.audio.setSettings(this.settings.audio);
    try { this.audio?.setMusicEra?.(world.epoch || null); } catch { /* ignore */ }
    this._setModeButtons();
    if (!skipFirstDialog && Object.keys(world.nations).length === 0) {
      this.openFirstNationDialog();
    } else {
      if (Object.keys(world.nations).length && world.selectedNationId) {
        this.inspector = { kind: 'nation', id: world.selectedNationId };
      }
      this.renderer.invalidateAll();
      this.refreshUI();
    }
    if (Object.keys(world.nations).length) {
      this._autosaveInfo = null;
      this.requestAutosave(80);
    }
  }

  // ================================================================ settings
  applySettings() {
    this.applyUiScale();
    applyMotionPreference(this.settings);
    if (this.renderer) {
      this.renderer.setSettings(this.settings);
      this.renderer.setFpsLimit(this.settings.video.fpsLimit);
      this.renderer.requestRender();
    }
    if (this.audio) this.audio.setSettings(this.settings.audio);
    persistSettings(this.settings).catch(() => {});
    if (this.world) {
      this.world.applyFortRadius();
      this.refreshUI();
    }
  }

  // ================================================================ летопись мира
  // Каждое уведомление мира дублируется в структурированную летопись (world.chronicle).
  _attachChronicle(world) {
    ensureChronicle(world);
    if (world._chronHooked) return;
    world._chronHooked = true;
    const orig = world.notify.bind(world);
    world.notify = (text, kind = 'info') => {
      orig(text, kind);
      const notices = world.notices;
      const n = notices && notices.length ? notices[notices.length - 1] : null;
      const prev = world.chronicle ? world.chronicle.lastEpochSummary : null;
      try { recordNotice(world, n); } catch (err) { console.warn('chronicle', err); }
      // Голос летописца (п. 113): audio.announce сам проверяет settings.audio.voice === true.
      try { if (typeof text === 'string' && text.length >= 12 && !/^Сначала /.test(text)) this.audio?.announce?.(text); } catch { /* ignore */ }
      if (world.chronicle && world.chronicle.lastEpochSummary && world.chronicle.lastEpochSummary !== prev) {
        this._pendingEpochSummary = world.chronicle.lastEpochSummary;
      }
    };
  }

  _flushEpochSummary() {
    const s = this._pendingEpochSummary;
    if (!s || !this.world) return;
    this._pendingEpochSummary = null;
    openModal({
      title: 'Итоги эпохи',
      body: epochSummaryNode(s),
      className: 'epoch-summary-modal',
      buttons: [
        { label: 'Открыть летопись', onClick: () => { openChronicleModal(this); } },
        { label: 'Продолжить', class: 'btn-primary', onClick: () => true },
      ],
    });
  }

  openChronicle(opts = {}) {
    if (!this.world) return null;
    this.audio?.unlock?.();
    return openChronicleModal(this, opts);
  }
  // ---- машина времени (п. 4): список снимков и откат к ходу
  timeTravelSnapshots() {
    const w = this.world;
    if (!w || typeof w.timeTravelSnapshots !== 'function') return [];
    return w.timeTravelSnapshots();
  }
  timeTravelTo(turn) {
    const w = this.world;
    if (!w || typeof w.timeTravelTo !== 'function') return false;
    let nw = null;
    try { nw = w.timeTravelTo(turn); } catch (err) { console.warn('timeTravelTo', err); nw = null; }
    if (!nw) { toast(`Снимок хода ${turn} не найден.`, 'warn'); return false; }
    if (this._cauldron) this.cauldronStop();
    this._clearDrawPending?.();
    this.pendingSplitRevive = null;
    this.inspector = null;
    this._lastNotice = null;
    this._attachChronicle(nw);
    this.world = nw;
    nw.settings = this.settings;
    if (this.renderer) {
      this.renderer.setWorld(nw, this.settings);
      this.renderer.setMode(this.mode);
    }
    this.audio?.play?.('turn');
    if (nw.selectedNationId && nw.nations[nw.selectedNationId]) this.inspector = { kind: 'nation', id: nw.selectedNationId };
    this.renderer?.invalidateAll?.();
    this.refreshUI?.();
    this.requestAutosave(120);
    toast(`Время повернуло вспять: ход ${nw.turnNumber}. Можно переиграть развилку.`, 'ok', 3600);
    return true;
  }

  // ---- приоритет B (разделы 2–3): обёртки над опциональными механиками World для UI.
  // Все они необязательны: если панель/кнопка не вызывает их, игра ведёт себя как раньше.
  originTree() {
    const w = this.world;
    if (!w || typeof w.originTree !== 'function') return [];
    return w.originTree();
  }
  nationSummary(nationId = null) {
    const w = this.world;
    if (!w) return null;
    const id = nationId == null ? w.selectedNationId : nationId;
    const n = w.nations[id];
    if (!n) return null;
    const m = this.settings.mechanics || {};
    return {
      id: n.id, name: n.name, label: w.nationLabel(n),
      dynasty: m.dynasties ? (w.dynastyLabel(n) || '') : '',
      title: m.leaderTitles ? (w.leaderTitle(n) || '') : '',
      nickname: n.nickname || '',
      leader: n.leader ? n.leader.name : '',
      leaderAge: n.leader && Number.isFinite(n.leader.age) ? n.leader.age : null,
      leaderYears: n.leader ? (Number.isFinite(n.leader.yearsInPower) ? n.leader.yearsInPower : 0) : 0,
      heir: n.heir ? (n.heir.name || '') : '',
      area: n.area,
      capital: (m.capitals && n.capital) ? { ...n.capital, lost: !!n.capitalLost } : null,
      capitalLost: !!n.capitalLost,
      culture: m.culture ? (Number(n.culture) || 0) : 0,
      population: m.population ? (Number(n.population) || 0) : 0,
      spices: m.spices ? (w.nationSpices(n) || null) : null,
      pacts: w.activePacts(n.id),
    };
  }
  _afterMechanicsChange({ borders = false, labels = true } = {}) {
    this.drainNotices();
    this.renderer?.invalidateAll({ borders, labels });
    this.renderer?.invalidateOverlay?.();
    this.refreshUI();
    this.requestAutosave();
  }
  // 23. ручное пробуждение исчезнувшей нации (кнопка «Пробудить» в списке исчезнувших).
  awakenDead(deadIndex) {
    const w = this.world;
    if (!w || typeof w.awakenDead !== 'function') return false;
    if (!w.deadNations || !w.deadNations[deadIndex]) { toast('Нация не найдена в списке исчезнувших.', 'warn'); return false; }
    const nation = w.awakenDead(deadIndex);
    if (!nation) { this.audio?.play?.('error'); this.drainNotices(); return false; }
    this.inspector = { kind: 'nation', id: nation.id };
    this.audio?.play?.('turn');
    this._afterMechanicsChange({ borders: true });
    toast(`Нация ${nation.name} пробудилась!`, 'ok', 3200);
    return true;
  }
  // 21. столица: назначить в центр страны или перенести (relocate=true).
  setCapital(relocate = false, nationId = null) {
    const w = this.world;
    if (!w) return false;
    if (!this.settings.mechanics.capitals) { toast('Столицы выключены в настройках механик.', 'warn'); return false; }
    const id = nationId == null ? w.selectedNationId : nationId;
    const c = relocate ? w.relocateCapital(id) : w.makeCapital(id);
    if (!c) { this.drainNotices(); toast('Не удалось назначить столицу: у нации нет территории.', 'warn'); return false; }
    this.audio?.play?.('click');
    this._afterMechanicsChange();
    return true;
  }
  // 38. осада форта: по id или по мировым координатам клика.
  siegeFort(fortId) {
    const w = this.world;
    if (!w) return false;
    const ok = w.siegeFort(fortId);
    if (!ok) { this.audio?.play?.('error'); this.drainNotices(); this.refreshUI(); return false; }
    this.audio?.play?.('click');
    this._afterMechanicsChange();
    return true;
  }
  siegeFortAt(wx, wy) {
    const w = this.world;
    if (!w) return false;
    const ok = w.siegeFortAt(wx, wy);
    if (!ok) { this.audio?.play?.('error'); this.drainNotices(); this.refreshUI(); return false; }
    this.audio?.play?.('click');
    this._afterMechanicsChange();
    return true;
  }
  // 39. пакты и дань.
  _pactAction(fn) {
    const w = this.world;
    if (!w) return false;
    if (!this.settings.mechanics.pacts) { toast('Пакты и дань выключены в настройках механик.', 'warn'); return false; }
    const r = fn(w);
    this.drainNotices();
    if (!r) { this.audio?.play?.('error'); return false; }
    this.audio?.play?.('click');
    this.refreshUI();
    this.requestAutosave();
    return true;
  }
  makeBorderPact(aId, bId) { return this._pactAction((w) => w.makeBorderPact(aId, bId)); }
  takeTribute(fromId, toId) { return this._pactAction((w) => w.takeTribute(fromId, toId)); }
  makeTradePact(aId, bId) { return this._pactAction((w) => w.makeTradePact(aId, bId)); }
  // 42. «Заглянуть в котёл»: прогноз на копии мира, оригинал не меняется.
  forecast(steps) {
    const w = this.world;
    if (!w || typeof w.forecast !== 'function') return null;
    const res = w.forecast(steps);
    this._lastForecast = res;
    if (res) { this.drainNotices(); toast(res.text, 'info', 5200); }
    return res;
  }
  // 41. «Котёл варится»: ИИ разыгрывает карты за выбранную нацию (или за все) с выбранной скоростью.
  cauldronRunning() { return !!(this._cauldron && this._cauldron.running); }
  cauldronStart(speed = null, opts = {}) {
    const w = this.world;
    if (!w) return false;
    const m = this.settings.mechanics;
    if (speed != null) m.cauldronSpeed = Number(speed);
    if (![1, 3, 10].includes(Number(m.cauldronSpeed))) m.cauldronSpeed = 3;
    if (opts.all != null) m.cauldronAll = !!opts.all;
    this.cauldronStop();
    const state = { world: w, running: true, timer: null, steps: 0 };
    this._cauldron = state;
    const tick = () => {
      if (this._cauldron !== state || !state.running || this.world !== state.world || !this.world) return;
      const ww = this.world;
      if (!ww.turn || !Object.keys(ww.nations).length) { this.cauldronStop('Мир затих: играть больше некому.'); return; }
      let res = null;
      try { res = ww.autoPlayTurn(); } catch (err) { console.warn('cauldron', err); this.cauldronStop('Котёл перегрелся — автоигра остановлена.'); return; }
      state.steps++;
      this.pendingSplitRevive = null;
      this.audio?.play?.('turn');
      this._afterMechanicsChange({ borders: true });
      this._flushEpochSummary?.();
      if (!res) { this.cauldronStop('Котёл перестал вариться: ход невозможен.'); return; }
      const sp = Math.max(1, Number(m.cauldronSpeed) || 3);
      state.timer = setTimeout(tick, Math.round(1000 / sp));
    };
    tick();
    return true;
  }
  cauldronPause() {
    const c = this._cauldron;
    if (!c) return false;
    c.running = false;
    if (c.timer) { clearTimeout(c.timer); c.timer = null; }
    return true;
  }
  cauldronResume() {
    const c = this._cauldron;
    if (!c || this.world !== c.world) { this._cauldron = null; return false; }
    if (c.running && c.timer) return true;
    const speed = this.settings.mechanics.cauldronSpeed;
    return this.cauldronStart(speed, { all: this.settings.mechanics.cauldronAll });
  }
  cauldronStop(msg = null) {
    const c = this._cauldron;
    if (c) {
      c.running = false;
      if (c.timer) { clearTimeout(c.timer); c.timer = null; }
    }
    this._cauldron = null;
    if (msg) toast(msg, 'info', 3600);
  }
  cauldronStep(n = 1) {
    const w = this.world;
    if (!w) return 0;
    let done = 0;
    for (let i = 0; i < Math.max(1, n | 0); i++) {
      let res = null;
      try { res = w.autoPlayTurn(); } catch (err) { console.warn('cauldron step', err); break; }
      if (!res) break;
      done++;
    }
    if (done) {
      this.pendingSplitRevive = null;
      this.audio?.play?.('turn');
      this._afterMechanicsChange({ borders: true });
      this._flushEpochSummary?.();
    }
    return done;
  }
  // ================================================================ notices / UI sync
  drainNotices() {
    const w = this.world;
    if (!w) return;
    const arr = w.notices;
    if (!arr.length) return;
    let start = 0;
    if (this._lastNotice && arr.length) {
      const idx = arr.lastIndexOf(this._lastNotice);
      if (idx >= 0) start = idx + 1;
      else {
        // ищем по ссылке не вышло — покажем только последние 3
        start = Math.max(0, arr.length - 3);
      }
    }
    for (let i = start; i < arr.length; i++) {
      const n = arr[i];
      toast(n.text, n.kind, 3600);
    }
    this._lastNotice = arr[arr.length - 1];
  }

  onWorldChanged({ borders = true, labels = true, fullTerritory = false } = {}) {
    if (!this.renderer) return;
    // Подписи пересчитываются с задержкой (debounce), границы — тоже, чтобы не тормозить при движении кисти.
    this.renderer.markTerritoryDirty({ borders, labels });
  }

  refreshUI() {
    if (!this.world) return;
    const w = this.world;
    const s = this.settings;

    // Режим карты
    this._setModeButtons();

    // Выбранная нация
    const sel = w.selectedNation();
    if (this.el.selectedNationName) this.el.selectedNationName.textContent = sel ? sel.name : '—';

    // Draw Power
    const phase = w.turn.phase;
    if (this.el.dpValue && this.el.dpFill) {
      if (w.freeDraw || phase === 'freedraw') {
        this.el.dpValue.textContent = '∞';
        this.el.dpFill.style.width = '100%';
        this.el.dpFill.classList.remove('low');
      } else if (phase === 'active' && w.turn.budgetMax > 0) {
        const b = Math.max(0, w.turn.budget);
        this.el.dpValue.textContent = `${Math.ceil(b)} / ${Math.round(w.turn.budgetMax)}`;
        const pct = clamp((b / w.turn.budgetMax) * 100, 0, 100);
        this.el.dpFill.style.width = pct + '%';
        this.el.dpFill.classList.toggle('low', pct < 25);
      } else {
        this.el.dpValue.textContent = '0';
        this.el.dpFill.style.width = '0%';
        this.el.dpFill.classList.remove('low');
      }
    }

    // End Age
    if (this.el.btnEndAge) {
      if (w.epoch && BALANCE.ages[w.epoch]) {
        this.el.btnEndAge.classList.remove('hidden');
        this.el.btnEndAge.textContent = `Завершить эпоху: ${BALANCE.ages[w.epoch].name}`;
      } else this.el.btnEndAge.classList.add('hidden');
    }

    // Карта хода
    const def = w.cardDef();
    const firstDraw = w.isFirstDraw();
    const epochInfo = w.epoch ? BALANCE.ages[w.epoch] : null;
    if (this.el.cardKicker) {
      let kick = `Ход ${w.turnNumber} · Колода`;
      if (firstDraw) kick = `Ход ${w.turnNumber} · Основание страны`;
      else if (w.freeDraw) kick = `Ход ${w.turnNumber} · Свободное рисование`;
      else if (epochInfo) kick = `Ход ${w.turnNumber} · ${epochInfo.name}`;
      if (w.turn.action && w.turn.action.kind === 'migration' && w.turn.action.phase === 'erase') kick += ' · Переселение: стирание';
      else if (w.turn.action && w.turn.action.kind === 'migration' && w.turn.action.phase === 'draw') kick += ' · Переселение: рисование';
      this.el.cardKicker.textContent = kick;
      if (epochInfo && !firstDraw) this.el.cardKicker.style.color = epochInfo.color; else this.el.cardKicker.style.color = '';
    }
    if (this.el.cardName) {
      this.el.cardName.textContent = firstDraw
        ? 'Нарисуйте свою страну'
        : (def ? def.ru : '—');
    }
    if (this.el.cardDesc) {
      let d = firstDraw
        ? 'Свободный старт: нарисуйте территорию своей страны (запас кисти как у «Среднего расширения»). Затем нажмите «Готово» — откроется колода карт.'
        : (def ? def.desc : '');
      if (w.turn.action && w.turn.action.kind === 'split' && phase === 'active') {
        d += ` Выделено клеток: ${w.turn.action.marked.length} / ${w.turn.action.limit}.`;
      }
      if (phase === 'council' && w.turn.action && w.turn.action.kind === 'council') {
        d += ' Выберите одну из вытянутых карт в открытом окне — остальные сгорят.';
      }
      if (phase === 'joker' && w.turn.action && w.turn.action.kind === 'joker') {
        d += ' Джокер: выберите любую доступную карту в открытом окне.';
      }
      if (w.turn.action && w.turn.action.kind === 'migration' && phase === 'active' && w.turn.action.phase === 'erase') {
        d = 'Фаза 1/2 — стирание: зажмите ЛКМ и сотрите часть территории племени, затем отпустите кнопку.';
      } else if (w.turn.action && w.turn.action.kind === 'migration' && phase === 'active' && w.turn.action.phase === 'draw') {
        d = 'Фаза 2/2 — переселение: нарисуйте территорию племени в новом месте.';
      }
      this.el.cardDesc.textContent = d;
    }

    // Кнопки хода: единый слот #btn-play-card (розыгрыш карты / действие карты / завершение хода).
    const playBtn = this.el.btnPlayCard;
    const refreshBtn = this.el.btnRefresh;
    if (playBtn) {
      const isFree = w.freeDraw || phase === 'freedraw';
      let label = 'Разыграть карту';
      let enabled = false;
      let title = '';
      let show = true;
      if (isFree) {
        // В свободном рисовании ход завершает только выход через «Выйти» (#btn-cancel).
        show = false;
      } else if (firstDraw) {
        enabled = !!(sel && sel.area > 0);
        label = 'Готово';
        title = enabled ? 'Закончить рисование и получить первую карту' : 'Сначала нарисуйте территорию страны';
      } else if (phase === 'offer') {
        enabled = !!def && !w.freeDraw;
        title = 'Разыграть выпавшую карту';
      } else if (phase === 'active' && w.turn.action) {
        const a = w.turn.action;
        if (a.kind === 'await_create') { enabled = true; label = 'Создать нацию'; title = 'Открыть окно создания нации'; }
        else if (a.kind === 'split' && a.marked.length > 0) { enabled = true; label = 'Завершить раскол'; title = 'Создать нацию из выделенных клеток'; }
        else if (['found_religion', 'adopt_religion', 'diverge_origin'].includes(a.kind)) { enabled = true; label = 'Открыть окно'; title = 'Открыть окно карты'; }
        else { enabled = true; label = 'Завершить карту'; title = 'Завершить карту и перейти к следующему ходу'; }
      } else if (phase === 'done' || phase === 'active') {
        enabled = true;
        label = 'Завершить карту';
        title = 'Завершить карту и перейти к следующему ходу';
      } else if (phase === 'council') {
        label = 'Разыграть карту';
        title = 'Сначала выберите карту в окне «Совет мудрецов»';
      } else if (phase === 'joker') {
        label = 'Разыграть карту';
        title = 'Сначала выберите карту в окне «Джокер»';
      }
      playBtn.textContent = label;
      playBtn.disabled = !enabled;
      playBtn.title = title;
      playBtn.classList.toggle('hidden', !show);
      playBtn.classList.toggle('btn-primary', true);
    }
    if (refreshBtn) {
      const canRefresh = phase === 'offer' && !firstDraw;
      refreshBtn.classList.toggle('hidden', !canRefresh);
      refreshBtn.disabled = !canRefresh;
      refreshBtn.textContent = 'Другая карта';
      refreshBtn.title = canRefresh ? 'Пропустить карту и получить другую (до розыгрыша)' : 'Другая карта доступна только до розыгрыша';
    }
    if (this.el.btnCancel) {
      const canCancel = w.canCancel();
      this.el.btnCancel.classList.toggle('hidden', !canCancel);
      this.el.btnCancel.disabled = !canCancel;
      const isFree = w.freeDraw || phase === 'freedraw';
      this.el.btnCancel.textContent = isFree ? 'Выйти' : 'Отмена';
      this.el.btnCancel.title = isFree ? 'Выйти из свободного рисования' : 'Отменить разыгранную карту и вернуть состояние до неё (Esc)';
    }

    // Кисть / призрак / подсказка
    this._updateBrushAndGhost();
    this._updateHint();
    renderInspector(this);
    this.mobile?.sync();
    this.drainNotices();
    this._updateFitMargins();
    this._syncOverlays();
    if (this.renderer) this.renderer.requestRender();
  }

  _setModeButtons() {
    for (const b of $$('.mode-btn[data-mode]')) {
      b.classList.toggle('active', b.dataset.mode === this.mode);
    }
    // Компактная легенда активного режима карты (вместо всплывающих подсказок поверх карты).
    const legend = document.getElementById('mode-legend');
    if (legend) {
      const texts = {
        political: 'Страны: границы и цвета наций',
        origin: 'Происхождения: своё или от страны-родителя',
        faith: 'Религии: вера каждой нации',
        fort: 'Форты: зоны защиты крепостей',
      };
      legend.textContent = texts[this.mode] || '';
    }
  }

  // ================================================================ hints & cursor
  _updateBrushAndGhost() {
    const w = this.world, r = this.renderer;
    if (!w || !r) return;
    const action = w.turn.action;
    const phase = w.turn.phase;
    const sel = w.selectedNation();
    const drawish = !!sel && !!action && (phase === 'active' || phase === 'freedraw') &&
      (action.mode === 'expand' || action.mode === 'mark' || action.mode === 'erase');
    r.brush.visible = drawish;
    r.brush.r = this.brushRadius;
    if (this.el && this.el.brushCtl) this.el.brushCtl.classList.toggle('hidden', !drawish);
    if (this.el && this.el.brushValue && this.el.brushValue.textContent !== String(this.brushRadius)) this.el.brushValue.textContent = String(this.brushRadius);
    let bc = 'rgba(255,255,255,0.92)';
    if (action && action.mode === 'mark') bc = 'rgba(255,236,150,0.95)';
    else if (action && action.mode === 'erase') bc = 'rgba(255,140,120,0.95)';
    else if (w.freeDraw) bc = 'rgba(150,230,255,0.95)';
    r.brush.color = bc;
    // призрак размещения
    if (action && action.mode === 'place' && this._pointer.inside) {
      if (action.kind === 'place_fort') {
        r.ghost = { type: 'fort', wx: r.pointer.wx, wy: r.pointer.wy, radius: this.settings.mechanics.fortRadius };
      } else if (action.kind === 'place_marker') {
        r.ghost = { type: 'marker', wx: r.pointer.wx, wy: r.pointer.wy, icon: '★' };
      } else r.ghost = null;
    } else r.ghost = null;
    if (this.el.canvas) {
      this.el.canvas.style.cursor = (action && action.mode === 'pick') ? 'pointer' : 'crosshair';
    }
  }

  _updateHint() {
    const el = this.el.hint;
    if (!el) return;
    const w = this.world;
    if (!w) { el.classList.add('hidden'); return; }
    const action = w.turn.action;
    const phase = w.turn.phase;
    const sel = w.selectedNation();
    const T = !!this.isTouch;
    let text = '';
    if (w.isFirstDraw()) {
      // На ПК ту же инструкцию уже показывает карточка хода (#turn-box) — не дублируем её плашкой поверх карты.
      text = T
        ? ((sel && sel.area > 0) ? 'Дорисуйте территорию или нажмите «Готово».' : 'Нарисуйте пальцем стартовую территорию страны.')
        : '';
    } else if (w.freeDraw || phase === 'freedraw') {
      text = T
        ? 'Свободное рисование: рисуйте без ограничений. «Выйти» — к колоде.'
        : 'Свободное рисование: рисуйте без ограничений запаса кисти. Чтобы вернуться к колоде, нажмите «Выйти» (или «Отмена»).';
    } else if (action && phase === 'active') {
      switch (action.kind) {
        case 'draw':
          text = T
            ? 'Рисуйте пальцем · два пальца — сдвиг и масштаб.'
            : `Зажмите ЛКМ и рисуйте территорию для «${sel ? sel.name : '—'}».`;
          break;
        case 'split':
          text = action.marked.length > 0
            ? (T
              ? `Выделено ${action.marked.length} клеток. Нажмите «Завершить раскол», чтобы создать нацию.`
              : `Выделено ${action.marked.length} клеток. Отпустите кнопку и нажмите «Завершить раскол», чтобы создать нацию.`)
            : (T
              ? `Проведите пальцем по территории «${sel ? sel.name : '—'}», чтобы закрасить часть (до ${action.limit} клеток).`
              : `Зажмите ЛКМ и закрасьте часть территории «${sel ? sel.name : '—'}» (до ${action.limit} клеток), затем отпустите кнопку.`);
          break;
        case 'migration':
          text = action.phase === 'erase'
            ? (T
              ? 'Переселение, фаза 1/2: проведите пальцем по территории племени, чтобы стереть часть.'
              : 'Переселение, фаза 1/2: зажмите ЛКМ и сотрите кистью часть территории племени, затем отпустите кнопку.')
            : (T
              ? 'Переселение, фаза 2/2: нарисуйте пальцем территорию племени в новом месте.'
              : 'Переселение, фаза 2/2: нарисуйте территорию племени в новом месте.');
          break;
        case 'union':
          text = T
            ? `Коснитесь другой нации на карте, чтобы присоединить её к «${sel ? sel.name : '—'}».`
            : `Кликните по другой нации на карте, чтобы присоединить её к «${sel ? sel.name : '—'}».`;
          break;
        case 'spread':
          text = T
            ? `Коснитесь нации на карте, чтобы распространить на неё религию нации «${sel ? sel.name : '—'}».`
            : `Кликните по нации на карте, чтобы распространить на неё религию нации «${sel ? sel.name : '—'}».`;
          break;
        case 'await_create':
          text = action.cardKind === 'new_tribe'
            ? 'Создайте племя в окне, затем нарисуйте его территорию.'
            : 'Создайте нацию в окне (или возродите из списка исчезнувших), затем нарисуйте её территорию.';
          break;
        case 'place_fort':
          text = T
            ? 'Коснитесь суши на карте, чтобы построить форт выбранной нации.'
            : 'Кликните по суше на карте, чтобы построить форт выбранной нации.';
          break;
        case 'place_marker':
          text = T
            ? 'Коснитесь карты, чтобы поставить маркер.'
            : 'Кликните по карте, чтобы поставить маркер.';
          break;
        case 'found_religion':
        case 'adopt_religion':
        case 'diverge_origin':
          text = 'Заполните окно карты.';
          break;
        default:
          text = '';
      }
    } else if (phase === 'council') {
      text = 'Выберите одну из трёх карт в окне «Совет мудрецов» — остальные сгорят.';
    } else if (phase === 'done' && !w.freeDraw) {
      text = 'Нажмите «Завершить карту», чтобы перейти к следующему ходу.';
    } else if (phase === 'offer') {
      if (this.settings.mechanics.tutorialMode) {
        text = T
          ? 'Разыграйте карту хода или нажмите «Другая карта», чтобы пропустить её. Коснитесь нации на карте, чтобы открыть инспектор.'
          : 'Разыграйте карту хода или нажмите «Другая карта», чтобы пропустить её. Клик по нации на карте открывает инспектор.';
      }
    }
    if (this.settings.mechanics.tutorialMode && !text) {
      text = T
        ? 'Совет: при активном действии один палец рисует, иначе одним пальцем двигается карта; два пальца — масштаб. Размер кисти — в нижней панели.'
        : 'Совет: колесо мыши — зум, ПКМ или пробел + ЛКМ — перемещение по карте, клавиши [ и ] меняют размер кисти.';
    }
    if (text) {
      el.textContent = text;
      el.classList.remove('hidden');
      // На телефоне подсказка показывается 3 секунды и не мешает рисованию.
      if (this.mobile && this.mobile.active) {
        if (this._hintText !== text) {
          this._hintText = text;
          clearTimeout(this._hintTimer);
          this._hintTimer = setTimeout(() => { el.classList.add('hidden'); this._hintShown = false; }, 3000);
        }
      }
    } else {
      clearTimeout(this._hintTimer);
      this._hintText = '';
      el.classList.add('hidden');
    }
  }

  // ================================================================ обучение из 3 шагов
  maybeShowTutorial() {
    if (this._tutorialShown) return;
    try { if (localStorage.getItem('ws.tutorialDone') === '1') return; } catch {}
    this.showTutorial();
  }

  showTutorial() {
    if (this._tutorialShown) return;
    this._tutorialShown = true;
    const steps = TUTORIAL_STEPS;
    let step = 0;
    let modal = null;
    const finish = () => { try { localStorage.setItem('ws.tutorialDone', '1'); } catch {} };
    const render = () => {
      const s = steps[step];
      const body = h('div', { class: 'tutorial-body' },
        h('div', { class: 'tutorial-dots' }, steps.map((_, i) => h('span', { class: 'tutorial-dot' + (i === step ? ' active' : '') }))),
        h('p', { style: { margin: 0 }, text: s.text }));
      const last = step >= steps.length - 1;
      const next = openModal({
        title: s.title, body, dismissible: false, narrow: true,
        buttons: [
          { label: 'Пропустить', class: 'btn-ghost', onClick: (m) => { finish(); m.close(true); } },
          { label: last ? 'Понятно' : 'Далее', class: 'btn-primary', onClick: (m) => { if (last) { finish(); m.close(true); } else { step++; m.close(true); render(); } } },
        ],
      });
      modal = next;
    };
    render();
  }

  _updateFitMargins() {
    const r = this.renderer;
    if (!r || !r.setFitMargin) return;
    if (this.mobile && this.mobile.active) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const vis = (el) => !!el && !el.classList.contains('hidden');
    let top = 96, bottom = 40, left = 20, right = 20;
    // Сначала — только чтение геометрии (один проход, без вставки записей стилей между чтениями,
    // иначе браузер делает принудительный пересчёт раскладки на каждом getBoundingClientRect).
    const tb = this.el.topbar;
    const turn = document.getElementById('turn-box');
    const sb = this.el.sideButtons;
    const tbR = vis(tb) ? tb.getBoundingClientRect() : null;
    const turnR = vis(turn) ? turn.getBoundingClientRect() : null;
    const sbR = vis(sb) ? sb.getBoundingClientRect() : null;
    // Затем — запись.
    if (tbR && tbR.width > 0) {
      const tbBottom = Math.round(tbR.bottom);
      top = Math.max(top, tbBottom + 8);
      if (this._topbarH !== tbBottom) {
        this._topbarH = tbBottom;
        document.documentElement.style.setProperty('--topbar-h', tbBottom + 'px');
      }
    }
    if (turnR) bottom = Math.max(bottom, Math.round(vh - turnR.top) + 10);
    if (sbR) right = Math.max(right, Math.round(vw - sbR.left) + 8);
    if (Math.abs((r.fitMargin.top - top) + (r.fitMargin.bottom - bottom) + (r.fitMargin.x - left) + ((r.fitMargin.right ?? r.fitMargin.x) - right)) > 1) {
      r.setFitMargin(top, bottom, left, right);
    }
  }

  updateCursorHint() {
    const el = this.el.cursorHint;
    if (!el) return;
    const w = this.world, r = this.renderer;
    if (this.isTouch) { el.classList.add('hidden'); return; }
    if (!w || !r || !this._pointer.inside || !this.el.canvas) { el.classList.add('hidden'); return; }
    if (this._pan && this._pan.active) { el.classList.add('hidden'); return; }
    const sx = this._pointer.sx, sy = this._pointer.sy;
    const action = w.turn.action;
    const phase = w.turn.phase;
    const sel = w.selectedNation();
    let text = '';
    const idx = w.cellOfWorld(r.pointer.wx, r.pointer.wy);
    const drawish = !!sel && !!action && (phase === 'active' || phase === 'freedraw') && ['expand', 'mark', 'erase'].includes(action.mode);
    // Чудеса света (задача 17): курсор-указатель и подсказка над маркером чуда (только вне режимов-действий и при оверлее)
    const actMode = action && (phase === 'active' || phase === 'freedraw') ? action.mode : null;
    const actionClick = actMode === 'place' || actMode === 'pick' || actMode === 'expand' || actMode === 'mark' || actMode === 'erase';
    const hoverW = (!actionClick && r.overlays && r.overlays.wonders && r._hoverWonderId && Array.isArray(r._wonderList))
      ? r._wonderList.find(q => q && q.key === r._hoverWonderId && q.kind === 'wonder') : null;
    if (this.el.canvas) this.el.canvas.style.cursor = hoverW ? 'pointer' : ((action && action.mode === 'pick') ? 'pointer' : 'crosshair');
    if (hoverW) {
      text = `Чудо «${hoverW.name}»${hoverW.owner ? ' · ' + hoverW.owner : ''} — клик, чтобы узнать эффект`;
    } else if (action && action.mode === 'place' && phase === 'active') {
      text = action.kind === 'place_fort' ? 'Клик — построить форт' : 'Клик — поставить маркер';
    } else if (action && action.mode === 'pick' && phase === 'active') {
      const nid = idx >= 0 ? w.owner[idx] : 0;
      const n = nid ? w.nations[nid] : null;
      text = n ? `Кликнуть: ${n.name}` : 'Наведите на нацию';
    } else if (drawish) {
      text = `Кисть ${this.brushRadius}px`;
      if (action.mode === 'mark') text += ` · выделено ${action.marked.length}/${action.limit}`;
      else if (action.mode === 'erase') text += ' · стирание';
      else if (idx >= 0) {
        const b = w.biomes[idx];
        const own = w.owner[idx];
        if (!b) text += ' · вода';
        else {
          text += ` · ${BIOME_NAMES[b] || 'земля'}`;
          if (own === sel.id) text += ' · своя';
          else if (w.freeDraw) text += ' · свободное рисование';
          else {
            const cost = w.computeCellCost(idx, sel);
            text += ` · ${cost.toFixed(1)} запаса${own ? ' · чужая' : ''}`;
          }
        }
      }
    } else if (idx >= 0) {
      const nid = w.owner[idx];
      const n = nid ? w.nations[nid] : null;
      if (n) text = `${n.name}${n.isTribe ? ' ⛺' : ''} · ${n.area} клеток`;
      else if (this.mode === 'fort') {
        let inside = 0;
        for (const f of w.forts) { const dx = r.pointer.wx - f.x, dy = r.pointer.wy - f.y; if (dx * dx + dy * dy <= f.radius * f.radius) inside++; }
        if (inside) text = `Зона фортов: +${Math.min(80, inside * 40)}% к стоимости`;
      }
    }
    if (text) {
      el.textContent = text;
      el.style.left = sx + 'px';
      el.style.top = sy + 'px';
      el.classList.remove('hidden');
    } else el.classList.add('hidden');
  }

  setBrushRadius(r) {
    const v = Math.round(clamp(Number(r) || BALANCE.brush.defaultRadius, BALANCE.brush.minRadius, BALANCE.brush.maxRadius));
    this.brushRadius = v;
    const e = this.el || {};
    if (e.brushRange && Number(e.brushRange.value) !== v) e.brushRange.value = String(v);
    if (e.brushValue) e.brushValue.textContent = String(v);
    this.mobile?.syncBrushOnly?.();
    this._updateBrushAndGhost();
    if (this.renderer) this.renderer.requestRender();
    this.updateCursorHint();
  }

  // ================================================================ input: HUD
  _bindTips() {
    // Пояснение для новичка: запас кисти (наведение на ПК, долгое нажатие на телефоне).
    // У режимов карты остаются только короткие title — без всплывашек поверх карты.
    const dp = document.querySelector('#dp-box .dp-title');
    if (dp) {
      dp.removeAttribute('title');
      infoTip(dp, `<b>Запас кисти</b><br>${T.tips.drawPower}`);
    }
  }

  _bindHud() {
    const e = this.el;
    this._bindTips();
    e.btnPlayCard?.addEventListener('click', () => this.onPlayCard());
    e.btnRefresh?.addEventListener('click', () => this.onRefresh());
    e.btnEndAge?.addEventListener('click', () => this.onEndAge());
    e.btnCancel?.addEventListener('click', () => this.cancelCurrentAction());
    if (e.brushRange) {
      e.brushRange.min = String(BALANCE.brush.minRadius);
      e.brushRange.max = String(BALANCE.brush.maxRadius);
      e.brushRange.addEventListener('input', () => this.setBrushRadius(Number(e.brushRange.value)));
    }
    e.btnRandomNation?.addEventListener('click', () => {
      if (!this.world) return;
      const n = this.world.randomNation();
      if (n) {
        this.inspector = { kind: 'nation', id: n.id };
        this.audio.play('select');
        this.refreshUI();
        this.renderer?.flyToNation(n.id);
      }
    });
    for (const b of $$('.mode-btn[data-mode]')) {
      b.addEventListener('click', () => {
        const mode = b.dataset.mode;
        if (!MAP_MODES.some(m => m.id === mode)) return;
        this.mode = mode;
        if (this.renderer) this.renderer.setMode(mode);
        this._setModeButtons();
        this.audio.play('click');
        this.refreshUI();
      });
    }
    for (const b of $$('#side-buttons [data-panel]')) {
      b.addEventListener('click', () => this.openSidePanel(b.dataset.panel));
    }
  }

  openSidePanel(panel) {
    if (!this.world) return;
    this.audio.unlock();
    switch (panel) {
      case 'lists': openListsModal(this); break;
      case 'dead': openDeadModal(this); break;
      case 'notebook': openNotebookModal(this); break;
      case 'leaderboard': openLeaderboardModal(this); break;
      case 'chronicle': this.openChronicle(); break;
      case 'settings': this._lastSettingsModal = openSettingsModal(this); break;
      case 'saves': this.openSavesModal(); break;
    }
  }

  // ================================================================ input: canvas
  _bindCanvas() {
    const canvas = this.el.canvas;
    if (!canvas) return;
    canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());

    // ---------- мышь и перо: поведение как раньше ----------
    canvas.addEventListener('pointerdown', (ev) => {
      if (!this.world) return;
      this.audio.unlock();
      if (ev.pointerType === 'touch') { this._onTouchDown(ev); return; }
      if (ev.pointerType === 'pen') this._penId = ev.pointerId;
      canvas.setPointerCapture?.(ev.pointerId);
      const sx = ev.clientX, sy = ev.clientY;
      this._pointer.sx = sx; this._pointer.sy = sy; this._pointer.inside = true;
      const w = this.world, r = this.renderer;
      r.cancelCameraAnim();
      r.setPointer(sx, sy, true);
      // Панорамирование: ПКМ, СКМ или пробел + ЛКМ
      if (ev.button === 1 || ev.button === 2 || (ev.button === 0 && this._spaceDown)) {
        this._pan = { active: true, lastX: sx, lastY: sy };
        ev.preventDefault();
        if (this.el.cursorHint) this.el.cursorHint.classList.add('hidden');
        return;
      }
      if (ev.button !== 0) return;
      const action = w.turn.action;
      const phase = w.turn.phase;
      const sel = w.selectedNation();

      // 1) Рисование / выделение / стирание
      if (sel && action && (phase === 'active' || phase === 'freedraw') &&
        ['expand', 'mark', 'erase'].includes(action.mode)) {
        // для split в фазе mark, для migration erase/draw
        const mods = { ctrl: ev.ctrlKey || ev.metaKey, bypass: !!w.freeDraw };
        this._drawing = true;
        this._ctxMods = mods;
        w.startStroke(r.pointer.wx, r.pointer.wy, this.brushRadius, mods);
        if (action.mode === 'expand') this.audio.draw(w.freeDraw);
        if (this.renderer) { this.renderer._bordersDirty = true; }
        this.onWorldChanged({ borders: true, labels: true });
        this.refreshUI();
        return;
      }
      // 2) Выбор цели для Union / Spread
      if (action && phase === 'active' && action.mode === 'pick') { this._handlePickAt(r.pointer.wx, r.pointer.wy); return; }
      // 3) Размещение форта / маркера
      if (action && phase === 'active' && action.mode === 'place') { this._handlePlaceAt(r.pointer.wx, r.pointer.wy); return; }
      // 4) Клик по карте: форты/маркеры, затем выбор нации
      this._handleMapClick(r.pointer.wx, r.pointer.wy, sx, sy);
    });

    canvas.addEventListener('pointermove', (ev) => {
      if (!this.world) return;
      if (ev.pointerType === 'touch') { this._onTouchMove(ev); return; }
      const sx = ev.clientX, sy = ev.clientY;
      this._pointer.sx = sx; this._pointer.sy = sy; this._pointer.inside = true;
      const w = this.world, r = this.renderer;
      if (!r) return;
      if (this._pan && this._pan.active) {
        const dx = sx - this._pan.lastX, dy = sy - this._pan.lastY;
        this._pan.lastX = sx; this._pan.lastY = sy;
        r.panBy(dx, dy);
        r.setPointer(sx, sy, true);
        this.updateCursorHint();
        return;
      }
      r.setPointer(sx, sy, true);
      if (this._drawing) {
        w.continueStroke(r.pointer.wx, r.pointer.wy, this.brushRadius, { ctrl: ev.ctrlKey || ev.metaKey, bypass: !!w.freeDraw });
        if (w.turn.action && w.turn.action.mode === 'expand') this.audio.draw(w.freeDraw);
        this.onWorldChanged({ borders: true, labels: true });
        // обновляем индикатор DP каждый кадр без полной перерисовки инспектора
        this._updateDPOnly();
      } else {
        // hover-подсветка нации
        const idx = w.cellOfWorld(r.pointer.wx, r.pointer.wy);
        const nid = idx >= 0 ? w.owner[idx] : 0;
        if (nid !== r.hoverNationId) {
          r.hoverNationId = nid || null;
          r.requestRender();
        }
        // hover фортов/маркеров
        this._updateHoverIcons(sx, sy);
      }
      this._updateBrushAndGhost();
      r.requestRender();
      this.updateCursorHint();
    });

    const endPointer = (ev) => {
      if (!this.world) return;
      if (ev && ev.pointerType === 'touch') { this._onTouchUp(ev, ev.type === 'pointercancel'); return; }
      if (ev && ev.pointerType === 'pen' && this._penId === ev.pointerId) this._penId = null;
      if (this._pan && this._pan.active) {
        this._pan.active = false;
        return;
      }
      if (this._drawing) this._finishDraw();
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
    canvas.addEventListener('pointerleave', (ev) => {
      if (ev && ev.pointerType === 'touch') return;
      this._pointer.inside = false;
      if (this.world && this.world.turn.action) this._pointer.inside = false;
      if (this.renderer) { this.renderer.hoverNationId = null; this.renderer.ghost = null; this.renderer.requestRender(); }
      if (this.el.cursorHint) this.el.cursorHint.classList.add('hidden');
    });
    canvas.addEventListener('pointerenter', (ev) => {
      if (ev && ev.pointerType === 'touch') return;
      this._pointer.inside = true;
      this._pointer.sx = ev.clientX; this._pointer.sy = ev.clientY;
    });

    // Зум колесом
    canvas.addEventListener('wheel', (ev) => {
      if (!this.world || !this.renderer) return;
      ev.preventDefault();
      if (ev.ctrlKey) {
        // Ctrl + колесо — размер кисти
        const dir = ev.deltaY < 0 ? 1 : -1;
        this.setBrushRadius(this.brushRadius + dir);
        return;
      }
      const factor = Math.exp(-ev.deltaY * 0.0014);
      this.renderer.zoomAt(ev.clientX, ev.clientY, factor);
      this.renderer.setPointer(ev.clientX, ev.clientY, true);
      this._updateBrushAndGhost();
      this.updateCursorHint();
    }, { passive: false });
  }

  // ---------------------------------------------------------------- touch gestures
  _touchMods() {
    return { ctrl: !!this._touchInside, bypass: !!(this.world && this.world.freeDraw) };
  }

  _canTouchDraw() {
    const w = this.world;
    if (!w) return false;
    const sel = w.selectedNation();
    const action = w.turn.action;
    const phase = w.turn.phase;
    return !!sel && !!action && (phase === 'active' || phase === 'freedraw') &&
      ['expand', 'mark', 'erase'].includes(action.mode);
  }

  _touchList() { return Array.from(this._touches.values()); }
  _pinchGeo() {
    const list = this._touchList();
    const a = list[0], b = list[1];
    if (!a || !b) return null;
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  }

  // Отложенный старт рисования пальцем: пока палец только коснулся, штрих не начинается.
  // Если в течение DRAW_HOLD_MS коснулся второй палец — это пинч-зум (ничего не рисуется).
  // Если палец сдвинулся или задержался — штрих начинается (как ЛКМ на ПК).
  _clearDrawPending() {
    if (this._drawPendingTimer) { clearTimeout(this._drawPendingTimer); this._drawPendingTimer = 0; }
  }

  _beginTouchDraw(id, sx, sy) {
    const w = this.world, r = this.renderer;
    if (!w || !r || !this._canTouchDraw()) return false;
    if (this._touches.size !== 1) return false;
    this._clearDrawPending();
    const mods = this._touchMods();
    const action = w.turn.action;
    r.cancelCameraAnim();
    r.setPointer(sx, sy, true);
    this._drawing = true;
    this._ctxMods = mods;
    this._tg = { kind: 'draw', id };
    w.startStroke(r.pointer.wx, r.pointer.wy, this.brushRadius, mods);
    if (action.mode === 'expand') this.audio.draw(w.freeDraw);
    if (this.renderer) this.renderer._bordersDirty = true;
    this.onWorldChanged({ borders: true, labels: true });
    this.refreshUI();
    return true;
  }

  _onTouchDown(ev) {
    const w = this.world;
    if (!w) return;
    if (this._penId != null) return; // ладонь при работе пером игнорируем
    ev.preventDefault();
    const canvas = this.el.canvas;
    try { canvas.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
    const sx = ev.clientX, sy = ev.clientY;
    this._touches.set(ev.pointerId, { x: sx, y: sy });
    this._pointer.sx = sx; this._pointer.sy = sy; this._pointer.inside = true;
    const r = this.renderer;
    r.cancelCameraAnim();
    r.setPointer(sx, sy, true);

    // Второй (и далее) палец: прерываем рисование/тап и переходим к пинч-зуму с панорамой.
    if (this._touches.size >= 2) {
      if (this._tg && this._tg.kind === 'draw') this._finishDraw();
      // Палец ещё не начал штрих (ждал второго пальца) — просто отменяем ожидание, без рисования.
      this._clearDrawPending();
      this._tg = { kind: 'pinch' };
      this._pinch = this._pinchGeo();
      this._updateBrushAndGhost();
      return;
    }

    // Первый палец: если сейчас можно рисовать — откладываем старт штриха, чтобы успеть поймать пинч.
    if (this._canTouchDraw()) {
      this._clearDrawPending();
      this._tg = { kind: 'draw-pending', id: ev.pointerId, sx, sy };
      this._drawPendingTimer = setTimeout(() => {
        this._drawPendingTimer = 0;
        const g = this._tg;
        if (!g || g.kind !== 'draw-pending') return;
        const t = this._touches.get(g.id);
        if (!t || this._touches.size !== 1) return;
        this._beginTouchDraw(g.id, t.x, t.y);
      }, this._DRAW_HOLD_MS);
      return;
    }
    // Иначе — возможный тап или панорама (определим по смещению).
    this._tg = { kind: 'pending', id: ev.pointerId, sx, sy, lastX: sx, lastY: sy, t0: performance.now() };
  }

  _onTouchMove(ev) {
    const w = this.world;
    if (!w) return;
    const t = this._touches.get(ev.pointerId);
    if (!t) return;
    ev.preventDefault();
    const sx = ev.clientX, sy = ev.clientY;
    t.x = sx; t.y = sy;
    this._pointer.sx = sx; this._pointer.sy = sy; this._pointer.inside = true;
    const r = this.renderer;
    r.setPointer(sx, sy, true);
    const g = this._tg;
    if (!g) return;

    if (g.kind === 'draw-pending' && g.id === ev.pointerId) {
      // Палец сдвинулся до прихода второго — значит, это штрих, а не пинч: начинаем рисовать от точки касания.
      if (Math.hypot(sx - g.sx, sy - g.sy) > this._DRAW_SLOP_PX) {
        if (!this._beginTouchDraw(g.id, g.sx, g.sy)) { this._tg = null; return; }
        r.setPointer(sx, sy, true);
        w.continueStroke(r.pointer.wx, r.pointer.wy, this.brushRadius, this._touchMods());
        if (w.turn.action && w.turn.action.mode === 'expand') this.audio.draw(w.freeDraw);
        this.onWorldChanged({ borders: true, labels: true });
        this._updateDPOnly();
        this._updateBrushAndGhost();
        r.requestRender();
      }
      return;
    }
    if (g.kind === 'draw' && g.id === ev.pointerId) {
      w.continueStroke(r.pointer.wx, r.pointer.wy, this.brushRadius, this._touchMods());
      if (w.turn.action && w.turn.action.mode === 'expand') this.audio.draw(w.freeDraw);
      this.onWorldChanged({ borders: true, labels: true });
      this._updateDPOnly();
      this._updateBrushAndGhost();
      r.requestRender();
      return;
    }
    if (g.kind === 'pending' && g.id === ev.pointerId) {
      if (Math.hypot(sx - g.sx, sy - g.sy) > 8) {
        // сдвиг пальца без активного рисования = панорама
        this._tg = { kind: 'pan', id: ev.pointerId, lastX: sx, lastY: sy };
      }
      return;
    }
    if (g.kind === 'pan' && g.id === ev.pointerId) {
      const dx = sx - g.lastX, dy = sy - g.lastY;
      g.lastX = sx; g.lastY = sy;
      r.panBy(dx, dy);
      return;
    }
    if (g.kind === 'pinch' && this._touches.size >= 2) {
      const geo = this._pinchGeo();
      if (geo && this._pinch && geo.dist > 0) {
        const mdx = geo.mid.x - this._pinch.mid.x, mdy = geo.mid.y - this._pinch.mid.y;
        if (mdx || mdy) r.panBy(mdx, mdy);
        const factor = geo.dist / this._pinch.dist;
        if (factor > 0 && Math.abs(factor - 1) > 0.0005) r.zoomAt(geo.mid.x, geo.mid.y, factor);
        r.setPointer(geo.mid.x, geo.mid.y, true);
      }
      this._pinch = geo;
      this._updateBrushAndGhost();
      this.updateCursorHint();
    }
  }

  _onTouchUp(ev, cancelled = false) {
    if (!this._touches.has(ev.pointerId)) return;
    this._touches.delete(ev.pointerId);
    const g = this._tg;
    const r = this.renderer;

    if (g && g.kind === 'draw-pending' && g.id === ev.pointerId) {
      // Короткое касание без движения в режиме рисования: штрих так и не начался — отменяем ожидание.
      this._clearDrawPending();
      this._tg = null;
    } else if (g && g.kind === 'draw' && g.id === ev.pointerId) {
      this._tg = null;
      this._finishDraw();
      if (this._touches.size === 0) { this._pointer.inside = false; this._updateBrushAndGhost(); }
      return;
    }
    if (g && g.kind === 'pending' && g.id === ev.pointerId) {
      this._tg = null;
      const dt = performance.now() - g.t0;
      const moved = Math.hypot(g.lastX - g.sx, g.lastY - g.sy);
      if (!cancelled && dt < 450 && moved < 12 && this.world) {
        const p = r.screenToWorld(g.sx, g.sy);
        this._handleTap(p.x, p.y, g.sx, g.sy);
      }
    } else if (g && g.kind === 'pan' && g.id === ev.pointerId) {
      if (this._touches.size === 1) {
        const [id, t] = this._touches.entries().next().value;
        this._tg = { kind: 'pan', id, lastX: t.x, lastY: t.y };
      } else {
        this._tg = null;
      }
    } else if (g && g.kind === 'pinch') {
      if (this._touches.size >= 2) {
        this._pinch = this._pinchGeo();
      } else if (this._touches.size === 1) {
        const [id, t] = this._touches.entries().next().value;
        this._tg = { kind: 'pan', id, lastX: t.x, lastY: t.y };
        this._pinch = null;
      } else {
        this._tg = null;
        this._pinch = null;
      }
    }

    if (this._touches.size === 0) {
      this._pointer.inside = false;
      if (r) { r.hoverNationId = null; r.requestRender(); }
      this._updateBrushAndGhost();
    }
  }

  // Завершение штриха (общее для мыши, пера и касания).
  _finishDraw() {
    if (!this._drawing) return;
    this._drawing = false;
    const w = this.world;
    if (!w) return;
    const phaseBefore = w.turn.phase;
    w.endStroke();
    this.onWorldChanged({ borders: true, labels: true });
    // Если после endStroke ход завершён по бюджету — сообщим
    if (w.turn.phase === 'done' && phaseBefore === 'active') {
      this.audio.play('ok');
    }
    const action = w.turn.action;
    // Split: открыть окно завершения, если что-то выделено
    if (action && action.kind === 'split' && action.marked.length > 0) {
      this.openSplitDialog();
    } else if (action && action.kind === 'migration' && action.phase === 'draw') {
      this.audio.play('click');
    }
    if (this.renderer) this.renderer._labelsDirty = true;
    this.refreshUI();
    // После штриха не пишем сразу: серия штрихов подряд должна схлопнуться в одну запись.
    this.requestAutosave(1500);
  }

  // Выбор цели для Union / Spread (клик мышью или тап).
  _handlePickAt(wx, wy) {
    const w = this.world;
    const action = w.turn.action;
    const sel = w.selectedNation();
    const idx = w.cellOfWorld(wx, wy);
    const targetId = idx >= 0 ? w.owner[idx] : 0;
    if (!targetId || targetId === sel?.id) {
      toast('Кликните по территории другой нации.', 'warn');
      this.audio.play('error');
      return;
    }
    if (action.kind === 'union') {
      const ok = w.resolveUnion(targetId);
      if (ok) {
        this.audio.play('union');
        this._fx('union', { nationId: w.selectedNationId });
        if (this.inspector && this.inspector.kind === 'nation' && !w.nations[this.inspector.id]) this.inspector = { kind: 'nation', id: w.selectedNationId };
        this.renderer.invalidateAll();
        flashScreen();
        this.refreshUI();
      }
    } else if (action.kind === 'spread') {
      const ok = w.resolveSpread(targetId);
      if (ok) { this.audio.play('religion'); this._fx('religion', { nationId: w.selectedNationId }); this.renderer.invalidateAll(); this.refreshUI(); }
    } else {
      // Волна 3: дань, пакт о границах, интрига, династический брак, крестовый поход, набег, присоединение племени.
      const ok = w.handlePickAction ? w.handlePickAction(wx, wy) : false;
      if (ok) {
        this.audio.play('click');
        this.drainNotices();
        this.renderer.invalidateAll();
        this.refreshUI();
        this.requestAutosave();
      } else this.drainNotices();
    }
  }

  // Размещение форта / маркера (клик мышью или тап).
  _handlePlaceAt(wx, wy) {
    const action = this.world.turn.action;
    if (!action) return;
    if (action.kind === 'place_fort') this.openPlaceFortDialog(wx, wy);
    else if (action.kind === 'place_marker') this.openPlaceMarkerDialog(wx, wy);
    else if (['wonder', 'plague', 'naval_expedition', 'grand_construction'].includes(action.kind)) {
      // Волна 3: размещение чудес света, очага эпидемии, колонии и дороги.
      const ok = this.world.handlePlaceAction ? this.world.handlePlaceAction(wx, wy) : false;
      if (ok) this.audio.play('click');
      this.drainNotices();
      this.audio.play(ok ? 'ok' : 'click');
      this.renderer.invalidateAll();
      this.refreshUI();
      this.requestAutosave();
    }
  }

  // Тап по карте на сенсорном экране (касание без смещения): цель Union/Spread, размещение или выбор нации.
  _handleTap(wx, wy, sx, sy) {
    const w = this.world, r = this.renderer;
    if (!w || !r) return;
    const action = w.turn.action;
    const phase = w.turn.phase;
    r.cancelCameraAnim();
    r.setPointer(sx, sy, true);
    if (action && phase === 'active' && action.mode === 'pick') { this._handlePickAt(wx, wy); return; }
    if (action && phase === 'active' && action.mode === 'place') { this._handlePlaceAt(wx, wy); return; }
    this._handleMapClick(wx, wy, sx, sy);
  }

  _updateDPOnly() {
    const w = this.world;
    if (!w || !this.el.dpValue || !this.el.dpFill) return;
    if (w.freeDraw || w.turn.phase === 'freedraw') {
      this.el.dpValue.textContent = '∞';
      this.el.dpFill.style.width = '100%';
      this.el.dpFill.classList.remove('low');
      return;
    }
    if (w.turn.phase === 'active' && w.turn.budgetMax > 0) {
      const b = Math.max(0, w.turn.budget);
      this.el.dpValue.textContent = `${Math.ceil(b)} / ${Math.round(w.turn.budgetMax)}`;
      const pct = clamp((b / w.turn.budgetMax) * 100, 0, 100);
      this.el.dpFill.style.width = pct + '%';
      this.el.dpFill.classList.toggle('low', pct < 25);
    }
    // обновить подсказку Split
    const a = w.turn.action;
    if (a && a.kind === 'split' && this.el.cardDesc) {
      const def = w.cardDef();
      this.el.cardDesc.textContent = `${def ? def.desc : ''} Выделено клеток: ${a.marked.length} / ${a.limit}.`;
    }
  }

  _updateHoverIcons(sx, sy) {
    const w = this.world, r = this.renderer;
    if (!w || !r) return;
    let hf = null, hm = null, hw = null;
    for (const f of w.forts) {
      const p = r.worldToScreen(f.x, f.y);
      const dx = sx - p.x, dy = sy - (p.y - 2);
      if (dx * dx + dy * dy <= 144) { hf = f.id; break; }
    }
    if (!hf) {
      for (const m of w.markers) {
        const p = r.worldToScreen(m.x, m.y);
        const dx = sx - p.x, dy = sy - p.y;
        if (dx * dx + dy * dy <= 121) { hm = m.id; break; }
      }
    }
    // Чудеса света (задача 17): ховер по видимому маркеру — только при включённом оверлее
    // и не в режимах, где клик по карте выполняет игровое действие (рисование/выбор/размещение).
    const action = w.turn.action, phase = w.turn.phase;
    const actMode = action && (phase === 'active' || phase === 'freedraw') ? action.mode : null;
    const actionClick = actMode === 'place' || actMode === 'pick' || actMode === 'expand' || actMode === 'mark' || actMode === 'erase';
    if (!hf && !hm && !actionClick && r.overlays && r.overlays.wonders && typeof r.wonderAtScreen === 'function') {
      const q = r.wonderAtScreen(sx, sy);
      hw = q ? q.key : null;
    }
    if (r._hoverFortId !== hf || r._hoverMarkerId !== hm || r._hoverWonderId !== hw) {
      r._hoverFortId = hf; r._hoverMarkerId = hm; r._hoverWonderId = hw;
      r.requestRender();
    }
  }

  _handleMapClick(wx, wy, sx, sy) {
    const w = this.world, r = this.renderer;
    // клик мимо чуда скрывает его карточку-подсказку
    const clearWonderTip = () => {
      if (this._wonderTipTimer) { clearTimeout(this._wonderTipTimer); this._wonderTipTimer = null; }
      this._wonderInfo = null;
      if (r._wonderTip) { r._wonderTip = null; r.requestRender(); }
    };
    // форты / маркеры
    let hitFort = null, hitMarker = null;
    for (const f of w.forts) {
      const p = r.worldToScreen(f.x, f.y);
      const dx = sx - p.x, dy = sy - (p.y - 2);
      if (dx * dx + dy * dy <= 144) { hitFort = f; break; }
    }
    if (!hitFort) {
      for (const m of w.markers) {
        const p = r.worldToScreen(m.x, m.y);
        const dx = sx - p.x, dy = sy - p.y;
        if (dx * dx + dy * dy <= 121) { hitMarker = m; break; }
      }
    }
    if (hitFort) { clearWonderTip(); this.inspector = { kind: 'fort', id: hitFort.id }; this.audio.play('click'); this.refreshUI(); return; }
    if (hitMarker) { clearWonderTip(); this.inspector = { kind: 'marker', id: hitMarker.id }; this.audio.play('click'); this.refreshUI(); return; }
    // чудо света (задача 17): компактная карточка с названием, нацией-владельцем и эффектом; без игровых действий
    if (r.overlays && r.overlays.wonders && typeof r.wonderAtScreen === 'function') {
      const q = r.wonderAtScreen(sx, sy);
      if (q) {
        clearWonderTip();
        const def = (BALANCE.wonders.list || []).find(x => x.id === q.wonderId);
        const title = q.name || (def && def.ru) || 'Чудо';
        const desc = q.desc || (def && def.desc) || '';
        const owner = q.owner ? `Нация: ${q.owner}` : '';
        const until = Date.now() + 5000;
        r._hoverWonderId = q.key;
        r._wonderTip = { key: q.key, title, owner, desc, until };
        this._wonderInfo = { key: q.key, name: title, owner, desc, wonderId: q.wonderId || null };
        this._wonderTipTimer = setTimeout(() => {
          this._wonderTipTimer = null;
          this._wonderInfo = null;
          if (r._wonderTip && r._wonderTip.key === q.key) { r._wonderTip = null; r.requestRender(); }
        }, 5000);
        this.audio.play('click');
        r.requestRender();
        return;
      }
    }
    clearWonderTip();
    // нация
    const idx = w.cellOfWorld(wx, wy);
    const nid = idx >= 0 ? w.owner[idx] : 0;
    if (nid && w.nations[nid]) {
      w.selectNation(nid);
      this.inspector = { kind: 'nation', id: nid };
      this.audio.play('select');
      this.refreshUI();
    }
  }

  _bindKeys() {
    window.addEventListener('keydown', (ev) => {
      const tag = ev.target && ev.target.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (ev.code === 'Space' && !typing) {
        // Пробел — панорамирование карты (зажали + ЛКМ). На сфокусированных кнопках/ссылках
        // не перехватываем: Space должен нажимать их как обычно (меню, модалки).
        const onControl = !!(ev.target && ev.target.closest && ev.target.closest('button, a, [role="button"], input[type="checkbox"], input[type="radio"], summary'));
        if (onControl) return;
        this._spaceDown = true;
        if (!document.querySelector('.modal-backdrop')) ev.preventDefault();
      }
      if (!this.world || typing) return;
      if (ev.key === '[' || ev.key === ']') {
        const dir = ev.key === ']' ? 1 : -1;
        this.setBrushRadius(this.brushRadius + dir);
      }
      if (ev.key === 'Escape') this.cancelCurrentAction();
    });
    window.addEventListener('keyup', (ev) => {
      if (ev.code === 'Space') this._spaceDown = false;
    });
  }

  // Отмена текущей карты / выход из Free Draw (Esc на ПК, кнопка «Отмена» в мобильном доке).
  cancelCurrentAction(fromDialog = false) {
    const w = this.world;
    if (!w || !this.renderer) return;
    if (!fromDialog && document.querySelector('.modal-backdrop')) return;
    const res = w.cancelAction();
    if (res === 'none') return;
    this.pendingSplitRevive = null;
    this.renderer.invalidateAll({ borders: true, labels: true });
    this.audio.play('click');
    if (res === 'restored') toast('Карта отменена — состояние возвращено, карта осталась той же.', 'info', 2400);
    this.refreshUI();
    this.requestAutosave();
  }

  _cancelCardFromDialog() {
    const w = this.world;
    if (!w) return;
    const res = w.cancelAction();
    if (res === 'none') return;
    this.pendingSplitRevive = null;
    this.audio.play('click');
    this.renderer?.invalidateAll({ borders: true, labels: true });
    this.refreshUI();
    this.requestAutosave();
  }

  // ================================================================ turn actions
  onPlayCard() {
    const w = this.world;
    if (!w) return;
    this.audio.unlock();
    const phase = w.turn.phase;
    const action = w.turn.action;
    if (w.freeDraw || phase === 'freedraw') return;
    // Первый шаг партии: кнопка «Готово» завершает рисование стартовой территории и открывает колоду.
    if (w.isFirstDraw()) {
      if (!w.finishTurn()) { this.audio.play('error'); this.drainNotices(); return; }
      this.audio.play('card');
      this.renderer.invalidateAll();
      this.refreshUI();
      this.requestAutosave();
      toast('Территория готова — колода открыта. Разыграйте первую карту.', 'ok', 2800);
      this.maybeShowTutorial();
      return;
    }
    if (phase === 'active') {
      if (action) {
        if (action.kind === 'await_create') { this.openCreateNationDialog(); return; }
        if (action.kind === 'split' && action.marked.length > 0) { this.openSplitDialog(); return; }
        if (action.kind === 'found_religion') { this.openFoundReligionDialog(); return; }
        if (action.kind === 'adopt_religion') { this.openAdoptReligionDialog(); return; }
        if (action.kind === 'diverge_origin') { this.openDivergeOriginDialog(); return; }
      }
      // Единый слот: в остальных активных действиях (рисование, выбор цели, метка, размещение,
      // раскол без выделения, переселение) кнопка «Завершить карту» завершает ход.
      this.onEndTurn();
      return;
    }
    if (phase === 'done') { this.onEndTurn(); return; }
    if (phase !== 'offer') return;
    const def = w.cardDef();
    if (!def) return;
    const kind = def.kind;
    if (kind === 'split' || kind === 'expand' || kind === 'union' || kind === 'spread_religion' || kind === 'build_castle') {
      if (!w.selectedNation()) { toast('Сначала выберите нацию кликом по карте или кнопкой «Случайная нация».', 'warn'); this.audio.play('error'); return; }
    }
    if (kind === 'spread_religion' && w.selectedNation() && !w.selectedNation().faithId) {
      toast('У выбранной нации нет религии.', 'warn'); this.audio.play('error'); return;
    }
    const ok = w.playCard();
    if (!ok) { this.audio.play('error'); this.drainNotices(); return; }
    this.audio.play('card');
    recordCardPlayed(w, def.id, def.ru || def.name || def.id, w.selectedNation() ? w.selectedNation().name : '');
    if (kind === 'council') { this.openCouncilDialog(); this.refreshUI(); this.requestAutosave(); return; }
    this._afterCardPlayed(def, kind);
  }
  // Общая пост-обработка розыгрыша карты (обычной или выбранной в «Совете мудрецов»).
  _afterCardPlayed(def, kind) {
    const w = this.world;
    const a = w.turn.action;
    // Карты, завершающиеся сразу (New Leader, Settle Tribe, Disaster, Age, Collapse у Split), не создают action
    switch (a ? a.kind : null) {
      case 'draw':
        this.audio.play('click');
        break;
      case 'split':
        // если сработал Collapse (Divisive) — ход уже done
        if (w.turn.phase === 'done') {
          this.audio.play('disaster'); flashScreen();
          this._fx('crack', { nation: w.selectedNation?.() });
          if (this.inspector && this.inspector.kind === 'nation' && !w.nations[this.inspector.id]) this.inspector = null;
        }
        break;
      case 'union':
      case 'spread':
        this.audio.play('click');
        break;
      case 'await_create':
        this.openCreateNationDialog();
        break;
      case 'place_fort':
      case 'place_marker':
        this.audio.play('click');
        break;
      case 'found_religion':
        this.openFoundReligionDialog();
        break;
      case 'adopt_religion':
        this.openAdoptReligionDialog();
        break;
      case 'diverge_origin':
        this.openDivergeOriginDialog();
        break;
      case 'council':
        this.openCouncilDialog();
        break;
      case 'joker':
        this.openJokerDialog();
        break;
      default: break;
    }
    if (kind === 'new_leader') { this.audio.play('leader'); }
    else if (kind === 'disaster') { this.audio.play('disaster'); flashScreen(); }
    else if (kind === 'settle_tribe') { this.audio.play('ok'); }
    else if (kind === 'harvest_festival') { this.audio.play('ok'); }
    else if (['imperial', 'golden_age', 'secularization', 'tolerance_edict', 'great_discovery', 'reformation', 'heir', 'unrest'].includes(kind)) { this.audio.play('ok'); }
    else if (kind === 'age') {
      this.audio.play('age'); flashScreen();
      this._fx('age', { nation: w.selectedNation?.() });
      try { this.audio?.setMusicEra?.(def.age); } catch { /* ignore */ }
      const ages = BALANCE.ages[def.age];
      if (ages) toast(`Началась ${ages.name} (${ages.ru}).`, 'ok', 4200);
    }
    this.renderer.invalidateAll();
    if (this.renderer) {
      if (kind === 'disaster' && w.lastDisaster) {
        const ld = w.lastDisaster; w.lastDisaster = null;
        this._fx('disaster', { x: ld.cx, y: ld.cy, nationId: ld.nationId });
        if (ld.cx != null) this.renderer.flyToPoint(ld.cx, ld.cy);
        else if (w.nations[ld.nationId]) this.renderer.flyToNation(ld.nationId);
      } else if (kind === 'split' && w.turn.phase === 'done' && w.lastCollapse) {
        const lc = w.lastCollapse; w.lastCollapse = null;
        if (lc.ids && lc.ids.length) this.renderer.flyToNation(lc.ids[0]);
      }
    }
    this.refreshUI();
    this.requestAutosave();
  }
  // «Совет мудрецов»: мини-модалка выбора одной из вытянутых карт.
  openCouncilDialog() {
    const w = this.world;
    if (!w) return;
    const action = w.turn.action;
    if (w.turn.phase !== 'council' || !action || action.kind !== 'council') return;
    const options = action.options || [];
    const wrap = h('p', { class: 'muted', style: { margin: '0 0 0.6em' }, text: 'Вытянуто три карты — выберите одну. Остальные сгорят.' });
    const list = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
    let modal = null;
    const choose = (cardId) => {
      const res = w.resolveCouncil(cardId);
      if (!res.ok) { this.drainNotices(); this.audio.play('error'); return; }
      this.audio.play('card');
      this.drainNotices();
      if (modal) modal.close(true);
      this._afterCardPlayed(res.def, res.def.kind);
    };
    for (const id of options) {
      const def = w.cardDef(id);
      if (!def) continue;
      const btn = h('button', { class: 'btn', type: 'button', style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.2em', textAlign: 'left', whiteSpace: 'normal', padding: '0.6em 0.8em' } },
        h('strong', { text: def.ru }),
        h('span', { class: 'small muted', text: def.desc }));
      btn.addEventListener('click', () => choose(id));
      list.appendChild(btn);
    }
    const body = h('div', {}, wrap, list);
    modal = openModal({
      title: 'Совет мудрецов', body, dismissible: true, wide: true,
      onClose: (res) => {
        // Закрыли без выбора (Esc / клик мимо) — карта отменяется, состояние мира возвращается.
        if (res != null) return;
        if (w.turn.phase === 'council' && w.turn.action && w.turn.action.kind === 'council') {
          this.cancelCurrentAction(true);
        }
      },
    });
  }
  // «Джокер» (п. 74): любая карта на выбор из доступных в колоде.
  openJokerDialog() {
    const w = this.world;
    if (!w) return;
    const action = w.turn.action;
    if (w.turn.phase !== 'joker' || !action || action.kind !== 'joker') return;
    const options = action.options || [];
    const wrap = h('p', { class: 'muted', style: { margin: '0 0 0.6em' }, text: 'Джокер может стать любой доступной картой — выберите одну.' });
    const list = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em', maxHeight: '60vh', overflowY: 'auto' } });
    let modal = null;
    const choose = (cardId) => {
      const res = w.resolveJoker ? w.resolveJoker(cardId) : { ok: false };
      if (!res.ok) { this.drainNotices(); this.audio.play('error'); return; }
      this.audio.play('card');
      this.drainNotices();
      if (modal) modal.close(true);
      this._afterCardPlayed(res.def, res.def.kind);
    };
    for (const id of options) {
      const def = w.cardDef(id);
      if (!def) continue;
      const btn = h('button', { class: 'btn', type: 'button', style: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.2em', textAlign: 'left', whiteSpace: 'normal', padding: '0.6em 0.8em' } },
        h('strong', { text: def.ru }),
        h('span', { class: 'small muted', text: def.desc }));
      btn.addEventListener('click', () => choose(id));
      list.appendChild(btn);
    }
    const body = h('div', {}, wrap, list);
    modal = openModal({
      title: 'Джокер', body, dismissible: true, wide: true,
      onClose: (res) => {
        if (res != null) return;
        if (w.turn.phase === 'joker' && w.turn.action && w.turn.action.kind === 'joker') this.cancelCurrentAction(true);
      },
    });
  }
  // Синхронизация данных оверлеев рендерера (торговые пути, чудеса, эпидемии, приправы).
  _syncOverlays() {
    const w = this.world, r = this.renderer;
    if (!w || !r || typeof r.setOverlay !== 'function' || typeof w.overlayData !== 'function') return;
    try {
      const data = w.overlayData();
      for (const id of ['trade', 'wonders', 'disease', 'spices']) {
        const on = !!(r.overlays && r.overlays[id]);
        r.setOverlay(id, on, on ? (data[id] || (id === 'spices' ? null : [])) : undefined);
      }
      if (data.trade && data.trade.length) {
        // династические браки и экспедиции рендерер читает из отдельных списков
        r.overlayData.marriages = data.trade.filter(x => x.kind === 'dynasty');
        r.overlayData.expeditions = data.trade.filter(x => x.kind === 'expedition');
      }
    } catch (err) { console.warn('overlays', err); }
  }
  onRefresh() {
    const w = this.world;
    if (!w) return;
    if (w.turn.phase === 'freedraw' || w.freeDraw) { toast('Сначала выйдите из свободного рисования.', 'warn'); return; }
    if (w.turn.phase !== 'offer') { toast('«Другая карта» доступна только до розыгрыша карты.', 'warn'); return; }
    w.refresh();
    this.audio.play('click');
    this.renderer.invalidateAll({ borders: false, labels: true });
    this.refreshUI();
    this.requestAutosave();
  }

  onEndTurn() {
    const w = this.world;
    if (!w) return;
    if (w.freeDraw || w.turn.phase === 'freedraw') return;
    if (w.isFirstDraw()) { this.onPlayCard(); return; }
    if (w.turn.phase === 'offer') {
      toast('Сначала разыграйте карту хода.', 'warn');
      return;
    }
    if (w.turn.phase === 'council') {
      toast('Сначала выберите карту в окне «Совет мудрецов».', 'warn');
      return;
    }
    if (w.turn.phase === 'joker') {
      toast('Сначала выберите карту в окне «Джокер».', 'warn');
      return;
    }
    if (w.turn.action && w.turn.action.kind === 'split' && w.turn.action.marked.length > 0) {
      w.turn.action.marked = [];
      w._markSet = new Set();
    }
    w.finishTurn();
    this.audio.play('turn');
    // Задача 14: смена правителя по итогам года (смерть/наследник) — звук и весть в летопись уже записаны.
    if (Array.isArray(w.lastLeaderChanges) && w.lastLeaderChanges.length) {
      this.audio.play('leader');
      for (const ch of w.lastLeaderChanges) {
        const n = w.nations[ch.nationId];
        if (n && ch.fromHeir) this._fx('found', { nation: n });
      }
    }
    this.pendingSplitRevive = null;
    this.renderer.invalidateAll({ borders: true, labels: true });
    this.refreshUI();
    this.requestAutosave();
    this._flushEpochSummary();
  }

  onEndAge() {
    const w = this.world;
    if (!w || !w.epoch) return;
    const info = BALANCE.ages[w.epoch];
    w.epoch = null;
    w.notify(`Эпоха «${info ? info.name : ''}» завершена.`, 'info');
    this.audio.play('click');
    try { this.audio?.setMusicEra?.(null); } catch { /* ignore */ }
    this.refreshUI();
    this.requestAutosave();
    this._flushEpochSummary();
  }

  onToggleFreeDraw() {
    const w = this.world;
    if (!w) return;
    if (w.isFirstDraw()) { toast('Сначала закончите рисование первой страны кнопкой «Готово».', 'warn'); this.audio.play('error'); return; }
    if (!w.selectedNation()) { toast('Для свободного рисования нужна хотя бы одна нация.', 'warn'); this.audio.play('error'); return; }
    const next = !w.freeDraw;
    if (next) {
      if (w.turn.action && w.turn.action.kind === 'split' && w.turn.action.marked.length) {
        w.turn.action.marked = []; w._markSet = new Set();
      }
      const ok = w.activateFreeDraw(true);
      if (!ok) { this.drainNotices(); return; }
      toast('Свободное рисование включено: рисуйте без ограничений запаса кисти.', 'info', 3200);
    } else {
      w.activateFreeDraw(false);
    }
    this.audio.play('click');
    this.renderer.invalidateAll({ borders: true, labels: true });
    this.refreshUI();
    this.requestAutosave();
  }

  // ================================================================ dialogs: first nation
  openFirstNationDialog() {
    const w = this.world;
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.55em' } });
    body.appendChild(h('p', { class: 'muted', style: { margin: 0 }, text: 'Выберите имя и цвет первой нации — затем нарисуйте её территорию на карте.' }));

    const nameInp = h('input', { class: 'input grow', type: 'text', value: '', maxlength: 48, placeholder: 'Имя нации', autocomplete: 'off' });
    const randNameBtn = h('button', { class: 'btn', type: 'button', text: 'Случайное имя' });
    const colorInp = h('input', { type: 'color', value: '', style: { width: '3.2em', height: '2em', padding: '0', border: '1px solid var(--line)', borderRadius: '6px', background: 'transparent' } });
    const randColorBtn = h('button', { class: 'btn', type: 'button', text: 'Случайный цвет' });
    const rollName = () => { nameInp.value = w.randomNationName(); };
    const rollColor = () => { colorInp.value = w.randomColor(); };
    rollName(); rollColor();
    randNameBtn.addEventListener('click', rollName);
    randColorBtn.addEventListener('click', rollColor);
    const errEl = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.1em' } });

    body.append(
      h('div', { class: 'form-row' }, h('label', { text: 'Имя' }), nameInp, randNameBtn),
      h('div', { class: 'form-row' }, h('label', { text: 'Цвет' }), colorInp, randColorBtn),
      errEl,
    );

    const modal = openModal({
      title: 'Создайте первую нацию', body, dismissible: false,
      buttons: [{
        label: 'Начать игру', class: 'btn-primary',
        onClick: (m) => {
          const v = validateName(nameInp.value, { max: 48, label: 'Имя нации' });
          if (!v.ok) { errEl.textContent = v.error; nameInp.focus(); return false; }
          w.initFirstNation({ name: v.value, color: colorInp.value });
          if (this.settings.mechanics.tribalStart) toast('Кочевой старт включён: первая нация — племя.', 'info');
          this.inspector = { kind: 'nation', id: w.selectedNationId };
          this.audio.play('turn');
          this.renderer.invalidateAll();
          this.refreshUI();
          m.close(true);
          // Первый шаг: приближаем камеру к будущей стране и подсказываем, что рисовать.
          this.renderer.flyToNation(w.selectedNationId);
          toast('Нарисуйте территорию страны на карте, затем нажмите «Готово».', 'info', 4200);
          this.requestAutosave(150);
        },
      }],
    });
    modal.el.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        const btn = modal.footEl.querySelector('.btn-primary');
        btn?.click();
      }
    });
    return modal;
  }

  // ================================================================ dialogs: create nation/tribe
  // Задачи 10–11: рекомендации регионов и названий внутри окна «Новая нация»/«Новое племя».
  // Возвращает функцию очистки (снять подсветку), вызывается при закрытии модалки.
  _attachRegionAdvisor(body, { nameInp }) {
    const w = this.world;
    const box = h('div', { class: 'rec-box' });
    const status = h('div', { class: 'small muted', text: 'Подбираю подходящие регионы…' });
    const list = h('div', { class: 'rec-list' });
    const namesRow = h('div', { class: 'rec-names' });
    box.append(status, list, namesRow);
    body.appendChild(box);
    let rec = null, reg = null, active = 0, closed = false;
    const clearHighlight = () => { if (this.renderer && this.renderer.setRecommend) this.renderer.setRecommend(null); };
    const applyHighlight = (c) => {
      if (closed) return;
      if (!c) { clearHighlight(); return; }
      if (this.renderer && this.renderer.setRecommend) this.renderer.setRecommend({ cells: c.highlightCells, regionId: c.regionId });
      if (c.center && this.renderer && this.renderer.flyToPoint) this.renderer.flyToPoint(c.center.x, c.center.y);
      namesRow.innerHTML = '';
      const names = suggestRegionNames(reg, c.regionId, { world: w });
      if (!names.length) return;
      namesRow.appendChild(h('span', { class: 'small muted', text: 'Названия: ' }));
      for (const nm of names) {
        const btn = h('button', { class: 'btn btn-sm rec-name', type: 'button', text: nm, title: 'Подставить имя «' + nm + '»' });
        btn.addEventListener('click', () => { nameInp.value = nm; nameInp.focus(); });
        namesRow.appendChild(btn);
      }
    };
    const renderList = () => {
      list.innerHTML = '';
      if (!rec || !rec.ok || !rec.candidates.length) {
        status.textContent = rec && rec.reason === 'no-free-land'
          ? 'Свободной суши не осталось — рекомендаций нет, выберите место вручную.'
          : 'Для этой карты нет реестра регионов — выберите место на карте вручную.';
        return;
      }
      status.textContent = 'Рекомендуемые регионы — нажмите, чтобы увидеть область на карте и выбрать название:';
      rec.candidates.forEach((c, idx) => {
        const btn = h('button', { class: 'rec-item' + (idx === active ? ' active' : ''), type: 'button', title: c.reasons.join('; ') });
        btn.append(
          h('span', { class: 'rec-score', text: String(c.score) }),
          h('span', { class: 'rec-main' },
            h('b', { text: c.ru }),
            h('span', { class: 'rec-why', text: c.reasons.slice(0, 3).join(' · ') })),
        );
        btn.addEventListener('click', () => { active = idx; renderList(); applyHighlight(c); });
        list.appendChild(btn);
      });
    };
    (async () => {
      try {
        const registry = await loadRegionRegistry(w.mapId, { silent: true });
        if (closed) return;
        reg = registry;
        if (!registry) { rec = { ok: false, reason: 'no-registry' }; renderList(); return; }
        rec = recommendRegions(w, registry);
        renderList();
        if (rec.ok && rec.candidates.length) applyHighlight(rec.candidates[0]);
      } catch (e) {
        if (!closed) { rec = { ok: false, reason: 'error' }; renderList(); }
      }
    })();
    return () => { closed = true; clearHighlight(); };
  }
  openCreateNationDialog() {
    const w = this.world;
    const action = w.turn.action;
    if (!action || action.kind !== 'await_create') return;
    const isTribe = action.cardKind === 'new_tribe';
    const dead = w.deadNations || [];
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
    body.appendChild(h('p', { class: 'muted', style: { margin: 0 }, text: isTribe ? 'Новое кочевое племя (отмечается иконкой юрты).' : 'Новая нация. Можно возродить исчезнувшую нацию из списка исчезнувших или создать новую нацию со своим происхождением.' }));

    let reviveIdx = -1;
    if (dead.length) {
      const reviveSel = h('select', { class: 'grow' });
      reviveSel.appendChild(h('option', { value: '-1', text: '— создать новую нацию —' }));
      dead.forEach((d, i) => reviveSel.appendChild(h('option', { value: String(i), text: `${d.name} (погибла на ходу ${d.diedTurn})` })));
      body.appendChild(h('div', { class: 'form-row' }, h('label', { text: 'Исчезнувшие' }), reviveSel));
      reviveSel.addEventListener('change', () => {
        reviveIdx = Number(reviveSel.value);
        const isRev = reviveIdx >= 0;
        nameInp.disabled = isRev; colorInp.disabled = isRev; randNameBtn.disabled = isRev; randColorBtn.disabled = isRev;
        if (isRev) { nameInp.value = dead[reviveIdx].name; colorInp.value = dead[reviveIdx].color; }
        else { rollName(); rollColor(); }
      });
    }

    const nameInp = h('input', { class: 'input grow', type: 'text', value: '', maxlength: 48, placeholder: 'Имя', autocomplete: 'off' });
    const randNameBtn = h('button', { class: 'btn', type: 'button', text: 'Случайное имя' });
    const colorInp = h('input', { type: 'color', value: '', style: { width: '3.2em', height: '2em', padding: '0', border: '1px solid var(--line)', borderRadius: '6px', background: 'transparent' } });
    const randColorBtn = h('button', { class: 'btn', type: 'button', text: 'Случайный цвет' });
    const rollName = () => { nameInp.value = w.randomNationName(); };
    const rollColor = () => { colorInp.value = w.randomColor(); };
    rollName(); rollColor();
    randNameBtn.addEventListener('click', rollName);
    randColorBtn.addEventListener('click', rollColor);
    const errEl = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.1em' } });

    body.append(
      h('div', { class: 'form-row' }, h('label', { text: 'Имя' }), nameInp, randNameBtn),
      h('div', { class: 'form-row' }, h('label', { text: 'Цвет' }), colorInp, randColorBtn),
      errEl,
    );

    const onCloseAdvisor = this._attachRegionAdvisor(body, { nameInp });
    openModal({
      title: isTribe ? 'Новое племя' : 'Новая нация', body,
      dismissible: false,
      onClose: () => { onCloseAdvisor(); },
      buttons: [
        {
          label: 'Отменить карту', onClick: (m) => { this._cancelCardFromDialog(); },
        },
        {
          label: 'Создать и рисовать', class: 'btn-primary',
          onClick: (m) => {
            let nation = null;
            if (reviveIdx >= 0) {
              const deadName = dead[reviveIdx]?.name;
              nation = w.reviveNation(reviveIdx);
              if (!nation) { errEl.textContent = 'Не удалось возродить нацию.'; return false; }
              if (isTribe) nation.isTribe = true;
            } else {
              const v = validateName(nameInp.value, { max: 48, label: 'Имя нации' });
              if (!v.ok) { errEl.textContent = v.error; nameInp.focus(); return false; }
              const origin = w.createOrigin({ name: v.value, color: colorInp.value, kind: 'self' });
              nation = w.createNation({
                name: v.value, color: colorInp.value, originId: origin.id, isTribe,
              });
              w.notify(`${isTribe ? 'Племя' : 'Нация'} ${nation.name} основана (происхождение: ${origin.name}).`, 'ok');
            }
            const baseBudget = isTribe ? BALANCE.drawPower.newTribe : BALANCE.drawPower.newNation;
            w.beginNationDrawing(nation.id, baseBudget);
            this.inspector = { kind: 'nation', id: nation.id };
            this.audio.play('ok');
            this._fx('found', { nation });
            this.renderer.invalidateAll();
            if (reviveIdx >= 0) this.renderer?.flyToNation(nation.id);
            this.refreshUI();
            m.close(true);
          },
        },
      ],
    });
  }

  // ================================================================ dialogs: split
  openSplitDialog() {
    const w = this.world;
    const action = w.turn.action;
    if (!action || action.kind !== 'split' || !action.marked.length) return;
    const parent = w.selectedNation();
    if (!parent) return;
    const dead = w.deadNations || [];
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
    body.appendChild(h('p', { class: 'muted', style: { margin: 0 }, text: `Выделено клеток: ${action.marked.length} / ${action.limit}. Из них будет создана новая нация (или возрождена нация из Dead Nations).` }));

    let reviveIdx = -1;
    let originMode = 'from';

    const nameInp = h('input', { class: 'input grow', type: 'text', value: '', maxlength: 48, placeholder: 'Имя новой нации', autocomplete: 'off' });
    const randNameBtn = h('button', { class: 'btn', type: 'button', text: 'Случайное имя' });
    const colorInp = h('input', { type: 'color', value: '', style: { width: '3.2em', height: '2em', padding: '0', border: '1px solid var(--line)', borderRadius: '6px', background: 'transparent' } });
    const randColorBtn = h('button', { class: 'btn', type: 'button', text: 'Случайный цвет' });
    const rollName = () => { nameInp.value = w.randomNationName(); };
    const rollColor = () => { colorInp.value = w.randomColor(); };
    rollName(); rollColor();
    randNameBtn.addEventListener('click', rollName);
    randColorBtn.addEventListener('click', rollColor);

    const originRow = h('div', { class: 'form-row' });
    const originRadios = [];
    // Если родитель сам произошёл от страны, цепочка поднимается к корню (османы от персов → месопотамия тоже «от персов»).
    const parentOrigin = parent.originId ? w.origins[parent.originId] : null;
    const fromName = (parentOrigin && parentOrigin.kind === 'from') ? (parentOrigin.parentName || parent.name) : parent.name;
    for (const [val, text] of [['from', `От страны «${fromName}»`], ['self', 'Своё происхождение']]) {
      const r = h('input', { type: 'radio', name: 'split-origin', value: val, checked: val === 'from' });
      r.addEventListener('change', () => { if (r.checked) originMode = val; });
      originRadios.push(r);
      originRow.appendChild(h('label', { class: 'check' }, r, ' ' + text));
    }

    body.append(
      h('div', { class: 'form-row' }, h('label', { text: 'Имя' }), nameInp, randNameBtn),
      h('div', { class: 'form-row' }, h('label', { text: 'Цвет' }), colorInp, randColorBtn),
    );

    if (dead.length) {
      const reviveSel = h('select', { class: 'grow' });
      reviveSel.appendChild(h('option', { value: '-1', text: '— создать новую нацию —' }));
      dead.forEach((d, i) => reviveSel.appendChild(h('option', { value: String(i), text: `${d.name} (погибла на ходу ${d.diedTurn})`, selected: i === this.pendingSplitRevive })));
      if (this.pendingSplitRevive != null && this.pendingSplitRevive >= 0 && this.pendingSplitRevive < dead.length) {
        reviveIdx = this.pendingSplitRevive;
      }
      reviveSel.addEventListener('change', () => {
        reviveIdx = Number(reviveSel.value);
        const isRev = reviveIdx >= 0;
        nameInp.disabled = isRev; colorInp.disabled = isRev; randNameBtn.disabled = isRev; randColorBtn.disabled = isRev;
        for (const r of originRadios) r.disabled = isRev;
        if (isRev) { nameInp.value = dead[reviveIdx].name; colorInp.value = dead[reviveIdx].color; }
        else { rollName(); rollColor(); }
      });
      body.appendChild(h('div', { class: 'form-row' }, h('label', { text: 'Исчезнувшие' }), reviveSel));
    }
    const originBlock = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.3em' } });
    originBlock.append(h('div', { class: 'small muted', text: 'Происхождение' }), originRow);
    body.appendChild(originBlock);
    const errEl = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.1em' } });
    body.appendChild(errEl);

    openModal({
      title: 'Завершить раскол — создать нацию', body,
      buttons: [
        {
          label: 'Продолжить выделение', onClick: (m) => { /* остаёмся в фазе mark */ },
        },
        {
          label: 'Создать нацию', class: 'btn-primary',
          onClick: (m) => {
            if (reviveIdx < 0) {
              const v = validateName(nameInp.value, { max: 48, label: 'Имя нации' });
              if (!v.ok) { errEl.textContent = v.error; nameInp.focus(); return false; }
            }
            const nation = w.completeSplit({
              name: reviveIdx >= 0 ? null : nameInp.value.trim(),
              color: reviveIdx >= 0 ? null : colorInp.value,
              originMode,
              reviveIndex: reviveIdx,
            });
            if (!nation) { errEl.textContent = 'Выделение не удалось: клетки уже не принадлежат нации.'; return false; }
            this.pendingSplitRevive = null;
            this.inspector = { kind: 'nation', id: nation.id };
            this.audio.play('split');
            this._fx('crack', { nation });
            this.renderer.invalidateAll();
            if (reviveIdx >= 0) this.renderer?.flyToNation(nation.id);
            this.refreshUI();
            m.close(true);
          },
        },
      ],
    });
  }

  // ================================================================ dialogs: religion / origin
  openFoundReligionDialog() {
    const w = this.world;
    const action = w.turn.action;
    if (!action || action.kind !== 'found_religion') return;
    const sel = w.selectedNation();
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
    const limit = this.settings.mechanics.limitFounding;
    body.appendChild(h('p', { class: 'muted', style: { margin: 0 }, text: `Основание религии для нации «${sel ? sel.name : '—'}». Сейчас религий: ${Object.keys(w.faiths).length}${limit > 0 ? ' (лимит: ' + limit + ')' : ' (без лимита)'}.` }));
    if (sel && sel.noFoundReligion) {
      body.appendChild(h('p', { style: { margin: 0, color: 'var(--danger)' }, text: `Нации «${sel.name}» запрещено основывать религию (снимите флаг в Nation Inspector).` }));
    }
    const nameInp = h('input', { class: 'input grow', type: 'text', value: w.randomFaithName(), maxlength: 48, autocomplete: 'off' });
    const randNameBtn = h('button', { class: 'btn', type: 'button', text: 'Случайное имя' });
    const colorInp = h('input', { type: 'color', value: w.randomFaithColor(), style: { width: '3.2em', height: '2em', padding: '0', border: '1px solid var(--line)', borderRadius: '6px', background: 'transparent' } });
    const randColorBtn = h('button', { class: 'btn', type: 'button', text: 'Случайный цвет' });
    randNameBtn.addEventListener('click', () => { nameInp.value = w.randomFaithName(); });
    randColorBtn.addEventListener('click', () => { colorInp.value = w.randomFaithColor(); });
    const errEl = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.1em' } });
    body.append(
      h('div', { class: 'form-row' }, h('label', { text: 'Имя' }), nameInp, randNameBtn),
      h('div', { class: 'form-row' }, h('label', { text: 'Цвет' }), colorInp, randColorBtn),
      errEl,
    );
    openModal({
      title: 'Основать религию', body, dismissible: false,
      buttons: [
        { label: 'Отменить карту', onClick: (m) => { this._cancelCardFromDialog(); } },
        {
          label: 'Основать', class: 'btn-primary',
          onClick: (m) => {
            const v = validateName(nameInp.value, { max: 48, label: 'Имя религии' });
            if (!v.ok) { errEl.textContent = v.error; nameInp.focus(); return false; }
            const faith = w.foundReligion(v.value, colorInp.value);
            if (!faith) { this.drainNotices(); return false; }
            this.audio.play('religion');
            this._fx('religion', { nation: w.selectedNation?.() });
            this.renderer.invalidateAll({ borders: true, labels: true, fullTerritory: true });
            this.refreshUI();
            m.close(true);
          },
        },
      ],
    });
  }

  openAdoptReligionDialog() {
    const w = this.world;
    const action = w.turn.action;
    if (!action || action.kind !== 'adopt_religion') return;
    const sel = w.selectedNation();
    const faiths = Object.values(w.faiths);
    if (!faiths.length) { toast('В мире пока нет религий.', 'warn'); this._cancelCardFromDialog(); return; }
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
    body.appendChild(h('p', { class: 'muted', style: { margin: 0 }, text: `Нация «${sel ? sel.name : '—'}» примет одну из существующих религий.` }));
    const selEl = h('select', { class: 'grow' });
    const cur = sel ? sel.faithId : null;
    for (const f of faiths) selEl.appendChild(h('option', { value: String(f.id), text: f.name, selected: f.id === cur }));
    body.appendChild(h('div', { class: 'form-row' }, h('label', { text: 'Религия' }), selEl));
    openModal({
      title: 'Принять религию', body, dismissible: false,
      buttons: [
        { label: 'Отменить карту', onClick: (m) => { this._cancelCardFromDialog(); } },
        {
          label: 'Принять', class: 'btn-primary',
          onClick: (m) => {
            const ok = w.adoptReligion(Number(selEl.value));
            if (!ok) return false;
            this.audio.play('religion');
            this._fx('religion', { nation: w.selectedNation?.() });
            this.renderer.invalidateAll({ borders: true, labels: true, fullTerritory: true });
            this.refreshUI();
            m.close(true);
          },
        },
      ],
    });
  }

  openDivergeOriginDialog() {
    const w = this.world;
    const action = w.turn.action;
    if (!action || action.kind !== 'diverge_origin') return;
    const sel = w.selectedNation();
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
    body.appendChild(h('p', { class: 'muted', style: { margin: 0 }, text: `Нация «${sel ? sel.name : '—'}» выделит своё новое происхождение и перейдёт в него.` }));
    const nameInp = h('input', { class: 'input grow', type: 'text', value: `${sel ? sel.name : 'Новое'} ${w.rng.int(2, 9)}`, maxlength: 48, autocomplete: 'off' });
    const colorInp = h('input', { type: 'color', value: w.randomColor(), style: { width: '3.2em', height: '2em', padding: '0', border: '1px solid var(--line)', borderRadius: '6px', background: 'transparent' } });
    const randColorBtn = h('button', { class: 'btn', type: 'button', text: 'Случайный цвет' });
    randColorBtn.addEventListener('click', () => { colorInp.value = w.randomColor(); });
    const errEl = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.1em' } });
    body.append(
      h('div', { class: 'form-row' }, h('label', { text: 'Имя происхождения' }), nameInp),
      h('div', { class: 'form-row' }, h('label', { text: 'Цвет' }), colorInp, randColorBtn),
      errEl,
    );
    openModal({
      title: 'Новое происхождение', body, dismissible: false,
      buttons: [
        { label: 'Отменить карту', onClick: (m) => { this._cancelCardFromDialog(); } },
        {
          label: 'Выделить', class: 'btn-primary',
          onClick: (m) => {
            const v = validateName(nameInp.value, { max: 48, label: 'Имя происхождения' });
            if (!v.ok) { errEl.textContent = v.error; nameInp.focus(); return false; }
            const o = w.divergeOrigin(v.value, colorInp.value);
            if (!o) return false;
            this.audio.play('ok');
            this.renderer.invalidateAll({ borders: true, labels: true, fullTerritory: true });
            this.refreshUI();
            m.close(true);
          },
        },
      ],
    });
  }

  // ================================================================ dialogs: fort / marker
  openPlaceFortDialog(wx, wy) {
    const w = this.world;
    const idx = w.cellOfWorld(wx, wy);
    if (idx < 0 || !w.biomes[idx]) { toast('Форт можно поставить только на суше.', 'warn'); this.audio.play('error'); return; }
    const sel = w.selectedNation();
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
    body.appendChild(h('p', { class: 'muted', style: { margin: 0 }, text: `Форт нации «${sel ? sel.name : '—'}» в точке (${Math.round(wx)}, ${Math.round(wy)}). Внутри радиуса ${this.settings.mechanics.fortRadius}px захват территории для других наций дороже.` }));
    const nameInp = h('input', { class: 'input grow', type: 'text', value: w.randomFortName(), maxlength: 48, autocomplete: 'off' });
    const randBtn = h('button', { class: 'btn', type: 'button', text: 'Случайное имя' });
    randBtn.addEventListener('click', () => { nameInp.value = w.randomFortName(); });
    const errEl = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.1em' } });
    body.append(h('div', { class: 'form-row' }, h('label', { text: 'Имя форта' }), nameInp, randBtn), errEl);
    openModal({
      title: 'Построить форт', body, narrow: true, dismissible: false,
      buttons: [
        { label: 'Отменить карту', onClick: (m) => { this._cancelCardFromDialog(); } },
        {
          label: 'Построить', class: 'btn-primary',
          onClick: (m) => {
            const v = validateName(nameInp.value, { max: 48, label: 'Имя форта' });
            if (!v.ok) { errEl.textContent = v.error; nameInp.focus(); return false; }
            const fort = w.placeFort(wx, wy, v.value);
            if (!fort) { this.drainNotices(); return false; }
            this.audio.play('build');
            this.inspector = { kind: 'fort', id: fort.id };
            this.renderer.invalidateAll({ borders: true, labels: true });
            this.refreshUI();
            m.close(true);
          },
        },
      ],
    });
  }

  openPlaceMarkerDialog(wx, wy) {
    const w = this.world;
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.5em' } });
    body.appendChild(h('p', { class: 'muted', style: { margin: 0 }, text: 'Маркер с именем и иконкой. Подписи маркеров можно скрыть в настройках Mechanics → Show Marker Labels.' }));
    const nameInp = h('input', { class: 'input grow', type: 'text', value: w.randomMarkerName(), maxlength: 48, autocomplete: 'off' });
    const randBtn = h('button', { class: 'btn', type: 'button', text: 'Случайное имя' });
    randBtn.addEventListener('click', () => { nameInp.value = w.randomMarkerName(); });
    const iconSel = h('select', {});
    for (const ic of ['★', '◆', '▲', '●', '✦', '⚑']) iconSel.appendChild(h('option', { value: ic, text: ic }));
    const errEl = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.1em' } });
    body.append(
      h('div', { class: 'form-row' }, h('label', { text: 'Имя маркера' }), nameInp, randBtn),
      h('div', { class: 'form-row' }, h('label', { text: 'Иконка' }), iconSel),
      errEl,
    );
    openModal({
      title: 'Поставить маркер', body, narrow: true, dismissible: false,
      buttons: [
        { label: 'Отменить карту', onClick: (m) => { this._cancelCardFromDialog(); } },
        {
          label: 'Поставить', class: 'btn-primary',
          onClick: (m) => {
            const v = validateName(nameInp.value, { max: 48, label: 'Имя маркера' });
            if (!v.ok) { errEl.textContent = v.error; nameInp.focus(); return false; }
            const marker = w.placeMarker(wx, wy, v.value, iconSel.value);
            this.audio.play('marker');
            this.inspector = { kind: 'marker', id: marker.id };
            this.renderer.invalidateAll({ borders: false, labels: true });
            this.refreshUI();
            m.close(true);
          },
        },
      ],
    });
  }

  // ================================================================ saves / scenarios
  openSavesModal() {
    const w = this.world;
    if (!w) return;
    const body = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '0.6em' } });

    // --- Сохранение текущей партии
    const defaultSaveName = `${w.mapTitle || w.mapId} — ход ${w.turnNumber} — ${new Date().toLocaleDateString('ru-RU')}`;
    const nameInp = h('input', { class: 'input grow', type: 'text', value: defaultSaveName, maxlength: 60, autocomplete: 'off' });
    const errEl = h('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '1.1em' } });
    body.appendChild(h('div', { class: 'section-title', text: 'Сохранить текущую партию' }));
    body.appendChild(h('div', { class: 'form-row' }, h('label', { text: 'Имя сохранения' }), nameInp));
    body.appendChild(errEl);
    const btnRow = h('div', { class: 'row gap wrap' });
    const saveBtn = h('button', { class: 'btn btn-primary', text: 'Сохранить игру', type: 'button' });
    const scenBtn = h('button', { class: 'btn', text: 'Сохранить как Scenario', type: 'button' });
    const expSaveBtn = h('button', { class: 'btn', text: 'Экспорт сохранения в файл', type: 'button' });
    const expScenBtn = h('button', { class: 'btn', text: 'Экспорт сценария в файл', type: 'button' });
    const importBtn = h('button', { class: 'btn', text: 'Импорт из файла', type: 'button' });
    // п. 142: вся партия (мир + летопись) и настройки одним файлом .wsoup.json.
    const expAllBtn = h('button', { class: 'btn', text: 'Экспорт партии и настроек (.wsoup.json)', type: 'button' });
    const importAllBtn = h('button', { class: 'btn', text: 'Импорт .wsoup.json', type: 'button' });
    btnRow.append(saveBtn, scenBtn, expSaveBtn, expScenBtn, importBtn, expAllBtn, importAllBtn);
    body.appendChild(btnRow);
    body.appendChild(h('div', { class: 'small muted', text: 'Сценарий — это сохранение вместе со списком исчезнувших наций; его можно загрузить из вкладки «Сценарии» главного меню.' }));

    const checkName = () => {
      const v = validateName(nameInp.value, { max: 60, label: 'Имя сохранения' });
      if (!v.ok) { errEl.textContent = v.error; return null; }
      errEl.textContent = '';
      return v.value;
    };
    saveBtn.addEventListener('click', async () => {
      const name = checkName(); if (!name) return;
      const rec = makeSaveRecord(w, name);
      await saveRecord(rec);
      toast(`Сохранение «${name}» создано.`, 'ok');
      this.audio.play('ok');
      refreshLists();
      if (this.menuUi) this.menuUi.refreshSaves();
    });
    scenBtn.addEventListener('click', async () => {
      const name = checkName(); if (!name) return;
      const rec = makeScenarioRecord(w, name);
      await saveScenarioRecord(rec);
      toast(`Сценарий «${name}» создан (включая список исчезнувших).`, 'ok');
      this.audio.play('ok');
      refreshLists();
      if (this.menuUi) this.menuUi.refreshScenarios();
    });
    expSaveBtn.addEventListener('click', async () => {
      const name = checkName(); if (!name) return;
      downloadJSON(`${slugify(name)}.save.json`, makeSaveRecord(w, name));
      toast('Файл сохранения выгружен.', 'ok');
    });
    expScenBtn.addEventListener('click', async () => {
      const name = checkName(); if (!name) return;
      downloadJSON(`${slugify(name)}.scenario.json`, makeScenarioRecord(w, name));
      toast('Файл сценария выгружен.', 'ok');
    });
    importBtn.addEventListener('click', async () => {
      await this.importSaveFile('any');
      refreshLists();
    });
    expAllBtn.addEventListener('click', async () => {
      const name = checkName(); if (!name) return;
      downloadJSON(`${slugify(name)}.wsoup.json`, makeWsoupFile(w, this.settings, { name }));
      toast('Партия и настройки выгружены в один файл .wsoup.json.', 'ok');
    });
    importAllBtn.addEventListener('click', async () => {
      const ok = await this.importWsoupFile();
      if (ok) { modal.close(); refreshLists(); }
    });

    const listWrap = h('div');
    body.appendChild(h('div', { class: 'section-title', text: 'Сохранения и сценарии' }));
    body.appendChild(listWrap);

    const refreshLists = async () => {
      let saves = [], scens = [];
      try { [saves, scens] = await Promise.all([listSaves(), listScenarios()]); } catch { /* ignore */ }
      listWrap.innerHTML = '';
      const renderGroup = (title, rows, kind, delFn) => {
        listWrap.appendChild(h('div', { class: 'small muted', style: { margin: '0.4em 0 0.15em' }, text: `${title} (${rows.length})` }));
        if (!rows.length) { listWrap.appendChild(h('div', { class: 'empty-list', text: 'Пока пусто.' })); return; }
        for (const r of rows) {
          const item = h('div', { class: 'vitem', style: { cursor: 'default', marginBottom: '4px' } },
            h('span', { class: 'vgrow' },
              h('div', { class: 'vtitle', text: r.name }),
              h('div', { class: 'vsub', text: `${r.mapTitle || r.mapId} · ход ${r.turn} · наций: ${r.nations}${kind === 'scenario' ? ` · исчезнувших: ${r.deadNations ?? 0}` : ''} · ${new Date(r.savedAt).toLocaleString('ru-RU')}` })),
            h('span', { class: 'vactions' }));
          const load = h('button', { class: 'btn btn-sm btn-primary', text: 'Загрузить' });
          load.addEventListener('click', () => { modal.close(); this.loadSaveRecord(r, kind); });
          const exp = h('button', { class: 'btn btn-sm', text: 'Экспорт' });
          exp.addEventListener('click', () => { downloadJSON(`${slugify(r.name)}.${kind === 'scenario' ? 'scenario' : 'save'}.json`, r); toast('Файл выгружен.', 'ok'); });
          const del = h('button', { class: 'btn btn-sm btn-danger', text: 'Удалить' });
          del.addEventListener('click', async () => {
            const ok = await confirmDialog('Удалить запись?', `«${r.name}» будет удалено безвозвратно.`, { okText: 'Удалить', danger: true });
            if (!ok) return;
            await delFn(r.id);
            refreshLists();
            if (this.menuUi) { this.menuUi.refreshSaves(); this.menuUi.refreshScenarios(); }
          });
          item.querySelector('.vactions').append(load, exp, del);
          listWrap.appendChild(item);
        }
      };
      renderGroup('Сохранения', saves, 'save', deleteSave);
      renderGroup('Сценарии', scens, 'scenario', deleteScenario);
    };
    refreshLists();

    // --- Выход в главное меню
    const navRow = h('div', { class: 'row gap wrap', style: { marginTop: '0.5em' } });
    const toMenu = h('button', { class: 'btn', text: 'Открыть главное меню', type: 'button' });
    toMenu.addEventListener('click', () => { modal.close(); this.showMenu(); });
    navRow.appendChild(toMenu);
    body.appendChild(navRow);

    const modal = openModal({ title: 'Сохранения и сценарии', body, wide: true });
    return modal;
  }

  async loadSaveRecord(rec, kind = 'save') {
    try {
      if (!rec || !rec.data) { toast('Повреждённая запись сохранения.', 'err'); return; }
      showLoading('Загрузка сохранения...', rec.name || '', 20);
      await new Promise(r => setTimeout(r, 20));
      const v = validateSaveData(rec.data);
      if (!v.ok) { hideLoading(); toast('Ошибка загрузки: ' + v.error, 'err', 5000); return; }
      showLoading('Восстановление мира...', rec.name || '', 65);
      await new Promise(r => setTimeout(r, 20));
      const world = World.fromJSON(v.data, this.settings);
      if (kind === 'scenario') {
        world.deadNations = JSON.parse(JSON.stringify(world.deadNations || []));
      }
      await prepareWorldLeaders(world);
      this.startWorld(world, { skipFirstDialog: true });
      this.audio.play('turn');
      toast(`${kind === 'scenario' ? 'Сценарий' : 'Сохранение'} «${rec.name}» загружено.`, 'ok');
      hideLoading(120);
    } catch (err) {
      console.error(err);
      hideLoading();
      toast('Не удалось загрузить сохранение: ' + (err && err.message ? err.message : err), 'err', 5000);
    }
  }

  // Импорт единого файла партии и настроек (п. 142, .wsoup.json). Настройки из файла применяются к игре.
  async importWsoupFile() {
    try {
      const file = await pickFile('.json,.wsoup.json,application/json');
      if (!file) return false;
      const obj = await readJSONFile(file);
      const parsed = parseWsoupFile(obj);
      if (!parsed.ok) { toast('Некорректный файл: ' + parsed.error, 'err', 5000); return false; }
      if (parsed.settings && confirmDialog) {
        // Настройки из файла применяем мягко: поверх текущих, недостающие ключи — по умолчанию.
        const okSet = await confirmDialog('Применить настройки из файла?', 'В файле есть настройки колоды, механик и интерфейса. Заменить ими текущие?', { okText: 'Применить', cancelText: 'Только партию' });
        if (okSet) {
          for (const key of ['cards', 'traits', 'mechanics', 'audio', 'video', 'ui']) {
            if (parsed.settings[key] && typeof parsed.settings[key] === 'object') this.settings[key] = { ...this.settings[key], ...parsed.settings[key] };
          }
          this.applySettings();
        }
      }
      showLoading('Загрузка партии из файла...', file.name || '', 30);
      await new Promise(r => setTimeout(r, 20));
      const world = World.fromJSON(parsed.data, this.settings);
      await prepareWorldLeaders(world);
      this.startWorld(world, { skipFirstDialog: true });
      this.audio.play('turn');
      toast(`Партия загружена из файла ${file.name || ''}: ${world.mapTitle || world.mapId}, ход ${world.turnNumber}.`, 'ok', 3600);
      hideLoading(100);
      return true;
    } catch (err) {
      console.error(err);
      hideLoading();
      toast('Импорт не удался: ' + (err && err.message ? err.message : err), 'err', 5000);
      return false;
    }
  }
  async importSaveFile(preferred = 'any') {
    try {
      const file = await pickFile('.json,application/json');
      if (!file) return;
      const obj = await readJSONFile(file);
      if (obj && obj.format === WSOUP_FORMAT) {
        const parsed = parseWsoupFile(obj);
        if (!parsed.ok) { toast('Некорректный файл: ' + parsed.error, 'err', 5000); return; }
        if (parsed.settings) {
          for (const key of ['cards', 'traits', 'mechanics', 'audio', 'video', 'ui']) {
            if (parsed.settings[key] && typeof parsed.settings[key] === 'object') this.settings[key] = { ...this.settings[key], ...parsed.settings[key] };
          }
          this.applySettings();
        }
        const nm = obj.name || file.name.replace(/\.wsoup\.json$/i, '');
        const recW = { id: 'imp_' + Date.now().toString(36), name: nm, savedAt: Date.now(), turn: parsed.data.turnNumber || 1, mapTitle: parsed.data.map?.title || parsed.data.map?.id || '—', mapId: parsed.data.map?.id || '—', nations: Object.keys(parsed.data.nations || {}).length, deadNations: (parsed.data.deadNations || []).length, data: parsed.data };
        await saveRecord(recW);
        if (this.menuUi) this.menuUi.refreshAll();
        await this.loadSaveRecord(recW, 'save');
        return;
      }
      const v = validateSaveData(obj);
      if (!v.ok) { toast('Некорректный файл: ' + v.error, 'err', 5000); return; }
      const name = (obj && obj.name) ? String(obj.name) : file.name.replace(/\.(save|scenario|map)?\.?json$/i, '');
      const kind = preferred === 'scenario' || (obj && obj.data && (typeof obj.groups === 'object' || typeof obj.deadNations === 'number')) ? 'scenario' : 'save';
      const rec = {
        id: 'imp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        name, savedAt: Date.now(),
        turn: v.data.turnNumber || 1, mapTitle: v.data.map?.title || v.data.map?.id || '—', mapId: v.data.map?.id || '—',
        nations: Object.keys(v.data.nations || {}).length,
        deadNations: (v.data.deadNations || []).length,
        data: v.data,
      };
      // сохраняем импортированную запись в соответствующее хранилище
      if (kind === 'scenario') await saveScenarioRecord(rec); else await saveRecord(rec);
      if (this.menuUi) this.menuUi.refreshAll();
      await this.loadSaveRecord(rec, kind);
    } catch (err) {
      console.error(err);
      toast('Импорт не удался: ' + (err && err.message ? err.message : err), 'err', 4500);
    }
  }

  openMaker(existing = null) {
    openMapMaker(this, existing, () => {
      if (this.menuUi) this.menuUi.refreshCustom();
    });
  }
}

// Экземпляр и запуск
const game = new Game();
window.__game = game;
window.addEventListener('DOMContentLoaded', () => { game.boot(); });
if (document.readyState === 'interactive' || document.readyState === 'complete') {
  // скрипт-модуль мог загрузиться уже после DOMContentLoaded
  if (!game._booted) game.boot();
}
