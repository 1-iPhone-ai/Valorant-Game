// APEXIS engine and drill logic, run directly in Node (no browser, no game build).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, load } = require('./apexis-harness.js');

const near = (actual, expected, tolerance = 1e-6, label = '') =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${label} expected ${expected} ± ${tolerance}, got ${actual}`);

async function court() {
    const [{ loadScene }, { MATERIALS }, { TRAINING_COURT }, { CollisionWorld }, { NavGrid }, { DrillSim }, { DRILL_CONFIG }] = await Promise.all([
        load('apexis/src/framework/scene.js'), load('apexis/src/framework/materials.js'), load('apexis/games/drill/arena.js'),
        load('apexis/src/physics/world.js'), load('apexis/src/ai/navgrid.js'), load('apexis/games/drill/sim.js'),
        load('apexis/games/drill/config.js'),
    ]);
    const scene = loadScene(TRAINING_COURT, MATERIALS);
    const world = new CollisionWorld(scene.colliders);
    const nav = new NavGrid(world);
    const createSim = (seed = 3, config = DRILL_CONFIG) => new DrillSim({ scene, world, nav, config, seed });
    return { scene, world, nav, createSim, config: DRILL_CONFIG };
}

test('handles never alias a destroyed entity, and scopes release in reverse order', async () => {
    const { EntityRegistry, NULL_HANDLE } = await load('apexis/src/core/entities.js');
    const { Scope } = await load('apexis/src/core/ownership.js');
    const registry = new EntityRegistry();
    const a = registry.create(), b = registry.create();
    assert.ok(a !== b && a !== NULL_HANDLE);
    assert.equal(registry.destroy(a), true);
    assert.equal(registry.destroy(a), false);
    const reused = registry.create();
    assert.ok(reused !== a && registry.isAlive(reused) && !registry.isAlive(a), 'the slot is reused under a new handle');
    assert.equal(registry.count, 2);
    assert.equal(registry.isAlive(NULL_HANDLE), false);

    const released = [];
    const scope = new Scope('test');
    scope.own(() => released.push('first'));
    scope.own({ destroy: () => released.push('second') });
    scope.own(() => { throw new Error('broken disposer'); });
    assert.throws(() => scope.dispose(), /1 disposal error/);
    assert.deepEqual(released, ['second', 'first'], 'one failure does not stop the rest');
    assert.equal(scope.size, 0);
    scope.dispose(); // a second dispose does nothing
    assert.throws(() => scope.own(() => {}), /already disposed/);
});

test('math: rotations, angles and matrices round-trip', async () => {
    const m = await load('apexis/src/core/math.js');
    for (const [yaw, pitch] of [[0, 0], [1.2, 0.4], [-2.8, -1.1], [3.1, 1.5]]) {
        const d = m.directionFromAngles(m.vec3(), yaw, pitch);
        near(Math.hypot(d.x, d.y, d.z), 1);
        const back = m.anglesFromDirection(d);
        near(m.wrapAngle(back.yaw - yaw), 0);
        near(back.pitch, pitch);
        // the camera's forward axis under the same angles
        const f = m.quatRotate(m.vec3(), m.quatFromYawPitchRoll(m.quat(), yaw, pitch), m.vec3(0, 0, -1));
        near(f.x, d.x); near(f.y, d.y); near(f.z, d.z);
    }
    near(Math.abs(m.wrapAngle(Math.PI * 3)), Math.PI);
    const t = m.mat4Compose(m.mat4(), 1, 2, 3, m.quatFromYawPitchRoll(m.quat(), 0.7, 0.3), 2, 3, 4);
    const inverse = m.mat4Invert(m.mat4(), t);
    const product = m.mat4Multiply(m.mat4(), t, inverse);
    for (let i = 0; i < 16; i++) near(product[i], i % 5 === 0 ? 1 : 0, 1e-5, `element ${i}`);
    for (const zeroToOne of [false, true]) {
        const p = m.mat4Perspective(m.mat4(), 1.2, 16 / 9, 0.1, 100, zeroToOne);
        const depth = (z) => m.mat4TransformPoint(m.vec3(), p, m.vec3(0, 0, z)).z;
        near(depth(-0.1), zeroToOne ? 0 : -1, 1e-5);
        near(depth(-100), 1, 1e-5);
    }
});

test('clock: a fixed grid at any frame rate, bounded catch-up, no backlog after pause', async () => {
    const { FixedClock } = await load('apexis/src/core/clock.js');
    const ends = (hz, until) => {
        const clock = new FixedClock();
        const out = [];
        for (let i = 0; ; i++) {
            const now = 1000 + i * (1000 / hz);
            if (now > until) return out;
            for (const t of clock.advance(now)) out.push(t.endMs);
        }
    };
    const reference = ends(60, 3000);
    assert.equal(reference.length, 120);
    for (const hz of [30, 120, 144, 240]) {
        const other = ends(hz, 3000);
        assert.equal(other.length, reference.length, `${hz} Hz tick count`);
        other.forEach((v, i) => near(v, reference[i], 1e-6, `${hz} Hz tick ${i}`));
    }
    const clock = new FixedClock();
    clock.advance(0);
    assert.equal(clock.advance(1000).length, 4, 'a one-second stall runs four ticks');
    near(clock.droppedMs, 1000 - 4000 / 60, 1e-6);
    assert.equal(clock.droppedFrames, 1);
    clock.pause();
    assert.equal(clock.advance(60000).length, 0);
    clock.resume(60000);
    assert.equal(clock.advance(60016.7).length, 1, 'only the time since resuming is simulated');
});

test('random streams: seeded, independent and restorable', async () => {
    const { Rng } = await load('apexis/src/core/rng.js');
    const a = new Rng(42, 'spread'), b = new Rng(42, 'spread'), other = new Rng(42, 'recoil');
    const first = Array.from({ length: 8 }, () => a.nextUint32());
    assert.deepEqual(Array.from({ length: 8 }, () => b.nextUint32()), first);
    assert.notDeepEqual(Array.from({ length: 8 }, () => other.nextUint32()), first);
    const state = a.getState();
    const next = Array.from({ length: 5 }, () => a.next());
    b.setState(state);
    assert.deepEqual(Array.from({ length: 5 }, () => b.next()), next);
    assert.ok(next.every((v) => v >= 0 && v < 1));
});

test('input: order within a tick, aim captured at the press, stale presses dropped, reset releases', async () => {
    const { InputPipeline, BIT, MOUSE_RADIANS_PER_COUNT } = await load('apexis/src/core/input.js');
    const input = new InputPipeline();
    input.command(0, 0);
    input.push({ t: 5, type: 'look', dx: 100, dy: 0 });
    input.push({ t: 6, type: 'down', action: 'fire', source: 'mouse' });
    input.push({ t: 7, type: 'look', dx: 100, dy: 0 });
    const c = input.command(1, 16.7);
    near(c.fire.yaw, -100 * MOUSE_RADIANS_PER_COUNT, 1e-9, 'fire uses the aim at the press');
    near(c.yaw, -200 * MOUSE_RADIANS_PER_COUNT, 1e-9);
    assert.ok(c.pressed & BIT.fire && c.held & BIT.fire);
    // two sources holding one action: releasing one keeps it held
    input.push({ t: 20, type: 'down', action: 'fire', source: 'pad' });
    input.push({ t: 21, type: 'up', action: 'fire', source: 'mouse' });
    const d = input.command(2, 33.4);
    assert.ok(d.held & BIT.fire);
    assert.equal(d.pressed & BIT.fire, 0, 'no new press while already held');
    input.push({ t: 40, type: 'reset' });
    assert.equal(input.command(3, 50).held, 0);
    // a press that waited out a stall is not replayed
    input.push({ t: 100, type: 'down', action: 'fire', source: 'mouse' });
    const late = input.command(4, 400);
    assert.equal(late.pressed, 0);
    assert.equal(late.fire, null);
});

test('a polled controller press is simulated by the frame that reads it, even after a stall', async () => {
    const { InputPipeline, BIT } = await load('apexis/src/core/input.js');
    const { FixedClock } = await load('apexis/src/core/clock.js');
    for (const hz of [60, 144, 240]) {
        const clock = new FixedClock(), input = new InputPipeline();
        let now = 1000, waited = 0, fired = null;
        clock.advance(now);
        for (let frame = 0; frame < 40 && !fired; frame++) {
            now += frame === 20 ? 600 : 1000 / hz; // one long stall, then the press is seen
            if (frame === 20) input.push({ t: clock.inputStamp(now), ms: now, type: 'down', action: 'fire', source: 'pad' });
            for (const tick of clock.advance(now)) {
                const command = input.command(tick.tick, tick.endMs);
                if (command.pressed & BIT.fire) fired = { waited, ms: command.fire.ms, now };
            }
            if (frame >= 20) waited++;
        }
        assert.ok(fired, `${hz} Hz: the press fires`);
        assert.equal(fired.waited, 0, `${hz} Hz: in the frame that read it`);
        assert.equal(fired.ms, fired.now, 'and reports the time it was read');
    }
});

test('input traces give the same shots and state at 30, 60, 144 and 240 frames per second', async () => {
    const { InputPipeline } = await load('apexis/src/core/input.js');
    const { FixedClock } = await load('apexis/src/core/clock.js');
    const { hashInts } = await load('apexis/src/core/hash.js');
    const { createSim } = await court();

    // tap, sustained fire, bursts, rapid aim changes, reload interrupted by a press, mouse look
    const trace = [];
    const press = (t, action, ms) => { trace.push({ t, type: 'down', action, source: 'trace' }); trace.push({ t: t + ms, type: 'up', action, source: 'trace' }); };
    press(1500.4, 'fire', 30);
    press(2000.4, 'fire', 1200);
    for (let i = 0; i < 3; i++) press(3500.4 + i * 300, 'fire', 220);
    for (let i = 0; i < 8; i++) press(4500.4 + i * 70, 'ads', 35);
    press(5200.4, 'reload', 20);
    press(5600.4, 'fire', 60);
    for (let t = 1100.4; t < 6000; t += 8) trace.push({ t, type: 'look', dx: Math.sin(t / 300) * 6, dy: Math.cos(t / 500) });
    trace.sort((a, b) => a.t - b.t);

    const run = (frameTimes) => {
        const sim = createSim(3), input = new InputPipeline(), clock = new FixedClock();
        input.setView(sim.spawnYaw, 0);
        let next = 0;
        const hashes = [];
        for (const now of frameTimes) {
            while (next < trace.length && trace[next].t <= now) input.push(trace[next++]);
            for (const tick of clock.advance(now)) {
                sim.step(input.command(tick.tick, tick.endMs));
                if (sim.tick <= 290) hashes.push(hashInts(sim.stateVector()));
            }
        }
        const shots = sim.shotLog.filter((s) => s.result !== 'refused' && s.tick <= 290).map((s) => [s.tick, s.result]);
        return { hashes, shots, ammo: sim.weapon.ammo };
    };
    const at = (hz) => Array.from({ length: Math.ceil(5.2 * hz) + 1 }, (_, i) => 1000 + i * (1000 / hz));
    const jittered = () => { // irregular frames from 4 to 40 ms
        const times = [1000];
        let x = 12345;
        while (times[times.length - 1] < 6200) {
            x = (Math.imul(x, 1103515245) + 12345) >>> 0;
            times.push(times[times.length - 1] + 4 + (x % 36));
        }
        return times;
    };
    const reference = run(at(60));
    assert.ok(reference.shots.length >= 14, `the trace should fire (got ${reference.shots.length})`);
    for (const [name, times] of [['30 Hz', at(30)], ['144 Hz', at(144)], ['240 Hz', at(240)], ['irregular', jittered()]]) {
        const other = run(times);
        assert.deepEqual(other.shots.slice(0, reference.shots.length), reference.shots, `${name}: shot ticks and results`);
        const n = Math.min(reference.hashes.length, other.hashes.length);
        assert.ok(n >= 250, `${name}: enough ticks compared (${n})`);
        assert.deepEqual(other.hashes.slice(0, n), reference.hashes.slice(0, n), `${name}: state per tick`);
    }
});

test('a controller trace gives the same shots at 60, 144 and 240 frames per second, within a poll of them otherwise', async () => {
    const { InputPipeline } = await load('apexis/src/core/input.js');
    const { FixedClock } = await load('apexis/src/core/clock.js');
    const { createSim } = await court();

    // buttons held [index, from, to] and the right stick [from, to, x, y], in ms: a tap, sustained fire,
    // bursts, rapid aiming down sights, a reload interrupted by the trigger, and aiming moves
    const holds = [[7, 1500, 1530], [7, 2000, 3200], [7, 3500, 3720], [7, 3800, 4020], [7, 4100, 4320],
        ...Array.from({ length: 6 }, (_, i) => [6, 4500 + i * 120, 4560 + i * 120]), [2, 5200, 5250], [7, 5600, 5660]];
    const turns = [[1100, 1400, 0.9, 0], [2100, 2900, 0, 0.5], [3300, 3450, -0.7, 0], [4700, 5100, 0.5, -0.4]];
    const run = async (frameTimes) => {
        const sim = createSim(3), input = new InputPipeline(), clock = new FixedClock();
        input.setView(sim.spawnYaw, 0);
        const pad = fakePad();
        let now = frameTimes[0];
        const { pads } = await gamepads([pad], { emit: (e) => input.push(e) }, () => now);
        for (now of frameTimes) {
            pad.buttons = pad.buttons.map((_, i) => {
                const down = holds.some(([button, from, to]) => button === i && now >= from && now < to);
                return { pressed: down, value: down ? 1 : 0 };
            });
            const turn = turns.find(([from, to]) => now >= from && now < to);
            pad.axes = [0, 0, turn ? turn[2] : 0, turn ? turn[3] : 0];
            pads.poll(now, clock.inputStamp(now));
            for (const tick of clock.advance(now)) sim.step(input.command(tick.tick, tick.endMs));
        }
        return { shots: sim.shotLog.filter((s) => s.result !== 'refused').map((s) => s.tick), yaw: input.yaw, pitch: input.pitch };
    };
    const at = (hz) => Array.from({ length: Math.ceil(5.4 * hz) + 1 }, (_, i) => 1000 + i * (1000 / hz));
    const irregular = [1000]; // frames from 4 to 40 ms
    for (let x = 12345; irregular[irregular.length - 1] < 6400;) {
        x = (Math.imul(x, 1103515245) + 12345) >>> 0;
        irregular.push(irregular[irregular.length - 1] + 4 + (x % 36));
    }

    const reference = await run(at(60));
    assert.ok(reference.shots.length >= 20, `the trace should fire (got ${reference.shots.length})`);
    const cadence = Math.min(...reference.shots.slice(1).map((t, i) => t - reference.shots[i]));
    for (const hz of [144, 240]) {
        const other = await run(at(hz));
        assert.deepEqual(other.shots, reference.shots, `${hz} Hz: the same ticks`);
        near(other.yaw, reference.yaw, 1e-9, `${hz} Hz yaw`);
        near(other.pitch, reference.pitch, 1e-9, `${hz} Hz pitch`);
    }
    // a pad is only read once a frame, so slower or uneven frames move each press and release a little
    const slow = await run(at(30));
    assert.equal(slow.shots.length, reference.shots.length, '30 Hz: the same number of shots');
    slow.shots.forEach((tick, i) => assert.ok(Math.abs(tick - reference.shots[i]) <= 2, `30 Hz shot ${i}: tick ${tick}, at 60 Hz ${reference.shots[i]}`));
    near(slow.yaw, reference.yaw, 0.05, '30 Hz yaw');
    near(slow.pitch, reference.pitch, 0.05, '30 Hz pitch');
    const uneven = await run(irregular);
    assert.ok(Math.abs(uneven.shots.length - reference.shots.length) <= 2, `irregular: ${uneven.shots.length} shots against ${reference.shots.length}`);
    assert.ok(uneven.shots.slice(1).every((t, i) => t - uneven.shots[i] >= cadence), 'irregular: never faster than the weapon');
    near(uneven.yaw, reference.yaw, 0.1, 'irregular yaw');
    near(uneven.pitch, reference.pitch, 0.1, 'irregular pitch');
});

test('a release or a tap during a frame stall fires nothing afterwards', async () => {
    const { InputPipeline } = await load('apexis/src/core/input.js');
    const { FixedClock } = await load('apexis/src/core/clock.js');
    const { createSim } = await court();
    const run = (events) => {
        const sim = createSim(3), input = new InputPipeline(), clock = new FixedClock();
        const queue = [...events];
        for (let now = 1000; now < 4500; now += 1000 / 60) {
            if (now > 2500 && now < 3000) continue; // half a second without a frame
            while (queue.length && queue[0].t <= now) input.push(queue.shift());
            for (const tick of clock.advance(now)) sim.step(input.command(tick.tick, tick.endMs));
        }
        return { shots: sim.shotLog.filter((s) => s.result !== 'refused'), dropped: clock.droppedMs };
    };
    const held = run([{ t: 2200, type: 'down', action: 'fire', source: 't' }, { t: 2700, type: 'up', action: 'fire', source: 't' }]);
    assert.ok(held.dropped > 300, 'the stall drops simulation time instead of replaying it');
    assert.ok(held.shots.length >= 3);
    assert.ok(held.shots.every((s) => s.tickEndMs <= 2700), 'no shot is simulated after the release');
    const tap = run([{ t: 2600, type: 'down', action: 'fire', source: 't' }, { t: 2650, type: 'up', action: 'fire', source: 't' }]);
    assert.equal(tap.shots.length, 0, 'a tap that is 300 ms old when simulated is dropped');
});

test('weapon: exact cadence, magazine, reload commit, cancel and recovery', async () => {
    const { createWeaponState, stepWeapon, spreadDegrees } = await load('apexis/src/framework/weapon.js');
    const { Rng } = await load('apexis/src/core/rng.js');
    const { DRILL_CONFIG } = await load('apexis/games/drill/config.js');
    const def = DRILL_CONFIG.weapon;
    const dt = 1 / 60;
    const w = createWeaponState(def);
    const rng = new Rng(1, 's'), recoilRng = new Rng(1, 'r');
    let time = 0;
    const step = (over = {}) => {
        time += dt;
        return stepWeapon(def, w, { time, pressed: false, held: false, ads: false, reload: false, speed: 0, runSpeed: 5.4, airborne: false, crouch: 0, aimYaw: 0, aimPitch: 0, pressAim: null, canAct: true, rng, recoilRng, ...over }, dt);
    };
    const shotTimes = [];
    for (let i = 0; i < 120; i++) if (step({ held: true, pressed: i === 0 }).shot) shotTimes.push(time);
    assert.equal(shotTimes.length, 20, '600 rounds per minute over two seconds');
    near((shotTimes.at(-1) - shotTimes[0]) / (shotTimes.length - 1), def.fireInterval, 0.001);
    assert.ok(w.recoilPitch > 0.02 && w.sprayIndex > 10, 'recoil and spray build up');
    for (let i = 0; i < 90; i++) step();
    near(w.recoilPitch, 0, 1e-4);
    near(w.sprayIndex, 0, 1e-9);

    let started = null, committed = null, done = null;
    const watch = (result) => {
        for (const e of result.events) {
            if (e.type === 'reloadStart') started = time;
            if (e.type === 'reloadCommit') committed = time - started;
            if (e.type === 'reloadDone') done = time - started;
        }
    };
    for (let i = 0; i < 40; i++) watch(step({ held: true })); // empty the rest of the magazine
    assert.equal(w.ammo, 0);
    assert.ok(w.reload && w.reload.empty, 'an empty magazine starts the longer reload');
    for (let i = 0; i < 200 && !done; i++) watch(step());
    near(committed, def.reload.emptyTime * def.reload.commitFraction, 0.05, 'commit point');
    near(done, def.reload.emptyTime, 0.05, 'reload length');
    assert.equal(w.ammo, def.magazine);

    step({ held: true, pressed: true });
    for (let i = 0; i < 12; i++) step();
    assert.ok(step({ reload: true }).events.some((e) => e.type === 'reloadStart'));
    const cancel = step({ held: true, pressed: true });
    assert.ok(cancel.shot && cancel.events.some((e) => e.type === 'reloadCancel'), 'a fresh press cancels the reload and fires');

    const still = spreadDegrees(def, createWeaponState(def), { speed: 0, runSpeed: 5.4, airborne: false, crouch: 0 });
    const running = spreadDegrees(def, createWeaponState(def), { speed: 5.4, runSpeed: 5.4, airborne: false, crouch: 0 });
    const jumping = spreadDegrees(def, createWeaponState(def), { speed: 0, runSpeed: 5.4, airborne: true, crouch: 0 });
    assert.ok(running > still * 3 && jumping > running);
});

test('collision: no tunnelling, wall slide, stairs, ramps, ledges, headroom and spawn recovery', async () => {
    const [{ CollisionWorld }, { CharacterController }, { loadScene }, { MATERIALS }] = await Promise.all([
        load('apexis/src/physics/world.js'), load('apexis/src/physics/character.js'), load('apexis/src/framework/scene.js'), load('apexis/src/framework/materials.js')]);
    const box = (id, position, size) => ({ id, type: 'box', position, size, material: 'concrete' });
    const scene = loadScene({ format: 'apexis.scene', version: 1, name: 'test', environment: {}, entities: [
        box('floor', [0, -0.5, 0], [40, 1, 40]),
        box('thin-wall', [0, 1.5, -5], [10, 3, 0.1]),
        { id: 'stairs', type: 'stairs', position: [8, 0.75, 0], size: [2, 1.5, 3], steps: 6, material: 'concrete' },
        { id: 'ramp', type: 'ramp', position: [-8, 0.75, 0], size: [2, 1.5, 4], material: 'concrete' },
        box('deck', [0, 0.75, 8], [6, 1.5, 4]),
        box('beam', [-4, 1.9, -12], [3, 1, 3]),
        { id: 'spawn', type: 'spawn', position: [0, 0, 0] },
    ] }, MATERIALS);
    const world = new CollisionWorld(scene.colliders);
    const dt = 1 / 60;
    const walk = (c, x, z, speed, ticks, extra = {}) => {
        const events = [];
        for (let i = 0; i < ticks; i++) events.push(...c.step({ wishX: x, wishZ: z, maxSpeed: speed, jump: false, crouch: false, ...extra }, dt));
        return events;
    };
    const c = new CharacterController(world);

    c.reset({ x: 0, y: 0, z: -3 });
    c.vz = -80; // far faster than any game speed
    walk(c, 0, -1, 80, 30);
    assert.ok(c.z > -4.95 + c.params.radius - 0.01, `stopped by a 10 cm wall (z = ${c.z})`);

    c.reset({ x: -2, y: 0, z: -4 });
    walk(c, 0.7, -0.7, 5, 60);
    assert.ok(c.x > 0.5 && c.z > -4.95 + c.params.radius - 0.01, 'slides along the wall');

    c.reset({ x: 8, y: 0, z: -3 });
    walk(c, 0, 1, 3, 90);
    near(c.y, 1.5, 0.01, 'walked up the stairs');

    c.reset({ x: -8, y: 0, z: -3 });
    walk(c, 0, 1, 3, 60);
    assert.ok(c.y > 0.3 && c.grounded, `walking up the ramp (y = ${c.y})`);

    c.reset({ x: 0, y: 0, z: 4 });
    walk(c, 0, 1, 5, 40);
    c.step({ wishX: 0, wishZ: 1, maxSpeed: 5, jump: true, crouch: false }, dt);
    walk(c, 0, 1, 5, 60);
    near(c.y, 0, 0.01, 'a jump does not mount a 1.5 m deck');
    assert.ok(c.z < 6 - c.params.radius + 0.01);

    c.reset({ x: -4, y: 0, z: -9 });
    walk(c, 0, -1, 2, 120, { crouch: true });
    walk(c, 0, 0, 2, 30);
    assert.ok(c.z > -13.5 && c.z < -10.5 && c.crouch > 0.9, `stays crouched under the beam (crouch ${c.crouch}, z ${c.z})`);

    c.reset({ x: 0, y: 0, z: -5 }); // inside the thin wall
    assert.equal(c.recoveries, 1);
    assert.ok(Math.abs(c.z + 5) >= c.params.radius, 'moved out of the wall');

    c.reset({ x: 0, y: 0, z: 0 });
    c.x = 100; c.grounded = false;
    assert.ok(walk(c, 0, 0, 1, 200).some((e) => e.type === 'recovered'), 'falling out of the world recovers');
    assert.ok(c.y > -0.1 && Math.abs(c.x) < 1);
});

test('collision rays: the grid agrees with brute force and cover blocks sight', async () => {
    const { world } = await court();
    const { Rng } = await load('apexis/src/core/rng.js');
    const rng = new Rng(9, 'rays');
    let hits = 0;
    for (let i = 0; i < 3000; i++) {
        const origin = { x: rng.range(-15, 15), y: rng.range(0.1, 4), z: rng.range(-19, 19) };
        const yaw = rng.range(-Math.PI, Math.PI), pitch = rng.range(-0.6, 0.6);
        const dir = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
        const fast = world.raycast(origin, dir, 60), slow = world.raycastBrute(origin, dir, 60);
        assert.equal(!!fast, !!slow, `ray ${i}`);
        if (fast) { near(fast.t, slow.t, 1e-6, `ray ${i}`); hits++; }
    }
    assert.ok(hits > 2000);
    assert.equal(world.lineOfSight({ x: 0, y: 0.6, z: 16 }, { x: 0, y: 0.6, z: 8 }), false, 'the spawn barrier blocks sight');
    assert.equal(world.lineOfSight({ x: -13.5, y: 1.6, z: 18 }, { x: -13.5, y: 1.6, z: 5 }), true);
});

test('navigation: every cover point is reachable from every other', async () => {
    const { scene, nav } = await court();
    for (const a of scene.covers) {
        for (const b of scene.covers) {
            if (a === b) continue;
            const path = nav.findPath({ x: a.position[0], y: a.position[1], z: a.position[2] }, { x: b.position[0], y: b.position[1], z: b.position[2] });
            assert.ok(path && path.length, `${a.id} -> ${b.id}`);
        }
    }
});

test('replay: identical playback, and a changed command is reported at its tick', async () => {
    const { createSim } = await court();
    const { Recorder, verifyReplay } = await load('apexis/src/core/replay.js');
    const { Rng } = await load('apexis/src/core/rng.js');
    const { BIT } = await load('apexis/src/core/input.js');
    const sim = createSim(21);
    const recorder = new Recorder({ seed: 21 });
    const rng = new Rng(5, 'commands');
    let yaw = sim.spawnYaw;
    for (let tick = 1; tick <= 600; tick++) {
        yaw += rng.range(-0.05, 0.05);
        const held = (tick % 90 < 30 ? BIT.fire : 0) | (tick % 200 < 60 ? BIT.ads : 0);
        const command = { tick, endMs: tick * 16.67, yaw, pitch: rng.range(-0.1, 0.1), moveX: Math.sin(tick / 40), moveY: 1, held, pressed: tick % 90 === 0 ? BIT.fire : tick % 133 === 0 ? BIT.jump : 0, fire: null };
        sim.step(command);
        recorder.record(command, sim);
    }
    const recording = recorder.toJSON();
    const replayed = verifyReplay(JSON.parse(JSON.stringify(recording)), (header) => createSim(header.seed));
    assert.deepEqual([replayed.ok, replayed.ticks], [true, 600]);

    const tampered = JSON.parse(JSON.stringify(recording));
    tampered.commands[250].yaw += 0.01;
    const result = verifyReplay(tampered, (header) => createSim(header.seed));
    assert.equal(result.ok, false);
    assert.equal(result.divergence.tick, 251);
    assert.ok(result.divergence.fields.some((f) => f.name === 'yaw'));
    assert.match(verifyReplay({ ...recording, header: { replayVersion: 99 } }, () => createSim(1)).error, /version/);
});

test('aim assistance: only near a visible target, never more than a nudge', async () => {
    const { AimAssist } = await load('apexis/src/framework/aim-assist.js');
    const assist = new AimAssist();
    const eye = { x: 0, y: 1.6, z: 0 }, target = { id: 'chest', x: 0, y: 1.3, z: -10, radius: 0.3 };
    const base = { strength: 0.5, eye, yaw: 0, pitch: -0.03, targets: [target], steering: true };
    assert.deepEqual(assist.update({ ...base, visible: () => false }), { friction: 1, yaw: 0, pitch: 0 }, 'not through cover');
    assert.deepEqual(assist.update({ ...base, yaw: 1, visible: () => true }), { friction: 1, yaw: 0, pitch: 0 }, 'not away from the target');
    const first = assist.update({ ...base, visible: () => true });
    near(first.friction, 0.75);
    assert.equal(first.yaw, 0, 'no pull without target motion');
    const moved = assist.update({ ...base, targets: [{ ...target, x: 2 }], yaw: -0.19, visible: () => true });
    assert.ok(Math.abs(moved.yaw) <= 1.2 * Math.PI / 180 + 1e-9);
});

test('settings and saves: bad data is rejected field by field and kept for recovery', async () => {
    const { sanitizeSettings, defaultSettings, rebind, bindingMaps } = await load('apexis/src/framework/settings.js');
    const { JsonStore } = await load('apexis/src/platform/storage.js');
    for (const raw of ['text', 42, [], { version: 7 }]) {
        const { settings, problems } = sanitizeSettings(raw);
        assert.deepEqual(settings, defaultSettings());
        assert.equal(problems.length, 1);
    }
    const { settings, problems } = sanitizeSettings({ version: 1, video: { fov: 500, renderScale: 'big' }, audio: null, keyBindings: { fire: ['<script>'] }, pad: { lookCurve: 2 } });
    assert.equal(settings.video.fov, 120);
    assert.equal(settings.video.renderScale, 1);
    assert.equal(settings.pad.lookCurve, 2);
    assert.deepEqual(settings.keyBindings.fire, ['Mouse0']);
    assert.ok(problems.length >= 3, problems.join('; '));

    const bindings = defaultSettings().padBindings;
    assert.equal(rebind(bindings, 'fire', 9), false, 'the pause button cannot be taken away');
    assert.equal(rebind(bindings, 'fire', 5), true);
    assert.deepEqual(bindings.fire, [5, 7]);
    assert.equal(bindingMaps({ keyBindings: {}, padBindings: bindings }).buttons.get(5), 'fire');

    const data = new Map();
    const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
    const store = new JsonStore('s', { storage });
    data.set('s', '{not json');
    const loaded = store.load();
    assert.equal(loaded.value, null);
    assert.match(loaded.problem, /not readable/);
    assert.equal(data.get('s.bad'), '{not json');
    data.set('s', '{also bad');
    store.load();
    assert.equal(data.get('s.bad2'), '{also bad', 'an earlier backup is not overwritten');
    assert.equal(new JsonStore('t', { storage: { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } } }).save({}), false);
});

test('simulation modules never reach for the browser, the renderer or Three.js', () => {
    const files = [];
    const walk = (dir) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.js')) files.push(full);
        }
    };
    walk(path.join(ROOT, 'apexis', 'src'));
    walk(path.join(ROOT, 'apexis', 'games'));
    walk(path.join(ROOT, 'apexis', 'studio'));
    const relative = (f) => path.relative(path.join(ROOT, 'apexis'), f).split(path.sep).join('/');
    const simulation = files.filter((f) => /^(src\/(core|physics|ai|anim|framework|project)\/|games\/drill\/(sim|opponent|config|arena)\.js$|games\/nightyard\/|games\/player\/(sim|scenario)\.js$)/.test(relative(f)));
    assert.ok(simulation.length >= 32, `${simulation.length} simulation modules`);
    for (const file of simulation) {
        const code = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        assert.doesNotMatch(code, /from\s+'[^']*(render|platform|ui)\//, `${relative(file)} imports a presentation layer`);
        assert.doesNotMatch(code, /\b(window|document|navigator|localStorage|AudioContext|WebGL\w*|performance\.now|Math\.random|Date\.now)\b/, relative(file));
    }
    for (const file of files) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /from\s+['"]three|THREE\./, relative(file));
});

/** A Gamepads instance over one or more plain pad objects, feeding `handlers`. */
async function gamepads(pads, handlers = {}, now = () => 0) {
    const { Gamepads } = await load('apexis/src/platform/gamepad.js');
    const { defaultSettings, bindingMaps } = await load('apexis/src/framework/settings.js');
    const settings = defaultSettings();
    const calls = { menu: [], activity: 0 };
    const instance = new Gamepads({
        win: { navigator: { getGamepads: () => pads }, performance: { now } },
        scope: { listen() {} },
        getButtons: () => bindingMaps(settings).buttons, getPadSettings: () => settings.pad,
        handlers: {
            emit: () => {}, isPlaying: () => true, onCapture: () => false, onAction() {}, onDisconnect() {},
            onMenu: (nav) => calls.menu.push(nav), onActivity: (kind) => { if (kind === 'gamepad') calls.activity++; },
            ...handlers,
        },
    });
    return { pads: instance, calls, settings };
}
const fakePad = (index = 0, id = 'Test pad (Vendor: 054c)') => ({
    index, id, mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })),
});

test('a controller shot goes where the view on screen pointed, also while the stick is turning', async () => {
    const { InputPipeline } = await load('apexis/src/core/input.js');
    const { FixedClock } = await load('apexis/src/core/clock.js');
    for (const hz of [59.94, 60, 90, 144, 240]) {
        const pad = fakePad();
        const input = new InputPipeline(), clock = new FixedClock();
        let now = 1000;
        const { pads } = await gamepads([pad], { emit: (e) => input.push(e) }, () => now);
        pads.poll(now); // connected centred: a stick held on arrival would be ignored
        pad.axes[2] = 1; // full right: the view turns about 1.4 degrees per frame at 144 Hz
        clock.advance(now);
        let drawn = input.peekView(now).yaw, expected = null, shots = 0, worst = 0;
        for (let frame = 0; frame < 600; frame++) {
            // frames arrive with some jitter, as they do in a browser
            now += 1000 / hz + ((frame * 7) % 5 - 2) * 0.4;
            const press = frame % 13 === 5;
            pad.buttons[7] = { pressed: press, value: press ? 1 : 0 };
            if (press) expected = drawn;
            pads.poll(now, clock.inputStamp(now));
            for (const tick of clock.advance(now)) {
                const command = input.command(tick.tick, tick.endMs);
                if (command.fire) { shots++; worst = Math.max(worst, Math.abs(command.fire.yaw - expected)); }
            }
            drawn = input.peekView(now).yaw; // what this frame puts on screen
        }
        assert.ok(shots > 40, `${hz} Hz: ${shots} shots`);
        assert.ok(drawn < -5, `${hz} Hz: the view was turning (${drawn})`);
        assert.ok(worst < 1e-9, `${hz} Hz: the shot left ${(worst * 180 / Math.PI).toFixed(2)} degrees from the crosshair`);
    }
});

test('a stick still pushed when a menu opens does not move through it, and two pads do not repeat each other', async () => {
    let playing = true;
    const first = fakePad(0), second = fakePad(1);
    const { pads, calls } = await gamepads([first, second], { isPlaying: () => playing });
    pads.poll(0);
    first.axes[1] = 1; // walking back when the menu opens
    pads.poll(8);
    playing = false;
    pads.rearm();
    for (let t = 16; t < 2000; t += 16) pads.poll(t);
    assert.deepEqual(calls.menu, [], 'the held stick stays quiet');
    first.axes[1] = 0;
    pads.poll(2016);
    first.axes[1] = 1;
    for (let t = 2032; t <= 2300; t += 16) pads.poll(t);
    assert.deepEqual(calls.menu, ['down'], 'one step per push until it repeats, with a second pad connected');
});

test('after a reconnect each stick waits for its own release, and drift is not taken for a hand', async () => {
    let playing = true;
    const pad = fakePad();
    const sticks = [];
    const list = [pad];
    const { pads, calls } = await gamepads(list, { isPlaying: () => playing, emit: (e) => { if (e.type === 'stick') sticks.push(e); } });
    pads.poll(0);
    list.length = 0;
    pads.poll(16);
    pad.axes = [0, -1, 0.11, 0]; // left stick held, right stick drifting outside its deadzone
    list.push(pad);
    calls.activity = 0;
    pads.poll(32);
    pads.poll(48);
    const last = () => sticks[sticks.length - 1];
    assert.equal(last().my, 0, 'the held stick stays quiet');
    assert.ok(last().lx > 0, 'the other stick works despite its drift');
    assert.equal(calls.activity, 0, 'drift does not switch to controller prompts');
    pad.axes = [0, 0, 0.11, 0];
    pads.poll(64);
    pad.axes = [0, -1, 0.9, 0];
    pads.poll(80);
    assert.ok(last().my < -0.9 && last().lx > 0.5, 'released once, it works again');
    assert.ok(calls.activity > 0);
});

test('controller names: an Xbox Wireless Controller is not mistaken for a PlayStation pad', async () => {
    const { padFamily } = await load('apexis/src/platform/gamepad.js');
    assert.equal(padFamily('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'), 'xbox');
    assert.equal(padFamily('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'), 'playstation');
    assert.equal(padFamily('DualSense Wireless Controller'), 'playstation');
    assert.equal(padFamily('8BitDo Ultimate'), 'generic');
});

test('rebinding swaps rather than silently unbinding, and no default crouch key can close the tab', async () => {
    const { defaultSettings, rebind, KEY_ACTIONS, PAD_ACTIONS } = await load('apexis/src/framework/settings.js');
    assert.deepEqual(defaultSettings().keyBindings.crouch, ['KeyC'], 'Ctrl plus W would close the tab');
    for (const [group, actions] of [['keyBindings', KEY_ACTIONS], ['padBindings', PAD_ACTIONS]]) {
        for (const action of actions) {
            for (const other of actions) {
                for (const input of defaultSettings()[group][other]) {
                    const bindings = defaultSettings()[group];
                    if (!rebind(bindings, action, input)) continue;
                    assert.equal(bindings[action][0], input);
                    const unbound = actions.filter((a) => !bindings[a].length);
                    assert.deepEqual(unbound, [], `${group}: ${action} <- ${input} (was ${other})`);
                    const all = actions.flatMap((a) => bindings[a]);
                    assert.equal(new Set(all).size, all.length, 'no input does two things');
                }
            }
        }
    }
    const pad = defaultSettings().padBindings;
    rebind(pad, 'fire', 6);
    assert.deepEqual([pad.fire, pad.ads], [[6], [7]], 'aim takes over the trigger it lost its own to');
});

test('a reload asked for just after the shot is not lost', async () => {
    const { InputPipeline, BIT } = await load('apexis/src/core/input.js');
    const input = new InputPipeline();
    input.command(0, 0);
    input.push({ t: 5, type: 'down', action: 'fire', source: 'mouse' });
    input.push({ t: 9, type: 'down', action: 'reload', source: 'key' });
    const first = input.command(1, 16.7);
    assert.ok(first.pressed & BIT.fire);
    assert.equal(first.pressed & BIT.reload, 0);
    assert.ok(input.command(2, 33.4).pressed & BIT.reload, 'it arrives with the next tick');
    assert.equal(input.command(3, 50).pressed & BIT.reload, 0, 'once');

    const { createSim } = await court();
    const sim = createSim(4);
    const pipeline = new InputPipeline();
    pipeline.setView(sim.spawnYaw, 0.3);
    pipeline.command(0, 0);
    pipeline.push({ t: 5, type: 'down', action: 'fire', source: 'mouse' });
    pipeline.push({ t: 9, type: 'down', action: 'reload', source: 'key' });
    for (let tick = 1; tick <= 3; tick++) sim.step(pipeline.command(tick, tick * 16.7));
    assert.equal(sim.stats.shots, 1);
    assert.ok(sim.weapon.reload, 'the magazine is being changed');
});

test('the shot log shows the weapon as it was when the trigger was pulled', async () => {
    const { createSim, config } = await court();
    const { BIT } = await load('apexis/src/core/input.js');
    const sim = createSim(4);
    const command = (tick, pressed) => ({ tick, endMs: tick * 16.7, yaw: sim.spawnYaw, pitch: 0.4, moveX: 0, moveY: 0, held: pressed, pressed, fire: null });
    sim.step(command(1, BIT.fire));
    let record = sim.shotLog[sim.shotLog.length - 1];
    assert.deepEqual([record.readiness.ammo, record.readiness.cooldownMs, record.readiness.reloading], [config.weapon.magazine, 0, false]);
    sim.step(command(2, BIT.fire));
    record = sim.shotLog[sim.shotLog.length - 1];
    assert.equal(record.result, 'refused');
    assert.ok(record.readiness.cooldownMs > 50, `refused during the cooldown: ${record.readiness.cooldownMs} ms`);
    sim.weapon.ammo = 0;
    sim.weapon.nextShotTime = 0;
    sim.step(command(3, BIT.fire));
    record = sim.shotLog[sim.shotLog.length - 1];
    assert.deepEqual([record.readiness.refused, record.readiness.reloading, record.readiness.ammo], ['empty', false, 0]);
});

test('a miss is explained by what was on screen: the dot down sights, and cover in front', async () => {
    const { explainMiss } = await load('apexis/games/drill/inspector.js');
    const { CollisionWorld } = await load('apexis/src/physics/world.js');
    const world = new CollisionWorld([]);
    const head = { name: 'head', zone: 'head', shape: 'sphere', c: { x: 0, y: 1.6, z: -8 }, r: 0.135 };
    const range = 90, cameraFraction = 0.65;
    const recoil = { yaw: 0, pitch: 0.06 };
    const record = (ads, aimPitch) => ({
        parts: [head], origin: { x: 0, y: 1.6, z: 0 }, aim: { yaw: 0, pitch: aimPitch }, recoil,
        spread: { degrees: 0.6 }, readiness: { ads },
    });
    // fully aimed, the dot shows all of the recoil: a player with the dot on the head aimed low by the recoil
    const spread = explainMiss(record(1, -0.06), { world, range, cameraFraction });
    assert.match(spread, /aim was on the head, but spread/);
    assert.doesNotMatch(spread, /aim down sights/, 'already aiming');
    // from the hip the crosshair shows only part of it
    assert.match(explainMiss(record(0, -0.06 * cameraFraction), { world, range, cameraFraction }), /recoil not shown/);

    const { makeCollider } = await load('apexis/src/physics/shapes.js');
    const wall = new CollisionWorld([makeCollider({ id: 'barrier-east', position: [0, 1.6, -4], size: [2, 0.6, 0.5], material: 'metal' })]);
    const covered = explainMiss({ ...record(0, 0), recoil: { yaw: 0, pitch: 0 }, parts: [head] }, { world: wall, range, cameraFraction });
    assert.match(covered, /on barrier-east, in front of the opponent/);
    // a wall the crosshair rests on, when it would have passed the figure anyway, is not cover
    const ledge = new CollisionWorld([makeCollider({ id: 'lane-wall', position: [0, 1.35, -4], size: [2, 0.3, 0.5], material: 'concrete' })]);
    const low = explainMiss({ ...record(0, -0.0375), recoil: { yaw: 0, pitch: 0 }, parts: [head] }, { world: ledge, range, cameraFraction });
    assert.match(low, /cm from the head/);
    assert.doesNotMatch(low, /in front/);

    const { describeShot } = await load('apexis/games/drill/inspector.js');
    const { DRILL_CONFIG } = await load('apexis/games/drill/config.js');
    const empty = describeShot({ serial: 1, tick: 1, time: 0, source: 'press', inputMs: 0, result: 'refused', magazine: 25,
        readiness: { ammo: 0, reloading: false, cooldownMs: 0, ads: 0, refused: 'empty' } }, { world, config: DRILL_CONFIG });
    assert.match(empty.rows.find(([label]) => label === 'Weapon')[1], /0\/25 rounds · empty/);
});

/** Surface points of every part a shot can hit (or only of `zone`), sampled densely. */
async function surface(parts, zone) {
    const { quatRotate, vec3 } = await load('apexis/src/core/math.js');
    const directions = Array.from({ length: 48 }, (_, i) => {
        const y = 1 - (i + 0.5) / 24, r = Math.sqrt(1 - y * y), a = i * 2.399963;
        return { x: Math.cos(a) * r, y, z: Math.sin(a) * r };
    });
    const points = [];
    for (const part of parts) {
        if (!part.zone || (zone && part.zone !== zone)) continue;
        if (part.shape === 'box') {
            for (let i = 0; i < 27; i++) {
                const r = quatRotate(vec3(), part.q, vec3((i % 3 - 1) * part.half.x, ((i / 3 | 0) % 3 - 1) * part.half.y, ((i / 9 | 0) - 1) * part.half.z));
                points.push({ x: part.c.x + r.x, y: part.c.y + r.y, z: part.c.z + r.z });
            }
            continue;
        }
        const ends = part.shape === 'capsule' ? [0, 0.25, 0.5, 0.75, 1].map((t) => ({
            x: part.a.x + (part.b.x - part.a.x) * t, y: part.a.y + (part.b.y - part.a.y) * t, z: part.a.z + (part.b.z - part.a.z) * t,
        })) : [part.c];
        for (const c of ends) for (const d of directions) points.push({ x: c.x + d.x * part.r, y: c.y + d.y * part.r, z: c.z + d.z * part.r });
    }
    return points;
}

test('a crouched unit shows no head to the spawn point from any cover', async () => {
    const { scene, world, createSim } = await court();
    const sim = createSim(1);
    const eye = sim.eye();
    for (let i = 0; i < scene.covers.length; i++) {
        sim.opponent.deploy(i, 0);
        const seen = (await surface(sim.opponent.parts, 'head')).filter((p) => world.lineOfSight(eye, p));
        assert.equal(seen.length, 0, `${scene.covers[i].id}: ${seen.length} points of the head are in sight of the spawn`);
    }
});

test('a unit is only ever deployed fully out of the player\'s sight', async () => {
    const { world, createSim } = await court();
    const sim = createSim(1);
    let spots = 0;
    const shown = [];
    for (let x = -14; x <= 14; x += 3.5) {
        for (let z = -16; z <= 18; z += 3.4) {
            const ground = world.groundAt(x, z, 0.3, 2);
            if (!ground || !sim.player.fits(x, ground.y, z)) continue;
            sim.player.reset({ x, y: ground.y, z });
            sim.opponent.deploy(sim.pickSpawnCover(), 0);
            spots++;
            const visible = (await surface(sim.opponent.parts)).filter((p) => world.lineOfSight(sim.eye(), p)).length;
            if (visible) shown.push(`(${x}, ${z}) ${sim.scene.covers[sim.opponent.coverIndex].id}: ${visible}`);
        }
    }
    assert.ok(spots > 40, `${spots} spots`);
    assert.deepEqual(shown, [], `${shown.length} of ${spots} deployments were in view`);
});

const idle = (sim, tick, extra = {}) => ({ tick, endMs: tick * 16.7, yaw: sim.yaw, pitch: sim.pitch, moveX: 0, moveY: 0, held: 0, pressed: 0, fire: null, ...extra });
/** Keeps the unit behind its cover (it may still shoot, turn and be hit). */
const holdAt = (sim, coverId) => {
    const index = sim.scene.covers.findIndex((c) => c.id === coverId);
    sim.opponent.relocate = () => {};
    sim.opponent.deploy(index, sim.time);
    sim.opponent.timer = 1e9;
    return sim.opponent;
};

test('player and unit cannot share space, so no shot can start inside its head', async () => {
    const { createSim } = await court();
    const { BIT } = await load('apexis/src/core/input.js');
    const sim = createSim(2);
    const unit = holdAt(sim, 'cover-lane-west');
    sim.player.reset({ x: unit.body.x - 1.5, y: 0, z: unit.body.z });
    const east = -Math.PI / 2;
    let closest = Infinity;
    for (let tick = 1; tick <= 90; tick++) {
        sim.health = 100;
        sim.step(idle(sim, tick, { yaw: east, pitch: 0, moveY: 1 }));
        closest = Math.min(closest, Math.hypot(sim.player.x - unit.body.x, sim.player.z - unit.body.z));
    }
    assert.ok(closest >= 0.639, `walked to ${closest.toFixed(3)} m from the unit's centre`);
    sim.step(idle(sim, 91, { yaw: east, pitch: 1.5, held: BIT.fire, pressed: BIT.fire }));
    assert.equal(sim.shotLog[sim.shotLog.length - 1].result, 'miss', 'a shot at the sky misses');
});

test('a unit walking into a player pinned against a wall gives way', async () => {
    const { createSim } = await court();
    const sim = createSim(3);
    const unit = sim.opponent;
    unit.relocate = () => {};
    unit.sees = () => false;
    unit.deploy(sim.scene.covers.findIndex((c) => c.stance === 'stand'), 0);
    unit.body.reset({ x: -13.5, y: 0, z: 0 });
    unit.phase = 'relocate';
    unit.timer = 0;
    unit.giveUp = 3;
    unit.path = [{ x: -15.66, y: 0, z: 0 }]; // straight at the player, who stands flat against the wall
    unit.pathIndex = 0;
    sim.player.reset({ x: -15.68, y: 0, z: 0 });
    let closest = Infinity;
    for (let tick = 1; tick <= 240; tick++) {
        sim.health = 100;
        sim.step(idle(sim, tick, { yaw: 0, pitch: 0 }));
        closest = Math.min(closest, Math.hypot(sim.player.x - unit.body.x, sim.player.z - unit.body.z));
    }
    assert.ok(closest >= 0.639, `the unit came to ${closest.toFixed(3)} m from the player's centre`);
    assert.ok(sim.player.x >= -15.69, `the wall still holds the player: x ${sim.player.x}`);
});

test('the unit waits out its reaction time, answers a player close by, and comes out when hit', async () => {
    const { createSim, config, world } = await court();
    const dt = 1 / config.hz;
    const firstShot = (sim, from, seconds = 3) => {
        for (let tick = from; tick < from + seconds / dt; tick++) {
            sim.health = 100;
            if (sim.step(idle(sim, tick)).some((e) => e.type === 'oppShot')) return (tick - from + 1) * dt;
        }
        return null;
    };

    // close by, in cover: it shoots, but only after a reaction time
    let sim = createSim(5);
    sim.time = 10;
    let unit = holdAt(sim, 'cover-lane-west');
    sim.player.reset({ x: unit.body.x - 3, y: 0, z: unit.body.z });
    let after = firstShot(sim, 1);
    assert.ok(after !== null && after >= config.opponent.reactionTime[0] - dt, `first shot at close range after ${after}`);

    // farther off and seen while hiding: stepping out starts the reaction, it does not skip it
    sim = createSim(5);
    sim.time = 10;
    unit = holdAt(sim, 'cover-lane-west');
    let spot = null;
    for (let r = 7; r <= 14 && !spot; r++) {
        for (let i = 0; i < 32 && !spot; i++) {
            const x = unit.body.x + Math.cos(i / 32 * Math.PI * 2) * r, z = unit.body.z + Math.sin(i / 32 * Math.PI * 2) * r;
            const ground = world.groundAt(x, z, 0.3, 0.2);
            if (!ground || !sim.player.fits(x, ground.y, z)) continue;
            if (unit.sees({ x, y: ground.y, z, height: 1.76 })) spot = { x, y: ground.y, z };
        }
    }
    assert.ok(spot, 'a spot the hiding unit can see from afar');
    sim.player.reset(spot);
    assert.equal(firstShot(sim, 1, 1.5), null, 'it holds its fire in cover at this range');
    unit.timer = 0; // step out
    after = firstShot(sim, 200);
    assert.ok(after !== null && after >= config.opponent.reactionTime[0] - dt, `first shot after stepping out: ${after}`);

    // hit while hiding: it comes out to answer
    sim = createSim(5);
    unit = holdAt(sim, 'cover-lane-west');
    sim.player.reset(spot);
    sim.step(idle(sim, 1));
    unit.takeDamage(10, config.rules.respawnDelay);
    for (let tick = 2; tick <= 20 && unit.phase === 'hide'; tick++) sim.step(idle(sim, tick));
    assert.equal(unit.phase, 'peek');
});

test('relocating units reach every other cover without wedging or giving up', async () => {
    const { scene, world, nav, config } = await court();
    const { Opponent } = await load('apexis/games/drill/opponent.js');
    const { Rng } = await load('apexis/src/core/rng.js');
    const away = { x: 0, y: 0, z: 19.5, height: 1.76, alive: false };
    const failed = [];
    let routes = 0;
    for (const from of scene.covers) {
        for (const to of scene.covers) {
            if (from === to || Math.hypot(to.position[0] - from.position[0], to.position[2] - from.position[2]) > 24) continue;
            const unit = new Opponent({ world, nav, covers: [from, to], config: config.opponent, rng: new Rng(9, 'routes') });
            unit.relocate(away);
            if (unit.phase !== 'relocate') continue;
            routes++;
            for (let tick = 0; tick < 1800 && unit.phase === 'relocate'; tick++) unit.step(1 / config.hz, 0, away, false);
            const left = Math.hypot(unit.body.x - to.position[0], unit.body.z - to.position[2]);
            if (left > 0.6 || Math.abs(unit.body.y - to.position[1]) > 0.1) failed.push(`${from.id} -> ${to.id}: stopped ${left.toFixed(1)} m short`);
        }
    }
    assert.ok(routes > 80, `${routes} routes`);
    assert.deepEqual(failed, [], `${failed.length} of ${routes} routes`);
});

test('fire and reload pressed in the same controller poll both happen', async () => {
    const { InputPipeline } = await load('apexis/src/core/input.js');
    const { createSim } = await court();
    const sim = createSim(4);
    const input = new InputPipeline();
    input.setView(sim.spawnYaw, 0.3);
    let now = 0;
    const pad = fakePad();
    const { pads } = await gamepads([pad], { emit: (e) => input.push(e) }, () => now);
    pads.poll(now);
    input.command(0, 0);
    now = 16;
    pad.buttons[2] = { pressed: true, value: 1 }; // reload, which has the lower button number
    pad.buttons[7] = { pressed: true, value: 1 }; // fire
    pads.poll(now, now);
    for (let tick = 1; tick <= 3; tick++) sim.step(input.command(tick, tick * 16.7));
    assert.equal(sim.stats.shots, 1, 'the shot is taken');
    assert.ok(sim.weapon.reload, 'and the magazine is changed after it');
});

test('pressing or releasing aim in the same controller poll as fire does not move the shot', async () => {
    const { InputPipeline } = await load('apexis/src/core/input.js');
    const { FixedClock } = await load('apexis/src/core/clock.js');
    for (const hz of [60, 144]) {
        const pad = fakePad();
        const input = new InputPipeline(), clock = new FixedClock();
        let now = 1000;
        const { pads } = await gamepads([pad], { emit: (e) => input.push(e) }, () => now);
        pads.poll(now);
        pad.axes[2] = 1;
        clock.advance(now);
        let drawn = input.peekView(now).yaw, expected = null, aiming = false, shots = 0, worst = 0;
        for (let frame = 0; frame < 400; frame++) {
            now += 1000 / hz + ((frame * 7) % 5 - 2) * 0.4;
            const press = frame % 13 === 5;
            pad.buttons[7] = { pressed: press, value: press ? 1 : 0 };
            if (press) {
                expected = drawn;
                aiming = !aiming; // the aim button, which changes the turn rate, moves in the same poll
                pad.buttons[6] = { pressed: aiming, value: aiming ? 1 : 0 };
            }
            pads.poll(now, clock.inputStamp(now));
            for (const tick of clock.advance(now)) {
                const command = input.command(tick.tick, tick.endMs);
                if (command.fire) { shots++; worst = Math.max(worst, Math.abs(command.fire.yaw - expected)); }
            }
            drawn = input.peekView(now).yaw;
        }
        assert.ok(shots > 25, `${hz} Hz: ${shots} shots`);
        assert.ok(worst < 1e-9, `${hz} Hz: the shot left ${(worst * 180 / Math.PI).toFixed(2)} degrees from the crosshair`);
    }
});

test('a second pad lying idle or drifting neither cancels nor steers the one in use', async () => {
    const { InputPipeline } = await load('apexis/src/core/input.js');
    for (const order of [[0, 1], [1, 0]]) {
        const held = fakePad(order[0]), idlePad = fakePad(order[1]);
        idlePad.axes = [0, 0, 0.2, 0]; // drifting, outside the deadzone
        const list = [held, idlePad].sort((a, b) => a.index - b.index);
        const input = new InputPipeline();
        const { pads } = await gamepads(list, { emit: (e) => input.push(e) });
        pads.poll(0);
        input.command(0, 0);
        held.axes = [0, -1, 0, 0];
        pads.poll(10, 10);
        input.command(1, 16.7);
        const yaw = input.yaw;
        for (let tick = 2; tick <= 20; tick++) {
            pads.poll(tick * 16.7, tick * 16.7 - 1);
            assert.ok(input.command(tick, tick * 16.7).moveY > 0.99, `pads ${order}: walking at tick ${tick}`);
        }
        assert.equal(input.yaw, yaw, 'the drift does not turn the view');
        // pause and resume with the stick still held
        pads.rearm();
        input.clear();
        pads.poll(400, 400);
        assert.ok(input.command(30, 420).moveY > 0.99, `pads ${order}: walking after a resume`);
    }
});

test('a worn stick covered by a raised deadzone works again after a reconnect', async () => {
    const pad = fakePad(), list = [pad], sticks = [];
    const { pads, settings } = await gamepads(list, { emit: (e) => { if (e.type === 'stick') sticks.push(e); } });
    settings.pad.lookDeadzone = 0.35;
    pad.axes = [0, 0, 0.3, 0]; // resting off centre, inside the deadzone
    pads.poll(0);
    pads.poll(16);
    pad.axes = [0, 0, 1, 0];
    pads.poll(32);
    assert.ok(sticks.length && sticks[sticks.length - 1].lx > 0.9, JSON.stringify(sticks));
});

test('the right stick does not scroll a menu that opens while it is held', async () => {
    let playing = true;
    const pad = fakePad(), scrolled = [];
    const { pads } = await gamepads([pad], { isPlaying: () => playing, onScroll: (px) => scrolled.push(px) });
    pads.poll(0);
    pad.axes[3] = 1;
    pads.poll(16);
    playing = false;
    pads.rearm(); // the results open
    pads.poll(32);
    pads.poll(48);
    assert.deepEqual(scrolled, []);
    pad.axes[3] = 0;
    pads.poll(64);
    pad.axes[3] = 1;
    pads.poll(80);
    assert.ok(scrolled.length === 1 && scrolled[0] > 0, `${scrolled}`);
});

test('rebinding never hands Escape to another action', async () => {
    const { defaultSettings, rebind, KEY_ACTIONS } = await load('apexis/src/framework/settings.js');
    const keys = defaultSettings().keyBindings;
    rebind(keys, 'jump', 'KeyP'); // pause keeps only Escape
    rebind(keys, 'pause', 'KeyC'); // crouch's only key
    assert.deepEqual(keys.pause, ['KeyC', 'Escape']);
    assert.deepEqual(keys.crouch, [], 'unbound, and said so, rather than given a key that opens the menu');
    const inputs = ['KeyG', ...Object.values(defaultSettings().keyBindings).flat().filter((b) => b !== 'Escape')];
    for (const first of KEY_ACTIONS) {
        for (const a of inputs) {
            for (const second of KEY_ACTIONS) {
                for (const b of inputs) {
                    const bindings = defaultSettings().keyBindings;
                    rebind(bindings, first, a);
                    rebind(bindings, second, b);
                    const escapes = KEY_ACTIONS.filter((action) => action !== 'pause' && bindings[action].includes('Escape'));
                    assert.deepEqual(escapes, [], `${first} <- ${a}, then ${second} <- ${b}`);
                }
            }
        }
    }
});

test('a peeking unit can see nearly every spot that can see its head, the spawn point always', async () => {
    const { scene, world, createSim } = await court();
    const { rayHumanoid } = await load('apexis/src/framework/humanoid.js');
    const sim = createSim(1), unit = sim.opponent;
    const spawn = [sim.player.x, sim.player.y, sim.player.z];
    const spots = [];
    for (let x = -15.6; x <= 15.6; x += 1.2) {
        for (let z = -19.6; z <= 19.6; z += 1.2) {
            const g = world.groundAt(x, z, 0.3, 4);
            if (g && g.y < 2 && world.lineOfSight({ x, y: g.y + 0.5, z }, { x, y: g.y + 1.6, z })) spots.push([x, g.y, z]);
        }
    }
    assert.ok(spots.length > 600, `${spots.length} spots`);
    for (const cover of scene.covers) {
        const [px, py, pz] = cover.peek;
        unit.body.reset({ x: px, y: py, z: pz });
        unit.body.crouch = 0;
        unit.yaw = Math.PI;
        unit.updateParts();
        const head = unit.parts.find((p) => p.name === 'head').c;
        let shootable = 0, blind = 0;
        for (const [x, y, z] of [spawn, ...spots]) {
            if (Math.hypot(x - px, z - pz) < 5) continue;
            const eye = { x, y: y + 1.6, z };
            const d = { x: head.x - eye.x, y: head.y - eye.y, z: head.z - eye.z };
            const length = Math.hypot(d.x, d.y, d.z);
            d.x /= length; d.y /= length; d.z /= length;
            const wall = world.raycast(eye, d, 90);
            if (!rayHumanoid(unit.parts, eye, d, wall ? wall.t : 90)) continue;
            shootable++;
            if (unit.sees({ x, y, z, height: 1.76 })) continue;
            assert.ok(x !== spawn[0] || z !== spawn[2], `${cover.id}: shootable from the spawn point, which it cannot see`);
            blind++;
        }
        assert.ok(blind <= shootable * 0.08, `${cover.id}: blind at ${blind} of ${shootable} spots that can shoot its head`);
    }
});

test('from the decks the unit steps out to its peek point and gets back into cover', async () => {
    const { scene, createSim } = await court();
    for (const id of ['cover-deck-east', 'cover-deck-west']) {
        const sim = createSim(3);
        const unit = holdAt(sim, id);
        unit.timer = 1;
        const cover = scene.covers[unit.coverIndex];
        let out = 0, back = 0;
        for (let tick = 1; tick <= 1800; tick++) {
            sim.health = 100;
            sim.step(idle(sim, tick));
            if (unit.phase === 'peek' && unit.at(cover.peek, 0.12)) out++;
            if (unit.phase === 'hide' && unit.at(cover.position, 0.12)) back++;
        }
        assert.ok(out > 60 && back > 60, `${id}: at the peek point ${out} ticks, back in cover ${back}`);
    }
});
