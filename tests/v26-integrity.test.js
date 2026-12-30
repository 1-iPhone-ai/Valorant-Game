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

// Ends the running match through the real finish path
const finishMatch = (evaluate, us, them) => evaluate(([us, them]) => {
    matchMode.us = us; matchMode.them = them; matchMode.round = us + them;
    matchMode.finish(performance.now());
}, [us, them]);

test('a tournament map is recorded for the bracket side the player is on', async () => {
    const { page, errors, evaluate } = await game();
    const id = await evaluate(() => {
        const c = V26.competitive;
        const T = c.createTournament({ size: 4, bestOf: 1, seed: 77 });
        const m = T.rounds[0].matches.find((x) => x.teamAId === 'human_squad' || x.teamBId === 'human_squad');
        // Seeding decides the slot and it is not always the first: put the player's squad in the second one
        if (m.teamAId === 'human_squad') [m.teamAId, m.teamBId] = [m.teamBId, m.teamAId];
        m.maps = ['ascent']; m.vetoDone = true;
        V26.ui.openTournamentVeto(m.id, false);
        return m.id;
    });
    await page.click('#v26-lobby-lock');
    await page.waitForFunction(() => matchMode.active);
    await finishMatch(evaluate, 13, 4);
    const r = await evaluate((id) => {
        const m = V26.competitive.findTournamentMatch(id), d = m.mapResults[0];
        return { winner: m.winnerId, teamB: m.teamBId, aWon: d.aWon, scoreA: d.scoreA, scoreB: d.scoreB, wins: [m.winsA, m.winsB] };
    }, id);
    assert.deepEqual(r, { winner: 'human_squad', teamB: 'human_squad', aWon: false, scoreA: 4, scoreB: 13, wins: [0, 1] });
    assert.deepEqual(errors, []);
});

test('a quit match is not played again, and a match abandoned for a prepared one is the one scored', async () => {
    const { page, errors, evaluate } = await game();
    const unranked = await evaluate(() => {
        tacticalDirector.setGameMode('match');
        const first = V26.competitive.state().currentMatch.id;
        tacticalDirector.setGameMode('wave');
        const afterQuit = V26.competitive.state().currentMatch;
        tacticalDirector.setGameMode('match');
        const second = V26.competitive.state().currentMatch.id;
        tacticalDirector.setGameMode('wave');
        return { reused: first === second, afterQuit };
    });
    assert.deepEqual(unranked, { reused: false, afterQuit: null });

    // A ranked match under way, then the next one is started from the competitive lobby
    const old = await evaluate(() => {
        tacticalDirector.setGameMode('ranked');
        matchMode.us = 1; matchMode.round = 2;
        const id = V26.competitive.state().currentMatch.id;
        V26.ui.openCompetitiveLobby({ ranked: true, map: 'ascent' });
        return id;
    });
    await page.click('#v26-lobby-lock');
    await page.waitForFunction((old) => matchMode.active && matchMode.round <= 1 && V26.competitive.state().currentMatch && V26.competitive.state().currentMatch.id !== old, old);
    const after = await evaluate(() => {
        const E = V26.competitive.state();
        return { current: E.currentMatch.id, scored: E.human.matchHistory.map((m) => ({ id: m.id, abandoned: m.abandoned, ranked: m.ranked })), processed: E.processedMatchIds.slice() };
    });
    assert.deepEqual(after.scored, [{ id: old, abandoned: true, ranked: true }]);
    assert.deepEqual(after.processed, [old]);
    await finishMatch(evaluate, 13, 2);
    const last = await evaluate(() => { const m = V26.competitive.state().human.matchHistory[0]; return { id: m.id, won: m.won, abandoned: m.abandoned }; });
    assert.deepEqual(last, { id: after.current, won: true, abandoned: false }, 'the new match still counts when it is played out');
    assert.deepEqual(errors, []);
});

test('a match record still to be written when the page closes is written on pagehide', async () => {
    const { page, errors, evaluate } = await game();
    const played = await evaluate(async () => {
        const c = V26.competitive, H = c.state().human;
        await c.saveEcosystem();
        // The write that follows a match waits for an idle moment: here that moment never comes before the page closes
        window.requestIdleCallback = () => 0;
        c.prepareMatch({ ranked: false, spectator: false });
        c.onLiveMatchFinished({ won: true, draw: false, us: 13, them: 4, rounds: 17, ranked: false, surrendered: false, abandoned: false,
            stats: { kills: 21, deaths: 9, headshots: 7, damage: 2800, plants: 1, defuses: 1 } });
        const stored = await __stored('main');
        return { id: H.matchHistory[0].id, matches: H.careerStats.matches, storedMatches: stored.human.careerStats.matches };
    });
    assert.equal(played.storedMatches, played.matches - 1, 'the record is not written yet when the page is closed');

    await page.reload();   // fires pagehide, as closing the tab does
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 180000 });
    await ready(page);
    const after = await evaluate(() => { const H = V26.competitive.state().human; return { id: H.matchHistory[0] && H.matchHistory[0].id, matches: H.careerStats.matches }; });
    assert.deepEqual(after, { id: played.id, matches: played.matches });
    assert.deepEqual(errors, []);
});
