#!/usr/bin/env node
'use strict';
// V2.3 M1 gate (DESIGN.md 17.4 item 2; WP12): a command-line tool, NOT a test. CI runs `node --test` in tests/ with
// Node's default patterns (**/*.test.js and the like), none of which match tests/tools/v23-gate.js.
//
// It plays each pilot (Sage, then Omen) from selection through combat in the V2.3 build (GAME_FILE overrides), on
// Medium quality and content tier High (--tier), in headless Chromium (SwiftShader) at deviceScaleFactor 2 (the
// screenshots a person will see: every capture is a CDP clip at scale DPR times its zoom, and its PNG must measure the
// CSS size times that scale), and exits 1 when any step fails. Every evaluate, wait and screenshot of the gate goes
// through CDP without a user gesture (pageEval, Page.captureScreenshot): only the input methods' own events give a page a
// user activation, as a player's do. Before the pilots, V2.2's build is played with the mouse to the Lock In in a page of
// its own (v22Baseline; --no-v22 skips it): its game-stream Math.random draws on the start screen and in Agent Select are
// the baseline every V2.3 page's draws before the Lock In must equal. For every pilot:
//  1. boot with the start screen; the main-menu showcase shows the active agent's own figure; Agent Select is opened
//     by the input method itself (a click, Enter, pad A, a tap on PLAY). V2.2's start screen centres a 599 px column, so
//     at 480x270 and 640x360 PLAY lies above the view (V2.2 too): the start screen is shown at --menu-viewport (800x450)
//     and the picker at the play viewport;
//  2. once per input method, each in a fresh page: the pilot is highlighted and its figure shown, the figure turned,
//     zoomed and reset, C Q E X previewed (each reaches its FX peak, its sound methods run, it ends) and locked in
//     through V2.2's flow (lockInPickerAgent -> agentSystem.selectAgent -> mainMenu.onAgentLocked ->
//     toggleAgentPicker(false)); game.activeAgent is the pilot:
//       mouse     a click on the card, a drag (with its fling: inertia), the wheel over the stage, a double-click reset,
//                 clicks on the ability rows, a click on LOCK IN
//       keyboard  arrows to the card, the bound C/Q/E/X keys, Shift+arrows turn, R resets, Enter locks in
//       pad       a simulated standard pad (as tests/controller.test.js makes one): D-pad focus, X and the triggers
//                 preview, the right stick turns, R3 resets, Start locks in (rumble only through gamepadController.rumble:
//                 the pad's playEffect calls equal the helper's calls);
//                 a button press lasts exactly one gamepadController.poll, as a quick press does at 60 fps (held across
//                 two of the slow software frames it would be a long press: V2.2's D-pad auto-repeat after 380 ms);
//                 a pad press is no user activation: the page must stay without one (hasBeenActive false) and without an
//                 AudioContext through the highlight; then the gate runs V23.audio.prebuild, as the player's first click,
//                 key or touch would (the context, the noise buffer and the reverb IR, no game-stream draw)
//       touch     a hasTouch page: a tap on the card, a one-finger drag, a pinch, a double-tap reset, taps on the ability
//                 rows, the sticky LOCK IN (CDP touch events: the browser makes the pointer events and the clicks)
//     The mouse drag and the touch gestures go through CDP Input with explicit event timestamps (16 ms apart; the
//     double-tap's taps 120 ms apart), so a fling's release velocity or a double-tap does not depend on how slowly the
//     shared software renderer draws. A preview started by the input is played out on the stage's ticked display
//     clock (V23.stage._manual / _step, as the showroom tests do), held at its FX peak for a screenshot.
//     The game stream up to the Lock In (step 1 and step 2 to here) must take V2.2's baseline draws, and every input the
//     same draws.
//  The combat steps run in the page of the last input method (touch, when asked for, runs first, so they run in a
//  desktop page without touch unless touch is the only one: the pad's page by default), driven by keys and the game's
//  functions:
//  The bots are held still and the wingmen off while you cast, reload and meet the variants (no bot or wingman changes
//  what a step looks at), and you are kept alive where you are not meant to die.
//  3. Wave on Ascent (rebuildMapPreset('ascent'), Bot Ability AI on): first person shows the pilot's sleeves, gloves
//     and wrist (V23.fp.state against the look, plus screenshots: the first-person, cast and reload captures are taken at
//     --vm-viewport (800x450) with the HUD hidden for the capture, the full frame and the viewmodel's band, the bottom
//     60% of the view, '-crop', both at the DPR; at the hip the rifle's hands sit under the frame, V2.2's framing, so a second
//     first-person capture raises the rifle into view for the shot, as tests/tools/fp-shots.js does); C, Q, E and X (U grants the ultimate) are cast by
//     their bound keys through the game's keydown handler and agentSystem.castAbility, each stepped on a 16 ms clock
//     (castFX and vmAnim run on the real clock, longer than a cast clip in software frames): the look's gesture plays,
//     the palette motif plays at its release key (the AudioContext nodes made there are spied, as
//     tests/audio-identity.test.js does), the cast hand's FX shows, the ultimate's sting and #ult-cue vignette show;
//     and each cast's own gameplay tick equals V2.2's (identity on against off on the same tick, tests/agent-casts.test.js's
//     comparison, with the same Math.random draws);
//  4. Vandal and Classic, weaponAnims 'v23': a tactical (ammo 1) and an empty (ammo 0) reload of each, started by the
//     bound reload key and stepped at 16 ms: the magazine leaves into the off hand, the empty one drops a magazine
//     into magFX, the gun returns to rest (drift under 1e-6), the game's refill lands. You stand at the map's start, the
//     view level toward an open line; each clip is held for its capture where the off hand and the magazine in it are in
//     the frame (tactical at 0.3, empty at 0.62: both checked through the viewmodel camera), and the empty one's dropped
//     magazine is shown on the floor by the drop view (a step back, the view tipped down; its magFX instance in the frame);
//  5. bot variants: an Omen bot from the standard pool and a Sage bot from the armored pool in front of you (the real
//     V23.bots.assign is tried first, by respawning each free slot in turn up to 6 lives: outside a match a slot's pool
//     index moves by 3 a life, so one slot reaches only some of a pool; where its rule skips the agent (the player's own
//     agent, design 9.1) the two fields assign writes, agentId and lookIdx, are set as the replay tests do; the report
//     says which), each seen under
//     red, yellow, purple and cyan (game.userSettings.enemyHighlightColor and settingsManager.applyEnemyHighlightColor):
//     the kit draws (page.kit, instanceKit mask and primary) and the rim's own pixels (the bots alone over a black clear,
//     scene.background set aside for the read, under half the buffer, drawn with uRimBase on and off, decoded to the scene's linear light through sRGB and r128's ACES filmic fit, the curve's
//     shoulder left out) add the accent's hue; a rusher
//     held 12 m away winds up and throws its flash (classic Bot Utility: windup, release, orb flight), with the
//     positional windup cue (one gain and one panner per event at the bot). Each colour's capture adds a crop at the two
//     variants' box on screen (twice the DPR);
//  6. you die to the Omen bot (takeDamage with its source and weapon label, as its shots arrive): the kill cam shows
//     the Omen kit (every replay frame sampled as drawn, at endFrame) and the agent name; then the killer's slot is
//     reused by a respawn as another agent while the clip plays, and every later frame that shows the killer draws the
//     recorded Omen kit through V23.bots.kitRep (rep = Omen's look index, Omen's kit mask), the live kit again once the
//     clip ends; the ghost is your pilot's world LOD, and the recap shows agent, codename, role
//     chip, archetype badge, distance, health and armour, weapon, 'took' with the shield / health split and 'dealt'
//     with zones: its text, and each field drawn on screen inside its panel at death (the kill cam's 650 ms pending
//     window held while it is checked and shot, then released) and, in the kill cam, the compact replay layout's fields
//     (design 13.2: at 520 px wide or 300 px tall and less, the killer line and the largest source's took / dealt).
//     The compact recap covers the killer's body in the kill cam, so each kill cam capture adds one of the clip held on its
//     frame (the replay clock stopped) with the recap hidden for it, cropped at the killer's box through that frame's
//     replay camera; after the clip, the reused slot's live kit is captured from your view (the contrast to kitRep). The
//     kit proof itself is the per-frame record (instanceKit and kitRep as drawn); the report's shotNotes say what each
//     image shows;
//  7. a Match round won by you (the bots killed in round 1's live phase): the round MVP card poses your pilot through
//     V23.stage.renderPose (spied: SCREENS calls it with your pilot, the cell's settled rect and the look's MVP clip, it
//     answers true, and renderPose(null) stops it when the card hides; the stage pass draws in the card's cell, the
//     clip's last frame is held, 0 stage passes once the card hides; 800x450, as the round card's cell is hidden at
//     520x300 and less). The card's 4.5 s V2.2 timeout is
//     held while the step checks it (as tests/replay-identity.test.js does), then the card is hidden as that timeout
//     hides it.
//  After every step: 0 page errors, renderer.info.programs.length == perfTelemetry.programWatermark, 0 first-use
//  stalls, and no Math.random call while a V23 function is on the stack (every function of every V23 module wrapped
//  with a depth counter, as tests/replay-identity.test.js and tests/agent-previews.test.js do; V23.core._quiet's own
//  V23.rand stream is not Math.random), plus the direct callers of every Math.random checked against the V2.3 block
//  line ranges, and no game-stream draw filling V2.2's shared noise buffer or reverb IR (the AUDIO block builds both
//  quietly when V2.3 makes the AudioContext: its header's prebuild and _prep, the noise from a V23.rand stream and the
//  reverb inside V23.core._quiet; design 2.7 asks for V2.2's Math.random content, only earlier, and the quiet build is
//  the AUDIO block's own reading, accepted by the coordinator). Each step records its wall time and frames, its
//  game-stream draws (randomTotal, draws, and the top sites by direct caller and line), and the frame times around its
//  first events (the perfTelemetry ring: intervals and animate CPU before and after).
//
// Usage (from the repository root):
//   NODE_PATH=tests/node_modules node tests/tools/v23-gate.js [--agents sage,omen] [--inputs mouse,keyboard,pad,touch]
//        [--out <dir>] [--shots <dir>] [--viewport 480x270] [--menu-viewport 800x450] [--dpr 2]
//        [--vm-viewport 800x450] [--tier auto|low|medium|high] [--steps 1-7] [--no-shots] [--no-stacks] [--no-v22]
//   --out     the JSON report (<out>/v23-gate.json) and, unless --shots says otherwise, the screenshots (<out>/shots)
//   --steps   the steps to run (e.g. 1-2 or 3,5); 1 and 2 always run for every input when any of 3-7 runs
//   --tier    the content tier (valorant_v16_user_settings.contentTierMode before load), high by default; auto: the
//             machine's (Low on 4 threads or fewer). The resolved tier is in the report (tiers) and the final line
//   --vm-viewport  the viewport of the first-person, cast and reload captures (the HUD hidden for them)
//   --no-v22  skip V2.2's baseline page (the draws before the Lock In are then checked across the inputs only)
// Exit code: 0 when every step of every pilot passed, 1 otherwise, 2 for bad arguments.
const path = require('path'), fs = require('fs'), os = require('os');
const { chromium } = require('playwright');

const REPO = path.resolve(__dirname, '..', '..');
const GAME = path.resolve(REPO, process.env.GAME_FILE || 'archive/versions/(V2.3) valorant-fps.html');
const THREE_JS = fs.readFileSync(require.resolve('three/build/three.min.js'));
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];

// ---- options -----------------------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const flag = (k) => argv.indexOf('--' + k) >= 0;
const arg = (k, d) => { const i = argv.indexOf('--' + k); if (i >= 0 && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) return argv[i + 1]; const e = argv.find((a) => a.startsWith('--' + k + '=')); return e ? e.slice(k.length + 3) : d; };
if (flag('help')) { const L = fs.readFileSync(__filename, 'utf8').split('\n'); console.log(L.slice(2, L.findIndex((l) => l.startsWith('const path'))).join('\n')); process.exit(0); }
const AGENTS = String(arg('agents', 'sage,omen')).split(',').map((s) => s.trim()).filter(Boolean);
const INPUTS_ASKED = String(arg('inputs', 'mouse,keyboard,pad,touch')).split(',').map((s) => s.trim()).filter(Boolean);
for (const i of INPUTS_ASKED) if (['mouse', 'keyboard', 'pad', 'touch'].indexOf(i) < 0) { console.error(`unknown input '${i}' (mouse, keyboard, pad, touch)`); process.exit(2); }
// touch first: the combat steps continue in the last input's page, a desktop page without touch unless touch is alone
const INPUTS = INPUTS_ASKED.filter((i) => i === 'touch').concat(INPUTS_ASKED.filter((i) => i !== 'touch'));
const OUT = path.resolve(arg('out', path.join(os.tmpdir(), 'v23-gate')));
const SHOTS = path.resolve(arg('shots', path.join(OUT, 'shots')));
const NO_SHOTS = flag('no-shots');
const STACKS = !flag('no-stacks');
const [VW, VH] = String(arg('viewport', '480x270')).split('x').map(Number);
const [MVW, MVH] = String(arg('menu-viewport', '800x450')).split('x').map(Number);
const DPR = Number(arg('dpr', '2'));
// V2.3 (gate): content tier High by default (4 bots, 4 fingers, the full 24-module kit superset): Auto resolves to Low on
// a machine with 4 threads or fewer (2 bots, 2 fingers, 12 kit modules), which proved the Low tier only; --tier low
// (or auto) runs the gate there too. The resolved tier is in the report (tiers) and the final line
const TIER = String(arg('tier', 'high'));
if (['auto', 'low', 'medium', 'high'].indexOf(TIER) < 0) { console.error(`unknown tier '${TIER}' (auto, low, medium, high)`); process.exit(2); }
const NO_V22 = flag('no-v22');
// the first-person, cast and reload captures: this viewport, the HUD hidden for the capture, plus a 2x crop of the viewmodel
const [VMW, VMH] = String(arg('vm-viewport', '800x450')).split('x').map(Number);
const STEPS = (() => {
    const s = String(arg('steps', '1-7')), out = new Set();
    for (const part of s.split(',')) { const m = /^(\d)(?:-(\d))?$/.exec(part.trim()); if (!m) continue; for (let i = +m[1]; i <= +(m[2] || m[1]); i++) out.add(i); }
    out.add(1); out.add(2);
    return out;
})();
fs.mkdirSync(OUT, { recursive: true });
if (!NO_SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const REPORT = path.join(OUT, 'v23-gate.json');
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// The V2.3 block line ranges of the build (the static markers): a Math.random whose direct caller is in one is V2.3's
const SRC = fs.readFileSync(GAME, 'utf8').split('\n');
const RANGES = [];
{
    const open = {};
    SRC.forEach((l, i) => {
        let m = /\/\/ ===== V2\.3 BLOCK ([A-Z-]+) \[/.exec(l);
        if (m) { open[m[1]] = i + 1; return; }
        m = /\/\/ ===== END V2\.3 BLOCK ([A-Z-]+) =====/.exec(l);
        if (m && open[m[1]]) { RANGES.push([open[m[1]], i + 1, m[1]]); delete open[m[1]]; }
    });
}
// V2.3 (gate): the lines where V2.2's soundFX fills its two shared buffers from Math.random (the 1 s noise buffer, in
// playNoise and noiseLayer, and the 2 s stereo reverb IR, in _ensureReverb). With Agent Identity on, the AUDIO block
// builds both quietly when V2.3 makes the AudioContext (its header: prebuild and _prep, the noise from a V23.rand stream,
// the reverb inside V23.core._quiet; the AUDIO block's own reading of design 2.7, which asks for V2.2's Math.random
// content only earlier, accepted by the coordinator), so a game-stream draw on one of these lines in a V2.3 page means
// V2.2 code filled a buffer after V2.3 made the context (review round 1: a preview's context left the reverb to V2.2's
// acoustics.update, 176,400 draws)
const V22_FILE = path.resolve(REPO, 'archive/versions/(V2.2) valorant-fps.html');
function bufferLines(src) {
    const out = {};
    src.forEach((l, i) => {
        if (/=\s*Math\.random\(\)\s*\*\s*2\s*-\s*1;/.test(l) && src.slice(i, i + 4).some((x) => /this\._noiseBuffer\s*=\s*buf/.test(x))) out[i + 1] = 'noise buffer';
        if (/_ensureReverb:\s*function/.test(l)) for (let j = i; j < i + 30 && j < src.length; j++) if (/Math\.random\(\)/.test(src[j])) { out[j + 1] = 'reverb IR'; break; }
    });
    return out;
}
const BUFFERS = bufferLines(SRC);

// ---- in the page, before any game script ------------------------------------------------------------------------------
function INIT(cfg) {
    // headless pointer lock leaks renderer memory when play resumes many times
    Element.prototype.requestPointerLock = function () {};
    document.exitPointerLock = function () {};
    if (cfg.tier && cfg.tier !== 'auto') {
        try { const k = 'valorant_v16_user_settings'; const o = JSON.parse(localStorage.getItem(k) || '{}'); o.contentTierMode = cfg.tier; localStorage.setItem(k, JSON.stringify(o)); } catch (e) {}
    }
    const G = window.__G = { cfg, depth: 0, calls: 0, sites: [], inBlock: 0, blockSites: [], total: 0, nodeN: {}, nodes: [], nodeRec: false, marks: [], wrapped: 0, siteH: {}, buf: {} };
    // V2.3 (gate): what an evaluate returns, as JSON the tool decodes (undefined, NaN and the infinities kept; a cycle, a
    // three.js object, a DOM node or a function named, not walked): the gate's evaluates go through CDP Runtime.evaluate
    // with userGesture false (see pageEval), whose by-value results are JSON
    window.__gateEnc = function (v) {
        const anc = [];
        const enc = (x, d) => {
            if (x === undefined || typeof x === 'function' || typeof x === 'symbol') return { __u: 1 };
            if (typeof x === 'number') return Number.isFinite(x) ? x : { __n: String(x) };
            if (x === null || typeof x === 'string' || typeof x === 'boolean') return x;
            if (typeof x === 'bigint') return String(x);
            if (ArrayBuffer.isView(x)) return Array.from(x, (y) => enc(y, d + 1));
            if (typeof Node !== 'undefined' && x instanceof Node) return '[' + x.nodeName + ']';
            if (x.isObject3D || x.isMaterial || x.isBufferGeometry || x.isTexture || x.isWebGLRenderTarget) return '[' + (x.type || 'three') + ']';
            if (anc.indexOf(x) >= 0 || d > 48) return '[Circular]';
            anc.push(x);
            let out;
            if (Array.isArray(x)) out = x.map((y) => enc(y, d + 1));
            else { out = {}; for (const k of Object.keys(x)) out[k] = enc(x[k], d + 1); }
            anc.pop();
            return out;
        };
        return enc(v, 0);
    };
    // Math.random: counted while a V23 function is on the stack (G.depth, raised by wrapV23), and, with cfg.stacks, every
    // call's direct caller checked against the V2.3 block line ranges
    // V2.3 (gate): with cfg.stacks every game-stream draw is also counted by its direct caller (function and line: the
    // step's sites, G.siteH, reset per step) and on V2.2's shared audio buffer lines (cfg.buffers: G.buf)
    const real = Math.random, ranges = cfg.ranges || [], bufs = cfg.buffers || {};
    const lineOf = (s) => { const m = /:(\d+):\d+\)?\s*$/.exec(s || ''); return m ? +m[1] : -1; };
    Math.random = function () {
        G.total++;
        if (G.depth > 0 || cfg.stacks) {
            const lim = Error.stackTraceLimit;
            Error.stackTraceLimit = 6;
            const st = String(new Error().stack).split('\n');
            Error.stackTraceLimit = lim;
            if (G.depth > 0) { G.calls++; if (G.sites.length < 8) G.sites.push(st.slice(2, 6).map((x) => x.trim()).join(' | ')); }
            if (cfg.stacks) {
                const ln = lineOf(st[2]);
                for (const r of ranges) if (ln >= r[0] && ln <= r[1]) { G.inBlock++; if (G.blockSites.length < 8) G.blockSites.push(r[2] + ' L' + ln + ': ' + st.slice(2, 5).map((x) => x.trim()).join(' | ')); break; }
                const fm = /at\s+(?:new\s+)?([^\s(]+)\s+\(/.exec(st[2] || ''), key = (fm ? fm[1] : '(anonymous)') + ' L' + ln;
                G.siteH[key] = (G.siteH[key] || 0) + 1;
                const b = bufs[ln];
                if (b) G.buf[b] = (G.buf[b] || 0) + 1;
            }
        }
        return real.apply(this, arguments);
    };
    // the simulated standard pad (tests/controller.test.js's): 18 buttons, its rumble counted
    if (cfg.pad) {
        const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0],
            buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })),
            vibrationActuator: { playEffect: function () { (window.__rumble = window.__rumble || []).push(Array.from(arguments)); return Promise.resolve('complete'); } } };
        window.__pad = pad;
        window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].touched = on; pad.buttons[i].value = on ? 1 : 0; pad.timestamp = performance.now(); };
        // a tap: held for exactly one gamepadController.poll (released right after it: see PAGE), as a quick real press
        // is at 60 fps; a button held across two polls of the slow software frames would be a long press (V2.2's D-pad
        // auto-repeat after 380 ms)
        window.__tap = (i) => { window.__press(i, true); (window.__tapRelease = window.__tapRelease || []).push(i); };
        navigator.getGamepads = () => [window.__pad || null, null, null, null];
    }
    // the AudioContext's node creation (tests/audio-identity.test.js's spy, on the prototype): counts always, records
    // (with an oscillator's first scheduled frequency and a panner's position) while G.nodeRec
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
        for (const [m, kind] of [['createOscillator', 'osc'], ['createBiquadFilter', 'filter'], ['createBufferSource', 'noise'], ['createGain', 'gain'], ['createPanner', 'panner']]) {
            const o = AC.prototype[m];
            if (typeof o !== 'function') continue;
            AC.prototype[m] = function () {
                const n = o.apply(this, arguments);
                G.nodeN[kind] = (G.nodeN[kind] || 0) + 1;
                if (G.nodeRec && G.nodes.length < 2000) {
                    const rec = { kind, n, t: performance.now(), f: null, depth: G.depth };
                    if (kind === 'osc') { const p = n.frequency, sv = p.setValueAtTime.bind(p); p.setValueAtTime = function (v, t) { if (rec.f === null) rec.f = v; return sv(v, t); }; }
                    G.nodes.push(rec);
                }
                return n;
            };
        }
    }
}

// ---- in the page, after the boot (installed once, by pageRun) ----------------------------------------------------------
const PAGE = String.raw`
(function () {
    const G = window.__G;
    // every function of every V23 module (and V23.rand / V23.seeded) raises G.depth while it runs
    G.wrapV23 = function () {
        if (G.wrapped) return G.wrapped;
        if (typeof V23 === 'undefined') return 0;   // V2.3 (gate): V2.2's baseline page
        let n = 0;
        const wrapObj = (o) => {
            for (const k of Object.keys(o)) {
                const d = Object.getOwnPropertyDescriptor(o, k);
                if (!d || !('value' in d) || typeof d.value !== 'function' || d.value.__g) continue;
                const f = d.value;
                const w = function () { G.depth++; try { return f.apply(this, arguments); } finally { G.depth--; } };
                w.__g = true;
                try { o[k] = w; if (o[k] === w) n++; } catch (e) {}
            }
        };
        for (const m of Object.keys(V23)) { const o = V23[m]; if (o && typeof o === 'object' && m !== 'CONTRACT' && !Object.isFrozen(o)) wrapObj(o); }
        wrapObj(V23);
        G.wrapped = n;
        return n;
    };
    // the per-step checks
    G.check = function () {
        const out = { programs: renderer.info.programs.length, watermark: perfTelemetry.programWatermark, stalls: perfTelemetry.firstUseStalls,
            rand: { calls: G.calls, sites: G.sites.slice() }, inBlock: { calls: G.inBlock, sites: G.blockSites.slice() }, total: G.total, frame: frameIndex,
            sites: G.topSites(12), buf: Object.assign({}, G.buf) };
        return out;
    };
    // V2.3 (gate): the step's game-stream draw sites (direct caller and line), most draws first; reset when a step starts
    G.topSites = (n) => Object.entries(G.siteH).sort((a, b) => b[1] - a[1]).slice(0, n || 12);
    G.stepStart = function () { G.siteH = {}; return { frame: frameIndex, total: G.total }; };
    // every frame record perfTelemetry takes (its raw interval and animate CPU), with the frame it was taken in: the ring
    // itself is reset whenever play resumes, so the gate keeps its own copy
    G.ring = [];
    {
        const rec = perfTelemetry.record;
        perfTelemetry.record = function (intervalMs, cpuMs) { G.ring.push([frameIndex, +(+intervalMs).toFixed(1), +(+cpuMs).toFixed(1)]); if (G.ring.length > 4000) G.ring.splice(0, 2000); return rec.apply(this, arguments); };
    }
    // a first event: the frame it happened in
    G.mark = function (name) { const m = { name, frame: frameIndex, t: performance.now() }; G.marks.push(m); return m; };
    // the frame records around a mark: before (the frames up to it) and after (the frames from it on); perfTelemetry
    // writes a frame's animate CPU with the interval that followed it, one frame later
    G.around = function (m, before, after) {
        const pre = G.ring.filter((r) => r[0] < m.frame && r[0] >= m.frame - before).map((r) => [r[1], r[2]]);
        const post = G.ring.filter((r) => r[0] >= m.frame && r[0] < m.frame + after).map((r) => [r[1], r[2]]);
        const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
        const ivPre = med(pre.map((x) => x[0])), cpuPre = med(pre.map((x) => x[1]));
        const ivMax = post.length ? Math.max(...post.map((x) => x[0])) : 0, cpuMax = post.length ? Math.max(...post.map((x) => x[1])) : 0;
        return { name: m.name, frame: m.frame, before: pre, after: post, intervalMedianBefore: ivPre, intervalMaxAfter: ivMax, cpuMedianBefore: cpuPre, cpuMaxAfter: cpuMax,
            rule: +Math.max(2 * ivPre, ivPre + 12).toFixed(1), cpuRule: +Math.max(2 * cpuPre, cpuPre + 12).toFixed(1) };
    };
    G.box = function (sel) {
        const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
        if (!el) return null;
        try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {}
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, l: r.left, t: r.top };
    };
    G.st = () => V23.stage._state();
    if (window.__pad) {
        const poll = gamepadController.poll;
        gamepadController.poll = function () { const r = poll.apply(this, arguments); const rel = window.__tapRelease; if (rel && rel.length) { window.__tapRelease = []; for (const i of rel) window.__press(i, false); } return r; };
    }
    // the stage rect rendered over black and read back with the preview FX shown or hidden (tests/agent-previews.test.js)
    G.snap = function (on) {
        const gl = renderer.getContext(), pr = renderer.getPixelRatio();
        const s = V23.stage._state(), r = s.rect, ch = s.canvas.h;
        const x = Math.round(r.x * pr), y = Math.round((ch - r.y - r.h) * pr), w = Math.max(1, Math.round(r.w * pr)), h = Math.max(1, Math.round(r.h * pr));
        V23.stage._fx(on);
        renderer.setRenderTarget(null);
        renderer.setScissorTest(true);
        renderer.setScissor(r.x, ch - r.y - r.h, r.w, r.h);
        renderer.setClearColor(0x000000, 1);
        renderer.clear(true, true, false);
        renderer.setScissorTest(false);
        V23.stage.render(performance.now());
        const buf = new Uint8Array(w * h * 4);
        gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        V23.stage._fx(true);
        return { buf, n: w * h };
    };
    G.diff = (a, b) => { let n = 0; for (let i = 0; i < a.buf.length; i += 4) if (Math.abs(a.buf[i] - b.buf[i]) + Math.abs(a.buf[i + 1] - b.buf[i + 1]) + Math.abs(a.buf[i + 2] - b.buf[i + 2]) > 24) n++; return n / a.n; };
    // the preview spies, installed before the input that starts it: the slot's PREVIEW_SOUNDS soundFX methods, V23.audio.preview,
    // the AudioContext nodes; the stage holds still (its ticked clock) from the moment the input starts the preview
    G.previewSpy = function (agentId, slot) {
        const look = V23.core.resolve(agentId), row = (look.previews[slot] && look.previews[slot].sound) || {}, calls = (row.calls || []).map((c) => c[0]);
        const P = G.pvSpy = { agentId, slot, calls, note: row.note || null, hits: {}, audio: [], restore: [], n0: Object.assign({}, G.nodeN), starts: [] };
        for (const m of calls) {
            if (P.hits[m] !== undefined || typeof soundFX[m] !== 'function') continue;
            P.hits[m] = 0;
            const f = soundFX[m];
            soundFX[m] = function () { P.hits[m]++; return f.apply(this, arguments); };
            P.restore.push(() => { soundFX[m] = f; });
        }
        const ap = V23.audio.preview;
        V23.audio.preview = function (a, s) { P.audio.push([a, s]); return ap.apply(this, arguments); };
        P.restore.push(() => { V23.audio.preview = ap; });
        const pv = V23.stage.preview;
        V23.stage.preview = function (s) { const ok = pv.apply(this, arguments); P.starts.push([s, ok]); if (ok) V23.stage._manual(true); return ok; };
        P.restore.push(() => { V23.stage.preview = pv; });
        P.idle = V23.stage._pose() ? V23.stage._pose().bones : null;
        G.nodes.length = 0; G.nodeRec = true;
        return { calls, note: P.note };
    };
    // the preview the input started, on the stage's ticked clock: to its FX peak (phase 'peak', the stage left held for a
    // screenshot), then to its end (phase 'end'); 1/60 s steps
    G.playPreview = function (phase) {
        const S = V23.stage, P = G.pvSpy, dt = 1 / 60;
        if (phase === 'peak') {
            const s0 = S._state();
            P.res = { started: P.starts.slice(), slot: s0.preview && s0.preview.slot, recipe: s0.preview && s0.preview.recipe, want: (V23.core.resolve(P.agentId).previews[P.slot] || {}).recipe || null,
                dur: s0.preview && s0.preview.dur, peakAt: s0.preview && s0.preview.peak, tAtHold: s0.preview && s0.preview.t, peak: null, ended: null, maxD: 0, fig: s0.figAgent };
            if (!s0.preview) { S._manual(false); return P.res; }
            S._manual(true);
            let guard = 0;
            while (guard++ < 400) {
                const s = S._state();
                if (!s.preview) { P.res.ended = s.time; break; }
                const b = S._pose().bones;
                if (P.idle) for (let i = 0; i < b.length; i++) P.res.maxD = Math.max(P.res.maxD, Math.abs(b[i] - P.idle[i]));
                if (s.preview.t >= s.preview.peak) {
                    const on = G.snap(true), draws = S._state().stats.lastDraws, off = G.snap(false), drawsOff = S._state().stats.lastDraws;
                    P.res.peak = { t: s.preview.t, spawned: s.preview.spawned, inst: s.preview.inst, busy: Object.values(s.busy).reduce((a, x) => a + x, 0), px: G.diff(on, off), draws, drawsOff };
                    break;
                }
                S._step(dt);
            }
            return P.res;
        }
        // to the end
        const R = P.res;
        let t = 0;
        while (t < 4) {
            const s = S._state();
            if (!s.preview) break;
            const b = S._pose().bones;
            if (P.idle) for (let i = 0; i < b.length; i++) R.maxD = Math.max(R.maxD, Math.abs(b[i] - P.idle[i]));
            S._step(dt); t += dt;
        }
        const s = S._state();
        R.endedAfter = +t.toFixed(3);
        R.endedOk = !s.preview;
        R.totalT = (R.peak ? R.peak.t : 0) + t;
        R.busyAfter = Object.values(s.busy).reduce((a, x) => a + x, 0);
        R.hits = Object.assign({}, P.hits); R.calls = P.calls; R.note = P.note; R.audio = P.audio.slice();
        const nodes = {};
        for (const k of Object.keys(G.nodeN)) nodes[k] = G.nodeN[k] - (P.n0[k] || 0);
        R.nodes = nodes;
        G.nodeRec = false;
        while (P.restore.length) P.restore.pop()();
        S._manual(false);
        return R;
    };
    // V2.2's Lock In order (wrappers removed after the lock)
    G.lockSpy = function () {
        const order = G.lockOrder = [];
        const wrap = (o, k, tag) => { const f = o[k]; o[k] = function () { order.push(tag(arguments)); return f.apply(this, arguments); }; return () => { o[k] = f; }; };
        G.lockUndo = [wrap(tacticalDirector, 'lockInPickerAgent', (a) => 'lockInPickerAgent:' + a[0]), wrap(agentSystem, 'selectAgent', (a) => 'selectAgent:' + a[0]),
            wrap(mainMenu, 'onAgentLocked', () => 'onAgentLocked'), wrap(tacticalDirector, 'toggleAgentPicker', (a) => 'toggleAgentPicker:' + a[0])];
        window.__rumble = [];
        G.rumbleCalls = 0;
        const rb = gamepadController.rumble;
        gamepadController.rumble = function () { G.rumbleCalls++; return rb.apply(this, arguments); };
        G.lockUndo.push(() => { gamepadController.rumble = rb; });
        return true;
    };
    G.lockRead = function () {
        const order = (G.lockOrder || []).slice();
        while (G.lockUndo && G.lockUndo.length) G.lockUndo.pop()();
        const s = V23.stage._state();
        return { order, agent: game.activeAgent, picker: game.agentPickerOpen, menu: mainMenu.open, selecting: !!mainMenu.selecting, stage: s.active, showcase: mainMenu.showcase.visible,
            rumble: (window.__rumble || []).length, rumbleCalls: G.rumbleCalls, gpVibration: game.userSettings.gpVibration !== false };
    };
    // the picker's highlight and the figure on the stage
    G.pick = function () {
        const s = V23.stage._state();
        return { sel: tacticalDirector.agentPickerSelectedId, fig: s.figAgent, parent: s.figParent, agent: s.agent, active: s.active, ctx: s.ctx, clip: s.clip, yaw: s.yaw, yawVel: s.yawVel, tilt: s.tilt,
            zoom: s.zoom, resetting: s.resetting, rect: s.rect, renders: s.stats.renders, draws: s.stats.lastDraws, picker: game.agentPickerOpen, menu: mainMenu.open, ptrs: s.ptrs,
            focus: (() => { const f = gamepadController.navFocus; return f ? { card: !!(f.classList && f.classList.contains('agent-picker-card')), id: f.getAttribute && f.getAttribute('data-agent-id'), act: f.dataset && f.dataset.act, slot: f.getAttribute && f.getAttribute('data-slot') } : null; })() };
    };
    // the visible cards in order, their columns, and one card's index
    G.grid = function (id) {
        const cards = Array.from(document.querySelectorAll('#agent-picker-grid .agent-picker-card')).filter((c) => !c.classList.contains('v23-hide') && getComputedStyle(c).display !== 'none');
        const cols = getComputedStyle(document.getElementById('agent-picker-grid')).gridTemplateColumns.split(' ').filter((x) => x && x !== 'none').length || 1;
        return { ids: cards.map((c) => c.getAttribute('data-agent-id')), cols, at: cards.findIndex((c) => c.getAttribute('data-agent-id') === id), cur: cards.findIndex((c) => c.getAttribute('data-agent-id') === tacticalDirector.agentPickerSelectedId) };
    };
    // the stage's ticked clock moved on by sec (1/60 s steps)
    G.ff = function (sec) { V23.stage._manual(true); try { for (let t = 0; t < sec; t += 1 / 60) V23.stage._step(1 / 60); } finally { V23.stage._manual(false); } return G.pick(); };
    return true;
})();
`;

// ---- report helpers ------------------------------------------------------------------------------------------------
const report = { tool: 'tests/tools/v23-gate.js', build: path.basename(GAME), started: new Date().toISOString(), options: { agents: AGENTS, inputs: INPUTS, viewport: [VW, VH], dpr: DPR, tier: TIER, steps: [...STEPS], stacks: STACKS },
    machine: { cpus: os.cpus().length, load: os.loadavg() }, pilots: {}, random: {}, ok: true, failures: [] };
const saveReport = () => fs.writeFileSync(REPORT, JSON.stringify(report, null, 1));
let V22B = null;   // V2.3 (gate): V2.2's game-stream draws on the same screens (v22Baseline), null with --no-v22

class Step {
    constructor(pilot, input, id, name) { this.pilot = pilot; this.input = input; this.id = id; this.name = name; this.problems = []; this.evidence = {}; this.firsts = []; this.shots = []; this.shotPx = {}; this.t0 = Date.now(); }
    expect(cond, msg, detail) { if (!cond) this.problems.push(detail === undefined ? msg : msg + ' (' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) + ')'); return !!cond; }
    ev(k, v) { this.evidence[k] = v; return v; }
}

// ---- the page --------------------------------------------------------------------------------------------------------
// V2.3 (gate): every evaluate, wait and screenshot of the gate goes through CDP without a user gesture. Playwright's
// page.evaluate, waitForFunction, addScriptTag and screenshot run their page code with userGesture true, which gives the
// page a transient user activation (5 s): the pad flow then held an activation no real pad gives, and a preview made the
// AudioContext from it (review round 1). Here only the input methods' own events (CDP Input: the mouse, the keys, the
// touches) give the page an activation, as a player's do; the pad gives none (each pad page checks
// navigator.userActivation.hasBeenActive stays false through its selection)
const decode = (v) => {
    if (Array.isArray(v)) return v.map(decode);
    if (v && typeof v === 'object') {
        const k = Object.keys(v);
        if (k.length === 1 && v.__u === 1) return undefined;
        if (k.length === 1 && typeof v.__n === 'string') return Number(v.__n);
        const o = {};
        for (const x of k) o[x] = decode(v[x]);
        return o;
    }
    return v;
};
const withTimeout = (p, ms, what) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(what + ': no answer in ' + ms + ' ms')), ms); })]).finally(() => clearTimeout(t)); };
async function pageEval(cdp, fn, arg, ms) {
    const call = typeof fn === 'function' ? `(${fn.toString()})(${arg === undefined ? '' : JSON.stringify(arg)})` : String(fn);
    const r = await withTimeout(cdp.send('Runtime.evaluate', { expression: `(async () => window.__gateEnc(await (${call})))()`, returnByValue: true, awaitPromise: true, userGesture: false }), ms || 600000, 'evaluate');
    if (r.exceptionDetails) {
        const d = r.exceptionDetails, e = d.exception;
        throw new Error('page: ' + String((e && (e.description || e.value)) || d.text).split('\n').slice(0, 3).join(' | '));
    }
    return decode(r.result.value);
}
// a script (PAGE, COMBAT) run once in the page, as addScriptTag would, without a user gesture
async function pageRun(cdp, src) {
    const r = await withTimeout(cdp.send('Runtime.evaluate', { expression: src, returnByValue: true, userGesture: false }), 120000, 'script');
    if (r.exceptionDetails) throw new Error('page script: ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text).split('\n')[0]);
    return r.result.value;
}
// fn(arg) polled in the page every 30 ms until it is truthy (Playwright's waitForFunction, without its user gesture)
const pageUntil = (cdp, fn, arg, ms) => pageEval(cdp, `new Promise((res, rej) => { const f = (${fn.toString()}), a = ${arg === undefined ? 'undefined' : JSON.stringify(arg)}, t0 = performance.now();
    (function poll() { let v; try { v = f(a); } catch (e) { rej(e); return; } if (v) { res(true); return; } if (performance.now() - t0 > ${ms}) { rej(new Error('until: not true after ${ms} ms')); return; } setTimeout(poll, 30); })(); })`, undefined, ms + 60000);

async function openGame(browser, input, opt) {
    opt = opt || {};
    const file = opt.file || GAME;
    const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: DPR, hasTouch: input === 'touch' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.addInitScript(INIT, { pad: input === 'pad', stacks: STACKS, ranges: opt.ranges || RANGES, buffers: opt.buffers || BUFFERS, tier: TIER });
    await page.route('https://cdnjs.cloudflare.com/**', (r) => r.fulfill({ body: THREE_JS, contentType: 'application/javascript' }));
    await page.route((url) => !url.href.startsWith('file:') && !url.href.startsWith('https://cdnjs.cloudflare.com'), (r) => r.abort());
    const cdp = await ctx.newCDPSession(page);
    const evaluate = (fn, a) => pageEval(cdp, fn, a);
    const until = (fn, a, ms) => pageUntil(cdp, fn, a, ms || 90000);
    const frames = (n = 1) => pageEval(cdp, `new Promise((res, rej) => { const f0 = frameIndex, t0 = performance.now(); (function poll() { if (frameIndex >= f0 + ${n | 0}) { res(true); return; } if (performance.now() - t0 > 180000) { rej(new Error('frames: ${n | 0} frames not drawn in 180 s')); return; } setTimeout(poll, 20); })(); })`, undefined, 240000);
    const t0 = Date.now();
    await page.goto('file://' + file, { timeout: 300000 });
    await until(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, 300000);
    const bootMs = Date.now() - t0;
    // Manual Medium quality (the harness's boot): the Auto controller does not switch profiles mid-run
    await evaluate(() => setQualitySettings('medium'));
    for (let i = 0; i < 3; i++) await frames(6);
    await pageRun(cdp, PAGE);
    const wrapped = await evaluate(() => __G.wrapV23());
    const P = { ctx, page, errors, evaluate, frames, until, cdp, input, bootMs, wrapped, errSeen: 0, file: path.basename(file) };
    // a screenshot (CDP Page.captureScreenshot: no page code runs) of the view, or of crop ({ x, y, width, height } in the
    // view's CSS pixels, zoom 1 by default) at zoom times the DPR
    // V2.3 (gate, review round 2): Page.captureScreenshot without a clip captures CSS pixels, the page's deviceScaleFactor
    // ignored (480x270 at DPR 2), so every capture passes a clip in document CSS pixels (the visual viewport's page offset
    // added) with scale DPR x zoom, and the PNG's own size (IHDR) must be the CSS size times that scale: a 1x capture
    // fails the step
    P.shot = async (step, name, crop) => {
        if (NO_SHOTS) return null;
        const file = path.join(SHOTS, `${step.pilot}-${step.input}-${step.id}-${name}.png`);
        try {
            const vp = P.page.viewportSize(), lm = await withTimeout(cdp.send('Page.getLayoutMetrics'), 60000, 'layout metrics');
            const vv = lm.cssVisualViewport || lm.visualViewport || { pageX: 0, pageY: 0 };
            const c = crop || { x: 0, y: 0, width: vp.width, height: vp.height }, scale = DPR * (c.zoom || 1);
            const clip = { x: vv.pageX + Math.round(c.x), y: vv.pageY + Math.round(c.y), width: Math.round(c.width), height: Math.round(c.height), scale };
            const r = await withTimeout(cdp.send('Page.captureScreenshot', { format: 'png', clip }), 240000, 'screenshot');
            const buf = Buffer.from(r.data, 'base64');
            const png = buf.length > 24 && buf.toString('latin1', 12, 16) === 'IHDR', W = png ? buf.readUInt32BE(16) : 0, H = png ? buf.readUInt32BE(20) : 0;
            const want = [Math.round(clip.width * scale), Math.round(clip.height * scale)];
            step.expect(W === want[0] && H === want[1], `screenshot ${name}: ${W}x${H} px, ${want[0]}x${want[1]} wanted (${clip.width}x${clip.height} CSS px at ${scale}x)`);
            fs.writeFileSync(file, buf);
            step.shots.push(path.relative(OUT, file));
            step.shotPx[name] = [W, H, scale];
            return file;
        } catch (e) { step.problems.push('screenshot ' + name + ': ' + e.message.split('\n')[0]); return null; }
    };
    P.info = await evaluate(() => ({ tier: typeof contentTier !== 'undefined' ? contentTier : null, pixelRatio: renderer.getPixelRatio(), identity: typeof V23 !== 'undefined' ? V23.core.enabled() : null, agent: game.activeAgent,
        weaponAnims: game.userSettings.weaponAnims, botUtility: game.userSettings.botUtility, quality: adaptiveSettings.currentQuality, watermark: perfTelemetry.programWatermark, warmupMs: perfTelemetry.shaderWarmupMs || null,
        activation: navigator.userActivation ? navigator.userActivation.hasBeenActive : null, total: __G.total }));
    return P;
}

// the checks after every step
async function finishStep(P, step, bag) {
    let chk = null;
    try { chk = await P.evaluate(() => __G.check()); } catch (e) { step.problems.push('check: ' + e.message.split('\n')[0]); }
    const errs = P.errors.slice(P.errSeen);
    P.errSeen = P.errors.length;
    if (chk) {
        step.expect(errs.length === 0, 'page errors', errs.slice(0, 5));
        step.expect(chk.programs === chk.watermark, `programs ${chk.programs} == watermark ${chk.watermark}`);
        step.expect(chk.stalls === 0, `first-use stalls ${chk.stalls}`);
        step.expect(chk.rand.calls === (P.randSeen || 0), `Math.random calls while a V23 function ran: ${chk.rand.calls - (P.randSeen || 0)}`, chk.rand.sites);
        step.expect(chk.inBlock.calls === (P.blockSeen || 0), `Math.random calls made from a V2.3 block: ${chk.inBlock.calls - (P.blockSeen || 0)}`, chk.inBlock.sites);
        P.randSeen = chk.rand.calls; P.blockSeen = chk.inBlock.calls;
        // V2.3 (gate): the game stream as a whole, not only the draws a V23 function or a V2.3 block line makes: the step's
        // draws by site, and none on V2.2's shared audio buffer lines (the AUDIO block builds both quietly: its header)
        const bufN = Object.values(chk.buf).reduce((a, x) => a + x, 0);
        if (STACKS) step.expect(bufN === (P.bufSeen || 0), `game-stream draws filling soundFX's shared noise buffer or reverb IR: ${bufN - (P.bufSeen || 0)} (V2.3 builds both quietly when it makes the AudioContext)`, chk.buf);
        P.bufSeen = bufN;
        step.checks = { errors: errs.length, programs: chk.programs, watermark: chk.watermark, stalls: chk.stalls, v23Random: chk.rand.calls, blockRandom: chk.inBlock.calls, randomTotal: chk.total, frame: chk.frame,
            draws: step.total0 !== undefined ? chk.total - step.total0 : null, bufferDraws: chk.buf, sites: STACKS ? chk.sites : 'not recorded (--no-stacks)' };
    }
    step.ms = Date.now() - step.t0;
    if (chk && step.frame0 !== undefined) step.frames = chk.frame - step.frame0;
    const rec = { id: step.id, name: step.name, ok: step.problems.length === 0, problems: step.problems, ms: step.ms, frames: step.frames, checks: step.checks, evidence: step.evidence, firstEvents: step.firsts, shots: step.shots, shotPx: step.shotPx };
    bag.push(rec);
    if (!rec.ok) { report.ok = false; report.failures.push(`${step.pilot} ${step.input} step ${step.id} (${step.name}): ${step.problems.join('; ')}`); }
    say(`${rec.ok ? 'PASS' : 'FAIL'} ${step.pilot} ${step.input} ${step.id} ${step.name} (${(step.ms / 1000).toFixed(1)} s${step.frames !== undefined ? ', ' + step.frames + ' frames' : ''})${rec.ok ? '' : ': ' + step.problems.join('; ')}`);
    saveReport();
    return rec;
}

async function runStep(P, pilot, id, name, bag, fn) {
    const step = new Step(pilot, P.input, id, name);
    try { const st = await P.evaluate(() => __G.stepStart()); step.frame0 = st.frame; step.total0 = st.total; if (id === 1) P.total1 = st.total; } catch (e) {}
    try { await fn(step); } catch (e) { step.problems.push('exception: ' + String(e && e.stack || e).split('\n').slice(0, 3).join(' | ')); }
    return finishStep(P, step, bag);
}

// a first event's frame records (once the frames after it have run)
async function firstEvent(P, step, m, wait = 6) {
    try { await P.frames(wait); step.firsts.push(await P.evaluate((m) => __G.around(m, 8, 6), m)); } catch (e) { step.problems.push('first event ' + m.name + ': ' + e.message.split('\n')[0]); }
}
const mark = (P, name) => P.evaluate((n) => __G.mark(n), name);

// ---- CDP input with explicit event times (16 ms apart) ------------------------------------------------------------------
async function cdpMouseDrag(P, x0, y0, dx, dy, n) {
    let ts = Date.now() / 1000;
    const send = (o) => P.cdp.send('Input.dispatchMouseEvent', Object.assign({ timestamp: ts }, o));
    await send({ type: 'mouseMoved', x: x0, y: y0, buttons: 0 });
    ts += 0.016; await send({ type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= n; i++) { ts += 0.016; await send({ type: 'mouseMoved', x: x0 + dx * i, y: y0 + dy * i, button: 'left', buttons: 1 }); }
    ts += 0.016; await send({ type: 'mouseReleased', x: x0 + dx * n, y: y0 + dy * n, button: 'left', buttons: 0, clickCount: 1 });
}
async function cdpTouch(P, type, points, ts) { await P.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points, timestamp: ts }); }

// ---- the pad ---------------------------------------------------------------------------------------------------------
const GP = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
async function padPress(P, i) {
    await P.evaluate((i) => __tap(i), i);
    await P.until(() => !(window.__tapRelease && window.__tapRelease.length), null, 60000);
    await P.frames(1);
}

// ---- step 1: the main menu and Agent Select ----------------------------------------------------------------------------
async function step1(P, pilot, bag) {
    return runStep(P, pilot, 1, 'main menu showcase, Agent Select opened by ' + P.input, bag, async (s) => {
        // V2.2's start screen centres a 599 px column: at 480x270 and 640x360 PLAY lies above the view (V2.2 too), so
        // the start screen is shown at --menu-viewport (default 800x450), then the picker at the play viewport
        const fits = await P.evaluate(() => { const r = document.querySelector('#main-menu [data-act="play"]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
        s.ev('menuViewport', fits ? [VW, VH] : [MVW, MVH]);
        if (!fits) { await P.page.setViewportSize({ width: MVW, height: MVH }); await P.frames(3); }
        const m = await P.evaluate(() => {
            const st = V23.stage._state(), look = V23.core.resolve(game.activeAgent);
            return { open: mainMenu.open, kind: mainMenu.kind, active: st.active, ctx: st.ctx, fig: st.figAgent, parent: st.figParent, agent: game.activeAgent, showcase: mainMenu.showcase.visible,
                holder: st.holderVisible, rect: st.rect, renders: st.stats.renders, draws: st.stats.lastDraws, look: look ? { codename: look.codename, stub: !!look.stub } : null,
                tag: (document.getElementById('mm-agent-name') || {}).textContent || null, figureIn: mainMenu.figure.children.length };
        });
        s.ev('menu', m);
        s.expect(m.open && m.kind === 'start', 'the start screen is open', m);
        s.expect(m.active && m.ctx.menu, 'the stage is active for the menu', m.ctx);
        s.expect(m.fig === m.agent && m.parent === 'holder', `the showcase shows the active agent's own figure (${m.fig} for ${m.agent})`);
        s.expect(m.showcase && m.holder && m.figureIn === 1, 'mainMenu.showcase and the figure holder are shown');
        s.expect(m.rect && m.rect.ok && m.rect.w > 40 && m.rect.h > 40, 'the stage pass has its cell', m.rect);
        await P.frames(2);
        const r2 = await P.evaluate(() => { const st = V23.stage._state(); return { renders: st.stats.renders, draws: st.stats.lastDraws }; });
        s.expect(r2.renders > m.renders && r2.draws > 0, `the stage pass draws the figure in the menu (${r2.renders - m.renders} passes, ${r2.draws} draws)`);
        await P.shot(s, 'menu');
        // Agent Select by the input method
        const mk = await mark(P, 'agent select open');
        if (P.input === 'mouse') {
            const b = await P.evaluate(() => __G.box('#main-menu [data-act="play"]'));
            await P.page.mouse.click(b.x, b.y);
        } else if (P.input === 'touch') {
            const b = await P.evaluate(() => __G.box('#main-menu [data-act="play"]'));
            await P.page.touchscreen.tap(b.x, b.y);
        } else if (P.input === 'keyboard') {
            for (let i = 0; i < 14; i++) {
                const f = await P.evaluate(() => document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.act : null);
                if (f === 'play') break;
                await P.page.keyboard.press(i === 0 ? 'ArrowDown' : 'ArrowUp');
            }
            s.ev('focusBeforeEnter', await P.evaluate(() => document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.act : null));
            await P.page.keyboard.press('Enter');
        } else if (P.input === 'pad') {
            for (let i = 0; i < 14; i++) {
                const f = await P.evaluate(() => gamepadController.navFocus && gamepadController.navFocus.dataset ? gamepadController.navFocus.dataset.act : null);
                if (f === 'play') break;
                await padPress(P, i === 0 ? GP.A : GP.UP);
            }
            s.ev('padFocusBeforeA', await P.evaluate(() => gamepadController.navFocus && gamepadController.navFocus.dataset ? gamepadController.navFocus.dataset.act : null));
            await padPress(P, GP.A);
        }
        await P.until(() => game.agentPickerOpen, null, 60000).catch(() => {});
        if (!fits) { await P.page.setViewportSize({ width: VW, height: VH }); await P.frames(3); }
        const a = await P.evaluate(() => { const st = V23.stage._state(); return { picker: game.agentPickerOpen, selecting: !!mainMenu.selecting, cls: document.body.classList.contains('agent-select'), ctx: st.ctx, fig: st.figAgent, agent: game.activeAgent, sel: tacticalDirector.agentPickerSelectedId }; });
        s.ev('agentSelect', a);
        s.expect(a.picker && a.selecting && a.cls, 'Agent Select is open', a);
        s.expect(a.ctx.picker && a.fig === a.agent, 'the picker shows the active agent on the stage', a);
        await firstEvent(P, s, mk);
        await P.shot(s, 'agent-select');
    });
}

// ---- step 2: select, turn, zoom, reset, preview, lock in --------------------------------------------------------------
async function previewBy(P, s, pilot, slot, start, shotName) {
    await P.evaluate(([a, sl]) => __G.previewSpy(a, sl), [pilot, slot]);
    const mk = await mark(P, 'preview ' + slot);
    await start();
    // the input reached the stage: the preview starts (the stage then holds on its ticked clock)
    await P.until(() => __G.pvSpy.starts.length > 0, null, 30000).catch(() => {});
    const pk = await P.evaluate(() => __G.playPreview('peak'));
    if (shotName && pk.peak) { await P.frames(2); await P.shot(s, shotName); }
    const r = await P.evaluate(() => __G.playPreview('end'));
    const cap = slot === 'x' ? 2.8 : 2.4;
    const tag = `${slot.toUpperCase()} preview`;
    s.expect(r.started.length >= 1 && r.started[0][0] === slot && r.started[0][1] === true, `${tag}: started by the ${P.input}`, r.started);
    s.expect(r.slot === slot && r.fig === pilot, `${tag}: the pilot's ${slot} on the stage`, { slot: r.slot, fig: r.fig });
    s.expect(!r.want || r.recipe === r.want, `${tag}: the look's own recipe ${r.want}`, r.recipe);
    s.expect(r.dur >= 1.2 - 1e-9 && r.dur <= cap + 1e-9, `${tag}: duration ${r.dur} within 1.2-${cap} s`);
    s.expect(!!r.peak && r.peak.px >= 0.003, `${tag}: reaches its FX peak (stage pixels changed by the FX)`, r.peak ? (r.peak.px * 100).toFixed(2) + '%' : 'no peak');
    s.expect(r.peak && r.peak.draws > 0 && r.peak.draws <= 65 && r.peak.draws - r.peak.drawsOff <= 24, `${tag}: stage draws within design 15's 65 (24 FX)`, r.peak);
    s.expect(r.maxD >= 0.15, `${tag}: the gesture moves the figure (${(r.maxD || 0).toFixed(3)} rad)`);
    s.expect(r.endedOk && r.totalT <= r.dur + 1 / 30 && r.busyAfter === 0, `${tag}: ends within its duration and frees the pool`, { total: r.totalT, dur: r.dur, busy: r.busyAfter });
    const missed = r.calls.filter((m) => !(r.hits[m] > 0));
    s.expect(r.calls.length > 0 || !!r.note, `${tag}: a sound row (or a documented null)`);
    s.expect(missed.length === 0, `${tag}: its sound spy fires (${r.calls.join('+')})`, r.hits);
    s.expect(r.audio.some((x) => x[0] === pilot && x[1] === slot), `${tag}: V23.audio.preview(${pilot}, ${slot})`, r.audio);
    s.expect((r.nodes.osc || 0) + (r.nodes.noise || 0) > 0, `${tag}: Web Audio voices made (AudioContext spy)`, r.nodes);
    s.ev('preview.' + slot, { recipe: r.recipe, dur: r.dur, peakAt: r.peakAt, peakPx: r.peak ? +(r.peak.px * 100).toFixed(2) : null, draws: r.peak ? r.peak.draws : null, gesture: +(r.maxD || 0).toFixed(3),
        ended: +r.totalT.toFixed(3), sound: r.calls, hits: r.hits, nodes: r.nodes });
    s.firsts.push(await P.evaluate((m) => __G.around(m, 8, 6), mk));
}

async function step2(P, pilot, bag) {
    return runStep(P, pilot, 2, `select ${pilot} by ${P.input}: turn, zoom, reset, 4 previews, Lock In`, bag, async (s) => {
        const page = P.page;
        // sound: the mouse, the keys and the touches are user-activation gestures: the first of them (in step 1) made the
        // AudioContext and its shared buffers (V23.audio.prebuild, AUDIO's gesture listener). A pad press is no user
        // activation (and the gate's own evaluates give none: pageEval), so in the pad page nothing has made a context when
        // Agent Select opens and the pilot is highlighted (their intro previews play silent); before the four previews the
        // gate runs prebuild, as the player's first click, key or touch in the page would (V2.3 makes no context otherwise)
        const hl = await mark(P, 'highlight ' + pilot);
        // ---- highlight -------------------------------------------------------------------------------------------
        if (P.input === 'mouse' || P.input === 'touch') {
            const b = await P.evaluate((id) => __G.box(`.agent-picker-card[data-agent-id="${id}"]`), pilot);
            if (P.input === 'mouse') await page.mouse.click(b.x, b.y); else await page.touchscreen.tap(b.x, b.y);
        } else if (P.input === 'keyboard') {
            const g = await P.evaluate((id) => __G.grid(id), pilot);
            const cur = g.cur < 0 ? 0 : g.cur, rows = Math.floor(g.at / g.cols) - Math.floor(cur / g.cols), cols = (g.at % g.cols) - (cur % g.cols);
            const keys = [];
            for (let i = 0; i < Math.abs(rows); i++) keys.push(rows > 0 ? 'ArrowDown' : 'ArrowUp');
            for (let i = 0; i < Math.abs(cols); i++) keys.push(cols > 0 ? 'ArrowRight' : 'ArrowLeft');
            s.ev('arrows', keys);
            for (const k of keys) await page.keyboard.press(k);
        } else if (P.input === 'pad') {
            const path = [];
            for (let i = 0; i < 30; i++) {
                const f = await P.evaluate((id) => {
                    const nf = gamepadController.navFocus, t = document.querySelector(`.agent-picker-card[data-agent-id="${id}"]`), tr = t.getBoundingClientRect();
                    if (!nf || !nf.classList || !nf.classList.contains('agent-picker-card')) return { card: false };
                    const r = nf.getBoundingClientRect();
                    return { card: true, id: nf.getAttribute('data-agent-id'), dy: (tr.top + tr.height / 2) - (r.top + r.height / 2), dx: (tr.left + tr.width / 2) - (r.left + r.width / 2) };
                }, pilot);
                if (f.card && f.id === pilot) break;
                const b = !f.card ? GP.DOWN : Math.abs(f.dy) > 6 ? (f.dy > 0 ? GP.DOWN : GP.UP) : (f.dx > 0 ? GP.RIGHT : GP.LEFT);
                path.push(b === GP.DOWN ? 'down' : b === GP.UP ? 'up' : b === GP.RIGHT ? 'right' : 'left');
                await padPress(P, b);
            }
            s.ev('dpad', path);
        }
        await P.frames(1);
        const h = await P.evaluate(() => __G.pick());
        s.ev('highlight', { sel: h.sel, fig: h.fig, parent: h.parent, focus: h.focus });
        s.expect(h.sel === pilot && h.fig === pilot && h.parent === 'holder', `the ${P.input} highlights ${pilot} and the stage shows its own figure`, h);
        if (P.input === 'pad') s.expect(h.focus && h.focus.card && h.focus.id === pilot, 'the D-pad focus is on the card (focus highlights)', h.focus);
        await firstEvent(P, s, hl);
        // the intro plays out (its own clip), then the idle
        await P.evaluate(() => __G.ff(1.6));
        await P.frames(2);
        await P.shot(s, 'highlight');
        if (P.input === 'pad') {
            // V2.3 (gate): the pad gave the page no user activation, so no preview made a context (AUDIO's rule); then the
            // context and its buffers as the first gesture would make them
            const pa = await P.evaluate(() => {
                const r = { activation: navigator.userActivation.hasBeenActive, ctxBefore: !!soundFX.ctx, previews: V23.audio.state.stats.previews, total0: __G.total };
                V23.audio.prebuild();
                return Object.assign(r, { ctxAfter: !!soundFX.ctx, noise: !!soundFX._noiseBuffer, reverb: !!(soundFX._reverb && soundFX._reverb.conv), prebuilt: V23.audio.state.prebuilt, draws: __G.total - r.total0 });
            });
            s.ev('padAudio', pa);
            s.expect(pa.activation === false, 'the pad gave the page no user activation (navigator.userActivation.hasBeenActive false)', pa);
            s.expect(!pa.ctxBefore, 'no AudioContext from the pad: Agent Select and the highlight made none', pa);
            s.expect(pa.ctxAfter && pa.noise && pa.reverb && pa.prebuilt && pa.draws === 0, 'prebuild (the first gesture): the context, the noise buffer and the reverb, no game-stream draw', pa);
        }
        // ---- turn, zoom and reset ------------------------------------------------------------------------------------
        const view = {};
        const box = await P.evaluate(() => __G.box('#agent-stage'));
        if (P.input === 'mouse') {
            const y0 = (await P.evaluate(() => __G.pick())).yaw;
            await cdpMouseDrag(P, box.x - 30, box.y, 14, 1, 6);
            const a = await P.evaluate(() => __G.pick());
            view.drag = +(a.yaw - y0).toFixed(3); view.tilt = +a.tilt.toFixed(4); view.fling = +a.yawVel.toFixed(3);
            s.expect(a.yaw - y0 > 0.5, `a mouse drag turns the figure (${view.drag} rad)`);
            s.expect(a.yawVel > 0.5, `the fling's release velocity (${view.fling} rad/s)`);
            const b2 = await P.evaluate(() => __G.ff(0.1)), c2 = await P.evaluate(() => __G.ff(2.5));
            view.inertia = [+(b2.yaw - a.yaw).toFixed(3), +(c2.yaw - b2.yaw).toFixed(3), +c2.yawVel.toFixed(5)];
            s.expect(b2.yaw > a.yaw && Math.abs(c2.yawVel) < 1e-3, 'inertia carries the turn on after the release and dies away (exp(-6t))', view.inertia);
            await page.mouse.move(box.x, box.y);
            await page.mouse.wheel(0, -400);
            await P.frames(1);
            const z = await P.evaluate(() => __G.pick());
            view.zoom = +z.zoom.toFixed(3);
            s.expect(z.zoom > 1.05, `the wheel over the stage zooms in (${view.zoom})`);
            await page.mouse.dblclick(box.x, box.y);
            const r = await P.evaluate(() => __G.ff(0.3));
            view.reset = [+r.yaw.toFixed(6), +r.tilt.toFixed(6), r.resetting];
            s.expect(!r.resetting && Math.abs(r.yaw) < 1e-6 && Math.abs(r.tilt) < 1e-6, 'a double-click resets the view in 250 ms', view.reset);
        } else if (P.input === 'keyboard') {
            const y0 = (await P.evaluate(() => __G.pick())).yaw;
            for (let i = 0; i < 4; i++) { await page.keyboard.press('Shift+ArrowRight'); await P.evaluate(() => __G.ff(0.05)); }
            const a = await P.evaluate(() => __G.ff(0.1));
            view.shiftRight = +(a.yaw - y0).toFixed(3);
            s.expect(a.yaw > y0 + 0.05, `Shift+ArrowRight turns the figure (${view.shiftRight} rad)`);
            await page.keyboard.press('Shift+ArrowLeft');
            const b = await P.evaluate(() => __G.ff(0.2));
            view.shiftLeft = +(b.yaw - a.yaw).toFixed(3);
            s.expect(b.yaw < a.yaw, `Shift+ArrowLeft turns it back (${view.shiftLeft} rad)`);
            await page.keyboard.press('KeyR');
            const r = await P.evaluate(() => __G.ff(0.3));
            view.reset = [+r.yaw.toFixed(6), r.resetting];
            s.expect(!r.resetting && Math.abs(r.yaw) < 1e-6, 'R resets the view', view.reset);
        } else if (P.input === 'pad') {
            const y0 = (await P.evaluate(() => __G.pick())).yaw;
            await P.evaluate(() => { __pad.axes[2] = 0.9; });
            await P.frames(4);
            await P.evaluate(() => { __pad.axes[2] = 0; });
            await P.frames(2);
            const a = await P.evaluate(() => __G.pick());
            view.stick = +(a.yaw - y0).toFixed(3);
            s.expect(a.yaw > y0 + 0.05, `the right stick turns the figure (${view.stick} rad)`);
            await padPress(P, GP.R3);
            const r = await P.evaluate(() => __G.ff(0.3));
            view.reset = [+r.yaw.toFixed(6), r.resetting];
            s.expect(!r.resetting && Math.abs(r.yaw) < 1e-6, 'R3 resets the view', view.reset);
        } else if (P.input === 'touch') {
            const y0 = (await P.evaluate(() => __G.pick())).yaw;
            let ts = Date.now() / 1000;
            await cdpTouch(P, 'touchStart', [{ x: box.x + 30, y: box.y, id: 1 }], ts);
            for (let i = 1; i <= 6; i++) { ts += 0.016; await cdpTouch(P, 'touchMove', [{ x: box.x + 30 - i * 12, y: box.y, id: 1 }], ts); }
            ts += 0.016; await cdpTouch(P, 'touchEnd', [], ts);
            const a = await P.evaluate(() => __G.pick());
            view.drag = +(a.yaw - y0).toFixed(3);
            s.expect(Math.abs(a.yaw - y0) > 0.4, `a one-finger drag turns the figure (${view.drag} rad)`);
            s.expect(a.ptrs === 0, 'no pointer left dragging');
            await P.evaluate(() => __G.ff(2.5));
            ts = Date.now() / 1000;
            await cdpTouch(P, 'touchStart', [{ x: box.x - 12, y: box.y, id: 2 }], ts);
            ts += 0.016; await cdpTouch(P, 'touchStart', [{ x: box.x - 12, y: box.y, id: 2 }, { x: box.x + 12, y: box.y, id: 3 }], ts);
            for (let i = 1; i <= 5; i++) { ts += 0.016; await cdpTouch(P, 'touchMove', [{ x: box.x - 12 - i * 7, y: box.y, id: 2 }, { x: box.x + 12 + i * 7, y: box.y, id: 3 }], ts); }
            ts += 0.016; await cdpTouch(P, 'touchEnd', [{ x: box.x - 47, y: box.y, id: 2 }], ts);
            ts += 0.016; await cdpTouch(P, 'touchEnd', [], ts);
            const z = await P.evaluate(() => __G.pick());
            view.pinch = +z.zoom.toFixed(3);
            s.expect(z.zoom > 1.1, `a pinch zooms in (${view.pinch})`);
            s.expect(z.ptrs === 0, 'no pointer left after the pinch');
            // a double-tap resets (the stage's own pointer double-tap: two taps 120 ms apart by their event times)
            ts = Date.now() / 1000;
            await cdpTouch(P, 'touchStart', [{ x: box.x, y: box.y, id: 4 }], ts);
            ts += 0.04; await cdpTouch(P, 'touchEnd', [], ts);
            ts += 0.08; await cdpTouch(P, 'touchStart', [{ x: box.x + 1, y: box.y + 1, id: 5 }], ts);
            ts += 0.04; await cdpTouch(P, 'touchEnd', [], ts);
            const r = await P.evaluate(() => __G.ff(0.3));
            view.reset = [+r.yaw.toFixed(6), +r.zoom.toFixed(4), r.resetting];
            s.expect(!r.resetting && Math.abs(r.yaw) < 1e-6, 'a double-tap resets the view', view.reset);
        }
        s.ev('view', view);
        // ---- the four previews -----------------------------------------------------------------------------------------
        const kb = await P.evaluate(() => Object.assign({}, game.userSettings.keybinds));
        const rowBox = (slot) => P.evaluate((sl) => __G.box(`.v23-ability-row[data-slot="${sl}"]`), slot);
        for (const [i, slot] of ['c', 'q', 'e', 'x'].entries()) {
            const shot = slot === 'x' ? 'preview-x-peak' : null;
            let start;
            if (P.input === 'mouse') start = async () => { const b = await rowBox(slot); await page.mouse.click(b.x, b.y); };
            else if (P.input === 'touch') start = async () => { const b = await rowBox(slot); await page.touchscreen.tap(b.x, b.y); };
            else if (P.input === 'keyboard') start = async () => { await page.keyboard.press(kb['ability' + slot.toUpperCase()] || ('Key' + slot.toUpperCase())); };
            else start = async () => { await padPress(P, i === 0 ? GP.X : GP.RT); };
            await previewBy(P, s, pilot, slot, start, shot);
        }
        if (P.input === 'pad') {
            // LT steps back (x -> e)
            await previewBy(P, s, pilot, 'e', async () => { await padPress(P, GP.LT); }, null);
        }
        // ---- Lock In ---------------------------------------------------------------------------------------------------
        // V2.3 (gate): the game stream before the Lock In (the start screen and Agent Select: step 1 and this step up to
        // here) takes exactly V2.2's draws on the same screens (V2.2's baseline page, measured at the start of the run)
        const pre = await P.evaluate(() => ({ total: __G.total, activation: navigator.userActivation.hasBeenActive, sites: __G.topSites(8) }));
        P.preLock = pre.total - P.total1;
        s.ev('gameStreamBeforeLockIn', { fromStep1: P.preLock, step2: pre.total - s.total0, sites: pre.sites, activation: pre.activation, v22: V22B ? V22B.preLock : null });
        if (P.input === 'pad') s.expect(pre.activation === false, 'still no user activation in the pad page before the Lock In', pre);
        if (V22B && V22B.ok) s.expect(P.preLock === V22B.preLock, `the start screen and Agent Select take V2.2's game-stream draws (${P.preLock}, V2.2 ${V22B.preLock})`, pre.sites);
        await P.evaluate(() => __G.lockSpy());
        if (P.input === 'touch') {
            const l = await P.evaluate(() => { const el = document.getElementById('agent-picker-lock-btn'), cs = getComputedStyle(el), r = el.getBoundingClientRect(); return { touchUi: document.body.classList.contains('touch-ui'), pos: cs.position, h: r.height, w: r.width }; });
            s.ev('lockButton', l);
            s.expect(l.touchUi && l.pos === 'sticky' && l.h >= 44, 'a large sticky LOCK IN with the touch UI', l);
        }
        const lk = await mark(P, 'lock in');
        if (P.input === 'mouse') { const b = await P.evaluate(() => __G.box('#agent-picker-lock-btn')); await page.mouse.click(b.x, b.y); }
        else if (P.input === 'touch') { const b = await P.evaluate(() => __G.box('#agent-picker-lock-btn')); await page.touchscreen.tap(b.x, b.y); }
        else if (P.input === 'keyboard') await page.keyboard.press('Enter');
        else await padPress(P, GP.MENU);
        await P.until(() => !game.agentPickerOpen, null, 30000).catch(() => {});
        const L = await P.evaluate(() => __G.lockRead());
        s.ev('lockIn', L);
        s.expect(JSON.stringify(L.order) === JSON.stringify(['lockInPickerAgent:' + pilot, 'selectAgent:' + pilot, 'onAgentLocked', 'toggleAgentPicker:false']),
            "Lock In through V2.2's flow (lockInPickerAgent -> selectAgent -> onAgentLocked -> toggleAgentPicker(false))", L.order);
        s.expect(L.agent === pilot, `game.activeAgent is ${pilot} (${L.agent})`);
        s.expect(!L.picker && !L.menu && !L.selecting, 'the picker and the start screen closed: play starts', L);
        s.expect(!L.stage && !L.showcase, 'the stage closed with the lock (nothing drawn over play)', L);
        // (the helper plays one effect per call while gpVibration is on: as many effects as helper calls means no rumble
        // went to the pad's vibrationActuator any other way)
        if (P.input === 'pad') s.expect(L.rumbleCalls >= 1 && (!L.gpVibration || L.rumble === L.rumbleCalls), `Start locks in with rumble, only through gamepadController.rumble (${L.rumbleCalls} helper calls, ${L.rumble} effects)`, L);
        await firstEvent(P, s, lk);
        const r0 = await P.evaluate(() => V23.stage._state().stats.renders);
        await P.frames(3);
        const r1 = await P.evaluate(() => V23.stage._state().stats.renders);
        s.expect(r1 === r0, `no stage pass over play after the lock (${r1 - r0})`);
        await P.shot(s, 'locked-in-play');
    });
}

// ---- V2.2's baseline: the game stream on the start screen and in Agent Select -------------------------------------------
// V2.3 (gate): V2.2 booted in a page of its own (the same INIT, with V2.2's own shared-buffer lines), played with the
// mouse: the draws on the start screen, opening Agent Select, highlighting each pilot, then the Lock In and its first
// frames, by site. Every V2.3 page's draws before the Lock In must equal V2.2's (none: nothing on these screens draws).
// At the Lock In V2.2's first sound fills its reverb IR from Math.random (176,400 draws, all on _ensureReverb's line; the
// noise buffer is not filled there: the baseline measures it); a V2.3 page built both buffers quietly at the first
// gesture (the AUDIO block's prebuild, inside V23.core._quiet: its header), so after the Lock In the two builds' streams
// differ by that IR by design, and the gate checks instead that no V2.3 page ever fills a buffer from the game stream
// (finishStep)
async function v22Baseline(browser) {
    const B = { file: path.basename(V22_FILE), ok: false, highlight: {} };
    let P = null;
    try {
        P = await openGame(browser, 'mouse', { file: V22_FILE, ranges: [], buffers: bufferLines(fs.readFileSync(V22_FILE, 'utf8').split('\n')) });
        const tot = () => P.evaluate(() => __G.total);
        B.bootMs = P.bootMs; B.tier = P.info.tier;
        const t0 = (await P.evaluate(() => __G.stepStart())).total;
        B.boot = t0;
        // (at --menu-viewport throughout: V2.2's start screen and picker lay out for it; at 480x270 PLAY lies above the
        // view and V2.2's cards and LOCK IN take no click. These screens' draws do not depend on the size)
        await P.page.setViewportSize({ width: MVW, height: MVH });
        B.viewport = [MVW, MVH];
        await P.frames(20);
        const t1 = await tot();
        B.menu = t1 - t0;
        const pb = await P.evaluate(() => __G.box('#main-menu [data-act="play"]'));
        await P.page.mouse.click(pb.x, pb.y);
        await P.until(() => game.agentPickerOpen, null, 60000);
        await P.frames(10);
        let t = await tot();
        B.open = t - t1;
        for (const pilot of AGENTS) {
            const c = await P.evaluate((id) => __G.box(`.agent-picker-card[data-agent-id="${id}"]`), pilot);
            await P.page.mouse.click(c.x, c.y);
            await P.frames(10);
            const tn = await tot();
            B.highlight[pilot] = tn - t; t = tn;
        }
        B.selected = await P.evaluate(() => tacticalDirector.agentPickerSelectedId);
        B.preLock = t - t0;
        B.preLockSites = await P.evaluate(() => __G.topSites(8));
        await P.evaluate(() => __G.stepStart());
        const lb = await P.evaluate(() => __G.box('#agent-picker-lock-btn'));
        await P.page.mouse.click(lb.x, lb.y);
        await P.until(() => !game.agentPickerOpen, null, 60000);
        await P.frames(6);
        B.lock = (await tot()) - t;
        B.lockSites = await P.evaluate(() => __G.topSites(8));
        B.lockBuffers = await P.evaluate(() => Object.assign({}, __G.buf));
        B.agent = await P.evaluate(() => game.activeAgent);
        B.errors = P.errors.slice(0, 5);
        B.ok = B.errors.length === 0 && B.selected === AGENTS[AGENTS.length - 1] && B.agent === B.selected;
        if (!B.ok) B.error = 'the V2.2 flow did not complete (selected ' + B.selected + ', agent ' + B.agent + ', errors ' + B.errors.length + ')';
    } catch (e) { B.error = String(e && e.message || e).split('\n')[0]; }
    finally { if (P) await P.ctx.close().catch(() => {}); }
    return B;
}

// ---- main ----------------------------------------------------------------------------------------------------------
(async () => {
    const browser = await chromium.launch({ args: LAUNCH_ARGS });
    say(`V2.3 gate: ${path.basename(GAME)}, agents ${AGENTS.join(',')}, inputs ${INPUTS.join(',')}, ${VW}x${VH} @${DPR}x, content tier ${TIER}, out ${OUT}`);
    const tiers = report.tiers = { asked: TIER, resolved: {} };
    try {
        if (!NO_V22) {
            say('V2.2 baseline: booting');
            V22B = report.v22 = await v22Baseline(browser);
            if (!V22B.ok) { report.ok = false; report.failures.push('V2.2 baseline: ' + V22B.error); }
            say(`V2.2 baseline: ${V22B.ok ? 'ok' : 'FAILED: ' + V22B.error}; game-stream draws: boot ${V22B.boot}, start screen and Agent Select ${V22B.preLock}, Lock In ${V22B.lock} (buffers ${JSON.stringify(V22B.lockBuffers || {})})`);
        }
        for (const pilot of AGENTS) {
            const R = report.pilots[pilot] = { inputs: {}, combat: [] };
            let keep = null;
            for (const [k, input] of INPUTS.entries()) {
                const bag = R.inputs[input] = [];
                say(`${pilot}: ${input}: booting`);
                let P;
                try { P = await openGame(browser, input); } catch (e) { report.ok = false; report.failures.push(`${pilot} ${input}: boot failed: ${e.message.split('\n')[0]}`); say('boot failed', e.message); continue; }
                R.inputs[input + '.boot'] = { ms: P.bootMs, wrapped: P.wrapped, info: P.info };
                tiers.resolved[pilot + ' ' + input] = P.info.tier;
                say(`${pilot}: ${input}: booted in ${(P.bootMs / 1000).toFixed(1)} s (${P.wrapped} V23 functions wrapped, content tier ${P.info.tier}, pixel ratio ${P.info.pixelRatio})`);
                await step1(P, pilot, bag);
                await step2(P, pilot, bag);
                (report.random[pilot] = report.random[pilot] || {})[input] = { boot: P.info.total, beforeLockIn: P.preLock === undefined ? null : P.preLock };
                const last = k === INPUTS.length - 1;
                if (last && [3, 4, 5, 6, 7].some((n) => STEPS.has(n))) keep = P;
                else await P.ctx.close();
            }
            if (keep) {
                const P = keep;
                R.combatInput = P.input;
                if (typeof combat === 'function') await combat(P, pilot, R.combat);
                await P.ctx.close();
            }
            // V2.3 (gate): the same flow by every input takes the same game-stream draws before the Lock In
            const pre = Object.entries(report.random[pilot] || {}).map(([i, r]) => [i, r.beforeLockIn]);
            if (pre.length > 1 && new Set(pre.map((x) => x[1])).size !== 1) { report.ok = false; report.failures.push(`${pilot}: the inputs take different game-stream draws before the Lock In (${pre.map((x) => x.join(' ')).join(', ')})`); }
        }
    } finally {
        report.finished = new Date().toISOString();
        // one row per step run: pilot, input, step, pass, wall time, frames and the after-step checks
        report.summary = [];
        for (const [pilot, R] of Object.entries(report.pilots)) {
            const rows = [];
            for (const [input, bag] of Object.entries(R.inputs)) if (Array.isArray(bag)) for (const r of bag) rows.push([input, r]);
            for (const r of R.combat) rows.push([R.combatInput, r]);
            for (const [input, r] of rows) report.summary.push({ pilot, input, step: r.id, name: r.name, ok: r.ok, ms: r.ms, frames: r.frames, draws: r.checks ? r.checks.draws : null, checks: r.checks, shots: r.shots.length });
        }
        report.steps = { run: report.summary.length, passed: report.summary.filter((r) => r.ok).length };
        tiers.all = [...new Set(Object.values(tiers.resolved))];
        saveReport();
        await browser.close();
    }
    const tierTxt = `content tier ${(report.tiers.all || []).join('/') || '?'}${TIER === 'auto' ? ' (auto)' : ''}`;
    say(report.ok ? `GATE PASSED (${report.steps.passed}/${report.steps.run} steps, ${tierTxt})` : `GATE FAILED (${report.failures.length}; ${tierTxt}):\n  ` + report.failures.join('\n  '));
    say('report', REPORT);
    process.exit(report.ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

// ---- the combat steps (3-7) --------------------------------------------------------------------------------------------
const KIT = require(path.join(REPO, 'tests', 'hifi-kit.js'));
const ACCENT = { red: 0xff4655, yellow: 0xffd166, purple: 0xe879f9, cyan: 0x67e8f9 };
const hueOf = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (d <= 0) return -1; let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; return h < 0 ? h + 360 : h; };
const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
const hexHue = (h) => hueOf((h >> 16) & 255, (h >> 8) & 255, h & 255);

// In the page (installed when the combat starts): first person, casts, reloads, bots, the kill cam and the MVP card
const COMBAT = String.raw`
(function () {
    const G = window.__G;
    const lin = (hex) => new THREE.Color().setHex(hex).convertSRGBToLinear();
    const same = (c, hex) => { const l = lin(hex); return Math.abs(c.r - l.r) < 1e-4 && Math.abs(c.g - l.g) < 1e-4 && Math.abs(c.b - l.b) < 1e-4; };
    G.key = (code, type) => document.dispatchEvent(new KeyboardEvent(type || 'keydown', { code, key: code.replace(/^Key/, '').toLowerCase(), bubbles: true, cancelable: true }));
    G.tap = (code) => { G.key(code, 'keydown'); G.key(code, 'keyup'); };
    G.god = (on) => { if (G._god) { clearInterval(G._god); G._god = null; } if (on) G._god = setInterval(() => { if (game.health > 0) { game.health = 100; game.shield = 50; } }, 30); };
    G.freeze = (on) => { if (on) { if (!G._ue) { G._ue = window.updateEnemies; window.updateEnemies = () => {}; } } else if (G._ue) { window.updateEnemies = G._ue; G._ue = null; } };
    // ---- first person: the FP block's state against the look (tests/fp-identity.test.js's checks for one agent) ------
    G.fpCheck = function (id) {
        const look = V23.core.resolve(id), res = V23.parts.fpArms(look), P = look.palette, st = V23.fp.state, probs = [];
        const slotHex = (s) => (P[s] || (s === 'visor' ? P.glow : null) || P.base).c;
        if (!st.applied || st.agent !== id) probs.push('V23.fp follows ' + st.agent + ' (applied ' + st.applied + ')');
        const models = st.models, arms = [];
        for (const m of models) {
            const arm = m.arm;
            if (!arm || !arm.userData.isAgentArm || !arm.visible) { probs.push(m.slot + ': no visible arm'); continue; }
            if (m.armIndex !== m.handsIndex + 1) probs.push(m.slot + ': arm at ' + m.armIndex + ', hands at ' + m.handsIndex);
            const [sl, dt] = arm.children;
            if (sl.geometry !== res.sleeve || dt.geometry !== res.detail) probs.push(m.slot + ": not the agent's fpArms pair");
            for (const [mesh, slots] of [[sl, res.slots.sleeve], [dt, res.slots.detail]]) for (const gr of mesh.geometry.groups) {
                const mat = mesh.material[gr.materialIndex], s = slots[gr.materialIndex] || slots[0];
                if (!same(mat.color, slotHex(s))) probs.push(m.slot + ': group ' + gr.materialIndex + ' is not palette.' + s);
            }
            arms.push(m.slot);
        }
        const fp = look.fp, G2 = look.gloves;
        const gloveHex = G2.type === 'bare' ? P.skin.c : slotHex(fp.glove);
        const two = G2.type !== 'bare' && (G2.tips === 'skin' || G2.type === 'fingerless' || G2.type === 'wrap') && P.skin.c !== gloveHex;
        let gloveOk = st.two === two;
        for (const m of models) {
            const h = game.weapons[m.slot].model.children[m.handsIndex], mats = Array.isArray(h.material) ? h.material : [h.material];
            if (two !== Array.isArray(h.material) || !same(mats[0].color, gloveHex) || (two && !same(mats[1].color, P.skin.c))) gloveOk = false;
        }
        if (!gloveOk) probs.push('gloves ' + G2.type + ' (two materials ' + two + ', FP ' + st.two + ')');
        if (res.wrist !== fp.wrist) probs.push('wrist module ' + res.wrist + ', the look names ' + fp.wrist);
        if (res.slots.sleeve[0] !== fp.sleeve) probs.push('sleeve slot ' + res.slots.sleeve[0] + ', the look names ' + fp.sleeve);
        const A = V23.fp._arm(id), castOk = !!A && castFX.sleeve.geometry === A.cf.L && castFX.hand.material === st.handArr && same(st.handArr[0].color, gloveHex);
        if (!castOk) probs.push("castFX's hand and sleeve are not the agent's");
        return { probs, arms, glove: G2.type, tips: G2.tips, two, wrist: res.wrist, wristN: G2.wrist && G2.wrist.n, sleeve: res.slots.sleeve.join('+'), detail: res.slots.detail.join('+'), overlay: res.overlay || null,
            draws: res.draws, gloveHex: '#' + gloveHex.toString(16).padStart(6, '0') };
    };
    // ---- a cast by its bound key, stepped on a 16 ms clock (castFX and vmAnim read the real clock) ------------------
    G.castBegin = function (slot, holdP) {
        const agent = game.activeAgent, look = V23.core.resolve(agent), kb = game.userSettings.keybinds || {};
        const code = kb['ability' + slot.toUpperCase()] || ('Key' + slot.toUpperCase());
        if (castFX.active) { castFX.active = null; castFX.hide(); }
        game.userSettings.infiniteAbilities = false;
        const out = { slot, code, agent, want: look.gestures[slot], kind: null, gesture: null, pr: null, releasedAt: null, motifAtCast: 0, motif: [], motifNodes: [], own: 0, ownRow: null, castCalls: [], charge: null, ult: null };
        if (slot === 'x') {
            // U: the game's own grant (agentSystem.grantFullUltimate)
            game.ultActiveUntil = 0; game.ultAgent = null; game.ultChargesLeft = 0;
            G.tap('KeyU');
            out.ultFull = game.ultPoints === game.maxUltPoints;
        } else {
            const st = agentSystem.stateByAgent[agent][slot];
            st.charges = st.maxCharges;
            out.charges0 = st.charges;
            // Reyna's Devour (q) and Dismiss (e) consume a soul orb in range (none: no effect, the charge refunded); one is
            // dropped 1.5 m from you first, as tests/hifi-kit.js's RECIPES orb does (the spawn only, not a kill's other rewards)
            if (agent === 'reyna' && (slot === 'q' || slot === 'e')) {
                const p = characterController.position;
                agentSystem.spawnSoulOrb(new THREE.Vector3(p.x + 1.5, p.y, p.z), gameNow());
                out.orb = !!agentSystem.findNearestSoulOrb(AGENT_TUNING.reyna.q.orbRangeM);
            }
        }
        // spies: castAbility, the ability's own soundFX method, the motif (with the nodes it makes), the sting, ultCue
        const restore = G._castRestore = [];
        const spy = (o, k, fn) => { const f = o[k]; o[k] = function () { const r0 = fn(arguments, true); const r = f.apply(this, arguments); fn(arguments, false, r0); return r; }; restore.push(() => { o[k] = f; }); };
        spy(agentSystem, 'castAbility', (a, pre) => { if (pre) out.castCalls.push(a[0]); });
        const row = look.previews[slot] && look.previews[slot].sound && look.previews[slot].sound.calls[0] ? look.previews[slot].sound.calls[0][0] : null;
        out.ownRow = row;
        if (row && typeof soundFX[row] === 'function') spy(soundFX, row, (a, pre) => { if (pre) out.own++; });
        spy(V23.audio, 'motif', (a, pre, n0) => {
            if (pre) return G.nodes.length;
            const cur = V23.fp.state.cur;
            out.motif.push({ agent: a[0], slot: a[1], p: cur ? cur.releasedAt : null, pr: cur ? cur.pr : null, nodes: G.nodes.slice(n0).map((r) => ({ k: r.kind, type: r.n.type || null, f: r.f })) });
        });
        out.stings = [];
        spy(V23.audio, 'ultSting', (a, pre, n0) => { if (pre) return G.nodes.length; const m = G.nodes.slice(n0); out.stings.push({ agent: a[0], oscs: m.filter((r) => r.kind === 'osc').length, noise: m.filter((r) => r.kind === 'noise').length }); });
        G.nodes.length = 0; G.nodeRec = true;
        G.sig0 = G.sig();
        const t0 = performance.now(), m0 = V23.audio.state.stats.motifs;
        G.tap(code);
        out.motifAtCast = V23.audio.state.stats.motifs - m0;
        out.kind = castFX.active ? castFX.active.kind : null;
        const cur0 = V23.fp.state.cur;
        out.gesture = cur0 ? cur0.name : null;
        out.pr = cur0 ? cur0.pr : null;
        out.changed = G.diffSig(G.sig0, G.sig());
        if (slot === 'x') {
            const el = document.getElementById('ult-cue');
            out.ult = { agent: game.ultAgent, until: game.ultActiveUntil, cue: !!(el && el.classList.contains('v23-on')), color: el ? el.style.getPropertyValue('--v23-ult') : null,
                comp: el ? el.classList.contains('v23-comp') : null, rf: el ? el.classList.contains('v23-rf') : null, pe: el ? getComputedStyle(el).pointerEvents : null };
            const tr = V23.audio.state.trace.filter((e) => e.ev === 'ult' && e.agent === agent);
            out.stingVoices = tr.length ? tr[tr.length - 1].voices.length : 0;
        } else {
            const st = agentSystem.stateByAgent[agent][slot];
            out.charge = st.charges === out.charges0 - 1;
        }
        // the 16 ms clock: vmAnim.begin / end (castFX.apply, V23.fp.pose, the release key's motif) until p holdP
        const real = performance.now.bind(performance), model = game.weapons[game.activeWeapon].model;
        let fake = t0, steps = 0, fxSeen = false;
        performance.now = () => fake;
        try {
            while (steps < 400 && castFX.active) {
                fake += 16; vmAnim.begin(model); vmAnim.end(model, fake); steps++;
                const a = castFX.active;
                if (!a) break;
                if (castFX.group.visible && (castFX.core.visible || castFX.halo.visible)) fxSeen = true;
                const p = (fake - a.start) / a.dur;
                const cur = V23.fp.state.cur;
                if (cur && cur.released && out.releasedAt === null) out.releasedAt = cur.releasedAt;
                if (p >= holdP && (slot === 'x' || out.releasedAt !== null)) break;
            }
        } finally { performance.now = real; }
        out.steps = steps; out.fxSeen = fxSeen;
        // held at holdP for the rendered frames (a screenshot): the clip stretched around its progress, as the weapon tests do
        const a = castFX.active;
        if (a) { const p = (fake - a.start) / a.dur; out.heldAt = +p.toFixed(3); G._castHold = { dur: a.dur, p }; a.dur = 1e8; a.start = real() - p * 1e8; }
        out.handVisible = castFX.group.visible; out.hand2 = !!(V23.fp.state.hand2 && V23.fp.state.hand2.visible);
        G.castOut = out;
        return out;
    };
    G.castEnd = function () {
        const out = G.castOut, a = castFX.active, model = game.weapons[game.activeWeapon].model;
        const real = performance.now.bind(performance);
        let fake = real();
        if (a && G._castHold) { a.dur = G._castHold.dur; a.start = fake - G._castHold.p * a.dur; }
        performance.now = () => fake;
        let steps = 0;
        try { while (steps < 400 && castFX.active) { fake += 16; vmAnim.begin(model); vmAnim.end(model, fake); steps++; } } finally { performance.now = real; }
        out.endSteps = steps; out.ended = !castFX.active;
        G.nodeRec = false;
        while (G._castRestore && G._castRestore.length) G._castRestore.pop()();
        if (out.slot === 'x') {
            const el = document.getElementById('ult-cue');
            if (el) for (const an of el.getAnimations()) an.play();
        }
        game.userSettings.infiniteAbilities = false;
        return out;
    };
    // the #ult-cue vignette held at 250 ms of its 700 ms (for a screenshot), then released by castEnd
    G.holdCue = function () { const el = document.getElementById('ult-cue'); if (!el) return 0; const an = el.getAnimations(); for (const x of an) { x.pause(); x.currentTime = 250; } return an.length; };
    // ---- the cast's own tick, identity on against off (tests/agent-casts.test.js) ---------------------------------------
    G.sig = () => {
        const o = {}, A = agentSystem;
        for (const k of Object.keys(A)) {
            const v = A[k];
            if (Array.isArray(v)) { let n = 0; for (const it of v) if (it && typeof it === 'object' && (it.inUse === true || it.active === true)) n++; o['N.' + k] = n; }
            else if (v && typeof v === 'object' && !v.isObject3D && ('inUse' in v || 'active' in v)) o['A.' + k] = !!(v.inUse || v.active);
            else if (typeof v === 'number' || typeof v === 'boolean') o['A.' + k] = v;
        }
        const cc = characterController;
        o.ultAgent = game.ultAgent; o.ultUntil = game.ultActiveUntil; o.ultCharges = game.ultChargesLeft;
        o.you = [cc.position.x, cc.position.y, cc.position.z].map((x) => x.toFixed(4)).join(',');
        o.vel = cc.velocity ? [cc.velocity.x, cc.velocity.y, cc.velocity.z].map((x) => x.toFixed(4)).join(',') : '';
        o.health = game.health; o.shield = game.shield;
        return o;
    };
    G.diffSig = (a, b) => Object.keys(b).filter((k) => a[k] !== b[k]);
    G.identity = (on) => { game.userSettings.agentIdentity = on ? 'on' : 'off'; V23.core.applySettings(game.userSettings, 'agentIdentity'); };
    G.clearItems = () => {
        game.ultActiveUntil = 0; game.ultAgent = null; game.ultChargesLeft = 0;
        const end = (it) => { if (!it || typeof it !== 'object' || it.isObject3D) return; if ('expireAt' in it) it.expireAt = 1; if ('endTime' in it) it.endTime = 1; if ('executeAt' in it) it.executeAt = 1; };
        const A = agentSystem;
        for (const k of Object.keys(A)) {
            const v = A[k];
            if (Array.isArray(v)) { for (const it of v) if (it && typeof it === 'object' && ('inUse' in it || 'active' in it)) end(it); }
            else if (v && typeof v === 'object' && ('inUse' in v || 'active' in v)) end(v);
        }
        for (const p of A.projectiles) if (p.inUse) { p.inUse = false; p.mesh.visible = false; }
        for (const k of ['neonHighGearUntil', 'isoDoubleTapUntil', 'clovePickMeUpUntil', 'waylayLightspeedUntil', 'miksHarmonizeUntil', 'reynaDismissUntil', 'brimStimUntil']) if (typeof A[k] === 'number') A[k] = 0;
        if (castFX.active) { castFX.active = null; castFX.hide(); }
    };
    G.castOnce = (agent, slot, r, on, SPOT) => {
        G.identity(on);
        game.userSettings.infiniteAbilities = false;
        game.userSettings.infiniteUlt = false;
        game.ultActiveUntil = 0; game.ultAgent = null; game.ultChargesLeft = 0;
        if (castFX.active) { castFX.active = null; castFX.hide(); }
        const at = r.at || SPOT, aim = r.aim || [-0.3, 0], cc = characterController;
        cc.position.set(at[0], at[1], at[2]); cc.prevSimPosition.copy(cc.position); if (cc.velocity) cc.velocity.set(0, 0, 0);
        camera.position.copy(cc.position);
        camera.rotation.set(aim[0], aim[1], 0, 'YXZ');
        if (cc.targetRotation) cc.targetRotation.y = aim[1];
        game.health = 100; game.shield = 50;
        if (r.target) {
            const e = G._tgt && G._tgt.isActive && !G._tgt.hit ? G._tgt : enemyObjects.find((x) => x.isActive && !x.hit);
            if (e) { G._tgt = e; e.mesh.position.set(r.target[0], 0, r.target[1]); e.poseDirty = true; e.health = Math.max(e.health, 1e6); syncEnemyBroadphase(e); }
        }
        // the recipe's soul orb (tests/hifi-kit.js RECIPES orb: Reyna's Devour and Dismiss need one in range)
        if (r.orb) agentSystem.spawnSoulOrb(new THREE.Vector3(r.orb[0], 0, r.orb[1]), gameNow());
        const st = slot === 'x' ? null : agentSystem.stateByAgent[agent][slot];
        if (st) st.charges = st.maxCharges;
        if (slot === 'x') game.ultPoints = game.maxUltPoints;
        // the same set-up on both passes: the HUD's 60 ms sync throttle (agentSystem.lastHudSyncAt) is otherwise left on
        // whatever phase the frames before the pass happened to end on, so a cast's syncHud(now) read as 'unchanged' on one
        // pass and 'delta' on the other. A stale stamp makes every syncHud the cast runs show, on and off alike.
        agentSystem.lastHudSyncAt = gameNow() - 1000;
        const before = G.sig(), real = Math.random;
        let draws = 0;
        Math.random = function () { draws++; return real.apply(this, arguments); };
        try { agentSystem.castAbility(slot); if (slot === 'x' && r.xFire) agentSystem.castAbility('x'); } finally { Math.random = real; }
        const after = G.sig(), cur = V23.fp.state.cur;
        const out = { charge: slot === 'x' ? (game.ultPoints === 0 && game.ultAgent === agent) : (st ? st.charges === st.maxCharges - 1 : false), changed: G.diffSig(before, after), before, after, now: gameNow(), draws,
            kind: castFX.active ? castFX.active.kind : null, gesture: cur ? cur.name : null };
        return out;
    };
    // ---- a reload by the bound key, stepped at 16 ms (tests/weapon-anims.test.js's __vm walk) ---------------------------
    G.vmWalk = (t0, t1, sample) => { for (let t = t0; t <= t1; t += 16) { applyWeaponBobbing(t, false); if (V23.vm) V23.vm.step(0.016, t); if (sample) sample(t); } };
    G.rest = () => { const L = vmAnim.last, B = enhancedAnim.on ? eaFP.breath : { py: 0, rx: 0 }; return Math.abs(L.px) + Math.abs(L.py - B.py) + Math.abs(L.pz) + Math.abs(L.rx - B.rx) + Math.abs(L.ry) + Math.abs(L.rz); };
    G.reloadBegin = function (gun, ammo, holdP) {
        const slot = GUN_DEFS[gun].slot;
        game.userSettings.weaponAnims = 'v23'; game.userSettings.infiniteAmmo = false;
        const w = game.weapons[slot];
        const out = { gun, slot, ammo, kind: null, empty: null, dur: null, phases: '', off: false, spare: false, magHid: false, hand: false, drops: 0, held: null };
        w.ammo = ammo; game.reloading = false;
        const R = V23.vm.state.slots[slot], drops0 = V23.vm.state.stats.drops, alive0 = V23.vm.state.alive;
        const kb = game.userSettings.keybinds || {};
        G.tap(kb.reload || 'KeyR');
        const c = vmAnim.clip;
        out.kind = c && c.kind; out.empty = c && c.empty; out.dur = c && c.dur; out.reloading = game.reloading;
        if (!c) return out;
        let T = performance.now(), last = '';
        c.start = T;
        const sample = () => {
            const ph = V23.vm.state.clip ? V23.vm.state.phase : '-';
            if (ph !== last) { out.phases += ph; last = ph; }
            if (V23.vm.state.handOn && castFX.group.visible) out.hand = true;
            if (R && R.spare.visible) out.spare = true;
            if (V23.vm.state.offModel === w.model) out.off = true;
            if (R && R.mag && !R.mag.visible) out.magHid = true;
        };
        const tHold = T + holdP * c.dur;
        G.vmWalk(T, tHold, sample);
        out.drops = V23.vm.state.stats.drops - drops0;
        // held at holdP for the rendered frames
        G._rl = { c, w, R, dur: c.dur, p: holdP, out, drops0, alive0, sample };
        c.dur = 1e8; c.start = performance.now() - holdP * 1e8;
        out.held = { p: holdP, off: V23.vm.state.offModel === w.model, spare: !!(R && R.spare.visible), alive: V23.vm.state.alive };
        return out;
    };
    G.reloadEnd = function () {
        const X = G._rl, c = X.c, out = X.out, w = X.w, R = X.R;
        let T = performance.now();
        c.dur = X.dur; c.start = T - X.p * X.dur;
        G.vmWalk(T, T + (1 - X.p) * X.dur + 200, X.sample);
        T += (1 - X.p) * X.dur + 216;
        G.vmWalk(T, T + 1600); T += 1616;   // settle
        out.drops = V23.vm.state.stats.drops - X.drops0;
        out.alive = V23.vm.state.alive;
        out.rest = G.rest();
        out.clipAfter = vmAnim.clip ? vmAnim.clip.kind : null;
        out.mag = R && R.mag ? R.mag.position.distanceTo(R.restP) + (R.mag.visible ? 0 : 1) + R.mag.quaternion.angleTo(R.restQ) + (R.mag.matrixAutoUpdate === R.mau ? 0 : 1) : 0;
        out.magRestY = w.magazine && w.magRestY !== undefined ? Math.abs(w.magazine.position.y - w.magRestY) : 0;
        out.slide = w.slide && w.slideRestZ !== undefined ? Math.abs(w.slide.position.z - w.slideRestZ) : 0;
        out.after = { off: V23.vm.state.offModel, hand: castFX.group.visible, spare: R ? R.spare.visible : false };
        return out;
    };
    // V2.3 (gate, review round 2): what a held reload capture shows, read from the frame it holds: the reload hand
    // (castFX.group) and the magazine in it (the slot's spare, shown while the clip's holder phase is 'H'; the tactical's
    // own magazine is the spare from 0.18), each projected through the viewmodel camera as last drawn (in the frame: x and
    // y within -1..1, in front of the camera)
    G.vmSeen = function (slot) {
        const R = V23.vm.state.slots[slot], v = new THREE.Vector3();
        const at = (o) => {
            if (!o || !o.visible) return null;
            for (let p = o.parent; p; p = p.parent) if (!p.visible) return null;
            v.setFromMatrixPosition(o.matrixWorld).project(viewmodelCamera);
            return [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)];
        };
        const inF = (q) => !!q && Math.abs(q[0]) <= 1 && Math.abs(q[1]) <= 1 && q[2] < 1;
        const hand = at(castFX.group), spare = at(R && R.spare);
        return { phase: V23.vm.state.phase, hand, spare, handIn: inF(hand), magIn: inF(spare) };
    };
    // V2.3 (gate, review round 2): the drop view (tests/tools/vm-shots.js's drop): a step of 0.7 m back from where you
    // stand and the view tipped down 0.95 rad, at the floor where the empty reload's magazine fell (about 0.4 m in front of
    // the feet); on false, the place and the pitch put back
    G.dropView = function (on) {
        const cc = characterController;
        if (on) {
            const yaw = camera.rotation.y;
            G._dv = { x: cc.position.x, y: cc.position.y, z: cc.position.z, rx: camera.rotation.x };
            cc.position.x += Math.sin(yaw) * 0.7; cc.position.z += Math.cos(yaw) * 0.7;
            cc.prevSimPosition.copy(cc.position); camera.position.copy(cc.position);
            camera.rotation.x = -0.95;
        } else if (G._dv) {
            const d = G._dv;
            cc.position.set(d.x, d.y, d.z); cc.prevSimPosition.copy(cc.position); camera.position.copy(cc.position);
            camera.rotation.x = d.rx;
            G._dv = null;
        }
        camera.updateMatrixWorld();
        return true;
    };
    // V2.3 (gate, review round 2): the magFX magazines of a class as last drawn, projected through the game camera (in the
    // frame: x and y within -0.95..0.95, in front of the camera)
    G.dropSeen = function (cls) {
        const M = V23.vm.state.meshes, mesh = M && M[cls], out = { cls, count: mesh ? mesh.count : 0, visible: !!(mesh && mesh.visible), at: [], inFrame: false };
        if (!mesh) return out;
        const m = new THREE.Matrix4(), v = new THREE.Vector3();
        for (let i = 0; i < mesh.count; i++) {
            mesh.getMatrixAt(i, m);
            v.setFromMatrixPosition(m).applyMatrix4(mesh.matrixWorld).project(camera);
            out.at.push([+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]);
        }
        const q = out.visible ? out.at.find((q) => Math.abs(q[0]) <= 0.95 && Math.abs(q[1]) <= 0.95 && q[2] < 1) : null;
        out.inFrame = !!q;
        // a 16:9 window a quarter of the view wide, centred on it (clamped to the view), for the '-focus' crop
        if (q) {
            const w = Math.round(innerWidth / 4), h = Math.round(w * 9 / 16), cx = (q[0] + 1) / 2 * innerWidth, cy = (1 - q[1]) / 2 * innerHeight;
            out.focus = { x: Math.round(Math.min(Math.max(0, cx - w / 2), innerWidth - w)), y: Math.round(Math.min(Math.max(0, cy - h / 2), innerHeight - h)), width: w, height: h };
        }
        return out;
    };
    // V2.3 (gate, review round 2): the bots' box on screen (the view's CSS px) through cam as last drawn, for a crop: each
    // bot's feet, waist and head points 0.45 m either side across the view, padded by a fifth and clamped to the view;
    // null when no point is in front of the camera or the box is under 8 px
    G.botBox = function (bots, cam) {
        const v = new THREE.Vector3(), r = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
        r.y = 0;
        if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
        r.normalize();
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const e of bots) {
            const m = e.mesh, sy = m.scale ? m.scale.y : 1;
            for (const hgt of [0, 1, 2]) for (const k of [-0.45, 0.45]) {
                v.set(m.position.x + r.x * k, m.position.y + hgt * sy, m.position.z + r.z * k).project(cam);
                if (!(v.z > -1 && v.z < 1)) continue;
                const x = (v.x + 1) / 2 * innerWidth, y = (1 - v.y) / 2 * innerHeight;
                x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
            }
        }
        if (!(x1 > x0 && y1 > y0)) return null;
        const w = x1 - x0, h = y1 - y0;
        x0 = Math.max(0, Math.floor(x0 - w * 0.2)); x1 = Math.min(innerWidth, Math.ceil(x1 + w * 0.2));
        y0 = Math.max(0, Math.floor(y0 - h * 0.2)); y1 = Math.min(innerHeight, Math.ceil(y1 + h * 0.2));
        return x1 - x0 >= 8 && y1 - y0 >= 8 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
    };
    // V2.3 (gate, review round 2): you d m in front of a bot, the bot turned toward the map's start (the line you came
    // along), the view on its chest
    G.meetBot = function (e, d) {
        const cc = characterController, L = mapLayout(), m = e.mesh;
        const ry = Math.atan2(L.start.x - m.position.x, L.start.z - m.position.z);
        m.rotation.set(0, ry, 0); e.poseDirty = true;
        cc.position.set(m.position.x + Math.sin(ry) * d, cc.standHeight, m.position.z + Math.cos(ry) * d);
        cc.prevSimPosition.copy(cc.position); if (cc.velocity) cc.velocity.set(0, 0, 0);
        camera.position.copy(cc.position);
        return G.face(m.position.x, m.position.z, -Math.atan2(cc.position.y - (m.position.y + 1.05), d));
    };
    // V2.3 (gate, review round 2): the game camera d m in front of a bot (along its facing, mesh.rotation.y), at chest
    // height, looking at it (fov 50): the evidence view of the kill cam's held frame (replayDirector restores the camera at
    // endFrame)
    G.frontOf = function (e, d) {
        const m = e.mesh, ry = m.rotation.y;
        camera.position.set(m.position.x + Math.sin(ry) * d, m.position.y + 1.45, m.position.z + Math.cos(ry) * d);
        camera.lookAt(m.position.x, m.position.y + 1.05, m.position.z);
        camera.fov = 50;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
    };
    // ---- bots ---------------------------------------------------------------------------------------------------------
    G.live = () => enemyObjects.filter((x) => x.isActive && !x.hit);
    // a bot of archetype arch shown as agent: the real assign first (V23.bots.assign, run by activateEnemy: each free slot
    // in turn, the given one first, respawned up to 6 lives; outside a match a slot's pool index moves by 3 a life, so a
    // slot reaches only some of a 6- or 9-agent pool), else the two fields assign writes (agentId, lookIdx) set on the
    // given slot as the replay tests do (assign's rule skips the player's own agent and an agent a live bot of the
    // archetype already shows, design 9.1)
    G.variant = function (e0, arch, agent, x, z, busy) {
        const tries = [], drop = (x) => { x.isActive = false; x.hit = true; x.renderActive = false; x.mesh.visible = false; if (x.broadKeys) actorBroadphase.remove(x); };
        let how = 'forced', e = e0;
        const cands = [e0].concat(enemyObjects.filter((x) => x !== e0 && !(busy || []).includes(x) && !(x.isActive && !x.hit)));
        for (const c of cands) {
            for (let i = 0; i < 6; i++) { activateEnemy(c, x, 0, z, arch); tries.push(c.slot + ':' + c.agentId); if (c.agentId === agent) break; }
            if (c.agentId === agent) { how = 'assign'; e = c; break; }
            if (c !== e0) drop(c);
        }
        // (the given slot, left showing another agent at this spot when a later slot took the agent, is put away too)
        if (how === 'assign' && e !== e0) drop(e0);
        if (how === 'forced') { activateEnemy(e0, x, 0, z, arch); e0.agentId = agent; e0.lookIdx = AGENT_ORDER.indexOf(agent); e = e0; }
        e.colorDirty = true; e.poseDirty = true;
        e.health = Math.max(e.health, 1e6);
        const p = characterController.position;
        e.mesh.rotation.set(0, Math.atan2(p.x - x, p.z - z), 0);
        syncEnemyBroadphase(e);
        const look = V23.core.resolve(agent);
        G.lastVariant = e;
        return { slot: e.slot, arch: e.archetype, agent: e.agentId, lookIdx: e.lookIdx, how, tries, pool: look.bot.pool, inPool: (typeof BOT_POOLS !== 'undefined' && BOT_POOLS[arch]) ? BOT_POOLS[arch].indexOf(agent) >= 0 : null,
            playerAgent: game.activeAgent };
    };
    G.kitOf = function (e) {
        const pg = e.page, k = pg ? pg.members.indexOf(e) : -1, kit = pg && pg.kit, A = kit && kit.geometry.attributes.instanceKit;
        return { page: !!pg, k, kit: !!kit, visible: !!(kit && kit.visible), count: kit ? kit.count : 0, mask: A && k >= 0 ? A.getX(k) : null, primary: A && k >= 0 ? A.getY(k) : null, trim: A && k >= 0 ? A.getZ(k) : null,
            flags: A && k >= 0 ? A.getW(k) : null, want: V23.bots._kitMask(e.agentId, V23.bots._state.tier), identity: enemyAnimUniforms.uIdentity ? enemyAnimUniforms.uIdentity.value : null };
    };
    // the rim's own pixels for this highlight colour (tests/bot-identity.test.js's crops): the bots' pages alone over black
    // (the rest of the scene hidden and scene.background set aside for the read: r128 clears to a colour background on
    // every render, so without that the 'black' clear was the background's colour and bot counted the whole buffer),
    // drawn with uRimBase on and off through the game camera; a pixel where the rim pushes a channel to the top is left
    // out (its difference would lose that channel's share of the hue). bot: the pixels the bots cover (not black)
    G.rimPixels = function (bots) {
        const gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, px = new Uint8Array(W * H * 4);
        const keep = new Set();
        for (const e of bots) if (e.page) for (const m of e.page.meshes) keep.add(m);
        const shot = () => {
            const hidden = [], bg = scene.background;
            for (const o of scene.children) if (!keep.has(o) && !o.isLight && o.visible) { hidden.push(o); o.visible = false; }
            for (const f of enemyFlashLights) f.object.visible = false;
            scene.background = null;   // V2.3 (gate): a black clear (V2.2's ultraFX sets the background aside the same way)
            try { renderer.setRenderTarget(null); renderer.setClearColor(0, 1); renderer.clear(); camera.updateMatrixWorld(); renderer.render(scene, camera); }
            finally { scene.background = bg; }
            gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
            for (const o of hidden) o.visible = true;
            return px.slice();
        };
        renderer.info.reset();
        const a = shot(), calls = renderer.info.render.calls;
        const base = enemyAnimUniforms.uRimBase.value;
        enemyAnimUniforms.uRimBase.value = 0;
        const b = shot();
        enemyAnimUniforms.uRimBase.value = base;
        // the drawn colour back to the scene's linear light: sRGB decoded, then r128's ACES filmic fit inverted (its output
        // matrix, the RRT/ODT fit per channel, its input matrix, the exposure), so the rim's own share is added light in the
        // accent's linear colour whatever the body colour under it (8-bit sRGB differences carry the body's hue too)
        const dec = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
        const inv3 = (m) => { const [a0, a1, a2, b0, b1, b2, c0, c1, c2] = m, d = a0 * (b1 * c2 - b2 * c1) - a1 * (b0 * c2 - b2 * c0) + a2 * (b0 * c1 - b1 * c0);
            return [(b1 * c2 - b2 * c1) / d, (a2 * c1 - a1 * c2) / d, (a1 * b2 - a2 * b1) / d, (b2 * c0 - b0 * c2) / d, (a0 * c2 - a2 * c0) / d, (a2 * b0 - a0 * b2) / d, (b0 * c1 - b1 * c0) / d, (a1 * c0 - a0 * c1) / d, (a0 * b1 - a1 * b0) / d]; };
        const mul = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
        const IN = inv3([0.59719, 0.35458, 0.04823, 0.07600, 0.90834, 0.01566, 0.02840, 0.13383, 0.83777]), OUT = inv3([1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602]);
        const rrt = (y) => { const A = 1 - 0.983729 * y, B = 0.0245786 - 0.4329510 * y, C = -(0.000090537 + 0.238081 * y); return (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A); };
        const exp = renderer.toneMappingExposure / 0.6, aces = renderer.toneMapping === THREE.ACESFilmicToneMapping;
        const toLin = (r, g, b) => { let v = [dec(r), dec(g), dec(b)]; if (!aces) return v; v = mul(OUT, v).map(rrt); return mul(IN, v).map((x) => x / exp); };
        let R = 0, Gs = 0, Bl = 0, n = 0, clipped = 0, bot = 0, Lr = 0, Lg = 0, Lb = 0;
        for (let i = 0; i < a.length; i += 4) {
            if (a[i] + a[i + 1] + a[i + 2] > 0) bot++;
            const dr = a[i] - b[i], dg = a[i + 1] - b[i + 1], db = a[i + 2] - b[i + 2];
            if (!(dr > 0 || dg > 0 || db > 0)) continue;
            // (the shoulder of the filmic curve: an 8-bit step there is a large step of light, so a small added light rounds away)
            if (Math.max(a[i], a[i + 1], a[i + 2], b[i], b[i + 1], b[i + 2]) >= 200) { clipped++; continue; }
            R += Math.max(0, dr); Gs += Math.max(0, dg); Bl += Math.max(0, db); n++;
            const la = toLin(a[i], a[i + 1], a[i + 2]), lb = toLin(b[i], b[i + 1], b[i + 2]);
            Lr += la[0] - lb[0]; Lg += la[1] - lb[1]; Lb += la[2] - lb[2];
        }
        const rim = enemyAnimUniforms.uRim.value;
        return { sum: [R, Gs, Bl], lin: [Lr, Lg, Lb], px: n, clipped, bot, all: W * H, calls, rimBase: base, aces, exposure: renderer.toneMappingExposure, uRim: [rim.r, rim.g, rim.b].map((x) => +x.toFixed(4)) };
    };
    // ---- the death recap as drawn ----------------------------------------------------------------------------------------
    // each field's element rendered (a box, visibility visible), inside the view and inside the recap's own box (it clips
    // its overflow at the compact size, and text past its panel would not read as part of it)
    G.recapVis = function () {
        const el = document.getElementById('death-recap'), R = el.getBoundingClientRect(), cs = getComputedStyle(el);
        const row = el.querySelector('.v23-recap-rows .death-recap-row'), sp = row ? row.children : [], took = sp[1] || null, dealt = sp[2] || null;
        const F = { title: el.querySelector('.death-recap-title'), distance: el.querySelector('.death-recap-title small'), chip: el.querySelector('.v23-recap-agent .v23-chip'),
            agent: el.querySelector('.v23-recap-agent b'), codename: el.querySelector('.v23-recap-agent small'), role: el.querySelector('.v23-role'), badge: el.querySelector('.v23-badge'),
            weapon: el.querySelector('.v23-weapon'), hpArmour: el.querySelector('.v23-hp'), took, split: took && took.querySelector('small'), dealt, zones: dealt && dealt.querySelector('small'),
            foot: el.querySelector('.death-recap-foot') };
        const out = { recap: { visible: el.classList.contains('visible'), opacity: +cs.opacity, rect: [R.left, R.top, R.width, R.height].map(Math.round), replay: document.body.classList.contains('replay-active'),
            compact: matchMedia('(max-width: 520px), (max-height: 300px)').matches, view: [innerWidth, innerHeight] }, fields: {} };
        for (const k of Object.keys(F)) {
            const e = F[k];
            if (!e) { out.fields[k] = { shown: false, why: 'missing' }; continue; }
            const r = e.getBoundingClientRect(), c = getComputedStyle(e);
            let why = null;
            if (!e.getClientRects().length || r.width < 1 || r.height < 1) why = 'no box';
            else if (c.visibility !== 'visible') why = 'hidden';
            else if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) why = 'outside the view';
            else if (r.left < R.left - 0.5 || r.top < R.top - 0.5 || r.right > R.right + 0.5 || r.bottom > R.bottom + 0.5) why = 'outside the recap';
            out.fields[k] = { shown: !why, why, text: (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60) };
        }
        return out;
    };
    // a free spot d m from you with a line of sight (tests/bot-utility.test.js)
    // you at the map's start (tests/bot-utility.test.js's set-up), facing yaw
    G.atStart = () => {
        const L = mapLayout(), cc = characterController;
        cc.position.set(L.start.x, cc.standHeight, L.start.z); cc.prevSimPosition.copy(cc.position); if (cc.velocity) cc.velocity.set(0, 0, 0);
        camera.position.copy(cc.position);
        return [cc.position.x, cc.position.z];
    };
    G.face = (x, z, pitch) => {
        const cc = characterController, yaw = Math.atan2(-(x - cc.position.x), -(z - cc.position.z));
        camera.rotation.set(pitch || -0.05, yaw, 0, 'YXZ');
        if (cc.targetRotation) cc.targetRotation.y = yaw;
        camera.updateMatrixWorld();
        return yaw;
    };
    G.spot = (d) => {
        const p = characterController.position;
        for (let k = 0; k < 16; k++) {
            const a = k * Math.PI / 8;
            const v = new THREE.Vector3(p.x + Math.sin(a) * d, 0, p.z - Math.cos(a) * d), w = v.clone();
            resolveEnemyMapCollision(w, 0.75);
            if (w.distanceTo(v) > 1e-6) continue;
            const o = new THREE.Vector3(p.x, p.y - 0.2, p.z), t = new THREE.Vector3(v.x, 1.4, v.z);
            if (agentSystem.hasWallLineOfSight(o, t, o.distanceTo(t))) return [v.x, v.z, a];
        }
        return null;
    };
    // the rusher held where it stands every frame (updateEnemies still runs its decisions), the cues and the windup spied
    G.rusherBegin = function (slot, x, z) {
        const e = enemyObjects[slot];
        const H = G.rush = { e, x, z, cues: [], shared: [], windups: [], restore: [], n0: Object.assign({}, G.nodeN), stats0: Object.assign({}, V23.util._stats), log0: V23.util._stats.log.length, firstWindupAt: null, firstCastAt: null };
        const ue = window.updateEnemies;
        window.updateEnemies = function () { if (!e.hit) { e.mesh.position.set(H.x, e.mesh.position.y, H.z); e.poseDirty = true; syncEnemyBroadphase(e); } return ue.apply(this, arguments); };
        H.restore.push(() => { window.updateEnemies = ue; });
        const bc = V23.audio.botCue;
        V23.audio.botCue = function (en, kind) {
            if (en !== e) return bc.apply(this, arguments);
            const n0 = G.nodes.length, s0 = H.shared.length, r = bc.apply(this, arguments), made = G.nodes.slice(n0);
            H.cues.push({ kind, t: gameNow(), bot: [e.mesh.position.x, e.mesh.position.y, e.mesh.position.z].map((v) => +v.toFixed(2)), shared: H.shared.slice(s0),
                panners: made.filter((q) => q.kind === 'panner').map((q) => [q.n.positionX.value, q.n.positionY.value, q.n.positionZ.value].map((v) => +v.toFixed(2))),
                oscs: made.filter((q) => q.kind === 'osc').length, noise: made.filter((q) => q.kind === 'noise').length, gains: made.filter((q) => q.kind === 'gain').length });
            return r;
        };
        H.restore.push(() => { V23.audio.botCue = bc; });
        const as = V23.audio.atShared;
        V23.audio.atShared = function (px, py, pz) { const r = as.apply(this, arguments); H.shared.push([+px.toFixed(2), +py.toFixed(2), +pz.toFixed(2)]); return r; };
        H.restore.push(() => { V23.audio.atShared = as; });
        const wu = V23.bots.windup;
        V23.bots.windup = function (en, code, t) { if (en === e && H.windups.length < 400) H.windups.push([code, +(+t).toFixed(3), +gameNow().toFixed(0)]); return wu.apply(this, arguments); };
        H.restore.push(() => { V23.bots.windup = wu; });
        G.nodes.length = 0; G.nodeRec = true;
        return { slot: e.slot, arch: e.archetype, agent: e.agentId, at: [x, z] };
    };
    G.rusherState = function () {
        const H = G.rush, e = H.e, w = V23.util._w[e.slot], st = V23.util._stats;
        const log = st.log.slice(H.log0 > st.log.length ? 0 : H.log0).filter((q) => q[1] === e.slot);
        const pool = tacticalDirector.botHazardsPool, fl = [];
        for (let i = 0; i < pool.length; i++) { const h = pool[i]; if (h.inUse && h.owner === e) fl.push({ i, type: h.type, orb: h.orbMesh.visible, off: [h.orbMesh.position.x, h.orbMesh.position.y, h.orbMesh.position.z].map((v) => +v.toFixed(2)), detonated: h.detonated, abilityId: h.abilityId, caster: h.caster ? h.caster.agentId : null }); }
        return { on: !!(w && w.on), kind: w && w.kind, orb: e.v23Orb === true, windups: st.windups - H.stats0.windups, released: st.released - H.stats0.released, casts: st.casts - H.stats0.casts, castsLed: st.castsLed - H.stats0.castsLed,
            flights: st.flights - H.stats0.flights, landed: st.landed - H.stats0.landed, cancelled: st.cancelled - H.stats0.cancelled, log: log.slice(-12), hazards: fl, cues: H.cues.map((c) => c.kind), cueNodes: H.cues.slice(0, 6), shared: H.shared.slice(0, 6),
            pos: [e.mesh.position.x, e.mesh.position.y, e.mesh.position.z].map((v) => +v.toFixed(2)), alive: e.isActive && !e.hit, gNow: gameNow() };
    };
    G.rusherEnd = function () {
        const H = G.rush;
        const panners = G.nodes.filter((r) => r.kind === 'panner').map((r) => [r.n.positionX.value, r.n.positionY.value, r.n.positionZ.value].map((v) => +v.toFixed(2)));
        const warn = V23.audio.state.trace.filter((t) => t.ev === 'warn' && t.agent === H.e.agentId).slice(-1)[0] || null;
        G.nodeRec = false;
        while (H.restore.length) H.restore.pop()();
        return { panners: panners.slice(0, 8), warn: warn ? { kind: warn.slot, voices: warn.voices.length, pos: warn.pos } : null, nodes: Object.fromEntries(Object.keys(G.nodeN).map((k) => [k, G.nodeN[k] - (H.n0[k] || 0)])), windups: H.windups.slice(0, 40) };
    };
    return true;
})();
`;

// V2.3 (gate): the first-person, cast and reload captures (review round 1: at 480x270 the HUD covers the viewmodel, so the
// shots showed no sleeve, glove or wrist kit). Taken at --vm-viewport (800x450) with the HUD hidden for that capture
// (every child of #ui-root but the #ult-cue vignette and the screen-effect overlays), the full frame and a crop of the
// viewmodel's band (the bottom 60% of the view, full width: a cast hand may rise on either side of the gun), both at the
// DPR, then the play viewport and the HUD put back. With at (a page function, run once the capture's frames are drawn),
// its answer is returned: what the capture shows, read from the frame the capture holds; a focus rect in its answer
// (the view's CSS px) adds a '-focus' crop there at twice the DPR
async function vmShot(P, step, name, at, arg) {
    if (NO_SHOTS) return null;
    await P.page.setViewportSize({ width: VMW, height: VMH });
    await P.evaluate(() => {
        const st = document.createElement('style');
        st.id = 'v23-gate-nohud';
        st.textContent = '#ui-root > *:not(#ult-cue):not(.screen-fx-overlay) { visibility: hidden !important; }';
        document.head.appendChild(st);
    });
    await P.frames(3);
    const seen = at ? await P.evaluate(at, arg) : null;
    await P.shot(step, name);
    await P.shot(step, name + '-crop', { x: 0, y: Math.round(VMH * 0.4), width: VMW, height: Math.round(VMH * 0.6) });
    if (seen && seen.focus) await P.shot(step, name + '-focus', Object.assign({ zoom: 2 }, seen.focus));
    await P.evaluate(() => { const st = document.getElementById('v23-gate-nohud'); if (st) st.remove(); });
    await P.page.setViewportSize({ width: VW, height: VH });
    await P.frames(3);
    return seen;
}

// V2.3 (gate, review round 2): the kill cam's killer for the eye (review round 2: in the compact replay layout the recap
// panel covers the killer's body, and V2.2's camera sees its back, so its kit could not be seen): the clip held on its
// frame (__G.kcHold), the recap hidden for the capture: the full frame as the kill cam draws it, then the same held frame
// from the evidence camera in front of the killer (__G.kcFront; the replay overlay hidden too), cropped at the killer's
// box (twice the DPR). The recap and the overlay are shown again after, the player's camera is back on the next frame,
// and the hold is kept on with keep. Returns the frames' boxes and replay time
async function killerShot(P, s, name, keep) {
    if (NO_SHOTS) return null;
    const hide = (sel) => P.evaluate((sel) => {
        const st = document.createElement('style');
        st.className = 'v23-gate-hide';
        st.textContent = sel + ' { visibility: hidden !important; }';
        document.head.appendChild(st);
    }, sel);
    const read = () => P.evaluate(() => {
        const f = __G.kcFrames[__G.kcFrames.length - 1] || null, c = replayDirector.clip;
        return { box: __G.kcBox, clip: !!c, t: c ? Math.round(replayDirector.pt - c.from) : null, shown: f ? f.shown : null, mask: f ? f.mask : null, rep: f ? f.rep : null };
    });
    await P.evaluate(() => { __G.kcHold = true; __G.kcBox = null; });
    await hide('#death-recap');
    await P.frames(3);
    const k = await read();
    await P.shot(s, name);
    await P.evaluate(() => { __G.kcFront = true; __G.kcBox = null; });
    await hide('#replay-overlay');
    await P.frames(3);
    const f = await read();
    if (f.box) await P.shot(s, name + '-front-crop', Object.assign({ zoom: 2 }, f.box));
    await P.evaluate((keep) => {
        __G.kcFront = false;
        if (!keep) __G.kcHold = false;
        for (const st of document.querySelectorAll('style.v23-gate-hide')) st.remove();
    }, !!keep);
    await P.frames(1);
    s.expect(k.clip && k.shown && !!k.box, `${name}: the kill cam shows the killer in its frame (its box on screen)`, k);
    s.expect(f.clip && f.shown && !!f.box && f.t === k.t, `${name}: the held frame from the evidence camera shows the killer (its box on screen, the same replay time)`, f);
    return { t: k.t, box: k.box, front: f.box, mask: f.mask, rep: f.rep };
}

async function combat(P, pilot, bag) {
    await pageRun(P.cdp, COMBAT);
    const look = await P.evaluate((id) => { const L = V23.core.resolve(id); return { codename: L.codename, gestures: L.gestures, mvp: L.mvp, role: AGENT_DEFS[id].role, name: AGENT_DEFS[id].name, stub: !!L.stub, gloves: L.gloves.type }; }, pilot);
    // ---- 3. Wave on Ascent: first person, four casts and the ultimate ------------------------------------------------
    if (STEPS.has(3)) await runStep(P, pilot, 3, 'Wave on Ascent: first person and C, Q, E, X casts', bag, async (s) => {
        const set = await P.evaluate(() => {
            if (game.gameMode !== 'wave') tacticalDirector.setGameMode('wave');
            rebuildMapPreset('ascent');
            game.botAbilityAI = true;
            return { mode: game.gameMode, map: game.mapPreset, botAI: game.botAbilityAI, agent: game.activeAgent, identity: V23.core.enabled(), weaponAnims: game.userSettings.weaponAnims };
        });
        await P.frames(6);
        s.ev('setup', set);
        s.expect(set.mode === 'wave' && set.map === 'ascent' && set.botAI && set.agent === pilot && set.identity, 'Wave on Ascent, Bot Ability AI on, the pilot, Agent Identity on', set);
        // the bots held still while you cast (no bot changes the cast's tick), you kept alive
        await P.evaluate(() => { __G.freeze(true); __G.god(true); tacticalEnhancements.toggleWingmanAI(false); switchWeapon('rifle'); });
        await P.frames(4);
        const fp = await P.evaluate((id) => __G.fpCheck(id), pilot);
        s.ev('firstPerson', fp);
        s.expect(fp.probs.length === 0, "first person: the pilot's sleeves, gloves and wrist (V23.fp.state)", fp.probs);
        await P.evaluate(() => { const cc = characterController; camera.rotation.set(-0.35, cc.targetRotation ? cc.targetRotation.y : camera.rotation.y, 0, 'YXZ'); });
        await P.frames(2);
        await vmShot(P, s, 'first-person');
        // V2.3 (gate): at the hip the rifle keeps V2.2's framing, its hands under the frame's edge (tests/tools/fp-shots.js
        // says the same), so a second capture raises it into view for the shot only, as fp-shots.js's rifle-raised does
        // (hipPos 30 cm up and 6 cm in, pitched up 0.25 rad, the model put there at once), then puts the pose back exactly
        await P.evaluate(() => {
            const w = game.weapons[game.activeWeapon], m = w.model, h = w.hipPos || { x: 0.3, y: -0.3, z: -0.5 }, sx = (game.userSettings && game.userSettings.leftHanded) ? -1 : 1;
            window.__gateRaise = { w, hip: w.hipPos, pos: { x: m.position.x, y: m.position.y, z: m.position.z }, rx: m.rotation.x };
            w.hipPos = { x: h.x - 0.06, y: h.y + 0.3, z: h.z + 0.04 };
            m.position.set((h.x - 0.06) * sx, h.y + 0.3, h.z + 0.04);
            m.rotation.x += 0.25;
        });
        await P.frames(2);
        await vmShot(P, s, 'first-person-raised');
        await P.evaluate(() => { const r = window.__gateRaise; r.w.hipPos = r.hip; r.w.model.position.set(r.pos.x, r.pos.y, r.pos.z); r.w.model.rotation.x = r.rx; window.__gateRaise = null; });
        await P.frames(2);
        const kb = await P.evaluate(() => Object.assign({}, game.userSettings.keybinds));
        for (const slot of ['c', 'q', 'e', 'x']) {
            const mk = await mark(P, 'first cast ' + slot);
            const holdP = slot === 'x' ? 0.45 : 0.3;
            const b = await P.evaluate(([sl, hp]) => __G.castBegin(sl, hp), [slot, holdP]);
            if (slot === 'x') await P.evaluate(() => __G.holdCue());
            // the frame times around the first cast at the play viewport, before the capture's resize
            await firstEvent(P, s, mk, 6);
            await vmShot(P, s, 'cast-' + slot);
            const r = await P.evaluate(() => __G.castEnd());
            const tag = `${slot.toUpperCase()} cast (${r.code})`;
            const kind = slot === 'x' ? 'ult' : 'cast';
            s.expect(r.castCalls[0] === slot, `${tag}: the bound key reaches agentSystem.castAbility('${slot}')`, r.castCalls);
            if (slot === 'x') s.expect(r.ultFull, 'U (agentSystem.grantFullUltimate) grants the ultimate');
            s.expect(r.kind === kind && r.gesture === r.want, `${tag}: castFX plays the look's gesture ${r.want}`, { kind: r.kind, gesture: r.gesture });
            s.expect(r.fxSeen && r.handVisible, `${tag}: the cast hand and its energy FX show`, { fx: r.fxSeen, hand: r.handVisible });
            s.expect(r.changed.length > 0, `${tag}: the ability's effect on the cast's tick`, r.changed);
            if (slot !== 'x') {
                s.expect(r.charge, `${tag}: a charge consumed`);
                s.expect(r.own >= 1, `${tag}: the ability's own sound (${r.ownRow}) at the cast`, r.own);
                s.expect(r.motifAtCast === 0, `${tag}: no palette layer before the release key`);
                s.expect(r.pr >= 0.1 - 1e-9 && r.pr <= 0.16 + 1e-9, `${tag}: the release key at p 0.10-0.16 (${r.pr})`);
                const m = r.motif[0];
                s.expect(r.motif.length === 1 && m && m.agent === pilot && m.slot === slot, `${tag}: one motif (V23.audio.motif) at the release`, r.motif.map((x) => [x.agent, x.slot]));
                s.expect(m && m.p !== null && m.p >= r.pr - 1e-9 && m.p < r.pr + 16 / 620 + 1e-9, `${tag}: the motif plays on the frame the gesture crosses its release key (p ${m && m.p})`);
                const pal = await P.evaluate(([a, sl]) => { const x = V23.audio.state.palette(a); return { root: x.roots[sl], wave: x.wave }; }, [pilot, slot]);
                const oscs = m ? m.nodes.filter((n) => n.k === 'osc') : [];
                s.expect(oscs.some((n) => n.f !== null && Math.abs(n.f - pal.root) < 0.05) && oscs.some((n) => n.type === pal.wave), `${tag}: the motif's oscillators at the palette root ${pal.root} Hz, ${pal.wave} (AudioContext spy)`, oscs);
                s.ev('cast.' + slot, { code: r.code, gesture: r.gesture, pr: r.pr, releasedAt: m && m.p, motifNodes: m ? m.nodes.length : 0, oscs: oscs.slice(0, 4), own: r.ownRow, changed: r.changed, held: r.heldAt, hand2: r.hand2 });
            } else {
                s.expect(r.ult && r.ult.agent === pilot && r.ult.until > 0, 'X: the ultimate activates', r.ult);
                s.expect(r.ult && r.ult.cue && r.ult.pe === 'none', 'X: the #ult-cue vignette shows (no pointer events)', r.ult);
                s.expect(r.stings.length === 1 && r.stingVoices === 3, `X: the ultimate's sting (V23.audio.ultSting, ${r.stingVoices} voices)`, r.stings);
                s.expect(r.stings[0] && r.stings[0].oscs + r.stings[0].noise >= 3, "X: the sting's voices made (oscillators and noise sources: AudioContext spy)", r.stings);
                s.ev('cast.x', { gesture: r.gesture, ult: r.ult, sting: r.stings, voices: r.stingVoices, changed: r.changed, held: r.heldAt, hand2: r.hand2 });
            }
            s.expect(r.ended, `${tag}: the clip ends`);
        }
        // the cast's own gameplay tick is V2.2's: identity on against off on the same tick, same Math.random draws
        // (each pass casts the four slots from the same set-up; its items end through their update paths before the next pass)
        const pass = (on) => P.evaluate(([agent, RECIPES, SPOT, on]) => {
            const out = {};
            for (const slot of ['c', 'q', 'e', 'x']) { out[slot] = __G.castOnce(agent, slot, RECIPES[agent + '.' + slot] || {}, on, SPOT); __G.clearItems(); }
            __G.identity(true);
            game.userSettings.infiniteAbilities = false; game.userSettings.infiniteUlt = false;
            return out;
        }, [pilot, KIT.RECIPES, KIT.SPOT, on]);
        await P.evaluate(() => __G.clearItems());
        await P.frames(3);
        const onPass = await pass(true);
        await P.frames(3);
        const offPass = await pass(false);
        await P.frames(3);
        const cmp = {};
        for (const slot of ['c', 'q', 'e', 'x']) cmp[slot] = { on: onPass[slot], off: offPass[slot] };
        const norm = (r, k) => { const a = r.before[k], b = r.after[k]; if (k.startsWith('N.')) return b - a; if (typeof b === 'number') return b > r.now + 1e-6 ? 'now+' + (b - r.now).toFixed(3) : (b === a ? 'unchanged' : 'delta' + (b - a).toFixed(6)); return b; };
        const gp = {};
        for (const slot of ['c', 'q', 'e', 'x']) {
            const { on, off } = cmp[slot], all = [...new Set(on.changed.concat(off.changed))], A = {}, B = {};
            for (const k of all) { A[k] = norm(on, k); B[k] = norm(off, k); }
            gp[slot] = { changes: on.changed.length, draws: [on.draws, off.draws], gesture: on.gesture };
            s.expect(on.charge && off.charge, `${slot.toUpperCase()}: a charge consumed with identity on and off`);
            s.expect(JSON.stringify(A) === JSON.stringify(B), `${slot.toUpperCase()}: the cast's tick is the same with identity on and off (V2.2's)`, { on: A, off: B });
            s.expect(on.draws === off.draws, `${slot.toUpperCase()}: the same Math.random draws (${on.draws} on, ${off.draws} off)`);
            s.expect(off.gesture === null, `${slot.toUpperCase()}: no V2.3 gesture with identity off`);
        }
        s.ev('gameplayV22', gp);
        await P.frames(3);
    });
    // ---- 4. Vandal and Classic reloads -----------------------------------------------------------------------------------
    if (STEPS.has(4)) await runStep(P, pilot, 4, 'Vandal and Classic tactical and empty reloads (weaponAnims v23)', bag, async (s) => {
        // V2.3 (gate, review round 2): you put back at the map's start, the view level (-0.05) toward an open line 7 m
        // long, as tests/tools/vm-shots.js frames its reloads: step 3's casts leave you turned, Omen toward a wall
        const view = await P.evaluate(() => {
            __G.freeze(true); __G.god(true); tacticalEnhancements.toggleWingmanAI(false);
            const at = __G.atStart(), sp = __G.spot(7);
            return { at, spot: sp, yaw: sp ? __G.face(sp[0], sp[1], -0.05) : null };
        });
        s.ev('view', view);
        s.expect(!!view.spot, 'the reloads face an open line from the start', view);
        for (const gun of ['vandal', 'classic']) {
            await P.evaluate((g) => { if (vmAnim.clip) vmAnim.finishClip(game.weapons[game.activeWeapon]); game.reloading = false; equipGun(g); }, gun);
            await P.until(() => !vmAnim.clip, null, 30000).catch(() => {});
            await P.frames(2);
            for (const ammo of [1, 0]) {
                const mk = await mark(P, `first ${gun} ${ammo ? 'tactical' : 'empty'} reload`);
                const tag = `${gun} ${ammo ? 'tactical (ammo 1)' : 'empty (ammo 0)'}`, kind = ammo ? 'tactical' : 'empty';
                // V2.3 (gate, review round 2): each clip held for its capture where the off hand and the magazine in it are in
                // the frame (vm-shots' tac@0.3 and empty@0.62): the tactical at 0.3, the gun's magazine out in the off hand;
                // the empty at 0.62, the fresh magazine brought up to the well (at 0.35 both were under the frame)
                const holdP = ammo ? 0.3 : 0.62;
                const b = await P.evaluate(([g, a, hp]) => __G.reloadBegin(g, a, hp), [gun, ammo, holdP]);
                // the frame times around the first reload at the play viewport, before the capture's resize
                await firstEvent(P, s, mk, 6);
                const seen = await vmShot(P, s, `reload-${gun}-${kind}`, (sl) => __G.vmSeen(sl), b.slot);
                if (seen) s.expect(seen.handIn && seen.magIn, `${tag}: the capture at p ${holdP} shows the off hand and the magazine in it (viewmodel camera)`, seen);
                // V2.3 (gate, review round 2): the empty reload's dropped magazine on the floor, the clip still held: the drop
                // view (a step back, the view tipped down), its magFX instance in the frame; then the place and pitch put back
                let drop = null;
                if (ammo === 0 && !NO_SHOTS) {
                    await P.evaluate(() => __G.dropView(true));
                    drop = await vmShot(P, s, `reload-${gun}-drop`, (sl) => __G.dropSeen(sl), b.slot);
                    await P.evaluate(() => __G.dropView(false));
                    s.expect(!!drop && drop.inFrame, `${tag}: the drop view shows the dropped magazine (magFX '${b.slot}') in the frame`, drop);
                }
                const r = await P.evaluate(() => __G.reloadEnd());
                s.expect(r.kind === 'reload' && r.empty === (ammo === 0) && r.reloading, `${tag}: the bound reload key starts the ${ammo ? 'tactical' : 'empty'} clip`, { kind: r.kind, empty: r.empty, reloading: r.reloading });
                s.expect(r.off && r.magHid, `${tag}: the magazine leaves the gun into the off hand`, { off: r.off, magHid: r.magHid, phases: r.phases });
                s.expect(r.spare && r.hand, `${tag}: the reload hand brings the magazine in`, { spare: r.spare, hand: r.hand });
                s.expect(ammo === 0 ? r.drops === 1 : r.drops === 0, `${tag}: ${ammo === 0 ? 'one magazine dropped into magFX' : 'no drop'} (${r.drops})`);
                s.expect(r.rest < 1e-6 && r.mag < 1e-6 && r.magRestY < 1e-6 && r.slide < 1e-6, `${tag}: the gun back at rest (drift ${r.rest})`, { rest: r.rest, mag: r.mag, magY: r.magRestY, slide: r.slide });
                s.expect(r.clipAfter === null && !r.after.hand && !r.after.spare && r.after.off === null, `${tag}: the off hand and the reload hand given back`, r.after);
                // the game's own refill (the reloadSeq-guarded timer)
                await P.until((g) => { const w = game.weapons[GUN_DEFS[g].slot]; return !game.reloading && w.ammo === w.maxAmmo; }, gun, 60000).catch(() => {});
                const ref = await P.evaluate((g) => { const w = game.weapons[GUN_DEFS[g].slot]; return { ammo: w.ammo, max: w.maxAmmo, reloading: game.reloading }; }, gun);
                s.expect(ref.ammo === ref.max && !ref.reloading, `${tag}: the refill lands (${ref.ammo}/${ref.max})`);
                s.ev(`${gun}.${kind}`, { dur: r.dur, phases: r.phases, drops: r.drops, magFXalive: r.alive, rest: r.rest, held: r.held, capture: seen, dropView: drop });
            }
        }
        await P.evaluate(() => equipGun('vandal'));
        await P.frames(3);
    });
    // ---- 5. bot variants under the four highlight colours; the rusher's windup and throw ------------------------------------
    if (STEPS.has(5)) await runStep(P, pilot, 5, 'bot variants (Omen standard, Sage armored) in 4 colours; the rusher winds up and throws', bag, async (s) => {
        const v = await P.evaluate(() => {
            // (no wingman shoots the bots you meet)
            __G.freeze(true); __G.god(true); tacticalEnhancements.toggleWingmanAI(false);
            __G.atStart();
            const sp = __G.spot(7);
            if (!sp) return { omen: {}, sage: {}, spot: null };
            while (enemyObjects.length < 3) createEnemyActor('standard');
            for (const x of enemyObjects) { x.isActive = false; x.hit = true; x.renderActive = false; x.mesh.visible = false; if (x.broadKeys) actorBroadphase.remove(x); }
            // side by side across the sight line, 7 m away, facing you. The variant that is not your own agent first: assign
            // skips your own agent (design 9.1), so that one is set directly whatever the order, and going first gives
            // the other every free slot to reach it through the real assign
            const px = Math.cos(sp[2]) * 1.2, pz = Math.sin(sp[2]) * 1.2;
            const spec = { omen: ['standard', 1], sage: ['armored', -1] }, res = {}, bot = {}, used = [];
            for (const ag of game.activeAgent === 'omen' ? ['sage', 'omen'] : ['omen', 'sage']) {
                const [arch, side] = spec[ag];
                res[ag] = __G.variant(enemyObjects.find((x) => used.indexOf(x) < 0), arch, ag, sp[0] + side * px, sp[1] + side * pz, used);
                bot[ag] = __G.lastVariant; used.push(bot[ag]);
            }
            __G.face(sp[0], sp[1], -0.08);
            window.__va = bot.omen; window.__vb = bot.sage;
            return { omen: res.omen, sage: res.sage, spot: sp, mode: game.userSettings.enemyHighlightColor, liveSlots: enemyObjects.filter((x) => x.isActive && !x.hit).map((x) => x.slot + ':' + x.agentId) };
        });
        s.ev('variants', v);
        s.expect(v.omen.agent === 'omen' && v.omen.arch === 'standard' && v.omen.pool === 'standard', 'an Omen bot of the standard pool', v.omen);
        s.expect(v.sage.agent === 'sage' && v.sage.arch === 'armored' && v.sage.pool === 'armored', 'a Sage bot of the armored pool', v.sage);
        s.expect(v.liveSlots.length === 2 && v.liveSlots.indexOf(v.omen.slot + ':omen') >= 0 && v.liveSlots.indexOf(v.sage.slot + ':sage') >= 0, 'the two variants are the only live bots', v.liveSlots);
        const mk = await mark(P, 'first variant');
        await P.frames(3);
        await firstEvent(P, s, mk, 3);
        const colours = {};
        for (const mode of ['red', 'yellow', 'purple', 'cyan']) {
            await P.evaluate((m) => { game.userSettings.enemyHighlightColor = m; settingsManager.applyEnemyHighlightColor(); __va.colorDirty = true; __vb.colorDirty = true; }, mode);
            await P.frames(3);
            const r = await P.evaluate(() => ({ omen: __G.kitOf(__va), sage: __G.kitOf(__vb), rim: __G.rimPixels([__va, __vb]), uRimBase: enemyAnimUniforms.uRimBase.value }));
            // the hue of the rim's added light (linear, see rimPixels) against the hue of uRim (the accent, linear); the hue of
            // the plain 8-bit difference is logged next to the accent's sRGB hue
            const hue = hueOf(...r.rim.lin), want = hueOf(...r.rim.uRim), hue8 = hueOf(...r.rim.sum);
            colours[mode] = { hue: +hue.toFixed(1), accent: +want.toFixed(1), hue8bit: +hue8.toFixed(1), accentSRGB: +hexHue(ACCENT[mode]).toFixed(1), rimPx: r.rim.px, clipped: r.rim.clipped, botPx: r.rim.bot, uRim: r.rim.uRim, calls: r.rim.calls, omenMask: r.omen.mask, sageMask: r.sage.mask, omenPrimary: r.omen.primary, sagePrimary: r.sage.primary };
            for (const [who, k] of [['Omen', r.omen], ['Sage', r.sage]]) {
                s.expect(k.page && k.kit && k.visible && k.count > k.k && k.identity === 1, `${mode}: the ${who} bot's kit draws (page.kit, uIdentity 1)`, k);
                s.expect(k.mask === k.want, `${mode}: the ${who} bot's instanceKit mask is its agent's kit (${k.mask} vs ${k.want})`);
                s.expect(Math.floor(k.flags + 1e-4) % 2 === 1, `${mode}: the ${who} kit flag on (instanceKit w ${k.flags})`);
            }
            s.expect(r.omen.mask !== r.sage.mask && r.omen.primary !== r.sage.primary, `${mode}: Omen's and Sage's kits differ (mask and primary)`);
            const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
            const accLin = [(ACCENT[mode] >> 16) & 255, (ACCENT[mode] >> 8) & 255, ACCENT[mode] & 255].map((x) => lin(x / 255));
            s.expect(r.rim.uRim.every((x, i) => Math.abs(x - accLin[i]) < 2e-3), `${mode}: uRim is the accent ${'#' + ACCENT[mode].toString(16)}`, r.rim.uRim);
            s.expect(r.rim.bot > 0 && r.rim.bot < r.rim.all / 2 && r.rim.px <= r.rim.bot, `${mode}: the read draws the two bots alone over black (${r.rim.bot} of ${r.rim.all} px)`, { bot: r.rim.bot, all: r.rim.all, rim: r.rim.px });
            s.expect(r.rim.px > 30 && hueDist(hue, want) < 25, `${mode}: the rim's own pixels add the accent's light (hue ${hue.toFixed(1)} vs ${want.toFixed(1)} linear, ${r.rim.px} px)`, colours[mode]);
            await P.frames(1);
            await P.shot(s, 'variants-' + mode);
            // V2.3 (gate, review round 2): the two variants cropped at twice the DPR (in the full frame at 480x270 each is
            // about 30 CSS px tall)
            if (!NO_SHOTS) {
                const vb = await P.evaluate(() => __G.botBox([__va, __vb], camera));
                s.expect(!!vb, `${mode}: the two variants are in the view (their box on screen)`, vb);
                if (vb) await P.shot(s, 'variants-' + mode + '-crop', Object.assign({ zoom: 2 }, vb));
            }
        }
        s.ev('colours', colours);
        await P.evaluate(() => { game.userSettings.enemyHighlightColor = 'red'; settingsManager.applyEnemyHighlightColor(); });
        // the rusher: held 12 m away (its decisions run: updateEnemies), classic Bot Utility, Bot Ability AI on
        const ru = await P.evaluate(() => {
            __G.atStart();
            const sp = __G.spot(12);
            if (!sp) return null;
            for (const x of [__va, __vb]) { x.isActive = false; x.hit = true; x.renderActive = false; x.mesh.visible = false; if (x.broadKeys) actorBroadphase.remove(x); }
            const e = enemyObjects.find((x) => x !== __va && x !== __vb);
            activateEnemy(e, sp[0], 0, sp[1], 'rusher');
            e.health = Math.max(e.health, 1e6);
            game.botAbilityAI = true;
            __G.freeze(false);
            __G.face(sp[0], sp[1], -0.05);
            return Object.assign(__G.rusherBegin(e.slot, sp[0], sp[1]), { mode: game.userSettings.botUtility, botAI: game.botAbilityAI });
        });
        s.ev('rusher', ru);
        s.expect(!!ru && ru.arch === 'rusher' && ru.mode === 'classic' && ru.botAI, 'a rusher 12 m away, classic Bot Utility, Bot Ability AI on', ru);
        if (ru) {
            const wm = await mark(P, 'first windup');
            const got = await P.until(() => __G.rusherState().windups > 0, null, 180000).then(() => true, () => false);
            const w1 = await P.evaluate(() => __G.rusherState());
            if (got) await P.shot(s, 'rusher-windup');
            await P.until(() => { const r = __G.rusherState(); return r.casts > 0 && r.landed > 0; }, null, 180000).catch(() => {});
            await P.frames(2);
            const w2 = await P.evaluate(() => __G.rusherState());
            const end = await P.evaluate(() => __G.rusherEnd());
            await firstEvent(P, s, wm, 3);
            s.ev('rusherWindup', { atWindup: w1, after: w2, audio: end });
            s.expect(got && w2.windups >= 1, `the rusher winds up (V23.util windups ${w2.windups})`, w1);
            s.expect(w2.castsLed >= 1 && w2.released >= 1, `the windup leads V2.2's cast and releases on its tick (casts ${w2.casts}, led ${w2.castsLed}, released ${w2.released})`);
            s.expect(w2.flights >= 1 && w2.landed >= 1, `the flash's orb flies from the hand to V2.2's point (flights ${w2.flights}, landed ${w2.landed})`);
            s.expect(end.windups.some((x) => x[0] >= 7 && x[0] <= 10), 'the windup pose code sent to V23.bots.windup (7-10)', end.windups.slice(0, 6));
            s.expect(w2.cues.indexOf('windup.flash') >= 0 && w2.cues.indexOf('cast.flash') >= 0, 'the windup and cast cues (windup.flash, cast.flash)', w2.cues);
            const near = (q, p, d) => Math.hypot(q[0] - p[0], q[2] - p[2]) < d;
            const wc = w2.cueNodes.find((c) => c.kind === 'windup.flash');
            s.expect(!!wc && wc.shared.length === 1 && near(wc.shared[0], wc.bot, 0.05) && Math.abs(wc.shared[0][1] - (wc.bot[1] + 1.3)) < 0.05, 'the windup cue is positional: one shared bus at the bot (V23.audio.atShared)', wc);
            s.expect(!!wc && wc.panners.length === 1 && near(wc.panners[0], wc.shared[0], 1e-3) && Math.abs(wc.panners[0][1] - wc.shared[0][1]) < 1e-3, 'one HRTF panner for the cue, placed at the bot (AudioContext spy)', wc);
            s.expect(!!wc && wc.oscs + wc.noise >= 3, `the cue's voices made (${wc && wc.oscs} oscillators, ${wc && wc.noise} noise sources)`, wc);
            s.expect(end.warn && end.warn.kind === 'windup.flash' && end.warn.voices === 3, "the rusher flash windup's 300 ms warning sting (3 voices)", end.warn);
        }
        await P.evaluate(() => { __G.freeze(true); });
    });
    // ---- 6. die to the Omen bot: the kill cam and the death recap ------------------------------------------------------------
    if (STEPS.has(6)) await runStep(P, pilot, 6, 'die to the Omen bot: the kill cam (Omen kit, agent name, your ghost) and the recap', bag, async (s) => {
        const set = await P.evaluate(() => {
            __G.freeze(true); __G.god(false); tacticalEnhancements.toggleWingmanAI(false);
            __G.atStart();
            const sp = __G.spot(9) || [characterController.position.x, characterController.position.z - 9, 0];
            for (const x of enemyObjects) { if (x.isActive && !x.hit) { x.isActive = false; x.hit = true; x.renderActive = false; x.mesh.visible = false; if (x.broadKeys) actorBroadphase.remove(x); } }
            const v = __G.variant(enemyObjects[0], 'standard', 'omen', sp[0], sp[1]);
            const e = __G.lastVariant;
            __G.face(sp[0], sp[1], -0.04);
            e.health = e.maxHealth;
            window.__killer = e;
            game.health = 100; game.shield = 25;
            return Object.assign(v, { liveSlots: enemyObjects.filter((x) => x.isActive && !x.hit).map((x) => x.slot + ':' + x.agentId) });
        });
        s.ev('killer', set);
        s.expect(set.agent === 'omen', 'the Omen bot stands in front of you', set);
        s.expect(set.liveSlots.length === 1 && set.liveSlots[0] === set.slot + ':omen', 'the Omen bot is the only live bot', set.liveSlots);
        // the replay ring records the killer's life for longer than the kill cam's window before you die
        await P.evaluate(() => {
            window.__killerAt = performance.now();
            // anything that hurts the killer before you do (it must be alive when you meet it)
            const da = window.damageEnemyActor;
            window.__kHits = [];
            window.damageEnemyActor = function (en) { if (en === __killer && window.__kHits.length < 8) window.__kHits.push([arguments[1], arguments[4], String(new Error().stack).split('\n').slice(2, 6).map((x) => x.trim()).join(' | ')]); return da.apply(this, arguments); };
            window.__kUndo = () => { window.damageEnemyActor = da; };
        });
        await P.until(() => replayRec.count > 3 && replayRec.newest() - __killerAt > 4000, null, 180000).catch(() => {});
        // you hurt it first (head, body and legs hits: 'dealt' with zones), then its shots kill you
        const d = await P.evaluate(() => {
            __kUndo();
            const e = __killer, now = performance.now(), h0 = e.health, pre = { health: e.health, isActive: e.isActive, hit: e.hit, gen: e.generation, agent: e.agentId, hits: __kHits.slice() };
            damageEnemyActor(e, 12, now, Date.now(), 'Vandal', 'torso');
            damageEnemyActor(e, 9, now, Date.now(), 'Vandal', 'head');
            damageEnemyActor(e, 6, now, Date.now(), 'Vandal', 'legs');
            const before = { health: game.health, shield: game.shield }, dealt = Math.round(h0 - e.health);
            for (let i = 0; i < 12 && game.health > 0; i++) takeDamage(22, e.mesh.position, { enemy: e, weapon: V23.replay.weaponLabel(e) });
            const c = replayDirector.pending && replayDirector.pending.clip;
            // the kill cam's 650 ms pending window held while the recap at death is checked and shot (released below, before
            // the clip: it then starts on the next frame)
            if (replayDirector.pending) { __G.kcAt = replayDirector.pending.startAt; replayDirector.pending.startAt = Infinity; }
            const L = V23.core.resolve('omen');
            return { before, health: game.health, pending: !!c, kind: c && c.kind, clip: c ? { killerAgent: c.killerAgent, playerAgent: c.playerAgent, killerArch: c.killerArch } : null,
                recap: document.getElementById('death-recap').innerText, short: ENEMY_ARCHETYPES[e.archetype].shortName, label: ENEMY_ARCHETYPES[e.archetype].label, weapon: V23.replay.weaponLabel(e).name,
                codename: L.codename, role: AGENT_DEFS.omen.role, name: AGENT_DEFS.omen.name, hp: `HP ${Math.round(e.health)}/${e.maxHealth}`, kit: __G.kitOf(e), dealt, pre };
        });
        s.ev('death', { pending: d.pending, kind: d.kind, clip: d.clip, recap: d.recap, killerBefore: d.pre });
        s.expect(d.health === 0 && d.pending && d.kind === 'killcam', 'you die to the Omen bot; the kill cam is queued', d);
        s.expect(d.clip && d.clip.killerAgent === 'omen' && d.clip.playerAgent === pilot, `the clip records the killer's agent (omen) and yours (${pilot})`, d.clip);
        const rt = d.recap || '';
        for (const [what, str] of [['KILLED BY', 'KILLED BY'], ['the archetype shortName', d.short], ['the agent', d.name.toUpperCase()], ['the codename', d.codename], ['the role chip', d.role], ['the archetype badge', d.label],
            ['the weapon', d.weapon], ['the armour', 'ARMOR'], ['the killer health', d.hp]]) s.expect(rt.includes(str), `the recap shows ${what} (${str})`, rt);
        s.expect(/\d+ m/.test(rt), 'the recap shows the distance', rt);
        const took = /took (\d+) \((\d+) hits?\) (\d+) shield \/ (\d+) health/.exec(rt);
        s.expect(!!took && +took[3] + +took[4] === +took[1] && +took[3] > 0, "the recap's 'took' with the shield / health split", rt);
        s.expect(new RegExp('dealt ' + d.dealt + ' 3 hits · 1H 1B 1L · HS 33%').test(rt), `the recap's 'dealt' (${d.dealt}) with hits and zones (1H 1B 1L, HS 33%)`, rt);
        // the recap as drawn at death (its V2.2 fade and slide finished): every field on screen, inside its panel
        await P.until(() => { const el = document.getElementById('death-recap'); return el && el.classList.contains('visible') && getComputedStyle(el).opacity === '1' && el.getAnimations().length === 0; }, null, 30000).catch(() => {});
        const RECAP = ['title', 'distance', 'chip', 'agent', 'codename', 'role', 'badge', 'weapon', 'hpArmour', 'took', 'split', 'dealt', 'zones', 'foot'];
        const vis0 = await P.evaluate(() => __G.recapVis());
        s.ev('recapAtDeath', vis0);
        const miss0 = RECAP.filter((k) => !vis0.fields[k].shown);
        s.expect(vis0.recap.visible && !vis0.recap.replay && miss0.length === 0, `the recap at death draws every field on screen inside its panel (${RECAP.join(', ')})`, { missing: miss0.map((k) => k + ': ' + vis0.fields[k].why), recap: vis0.recap });
        await P.shot(s, 'recap-at-death');
        const km = await mark(P, 'first killcam');
        await P.evaluate(() => {
            if (replayDirector.pending && __G.kcAt !== undefined) replayDirector.pending.startAt = __G.kcAt;
            const ef = replayDirector.endFrame, bf = replayDirector.beginFrame, out = __G.kcFrames = [];
            __G.kcUndo = () => { replayDirector.endFrame = ef; replayDirector.beginFrame = bf; __G.kcHold = false; };
            // V2.3 (gate, review round 2): the killer's box on screen through the replay camera of the frame just drawn (the
            // world and the camera are put back by endFrame), for the killer's crop
            replayDirector.endFrame = function () {
                if (this.clip && out.length < 400) { const e = __killer, slot = V23.bots._state.slots[e.slot | 0]; out.push(Object.assign(__G.kitOf(e), { shown: e.renderActive, rep: slot ? slot.rep : null, pt: this.pt })); }
                if (this.clip) __G.kcBox = __killer.renderActive ? __G.botBox([__killer], camera) : null;
                return ef.apply(this, arguments);
            };
            // V2.3 (gate, review round 2): the clip held on its frame for a capture (__G.kcHold): the replay clock's last
            // reading kept at now, so the frame's real dt is 0 and pt stands still while the game keeps drawing it. With
            // __G.kcFront the held frame is drawn from an evidence camera 2.6 m in front of the killer, looking at it (V2.2's
            // kill cam looks over its shoulder); endFrame puts the player's camera back as it does after every replay frame
            __G.kcHold = false; __G.kcFront = false;
            replayDirector.beginFrame = function (now) {
                if (__G.kcHold && this.clip) this.lastReal = now;
                const r = bf.apply(this, arguments);
                if (__G.kcFront && this.clip && this.clip.kind === 'killcam') __G.frontOf(__killer, 2.6);
                return r;
            };
        });
        await P.until(() => !!replayDirector.clip, null, 60000).catch(() => {});
        await P.frames(3);
        const mid = await P.evaluate((pilot) => {
            const X = V23.replay._state, g = replayDirector.ghost, lod = X.ghost.lod, ov = document.getElementById('replay-overlay');
            let meshes = 0;
            if (lod) lod.traverse((o) => { if (o.isMesh) meshes++; });
            const built = (V23.core.stats.built[pilot] || []).indexOf('world') >= 0;
            const k = __killer, slot = V23.bots._state.slots[k.slot | 0];
            return { clip: !!replayDirector.clip, ghost: X.ghost.agentId, lodAgent: lod && lod.userData.v23 ? lod.userData.v23.agentId : null, lodTier: lod && lod.userData.v23 ? lod.userData.v23.tier : null,
                inGroup: !!lod && lod.parent === g, v22Hidden: g.children.filter((c) => c !== lod).every((c) => !c.visible), visible: g.visible, meshes, built,
                name: ov.querySelector('.replay-name').textContent, tag: ov.querySelector('.replay-agent').textContent, tagShown: ov.querySelector('.replay-agent').classList.contains('visible'),
                frames: __G.kcFrames.length, drawn: __G.kcFrames.filter((f) => f.shown && f.page && f.visible && f.mask === f.want && f.count > f.k && Math.floor(f.flags + 1e-4) % 2 === 1).length,
                sample: __G.kcFrames.filter((f) => f.shown)[0] || __G.kcFrames[0] || null, recap: document.getElementById('death-recap').innerText };
        }, pilot);
        s.ev('killcam', mid);
        s.expect(mid.clip, 'the kill cam plays');
        s.expect(mid.tagShown && mid.tag.includes('OMEN') && mid.tag.includes(d.codename), `the kill cam names the killer's agent (${mid.tag})`);
        s.expect(mid.name === d.short, '.replay-name stays the archetype shortName (V2.2)', mid.name);
        s.expect(mid.frames > 0 && mid.drawn > 0, `the kill cam's first frames draw the killer with the Omen kit (${mid.drawn} of ${mid.frames} replay frames)`, mid.sample);
        s.expect(mid.ghost === pilot && mid.lodAgent === pilot && mid.lodTier === 'world' && mid.built, `the ghost is your pilot's world LOD (${mid.ghost}, ${mid.lodTier})`);
        s.expect(mid.inGroup && mid.v22Hidden && mid.visible && mid.meshes >= 1 && mid.meshes <= 6, `the ghost stands in V2.2's ghost group, at most 6 meshes (${mid.meshes})`);
        await P.shot(s, 'killcam');
        await firstEvent(P, s, km, 3);
        // V2.3 (gate, review round 2): the killer for the eye: in the kill cam as drawn the compact recap covers its body
        const kk = await killerShot(P, s, 'killcam-killer', false);
        const kc = await P.evaluate(() => ({ frames: __G.kcFrames.length, drawn: __G.kcFrames.filter((f) => f.shown && f.page && f.visible && f.mask === f.want && f.count > f.k && Math.floor(f.flags + 1e-4) % 2 === 1).length,
            hidden: __G.kcFrames.filter((f) => !f.shown).length }));
        s.ev('killcamFrames', kc);
        s.expect(kc.drawn > 0 && kc.drawn + kc.hidden === kc.frames, `every kill cam frame that shows the killer draws its Omen kit (${kc.drawn} drawn, ${kc.hidden} without the killer, of ${kc.frames})`, kc);
        // V2.3 (gate): the kit replacement path (SCREENS beginSlot -> V23.bots.kitRep). Up to here the live killer is the
        // recorded Omen, alive, so beginSlot leaves the live kit (rep -1). Now its slot is reused by a respawn as another
        // agent while the clip plays its recorded life (activateEnemy where it stands, up to 6 lives until assign gives
        // another agent, else the two fields assign writes, as the replay tests set them): each later replay frame that
        // shows the killer must draw the recorded Omen kit through kitRep (the slot's rep = Omen's look index, the page's
        // instanceKit mask = Omen's kit), not the live agent's
        const ru = await P.evaluate(() => {
            const e = __killer, tier = V23.bots._state.tier, p = e.mesh.position, x = p.x, z = p.z, tries = [];
            let how = 'forced';
            for (let i = 0; i < 6; i++) { activateEnemy(e, x, 0, z, e.archetype); tries.push(e.agentId); if (e.agentId !== 'omen') { how = 'respawn'; break; } }
            if (e.agentId === 'omen') { const other = AGENT_ORDER.find((a) => a !== 'omen' && a !== game.activeAgent); e.agentId = other; e.lookIdx = AGENT_ORDER.indexOf(other); }
            e.colorDirty = true; e.poseDirty = true; e.health = Math.max(e.health, 1e6);
            syncEnemyBroadphase(e);
            __G.kcReuse = { n0: __G.kcFrames.length, k0: V23.replay._stats.kitOverrides };
            return { how, tries, live: e.agentId, liveIdx: e.lookIdx, omenIdx: AGENT_ORDER.indexOf('omen'), omenMask: V23.bots._kitMask('omen', tier), liveMask: V23.bots._kitMask(e.agentId, tier), n0: __G.kcReuse.n0, clip: !!replayDirector.clip };
        });
        // (V2.3 (gate, review round 2): once 4 frames after the reuse have shown the killer the clip is held on its frame,
        // so the reused captures and the recap's check below still find it playing; Space ends it as before)
        await P.until((n0) => { const ok = __G.kcFrames.filter((f, i) => i >= n0 && f.shown).length >= 4; if (ok) __G.kcHold = true; return ok || !replayDirector.clip; }, ru.n0, 90000).catch(() => {});
        const rr = await P.evaluate((o) => {
            const F = __G.kcFrames.slice(__G.kcReuse.n0), shown = F.filter((f) => f.shown);
            return { frames: F.length, shown: shown.length, reps: [...new Set(shown.map((f) => f.rep))], masks: [...new Set(shown.map((f) => f.mask))],
                omenKit: shown.filter((f) => f.rep === o.omenIdx && f.mask === o.omenMask && f.page && f.visible && f.count > f.k && Math.floor(f.flags + 1e-4) % 2 === 1).length,
                overrides: V23.replay._stats.kitOverrides - __G.kcReuse.k0, clip: !!replayDirector.clip, live: __killer.agentId };
        }, ru);
        s.ev('killcamReused', { reuse: ru, frames: rr });
        s.expect(ru.clip && ru.live !== 'omen' && ru.omenMask !== ru.liveMask, `the killer's slot reused as ${ru.live} (${ru.how}) while the kill cam plays, a kit unlike Omen's`, ru);
        s.expect(rr.shown >= 1 && rr.omenKit === rr.shown && rr.overrides >= rr.shown, `every replay frame after the reuse draws the recorded Omen kit through kitRep (${rr.omenKit} of ${rr.shown} frames: rep ${rr.reps}, mask ${rr.masks}; ${rr.overrides} kit overrides)`, rr);
        await P.shot(s, 'killcam-reused');
        const kr = await killerShot(P, s, 'killcam-reused-killer', true);
        // the recap during the clip (V2.2's fade and slide finished)
        await P.until(() => { const el = document.getElementById('death-recap'); return el && el.classList.contains('visible') && getComputedStyle(el).opacity === '1' && el.getAnimations().length === 0; }, null, 30000).catch(() => {});
        // during the clip, at the compact size (520 px wide or 300 px tall and less), the recap keeps the killer line and the
        // largest source's took / dealt (design 13.2; SCREENS hides the weapon and health line, the split, the zones and
        // the footer there until the clip ends); larger, every field
        const vis1 = await P.evaluate(() => __G.recapVis());
        s.ev('recapInKillcam', vis1);
        const want1 = vis1.recap.compact ? ['title', 'distance', 'chip', 'agent', 'codename', 'role', 'badge', 'took', 'dealt'] : RECAP;
        const miss1 = want1.filter((k) => !vis1.fields[k].shown);
        s.expect(vis1.recap.visible && vis1.recap.replay && miss1.length === 0, `during the kill cam the recap draws ${vis1.recap.compact ? 'its compact replay fields' : 'every field'} on screen inside its panel (${want1.join(', ')})`,
            { missing: miss1.map((k) => k + ': ' + vis1.fields[k].why), recap: vis1.recap });
        await P.shot(s, 'recap');
        // Space skips (V2.2), you respawn
        await P.evaluate(() => __G.kcUndo());
        await P.page.keyboard.press('Space');
        await P.until(() => !replayDirector.clip, null, 60000).catch(() => {});
        await P.until(() => game.health === 100 && !replayDirector.busy(), null, 90000).catch(() => {});
        const back = await P.evaluate(() => ({ health: game.health, busy: replayDirector.busy(), lod: V23.replay._state.ghost.lod, ghost: replayDirector.ghost.visible }));
        s.expect(back.health === 100 && !back.busy && !back.lod && !back.ghost, 'Space skips the clip and you respawn; the ghost is put away', back);
        // V2.3 (gate): with the clip over, the reused slot draws its live agent's kit again (kitRep ended by endSlot)
        await P.frames(2);
        const liveKit = await P.evaluate(() => { const k = __G.kitOf(__killer), st = V23.bots._state.slots[__killer.slot | 0]; return { agent: __killer.agentId, rep: st ? st.rep : null, mask: k.mask, want: k.want, visible: k.visible }; });
        s.ev('killcamReusedAfter', liveKit);
        s.expect(liveKit.rep === -1 && liveKit.mask === liveKit.want, `after the clip the reused slot draws its live agent's kit (${liveKit.agent}: rep ${liveKit.rep}, mask ${liveKit.mask})`, liveKit);
        // V2.3 (gate, review round 2): the same slot after the clip, met face to face (you 2.6 m in front of it, the bot
        // turned toward the map's start, the HUD hidden for the capture): its live agent's kit, the contrast to the kill
        // cam's front crops, where that slot draws the recorded Omen kit through kitRep
        let after = null;
        if (!NO_SHOTS) {
            await P.evaluate(() => {
                __G.meetBot(__killer, 2.6);
                const st = document.createElement('style');
                st.className = 'v23-gate-hide';
                st.textContent = '#ui-root > *:not(#ult-cue):not(.screen-fx-overlay) { visibility: hidden !important; }';
                document.head.appendChild(st);
            });
            await P.frames(3);
            after = await P.evaluate(() => ({ box: __G.botBox([__killer], camera), agent: __killer.agentId, shown: __killer.renderActive && __killer.mesh.visible, kit: __G.kitOf(__killer) }));
            await P.shot(s, 'killcam-after-live');
            if (after.box) await P.shot(s, 'killcam-after-live-crop', Object.assign({ zoom: 2 }, after.box));
            await P.evaluate(() => { for (const st of document.querySelectorAll('style.v23-gate-hide')) st.remove(); });
            s.expect(!!after.box && after.shown && after.kit.mask === after.kit.want, `after the clip the reused slot (${after.agent}) is in your view for its capture, drawing its own kit`, after);
        }
        // V2.3 (gate, review round 2): what each capture of this step shows (the kit checks above are the per-frame records:
        // instanceKit and kitRep as each replay frame drew the killer; the images are for the eye)
        s.ev('shotNotes', {
            'recap-at-death': 'the death recap as drawn at death (the kill cam held in its 650 ms pending window)',
            killcam: "the kill cam as drawn: the killer's agent named in the overlay, your pilot's ghost ahead; at 480x270 the compact recap covers the killer's body",
            'killcam-killer': `the same clip held on one frame (${kk && kk.t} ms into it) with the recap hidden for the capture: the killer's body from V2.2's over-the-shoulder camera; '-front-crop': that held frame drawn from the evidence camera 2.6 m in front of the killer (the overlay hidden too): the Omen kit as drawn on the killer's slot`,
            'killcam-reused': `the clip after the killer's slot was reused as ${ru.live}: the slot still draws the recorded Omen kit (through V23.bots.kitRep), so it looks like killcam by design; the proof that the kit came through kitRep is the per-frame record (killcamReused: rep, instanceKit mask, kit overrides)`,
            'killcam-reused-killer': `the reused clip held (${kr && kr.t} ms into it), the recap hidden, and its front crop: the recorded Omen kit on a slot whose live agent is ${ru.live}`,
            recap: 'the recap during the kill cam (its compact replay layout at 480x270)',
            'killcam-after-live': `the same slot after the clip, met face to face (the HUD hidden), and its crop: its live agent's kit (${after ? after.agent : ru.live}), not Omen's`
        });
    });
    // ---- 7. a Match round won by you: the MVP card poses your pilot --------------------------------------------------------
    if (STEPS.has(7)) await runStep(P, pilot, 7, 'a Match round won by you: the round MVP card poses your pilot through renderPose', bag, async (s) => {
        await P.evaluate(() => { __G.freeze(false); __G.god(true); tacticalDirector.setGameMode('match'); });
        await P.until(() => { replayDirector.stop(); if (matchMode.phase === 'post' || (matchMode.phase === 'buy' && matchMode.round === 1)) matchMode.phaseEndsAt = performance.now(); return matchMode.phase === 'live' && matchMode.round === 1; }, null, 120000).catch(() => {});
        // the round card's pose cell shows above 520x300 (SCREENS' small-screen rule)
        await P.page.setViewportSize({ width: 800, height: 450 });
        await P.frames(10);   // (the frames before the event at the new size)
        const mk = await mark(P, 'first MVP pose');
        // the card stays up for the checks (its V2.2 timeout cleared as tests/replay-identity.test.js does; the step hides it
        // below exactly as that timeout would: the 'visible' class removed)
        await P.evaluate(() => { const sm = replayDirector.showMvp; replayDirector.showMvp = function (html, ms) { const r = sm.apply(this, arguments); __G.mvpMs = ms || 4500; clearTimeout(this._mvpT); replayDirector.showMvp = sm; return r; }; });
        // every V23.stage.renderPose call SCREENS makes (it looks the function up on V23.stage at each call): its arguments
        // and its answer, so the pose is known to come through the contract's renderPose and to be stopped with renderPose(null)
        await P.evaluate(() => {
            const rp = V23.stage.renderPose, calls = __G.poseCalls = [];
            V23.stage.renderPose = function (a, r, c, ms) { const ok = rp.apply(this, arguments); calls.push({ agent: a, rect: r ? [r.x, r.y, r.width, r.height].map((v) => +(+v).toFixed(1)) : null, clip: c, ms, ok }); return ok; };
            __G.poseUndo = () => { V23.stage.renderPose = rp; };
        });
        const k = await P.evaluate(() => {
            const alive = enemyObjects.filter((x) => x.isActive && !x.hit);
            const r0 = V23.stage._state().stats.renders;
            damageEnemyActor(alive[0], 9999, performance.now(), Date.now(), 'Vandal', 'head');
            for (const e of alive.slice(1)) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Vandal', 'torso');
            return { n: alive.length, r0, phase: matchMode.phase, round: matchMode.round };
        });
        await P.until(() => { const el = document.getElementById('round-mvp'); return el && el.classList.contains('visible'); }, null, 60000).catch(() => {});
        const c = await P.evaluate(() => {
            const el = document.getElementById('round-mvp'), X = V23.replay._state, st = V23.stage._state(), cell = el.querySelector('.mvp-pose'), cr = cell ? cell.getBoundingClientRect() : null;
            return { visible: el.classList.contains('visible'), text: el.innerText, cls: el.classList.contains('v23-pose'), cell: cr ? [cr.x, cr.y, cr.width, cr.height] : null,
                mvp: X.lastMvp ? { who: X.lastMvp.who, agentId: X.lastMvp.agentId, posed: X.lastMvp.posed, score: X.lastMvp.score } : null,
                stage: { active: st.active, mvp: st.ctx.mvp, fig: st.figAgent, clip: st.clip, rect: st.rect, pose: st.pose }, phase: matchMode.phase };
        });
        s.ev('round', { kills: k.n, card: c });
        s.expect(c.visible && /ROUND 1 MVP/.test(c.text) && /YOU/.test(c.text), "V2.2's round card names you", c.text);
        s.expect(c.mvp && c.mvp.who === 'you' && c.mvp.agentId === pilot && c.mvp.posed, 'the round MVP is you, posed', c.mvp);
        s.expect(c.cls && !!c.cell, 'the card shows the pose cell', c);
        s.expect(c.stage.active && c.stage.mvp && c.stage.fig === pilot && c.stage.clip === look.mvp && c.stage.pose && c.stage.pose.clip === look.mvp, `the stage poses your pilot in its look's MVP clip (${look.mvp})`, c.stage);
        await P.until(() => document.getElementById('round-mvp').getAnimations().length === 0, null, 30000).catch(() => {});
        await P.frames(3);
        const drawn = await P.evaluate((r0) => { const s = V23.stage._state(), cell = document.querySelector('#round-mvp .mvp-pose'), cr = cell ? cell.getBoundingClientRect() : null; return { rect: s.rect, cell: cr ? [cr.x, cr.y, cr.width, cr.height] : null, passes: s.stats.renders - r0, draws: s.stats.lastDraws }; }, k.r0);
        s.expect(drawn.passes > 0 && drawn.draws > 0, `the stage pass draws the figure (${drawn.passes} passes, ${drawn.draws} draws)`);
        s.expect(drawn.cell && [drawn.rect.x, drawn.rect.y, drawn.rect.w, drawn.rect.h].every((v, i) => Math.abs(v - drawn.cell[i]) < 1), "the stage draws in the card's cell", drawn);
        // (the card settled: its V2.2 slide-in over, so the cell's rect is the settled rect SCREENS measured)
        const pc = await P.evaluate(() => __G.poseCalls.slice());
        const p0 = pc[0];
        s.ev('renderPose', pc);
        s.expect(!!p0 && p0.agent === pilot && p0.clip === look.mvp && p0.ok === true && p0.ms > 0 && !!p0.rect && !!drawn.cell && p0.rect.every((v, i) => Math.abs(v - drawn.cell[i]) < 1.5),
            `the pose comes through V23.stage.renderPose(${pilot}, the cell's rect, ${look.mvp}, ms), which answers true`, pc);
        await firstEvent(P, s, mk, 3);
        // the clip's last frame held: the pose run to its end on the stage's ticked clock, then frames drawn
        const held = await P.evaluate(() => {
            V23.stage._manual(true);
            let n = 0;
            while (n++ < 600) { const p = V23.stage._state().pose; if (!p || p.t >= p.dur + 0.2) break; V23.stage._step(1 / 60); }
            V23.stage._manual(false);
            const s = V23.stage._state();
            return { pose: s.pose, clip: s.clip, b: JSON.stringify(V23.stage._pose().bones) };
        });
        await P.frames(3);
        const held2 = await P.evaluate(() => { const s = V23.stage._state(); return { b: JSON.stringify(V23.stage._pose().bones), active: s.active, mvp: s.ctx.mvp, draws: s.stats.lastDraws, clip: s.clip, renders: s.stats.renders }; });
        s.expect(held.pose && held.pose.t >= held.pose.dur && held2.active && held2.mvp && held2.clip === look.mvp && held2.draws > 0 && held.b === held2.b, "after the clip, its last frame is held while the card stays", { t: held.pose && held.pose.t, dur: held.pose && held.pose.dur, same: held.b === held2.b });
        await P.shot(s, 'mvp-card');
        // the card hides (what V2.2's timeout does): the pose stops, the stage closes, 0 stage passes
        s.ev('cardTimeoutMs', await P.evaluate(() => __G.mvpMs || null));
        await P.evaluate(() => replayDirector.mvpEl.classList.remove('visible'));
        await P.frames(3);
        const shut = await P.evaluate(() => { const s = V23.stage._state(); return { active: s.active, mvp: s.ctx.mvp, renders: s.stats.renders, cell: !!document.querySelector('#round-mvp .mvp-pose') }; });
        await P.frames(3);
        const shut2 = await P.evaluate(() => V23.stage._state().stats.renders);
        s.expect(!shut.active && !shut.mvp && !shut.cell && shut2 === shut.renders, `the card hidden: the pose stopped, the stage closed, 0 stage passes (${shut2 - shut.renders})`, shut);
        const pc2 = await P.evaluate(() => { const c = __G.poseCalls.slice(); __G.poseUndo(); return c; });
        s.expect(pc2.length >= 2 && pc2[pc2.length - 1].agent === null, 'the card hidden: SCREENS stops the pose with renderPose(null)', pc2);
        await P.page.setViewportSize({ width: VW, height: VH });
        await P.evaluate(() => { __G.god(false); tacticalDirector.setGameMode('wave'); });
        await P.frames(3);
    });
}
