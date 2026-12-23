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
/** Draws the current scene and returns the canvas pixels, RGBA. */
const pixels = async (page) => Buffer.from(await page.evaluate(() => {
    const a = window.apexisTest;
    a.draw(performance.now(), 0);
    const copy = document.createElement('canvas');
    copy.width = a.canvas.width;
    copy.height = a.canvas.height;
    const context = copy.getContext('2d');
    context.drawImage(a.canvas, 0, 0); // in the same task as the draw, before it is shown
    const data = context.getImageData(0, 0, copy.width, copy.height).data;
    let binary = '';
    for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
    return btoa(binary);
}), 'base64');
/** How much of the canvas is not near black. */
const litPixels = async (page) => {
    const data = await pixels(page);
    let lit = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] + data[i + 1] + data[i + 2] > 60) lit++;
    return lit / (data.length / 4);
};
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
        assert.equal(caps.software, true, 'SwiftShader is a stand-in adapter');
        assert.match(await statusText(page), /software/);
        await startWithKeyboard(game);
        await fireOnce(game);
        await pressUntil(game, 'KeyR', () => !!window.apexisTest.sim.weapon.reload);
        await page.keyboard.press('F4'); // hitboxes, so the line pass draws too
        await game.frames(3);
        const state = await game.inspect();
        assert.ok(state.gpu.drawCalls >= 5, `${state.gpu.drawCalls} draw calls`);
        assert.equal(state.gpu.errors, 0);
        assert.ok(await page.evaluate(() => window.apexisTest.device.lastFrame.uploadBytes > 0), 'the frame counts its own uploads');
        assert.equal(game.requests.length, 1, `only the page itself is loaded: ${game.requests.join(', ')}`);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

/**
 * Renders fixed views of the arena with an actor, effects, lines and a view model: once with
 * everything, then once without each element, so that each can be checked on its own.
 */
const ELEMENTS = ['shadows', 'tracer', 'muzzle flash', 'flash light', 'bullet mark', 'debug lines'];
async function capture(backend) {
    const game = await boot({ webgpu: true, hash: `#test&seed=7&backend=${backend}`, viewport: { width: 640, height: 360 } });
    try {
        await game.frames(3);
        const shot = await game.page.evaluate((elements) => {
            const a = window.apexisTest, sim = a.createSim(7);
            sim.opponent.deploy(2, 0);
            const spawn = sim.eye();
            Object.assign(sim.opponent.body, { x: spawn.x - 2, y: 0, z: spawn.z - 4 });
            sim.opponent.updateParts();
            const o = sim.opponent.body;
            const camera = { x: spawn.x, y: spawn.y, z: spawn.z, yaw: Math.atan2(-(o.x - spawn.x), -(o.z - spawn.z)) - 0.2, pitch: -0.08, fovY: 1.2, near: 0.05, far: 200 };
            const f = [-Math.sin(camera.yaw), -Math.cos(camera.yaw)];
            const ahead = (d, y, side = 0) => ({ x: spawn.x + f[0] * d - f[1] * side, y, z: spawn.z + f[1] * d + f[0] * side });
            const viewParts = [{ shape: 'box', material: 'armor', c: { x: 0.18, y: -0.16, z: -0.45 }, half: { x: 0.04, y: 0.05, z: 0.18 }, q: { x: 0, y: 0, z: 0, w: 1 } }];
            const copy = document.createElement('canvas');
            const grab = (without) => {
                a.renderer.shadows = without !== 'shadows';
                a.effects.clear();
                if (without !== 'muzzle flash') a.effects.flashes.push({ position: ahead(3, 1.5, -0.9), size: 0.25, age: 0, life: 0.05, view: false });
                if (without !== 'tracer') a.effects.tracer(ahead(2, 1.4, 0.9), ahead(14, 1.2, 0.3));
                if (without !== 'bullet mark') a.effects.decals.push({ point: ahead(3, 0.005, 1.1), normal: { x: 0, y: 1, z: 0 }, size: 0.3, age: 0, life: 24 });
                a.effects.update(1 / 120);
                a.lines.clear();
                if (without !== 'debug lines') a.lines.box(ahead(6, 1.0, -1.5), { x: 0.4, y: 0.4, z: 0.4 }, null, [0.2, 1, 0.3]);
                const p = ahead(3, 1.0, 1.2);
                const flash = without === 'flash light' ? null : { position: [p.x, p.y, p.z], color: [1, 0.68, 0.34], intensity: 4, radius: 5 };
                a.renderer.render({ camera, time: 0, parts: sim.opponent.parts, viewParts, effects: a.effects, lines: a.lines, flash });
                copy.width = a.canvas.width;
                copy.height = a.canvas.height;
                const context = copy.getContext('2d');
                context.drawImage(a.canvas, 0, 0); // in the same task as the render, before it is shown
                const data = context.getImageData(0, 0, copy.width, copy.height).data;
                let binary = '';
                for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
                return btoa(binary);
            };
            const without = {};
            for (const element of elements) without[element] = grab(element);
            const all = grab(null);
            return { kind: a.device.kind, width: copy.width, height: copy.height, all, without, frame: a.device.lastFrame };
        }, ELEMENTS);
        assert.deepEqual(game.errors, []);
        shot.all = Buffer.from(shot.all, 'base64');
        for (const element of ELEMENTS) shot.without[element] = Buffer.from(shot.without[element], 'base64');
        return shot;
    } finally {
        await game.close();
    }
}

/** The pixels of two captures that differ by more than `by` in some channel. */
function differing(a, b, by) {
    const found = new Set();
    for (let i = 0; i < a.length; i += 4) {
        if (Math.abs(a[i] - b[i]) > by || Math.abs(a[i + 1] - b[i + 1]) > by || Math.abs(a[i + 2] - b[i + 2]) > by) found.add(i / 4);
    }
    return found;
}

test('WebGPU and WebGL 2 draw the same scene the same way', async () => {
    const gl = await capture('webgl2'), gpu = await capture('webgpu');
    assert.equal(gl.kind, 'webgl2');
    assert.equal(gpu.kind, 'webgpu');
    assert.deepEqual([gpu.width, gpu.height], [gl.width, gl.height]);
    assert.deepEqual([gpu.frame.drawCalls, gpu.frame.triangles, gpu.frame.lines], [gl.frame.drawCalls, gl.frame.triangles, gl.frame.lines]);
    const count = gl.width * gl.height;
    let sum = 0, lit = 0;
    for (let i = 0; i < count; i++) {
        for (let c = 0; c < 3; c++) sum += Math.abs(gl.all[i * 4 + c] - gpu.all[i * 4 + c]);
        if (gpu.all[i * 4] + gpu.all[i * 4 + 1] + gpu.all[i * 4 + 2] > 60) lit++;
    }
    assert.ok(lit > count * 0.6, 'the picture is not blank');
    assert.ok(sum / count / 3 < 0.3, `mean difference ${(sum / count / 3).toFixed(3)} of 255`);
    const off = differing(gl.all, gpu.all, 24).size;
    assert.ok(off < count * 0.005, `${(100 * off / count).toFixed(2)}% of pixels differ by more than 24`);
    // each element is on screen on both, and changes the same pixels
    for (const element of ELEMENTS) {
        const a = differing(gl.all, gl.without[element], 12), b = differing(gpu.all, gpu.without[element], 12);
        assert.ok(a.size > 20, `${element} shows on WebGL 2 (${a.size} pixels)`);
        assert.ok(b.size > 20, `${element} shows on WebGPU (${b.size} pixels)`);
        const shared = [...a].filter((i) => b.has(i)).length;
        const union = a.size + b.size - shared;
        assert.ok(shared > union * 0.8, `${element}: the two backends change different pixels (${shared} of ${union} in common)`);
    }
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
    const lose = async () => {
        await page.evaluate(() => window.apexisTest.device.loseContext());
        await game.until(() => window.apexisTest.device.lost && window.apexisTest.state === 'paused');
        await game.frames(5);
    };
    const restore = async () => {
        await page.evaluate(() => window.apexisTest.device.restoreContext());
        await game.until(() => !window.apexisTest.device.lost);
        await game.frames(3);
    };
    const resume = async () => {
        await page.keyboard.press('Enter'); // Resume
        await game.until(() => window.apexisTest.state === 'playing');
        await page.mouse.move(240, 135);
    };
    try {
        await startWithKeyboard(game);
        // while paused nothing but the rebuild can change the picture; it is taken before any loss
        await page.keyboard.press('Escape');
        await game.until(() => window.apexisTest.state === 'paused');
        await game.frames(3);
        const before = (await game.inspect()).gpu;
        const picture = await pixels(page);
        await lose();
        await restore();
        const state = await game.inspect();
        assert.equal(state.renderer, 'webgpu');
        assert.deepEqual([state.gpu.buffers, state.gpu.textures, state.gpu.pipelines, state.gpu.bindGroups],
            [before.buffers, before.textures, before.pipelines, before.bindGroups]);
        assert.ok(await litPixels(page) > 0.6, 'drawing again');
        const changed = differing(picture, await pixels(page), 24).size;
        assert.ok(changed < picture.length / 4 * 0.01, `the same picture as before (${changed} pixels changed)`);
        await resume();
        await lose(); // while playing: the drill pauses
        await restore();
        await resume();
        await game.ticks(4);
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
        await page.evaluate(() => { window.oldGl = window.apexisTest.device.gl; });
        await choose('webgpu');
        await game.until(() => window.apexisTest.device.kind === 'webgpu' && !window.apexisTest.switching);
        await game.frames(3);
        assert.equal(await page.evaluate(() => window.oldGl.isContextLost()), true, 'the old WebGL context is given back');
        assert.match(await page.locator('#menu').textContent(), /Drawing with WebGPU/);
        assert.equal((await game.inspect()).menu, 'settings', 'the menu stays open');
        assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('apexis.drill.settings')).video.backend), 'webgpu');
        await choose('webgl2');
        await game.until(() => window.apexisTest.device.kind === 'webgl2' && !window.apexisTest.switching);
        await choose('webgpu');
        await game.until(() => window.apexisTest.device.kind === 'webgpu' && !window.apexisTest.switching);
        assert.equal(await page.evaluate(() => document.querySelectorAll('canvas#view').length), 1);
        await page.keyboard.press('Escape'); // back to the title
        await startWithKeyboard(game);
        assert.ok(await litPixels(page) > 0.6, 'the new renderer is the one drawing');
        // the device made by switching is watched like the first one
        await page.evaluate(() => { const d = window.apexisTest.device; window.lostGpu = d.gpu; d.handleLoss(d.gpu, { reason: 'unknown' }); });
        await game.until(() => window.apexisTest.device.gpu !== window.lostGpu && !window.apexisTest.device.lost && window.apexisTest.state === 'paused');
        assert.equal(await renderer(game), 'webgpu');
        await page.keyboard.press('Enter'); // Resume
        await game.until(() => window.apexisTest.state === 'playing');
        await page.mouse.move(240, 135);
        await game.ticks(4);
        await fireOnce(game);
        assert.equal((await game.inspect()).gpu.errors, 0);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('a window too large for the GPU is drawn at a smaller scale, not left black', async () => {
    for (const backend of ['webgpu', 'webgl2']) {
        const game = await boot({
            webgpu: backend === 'webgpu', hash: `#test&seed=7&backend=${backend}`, viewport: { width: 4200, height: 60 },
            initScript: () => localStorage.setItem('apexis.drill.settings', JSON.stringify({ version: 1, video: { shadows: false, renderScale: 2 } })),
        });
        try {
            await game.frames(2);
            const size = await game.page.evaluate(() => {
                const a = window.apexisTest;
                return { kind: a.device.kind, width: a.canvas.width, max: a.device.caps.maxTextureSize };
            });
            assert.equal(size.kind, backend);
            assert.ok(size.width <= size.max, `${size.width} of ${size.max}`);
            assert.ok(await litPixels(game.page) > 0.05, `${backend} draws the court`);
            assert.equal((await game.inspect()).gpu.errors, 0);
        } finally {
            await game.close();
        }
    }
});

test('WebGPU errors that nothing was checking for move the drill to WebGL 2', async () => {
    const game = await webgpu();
    const { page } = game;
    try {
        // the check used at start-up and after a lost device also sees memory errors
        const rejected = await page.evaluate(() => {
            const d = window.apexisTest.device;
            const huge = { size: [8192, 8192, 256], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING };
            return d.check(() => d.gpu.createTexture(huge)).then(() => '', (e) => e.message);
        });
        assert.match(rejected, /WebGPU rejected/);
        assert.equal(await renderer(game), 'webgpu');
        // a burst of invalid calls during play, as a failing driver would give
        await page.evaluate(() => { const d = window.apexisTest.device; for (let i = 0; i < 25; i++) d.gpu.createBuffer({ size: 4, usage: 0 }); });
        await game.until(() => window.apexisTest.device.kind === 'webgl2');
        assert.match(await statusText(page), /WebGPU stopped working/);
    } finally {
        await game.close();
    }
});

test('a rebuild that fails after a lost WebGPU device moves the drill to WebGL 2', async () => {
    const game = await webgpu();
    const { page } = game;
    try {
        await page.evaluate(() => {
            const d = window.apexisTest.device;
            d.loseContext();
            // the rebuilt shadow map is one no GPU can make
            const shadow = [...d.resources].find((r) => r.kind === 'shadow');
            shadow.create = () => {
                shadow.handle = d.gpu.createTexture({ size: [100000, 100000], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT });
                shadow.view = shadow.handle.createView();
            };
        });
        await game.until(() => window.apexisTest.device.lost);
        await page.evaluate(() => window.apexisTest.device.restoreContext());
        await game.until(() => window.apexisTest.device.kind === 'webgl2');
        assert.match(await statusText(page), /WebGPU stopped working/);
        await game.frames(3);
        assert.equal((await game.inspect()).gpu.errors, 0);
    } finally {
        await game.close();
    }
});

test('a WebGPU device that keeps being lost is rebuilt three times, then WebGL 2 takes over', async () => {
    const game = await webgpu();
    const { page } = game;
    // as a driver reset would report it (the test hook above takes a different path on purpose)
    const lose = () => page.evaluate(() => { const d = window.apexisTest.device; window.lostGpu = d.gpu; d.handleLoss(d.gpu, { reason: 'unknown' }); });
    try {
        for (let i = 1; i <= 3; i++) {
            await lose();
            await game.until(() => window.apexisTest.device.gpu !== window.lostGpu && !window.apexisTest.device.lost);
            assert.equal(await renderer(game), 'webgpu', `rebuild ${i}`);
            await game.frames(2);
            assert.ok(await litPixels(page) > 0.6, `drawing after rebuild ${i}`);
        }
        await lose();
        await game.until(() => window.apexisTest.device.kind === 'webgl2' && !window.apexisTest.switching);
        assert.match(await statusText(page), /WebGPU stopped working \(the GPU device keeps being lost\)/);
        await game.frames(2);
        assert.ok(await litPixels(page) > 0.6, 'WebGL 2 draws');
    } finally {
        await game.close();
    }
});

test('the saved renderer is used at start, the address can override it, and a silent adapter is given up on', async () => {
    const saved = () => localStorage.setItem('apexis.drill.settings',
        JSON.stringify({ version: 1, video: { shadows: false, renderScale: 0.5, backend: 'webgpu' } }));
    const silent = () => { navigator.gpu.requestAdapter = () => new Promise(() => {}); };
    for (const [hash, initScript, expected] of [
        ['#test&seed=7', saved, 'webgpu'],
        ['#test&seed=7&backend=webgl2', saved, 'webgl2'],
        ['#test&seed=7', [saved, silent], 'webgl2'],
    ]) {
        const game = await boot({ webgpu: true, hash, viewport: { width: 320, height: 180 }, initScript });
        try {
            assert.equal(await renderer(game), expected, hash);
            if (Array.isArray(initScript)) assert.match(await statusText(game.page), /did not answer in time/);
        } finally {
            await game.close();
        }
    }
});

test('a setting changed while the renderer is switching still applies', async () => {
    const game = await boot({ webgpu: true, viewport: { width: 320, height: 180 }, initScript: () => {
        const request = navigator.gpu.requestAdapter.bind(navigator.gpu);
        navigator.gpu.requestAdapter = async (options) => {
            await new Promise((release) => { window.releaseAdapter = release; });
            return request(options);
        };
    } });
    const { page } = game;
    try {
        await page.evaluate(() => window.apexisTest.changeSetting('video', 'backend', 'webgpu'));
        await game.until(() => !!window.releaseAdapter);
        await page.evaluate(() => { window.apexisTest.changeSetting('video', 'shadows', false); window.releaseAdapter(); });
        await game.until(() => window.apexisTest.device.kind === 'webgpu' && !window.apexisTest.switching);
        assert.equal(await page.evaluate(() => window.apexisTest.renderer.shadows), false);
    } finally {
        await game.close();
    }
});

test('a failed switch is explained on the menu that asked for it', async () => {
    const game = await boot({ webgpu: true, viewport: { width: 640, height: 360 }, initScript: () => { navigator.gpu.requestAdapter = async () => null; } });
    const { page } = game;
    try {
        await page.getByRole('button', { name: 'Settings' }).click();
        assert.match(await page.locator('#menu').textContent(), /Drawing with WebGL 2/);
        await page.evaluate(() => window.apexisTest.changeSetting('video', 'backend', 'webgpu'));
        await game.until(() => !window.apexisTest.switching && window.apexisTest.rendererNote !== '');
        await game.frames(2);
        assert.match(await page.locator('#menu').textContent(), /Drawing with WebGL 2 · WebGPU is unavailable/);
        assert.match(await page.locator('.toast.on').textContent(), /WebGPU is unavailable/);
        assert.equal(await page.locator('#hud .toast').count(), 0, 'the notice is not inside the hidden HUD');
    } finally {
        await game.close();
    }
});

test('when no renderer can be restarted, the page says to reload instead of waiting', async () => {
    const game = await webgpu();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        await page.evaluate(() => {
            const getContext = HTMLCanvasElement.prototype.getContext;
            HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === 'webgl2' ? null : getContext.call(this, type, ...rest); };
            window.apexisTest.device.loseContext();
        });
        await game.until(() => window.apexisTest.device.lost);
        await page.evaluate(() => window.apexisTest.device.restoreContext({ fail: true }));
        await page.waitForSelector('#boot-error:not([hidden])');
        assert.match(await page.locator('#boot-error').textContent(), /could not be restarted[\s\S]*Reload the page/);
    } finally {
        await game.close();
    }
});
