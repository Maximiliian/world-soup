// PWA: регистрация service worker (в собранной версии), установка приложения и подсказки для iOS/Android.
import { $, h, openModal, toast } from './dom.js';

function isStandalone() {
  try {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  } catch { return false; }
}

function isIOS() {
  const ua = navigator.userAgent || '';
  const touchMac = (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return /iPad|iPhone|iPod/i.test(ua) || touchMac;
}

function isAndroid() {
  return /Android/i.test(navigator.userAgent || '');
}

function installHelpBody() {
  const wrap = h('div', { class: 'pwa-help' });
  if (isIOS()) {
    wrap.append(
      h('p', { style: { margin: 0 }, text: 'На iPhone и iPad приложение устанавливается вручную из Safari:' }),
      h('ol', {},
        h('li', { text: 'Нажмите «Поделиться» (значок квадрата со стрелкой).' }),
        h('li', { text: 'Выберите «На экран „Домой“».' }),
        h('li', { text: 'Нажмите «Добавить» — значок игры появится на экране, как у обычного приложения.' }),
      ),
      h('p', { class: 'small muted', style: { margin: 0 }, text: 'После первого открытия игра работает без интернета. Сохранения хранятся в браузере на этом устройстве — делайте экспорт важных партий.' }),
    );
  } else {
    wrap.append(
      h('p', { style: { margin: 0 }, text: isAndroid()
        ? 'Откройте меню браузера (⋮) и выберите «Установить приложение» или «Добавить на главный экран».'
        : 'Нажмите значок установки в адресной строке браузера или выберите в его меню «Установить приложение».' }),
      h('p', { class: 'small muted', style: { margin: 0 }, text: 'Установленная игра запускается с домашнего экрана без адресной строки и работает без интернета. Сохранения хранятся на устройстве — делайте экспорт важных партий.' }),
    );
  }
  return wrap;
}

export function setupPwa() {
  const buildMeta = document.querySelector('meta[name="app-build"]');
  const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  let deferredPrompt = null;

  function updateInstallBtn() {
    const b = document.getElementById('btn-install-app');
    if (b) b.classList.toggle('hidden', isStandalone());
  }

  async function onInstallClick() {
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
      } catch { /* ignore */ }
      deferredPrompt = null;
      updateInstallBtn();
      return;
    }
    openModal({
      title: 'Установить игру на устройство',
      body: installHelpBody(),
      narrow: true,
      buttons: [{ label: 'Понятно', class: 'btn-primary' }],
    });
  }

  function ensureInstallBtn() {
    const slot = $('#menu-install-slot') || $('.menu-head');
    if (!slot || document.getElementById('btn-install-app')) return;
    const btn = h('button', {
      id: 'btn-install-app', class: 'btn btn-sm', type: 'button', text: 'Установить приложение',
      title: 'Установить игру как приложение — запускается с домашнего экрана и работает офлайн',
    });
    btn.addEventListener('click', onInstallClick);
    slot.appendChild(btn);
    updateInstallBtn();
  }
  ensureInstallBtn();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    updateInstallBtn();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    toast('Приложение установлено на устройство.', 'ok');
    updateInstallBtn();
  });

  // Регистрация service worker только в собранной версии (dist/), где есть sw.js и метка app-build.
  if (buildMeta && 'serviceWorker' in navigator && secure) {
    const startRegister = async () => {
      try {
        // updateViaCache: 'none' — при проверке обновления sw.js всегда берётся из сети.
        const reg = await navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' });
        const pageBuild = buildMeta.content || '';
        let reloading = false;
        let updateReady = false;   // новый SW активирован и забрал страницу — нужна перезагрузка
        let hinted = false;
        // Перезагрузку откладываем, пока открыт диалог или идёт партия: автосохранение
        // пишется с задержкой, а после перезагрузки игрок попадёт в меню («Продолжить»).
        // В меню showMenu() сам вызывает flushAutosave(), затем перезагружаемся.
        const blockReason = () => {
          if (document.querySelector('.modal-backdrop')) return 'modal';
          const g = window.__game;
          const menu = document.getElementById('menu');
          if (g && g.world && menu && menu.classList.contains('hidden')) return 'game';
          return '';
        };
        const hint = (reason) => {
          if (hinted) return;
          hinted = true;
          toast(reason === 'game'
            ? 'Вышла новая версия игры. Она применится, когда вы вернётесь в меню.'
            : 'Вышла новая версия игры. Она применится, когда вы закроете это окно.', 'info', 5000);
        };
        const tryApply = () => {
          if (reloading || !updateReady) return;
          if (document.visibilityState !== 'visible') return;
          const reason = blockReason();
          if (reason) { hint(reason); return; }
          reloading = true;
          location.reload();
        };
        const menuEl = document.getElementById('menu');
        let menuWasHidden = menuEl ? menuEl.classList.contains('hidden') : false;
        const menuObs = new MutationObserver(() => {
          if (!menuEl) return;
          const hidden = menuEl.classList.contains('hidden');
          // Вернулись в меню: дожидаемся записи автосохранения и применяем обновление.
          if (menuWasHidden && !hidden) {
            try { window.__game?.flushAutosave?.(); } catch { /* ignore */ }
            if (updateReady) setTimeout(tryApply, 900);
          }
          menuWasHidden = hidden;
          if (!hidden) tryApply();
        });
        if (menuEl) menuObs.observe(menuEl, { attributes: true, attributeFilter: ['class'] });
        // Закрытие модалки (снимается .modal-backdrop с body) — тоже повод применить обновление.
        const bodyObs = new MutationObserver(() => { if (updateReady && !blockReason()) tryApply(); });
        bodyObs.observe(document.body, { childList: true });
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState !== 'visible') return;
          if (updateReady) { tryApply(); return; }
          evaluateController();
          reg.update().catch(() => {});
        });
        setInterval(() => { if (updateReady) tryApply(); }, 1500);
        // Активный SW сообщает свою VERSION (ответ на GET_VERSION, см. web/sw.js).
        const swVersionOf = (sw) => new Promise((resolve) => {
          if (!sw) { resolve(null); return; }
          try {
            const ch = new MessageChannel();
            const t = setTimeout(() => resolve(null), 1500);
            ch.port1.onmessage = (e) => { clearTimeout(t); resolve(e.data && e.data.version ? String(e.data.version) : null); };
            sw.postMessage('GET_VERSION', [ch.port2]);
          } catch { resolve(null); }
        });
        // Новый SW активировался и забрал страницу. Если его версия совпадает с меткой
        // app-build нашей страницы — всё согласовано, перезагрузка не нужна (первый визит).
        // Если версии разные — старые JS в памяти + новые файлы в кэше несовместимы:
        // перезагружаемся, как только это безопасно (не в диалоге и не посреди партии).
        const evaluateController = async () => {
          if (updateReady || reloading) return;
          const sw = navigator.serviceWorker.controller;
          if (!sw) return;
          const v = await swVersionOf(sw);
          if (v && pageBuild && v === pageBuild) return;
          updateReady = true;
          tryApply();
        };
        navigator.serviceWorker.addEventListener('controllerchange', () => { evaluateController(); });
        // Если новый SW уже ждёт активации (установлен, пока страница была открыта) — он
        // активируется сам (skipWaiting) и вызовет controllerchange; подхватим и этот случай.
        reg.addEventListener('updatefound', () => {
          const w = reg.installing;
          if (!w) return;
          w.addEventListener('statechange', () => {
            // Новый SW установлен при уже работающей странице: просим его активироваться
            // (надёжнее, чем skipWaiting() изнутри install — тот может не сработать).
            if (w.state === 'installed' && navigator.serviceWorker.controller) {
              try { w.postMessage('SKIP_WAITING'); } catch { /* ignore */ }
            }
            if (w.state === 'installed' || w.state === 'activated') evaluateController();
          });
        });
        if (reg.waiting) evaluateController();
        // Периодическая проверка обновлений для долго открытой вкладки (раз в 30 минут).
        setInterval(() => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); }, 30 * 60 * 1000);
      } catch (err) {
        console.warn('Service Worker не зарегистрирован:', err);
      }
    };
    // boot() асинхронный и может завершиться уже после события load — тогда регистрируем сразу
    if (document.readyState === 'complete') startRegister();
    else window.addEventListener('load', startRegister, { once: true });
  }

  window.addEventListener('offline', () => {
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      toast('Нет сети — игра продолжает работать из кэша.', 'info', 3500);
    }
  });
}
