// V2.6 competitive save and record integrity, on the active build (V26 does not exist in the default V2.4 file).
//   cd tests && npm ci && node --test v26-integrity.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

const FILE = process.env.GAME_FILE_V26 || 'game/valorant-fps.html';
test.after(async () => { await closeBrowser(); });

const ready = (page) => page.waitForFunction(() => typeof V26 !== 'undefined' && V26.competitive && V26.competitive.state().booted, null, { timeout: 120000 });

async function game() {
    const g = await boot({ file: FILE, quality: 'low' });
    await ready(g.page);
    // Reads one record ('main' or 'backup') as it was written to IndexedDB
    await g.evaluate(() => {
        window.__stored = (key) => new Promise((resolve, reject) => {
            const req = indexedDB.open('valorant_v26_ecosystem_db', 1);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
                const get = req.result.transaction('state', 'readonly').objectStore('state').get(key);
                get.onsuccess = () => { req.result.close(); resolve(get.result); };
                get.onerror = () => reject(get.error);
            };
        });
    });
    return g;
}

test('Radiant rating above 99 is saved, loads again and stays readable by builds that cap it at 99', async () => {
    const { page, errors, evaluate } = await game();
    const rr = await evaluate(() => {
        const c = V26.competitive, H = c.state().human;
        Object.assign(H, { placed: true, step: 24, rr: 90, mmr: c.stepToMmrCenter(24), rd: 60 });
        c.prepareMatch({ ranked: true, spectator: false });
        c.onLiveMatchFinished({ won: true, draw: false, us: 13, them: 2, rounds: 15, ranked: true, surrendered: false, abandoned: false,
            stats: { kills: 30, deaths: 5, headshots: 12, damage: 4000, plants: 2, defuses: 1 } });
        return H.rr;
    });
    assert.ok(rr > 99, `a top-step win takes Radiant rating past 99 (${rr})`);

    const saved = await evaluate(async () => {
        const res = await V26.competitive.saveEcosystem();
        const rec = await __stored('main');
        return { res, rr: rec.human.rr, over: rec.human.rrOver, live: V26.competitive.state().human.rr };
    });
    assert.ok(saved.res.ok, saved.res.reason);
    assert.deepEqual([saved.rr, saved.over], [99, rr - 99], 'the stored record keeps rr inside 0..99 and the excess beside it');
    assert.equal(saved.live, rr, 'saving does not change the live rating');

    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 180000 });
    await ready(page);
    const after = await evaluate(() => { const H = V26.competitive.state().human; return { rr: H.rr, step: H.step, extra: 'rrOver' in H, ladder: rankedLadder.rr }; });
    assert.deepEqual(after, { rr, step: 24, extra: false, ladder: rr });
    assert.deepEqual(errors, []);
});

test('an import that cannot be stored puts the player record and season back exactly', async () => {
    const { errors, evaluate } = await game();
    const r = await evaluate(async () => {
        const c = V26.competitive, E = c.state();
        Object.assign(E.human, { placed: true, step: 9, rr: 40 });
        const before = JSON.parse(JSON.stringify({ human: E.human, season: E.season }));
        const d = JSON.parse(c.exportSaveJson());
        d.human.step = 15; d.human.rr = 70; d.human.extraImported = true;
        d.season.name = 'IMPORTED SEASON'; d.season.extraImported = true;
        delete d.checksum; delete d.checksumV2;
        d.checksum = c.computeDigest(d); d.checksumV2 = c.computeFullDigest(d);
        // Storage that refuses every write: the import is read, applied, fails to persist and has to roll back
        const open = indexedDB.open, set = Storage.prototype.setItem;
        indexedDB.open = () => { throw new Error('no storage'); };
        Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
        let res;
        try { res = await c.importSaveJson(JSON.stringify(d)); } finally { indexedDB.open = open; Storage.prototype.setItem = set; }
        return { res, before, after: JSON.parse(JSON.stringify({ human: E.human, season: E.season })) };
    });
    assert.equal(r.res.ok, false);
    assert.match(r.res.reason, /rolled back/);
    assert.deepEqual(r.after, r.before);
    assert.deepEqual(errors, []);
});

test('a save or backup taken while the game changes is written as it was when taken', async () => {
    const { errors, evaluate } = await game();
    for (const [fn, key] of [['saveEcosystem', 'main'], ['createLocalBackup', 'backup']]) {
        const r = await evaluate(async ([fn, key]) => {
            const c = V26.competitive, H = c.state().human;
            Object.assign(H, { placed: true, step: 9, rr: 40 });
            const writing = c[fn]();
            H.rr = 55;   // the game moves on while IndexedDB is still opening
            const res = await writing;
            const rec = await __stored(key);
            return { res, rr: rec.human.rr, check: c.validateSavePayload(rec) };
        }, [fn, key]);
        assert.ok(r.res.ok, `${fn}: ${r.res.reason}`);
        assert.ok(r.check.ok, `${fn} wrote a record that fails its own checksum: ${r.check.reason}`);
        assert.equal(r.rr, 40, `${fn} stores the state it checksummed`);
    }
    assert.deepEqual(errors, []);
});
