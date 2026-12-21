'use strict';
// V2.4.1 world refinements: opt-in adaptive world detail (hysteresis, never overriding a level you picked), contact
// shadows, selective decor shadow casters, ambience panning / indoor muffling / gunfire ducking.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

after(closeBrowser);

const FILE = process.env.GAME_FILE ? undefined : 'archive/versions/(V2.4.1) valorant-fps.html';

test('adaptive world detail: off by default; on AUTO it steps down after 3 slow windows, back after 6 good ones; a picked level is never changed', { timeout: 240000 }, async () => {
    const { errors, frames, evaluate } = await boot({ quality: 'high', file: FILE });
    const r = await evaluate(() => {
        const W = V24.world, out = {};
        out.def = [game.userSettings.worldAdaptive, W.adaptiveInfo().on];
        out.offFeed = W._adaptiveFeed(40, 10).drop;   // off: slow frames change nothing
        game.userSettings.worldAdaptive = 'on'; game.userSettings.worldDetail = 'auto'; W.applySettings();
        out.level0 = W.level;
        out.two = W._adaptiveFeed(40, 2).drop;          // two slow windows: not yet
        out.three = W._adaptiveFeed(40, 1).drop;        // the third: one level down
        out.level1 = W.level;
        out.mid = W._adaptiveFeed(19, 10).drop;         // in between: holds
        out.five = W._adaptiveFeed(12, 5).drop;         // five good windows: not yet
        out.six = W._adaptiveFeed(12, 1).drop;          // the sixth: back up
        out.level2 = W.level;
        W._adaptiveFeed(40, 12);                        // never more than two levels down
        out.max = W.adaptiveInfo().drop;
        game.userSettings.worldDetail = 'high'; W.applySettings();   // a level you pick is never stepped
        W._adaptiveFeed(40, 6);
        out.manual = [W.level, W.adaptiveInfo().drop];
        return out;
    });
    assert.deepEqual(r.def, ['off', false]);
    assert.equal(r.offFeed, 0);
    assert.deepEqual([r.two, r.three, r.mid, r.five, r.six], [0, 1, 1, 1, 0]);
    assert.equal(r.level1, r.level0 - 1);
    assert.equal(r.level2, r.level0);
    assert.equal(r.max, 2);
    assert.equal(r.manual[0], 3, 'HIGH stays HIGH');
    await frames(3);
    assert.equal(await evaluate(() => V24.world.adaptiveInfo().drop), 0, 'the step is dropped off AUTO');
    assert.deepEqual(errors, []);
});

test('contact shadows and decor shadow casters by level; ambience info', { timeout: 240000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'high', file: FILE });
    const at = async (lvl) => {
        await evaluate((l) => { game.userSettings.worldDetail = l; V24.world.applySettings(); }, lvl);
        await frames(3);
        return evaluate(() => {
            const m = V24.world.meshes;
            const cast = (k) => !!(m[k] && m[k].castShadow && m[k].visible);
            return { ao: !!(m.ao && m.ao.visible), worldc: cast('worldc'), vegc: cast('vegc'), level: V24.world.level };
        });
    };
    const high = await at('high'), med = await at('medium'), low = await at('low');
    assert.equal(high.ao, true); assert.equal(med.ao, true); assert.equal(low.ao, false);
    assert.ok(high.worldc || high.vegc, 'High: decor casts sun shadows');
    assert.equal(med.worldc || med.vegc, false, 'Medium: no decor shadow casters');
    // the ambience is off by default (Settings: Ambience); switched on, the world's voices build
    await evaluate(() => { game.userSettings.ambienceEnabled = true; game.userSettings.ambienceVolume = 80; });
    await page.waitForFunction(() => V24.world.audioInfo().built, null, { timeout: 60000, polling: 100 });
    const a = await evaluate(() => V24.world.audioInfo());
    assert.ok(a.built && a.on, 'ambience built');
    assert.ok('enclosure' in a && 'duck' in a && 'pan' in a, 'indoor muffling, ducking and panning reported');
    assert.deepEqual(errors, []);
});
