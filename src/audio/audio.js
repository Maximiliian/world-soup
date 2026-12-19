// Звуковая система на Web Audio API: короткие синтезированные эффекты, без внешних файлов.
// В режиме Free Draw звук рисования не воспроизводится (и не зацикливается).

export class AudioSystem {
  constructor(settings = null) {
    this.settings = settings || { volume: 0.5, master: true, sfx: true };
    this.ctx = null;
    this.masterGain = null;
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

  _applyVolume() {
    if (!this.masterGain || !this.ctx) return;
    const s = this.settings;
    const v = s.master ? Math.max(0, Math.min(1, s.volume ?? 0.5)) : 0;
    try { this.masterGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.01); } catch { /* ignore */ }
  }

  _ready() {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) this._ensureCtx();
    if (!this.ctx) return false;
    const s = this.settings;
    if (!s.master || !s.sfx) return false;
    if (this.ctx.state === 'suspended') { this.ctx.resume().catch(() => {}); }
    return true;
  }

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
    osc.connect(g); g.connect(this.masterGain);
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
    src.connect(filt); filt.connect(g); g.connect(this.masterGain);
    src.start(t0);
  }

  // Звук рисования: с ограничением частоты; в Free Draw отключён (без зацикливания)
  draw(freeDraw = false) {
    if (freeDraw) return;
    const s = this.settings;
    if (!s.master || !s.sfx) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this._lastDrawReset > 1000) { this._lastDrawReset = now; this._drawCount = 0; }
    if (now - this._lastDraw < 85) return;
    if (this._drawCount >= 9) return; // не более ~9 коротких щелчков в секунду и не дольше 1 с подряд
    this._lastDraw = now;
    this._drawCount++;
    this._noise({ dur: 0.045, gain: 0.05 + Math.random() * 0.03, freq: 420 + Math.random() * 520, q: 2.2 });
  }

  play(name) {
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
  }
}
