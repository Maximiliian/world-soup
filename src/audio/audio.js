// Звуковая система на Web Audio API: короткие синтезированные эффекты, без внешних файлов.
// В режиме Free Draw звук рисования не воспроизводится (и не зацикливается).
// Микшер (п. 112): общая громкость + отдельные шины эффектов и музыки, «тихий час» — только важные события.
// Вибрация (п. 111): короткий тактильный отклик через navigator.vibrate (настройка audio.vibrate).

// «Тихий час»: в этом режиме звучат только важные события (эпохи, катастрофы, унии).
const IMPORTANT_SFX = new Set(['age', 'disaster', 'thunder', 'union', 'fanfare']);

// Паттерны вибрации (мс): лёгкий — вытянутая карта, средний — уния/религия, двойной — катастрофа.
const VIBRATE_PATTERNS = {
  light: [12],
  medium: [30],
  double: [35, 60, 35],
};
const VIBRATE_FOR = {
  card: 'light', deal: 'light',
  union: 'medium', fanfare: 'medium', religion: 'medium', bell: 'medium',
  disaster: 'double', thunder: 'double',
};

export class AudioSystem {
  constructor(settings = null) {
    this.settings = settings || { volume: 0.5, master: true, sfx: true };
    this.ctx = null;
    this.masterGain = null;  // общая громкость микшера
    this.sfxGain = null;     // шина эффектов
    this.musicGain = null;   // шина музыки (для процедурной музыки, п. 107–108; пока резерв)
    this._lastDraw = 0;
    this._drawCount = 0;
    this._lastDrawReset = 0;
    this._unlocked = false;
    this._unlockPending = false;
  }

  // Создание AudioContext стоит 130–400 мс синхронно (замер профиля на первом клике).
  // Поэтому само создание откладывается на idle-тик после жеста (жест уже «потреблён» — resume() разрешён),
  // а если звук понадобился до этого — создаётся немедленно в _ensureCtx().
  unlock() {
    if (this.ctx || this._unlockPending || typeof window === 'undefined') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this._unlockPending = true;
    const run = () => {
      this._unlockPending = false;
      this._ensureCtx();
    };
    const defer = (typeof window.requestIdleCallback === 'function')
      ? () => window.requestIdleCallback(run, { timeout: 400 })
      : () => setTimeout(run, 0);
    setTimeout(defer, 0);
  }

  _ensureCtx() {
    if (this.ctx || typeof window === 'undefined') return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.connect(this.masterGain);
      this.musicGain = this.ctx.createGain();
      this.musicGain.connect(this.masterGain);
      this._applyVolume();
      this._unlocked = true;
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch (err) {
      console.warn('Web Audio недоступна:', err);
      this.ctx = null;
    }
  }

  setSettings(settings) {
    this.settings = settings;
    this._applyVolume();
  }

  // Ссылки на шины для будущей процедурной музыки (п. 107–108): звук подключается к musicGain.
  getMusicBus() {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) this._ensureCtx();
    return this.musicGain || null;
  }

  // Громкости микшера. Новые поля терпимы к отсутствию (старые сохранения): sfxVolume=1, musicVolume=0.
  _levels() {
    const s = this.settings || {};
    const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
    const overallRaw = s.overallVolume != null ? s.overallVolume : s.volume;
    return {
      overall: s.master === false ? 0 : clamp01(overallRaw ?? 0.5),
      sfx: s.sfx === false ? 0 : clamp01(s.sfxVolume != null ? s.sfxVolume : 1),
      music: s.music === false ? 0 : clamp01(s.musicVolume != null ? s.musicVolume : 0),
    };
  }

  _applyVolume() {
    if (!this.masterGain || !this.ctx) return;
    const lv = this._levels();
    try {
      this.masterGain.gain.setTargetAtTime(lv.overall, this.ctx.currentTime, 0.01);
      if (this.sfxGain) this.sfxGain.gain.setTargetAtTime(lv.sfx, this.ctx.currentTime, 0.01);
      if (this.musicGain) this.musicGain.gain.setTargetAtTime(lv.music, this.ctx.currentTime, 0.01);
    } catch { /* ignore */ }
  }

  _ready() {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) this._ensureCtx();
    if (!this.ctx) return false;
    const s = this.settings || {};
    if (s.master === false || s.sfx === false) return false;
    if (this.ctx.state === 'suspended') { this.ctx.resume().catch(() => {}); }
    return true;
  }

  _out() { return this.sfxGain || this.masterGain; }

  // Базовый тон с огибающей
  _tone({ freq = 440, freq2 = null, type = 'sine', dur = 0.12, gain = 0.25, delay = 0, attack = 0.006 }) {
    if (!this._ready()) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freq2 != null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq2), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this._out());
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  _noise({ dur = 0.1, gain = 0.18, delay = 0, freq = 800, q = 1.2, type = 'bandpass', sweepTo = null }) {
    if (!this._ready()) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = type;
    filt.frequency.setValueAtTime(freq, t0);
    if (sweepTo) filt.frequency.exponentialRampToValueAtTime(sweepTo, t0 + dur);
    filt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt); filt.connect(g); g.connect(this._out());
    src.start(t0);
  }

  // Звук рисования: с ограничением частоты; в Free Draw отключён (без зацикливания)
  draw(freeDraw = false) {
    if (freeDraw) return;
    const s = this.settings || {};
    if (s.master === false || s.sfx === false) return;
    if (s.quietHour) return; // «тихий час»: рутинное рисование беззвучно
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this._lastDrawReset > 1000) { this._lastDrawReset = now; this._drawCount = 0; }
    if (now - this._lastDraw < 85) return;
    if (this._drawCount >= 9) return; // не более ~9 коротких щелчков в секунду и не дольше 1 с подряд
    this._lastDraw = now;
    this._drawCount++;
    this._noise({ dur: 0.045, gain: 0.05 + Math.random() * 0.03, freq: 420 + Math.random() * 520, q: 2.2 });
  }

  // --- Вибрация (п. 111): kind = 'light' | 'medium' | 'double' или готовый паттерн (массив мс).
  vibrate(kind = 'light') {
    const s = this.settings || {};
    if (s.vibrate === false || s.master === false) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    const pat = Array.isArray(kind) ? kind : (VIBRATE_PATTERNS[kind] || VIBRATE_PATTERNS.light);
    try { navigator.vibrate(pat); } catch { /* ignore */ }
  }

  _vibrateFor(name) {
    const kind = VIBRATE_FOR[name];
    if (kind) this.vibrate(kind);
  }

  _playExtended(name) {
    switch (name) {
      // --- Расширенные SFX (п. 109): те же _tone/_noise, новые тембры
      case 'deal': // вытягивание карты из колоды — шорох бумаги
        this._noise({ dur: 0.16, gain: 0.11, freq: 1900 + Math.random() * 500, q: 0.9, sweepTo: 700 });
        this._noise({ dur: 0.09, gain: 0.07, freq: 2600, q: 1.4, delay: 0.07 });
        this._tone({ freq: 330, freq2: 392, type: 'triangle', dur: 0.08, gain: 0.05, delay: 0.05 });
        return true;
      case 'blop': // появление нации — чернильный «блоп»
        this._tone({ freq: 240, freq2: 68, type: 'sine', dur: 0.2, gain: 0.24 });
        this._tone({ freq: 480, freq2: 160, type: 'sine', dur: 0.07, gain: 0.07 });
        this._noise({ dur: 0.09, gain: 0.09, freq: 320, q: 0.7, type: 'lowpass', sweepTo: 120 });
        return true;
      case 'bell': // колокол религии — несколько обертонов с долгим хвостом
        this._tone({ freq: 392, type: 'sine', dur: 1.1, gain: 0.13, attack: 0.008 });
        this._tone({ freq: 784, type: 'sine', dur: 0.7, gain: 0.07, delay: 0.008 });
        this._tone({ freq: 1176, type: 'sine', dur: 0.42, gain: 0.045, delay: 0.012 });
        this._tone({ freq: 588, type: 'triangle', dur: 0.55, gain: 0.04, delay: 0.02 });
        this._noise({ dur: 0.03, gain: 0.06, freq: 3200, q: 0.8 });
        return true;
      case 'thunder': // гром катастрофы — раскаты низкого шума
        this._noise({ dur: 0.75, gain: 0.3, freq: 700, q: 0.6, type: 'lowpass', sweepTo: 55 });
        this._noise({ dur: 0.6, gain: 0.2, freq: 420, q: 0.5, type: 'lowpass', sweepTo: 45, delay: 0.14 });
        this._tone({ freq: 72, freq2: 38, type: 'sine', dur: 0.75, gain: 0.16 });
        return true;
      case 'fanfare': // фанфары унии — восходящее трезвучие с повтором
        this._tone({ freq: 523.25, type: 'triangle', dur: 0.11, gain: 0.15 });
        this._tone({ freq: 659.25, type: 'triangle', dur: 0.11, gain: 0.15, delay: 0.1 });
        this._tone({ freq: 783.99, type: 'triangle', dur: 0.12, gain: 0.15, delay: 0.2 });
        this._tone({ freq: 1046.5, type: 'triangle', dur: 0.3, gain: 0.17, delay: 0.3 });
        this._tone({ freq: 523.25, type: 'sine', dur: 0.3, gain: 0.08, delay: 0.3 });
        return true;
      case 'crack': // треск раскола — резкие щелчки и нисходящий тон
        this._noise({ dur: 0.05, gain: 0.2, freq: 2400, q: 0.6, type: 'highpass' });
        this._noise({ dur: 0.06, gain: 0.16, freq: 1500, q: 0.8, delay: 0.045 });
        this._noise({ dur: 0.1, gain: 0.12, freq: 900, q: 0.7, delay: 0.11 });
        this._tone({ freq: 720, freq2: 260, type: 'triangle', dur: 0.16, gain: 0.12, delay: 0.02 });
        return true;
      case 'coin': // звон монеты (торговля/дань)
        this._tone({ freq: 1975.5, type: 'sine', dur: 0.09, gain: 0.1 });
        this._tone({ freq: 2637, type: 'sine', dur: 0.07, gain: 0.07, delay: 0.005 });
        this._tone({ freq: 1975.5, type: 'sine', dur: 0.12, gain: 0.07, delay: 0.07 });
        return true;
      case 'quill': // скрип пера (заметка)
        this._noise({ dur: 0.06, gain: 0.08, freq: 1300, q: 2.5, sweepTo: 2300 });
        this._noise({ dur: 0.08, gain: 0.07, freq: 2100, q: 2.5, sweepTo: 1200, delay: 0.07 });
        this._noise({ dur: 0.05, gain: 0.055, freq: 1600, q: 2.5, sweepTo: 2500, delay: 0.17 });
        return true;
      default:
        return false;
    }
  }

  play(name) {
    const s = this.settings || {};
    // «Тихий час» (п. 112): только важные события (эпохи, катастрофы, унии), рутина беззвучна.
    if (s.quietHour && !IMPORTANT_SFX.has(name)) {
      this._vibrateFor(name);
      return;
    }
    if (this._playExtended(name)) { this._vibrateFor(name); return; }
    switch (name) {
      case 'click': this._tone({ freq: 660, freq2: 520, type: 'triangle', dur: 0.05, gain: 0.1 }); break;
      case 'select': this._tone({ freq: 520, freq2: 700, type: 'sine', dur: 0.07, gain: 0.14 }); break;
      case 'card':
        this._tone({ freq: 440, type: 'triangle', dur: 0.09, gain: 0.16 });
        this._tone({ freq: 660, type: 'triangle', dur: 0.12, gain: 0.14, delay: 0.07 });
        break;
      case 'turn':
        this._tone({ freq: 523.25, type: 'sine', dur: 0.14, gain: 0.16 });
        this._tone({ freq: 659.25, type: 'sine', dur: 0.14, gain: 0.14, delay: 0.1 });
        this._tone({ freq: 783.99, type: 'sine', dur: 0.2, gain: 0.14, delay: 0.2 });
        break;
      case 'ok':
        this._tone({ freq: 587.33, type: 'sine', dur: 0.1, gain: 0.16 });
        this._tone({ freq: 880, type: 'sine', dur: 0.16, gain: 0.14, delay: 0.08 });
        break;
      case 'error':
        this._tone({ freq: 190, freq2: 140, type: 'sawtooth', dur: 0.16, gain: 0.12 });
        break;
      case 'warn':
        this._tone({ freq: 310, type: 'square', dur: 0.09, gain: 0.07 });
        this._tone({ freq: 260, type: 'square', dur: 0.12, gain: 0.07, delay: 0.1 });
        break;
      case 'build':
        this._noise({ dur: 0.06, gain: 0.2, freq: 240, q: 0.8 });
        this._tone({ freq: 180, freq2: 120, type: 'triangle', dur: 0.12, gain: 0.2, delay: 0.03 });
        this._tone({ freq: 880, type: 'sine', dur: 0.18, gain: 0.08, delay: 0.1 });
        break;
      case 'marker':
        this._tone({ freq: 880, type: 'sine', dur: 0.09, gain: 0.14 });
        break;
      case 'disaster':
        this._noise({ dur: 0.5, gain: 0.3, freq: 300, q: 0.6, type: 'lowpass', sweepTo: 70 });
        this._tone({ freq: 140, freq2: 55, type: 'sawtooth', dur: 0.5, gain: 0.18 });
        break;
      case 'split':
        this._tone({ freq: 700, freq2: 350, type: 'triangle', dur: 0.16, gain: 0.16 });
        this._noise({ dur: 0.08, gain: 0.1, freq: 1500, q: 1.5 });
        break;
      case 'union':
        this._tone({ freq: 392, type: 'triangle', dur: 0.12, gain: 0.16 });
        this._tone({ freq: 523.25, type: 'triangle', dur: 0.14, gain: 0.16, delay: 0.09 });
        this._tone({ freq: 659.25, type: 'triangle', dur: 0.22, gain: 0.16, delay: 0.18 });
        break;
      case 'religion':
        this._tone({ freq: 523.25, type: 'sine', dur: 0.5, gain: 0.13 });
        this._tone({ freq: 659.25, type: 'sine', dur: 0.5, gain: 0.1, delay: 0.06 });
        this._tone({ freq: 783.99, type: 'sine', dur: 0.6, gain: 0.1, delay: 0.12 });
        break;
      case 'age':
        this._tone({ freq: 130.81, type: 'sawtooth', dur: 0.6, gain: 0.1 });
        this._tone({ freq: 196, type: 'triangle', dur: 0.6, gain: 0.14, delay: 0.05 });
        this._tone({ freq: 261.63, type: 'triangle', dur: 0.7, gain: 0.14, delay: 0.12 });
        this._tone({ freq: 392, type: 'sine', dur: 0.8, gain: 0.12, delay: 0.2 });
        break;
      case 'leader':
        this._tone({ freq: 440, type: 'triangle', dur: 0.1, gain: 0.14 });
        this._tone({ freq: 554.37, type: 'triangle', dur: 0.14, gain: 0.14, delay: 0.08 });
        break;
      default: this._tone({ freq: 440, type: 'sine', dur: 0.06, gain: 0.1 });
    }
    this._vibrateFor(name);
  }
}
