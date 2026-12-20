# World Soup

Браузерная стратегия о рисовании границ империй (HTML + CSS + ES-модули, без зависимостей и сборщика). Работает на ПК (мышь/перо/клавиатура) и на телефоне (касания, портрет и ландшафт). Устанавливается на домашний экран как приложение (PWA) и запускается офлайн после первого открытия.

**Играть:** https://world-soup.vercel.app

## Об этом проекте

World Soup — эксперимент и хобби-проект «для своих интересов, чисто для развлечения». Автор над игрой не работает: код и интерфейс ведут AI-агенты (OpenCode) — команда из лидера и работников, которые сами планируют задачи, пишут код, гоняют тесты, коммитят и деплоят на Vercel. Игра не претендует на историческую точность и коммерческую ценность; возможны шероховатости, но всё, что попадает в прод, проходит проверки.

Технически это по-прежнему статический сайт без зависимостей: `index.html`, `styles/main.css`, `src/` (ES-модули), сборка в `dist/` скриптом `tools/build_dist.mjs`, PWA с service worker и офлайн-режимом, деплой на Vercel.

## Запуск локально

Нужен любой статический сервер (ES-модули не работают с `file://`):

```powershell
npm run serve          # http://127.0.0.1:8123 — исходники
npm run build          # собрать dist/ (только нужные файлы, ~11 МБ)
npm run serve:dist     # http://127.0.0.1:8124 — собранная версия с service worker
```

С телефона в той же Wi-Fi сети можно открыть `http://<IP-компьютера>:8123` (для установки PWA и офлайна нужен HTTPS или `localhost` — на телефоне проще проверять на Vercel).

## Проверки

```powershell
npm test                         # логика мира: 701 тест
node tools/qa_mobile.mjs         # телефон: раскладка, жесты, шторка, инспектор, модалки (dev)
npm run build; npm run serve:dist
$env:QA_DIST=1; node tools/qa_mobile.mjs   # + PWA: service worker, офлайн-перезагрузка, офлайн-карта
```

Десктопные наборы (нужен сервер на 8123): `node tools/qa_browser.mjs`, `qa_browser2.mjs`, `qa_browser3.mjs`, `qa_browser4.mjs`.

## Публикация на Vercel

Проект уже настроен: `vercel.json` запускает `node tools/build_dist.mjs` и публикует `dist/`. В `dist/` попадают только `index.html`, `styles/`, `src/`, `maps/processed/`, `icons/`, `manifest.webmanifest`, `sw.js` — тяжёлые исходники карт (`maps/raw`, `maps/derived`) не загружаются.

**Через терминал (после входа в аккаунт):**

```powershell
vercel login     # вход в ваш аккаунт Vercel (браузер/почта)
vercel --prod    # деплой из папки проекта; при первом запуске подтвердите настройки (root — эта папка, build/output уже в vercel.json)
```

**Через сайт Vercel Dashboard:** Add New → Project → Import этой папки/репозитория → Framework Preset: Other, Build Command: `node tools/build_dist.mjs`, Output Directory: `dist` → Deploy.

После деплоя откройте HTTPS-адрес с телефона: в меню появится кнопка «Установить приложение» (на iPhone — Safari → «Поделиться» → «На экран „Домой“»). Сохранения хранятся в браузере устройства; перенос — через «Сохранить» → экспорт/импорт JSON.

## Карта файлов

- `index.html`, `styles/main.css`, `src/` — игра (точка входа `src/main.js`).
- `src/ui/mobile.js` — мобильная оболочка: док, шторка, сворачиваемый инспектор, метрики HUD.
- `src/ui/pwa.js`, `web/sw.js`, `manifest.webmanifest`, `icons/` — PWA и офлайн.
- `tools/build_dist.mjs` — сборка `dist/` с версией и precache-списком.
- `tools/qa_mobile.mjs` — CDP-проверка мобильного сценария (телефон 390×844, touch).
- `PROJECT_PLAN.md` — ТЗ, план и отметки о выполнении.
