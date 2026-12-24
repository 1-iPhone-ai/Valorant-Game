'use strict';
// V2.3 (EP-C, decisions.md E3 addition; coordinator notes, M1 gate item j): a pad-only session to its first sound. A player
// who only uses a gamepad gives the page no user activation (no click, key or touch), so AUDIO's gesture listeners never
// run prebuild: the first sound then makes the AudioContext and its shared buffers through V2.2's own path. This file
// plays the same pad-only session in V2.2 and in V2.3 (Agent Identity on, the default) and requires the same result: the
// same function chain makes the AudioContext, at the same driven frame, and the game's Math.random stream takes the same
// draws, in the same order and from the same functions, from page load up to and including the frame of that first sound.
//  - No user activation anywhere: the page is driven only through CDP Runtime.evaluate with userGesture false (as
//    tests/tools/v23-gate.js does: Playwright's evaluate, waitForFunction and addScriptTag run as a user gesture) and a
//    simulated standard gamepad (tests/controller.test.js's: navigator.getGamepads stubbed before any game script);
//    navigator.userActivation.hasBeenActive stays false to the end.
//  - Deterministic frames (tests/tools/same.js's driver): once the warm-up is done on the start screen, the game's
//    requestAnimationFrame, setTimeout and setInterval are queued and run only by the test, on one clock that moves
//    1000/60 ms a frame; Math.random is a seeded stream from page load in both builds, every draw counted with its direct
//    caller's function name (run-length encoded).
//  - The session: the start screen; A focuses PLAY, A presses it (Agent Select opens); the D-pad moves the focus to the
//    card of LOCK_AGENT and A presses it (the agent inspected), then to LOCK IN and A presses it (the agent locked in,
//    play starts); if no sound has made the AudioContext by then, R2 held fires the gun until one does. The driver notes
//    the frame the AudioContext was made in, and the draws at that frame's end.
//    (Today the first sound is the lock-in itself: lockInPickerAgent > selectAgent > soundFX.playTone makes the context,
//    and _route's reverb send fills V2.2's reverb IR from the stream in the same frame: 176,400 draws at 44.1 kHz; a tone
//    builds no noise buffer.)
// The two builds' menus differ (V2.3's showroom stage), so the D-pad paths may differ in length: LOCK IN is pressed at
// the same driven frame in both (LOCK_AT), so the rest runs on the same clock; the draws at each step of the menus are
// compared too.
// V2.3 (EP-C, review 1): both builds lock in the same agent, so the comparison never compares two agents' sessions.
// V2.3's D-pad focus inspects each card it passes (the showroom's pad rule, H12.3), so its path to LOCK IN leaves the
// last card it passed inspected; V2.2's does not. At this viewport LOCK IN's only up-neighbours are the grid's last row
// (Jett's card, in the first row, cannot reach LOCK IN without passing other cards), so LOCK_AGENT is a last-row card,
// A on it inspects it in both builds, and the test checks the agent selected at LOCK IN and the agent played are
// LOCK_AGENT in both. Every soundFX.playTone call up to the end of the first sound's frame (its arguments, the agent
// active, the frame) is recorded and must be the same in both builds.
// From V2.4 on the build under test draws differently from V2.2 for reasons of its own (the world, lazy warm-ups), so
// its reference is itself with Agent Identity off from boot: identity must still cost no draw.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { GAME_FILE } = require('./harness');

const THREE_JS = fs.readFileSync(require.resolve('three/build/three.min.js'));
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const V22 = path.resolve(__dirname, '..', 'archive/versions/(V2.2) valorant-fps.html');
const GP = { A: 0, RT: 7, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const LOCK_AT = 360;   // the driven frame LOCK IN is pressed at, in both builds (the D-pad path to it takes less)
// V2.3 (EP-C, review 1): the agent both sessions inspect (A on its card) and lock in: a card in V2.3's last grid row at
// 480x270, which its D-pad path to LOCK IN passes last (so that path leaves it inspected)
const LOCK_AGENT = 'tejo';

let browser = null;
after(async () => { if (browser) await browser.close(); });

// In the page, before any game script: no pointer lock (headless leaks), the simulated pad, the seeded and counted
// Math.random, and the AudioContext constructor recorded (the draw count and the function chain at the construction)
function INIT() {
    Element.prototype.requestPointerLock = function () {};
    document.exitPointerLock = function () {};
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })),
        vibrationActuator: { playEffect: function () { return Promise.resolve('complete'); } } };
    window.__pad = pad;
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].touched = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
    // the function name of Math.random's direct caller (stack lines: Error, callerName, Math.random, the caller)
    const callerName = () => {
        const lim = Error.stackTraceLimit;
        Error.stackTraceLimit = 3;
        const st = String(new Error().stack).split('\n');
        Error.stackTraceLimit = lim;
        const m = /at\s+(?:new\s+)?([^\s(]+)\s+\(/.exec(st[3] || '');
        return m ? m[1] : '(anonymous)';
    };
    // a seeded stream (mulberry32), the same in both builds from page load; each draw's caller run-length encoded
    let a = 20221, n = 0;
    const rle = [];
    Math.random = function () {
        a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        n++;
        const s = callerName(), last = rle[rle.length - 1];
        if (last && last[0] === s) last[1]++; else rle.push([s, 1]);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    window.__R = { get n() { return n; }, rle };
    const AC = window.AudioContext || window.webkitAudioContext;
    window.__AC = [];
    if (AC) {
        const Wrapped = function () {
            const lim = Error.stackTraceLimit;
            Error.stackTraceLimit = 14;
            const st = String(new Error().stack).split('\n').slice(2).map((l) => { const m = /at\s+(?:new\s+)?([^\s(]+)\s+\(/.exec(l); return m ? m[1] : '(anonymous)'; });
            Error.stackTraceLimit = lim;
            window.__AC.push({ draws: n, chain: st, activation: navigator.userActivation ? navigator.userActivation.hasBeenActive : null });
            return new AC(...arguments);
        };
        Wrapped.prototype = AC.prototype;
        window.AudioContext = Wrapped;
        if (window.webkitAudioContext) window.webkitAudioContext = Wrapped;
    }
}

// In the page, once the warm-up is done: same.js's frame driver (the game's frames and timers queued, one clock)
function DRIVER() {
    window.__rafQ = [];
    window.__timers = [];
    window.__timerId = 1e6;
    window.__clock = null;
    window.requestAnimationFrame = (cb) => { __rafQ.push(cb); return __rafQ.length; };
    window.cancelAnimationFrame = () => {};
    const addTimer = (fn, ms, args, every) => {
        const id = ++__timerId;
        const at = (__clock === null ? performance.now() : __clock) + Math.max(0, +ms || 0);
        __timers.push({ id, at, fn, args, every: every ? Math.max(1, +ms || 0) : 0 });
        return id;
    };
    window.setTimeout = (fn, ms, ...args) => addTimer(fn, ms, args, false);
    window.setInterval = (fn, ms, ...args) => addTimer(fn, ms, args, true);
    window.clearTimeout = window.clearInterval = (id) => { const i = __timers.findIndex((t) => t.id === id); if (i >= 0) __timers.splice(i, 1); };
    // the driven clock: game time as V2.2 keeps it (a 60 Hz step's own time inside a step, the step clock plus what waits
    // to be simulated between steps), performance.now and Date.now on it; started by the first drive
    const T0 = 5e6;
    let k = 0, inStep = 0, started = false;
    const realStep = window.stepSimulation;
    window.__drive = (frames, stopWhen) => {
        if (!started) {
            started = true;
            window.stepSimulation = function (dt, t) { inStep++; try { return realStep(dt, t); } finally { inStep--; } };
            window.__clock = T0;
            simClock = T0; simAccumulator = 0;
            performance.now = () => (inStep ? simClock : simClock + simAccumulator * 1000);
            Date.now = () => 1.7e12 + performance.now();
            if (typeof gameNow === 'function') { gameTime = T0; gameClock = T0; }
            timingResetPending = true;
            for (const t of __timers) t.at = Math.min(t.at, T0);
        }
        const errors = [];
        for (let i = 0; i < frames; i++) {
            __clock = T0 + k * (1000 / 60);
            for (;;) {
                let best = -1;
                for (let j = 0; j < __timers.length; j++) if (__timers[j].at <= __clock && (best < 0 || __timers[j].at < __timers[best].at || (__timers[j].at === __timers[best].at && __timers[j].id < __timers[best].id))) best = j;
                if (best < 0) break;
                const t = __timers[best];
                if (t.every) t.at += t.every; else __timers.splice(best, 1);
                try { typeof t.fn === 'function' ? t.fn(...(t.args || [])) : (0, eval)(String(t.fn)); } catch (e) { errors.push('timer: ' + e.message); }
            }
            const q = __rafQ; __rafQ = [];
            for (const cb of q) { try { cb(__clock); } catch (e) { errors.push(k + ': ' + e.message); } }
            k++;
            // the first frame that made an AudioContext: its index (frames driven so far) and the draws at its end, with
            // the callers so far (a copy of the run-length list)
            if (!window.__first && window.__AC.length) window.__first = { k, draws: __R.n, rle: __R.rle.map((r) => r.slice()) };
            if (stopWhen && stopWhen()) break;
        }
        return { k, errors };
    };
    window.__k = () => k;
    // V2.3 (EP-C, review 1): every soundFX.playTone call, its arguments, the agent active and the frame it ran in (counted
    // as __first.k); the wrapper is named playTone, so the AudioContext's maker chain reads playTone < playTone
    const realTone = soundFX.playTone;
    window.__tones = [];
    soundFX.playTone = function playTone() { __tones.push({ k: k + 1, args: Array.from(arguments), agent: game.activeAgent }); return realTone.apply(this, arguments); };
    return true;
}

async function session(file, identityOff) {
    if (!browser) browser = await chromium.launch({ args: LAUNCH_ARGS });
    const ctx = await browser.newContext({ viewport: { width: 480, height: 270 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.addInitScript(INIT);
    if (identityOff) await page.addInitScript(() => { try { const k = 'valorant_v16_user_settings'; const o = JSON.parse(localStorage.getItem(k) || '{}'); o.agentIdentity = 'off'; localStorage.setItem(k, JSON.stringify(o)); } catch (e) {} });
    await page.route('https://cdnjs.cloudflare.com/**', (r) => r.fulfill({ body: THREE_JS, contentType: 'application/javascript' }));
    await page.route((url) => !url.href.startsWith('file:') && !url.href.startsWith('https://cdnjs.cloudflare.com'), (r) => r.abort());
    const cdp = await ctx.newCDPSession(page);
    // page code through CDP without a user gesture (the whole session: nothing here gives the page an activation)
    const ev = async (fn, arg) => {
        const expr = `(${fn.toString()})(${arg === undefined ? '' : JSON.stringify(arg)})`;
        const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: false });
        if (r.exceptionDetails) throw new Error('page: ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).split('\n')[0]);
        return r.result.value;
    };
    const until = async (fn, ms) => {
        const t0 = Date.now();
        for (;;) {
            if (await ev(fn)) return;
            if (Date.now() - t0 > ms) throw new Error('not true after ' + ms + ' ms: ' + fn.toString());
            await new Promise((r) => setTimeout(r, 100));
        }
    };
    await page.goto('file://' + file, { timeout: 300000 });
    await until(() => !!(window.perfTelemetry && perfTelemetry.programWatermark > 0 && typeof mainMenu !== 'undefined' && mainMenu.open), 300000);
    const out = { file: path.basename(file) };
    out.boot = await ev(() => ({ draws: __R.n, menu: mainMenu.kind, pad: gamepadController.index, ctx: !!soundFX.ctx, activation: navigator.userActivation.hasBeenActive,
        v23: typeof V23 !== 'undefined' ? { identity: V23.core.enabled(), prebuilt: V23.audio.state.prebuilt, listening: V23.audio.state.listening } : null }));
    // the driver takes over (the real frame already asked for re-registers itself into the queue)
    await ev(DRIVER);
    for (let i = 0; i < 600 && !(await ev(() => __rafQ.length > 0)); i++) await new Promise((r) => setTimeout(r, 50));
    const drive = (n) => ev((n) => __drive(n), n);
    const press = async (b) => { await ev((b) => __press(b, true), b); await drive(2); await ev((b) => __press(b, false), b); await drive(2); };
    const focus = () => ev(() => { const f = gamepadController.navFocus; return f ? (f.id || f.dataset.act || f.className) : null; });
    await drive(6);
    out.steps = [];
    // the start screen: A focuses PLAY (the first item), A presses it (Agent Select)
    await press(GP.A);
    out.steps.push('A focus ' + (await focus()));
    for (let i = 0; i < 12 && (await focus()) !== 'play'; i++) { await press(GP.UP); out.steps.push('up ' + (await focus())); }
    await press(GP.A);
    out.picker = await ev(() => ({ open: game.agentPickerOpen, agent: game.activeAgent, ctx: !!soundFX.ctx, draws: __R.n }));
    // the D-pad toward an element (each press toward its centre from the focused element's) until it has the focus
    const dpadTo = async (sel) => {
        for (let i = 0; i < 60; i++) {
            const d = await ev((sel) => {
                const f = gamepadController.navFocus, t = document.querySelector(sel);
                if (!t || f === t) return null;
                const tr = t.getBoundingClientRect();
                if (!f || !f.getBoundingClientRect) return 'down';
                const r = f.getBoundingClientRect(), dx = (tr.left + tr.width / 2) - (r.left + r.width / 2), dy = (tr.top + tr.height / 2) - (r.top + r.height / 2);
                return Math.abs(dy) > 6 ? (dy > 0 ? 'down' : 'up') : (dx > 0 ? 'right' : 'left');
            }, sel);
            if (!d) break;
            await press({ down: GP.DOWN, up: GP.UP, right: GP.RIGHT, left: GP.LEFT }[d]);
            out.steps.push(d);
        }
    };
    // V2.3 (EP-C, review 1): LOCK_AGENT's card, and A on it (inspected in both builds), then LOCK IN, then A
    const card = `#agent-picker-overlay .agent-picker-card[data-agent-id="${LOCK_AGENT}"]`;
    await dpadTo(card);
    out.card = await ev((sel) => ({ focus: gamepadController.navFocus === document.querySelector(sel) }), card);
    await press(GP.A);
    out.steps.push('A ' + (await ev(() => tacticalDirector.agentPickerSelectedId)));
    await dpadTo('#agent-picker-lock-btn');
    out.lock = await ev(() => ({ focus: gamepadController.navFocus === document.getElementById('agent-picker-lock-btn'), selected: tacticalDirector.agentPickerSelectedId, draws: __R.n, ctx: !!soundFX.ctx, k: __k() }));
    if (out.lock.k < LOCK_AT) await drive(LOCK_AT - out.lock.k);
    out.lock.drawsAt = await ev(() => __R.n);
    await press(GP.A);
    await drive(4);
    out.play = await ev(() => ({ menu: mainMenu.open, picker: game.agentPickerOpen, agent: game.activeAgent, mode: game.gameMode, map: game.mapPreset, ctx: !!soundFX.ctx, draws: __R.n, k: __k() }));
    // no sound yet: R2 held fires the gun until the first sound has made the AudioContext
    out.driveErrors = [];
    if (!(await ev(() => !!window.__first))) {
        await ev(() => __press(7, true));
        const r = await ev(() => __drive(600, () => !!window.__first));
        out.driveErrors = r.errors;
        await ev(() => __press(7, false));
    }
    out.first = await ev(() => ({ made: __AC.slice(), k: window.__first ? window.__first.k : -1, drawsAtEnd: window.__first ? window.__first.draws : -1, rle: window.__first ? window.__first.rle : [],
        tones: window.__first ? __tones.filter((t) => t.k <= window.__first.k) : __tones.slice(),
        noise: !!soundFX._noiseBuffer, reverb: !!(soundFX._reverb && soundFX._reverb.conv), activation: navigator.userActivation.hasBeenActive,
        v23: typeof V23 !== 'undefined' ? { identity: V23.core.enabled(), prebuilt: V23.audio.state.prebuilt, listening: V23.audio.state.listening } : null }));
    out.errors = errors.slice();
    await ctx.close();
    return out;
}

test('a pad-only session to its first sound: V2.3 (identity on) makes the AudioContext as V2.2 does, with the same Math.random draws', { timeout: 900000 }, async () => {
    const later = fs.readFileSync(GAME_FILE, 'utf8').includes('===== V2.4 BLOCK');
    const a = later ? await session(GAME_FILE, true) : await session(V22);
    if (later) a.file += ' (identity off)';
    const b = await session(GAME_FILE);
    const say = (x) => `${x.file}: boot ${x.boot.draws} draws; ${x.steps.join(', ')} (${x.steps.length} steps); LOCK IN pressed at frame ${LOCK_AT} with ${x.lock.selected} selected, ${x.lock.drawsAt} draws; play ${x.play.mode} on ${x.play.map} as ${x.play.agent}; ` +
        `the AudioContext made in frame ${x.first.k} after ${x.first.made.length ? x.first.made[0].draws : '-'} draws by ${x.first.made.length ? x.first.made[0].chain.slice(0, 8).join(' < ') : 'none'}; ${x.first.drawsAtEnd} draws at that frame's end (${x.first.rle.length} caller runs); ` +
        `tones to then: ${x.first.tones.map((t) => 'frame ' + t.k + ' as ' + t.agent + ' playTone(' + t.args.join(', ') + ')').join('; ') || 'none'}`;
    console.log('# PAD ' + say(a));
    console.log('# PAD ' + say(b));
    for (const x of [a, b]) {
        assert.deepEqual(x.errors.concat(x.driveErrors), [], `${x.file}: no page errors`);
        assert.equal(x.boot.pad, 0, `${x.file}: the pad is in use`);
        assert.equal(x.boot.menu, 'start', `${x.file}: the session starts on the start screen`);
        assert.equal(x.boot.ctx, false, `${x.file}: no AudioContext at boot`);
        assert.equal(x.picker.open, true, `${x.file}: PLAY opened Agent Select`);
        // V2.3 (EP-C, review 1): the same agent in both sessions: inspected by A on its card, still selected at LOCK IN, played
        assert.equal(x.card.focus, true, `${x.file}: the D-pad reached ${LOCK_AGENT}'s card`);
        assert.equal(x.lock.focus, true, `${x.file}: the D-pad reached LOCK IN`);
        assert.equal(x.lock.selected, LOCK_AGENT, `${x.file}: ${LOCK_AGENT} selected when LOCK IN is pressed (the path from its card passed no other card)`);
        assert.equal(x.play.agent, LOCK_AGENT, `${x.file}: ${LOCK_AGENT} locked in and played`);
        assert.ok(x.lock.k <= LOCK_AT, `${x.file}: the path to LOCK IN took ${x.lock.k} frames (pressed at ${LOCK_AT})`);
        assert.deepEqual([x.play.menu, x.play.picker], [false, false], `${x.file}: LOCK IN started play`);
        assert.equal(x.first.made.length, 1, `${x.file}: one AudioContext, made by the first sound`);
        assert.ok(x.first.k > 0, `${x.file}: the frame of the first sound noted`);
        assert.equal(x.first.made[0].activation, false, `${x.file}: no user activation when it was made`);
        assert.equal(x.first.activation, false, `${x.file}: no user activation to the end`);
        assert.equal(x.first.reverb, true, `${x.file}: the first sound built the shared reverb (V2.2's _ensureReverb, from the stream)`);
    }
    if (later) assert.equal(a.first.v23 && a.first.v23.identity, false, 'the reference session has Agent Identity off');
    else assert.equal(a.first.v23, null, 'V2.2 has no V23');
    assert.deepEqual(b.first.v23 && [b.first.v23.identity, b.first.v23.prebuilt, b.first.v23.listening], [true, false, true], 'V2.3: Agent Identity on; no gesture, so prebuild never ran and its listeners still wait');
    // the same session in both builds: the same function chain made the AudioContext, at the same frame of play, after the
    // same draws; the same draws from page load to the end of that frame, in the same order from the same functions
    assert.deepEqual(b.first.made[0].chain, a.first.made[0].chain, 'the same function chain makes the AudioContext');
    assert.equal(b.first.k, a.first.k, 'in the same driven frame of the session');
    assert.equal(b.boot.draws, a.boot.draws, 'the same draws by the end of the boot');
    assert.deepEqual([b.picker.draws, b.lock.draws, b.lock.drawsAt], [a.picker.draws, a.lock.draws, a.lock.drawsAt], 'the same draws through the menus to the press of LOCK IN');
    assert.equal(b.first.made[0].draws, a.first.made[0].draws, 'the same draws when the AudioContext was made');
    assert.equal(b.first.drawsAtEnd, a.first.drawsAtEnd, 'the same draws by the end of the first sound\'s frame');
    assert.equal(b.first.noise, a.first.noise, 'the shared noise buffer built (or not) as in V2.2');
    // V2.3 (EP-C, review 1): the same tones, with the same arguments, as the same agent, in the same frames, up to the end of
    // the first sound's frame (today one: the lock-in tone that makes the AudioContext)
    assert.deepEqual(b.first.tones, a.first.tones, 'the same soundFX.playTone calls to the end of the first sound\'s frame');
    let at = -1;
    for (let i = 0; i < Math.max(a.first.rle.length, b.first.rle.length); i++) if (JSON.stringify(a.first.rle[i]) !== JSON.stringify(b.first.rle[i])) { at = i; break; }
    assert.equal(at, -1, at < 0 ? '' : `the draws' callers differ at run ${at}: V2.2 ${JSON.stringify(a.first.rle.slice(at, at + 3))}, V2.3 ${JSON.stringify(b.first.rle.slice(at, at + 3))}`);
});
