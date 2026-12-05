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

const HELPERS = () => {
    window.__idSet = (v) => { game.userSettings.agentIdentity = v; V23.core.applySettings(game.userSettings, 'agentIdentity'); };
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
    window.__steps = (n, each) => { for (let i = 0; i < n; i++) { if (each) each(i); updateEnemyAnimation(1 / 60); gameTime += 1000 / 60; } packEnemyBatches(); };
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

test('codes 7-11 pose bones the shader poses, and the head mirror (_headMatrix, the wingmen\'s) follows the shader for each', { timeout: 300000 }, async (t) => {
    const { evaluate, errors } = await page();
    const r = await evaluate(() => {
        __setup(4);
        const real = window.updateEnemyAnimation;
        window.updateEnemyAnimation = () => {};   // the values below are written by hand, then frozen through eaRep
        const e = __solo(0, 'standard', 'omen');
        const pg = e.page, s = pg.members.indexOf(e);
        // only the bot's head (or the rifle part) is drawn, with a camera close up; masks of the drawn pixels
        const cam = new THREE.PerspectiveCamera(30, 480 / 270, 0.1, 50);
        // (the picture with no bot part drawn is the background: a mask pixel differs from it)
        let bg = null;
        const mask = (part) => {
            const hidden = [];
            for (const o of scene.children) if (o.visible && !o.isLight && !pg.meshes.includes(o)) { hidden.push(o); o.visible = false; }
            const vis = pg.meshes.map((m) => m.visible);
            pg.meshes.forEach((m, p) => { m.visible = p === part; });
            const kv = pg.kit ? pg.kit.visible : null;
            if (pg.kit) pg.kit.visible = false;
            renderer.info.reset();
            renderer.setRenderTarget(null); renderer.setClearColor(0, 1); renderer.clear(); renderer.render(scene, cam);
            const gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, px = new Uint8Array(W * H * 4);
            gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
            pg.meshes.forEach((m, p) => { m.visible = vis[p]; });
            if (pg.kit) pg.kit.visible = kv;
            for (const o of hidden) o.visible = true;
            if (part < 0) return px;
            const out = new Uint8Array(W * H);
            for (let i = 0; i < W * H; i++) out[i] = (px[i * 4] !== bg[i * 4] || px[i * 4 + 1] !== bg[i * 4 + 1] || px[i * 4 + 2] !== bg[i * 4 + 2]) ? 1 : 0;
            return out;
        };
        const iou = (a, b) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { i += a[k] & b[k]; u += a[k] | b[k]; } return u ? i / u : 1; };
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
        const p = e.mesh.position;
        const res = [];
        const style = 2;   // Omen's coiled idle
        const cases = [];
        for (const [code, variant] of [[7, 0], [7, 1], [8, 0], [9, 0], [9, 1], [10, 0], [11, 0]]) for (const ph of (code === 11 ? [0] : [0.3, 0.45, 0.56, 0.75])) cases.push([code, variant, ph]);
        for (const [code, variant, ph] of cases) {
            const v = new Float32Array(12);
            v[3] = 0.08; v[4] = 0.25; v[9] = 20 * style + 7.3; v[6] = code + 0.99; v[7] = ph + 2 * variant;
            const v0 = new Float32Array(12); v0[9] = 7.3;
            // the head close up
            cam.position.set(p.x + 0.9, 1.9, p.z + 2.2); cam.lookAt(p.x, 1.75, p.z); cam.updateMatrixWorld();
            bg = mask(-1);
            const a = draw(v, 1, 2, null), b = draw(v, 1, 2, v0), c = draw(v0, 1, 2, null);
            // the mirrored head drop and forward reach (figure space; the head centre at rest 1.93 m)
            const hc = new THREE.Vector3(0, 1.93, 0).applyMatrix4(enhancedAnim._headMatrix(v, new THREE.Matrix4()));
            res.push({ code, variant, ph, head: +iou(a, b).toFixed(3), moved: +(1 - iou(a, c)).toFixed(3), px: a.reduce((x, y) => x + y, 0), drop: +(1.93 - hc.y).toFixed(3), fwd: +(-hc.z).toFixed(3), side: +hc.x.toFixed(3) });
        }
        // the rifle (bones 7 and 8) through the same check, for the aim yaw and pitch the arms now carry: the gear part
        // drawn over the index range of its rifle pieces only (receiver, barrel, stock, magazine, scope: contiguous)
        const rifle = [];
        const gpart = enemyPartSpecs.length > 3 ? 3 : 0, gg = pg.meshes[gpart].geometry, idx = gg.index.array, bones = gg.attributes.aBone.array;
        let lo = -1, hi = -1;
        for (let i = 0; i < idx.length; i++) if (bones[idx[i]] >= 6.5 && bones[idx[i]] <= 8.5) { if (lo < 0) lo = i; hi = i; }
        const wb = [];
        for (let i = lo; i <= hi; i++) if (wb.indexOf(bones[idx[i]]) < 0) wb.push(bones[idx[i]]);
        gg.setDrawRange(lo, hi - lo + 1);
        for (const [aimP, aimY] of [[0, 0], [0.25, 0], [-0.2, 0.6], [0.1, -0.9]]) {
            const v = new Float32Array(12); v[3] = aimP; v[4] = aimY; v[9] = 20 * style + 2.1;
            const v0 = new Float32Array(12); v0[9] = 20 * style + 2.1;
            cam.position.set(p.x + 1.6, 1.6, p.z + 2.4); cam.lookAt(p.x, 1.2, p.z); cam.updateMatrixWorld();
            bg = mask(-1);
            const a = draw(v, gpart, 7, null), b = draw(v, gpart, 7, v0);
            rifle.push({ aimP, aimY, iou: +iou(a, b).toFixed(3), px: a.reduce((x, y) => x + y, 0) });
        }
        gg.setDrawRange(0, Infinity);
        window.updateEnemyAnimation = real;
        return { res, rifle, wb };
    });
    for (const c of r.res) {
        assert.ok(c.px > 150, `head drawn (${JSON.stringify(c)})`);
        assert.ok(c.head >= 0.93, `code ${c.code}${c.variant ? 'b' : ''} at ${c.ph}: the mirror's head matches the shader's (IoU ${c.head})`);
        // the head stays in its 0.6 m hit box (centre 1.9 m): a drawn head about 0.3 m across moves at most 0.13 m down
        // and 0.15 m out
        assert.ok(c.drop <= 0.13 && Math.abs(c.fwd) <= 0.16 && Math.abs(c.side) <= 0.16, `code ${c.code} at ${c.ph}: the head stays in its box (${JSON.stringify(c)})`);
    }
    // every code moves the head somewhere in its phases (the dip lowers it)
    for (const code of [7, 8, 9, 10, 11]) assert.ok(r.res.filter((c) => c.code === code).some((c) => c.moved > 0.08), `code ${code} moves the head`);
    assert.ok(r.wb.length && r.wb.every((b) => b >= 6.5), `the rifle range holds rifle and magazine bones only (${r.wb})`);
    for (const c of r.rifle) assert.ok(c.iou >= 0.9 && c.px > 300, `the rifle mirror matches the shader (${JSON.stringify(c)})`);
    await programsNote(t);
    assert.deepEqual(errors, []);
});

test('aim spring: the rifle line within 3 degrees of the shot while firing; the Date.now shot cadence and Math.random draws as with identity off; reloads end inside the shot gap', { timeout: 400000 }, async (t) => {
    const { evaluate, errors } = await page();
    // three bots engage you while you strafe left and right (4 m/s, reversing every 1.1 s), 16 s; the same run with Agent
    // Identity on and off (Enhanced Animations on in both): the shots (bot, time) and the Math.random count must be equal
    const run = (id) => evaluate((id) => __det((tick, T0, draws) => {
        __setup(4);
        __idSet(id);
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
        return { shots, errs, draws: draws(), reloadMs: V23.bots._motion.reloadMs.slice(), gaps: bots.map((e) => e.shotDelay), spots, dbg };
    }), id);
    // a first run makes what the game makes on first use (sounds and the like take Math.random draws once): not compared
    await run('off');
    const on = await run('on');
    const off = await run('off');
    await evaluate(() => __idSet('on'));
    assert.equal(on.spots.length, 3, `three spots in the open (${JSON.stringify(on.spots)})`);
    assert.ok(on.shots.length >= 12, `the bots fire (${on.shots.length} shots; ${JSON.stringify(on.dbg)})`);
    assert.deepEqual(on.shots, off.shots, 'the same shots at the same Date.now times');
    assert.equal(on.draws, off.draws, 'the same Math.random draws');
    const firing = on.errs.filter((x) => x[1] < 0.5);
    assert.ok(firing.length >= 10, `shots outside any gesture (${firing.length})`);
    const worst = Math.max(...firing.map((x) => x[0]));
    t.diagnostic(`rifle line error at ${firing.length} shots: worst ${worst} deg, mean ${(firing.reduce((a, x) => a + x[0], 0) / firing.length).toFixed(2)} deg`);
    assert.ok(worst < 3, `the rifle line stays within 3 degrees while firing (worst ${worst}, all ${JSON.stringify(firing.map((x) => x[0]))})`);
    // reloads: each ends min(1.1 s, gap - 0.1 s) after its shot, before the next shot can come
    assert.ok(on.reloadMs.length >= 1, `the bots reload (${on.reloadMs})`);
    const minGap = Math.min(...on.gaps);
    for (const ms of on.reloadMs) assert.ok(ms <= Math.min(1100, minGap - 100) + 1, `a reload ends ${ms} ms after its shot (gap ${minGap} ms)`);
    await programsNote(t);
    assert.deepEqual(errors, []);
});

test('the ready dip: only in cover, a stopped peek or after a strafe reversal, pelvis at most 0.08 m down, head in its box; strafe lean and a planted step; mass-scaled hits that stack', { timeout: 300000 }, async (t) => {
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
    assert.ok(r.pelvisDrop > 0.06 && r.pelvisDrop <= 0.081, `the pelvis drops at most 0.08 m (${r.pelvisDrop})`);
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

// One death of a bot shown as `id`, its generation chosen so hash(slot, generation, zone, side) gives `style`; you 10 m in
// front. Returns the trace of every tick: the group's position and quaternion, the anim's t / angle / lieT, the lowest
// drawn point (classic: the page's part vertices through the drawn instance matrices), the dissolve fraction BOTKIT wrote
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
    const m = new THREE.Matrix4(), v = new THREE.Vector3();
    let ticks = 0, minLie = Infinity, minAll = Infinity, dissolveDone = -1, dMax = 0;
    for (; ticks < 400 && e.renderActive; ticks++) {
        stepActorAnimations();
        updateEnemyAnimation(1 / 60);
        gameTime += 1000 / 60;
        packEnemyBatches();
        const p = e.mesh.position, q = e.mesh.quaternion;
        let low = Infinity;
        if (!ea && e.page && e.renderActive) {
            const pg = e.page, s = pg.members.indexOf(e);
            for (let k = 0; k < geo.length && k < pg.meshes.length; k++) {
                pg.meshes[k].getMatrixAt(s, m);
                const pa = geo[k];
                for (let i = 0; i < pa.count; i += 2) { v.fromBufferAttribute(pa, i).applyMatrix4(m); if (v.y < low) low = v.y; }
            }
        }
        let dz = 0;
        if (e.page && e.page.kit) { const att = e.page.kit.geometry.attributes.instanceKit, s = e.page.members.indexOf(e); dz = att.getW(s) - Math.floor(att.getW(s) + 1e-4); }
        if (dz > dMax) dMax = dz;
        if (dz >= 0.99 && dissolveDone < 0) dissolveDone = ticks;
        const lying = a && a.lieT >= 0 && a.t - a.lieT <= 0.9;
        if (lying) minLie = Math.min(minLie, ea ? p.y : low);
        if (a && a.lieT < 0) minAll = Math.min(minAll, ea ? p.y : low);
        trace.push([+p.x.toFixed(5), +p.y.toFixed(5), +p.z.toFixed(5), +q.x.toFixed(5), +q.y.toFixed(5), +q.z.toFixed(5), +q.w.toFixed(5)]);
    }
    return {
        gen: g, name: a && a.v23 ? a.v23.name : null, styleIdx: a && a.v23 ? a.v23.style : -1, ticks, lieT: a ? a.lieT : null, t: a ? a.t : null, baseY: a ? a.baseY : null,
        done: !!(a && a.done), renderActive: e.renderActive, caster: e.mesh.castShadow, minLie, minAll, dissolveDone, dMax, trace,
        respawnIn, first, uprightEnd: new THREE.Vector3(0, 1, 0).applyQuaternion(e.mesh.quaternion).y
    };
};

test('death styles: five, deterministic, 90-300 ticks, lying on the floor, V2.2\'s end conditions, in both looks; the dissolve ends before the sink does', { timeout: 600000 }, async (t) => {
    const { page: pg, evaluate, errors } = await page();
    await pg.evaluate((src) => { window.__death = eval('(' + src + ')'); }, DEATH.toString());
    await evaluate(() => { __setup(4); __idSet('on'); });
    const names = await evaluate(() => V23.bots._styles);
    assert.deepEqual(names, ['fallAway', 'kneeCrumple', 'backSnap', 'spinDrop', 'sideSlump']);
    const results = {};
    for (const ea of [false, true]) {
        for (let style = 0; style < 5; style++) {
            const r = await evaluate((o) => __death(o), { style, ea, zone: 1, slot: 0 });
            results[(ea ? 'ea-' : 'classic-') + style] = r;
            const tag = `${ea ? 'EA' : 'classic'} ${names[style]}`;
            assert.equal(r.name, names[style], `${tag}: the style chosen by the hash`);
            assert.ok(r.ticks > 90 && r.ticks < 300, `${tag}: down and cleared in 90-300 ticks (${r.ticks}; ${JSON.stringify({ t: r.t, lieT: r.lieT, baseY: r.baseY, done: r.done, gen: r.gen, ra: r.renderActive, last: r.trace[r.trace.length - 1] })})`);
            assert.ok(r.done && !r.renderActive, `${tag}: ends (done, renderActive false)`);
            assert.ok(r.baseY < -1.2 || r.t > 4, `${tag}: V2.2's end condition (baseY ${r.baseY}, t ${r.t})`);
            assert.ok(r.minLie >= -0.02, `${tag}: lies on the floor, not through it (lowest ${r.minLie})`);
            assert.ok(r.minAll >= -0.03, `${tag}: never through the floor while falling (lowest ${r.minAll})`);
            assert.ok(r.uprightEnd < 0.35, `${tag}: lying down at the end (up.y ${r.uprightEnd})`);
            assert.ok(r.respawnIn > 9000 && r.respawnIn <= 10000, `${tag}: the 10 s respawn is scheduled (${r.respawnIn} ms left)`);
            const f = r.first;
            assert.ok(Math.abs(f.angle - f.want) < 1e-12 && Math.abs(f.y - f.wantY) < 1e-12 && (ea || (f.rx === f.angle && f.yaw === f.wantYaw)), `${tag}: the first tick is V2.2's topple (${JSON.stringify(f)})`);
            // the dissolve (BOTKIT, from the topple's own t and lieT) reaches its end before the body has sunk away
            assert.ok(r.dissolveDone > 0 && r.dissolveDone < r.ticks, `${tag}: the dissolve finishes (tick ${r.dissolveDone}) before the sink ends (tick ${r.ticks})`);
        }
    }
    // the same slot, generation, zone and side: the same death, tick for tick
    for (const ea of [false, true]) for (const style of [1, 3]) {
        const a = results[(ea ? 'ea-' : 'classic-') + style];
        const b = await evaluate((o) => __death(o), { style, ea, zone: 1, slot: 0, gen: a.gen });
        assert.equal(b.name, a.name);
        assert.deepEqual(b.trace, a.trace, `${ea ? 'EA' : 'classic'} ${a.name}: deterministic`);
    }
    // the five styles move differently
    const sig = (r) => JSON.stringify(r.trace[40].slice(3));
    assert.equal(new Set([0, 1, 2, 3, 4].map((s) => sig(results['classic-' + s]))).size, 5, 'five different motions (classic)');
    // fallAway is V2.2's topple: rotation.x tips to LIE with the classic spin roll (bot-anim's numbers)
    const fa = results['classic-0'];
    assert.ok(fa.minLie >= 0, 'fallAway rests on the floor');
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
        out.off = { name: off.name, ticks: off.ticks, embers: V23.bots._motion.embers - e0 };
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
    await programsNote(t);
    assert.deepEqual(errors, []);
});

test('turning Enhanced Animations off mid-windup and mid-death: no errors, poses reset, no programs; identity off resets codes 7-11; Sage and Omen bots carry their own windups and idle styles', { timeout: 300000 }, async (t) => {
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
