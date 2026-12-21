// Задача 16: QA интеграции библиотеки гербов и экрана благодарностей в UI (CDP).
// Запуск: node tools/qa_heraldry.mjs                                         (dev-сервер 127.0.0.1:8123)
//         QA_BASE=http://127.0.0.1:8124/index.html node tools/qa_heraldry.mjs (dist)
import { launchAndOpen } from './cdp_client.mjs';

const BASE = process.env.QA_BASE || (process.env.QA_DIST === '1' ? 'http://127.0.0.1:8124/index.html' : 'http://127.0.0.1:8123/index.html');
let passed = 0, failed = 0;
function ok(cond, name, extra = '') {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra ? ' — ' + String(extra).slice(0, 300) : '')); }
}

const { page, close } = await launchAndOpen({ port: 9351, width: 1440, height: 900 });
let exitCode = 0;
try {
  console.log('QA гербов: ' + BASE);

  // ---------------------------------------------------------------- preload не блокирует старт:
  // в page-контексте придерживаем fetch к heraldry/index.json, пока игра уже не загрузилась
  // (работает и в dev, и в dist, где ответ может отдавать service worker).
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: [
    '(() => {',
    '  const orig = window.fetch.bind(window);',
    '  window.__qaHeraldry = { held: [], released: false };',
    '  window.fetch = function (url, opts) {',
    '    const u = typeof url === "string" ? url : (url && url.url) || "";',
    '    if (/heraldry\\/index\\.json/.test(u) && !window.__qaHeraldry.released) {',
    '      return new Promise((res, rej) => { window.__qaHeraldry.held.push({ url: u, go: () => orig(url, opts).then(res, rej) }); });',
    '    }',
    '    return orig(url, opts);',
    '  };',
    '})();',
  ].join('\n') });

  await page.navigate(BASE, { waitMs: 200 });
  await page.waitFor('window.__game && window.__game._booted', { timeoutMs: 20000, label: 'boot (index.json ещё придерживается)' });
  ok(true, 'старт не ждёт загрузки библиотеки гербов (boot прошёл при придержанном index.json)');
  const pre = await page.eval(`({ held: (window.__qaHeraldry && window.__qaHeraldry.held.length) || 0, ready: typeof window.__game._heraldryReady, thenable: typeof window.__game._heraldryReady?.then === 'function' })`);
  ok(pre.held >= 1, 'preload запросил heraldry/index.json при старте: ' + pre.held, JSON.stringify(pre));
  ok(pre.thenable, '_heraldryReady — промис предзагрузки', JSON.stringify(pre));
  // отпускаем придержанный запрос
  const idxLen = await page.eval(`(async () => {
    const q = window.__qaHeraldry; q.released = true;
    for (const h of q.held) h.go();
    const arr = await window.__game._heraldryReady;
    const m = await import('./src/ui/heraldryLibrary.js');
    return { arr: arr && arr.length, cached: (m.getHeraldryIndex() || []).length };
  })()`);
  ok(idxLen.arr === 227 && idxLen.cached === 227, 'индекс библиотеки гербов загрузился: 227 записей', JSON.stringify(idxLen));
  page.clearErrors();
  await page.sleep(200);

  // ---------------------------------------------------------------- старт партии на Europe, нация в регионе с библиотечным гербом
  const vitemClicked = await page.eval(`(() => {
    const vs = [...document.querySelectorAll('#map-list .vitem')];
    const v = vs.find(x => /Europe/i.test(x.textContent));
    if (v) { v.click(); return v.textContent.slice(0, 40); }
    return null;
  })()`);
  ok(!!vitemClicked, 'в меню найдена карта Europe: ' + vitemClicked);
  await page.waitFor('window.__game.world && document.querySelectorAll("#modal-root .modal-backdrop").length > 0', { timeoutMs: 15000, label: 'first nation dialog' });
  await page.sleep(250);
  await page.setInput('#modal-root .modal-backdrop input[type=text]', 'Рим');
  const started = await page.eval(`(() => {
    const b = [...document.querySelectorAll('#modal-root .modal-backdrop .modal-foot .btn')].find(x => /Начать игру/.test(x.textContent));
    if (b) { b.click(); return true; }
    return false;
  })()`);
  ok(started, 'окно первой нации: нажата «Начать игру»');
  await page.waitFor('window.__game.world && document.querySelector("#modal-root .modal-backdrop") === null', { timeoutMs: 15000, label: 'modal closed' });
  await page.sleep(300);

  // Рисуем территорию в клетке региона, чья культура есть в библиотеке гербов.
  const libCulture = await page.eval(`(async () => {
    const g = window.__game, w = g.world;
    const LN = await import('./src/core/leaderNames.js');
    const HL = await import('./src/ui/heraldryLibrary.js');
    const n = w.nations[w.selectedNationId];
    if (!n) return { err: 'no nation' };
    if (!w.settings.mechanics) w.settings.mechanics = {};
    // Нация должна быть оседлой и с династиями, как в обычной партии.
    n.isTribe = false;
    const cultures = new Set((HL.getHeraldryIndex() || []).map(r => r.culture));
    await LN.ensureRegionalNames(w);
    let target = null;
    for (let i = 0; i < w.biomes.length; i++) {
      if (!w.biomes[i] || w.owner[i] !== 0) continue;
      const h = LN.regionForCellIndex(w, i);
      if (h && h.culture && cultures.has(h.culture)) {
        const gy = (i / w.gridW) | 0, gx = i - gy * w.gridW;
        if (gx > 6 && gy > 6 && gx < w.gridW - 6 && gy < w.gridH - 6) { target = { i, culture: h.culture, regionId: h.regionId, x: w.cellCenter(i).x, y: w.cellCenter(i).y }; break; }
      }
    }
    if (!target) return { err: 'no cell with library culture on europe' };
    // несколько штрихов вокруг целевой клетки, чтобы нация точно получила территорию в этом регионе
    for (let k = 0; k < 3; k++) { w.startStroke(target.x + (k - 1) * 10, target.y, 16, {}); w.endStroke(); }
    g.onWorldChanged({ borders: true, labels: true });
    g.refreshUI();
    return { target, nation: { id: n.id, name: n.name, area: n.area, leader: n.leader && n.leader.name, regionId: n.leader && n.leader.regionId, culture: n.leader && n.leader.culture, natRegion: n.regionId } };
  })()`);
  ok(!libCulture.err && libCulture.nation && libCulture.nation.area > 0, 'нация с территорией в регионе библиотечной культуры: ' + JSON.stringify(libCulture).slice(0, 300), JSON.stringify(libCulture));

  const nid = libCulture.nation.id;

  // ---------------------------------------------------------------- инспектор: библиотечный герб
  const insp = await page.eval(`(async () => {
    const g = window.__game, w = g.world, n = w.nations[${nid}];
    g.inspector = { kind: 'nation', id: n.id };
    g._inspExpanded = true; if (g.mobile) g.mobile.active = false;
    g.refreshUI();
    const H = await import('./src/ui/heraldry.js');
    const info = H.coatOfArmsInfo(n, w);
    const card = document.querySelector('#inspector .heraldry-card');
    const img = card && card.querySelector('img.heraldry-img');
    const span = card && card.querySelector('.heraldry');
    const sub = card && card.querySelector('.heraldry-sub');
    return {
      source: info.source, info, hasImg: !!img, src: img ? img.getAttribute('src') : null,
      naturalWidth: img ? img.naturalWidth : 0, complete: img ? img.complete : false,
      spanTitle: span ? span.title : '', sub: sub ? sub.textContent : '', motto: (card && card.querySelector('.heraldry-motto') || {}).textContent || '',
      leader: { regionId: n.leader.regionId || null, culture: n.leader.culture || null }, regionId: n.regionId || null,
    };
  })()`);
  await page.waitFor(`(() => { const img = document.querySelector('#inspector .heraldry-card img.heraldry-img'); return !!img && img.complete && img.naturalWidth > 0; })()`, { timeoutMs: 10000, label: 'heraldry image loaded' }).catch(() => null);
  const inspImg = await page.eval(`(() => { const img = document.querySelector('#inspector .heraldry-card img.heraldry-img'); return img ? { src: img.getAttribute('src'), naturalWidth: img.naturalWidth, complete: img.complete } : null; })()`);
  ok(insp.source === 'library', 'инспектор: герб нации библиотечный (source=library)', JSON.stringify({ source: insp.source, leader: insp.leader, regionId: insp.regionId, info: insp.info }));
  ok(!!inspImg && /^assets\/heraldry\/[a-z0-9_]+\/[a-z0-9_-]+\.svg$/i.test(inspImg.src || ''), 'инспектор: <img> герба с путём assets/heraldry/…: ' + (inspImg && inspImg.src));
  ok(!!inspImg && inspImg.complete && inspImg.naturalWidth > 0, 'инспектор: img герба загрузился (naturalWidth > 0): ' + (inspImg && inspImg.naturalWidth), JSON.stringify(inspImg));
  ok(insp.source === 'library' && !!insp.info.title && !!insp.info.author && !!insp.info.license && insp.spanTitle.includes(insp.info.author) && insp.spanTitle.includes(insp.info.license), 'инспектор: title герба содержит автора и лицензию: ' + insp.spanTitle, JSON.stringify(insp.info));
  ok(!!insp.sub && insp.sub.includes(insp.info.author) && insp.sub.includes(insp.info.license) && insp.sub.includes(insp.info.title), 'инспектор: подпись герба — название, автор, лицензия: ' + insp.sub);
  ok(!/ · гладкое поле| · узорное поле/.test(insp.sub || ''), 'инспектор: для библиотечного герба нет процедурной подписи эмблемы', insp.sub);

  // ---------------------------------------------------------------- список наций: гербы-картинки
  const listRes = await page.eval(`(async () => {
    const g = window.__game;
    const P = await import('./src/ui/panels.js');
    P.openListsModal(g);
    await new Promise(r => setTimeout(r, 120));
    const items = [...document.querySelectorAll('#modal-root .vitem')];
    const res = { count: items.length, imgs: items.filter(it => it.querySelector('img.heraldry-img')).length, svgs: items.filter(it => it.querySelector('.heraldry-svg')).length };
    return res;
  })()`);
  // Список наций может называться иначе — не валим тест, если окно не открылось через openNationsList.
  ok(listRes.count > 0 && listRes.imgs >= 1 && listRes.svgs === 0, 'список наций: у нации с библиотечным гербом <img> (assets/heraldry), процедурных SVG нет', JSON.stringify(listRes));
  await page.eval(`(() => { document.querySelectorAll('#modal-root .modal-backdrop .modal-head button').forEach(b => b.click()); return true; })()`);
  await page.sleep(120);

  // ---------------------------------------------------------------- племя и нация без культуры → процедурный SVG
  const procRes = await page.eval(`(async () => {
    const H = await import('./src/ui/heraldry.js');
    const g = window.__game, w = g.world, n = w.nations[${nid}];
    const wasTribe = !!n.isTribe;
    n.isTribe = true; // племя библиотеку не использует
    g.refreshUI();
    const card = document.querySelector('#inspector .heraldry-card');
    const tribe = { img: !!card.querySelector('img.heraldry-img'), svg: !!card.querySelector('.heraldry svg'), sub: (card.querySelector('.heraldry-sub') || {}).textContent || '', source: card.dataset.heraldrySource };
    n.isTribe = wasTribe; g.refreshUI();
    // Нация без культуры на карте без реестра — процедурный герб.
    const fakeWorld = { mapId: 'no_such_map_xyz', turnNumber: 1, nations: {}, origins: {}, faiths: {} };
    const fakeNation = { id: 999, name: 'Без культуры', color: '#7a8f5a', leader: { name: 'Тест', traits: ['peaceful'] } };
    const info = H.coatOfArmsInfo(fakeNation, fakeWorld);
    const el = H.coatOfArmsEl(fakeNation, fakeWorld, { size: 40 });
    const html = el ? el.outerHTML : '';
    // И нация с культурой, но при пустом индексе — тоже процедурный.
    return { tribe, info, htmlHasSvg: /<svg/i.test(html), htmlHasImg: /<img/i.test(html), infoKeys: Object.keys(info) };
  })()`);
  ok(procRes.tribe.source === 'procedural' && procRes.tribe.svg && !procRes.tribe.img && /гладкое поле|узорное поле/.test(procRes.tribe.sub), 'инспектор: племя → процедурный SVG с подписью эмблемы', JSON.stringify(procRes.tribe));
  ok(procRes.info.source === 'procedural' && procRes.htmlHasSvg && !procRes.htmlHasImg, 'нация без культуры/карта без реестра → процедурный SVG', JSON.stringify(procRes.info));

  // ---------------------------------------------------------------- кнопка «О игре и благодарности» в настройках
  const setRes = await page.eval(`(async () => {
    const P = await import('./src/ui/panels.js');
    P.openSettingsModal(window.__game);
    await new Promise(r => setTimeout(r, 150));
    const m = [...document.querySelectorAll('#modal-root .modal-backdrop')].pop();
    const tab = m && m.querySelector('.settings-tabs .tab[data-tab="ui"]');
    if (tab) tab.click();
    await new Promise(r => setTimeout(r, 120));
    const btns = [...m.querySelectorAll('button')].map(b => b.textContent);
    const btn = [...m.querySelectorAll('button')].find(b => b.textContent.includes('О игре и благодарности'));
    const has = !!btn;
    if (btn) btn.click();
    return { has, btns: btns.filter(t => /Горячие|Книга|Что нового|благодар/.test(t)) };
  })()`);
  ok(setRes.has, 'настройки: кнопка «О игре и благодарности» есть рядом с «Горячие клавиши»/«Книга правил»', JSON.stringify(setRes.btns));
  const creditsModalSel = `[...document.querySelectorAll('#modal-root .modal-backdrop')].find(m => /О игре и благодарности/.test(m.querySelector('.modal-head h2')?.textContent || ''))`;
  await page.waitFor(`(() => !!(${creditsModalSel}))()`, { timeoutMs: 8000, label: 'credits modal (settings)' });
  ok(true, 'настройки: кнопка открывает модалку «💛 О игре и благодарности»');
  await page.waitFor(`(() => { const m = ${creditsModalSel}; return !!m && m.querySelectorAll('.credits-row').length >= 227; })()`, { timeoutMs: 8000, label: 'credits rows 227' }).catch(() => null);
  const credits1 = await page.eval(`(() => {
    const m = ${creditsModalSel};
    const rows = m.querySelectorAll('.credits-row');
    const links = m.querySelectorAll('.credits-row a.credits-link[href]');
    const groups = [...m.querySelectorAll('details.credits-group')].map(d => ({ g: d.dataset.group, n: d.querySelectorAll('.credits-row').length }));
    return { rows: rows.length, links: links.length, groups, intro: (m.querySelector('.credits-intro') || {}).textContent || '', first: rows[0] ? rows[0].textContent.slice(0, 90) : '' };
  })()`);
  ok(credits1.rows === 227, 'благодарности: 227 записей', JSON.stringify(credits1.rows));
  ok(credits1.links >= 200, 'благодарности: ссылки на источники есть: ' + credits1.links);
  ok(/227/.test(credits1.intro), 'благодарности: вступление с числом записей', credits1.intro.slice(0, 80));

  // поиск в благодарностях
  const searchRes = await page.eval(`(async () => {
    const m = ${creditsModalSel};
    const inp = m.querySelector('input.credits-search');
    const cnt = () => m.querySelectorAll('.credits-row').length;
    const fire = (v) => { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); return cnt(); };
    const all = cnt();
    const wikimedia = fire('Wikimedia');
    const sa = fire('CC BY-SA');
    const none = fire('щщщъъыыьнеее');
    const restored = fire('');
    return { all, wikimedia, sa, none, restored, emptyMsg: (m.querySelector('.credits-results .empty-list') || {}).textContent || '' };
  })()`);
  ok(searchRes.wikimedia > 0 && searchRes.wikimedia < searchRes.all, 'поиск «Wikimedia»: ' + searchRes.wikimedia + ' из ' + searchRes.all, JSON.stringify(searchRes));
  ok(searchRes.sa > 0 && searchRes.sa < searchRes.all, 'поиск по группе лицензий «CC BY-SA»: ' + searchRes.sa, JSON.stringify(searchRes));
  ok(searchRes.none === 0 && searchRes.restored === searchRes.all, 'поиск без совпадений и сброс поиска работают', JSON.stringify(searchRes));
  // Закрываем модалку благодарностей и окно настроек.
  await page.eval(`(() => { for (let k = 0; k < 4; k++) { const b = [...document.querySelectorAll('#modal-root .modal-backdrop .modal-head button')].pop(); if (b) b.click(); } return true; })()`);
  await page.sleep(200);

  // ---------------------------------------------------------------- книга правил: кнопка рядом с «Горячие клавиши»
  const rulesRes = await page.eval(`(async () => {
    const R = await import('./src/ui/rules.js');
    R.openRulesModal();
    return true;
  })()`);
  await page.sleep(200);
  const rulesBtns = await page.eval(`(() => [...document.querySelectorAll('#modal-root .modal-backdrop .modal-foot .btn')].map(b => b.textContent))()`);
  ok(rulesBtns.some(t => /Горячие клавиши/.test(t)) && rulesBtns.some(t => /О игре и благодарности/.test(t)), 'книга правил: кнопка «О игре и благодарности» рядом с «Горячие клавиши»', JSON.stringify(rulesBtns));
  await page.eval(`(() => { const b = [...document.querySelectorAll('#modal-root .modal-foot .btn')].find(x => /О игре и благодарности/.test(x.textContent)); if (b) b.click(); return !!b; })()`);
  await page.sleep(250);
  await page.waitFor(`(() => { const ms = [...document.querySelectorAll('#modal-root .modal-backdrop')]; return ms.some(m => /О игре и благодарности/.test(m.querySelector('.modal-head h2')?.textContent || '')); })()`, { timeoutMs: 6000, label: 'credits modal (rules)' });
  const credits2Rows = await page.eval(`(() => { const ms = [...document.querySelectorAll('#modal-root .modal-backdrop')]; const m = ms.find(x => /О игре и благодарности/.test(x.querySelector('.modal-head h2')?.textContent || '')); return m ? m.querySelectorAll('.credits-row').length : 0; })()`);
  ok(credits2Rows === 227, 'книга правил: открывает ту же модалку с 227 записями', String(credits2Rows));
  await page.eval(`(() => { for (let k = 0; k < 4; k++) { const b = [...document.querySelectorAll('#modal-root .modal-backdrop .modal-head button')].pop(); if (b) b.click(); } return true; })()`);
  await page.sleep(150);

  // ---------------------------------------------------------------- консоль
  const errs = page.errors.slice();
  ok(errs.length === 0, 'консоль без ошибок', page.formatErrors());
} catch (err) {
  console.error('QA упал:', err && err.stack || err);
  exitCode = 1;
} finally {
  try { await close(); } catch { /* ignore */ }
}
console.log(`\n[qa_heraldry] ${passed} passed, ${failed} failed`);
if (failed || exitCode) process.exit(1);
