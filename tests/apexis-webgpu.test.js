// The WebGPU backend on the built file, with SwiftShader's software adapter: drawing, parity with
// WebGL 2, fallback when it cannot start, device loss, and switching renderers while running.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./apexis-harness.js');

after(closeBrowser);

// SwiftShader's WebGPU takes hundreds of milliseconds a frame at full quality, long enough for
// presses to count as stale, so behaviour tests draw light: no shadows, half resolution.
const light = () => localStorage.setItem('apexis.drill.settings', JSON.stringify({ version: 1, video: { shadows: false, renderScale: 0.5 } }));
const webgpu = ({ initScript = [], ...options } = {}) => boot({
    webgpu: true, hash: '#test&seed=7&backend=webgpu', viewport: { width: 320, height: 180 }, initScript: [light, ...[].concat(initScript)], ...options,
});
const statusText = (page) => page.evaluate(() => window.apexisTest.statusText());
const renderer = async (game) => (await game.inspect()).renderer;

async function startWithKeyboard(game) {
    await game.page.keyboard.press('Enter');
    await game.until(() => window.apexisTest.state === 'playing');
    await game.page.mouse.move(240, 135);
    await game.ticks(4);
}
/** Presses a key until it takes: a slow software frame can make one press stale. */
async function pressUntil(game, key, done) {
    for (let i = 0; i < 10; i++) {
        await game.page.keyboard.press(key);
        await game.frames(3);
        if (await game.page.evaluate(done)) return;
    }
    assert.fail(`${key} had no effect`);
}
/** Draws the current scene and returns how many pixels of the canvas are not near black. */
const litPixels = (page) => page.evaluate(() => {
    const a = window.apexisTest;
    a.draw(performance.now(), 0);
    const copy = document.createElement('canvas');
    copy.width = a.canvas.width;
    copy.height = a.canvas.height;
    const context = copy.getContext('2d');
    context.drawImage(a.canvas, 0, 0); // in the same task as the draw, before it is shown
    const data = context.getImageData(0, 0, copy.width, copy.height).data;
    let lit = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 60) lit++;
    return lit / (copy.width * copy.height);
});
/** Clicks the fire button once and waits for the shot to be simulated. */
async function fireOnce(game) {
    const before = (await game.inspect()).sim.shotCount;
    await game.page.mouse.down();
    await game.ticks(2);
    await game.page.mouse.up();
    await game.until((n) => window.apexisTest.sim.shotSerial > n, before);
}

test('asking for WebGPU draws the drill with it, offline, without a validation error', async () => {
    const game = await webgpu();
    const { page } = game;
    try {
        assert.equal(await renderer(game), 'webgpu');
        const caps = await page.evaluate(() => window.apexisTest.device.caps);
        assert.equal(caps.zeroToOneDepth, true);
        assert.match(await statusText(page), /Renderer: WebGPU/);
        await startWithKeyboard(game);
        await fireOnce(game);
        await pressUntil(game, 'KeyR', () => !!window.apexisTest.sim.weapon.reload);
        await page.keyboard.press('F4'); // hitboxes, so the line pass draws too
        await game.frames(3);
        const state = await game.inspect();
        assert.ok(state.gpu.drawCalls >= 5, `${state.gpu.drawCalls} draw calls`);
        assert.equal(state.gpu.errors, 0);
        assert.equal(game.requests.length, 1, `only the page itself is loaded: ${game.requests.join(', ')}`);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

/** Renders one fixed view of the arena, an actor, effects, lines and a view model; returns pixels. */
async function capture(backend) {
    const game = await boot({ webgpu: true, hash: `#test&seed=7&backend=${backend}`, viewport: { width: 640, height: 360 } });
    try {
        await game.frames(3);
        const shot = await game.page.evaluate(() => {
            const a = window.apexisTest, sim = a.createSim(7);
            sim.opponent.deploy(2, 0);
            const spawn = sim.eye();
            Object.assign(sim.opponent.body, { x: spawn.x - 2, y: 0, z: spawn.z - 4 });
            sim.opponent.updateParts();
            const o = sim.opponent.body;
            const camera = { x: spawn.x, y: spawn.y, z: spawn.z, yaw: Math.atan2(-(o.x - spawn.x), -(o.z - spawn.z)) - 0.2, pitch: -0.08, fovY: 1.2, near: 0.05, far: 200 };
            const f = [-Math.sin(camera.yaw), -Math.cos(camera.yaw)];
            const ahead = (d, y, side = 0) => ({ x: spawn.x + f[0] * d - f[1] * side, y, z: spawn.z + f[1] * d + f[0] * side });
            a.effects.clear();
            a.effects.muzzle(ahead(3, 1.3, -0.8), 0.25);
            a.effects.tracer(ahead(2, 1.4, 0.9), ahead(14, 1.2, 0.3));
            a.effects.impact(ahead(5, 0.02, 0.4), { x: 0, y: 1, z: 0 }, 'metal');
            a.effects.update(1 / 120);
            a.lines.clear();
            a.lines.box(ahead(6, 1.0, -1.5), { x: 0.4, y: 0.4, z: 0.4 }, null, [0.2, 1, 0.3]);
            const viewParts = [{ shape: 'box', material: 'armor', c: { x: 0.18, y: -0.16, z: -0.45 }, half: { x: 0.04, y: 0.05, z: 0.18 }, q: { x: 0, y: 0, z: 0, w: 1 } }];
            a.renderer.render({ camera, time: 0, parts: sim.opponent.parts, viewParts, effects: a.effects, lines: a.lines, flash: null });
            const copy = document.createElement('canvas');
            copy.width = a.canvas.width;
            copy.height = a.canvas.height;
            const context = copy.getContext('2d');
            context.drawImage(a.canvas, 0, 0); // in the same task as the render, before it is shown
            const data = context.getImageData(0, 0, copy.width, copy.height).data;
            let binary = '';
            for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
            return { kind: a.device.kind, width: copy.width, height: copy.height, pixels: btoa(binary), frame: a.device.lastFrame };
        });
        assert.deepEqual(game.errors, []);
        return { ...shot, pixels: Buffer.from(shot.pixels, 'base64') };
    } finally {
        await game.close();
    }
}

test('WebGPU and WebGL 2 draw the same scene the same way', async () => {
    const gl = await capture('webgl2'), gpu = await capture('webgpu');
    assert.equal(gl.kind, 'webgl2');
    assert.equal(gpu.kind, 'webgpu');
    assert.deepEqual([gpu.width, gpu.height], [gl.width, gl.height]);
    assert.deepEqual([gpu.frame.drawCalls, gpu.frame.triangles, gpu.frame.lines], [gl.frame.drawCalls, gl.frame.triangles, gl.frame.lines]);
    const count = gl.width * gl.height;
    let sum = 0, differing = 0, lit = 0;
    for (let i = 0; i < count; i++) {
        let worst = 0;
        for (let c = 0; c < 3; c++) {
            const d = Math.abs(gl.pixels[i * 4 + c] - gpu.pixels[i * 4 + c]);
            sum += d;
            worst = Math.max(worst, d);
        }
        if (worst > 24) differing++;
        if (gpu.pixels[i * 4] + gpu.pixels[i * 4 + 1] + gpu.pixels[i * 4 + 2] > 60) lit++;
    }
    assert.ok(lit > count * 0.6, 'the picture is not blank');
    assert.ok(sum / count / 3 < 1, `mean difference ${(sum / count / 3).toFixed(3)} of 255`);
    assert.ok(differing < count * 0.01, `${(100 * differing / count).toFixed(2)}% of pixels differ by more than 24`);
});

for (const [name, script] of [
    ['no WebGPU in the browser', () => Object.defineProperty(Navigator.prototype, 'gpu', { configurable: true, get: () => undefined })],
    ['no usable adapter', () => { navigator.gpu.requestAdapter = async () => null; }],
    ['a device that cannot be opened', () => {
        const request = navigator.gpu.requestAdapter.bind(navigator.gpu);
        navigator.gpu.requestAdapter = async (options) => {
            const adapter = await request(options);
            adapter.requestDevice = async () => { throw new Error('the driver said no'); };
            return adapter;
        };
    }],
    ['a shader the GPU rejects', () => {
        const create = GPUDevice.prototype.createShaderModule;
        GPUDevice.prototype.createShaderModule = function (d) {
            return create.call(this, d.label === 'lit' ? { ...d, code: 'this is not WGSL' } : d);
        };
    }],
]) {
    test(`with ${name}, the drill runs on WebGL 2 and says why`, async () => {
        const game = await webgpu({ initScript: script });
        const { page } = game;
        try {
            assert.equal(await renderer(game), 'webgl2');
            assert.match(await statusText(page), /Renderer: WebGL 2 · .*WebGPU is unavailable/);
            assert.equal(await page.evaluate(() => document.querySelectorAll('canvas#view').length), 1);
            await startWithKeyboard(game);
            await fireOnce(game);
            assert.ok(await litPixels(page) > 0.6, 'the picture is drawn');
            assert.deepEqual(game.errors.filter((e) => !/WebGPU/.test(e)), []);
        } finally {
            await game.close();
        }
    });
}

test('a lost WebGPU device pauses the drill and every resource is rebuilt', async () => {
    const game = await webgpu();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        const before = (await game.inspect()).gpu;
        await page.evaluate(() => window.apexisTest.device.loseContext());
        await game.until(() => window.apexisTest.device.lost && window.apexisTest.state === 'paused');
        await game.frames(5);
        await page.evaluate(() => window.apexisTest.device.restoreContext());
        await game.until(() => !window.apexisTest.device.lost);
        await game.frames(3);
        const state = await game.inspect();
        assert.equal(state.renderer, 'webgpu');
        assert.deepEqual([state.gpu.buffers, state.gpu.textures, state.gpu.pipelines, state.gpu.bindGroups],
            [before.buffers, before.textures, before.pipelines, before.bindGroups]);
        assert.ok(await litPixels(page) > 0.6, 'drawing again');
        await page.keyboard.press('Enter'); // Resume
        await game.until(() => window.apexisTest.state === 'playing');
        await game.page.mouse.move(240, 135);
        await fireOnce(game);
        assert.equal((await game.inspect()).gpu.errors, 0);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('when WebGPU cannot be restored, the drill carries on with WebGL 2', async () => {
    const game = await webgpu();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        await page.evaluate(() => { window.oldDevice = window.apexisTest.device; window.oldDevice.loseContext(); });
        await game.until(() => window.apexisTest.state === 'paused');
        await page.evaluate(() => window.oldDevice.restoreContext({ fail: true }));
        await game.until(() => window.apexisTest.device.kind === 'webgl2');
        await game.frames(3);
        assert.match(await statusText(page), /Renderer: WebGL 2 · WebGPU stopped working/);
        assert.equal(await page.evaluate(() => document.querySelectorAll('canvas#view').length), 1);
        assert.equal((await game.inspect()).state, 'paused');
        const old = await page.evaluate(() => window.oldDevice.stats);
        assert.deepEqual([old.buffers, old.textures, old.pipelines, old.bindGroups], [0, 0, 0, 0], 'the old device is released');
        await page.keyboard.press('Enter');
        await game.until(() => window.apexisTest.state === 'playing');
        // the mouse works on the new canvas
        await game.page.mouse.click(240, 135);
        await game.ticks(4);
        await fireOnce(game);
        assert.deepEqual(game.errors.filter((e) => !/WebGPU/.test(e)), []);
    } finally {
        await game.close();
    }
});

test('the renderer setting switches backends while the game runs, and is remembered', async () => {
    const game = await boot({ webgpu: true, viewport: { width: 320, height: 180 }, initScript: light });
    const { page } = game;
    try {
        assert.equal(await renderer(game), 'webgl2', 'automatic means WebGL 2');
        await page.getByRole('button', { name: 'Settings' }).click();
        const next = page.locator('#menu button', { hasText: 'Renderer' }).locator('.step', { hasText: '›' });
        const choice = () => page.evaluate(() => window.apexisTest.settings.video.backend);
        const choose = async (value) => {
            for (let i = 0; i < 3 && await choice() !== value; i++) await next.click();
            assert.equal(await choice(), value);
        };
        await choose('webgpu');
        await game.until(() => window.apexisTest.device.kind === 'webgpu' && !window.apexisTest.switching);
        await game.frames(3);
        assert.equal((await game.inspect()).menu, 'settings', 'the menu stays open');
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('apexis.drill.settings')).video.backend), 'webgpu');
        await choose('webgl2');
        await game.until(() => window.apexisTest.device.kind === 'webgl2' && !window.apexisTest.switching);
        await choose('webgpu');
        await game.until(() => window.apexisTest.device.kind === 'webgpu' && !window.apexisTest.switching);
        assert.equal(await page.evaluate(() => document.querySelectorAll('canvas#view').length), 1);
        await page.keyboard.press('Escape'); // back to the title
        await startWithKeyboard(game);
        await fireOnce(game);
        assert.equal((await game.inspect()).gpu.errors, 0);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});
