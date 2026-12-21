'use strict';
// V2.5 match benchmark (a command-line tool, not a test). bench.js plays its route in Wave mode, where the Squad AI
// does not run; this tool measures a live Match round instead, drawn by the game's own render loop.
//
//   NODE_PATH=tests/node_modules node tests/tools/v25-bench.js --out /path/bench25.json [--pairs 3] [--frames 600]
//       [--quality medium] [--configs "v241:archive/versions/(V2.4.1) valorant-fps.html:-,off:archive/versions/(V2.5) valorant-fps.html:off,on:archive/versions/(V2.5) valorant-fps.html:on"]
//
// A config is name:file:aiSquad ('-' leaves the setting alone: a build without it). Each run is a fresh page: Ascent,
// Match, the buy phase cut short, 120 frames to settle, then the wall time of --frames frames. The configs run
// interleaved (A B C, C B A, ...) so a drift in the machine's speed falls on all of them. Measured on the machine
// it runs on (software WebGL here): the numbers compare builds, they are not a frame rate on real hardware.
const { boot, closeBrowser } = require('../harness');
const fs = require('fs');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const pairs = +arg('pairs', 3), N = +arg('frames', 600), quality = arg('quality', 'medium'), out = arg('out', null);
const configs = arg('configs', 'v241:archive/versions/(V2.4.1) valorant-fps.html:-,off:archive/versions/(V2.5) valorant-fps.html:off,on:archive/versions/(V2.5) valorant-fps.html:on')
    .split(',').map((c) => { const [name, file, squad] = c.split(':'); return { name, file, squad }; });

(async () => {
    const runs = [];
    for (let p = 0; p < pairs; p++) {
        const order = p % 2 ? configs.slice().reverse() : configs;
        for (const c of order) {
            const { errors, frames, evaluate } = await boot({ quality, file: c.file });
            await evaluate((squad) => {
                if (squad !== '-') game.userSettings.aiSquad = squad;
                tacticalDirector.setGameMode('match');
            }, c.squad);
            await frames(4);
            await evaluate(() => { matchMode.phaseEndsAt = performance.now(); });   // the buy phase ends now
            await frames(120);
            const s0 = await evaluate(() => ({ t: performance.now(), f: frameIndex, phase: matchMode.phase, round: matchMode.round,
                ai: typeof V25 !== 'undefined' && V25.ai ? Object.assign({}, V25.ai.dev.telemetry().tel) : null }));
            await frames(N);
            const s1 = await evaluate(() => ({ t: performance.now(), f: frameIndex, phase: matchMode.phase, round: matchMode.round,
                blue: typeof V25 !== 'undefined' && V25.ai ? V25.ai.info() : null,
                ai: typeof V25 !== 'undefined' && V25.ai ? Object.assign({}, V25.ai.dev.telemetry().tel) : null }));
            const fr = s1.f - s0.f, ms = s1.t - s0.t;
            const r = { config: c.name, pair: p, frames: fr, fps: +(fr / (ms / 1000)).toFixed(2), msPerFrame: +(ms / fr).toFixed(2),
                phase: [s0.phase, s1.phase], round: [s0.round, s1.round], squad: s1.blue, errors: errors.length };
            if (s0.ai && s1.ai && s1.ai.steps > s0.ai.steps) {
                const st = s1.ai.steps - s0.ai.steps;
                r.aiStepMs = +(((s1.ai.stepMs || 0) - (s0.ai.stepMs || 0)) / st).toFixed(4);
                r.aiThinkMs = +((s1.ai.thinkMs - s0.ai.thinkMs) / st).toFixed(4);
                r.aiSteps = st; r.aiStepMax = +(s1.ai.stepMax || 0).toFixed(2);
            }
            runs.push(r);
            console.log(JSON.stringify(r));
            if (out) fs.writeFileSync(out, JSON.stringify({ quality, frames: N, pairs, configs, runs }, null, 1));
        }
    }
    const by = {};
    for (const r of runs) (by[r.config] = by[r.config] || []).push(r.fps);
    for (const k in by) {
        const v = by[k], m = v.reduce((s, x) => s + x, 0) / v.length;
        const sd = Math.sqrt(v.reduce((s, x) => s + (x - m) * (x - m), 0) / Math.max(1, v.length - 1));
        console.log(`${k}: ${m.toFixed(2)} ± ${sd.toFixed(2)} FPS over ${v.length} runs`);
    }
    await closeBrowser();
})();
