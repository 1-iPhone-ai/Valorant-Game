'use strict';
// V2.3 agent previews (WP3; design 6.8 and 17.1). One boot in play (the start screen skipped): first the warm-up's
// leftover-showcase fix (the stage root hidden and idle in play), then the in-game G picker (the sim live) for every agent
// in AGENT_ORDER (ROLE=<role> filters) x its 4 slots, each preview run on the stage's ticked display clock
// (V23.stage._manual / _step, 1/60 s steps, inside one evaluate so nothing else in the page runs meanwhile):
//  - the preview starts, its recipe exists (the look's override or the look-tag base) and its duration is 1.2-2.4 s
//    (an ultimate up to 2.8 s); it ends within that duration (pool released);
//  - the slot's gesture moves the figure (bone angles away from the idle by at least 0.15 rad);
//  - the stage's pixels change at the FX peak: the same frame rendered with the preview FX shown and hidden (the stage
//    pass into the canvas over black, read back) differs in at least 0.3% of the stage rect;
//  - the sound: every soundFX method the slot's PREVIEW_SOUNDS row names is called (a spy), or the row documents a null;
//  - isolation: no call into agentSystem, abilityLook, abilityLights, fxKit, castFX.start or gameNow while it runs, and
//    the agent state (charges, ultimate points) and game time unchanged.
// Sage and Omen (the pilots, full looks) are asserted in full; the 27 role-default stubs get the same checks (their looks
// resolve from data alone). Ends with programs == watermark and no stalls, then a preview in the paused main menu.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

function initPage() {
    Element.prototype.requestPointerLock = function () {};
    document.exitPointerLock = function () {};
}

// In the page: one agent's four previews on the ticked clock (see the header)
function runAgent(arg) {
    const id = arg.id, slots = ['c', 'q', 'e', 'x'], dt = 1 / 60;
    tacticalDirector.inspectAgentInPicker(id);
    V23.stage._manual(true);
    // the intro played out, then a little idle
    for (let i = 0; i < 110; i++) V23.stage._step(dt);
    const gl = renderer.getContext(), pr = renderer.getPixelRatio();
    // the stage rect rendered over black, read back (drawing-buffer pixels); fx shown or hidden
    const snap = (fx) => {
        const s = V23.stage._state(), r = s.rect, ch = s.canvas.h;
        const x = Math.round(r.x * pr), y = Math.round((ch - r.y - r.h) * pr), w = Math.max(1, Math.round(r.w * pr)), h = Math.max(1, Math.round(r.h * pr));
        V23.stage._fx(fx);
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
    const diff = (a, b) => { let n = 0; for (let i = 0; i < a.buf.length; i += 4) if (Math.abs(a.buf[i] - b.buf[i]) + Math.abs(a.buf[i + 1] - b.buf[i + 1]) + Math.abs(a.buf[i + 2] - b.buf[i + 2]) > 24) n++; return n / a.n; };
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
            let t = 0, maxD = 0, peak = null, ended = null, draws = 0;
            while (t < 4) {
                V23.stage._step(dt);
                t += dt;
                const s = V23.stage._state();
                if (s.preview) {
                    const b = V23.stage._pose().bones;
                    for (let i = 0; i < b.length; i++) maxD = Math.max(maxD, Math.abs(b[i] - idle[i]));
                    if (peak === null && s.preview.t >= P.peak) { const on = snap(true); draws = V23.stage._state().stats.lastDraws; peak = diff(on, snap(false)); }
                } else { ended = t; break; }
            }
            res = { slot, ok, draws, recipe: P && P.recipe, impact: P && P.impact, dur: P && P.dur, peakAt: P && P.peak, ended, maxD, peak, hits, note: row.note || null, calls: calls.map((c) => c[0]),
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
            if (!(r.dur >= 1.2 - 1e-9 && r.dur <= cap + 1e-9)) p(`duration ${r.dur} outside 1.2-${cap} s`);
            if (r.ended === null || r.ended > r.dur + 1 / 60 + 1e-6) p(`did not end within its duration (${r.ended} > ${r.dur})`);
            if (r.busy !== 0) p(`${r.busy} pool entries still busy after it ended`);
            if (!(r.maxD >= 0.15)) p(`the gesture barely moves the figure (${r.maxD.toFixed(3)} rad)`);
            if (!(r.peak >= 0.003)) p(`no FX pixel change at the peak (${r.peak === null ? 'no peak' : (r.peak * 100).toFixed(2) + '%'})`);
            const missed = r.calls.filter((m) => !(r.hits[m] > 0));
            if (!r.calls.length && !r.note) p('no sound and no documented null');
            if (missed.length) p(`sound spy missed ${missed.join(', ')}`);
            const t = Object.keys(r.touched);
            if (t.length) p(`touched ${t.join(', ')}`);
            if (!r.same) p('agent state, ultimate points or game time changed');
            // design 15: the stage while open draws at most 36 figure draws + 5 dressing + 24 FX (+3 rift cards)
            if (!(r.draws > 0 && r.draws <= 68)) p(`stage draws at the peak ${r.draws}`);
            lines.push(`PREVIEW ${tag} ${r.recipe}${r.impact ? '+' + r.impact : ''} draws ${r.draws} dur ${r.dur.toFixed(2)} s ended ${r.ended.toFixed(2)} s peak ${r.peakAt.toFixed(2)} s fx ${(r.peak * 100).toFixed(1)}% gesture ${r.maxD.toFixed(2)} rad sound ${r.calls.join('+') || r.note}`);
        }
    }
    for (const l of lines) console.log(l);
    assert.deepEqual(problems, []);
    assert.equal(lines.length, ids.length * 4);
    // the MVP pose (renderPose, design 13.3, for WP9): refused while the picker has the stage; in play it shows the agent's
    // figure in its MVP clip in the given rect on the display clock, then closes by itself; renderPose(null) stops it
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
        const afterEnd = V23.stage.active();
        V23.stage.renderPose('omen', { left: 20, top: 20, width: 220, height: 300 }, 'mvp', 2500);
        V23.stage._step(1 / 60);
        const omen = V23.stage._state().figAgent;
        V23.stage.renderPose(null);
        const stopped = V23.stage.active();
        V23.stage._manual(false);
        return { refused, closed, ok, during, afterEnd, omen, stopped };
    });
    assert.deepEqual(mvp, { refused: false, closed: false, ok: true, during: { active: true, ctx: true, fig: 'sage', clip: 'mvp', rect: [20, 20, 220, 300], gun: true }, afterEnd: false, omen: 'omen', stopped: false },
        'renderPose: refused over the picker; the MVP clip in its rect for its time; renderPose(null) stops it');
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
