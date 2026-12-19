// Service Worker World Soup (шаблон; при сборке подставляются VERSION и PRECACHE).
// Стратегии:
//  - навигация — network-first с офлайн-фолбэком (ключ кэша единый: './');
//  - статика из precache — cache-first; ревалидация не на каждом запуске, а по version.json:
//    при старте делается один лёгкий запрос version.json, и только если версия сборки изменилась,
//    кэш обновляется в фоне (раньше каждый запуск фоново перекачивал все 30+ файлов и карты);
//  - карты (maps/processed/*) — cache-first и НЕ ревалидируются (иммутабельны в пределах сборки).
const VERSION = '__BUILD_VERSION__';
const PRECACHE = __PRECACHE_LIST__;
const PRECACHE_SET = new Set(PRECACHE);
const CACHE = 'de-' + VERSION;
const NAV_KEY = './';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(PRECACHE.map(async (u) => {
      try { await cache.add(new Request(u, { cache: 'reload' })); } catch (err) { /* не роняем установку из-за одного файла */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('de-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
  if (event.data === 'REVALIDATE') event.waitUntil(revalidateAll());
});

// Фоновая ревалидация precache-файлов (только при смене версии сборки).
let _revalidating = null;
function revalidateAll() {
  if (_revalidating) return _revalidating;
  _revalidating = (async () => {
    try {
      const cache = await caches.open(CACHE);
      await Promise.all(PRECACHE.map(async (u) => {
        try {
          const res = await fetch(new Request(u, { cache: 'no-cache' }));
          if (res && res.ok) await cache.put(u, res.clone());
        } catch (err) { /* офлайн — остаёмся на кэше */ }
      }));
    } finally { _revalidating = null; }
  })();
  return _revalidating;
}

// Один лёгкий запрос version.json за время жизни SW: если версия на сервере новее нашей — обновляем кэш.
let _versionCheckedAt = 0;
async function checkVersion() {
  const now = Date.now();
  if (now - _versionCheckedAt < 30 * 60 * 1000) return;
  _versionCheckedAt = now;
  try {
    const res = await fetch('version.json', { cache: 'no-store' });
    if (!res || !res.ok) return;
    const info = await res.json();
    if (info && info.version && info.version !== VERSION) await revalidateAll();
  } catch (err) { /* офлайн */ }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // version.json и sw.js всегда из сети (иначе не узнаем о новой версии)
  if (url.pathname.endsWith('/version.json') || url.pathname.endsWith('/sw.js')) return;

  if (req.mode === 'navigate') {
    event.waitUntil(checkVersion());
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          const cache = await caches.open(CACHE);
          cache.put(NAV_KEY, res.clone()).catch(() => {});
        }
        return res;
      } catch (err) {
        const cache = await caches.open(CACHE);
        const cached = (await cache.match(NAV_KEY)) || (await cache.match('index.html')) || (await cache.match('./'));
        return cached || Response.error();
      }
    })());
    return;
  }

  // maps/processed/*: cache-first без фоновой перекачки (крупные и неизменные в рамках версии)
  const path = url.pathname;
  if (path.includes('/maps/processed/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
        return res;
      } catch (err) {
        return Response.error();
      }
    })());
    return;
  }

  // Статика: cache-first. Фоновая ревалидация — только для файлов вне precache
  // (precache-файлы обновляются пачкой при смене версии через revalidateAll()).
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) {
      if (!PRECACHE_SET.has(url.pathname.replace(/^\//, ''))) {
        event.waitUntil(fetch(req).then((res) => {
          if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
        }).catch(() => {}));
      }
      return cached;
    }
    try {
      const res = await fetch(req);
      if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      return Response.error();
    }
  })());
});
