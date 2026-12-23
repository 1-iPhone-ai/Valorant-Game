// The Night Yard: senses, noise, light, drums and the whole mission, run directly in Node.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./apexis-harness.js');

let loaded = null;
/** The yard and a way to make simulations on it. */
function yard() {
    loaded ??= Promise.all([
        load('apexis/src/framework/scene.js'), load('apexis/src/render/materials.js'), load('apexis/games/nightyard/scene.js'),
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
