'use strict';
// V2.5.1 and later play a Match as two 5v5 squads (Squad AI, on by default) whose bots updateEnemies leaves alone. The
// map suites check the squads' walks, plants and defuses here: one round per case to a chosen site on V25.ai's fast
// simulation (no drawing; the page clocks move with it). These load the active build whatever GAME_FILE says.
const assert = require('node:assert/strict');
const { boot } = require('./harness');

const ACTIVE = 'game/valorant-fps.html';
// red is the opposing squad, blue your teammates. 'Defuse' is of a spike planted at the site when the round goes live
const CASES = ['redPlant', 'redDefuse', 'bluePlant', 'blueDefuse'];

// Page side: window.__squadRound(what, key)
const INSTALL = () => {
    const state = { force: null, blind: null, stuck: 0, seen: [] };
    // The attacking squad is told which site to take
    V30.on('v25.plan', (p, ctx) => (state.force && ctx.team === state.force.team
        ? Object.assign({}, p, { site: state.force.site, alt: state.force.site }) : undefined));
    // The other squad sees nothing, and neither this squad nor you can die (its mollies and ults still land) or run out
    // of ammunition: the walk, the plant and the defuse are what is checked, not the fight. (A squad that emptied its
    // pistols at a blinded bot across the map stood facing it for the rest of the round: 1 attack round in 20 on Haven A)
    V30.on('simStep', () => {
        if (game.health > 0) { game.health = 100; game.shield = 50; }
        for (const a of V25.ai._actors()) {
            if (a.kind === 'player') continue;
            if (a.team === state.blind) a.blindUntil = performance.now() + 1000;
            else if (state.blind && a.alive) {
                if (a.kind === 'enemy') a.ref.health = 1e4; else a.hp = 1e4;
                for (const s of [a.primary, a.sidearm]) if (s) s.reserve = 90;
            }
        }
        // As a bot's stuck count goes up: who it was, and what was beside it (for the failure message)
        const stuck = V25.ai.dev.telemetry().tel.stuck;
        if (stuck > state.stuck && state.seen.length < 4) {
            const who = V25.ai._actors().filter((a) => a.alive && a.kind !== 'player' && a.stuckStage === 2).map((a) => ({ a, p: V25.ai.v30.posOf(a) }));
            for (const { a, p } of who) {
                const near = V25.ai._actors().filter((b) => b !== a && b.alive).map((b) => ({ b, q: V25.ai.v30.posOf(b) }))
                    .filter(({ q }) => Math.hypot(q.x - p.x, q.z - p.z) < 2.5)
                    .map(({ b, q }) => [b.kind, b.team, b.task, +q.x.toFixed(1), +q.z.toFixed(1)]);
                state.seen.push({ bot: [a.team, a.task, a.pace, +p.x.toFixed(1), +p.z.toFixed(1)], near });
            }
        }
        state.stuck = stuck;
    });
    const inWall = (p) => mapPieces.some((m) => {
        const b = m.bounds;
        if (b.max.y <= p.y + 0.3 || b.min.y >= p.y + 1.8) return false;
        return p.x > b.min.x + 0.05 && p.x < b.max.x - 0.05 && p.z > b.min.z + 0.05 && p.z < b.max.z - 0.05;
    });
    window.__squadRound = (what, key) => {
        const td = tacticalDirector, team = what.startsWith('red') ? 'red' : 'blue';
        const redAttacks = what === 'redPlant' || what === 'blueDefuse';
        state.force = what.endsWith('Plant') ? { team, site: key } : null;
        state.blind = team === 'red' ? 'blue' : 'red';
        game.userSettings.aiSquad = 'on';
        state.stuck = 0;
        state.seen = [];
        V25.ai.dev.setSeed(1234);
        td.setGameMode('wave');
        td.setGameMode('match');
        matchMode.round = redAttacks ? matchMode.cfg.halfRounds : 0;   // red attacks in the second half
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        V25.ai.dev.fast(50);
        if (what === 'redDefuse') td.completeSpikePlant(performance.now(), key);
        if (what === 'blueDefuse') td.matchBotPlant(key, performance.now());
        let reason = null;
        const end = matchMode.endRound;
        matchMode.endRound = function (won, why) { if (this.phase === 'live') reason = why; return end.apply(this, arguments); };
        const done = () => (what.endsWith('Plant') ? td.spikeState === 'planted'
            : what === 'redDefuse' ? reason === 'THE BOTS DEFUSED THE SPIKE' : /^SPIKE DEFUSED BY /.test(reason || ''));
        const walls = [];
        let secs = 0;
        try {
            for (; secs < 100 && !done() && matchMode.phase === 'live'; secs++) {
                V25.ai.dev.fast(1000);
                for (const a of V25.ai._actors()) {
                    if (a.team !== team || a.kind === 'player' || !a.alive) continue;
                    const p = V25.ai.v30.posOf(a);
                    if (inWall(p) && walls.length < 4) walls.push([a.task, +p.x.toFixed(1), +p.z.toFixed(1)]);
                }
            }
        } finally { matchMode.endRound = end; }
        const tel = V25.ai.dev.telemetry().tel;
        return { done: done(), secs, reason, site: td.activeSpikeSiteKey, walls, stuck: tel.stuck, recover: tel.recover, stuckAt: tel.stuckAt.slice(-4), seen: state.seen.slice() };
    };
};

// Every case at every site of the maps: done at that site, never inside a wall, and no bot the squads' own stuck
// recovery had to replan or lift out (V25's telemetry)
async function squadRounds(maps) {
    const { errors, evaluate } = await boot({ file: ACTIVE, quality: 'low' });
    await evaluate(INSTALL);
    for (const map of maps) {
        const keys = await evaluate((map) => { tacticalDirector.setGameMode('wave'); rebuildMapPreset(map); return siteKeys(mapLayout()); }, map);
        for (const key of keys) {
            for (const what of CASES) {
                const r = await evaluate(([what, key]) => __squadRound(what, key), [what, key]);
                const at = `${map} ${key} ${what} (${r.secs} s, ${r.reason || 'round live'})`;
                assert.ok(r.done, `${at}: done`);
                assert.equal(r.site, key, `${at}: at site ${key}`);
                assert.deepEqual(r.walls, [], `${at}: never inside a wall`);
                assert.deepEqual([r.stuck, r.recover], [0, 0], `${at}: no bot sticks ${JSON.stringify(r.stuckAt)} ${JSON.stringify(r.seen)}`);
            }
        }
    }
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    assert.deepEqual(errors, []);
}

module.exports = { squadRounds, CASES, INSTALL, ACTIVE };
