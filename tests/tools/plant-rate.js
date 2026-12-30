'use strict';
// How Match rounds end with the squads playing (a command-line tool, not a test): plant rate, rounds that ran out of time
// with no plant (and whether an attacking bot was still alive), and attacker win rate, with 95% intervals, and each arm's
// difference from arm b. Whole matches are stepped on a virtual clock with seeded dice and without drawing.
//
// The ten players of a match are fixed by its seed and map, and are the same in every arm. Without that, the game's
// matchmaking picks them from what the page has played before, and two arms with identical code differed by 13 points
// of plant rate over 20 matches. A match can still be changed by what its page played before, so once two arms differ
// they may stay apart for the rest of that page: compare rates over many matches, not single rounds.
//
//   git show origin/main:game/valorant-fps.html > game/_perf_baseline.html
//   node tests/tools/plant-rate.js --a game/_perf_baseline.html --b game/valorant-fps.html --out plant.jsonl
//   node tests/tools/plant-rate.js --report --out plant.jsonl
//
//   --arms LIST     of a, b, off (b with v30AiMind off); default all three ('a' needs --a)
//   --maps LIST     default ascent,haven
//   --kinds LIST    stand: you stand still and cannot be hurt; afk: you stand still and can; spectate: ten bots
//   --matches N     per arm, map and kind (default 20; a match is up to 24 rounds, about 10 s here)
//   --seed N        first seed (default 101)
//   --out FILE      one line of JSON per match, appended to, so a run can be split or resumed. The players are kept
//                   beside it in FILE.rosters.json: delete both to start over
//   --report        print the tables from --out and run nothing
//
// Rounds of one match are not independent (economy, what a squad has learned), so the intervals are from a bootstrap
// over whole matches.
const fs = require('fs');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');

function parseArgs(argv) {
    const o = { a: null, b: 'game/valorant-fps.html', arms: null, maps: ['ascent', 'haven'], kinds: ['stand', 'spectate', 'afk'], matches: 20, seed: 101, out: null, report: false };
    const list = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
    for (let i = 0; i < argv.length; i++) {
        const k = argv[i];
        const val = () => { if (i + 1 >= argv.length) throw new Error(k + ' needs a value'); return argv[++i]; };
        if (k === '--a') o.a = val();
        else if (k === '--b') o.b = val();
        else if (k === '--arms') o.arms = list(val());
        else if (k === '--maps') o.maps = list(val());
        else if (k === '--kinds') o.kinds = list(val());
        else if (k === '--matches') o.matches = Math.max(1, parseInt(val(), 10));
        else if (k === '--seed') o.seed = parseInt(val(), 10) || 101;
        else if (k === '--out') o.out = val();
        else if (k === '--report') o.report = true;
        else throw new Error('unknown option ' + k);
    }
    if (!o.out) throw new Error('--out FILE is needed');
    if (!o.arms) o.arms = o.a ? ['a', 'b', 'off'] : ['b', 'off'];
    if (o.arms.includes('a') && !o.a) throw new Error('arm a needs --a FILE');
    return o;
}

// ---- in the page ----------------------------------------------------------------------------------------------------
// One whole match, in one synchronous run: performance.now, Date.now and Math.random are the page's own for its length
const INSTALL = () => {
    window.__match = (cfg) => {
        const realPerf = performance.now.bind(performance), realDate = Date.now, realRandom = Math.random;
        const T0 = Math.max(window.__end || 0, 1e7) + 1000;
        let el = 0, s = ((cfg.seed * 2654435761) >>> 0) % 2147483646 + 1;
        performance.now = () => T0 + el;
        Date.now = () => 1.7e12 + T0 + el;
        Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
        simClock = gameClock = gameTime = T0;
        const take = window.takeDamage, end = matchMode.endRound;
        const rounds = [];
        let cur = null, error = null;
        try {
            if (cfg.kind === 'stand') window.takeDamage = function (a, p, src) { return take.call(this, 0, p, src); };
            tacticalDirector.setGameMode('wave');
            V25.ai.dev.setSeed(cfg.seed);
            // This seed's players, not the ones matchmaking would pick now. Marked as already recorded, so a finished
            // match changes nothing that a later one could see
            V26.competitive.state().currentMatch = null;
            const cm = V26.competitive.prepareMatch({ ranked: false, spectator: cfg.kind === 'spectate', matchmaking: JSON.parse(cfg.roster), map: game.mapPreset });
            cm._processed = true;
            const was = game.userSettings.aiSquad;
            game.userSettings.aiSquad = cfg.kind === 'spectate' ? 'spectate' : 'on';
            tacticalDirector.setGameMode('match');
            game.userSettings.aiSquad = was;
            const bots = () => V25.ai.dev.state().actors.filter((a) => a.kind !== 'player');
            matchMode.endRound = function (won, reason, now) {
                if (this.phase === 'live' && cur) {
                    const all = bots();
                    const r = {
                        round: cur.round, side: cur.side, sec: +((T0 + el - cur.liveAt) / 1000).toFixed(1), reason: String(reason),
                        attWon: (won ? 'blue' : 'red') === cur.atk, plantSec: cur.plantSec,
                        attackers: all.filter((a) => a.team === cur.atk && a.alive).length, defenders: all.filter((a) => a.team !== cur.atk && a.alive).length
                    };
                    // A round the clock ended with attacking bots still up: what each was doing
                    if (/TIME RAN OUT/.test(r.reason) && r.attackers) {
                        const S = V25.ai.dev.state(), plan = S.plan[cur.atk], site = plan && tacticalDirector.spikeSites[plan.site];
                        r.left = all.filter((a) => a.team === cur.atk && a.alive).map((a) => ({
                            task: a.task, assign: a.assign, carrier: S.spike.carrier === a.name,
                            toSite: site ? Math.round(Math.hypot(a.x - site.pos.x, a.z - site.pos.z)) : null,
                            toDrop: S.spike.drop ? Math.round(Math.hypot(a.x - S.spike.drop.x, a.z - S.spike.drop.z)) : null
                        }));
                    }
                    rounds.push(r);
                    cur = null;
                }
                return end.call(this, won, reason, now);
            };
            let steps = 0;
            while (matchMode.active && matchMode.phase !== 'over' && rounds.length < 24 && steps < 220000) {
                if (matchMode.phase !== 'live') { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); }
                el += SIM_DT * 1000; simClock += SIM_DT * 1000; gameClock += SIM_DT * 1000; gameTime = gameClock;
                stepSimulation(SIM_DT, simClock);
                const now = performance.now();
                if (steps % 3 === 0) { runActorEvents(now); updatePooledEffects(now); agentSystem.updateRender(simClock, gameNow(), SIM_DT * 3); }
                tacticalDirector.update(SIM_DT, now);
                if (replayDirector.busy && replayDirector.busy()) replayDirector.stop();
                steps++;
                if (matchMode.phase !== 'live') continue;
                if (!cur) cur = { round: matchMode.round, side: matchMode.side, atk: matchMode.side === 'attack' ? 'blue' : 'red', liveAt: now, plantSec: null };
                if (cur.plantSec === null && tacticalDirector.spikeState === 'planted') cur.plantSec = +((now - cur.liveAt) / 1000).toFixed(1);
            }
        } catch (e) {
            error = String((e && e.stack) || e);
        } finally {
            matchMode.endRound = end;
            window.takeDamage = take;
            try { tacticalDirector.setGameMode('wave'); } catch (e) { error = error || String(e); }
            window.__end = T0 + el;
            performance.now = realPerf; Date.now = realDate; Math.random = realRandom;
        }
        return { rounds, error };
    };
};

async function open(o, arm) {
    const { boot } = require('../harness');
    const file = path.relative(REPO, path.resolve(REPO, arm === 'a' ? o.a : o.b));
    const g = await boot({ file, quality: 'low', viewport: { width: 320, height: 200 }, initScript: INSTALL });
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    await g.evaluate((off) => {
        renderer.render = (sc, c) => { if (sc.autoUpdate) sc.updateMatrixWorld(); if (c.parent === null) c.updateMatrixWorld(); };
        renderer.clear = () => {}; renderer.clearDepth = () => {};
        if (off) game.userSettings.v30AiMind = 'off';
    }, arm === 'off');
    return g;
}

const rosterKey = (map, kind, seed) => [map, kind === 'spectate' ? 'ten' : 'nine', seed].join('|');
// Picked once, from the population as the page boots, and kept beside the results
async function rostersFor(o) {
    const file = o.out + '.rosters.json';
    const have = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    const want = [];
    for (const map of o.maps) {
        for (const kind of o.kinds) {
            for (let seed = o.seed; seed < o.seed + o.matches; seed++) {
                const key = rosterKey(map, kind, seed);
                if (!have[key] && !want.some((w) => w.key === key)) want.push({ key, spectator: kind === 'spectate', seed: seed * 31 + map.length * 7 + map.charCodeAt(0) });
            }
        }
    }
    if (want.length) {
        const { closeBrowser } = require('../harness');
        const g = await open(o, 'b');
        const got = await g.evaluate((list) => list.map((w) => JSON.stringify(V26.competitive.findMatch({ spectator: w.spectator, humanAgent: 'jett', seed: w.seed }))), want);
        want.forEach((w, i) => { have[w.key] = got[i]; });
        fs.writeFileSync(file, JSON.stringify(have));
        await closeBrowser();
    }
    return have;
}

async function run(o) {
    const { closeBrowser } = require('../harness');
    const done = new Set();
    if (fs.existsSync(o.out)) for (const m of read(o.out)) if (!m.error) done.add([m.arm, m.map, m.kind, m.seed].join());
    const rosters = await rostersFor(o);
    for (const arm of o.arms) {
        let g = null, played = 0;
        for (const map of o.maps) {
            for (const kind of o.kinds) {
                for (let seed = o.seed; seed < o.seed + o.matches; seed++) {
                    if (done.has([arm, map, kind, seed].join())) continue;
                    let r = null;
                    for (let attempt = 1; !r; attempt++) {
                        try {
                            // (a long-lived page under the software renderer can crash: a fresh one every few dozen matches)
                            if (g && played >= 30) { await closeBrowser(); g = null; }
                            if (!g) { g = await open(o, arm); played = 0; }
                            if ((await g.evaluate(() => game.mapPreset)) !== map) {
                                await g.evaluate((m) => { tacticalDirector.setGameMode('wave'); tacticalDirector.cycleMapPreset(m); }, map);
                                await g.frames(2);
                            }
                            r = await g.evaluate((c) => window.__match(c), { seed, kind, roster: rosters[rosterKey(map, kind, seed)] });
                        } catch (e) {
                            if (attempt >= 3) throw e;
                            console.log(arm, map, kind, seed, 'retrying:', String(e.message || e).split('\n')[0]);
                            await closeBrowser(); g = null;
                        }
                    }
                    played++;
                    fs.appendFileSync(o.out, JSON.stringify({ arm, map, kind, seed, error: r.error, rounds: r.rounds }) + '\n');
                    console.log(arm, map, kind, seed, r.rounds.length, 'rounds', r.error ? 'ERROR ' + r.error.split('\n')[0] : '');
                    if (r.error) throw new Error(r.error);
                }
            }
        }
        if (g && g.errors.length) console.log('page errors in arm ' + arm, g.errors.slice(0, 5));
        await closeBrowser();
    }
}

// ---- the report -----------------------------------------------------------------------------------------------------
const read = (file) => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const timedOut = (r) => /TIME RAN OUT/.test(r.reason);
const METRICS = [
    ['plant', (r) => r.plantSec !== null],
    ['timeout', timedOut],
    ['timeout, attacker alive', (r) => timedOut(r) && r.attackers > 0],
    ['attacker wins', (r) => r.attWon]
];
// The same seeded draws every time
function draws(n, times, each) {
    let s = 1;
    const out = [];
    for (let b = 0; b < times; b++) {
        const pick = [];
        for (let i = 0; i < n; i++) { s = (s * 16807) % 2147483647; pick.push(Math.floor((s - 1) / 2147483646 * n)); }
        out.push(each(pick));
    }
    return out.sort((x, y) => x - y);
}
const rate = (matches, idx, f) => {
    let k = 0, n = 0;
    for (const i of idx) for (const r of matches[i]) { n++; if (f(r)) k++; }
    return k / n;
};
// 95% interval of the pooled rate, resampling whole matches
function interval(matches, f) {
    const v = draws(matches.length, 2000, (idx) => rate(matches, idx, f));
    return [v[50], v[1949]];
}
// ...and of the difference between two arms, resampling the seeds both played
function difference(x, y, f) {
    const seeds = Array.from(x.keys()).filter((k) => y.has(k));
    const a = seeds.map((k) => x.get(k)), b = seeds.map((k) => y.get(k));
    const all = seeds.map((k, i) => i);
    const v = draws(seeds.length, 2000, (idx) => rate(a, idx, f) - rate(b, idx, f));
    return [rate(a, all, f) - rate(b, all, f), v[50], v[1949]];
}
function report(o) {
    const groups = new Map();   // kind|side|map -> arm -> seed -> rounds
    for (const m of read(o.out)) {
        if (m.error) { console.log('failed match left out:', m.arm, m.map, m.kind, m.seed); continue; }
        for (const r of m.rounds) {
            // In a spectated match both halves are five bots attacking; otherwise the half says whose attack it is
            const side = m.kind === 'spectate' ? 'bots attack' : (r.side === 'attack' ? 'your side attacks' : 'the enemy attacks');
            for (const map of [m.map, 'all maps']) {
                const key = [m.kind, side, map].join('|'), seed = m.map + ':' + m.seed;
                if (!groups.has(key)) groups.set(key, new Map());
                const arms = groups.get(key);
                if (!arms.has(m.arm)) arms.set(m.arm, new Map());
                if (!arms.get(m.arm).has(seed)) arms.get(m.arm).set(seed, []);
                arms.get(m.arm).get(seed).push(r);
            }
        }
    }
    const pct = (x) => (100 * x).toFixed(1);
    const sorted = Array.from(groups.keys()).sort();
    console.log('| kind | side | map | arm | rounds | matches | ' + METRICS.map((m) => m[0] + ' % (95%)').join(' | ') + ' |');
    console.log('|' + '---|'.repeat(6 + METRICS.length));
    for (const key of sorted) {
        const arms = groups.get(key);
        for (const arm of ['a', 'b', 'off'].filter((a) => arms.has(a))) {
            const matches = Array.from(arms.get(arm).values()), all = [].concat(...matches);
            const cells = METRICS.map(([, f]) => { const [lo, hi] = interval(matches, f); return `${pct(all.filter(f).length / all.length)} (${pct(lo)} to ${pct(hi)})`; });
            console.log('| ' + key.split('|').concat(arm, all.length, matches.length, cells).join(' | ') + ' |');
        }
    }
    console.log('\nArm minus arm b, same seeds and players (percentage points, 95%):\n');
    console.log('| kind | side | map | arms | ' + METRICS.map((m) => m[0]).join(' | ') + ' |');
    console.log('|' + '---|'.repeat(4 + METRICS.length));
    for (const key of sorted) {
        const arms = groups.get(key);
        if (!arms.has('b')) continue;
        for (const arm of ['a', 'off'].filter((a) => arms.has(a))) {
            const cells = METRICS.map(([, f]) => { const [d, lo, hi] = difference(arms.get(arm), arms.get('b'), f); return `${pct(d)} (${pct(lo)} to ${pct(hi)})`; });
            console.log('| ' + key.split('|').concat(arm + ' - b', cells).join(' | ') + ' |');
        }
    }
}

(async () => {
    const o = parseArgs(process.argv.slice(2));
    if (o.report) report(o);
    else await run(o);
})().catch((e) => { console.error(e.message || e); process.exit(1); });
