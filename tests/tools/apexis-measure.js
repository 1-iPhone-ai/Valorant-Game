// What the background worker changes in the built APEXIS drill: how long a four-minute replay takes
// to check, and the longest stall of the page meanwhile. The first frame and the texture build are
// timed too: both happen on the page either way, so they show how much two rounds differ by chance.
// Alternates rounds with the worker and with everything on the page's own thread.
//
//   node tests/tools/apexis-measure.js [rounds] [--json]
//
// Headless Chromium draws in software: these figures compare the two paths on this machine and
// say nothing about frame rates on real hardware.
'use strict';
const os = require('node:os');
const { boot, closeBrowser } = require('../apexis-harness.js');

const ROUNDS = Math.max(1, Number(process.argv[2]) || 5);
const TICKS = 4 * 60 * 60; // a whole Night Yard mission at 60 Hz

/** Notes when the first frame has been drawn, in milliseconds since navigation. */
const watchFirstFrame = () => {
    const look = () => {
        if (window.apexisTest && window.apexisTest.frames >= 1) window.firstFrameMs = performance.now();
        else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
};

async function measure(workers) {
    const game = await boot({ hash: `#test&seed=7&arena=night${workers ? '' : '&workers=off'}`, initScript: watchFirstFrame });
    const { page } = game;
    try {
        const start = await page.evaluate(() => ({ firstFrameMs: window.firstFrameMs, textures: window.apexisTest.textures.timing }));
        await page.keyboard.press('Enter');
        await game.until(() => window.apexisTest.state === 'playing');
        await game.ticks(2);
        await page.keyboard.press('Escape');
        await game.until(() => window.apexisTest.state === 'paused');
        const check = await page.evaluate(async (ticks) => {
            const a = window.apexisTest;
            // test hook: record the rest of a mission with the player standing still in the dark
            while (a.recorder.length < ticks && a.sim.phase === 'playing') {
                const tick = a.sim.tick + 1;
                const command = { tick, endMs: tick * 1000 / 60, yaw: a.sim.yaw, pitch: a.sim.pitch, moveX: 0, moveY: 0, held: 0, pressed: 0, fire: null };
                a.sim.step(command);
                a.recorder.record(command, a.sim);
            }
            let stall = 0, last = performance.now();
            const beat = setInterval(() => { const t = performance.now(); stall = Math.max(stall, t - last); last = t; }, 4);
            const pause = () => new Promise((done) => setTimeout(done, 50));
            // the longest stall with nothing else going on: drawing alone, in software, takes a while
            await pause();
            stall = 0;
            last = performance.now();
            await new Promise((done) => setTimeout(done, 1000));
            const idle = stall;
            stall = 0;
            last = performance.now();
            const from = last;
            const result = await a.checkReplay();
            const took = performance.now() - from;
            await pause();
            clearInterval(beat);
            return { ticks: a.recorder.length, ok: result.ok, where: result.where, tookMs: took, stallMs: stall, idleStallMs: idle };
        }, TICKS);
        if (game.errors.length) throw new Error(game.errors.join('\n'));
        return { ...start, check };
    } finally {
        await game.close();
    }
}

const median = (values) => {
    const s = [...values].sort((a, b) => a - b);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const spread = (values) => `${median(values).toFixed(0)} ms (${Math.min(...values).toFixed(0)}–${Math.max(...values).toFixed(0)})`;

(async () => {
    const runs = { workers: [], 'one thread': [] };
    for (let round = 0; round < ROUNDS; round++) {
        // the order swaps each round, so that neither path always runs on a warmer machine
        for (const name of round % 2 ? ['one thread', 'workers'] : ['workers', 'one thread']) {
            runs[name].push(await measure(name === 'workers'));
        }
    }
    await closeBrowser();
    const machine = { cpu: os.cpus()[0]?.model, cores: os.cpus().length, node: process.versions.node, load: os.loadavg()[0].toFixed(2) };
    if (process.argv.includes('--json')) {
        console.log(JSON.stringify({ machine, rounds: ROUNDS, runs }, null, 2));
        return;
    }
    console.log(`${machine.cores} cores (${machine.cpu}), ${ROUNDS} rounds each, median (range), 1-minute load ${machine.load}`);
    for (const [name, list] of Object.entries(runs)) {
        console.log(`${name}: replay checked on ${[...new Set(list.map((r) => r.check.where))].join(', ')}`);
        console.log(`  first frame          ${spread(list.map((r) => r.firstFrameMs))}`);
        console.log(`  textures             ${spread(list.map((r) => r.textures.ms))}`);
        console.log(`  replay check, total  ${spread(list.map((r) => r.check.tookMs))} for ${list[0].check.ticks} ticks, ${list.every((r) => r.check.ok) ? 'identical' : 'DIVERGED'}`);
        console.log(`  replay check, stall  ${spread(list.map((r) => r.check.stallMs))}`);
        console.log(`  stall while idle     ${spread(list.map((r) => r.check.idleStallMs))}`);
    }
})().catch((error) => { console.error(error); process.exit(1); });
