'use strict';
// V2.3 agent previews (WP3; design 6.8 and 17.1). One boot in play (the start screen skipped): first the warm-up's
// leftover-showcase fix (the stage root hidden and idle in play), then the in-game G picker (the sim live) for every agent
// in AGENT_ORDER (ROLE=<role> filters) x its 4 slots, each preview run on the stage's ticked display clock
// (V23.stage._manual / _step, 1/60 s steps, inside one evaluate so nothing else in the page runs meanwhile):
//  - the preview starts, its recipe exists (the look's override or the look-tag base) and its duration is 1.2-2.4 s
//    (an ultimate up to 2.8 s); it ends within that duration (pool released, the figure back on its mark: Omen's
//    riftBlink stands him at its second rift and walks him back);
//  - V2.3 (EP-C, coordinator item C20): every look, stubs included, plays the recipe and the impact it names (SHOWROOM's
//    startPreview falls back silently to the look-tag base, or to selfAura, for a name RECIPES lacks, and drops an
//    impact it lacks), so a misspelt name in any role's look fails here;
//  - the slot's gesture moves the figure (bone angles away from the idle by at least 0.15 rad);
//  - the stage's pixels change at the FX peak: the same frame rendered with the preview FX shown and hidden (the stage
//    pass into the canvas over black, read back) differs in at least 0.3% of the stage rect;
//  - the sound: every soundFX method the slot's PREVIEW_SOUNDS row names is called (a spy), or the row documents a null;
//  - isolation: no call into agentSystem, abilityLook, abilityLights, fxKit, castFX.start or gameNow while it runs, and
//    the agent state (charges, ultimate points) and game time unchanged;
//  - no Math.random call while a V23.stage function is on the stack (a counter installed before the game script; every
//    V23.stage function raises its depth), over all 116 previews.
// V2.3 (EP-C): the preview recipe guard (coordinator items C18 and C20, rulings G11 and X29), over the whole roster
// whatever ROLE is, from the resolved looks alone (one data read, no preview played): every recipe, base and impact a
// look names is a SHOWROOM recipe (V23.stage._recipes); a look other than the pilots' never names a pilot-only recipe
// (Sage's riseSegments, healRings, riseColumn and Omen's riftBlink, shadowWave, shardReform, ruling G1, and any other
// recipe outside the ten tag recipes a pilot look names); each recipe outside the ten tag recipes is named by one agent
// at most; and no full look plays the same recipe chain (startPreview's recipe, then its impact) on two slots (a stub
// plays its slots' look-tag defaults until its role batch lands: its repeats are listed, not failed). V2.3 (EP-C, review
// 1): RECIPES_STRICT=1 closes that exemption: every look, stubs included, is held to the one-chain-per-slot rule, so an
// agent still a stub when the role batches are merged fails. The M3 and delivery checklists (and CI, once the role
// batches are merged) must run `RECIPES_STRICT=1 node --test tests/agent-previews.test.js`; nothing in this test turns
// it on (with ROLE=<any role> the guard still covers the whole roster). V2.3 (EP-C, review 2): RECIPES_STRICT is read
// strictly: 1, true, yes or on (any case) is strict; unset, empty, 0, false, no or off is lax; any other value is an
// error before the boot, so a misspelt value never runs lax in silence. The RECIPES line prints which. Each slot also
// prints its coverage-matrix cell (V23MATRIX 'preview C (gesture + FX + sound)', 'preview Q', 'preview E', 'preview X').
// Sage and Omen (the pilots, full looks) are asserted in full: each preview plays the look's own override recipe (not
// a tag fallback), and their signature intros are checked at 0.2, 0.5 and 1.0 s (Sage's shards converge on the crystal,
// which locks with a spark at 1.0 s; Omen's rift is open and reads on the stage while he steps through it, the turntable
// turned so it shows, then shut, and his plates settle with a spark each). The 27 role-default stubs get the same preview
// checks (their looks resolve from data alone). Ends with programs == watermark and no stalls, then a preview in the
// paused main menu.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

// V2.3 (EP-C): a coverage-matrix cell (tests/tools/matrix.js reads them)
const matrix = (agent, column, ok, detail) => console.log('V23MATRIX ' + JSON.stringify({ agent, column, ok: !!ok, detail: detail === undefined ? '' : detail }));
const PREVIEW_COLUMN = { c: 'preview C (gesture + FX + sound)', q: 'preview Q', e: 'preview E', x: 'preview X' };
// V2.3 (EP-C): the pilots' own recipes, reserved in every role (ruling G1; items C9 and C10)
const PILOT_RECIPES = { sage: ['riseSegments', 'healRings', 'riseColumn'], omen: ['riftBlink', 'shadowWave', 'shardReform'] };

// V2.3 (EP-C): in the page: every agent's resolved previews (whatever ROLE is), the recipe table and the ten tag recipes;
// per slot the names the look gives (recipe, base, impact) and the chain startPreview plays from them (SHOWROOM: the
// named recipe, else the base, else selfAura; then the impact when it names another recipe)
function readPreviewNames() {
    const R = V23.stage._recipes.slice(), tag = Object.values(LOOK_TAG_DEFAULTS.recipe);
    const rows = AGENT_ORDER.map((id) => {
        const L = V23.core.resolve(id), slots = {};
        for (const s of ['c', 'q', 'e', 'x']) {
            const pv = L.previews[s];
            const name = R.indexOf(pv.recipe) >= 0 ? pv.recipe : R.indexOf(pv.base) >= 0 ? pv.base : 'selfAura';
            const imp = pv.impact && pv.impact !== name && R.indexOf(pv.impact) >= 0 ? pv.impact : null;
            slots[s] = { recipe: pv.recipe, base: pv.base, impact: pv.impact || null, chain: name + (imp ? '>' + imp : '') };
        }
        return { id, stub: !!L.stub, slots };
    });
    return { recipes: R, tag, rows };
}

// V2.3 (EP-C): the guard's problems from readPreviewNames' data (C18, C20, G11, X29); notes are listed, not failed
// V2.3 (EP-C, review 1): strict (RECIPES_STRICT=1) makes a stub's repeated chain a problem, as a full look's is
// V2.3 (EP-C, review 2): its value read strictly: on, off, or an error (thrown at load: the file fails before the boot)
function readStrict(v) {
    const k = String(v === undefined ? '' : v).trim().toLowerCase();
    if (['1', 'true', 'yes', 'on'].indexOf(k) >= 0) return true;
    if (['', '0', 'false', 'no', 'off'].indexOf(k) >= 0) return false;
    throw new Error(`RECIPES_STRICT=${JSON.stringify(v)}: use 1 (or true, yes, on) for strict, 0 (or false, no, off, or leave it unset) for lax`);
}
const RECIPES_STRICT = readStrict(process.env.RECIPES_STRICT);
function recipeGuard(d, strict) {
    const problems = [], notes = [], S = ['c', 'q', 'e', 'x'];
    const isRecipe = (n) => d.recipes.indexOf(n) >= 0, isTag = (n) => d.tag.indexOf(n) >= 0;
    const named = (row, s) => { const v = row.slots[s]; return [v.recipe, v.base, v.impact].filter((n, i, a) => n && a.indexOf(n) === i); };
    for (const [pilot, list] of Object.entries(PILOT_RECIPES)) for (const n of list) if (!isRecipe(n)) problems.push(`the pilot recipe ${n} (${pilot}) is not a SHOWROOM recipe`);
    // pilot-only: the reserved lists, then any other recipe outside the tag recipes that a pilot look names (a reserved
    // recipe keeps its owner: another pilot naming it is flagged like any other look)
    const pilotOnly = {};
    for (const [pilot, list] of Object.entries(PILOT_RECIPES)) for (const n of list) pilotOnly[n] = pilot;
    for (const row of d.rows) if (PILOT_RECIPES[row.id]) for (const s of S) for (const n of named(row, s)) if (!isTag(n) && isRecipe(n) && !pilotOnly[n]) pilotOnly[n] = row.id;
    const owners = {};
    for (const row of d.rows) {
        for (const s of S) {
            for (const n of named(row, s)) {
                // C20: a name RECIPES lacks falls back silently in startPreview
                if (!isRecipe(n)) problems.push(`${row.id}.${s}: names ${n}, which is not a SHOWROOM recipe (it would fall back silently)`);
                // C18 / G1: a pilot's recipe in another look
                else if (pilotOnly[n] && pilotOnly[n] !== row.id) problems.push(`${row.id}.${s}: names ${n}, ${pilotOnly[n]}'s pilot recipe`);
                if (isRecipe(n) && !isTag(n)) (owners[n] = owners[n] || new Set()).add(row.id);
            }
        }
        // G11 / X29: one agent never plays the same chain on two slots (full looks; a stub's repeats are noted, unless strict)
        const by = {};
        for (const s of S) (by[row.slots[s].chain] = by[row.slots[s].chain] || []).push(s);
        for (const [chain, slots] of Object.entries(by)) if (slots.length > 1) (row.stub && !strict ? notes : problems).push(`${row.id} plays ${chain} on ${slots.join(', ')}` + (row.stub ? ' (stub: its look-tag defaults)' : ''));
    }
    // C18: a recipe outside the ten tag recipes belongs to one agent
    for (const [n, set] of Object.entries(owners)) if (set.size > 1) problems.push(`${n} is named by ${set.size} agents (${[...set].join(', ')}); a recipe outside the tag recipes is one agent's`);
    return { problems, notes, owners: Object.fromEntries(Object.entries(owners).map(([n, set]) => [n, [...set]])) };
}

function initPage() {
    Element.prototype.requestPointerLock = function () {};
    document.exitPointerLock = function () {};
    const rnd = Math.random, R = window.__stageRand = { depth: 0, calls: 0, sites: [] };
    Math.random = function () {
        if (R.depth > 0) { R.calls++; if (R.sites.length < 5) R.sites.push(String(new Error().stack).split('\n').slice(2, 5).join(' | ')); }
        return rnd.apply(this, arguments);
    };
}

// In the page: every V23.stage function raises the Math.random counter's depth while it runs
function wrapStage() {
    const R = window.__stageRand;
    for (const k of Object.keys(V23.stage)) {
        const f = V23.stage[k];
        if (typeof f !== 'function' || f.__depth) continue;
        const w = function () { R.depth++; try { return f.apply(this, arguments); } finally { R.depth--; } };
        w.__depth = true;
        V23.stage[k] = w;
    }
    R.calls = 0; R.sites.length = 0;
    return true;
}

// In the page (installed once as window.__snap): the stage rect rendered over black and read back (drawing-buffer pixels),
// with one node (the preview FX or the intro node) shown or hidden; diff counts the share of pixels that change
function installSnapper() {
    const gl = renderer.getContext(), pr = renderer.getPixelRatio();
    const snap = (part, on) => {
        const s = V23.stage._state(), r = s.rect, ch = s.canvas.h;
        const x = Math.round(r.x * pr), y = Math.round((ch - r.y - r.h) * pr), w = Math.max(1, Math.round(r.w * pr)), h = Math.max(1, Math.round(r.h * pr));
        V23.stage[part](on);
        renderer.setRenderTarget(null);
        renderer.setScissorTest(true);
        renderer.setScissor(r.x, ch - r.y - r.h, r.w, r.h);
        renderer.setClearColor(0x000000, 1);
        renderer.clear(true, true, false);
        renderer.setScissorTest(false);
        V23.stage.render(performance.now());
        const buf = new Uint8Array(w * h * 4);
        gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        V23.stage[part](true);
        return { buf, n: w * h };
    };
    const diff = (a, b) => { let n = 0; for (let i = 0; i < a.buf.length; i += 4) if (Math.abs(a.buf[i] - b.buf[i]) + Math.abs(a.buf[i + 1] - b.buf[i + 1]) + Math.abs(a.buf[i + 2] - b.buf[i + 2]) > 24) n++; return n / a.n; };
    window.__snap = { snap, diff };
    return true;
}

// In the page: an agent's intro on the ticked clock, sampled at 0.2, 0.5 and 1.0 s (pose, rift, sparks, and the stage
// pixels the intro node changes), then run out to the idle
function runIntro(arg) {
    const id = arg.id, dt = 1 / 60, X = window.__snap;
    tacticalDirector.inspectAgentInPicker(id === 'sage' ? 'omen' : 'sage');
    V23.stage._manual(true);
    tacticalDirector.inspectAgentInPicker(id);
    const look = V23.core.resolve(id), sp0 = V23.stage._state().stats.sparks, out = { intro: look.showroom.intro, introMs: look.showroom.introMs, samples: [] };
    let t = 0, yawMax = 0, riftMax = 0;
    for (const at of [0.2, 0.5, 1.0]) {
        while (t < at - 1e-9) { V23.stage._step(dt); t += dt; const s = V23.stage._state(); yawMax = Math.max(yawMax, s.riftYaw); riftMax = Math.max(riftMax, s.rift); }
        const s = V23.stage._state(), p = V23.stage._pose();
        const pix = X.diff(X.snap('_intro', true), X.snap('_intro', false));
        const shard = p.nodes.shard0 ? Math.hypot(p.nodes.shard0[0], p.nodes.shard0[1], p.nodes.shard0[2]) : null;
        out.samples.push({ at, clip: s.clip, rift: s.rift, halo: s.halo, riftYaw: s.riftYaw, rootZ: p.root[2], shard, sparks: s.stats.sparks - sp0, introPix: pix });
    }
    while (V23.stage._state().clip === 'intro' && t < 3) { V23.stage._step(dt); t += dt; }
    for (let i = 0; i < 40; i++) V23.stage._step(dt);
    const s = V23.stage._state();
    out.end = { t, clip: s.clip, sparks: s.stats.sparks - sp0, riftYaw: s.riftYaw, halo: s.halo, rift: s.rift };
    out.yawMax = yawMax; out.riftMax = riftMax;
    V23.stage._manual(false);
    return out;
}

// In the page: one agent's four previews on the ticked clock (see the header)
function runAgent(arg) {
    const id = arg.id, slots = ['c', 'q', 'e', 'x'], dt = 1 / 60;
    tacticalDirector.inspectAgentInPicker(id);
    V23.stage._manual(true);
    // the intro played out, then a little idle
    for (let i = 0; i < 110; i++) V23.stage._step(dt);
    const X = window.__snap, snap = (fx) => X.snap('_fx', fx), diff = X.diff;
    const out = [];
    for (const slot of slots) {
        const look = V23.core.resolve(id), row = (look.previews[slot] && look.previews[slot].sound) || {}, calls = row.calls || [];
        // spies: the slot's soundFX methods (hits), and everything a preview must never touch (violations)
        const restore = [], hits = {}, touched = {};
        for (const c of calls) {
            const m = c[0];
            if (hits[m] !== undefined || typeof soundFX[m] !== 'function') continue;
            hits[m] = 0;
            const f = soundFX[m];
            soundFX[m] = function () { hits[m]++; return f.apply(this, arguments); };
            restore.push(() => { soundFX[m] = f; });
        }
        const watch = (name, o) => {
            if (!o) return;
            for (const k of Object.keys(o)) {
                if (typeof o[k] !== 'function') continue;
                const f = o[k];
                o[k] = function () { touched[name + '.' + k] = (touched[name + '.' + k] || 0) + 1; return f.apply(this, arguments); };
                restore.push(() => { o[k] = f; });
            }
        };
        watch('agentSystem', agentSystem); watch('abilityLook', abilityLook); watch('abilityLights', typeof abilityLights !== 'undefined' ? abilityLights : null); watch('fxKit', fxKit);
        const castStart = castFX.start;
        castFX.start = function () { touched['castFX.start'] = (touched['castFX.start'] || 0) + 1; return castStart.apply(this, arguments); };
        restore.push(() => { castFX.start = castStart; });
        const gn = window.gameNow;
        window.gameNow = function () { touched.gameNow = (touched.gameNow || 0) + 1; return gn.apply(this, arguments); };
        restore.push(() => { window.gameNow = gn; });
        const stBefore = JSON.stringify(agentSystem.stateByAgent[game.activeAgent]), gt0 = gameTime, ult0 = game.ultPoints;
        let res;
        try {
            const idle = V23.stage._pose().bones;
            const ok = V23.stage.preview(slot);
            const P = V23.stage._state().preview;
            let t = 0, maxD = 0, peak = null, ended = null, draws = 0, drawsOff = 0, moved = 0;
            while (t < 4) {
                V23.stage._step(dt);
                t += dt;
                const s = V23.stage._state();
                moved = Math.max(moved, Math.hypot(s.holderAt[0], s.holderAt[1]));
                if (s.preview) {
                    const b = V23.stage._pose().bones;
                    for (let i = 0; i < b.length; i++) maxD = Math.max(maxD, Math.abs(b[i] - idle[i]));
                    if (peak === null && s.preview.t >= P.peak) {
                        // the same frame with the preview FX shown and hidden: the stage's draws, and the figure and dressing's
                        const on = snap(true);
                        draws = V23.stage._state().stats.lastDraws;
                        const off = snap(false);
                        drawsOff = V23.stage._state().stats.lastDraws;
                        peak = diff(on, off);
                    }
                } else { ended = t; break; }
            }
            // V2.3 (EP-C, C20): the impact the look names, as startPreview chains it (never an impact equal to the recipe)
            const pv = look.previews[slot];
            const wantImpact = (pv && pv.impact && pv.impact !== pv.recipe) ? pv.impact : null;
            res = { slot, ok, draws, drawsOff, recipe: P && P.recipe, want: pv ? pv.recipe : null, wantImpact, impact: P && P.impact, dur: P && P.dur, peakAt: P && P.peak, ended, maxD, peak, hits, note: row.note || null, calls: calls.map((c) => c[0]),
                moved, movedEnd: Math.hypot(V23.stage._state().holderAt[0], V23.stage._state().holderAt[1]),
                busy: Object.values(V23.stage._state().busy).reduce((a, b) => a + b, 0), same: JSON.stringify(agentSystem.stateByAgent[game.activeAgent]) === stBefore && gameTime === gt0 && game.ultPoints === ult0 };
        } finally { while (restore.length) restore.pop()(); }
        res.touched = touched;
        out.push(res);
    }
    V23.stage._manual(false);
    return out;
}

test('every agent x 4 previews on a ticked display clock: motion, FX pixels, sound, isolation, timing', { timeout: 300000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ viewport: { width: 800, height: 450 }, initScript: initPage });
    // 6.11: the warm-up no longer leaves the showcase visible, and in play the stage is idle (0 draws)
    const s0 = await evaluate(() => ({ visible: mainMenu.showcase.visible, active: V23.stage.active(), menu: mainMenu.open }));
    assert.deepEqual(s0, { visible: false, active: false, menu: false }, 'after the warm-up: the stage root hidden, the stage closed');
    await evaluate(installSnapper);
    await evaluate(wrapStage);
    await evaluate(() => { game.soundEnabled = true; soundFX.ensureContext(); tacticalDirector.toggleAgentPicker(true); });
    await frames(2);
    const role = process.env.ROLE ? String(process.env.ROLE).toUpperCase() : null;
    const ids = await evaluate((role) => AGENT_ORDER.filter((id) => !role || AGENT_DEFS[id].role === role), role);
    // V2.3 (EP-C): the recipe guard's data, the whole roster (asserted after the previews below)
    const names = await evaluate(readPreviewNames);
    const guard = recipeGuard(names, RECIPES_STRICT);
    const problems = [], lines = [];
    for (const id of ids) {
        const res = await evaluate(runAgent, { id });
        const full = id === 'sage' || id === 'omen';
        for (const r of res) {
            const tag = `${id}.${r.slot}`, cap = r.slot === 'x' ? 2.8 : 2.4;
            const p = (msg) => problems.push(`${tag}${full ? ' (pilot)' : ''}: ${msg}`);
            const n0 = problems.length;
            // V2.3 (EP-C): the slot's coverage-matrix cell, printed before any assertion (a red cell shows its problems)
            if (!r.ok) { p('did not start'); matrix(id, PREVIEW_COLUMN[r.slot], false, 'did not start'); continue; }
            if (!r.recipe) p('no recipe');
            // V2.3 (EP-C, C20): every look (stubs and full entries) plays the recipe and the impact it names: a misspelt name
            // would fall back silently to the look-tag base or selfAura, or drop the impact (the pilots' looks name their own
            // recipes, design 4.1, 4.2)
            if (r.recipe !== r.want) p(`plays ${r.recipe}, the look names ${r.want}`);
            if ((r.impact || null) !== r.wantImpact) p(`chains ${r.impact || 'no impact'}, the look names ${r.wantImpact}`);
            if (!(r.dur >= 1.2 - 1e-9 && r.dur <= cap + 1e-9)) p(`duration ${r.dur} outside 1.2-${cap} s`);
            if (r.ended === null || r.ended > r.dur + 1 / 60 + 1e-6) p(`did not end within its duration (${r.ended} > ${r.dur})`);
            if (r.busy !== 0) p(`${r.busy} pool entries still busy after it ended`);
            // the figure is back on its mark after every preview (riftBlink moves it to its second rift and back)
            if (r.movedEnd > 1e-6) p(`the figure left ${r.movedEnd.toFixed(3)} m off its mark`);
            if (full && r.recipe === 'riftBlink' && !(r.moved > 0.5)) p(`riftBlink: the figure never stood at the second rift (${r.moved.toFixed(2)} m)`);
            if (!(r.maxD >= 0.15)) p(`the gesture barely moves the figure (${r.maxD.toFixed(3)} rad)`);
            if (!(r.peak >= 0.003)) p(`no FX pixel change at the peak (${r.peak === null ? 'no peak' : (r.peak * 100).toFixed(2) + '%'})`);
            const missed = r.calls.filter((m) => !(r.hits[m] > 0));
            if (!r.calls.length && !r.note) p('no sound and no documented null');
            if (missed.length) p(`sound spy missed ${missed.join(', ')}`);
            const t = Object.keys(r.touched);
            if (t.length) p(`touched ${t.join(', ')}`);
            if (!r.same) p('agent state, ultimate points or game time changed');
            // design 15: the stage while open draws at most 36 figure draws + 5 dressing + 24 FX = 65 (the intro node's rift and
            // spark cards show in an intro, never in a preview): the peak frame's draws with the FX hidden (the figure and the
            // dressing) at most 41, the FX's own share (shown minus hidden) at most 24, the whole at most 65
            if (!(r.draws > 0 && r.draws <= 36 + 5 + 24)) p(`stage draws at the peak ${r.draws} (budget 65)`);
            if (!(r.drawsOff > 0 && r.drawsOff <= 36 + 5)) p(`figure and dressing draws at the peak ${r.drawsOff} (budget 41)`);
            if (!(r.draws - r.drawsOff >= 0 && r.draws - r.drawsOff <= 24)) p(`preview FX draws at the peak ${r.draws - r.drawsOff} (budget 24)`);
            const text = `${r.recipe}${r.impact ? '+' + r.impact : ''}${r.moved > 0 ? ` moved ${r.moved.toFixed(2)} m` : ''} draws ${r.draws} (fx ${r.draws - r.drawsOff}) dur ${r.dur.toFixed(2)} s ended ${r.ended === null ? 'never' : r.ended.toFixed(2) + ' s'} peak ${r.peakAt.toFixed(2)} s fx ${((r.peak || 0) * 100).toFixed(1)}% gesture ${r.maxD.toFixed(2)} rad sound ${r.calls.join('+') || r.note}`;
            lines.push(`PREVIEW ${tag} ${text}`);
            matrix(id, PREVIEW_COLUMN[r.slot], problems.length === n0, problems.length === n0 ? text : problems.slice(n0).join('; '));
        }
    }
    for (const l of lines) console.log(l);
    // V2.3 (EP-C): the recipe guard (C18, C20, G11, X29), the whole roster
    console.log('RECIPES ' + JSON.stringify({ strict: RECIPES_STRICT, recipes: names.recipes.length, tag: names.tag.length, stubs: names.rows.filter((r) => r.stub).length, outsideTag: guard.owners, stubRepeats: guard.notes }));
    assert.deepEqual(guard.problems, [], 'preview recipes: every name a SHOWROOM recipe, pilot recipes in pilot looks only, one agent per recipe outside the tag recipes, no ' + (RECIPES_STRICT ? 'look (RECIPES_STRICT=1: stubs included)' : 'full look') + ' playing one chain on two slots');
    assert.deepEqual(problems, []);
    assert.equal(lines.length, ids.length * 4);
    // the pilots' signature intros on the ticked clock (design 4.1, 4.2, 6.4)
    if (!role || role === 'SENTINEL' || role === 'CONTROLLER') {
        const I = {};
        for (const id of ['sage', 'omen']) if (ids.indexOf(id) >= 0) I[id] = await evaluate(runIntro, { id });
        for (const [id, r] of Object.entries(I)) {
            const f = (x) => (typeof x === 'number' ? x.toFixed(3) : x);
            console.log(`INTRO ${id} ${r.intro} ${r.introMs} ms: ` + r.samples.map((q) => `${q.at}s clip ${q.clip} rift ${f(q.rift)} halo ${q.halo} turn ${f(q.riftYaw)} rootZ ${f(q.rootZ)} shard ${f(q.shard)} sparks ${q.sparks} introPix ${(q.introPix * 100).toFixed(2)}%`).join('; ') +
                ` | ended ${r.end.t.toFixed(2)} s, ${r.end.sparks} sparks, idle ${r.end.clip}`);
            assert.ok(r.samples.every((q) => q.clip === 'intro'), `${id}: the intro plays through 1.0 s`);
            assert.ok(r.end.clip === 'idle' && r.end.t <= Math.min(1.4, r.introMs / 1000) + 1 / 30, `${id}: the intro ends within ${r.introMs} ms (at most 1.4 s), then the idle`);
        }
        if (I.sage) {
            const [a, b, c] = I.sage.samples;
            assert.equal(I.sage.intro, 'assembleCrystal');
            assert.ok(a.shard > 0.15 && c.shard < 0.03 && a.shard > b.shard, `sage: the shards converge on the crystal (${a.shard.toFixed(3)} -> ${b.shard.toFixed(3)} -> ${c.shard.toFixed(3)} m)`);
            assert.ok(I.sage.end.sparks >= 1, 'sage: the crystal locks with a spark');
            assert.ok(I.sage.riftMax === 0 && I.sage.yawMax === 0, 'sage: no rift, no turn');
        }
        if (I.omen) {
            const [a, b, c] = I.omen.samples;
            assert.equal(I.omen.intro, 'riftStep');
            assert.ok(a.rift > 0.5 && b.rift > 0.99 && c.rift === 0, `omen: the rift opens, holds and shuts (${a.rift.toFixed(2)}, ${b.rift.toFixed(2)}, ${c.rift.toFixed(2)})`);
            assert.ok(a.halo && b.halo && !c.halo, 'omen: the halo shows while the rift is open');
            assert.ok(a.riftYaw > 0.3 && b.riftYaw > 0.4 && I.omen.end.riftYaw < 0.05, `omen: the turntable turns while the rift is open, then back (${a.riftYaw.toFixed(2)}, ${b.riftYaw.toFixed(2)}, end ${I.omen.end.riftYaw.toFixed(3)})`);
            assert.ok(a.rootZ > 0.5 && b.rootZ < a.rootZ && Math.abs(c.rootZ) < 0.02, `omen: he steps through the rift (z ${a.rootZ.toFixed(2)} -> ${b.rootZ.toFixed(2)} -> ${c.rootZ.toFixed(2)} m)`);
            assert.ok(a.introPix >= 0.01 && b.introPix >= 0.01, `omen: the rift reads on the stage (${(a.introPix * 100).toFixed(1)}%, ${(b.introPix * 100).toFixed(1)}% of the rect)`);
            assert.ok(I.omen.end.sparks >= 8, `omen: the plates settle, a spark each (${I.omen.end.sparks})`);
        }
    }
    const rnd = await evaluate(() => ({ calls: window.__stageRand.calls, sites: window.__stageRand.sites.slice() }));
    assert.deepEqual(rnd, { calls: 0, sites: [] }, 'no Math.random call while a V23.stage function ran (every preview and intro above)');
    // the MVP pose (renderPose, design 13.3, for WP9): refused while the picker has the stage; in play it shows the agent's
    // figure in its MVP clip in the given rect on the display clock, then holds the clip's last frame (V2.3 coordinator:
    // WP9's card stays up after the clip) until renderPose(null) stops it; the same pose asked again (a resize) moves the
    // rect and keeps the clip's time
    const mvp = await evaluate(() => {
        const refused = V23.stage.renderPose('sage', { left: 20, top: 20, width: 220, height: 300 }, 'mvp', 600);
        tacticalDirector.toggleAgentPicker(false);
        const closed = V23.stage.active();
        const ok = V23.stage.renderPose('sage', { left: 20, top: 20, width: 220, height: 300 }, 'mvp', 600);
        V23.stage._manual(true);
        V23.stage._step(1 / 60);
        const s = V23.stage._state();
        const during = { active: s.active, ctx: s.ctx.mvp, fig: s.figAgent, clip: s.clip, rect: [s.rect.x, s.rect.y, s.rect.w, s.rect.h], gun: weaponGroup.visible };
        for (let i = 0; i < 40; i++) V23.stage._step(1 / 60);
        const s1 = V23.stage._state(), b1 = JSON.stringify(V23.stage._pose().bones);
        for (let i = 0; i < 10; i++) V23.stage._step(1 / 60);
        const s2 = V23.stage._state(), b2 = JSON.stringify(V23.stage._pose().bones);
        const afterEnd = { active: s2.active, ctx: s2.ctx.mvp, clip: s2.clip, ended: s1.pose.t >= s1.pose.dur, held: b1 === b2 };
        const moved = V23.stage.renderPose('sage', { left: 40, top: 30, width: 200, height: 280 }, 'mvp', 600);
        V23.stage._step(1 / 60);
        const s3 = V23.stage._state();
        const resized = { moved, rect: [s3.rect.x, s3.rect.y, s3.rect.w, s3.rect.h], kept: s3.pose.t > s3.pose.dur };
        V23.stage.renderPose('omen', { left: 20, top: 20, width: 220, height: 300 }, 'mvp', 2500);
        V23.stage._step(1 / 60);
        const omen = V23.stage._state().figAgent;
        V23.stage.renderPose(null);
        const stopped = V23.stage.active();
        V23.stage._manual(false);
        return { refused, closed, ok, during, afterEnd, resized, omen, stopped };
    });
    assert.deepEqual(mvp, { refused: false, closed: false, ok: true, during: { active: true, ctx: true, fig: 'sage', clip: 'mvp', rect: [20, 20, 220, 300], gun: true },
        afterEnd: { active: true, ctx: true, clip: 'mvp', ended: true, held: true }, resized: { moved: true, rect: [40, 30, 200, 280], kept: true }, omen: 'omen', stopped: false },
        'renderPose: refused over the picker; the MVP clip in its rect, then its last frame held; a resize keeps its time; renderPose(null) stops it');
    // the paused main menu: a preview there too
    await evaluate(() => { tacticalDirector.toggleAgentPicker(false); mainMenu.show('pause'); mainMenu.openAgentSelect(); tacticalDirector.inspectAgentInPicker('omen'); V23.stage.preview('x'); });
    await frames(3);
    assert.equal(await evaluate(() => (V23.stage._state().preview || {}).slot), 'x', 'previews play with the sim paused');
    await evaluate(() => { tacticalDirector.toggleAgentPicker(false); mainMenu.resume(); });
    await frames(2);
    const [programs, watermark, stalls] = await programState(page);
    assert.deepEqual([programs, stalls], [watermark, 0], 'no shader programs, no stalls');
    assert.deepEqual(errors, []);
});
