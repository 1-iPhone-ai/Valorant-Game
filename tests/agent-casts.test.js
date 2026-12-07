'use strict';
// V2.3 in-match casts with the first-person identity (WP4; design 7.4 and 17.1). One boot, the Range on Ascent, bots
// frozen. For every agent (AGENT_ORDER; ROLE=<role> filters), C, Q, E and X (the ultimate) are each cast twice on the
// same game tick, once with Agent Identity on and once off (off is V2.2's path: same.js proves it equal to V2.2), each
// from the same set-up (tests/hifi-kit.js RECIPES: spot, aim, target, soul orb):
//  - the cast consumes a charge (the ultimate its points);
//  - its effect exists on that same tick, and is the same with identity on and off (what changed in agentSystem, the
//    ultimate state and you), with the same number of Math.random draws;
//  - with identity on, castFX plays the look's mapped gesture (gestures[slot], the ultimate gestures.x);
// then the second-stage weapon fires (Sova, Raze, Neon, Chamber ultimates) give the tap gesture with a visual kick and
// no Math.random draw, and a held fire (Neon's beam) holds its tap: no hidden frame, one palette layer per burst; no
// shader compiles and no first-use stalls. It prints the V23MATRIX cells for in-match casts.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');
const kit = require('./hifi-kit');

after(closeBrowser);

const ROLE = process.env.ROLE ? String(process.env.ROLE).toUpperCase() : null;
const matrix = (agent, column, ok, detail) => console.log('V23MATRIX ' + JSON.stringify({ agent, column, ok: !!ok, detail: detail === undefined ? '' : detail }));

test('in-match casts: every agent\'s C, Q, E and X consume, spawn on the same tick as V2.2 and play the mapped gesture', { timeout: 600000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'medium' });
    await evaluate((SPOT) => {
        Element.prototype.requestPointerLock = function () {};
        document.exitPointerLock = function () {};
        window.updateEnemies = () => {};
        try { tacticalEnhancements.toggleWingmanAI(false); } catch (e) {}
        tacticalDirector.setGameMode('range');
        window.updateEnemies = () => {};
        window.__SPOT = SPOT;
        // the state a cast can change on its own tick: agentSystem's pooled items (how many are out), its single items
        // and flags, numbers and booleans; the ultimate; you
        window.__sig = () => {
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
        // what the cast changed (the keys)
        window.__diff = (a, b) => Object.keys(b).filter((k) => a[k] !== b[k]);
        window.__identity = (on) => { game.userSettings.agentIdentity = on ? 'on' : 'off'; V23.core.applySettings(game.userSettings, 'agentIdentity'); };
        // the kit's clear: every ability item out ends through the normal update paths (next frame)
        window.__clear = () => {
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
        // V2.3 (M2 integration): the pooled items still out (inUse or active); __clear only sets their end times, and an
        // update frame on game time frees them, so a pass waits for this to reach 0 before it starts (a full pool would
        // otherwise make the next spawn reuse a busy item and the on/off counts differ by one)
        window.__busy = () => {
            let n = 0;
            for (const v of Object.values(agentSystem)) if (Array.isArray(v)) for (const it of v) if (it && typeof it === 'object' && (it.inUse === true || it.active === true)) n++;
            return n;
        };
        // one cast from its recipe's set-up; returns the charge, the tick's changes, the Math.random draws, the gesture
        window.__castOnce = (key, r, on) => {
            const [agent, slot] = key.split('.');
            __identity(on);
            game.userSettings.infiniteAbilities = false;
            game.userSettings.infiniteUlt = false;
            agentSystem.selectAgent(agent);
            game.ultActiveUntil = 0; game.ultAgent = null; game.ultChargesLeft = 0;
            if (castFX.active) { castFX.active = null; castFX.hide(); }
            const at = r.at || __SPOT, aim = r.aim || [-0.3, 0], cc = characterController;
            cc.position.set(at[0], at[1], at[2]); cc.prevSimPosition.copy(cc.position); if (cc.velocity) cc.velocity.set(0, 0, 0);
            camera.position.copy(cc.position);
            camera.rotation.set(aim[0], aim[1], 0, 'YXZ');
            if (cc.targetRotation) cc.targetRotation.y = aim[1];
            game.health = 100; game.shield = 50;
            if (r.away) for (const x of enemyObjects) { if (!x.isActive || x.hit) continue; x.mesh.position.set(40, 0, -40); x.poseDirty = true; syncEnemyBroadphase(x); }
            if (r.target) {
                const e = window.__tgt && window.__tgt.isActive && !window.__tgt.hit ? window.__tgt : enemyObjects.find((x) => x.isActive && !x.hit);
                if (e) { window.__tgt = e; e.mesh.position.set(r.target[0], 0, r.target[1]); e.poseDirty = true; e.health = Math.max(e.health, 1e6); syncEnemyBroadphase(e); }
            }
            if (r.orb) agentSystem.onActorEliminated('enemy', new THREE.Vector3(r.orb[0], 0, r.orb[1]));
            const st = slot === 'x' ? null : agentSystem.stateByAgent[agent][slot];
            if (st) st.charges = st.maxCharges;
            if (slot === 'x') game.ultPoints = game.maxUltPoints;
            const before = __sig(), real = Math.random;
            let draws = 0;
            Math.random = function () { draws++; return real(); };
            try {
                agentSystem.castAbility(slot);
                if (slot === 'x' && r.xFire) agentSystem.castAbility('x');
            } finally { Math.random = real; }
            const after = __sig();
            const cur = V23.fp.state.cur;
            const out = {
                charge: slot === 'x' ? (game.ultPoints === 0 && game.ultAgent === agent) : (st ? st.charges === st.maxCharges - 1 : false),
                changed: __diff(before, after), before, after, now: gameNow(), draws,
                kind: castFX.active ? castFX.active.kind : null, gesture: cur ? cur.name : null
            };
            game.userSettings.infiniteAbilities = true;
            game.userSettings.infiniteUlt = true;
            return out;
        };
    }, kit.SPOT);
    const agents = await evaluate((role) => AGENT_ORDER.filter((id) => !role || AGENT_DEFS[id].role === role), ROLE);
    assert.ok(agents.length >= (ROLE ? 1 : 29));
    const RECIPES = kit.RECIPES;
    // a key's state after the cast, comparable across the two passes (which run on different ticks, and where the
    // first pass's items and timers may still be out): pooled items as the number the cast added, a timer still ahead
    // relative to the cast's game time, everything else as it stands
    const norm = (r, k) => {
        const a = r.before[k], b = r.after[k];
        if (k.startsWith('N.')) return b - a;
        if (typeof b === 'number') return b > r.now + 1e-6 ? 'now+' + (b - r.now).toFixed(3) : (b === a ? 'unchanged' : 'delta' + (b - a).toFixed(6));
        return b;
    };
    const fails = [];
    // the agent's four casts in one pass (the same order and start state in both passes; each pass's items are cleared
    // and end through their update paths before the next pass)
    const pass = (agent, on) => evaluate(([agent, RECIPES, on]) => {
        const out = {};
        for (const slot of ['c', 'q', 'e', 'x']) {
            const key = agent + '.' + slot;
            out[slot] = __castOnce(key, RECIPES[key] || {}, on);
            __clear();
        }
        __identity(true);
        return out;
    }, [agent, RECIPES, on]);
    // wait on game frames until the pooled items left by the last pass are freed (bounded: a stuck item is reported)
    const settle = async (agent, when) => {
        for (let i = 0; i < 300; i++) { await frames(1); if (await evaluate(() => __busy()) === 0) return; }
        fails.push(`${agent}: pooled items still in use ${when} (${await evaluate(() => __busy())})`);
    };
    for (const agent of agents) {
        await settle(agent, 'before the identity-on pass');
        const onPass = await pass(agent, true);
        await settle(agent, 'before the identity-off pass');
        const offPass = await pass(agent, false);
        const look = await evaluate((agent) => V23.core.resolve(agent).gestures, agent);
        const cells = [], probs = [];
        for (const slot of ['c', 'q', 'e', 'x']) {
            const on = onPass[slot], off = offPass[slot], want = look[slot];
            const keys = on.changed, all = [...new Set(on.changed.concat(off.changed))];
            if (!on.charge) probs.push(`${slot}: no charge consumed`);
            if (!off.charge) probs.push(`${slot}: no charge consumed with identity off`);
            if (!keys.length) probs.push(`${slot}: no effect on the cast's tick`);
            const A = {}, B = {};
            for (const k of all) { A[k] = norm(on, k); B[k] = norm(off, k); }
            if (JSON.stringify(A) !== JSON.stringify(B)) probs.push(`${slot}: the tick differs with identity on and off:\n  on  ${JSON.stringify(A)}\n  off ${JSON.stringify(B)}`);
            if (on.draws !== off.draws) probs.push(`${slot}: Math.random draws ${on.draws} with identity on, ${off.draws} off`);
            const kind = slot === 'x' ? 'ult' : 'cast';
            if (on.kind !== kind || on.gesture !== want) probs.push(`${slot}: castFX ${on.kind} ${on.gesture}, mapped ${kind} ${want}`);
            if (off.gesture !== null) probs.push(`${slot}: a V2.3 gesture with identity off`);
            cells.push(`${slot.toUpperCase()} ${want} (${keys.length} changes)`);
        }
        matrix(agent, 'in-match casts C/Q/E/X and ult functional with the new presentation', probs.length === 0, cells.join(', '));
        if (probs.length) fails.push(`${agent}:\n  ${probs.join('\n  ')}`);
    }
    assert.deepEqual(fails, []);

    // Second-stage weapon fires (H19): the tap gesture for the ability, a visual kick on the viewmodel spring, no
    // Math.random draw from V2.3 (shoot's own draws are V2.2's: counted with identity on and off)
    const fire = await evaluate((agents) => {
        const out = {};
        for (const agent of ['sova', 'raze', 'neon', 'chamber'].filter((a) => agents.includes(a))) {
            const res = {};
            for (const on of [true, false]) {
                __identity(on);
                agentSystem.selectAgent(agent);
                switchWeapon('rifle');
                game.ultPoints = game.maxUltPoints;
                game.ultActiveUntil = 0; game.ultAgent = null; game.ultChargesLeft = 0;
                agentSystem.castAbility('x');
                if (castFX.active) { castFX.active = null; castFX.hide(); }
                const vp = vmAnim.sp.vp, real = Math.random;
                let draws = 0;
                Math.random = function () { draws++; return real(); };
                try { game.lastShot = 0; shoot(); } finally { Math.random = real; }
                const cur = V23.fp.state.cur, look = V23.core.resolve(agent);
                res[on ? 'on' : 'off'] = { kind: castFX.active ? castFX.active.kind : null, key: cur ? cur.key : null, gesture: cur ? cur.name : null, want: look.gestures.x2 || 'wristTap', kick: vmAnim.sp.vp - vp, draws };
                __clear();
            }
            __identity(true);
            out[agent] = res;
        }
        return out;
    }, agents);
    for (const [agent, r] of Object.entries(fire)) {
        assert.deepEqual([r.on.kind, r.on.key, r.on.gesture], ['tap', agent + '.x', r.on.want], `${agent}: the second-stage fire's tap gesture`);
        assert.ok(r.on.kick > 0, `${agent}: a visual kick (${r.on.kick})`);
        assert.equal(r.on.draws, r.off.draws, `${agent}: the fire draws Math.random as V2.2 does (${r.on.draws} vs ${r.off.draws})`);
        assert.deepEqual([r.off.kind, r.off.kick], [null, 0], `${agent}: identity off: no gesture or kick (V2.2)`);
    }
    // A held second-stage fire (Neon's beam: a shot every AGENT_TUNING.neon.x.fireIntervalMs): the tap is held, not
    // restarted, so the hand never drops out while the beam fires, and the palette layer plays once per burst (not for a
    // burst that starts within a tap clip of the last one). Stepped on a fake clock, 16 ms frames.
    if (agents.includes('neon')) {
        const held = await evaluate(() => {
            __identity(true);
            agentSystem.selectAgent('neon');
            switchWeapon('rifle');
            __clear();
            const model = game.weapons.rifle.model, interval = (AGENT_TUNING.neon && AGENT_TUNING.neon.x && AGENT_TUNING.neon.x.fireIntervalMs) || 95;
            let motifs = 0;
            const realMotif = V23.audio.motif, realNow = performance.now.bind(performance), real = Math.random;
            V23.audio.motif = function () { motifs++; return realMotif.apply(this, arguments); };
            let fake = realNow() + 10000, draws = 0;
            performance.now = () => fake;
            Math.random = function () { draws++; return real(); };
            const out = { interval, bursts: [] };
            try {
                let t = fake;
                const step = () => { fake = t; vmAnim.begin(model); vmAnim.end(model, t); t += 16; };
                // one burst of fire for ms, then frames until the tap is over (and gap ms more)
                const burst = (ms, gap) => {
                    const t0 = t, taps = new Set(), m0 = motifs;
                    let lastFire = -1e9, shown = false, hidden = 0, frames = 0;
                    while (t <= t0 + ms) {
                        if (t - lastFire >= interval) { lastFire = t; fake = t; V23.fp.onSecondaryFire('neon.x'); }
                        step();
                        if (castFX.active) taps.add(castFX.active);
                        if (castFX.group.visible) shown = true;
                        if (shown) { frames++; if (!castFX.group.visible) hidden++; }
                    }
                    let tail = 0;
                    while (castFX.active && tail < 200) { step(); tail++; }
                    const ended = !castFX.active;
                    const until = t + gap;
                    while (t < until) step();
                    return { taps: taps.size, frames, hidden, motifs: motifs - m0, gesture: V23.fp.state.cur ? V23.fp.state.cur.name : null, ended };
                };
                out.bursts.push(burst(1850, 600));   // a long beam
                out.bursts.push(burst(500, 100));    // a second beam after a pause longer than the tap clip
                out.bursts.push(burst(300, 0));      // a third straight after the second's tap ends
            } finally { performance.now = realNow; V23.audio.motif = realMotif; Math.random = real; }
            __clear();
            out.draws = draws;
            return out;
        });
        const [b1, b2, b3] = held.bursts;
        assert.equal(b1.taps, 1, `neon: one tap held for the whole beam, not restarted every ${held.interval} ms (${b1.taps} taps)`);
        assert.ok(b1.frames > 100 && b1.hidden === 0, `neon: the hand never drops out while the beam fires (${b1.hidden} hidden of ${b1.frames} frames)`);
        assert.equal(b1.motifs, 1, 'neon: one palette layer for the burst');
        assert.ok(b1.ended && b2.ended && b3.ended, 'neon: the tap ends once the fire stops');
        assert.deepEqual([b2.taps, b2.hidden, b2.motifs], [1, 0, 1], 'neon: a later burst: one tap, one palette layer');
        assert.deepEqual([b3.taps, b3.hidden, b3.motifs], [1, 0, 0], 'neon: a burst within a tap clip of the last: no second palette layer');
        assert.equal(held.draws, 0, 'neon: no Math.random while the beam\'s taps play');
    }

    await frames(5);
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark, 'no shader compiled after the warm-up');
    assert.equal(stalls, 0, 'no first-use stalls');
    assert.deepEqual(errors, []);
});

// V2.3 (M2 integration, coordinator ruling): with Agent Identity on, live cast effects take the look's palette.glow: the
// Classic Fast Lane walls (neon c) and Blindside orb (yoru q), and the High Fidelity styles' 'theme:agent' colours (the same
// two casts checked); with identity off V2.2's colours, and switching back and forth follows the setting
test('live cast effects: neon c walls and yoru q orb take the look\'s glow with identity on, V2.2\'s colours off (Classic and High Fidelity)', { timeout: 600000 }, async () => {
    const { evaluate, errors, page } = await boot({ quality: 'medium' });
    const probe = () => evaluate(() => {
        const out = [];
        const idf = (on) => { game.userSettings.agentIdentity = on ? 'on' : 'off'; V23.core.applySettings(game.userSettings, 'agentIdentity'); };
        const hx = (c) => c.clone().convertLinearToSRGB().getHex();
        const real = Math.random;
        let draws = 0;
        for (const on of [true, false, true]) {
            idf(on);
            for (const l of agentSystem.fastLanes) l.inUse = false;
            for (const x of agentSystem.projectiles) if (x.type === 'blindside') { x.inUse = false; x.type = null; }
            agentSystem.selectAgent('neon'); agentSystem.castNeonFastLane(gameNow());
            const lane = agentSystem.fastLanes.find((l) => l.inUse);
            agentSystem.selectAgent('yoru'); agentSystem.castYoruBlindside(gameNow());
            const p = agentSystem.projectiles.find((x) => x.inUse && x.type === 'blindside');
            Math.random = function () { draws++; return real(); };
            let hf = null;
            try {
                if (abilityLook.mode === 'hifi') { const st = abilityLook.styleOf('neon.c', 'wall'), sq = abilityLook.styleOf('yoru.q', 'projectile'); hf = [hx(st._b), hx(sq._b)]; }
            } finally { Math.random = real; }
            out.push({ on, wall: lane.wallMat.color.getHex(), orb: hx(p.mesh.material.color), hf });
        }
        for (const l of agentSystem.fastLanes) l.inUse = false;
        return { out, draws, glow: [V23.core.resolve('neon').palette.glow.c, V23.core.resolve('yoru').palette.glow.c], v22: [AGENT_DEFS.neon.themeColor, AGENT_DEFS.yoru.themeColor].map((c) => new THREE.Color(c).getHex()) };
    });
    // within 1 in each channel: the orb's colour goes through linear and back
    const near = (a, b) => [16, 8, 0].every((s) => Math.abs(((a >> s) & 255) - ((b >> s) & 255)) <= 1);
    const check = (r, hf) => {
        for (const x of r.out) {
            const want = x.on ? r.glow : [0x00f5d4, 0x3b82f6];
            assert.ok(near(x.wall, want[0]) && near(x.orb, want[1]), `identity ${x.on ? 'on' : 'off'}: Classic walls ${x.wall.toString(16)} and orb ${x.orb.toString(16)} (want ${want.map((h) => h.toString(16))})`);
            if (hf) {
                const w = x.on ? r.glow : r.v22;
                assert.ok(x.hf && near(x.hf[0], w[0]) && near(x.hf[1], w[1]), `identity ${x.on ? 'on' : 'off'}: High Fidelity wall and orb ${x.hf && x.hf.map((h) => h.toString(16))} (want ${w.map((h) => h.toString(16))})`);
            }
        }
        assert.equal(r.draws, 0, 'no Math.random while the styles resolve');
    };
    check(await probe(), false);
    await evaluate(() => { game.userSettings.abilityEffects = 'hifi'; abilityLook.refresh(); });
    await page.waitForFunction(() => abilityLook.mode === 'hifi', null, { timeout: 120000 });
    check(await probe(), true);
    await evaluate(() => { game.userSettings.abilityEffects = 'auto'; abilityLook.refresh(); });
    assert.deepEqual(errors, []);
});
