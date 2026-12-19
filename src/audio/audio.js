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
      this._syncGenerators();
    } catch (err) {
      console.warn('Web Audio недоступна:', err);
      this.ctx = null;
    }
  }

  setSettings(settings) {
    this.settings = settings;
    this._applyVolume();
    this._syncGenerators();
  }

  // Запуск/остановка генеративных звуковых слоёв по текущим настройкам (музыка, атмосфера).
  _syncGenerators() {
    if (!this.ctx) return;
    const lv = this._levels();
    if (lv.music > 0) this.startMusic(); else this.stopMusic();
    if (this._ambienceOn()) this.startAtmosphere(); else this.stopAtmosphere();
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

  // ============================================================ Процедурная музыка (п. 107) и лейтмотивы эпох (п. 108)
  // Генеративный эмбиент без файлов: медленные аккорды-дроны и тихие колокольчики; у каждой эпохи свой оттенок.
  // Шина — musicGain (ползунок «Музыка», по умолчанию 0 — выключено). Никакой навязчивой мелодии.
  startMusic() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) this._ensureCtx();
    if (!this.ctx || this._musicTimer) return;
    this._music = this._music || { era: null, step: 0, nextChord: 0, lastBell: 0 };
    const tick = () => this._musicTick();
    this._musicTimer = setInterval(tick, 300);
    tick();
  }

  stopMusic() {
    if (this._musicTimer) { clearInterval(this._musicTimer); this._musicTimer = 0; }
    if (this._music) this._music.nextChord = 0;
  }

  // Смена лейтмотива эпохи (п. 108): 'conquest' | 'unity' | 'division' | null. Плавный переход — через crossfade-коэффициенты.
  setMusicEra(era) {
    this._music = this._music || { era: null, step: 0, nextChord: 0, lastBell: 0 };
    this._music.era = (era === 'conquest' || era === 'unity' || era === 'division') ? era : null;
    if (this.ctx && this._readyMusic()) this.startMusic();
  }

  _readyMusic() {
    const s = this.settings || {};
    if (s.master === false) return false;
    const lv = this._levels();
    return lv.music > 0;
  }

  // Ноты-«краски» аккордов по эпохам (Гц). Мягкие диссонансы для Разделения, низкие — для Завоеваний, светлые — для Единства.
  _eraChord(era, step) {
    const chords = {
      conquest: [[73.42, 110.0, 146.83, 174.61], [65.41, 98.0, 130.81, 155.56], [73.42, 110.0, 164.81, 196.0], [82.41, 110.0, 138.59, 164.81]],
      unity: [[130.81, 164.81, 196.0, 261.63], [146.83, 174.61, 220.0, 293.66], [110.0, 138.59, 164.81, 220.0], [130.81, 196.0, 261.63, 329.63]],
      division: [[138.59, 146.83, 207.65, 277.18], [123.47, 130.81, 185.0, 246.94], [155.56, 164.81, 233.08, 311.13], [116.54, 123.47, 174.61, 233.08]],
      default: [[130.81, 196.0, 261.63, 329.63], [110.0, 164.81, 220.0, 261.63], [146.83, 174.61, 220.0, 293.66], [98.0, 146.83, 196.0, 246.94]],
    };
    const set = chords[era] || chords.default;
    return set[step % set.length];
  }

  // Один тик генератора: раз в ~6–7 с берём новый аккорд-дрон, изредка — тихий колокольчик; в «Завоеваниях» — низкие барабаны.
  _musicTick() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const m = this._music || (this._music = { era: null, step: 0, nextChord: 0, lastBell: 0 });
    const now = this.ctx.currentTime;
    if (now >= m.nextChord) {
      const era = m.era;
      const notes = this._eraChord(era, m.step);
      const dur = era === 'unity' ? 7.5 : era === 'division' ? 5.5 : 6.5;
      const gap = era === 'unity' ? 6.5 : era === 'division' ? 4.6 : 5.6;
      const gain = era === 'unity' ? 0.085 : era === 'division' ? 0.07 : 0.09;
      for (const f of notes) this._musicTone(f, dur, gain, era);
      // лейтмотив эпохи: характерный слой
      if (era === 'conquest') {
        // низкие барабаны: два удара в начале такта и один в середине
        this._musicDrum(now, 0, 0.16); this._musicDrum(now, 0.42, 0.11); this._musicDrum(now + gap * 0.5, 0, 0.13);
        // настойчивая струнная нота
        this._musicTone(notes[0] * 2, dur * 0.8, 0.045, 'saw', 0.5);
      } else if (era === 'unity') {
        // орган/хор: высокая чистая терция с медленной атакой
        this._musicTone(notes[2] * 2, dur * 0.9, 0.04, 'sine', 1.4);
        this._musicTone(notes[3] * 2, dur * 0.9, 0.028, 'triangle', 1.8);
      } else if (era === 'division') {
        // диссонирующий интервал: малая секунда поверх аккорда
        this._musicTone(notes[1] * 2.01, dur * 0.7, 0.03, 'triangle', 0.7);
      }
      // редкий тихий колокольчик (не чаще раза в 2 такта)
      if (m.step % 2 === 1) {
        const upper = notes[2] * (era === 'unity' ? 4 : 2);
        this._musicTone(upper, 2.4, 0.03, 'sine', 0.01);
        this._musicTone(upper * 1.5, 1.6, 0.016, 'sine', 0.01, 0.05);
      }
      m.step++;
      m.nextChord = now + gap;
    }
  }

  // Долгий тон музыки: медленная атака, мягкий спад (огибающая без щелчков), выход на шину musicGain.
  _musicTone(freq, dur, gain, timbre = 'sine', attack = 1.2, delay = 0) {
    const ctx = this.ctx, bus = this.musicGain || this.masterGain;
    if (!ctx || !bus) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const det = 1 + (Math.random() - 0.5) * 0.004; // лёгкий живой расстрой
    if (timbre === 'saw') {
      osc.type = 'sawtooth';
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass'; filt.frequency.setValueAtTime(320, t0);
      osc.frequency.setValueAtTime(freq * det, t0);
      osc.connect(filt); filt.connect(g);
    } else {
      osc.type = timbre;
      osc.frequency.setValueAtTime(freq * det, t0);
      osc.connect(g);
    }
    const a = Math.max(0.05, Math.min(attack, dur * 0.5));
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + a);
    g.gain.setValueAtTime(gain, t0 + Math.max(a, dur - 1.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    g.connect(bus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  _musicDrum(t0, delay, gain = 0.15) {
    const ctx = this.ctx, bus = this.musicGain || this.masterGain;
    if (!ctx || !bus) return;
    const at = Math.max(ctx.currentTime, t0 + delay);
    const len = Math.floor(ctx.sampleRate * 0.28);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) { const t = i / len; d[i] = (Math.random() * 2 - 1) * Math.exp(-6 * t) * 0.8 + Math.sin(i * 0.06) * Math.exp(-9 * t); }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.setValueAtTime(160, at);
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, at); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
    src.connect(filt); filt.connect(g); g.connect(bus);
    src.start(at);
    // подчёркивающий тон «бочки»
    const osc = ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(78, at); osc.frequency.exponentialRampToValueAtTime(42, at + 0.22);
    const og = ctx.createGain(); og.gain.setValueAtTime(gain * 0.9, at); og.gain.exponentialRampToValueAtTime(0.0001, at + 0.26);
    osc.connect(og); og.connect(bus); osc.start(at); osc.stop(at + 0.3);
  }

  // ============================================================ Атмосфера карты (п. 110)
  // Тихий шум моря и ветра; громкость задаёт уровень (0..1) — например, по масштабу камеры / на экране меню.
  // Включается настройкой audio.ambience === true (по умолчанию выключено), переключатель один.
  _ambienceOn() {
    const s = this.settings || {};
    return s.ambience === true && s.master !== false && s.sfx !== false;
  }

  startAtmosphere() {
    if (typeof window === 'undefined') return;
    if (!this.ctx) this._ensureCtx();
    if (!this.ctx || this._ambNodes) return;
    try {
      const ctx = this.ctx;
      const len = Math.floor(ctx.sampleRate * 3);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      // розовый шум (простое интегрирование белого) — похоже на прибой и ветер
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11;
      }
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      // море: низкочастотный шум с медленной волной (LFO по громкости)
      const sea = ctx.createBiquadFilter(); sea.type = 'lowpass'; sea.frequency.value = 480; sea.Q.value = 0.5;
      const seaGain = ctx.createGain(); seaGain.gain.value = 0.0001;
      const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 0.11;
      const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.05;
      lfo.connect(lfoGain); lfoGain.connect(seaGain.gain);
      // ветер: узкая полоса, медленно гуляющая по частоте
      const wind = ctx.createBiquadFilter(); wind.type = 'bandpass'; wind.frequency.value = 720; wind.Q.value = 0.9;
      const windGain = ctx.createGain(); windGain.gain.value = 0.0001;
      const wlfo = ctx.createOscillator(); wlfo.type = 'sine'; wlfo.frequency.value = 0.07;
      const wlfoGain = ctx.createGain(); wlfoGain.gain.value = 180;
      wlfo.connect(wlfoGain); wlfoGain.connect(wind.frequency);
      src.connect(sea); sea.connect(seaGain); seaGain.connect(this.masterGain);
      src.connect(wind); wind.connect(windGain); windGain.connect(this.masterGain);
      src.start(); lfo.start(); wlfo.start();
      this._ambNodes = { src, seaGain, windGain, lfo, wlfo };
      this.setAtmosphere(this._ambienceLevel != null ? this._ambienceLevel : 0.6);
    } catch { this._ambNodes = null; }
  }

  stopAtmosphere() {
    const n = this._ambNodes;
    if (!n) return;
    this._ambNodes = null;
    try { n.src.stop(); n.lfo.stop(); n.wlfo.stop(); } catch { /* ignore */ }
    try { n.seaGain.disconnect(); n.windGain.disconnect(); } catch { /* ignore */ }
  }

  // Уровень атмосферы 0..1: обычно зависит от масштаба камеры (отдаление → слышно море) или 0 на крупном плане.
  setAtmosphere(level) {
    const lv = Math.max(0, Math.min(1, Number.isFinite(level) ? level : 0));
    this._ambienceLevel = lv;
    const n = this._ambNodes;
    if (!n || !this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      const base = this._ambienceOn() ? lv : 0;
      n.seaGain.gain.setTargetAtTime(Math.max(0.0001, base * 0.34), t, 0.4);
      n.windGain.gain.setTargetAtTime(Math.max(0.0001, base * 0.16), t, 0.5);
    } catch { /* ignore */ }
  }

  // ============================================================ Голосовые объявления (п. 113)
  // Опционально через Web Speech API (ru-RU). Включается audio.voice === true; громкость — audio.voiceVolume (0..1).
  // Не заменяет звуки, а дополняет их (имена звуков не меняются). Если синтез речи недоступен — молча выходим.
  announce(text) {
    const s = this.settings || {};
    if (s.voice !== true || s.master === false) return false;
    if (s.quietHour) { /* «тихий час» — только важные: объявления и есть важные, поэтому пропускаем */ }
    if (typeof window === 'undefined' || !window.speechSynthesis || !text) return false;
    try {
      const u = new SpeechSynthesisUtterance(String(text));
      u.lang = s.voiceLang || 'ru-RU';
      u.volume = Math.max(0, Math.min(1, s.voiceVolume != null ? s.voiceVolume : 0.8));
      u.rate = 0.98; u.pitch = 0.95;
      const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
      const ru = voices.find((v) => /ru/i.test(v.lang || '')) || null;
      if (ru) { u.voice = ru; }
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
      return true;
    } catch { return false; }
  }
}
