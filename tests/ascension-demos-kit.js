// What the Ascension demonstrations share (V3.0): the scripted controller, the page and menu helpers and the match
// shortcuts. Not a test file. Each demonstration is its own file, so that no shard of the suite carries them all:
// ascension-demos-1-career, -2-seasons, -3-saves and -5-modes (.test.js). Demonstration 4 (record, review, practice
// retry, return, record unchanged) is tests/ascension-debrief.test.js.
// What is shortened or forced in them: the wait in a buy or post-round pause (matchMode.phaseEndsAt); once a round is
// live, its decision (every defender is eliminated through the game's damage path, or matchMode.endRound); and the
// resolution the 3D scene is drawn at (below). Each file names what only its demonstration does.
// The controller is a scripted stand-in for navigator.getGamepads(). DEMO_SHOTS=<dir> saves screenshots.
// Every "# demo N {...}" line in the output is a measured result (docs/reports/ascension-demonstrations.md).
'use strict';
const assert = require('node:assert/strict');
const path = require('path');
const { bootStandIn: boot } = require('./harness');

const GAME = 'game/valorant-fps.html';
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
const report = (n, data) => console.log(`demo ${n} ${JSON.stringify(data)}`);

// ---- The controller ----------------------------------------------------------------------------------------------
// Standard mapping, 18 buttons. __tap: one press the game reads exactly once, whatever the frame rate. __route: the
// next D-pad press towards a control, planned with the game's own focus rule (the press goes through the real poll).
function padInit(id) {
    const pad = { id, index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: () => Promise.resolve('complete') } };
    navigator.getGamepads = () => [pad, null, null, null];
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    window.__stick = (x, y) => { pad.axes[0] = x; pad.axes[1] = y; };
    window.__plug = (on) => {
        pad.connected = on;
        const e = new Event(on ? 'gamepadconnected' : 'gamepaddisconnected');
        e.gamepad = pad;
        window.dispatchEvent(e);
    };
    window.__tap = (i) => new Promise((done) => {
        const poll = gamepadController.poll;
        gamepadController.poll = function (delta, now) {
            gamepadController.poll = poll;
            window.__press(i, true);
            try { poll.call(this, delta, now); } finally { window.__press(i, false); done(); }
        };
    });
    window.__route = (selector) => {
        const gp = gamepadController, root = gp.menuRoot();
        if (!root) return null;
        const items = gp.focusables(root), keep = gp.navFocus && items.includes(gp.navFocus) ? gp.navFocus : null;
        const goal = items.find((el) => el.matches(selector));
        if (!goal) return null;
        if (!keep) return 13;
        if (keep === goal) return 'here';
        const stage = window.V23 && V23.stage, onFocus = stage && stage.onFocus;
        if (stage) stage.onFocus = () => null;   // planning must not rebuild the picker's figure
        const seen = new Set([keep]), queue = [[keep, null]];
        let found = null;
        try {
            while (queue.length && found === null) {
                const [el, first] = queue.shift();
                for (const [dx, dy, b] of [[0, -1, 12], [0, 1, 13], [-1, 0, 14], [1, 0, 15]]) {
                    if (dx && el.matches('input[type=range], input[type=number], select')) continue;
                    gp.clearNavFocus(); gp.setNavFocus(el); gp.moveFocus(root, dx, dy);
                    const to = gp.navFocus;
                    if (to === el || seen.has(to)) continue;
                    seen.add(to);
                    if (to === goal) { found = first === null ? b : first; break; }
                    queue.push([to, first === null ? b : first]);
                }
            }
        } finally {
            gp.clearNavFocus(); gp.setNavFocus(keep);
            if (stage) stage.onFocus = onFocus;
        }
        return found;
    };
}

// ---- Page helpers ------------------------------------------------------------------------------------------------
// The demonstrations check what the game does and writes, not how it looks. Under software rendering most of a frame is
// the 3D scene's pixels (a match frame at 960x540: about 210 ms, against 40 ms drawn at a quarter of the resolution each
// way), and everything here waits on frames. So the scene is drawn that small; the page, its menus and HUD, the draw
// calls and the shaders are as they are. DEMO_SHOTS draws at full size, for the screenshots.
const DRAW_SCALE = process.env.DEMO_SHOTS ? 1 : 0.25;
const drawSmall = (g) => g.evaluate((scale) => {
    if (scale === 1) return;
    const set = renderer.setPixelRatio.bind(renderer), now = renderer.getPixelRatio();
    renderer.setPixelRatio = (ratio) => set(ratio * scale);
    renderer.setPixelRatio(now);
}, DRAW_SCALE);
const ready = async (g) => {
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 300000 });
    await drawSmall(g);
    await g.frames(3);
};
async function open(options) {
    const g = await boot(Object.assign({ file: GAME, quality: 'low' }, options));
    g.page.setDefaultTimeout(300000);
    await ready(g);
    return g;
}
const reload = async (g) => {
    await g.page.reload();
    await g.page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 300000 });
    await ready(g);
    await g.evaluate(() => setQualitySettings('low'));
    await g.frames(6);
};
const until = (g, fn, arg, timeout = 900000) => g.page.waitForFunction(fn, arg === undefined ? null : arg, { timeout, polling: 'raf' });
const shot = async (g, name) => {
    if (!process.env.DEMO_SHOTS) return;
    await g.frames(2);
    await g.page.screenshot({ path: path.join(process.env.DEMO_SHOTS, `demo-${name}.png`), timeout: 300000 });
};
const tap = async (g, button) => { await g.evaluate((i) => window.__tap(i), PAD[button]); await g.frames(2); };
// What the menus looked like when a press could not be planned
function menuState(selector) {
    const gp = gamepadController, root = gp.menuRoot(), items = root ? gp.focusables(root) : [];
    const label = (el) => el && (el.dataset.k || el.dataset.act || el.dataset.mode || el.textContent.trim().slice(0, 30));
    return { open: mainMenu.open, view: mainMenu.view, root: root && (root.id || root.className), exists: !!(root && root.querySelector(selector)),
        shown: items.some((el) => el.matches(selector)), focus: label(gp.navFocus), items: items.map(label) };
}
// Moves the focus to a control with the D-pad alone
async function go(g, selector) {
    const trail = [];
    for (let i = 0; i < 90; i++) {
        const step = await g.evaluate((s) => window.__route(s), selector);
        if (step === 'here') return;
        if (step === null) assert.fail(`the pad cannot reach ${selector} (${trail.join(' ')}) ${JSON.stringify(await g.evaluate(menuState, selector))}`);
        trail.push(step);
        await g.evaluate((i) => window.__tap(i), step);
        await g.frames(1);
    }
    assert.fail(`the pad did not arrive at ${selector}: ${trail.join(' ')}`);
}
const choose = async (g, selector) => { await go(g, selector); await tap(g, 'A'); };
const k = (key) => `[data-k="${key}"]`;
const padFocus = (g) => g.evaluate(() => { const f = gamepadController.navFocus; return f ? (f.dataset.k || f.dataset.act || f.id) : null; });
const hq = (g) => g.evaluate(() => ({ open: mainMenu.open, view: mainMenu.view, page: V30.hq.page(), text: (document.querySelector('.v30-hq') || {}).textContent || '' }));

// ---- Match helpers (the only shortcuts) --------------------------------------------------------------------------
// Ends the named phase (in ms) only if the match is still in it, looked at and ended in one call: at a few seconds a
// frame a buy or post phase runs out between two calls, and "ending" it then timed out the live round that had followed
const skipFrom = (g, phase, ms = 0) => g.evaluate(([p, ms]) => {
    if (matchMode.phase !== p) return false;
    matchMode.phaseEndsAt = performance.now() + ms; replayDirector.stop();
    return true;
}, [phase, ms]);
async function toBuy(g) {
    for (let i = 0; i < 300; i++) {
        const p = await g.evaluate(() => matchMode.phase);
        if (p === 'buy' || p === 'live' || p === 'over') return p;
        if (p === 'post') await skipFrom(g, 'post');
        await g.frames(2);
    }
    assert.fail('no next round');
}
async function toLive(g) {
    if (await toBuy(g) === 'live') return;
    await skipFrom(g, 'buy', 30);
    await until(g, () => matchMode.phase === 'live');
    await g.frames(2);
}
// The live round is won: every defender eliminated through the damage path; a planted spike on defence is ended
// with the game's own round end
async function winLive(g) {
    const before = await g.evaluate(() => matchMode.us + matchMode.them);
    for (let i = 0; i < 8; i++) {
        await g.evaluate(() => { for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso'); });
        await g.frames(3);
        if (await g.evaluate((b) => matchMode.us + matchMode.them > b, before)) return;
    }
    await g.evaluate(() => matchMode.endRound(true, 'DEMO: ROUND DECIDED', performance.now()));
    await g.frames(2);
}
async function winRest(g) {
    for (let i = 0; i < 30; i++) {
        if (await toBuy(g) === 'over') return;
        if (await g.evaluate(() => matchMode.isMatchDecided())) break;
        await toLive(g);
        await winLive(g);
    }
    for (let i = 0; i < 300; i++) {
        const p = await g.evaluate(() => matchMode.phase);
        if (p === 'over') return;
        if (p === 'post') await skipFrom(g, 'post');
        await g.frames(2);
    }
    assert.fail('the match did not finish');
}
const playStarted = async (g) => { await until(g, () => matchMode.active && !mainMenu.open); await g.frames(3); };
// The career report's button takes the focus by itself; A goes back to the headquarters
async function backToHq(g) {
    await until(g, () => !!(gamepadController.navFocus && gamepadController.navFocus.id === 'v30-career-continue'));
    await tap(g, 'A');
    await g.frames(3);
    const v = await hq(g);
    // (with what held the focus and any page error, to tell a press that was dropped from one that failed)
    assert.deepEqual([v.open, v.view], [true, 'hq'], `focus ${await padFocus(g)}, errors ${JSON.stringify(g.errors)}`);
    return v;
}

module.exports = {
    GAME, PAD, XBOX, report, padInit, drawSmall, open, reload, until, shot, tap, go, choose, k, padFocus, hq, skipFrom, toBuy, toLive, winLive, winRest, playStarted, backToHq
};
