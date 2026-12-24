// The Night Yard in the built file: chosen on the title screen, played with keyboard, mouse and a
// simulated gamepad, drawn by both renderers, and switched back and forth without leaking.
//
// "Test hook" means window.apexisTest (#test): it reads state, and where noted places the player
// or a sentry. Moving, firing and menus go through the same input path a player uses.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./apexis-harness.js');

after(closeBrowser);

const text = (page, selector) => page.evaluate((s) => document.querySelector(s)?.textContent || '', selector);
const NIGHT = '#test&seed=7&arena=night';

/** Live GPU resources and listeners. */
const resources = (page) => page.evaluate(() => {
    const a = window.apexisTest, s = a.device.stats;
    return { buffers: s.buffers, textures: s.textures, pipelines: s.pipelines, bindGroups: s.bindGroups, bufferBytes: s.bufferBytes, textureBytes: s.textureBytes, listeners: a.scope.size };
});

async function startWithKeyboard(game) {
    await game.page.keyboard.press('Enter');
    await game.until(() => window.apexisTest.state === 'playing');
    await game.page.mouse.move(240, 135);
    await game.ticks(6);
}

/** One trigger pull, then the tick that simulates it. */
async function pull(game) {
    const before = (await game.inspect()).sim.shotCount;
    await game.page.mouse.down();
    await game.page.mouse.up();
    await game.until((n) => window.apexisTest.sim.shotSerial > n, before);
}

test('the arena is chosen on the title screen, stays chosen, and switching leaks nothing', async () => {
    const game = await boot();
    const { page } = game;
    try {
        assert.match(await text(page, '#menu'), /Cover Fire.*Start drill/s);
        await game.frames(3);
        const cover = await resources(page);
        await page.keyboard.press('ArrowUp'); // the arena choice, above Start
        await page.keyboard.press('ArrowRight');
        assert.match(await text(page, '#menu'), /Night Yard.*Start mission/s);
        assert.equal((await game.inspect()).scenario, 'night');
        assert.match(await page.evaluate(() => localStorage.getItem('apexis.drill.scenario')), /"night"/, 'remembered');
        await game.frames(3);
        const night = await resources(page);
        assert.ok((await game.inspect()).gpu.drawCalls > 0);
        for (let i = 0; i < 8; i++) {
            await page.keyboard.press('ArrowRight'); // the focus stays on the choice
            await game.frames(2);
            assert.deepEqual(await resources(page), i % 2 ? night : cover, `switch ${i + 2}`);
        }
        assert.equal((await game.inspect()).scenario, 'night');
        assert.equal(game.requests.length, 1, `only the page itself is loaded: ${game.requests.join(', ')}`);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('a stored choice opens the Night Yard; keyboard play moves, crouches, fires and replays exactly', async () => {
    const game = await boot({ initScript: () => localStorage.setItem('apexis.drill.scenario', JSON.stringify({ version: 1, id: 'night' })) });
    const { page } = game;
    try {
        assert.equal((await game.inspect()).scenario, 'night');
        await startWithKeyboard(game);
        assert.match(await text(page, '#hud .kills'), /Sentries 0 \/ 3/);
        assert.equal(await page.evaluate(() => document.querySelector('#hud .stealth').hidden), false, 'the stealth readout shows');
        const from = (await game.inspect()).sim.player;
        await page.keyboard.down('KeyW');
        await game.ticks(40);
        await page.keyboard.up('KeyW');
        await page.keyboard.down('KeyC'); // crouch is held
        await game.ticks(20);
        let state = await game.inspect();
        assert.ok(Math.hypot(state.sim.player.x - from.x, state.sim.player.z - from.z) > 1, 'walked');
        assert.ok(state.sim.player.crouch > 0.9, 'crouched');
        await pull(game);
        await page.keyboard.up('KeyC');
        state = await game.inspect();
        assert.equal(state.sim.weapon.shots, 1);
        assert.ok(state.sim.lastShot, 'the shot is recorded');

        await page.keyboard.press('KeyI');
        await game.until(() => window.apexisTest.state === 'inspector');
        assert.match(await text(page, '#menu'), /trigger press/);
        await page.keyboard.press('Escape');
        await game.until(() => window.apexisTest.state === 'paused');
        assert.match(await text(page, '#menu'), /Night Yard.*Restart mission/s);
        const replay = await page.evaluate(() => window.apexisTest.verifyReplayNow());
        assert.deepEqual([replay.ok, replay.divergence], [true, null]);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('taking all three sentries wins the mission, and a restart is clean', async () => {
    const game = await boot({ hash: NIGHT });
    const { page } = game;
    try {
        await startWithKeyboard(game);
        for (let i = 0; i < 3; i++) {
            // test hook: bring sentry i three metres in front of the player, then aim at its head
            await page.evaluate((i) => {
                const a = window.apexisTest, s = a.sim, unit = s.units[i];
                s.health = 100;
                const f = { x: -Math.sin(s.spawnYaw), z: -Math.cos(s.spawnYaw) };
                unit.body.reset({ x: s.player.x + f.x * 3, y: 0, z: s.player.z + f.z * 3 });
                unit.health = 1;
                unit.updateParts();
                const head = unit.parts.find((p) => p.name === 'head').c, eye = s.eye();
                const d = { x: head.x - eye.x, y: head.y - eye.y, z: head.z - eye.z };
                a.input.setView(Math.atan2(-d.x, -d.z) - s.weapon.recoilYaw, Math.atan2(d.y, Math.hypot(d.x, d.z)) - s.weapon.recoilPitch);
            }, i);
            await pull(game);
            await game.until((n) => window.apexisTest.sim.stats.kills > n, i);
            await game.ticks(20); // recoil settles
        }
        await game.until(() => window.apexisTest.state === 'results');
        const report = await text(page, '#menu');
        assert.match(report, /Yard cleared/);
        assert.match(report, /Sentries3 \/ 3/);
        assert.match(report, /Ever spotted/);
        assert.ok(await page.evaluate(() => localStorage.getItem('apexis.nightyard.best')), 'its own best score');

        await page.waitForTimeout(900); // the results ignore presses at first
        await page.getByRole('button', { name: 'Restart' }).first().click();
        await game.until(() => window.apexisTest.state === 'playing');
        await game.ticks(6);
        const state = await game.inspect();
        assert.deepEqual([state.sim.stats.kills, state.sim.stats.shots, state.sim.health], [0, 0, 100]);
        assert.ok(state.sim.units.every((u) => u.alive), 'all three are back');
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('simulated gamepad: choose the Night Yard, walk, aim, fire and pause', async () => {
    const game = await boot({ gamepad: true });
    const { page } = game;
    const pad = (fn, ...args) => page.evaluate(([f, a]) => window.fakePad[f](...a), [fn, args]);
    const tap = async (button) => { await pad('button', button, 1); await game.frames(3); await pad('button', button, 0); await game.frames(3); };
    try {
        await pad('connect');
        await tap(12); // d-pad up: the arena choice
        await tap(15); // d-pad right: Night Yard
        await tap(13); // d-pad down: Start mission
        await tap(0);
        await game.until(() => window.apexisTest.state === 'playing');
        let state = await game.inspect();
        assert.deepEqual([state.scenario, state.device], ['night', 'gamepad']);
        const from = state.sim.player;
        await pad('axis', 1, -1);
        await game.ticks(30);
        await pad('axis', 1, 0);
        state = await game.inspect();
        assert.ok(Math.hypot(state.sim.player.x - from.x, state.sim.player.z - from.z) > 0.8, 'left stick walks');
        await pad('button', 6, 1); // L2
        await game.until(() => window.apexisTest.sim.weapon.adsT > 0.99);
        await pad('button', 7, 1);
        await game.ticks(4);
        await pad('button', 7, 0);
        await pad('button', 6, 0);
        assert.ok((await game.inspect()).sim.weapon.shots >= 1, 'R2 fires');
        await tap(9); // options
        await game.until(() => window.apexisTest.state === 'paused');
        assert.match(await text(page, '#menu'), /Night Yard/);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

/** Draws one fixed view of the yard with its sentries; returns RGBA pixels. */
async function capture(backend) {
    const game = await boot({ webgpu: true, hash: `${NIGHT}&backend=${backend}`, viewport: { width: 640, height: 360 } });
    try {
        await game.frames(3);
        const shot = await game.page.evaluate(() => {
            const a = window.apexisTest, sim = a.createSim(7);
            const camera = { x: -2, y: 2.4, z: 13, yaw: -0.1, pitch: -0.12, fovY: 1.2, near: 0.05, far: 200 };
            a.effects.clear();
            a.lines.clear();
            a.renderer.render({ camera, time: 0, parts: sim.units.flatMap((u) => u.parts), viewParts: [], effects: a.effects, lines: a.lines, flash: null });
            const copy = document.createElement('canvas');
            copy.width = a.canvas.width;
            copy.height = a.canvas.height;
            const context = copy.getContext('2d');
            context.drawImage(a.canvas, 0, 0); // in the same task as the render, before it is shown
            const data = context.getImageData(0, 0, copy.width, copy.height).data;
            let binary = '';
            for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
            return { kind: a.device.kind, width: copy.width, height: copy.height, pixels: btoa(binary), errors: a.device.errors ? a.device.errors.length : 0 };
        });
        assert.deepEqual(game.errors, []);
        return { ...shot, pixels: Buffer.from(shot.pixels, 'base64') };
    } finally {
        await game.close();
    }
}

test('WebGPU and WebGL 2 draw the Night Yard, with its five lamps, the same way', async () => {
    const gl = await capture('webgl2'), gpu = await capture('webgpu');
    assert.deepEqual([gl.kind, gpu.kind, gpu.errors], ['webgl2', 'webgpu', 0]);
    const count = gl.width * gl.height;
    let sum = 0, off = 0, lit = 0;
    for (let i = 0; i < count; i++) {
        let worst = 0;
        for (let c = 0; c < 3; c++) {
            const d = Math.abs(gl.pixels[i * 4 + c] - gpu.pixels[i * 4 + c]);
            sum += d;
            worst = Math.max(worst, d);
        }
        if (worst > 24) off++;
        if (gpu.pixels[i * 4] + gpu.pixels[i * 4 + 1] + gpu.pixels[i * 4 + 2] > 60) lit++;
    }
    assert.ok(lit > count * 0.2, `the yard is visible (${(100 * lit / count).toFixed(0)}% lit)`);
    assert.ok(sum / count / 3 < 0.3, `mean difference ${(sum / count / 3).toFixed(3)} of 255`);
    assert.ok(off < count * 0.005, `${(100 * off / count).toFixed(2)}% of pixels differ by more than 24`);
});

test('after switching on the title screen, the Night Yard is what is played: walls, sky, lamps, HUD, echo, best score', async () => {
    const game = await boot(); // opens on Cover Fire
    const { page } = game;
    try {
        await page.keyboard.press('ArrowUp');
        await page.keyboard.press('ArrowRight'); // Night Yard
        await page.keyboard.press('ArrowDown');
        await startWithKeyboard(game);
        const played = await page.evaluate(() => {
            const a = window.apexisTest;
            return {
                wall: a.world.colliders.some((c) => c.id === 'shed-roof'),
                sun: a.renderer.environment.sunIntensity,
                lamp: a.renderer.lights[0].position,
                stealthShown: !document.querySelector('#hud .stealth').hidden,
                best: a.bestStore.key,
            };
        });
        assert.deepEqual(played, { wall: true, sun: 0.16, lamp: [0, 3.2, -12], stealthShown: true, best: 'apexis.nightyard.best' });

        // the shed rings while the listener is in it, and stops when the mission is left
        const room = () => page.evaluate(() => window.apexisTest.audio.room);
        await page.evaluate(() => window.apexisTest.sim.player.reset({ x: 0, y: 0, z: -12 })); // test hook
        await game.ticks(6);
        assert.equal(await room(), 0.45);
        await page.keyboard.press('Escape');
        await game.until(() => window.apexisTest.state === 'paused');
        await page.evaluate(() => window.apexisTest.quit()); // test hook: the pause menu's quit
        await game.frames(5);
        assert.equal(await room(), 0);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('the stealth readout covers no other part of the HUD, down to a small window', async () => {
    const game = await boot({ hash: NIGHT });
    const { page } = game;
    try {
        await startWithKeyboard(game);
        const sizes = [[1280, 720], [860, 900], [800, 600], [844, 390], [640, 360], [480, 640], [480, 270], [360, 360]];
        for (const [width, height] of sizes) {
            await page.setViewportSize({ width, height });
            await game.frames(2);
            const over = await page.evaluate(() => {
                const a = window.apexisTest;
                a.hud.showBanner('Stay in the dark', 60);
                const box = (s) => document.querySelector(s).getBoundingClientRect();
                const found = [];
                // a short message, and about the longest there is
                for (const toast of ['Spotted', 'Controller connected: Sony Interactive Entertainment Wireless Contro']) {
                    a.hud.showToast(toast, 60);
                    const mine = box('#hud .stealth');
                    const cross = [...document.querySelectorAll('#hud .crosshair i')].map((e) => e.getBoundingClientRect());
                    const others = ['#hud .health', '#hud .ammo', '#hud .top', '#hud .banner', '.toast'].map((s) => [s, box(s)]);
                    for (const r of cross) others.push(['crosshair', r]);
                    for (const [name, r] of others) {
                        if (Math.min(r.right, mine.right) - Math.max(r.left, mine.left) > 0.5
                            && Math.min(r.bottom, mine.bottom) - Math.max(r.top, mine.top) > 0.5) found.push(name);
                    }
                }
                return [...new Set(found)];
            });
            assert.deepEqual(over, [], `${width}x${height}`);
        }
        // a side panel (the replay's, or calibration's) takes the right: the readout moves clear
        await page.evaluate(() => window.apexisTest.pause('test'));
        for (const [width, height] of [[800, 450], [640, 360], [480, 270]]) {
            await page.setViewportSize({ width, height });
            await page.evaluate(() => window.apexisTest.startCalibration('pause'));
            await game.until(() => window.apexisTest.state === 'calibrating' && window.apexisTest.menu.screen.className === 'corner');
            await game.frames(2);
            const overlap = await page.evaluate(() => {
                const mine = document.querySelector('#hud .stealth').getBoundingClientRect();
                const panel = document.querySelector('#menu.corner .panel').getBoundingClientRect();
                return { width: mine.width, shared: Math.max(0, Math.min(panel.right, mine.right) - Math.max(panel.left, mine.left))
                    * Math.max(0, Math.min(panel.bottom, mine.bottom) - Math.max(panel.top, mine.top)) };
            });
            assert.ok(overlap.width > 0 && overlap.shared === 0, `${width}x${height}: ${JSON.stringify(overlap)}`);
            await page.evaluate(() => window.apexisTest.cancelCalibration());
        }

        // Cover Fire has no readout, so its messages stay where they always were
        await page.setViewportSize({ width: 800, height: 600 });
        const messageBottom = () => page.evaluate(() => getComputedStyle(document.querySelector('.toast')).bottom);
        assert.equal(await messageBottom(), '146px');
        await page.evaluate(() => { const a = window.apexisTest; a.quit(); a.selectScenario('cover'); a.startDrill({ fromClick: false }); });
        await game.frames(3);
        assert.equal(await page.evaluate(() => window.apexisTest.hud.stealth.hidden), true);
        assert.equal(await messageBottom(), '100px');
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});
