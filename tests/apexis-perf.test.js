// Milestone 1.7: frame measurements, profiles and calibration, the frame rate limit, background
// workers and their fallbacks. Logic runs in Node; the rest drives the built file in a browser.
//
// Frame times in a headless browser say nothing about a real machine, so these tests check what is
// done with measurements, never how fast anything is.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { OUT, boot, closeBrowser, load } = require('./apexis-harness.js');

after(closeBrowser);

const SMALL = { width: 320, height: 180 };
const text = (page, selector) => page.evaluate((s) => document.querySelector(s)?.textContent || '', selector);
const click = (game, label) => game.page.locator('#menu .item', { hasText: label }).first().click();

async function court() {
    const [{ arenaFor, simFor, scenarioById }] = await Promise.all([load('apexis/games/drill/scenarios.js')]);
    const scenario = scenarioById('cover'), arena = arenaFor(scenario);
    return (seed) => simFor(scenario, arena, seed);
}

test('the frame rate limit keeps the asked rate on any display', async () => {
    const { FrameLimiter } = await load('apexis/src/core/clock.js');
    for (const [hz, cap, expected] of [[60, 30, 30], [60, 60, 60], [144, 60, 60], [75, 60, 60], [60, 120, 60], [144, 0, 144]]) {
        const limiter = new FrameLimiter();
        let drawn = 0;
        for (let i = 0; i < hz * 10; i++) if (limiter.due(100 + (i * 1000) / hz + ((i % 3) - 1) * 0.6, cap)) drawn++;
        assert.equal(drawn / 10, expected, `${hz} Hz display, limit ${cap}`);
    }
    // a stall is not made up afterwards
    const limiter = new FrameLimiter();
    limiter.due(0, 30);
    assert.equal(limiter.due(5000, 30), true);
    assert.equal(limiter.due(5016, 30), false);
});

test('frame log: percentiles, 1% low, oldest frames dropped, CSV and JSON', async () => {
    const { FrameLog, percentile, onePercentLow } = await load('apexis/src/core/profiler.js');
    assert.deepEqual([percentile([1, 2, 3, 4], 0.5), percentile([1, 2, 3, 4], 0.95), percentile([], 0.5)], [2, 4, null]);
    assert.equal(onePercentLow([...Array(99).fill(10), 50]), 20);
    const log = new FrameLog(5);
    for (let i = 1; i <= 7; i++) log.add({ at: i, interval: 10 * i, input: 1, sim: 2, draw: 3, gpu: i === 6 ? 4 : null, ticks: 1, droppedMs: 0, state: 'playing' });
    assert.deepEqual(log.frames().map((f) => f.at), [3, 4, 5, 6, 7]);
    const s = log.summary();
    assert.deepEqual([s.frames, s.interval.p50, s.interval.max, s.cpuTotal.mean, s.gpu.p95, s.ticks], [5, 50, 70, 6, 4, 5]);
    assert.equal(log.summary(2).frames, 2);
    const csv = log.toCSV().trim().split('\n');
    assert.equal(csv[0], 'at,interval,input,sim,draw,gpu,ticks,droppedMs,drawCalls,triangles,uploadBytes,state');
    assert.equal(csv.length, 6);
    assert.equal(csv[1], '3,30,1,2,3,,1,0,,,,playing');
    const json = log.toJSON({ note: 'x' });
    assert.deepEqual([json.about.note, json.frames.length, json.frames[3][5]], ['x', 5, 4]);
    assert.equal(new FrameLog().summary().gpu, null);
});

test('profiles name exact settings; anything else is custom', async () => {
    const { PROFILES, profileOf } = await load('apexis/src/framework/calibration.js');
    const { defaultSettings, sanitizeSettings } = await load('apexis/src/framework/settings.js');
    const video = defaultSettings().video;
    assert.equal(profileOf(video), 'balanced');
    for (const p of PROFILES) assert.equal(profileOf({ ...video, ...p.video }), p.id);
    assert.equal(profileOf({ ...video, renderScale: 1.1 }), 'custom');
    assert.equal(sanitizeSettings({ version: 1, video: { maxFps: 1000 } }).settings.video.maxFps, 240);
});

test('calibration climbs while a profile holds the target, and says when it cannot judge', async () => {
    const { Calibration } = await load('apexis/src/framework/calibration.js');
    const costs = { ultra: 25, quality: 17, balanced: 10, competitive: 7, performance: 5 };
    /** Feeds frames as a display at `refresh` ms would show them, each level costing costs[level]. */
    const run = (table, { target = 60, refresh = 1000 / 60, gpu = true } = {}) => {
        const c = new Calibration({ targetFps: target, warmupMs: 100, sampleMs: 500, baselineMs: 100 });
        for (let i = 0; i < 10000 && !c.done; i++) {
            const cost = c.level === null ? 0 : table[c.level];
            c.add({ interval: Math.max(refresh, Math.ceil(cost / refresh) * refresh), cpu: 1, gpu: gpu && c.level ? cost : null });
        }
        assert.ok(c.done, 'finished');
        const r = c.report();
        return [r.recommended, r.meets, r.unjudged, r.levels.map((l) => `${l.id}:${l.fits ? 'yes' : 'no'}`).join(' ')];
    };
    assert.deepEqual(run(costs), ['balanced', true, false, 'quality:no balanced:yes']);
    assert.deepEqual(run(costs, { gpu: false }), ['balanced', true, false, 'quality:no balanced:yes']);
    assert.deepEqual(run(costs, { target: 30 }), ['ultra', true, false, 'ultra:yes quality:yes balanced:yes']);
    // a 60 Hz screen cannot show 144, but GPU time still can
    assert.deepEqual(run(costs, { target: 144 }), ['performance', true, false, 'balanced:no competitive:no performance:yes']);
    assert.deepEqual(run(costs, { target: 144, gpu: false }), [null, false, true, 'balanced:no']);
    const slow = { ultra: 80, quality: 60, balanced: 45, competitive: 35, performance: 34 };
    assert.deepEqual(run(slow, { gpu: false }), ['performance', false, false, 'balanced:no competitive:no performance:no']);
});

test('the calibration tour walks, looks, aims and fires the same way every time', async () => {
    const createSim = await court();
    const { tourCommand } = await load('apexis/src/framework/calibration.js');
    const run = () => {
        const sim = createSim(1);
        const yaws = new Set();
        let aimed = 0;
        const from = { x: sim.player.x, z: sim.player.z };
        for (let tick = 1; tick <= 900; tick++) {
            const command = tourCommand(sim, tick, (tick * 1000) / 60, 60);
            sim.step(command);
            sim.health = 100;
            yaws.add(Math.round(command.yaw));
            if (sim.weapon.adsT > 0.9) aimed++;
        }
        return { shots: sim.stats.shots, moved: Math.hypot(sim.player.x - from.x, sim.player.z - from.z), yaws: yaws.size, aimed, state: sim.stateVector() };
    };
    const a = run(), b = run();
    assert.ok(a.shots > 20 && a.yaws >= 4 && a.aimed > 100 && a.moved > 1, JSON.stringify({ ...a, state: 0 }));
    assert.deepEqual(a.state, b.state);
});

test('packed commands replay exactly as recorded ones do', async () => {
    const createSim = await court();
    const { Recorder, verifyReplay, packCommands, unpackCommands, checkRun, replayReport } = await load('apexis/src/core/replay.js');
    const { InputPipeline, BIT } = await load('apexis/src/core/input.js');
    const input = new InputPipeline(), sim = createSim(5), recorder = new Recorder({ seed: 5 });
    input.setView(sim.spawnYaw, 0);
    input.push({ t: 10, type: 'stick', mx: 0.5, my: -1, lx: 0.2, ly: 0 });
    for (let tick = 1; tick <= 240; tick++) {
        const at = (tick * 1000) / 60;
        if (tick % 40 === 5) input.push({ t: at - 3, type: 'down', action: 'fire', source: 'mouse' });
        if (tick % 40 === 9) input.push({ t: at - 3, type: 'up', action: 'fire', source: 'mouse' });
        const command = input.command(tick, at);
        sim.step(command);
        recorder.record(command, sim);
    }
    assert.ok(recorder.commands.some((c) => c.fire && c.pressed & BIT.fire), 'the trace fires');
    const packed = packCommands(recorder.commands);
    assert.deepEqual(unpackCommands(packed), recorder.commands);
    const hashes = Uint32Array.from(recorder.hashes);
    assert.deepEqual(checkRun(createSim(5), unpackCommands(packed), hashes), { ok: true, ticks: 240 });
    hashes[100] ^= 1;
    const outcome = checkRun(createSim(5), recorder.commands, hashes);
    const report = replayReport(recorder.toJSON(), outcome);
    assert.deepEqual([outcome.ok, outcome.index, report.divergence.tick], [false, 100, 101]);
    assert.equal(verifyReplay(recorder.toJSON(), () => createSim(5)).ok, true);
});

test('jobs run on this thread whenever a worker cannot be relied on', async () => {
    const { Jobs } = await load('apexis/src/platform/jobs.js');
    const handlers = { double: (n) => ({ result: n * 2 }), bad: () => { throw new Error('broken job'); } };
    const timers = { setTimeout: (f, ms) => setTimeout(f, Math.min(ms, 50)), clearTimeout };
    const fakeWin = (Worker) => ({ ...timers, Worker, Blob: class {}, URL: { createObjectURL: () => 'blob:x' }, navigator: { hardwareConcurrency: 8 } });
    const behaviours = {
        refuses: class { constructor() { throw new Error('refused by policy'); } },
        crashes: class { postMessage() { queueMicrotask(() => this.onerror({ message: 'boom', preventDefault() {} })); } terminate() {} },
        silent: class { postMessage() {} terminate() {} },
        errors: class { postMessage({ id }) { queueMicrotask(() => this.onmessage({ data: { id, ok: false, error: 'no' } })); } terminate() {} },
    };
    for (const [name, Worker] of [['missing', undefined], ...Object.entries(behaviours)]) {
        const jobs = new Jobs({ win: fakeWin(Worker), source: 'x', handlers, timeoutMs: 20 });
        const done = await Promise.all([jobs.run('double', 2), jobs.run('double', 3), jobs.run('double', 4), jobs.run('double', 5), jobs.run('double', 6)]);
        assert.deepEqual(done.map((d) => [d.result, d.where]), [2, 3, 4, 5, 6].map((n) => [n * 2, 'main']), name);
        await assert.rejects(jobs.run('bad'), /broken job/, name);
        jobs.release();
        assert.equal(jobs.slots.length, 0, name);
    }
    assert.equal(new Jobs({ win: fakeWin(behaviours.errors), source: 'x', handlers }).size, 4, 'at most four workers');
    const echo = class { postMessage({ id, payload }) { queueMicrotask(() => this.onmessage({ data: { id, ok: true, result: payload * 3 } })); } terminate() {} };
    const jobs = new Jobs({ win: fakeWin(echo), source: 'x', handlers });
    assert.deepEqual(await jobs.run('double', 7), { result: 21, where: 'worker' });
    jobs.release();
});

/** Plays a little: walks and fires, then pauses. */
async function playAndPause(game) {
    await game.page.keyboard.press('Enter');
    await game.until(() => window.apexisTest.state === 'playing');
    await game.page.evaluate(() => {
        const a = window.apexisTest;
        a.input.push({ t: a.now(), type: 'down', action: 'forward', source: 'keyboard' });
        a.input.push({ t: a.now(), type: 'down', action: 'fire', source: 'mouse' });
    });
    await game.ticks(40);
    await game.page.keyboard.press('KeyP');
    await game.until(() => window.apexisTest.state === 'paused');
}

const checkBoth = (page) => page.evaluate(async () => {
    const a = window.apexisTest;
    const background = await a.checkReplay();
    const here = a.verifyReplayNow();
    return { background: [background.ok, background.ticks, background.where], here: [here.ok, here.ticks], status: a.replayStatus };
});

test('textures and replay checks run in workers made from the page itself, loading nothing else', async () => {
    const game = await boot({ viewport: SMALL });
    try {
        const timing = await game.page.evaluate(() => window.apexisTest.textures.timing);
        assert.equal(timing.where, 'worker', JSON.stringify(timing));
        await playAndPause(game);
        const results = await checkBoth(game.page);
        assert.deepEqual(results.background, [true, results.here[1], 'worker'], JSON.stringify(results));
        assert.equal(results.here[0], true);
        assert.ok(game.workers.length >= 2, `${game.workers.length} workers`);
        assert.deepEqual(game.blobs.filter((u) => !game.workers.includes(u)), [], 'the only things made in memory are workers');
        assert.equal(game.requests.length, 1, `only the page itself is loaded: ${game.requests.join(', ')}`);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('with workers turned off or refused, the same work runs on the page', async () => {
    for (const options of [
        { hash: '#test&seed=7&workers=off' },
        { initScript: () => { window.Worker = function () { throw new Error('refused'); }; } },
    ]) {
        const game = await boot({ viewport: SMALL, ...options });
        try {
            const info = await game.page.evaluate(() => ({ where: window.apexisTest.textures.timing.where, triangles: window.apexisTest.device.lastFrame.triangles }));
            assert.equal(info.where, 'main');
            assert.ok(info.triangles > 1000);
            await playAndPause(game);
            const results = await checkBoth(game.page);
            assert.deepEqual(results.background, [true, results.here[1], 'main'], JSON.stringify(results));
            assert.equal(game.workers.length, 0);
            assert.deepEqual(game.errors, []);
        } finally {
            await game.close();
        }
    }
});

test('the overlay shows CPU and GPU time per pass, and the log saves as CSV and JSON', async () => {
    // these launch flags also let the browser time the GPU for WebGL
    const game = await boot({ viewport: SMALL, webgpu: true });
    try {
        await game.page.keyboard.press('Enter');
        await game.until(() => window.apexisTest.state === 'playing');
        await game.page.keyboard.press('F3');
        await game.until(() => window.apexisTest.device.gpuMs !== null && window.apexisTest.profileLog.frames().filter((f) => f.gpu !== null).length > 3);
        await game.until(() => /GPU ms +\d/.test(document.querySelector('#hud .perf').textContent));
        const overlay = await text(game.page, '#hud .perf');
        assert.match(overlay, /CPU ms +input \d+\.\d\d +sim \d+\.\d\d +draw \d+\.\d\d/);
        assert.match(overlay, /GPU ms +\d+\.\d\d +\(.*scene \d/);
        assert.match(overlay, /profile Balanced · WebGL 2/);
        await game.page.keyboard.press('KeyP');
        await click(game, 'Settings');
        for (const format of ['CSV', 'JSON']) {
            const [download] = await Promise.all([game.page.waitForEvent('download'), click(game, `Save performance log (${format})`)]);
            const saved = path.join(path.dirname(OUT), download.suggestedFilename());
            await download.saveAs(saved);
            const body = fs.readFileSync(saved, 'utf8');
            assert.equal(download.suggestedFilename(), `apexis-performance-cover.${format.toLowerCase()}`);
            if (format === 'CSV') assert.ok(body.startsWith('at,interval,input,sim,draw,gpu,') && body.split('\n').length > 5, body.slice(0, 200));
            else {
                const data = JSON.parse(body);
                assert.equal(data.about.renderer, 'webgl2');
                assert.equal(data.about.profile, 'balanced');
                assert.ok(data.frames.length > 5 && data.summary.gpu.mean > 0, JSON.stringify(data.summary));
            }
        }
        assert.match(await text(game.page, '#menu'), /Saved apexis-performance-cover\.json/);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('WebGPU reports GPU time for each pass', async () => {
    const game = await boot({ viewport: { width: 200, height: 112 }, webgpu: true, hash: '#test&seed=7&backend=webgpu' });
    try {
        await game.until(() => window.apexisTest.device.kind === 'webgpu' && window.apexisTest.device.gpuMs > 0);
        const passes = await game.page.evaluate(() => window.apexisTest.device.gpuPasses);
        assert.ok(passes.scene > 0, JSON.stringify(passes));
        await game.page.keyboard.press('Enter');
        await game.until(() => window.apexisTest.device.gpuPasses.weapon > 0);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('a profile changes only how the game is drawn, and a manual change shows as Custom', async () => {
    const game = await boot({ viewport: { width: 640, height: 400 } });
    const { page } = game;
    try {
        await playAndPause(game);
        const before = await game.inspect();
        await click(game, 'Settings');
        const profile = page.locator('#menu .item', { hasText: 'Profile' });
        assert.match(await profile.textContent(), /Balanced/);
        await profile.focus();
        await page.keyboard.press('ArrowLeft'); // Competitive
        assert.match(await profile.textContent(), /Competitive/);
        assert.equal(await page.evaluate(() => window.apexisTest.renderer.shadows), false);
        await page.locator('#menu .item', { hasText: 'Resolution scale' }).focus();
        await page.keyboard.press('ArrowRight');
        assert.match(await profile.textContent(), /Custom/);
        await profile.focus();
        await page.keyboard.press('ArrowRight'); // from Custom to the first profile
        assert.match(await profile.textContent(), /Battery Saver/);
        const video = await page.evaluate(() => window.apexisTest.settings.video);
        assert.deepEqual([video.renderScale, video.shadows, video.maxFps], [0.7, false, 30]);
        await click(game, /^Back$/); // not the "Move back" binding
        await click(game, 'Resume');
        await game.ticks(5);
        const after = await game.inspect();
        assert.ok(after.sim.tick > before.sim.tick && after.sim.health === before.sim.health);
        await page.reload();
        await page.waitForFunction(() => window.apexisTest && window.apexisTest.frames > 1);
        assert.equal((await page.evaluate(() => window.apexisTest.settings.video.maxFps)), 30, 'the profile is remembered');
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('calibration from the pause menu measures, recommends, and changes nothing until asked', async () => {
    const game = await boot({ viewport: { width: 640, height: 400 } });
    const { page } = game;
    try {
        await playAndPause(game);
        const before = await game.inspect();
        const state = () => page.evaluate(() => {
            const a = window.apexisTest;
            return { video: { ...a.settings.video }, saved: localStorage.getItem('apexis.drill.settings'), volume: a.audio.volume, pads: a.presentation.gamepads === a.gamepads };
        });
        const untouched = await state();
        await click(game, 'Settings');
        await page.evaluate(() => { window.apexisTest.calibrationTimes = { warmupMs: 200, sampleMs: 600, baselineMs: 200 }; });
        await click(game, 'Calibrate graphics');
        await game.until(() => window.apexisTest.state === 'calibrating' && window.apexisTest.calibration.level !== null);
        assert.equal(await page.evaluate(() => window.apexisTest.audio.volume), 0);
        assert.match(await text(page, '#menu'), /Measuring Balanced/);
        await game.until(() => window.apexisTest.state !== 'calibrating');
        const report = await page.evaluate(() => window.apexisTest.lastCalibration);
        assert.ok(report.levels.length >= 1 && report.levels.every((l) => l.frames >= 10), JSON.stringify(report));
        assert.ok(report.recommended, 'headless frames are slow but judged by the display rate');
        assert.match(await text(page, '#menu'), /Calibration result.*Nothing changes until you choose/s);
        assert.deepEqual(await state(), untouched);
        const after = await game.inspect();
        assert.deepEqual([after.state, after.sim.tick, after.sim.health], ['paused', before.sim.tick, before.sim.health], 'the paused game is as it was');

        const label = await page.evaluate((id) => ({ ultra: 'Ultra', quality: 'Quality', balanced: 'Balanced', competitive: 'Competitive', performance: 'Performance' })[id], report.recommended);
        await click(game, `Use ${label}`);
        assert.match(await page.locator('#menu .item', { hasText: 'Profile' }).textContent(), new RegExp(label));
        assert.match(await text(page, '#menu'), /Settings/);

        // cancelled with Escape: back to the settings, nothing changed
        const chosen = await state();
        await click(game, 'Calibrate graphics');
        await game.until(() => window.apexisTest.state === 'calibrating');
        await page.keyboard.press('Escape');
        assert.equal((await game.inspect()).state, 'paused');
        assert.match(await text(page, '#menu'), /Calibration cancelled/);
        assert.deepEqual(await state(), chosen);
        await click(game, /^Back$/); // not the "Move back" binding
        await click(game, 'Resume');
        await game.ticks(5);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});
