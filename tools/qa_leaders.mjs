// Задача 14: QA интерфейса, летописи и сохранений правителей в браузере (CDP).
// Запуск: node tools/qa_leaders.mjs            (dev-сервер 127.0.0.1:8123)
//         QA_BASE=http://127.0.0.1:8124/index.html node tools/qa_leaders.mjs   (dist)
import { launchAndOpen } from './cdp_client.mjs';

const BASE = process.env.QA_BASE || (process.env.QA_DIST === '1' ? 'http://127.0.0.1:8124/index.html' : 'http://127.0.0.1:8123/index.html');
let passed = 0, failed = 0;
function ok(cond, name, extra = '') {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (extra ? ' — ' + String(extra).slice(0, 300) : '')); }
}

const { page, close } = await launchAndOpen({ port: 9350, width: 1440, height: 900 });
let exitCode = 0;
try {
  console.log('QA правителей: ' + BASE);
  await page.navigate(BASE, { waitMs: 300 });
  await page.waitFor('window.__game && window.__game._booted', { timeoutMs: 45000, label: 'boot' });
  await page.sleep(300);
  page.clearErrors();

  // ---------------------------------------------------------------- старт партии с региональными именами
  const boot = await page.eval(`(async () => {
    const g = window.__game;
    await g.startMapFromMenu({ id: 'europe', title: 'Europe', isCustom: false }, { skipFirstDialog: true, skipConfirm: true, seed: 7, startClusters: 3 });
    return { mapId: g.world && g.world.mapId, n: g.world ? Object.keys(g.world.nations).length : 0 };
  })()`);
  ok(boot.mapId === 'europe' && boot.n >= 3, 'партия на карте Europe запущена с 3 нациями', JSON.stringify(boot));

  const lead = await page.eval(`(() => {
    const w = window.__game.world;
    const list = Object.values(w.nations).map(n => ({
      id: n.id, name: n.name, area: n.area,
      age: n.leader && n.leader.age, years: n.leader && n.leader.yearsInPower,
      start: n.leader && n.leader.reignStartTurn, regionId: n.leader && n.leader.regionId,
      culture: n.leader && n.leader.culture, natRegion: n.regionId, hasCapital: !!n.capital,
    }));
    return list;
  })()`);
  ok(lead.length >= 3, 'нации созданы: ' + lead.length);
  ok(lead.every(l => Number.isFinite(l.age) && l.age >= 20 && l.age <= 60), 'у всех правителей взрослый возраст: ' + lead.map(l => l.age).join(','));
  ok(lead.every(l => Number.isFinite(l.years) && l.years >= 0), 'у всех правителей есть счётчик лет правления');
  // Региональная идентичность: после появления территории правитель получает регион и культуру своего региона.
  const regRes = await page.eval(`(async () => {
    const m = await import('./src/core/mechanics.js');
    const w = window.__game.world;
    const out = [];
    for (const n of Object.values(w.nations)) {
      m.refreshRegionalIdentity(w, n);
      out.push({ id: n.id, name: n.name, leader: n.leader.name, regionId: n.leader.regionId || null, culture: n.leader.culture || null, natRegion: n.regionId || null, dynasty: n.dynasty && n.dynasty.name || null });
    }
    return out;
  })()`);
  ok(regRes.every(l => l.regionId && l.culture && l.natRegion), 'правители получили регион и культуру по территории: ' + JSON.stringify(regRes.map(l => [l.name, l.leader, l.regionId, l.culture])), JSON.stringify(regRes));

  // ---------------------------------------------------------------- инспектор: возраст, годы, наследник
  const firstId = lead[0].id;
  const insp0 = await page.eval(`(() => {
    const g = window.__game, w = g.world, n = w.nations[${firstId}];
    g.inspector = { kind: 'nation', id: n.id };
    g._inspExpanded = true;
    if (g.mobile) g.mobile.active = false;
    g.refreshUI();
    const root = document.getElementById('inspector');
    const row = (cls) => { const e = root.querySelector('.' + cls); return e ? e.textContent : null; };
    return { text: root.textContent, age: row('insp-age'), years: row('insp-years'), heirRow: row('insp-heir'), leaderAge: n.leader.age, leaderYears: n.leader.yearsInPower };
  })()`);
  ok(/Возраст/.test(insp0.age || '') && insp0.age.includes(String(insp0.leaderAge)), 'инспектор: строка «Возраст» = ' + insp0.leaderAge, insp0.age);
  ok(/Лет у власти/.test(insp0.years || '') && insp0.years.includes(String(insp0.leaderYears)), 'инспектор: строка «Лет у власти» = ' + insp0.leaderYears, insp0.years);
  ok(!insp0.heirRow, 'инспектор: без наследника строки «Наследник» нет');

  const heirRes = await page.eval(`(async () => {
    const m = await import('./src/core/mechanics.js');
    const g = window.__game, w = g.world, n = w.nations[${firstId}];
    const h = m.designateHeir(w, n);
    g.refreshUI();
    const root = document.getElementById('inspector');
    const row = root.querySelector('.insp-heir');
    const note = (w.notices || []).map(x => x.text).filter(t => t.includes('назначает наследника')).pop() || null;
    return { name: h && h.name, age: h && h.age, label: m.heirLabel(n), row: row ? row.textContent : null, note };
  })()`);
  ok(!!heirRes.name && /Наследник/.test(heirRes.row || '') && heirRes.row.includes(heirRes.name), 'инспектор: строка «Наследник» с именем и возрастом', JSON.stringify(heirRes));
  ok(!!heirRes.note && /назначает наследника/.test(heirRes.note), 'уведомление о назначении наследника есть', JSON.stringify(heirRes.note));
  ok(!!heirRes.label && heirRes.row && heirRes.row.includes(heirRes.label), 'инспектор: наследник в формате heirLabel: ' + heirRes.label, heirRes.row);

  // компактный режим тоже показывает возраст/годы/наследника (строки до кнопки «Подробнее»)
  const inspCompact = await page.eval(`(() => {
    const g = window.__game; g._inspExpanded = false; g.refreshUI();
    const root = document.getElementById('inspector');
    return { age: !!root.querySelector('.insp-age'), years: !!root.querySelector('.insp-years'), heir: !!root.querySelector('.insp-heir'), more: !!root.querySelector('.insp-more') };
  })()`);
  ok(inspCompact.age && inspCompact.years && inspCompact.heir && inspCompact.more, 'инспектор: компактный режим показывает возраст/годы/наследника и «Подробнее»', JSON.stringify(inspCompact));

  // ---------------------------------------------------------------- сохранение и загрузка (save/autosave/wsoup)
  const saveRes = await page.eval(`(async () => {
    const s = await import('./src/core/save.js');
    const { World } = await import('./src/core/world.js');
    const g = window.__game, w = g.world;
    const n = w.nations[${firstId}];
    const keys = ['age', 'reignStartTurn', 'yearsInPower', 'regionId', 'culture'];
    const snap = (nn) => ({
      age: nn.leader.age, start: nn.leader.reignStartTurn, years: nn.leader.yearsInPower,
      regionId: nn.leader.regionId || null, culture: nn.leader.culture || null,
      natRegion: nn.regionId || null, leaderName: nn.leader.name,
      heir: nn.heir ? { name: nn.heir.name, age: nn.heir.age, trait: nn.heir.trait || null, dynastyName: nn.heir.dynastyName || null, regionId: nn.heir.regionId || null, culture: nn.heir.culture || null } : null,
      hasAll: keys.every(k => nn.leader[k] !== undefined),
    });
    const a = snap(n);
    const rec = s.makeSaveRecord(w, 'qa');
    const v = s.validateSaveData(JSON.parse(JSON.stringify(rec.data)));
    const w2 = World.fromJSON(v.data, g.settings);
    const b = snap(w2.nations[n.id]);
    const ws = s.makeWsoupFile(w, g.settings);
    const p = s.parseWsoupFile(JSON.parse(JSON.stringify(ws)));
    const w3 = World.fromJSON(p.data, g.settings);
    const c = snap(w3.nations[n.id]);
    const eq = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    return { a, save: eq(a, b), wsoup: p.ok && eq(a, c), aJson: JSON.stringify(a), bJson: JSON.stringify(b), cJson: JSON.stringify(c) };
  })()`);
  ok(saveRes.save, 'save → load сохраняет поля правителя и наследника', saveRes.aJson + ' vs ' + saveRes.bJson);
  ok(saveRes.wsoup, 'wsoup → parse → load сохраняет поля правителя и наследника', saveRes.cJson);

  // автосохранение через IndexedDB и «Продолжить»
  const autoRes = await page.eval(`(async () => {
    const s = await import('./src/core/save.js');
    const g = window.__game, w = g.world, n = w.nations[${firstId}];
    const m = await import('./src/core/mechanics.js');
    for (const nn of Object.values(w.nations)) m.refreshRegionalIdentity(w, nn);
    const before = { age: n.leader.age, years: n.leader.yearsInPower, regionId: n.leader.regionId || null, culture: n.leader.culture || null, natRegion: n.regionId || null, heir: n.heir ? n.heir.name + '|' + n.heir.age + '|' + (n.heir.regionId || '') : null };
    const okAuto = await s.writeAutosave(s.makeAutosaveRecord(w));
    await g.continueAutosave();
    await new Promise(r => setTimeout(r, 150));
    const w2 = g.world;
    const n2 = w2 && w2.nations[${firstId}];
    const after = n2 ? { age: n2.leader.age, years: n2.leader.yearsInPower, regionId: n2.leader.regionId || null, culture: n2.leader.culture || null, natRegion: n2.regionId || null, heir: n2.heir ? n2.heir.name + '|' + n2.heir.age + '|' + (n2.heir.regionId || '') : null } : null;
    return { okAuto, before, after };
  })()`);
  ok(autoRes.okAuto && JSON.stringify(autoRes.before) === JSON.stringify(autoRes.after), 'автосохранение → «Продолжить» сохраняет поля правителя', JSON.stringify(autoRes));

  // ---------------------------------------------------------------- миграция старого сейва
  const migRes = await page.eval(`(async () => {
    const s = await import('./src/core/save.js');
    const { World } = await import('./src/core/world.js');
    const g = window.__game, w = g.world;
    const data = JSON.parse(JSON.stringify(w.toJSON()));
    for (const n of Object.values(data.nations)) {
      delete n.regionId;
      if (n.leader) {
        delete n.leader.age; delete n.leader.reignStartTurn; delete n.leader.yearsInPower;
        delete n.leader.regionId; delete n.leader.culture; delete n.leader.dynastyName;
      }
      if (n.heir) { delete n.heir.age; delete n.heir.regionId; delete n.heir.culture; delete n.heir.dynastyName; }
    }
    delete data.lastLeaderChanges;
    const w3 = World.fromJSON(data, g.settings);
    const before = Object.values(w3.nations).map(n => n.leader && n.leader.regionId ? 1 : 0);
    const ch1 = await s.prepareWorldLeaders(w3);
    const first = Object.values(w3.nations).map(n => ({
      id: n.id, name: n.name, age: n.leader.age, years: n.leader.yearsInPower, start: n.leader.reignStartTurn,
      regionId: n.leader.regionId || null, culture: n.leader.culture || null, natRegion: n.regionId || null,
      heir: n.heir ? { age: n.heir.age, regionId: n.heir.regionId || null } : null,
    }));
    const snap1 = JSON.stringify(w3.toJSON().nations);
    const changed2 = s.migrateWorldLeaders(w3);
    const snap2 = JSON.stringify(w3.toJSON().nations);
    return { before, first, changed2, idempotent: snap1 === snap2 };
  })()`);
  ok(migRes.first.every(l => Number.isFinite(l.age) && l.age >= 20), 'старый сейв: возраст достроен у всех правителей: ' + migRes.first.map(l => l.age).join(','));
  ok(migRes.first.every(l => l.years === 0), 'старый сейв: годы правления достроены');
  ok(migRes.first.every(l => l.regionId && l.culture && l.natRegion), 'старый сейв: регион и культура правителей определены: ' + JSON.stringify(migRes.first.map(l => [l.name, l.regionId, l.culture])), JSON.stringify(migRes.first));
  ok(migRes.first.every(l => !l.heir || Number.isFinite(l.heir.age)), 'старый сейв: возраст наследника достроен');
  ok(migRes.changed2 === 0 && migRes.idempotent, 'миграция идемпотентна (повторный вызов не меняет данные)', JSON.stringify({ c: migRes.changed2, idem: migRes.idempotent }));

  // ---------------------------------------------------------------- смерть, преемник и летопись
  const deathRes = await page.eval(`(async () => {
    const g = window.__game, w = g.world;
    const n = w.nations[${firstId}];
    const oldName = n.leader.name;
    n.leader.age = 130; // выше maxAge — смерть гарантирована
    w.turn.phase = 'done';
    const okFin = w.finishTurn();
    const ch = w.lastLeaderChanges || [];
    const fresh = w.nations[n.id];
    const notices = (w.notices || []).map(x => ({ text: x.text, kind: x.kind }));
    const deathNotice = notices.filter(x => x.text.includes('умер в возрасте')).pop() || null;
    const newNotice = notices.filter(x => x.text.includes('Новый правитель')).pop() || null;
    const heirNotice = (w.chronicle && (w.chronicle.events || []).some(e => /назначает наследника/.test(e.text))) ? { ok: true } : null;
    w.chronicle = w.chronicle || {};
    const events = (w.chronicle.events || []).filter(e => e.type === 'leader');
    const deathEv = events.filter(e => /умер в возрасте/.test(e.text)).pop() || null;
    const heirEv = events.filter(e => /назначает наследника/.test(e.text)).pop() || null;
    return {
      okFin, ch, oldName,
      newName: fresh && fresh.leader && fresh.leader.name,
      newAge: fresh && fresh.leader && fresh.leader.age,
      newYears: fresh && fresh.leader && fresh.leader.yearsInPower,
      deathNotice, newNotice, heirNotice,
      deathEv: deathEv ? { type: deathEv.type, text: deathEv.text, primary: deathEv.primary, refs: deathEv.refs } : null,
      heirEv: heirEv ? { type: heirEv.type, text: heirEv.text, primary: heirEv.primary } : null,
    };
  })()`);
  ok(deathRes.okFin && deathRes.ch.some(c => c.nationId === firstId), 'finishTurn: смерть правителя зафиксирована в lastLeaderChanges', JSON.stringify(deathRes.ch));
  ok(deathRes.newName && deathRes.newName !== deathRes.oldName && Number.isFinite(deathRes.newAge) && deathRes.newAge >= 16 && deathRes.newYears === 0, 'преемник вступил в этом же ходу: ' + deathRes.oldName + ' → ' + deathRes.newName + ' (' + deathRes.newAge + ')');
  ok(deathRes.deathNotice && deathRes.deathNotice.kind === 'warn' && deathRes.newNotice, 'уведомления: смерть (warn) и новый правитель (ok)', JSON.stringify({ d: deathRes.deathNotice, n: deathRes.newNotice }));
  ok(!!deathRes.heirNotice, 'назначение наследника записано в летопись');
  ok(deathRes.deathEv && deathRes.deathEv.type === 'leader' && deathRes.deathEv.primary && deathRes.deathEv.primary.kind === 'nation' && deathRes.deathEv.primary.id === firstId, 'летопись: смерть правителя — type=leader, привязана к нации', JSON.stringify(deathRes.deathEv));
  ok(deathRes.heirEv && deathRes.heirEv.type === 'leader' && deathRes.heirEv.primary && deathRes.heirEv.primary.id === firstId, 'летопись: назначение наследника — type=leader, привязана к нации', JSON.stringify(deathRes.heirEv));

  // классификация летописью напрямую (смена династии, legacy «Новый лидер»)
  const cls = await page.eval(`(async () => {
    const c = await import('./src/core/chronicle.js');
    return {
      death: c.classifyNotice('Рим: правитель Август умер в возрасте 77 лет (правил 20 лет). Новый правитель Рим: Тиберий (Миротворец), Дом Юлии, 2 правителей.', 'warn'),
      heir: c.classifyNotice('Рим: Август назначает наследника — Тиберий (30 лет, черта «Миротворец»).', 'ok'),
      dyn: c.classifyNotice('Рим: династия сменилась — Дом Юлии уступил место Дому Клавдии.', 'info'),
      legacy: c.classifyNotice('Новый лидер Рим: Август (черта: Миротворец).', 'info'),
    };
  })()`);
  ok(cls.death === 'leader' && cls.heir === 'leader' && cls.dyn === 'leader' && cls.legacy === 'leader', 'летопись классифицирует смерть/наследника/династию/legacy как leader', JSON.stringify(cls));

  // после смерти инспектор показывает нового правителя
  const inspAfter = await page.eval(`(() => {
    const g = window.__game, w = g.world, n = w.nations[${firstId}];
    g.inspector = { kind: 'nation', id: n.id }; g._inspExpanded = true; g.refreshUI();
    return { age: (document.querySelector('#inspector .insp-age') || {}).textContent || null, years: (document.querySelector('#inspector .insp-years') || {}).textContent || null, ageVal: n.leader.age, yearsVal: n.leader.yearsInPower };
  })()`);
  ok(inspAfter.age && inspAfter.age.includes(String(inspAfter.ageVal)) && inspAfter.years.includes(String(inspAfter.yearsVal)), 'после смерти инспектор показывает возраст и годы нового правителя', JSON.stringify(inspAfter));

  // ---------------------------------------------------------------- тексты правил/подсказок
  const rules = await page.eval(`(async () => {
    const r = await import('./src/ui/rules.js');
    const t = r.RULES_ARTICLES.map(a => a.title + ' ' + a.text).join(' ');
    const s = await import('./src/config/strings.js');
    return { hasSuccession: r.RULES_ARTICLES.some(a => a.id === 'succession'), mentionsAge: /возраст/i.test(t) && /наследник/i.test(t), noNewLeader: !/Новый лидер/.test(t), tip: s.T.tips && s.T.tips.leader || '' };
  })()`);
  ok(rules.hasSuccession && rules.mentionsAge && rules.noNewLeader, 'правила: статья о возрасте/смерти/наследнике, без упоминания карты «Новый лидер»', JSON.stringify(rules));
  ok(/наследник/i.test(rules.tip), 'подсказка о правителе в strings.js есть');

  // ---------------------------------------------------------------- консоль
  const errs = page.errors.slice();
  ok(errs.length === 0, 'консоль без ошибок', page.formatErrors());
} catch (err) {
  console.error('QA упал:', err && err.stack || err);
  exitCode = 1;
} finally {
  try { await close(); } catch { /* ignore */ }
}
console.log(`\n[qa_leaders] ${passed} passed, ${failed} failed`);
if (failed || exitCode) process.exit(1);
