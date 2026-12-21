// Service Worker World Soup (шаблон; при сборке подставляются VERSION и PRECACHE).
// Главный принцип — СНАПШОТ ВЕРСИИ: каждый SW владеет только своим кэшем `de-<VERSION>`,
// в котором лежит ровно одна сборка (index.html + JS + CSS + иконки + index.json карт).
//
//  - install: скачивает весь precache заново (cache: 'reload') в НОВЫЙ кэш и проверяет,
//    что index.html в кэше — именно наша сборка (meta app-build === VERSION) и критические
//    файлы на месте. Если сервер отдал другую сборку (деплой в процессе) или чего-то не хватает —
//    установка ПАДАЕТ: старый SW продолжает отдавать старую согласованную версию, браузер
//    повторит установку позже. Смешанный кэш (новый HTML + старые JS/CSS) невозможен.
//  - activate: удаляет кэши других версий и забирает открытые страницы (clients.claim).
//  - навигация: cache-first из СВОЕГО кэша (NAV_KEY './') — HTML всегда той же версии, что и
//    статика, которую отдаёт этот SW. Новую версию пользователь получает вместе с новым SW
//    (страница сама сообщает о новой версии и перезагружается — см. src/ui/pwa.js).
//    Сеть используется только если своей оболочки в кэше ещё нет; чужой HTML (с другой
//    меткой app-build) в кэш не кладётся.
//  - статика: cache-first без фоновой перекачки (precache-файлы неизменны в пределах версии).
//  - maps/processed/*: cache-first, кэшируются по мере скачивания (крупные, неизменны в версии).
//  - version.json и sw.js всегда идут в сеть.
const VERSION = '__BUILD_VERSION__';
const PRECACHE = __PRECACHE_LIST__;
const CACHE = 'de-' + VERSION;
const NAV_KEY = './';
const BUILD_MARK = 'name="app-build" content="' + VERSION + '"';
const REQUIRED = ['index.html', 'styles/main.css', 'src/main.js', 'manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // 1) Все файлы precache — заново из сети (в собственный кэш новой версии).
    const results = await Promise.all(PRECACHE.map(async (u) => {
      try {
        const res = await fetch(new Request(u, { cache: 'reload' }));
        if (!res || !res.ok) return { u, ok: false };
        // Не кэшируем HTML чужой сборки под видом своей версии.
        if (u === 'index.html' || u === './') {
          const text = await res.clone().text();
          if (!text.includes(BUILD_MARK)) return { u, ok: false };
          await cache.put(u, new Response(text, { status: 200, headers: res.headers }));
          return { u, ok: true };
        }
        await cache.put(u, res);
        return { u, ok: true };
      } catch (err) { return { u, ok: false }; }
    }));
    const failed = results.filter((r) => !r.ok);
    const requiredMissing = REQUIRED.filter((r) => !results.some((x) => x.u === r && x.ok));
    if (failed.length || requiredMissing.length) {
      // Установка не завершена: удаляем недособранный кэш и оставляем старую версию.
      try { await caches.delete(CACHE); } catch (e) { /* ignore */ }
      throw new Error('precache failed: ' + (requiredMissing.join(',') || failed.map((f) => f.u).slice(0, 5).join(',')));
    }
    // 2) Канонический ключ навигации — своя оболочка (index.html) этого снапшота.
    const idx = await cache.match('index.html');
    if (idx) await cache.put(new Request(NAV_KEY), new Response(await idx.text(), { status: 200, headers: idx.headers }));
  })());
  // Активацию инициирует страница сообщением SKIP_WAITING, когда видит, что новый SW
  // установлен при уже работающей странице (см. src/ui/pwa.js). Внутри install skipWaiting()
  // ненадёжен: воркер может остаться в состоянии waiting. Первая установка (без активного
  // клиента) активируется сама, как только клиентов нет.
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
  if (event.data === 'GET_VERSION') {
    const reply = { type: 'VERSION', version: VERSION };
    if (event.ports && event.ports[0]) event.ports[0].postMessage(reply);
    else if (event.source) event.source.postMessage(reply);
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // version.json и sw.js всегда из сети (иначе не узнаем о новой версии)
  if (url.pathname.endsWith('/version.json') || url.pathname.endsWith('/sw.js')) return;

  // Навигация: отдаём свою оболочку из версионного кэша (согласована со статикой этого SW).
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(NAV_KEY);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.includes('text/html')) {
          try {
            const text = await res.clone().text();
            if (text.includes(BUILD_MARK)) {
              await cache.put(new Request(NAV_KEY), new Response(text, { status: 200, headers: res.headers }));
            }
          } catch (err) { /* не смогли проверить — просто отдаём ответ */ }
        }
        return res;
      } catch (err) {
        const fallback = (await cache.match('index.html')) || (await cache.match('./'));
        return fallback || Response.error();
      }
    })());
    return;
  }

  // maps/processed/*: cache-first (крупные, в пределах версии неизменны)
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

  // Статика (включая SVG гербов assets/heraldry/* — их нет в precache): cache-first из своего кэша;
  // промах — сеть (и в свой кэш). index.json и credits.json гербов лежат в precache.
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
});
