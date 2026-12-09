'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

// V2.3 (WP8) Bot Utility, classic (design 10, 17.1): the bots' casts are V2.2's (when, where, which pool entry, how
// many Math.random draws), and with Agent Identity on they wind up first, release on the cast tick and throw the
// orb from the hand to V2.2's point in 220 ms. Bot Ability AI off means no casts and ends a windup at once.
//
// Every scenario runs in one evaluate on a deterministic driver (__det): 60 Hz ticks that move game time by 1000/60 ms
// (gameClock / gameTime, which V2.2's bot abilities run on) with performance.now, Date.now and Math.random fixed for the
// run, calling updateEnemies, updateEnemyAnimation and tacticalDirector.updateBotAbilities, nothing drawn. The same
// scenarios run in the V2.2 build (booted with the harness 'file' option) and in V2.3, and their traces must be equal.
// The V2.3 build is booted once; the second test goes on in the same page.

const V22 = '(V2.2) valorant-fps.html';
const TICK = 1000 / 60;

const HELPERS = () => {
    // V2.3 (gate, coordinator decision 4): Agent Identity changes go through the settings path (CORE's applySettings, as
    // the pill does), since BOTUTIL reads V23.core.enabled() (the recorded setting), not game.userSettings; V2.3 only
    window.__idSet = (v) => {
        if (typeof V23 === 'undefined') return;
        game.userSettings.agentIdentity = v;
        V23.core.applySettings(game.userSettings, 'agentIdentity');
    };
    // (t0: the game-time origin of the run, the same in both builds)
    window.__det = (fn, t0) => {
        // The sound buffers made on first use take Math.random() calls: made here, before the seeded numbers
        // (as in bot-mechanics.test.js)
        const ctx = soundFX.ensureContext && soundFX.ensureContext();
        if (ctx) {
            soundFX._ensureReverb(ctx);
            if (!soundFX._noiseBuffer || soundFX._noiseBuffer.sampleRate !== ctx.sampleRate) {
                const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = b.getChannelData(0);
                for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
                soundFX._noiseBuffer = b;
            }
        }
        const realPerf = performance.now.bind(performance), realDate = Date.now, realRandom = Math.random, realRender = renderer.render;
        const T0 = Math.max(t0, window.__simT || 0) + 1000;
        let el = 0, seed = 20221, draws = 0;
        performance.now = () => T0 + el;
        Date.now = () => 1.7e12 + T0 + el;
        Math.random = () => { draws++; seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
        renderer.render = function () {};
        gameClock = T0; gameTime = T0;
        const tick = () => {
            game.health = 100; game.shield = 50; game.isDead = false;
            el += 1000 / 60;
            const now = T0 + el;
            gameClock = now; gameTime = now;   // game time moves with the step, as in animate
            updateEnemies(now, 1 / 60);
            updateEnemyAnimation(1 / 60);
            tacticalDirector.updateBotAbilities(1 / 60, gameNow());
        };
        // the game time of the next tick, computed exactly as tick() computes it
        const next = () => T0 + (el + 1000 / 60);
        try { return fn(tick, T0, () => draws, next); } finally {
            performance.now = realPerf; Date.now = realDate; Math.random = realRandom; renderer.render = realRender;
            window.__simT = T0 + el;
        }
    };

    // The same starting state in both builds: Wave on Ascent, no wingmen, every bot timer and hazard cleared, at
    // least `need` bot actors, you at the map's start facing down -Z
    window.__setup = (need) => {
        tacticalEnhancements.toggleWingmanAI(false);
        if (game.gameMode !== 'wave') tacticalDirector.setGameMode('wave');
        if (game.mapPreset !== 'ascent') rebuildMapPreset('ascent');
        while (enemyObjects.length < need) createEnemyActor(ENEMY_ARCHETYPE_ORDER[enemyObjects.length % ENEMY_ARCHETYPE_ORDER.length]);
        for (const o of enemyObjects) {
            o.isActive = false; o.hit = true; o.renderActive = false;
            if (o.broadKeys) actorBroadphase.remove(o);
            o.nextAbilityAt = 0; o.nextTpAt = 0; o.dashUntil = 0; o.lastLosCheckAt = 0; o.strafeNextSwitch = 0;
        }
        for (const h of tacticalDirector.botHazardsPool) { h.inUse = false; h.detonated = false; h.group.visible = false; }
        tacticalDirector.lastBotAbilityCastAt = 0;
        game.botAbilityAI = true;
        game.userSettings.botDifficulty = 'gold';
        const L = mapLayout(), cc = characterController;
        cc.position.set(L.start.x, cc.standHeight, L.start.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        camera.position.copy(cc.position);
        camera.rotation.set(0, 0, 0, 'YXZ');
        if (cc.targetRotation) cc.targetRotation.y = 0;
        if (typeof V23 !== 'undefined' && V23.util) V23.util.cancelWindups();
        return L;
    };
    // A free spot `d` m from you, the first of 16 directions where a bot fits and you can see it (the same in both builds)
    window.__spot = (d) => {
        const p = characterController.position;
        for (let k = 0; k < 16; k++) {
            const a = k * Math.PI / 8;
            const v = new THREE.Vector3(p.x + Math.sin(a) * d, 0, p.z - Math.cos(a) * d), w = v.clone();
            resolveEnemyMapCollision(w, 0.75);
            if (w.distanceTo(v) > 1e-6) continue;
            const o = new THREE.Vector3(p.x, p.y - 0.2, p.z), t = new THREE.Vector3(v.x, 1.4, v.z);
            if (agentSystem.hasWallLineOfSight(o, t, o.distanceTo(t))) return [v.x, v.z, a];
        }
        return null;
    };
    // Bot `slot` alive as `arch` at (x, z)
    window.__bot = (slot, x, z, arch) => {
        const e = enemyObjects[slot];
        activateEnemy(e, x, 0, z, arch);
        return e;
    };

    // What both builds record: each cast (a hazard taken), each pop, each bot timer change, each global gap stamp, and
    // every bot twice a second
    window.__rec = (T0) => {
        const pool = tacticalDirector.botHazardsPool;
        const seen = pool.map(() => null), popped = pool.map(() => true);
        const r = { casts: [], pops: [], timers: [], gaps: [], bots: [] };
        const timers = enemyObjects.map((e) => e.nextAbilityAt || 0);
        let gap = tacticalDirector.lastBotAbilityCastAt;
        r.sample = (k) => {
            for (let i = 0; i < pool.length; i++) {
                const h = pool[i];
                if (h.inUse && h.startTime !== seen[i]) {
                    seen[i] = h.startTime;
                    popped[i] = h.detonated;
                    r.casts.push([k, i, h.type, h.x, h.y, h.z, h.startTime - T0, h.detonateAt - T0, h.endTime - T0, h.radius, h.group.position.x, h.group.position.z]);
                }
                if (h.inUse && h.detonated && !popped[i]) { popped[i] = true; r.pops.push([k, i, h.type]); }
            }
            for (let s = 0; s < enemyObjects.length; s++) {
                const v = enemyObjects[s].nextAbilityAt || 0;
                if (v !== timers[s]) { r.timers.push([k, s, timers[s] ? 1 : 0, v - T0]); timers[s] = v; }
            }
            if (tacticalDirector.lastBotAbilityCastAt !== gap) { gap = tacticalDirector.lastBotAbilityCastAt; r.gaps.push(gap - T0); }
            if (k % 30 === 0) for (const e of enemyObjects) {
                r.bots.push(e.isActive && !e.hit ? [k, e.slot, e.mesh.position.x, e.mesh.position.y, e.mesh.position.z, e.mesh.rotation.y, e.health, e.aiState || '', e.hasSight ? 1 : 0, (e.dashUntil || 0) - T0] : [k, e.slot]);
            }
        };
        return r;
    };
    // V2.3 only: what V23.util sends out (the windup pose calls [k, slot, code, t, generation, seeded] and the cues
    // [k, slot, kind, seeded]), with the tick they came on, and the orb offsets of the hazards in flight. Each spy call
    // takes one number the way a seededSafe helper would (fxKit._rng, else Math.random), as a WP7 pose or WP10 sting
    // may: inside V23.seeded that is the V2.3 stream, so the Math.random count stays V2.2's; outside it, it would not.
    window.__spy = () => {
        const s = { k: -1, W: [], C: [], orbs: [], restore: () => {} };
        if (typeof V23 === 'undefined') return s;
        const ow = V23.bots.windup, oc = V23.audio.botCue;
        const draw = () => { const seeded = typeof fxKit._rng === 'function'; (seeded ? fxKit._rng : Math.random)(); return seeded ? 1 : 0; };
        V23.bots.windup = function (e, code, t) { s.W.push([s.k, e.slot, code, t, e.generation, draw()]); return ow.apply(this, arguments); };
        V23.audio.botCue = function (e, kind) { s.C.push([s.k, e.slot, kind, draw()]); return oc.apply(this, arguments); };
        s.restore = () => { V23.bots.windup = ow; V23.audio.botCue = oc; };
        s.orb = (k) => {
            const pool = tacticalDirector.botHazardsPool;
            for (let i = 0; i < pool.length; i++) {
                const h = pool[i], o = h.orbMesh.position;
                if (h.inUse && h.orbMesh.visible) s.orbs.push([k, i, o.x, o.y, o.z, h.orbMesh.scale.x, h.startTime]);
            }
        };
        return s;
    };
    window.__out = (r, s, draws, extra) => {
        const st = typeof V23 !== 'undefined' ? V23.util._stats : null;
        return Object.assign({ casts: r.casts, pops: r.pops, timers: r.timers, gaps: r.gaps, bots: r.bots, draws: draws(),
            W: s.W, C: s.C, orbs: s.orbs, stats: st ? { windups: st.windups, cancelled: st.cancelled, casts: st.casts, castsLed: st.castsLed, flights: st.flights, landed: st.landed } : null }, extra || {});
    };

    // A: one rusher held 12 m from you for 40 s (V2.2's casts every 7.8-10 s, each with a windup in V2.3). With
    // id 'off' (V2.3 only), the same run with Agent Identity off
    window.__scenRusher = (t0, id) => __det((tick, T0, draws) => {
        __setup(4);
        const V = typeof V23 !== 'undefined';
        if (V && id === 'off') __idSet('off');
        const sp = __spot(12);
        const e = __bot(0, sp[0], sp[1], 'rusher');
        const hy = e.mesh.position.y;
        const r = __rec(T0), s = __spy();
        try {
            for (let k = 0; k < 40 * 60; k++) {
                s.k = k;
                e.mesh.position.set(sp[0], hy, sp[1]); e.poseDirty = true; syncEnemyBroadphase(e);
                tick();
                r.sample(k); if (s.orb) s.orb(k);
            }
        } finally { s.restore(); if (V) __idSet('on'); }
        return __out(r, s, draws, { spot: sp, arch: e.archetype, slot: e.slot });
    }, t0);

    // B: four bots, one per archetype, free to move for 60 s (the sniper and the rifler hurt, so they cast too)
    window.__scenMixed = (t0) => __det((tick, T0, draws) => {
        __setup(4);
        const arch = ['rusher', 'sniper', 'armored', 'standard'], d = [11, 15, 13, 10];
        for (let i = 0; i < 4; i++) {
            const sp = __spot(d[i]);
            const e = __bot(i, sp[0] + (i - 1.5) * 1.2, sp[1], arch[i]);
            if (arch[i] === 'sniper' || arch[i] === 'standard') e.health = e.maxHealth - 10;
        }
        const r = __rec(T0), s = __spy();
        try {
            for (let k = 0; k < 60 * 60; k++) {
                s.k = k;
                tick();
                r.sample(k); if (s.orb) s.orb(k);
            }
        } finally { s.restore(); }
        return __out(r, s, draws);
    }, t0);

    // C: the rusher is in range when its cast comes within 300 ms (its windup is on), then held 5 m away (no cast
    // there) for 1.5 s, then back at 12 m (it casts at once). D: Bot Ability AI off for 15 s. E: F5 when the cast comes
    // within 300 ms, F5 again 2 s later. F: V23.util.cancelWindups() at the same moment (V2.3 only).
    // At the same moment (V2.3's settings only where they exist; the rest in both builds): 'idoff' Agent Identity off
    // for 2 s; 'death' the bot is hit (killed); 'respawn' activateEnemy on its slot, in place; 'blind' it is blinded
    // for 1.5 s; 'far' it is held 24 m away (past the near tier) for 1.5 s, then back at 12 m. 'idcast': Agent
    // Identity off on the cast tick itself (the windup still on), for 2 s
    window.__scenSwitch = (t0, what) => __det((tick, T0, draws, next) => {
        __setup(4);
        const far = __spot(12);
        const e = __bot(0, far[0], far[1], 'rusher');
        const hy = e.mesh.position.y, p = characterController.position;
        const near = [p.x + (far[0] - p.x) * 5 / 12, p.z + (far[1] - p.z) * 5 / 12];
        const out24 = [p.x + (far[0] - p.x) * 2, p.z + (far[1] - p.z) * 2];
        const V = typeof V23 !== 'undefined';
        const idSet = (v) => { if (V) __idSet(v); };
        if (what === 'off' || what === 'offAgent') game.botAbilityAI = false;
        // V2.3 (M2): 'offAgent': the same with Bot Utility 'agent' (V2.2 has no reader of the setting): Bot Ability AI off
        // must be V2.2's play in both modes
        if (what === 'offAgent') game.userSettings.botUtility = 'agent';
        const r = __rec(T0), s = __spy();
        let at = -1, spot = far;
        const key = () => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'F5', key: 'F5', bubbles: true }));
        try {
            for (let k = 0; k < (what === 'off' || what === 'offAgent' ? 15 : 8) * 60; k++) {
                s.k = k;
                const due = what === 'idcast'
                    ? (e.nextAbilityAt && e.nextAbilityAt <= next())                       // the cast is on this tick
                    : (e.nextAbilityAt && e.nextAbilityAt - (gameNow() + 1000 / 60) <= 300);  // the cast within 300 ms
                if (at < 0 && due) {
                    at = k;
                    if (what === 'away') spot = near;
                    else if (what === 'far') spot = out24;
                    else if (what === 'f5') key();
                    else if (what === 'cancel' && V) V23.util.cancelWindups();
                    else if (what === 'idoff' || what === 'idcast') idSet('off');
                    else if (what === 'death') e.hit = true;
                    else if (what === 'respawn') __bot(0, far[0], far[1], 'rusher');
                    else if (what === 'blind') e.blindedUntil = gameNow() + 1500;
                }
                if (at >= 0 && k === at + 90 && (what === 'away' || what === 'far')) spot = far;
                if (at >= 0 && k === at + 120 && what === 'f5') key();
                if (at >= 0 && k === at + 120 && (what === 'idoff' || what === 'idcast')) idSet('on');
                if (!e.hit) { e.mesh.position.set(spot[0], hy, spot[1]); e.poseDirty = true; syncEnemyBroadphase(e); }
                tick();
                r.sample(k); if (s.orb) s.orb(k);
            }
        } finally { s.restore(); idSet('on'); game.userSettings.botUtility = 'classic'; }
        game.botAbilityAI = true;
        return __out(r, s, draws, { at, ai: game.botAbilityAI });
    }, t0);

    // G: the pool full (V2.2's 6 in use): the next cast takes entry 0 back, as V2.2's does (classic never reaches 6-9);
    // then with 'agent' (V2.3 only) it takes entry 6. V2.3 (M2): agent mode places the flash at its release, 300 ms
    // after the decision (V23.util.step on game time), so the agent cast is stepped there
    window.__scenSteal = (t0) => __det((tick, T0, draws) => {
        __setup(4);
        const sp = __spot(12);
        const e = __bot(0, sp[0], sp[1], 'rusher');
        const pool = tacticalDirector.botHazardsPool, got = [];
        const fill = () => { for (let i = 0; i < pool.length; i++) { pool[i].inUse = i < 6; pool[i].endTime = T0 + 1e6; pool[i].startTime = T0 - 1 - i; } };
        const one = (agent) => {
            e.nextAbilityAt = 1; tacticalDirector.lastBotAbilityCastAt = -1e9;
            tacticalDirector.tryCastBotAbility(e, gameNow(), 12, 0, 1, 1, 0);
            if (agent) { gameClock += 300; gameTime = gameClock; V23.util.step(e, gameNow(), 12, 0, 1, 1, 0); }
            got.push(pool.findIndex((h) => h.inUse && h.startTime === gameNow()));
        };
        fill(); one();
        const first = draws();
        if (typeof V23 !== 'undefined') {
            game.userSettings.botUtility = 'agent';
            fill(); one(true);
            game.userSettings.botUtility = 'classic';
            fill(); one();
        }
        for (const h of pool) { h.inUse = false; h.group.visible = false; }
        return { got, draws: first, size: pool.length, build: typeof V23 };
    }, t0);

    // N (V2.3 only): what _frame itself does between sim ticks (updateBotAbilities with no tick, as animate's frames
    // without a step run it). Each case: a rusher 12 m away ticked until its windup is on, then one change and one
    // updateBotAbilities with no tick. 'reset': animate's timing reset on a resume (gameTime = gameClock plus the
    // accumulator's fraction, then gameClock = gameTime, no step that frame); the windup must stay on and lead the
    // cast. 'botAI', 'idoff', 'blind', 'mode': Bot Ability AI off, identity off, a blind, the mode changed. 'unseen':
    // with a second bot (a rusher held 5 m away, too close to cast), a tick that steps it but not the blinded first.
    window.__scenFrame = (t0) => __det((tick, T0) => {
        const U = V23.util, out = {};
        const last = () => U._stats.log[U._stats.log.length - 1];
        for (const what of ['reset', 'botAI', 'idoff', 'blind', 'mode', 'unseen']) {
            __setup(4);
            const sp = __spot(12);
            const e = __bot(0, sp[0], sp[1], 'rusher');
            const hy = e.mesh.position.y, p = characterController.position;
            let f = null;
            if (what === 'unseen') {
                f = __bot(1, p.x + (sp[0] - p.x) * 5 / 12, p.z + (sp[1] - p.z) * 5 / 12, 'rusher');
            }
            const fy = f ? f.mesh.position.y : 0, fp = f ? [f.mesh.position.x, f.mesh.position.z] : null;
            const hold = () => {
                e.mesh.position.set(sp[0], hy, sp[1]); e.poseDirty = true; syncEnemyBroadphase(e);
                if (f) { f.mesh.position.set(fp[0], fy, fp[1]); f.poseDirty = true; syncEnemyBroadphase(f); }
            };
            let k = 0;
            while (k < 600 && !(U._w[0] && U._w[0].on)) { hold(); tick(); k++; }
            const r = { started: !!(U._w[0] && U._w[0].on), at: k }, tStart = gameNow();
            try {
                if (what === 'reset') {
                    gameTime = gameClock + 8.3;
                    gameClock = gameTime;
                    tacticalDirector.updateBotAbilities(0, gameNow());
                    r.on = U._w[0].on;
                    // then the ticks go on: the windup leads V2.2's cast, released on the cast tick
                    let c = 0;
                    while (c < 60 && !U._stats.log.some((q) => q[0] === 'cast' && q[3] >= tStart)) { hold(); tick(); c++; }
                    r.cast = U._stats.log.filter((q) => q[0] === 'cast').pop();
                    r.cancels = U._stats.log.filter((q) => q[0] === 'cancel' && q[1] === 0 && q[3] >= tStart).map((q) => q[2]);
                } else if (what === 'unseen') {
                    e.blindedUntil = gameNow() + 1500;
                    hold(); tick();
                    r.on = U._w[0].on;
                    r.last = last();
                    r.stepped = U._stepAt === gameNow() && U._w[0].seenAt < U._stepAt;   // the second bot was stepped on it
                } else {
                    if (what === 'botAI') game.botAbilityAI = false;
                    else if (what === 'idoff') __idSet('off');
                    else if (what === 'blind') e.blindedUntil = gameNow() + 1500;
                    else if (what === 'mode') game.userSettings.botUtility = 'agent';
                    tacticalDirector.updateBotAbilities(0, gameNow());
                    r.on = U._w[0].on;
                    r.last = last();
                    if (what === 'mode') {
                        // back to classic, ticks on to the cast: no new windup on the same prediction, the release only
                        game.userSettings.botUtility = 'classic';
                        const n0 = U._stats.windups;
                        let c = 0;
                        while (c < 60 && !U._stats.log.some((q) => q[0] === 'cast' && q[3] >= r.last[3])) { hold(); tick(); c++; }
                        r.cast = U._stats.log.filter((q) => q[0] === 'cast').pop();
                        r.rewound = U._stats.windups - n0;
                    }
                }
            } finally {
                game.botAbilityAI = true; __idSet('on'); game.userSettings.botUtility = 'classic';
                e.blindedUntil = 0;
            }
            out[what] = r;
        }
        return out;
    }, t0);
};

// V2.3 (M2): agent mode (botUtility 'agent', design 10). The scenarios marked "both builds" run in V2.2 too, where the
// setting does not exist, so there they play V2.2's casts: an agent run must equal them up to and including the first
// decision tick (the timer it writes, the gap stamp, the Math.random draws so far and the bots), and after it agent mode
// changes play by design.
const AGENT_HELPERS = () => {
    const V = () => typeof V23 !== 'undefined';
    // the mode: a plain settings write (BOTUTIL reads game.userSettings.botUtility; V2.2 has no reader)
    window.__mode = (m) => { game.userSettings.botUtility = m; };
    // V2.3 only: an agent's bot.verbs as the roster gives them (EP-A's verbsOf gives kayo flashPeek); until that lands the
    // test supplies the verb through the same V23.core.resolve BOTUTIL reads (a look that already has it is untouched)
    window.__withVerbs = (map, fn) => {
        if (!V()) return fn();
        const real = V23.core.resolve, made = {};
        V23.core.resolve = function (id) {
            const L = real.call(this, id);
            if (!L || !map[id] || (L.bot && Array.isArray(L.bot.verbs) && map[id].every((v) => L.bot.verbs.indexOf(v) >= 0))) return L;
            if (!made[id]) made[id] = Object.assign({}, L, { bot: Object.assign({}, L.bot, { verbs: map[id] }) });
            return made[id];
        };
        try { return fn(); } finally { V23.core.resolve = real; }
    };
    // An occluded spot d1-d2 m from you (a bot fits, no wall line to your eye) whose route to you turns a corner c1-c2 m
    // (default 3-10) from it, the corner in your sight (anyCorner: in your sight or not), the route at least minN points
    // long (default 2): the first such one over 32 directions a metre (the same in both builds)
    window.__cornerSpot = (d1, d2, c1, c2, anyCorner, minN) => {
        const p = characterController.position, eye = new THREE.Vector3(p.x, p.y - 0.2, p.z), tmp = [];
        for (let d = d1; d <= d2; d += 1) for (let k = 0; k < 32; k++) {
            const a = k * Math.PI / 16;
            const v = new THREE.Vector3(p.x + Math.sin(a) * d, 0, p.z - Math.cos(a) * d), w = v.clone();
            resolveEnemyMapCollision(w, 0.75);
            if (w.distanceTo(v) > 1e-6) continue;
            const t = new THREE.Vector3(v.x, 1.38, v.z);
            if (agentSystem.hasWallLineOfSight(eye, t, eye.distanceTo(t))) continue;
            const n = navGrid._plan(v.x, v.z, p.x, p.z, tmp);
            if (n < (minN || 2)) continue;
            const c = tmp[0], dc = Math.hypot(c.x - v.x, c.z - v.z);
            if (dc < (c1 || 3) || dc > (c2 || 10)) continue;
            const ct = new THREE.Vector3(c.x, 1.65, c.z);
            if (!anyCorner && !agentSystem.hasWallLineOfSight(eye, ct, eye.distanceTo(ct))) continue;
            return [v.x, v.z, d, k, c.x, c.z, n];
        }
        return null;
    };
    // A cover piece 10-24 m from you, hidden from you, with a peek spot (enemyTactics' own tests)
    window.__coverSpot = () => {
        const T = enemyTactics, p = characterController.position;
        for (let i = 0; i < T.covers.length; i++) {
            const c = T.covers[i], d = Math.hypot(c.x - p.x, c.z - p.z);
            if (d < 10 || d > 24 || T.owner.has(i)) continue;
            if (!T._hidden(c.x, c.z, p, 1)) continue;
            const pk = T._pickPeek({ coverIdx: i }, p, 1);
            if (pk) return [i, c.x, c.z, pk.x, pk.z, d];
        }
        return null;
    };
    // V2.3 only: a cover piece and two spots for you on one line from it, dNear and dFar m away (both inside the sniper's
    // 28 m engage range, so it is stepped), each hidden from the cover and each giving it a peek spot: the first such over
    // the covers and 32 directions
    window.__farCover = (dNear, dFar) => {
        const T = enemyTactics, cc = characterController, y = cc.position.y;
        const free = (x, z) => { const v = new THREE.Vector3(x, 0, z), w = v.clone(); resolveEnemyMapCollision(w, 0.75); return w.distanceTo(v) < 1e-6 && Math.abs(x) < 46 && Math.abs(z) < 46; };
        for (let i = 0; i < T.covers.length; i++) {
            const c = T.covers[i];
            if (T.owner.has(i)) continue;
            for (let k = 0; k < 32; k++) {
                const a = k * Math.PI / 16, ok = [];
                for (const d of [dNear, dFar]) {
                    const x = c.x + Math.sin(a) * d, z = c.z - Math.cos(a) * d, p = new THREE.Vector3(x, y, z);
                    if (!free(x, z) || !T._hidden(c.x, c.z, p, 1) || !T._pickPeek({ coverIdx: i }, p, 1)) break;
                    ok.push([x, z]);
                }
                if (ok.length === 2) return { cover: i, near: ok[0], far: ok[1] };
            }
        }
        return null;
    };
    // V2.3 only: the cover `i` as __coverSpot gives one, for you where you stand
    window.__coverOf = (i) => {
        const T = enemyTactics, p = characterController.position, c = T.covers[i], pk = T._pickPeek({ coverIdx: i }, p, 1);
        return pk ? [i, c.x, c.z, pk.x, pk.z, Math.hypot(c.x - p.x, c.z - p.z)] : null;
    };
    // Per tick: [k, x, z, dashUntil - T0, aiState, botCast kind, navIdx, navLen, waypoint x, z, hasSight, peekX, peekZ]
    const row = (k, e, T0) => {
        const p = e.mesh.position, c = e.navPts && e.navLen ? e.navPts[Math.min(e.navIdx, e.navLen - 1)] : null;
        return [k, p.x, p.z, (e.dashUntil || 0) - T0, e.aiState || '', e.botCast ? e.botCast.kind : '', e.navIdx || 0, e.navLen || 0,
            c ? c.x : 0, c ? c.z : 0, e.hasSight ? 1 : 0, e.peekX || 0, e.peekZ || 0];
    };
    // The Math.random draws tryCastBotAbility makes on each decision tick ([slot, draws]); restore() puts it back
    const decisions = (draws) => {
        const real = tacticalDirector.tryCastBotAbility, d = [];
        tacticalDirector.tryCastBotAbility = function (en) {
            const d0 = draws(), a = en.nextAbilityAt;
            const out = real.apply(this, arguments);
            if (a && en.nextAbilityAt !== a) d.push([en.slot, draws() - d0]);
            return out;
        };
        d.restore = () => { tacticalDirector.tryCastBotAbility = real; };
        return d;
    };
    const live = (T0) => tacticalDirector.botHazardsPool.map((h, i) => (h.inUse ? [i, h.type, h.x, h.z, h.startTime - T0, h.detonateAt - T0, h.endTime - T0, h.detonated ? 1 : 0, h.group.visible ? 1 : 0, h.agent ? 1 : 0] : null)).filter(Boolean);
    const agentLog = () => (V() ? V23.util._stats.log.slice() : []);

    // AR (both builds): an occluded rusher walks its route to you and decides its cast 0.6 s in; 4 s. id 'off': V2.3's
    // Agent Identity off for the run
    window.__agentRusher = (t0, mode, id) => __det((tick, T0, draws) => {
        __setup(4);
        const sp = __cornerSpot(10, 18);
        if (!sp) return { none: true };
        __mode(mode);
        if (V() && id === 'off') __idSet('off');
        const e = __bot(0, sp[0], sp[1], 'rusher');
        e.nextAbilityAt = gameNow() + 600; e.repositionAt = Infinity; e.nextFlankAt = Infinity;
        const hy = e.mesh.position.y, t1 = e.nextAbilityAt;
        const r = __rec(T0), s = __spy(), ticks = [], hz = [], dIn = decisions(draws);
        // abilityLook.botDash's calls [k, start x, z, end x, y, z, now - T0, Math.random not the run's stream (quiet)]
        const dash = [], realDash = abilityLook.botDash, runRandom = Math.random;
        abilityLook.botDash = function (en, sx, sz, now) { const p = en.mesh.position; dash.push([s.k, sx, sz, p.x, p.y, p.z, now - T0, Math.random !== runRandom]); return realDash.apply(this, arguments); };
        try {
            for (let k = 0; k < 4 * 60; k++) {
                s.k = k;
                // held on its spot (out of your sight) until its decision, then free
                if (e.nextAbilityAt === t1) { e.mesh.position.set(sp[0], hy, sp[1]); e.poseDirty = true; syncEnemyBroadphase(e); }
                tick();
                r.sample(k); if (s.orb) s.orb(k);
                ticks.push(row(k, e, T0));
                hz.push(live(T0));
            }
        } finally { abilityLook.botDash = realDash; dIn.restore(); s.restore(); __mode('classic'); if (V()) __idSet('on'); }
        return __out(r, s, draws, { spot: sp, ticks, hz, dIn: dIn.slice(), dash, log: agentLog(), you: [characterController.position.x, characterController.position.z] });
    }, t0);

    // AS (both builds): a standard bot (omen: smokeChoke) decides its smoke 0.4 s in. 'corner': out of your sight, its
    // route's corner 5-10 m away, held on its spot until its decision, then free (4 s); 'open': held 12 m away in your
    // sight and hurt (7 s, the smoke's whole life), with the shots that reach you and its sight each tick. 'near' (V2.3
    // only): out of your sight 6-18 m away, its route's first corner under 2.5 m away (0.3-2.4; in your sight or not) and
    // another corner after it, held on its spot for the run (4 s)
    window.__agentSmoke = (t0, mode, where, id) => __det((tick, T0, draws, next) => {
        __setup(4);
        const sp = where === 'corner' ? __cornerSpot(8, 16, 5, 10) : (where === 'near' ? __cornerSpot(6, 18, 0.3, 2.4, true, 3) : __spot(12));
        if (!sp) return { none: true };
        __mode(mode);
        if (V() && id === 'off') __idSet('off');
        const e = __bot(3, sp[0], sp[1], 'standard');
        e.agentId = 'omen';
        e.nextAbilityAt = gameNow() + 400; e.repositionAt = Infinity; e.nextFlankAt = Infinity;
        if (where === 'open') e.health = e.maxHealth - 10;
        const hy = e.mesh.position.y, t1 = e.nextAbilityAt;
        const r = __rec(T0), s = __spy(), ticks = [], hz = [], dIn = decisions(draws), shots = [], sight = [];
        let expect = null, both = null, alpha = null;
        const realTake = window.takeDamage;
        window.takeDamage = function (amount, pos, source) { if (source && source.enemy === e) shots.push(r.k); return realTake.apply(this, arguments); };
        try {
            for (let k = 0; k < (where === 'open' ? 7 : 4) * 60; k++) {
                s.k = k; r.k = k;
                if (where !== 'corner' || e.nextAbilityAt === t1) { e.mesh.position.set(sp[0], hy, sp[1]); e.poseDirty = true; syncEnemyBroadphase(e); }
                // the choke the release on the next tick must pick: the first waypoint 2.5-20 m away of the route from where
                // the bot stands now to you, planned here on its own (V2.3 only); with the waypoint's index on the route and
                // the first waypoint's distance
                if (V() && e.botCast && next() >= e.botCast.releaseAt) {
                    const p = e.mesh.position, c = characterController.position, way = [];
                    const n = navGrid._plan(p.x, p.z, c.x, c.z, way);
                    let at = -1;
                    expect = null;
                    for (let j = 0; j < n - 1; j++) { const d = Math.hypot(way[j].x - p.x, way[j].z - p.z); if (d > 20) break; if (d >= 2.5) { expect = [way[j].x, way[j].z]; at = j; break; } }
                    expect = [k, expect, n, at, n ? Math.hypot(way[0].x - p.x, way[0].z - p.z) : -1];   // (this iteration's tick releases it)
                }
                tick();
                r.sample(k); if (s.orb) s.orb(k);
                ticks.push(row(k, e, T0));
                hz.push(live(T0));
                sight.push(e.hasSight ? 1 : 0);
                const sm = tacticalDirector.botHazardsPool.find((h) => h.inUse && h.type === 'smoke');
                if (sm && alpha === null) alpha = sm.orbMat.opacity;
                // both ways, half way through the smoke's life: your eye to the bot's and back
                if (where === 'open' && k === 180) {
                    const a = new THREE.Vector3(characterController.position.x, characterController.position.y - 0.18, characterController.position.z);
                    const b = new THREE.Vector3(e.mesh.position.x, e.mesh.position.y + 1.38, e.mesh.position.z);
                    both = [agentSystem.isBlockedBySmoke(a, b), agentSystem.isBlockedBySmoke(b, a)];
                }
            }
        } finally { window.takeDamage = realTake; dIn.restore(); s.restore(); __mode('classic'); if (V()) __idSet('on'); }
        return __out(r, s, draws, { spot: sp, ticks, hz, dIn: dIn.slice(), shots, sight, expect, both, alpha, log: agentLog(), you: [characterController.position.x, characterController.position.z, characterController.position.y] });
    }, t0);

    // AZ (both builds): an armored bot (sage: slowEntry) held 10 m away decides 0.2 s in. Once its zone arms you stand
    // just outside it (20 ticks), in its middle (20), outside again (30); then its next cast is forced (timers ready)
    window.__agentSlow = (t0, mode, id) => __det((tick, T0, draws) => {
        __setup(4);
        const sp = __spot(10);
        __mode(mode);
        if (V() && id === 'off') __idSet('off');
        const e = __bot(2, sp[0], sp[1], 'armored');
        e.agentId = 'sage';
        e.nextAbilityAt = gameNow() + 200; e.repositionAt = Infinity; e.nextFlankAt = Infinity;
        const hy = e.mesh.position.y, cc = characterController, home = [cc.position.x, cc.position.z];
        const r = __rec(T0), s = __spy(), ticks = [], hz = [], dIn = decisions(draws), mult = [];
        let zone = null, armedAt = -1, forced = -1;
        // the cast sounds a zone plays ([k, V2.2 sound]): the mortar's mollyCast, the slow field's slowZone, the sonar ping
        const sounds = [], realSfx = {};
        for (const n of ['mollyCast', 'slowZone', 'sovaSonarPing']) { realSfx[n] = soundFX[n]; soundFX[n] = function () { sounds.push([s.k, n]); return realSfx[n].apply(this, arguments); }; }
        try {
            for (let k = 0; k < 6 * 60; k++) {
                s.k = k;
                if (zone && armedAt >= 0) {
                    const j = k - armedAt, out = zone.radius + 0.6;
                    const at = (j < 20 || (j >= 40 && j < 70)) ? [zone.x + out, zone.z] : (j < 40 ? [zone.x, zone.z] : home);
                    cc.position.x = at[0]; cc.position.z = at[1];
                    if (j === 70) { forced = k; e.nextAbilityAt = gameNow() + 50; tacticalDirector.lastBotAbilityCastAt = -1e9; }
                }
                e.mesh.position.set(sp[0], hy, sp[1]); e.poseDirty = true; syncEnemyBroadphase(e);
                tick();
                r.sample(k); if (s.orb) s.orb(k);
                ticks.push(row(k, e, T0));
                hz.push(live(T0));
                if (!zone) zone = tacticalDirector.botHazardsPool.find((h) => h.inUse && h.startTime >= T0) || null;
                if (zone && armedAt < 0 && zone.detonated) armedAt = k + 1;
                mult.push([k, V() ? V23.util.playerSpeedMult(gameNow()) : 1, (game.botSlowUntil || 0) - T0, cc.position.x, cc.position.z]);
            }
        } finally { for (const n in realSfx) soundFX[n] = realSfx[n]; dIn.restore(); s.restore(); __mode('classic'); if (V()) __idSet('on'); cc.position.x = home[0]; cc.position.z = home[1]; }
        return __out(r, s, draws, { spot: sp, ticks, hz, dIn: dIn.slice(), mult, armedAt, forced, sounds, log: agentLog(), zone: zone ? [zone.x, zone.z, zone.radius] : null });
    }, t0);

    // AP (V2.3 only): a sniper of agent `id` in cover with its utility ready: the tactics step picks a peek on the first
    // tick; 3 s. verbs: the bot.verbs the test gives (kayo: flashPeek). at: {cover, you: [x, z]} (__farCover's) puts you
    // there and uses that cover (else __coverSpot's)
    window.__agentPeek = (t0, id, verbs, at) => __det((tick, T0, draws) => {
        __setup(4);
        __mode('agent');
        if (at) {
            const cc = characterController;
            cc.position.x = at.you[0]; cc.position.z = at.you[1]; cc.prevSimPosition.copy(cc.position); camera.position.copy(cc.position);
        }
        const cv = at ? __coverOf(at.cover) : __coverSpot();
        if (!cv) return { none: true };
        const e = __bot(1, cv[1], cv[2], 'sniper');
        e.agentId = id;
        e.coverIdx = cv[0]; enemyTactics.owner.set(cv[0], e);
        e.aiState = 'cover'; e.aiUntil = 0; e.peeks = 0; e.repositionAt = Infinity; e.nextFlankAt = Infinity;
        e.nextAbilityAt = 1;
        const r = __rec(T0), s = __spy(), ticks = [], hz = [];
        const st0 = Object.assign({}, V23.util._stats);
        try {
            __withVerbs(verbs || {}, () => {
                for (let k = 0; k < 3 * 60; k++) {
                    s.k = k;
                    tick();
                    r.sample(k); if (s.orb) s.orb(k);
                    ticks.push(row(k, e, T0));
                    hz.push(live(T0));
                }
            });
        } finally { s.restore(); __mode('classic'); }
        const st = V23.util._stats;
        return __out(r, s, draws, { cover: cv, ticks, hz, log: agentLog(), timer: (e.nextAbilityAt || 0) - T0, peekFlashes: st.peekFlashes - st0.peekFlashes, holds: st.peekHolds - st0.peekHolds });
    }, t0);

    // AC (V2.3 only): an agent cast cut mid-windup, the tick after its decision: 'f5' Bot Ability AI off (F5), 'death' the
    // bot is hit, 'mode' the setting back to classic, 'blind' a blind, 'respawn' activateEnemy on its slot, 'zone' F5 on
    // an armored bot's held slow zone. The bot is held in your sight; 1.5 s
    window.__agentCut = (t0, what) => __det((tick, T0) => {
        __setup(4);
        __mode('agent');
        const armored = what === 'zone', slot = armored ? 2 : 0;
        const sp = __spot(armored ? 10 : 12);
        const e = __bot(slot, sp[0], sp[1], armored ? 'armored' : 'rusher');
        if (armored) e.agentId = 'sage';
        e.nextAbilityAt = gameNow() + 200;
        const hy = e.mesh.position.y, out = { at: -1, cast: null, zone: -1, after: [] };
        const key = () => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'F5', key: 'F5', bubbles: true }));
        const s = __spy();
        try {
            for (let k = 0; k < 90; k++) {
                s.k = k;
                if (out.at >= 0 && k === out.at + 1) {
                    if (what === 'f5' || what === 'zone') key();
                    else if (what === 'death') e.hit = true;
                    else if (what === 'mode') __mode('classic');
                    else if (what === 'blind') e.blindedUntil = gameNow() + 1500;
                    else if (what === 'respawn') __bot(slot, sp[0], sp[1], 'rusher');
                }
                if (!e.hit) { e.mesh.position.set(sp[0], hy, sp[1]); e.poseDirty = true; syncEnemyBroadphase(e); }
                tick();
                if (out.at < 0 && e.botCast) {
                    out.at = k;
                    out.cast = [e.botCast.kind, e.botCast.t0 - T0, e.botCast.releaseAt - T0];
                    out.zone = live(T0).filter((h) => h[4] >= 0).length;   // (entries this run took by the decision tick: none, a zone included)
                }
                if (out.at >= 0) out.after.push([k, e.botCast ? 1 : 0, live(T0).filter((h) => h[4] >= 0).length]);
            }
        } finally { s.restore(); if (!game.botAbilityAI) key(); __mode('classic'); e.blindedUntil = 0; }
        out.log = V23.util._stats.log.filter((q) => q[1] === slot && q[3] >= T0);
        out.W = s.W; out.C = s.C; out.ai = game.botAbilityAI;
        return out;
    }, t0);

    // The Math.random calls made while a V23.util function (or a BOTUTIL helper on tacticalDirector) is on the stack
    // (design 2.7: none), over fn
    window.__v23draws = (fn) => {
        const U = V23.util, names = Object.keys(U).filter((k) => typeof U[k] === 'function'), T = tacticalDirector;
        const tnames = Object.keys(T).filter((k) => /^botUtil/.test(k) && typeof T[k] === 'function');
        let depth = 0, bad = 0;
        const wrap = (o, k) => { const f = o[k]; o[k] = function () { depth++; try { return f.apply(this, arguments); } finally { depth--; } }; return () => { o[k] = f; }; };
        const undo = names.map((k) => wrap(U, k)).concat(tnames.map((k) => wrap(T, k)));
        const real = Math.random;
        Math.random = function () { if (depth > 0) bad++; return real.apply(this, arguments); };
        try { fn(); } finally { Math.random = real; undo.forEach((u) => u()); }
        return bad;
    };

    // AM (V2.3 only): four bots of the four archetypes (rusher, kayo with flashPeek, sage, omen) free for 60 s in agent mode,
    // the sniper and the rifler hurt (as scenario B). id 'off': Agent Identity off (the play must not change)
    window.__agentMixed = (t0, id) => __det((tick, T0, draws) => {
        __setup(4);
        __mode('agent');
        if (id === 'off') __idSet('off');
        const arch = ['rusher', 'sniper', 'armored', 'standard'], d = [11, 15, 13, 10], ids = [null, 'kayo', 'sage', 'omen'];
        for (let i = 0; i < 4; i++) {
            const sp = __spot(d[i]);
            const e = __bot(i, sp[0] + (i - 1.5) * 1.2, sp[1], arch[i]);
            if (ids[i]) e.agentId = ids[i];
            if (arch[i] === 'sniper' || arch[i] === 'standard') e.health = e.maxHealth - 10;
        }
        const r = __rec(T0), s = __spy(), dIn = decisions(draws);
        const st0 = Object.assign({}, V23.util._stats);
        let v23 = -1;
        try {
            __withVerbs({ kayo: ['flashPeek'] }, () => {
                v23 = __v23draws(() => {
                    for (let k = 0; k < 60 * 60; k++) {
                        s.k = k;
                        tick();
                        r.sample(k); if (s.orb) s.orb(k);
                    }
                });
            });
        } finally { dIn.restore(); s.restore(); __mode('classic'); __idSet('on'); }
        const st = V23.util._stats, delta = {};
        for (const k of ['agent', 'agentReleased', 'agentCancelled', 'agentLost', 'corners', 'chokes', 'pushes', 'peekFlashes', 'slows']) delta[k] = st[k] - st0[k];
        return __out(r, s, draws, { dIn: dIn.slice(), delta, v23, log: agentLog() });
    }, t0);
};

// The parts of a trace both builds must give exactly
const GAMEPLAY = ['casts', 'pops', 'timers', 'gaps', 'bots', 'draws'];
const SCENARIOS = [
    ['rusher', (t0) => __scenRusher(t0), 6e6],
    ['mixed', (t0) => __scenMixed(t0), 7e6],
    ['away', (t0) => __scenSwitch(t0, 'away'), 8e6],
    ['off', (t0) => __scenSwitch(t0, 'off'), 9e6],
    ['f5', (t0) => __scenSwitch(t0, 'f5'), 10e6],
    ['rusherOff', (t0) => __scenRusher(t0, 'off'), 13e6],
    ['idoff', (t0) => __scenSwitch(t0, 'idoff'), 14e6],
    ['idcast', (t0) => __scenSwitch(t0, 'idcast'), 15e6],
    ['death', (t0) => __scenSwitch(t0, 'death'), 16e6],
    ['respawn', (t0) => __scenSwitch(t0, 'respawn'), 17e6],
    ['blind', (t0) => __scenSwitch(t0, 'blind'), 18e6],
    ['far', (t0) => __scenSwitch(t0, 'far'), 19e6],
    ['offAgent', (t0) => __scenSwitch(t0, 'offAgent'), 19.5e6]
];
// V2.3 (M2): agent-mode scenarios run in both builds (V2.2: its classic casts), after the scenarios above: equal up to
// and including the first decision tick
const AGENT_BOTH = [
    ['agentRusher', (t0) => __agentRusher(t0, 'agent'), 23e6],
    ['agentSmoke', (t0) => __agentSmoke(t0, 'agent', 'corner'), 24e6],
    ['agentSmokeOpen', (t0) => __agentSmoke(t0, 'agent', 'open'), 25e6],
    ['agentSlow', (t0) => __agentSlow(t0, 'agent'), 26e6]
];

// The V2.3 page, booted once for the file (design 17.1); the second test goes on in it. boot() closes the page before,
// so the V2.2 reference is booted first
let V23PAGE = null;
async function bootBuild(file) {
    const b = await boot(file ? { quality: 'low', file } : { quality: 'low' });
    await b.evaluate(HELPERS);
    await b.evaluate(AGENT_HELPERS);
    if (!file) V23PAGE = b;
    return b;
}
async function v23Page() { return V23PAGE || bootBuild(null); }

async function runAll(file) {
    const b = await bootBuild(file);
    const { evaluate, errors, page, frames } = b;
    const out = { errors };
    // V2.3 (memory): the hazard pool as booted, before any scenario (V2.3 builds V2.2's 6; agent mode builds the rest)
    out.bootPool = await evaluate(() => tacticalDirector.botHazardsPool.length);
    for (const [name, fn, t0] of SCENARIOS) out[name] = await evaluate(`(${fn.toString()})(${t0})`);
    out.steal = await evaluate(() => __scenSteal(20e6));
    for (const [name, fn, t0] of AGENT_BOTH) out[name] = await evaluate(`(${fn.toString()})(${t0})`);
    if (!file) out.frame = await evaluate(() => __scenFrame(21e6));
    // then real frames: the game draws on from where the runs left it
    await frames(20);
    out.programs = await programState(page);
    return { out, evaluate, page, errors };
}

// The windups of one bot slot in a spy log: [{start, end, how ('cast' | 'cancel'), code, ts}]
function windups(W, slot) {
    const list = [];
    let cur = null;
    for (const [k, s, code, t] of W) {
        if (s !== slot) continue;
        if (code > 0 && t === 0 && !cur) { cur = { start: k, code, ts: [] }; continue; }
        if (!cur) { if (code > 0 && t === 1) list.push({ start: k, end: k, how: 'cast', code, ts: [] }); continue; }
        if (code > 0 && t > 0 && t < 1) { cur.ts.push(t); continue; }
        if (code > 0 && t === 1) { cur.end = k; cur.how = 'cast'; cur.code = code; list.push(cur); cur = null; continue; }
        if (code === 0) { cur.end = k; cur.how = 'cancel'; list.push(cur); cur = null; }
    }
    if (cur) { cur.end = -1; cur.how = 'open'; list.push(cur); }
    return list;
}

let V22OUT = null, V23OUT = null;

test('classic: the same casts, hazards, pool entries, timers, gaps and Math.random draws as V2.2, with windups, releases and orb flights on top', { timeout: 900000 }, async () => {
    const a = await runAll(V22);
    V22OUT = a.out;
    const b = await runAll(null);
    const v23 = b.out;
    V23OUT = v23;
    assert.deepEqual(a.out.errors, []);
    assert.deepEqual(v23.errors, []);
    assert.equal(v23.programs[0], v23.programs[1], 'no shader program past the warm-up watermark');
    assert.equal(v23.programs[2], 0, 'no first-use stall');
    const settings = await b.evaluate(() => [game.userSettings.agentIdentity, game.userSettings.botUtility, tacticalDirector.botHazardsPool.length, V23.util.poolLimit()]);
    // V2.3 (memory): 6 entries from boot (V2.2's, all classic uses); the steal scenario's agent-mode cast built entries 6-9
    assert.deepEqual([V22OUT.bootPool, v23.bootPool], [6, 6], 'V2.2 and V2.3 boot with 6 pool entries');
    assert.deepEqual(settings, ['on', 'classic', 10, 6], 'identity on and classic by default; 10 pool entries once agent mode took one, 6 used');
    // the reference run really is V2.2 (no V23, 6 entries, nothing sent out)
    assert.deepEqual([V22OUT.steal.build, V22OUT.steal.size, V22OUT.rusher.W.length], ['undefined', 6, 0]);
    // the pool full: classic takes entry 0 back, exactly as V2.2 does; 'agent' reaches entry 6
    assert.deepEqual(V22OUT.steal.got, [0]);
    assert.deepEqual(v23.steal.got, [0, 6, 0], 'pool full: classic steals entry 0 as V2.2 does; agent mode takes entry 6');
    assert.equal(v23.steal.draws, V22OUT.steal.draws, 'the same draws for the classic steal');
    // every pose call and cue (start, progress, end, release, arming) came inside V23.seeded
    for (const [name] of SCENARIOS) {
        const y = v23[name];
        assert.deepEqual(y.W.filter((w) => w[5] !== 1), [], `${name}: every V23.bots.windup call inside V23.seeded`);
        assert.deepEqual(y.C.filter((c) => c[3] !== 1), [], `${name}: every V23.audio.botCue call inside V23.seeded`);
    }
    for (const [name] of SCENARIOS) {
        const x = V22OUT[name], y = v23[name];
        for (const k of GAMEPLAY) assert.deepEqual(y[k], x[k], `${name}: ${k} equal to V2.2`);
        console.log(`# ${name}: ${y.casts.length} hazard casts, ${y.timers.length} timer writes, ${y.pops.length} pops, ${y.draws} Math.random draws; V2.3 windups ${y.W.filter((w) => w[2] > 0 && w[3] === 0).length}, cues ${y.C.length}`);
    }

    // A: every flash had a windup of at least 250 ms (and at most 350 + a tick), the throw (code 7) on the cast tick, the
    // cue at the start and on the cast, and the orb from the hand to V2.2's point within 220 ms
    const A = v23.rusher;
    assert.ok(A.casts.length >= 4, `the rusher cast ${A.casts.length} times in 40 s`);
    assert.ok(A.casts.every((c) => c[2] === 'flash' && c[1] < 6), 'flashes, from V2.2\'s first 6 entries');
    const wa = windups(A.W, A.slot);
    assert.equal(wa.length, A.casts.length, 'one windup per cast');
    for (let i = 0; i < A.casts.length; i++) {
        const c = A.casts[i], w = wa[i];
        assert.equal(w.how, 'cast', `cast ${i} released a windup`);
        assert.equal(w.end, c[0], `cast ${i}: the release is on the cast tick`);
        assert.equal(w.code, 7, 'the throw');
        const lead = (w.end - w.start) * TICK;
        assert.ok(lead >= 250 && lead <= 350 + TICK, `cast ${i}: windup ${lead.toFixed(1)} ms before it`);
        for (let j = 1; j < w.ts.length; j++) assert.ok(w.ts[j] >= w.ts[j - 1] && w.ts[j] <= 0.95, 'the windup progress rises to at most 0.95');
        assert.ok(A.C.some((q) => q[0] === w.start && q[2] === 'windup.flash'), 'the warning cue at the windup');
        assert.ok(A.C.some((q) => q[0] === c[0] && q[2] === 'cast.flash'), 'the cast cue');
        // the orb: at the hand on the cast tick, V2.2's point (offset exactly 0) at the first tick 220 ms on, closer each tick
        const fl = A.orbs.filter((o) => o[1] === c[1] && o[0] >= c[0] && o[0] <= c[0] + 16);
        const first = fl[0];
        assert.equal(first[0], c[0], 'the orb is out on the cast tick');
        const off0 = Math.hypot(first[2], first[4]);
        assert.ok(off0 > 1, `it starts ${off0.toFixed(2)} m from V2.2's point`);
        const hx = c[10] + first[2], hz = c[11] + first[4];
        assert.ok(c[4] + first[3] > 0.9 && c[4] + first[3] < 1.6, `it starts at hand height (${(c[4] + first[3]).toFixed(2)} m)`);
        assert.ok(Math.hypot(hx - A.spot[0], hz - A.spot[1]) < 2.3, 'beside the bot (its dash moves it at most 1.7 m, the hand is 0.45 m out)');
        const land = Math.ceil(220 / TICK - 1e-9);
        for (const o of fl) {
            const age = (o[0] - c[0]) * TICK;
            if (age >= 220) assert.deepEqual([o[2], o[3], o[4]], [0, 0, 0], `on V2.2's point at ${age.toFixed(0)} ms`);
        }
        const before = fl.filter((o) => o[0] - c[0] < land).map((o) => Math.hypot(o[2], o[4]));
        for (let j = 1; j < before.length; j++) assert.ok(before[j] < before[j - 1], 'closer every tick');
        assert.ok(before[before.length - 1] > 0, 'still flying just before 220 ms');
    }

    // B: every windup ends in a release or a cancel within 650 ms (+ a tick); the 2600 ms gap and each archetype's
    // cooldown hold; no pool entry past V2.2's 6
    const B = v23.mixed;
    assert.ok(B.timers.filter((t) => t[2]).length >= 6, `${B.timers.length} casts in the mixed run`);
    for (let i = 1; i < B.gaps.length; i++) assert.ok(B.gaps[i] - B.gaps[i - 1] >= 2600 - 1e-6, `the global gap holds (${(B.gaps[i] - B.gaps[i - 1]).toFixed(0)} ms)`);
    const minCd = { rusher: 7800, sniper: 7500, armored: 9200, standard: 9600 }, archOf = ['rusher', 'sniper', 'armored', 'standard'];
    for (let s = 0; s < 4; s++) {
        const ts = B.timers.filter((t) => t[1] === s && t[2]);
        let last = null;
        for (const t of ts) { const at = t[0] * TICK; if (last !== null) assert.ok(at - last >= minCd[archOf[s]] - TICK, `${archOf[s]} cooldown (${(at - last).toFixed(0)} ms)`); last = at; }
    }
    assert.ok(B.casts.every((c) => c[1] < 6), 'classic never takes an entry past V2.2\'s 6');
    let led = 0, all = 0;
    for (let s = 0; s < 4; s++) {
        for (const w of windups(B.W, s)) {
            if (w.how === 'open') { assert.ok((60 * 60 - w.start) * TICK < 650 + TICK, 'only a windup in its last 650 ms is still open'); continue; }
            const len = (w.end - w.start) * TICK;
            assert.ok(len <= 650 + TICK, `slot ${s}: a windup lasted ${len.toFixed(0)} ms`);
            if (w.how === 'cast') { all++; if (len >= 250) led++; }
        }
    }
    console.log(`# mixed: ${led} of ${all} casts had a windup of 250 ms or more (the rest came as the bot entered range)`);
    assert.ok(all >= 6 && led >= all - 2, `windups lead casts in free play too (${led} of ${all})`);
    // each mortar arming (its pop) plays the armored bot's warning sting on that tick, and nothing else does
    const mortarPops = B.pops.filter((q) => q[2] === 'mortar');
    assert.ok(mortarPops.length >= 2, `${mortarPops.length} mortars armed`);
    const arms = B.C.filter((q) => q[2] === 'arm.mortar');
    assert.deepEqual(arms.map((q) => [q[0], q[1]]), mortarPops.map((q) => [q[0], 2]), 'the arming sting on each mortar\'s arming tick, from its caster');

    // C: in range at the windup, out of range at the cast time: no cast, the windup cancelled 650 ms after it
    // started, no restart on the same prediction; back in range, it casts at once (V2.2) with only the release
    const C = v23.away;
    const wc = windups(C.W, 0);
    assert.ok(wc.length >= 2, 'a cancelled windup, then the cast');
    assert.equal(wc[0].how, 'cancel', 'the first windup is cancelled');
    const clen = (wc[0].end - wc[0].start) * TICK;
    assert.ok(clen >= 650 && clen < 650 + TICK, `cancelled ${clen.toFixed(0)} ms after it started`);
    assert.ok(!C.casts.some((c) => c[0] < C.at + 90), 'no cast while 5 m away');
    assert.equal(wc[1].how, 'cast', 'then the cast');
    assert.equal(wc[1].start, wc[1].end, 'back in range, it casts at once (no windup to lead it)');
    assert.equal(wc[1].end, C.at + 90, 'on the tick it is back in range');

    // D: Bot Ability AI off: no casts, no windups, no cues
    const D = v23.off;
    assert.deepEqual([D.casts.length, D.timers.length, D.W.length, D.C.length], [0, 0, 0, 0], 'Bot Ability AI off: no casts, no timers, no windups, no cues');

    // E: F5 mid-windup ends it on the next tick, no cast while off; F5 again and the cast comes at once
    const E = v23.f5;
    const we = windups(E.W, 0);
    assert.equal(we[0].how, 'cancel', 'F5 cancels the windup');
    assert.equal(we[0].end, E.at, 'on the F5 tick itself');
    assert.ok(!E.casts.some((c) => c[0] < E.at + 120), 'no cast while Bot Ability AI is off');
    assert.ok(E.casts.some((c) => c[0] === E.at + 120), 'F5 again: the cast at once');
    assert.equal(E.ai, true);

    // What a slot's spy log holds in ticks [a, b): pose calls with a gesture, and cues
    const busy = (Y, a, b) => [Y.W.filter((w) => w[1] === 0 && w[0] >= a && w[0] < b && w[2] > 0), Y.C.filter((q) => q[1] === 0 && q[0] >= a && q[0] < b)];
    const endsAt = (Y, k) => Y.W.some((w) => w[0] === k && w[1] === 0 && w[2] === 0);

    // G: Agent Identity off for the whole rusher run: V2.2's picture (no pose call, no cue, every orb on V2.2's point)
    // and V2.2's play (the gameplay trace above)
    const G = v23.rusherOff;
    assert.ok(G.casts.length >= 4 && G.orbs.length > 0, `${G.casts.length} casts with identity off`);
    assert.deepEqual([G.W.length, G.C.length], [0, 0], 'identity off: no windup pose call and no cue');
    assert.deepEqual(G.orbs.filter((o) => o[2] !== 0 || o[3] !== 0 || o[4] !== 0), [], 'identity off: every orb at V2.2\'s point');

    // H: identity switched off mid-windup: the pose back to rest on that tick, then nothing while it is off (the cast
    // has no release and its orb no flight)
    const H = v23.idoff;
    const wh = windups(H.W, 0);
    assert.equal(wh[0].how, 'cancel', 'identity off cancels the windup');
    assert.equal(wh[0].end, H.at, 'on the tick it went off (a code-0 call)');
    assert.deepEqual(busy(H, H.at, H.at + 120), [[], []], 'nothing sent while identity is off');
    const hc = H.casts.filter((c) => c[0] > H.at && c[0] < H.at + 120);
    assert.equal(hc.length, 1, 'the cast came while identity was off');
    assert.deepEqual(H.orbs.filter((o) => o[0] >= hc[0][0] && o[0] < H.at + 120 && (o[2] || o[3] || o[4])), [], 'its orb on V2.2\'s point');

    // I: identity switched off on the cast tick itself: the pose back to rest on that tick, no release, no cue
    const I = v23.idcast;
    assert.ok(I.casts.some((c) => c[0] === I.at), 'the cast is on the tick identity went off');
    assert.ok(endsAt(I, I.at), 'a code-0 call on the cast tick');
    assert.deepEqual(busy(I, I.at, I.at + 120), [[], []], 'no release and no cue while identity is off');
    assert.deepEqual(I.orbs.filter((o) => o[0] >= I.at && o[0] < I.at + 120 && (o[2] || o[3] || o[4])), [], 'no flight');

    // J: the bot killed mid-windup: the pose back to rest on that tick, nothing after (it never casts again)
    const J = v23.death;
    const wj = windups(J.W, 0);
    assert.deepEqual([wj.length, wj[0].how, wj[0].end], [1, 'cancel', J.at], 'death cancels the windup on that tick');
    assert.deepEqual(busy(J, J.at, 1e9), [[], []], 'no release after the death');
    assert.ok(!J.casts.some((c) => c[0] >= J.at), 'no cast after the death');

    // K: the slot respawned mid-windup: the old life's windup ends on that tick and is never released; the new life
    // winds up afresh for V2.2's cast (activateEnemy keeps nextAbilityAt in V2.2) and releases that one
    const K = v23.respawn;
    const wk = windups(K.W, 0);
    assert.equal(wk[0].how, 'cancel', 'respawn cancels the windup');
    assert.equal(wk[0].end, K.at, 'on the tick of the respawn');
    const g0 = K.W.find((w) => w[1] === 0 && w[2] > 0 && w[3] === 0)[4];
    assert.ok(K.W.filter((w) => w[1] === 0 && w[3] === 1).every((w) => w[4] > g0), 'no release for the old life');
    assert.ok(wk.length >= 2 && wk[1].how === 'cast' && wk[1].start >= K.at && wk[1].code === 7, 'the new life winds up and throws');
    assert.ok(K.casts.some((c) => c[0] === wk[1].end), 'released on V2.2\'s cast tick');

    // L: blinded mid-windup: the bot is not stepped (V2.2 skips a blinded bot), so the windup ends on that tick, not
    // 650 ms later; nothing while blind; the cast when the blind ends has its release only
    const Lb = v23.blind;
    const wl = windups(Lb.W, 0);
    assert.deepEqual([wl[0].how, wl[0].end], ['cancel', Lb.at], 'blind cancels the windup on that tick');
    const lc = Lb.casts.filter((c) => c[0] >= Lb.at);
    assert.ok(lc.length >= 1 && lc[0][0] >= Lb.at + 85, 'no cast while blind');
    assert.deepEqual(busy(Lb, Lb.at + 1, lc[0][0]), [[], []], 'nothing sent while blind');
    assert.ok(wl[1].how === 'cast' && wl[1].start === wl[1].end && wl[1].end === lc[0][0], 'then the cast with its release only');

    // M: out of the near tier mid-windup (24 m): not stepped, so the windup ends on that tick; back at 12 m the cast
    // comes at once with its release only
    const M = v23.far;
    const wm = windups(M.W, 0);
    assert.deepEqual([wm[0].how, wm[0].end], ['cancel', M.at], 'leaving the near tier cancels the windup on that tick');
    assert.deepEqual(busy(M, M.at + 1, M.at + 90), [[], []], 'nothing sent while out of the near tier');
    assert.ok(!M.casts.some((c) => c[0] < M.at + 90), 'no cast at 24 m');
    assert.ok(wm[1] && wm[1].how === 'cast' && wm[1].start === wm[1].end, 'back in range: the cast with its release only');

    // N: _frame between ticks. A timing reset (a resume) keeps the windup, which then leads the cast; Bot Ability AI
    // off, identity off, a blind and a mode change each end it there, with no tick; a tick that steps another bot but
    // not the windup's ends it ('unseen'); after a mode change the cast comes with its release only
    const N = v23.frame;
    for (const k of Object.keys(N)) assert.ok(N[k].started, `${k}: the windup started`);
    assert.equal(N.reset.on, true, 'reset: the windup is still on after the timing reset');
    assert.deepEqual(N.reset.cancels, [], 'reset: no cancel');
    assert.ok(N.reset.cast && N.reset.cast[4] >= 250, `reset: the cast is led by the windup (${N.reset.cast && N.reset.cast[4]} ms)`);
    assert.deepEqual([N.botAI.on, N.botAI.last[0], N.botAI.last[2]], [false, 'cancel', 'botAI'], 'Bot Ability AI off between ticks: _frame ends it');
    assert.deepEqual([N.idoff.on, N.idoff.last[0], N.idoff.last[2]], [false, 'cancel', 'off'], 'identity off between ticks: _frame ends it');
    assert.deepEqual([N.blind.on, N.blind.last[0], N.blind.last[2]], [false, 'cancel', 'blind'], 'a blind between ticks: _frame ends it');
    assert.deepEqual([N.mode.on, N.mode.last[0], N.mode.last[2]], [false, 'cancel', 'mode'], 'a mode change: _frame ends it');
    assert.equal(N.mode.rewound, 0, 'no new windup on the same prediction after the mode change');
    assert.ok(N.mode.cast && N.mode.cast[4] === 0, 'then the cast with its release only');
    assert.deepEqual([N.unseen.on, N.unseen.last[0], N.unseen.last[2], N.unseen.stepped], [false, 'cancel', 'unseen', true], 'a tick that steps another bot but not this one ends it');
});

test('classic: mid-windup cancelWindups, the mortar caster, the botDash clock, palette tints, identity off, the Ranked pin, and no new programs', { timeout: 600000 }, async () => {
    const { evaluate, errors, page, frames } = await v23Page();

    // cancelWindups() at the windup ends it at once
    const F = await evaluate(() => __scenSwitch(11e6, 'cancel'));
    const wf = windups(F.W, 0);
    assert.equal(wf[0].how, 'cancel');
    assert.equal(wf[0].end, F.at, 'cancelWindups ends it in the same tick');

    const r = await evaluate(() => {
        const out = {};
        __setup(4);
        const sp = __spot(12);
        const lin = (h) => new THREE.Color().setHex(h).convertSRGBToLinear().toArray().map((v) => +v.toFixed(6));
        const col = (hz) => hz.orbMat.color.toArray().map((v) => +v.toFixed(6));
        const cast = (e, d) => {
            e.nextAbilityAt = 1; tacticalDirector.lastBotAbilityCastAt = -1e9;
            for (const h of tacticalDirector.botHazardsPool) { h.inUse = false; h.group.visible = false; }
            tacticalDirector.tryCastBotAbility(e, gameNow(), d || 12, 0, 1, 1, 0);
            return tacticalDirector.botHazardsPool.find((h) => h.inUse) || null;
        };
        // botDash gets game time whatever clock the caller passes (V2.2 passed the argument on)
        const e = __bot(0, sp[0], sp[1], 'rusher');
        const od = abilityLook.botDash, got = [];
        abilityLook.botDash = function (en, sx, sz, now) { got.push(now); return od.apply(this, arguments); };
        e.nextAbilityAt = 1; tacticalDirector.lastBotAbilityCastAt = -1e9;
        tacticalDirector.tryCastBotAbility(e, gameNow() + 54321, 12, 0, 1, 1, 0);
        abilityLook.botDash = od;
        out.dash = [got.length, got[0] === gameNow()];
        // the flash: owner, ability id, a fresh caster record; the orb starts at the hand; the bot look's glow. Stub-era update (M2):
        // this expected V2.2's 0xfbbf24 while every look was a stub; every look is built now, so the orb takes the resolved look's
        // glow (the stub case keeps V2.2's colour and is checked as stubTint below)
        let hz = cast(e);
        const eL = V23.core.resolve(e.agentId);
        const eHex = eL && !eL.stub && eL.palette && eL.palette.glow ? eL.palette.glow.c : 0xfbbf24;
        out.flash = [hz.type, hz.owner === e, hz.abilityId, hz.caster.enemy === e, hz.caster.slot === e.slot, hz.caster.generation === e.generation,
            hz.orbMesh.position.length() > 1, JSON.stringify(col(hz)) === JSON.stringify(lin(eHex)), !eL || !eL.stub];
        // a built look tints the orb with its glow; a stub look keeps V2.2's colour
        const realResolve = V23.core.resolve;
        try {
            V23.core.resolve = (id) => (id === 'sage' ? { palette: { glow: { c: 0x2dd4bf } } } : id === 'omen' ? { stub: true, palette: { glow: { c: 0x7c3aed } } } : realResolve(id));
            e.agentId = 'sage';
            hz = cast(e);
            out.tint = JSON.stringify(col(hz)) === JSON.stringify(lin(0x2dd4bf));
            e.agentId = 'omen';
            hz = cast(e);
            out.stubTint = JSON.stringify(col(hz)) === JSON.stringify(lin(0xfbbf24));
            const s = __bot(3, sp[0], sp[1], 'standard');
            s.agentId = 'sage'; s.hasSight = false;
            hz = cast(s, 10);
            const mix = V23.util._mix(0x2dd4bf, 0x991b1b, 0.5);
            out.smoke = [hz.type, JSON.stringify(col(hz)) === JSON.stringify(lin(mix)), hz.orbMesh.position.length() > 1, +hz.orbMesh.scale.x.toFixed(3)];
            // the lob flies at V2.2's scale (only the offset moves, design 10) and lands on V2.2's point
            for (let k = 0; k < 20; k++) {
                tacticalDirector.updateBotAbilities(1 / 60, gameNow() + (k + 1) * 1000 / 60);
                if (k === 5) out.smokeMid = [hz.orbMesh.position.length() > 0.1, hz.orbMesh.scale.x];
            }
            out.smokeLanded = [hz.orbMesh.position.length(), hz.orbMesh.scale.x];
            // identity switched off with a flash orb in flight: it lands on V2.2's point on the next update
            e.agentId = undefined;
            hz = cast(e);
            const flying = hz.orbMesh.position.length();
            __idSet('off');
            tacticalDirector.updateBotAbilities(1 / 60, gameNow());
            out.offFlight = [flying > 1, hz.orbMesh.position.length()];
            // identity off: V2.2's picture: no flight, V2.2's colour, no windup or cue calls
            const calls = [];
            const ow = V23.bots.windup;
            V23.bots.windup = function () { calls.push([...arguments].slice(1)); };
            e.agentId = 'sage';
            hz = cast(e);
            V23.bots.windup = ow;
            out.off = [hz.orbMesh.position.length(), JSON.stringify(col(hz)) === JSON.stringify(lin(0xfbbf24)), calls.length];
            // identity switched off with a tinted orb live: V2.2's colour back on the next update (design 16), for a smoke
            // and for a flash before its pop
            const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
            __idSet('on');
            const s3 = __bot(3, sp[0], sp[1], 'standard');
            s3.agentId = 'sage'; s3.hasSight = false;
            hz = cast(s3, 10);
            const tintedSmoke = eq(col(hz), lin(mix));
            __idSet('off');
            tacticalDirector.updateBotAbilities(1 / 60, gameNow());
            out.smokeOff = [tintedSmoke, eq(col(hz), lin(0x991b1b)), hz.inUse, V23.util._tinted];
            __idSet('on');
            e.agentId = 'sage';
            hz = cast(e);
            const tintedFlash = eq(col(hz), lin(0x2dd4bf));
            __idSet('off');
            tacticalDirector.updateBotAbilities(1 / 60, gameNow());
            out.flashOff = [tintedFlash, eq(col(hz), lin(0xfbbf24)), hz.detonated, V23.util._tinted];
            __idSet('on');
            // a tinted flash pops V2.2's white, and its tint ends there
            hz = cast(e);
            tacticalDirector.updateBotAbilities(1 / 60, hz.detonateAt);
            out.flashPop = [hz.detonated, eq(col(hz), lin(0xffffff)), V23.util._tinted];
            // a tinted smoke's entry ends: V2.2's crimson back on it
            hz = cast(s3, 10);
            tacticalDirector.updateBotAbilities(1 / 60, hz.endTime);
            out.smokeEnd = [hz.inUse, eq(col(hz), lin(0x991b1b)), V23.util._tinted];
            // a tinted smoke's entry taken back by a mortar (V2.2's 6 in use): the colour V2.2 left on that orb
            hz = cast(s3, 10);
            const pool = tacticalDirector.botHazardsPool, idx = pool.indexOf(hz);
            for (let i = 1; i < 6; i++) { pool[i].inUse = true; pool[i].endTime = gameNow() + 1e6; pool[i].startTime = gameNow() - i; }
            const a = __bot(2, sp[0], sp[1], 'armored');
            a.nextAbilityAt = 1; tacticalDirector.lastBotAbilityCastAt = -1e9;
            tacticalDirector.tryCastBotAbility(a, gameNow(), 10, 0, 1, 1, 0);
            out.smokeSteal = [idx, hz.type, eq(col(hz), lin(0x991b1b)), V23.util._tinted];
            for (const h of pool) { h.inUse = false; h.group.visible = false; }
        } finally {
            V23.core.resolve = realResolve;
            __idSet('on');
            e.agentId = undefined;
        }
        // the mortar: the caster on the hazard and on the tick's source, never source.enemy; the arming sting from the
        // caster (inside V23.seeded), none once the caster's slot has respawned, none with identity off
        const m = __bot(2, sp[0], sp[1], 'armored');
        const src = [], realTake = window.takeDamage, cues = [], realCue = V23.audio.botCue;
        window.takeDamage = function (amount, pos, source) { src.push(source); };
        V23.audio.botCue = function (en, kind, h) { cues.push([en.slot, kind, typeof fxKit._rng === 'function' ? 1 : 0, arguments.length > 2 ? (h === hz ? 'hz' : 'other') : null]); };
        // the first update arms it, the second ticks (450 ms after arming) with you inside
        const arm = (h) => { for (let k = 0; k < 2; k++) tacticalDirector.updateBotAbilities(1 / 60, h.detonateAt + 500); };
        try {
            hz = cast(m, 10);
            arm(hz);
            out.mortar = [hz.type, hz.owner === m, hz.abilityId, hz.caster.enemy === m, hz.caster.archetype, src.length,
                src[0] && src[0].label, src[0] && src[0].caster === hz.caster, src[0] && ('enemy' in src[0])];
            out.armOn = cues.splice(0);
            hz = cast(m, 10);
            __bot(2, sp[0], sp[1], 'armored');
            arm(hz);
            out.armRespawn = cues.splice(0).map((c) => c[1]);
            // the caster killed before its mortar arms: no sting (it would come from a corpse)
            hz = cast(m, 10);
            m.hit = true;
            arm(hz);
            out.armDead = [hz.detonated, cues.splice(0).map((c) => c[1])];
            __bot(2, sp[0], sp[1], 'armored');
            __idSet('off');
            hz = cast(m, 10);
            arm(hz);
            out.armOff = [hz.detonated, cues.splice(0).length];
        } finally {
            window.takeDamage = realTake;
            V23.audio.botCue = realCue;
            __idSet('on');
        }
        // the Ranked pin: 'classic' for the match without touching the saved setting
        const u = game.userSettings, diff = u.botDifficulty;
        u.botUtility = 'agent';
        const pin = [V23.util.poolLimit()];
        rankedLadder.onMatchStart();
        pin.push(V23.util.poolLimit(), u.botUtility);
        rankedLadder.restoreDifficulty();
        pin.push(V23.util.poolLimit(), u.botDifficulty === diff);
        u.botUtility = 'classic';
        pin.push(V23.util.poolLimit());
        out.pin = pin;
        // V2.3 (gate, coordinator decision 4): BOTUTIL's identity check is V23.core.enabled(), the setting the settings path
        // recorded: a raw write to game.userSettings that path never saw does not reach it (nor CORE), the settings pill
        // does, in the same call
        const pill = (v) => document.querySelector('#setting-agent-identity-pills [data-agentidentity="' + v + '"]').click();
        const idc = [V23.util._identity(), V23.core.enabled()];
        u.agentIdentity = 'off';
        idc.push(V23.util._identity(), V23.core.enabled());
        u.agentIdentity = 'on';
        pill('off');
        idc.push(V23.util._identity(), V23.core.enabled(), u.agentIdentity);
        pill('on');
        idc.push(V23.util._identity(), V23.core.enabled(), u.agentIdentity);
        out.idCheck = idc;
        // a flash in flight for the frames below
        cast(e);
        return out;
    });
    assert.deepEqual(r.dash, [1, true], 'botDash ages on game time');
    assert.deepEqual(r.flash, ['flash', true, 'bot.flash', true, true, true, true, true, true], 'the orb takes the built look\'s glow');
    assert.equal(r.tint, true, 'a built look tints the flash orb with its glow');
    assert.equal(r.stubTint, true, 'a stub look keeps V2.2\'s colour');
    assert.deepEqual(r.smoke, ['smoke', true, true, 3.4], 'the smoke: half the caster\'s glow, lobbed from the hand at V2.2\'s scale');
    assert.deepEqual(r.smokeMid, [true, 3.4], 'in flight only the offset moves (design 10)');
    assert.deepEqual(r.smokeLanded, [0, 3.4], 'the lob lands at V2.2\'s point and scale');
    assert.deepEqual(r.offFlight, [true, 0], 'identity off mid-flight: the orb lands on V2.2\'s point at once');
    assert.deepEqual(r.off, [0, true, 0], 'identity off: no flight, V2.2\'s colour, no windup calls');
    assert.deepEqual(r.smokeOff, [true, true, true, 0], 'identity off with a tinted smoke live: V2.2\'s crimson back on the next update');
    assert.deepEqual(r.flashOff, [true, true, false, 0], 'identity off with a tinted flash before its pop: V2.2\'s amber back');
    assert.deepEqual(r.flashPop, [true, true, 0], 'a tinted flash pops V2.2\'s white; its tint ends');
    assert.deepEqual(r.smokeEnd, [false, true, 0], 'a tinted smoke\'s entry ends: V2.2\'s crimson back');
    assert.deepEqual(r.smokeSteal, [0, 'mortar', true, 0], 'a tinted smoke\'s entry taken by a mortar: the colour V2.2 left on that orb');
    assert.deepEqual(r.mortar, ['mortar', true, 'bot.mortar', true, 'armored', 1, 'Incendiary Mortar', true, false], 'the mortar tick names its caster, never source.enemy');
    assert.deepEqual(r.armOn, [[2, 'cast.mortar', 1, null], [2, 'arm.mortar', 1, 'hz']], 'the cast cue, then the arming sting from the caster with its hazard, both seeded');
    assert.deepEqual(r.armRespawn, ['cast.mortar'], 'no arming sting from a slot that has respawned');
    assert.deepEqual(r.armDead, [true, ['cast.mortar']], 'no arming sting from a dead caster');
    assert.deepEqual(r.armOff, [true, 0], 'identity off: the mortar arms with no cue');
    assert.deepEqual(r.pin, [10, 6, 'agent', 10, true, 6], 'Ranked pins classic for the match; the setting itself is untouched');
    assert.deepEqual(r.idCheck, [true, true, true, true, false, false, 'off', true, true, 'on'],
        'BOTUTIL\'s identity check is V23.core.enabled(): a raw write the settings path never saw changes neither; the pill changes both');

    // the orb flies over real frames with no new program and no stall
    await frames(30);
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark, 'no new shader program');
    assert.equal(stalls, 0, 'no first-use stall');
    assert.deepEqual(errors, []);
});

// V2.3 (M2): agent mode. A run's first decision tick against V2.2's (the same tick, timer value, gap stamp, draws and
// bots so far); its ticks [k, x, z, dashUntil, aiState, botCast kind, navIdx, navLen, waypoint x, z, hasSight, peekX, peekZ]
function samePrefix(name, x, y) {
    const dx = x.timers.find((t) => t[2]), dy = y.timers.find((t) => t[2]);
    assert.ok(dx && dy, `${name}: a decision in both builds`);
    assert.deepEqual(dy, dx, `${name}: the first decision on V2.2's tick with V2.2's timer value`);
    assert.equal(y.gaps[0], x.gaps[0], `${name}: V2.2's gap stamp`);
    assert.deepEqual(y.dIn[0], x.dIn[0], `${name}: V2.2's Math.random draws on the decision tick`);
    assert.deepEqual(y.bots.filter((b) => b[0] < dx[0]), x.bots.filter((b) => b[0] < dx[0]), `${name}: the bots as V2.2's until then`);
    return dx[0];
}

test('agent: the rusher winds up, throws at its corner and pushes on the pop; choke smokes block sight; flash before a peek; slowed entries; Bot Ability AI off and the Ranked pin', { timeout: 900000 }, async () => {
    assert.ok(V22OUT, 'the V2.2 reference ran (first test)');
    const { evaluate, errors, page, frames } = await v23Page();
    assert.equal(await evaluate(() => game.userSettings.botUtility), 'classic', 'classic by default');
    // game times relative to the run's T0 (sums of 1000/60 steps): equal to well under a microsecond
    const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg} (${a} vs ${b})`);

    // ---- AR: the rusher (both builds) ----
    const A = V23OUT.agentRusher, A2 = V22OUT.agentRusher;
    assert.ok(!A.none && A.spot, 'an occluded spot with a corner on its route');
    const kd = samePrefix('rusher', A2, A);
    const T = A.ticks, gap = A.gaps[0];
    assert.equal(T[kd][5], 'flash', 'the decision tick makes enemy.botCast (a flash)');
    assert.deepEqual(A.hz[kd], [], 'no hazard on the decision tick (V2.2 threw there)');
    assert.ok(A2.casts.length && A2.casts[0][0] === kd, 'V2.2 throws on that tick');
    const wa = windups(A.W, 0);
    assert.equal(wa[0].start, kd, 'the windup starts on the decision tick');
    assert.equal(wa[0].how, 'cast', 'and ends in its release');
    assert.equal(wa[0].code, 7, 'the throw');
    const kr = wa[0].end, lead = (kr - kd) * TICK;
    assert.ok(lead >= 300 && lead < 300 + TICK, `released ${lead.toFixed(1)} ms after the decision (300 ms windup)`);
    for (let j = 1; j < wa[0].ts.length; j++) assert.ok(wa[0].ts[j] > wa[0].ts[j - 1] && wa[0].ts[j] <= 0.95, 'the progress rises to at most 0.95');
    assert.deepEqual(A.C.filter((q) => q[1] === 0).map((q) => [q[0], q[2], q[3]]), [[kd, 'windup.flash', 1], [kr, 'cast.flash', 1]], 'the warning cue at the windup, the cast cue at the release, both seeded');
    for (let k = kd; k < kr; k++) assert.equal(T[k][5], 'flash', 'enemy.botCast holds through the windup');
    assert.equal(T[kr][5], '', 'and is null from the release');
    // the throw: at the corner it was heading for (its route's waypoint, not the last; out of your sight)
    const c = A.casts[0];
    assert.equal(c[0], kr, 'the flash appears on the release tick');
    assert.equal(c[2], 'flash');
    const before = T[kr - 1];
    assert.equal(before[10], 0, 'out of your sight when it throws');
    assert.ok(before[6] < before[7] - 1, 'its waypoint is a corner (not the route\'s last point)');
    assert.deepEqual([c[3], c[5]], [before[8], before[9]], 'thrown at navPts[navIdx]');
    assert.notDeepEqual([c[3], c[5]], [A2.casts[0][3], A2.casts[0][5]], 'not at V2.2\'s point');
    assert.equal(c[4], 1.65);
    near(c[6], (kr + 1) * TICK, 'startTime is the release');
    near(c[7], gap + 780, 'the pop stays at t0 + 780 (the fuse shortened by the windup)');
    near(c[8], gap + 1050, 'the end at t0 + 1050');
    // the windup plants it: what it moves each tick is scaled to 0.35 (against its walk after the release)
    const stepLen = (a, b) => { let d = 0; for (let k = a + 1; k <= b; k++) d += Math.hypot(T[k][1] - T[k - 1][1], T[k][2] - T[k - 1][2]); return d / (b - a); };
    const wind = stepLen(kd, kr), walk = stepLen(kr + 1, kr + 18);
    console.log(`# agent rusher: windup ${wind.toFixed(4)} m a tick against ${walk.toFixed(4)} after it (${(wind / walk).toFixed(2)})`);
    assert.ok(walk > 0.02 && wind / walk > 0.2 && wind / walk < 0.5, `the windup's moves scaled down (${(wind / walk).toFixed(2)})`);
    // the pop, then the push: dashUntil = gNow + 680 and the peek 3 m past the corner along the route, which it reaches
    const kp = A.pops[0][0];
    assert.ok((kp + 1) * TICK >= gap + 780 && kp * TICK < gap + 780, 'it pops on the first tick at t0 + 780');
    for (let k = kd; k < kp; k++) assert.ok(T[k][3] < 0, 'no dash before the pop');
    near(T[kp][3], (kp + 1) * TICK + 680, 'dashUntil = gNow + 680 on the pop tick');
    assert.equal(T[kp][4], 'peek', 'aiState peek on the pop tick');
    const px = T[kp][11], pz = T[kp][12], past = Math.hypot(px - c[3], pz - c[5]);
    assert.ok(past > 1 && past <= 3 + 1e-9, `the push point ${past.toFixed(2)} m past the corner`);
    let closest = Infinity, saw = -1;
    for (let k = kp; k < kp + 45; k++) { closest = Math.min(closest, Math.hypot(T[k][1] - px, T[k][2] - pz)); if (saw < 0 && T[k][10]) saw = k; }
    assert.ok(closest < 0.75, `it pushes through the corner to the point past it (within ${closest.toFixed(2)} m)`);
    assert.ok(saw >= kp, 'and sees you after the push');
    // the push draws the dash's wind (abilityLook.botDash on gNow, design 10) once, from where it starts to the push
    // point, with Math.random off the game's stream (R.self.dash's dust inside V23.core._quiet); V2.2's classic dash
    // draws it on its decision tick
    const dashes = A.dash.filter((q) => q[0] >= kd);
    assert.equal(dashes.length, 1, `one botDash in agent mode, at the push (${JSON.stringify(dashes)})`);
    const dq = dashes[0];
    assert.equal(dq[0], kp, 'on the pop tick');
    assert.deepEqual([dq[1], dq[2]], [T[kp][1], T[kp][2]], 'from where the push starts');
    assert.deepEqual([dq[3], dq[5]], [px, pz], 'to the push point');
    near(dq[6], (kp + 1) * TICK, 'on gNow');
    assert.equal(dq[7], true, 'Math.random is not the game\'s stream while it draws');
    assert.ok(A2.dash.some((q) => q[0] === kd && !q[7]), 'V2.2: its same-tick dash on the decision tick');
    assert.deepEqual(A.log.filter((q) => q[3] >= 23e6).map((q) => q[0]), ['agent', 'release', 'pop', 'push'], 'decision, release, pop, push');

    // ---- AS: smokeChoke at the first corner (both builds) ----
    const S = V23OUT.agentSmoke, S2 = V22OUT.agentSmoke;
    assert.ok(!S.none);
    const sd = samePrefix('smoke', S2, S);
    const sc = S.casts[0], sr = sc[0];
    assert.ok((sr - sd) * TICK >= 300 && (sr - sd) * TICK < 300 + TICK, 'the lob 300 ms after the decision');
    assert.ok(S.expect && S.expect[0] === sr && S.expect[1], `a corner 2.5-20 m on the route at the release (${JSON.stringify(S.expect)})`);
    assert.deepEqual([sc[2], sc[3], sc[5]], ['smoke', S.expect[1][0], S.expect[1][1]], 'the smoke at the first corner of navGrid._plan');
    assert.deepEqual([sc[4], sc[9]], [1.65, 3.4], 'V2.2\'s height and radius');
    near(sc[8], S.gaps[0] + 5200, 'it ends at t0 + 5200');
    assert.equal(S.alpha, 0.9, 'an agent smoke is denser');
    assert.deepEqual(S.C.filter((q) => q[1] === 3).map((q) => [q[0], q[2]]), [[sd, 'sig.smokeChoke'], [sr, 'cast.smoke']], 'the verb\'s warning sting (no windup.smoke), then the cast cue');

    // ---- AS near (V2.3 only): the route's first waypoint under 2.5 m from the bot: the choke goes on the next one ----
    const SN = await evaluate(() => __agentSmoke(47e6, 'agent', 'near'));
    assert.ok(!SN.none, 'an occluded spot whose route turns a corner under 2.5 m away');
    const snc = SN.casts.find((q) => q[2] === 'smoke');
    assert.ok(snc && SN.expect && SN.expect[0] === snc[0] && SN.expect[1], `a waypoint 2.5-20 m on the route at the release (${JSON.stringify(SN.expect)})`);
    assert.ok(SN.expect[4] < 2.5 && SN.expect[3] >= 1, `the first waypoint, ${SN.expect[4].toFixed(2)} m away, is skipped (the choke: waypoint ${SN.expect[3]})`);
    assert.deepEqual([snc[3], snc[5]], SN.expect[1], 'the smoke on the next waypoint, 2.5-20 m away (never under 2.5 m)');

    // ---- AO: an agent smoke between you and the bot blocks sight both ways (V2.2's never does) ----
    const O = V23OUT.agentSmokeOpen, O2 = V22OUT.agentSmokeOpen;
    const od = samePrefix('open smoke', O2, O);
    const oc = O.casts[0], landAt = oc[0] + Math.ceil(220 / TICK), endK = Math.floor((O.gaps[0] + 5200) / TICK) - 1;
    assert.deepEqual([oc[3], oc[5]], [O2.casts[0][3], O2.casts[0][5]], 'no corner on an open route: V2.2\'s point');
    assert.ok(O.sight.slice(0, od).every((v) => v === 1) && O2.sight.slice(0, endK).every((v) => v === 1), 'it sees you before; V2.2\'s smoke never blocks its sight');
    const blind = O.sight.slice(landAt + 12, endK - 2);
    assert.ok(blind.length > 200 && blind.every((v) => v === 0), 'from the landing to the smoke\'s end it cannot see you');
    assert.ok(O.sight.slice(endK + 12).some((v) => v === 1), 'and sees you again after it');
    assert.deepEqual(O.both, [true, true], 'blocked both ways (your eye to the bot\'s, and back)');
    assert.deepEqual(O.shots.filter((k) => k > landAt && k < endK), [], 'no shot reaches you through it');

    // ---- AZ: slowEntry (both builds): the slow zone at V2.2's mortar point, slowing you only inside it ----
    const Z = V23OUT.agentSlow, Z2 = V22OUT.agentSlow;
    const zd = samePrefix('slow', Z2, Z);
    assert.deepEqual(Z.dIn[0], [2, 3], 'the mortar decision\'s 3 draws (its timer and V2.2\'s two offsets)');
    const z = Z.casts[0], zr = z[0];
    assert.equal(z[2], 'slow', 'the first cast after the play reset (cancelWindups restarts the alternation) is the slow');
    assert.ok((zr - zd) * TICK >= 350 - 1e-6 && (zr - zd) * TICK < 350 + TICK, `placed at the release, 350 ms on (${((zr - zd) * TICK).toFixed(1)})`);
    assert.deepEqual([z[3], z[5]], [Z2.casts[0][3], Z2.casts[0][5]], 'at V2.2\'s mortar point (its two draws, made on the decision tick)');
    near(z[6], (zr + 1) * TICK, 'its pool entry taken at the release');
    near(z[7], Z.gaps[0] + 850, 'it arms at t0 + 850');
    near(z[8], Z.gaps[0] + 4600, 'and ends at t0 + 4600');
    // no pool entry in use from the decision to the release (the minimap draws every entry in use, so it shows the zone
    // from the tick the 3D view does); V2.2 took its entry on the decision tick
    for (let k = zd; k < zr; k++) assert.deepEqual(Z.hz[k], [], 'no entry taken through the windup');
    assert.deepEqual([Z.hz[zr].length, Z.hz[zr][0][8]], [1, 1], 'one, shown, on the release tick');
    assert.equal(Z2.casts[0][0], zd, 'V2.2: its mortar on the decision tick');
    // the slow field's cast sound is V2.2's slowZone, at its release (never the sonar ping, the sniper's recon cue); the
    // mortar's is mollyCast, at its own
    assert.deepEqual(Z.sounds.filter((q) => q[0] <= zr), [[zr, 'slowZone']], `the slow field: slowZone at its release (${JSON.stringify(Z.sounds)})`);
    assert.ok(!Z.sounds.some((q) => q[1] === 'sovaSonarPing'), 'never the sonar ping');
    assert.ok(Z.casts[1] && Z.sounds.some((q) => q[0] === Z.casts[1][0] && q[1] === 'mollyCast'), 'the mortar: mollyCast at its release');
    assert.deepEqual(Z.C.filter((q) => q[1] === 2).slice(0, 2).map((q) => [q[0], q[2]]), [[zd, 'sig.slowEntry'], [zr, 'cast.mortar']], 'its warning sting, then the zone cast cue');
    const am = Z.armedAt, M = Z.mult;
    assert.ok(am > zr, 'armed');
    for (let j = 0; j < 20; j++) assert.equal(M[am + j][1], 1, 'just outside its radius: your speed is yours');
    for (let j = 20; j < 40; j++) assert.equal(M[am + j][1], 0.65, 'inside it: 0.65 of your speed');
    const outK = M.slice(am + 40, am + 70).findIndex((m) => m[1] === 1);
    assert.ok(outK > 0 && outK * TICK <= 250 + TICK, `out again: back to 1 within its 250 ms linger (${(outK * TICK).toFixed(0)} ms)`);
    assert.equal(Z.casts[1] && Z.casts[1][2], 'mortar', 'the next cast is the mortar (they alternate)');
    assert.ok(Z.C.some((q) => q[2] === 'arm.mortar'), 'which arms with its sting');
    assert.ok(Z2.casts.every((q) => q[2] === 'mortar'), 'V2.2: mortars only');

    // ---- Bot Ability AI off in agent mode: V2.2's play exactly ----
    for (const k of GAMEPLAY) assert.deepEqual(V23OUT.offAgent[k], V22OUT.offAgent[k], `agent mode, Bot Ability AI off: ${k} equal to V2.2`);

    // ---- AP: a sniper whose agent has flashPeek throws at the peek spot, holds, peeks after the pop; sova does not ----
    const P = await evaluate(() => __agentPeek(40e6, 'kayo', { kayo: ['flashPeek'] }));
    assert.ok(!P.none, 'a cover with a peek spot');
    assert.equal(P.ticks[0][5], 'peekFlash', 'the peek is held for the flash on the first tick');
    assert.deepEqual(P.C.filter((q) => q[1] === 1).map((q) => [q[2], q[3]]), [['sig.flashPeek', 1], ['cast.flash', 1]], 'one sig.flashPeek sting (no windup.flash), then the cast cue');
    const pc = P.casts.find((q) => q[2] === 'flash');
    assert.ok(pc, 'its flash');
    assert.deepEqual([pc[3], pc[5]], [P.cover[3], P.cover[4]], 'thrown at (peekX, peekZ)');
    near(pc[7] - P.gaps[0], 780, 'pops at t0 + 780');
    near(P.timer - P.gaps[0], 9800, 'its timer: the sonar\'s mean cooldown');
    const pp = P.pops.find((q) => q[2] === 'flash')[0], firstPeek = P.ticks.findIndex((t) => t[4] === 'peek');
    for (let k = 0; k <= pp; k++) assert.equal(P.ticks[k][4], 'cover', 'it holds in cover until the flash pops');
    assert.equal(firstPeek, pp + 1, 'then peeks on the next tick');
    assert.deepEqual([P.ticks[firstPeek][11], P.ticks[firstPeek][12]], [P.cover[3], P.cover[4]], 'where the flash was');
    assert.deepEqual([P.peekFlashes, P.holds], [1, 1]);
    const Q = await evaluate(() => __agentPeek(41e6, 'sova'));
    assert.equal(Q.ticks[0][4], 'peek', 'sova (no flash tag) peeks at once');
    assert.deepEqual([Q.peekFlashes, Q.C.filter((q) => q[2] === 'sig.flashPeek').length, Q.casts.filter((q) => q[2] === 'flash').length], [0, 0, 0], 'no flash before its peek');
    // only within its 27 m: one cover, you 26.5 m away (the flash, held) and 27.5 m away (past its range, inside the
    // sniper's 28 m engage range, so it is stepped: it peeks at once, no flash)
    const FC = await evaluate(() => { __setup(4); return __farCover(26.5, 27.5); });
    assert.ok(FC, 'a cover with a peek spot for you 26.5 m and 27.5 m away');
    const Pn = await evaluate((at) => __agentPeek(48e6, 'kayo', { kayo: ['flashPeek'] }, { cover: at.cover, you: at.near }), FC);
    const Pf = await evaluate((at) => __agentPeek(49e6, 'kayo', { kayo: ['flashPeek'] }, { cover: at.cover, you: at.far }), FC);
    assert.ok(Pn.cover && Pf.cover && Math.abs(Pn.cover[5] - 26.5) < 1e-6 && Math.abs(Pf.cover[5] - 27.5) < 1e-6, 'you 26.5 m and 27.5 m from the cover');
    assert.equal(Pn.ticks[0][5], 'peekFlash', '26.5 m: the flash before the peek');
    assert.deepEqual([Pn.peekFlashes, Pn.holds], [1, 1]);
    assert.equal(Pf.ticks[0][4], 'peek', '27.5 m: it peeks at once');
    assert.deepEqual([Pf.peekFlashes, Pf.C.filter((q) => q[2] === 'sig.flashPeek').length, Pf.casts.filter((q) => q[2] === 'flash').length], [0, 0, 0], 'past 27 m: no flash before its peek');

    // ---- AM: free play, all four verbs: the gap and the cooldowns hold, the fuses keep V2.2's times from t0, no
    // Math.random inside V2.3 code, and Agent Identity changes nothing of the play ----
    // (activateEnemy sets strafeDir from (slot + generation) % 2, and each run activates every slot once: one more
    // activation per slot between the runs gives the identity-off run the same parity, so it starts as the first did)
    const on = await evaluate(() => __agentMixed(42e6, 'on'));
    await evaluate(() => { for (let i = 0; i < 4; i++) activateEnemy(enemyObjects[i], 0, 0, 0, 'standard'); });
    const off = await evaluate(() => __agentMixed(44e6, 'off'));
    // (a bot's dashUntil of 0 is recorded as 0 - T0, which differs between runs: any value below 0 is 'none'; a smoke
    // or a sonar never sets detonateAt, in V2.2 either, so its column holds the entry's last value, left by whatever
    // used that entry before the run: not compared)
    const norm = (b) => b.map((v, i) => (i === 9 && v < 0 ? -1 : v));
    const normCast = (c) => c.map((v, i) => (i === 7 && (c[2] === 'smoke' || c[2] === 'sonar') ? null : v));
    for (const k of GAMEPLAY) {
        if (k === 'bots') assert.deepEqual(off.bots.map(norm), on.bots.map(norm), 'agent mode, identity off: bots as with it on');
        else if (k === 'casts') assert.deepEqual(off.casts.map(normCast), on.casts.map(normCast), 'agent mode, identity off: casts as with it on');
        else assert.deepEqual(off[k], on[k], `agent mode, identity off: ${k} as with it on`);
    }
    assert.deepEqual([off.W.length, off.C.length], [0, 0], 'identity off: no pose call and no cue');
    assert.ok(on.W.length > 0 && on.C.length > 0, 'identity on: poses and cues');
    assert.deepEqual([on.v23, off.v23], [0, 0], 'no Math.random while V2.3 code runs');
    console.log(`# agent mixed: ${JSON.stringify(on.delta)}; ${on.casts.length} hazards, ${on.timers.filter((t) => t[2]).length} decisions, ${on.draws} draws`);
    // (the flash before a peek needs the sniper in cover: scenario AP above; free play here rarely puts it there)
    for (const k of ['agent', 'agentReleased', 'pushes', 'chokes', 'slows']) assert.ok(on.delta[k] > 0, `free play makes ${k}`);
    const ended = on.delta.agentReleased + on.delta.agentCancelled + on.delta.agentLost;
    assert.ok(ended <= on.delta.agent && on.delta.agent - ended <= 4, 'every agent cast is released or cancelled (at most one a bot still winding up at the end)');
    for (let i = 1; i < on.gaps.length; i++) assert.ok(on.gaps[i] - on.gaps[i - 1] >= 2600 - 1e-6, `the global gap holds (${(on.gaps[i] - on.gaps[i - 1]).toFixed(0)} ms)`);
    const minCd = { 0: 7800, 1: 7500, 2: 9200, 3: 9600 };
    for (let sl = 0; sl < 4; sl++) {
        let last = null;
        for (const t of on.timers.filter((q) => q[1] === sl && q[2])) { const at = t[0] * TICK; if (last !== null) assert.ok(at - last >= minCd[sl] - TICK, `slot ${sl} cooldown (${(at - last).toFixed(0)} ms)`); last = at; }
    }
    const fuse = { flash: [780, 1050], mortar: [850, 4600], slow: [850, 4600] };
    for (const q of on.casts) {
        const g = on.gaps.filter((x) => x <= q[6] + 1e-6).pop();
        if (q[2] === 'smoke') near(q[8] - g, 5200, 'a smoke ends at t0 + 5200');
        else if (fuse[q[2]]) { near(q[7] - g, fuse[q[2]][0], `${q[2]}: V2.2's fuse from the decision`); near(q[8] - g, fuse[q[2]][1], `${q[2]}: V2.2's end from the decision`); }
    }
    const perArch = {};
    for (const [sl, n] of on.dIn) (perArch[sl] = perArch[sl] || new Set()).add(n);
    assert.deepEqual([...(perArch[0] || [])], [1], 'rusher decisions: 1 draw (V2.2\'s)');
    assert.deepEqual([...(perArch[2] || [])], [3], 'armored decisions: 3 draws (V2.2\'s)');
    assert.deepEqual([...(perArch[3] || [])], [1], 'rifler decisions: 1 draw (V2.2\'s)');

    // ---- AC: a windup cut short never releases; a held zone goes back to the pool ----
    const why = { f5: 'botAI', death: 'dead', mode: 'mode', blind: 'blind', respawn: 'respawn', zone: 'botAI' };
    for (const [i, w] of Object.keys(why).entries()) {
        const r = await evaluate(([t0, w]) => __agentCut(t0, w), [45e6 + i * 1e5, w]);
        assert.ok(r.at >= 0, `${w}: the cast was pending`);
        assert.deepEqual(r.cast[0], w === 'zone' ? 'slow' : 'flash');
        assert.equal(r.zone, 0, `${w}: no pool entry taken on the decision tick (a zone included)`);
        assert.equal(r.after[1][1], 0, `${w}: enemy.botCast null the tick after`);
        assert.ok(r.after.slice(1).every((a) => a[2] === 0), `${w}: no hazard (none taken, a zone included)`);
        const cut = r.log.filter((q) => q[0] === 'cancel');
        assert.ok(cut.length >= 1 && cut[0][2] === why[w] && cut[0][4] === 1, `${w}: cancelled as '${why[w]}' (${JSON.stringify(cut[0])})`);
        assert.ok(!r.log.some((q) => q[0] === 'release'), `${w}: never released`);
        assert.ok(r.W.some((q) => q[0] === r.at + 1 && q[2] === 0), `${w}: the pose back to rest on that tick`);
        assert.equal(r.ai, true);
    }

    // ---- the agent flash's sight check, the Ranked pin, the reset in activateEnemy ----
    const g = await evaluate(() => {
        const out = {};
        __setup(4);
        const pool = tacticalDirector.botHazardsPool, hz = pool[7], cc = characterController;
        const sp = __cornerSpot(10, 18);
        // behind a wall from your eye: an agent flash's pop leaves you; a classic one is V2.2's check alone
        hz.agent = true; hz.x = sp[0]; hz.y = 1.65; hz.z = sp[1];
        out.hidden = tacticalDirector.botUtilFlashSees(hz);
        hz.x = sp[4]; hz.z = sp[5];
        out.seen = tacticalDirector.botUtilFlashSees(hz);
        hz.agent = false; hz.x = sp[0]; hz.z = sp[1];
        out.classic = tacticalDirector.botUtilFlashSees(hz);
        // a real pop in front of you: washed only when the line is clear
        const washes = [], realWash = agentSystem.triggerScreenWash;
        agentSystem.triggerScreenWash = function (c) { washes.push(c); };
        // (away: you turned your back to it)
        const pop = (x, z, agent, away) => {
            for (const h of pool) { h.inUse = false; h.group.visible = false; }
            camera.rotation.set(0, Math.atan2(-(x - cc.position.x), -(z - cc.position.z)) + (away ? Math.PI : 0), 0, 'YXZ');
            Object.assign(hz, { inUse: true, type: 'flash', x, y: 1.65, z, startTime: gameNow() - 800, detonateAt: gameNow() - 1, endTime: gameNow() + 500, detonated: false, agent });
            hz.group.position.set(x, 1.65, z);
            const n = washes.length;
            tacticalDirector.updateBotAbilities(0, gameNow());
            hz.inUse = false; hz.group.visible = false; hz.agent = false;
            return washes.length - n;
        };
        out.pops = [pop(sp[0], sp[1], true), pop(sp[4], sp[5], true), pop(sp[0], sp[1], false)];
        // a clear wall line with a smoke between (one of agentSystem.smokes): an agent flash's pop leaves you, a classic
        // flash in the same place is V2.2's check alone (a wash); with the smoke gone the agent flash washes you too
        const op = __spot(12), eye0 = camera.position.clone(), fp = new THREE.Vector3(op[0], 1.65, op[1]);
        out.clearWall = agentSystem.hasWallLineOfSight(eye0, fp, eye0.distanceTo(fp));
        const sm = { inUse: true, position: new THREE.Vector3((cc.position.x + op[0]) / 2, 1.65, (cc.position.z + op[1]) / 2), radius: 2.0 };
        agentSystem.smokes.push(sm);
        try { out.smokePops = [pop(op[0], op[1], true), pop(op[0], op[1], false)]; } finally { agentSystem.smokes.splice(agentSystem.smokes.indexOf(sm), 1); }
        out.clearPop = pop(op[0], op[1], true);
        // the notification names the caster: an agent flash its archetype (a sniper's is no rusher's), a classic flash
        // V2.2's text; facing it (flashed) or turned away (dodged)
        const notes = [], realNote = window.showNotification;
        window.showNotification = function (t) { notes.push(t); };
        const say = (arch, agent, away) => {
            notes.length = 0;
            hz.caster = arch ? { archetype: arch } : null;
            try { pop(sp[4], sp[5], agent, away); } finally { hz.caster = null; }
            return notes.slice();
        };
        try { out.notes = [say('rusher', true), say('sniper', true), say('sniper', true, true), say(null, true), say('rusher', false), say('rusher', false, true)]; }
        finally { window.showNotification = realNote; }
        agentSystem.triggerScreenWash = realWash;
        camera.rotation.set(0, 0, 0, 'YXZ');
        // Ranked pins classic: an immediate V2.2 throw, no botCast, no agent hazard
        __mode('agent');
        rankedLadder.onMatchStart();
        const e = __bot(0, 0, 0, 'rusher');
        e.nextAbilityAt = 1; tacticalDirector.lastBotAbilityCastAt = -1e9;
        tacticalDirector.tryCastBotAbility(e, gameNow(), 12, 0, 1, 1, 0);
        const h0 = pool.find((h) => h.inUse && h.startTime === gameNow());
        out.ranked = [V23.util._mode(), !!e.botCast, h0 ? h0.type : null, h0 ? h0.agent : null, e.dashUntil > gameNow()];
        rankedLadder.restoreDifficulty();
        // the reset: agent mode starts a new life's timers afresh (classic keeps V2.2's)
        e.nextAbilityAt = gameNow() + 5000; e.dashUntil = gameNow() + 500; e.nextTpAt = gameNow() + 5000;
        __bot(0, 0, 0, 'rusher');
        out.reset = [e.nextAbilityAt, e.dashUntil, e.nextTpAt];
        __mode('classic');
        e.nextAbilityAt = gameNow() + 5000;
        __bot(0, 0, 0, 'rusher');
        out.keep = e.nextAbilityAt === gameNow() + 5000;
        for (const h of pool) { h.inUse = false; h.group.visible = false; }
        V23.util.cancelWindups();
        return out;
    });
    assert.deepEqual([g.hidden, g.seen, g.classic], [false, true, true], 'an agent flash needs a clear line to your eye; a classic flash is V2.2\'s check');
    assert.deepEqual(g.pops, [0, 1, 1], 'a real pop: no wash behind a wall (agent), a wash in the open, and V2.2\'s wash for a classic flash');
    assert.equal(g.clearWall, true, 'no wall between your eye and the flash');
    assert.deepEqual(g.smokePops, [0, 1], 'a smoke between: no wash from an agent flash, V2.2\'s wash from a classic one');
    assert.equal(g.clearPop, 1, 'the smoke gone: the agent flash washes you');
    assert.deepEqual(g.notes, [['FLASHED BY ENEMY RUSHER! (Turn away to dodge!)'], ['FLASHED BY ENEMY SNIPER! (Turn away to dodge!)'], ['DODGED ENEMY SNIPER FLASH! (Turned away)'],
        ['FLASHED BY ENEMY FLASH! (Turn away to dodge!)'], ['FLASHED BY DUELIST RUSHER CURVEBALL! (Turn away to dodge!)'], ['DODGED HOSTILE CURVEBALL FLASH! (Turned away)']],
        'an agent flash\'s notification names its caster\'s archetype; a classic flash keeps V2.2\'s text');
    assert.deepEqual(g.ranked, ['classic', false, 'flash', false, true], 'Ranked: V2.2\'s throw and dash at once (classic pinned)');
    assert.deepEqual(g.reset, [0, 0, 0], 'agent mode: a new life\'s nextAbilityAt, dashUntil and nextTpAt start at 0');
    assert.equal(g.keep, true, 'classic: activateEnemy keeps nextAbilityAt (V2.2)');

    // no new program and no stall after it all, over real frames
    await frames(20);
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark, 'no new shader program');
    assert.equal(stalls, 0, 'no first-use stall');
    assert.deepEqual(errors, []);
});

// V2.3 (lane, L1): the minimap's bot-hazard rings (tacticalRadar.update). One hazard at a time on pool entry 0, in use
// 4 m beside you, each type in turn (and none): the arcs drawn at the ring's lineWidth 1.3 with their stroke and fill.
// The hazard's ring is what its list adds to the empty one. Every type classic uses (and any unknown one) keeps V2.2's
// colours; only agent mode's 'slow' (BOTUTIL's slow zone, the one writer of that type) draws cold, as its 3D ring and disc.
const RADAR_TYPES = ['none', 'flash', 'sonar', 'mortar', 'smoke', 'teleport', 'slow'];
const RADAR_RINGS = (types) => {
    const pool = tacticalDirector.botHazardsPool, h0 = pool[0];
    const keep = pool.map((hz) => [hz.inUse, hz.type, hz.x, hz.z, hz.radius]);
    if (!tacticalRadar.ctx) tacticalRadar.init();
    const ctx = tacticalRadar.ctx, arc = ctx.arc, out = {};
    let rec = null;
    // (the canvas keeps lineWidth as a float32: 1.3 reads back as 1.2999999523162842)
    ctx.arc = function () { if (rec && Math.abs(this.lineWidth - 1.3) < 1e-6) rec.push([this.strokeStyle, this.fillStyle]); return arc.apply(this, arguments); };
    try {
        for (const hz of pool) hz.inUse = false;
        for (const t of types) {
            if (t !== 'none') { h0.inUse = true; h0.type = t; h0.x = characterController.position.x + 4; h0.z = characterController.position.z; h0.radius = 3.4; }
            rec = [];
            tacticalRadar.lastDrawAt = -1e12;
            tacticalRadar.update(performance.now());
            out[t] = rec;
            rec = null;
            h0.inUse = false;
        }
    } finally {
        ctx.arc = arc;
        pool.forEach((hz, i) => { [hz.inUse, hz.type, hz.x, hz.z, hz.radius] = keep[i]; });
    }
    return out;
};
// the entries of list a that list b lacks (a multiset difference of [stroke, fill] pairs)
function ringsAdded(a, b) {
    const left = b.map((x) => x.join('|')), add = [];
    for (const x of a) { const i = left.indexOf(x.join('|')); if (i >= 0) left.splice(i, 1); else add.push(x); }
    return add;
}

test('minimap (lane, L1): an agent-mode slow zone draws cold; every classic hazard type keeps V2.2\'s ring colours', { timeout: 600000 }, async () => {
    const rings = {};
    for (const [name, file] of [['v22', V22], ['v23', null]]) {
        const b = await boot(file ? { quality: 'low', file } : { quality: 'low' });
        rings[name] = await b.evaluate(`(${RADAR_RINGS.toString()})(${JSON.stringify(RADAR_TYPES)})`);
        assert.deepEqual(b.errors, [], name + ': no page errors');
    }
    const V22_RING = {
        flash: ['#fbbf24', 'rgba(251, 191, 36, 0.22)'], sonar: ['#38bdf8', 'rgba(251, 191, 36, 0.22)'], mortar: ['#ff4655', 'rgba(255, 70, 85, 0.24)'],
        smoke: ['#ff4655', 'rgba(153, 27, 27, 0.36)'], teleport: ['#ff4655', 'rgba(251, 191, 36, 0.22)'], slow: ['#ff4655', 'rgba(251, 191, 36, 0.22)']
    };
    assert.deepEqual(rings.v23.none, rings.v22.none, 'no hazard: the same rings in both builds');
    for (const t of RADAR_TYPES.slice(1)) {
        const a22 = ringsAdded(rings.v22[t], rings.v22.none), a23 = ringsAdded(rings.v23[t], rings.v23.none);
        assert.deepEqual(a22, [V22_RING[t]], `V2.2 draws one ring for a '${t}' hazard, in its colours`);
        if (t === 'slow') assert.deepEqual(a23, [['#7dd3fc', 'rgba(14, 165, 233, 0.22)']], 'V2.3: agent mode\'s slow zone draws cold (its 3D ring 0x7dd3fc, disc 0x0ea5e9)');
        else assert.deepEqual(a23, a22, `V2.3 keeps V2.2's ring for a '${t}' hazard`);
    }
});
