// V2.8.1 Advanced CPU & GPU Benchmarking, Hardware Calibration & Diagnostic Accuracy.
// Accuracy fixes in the AGPE monitor, the Benchmark & Calibration Lab (V28.lab), the Calibration Engine (V28.calib)
// and the Benchmark & Calibration Center. Runs against the active build, which carries later fixes to the lab (the
// archived V2.8.1 never changes and still has two of the faults): GAME_FILE_V281 overrides the path, for a comparison
// with the archive; GAME_FILE (CI's game_file input) picks another build that has the lab.
// SwiftShader is a software renderer: these tests check behaviour and correctness, never performance.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { boot, closeBrowser } = require('./harness');

const withLab = (f) => (f && fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8').includes('V28.lab.renderOverride') ? f : null);
const FILE = process.env.GAME_FILE_V281 || withLab(process.env.GAME_FILE) || 'game/valorant-fps.html';
const V28_SHA256 = '47210135cf3b4447b738f2c2a199f49bed679315738dd0e374cceecaa2656d38';

test.after(closeBrowser);

// the state a benchmark must give back
const STATE = () => ({
    quality: adaptiveSettings.currentQuality, qualityMode: game.userSettings.qualityMode, auto: qualityController.auto, target: qualityController.frameTargetHz,
    res: game.userSettings.resolutionScale || 100, cap: game.userSettings.fpsCap || 0, pr: renderer.getPixelRatio(), map: game.mapPreset, mode: game.gameMode,
    agent: game.activeAgent, shadows: renderer.shadowMap.enabled, override: V28.lab.renderOverride === null, hold: V28.lab.holdSim, running: V28.lab.running,
    benchRunning: V27.bench.running, prof: V27.profiler.enabled, clear: (() => { const c = new THREE.Color(); renderer.getClearColor(c); return c.getHex() + '/' + renderer.getClearAlpha(); })(), bodyClass: document.body.classList.contains('agpe-lab-running'), stalls: perfTelemetry.firstUseStalls
});

test('the V2.8 source is preserved and V2.8.1 is a real, separate upgrade', async () => {
    const root = path.resolve(__dirname, '..');
    const v28 = fs.readFileSync(path.join(root, 'archive/versions/(V2.8) valorant-fps.html'));
    const v281 = fs.readFileSync(path.join(root, FILE));
    assert.strictEqual(crypto.createHash('sha256').update(v28).digest('hex'), V28_SHA256, 'V2.8 must be byte-identical to the merged V2.8');
    assert.notStrictEqual(crypto.createHash('sha256').update(v281).digest('hex'), V28_SHA256);
    const s = v281.toString('utf8');
    for (const marker of ["const VERSION = '2.8.1'", 'const lab = (function ()', 'const calib = (function ()', 'function selfCheck()', 'function contextStats(name)', 'V28.lab.renderOverride', 'V28.lab.holdSim'])
        assert.ok(s.includes(marker), 'missing ' + marker);
});

test('V2.8.1 boots cleanly, labels itself, and never runs a benchmark on its own', async () => {
    const { page, errors, frames } = await boot({ file: FILE });
    await frames(40);
    const r = await page.evaluate(() => ({
        v: V28.VERSION, title: document.title, sub: document.querySelector('.mm-sub') && document.querySelector('.mm-sub').textContent,
        lab: { running: V28.lab.running, result: V28.lab.result, override: V28.lab.renderOverride, hold: V28.lab.holdSim, history: V28.lab.history.length },
        noConsent: null, ctx: V28.context(), qcBenchGuard: String(qualityController.sample).includes('V28.lab.running')
    }));
    const nc = await page.evaluate(async () => V28.lab.start({ mode: 'quick', scope: 'cpu' }));
    assert.strictEqual(r.v, '2.8.1');
    assert.match(r.title, /V2\.8\.1/);
    assert.match(r.sub, /V2\.8\.1/);
    assert.deepStrictEqual(r.lab, { running: false, result: null, override: null, hold: false, history: 0 });
    assert.strictEqual(nc.ok, false);
    assert.match(nc.reason, /consent/);
    assert.strictEqual(r.ctx, 'gameplay');
    assert.ok(r.qcBenchGuard, 'the quality controller pauses during an AGPE benchmark');
    assert.deepStrictEqual(errors, []);
});

test('accuracy: intervals pair with the previous frame, stalls are kept, gaps are counted, contexts are separate', async () => {
    const { page } = await boot({ file: FILE });
    const r = await page.evaluate(() => {
        const M = V28.monitor;
        // one synchronous block: no game frame interleaves. Call k reports interval 10 ms and CPU update k ms.
        M.reset();
        let t = performance.now();
        for (let k = 0; k <= 100; k++) V28.frame(t += 10, 10, k, 0.5);
        const paired = Object.assign({}, M.refresh(performance.now()));
        // stalls (> 1 s) stay in the statistics; gaps (> 10 s) are excluded and counted
        M.reset(); M.record(16, 1, 1, 0, 0, 'gameplay');
        for (let i = 0; i < 200; i++) M.record(10, 1, 1, 0, 0, 'gameplay');
        M.record(1500, 1, 1, 0, 0, 'gameplay');
        M.record(15000, 1, 1, 0, 0, 'gameplay');
        const st = Object.assign({}, M.refresh(performance.now()));
        // per-context accumulators against an exact computation
        M.reset(); M.record(16, 1, 1, 0, 0);
        const g = [], m = [];
        let x = 7; for (let i = 0; i < 1200; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; g.push(5 + (x % 2000) / 100); }
        for (let i = 0; i < 300; i++) m.push(33.3);
        g.forEach((v, i) => { M.record(v, 2, 3, 0, 0, 'gameplay'); if (i < m.length) M.record(m[i], 0.5, 0.5, 0, 0, 'menu'); });
        const cg = M.contextStats('gameplay'), cm = M.contextStats('menu'), cp = M.contextStats('photo');
        const a = g.slice().sort((p, q) => p - q), n = a.length;
        const worst = (f) => { const k = Math.ceil(n * f); return a.slice(n - k).reduce((s, v) => s + v, 0) / k; };
        const exact = { avg: 1000 * n / a.reduce((s, v) => s + v, 0), low1: 1000 / worst(0.01), p99: a[Math.ceil(n * 0.99) - 1], max: a[n - 1] };
        M.reset();
        return { paired, st, cg, cm, cp, exact };
    });
    // pairing: the 100 recorded intervals carry CPU update 0..99 (previous frame), mean 49.5; current-frame pairing gives 50.5
    assert.strictEqual(r.paired.frames, 100);
    assert.ok(Math.abs(r.paired.updMs - 49.5) < 1e-6, 'paired update ' + r.paired.updMs);
    assert.strictEqual(r.st.stalls, 1);
    assert.strictEqual(r.st.gapsExcluded, 1);
    assert.strictEqual(r.st.frames, 201, 'the 1.5 s stall is kept, the 15 s gap is not');
    assert.ok(Math.abs(r.st.longestStallMs - 1500) < 1e-6);
    assert.ok(Math.abs(r.st.frameMsMax - 1500) < 1e-6, 'the stall is the window maximum');
    assert.strictEqual(r.cg.frames, 1200); assert.strictEqual(r.cm.frames, 300); assert.strictEqual(r.cp.valid, false);
    assert.ok(Math.abs(r.cg.fpsAvg - r.exact.avg) < 0.06, `context avg ${r.cg.fpsAvg} vs ${r.exact.avg}`);
    assert.ok(Math.abs(r.cg.low1 - r.exact.low1) / r.exact.low1 < 0.01, `context 1% low ${r.cg.low1} vs ${r.exact.low1}`);
    assert.ok(Math.abs(r.cg.frameMs.p99 - r.exact.p99) <= 0.11, `context p99 ${r.cg.frameMs.p99} vs ${r.exact.p99}`);
    assert.ok(Math.abs(r.cg.frameMs.max - r.exact.max) < 0.01);
    assert.strictEqual(r.cg.cpuUpdMs, 2); assert.strictEqual(r.cm.cpuRenMs, 0.5);
});

test('accuracy: statistics self-check, GPU sample expiry and invalidation, pacing breakdown', async () => {
    const { page, frames } = await boot({ file: FILE });
    await frames(30);
    const r = await page.evaluate(async () => {
        const M = V28.monitor;
        const live = M.selfCheck();
        M.reset(); M.record(16, 1, 1, 0, 0);
        let x = 3; for (let i = 0; i < 2500; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; M.record(4 + (x % 3000) / 100 + (i % 211 === 0 ? 120 : 0), 1, 1, 0, 0); }
        const synth = M.selfCheck();
        // GPU samples: fresh, then expired (3 s), then invalidated by a pixel-ratio change.
        // Samples in the first 150 ms after a reset belong to frames queued before it and are ignored.
        await new Promise((res) => setTimeout(res, 250));
        for (let i = 0; i < 40; i++) M.pushGpu(2.5);
        M.record(10, 1, 1, 0, 0); const fresh = Object.assign({}, M.refresh(performance.now()));
        M.record(10, 1, 1, 0, 0); const stale = Object.assign({}, M.refresh(performance.now() + 5000));
        for (let i = 0; i < 40; i++) M.pushGpu(2.5);
        M.record(10, 1, 1, 0, 0); M.refresh(performance.now());
        const pr = renderer.getPixelRatio(); renderer.setPixelRatio(pr * 0.5);
        M.record(10, 1, 1, 0, 0); const inval = Object.assign({}, M.refresh(performance.now()));
        renderer.setPixelRatio(pr);
        // pacing: a 60 FPS cap with 2 ms of work per frame
        const cap = game.userSettings.fpsCap; game.userSettings.fpsCap = 60;
        M.reset(); M.record(16, 1, 1, 0, 0);
        for (let i = 0; i < 300; i++) M.record(1000 / 60, 1, 1, 0, 0);
        const pace = Object.assign({}, M.refresh(performance.now()).pacing);
        game.userSettings.fpsCap = cap; M.reset();
        return { live, synth: { ok: synth.ok, rows: synth.rows, frames: synth.frames }, fresh, stale, inval, pace, scope: V28.gpuTimer.SCOPE };
    });
    assert.ok(r.live.ok, 'self-check on live frames: ' + JSON.stringify(r.live));
    assert.ok(r.synth.ok, 'self-check on a synthetic series: ' + JSON.stringify(r.synth.rows));
    assert.ok(r.synth.frames > 500 && r.synth.frames < 2500, 'the rolling window is time-bounded: ' + r.synth.frames);
    assert.ok(Math.abs(r.fresh.gpuMs - 2.5) < 1e-6); assert.strictEqual(r.fresh.gpuSamples, 40);
    assert.strictEqual(r.stale.gpuMs, null); assert.strictEqual(r.stale.gpuConfidence, 'stale');
    assert.strictEqual(r.inval.gpuMs, null, 'samples from the old configuration are discarded');
    assert.ok(r.inval.gpuInvalidations >= 1);
    assert.strictEqual(r.pace.waitCauseShort, 'FPS CAP');
    assert.ok(Math.abs(r.pace.criticalMs - 2) < 1e-6 && Math.abs(r.pace.waitMs - (1000 / 60 - 2)) < 0.06, JSON.stringify(r.pace));
    assert.ok(r.pace.missedPct === 0);
    assert.match(r.scope, /full frame/);
});

test('target consistency diagnostics and the gated 360 Hz Auto-Adaptive target', async () => {
    const { page } = await boot({ file: FILE });
    const r = await page.evaluate(() => {
        const save = { cap: game.userSettings.fpsCap, auto: qualityController.auto, hz: qualityController.frameTargetHz, t: V28.opt.state.target };
        V28.opt.state.target = 144; game.userSettings.fpsCap = 60; qualityController.auto = true; qualityController.frameTargetHz = 144;
        const bad = V28.opt.consistency(V28.stats).map((c) => c.level + ':' + c.text);
        game.userSettings.fpsCap = 0; qualityController.auto = false;
        const good = V28.opt.consistency(V28.stats).map((c) => c.level);
        // 360: refused on this ~60 Hz display, accepted once a >= 340 Hz display is measured
        const refused = { qc: qualityController.setFrameTarget(360), agpe: V28.engine.applyAutoTarget(360), why: V28.engine.display360().reason };
        const orig = V28.monitor.refreshEstimate;
        V28.monitor.refreshEstimate = () => ({ hz: 360, raw: 359.8, confidence: 'high', note: 'test' });
        const ok = { qc: qualityController.setFrameTarget(360), budget: qualityController.BUDGET_MS, autoFor: V28.engine.autoTargetFor(360) };
        V28.monitor.refreshEstimate = () => ({ hz: 360, raw: 359.8, confidence: 'low', note: 'test' });
        const lowConf = qualityController.setFrameTarget(360);
        V28.monitor.refreshEstimate = orig;
        qualityController.setFrameTarget(save.hz === 360 ? 55 : save.hz);
        game.userSettings.fpsCap = save.cap; qualityController.auto = save.auto; V28.opt.state.target = save.t;
        return { bad, good, refused, ok, lowConf };
    });
    assert.ok(r.bad.some((t) => /^warning:The FPS cap \(60\) is below the AGPE target \(144/.test(t)), r.bad.join('\n'));
    assert.ok(r.bad.some((t) => /^critical:Auto-Adaptive quality aims at 144 Hz but the FPS cap/.test(t)));
    assert.deepStrictEqual(r.good, ['ok']);
    assert.strictEqual(r.refused.qc, false); assert.strictEqual(r.refused.agpe, false); assert.ok(r.refused.why.length > 0);
    assert.strictEqual(r.ok.qc, true); assert.ok(Math.abs(r.ok.budget - 1000 / 360) < 1e-9); assert.strictEqual(r.ok.autoFor, 360);
    assert.strictEqual(r.lowConf, false);
});

test('Personal PC Profile: unsaved edits survive live refreshes until SAVE', async () => {
    const { page, frames } = await boot({ file: FILE });
    await page.evaluate(() => { V28.profile.reset(); settingsManager.toggleSettings(true); settingsManager.switchTab('system'); });
    await frames(5);
    await page.fill('[data-agpe-prof="cpuModel"]', 'Test CPU 9000');
    await page.fill('[data-agpe-prof="ramGB"]', '32');
    await page.focus('[data-agpe-prof="gpuModel"]');   // focus elsewhere: V2.8 only protected the focused field
    await page.evaluate(() => { V28.center.renderStatic(true); V28.center.renderStatic(false); });
    await frames(10);
    const mid = await page.evaluate(() => ({ cpu: document.querySelector('[data-agpe-prof="cpuModel"]').value, ram: document.querySelector('[data-agpe-prof="ramGB"]').value, st: document.getElementById('agpe-prof-status').textContent, dirty: V28.center.dirtyFields, saved: V28.profile.data.cpuModel }));
    assert.strictEqual(mid.cpu, 'Test CPU 9000');
    assert.strictEqual(mid.ram, '32');
    assert.match(mid.st, /UNSAVED CHANGES \(2\)/);
    assert.strictEqual(mid.saved, null);
    await page.click('#agpe-prof-save');
    const after = await page.evaluate(() => ({ st: document.getElementById('agpe-prof-status').textContent, dirty: V28.center.dirtyFields, cpu: V28.profile.data.cpuModel, ram: V28.profile.data.ramGB }));
    assert.match(after.st, /^SAVED/);
    assert.deepStrictEqual(after.dirty, []);
    assert.strictEqual(after.cpu, 'Test CPU 9000'); assert.strictEqual(after.ram, 32);
    await page.evaluate(() => { V28.profile.reset(); settingsManager.toggleSettings(false); });
});

test('workload summaries and calibration recommendations follow the documented formulas', async () => {
    const { page } = await boot({ file: FILE });
    const r = await page.evaluate(() => {
        const W = (id) => V28.lab.WORKLOADS.find((w) => w.id === id);
        const row = (param, work, gpuMs, cpu, pixels) => ({ workload: 'x', param, work, pixels: pixels || 1e6, gpuMs, cpuSubmitMs: cpu, frameMs: 16.7, timing: 'gpu-timer', confidence: 'high' });
        const tri = V28.lab._summarize(W('triangles'), [row(1e6, 1e6, 2, 0.1), row(2e6, 2e6, 4, 0.1)]);
        const dc = V28.lab._summarize(W('drawCalls'), [row(100, 100, 1, 0.5), row(1100, 1100, 3, 1.5)]);
        const res = V28.lab._summarize(W('resolution'), [row(0.5, 0, 1, 0.1, 1e6), row(1, 0, 4, 0.1, 4e6)]);
        const ind = V28.lab._summarize(W('overdraw'), [Object.assign(row(4, 4e6, null, 0.1), { timing: 'indirect', confidence: 'low', frameMs: 20 })]);
        // calibration from a synthetic result: target 144
        const run = (id, quality, res, avg, low1, paced) => ({ id, label: id, kind: 'preset', map: 'ascent', scenario: 'live_5v5', quality, res, animQuality: 'high', animExplicit: false,
            fps: { avg, low1, low01: low1 * 0.9 }, frameMs: { p99: 1000 / low1 }, samples: 900, stability: Math.round(100 * Math.min(1, low1 / avg) * paced / 100) });
        const R = { target: { fps: 144, source: 'test' }, environment: { softwareRenderer: false }, game: { runs: [
            run('tier.low', 'low', 100, 400, 330, 99), run('tier.medium', 'medium', 100, 260, 215, 99), run('reference', 'high', 100, 175, 150, 98),
            run('tier.ultra', 'ultra', 100, 120, 95, 97), run('res.ultra.85', 'ultra', 85, 158, 136, 97), run('res.ultra.70', 'ultra', 70, 190, 160, 96)
        ], sweep: [] } };
        const C = V28.calib.evaluate(R);
        const by = {}; for (const x of C.recommendations) by[x.profile] = { cfg: x.config.id, met: x.met, why: x.explanation };
        return { tri: tri.metric, dc: [dc.cpuUsPerDraw, dc.gpuUsPerDraw], res: res.metric, ind: [ind.timing, ind.confidence, ind.note], by, dyn: C.dynamicResolution, n: C.candidates.length };
    });
    assert.strictEqual(r.tri, 500, 'Mtri/s from the slope');
    assert.deepStrictEqual(r.dc, [1, 2], 'µs per draw: CPU 1, GPU 2');
    assert.strictEqual(r.res, 1, 'GPU time proportional to pixels');
    assert.strictEqual(r.ind[0], 'indirect'); assert.strictEqual(r.ind[1], 'low'); assert.match(r.ind[2], /lower bounds/);
    assert.strictEqual(r.n, 6);
    assert.strictEqual(r.by.maxFps.cfg, 'tier.low');
    // fidelity = tier×10 + render scale×6 + animation: ultra@85 (48) > high@100 (44) > ultra@70 (42)
    // target 144 (+5% headroom, 1% low ≥ 130): ultra@85 meets it (158 / 136); ultra@100 is rejected
    assert.strictEqual(r.by.target.cfg, 'res.ultra.85'); assert.strictEqual(r.by.target.met, true);
    assert.match(r.by.target.why, /Higher fidelity rejected: ULTRA · 100%/);
    // competitive needs 1% low ≥ 144 and 15% average headroom: only high@100 and below qualify
    assert.strictEqual(r.by.competitive.cfg, 'reference', r.by.competitive.why);
    assert.strictEqual(r.by.balanced.cfg, 'res.ultra.85');
    assert.strictEqual(r.by.highFidelity.cfg, 'tier.ultra');   // ultra@100: avg 120, 1% 95 ≥ 60 / 48
    assert.strictEqual(r.by.maxFidelity.cfg, 'tier.ultra');
    assert.match(r.dyn, /ULTRA meets 144 FPS at 85% but not at 100%/);
});

test('Quick full benchmark: schema, scores, bottleneck probe, calibration, history, and a complete restore', async () => {
    const { page, errors, frames } = await boot({ file: FILE });
    await frames(30);
    const before = await page.evaluate(STATE);
    const r = await page.evaluate(async () => {
        const seen = new Set();
        V28.lab.onChange((p) => { if (p.running && !/^Preparing/.test(p.current)) seen.add(p.current.split(':')[0]); });
        const out = await V28.lab.start({ mode: 'quick', scope: 'full', pathway: 'universal', consent: true });
        const R = out.result;
        return { ok: out.ok, status: R.status, schema: [R.schema, R.schemaVersion, R.scoreMethod], keys: Object.keys(R).sort(), seen: Array.from(seen),
            kernels: R.cpu.kernels.map((k) => [k.id, k.available, k.throughput > 0]), workers: R.cpu.workers && R.cpu.workers.available, physical: R.cpu.workers && R.cpu.workers.physicalCores.source,
            timer: !!(V28.gpuTimer.status() || {}).supported, gpu: R.gpu.workloads.map((w) => [w.workload, w.timing, w.steps.length, w.metric]), runs: R.game.runs.map((g) => [g.id, !!g.fps, g.samples > 0, g.pacing && g.pacing.frames > 0]),
            runDiag: R.game.runs.map((g) => [g.id, g.samples, g.excludedFrames, g.sampleMs, g.pacing && g.pacing.frames]),
            scores: R.scores, bottleneck: R.bottleneck, profile: R.profile, calib: R.calibration.recommendations.map((x) => x.profile), notes: R.notes,
            hist: V28.lab.history.length, ls: (JSON.parse(localStorage.getItem('valorant_v281_bench_history') || '[]')).length, ctx: V28.monitor.contextStats('benchmark').frames,
            txt: V28.lab.exportText(R).length, csv: V28.lab.exportCSV(R).split('\n').length, json: JSON.parse(V28.lab.exportJSON(R)).id === R.id, personal: 'personalProfile' in R.environment };
    });
    await frames(5);
    const after = await page.evaluate(STATE);
    assert.ok(r.ok, 'status ' + r.status);
    assert.deepStrictEqual(r.schema, ['agpe.benchmark', '1.0', 'agpe-score/1']);
    for (const k of ['environment', 'target', 'cpu', 'gpu', 'game', 'calibration', 'scores', 'bottleneck', 'profile', 'durations']) assert.ok(r.keys.includes(k), 'result has ' + k);
    assert.deepStrictEqual(r.seen.sort(), ['CPU', 'GPU', 'Gameplay']);
    assert.ok(r.kernels.length === 5 && r.kernels.every((k) => k[1] && k[2]), JSON.stringify(r.kernels));
    assert.strictEqual(r.workers, true);
    assert.ok(['estimated', 'unavailable'].includes(r.physical), 'physical cores are never presented as detected');
    // Playwright's SwiftShader has had no timer query up to Chromium 1243; from 1254 (Chrome 158, what CI installs) it
    // has one, whose results arrive late, so there a workload is 'gpu-timer' only when enough samples came back
    assert.ok(r.gpu.length >= 6 && r.gpu.every((w) => (r.timer ? ['indirect', 'gpu-timer'] : ['indirect']).includes(w[1]) && w[2] >= 1),
        `without a GPU timer every GPU result is indirect (timer ${r.timer}) ` + JSON.stringify(r.gpu));
    assert.deepStrictEqual(r.runs.map((x) => x[0]), ['reference', 'probe.res50']);
    assert.ok(r.runs.every((x) => x[1] && x[2] && x[3]), JSON.stringify(r.runs) + ' [id, samples, excluded, ms sampled, paced] ' + JSON.stringify(r.runDiag));
    assert.ok(r.scores.cpu.value > 0);
    // The GPU score is made of four workloads' measured rates (computeScores) and only of GPU-timed ones: one of them
    // indirect (no timer, or too few samples back) means no score, however many of the others were timed
    const scored = r.gpu.filter((w) => ['triangles', 'overdraw', 'shaderAlu', 'texture'].includes(w[0]) && w[3] > 0);
    if (scored.some((w) => w[1] !== 'gpu-timer')) assert.strictEqual(r.scores.gpu.value, null, 'no GPU score from an indirect workload ' + JSON.stringify(scored));
    else assert.ok(Number.isFinite(r.scores.gpu.value), 'a GPU score when the timer timed every workload it is made of ' + JSON.stringify(scored));
    assert.ok(r.scores.gameplay.value > 0 && r.scores.stability.value >= 0 && r.scores.stability.value <= 100);
    assert.ok(r.scores.notes.some((n) => /not a reference machine/.test(n)));
    assert.ok(r.notes.some((n) => /Software rendering/.test(n)));
    assert.ok(['gpu', 'cpu', 'mixed', 'display', 'unknown'].includes(r.bottleneck.key) && r.bottleneck.evidence.length >= 2);
    assert.strictEqual(r.bottleneck.confidence, 'low', 'software renderer evidence is low confidence');
    assert.match(r.profile.confidence, /not representative/);
    assert.deepStrictEqual(r.calib, ['maxFps', 'competitive', 'balanced', 'highFidelity', 'maxFidelity', 'target']);
    assert.strictEqual(r.hist, 1); assert.strictEqual(r.ls, 1);
    assert.ok(r.ctx > 0, 'benchmark frames are counted in their own context');
    assert.ok(r.txt > 500 && r.csv > 10 && r.json);
    assert.strictEqual(r.personal, false, 'the Universal pathway stores no personal profile');
    assert.deepStrictEqual(after, before, 'every setting, the map, mode, agent and the shader-stall counter are restored');
    assert.deepStrictEqual(errors, []);
});

test('GPU tests: bounded workloads are disposed, GPU-timer path, no stray programs or stall counts', async () => {
    const { page, frames } = await boot({ file: FILE });
    await frames(30);
    const r = await page.evaluate(async () => {
        const mem = () => ({ geo: renderer.info.memory.geometries, tex: renderer.info.memory.textures, prog: renderer.info.programs.length });
        const before = mem(), stalls = perfTelemetry.firstUseStalls;
        // feed the monitor a synthetic GPU-timer sample every frame (SwiftShader has no timer queries) to exercise that path
        let feeding = true; const feed = () => { if (!feeding) return; V28.monitor.pushGpu(2); requestAnimationFrame(feed); }; feed();
        const out = await V28.lab.start({ mode: 'quick', scope: 'gpu', pathway: 'universal', consent: true });
        feeding = false;
        await new Promise((res) => setTimeout(res, 300));
        return { ok: out.ok, before, after: mem(), stallsBefore: stalls, stallsAfter: perfTelemetry.firstUseStalls,
            gpu: out.result.gpu.workloads.map((w) => ({ id: w.workload, timing: w.timing, ms: w.steps.map((s) => s.gpuMs), guard: w.steps.map((s) => s.guardStopped) })),
            game: out.result.game.runs.length, cpu: out.result.cpu.kernels.length };
    });
    assert.ok(r.ok);
    assert.strictEqual(r.game, 0); assert.strictEqual(r.cpu, 0);
    // every step reads the timer value, except a step the 150 ms frame guard stopped early (too few samples: indirect)
    assert.ok(r.gpu.every((w) => w.ms.every((m, i) => m === 2 || (m === null && w.guard[i]))), JSON.stringify(r.gpu));
    assert.ok(r.gpu.every((w) => w.timing === (w.ms.includes(null) ? 'indirect' : 'gpu-timer')));
    assert.ok(r.gpu.filter((w) => w.timing === 'gpu-timer').length >= 4, 'the GPU-timer path is used');
    assert.strictEqual(r.after.geo, r.before.geo, 'geometries released');
    assert.strictEqual(r.after.tex, r.before.tex, 'textures and render targets released');
    assert.ok(r.after.prog <= r.before.prog + 1, `programs ${r.before.prog} -> ${r.after.prog}`);
    assert.strictEqual(r.stallsAfter, r.stallsBefore, 'benchmark shaders are not counted as game shader stalls');
});

test('cancel at any stage and context loss both stop the run and restore everything', async () => {
    const { page, errors, frames } = await boot({ file: FILE });
    await frames(30);
    const before = await page.evaluate(STATE);
    // cancel during the GPU stage of a Standard run
    const c1 = await page.evaluate(async () => {
        const p = V28.lab.start({ mode: 'standard', scope: 'full', pathway: 'universal', consent: true });
        while (!/^GPU/.test(V28.lab.progress().current)) await new Promise((res) => setTimeout(res, 50));
        const mid = { hold: V28.lab.holdSim, cls: document.body.classList.contains('agpe-lab-running'), hud: getComputedStyle(document.getElementById('agpe-lab-hud')).display, eta: V28.lab.progress().etaSec > 0 };
        document.getElementById('agpe-lab-hud-cancel').click();
        const out = await p;
        return { status: out.result.status, reason: out.result.abortReason, mid };
    });
    await frames(5);
    const after1 = await page.evaluate(STATE);
    assert.strictEqual(c1.status, 'cancelled');
    assert.match(c1.reason, /cancelled by the user/);
    assert.deepStrictEqual(c1.mid, { hold: true, cls: true, hud: 'block', eta: true });
    assert.deepStrictEqual(after1, before);
    // cancel with Esc during a gameplay test (V27.bench running)
    const c2 = await page.evaluate(async () => {
        const p = V28.lab.start({ mode: 'quick', scope: 'game', pathway: 'universal', consent: true });
        while (!V27.bench.running) await new Promise((res) => setTimeout(res, 50));
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
        const out = await p;
        return { status: out.result.status, reason: out.result.abortReason, menu: mainMenu.open };
    });
    await frames(5);
    const after2 = await page.evaluate(STATE);
    assert.strictEqual(c2.status, 'cancelled');
    assert.match(c2.reason, /Esc/);
    assert.deepStrictEqual(after2, before);
    // WebGL context loss during a GPU test
    const c3 = await page.evaluate(async () => {
        const p = V28.lab.start({ mode: 'quick', scope: 'gpu', pathway: 'universal', consent: true });
        while (!V28.lab.renderOverride) await new Promise((res) => setTimeout(res, 20));
        window.__lc = renderer.getContext().getExtension('WEBGL_lose_context'); window.__lc.loseContext();
        const out = await p;
        return { status: out.result.status, reason: out.result.abortReason };
    });
    assert.strictEqual(c3.status, 'cancelled');
    assert.match(c3.reason, /context was lost/);
    await page.evaluate(() => window.__lc.restoreContext());
    await page.waitForFunction(() => V28.ctxEvents.restored === 1, null, { timeout: 60000 });
    await frames(10);
    const after3 = await page.evaluate(STATE);
    assert.deepStrictEqual(after3, before);
    assert.deepStrictEqual(errors, []);
});

test('history respects the storage opt-out; comparisons; imported V27.bench reports; apply and rollback', async () => {
    const { page, frames } = await boot({ file: FILE });
    await frames(20);
    const r = await page.evaluate(async () => {
        localStorage.removeItem('valorant_v281_bench_history');
        const a = (await V28.lab.start({ mode: 'quick', scope: 'cpu', pathway: 'universal', consent: true })).result;
        localStorage.setItem('valorant_v16_ls_consent', 'false');
        const b = (await V28.lab.start({ mode: 'quick', scope: 'cpu', pathway: 'universal', consent: true })).result;
        const stored = (JSON.parse(localStorage.getItem('valorant_v281_bench_history') || '[]')).length;
        localStorage.removeItem('valorant_v16_ls_consent');
        const cmp = V28.lab.compare(a, b);
        // an imported V2.7.3-style V27.bench report against a run with the same map / scenario / quality
        const R = JSON.parse(JSON.stringify(a));
        R.game.runs.push({ id: 'reference', map: 'ascent', scenario: 'live_5v5', quality: 'high', fps: { avg: 100, low1: 80 }, v27Report: { version: '2.8.1', map: 'ascent', scenario: 'live_5v5', quality: 'high', fps: { avg: 110, low1: 88 }, cpuMs: { avg: 5 }, render: { calls: 100, triangles: 1000 } } });
        const imp = V28.lab.compareImported(JSON.stringify({ version: '2.7.3', map: 'ascent', scenario: 'live_5v5', quality: 'high', fps: { avg: 100, low1: 80 }, cpuMs: { avg: 5.5 }, render: { calls: 100, triangles: 1000 } }), R);
        const bad = V28.lab.compareImported('{oops', R);
        // apply a recommendation, then roll back
        const before = { q: adaptiveSettings.currentQuality, res: game.userSettings.resolutionScale || 100, mode: game.userSettings.qualityMode };
        const ap = V28.calib.apply({ label: 'test', config: { id: 'x', quality: 'low', res: 70, animQuality: null, label: 'LOW · 70%' } });
        const applied = { q: adaptiveSettings.currentQuality, res: game.userSettings.resolutionScale, mode: game.userSettings.qualityMode, saved: JSON.parse(localStorage.getItem('valorant_v16_user_settings') || '{}').resolutionScale };
        const un = V28.calib.undo();
        const restored = { q: adaptiveSettings.currentQuality, res: game.userSettings.resolutionScale || 100, mode: game.userSettings.qualityMode };
        return { mem: V28.lab.history.length, stored, cmp: { ok: cmp.ok, compatible: cmp.compatible, rows: cmp.rows.length, metrics: cmp.rows.map((x) => x.metric) }, imp: { ok: imp.ok, rows: imp.rows, note: imp.note }, bad, ap: ap.ok, before, applied, un: un.ok, restored, again: V28.calib.undo().ok };
    });
    assert.strictEqual(r.mem, 2, 'both runs kept in memory');
    assert.strictEqual(r.stored, 1, 'nothing written while local storage is off');
    assert.ok(r.cmp.ok && r.cmp.compatible && r.cmp.rows >= 5, JSON.stringify(r.cmp));
    assert.ok(r.cmp.metrics.some((m) => /^cpu score/.test(m)));
    assert.ok(r.imp.ok); assert.strictEqual(r.imp.rows[0].compatible, true); assert.strictEqual(r.imp.rows[0].baselineVersion, '2.7.3');
    assert.strictEqual(r.imp.rows[0].deltas.avgFpsPct, 10);
    assert.match(r.imp.note, /2\.7\.3/);
    assert.strictEqual(r.bad.ok, false);
    assert.ok(r.ap);
    assert.deepStrictEqual({ q: r.applied.q, res: r.applied.res, mode: r.applied.mode, saved: r.applied.saved }, { q: 'low', res: 70, mode: 'low', saved: 70 });
    assert.ok(r.un);
    assert.deepStrictEqual(r.restored, r.before);
    assert.strictEqual(r.again, false, 'one rollback per apply');
});

test('Benchmark & Calibration Center: consent step, live HUD, results, export', async () => {
    const { page, errors, frames } = await boot({ file: FILE, viewport: { width: 1280, height: 720 } });
    await frames(20);
    await page.evaluate(() => { settingsManager.toggleSettings(true); settingsManager.switchTab('system'); });
    await frames(5);
    const idle = await page.evaluate(() => ({ results: document.getElementById('agpe-lab-results').innerText, modes: document.querySelectorAll('[data-lab-mode].active').length, acc: document.getElementById('agpe-acc-grid').innerText, ctx: document.getElementById('agpe-ctx-tbl').rows.length }));
    assert.match(idle.results, /nothing runs until you start it/);
    assert.strictEqual(idle.modes, 1);
    assert.match(idle.acc, /FRAME-TIME BREAKDOWN/);
    assert.strictEqual(idle.ctx, 7, 'header + six contexts');
    await page.click('[data-lab-run="cpu"]');
    const confirm = await page.evaluate(() => ({ text: document.getElementById('agpe-lab-confirm').innerText, running: V28.lab.running }));
    assert.match(confirm.text, /CPU tests/); assert.match(confirm.text, /restored afterwards/);
    assert.strictEqual(confirm.running, false, 'the first click only asks');
    await page.click('#agpe-lab-start');
    await page.waitForFunction(() => V28.lab.running, null, { timeout: 10000 });
    await page.waitForFunction(() => /ETA/.test(document.getElementById('agpe-lab-hud-time').textContent) && document.getElementById('agpe-lab-hud-cur').textContent.length > 0, null, { timeout: 30000 });
    const hud = await page.evaluate(() => ({ settings: game.settingsOpen, txt: document.getElementById('agpe-lab-hud').innerText }));
    assert.strictEqual(hud.settings, false, 'Settings closes while the tests run');
    assert.match(hud.txt, /QUICK · CPU/);
    await page.waitForFunction(() => !V28.lab.running && game.settingsOpen, null, { timeout: 240000 });
    await frames(3);
    const done = await page.evaluate(() => ({ results: document.getElementById('agpe-lab-results').innerText, hist: document.getElementById('agpe-lab-hist').rows.length, state: document.getElementById('agpe-lab-state').textContent, tab: document.getElementById('settings-tab-system').classList.contains('active') }));
    assert.match(done.results, /CPU SCORE/); assert.match(done.results, /Pathfinding/);
    assert.strictEqual(done.hist, 2); assert.strictEqual(done.state, 'COMPLETE'); assert.ok(done.tab);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#agpe-lab-exp-json')]);
    assert.match(dl.suggestedFilename(), /^agpe-benchmark-b.*\.json$/);
    await page.click('[data-lab-a]'); await page.click('[data-lab-b]'); await page.click('#agpe-lab-compare');
    assert.match(await page.evaluate(() => document.getElementById('agpe-lab-cmp').textContent), /comparable/);
    assert.deepStrictEqual(errors, []);
});

test('V27.bench reports name the V2.8.1 build and the GPU timer scope', async () => {
    const { page, frames } = await boot({ file: FILE });
    await frames(20);
    const r = await page.evaluate(async () => { const x = await V27.bench.runScenario({ map: 'ascent', scenario: 'empty_map', quality: 'low', durationSec: 1, warmupSec: 0.5 }); return { v: x.version, scope: x.gpuTimerScope, ok: x.ok }; });
    assert.strictEqual(r.ok, true);
    assert.strictEqual(r.v, '2.8.1');
    assert.match(r.scope, /full-frame/);
});
