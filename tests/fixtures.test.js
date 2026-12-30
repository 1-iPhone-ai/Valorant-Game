'use strict';
// The starting points the comparisons use (tests/fixtures): a clean profile, a profile written by V2.6.1 and a seeded match.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');
const { CLEAN, LEGACY, seedProfile, seededMatch } = require('./fixtures/profiles');

after(closeBrowser);

const FILE = process.env.GAME_FILE_ACTIVE || 'game/valorant-fps.html';
const booted = (page) => page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 120000 });

test('two matches from the same seed deal the same teams and plans; another seed does not', async () => {
    const deal = async (seed) => {
        const { page, errors, evaluate } = await boot({ file: FILE, quality: 'low' });
        await booted(page);
        const m = await seededMatch(evaluate, seed);
        assert.deepEqual(errors, []);
        return m;
    };
    const a = await deal(4242), b = await deal(4242), c = await deal(77);
    assert.equal(a.seed, 4242);
    assert.equal(a.roster.length, 10);
    assert.ok(a.plan.blue && a.plan.red, `both sides have a plan (${JSON.stringify(a.plan)})`);
    assert.deepEqual(b, a, 'the same seed');
    assert.notDeepEqual([c.roster, c.plan], [a.roster, a.plan], 'another seed');
});

test('a profile written by V2.6.1 loads on the active build and is still there after a reload', async () => {
    const { page, errors, evaluate } = await boot({ file: FILE, quality: null, initScript: seedProfile, initArg: LEGACY });
    const read = () => evaluate(() => {
        const s = V26.competitive.state();
        return {
            settings: [game.userSettings.botDifficulty, game.userSettings.sensitivity, game.userSettings.crosshairColor, game.userSettings.weaponSkin],
            progression: [progression.level, progression.totalXp],
            placements: [rankedLadder.placements.length, s.human.placements.length],
            matches: s.human.matchHistory.map((m) => [m.id, m.won, m.kills]),
            players: s.players.length
        };
    });
    const old = LEGACY.indexedDB.valorant_v26_ecosystem_db.state.main;
    const want = {
        settings: ['platinum', 0.0031, '#2bf0a5', 'ember'],
        progression: [5, JSON.parse(LEGACY.localStorage.valorant_v17_progression).totalXp],
        placements: [2, 2],
        matches: old.human.matchHistory.map((m) => [m.id, m.won, m.kills]),
        players: old.players.length
    };
    await booted(page);
    assert.deepEqual(await read(), want);
    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 180000 });
    await booted(page);
    assert.deepEqual(await read(), want, 'after a reload');
    assert.deepEqual(errors, []);
});

test('the clean profile is a new player', async () => {
    const { page, errors, evaluate } = await boot({ file: FILE, quality: null, initScript: seedProfile, initArg: CLEAN });
    await booted(page);
    assert.deepEqual(await evaluate(() => [progression.level, progression.totalXp, rankedLadder.placements.length, V26.competitive.state().human.matchHistory.length]), [1, 0, 0, 0]);
    assert.deepEqual(errors, []);
});
