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
        const reg = await navigator.serviceWorker.register('sw.js', { scope: './' });
        const hadController = !!navigator.serviceWorker.controller;
        let notified = false;
        const watch = (worker) => {
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && hadController && !notified) {
              notified = true;
              toast('Доступна новая версия игры. Перезагрузите страницу.', 'info', 6000);
            }
          });
        };
        reg.addEventListener('updatefound', () => watch(reg.installing));
        if (reg.waiting) watch(reg.waiting);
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
