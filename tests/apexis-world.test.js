// Milestone 1.6 engine systems, run directly in Node: senses, AI scheduling and dynamic props.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./apexis-harness.js');

const near = (actual, expected, tolerance, label = '') =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${label} expected ${expected} ± ${tolerance}, got ${actual}`);

/** A 20 x 20 m floor with one wall across x = 0 from z = -2 to 2, and a ramp down from a ledge. */
async function yard(extra = []) {
    const [{ makeCollider }, { CollisionWorld }] = await Promise.all([load('apexis/src/physics/shapes.js'), load('apexis/src/physics/world.js')]);
    return new CollisionWorld([
        makeCollider({ id: 'floor', position: [0, -0.5, 0], size: [20, 1, 20] }),
        makeCollider({ id: 'wall', position: [0, 1.5, 0], size: [0.4, 3, 4] }),
        ...extra.map((c) => makeCollider(c)),
    ]);
}

test('sight: a cone, shortened in the dark, blocked by walls, and always noticed close up', async () => {
    const { sight, DEFAULT_SENSES: senses, lightAt } = await load('apexis/src/ai/perception.js');
    const world = await yard();
    const eye = { x: -5, y: 1.62, z: 6 };
    const facingEast = -Math.PI / 2; // yaw 0 looks down -Z, positive turns left
    const target = (x, z) => ({ x, y: 0, z, height: 1.8 });
    assert.ok(sight(senses, eye, facingEast, target(5, 6), world) > 0.3, 'ahead and in the open');
    assert.equal(sight(senses, eye, facingEast, target(-9, 6), world), 0, 'behind');
    assert.ok(sight(senses, eye, facingEast, target(-6.5, 6), world) > 0, 'behind but within arm\'s reach');
    assert.equal(sight(senses, { x: -5, y: 1.62, z: 0 }, facingEast, target(5, 0), world), 0, 'through the wall');
    assert.ok(sight(senses, eye, facingEast, target(6, 6), world, 1) > 0, 'lit at 11 m');
    assert.equal(sight(senses, eye, facingEast, target(6, 6), world, 0), 0, 'dark at 11 m');
    assert.ok(sight(senses, eye, facingEast, target(0, 6), world, 1) > sight(senses, eye, facingEast, target(0, 6), world, 0.2), 'light makes it plainer');
    const lamp = [{ position: [0, 3, 0], color: [1, 1, 1], intensity: 30, radius: 8 }];
    assert.ok(lightAt({ x: 1, y: 1, z: 1 }, lamp) > 0.5, 'under the lamp');
    assert.equal(lightAt({ x: 9, y: 1, z: 9 }, lamp, 0.05), 0.05, 'outside its radius only the night');
});

test('hearing and awareness: walls damp sounds, a shot raises suspicion, sight alerts and then fades', async () => {
    const P = await load('apexis/src/ai/perception.js');
    const world = await yard();
    const senses = P.DEFAULT_SENSES;
    const ear = { x: -3, y: 1.6, z: 0 };
    const open = P.hearing(senses, ear, { x: -3, y: 1, z: 6, reach: 10 }, world);
    const walled = P.hearing(senses, ear, { x: 3, y: 1, z: 0, reach: 10 }, world);
    assert.ok(open > 0.3 && walled === 0, `open ${open}, behind the wall ${walled}`);
    assert.ok(P.hearing(senses, ear, { x: 3, y: 1, z: 0, reach: 40 }, world) > 0, 'a gunshot carries round it');

    const a = P.createAwareness();
    assert.equal(P.updateAwareness(a, senses, 0.1, { sounds: [{ strength: 0.5, loud: true, x: 3, y: 1, z: 0 }] }), 'suspicious');
    assert.deepEqual([a.lastKnown.x, a.lastKnown.z, a.source], [3, 0, 'sound']);
    let state;
    for (let i = 0; i < 60; i++) state = P.updateAwareness(a, senses, 1 / 60, { seen: 0.8, target: { x: 1, y: 0, z: 2 } });
    assert.equal(state, 'alert');
    near(a.lastKnown.z, 2, 1e-9);
    for (let i = 0; i < 180; i++) state = P.updateAwareness(a, senses, 1 / 60);
    assert.equal(state, 'alert', 'still on guard after three seconds without contact');
    for (let i = 0; i < 180; i++) state = P.updateAwareness(a, senses, 1 / 60);
    assert.equal(state, 'calm', 'forgotten after about six');
});

test('scheduling: agents take turns within the budget, urgent ones at once, and identically each run', async () => {
    const { Scheduler } = await load('apexis/src/ai/scheduler.js');
    const run = () => {
        const s = new Scheduler({ budget: 2 });
        const ids = Array.from({ length: 6 }, () => s.add(6));
        const log = [];
        for (let tick = 1; tick <= 60; tick++) {
            if (tick === 20) s.wake(ids[5]);
            if (tick === 30) s.setInterval(ids[0], 2);
            log.push(s.due(tick));
        }
        return log;
    };
    const log = run();
    assert.ok(log.every((t) => t.length <= 2), 'never more than the budget');
    for (let id = 1; id < 6; id++) assert.ok(log.flat().filter((x) => x === id).length >= 9, `agent ${id} thinks regularly`);
    assert.ok(log[19].includes(5) || log[20].includes(5), 'woken for the next tick');
    assert.ok(log.slice(30).flat().filter((x) => x === 0).length >= 13, 'the shorter interval applies');
    assert.deepEqual(run(), log);
});

test('props: shoved drums slide and stop, bounce off walls, part from each other, fall off ledges and sleep', async () => {
    const { makeBody, BodySet } = await load('apexis/src/physics/rigid.js');
    const world = await yard([{ id: 'ledge', position: [6, 0.5, 6], size: [4, 1, 4] }]);
    const drum = makeBody({ id: 'a', x: -2, y: 0, z: 0 });
    const set = new BodySet(world, [drum]);
    const run = (n, pushers) => { const events = []; for (let i = 0; i < n; i++) events.push(...set.step(1 / 60, pushers)); return events; };

    set.impulse(drum, 30 * 6, 0, 0); // 6 m/s toward the wall
    const events = run(120);
    assert.ok(events.some((e) => e.type === 'thud'), 'the knock is reported');
    assert.ok(drum.x <= -0.2 - drum.radius + 1e-3, `never inside the wall (x ${drum.x})`);
    assert.ok(drum.asleep && drum.vx === 0, 'comes to rest and sleeps');

    // a character walking into it moves it along and is not inside it afterwards
    const player = { x: drum.x - 0.6, y: 0, z: 0, radius: 0.32, height: 1.8, vx: 0, vz: 0 };
    player.x = drum.x; player.z = drum.z - 0.6; player.vz = 3;
    const from = drum.z;
    for (let i = 0; i < 30; i++) { player.z += 3 / 60; set.step(1 / 60, [player]); const out = set.pushOut(player); if (out) { player.x += out.x; player.z += out.z; } }
    assert.ok(drum.z - from > 1, `pushed along (${(drum.z - from).toFixed(2)} m)`);
    assert.equal(set.pushOut(player), null, 'the player is not left inside it');

    // two drums never end up sharing space
    const other = makeBody({ id: 'b', x: drum.x, y: 0, z: drum.z + 1.5 });
    set.bodies.push(other);
    set.impulse(drum, 0, 0, 30 * 4);
    run(90);
    assert.ok(Math.hypot(drum.x - other.x, drum.z - other.z) >= drum.radius + other.radius - 1e-3, 'parted');
    assert.ok(other.z > drum.z, 'and the second was carried on');

    // off a ledge it falls to the floor
    const high = makeBody({ id: 'c', x: 6, y: 1, z: 6 });
    set.bodies.push(high);
    set.impulse(high, -30 * 7, 0, 0);
    run(120);
    near(high.y, 0, 1e-6, 'on the floor');
    assert.ok(high.x < 4 - high.radius + 1e-6, 'off the ledge');

    // shots find it
    const hit = set.raycast({ x: high.x, y: 0.5, z: high.z - 5 }, { x: 0, y: 0, z: 1 }, 20);
    assert.equal(hit.body, high);
    near(hit.t, 5 - high.radius, 1e-6);
});
