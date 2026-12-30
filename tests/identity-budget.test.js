'use strict';
// V2.3 identity budget (design 17.1; the coordinator's test). WP1 ships the skeleton: one boot checks that the build
// compiles nothing after the warm-up, has no first-use stalls, carries the V2.3 namespace with every V23.CONTRACT
// function (and no public function outside it), runs the boot hooks in V23.CONTRACT.bootOrder, and has the three new
// settings with their defaults (also for an older save that lacks them or holds an unknown value). The measures the
// design names arrive with the packages that make them non-trivial; they are listed below as todo tests:
//  - draw deltas against the formula, identity off vs on, in one page;
//  - glBufferDataBytes per event;
//  - the CPU ratio within hifi-kit's BUDGET.cpuSlack;
//  - zero Math.random calls while any V23 function is on the stack (every V23 function wrapped with a flag) over
//    600 driven frames of casts, windups, deaths and previews;
//  - hitch probes with stalls 0: first cast per Sage/Omen slot, first bot in a new chunk, first variant, first killcam,
//    MVP, showroom open, rapid switching.
// V2.3 (EP-B): and the staged builder (design 2.5 and 15), on a boot with the start screen: H2 builds only the kit superset
// and the active agent's first-person set (no upload draw); the boot tail builds the active agent's show and world LODs
// in frame 1; the menu's frames build every other agent's first-person set (each drawn by the rest-set path) and every
// show LOD, so play's start finds nothing to flush; each staged step sends at most 256 KB through gl.bufferData (spied),
// the boot tail as well, and each unit takes at most its budget + 1 ms, but for the units named as unsplittable (PARTS'
// expansion of a look: a figure's 'expand' unit and a first-person set's 'arm' unit, V23.parts.fpArms), which take at
// most 10 ms (reported apart); never a step in unpaused combat. A unit over its bound in the run is measured again on its
// own (the same agent's set or figure built again, up to 3 times): a unit fails only when every measurement is over
// (wall-clock time also counts the machine's preemption and the garbage collector, which are not the unit's work).
// V2.3 (EP-B, review 1): a boot that skips the start screen builds and draws the other agents' sets in the warm-up (the
// flush 'boot', before the first frame), so play's first frames send nothing; and the first switch-on after an
// identity-off boot (the pill clicked in the start screen) sends at most 256 KB a frame, and so do the staged steps that
// finish it (the show and world LODs, the other agents' sets).
// V2.3 (E11b): the boot tail is split: frame 1 holds the world LOD whole and the show LOD follows within the upload window
// (agent-roster runs every agent's tail; here the boot agent's, as the boot runs it). V2.3 (E11, fix round): and the start
// screen's own path with a boot agent over 256 KB (Omen): its stage builds the show LOD in frame 1's task, and the record,
// gl.bufferData and the window agree frame by frame.
// V2.3 (EP-B, review 2): every frame, the switch-on's included, sends at most 256 KB (round 2 excused the cast set's
// shared pose buffer, 423 KB in one frame: it is two vertex attributes and an index, now sent a frame apart), and so does
// every run of three frames in a row (the window: an event's frame and the two after, design 15's 'per event');
// a switch-on whose staged state ends before the other agents' sets are built builds nothing in live play (no flush:
// round 2 built them all at play's first frame, 40-356 ms and about 620 KB), an agent applied in play builds and draws
// its own set alone (FP's fallback, counted in lateSets), and the rest are built in the next staged state.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { boot, closeBrowser, programState, GAME_FILE } = require('./harness');

after(closeBrowser);

const DEFAULTS = { agentIdentity: 'on', weaponAnims: 'v23', botUtility: 'classic' };
// V2.7.3 (§37): Ultra Realism warms at boot only when that tier is on at start, otherwise once on its first selection.
// Its warm-up is what makes these two boot calls on a medium boot (H15.2, H22.9), so on such builds they leave the boot
// order and are checked, in the contract's order, at the first selection instead
const ULTRA_HOOKS = ['fp.reapply', 'bots.onTier'];
const ultraIsLazy = (evaluate) => evaluate(() => typeof ultraRealism !== 'undefined' && ultraRealism._warmed === false);
const atBoot = (bootOrder, lazy) => (lazy ? bootOrder.filter((k) => !ULTRA_HOOKS.includes(k)) : bootOrder);

// Before any game script: an older save, and a recorder around every V23 module function. `var V23 = {}` assigns
// through the accessor below, so each module the blocks attach (and each function added to one later, as BOTMOTION
// does to V23.bots) is wrapped. Calls made straight from the hook lines (not from inside another V23 function) are
// recorded in order until the first frame's stage.update (H5). V2.3 (EP-A): opts.countRandom also counts Math.random calls
// while window.__rand.on is set (the C2 test below).
function initPage(opts) {
    if (opts && opts.countRandom) {
        const real = Math.random;
        window.__rand = { n: 0, on: false };
        Math.random = function () { if (window.__rand.on) window.__rand.n++; return real(); };
    }
    try {
        localStorage.setItem('valorant_v16_ls_consent', 'true');
        // no agentIdentity or weaponAnims (saved before V2.3), and a botUtility value the build does not know
        localStorage.setItem('valorant_v16_user_settings', JSON.stringify({ localStorageEnabled: true, showDamageNumbers: false, botUtility: 'bogus' }));
    } catch (e) {}
    const calls = [];
    window.__v23Calls = calls;
    let open = true, depth = 0;
    const wrapped = new WeakSet();
    const wrapFn = (mod, k, f) => {
        if (typeof f !== 'function') return f;
        const w = function () {
            if (open && depth === 0) { if (mod + '.' + k === 'stage.update') open = false; else calls.push(mod + '.' + k); }
            if (window.__v23Late && depth === 0) window.__v23Late.push(mod + '.' + k);
            depth++;
            try { return f.apply(this, arguments); } finally { depth--; }
        };
        w.__v23Orig = f;
        return w;
    };
    const wrapMod = (mod, o) => {
        if (!o || typeof o !== 'object' || wrapped.has(o)) return o;
        for (const k of Object.keys(o)) o[k] = wrapFn(mod, k, o[k]);
        const p = new Proxy(o, { set(t, k, v) { t[k] = wrapFn(mod, k, v); return true; } });
        wrapped.add(p);
        return p;
    };
    let store;
    Object.defineProperty(window, 'V23', {
        configurable: true,
        get() { return store; },
        set(v) {
            store = new Proxy(v, { set(t, k, val) { t[k] = (k === 'CONTRACT' || k === 'looks' || !val || typeof val !== 'object') ? val : wrapMod(k, val); return true; } });
        }
    });
}

test('identity budget skeleton: programs equal the watermark, no stalls, the contract and boot order, the V2.3 settings', { timeout: 420000 }, async () => {
    const { errors, frames, evaluate, page } = await boot({ initScript: initPage });
    await frames(30);
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark, 'no shader compiles after the warm-up');
    assert.equal(stalls, 0, 'no first-use stalls');
    const s = await evaluate(() => ({
        user: { agentIdentity: game.userSettings.agentIdentity, weaponAnims: game.userSettings.weaponAnims, botUtility: game.userSettings.botUtility },
        defaults: { agentIdentity: DEFAULT_USER_SETTINGS.agentIdentity, weaponAnims: DEFAULT_USER_SETTINGS.weaponAnims, botUtility: DEFAULT_USER_SETTINGS.botUtility },
        olderSaveLoaded: game.userSettings.showDamageNumbers === false,
        pills: ['agent-identity', 'weapon-anims', 'bot-utility'].map((k) => {
            const a = document.querySelector(`#setting-${k}-pills .settings-pill-opt.active`);
            return a ? a.textContent.trim() : null;
        }),
        ns: typeof V23 === 'object' && !!V23.CONTRACT && V23.CONTRACT.version,
        indirections: [soundFX._rand, soundFX._out, fxKit._rng]
    }));
    assert.deepEqual(s.user, DEFAULTS, 'game.userSettings has the defaults (the older save lacked two keys and held an unknown botUtility)');
    assert.deepEqual(s.defaults, DEFAULTS, 'DEFAULT_USER_SETTINGS');
    assert.ok(s.olderSaveLoaded, 'the older save itself still loads');
    assert.deepEqual(s.pills, ['ON', 'V2.3', 'CLASSIC'], 'the pills show the defaults');
    assert.equal(s.ns, 1, 'V23 and contract v1');   // V2.3 (contract v1): frozen at the M1 gate (item C3)
    assert.deepEqual(s.indirections, [null, null, null], 'soundFX._rand, soundFX._out and fxKit._rng are null by default');

    // The booted page against V23.CONTRACT: every function present, no public function outside it, fields typed as
    // the contract's stub values, the shared helpers present
    const c = await evaluate(() => {
        const C = V23.CONTRACT, problems = [];
        for (const [mod, fns] of Object.entries(C.api)) {
            const m = V23[mod];
            if (!m || typeof m !== 'object') { problems.push(`V23.${mod} missing`); continue; }
            for (const fn of Object.keys(fns)) if (typeof m[fn] !== 'function') problems.push(`V23.${mod}.${fn} is not a function`);
            for (const k of Object.keys(m)) if (typeof m[k] === 'function' && !(k in fns) && k[0] !== '_') problems.push(`V23.${mod}.${k} is public but not in V23.CONTRACT.api (private members start with _)`);
        }
        for (const [k, v] of Object.entries(C.fields)) {
            const [mod, f] = k.split('.');
            if (!V23[mod] || typeof V23[mod][f] !== typeof v) problems.push(`V23.${k} should be a ${typeof v}`);
        }
        for (const h of Object.keys(C.helpers)) if (typeof V23[h] !== 'function') problems.push(`V23.${h} is not a function`);
        // V23.seeded on the page: the stream for the call, restored after, and no shared fallback stream
        const r = V23.rand(5);
        let inside = null, noRng = false;
        V23.seeded(() => { inside = [fxKit._rng === r, soundFX._rand === r]; }, r);
        try { V23.seeded(() => 0); } catch (e) { noRng = e instanceof TypeError; }
        return { problems, inside, noRng, after: [fxKit._rng, soundFX._rand], bootOrder: C.bootOrder.slice(), calls: window.__v23Calls.slice() };
    });
    assert.deepEqual(c.problems, []);
    assert.deepEqual(c.inside, [true, true], 'V23.seeded puts the stream on fxKit._rng and soundFX._rand');
    assert.ok(c.noRng, 'V23.seeded without a stream throws');
    assert.deepEqual(c.after, [null, null], 'and restores them');
    // The hooks that run during boot, in the contract's order (the first call of each, made from a hook line)
    const first = [];
    for (const k of c.calls) if (first.indexOf(k) < 0) first.push(k);
    const lazy = await ultraIsLazy(evaluate);
    assert.deepEqual(first, atBoot(c.bootOrder, lazy), 'boot order (V23.CONTRACT.bootOrder)');

    // The pills save like the others and change nothing else (the stubs ignore them in WP1)
    const r = await evaluate(() => {
        document.querySelector('#setting-agent-identity-pills [data-agentidentity="off"]').click();
        document.querySelector('#setting-weapon-anims-pills [data-weaponanims="classic"]').click();
        document.querySelector('#setting-bot-utility-pills [data-botutility="agent"]').click();
        const saved = JSON.parse(localStorage.getItem('valorant_v16_user_settings') || '{}');
        const out = { saved: [saved.agentIdentity, saved.weaponAnims, saved.botUtility], now: [game.userSettings.agentIdentity, game.userSettings.weaponAnims, game.userSettings.botUtility] };
        document.querySelector('#setting-agent-identity-pills [data-agentidentity="on"]').click();
        document.querySelector('#setting-weapon-anims-pills [data-weaponanims="v23"]').click();
        document.querySelector('#setting-bot-utility-pills [data-botutility="classic"]').click();
        return out;
    });
    assert.deepEqual(r.saved, ['off', 'classic', 'agent'], 'saved');
    assert.deepEqual(r.now, ['off', 'classic', 'agent']);
    await frames(10);
    assert.deepEqual(await programState(page), [watermark, watermark, 0], 'switching the V2.3 pills compiles nothing');
    if (lazy) {
        const u = await evaluate(() => {
            // the calls made by the warm-up itself (the profile change before it switches the hands and bodies too)
            const warm = ultraRealism.warm;
            let calls = null;
            ultraRealism.warm = function () { window.__v23Late = []; try { return warm.apply(this, arguments); } finally { calls = window.__v23Late; window.__v23Late = null; } };
            try { qualityController.setManual('ultraRealism'); } finally { ultraRealism.warm = warm; }
            return { calls, warmed: ultraRealism._warmed, active: ultraRealism.active };
        });
        assert.ok(u.calls && u.warmed && u.active, 'the first selection warms Ultra Realism');
        const at = ULTRA_HOOKS.map((k) => u.calls.indexOf(k));
        assert.ok(at[0] >= 0 && at[1] > at[0], `its hooks run then, in the contract's order (${ULTRA_HOOKS.join(', ')} at ${at.join(', ')}: ${u.calls.join(' ')})`);
        await frames(3);
        const [p2, w2, s2] = await programState(page);
        assert.deepEqual([p2, s2], [w2, 0], 'and its warm-up leaves nothing to compile');
    }
    assert.deepEqual(errors, []);
});

// V2.3 (EP-A, C2): a role block registers its custom modules at load with agentParts.define, above the entry that names
// them. Proof on a copy of the build made here (never committed, deleted after): a neutral test module (a box at the belt)
// defined at load in LOOKS-SENTINELS and named by Sage's entry. The boot order stays the contract's (agentParts.define
// reaches PARTS' closure, not the recorded V23.parts.define), the module is registered and the roster validates, the
// boot compiles nothing new, and building the look takes no Math.random draw (its objects come from the pool).
// V2.3 (EP-A, review 1): the copy is made at one stable anchor, the start of Sage's defineAgentLook call: the probe's
// define goes right above it, with a load-time wrapper around defineAgentLook that hands it a JSON copy of Sage's entry
// plus one equipment row naming the probe (every other entry passes through as it is). Sage's own text is not matched,
// so a change to her entry leaves this test alone.
test('a custom module defined at load with agentParts.define keeps the boot order and builds quietly (C2)', { timeout: 300000 }, async () => {
    const SRC = fs.readFileSync(GAME_FILE, 'utf8');
    const anchor = "        defineAgentLook('sage', {\n";
    assert.equal(SRC.split(anchor).length, 2, 'Sage\'s entry is found once');
    const probe = "        if (!agentParts.define('zzBudgetProbe', function (cx, p, slot) { cx.add({ prim: 'box', size: [0.04, 0.04, 0.04], at: [0, 0.99, -0.2], bone: 0, slot: slot }); })) throw new Error('zzBudgetProbe taken');\n" +
        "        defineAgentLook = (function (def0) { return function (id, def) { if (id === 'sage') { def = JSON.parse(JSON.stringify(def)); def.equipment = def.equipment.concat([{ m: 'zzBudgetProbe', at: 'belt', slot: 'trim' }]); } return def0(id, def); }; })(defineAgentLook);\n";
    const copy = SRC.replace(anchor, probe + anchor);
    assert.equal(copy.length, SRC.length + probe.length, 'the copy is the build plus the probe lines');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v23-c2-'));
    const file = path.join(dir, 'game.html');
    fs.writeFileSync(file, copy);
    try {
        const { errors, frames, evaluate, page } = await boot({ file, initScript: initPage, initArg: { countRandom: true } });
        await frames(30);
        const [programs, watermark, stalls] = await programState(page);
        const r = await evaluate(() => {
            const L = V23.core.resolve('sage');
            const out = { bootOrder: V23.CONTRACT.bootOrder.slice(), calls: window.__v23Calls.slice(), registered: typeof V23.parts.library.custom.zzBudgetProbe === 'function',
                taken: agentParts.define('zzBudgetProbe', function () {}), named: L.equipment.filter((e) => e.m === 'zzBudgetProbe').length, validate: V23.core.validate(),
                last: JSON.stringify(AGENT_LOOKS.sage.equipment[AGENT_LOOKS.sage.equipment.length - 1]) };
            const misses = V23.parts.stats.poolMisses;
            window.__rand.n = 0; window.__rand.on = true;
            const built = ['show', 'world', 'body'].map((t) => { const f = V23.parts.figure(L, t), v = f.userData.v23.stats.vertices; V23.parts._release(f); return v; });
            out.rand = window.__rand.n;
            window.__rand.on = false;
            out.misses = V23.parts.stats.poolMisses - misses;
            out.built = built;
            out.box = V23.parts._prims(L, 'show').prims.filter((s) => s.prim === 'box' && s.size && s.size[0] === 0.04 && s.at.join() === '0,0.99,-0.2').length;
            return out;
        });
        const first = [];
        for (const k of r.calls) if (first.indexOf(k) < 0) first.push(k);
        assert.deepEqual(first, atBoot(r.bootOrder, await ultraIsLazy(evaluate)), 'boot order (V23.CONTRACT.bootOrder) with a custom module defined at load');
        assert.ok(r.registered, 'the module is registered');
        assert.equal(r.named, 1, 'Sage\'s entry names it once');
        assert.equal(r.last, '{"m":"zzBudgetProbe","at":"belt","slot":"trim"}', 'as the row the wrapper added last');
        assert.equal(r.taken, false, 'a second define of the name is refused');
        assert.deepEqual(r.validate, [], 'the roster validates');
        assert.equal(r.box, 1, 'the module\'s box is in the expanded look');
        assert.ok(r.built.every((v) => v > 0), 'show, world and body built: ' + r.built.join(', '));
        assert.equal(r.rand, 0, 'building the look takes no Math.random draw');
        assert.equal(r.misses, 0, 'and its objects came from the pool');
        assert.equal(programs, watermark, 'no shader compiles after the warm-up');
        assert.equal(stalls, 0, 'no first-use stalls');
        assert.deepEqual(errors, []);
    } finally {
        await closeBrowser();
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('draw deltas against the formula, identity off vs on in one page', { todo: 'WP12: needs the identity build (WP2, WP4, WP6)' }, () => {});
test('glBufferDataBytes per event', { todo: 'WP12' }, () => {});
test("CPU ratio within hifi-kit's BUDGET.cpuSlack", { todo: 'WP12' }, () => {});
test('zero Math.random while any V23 function runs, over 600 driven frames', { todo: 'WP12: wraps every V23 function with a flag' }, () => {});
test('hitch probes: first cast per Sage/Omen slot, first bot in a new chunk, first variant, first killcam, MVP, showroom open, rapid switching', { todo: 'WP12' }, () => {});

// V2.3 (EP-B): the staged builder's units, uploads and order on a boot with the start screen (see the header)
const UNSPLIT = ['fig:expand', 'fp:arm'], UNSPLIT_MS = 10;
function initStaged(off) {
    try { localStorage.setItem('valorant_v16_ls_consent', 'true'); } catch (e) {}
    if (off) { try { const k = 'valorant_v16_user_settings'; const o = JSON.parse(localStorage.getItem(k) || '{}'); o.agentIdentity = 'off'; localStorage.setItem(k, JSON.stringify(o)); } catch (e) {} }
    const R = window.__staged = { inStep: false, steps: [], bytes: 0, h2: null, tailAt: -1, tailBytes: -1, tail: [], sw: [], play: [], all: [] };
    // gl.bufferData bytes inside a staged step (WebGL1 and 2 alike)
    for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
        if (!C) continue;
        const f = C.prototype.bufferData;
        C.prototype.bufferData = function (t, data) { if (R.inStep && data && typeof data === 'object' && data.byteLength) R.bytes += data.byteLength; return f.apply(this, arguments); };
    }
    let store;
    Object.defineProperty(window, 'V23', { configurable: true, get() { return store; }, set(v) {
        store = new Proxy(v, { set(t, k, val) {
            if (k === 'core' && val && typeof val.stagedStep === 'function') {
                const step = val.stagedStep, init = val.init;
                val.init = function () {
                    const u0 = val.stats.uploads;
                    const r = init.apply(this, arguments);
                    R.h2 = { uploads: val.stats.uploads - u0, built: val.stats.built, fp: V23.fp.state.built, sets: V23.fp.state.setsDrawn.slice(), tail: val.stats.tailPending, queuedFp: val.stats.queue.filter((q) => q.endsWith('|fp')).length };
                    return r;
                };
                val.stagedStep = function () {
                    const tail = val.stats.tailPending, sw = val.stats.switching, st0 = val.stats.steps, n0 = sw && val.stats.switchOn ? val.stats.switchOn.frames.length : 0;
                    R.bytes = 0; R.inStep = true;
                    let r;
                    try { r = step.apply(this, arguments); } finally { R.inStep = false; }
                    // (V2.3 (E11b): every step of the boot tail, [frame, bytes]: the world LOD in frame 1, the show LOD after it)
                    if (tail) { R.tail.push([frameIndex, R.bytes]); if (val.stats.tail && R.tailAt < 0) { R.tailAt = frameIndex; R.tailBytes = R.bytes; } }
                    else if (sw) { const f = val.stats.switchOn.frames[n0]; if (f) R.sw.push({ unit: f.unit, ms: f.ms, bytes: R.bytes, est: f.bytes, f: frameIndex }); }
                    else if (r) { const ls = val.stats.lastStep; R.steps.push({ ms: ls.ms, units: ls.units, budget: ls.budget, maxUnitMs: ls.maxUnitMs, beforeLast: ls.beforeLast, longest: ls.longest, bytes: R.bytes, est: ls.bytes, waited: ls.waited, key: ls.key, state: val.stats.state, done: val.stats.steps - st0, f: frameIndex }); }
                    else if (!val.stats.state) R.play.push(R.bytes);   // (a step in play: nothing to do, nothing sent)
                    // V2.3 (EP-B, review 2): every step's bytes with its frame (the three-frame window)
                    if (R.bytes > 0) R.all.push([frameIndex, R.bytes]);
                    return r;
                };
            }
            t[k] = val; return true;
        } });
    } });
}

// V2.3 (EP-B, review 2): the staged builder's bytes over every run of three frames in a row ([frame, bytes] per step)
function windows(all) {
    const by = new Map();
    for (const [f, b] of all) by.set(f, (by.get(f) || 0) + b);
    const out = [];
    for (const f of by.keys()) { let b = 0; for (let k = 0; k < 3; k++) b += by.get(f + k) || 0; out.push([f, b]); }
    return out;
}

test('staged builder (EP-B): H2 and the boot tail; the menu builds every first-person set and show LOD; at most 256 KB a step; units within budget + 1 ms', { timeout: 600000 }, async () => {
    const { errors, evaluate, page } = await boot({ menu: true, initScript: initStaged });
    const h2 = await evaluate(() => Object.assign({}, __staged.h2, { tailRec: V23.core.stats.tail, tailBytes: __staged.tailBytes, tailSteps: __staged.tail.slice(), active: game.activeAgent, n: AGENT_ORDER.length }));
    assert.deepEqual([h2.fp, h2.uploads, h2.sets.length, h2.tail, h2.queuedFp, Object.keys(h2.built)], [true, 0, 1, true, h2.n - 1, []],
        'H2: the active agent\'s first-person set built (its draw left to the warm-up), no upload draw, the other agents\' sets queued, no LOD built (the boot tail waits)');
    assert.ok(h2.tailRec && h2.tailRec.frame <= 1, `the boot tail ran in frame 1, before the menu's first render (${JSON.stringify(h2.tailRec)})`);
    // V2.3 (EP-B, review 1): the tail's frame sends at most 256 KB too (design 15)
    assert.ok(h2.tailBytes > 0 && h2.tailBytes <= 256 * 1024, `the boot tail's frame sent ${h2.tailBytes} B through gl.bufferData (at most 256 KB)`);
    // V2.3 (E11b): the tail split: frame 1 holds the world LOD whole, the show LOD follows within the upload window (every tail
    // step at most 256 KB as gl.bufferData saw it; three frames in a row: the window check below). V2.3 (M2 integration):
    // stub-era expectation updated: jett's role-default stub fit 256 KB in all (225,972 B), so its tail ended in frame 1 with
    // nothing forced; jett's full look (WP13) sends 264,720 B, so the tail splits as Omen's does (the E11 test below): the
    // start screen's stage takes the show LOD in frame 1's task, held hidden until the window sends its rest. Either way every
    // tail frame and every three tail frames in a row stay at most 256 KB
    const T = h2.tailRec;
    assert.ok(T.done && T.world > 0 && T.frames[0][0] === T.frame && T.frames[0][1] >= T.world && T.world + T.show === T.bytes, `the world LOD whole in the tail's first frame, then the show LOD (${JSON.stringify(T)})`);
    assert.deepEqual(h2.tailSteps.filter(([, b]) => b > 256 * 1024), [], `every boot tail step at most 256 KB (${JSON.stringify(h2.tailSteps)})`);
    if (T.bytes <= 256 * 1024) assert.deepEqual([T.frames.length, T.forced], [1, null], `${h2.active}'s tail fits frame 1 (${T.bytes} B): nothing waited or was forced`);
    else {
        assert.ok(T.frames.length > 1 && T.forced === h2.active + '|show' && T.held === T.frame && T.shown > T.held,
            `${h2.active}'s tail passes 256 KB (${T.bytes} B): split over the window, the stage's show LOD held until its last chunk (${JSON.stringify(T)})`);
    }
    assert.deepEqual(T.frames.filter(([, b]) => b > 256 * 1024), [], `every boot tail frame at most 256 KB (${JSON.stringify(T.frames)})`);
    assert.deepEqual(windows(T.frames).filter(([, b]) => b > 256 * 1024), [], `every three boot tail frames in a row at most 256 KB (${JSON.stringify(T.frames)})`);
    assert.equal(h2.tailSteps.filter(([, b]) => b > 0).reduce((a, [, b]) => a + b, 0), T.bytes, 'gl.bufferData in the tail steps equals the tail\'s own count');
    // the menu: every queued first-person set and show LOD built by the staged builder (no flush: play has not started)
    await page.waitForFunction(() => V23.core.stats.queue.length === 0 && !V23.core.stats.job, null, { timeout: 480000, polling: 200 });
    const r = await evaluate(() => {
        const s = V23.core.stats, built = s.built;
        return { menu: mainMenu.open, flush: s.flush, sets: V23.fp.state.setsDrawn.length, rest: V23.fp.state.restDrawn, late: V23.fp.state.lateSets, shows: AGENT_ORDER.filter((id) => (built[id] || []).indexOf('show') >= 0).length,
            world: (built[game.activeAgent] || []).indexOf('world') >= 0, steps: __staged.steps, yields: s.yields, waits: s.waits, all: __staged.all.slice() };
    });
    assert.deepEqual([r.menu, r.flush, r.sets, r.rest, r.late, r.shows, r.world], [true, null, h2.n, h2.n - 1, 0, h2.n, true],
        'the menu\'s staged frames built and drew every other agent\'s first-person set (no flush) and every show LOD');
    const steps = r.steps;
    assert.ok(steps.length > 10, `staged steps recorded (${steps.length})`);
    const KB = 256 * 1024;
    const big = steps.filter((s) => s.bytes > KB);
    assert.deepEqual(big.map((s) => `${s.key} ${s.bytes} B`), [], 'every staged step sends at most 256 KB through gl.bufferData (design 15)');
    // V2.3 (EP-B, review 2): and every three frames in a row (the boot tail's frame included)
    const win = windows(r.all);
    assert.ok(win.length > 10, `staged frames that sent (${win.length})`);
    assert.deepEqual(win.filter(([, b]) => b > KB).map(([f, b]) => `frames ${f}-${f + 2}: ${b} B`), [], 'every three frames in a row send at most 256 KB (design 15 per event)');
    // V2.3 (EP-B, review 1): a unit's bound: its budget + 1 ms, or UNSPLIT_MS for a unit that cannot split
    const bound = (s) => (UNSPLIT.indexOf(s.longest) >= 0 ? UNSPLIT_MS : s.budget + 1);
    const slow = steps.filter((s) => s.maxUnitMs > bound(s)).map((s) => Object.assign({}, s, { bound: bound(s) }));
    // the units over their bound in the run, measured again on their own: the best of up to 3
    const again = slow.length ? await evaluate((list) => {
        const out = [];
        for (const s of list) {
            const bar = s.key.indexOf('|'), id = s.key.slice(0, bar), tier = s.key.slice(bar + 1), best = { ms: Infinity, kind: s.longest };
            for (let k = 0; k < 3 && best.ms > s.bound; k++) {
                let worst = 0;
                const time = (kind, fn) => { const t = performance.now(), r = fn(); if (kind === s.longest) worst = Math.max(worst, performance.now() - t); return r; };
                if (tier === 'fp') {
                    V23.core.define(id, JSON.parse(JSON.stringify(AGENT_LOOKS[id])));   // a new look: its set is built again
                    const J = V23.fp._job(id);
                    if (!J) break;
                    let done = false;
                    while (!done) { const kind = 'fp:' + J.unit; done = time(kind, () => J.step()); }
                    if (J.group) time('upload', () => V23.core.uploadDraw(J.group));
                    J.drawn();
                } else {
                    const look = V23.core.resolve(id), J = V23.parts._job(look, tier, id);
                    let done = false;
                    while (!done) { const kind = 'fig:' + (J.phase === 0 ? 'expand' : J.phase === 1 ? 'fill' : 'assemble'); done = time(kind, () => V23.parts._jobStep(J)); }
                    time('upload', () => V23.core.uploadDraw(J.root));
                    V23.parts._release(J.root);
                }
                best.ms = Math.min(best.ms, worst);
            }
            out.push({ key: s.key, kind: s.longest, run: +s.maxUnitMs.toFixed(2), again: +best.ms.toFixed(2), budget: s.budget, bound: s.bound });
        }
        return out;
    }, slow.map((s) => ({ key: s.key, longest: s.longest, maxUnitMs: s.maxUnitMs, budget: s.budget, bound: s.bound }))) : [];
    if (again.length) console.log('# EPB staged: units over their bound in the run, measured again on their own: ' + JSON.stringify(again));
    const over = again.filter((a) => !(a.again <= a.bound));
    const split = over.filter((a) => UNSPLIT.indexOf(a.kind) < 0), unsplit = over.filter((a) => UNSPLIT.indexOf(a.kind) >= 0);
    assert.deepEqual(split.map((a) => `${a.key} ${a.kind} ${a.run} ms in the run, ${a.again} ms on its own (budget ${a.budget.toFixed(2)})`), [], 'every splittable unit within its budget + 1 ms');
    assert.deepEqual(unsplit.map((a) => `${a.key} ${a.kind} ${a.run} ms in the run, ${a.again} ms on its own`), [], `every unit that cannot split (${UNSPLIT.join(', ')}) within ${UNSPLIT_MS} ms`);
    const un = steps.filter((s) => UNSPLIT.indexOf(s.longest) >= 0);
    console.log('# EPB staged: the units that cannot split, longest in the run: ' + JSON.stringify(UNSPLIT.map((k) => [k, Math.max(0, ...un.filter((s) => s.longest === k).map((s) => +s.maxUnitMs.toFixed(2)))])));
    const late = steps.filter((s) => s.units > 1 && s.beforeLast >= s.budget);
    assert.equal(late.length, 0, 'no step starts a unit once its budget is spent');
    const byKind = {};
    for (const s of steps) { const k = s.longest; const b = byKind[k] = byKind[k] || { n: 0, max: 0 }; b.n++; b.max = Math.max(b.max, s.maxUnitMs); }
    console.log('# EPB staged: ' + steps.length + ' steps, longest unit by kind ' + JSON.stringify(Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, { n: v.n, max: +v.max.toFixed(2) }]))) +
        ', max bytes a step ' + Math.max(...steps.map((s) => s.bytes)) + ', waits ' + r.waits + ', yields ' + r.yields + ', tail ' + JSON.stringify(h2.tailRec));
    // play starts: nothing left to flush; the staged builder never steps in unpaused combat
    const play = await evaluate(() => {
        mainMenu.hide();
        const s0 = V23.core.stats.steps, n0 = __staged.steps.length;
        let any = false;
        for (let i = 0; i < 50; i++) any = V23.core.stagedStep(3) || any;
        return { flush: V23.core.stats.flush, any, steps: V23.core.stats.steps - s0, recorded: __staged.steps.length - n0, state: V23.core.stats.state };
    });
    assert.deepEqual([play.flush, play.any, play.steps, play.recorded, play.state], [null, false, 0, 0, 0], 'play\'s start finds nothing to flush; no step in unpaused combat');
    const [programs, watermark, stalls] = await programState(page);
    assert.deepEqual([programs, stalls], [watermark, 0], 'programs == watermark, no stalls');
    assert.deepEqual(errors, []);
});

// V2.3 (EP-B, review 1): a boot that skips the start screen (the harness's default, as Skip Menu On Start): the other
// agents' first-person sets are built and drawn in the warm-up (the flush 'boot', before the first frame, behind the
// loading screen), the boot tail's frame sends at most 256 KB, and play's first frames send nothing and flush nothing
test('staged builder (EP-B): a boot that skips the start screen draws every first-person set in the warm-up; play\'s first frames send nothing', { timeout: 600000 }, async () => {
    const { errors, evaluate, frames, page } = await boot({ initScript: initStaged });
    await frames(20);
    const r = await evaluate(() => ({ flush: V23.core.stats.flush, tail: V23.core.stats.tail, tailBytes: __staged.tailBytes, sets: V23.fp.state.setsDrawn.length, n: AGENT_ORDER.length, left: V23.core.stats.fpLeft,
        late: V23.fp.state.lateSets, glTail: __staged.tail.filter(([, b]) => b > 0), play: __staged.play.slice(), steps: __staged.steps.length, state: V23.core.stats.state, started: mainMenu.started, open: mainMenu.open }));
    assert.deepEqual([r.started, r.open, r.state], [true, false, 0], 'in play');
    assert.deepEqual([r.flush && r.flush.why, r.flush && r.flush.frame, r.flush && r.flush.sets, r.sets, r.left, r.late], ['boot', 0, r.n - 1, r.n, 0, 0], `the warm-up built and drew the other agents' sets, before the first frame (${JSON.stringify(r.flush)})`);
    assert.ok(r.tail && r.tail.frame === 1 && r.tailBytes > 0 && r.tailBytes <= 256 * 1024, `the boot tail in frame 1, at most 256 KB (${r.tailBytes} B, ${JSON.stringify(r.tail)})`);
    // V2.3 (E11b): in play as well, the world LOD first and whole. V2.3 (M2 integration): stub-era expectation updated:
    // jett's role-default stub fit frame 1; its full look (264,720 B) does not, so the show LOD's rest follows within the
    // window (no stage here: nothing forced). Every tail frame and every three in a row at most 256 KB, as GL saw them
    const KB = 256 * 1024, TF = r.tail.frames;
    assert.ok(r.tail.done && r.tail.world > 0 && r.tail.world + r.tail.show === r.tail.bytes && TF[0][0] === 1 && TF[0][1] === r.tailBytes && TF[0][1] >= r.tail.world
        && (r.tail.bytes <= KB ? TF.length === 1 : TF.length > 1) && r.tail.forced === null, `the split tail: the world LOD whole in frame 1, the show LOD within the window (${JSON.stringify(r.tail)})`);
    assert.equal(r.glTail.reduce((a, [, b]) => a + b, 0), r.tail.bytes, `gl.bufferData in the tail steps equals the tail's own count (${JSON.stringify(r.glTail)})`);
    assert.deepEqual(TF.filter(([, b]) => b > KB), [], `every boot tail frame at most 256 KB (${JSON.stringify(TF)})`);
    assert.deepEqual(windows(r.glTail).filter(([, b]) => b > KB), [], `every three boot tail frames in a row at most 256 KB, as GL saw them (${JSON.stringify(r.glTail)})`);
    assert.ok(r.play.length >= 10 && r.play.every((b) => b === 0), `play's first frames: no staged step sends anything (${r.play.length} steps, ${r.play.filter((b) => b).length} sending)`);
    assert.equal(r.steps, 0, 'and none runs a unit');
    const [programs, watermark, stalls] = await programState(page);
    assert.deepEqual([programs, stalls], [watermark, 0], 'programs == watermark, no stalls');
    assert.deepEqual(errors, []);
});

// V2.3 (E11, fix round): the start screen's own path for a boot agent whose show and world LODs pass 256 KB together. The
// stage opens in frame 1's task, right after the tail's first step, and builds that agent's show LOD there (review 1: the
// rest was drawn whole outside the window and the record: Omen's frame 1 sent 366,900 B, the record said 238,884, and the
// builder sent more in frame 3). The boot agent is set before initGame (the game's script has run by DOMContentLoaded;
// initGame runs a second later), as a boot with that agent in the game's defaults would be. gl.bufferData is spied per
// typed array (the frame each one was first sent in), so the agent's own bytes are read from what GL received, whoever
// sent them (an upload draw or a render), and the staged builder's sends (in stagedStep and in build()) per frame
// (V2.3 (E11, fix round 2): arg { agent, redefine: true }: once the stage's show LOD is held, a caller sets it visible (it
// must still read hidden) and the agent's look is defined again in the held window, its arrays noted first)
function initForcedTail(arg) {
    const agent = typeof arg === 'string' ? arg : arg.agent, redefine = typeof arg === 'object' && !!arg.redefine;
    try { localStorage.setItem('valorant_v16_ls_consent', 'true'); } catch (e) {}
    document.addEventListener('DOMContentLoaded', () => { game.activeAgent = agent; });
    const R = window.__ft = { arr: new WeakMap(), builder: {}, inB: 0, vis: [], redef: null };
    for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
        if (!C) continue;
        const f = C.prototype.bufferData;
        C.prototype.bufferData = function (t, data) {
            if (data && typeof data === 'object' && data.byteLength) {
                const fi = typeof frameIndex !== 'undefined' ? frameIndex : -1;
                if (!R.arr.has(data)) R.arr.set(data, [fi, data.byteLength]);
                if (R.inB) R.builder[fi] = (R.builder[fi] || 0) + data.byteLength;
            }
            return f.apply(this, arguments);
        };
    }
    let store;
    Object.defineProperty(window, 'V23', { configurable: true, get() { return store; }, set(v) {
        store = new Proxy(v, { set(t, k, val) {
            if (k === 'core' && val && typeof val.stagedStep === 'function') {
                const step = val.stagedStep, build = val.build;
                // (after each step: whether the agent's show LOD is registered, and then whether it is visible)
                val.stagedStep = function () {
                    R.inB++;
                    try { return step.apply(this, arguments); } finally {
                        R.inB--;
                        const b = val.stats.built[agent];
                        if (b && b.indexOf('show') >= 0 && R.vis.length < 40) R.vis.push([frameIndex, val.build(agent, 'show').visible, val.stats.tailPending]);
                        const T = val.stats.tail;
                        if (redefine && !R.redef && T && T.held !== null && val.stats.tailPending && b && b.indexOf('show') >= 0) {
                            const old = val.build(agent, 'show'), arrs = [], wArrs = [];
                            // (the world LOD the tail drew whole in frame 1: given back by the define, queued again as an ordinary unit)
                            val.build(agent, 'world').traverse((o) => { if (!o.isMesh) return; const g = o.geometry; for (const k in g.attributes) wArrs.push(g.attributes[k].array); if (g.index) wArrs.push(g.index.array); });
                            old.traverse((o) => { if (!o.isMesh) return; const g = o.geometry; for (const k in g.attributes) arrs.push(g.attributes[k].array); if (g.index) arrs.push(g.index.array); });
                            old.visible = true;
                            R.redef = { frame: frameIndex, old, arrs, wArrs, visSet: old.visible };
                            R.inB++;
                            try { val.define(agent, JSON.parse(JSON.stringify(AGENT_LOOKS[agent]))); } finally { R.inB--; }
                            R.redef.after = { pending: val.stats.tailPending, built: (val.stats.built[agent] || []).slice().sort().join(), oldVis: old.visible };
                        }
                    }
                };
                val.build = function () { R.inB++; try { return build.apply(this, arguments); } finally { R.inB--; } };
            }
            t[k] = val; return true;
        } });
    } });
}

test('staged builder (E11, fix round): the start screen\'s stage builds the show LOD of a boot agent over 256 KB in frame 1\'s task: within the window, measured', { timeout: 600000 }, async () => {
    const AGENT = 'omen';
    const { errors, evaluate, frames, page } = await boot({ menu: true, initScript: initForcedTail, initArg: AGENT });
    await page.waitForFunction(() => !V23.core.stats.tailPending, null, { timeout: 120000, polling: 50 });
    await frames(6);
    const r = await evaluate((agent) => {
        const s = V23.core.stats, show = V23.core.build(agent, 'show'), world = V23.core.build(agent, 'world'), byF = {};
        // the agent's own arrays (both LODs' attributes and indices, and the show LOD's hand key's pose set), each counted
        // once, by the frame GL first received it in
        const seen = new Set();
        const add = (g) => {
            if (!g) return;
            for (const k in g.attributes) seen.add(g.attributes[k].array);
            if (g.index) seen.add(g.index.array);
        };
        for (const root of [show, world]) root.traverse((o) => { if (o.isMesh) add(o.geometry); });
        const H = show.userData.v23 && show.userData.v23.hands;
        if (H && H.set) for (const p of V23.motion.HAND_POSES) add(H.set.geoms[p]);
        let unsent = 0;
        for (const a of seen) { const e = __ft.arr.get(a); if (e) byF[e[0]] = (byF[e[0]] || 0) + e[1]; else unsent++; }
        const st = V23.stage && V23.stage._state ? V23.stage._state() : null;
        return { active: game.activeAgent, menu: mainMenu.open, tail: s.tail, byF, unsent, builder: __ft.builder, vis: __ft.vis.slice(), visible: show.visible,
            figParent: st ? st.figParent : null, stageAgent: st ? st.agent : null, figAgent: st ? st.figAgent : null };
    }, AGENT);
    const KB = 256 * 1024, T = r.tail;
    assert.deepEqual([r.active, r.menu], [AGENT, true], 'a start-screen boot with ' + AGENT + ' as the boot agent');
    assert.ok(T && T.done && T.world + T.show === T.bytes && T.bytes > KB, `${AGENT}'s tail passes 256 KB (${JSON.stringify(T)})`);
    // the path: the stage took the tail's show LOD in frame 1's task, while the tail was pending
    assert.deepEqual([T.forced, T.held, T.frame], [AGENT + '|show', 1, 1], `the stage built the show LOD in frame 1, before the tail ended (${JSON.stringify(T)})`);
    // the record against GL: every frame the tail sent in, and nothing else of the agent's sent anywhere
    const gl = Object.entries(r.byF).map(([f, b]) => [+f, b]).sort((x, y) => x[0] - y[0]);
    assert.equal(r.unsent, 0, 'every buffer of the agent\'s two LODs and hand poses reached GL');
    assert.deepEqual(gl, T.frames, `the tail's record per frame equals what GL received of the agent's buffers (record ${JSON.stringify(T.frames)}, GL ${JSON.stringify(gl)})`);
    assert.equal(gl.reduce((a, [, b]) => a + b, 0), T.bytes, 'and in all');
    // the window: the agent's bytes and the staged builder's sends, each frame and every three frames in a row
    const win = (pairs) => { const by = new Map(pairs); const out = []; for (const f of by.keys()) { let b = 0; for (let k = 0; k < 3; k++) b += by.get(f + k) || 0; out.push([f, b]); } return out; };
    const builder = Object.entries(r.builder).map(([f, b]) => [+f, b]).filter(([f]) => f >= 1 && f <= T.frames[T.frames.length - 1][0] + 3);
    for (const [name, pairs] of [['the agent\'s buffers', gl], ['the staged builder\'s sends', builder]]) {
        assert.deepEqual(pairs.filter(([, b]) => b > KB), [], `${name}: every frame at most 256 KB (${JSON.stringify(pairs)})`);
        assert.deepEqual(win(pairs).filter(([, b]) => b > KB), [], `${name}: every three frames in a row at most 256 KB (${JSON.stringify(pairs)})`);
    }
    // the stage's figure: hidden while its rest waited for the window, shown with the last chunk, and on the stage
    const hidden = r.vis.filter(([, v]) => !v), shown = r.vis.filter(([, v]) => v);
    assert.ok(hidden.length > 0 && hidden.every(([f, , pend]) => pend && f < T.shown) && shown.length > 0 && shown[0][0] === T.shown, `hidden while the tail was pending, shown with its last chunk in frame ${T.shown} (${JSON.stringify(r.vis)})`);
    assert.deepEqual([r.visible, r.stageAgent, r.figAgent, r.figParent], [true, AGENT, AGENT, 'holder'], 'the stage holds the agent\'s show LOD, visible');
    console.log(`# E11 start-screen tail (${AGENT}): ${JSON.stringify(T)}; GL per frame ${JSON.stringify(gl)}; builder ${JSON.stringify(builder)}`);
    const [programs, watermark, stalls] = await programState(page);
    assert.deepEqual([programs, stalls], [watermark, 0], 'programs == watermark, no stalls');
    assert.deepEqual(errors, []);
});

// V2.3 (E11, fix round 2): define() of the boot agent while the start screen's show LOD is held (frames 1-3): the held
// LOD reads hidden whatever a caller sets, is let go of (unregistered, retired: none of its unsent buffers is sent after),
// the tail builds the new look's show LOD within the window, and GL received exactly what the tail's record says
test('staged builder (E11, fix round 2): a define while the start screen\'s show LOD is held: the held LOD is retired unsent, one show LOD, GL equals the record', { timeout: 600000 }, async () => {
    const AGENT = 'omen';
    const { errors, evaluate, frames, page } = await boot({ menu: true, initScript: initForcedTail, initArg: { agent: AGENT, redefine: true } });
    await page.waitForFunction(() => !V23.core.stats.tailPending, null, { timeout: 120000, polling: 50 });
    await frames(6);
    const r = await evaluate((agent) => {
        const s = V23.core.stats, show = V23.core.build(agent, 'show'), world = V23.core.build(agent, 'world'), D = __ft.redef;
        // the tail's sends: the world LOD it drew in frame 1 (given back by the define), the held show LOD's arrays sent
        // before the define, and the new look's show LOD with its hand key's poses; the new world LOD is an ordinary
        // staged unit after the tail (worldF: the frames GL received it in)
        const seen = new Set(), add = (g) => { if (!g) return; for (const k in g.attributes) seen.add(g.attributes[k].array); if (g.index) seen.add(g.index.array); };
        show.traverse((o) => { if (o.isMesh) add(o.geometry); });
        const H = show.userData.v23 && show.userData.v23.hands;
        if (H && H.set) for (const p of V23.motion.HAND_POSES) add(H.set.geoms[p]);
        const byF = {}, worldF = {};
        let unsent = 0;
        for (const a of seen) { const e = __ft.arr.get(a); if (e) byF[e[0]] = (byF[e[0]] || 0) + e[1]; else unsent++; }
        world.traverse((o) => { if (!o.isMesh) return; const g = o.geometry; for (const a of [...Object.values(g.attributes).map((x) => x.array), ...(g.index ? [g.index.array] : [])]) { const e = __ft.arr.get(a); if (e) worldF[e[0]] = (worldF[e[0]] || 0) + e[1]; else unsent++; } });
        let oldLate = 0;
        for (const a of D ? D.wArrs : []) { const e = __ft.arr.get(a); if (e) byF[e[0]] = (byF[e[0]] || 0) + e[1]; }
        // the held LOD's arrays: those sent before the define count with the tail's frames; none is sent at or after it
        for (const a of D ? D.arrs : []) { if (seen.has(a)) continue; const e = __ft.arr.get(a); if (!e) continue; if (e[0] >= D.frame) oldLate += e[1]; else byF[e[0]] = (byF[e[0]] || 0) + e[1]; }
        const st = V23.stage && V23.stage._state ? V23.stage._state() : null;
        return { tail: s.tail, byF, worldF, unsent, oldLate, redef: D ? { frame: D.frame, visSet: D.visSet, after: D.after, n: D.arrs.length, same: D.old === show, oldVis: D.old.visible } : null,
            built: (s.built[agent] || []).slice().sort().join(), visible: show.visible, figAgent: st ? st.figAgent : null };
    }, AGENT);
    const T = r.tail, KB = 256 * 1024;
    assert.ok(r.redef && r.redef.n > 0, `the define ran while the show LOD was held (${JSON.stringify(r.redef)})`);
    assert.equal(r.redef.visSet, false, 'a caller setting the held LOD visible: it still reads hidden while held');
    assert.deepEqual([r.redef.after.pending, r.redef.after.oldVis, r.redef.same], [true, false, false], `the held LOD let go of and kept hidden; the tail goes on; the show LOD is a new one (${JSON.stringify(r.redef)})`);
    assert.ok(T && T.done, `the tail ended (${JSON.stringify(T)})`);
    assert.equal(r.oldLate, 0, 'none of the held LOD\'s unsent buffers reached GL after the define');
    assert.equal(r.unsent, 0, 'every buffer of the new look\'s two LODs and hand poses reached GL');
    const gl = Object.entries(r.byF).map(([f, b]) => [+f, b]).sort((x, y) => x[0] - y[0]);
    assert.deepEqual(gl, T.frames, `the tail's record per frame equals what GL received (record ${JSON.stringify(T.frames)}, GL ${JSON.stringify(gl)})`);
    assert.equal(gl.reduce((a, [, b]) => a + b, 0), T.bytes, 'and in all');
    assert.deepEqual(gl.filter(([, b]) => b > KB), [], `every frame at most 256 KB (${JSON.stringify(gl)})`);
    assert.deepEqual([r.built, r.visible], ['show,world', true], 'one show LOD and one world LOD registered, the show LOD visible');
    const wf = Object.entries(r.worldF).map(([f, b]) => [+f, b]);
    assert.ok(wf.length > 0 && wf.every(([f, b]) => f > T.frames[T.frames.length - 1][0] && b <= KB), `the new world LOD: an ordinary staged unit after the tail, at most 256 KB a frame (${JSON.stringify(wf)})`);
    console.log(`# E11 define while held (${AGENT}): ${JSON.stringify(r.redef)}; tail ${JSON.stringify(T)}; GL ${JSON.stringify(gl)}; world ${JSON.stringify(wf)}; stage figure ${r.figAgent}`);
    const [programs, watermark, stalls] = await programState(page);
    assert.deepEqual([programs, stalls], [watermark, 0], 'programs == watermark, no stalls');
    assert.deepEqual(errors, []);
});

// V2.3 (EP-B, review 1): the first switch-on after an identity-off boot, the pill clicked in the start screen: each
// switch-on frame sends at most 256 KB (V2.3 (EP-B, review 2): the shared pose buffer's positions alone in a frame, its
// normals with the pose geometry's index in a later one; and every three frames in a row at most 256 KB), and so do the
// staged steps that then build the active agent's show and world LODs and the other agents' sets; identity turned off part way
// stops the frames where they are (none runs while it is off, nothing is applied), and turned on again they go on from
// there (the first-person build made once, nothing built late; review 1: round 1 dropped them, and the next switch-on
// built the whole set at once)
test('staged builder (EP-B): the switch-on after an identity-off boot sends at most 256 KB a frame and every three frames; off part way, it resumes', { timeout: 600000 }, async () => {
    const { errors, evaluate, page, frames } = await boot({ menu: true, initScript: initStaged, initArg: true });
    const call = await evaluate(() => {
        const t0 = performance.now();
        settingsManager.toggleSettings(true);
        __staged.inStep = true; __staged.bytes = 0;
        document.querySelector('#setting-agent-identity-pills [data-agentidentity="on"]').click();
        __staged.inStep = false;
        return { bytes: __staged.bytes, enabled: V23.core.enabled(), switching: V23.core.stats.switching, built: V23.core.stats.identityBuilt, state: V23.core.stats.state, ms: performance.now() - t0 };
    });
    assert.deepEqual([call.enabled, call.switching, call.built, call.state & 1], [true, true, true, 1], 'the pill in the start screen starts the switch-on frames (the call built the kit superset: identityBuilt)');
    // off part way (after a few frames), then on again
    await page.waitForFunction(() => V23.core.stats.switchOn.frames.length >= 4, null, { timeout: 120000, polling: 20 });
    const off = await evaluate(() => { document.querySelector('#setting-agent-identity-pills [data-agentidentity="off"]').click(); return { n: V23.core.stats.switchOn.frames.length, enabled: V23.core.enabled(), built: V23.core.stats.identityBuilt, applied: V23.fp.state.applied }; });
    await frames(6);
    const held = await evaluate(() => ({ n: V23.core.stats.switchOn.frames.length, switching: V23.core.stats.switching, built: V23.core.stats.identityBuilt, applied: V23.fp.state.applied }));
    assert.deepEqual([off.enabled, held.n, held.switching, held.applied], [false, off.n, true, false], `identity off part way: the switch-on stops where it is (${off.n} frames, still pending) and nothing is applied`);
    await evaluate(() => document.querySelector('#setting-agent-identity-pills [data-agentidentity="on"]').click());
    await page.waitForFunction(() => !V23.core.stats.switching, null, { timeout: 180000, polling: 50 });
    const resumed = await evaluate(() => ({ rec: V23.core.stats.switchOn, builds: V23.fp.state.builds, late: V23.fp.state.lateSets, built: V23.core.stats.identityBuilt, applied: V23.fp.state.applied }));
    assert.deepEqual([resumed.rec.cancelled, resumed.rec.resumed, resumed.rec.done, resumed.builds, resumed.late, resumed.built, resumed.applied], [1, 1, true, 1, 0, true, true],
        'on again: the switch-on went on from where it stopped and finished (the first-person build made once, nothing built late)');
    assert.deepEqual(resumed.rec.frames.map((f) => f.phase).filter((p, i, a) => i === 0 || p !== a[i - 1]), ['fpArms', 'fpPlan', 'fpPose', 'fpShared', 'fpCast', 'fpBuild', 'fpApply', 'fpUp'], 'every phase once, in order');
    // V2.3 (EP-B, review 2): the cast forearms a unit a frame (review 2 measured them as one frame at 33.7 ms)
    assert.deepEqual(resumed.rec.frames.filter((f) => f.phase === 'fpCast').map((f) => f.unit), ['fpCast:half', 'fpCast:planL', 'fpCast:planR', 'fpCast:castL', 'fpCast:castR'], 'the cast forearms\' five units, a frame each');
    await page.waitForFunction(() => V23.core.stats.queue.length === 0 && !V23.core.stats.job, null, { timeout: 480000, polling: 200 });
    const r = await evaluate(() => ({ sw: __staged.sw.slice(), steps: __staged.steps.map((s) => ({ key: s.key, bytes: s.bytes })), rec: V23.core.stats.switchOn, built: V23.core.stats.identityBuilt,
        sets: V23.fp.state.setsDrawn.length, n: AGENT_ORDER.length, flush: V23.core.stats.flush, pv: V23.fp.state.cast ? V23.fp.state.cast.nv : 0, all: __staged.all.slice() }));
    const KB = 256 * 1024;
    console.log('# EPB switch-on: call ' + JSON.stringify(call) + ', frames ' + JSON.stringify(r.sw.map((f) => f.unit + ' ' + (f.ms).toFixed(1) + ' ms ' + Math.round(f.bytes / 1024) + ' KB')) + ', then ' + r.steps.length + ' staged steps, max ' + Math.max(...r.steps.map((s) => s.bytes)) + ' B');
    assert.equal(call.bytes, 0, 'the call itself sends nothing');
    assert.deepEqual([r.rec.done, r.built, r.sets, r.flush], [true, true, r.n, null], 'the switch-on done, every agent\'s set drawn, no flush');
    // V2.3 (EP-B, review 2): the shared pose buffer's positions sent alone (a vertex attribute: 'fpUp:attr', nv x 3 x 4 B), its
    // normals with the pose geometry's index a frame of the window later; no frame over 256 KB, no exception
    const attr = r.sw.filter((f) => f.unit === 'fpUp:attr');
    assert.ok(attr.length >= 1 && attr.every((f) => f.bytes >= r.pv * 12 && f.bytes <= KB), `the shared pose buffer's positions in a frame of their own, within 256 KB (${JSON.stringify(attr)}, one attribute ${r.pv * 12} B)`);
    assert.deepEqual(r.sw.filter((f) => f.bytes > KB).map((f) => f.unit + ' ' + f.bytes), [], 'every switch-on frame sends at most 256 KB');
    assert.deepEqual(r.steps.filter((s) => s.bytes > KB).map((s) => s.key + ' ' + s.bytes), [], 'and every staged step after it');
    assert.ok(r.sw.reduce((a, f) => a + f.bytes, 0) >= r.pv * 24, 'the switch-on frames sent the whole shared pose buffer');
    const win = windows(r.all);
    assert.deepEqual(win.filter(([, b]) => b > KB).map(([f, b]) => `frames ${f}-${f + 2}: ${b} B`), [], 'every three frames in a row send at most 256 KB, the switch-on\'s included');
    const [programs, watermark, stalls] = await programState(page);
    assert.deepEqual([programs, stalls], [watermark, 0], 'programs == watermark, no stalls');
    assert.deepEqual(errors, []);
});

// V2.3 (EP-B, review 2): a switch-on whose staged state ends before the other agents' first-person sets are built (the pill
// clicked in the pause menu, play resumed as soon as the switch-on's own frames are done): live play builds nothing (no
// flush, no staged step sends a byte: round 2 built all the sets left at play's first frame, 40-356 ms and about 620 KB);
// an agent applied in live play before its set was built builds and draws that set alone (FP's fallback, counted in
// lateSets: one agent's buffers, well under 64 KB); the next staged state (the pause menu again) builds the rest
test('staged builder (EP-B): a switch-on whose staged state ends early builds nothing in live play; an agent applied there builds its own set; the rest wait for the next staged state', { timeout: 600000 }, async () => {
    const { errors, evaluate, page, frames } = await boot({ initScript: initStaged, initArg: true });
    // (headless pointer lock leaks renderer memory when play resumes)
    await evaluate(() => { Element.prototype.requestPointerLock = function () {}; document.exitPointerLock = function () {}; });
    const pre = await evaluate(() => ({ enabled: V23.core.enabled(), built: V23.fp.state.built, started: mainMenu.started, open: mainMenu.open }));
    assert.deepEqual(pre, { enabled: false, built: false, started: true, open: false }, 'identity off from boot, in play');
    await evaluate(() => {
        window.updateEnemies = () => {};
        try { tacticalEnhancements.toggleWingmanAI(false); } catch (e) {}
        mainMenu.show('pause');
        settingsManager.toggleSettings(true);
        document.querySelector('#setting-agent-identity-pills [data-agentidentity="on"]').click();
    });
    await page.waitForFunction(() => V23.core.stats.switchOn && V23.core.stats.switchOn.done, null, { timeout: 180000, polling: 20 });
    const left = await evaluate(() => {
        settingsManager.toggleSettings(false);
        mainMenu.hide();
        __staged.play.length = 0;
        return { left: V23.core.stats.fpLeft, sets: V23.fp.state.setsDrawn.slice(), state: V23.core.stats.state, n: AGENT_ORDER.length, late: V23.fp.state.lateSets, flush: V23.core.stats.flush };
    });
    assert.deepEqual([left.state, left.late, left.flush], [0, 0, null], 'play resumed (no staged state), nothing built late, no flush');
    assert.ok(left.left > 3 && left.sets.length < left.n - 3, `play resumed with first-person sets still queued (${left.left} left, ${left.sets.length} of ${left.n} drawn)`);
    await frames(20);
    const live = await evaluate(() => ({ left: V23.core.stats.fpLeft, sets: V23.fp.state.setsDrawn.length, flush: V23.core.stats.flush, play: __staged.play.slice(), state: V23.core.stats.state }));
    assert.deepEqual([live.state, live.flush, live.left, live.sets], [0, null, left.left, left.sets.length], 'live play builds nothing: no flush, the queue as it was');
    assert.ok(live.play.length >= 10 && live.play.every((b) => b === 0), `no staged step in live play sends a byte (${live.play.length} steps)`);
    // an agent applied in live play whose set is not built: its own set alone, at the change (gl.bufferData spied)
    const change = await evaluate((drawn) => {
        const id = AGENT_ORDER.filter((a) => drawn.indexOf(a) < 0 && a !== game.activeAgent).pop();
        const gl = renderer.getContext(), f = gl.bufferData;
        let bytes = 0;
        gl.bufferData = function (t, d) { if (d && typeof d === 'object' && d.byteLength) bytes += d.byteLength; return f.apply(this, arguments); };
        try { agentSystem.selectAgent(id); } finally { gl.bufferData = f; }
        return { id, agent: game.activeAgent, bytes, late: V23.fp.state.lateSets, drawn: V23.fp.state.setsDrawn.indexOf(id) >= 0, state: V23.core.stats.state, left: V23.core.stats.fpLeft };
    }, left.sets);
    assert.deepEqual([change.agent, change.state, change.late, change.drawn], [change.id, 0, 1, true], `${change.id} applied in live play: its own set built and drawn at the change (the fallback, counted)`);
    assert.ok(change.bytes > 0 && change.bytes < 64 * 1024, `the change sent that agent's buffers alone (${change.bytes} B)`);
    await frames(5);
    assert.deepEqual(await evaluate(() => ({ flush: V23.core.stats.flush, play: __staged.play.every((b) => b === 0) })), { flush: null, play: true }, 'still nothing built by the staged builder in live play');
    // the next staged state: the rest built there
    await evaluate(() => mainMenu.show('pause'));
    await page.waitForFunction(() => V23.core.stats.queue.length === 0 && !V23.core.stats.job, null, { timeout: 480000, polling: 200 });
    const end = await evaluate(() => ({ sets: V23.fp.state.setsDrawn.length, n: AGENT_ORDER.length, late: V23.fp.state.lateSets, flush: V23.core.stats.flush, left: V23.core.stats.fpLeft }));
    assert.deepEqual([end.sets, end.late, end.flush, end.left], [end.n, 1, null, 0], 'the pause menu\'s staged frames built every set left (no flush; the one built late stays the only one)');
    await evaluate(() => mainMenu.hide());
    const [programs, watermark, stalls] = await programState(page);
    assert.deepEqual([programs, stalls], [watermark, 0], 'programs == watermark, no stalls');
    assert.deepEqual(errors, []);
});

// V2.3 (idoff fix): with Agent Identity off the staged builder builds only what the showroom draws (its show LODs, in the
// menu or the picker): an agent change in play queues no world LOD, and a death and its killcam (the dead, pending and
// clip states, all staged states) build nothing: no world LOD (identity off draws V2.2's ghost), no first-person set (V2.2's
// hands), no show LOD, and no staged step sends a byte (the bench's Mode D, identity off, built all 29 show LODs and Omen's
// and Sage's world LODs there: 531 units, about 4.5 MB of uploads in the death/killcam window)
test('staged builder (idoff fix): identity off, an agent change and a death with its killcam build no world LOD or first-person set and upload nothing', { timeout: 600000 }, async () => {
    const { errors, evaluate, page, frames } = await boot({ initScript: initStaged, initArg: true });
    await evaluate(() => { Element.prototype.requestPointerLock = function () {}; document.exitPointerLock = function () {}; });
    await frames(30);
    const setup = await evaluate(() => {
        tacticalEnhancements.toggleWingmanAI(false);
        window.updateEnemies = () => {};
        const L = enemyObjects.filter((x) => x.isActive && !x.hit), p = characterController.position;
        window.__k = L[0];
        __k.mesh.position.set(p.x + 3.5, 0, p.z - 8.5); __k.poseDirty = true; syncEnemyBroadphase(__k);
        agentSystem.cycleAgent();   // (an agent change in play: V2.3 queued its world LOD whatever the setting)
        const s = V23.core.stats;
        window.__i0 = { units: s.units, uploads: s.uploads, steps: __staged.steps.length, all: __staged.all.length, sets: V23.fp.state.setsDrawn.length };
        window.__seen = 0;
        const step = V23.core.stagedStep;
        V23.core.stagedStep = function () { __seen |= V23.core.stats.state; return step.apply(this, arguments); };
        game.shield = 0;
        for (let i = 0; i < 8 && game.health > 0; i++) takeDamage(25, __k.mesh.position, { enemy: __k, weapon: V23.replay.weaponLabel(__k) });
        const c = replayDirector.pending && replayDirector.pending.clip;
        return { enabled: V23.core.enabled(), n: L.length, active: game.activeAgent, queue: s.queue, dead: game.health <= 0, kind: c && c.kind, sets: V23.fp.state.setsDrawn.length };
    });
    assert.deepEqual([setup.enabled, setup.n >= 1, setup.dead, setup.kind, setup.sets], [false, true, true, 'killcam', 0], 'identity off from boot; the death pends a killcam; no first-person set drawn');
    assert.deepEqual(setup.queue.filter((k) => !k.endsWith('|show')), [], `identity off: an agent change in play queues no world LOD and no first-person set (${JSON.stringify(setup.queue.filter((k) => !k.endsWith('|show')))})`);
    await page.waitForFunction(() => !!replayDirector.clip, null, { timeout: 30000 });
    await frames(20);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !replayDirector.clip, null, { timeout: 30000 });
    await frames(5);
    const r = await evaluate(() => {
        const s = V23.core.stats, b = s.built;
        return { seen: __seen, units: s.units - __i0.units, uploads: s.uploads - __i0.uploads, steps: __staged.steps.slice(__i0.steps), bytes: __staged.all.slice(__i0.all),
            worlds: Object.keys(b).filter((id) => b[id].indexOf('world') >= 0), fp: V23.fp.state.setsDrawn.length, built: V23.fp.state.built, ghost: V23.replay._state.ghost.agentId || null,
            queue: s.queue.filter((k) => !k.endsWith('|show')), job: s.job };
    });
    assert.ok((r.seen & 8) && (r.seen & 16), `the staged builder ran its steps while dead and under the killcam (states seen ${r.seen})`);
    assert.deepEqual([r.worlds, r.fp, r.built, r.ghost], [[], 0, false, null], 'no world LOD, no first-person set, V2.2\'s ghost');
    assert.deepEqual([r.units, r.uploads, r.steps.length, r.bytes], [0, 0, 0, []], `no staged unit ran and nothing was uploaded through the death and the killcam (${JSON.stringify(r.steps.map((x) => x.key))})`);
    assert.deepEqual([r.queue, r.job], [[], null], 'nothing but the showroom\'s show LODs queued');
    assert.deepEqual(errors, []);
});
