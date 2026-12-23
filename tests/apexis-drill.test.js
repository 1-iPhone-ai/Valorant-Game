// Acceptance tests for the APEXIS drill: the built file is opened straight from disk with every
// network request blocked, then played through real keyboard and mouse events and through a
// simulated standard-mapping gamepad. No physical controller and no real GPU are involved.
//
// "Test hook" below means window.apexisTest, which the game exposes only with #test. It is used to
// read state, and where noted to place the player or point the view; firing, moving and menus go
// through the same input path a player uses.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { boot, build, closeBrowser, load } = require('./apexis-harness.js');

after(closeBrowser);

/** Downsampled luminance of the 3D canvas, read in the same frame it was drawn. */
const picture = (page) => page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => {
        const copy = document.createElement('canvas');
        copy.width = 96; copy.height = 54;
        const g = copy.getContext('2d', { willReadFrequently: true });
        g.drawImage(document.getElementById('view'), 0, 0, 96, 54);
        const rgba = g.getImageData(0, 0, 96, 54).data;
        const luma = [];
        const colors = new Set();
        for (let i = 0; i < rgba.length; i += 4) {
            luma.push(Math.round(rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114));
            colors.add((rgba[i] >> 3) << 10 | (rgba[i + 1] >> 3) << 5 | (rgba[i + 2] >> 3));
        }
        const mean = luma.reduce((s, v) => s + v, 0) / luma.length;
        const deviation = Math.sqrt(luma.reduce((s, v) => s + (v - mean) ** 2, 0) / luma.length);
        resolve({ luma, colors: colors.size, mean, deviation });
    });
}));
const changed = (a, b) => a.luma.filter((v, i) => Math.abs(v - b.luma[i]) > 8).length / a.luma.length;
const assertScene = (shot, label) => assert.ok(shot.colors > 40 && shot.deviation > 8, `${label}: a lit 3D scene (${shot.colors} colours, deviation ${shot.deviation.toFixed(1)})`);

const text = (page, selector) => page.evaluate((s) => document.querySelector(s)?.textContent || '', selector);
const click = async (game, name) => game.page.getByRole('button', { name, exact: false }).first().click();

/** Starts a drill from the title screen with the keyboard. */
async function startWithKeyboard(game) {
    await game.page.keyboard.press('Enter');
    await game.until(() => window.apexisTest.state === 'playing');
    await game.page.mouse.move(240, 135);
    await game.ticks(6);
}

/**
 * Test hook: keep the opponent behind one cover and find places for the player with a clear and
 * with a blocked line to its chest.
 */
const stageOpponent = (page) => page.evaluate(() => {
    const a = window.apexisTest, s = a.sim, o = s.opponent;
    o.relocate = () => {};
    for (let c = 0; c < a.scene.covers.length; c++) {
        o.deploy(c, s.time);
        o.timer = 1e9;
        const chest = o.parts.find((p) => p.name === 'chest').c;
        let clear = null, blocked = null;
        for (let r = 5; r <= 13 && !(clear && blocked); r++) {
            for (let i = 0; i < 48 && !(clear && blocked); i++) {
                const angle = (i / 48) * Math.PI * 2;
                const x = o.body.x + Math.cos(angle) * r, z = o.body.z + Math.sin(angle) * r;
                const ground = a.world.groundAt(x, z, 0.3, o.body.y + 0.4);
                if (!ground || Math.abs(ground.y) > 0.01 || !s.player.fits(x, ground.y, z)) continue;
                const eye = { x, y: ground.y + 1.62, z };
                const dir = { x: chest.x - eye.x, y: chest.y - eye.y, z: chest.z - eye.z };
                const length = Math.hypot(dir.x, dir.y, dir.z);
                dir.x /= length; dir.y /= length; dir.z /= length;
                const wall = a.world.raycast(eye, dir, length);
                if (!wall && !clear) clear = { x, y: ground.y, z };
                if (wall && wall.t < length - 1.2 && !blocked) blocked = { x, y: ground.y, z, wall: wall.collider.id };
            }
        }
        if (clear && blocked) return { cover: a.scene.covers[c].id, clear, blocked };
    }
    return null;
});

/** One trigger pull: press and release, then wait for the tick that simulates it. */
async function pull(game) {
    const before = (await game.inspect()).sim.shotCount;
    await game.page.mouse.down();
    await game.page.mouse.up();
    await game.until((n) => window.apexisTest.sim.shotSerial > n, before);
}

/** Test hook: stand the player at `spot` and point the view at one of the opponent's parts. */
const standAndAim = (page, spot, part) => page.evaluate(([spot, part]) => {
    const a = window.apexisTest, s = a.sim;
    s.player.reset(spot);
    const target = s.opponent.parts.find((p) => p.name === part).c;
    const eye = s.eye();
    const d = { x: target.x - eye.x, y: target.y - eye.y, z: target.z - eye.z };
    a.input.setView(Math.atan2(-d.x, -d.z) - s.weapon.recoilYaw, Math.atan2(d.y, Math.hypot(d.x, d.z)) - s.weapon.recoilPitch);
}, [spot, part]);

/**
 * Test hook aims and keeps the player alive. The trigger is either injected into the input
 * pipeline ('hook') or pulled on the simulated gamepad ('pad').
 */
const winDrill = (page, trigger = 'hook') => page.evaluate((trigger) => new Promise((resolve, reject) => {
    const a = window.apexisTest;
    const deadline = performance.now() + 200000;
    const fire = (pressed) => (trigger === 'pad' ? window.fakePad.button(7, pressed ? 1 : 0)
        : a.emit({ t: performance.now(), type: pressed ? 'down' : 'up', action: 'fire', source: 'test' }));
    let down = false, wait = 0;
    const act = () => {
        if (a.state !== 'playing') return resolve();
        if (performance.now() > deadline) return reject(new Error(`the drill did not finish: ${JSON.stringify(a.inspect().sim)}`));
        const s = a.sim, o = s.opponent;
        s.health = 100;
        if (down) {
            fire(false);
            down = false;
            wait = 1;
        } else if (wait > 0) wait--;
        else if (s.phase === 'playing' && o.alive) {
            const head = o.parts.find((p) => p.name === 'head').c;
            let eye = s.eye();
            if (!a.world.lineOfSight(eye, head) || Math.hypot(head.x - eye.x, head.z - eye.z) > 10) {
                search: for (const r of [6, 8, 4, 10]) {
                    for (let i = 0; i < 24; i++) {
                        const angle = (i / 24) * Math.PI * 2;
                        const x = o.body.x + Math.cos(angle) * r, z = o.body.z + Math.sin(angle) * r;
                        const g = a.world.groundAt(x, z, 0.3, o.body.y + 0.6);
                        if (!g || !s.player.fits(x, g.y, z) || !a.world.lineOfSight({ x, y: g.y + 1.62, z }, head)) continue;
                        s.player.reset({ x, y: g.y, z });
                        break search;
                    }
                }
                eye = s.eye();
            }
            if (a.world.lineOfSight(eye, head)) {
                const d = { x: head.x - eye.x, y: head.y - eye.y, z: head.z - eye.z };
                a.input.setView(Math.atan2(-d.x, -d.z) - s.weapon.recoilYaw, Math.atan2(d.y, Math.hypot(d.x, d.z)) - s.weapon.recoilPitch);
                fire(true);
                down = true;
            }
        }
        requestAnimationFrame(act);
    };
    requestAnimationFrame(act);
}), trigger);

/** Test hook: let the opponent move and shoot again, somewhere it can see the player, until it hits. */
const takeAHit = (page) => page.evaluate(() => new Promise((resolve) => {
    const a = window.apexisTest, o0 = a.sim.opponent;
    delete o0.relocate;
    o0.timer = 0;
    const wait = () => {
        const s = a.sim, o = s.opponent;
        if (s.health < 100) return resolve();
        const eye = o.eye();
        if (!a.world.lineOfSight(eye, s.eye())) {
            for (let i = 0; i < 24; i++) {
                const x = o.body.x + Math.cos(i / 24 * Math.PI * 2) * 6, z = o.body.z + Math.sin(i / 24 * Math.PI * 2) * 6;
                const g = a.world.groundAt(x, z, 0.3, o.body.y + 0.4);
                if (g && s.player.fits(x, g.y, z) && a.world.lineOfSight(eye, { x, y: g.y + 1.62, z })) { s.player.reset({ x, y: g.y, z }); break; }
            }
        }
        requestAnimationFrame(wait);
    };
    wait();
}));

/**
 * Presses while the results still ignore input, however slow the machine: the guard is held
 * open for the press, then put back.
 */
async function whileGuarded(page, press) {
    const guard = await page.evaluate(() => window.apexisTest.menu.screen.guardMs);
    assert.ok(guard >= 500, `the results ignore presses for ${guard} ms`);
    await page.evaluate(() => { window.apexisTest.menu.screen.guardMs = 1e9; });
    await press();
    await page.evaluate((ms) => { window.apexisTest.menu.screen.guardMs = ms; }, guard);
}

test('cold start from disk with the network blocked: one file, no requests, a 3D scene on WebGL 2', async () => {
    const game = await boot();
    try {
        const info = await game.page.evaluate(() => ({
            backend: window.apexisTest.device.caps.backend,
            adapter: window.apexisTest.device.caps.adapter,
            three: typeof window.THREE,
            build: window.APEXIS_BUILD,
            state: window.apexisTest.inspect(),
            status: document.querySelector('#menu .note')?.textContent,
        }));
        assert.equal(info.backend, 'webgl2');
        assert.equal(info.three, 'undefined');
        assert.equal(info.build.sourceHash, game.artifact.sourceHash, 'the file under test is the one just built');
        assert.equal(info.state.state, 'title');
        assert.match(info.status, /Renderer: WebGL 2/);
        assert.ok(info.state.gpu.drawCalls >= 3 && info.state.gpu.triangles > 1000, `${info.state.gpu.drawCalls} draws, ${info.state.gpu.triangles} triangles`);
        const first = await picture(game.page);
        assertScene(first, 'title');
        await game.frames(20);
        assert.ok(changed(first, await picture(game.page)) > 0.02, 'the camera orbits the court');
        await click(game, 'Controls');
        assert.match(await text(game.page, '#menu'), /Aim down sights/);
        await game.page.keyboard.press('Escape');
        assert.equal((await game.inspect()).menu, 'title');
        assert.deepEqual(game.errors, []);
        assert.deepEqual(game.requests.filter((u) => !u.startsWith('file:')), [], 'no remote requests');
        assert.equal(game.requests.length, 1, `only the page itself is loaded: ${game.requests.join(', ')}`);
        assert.deepEqual(game.blobs.filter((u) => !game.workers.includes(u)), [], 'the only things made in memory are workers');
        console.log(`# renderer: ${info.backend} on ${info.adapter}`);
    } finally {
        await game.close();
    }
});

test('keyboard and mouse: move, look, jump, crouch, aim, fire, reload, pause, and replay it exactly', async () => {
    const game = await boot();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        let state = await game.inspect();
        assert.equal(state.device, 'keyboard');
        assert.equal(state.restarts, 0, 'Enter starts the drill once');
        assert.equal(state.pointerLocked, true, 'the mouse is captured from the start button');
        assert.equal(state.audio.running, true, 'audio starts with the first key press');
        const start = state.sim.player;

        await page.keyboard.down('KeyW');
        await game.ticks(40);
        await page.keyboard.up('KeyW');
        state = await game.inspect();
        assert.ok(state.sim.player.z < start.z - 1, `walked forward from ${start.z} to ${state.sim.player.z}`);
        const before = await picture(page);
        assertScene(before, 'playing');

        const { MOUSE_RADIANS_PER_COUNT } = await load('apexis/src/core/input.js');
        const yaw = state.view.yaw;
        await page.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: 300, movementY: -40, bubbles: true })));
        await game.ticks(3);
        state = await game.inspect();
        assert.ok(Math.abs(state.view.yaw - (yaw - 300 * MOUSE_RADIANS_PER_COUNT)) < 1e-6, `300 counts turn right (${yaw} -> ${state.view.yaw})`);
        assert.ok(state.view.pitch > 0.07);
        assert.ok(changed(before, await picture(page)) > 0.2, 'the view turned');

        await page.keyboard.press('Space');
        await game.until(() => !window.apexisTest.sim.player.grounded);
        await game.until(() => window.apexisTest.sim.player.grounded);
        await page.keyboard.down('KeyC');
        await game.until(() => window.apexisTest.sim.player.crouch > 0.95);
        await page.keyboard.up('KeyC');
        await game.until(() => window.apexisTest.sim.player.crouch < 0.05);

        await page.mouse.down({ button: 'right' });
        await game.until(() => window.apexisTest.sim.weapon.adsT > 0.99);
        await page.mouse.down();
        await game.ticks(30);
        await page.mouse.up();
        state = await game.inspect();
        assert.ok(state.sim.weapon.shots >= 4 && state.sim.weapon.ammo === 25 - state.sim.weapon.shots, `held fire: ${state.sim.weapon.shots} shots`);
        assert.equal(state.sim.lastShot.source, 'held');
        await page.mouse.up({ button: 'right' });
        await game.until(() => window.apexisTest.sim.weapon.adsT < 0.01);

        await page.keyboard.press('KeyR');
        await game.until(() => window.apexisTest.sim.weapon.reload !== null);
        await game.until(() => window.apexisTest.sim.weapon.reload === null);
        assert.equal((await game.inspect()).sim.weapon.ammo, 25);

        await page.keyboard.press('KeyP');
        await game.until(() => window.apexisTest.state === 'paused');
        const paused = (await game.inspect()).sim.tick;
        await game.frames(20);
        assert.equal((await game.inspect()).sim.tick, paused, 'the clock stops while paused');
        const replay = await page.evaluate(() => {
            const r = window.apexisTest.verifyReplayNow();
            return { ok: r.ok, ticks: r.ticks, divergence: r.divergence };
        });
        assert.deepEqual([replay.ok, replay.ticks], [true, paused], JSON.stringify(replay.divergence));
        await page.keyboard.press('Enter');
        await game.until(() => window.apexisTest.state === 'playing');
        await game.ticks(5);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('cover stops a shot and the inspector says why; a clear shot and the opponent both do damage', async () => {
    const game = await boot();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        const stage = await stageOpponent(page);
        assert.ok(stage, 'found a cover with both a clear and a blocked line');

        await standAndAim(page, stage.blocked, 'chest');
        await game.ticks(20);
        await standAndAim(page, stage.blocked, 'chest');
        await pull(game);
        let state = await game.inspect();
        assert.equal(state.sim.lastShot.result, 'blocked', JSON.stringify(state.sim.lastShot));
        assert.equal(state.sim.lastShot.blocked.by, stage.blocked.wall);
        assert.equal(state.sim.opponent.health, 100, 'nothing goes through cover');

        await page.keyboard.press('KeyI');
        await game.until(() => window.apexisTest.state === 'inspector');
        const report = await text(page, '#menu');
        assert.match(report, /Blocked:/);
        assert.ok(report.includes(stage.blocked.wall), report);
        assert.match(report, /trigger press/);
        assert.match(report, /Simulatedtick \d+, \d+\.\d ms after the press was read/);
        assert.match(report, /Display latency.*not measured/);
        assertScene(await picture(page), 'inspector');
        await page.keyboard.press('Escape');
        await game.until(() => window.apexisTest.state === 'paused');
        await page.keyboard.press('Escape');
        await game.until(() => window.apexisTest.state === 'playing');
        await game.ticks(20);

        await standAndAim(page, stage.clear, 'chest');
        await page.mouse.down({ button: 'right' });
        await game.ticks(20);
        await standAndAim(page, stage.clear, 'chest');
        await pull(game);
        await page.mouse.up({ button: 'right' });
        state = await game.inspect();
        assert.ok(['body', 'limb', 'head'].includes(state.sim.lastShot.result), JSON.stringify(state.sim.lastShot));
        assert.equal(state.sim.opponent.health, 100 - state.sim.lastShot.damage);
        const { inputMs, processedMs, submitMs } = state.sim.lastShot;
        assert.ok(processedMs >= inputMs && submitMs >= processedMs, `input ${inputMs}, simulated ${processedMs}, submitted ${submitMs}`);

        await takeAHit(page);
        state = await game.inspect();
        assert.ok(state.sim.health < 100 && state.sim.stats.damageTaken > 0);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('finish the drill, read the results, watch the replay and restart at once', async () => {
    const game = await boot();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        await winDrill(page);
        await game.until(() => window.apexisTest.state === 'results');
        // a jump still being pressed as the drill ends must not restart it and lose the results
        await whileGuarded(page, () => page.keyboard.press('Space'));
        assert.equal((await game.inspect()).state, 'results', 'an immediate press is ignored');
        await page.waitForTimeout(900);
        let state = await game.inspect();
        assert.equal(state.sim.phase, 'won');
        assert.equal(state.sim.stats.kills, 5);
        const report = await text(page, '#menu');
        assert.match(report, /Drill complete/);
        assert.match(report, /Targets5 \/ 5/);

        // the test hook moved the player, which a replay of the inputs cannot reproduce: it must say so
        await click(game, 'Verify replay');
        await game.until(() => /Replay (verified|first differs)/.test(window.apexisTest.replayStatus)); // checked in the background
        assert.match(await text(page, '#menu'), /first differs at tick \d+: player\./);

        await click(game, 'Watch replay');
        await game.until(() => window.apexisTest.state === 'replay' && window.apexisTest.replay.index > 20);
        assertScene(await picture(page), 'replay');
        await click(game, 'Stop');
        await game.until(() => window.apexisTest.state === 'results');

        await click(game, 'Restart');
        await game.until(() => window.apexisTest.state === 'playing');
        state = await game.inspect();
        assert.equal(state.restarts, 1);
        assert.deepEqual([state.sim.stats.kills, state.sim.stats.shots, state.sim.health, state.sim.score, state.sim.weapon.ammo, state.sim.phase], [0, 0, 100, 0, 25, 'playing']);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('simulated gamepad: menus, sticks, triggers, reload, pause, restart, disconnect and reconnect', async () => {
    const game = await boot({ gamepad: true });
    const { page } = game;
    const pad = (fn, ...args) => page.evaluate(([f, a]) => window.fakePad[f](...a), [fn, args]);
    const tap = async (button) => { await pad('button', button, 1); await game.frames(3); await pad('button', button, 0); await game.frames(3); };
    try {
        await pad('connect');
        await tap(13); // d-pad down: Settings
        await tap(12); // d-pad up: Start drill
        await tap(0); // cross
        await game.until(() => window.apexisTest.state === 'playing');
        let state = await game.inspect();
        assert.equal(state.device, 'gamepad');
        assert.equal(state.pointerLocked, false, 'a controller player needs no mouse capture');
        await game.ticks(6);
        const start = (await game.inspect()).sim.player;

        await pad('axis', 1, -1);
        await game.ticks(40);
        await pad('axis', 1, 0);
        state = await game.inspect();
        assert.ok(state.sim.player.z < start.z - 1, 'left stick walks forward');
        const yaw = state.view.yaw;
        await pad('axis', 2, 0.6);
        await game.ticks(20);
        await pad('axis', 2, 0);
        await game.frames(2);
        state = await game.inspect();
        assert.ok(state.view.yaw < yaw - 0.2, `right stick turns right (${yaw} -> ${state.view.yaw})`);
        await game.ticks(3);
        assert.equal((await game.inspect()).view.yaw, state.view.yaw, 'a centred stick stops turning');
        await pad('axis', 2, 0.05);
        await game.frames(2);
        await game.ticks(10);
        assert.equal((await game.inspect()).view.yaw, state.view.yaw, 'drift inside the deadzone is ignored');
        await pad('axis', 2, 0);

        await pad('button', 6, 1); // L2
        await game.until(() => window.apexisTest.sim.weapon.adsT > 0.99);
        await pad('button', 7, 0.4);
        await game.ticks(8);
        assert.equal((await game.inspect()).sim.weapon.shots, 0, 'a resting finger on R2 does not fire');
        await pad('button', 7, 1);
        await game.ticks(20);
        await pad('button', 7, 0);
        await pad('button', 6, 0);
        state = await game.inspect();
        assert.ok(state.sim.weapon.shots >= 2, `R2 fired ${state.sim.weapon.shots} shots`);
        assert.ok(await pad('rumbles') >= 1, 'the shot asks for vibration');
        await tap(2); // square
        await game.until(() => window.apexisTest.sim.weapon.reload !== null);
        await game.until(() => window.apexisTest.sim.weapon.reload === null);
        assert.equal((await game.inspect()).sim.weapon.ammo, 25);

        await tap(9); // options
        await game.until(() => window.apexisTest.state === 'paused');
        assert.match(await text(page, '#menu'), /✕ choose/, 'prompts use the controller glyphs');
        await tap(13); // Restart drill
        await tap(0);
        await game.until(() => window.apexisTest.state === 'playing');
        state = await game.inspect();
        assert.deepEqual([state.restarts, state.sim.weapon.shots], [1, 0]);

        // unplugged while holding the trigger and the stick
        await pad('button', 7, 1);
        await pad('axis', 1, -1);
        await game.ticks(6);
        await pad('disconnect');
        await game.until(() => window.apexisTest.state === 'paused');
        assert.match(await text(page, '#menu'), /controller disconnected/);
        state = await game.inspect();
        const shots = state.sim.weapon.shots;
        await pad('connect'); // trigger and stick still held
        await game.frames(30);
        await page.keyboard.press('Enter'); // Resume is still the focused item
        await game.until(() => window.apexisTest.state === 'playing');
        const still = (await game.inspect()).sim.player;
        await game.ticks(20);
        state = await game.inspect();
        assert.equal(state.sim.weapon.shots, shots, 'a trigger held across the reconnect stays quiet until released');
        assert.ok(Math.abs(state.sim.player.z - still.z) < 0.05, 'so does a held stick');
        await pad('button', 7, 0);
        await pad('axis', 1, 0);
        await game.frames(3);
        await pad('button', 7, 1);
        await game.ticks(6);
        assert.ok((await game.inspect()).sim.weapon.shots > shots, 'and fires again after a fresh pull');
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('simulated gamepad: a blocked shot, damage both ways, the inspector, finishing and restarting', async () => {
    const game = await boot({ gamepad: true });
    const { page } = game;
    const pad = (fn, ...args) => page.evaluate(([f, a]) => window.fakePad[f](...a), [fn, args]);
    const tap = async (button) => { await pad('button', button, 1); await game.frames(3); await pad('button', button, 0); await game.frames(3); };
    // released in the frame the shot appears, so a slow frame cannot turn one pull into a burst
    const pullTrigger = async () => {
        const fired = await page.evaluate(() => new Promise((resolve) => {
            const a = window.apexisTest, before = a.sim.shotSerial;
            window.fakePad.button(7, 1);
            const wait = () => {
                if (a.sim.shotSerial === before) return requestAnimationFrame(wait);
                window.fakePad.button(7, 0);
                resolve(a.sim.shotSerial - before);
            };
            requestAnimationFrame(wait);
        }));
        await game.frames(2);
        assert.equal(fired, 1, 'one pull, one round');
    };
    try {
        await pad('connect');
        await tap(0);
        await game.until(() => window.apexisTest.state === 'playing');
        await game.ticks(6);
        const stage = await stageOpponent(page);
        assert.ok(stage, 'found a cover with both a clear and a blocked line');

        await standAndAim(page, stage.blocked, 'chest');
        await game.ticks(20);
        await standAndAim(page, stage.blocked, 'chest');
        await pullTrigger();
        let state = await game.inspect();
        assert.equal(state.device, 'gamepad');
        assert.equal(state.sim.lastShot.result, 'blocked', JSON.stringify(state.sim.lastShot));
        assert.equal(state.sim.opponent.health, 100);

        await tap(8); // Create: shot inspector
        await game.until(() => window.apexisTest.state === 'inspector');
        assert.match(await text(page, '#menu'), /Blocked:/);
        await tap(1); // circle: back to the pause menu
        await game.until(() => window.apexisTest.state === 'paused');
        await tap(1); // circle: resume
        await game.until(() => window.apexisTest.state === 'playing');
        await game.ticks(20);

        await standAndAim(page, stage.clear, 'chest');
        await pad('button', 6, 1); // L2
        await game.ticks(20);
        await standAndAim(page, stage.clear, 'chest');
        await pullTrigger();
        await pad('button', 6, 0);
        state = await game.inspect();
        assert.ok(['body', 'limb', 'head'].includes(state.sim.lastShot.result), JSON.stringify(state.sim.lastShot));
        assert.equal(state.sim.opponent.health, 100 - state.sim.lastShot.damage);

        await takeAHit(page);
        state = await game.inspect();
        assert.ok(state.sim.health < 100 && state.sim.stats.damageTaken > 0);

        await winDrill(page, 'pad');
        await game.until(() => window.apexisTest.state === 'results');
        await whileGuarded(page, () => tap(0)); // too soon: a jump still being pressed as the drill ends is ignored
        state = await game.inspect();
        assert.equal(state.state, 'results');
        assert.equal(state.sim.phase, 'won');
        assert.match(await text(page, '#menu'), /Drill complete/);
        await page.waitForTimeout(900);
        await tap(0); // Restart has the focus
        await game.until(() => window.apexisTest.state === 'playing');
        state = await game.inspect();
        assert.deepEqual([state.restarts, state.sim.stats.shots, state.sim.health, state.device], [1, 0, 100, 'gamepad']);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('losing focus or hiding the tab pauses, releases held input and never replays the gap', async () => {
    const game = await boot();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        for (const interrupt of ['blur', 'hidden']) {
            await page.keyboard.down('KeyW');
            await page.mouse.down();
            await game.ticks(12);
            await page.evaluate((kind) => {
                if (kind === 'blur') window.dispatchEvent(new Event('blur'));
                else {
                    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
                    document.dispatchEvent(new Event('visibilitychange'));
                }
            }, interrupt);
            await game.until(() => window.apexisTest.state === 'paused');
            const paused = await game.inspect();
            assert.match(await text(page, '#menu'), interrupt === 'blur' ? /lost focus/ : /tab was hidden/);
            await page.waitForTimeout(1200);
            await page.evaluate(() => { delete document.visibilityState; });
            const resumedAt = Date.now();
            await click(game, 'Resume');
            await game.until(() => window.apexisTest.state === 'playing');
            await game.frames(2);
            const after = await game.inspect();
            const elapsedTicks = ((Date.now() - resumedAt) / 1000) * 60;
            assert.ok(after.sim.tick - paused.sim.tick <= elapsedTicks + 5, `no backlog: ${after.sim.tick - paused.sim.tick} ticks ran for ${elapsedTicks.toFixed(0)} ticks of real time`);
            await game.ticks(20);
            const later = await game.inspect();
            assert.equal(later.sim.weapon.shots, paused.sim.weapon.shots, 'the held button does not keep firing');
            assert.ok(Math.abs(later.sim.player.z - after.sim.player.z) < 0.15, 'the held key does not keep walking');
            await page.keyboard.up('KeyW');
            await page.mouse.up();
        }
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('resizing keeps the canvas sharp and the picture intact', async () => {
    const game = await boot();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        for (const [width, height] of [[800, 450], [360, 640], [640, 200], [480, 270]]) {
            await page.setViewportSize({ width, height });
            await game.frames(4);
            const size = await page.evaluate(() => ({ width: document.getElementById('view').width, height: document.getElementById('view').height, ratio: window.devicePixelRatio }));
            assert.deepEqual([size.width, size.height], [Math.round(width * size.ratio), Math.round(height * size.ratio)]);
            assertScene(await picture(page), `${width}x${height}`);
        }
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('a lost graphics context pauses the drill and every resource is rebuilt', async () => {
    const game = await boot();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        await game.ticks(10);
        const before = await game.inspect();
        const view = await picture(page);
        await page.evaluate(() => window.apexisTest.device.loseContext());
        await game.until(() => window.apexisTest.device.lost && window.apexisTest.state === 'paused');
        assert.match(await text(page, '#menu'), /graphics device was lost/);
        await game.frames(10);
        await page.evaluate(() => window.apexisTest.device.restoreContext());
        await game.until(() => !window.apexisTest.device.lost);
        await game.frames(5);
        await page.keyboard.press('Enter');
        await game.until(() => window.apexisTest.state === 'playing');
        await game.ticks(5);
        const after = await game.inspect();
        assert.deepEqual([after.gpu.buffers, after.gpu.textures, after.gpu.pipelines, after.gpu.bindGroups], [before.gpu.buffers, before.gpu.textures, before.gpu.pipelines, before.gpu.bindGroups]);
        const restored = await picture(page);
        assertScene(restored, 'after restoring');
        assert.ok(changed(view, restored) < 0.15, 'the same view looks the same again');
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('without WebGL 2 the page says so, and no other renderer is tried', async () => {
    const game = await boot({
        noWait: true,
        initScript: () => {
            const original = HTMLCanvasElement.prototype.getContext;
            window.requestedContexts = [];
            HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
                window.requestedContexts.push(type);
                return type === '2d' ? original.call(this, type, ...rest) : null;
            };
        },
    });
    try {
        await game.page.waitForSelector('#boot-error', { state: 'visible' });
        assert.match(await text(game.page, '#boot-error'), /needs WebGL 2.*APEXIS build/s);
        const contexts = await game.page.evaluate(() => window.requestedContexts);
        assert.deepEqual([...new Set(contexts.filter((t) => t !== '2d'))], ['webgl2']);
        assert.equal(await game.page.evaluate(() => typeof window.apexisTest), 'undefined');
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

/**
 * Chromium writes localStorage to disk some seconds after the page does, and closing it sooner
 * under load can lose the write. A restart is only meaningful once the value is on disk.
 */
async function waitForDisk(dir, text, timeoutMs = 60000) {
    const holds = (d) => fs.readdirSync(d, { withFileTypes: true }).some((entry) => {
        const full = path.join(d, entry.name);
        if (entry.isDirectory()) return holds(full);
        return full.includes('Local Storage') && fs.readFileSync(full).includes(text);
    });
    for (const end = Date.now() + timeoutMs; !holds(dir);) {
        assert.ok(Date.now() < end, `the browser never wrote ${text} to its profile`);
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
}

test('damaged settings are reported and kept, changed settings survive a browser restart', async () => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'apexis-profile-'));
    const seed = () => { if (!localStorage.getItem('apexis.drill.settings') && !localStorage.getItem('apexis.drill.settings.bad')) localStorage.setItem('apexis.drill.settings', '{broken'); };
    try {
        const first = await boot({ profile, initScript: seed });
        try {
            const { page } = first;
            assert.match(await text(page, '#menu .note'), /Settings: .*not readable/);
            assert.equal(await page.evaluate(() => localStorage.getItem('apexis.drill.settings.bad')), '{broken');
            await click(first, 'Settings');
            await page.keyboard.press('ArrowRight');
            await page.keyboard.press('ArrowRight');
            assert.equal(await page.evaluate(() => window.apexisTest.settings.look.mouseSensX), 1.1);
            assert.match(await page.evaluate(() => localStorage.getItem('apexis.drill.settings')), /"mouseSensX":1\.1/, 'saved at once');
            assert.deepEqual(first.errors, []);
            // leaving the page stops the rendering and has the browser write storage out
            await page.goto('about:blank');
            await waitForDisk(profile, '"mouseSensX":1.1');
        } finally {
            await first.close();
        }
        const second = await boot({ profile }); // no seeding: this is the player coming back
        try {
            const { page } = second;
            assert.equal(await page.evaluate(() => window.apexisTest.settings.look.mouseSensX), 1.1, 'kept');
            assert.equal(await page.evaluate(() => window.apexisTest.input.look.mouseSensX), 1.1, 'and applied');
            assert.equal(await page.evaluate(() => window.apexisTest.settingsProblems.length), 0);
        } finally {
            await second.close();
        }
    } finally {
        fs.rmSync(profile, { recursive: true, force: true });
    }
});

test('a browser that refuses storage still plays, and says settings cannot be saved', async () => {
    const game = await boot({
        initScript: () => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('denied'); } }); },
    });
    try {
        assert.match(await text(game.page, '#menu .note'), /Settings cannot be saved/);
        await startWithKeyboard(game);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('twenty restarts leave the same live resources, and teardown releases them all', async () => {
    const game = await boot();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        const measure = () => page.evaluate(() => {
            const a = window.apexisTest, s = a.device.stats;
            return { buffers: s.buffers, textures: s.textures, pipelines: s.pipelines, bindGroups: s.bindGroups, bufferBytes: s.bufferBytes, textureBytes: s.textureBytes, listeners: a.scope.size, elements: document.getElementById('hud').getElementsByTagName('*').length };
        });
        let warm = null;
        for (let i = 1; i <= 21; i++) {
            await page.mouse.down();
            await game.ticks(8);
            await page.mouse.up();
            await page.keyboard.press('KeyP');
            await game.until(() => window.apexisTest.state === 'paused');
            await page.keyboard.press('ArrowDown'); // Restart drill
            await page.keyboard.press('Enter');
            await game.until(() => window.apexisTest.state === 'playing');
            assert.equal((await game.inspect()).restarts, i);
            if (i === 1) { await game.ticks(3); warm = await measure(); }
        }
        await game.ticks(3);
        assert.deepEqual(await measure(), warm);
        await game.until(() => window.apexisTest.audio.live === 0);
        const left = await page.evaluate(() => {
            const a = window.apexisTest;
            a.destroy();
            const s = a.device.stats;
            return { buffers: s.buffers, textures: s.textures, pipelines: s.pipelines, bindGroups: s.bindGroups, listeners: a.scope.size };
        });
        assert.deepEqual(left, { buffers: 0, textures: 0, pipelines: 0, bindGroups: 0, listeners: 0 });
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('the artifact used above is current', async () => {
    const { buildPage } = await import('../apexis/build.js');
    assert.equal(buildPage().sourceHash, (await build()).sourceHash);
});

test('a browser without gamepads or mouse capture is told so, and still plays', async () => {
    const game = await boot({ initScript: () => {
        Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, value: undefined });
        Object.defineProperty(Element.prototype, 'requestPointerLock', { configurable: true, value: undefined });
    } });
    const { page } = game;
    try {
        const status = await page.evaluate(() => window.apexisTest.statusText());
        assert.match(status, /no gamepad support/);
        assert.match(status, /Mouse capture unavailable: the view follows the pointer/);
        assert.doesNotMatch(status, /press any button/);
        await startWithKeyboard(game);
        const before = (await game.inspect()).sim.shotCount;
        await page.mouse.down();
        await game.ticks(2);
        await page.mouse.up();
        await game.until((n) => window.apexisTest.sim.shotSerial > n, before);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});
