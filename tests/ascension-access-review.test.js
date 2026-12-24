// Ascension ACCESS, review regressions: what reduced motion must not shorten, captions that must not say more than the
// sound does, team marks, HUD parts that fill up after they were moved, and input under the menus and overlays.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const open = async (options) => {
    const g = await boot(Object.assign({ file: GAME, quality: 'low', viewport: { width: 1280, height: 720 } }, options));
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    return g;
};
// A match with a long buy phase and nobody able to hurt the player
async function openMatch(options) {
    const g = await open(options);
    await g.evaluate(() => { game.userSettings.breakables = false; tacticalDirector.setGameMode('match'); });
    await g.frames(4);
    await g.evaluate(() => { agentSystem.reynaDismissUntil = 1e12; matchMode.phaseEndsAt = performance.now() + 900000; });
    return g;
}

test('Reduced motion keeps the flash fade, the reload bar and the damage arc at their real length', { timeout: 600000 }, async () => {
    const { page, errors, frames, evaluate } = await openMatch();
    await evaluate(() => { V30.access.option('reducedMotion', 'on'); const w = game.weapons[game.activeWeapon]; w.ammo = w.maxAmmo - 1; });
    await frames(2);
    await page.keyboard.press('r');
    const timers = await evaluate(async () => {
        agentSystem.triggerScreenWash('rgba(255, 251, 235, 0.78)', 620);
        tacticalDirector.spawnDamageArc({ x: characterController.position.x + 8, y: 1.7, z: characterController.position.z });
        const wash = getComputedStyle(agentSystem._washEl).transitionDuration;
        const reload = [game.reloading, getComputedStyle(document.getElementById('reload-progress')).transitionDuration, game.weapons[game.activeWeapon].reloadTime];
        await new Promise((r) => setTimeout(r, 330));
        const arc = document.querySelector('.damage-arc');
        return { wash, reload, arc: arc ? getComputedStyle(arc).transitionDuration : 'no arc', hud: getComputedStyle(document.getElementById('ability-bar')).transitionDuration };
    });
    assert.equal(timers.wash, '0.62s', 'the flash fades as long as it did');
    assert.deepEqual([timers.reload[0], parseFloat(timers.reload[1])], [true, timers.reload[2]], 'the reload bar fills over the reload');
    assert.equal(timers.arc, '0.45s', 'the damage arc keeps its fade');
    assert.ok(parseFloat(timers.hud) <= 0.001, 'the rest of the HUD is still instant');
    assert.deepEqual(errors, []);
});

