'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

test('bots spawn in their archetype colours (not black), and the highlight colour applies to live bots', { timeout: 240000 }, async () => {
    const { errors, evaluate } = await boot();
    const colours = () => evaluate(() => enemyObjects.filter((e) => e.isActive).map((e) => {
        const arch = ENEMY_ARCHETYPES[e.archetype] || ENEMY_ARCHETYPES.standard;
        const want = enemyPartPalette(arch);
        return {
            torso: e.leaves[0].material.color.getHex(), head: e.leaves[1].material.color.getHex(),
            wantTorso: new THREE.Color(want[0]).convertSRGBToLinear().getHex(), wantHead: new THREE.Color(want[1]).convertSRGBToLinear().getHex()
        };
    }));
    const start = await colours();
    assert.ok(start.length > 0);
    for (const c of start) {
        assert.notEqual(c.torso, 0, 'torso is not black');
        assert.notEqual(c.head, 0, 'head is not black');
        assert.equal(c.torso, c.wantTorso);
        assert.equal(c.head, c.wantHead);
    }
    // Switching the highlight colour recolours bots already on the map, and back
    await evaluate(() => { game.userSettings.enemyHighlightColor = 'yellow'; settingsManager.applyEnemyHighlightColor(); });
    for (const c of await colours()) assert.equal(c.torso, c.wantTorso, 'yellow highlight applied');
    await evaluate(() => { game.userSettings.enemyHighlightColor = 'red'; settingsManager.applyEnemyHighlightColor(); });
    for (const c of await colours()) assert.equal(c.torso, c.wantTorso, 'archetype colour restored');
    assert.deepEqual(errors, []);
});

test('bots walk, flinch, recoil and topple over; hitboxes stay put; no shader compiles', { timeout: 300000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'high' });
    await evaluate(() => { game.userSettings.charDetail = 'on'; applyVisualOverrides(); });
    await frames(3);
    const r = await evaluate(() => {
        // V2.3 (WP7): the topple numbers below are pinned to Agent Identity off (V2.2's topple); identity on (the death
        // styles) is checked after them
        const setIdentity = (v) => { game.userSettings.agentIdentity = v; V23.core.applySettings(game.userSettings, 'agentIdentity'); };
        setIdentity('off');
        const e = enemyObjects.find((x) => x.isActive && !x.hit);
        const out = {};
        // Walking: 1 m per second for 1 s of simulation ticks (and, from V2.7.1, of the unified animation that the frame
        // loop runs before packing)
        const v27 = typeof V27 !== 'undefined' && V27.animation;
        const t0 = performance.now();
        let frame = 0;
        const prePack = () => { if (v27) V27.animation.prePackUpdate(1 / 60, t0 + frame++ * 1000 / 60); };
        // what the batch draws for the bot: (stride phase, stride, flinch, recoil)
        const drawn = () => {
            packEnemyBatches();
            const a = e.page.meshes[0].geometry.attributes.instanceAnim, s = e.page.members.indexOf(e);
            return [a.getX(s), a.getY(s), a.getZ(s), a.getW(s)];
        };
        // how far the drawn stride phase has turned, tick by tick (it wraps at a full turn)
        let lastPhase = drawn()[0];
        out.drawnTurn = 0;
        for (let i = 0; i < 60; i++) {
            e.mesh.position.x += 1 / 60;
            updateEnemyAnimation(1 / 60);
            prePack();
            const ph = drawn()[0];
            out.drawnTurn += Math.atan2(Math.sin(ph - lastPhase), Math.cos(ph - lastPhase));
            lastPhase = ph;
        }
        out.walkAmt = e.animAmt;
        out.phase = e.animPhase;
        packEnemyBatches();
        const page = e.page, slot = page.members.indexOf(e);
        const a = page.meshes[0].geometry.attributes.instanceAnim;
        out.attr = [a.getX(slot), a.getY(slot)];
        // Enhanced Animations (the default from V2.7) writes its own pose values into the batch
        out.ea = enhancedAnim.on;
        out.state = enhancedAnim.on ? [e.eaV[0], e.eaV[1]] : [e.animPhase, e.animAmt];
        // Hit proxies keep their plain transform (identity relative to the bot)
        e.mesh.updateMatrixWorld(true);
        out.proxiesStill = e.leaves.every((l) => l.matrixWorld.equals(e.mesh.matrixWorld));
        // Standing still: the walk fades out, in the classic values and in what is drawn
        for (let i = 0; i < 60; i++) { updateEnemyAnimation(1 / 60); prePack(); }
        out.restAmt = e.animAmt;
        out.restDrawn = drawn()[1];
        // Non-lethal hit: flinch; it decays within half a second
        e.health = 1000;
        damageEnemyActor(e, 10, performance.now(), Date.now(), 'Test', 'torso');
        out.flinch = e.animFlinch;
        for (let i = 0; i < 40; i++) updateEnemyAnimation(1 / 60);
        out.flinchAfter = e.animFlinch;
        // Shooting: recoil (low content skips some shots at random, so try a few)
        game.health = 1000;
        for (let i = 0; i < 20 && !e.animRecoil; i++) enemyShoot(e);
        out.recoil = e.animRecoil;
        game.health = 100;
        // Something drawn for the respawn to reset: a stride, a flinch and a shot's recoil
        for (let i = 0; i < 30; i++) { e.mesh.position.x += 1 / 60; updateEnemyAnimation(1 / 60); prePack(); }
        e.health = 1000;
        damageEnemyActor(e, 10, performance.now(), Date.now(), 'Test', 'torso');
        game.health = 1000;
        e.animRecoil = 0;
        for (let i = 0; i < 20 && !e.animRecoil; i++) enemyShoot(e);
        game.health = 100;
        prePack();
        out.beforeDeath = drawn();
        // Death: topples onto the floor, then leaves the scene. The bot faces you (the shooter). With Enhanced
        // Animations it falls away from the shot (the tilt is read from the body's up axis). The classic topple does not
        // read the shot: it pitches the group by a positive rotation.x (yaw outermost), and that sign is what is checked
        const topple = () => {
            const P = characterController.position, up = new THREE.Vector3();
            const away = new THREE.Vector3(e.mesh.position.x - P.x, 0, e.mesh.position.z - P.z).normalize();
            e.mesh.rotation.set(0, Math.atan2(-away.x, -away.z), 0);
            e.health = 1;
            e.armor = 0;
            const ea = enhancedAnim.on;
            damageEnemyActor(e, 999, performance.now(), Date.now(), 'Test', 'torso');
            let maxTilt = 0, pitch = 0, minY = 1e9, ticks = 0, back = 0;
            for (; ticks < 400 && e.renderActive; ticks++) {
                stepActorAnimations();
                const tilt = Math.acos(Math.max(-1, Math.min(1, up.set(0, 1, 0).applyQuaternion(e.mesh.quaternion).y)));
                maxTilt = Math.max(maxTilt, tilt);
                pitch = Math.max(pitch, e.mesh.rotation.x);
                if (tilt > 1.3 && ticks < 120) { minY = Math.min(minY, e.mesh.position.y); up.y = 0; back = up.normalize().dot(away); }
            }
            return { ea, maxTilt, pitch, back, lyingY: minY, deathTicks: ticks, gone: !e.renderActive };
        };
        out.falls = [topple()];
        // Respawn resets the pose, the drawn one too (after the frame's pre-pack update)
        respawnEnemy(e);
        out.respawn = [e.mesh.rotation.x, e.mesh.rotation.z, e.animAmt, e.animFlinch];
        prePack();
        out.respawnDrawn = drawn().slice(1);
        // Where that was the enhanced fall, the classic one too (Enhanced Animations off)
        if (enhancedAnim.on) {
            enhancedAnim.set(false);
            out.falls.push(topple());
            respawnEnemy(e);
            enhancedAnim.set(true);
        }
        // V2.3 (WP7): Agent Identity on: a death style (design 9.8) still lies on the floor, keeps 90-300 ticks and leaves
        // the scene; the respawn resets it too (its rotation is the group's, set by activateEnemy)
        setIdentity('on');
        const st = [];
        for (let k = 0; k < 3; k++) {
            e.health = 1;
            e.armor = 0;
            damageEnemyActor(e, 999, performance.now(), Date.now(), 'Test', ['torso', 'head', 'legs'][k]);
            const a = actorAnimations.find((x) => x.actor === e && x.kind === 'topple');
            let n = 0, minLie = 1e9, up = 1;
            for (; n < 400 && e.renderActive; n++) {
                stepActorAnimations();
                if (a.lieT >= 0 && a.t - a.lieT < 0.9) { minLie = Math.min(minLie, e.mesh.position.y); up = Math.min(up, new THREE.Vector3(0, 1, 0).applyQuaternion(e.mesh.quaternion).y); }
            }
            st.push({ style: a.v23 ? a.v23.name : null, ticks: n, minLie, up, gone: !e.renderActive });
            respawnEnemy(e);
        }
        out.styled = st;
        out.respawnOn = [e.mesh.rotation.x, e.mesh.rotation.z];
        return out;
    });
    assert.ok(r.walkAmt > 0.2, `walk amount builds up (${r.walkAmt})`);
    assert.ok(r.phase > 0, 'walk phase advances');
    assert.ok(r.drawnTurn > 2, `the drawn stride phase turns as the bot walks (${r.drawnTurn})`);
    assert.ok(Math.abs(r.attr[0] - r.state[0]) < 1e-5 && Math.abs(r.attr[1] - r.state[1]) < 1e-5, `the batch carries the animation state (${r.attr} vs ${r.state})`);
    if (r.ea) assert.ok(r.state[1] > 0.2, `the enhanced walk builds up (${r.state[1]})`);
    assert.ok(r.proxiesStill, 'hit proxies are not animated');
    assert.ok(r.restAmt < 0.01, 'walk fades out when standing');
    assert.ok(r.restDrawn < 0.01, `the drawn stride fades out too (${r.restDrawn})`);
    assert.ok(r.flinch > 0.5 && r.flinchAfter < 0.1, `flinch on hit, then settles (${r.flinch} -> ${r.flinchAfter})`);
    assert.ok(r.recoil > 0.5, 'rifle recoil on a shot');
    for (const f of r.falls) {
        const look = f.ea ? 'enhanced' : 'classic';
        assert.ok(f.maxTilt > 1.3 && f.maxTilt < 1.5, `${look}: falls flat (${f.maxTilt})`);
        if (f.ea) assert.ok(f.back > 0.9, `${look}: onto its back, away from the shot (${f.back})`);
        else assert.ok(f.pitch > 1.3 && f.pitch < 1.5, `${look}: its pitch goes the way it always has (rotation.x ${f.pitch})`);
        assert.ok(f.lyingY >= 0, `${look}: lies on the floor, not through it`);
        assert.ok(f.gone && f.deathTicks > 90 && f.deathTicks < 300, `${look}: stays down for a moment, then is cleared (${f.deathTicks} ticks)`);
    }
    assert.ok(r.falls.some((f) => !f.ea), 'the classic topple was checked');
    assert.deepEqual(r.respawn, [0, 0, 0, 0], 'respawn resets the pose');
    // (a light hit's flinch starts near 0.3: it varies with the bot's agent)
    assert.ok(r.beforeDeath.slice(1).every((v) => v > 0.1), `drawn walking, flinching and recoiling before the death (${r.beforeDeath})`);
    assert.ok(r.respawnDrawn.every((v) => Math.abs(v) < 0.01), `respawn resets the drawn stride, flinch and recoil (${r.respawnDrawn})`);
    // V2.3 (WP7): identity on: death styles
    for (const s of r.styled) {
        assert.ok(s.style, `identity on: a death style (${JSON.stringify(s)})`);
        assert.ok(s.gone && s.ticks > 90 && s.ticks < 300, `identity on: stays down for a moment, then is cleared (${JSON.stringify(s)})`);
        assert.ok(s.minLie >= 0 && s.up < 0.35, `identity on: lies on the floor (${JSON.stringify(s)})`);
    }
    assert.deepEqual(r.respawnOn, [0, 0], 'identity on: respawn resets the pose');
    await frames(5);
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark, 'no new shader programs');
    assert.equal(stalls, 0);
    assert.deepEqual(errors, []);
});
