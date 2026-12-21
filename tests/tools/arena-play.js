#!/usr/bin/env node
'use strict';
// V2.3 arena play check (a tool, not a test; WP11): does the arena (design 11) leave gameplay alone in play, at the
// tiers where it is on? same.js plays on Low, where the arena is off, so it cannot see it. This runs bench.js Mode D
// (seeded Math.random, a fixed 1000/60 clock, a scripted route) on the V2.3 build twice per tier, A with
// V23.arena.enabled false and B with it on, both in the Classic look (the arena's marks are Classic only), with the
// route's casts extended by the ones that make the arena work: Phoenix's fire (a groundZone scorch), Raze's paint
// shells (blast scorches), Sage's wall (frost), extra aimed bursts (bullet decals: the mark cap evicts under them)
// and the bots' own utility (Bot Ability AI on: armed mortars scorch, pops light). It then compares, frame by frame:
//   - the game state hashes (bench's own A-vs-B verdict: you, the bots, wingmen, ability items, hazards, spike, mode);
//   - the Math.random draw count (the seeded stream's state at each hashed frame, read by --probe);
// and reports what the arena did in B (marks, pops, lights, signature bursts) so a run that never exercised it shows.
//
// Usage (from the repository root): NODE_PATH=tests/node_modules node tests/tools/arena-play.js --out <dir>
//   [--tiers medium,high] [--frames 1800] [--allow-load] [--file 'archive/versions/(V2.3) valorant-fps.html']
// Exit code 0 when every tier plays the same game with the same draws; 1 otherwise.
const path = require('path'), fs = require('fs'), { spawnSync } = require('child_process');
const REPO = path.resolve(__dirname, '..', '..');

const args = {};
for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (!a.startsWith('--')) continue;
    const n = process.argv[i + 1];
    if (n === undefined || n.startsWith('--')) args[a.slice(2)] = true; else { args[a.slice(2)] = n; i++; }
}
if (args.help) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 17).join('\n')); process.exit(0); }
const OUT = path.resolve(args.out || 'arena-play');
const FILE = args.file || 'archive/versions/(V2.3) valorant-fps.html';
const TIERS = String(args.tiers || 'medium,high').split(',');
const FRAMES = +(args.frames || 1800);
fs.mkdirSync(OUT, { recursive: true });

// The extra casts and bursts, at fractions of the route (bench scales its own events the same way); added to the
// route's timeline in the page before bench's begin() reads it, identically in A and B
const EXTRA = [
    [0.090, { t: 'cast', key: 'phoenix.c', pitch: -0.45 }], [0.100, { t: 'burst', dur: 14, aim: true }],
    [0.145, { t: 'cast', key: 'raze.e', pitch: -0.3 }], [0.170, { t: 'burst', dur: 18, aim: true }],
    [0.195, { t: 'cast', key: 'sage.c', pitch: -0.25, yawOff: -1.2 }], [0.255, { t: 'burst', dur: 14, aim: true }],
    [0.310, { t: 'cast', key: 'raze.e', pitch: -0.35 }], [0.330, { t: 'burst', dur: 18, aim: true }],
    [0.370, { t: 'cast', key: 'phoenix.c', pitch: -0.5 }], [0.410, { t: 'cast', key: 'raze.e', pitch: -0.3 }],
    [0.455, { t: 'burst', dur: 16, aim: true }], [0.495, { t: 'cast', key: 'sage.c', pitch: -0.25, yawOff: 1.2 }],
    [0.520, { t: 'cast', key: 'phoenix.c', pitch: -0.45 }], [0.545, { t: 'burst', dur: 18, aim: true }],
    [0.585, { t: 'cast', key: 'raze.e', pitch: -0.3 }]
];
const extraJs = (frames) => {
    const list = EXTRA.map(([f, a]) => [Math.max(1, Math.min(frames - 1, Math.round(f * frames))), a]);
    return `(function () { const b0 = __bench.begin; const list = ${JSON.stringify(list)};
        __bench.begin = function (spec, T0) { for (const [k, a] of list) (spec.timeline[k] = spec.timeline[k] || []).push(Object.assign({}, a)); return b0.call(this, spec, T0); }; })();`;
};
// what the probe records at each hashed frame: the seeded stream's state (a function of the draw count), and the
// arena's own counters (B only; A's arena is off)
const PROBE = "[__bench.D.seed, (function () { const s = V23.arena._state(); return [s.on, s.marksMade, s.pops, s.lights, s.fxBursts, s.fxQuiet, s.marks]; })()]";

let ok = true;
const summary = [];
for (const tier of TIERS) {
    const report = path.join(OUT, `arena-play-${tier}.json`);
    const common = { quality: tier, abilityEffects: 'classic' };
    const aOpts = Object.assign({}, common, { js: extraJs(FRAMES) + ' V23.arena.enabled = false; V23.arena.applyTier();' });
    const bOpts = Object.assign({}, common, { js: extraJs(FRAMES) });
    const argv = [path.join(REPO, 'tests', 'tools', 'bench.js'), '--a', FILE, '--b', FILE, '--pairs', '1', '--frames', String(FRAMES),
        '--aOpts', JSON.stringify(aOpts), '--bOpts', JSON.stringify(bOpts), '--probe', PROBE, '--out', report,
        '--run-dir', path.join(OUT, `arena-play-${tier}.builds`)];
    if (args['allow-load']) argv.push('--allow-load');
    console.log(`${tier}: bench.js Mode D, ${FRAMES} frames, A arena off, B arena on (Classic look)`);
    const r = spawnSync(process.execPath, argv, { cwd: REPO, stdio: 'inherit', env: process.env });
    if (r.status !== 0 || !fs.existsSync(report)) { console.log(`${tier}: bench.js failed (${r.status})`); ok = false; continue; }
    const rep = JSON.parse(fs.readFileSync(report, 'utf8'));
    const runs = rep.runs || [];
    const A = runs.find((x) => x.build === 'A'), B = runs.find((x) => x.build === 'B');
    const det = rep.determinism || {};
    const verdict = det.AvsB ? det.AvsB.verdict : 'n/a';
    const probe = (run) => (run && run.hashes ? run.hashes.map((h) => { try { return JSON.parse(h[5]); } catch (e) { return [String(h[5])]; } }) : []);
    const pa = probe(A), pb = probe(B);
    let drawDiff = null;
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        if (!pa[i] || !pb[i] || pa[i][0] !== pb[i][0]) { drawDiff = { hashIndex: i, frame: A && A.hashes[i] ? A.hashes[i][0] : null, a: pa[i] && pa[i][0], b: pb[i] && pb[i][0] }; break; }
    }
    const lastB = pb.length ? pb[pb.length - 1][1] : null, lastA = pa.length ? pa[pa.length - 1][1] : null;
    const row = { tier, frames: FRAMES, hashedFrames: pa.length, state: verdict, firstStateDiff: det.AvsB && det.AvsB.firstDiff ? det.AvsB.firstDiff : null,
        sameDraws: drawDiff === null && pa.length > 0, firstDrawDiff: drawDiff,
        arenaA: lastA && { on: lastA[0], marksMade: lastA[1], pops: lastA[2], lights: lastA[3], fxBursts: lastA[4], fxQuiet: lastA[5] },
        arenaB: lastB && { on: lastB[0], marksMade: lastB[1], pops: lastB[2], lights: lastB[3], fxBursts: lastB[4], fxQuiet: lastB[5] },
        castsB: B && B.route ? B.route.casts : null, skippedB: B && B.route ? B.route.skipped : null,
        contaminated: (rep.contaminatedRuns || []).length > 0, errors: runs.reduce((n, x) => n + ((x.pageErrors || []).length), 0) };
    summary.push(row);
    const good = verdict === 'IDENTICAL' && row.sameDraws && row.errors === 0 && lastB && lastB[0] === true && lastA && lastA[0] === false;
    if (!good) ok = false;
    console.log(`${tier}: game state A vs B ${verdict}; Math.random draws ${row.sameDraws ? 'the same at every hashed frame' : 'DIFFER ' + JSON.stringify(drawDiff)}; ` +
        `arena in B ${JSON.stringify(row.arenaB)}; page errors ${row.errors}${row.contaminated ? ' (other jobs were running: timings only, the verdicts stand)' : ''}`);
}
fs.writeFileSync(path.join(OUT, 'arena-play.json'), JSON.stringify(summary, null, 1));
console.log(ok ? 'arena play: the same game with the arena on and off' : 'arena play: DIFFERENCES (see above)');
process.exit(ok ? 0 : 1);
