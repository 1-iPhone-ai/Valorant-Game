'use strict';
// Which way a bot is drawn while it shoots. Two faults: with Unified enemies on (the default) a strafing bot's upper
// body and rifle were twisted off its target towards the way it moved, and in Deathmatch a bot shooting another bot
// was turned to face away from it.
// Nothing here waits for frames to make something happen: each check places the bots itself and steps the animation
// with its own clock inside one evaluate, so a slow runner measures the same thing.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

after(closeBrowser);

// What the bot batch draws for a bot, as world yaws (atan2(x, z)): the figure's front (the instance matrix) and, with
// Enhanced Animations on, its rifle, head, chest and hips as the shader poses them (enhancedAnim.agentMotion.boneMatrix
// is the shader's chain in JS), from the values in the instance buffers
const HELPERS = () => {
    window.__drawn = (e) => {
        packEnemyBatches();
        const page = e.page, s = page.members.indexOf(e), g = page.meshes[0].geometry.attributes;
        const M = new THREE.Matrix4();
        page.meshes[0].getMatrixAt(s, M);
        const yaw = (bone) => {
            const d = new THREE.Vector3(0, 0, -1);   // the figure is built facing -Z, the rifle too
            if (bone) d.transformDirection(bone);
            d.transformDirection(M);
            return Math.atan2(d.x, d.z);
        };
        const out = { front: yaw() };
        if (!enhancedAnim.on) return out;
        const v = new Float32Array(12);
        const a = g.instanceAnim, b = g.instanceAnim2, c = g.instanceAnim3;
        v.set([a.getX(s), a.getY(s), b.getX(s), b.getY(s), b.getZ(s), b.getW(s), c.getX(s), c.getY(s), c.getZ(s), c.getW(s), a.getZ(s), a.getW(s)]);
        for (const [name, bone] of [['rifle', 7], ['head', 2], ['chest', 1], ['hips', 0]]) out[name] = yaw(enhancedAnim.agentMotion.boneMatrix(v, bone, new THREE.Matrix4()));
        out.stride = v[1];   // how much it walks
        out.moveDir = v[2];  // which way the legs step, off the front
        return out;
    };
    // No ability gesture or map action left over from before it was placed: those pose the torso on their own
    window.__calm = (e) => {
        e.animAction = null;
        if (e.v23m) { e.v23m.wOn = false; e.v23m.rel = 0; }
        e.blindedUntil = 0;
    };
    window.__offDeg = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * 180 / Math.PI;
    // A bot crossing 10 m in front of you at 3 m/s for a second, one way (side 1) or the other (-1). turn(yaw) points it
    // at you on every step, as its AI does; then what is drawn, measured against the line from it to you
    window.__strafe = (e, side, turn) => {
        const P = characterController.position;
        const y = e.mesh.position.y;
        __calm(e);
        let t = performance.now();
        for (let i = 0; i < 60; i++) {
            const x = P.x + side * (i * 0.05 - 1.5), z = P.z - 10;
            e.mesh.position.set(x, y, z);
            turn(Math.atan2(P.x - x, P.z - z));
            e.renderActive = e.mesh.visible = true;
            e.poseDirty = true;
            V27.animation.prePackUpdate(1 / 60, t += 1000 / 60);
        }
        const d = __drawn(e);
        const shot = Math.atan2(P.x - e.mesh.position.x, P.z - e.mesh.position.z);
        const off = {};
        for (const k of ['front', 'rifle', 'head', 'chest', 'hips']) off[k] = +__offDeg(d[k], shot).toFixed(1);
        return { off, stride: d.stride, legsDeg: +(Math.abs(d.moveDir) * 180 / Math.PI).toFixed(1) };
    };
};

// The same checks for both kinds of GPU-drawn bot
const assertOnTarget = (r, what) => {
    for (const part of ['front', 'hips', 'chest', 'head', 'rifle']) assert.ok(r.off[part] < 8, `${what}: ${part} on the line to you (${JSON.stringify(r.off)} degrees off)`);
    assert.ok(r.stride > 0.5, `${what}: it is walking (${r.stride})`);
    assert.ok(Math.abs(r.legsDeg - 90) < 15, `${what}: its legs still step sideways (${r.legsDeg} degrees off the front)`);
};

test('default settings: a bot strafing across you is drawn with its rifle, head and chest on you, its legs stepping sideways', { timeout: 400000 }, async () => {
    const { errors, evaluate } = await boot({ initScript: HELPERS });
    const r = await evaluate(() => {
        V27.animation.cfg.lodOverride = 0;
        const e = enemyObjects.find((x) => x.isActive && !x.hit && !x.v25);
        const turn = (yaw) => { e.mesh.rotation.y = yaw; };
        return { unified: V27.animation.cfg.unifiedEnemies, ea: enhancedAnim.on, one: __strafe(e, 1, turn), other: __strafe(e, -1, turn) };
    });
    assert.deepEqual([r.unified, r.ea], [true, true], 'the defaults: Unified enemies and Enhanced Animations on');
    assertOnTarget(r.one, 'strafing one way');
    assertOnTarget(r.other, 'strafing the other way');
    assert.deepEqual(errors, []);
});

test('a squad bot (5v5) keeps its body turned where it aims, and strafing is drawn with its rifle, head and chest there', { timeout: 400000 }, async () => {
    const { errors, frames, evaluate } = await boot({ initScript: HELPERS });
    await evaluate(() => { V25.ai.dev.setSeed(7); document.getElementById('mode-match-btn').click(); });
    await frames(2);
    // Only the buy phase is pushed: one that ran out by itself on a slow machine has been followed by the live round, and
    // ending "the phase" would then end that round
    await evaluate(() => { if (matchMode.phase !== 'live') { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); } });
    await frames(2);
    const r = await evaluate(() => {
        V27.animation.cfg.lodOverride = 0;
        const reds = () => V25.ai._actors().filter((a) => a.kind === 'enemy' && a.alive && !a.ref.hit && !(a.ref.blindedUntil > gameNow()));
        // Why no twist is needed: the squad step turns each bot's whole body to its aim
        let worst = 0, seen = 0, t = performance.now();
        for (let i = 0; i < 90; i++) {
            stepSimulation(1 / 60, t += 1000 / 60);
            for (const a of reds()) { seen++; worst = Math.max(worst, __offDeg(a.ref.mesh.rotation.y, a.aimYaw)); }
        }
        const a = reds()[0], e = a.ref;
        a.crouch = a.planting = a.defusing = false;
        a.reloadingUntil = a.castUntil = a.switchUntil = a.relCode = 0;
        // the squad step writes aimYaw to the body (syncActorVisual); the placed bot gets the same here
        const turn = (yaw) => { a.aimYaw = a.yaw = e.mesh.rotation.y = yaw; };
        return { phase: matchMode.phase, squad: e.v25 === a, worst, seen, one: __strafe(e, 1, turn), other: __strafe(e, -1, turn) };
    });
    assert.deepEqual([r.phase, r.squad], ['live', true]);
    assert.ok(r.seen > 100 && r.worst < 0.1, `squad bots face where they aim (${r.seen} looks, at worst ${r.worst} degrees off)`);
    assertOnTarget(r.one, 'strafing one way');
    assertOnTarget(r.other, 'strafing the other way');
    assert.deepEqual(errors, []);
});

test('Deathmatch: a bot shooting a bot is drawn facing it, with Enhanced Animations on and off', { timeout: 400000 }, async () => {
    const { errors, frames, evaluate } = await boot({ initScript: HELPERS });
    await evaluate(() => tacticalDirector.setGameMode('deathmatch'));
    await frames(2);
    for (const look of ['on', 'off']) {
        await evaluate((look) => document.querySelector(`#setting-anim-detail-pills [data-animdetail="${look}"]`).click(), look);
        await frames(2);
        const r = await evaluate(() => {
            V27.animation.cfg.lodOverride = 0;
            // Two bots about 5.7 m apart with a clear line, nearer each other than you; the others sit this out
            const P = characterController.position;
            const free = (x, z) => !resolveEnemyMapCollision(new THREE.Vector3(x, 0, z), 0.8, true) && Math.hypot(P.x - x, P.z - z) > 12;
            // The wall checks the duel makes, at its exact length. From the spot [-26, 0] the line between the two runs
            // through a box's corner (x -25, z 1), where rounding decides what is clear: with a rounded length the search
            // could take a spot where one of the two cannot see the other
            const apart = Math.hypot(4, 4);
            let spot = null;
            for (let x = -30; x <= 30 && !spot; x += 2) for (let z = -30; z <= 30 && !spot; z += 2) {
                if (free(x, z) && free(x + 4, z + 4) && agentSystem.hasWallLineOfSight(new THREE.Vector3(x, 1.45, z), new THREE.Vector3(x + 4, 1.3, z + 4), apart)
                    && agentSystem.hasWallLineOfSight(new THREE.Vector3(x + 4, 1.45, z + 4), new THREE.Vector3(x, 1.3, z), apart)) spot = [x, z];
            }
            const pair = enemyObjects.filter((e) => e.isActive && !e.hit).slice(0, 2);
            const rest = enemyObjects.filter((e) => e.isActive && !pair.includes(e));
            for (const e of rest) e.isActive = false;
            let t = performance.now();
            pair.forEach((e, i) => {
                e.mesh.position.set(spot[0] + 4 * i, 0, spot[1] + 4 * i);
                e.mesh.rotation.y = Math.atan2(P.x - e.mesh.position.x, P.z - e.mesh.position.z);   // hunting you until it sees a bot
                e.renderActive = e.mesh.visible = true;
                __calm(e);
                e.health = 1000;
                e.poseDirty = true;
                syncEnemyBroadphase(e);
            });
            for (let i = 0; i < 30; i++) V27.animation.prePackUpdate(1 / 60, t += 1000 / 60);
            const lines = [];
            const trail = createBulletTrail;
            createBulletTrail = function (origin, dir) { lines.push(Math.atan2(dir.x, dir.z)); return trail.apply(this, arguments); };
            for (const e of pair) e.dmNextShotAt = 0;
            dmMode._duels(performance.now());
            createBulletTrail = trail;
            V27.animation.prePackUpdate(1 / 60, t += 1000 / 60);
            const shots = pair.map((e, i) => {
                const o = pair[1 - i].mesh.position;
                const at = Math.atan2(o.x - e.mesh.position.x, o.z - e.mesh.position.z);
                const d = __drawn(e);
                return {
                    line: lines.length > i ? __offDeg(lines[i], at) : null,
                    front: __offDeg(d.front, at),
                    rifle: d.rifle === undefined ? null : __offDeg(d.rifle, at)
                };
            });
            for (const e of rest) e.isActive = true;
            return { ea: enhancedAnim.on, shot: lines.length, shots };
        });
        assert.equal(r.ea, look === 'on');
        assert.equal(r.shot, 2, `${look}: each of the two shot at the other`);
        for (const s of r.shots) {
            assert.ok(s.line < 1, `${look}: the shot goes to the other bot (${JSON.stringify(r.shots)})`);
            assert.ok(s.front < 1, `${look}: the shooter is drawn facing it (${JSON.stringify(r.shots)} degrees off)`);
            if (look === 'on') assert.ok(s.rifle < 8, `${look}: its rifle points at it (${JSON.stringify(r.shots)} degrees off)`);
        }
    }
    assert.deepEqual(errors, []);
});
