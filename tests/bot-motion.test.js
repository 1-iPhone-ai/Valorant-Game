'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

// V2.3 (WP7) bot motion, death styles and dissolve (design 9.7, 9.8; DESIGN-extra WP7). One boot; every test goes on in
// the same page. Settings are set explicitly (Agent Identity through the settings path, Enhanced Animations through
// enhancedAnim.set). The sim is driven by hand: updateEnemyAnimation / stepActorAnimations ticks, and for the cadence
// and aim checks a deterministic driver (__det: 60 Hz ticks moving game time, performance.now, Date.now and Math.random
// fixed for the run, as tests/bot-utility.test.js).
// From V2.7.1 the unified animation drives the living bots by default (the dead keep V2.3's death styles). The hand-driven
// ticks run its pre-pack update as the frame loop does, so a test sees what the build draws by default; the tests of what
// only V2.3's bot motion does switch it off for themselves (v23Motion below).

const HELPERS = () => {
    window.__idSet = (v) => { game.userSettings.agentIdentity = v; V23.core.applySettings(game.userSettings, 'agentIdentity'); };
    // what the frame loop runs between the sim ticks and packing (it leaves the bots alone with "Unified enemies" off)
    window.__prePack = (now) => { if (typeof V27 !== 'undefined' && V27.animation) V27.animation.prePackUpdate(1 / 60, now); };
    window.__det = (fn) => {
        // the sound buffers made on first use take Math.random() calls: made here, before the seeded numbers
        const ctx = soundFX.ensureContext && soundFX.ensureContext();
        if (ctx) {
            soundFX._ensureReverb(ctx);
            if (!soundFX._noiseBuffer || soundFX._noiseBuffer.sampleRate !== ctx.sampleRate) {
                const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = b.getChannelData(0);
                for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
                soundFX._noiseBuffer = b;
            }
        }
        const realPerf = performance.now.bind(performance), realDate = Date.now, realRandom = Math.random, realRender = renderer.render;
        const T0 = Math.max(gameNow(), window.__simT || 0) + 1000;
        let el = 0, seed = 20221, draws = 0;
        performance.now = () => T0 + el;
        Date.now = () => 1.7e12 + T0 + el;
        Math.random = () => { draws++; seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
        renderer.render = function () {};
        gameClock = T0; gameTime = T0;
        const tick = () => {
            game.health = 100; game.shield = 50; game.isDead = false;
            el += 1000 / 60;
            const now = T0 + el;
            gameClock = now; gameTime = now;
            updateEnemies(now, 1 / 60);
            updateEnemyAnimation(1 / 60);
            tacticalDirector.updateBotAbilities(1 / 60, gameNow());
            __prePack(now);
        };
        try { return fn(tick, T0, () => draws); } finally {
            performance.now = realPerf; Date.now = realDate; Math.random = realRandom; renderer.render = realRender;
            window.__simT = T0 + el;
        }
    };
    // Wave on Ascent, no wingmen, every bot down, you at the courtyard (the same start for every run)
    window.__setup = (need) => {
        tacticalEnhancements.toggleWingmanAI(false);
        if (game.gameMode !== 'wave') tacticalDirector.setGameMode('wave');
        if (game.mapPreset !== 'ascent') rebuildMapPreset('ascent');
        while (enemyObjects.length < need) createEnemyActor(ENEMY_ARCHETYPE_ORDER[enemyObjects.length % ENEMY_ARCHETYPE_ORDER.length]);
        for (const o of enemyObjects) {
            o.isActive = false; o.hit = true; o.renderActive = false; o.mesh.visible = false;
            if (o.broadKeys) actorBroadphase.remove(o);
            o.nextAbilityAt = 0; o.nextTpAt = 0; o.dashUntil = 0; o.lastLosCheckAt = 0; o.strafeNextSwitch = 0;
        }
        for (const h of tacticalDirector.botHazardsPool) { h.inUse = false; h.detonated = false; h.group.visible = false; }
        tacticalDirector.lastBotAbilityCastAt = 0;
        // V2.3 (round 3): the round's kill streak too: every 5th kill spawns V2.2's ace finisher (THREE objects, whose
        // uuids draw Math.random), so a run's draws must not depend on how many bots earlier tests killed
        game.roundKillStreak = 0;
        game.userSettings.botDifficulty = 'gold';
        const cc = characterController;
        cc.position.set(-11, cc.standHeight, 14); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        camera.position.copy(cc.position);
        V23.util.cancelWindups();
        packEnemyBatches();
    };
    // the drawn rifle line of a bot (BOTMOTION's mirror of the shader chain for bone 7, recoil left out: the aim), in
    // the world, and its angle to the shot's target point (enemyShoot: your position 0.18 m under the eye)
    const _m = new THREE.Matrix4(), _g = new THREE.Matrix4(), _turn = new THREE.Matrix4().makeRotationY(Math.PI);
    const _d = new THREE.Vector3(), _p = new THREE.Vector3(), _t = new THREE.Vector3(), _v = new Float32Array(12);
    window.__rifleErr = (e) => {
        _v.set(e.eaV); _v[11] = 0;
        V23.bots._boneMatrix(_v, 7, _m);
        e.mesh.updateMatrixWorld(true);
        _g.multiplyMatrices(e.mesh.matrixWorld, _turn).multiply(_m);
        _p.set(0.24, 1.17, -0.38).applyMatrix4(_g);
        _d.set(0, 0, -1).transformDirection(_g);
        const P = characterController.position;
        _t.set(P.x, P.y - 0.18, P.z).sub(_p).normalize();
        return Math.acos(Math.max(-1, Math.min(1, _d.dot(_t)))) * 180 / Math.PI;
    };
    // a bot alone at the courtyard facing you (+Z), shown as agent id
    window.__solo = (slot, arch, id, x, z) => {
        const e = enemyObjects[slot];
        for (const o of enemyObjects) if (o !== e) { o.isActive = false; o.hit = true; o.renderActive = false; o.mesh.visible = false; }
        activateEnemy(e, x === undefined ? -11 : x, 0, z === undefined ? 4 : z, arch);
        e.mesh.rotation.set(0, 0, 0);
        if (id) { e.agentId = id; e.lookIdx = AGENT_ORDER.indexOf(id); e.colorDirty = true; }
        e.hasSight = true; e.aiState = 'engage'; e.animAction = null;
        packEnemyBatches();
        return e;
    };
    // free spots at the given distances from you, each in its own direction, a bot fitting and seen from where you stand
    // (and from 3 m either side: you strafe)
    window.__spots = (ds) => {
        const p = characterController.position, out = [];
        let k = 0;
        for (const d of ds) {
            for (; k < 32; k++) {
                const a = Math.PI + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 16;
                const v = new THREE.Vector3(p.x + Math.sin(a) * d, 0, p.z + Math.cos(a) * d), w = v.clone();
                resolveEnemyMapCollision(w, 0.75);
                if (w.distanceTo(v) > 1e-6) continue;
                const t = new THREE.Vector3(v.x, 1.4, v.z);
                const seen = [-4.5, -2.2, 0, 2.2, 4.5].every((dx) => { const o = new THREE.Vector3(p.x + dx, p.y - 0.2, p.z); return agentSystem.hasWallLineOfSight(o, t, o.distanceTo(t)); });
                if (seen) { out.push([v.x, v.z]); k++; break; }
            }
        }
        return out;
    };
    window.__steps = (n, each) => { for (let i = 0; i < n; i++) { if (each) each(i); updateEnemyAnimation(1 / 60); gameTime += 1000 / 60; __prePack(gameNow()); } packEnemyBatches(); };
};

let G = null;
const programsNote = async (t) => { const s = await programState(G.page); t.diagnostic(`programs ${s[0]}, watermark ${s[1]}, stalls ${s[2]}`); return s; };
async function page() {
    if (G) return G;
    G = await boot({ quality: 'medium', initScript: () => { Element.prototype.requestPointerLock = function () {}; document.exitPointerLock = function () {}; } });
    await G.page.evaluate(HELPERS);
    await G.evaluate(() => { window.updateEnemies = window.updateEnemies; __idSet('on'); enhancedAnim.set(true); });
    await G.frames(3);
    return G;
}
// V2.3's bot motion drives the living bots only with the V2.7 panel's "Unified enemies" switched off: off for this test,
// back on for the ones after it
async function v23Motion(t) {
    const { evaluate } = await page();
    const unified = (on) => evaluate((on) => { if (typeof V27 !== 'undefined' && V27.animation) V27.animation.cfg.unifiedEnemies = on; }, on);
    await unified(false);
    t.after(() => unified(true));
}

test('codes 7-11 pose bones the shader poses, and the head mirror (_headMatrix, the wingmen\'s) follows the shader for each; the mirror matches the shader for every idle style and gesture (head, rifle, both arms\' bones)', { timeout: 900000 }, async (t) => {
    const { evaluate, errors } = await page();
    const r = await evaluate(() => {
        __setup(4);
        const real = window.updateEnemyAnimation;
        window.updateEnemyAnimation = () => {};   // the values below are written by hand, then frozen through eaRep
        const e = __solo(0, 'standard', 'omen');
        const pg = e.page, s = pg.members.indexOf(e);
        // only one bot part (or one bone's run of its index buffer) is drawn, with a camera close up, into a 256 x 256
        // corner of the canvas; masks of the drawn pixels against the picture with no bot part drawn (bg)
        const S = 256, pr = renderer.getPixelRatio(), vp = new THREE.Vector4(), sc = new THREE.Vector4();
        const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
        let bg = null;
        const mask = (part) => {
            const hidden = [];
            for (const o of scene.children) if (o.visible && !o.isLight && !pg.meshes.includes(o)) { hidden.push(o); o.visible = false; }
            const vis = pg.meshes.map((m) => m.visible);
            pg.meshes.forEach((m, p) => { m.visible = p === part; });
            const kv = pg.kit ? pg.kit.visible : null;
            if (pg.kit) pg.kit.visible = false;
            renderer.getViewport(vp); renderer.getScissor(sc);
            const st = renderer.getScissorTest();
            renderer.info.reset();   // a new info frame: three.js uploads a geometry's changed attributes once per frame
            renderer.setRenderTarget(null);
            renderer.setViewport(0, 0, S / pr, S / pr); renderer.setScissor(0, 0, S / pr, S / pr); renderer.setScissorTest(true);
            renderer.setClearColor(0, 1); renderer.clear(); renderer.render(scene, cam);
            const gl = renderer.getContext(), px = new Uint8Array(S * S * 4);
            gl.readPixels(0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, px);
            renderer.setViewport(vp); renderer.setScissor(sc); renderer.setScissorTest(st);
            pg.meshes.forEach((m, p) => { m.visible = vis[p]; });
            if (pg.kit) pg.kit.visible = kv;
            for (const o of hidden) o.visible = true;
            if (part < 0) return px;
            const out = new Uint8Array(S * S);
            for (let i = 0; i < S * S; i++) out[i] = (px[i * 4] !== bg[i * 4] || px[i * 4 + 1] !== bg[i * 4 + 1] || px[i * 4 + 2] !== bg[i * 4 + 2]) ? 1 : 0;
            return out;
        };
        const iou = (a, b) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { i += a[k] & b[k]; u += a[k] | b[k]; } return u ? i / u : 1; };
        const count = (a) => a.reduce((x, y) => x + y, 0);
        // draw part `part` with the values v, or with the rest values v0 and an instance matrix carrying the mirror's
        // bone transform for v (instance x M(v) x M(v0)^-1): equal pictures when the mirror matches the shader
        const M = new THREE.Matrix4(), M0 = new THREE.Matrix4(), I = new THREE.Matrix4(), base = new THREE.Matrix4();
        const draw = (v, part, bone, v0) => {
            e.eaRep = v; e.eaRepOn = true; e.poseDirty = true;
            packEnemyBatches();
            if (v0) {
                const mesh = pg.meshes[part];
                mesh.getMatrixAt(s, base);
                V23.bots._boneMatrix(v, bone, M);
                (bone === 2 ? enhancedAnim._headMatrix(v0, M0) : V23.bots._boneMatrix(v0, bone, M0));
                I.copy(M0).invert();
                e.eaRep = v0; e.poseDirty = true;
                packEnemyBatches();
                mesh.setMatrixAt(s, base.multiply(M).multiply(I));
                mesh.instanceMatrix.needsUpdate = true;
            }
            const m = mask(part);
            e.eaRepOn = false;
            return m;
        };
        const vals = (style, idle, code, ph, aimP, aimY) => { const v = new Float32Array(12); v[3] = aimP || 0; v[4] = aimY || 0; v[9] = 20 * style + idle; if (code) { v[6] = code + 0.99; v[7] = ph; } return v; };
        const p = e.mesh.position;
        // the head: codes 7-10 through their phases (Omen's coiled idle; a gesture holds the idle terms), code 11 and the
        // rest pose for every idle style (the idle terms, the dip's knees, held lean, roll, nod and bob)
        const res = [];
        cam.position.set(p.x + 0.9, 1.9, p.z + 2.2); cam.lookAt(p.x, 1.75, p.z); cam.updateMatrixWorld();
        bg = mask(-1);
        const v0 = new Float32Array(12); v0[9] = 7.3;
        const c0 = draw(v0, 1, 2, null);
        const headCase = (label, v) => {
            const a = draw(v, 1, 2, null), b = draw(v, 1, 2, v0);
            // the mirrored head drop and forward reach (figure space; the head centre at rest 1.93 m)
            const hc = new THREE.Vector3(0, 1.93, 0).applyMatrix4(enhancedAnim._headMatrix(v, new THREE.Matrix4()));
            res.push(Object.assign(label, { head: +iou(a, b).toFixed(3), moved: +(1 - iou(a, c0)).toFixed(3), px: count(a), drop: +(1.93 - hc.y).toFixed(3), fwd: +(-hc.z).toFixed(3), side: +hc.x.toFixed(3) }));
        };
        for (const [code, variant] of [[7, 0], [7, 1], [8, 0], [9, 0], [9, 1], [10, 0]]) for (const ph of [0.3, 0.45, 0.56, 0.75]) headCase({ code, variant, ph, style: 2 }, vals(2, 7.3, code, ph + 2 * variant, 0.08, 0.25));
        for (let style = 1; style <= 8; style++) for (const code of [11, 0]) headCase({ code, variant: 0, ph: 0, style }, vals(style, style % 2 ? 7.3 : 13.9, code, 0, 0.08, 0.25));
        // V2.3 (lane, review 1): the head where the guard acts (EA_SHADER_POSE's hg, dg and sg against the mirror's): the aim
        // pitch +-0.2 and +-0.3, the peek lean 0.13, a head snap and a leg buckle (v[5] +-0.6), a hit flinch (v[10] 0.7) and a
        // stride (v[1] 0.15 and 0.6), dipped (code 11) and at rest, for the styles whose idle terms move the head most
        // (coiled and restless look round, deliberate and poised nod, bouncy bobs and flexes)
        const GUARD = [{ 3: 0.2 }, { 3: -0.2 }, { 3: 0.3 }, { 3: -0.3 }, { 8: 0.13 }, { 5: 0.6 }, { 5: -0.6 }, { 10: 0.7 }, { 1: 0.15, 2: Math.PI / 2, 0: 1.2 }, { 1: 0.6, 2: 0, 0: 2.4 }];
        for (const g of GUARD) for (const style of [1, 2, 3, 6, 7]) for (const code of [11, 0]) {
            const v = vals(style, style % 2 ? 7.3 : 13.9, code, 0, 0.05, 0.25);
            for (const k of Object.keys(g)) v[+k] = g[k];
            headCase({ code, variant: 0, ph: 0, style, guard: JSON.stringify(g) }, v);
        }
        // the rifle (bones 7 and 8) through the same check for the aim yaw and pitch the arms carry, for every idle style
        // (the arms take back the style's spine lean): the torso part drawn over the index range of its rifle pieces only
        // (receiver, barrel, stock, magazine, scope: contiguous)
        const gpart = enemyPartSpecs.length > 3 ? 3 : 0, gg = pg.meshes[gpart].geometry, idx = gg.index.array, bones = gg.attributes.aBone.array;
        let lo = -1, hi = -1;
        for (let i = 0; i < idx.length; i++) if (bones[idx[i]] >= 6.5 && bones[idx[i]] <= 8.5) { if (lo < 0) lo = i; hi = i; }
        const wb = [];
        for (let i = lo; i <= hi; i++) if (wb.indexOf(bones[idx[i]]) < 0) wb.push(bones[idx[i]]);
        const rifle = [];
        cam.position.set(p.x + 1.6, 1.6, p.z + 2.4); cam.lookAt(p.x, 1.2, p.z); cam.updateMatrixWorld();
        bg = mask(-1);
        gg.setDrawRange(lo, hi - lo + 1);
        for (let style = 1; style <= 8; style++) for (const [aimP, aimY] of [[0, 0], [0.25, 0], [-0.2, 0.6], [0.1, -0.9]]) {
            const v = vals(style, 2.1 + style, 0, 0, aimP, aimY), w0 = vals(style, 2.1 + style, 0, 0);
            const a = draw(v, gpart, 7, null), b = draw(v, gpart, 7, w0);
            rifle.push({ style, aimP, aimY, iou: +iou(a, b).toFixed(3), px: count(a) });
        }
        // V2.3 (review round 2): the rifle through the gestures that carry it next to the head (the throwing arm's wrist
        // and shoulder: codes 7-10 at their windup (load) and release, each variant), from further back and from the
        // figure's right (the rifle rises beside the head)
        const GESTURES = [[7, 0, 0.45], [7, 0, 0.62], [7, 1, 0.45], [7, 1, 0.62], [8, 0, 0.45], [8, 0, 0.62], [9, 0, 0.45], [9, 1, 0.45], [9, 1, 0.56], [10, 0, 0.45], [10, 0, 0.62]];
        cam.position.set(p.x - 2.6, 1.7, p.z + 3.4); cam.lookAt(p.x, 1.45, p.z); cam.updateMatrixWorld();
        bg = mask(-1);
        for (const [code, variant, ph] of GESTURES) {
            const v = vals(2, 4.4, code, ph + 2 * variant, 0.05, 0.2), w0 = vals(2, 4.4, 0, 0);
            const a = draw(v, gpart, 7, null), b = draw(v, gpart, 7, w0);
            rifle.push({ code, variant, ph, iou: +iou(a, b).toFixed(3), px: count(a) });
        }
        // the arms: each bone's runs of the torso's index buffer. The left arm (bones 5 and 6: the free hand's terms) for
        // every idle style at rest (the floaty style's drifting hand) and for each gesture's windup and release; V2.3
        // (review round 2): the right arm too (bones 3 and 4: the throwing arm, where the windup orb rides) through the
        // same gestures (each variant's windup and release), seen from the figure's right
        const tp = 0, tg = pg.meshes[tp].geometry, tidx = tg.index.array, tb = tg.attributes.aBone.array, runs = [];
        for (let i = 0; i < tidx.length; i += 3) {
            const b = tb[tidx[i]];
            if (b < 2.5 || b > 6.5) continue;
            const last = runs[runs.length - 1];
            if (last && last.bone === b && last.end === i) last.end = i + 3; else runs.push({ bone: b, start: i, end: i + 3 });
        }
        const arms = [];
        const armCases = [];
        for (let style = 1; style <= 8; style++) armCases.push({ style, code: 0, ph: 0 });
        for (const [code, variant, ph] of [[7, 0, 0.45], [7, 0, 0.7], [7, 1, 0.45], [8, 0, 0.45], [8, 0, 0.7], [9, 0, 0.45], [9, 1, 0.45], [10, 0, 0.45]]) armCases.push({ style: 5, code, variant, ph });
        const rightCases = [{ style: 2, code: 0, ph: 0 }, { style: 6, code: 0, ph: 0 }];
        for (const [code, variant, ph] of GESTURES) rightCases.push({ style: 2, code, variant, ph });
        for (const [side, cases] of [['left', armCases], ['right', rightCases]]) {
            if (side === 'left') { cam.position.set(p.x + 2.2, 1.6, p.z + 3.0); cam.lookAt(p.x + 0.2, 1.4, p.z); }
            else { cam.position.set(p.x - 2.6, 1.7, p.z + 3.4); cam.lookAt(p.x - 0.2, 1.5, p.z); }
            cam.updateMatrixWorld();
            bg = mask(-1);
            for (const c of cases) {
                const v = vals(c.style, 5.2, c.code, c.ph + 2 * (c.variant || 0), 0.05, 0.2), w0 = vals(c.style, 5.2, 0, 0);
                for (const run of runs) {
                    if ((side === 'left') !== (run.bone > 4.5)) continue;
                    tg.setDrawRange(run.start, run.end - run.start);
                    const a = draw(v, tp, run.bone, null), b = draw(v, tp, run.bone, w0);
                    arms.push(Object.assign({ side, bone: run.bone, start: run.start, iou: +iou(a, b).toFixed(3), px: count(a) }, c));
                }
            }
        }
        tg.setDrawRange(0, Infinity);
        gg.setDrawRange(0, Infinity);
        window.updateEnemyAnimation = real;
        return { res, rifle, wb, arms, runs: runs.map((x) => [x.bone, x.start, x.end]) };
    });
    // V2.3 (lane, review 1): the head IoU bound tightened from 0.93 to 0.98 (the mirror and the shader agree to 0.99 and
    // more; a shader-only change to the guard, the dip's depth unguarded, say, measured 0.958), over the guard cases too
    assert.ok(r.res.filter((c) => c.guard).length === 10 * 5 * 2, 'the head through every guard case');
    for (const c of r.res) {
        assert.ok(c.px > 150, `head drawn (${JSON.stringify(c)})`);
        assert.ok(c.head >= 0.98, `code ${c.code}${c.variant ? 'b' : ''} at ${c.ph}, style ${c.style}${c.guard ? ', guard case ' + c.guard : ''}: the mirror's head matches the shader's (IoU ${c.head})`);
        // the head stays in its 0.6 m hit box (centre 1.9 m): a drawn head about 0.3 m across moves at most 0.13 m down
        // and 0.15 m out (the guard cases carry V2.2's own aim, lean and reactions, which move V2.2's head as far: test 3
        // bounds them against V2.2's head)
        if (!c.guard) assert.ok(c.drop <= 0.13 && Math.abs(c.fwd) <= 0.16 && Math.abs(c.side) <= 0.16, `code ${c.code} at ${c.ph}: the head stays in its box (${JSON.stringify(c)})`);
    }
    // every code moves the head somewhere in its phases (the dip lowers it)
    for (const code of [7, 8, 9, 10, 11]) assert.ok(r.res.filter((c) => c.code === code).some((c) => c.moved > 0.08), `code ${code} moves the head`);
    assert.ok(r.wb.length && r.wb.every((b) => b >= 6.5), `the rifle range holds rifle and magazine bones only (${r.wb})`);
    for (const c of r.rifle) assert.ok(c.iou >= 0.9 && c.px > 150, `the rifle mirror matches the shader (${JSON.stringify(c)})`);
    assert.ok(r.rifle.filter((c) => c.code).length === 11, 'the rifle through every gesture case');
    for (const b of [3, 4, 5, 6]) assert.ok(r.runs.some((x) => x[0] === b), `runs of arm bone ${b} (${JSON.stringify(r.runs)})`);
    for (const side of ['left', 'right']) for (const b of side === 'left' ? [5, 6] : [3, 4]) {
        assert.ok(r.arms.some((c) => c.side === side && c.bone === b && c.code === 7), `the ${side} arm's bone ${b} through the gestures`);
    }
    for (const c of r.arms) assert.ok(c.iou >= 0.88 && c.px > 40, `the ${c.side} arm mirror matches the shader (${JSON.stringify(c)})`);
    t.diagnostic(`worst IoU: head ${Math.min(...r.res.map((c) => c.head))}, rifle ${Math.min(...r.rifle.map((c) => c.iou))}, left arm ${Math.min(...r.arms.filter((c) => c.side === 'left').map((c) => c.iou))}, right arm ${Math.min(...r.arms.filter((c) => c.side === 'right').map((c) => c.iou))}`);
    await programsNote(t);
    assert.deepEqual(errors, []);
});

test('aim spring: the rifle line within 3 degrees of the shot while firing, led 120 ms; the Date.now shot cadence and Math.random draws as with identity off; reloads end inside the shot gap', { timeout: 500000 }, async (t) => {
    // V2.3's path: the unified animation aims the living bots itself (no spring, no lead)
    await v23Motion(t);
    const { evaluate, errors } = await page();
    // three bots engage you while you strafe left and right (4 m/s, reversing every 1.1 s), 16 s; the same run with Agent
    // Identity on and off (Enhanced Animations on in both): the shots (bot, time) and the Math.random count must be equal.
    // A run with the aim spring's lead set to 0 (enhancedAnim.agentMotion.lead) shows what the 120 ms lead buys
    const run = (id, lead) => evaluate(([id, lead]) => __det((tick, T0, draws) => {
        __setup(4);
        __idSet(id);
        enhancedAnim.agentMotion.lead = lead;
        game.botAbilityAI = false;   // no casts: a cast's gesture lowers the rifle on purpose
        const arch = ['standard', 'rusher', 'armored'];
        const spots = __spots([11, 13, 15]);
        const bots = spots.map((sp, i) => { const e = enemyObjects[i]; activateEnemy(e, sp[0], 0, sp[1], arch[i]); return e; });
        const shots = [], errs = [], last = bots.map((e) => e.lastShot), reloads = [], dbg = [];
        const P = characterController.position;
        V23.bots._motion.reloadMs.length = 0;
        let dir = 1;
        for (let k = 0; k < 16 * 60; k++) {
            if (k % 66 === 0) dir = -dir;
            P.x += dir * 4 / 60;
            characterController.prevSimPosition.copy(P);
            // held in place and engaging (no cover runs or flanks: the same in both runs)
            for (let i = 0; i < bots.length; i++) { const b = bots[i]; b.mesh.position.x = spots[i][0]; b.mesh.position.z = spots[i][1]; if (b.aiState !== 'engage') { enemyTactics.release(b); b.aiState = 'engage'; } b.nextCoverAllowed = Infinity; }
            tick();
            for (let i = 0; i < bots.length; i++) {
                const e = bots[i];
                if (k % 120 === 0) dbg.push([k, i, e.hasSight ? 1 : 0, e.aiState, e.isActive ? 1 : 0, +e.mesh.position.x.toFixed(2), +e.mesh.position.z.toFixed(2)]);
                if (e.lastShot !== last[i]) {
                    last[i] = e.lastShot;
                    shots.push([k, i, e.lastShot - T0]);
                    if (id === 'on') errs.push([+__rifleErr(e).toFixed(2), e.eaV[6]]);
                }
            }
        }
        game.botAbilityAI = true;
        enhancedAnim.agentMotion.lead = 0.12;
        return { shots, errs, draws: draws(), reloadMs: V23.bots._motion.reloadMs.slice(), gaps: bots.map((e) => e.shotDelay), spots, dbg };
    }), [id, lead]);
    // a first run makes what the game makes on first use (sounds and the like take Math.random draws once): not compared
    await run('off', 0.12);
    const on = await run('on', 0.12);
    const off = await run('off', 0.12);
    const noLead = await run('on', 0);
    await evaluate(() => __idSet('on'));
    assert.equal(on.spots.length, 3, `three spots in the open (${JSON.stringify(on.spots)})`);
    assert.ok(on.shots.length >= 12, `the bots fire (${on.shots.length} shots; ${JSON.stringify(on.dbg)})`);
    assert.deepEqual(on.shots, off.shots, 'the same shots at the same Date.now times');
    assert.equal(on.draws, off.draws, 'the same Math.random draws');
    const firing = on.errs.filter((x) => x[1] < 0.5);
    assert.ok(firing.length >= 10, `shots outside any gesture (${firing.length})`);
    const worst = Math.max(...firing.map((x) => x[0]));
    const mean = firing.reduce((a, x) => a + x[0], 0) / firing.length;
    t.diagnostic(`rifle line error at ${firing.length} shots: worst ${worst} deg, mean ${mean.toFixed(2)} deg`);
    assert.ok(worst < 3, `the rifle line stays within 3 degrees while firing (worst ${worst}, all ${JSON.stringify(firing.map((x) => x[0]))})`);
    // the lead: with it the rifle line is on the shot's point (mean under 1 degree); the same driver with the lead off
    // lags you as you strafe (the same shots: the aim is drawn only)
    assert.ok(mean < 1, `led 120 ms, the mean error is under 1 degree (${mean.toFixed(2)})`);
    assert.deepEqual(noLead.shots, off.shots, 'the lead changes no shot');
    const fl = noLead.errs.filter((x) => x[1] < 0.5), meanNo = fl.reduce((a, x) => a + x[0], 0) / fl.length;
    t.diagnostic(`with the lead off: worst ${Math.max(...fl.map((x) => x[0]))} deg, mean ${meanNo.toFixed(2)} deg`);
    assert.ok(fl.length >= 10 && meanNo > 2 * mean && meanNo - mean > 0.5, `the lead halves the error at least (lead off mean ${meanNo.toFixed(2)} vs ${mean.toFixed(2)})`);
    // reloads: each ends min(1.1 s, gap - 0.1 s) after its shot, before the next shot can come
    assert.ok(on.reloadMs.length >= 1, `the bots reload (${on.reloadMs})`);
    const minGap = Math.min(...on.gaps);
    for (const ms of on.reloadMs) assert.ok(ms <= Math.min(1100, minGap - 100) + 1, `a reload ends ${ms} ms after its shot (gap ${minGap} ms)`);
    await programsNote(t);
    assert.deepEqual(errors, []);
});

test('the ready dip: only in cover, a stopped peek or after a strafe reversal, pelvis at most 0.08 m down, the drawn head inside its hit box wherever V2.2\'s is (aim pitch -0.3..0.3, the peek lean), dipped and at rest, for every archetype and idle style; strafe lean and a planted step; mass-scaled hits that stack', { timeout: 300000 }, async (t) => {
    // V2.3's path: the unified animation has no ready dip, strafe-reversal plant or stacking stagger
    await v23Motion(t);
    const { evaluate, errors } = await page();
    const r = await evaluate(() => {
        __setup(4);
        const e = __solo(0, 'standard', 'omen');
        const code = () => Math.floor(e.eaV[6] + 0.005), w = () => e.eaV[6] - Math.floor(e.eaV[6] + 0.005);
        const out = {};
        // engaging, standing: no dip
        e.aiState = 'engage'; __steps(40);
        out.engage = code();
        // walking in cover-bound ('toCover'): no dip
        e.aiState = 'toCover'; __steps(30, () => { e.mesh.position.x -= 2 / 60; });
        out.toCover = code();
        // in cover: the dip, at full weight; the pelvis and the head (mirror) in figure space
        e.aiState = 'cover'; __steps(40);
        out.cover = [code(), +w().toFixed(3)];
        const v = Float32Array.from(e.eaV);
        const pelvis = V23.bots._boneMatrix(v, 0, new THREE.Matrix4());
        out.pelvisDrop = +(-pelvis.elements[13]).toFixed(4);
        const hm = enhancedAnim._headMatrix(v, new THREE.Matrix4());
        // the drawn head's box (its geometry's bounds) posed by the mirror, against the head hit box (0.6 m at 1.9 m)
        const hg = enemyPartSpecs[1].geometry;
        if (!hg.boundingBox) hg.computeBoundingBox();
        const bb = hg.boundingBox.clone().applyMatrix4(hm);
        out.headBox = [bb.min.x, bb.min.y, bb.min.z, bb.max.x, bb.max.y, bb.max.z].map((x) => +x.toFixed(3));
        const rb = hg.boundingBox;
        out.headRest = [rb.min.y, (rb.min.y + rb.max.y) / 2, rb.max.y, (rb.min.x + rb.max.x) / 2, (rb.min.z + rb.max.z) / 2].map((x) => +x.toFixed(3));
        // the drawn head's geometry, posed by the mirror and drawn as the page draws it (the group's world matrix turned
        // half round), against the head proxy (leaves[1]) in the world, at full dip and at rest: for every archetype's
        // scale, every idle style, idle phases over the 3 tau cycle and the aims a fight gives (V2.3, review round 2:
        // pitch -0.3..0.3, the range test 9 uses: a crouched or standing you at 3 m is -0.126 / +0.106, a level apart
        // -0.2..-0.26; yaw 0 and +-0.45; and the peek's lean, 0.13): its lowest point stays inside the proxy wherever
        // V2.2's own head at that aim and lean does (over V2.2's idle cycle), and no lower than V2.2's where V2.2's does
        // not, both dipped and in the idle style's rest pose; and it reaches no further out of the proxy's sides than the
        // same pose undipped does, or V2.2's own head at that aim over its idle cycle (the drawn head is 0.62 m wide
        // against the 0.6 m proxy, and an aim yaw turns its corners out: V2.2's head already reaches past the sides; the
        // dip, upright and steadied, may stand where an idle style's lean or V2.2's sway had moved the head); the pelvis
        // drops at most 0.08 m, and more than 0.025 m for the aims a level fight gives (pitch within +-0.06, no lean)
        const turn = new THREE.Matrix4().makeRotationY(Math.PI), HM = new THREE.Matrix4(), PM = new THREE.Matrix4(), W = new THREE.Matrix4(), pv = new THREE.Vector3();
        const hp = hg.attributes.position;
        const head = (mesh, v) => {
            enhancedAnim._headMatrix(v, HM);
            W.multiplyMatrices(mesh.matrixWorld, turn).multiply(HM);
            const o = [Infinity, -Infinity, Infinity, -Infinity, Infinity];   // min y, max x, min x, max z, min z
            for (let i = 0; i < hp.count; i++) {
                pv.fromBufferAttribute(hp, i).applyMatrix4(W);
                if (pv.y < o[0]) o[0] = pv.y; if (pv.x > o[1]) o[1] = pv.x; if (pv.x < o[2]) o[2] = pv.x;
                if (pv.z > o[3]) o[3] = pv.z; if (pv.z < o[4]) o[4] = pv.z;
            }
            return o;
        };
        const dipBox = { cases: 0, worstFloor: Infinity, worstAt: null, worstSide: -Infinity, sideAt: null, pelvis: 0, pelvisMin: Infinity, restFloor: Infinity, restAt: null, dipLow: Infinity, restLow: Infinity, v22Low: Infinity };
        const d = enemyObjects[3];
        for (const arch of ['standard', 'rusher', 'armored', 'sniper']) {
            activateEnemy(d, 6, 0, -8, arch);
            d.mesh.rotation.set(0, 0, 0);
            d.mesh.updateMatrixWorld(true);
            const leaf = d.leaves[1];
            leaf.updateMatrixWorld(true);
            if (!leaf.geometry.boundingBox) leaf.geometry.computeBoundingBox();
            const pb = leaf.geometry.boundingBox.clone().applyMatrix4(leaf.matrixWorld);
            const out1 = (q) => [q[1] - pb.max.x, pb.min.x - q[2], q[3] - pb.max.z, pb.min.z - q[4]];
            for (const aimP of [-0.3, -0.25, -0.2, -0.126, -0.06, 0, 0.06, 0.106, 0.2, 0.3]) for (const aimY of [0, 0.45, -0.45]) for (const lean of [0, 0.13]) {
                // V2.2's own head at this aim and lean, over its idle cycle (its sway carries it side to side): its lowest
                // point (the floor the V2.3 head keeps to: the proxy's, or V2.2's own where V2.2's head is below it) and
                // how far out of each side it reaches at most
                const env = [-Infinity, -Infinity, -Infinity, -Infinity];
                const v = new Float32Array(12);
                v[3] = aimP; v[4] = aimY; v[8] = lean;
                let v22low = Infinity;
                for (let k = 0; k < 12; k++) {
                    v[9] = k * 3 * 2 * Math.PI / 12; v[6] = 0;
                    const h = head(d.mesh, v), c = out1(h);
                    v22low = Math.min(v22low, h[0]);
                    for (let j = 0; j < 4; j++) env[j] = Math.max(env[j], c[j]);
                }
                const need = Math.min(0, v22low - pb.min.y);
                dipBox.v22Low = Math.min(dipBox.v22Low, v22low - pb.min.y);
                for (let style = 1; style <= 8; style++) for (let k = 0; k < 12; k++) {
                    v[9] = 20 * style + k * 3 * 2 * Math.PI / 12; v[6] = 0;
                    const rest = head(d.mesh, v);
                    v[6] = 11.99;
                    const dip = head(d.mesh, v);
                    V23.bots._boneMatrix(v, 0, PM);
                    const drop = -PM.elements[13];
                    dipBox.cases++;
                    dipBox.pelvis = Math.max(dipBox.pelvis, drop);
                    if (Math.abs(aimP) <= 0.06 && !lean) dipBox.pelvisMin = Math.min(dipBox.pelvisMin, drop);
                    dipBox.dipLow = Math.min(dipBox.dipLow, dip[0] - pb.min.y); dipBox.restLow = Math.min(dipBox.restLow, rest[0] - pb.min.y);
                    if (rest[0] - pb.min.y - need < dipBox.restFloor) { dipBox.restFloor = rest[0] - pb.min.y - need; dipBox.restAt = [arch, style, k, aimP, aimY, lean, +need.toFixed(4)]; }
                    if (dip[0] - pb.min.y - need < dipBox.worstFloor) { dipBox.worstFloor = dip[0] - pb.min.y - need; dipBox.worstAt = [arch, style, k, aimP, aimY, lean, +need.toFixed(4)]; }
                    // how far the head reaches out of each side of the proxy, dipped, past the same pose undipped and
                    // past V2.2's head at this aim
                    const a = out1(dip), b = out1(rest);
                    for (let j = 0; j < 4; j++) {
                        const over = a[j] - Math.max(0, b[j], env[j]);
                        if (a[j] > 0 && over > dipBox.worstSide) { dipBox.worstSide = over; dipBox.sideAt = [arch, style, k, aimP, aimY, lean, j]; }
                    }
                }
            }
        }
        // V2.3 (lane, review 1): the guard where V2.2's own pose tips the head, beyond the standing sweep above: (a) V2.2's
        // hit reactions (v[5]: a head snap > 0, a leg buckle < 0) and its hit flinch (v[10]) with the aims and leans; (b) a
        // walking body (v[1] 0.05..2 x the move direction 0, +-pi/2, pi x the stride phase): the dip and the idle terms give
        // way to the stride, so a dip that starts at a run (V2.2 turns 'cover' 0.3 m from the point at full speed) or in
        // the 0.3 s after a strafe reversal never takes the head lower; (c) this block's own lean and knee give (the strafe
        // reversal's leanImp, the stagger's lean and knee give, which V2.2 never draws) through BOTMOTION's headGuard,
        // against V2.2's head at that moment (V2.2's lean and reactions only): the head no lower than the proxy's floor or
        // V2.2's head then (or the same V2.3 pose without them), the total lean within V2.2's own peek lean (0.13), and no
        // further out of the proxy's sides than that pose or V2.2's head at its peek lean. (a) and (b) keep the rule above
        // (V2.2's head over its idle cycle)
        const HW = new THREE.Matrix4(), ho = [0, 0, 0, 0, 0], hpa = hp.array, hn = hp.count;
        const H = (mesh, v) => {   // head() above without a vector per vertex (the same matrices, the same five numbers)
            enhancedAnim._headMatrix(v, HM);
            const m = HW.multiplyMatrices(mesh.matrixWorld, turn).multiply(HM).elements;
            let y0 = Infinity, x1 = -Infinity, x0 = Infinity, z1 = -Infinity, z0 = Infinity;
            for (let i = 0; i < hn; i++) {
                const a = hpa[3 * i], b = hpa[3 * i + 1], c = hpa[3 * i + 2];
                const x = m[0] * a + m[4] * b + m[8] * c + m[12], y = m[1] * a + m[5] * b + m[9] * c + m[13], z = m[2] * a + m[6] * b + m[10] * c + m[14];
                if (y < y0) y0 = y; if (x > x1) x1 = x; if (x < x0) x0 = x; if (z > z1) z1 = z; if (z < z0) z0 = z;
            }
            ho[0] = y0; ho[1] = x1; ho[2] = x0; ho[3] = z1; ho[4] = z0;
            return ho;
        };
        const g3 = { hitCases: 0, hitWorst: Infinity, hitAt: null, walkCases: 0, walkWorst: Infinity, walkAt: null, walkDipMax: 0,
            xCases: 0, xWorst: Infinity, xAt: null, xLean: 0, xLeanAt: null, xSide: -Infinity, xSideAt: null, xCut: 0, xFull: 0, xMaxExtra: 0 };
        const gv = new Float32Array(12), gw = new Float32Array(12), g0 = new Float32Array(12);
        for (const arch of ['standard', 'rusher', 'armored', 'sniper']) {
            activateEnemy(d, 6, 0, -8, arch);
            d.mesh.rotation.set(0, 0, 0);
            d.mesh.updateMatrixWorld(true);
            const leaf = d.leaves[1];
            leaf.updateMatrixWorld(true);
            const pb = leaf.geometry.boundingBox.clone().applyMatrix4(leaf.matrixWorld);
            const out1 = (q) => [q[1] - pb.max.x, pb.min.x - q[2], q[3] - pb.max.z, pb.min.z - q[4]];
            // V2.2 at these values (no idle style, no code 7-11) over its idle cycle: its lowest point
            const low22 = (base) => {
                gw.set(base);
                if (Math.floor(gw[6] + 0.005) >= 7) { gw[6] = 0; gw[7] = 0; }
                let low = Infinity;
                for (let k = 0; k < 12; k++) { gw[9] = k * 3 * 2 * Math.PI / 12; low = Math.min(low, H(d.mesh, gw)[0]); }
                return low;
            };
            // (a) hit reactions and the flinch, standing
            for (const aimP of [-0.3, -0.2, -0.06, 0, 0.106, 0.2, 0.3]) for (const aimY of [0, 0.45]) for (const lean of [0, 0.13]) for (const hit of [-1, -0.6, -0.3, 0, 0.3, 0.6, 1]) for (const fl of [0, 0.35, 0.7, 1]) {
                gv.fill(0); gv[3] = aimP; gv[4] = aimY; gv[8] = lean; gv[5] = hit; gv[10] = fl;
                const need = Math.min(0, low22(gv) - pb.min.y);
                for (let style = 1; style <= 8; style++) for (let k = 0; k < 6; k++) {
                    gv[9] = 20 * style + k * 3 * 2 * Math.PI / 6;
                    for (const code of [0, 11]) {
                        gv[6] = code ? 11.99 : 0;
                        const m = H(d.mesh, gv)[0] - pb.min.y - need;
                        g3.hitCases++;
                        if (m < g3.hitWorst) { g3.hitWorst = m; g3.hitAt = [arch, aimP, aimY, lean, hit, fl, style, k, code]; }
                    }
                    gv[6] = 0;
                }
            }
            // (b) walking: walk x direction x stride phase
            for (const walk of [0.05, 0.1, 0.2, 0.3, 0.5, 1, 1.5, 2]) for (const dir of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) for (let pk = 0; pk < 6; pk++) for (const aimP of [-0.3, -0.126, 0, 0.106, 0.3]) for (const lean of [0, 0.13]) {
                gv.fill(0); gv[0] = pk * Math.PI / 3; gv[1] = walk; gv[2] = dir; gv[3] = aimP; gv[4] = 0.25; gv[8] = lean;
                const need = Math.min(0, low22(gv) - pb.min.y);
                for (let style = 1; style <= 8; style++) for (let k = 0; k < 2; k++) {
                    gv[9] = 20 * style + k * 3 * Math.PI + 0.7;
                    gv[6] = 0;
                    const rest = H(d.mesh, gv)[0];
                    gv[6] = 11.99;
                    const dip = H(d.mesh, gv)[0];
                    gv[6] = 0;
                    g3.walkCases++;
                    const m = Math.min(rest, dip) - pb.min.y - need;
                    if (m < g3.walkWorst) { g3.walkWorst = m; g3.walkAt = [arch, walk, +dir.toFixed(2), pk, aimP, lean, style, k]; }
                    if (walk >= 0.3) g3.walkDipMax = Math.max(g3.walkDipMax, Math.abs(dip - rest));
                }
            }
            // (c) this block's own lean and knee give through headGuard, against V2.2 at that moment
            for (const aimP of [-0.3, -0.06, 0, 0.2]) for (const l22 of [-0.13, 0, 0.13]) for (const hit of [-0.6, 0, 0.6]) for (const fl of [0, 0.7])
            for (const [walk, dir] of [[0, 0], [0.2, Math.PI / 2], [1, -Math.PI / 2]]) for (const code of [0, 11])
            for (const [stag, side, imp] of [[0, 1, 0.11], [0, 1, -0.11], [0.6, 1, 0], [1.2, -1, 0], [1.6, 1, 0], [1.6, -1, 0.11]]) {
                const lean = imp + side * 0.16 * Math.min(1, stag), knee = stag > 0.7 ? -0.45 * (stag - 0.7) : 0;
                for (const style of [1, 2, 4, 7]) for (let k = 0; k < 2; k++) {
                    gv.fill(0); gv[0] = 1.3 + k; gv[1] = walk; gv[2] = dir; gv[3] = aimP; gv[4] = 0.2; gv[8] = l22; gv[5] = hit; gv[10] = fl;
                    gv[9] = k * 3 * Math.PI + 1.1;
                    if (code) gv[6] = 11.99;
                    // V2.2's head at that moment (this tick's values, no style, no code 7-11), the V2.3 pose without this
                    // block's lean and knee give, then the guarded pose
                    gw.set(gv); gw[6] = 0; gw[7] = 0;
                    const r22 = H(d.mesh, gw)[0];
                    g0.set(gv); g0[9] += 20 * style;
                    const h0 = H(d.mesh, g0), r0 = h0[0], o0 = out1(h0);
                    g0[8] = 0;
                    const oUp = out1(H(d.mesh, g0));   // the same V2.3 pose upright (its idle terms as the guard leaves them)
                    const s = V23.bots._headGuard(d, gv, style, lean, knee);
                    const h = H(d.mesh, gv), hy = h[0], o = out1(h);
                    // V2.2's head at its own peek lean (either way) with the knee give drawn (its leg buckle channel), at this
                    // idle phase and over its idle cycle (test 3's rule for the sides), and the V2.3 pose without this block's values, upright or as it
                    // was: the sides they reach
                    const env = [0, 0, 0, 0];
                    for (let j = 0; j < 4; j++) env[j] = oUp[j];
                    for (const lp of [-0.13, 0.13]) for (let q6 = 0; q6 < 7; q6++) {
                        gw.set(gv); gw[6] = 0; gw[7] = 0; gw[9] = q6 < 6 ? q6 * 3 * 2 * Math.PI / 6 : gv[9] - 20 * style; gw[8] = lp;
                        const q = out1(H(d.mesh, gw));
                        for (let j = 0; j < 4; j++) env[j] = Math.max(env[j], q[j]);
                    }
                    g3.xCases++;
                    if (s >= 1) g3.xFull++; else g3.xCut++;
                    g3.xMaxExtra = Math.max(g3.xMaxExtra, Math.abs(gv[8] - l22));
                    const at = [arch, aimP, l22, hit, fl, walk, code, stag, side, imp, style, k, +s.toFixed(3)];
                    const m = hy - Math.min(pb.min.y, r22, r0);
                    if (m < g3.xWorst) { g3.xWorst = m; g3.xAt = at; }
                    const lx = Math.max(Math.abs(gv[8]) - 0.13, -1 - gv[5]);   // (the knee give within V2.2's buckle, -1)
                    if (lx > g3.xLean) { g3.xLean = lx; g3.xLeanAt = at; }
                    for (let j = 0; j < 4; j++) {
                        const over = o[j] - Math.max(0, o0[j], env[j]);
                        if (over > g3.xSide) { g3.xSide = over; g3.xSideAt = at.concat([j]); }
                    }
                }
            }
        }
        out.g3 = g3;
        d.isActive = false; d.hit = true; d.renderActive = false; d.mesh.visible = false;
        out.dipBox = dipBox;
        // a peek: moving out, no dip; stopped at the peek point, the dip
        e.aiState = 'peek'; __steps(30, () => { e.mesh.position.x += 2.5 / 60; });
        out.peekMoving = code();
        __steps(40);
        out.peekStopped = code();
        // strafing right then reversing: a reversal leans into the new way, holds the stride for 0.12 s and dips
        e.aiState = 'engage';
        __steps(40);
        const rev0 = V23.bots._motion.reversals;
        __steps(50, () => { e.mesh.position.x -= 3 / 60; });   // its right is -X (it faces +Z)
        const before = e.eaV[0];
        let lean = 0, held = 0, dip = 0, ph = e.eaPhase;
        for (let i = 0; i < 30; i++) {
            e.mesh.position.x += 3 / 60;
            __steps(1);
            if (V23.bots._motion.reversals > rev0) {
                lean = Math.min(lean, e.eaV[8]);
                if (Math.abs(e.eaPhase - ph) < 1e-9) held++;
                if (code() === 11) dip++;
            }
            ph = e.eaPhase;
        }
        out.reversal = { n: V23.bots._motion.reversals - rev0, lean: +lean.toFixed(3), held, dip, before };
        // hits by zone, scaled by mass (armored x0.6), and a stagger that stacks with quick hits
        const hit = (x, zone) => { x.health = 1e4; damageEnemyActor(x, 1, performance.now(), Date.now(), 'Vandal', zone); };
        const a = __solo(1, 'armored', 'sage');
        const s = __solo(0, 'standard', 'omen');
        // both in one page: re-show the other
        a.isActive = true; a.hit = false; a.renderActive = true; a.mesh.visible = true; a.mesh.position.set(-13, 0, 4);
        packEnemyBatches();
        __steps(30);
        hit(a, 'head'); hit(s, 'head');
        out.snap = [+a.eaSnap.toFixed(3), +s.eaSnap.toFixed(3)];
        __steps(60);
        hit(a, 'legs'); hit(s, 'legs');
        out.buckle = [+a.eaBuckle.toFixed(3), +s.eaBuckle.toFixed(3)];
        __steps(90);
        hit(s, 'torso'); const one = s.v23m.stag;
        hit(s, 'torso'); hit(s, 'torso'); const three = s.v23m.stag;
        __steps(2);
        out.stagger = { one: +one.toFixed(3), three: +three.toFixed(3), lean: +s.eaV[8].toFixed(3), knees: +s.eaV[5].toFixed(3) };
        __steps(120);
        out.settled = [+s.v23m.stag.toFixed(4), +s.eaV[8].toFixed(4)];
        return out;
    });
    assert.equal(r.engage, 0, 'engaging in the open: no dip');
    assert.equal(r.toCover, 0, 'running to cover: no dip');
    assert.equal(r.cover[0], 11, 'in cover: the ready dip (code 11)');
    assert.ok(r.cover[1] > 0.95, `at full weight (${r.cover[1]})`);
    // V2.3 (review round 1): the dip is 0.036 m (0.08 m is a maximum): a deeper one took the drawn head out of its box
    assert.ok(r.pelvisDrop > 0.025 && r.pelvisDrop <= 0.081, `the pelvis drops at most 0.08 m (${r.pelvisDrop})`);
    const db = r.dipBox;
    t.diagnostic(`dip: ${db.cases} cases; the head's lowest point over its floor (cm; the proxy's floor, or V2.2's head's where that is lower): dipped ${(db.worstFloor * 100).toFixed(2)}, at rest ${(db.restFloor * 100).toFixed(2)}; lowest over the proxy floor: dipped ${(db.dipLow * 100).toFixed(2)}, at rest ${(db.restLow * 100).toFixed(2)}, V2.2 ${(db.v22Low * 100).toFixed(2)}; pelvis ${db.pelvisMin.toFixed(4)}-${db.pelvis.toFixed(4)} m`);
    assert.ok(db.cases === 4 * 10 * 3 * 2 * 8 * 12, `every archetype, aim, lean, style and phase (${db.cases})`);
    // (1e-5 m: where the guard has taken every idle term away the pose is V2.2's own, up to the Float32 rounding of the
    // idle phase stored above its style, 20 x style + phase: a few nanometres)
    assert.ok(db.worstFloor >= -1e-5, `the dipped head stays inside its hit box wherever V2.2's does, and no lower than V2.2's where it does not (${JSON.stringify(db)})`);
    assert.ok(db.restFloor >= -1e-5, `so does every idle style's rest head (${JSON.stringify(db)})`);
    assert.ok(db.worstSide <= 0.005, `the dipped head reaches no further out of its hit box's sides than undipped or V2.2's own head (${JSON.stringify(db)})`);
    assert.ok(db.pelvis <= 0.08 && db.pelvisMin > 0.025, `the dip: the pelvis down at most 0.08 m, and more than 0.025 m in a level fight (${db.pelvisMin}, ${db.pelvis})`);
    // V2.3 (lane, review 1): the guard's cases (a) to (c) (see the sweep)
    const g3 = r.g3;
    t.diagnostic(`guard: hits and flinch ${g3.hitCases} cases, worst ${(g3.hitWorst * 100).toFixed(2)} cm; walking ${g3.walkCases}, worst ${(g3.walkWorst * 100).toFixed(2)} cm; own lean and knee give ${g3.xCases} (${g3.xCut} cut, ${g3.xFull} whole), worst ${(g3.xWorst * 100).toFixed(2)} cm, sides ${(g3.xSide * 100).toFixed(2)} cm, largest lean drawn ${g3.xMaxExtra.toFixed(3)}`);
    assert.equal(g3.hitCases, 4 * 7 * 2 * 2 * 7 * 4 * 8 * 6 * 2, 'every hit reaction and flinch case');
    assert.ok(g3.hitWorst >= -1e-5, `under V2.2's hit reactions and flinch the head (dipped and at rest) stays inside its hit box wherever V2.2's does (${JSON.stringify([g3.hitWorst, g3.hitAt])})`);
    assert.equal(g3.walkCases, 4 * 8 * 4 * 6 * 5 * 2 * 8 * 2, 'every walking case');
    assert.ok(g3.walkWorst >= -1e-5, `walking, the head (dipped and at rest) stays inside its hit box wherever V2.2's does (${JSON.stringify([g3.walkWorst, g3.walkAt])})`);
    assert.ok(g3.walkDipMax < 1e-4, `from walk 0.3 the dip is gone (${g3.walkDipMax})`);
    assert.equal(g3.xCases, 4 * 4 * 3 * 3 * 2 * 3 * 2 * 6 * 4 * 2, 'every own-lean case');
    assert.ok(g3.xWorst >= -1e-5, `this block's lean and knee give never take the head below the proxy's floor where V2.2's head at that moment is above it, nor below V2.2's (${JSON.stringify([g3.xWorst, g3.xAt])})`);
    assert.ok(g3.xLean <= 1e-6, `the total lean stays within V2.2's peek lean, the knee give within its leg buckle (${JSON.stringify([g3.xLean, g3.xLeanAt])})`);
    assert.ok(g3.xSide <= 0.005, `and reaches no further out of the proxy's sides than without them (upright or not) or V2.2's peek lean (${JSON.stringify([g3.xSide, g3.xSideAt])})`);
    assert.ok(g3.xCut > 0 && g3.xFull > 0 && g3.xMaxExtra >= 0.1, `the guard cuts where it must and leaves the lean where there is room (${g3.xCut}, ${g3.xFull}, ${g3.xMaxExtra})`);
    // the drawn head (its geometry's box, posed by the mirror) keeps its centre inside the head hit box (0.6 m about
    // (0, 1.9, 0)) and moves at most 0.1 m down and 0.06 m sideways or forward from where it stands at rest
    const [x0, y0, z0, x1, y1, z1] = r.headBox, rest = r.headRest;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    assert.ok(cy >= 1.6 && cy <= 2.2 && Math.abs(cx) <= 0.3 && Math.abs(cz) <= 0.3, `the head's centre stays inside its hit box (${r.headBox})`);
    assert.ok(rest[2] - y1 <= 0.1 && Math.abs(cx - rest[3]) <= 0.06 && Math.abs(cz - rest[4]) <= 0.06, `the head moves little (${r.headBox}; rest ${rest})`);
    assert.notEqual(r.peekMoving, 11, 'peeking out: no dip while it moves');
    assert.equal(r.peekStopped, 11, 'a stopped peek: the dip');
    assert.ok(r.reversal.n >= 1, `a strafe reversal is seen (${JSON.stringify(r.reversal)})`);
    assert.ok(r.reversal.lean < -0.05, `it leans into the new way (left: negative) (${r.reversal.lean})`);
    assert.ok(r.reversal.held >= 5 && r.reversal.held <= 9, `a 0.12 s planted step: the stride held for 7 ticks (${r.reversal.held})`);
    assert.ok(r.reversal.dip >= 5, `a short dip at the reversal (${r.reversal.dip} ticks)`);
    assert.ok(Math.abs(r.snap[0] - 0.6) < 0.05 && Math.abs(r.snap[1] - 1) < 0.08, `head snaps scaled by mass: armored x0.6 (${r.snap})`);
    assert.ok(Math.abs(r.buckle[0] - 0.6) < 0.05 && Math.abs(r.buckle[1] - 1) < 0.08, `leg buckles scaled by mass (${r.buckle})`);
    assert.ok(r.stagger.three > r.stagger.one * 2, `quick hits stack the stagger (${JSON.stringify(r.stagger)})`);
    assert.ok(Math.abs(r.stagger.lean) > 0.1 && r.stagger.knees < -0.1, `a stacked stagger leans and gives at the knees (${JSON.stringify(r.stagger)})`);
    assert.ok(r.settled[0] < 0.01 && Math.abs(r.settled[1]) < 0.02, `then it settles (${r.settled})`);
    await programsNote(t);
    assert.deepEqual(errors, []);
});

// V2.3 (lane, review 1): the head guard in play. A seeded fight with the deterministic driver (__det), Enhanced Animations
// on, Bot Ability AI off (no windups: the dip, the idle styles, the strafe lean and the stagger), one bot engaging you at
// 10 m for 1200 ticks per archetype: 600 as the review's probe ran them (no shot: it strafes, reverses, takes cover at a
// run and dips), then 600 shot every 9 ticks (torso, every 5th time the legs, every 7th the head; its health kept up).
// Each tick the drawn head (the mirror of the bot's values, posed as test 3 measures it) against V2.2's values of the
// same tick (no idle style, no code 7-11, V2.2's lean and hit reaction): its lowest point stays on or above the head
// proxy's floor wherever V2.2's head then (or over its idle cycle, test 3's rule) is, and no lower than V2.2's where not
test('the drawn head in a seeded fight: every tick its lowest point inside its hit box wherever V2.2\'s head at that tick is, and no lower than V2.2\'s where it is not; its sides within V2.2\'s peek-lean envelope at that tick (dips at a run, strafe reversals, the stagger under fire), for every archetype', { timeout: 600000 }, async (t) => {
    // V2.3's path: the fight must dip, and head guard runs on V2.3's lean and knee give
    await v23Motion(t);
    const { evaluate, errors } = await page();
    const r = await evaluate(() => {
        const ai = game.botAbilityAI;
        game.botAbilityAI = false;
        const hg = enemyPartSpecs[1].geometry, hp = hg.attributes.position.array, hn = hg.attributes.position.count;
        const turn = new THREE.Matrix4().makeRotationY(Math.PI), HM = new THREE.Matrix4(), W = new THREE.Matrix4();
        let floorY = 0;
        const headLow = (e, vv) => {   // the drawn head's lowest point over the head proxy's floor (m)
            enhancedAnim._headMatrix(vv, HM);
            const m = W.multiplyMatrices(e.mesh.matrixWorld, turn).multiply(HM).elements;
            let lo = Infinity;
            for (let i = 0; i < hn; i++) { const y = m[1] * hp[3 * i] + m[5] * hp[3 * i + 1] + m[9] * hp[3 * i + 2] + m[13]; if (y < lo) lo = y; }
            return lo - floorY;
        };
        // V2.3 (lane, review 2): the drawn head's sides in the bot's own frame (the head proxy is centred on its x = 0): how
        // far its vertices reach along +x (side[0]) and along -x (side[1])
        const side = [0, 0];
        const headSide = (e, vv) => {
            enhancedAnim._headMatrix(vv, HM);
            const m = W.multiplyMatrices(e.mesh.matrixWorld, turn).multiply(HM).elements, g = e.mesh.matrixWorld.elements;
            const n2 = g[0] * g[0] + g[2] * g[2];
            let hi = -Infinity, lo = Infinity;
            for (let i = 0; i < hn; i++) {
                const a = hp[3 * i], b = hp[3 * i + 1], c = hp[3 * i + 2];
                const x = m[0] * a + m[4] * b + m[8] * c + m[12] - g[12], z = m[2] * a + m[6] * b + m[10] * c + m[14] - g[14];
                const lx = (x * g[0] + z * g[2]) / n2;
                if (lx > hi) hi = lx; if (lx < lo) lo = lx;
            }
            side[0] = hi; side[1] = -lo;
            return side;
        };
        const M0 = Object.assign({}, V23.bots._motion);
        const res = {};
        const ref = new Float32Array(12), own0 = new Float32Array(12), env22 = new Float32Array(12);
        const s23 = [0, 0], s22 = [0, 0], env = [0, 0];
        try {
            for (const arch of ['standard', 'rusher', 'armored', 'sniper']) {
                __setup(4);
                const e = enemyObjects[0];
                activateEnemy(e, -11, 0, 4, arch);
                e.hasSight = true; e.aiState = 'engage';
                packEnemyBatches();
                const o = res[arch] = { ticks: 0, bad: 0, worst: 0, at: null, dips: 0, dipRun: 0, dipRun0: 0, hits: 0, maxExtra: 0, below: 0, bad0: 0,
                    sideBad: 0, sideWorst: -Infinity, sideAt: null, past22: 0, past22x5: 0, past22x10: 0 };
                __det((tick) => {
                    for (let k = 0; k < 1200; k++) {
                        if (k >= 600 && k % 9 === 4 && e.isActive) { e.health = 1e4; damageEnemyActor(e, 1, performance.now(), Date.now(), 'Vandal', k % 45 === 4 ? 'legs' : (k % 63 === 4 ? 'head' : 'torso')); o.hits++; }
                        tick();
                        if (!e.isActive || !e.eaV) continue;
                        e.mesh.updateMatrixWorld(true);
                        const leaf = e.leaves[1];
                        leaf.updateMatrixWorld(true);
                        const pb = leaf.geometry.boundingBox || (leaf.geometry.computeBoundingBox(), leaf.geometry.boundingBox);
                        floorY = pb.min.y * leaf.matrixWorld.elements[5] + leaf.matrixWorld.elements[13];
                        const v = e.eaV, code = Math.floor(v[6] + 0.005), st = Math.floor(v[9] / 20);
                        ref.set(v); ref[9] = v[9] - 20 * st;
                        if (code >= 7) { ref[6] = 0; ref[7] = 0; }
                        ref[8] = e.eaLean; ref[5] = e.eaSnap >= e.eaBuckle ? e.eaSnap : -e.eaBuckle;
                        const cur = headLow(e, v), r22 = headLow(e, ref);
                        // the sides, each on its own (metres as drawn: the bot's units times its scale): the drawn head against
                        // V2.2's peek-lean envelope at this tick (V2.2's head at its peek lean either way with the knee give
                        // drawn, at this idle phase and over its idle cycle; test 3 (c)'s rule) and the same V2.3 pose without
                        // this block's lean and knee give; and, as a reading, against V2.2's head at this tick
                        const sc = Math.hypot(e.mesh.matrixWorld.elements[0], e.mesh.matrixWorld.elements[2]);
                        const half = pb.max.x * leaf.scale.x;
                        headSide(e, v); s23[0] = side[0]; s23[1] = side[1];
                        headSide(e, ref); s22[0] = side[0]; s22[1] = side[1];
                        own0.set(v); own0[8] = ref[8]; own0[5] = ref[5];
                        headSide(e, own0); env[0] = Math.max(half, side[0]); env[1] = Math.max(half, side[1]);
                        for (const lp of [-0.13, 0.13]) for (let q6 = 0; q6 < 7; q6++) {
                            env22.set(ref); env22[8] = lp; env22[5] = v[5]; if (q6 < 6) env22[9] = q6 * 3 * 2 * Math.PI / 6;
                            headSide(e, env22);
                            env[0] = Math.max(env[0], side[0]); env[1] = Math.max(env[1], side[1]);
                        }
                        let past = -Infinity;
                        for (let j = 0; j < 2; j++) {
                            const over = (s23[j] - env[j]) * sc;
                            if (over > o.sideWorst) { o.sideWorst = +over.toFixed(4); o.sideAt = [k, j, code, +v[8].toFixed(3), +e.eaLean.toFixed(3), +v[5].toFixed(3)]; }
                            if (over > 0.005) o.sideBad++;
                            past = Math.max(past, (s23[j] - Math.max(half, s22[j])) * sc);
                        }
                        o.past22 = Math.max(o.past22, +past.toFixed(4));
                        if (past > 0.05) o.past22x5++;
                        if (past > 0.10) o.past22x10++;
                        let cyc = Infinity;
                        for (let q = 0; q < 12; q++) { ref[9] = q * 3 * 2 * Math.PI / 12; cyc = Math.min(cyc, headLow(e, ref)); }
                        const lim = Math.min(0, r22, cyc);
                        o.ticks++;
                        if (cur < 0) o.below++;
                        if (code === 11) { o.dips++; if (v[1] > 0.3) { o.dipRun++; if (k < 600) o.dipRun0++; } }
                        o.maxExtra = Math.max(o.maxExtra, Math.abs(v[8] - e.eaLean));
                        if (cur < lim - 1e-4) { o.bad++; if (k < 600) o.bad0++; if (cur - lim < o.worst) { o.worst = +(cur - lim).toFixed(4); o.at = [k, code, +v[1].toFixed(3), +v[8].toFixed(3), +e.eaLean.toFixed(3), +v[5].toFixed(3), +v[10].toFixed(3), e.aiState]; } }
                    }
                });
            }
        } finally {
            game.botAbilityAI = ai;
        }
        const M1 = V23.bots._motion;
        return { res, guarded: M1.guarded - M0.guarded, cut: M1.cut - M0.cut, reversals: M1.reversals - M0.reversals, dips: M1.dips - M0.dips };
    });
    for (const [arch, o] of Object.entries(r.res)) {
        t.diagnostic(`${arch}: ${o.ticks} ticks, ${o.dips} dip ticks (${o.dipRun} at walk > 0.3, ${o.dipRun0} unshot), ${o.hits} hits, own lean drawn up to ${o.maxExtra.toFixed(3)} rad, head under the proxy floor ${o.below} ticks (V2.2's too)`);
        assert.ok(o.ticks >= 1150, `${arch}: the bot stays up (${o.ticks})`);
        assert.equal(o.bad, 0, `${arch}: the drawn head never below the proxy's floor where V2.2's head at that tick is above it, nor below V2.2's (${JSON.stringify(o)})`);
        // V2.3 (lane, review 2): the sides follow V2.2's peek-lean envelope (an accepted design trade-off: the strafe and
        // stagger leans); how far past V2.2's head at that very tick they reach is reported
        t.diagnostic(`${arch}: sides: worst past V2.2's peek-lean envelope ${(o.sideWorst * 100).toFixed(2)} cm; past V2.2's head at that tick up to ${(o.past22 * 100).toFixed(1)} cm (${o.past22x5} ticks > 5 cm, ${o.past22x10} > 10 cm)`);
        assert.equal(o.sideBad, 0, `${arch}: the drawn head's sides never further out than V2.2's head at its peek lean at that tick, or the pose without BOTMOTION's own lean and knee give, + 5 mm (${JSON.stringify([o.sideWorst, o.sideAt])})`);
        assert.ok(o.dipRun0 > 20 && o.hits > 60, `${arch}: the fight dips while still moving, unshot, then is shot (${JSON.stringify(o)})`);
    }
    t.diagnostic(`headGuard: ${r.guarded} guarded ticks, ${r.cut} cut; reversals ${r.reversals}`);
    assert.ok(r.guarded > 0 && r.cut > 0 && r.reversals > 0, `the guard acted on the stagger and the strafe lean (${JSON.stringify(r)})`);
    assert.ok(Object.values(r.res).some((o) => o.maxExtra >= 0.1), 'the stagger still leans where there is room');
    await programsNote(t);
    assert.deepEqual(errors, []);
});

// One death of a bot shown as `id`, its generation chosen so hash(slot, generation, zone, side) gives `style`; you 10 m in
// front. Returns the trace of every tick: the group's position and quaternion, the anim's t / angle / lieT, the lowest
// drawn point (the page's torso, head and legs vertices through the drawn instance matrices; with Enhanced Animations
// each vertex first posed by its bone, aBone 0-12, through BOTMOTION's mirror of the shader for the bot's values: arms,
// buckled knees, head snap and the rifle included), the dissolve fraction BOTKIT wrote, and how far the pose is from
// V2.2's own topple formulas (classic: rotation.x = angle, rotation.z = the spin roll, y = baseY + 0.3 sin; Enhanced
// Animations: the fall about eaAX / eaAZ after eaYaw, y = baseY + eaLift sin)
const DEATH = ({ style, ea, zone, slot, gen }) => {
    enhancedAnim.set(ea);
    const e = enemyObjects[slot];
    for (const o of enemyObjects) if (o !== e) { o.isActive = false; o.hit = true; o.renderActive = false; o.mesh.visible = false; }
    const P = characterController.position;
    P.set(-11, 1.7, 14); characterController.prevSimPosition.copy(P);
    const th = 0.35, bx = -11, bz = 4;
    const dx = bx - P.x, dz = bz - P.z, d = Math.hypot(dx, dz);
    const side = ((dx / d) * Math.cos(th) - (dz / d) * Math.sin(th)) >= 0 ? 1 : 0;
    let g = gen !== undefined ? gen : e.generation + 1;
    if (gen === undefined) while (V23.bots._styleOf(e.slot, g, zone, side) !== style) g++;
    e.generation = g - 1;
    activateEnemy(e, bx, 0, bz, 'standard');
    e.mesh.rotation.set(0, th, 0);
    e.hasSight = true;
    __steps(20);
    e.health = 1; e.armor = 0;
    const zoneName = ['head', 'torso', 'legs'][zone];
    // the last bot down would end the wave (a new wave reactivates the slot): the wave's kill count is left alone here
    const wk = tacticalDirector.onWaveEnemyKilled;
    tacticalDirector.onWaveEnemyKilled = function () {};
    try { damageEnemyActor(e, 999, performance.now(), Date.now(), 'Vandal', zoneName); } finally { tacticalDirector.onWaveEnemyKilled = wk; }
    const a = actorAnimations.find((x) => x.actor === e && x.kind === 'topple');
    const ev = actorEvents.find((x) => x.actor === e && x.generation === e.generation);
    const respawnIn = ev ? Math.round(ev.at - performance.now()) : null;
    // the first tick (run inside the kill, before its follow-ups read the body) is V2.2's topple: angle 0.62 / 60 rad,
    // lifted by 0.3 sin (classic) or V2.2's eaLift sin (Enhanced Animations), and the style not yet applied
    const first = a ? { angle: a.angle, want: (0.6 + 1.2 / 60) / 60, y: e.mesh.position.y, wantY: a.baseY + (a.eaAX !== undefined ? a.eaLift : 0.3) * Math.sin(a.angle),
        rx: ea ? null : e.mesh.rotation.x, yaw: ea ? null : e.mesh.rotation.y, wantYaw: th } : null;
    const trace = [];
    const geo = enemyPartSpecs.slice(0, 3).map((s) => s.geometry.attributes.position);   // the body: torso, head, legs
    const bonesOf = enemyPartSpecs.slice(0, 3).map((s) => enhancedAnim.bones(s.geometry).array);
    const m = new THREE.Matrix4(), v = new THREE.Vector3(), Mb = [];
    for (let b = 0; b <= 12; b++) Mb.push(new THREE.Matrix4());
    const q22 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), ax = new THREE.Vector3();
    let ticks = 0, minLie = Infinity, minLieY = Infinity, minAll = Infinity, dissolveDone = -1, dMax = 0, v22dev = 0, roll = 0;
    for (; ticks < 400 && e.renderActive; ticks++) {
        stepActorAnimations();
        updateEnemyAnimation(1 / 60);
        gameTime += 1000 / 60;
        __prePack(gameNow());
        packEnemyBatches();
        const p = e.mesh.position, q = e.mesh.quaternion;
        let low = Infinity;
        if (e.page && e.renderActive) {
            const pg = e.page, s = pg.members.indexOf(e);
            if (ea) for (let b = 0; b <= 12; b++) V23.bots._boneMatrix(e.eaV, b, Mb[b]);
            for (let k = 0; k < geo.length && k < pg.meshes.length; k++) {
                pg.meshes[k].getMatrixAt(s, m);
                const pa = geo[k], ba = bonesOf[k];
                for (let i = 0; i < pa.count; i += 2) {
                    v.fromBufferAttribute(pa, i);
                    if (ea) v.applyMatrix4(Mb[Math.round(ba[i])]);
                    v.applyMatrix4(m);
                    if (v.y < low) low = v.y;
                }
            }
        }
        if (a && typeof a.angle === 'number') {
            if (ea) {
                q22.setFromAxisAngle(up, a.eaYaw).multiply(q2.setFromAxisAngle(ax.set(a.eaAX, 0, a.eaAZ), a.angle));
                v22dev = Math.max(v22dev, 1 - Math.abs(q22.dot(q)), Math.abs(p.y - (a.baseY + a.eaLift * Math.sin(a.angle))));
            } else {
                const r = e.mesh.rotation;
                roll = Math.max(roll, Math.abs(a.rotationSpeed));
                v22dev = Math.max(v22dev, Math.abs(r.x - a.angle), Math.abs(r.y - th), Math.abs(p.y - (a.baseY + 0.3 * Math.sin(a.angle))),
                    a.lieT < 0 ? Math.abs(r.z - a.rotationSpeed * Math.min(1, a.angle / 1.42)) : 0);
            }
        }
        let dz = 0;
        if (e.page && e.page.kit) { const att = e.page.kit.geometry.attributes.instanceKit, s = e.page.members.indexOf(e); dz = att.getW(s) - Math.floor(att.getW(s) + 1e-4); }
        if (dz > dMax) dMax = dz;
        if (dz >= 0.99 && dissolveDone < 0) dissolveDone = ticks;
        const lying = a && a.lieT >= 0 && a.t - a.lieT <= 0.9;
        if (lying) { minLie = Math.min(minLie, low, p.y); minLieY = Math.min(minLieY, p.y); }
        if (a && a.lieT < 0) minAll = Math.min(minAll, low);
        trace.push([+p.x.toFixed(5), +p.y.toFixed(5), +p.z.toFixed(5), +q.x.toFixed(5), +q.y.toFixed(5), +q.z.toFixed(5), +q.w.toFixed(5)]);
    }
    return {
        gen: g, name: a && a.v23 ? a.v23.name : null, styleIdx: a && a.v23 ? a.v23.style : -1, ticks, lieT: a ? a.lieT : null, t: a ? a.t : null, baseY: a ? a.baseY : null,
        done: !!(a && a.done), renderActive: e.renderActive, caster: e.mesh.castShadow, minLie, minLieY, minAll, dissolveDone, dMax, trace, v22dev, roll,
        respawnIn, first, uprightEnd: new THREE.Vector3(0, 1, 0).applyQuaternion(e.mesh.quaternion).y
    };
};

test('death styles: five, deterministic, 90-300 ticks, lying on the floor, V2.2\'s end conditions, in both looks, for head, torso and legs kills; the dissolve ends before the sink does', { timeout: 900000 }, async (t) => {
    const { page: pg, evaluate, errors } = await page();
    await pg.evaluate((src) => { window.__death = eval('(' + src + ')'); }, DEATH.toString());
    await evaluate(() => { __setup(4); __idSet('on'); });
    const names = await evaluate(() => V23.bots._styles);
    assert.deepEqual(names, ['fallAway', 'kneeCrumple', 'backSnap', 'spinDrop', 'sideSlump']);
    // V2.3 (review round 2): V2.2's own Enhanced Animations topple (identity off) for each zone: EA fallAway is that
    // topple, so its drawn body goes no lower than V2.2's (a legs kill's buckled knees dip a boot's toe in V2.2 too)
    await evaluate(() => __idSet('off'));
    const v22 = {};
    for (const zone of [0, 1, 2]) v22[zone] = await evaluate((o) => __death(o), { style: 0, ea: true, zone, slot: 0 });
    await evaluate(() => __idSet('on'));
    const results = {}, lows = [];
    // V2.3 (review round 2): every zone (head 0, torso 1, legs 2): the kill's own reaction (a snap, a buckle) and the
    // zone's place in the style hash
    for (const zone of [0, 1, 2]) for (const ea of [false, true]) {
        for (let style = 0; style < 5; style++) {
            const r = await evaluate((o) => __death(o), { style, ea, zone, slot: 0 });
            results[(ea ? 'ea-' : 'classic-') + style + (zone === 1 ? '' : '-z' + zone)] = r;
            const tag = `${ea ? 'EA' : 'classic'} ${names[style]} (zone ${zone})`;
            lows.push(`${ea ? 'EA' : 'cl'}${style}z${zone} ${r.minLie.toFixed(3)}/${r.minAll.toFixed(3)}`);
            assert.equal(r.name, names[style], `${tag}: the style chosen by the hash`);
            assert.ok(r.ticks > 90 && r.ticks < 300, `${tag}: down and cleared in 90-300 ticks (${r.ticks}; ${JSON.stringify({ t: r.t, lieT: r.lieT, baseY: r.baseY, done: r.done, gen: r.gen, ra: r.renderActive, last: r.trace[r.trace.length - 1] })})`);
            assert.ok(r.done && !r.renderActive, `${tag}: ends (done, renderActive false)`);
            assert.ok(r.baseY < -1.2 || r.t > 4, `${tag}: V2.2's end condition (baseY ${r.baseY}, t ${r.t})`);
            if (style === 0 && !ea) {
                // V2.3 (review round 1): classic fallAway is V2.2's own topple (asserted below), so its drawn body is
                // V2.2's: the rifle, held out in front, goes through the floor as the body tips onto it. Its origin rests
                // on the floor (design 9.8's lyingY, bot-anim's number)
                assert.ok(r.minLieY >= 0, `${tag}: lies on the floor (lying y ${r.minLieY})`);
            } else if (style === 0) {
                // EA fallAway: V2.2's own topple and limbs (the V2.3 stagger fades out in 0.12 s): no lower than V2.2's
                assert.ok(r.minLieY >= 0, `${tag}: lies on the floor (lying y ${r.minLieY})`);
                assert.ok(r.minLie >= Math.min(-0.02, v22[zone].minLie - 0.002) && r.minAll >= Math.min(-0.03, v22[zone].minAll - 0.002),
                    `${tag}: no lower than V2.2's own topple (${r.minLie}/${r.minAll} vs V2.2 ${v22[zone].minLie}/${v22[zone].minAll})`);
            } else {
                // styles 1-4: exact support tables of the pose drawn (V2.3, review round 2: the kill's reaction included)
                assert.ok(r.minLie >= -0.005, `${tag}: lies on the floor, not through it (lowest drawn point ${r.minLie})`);
                assert.ok(r.minAll >= -0.005, `${tag}: never through the floor while falling (lowest drawn point ${r.minAll})`);
            }
            assert.ok(r.uprightEnd < 0.35, `${tag}: lying down at the end (up.y ${r.uprightEnd})`);
            assert.ok(r.respawnIn > 9000 && r.respawnIn <= 10000, `${tag}: the 10 s respawn is scheduled (${r.respawnIn} ms left)`);
            const f = r.first;
            assert.ok(Math.abs(f.angle - f.want) < 1e-12 && Math.abs(f.y - f.wantY) < 1e-12 && (ea || (f.rx === f.angle && f.yaw === f.wantYaw)), `${tag}: the first tick is V2.2's topple (${JSON.stringify(f)})`);
            // the dissolve (BOTKIT, from the topple's own t and lieT) reaches its end before the body has sunk away
            assert.ok(r.dissolveDone > 0 && r.dissolveDone < r.ticks, `${tag}: the dissolve finishes (tick ${r.dissolveDone}) before the sink ends (tick ${r.ticks})`);
        }
    }
    t.diagnostic(`lowest drawn point lying/falling (m): ${lows.join(', ')}; V2.2's EA topple by zone: ${[0, 1, 2].map((z) => v22[z].minLie.toFixed(3) + '/' + v22[z].minAll.toFixed(3)).join(', ')}`);
    // the same slot, generation, zone and side: the same death, tick for tick
    for (const ea of [false, true]) for (const [style, zone] of [[1, 1], [3, 1], [2, 2], [4, 0]]) {
        const a = results[(ea ? 'ea-' : 'classic-') + style + (zone === 1 ? '' : '-z' + zone)];
        const b = await evaluate((o) => __death(o), { style, ea, zone, slot: 0, gen: a.gen });
        assert.equal(b.name, a.name);
        assert.deepEqual(b.trace, a.trace, `${ea ? 'EA' : 'classic'} ${a.name} (zone ${zone}): deterministic`);
    }
    // the zone takes part in the style's hash: the same slot and side give other styles' generations for other zones
    const gens = [0, 1, 2].map((z) => results['classic-3' + (z === 1 ? '' : '-z' + z)].gen);
    t.diagnostic(`spinDrop's generations by zone: ${gens}`);
    const zoneHash = await evaluate(() => { let n = 0; for (let g = 0; g < 200; g++) if (V23.bots._styleOf(0, g, 0, 1) !== V23.bots._styleOf(0, g, 2, 1)) n++; return n; });
    assert.ok(zoneHash > 100, `a head kill and a legs kill of the same life mostly fall differently (${zoneHash} of 200)`);
    // the five styles move differently
    const sig = (r) => JSON.stringify(r.trace[40].slice(3));
    assert.equal(new Set([0, 1, 2, 3, 4].map((s) => sig(results['classic-' + s]))).size, 5, 'five different motions (classic)');
    // fallAway is V2.2's own topple, run by V2.2's code: classic, rotation.x tips to LIE with the random spin roll and
    // the 0.3 sin lift (bot-anim's numbers); Enhanced Animations, the fall away from the shot (eaAX / eaAZ, eaLift)
    for (const zone of [0, 1, 2]) for (const ea of [false, true]) {
        const fa = results[(ea ? 'ea-' : 'classic-') + 0 + (zone === 1 ? '' : '-z' + zone)];
        assert.ok(fa.v22dev < 1e-9, `${ea ? 'EA' : 'classic'} fallAway (zone ${zone}): V2.2's topple pose every tick (largest difference ${fa.v22dev})`);
        assert.ok(ea || fa.roll > 0, `classic fallAway: with V2.2's spin roll (${fa.roll})`);
    }
    // the other styles are not V2.2's topple
    for (const zone of [0, 1, 2]) for (const ea of [false, true]) for (let style = 1; style < 5; style++) {
        assert.ok(results[(ea ? 'ea-' : 'classic-') + style + (zone === 1 ? '' : '-z' + zone)].v22dev > 1e-3, `${ea ? 'EA' : 'classic'} ${names[style]} (zone ${zone}): its own motion`);
    }
    const stats = await evaluate(() => V23.bots._motion);
    assert.ok(stats.embers > 50, `embers rose from the dissolving bodies (${stats.embers})`);
    await programsNote(t);
    assert.deepEqual(errors, []);
});

test('the dissolve band, the rim and the embers in the highlight accent; identity off: V2.2\'s topple and no embers', { timeout: 300000 }, async (t) => {
    const { evaluate, errors } = await page();
    const r = await evaluate(() => {
        const out = {};
        const want = { red: 0xff4655, yellow: 0xffd166, purple: 0xe879f9, cyan: 0x67e8f9 };
        const c = new THREE.Color();
        for (const mode of Object.keys(want)) {
            game.userSettings.enemyHighlightColor = mode; settingsManager.applyEnemyHighlightColor();
            const before = fxKit.nextAdd;
            const res = __death({ style: 2, ea: false, zone: 1, slot: 0 });
            // the embers this death emitted, by colour (fxKit's ring of particles)
            const cols = new Set();
            for (let i = before; i !== fxKit.nextAdd; i = (i + 1) % fxKit.ADD_CAP) { const p = fxKit.parts[i]; if (p.kind === FX_KIND.ember) cols.add(p.c.getHex()); }
            out[mode] = { rim: c.copy(enemyAnimUniforms.uRim.value).convertLinearToSRGB().getHex(), want: want[mode], embers: [...cols], ticks: res.ticks };
        }
        game.userSettings.enemyHighlightColor = 'red'; settingsManager.applyEnemyHighlightColor();
        // identity off: the classic topple runs exactly (rotation.x up to LIE with the spin roll; no style; no embers)
        __idSet('off');
        const e0 = V23.bots._motion.embers;
        const off = __death({ style: 3, ea: false, zone: 1, slot: 0 });
        out.off = { name: off.name, ticks: off.ticks, embers: V23.bots._motion.embers - e0, v22dev: off.v22dev };
        __idSet('on');
        // identity switched off mid-death (a backSnap 40 ticks in, before its dissolve): V2.2's topple takes over at once
        // (rotation.x = angle, the facing kept, the 0.3 sin lift) and no ember rises; it still ends in time
        const e = enemyObjects[0];
        const P = characterController.position;
        P.set(-11, 1.7, 14); characterController.prevSimPosition.copy(P);
        let g = e.generation + 1;
        while (V23.bots._styleOf(e.slot, g, 1, 1) !== 2) g++;   // the torso, shot from its left (you, 10 m in front, it facing 0.35)
        e.generation = g - 1;
        activateEnemy(e, -11, 0, 4, 'standard');
        e.mesh.rotation.set(0, 0.35, 0);
        __steps(5);
        e.health = 1; e.armor = 0;
        const wk = tacticalDirector.onWaveEnemyKilled;
        tacticalDirector.onWaveEnemyKilled = function () {};
        try { damageEnemyActor(e, 999, performance.now(), Date.now(), 'Vandal', 'torso'); } finally { tacticalDirector.onWaveEnemyKilled = wk; }
        const a = actorAnimations.find((x) => x.actor === e && x.kind === 'topple');
        for (let i = 0; i < 40; i++) { stepActorAnimations(); __steps(1); }
        const offs0 = V23.bots._motion.deathsOff, emb0 = V23.bots._motion.embers;
        __idSet('off');
        let n = 0, dev = 0;
        while (e.renderActive && n++ < 400) {
            stepActorAnimations(); __steps(1);
            if (typeof a.angle === 'number' && e.renderActive) dev = Math.max(dev, Math.abs(e.mesh.rotation.x - a.angle), Math.abs(e.mesh.rotation.y - 0.35), Math.abs(e.mesh.position.y - (a.baseY + 0.3 * Math.sin(a.angle))));
        }
        out.switchOff = { style: a.v23 && a.v23.name, ticks: n + 40, gone: !e.renderActive, dev, offs: V23.bots._motion.deathsOff - offs0, embers: V23.bots._motion.embers - emb0 };
        __idSet('on');
        return out;
    });
    for (const mode of ['red', 'yellow', 'purple', 'cyan']) {
        const m = r[mode];
        const near = (a, b) => [16, 8, 0].every((s) => Math.abs(((a >> s) & 255) - ((b >> s) & 255)) <= 2);
        assert.ok(near(m.rim, m.want), `${mode}: the rim and dissolve band accent (${m.rim.toString(16)} vs ${m.want.toString(16)})`);
        assert.ok(m.embers.length >= 1 && m.embers.every((h) => near(h, m.want)), `${mode}: the embers in the accent (${m.embers.map((h) => h.toString(16))})`);
    }
    assert.equal(r.off.name, null, 'identity off: no death style');
    assert.equal(r.off.embers, 0, 'identity off: no embers');
    assert.ok(r.off.ticks > 90 && r.off.ticks < 300);
    assert.ok(r.off.v22dev < 1e-9, `identity off: V2.2's topple pose every tick (${r.off.v22dev})`);
    const so = r.switchOff;
    assert.equal(so.style, 'backSnap', `the death started as a style (${JSON.stringify(so)})`);
    assert.equal(so.offs, 1, 'identity off mid-death: V2.2\'s topple takes the record over once');
    assert.equal(so.embers, 0, 'identity off mid-death: no ember rises from the body');
    assert.ok(so.dev < 1e-9, `identity off mid-death: V2.2's topple pose from the switch on (${so.dev})`);
    assert.ok(so.gone && so.ticks > 90 && so.ticks < 300, `identity off mid-death: it still ends in time (${JSON.stringify(so)})`);
    await programsNote(t);
    assert.deepEqual(errors, []);
});

test('turning Enhanced Animations off mid-windup and mid-death: no errors, poses reset, no programs; identity off resets codes 7-11; Sage and Omen bots carry their own windups and idle styles', { timeout: 300000 }, async (t) => {
    // V2.3's path: the unified animation releases every follow-through over 0.75 s (no tempo by agent) and keeps the idle
    // style in the values with identity off
    await v23Motion(t);
    const { page: pg, evaluate, errors } = await page();
    const r = await evaluate(() => {
        __setup(4);
        __idSet('on');
        enhancedAnim.set(true);
        const out = {};
        const sage = __solo(1, 'armored', 'sage');
        const omen = enemyObjects[0];
        activateEnemy(omen, -13, 0, 4, 'standard'); omen.agentId = 'omen'; omen.lookIdx = AGENT_ORDER.indexOf('omen'); omen.colorDirty = true;
        sage.mesh.rotation.set(0, 0, 0); omen.mesh.rotation.set(0, 0, 0);
        __steps(20);
        // windups as V23.util sends them (inside V23.seeded): Sage's mortar channel (8), Omen's smoke lob (7, variant 1)
        const wind = (e, code, t) => V23.seeded(() => V23.bots.windup(e, code, t), V23.rand(7));
        for (let k = 0; k <= 20; k++) { wind(sage, 8, k / 21 * 0.95); wind(omen, 7, k / 21 * 0.95); __steps(1); }
        out.windup = [sage, omen].map((e) => ({ code: Math.floor(e.eaV[6] + 0.005), w: +(e.eaV[6] % 1).toFixed(2), ph: +e.eaV[7].toFixed(3), style: Math.floor(e.eaV[9] / 20), orb: e.v23Orb, action: e.animAction }));
        // the release: the follow-through from the middle, quicker for Omen (tempo 1.25) than for Sage (0.78)
        wind(sage, 8, 1); wind(omen, 7, 1);
        __steps(1);
        out.release = [sage, omen].map((e) => ({ code: e.eaGCode, dur: +e.eaGDur.toFixed(3), ph: +e.eaV[7].toFixed(3), orb: e.v23Orb }));
        __steps(60);
        out.after = [sage.eaGCode, omen.eaGCode];
        // mid-windup, Enhanced Animations off: the classic look shows the orb; poses back to rest; no errors
        wind(omen, 7, 0.4); __steps(5);
        enhancedAnim.set(false);
        packEnemyBatches();
        out.offMid = { orb: omen.v23Orb, action: omen.animAction, ea: enhancedAnim.on, uAnim: enemyAnimUniforms.uAnimDetail.value };
        wind(omen, 0, 0);
        out.offEnd = omen.v23Orb;
        enhancedAnim.set(true);
        // identity off with a code 7-11 showing: back to V2.2 values at once (code 0, no style)
        wind(omen, 7, 0.4); __steps(5);
        out.idOnCode = Math.floor(omen.eaV[6] + 0.005);
        __idSet('off');
        __steps(1);
        out.idOff = { code: Math.floor(omen.eaV[6] + 0.005), style: Math.floor(omen.eaV[9] / 20), resets: V23.bots._motion.offResets };
        __idSet('on');
        wind(omen, 0, 0);
        // mid-death, Enhanced Animations off: the style finishes on the classic path
        const res = { };
        const e = sage;
        e.health = 1; e.armor = 0;
        damageEnemyActor(e, 999, performance.now(), Date.now(), 'Vandal', 'head');
        for (let i = 0; i < 25; i++) { stepActorAnimations(); __steps(1); }
        enhancedAnim.set(false);
        let n = 0;
        while (e.renderActive && n++ < 400) { stepActorAnimations(); __steps(1); }
        res.ticks = n + 25; res.gone = !e.renderActive;
        out.death = res;
        enhancedAnim.set(true);
        return out;
    });
    const [sage, omen] = r.windup;
    assert.equal(sage.code, 8, `Sage (armored) winds up a two-hand channel (${JSON.stringify(sage)})`);
    assert.equal(omen.code, 7, `Omen (standard) winds up a throw (${JSON.stringify(omen)})`);
    assert.ok(omen.ph >= 2, `Omen's throw is the underhand lob variant (phase ${omen.ph})`);
    assert.ok(sage.ph < 2, 'Sage\'s channel: the plain variant');
    assert.equal(sage.style, 1, 'Sage idles deliberate (style 1)');
    assert.equal(omen.style, 2, 'Omen idles coiled (style 2)');
    assert.ok(sage.orb && omen.orb, 'the windup orb shows');
    assert.equal(sage.action, 'cast');
    for (const x of r.release) { assert.ok(x.ph % 2 >= 0.5 && x.ph % 2 < 0.6, `the release continues from the middle (${JSON.stringify(x)})`); assert.equal(x.orb, false, 'the orb leaves the hand'); }
    assert.ok(r.release[1].dur < r.release[0].dur, `Omen's follow-through is quicker than Sage's (${r.release.map((x) => x.dur)})`);
    assert.deepEqual(r.after, [0, 0], 'the gestures end');
    assert.deepEqual(r.offMid, { orb: true, action: null, ea: false, uAnim: 0 }, 'EA off mid-windup: the classic look shows the orb; the pose is back to rest');
    assert.equal(r.offEnd, false);
    assert.equal(r.idOnCode, 7);
    assert.ok(r.idOff.code < 7, `identity off: the code 7-11 pose ends at once (${r.idOff.code})`);
    assert.equal(r.idOff.style, 0, 'identity off: no idle style in the values');
    assert.ok(r.idOff.resets >= 1);
    assert.ok(r.death.gone && r.death.ticks > 90 && r.death.ticks < 300, `EA off mid-death: the style finishes (${JSON.stringify(r.death)})`);
    const [programs, watermark, stalls] = await programState(pg);
    assert.equal(programs, watermark, 'no new shader programs');
    assert.equal(stalls, 0);
    await programsNote(t);
    assert.deepEqual(errors, []);
});

test('the dissolve embers take no draw from the game\'s Math.random stream (Medium): a death and its whole dissolve with identity on and off leave the same draws and the same later shots', { timeout: 400000 }, async (t) => {
    const { evaluate, errors } = await page();
    // under __det: a bot is killed 0.5 s in and toppled, dissolved and sunk on stepActorAnimations (as stepSimulation
    // does), while another bot keeps firing at you; 6 s, the classic look, Agent Identity on and off
    const run = (id) => evaluate((id) => __det((tick, T0, draws) => {
        __setup(4);
        __idSet(id);
        enhancedAnim.set(false);
        game.botAbilityAI = false;   // no casts in this window (the casts' own V2.3 streams are bot-utility's)
        const spots = __spots([10, 12]);
        const victim = enemyObjects[0], shooter = enemyObjects[1];
        activateEnemy(victim, spots[0][0], 0, spots[0][1], 'standard');
        activateEnemy(shooter, spots[1][0], 0, spots[1][1], 'rusher');
        const shots = [];
        let last = shooter.lastShot, killedAt = -1, gone = -1, dz = 0;
        const emb0 = V23.bots._motion.embers;
        const wk = tacticalDirector.onWaveEnemyKilled;
        for (let k = 0; k < 6 * 60; k++) {
            shooter.mesh.position.x = spots[1][0]; shooter.mesh.position.z = spots[1][1];
            if (shooter.aiState !== 'engage') { enemyTactics.release(shooter); shooter.aiState = 'engage'; }
            shooter.nextCoverAllowed = Infinity;
            if (k === 30) {
                victim.health = 1; victim.armor = 0;
                tacticalDirector.onWaveEnemyKilled = function () {};   // the wave goes on
                try { damageEnemyActor(victim, 999, performance.now(), Date.now(), 'Vandal', 'torso'); } finally { tacticalDirector.onWaveEnemyKilled = wk; }
                killedAt = k;
            }
            tick();
            stepActorAnimations();
            packEnemyBatches();
            if (victim.page && victim.page.kit && victim.renderActive) { const att = victim.page.kit.geometry.attributes.instanceKit, s = victim.page.members.indexOf(victim); dz = Math.max(dz, att.getW(s) - Math.floor(att.getW(s) + 1e-4)); }
            if (shooter.lastShot !== last) { last = shooter.lastShot; shots.push([k, shooter.lastShot - T0]); }
            if (killedAt >= 0 && gone < 0 && !victim.renderActive) gone = k;
        }
        game.botAbilityAI = true;
        enhancedAnim.set(true);
        return { draws: draws(), shots, embers: V23.bots._motion.embers - emb0, gone, killedAt, dissolve: +dz.toFixed(3), fx: fxKit.enabled(), quality: adaptiveSettings.currentQuality };
    }), id);
    await run('off');   // what the game makes on first use (not compared)
    const on = await run('on');
    const off = await run('off');
    await evaluate(() => __idSet('on'));
    t.diagnostic(`embers ${on.embers}, gone at tick ${on.gone} / ${off.gone}, draws ${on.draws} / ${off.draws}, shots ${on.shots.length}`);
    assert.ok(on.fx && on.quality === 'medium', `Medium: fxKit on (${on.quality})`);
    assert.ok(on.embers > 20 && off.embers === 0, `embers with identity on only (${on.embers}, ${off.embers})`);
    assert.ok(on.dissolve > 0.9, `the whole dissolve ran (${on.dissolve})`);
    assert.ok(on.gone > on.killedAt && off.gone > off.killedAt, `the body sank and left in both runs (${on.gone}, ${off.gone})`);
    assert.ok(on.shots.length >= 3, `the other bot fired (${on.shots.length})`);
    assert.equal(on.draws, off.draws, 'the same Math.random draws');
    assert.deepEqual(on.shots, off.shots, 'the same later shots at the same times');
    await programsNote(t);
    assert.deepEqual(errors, []);
});

test('windups driven by V23.util (__det): the gesture code and variant follow the kind it winds up (a hurt sniper whose teleport cools down taps, one whose teleport is ready snaps; Sage channels, Omen lobs, a rusher throws)', { timeout: 300000 }, async (t) => {
    const { evaluate, errors } = await page();
    const r = await evaluate(() => __det((tick, T0, draws) => {
        const out = {};
        const drive = (label, arch, id, prep) => {
            __setup(4);
            __idSet('on');
            enhancedAnim.set(true);
            game.botAbilityAI = true;
            const sp = __spots([12])[0];
            const e = enemyObjects[0];
            activateEnemy(e, sp[0], 0, sp[1], arch);
            if (id) { e.agentId = id; e.lookIdx = AGENT_ORDER.indexOf(id); e.colorDirty = true; }
            const hold = () => { e.mesh.position.x = sp[0]; e.mesh.position.z = sp[1]; if (e.aiState !== 'engage') { enemyTactics.release(e); e.aiState = 'engage'; } e.nextCoverAllowed = Infinity; };
            for (let k = 0; k < 20; k++) { hold(); e.nextAbilityAt = gameNow() + 5000; tick(); }   // sight first, no cast yet
            prep(e);
            e.nextAbilityAt = gameNow() + 250; tacticalDirector.lastBotAbilityCastAt = -1e9;
            const w0 = V23.bots._motion.windups;
            let k = 0;
            for (; k < 60 && V23.bots._motion.windups === w0; k++) { hold(); tick(); }
            for (let j = 0; j < 6; j++) { hold(); tick(); }
            const w = V23.util._w[e.slot];
            out[label] = { kind: w ? w.kind : null, started: V23.bots._motion.windups - w0, code: Math.floor(e.eaV[6] + 0.005), ph: +e.eaV[7].toFixed(3), style: Math.floor(e.eaV[9] / 20), sight: e.hasSight, ticks: k };
            V23.util.cancelWindups();
        };
        drive('tap', 'sniper', null, (e) => { e.health = e.maxHealth - 20; e.nextTpAt = gameNow() + 8000; });
        drive('snap', 'sniper', null, (e) => { e.health = e.maxHealth - 20; e.nextTpAt = 0; });
        drive('sage', 'armored', 'sage', () => {});
        drive('omen', 'standard', 'omen', (e) => { e.health = e.maxHealth - 20; });
        drive('rusher', 'rusher', null, () => {});
        return out;
    }));
    t.diagnostic(JSON.stringify(r));
    assert.deepEqual([r.tap.kind, r.tap.code], ['sonar', 9], `a hurt sniper whose teleport cools down winds up its sonar (${JSON.stringify(r.tap)})`);
    assert.ok(r.tap.started === 1 && r.tap.ph < 2, `... and shows the wrist tap (variant 0) (${JSON.stringify(r.tap)})`);
    assert.deepEqual([r.snap.kind, r.snap.code], ['teleport', 9], `a hurt sniper with its teleport ready winds up the teleport (${JSON.stringify(r.snap)})`);
    assert.ok(r.snap.started === 1 && r.snap.ph >= 2, `... and shows the finger snap (variant 1) (${JSON.stringify(r.snap)})`);
    assert.deepEqual([r.sage.kind, r.sage.code, r.sage.style], ['mortar', 8, 1], `Sage (armored) channels her mortar, idling deliberate (${JSON.stringify(r.sage)})`);
    assert.ok(r.sage.ph < 2, 'the plain channel');
    assert.deepEqual([r.omen.kind, r.omen.code, r.omen.style], ['smoke', 7, 2], `Omen (standard) lobs his smoke, idling coiled (${JSON.stringify(r.omen)})`);
    assert.ok(r.omen.ph >= 2, `the underhand lob (${r.omen.ph})`);
    assert.deepEqual([r.rusher.kind, r.rusher.code], ['flash', 7], `a rusher throws its flash (${JSON.stringify(r.rusher)})`);
    assert.ok(r.rusher.ph < 2, 'the overhand throw');
    await programsNote(t);
    assert.deepEqual(errors, []);
});

test('the arms and the rifle stay clear of the drawn head through every code 7-11 and phase, for every idle style and the aims a fight gives (the mirror); the free forearm stays outside the head\'s hit box', { timeout: 300000 }, async (t) => {
    const { evaluate, errors } = await page();
    const r = await evaluate(() => {
        // the torso part's arm and rifle vertices (aBone 3-8), each posed by its bone through BOTMOTION's mirror of the
        // shader, then taken into the head bone's frame and tested against the drawn head's own box (the head part's
        // geometry bounds, posed with the head): no vertex inside. The left forearm and hand (bone 6) also against the head
        // proxy's box (figure space, scale 1: 0.6 m about (0, 1.9, 0)): a raised hand stays beside it
        const tg = enemyPartSpecs[0].geometry, pos = tg.attributes.position, tb = enhancedAnim.bones(tg).array;
        const hg = enemyPartSpecs[1].geometry;
        if (!hg.boundingBox) hg.computeBoundingBox();
        const hb = hg.boundingBox;
        const groups = { left: [5, 6], right: [3, 4], rifle: [7, 8] }, idx = {};
        for (const g in groups) { idx[g] = []; for (let i = 0; i < pos.count; i++) if (groups[g].includes(Math.round(tb[i]))) idx[g].push(i); }
        const Mb = []; for (let b = 0; b <= 8; b++) Mb.push(new THREE.Matrix4());
        const Hi = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Vector3();
        const worst = {}, at = {};
        let cases = 0;
        for (const [code, variant] of [[7, 0], [7, 1], [8, 0], [9, 0], [9, 1], [10, 0], [11, 0]]) {
            const key = code + (variant ? 'b' : '');
            worst[key] = { left: -9, right: -9, rifle: -9, hand: -9 };
            for (let k = 0; k <= 50; k++) {
                if (code === 11 && k) break;
                for (let style = 1; style <= 8; style++) for (const idle of [1.3, 9.1]) for (const aimP of [-0.25, 0, 0.25]) for (const aimY of [-0.45, 0, 0.45]) {
                    const vals = new Float32Array(12);
                    vals[3] = aimP; vals[4] = aimY; vals[9] = 20 * style + idle; vals[6] = code + 0.99; vals[7] = k / 50 + 2 * variant;
                    for (let b = 0; b <= 8; b++) V23.bots._boneMatrix(vals, b, Mb[b]);
                    Hi.copy(Mb[2]).invert();
                    cases++;
                    for (const g in groups) for (const i of idx[g]) {
                        v.fromBufferAttribute(pos, i).applyMatrix4(Mb[Math.round(tb[i])]);
                        q.copy(v).applyMatrix4(Hi);
                        const d = Math.min(q.x - hb.min.x, hb.max.x - q.x, q.y - hb.min.y, hb.max.y - q.y, q.z - hb.min.z, hb.max.z - q.z);
                        if (d > worst[key][g]) { worst[key][g] = d; at[key + g] = [k / 50, style, idle, aimP, aimY]; }
                        if (g === 'left' && Math.round(tb[i]) === 6) {
                            const dp = Math.min(0.3 - Math.abs(v.x), v.y - 1.6, 2.2 - v.y, 0.3 - Math.abs(v.z));
                            if (dp > worst[key].hand) { worst[key].hand = dp; at[key + 'hand'] = [k / 50, style, idle, aimP, aimY]; }
                        }
                    }
                }
            }
        }
        return { worst, at, cases, n: Object.fromEntries(Object.entries(idx).map(([g, a]) => [g, a.length])) };
    });
    t.diagnostic(`${r.cases} poses; vertices ${JSON.stringify(r.n)}; deepest (m, negative = clear): ${JSON.stringify(r.worst)}`);
    assert.ok(r.n.left > 50 && r.n.right > 50 && r.n.rifle > 50, `arm and rifle vertices (${JSON.stringify(r.n)})`);
    for (const key in r.worst) for (const g of ['left', 'right', 'rifle']) {
        assert.ok(r.worst[key][g] <= 0, `code ${key}: the ${g} ${g === 'rifle' ? '' : 'arm '}stays out of the drawn head (${r.worst[key][g].toFixed(3)} m at ${JSON.stringify(r.at[key + g])})`);
    }
    for (const key in r.worst) assert.ok(r.worst[key].hand <= 0, `code ${key}: the left forearm and hand stay outside the head's hit box (${r.worst[key].hand.toFixed(3)} m at ${JSON.stringify(r.at[key + 'hand'])})`);
    assert.deepEqual(errors, []);
});

// V2.3 (lane, L5): BOTMOTION reaches the other blocks only through contract v1's two M2 additive entries: a windup's kind
// through V23.util.windupOf(slot) (a copy of BOTUTIL's record; BOTMOTION never reads V23.util._w), and a kill through
// V23.bots.motionKilled, which BOTKIT's own onKilled calls last (nothing wraps onKilled)
test('contract hooks (lane, L5): a windup\'s kind only through V23.util.windupOf, a kill only through V23.bots.motionKilled (BOTKIT\'s onKilled, unwrapped)', { timeout: 300000 }, async () => {
    const { evaluate, errors } = await page();
    const r = await evaluate(() => {
        __setup(4);
        __idSet('on');
        enhancedAnim.set(true);
        const U = V23.util, B = V23.bots, sp = __spots([12])[0];
        const e = enemyObjects[0];
        activateEnemy(e, sp[0], 0, sp[1], 'armored');
        const out = { copy: null, none: null, variants: {}, decoy: null, killed: null, zone: null, own: null };
        // windupOf: null for a slot that never had a windup, else a copy of the record's four fields
        out.none = U.windupOf(999);
        const w = U._w[e.slot] || null;
        const got = U.windupOf(e.slot);
        out.copy = w ? (got !== w && JSON.stringify(Object.keys(got)) === JSON.stringify(['on', 'gen', 'code', 'kind'])) : got === null;
        // the variant a code-7 windup shows, by the kind windupOf reports (BOTMOTION reads nothing else): BOTUTIL's record
        // says 'flash' meanwhile, so a read of _w would show the throw for every kind
        const realOf = U.windupOf, saved = U._w[e.slot];
        U._w[e.slot] = { on: true, enemy: e, gen: e.generation, code: 7, kind: 'flash' };
        try {
            for (const kind of ['slow', 'smoke', 'peekFlash', 'flash']) {
                U.windupOf = (slot) => slot === e.slot ? { on: true, gen: e.generation, code: 7, kind } : realOf.call(U, slot);
                B.windup(e, 7, 0);
                out.variants[kind] = e.v23m ? e.v23m.wv : null;
                B.windup(e, 0, 0);
            }
            // a record of an earlier life is not this windup's: the archetype's fallback (an armored bot throws)
            U.windupOf = (slot) => ({ on: true, gen: e.generation - 1, code: 7, kind: 'smoke' });
            B.windup(e, 7, 0);
            out.decoy = e.v23m ? e.v23m.wv : null;
            B.windup(e, 0, 0);
        } finally {
            U.windupOf = realOf;
            if (saved === undefined) delete U._w[e.slot]; else U._w[e.slot] = saved;
        }
        // a kill: BOTKIT's onKilled is BOTKIT's own and calls motionKilled once, last, with the same arguments
        const realKilled = B.motionKilled, calls = [];
        B.motionKilled = function (en, zone, src) { calls.push([en === e, zone, src]); return realKilled.apply(this, arguments); };
        try { B.onKilled(e, 'legs', 'Vandal'); } finally { B.motionKilled = realKilled; }
        out.killed = calls;
        out.zone = e.v23m ? [e.v23m.kZone, e.v23m.kGen === e.generation] : null;
        out.own = !/kitKilled/.test(String(B.onKilled)) && /motionKilled\(/.test(String(B.onKilled));
        e.isActive = false; e.hit = true; e.renderActive = false; e.mesh.visible = false;
        return out;
    });
    assert.equal(r.none, null, 'windupOf: null for a slot with no record');
    assert.equal(r.copy, true, 'windupOf: a copy with { on, gen, code, kind } (never the record itself)');
    assert.deepEqual(r.variants, { slow: 1, smoke: 1, peekFlash: 0, flash: 0 }, 'the variant follows windupOf\'s kind: slow and smoke lob, peekFlash and flash throw (BOTUTIL\'s _GEST_AGENT / _GEST names)');
    assert.equal(r.decoy, 0, 'a record of another life is ignored (the armored bot\'s fallback, the throw)');
    assert.deepEqual(r.killed, [[true, 'legs', 'Vandal']], 'BOTKIT\'s onKilled calls motionKilled once with its arguments');
    assert.deepEqual(r.zone, [2, true], 'BOTMOTION\'s motionKilled records the kill\'s zone (legs 2) for this life');
    assert.equal(r.own, true, 'onKilled is BOTKIT\'s own (no wrapper)');
    assert.deepEqual(errors, []);
});
