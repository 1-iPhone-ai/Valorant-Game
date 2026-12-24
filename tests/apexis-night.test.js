// The Night Yard: senses, noise, light, drums and the whole mission, run directly in Node.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./apexis-harness.js');

let loaded = null;
/** The yard and a way to make simulations on it. */
function yard() {
    loaded ??= Promise.all([
        load('apexis/src/framework/scene.js'), load('apexis/src/framework/materials.js'), load('apexis/games/nightyard/scene.js'),
        load('apexis/src/physics/world.js'), load('apexis/src/ai/navgrid.js'), load('apexis/games/nightyard/sim.js'),
        load('apexis/games/nightyard/config.js'), load('apexis/src/core/input.js'),
    ]).then(([{ loadScene }, { MATERIALS }, { NIGHT_YARD }, { CollisionWorld }, { NavGrid }, { NightSim }, { NIGHT_CONFIG }, { BIT }]) => {
        const scene = loadScene(NIGHT_YARD, MATERIALS);
        const world = new CollisionWorld(scene.colliders);
        const nav = new NavGrid(world);
        const createSim = (seed = 3, config = NIGHT_CONFIG) => new NightSim({ scene, world, nav, config, seed });
        return { scene, world, nav, createSim, config: NIGHT_CONFIG, BIT };
    });
    return loaded;
}

/** One tick with the given input; a command is what core/input.js would have produced. */
function step(sim, input = {}) {
    const tick = sim.tick + 1;
    return sim.step({ tick, endMs: tick * 1000 / 60, yaw: sim.yaw, pitch: sim.pitch, moveX: 0, moveY: 0, held: 0, pressed: 0, fire: null, ...input });
}

function run(sim, seconds, input = () => ({}), until = () => false) {
    const events = [];
    for (let i = 0; i < seconds * 60 && !until(sim); i++) events.push(...step(sim, input(sim, i)));
    return events;
}

/** Aims from the player's eye at a point. */
function aimAt(sim, p) {
    const e = sim.eye();
    sim.yaw = Math.atan2(-(p.x - e.x), -(p.z - e.z));
    sim.pitch = Math.atan2(p.y - e.y, Math.hypot(p.x - e.x, p.z - e.z));
    return { yaw: sim.yaw, pitch: sim.pitch };
}
const fire = (BIT, sim, aim) => ({ ...aim, held: BIT.fire, pressed: BIT.fire, fire: { ...aim, ms: (sim.tick + 1) * 1000 / 60 } });

test('the yard: every patrol leg is walkable and no drum starts inside anything', async () => {
    const { world, nav, createSim, config } = await yard();
    for (const [i, { route }] of config.sentries.entries()) {
        route.forEach((a, j) => {
            const b = route[(j + 1) % route.length];
            const path = nav.findPath({ x: a[0], y: a[1], z: a[2] }, { x: b[0], y: b[1], z: b[2] });
            assert.ok(path, `sentry ${i} cannot walk leg ${j}`);
        });
    }
    for (const [x, y, z] of config.drums) assert.deepEqual(world.overlaps(x, z, 0.36, y, 0.92, 0.05), [], `drum at ${x},${z}`);
    const sim = createSim();
    assert.equal(sim.stateVector().length, sim.stateNames().length, 'every replayed value has a name');
});

test('light and noise decide what the sentries know', async () => {
    const { createSim, BIT } = await yard();
    // crouched in the dark corner, nobody learns anything
    const hidden = createSim();
    run(hidden, 30, () => ({ held: BIT.crouch }));
    assert.ok(hidden.visibility < 0.05, `the corner is dark (${hidden.visibility})`);
    assert.ok(hidden.units.every((u) => !u.awareness.alert && u.awareness.level < 0.35));
    assert.equal(hidden.health, 100);

    // standing under a floodlight in front of a sentry: seen, and the others are told
    const lit = createSim();
    lit.player.reset({ x: 13.5, y: 0, z: 4 });
    const events = run(lit, 3);
    assert.ok(lit.visibility > 0.9);
    assert.ok(events.some((e) => e.type === 'shout'), 'the one who saw calls out');
    assert.ok(lit.units.filter((u) => u.awareness.alert).length >= 2);
    assert.equal(lit.seenAlert, true);

    // a shot into the sky from the dark: the nearest sentry comes to look, the yard wakes up
    const noisy = createSim();
    run(noisy, 1);
    step(noisy, fire(BIT, noisy, { yaw: noisy.yaw, pitch: 1.2 }));
    run(noisy, 2);
    assert.ok(noisy.units.some((u) => u.phase === 'look' || u.phase === 'investigate'), noisy.units.map((u) => u.phase).join(','));
    assert.equal(noisy.seenAlert, false);
});

test('drums stop bullets and sight, move when shot, and a disturbed drum is heard', async () => {
    const { createSim, world, BIT } = await yard();
    const { coverWorld } = await load('apexis/src/physics/rigid.js');
    const sim = createSim();
    const drum = sim.props.bodies[0];
    const cover = coverWorld(world, sim.props);
    const low = (dz) => ({ x: drum.x, y: 0.5, z: drum.z + dz }), high = (dz) => ({ x: drum.x, y: 1.6, z: drum.z + dz });
    assert.equal(world.lineOfSight(low(1), low(-0.6)), true, 'the yard itself does not block it');
    assert.equal(cover.lineOfSight(low(1), low(-0.6)), false, 'the drum does');
    assert.equal(cover.lineOfSight(high(1), high(-0.6)), true, 'and only as tall as it is');

    sim.player.reset({ x: drum.x, y: 0, z: drum.z + 3 });
    step(sim);
    const events = step(sim, fire(BIT, sim, aimAt(sim, { x: drum.x, y: 0.55, z: drum.z })));
    const shot = sim.shotLog.at(-1);
    assert.equal(shot.result, 'prop');
    assert.equal(shot.first.name, drum.id);
    assert.ok(events.some((e) => e.type === 'impact' && e.prop === drum));
    const from = { x: drum.x, z: drum.z };
    run(sim, 1);
    assert.ok(Math.hypot(drum.x - from.x, drum.z - from.z) > 0.1, 'the bullet shoved it');
    assert.equal(drum.tag, 'player');
});

test('shots on a sentry: cover blocks them, a hit alarms it, taking all three wins', async () => {
    const { createSim, BIT, config } = await yard();
    const sim = createSim();
    const [a, b, c] = sim.units;
    // a container between the player and the sentry
    const place = (unit, x, z) => { unit.body.reset({ x, y: 0, z }); unit.updateParts(); };
    sim.player.reset({ x: 6, y: 0, z: 8 });
    place(a, 6, -2);
    place(b, 15, -12);
    place(c, -13, 12);
    step(sim, fire(BIT, sim, aimAt(sim, { x: 6, y: 1.3, z: -2 })));
    assert.equal(sim.shotLog.at(-1).result, 'blocked');
    assert.equal(sim.shotLog.at(-1).blocked.by, 'container-mid');

    // in the open: the first hit tells it where the shooter is
    sim.player.reset({ x: 12.5, y: 0, z: -2 });
    place(a, 9, -2);
    run(sim, 0.2);
    step(sim, fire(BIT, sim, aimAt(sim, a.parts.find((p) => p.name === 'chest').c)));
    assert.equal(sim.shotLog.at(-1).result, 'body');
    assert.equal(a.awareness.alert, true);
    assert.ok(a.health < config.sentry.health);

    // one headshot each finishes the mission
    for (const unit of sim.units) {
        sim.health = 100;
        unit.health = 1;
        const at = { x: sim.player.x - 3, y: 0, z: sim.player.z };
        place(unit, at.x, at.z);
        run(sim, 0.2);
        step(sim, fire(BIT, sim, aimAt(sim, unit.parts.find((p) => p.name === 'head').c)));
        assert.equal(unit.alive, false, `sentry ${unit.id} is down`);
    }
    assert.equal(sim.phase, 'won');
    assert.equal(sim.stats.kills, 3);
    assert.ok(sim.score >= 3000);
});

test('a yard mission replays tick for tick, with noise, drums and shouting in it', async () => {
    const { createSim, BIT, config } = await yard();
    const { Recorder, verifyReplay } = await load('apexis/src/core/replay.js');
    const { InputPipeline } = await load('apexis/src/core/input.js');
    // sentries that cannot hurt, so the whole recording plays out
    const calm = { ...config, sentry: { ...config.sentry, damage: 0, headDamage: 0 } };
    const sim = createSim(11, calm);
    const recorder = new Recorder({ seed: 11, hz: 60 });
    const input = new InputPipeline();
    input.setView(sim.spawnYaw, 0);
    const events = [];
    const drum = sim.props.bodies[3], from = { x: drum.x, z: drum.z };
    let walking = false;
    for (let i = 1; i <= 60 * 12; i++) {
        const ms = i * 1000 / 60, t = ms - 5;
        const face = (x, y, z) => {
            const e = sim.eye();
            input.setView(Math.atan2(-(x - e.x), -(z - e.z)), Math.atan2(y - e.y, Math.hypot(x - e.x, z - e.z)));
        };
        const push = (type, more) => input.push({ type, t, ms: t, source: 'test', ...more });
        const walk = (on) => { if (on !== walking) { walking = on; push('stick', { mx: 0, my: on ? -1 : 0, lx: 0, ly: 0 }); } };
        // walk to a place that sees a drum, then aim down sights and put a burst into it
        if (i < 240) {
            const far = Math.hypot(sim.player.x + 10, sim.player.z + 3) > 0.4;
            if (far) face(-10, sim.eye().y, -3);
            walk(far);
        }
        if (i === 240) { walk(false); face(drum.x, 0.55, drum.z); }
        if (i === 245) push('down', { action: 'ads' });
        if (i === 270) push('down', { action: 'fire' });
        if (i === 290) push('up', { action: 'fire' });
        const command = input.command(i, ms);
        events.push(...sim.step(command));
        recorder.record(command, sim);
    }
    assert.ok(events.some((e) => e.type === 'impact' && e.prop === drum), 'a drum was hit');
    assert.ok(Math.hypot(drum.x - from.x, drum.z - from.z) > 0.5, 'and moved');
    assert.ok(events.some((e) => e.type === 'shout'), 'a sentry called out');
    assert.ok(events.some((e) => e.type === 'oppShot'), 'and they fired');
    const result = verifyReplay(JSON.parse(JSON.stringify(recorder.toJSON())), (header) => createSim(header.seed, calm));
    assert.deepEqual([result.ok, result.ticks], [true, 60 * 12], JSON.stringify(result.divergence));
    // and the check has teeth: another seed diverges
    const other = verifyReplay(JSON.parse(JSON.stringify(recorder.toJSON())), () => createSim(12, calm));
    assert.equal(other.ok, false);
});

test('feet find the ground on steps, and flat ground is drawn as before', async () => {
    const { createSim, world } = await yard();
    const { humanoidParts } = await load('apexis/src/framework/humanoid.js');
    const pose = { x: 3, y: 0, z: 5, yaw: 0.7, aimPitch: 0.2, walkPhase: 1.3, walkBlend: 0.8, strafe: 0.3 };
    assert.deepEqual(humanoidParts({ ...pose, groundAt: () => 0, lookYaw: 0 }), humanoidParts(pose));

    // astride two steps of the dock stairs, facing along them
    const sim = createSim();
    const [unit] = sim.units;
    unit.body.reset({ x: -12, y: 0.6, z: -1.2 });
    unit.yaw = -Math.PI / 2;
    unit.updateParts();
    const feet = ['footR', 'footL'].map((name) => unit.parts.find((p) => p.name === name));
    const under = feet.map((f) => world.groundAt(f.c.x, f.c.z, 0.06, 1.1).y);
    assert.deepEqual(under.map((y) => y.toFixed(1)).sort(), ['0.3', '0.6'], 'one foot on each step');
    feet.forEach((f, i) => assert.ok(Math.abs(f.c.y - f.half.y - under[i]) < 0.03, `${f.name} stands on its step (${f.c.y - f.half.y} over ${under[i]})`));
    const hips = unit.parts.find((p) => p.name === 'pelvis').c.y - unit.body.y;
    assert.ok(hips < 0.75, `the hips sink for the lower foot (${hips.toFixed(2)})`);
});

test('a sentry on watch turns its head, and it sees where it looks', async () => {
    const { createSim } = await yard();
    const sim = createSim();
    let widest = 0;
    for (let i = 0; i < 60 * 8; i++) {
        step(sim);
        for (const u of sim.units) widest = Math.max(widest, Math.abs(u.headYaw));
    }
    assert.ok(widest > 0.5, `heads sweep (${widest.toFixed(2)} rad)`);

    // the player stands 90 degrees off a sentry's chest, in the open and under a lamp
    const watch = createSim();
    const [unit] = watch.units;
    unit.body.reset({ x: 13.5, y: 0, z: 0 });
    const player = { x: 13.5, y: 0, z: 6, height: 1.8, alive: true };
    unit.yaw = Math.PI / 2; // facing -X, the player is to its left (+Z)
    unit.headYaw = 0;
    unit.think(1, player, 1);
    assert.equal(unit.seen, 0, 'out of the corner of its eye: not seen');
    unit.headYaw = Math.PI / 4;
    unit.think(2, player, 1);
    assert.ok(unit.seen > 0, 'seen once the head turns that way');
    const visor = (yaw) => { unit.headYaw = yaw; unit.updateParts(); return unit.parts.find((p) => p.name === 'visor').c; };
    const ahead = visor(0), turned = visor(Math.PI / 4);
    assert.ok(Math.hypot(turned.x - ahead.x, turned.z - ahead.z) > 0.06, 'and the visor shows it');
});

/** Stands a sentry at (x, z) facing `yaw`, on watch. */
function put(unit, x, z, yaw = 0, y = 0) {
    unit.body.reset({ x, y, z });
    unit.yaw = yaw;
    unit.headYaw = 0;
    unit.path = null;
    unit.timer = 60;
    unit.updateParts();
}
/** The yard with every sentry parked far off along the east fence, out of the way. */
function quiet(sim) {
    sim.units.forEach((u, i) => put(u, 16.5, -12 + i * 1.5, -Math.PI / 2));
    return sim;
}
/** The config with sentries that cannot hurt. */
const harmless = (config) => ({ ...config, sentry: { ...config.sentry, damage: 0, headDamage: 0 } });
const headOf = (unit) => unit.parts.find((p) => p.name === 'head').c;

test('senses: a head over a low wall is seen, crouching dims, and walls damp a noise', async () => {
    const { createSim, config, BIT } = await yard();
    const P = await load('apexis/src/ai/perception.js');
    const { CollisionWorld } = await load('apexis/src/physics/world.js');
    const { makeCollider } = await load('apexis/src/physics/shapes.js');
    const low = new CollisionWorld([makeCollider({ id: 'low', position: [3, 0.7, 6], size: [0.4, 1.4, 2] })]);
    const eye = { x: -5, y: 1.62, z: 6 }, target = { x: 4, y: 0, z: 6, height: 1.8 };
    const over = P.sight(P.DEFAULT_SENSES, eye, -Math.PI / 2, target, low);
    const open = P.sight(P.DEFAULT_SENSES, eye, -Math.PI / 2, target, { lineOfSight: () => true });
    assert.ok(over > 0 && over < open, `only the head shows: ${over} of ${open}`);

    const hidden = createSim();
    run(hidden, 0.5, () => ({ held: BIT.crouch }));
    assert.ok(hidden.visibility < config.ambientLight, `crouched and still in the dark (${hidden.visibility})`);

    const [u] = createSim().units;
    put(u, 6, -2); // the middle container is between it and the noise
    assert.equal(u.hear({ x: 6, y: 1, z: 8, reach: 12 }), false, 'muffled by the container');
    assert.equal(u.hear({ x: 6, y: 1, z: 8, reach: 30 }), true, 'a louder one gets round');
});

test('noise: a running step and a landing are heard, a walking step is not, and a shot wakes every sentry', async () => {
    const { createSim, BIT } = await yard();
    const listen = (input, ticks, first = {}) => {
        const sim = quiet(createSim());
        sim.player.reset({ x: -8, y: 0, z: 13 });
        sim.yaw = Math.PI / 2; // facing -X, away from the sentry
        const [u] = sim.units;
        put(u, -2.5, 13, -Math.PI / 2); // 5.5 m behind the player, facing away
        step(sim, first);
        for (let i = 1; i < ticks; i++) step(sim, input);
        return u.awareness;
    };
    assert.equal(listen({ moveY: 1, held: BIT.walk }, 60).level, 0, 'walking is too quiet from here');
    assert.equal(listen({ moveY: 1 }, 60).source, 'sound', 'running is heard');
    assert.equal(listen({}, 90, { pressed: BIT.jump }).source, 'sound', 'landing is heard');

    const sim = createSim();
    sim.player.reset({ x: -8, y: 0, z: 13 });
    sim.units.forEach((u, i) => put(u, 2 + i * 2, 13, -Math.PI / 2));
    run(sim, 0.3);
    step(sim, fire(BIT, sim, { yaw: 0, pitch: 1.2 }));
    step(sim);
    assert.ok(sim.units.every((u) => u.awareness.level > 0), sim.units.map((u) => u.awareness.level).join(' '));
});

test('drums: a sentry sees less past one, and hears one the player sends into a fence', async () => {
    const { createSim } = await yard();
    const seen = (withDrum) => {
        const sim = quiet(createSim());
        const [u] = sim.units, [drum] = sim.props.bodies;
        put(u, -4, 13, Math.PI / 2); // facing -X
        if (withDrum) { drum.x = -7.4; drum.z = 13; }
        u.think(1, { x: -8, y: 0, z: 13, height: 1.2, alive: true }, 1);
        return u.seen;
    };
    assert.ok(seen(true) > 0 && seen(true) < seen(false), `${seen(true)} of ${seen(false)}`);

    const sim = quiet(createSim());
    const [u] = sim.units, [drum] = sim.props.bodies;
    drum.x = -16.6; drum.y = 0; drum.z = 8; // beside the west fence
    put(u, -12, 8, -Math.PI / 2); // facing away from it
    sim.player.reset({ x: -14, y: 0, z: -14 });
    sim.props.impulse(drum, -30 * 6, 0, 0, 'player');
    run(sim, 1);
    assert.equal(u.awareness.source, 'sound');
});

test('a shout brings a sentry that neither saw nor heard anything', async () => {
    const { createSim } = await yard();
    const sim = createSim();
    sim.player.reset({ x: 13.5, y: 0, z: 4 });
    const [a, b] = sim.units;
    put(a, 13.5, 0, Math.PI); // faces the player
    put(b, -6, -13); // in the shed corner, within a shout but not in sight
    let told = false;
    for (let i = 0; i < 180 && !told; i++) told = step(sim).some((e) => e.type === 'shout');
    assert.ok(told);
    assert.deepEqual([b.phase, b.awareness.source], ['combat', 'alarm']);
});

test('sentries patrol, go to look, hurt the player, and at most two think on a tick', async () => {
    const { createSim, BIT } = await yard();
    const calm = createSim();
    const walked = calm.units.map(() => 0);
    for (let i = 0; i < 60 * 20; i++) {
        const before = calm.units.map((u) => [u.body.x, u.body.z]);
        step(calm, { held: BIT.crouch });
        calm.units.forEach((u, k) => { walked[k] += Math.hypot(u.body.x - before[k][0], u.body.z - before[k][1]); });
    }
    assert.ok(walked.every((d) => d > 5), `patrols (${walked.map((d) => d.toFixed(1))} m)`);

    const noisy = createSim();
    run(noisy, 1);
    let most = 0, count = 0;
    for (const u of noisy.units) { const think = u.think.bind(u); u.think = (...args) => { count++; return think(...args); }; }
    const phases = new Set();
    step(noisy, fire(BIT, noisy, { yaw: noisy.yaw, pitch: 1.2 }));
    for (let i = 0; i < 60 * 6; i++) { count = 0; step(noisy); most = Math.max(most, count); noisy.units.forEach((u) => phases.add(u.phase)); }
    assert.ok(phases.has('investigate'), [...phases].join());
    assert.equal(most, 2, 'the scheduler budget');

    const lit = createSim();
    lit.player.reset({ x: 13.5, y: 0, z: 4 });
    run(lit, 4);
    assert.ok(lit.health < 100, `they shoot and hit (${lit.health})`);
});

test('a sentry taken down before it can call out pays the silent bonus; one that survives has seen you', async () => {
    const { createSim, BIT, config } = await yard();
    const ambush = () => {
        const sim = quiet(createSim(3, harmless(config)));
        const [a] = sim.units;
        sim.player.reset({ x: 12.5, y: 0, z: -2 });
        put(a, 9, -2, Math.PI / 2); // its back to the player
        step(sim);
        step(sim, fire(BIT, sim, aimAt(sim, headOf(a))));
        assert.equal(sim.shotLog.at(-1).result, 'head');
        return [sim, a];
    };
    const [quick, a] = ambush();
    for (let i = 0; i < 8; i++) step(quick);
    const before = quick.score;
    step(quick, fire(BIT, quick, aimAt(quick, headOf(a))));
    assert.equal(a.alive, false);
    const { rules } = config;
    assert.ok(quick.score - before >= 1000 + rules.headshotBonus + rules.silentBonus, `gained ${quick.score - before}`);
    assert.equal(quick.seenAlert, false, 'it never called out');

    const [slow, b] = ambush();
    const events = run(slow, 1.5);
    assert.ok(events.some((e) => e.type === 'shout' && e.unit === b.id), 'left alive, it calls out');
    assert.equal(slow.seenAlert, true);
});

test('after losing the player, sentries search once and go back to their rounds', async () => {
    const { createSim, BIT } = await yard();
    const sim = createSim(3);
    const tick = (input) => { sim.health = 100; return step(sim, input); };
    sim.player.reset({ x: 7, y: 0, z: 5 });
    for (let i = 0; i < 60 * 12 && !sim.units.some((u) => u.awareness.alert); i++) tick();
    assert.ok(sim.units.some((u) => u.awareness.alert), 'seen');
    for (let i = 0; i < 20; i++) tick();
    sim.player.reset({ x: -16, y: 0, z: 14 }); // and gone, crouched in the dark corner
    for (let i = 0; i < 60 * 20; i++) tick({ held: BIT.crouch });
    let shouts = 0;
    for (let i = 0; i < 60 * 20; i++) shouts += tick({ held: BIT.crouch }).filter((e) => e.type === 'shout').length;
    assert.equal(shouts, 0, 'no shout loop');
    assert.deepEqual(sim.units.map((u) => u.phase), ['patrol', 'patrol', 'patrol']);
    assert.ok(sim.units.every((u) => !u.awareness.alert));
});

test('a sentry that loses interest goes back to its round', async () => {
    const { createSim, BIT, config } = await yard();
    const sim = createSim(3, harmless(config));
    run(sim, 1, () => ({ held: BIT.crouch }));
    step(sim, fire(BIT, sim, { yaw: sim.yaw, pitch: 1.2 }));
    run(sim, 60, () => ({ held: BIT.crouch }));
    assert.equal(sim.units.filter((u) => u.phase === 'look').length, 0, sim.units.map((u) => u.phase).join(','));
});

test('a sentry fires at whatever it can see, even a head alone over a crate', async () => {
    const { createSim, BIT, config } = await yard();
    const still = harmless(config);
    for (const seed of [1, 2, 3]) {
        // no spread: every round aimed at what shows gets there
        const sim = createSim(seed, { ...still, sentry: { ...still.sentry, spread: 0, movingSpread: 0 } });
        sim.units.slice(1).forEach((u, i) => put(u, 16.5, -12 + i * 1.5, -Math.PI / 2));
        const [u] = sim.units;
        const player = [-13, 1.2, -4.85], sentry = [-10, 0, -8]; // the small dock crate is between them
        sim.player.reset({ x: player[0], y: player[1], z: player[2] });
        put(u, sentry[0], sentry[2], Math.atan2(-(player[0] - sentry[0]), -(player[2] - sentry[2])), sentry[1]);
        const shots = run(sim, 30, () => ({ held: BIT.crouch })).filter((e) => e.type === 'oppShot');
        assert.ok(shots.length, `seed ${seed}: it sees and shoots (seen ${u.seen.toFixed(2)}, alert ${u.awareness.alert})`);
        assert.equal(shots.filter((e) => e.hit).length, shots.length, `seed ${seed}: at what shows`);
    }
});

test('sentries never stand in one another, and go as near as they can to a place out of reach', async () => {
    const { createSim, BIT, config } = await yard();
    const sim = createSim(3, harmless(config));
    const [a, b, c] = sim.units;
    put(a, -4, 13, 0);
    put(b, 4, 13, 0);
    put(c, 16.5, -12, 0);
    sim.player.reset({ x: -16, y: 0, z: -14 });
    a.alarm({ x: 0, y: 0, z: 13 });
    b.alarm({ x: 0, y: 0, z: 13 });
    let closest = Infinity;
    for (let i = 0; i < 60 * 6; i++) {
        step(sim, { held: BIT.crouch });
        closest = Math.min(closest, Math.hypot(a.body.x - b.body.x, a.body.z - b.body.z));
    }
    assert.ok(closest > 0.45, `they keep apart (${closest.toFixed(2)})`);

    const reach = createSim(3, harmless(config));
    reach.units.slice(1).forEach((u, i) => put(u, 16.5, -12 + i * 1.5, -Math.PI / 2));
    const [u] = reach.units;
    put(u, -9, -10, 0);
    reach.player.reset({ x: -16, y: 0, z: 14 });
    u.alarm({ x: -9, y: 2.5, z: 1 }); // on top of the west container
    run(reach, 4, () => ({ held: BIT.crouch }));
    assert.ok(Math.hypot(u.body.x + 9, u.body.z - 1) < 6, `it walks toward it (${u.body.x.toFixed(1)}, ${u.body.z.toFixed(1)})`);
});

test('walking into drums moves them and never enters them; a pinned drum knocks once', async () => {
    const { createSim, BIT } = await yard();
    const sim = quiet(createSim());
    const [drum] = sim.props.bodies;
    drum.x = -10; drum.z = 8;
    sim.player.reset({ x: -10, y: 0, z: 10 });
    run(sim, 1, () => ({ yaw: 0, moveY: 1 }));
    assert.ok(drum.z < 7, `pushed along (${drum.z.toFixed(2)})`);

    // against the west fence it cannot give way: the walker stops, and it does not rattle
    drum.x = -17.6; drum.z = 8; drum.vx = drum.vz = 0;
    sim.player.reset({ x: -15.5, y: 0, z: 8 });
    let closest = Infinity, thuds = 0;
    for (let i = 0; i < 300; i++) {
        thuds += step(sim, { yaw: Math.PI / 2, moveY: 1 }).filter((e) => e.type === 'thud').length;
        closest = Math.min(closest, Math.hypot(sim.player.x - drum.x, sim.player.z - drum.z));
    }
    assert.ok(closest >= drum.radius + 0.32 - 0.02, `the player stays out of it (${closest.toFixed(2)})`);
    assert.ok(thuds <= 2, `${thuds} thuds while leaning on it`);
});

test('no jump onto a drum puts it through the shed wall, and drums fall off ledges', async () => {
    const { createSim, world, BIT } = await yard();
    const worst = [];
    for (const from of [-4, -3.6, -3.5]) for (let at = 0; at < 40; at++) {
        const sim = quiet(createSim());
        const [drum] = sim.props.bodies;
        drum.x = -6.44; drum.z = -11; // flush against the west shed wall, from inside
        sim.player.reset({ x: from, y: 0, z: -11 });
        run(sim, 1.5, (s, i) => ({ yaw: Math.PI / 2, moveY: 1, pressed: i === 5 + at ? BIT.jump : 0 }));
        if (drum.x < -6.8 || world.overlaps(drum.x, drum.z, drum.radius - 0.01, drum.y, drum.height, 0.05).length) worst.push([from, at, drum.x.toFixed(2)]);
    }
    assert.deepEqual(worst, []);

    // a drum with its middle past the edge of the dock does not hang there
    const sim = quiet(createSim());
    const [drum] = sim.props.bodies;
    drum.x = -10.1; drum.y = 1.2; drum.z = -9; // the dock ends at x = -10.2
    sim.props.wake(drum);
    run(sim, 2);
    assert.ok(drum.y < 0.05, `it drops to the yard (${drum.y.toFixed(2)})`);
});

test('a drum in the corner beside the dock steps falls to the yard', async () => {
    const { createSim } = await yard();
    // between a step face and the west container the pushes close in too slowly for four passes,
    // which once left a drum asleep in mid-air here
    for (const [x, y, z] of [[-10.652, 1.2, -2.247], [-10.394, 0.9, -2.303]]) {
        const sim = quiet(createSim());
        const [drum] = sim.props.bodies;
        Object.assign(drum, { x, y, z });
        sim.props.wake(drum);
        run(sim, 3);
        assert.ok(drum.y < 0.05, `from ${x}, ${y}, ${z} it rests at ${drum.x.toFixed(2)}, ${drum.y.toFixed(2)}, ${drum.z.toFixed(2)}`);
    }
});

test('a sentry taken down on the dock steps does not come to rest out in the air', async () => {
    const { createSim, world } = await yard();
    const air = (p) => p.c.y - (world.groundAt(p.c.x, p.c.z, 0.06, p.c.y)?.y ?? -Infinity);
    const torso = (u) => u.parts.filter((p) => /^(head|chest|pelvis)$/.test(p.name)).map(air);
    const sim = quiet(createSim());
    const [u] = sim.units;
    const fell = (x, z, yaw) => {
        put(u, x, z, yaw, world.groundAt(x, z, 0.32, 1.25).y);
        u.health = 1;
        u.phase = 'patrol';
        u.takeDamage(1000, 60);
        for (let i = 0; i < 60; i++) u.collapse(1 / 60);
        return torso(u);
    };
    // mid-stairs, facing up them: backward would be out over the drop
    assert.ok(Math.max(...fell(-12.75, -1, 0)) < 0.45, `head, chest and hips rest on something: ${fell(-12.75, -1, 0)}`);
    // all over the staircase, the whole torso is in the air in well under a quarter of falls
    let off = 0, all = 0;
    for (let z = -3; z <= -0.4; z += 0.2) for (const x of [-12.75, -12, -11.25]) for (let k = 0; k < 8; k++) {
        if (!world.groundAt(x, z, 0.32, 1.25)) continue;
        all++;
        if (Math.min(...fell(x, z, k * Math.PI / 4)) >= 0.25) off++;
    }
    assert.ok(off < all / 4, `${off} of ${all}`);
});

test('a drum knocked into another is heard whichever comes first in the list', async () => {
    const { world } = await yard();
    const { makeBody, BodySet } = await load('apexis/src/physics/rigid.js');
    for (const swap of [false, true]) {
        const still = makeBody({ id: 'still', x: -10, y: 0, z: 8 });
        const moving = makeBody({ id: 'moving', x: -10, y: 0, z: 9 });
        const set = new BodySet(world, swap ? [moving, still] : [still, moving]);
        set.impulse(moving, 0, 0, -30 * 5, 'player');
        const thuds = [];
        for (let i = 0; i < 30; i++) thuds.push(...set.step(1 / 60));
        assert.deepEqual(thuds.map((t) => t.body.id), ['still'], `order ${swap}`);
        assert.equal(still.tag, 'player', 'whoever moved one moved the other');
    }
});

test('a sentry at the dock edge keeps its footing, and a miss at a hidden sentry is not measured', async () => {
    const { createSim, world, BIT } = await yard();
    const sim = quiet(createSim());
    const [u] = sim.units;
    put(u, -10.25, -9, 0, 1.2); // one foot over the drop to the yard
    const hips = u.parts.find((p) => p.name === 'pelvis').c.y - u.body.y;
    assert.ok(hips > 0.9, `hips stay up (${hips.toFixed(2)})`);

    const { describeShot } = await load('apexis/games/drill/inspector.js');
    const fight = quiet(createSim());
    put(fight.units[0], 6, -2);
    fight.player.reset({ x: 6, y: 0, z: 8 }); // the middle container hides it completely
    step(fight);
    step(fight, fire(BIT, fight, aimAt(fight, { x: 7.4, y: 1.3, z: -2 }))); // beside it, into the container
    const shot = fight.shotLog.at(-1);
    assert.deepEqual([shot.result, shot.first.name], ['miss', 'container-mid']);
    const { verdict } = describeShot(shot, { world, config: fight.config, noun: 'sentry' });
    assert.ok(!/cm from/.test(verdict), verdict);
});

test('the shed echoes, the yard does not, and a knocked drum raises dust', async () => {
    const { roomAt, Presentation } = await load('apexis/games/drill/presentation.js');
    const { config } = await yard();
    assert.equal(roomAt(config.rooms, { x: 0, y: 1.6, z: -12 }), 0.45);
    assert.equal(roomAt(config.rooms, { x: 0, y: 1.6, z: 0 }), 0);

    const { AudioEngine } = await load('apexis/src/platform/audio.js');
    const links = [];
    const node = (name) => ({ name, gain: { value: 0, setTargetAtTime() {} }, threshold: { value: 0 }, buffer: null, connect(to) { links.push([name, to.name]); } });
    class Context {
        constructor() { this.destination = node('out'); this.sampleRate = 100; this.state = 'running'; this.currentTime = 0; }
        createGain() { return node('gain'); }
        createDynamicsCompressor() { return node('limiter'); }
        createConvolver() { return node('convolver'); }
        createBuffer(channels, length) { const data = Array.from({ length: channels }, () => new Float32Array(length)); return { getChannelData: (c) => data[c] }; }
    }
    const audio = new AudioEngine({ AudioContext: Context });
    assert.equal(audio.unlock(), true, audio.error);
    assert.ok(links.some(([from]) => from === 'convolver'), 'the echo reaches the output');

    const { Effects } = await load('apexis/src/render/effects.js');
    const effects = new Effects(7);
    Presentation.prototype.handle.call({ audio: { play() {} }, hud: {}, effects, world: { lineOfSight: () => true } },
        { type: 'thud', x: 0, y: 0.4, z: 0, speed: 3 }, null, { x: 0, y: 1.6, z: 3 });
    assert.ok(effects.particles.length > 0, 'dust');
});

test('a sound at eye height is sought on the ground under it, not on a crate near by', async () => {
    const { createSim } = await yard();
    const [u] = quiet(createSim()).units;
    for (const [x, z] of [[-6, -6], [-8, -5], [9.3, -14.1]]) {
        put(u, 0, 0);
        u.goTo({ x, y: 1.62, z }); // where a shot fired there is heard from
        const end = u.path.at(-1);
        assert.ok(Math.hypot(end.x - x, end.z - z) < 1 && end.y < 0.1, `to ${x}, ${z}: ends at ${end.x}, ${end.y}, ${end.z}`);
    }
});

test('two sentries sent to one spot get there or give up, rather than shove for good', async () => {
    const { createSim, BIT, config } = await yard();
    const sim = quiet(createSim(3, harmless(config)));
    const [a, b] = sim.units;
    sim.player.reset({ x: -16, y: 0, z: 14 });
    for (const [u, degrees] of [[a, 30], [b, 330]]) {
        const angle = degrees * Math.PI / 180;
        put(u, 3 * Math.cos(angle), 4.25 + 3 * Math.sin(angle));
        u.phase = 'investigate';
        u.goTo({ x: 0, y: 0, z: 4.25 });
    }
    run(sim, 15, () => ({ held: BIT.crouch }));
    assert.deepEqual([a.phase, b.phase].filter((p) => p === 'investigate'), [], `${a.body.x}, ${a.body.z} and ${b.body.x}, ${b.body.z}`);
});

test('sentries passing on the dock are not shoved off its edge', async () => {
    const { createSim, BIT, config } = await yard();
    const sim = quiet(createSim(3, harmless(config)));
    const [a, b] = sim.units;
    sim.player.reset({ x: 16, y: 0, z: 14 });
    for (const [u, from, to] of [[a, [-10.25, -4], [-10.25, -11.75]], [b, [-14, -8], [-10.25, -8]]]) {
        put(u, from[0], from[1], 0, 1.2);
        u.phase = 'investigate';
        u.goTo({ x: to[0], y: 1.2, z: to[1] });
    }
    let lowest = Infinity;
    for (let i = 0; i < 60 * 6; i++) { // they meet after about 2 s; neither is back on its round yet
        step(sim, { held: BIT.crouch });
        lowest = Math.min(lowest, a.body.y, b.body.y);
    }
    assert.ok(lowest > 1.1, `both stay on it (${lowest.toFixed(2)})`);
    assert.ok(a.body.z < -10, `the walker gets past (${a.body.z.toFixed(2)})`);
});

test('a sentry that counts itself already there calls out once, not at every shot', async () => {
    const { createSim, BIT, config } = await yard();
    const sim = quiet(createSim(3, harmless(config)));
    const [u] = sim.units;
    put(u, 3, -9.12);
    sim.player.reset({ x: 3, y: 0, z: -8.08 }); // close by, behind the shed post
    u.alarm({ x: 3, y: 0, z: -8.08 });
    u.search();
    let shouts = 0;
    for (let i = 0; i < 360; i++) {
        const events = step(sim, i % 30 === 0 ? fire(BIT, sim, { yaw: 0, pitch: 1.3 }) : { held: BIT.crouch });
        shouts += events.filter((e) => e.type === 'shout' && e.unit === u.id).length;
    }
    assert.ok(shouts <= 2, `${shouts} shouts at 12 shots`);
});

test('a drum pushed off the side of the dock steps rests across the edge, not inside them', async () => {
    const { world } = await yard();
    const { makeBody, BodySet } = await load('apexis/src/physics/rigid.js');
    for (const z of [-1.5, -0.9]) { // the container stands 0.55 m beyond the steps, narrower than a drum
        const drum = makeBody({ id: 'drum', x: -11.1, y: world.groundAt(-11.1, z, 0.05, 1.3).y, z });
        const set = new BodySet(world, [drum]);
        set.impulse(drum, 30 * 4, 0, 0, 'player');
        for (let i = 0; i < 180; i++) set.step(1 / 60);
        const inside = world.overlaps(drum.x, drum.z, drum.radius - 0.01, drum.y, drum.height, 0.05);
        assert.deepEqual(inside.map((o) => o.collider.id), [], `from z ${z}: at ${drum.x.toFixed(2)}, ${drum.y.toFixed(2)}, ${drum.z.toFixed(2)}`);
    }
});

test('a drum wedged beside the dock steps can still be worked loose by walking into it', async () => {
    const { world } = await yard();
    const { makeBody, BodySet } = await load('apexis/src/physics/rigid.js');
    const drum = makeBody({ id: 'drum', x: -10.56, y: 0, z: -1.6 }); // inside both the steps and the container
    const set = new BodySet(world, [drum]);
    const walker = { x: -10.56, y: 0, z: -2.2, radius: 0.32, height: 1.8, vx: 0, vz: 2.6 };
    for (let i = 0; i < 180 && drum.z < -0.4; i++) {
        walker.z = Math.min(walker.z + walker.vz / 60, drum.z - 0.6); // walking south into it
        set.step(1 / 60, [walker]);
    }
    assert.ok(drum.z > -0.6, `out of the slot, at z ${drum.z.toFixed(2)}`);
});

test('a drum going off a ledge is eased clear of it, not snapped sideways', async () => {
    const { world } = await yard();
    const { makeBody, BodySet } = await load('apexis/src/physics/rigid.js');
    let worst = 0;
    for (const speed of [2.2, 2.6, 3, 3.4]) {
        const drum = makeBody({ id: 'drum', x: -10.45, y: 1.2, z: -9 }); // the dock ends at x = -10.2
        const set = new BodySet(world, [drum]);
        set.impulse(drum, 30 * speed, 0, 0);
        for (let i = 0; i < 120; i++) {
            const x = drum.x, before = Math.abs(drum.vx);
            set.step(1 / 60);
            worst = Math.max(worst, Math.abs(drum.x - x) - Math.max(before, Math.abs(drum.vx)) / 60);
        }
        assert.ok(drum.y < 0.05 && !world.overlaps(drum.x, drum.z, drum.radius - 0.01, drum.y, drum.height, 0.05).length, `down and clear (${drum.x.toFixed(2)}, ${drum.y.toFixed(2)})`);
    }
    assert.ok(worst < 0.06, `${worst.toFixed(2)} m in one tick beyond its speed`);
});

test('a near miss on a sentry in view is measured even when cover stopped the bullet', async () => {
    const { createSim, world, BIT, config } = await yard();
    const { describeShot } = await load('apexis/games/drill/inspector.js');
    const sim = createSim(3, harmless(config));
    const [a, b, c] = sim.units, from = [1.22, 2.7], to = [2.99, -10.58];
    put(a, -13, -13);
    put(c, -15.5, -13);
    put(b, to[0], to[1], Math.atan2(-(from[0] - to[0]), -(from[1] - to[1])));
    sim.player.reset({ x: from[0], y: 0, z: from[1] });
    step(sim);
    const d = Math.hypot(to[0] - from[0], to[1] - from[1]), side = [-(to[1] - from[1]) / d, (to[0] - from[0]) / d];
    step(sim, fire(BIT, sim, aimAt(sim, { x: to[0] + side[0] * 0.27, y: 0.91, z: to[1] + side[1] * 0.27 })));
    const shot = sim.shotLog.at(-1);
    assert.deepEqual([shot.result, shot.first.name], ['miss', 'shed-post-east']); // the post is nearer than the sentry
    const { verdict } = describeShot(shot, { world, config: sim.config, noun: 'sentry' });
    assert.match(verdict, /\d+ cm from/);
});

test('a shot fired away from a sentry behind the player gives no distance to it', async () => {
    const { createSim, world, BIT } = await yard();
    const { describeShot } = await load('apexis/games/drill/inspector.js');
    const sim = quiet(createSim());
    put(sim.units[0], 0, 5.5); // 1.5 m behind
    sim.player.reset({ x: 0, y: 0, z: 4 });
    step(sim);
    step(sim, fire(BIT, sim, { yaw: 0, pitch: 0 }));
    const { verdict } = describeShot(sim.shotLog.at(-1), { world, config: sim.config, noun: 'sentry' });
    assert.ok(!/cm from/.test(verdict), verdict);
});

/** Parts joined on a standing figure, and how far apart they are. */
const JOINTS = [['pelvis', 'c', 'belly', 'c'], ['chest', 'c', 'neck', 'a'], ['neck', 'b', 'head', 'c'],
    ['shoulderR', 'c', 'upperArmR', 'a'], ['upperArmR', 'b', 'forearmR', 'a'], ['thighR', 'b', 'shinR', 'a']];
const spread = (parts) => JOINTS.map(([p, at, q, bt]) => {
    const a = parts.find((x) => x.name === p)[at], b = parts.find((x) => x.name === q)[bt];
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
});

test('a sentry falls in one piece beside crates and on the steps, without flipping or sinking', async () => {
    const { createSim, scene, world, config } = await yard();
    const S = await load('apexis/src/physics/shapes.js');
    const sim = quiet(createSim(3, harmless(config)));
    const [u] = sim.units;
    const p = { x: 0, z: 0 };
    const solids = scene.colliders.filter((c) => c.id !== 'floor');
    // beside the lane crate, the shed crate, the crate stack and on the dock steps
    const spots = [[8.3, 9.2, 0.39], [3.17, -11.16, 1.73], [-8.5, -13, 4.71], [-1.6, -0.4, 2.4], [-12, -1.3, 0], [-12, -1.3, Math.PI], [-12, -2.1, Math.PI / 2], [-11.6, -0.9, -Math.PI / 4]];
    for (const [x, z, yaw] of spots) {
        u.place([x, world.groundAt(x, z, 0.25, 1.3).y, z], yaw);
        u.phase = 'patrol';
        u.updateParts();
        u.health = 1;
        const standing = spread(u.parts);
        assert.equal(u.takeDamage(10), true);
        let before = u.parts.map((q) => q.c || q.a), most = 0;
        for (let i = 0; i < 40; i++) {
            u.collapse(1 / 60);
            u.parts.forEach((q, k) => { const c = q.c || q.a; most = Math.max(most, Math.hypot(c.x - before[k].x, c.y - before[k].y, c.z - before[k].z)); });
            before = u.parts.map((q) => q.c || q.a);
        }
        const where = `at ${x}, ${z} facing ${yaw.toFixed(2)}`;
        assert.ok(most < 0.4, `${where}: a part jumps ${most.toFixed(2)} m`);
        spread(u.parts).forEach((d, k) => assert.ok(d - standing[k] < 0.3, `${where}: ${JOINTS[k][0]} and ${JOINTS[k][2]} come apart (${d.toFixed(2)})`));
        const inside = u.parts.filter((q) => q.zone).filter((q) => {
            const m = q.shape === 'capsule' ? { x: (q.a.x + q.b.x) / 2, y: (q.a.y + q.b.y) / 2, z: (q.a.z + q.b.z) / 2 } : q.c;
            return solids.some((c) => S.footprintDistanceSq(c, m.x, m.z, p) < 1e-9 && m.y > c.minY + 0.02 && m.y < S.topAtLocal(c, p.x, p.z) - 0.05);
        }).map((q) => q.name);
        assert.ok(inside.length <= 2, `${where}: inside something: ${inside}`);
    }
});

test('a sentry takes its reaction time before firing, and only fires where it faces', async () => {
    const { createSim, BIT, config } = await yard();
    const start = (cfg) => {
        const sim = createSim(3, cfg);
        sim.units.slice(1).forEach((u, i) => put(u, 16.5, -12 + i * 1.5, -Math.PI / 2));
        sim.player.reset({ x: 13.5, y: 0, z: 4 });
        return [sim, sim.units[0]];
    };
    const [sim, u] = start(harmless(config));
    put(u, 13.5, 0, Math.PI); // facing the player
    let ticks = 0, engaged = null;
    for (let i = 0; i < 600; i++) {
        const events = step(sim, { held: BIT.crouch });
        if (u.phase === 'combat' && engaged === null) engaged = i;
        if (events.some((e) => e.type === 'oppShot')) { ticks = i - engaged; break; }
    }
    assert.ok(ticks >= config.sentry.reactionTime[0] * 60 - 1, `fired ${ticks} ticks after noticing`);

    const still = harmless(config);
    const [away, v] = start({ ...still, sentry: { ...still.sentry, reactionTime: [0, 0] } });
    put(v, 13.5, 0, 0); // its back to the player
    v.alarm({ x: 13.5, y: 0, z: 4 });
    let shots = 0;
    for (let i = 0; i < 90; i++) {
        if (!step(away).some((e) => e.type === 'oppShot')) continue;
        shots++;
        const to = Math.atan2(-(away.player.x - v.body.x), -(away.player.z - v.body.z));
        const off = Math.abs(Math.atan2(Math.sin(to - v.yaw), Math.cos(to - v.yaw)));
        assert.ok(off <= 25 * Math.PI / 180 + 1e-9, `shot ${(off * 180 / Math.PI).toFixed(0)} degrees off (tick ${i})`);
    }
    assert.ok(shots > 0);
});

test('crouched walking is silent close by, and a shout does not reach beyond its radius', async () => {
    const { createSim, BIT } = await yard();
    const sim = quiet(createSim());
    sim.player.reset({ x: -8, y: 0, z: 13 });
    sim.yaw = Math.PI / 2;
    const [u] = sim.units;
    put(u, -10.5, 10.1, 0); // 2.9 m beside the path (beyond the 2.5 m near sense), its back to it
    let steps = 0, most = 0;
    for (let i = 0; i < 90; i++) {
        steps += step(sim, { moveY: 1, held: BIT.crouch }).filter((e) => e.type === 'step' && e.player).length;
        most = Math.max(most, u.awareness.level);
    }
    assert.ok(steps > 0, 'took a step');
    assert.equal(most, 0, `level ${most} from ${u.awareness.source}`);

    const far = createSim();
    far.player.reset({ x: 13.5, y: 0, z: 4 });
    const [a, b, c] = far.units;
    put(a, 13.5, 0, Math.PI);
    put(b, -16, -14);
    put(c, -16, -12);
    let told = false;
    for (let i = 0; i < 180 && !told; i++) told = step(far).some((e) => e.type === 'shout');
    assert.ok(told);
    assert.deepEqual([b.awareness.level, c.awareness.level], [0, 0]);
});

test('a muzzle flash lights the player, and the unseen bonus is only for the unseen', async () => {
    const { createSim, BIT } = await yard();
    const sim = quiet(createSim());
    run(sim, 0.5, () => ({ held: BIT.crouch }));
    assert.ok(sim.visibility < 0.1);
    step(sim, { ...fire(BIT, sim, { yaw: sim.yaw, pitch: 1.2 }), held: BIT.fire | BIT.crouch });
    step(sim, { held: BIT.crouch });
    assert.equal(sim.visibility, 1);

    const bonus = (seenAlert) => { const s = quiet(createSim()); s.stats.shots = 1; s.stats.hits = 1; s.timeLeft = 100; s.seenAlert = seenAlert; return s.bonus('won'); };
    assert.equal(bonus(false) - bonus(true), sim.config.rules.unseenBonus);
});

test('leaning on a drum that cannot give way makes no footsteps', async () => {
    const { createSim } = await yard();
    const sim = quiet(createSim());
    const [drum] = sim.props.bodies;
    drum.x = -17.6; drum.z = 8;
    sim.player.reset({ x: -16.9, y: 0, z: 8 });
    run(sim, 0.5, () => ({ yaw: Math.PI / 2, moveY: 1 }));
    const events = run(sim, 4, () => ({ yaw: Math.PI / 2, moveY: 1 }));
    assert.equal(events.filter((e) => e.type === 'step' && e.player).length, 0);
});
