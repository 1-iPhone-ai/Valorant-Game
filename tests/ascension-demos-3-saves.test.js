// Ascension demonstration 3 (V3.0): an older profile, a restored backup, damaged imports, interrupted writes and a
// match result sent twice, through the real game. Shared helpers and what every demonstration shortens:
// ascension-demos-kit.js.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { closeBrowser } = require('./harness');
const { seedProfile, LEGACY } = require('./fixtures/profiles');
const { report, open, reload, winRest, playStarted } = require('./ascension-demos-kit');

after(closeBrowser);

// ---- Demonstration 3 ---------------------------------------------------------------------------------------------
const stored = (g, key) => g.evaluate((key) => new Promise((res, rej) => {
    const open = indexedDB.open('valorant_v26_ecosystem_db');
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
        const db = open.result, req = db.transaction('state', 'readonly').objectStore('state').get(key);
        req.onsuccess = () => { db.close(); res(req.result || null); };
        req.onerror = () => { db.close(); rej(req.error); };
    };
}), key);
// Everything a player would miss: the competitive record, the profile, and the worn and chosen things
const profile = (g) => g.evaluate(() => {
    const H = V26.competitive.state().human, s = game.userSettings;
    return {
        ranked: { placed: H.placed, placements: H.placements.length, step: H.step, rr: H.rr, mmr: H.mmr },
        competitive: { matches: H.careerStats.matches, wins: H.careerStats.wins, losses: H.careerStats.losses, kills: H.careerStats.kills, history: H.matchHistory.length },
        profile: { level: progression.level, xp: progression.totalXp, unlocked: progression.unlocked, card: progression.card, spray: progression.spray, matches: progression.stats.matches },
        settings: { skin: s.weaponSkin, sensitivity: s.sensitivity, crosshairColor: s.crosshairColor, crosshairDot: s.crosshairDot, difficulty: s.botDifficulty }
    };
});
// What a player who had run the V2.8.1 benchmark and applied a calibration also has. The fixture was written by V2.6.1,
// which had neither, so the two keys are added to it here in the shapes V2.8.1 writes
const benchRun = (id, day, score) => ({ schema: 'agpe.benchmark', schemaVersion: '1.0', scoreMethod: 'agpe-score/1', id, createdAt: `2026-12-${day}T10:00:00.000Z`,
    mode: 'standard', scope: 'full', pathway: 'personal', status: 'complete', scores: { cpu: { value: score } }, calibration: { recommendations: [] } });
const BENCH = {
    valorant_v281_bench_history: JSON.stringify([benchRun('bfirst', '01', 812), benchRun('bsecond', '02', 845)]),
    valorant_v281_calibration_rollback: JSON.stringify({ quality: 'medium', qualityMode: 'auto', resolutionScale: 100, animQuality: 'high', at: '2026-12-02T10:05:00.000Z' })
};
const OLDER = Object.assign({}, LEGACY, { localStorage: Object.assign({}, LEGACY.localStorage, BENCH) });
// The two keys as they are stored, and as the benchmark and the calibration read them
const bench = (g) => g.evaluate((keys) => ({
    stored: keys.map((k) => localStorage.getItem(k)), runs: V28.lab.history.map((r) => [r.id, r.scores.cpu.value]), rollback: V28.calib.rollback
}), Object.keys(BENCH));
const BENCH_READ = {
    stored: Object.values(BENCH), runs: [['bfirst', 812], ['bsecond', 845]], rollback: JSON.parse(BENCH.valorant_v281_calibration_rollback)
};
const hubSave = async (g) => {
    await g.page.click('#mm-v26-hub-btn');
    await g.page.click('.v26-tab[data-htab="save"]');
};
const hubAct = async (g, act, expect) => {
    await g.evaluate(() => { document.getElementById('v26-save-msg').textContent = ''; });
    await g.page.click(`#v26-hub-body [data-act="${act}"]`);
    await g.page.waitForFunction(() => document.getElementById('v26-save-msg') && document.getElementById('v26-save-msg').textContent, null, { timeout: 300000 });
    const msg = await g.evaluate(() => document.getElementById('v26-save-msg').textContent);
    assert.match(msg, expect, act);
    return msg;
};

test('Demonstration 3: an older profile, a restored backup, damaged imports, interrupted writes and a result sent twice', { timeout: 3600000 }, async () => {
    let g = await open({ menu: true, viewport: { width: 1280, height: 720 }, initScript: seedProfile, initArg: OLDER });
    const out = {};

    // (a) A profile written by V2.6.1: nothing is lost, after the first load and after a reload
    const old = {
        prog: JSON.parse(LEGACY.localStorage.valorant_v17_progression),
        set: JSON.parse(LEGACY.localStorage.valorant_v16_user_settings),
        main: LEGACY.indexedDB.valorant_v26_ecosystem_db.state.main
    };
    const p0 = await profile(g);
    const h = old.main.human;
    assert.deepEqual(p0.ranked, { placed: h.placed, placements: h.placements.length, step: h.step, rr: h.rr, mmr: h.mmr });
    assert.deepEqual(p0.competitive, { matches: h.careerStats.matches, wins: h.careerStats.wins, losses: h.careerStats.losses, kills: h.careerStats.kills, history: h.matchHistory.length });
    assert.deepEqual([p0.profile.level, p0.profile.xp, p0.profile.unlocked, p0.profile.card, p0.profile.spray, p0.profile.matches],
        [old.prog.level, old.prog.totalXp, old.prog.unlocked, old.prog.card, old.prog.spray, old.prog.stats.matches]);
    assert.deepEqual(p0.settings, { skin: old.set.weaponSkin, sensitivity: old.set.sensitivity, crosshairColor: old.set.crosshairColor, crosshairDot: old.set.crosshairDot, difficulty: old.set.botDifficulty });
    assert.deepEqual(await bench(g), BENCH_READ, 'benchmark history and calibration rollback survive the upgrade');
    await reload(g);
    assert.deepEqual(await profile(g), p0, 'unchanged by a reload');
    assert.deepEqual(await bench(g), BENCH_READ, 'and a reload');
    out.legacy = p0;
    out.benchmarkRuns = BENCH_READ.runs.length;

    // (b) Back up, lose the record, restore it, from the Competitive Hub's own buttons
    await hubSave(g);
    await hubAct(g, 'backup-create', /Backup created/);
    await g.evaluate(async () => {
        const H = V26.competitive.state().human;
        H.matchHistory = []; H.placements = []; H.careerStats.matches = 0; H.careerStats.wins = 0; H.careerStats.losses = 0; H.mmr = 800;
        await V26.competitive.saveEcosystem();
    });
    assert.equal((await profile(g)).competitive.history, 0);
    await hubAct(g, 'backup-restore', /Restored backup/);
    assert.deepEqual(await profile(g), p0, 'restored in memory');
    assert.deepEqual(await bench(g), BENCH_READ, 'a restore leaves the benchmark keys as they were');
    await reload(g);
    assert.deepEqual(await profile(g), p0, 'restored on disk');
    assert.deepEqual(await bench(g), BENCH_READ);

    // (c) Damaged imports are refused and change nothing
    await hubSave(g);
    await hubAct(g, 'export-json', /Exported/);
    const good = await g.evaluate(() => document.getElementById('v26-json-box').value);
    const variants = {
        truncated: good.slice(0, good.length >> 1),
        notASave: '{"hello":1}',
        ratingChanged: good.replace(`"mmr":${h.mmr}`, `"mmr":${h.mmr + 400}`),
        // one value changed outside the fields the short checksum reads (the export's full checksum covers it)
        rankChanged: good.replace('"step":0,"rr":0,', '"step":20,"rr":90,'),
        historyChanged: good.replace('"matchHistory":[{', '"matchHistory":[{"rigged":true,')
    };
    out.damagedImports = {};
    for (const [name, text] of Object.entries(variants)) {
        assert.notEqual(text, good, name);
        await g.evaluate((t) => { document.getElementById('v26-json-box').value = t; }, text);
        out.damagedImports[name] = await hubAct(g, 'import-json', /Import rejected/);
        assert.deepEqual(await profile(g), p0, name + ' changed nothing');
    }
    await g.evaluate((t) => { document.getElementById('v26-json-box').value = t; }, good);
    await hubAct(g, 'import-json', /Imported/);
    assert.deepEqual(await profile(g), p0, 'the undamaged export loads');

    // (d) The competitive write is interrupted (IndexedDB aborts the transaction) after the record changed
    const interrupted = await g.evaluate(async () => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, key) { const r = put.call(this, value, key); if (key === 'main') this.transaction.abort(); return r; };
        try {
            V26.competitive.state().human.titles.push('interrupted-write-marker');
            return await V26.competitive.saveEcosystem();
        } finally { IDBObjectStore.prototype.put = put; }
    });
    assert.equal(interrupted.ok, true, JSON.stringify(interrupted));
    assert.equal(interrupted.backend, 'localStorage');
    assert.ok(!(await stored(g, 'main')).human.titles.includes('interrupted-write-marker'), 'IndexedDB kept the previous record whole');
    await reload(g);
    assert.ok(await g.evaluate(() => V26.competitive.state().human.titles.includes('interrupted-write-marker')), 'the newer record, saved beside it, is the one loaded');
    assert.deepEqual(await profile(g), p0);
    out.interruptedRanked = interrupted.backend;

    // (e) The career write is interrupted three ways; the slot is never left without a good copy
    const careerCrash = await g.evaluate(() => {
        const cr = V30.career, st = V30.store;
        const made = cr.create({ slot: 1, name: 'Ines', role: 'INITIATOR', agent: 'sova', region: 'north', path: 'player', seed: 77 });
        cr.accept(cr.offers()[1].id);
        const money = () => cr.active().money;
        const set = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
        const results = {};
        // 1: storage refuses the current copy (full): the save fails and says so, the stored career is untouched
        const before = localStorage.getItem(st.key(1));
        Storage.prototype.setItem = function (k2, v) { if (k2 === st.key(1)) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k2, v); };
        let r = cr.mutate((c) => { c.money += 111; }, 'demo');
        Storage.prototype.setItem = set;
        results.refused = { saved: r.saved, reason: r.saveReason, untouched: localStorage.getItem(st.key(1)) === before };
        cr.load(1);
        results.refused.money = money();
        // 2: the page dies halfway through writing the current copy: half a file, the staged copy still there
        Storage.prototype.setItem = function (k2, v) { if (k2 === st.key(1)) { set.call(this, k2, v.slice(0, v.length >> 1)); Storage.prototype.removeItem = () => {}; throw new Error('killed'); } return set.call(this, k2, v); };
        r = cr.mutate((c) => { c.money += 222; }, 'demo');
        Storage.prototype.setItem = set; Storage.prototype.removeItem = remove;
        let l = st.load(1);
        cr.load(1);
        results.killedWithStaging = { saved: r.saved, recovered: l.recovered, money: money() };
        // 3: the current copy is damaged and nothing is staged: the previous copy, and the damaged one is kept aside
        cr.mutate((c) => { c.money += 333; }, 'demo');
        const cur = localStorage.getItem(st.key(1));
        localStorage.setItem(st.key(1), cur.slice(0, cur.length >> 1));
        l = st.load(1);
        cr.load(1);
        results.damagedCurrent = { recovered: l.recovered, quarantined: l.quarantined, kept: localStorage.getItem(st.key(1, 'bad')) != null, money: money() };
        // A damaged career code is refused and writes nothing
        const code = st.exportCode(1).code, stored1 = localStorage.getItem(st.key(1));
        const flipped = code.slice(0, 2000) + (code[2000] === 'A' ? 'B' : 'A') + code.slice(2001);
        results.codes = [st.importCode(1, flipped).reason, st.importCode(1, code.slice(0, code.length - 40)).reason, st.importCode(2, 'hello').reason];
        results.codeLeftSlotAlone = localStorage.getItem(st.key(1)) === stored1 && localStorage.getItem(st.key(2)) === null;
        results.made = made.ok;
        return results;
    });
    assert.deepEqual([careerCrash.refused.saved, careerCrash.refused.reason, careerCrash.refused.untouched, careerCrash.refused.money], [false, 'quota', true, 0]);
    assert.deepEqual([careerCrash.killedWithStaging.recovered, careerCrash.killedWithStaging.money], ['staging', 222], 'the verified staged copy is used');
    assert.deepEqual([careerCrash.damagedCurrent.recovered, careerCrash.damagedCurrent.quarantined, careerCrash.damagedCurrent.kept, careerCrash.damagedCurrent.money], ['previous', true, true, 222]);
    assert.equal(careerCrash.codeLeftSlotAlone, true);
    out.careerWrites = careerCrash;

    // (f) A real career fixture, then its result submitted again, and again after a reload
    const listen = () => g.evaluate(() => {
        const c = V26.competitive, finish = c.onLiveMatchFinished;
        c.onLiveMatchFinished = (info) => { window.__info = info; window.__returns = (window.__returns || []).concat([finish(info) === null]); return finish(info); };
        V30.on('matchResult', (x) => { window.__result = x; });
    });
    const tally = () => g.evaluate(() => {
        const c = V30.career.active(), H = V26.competitive.state().human;
        return { money: c.money, matches: c.totals.m, wins: c.totals.w, kills: c.totals.k, history: c.history.length, applied: c.applied.length, trust: c.coachTrust,
            relations: c.relations, milestones: c.milestones.length, competitive: H.careerStats.matches, mmr: H.mmr, ranked: [H.step, H.rr], matchHistory: H.matchHistory.length,
            xp: progression.totalXp, profileMatches: progression.stats.matches, unlocked: progression.unlocked, cosmetics: localStorage.getItem('valorant_v30_cosmetics') };
    });
    await listen();
    const fx = await g.evaluate(() => { V30.career.playFixture(); return V30.career.liveFixture().fixtureId; });
    await playStarted(g);
    await winRest(g);
    await g.frames(20);
    const once = await tally();
    assert.equal(once.applied, 1);
    assert.equal(once.matches, 1);
    const again = await g.evaluate(() => {
        const before = window.__returns.slice();
        const second = V26.competitive.onLiveMatchFinished(window.__info);
        V30.emit('matchResult', window.__result);
        V30.emit('matchResult', window.__result);
        return { first: before, second, simulate: V30.career.simulateFixture().reason || null };
    });
    assert.equal(again.second, null, 'the competitive core refuses the same match');
    await g.frames(20);
    const twice = await tally();
    assert.deepEqual(twice, once, 'nothing is paid or counted twice');
    await reload(g);
    assert.deepEqual(await tally(), once, 'the same after a reload');
    out.resultTwice = { fixture: fx, money: once.money, matches: once.matches, xp: once.xp, secondCall: again.second };

    // (g) The page closes after the last round but the result could not be saved: it is recorded once on load
    const second = await g.evaluate(() => V30.career.nextFixture().id);
    await g.evaluate(() => V30.career.playFixture());
    await playStarted(g);
    await g.evaluate(() => {
        const set = Storage.prototype.setItem, key = V30.store.key(1);
        Storage.prototype.setItem = function (k2, v) { if (k2 === key || k2 === key + '_staging') throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k2, v); };
    });
    await winRest(g);
    await g.frames(10);
    const unsaved = await g.evaluate(() => { const l = V30.store.loadLive(1); return { decided: !!(l && l.decided), stored: V30.store.load(1).data.applied.length }; });
    assert.deepEqual(unsaved, { decided: true, stored: 1 });
    const memory = await tally();
    await reload(g);
    const recovered = await tally();
    assert.equal(recovered.applied, 2);
    assert.deepEqual([recovered.matches, recovered.money, recovered.wins, recovered.trust], [2, memory.money, memory.wins, memory.trust], 'applied once on load');
    assert.equal(await g.evaluate((id) => V30.career.history().filter((x) => x.id === id).length, second), 1);
    await reload(g);
    assert.deepEqual(await tally(), recovered, 'and not again');
    out.decidedThenReload = { fixture: second, money: recovered.money, matches: recovered.matches };

    // (h) Migration from the keys older than V2.6 (no competitive record yet): the originals are kept as they were
    const v17 = { localStorage: {}, indexedDB: null };
    for (const key of ['valorant_v16_ls_consent', 'valorant_v16_user_settings', 'valorant_v17_progression', 'valorant_v17_ranked']) v17.localStorage[key] = LEGACY.localStorage[key];
    g = await open({ initScript: seedProfile, initArg: v17 });
    const m = await g.evaluate(() => {
        const H = V26.competitive.state().human, b = JSON.parse(localStorage.getItem('valorant_v26_pre_migration_backup'));
        return { placements: H.placements, matches: H.careerStats.matches, wins: H.careerStats.wins, level: progression.level, skin: progression.unlocked.skin, backup: b };
    });
    const oldRanked = JSON.parse(v17.localStorage.valorant_v17_ranked);
    assert.deepEqual(m.placements, oldRanked.placements);
    assert.deepEqual([m.matches, m.wins], [oldRanked.matches, oldRanked.wins]);
    assert.equal(m.backup.ranked, v17.localStorage.valorant_v17_ranked);
    // The profile loads before the migration and deals the day's challenges; everything else is backed up unchanged
    const { daily: _kept, ...backedUp } = JSON.parse(m.backup.progression), { daily: _old, ...original } = JSON.parse(v17.localStorage.valorant_v17_progression);
    assert.deepEqual(backedUp, original);
    assert.deepEqual([m.level, m.skin], [old.prog.level, old.prog.unlocked.skin]);
    out.v17 = { placements: m.placements.length, matches: m.matches, wins: m.wins, level: m.level };
    report(3, out);
    assert.deepEqual(g.errors.filter((e) => !/QuotaExceeded|\[V30\]/.test(e)), []);
});
