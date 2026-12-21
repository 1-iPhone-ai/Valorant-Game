// V2.8 Adaptive Graphics & Performance Engine (AGPE): hardware detection, rolling statistics,
// overlay, System & Performance Center, Personal PC Profile, context loss and API fallbacks.
// Runs against the V2.8 build (GAME_FILE_V28 overrides the path).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { boot, closeBrowser } = require('./harness');

const FILE = process.env.GAME_FILE_V28 || 'archive/versions/(V2.8) valorant-fps.html';
const SOURCES = ['detected', 'estimated', 'manual', 'unavailable'];

test.after(closeBrowser);

test('V2.8 boots cleanly; detection tags every field and invents nothing', async () => {
    const { page, errors, frames } = await boot({ file: FILE });
    await frames(30);
    const r = await page.evaluate(() => {
        const d = V28.hw.detect();
        const groups = ['gpu', 'cpu', 'memory', 'display', 'system', 'rendering', 'capabilities'];
        const bad = [];
        for (const g of groups) for (const k in d[g]) {
            const f = d[g][k];
            if (!f || typeof f !== 'object' || !('source' in f)) bad.push(g + '.' + k + ' (no source)');
            else if ((f.value === null) !== (f.source === 'unavailable')) bad.push(g + '.' + k + ' (null/unavailable mismatch)');
        }
        const gl = renderer.getContext();
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        return {
            bad, sources: groups.flatMap((g) => Object.values(d[g]).map((f) => f.source)),
            cpuModel: d.cpu.model, vram: d.gpu.vram,
            lp: d.cpu.logicalProcessors.value, hc: navigator.hardwareConcurrency,
            rendererString: d.gpu.rendererString.value, glRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
            maxTex: d.capabilities.maxTextureSize.value, glMaxTex: gl.getParameter(gl.MAX_TEXTURE_SIZE),
            exts: d.extensions.length, glExts: gl.getSupportedExtensions().length,
            backend: d.rendering.backend.value, hwacc: d.rendering.hardwareAcceleration.value,
            dpr: d.display.devicePixelRatio.value, buf: d.display.drawingBuffer.value,
            canvas: renderer.domElement.width + ' × ' + renderer.domElement.height,
            version: V28.VERSION, title: document.title
        };
    });
    assert.deepStrictEqual(errors, []);
    assert.deepStrictEqual(r.bad, []);
    for (const s of r.sources) assert.ok(SOURCES.includes(s), 'unknown source ' + s);
    // no fabricated specs: CPU model and VRAM are never exposed by browsers
    assert.strictEqual(r.cpuModel.source, 'unavailable');
    assert.strictEqual(r.cpuModel.value, null);
    assert.strictEqual(r.vram.source, 'unavailable');
    assert.strictEqual(r.lp, r.hc);
    assert.strictEqual(r.rendererString, r.glRenderer);
    assert.strictEqual(r.maxTex, r.glMaxTex);
    assert.strictEqual(r.exts, r.glExts);
    assert.match(r.backend, /^WebGL [12]\.0 · three\.js r128$/);
    // CI renders with SwiftShader: it must be reported as software rendering
    assert.match(r.hwacc, /software/i);
    assert.strictEqual(r.buf, r.canvas);
    assert.strictEqual(r.version, '2.8.0');
    assert.match(r.title, /V2\.8/);
});

test('renderer-string parsing and GPU classification', async () => {
    const { page } = await boot({ file: FILE });
    const r = await page.evaluate(() => {
        const p = (s) => { const x = V28.hw.parseRenderer(s); return [x.vendor, x.model, x.angleBackend, x.generalized]; };
        return {
            nv: p('ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 (0x00002206) Direct3D11 vs_5_0 ps_5_0, D3D11)'),
            amd: p('ANGLE (AMD, AMD Radeon RX 7900 XTX (0x0000744C) Direct3D11 vs_5_0 ps_5_0, D3D11)'),
            intel: p('ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E92) Direct3D11 vs_5_0 ps_5_0, D3D11)'),
            apple: p('ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)'),
            vk: p('ANGLE (NVIDIA Corporation, NVIDIA GeForce GTX 1660/PCIe/SSE2, OpenGL 4.5.0)'),
            ff: p('NVIDIA GeForce GTX 980, or similar'),
            safari: p('Apple GPU'),
            sw: p('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'),
            cls: [
                V28.hw.classifyGpu(V28.hw.parseRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 (0x00002206) Direct3D11 vs_5_0 ps_5_0, D3D11)'), false),
                V28.hw.classifyGpu(V28.hw.parseRenderer('ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E92) Direct3D11 vs_5_0 ps_5_0, D3D11)'), false),
                V28.hw.classifyGpu(V28.hw.parseRenderer('Adreno (TM) 740'), false),
                V28.hw.classifyGpu(null, true)
            ]
        };
    });
    assert.deepStrictEqual(r.nv, ['NVIDIA', 'NVIDIA GeForce RTX 3080', 'D3D11', false]);
    assert.deepStrictEqual(r.amd, ['AMD', 'AMD Radeon RX 7900 XTX', 'D3D11', false]);
    assert.deepStrictEqual(r.intel, ['Intel', 'Intel UHD Graphics 630', 'D3D11', false]);
    assert.deepStrictEqual(r.apple, ['Apple', 'Apple M2 Pro', 'Metal', false]);
    assert.deepStrictEqual(r.vk.slice(0, 3), ['NVIDIA', 'NVIDIA GeForce GTX 1660/PCIe/SSE2', 'OpenGL']);
    assert.deepStrictEqual(r.ff, ['NVIDIA', 'NVIDIA GeForce GTX 980', null, true]);
    assert.strictEqual(r.safari[3], true);
    assert.strictEqual(r.sw[0], 'Software renderer');
    assert.deepStrictEqual(r.cls, ['discrete', 'integrated', 'mobile', 'software']);
});

test('rolling statistics match exact sorted computation; lows, percentiles, spikes, window', async () => {
    const { page } = await boot({ file: FILE });
    const r = await page.evaluate(() => {
        const M = V28.monitor;
        // one synchronous block: no game frame can interleave with the synthetic series
        const run = (series) => {
            M.reset();
            M.record(16, 1, 1, 0, 0); // the first interval after a reset is dropped by design
            for (const ms of series) M.record(ms, 1, 2, 100, 5000);
            return Object.assign({}, M.refresh(performance.now()));
        };
        const exact = (series) => {
            const a = series.slice().sort((x, y) => x - y), n = a.length;
            const mean = a.reduce((s, v) => s + v, 0) / n;
            const k1 = Math.ceil(n * 0.01), k01 = Math.ceil(n * 0.001);
            const w = (k) => a.slice(n - k).reduce((s, v) => s + v, 0) / k;
            return { fpsAvg: 1000 / mean, low1: 1000 / w(k1), low01: 1000 / w(k01), p95: a[Math.ceil(n * 0.95) - 1], median: a[Math.ceil(n * 0.5) - 1], max: a[n - 1] };
        };
        // a: steady 10 ms with ten 50 ms frames
        const a = []; for (let i = 0; i < 990; i++) a.push(10); for (let i = 0; i < 10; i++) a.push(50);
        // b: pseudo-random mix (deterministic LCG), 1500 frames
        const b = []; let x = 12345; for (let i = 0; i < 1500; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; b.push(6 + (x % 1000) / 100 + (i % 97 === 0 ? 30 : 0)); }
        const ra = run(a), rb = run(b);
        // c: window eviction keeps only the last 20 s (3000 frames x 10 ms = 30 s)
        const c = []; for (let i = 0; i < 3000; i++) c.push(10);
        const rc = run(c);
        // d: a steady slow frame rate is not stutter
        const d = []; for (let i = 0; i < 300; i++) d.push(100);
        M.reset(); M.record(16, 1, 1, 0, 0); for (const v of d) M.record(v, 1, 1, 0, 0); M.refresh(performance.now());
        for (const v of d) M.record(v, 1, 1, 0, 0);
        const rd = Object.assign({}, M.refresh(performance.now()));
        M.reset();
        return { ra, rb, rc, rd, ea: exact(a), eb: exact(b) };
    });
    const near = (a, b, tol, label) => assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} vs ${b}`);
    for (const [s, e, name] of [[r.ra, r.ea, 'a'], [r.rb, r.eb, 'b']]) {
        near(s.fpsAvg, e.fpsAvg, 1e-3 * e.fpsAvg, name + ' avg fps');
        near(s.low1, e.low1, 0.01 * e.low1, name + ' 1% low');
        near(s.low01, e.low01, 0.01 * e.low01, name + ' 0.1% low');
        near(s.frameMsP95, e.p95, 0.06, name + ' p95');
        near(s.frameMsMedian, e.median, 0.06, name + ' median');
        near(s.frameMsMax, e.max, 0.06, name + ' max');
    }
    assert.strictEqual(r.ra.frames, 1000);
    assert.strictEqual(r.ra.low01Weak, false);
    assert.strictEqual(r.ra.drawCalls, 100);
    near(r.ra.updMs, 1, 1e-6, 'update ms');
    near(r.ra.renMs, 2, 1e-6, 'render ms');
    near(r.rc.windowSec, 20, 0.011, 'window seconds');
    assert.strictEqual(r.rc.frames, 2000);
    assert.strictEqual(r.rd.spikes, 0, 'steady 10 FPS must not count as spikes');
    assert.strictEqual(r.rd.hitches50, 0);
});

test('overlay modes, position, opacity and frequency persist; overlay never takes input', async () => {
    const { page, errors, frames } = await boot({ file: FILE });
    await page.evaluate(() => { V28.settings.set('overlayMode', 'advanced'); V28.settings.set('overlayPos', 'bottom-left'); V28.settings.set('overlayOpacity', 0.6); V28.settings.set('overlayHz', 10); V28.overlay.apply(); });
    await frames(30);
    const a = await page.evaluate(() => {
        const el = document.getElementById('agpe-overlay');
        const cs = getComputedStyle(el);
        return { display: cs.display, pe: cs.pointerEvents, cls: el.className, op: el.style.opacity, text: el.textContent, graph: getComputedStyle(el.querySelector('canvas')).display };
    });
    assert.strictEqual(a.display, 'block');
    assert.strictEqual(a.pe, 'none');
    assert.match(a.cls, /agpe-pos-bottom-left/);
    assert.strictEqual(a.op, '0.6');
    assert.match(a.text, /FPS \d+/);
    assert.match(a.text, /1% \d+/);
    assert.match(a.text, /GPU /);
    assert.strictEqual(a.graph, 'block');
    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 180000 });
    await frames(20);
    const b = await page.evaluate(() => ({ s: Object.assign({}, V28.settings.s), cls: document.getElementById('agpe-overlay').className }));
    assert.deepStrictEqual(b.s, { overlayMode: 'advanced', overlayPos: 'bottom-left', overlayOpacity: 0.6, overlayHz: 10 });
    assert.match(b.cls, /agpe-mode-advanced/);
    for (const m of ['minimal', 'detailed', 'off']) {
        await page.evaluate((m) => { V28.settings.set('overlayMode', m); V28.overlay.apply(); }, m);
        await frames(8);
        const v = await page.evaluate(() => { const el = document.getElementById('agpe-overlay'); return { d: getComputedStyle(el).display, t: el.textContent }; });
        if (m === 'off') assert.strictEqual(v.d, 'none');
        else { assert.strictEqual(v.d, 'block'); assert.match(v.t, /FPS/); }
    }
    // invalid stored values fall back to defaults
    await page.evaluate(() => { localStorage.setItem('valorant_v28_agpe_settings', JSON.stringify({ overlayMode: 'bogus', overlayOpacity: 'x', overlayHz: 7 })); });
    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 180000 });
    const c = await page.evaluate(() => Object.assign({}, V28.settings.s));
    assert.deepStrictEqual(c, { overlayMode: 'off', overlayPos: 'top-right', overlayOpacity: 0.88, overlayHz: 4 });
    assert.deepStrictEqual(errors, []);
});

test('Personal PC Profile: save, reload, export/import round trip, sanitising, reset, storage opt-out', async () => {
    const { page, frames } = await boot({ file: FILE });
    const P = { cpuModel: 'Test CPU 9000 <b>', gpuModel: 'Test GPU X', cpuCores: 8, cpuThreads: 16, ramGB: 32, vramGB: 12, monitorWidth: 2560, monitorHeight: 1440, monitorHz: 165, targetFps: 240 };
    const exported = await page.evaluate((P) => { V28.profile.set(P); return V28.profile.exportJSON(); }, P);
    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 180000 });
    const r = await page.evaluate((exported) => {
        const loaded = V28.profile.data;
        V28.profile.reset();
        const afterReset = V28.profile.isEmpty() && localStorage.getItem('valorant_v28_pc_profile') === null;
        const imp = V28.profile.importJSON(exported);
        const reimported = V28.profile.data;
        const bad1 = V28.profile.importJSON('{not json');
        const bad2 = V28.profile.importJSON('{"foo":1}');
        const clamp = V28.profile.sanitize({ cpuThreads: 99999, ramGB: -5, monitorHz: 'abc' });
        return { loaded, afterReset, imp, reimported, bad1, bad2, clamp };
    }, exported);
    assert.strictEqual(r.loaded.cpuModel, 'Test CPU 9000 b', 'angle brackets are stripped');
    assert.strictEqual(r.loaded.cpuThreads, 16);
    assert.strictEqual(r.loaded.monitorHz, 165);
    assert.ok(r.afterReset);
    assert.deepStrictEqual(r.imp, { ok: true });
    assert.deepStrictEqual(r.reimported, r.loaded);
    assert.strictEqual(r.bad1.ok, false);
    assert.strictEqual(r.bad2.ok, false);
    assert.deepStrictEqual([r.clamp.cpuThreads, r.clamp.ramGB, r.clamp.monitorHz], [512, 0.5, null]);
    // with the game's storage opt-out, nothing is written
    const o = await page.evaluate(() => {
        localStorage.removeItem('valorant_v28_pc_profile');
        localStorage.setItem('valorant_v16_ls_consent', 'false');
        V28.profile.set({ cpuModel: 'Private' });
        V28.settings.set('overlayMode', 'minimal');
        const res = [localStorage.getItem('valorant_v28_pc_profile'), V28.profile.data.cpuModel];
        localStorage.removeItem('valorant_v16_ls_consent');
        return res;
    });
    assert.deepStrictEqual(o, [null, 'Private']);
    await frames(2);
});

test('System & Performance Center: tab renders, updates live, report, typing stays in the form', async () => {
    const { page, errors, frames } = await boot({ file: FILE });
    await page.evaluate(() => { settingsManager.toggleSettings ? settingsManager.toggleSettings(true) : null; });
    const opened = await page.evaluate(() => {
        if (!game.settingsOpen) { const k = Object.keys(settingsManager).find((n) => /toggle/i.test(n) && typeof settingsManager[n] === 'function'); if (k) settingsManager[k](true); }
        settingsManager.switchTab('system');
        return { open: game.settingsOpen, active: document.getElementById('settings-tab-system').classList.contains('active') };
    });
    assert.deepStrictEqual(opened, { open: true, active: true });
    await frames(40);
    const r = await page.evaluate(() => {
        const pane = document.getElementById('settings-tab-system');
        return {
            cards: pane.querySelectorAll('.agpe-card').length,
            stats: pane.querySelectorAll('.agpe-stat').length,
            liveText: pane.querySelector('#agpe-live-grid').textContent,
            diag: pane.querySelectorAll('.agpe-dg').length,
            exts: pane.querySelector('#agpe-exts').textContent.split('\n').filter(Boolean).length,
            glExts: renderer.getContext().getSupportedExtensions().length,
            modeBtns: pane.querySelectorAll('[data-agpe-mode]').length,
            targets: Array.from(pane.querySelectorAll('[data-agpe-target]')).map((b) => +b.dataset.agpeTarget),
            badges: ['detected', 'estimated', 'unavailable'].map((s) => pane.querySelectorAll('.agpe-src-' + s).length > 0),
            gpuWanted: V28.gpuTimer.state.wanted
        };
    });
    assert.strictEqual(r.cards, 6);
    assert.ok(r.stats >= 12, 'live stat tiles ' + r.stats);
    assert.match(r.liveText, /CURRENT FPS/);
    assert.match(r.liveText, /1% \/ 0\.1% LOW/);
    assert.ok(r.diag >= 1);
    assert.strictEqual(r.exts, r.glExts);
    assert.strictEqual(r.modeBtns, 5);
    assert.deepStrictEqual(r.targets, [60, 120, 144, 165, 240, 360, 0]);
    assert.deepStrictEqual(r.badges, [true, true, true]);
    assert.strictEqual(r.gpuWanted, true, 'GPU timing runs while the center is visible');
    // typing "p" (the settings key) into a profile field must not close settings or reach the game
    await page.click('[data-agpe-prof="cpuModel"]');
    await page.keyboard.type('pp wasd');
    const t = await page.evaluate(() => ({ open: game.settingsOpen, val: document.querySelector('[data-agpe-prof="cpuModel"]').value }));
    assert.deepStrictEqual(t, { open: true, val: 'pp wasd' });
    // advisory mode / target selection changes nothing in the graphics settings
    const before = await page.evaluate(() => [adaptiveSettings.currentQuality, renderer.getPixelRatio(), game.userSettings.fpsCap]);
    await page.click('[data-agpe-mode="competitive"]');
    await page.click('[data-agpe-target="165"]');
    await frames(10);
    const after = await page.evaluate(() => [adaptiveSettings.currentQuality, renderer.getPixelRatio(), game.userSettings.fpsCap, V28.opt.state.mode, V28.opt.state.target]);
    assert.deepStrictEqual(after.slice(0, 3), before);
    assert.deepStrictEqual(after.slice(3), ['competitive', 165]);
    // explicit "apply as cap" writes the existing limiter
    await page.click('#agpe-apply-cap');
    assert.strictEqual(await page.evaluate(() => game.userSettings.fpsCap), 165);
    // report
    const rep = await page.evaluate(() => { const r = V28.buildReport(); return { keys: Object.keys(r), text: V28.reportText(r), json: JSON.stringify(r).length }; });
    for (const k of ['hardware', 'rendering', 'capabilities', 'extensions', 'webgpu', 'performance', 'configuration', 'diagnostics']) assert.ok(rep.keys.includes(k), 'report has ' + k);
    assert.match(rep.text, /== GPU ==/);
    assert.match(rep.text, /not system-wide CPU usage/);
    // closing the center stops GPU timing (overlay off)
    await page.evaluate(() => { settingsManager.switchTab('video'); });
    await frames(5);
    assert.strictEqual(await page.evaluate(() => V28.gpuTimer.state.wanted), false);
    await page.evaluate(() => { game.userSettings.fpsCap = 0; });
    assert.deepStrictEqual(errors, []);
});

test('FPS cap pills include 165 and 360 and drive the existing limiter', async () => {
    const { page, errors, frames } = await boot({ file: FILE });
    const caps = await page.evaluate(() => Array.from(document.querySelectorAll('#setting-fps-cap-pills [data-fpscap]')).map((b) => +b.dataset.fpscap));
    assert.deepStrictEqual(caps, [0, 30, 60, 120, 144, 165, 240, 360]);
    await page.evaluate(() => document.querySelector('[data-fpscap="360"]').click());
    assert.strictEqual(await page.evaluate(() => game.userSettings.fpsCap), 360);
    await frames(10);
    await page.evaluate(() => document.querySelector('[data-fpscap="0"]').click());
    assert.deepStrictEqual(errors, []);
});

test('WebGL context loss and restore: the game keeps running and AGPE records both', async () => {
    const { page, errors, frames } = await boot({ file: FILE });
    await page.evaluate(() => { V28.settings.set('overlayMode', 'advanced'); V28.overlay.apply(); });
    await frames(10);
    await page.evaluate(() => { window.__lc = renderer.getContext().getExtension('WEBGL_lose_context'); window.__lc.loseContext(); });
    await page.waitForFunction(() => V28.ctxEvents.isLost, null, { timeout: 30000 });
    await frames(5);   // the loop keeps running while the context is lost
    await page.evaluate(() => window.__lc.restoreContext());
    await page.waitForFunction(() => V28.ctxEvents.restored === 1, null, { timeout: 60000 });
    await frames(20);
    const r = await page.evaluate(() => ({ ev: Object.assign({}, V28.ctxEvents), lost: renderer.getContext().isContextLost(), calls: renderer.info.render.calls, diag: V28.diagnostics(V28.hw.detect(), V28.stats).map((d) => d.text).join(' | ') }));
    assert.strictEqual(r.ev.lost, 1);
    assert.strictEqual(r.ev.restored, 1);
    assert.strictEqual(r.lost, false);
    assert.ok(r.calls > 0, 'rendering resumed');
    assert.match(r.diag, /context was lost 1×/);
    await page.evaluate(() => { V28.settings.set('overlayMode', 'off'); V28.overlay.apply(); });
    // THREE logs its own context-loss / restore messages with console.log, not console.error
    assert.deepStrictEqual(errors, []);
});

test('missing browser APIs fall back to "unavailable" without errors', async () => {
    const { page, errors, frames } = await boot({
        file: FILE,
        initScript: () => {
            try { Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true }); } catch (e) {}
            try { Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => undefined, configurable: true }); } catch (e) {}
            try { Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined, configurable: true }); } catch (e) {}
            try { Object.defineProperty(Performance.prototype, 'memory', { get: () => undefined, configurable: true }); } catch (e) {}
            for (const C of [WebGLRenderingContext, typeof WebGL2RenderingContext !== 'undefined' ? WebGL2RenderingContext : null]) {
                if (!C) continue;
                const orig = C.prototype.getExtension;
                C.prototype.getExtension = function (n) { return /debug_renderer_info|timer_query/i.test(n) ? null : orig.call(this, n); };
                const origList = C.prototype.getSupportedExtensions;
                C.prototype.getSupportedExtensions = function () { return (origList.call(this) || []).filter((n) => !/debug_renderer_info|timer_query/i.test(n)); };
            }
        }
    });
    await page.evaluate(() => { V28.settings.set('overlayMode', 'detailed'); V28.overlay.apply(); });
    await frames(20);
    const r = await page.evaluate(async () => {
        await V28.hw.detectExtras();
        const d = V28.hw.detect();
        return { mem: d.memory.deviceMemoryGB.source, heap: d.memory.jsHeapLimitMB.source, webgpu: V28.hw.webgpu.status, timer: d.features.timerQuery, gpuSrc: V28.stats.gpuSource, model: d.gpu.model.source, ov: document.getElementById('agpe-overlay').textContent };
    });
    assert.strictEqual(r.mem, 'unavailable');
    assert.strictEqual(r.heap, 'unavailable');
    assert.strictEqual(r.webgpu, 'unsupported');
    assert.strictEqual(r.timer, false);
    assert.match(r.gpuSrc, /unavailable/);
    assert.ok(['detected', 'estimated'].includes(r.model), 'masked renderer string still reported: ' + r.model);
    assert.match(r.ov, /GPU n\/a/);
    await page.evaluate(() => { V28.settings.set('overlayMode', 'off'); V28.overlay.apply(); });
    assert.deepStrictEqual(errors, []);
});

test('diagnostics overhead: per-frame cost and no new shader programs', async () => {
    const { page, frames } = await boot({ file: FILE });
    await frames(20);
    const r = await page.evaluate(() => {
        const M = V28.monitor;
        const N = 200000;
        let t = performance.now();
        for (let i = 0; i < N; i++) M.record(8 + (i % 7), 1, 1, 100, 1000);
        const recUs = (performance.now() - t) * 1000 / N;
        t = performance.now();
        for (let i = 0; i < 200; i++) M.refresh(performance.now());
        const refreshUs = (performance.now() - t) * 1000 / 200;
        M.reset();
        return { recUs, refreshUs, programs: renderer.info.programs.length, watermark: perfTelemetry.programWatermark };
    });
    // generous bounds for slow CI runners; typical: well under 1 µs and ~20-60 µs
    assert.ok(r.recUs < 5, 'record() µs per frame: ' + r.recUs);
    assert.ok(r.refreshUs < 2000, 'refresh() µs: ' + r.refreshUs);
    assert.ok(r.programs <= r.watermark, 'AGPE adds no shader programs');
});

test('engine integration: one GPU timer (V27.profiler), qualityController adapters, profiler, bench, perf', async () => {
    const { page, errors, frames } = await boot({ file: FILE });
    await frames(10);
    const a = await page.evaluate(() => {
        const before = V27.profiler.gpuStatus().sampling;
        settingsManager.toggleSettings(true);
        settingsManager.switchTab('system');
        return { before, controllers: Object.keys(V28.opt.controllers).sort(), sources: Object.values(V28.opt.controllers).map((c) => c.source) };
    });
    assert.strictEqual(a.before, false, 'no GPU sampling until a view needs it');
    assert.deepStrictEqual(a.controllers, ['dynamicResolution', 'qualityScaler']);
    assert.ok(a.sources.every(Boolean));
    await frames(20);
    const b = await page.evaluate(() => {
        const pane = document.getElementById('settings-tab-system');
        const dr = V28.opt.controllers.dynamicResolution, qs = V28.opt.controllers.qualityScaler;
        return {
            sampling: V27.profiler.gpuStatus().sampling, profilerOn: V27.profiler.enabled,
            engineTiles: pane.querySelectorAll('#agpe-engine-grid .agpe-stat').length,
            engineText: pane.querySelector('#agpe-engine-grid').textContent,
            scale: dr.getScale(), range: dr.getRange(), level: qs.getLevel(), quality: adaptiveSettings.currentQuality,
            qcPixelScales: qualityController.PIXEL_SCALES.slice()
        };
    });
    assert.strictEqual(b.sampling, true, 'the System center turns on GPU-only sampling of the existing timer');
    assert.strictEqual(b.profilerOn, false, 'the 14-phase profiler stays off');
    assert.strictEqual(b.engineTiles, 6);
    assert.match(b.engineText, /QUALITY CONTROLLER/);
    assert.match(b.engineText, /DYNAMIC RESOLUTION/);
    assert.match(b.engineText, /V27\.bench/);
    assert.deepStrictEqual(b.range, b.qcPixelScales);
    assert.strictEqual(b.level, b.quality);
    // the profiler toggle drives V27.profiler; the phase breakdown appears
    await page.click('#agpe-prof-toggle');
    await frames(25);
    const c = await page.evaluate(() => ({ on: V27.profiler.enabled, btn: document.getElementById('agpe-prof-toggle').textContent, ph: document.getElementById('agpe-phases').textContent }));
    assert.strictEqual(c.on, true);
    assert.match(c.btn, /ON/);
    assert.match(c.ph, /CPU phases \(avg ms, gameplay frames\): |records phases during gameplay only/);
    await page.click('#agpe-prof-toggle');
    assert.strictEqual(await page.evaluate(() => V27.profiler.enabled), false);
    // target -> Auto-Adaptive controller target (explicit click only)
    const hz0 = await page.evaluate(() => qualityController.frameTargetHz);
    await page.click('[data-agpe-target="165"]');
    assert.strictEqual(await page.evaluate(() => qualityController.frameTargetHz), hz0, 'choosing a target alone changes nothing');
    await page.click('#agpe-apply-auto');
    assert.deepStrictEqual(await page.evaluate(() => [qualityController.frameTargetHz, game.userSettings.autoTargetHz]), [165, 165]);
    await page.click('[data-agpe-target="360"]');
    await page.click('#agpe-apply-auto');
    assert.strictEqual(await page.evaluate(() => qualityController.frameTargetHz), 165, '360 is not a controller target: unchanged');
    await page.click('[data-agpe-target="60"]');
    await page.click('#agpe-apply-auto');
    assert.strictEqual(await page.evaluate(() => qualityController.frameTargetHz), 55, '60 maps to the 55 Hz standard');
    // the existing Auto-Adaptive pills include 165
    assert.deepStrictEqual(await page.evaluate(() => Array.from(document.querySelectorAll('#setting-autotarget-pills [data-targethz]')).map((x) => +x.dataset.targethz)), [55, 120, 144, 165, 240]);
    // report carries the engine block
    const r = await page.evaluate(() => { const x = V28.buildReport(); return { e: Object.keys(x.engine), txt: V28.reportText(x) }; });
    assert.deepStrictEqual(r.e, ['qualityController', 'gpuTimer', 'cpuPhaseProfiler', 'resources', 'lastBenchmark', 'registeredControllers']);
    assert.match(r.txt, /== Engine systems ==/);
    // the benchmark button opens the existing V27.bench suite (and closes settings)
    await page.click('#agpe-open-bench');
    await frames(3);
    // V27.bench.active means "a benchmark is running"; the open panel is #v27-bench-panel
    assert.deepStrictEqual(await page.evaluate(() => { const el = document.getElementById('v27-bench-panel'); return [!!el && getComputedStyle(el).display !== 'none', game.settingsOpen, V27.bench.running]; }), [true, false, false]);
    await page.evaluate(() => V27.bench.close());
    await frames(5);
    assert.strictEqual(await page.evaluate(() => V27.profiler.gpuStatus().sampling), false, 'sampling stops once the center is closed');
    assert.deepStrictEqual(errors, []);
});
