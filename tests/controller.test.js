'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

// A scripted stand-in for navigator.getGamepads(): standard mapping, 18 buttons.
function fakePad(id) {
    const pad = {
        id, index: 0, connected: true, mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })),
        vibrationActuator: { playEffect: () => { window.__rumbles = (window.__rumbles || 0) + 1; return Promise.resolve('complete'); } }
    };
    window.__pad = pad;
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
}

async function bootWithPad(id) {
    const ctx = await boot({ initScript: fakePad, initArg: id });
    const press = async (i, holdMs = 0) => {
        await ctx.evaluate((i) => __press(i, true), i);
        await ctx.frames(2);
        if (holdMs) await ctx.page.waitForTimeout(holdMs);
        await ctx.frames(1);
        await ctx.evaluate((i) => __press(i, false), i);
        await ctx.frames(3);
    };
    return { ...ctx, press };
}

test('PlayStation pad: detection, analog movement, look, fire, ADS, menus', { timeout: 600000 }, async () => {
    const { page, errors, frames, evaluate, press } = await bootWithPad('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)');
    assert.equal(await evaluate(() => gamepadController.family), 'playstation');

    // Analog speed: half tilt (after deadzone rescale) moves at half speed. Open lane (V1.8 Ascent:
    // A Main, through its chokepoint; props off), facing +X.
    await evaluate(() => {
        game.userSettings.breakables = false; breakables.applyEnabled();
        // The bots wait in the defender spawn, out of the lane, until the speed check is done
        window.__updateEnemies = window.updateEnemies; window.updateEnemies = () => {};
        for (const e of enemyObjects) if (e.isActive && !e.hit) { e.mesh.position.set(44, 0, 4 + e.slot * 1.5); e.poseDirty = true; syncEnemyBroadphase(e); }
    });
    // The lane is 45 m and slow software frames can carry the run further than that before
    // it is measured, so the player steps back 20 m whenever it nears the far end and the
    // steady running speed is read from the controller
    const speed = async (axis) => {
        await evaluate(() => {
            characterController.position.set(-40, 1.7, -37); characterController.prevSimPosition.copy(characterController.position); characterController.velocity.set(0, 0, 0); camera.rotation.set(0, -Math.PI / 2, 0);
            window.__hold = setInterval(() => { const cc = characterController; if (cc.position.x > -22) { cc.position.x -= 20; cc.prevSimPosition.x -= 20; } }, 4);
        });
        await frames(3);
        await evaluate((a) => { __pad.axes[1] = a; }, axis);
        await frames(6);
        const v = [];
        for (let i = 0; i < 5; i++) { await frames(2); v.push(await evaluate(() => Math.hypot(characterController.velocity.x, characterController.velocity.z))); }
        await evaluate(() => { __pad.axes[1] = 0; clearInterval(__hold); });
        await frames(4);
        return v.reduce((a, b) => a + b, 0) / v.length;
    };
    const ratio = (await speed(-0.56)) / (await speed(-1));
    await evaluate(() => { window.updateEnemies = window.__updateEnemies; });
    assert.ok(Math.abs(ratio - 0.5) < 0.08, `half tilt should be ~half speed (got ${ratio.toFixed(2)})`);
    assert.equal(await evaluate(() => game.keys.w), false, 'stick release clears movement keys');
    assert.deepEqual(await evaluate(() => Array.from(document.querySelectorAll('#ability-bar .ability-key')).map((e) => e.textContent)), ['D←', 'L1', 'R1', 'D↑']);

    // Look
    const yaw0 = await evaluate(() => camera.rotation.y);
    await evaluate(() => { __pad.axes[2] = 1; });
    await frames(6);
    await evaluate(() => { __pad.axes[2] = 0; });
    await frames(2);
    assert.ok((await evaluate(() => camera.rotation.y)) < yaw0 - 0.1, 'right stick turns right');

    // Fire (automatic) and release
    await evaluate(() => { characterController.position.set(0, 1.7, 12.5); characterController.prevSimPosition.copy(characterController.position); camera.rotation.set(0, 0, 0); switchWeapon('rifle'); });
    await frames(4);
    const ammo0 = await evaluate(() => game.weapons.rifle.ammo);
    await evaluate(() => __press(7, true));
    // The Vandal fires every 100 ms of wall time (Date.now), so a hold counted in frames fired a different number of
    // shots on every runner: 8 frames gave a fast one (60 fps, about 133 ms) one or two shots, and a slow one several
    // seconds of fire, the 25-round magazine empty and a reload (which then refused the ADS below). R2 is held until
    // three shots have fired, then released
    await frames(2);
    await page.waitForFunction((a0) => a0 - game.weapons.rifle.ammo >= 3 || game.reloading, ammo0, { timeout: 60000, polling: 10 });
    await evaluate(() => __press(7, false));
    await frames(3);
    const fired = await evaluate(() => ({ ammo: game.weapons.rifle.ammo, health: game.health, reloading: game.reloading, weapon: game.activeWeapon }));
    assert.ok(ammo0 - fired.ammo >= 2, `holding R2 fires repeatedly (ammo ${ammo0} -> ${JSON.stringify(fired)})`);
    assert.equal(await evaluate(() => game.mouseDown || game.autoShootInterval !== null), false, 'releasing R2 stops firing');

    // ADS hold
    await evaluate(() => __press(6, true));
    await frames(4);
    const ads = await evaluate(() => ({ ads: game.adsActive, reloading: game.reloading, ammo: game.weapons.rifle.ammo, weapon: game.activeWeapon, health: game.health }));
    assert.equal(ads.ads, true, `holding L2 aims down sights (${JSON.stringify(ads)})`);
    await evaluate(() => __press(6, false));
    await frames(3);
    assert.equal(await evaluate(() => game.adsActive), false);

    // Abilities via LB/RB/D-pad
    await evaluate(() => { game.userSettings.infiniteAbilities = true; window.__casts = []; const c = agentSystem.castAbility.bind(agentSystem); agentSystem.castAbility = (k) => { __casts.push(k); return c(k); }; });
    for (const b of [14, 4, 5, 12]) await press(b);
    assert.deepEqual(await evaluate(() => __casts), ['c', 'q', 'e', 'x']);

    // Menus: Options opens the pause menu; D-pad to SETTINGS and Cross opens it; R1 changes tab;
    // Circle closes settings, Circle again resumes. Hold Triangle opens buy menu.
    await press(9);
    assert.deepEqual(await evaluate(() => [mainMenu.open, mainMenu.kind]), [true, 'pause']);
    const focusAct = () => evaluate(() => gamepadController.navFocus && (gamepadController.navFocus.dataset.act || gamepadController.navFocus.id));
    // Steer to SETTINGS from either side. A held D-pad auto-repeats after 380 ms, so at software
    // frame rates a 3-frame press moved 2 or 3 items and could bounce over SETTINGS for good
    // (it did once V1.9 drew frames ~4% faster); a one-frame tap moves exactly one item.
    const order = ['play', 'hq', 'mm-v26-hub-btn', 'agent', 'modes', 'map', 'ranked', 'career', 'workshop', 'settings', 'controls', 'photo'];
    const target = order.indexOf('settings');
    const tap = async (i) => { await evaluate((i) => __press(i, true), i); await frames(1); await evaluate((i) => __press(i, false), i); await frames(2); };
    for (let i = 0; i < 14; i++) {
        const at = order.indexOf(await focusAct());
        if (at === target) break;
        await tap(at > target ? 12 : 13);
    }
    assert.equal(await focusAct(), 'settings', 'D-pad reaches SETTINGS');
    await press(0);
    assert.equal(await evaluate(() => game.settingsOpen), true);
    const tab0 = await evaluate(() => document.querySelector('.settings-tab-btn.active').dataset.tab);
    await press(5);
    assert.notEqual(await evaluate(() => document.querySelector('.settings-tab-btn.active').dataset.tab), tab0);
    await press(1);
    assert.deepEqual(await evaluate(() => [game.settingsOpen, mainMenu.open]), [false, true]);
    await press(1);
    assert.equal(await evaluate(() => mainMenu.open), false, 'Circle resumes the game');
    await press(3, 700);
    assert.equal(await evaluate(() => game.buyMenuOpen), true);
    await press(13);
    assert.ok(await evaluate(() => !!gamepadController.navFocus), 'D-pad focuses a menu item');
    await press(1);
    assert.equal(await evaluate(() => game.buyMenuOpen), false);

    // Keyboard input hands the prompts back
    await page.keyboard.press('KeyW');
    assert.deepEqual(await evaluate(() => Array.from(document.querySelectorAll('#ability-bar .ability-key')).map((e) => e.textContent)), ['C', 'Q', 'E', 'X']);

    const [programs, watermark] = await programState(page);
    assert.equal(programs, watermark);
    assert.deepEqual(errors, []);
});

test('Xbox pad is detected as Xbox (not PlayStation) and aim assist only slows', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await bootWithPad('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)');
    assert.equal(await evaluate(() => gamepadController.family), 'xbox');
    // Aim assist is checked inside one synchronous page step: the enemy and
    // camera are placed and look() is driven with a fixed stick input and
    // frame time. (Driving it through real frames was timing dependent: on a
    // slow CI runner the crosshair had already turned past the enemy, or the
    // enemy had walked away, before the check ran.)
    const r = await evaluate(() => {
        const e = enemyObjects.find((x) => x.isActive && !x.hit);
        const place = (yaw) => {
            characterController.position.set(8, 1.7, 12.5);   // the mid courtyard, nothing in between
            camera.position.set(8, 1.7, 12.5);
            camera.rotation.set(0, yaw, 0);
            camera.updateMatrixWorld();
            e.mesh.position.set(8, 0, 2.5);
            e.mesh.updateMatrixWorld();
        };
        const turn = (assist) => {
            game.userSettings.gpAimAssist = assist;
            place(0);
            gamepadController.lookHeldMs = 0;
            gamepadController.look({ x: 0.25, y: 0, mag: 0.25 }, 1 / 60);
            return { turned: Math.abs(camera.rotation.y), flagged: gamepadController.assistActive };
        };
        const out = { off: turn(false), on: turn(true) };
        place(0);
        out.targetAhead = !!gamepadController.aimAssistTarget();
        place(0.6); // ~34 degrees away from the enemy
        out.targetAway = !!gamepadController.aimAssistTarget();
        return out;
    });
    assert.equal(r.targetAhead, true, 'an enemy straight ahead is an aim-assist target');
    assert.equal(r.targetAway, false, 'an enemy far off the crosshair is not');
    assert.equal(r.off.flagged, false);
    assert.equal(r.on.flagged, true, 'assist engages on a visible enemy under the crosshair');
    assert.ok(r.on.turned < r.off.turned * 0.75, 'assist slows turning');
    assert.ok(r.on.turned > 0, 'assist never stops or reverses the player\'s input');
    assert.deepEqual(errors, []);
});
