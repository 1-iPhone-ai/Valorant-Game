// V3.0 Ascension: controller 3.0, driven through scripted DualSense and Xbox pads. Input goes through the real poll:
// menus are steered with the D-pad and Cross / A, never the mouse. State is set directly only to skip waiting (the buy
// phase, the last round of a match), to put an enemy or an obstacle somewhere, or to turn saving on.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { bootStandIn: boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';   // controller 3.0 exists only in the active build
const SHOTS = process.env.SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name) }); };
const DUALSENSE = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)';
const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15, EXTRA1: 18 };

// Stands in for navigator.getGamepads(): standard mapping; `buttons` above 18 plays a pad that reports back buttons
function fakePad(o) {
    const pad = {
        id: o.id, index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: o.buttons || 18 }, () => ({ pressed: false, value: 0 })),
        vibrationActuator: { playEffect: () => Promise.resolve('complete') }
    };
    window.__pad = pad;
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    window.__plug = (on) => {
        pad.connected = on;
        const e = new Event(on ? 'gamepadconnected' : 'gamepaddisconnected');
        e.gamepad = pad;
        window.dispatchEvent(e);
    };
    // One press seen by exactly one rendered frame, then released: no auto-repeat however slow the frames are
    window.__tap = (i) => new Promise((done) => {
        const after = (f, then) => requestAnimationFrame(() => (frameIndex > f ? then() : after(f, then)));
        const f0 = frameIndex;
        window.__press(i, true);
        after(f0, () => { window.__press(i, false); after(frameIndex, done); });
    });
    navigator.getGamepads = () => [pad, null, null, null];
}

// In the page: walks the game's own focus rule over the screen, to plan D-pad presses (the presses themselves go
// through the real poll). The picker's figure preview on focus is left out while planning: it rebuilds the figure.
// Where a press leads depends on how far the lists are scrolled (from a pinned button only the rows that show can be
// reached), so each step is tried with the scroll its path leaves, and the screen is put back as it was: a plan that
// left the lists elsewhere sent the pad round in circles
function installRoute() {
    const DIRS = [[0, -1, 12], [0, 1, 13], [-1, 0, 14], [1, 0, 15]];
    window.__graph = (walk) => {
        const gp = gamepadController, root = gp.menuRoot();
        const items = gp.focusables(root), keep = gp.navFocus;
        const stage = V23.stage, onFocus = stage && stage.onFocus;
        if (stage) stage.onFocus = () => null;
        const boxes = [document.scrollingElement, root, ...root.querySelectorAll('*')].filter((n) => n.scrollHeight > n.clientHeight || n.scrollWidth > n.clientWidth);
        const where = () => boxes.map((n) => [n.scrollLeft, n.scrollTop]);
        const scroll = (to) => boxes.forEach((n, i) => { n.scrollLeft = to[i][0]; n.scrollTop = to[i][1]; });
        const start = where(), arrived = new Map(), known = new Map();
        // `walk` asks in breadth-first order, so the first press that finds an element is the last one of its path
        const next = (el) => {
            if (known.has(el)) return known.get(el);
            const out = [], here = arrived.get(el) || start;
            for (const [dx, dy, b] of DIRS) {
                if (dx && el.matches('input[type=range], input[type=number], select')) continue;   // left / right changes it
                gp.clearNavFocus(); gp.setNavFocus(el); scroll(here);
                gp.moveFocus(root, dx, dy);
                if (gp.navFocus === el) continue;
                out.push([b, gp.navFocus]);
                if (!arrived.has(gp.navFocus)) arrived.set(gp.navFocus, where());
            }
            known.set(el, out);
            return out;
        };
        const from = keep && items.includes(keep) ? keep : null;
        if (from) arrived.set(from, start);
        try {
            return walk(items, next, from);
        } finally {
            gp.clearNavFocus(); if (keep && root.contains(keep)) gp.setNavFocus(keep);
            scroll(start);
            if (stage) stage.onFocus = onFocus;
        }
    };
    window.__route = (selector) => window.__graph((items, next, from) => {
        const goal = items.find((el) => el.matches(selector));
        if (!goal) return null;
        if (!from) return 13;
        if (from === goal) return 'here';
        const seen = new Set([from]), queue = [[from, null]];
        while (queue.length) {
            const [el, first] = queue.shift();
            for (const [b, to] of next(el)) {
                if (seen.has(to)) continue;
                seen.add(to);
                if (to === goal) return first === null ? b : first;
                queue.push([to, first === null ? b : first]);
            }
        }
        return null;
    });
    // Everything on the screen a pad can focus but cannot get to
    window.__unreachable = () => window.__graph((items, next) => {
        const seen = new Set([items[0]]), queue = [items[0]];
        while (queue.length) for (const [, to] of next(queue.shift())) if (!seen.has(to)) { seen.add(to); queue.push(to); }
        return items.filter((el) => !seen.has(el)).map((el) => el.id || el.textContent.trim().slice(0, 40));
    });
}

async function open(id, options = {}) {
    const ctx = await boot(Object.assign({ file: GAME, viewport: { width: 960, height: 540 }, quality: 'low', initScript: fakePad, initArg: { id, buttons: options.buttons } }, options));
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    ctx.page.setDefaultTimeout(180000);
    const { page, evaluate, frames } = ctx;
    await evaluate(installRoute);
    const tap = (i) => page.evaluate((i) => __tap(i), i);
    const hold = async (i, ms) => {
        await evaluate((i) => __press(i, true), i);
        await frames(2);
        await page.waitForTimeout(ms);
        await frames(2);
        await evaluate((i) => __press(i, false), i);
        await frames(2);
    };
    // Steer the focus to an element with the D-pad alone
    const go = async (selector) => {
        for (let i = 0; i < 80; i++) {
            const step = await page.evaluate((s) => __route(s), selector);
            if (step === 'here') return;
            assert.notEqual(step, null, `the pad can reach ${selector}`);
            await tap(step);
        }
        assert.fail(`the pad did not arrive at ${selector}`);
    };
    const choose = async (selector) => { await go(selector); await tap(BTN.A); await frames(1); };
    const focused = () => evaluate(() => { const f = gamepadController.navFocus; return f ? f.dataset.v30k || f.dataset.act || f.id : null; });
    const bindings = () => evaluate(() => V30.pad.bindings());
    return Object.assign(ctx, { tap, hold, go, choose, focused, bindings });
}

// (only a buy phase is cut short: one that has already run out leaves a live round, which keeps its own clock)
const goLive = async (t) => {
    await t.evaluate(() => { if (matchMode.phase === 'buy') matchMode.phaseEndsAt = performance.now() + 30; });
    await t.page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 120000 });
    await t.frames(2);
};
// A buy phase is 15 s of wall clock from the call that starts its round, and the first frames of a match can outlast that
// before a test's next step runs: the next round's is held open from inside that call. The hold is long because the
// steps made in the phase are dozens of rendered frames (at 240 s it once ran out, on CI's slowest runner)
const holdNextBuy = (t) => t.evaluate(() => {
    const off = V30.on('roundStart', ({ mode }) => { off(); mode.phaseEndsAt = performance.now() + 900000; });
});
// Settings from the pause or start menu, on the Controls tab, by pad alone
const openControls = async (t) => {
    await t.choose('[data-act="settings"]');
    assert.equal(await t.evaluate(() => game.settingsOpen), true);
    for (let i = 0; i < 8; i++) {
        if (await t.evaluate(() => document.querySelector('.settings-tab-btn.active').dataset.tab === 'controls')) break;
        await t.tap(BTN.RB);
    }
    assert.equal(await t.evaluate(() => document.querySelector('.settings-tab-btn.active').dataset.tab), 'controls');
};

test('deadzones, response curves, ADS overrides, calibration and the binding rules', { timeout: 600000 }, async () => {
    const t = await open(XBOX);
    const { evaluate, errors } = t;

    const dz = await evaluate(() => {
        const gp = gamepadController;
        return {
            inside: gp.stick(0.1, 0, 0.12),
            half: gp.stick(0.56, 0, 0.12).mag,
            outer: gp.stick(0.9, 0, 0.12, 0.1).mag,
            midOuter: gp.stick(0.51, 0, 0.12, 0.1).mag,
            diagonal: gp.stick(1, 1, 0.12),
            // per stick: a wide look deadzone leaves the move stick alone
            sticks: (() => {
                game.userSettings.v30Pad.lookIn = 0.3;
                const r = gp.readSticks({ id: 'x', axes: [0.25, 0, 0.25, 0] });
                game.userSettings.v30Pad.lookIn = null;
                return [!!r.left, !!r.right];
            })()
        };
    });
    assert.equal(dz.inside, null);
    assert.ok(Math.abs(dz.half - 0.5) < 1e-9, String(dz.half));
    assert.equal(dz.outer, 1, 'the outer deadzone reaches full before the edge');
    assert.ok(Math.abs(dz.midOuter - 0.5) < 1e-9, String(dz.midOuter));
    assert.ok(Math.abs(Math.hypot(dz.diagonal.x, dz.diagonal.y) - 1) < 1e-9, 'a diagonal is not faster than straight');
    assert.deepEqual(dz.sticks, [true, false]);

    // One fixed look step: the turn and pitch it makes
    const look = await evaluate(() => {
        const s = game.userSettings.v30Pad;
        game.userSettings.gpAimAssist = false;
        const step = (x, y, change, adsProgress = 0) => {
            const keep = JSON.stringify(s), inv = game.userSettings.gpInvertY;
            Object.assign(s, change);
            camera.rotation.set(0, 0, 0);
            game.adsProgress = adsProgress;
            gamepadController.lookHeldMs = 0;
            gamepadController.look({ x, y, mag: Math.hypot(x, y) }, 1 / 60);
            const out = [camera.rotation.y, camera.rotation.x];
            game.adsProgress = 0;
            Object.assign(s, JSON.parse(keep));
            game.userSettings.gpInvertY = inv;
            return out;
        };
        const full = step(0.9, 0.9, { curve: 1 });
        return {
            full,
            linear: step(0.45, 0, { curve: 1 })[0] / full[0],
            standard: step(0.45, 0, {})[0] / step(0.9, 0, {})[0],
            precise: step(0.45, 0, { curve: 2.4 })[0] / step(0.9, 0, { curve: 2.4 })[0],
            vertical: step(0.9, 0.9, { curve: 1, sensY: 0.5 })[1] / full[1],
            invertX: step(0.9, 0.9, { curve: 1, invX: true })[0] / full[0],
            // ADS override: its own speed while aiming, nothing when not aiming
            adsHip: step(0.9, 0, { curve: 1, adsOn: true, adsSensX: 0.5 })[0] / step(0.9, 0, { curve: 1 })[0],
            adsAiming: step(0.9, 0, { curve: 1, adsOn: true, adsSensX: 0.5, adsCurve: 1 }, 1)[0] / step(0.9, 0, { curve: 1 }, 1)[0],
            // ...and its own response curve
            adsCurve: step(0.45, 0, { curve: 1, adsOn: true, adsCurve: 2.2 }, 1)[0] / step(0.9, 0, { curve: 1, adsOn: true, adsCurve: 2.2 }, 1)[0]
        };
    });
    assert.ok(look.full[0] < 0 && look.full[1] < 0, 'right and down on the stick turns right and down');
    assert.ok(Math.abs(look.linear - 0.5) < 1e-6, String(look.linear));
    assert.ok(Math.abs(look.standard - Math.pow(0.5, 1.8)) < 1e-6, String(look.standard));
    assert.ok(Math.abs(look.precise - Math.pow(0.5, 2.4)) < 1e-6, String(look.precise));
    assert.ok(Math.abs(look.vertical - 0.5) < 1e-6, String(look.vertical));
    assert.ok(Math.abs(look.invertX + 1) < 1e-6, String(look.invertX));
    assert.ok(Math.abs(look.adsHip - 1) < 1e-6, String(look.adsHip));
    assert.ok(Math.abs(look.adsAiming - 0.5) < 1e-6, String(look.adsAiming));
    assert.ok(Math.abs(look.adsCurve - Math.pow(0.5, 2.2)) < 1e-6, String(look.adsCurve));

    const cal = await evaluate(() => {
        game.userSettings.v30Pad.cal['drifty'] = { c: [0.1, -0.05, 0, 0], min: [-0.8, -0.9, -1, -1], max: [0.9, 0.95, 1, 1] };
        const at = (a, id = 'drifty') => gamepadController.calibrated({ id, axes: a });
        const out = { rest: at([0.1, -0.05, 0, 0]), high: at([0.9, 0.95, 1, 1]), low: at([-0.8, -0.9, -1, -1]), mid: at([0.5, -0.05, 0, 0]), other: at([0.1, -0.05, 0, 0], 'another pad') };
        delete game.userSettings.v30Pad.cal['drifty'];
        return out;
    });
    assert.deepEqual(cal.rest, [0, 0, 0, 0]);
    assert.deepEqual(cal.high, [1, 1, 1, 1]);
    assert.deepEqual(cal.low, [-1, -1, -1, -1]);
    assert.ok(Math.abs(cal.mid[0] - 0.5) < 1e-9, String(cal.mid[0]));
    assert.equal(cal.other[0], 0.1, 'a calibration belongs to one pad');

    const rules = await evaluate(() => {
        const P = V30.pad, m = P.bindings(), plan = (id, b, mode) => P.plan(m, id, b, mode);
        return {
            clean: P.problems(m),
            reload: plan('reload', 3),                     // Y already holds a tap and a hold
            reloadSwap: plan('reload', 3, 'swap'),
            menu: plan('fire', 9).reason,
            home: plan('fire', 16).reason,
            fixed: plan('pause', 2).reason,
            unbind: plan('jump', null).reason,
            optional: plan('ping', null).ok,
            wheelA: plan('wheelGo', 0).reason,
            // Sprint onto D-pad left: ability 1 swaps to L3
            swap: plan('sprint', 14, 'swap'),
            // Inspect onto the fire trigger: swap moves fire to R3
            inspectFire: plan('inspect', 7),
            // Spray has no button to give back: taking crouch would leave it without one
            spray: plan('spray', 1),
            // Playbook onto R3 next to a press action: that action can be dropped, not moved next to the ping tap
            playbookR3: plan('playbook', 11),
            // Replace leaves an optional action without a button
            share: plan('ping', 10, 'replace')
        };
    });
    assert.deepEqual(rules.clean, []);
    assert.equal(rules.reload.ok, false);
    assert.deepEqual([rules.reload.reason, rules.reload.conflicts], ['conflict', ['weapon', 'buy']]);
    assert.equal(rules.reload.canReplace, false, 'weapon and buy are essential');
    assert.equal(rules.reload.canSwap, true);
    assert.deepEqual([rules.reloadSwap.map.reload, rules.reloadSwap.map.weapon, rules.reloadSwap.map.buy], [3, 2, 2]);
    assert.deepEqual([rules.menu, rules.home, rules.fixed, rules.unbind, rules.wheelA], ['reserved', 'reserved', 'fixed', 'essential', 'reserved']);
    assert.equal(rules.optional, true);
    assert.deepEqual([rules.swap.ok, rules.swap.map.sprint, rules.swap.map.ability1], [true, 14, 10]);
    assert.deepEqual([rules.inspectFire.conflicts, rules.inspectFire.canSwap, rules.inspectFire.canReplace], [['fire'], true, false]);
    assert.deepEqual([rules.spray.conflicts, rules.spray.canSwap, rules.spray.canReplace], [['crouch'], false, false]);
    assert.deepEqual([rules.playbookR3.conflicts, rules.playbookR3.canSwap, rules.playbookR3.canReplace], [['inspect'], false, true]);
    assert.equal(rules.share.ok, true);

    // A damaged or hostile stored value is repaired, never used
    const repaired = await evaluate(() => {
        game.userSettings.v30Pad = { bind: { jump: 9, fire: 'x' }, curve: 99, slow: -3, fireAt: 'no', cal: { p: { c: [0, 0, 0, 0], min: [0, 0, 0, 0], max: [1, 1, 1, 1] } } };
        V30.emit('settingsLoaded');
        const s = game.userSettings.v30Pad;
        return { bind: s.bind, curve: s.curve, slow: s.slow, fireAt: s.fireAt, cal: Object.keys(s.cal), jump: gamepadController.map.jump };
    });
    assert.deepEqual(repaired, { bind: {}, curve: 3, slow: 0, fireAt: 0.4, cal: [], jump: 0 });
    assert.deepEqual(errors, []);
});

test('DualSense: remap with conflicts on the settings page, saved, then played, playbook included', { timeout: 1500000 }, async () => {
    const t = await open(DUALSENSE, { menu: true, buttons: 20 });
    const { page, evaluate, frames, tap, hold, go, choose, errors, bindings, focused } = t;
    assert.equal(await evaluate(() => gamepadController.family), 'playstation');
    await evaluate(() => { game.userSettings.localStorageEnabled = true; });
    await openControls(t);
    // Cross on an action's button, then the new button. A capture gives up after 8 s of wall clock, which the frames of
    // two presses can outlast on a software-rendered runner: the game's clock stands still while one is open
    const rebind = async (id, button) => {
        await go(`[data-v30k="bind-${id}"]`);
        await evaluate(() => { const at = performance.now(); performance.now = () => at; });
        await tap(BTN.A);
        await frames(2);
        assert.equal(await evaluate(() => V30.pad.capturing()), id);
        await tap(button);
        await evaluate(() => { delete performance.now; });
    };

    // Down from the sub-page's tab is the first action, not the reset button under them all
    await go('[data-v30k="tab-binds"]');
    await tap(BTN.DOWN);
    assert.equal(await focused(), 'bind-fire');

    // Jump to Circle, which crouches: offered a swap
    await rebind('jump', BTN.B);
    assert.equal(await evaluate(() => game.settingsOpen), true, 'the captured Circle did not also close settings');
    assert.deepEqual(await evaluate(() => V30.pad.pending()), { id: 'jump', button: 1, conflicts: ['crouch'], canSwap: true, canReplace: false });
    assert.match(await evaluate(() => document.querySelector('#v30-pad .v30-conflict').textContent), /◯ is already used by Crouch/);
    await shot(page, 'controller-conflict.png');
    await choose('[data-v30k="swap"]');
    assert.deepEqual(await bindings().then((b) => [b.jump, b.crouch]), [1, 0]);

    // A conflict refused leaves everything as it was; Options cancels a capture and can never be bound
    await rebind('reload', BTN.RT);
    await choose('[data-v30k="cancel"]');
    assert.deepEqual(await bindings().then((b) => [b.reload, b.fire]), [2, 7]);
    await rebind('reload', BTN.MENU);
    assert.deepEqual(await evaluate(() => [V30.pad.capturing(), game.settingsOpen, V30.pad.bindings().reload]), [null, true, 2]);
    assert.equal(await evaluate(() => document.querySelector('#v30-pad .v30-note').textContent), 'Cancelled', 'Options ended the capture');

    // Essential actions offer no unbind; the ping does
    assert.deepEqual(await evaluate(() => ['jump', 'playbook', 'fire', 'ping'].map((id) => !!document.querySelector(`[data-v30un="${id}"]`))), [false, false, false, true]);

    // The playbook onto a back button and its go onto R3 (the pad reports 20 buttons)
    await rebind('playbook', BTN.EXTRA1);
    await rebind('wheelGo', BTN.R3);
    assert.deepEqual(await bindings().then((b) => [b.playbook, b.wheelGo, b.ping]), [18, 11, 15]);
    assert.equal(await evaluate(() => gamepadController.glyphFor('playbook')), 'Extra 1');
    await shot(page, 'controller-bindings.png');
    assert.deepEqual(await evaluate(() => __unreachable()), [], 'every control on the settings page is reachable by D-pad');

    // Saved with the other settings: a reload keeps it
    await tap(BTN.B);
    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 180000 });
    await evaluate(installRoute);
    await evaluate(() => setQualitySettings('low'));
    await frames(6);
    assert.deepEqual(await bindings().then((b) => [b.jump, b.crouch, b.playbook, b.wheelGo]), [1, 0, 18, 11]);

    // A match from the start menu, still no mouse
    await choose('[data-act="modes"]');
    await choose('[data-mode="match"]');
    await holdNextBuy(t);
    await choose('[data-act="play"]');
    await page.waitForFunction(() => game.agentPickerOpen, null, { timeout: 60000 });
    await frames(3);
    await tap(BTN.Y);   // lock in
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active && !mainMenu.open, null, { timeout: 120000 });
    await frames(3);

    // The remapped buttons act; the old jobs moved with the swap
    await evaluate(() => __press(1, true));
    await frames(2);
    assert.equal(await evaluate(() => game.keys.space), true, 'Circle now jumps');
    await evaluate(() => __press(1, false));
    await frames(2);
    assert.equal(await evaluate(() => game.keys.space), false);
    const crouched = await evaluate(() => characterController.isCrouching);
    await tap(BTN.A);
    assert.equal(await evaluate(() => characterController.isCrouching), !crouched, 'Cross now crouches');
    await tap(BTN.A);

    // The back button holds the wheel open, a D-pad right tap still pings, R3 gives the go
    await evaluate(() => { window.__pings = 0; const p = tacticalEnhancements.triggerCrosshairPing.bind(tacticalEnhancements); tacticalEnhancements.triggerCrosshairPing = () => { window.__pings++; return p(); }; });
    await tap(BTN.RIGHT);
    await frames(2);
    assert.equal(await evaluate(() => window.__pings), 1);
    await hold(BTN.RIGHT, 700);
    assert.equal(await evaluate(() => V30.playbook.isOpen()), false, 'D-pad right no longer opens the wheel');
    await hold(BTN.EXTRA1, 700);
    assert.equal(await evaluate(() => V30.playbook.isOpen()), true, 'the bound back button does');
    assert.match(await evaluate(() => document.querySelector('#v30-wheel .v30-hint').textContent), /R3 go/);
    await tap(BTN.A);   // call the highlighted play
    await frames(3);
    assert.ok(await evaluate(() => !!V30.playbook.current()), 'a play was called from the wheel');
    assert.equal(await evaluate(() => V30.playbook.isOpen()), false, 'calling closes the wheel');
    await hold(BTN.EXTRA1, 700);
    await tap(BTN.R3);
    await frames(3);
    const gave = await evaluate(() => {
        const c = V30.playbook.current();
        return { go: !!c && !!(c.armed || c.state === 'go'), play: c && { state: c.state, armed: c.armed }, phase: matchMode.phase, down: matchMode.playerDead };
    });
    assert.ok(gave.go, `R3 gave the go: ${JSON.stringify(gave)}`);
    assert.equal(await evaluate(() => V30.playbook.isOpen()), false);
    assert.deepEqual(errors, []);
});

test('aim slowdown: only on an enemy the player can see, adjustable, off when off, and it never fires', { timeout: 600000 }, async () => {
    const t = await open(XBOX);
    const { evaluate, frames, errors } = t;
    const r = await evaluate(() => {
        const e = enemyObjects.find((x) => x.isActive && !x.hit);
        for (const o of enemyObjects) if (o !== e) o.mesh.position.set(60, 0, 60);
        const eye = new THREE.Vector3(8, 1.7, 12.5);
        const aim = (ex, ez) => {
            characterController.position.copy(eye);
            camera.position.copy(eye);
            e.mesh.position.set(ex, 0, ez);
            e.mesh.updateMatrixWorld();
            camera.lookAt(ex, 1.2, ez);
            camera.rotation.reorder('YXZ');
            camera.updateMatrixWorld();
            return gamepadController.aimAssistTarget() === e;
        };
        const out = {};
        out.open = aim(8, 2.5);   // the mid courtyard, nothing in between

        const smoke = agentSystem.smokes[0];
        const keep = [smoke.inUse, smoke.position.clone(), smoke.radius];
        smoke.inUse = true; smoke.position.set(8, 1.4, 7.5); smoke.radius = 2.5;
        out.smoke = aim(8, 2.5);
        smoke.inUse = keep[0]; smoke.position.copy(keep[1]); smoke.radius = keep[2];

        const walls = V25.ai.v30.state().aiWalls;
        walls.push({ blocksSight: true, x1: 2, z1: 7.5, x2: 14, z2: 7.5 });
        out.botWall = aim(8, 2.5);
        walls.pop();

        agentSystem.playerBlindUntil = gameNow() + 5000;
        out.blind = aim(8, 2.5);
        agentSystem.playerBlindUntil = 0;

        e.mesh.visible = false;
        out.hidden = aim(8, 2.5);
        e.mesh.visible = true;

        // Behind the map's own walls: every point of the body hidden, yet inside the cone
        const v = new THREE.Vector3();
        search: for (let d = 6; d <= 40; d += 1) {
            for (let a = 0; a < Math.PI * 2; a += Math.PI / 36) {
                const x = eye.x + Math.sin(a) * d, z = eye.z + Math.cos(a) * d;
                if ([1.62, 1.2, 0.6].every((h) => !agentSystem.hasWallLineOfSight(eye, v.set(x, h, z), eye.distanceTo(v)))) { out.wallAt = [x, z]; break search; }
            }
        }
        out.wall = out.wallAt ? aim(out.wallAt[0], out.wallAt[1]) : 'no wall found';
        out.again = aim(8, 2.5);

        // Strength and off: the same stick step, turned less by exactly the strength
        const turn = () => { aim(8, 2.5); const y0 = camera.rotation.y; gamepadController.lookHeldMs = 0; gamepadController.look({ x: 0.3, y: 0, mag: 0.3 }, 1 / 60); return Math.abs(camera.rotation.y - y0); };
        game.userSettings.gpAimAssist = false;
        const off = turn();
        game.userSettings.gpAimAssist = true;
        const half = turn() / off;
        game.userSettings.v30Pad.slow = 0.25;
        const quarter = turn() / off;
        game.userSettings.v30Pad.slow = 0;
        const none = turn() / off;
        game.userSettings.v30Pad.slow = 0.5;
        out.ratios = [half, quarter, none];
        return out;
    });
    assert.equal(r.open, true, 'an enemy in the open is a target');
    assert.equal(r.smoke, false, 'not through smoke');
    assert.equal(r.botWall, false, 'not through a bot\'s ability wall');
    assert.equal(r.blind, false, 'not while flashed');
    assert.equal(r.hidden, false, 'not an enemy that is not drawn');
    assert.equal(r.wall, false, `not through cover (${r.wallAt})`);
    assert.equal(r.again, true);
    for (const [got, want] of [[r.ratios[0], 0.5], [r.ratios[1], 0.75], [r.ratios[2], 1]]) assert.ok(Math.abs(got - want) < 1e-6, JSON.stringify(r.ratios));

    // Looking around with the slowdown on never pulls a trigger
    const before = await evaluate(() => [game.weapons[game.activeWeapon].ammo, game.lastShot]);
    await evaluate(() => { game.userSettings.gpAimAssist = true; __pad.axes[2] = 0.4; });
    await frames(12);
    await evaluate(() => { __pad.axes[2] = 0; });
    await frames(2);
    assert.deepEqual(await evaluate(() => [game.weapons[game.activeWeapon].ammo, game.lastShot]), before);
    assert.equal(await evaluate(() => game.mouseDown || game.autoShootInterval !== null), false);
    assert.deepEqual(errors, []);
});

test('DualSense: disconnect, reconnect, focus loss, keyboard and pad switching, held aim after a reload', { timeout: 900000 }, async () => {
    const t = await open(DUALSENSE);
    const { page, evaluate, frames, tap, errors } = t;
    const caps = () => evaluate(() => Array.from(document.querySelectorAll('#ability-bar .ability-key')).map((e) => e.textContent));
    const firing = () => evaluate(() => game.mouseDown || game.autoShootInterval !== null);
    await evaluate(() => { window.updateEnemies = () => {}; switchWeapon('rifle'); game.userSettings.infiniteAmmo = true; });
    await frames(3);

    // Prompts follow the last device used
    await tap(BTN.L3);
    assert.deepEqual(await caps(), ['D←', 'L1', 'R1', 'D↑']);
    await evaluate(() => showNotification('ULTIMATE READY! Press X for Blade Storm', 60000));
    await frames(1);
    assert.equal(await evaluate(() => document.getElementById('notification').textContent), 'ULTIMATE READY! Press D↑ for Blade Storm');
    await page.keyboard.press('KeyW');
    await frames(1);
    assert.deepEqual(await caps(), ['C', 'Q', 'E', 'X']);
    assert.equal(await evaluate(() => document.getElementById('notification').textContent), 'ULTIMATE READY! Press X for Blade Storm');
    await tap(BTN.L3);
    assert.deepEqual(await caps(), ['D←', 'L1', 'R1', 'D↑']);
    await page.mouse.move(100, 100);
    await page.mouse.move(400, 300, { steps: 5 });
    await frames(1);
    assert.deepEqual(await caps(), ['C', 'Q', 'E', 'X'], 'a real mouse movement hands the prompts back');
    const texts = await evaluate(() => {
        gamepadController.setActive(true);
        const out = ['HOLD [F] TO DEFUSE', '[HOLD F]', '[B] BUY', 'LOCK IN SAGE [ENTER / DBL-CLICK]', 'CLOSE [G / ESC]', '✕ ESC / [K]'].map((s) => V30.pad.translate(s));
        gamepadController.setActive(false);
        return out;
    });
    assert.deepEqual(texts, ['HOLD [D↓] TO DEFUSE', '[HOLD D↓]', '[△ hold] BUY', 'LOCK IN SAGE [△ / Options]', 'CLOSE [◯]', 'CLOSE [◯]']);

    // Unplugged mid-burst: the fire stops and the game pauses
    await evaluate(() => __press(7, true));
    await frames(3);
    assert.equal(await firing(), true);
    await evaluate(() => __plug(false));
    await frames(3);
    assert.deepEqual(await evaluate(() => [game.mouseDown, game.autoShootInterval, mainMenu.open, mainMenu.kind, gamepadController.index]), [false, null, true, 'pause', -1]);
    assert.deepEqual(await caps(), ['C', 'Q', 'E', 'X']);

    // Plugged back in with the trigger still held: nothing fires by itself, neither now nor after resuming
    await evaluate(() => __plug(true));
    await frames(3);
    assert.equal(await evaluate(() => gamepadController.index), 0);
    await tap(BTN.MENU);
    await frames(3);
    assert.equal(await evaluate(() => mainMenu.open), false, 'Options resumes');
    await frames(3);
    assert.equal(await firing(), false, 'the held trigger is spent');
    await evaluate(() => __press(7, false));
    await frames(2);
    await evaluate(() => __press(7, true));
    await frames(3);
    assert.equal(await firing(), true, 'a new pull fires');

    // Focus lost while firing and running: released, paused, and the pad ignored until focus is back
    await evaluate(() => { __pad.axes[1] = -1; });
    await frames(3);
    assert.equal(await evaluate(() => game.keys.w), true);
    await evaluate(() => window.dispatchEvent(new FocusEvent('blur')));
    await frames(3);
    assert.deepEqual(await evaluate(() => [game.mouseDown, game.autoShootInterval, game.keys.w, mainMenu.open, mainMenu.kind]), [false, null, false, true, 'pause']);
    await evaluate(() => { __pad.axes[1] = 0; __press(7, false); });
    await tap(BTN.MENU);
    await frames(2);
    assert.equal(await evaluate(() => mainMenu.open), true, 'no input while the window is not focused');
    await evaluate(() => window.dispatchEvent(new FocusEvent('focus')));
    await frames(2);
    await tap(BTN.MENU);
    await frames(2);
    assert.equal(await evaluate(() => mainMenu.open), false);
    assert.equal(await firing(), false);

    // L2 held through a reload aims as soon as the reload is done. The reload ends on a wall-clock timer, which three
    // frames of a slow machine can outlast: the game's own completion is held here and run once the aim has been checked
    await evaluate(() => {
        game.userSettings.infiniteAmmo = false; game.weapons.rifle.ammo = 3;
        const real = window.setTimeout, ms = game.weapons.rifle.reloadTime * 1000;
        window.setTimeout = (fn, delay, ...rest) => (delay === ms ? ((window.__finishReload = fn), 0) : real(fn, delay, ...rest));
        try { reload(); } finally { window.setTimeout = real; }
    });
    await evaluate(() => __press(6, true));
    await frames(3);
    assert.deepEqual(await evaluate(() => [game.reloading, game.adsActive]), [true, false]);
    await evaluate(() => window.__finishReload());
    assert.deepEqual(await evaluate(() => [game.reloading, game.weapons.rifle.ammo === game.weapons.rifle.maxAmmo]), [false, true]);
    await frames(3);
    assert.equal(await evaluate(() => game.adsActive), true);
    await evaluate(() => __press(6, false));
    await frames(3);
    assert.equal(await evaluate(() => game.adsActive), false);
    assert.deepEqual(errors, []);
});

test('Xbox: the input test and stick calibration on the settings page', { timeout: 900000 }, async () => {
    const t = await open(XBOX, { menu: true });
    const { page, evaluate, frames, tap, go, choose, errors, focused } = t;
    await openControls(t);
    await choose('[data-v30k="tab-test"]');

    // The live display shows what the pad reports and what the game gets
    await evaluate(() => { __pad.axes[0] = 0.56; __pad.buttons[7].value = 0.5; __pad.buttons[2].pressed = true; });
    await frames(3);
    const live = await evaluate(() => ({
        read: document.querySelector('[data-read="0"]').textContent,
        dot: document.querySelector('[data-stick="0"] .out').style.left,
        trig: document.querySelector('[data-trig="7"]').style.width,
        lit: Array.from(document.querySelectorAll('[data-live="chips"] .on')).map((e) => e.textContent),
        info: document.querySelector('[data-live="info"]').textContent
    }));
    assert.match(live.read, /raw 0\.56, 0\.00 → 0\.50, 0\.00/);
    assert.equal(live.dot, '73%');
    assert.equal(live.trig, '50%');
    assert.deepEqual(live.lit, ['X']);
    assert.match(live.info, /Xbox Wireless Controller.*standard mapping · 18 buttons, 4 axes/);
    await evaluate(() => document.querySelector('[data-live="info"]').scrollIntoView({ block: 'center' }));
    await shot(page, 'controller-test.png');
    await evaluate(() => { __pad.axes[0] = 0; __pad.buttons[7].value = 0; __pad.buttons[2].pressed = false; });
    await frames(2);

    // A drifting stick: centred first, then rolled around, saved with A
    await evaluate(() => { __pad.axes[0] = 0.18; });
    await frames(2);
    await choose('[data-v30k="cal-start"]');
    await page.waitForFunction(() => V30.pad.calibrating() === 'range', null, { timeout: 120000 });
    await tap(BTN.A);
    assert.equal(await evaluate(() => V30.pad.calibrating()), 'range', 'sticks that were not moved are refused');
    for (const [a, v] of [[0, 0.95], [0, -0.9], [1, 0.97], [1, -0.96], [2, 1], [2, -1], [3, 1], [3, -1]]) {
        await evaluate(([a, v]) => { __pad.axes[a] = v; }, [a, v]);
        await frames(2);
    }
    assert.equal(await evaluate(() => game.settingsOpen && !!V30.pad.calibrating()), true, 'the moving sticks did not steer the menu away');
    await evaluate(() => { __pad.axes.splice(0, 4, 0.18, 0, 0, 0); });
    await frames(2);
    await tap(BTN.A);
    await frames(2);
    assert.deepEqual(await evaluate(() => [V30.pad.calibrating(), Object.keys(game.userSettings.v30Pad.cal).length]), [null, 1]);
    const rest = await evaluate(() => gamepadController.calibrated(__pad));
    assert.ok(rest.every((v) => Math.abs(v) < 1e-9), `the rest position now reads as centre: ${rest}`);
    assert.equal(await evaluate(() => gamepadController.readSticks(__pad).left), null, 'no more drift');
    await go('[data-v30k="cal-clear"]');
    await tap(BTN.A);
    await frames(2);
    assert.equal(await evaluate(() => Object.keys(game.userSettings.v30Pad.cal).length), 0);

    // Sticks and aim page: down alone takes it line by line (the sliders sit on the right; the next left-aligned button
    // is at the foot of the page, and down used to jump there), and a slider moved with the D-pad is stored
    await choose('[data-v30k="tab-sticks"]');
    const lines = [];
    for (let i = 0; i < 7; i++) { await tap(BTN.DOWN); lines.push(await focused()); }
    assert.deepEqual(lines, ['s-moveIn', 's-moveOut', 's-lookIn', 's-lookOut', 's-sensY', 't-invX', 's-curve']);
    await tap(BTN.RIGHT);
    await tap(BTN.RIGHT);
    assert.ok(Math.abs((await evaluate(() => game.userSettings.v30Pad.curve)) - 2) < 1e-9);
    await choose('[data-v30k="t-swap"]');
    assert.equal(await evaluate(() => game.userSettings.v30Pad.swap), true);
    assert.deepEqual(await evaluate(() => __unreachable()), []);
    await choose('[data-v30k="reset-sticks"]');
    assert.deepEqual(await evaluate(() => [game.userSettings.v30Pad.curve, game.userSettings.v30Pad.swap]), [1.8, false]);
    await tap(BTN.B);
    assert.equal(await evaluate(() => game.settingsOpen), false);
    assert.deepEqual(errors, []);
});

test('Xbox: start menu, agent select, buy, play, pause, results and the other screens without a mouse', { timeout: 1500000 }, async () => {
    const t = await open(XBOX, { menu: true });
    const { page, evaluate, frames, tap, hold, go, choose, errors } = t;
    assert.deepEqual(await evaluate(() => __unreachable()), [], 'start menu');

    // Play from the start screen goes through agent select. Wave is picked first: a fresh start's QUICK PLAY is a Match,
    // and the match below is started from the pause menu
    await choose('[data-act="modes"]');
    await choose('[data-mode="wave"]');
    await choose('[data-act="play"]');
    await page.waitForFunction(() => game.agentPickerOpen, null, { timeout: 60000 });
    await frames(3);
    const before = await evaluate(() => game.activeAgent);
    await choose(`.agent-picker-card:not([data-agent-id="${before}"])`);
    await tap(BTN.Y);   // lock in (V2.3 picker controls)
    await page.waitForFunction(() => !game.agentPickerOpen && !mainMenu.open, null, { timeout: 60000 });
    await frames(3);
    assert.notEqual(await evaluate(() => game.activeAgent), before, 'another agent was locked in');
    await tap(BTN.MENU);
    assert.deepEqual(await evaluate(() => [mainMenu.open, mainMenu.kind]), [true, 'pause']);
    assert.deepEqual(await evaluate(() => __unreachable()), [], 'pause menu');

    // A match
    await choose('[data-act="modes"]');
    await choose('[data-mode="match"]');
    await holdNextBuy(t);
    await choose('[data-act="play"]');
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && !mainMenu.open, null, { timeout: 120000 });
    await frames(3);

    // Buy: hold Y, buy with A, close with B
    await evaluate(() => { game.creds = 9000; });
    await hold(BTN.Y, 700);
    assert.equal(await evaluate(() => game.buyMenuOpen), true);
    assert.deepEqual(await evaluate(() => __unreachable()), [], 'buy menu');
    await choose('.buy-card[data-buy="gun:vandal"]');
    await frames(2);
    const buy = await evaluate(() => ({
        creds: game.creds, primary: loadout.primary, bought: loadout.bought, phase: matchMode.phase,
        phaseMsLeft: Math.round(matchMode.phaseEndsAt - performance.now()), menuOpen: game.buyMenuOpen,
        focus: gamepadController.navFocus && gamepadController.navFocus.dataset.buy, note: document.getElementById('notification').textContent
    }));
    assert.ok(buy.creds < 9000, `the rifle was bought: ${JSON.stringify(buy)}`);
    await tap(BTN.B);
    assert.equal(await evaluate(() => game.buyMenuOpen), false);

    // Play: move, fire, reload
    await goLive(t);
    // The round is held: it is 100 s of wall clock, and the frames of the taps below, up to the result, can outlast it
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });
    const at = await evaluate(() => [characterController.position.x, characterController.position.z]);
    await evaluate(() => { __pad.axes[1] = -1; });
    await frames(10);
    await evaluate(() => { __pad.axes[1] = 0; });
    await frames(3);
    assert.ok(await evaluate((p) => Math.hypot(characterController.position.x - p[0], characterController.position.z - p[1]) > 0.3, at), 'the left stick moves');
    const gun = await evaluate(() => game.activeWeapon);
    const ammo = await evaluate((g) => game.weapons[g].ammo, gun);
    await evaluate(() => __press(7, true));
    await page.waitForFunction(([g, a]) => game.weapons[g].ammo < a, [gun, ammo], { timeout: 60000, polling: 10 });
    await evaluate(() => __press(7, false));
    await frames(2);
    // A reload is over in a couple of seconds of wall time, which the frames of one tap can outlast on a slow runner:
    // its start is caught as it happens rather than looked for afterwards. The held trigger repeats on wall-clock time
    // too, so on such a runner the magazine can run out before the release is polled and the game reloads by itself,
    // leaving X a full magazine and nothing to do. That reload is waited out, and the magazine left part empty for X
    await page.waitForFunction(() => !game.reloading, null, { timeout: 60000 });
    await evaluate((g) => {
        game.weapons[g].ammo = game.weapons[g].maxAmmo - 5;
        window.__reloads = 0;
        V27.animation.events.on('reloadStarted', (e) => { if (e.data.actorId === 'player') window.__reloads++; });
    }, gun);
    assert.equal(await evaluate(() => game.reloading), false, 'nothing is reloading before X');
    await tap(BTN.X);
    const reload = await evaluate((g) => ({ n: window.__reloads, weapon: game.activeWeapon, ammo: game.weapons[g].ammo, health: game.health, phase: matchMode.phase }), gun);
    assert.equal(reload.n, 1, 'X reloads: ' + JSON.stringify(reload));

    // Pause, settings, back and resume
    await tap(BTN.MENU);
    assert.deepEqual(await evaluate(() => [mainMenu.open, mainMenu.kind]), [true, 'pause']);
    await choose('[data-act="settings"]');
    assert.equal(await evaluate(() => game.settingsOpen), true);
    for (let i = 0; i < 8; i++) {
        assert.deepEqual(await evaluate(() => __unreachable()), [], `settings tab ${i}`);
        await tap(BTN.RB);
    }
    await tap(BTN.B);
    assert.equal(await evaluate(() => game.settingsOpen), false);
    await tap(BTN.B);
    assert.equal(await evaluate(() => mainMenu.open), false);

    // Results: the last round is handed to the player's team; the result waits for a choice made with the pad
    await evaluate(() => { matchMode.us = matchMode.cfg.winTarget - 1; matchMode.endRound(true, 'TEST', performance.now()); });
    await page.waitForFunction(() => { const el = document.getElementById('match-result'); return el && el.classList.contains('visible'); }, null, { timeout: 180000 });
    await frames(3);
    await tap(BTN.B);
    await frames(2);
    assert.equal(await evaluate(() => document.getElementById('match-result').classList.contains('visible')), true, 'B does not dismiss a result by accident');
    assert.deepEqual(await evaluate(() => __unreachable()), [], 'match results');
    // A player in the scoreboard: the profile opens and B closes it
    await choose('#match-result [data-v26-profile]');
    await frames(3);
    assert.equal(await evaluate(() => document.getElementById('v26-profile-modal').classList.contains('open')), true);
    await tap(BTN.B);
    await frames(3);
    assert.equal(await evaluate(() => document.getElementById('v26-profile-modal').classList.contains('open')), false);
    await shot(page, 'controller-results.png');
    await choose('#match-exit-btn');
    await frames(4);
    assert.equal(await evaluate(() => document.getElementById('match-result').classList.contains('visible')), false);

    // The scoreboard (View) is a window on screen, and B closes it
    if (await evaluate(() => mainMenu.open)) await tap(BTN.B);
    await tap(BTN.VIEW);
    await frames(3);
    assert.equal(await evaluate(() => getComputedStyle(document.getElementById('career-modal-overlay')).display), 'flex');
    assert.deepEqual(await evaluate(() => __unreachable()), [], 'scoreboard');
    await tap(BTN.B);
    await frames(3);
    assert.equal(await evaluate(() => tacticalEnhancements.careerModalOpen), false);

    // The competitive hub window: browsed and closed by pad
    if (!(await evaluate(() => mainMenu.open))) await tap(BTN.MENU);
    await choose('#mm-v26-hub-btn');
    await page.waitForFunction(() => document.getElementById('v26-hub').classList.contains('open'), null, { timeout: 60000 });
    await choose('#v26-hub [data-htab="leaderboard"]');
    await frames(2);
    assert.match(await evaluate(() => document.querySelector('#v26-hub .v26-tab.active').textContent), /LEADER/i);
    // Its tables hold nothing to focus: the right stick scrolls them
    const scrolled = () => evaluate(() => Math.max(...Array.from(document.querySelectorAll('#v26-hub, #v26-hub *')).map((e) => e.scrollTop)));
    assert.equal(await scrolled(), 0);
    await evaluate(() => { __pad.axes[3] = 1; });
    await frames(5);
    await evaluate(() => { __pad.axes[3] = 0; });
    await frames(2);
    assert.ok(await scrolled() > 0, 'the right stick scrolled the leaderboard');
    await tap(BTN.B);
    await frames(2);
    assert.equal(await evaluate(() => document.getElementById('v26-hub').classList.contains('open')), false);

    // Aim trainer: the drill picker is a screen for the pad, and B leaves it
    if (!(await evaluate(() => mainMenu.open))) await tap(BTN.MENU);
    await choose('[data-act="modes"]');
    await choose('[data-mode="aim"]');
    await choose('[data-act="play"]');
    await page.waitForFunction(() => aimTrainer.active && aimTrainer.state === 'pick', null, { timeout: 60000 });
    await frames(3);
    assert.deepEqual(await evaluate(() => __unreachable()), [], 'aim trainer drills');
    await tap(BTN.B);
    await frames(3);
    assert.equal(await evaluate(() => aimTrainer.active), false);

    // Photo mode can be left again
    if (!(await evaluate(() => mainMenu.open))) await tap(BTN.MENU);
    await choose('[data-act="photo"]');
    await frames(3);
    assert.equal(await evaluate(() => photoMode.active), true);
    const eye = await evaluate(() => camera.position.toArray());
    await evaluate(() => { __pad.axes[1] = -1; });
    await frames(6);
    await evaluate(() => { __pad.axes[1] = 0; });
    assert.ok(await evaluate((p) => Math.hypot(camera.position.x - p[0], camera.position.y - p[1], camera.position.z - p[2]) > 0.05, eye), 'the left stick flies the photo camera');
    await tap(BTN.B);
    await frames(3);
    assert.equal(await evaluate(() => photoMode.active), false);
    assert.deepEqual(errors, []);
});

test('Screens under the pause menu: Options still pauses from them, and the menu keeps the pad', { timeout: 900000 }, async () => {
    const t = await open(DUALSENSE, { menu: true });
    const { page, evaluate, frames, tap, errors } = t;
    const state = () => evaluate(() => { const r = gamepadController.menuRoot(); return [mainMenu.open, mainMenu.kind, r ? r.id : null]; });

    await evaluate(() => { mainMenu.mode = 'aim'; mainMenu.resume(); });
    await page.waitForFunction(() => aimTrainer.active && aimTrainer.state === 'pick', null, { timeout: 60000 });
    await frames(3);
    await tap(BTN.MENU);
    await frames(3);
    assert.deepEqual(await state(), [true, 'pause', 'main-menu'], 'Options pauses, and the pad steers the menu, not the drill picker behind it');
    await tap(BTN.B);
    await frames(3);
    assert.deepEqual(await evaluate(() => [mainMenu.open, aimTrainer.active, aimTrainer.state]), [false, true, 'pick'], 'B closes the pause menu; the drill picker was not pressed');

    // The same over a match result, with the pause menu opened from the keyboard or by Options
    await evaluate(() => { window.__v26SkipBanners = true; aimTrainer.stop(); tacticalDirector.setGameMode('match'); });
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy', null, { timeout: 180000 });
    // A round can only end once it is live (endRound does nothing in the buy phase: the squads then had to decide it)
    await goLive(t);
    // (read in the call that ends the round: the pause after it is 4.5 s, which one slow frame can outlast)
    const ended = await evaluate(() => { matchMode.us = matchMode.cfg.winTarget - 1; matchMode.endRound(true, 'TEST', performance.now()); return matchMode.phase; });
    assert.equal(ended, 'post', 'the deciding round has ended');
    await page.waitForFunction(() => { const el = document.getElementById('match-result'); return el && el.classList.contains('visible'); }, null, { timeout: 180000 });
    await frames(3);
    await tap(BTN.MENU);
    await frames(3);
    assert.deepEqual(await state(), [true, 'pause', 'main-menu'], 'Options pauses over the result');
    await tap(BTN.B);
    await frames(3);
    assert.deepEqual(await evaluate(() => [mainMenu.open, document.getElementById('match-result').classList.contains('visible')]), [false, true]);
    assert.deepEqual(errors, []);
});

test('Losing the pad or the window pauses with the buy menu, scoreboard, picker or call wheel open', { timeout: 900000 }, async () => {
    const t = await open(XBOX);
    const { page, evaluate, frames, tap, errors } = t;
    await evaluate(() => { window.__v26SkipBanners = true; tacticalDirector.setGameMode('match'); });
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 180000 });
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });
    const panels = {
        'buy menu': () => tacticalDirector.toggleBuyMenu(true),
        scoreboard: () => tacticalEnhancements.toggleCareerModal(true, 'scoreboard'),
        'agent picker': () => tacticalDirector.toggleAgentPicker(true),
        'call wheel': () => V30.playbook.open()
    };
    const seen = () => evaluate(() => [mainMenu.open, mainMenu.kind, game.buyMenuOpen, tacticalEnhancements.careerModalOpen, game.agentPickerOpen, V30.playbook.isOpen()]);
    let how = 'unplug';
    for (const [name, openPanel] of Object.entries(panels)) {
        await tap(BTN.L3);   // the pad is the device in use
        await evaluate(openPanel);
        await frames(3);
        if (how === 'unplug') await evaluate(() => __plug(false)); else await evaluate(() => window.dispatchEvent(new FocusEvent('blur')));
        await frames(4);
        assert.deepEqual(await seen(), [true, 'pause', false, false, false, false], `${how} with the ${name} open`);
        await evaluate((h) => { if (h === 'unplug') __plug(true); else window.dispatchEvent(new FocusEvent('focus')); mainMenu.resume(); }, how);
        await frames(4);
        how = how === 'unplug' ? 'blur' : 'unplug';
    }
    assert.deepEqual(errors, []);
});

test('N sprays without putting the combat report over a live match; K opens it', { timeout: 600000 }, async () => {
    const t = await open(XBOX);
    const { page, evaluate, frames, errors } = t;
    const report = () => evaluate(() => [tacticalEnhancements.careerModalOpen, tacticalEnhancements.careerModalOpen ? tacticalEnhancements.activeCareerTab : null]);
    await evaluate(() => { progression.lastSprayAt = -1e9; camera.rotation.x = -1; });
    await page.keyboard.press('KeyN');
    await frames(2);
    assert.ok(await evaluate(() => progression.lastSprayAt > 0), 'N sprayed');
    assert.deepEqual(await report(), [false, null]);
    await page.keyboard.press('KeyK');
    await frames(2);
    assert.deepEqual(await report(), [true, 'overview']);
    await page.keyboard.press('KeyN');
    await frames(2);
    assert.deepEqual(await report(), [true, 'scoreboard'], 'inside the window N still picks the combat report');
    await page.keyboard.press('KeyN');
    await frames(2);
    assert.deepEqual(await report(), [false, null]);
    assert.deepEqual(errors, []);
});

test('The pad settings page follows a factory reset; the right stick scrolls a headquarters page once', { timeout: 600000 }, async () => {
    const t = await open(DUALSENSE, { menu: true });
    const { page, evaluate, frames, tap, choose, errors } = t;
    await evaluate(() => { V30.pad.bind('jump', 1, 'swap'); settingsManager.toggleSettings(true); document.querySelector('.settings-tab-btn[data-tab="controls"]').click(); });
    await frames(3);
    const shown = () => evaluate(() => [document.querySelector('#v30-pad [data-v30k="bind-jump"]').textContent, gamepadController.map.jump]);
    await tap(BTN.L3);
    assert.equal((await shown())[1], 1);
    await evaluate(() => document.getElementById('settings-reset-btn').click());
    await frames(3);
    assert.deepEqual(await shown(), [await evaluate(() => gamepadController.glyphFor('jump')), 0], 'the page shows the restored button');
    await evaluate(() => settingsManager.toggleSettings(false));
    await frames(2);
    await choose('[data-act="hq"]');
    await frames(3);
    assert.equal(await evaluate(() => mainMenu.view), 'hq');
    await page.setViewportSize({ width: 960, height: 230 });   // short enough for the page to need scrolling
    await frames(3);
    // Two poll steps 16 ms apart with the stick pushed down: one scroller at 900 px a second, about 14 px
    const moved = await evaluate(() => {
        const gp = gamepadController, side = document.querySelector('#main-menu .mm-side');
        gp.clearNavFocus();
        side.scrollTop = 0;
        const step = (now) => gp.navigate(__pad, new Array(24).fill(false), () => false, null, now, { x: 0, y: 1, mag: 1 });
        const room = side.scrollHeight - side.clientHeight;
        step(1000); step(1016);
        return { room, by: side.scrollTop };
    });
    assert.ok(moved.room > 60, `the page scrolls (${moved.room})`);
    assert.ok(moved.by > 0 && moved.by <= 20, `scrolled once, not twice: ${moved.by}`);
    assert.deepEqual(errors, []);
});

test('A result waits before it takes A; the Hub keeps the focus on its list; typed letters stay text; settings closed by pad ask for no pointer lock', { timeout: 900000 }, async () => {
    const t = await open(DUALSENSE);
    const { page, evaluate, frames, tap, go, errors } = t;
    await tap(BTN.L3);   // the pad is the device in use

    // Settings closed with the pad: no pointer lock is asked for (there is no click to grant it)
    await evaluate(() => {
        window.__locks = 0;
        for (const el of [document.body, renderer.domElement]) el.requestPointerLock = () => { window.__locks++; return Promise.resolve(); };
        settingsManager.toggleSettings(true);
    });
    await frames(3);
    await tap(BTN.B);
    await frames(3);
    assert.deepEqual(await evaluate(() => [game.settingsOpen, window.__locks]), [false, 0]);

    // A match result: A pressed as it appears does nothing; a moment later it does what it says
    await evaluate(() => { window.__v26SkipBanners = true; tacticalDirector.setGameMode('match'); });
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy', null, { timeout: 180000 });
    await goLive(t);
    await evaluate(() => {
        const watch = new MutationObserver(() => {
            const o = document.getElementById('match-result');
            if (!o || !o.classList.contains('visible')) return;
            watch.disconnect();   // (this runs before the next frame: nothing has seen the result yet)
            window.__clicks = 0;
            const again = document.getElementById('match-again-btn');
            again.addEventListener('click', (e) => { window.__clicks++; e.stopImmediatePropagation(); }, true);
            gamepadController.setNavFocus(again);
            window.__pressA = () => gamepadController.navigate(__pad, [], (b) => b === 0, null, performance.now(), { x: 0, y: 0, mag: 0 });
            window.__pressA();
            window.__pressA();
            window.__early = window.__clicks;
        });
        watch.observe(document.getElementById('ui-root'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
        matchMode.us = matchMode.cfg.winTarget - 1;
        matchMode.endRound(true, 'TEST', performance.now());
    });
    await page.waitForFunction(() => window.__early !== undefined, null, { timeout: 180000 });
    assert.equal(await evaluate(() => window.__early), 0);
    await page.waitForTimeout(800);
    assert.equal(await evaluate(() => { gamepadController.setNavFocus(document.getElementById('match-again-btn')); window.__pressA(); return window.__clicks; }), 1);
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    await frames(3);

    // The Competitive Hub draws itself again after a choice from a list: the pad stays on the list
    await evaluate(() => V26.ui.openHub());
    await evaluate(() => document.querySelector('#v26-hub [data-htab="leaderboard"]').click());
    await frames(2);
    await go('#v26-lb-rank');
    const before = await evaluate(() => document.getElementById('v26-lb-rank').value);
    await tap(BTN.RIGHT);
    await frames(2);
    assert.notEqual(await evaluate(() => document.getElementById('v26-lb-rank').value), before);
    assert.deepEqual(await evaluate(() => { const f = gamepadController.navFocus; return f ? [f.id, f.isConnected] : null; }), ['v26-lb-rank', true]);
    // ...and so does the keyboard
    await page.focus('#v26-lb-rank');
    await evaluate(() => { const s = document.getElementById('v26-lb-rank'); s.selectedIndex = 0; s.dispatchEvent(new Event('change', { bubbles: true })); });
    assert.equal(await evaluate(() => document.activeElement.id), 'v26-lb-rank');

    // Letters typed into its search box are a name, not commands
    await page.focus('#v26-lb-search');
    await page.keyboard.type('kbpg');
    await frames(3);
    assert.deepEqual(await evaluate(() => [document.getElementById('v26-lb-search').value, tacticalEnhancements.careerModalOpen, game.buyMenuOpen, game.agentPickerOpen, game.settingsOpen]),
        ['kbpg', false, false, false, false]);
    await page.keyboard.press('Enter');
    await frames(2);
    assert.deepEqual(await evaluate(() => [document.activeElement.id, document.activeElement.selectionStart]), ['v26-lb-search', 4], 'the box keeps the keyboard, at the end of the text');
    assert.deepEqual(errors, []);
});
