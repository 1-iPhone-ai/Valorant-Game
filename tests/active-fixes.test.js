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

// A scripted stand-in for navigator.getGamepads(): standard mapping, 18 buttons (as in controller.test.js)
function fakePad() {
    const pad = { id: 'Xbox Wireless Controller', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: () => Promise.resolve('complete') } };
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
}

test('a button that closed a menu does nothing more in play when it is released', async () => {
    const { page, errors, frames, evaluate } = await boot({ file: FILE, initScript: fakePad });
    await evaluate(() => {
        window.updateEnemies = () => {};
        // A tap is down for exactly one poll: on a slow renderer anything longer is a hold (450 ms)
        const poll = gamepadController.poll;
        gamepadController.poll = function (delta, now) {
            poll.call(this, delta, now);
            if (window.__tapping !== undefined && this.prev[window.__tapping]) { __press(window.__tapping, false); window.__tapping = undefined; }
        };
    });
    const tap = async (i) => {
        await evaluate((i) => { window.__tapping = i; __press(i, true); }, i);
        await page.waitForFunction(() => window.__tapping === undefined);
        await frames(3);
    };
    await frames(5);

    // View opens the scoreboard in play; pressing it again closes it, and the release must not open it again
    await tap(8);
    assert.equal(await evaluate(() => tacticalEnhancements.careerModalOpen), true);
    await tap(8);
    assert.equal(await evaluate(() => tacticalEnhancements.careerModalOpen), false, 'View closed the scoreboard and it stayed closed');

    // Y locks in an agent in the picker; the release must not change weapon in play
    await evaluate(() => { switchWeapon('rifle'); tacticalDirector.toggleAgentPicker(true); });
    await frames(3);
    await tap(3);
    const r = await evaluate(() => ({ picker: game.agentPickerOpen, buy: game.buyMenuOpen, weapon: game.activeWeapon }));
    assert.deepEqual(r, { picker: false, buy: false, weapon: 'rifle' });

    // A fresh Y tap in play still changes weapon
    await tap(3);
    assert.notEqual(await evaluate(() => game.activeWeapon), 'rifle');
    assert.deepEqual(errors, []);
});

test('Enhanced Animations: the setting says what is on, and choosing Off survives a reload', async () => {
    const { page, errors, evaluate } = await boot({ file: FILE });
    const read = () => evaluate(() => [enhancedAnim.on, game.userSettings.animDetail, document.querySelector('#setting-anim-detail-pills .active').dataset.animdetail]);
    assert.deepEqual(await read(), [true, 'on', 'on'], 'on by default since V2.7, and shown so');
    await evaluate(() => document.querySelector('#setting-anim-detail-pills [data-animdetail="off"]').click());
    assert.deepEqual(await read(), [false, 'off', 'off']);
    await reboot(page);
    assert.deepEqual(await read(), [false, 'off', 'off'], 'still off after a reload');
    // Picking an animation quality keeps your choice
    await evaluate(() => V27.animation.applyAnimQuality('ultra', true));
    assert.deepEqual(await read(), [false, 'off', 'off']);
    assert.deepEqual(errors, []);
});

// The weapon drawn at boot plays a V2.7 sound: it must not be what makes the audio context
function countContexts() {
    window.__contexts = 0;
    const C = window.AudioContext;
    window.AudioContext = class extends C { constructor(...a) { super(...a); window.__contexts++; } };
}

test('no AudioContext is made at boot; a click makes it and the game plays through it', async () => {
    const { page, errors, evaluate } = await boot({ file: FILE, menu: true, initScript: countContexts });
    assert.equal(await evaluate(() => window.__contexts), 0, 'at boot');
    await page.click('[data-act="play"]');
    await evaluate(() => switchWeapon('pistol'));
    await page.waitForFunction(() => window.__contexts === 1 && !!soundFX.ctx, null, { timeout: 30000 });
    assert.deepEqual(errors, []);
});

test('the match result buttons can be clicked with a mouse', async () => {
    const { page, errors, frames, evaluate } = await boot({ file: FILE, quality: 'low', viewport: { width: 1280, height: 720 } });
    await evaluate(() => {
        game.userSettings.aiSquad = 'off';
        tacticalDirector.setGameMode('match');
        matchMode.us = 6; matchMode.round = 6;
        matchMode.endRound(true, 'TEST', performance.now());
        if (matchMode.phase !== 'over') matchMode.finish(performance.now());
    });
    await frames(3);
    // The point in the middle of each button must reach the button, not the game behind the result screen
    const hit = await evaluate(() => ['match-again-btn', 'match-exit-btn'].map((id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return at ? at.id || at.tagName : null;
    }));
    assert.deepEqual(hit, ['match-again-btn', 'match-exit-btn']);
    await page.click('#match-exit-btn', { timeout: 30000 });
    await frames(3);
    assert.equal(await evaluate(() => game.gameMode), 'wave');
    assert.deepEqual(errors, []);
});
