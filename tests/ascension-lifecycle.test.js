// Ascension engineering (V3.0 division 16): entering and leaving every mode again and again leaves nothing behind
// (subscriptions, listeners, timers, observers, looping sounds, DOM, GPU objects, heap), and a long career stays within
// its bounds. The counting lives in tests/tools/lifecycle-probe.js, which tests/tools/ascension-perf.js also uses.
// The five cycles are one measurement in one page, but each cycle is a test of its own, in order, so that no one time
// limit has to hold all of them: at the full drawing resolution one cycle of every transition took about six minutes on
// a two-core runner with software rendering.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { bootStandIn: boot, closeBrowser } = require('./harness');
const { PROBE, metrics, transitions } = require('./tools/lifecycle-probe');
const { drawSmall } = require('./ascension-demos-kit');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';

async function open(options) {
    const g = await boot(Object.assign({ file: GAME, quality: 'low', viewport: { width: 640, height: 360 }, initScript: PROBE }, options));
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    await g.frames(3);
    return g;
}

const NAME = 'every mode entered and left again and again releases what it took';
// match comes before debrief (something to review) and every transition ends back in Wave
const ORDER = ['menu', 'wave', 'deathmatch', 'match', 'debrief', 'scenario', 'career', 'training', 'broadcast',
    'retake', 'range', 'aim', 'spikerush', 'ranked', 'tdm', 'gungame', 'elim', 'duel', 'retakes', 'customEditor', 'playbookEditor'];

// The page the five cycles share; done counts the cycles it has been through
async function begin() {
    const g = await open();
    // What is counted does not depend on how many pixels are drawn, and under software rendering they are most of a frame
    await drawSmall(g);
    const cdp = await g.page.context().newCDPSession(g.page);
    await g.evaluate(() => {
        V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
        V30.career.accept(V30.career.offers().find((o) => o.role === 'starter').id);
        // Fights are played, but nobody can hurt you: what is measured is the leaving, not the outcome
        const take = window.takeDamage;
        window.takeDamage = function (amount, sourcePos, source) { return take.call(this, 0, sourcePos, source); };
    });
    const T = transitions(g);
    assert.deepEqual(Object.keys(T).sort(), ORDER.slice().sort(), 'every transition the probe has is cycled');
    return { g, cdp, T, done: 0, after2: null };
}
async function cycle(run, n) {
    const started = Date.now();
    for (const name of ORDER) {
        const problem = await run.T[name]();
        assert.equal(problem, null, `cycle ${n}, ${name}`);
    }
    console.log(`  cycle ${n}: ${((Date.now() - started) / 1000).toFixed(0)} s`);
}
// Transient toasts and announcements own timers of a few seconds: wait for those before counting
async function settled(run) {
    await run.g.evaluate(() => { tacticalDirector.setGameMode('wave'); if (mainMenu.open) mainMenu.hide(); });
    await run.g.page.waitForTimeout(8000);
    return metrics(run.g, run.cdp);
}
const row = (m) => JSON.stringify({ heapMB: m.heapMB, nodes: m.nodes, elements: m.elements, listeners: m.jsListeners, timers: m.timers, rafs: m.rafs,
    observers: m.observers, loops: m.loops, geometries: m.geometries, textures: m.textures, programs: m.programs, objects: m.objects });

function compare(a, b) {
    assert.deepEqual(b.v30, a.v30, 'V3.0 subscriptions');
    assert.deepEqual(b.listeners, a.listeners, 'listeners on window, document and body');
    assert.equal(b.observers, a.observers, 'MutationObservers');
    assert.equal(b.rafs, 0, 'no animation frame is left pending besides the game loop');
    assert.equal(b.intervals, a.intervals, 'intervals: ' + b.timerList.join(' | '));
    assert.ok(b.timers <= a.timers + 1, 'timers: ' + b.timerList.join(' | '));
    assert.equal(b.loops, a.loops, 'looping sounds');
    assert.equal(b.programs, a.programs, 'shader programs');
    assert.ok(b.jsListeners <= a.jsListeners + 4, `DOM listeners ${a.jsListeners} -> ${b.jsListeners}`);
    assert.ok(b.nodes <= a.nodes + 150, `DOM nodes (detached ones too) ${a.nodes} -> ${b.nodes}`);
    assert.ok(b.elements <= a.elements + 40, `elements ${a.elements} -> ${b.elements}`);
    assert.ok(b.geometries <= a.geometries + 40, `geometries ${a.geometries} -> ${b.geometries}`);
    assert.ok(b.textures <= a.textures + 3, `textures ${a.textures} -> ${b.textures}`);
    // Room for code the engine compiles on the way; a kept recording or rig set each cycle would pass this
    assert.ok(b.heapMB - a.heapMB < 6, `heap ${a.heapMB} -> ${b.heapMB} MB over three cycles`);
}

let lifecycle = null;
// Two cycles fill the caches that are meant to stay (maps, rigs, compiled code, the last recording); what is there then
// is compared with what is there three cycles later
for (let n = 1; n <= 5; n++) {
    test(`${NAME}: cycle ${n} of 5`, { timeout: 600000 }, async () => {
        if (n === 1) lifecycle = await begin();
        const run = lifecycle;
        assert.ok(run && run.done === n - 1, `the ${n - 1} cycles before this one ran (select all five by "${NAME}")`);
        await cycle(run, n);
        if (n === 2) {
            run.after2 = await settled(run);
            console.log('  after 2 cycles', row(run.after2));
        }
        if (n === 5) {
            const b = await settled(run);
            console.log('  after 5 cycles', row(b));
            compare(run.after2, b);
            const replay = await run.g.evaluate(() => V30.debrief.memory('last'));
            assert.ok(replay && replay.bytes > 0 && replay.bytes <= replay.budget, `the last recording is within its budget (${replay && replay.bytes})`);
            assert.deepEqual(run.g.errors, []);
        }
        run.done = n;
    });
}

test('a long career stays within its bounds and still saves', { timeout: 900000 }, async () => {
    const g = await open();
    const { evaluate, errors } = g;
    const out = await evaluate(async () => {
        const made = V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'coach', seed: 77,
            org: { name: 'Night Owls', tag: 'OWL', color: '#2244aa', accent: '#ffcc33', emblem: 'bolt' } });
        if (!made.ok) return { made };
        const SEASONS = 12, rows = [], refused = {};
        let season = 0, steps = 0, unsaved = 0;
        while (steps++ < 2000) {
            const c = V30.career.active();
            if (c.world.season > SEASONS) break;
            if (c.world.season !== season) {
                season = c.world.season;
                const ms = [];
                for (let i = 0; i < 5; i++) { const t = performance.now(); V30.career.commit('probe'); ms.push(performance.now() - t); }
                ms.sort((x, y) => x - y);
                const slot = V30.store.list().find((s) => s.slot === 1);
                let chars = 0;
                for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); chars += k.length + localStorage.getItem(k).length; }
                rows.push({ season, bytes: slot.bytes, json: JSON.stringify(c).length, commitMs: +ms[2].toFixed(1), storageChars: chars });
            }
            const next = V30.career.nextFixture();
            const r = next ? V30.career.simulateFixture() : V30.career.advance();
            if (!r.ok) { refused[r.reason] = (refused[r.reason] || 0) + 1; if (refused[r.reason] > 3) break; }
            else if (r.saved === false) unsaved++;
        }
        const c = V30.career.active();
        return { made: { ok: true }, rows, steps, unsaved, refused, season: c.world.season, problems: V30.career.validate(c),
            lists: { news: c.world.news.length, history: c.history.length, seasons: c.seasons.length, milestones: c.milestones.length, applied: c.applied.length,
                records: c.world.records.length, hof: c.world.hof.length, players: c.world.players.length, fixtures: c.world.fixtures.length } };
    });
    assert.deepEqual(out.made, { ok: true });
    console.log('  seasons', JSON.stringify(out.rows));
    console.log('  lists', JSON.stringify(out.lists), 'steps', out.steps);
    assert.ok(out.season > 12, `reached season ${out.season} (refused: ${JSON.stringify(out.refused)})`);
    assert.deepEqual(out.problems, [], 'every list is within its bound');
    assert.equal(out.unsaved, 0, 'every change was stored');
    // The size levels off: the last seasons are no bigger than an early one by more than the history that fills up
    const early = out.rows[3], last = out.rows[out.rows.length - 1];
    assert.ok(last.bytes < early.bytes * 1.6, `slot bytes ${early.bytes} (season ${early.season}) -> ${last.bytes} (season ${last.season})`);
    // A browser gives localStorage about 5 MB (in UTF-16 units) for one origin: three slots with their copies must fit
    assert.ok(last.storageChars < 1500000, `one career and its copies use ${last.storageChars} characters`);
    assert.deepEqual(errors, []);
});
