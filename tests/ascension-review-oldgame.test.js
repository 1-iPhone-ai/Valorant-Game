// Review: the game that existed before V3.0 keeps the player's own choices in the old modes (Quick Play, Ranked).
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

const GAME = process.env.GAME_FILE_OLDGAME || 'game/valorant-fps.html';

after(closeBrowser);

async function open() {
    const t = await boot({ file: GAME, viewport: { width: 640, height: 360 }, quality: 'low' });
    const { page, evaluate, frames } = t;
    t.startMatch = async () => {
        await evaluate(() => document.getElementById('mode-match-btn').click());
        await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 240000; });
        await frames(3);
    };
    t.goLive = async () => {
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 30; });
        await page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 120000 });
        await frames(2);
    };
    return t;
}

test('a key you bound yourself is never taken by the playbook', { timeout: 600000 }, async () => {
    const { page, errors, evaluate, frames, startMatch, goLive } = await open();
    // Reload moved to the backtick through Settings, as a player would
    await evaluate(() => {
        settingsManager.toggleSettings(true);
        document.querySelector('#keybind-remap-grid .keybind-remap-btn[data-bind-action="reload"]').click();
    });
    await page.keyboard.press('Backquote');
    assert.equal(await evaluate(() => game.userSettings.keybinds.reload), 'Backquote');
    await evaluate(() => settingsManager.toggleSettings(false));
    await startMatch();
    const buyHint = await evaluate(() => { const el = document.getElementById('v30-play'); return el && getComputedStyle(el).display !== 'none' ? el.textContent || '(empty box)' : ''; });
    await goLive();
    await evaluate(() => { game.weapons[game.activeWeapon].ammo -= 4; });
    // Whether the press reloaded is read as the game handles it (this listener runs after the game's): a reload is over in
    // under 2 s of real time, which two software frames can outlast
    await evaluate(() => window.addEventListener('keydown', () => { window.__reloadingAtPress = game.reloading; }, { once: true }));
    await page.keyboard.press('Backquote');
    await frames(2);
    assert.deepEqual(await evaluate(() => ({ reloading: window.__reloadingAtPress, wheel: V30.playbook.isOpen() })), { reloading: true, wheel: false });
    assert.equal(buyHint, '', 'no hint offers a key that does something else');

    // Given back, the backtick opens the playbook again
    await evaluate(() => { game.userSettings.keybinds.reload = 'KeyR'; });
    await page.keyboard.press('Backquote');
    await frames(2);
    assert.equal(await evaluate(() => V30.playbook.isOpen()), true);
    assert.deepEqual(errors, []);
});

test('Teammate Callouts off: no teammate is captioned', { timeout: 600000 }, async () => {
    const { page, errors, evaluate, frames, startMatch, goLive } = await open();
    await evaluate(() => document.querySelector('#setting-ai-callouts-pills [data-aicalls="off"]').click());
    await startMatch();
    await goLive();
    // A teammate is close enough to call the trade when you die
    assert.ok(await evaluate(() => {
        const api = V25.ai.v30, p = characterController.position;
        return api.state().blue.some((a) => a.kind === 'ally' && api.isAlive(a) && Math.hypot(api.posOf(a).x - p.x, api.posOf(a).z - p.z) < 14);
    }), 'a teammate is beside you');
    await evaluate(() => takeDamage(500));
    await page.waitForTimeout(2000);
    await frames(3);
    const heard = () => evaluate(() => ({
        captions: Array.from(document.querySelectorAll('#v30-captions .v30-line')).map((l) => l.textContent),
        teammates: V30.comms.history().filter((l) => l.key !== 'YOU').map((l) => l.text)
    }));
    assert.deepEqual(await heard(), { captions: [], teammates: [] });
    // Public lines (commentary) and your own still arrive; teammates return with the setting
    const say = () => evaluate(() => {
        const mate = V25.ai.v30.state().blue.find((a) => a.kind === 'ally');
        return {
            mate: V30.comms.say({ who: mate, text: 'Holding.' }),
            cast: V30.comms.say({ who: 'CASTER', text: 'A clean round.', public: true }),
            you: V30.comms.say({ who: 'YOU', text: 'Fall back!' })
        };
    });
    assert.deepEqual(await say(), { mate: false, cast: true, you: true });
    await evaluate(() => document.querySelector('#setting-ai-callouts-pills [data-aicalls="on"]').click());
    assert.equal((await say()).mate, true);
    assert.deepEqual(errors, []);
});
