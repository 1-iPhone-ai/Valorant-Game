'use strict';
// V2.3 agent previews (WP3; design 6.8 and 17.1). One boot in play (the start screen skipped): first the warm-up's
// leftover-showcase fix (the stage root hidden and idle in play), then the in-game G picker (the sim live) for every agent
// in AGENT_ORDER (ROLE=<role> filters) x its 4 slots, each preview run on the stage's ticked display clock
// (V23.stage._manual / _step, 1/60 s steps, inside one evaluate so nothing else in the page runs meanwhile):
//  - the preview starts, its recipe exists (the look's override or the look-tag base) and its duration is 1.2-2.4 s
//    (an ultimate up to 2.8 s); it ends within that duration (pool released, the figure back on its mark: Omen's
//    riftBlink stands him at its second rift and walks him back);
//  - the slot's gesture moves the figure (bone angles away from the idle by at least 0.15 rad);
//  - the stage's pixels change at the FX peak: the same frame rendered with the preview FX shown and hidden (the stage
//    pass into the canvas over black, read back) differs in at least 0.3% of the stage rect;
//  - the sound: every soundFX method the slot's PREVIEW_SOUNDS row names is called (a spy), or the row documents a null;
//  - isolation: no call into agentSystem, abilityLook, abilityLights, fxKit, castFX.start or gameNow while it runs, and
//    the agent state (charges, ultimate points) and game time unchanged;
//  - no Math.random call while a V23.stage function is on the stack (a counter installed before the game script; every
//    V23.stage function raises its depth), over all 116 previews.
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
            res = { slot, ok, draws, drawsOff, recipe: P && P.recipe, want: look.previews[slot] ? look.previews[slot].recipe : null, impact: P && P.impact, dur: P && P.dur, peakAt: P && P.peak, ended, maxD, peak, hits, note: row.note || null, calls: calls.map((c) => c[0]),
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
    const problems = [], lines = [];
    for (const id of ids) {
        const res = await evaluate(runAgent, { id });
        const full = id === 'sage' || id === 'omen';
        for (const r of res) {
            const tag = `${id}.${r.slot}`, cap = r.slot === 'x' ? 2.8 : 2.4;
            const p = (msg) => problems.push(`${tag}${full ? ' (pilot)' : ''}: ${msg}`);
            if (!r.ok) { p('did not start'); continue; }
            if (!r.recipe) p('no recipe');
            // the pilots' looks name their own recipes (design 4.1, 4.2): a misspelt override would fall back to a tag recipe
            if (full && r.recipe !== r.want) p(`plays ${r.recipe}, the look names ${r.want}`);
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
            lines.push(`PREVIEW ${tag} ${r.recipe}${r.impact ? '+' + r.impact : ''}${r.moved > 0 ? ` moved ${r.moved.toFixed(2)} m` : ''} draws ${r.draws} (fx ${r.draws - r.drawsOff}) dur ${r.dur.toFixed(2)} s ended ${r.ended.toFixed(2)} s peak ${r.peakAt.toFixed(2)} s fx ${(r.peak * 100).toFixed(1)}% gesture ${r.maxD.toFixed(2)} rad sound ${r.calls.join('+') || r.note}`);
        }
    }
    for (const l of lines) console.log(l);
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
