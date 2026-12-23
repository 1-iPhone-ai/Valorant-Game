// Regressions for fixes made on the active build (archive builds still have these faults, so this file never uses them).
//   cd tests && npm ci && node --test active-fixes.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

const FILE = process.env.GAME_FILE_ACTIVE || 'game/valorant-fps.html';
test.after(async () => { await closeBrowser(); });

test('a WebGL context lost during a GPU benchmark is reported as that, not as a broken workload', async () => {
    const { page, errors, frames, evaluate } = await boot({ file: FILE });
    await frames(10);
    const r = await evaluate(async () => {
        const draw = renderer.render.bind(renderer);
        let lose = null;
        // Lose the context inside the first workload frame: the frame breaks before the browser's lost event arrives
        renderer.render = (sc, cam) => {
            if (!lose && V28.lab.renderOverride) { lose = renderer.getContext().getExtension('WEBGL_lose_context'); lose.loseContext(); }
            return draw(sc, cam);
        };
        const out = await V28.lab.start({ mode: 'quick', scope: 'gpu', pathway: 'universal', consent: true });
        renderer.render = draw;
        window.__lose = lose;
        return { status: out.result.status, reason: out.result.abortReason };
    });
    assert.equal(r.status, 'cancelled');
    assert.match(r.reason, /context was lost/);
    await evaluate(() => window.__lose.restoreContext());
    await page.waitForFunction(() => V28.ctxEvents.restored === 1, null, { timeout: 60000 });
    await frames(5);
    assert.deepEqual(errors, []);
});

const reboot = async (page) => {
    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 180000 });
};

test('an equipped level-reward weapon skin is still equipped after a reload', async () => {
    const { page, errors, evaluate } = await boot({ file: FILE });
    await evaluate(() => {
        // Level 4 unlocks Ember; equip it from its settings card as a player would
        progression.award(progression.need(1) + progression.need(2) + progression.need(3), 'test');
        document.querySelector('#setting-skin-cards [data-skin="ember"]').click();
    });
    assert.equal(await evaluate(() => game.userSettings.weaponSkin), 'ember');
    await reboot(page);
    assert.deepEqual(await evaluate(() => [game.userSettings.weaponSkin, JSON.parse(localStorage.getItem('valorant_v16_user_settings')).weaponSkin]), ['ember', 'ember']);
    assert.deepEqual(errors, []);
});
