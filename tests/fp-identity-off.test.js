'use strict';
// V2.3 first-person identity (WP4; design 2.5, 7.1 and 17.1), one boot with Agent Identity saved 'off':
//  - nothing is built: the V2.2 hands (0xffdbac), no arms, and the off-hand drawRange API (V23.fp.offHand) follows every
//    hands swap on V2.2's own geometries (a tier change while the support hand is away, and back);
//  - then the settings Reset path turns identity on (settingsManager.applyAllSettings: V23.core.applySettings(cfg, null),
//    which applies nothing yet): the first cast builds nothing inside castAbility (it keeps V2.2's gesture), the set is
//    built and applied by the end of that frame's task, and the next cast plays its gesture. (Once CORE's
//    applySettings(cfg, null) builds and applies at the settings change, the set is applied before the first cast; the
//    test then checks that branch: the cast still builds nothing.) Programs == watermark, no stalls.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

const SETTINGS_KEY = 'valorant_v16_user_settings';

test('Agent Identity off from boot: nothing built, the off-hand drawRange follows every hands swap; the Reset path builds outside the cast', { timeout: 300000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'medium', viewport: { width: 480, height: 270 }, initArg: SETTINGS_KEY, initScript: (key) => {
        try { const o = JSON.parse(localStorage.getItem(key) || '{}'); o.agentIdentity = 'off'; localStorage.setItem(key, JSON.stringify(o)); } catch (e) {}
    } });
    await frames(4);
    const r = await evaluate(() => {
        Element.prototype.requestPointerLock = function () {};
        document.exitPointerLock = function () {};
        const out = { identity: game.userSettings.agentIdentity, enabled: V23.core.enabled(), built: V23.fp.state.built };
        const m = game.weapons.pistol.model, h = m.children.find((c) => c.userData.isHands);
        const dr = (g) => [g.drawRange.start, g.drawRange.count];
        const n = (g) => (g.index ? g.index.count : g.attributes.position.count);
        out.skin = h.material.color.getHexString() === new THREE.Color(0xffdbac).convertSRGBToLinear().getHexString();
        out.arms = m.children.some((c) => c.userData.isAgentArm);
        const g0 = h.geometry, wasHd = characterDetail.enabled;
        out.api = V23.fp.offHand(m, true);
        out.g0 = [dr(g0), n(g0)];
        characterDetail.set(!wasHd);   // a tier swap while the support hand is away (a reload on an Auto-quality step)
        const g1 = h.geometry;
        out.swapped = g1 !== g0;
        out.g1 = [dr(g1), n(g1)];
        out.g0After = dr(g0);
        V23.fp.offHand(m, false);   // the reload ends
        out.g1Shown = dr(g1);
        V23.fp.offHand(m, true);    // another reload, and the tier goes back during it
        characterDetail.set(wasHd);
        out.back = h.geometry === g0;
        out.g0Back = dr(g0); out.g1Back = dr(g1);
        V23.fp.offHand(m, false);
        out.final = [dr(g0), dr(g1)];
        out.builtAfter = V23.fp.state.built;
        return out;
    });
    assert.deepEqual([r.identity, r.enabled, r.built, r.skin, r.arms], ['off', false, false, true, false], 'identity off from boot: V2.2 hands, nothing built');
    assert.equal(r.api, true);
    assert.deepEqual(r.g0[0], [0, r.g0[1] / 2], 'the left hand away on the V2.2 geometry');
    assert.equal(r.swapped, true, 'the tier swap changed the hands geometry');
    assert.deepEqual(r.g1[0], [0, r.g1[1] / 2], 'the new geometry takes the off-hand state');
    assert.deepEqual(r.g0After, [0, Infinity], 'the geometry left behind draws whole again');
    assert.deepEqual(r.g1Shown, [0, Infinity], 'offHand(false) on the new geometry');
    assert.equal(r.back, true);
    assert.deepEqual([r.g0Back, r.g1Back], [[0, r.g0[1] / 2], [0, Infinity]], 'the swap back carries the state again');
    assert.deepEqual(r.final, [[0, Infinity], [0, Infinity]], 'both hands on both geometries at the end');
    assert.equal(r.builtAfter, false, 'still nothing built');
    let [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark);
    assert.equal(stalls, 0);

    // ---- the settings Reset path turns Agent Identity on --------------------------------------------------------------
    const reset = await evaluate(() => {
        window.updateEnemies = () => {};
        try { tacticalEnhancements.toggleWingmanAI(false); } catch (e) {}
        game.userSettings.agentIdentity = 'on';
        settingsManager.applyAllSettings(false);   // the Reset button's and the settings load's path (V23.core.applySettings(cfg, null))
        game.userSettings.infiniteAbilities = true;
        const st = V23.fp.state;
        return { enabled: V23.core.enabled(), built: st.built, applied: st.applied };
    });
    assert.equal(reset.enabled, true, 'identity on after the Reset path');
    await frames(3);
    const first = await evaluate(() => {
        const st = V23.fp.state, hands = game.weapons.rifle.model.children.find((c) => c.userData.isHands);
        const out = { before: { built: st.built, applied: st.applied, builds: st.builds } };
        const t0 = performance.now();
        agentSystem.castAbility('c');
        out.castMs = performance.now() - t0;
        out.inCast = { builds: st.builds, built: st.built, active: !!castFX.active, skip: !!castFX.active && st.skip === castFX.active, gesture: st.cur ? st.cur.name : null, grouped: !!hands.geometry.userData.v23Src };
        return out;
    });
    await frames(2);
    // V2.3 (EP-B, review 1): the Reset path is the first switch-on after an identity-off boot (CORE's switch-on frames):
    // in live play its frames wait and FP is held, so the cast queues no build (round 1 built the whole set at the end of
    // the cast's task: the unstaged path); the pause menu (a staged state) runs them, then play goes on
    const still = await evaluate(() => {
        const st = V23.fp.state, a = castFX.active;
        return { built: st.built, applied: st.applied, builds: st.builds, switching: V23.core.stats.switching, frames: V23.core.stats.switchOn ? V23.core.stats.switchOn.frames.length : -1,
            firstStill: { active: !!a, gesture: a && st.cur && st.cur.active === a ? st.cur.name : null } };
    });
    await evaluate(() => { if (castFX.active) { castFX.active = null; castFX.hide(); } mainMenu.show('pause'); });
    await page.waitForFunction(() => !V23.core.stats.switching, null, { timeout: 120000 });
    await evaluate(() => mainMenu.hide());
    await frames(2);
    const next = await evaluate(() => {
        const st = V23.fp.state, hands = game.weapons.rifle.model.children.find((c) => c.userData.isHands);
        const out = { built: st.built, applied: st.applied, builds: st.builds, buildMs: st.buildMs, grouped: !!hands.geometry.userData.v23Src, arm: game.weapons.rifle.model.children.some((c) => c.userData.isAgentArm && c.visible) };
        const b0 = st.builds;
        agentSystem.castAbility('q');
        out.next = { builds: st.builds - b0, gesture: st.cur ? st.cur.name : null };
        if (castFX.active) { castFX.active = null; castFX.hide(); }
        return out;
    });
    console.log('V23RESET ' + JSON.stringify({ reset, first, still, next }));
    if (first.before.applied) {
        // CORE built and applied it at the settings change (applySettings(cfg, null) after boot)
        assert.equal(first.inCast.builds, first.before.builds, 'the first cast builds nothing');
        assert.ok(first.inCast.gesture, 'the first cast plays its gesture');
    } else {
        // CORE applied nothing at the settings change: the cast builds nothing, keeps V2.2's gesture, and the build runs
        // at the end of that frame's task
        assert.deepEqual([first.before.built, first.inCast.builds, first.inCast.built, first.inCast.active, first.inCast.skip, first.inCast.gesture, first.inCast.grouped],
            [false, 0, false, true, true, null, false], 'the first cast builds nothing inside castAbility and keeps V2.2\'s gesture');
        assert.deepEqual(still.firstStill.gesture, null, 'that cast stays V2.2\'s to its end');
    }
    assert.deepEqual([still.built, still.applied, still.builds, still.switching, still.frames], [false, false, 0, true, 0], 'in live play nothing is built or applied: the switch-on frames wait for a staged state');
    assert.deepEqual([next.built, next.applied, next.builds, next.grouped, next.arm], [true, true, 1, true, true], 'built and applied once, outside the cast (the switch-on frames, in the pause menu): grouped hands and the arms');
    assert.deepEqual([next.next.builds, !!next.next.gesture], [0, true], 'the next cast builds nothing and plays its gesture');
    await frames(4);
    [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark, 'programs == watermark after the build');
    assert.equal(stalls, 0, 'no stalls');
    assert.deepEqual(errors, []);
});

// V2.3 (EP-B, review 2): the switch-on's steps measured in a fresh identity-off boot (the pill in the pause menu; nothing
// else runs): [{ unit, ms }], the call first
async function switchOnSpans() {
    const { evaluate, page } = await boot({ quality: 'medium', initArg: SETTINGS_KEY, initScript: (key) => {
        Element.prototype.requestPointerLock = function () {};
        document.exitPointerLock = function () {};
        try { const o = JSON.parse(localStorage.getItem(key) || '{}'); o.agentIdentity = 'off'; localStorage.setItem(key, JSON.stringify(o)); } catch (e) {}
    } });
    await evaluate(() => { window.updateEnemies = () => {}; mainMenu.show('pause'); settingsManager.toggleSettings(true); document.querySelector('#setting-agent-identity-pills [data-agentidentity="on"]').click(); });
    await page.waitForFunction(() => !V23.core.stats.switching, null, { timeout: 180000, polling: 50 });
    return evaluate(() => { const rec = V23.core.stats.switchOn; return [{ unit: 'call', ms: rec.call }].concat(rec.frames.map((f) => ({ unit: f.unit, ms: f.ms }))); });
}

// V2.3 (gate, review 2): a second boot with Agent Identity saved 'off', switched on through the settings pill after the
// warm-up (V23.core.applySettings(cfg, 'agentIdentity'): the first switch-on builds the set, design 2.5).
// V2.3 (EP-B): the switch-on is split over the frames that follow, each under 30 ms (design 2.5): the call builds the kit
// superset (with the part pool) and syncs the bots, then the frames build and apply the active agent's set and draw its
// warm set (its own set, the cast pose geometries and the guns' grouped hands) in chunks of at most 256 KB a frame (V2.3
// (EP-B, review 2): every frame: the cast set's shared pose buffer, positions and normals 201 KB each, is sent a vertex
// attribute at a time, where round 2 excused it as one 423 KB unit), then the staged builder builds
// its show and world LODs and every other agent's set (its arm pair, forearm halves and cast forearms, each drawn through
// the rest-set path). Review 1: the pill clicked in live play (the settings panel opened in a round does not pause it)
// starts no frame there: the phases wait for one of the staged builder's states (here the pause menu), and nothing is
// applied or built before them. So nothing uploads in play afterwards: 0 gl.bufferData and 0 texImage calls across the
// first cast and ultimate, the
// tactical and empty reloads on the rifle and the pistol, the first sniper equip with its reload (the sniper's hands are
// outside the view at rest) and the first knife equip (review 2 found 10 gl.bufferData calls there: the cup pose's index
// at the first tactical reload and the pistol, sniper and knife grouped hands at each gun's first view, when the rest
// set's draw marked the active set drawn and its warm draw was skipped).
// Every V2.2 first use of these walks (the guns' parts, magFX drops, spare magazines) runs with identity off before the
// switch, so what is recorded after it is the switch's own. Programs == watermark, no stalls, no page errors.
// V2.3 (EP-B, review 2): a switch-on step at 30 ms or over in this run (frame CPU: the machine's load and the garbage
// collector count in it) is measured again on its own: the same switch-on in a fresh identity-off boot (the pill in the
// pause menu), up to two more times; the step fails only when every measurement of it is over (as identity-budget does
// for the staged units). The call's kit superset and part pool are PARTS' work that cannot split (BOTKIT reads the whole
// superset), and the 'fpArms' frame PARTS' expansion of the look.
test('gate: identity switched on after the warm-up upload-draws the whole first-person set in its switch-on frames (each under 30 ms); nothing uploads in play', { timeout: 600000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'medium', initArg: SETTINGS_KEY, initScript: (key) => {
        // headless pointer lock leaks renderer memory when play resumes many times
        Element.prototype.requestPointerLock = function () {};
        document.exitPointerLock = function () {};
        try { const o = JSON.parse(localStorage.getItem(key) || '{}'); o.agentIdentity = 'off'; localStorage.setItem(key, JSON.stringify(o)); } catch (e) {}
    } });
    const pre = await evaluate(() => ({ enabled: V23.core.enabled(), built: V23.fp.state.built, watermark: perfTelemetry.programWatermark }));
    assert.deepEqual([pre.enabled, pre.built, pre.watermark > 0], [false, false, true], 'identity off from boot, nothing built, the warm-up done');
    await evaluate(() => {
        window.updateEnemies = () => {};
        try { tacticalEnhancements.toggleWingmanAI(false); } catch (e) {}
        game.userSettings.weaponAnims = 'v23';
        game.userSettings.infiniteAmmo = false;
        // the GL spy: every gl.bufferData and texImage* call while __rec is on, with the point it came at and the array it
        // uploaded (named afterwards by the geometry that holds it)
        const gl = renderer.getContext();
        window.__up = []; window.__rec = false; window.__pt = '';
        for (const fn of ['bufferData', 'texImage2D', 'texImage3D', 'compressedTexImage2D']) {
            const f = gl[fn];
            if (typeof f !== 'function') continue;
            gl[fn] = function () { if (window.__rec) __up.push({ at: __pt, fn: fn, data: fn === 'bufferData' ? arguments[1] : null }); return f.apply(this, arguments); };
        }
        window.__name = (arr) => {
            if (!arr || typeof arr === 'number') return String(arr);
            const hits = new Set();
            const look = (g, label) => {
                if (!g) return;
                if (g.index && g.index.array === arr) hits.add(label + ':' + (g.name || 'geometry') + ':index');
                for (const k in g.attributes) if (g.attributes[k].array === arr) hits.add(label + ':' + (g.name || 'geometry') + ':' + k);
            };
            for (const sc of [viewmodelScene, scene]) sc.traverse((o) => { if (o.geometry) look(o.geometry, o.name || o.type); });
            return hits.size ? [...hits].join(' | ') : 'unnamed ' + arr.constructor.name + '(' + arr.length + ')';
        };
        // a reload set up and stretched (its clip made 1e8 ms long) so each point is a rendered frame however slow they are
        window.__reload = (gun, ammo) => {
            if (vmAnim.clip) vmAnim.finishClip(game.weapons[game.activeWeapon]);
            game.reloading = false; equipGun(gun);
            if (vmAnim.clip) vmAnim.finishClip(game.weapons[game.activeWeapon]);
            const w = game.weapons[game.activeWeapon]; w.ammo = ammo; reload();
            const c = vmAnim.clip; c.dur = 1e8; window.__walk = c;
            return { active: game.activeWeapon, clip: c.kind };
        };
        // a cast's first-person part (castFX.start: H16.2 starts the look's gesture), stretched the same way
        window.__cast = (key) => {
            const [a, slot] = key.split('.'), kind = slot === 'x' ? 'ult' : 'cast';
            if (castFX.active) { castFX.active = null; castFX.hide(); }
            castFX.start(kind, AGENT_DEFS[a].themeColor, key);
            castFX.active.dur = 1e8; window.__walk = castFX.active;
        };
        // the knife taken out, its draw stretched the same way
        window.__equip = (slot) => {
            if (vmAnim.clip) vmAnim.finishClip(game.weapons[game.activeWeapon]);
            game.reloading = false;
            switchWeapon(slot);
            const c = vmAnim.clip;
            if (c) c.dur = 1e8;
            window.__walk = c || { start: 0 };
            return { active: game.activeWeapon, clip: c ? c.kind : null };
        };
    });
    const PTS = [0.05, 0.12, 0.2, 0.3, 0.5, 0.7, 0.85];
    const equips = [];
    const walk = async (label, setup, arg) => {
        const r = await evaluate(([s, a]) => window[s](...a), [setup, arg]);
        if (/sniper|knife/.test(label)) equips.push(Object.assign({ label }, r));
        for (const p of PTS) {
            await evaluate(([p, l]) => { window.__pt = l + '@' + p; __walk.start = performance.now() - p * 1e8; }, [p, label]);
            await frames(1);
        }
        await evaluate(() => {
            window.__pt = 'end';
            if (vmAnim.clip === __walk) vmAnim.finishClip(game.weapons[game.activeWeapon]);
            if (castFX.active === __walk) { castFX.active = null; castFX.hide(); }
            game.reloading = false;
        });
        await frames(1);
    };
    const walks = async (pfx) => {
        await walk(pfx + ':cast', '__cast', ['jett.c']);
        await walk(pfx + ':ult', '__cast', ['jett.x']);
        await walk(pfx + ':tactical', '__reload', ['vandal', 1]);
        await walk(pfx + ':empty', '__reload', ['vandal', 0]);
        await walk(pfx + ':pistol-tactical', '__reload', ['classic', 1]);
        await walk(pfx + ':pistol-empty', '__reload', ['classic', 0]);
        // the sniper's first equip with its first reload (at rest its hands are outside the view: the reload brings them in)
        await walk(pfx + ':sniper', '__reload', ['operator', 1]);
        await walk(pfx + ':knife', '__equip', ['knife']);
    };
    // V2.2's own first uses, identity off
    await walks('off');
    await evaluate(() => { equipGun('vandal'); if (vmAnim.clip) vmAnim.finishClip(game.weapons[game.activeWeapon]); });
    await frames(3);
    const take = () => evaluate(() => { const r = __up.map((u) => ({ at: u.at, fn: u.fn, what: __name(u.data) })); __up.length = 0; return r; });
    // the switch-on, in live play, through the settings pill (applySettings(cfg, 'agentIdentity')): its frames wait
    const sw0 = await evaluate(() => {
        window.__up.length = 0; window.__rec = true; window.__pt = 'switch';
        settingsManager.toggleSettings(true);
        document.querySelector('#setting-agent-identity-pills [data-agentidentity="on"]').click();
        window.__pt = 'after-switch';
        const st = V23.fp.state;
        return { enabled: V23.core.enabled(), built: st.built, applied: st.applied, switching: V23.core.stats.switching, play: !game.paused && !game.agentPickerOpen && !mainMenu.open, state: V23.core.stats.state };
    });
    await frames(8);
    const live = await evaluate(() => ({ frames: V23.core.stats.switchOn.frames.length, built: V23.fp.state.built, applied: V23.fp.state.applied, switching: V23.core.stats.switching, state: V23.core.stats.state }));
    // then the pause menu (a staged state): the switch-on frames run, then the staged builder's units
    await evaluate(() => { settingsManager.toggleSettings(false); mainMenu.show('pause'); });
    await page.waitForFunction(() => !V23.core.stats.switching, null, { timeout: 120000 });
    await page.waitForFunction(() => V23.core.stats.queue.length === 0 && !V23.core.stats.job, null, { timeout: 300000, polling: 100 });
    const sw = await evaluate(() => {
        const st = V23.fp.state, rec = V23.core.stats.switchOn;
        return { enabled: V23.core.enabled(), built: st.built, applied: st.applied, builds: st.builds, restDrawn: st.restDrawn, sets: st.setsDrawn.length, uploads: st.agentUploads, n: AGENT_ORDER.length,
            call: rec.call, frames: rec.frames.map((f) => ({ phase: f.phase, unit: f.unit, ms: +f.ms.toFixed(2), kb: f.bytes / 1024, frame: f.frame })), done: rec.done,
            late: st.lateSets, built2: (V23.core.stats.built[game.activeAgent] || []).slice().sort(), identityBuilt: V23.core.stats.identityBuilt, flush: V23.core.stats.flush };
    });
    await evaluate(() => mainMenu.hide());
    await frames(3);
    const atSwitch = await take();
    const rest = await evaluate(() => V23.fp.state.rest);
    assert.deepEqual([sw0.enabled, sw0.built, sw0.applied, sw0.switching, sw0.play, sw0.state], [true, false, false, true, true, 0], 'the pill turned identity on in live play; the call builds no first-person set (its frames do)');
    assert.deepEqual(live, { frames: 0, built: false, applied: false, switching: true, state: 0 }, 'in live play (the settings panel does not pause it) no switch-on frame runs: nothing built or applied');
    assert.deepEqual([sw.enabled, sw.built, sw.applied, sw.builds, sw.done, sw.late, sw.identityBuilt, sw.flush], [true, true, true, 1, true, 0, true, null], 'the switch-on frames, in the pause menu, built and applied the set once (no flush)');
    assert.deepEqual(sw.built2, ['show', 'world'], 'and the staged builder built the active agent\'s show and world LODs');
    // design 2.5: the switch-on's call and each of its frames under 30 ms (frame CPU: V2.3 (EP-B, review 2): a step over it
    // is measured again in a fresh boot, see the header)
    // (each step keyed by its unit and its count among the steps of that unit, so a fresh boot's same step is found)
    const keyed = (list) => { const n = {}; return list.map((f) => Object.assign({ key: f.unit + '#' + (n[f.unit] = (n[f.unit] || 0) + 1) }, f)); };
    const spans = keyed([{ phase: 'call', unit: 'call', ms: sw.call }].concat(sw.frames));
    const slow = spans.filter((f) => !(f.ms < 30));   // (measured again at the end: a fresh boot closes this page)
    // design 15: each switch-on frame uploads at most 256 KB (V2.3 (EP-B, review 2): every frame, the shared pose buffer's
    // positions and normals a frame apart), and every three frames in a row as well
    assert.deepEqual(sw.frames.filter((f) => f.kb > 256), [], `each switch-on frame at most 256 KB: ${JSON.stringify(sw.frames.map((f) => f.unit + ' ' + f.kb))}`);
    assert.ok(sw.frames.some((f) => f.unit === 'fpUp:attr'), 'the shared pose buffer sent a vertex attribute at a time');
    const byFrame = new Map();
    for (const f of sw.frames) byFrame.set(f.frame, (byFrame.get(f.frame) || 0) + f.kb);
    const wins = [...byFrame.keys()].map((f) => [f, [0, 1, 2].reduce((a, k) => a + (byFrame.get(f + k) || 0), 0)]);
    assert.deepEqual(wins.filter(([, kb]) => kb > 256), [], 'every three switch-on frames in a row at most 256 KB');
    // identity on, the same walks: the first cast and ultimate, the reloads, the sniper and the knife
    await walks('on');
    await frames(3);
    const after = await take();
    await evaluate(() => { window.__rec = false; });
    console.log('V23SWITCHON ' + JSON.stringify({ sw0, sw, atSwitch: atSwitch.length, after: after.length, equips }));
    for (const e of equips) assert.equal(e.active, e.label.endsWith('knife') ? 'knife' : 'sniper', `${e.label}: the gun is out`);
    assert.deepEqual(after, [], 'after the switch-on: the first cast and ultimate, the tactical and empty reloads (rifle and pistol) and the first sniper and knife equips upload nothing (gl.bufferData, texImage)');
    assert.ok(atSwitch.length > 0, `the switch's build uploaded its set there (${atSwitch.length} calls)`);
    assert.deepEqual([sw.restDrawn + 1, sw.sets, rest], [sw.n, sw.n, null], `the switch-on frames drew every other agent's set through the rest-set path (${sw.restDrawn} of ${sw.n - 1}), and nothing waits for a draw`);
    assert.equal(sw.uploads, 1, 'and drew the active agent\'s warm set (its own set, the cast pose geometries and the guns\' grouped hands)');
    const ga = await evaluate(() => ({ grouped: !!game.weapons.rifle.model.children.find((c) => c.userData.isHands).geometry.userData.v23Src, arm: game.weapons.rifle.model.children.some((c) => c.userData.isAgentArm) }));
    assert.deepEqual(ga, { grouped: true, arm: true }, 'identity applied: the grouped hands and the arms');
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark, 'no shader compiled after the warm-up');
    assert.equal(stalls, 0, 'no first-use stalls');
    assert.deepEqual(errors, []);
    // V2.3 (EP-B, review 2): a switch-on step at 30 ms or over in the run, measured again in up to two fresh boots
    const again = [];
    const fine = (f) => again.some((a) => a.some((x) => x.key === f.key && x.ms < 30));
    for (let k = 0; k < 2 && slow.some((f) => !fine(f)); k++) again.push(keyed(await switchOnSpans()));
    if (slow.length) console.log('# EPB switch-on: steps at 30 ms or over in the run, measured again in a fresh boot: ' + JSON.stringify(slow.map((f) => [f.key, +f.ms.toFixed(1), again.map((a) => { const x = a.find((y) => y.key === f.key); return x ? +x.ms.toFixed(1) : null; })])));
    assert.deepEqual(slow.filter((f) => !fine(f)).map((f) => `${f.key} ${f.ms.toFixed(1)} ms`), [], `each switch-on step under 30 ms (the run: ${JSON.stringify(spans.map((f) => [f.key, +f.ms.toFixed(1)]))})`);
});
