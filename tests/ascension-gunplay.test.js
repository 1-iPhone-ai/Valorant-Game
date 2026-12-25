// V3.0 Ascension, gunplay: repeatable drills for responsiveness, recoil recovery, movement accuracy, ADS, switching,
// melee, hit feedback and footsteps, each run at 30, 60 and 144 Hz on a virtual clock (gunplay-drill.js), through the
// game's own mouse, keyboard and controller handlers. Numbers are printed on GUNPLAY lines.
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { boot, closeBrowser } = require('./harness');
const { installDrill } = require('./gunplay-drill');

const FILE = process.env.GAME_FILE_GUNPLAY || 'game/valorant-fps.html';
const RATES = [30, 60, 144];
const SHOTS = process.env.GUNPLAY_SHOTS || null;
const log = (name, data) => console.log('GUNPLAY ' + name + ' ' + JSON.stringify(data));

function fakePad() {
    const pad = {
        id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })),
        vibrationActuator: { playEffect: () => Promise.resolve('complete') }
    };
    window.__pad = pad;
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
}

const PAGE = () => {
    Element.prototype.requestPointerLock = function () {};
    document.exitPointerLock = function () {};
    window.updateEnemies = () => {};
    try { tacticalEnhancements.toggleWingmanAI(false); } catch (e) {}
    game.userSettings.breakables = false; breakables.applyEnabled();
    window.__shots = []; window.__slashes = []; window.__steps = [];
    const wrap = (name, list) => { const real = soundFX[name]; soundFX[name] = function (...a) { list.push({ t: __drill.now(), a }); return real.apply(this, a); }; };
    wrap('gunshot', __shots); wrap('knifeSlash', __slashes); wrap('step', __steps);
    window.__mouse = (type, button) => document.body.dispatchEvent(new MouseEvent(type, { button, bubbles: true }));
    window.__key = (type, code) => document.body.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true }));
    window.__tapKey = (code) => { __key('keydown', code); __key('keyup', code); };
    // A treadmill: the run speed crosses any open ground of the map in a second, so after each sim step the player (and
    // where the footsteps last saw them) is put back once 4 m from the start. __travel is the ground covered
    const HOME = { x: 4, z: 10 };                    // open for 7 m or more in every direction on Ascent
    window.__travel = 0;
    V30.on('simStep', () => {
        const cc = characterController;
        __travel += Math.hypot(cc.position.x - cc.prevSimPosition.x, cc.position.z - cc.prevSimPosition.z);
        const dx = cc.position.x - HOME.x, dz = cc.position.z - HOME.z;
        if (Math.hypot(dx, dz) <= 4) return;
        for (const p of [cc.position, cc.prevSimPosition]) { p.x -= dx; p.z -= dz; }
        if (footsteps.lastX !== null) { footsteps.lastX -= dx; footsteps.lastZ -= dz; }
    });
    // Everything let go, standing on open ground, guns cold and full
    window.__rest = (hz, weapon) => {
        __mouse('mouseup', 0); __mouse('mouseup', 2);
        for (const i in __pad.buttons) __press(i, false);
        for (const c of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space', game.userSettings.keybinds.crouch]) __key('keyup', c);
        if (game.adsActive) setAdsState(false);
        const cc = characterController;
        cc.setCrouching(false); cc.setSprinting(false); cc.reset();
        cc.position.set(HOME.x, 1.7, HOME.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        camera.position.copy(cc.position); camera.rotation.set(0, Math.PI, 0, 'YXZ');
        game.health = 100;
        if (weapon) { if (['classic', 'frenzy', 'ghost', 'bandit', 'sheriff'].includes(weapon) || ['vandal', 'phantom', 'spectre', 'odin', 'operator', 'marshal'].includes(weapon)) equipGun(weapon); else switchWeapon(weapon); }
        __drill.run(1600, hz);
        const w = game.weapons[game.activeWeapon];
        if (w && !w.isMelee) w.ammo = w.maxAmmo;
        __shots.length = 0; __slashes.length = 0; __steps.length = 0;
    };
    window.__gaps = (list) => list.slice(1).map((e, i) => e.t - list[i].t);
    window.__mean = (v) => v.reduce((a, b) => a + b, 0) / (v.length || 1);
};

let ctx;
const evaluate = (fn, arg) => ctx.evaluate(fn, arg);
const atRates = async (fn, arg) => { const out = {}; for (const hz of RATES) out[hz] = await evaluate(fn, [hz, arg]); return out; };
const spread = (values) => Math.max(...values) - Math.min(...values);

before(async () => {
    ctx = await boot({ file: FILE, quality: 'medium', initScript: fakePad });
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    ctx.page.setDefaultTimeout(180000);
    await installDrill(ctx.page);
    await evaluate(PAGE);
}, { timeout: 300000 });
after(closeBrowser);

test('input to shot: mouse and keyboard act as the event arrives, the controller in the next frame', { timeout: 300000 }, async () => {
    const r = await atRates(([hz]) => {
        const out = {};
        __rest(hz, 'vandal');
        let t0 = __drill.now();
        __mouse('mousedown', 0); __mouse('mouseup', 0);             // down and up inside one frame
        out.mouseClick = __shots.length ? __shots[0].t - t0 : null;
        __rest(hz, 'vandal');
        game.weapons.rifle.ammo = 10;
        __tapKey('KeyR'); out.reloadKey = game.reloading;
        __drill.run(4000, hz);
        __tapKey('Digit3'); out.switchKey = game.activeWeapon;
        __rest(hz, 'vandal');
        // the controller is polled once a frame: a press between two frames waits for the next one
        __drill.advance(1);
        t0 = __drill.now();
        __press(gamepadController.map.fire, true);
        __drill.run(200, hz);
        out.padFire = __shots.length ? __shots[0].t - t0 : null;
        __press(gamepadController.map.fire, false);
        return out;
    });
    log('input', r);
    for (const hz of RATES) {
        assert.equal(r[hz].mouseClick, 0, `${hz} Hz: a click shorter than a frame fires at once`);
        assert.equal(r[hz].reloadKey, true, `${hz} Hz: R reloads at once`);
        assert.equal(r[hz].switchKey, 'pistol', `${hz} Hz: 3 switches to the pistol at once`);
        assert.ok(r[hz].padFire !== null && r[hz].padFire <= 1000 / hz + 0.01, `${hz} Hz: the pad fires within one frame (${r[hz].padFire} ms)`);
    }
});

test('automatic fire keeps each gun\'s rate at every frame rate, mouse and controller', { timeout: 300000 }, async () => {
    const r = await atRates(([hz]) => {
        const out = {};
        for (const id of ['vandal', 'phantom', 'spectre']) {
            __rest(hz, id);
            __mouse('mousedown', 0); __drill.run(2000, hz); __mouse('mouseup', 0);
            const mouse = __mean(__gaps(__shots));
            __rest(hz, id);
            __press(gamepadController.map.fire, true); __drill.run(2000, hz); __press(gamepadController.map.fire, false);
            out[id] = { rate: GUN_DEFS[id].fireRate, mouse: +mouse.toFixed(2), pad: +__mean(__gaps(__shots)).toFixed(2) };
        }
        return out;
    });
    log('cadence_ms', r);
    for (const hz of RATES) for (const [id, v] of Object.entries(r[hz])) {
        for (const how of ['mouse', 'pad']) assert.ok(Math.abs(v[how] - v.rate) <= v.rate * 0.04, `${hz} Hz ${id} ${how}: ${v[how]} ms per shot, the gun's is ${v.rate}`);
    }
});

test('recoil recovery takes the same time at every frame rate and returns the view', { timeout: 300000 }, async () => {
    const r = await atRates(([hz]) => {
        const out = {};
        for (const id of ['vandal', 'phantom', 'sheriff']) {
            __rest(hz, id);
            const pitch0 = camera.rotation.x;
            __mouse('mousedown', 0); __drill.run(id === 'sheriff' ? 10 : 700, hz); __mouse('mouseup', 0);
            const last = __shots[__shots.length - 1].t, kicked = camera.rotation.x - pitch0;
            let done = null;
            __drill.run(1500, hz, { each: (t) => { if (done === null && game.recoilAccumPitch < 1e-4) done = t - last; } });
            let cold = null;
            __drill.run(1500, hz, { each: (t) => { if (cold === null && game.recoilHeat === 0) cold = t - last; } });
            out[id] = { shots: __shots.length, kickDeg: +(kicked * 180 / Math.PI).toFixed(2), recoveredMs: done === null ? null : +done.toFixed(1), leftDeg: +((camera.rotation.x - pitch0) * 180 / Math.PI).toFixed(3) };
        }
        return out;
    });
    log('recoil', r);
    for (const id of ['vandal', 'phantom', 'sheriff']) {
        const times = RATES.map((hz) => r[hz][id].recoveredMs);
        assert.ok(times.every((t) => t !== null), `${id} recovers (${times})`);
        assert.ok(spread(times) <= 1000 / 30 + 0.5, `${id}: recovery within one 30 Hz frame across rates (${times})`);
        for (const hz of RATES) assert.ok(Math.abs(r[hz][id].leftDeg) < 0.05, `${hz} Hz ${id}: the view is back (${r[hz][id].leftDeg} deg left)`);
    }
});

test('movement accuracy: the same error at every frame rate, and counter-strafing restores it', { timeout: 300000 }, async () => {
    const r = await atRates(([hz]) => {
        const def = GUN_DEFS.vandal, cc = characterController, deg = (x) => +(x * 180 / Math.PI).toFixed(3);
        const out = {};
        const measure = (keys) => {
            __rest(hz, 'vandal');
            for (const k of keys) __key('keydown', k);
            __drill.run(900, hz);
            const err = deg(gunplay.moveError(def)), frac = +gunplay.frac.toFixed(3);
            for (const k of keys) __key('keyup', k);
            const t0 = __drill.now();
            let back = gunplay.moveError(def) === 0 ? 0 : null;
            if (back === null) __drill.run(1500, hz, { each: (t) => { if (back === null && gunplay.moveError(def) === 0) back = t - t0; } });
            return { err, frac, accurateAfterMs: back === null ? null : +back.toFixed(1) };
        };
        out.stand = measure([]);
        out.walk = measure(['KeyW']);
        out.strafe = measure(['KeyD']);
        out.sprint = measure(['ShiftLeft', 'KeyW']);
        out.crouch = measure([game.userSettings.keybinds.crouch, 'KeyW']);
        __rest(hz, 'vandal');
        __key('keydown', 'Space');
        __drill.run(150, hz);
        out.air = { err: deg(gunplay.moveError(def)), grounded: cc.grounded };
        __key('keyup', 'Space');
        return out;
    });
    log('movement', r);
    for (const hz of RATES) {
        assert.equal(r[hz].stand.err, 0, `${hz} Hz: standing is exact`);
        assert.ok(r[hz].walk.err > 1, `${hz} Hz: running a rifle is inaccurate (${r[hz].walk.err} deg)`);
        assert.ok(r[hz].air.err > r[hz].walk.err && !r[hz].air.grounded, `${hz} Hz: airborne is worse`);
        // friction takes a run to the counter-strafe window in 8 sim steps, a sprint in 11; seen at the next frame
        for (const [k, steps] of [['walk', 8], ['strafe', 8], ['sprint', 11]]) {
            const ms = r[hz][k].accurateAfterMs;
            assert.ok(ms !== null && ms <= steps * 1000 / 60 + 1000 / hz + 0.5, `${hz} Hz ${k}: accurate again ${ms} ms after the keys are let go`);
        }
    }
    for (const k of ['walk', 'strafe', 'sprint', 'crouch']) {
        assert.ok(spread(RATES.map((hz) => r[hz][k].err)) < 0.02, `${k}: the same error at every rate (${RATES.map((hz) => r[hz][k].err)})`);
        assert.ok(spread(RATES.map((hz) => r[hz][k].accurateAfterMs)) <= 1000 / 30 + 0.5, `${k}: the same counter-strafe at every rate (${RATES.map((hz) => r[hz][k].accurateAfterMs)})`);
    }
});

test('aiming down sights takes the same time at every frame rate', { timeout: 300000 }, async () => {
    const r = await atRates(([hz]) => {
        const out = {};
        for (const [id, how] of [['vandal', 'mouse'], ['operator', 'mouse'], ['vandal', 'pad']]) {
            __rest(hz, id);
            const down = () => how === 'mouse' ? __mouse('mousedown', 2) : __press(gamepadController.map.ads, true);
            const up = () => how === 'mouse' ? __mouse('mouseup', 2) : __press(gamepadController.map.ads, false);
            const t0 = __drill.now();
            down();
            let half = null, full = null;
            __drill.run(800, hz, { each: (t) => { if (half === null && game.adsProgress >= 0.5) half = t - t0; if (full === null && game.adsProgress === 1) full = t - t0; } });
            const t1 = __drill.now();
            up();
            let out0 = null;
            __drill.run(800, hz, { each: (t) => { if (out0 === null && game.adsProgress === 0) out0 = t - t1; } });
            out[id + ' ' + how] = { halfMs: half && +half.toFixed(1), fullMs: full && +full.toFixed(1), outMs: out0 && +out0.toFixed(1) };
        }
        return out;
    });
    log('ads', r);
    for (const k of Object.keys(r[60])) for (const m of ['halfMs', 'fullMs', 'outMs']) {
        const v = RATES.map((hz) => r[hz][k][m]);
        assert.ok(v.every((x) => x > 0), `${k} ${m} reached (${v})`);
        // the controller is read once a frame, so its start and end each add up to a frame
        assert.ok(spread(v) <= (k.endsWith('pad') ? 2 : 1) * 1000 / 30 + 0.5, `${k} ${m}: ${v} ms at ${RATES} Hz`);
    }
});

test('weapon switching and reloading: no hidden delay, and the knife flourish cannot cut a reload short', { timeout: 300000 }, async () => {
    const r = await atRates(([hz]) => {
        const out = {};
        __rest(hz, 'vandal');
        __tapKey('Digit3'); __mouse('mousedown', 0); __mouse('mouseup', 0);
        out.fireAfterSwitch = __shots.length;                        // fires in the same instant as the switch
        // as designed: the new gun's own cadence counts from the last shot, so a slower gun waits (recorded, not changed)
        __rest(hz, 'classic');
        __mouse('mousedown', 0); __mouse('mouseup', 0);
        const shot = __shots[0].t;
        __tapKey('Digit2');
        __shots.length = 0;
        __drill.run(2000, hz, { each: () => { if (!__shots.length) { __mouse('mousedown', 0); __mouse('mouseup', 0); } } });
        out.operatorAfterPistolMs = +(__shots[0].t - shot).toFixed(1);
        __rest(hz, 'vandal');
        game.weapons.rifle.ammo = 3;
        const t0 = __drill.now();
        __tapKey('KeyR');
        let done = null;
        __drill.run(5000, hz, { each: (t) => { if (done === null && !game.reloading) done = t - t0; } });
        out.reload = { ms: +done.toFixed(1), want: game.weapons.rifle.reloadTime * 1000, ammo: game.weapons.rifle.ammo };
        // knife: inspect flourish (R), then the pistol's reload right away
        __rest(hz, 'vandal');
        __tapKey('Digit4'); __drill.run(100, hz);
        __tapKey('KeyR'); __drill.run(100, hz);
        __tapKey('Digit3'); __drill.run(50, hz);
        game.weapons.pistol.ammo = 2;
        __tapKey('KeyR');
        const wait = game.weapons.pistol.reloadTime * 1000;
        __drill.run(Math.min(700, wait - 200), hz);                   // the flourish would have ended 560 ms after its R
        out.knifeThenReload = { stillReloading: game.reloading, ammo: game.weapons.pistol.ammo };
        __shots.length = 0; __mouse('mousedown', 0); __mouse('mouseup', 0);
        out.knifeThenReload.shotsDuringReload = __shots.length;
        __drill.run(wait, hz);
        out.knifeThenReload.after = { reloading: game.reloading, ammo: game.weapons.pistol.ammo, max: game.weapons.pistol.maxAmmo };
        return out;
    });
    log('switch_reload', r);
    for (const hz of RATES) {
        assert.equal(r[hz].fireAfterSwitch, 1, `${hz} Hz: fires right after a switch`);
        assert.ok(r[hz].operatorAfterPistolMs >= 1200 && r[hz].operatorAfterPistolMs <= 1200 + 1000 / hz + 1, `${hz} Hz: the Operator's own cadence (${r[hz].operatorAfterPistolMs} ms)`);
        assert.ok(Math.abs(r[hz].reload.ms - r[hz].reload.want) <= 1000 / hz + 1, `${hz} Hz: reload takes its time (${r[hz].reload.ms} ms)`);
        assert.deepEqual([r[hz].knifeThenReload.stillReloading, r[hz].knifeThenReload.ammo, r[hz].knifeThenReload.shotsDuringReload], [true, 2, 0], `${hz} Hz: the pistol is still reloading after the knife flourish's time`);
        assert.deepEqual([r[hz].knifeThenReload.after.reloading, r[hz].knifeThenReload.after.ammo], [false, r[hz].knifeThenReload.after.max]);
    }
});

test('melee timing holds at every frame rate; a knife cannot be swung while down or in the buy phase', { timeout: 300000 }, async () => {
    const r = await atRates(([hz]) => {
        const out = {};
        for (const [name, button] of [['light', 0], ['heavy', 2]]) {
            __rest(hz, 'knife');
            const t0 = __drill.now();
            let first = null;
            __drill.run(2300, hz, { each: () => { __mouse('mousedown', button); __mouse('mouseup', button); } });
            first = __slashes.length ? __slashes[0].t - t0 : null;
            out[name] = { n: __slashes.length, gapMs: +__mean(__gaps(__slashes)).toFixed(1) };
        }
        // down: no heavy stab, from the mouse or the pad's aim button
        __rest(hz, 'knife');
        game.health = 0;
        __mouse('mousedown', 2); __mouse('mouseup', 2); __drill.run(900, hz);
        __press(gamepadController.map.ads, true); __drill.run(200, hz); __press(gamepadController.map.ads, false); __drill.run(100, hz);
        __mouse('mousedown', 0); __mouse('mouseup', 0); __drill.run(100, hz);
        out.down = __slashes.length;
        // the buy phase of a match (only the flags matchMode.blocksPlayer reads are set, then put back)
        __rest(hz, 'knife');
        const was = [game.gameMode, matchMode.active, matchMode.phase, matchMode.playerDead];
        game.gameMode = 'match'; matchMode.active = true; matchMode.phase = 'buy'; matchMode.playerDead = false;
        __mouse('mousedown', 2); __mouse('mouseup', 2);
        out.buy = __slashes.length;
        [game.gameMode, matchMode.active, matchMode.phase, matchMode.playerDead] = was;
        return out;
    });
    log('melee', r);
    for (const hz of RATES) {
        const frame = 1000 / hz;
        assert.ok(r[hz].light.gapMs >= 380 && r[hz].light.gapMs <= 380 + frame + 1, `${hz} Hz light slashes every 380 ms (${r[hz].light.gapMs})`);
        assert.ok(r[hz].heavy.gapMs >= 720 && r[hz].heavy.gapMs <= 720 + frame + 1, `${hz} Hz heavy stabs every 720 ms (${r[hz].heavy.gapMs})`);
        assert.equal(r[hz].down, 0, `${hz} Hz: no knife while down`);
        assert.equal(r[hz].buy, 0, `${hz} Hz: no knife in the buy phase`);
    }
});

test('footsteps fall at the same spacing at every frame rate', { timeout: 300000 }, async () => {
    const r = await atRates(([hz]) => {
        const out = {};
        const z = game.userSettings.keybinds.crouch;
        for (const [name, gun, keys] of [['walk', 'vandal', ['KeyW']], ['sprint', 'vandal', ['ShiftLeft', 'KeyW']], ['crouch', 'vandal', [z, 'KeyW']],
            ['knife sprint', 'knife', ['ShiftLeft', 'KeyW']]]) {                // the knife runs faster
            __rest(hz, gun);
            for (const k of keys) __key('keydown', k);
            __drill.run(600, hz);                                     // up to speed
            __steps.length = 0;
            const from = __travel;
            __drill.run(4000, hz);
            out[name] = { metres: +(__travel - from).toFixed(0), steps: __steps.length, perStep: +((__travel - from) / __steps.length).toFixed(3) };
            for (const k of keys) __key('keyup', k);
        }
        return out;
    });
    log('footsteps_m', r);
    for (const k of Object.keys(r[60])) {
        const v = RATES.map((hz) => r[hz][k].perStep);
        assert.ok(v.every((x) => x > 0 && x < 4), `${k}: steps fall (${v})`);
        assert.ok(spread(v) <= v[1] * 0.03, `${k}: ${v} m a step at ${RATES} Hz`);
    }
});

test('a running enemy is heard at the same spacing at every frame rate', { timeout: 300000 }, async () => {
    const r = await atRates(([hz]) => {
        __rest(hz);
        soundFX.gunshot('rifle');                                    // an AudioContext exists once a sound has played
        const e = enemyObjects.find((x) => x.isActive && !x.hit), home = characterController.position.clone();
        const was = e.mesh.position.clone();
        let steps = 0, ticks = 0, metres = 0;
        const real = soundFX.enemyStep;
        soundFX.enemyStep = function (...a) { steps++; return real.apply(this, a); };
        // back and forth 6 m from the player at 0.25 m a sim step
        const off = V30.on('simStep', () => {
            const u = ++ticks % 48, z = home.z - 3 + 0.25 * (u < 24 ? u : 48 - u);
            metres += Math.abs(z - e.mesh.position.z);
            e.mesh.position.set(home.x + 6, was.y, z);
        });
        e.mesh.position.set(home.x + 6, was.y, home.z - 3);
        __drill.run(4000, hz);
        off();
        soundFX.enemyStep = real;
        e.mesh.position.copy(was);
        return { steps, perStep: +(metres / steps).toFixed(3) };
    });
    log('enemy_footsteps', r);
    const v = RATES.map((hz) => r[hz].perStep);
    assert.ok(spread(v) <= v[1] * 0.03, `${v} m a step at ${RATES} Hz`);
});

test('a jump tapped between two frames is not lost', { timeout: 300000 }, async () => {
    const r = await atRates(([hz]) => {
        __rest(hz);
        __tapKey('Space');
        let up = 0;
        __drill.run(600, hz, { each: () => { up = Math.max(up, characterController.position.y - 1.7); } });
        return +up.toFixed(3);
    });
    log('jump_tap', r);
    for (const hz of RATES) assert.ok(r[hz] > 0.3, `${hz} Hz: jumped (${r[hz]} m)`);
});

test('a second hit restarts the damage and shield flashes instead of being cut off by the first one\'s timer', { timeout: 300000 }, async () => {
    const r = await atRates(([hz]) => {
        __rest(hz);
        const red = document.getElementById('damage-indicator'), blue = document.getElementById('fx-shield');
        game.health = 100; game.shield = 50;
        takeDamage(9);
        __drill.run(200, hz);
        takeDamage(9);
        __drill.run(180, hz);                        // 380 ms after the first hit, 180 after the second
        const lit = { red: Number(red.style.opacity) > 0, blue: blue.classList.contains('active') };
        __drill.run(400, hz);
        const done = { red: Number(red.style.opacity), blue: blue.classList.contains('active') };
        game.health = 100; game.shield = 0;
        return { lit, done };
    });
    log('damage_flash', r);
    for (const hz of RATES) {
        assert.deepEqual(r[hz].lit, { red: true, blue: true }, `${hz} Hz: still lit 180 ms after the second hit`);
        assert.deepEqual(r[hz].done, { red: 0, blue: false }, `${hz} Hz: and then off`);
    }
});

test('camera motion also scales the slide tilt', { timeout: 300000 }, async () => {
    const r = await evaluate(() => {
        const cc = characterController, cfg = V27.animation.cfg, was = [cfg.cameraMotion, cfg.reducedMotion, game.userSettings.slideEnabled];
        const slide = (motion, reduced) => {
            cfg.cameraMotion = motion; cfg.reducedMotion = reduced;
            __rest(60);
            __key('keydown', 'ShiftLeft'); __key('keydown', 'KeyW');
            __drill.run(300, 60);
            __key('keydown', game.userSettings.keybinds.crouch);
            let roll = 0, slid = false;
            __drill.run(600, 60, { each: () => { roll = Math.max(roll, Math.abs(camera.rotation.z)); slid = slid || cc.slideTimer > 0; } });
            for (const c of ['ShiftLeft', 'KeyW', game.userSettings.keybinds.crouch]) __key('keyup', c);
            __drill.run(1500, 60);
            return { slid, roll: +roll.toFixed(4), after: +Math.abs(camera.rotation.z).toFixed(6) };
        };
        const out = { full: slide(100, false), more: slide(150, false), half: slide(50, false), none: slide(0, false), reduced: slide(100, true) };
        [cfg.cameraMotion, cfg.reducedMotion] = was;
        return out;
    });
    log('slide_tilt', r);
    for (const k of Object.keys(r)) { assert.ok(r[k].slid, `${k}: the slide happened`); assert.equal(r[k].after, 0, `${k}: level again`); }
    assert.ok(r.full.roll > 0.04, `default: the view tilts as before (${r.full.roll})`);
    assert.ok(Math.abs(r.more.roll - r.full.roll) < 0.002, 'above 100% the tilt is not made stronger');
    assert.ok(Math.abs(r.half.roll - r.full.roll / 2) < 0.004, `50%: half (${r.half.roll})`);
    assert.equal(r.none.roll, 0, 'Camera Motion 0: no tilt');
    assert.ok(r.reduced.roll < r.full.roll * 0.25, `Reduced Motion: a fifth (${r.reduced.roll})`);
});

test('hit marker and damage flash settings: keyboard and controller reach them, they work, save and reset', { timeout: 300000 }, async () => {
    const { page } = ctx;
    const state = () => {
        const u = game.userSettings, marker = document.getElementById('hitmarker'), red = document.getElementById('damage-indicator');
        return {
            values: [u.v30HitMarker, u.v30DamageFlash],
            marker: getComputedStyle(marker).display, red: getComputedStyle(red).display, gradient: getComputedStyle(red).backgroundImage,
            active: [...document.querySelectorAll('#setting-v30-hitmarker-pills .active, #setting-v30-dmgflash-pills .active')].map((b) => b.textContent)
        };
    };
    const first = await evaluate(state);
    assert.deepEqual(first.values, ['on', 'full'], 'defaults: both as before');
    assert.notEqual(first.marker, 'none'); assert.notEqual(first.red, 'none');
    await evaluate(() => { __rest(60); settingsManager.toggleSettings(); document.querySelector('#settings-tabs-bar [data-tab="audio"]').click(); });
    // keyboard: focus the button and press Enter / Space
    await page.focus('#setting-v30-hitmarker-pills [data-hitmarker="off"]');
    await page.keyboard.press('Enter');
    await page.focus('#setting-v30-dmgflash-pills [data-dmgflash="soft"]');
    await page.keyboard.press('Space');
    const byKeys = await evaluate(state);
    assert.deepEqual(byKeys.values, ['off', 'soft']);
    assert.equal(byKeys.marker, 'none', 'the hit marker is gone');
    assert.notEqual(byKeys.gradient, first.gradient, 'the flash is fainter');
    assert.deepEqual(byKeys.active, ['HIDE', 'SOFT']);
    // controller: the D-pad walks to the button, A presses it
    const byPad = await evaluate(() => {
        const tap = (i) => { __press(i, true); __drill.run(50, 60); __press(i, false); __drill.run(50, 60); };
        const want = document.querySelector('#setting-v30-dmgflash-pills [data-dmgflash="off"]');
        const gc = gamepadController;
        gc.clearNavFocus();
        let presses = 0;
        const reachable = gc.focusables(gc.menuRoot()).includes(want);
        // Which way the row lies depends on the fonts, the window and where the page is scrolled: each press is the
        // first step of a shortest way there by the game's own rule (moveFocus). Looking ahead puts everything back
        const WAYS = [[GP.DOWN, 0, 1], [GP.UP, 0, -1], [GP.RIGHT, 1, 0], [GP.LEFT, -1, 0]];
        const next = () => {
            const root = gc.menuRoot(), at = gc.navFocus;
            const scrolls = [root, ...root.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight).map((e) => [e, e.scrollTop]);
            const stand = (el) => {
                gc.clearNavFocus();
                for (const [e, top] of scrolls) e.scrollTop = top;
                if (el && el === at) { gc.navFocus = at; at.classList.add('gp-focus'); } else if (el) gc.setNavFocus(el);
            };
            const first = new Map([[at, null]]), queue = [at];
            let way = null;
            while (queue.length && way === null) {
                const from = queue.shift();
                for (const [button, dx, dy] of WAYS) {
                    stand(from);
                    gc.moveFocus(root, dx, dy);
                    const to = gc.navFocus;
                    if (!to || first.has(to)) continue;
                    first.set(to, first.get(from) === null ? button : first.get(from));
                    queue.push(to);
                    if (to === want) { way = first.get(to); break; }
                }
            }
            stand(at);
            return way;
        };
        while (presses < 40 && gc.navFocus !== want) {
            const way = next();
            if (way === null) break;
            tap(way);
            presses++;
        }
        const found = gc.navFocus === want;
        if (found) tap(GP.A);
        return { reachable, found, presses };
    });
    log('settings_pad', byPad);
    assert.ok(byPad.reachable && byPad.found, `the pad reaches the button (${JSON.stringify(byPad)})`);
    const off = await evaluate(state);
    assert.deepEqual(off.values, ['off', 'off']);
    assert.equal(off.red, 'none', 'no damage flash');
    if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        for (const [w, h] of [[1280, 720], [1920, 1080]]) {
            await page.setViewportSize({ width: w, height: h });
            await evaluate(() => document.querySelector('#setting-v30-dmgflash-pills').scrollIntoView({ block: 'center' }));
            await page.screenshot({ path: path.join(SHOTS, `gunplay-settings-${h}.png`) });
        }
        await page.setViewportSize({ width: 480, height: 270 });
    }
    // saved, reloaded from storage (a bad value is repaired), and reset to defaults
    const saved = await evaluate(() => {
        game.userSettings.localStorageEnabled = true;
        settingsManager.saveToStorage();
        const stored = JSON.parse(localStorage.getItem(settingsManager.LS_DATA_KEY));
        const out = { stored: [stored.v30HitMarker, stored.v30DamageFlash] };
        game.userSettings.v30HitMarker = 'nonsense'; game.userSettings.v30DamageFlash = 7;
        V30.emit('settingsLoaded');
        out.repaired = [game.userSettings.v30HitMarker, game.userSettings.v30DamageFlash];
        document.querySelector('#settings-panel [data-dmgflash="off"]').click();
        document.querySelector('#settings-panel [data-hitmarker="off"]').click();
        document.getElementById('settings-reset-btn').click();
        out.reset = [game.userSettings.v30HitMarker, game.userSettings.v30DamageFlash, document.body.classList.contains('v30-no-hitmarker')];
        game.userSettings.localStorageEnabled = false;
        localStorage.removeItem(settingsManager.LS_DATA_KEY);
        settingsManager.toggleSettings();
        return out;
    });
    assert.deepEqual(saved.stored, ['off', 'off']);
    assert.deepEqual(saved.repaired, ['on', 'full'], 'values that are not choices fall back to the defaults');
    assert.deepEqual(saved.reset, ['on', 'full', false], 'Reset to Defaults');
    assert.deepEqual(ctx.errors, []);
});
