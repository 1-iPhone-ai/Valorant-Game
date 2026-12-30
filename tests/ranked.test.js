'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

// From V2.6 (the active build) the competitive record (V26) is the rank authority and mirrors itself into the V1.7
// rankedLadder; before it the ladder was the authority. The helpers set and read whichever the loaded build uses.
const HELPERS = () => {
    window.__v26 = () => (typeof V26 !== 'undefined' && V26.competitive) ? V26.competitive : null;
    // End the current match with a given score and stats (the real finish path); returns the rank change
    window.__finish = (us, them, kills, deaths) => {
        matchMode.us = us; matchMode.them = them; matchMode.round = Math.max(matchMode.round, us + them);
        matchMode.stats.kills = kills; matchMode.stats.deaths = deaths;
        matchMode.finish(performance.now());
        return __v26() ? __v26().state().human.matchHistory[0].rankChange : rankedLadder.lastChange;
    };
    window.__placeAt = (step, rr) => {
        rankedLadder.placed = true; rankedLadder.placements = [1, 2, 3, 4, 5].map(() => ({ won: true, diff: 0, perf: 0 }));
        rankedLadder.step = step; rankedLadder.rr = rr; rankedLadder.shield = false;
        if (__v26()) Object.assign(__v26().state().human, { placed: true, placements: rankedLadder.placements.slice(), step, rr, shield: false, mmr: __v26().stepToMmrCenter(step), rd: 60 });
    };
    window.__setRR = (rr) => { rankedLadder.rr = rr; if (__v26()) __v26().state().human.rr = rr; };
};
// The competitive record loads from IndexedDB after the page is up
const competitiveReady = (page) => page.waitForFunction(() => typeof V26 === 'undefined' || !V26.competitive || V26.competitive.state().booted, null, { timeout: 120000 });

test('ranked: a main menu mode that runs a full Match; five placements, then a rank; casual modes no longer move your rank', { timeout: 400000 }, async () => {
    const { page, errors, evaluate } = await boot({ quality: 'medium', menu: true });
    await evaluate(HELPERS);
    await competitiveReady(page);
    const r = await evaluate(() => {
        const out = {};
        document.querySelector('[data-act="modes"]').click();
        document.querySelector('[data-mode="ranked"]').click();
        out.label = document.getElementById('mm-mode-val').textContent;
        out.v26 = !!__v26();
        mainMenu.resume();
        // A full Match: first to 13 from V2.6 (its competitive format), first to 7 before
        const full = __v26() ? __v26().MATCH_FORMATS.competitive : MATCH, W = full.winTarget;
        out.mode = [currentModeId(), game.gameMode, matchMode.ranked, matchMode.variant, matchMode.cfg.winTarget === W];
        out.hud0 = document.getElementById('open-career-btn').textContent;
        out.bots0 = game.userSettings.botDifficulty;
        // Casual rank changes are gone
        tacticalEnhancements.onRoundWon('ELIMINATED', 'wave', performance.now());
        tacticalEnhancements.onRangeCompleted(25, 80, 50, 'S');
        out.casual = [rankedLadder.placed, rankedLadder.placements.length, rankedLadder.rr];
        // Placements: no rank until the fifth
        const results = [[W, 3], [W, 4], [W - 2, W], [W, 2], [W, 5]];
        out.steps = results.map(([us, them], i) => {
            const c = __finish(us, them, 16, 10);
            const placed = rankedLadder.placed;
            if (i < 4) matchMode.start('match', true);
            return [c.event, placed, document.getElementById('open-career-btn').textContent];
        });
        out.rank = [rankedLadder.nameOf(rankedLadder.step), rankedLadder.rr, rankedLadder.step];
        out.panel = document.querySelector('#match-result .rk-panel').textContent.replace(/\s+/g, ' ').trim();
        out.restored = game.userSettings.botDifficulty;
        out.history = rankedLadder.history.length;
        out.finishedAt = Date.now();
        return out;
    });
    assert.equal(r.label, r.v26 ? 'RANKED 2.0' : 'RANKED');
    assert.deepEqual(r.mode, ['ranked', 'match', true, 'match', true], 'a full Match flagged ranked');
    assert.equal(r.hud0, 'UNRANKED 0/5 [K]');
    assert.equal(r.bots0, 'gold', 'placements are against Gold bots');
    assert.deepEqual(r.casual, [false, 0, 0], 'casual rounds and the Range leave the rank alone');
    assert.deepEqual(r.steps.slice(0, 4).map((s) => s.slice(0, 2)), [['placement', false], ['placement', false], ['placement', false], ['placement', false]]);
    assert.equal(r.steps[1][2], 'UNRANKED 2/5 [K]');
    assert.deepEqual(r.steps[4].slice(0, 2), ['placed', true], 'the fifth match places you');
    assert.ok(r.rank[2] >= 3 && r.rank[2] <= 14, `placed between Bronze 1 and Platinum 3 (${r.rank[0]})`);
    assert.match(r.panel, /YOUR RANK/);
    assert.match(r.steps[4][2], new RegExp(`${r.rank[0]} • ${r.rank[1]} RR`));
    assert.equal(r.restored, 'gold', 'your Bot Skill setting is back after the match');
    assert.equal(r.history, 5);

    // Saved across a reload (the competitive record is written a moment after the match, off the combat frames)
    // (waitForFunction cannot poll IndexedDB: its predicate has to answer at once)
    const storedMatches = () => evaluate(() => typeof V26 === 'undefined' || !V26.competitive ? 5 : new Promise((resolve) => {
        const req = indexedDB.open('valorant_v26_ecosystem_db', 1);
        req.onerror = () => resolve(-1);
        req.onsuccess = () => {
            const get = req.result.transaction('state', 'readonly').objectStore('state').get('main');
            get.onsuccess = () => { req.result.close(); resolve(get.result ? get.result.human.matchHistory.length : 0); };
            get.onerror = () => resolve(-1);
        };
    }));
    for (const end = Date.now() + 30000; await storedMatches() !== 5 && Date.now() < end;) await page.waitForTimeout(200);
    assert.equal(await storedMatches(), 5, 'the competitive record is stored');
    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 180000 });
    await competitiveReady(page);
    const saved = await evaluate(() => [rankedLadder.placed, rankedLadder.nameOf(rankedLadder.step), rankedLadder.rr, rankedLadder.history.length]);
    assert.deepEqual(saved, [true, r.rank[0], r.rank[1], 5]);
    const [programs, watermark] = await programState(page);
    assert.equal(programs, watermark);
    assert.deepEqual(errors, []);
});

test('ranked RR: wins and losses scale with the margin and your play; promotion with a demotion shield; demotion; floors and the top', { timeout: 300000 }, async () => {
    const { page, errors, evaluate } = await boot({ quality: 'medium' });
    await evaluate(HELPERS);
    await competitiveReady(page);
    const r = await evaluate(() => {
        const L = rankedLadder, out = {};
        // The RR a result is worth, from the same start each time (Gold 2, 50 RR, opponents of equal rating)
        const R = (won, us, them, kills, deaths, mvps) => {
            const c = __v26();
            if (!c) return L.rrFor({ won, us, them, kills, deaths, mvps: mvps || 0 });
            __placeAt(10, 50);
            const mmr = c.state().human.mmr;
            return c.RatingEngine.updateHumanAfterMatch({ won, us, them, rounds: us + them, blueAvgMmr: mmr, redAvgMmr: mmr, playerStats: { kills, deaths, dmg: kills * 150 } }).delta;
        };
        out.winBig = R(true, 7, 1, 20, 8); out.winClose = R(true, 7, 6, 20, 8);
        out.winCarry = R(true, 7, 5, 25, 8, 3); out.winBottom = R(true, 7, 5, 4, 12);
        out.lossClose = R(false, 6, 7, 15, 12); out.lossBig = R(false, 1, 7, 15, 12);
        out.lossGood = R(false, 5, 7, 22, 9, 2); out.lossBad = R(false, 5, 7, 3, 14);
        tacticalDirector.setGameMode('ranked');
        // Gold 2 at 90 RR: a win promotes to Gold 3 with a shield
        __placeAt(10, 90);
        let c = __finish(7, 3, 18, 9);
        out.promote = [c.event, L.nameOf(L.step), L.rr < 90, L.shield];
        out.banner = document.querySelector('#match-result .rk-panel').textContent.replace(/\s+/g, ' ');
        // The next heavy loss is absorbed by the shield (stays Gold 3 at 0 RR)
        __setRR(5); matchMode.start('match', true);
        c = __finish(1, 7, 3, 14);
        out.shielded = [c.event, L.nameOf(L.step), L.rr, L.shield];
        // Without a shield, dropping below 0 demotes
        __setRR(5); matchMode.start('match', true);
        c = __finish(1, 7, 3, 14);
        out.demote = [c.event, L.nameOf(L.step), L.rr > 70];
        // Iron 1 floor; Radiant top keeps counting RR
        __placeAt(0, 3); matchMode.start('match', true);
        c = __finish(0, 7, 1, 14);
        out.floor = [L.nameOf(L.step), L.rr];
        __placeAt(24, 150); matchMode.start('match', true);
        c = __finish(7, 2, 20, 6);
        out.top = [L.nameOf(L.step), L.rr > 150];
        return out;
    });
    assert.ok(r.winBig > r.winClose, `a bigger win gives more (${r.winBig} vs ${r.winClose})`);
    assert.ok(r.winCarry > r.winBottom, `playing better gives more (${r.winCarry} vs ${r.winBottom})`);
    assert.ok(r.winBottom > 0 && r.lossGood < 0);
    assert.ok(r.lossClose > r.lossBig, `a close loss costs less (${r.lossClose} vs ${r.lossBig})`);
    assert.ok(r.lossGood > r.lossBad, `playing well in a loss costs less (${r.lossGood} vs ${r.lossBad})`);
    assert.deepEqual(r.promote, ['promoted', 'GOLD 3', true, true]);
    assert.match(r.banner, /PROMOTED TO GOLD 3/);
    assert.deepEqual(r.shielded, ['shielded', 'GOLD 3', 0, false], 'the shield stops the first drop');
    assert.deepEqual(r.demote, ['demoted', 'GOLD 2', true]);
    assert.deepEqual(r.floor, ['IRON 1', 0]);
    assert.deepEqual(r.top, ['RADIANT', true]);
    assert.deepEqual(errors, []);
});

test('ranked: bots play at your level; leaving after a round counts as a loss, leaving before it starts does not', { timeout: 300000 }, async () => {
    const { page, errors, evaluate } = await boot({ quality: 'medium' });
    await evaluate(HELPERS);
    await competitiveReady(page);
    const r = await evaluate(() => {
        const L = rankedLadder, out = {};
        game.userSettings.botDifficulty = 'gold';
        const skillAt = (step) => { __placeAt(step, 50); tacticalDirector.setGameMode('ranked'); const s = game.userSettings.botDifficulty; tacticalDirector.setGameMode('wave'); return s; };
        out.skills = [skillAt(1), skillAt(10), skillAt(17), skillAt(24)];
        out.after = game.userSettings.botDifficulty;
        // Leave before any round is played: nothing recorded
        __placeAt(10, 50);
        const n0 = L.history.length;
        tacticalDirector.setGameMode('ranked');
        tacticalDirector.setGameMode('wave');
        out.earlyLeave = [L.history.length - n0, L.rr];
        // Leave after a round: a loss
        tacticalDirector.setGameMode('ranked');
        matchMode.us = 1; matchMode.them = 2; matchMode.round = 4;
        tacticalDirector.setGameMode('wave');
        out.lateLeave = [L.history[0].abandoned, L.history[0].won, L.rr < 50];
        // A finished match gives your setting back at once, so PLAY AGAIN does not keep the ranked pin as your own
        __placeAt(24, 50);
        tacticalDirector.setGameMode('ranked');
        __finish(matchMode.cfg.winTarget, 2, 20, 8);
        const atResult = game.userSettings.botDifficulty;
        document.getElementById('match-again-btn').click();
        const rematch = game.userSettings.botDifficulty;
        tacticalDirector.setGameMode('wave');
        out.rematch = [atResult, rematch, game.userSettings.botDifficulty];
        return out;
    });
    assert.deepEqual(r.skills, ['iron', 'gold', 'immortal', 'radiant'], 'Bronze, Gold, Diamond, Radiant');
    assert.equal(r.after, 'gold', 'your setting is restored');
    assert.deepEqual(r.earlyLeave, [0, 50]);
    assert.deepEqual(r.lateLeave, [true, false, true]);
    assert.deepEqual(r.rematch, ['gold', 'radiant', 'gold'], 'your setting at the result screen, the pin in the rematch, yours after it');
    assert.deepEqual(errors, []);
});

test('ranked screen in the main menu, PLAY RANKED, the result bar moving from the old RR, and promotion and demotion banners', { timeout: 400000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'medium', menu: true });
    await evaluate(HELPERS);
    await competitiveReady(page);
    const unranked = await evaluate(() => {
        rankedLadder.placements = [{ won: true, diff: 3, perf: 2 }, { won: false, diff: -2, perf: 0 }];
        mainMenu.render();
        const menuVal = document.getElementById('mm-rank-val').textContent;
        document.querySelector('[data-act="ranked"]').click();
        const el = document.getElementById('mm-ranked');
        return { view: mainMenu.view, menuVal, name: el.querySelector('#rk-name').textContent, dots: Array.from(el.querySelectorAll('.rk-dots i')).map((i) => i.className).join(','), rr: el.querySelector('#rk-rr').textContent };
    });
    assert.deepEqual(unranked, { view: 'ranked', menuVal: 'UNRANKED • 2/5 PLACEMENTS', name: 'UNRANKED', dots: 'w,l,,,', rr: 'PLACEMENTS 2 / 5' });

    const placed = await evaluate(() => {
        __placeAt(10, 88);
        rankedLadder.history = [{ won: true, us: 7, them: 4, map: 'skyline', delta: 24, event: null, kd: 1.8, step: 10, rr: 88, placed: true }];
        mainMenu.back(); document.querySelector('[data-act="ranked"]').click();
        const el = document.getElementById('mm-ranked');
        return { name: el.querySelector('#rk-name').textContent, rows: el.querySelectorAll('.rk-row.w').length, row: el.querySelector('.rk-row').textContent.replace(/\s+/g, ' '),
            card: document.getElementById('mm-card').textContent };
    });
    assert.equal(placed.name, 'GOLD 2');
    assert.equal(placed.rows, 1);
    assert.match(placed.row, /WIN.*7 : 4.*SKYLINE.*\+24 RR/);
    assert.match(placed.card, /GOLD 2/, 'rank under your card');

    // PLAY RANKED goes through agent select, then starts a ranked match
    await evaluate(() => document.querySelector('[data-act="playranked"]').click());
    assert.deepEqual(await evaluate(() => [game.agentPickerOpen, mainMenu.mode]), [true, 'ranked']);
    await evaluate(() => { mainMenu.onAgentLocked(); });
    await frames(3);
    assert.equal(await evaluate(() => currentModeId()), 'ranked');

    // Win at 88 RR: the bar starts at 88, fills, then shows the new rank's RR; banner
    await evaluate(() => __finish(7, 3, 20, 9));
    // (the banner is read with the result: it shows for 3800 ms of wall time, and on CI's slow frames the bar's fill,
    // four animation frames and a 750 ms pause, could outlast it)
    const [start, bannerShown] = await evaluate(() => [document.getElementById('rk-bar-fill').style.width, document.getElementById('rank-up-ceremony').classList.contains('visible')]);
    assert.equal(start, '88%', 'the bar starts at the old RR');
    assert.ok(bannerShown, 'the promotion banner shows with the result');
    // The bar gets there four animation frames and a 750 ms pause after the result. With software rendering one frame
    // can take seconds (15 s was too short on a slow runner), so this waits as long as frames() does: it checks where
    // the bar ends, not how fast it gets there
    await page.waitForFunction(() => document.getElementById('rk-bar-fill').style.width === document.getElementById('rk-bar-fill').dataset.to + '%', null, { timeout: 120000 });
    const promo = await evaluate(() => ({
        to: document.getElementById('rk-bar-fill').dataset.to, rr: rankedLadder.rr,
        title: document.getElementById('rank-up-title').textContent,
        hud: document.getElementById('open-career-btn').textContent
    }));
    assert.equal(+promo.to, promo.rr);
    assert.match(promo.title, /PROMOTED TO GOLD 3/);
    assert.match(promo.hud, /GOLD 3/);

    // Demotion banner in red
    const demo = await evaluate(() => {
        __placeAt(10, 4); matchMode.start('match', true);
        __finish(0, 7, 2, 14);
        const t = document.getElementById('rank-up-title');
        return [rankedLadder.nameOf(rankedLadder.step), t.textContent, t.style.color];
    });
    assert.equal(demo[0], 'GOLD 1');
    assert.match(demo[1], /DEMOTED TO GOLD 1/);
    assert.match(demo[2], /255, 70, 85|#ff4655/);
    const [programs, watermark] = await programState(page);
    assert.equal(programs, watermark);
    assert.deepEqual(errors, []);
});
