// Ascension AIMIND (V3.0): nothing hidden from a squad changes what it decides; what it has seen of you changes how it
// plans against you in a later career match; players keep their habits; the setting turns it all off.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { bootStandIn: boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';

// The game stepped on a fixed clock with seeded Math.random in one synchronous run, so the same inputs give the same play
const HELPERS = () => {
    window.__run = (fn) => {
        const realPerf = performance.now.bind(performance), realDate = Date.now, realRandom = Math.random;
        const T0 = Math.max(window.__end || 0, 1e7) + 1000;
        let el = 0, seed = 20221, tick = 0;
        performance.now = () => T0 + el;
        Date.now = () => 1.7e12 + T0 + el;
        Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
        simClock = gameClock = gameTime = T0;
        const step = (secs, done) => {
            for (let k = 0; k < Math.round(secs * 60); k++) {
                el += SIM_DT * 1000; simClock += SIM_DT * 1000; gameClock += SIM_DT * 1000; gameTime = gameClock;
                game.health = 100;
                stepSimulation(SIM_DT, simClock);
                const now = performance.now();
                if (tick++ % 3 === 0) { runActorEvents(now); updatePooledEffects(now); agentSystem.updateRender(simClock, gameNow(), SIM_DT * 3); }
                tacticalDirector.update(SIM_DT, now);
                if (replayDirector.busy && replayDirector.busy()) replayDirector.stop();
                if (done && done(k)) return true;
            }
            return false;
        };
        try { return fn(step); } finally { window.__end = T0 + el; performance.now = realPerf; Date.now = realDate; Math.random = realRandom; }
    };
    window.__put = (a, x, z) => { const api = V25.ai.v30, p = api.openNear(x, z, 0.8), v = api.posOf(a); v.set(p.x, v.y, p.z); };
    window.__freeze = (a) => { a.nextThink = 1e15; a.goal = null; a.target = null; };
    // The buy phase skipped; true once the round is live
    window.__live = (step) => { if (matchMode.phase === 'buy') matchMode.phaseEndsAt = performance.now(); return step(40, () => matchMode.phase === 'live'); };
    // The spike goes down at a site (the game's own state, as a plant leaves it); V25 notes it on its next steps
    window.__plant = (step, k) => {
        const td = tacticalDirector;
        td.activeSpikeSiteKey = k; td.activeSpikeSitePos.copy(td.spikeSites[k].pos);
        td.spikeState = 'planted'; td.spikeDetonateDurationMs = 40000; td.spikeDetonateAt = performance.now() + 40000;
        step(0.5);
    };
    // The round in play is ended and the next one set up; the score is held at nil so the match never runs out
    window.__next = (step, meanwhile) => {
        matchMode.us = matchMode.them = 0;
        matchMode.endRound(true, 'TEST', performance.now());
        if (meanwhile) meanwhile();
        step(30, () => matchMode.phase === 'buy');
    };
    // Every opponent eliminated through the game's damage path, then on until the round is over
    window.__wipeRed = (step) => {
        for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso');
        return step(5, () => matchMode.phase !== 'live');
    };
};
const open = async (options) => {
    const g = await boot(Object.assign({ file: GAME, quality: 'low', initScript: HELPERS }, options));
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    g.page.setDefaultTimeout(180000);
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    return g;
};

// One seeded round, logging everything red (the opponents) knows and decides twice a second. The variants differ only
// in blue's private state: 'a' and 'b' put an unseen blue player in two places red cannot see, and in 'b' you also stand
// somewhere else unseen, give a squad order, look around, and your squad talks among itself; your squad's plan is another
// one from the moment it is made (so red plans after it), and its money, kits and yours are other too.
// 'seen' stands that player in front of a red one.
async function redRound(variant, secondHalf, seconds) {
    const g = await open();
    const out = await g.evaluate(({ variant, secondHalf, seconds }) => __run((step) => {
        game.userSettings.aiSquad = 'on'; game.userSettings.aiSkill = 'advanced';
        V25.ai.dev.setSeed(7);
        // Your squad plans first: what 'b' changes here is already on your board while red makes its own plan
        let rewritten = 0;
        V30.on('v25.assigned', ({ team, p }) => {
            if (variant !== 'b' || team !== 'blue') return;
            const keys = V25.ai.v30.siteKeys(), next = (k) => keys[(keys.indexOf(k) + 1) % keys.length];
            p.site = next(p.site); p.alt = next(p.alt); p.stack = next(p.stack); p.commitAt += 5000;
            for (const a of V25.ai.v30.state().blue) if (a.kind === 'ally') { a.credits = 50; a.ultPoints = 9; for (const k of ['c', 'q', 'e']) a.kit[k].charges = 0; }
            game.creds = 8999; game.shield = 50; game.ultPoints = 7;
            rewritten++;
        });
        tacticalDirector.setGameMode('match');
        if (secondHalf) { matchMode.round = matchMode.cfg.halfRounds; matchMode.startRound(performance.now()); }
        __live(step);
        const api = V25.ai.v30, S = api.state();
        const mates = S.blue.filter((a) => a.kind === 'ally'), hidden = mates[0];
        mates.forEach(__freeze);
        const base = api.spawnOf('blue');
        if (variant === 'a') __put(hidden, base.x, base.z);
        const you = S.blue.find((a) => a.kind === 'player');
        if (variant === 'b') { __put(hidden, base.x + 6, base.z + 2); const p = api.posOf(you); __put(you, p.x - 3, p.z + 4); }
        if (variant === 'seen') { const eye = S.red[0], p = api.posOf(eye); __put(hidden, p.x + Math.sin(eye.yaw) * 5, p.z + Math.cos(eye.yaw) * 5); }
        const where = () => { const p = api.posOf(hidden); return [+p.x.toFixed(2), +p.z.toFixed(2)]; };
        const at = where(), log = [];
        let saw = false;
        const red = () => JSON.stringify([
            S.team.red.plan && [S.team.red.plan.strat, S.team.red.plan.site, S.team.red.plan.alt, S.team.red.plan.stack, Math.round(S.team.red.plan.commitAt), S.team.red.plan.tempo],
            S.team.red.phase,
            Array.from(S.team.red.contacts.values()).map((c) => [c.id, +c.x.toFixed(2), +c.z.toFixed(2), +c.conf.toFixed(3)]),
            S.red.map((a) => { const p = api.posOf(a); return [a.alive, a.assign, a.home || '', a.rotateTo || '', a.task, a.target ? a.target.id : 0,
                a.goal ? [+a.goal.x.toFixed(2), +a.goal.z.toFixed(2)] : 0, +p.x.toFixed(2), +p.z.toFixed(2), a.gun, a.kit.c.charges + a.kit.q.charges + a.kit.e.charges]; })
        ]);
        step(seconds, (k) => {
            mates.forEach(__freeze);
            if (variant === 'b') {
                if (k === 60) { V25.ai.dev.command('follow'); mates.forEach(__freeze); }   // the order alone, not them acting on it (that red could see)
                if (k % 90 === 30) api.callout(hidden, 'spot', 'BLUE ONLY', S.red[(k / 90 | 0) % 5].id, base.x, base.z, 2, 'confirmed', performance.now());
                camera.rotation.y = 1 + k * 0.01;
            }
            for (const id of [hidden.id, you.id]) if (S.team.red.contacts.has(id) || S.red.some((a) => a.mem.has(id))) saw = true;
            if (k % 30 === 0) log.push(red());
        });
        const p = api.posOf(you);
        return { log, saw, rewritten, at, stood: [+p.x.toFixed(2), +p.z.toFixed(2)], active: V30.aimind.active(), side: matchMode.side,
            blueContacts: JSON.stringify(Array.from(S.team.blue.contacts.values()).map((c) => [c.id, +c.x.toFixed(1), +c.z.toFixed(1)])),
            redMemory: JSON.stringify(V30.aimind.memory('red')) };
    }), { variant, secondHalf, seconds });
    out.errors = g.errors;
    return out;
}
const firstDifference = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return `sample ${i}: ${a[i]} != ${b[i]}`; return null; };

test('Paired simulations: changing only what red cannot know leaves every red decision the same', { timeout: 900000 }, async () => {
    // Red defending (the first half) and red attacking (the second)
    for (const [half, seconds, side] of [['first half', 22, 'attack'], ['second half', 14, 'defend']]) {
        const second = half === 'second half';
        const a = await redRound('a', second, seconds), b = await redRound('b', second, seconds);
        assert.deepEqual([a.active, b.active, a.side, b.side], [true, true, side, side]);
        assert.deepEqual([a.saw, b.saw], [false, false], `${half}: red never observed the hidden player`);
        assert.notDeepEqual(a.at, b.at, 'the hidden player really stood elsewhere');
        assert.notDeepEqual(a.stood, b.stood, 'and so did you');
        assert.notEqual(a.blueContacts, b.blueContacts, 'and blue really knew different things');
        assert.ok(b.rewritten >= 1 && a.rewritten === 0, 'and your squad really had another plan');
        assert.ok(a.log.length >= seconds * 2 - 1 && new Set(a.log).size > 5, 'red was busy');
        assert.equal(firstDifference(a.log, b.log), null, `${half}: red decided the same`);
        assert.equal(a.redMemory, b.redMemory);
        assert.deepEqual(a.errors.concat(b.errors), []);
        if (!second) {
            // The log does catch a difference red can see
            const seen = await redRound('seen', second, seconds);
            assert.equal(seen.saw, true);
            assert.notEqual(firstDifference(a.log, seen.log), null, 'an observed difference does change what red does');
        }
    }
});

// Red defends one round with its eyes shut and no abilities, then the next round is set up. Two of your squad go to B or
// stay at spawn, in silence. What red carries forward is compared; 'open' is the same with its eyes open and them in view.
async function carried(where) {
    const g = await open();
    const out = await g.evaluate((where) => __run((step) => {
        game.userSettings.aiSquad = 'on'; game.userSettings.aiSkill = 'advanced';
        V25.ai.dev.setSeed(7);
        tacticalDirector.setGameMode('match');
        __live(step);
        const api = V25.ai.v30, S = api.state();
        const mates = S.blue.filter((a) => a.kind === 'ally'), going = mates.slice(0, 2), site = api.sitePos('B');
        mates.forEach(__freeze);
        const eyes = S.red.slice(0, 2);
        for (const a of S.red) {
            for (const k of ['c', 'q', 'e']) a.kit[k].charges = 0;
            a.ultPoints = 0;
            if (where !== 'open') a.blindUntil = 1e15;
        }
        if (where !== 'spawn') going.forEach((a, i) => __put(a, site.x + i * 1.5, site.z));
        if (where === 'open') eyes.forEach((eye, i) => __put(eye, site.x + i * 1.5, site.z - 6));
        for (const a of going.concat(eyes)) { const p = api.posOf(a); a.lastX = p.x; a.lastZ = p.z; }
        let saw = false;
        step(3, () => {
            mates.forEach(__freeze);
            if (where === 'open') for (const eye of eyes) { eye.nextThink = Math.min(eye.nextThink, performance.now()); eye.goal = null; eye.yaw = eye.aimYaw = eye.ref.mesh.rotation.y = 0; }
            if (going.some((m) => S.team.red.contacts.has(m.id) || S.red.some((a) => a.mem.has(m.id)))) saw = true;
        });
        const atB = going.filter((a) => { const p = api.posOf(a); return Math.hypot(p.x - site.x, p.z - site.z) < 20; }).length;
        const defended = api.sideOf('red');
        __next(step);
        return { saw, atB, defended, round: matchMode.round, memory: V30.aimind.memory('red'),
            plan: [S.team.red.plan.strat, S.team.red.plan.stack], homes: S.red.map((a) => a.home || '') };
    }), where);
    out.errors = g.errors;
    return out;
}

test('What red carries into the next round is only what it observed', { timeout: 600000 }, async () => {
    const spawn = await carried('spawn'), hiddenAtB = await carried('b'), inView = await carried('open');
    for (const r of [spawn, hiddenAtB, inView]) { assert.equal(r.defended, 'defend'); assert.equal(r.round, 2); assert.deepEqual(r.errors, []); }
    assert.deepEqual([spawn.atB, hiddenAtB.atB], [0, 2], 'two of yours really were at B');
    assert.deepEqual([spawn.saw, hiddenAtB.saw, inView.saw], [false, false, true]);
    assert.deepEqual(hiddenAtB.memory, spawn.memory, 'nobody saw them, so nothing is remembered');
    assert.deepEqual([hiddenAtB.plan, hiddenAtB.homes], [spawn.plan, spawn.homes]);
    assert.ok(inView.memory.hits.B > 0, 'the record does pick up what a defender saw: ' + JSON.stringify(inView.memory));
});

// The other way round: your squad's side of the boundary. The variants differ only in what your squad cannot know: where
// an unseen opponent stands, the opponents' plan, and their money and kits. The opponents stand still and see nothing.
async function blueRound(variant, secondHalf, seconds) {
    const g = await open();
    const out = await g.evaluate(({ variant, secondHalf, seconds }) => __run((step) => {
        game.userSettings.aiSquad = 'on'; game.userSettings.aiSkill = 'advanced';
        V25.ai.dev.setSeed(7);
        let rewritten = 0;
        // Their money and ultimates are other from before your squad plans; their plan from the moment it is made
        V30.on('v25.planWeights', (w, { team }) => {
            if (variant === 'b' && team === 'blue') for (const a of V25.ai.v30.state().red) { a.credits = 50; a.ultPoints = 9; }
        });
        V30.on('v25.assigned', ({ team, p }) => {
            if (variant !== 'b' || team !== 'red') return;
            const keys = V25.ai.v30.siteKeys(), next = (k) => keys[(keys.indexOf(k) + 1) % keys.length];
            p.site = next(p.site); p.alt = next(p.alt); p.stack = next(p.stack); p.commitAt += 5000;
            rewritten++;
        });
        tacticalDirector.setGameMode('match');
        if (secondHalf) { matchMode.round = matchMode.cfg.halfRounds; matchMode.startRound(performance.now()); }
        __live(step);
        const api = V25.ai.v30, S = api.state();
        const still = () => { for (const a of S.red) { __freeze(a); a.blindUntil = 1e15; for (const k of ['c', 'q', 'e']) a.kit[k].charges = 0; } };
        still();
        const hidden = S.red[0], base = api.spawnOf('red');
        __put(hidden, base.x + (variant === 'b' ? 6 : 0), base.z + (variant === 'b' ? 2 : 0));
        { const p = api.posOf(hidden); hidden.lastX = p.x; hidden.lastZ = p.z; }
        const at = (() => { const p = api.posOf(hidden); return [+p.x.toFixed(2), +p.z.toFixed(2)]; })(), log = [];
        let saw = false;
        const blue = () => JSON.stringify([
            S.team.blue.plan && [S.team.blue.plan.strat, S.team.blue.plan.site, S.team.blue.plan.alt, S.team.blue.plan.stack, Math.round(S.team.blue.plan.commitAt), S.team.blue.plan.tempo],
            S.team.blue.phase,
            Array.from(S.team.blue.contacts.values()).map((c) => [c.id, +c.x.toFixed(2), +c.z.toFixed(2), +c.conf.toFixed(3)]),
            S.blue.filter((a) => a.kind === 'ally').map((a) => { const p = api.posOf(a); return [a.alive, a.assign, a.home || '', a.rotateTo || '', a.task, a.target ? a.target.id : 0,
                a.goal ? [+a.goal.x.toFixed(2), +a.goal.z.toFixed(2)] : 0, +p.x.toFixed(2), +p.z.toFixed(2), a.gun, a.kit.c.charges + a.kit.q.charges + a.kit.e.charges]; }),
            V30.comms.history().map((h) => [h.name || h.who || '', h.text])
        ]);
        step(seconds, (k) => {
            still();
            if (S.team.blue.contacts.has(hidden.id) || S.blue.some((a) => a.mem.has(hidden.id)) || (hidden.seenByBlueAt || 0) > 0) saw = true;
            if (k % 30 === 0) log.push(blue());
        });
        return { log, saw, rewritten, at, active: V30.aimind.active(), side: matchMode.side, blueMemory: JSON.stringify(V30.aimind.memory('blue')) };
    }), { variant, secondHalf, seconds });
    out.errors = g.errors;
    return out;
}

test('Paired simulations: changing only what your squad cannot know leaves what it does and says the same', { timeout: 900000 }, async () => {
    for (const [half, seconds, side] of [['first half', 16, 'attack'], ['second half', 12, 'defend']]) {
        const second = half === 'second half';
        const a = await blueRound('a', second, seconds), b = await blueRound('b', second, seconds);
        assert.deepEqual([a.active, b.active, a.side, b.side], [true, true, side, side]);
        assert.deepEqual([a.saw, b.saw], [false, false], `${half}: your squad never observed the hidden opponent`);
        assert.notDeepEqual(a.at, b.at, 'the hidden opponent really stood elsewhere');
        assert.ok(b.rewritten >= 1 && a.rewritten === 0, 'and the opponents really had another plan');
        assert.ok(a.log.length >= seconds * 2 - 1 && new Set(a.log).size > 5, 'your squad was busy');
        assert.equal(firstDifference(a.log, b.log), null, `${half}: your squad did and said the same`);
        assert.equal(a.blueMemory, b.blueMemory);
        assert.deepEqual(a.errors.concat(b.errors), []);
    }
});

// A manager career (every fixture watched, both squads AI). In the first match against a team, your attackers go to B:
// in front of one of their defenders (observed), or they never leave their spawn (unobserved). Then the return fixture.
async function rivalry(observed) {
    const g = await open();
    const start = await g.evaluate(() => {
        localStorage.clear();
        game.userSettings.aiSquad = 'on';
        V25.ai.dev.setSeed(31);
        const made = V30.career.create({ slot: 1, name: 'Mara', path: 'coach', region: 'verd', seed: 9, org: { name: 'PALE HARBOR', tag: 'PLH', color: '#22c55e', accent: '#14532d', emblem: 'wave' } });
        const fx = V30.career.nextFixture();
        return { ok: made.ok, opp: fx.opponent.id, played: V30.career.playFixture() };
    });
    assert.ok(start.ok && start.played.ok, JSON.stringify(start));
    await g.frames(3);
    const first = await g.evaluate((observed) => __run((step) => {
        const api = V25.ai.v30;
        const sightings = [];   // per round red defended: attackers on their board near B at once
        let rounds = 0;
        while (matchMode.phase !== 'over' && rounds++ < 16) {
            if (!__live(step)) break;
            const S = api.state(), blue = S.blue.slice(), red = S.red.filter(api.isAlive);
            blue.forEach(__freeze);
            const redDefends = api.sideOf('red') === 'defend';
            const lookouts = [];
            let show = () => {};
            if (redDefends && observed) {
                const site = api.sitePos('B'), from = matchSpawn('attack');
                const d = Math.hypot(from.x - site.x, from.z - site.z), ux = (from.x - site.x) / d, uz = (from.z - site.z) / d;
                red.slice(0, 2).forEach((eye, i) => {
                    __put(eye, site.x + ux * 7 - uz * (i * 3 - 1.5), site.z + uz * 7 + ux * (i * 3 - 1.5));
                    const p = api.posOf(eye);
                    lookouts.push([eye, p.clone(), Math.atan2(site.x - p.x, site.z - p.z)]);
                    eye.nextThink = 0;
                    // No abilities for them here: their own smoke would hide the attackers who come after the first
                    for (const k of ['c', 'q', 'e']) eye.kit[k].charges = 0;
                    eye.util.smoke = eye.util.flash = eye.util.recon = eye.ultPoints = 0;
                });
                // Your attackers show themselves at B one after another (a lookout calls out the one they aim at)
                const home = api.posOf(blue[0]).clone();
                show = (n) => blue.slice(0, 3).forEach((a, i) => __put(a, i === n ? site.x : home.x + i, i === n ? site.z : home.z));
            }
            let most = 0;
            for (let n = 0; n < 3; n++) {
                show(n);
                step(2.2, () => {
                    // Their lookouts stay at their post, watching the site
                    for (const [eye, at, facing] of lookouts) { api.posOf(eye).copy(at); eye.yaw = eye.aimYaw = facing; eye.ref.mesh.rotation.y = facing; }
                    most = Math.max(most, Array.from(S.team.red.contacts.values()).filter((c) => Math.hypot(c.x - api.sitePos('B').x, c.z - api.sitePos('B').z) < 20).length);
                    return false;
                });
            }
            if (redDefends) sightings.push(most);
            __wipeRed(step);
            step(12, () => matchMode.phase !== 'post');
        }
        const data = V30.career.data('aimind');
        return { phase: matchMode.phase, sightings, data, rival: V30.career.rivalMemory(V30.career.lastResult().opponent.id), history: V30.career.active().history.length };
    }), observed);
    assert.equal(first.phase, 'over', JSON.stringify(first));
    assert.equal(first.history, 1);
    // On to the return fixture
    const again = await g.evaluate((opp) => {
        let n = 0;
        while (V30.career.nextFixture() && V30.career.nextFixture().opponent.id !== opp && n++ < 14) if (!V30.career.simulateFixture().ok) break;
        const fx = V30.career.nextFixture();
        V25.ai.dev.setSeed(77);
        return { opp: fx && fx.opponent.id, played: V30.career.playFixture() };
    }, start.opp);
    assert.equal(again.opp, start.opp);
    assert.ok(again.played.ok, JSON.stringify(again));
    await g.frames(3);
    const second = await g.evaluate(() => __run((step) => {
        const api = V25.ai.v30;
        __live(step);
        const S = api.state(), red = S.red.slice();
        const at = { side: api.sideOf('red'), homesB: red.filter((a) => a.home === 'B').length, stack: S.team.red.plan.stack, strat: S.team.red.plan.strat,
            hits: V30.aimind.memory('red').hits, during: V30.aimind.explanations() };
        step(1);
        __wipeRed(step);
        return Object.assign(at, { after: V30.aimind.explanations(), feed: killFeed.textContent.indexOf('[READ]') >= 0 });
    }));
    return { opp: start.opp, first, second, errors: g.errors };
}

test('Rival memory: a pattern they saw changes their plan in the next meeting; one they never saw does not', { timeout: 900000 }, async () => {
    const seen = await rivalry(true), unseen = await rivalry(false);
    console.log('rivalry', JSON.stringify({ seen: [seen.first.sightings, seen.first.data.opp[seen.opp], seen.second], unseen: [unseen.first.sightings, unseen.first.data.opp[unseen.opp], unseen.second] }));
    assert.ok(seen.first.sightings.filter((n) => n >= 2).length >= 2, 'in two rounds or more their defenders saw two or more of you at B');
    assert.ok(unseen.first.sightings.length >= 2 && unseen.first.sightings.every((n) => n === 0), 'and saw nothing there otherwise');
    assert.ok(seen.first.data.opp[seen.opp].hits.B >= 1.5, 'the sightings are kept with the career');
    assert.ok(!(unseen.first.data.opp[unseen.opp].hits.B > 0), 'nothing unseen is kept');
    assert.deepEqual([seen.second.side, unseen.second.side], ['defend', 'defend']);
    assert.ok(seen.second.hits.B >= 1.5 && !(unseen.second.hits.B > 0));
    assert.ok(seen.second.homesB > unseen.second.homesB, `more of them hold B (${seen.second.homesB} against ${unseen.second.homesB})`);
    assert.equal(seen.second.stack, 'B');
    const read = (s) => s.after.filter((e) => e.team === 'red' && e.kind === 'stack');
    assert.equal(seen.second.during.length, 0, 'their reasons are not shown while the round is on');
    assert.equal(read(seen.second).length, 1);
    assert.match(read(seen.second)[0].text, /stacked B: they .*B/);
    assert.equal(read(unseen.second).length, 0);
    assert.deepEqual([seen.second.feed, unseen.second.feed], [true, false], 'the reason is told once the round is over');
    assert.deepEqual(seen.errors.concat(unseen.errors), []);
});

test('Tendencies last across matches and show in play; the setting and Squad AI off take them away', { timeout: 900000 }, async () => {
    const g = await open();
    const match = (seed, rounds) => g.evaluate(({ seed, rounds }) => __run((step) => {
        game.userSettings.aiSquad = 'spectate'; game.userSettings.aiSkill = 'advanced';
        V25.ai.dev.setSeed(seed);
        tacticalDirector.setGameMode('match');
        const api = V25.ai.v30, S = api.state();
        const players = S.red.concat(S.blue).map((a) => ({ name: a.name, agent: a.agentId, t: V30.aimind.tendencies(a.id), pers: a.pers.aggression }));
        let mindHolds = 0;
        for (let r = 0; r < rounds; r++) {
            __live(step);
            step(100, (k) => { if (k % 30 === 0) mindHolds += S.red.concat(S.blue).filter((a) => a.hold && a.hold.key.startsWith('mind:')).length; return matchMode.phase !== 'live'; });
            step(12, () => matchMode.phase !== 'post');
        }
        // Asked about the roster entry (the stored player, or just the name), the service says what the bot plays with
        const pure = S.red.concat(S.blue).every((a) => {
            const p = a.playerId && V26.competitive.state().byId[a.playerId];
            const entry = p ? { name: p.name, personality: p.personality, skills: p.skills, agentId: a.agentId } : { name: a.name, agentId: a.agentId };
            return JSON.stringify(V30.aimind.tendenciesFor(entry)) === JSON.stringify(V30.aimind.tendencies(a.id));
        });
        const stored = S.red.concat(S.blue).filter((a) => a.playerId).length;
        // Habits are the player's: a ranked player picks an agent to suit each squad, and that must change none of them.
        // Asked here for every agent, since whether two matches give anyone a different one is up to the matchmaker
        const followsAgent = S.red.concat(S.blue).filter((a) => a.kind !== 'player' && Object.keys(AGENT_DEFS).some((agentId) => {
            const p = a.playerId && V26.competitive.state().byId[a.playerId];
            const entry = p ? { name: p.name, personality: p.personality, skills: p.skills, agentId } : { name: a.name, agentId };
            return JSON.stringify(V30.aimind.tendenciesFor(entry)) !== JSON.stringify(V30.aimind.tendencies(a.id));
        })).map((a) => a.name);
        return { players, mindHolds, pure, followsAgent, stored, stats: V30.aimind.stats(), split: !!S.split, memory: V30.aimind.memory('red'), active: V30.aimind.active() };
    }), { seed, rounds });

    const one = await match(101, 3), two = await match(202, 1);
    assert.deepEqual([one.active, one.split], [true, true]);
    const byName = new Map(one.players.map((p) => [p.name, p.t]));
    const again = two.players.filter((p) => byName.has(p.name));
    assert.ok(again.length >= 1, 'somebody meets again');
    for (const p of again) assert.deepEqual(p.t, byName.get(p.name), `${p.name} has the same habits in another match`);
    assert.ok(one.pure && two.pure, 'the same habits are what the service tells anyone who asks by name');
    assert.deepEqual([one.followsAgent, two.followsAgent], [[], []], 'habits do not change with the agent played');
    assert.equal(new Set(one.players.map((p) => JSON.stringify(p.t))).size, byName.size, 'different players differ');
    for (const p of one.players) for (const k of ['aggression', 'positioning', 'patience', 'mechanics', 'risk', 'utility', 'adaptation', 'lurk']) assert.ok(p.t[k] >= 0 && p.t[k] <= 1, `${p.name} ${k}`);
    const sum = (k) => (one.stats.blue[k] || 0) + (one.stats.red[k] || 0);
    console.log('behaviour', JSON.stringify(one.stats), one.mindHolds, 'stored players', one.stored, two.stored);
    assert.ok(one.mindHolds > 0, 'positions come from tendencies');
    assert.ok(sum('forwardHolds') + sum('deepHolds') > 0, 'defenders hold forward or deep');
    assert.ok(one.memory.rounds.length === 3, 'a record a round');

    // Off, through the settings screen
    await g.evaluate(() => { settingsManager.toggleSettings(true); settingsManager.switchTab('video'); });
    await g.page.click('#setting-ai-mind-pills [data-aimind="off"]');
    const saved = await g.evaluate(() => { settingsManager.toggleSettings(false); return [game.userSettings.v30AiMind, document.querySelector('#setting-ai-mind-pills [data-aimind="off"]').classList.contains('active')]; });
    assert.deepEqual(saved, ['off', true]);
    const off = await match(101, 1);
    assert.deepEqual([off.active, off.split, off.stats, off.memory, off.mindHolds], [false, false, null, null, 0]);

    const squadsOff = await g.evaluate(() => __run((step) => {
        game.userSettings.v30AiMind = 'on'; game.userSettings.aiSquad = 'off';
        tacticalDirector.setGameMode('match');
        __live(step);
        step(3);
        return [V25.ai.v30.state().active, V30.aimind.active(), V30.aimind.stats()];
    }));
    assert.deepEqual(squadsOff, [false, false, null]);
    assert.deepEqual(g.errors, []);
});

test('A playbook play is never overridden', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => __run((step) => {
        game.userSettings.aiSquad = 'on'; game.userSettings.aiSkill = 'advanced';
        V25.ai.dev.setSeed(5);
        tacticalDirector.setGameMode('match');
        const api = V25.ai.v30, S = api.state();
        const md = V30.playbook._map(), near = md.callouts[0];
        const call = V30.playbook.call({ name: 'HOLD TEST', map: game.mapPreset, side: 'attack', site: 'A', mode: 'call', deadline: 90, fallback: 'other',
            roles: [0, 1, 2, 3].map(() => ({ role: 'support', via: '', stage: near.name, util: 'none', target: 'entrance', when: 'go' })) });
        __live(step);
        let blueMind = 0, samples = 0;
        step(15, (k) => {
            if (k % 30) return false;
            const play = V30.playbook.current();
            if (!play || play.state === 'done') return false;
            samples++;
            blueMind += S.blue.filter((a) => a.hold && a.hold.key.startsWith('mind:')).length;
            return false;
        });
        return { call, samples, blueMind, active: V30.aimind.active() };
    }));
    assert.equal(r.call.ok, true, JSON.stringify(r.call));
    assert.equal(r.active, true);
    assert.ok(r.samples > 10, 'the play ran: ' + r.samples);
    assert.equal(r.blueMind, 0, 'no teammate was moved off the play');
    assert.deepEqual(g.errors, []);
});

// Each test below gathers every check before comparing, so one run shows all that is wrong
test('Reads in play: orders from last round, both squads\' wording, the retake, a round sat out, a called play', { timeout: 900000 }, async () => {
    const g = await open();
    const got = await g.evaluate(() => __run((step) => {
        game.userSettings.aiSquad = 'on'; game.userSettings.aiSkill = 'advanced';
        V25.ai.dev.setSeed(13);
        V30.on('v25.planWeights', (w) => { if (w.stack !== undefined) w.stack = 0; });   // a read then shows as defenders moved
        tacticalDirector.setGameMode('match');
        const api = V25.ai.v30, S = api.state(), out = {};
        const mates = S.blue.filter((a) => a.kind === 'ally'), you = S.blue.find((a) => a.kind === 'player');
        mates.forEach(__freeze);
        try { out.describeYou = V30.aimind.describe(V30.aimind.tendencies(you.id)); } catch (e) { out.describeYou = 'threw'; }
        // A teammate calls two of them at a site
        const callOut = (site) => {
            const s = api.sitePos(site);
            for (const e of S.red.slice(0, site === 'A' ? 1 : 2)) api.callout(mates[0], 'spot', 'SEEN', e.id, s.x, s.z, 1, 'confirmed', performance.now());
            step(3);
        };
        const seenAt = (site) => Array.from(S.team.blue.contacts.values()).filter((c) => Math.hypot(c.x - api.sitePos(site).x, c.z - api.sitePos(site).z) < 8).length;
        // Round 1: you plant at B, and only then are two defenders seen there (the retake)
        __live(step); __plant(step, 'B'); callOut('B');
        out.retakeContacts = seenAt('B');
        __next(step);
        // Round 2: one defender seen at A before the plant; afterwards the opposition still has a rotation order to A
        __live(step); callOut('A'); __plant(step, 'B');
        __next(step, () => { for (const a of S.red) a.rotateTo = 'A'; });
        const noted = V30.aimind.memory('blue').rounds;
        out.retakeNoted = noted[0].def.B || 0;
        out.setupNoted = noted[1].def.A || 0;
        // Round 3: they expect B. Whoever was given B holds it, whatever they were ordered last round
        out.staleOrders = S.red.filter((a) => a.rotateTo).length;
        __live(step); step(5);
        const atB = S.red.filter((a) => a.home === 'B' && a.assign === 'anchor' && a.hold);
        out.anchorsAtB = atB.length >= 1;
        out.anchorsElsewhere = atB.filter((a) => !a.hold.key.endsWith('B')).length;
        const third = matchMode.round;
        __next(step);
        const theirs = V30.aimind.explanations({ round: third }).filter((e) => e.team === 'red' && e.kind === 'stack');
        out.theirReason = theirs.length === 1 && /^They stacked B: .*\byour\b/.test(theirs[0].text);
        // Round 4: the setting goes off in the middle of it, and is back on in the middle of a second-half round
        __live(step);
        game.userSettings.v30AiMind = 'off';
        const kept = V30.aimind.memory('red').rounds.length;
        __next(step);
        matchMode.round = matchMode.cfg.halfRounds; matchMode.startRound(performance.now());
        __live(step);
        game.userSettings.v30AiMind = 'on';
        step(1);
        __next(step);
        out.satOutRecorded = V30.aimind.memory('red').rounds.length - kept;
        // Second half: they hit B three times, and your squad reads it
        for (let r = 0; r < 2; r++) { __live(step); __plant(step, 'B'); __next(step); }
        const read = matchMode.round;
        __live(step); __plant(step, 'B'); __next(step);
        const ours = V30.aimind.explanations({ round: read }).filter((e) => e.team === 'blue');
        out.ourReasons = ours.length > 0;
        out.ourReasonsAboutYou = ours.filter((e) => /\b(you|your)\b/.test(e.text)).map((e) => e.text);
        // Next round you call your own play: the plan your squad was given is replaced, so its reason is not told
        const called = matchMode.round, near = V30.playbook._map().callouts[0];
        out.called = V30.playbook.call({ name: 'HOLD A', map: game.mapPreset, side: 'defend', site: 'A', mode: 'call', deadline: 45, fallback: 'other',
            roles: [0, 1, 2, 3].map(() => ({ role: 'anchor', via: '', stage: near.name, util: 'none', target: 'entrance', when: 'go' })) }).ok;
        __live(step); __next(step);
        out.replacedReasons = V30.aimind.explanations({ round: called }).filter((e) => e.team === 'blue').length;
        // Reasons belong to the last match played, not to an older one that happened to have some
        tacticalDirector.setGameMode('wave');
        out.lastMatch = V30.aimind.explanations().length > 0;
        tacticalDirector.setGameMode('match');
        __live(step);
        tacticalDirector.setGameMode('wave');
        out.afterAQuietMatch = V30.aimind.explanations().length;
        return out;
    }));
    assert.deepEqual(got, {
        describeYou: [], retakeContacts: 2, retakeNoted: 0, setupNoted: 1, staleOrders: 0, anchorsAtB: true, anchorsElsewhere: 0,
        theirReason: true, satOutRecorded: 0, ourReasons: true, ourReasonsAboutYou: [], called: true, replacedReasons: 0, lastMatch: true, afterAQuietMatch: 0
    });
    assert.deepEqual(g.errors, []);
});

test('Career: a resumed fixture keeps what they had seen; a forfeit in the buy phase adds no round; a damaged entry does not stop the saving', { timeout: 900000 }, async () => {
    const g = await open();
    // Two rounds in which your side plants at B
    const twoRounds = () => g.evaluate(() => __run((step) => {
        for (let r = 0; r < 2; r++) { __live(step); __plant(step, 'B'); __next(step); }
        const m = V30.aimind.memory('red');
        return { round: matchMode.round, phase: matchMode.phase, rounds: m.rounds.length, hits: +(m.hits.B || 0).toFixed(2) };
    }));
    const quit = () => g.evaluate(() => {
        const opp = V26.competitive.state().currentMatch && V30.career.nextFixture().opponent.id;
        tacticalDirector.setGameMode('wave');
        const data = V30.career.data('aimind'), kept = data && data.opp[opp];
        return { history: V30.career.active().history.length, saved: !!kept, hits: kept ? kept.hits.B : null, damaged: !!data && 'az_bad' in data.opp };
    });

    const first = await g.evaluate(() => {
        localStorage.clear();
        game.userSettings.aiSquad = 'on';
        V25.ai.dev.setSeed(31);
        const made = V30.career.create({ slot: 1, name: 'Mara', path: 'coach', region: 'verd', seed: 9, org: { name: 'PALE HARBOR', tag: 'PLH', color: '#22c55e', accent: '#14532d', emblem: 'wave' } });
        return { ok: made.ok, played: V30.career.playFixture() };
    });
    assert.ok(first.ok && first.played.ok, JSON.stringify(first));
    await g.frames(3);
    const before = await twoRounds();
    assert.deepEqual(before, { round: 3, phase: 'buy', rounds: 2, hits: 1.75 });
    // Leaving in the buy phase of round three: the round nobody played does not fade what was seen
    const forfeit = await quit();

    const second = await g.evaluate(() => V30.career.playFixture());
    assert.ok(second.ok, JSON.stringify(second));
    await g.frames(3);
    assert.deepEqual(await twoRounds(), before);
    // The page is closed; the fixture resumes at the start of round three
    await g.page.reload();
    await g.page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0 && V26.competitive.state().booted, null, { timeout: 180000 });
    await g.evaluate(() => setQualitySettings('low'));
    await g.frames(6);
    const resumed = await g.evaluate(() => V30.career.playFixture());
    assert.equal(resumed.resumedFrom, 3, JSON.stringify(resumed));
    await g.frames(3);
    const after = await g.evaluate(() => {
        matchMode.phaseEndsAt = performance.now() + 600000;   // the round stays in its buy phase
        const m = V30.aimind.memory('red');
        V30.career.mutate((c) => { c.ext.aimind.opp.az_bad = null; });   // as a hand-edited save code could leave it
        return { rounds: m.rounds.length, hits: +(m.hits.B || 0).toFixed(2), blueRounds: V30.aimind.memory('blue').rounds.length };
    });
    const last = await quit();
    assert.deepEqual({ forfeit, after, last }, {
        forfeit: { history: 1, saved: true, hits: 1.75, damaged: false },
        after: { rounds: 2, hits: 1.75, blueRounds: 2 },
        last: { history: 2, saved: true, hits: 1.75, damaged: false }
    });
    assert.deepEqual(g.errors, []);
});
