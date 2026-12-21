#!/usr/bin/env node
'use strict';
// V2.3 (WP7): Enhanced Animations' bot step cost, two builds side by side (a tool, not a test). enhancedAnim.stepMs is
// the CPU time of one enhancedAnim.stepBots call (the 60 Hz per-bot motion); a single call takes microseconds, below
// the browser clock's resolution, so this tool times N calls in a loop instead, on the real clock, with the same bots in
// the same places doing the same things in both builds: Wave on Ascent at Medium, Enhanced Animations on, the build's
// default settings otherwise (V2.3: Agent Identity on), wingmen off, `--bots` bots alive (half of them strafing, one in
// cover, one with a recent shot), you strafing in front of them. Boots alternate A, B, A, B ... (--boots per build);
// each boot runs --rounds rounds of --calls calls (after 300 warm calls, 3000 before the first) with the game's own loop stopped, and reports
// microseconds per call (the loop's own bot moves timed apart and taken off); the report gives each build's minimum,
// lower quartile and median of rounds and B/A, with the machine load.
// Usage: NODE_PATH=tests/node_modules node tests/tools/ea-step.js [--a 'archive/versions/(V2.2) valorant-fps.html'] [--b 'archive/versions/(V2.3) valorant-fps.html']
//        [--boots 2] [--rounds 5] [--calls 3000] [--bots 6] [--out <file.json>]
const path = require('path'), fs = require('fs'), os = require('os');
const REPO = path.resolve(__dirname, '..', '..');
const { boot, closeBrowser } = require(path.join(REPO, 'tests', 'harness.js'));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const A = arg('a', 'archive/versions/(V2.2) valorant-fps.html'), B = arg('b', 'archive/versions/(V2.3) valorant-fps.html');
const BOOTS = +arg('boots', 2), ROUNDS = +arg('rounds', 5), CALLS = +arg('calls', 3000), BOTS = +arg('bots', 6);
const OUT = arg('out', null);

const SETUP = (n) => {
    window.updateEnemies = () => {};
    tacticalEnhancements.toggleWingmanAI(false);
    enhancedAnim.set(true);
    while (enemyObjects.length < n) createEnemyActor(ENEMY_ARCHETYPE_ORDER[enemyObjects.length % ENEMY_ARCHETYPE_ORDER.length]);
    const P = characterController.position;
    P.set(-11, 1.7, 14);
    const arch = ['standard', 'rusher', 'sniper', 'armored'];
    window.__bots = [];
    for (let i = 0; i < enemyObjects.length; i++) {
        const e = enemyObjects[i];
        if (i >= n) { e.isActive = false; e.hit = true; e.renderActive = false; e.mesh.visible = false; continue; }
        activateEnemy(e, -16 + i * 2, 0, 2 + (i % 3), arch[i % 4]);
        e.hasSight = true;
        e.aiState = i === 1 ? 'cover' : 'engage';
        __bots.push(e);
    }
    packEnemyBatches();
};
const RUN = ([calls, warm]) => {
    const P = characterController.position, bots = __bots;
    let k = 0;
    const one = () => {
        k++;
        P.x = -11 + 3 * Math.sin(k * 0.02);
        for (let i = 0; i < bots.length; i++) {
            const e = bots[i];
            if (i % 2 === 0) e.mesh.position.x += (((k / 50) | 0) % 2 ? 1 : -1) * 2.5 / 60;
            e.mesh.rotation.y = Math.atan2(P.x - e.mesh.position.x, P.z - e.mesh.position.z);
            if (i === 2 && k % 90 === 0) e.animRecoil = 1;
            if (e.animRecoil) e.animRecoil *= 0.77;
        }
        enhancedAnim.stepBots(1 / 60);
    };
    for (let i = 0; i < warm; i++) one();
    const t0 = performance.now();
    for (let i = 0; i < calls; i++) one();
    const t1 = performance.now();
    // the loop's own work (moving the bots), without stepBots, subtracted
    const s = enhancedAnim.stepBots, keep = enhancedAnim.stepBots;
    enhancedAnim.stepBots = function () {};
    const t2 = performance.now();
    for (let i = 0; i < calls; i++) one();
    const t3 = performance.now();
    enhancedAnim.stepBots = keep;
    return { us: ((t1 - t0) - (t3 - t2)) * 1000 / calls, loopUs: (t3 - t2) * 1000 / calls, ids: typeof V23 !== 'undefined' && V23.core ? V23.core.enabled() : null };
};

(async () => {
    const res = { a: A, b: B, rounds: [], load: os.loadavg() };
    const pages = {};
    for (const [tag, file] of [['A', A], ['B', B]]) {
        // each build in turn (the harness keeps one page open): boot, set up, then the rounds for it alternate below
        pages[tag] = file;
    }
    const runFor = async (tag) => {
        const g = await boot({ quality: 'medium', file: pages[tag] });
        await g.evaluate(SETUP, BOTS);
        await g.frames(2);
        await g.evaluate(() => { window.requestAnimationFrame = () => 0; });   // the loop stops: nothing else runs between calls
        for (let k = 0; k < ROUNDS; k++) {
            const r = await g.evaluate(RUN, [CALLS, k ? 300 : 3000]);   // the first round warms the JIT longer
            if (g.errors.length) r.errors = g.errors.slice();
            r.tag = tag; r.load = os.loadavg()[0];
            res.rounds.push(r);
            console.log(tag, JSON.stringify(r));
        }
    };
    for (let i = 0; i < BOOTS; i++) for (const tag of (i % 2 ? ['B', 'A'] : ['A', 'B'])) await runFor(tag);
    // on a loaded machine a round is only ever slowed, never sped up, by other work: the minimum and the lower quartile
    // are the steadiest estimates; the median is reported too
    const q = (xs, f) => { const s = xs.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * f))]; };
    const of = (t) => res.rounds.filter((r) => r.tag === t).map((r) => r.us);
    res.us = {};
    for (const [k, f] of [['min', 0], ['p25', 0.25], ['median', 0.5]]) res.us[k] = { A: q(of('A'), f), B: q(of('B'), f), ratio: q(of('B'), f) / q(of('A'), f) };
    res.loadEnd = os.loadavg();
    for (const k of Object.keys(res.us)) console.log(k, 'us per stepBots call', JSON.stringify({ A: +res.us[k].A.toFixed(3), B: +res.us[k].B.toFixed(3) }), 'B/A', res.us[k].ratio.toFixed(3));
    console.log('load', res.load.map((x) => x.toFixed(1)).join(' '), '->', res.loadEnd.map((x) => x.toFixed(1)).join(' '));
    if (OUT) fs.writeFileSync(OUT, JSON.stringify(res, null, 1));
    await closeBrowser();
})().catch((e) => { console.error(e); process.exit(1); });
