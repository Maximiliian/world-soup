// Минимальный клиент Chrome DevTools Protocol для QA-проверок без внешних зависимостей.
// Использует headless Chrome и встроенный в Node (>=22) WebSocket.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

export async function launchChrome({ port = 9333, width = 1440, height = 900, profileDir, gpu = false } = {}) {
  const dir = profileDir || path.join(os.tmpdir(), 'opencode-mapgame-chrome-' + process.pid + '-' + Date.now());
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const gpuArgs = gpu ? ['--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] : ['--disable-gpu'];
  const proc = spawn(CHROME, [
    '--headless=new', ...gpuArgs, '--hide-scrollbars', '--mute-audio',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--force-device-scale-factor=1', `--window-size=${width},${height}`,
    `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, 'about:blank',
  ], { stdio: 'ignore' });
  let target = null;
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      target = list.find(t => t.type === 'page');
      if (target) break;
    } catch { /* ещё не поднялся */ }
    await new Promise(r => setTimeout(r, 100));
  }
  if (!target) { try { proc.kill(); } catch {} throw new Error('Chrome не запустился на порту ' + port); }
  return { proc, dir, port, wsUrl: target.webSocketDebuggerUrl };
}

export class CDPPage {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.errors = [];       // ошибки консоли, исключения, 4xx/5xx, сетевые сбои
    this.console = [];      // все сообщения консоли (кратко)
    this.requests = new Map();
    this._onMessage = this._onMessage.bind(this);
  }

  async open() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = (e) => reject(new Error('WebSocket error: ' + (e && e.message ? e.message : 'connect failed')));
    });
    this.ws.onmessage = this._onMessage;
    await this.send('Runtime.enable');
    await this.send('Page.enable');
    await this.send('Log.enable');
    await this.send('Network.enable');
    this.on('Runtime.exceptionThrown', (p) => {
      const d = p.exceptionDetails || {};
      const desc = (d.exception && (d.exception.description || d.exception.value)) || d.text || 'Unknown exception';
      this._pushError('exception', String(desc).split('\n').slice(0, 4).join(' | '));
    });
    this.on('Runtime.consoleAPICalled', (p) => {
      const txt = (p.args || []).map(a => a.value !== undefined ? String(a.value) : (a.description || a.type || '')).join(' ');
      this.console.push({ type: p.type, text: txt });
      if (p.type === 'error') this._pushError('console.error', txt);
      else if (p.type === 'warning') this.console.push({ type: 'warning-dup', text: '' });
    });
    this.on('Log.entryAdded', (p) => {
      const e = p.entry || {};
      if (e.level === 'error') this._pushError('log.' + (e.source || 'browser'), `${e.text} ${e.url || ''}`.trim());
      else if (e.level === 'warning') this.console.push({ type: 'warning', text: `${e.source}: ${e.text}` });
    });
    this.on('Network.responseReceived', (p) => {
      if (p.response && p.response.status >= 400) this._pushError('http ' + p.response.status, p.response.url);
    });
    this.on('Network.loadingFailed', (p) => {
      if (p.type === 'Image' || p.type === 'Font') return; // не критично
      this._pushError('network', `${p.errorText || 'failed'} ${p.type || ''}`);
    });
    return this;
  }

  _pushError(kind, text) {
    // не засоряем повторами
    if (this.errors.some(e => e.kind === kind && e.text === text)) return;
    this.errors.push({ kind, text, at: Date.now() });
  }

  _onMessage(ev) {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.id) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message + ' ' + JSON.stringify(msg.error.data || '')));
      else p.resolve(msg.result);
    } else if (msg.method) {
      const list = this.handlers.get(msg.method);
      if (list) for (const h of list) { try { h(msg.params); } catch (e) { console.error('handler error', msg.method, e); } }
    }
  }

  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(handler);
  }

  once(method, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const h = (params) => {
        clearTimeout(timer);
        const list = this.handlers.get(method);
        list.splice(list.indexOf(h), 1);
        resolve(params);
      };
      const timer = setTimeout(() => {
        const list = this.handlers.get(method) || [];
        const i = list.indexOf(h); if (i >= 0) list.splice(i, 1);
        reject(new Error('timeout waiting for ' + method));
      }, timeoutMs);
      this.on(method, h);
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this.ws.send(JSON.stringify({ id, method, params })); }
      catch (e) { this.pending.delete(id); reject(e); }
    });
  }

  sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  async navigate(url, { waitMs = 400 } = {}) {
    const loaded = this.once('Page.loadEventFired', 20000).catch(() => null);
    await this.send('Page.navigate', { url });
    await loaded;
    if (waitMs) await this.sleep(waitMs);
  }

  async eval(expression, { awaitPromise = true } = {}) {
    const r = await this.send('Runtime.evaluate', {
      expression, awaitPromise, returnByValue: true, userGesture: true,
    });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error('Eval error: ' + ((d.exception && d.exception.description) || d.text) + '\n  in: ' + expression.slice(0, 200));
    }
    return r.result ? r.result.value : undefined;
  }

  async waitFor(expression, { timeoutMs = 10000, interval = 100, label } = {}) {
    const start = Date.now();
    let lastErr = null;
    while (Date.now() - start < timeoutMs) {
      try {
        const v = await this.eval(`(() => { try { return !!(${expression}); } catch (e) { return false; } })()`);
        if (v) return true;
      } catch (e) { lastErr = e; }
      await this.sleep(interval);
    }
    throw new Error('waitFor timeout: ' + (label || expression) + (lastErr ? ' (' + lastErr.message + ')' : ''));
  }

  async screenshot(file, { fullPage = false } = {}) {
    const params = { format: 'png', fromSurface: true };
    if (fullPage) params.captureBeyondViewport = true;
    const r = await this.send('Page.captureScreenshot', params);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }

  async mouseMove(x, y, buttons = 0, modifiers = 0) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons, modifiers, pointerType: 'mouse' });
  }
  async mouseDown(x, y, { button = 'left', clickCount = 1, modifiers = 0 } = {}) {
    const b = button === 'right' ? 2 : button === 'middle' ? 4 : 1;
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, buttons: b, clickCount, modifiers, pointerType: 'mouse' });
  }
  async mouseUp(x, y, { button = 'left', clickCount = 1, modifiers = 0 } = {}) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, buttons: 0, clickCount, modifiers, pointerType: 'mouse' });
  }
  async click(x, y, opts = {}) {
    await this.mouseMove(x, y, 0, opts.modifiers || 0);
    await this.mouseDown(x, y, opts);
    await this.mouseUp(x, y, opts);
  }
  async drag(points, { button = 'left', stepDelay = 12, modifiers = 0 } = {}) {
    // points: [[x,y], ...]
    await this.mouseMove(points[0][0], points[0][1], 0, modifiers);
    await this.mouseDown(points[0][0], points[0][1], { button, modifiers });
    for (let i = 1; i < points.length; i++) {
      await this.mouseMove(points[i][0], points[i][1], button === 'left' ? 1 : 2, modifiers);
      if (stepDelay) await this.sleep(stepDelay);
    }
    const last = points[points.length - 1];
    await this.mouseUp(last[0], last[1], { button, modifiers });
  }
  async wheel(x, y, deltaY, modifiers = 0) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY, modifiers, pointerType: 'mouse' });
  }
  async key(key, { code, keyCode, modifiers = 0, text } = {}) {
    // modifiers: Alt=1, Ctrl=2, Meta=4, Shift=8
    const vk = keyCode || (key.length === 1 ? key.toUpperCase().charCodeAt(0) : ({ Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, ' ': 32 }[key] || 0));
    const c = code || (key.length === 1 ? (/[a-z]/i.test(key) ? 'Key' + key.toUpperCase() : /[0-9]/.test(key) ? 'Digit' + key : key) : key);
    const down = { type: text ? 'keyDown' : 'rawKeyDown', key, code: c, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers };
    if (text) down.text = text;
    await this.send('Input.dispatchKeyEvent', down);
    if (text && text.length === 1 && key.length === 1) { /* text уже передан в keyDown */ }
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: c, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers });
  }

  // Прямоугольник элемента в координатах вьюпорта (или null)
  async rect(sel) {
    return await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return null; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return null; return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; })()`);
  }

  // Клик по элементу настоящей мышью (проверяет перекрытия). Возвращает true/false.
  async clickSel(sel, opts = {}) {
    const r = await this.rect(sel);
    if (!r) throw new Error('clickSel: элемент не найден или невидим: ' + sel);
    const x = r.x + r.w * (opts.fx !== undefined ? opts.fx : 0.5);
    const y = r.y + r.h * (opts.fy !== undefined ? opts.fy : 0.5);
    await this.click(x, y, opts);
    await this.sleep(opts.waitMs !== undefined ? opts.waitMs : 80);
    return true;
  }

  async setInput(sel, value) {
    await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('no input ${sel.replace(/'/g, '')}'); el.focus(); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  }

  clearErrors() { this.errors = []; }
  formatErrors() {
    if (!this.errors.length) return 'нет ошибок';
    return this.errors.map(e => `[${e.kind}] ${e.text}`).join('\n');
  }

  async close() {
    try { this.ws.close(); } catch {}
  }
}

export async function launchAndOpen(opts = {}) {
  const chrome = await launchChrome(opts);
  const page = new CDPPage(chrome.wsUrl);
  await page.open();
  if (opts.touch) {
    try {
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await page.send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
    } catch (e) { console.error('touch emulation failed', e && e.message); }
  }
  const close = async () => {
    try { await page.close(); } catch {}
    try { chrome.proc.kill(); } catch {}
    await new Promise(r => setTimeout(r, 300));
    try { fs.rmSync(chrome.dir, { recursive: true, force: true }); } catch {}
  };
  return { chrome, page, close };
}
