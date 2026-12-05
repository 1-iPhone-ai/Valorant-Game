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
// and each unit takes at most its budget + 1 ms, but for the units named as unsplittable (PARTS' expansion of a look:
// a figure's 'expand' unit and a first-person set's 'arm' unit, V23.parts.fpArms); never a step in unpaused combat. A
// unit over its budget + 1 ms in the run is measured again on its own (the same agent's set or figure built again, up to
// 3 times): a unit fails only when every measurement is over (wall-clock time also counts the machine's preemption and
// the garbage collector, which are not the unit's work).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

const DEFAULTS = { agentIdentity: 'on', weaponAnims: 'v23', botUtility: 'classic' };

// Before any game script: an older save, and a recorder around every V23 module function. `var V23 = {}` assigns
// through the accessor below, so each module the blocks attach (and each function added to one later, as BOTMOTION
// does to V23.bots) is wrapped. Calls made straight from the hook lines (not from inside another V23 function) are
// recorded in order until the first frame's stage.update (H5).
function initPage() {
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

test('identity budget skeleton: programs equal the watermark, no stalls, the contract and boot order, the V2.3 settings', { timeout: 240000 }, async () => {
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
    assert.equal(s.ns, 0, 'V23 and contract v0');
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
    assert.deepEqual(first, c.bootOrder, 'boot order (V23.CONTRACT.bootOrder)');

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
    assert.deepEqual(errors, []);
});

test('draw deltas against the formula, identity off vs on in one page', { todo: 'WP12: needs the identity build (WP2, WP4, WP6)' }, () => {});
test('glBufferDataBytes per event', { todo: 'WP12' }, () => {});
test("CPU ratio within hifi-kit's BUDGET.cpuSlack", { todo: 'WP12' }, () => {});
test('zero Math.random while any V23 function runs, over 600 driven frames', { todo: 'WP12: wraps every V23 function with a flag' }, () => {});
test('hitch probes: first cast per Sage/Omen slot, first bot in a new chunk, first variant, first killcam, MVP, showroom open, rapid switching', { todo: 'WP12' }, () => {});

// V2.3 (EP-B): the staged builder's units, uploads and order on a boot with the start screen (see the header)
const UNSPLIT = ['fig:expand', 'fp:arm'];
function initStaged() {
    try { localStorage.setItem('valorant_v16_ls_consent', 'true'); } catch (e) {}
    const R = window.__staged = { inStep: false, steps: [], bytes: 0, h2: null, tailAt: -1 };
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
                    const special = val.stats.tailPending || val.stats.switching, st0 = val.stats.steps;
                    R.bytes = 0; R.inStep = true;
                    let r;
                    try { r = step.apply(this, arguments); } finally { R.inStep = false; }
                    if (special) { if (val.stats.tail && R.tailAt < 0) R.tailAt = frameIndex; }
                    else if (r) { const ls = val.stats.lastStep; R.steps.push({ ms: ls.ms, units: ls.units, budget: ls.budget, maxUnitMs: ls.maxUnitMs, beforeLast: ls.beforeLast, longest: ls.longest, bytes: R.bytes, est: ls.bytes, waited: ls.waited, key: ls.key, state: val.stats.state, done: val.stats.steps - st0 }); }
                    return r;
                };
            }
            t[k] = val; return true;
        } });
    } });
}

test('staged builder (EP-B): H2 and the boot tail; the menu builds every first-person set and show LOD; at most 256 KB a step; units within budget + 1 ms', { timeout: 600000 }, async () => {
    const { errors, evaluate, page } = await boot({ menu: true, initScript: initStaged });
    const h2 = await evaluate(() => Object.assign({}, __staged.h2, { tailRec: V23.core.stats.tail, active: game.activeAgent, n: AGENT_ORDER.length }));
    assert.deepEqual([h2.fp, h2.uploads, h2.sets.length, h2.tail, h2.queuedFp, Object.keys(h2.built)], [true, 0, 1, true, h2.n - 1, []],
        'H2: the active agent\'s first-person set built (its draw left to the warm-up), no upload draw, the other agents\' sets queued, no LOD built (the boot tail waits)');
    assert.ok(h2.tailRec && h2.tailRec.frame <= 1, `the boot tail ran in frame 1, before the menu's first render (${JSON.stringify(h2.tailRec)})`);
    // the menu: every queued first-person set and show LOD built by the staged builder (no flush: play has not started)
    await page.waitForFunction(() => V23.core.stats.queue.length === 0 && !V23.core.stats.job, null, { timeout: 480000, polling: 200 });
    const r = await evaluate(() => {
        const s = V23.core.stats, built = s.built;
        return { menu: mainMenu.open, flush: s.flush, sets: V23.fp.state.setsDrawn.length, rest: V23.fp.state.restDrawn, late: V23.fp.state.lateSets, shows: AGENT_ORDER.filter((id) => (built[id] || []).indexOf('show') >= 0).length,
            world: (built[game.activeAgent] || []).indexOf('world') >= 0, steps: __staged.steps, yields: s.yields, waits: s.waits };
    });
    assert.deepEqual([r.menu, r.flush, r.sets, r.rest, r.late, r.shows, r.world], [true, null, h2.n, h2.n - 1, 0, h2.n, true],
        'the menu\'s staged frames built and drew every other agent\'s first-person set (no flush) and every show LOD');
    const steps = r.steps;
    assert.ok(steps.length > 10, `staged steps recorded (${steps.length})`);
    const KB = 256 * 1024;
    const big = steps.filter((s) => s.bytes > KB);
    assert.deepEqual(big.map((s) => `${s.key} ${s.bytes} B`), [], 'every staged step sends at most 256 KB through gl.bufferData (design 15)');
    const slow = steps.filter((s) => s.maxUnitMs > s.budget + 1 && UNSPLIT.indexOf(s.longest) < 0);
    // the units over budget + 1 ms in the run, measured again on their own: the best of up to 3
    const again = slow.length ? await evaluate((list) => {
        const out = [];
        for (const s of list) {
            const bar = s.key.indexOf('|'), id = s.key.slice(0, bar), tier = s.key.slice(bar + 1), best = { ms: Infinity, kind: s.longest };
            for (let k = 0; k < 3 && best.ms > s.budget + 1; k++) {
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
            out.push({ key: s.key, kind: s.longest, run: +s.maxUnitMs.toFixed(2), again: +best.ms.toFixed(2), budget: s.budget });
        }
        return out;
    }, slow.map((s) => ({ key: s.key, longest: s.longest, maxUnitMs: s.maxUnitMs, budget: s.budget }))) : [];
    if (again.length) console.log('# EPB staged: units over budget + 1 ms in the run, measured again on their own: ' + JSON.stringify(again));
    const over = again.filter((a) => !(a.again <= a.budget + 1));
    assert.deepEqual(over.map((a) => `${a.key} ${a.kind} ${a.run} ms in the run, ${a.again} ms on its own (budget ${a.budget.toFixed(2)})`), [], 'every splittable unit within its budget + 1 ms');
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
