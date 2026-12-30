'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

test('your body: shown in play in your agent colour, hidden in menus, replays, while down and with Show Body off', { timeout: 300000 }, async () => {
    const { errors, frames, evaluate } = await boot({ quality: 'high' });
    await evaluate(() => { window.updateEnemies = () => {}; agentSystem.selectAgent('phoenix'); });
    await frames(3);
    const r = await evaluate(() => {
        const out = {};
        // Since V2.7 the body follows its frame update too. Two readings after both: whether the body's group is shown
        // (by either update), and whether anything of it writes colour into the picture. With Show Body off the group
        // stays for an unseen copy that casts its shadow (materials that write no colour); in menus, replays and while
        // down the group itself is hidden
        const vis = () => {
            playerBody.update(1 / 60);
            const own = playerBody.group.visible;
            if (typeof V27 !== 'undefined' && V27.animation) V27.animation.updateFrame(1 / 60, performance.now());
            const framed = playerBody.group.visible;
            let n = 0;
            if (framed) playerBody.group.traverseVisible((o) => { if (o.isMesh && o.material.colorWrite !== false) n++; });
            return { own, framed, drawn: n > 0 };
        };
        out.play = vis();
        const c = playerBody.accentMat.color.clone().convertLinearToSRGB(), want = new THREE.Color('#ff9d2e');
        out.colour = Math.abs(c.r - want.r) + Math.abs(c.g - want.g) + Math.abs(c.b - want.b) < 0.02;
        const feet = camera.position.y - characterController.height;
        out.feet = Math.abs(playerBody.group.position.y - feet) < 1e-6;
        // Behind the eye, facing the same way
        const yaw = camera.rotation.y;
        out.behind = (playerBody.group.position.x - camera.position.x) * -Math.sin(yaw) + (playerBody.group.position.z - camera.position.z) * -Math.cos(yaw) < 0;
        out.yaw = Math.abs(playerBody.group.rotation.y - yaw) < 1e-6;
        mainMenu.show('pause'); out.menu = vis(); mainMenu.resume();
        replayDirector.clip = { kind: 'test' }; out.replay = vis(); replayDirector.clip = null;
        game.health = 0; out.dead = vis(); game.health = 100;
        document.querySelector('#setting-showbody-pills [data-showbody="off"]').click(); out.off = vis();
        document.querySelector('#setting-showbody-pills [data-showbody="on"]').click(); out.on = vis();
        out.saved = JSON.parse(localStorage.getItem('valorant_v16_user_settings') || '{}').showBody;
        return out;
    });
    const shown = { own: true, framed: true, drawn: true }, hidden = { own: false, framed: false, drawn: false };
    assert.deepEqual(r.play, shown, 'in play: shown and drawn');
    assert.ok(r.colour, 'Phoenix orange');
    assert.ok(r.feet && r.behind && r.yaw, 'stands under and just behind the eye, facing your way');
    assert.deepEqual({ menu: r.menu, replay: r.replay, dead: r.dead }, { menu: hidden, replay: hidden, dead: hidden }, 'menus, replays, down: the body itself is hidden');
    assert.equal(r.off.drawn, false, 'Show Body off: nothing of it is drawn');
    assert.deepEqual(r.on, shown, 'Show Body on again: shown and drawn');
    assert.equal(r.saved, true);
    assert.deepEqual(errors, []);
});

// the classic legs: Enhanced Animations chosen off (V2.7 turns them on by default)
const CLASSIC = () => { try { const k = 'valorant_v16_user_settings'; const o = JSON.parse(localStorage.getItem(k) || '{}'); o.animDetail = 'off'; o.animDetailChosen = true; localStorage.setItem(k, JSON.stringify(o)); } catch (e) {} };

test('walk, stand, jump and crouch poses; the body casts a shadow; no new shader programs', { timeout: 300000 }, async () => {
    const { page, errors, evaluate } = await boot({ quality: 'high', initScript: CLASSIC });
    const r = await evaluate(() => {
        window.updateEnemies = () => {};
        window.presentPlayerCamera = () => {};
        const out = {};
        const cc = characterController;
        const step = (dx, n) => { for (let i = 0; i < n; i++) { camera.position.x += dx; playerBody.update(1 / 60); } };
        // V1.8 Ascent: a sunlit patch of the mid courtyard (the 8 m walls shade its edges)
        camera.position.set(-11, 1.7, 4); camera.rotation.set(0, 0, 0, 'YXZ');
        playerBody.lastX = -11; playerBody.lastZ = 4;
        cc.grounded = true; cc.height = 1.7;
        // Walking (6 m/s): legs swing in opposite directions
        let maxSwing = 0, opposite = true;
        for (let i = 0; i < 60; i++) {
            step(0.1, 1);
            const a = playerBody.legs[0].rotation.x, b = playerBody.legs[1].rotation.x;
            maxSwing = Math.max(maxSwing, Math.abs(a));
            if (Math.abs(a) > 0.05 && Math.sign(a) === Math.sign(b)) opposite = false;
        }
        out.walk = { amp: playerBody.amp, maxSwing, opposite };
        // Standing still: the stride settles
        step(0, 90);
        out.stand = playerBody.amp;
        // In the air: legs tuck
        cc.grounded = false; step(0, 30);
        out.air = [playerBody.legs[0].rotation.x, playerBody.legs[1].rotation.x];
        cc.grounded = true; step(0, 60);
        // Crouched: shorter, feet still on the floor
        cc.height = 1.0; camera.position.y = 1.0; step(0, 1);
        out.crouch = { scale: playerBody.group.scale.y, feet: playerBody.group.position.y };
        cc.height = 1.7; camera.position.y = 1.7; step(0, 1);
        // Enhanced Animations' legs: their stride keeps time with your running speed; run forwards at it
        enhancedAnim.set(true);
        const top = cc.terminalSpeed(cc.walkSpeed * (cc.speedMultiplier || 1));
        camera.position.set(-11, 1.7, 4); playerBody.lastX = -11; playerBody.lastZ = 4;
        let eaSwing = 0, eaOpposite = true;
        for (let i = 0; i < 60; i++) {
            camera.position.z -= top; playerBody.update(1 / 60);
            const a = playerBody.legs[0].rotation.x, b = playerBody.legs[1].rotation.x;
            eaSwing = Math.max(eaSwing, Math.abs(a));
            if (Math.abs(a) > 0.05 && Math.sign(a) === Math.sign(b)) eaOpposite = false;
        }
        out.ea = { amp: playerBody.amp, maxSwing: eaSwing, opposite: eaOpposite };
        camera.position.set(-11, 1.7, 4); playerBody.lastX = -11; playerBody.lastZ = 4;
        step(0, 90);
        out.ea.stand = playerBody.amp;
        enhancedAnim.set(false);
        step(0, 2);

        // Shadow: the floor next to the body is darker with the body shown
        const rt = new THREE.WebGLRenderTarget(64, 64); rt.texture.encoding = THREE.sRGBEncoding;
        // A narrow view of the floor where the shadow falls (about 2 m across, the body
        // itself out of frame), so the shadow is a large part of the picture
        const cam = new THREE.PerspectiveCamera(14, 1, 0.1, 100);
        const sun = directionalLight.position.clone().normalize();
        const p = playerBody.group.position;
        // Where the body's shadow falls: away from the sun, about 1 m out
        const sx = p.x - sun.x / Math.max(0.2, sun.y) * 1.0, sz = p.z - sun.z / Math.max(0.2, sun.y) * 1.0;
        cam.position.set(sx, 9, sz + 0.01); cam.lookAt(sx, 0, sz);
        const lum = () => {
            shadowManager.markEvent(); shadowManager.beforeRender(performance.now() + 1e5);
            renderer.setRenderTarget(rt); renderer.setClearColor(0, 1); renderer.clear(); renderer.render(scene, cam);
            const px = new Uint8Array(64 * 64 * 4); renderer.readRenderTargetPixels(rt, 0, 0, 64, 64, px); renderer.setRenderTarget(null);
            let s = 0; for (let i = 0; i < px.length; i += 4) s += px[i] + px[i + 1] + px[i + 2]; return s / (64 * 64 * 3);
        };
        playerBody.group.visible = true;
        const withBody = lum();
        playerBody.group.visible = false;
        const without = lum();
        playerBody.group.visible = true;
        out.shadow = [withBody, without];
        return out;
    });
    assert.ok(r.walk.amp > 0.8 && r.walk.maxSwing > 0.3, `walking swings the legs (${r.walk.amp.toFixed(2)}, ${r.walk.maxSwing.toFixed(2)})`);
    assert.ok(r.walk.opposite, 'legs swing in opposite directions');
    assert.ok(r.stand < 0.05, `standing still settles (${r.stand})`);
    assert.ok(r.air[0] < -0.1 && r.air[1] < -0.05, 'legs tuck in the air');
    assert.ok(r.ea.amp > 0.8 && r.ea.maxSwing > 0.3 && r.ea.opposite && r.ea.stand < 0.05, `Enhanced Animations: running swings the legs (${JSON.stringify(r.ea)})`);
    // (V2.7.3 stops shrinking the body at 0.68 so your knees stay in view)
    assert.ok(r.crouch.scale <= 0.68 + 1e-9 && Math.abs(r.crouch.feet) < 1e-6, `crouched: shorter (${r.crouch.scale.toFixed(2)}) with feet on the floor`);
    assert.ok(r.shadow[0] < r.shadow[1] - 3, `the body casts a shadow (${r.shadow[0].toFixed(1)} vs ${r.shadow[1].toFixed(1)})`);
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark);
    assert.equal(stalls, 0);
    assert.deepEqual(errors, []);
});
