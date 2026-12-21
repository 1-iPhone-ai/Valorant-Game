#!/usr/bin/env node
'use strict';
// V2.3 (WP8): Bot Utility balance log, 'agent' against 'classic' (design 10: agent mode changes play, so it is measured).
// A tool, not a test. Each run boots the V2.3 build (GAME_FILE to override) fresh at Low quality and drives the game's own
// frame loop on one fixed clock (the same.js driver: its requestAnimationFrame and timers are queued and run here, 1000/60
// ms a frame, performance.now and Date.now on that clock, Math.random seeded), nothing drawn. Wave on Ascent, Bot Skill
// gold, wingmen off, Bot Ability AI on, Agent Identity on, infinite ammo. You never die: the damage the bots deal is
// recorded and not applied. A scripted you strafes (A and D in turn every 1.5 s) and, every 700 ms unless a bot's flash
// has blinded you (its 620 ms wash), aims at the nearest live bot you have seen for at least 250 ms (no wall, no smoke
// between your eye and it, checked every 3 frames) and fires three rounds through the game's own shoot().
// Logged per run (5 minutes of game time by default):
// A skirmish: you at Ascent's start, four bots (standard, rusher, sniper, armored: slots 0-3) on a ring of free spots
// 12-18 m around you, every other bot out; a bot that dies comes back 3 s later on the ring. You strafe within 3 m of
// your spot.
//   dmg/min      damage the bots dealt you a minute (bullets, mortar ticks)
//   ttk          the bots' time to kill you: the game time it takes them to deal 150 (100 health + 50 shield), counted
//                from 0 again after each 150 (mean and median over the run's episodes, seconds)
//   kills/min    bots you killed a minute; yourTtk: from your first hit on a bot's life to its death (mean, seconds)
//   flashed      bot flashes that washed your screen (and the seconds you could not fire); slowed: the seconds you
//                spent slowed by an agent slow zone; casts: hazards by type; agent: BOTUTIL's agent-mode counters
//   byArch       hazards by the caster's archetype and type (hz.caster, else hz.owner); decisions: tryCastBotAbility's
//                decisions (a timer write) by archetype; lives: lives started by archetype (the first ones and each
//                respawn) and their mean length in seconds; teleports: the sniper's (no hazard)
// Modes: classic, agent, and agent-noreset: agent mode with BOTUTIL's per-life timer reset undone (onActivate's
//   nextAbilityAt, dashUntil and nextTpAt = 0 in agent mode; the wrapper puts back what the bot had, as classic keeps
//   it), to measure how much of agent mode's cast count that reset costs in a skirmish where bots die every few seconds.
// V2.3 (lane, review 1): the bots' ability clocks the real-clock frames before the driver left behind (nextAbilityAt, nextTpAt,
//   dashUntil, Enhanced Animations' eaAbil copy, tacticalDirector.lastBotAbilityCastAt) are reset when the driver takes
//   over, in every mode, as same.js does (EP-C): agent-noreset's wrapper put back whatever a boot's real frames had written,
//   so its row changed from run to run (one seed gave dmg/min 177.4 and 234.2). Each mode and seed now runs --repeat times
//   (2 by default) and every row must match (wall time aside): the tool says which differ and exits 1.
// --verbs c41 (default): the roster's bot.verbs as design 10 and the coordinator's C41 table give them (kayo, skye, fade,
//   cypher flashPeek; sage, breach, gekko, tejo, deadlock, vyse, veto slowEntry; omen, viper, clove, harbor, astra, miks
//   smokeChoke), through V23.core.resolve, as EP-A's verbsOf will; --verbs build: the build's own looks only.
// Usage: NODE_PATH=tests/node_modules node tests/tools/bot-balance.js [--modes classic,agent,agent-noreset] [--seeds 20221,4242]
//        [--minutes 5] [--verbs c41|build] [--repeat 2] [--out <file.json>]
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const REPO = path.resolve(__dirname, '..', '..');
const GAME = path.resolve(REPO, process.env.GAME_FILE || 'archive/versions/(V2.3) valorant-fps.html');
const THREE_JS = fs.readFileSync(require.resolve('three/build/three.min.js'));
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : d; };
if (process.argv.indexOf('--help') > 0) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n')); process.exit(0); }
const MODES = arg('modes', 'classic,agent,agent-noreset').split(',');
const SEEDS = arg('seeds', '20221,4242').split(',').map(Number);
const MINUTES = +arg('minutes', 5);
const VERBS = arg('verbs', 'c41');
const OUT = arg('out', null);
const REPEAT = Math.max(1, +arg('repeat', 2));   // V2.3 (lane): each mode and seed this many times; the rows must match
const CHUNK = 1200;

const C41 = { kayo: ['flashPeek'], skye: ['flashPeek'], fade: ['flashPeek'], cypher: ['flashPeek'],
    sage: ['slowEntry'], breach: ['slowEntry'], gekko: ['slowEntry'], tejo: ['slowEntry'], deadlock: ['slowEntry'], vyse: ['slowEntry'], veto: ['slowEntry'],
    omen: ['smokeChoke'], viper: ['smokeChoke'], clove: ['smokeChoke'], harbor: ['smokeChoke'], astra: ['smokeChoke'], miks: ['smokeChoke'] };

// In the page: the driver's queues (same.js's); the game's next frame re-registers into the queue
const QUEUE = () => {
    window.__rafQ = []; window.__timers = []; window.__timerId = 1e6; window.__clock = null;
    window.requestAnimationFrame = (cb) => { __rafQ.push(cb); return __rafQ.length; };
    window.cancelAnimationFrame = () => {};
    const addTimer = (fn, ms, args, every) => {
        const id = ++__timerId;
        const at = (__clock === null ? performance.now() : __clock) + Math.max(0, +ms || 0);
        __timers.push({ id, at, fn, args, every: every ? Math.max(1, +ms || 0) : 0 });
        return id;
    };
    window.setTimeout = (fn, ms, ...args) => addTimer(fn, ms, args, false);
    window.setInterval = (fn, ms, ...args) => addTimer(fn, ms, args, true);
    window.clearTimeout = window.clearInterval = (id) => { const i = __timers.findIndex((t) => t.id === id); if (i >= 0) __timers.splice(i, 1); };
    const ctx = soundFX.ensureContext && soundFX.ensureContext();
    if (ctx) {
        if (soundFX._ensureReverb) soundFX._ensureReverb(ctx);
        if (!soundFX._noiseBuffer || soundFX._noiseBuffer.sampleRate !== ctx.sampleRate) {
            const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = b.getChannelData(0);
            for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
            soundFX._noiseBuffer = b;
        }
    }
};
// In the page: the clock, the match, the scripted you and the records
const PAGE = (cfg) => {
    // the roster's verbs (see the header), read through the resolver BOTUTIL reads
    if (cfg.verbs && typeof V23 !== 'undefined') {
        const real = V23.core.resolve, made = {};
        V23.core.resolve = function (id) {
            const L = real.call(this, id);
            if (!L || !cfg.verbs[id]) return L;
            if (!made[id]) made[id] = Object.assign({}, L, { bot: Object.assign({}, L.bot, { verbs: cfg.verbs[id] }) });
            return made[id];
        };
    }
    // a fixed clock base, past any real boot time, so the float sums of the frame steps are the same in every run
    const T0 = 1e8;
    if (performance.now() >= T0) throw new Error('the page has run longer than the clock base');
    const B = window.__B = { T0, k: 0, dmg: [], washes: 0, blindFrames: 0, slowFrames: 0, kills: [], hits: new Map(), casts: {}, seen: [], shots: 0, errors: [],
        byArch: {}, decisions: {}, lives: {}, lifeFrames: {}, born: [0, 0, 0, 0], teleports: 0 };
    // agent-noreset: BOTUTIL's agent-mode reset in onActivate undone (the timers the bot had come back, as classic keeps them)
    if (cfg.noReset && typeof V23 !== 'undefined') {
        const realAct = V23.util.onActivate;
        V23.util.onActivate = function (a) {
            const n = a.nextAbilityAt, d = a.dashUntil, t = a.nextTpAt;
            try { return realAct.apply(this, arguments); } finally { a.nextAbilityAt = n; a.dashUntil = d; a.nextTpAt = t; }
        };
    }
    // the decisions (a timer write by tryCastBotAbility) by archetype, and the sniper's teleports
    const realTry = tacticalDirector.tryCastBotAbility;
    tacticalDirector.tryCastBotAbility = function (en) {
        const a = en.nextAbilityAt, tp = en.nextTpAt;
        const out = realTry.apply(this, arguments);
        if (a && en.nextAbilityAt !== a) B.decisions[en.archetype] = (B.decisions[en.archetype] || 0) + 1;
        if (en.nextTpAt !== tp) B.teleports++;
        return out;
    };
    let seed = cfg.seed;
    const realStep = window.stepSimulation;
    let inStep = 0;
    window.stepSimulation = function (dt, t) { inStep++; try { return realStep(dt, t); } finally { inStep--; } };
    window.__clock = T0;
    simClock = T0; simAccumulator = 0;
    performance.now = () => (inStep ? simClock : simClock + simAccumulator * 1000);
    Date.now = () => 1.7e12 + performance.now();
    Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    // the sounds' noise draws (soundFX._rand, V2.2's indirection for playNoise, noiseLayer and gunshot) on a stream of
    // their own: which sounds play depends on the audio context's real clock (its state and voices), so on the game's
    // stream they made a classic run differ between two runs of one seed; V23.seeded puts this back after its events
    let sseed = (cfg.seed % 2147483646) + 1;
    soundFX._rand = () => { sseed = (sseed * 48271) % 2147483647; return (sseed - 1) / 2147483646; };
    gameTime = T0; gameClock = T0;
    timingResetPending = true;
    for (const t of __timers) t.at = Math.min(t.at, T0);
    // V2.3 (lane, review 1): the driver takes over: the bots' ability clocks the real-clock frames left (same.js's
    // __resetBotClocks: 0 is 'never set' to tryCastBotAbility), in every mode, so agent-noreset's wrapper, which puts back
    // what a bot had, puts back the same values in every run
    for (const e of enemyObjects) {
        e.nextAbilityAt = 0; e.nextTpAt = 0; e.dashUntil = 0;
        if (typeof e.eaAbil === 'number') e.eaAbil = 0;
    }
    tacticalDirector.lastBotAbilityCastAt = 0;
    // the match: Wave on Ascent, gold, wingmen off, the mode
    tacticalEnhancements.toggleWingmanAI(false);
    if (game.mapPreset !== 'ascent') tacticalDirector.cycleMapPreset('ascent');
    tacticalDirector.setGameMode('wave');
    game.userSettings.botDifficulty = 'gold';
    game.userSettings.infiniteAmmo = true;
    game.userSettings.botUtility = cfg.mode;
    game.botAbilityAI = true;
    // a skirmish: you at the map's start; four bots (one per archetype, slots 0-3) on a ring of free spots 12-18 m around
    // you, every other bot out. A bot that dies comes back 3 s later on the ring (activateEnemy, the game's own; its
    // draws on the seeded stream), and the game's own respawns (a wave's end) put slots 0-3 on the ring too
    const cc = characterController, L = mapLayout();
    const mid = new THREE.Vector3(L.start.x, 0, L.start.z);
    cc.position.set(mid.x, cc.standHeight, mid.z); cc.prevSimPosition.copy(cc.position); if (cc.velocity) cc.velocity.set(0, 0, 0);
    camera.position.copy(cc.position); camera.rotation.set(0, 0, 0, 'YXZ');
    const ring = [];
    for (const r of [12, 15, 18]) for (let a = 0; a < 16; a++) {
        const v = new THREE.Vector3(mid.x + Math.sin(a * Math.PI / 8) * r, 0, mid.z - Math.cos(a * Math.PI / 8) * r), w = v.clone();
        resolveEnemyMapCollision(w, 0.75);
        if (w.distanceTo(v) < 1e-6 && Math.abs(v.x) < 46 && Math.abs(v.z) < 46) ring.push([v.x, v.z]);
    }
    B.ring = ring.length;
    const ringAt = (e) => ring[(e.slot * 5 + e.generation * 3) % ring.length];
    while (enemyObjects.length < 4) createEnemyActor(ENEMY_ARCHETYPE_ORDER[enemyObjects.length % ENEMY_ARCHETYPE_ORDER.length]);
    for (const e of enemyObjects) { e.isActive = false; e.hit = true; e.renderActive = false; if (e.broadKeys) actorBroadphase.remove(e); }
    const place = (e) => {
        const p = ringAt(e), arch = ENEMY_ARCHETYPE_ORDER[e.slot % 4];
        activateEnemy(e, p[0], 0, p[1], arch);
        B.lives[arch] = (B.lives[arch] || 0) + 1; B.born[e.slot] = B.k;
    };
    for (let i = 0; i < 4; i++) place(enemyObjects[i]);
    window.respawnEnemy = function (e) { if (e.slot < 4) place(e); };
    B.deadAt = [0, 0, 0, 0];
    B.place = place;
    game.health = 100; game.shield = 50; game.isDead = false;
    // records: the bots' damage (not applied), the flash washes, your hits and kills
    window.takeDamage = function (amount, pos, source) { B.dmg.push([B.k, amount, source && source.label ? source.label : (source && source.enemy ? 'shot' : 'other')]); };
    const realWash = agentSystem.triggerScreenWash;
    agentSystem.triggerScreenWash = function (c, ms) {
        if (c === 'rgba(255, 251, 235, 0.78)') { B.washes++; B.blindUntil = gameNow() + (ms || 620); }
        return realWash.apply(this, arguments);
    };
    const realDmg = window.damageEnemyActor;
    window.damageEnemyActor = function (enemy) {
        const key = enemy.slot + ':' + enemy.generation, was = enemy.hit;
        if (B.byYou && !B.hits.has(key)) B.hits.set(key, gameNow());
        const out = realDmg.apply(this, arguments);
        if (B.byYou && !was && enemy.hit) B.kills.push([B.k, (gameNow() - B.hits.get(key)) / 1000]);
        return out;
    };
    const eye = new THREE.Vector3(), tgt = new THREE.Vector3(), seenSince = new Map();
    // which bots you can see now (no wall, no smoke between your eye and its chest), and since when (a bot's life)
    const look = (k) => {
        eye.copy(camera.position);
        for (const e of enemyObjects) {
            const key = e.slot + ':' + e.generation;
            if (!e.isActive || e.hit) { seenSince.delete(key); continue; }
            tgt.set(e.mesh.position.x, e.mesh.position.y + 1.3, e.mesh.position.z);
            const d = eye.distanceTo(tgt);
            const vis = d <= 60 && agentSystem.hasWallLineOfSight(eye, tgt, d) && !agentSystem.isBlockedBySmoke(eye, tgt);
            if (!vis) seenSince.delete(key); else if (!seenSince.has(key)) seenSince.set(key, k);
        }
    };
    // aim at the nearest live bot you have seen for 250 ms (your reaction) and fire three rounds (same.js's __aimShoot)
    const aimShoot = (k) => {
        let best = null, bd = 1e9;
        for (const e of enemyObjects) {
            if (!e.isActive || e.hit) continue;
            const since = seenSince.get(e.slot + ':' + e.generation);
            if (since === undefined || k - since < 15) continue;
            const d = e.mesh.position.distanceTo(cc.position);
            if (d < bd) { bd = d; best = e; }
        }
        if (!best) return;
        const dx = best.mesh.position.x - cc.position.x, dz = best.mesh.position.z - cc.position.z, dy = best.mesh.position.y + 1.3 - cc.position.y;
        const yaw = Math.atan2(-dx, -dz), pitch = Math.atan2(dy, Math.hypot(dx, dz));
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
        if (cc.targetRotation) cc.targetRotation.y = yaw;
        B.byYou = true;
        try { for (let i = 0; i < 3; i++) { game.lastShot = 0; shoot(); B.shots++; } } finally { B.byYou = false; }
    };
    window.__drive = (n) => {
        for (let i = 0; i < n; i++) {
            const k = B.k;
            __clock = T0 + k * (1000 / 60);
            game.health = 100; game.shield = 50; game.isDead = false;
            // strafe: A, then D, 1.5 s each; more than 3 m from your spot, the side that leads back to it (the aim turns
            // you, so the strafe alone would drift)
            let side = Math.floor(k / 90) % 2;
            const ox = mid.x - cc.position.x, oz = mid.z - cc.position.z;
            if (Math.hypot(ox, oz) > 3) { const y = camera.rotation.y; side = (ox * Math.cos(y) - oz * Math.sin(y)) > 0 ? 1 : 0; }
            game.keys.a = side === 0; game.keys.d = side === 1;
            const blind = B.blindUntil > gameNow();
            if (blind) B.blindFrames++;
            if (k % 3 === 0) look(k);
            if (k > 0 && k % 42 === 0 && !blind) { try { aimShoot(k); } catch (e) { B.errors.push('shoot: ' + e.message); } }
            for (;;) {
                let best = -1;
                for (let j = 0; j < __timers.length; j++) if (__timers[j].at <= __clock && (best < 0 || __timers[j].at < __timers[best].at || (__timers[j].at === __timers[best].at && __timers[j].id < __timers[best].id))) best = j;
                if (best < 0) break;
                const t = __timers[best];
                if (t.every) t.at += t.every; else __timers.splice(best, 1);
                try { typeof t.fn === 'function' ? t.fn(...(t.args || [])) : (0, eval)(String(t.fn)); } catch (e) { B.errors.push('timer: ' + e.message); }
            }
            const q = __rafQ; __rafQ = [];
            for (const cb of q) { try { cb(__clock); } catch (e) { B.errors.push(k + ': ' + e.message); } }
            // the skirmish's own respawn: 3 s after a death, back on the ring
            for (let j = 0; j < 4; j++) {
                const e = enemyObjects[j];
                if (e.isActive && !e.hit) { B.deadAt[j] = 0; continue; }
                if (!B.deadAt[j]) { B.deadAt[j] = k || 1; const a = ENEMY_ARCHETYPE_ORDER[j % 4]; B.lifeFrames[a] = (B.lifeFrames[a] || 0) + (k - B.born[j]); }
                else if (k - B.deadAt[j] >= 180) { B.place(e); B.deadAt[j] = 0; }
            }
            if (typeof V23 !== 'undefined' && V23.util.playerSpeedMult(gameNow()) < 1) B.slowFrames++;
            const pool = tacticalDirector.botHazardsPool;
            for (let j = 0; j < pool.length; j++) {
                const h = pool[j];
                if (h.inUse && h.startTime !== B.seen[j]) {
                    B.seen[j] = h.startTime; B.casts[h.type] = (B.casts[h.type] || 0) + 1;
                    const by = (h.caster && h.caster.archetype) || (h.owner && h.owner.archetype) || '?', key = by + ' ' + h.type;
                    B.byArch[key] = (B.byArch[key] || 0) + 1;
                }
            }
            B.k++;
        }
        return B.k;
    };
    window.__report = () => {
        const min = B.k / 3600, sum = B.dmg.reduce((t, d) => t + d[1], 0);
        // the bots' time to kill you: episodes of 150 damage
        const ttk = [];
        let acc = 0, from = 0;
        for (const [k, a] of B.dmg) { acc += a; if (acc >= 150) { ttk.push((k - from) / 60); acc = 0; from = k; } }
        const med = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
        const mean = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
        const by = {};
        for (const [, a, l] of B.dmg) by[l] = (by[l] || 0) + a;
        const S = typeof V23 !== 'undefined' ? V23.util._stats : {};
        const agent = {};
        for (const k of ['agent', 'agentReleased', 'agentCancelled', 'agentLost', 'corners', 'chokes', 'pushes', 'peekFlashes', 'slows', 'flashBlocked']) agent[k] = S[k];
        // the lives' mean length (a life still going at the end counts to the end)
        const lifeS = {};
        for (let j = 0; j < 4; j++) {
            const a = ENEMY_ARCHETYPE_ORDER[j % 4], e = enemyObjects[j];
            const fr = (B.lifeFrames[a] || 0) + (e.isActive && !e.hit ? B.k - B.born[j] : 0);
            lifeS[a] = B.lives[a] ? +(fr / 60 / B.lives[a]).toFixed(2) : null;
        }
        return { frames: B.k, minutes: +min.toFixed(3), dmgPerMin: +(sum / min).toFixed(1), dmgBy: by, ttkMean: mean(ttk) && +mean(ttk).toFixed(2), ttkMedian: med(ttk) && +med(ttk).toFixed(2), ttkEpisodes: ttk.length,
            killsPerMin: +(B.kills.length / min).toFixed(2), yourTtkMean: mean(B.kills.map((x) => x[1])) && +mean(B.kills.map((x) => x[1])).toFixed(2), kills: B.kills.length, shots: B.shots,
            flashed: B.washes, flashedS: +(B.blindFrames / 60).toFixed(2), slowedS: +(B.slowFrames / 60).toFixed(2), casts: B.casts, agent, errors: B.errors.slice(0, 5),
            hazards: Object.values(B.casts).reduce((t, n) => t + n, 0), byArch: B.byArch, decisions: B.decisions, teleports: B.teleports, lives: B.lives, lifeS,
            programs: [renderer.info.programs.length, perfTelemetry.programWatermark, perfTelemetry.firstUseStalls] };
    };
    return T0;
};

async function run(browser, mode, seed) {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 180 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => { window.__skipMainMenu = true; Element.prototype.requestPointerLock = function () {}; document.exitPointerLock = function () {}; });
    await page.route('https://cdnjs.cloudflare.com/**', (r) => r.fulfill({ body: THREE_JS, contentType: 'application/javascript' }));
    await page.route((url) => !url.href.startsWith('file:') && !url.href.startsWith('https://cdnjs.cloudflare.com'), (r) => r.abort());
    await page.goto('file://' + GAME, { timeout: 300000 });
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 300000 });
    await page.evaluate(() => setQualitySettings('low'));
    const f0 = await page.evaluate(() => frameIndex);
    await page.waitForFunction((f0) => frameIndex >= f0 + 12, f0, { timeout: 120000, polling: 50 });
    await page.evaluate(QUEUE);
    for (let i = 0; i < 600 && !(await page.evaluate(() => __rafQ.length > 0)); i++) await new Promise((r) => setTimeout(r, 50));
    await page.evaluate(PAGE, { mode: mode === 'agent-noreset' ? 'agent' : mode, noReset: mode === 'agent-noreset', seed, verbs: VERBS === 'c41' ? C41 : null });
    // nothing drawn: drawing changes nothing the log reads, and it is most of a frame's time
    await page.evaluate(() => { renderer.render = function () {}; });
    const total = Math.round(MINUTES * 3600), t = Date.now();
    for (let k = 0; k < total; k += CHUNK) await page.evaluate((n) => __drive(n), Math.min(CHUNK, total - k));
    const rep = await page.evaluate(() => __report());
    rep.wallS = Math.round((Date.now() - t) / 1000);
    rep.pageErrors = errors.slice(0, 5);
    await ctx.close();
    return rep;
}

(async () => {
    const browser = await chromium.launch({ args: LAUNCH_ARGS });
    const out = { build: path.basename(GAME), minutes: MINUTES, verbs: VERBS, repeat: REPEAT, runs: [], repeats: [], mismatches: [] };
    // V2.3 (lane): a row without its wall time (the rest must match between repeats)
    const row = (r) => JSON.stringify(Object.assign({}, r, { wallS: undefined }));
    for (const seed of SEEDS) for (const mode of MODES) for (let rep = 0; rep < REPEAT; rep++) {
        const r = await run(browser, mode, seed);
        r.mode = mode; r.seed = seed;
        if (rep > 0) {
            const first = out.runs.find((x) => x.mode === mode && x.seed === seed);
            const same = row(first) === row(r);
            out.repeats.push({ mode, seed, rep, same, wallS: r.wallS });
            console.log(`${mode.padEnd(13)} seed ${seed}: repeat ${rep} ${same ? 'matches' : 'DIFFERS: dmg/min ' + r.dmgPerMin + ', ttk ' + r.ttkMean + ', kills ' + r.kills} [${r.wallS} s]`);
            if (!same) out.mismatches.push({ mode, seed, rep, first: JSON.parse(row(first)), again: JSON.parse(row(r)) });
            continue;
        }
        out.runs.push(r);
        console.log(`${mode.padEnd(13)} seed ${seed}: dmg/min ${r.dmgPerMin} (${JSON.stringify(r.dmgBy)}), ttk ${r.ttkMean} s mean / ${r.ttkMedian} median (${r.ttkEpisodes}), ` +
            `kills/min ${r.killsPerMin}, your ttk ${r.yourTtkMean} s, flashed ${r.flashed} (${r.flashedS} s), slowed ${r.slowedS} s, hazards ${r.hazards} ${JSON.stringify(r.casts)}, ` +
            `byArch ${JSON.stringify(r.byArch)}, decisions ${JSON.stringify(r.decisions)}, teleports ${r.teleports}, lives ${JSON.stringify(r.lives)} (mean s ${JSON.stringify(r.lifeS)}), agent ${JSON.stringify(r.agent)}, ` +
            `programs ${JSON.stringify(r.programs)}, errors ${JSON.stringify(r.errors.concat(r.pageErrors))} [${r.wallS} s]`);
    }
    // the means over the seeds, agent against classic
    const avg = (mode, k) => { const rs = out.runs.filter((r) => r.mode === mode && r[k] != null); return rs.length ? rs.reduce((t, r) => t + r[k], 0) / rs.length : null; };
    out.summary = {};
    for (const mode of MODES) out.summary[mode] = Object.fromEntries(['dmgPerMin', 'ttkMean', 'ttkMedian', 'killsPerMin', 'yourTtkMean', 'flashed', 'flashedS', 'slowedS', 'hazards'].map((k) => [k, avg(mode, k) == null ? null : +avg(mode, k).toFixed(2)]));
    // the hazards by archetype and type, summed over the seeds, a row per mode
    for (const mode of MODES) {
        const t = {};
        for (const r of out.runs.filter((x) => x.mode === mode)) for (const [k, n] of Object.entries(r.byArch || {})) t[k] = (t[k] || 0) + n;
        out.summary[mode].byArch = Object.fromEntries(Object.entries(t).sort());
        const d = {};
        for (const r of out.runs.filter((x) => x.mode === mode)) for (const [k, n] of Object.entries(r.decisions || {})) d[k] = (d[k] || 0) + n;
        out.summary[mode].decisions = Object.fromEntries(Object.entries(d).sort());
    }
    console.log('summary', JSON.stringify(out.summary));
    if (OUT) fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
    await browser.close();
    if (out.mismatches.length) { console.error(`rows differ between repeats: ${out.mismatches.map((m) => m.mode + ' seed ' + m.seed).join(', ')}`); process.exitCode = 1; }
})().catch((e) => { console.error(e); process.exit(1); });
