'use strict';
// V3.0 Ascension engineering benchmark (a command-line tool, not a test): the baseline build and the candidate build,
// the same seeded scenarios, alternating, with repeats. It measures the game's own JavaScript with rasterisation taken
// out (on this kind of machine software WebGL is most of a frame), the simulation step and the squad AI, frame
// intervals with the software renderer, save latency and sizes, replay storage, memory, a long career and the cost of
// each V3.0 per-frame listener. See docs/branches/main/BENCHMARKS.md for the commands and a recorded run.
//
//   git show origin/main:game/valorant-fps.html > game/_perf_baseline.html
//   node tests/tools/ascension-perf.js --a game/_perf_baseline.html --b game/valorant-fps.html --out perf.json
//
//   --repeats N         runs of each build (default 3); the order alternates A B, B A, A B
//   --only K            run repeat K only and add it to --out (to give up the machine between repeats)
//   --report            print the tables from --out and run nothing
//   --parts LIST        js,sim,render,storage (both builds), listeners,long (candidate only); default all
//   --scenarios LIST    of menu,wave,deathmatch,match,spectate (both builds), broadcast,scenario,debrief (candidate)
//   --seconds S         recording per scenario with rendering taken out (default 12), after --warm S (default 3)
//   --render-seconds S  recording per scenario with rendering (default 20), Wave and Match
//   --sim-seconds S     game seconds of Match stepped as fast as possible (default 90)
//   --seasons N         length of the long career (default 20)
//   --bSettings JSON    settings put on the candidate after boot, e.g. '{"v30AiMind":"off"}'
//
// Every number is from this machine: headless Chromium with SwiftShader (no GPU), shared CPUs. They compare builds;
// they are not a frame rate on real hardware.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { boot, closeBrowser } = require('../harness');
const { RETAKE } = require('./lifecycle-probe');

const REPO = path.resolve(__dirname, '..', '..');

// ---- options --------------------------------------------------------------------------------------------------------
function parseArgs(argv) {
    const o = {
        a: 'game/_perf_baseline.html', b: 'game/valorant-fps.html', repeats: 3, only: null, report: false, out: null,
        parts: ['js', 'sim', 'render', 'storage', 'listeners', 'long'],
        scenarios: ['menu', 'wave', 'deathmatch', 'match', 'spectate', 'broadcast', 'scenario', 'debrief'],
        seconds: 12, warm: 3, renderSeconds: 20, simSeconds: 90, seasons: 20, seed: 4242, bSettings: null
    };
    const list = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
    for (let i = 0; i < argv.length; i++) {
        const k = argv[i];
        const val = () => { if (i + 1 >= argv.length) throw new Error(k + ' needs a value'); return argv[++i]; };
        if (k === '--a') o.a = val();
        else if (k === '--b') o.b = val();
        else if (k === '--repeats') o.repeats = Math.max(1, parseInt(val(), 10));
        else if (k === '--only') o.only = Math.max(0, parseInt(val(), 10));
        else if (k === '--report') o.report = true;
        else if (k === '--out') o.out = val();
        else if (k === '--parts') o.parts = list(val());
        else if (k === '--scenarios') o.scenarios = list(val());
        else if (k === '--seconds') o.seconds = Math.max(1, parseFloat(val()));
        else if (k === '--warm') o.warm = Math.max(0, parseFloat(val()));
        else if (k === '--render-seconds') o.renderSeconds = Math.max(1, parseFloat(val()));
        else if (k === '--sim-seconds') o.simSeconds = Math.max(1, parseFloat(val()));
        else if (k === '--seasons') o.seasons = Math.max(1, parseInt(val(), 10));
        else if (k === '--seed') o.seed = parseInt(val(), 10) || 4242;
        else if (k === '--bSettings') o.bSettings = JSON.parse(val());
        else throw new Error('unknown option ' + k);
    }
    return o;
}

// ---- in the page, before the game -----------------------------------------------------------------------------------
const INIT = (cfg) => {
    let s = cfg.seed >>> 0 || 1;
    window.__seed = (n) => { s = (n >>> 0) || 1; };
    Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    const real = performance.now.bind(performance);
    const F = window.__frames = { on: false, cpu: [], gap: [], sim: [], step: [], ai: [], last: 0, inStep: 0, pre: null, real };
    const rRAF = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = function (cb) {
        if (!cb || cb.name !== 'animate') return rRAF(cb);
        return rRAF(function (t) {
            if (F.pre) F.pre();
            if (!F.on) { F.last = 0; cb(t); return; }
            F.inStep = 0;
            const t0 = real();
            cb(t);
            const t1 = real();
            F.cpu.push(t1 - t0);
            F.sim.push(F.inStep);
            if (F.last) F.gap.push(t0 - F.last);
            F.last = t0;
        });
    };
    if (!cfg.listeners) return;
    // Every V3.0 listener timed, under its event and the line that subscribed it
    const L = window.__listeners = {};
    let V = null;
    Object.defineProperty(window, 'V30', {
        configurable: true,
        get() { return V; },
        set(v) {
            V = v;
            let on = null;
            Object.defineProperty(v, 'on', {
                configurable: true, enumerable: true,
                get() { return on; },
                set(subscribe) {
                    on = (name, fn) => {
                        const line = /\.html:(\d+)/.exec((new Error().stack || '').split('\n')[2] || '');
                        const id = name + '@' + (line ? line[1] : '?');
                        const e = L[id] || (L[id] = { name, calls: 0, ms: 0, max: 0 });
                        return subscribe(name, function (a, b) {
                            const t0 = real();
                            try { return fn(a, b); } finally { const d = real() - t0; e.calls++; e.ms += d; if (d > e.max) e.max = d; }
                        });
                    };
                }
            });
        }
    });
};

// ---- in the page, after boot ----------------------------------------------------------------------------------------
const INSTALL = () => {
    const F = window.__frames, real = F.real;
    const step = window.stepSimulation;
    window.stepSimulation = function (dt, timeMs) {
        const t0 = real();
        step(dt, timeMs);
        const d = real() - t0;
        F.inStep += d;
        if (F.on || F.simOn) F.step.push(d);
    };
    if (V25.ai) {
        const ai = V25.ai.step;
        V25.ai.step = function (dt, timeMs) {
            const t0 = real();
            ai.call(this, dt, timeMs);
            if (F.on || F.simOn) F.ai.push(real() - t0);
        };
    }
    // Damage still runs its course (arcs, sounds, recap) and takes nothing: every run fights to the same length
    const take = window.takeDamage;
    window.takeDamage = function (amount, sourcePos, source) { return take.call(this, 0, sourcePos, source); };
    // Rasterisation out: the scene is still brought up to date, as the renderer would, and nothing is drawn
    const R = { render: renderer.render, clear: renderer.clear, clearDepth: renderer.clearDepth };
    window.__draw = (on) => {
        if (on) { Object.assign(renderer, R); return; }
        renderer.render = (s, c) => { if (s.autoUpdate) s.updateMatrixWorld(); if (c.parent === null) c.updateMatrixWorld(); };
        renderer.clear = () => {};
        renderer.clearDepth = () => {};
    };
};

// ---- scenarios --------------------------------------------------------------------------------------------------------
const CANDIDATE_ONLY = ['broadcast', 'scenario', 'debrief'];
async function toWave(g) {
    await g.evaluate(() => {
        window.__frames.pre = null;
        if (window.V30 && V30.scenario && V30.scenario.active()) V30.scenario.exit();
        if (window.V30 && V30.debrief && V30.debrief.isOpen()) V30.debrief.close();
        if (mainMenu.open) mainMenu.hide();
        replayDirector.stop();
        tacticalDirector.setGameMode('wave');
    });
    await g.frames(2);
}
// The buy phase is cut short and a finished match starts again, so a recording is of play
const KEEP_LIVE = () => {
    window.__frames.pre = () => {
        if (!matchMode.active) return;
        if (matchMode.phase === 'buy' && matchMode.phaseEndsAt > performance.now() + 500) { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); }
        else if (matchMode.phase === 'over') tacticalDirector.setGameMode('match');
    };
};
async function live(g) {
    await g.evaluate(KEEP_LIVE);
    await g.page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 120000, polling: 50 });
}
async function enter(g, name, seed) {
    await toWave(g);
    await g.evaluate((n) => { window.__seed(n); if (V25.ai) V25.ai.dev.setSeed(n); }, seed);
    if (name === 'menu') await g.evaluate(() => mainMenu.show('main'));
    else if (name === 'wave') await g.evaluate(() => tacticalDirector.setGameMode('wave'));
    else if (name === 'deathmatch') await g.evaluate(() => tacticalDirector.setGameMode('deathmatch'));
    else if (name === 'match') { await g.evaluate(() => tacticalDirector.setGameMode('match')); await live(g); }
    else if (name === 'spectate') {
        await g.evaluate(() => { const was = game.userSettings.aiSquad; game.userSettings.aiSquad = 'spectate'; tacticalDirector.setGameMode('match'); game.userSettings.aiSquad = was; });
        await live(g);
    } else if (name === 'broadcast') {
        const ok = await g.evaluate(() => V30.broadcast.watch({ series: 1, length: 'short', map: 'ascent' }));
        if (!ok) throw new Error('broadcast refused');
        await live(g);
    } else if (name === 'scenario') {
        const r = await g.evaluate((d) => V30.scenario.start(Object.assign({}, d, { timeLimit: 120 }), { leave: true }), RETAKE);
        if (!r.ok) throw new Error('scenario: ' + r.reason);
        await live(g);
    } else if (name === 'debrief') {
        await recordMatch(g, 3);
        const r = await g.evaluate(() => { const r = V30.debrief.open({ which: 'last' }); if (r.ok) { V30.debrief.seek(0); V30.debrief.play(true); } return r; });
        if (!r.ok) throw new Error('debrief: ' + r.reason);
    }
}
// A short match with `rounds` decided rounds, so there is something recorded, then back to Wave
async function recordMatch(g, rounds) {
    await g.evaluate(() => tacticalDirector.setGameMode('match'));
    for (let i = 0; i < rounds; i++) {
        await g.evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
        await g.page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 120000, polling: 50 });
        await g.evaluate(() => { V25.ai.dev.fast(12000); if (matchMode.phase === 'live') matchMode.endRound(false, 'TIME', performance.now()); });
        await g.evaluate(() => { V25.ai.dev.fast(500); replayDirector.stop(); matchMode.phaseEndsAt = performance.now(); });
        await g.frames(3);
    }
    await toWave(g);
}

// ---- statistics -------------------------------------------------------------------------------------------------------
const q = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1) + 0.5))] : 0);
function stats(values) {
    if (!values.length) return null;
    const v = values.slice().sort((a, b) => a - b);
    const worst = v.slice(v.length - Math.max(1, Math.round(v.length / 100)));
    const mean = (x) => x.reduce((s, y) => s + y, 0) / x.length;
    const r = (x) => +x.toFixed(3);
    return { n: v.length, mean: r(mean(v)), p50: r(q(v, 0.5)), p95: r(q(v, 0.95)), p99: r(q(v, 0.99)), low1: r(mean(worst)), max: r(v[v.length - 1]) };
}

async function heapMB(cdp) {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    return +((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576).toFixed(2);
}

// ---- the parts ------------------------------------------------------------------------------------------------------
async function record(g, seconds) {
    await g.evaluate(() => { const F = window.__frames; F.cpu = []; F.gap = []; F.sim = []; F.step = []; F.ai = []; F.last = 0; F.on = true; });
    await g.page.waitForTimeout(seconds * 1000);
    return g.evaluate(() => {
        const F = window.__frames;
        F.on = false;
        return { cpu: F.cpu, gap: F.gap, sim: F.sim, step: F.step, ai: F.ai, mode: game.gameMode, phase: matchMode.active ? matchMode.phase : null };
    });
}

async function partJs(g, o, cdp, candidate, out) {
    await g.evaluate(() => window.__draw(false));
    for (const name of o.scenarios) {
        if (!candidate && CANDIDATE_ONLY.includes(name)) continue;
        try {
            await enter(g, name, o.seed + o.scenarios.indexOf(name));
            await g.page.waitForTimeout(o.warm * 1000);
            const heap0 = await heapMB(cdp);
            const rec = await record(g, o.seconds);
            const rest = rec.cpu.map((c, i) => Math.max(0, c - rec.sim[i]));
            out[name] = { frameJs: stats(rec.cpu), outsideSteps: stats(rest), step: stats(rec.step), ai: stats(rec.ai), fps: +(rec.cpu.length / o.seconds).toFixed(1),
                heapStartMB: heap0, heapGrowthMB: +((await heapMB(cdp)) - heap0).toFixed(2), end: rec.mode + (rec.phase ? '/' + rec.phase : '') };
        } catch (e) { out[name] = { error: e.message.split('\n')[0] }; }
    }
    await toWave(g);
    await g.evaluate(() => window.__draw(true));
}

// Match stepped as fast as the machine goes, with the squads' clock moved on: the same seeds on both builds. 'match' is
// you (standing, unhurt) and nine bots; 'spectate' is ten bots. Sixty game seconds of play go by before anything is
// timed, so both builds are measured with their code compiled
async function partSim(g, o, out) {
    await toWave(g);
    await g.evaluate(([n]) => {
        window.__seed(n + 999); V25.ai.dev.setSeed(n + 999);
        const was = game.userSettings.aiSquad;
        game.userSettings.aiSquad = 'spectate';
        tacticalDirector.setGameMode('match');
        game.userSettings.aiSquad = was;
        for (let i = 0; i < 60; i++) {
            if (matchMode.phase !== 'live') { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); }
            V25.ai.dev.fast(1000);
        }
    }, [o.seed]);
    for (const name of ['match', 'spectate']) {
        await toWave(g);
        await g.evaluate(([name, n]) => {
            window.__seed(n); V25.ai.dev.setSeed(n);
            const was = game.userSettings.aiSquad;
            if (name === 'spectate') game.userSettings.aiSquad = 'spectate';
            window.__enter = () => {
                if (name === 'spectate') game.userSettings.aiSquad = 'spectate';
                tacticalDirector.setGameMode('match');
                game.userSettings.aiSquad = was;
            };
            window.__enter();
        }, [name, o.seed]);
        await g.frames(2);
        const r = await g.evaluate(async (ms) => {
            const F = window.__frames;
            F.step = []; F.ai = []; F.simOn = true;
            let done = 0, matches = 1, rounds = 0, last = matchMode.round, stalls = 0;
            const real = F.real, t0 = real(), think0 = V25.ai.dev.telemetry().tel.decisions;
            while (done < ms && stalls < 40) {
                if (!matchMode.active || matchMode.phase === 'over') { window.__enter(); matches++; }
                if (matchMode.phase !== 'live') { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); }
                const before = F.step.length;
                V25.ai.dev.fast(1000);
                if (F.step.length === before) stalls++;
                done = F.step.length * (1000 / 60);
                if (matchMode.round !== last) { rounds++; last = matchMode.round; }
            }
            F.simOn = false;
            return { step: F.step, ai: F.ai, matches, rounds, decisions: V25.ai.dev.telemetry().tel.decisions - think0, wallMs: real() - t0 };
        }, o.simSeconds * 1000);
        out[name] = { step: stats(r.step), ai: stats(r.ai), matches: r.matches, roundChanges: r.rounds, decisionsPerSecond: +(r.decisions / (r.step.length / 60)).toFixed(1), wallMs: Math.round(r.wallMs) };
    }
    await toWave(g);
}

async function partRender(g, o, cdp, out) {
    for (const name of ['wave', 'match']) {
        try {
            await enter(g, name, o.seed + 50);
            await g.page.waitForTimeout(o.warm * 1000);
            const heap0 = await heapMB(cdp);
            const rec = await record(g, o.renderSeconds);
            const gap = stats(rec.gap);
            out[name] = { frameGap: gap, frameJs: stats(rec.cpu), fps: +(rec.cpu.length / o.renderSeconds).toFixed(2),
                low1Fps: gap ? +(1000 / gap.low1).toFixed(2) : null, heapGrowthMB: +((await heapMB(cdp)) - heap0).toFixed(2) };
        } catch (e) { out[name] = { error: e.message.split('\n')[0] }; }
    }
    await toWave(g);
}

async function partStorage(g, o, candidate, out) {
    await toWave(g);
    const time = (expr, n) => g.evaluate(async ([expr, n]) => {
        const real = window.__frames.real, fn = (0, eval)('(async () => { ' + expr + ' })'), ms = [];
        for (let i = 0; i < n; i++) { const t0 = real(); await fn(); ms.push(real() - t0); }
        return ms;
    }, [expr, n]);
    await g.evaluate(() => { game.userSettings.localStorageEnabled = true; settingsManager.lsEnabled = true; });
    out.settingsSave = stats(await time('settingsManager.saveToStorage();', 20));
    out.progressionSave = stats(await time('progression.save();', 20));
    out.v26Save = stats(await time('await V26.competitive.saveEcosystem();', 6));
    // ... and the part of it that holds the page: up to the first await (serialising, checking and copying the world)
    out.v26Blocking = stats(await g.evaluate(async () => {
        const real = window.__frames.real, ms = [];
        for (let i = 0; i < 6; i++) { const t0 = real(); const p = V26.competitive.saveEcosystem(); ms.push(real() - t0); await p; }
        return ms;
    }));
    out.v26Bytes = await g.evaluate(() => V26.competitive.state().perf.lastSaveBytes || 0);
    // The kill cam's ring buffers (both builds)
    out.killcamBytes = await g.evaluate(() => Object.keys(replayRec).reduce((s, k) => s + (ArrayBuffer.isView(replayRec[k]) ? replayRec[k].byteLength : 0), 0));
    const chars = () => g.evaluate(() => { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + localStorage.getItem(k).length; } return n; });
    out.localStorageChars = await chars();
    if (candidate) {
        await g.evaluate(() => { if (!V30.career.active()) { V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 }); V30.career.accept(V30.career.offers()[0].id); } });
        out.careerCommit = stats(await time("V30.career.commit('bench');", 20));
        out.careerBytes = await g.evaluate(() => V30.store.list().find((s) => s.slot === 1).bytes);
        // The achievement check a kill schedules (a quarter of a second later), so it runs during live combat
        out.achievementCheck = stats(await time('V30.cosmetics.evaluate();', 40));
        await recordMatch(g, 8);
        out.debrief = await g.evaluate(() => { const m = V30.debrief.memory('last'); return m && { rounds: m.rounds, samples: m.samples, bytes: m.bytes, budget: m.budget }; });
    }
    if (candidate) out.localStorageWithCareerChars = await chars();
}

async function partLong(g, o) {
    await toWave(g);
    return g.evaluate((seasons) => {
        const real = window.__frames.real;
        V30.career.create({ slot: 2, overwrite: true, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'coach', seed: 77,
            org: { name: 'Night Owls', tag: 'OWL', color: '#2244aa', accent: '#ffcc33', emblem: 'bolt' } });
        const rows = [], acts = [];
        let season = 0, steps = 0;
        while (steps++ < 200 * seasons) {
            const c = V30.career.active();
            if (c.world.season > seasons) break;
            if (c.world.season !== season) {
                season = c.world.season;
                const ms = [];
                for (let i = 0; i < 7; i++) { const t = real(); V30.career.commit('bench'); ms.push(real() - t); }
                ms.sort((a, b) => a - b);
                rows.push({ season, slotBytes: V30.store.list().find((s) => s.slot === 2).bytes, commitMs: +ms[3].toFixed(2) });
            }
            const next = V30.career.nextFixture(), t = real();
            const r = next ? V30.career.simulateFixture() : V30.career.advance();
            acts.push(real() - t);
            if (!r.ok) break;
        }
        acts.sort((a, b) => a - b);
        return { rows, actions: acts.length, actionMedianMs: +acts[acts.length >> 1].toFixed(2), actionMaxMs: +acts[acts.length - 1].toFixed(2), season };
    }, o.seasons);
}

async function partListeners(o, file, settings) {
    const g = await boot({ file, quality: 'low', viewport: { width: 640, height: 360 }, initScript: INIT, initArg: { seed: o.seed, listeners: true } });
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    if (settings) await g.evaluate((s) => Object.assign(game.userSettings, s), settings);
    await g.evaluate(INSTALL);
    await g.evaluate(() => window.__draw(false));
    const out = {};
    for (const name of ['wave', 'match', 'broadcast', 'debrief']) {
        await enter(g, name, o.seed + o.scenarios.indexOf(name));
        await g.page.waitForTimeout(o.warm * 1000);
        await g.evaluate(() => { for (const e of Object.values(window.__listeners)) { e.calls = 0; e.ms = 0; e.max = 0; } });
        const rec = await record(g, o.seconds);
        const frames = rec.cpu.length || 1;
        out[name] = {
            frames, frameJsMean: stats(rec.cpu).mean,
            listeners: await g.evaluate((frames) => Object.entries(window.__listeners)
                .filter(([, e]) => e.calls && ['frame', 'simStep', 'preRender', 'postRender', 'kill', 'v25.planGoal', 'v25.utility', 'v25.hurtAt', 'holdSim', 'spec.direct'].includes(e.name))
                .map(([id, e]) => ({ id, calls: e.calls, msPerFrame: +(e.ms / frames).toFixed(4), maxMs: +e.max.toFixed(3) }))
                .sort((a, b) => b.msPerFrame - a.msPerFrame), frames)
        };
    }
    await closeBrowser();
    return out;
}

async function runOne(o, side, repeat) {
    const candidate = side === 'b', file = candidate ? o.b : o.a, settings = candidate ? o.bSettings : null;
    const run = { side, repeat, loadStart: os.loadavg().map((x) => +x.toFixed(2)), errors: [] };
    const g = await boot({ file, quality: 'low', viewport: { width: 640, height: 360 }, initScript: INIT, initArg: { seed: o.seed } });
    try {
        await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
        if (settings) await g.evaluate((s) => Object.assign(game.userSettings, s), settings);
        await g.evaluate(INSTALL);
        const cdp = await g.page.context().newCDPSession(g.page);
        run.chromium = await g.page.evaluate(() => navigator.userAgent.match(/Chrom\w*\/[\d.]+/)[0]);
        if (o.parts.includes('js')) { run.js = {}; await partJs(g, o, cdp, candidate, run.js); }
        if (o.parts.includes('sim')) { run.sim = {}; await partSim(g, o, run.sim); }
        if (o.parts.includes('render')) { run.render = {}; await partRender(g, o, cdp, run.render); }
        if (o.parts.includes('storage')) { run.storage = {}; await partStorage(g, o, candidate, run.storage); }
        if (candidate && o.parts.includes('long') && repeat === 0) run.long = await partLong(g, o);
        run.errors = g.errors.slice(0, 20);
    } finally { await closeBrowser(); }
    if (candidate && o.parts.includes('listeners') && repeat === 0) run.listeners = await partListeners(o, file, settings);
    run.loadEnd = os.loadavg().map((x) => +x.toFixed(2));
    return run;
}

// ---- the report ---------------------------------------------------------------------------------------------------------
const median = (v) => { const s = v.slice().sort((a, b) => a - b); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const fmt = (v) => (v === null || v === undefined ? '-' : Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));
const spread = (v) => (v.length ? `${fmt(median(v))} (${fmt(Math.min(...v))} to ${fmt(Math.max(...v))})` : '-');
function report(data) {
    const runs = data.runs, A = runs.filter((r) => r.side === 'a'), B = runs.filter((r) => r.side === 'b');
    const get = (r, p) => p.split('.').reduce((x, k) => (x === undefined || x === null ? x : x[k]), r);
    const vals = (side, p) => side.map((r) => get(r, p)).filter((v) => typeof v === 'number');
    const lines = [];
    const row = (label, p) => {
        const a = vals(A, p), b = vals(B, p);
        if (!a.length && !b.length) return;
        let d = '-', flag = '';
        if (a.length && b.length) {
            const ma = median(a), mb = median(b);
            d = ma ? ((mb - ma) / ma * 100).toFixed(0) + '%' : '-';
            // Repeatable: every candidate run is worse than every baseline run
            if (Math.min(...b) > Math.max(...a) && mb > ma * 1.05) flag = ' *';
        }
        lines.push(`| ${label} | ${spread(a)} | ${spread(b)} | ${d}${flag} |`);
    };
    const head = (title, what) => lines.push('', `### ${title}`, '', `| ${what} | baseline | candidate | candidate vs baseline |`, '|---|---|---|---|');
    const names = (key) => Array.from(new Set(runs.flatMap((r) => Object.keys(r[key] || {}))));
    // The two builds play a seed differently (who is alive, so how much thinking there is): per decision is like for like
    for (const r of runs) for (const v of Object.values(r.sim || {})) if (v.ai && v.decisionsPerSecond) v.aiPerDecision = v.ai.mean * 60 / v.decisionsPerSecond;

    head('JavaScript per frame, rasterisation taken out (ms)', 'scenario, measure');
    for (const s of names('js')) for (const [m, k] of [['frame p50', 'frameJs.p50'], ['frame p95', 'frameJs.p95'], ['frame p99', 'frameJs.p99'], ['frame 1% low', 'frameJs.low1'], ['outside sim steps p50', 'outsideSteps.p50'], ['sim step mean', 'step.mean'], ['AI step mean', 'ai.mean'], ['frames per second', 'fps'], ['heap growth MB', 'heapGrowthMB']]) row(`${s}: ${m}`, `js.${s}.${k}`);
    head('Simulation, Match stepped flat out (ms per 60 Hz step)', 'scenario, measure');
    for (const s of names('sim')) for (const [m, k] of [['step mean', 'step.mean'], ['step p50', 'step.p50'], ['step p95', 'step.p95'], ['step p99', 'step.p99'], ['AI mean', 'ai.mean'], ['AI p95', 'ai.p95'], ['AI p99', 'ai.p99'], ['AI decisions per game second', 'decisionsPerSecond'], ['AI ms per decision', 'aiPerDecision'], ['steps', 'step.n']]) row(`${s}: ${m}`, `sim.${s}.${k}`);
    head('With the software renderer (ms between frames; 1% low in frames per second)', 'scenario, measure');
    for (const s of names('render')) for (const [m, k] of [['frames per second', 'fps'], ['1% low FPS', 'low1Fps'], ['frame p50', 'frameGap.p50'], ['frame p95', 'frameGap.p95'], ['frame p99', 'frameGap.p99'], ['JS in frame p50', 'frameJs.p50'], ['frames recorded', 'frameGap.n']]) row(`${s}: ${m}`, `render.${s}.${k}`);
    head('Saving and replay storage', 'measure');
    for (const [m, k] of [['settings save ms mean', 'settingsSave.mean'], ['progression save ms mean', 'progressionSave.mean'], ['V26 ecosystem save ms p50', 'v26Save.p50'], ['... of which holds the page, ms p50', 'v26Blocking.p50'], ['V26 ecosystem bytes', 'v26Bytes'], ['kill cam buffers bytes', 'killcamBytes'],
        ['career save ms p50', 'careerCommit.p50'], ['career slot bytes', 'careerBytes'], ['achievement check ms mean (after a kill)', 'achievementCheck.mean'], ['achievement check ms p99', 'achievementCheck.p99'], ['debrief recording bytes (8 rounds)', 'debrief.bytes'], ['debrief samples', 'debrief.samples'], ['localStorage characters, no career', 'localStorageChars'], ['localStorage characters with one career', 'localStorageWithCareerChars']]) row(m, `storage.${k}`);

    const long = B.find((r) => r.long);
    if (long) lines.push('', '### Long career (candidate)', '', `Actions: ${long.long.actions}, median ${long.long.actionMedianMs} ms, worst ${long.long.actionMaxMs} ms; reached season ${long.long.season}.`, '',
        '| season | slot bytes | save ms |', '|---|---|---|', ...long.long.rows.filter((r, i) => i % 4 === 0 || i === long.long.rows.length - 1).map((r) => `| ${r.season} | ${r.slotBytes} | ${r.commitMs} |`));
    const lis = B.find((r) => r.listeners);
    if (lis) for (const s of Object.keys(lis.listeners)) {
        const v = lis.listeners[s], total = v.listeners.reduce((x, e) => x + e.msPerFrame, 0);
        lines.push('', `### V3.0 listeners, ${s} (${v.frames} frames; ${total.toFixed(3)} ms of ${v.frameJsMean} ms JS a frame)`, '', '| event@line | calls | ms per frame | worst call ms |', '|---|---|---|---|',
            ...v.listeners.slice(0, 8).map((e) => `| ${e.id} | ${e.calls} | ${e.msPerFrame} | ${e.maxMs} |`));
    }
    const failed = runs.flatMap((r) => ['js', 'render'].flatMap((p) => Object.entries(r[p] || {}).filter(([, v]) => v.error).map(([s, v]) => `${r.side}${r.repeat} ${p} ${s}: ${v.error}`)));
    const errors = runs.flatMap((r) => (r.errors || []).map((e) => `${r.side}${r.repeat}: ${e}`));
    lines.push('', `\\* every candidate run was slower or larger than every baseline run, by more than 5% at the median.`, '',
        `Runs: ${A.length} baseline, ${B.length} candidate. Load average at the start of the runs: ${runs.map((r) => r.loadStart[0]).join(', ')}.`,
        `Failed scenarios: ${failed.length ? failed.join('; ') : 'none'}. Page errors: ${errors.length ? errors.slice(0, 8).join('; ') : 'none'}.`);
    return lines.join('\n');
}

(async () => {
    const o = parseArgs(process.argv.slice(2));
    if (!o.out) o.out = path.join(os.tmpdir(), 'ascension-perf.json');
    if (o.report) { console.log(report(JSON.parse(fs.readFileSync(o.out, 'utf8')))); return; }
    for (const f of [o.a, o.b]) if (!fs.existsSync(path.resolve(REPO, f))) throw new Error('build not found: ' + f);
    const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.resolve(REPO, f))).digest('hex').slice(0, 16);
    let data = { builds: { a: { file: o.a, sha256: sha(o.a) }, b: { file: o.b, sha256: sha(o.b), settings: o.bSettings } }, machine: { cpus: os.cpus().length, model: os.cpus()[0].model, platform: os.platform() + ' ' + os.release() }, options: o, runs: [] };
    if (o.only !== null && fs.existsSync(o.out)) {
        const old = JSON.parse(fs.readFileSync(o.out, 'utf8'));
        if (old.builds.a.sha256 !== data.builds.a.sha256 || old.builds.b.sha256 !== data.builds.b.sha256) throw new Error(o.out + ' holds runs of other builds');
        data = old;
    }
    for (let k = 0; k < o.repeats; k++) {
        if (o.only !== null && k !== o.only) continue;
        for (const side of k % 2 ? ['b', 'a'] : ['a', 'b']) {
            const t0 = Date.now();
            const run = await runOne(o, side, k);
            data.runs = data.runs.filter((r) => !(r.side === side && r.repeat === k));
            data.runs.push(run);
            fs.writeFileSync(o.out, JSON.stringify(data, null, 1));
            console.log(`repeat ${k} ${side}: ${Math.round((Date.now() - t0) / 1000)} s, load ${run.loadStart[0]} -> ${run.loadEnd[0]}, ${run.errors.length} page errors`);
        }
    }
    console.log(report(data));
})().catch((e) => { console.error(e); process.exit(1); });
