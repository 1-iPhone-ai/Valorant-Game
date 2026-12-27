'use strict';
// V2.3 (WP5): weapon animations (design 8; setting weaponAnims 'v23' | 'classic'). One boot. For every gun in GUN_ORDER
// and the knife: tactical and empty reloads that differ and are deterministic at ammo 1, exact rest (magRestY,
// slideRestZ, the sniper magazine's matrixAutoUpdate), the magazine out of the gun into the off hand and back, the
// support hand taken away and given back (WP4's V23.fp.offHand), the reload hand never faster than 0.08 m and 0.35 rad
// per 16 ms frame; magFX (rises, capped per tier after 20 reloads, round-robin; finishClip and cancelReload end the
// clip's pending drop; a reload cancelled past its drop clears the floor pool, one that runs out or is finished leaves
// its magazines their 6 s; a settled one uploads nothing; a dropped magazine has the shape of the one in the gun, High
// Detail's rounded one too); a cancelled reload never refills and switching is refused mid-reload; the draw stays
// 380 / 280 ms with a holster ghost a shot snaps away; inspects last 2400 ms, differ per class (and by agent at the
// flourish) and end on ADS, a cast and a shot; the sway holds
// while a V2.3 clip runs (not under 'classic'); the slide stays locked back after the last shot (Classic, Frenzy, Ghost,
// Bandit; not the Sheriff, not 'classic') until a refill; the spare magazine is the live one (its geometry and material)
// at its kit scale; ADS positions unchanged; 'classic' equals the V2.2 clips (the hooks with V23.vm absent) and shows
// none of V2.3's objects; V2.3 (EP-B, E10, review 2): with Agent Identity off the pistol's reload keeps GRIP (VMANIM's
// pistol hold is for WP4's grip pose only): the spare magazine where GRIP puts it, V2.2's flat hand's fingertips over its
// top edge (at most 20 mm past it; round 2's pistol hold left them 37 mm past it, a straight finger through the slide);
// no Math.random inside V23.vm; no first-use upload in play (the boot agent; an agent picked
// after boot, from its first reload on, V2.3 (gate): WP4 upload-draws every agent's first-person set outside combat, in
// the boot's warm-up; High Detail turned on after boot, once WP4's own first use of the new hands is out of the way);
// programs == watermark, 0 stalls.
// V2.3 (M2): every gun on its own, not one per slot: the rounds that stand in for a magazine (the Bucky's min(missing, 4)
// shells, the Outlaw's one or two, the Marshal's single round, the Sheriff's pairs and its cylinder swung out and back);
// magFX through 20 empty reloads on each gun that drops (its class's own mesh, Medium's cap of 4 never passed, a run-out
// reload keeping its drops; High's 8 on one gun of each other class); a reload cancelled past its drop on each gun
// (switching refused, no refill, the floor cleared, everything at rest) and the refill timers run out on the game's own
// clock for one gun of each slot; each gun's whole draw (380 / 280 ms) and a draw cut by a shot (the holster ghost
// snapped away; the knife's slash replaces its draw and ends the ghost too); each gun's whole inspect and inspects ended
// by ADS, a cast and a shot; each gun at full ADS exactly at its slot's ADS position; 'classic' equal to V2.2's clips for
// every gun's tactical and empty reloads, inspect and draw, Enhanced Animations off and on; the moving parts (the Bucky's
// pump, the Bandit's hammer, High Detail's charging handle and bolt) out with the hand and back exactly, also when their
// clip is cut short by a shot, ADS, a cast or a cancel; the Judge's own draw ending.
// V2.3 (M2, review 1): a draw replaced by a reload, an inspect or the knife's slash ends its holster ghost (each new clip
// started on the test's clock, so nothing else could end it); each draw's and inspect's moving parts measured by how far
// they come off their rest (the Bucky's pump, the Bandit's hammer, the Marshal's bolt, the Outlaw's barrels), every
// other part still; the Outlaw's spent shell leaves from its breech, the Sheriff's brass from the action's side.
// V2.3 (M2, review 2): a part counts as moved (state.parts) only while its offset is not zero: at set points of a gun's
// draw or inspect where its part track is at zero, nothing counts as moved, and at the track's peak all of the part's
// meshes do (the Bucky's pump 4, the Bandit's hammer 1, the Marshal's bolt 2, the Outlaw's barrels 4). The Bandit's
// hammer is cocked in the class's left-side pose (0.175-0.265), where it is on screen.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

// Steps the viewmodel animator by hand (synchronously): base placement, offsets, the gun pose, then V23.vm.step (the
// reload hand, drops, magFX, the ghost, the slide lock), as animate does
const VM = `
    window.__vm = (t0, t1, sample) => {
        for (let t = t0; t <= t1; t += 16) {
            applyWeaponBobbing(t, false);
            if (V23.vm) V23.vm.step(0.016, t);
            if (sample) sample(t, game.weapons[game.activeWeapon].model);
        }
    };
    window.__rest = () => {
        const L = vmAnim.last, B = enhancedAnim.on ? eaFP.breath : { py: 0, rx: 0 };
        return Math.abs(L.px) + Math.abs(L.py - B.py) + Math.abs(L.pz) + Math.abs(L.rx - B.rx) + Math.abs(L.ry) + Math.abs(L.rz);
    };
    window.__path = (keyOf) => {
        const out = [];
        return { out, sample: (t, m) => { const k = keyOf(t); if (k !== null) out.push([vmAnim.last.px, vmAnim.last.py, vmAnim.last.pz, vmAnim.last.rx, vmAnim.last.ry, vmAnim.last.rz].map((x) => +x.toFixed(4))); } };
    };
`;

test('weapon animations: every gun and the knife, reloads, magFX, draws, holster ghost, inspects, classic = V2.2', { timeout: 240000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'medium', initScript: () => {
        // headless pointer lock leaks renderer memory when play resumes many times
        Element.prototype.requestPointerLock = function () {};
        document.exitPointerLock = function () {};
    } });
    await page.addScriptTag({ content: VM });

    // no first-use upload in play (first, as the boot agent, before anything else is shown): the first live drops into magFX
    // (a magazine and brass), the spare magazine and the shells in the hand make no new GL buffer (gl.bufferData), because
    // the warm-up drew them all. The same guns and reloads run first under 'classic' (V2.2's own first uses, e.g. a gun kit's
    // parts the first time it is shown, happen there), then under 'v23', which must add none; idle frames are the floor.
    // Each reload is stretched (its clip made 1e8 ms long) and walked through by hand, a rendered frame at each of 3
    // points (0.25: the hand out and the drops at 0.2 (the Vandal's magazine) and 0.24 (the Outlaw's shell) on the floor,
    // the Bucky's first shell in the hand (0.16-0.28); 0.35: the Vandal's fresh magazine in the hand (0.35-0.645), the
    // Bucky's second shell (0.33-0.45) and the Outlaw's two (0.3-0.56); 0.5: the same again), so every V2.3 object of it
    // is drawn however slow the frames are; then it is ended as it would run out (finishClip). The rendered frames are
    // nearly all of this test's time (the stepped checks below take well under a second), so it renders no more than
    // it needs.
    const bufferData = () => evaluate(() => perfTelemetry.glBufferDataCalls);
    await evaluate(() => perfTelemetry.instrumentGL());
    const idle0 = await bufferData();
    await frames(6);
    const idle = (await bufferData()) - idle0;
    // a walked point's progress is taken in the clock of the frame that poses it (as in fp-identity's gate test): that
    // frame's time stamp can be older than a performance.now() read before it ran, which posed the point just short of p
    // (at 0.35 in an empty reload, before the spare magazine is out). The 1e-9 keeps the division from rounding under p
    await evaluate(() => {
        window.__pin = null;
        const vmEnd = vmAnim.end;
        vmAnim.end = function (model, time) {
            if (__pin !== null && this.clip && this.clip === window.__walk) { this.clip.start = time - (__pin + 1e-9) * this.clip.dur; window.__pin = null; }
            return vmEnd.apply(this, arguments);
        };
    });
    const walk = async (mode, list, PTS = [0.25, 0.35, 0.5]) => {
        const seen = { drops: 0, alive: 0, spare: false, shells: false, hand: false };
        const d0 = await evaluate(() => V23.vm.state.stats.drops);
        for (const [gun, ammo] of list) {
            await evaluate(([g, a, m]) => {
                game.userSettings.weaponAnims = m; game.userSettings.infiniteAmmo = false; window.updateEnemies = () => {};
                if (vmAnim.clip) vmAnim.finishClip(game.weapons[game.activeWeapon]);
                game.reloading = false; equipGun(g);
                if (vmAnim.clip) vmAnim.finishClip(game.weapons[game.activeWeapon]);
                const w = game.weapons[game.activeWeapon]; w.ammo = a; reload();
                const c = vmAnim.clip; c.dur = 1e8; window.__walk = c;
            }, [gun, ammo, mode]);
            // (what the last frame drew is read as the next point is set)
            const at = (p) => evaluate((p) => {
                const R = V23.vm.state.slots[game.activeWeapon];
                const st = { alive: V23.vm.state.alive, spare: !!(R && R.spare.visible), shells: !!(R && R.shells[0].visible), hand: V23.vm.state.handOn };
                if (p !== null) { __walk.start = performance.now() - p * 1e8; window.__pin = p; }
                return st;
            }, p);
            for (let i = 0; i <= PTS.length; i++) {
                const st = await at(i < PTS.length ? PTS[i] : null);
                if (i > 0) { seen.alive = Math.max(seen.alive, st.alive); seen.spare = seen.spare || st.spare; seen.shells = seen.shells || st.shells; seen.hand = seen.hand || st.hand; }
                if (i < PTS.length) await frames(1);
            }
            // the clip ends as it runs out, through finishClip (its refill timer may have fired already: the clip is the
            // animator's, not the reload's); the next rendered frame gives the hand back
            await evaluate(() => { if (vmAnim.clip === __walk) vmAnim.finishClip(game.weapons[game.activeWeapon]); game.reloading = false; });
        }
        seen.drops = (await evaluate(() => V23.vm.state.stats.drops)) - d0;
        seen.alive = Math.min(seen.alive, 1);   // (seen alive while drawn; how many at once depends on the frames' pace)
        return seen;
    };
    const UPLOAD_SET = [['vandal', 0], ['bucky', 3], ['outlaw', 0]];
    const uploads = {}, seen = {};
    // ('classic' needs one point per gun: V2.2's clip only tilts the gun, and its first uses are the guns' own parts)
    for (const mode of ['classic', 'v23']) {
        const b0 = await bufferData();
        seen[mode] = await walk(mode, UPLOAD_SET, mode === 'classic' ? [0.35] : undefined);
        uploads[mode] = (await bufferData()) - b0;
    }
    assert.deepEqual(seen.v23, { drops: 2, alive: 1, spare: true, shells: true, hand: true }, 'the walk drew the drops, the spare magazine, the shells and the hand');
    assert.deepEqual(seen.classic, { drops: 0, alive: 0, spare: false, shells: false, hand: false }, "'classic' draws none of them");
    assert.ok(uploads.v23 <= idle, `no new GL buffer for the drops, the spare magazine and the shells (v23 ${uploads.v23}, classic ${uploads.classic}, idle ${idle})`);
    // an agent picked after boot: its first V2.3 reload draws WP4's geometry of that agent for the first time. Before the
    // M1 gate that was 9 gl.bufferData calls here (its arm pair the first time the gun is raised into view with both hands
    // on it, p 0.05; the support-forearm half once the reload hand is out, p 0.1; its cast forearm with the magazine in the
    // hand, p 0.35; the other forearm half after the hand, p 0.9). V2.3 (gate): WP4 now upload-draws every agent's whole
    // first-person set outside combat (in the boot's warm-up), so this first reload adds no GL buffer either (fp-identity's
    // gate test covers the change itself, casts and every reload kind). After that, V2.3's reloads (a drop, the spare, the shells, the hand)
    // add nothing (the magFX meshes, spare magazines and shells are the same for every agent)
    const firstUsePts = [0.05, 0.1, 0.35, 0.9];
    const other = await evaluate(() => { const a = game.activeAgent === 'omen' ? 'sage' : 'omen'; agentSystem.selectAgent(a); return a; });
    await frames(2);
    let b1 = await bufferData();
    await walk('v23', [['vandal', 1]], firstUsePts);
    const wp4First = (await bufferData()) - b1;
    assert.ok(wp4First <= idle, `an agent picked after boot (${other}): its first reload uploads no first-person buffer (${wp4First}, idle ${idle}; 9 before the gate)`);
    b1 = await bufferData();
    seen.after = await walk('v23', [['vandal', 0], ['bucky', 3]]);
    uploads.afterAgent = (await bufferData()) - b1;
    assert.deepEqual(seen.after, { drops: 1, alive: 1, spare: true, shells: true, hand: true }, 'after the agent change: a drop, the spare, the shells, the hand');
    assert.ok(uploads.afterAgent <= idle, `an agent picked after boot (${other}): no new GL buffer from V2.3's reloads (${uploads.afterAgent}, idle ${idle})`);
    // High Detail on after boot: its rounded magazines go into the guns (characterDetail.gunSwaps, after magFX was built);
    // the magazine that drops keeps that shape (the class's mesh follows the live geometry) and its drop adds no GL buffer
    // (the geometry is the one the gun has drawn; the program is the same). High Detail's own first uses (its gun kits,
    // and WP4's hands at the new geometry: the same first use as an agent change) come first, in a tactical walked as above
    await evaluate(() => characterDetail.set(true));
    await frames(1);
    b1 = await bufferData();
    await walk('v23', [['vandal', 1]], firstUsePts);
    const hdFirst = (await bufferData()) - b1;
    b1 = await bufferData();
    seen.hd = await walk('v23', [['vandal', 0]], [0.25, 0.35]);
    uploads.highDetail = (await bufferData()) - b1;
    const hdGeo = await evaluate(() => {
        const R = V23.vm.state.slots.rifle, mesh = V23.vm.state.meshes.rifle, sw = characterDetail.gunSwaps.find((s) => s.mesh === R.mag);
        const on = { follows: mesh.geometry === R.mag.geometry, detailed: !!sw && mesh.geometry === sw.detailed };
        characterDetail.set(false);
        V23.vm.step(0.016, performance.now());
        return { on, off: { follows: mesh.geometry === R.mag.geometry, simple: !!sw && mesh.geometry === sw.simple } };
    });
    assert.deepEqual(hdGeo, { on: { follows: true, detailed: true }, off: { follows: true, simple: true } }, 'the dropped magazine has the shape of the one in the gun (High Detail on, then off)');
    assert.deepEqual(seen.hd, { drops: 1, alive: 1, spare: true, shells: false, hand: true }, 'High Detail: the walk drew the drop, the spare, the hand');
    assert.ok(uploads.highDetail <= idle, `High Detail: no new GL buffer for the rounded magazine's drop (${uploads.highDetail}, idle ${idle})`);
    console.log('V23WP5UPLOADS ' + JSON.stringify({ idle, classic: uploads.classic, v23: uploads.v23, agent: other, wp4FirstUse: wp4First, afterAgent: uploads.afterAgent, highDetailFirstUse: hdFirst, highDetail: uploads.highDetail }));

    const r = await evaluate(() => {
        window.updateEnemies = () => {};
        window.presentPlayerCamera = () => {};
        game.userSettings.infiniteAmmo = false;
        game.userSettings.weaponAnims = 'v23';
        game.userSettings.leftHanded = false;
        enhancedAnim.set(false);
        agentSystem.selectAgent('sage');
        const out = { guns: {}, errs: [] };
        // V2.3 (M2, review 1): a model (the holster ghost, the model whose support hand is away) reported by name, never
        // returned itself: Playwright would serialize it with its parents (the whole viewmodel scene), and a failed
        // deepEqual's diff of that ran the test process out of memory
        const tag = (m) => m ? 'model ' + (m.name || m.uuid) : null;
        const cc = characterController;
        cc.position.set(0, cc.standHeight, 22); cc.velocity.set(0, 0, 0); camera.position.copy(cc.position); camera.rotation.set(0, 0, 0, 'YXZ');
        // Math.random calls while a V23.vm function runs (there must be none)
        let inVm = 0, vmRandom = 0;
        const real = Math.random;
        Math.random = function () { if (inVm) vmRandom++; return real.call(Math); };
        for (const k of Object.keys(V23.vm)) {
            const f = V23.vm[k];
            if (typeof f !== 'function') continue;
            V23.vm[k] = function () { inVm++; try { return f.apply(this, arguments); } finally { inVm--; } };
        }
        let T = performance.now() + 10000;
        const take = (gun) => {
            if (gun === 'knife') switchWeapon('knife'); else { applyGunDef(gun); switchWeapon(GUN_DEFS[gun].slot); }
            __vm(T, T + 500); T += 516;   // the draw ends
            game.reloading = false;
        };
        const settle = () => { __vm(T, T + 1600); T += 1616; };
        const slotOf = (gun) => gun === 'knife' ? 'knife' : GUN_DEFS[gun].slot;
        // one reload, stepped through; its path (every 10%), the phases, the hand and the parts
        const reloadOnce = (gun, ammo, each) => {
            const slot = slotOf(gun), w = game.weapons[slot];
            w.ammo = ammo; game.reloading = false;
            const alive0 = V23.vm.state.alive, drops0 = V23.vm.state.stats.drops;
            reload();
            const c = vmAnim.clip;
            const res = { kind: c && c.kind, empty: c && c.empty, dur: c && c.dur, phases: '', hand: false, spare: false, off: false, magHid: false, handMax: 0, handAt: -1, turnMax: 0, turnAt: -1,
                shellsMax: 0, pushes: 0, magMoved: 0, part: 0 };
            c.start = T;
            const R = V23.vm.state.slots[slot];
            // V2.3 (M2): the rounds in the hand (how many at most, how many times they went in), how far the slot's magazine
            // part moved (the Sheriff's swings out as its cylinder), and the gun's moving part (the Bucky's pump; High
            // Detail's charging handle and bolt when it is on): its largest offset from rest
            const partId = { bucky: 'pump', operator: 'bolt', marshal: 'bolt', vandal: 'charge', judge: 'charge', ares: 'charge', odin: 'charge', outlaw: 'barrel' }[gun];
            const part = partId ? (V23.vm._parts(partId) || [])[0] : null;
            const partAt = part ? new THREE.Vector3(part.rest[0], part.rest[1], part.rest[2]) : null;
            // (the hand on the part: the Bucky's pump stroke, the Vandal's charging handle; their gap along the gun, in the
            // gun's own space, over the stroke)
            const withHand = ammo === 0 ? { bucky: [0.765, 0.845], vandal: [0.82, 0.88] }[gun] : null;
            const inv = new THREE.Matrix4(), hl = new THREE.Vector3();
            res.gap = withHand ? [Infinity, -Infinity, 0] : null;
            let shells0 = 0;
            const path = __path((t) => { const p = (t - T) / c.dur; return p > 0 && p < 1 && Math.round(p * 100) % 10 === 0 ? 1 : null; });
            let last = '', hp = null, hq = null;
            __vm(T, T + c.dur + 200, (t, m) => {
                path.sample(t, m);
                const ph = V23.vm.state.clip ? V23.vm.state.phase : '-';
                if (ph !== last) { res.phases += ph; last = ph; }
                if (V23.vm.state.handOn && castFX.group.visible) res.hand = true;
                // the reload hand's move and turn this frame (castFX.group in the viewmodel's space)
                const g = castFX.group;
                if (V23.vm.state.handOn && g.visible) {
                    if (hp) { const d = Math.hypot(g.position.x - hp[0], g.position.y - hp[1], g.position.z - hp[2]); if (d > res.handMax) { res.handMax = +d.toFixed(4); res.handAt = +((t - T) / c.dur).toFixed(3); } }
                    if (hq) { const a = g.quaternion.angleTo(hq); if (a > res.turnMax) { res.turnMax = +a.toFixed(4); res.turnAt = +((t - T) / c.dur).toFixed(3); } }
                    hp = [g.position.x, g.position.y, g.position.z];
                    hq = (hq || new THREE.Quaternion()).copy(g.quaternion);
                } else { hp = null; hq = null; }
                if (R && R.spare.visible) res.spare = true;
                if (V23.vm.state.offModel === w.model) res.off = true;
                if (each) each(t, R);   // V2.3 (EP-B, E10, review 2): a caller's own per-frame check
                if (R && R.mag && !R.mag.visible) res.magHid = true;
                const ns = R ? (R.shells[0].visible ? 1 : 0) + (R.shells[1].visible ? 1 : 0) : 0;
                if (ns < shells0) res.pushes++;
                shells0 = ns; res.shellsMax = Math.max(res.shellsMax, ns);
                if (R && R.mag && R.mag.visible && V23.vm.state.phase === 'G') res.magMoved = Math.max(res.magMoved, +R.mag.position.distanceTo(R.restP).toFixed(4));
                const pp = (t - T) / c.dur;
                if (withHand && part && pp >= withHand[0] && pp <= withHand[1] && V23.vm.state.handOn) {
                    hl.copy(castFX.group.position).applyMatrix4(inv.compose(m.position, m.quaternion, m.scale).invert());
                    const gz = hl.z - part.m.position.z;
                    res.gap[0] = Math.min(res.gap[0], gz); res.gap[1] = Math.max(res.gap[1], gz); res.gap[2]++;
                }
                if (part) res.part = Math.max(res.part, +Math.max(part.m.position.distanceTo(partAt), Math.abs(part.m.rotation.x - part.rest[3]), Math.abs(part.m.rotation.z - part.rest[5])).toFixed(4));
            });
            res.partRest = part ? (part.m.position.x === part.rest[0] && part.m.position.y === part.rest[1] && part.m.position.z === part.rest[2] && part.m.rotation.x === part.rest[3] && part.m.rotation.z === part.rest[5]) : null;
            T += c.dur + 216;
            game.reloading = false;
            settle();
            res.path = JSON.stringify(path.out);
            res.drops = V23.vm.state.stats.drops - drops0;
            res.alive = V23.vm.state.alive - alive0;
            res.rest = __rest();
            res.clipAfter = vmAnim.clip ? vmAnim.clip.kind : null;
            res.mag = R && R.mag ? R.mag.position.distanceTo(R.restP) + (R.mag.visible ? 0 : 1) + (R.mag.quaternion.angleTo(R.restQ)) + (R.mag.matrixAutoUpdate === R.mau ? 0 : 1) : 0;
            res.magRestY = w.magazine && w.magRestY !== undefined ? Math.abs(w.magazine.position.y - w.magRestY) : 0;
            res.slide = w.slide && w.slideRestZ !== undefined ? Math.abs(w.slide.position.z - w.slideRestZ) : 0;
            res.after = { off: tag(V23.vm.state.offModel), hand: castFX.group.visible, spare: R ? R.spare.visible : false };
            return res;
        };
        // ---- every gun: tactical twice (deterministic at ammo 1), empty, inspect, draw ----------------------------------
        for (const gun of GUN_ORDER.concat(['knife'])) {
            take(gun);
            const g = out.guns[gun] = {};
            if (gun !== 'knife') {
                g.tac = reloadOnce(gun, 1);
                g.tac2 = reloadOnce(gun, 1);
                g.empty = reloadOnce(gun, 0);
                // V2.3 (M2): the Bucky with 2 shells missing pushes 2 (min(missing, 4))
                if (gun === 'bucky') g.tac3 = reloadOnce(gun, 3);
                g.cls = GUN_DEFS[gun].cls;
            } else {
                // the knife's R: its 560 ms flourish under the reload lock
                const w = game.weapons.knife;
                game.reloading = false;
                reload();
                g.flourish = { kind: vmAnim.clip.kind, dur: vmAnim.clip.dur, locked: game.reloading };
                vmAnim.clip.start = T;
                const path = __path((t) => Math.round((t - T) / 56) % 1 === 0 && t - T < 560 ? 1 : null);
                __vm(T, T + 760, path.sample); T += 776;
                game.reloading = false;
                g.flourish.path = JSON.stringify(path.out);
                settle();
                g.flourish.rest = __rest();
                g.cls = 'knife';
            }
            // the inspect: 2400 ms, its path
            game.reloading = false;
            inspectWeapon();
            const c = vmAnim.clip;
            g.inspect = { kind: c.kind, dur: c.dur };
            c.start = T;
            const ip = __path((t) => { const p = (t - T) / 2400; return p > 0 && p < 1 && Math.round(p * 100) % 5 === 0 ? 1 : null; });
            __vm(T, T + 2600, ip.sample); T += 2616;
            settle();
            g.inspect.path = JSON.stringify(ip.out);
            g.inspect.rest = __rest();
            g.inspect.after = vmAnim.clip ? vmAnim.clip.kind : null;
        }
        // ---- determinism and the agent: Omen's flourish differs from Sage's; the same agent repeats exactly ---------------
        take('vandal');
        const inspectPath = () => {
            inspectWeapon();
            const c = vmAnim.clip; c.start = T;
            const ip = __path((t) => { const p = (t - T) / 2400; return p > 0.8 && p < 1 && Math.round(p * 100) % 2 === 0 ? 1 : null; });
            __vm(T, T + 2600, ip.sample); T += 2616; settle();
            return JSON.stringify(ip.out);
        };
        out.flourish = { sage: inspectPath(), sage2: inspectPath() };
        agentSystem.selectAgent('omen');
        out.flourish.omen = inspectPath();
        agentSystem.selectAgent('sage');
        // ---- inspects end on ADS, a cast and a shot ---------------------------------------------------------------------
        const ends = {};
        inspectWeapon(); vmAnim.clip.start = T; __vm(T, T + 300); T += 316;
        game.adsActive = true; __vm(T, T + 32); T += 48; ends.ads = vmAnim.clip ? vmAnim.clip.kind : null;
        game.adsActive = false; game.adsProgress = 0; settle();
        inspectWeapon(); vmAnim.clip.start = T; __vm(T, T + 300); T += 316;
        castFX.start('cast', 0x34d399, 'sage.q'); ends.cast = vmAnim.clip ? vmAnim.clip.kind : null;
        castFX.active = null; castFX.hide(); settle();
        inspectWeapon(); vmAnim.clip.start = T; __vm(T, T + 300); T += 316;
        const w0 = game.weapons.rifle; w0.ammo = 10; game.lastShot = 0; game.reloading = false;
        shoot(); ends.shot = vmAnim.clip ? vmAnim.clip.kind : null;
        settle();
        out.ends = ends;
        // ---- the sway holds while a V2.3 clip runs (a draw, an inspect); under 'classic' it sways as V2.2 does ----------
        // (V2.7.3: the mouse sway is V27's per-frame offset on top of any clip, and applyWeaponSway stands down for it. The
        // V2.2 turn and V2.3's hold are still there for a page without V27's, so they are also read with it set aside: with
        // it in place applyWeaponSway returns before the hold, and a still gun under 'v23' says nothing about the hold)
        const v27fp = typeof V27 !== 'undefined' && V27.animation && V27.animation.fp;
        const aside = (read) => {
            V27.animation.fp = null;
            try { return read(); } finally { V27.animation.fp = v27fp; }
        };
        const offsetSway = () => {
            const keep = [camera.rotation.x, camera.rotation.y], now = performance.now();
            let o;
            v27fp.swayX = v27fp.swayY = v27fp.swayRoll = v27fp.swayInertiaZ = 0; v27fp.camInit = false;
            for (let i = 0; i < 11; i++) {
                o = { px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0 };
                v27fp.applyViewmodelPolish(null, o, now, 1 / 60, 1);
                camera.rotation.y += 0.2; camera.rotation.x += 0.1;
            }
            camera.rotation.x = keep[0]; camera.rotation.y = keep[1]; v27fp.camInit = false;
            v27fp.swayX = v27fp.swayY = v27fp.swayRoll = v27fp.swayInertiaZ = 0;
            return [+o.rx.toFixed(4), +o.ry.toFixed(4)];
        };
        // the gun itself: the view turned between two of the animator's steps (the clip posed at one point both times),
        // less the same two steps with the view still
        const gunSway = () => {
            const m = game.weapons.rifle.model, c = vmAnim.clip, p = (T - c.start) / c.dur;
            const keep = [camera.rotation.x, camera.rotation.y];
            const reset = () => { v27fp.swayX = v27fp.swayY = v27fp.swayRoll = v27fp.swayInertiaZ = 0; v27fp.camInit = false; };
            const run = (turn) => {
                const step = () => { c.start = T - p * c.dur; applyWeaponBobbing(T, false); T += 50; };
                reset(); step();
                camera.rotation.y += 0.2 * turn; camera.rotation.x += 0.1 * turn;
                step();
                camera.rotation.x = keep[0]; camera.rotation.y = keep[1];
                return [m.rotation.x, m.rotation.y, m.rotation.z];
            };
            const still = run(0), turned = run(1);
            reset();
            return turned.map((v, i) => +(v - still[i]).toFixed(4));
        };
        const sway = {};
        const offsets = {};
        const held = {};
        const gun = {};
        for (const mode of ['classic', 'v23']) {
            game.userSettings.weaponAnims = mode;
            const m = game.weapons.rifle.model;
            const sw = () => {
                const x0 = m.rotation.x, z0 = m.rotation.z;
                for (let i = 0; i < 10; i++) applyWeaponSway(4000, 4000);
                const d = [+(m.rotation.x - x0).toFixed(6), +(m.rotation.z - z0).toFixed(6), vmAnim.clip ? vmAnim.clip.kind : null];
                m.rotation.x = x0; m.rotation.z = z0;   // the classic sway's turn taken back (nothing else would)
                return d;
            };
            take('classic');
            applyGunDef('vandal'); switchWeapon('rifle'); vmAnim.clip.start = T; __vm(T, T + 100); T += 116;
            if (v27fp) offsets[mode] = offsetSway();
            const r = { draw: sw() }, h = {}, g = {};
            if (v27fp) { h.draw = aside(sw); g.draw = gunSway(); }
            settle();
            game.reloading = false; inspectWeapon(); vmAnim.clip.start = T; __vm(T, T + 300); T += 316;
            r.inspect = sw();
            if (v27fp) { h.inspect = aside(sw); g.inspect = gunSway(); }
            __vm(T, T + 2400); T += 2416; settle();
            sway[mode] = r; held[mode] = h; gun[mode] = g;
        }
        game.userSettings.weaponAnims = 'v23';
        out.sway = sway;
        out.offsets = v27fp ? offsets : null;
        out.held = v27fp ? held : null;
        out.gun = v27fp ? gun : null;
        // ---- the slide locked back after the last shot, until a refill (shoot reloads on the next pull, not this one) ---
        const lock = {};
        for (const mode of ['v23', 'classic']) {
            game.userSettings.weaponAnims = mode;
            for (const gun of ['classic', 'frenzy', 'ghost', 'bandit', 'sheriff']) {
                take(gun);
                const w = game.weapons.pistol;
                w.ammo = 1; game.lastShot = 0; game.reloading = false;
                shoot();
                const ammo = w.ammo;
                __vm(T, T + 200); T += 216;
                const locked = V23.vm.state.locked, reloading = game.reloading;
                w.ammo = w.maxAmmo;   // a refill
                __vm(T, T + 200); T += 216;
                lock[mode + '.' + gun] = [ammo, reloading, locked, V23.vm.state.locked];
                settle();
            }
        }
        game.userSettings.weaponAnims = 'v23';
        out.lock = lock;
        // ---- the spare magazine is the live one: its geometry and material, at its kit scale ----------------------------
        // (another geometry and material put in the magazine's place for the check, both already drawn; nothing is
        // rendered here, and both go back)
        const spare = {};
        for (const gun of ['spectre', 'odin', 'vandal']) {
            take(gun);
            const w = game.weapons.rifle, R = V23.vm.state.slots.rifle, mag = R.mag, g0 = mag.geometry, m0 = mag.material;
            const otherMat = w.model.children.find((c) => c.isMesh && c !== mag && !c.userData.isHands && c.material && c.material !== m0).material;
            mag.geometry = V23.vm.state.slots.pistol.mag.geometry; mag.material = otherMat;
            w.ammo = 1; game.reloading = false; reload(); vmAnim.clip.start = T;
            __vm(T, T + 0.3 * vmAnim.clip.dur); T += 0.3 * w.reloadTime * 1000 + 16;
            const sp = R.spare;
            spare[gun] = { visible: sp.visible, geometry: sp.geometry === mag.geometry, material: sp.material === mag.material,
                scale: Math.max(Math.abs(sp.scale.x - mag.scale.x / 1.3), Math.abs(sp.scale.y - mag.scale.y / 1.3), Math.abs(sp.scale.z - mag.scale.z / 1.3)),
                kit: [mag.scale.x, mag.scale.y, mag.scale.z] };
            cancelReload(); game.reloading = false;
            mag.geometry = g0; mag.material = m0;
            settle();
        }
        out.spare = spare;
        // ---- the draw: 380 / 280 ms, the holster ghost, a shot snaps it ---------------------------------------------------
        const draw = {};
        take('vandal');
        switchWeapon('pistol');
        draw.pistol = vmAnim.clip.dur;
        const ghostModel = V23.vm.state.ghost;
        draw.ghost = ghostModel === game.weapons.rifle.model && ghostModel.visible;
        const y0 = ghostModel ? ghostModel.position.y : 0;
        vmAnim.clip.start = T; V23.vm._ghost.start = T;
        __vm(T, T + 0.2 * 380); T += 0.2 * 380 + 16;
        draw.sinking = ghostModel ? y0 - ghostModel.position.y : 0;
        draw.stillGhost = V23.vm.state.ghost === ghostModel && ghostModel.visible;
        __vm(T, T + 300); T += 316;
        draw.ghostAfter = { ghost: tag(V23.vm.state.ghost), visible: game.weapons.rifle.model.visible };
        settle();
        switchWeapon('rifle');
        const g2 = V23.vm.state.ghost;
        vmAnim.clip.start = T; V23.vm._ghost.start = T;
        __vm(T, T + 40); T += 56;
        const wr = game.weapons.rifle; wr.ammo = 10; game.lastShot = 0; game.reloading = false;
        shoot();
        draw.snapped = { ghost: tag(V23.vm.state.ghost), visible: g2 ? g2.visible : null, was: g2 === game.weapons.pistol.model };
        draw.rifle = vmAnim.clip ? vmAnim.clip.dur : 380;
        settle();
        switchWeapon('knife'); draw.knife = vmAnim.clip.dur; settle();
        // a draw ended early (finishClip) puts the ghost away at once
        switchWeapon('rifle');
        const g3 = V23.vm.state.ghost;
        vmAnim.finishClip(game.weapons.rifle);
        draw.finished = { ghost: tag(V23.vm.state.ghost), visible: g3 ? g3.visible : null, was: g3 === game.weapons.knife.model };
        settle();
        // draws per class: each its own shape
        const drawPath = (gun) => {
            take(gun === 'knife' ? 'vandal' : (GUN_DEFS[gun].slot === 'rifle' ? 'classic' : 'vandal'));
            if (gun === 'knife') switchWeapon('knife'); else { applyGunDef(gun); switchWeapon(GUN_DEFS[gun].slot); }
            const c = vmAnim.clip; c.start = T;
            const dp = __path((t) => (t - T) < c.dur ? 1 : null);
            __vm(T, T + c.dur + 100, dp.sample); T += c.dur + 116; settle();
            return { path: JSON.stringify(dp.out), rest: __rest() };
        };
        draw.byClass = {};
        for (const [cls, gun] of [['rifle', 'vandal'], ['smg', 'spectre'], ['shotgun', 'bucky'], ['pistol', 'classic'], ['sniper', 'operator'], ['heavy', 'odin'], ['knife', 'knife']]) draw.byClass[cls] = drawPath(gun);
        out.draw = draw;
        // ---- a cancelled reload never refills; switching is refused during a reload; reset ends the clip's drop; a reload
        // cancelled past its drop clears the floor (cancelReload), one that runs out or is finished leaves it (finishClip) --
        take('vandal');
        const wv = game.weapons.rifle;
        wv.ammo = 0; game.reloading = false;
        const drops0 = V23.vm.state.stats.drops;
        reload();
        vmAnim.clip.start = T;
        __vm(T, T + 0.1 * 2200); T += 0.1 * 2200 + 16;
        // V2.7.1 on, switching to another weapon interrupts the reload (the same slot keeps it); before, it was refused
        out.interrupts = typeof V27 !== 'undefined' && !!V27.animation;
        if (out.interrupts) { switchWeapon('rifle'); out.sameSlot = game.reloading; }
        switchWeapon('pistol');
        out.cancel = { refused: game.activeWeapon === 'rifle', reloading: game.reloading };
        cancelReload();
        __vm(T, T + 2400); T += 2416;
        if (out.interrupts) { switchWeapon('rifle'); settle(); }
        out.cancel.dropped = V23.vm.state.stats.drops - drops0;
        out.cancel.ammo = wv.ammo;
        out.cancel.mag = wv.magazine.visible && Math.abs(wv.magazine.position.y - wv.magRestY) < 1e-9;
        out.cancel.off = tag(V23.vm.state.offModel);
        out.cancel.hand = castFX.group.visible;
        // cancelled past its drop (0.3: the old magazine on the floor, the fresh one in the hand): the floor pool cleared
        // (with whatever earlier reloads left there), the magazine back in the gun at rest, no refill
        const meshR = V23.vm.state.meshes.rifle;
        wv.ammo = 0; game.reloading = false; reload(); vmAnim.clip.start = T;
        __vm(T, T + 0.3 * vmAnim.clip.dur); T += 0.3 * wv.reloadTime * 1000 + 16;
        const cleared0 = V23.vm.state.stats.cleared;
        out.cancelPast = { alive: V23.vm.state.alive, drawn: meshR.count, magHidden: !wv.magazine.visible };
        cancelReload();
        out.cancelPast.after = { alive: V23.vm.state.alive, cleared: V23.vm.state.stats.cleared - cleared0, ammo: wv.ammo, reloading: game.reloading,
            mag: wv.magazine.visible && Math.abs(wv.magazine.position.y - wv.magRestY) < 1e-9 };
        __vm(T, T + 32); T += 48;
        out.cancelPast.after.drawn = [meshR.count, meshR.visible];
        // one that runs out keeps its magazine on the floor (finishClip at its end)
        wv.ammo = 0; game.reloading = false; reload(); vmAnim.clip.start = T;
        __vm(T, T + vmAnim.clip.dur + 100); T += wv.reloadTime * 1000 + 116; game.reloading = false;
        out.runOut = { alive: V23.vm.state.alive, clip: vmAnim.clip ? vmAnim.clip.kind : null };
        // finishClip mid-swap: the parts back, the hand released, the floor kept
        wv.ammo = 1; game.reloading = false; reload(); vmAnim.clip.start = T;
        __vm(T, T + 0.35 * 2200); T += 0.35 * 2200 + 16;
        out.midSwap = { spare: V23.vm.state.slots.rifle.spare.visible, magHidden: !wv.magazine.visible, off: V23.vm.state.offModel === wv.model };
        vmAnim.finishClip(wv);
        __vm(T, T + 32); T += 48;
        out.midSwap.after = { spare: V23.vm.state.slots.rifle.spare.visible, mag: wv.magazine.visible && Math.abs(wv.magazine.position.y - wv.magRestY) < 1e-9, off: tag(V23.vm.state.offModel), hand: castFX.group.visible, alive: V23.vm.state.alive };
        game.reloading = false;
        settle();
        // ---- magFX: 20 empty reloads (each stepped past its drop, then run out: the rest of its clip skipped), capped per
        // tier --------------------------------------------------------------------------------------------------------------
        const burst = (n) => {
            let maxAlive = 0;
            const sample = () => { maxAlive = Math.max(maxAlive, V23.vm.state.alive); };
            for (let i = 0; i < n; i++) {
                wv.ammo = 0; game.reloading = false; reload(); vmAnim.clip.start = T;
                __vm(T, T + 0.26 * 2200, sample); T += 0.26 * 2200 + 16;
                vmAnim.clip.start = T - vmAnim.clip.dur;   // it runs out on the next step (finishClip)
                __vm(T, T, sample); T += 16;
                game.reloading = false;
            }
            return maxAlive;
        };
        const mf = {};
        mf.medium = { cap: V23.vm.state.cap, max: burst(20), reused: V23.vm.state.stats.reused };
        adaptiveSettings.currentQuality = 'high';
        mf.high = { cap: V23.vm.state.cap, max: burst(20) };
        adaptiveSettings.currentQuality = 'low';
        __vm(T, T + 32); T += 48;
        mf.low = { cap: V23.vm.state.cap, aliveAfterSwitch: V23.vm.state.alive, max: burst(3) };
        adaptiveSettings.currentQuality = 'medium';
        __vm(T, T + 7000); T += 7016;
        mf.expired = V23.vm.state.alive;
        const meshes = V23.vm.state.meshes;
        mf.meshes = Object.keys(meshes).map((k) => ({ cls: k, instanced: meshes[k].isInstancedMesh, color: meshes[k].instanceColor, visible: meshes[k].visible, count: meshes[k].count, mapped: !!meshes[k].material.map, toneMapped: meshes[k].material.toneMapped }));
        // one drop, then it lands on the floor and settles flat
        wv.ammo = 0; game.reloading = false; reload(); vmAnim.clip.start = T;
        __vm(T, T + 2400); T += 2416; game.reloading = false;
        __vm(T, T + 2000); T += 2016;
        const floor = Math.max(0, cc.position.y - (cc.height || 1.7));
        const rifleMesh = meshes.rifle, M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), Sc = new THREE.Vector3();
        if (rifleMesh.count) { rifleMesh.getMatrixAt(0, M); M.decompose(P, Q, Sc); }
        mf.landed = { count: rifleMesh.count, y: P.y - floor, visible: rifleMesh.visible };
        // a settled magazine uploads nothing (about 4 s old here); its last half second fades (uploads), then it is gone
        const v0 = rifleMesh.instanceMatrix.version;
        __vm(T, T + 500); T += 516;
        mf.uploads = { settled: rifleMesh.instanceMatrix.version - v0 };
        __vm(T, T + 1600); T += 1616;
        mf.uploads.fading = rifleMesh.instanceMatrix.version - v0 - mf.uploads.settled;
        mf.uploads.count = rifleMesh.count;
        out.magfx = mf;
        // ---- ADS positions unchanged after V2.3 clips -----------------------------------------------------------------
        const ads = {};
        for (const slot of ['rifle', 'sniper', 'pistol']) {
            const w = game.weapons[slot];
            ads[slot] = { hip: JSON.stringify(w.hipPos), ads: JSON.stringify(w.adsPos) };
        }
        out.ads = ads;
        // ---- left-handed, Enhanced Animations ------------------------------------------------------------------------
        take('vandal');
        out.ea = { off: reloadOnce('vandal', 1) };
        enhancedAnim.set(true);
        out.ea.on = reloadOnce('vandal', 1);
        out.ea.onEmpty = reloadOnce('vandal', 0);
        enhancedAnim.set(false);
        game.userSettings.leftHanded = true;
        take('vandal');
        let mirrored = false, side = null, lhp = null, lMax = 0, lhq = null, lTurn = 0;
        const wl = game.weapons.rifle;
        wl.ammo = 1; game.reloading = false; reload(); vmAnim.clip.start = T;
        const lSample = () => {
            const g = castFX.group;
            if (g.visible && g.scale.x < 0) mirrored = true;
            const e = V23.fp.state.models.find((m) => m.slot === 'rifle');
            if (e && e.offSide) side = e.offSide;
            if (V23.vm.state.handOn && g.visible) {
                if (lhp) { lMax = Math.max(lMax, g.position.distanceTo(lhp)); lTurn = Math.max(lTurn, g.quaternion.angleTo(lhq)); }
                lhp = g.position.clone(); lhq = g.quaternion.clone();
            } else { lhp = null; lhq = null; }
        };
        __vm(T, T + 0.3 * 2200, lSample);
        T += 0.3 * 2200 + 16;
        __vm(T, T + 2200, lSample); T += 2216; game.reloading = false; settle();
        out.lefty = { mirrored, side, rest: __rest(), handMax: lMax, turnMax: lTurn };
        game.userSettings.leftHanded = false;
        take('vandal');
        // ---- Agent Identity off: the same V2.3 reload with V2.2's hands and cast hand (the off-hand API works either way) -----
        game.userSettings.agentIdentity = 'off';
        V23.core.applySettings(game.userSettings, 'agentIdentity');
        out.identityOff = { tac: reloadOnce('vandal', 1), empty: reloadOnce('vandal', 0), mat: castFX.hand.material.color.getHexString() };
        // V2.3 (EP-B, E10, review 2): the pistol's reloads with identity off: every frame the hand holds the spare magazine,
        // VMANIM's hold weight (0: GRIP), the spare's place against GRIP's (castFX.group space, before its 1.3 scale), and
        // V2.2's flat hand's top (its fingertips: the hand geometry's box) over the magazine's top face
        take('classic');
        const G = V23.vm._tables.GRIP, offPistol = { frames: 0, hold: 0, err: 0, above: [] };
        const pistolEach = (t, R) => {
            if (!(R && R.spare.visible && V23.vm.state.handOn && castFX.group.visible)) return;
            offPistol.frames++;
            offPistol.hold = Math.max(offPistol.hold, V23.vm.state.hold);
            const sc = R.mag.scale, dx = R.w * sc.x, dy = R.h * sc.y, dz = R.d * sc.z, A = G.A, B = G.B;
            const want = new THREE.Vector3(A[0][0] * dx + A[0][1] * dy + A[0][2] * dz + B[0], A[1][0] * dx + A[1][1] * dy + A[1][2] * dz + B[1], A[2][0] * dx + A[2][1] * dy + A[2][2] * dz + B[2]).multiplyScalar(1 / 1.3);
            offPistol.err = Math.max(offPistol.err, want.distanceTo(R.spare.position));
            const hg = castFX.hand.geometry, mg = R.spare.geometry;
            if (!hg.boundingBox) hg.computeBoundingBox();
            if (!mg.boundingBox) mg.computeBoundingBox();
            const mb = mg.boundingBox.clone().applyMatrix4(new THREE.Matrix4().compose(R.spare.position, R.spare.quaternion, R.spare.scale));
            const hb = hg.boundingBox.clone().applyMatrix4(new THREE.Matrix4().compose(castFX.hand.position, castFX.hand.quaternion, castFX.hand.scale));
            offPistol.above.push(+(hb.max.y - mb.max.y).toFixed(4));
        };
        out.identityOff.pistolTac = reloadOnce('classic', 1, pistolEach);
        out.identityOff.pistolEmpty = reloadOnce('classic', 0, pistolEach);
        out.identityOff.pistol = { frames: offPistol.frames, hold: offPistol.hold, err: offPistol.err, aboveMin: Math.min(...offPistol.above), aboveMax: Math.max(...offPistol.above), v22Hand: castFX.hand.geometry === V23.fp.state.v22.hand };
        take('vandal');
        game.userSettings.agentIdentity = 'on';
        V23.core.applySettings(game.userSettings, 'agentIdentity');
        take('vandal');
        // ---- 'classic' equals V2.2's clips: the same steps with V23.vm absent (every hook short-circuits) ---------------
        // both runs start at the same time on the synthetic clock (Enhanced Animations' breathing reads the absolute time)
        const TC = T + 1e6;
        const VMS = V23.vm.state;
        // V2.3's objects shown on a frame of a 'classic' run (the spare magazines, the shells in the hand, the magFX meshes,
        // the reload hand, the holster ghost): there must be none
        const extras = () => {
            let n = castFX.group.visible ? 1 : 0;
            for (const R of Object.values(VMS.slots)) n += (R.spare.visible ? 1 : 0) + (R.shells[0].visible ? 1 : 0) + (R.shells[1].visible ? 1 : 0);
            for (const m of Object.values(VMS.meshes)) n += m.visible ? 1 : 0;
            return n + (VMS.ghost ? 1 : 0);
        };
        const classicRun = () => {
            const res = {};
            let shown = 0;
            T = TC; vmAnim.lastT = TC - 16; eaFP.lastT = TC - 16;
            eaFP.reset(); eaFP.bobPh = 0; vmAnim.sprint = 0; vmAnim.wasGrounded = true;
            for (const k of Object.keys(vmAnim.sp)) vmAnim.sp[k] = 0;
            for (const [gun, ammo] of [['vandal', 1], ['classic', 1], ['operator', 1], ['bucky', 3], ['odin', 0]]) {
                take(gun);
                const w = game.weapons[GUN_DEFS[gun].slot];
                w.ammo = ammo; game.reloading = false; reload();
                const c = vmAnim.clip; c.start = T;
                const p = __path(() => 1);
                __vm(T, T + c.dur + 100, (t, m) => { p.sample(t, m); p.out.push([w.magazine ? +w.magazine.position.y.toFixed(5) : 0, w.magazine ? w.magazine.visible : 0, w.slide ? +w.slide.position.z.toFixed(5) : 0]); shown += extras(); });
                T += c.dur + 116; game.reloading = false;
                res[gun] = JSON.stringify(p.out);
            }
            take('vandal');
            const both = (s) => (t, m) => { s(t, m); shown += extras(); };
            inspectWeapon(); vmAnim.clip.start = T;
            const ip = __path(() => 1); __vm(T, T + 2500, both(ip.sample)); T += 2516;
            res.inspect = JSON.stringify(ip.out);
            switchWeapon('knife'); vmAnim.clip.start = T;
            const kp = __path(() => 1); __vm(T, T + 300, both(kp.sample)); T += 316;
            res.draw = JSON.stringify(kp.out);
            game.reloading = false; reload(); vmAnim.clip.start = T;
            const fp = __path(() => 1); __vm(T, T + 600, both(fp.sample)); T += 616;
            res.knife = JSON.stringify(fp.out);
            game.reloading = false;
            settle();
            // V2.3 (M2): every gun in GUN_ORDER: its tactical (ammo 1) and empty reloads (the magazine and slide sampled with
            // the gun), its inspect, its draw from another slot; then the knife's inspect
            for (const gun of GUN_ORDER) {
                const slot = GUN_DEFS[gun].slot;
                take(gun);
                const w = game.weapons[slot];
                for (const ammo of [1, 0]) {
                    w.ammo = ammo; game.reloading = false; reload();
                    const c = vmAnim.clip; c.start = T;
                    const p = __path(() => 1);
                    __vm(T, T + c.dur + 100, (t, m) => { p.sample(t, m); p.out.push([w.magazine ? +w.magazine.position.y.toFixed(5) : 0, w.magazine ? w.magazine.visible : 0, w.slide ? +w.slide.position.z.toFixed(5) : 0]); shown += extras(); });
                    T += c.dur + 116; game.reloading = false;
                    res[gun + (ammo ? '.tac' : '.empty')] = JSON.stringify(p.out);
                }
                inspectWeapon(); vmAnim.clip.start = T;
                const gp = __path(() => 1); __vm(T, T + 2500, both(gp.sample)); T += 2516;
                res[gun + '.inspect'] = JSON.stringify(gp.out);
                switchWeapon(slot === 'rifle' ? 'pistol' : 'rifle'); __vm(T, T + 500); T += 516;
                switchWeapon(slot); vmAnim.clip.start = T;
                const dp = __path(() => 1); __vm(T, T + 500, both(dp.sample)); T += 516;
                res[gun + '.draw'] = JSON.stringify(dp.out);
            }
            switchWeapon('knife'); __vm(T, T + 400); T += 416;
            inspectWeapon(); vmAnim.clip.start = T;
            const kq = __path(() => 1); __vm(T, T + 2500, both(kq.sample)); T += 2516;
            res['knife.inspect'] = JSON.stringify(kq.out);
            game.reloading = false;
            settle();
            return [res, shown];
        };
        game.userSettings.weaponAnims = 'classic';
        for (const ea of [false, true]) {
            enhancedAnim.set(ea);
            const [a, shownA] = classicRun();
            const keep = V23.vm;
            V23.vm = undefined;
            const [b, shownB] = classicRun();
            V23.vm = keep;
            out['classicShown' + (ea ? 'EA' : '')] = [shownA, shownB];
            out['classic' + (ea ? 'EA' : '')] = Object.keys(a).map((k) => {
                if (a[k] === b[k]) return [k, true, a[k].length];
                const A = JSON.parse(a[k]), B = JSON.parse(b[k]);
                let i = 0; while (i < Math.max(A.length, B.length) && JSON.stringify(A[i]) === JSON.stringify(B[i])) i++;
                return [k, false, 'frame ' + i + ' of ' + A.length + '/' + B.length + ': ' + JSON.stringify(A[i]) + ' vs ' + JSON.stringify(B[i])];
            });
        }
        enhancedAnim.set(false);
        game.userSettings.weaponAnims = 'v23';
        out.vmRandom = vmRandom;
        Math.random = real;
        return out;
    });

    // a cancelled reload never refills, on the game's own timers (the refill timer runs out with the reload cancelled)
    // V2.3 (M2): one gun of each slot (the Operator, the Bandit, then the Vandal), each cancelled at once; every refill timer
    // runs out while they wait
    const until = await evaluate(() => {
        let end = 0;
        for (const gun of ['operator', 'bandit', 'vandal']) {
            const slot = GUN_DEFS[gun].slot;
            applyGunDef(gun); switchWeapon(slot); if (vmAnim.clip) vmAnim.finishClip(game.weapons[slot]);
            game.reloading = false;
            const w = game.weapons[slot]; w.ammo = 0;
            reload();
            cancelReload();
            end = Math.max(end, performance.now() + w.reloadTime * 1000 + 400);
        }
        return end;
    });
    await page.waitForFunction((t) => performance.now() > t, until, { timeout: 120000, polling: 100 });
    assert.deepEqual(await evaluate(() => [game.weapons.rifle.ammo, game.reloading]), [0, false], 'the cancelled reload never refilled');
    assert.deepEqual(await evaluate(() => [game.weapons.sniper.ammo, game.weapons.pistol.ammo]), [0, 0], 'V2.3 (M2): nor the sniper\'s or the pistol\'s');

    // ---- every gun and the knife --------------------------------------------------------------------------------------
    const drop = { rifle: 'rifle', smg: 'rifle', heavy: 'rifle', pistol: 'pistol', sniper: 'sniper' };
    const status = [];
    for (const [gun, g] of Object.entries(r.guns)) {
        if (gun === 'knife') {
            assert.equal(g.flourish.kind, 'inspect'); assert.equal(g.flourish.dur, 560, 'the knife flourish keeps its 560 ms'); assert.ok(g.flourish.locked, 'under the reload lock');
            assert.ok(g.flourish.rest < 1e-6, `knife: back at rest (${g.flourish.rest})`);
        } else {
            for (const k of ['tac', 'tac2', 'empty']) {
                const x = g[k];
                assert.equal(x.kind, 'reload', `${gun} ${k}`);
                assert.equal(x.clipAfter, null, `${gun} ${k}: the reload ends`);
                assert.ok(x.rest < 1e-6, `${gun} ${k}: back exactly at rest (${x.rest})`);
                assert.ok(x.mag < 1e-9 && x.magRestY < 1e-9 && x.slide < 1e-9, `${gun} ${k}: magazine (${x.mag}, ${x.magRestY}) and slide (${x.slide}) back at rest`);
                assert.deepEqual([x.after.off, x.after.hand, x.after.spare], [null, false, false], `${gun} ${k}: the support hand back, the reload hand gone`);
                assert.ok(x.hand && x.off, `${gun} ${k}: the off hand does the reload (castFX up: ${x.hand}, the gun's support hand away: ${x.off})`);
                assert.ok(x.handMax < 0.08, `${gun} ${k}: the reload hand moves at most 0.08 per 16 ms frame (${x.handMax} at p ${x.handAt})`);
                assert.ok(x.turnMax < 0.35, `${gun} ${k}: the reload hand turns at most 0.35 rad per 16 ms frame (${x.turnMax} at p ${x.turnAt})`);
            }
            assert.equal(g.tac.empty, false, `${gun}: ammo 1 is tactical`);
            assert.equal(g.empty.empty, true, `${gun}: ammo 0 is empty`);
            assert.equal(g.tac.path, g.tac2.path, `${gun}: the tactical path is deterministic at ammo 1`);
            assert.notEqual(g.tac.path, g.empty.path, `${gun}: tactical and empty differ`);
            const kind = { bucky: 'shell', outlaw: 'break', marshal: 'bolt1', sheriff: 'side' }[gun] || 'mag';
            if (kind === 'mag') {
                assert.equal(g.tac.phases, 'GHG-', `${gun}: tactical: the magazine leaves into the hand and returns (${g.tac.phases})`);
                assert.equal(g.empty.phases, 'GNHG-', `${gun}: empty: the magazine drops, a fresh one comes up in the hand (${g.empty.phases})`);
                assert.ok(g.tac.spare && g.tac.magHid && g.empty.spare, `${gun}: the spare magazine shows in the hand`);
                assert.equal(g.tac.drops, 0, `${gun}: a tactical reload drops nothing`);
                assert.equal(g.empty.drops, 1, `${gun}: an empty reload drops its magazine into magFX`);
                assert.equal(g.empty.alive, 1, `${gun}: magFX count rises`);
            }
            // (reload() ejects V2.2's casing at 0.78 for every sniper-slot gun: with it, one spent shell after one barrel, two
            // after both)
            if (gun === 'outlaw') assert.deepEqual([g.tac.drops, g.empty.drops], [0, 1], 'Outlaw: the break drops the spent shells but V2.2\'s own');
            if (gun === 'sheriff') assert.deepEqual([g.tac.drops, g.empty.drops], [0, 2], 'Sheriff: the brass falls out on an empty reload');
            // V2.3 (M2): what stands in for the magazine where there is no swap: the rounds go in by hand, so many at a time
            // ([most in the hand at once, how many times they went in])
            if (gun === 'bucky') {
                assert.deepEqual([g.tac.shellsMax, g.tac.pushes, g.tac3.pushes, g.empty.pushes], [1, 4, 2, 4], 'Bucky: min(missing, 4) shells pushed one at a time (ammo 1, 3, 0)');
                assert.notEqual(g.tac.path, g.tac3.path, 'Bucky: 2 pushes are not 4');
            }
            if (gun === 'outlaw') assert.deepEqual([g.tac.shellsMax, g.tac.pushes, g.empty.shellsMax, g.empty.pushes], [1, 1, 2, 1], 'Outlaw: one shell after one barrel, two after both');
            if (gun === 'marshal') assert.deepEqual([g.tac.shellsMax, g.tac.pushes, g.empty.shellsMax, g.empty.pushes], [1, 1, 1, 1], 'Marshal: a single round');
            if (gun === 'sheriff') {
                assert.deepEqual([g.tac.shellsMax, g.tac.pushes, g.empty.shellsMax, g.empty.pushes], [2, 1, 2, 1], 'Sheriff: two rounds at a time from the side');
                assert.ok(g.tac.magMoved > 0.03 && g.empty.magMoved > 0.03, `Sheriff: its cylinder (the magazine part) swings out and back (${g.tac.magMoved}, ${g.empty.magMoved})`);
            }
            if (kind === 'mag') assert.deepEqual([g.tac.shellsMax, g.empty.shellsMax], [0, 0], `${gun}: no loose rounds in the hand`);
            // V2.3 (M2): the moving parts (the Bucky's pump; High Detail's charging handle and bolt, built earlier in this
            // test): out with the hand and back exactly
            if (g.tac.partRest !== null) for (const k of ['tac', 'tac2', 'empty']) assert.equal(g[k].partRest, true, `${gun} ${k}: its moving part back at rest exactly`);
            if (gun === 'bucky') assert.ok(g.empty.part > 0.07 && g.tac.part === 0, `Bucky: the pump racks on the empty reload only (${g.tac.part}, ${g.empty.part})`);
            if (gun === 'bucky' || gun === 'vandal') assert.ok(g.empty.gap[2] >= 3 && g.empty.gap[1] - g.empty.gap[0] < 1e-6, `${gun}: the hand and its part move together over the stroke (their gap along the gun ${JSON.stringify(g.empty.gap)})`);
            if (gun === 'operator' || gun === 'marshal') assert.ok(g.tac.part > 1 && g.empty.part > 1, `${gun}: the bolt lifts on both reloads (${g.tac.part}, ${g.empty.part})`);
            if (['vandal', 'judge', 'ares', 'odin'].includes(gun)) assert.ok(g.empty.part > 0.07 && g.tac.part === 0, `${gun}: the charging handle comes back on the empty reload only (${g.tac.part}, ${g.empty.part})`);
            if (gun === 'outlaw') assert.ok(g.tac.part > 0.2 && g.empty.part > g.tac.part, `Outlaw: its barrels drop open, wider after both (${g.tac.part}, ${g.empty.part})`);
            status.push({ gun, cls: g.cls, kind, tactical: 'ok', empty: 'ok', drops: g.empty.drops, inspect: g.inspect.dur, hand: Math.max(g.tac.handMax, g.empty.handMax), turn: Math.max(g.tac.turnMax, g.empty.turnMax) });
        }
        assert.equal(g.inspect.kind, 'inspect'); assert.equal(g.inspect.dur, 2400, `${gun}: the inspect lasts 2400 ms`);
        assert.equal(g.inspect.after, null); assert.ok(g.inspect.rest < 1e-6, `${gun}: back at rest after the inspect (${g.inspect.rest})`);
    }
    console.log('V23WP5 ' + JSON.stringify(status));
    assert.ok(['bucky', 'operator', 'marshal', 'vandal', 'judge', 'ares', 'odin', 'outlaw'].every((x) => r.guns[x].tac.partRest !== null), 'the moving parts were found (the Bucky\'s kit; High Detail\'s, built earlier in this test)');
    // inspects differ per class
    const byCls = {};
    for (const g of Object.values(r.guns)) (byCls[g.cls] = byCls[g.cls] || new Set()).add(g.inspect.path);
    const classPaths = Object.values(r.guns).reduce((m, g) => { if (!m.has(g.cls)) m.set(g.cls, g.inspect.path); return m; }, new Map());
    assert.equal(new Set(classPaths.values()).size, classPaths.size, `each class inspects its own way (${[...classPaths.keys()]})`);
    assert.equal(classPaths.size, 7, 'rifle, smg, shotgun, pistol, sniper, heavy, knife');
    // per-gun accents: the guns of a class do not all inspect alike
    assert.ok(byCls.rifle.size >= 3 && byCls.pistol.size >= 3, 'per-gun inspect overrides');
    assert.equal(r.flourish.sage, r.flourish.sage2, 'the flourish repeats exactly');
    assert.notEqual(r.flourish.sage, r.flourish.omen, "the flourish is the agent's own");
    assert.deepEqual(r.ends, { ads: null, cast: null, shot: null }, 'an inspect ends on ADS, a cast and a shot');
    // the sway hold
    const asV22 = r.held || r.sway;   // applyWeaponSway's own turn and hold (with V2.7's sway set aside where there is one)
    for (const k of ['draw', 'inspect']) {
        assert.deepEqual(r.sway.v23[k], [0, 0, k], `v23 ${k}: applyWeaponSway leaves the gun's pitch and roll alone (${JSON.stringify(r.sway.v23[k])})`);
        if (r.offsets) assert.deepEqual(r.sway.classic[k], [0, 0, k], `classic ${k}: no second sway on top of V2.7's (${JSON.stringify(r.sway.classic[k])})`);
        assert.deepEqual(asV22.v23[k], [0, 0, k], `v23 ${k}: the clip holds the V2.2 sway (${JSON.stringify(asV22.v23[k])})`);
        assert.ok(Math.abs(asV22.classic[k][0]) > 0.1 && Math.abs(asV22.classic[k][1]) > 0.1 && asV22.classic[k][2] === k, `classic ${k}: the sway turns the gun as in V2.2 (${JSON.stringify(asV22.classic[k])})`);
    }
    if (r.offsets) for (const mode of ['classic', 'v23']) {
        assert.ok(Math.abs(r.offsets[mode][0]) > 0.02 && Math.abs(r.offsets[mode][1]) > 0.02, `${mode}: the mouse still sways the gun (${JSON.stringify(r.offsets[mode])})`);
        for (const k of ['draw', 'inspect']) assert.ok(Math.abs(r.gun[mode][k][0]) > 0.01 && Math.abs(r.gun[mode][k][1]) > 0.01, `${mode} ${k}: turning the view turns the gun itself (${JSON.stringify(r.gun[mode][k])})`);
    }
    // the slide lock: [ammo after the shot, reloading, locked, locked after a refill]
    for (const gun of ['classic', 'frenzy', 'ghost', 'bandit']) assert.deepEqual(r.lock['v23.' + gun], [0, false, true, false], `${gun}: the slide locked back after the last shot, released by a refill`);
    assert.deepEqual(r.lock['v23.sheriff'], [0, false, false, false], 'the Sheriff has no slide lock');
    for (const gun of ['classic', 'frenzy', 'ghost', 'bandit', 'sheriff']) assert.deepEqual(r.lock['classic.' + gun], [0, false, false, false], `'classic' ${gun}: no slide lock (V2.2)`);
    // the spare magazine
    for (const [gun, x] of Object.entries(r.spare)) {
        assert.ok(x.visible && x.geometry && x.material, `${gun}: the spare magazine draws the live magazine's geometry and material (${JSON.stringify(x)})`);
        assert.ok(x.scale < 1e-9, `${gun}: at its kit scale (${x.kit}; off by ${x.scale})`);
    }
    assert.ok(r.spare.odin.kit[2] > 2 && r.spare.spectre.kit[1] > 1.4, 'the kits resize their magazines');
    // the draw
    assert.equal(r.draw.pistol, 380); assert.equal(r.draw.rifle, 380); assert.equal(r.draw.knife, 280);
    assert.ok(r.draw.ghost, 'the gun put away stays as a ghost');
    assert.ok(r.draw.sinking > 0.05 && r.draw.stillGhost, `it sinks for the first 30% (${r.draw.sinking})`);
    assert.deepEqual(r.draw.ghostAfter, { ghost: null, visible: false }, 'then it is gone');
    assert.deepEqual(r.draw.snapped, { ghost: null, visible: false, was: true }, 'a shot snaps the ghost away');
    assert.deepEqual(r.draw.finished, { ghost: null, visible: false, was: true }, 'finishClip puts the ghost away');
    const drawPaths = Object.values(r.draw.byClass).map((d) => d.path);
    assert.equal(new Set(drawPaths).size, 7, 'draws are class-shaped');
    for (const [cls, d] of Object.entries(r.draw.byClass)) assert.ok(d.rest < 1e-6, `${cls} draw: back at rest`);
    // cancel and switch
    if (r.interrupts) assert.equal(r.sameSlot, true, 'the same weapon key keeps reloading');
    assert.deepEqual(r.cancel, { refused: !r.interrupts, reloading: !r.interrupts, dropped: 0, ammo: 0, mag: true, off: null, hand: false }, 'a cancelled reload never refills, drops nothing and puts the parts back');
    assert.deepEqual(r.cancelPast, { alive: 1, drawn: 1, magHidden: true, after: { alive: 0, cleared: 1, ammo: 0, reloading: false, mag: true, drawn: [0, false] } },
        'a reload cancelled past its drop: the floor pool cleared, the magazine back in the gun, no refill');
    assert.deepEqual(r.runOut, { alive: 1, clip: null }, 'a reload that runs out leaves its magazine on the floor');
    assert.deepEqual(r.midSwap, { spare: true, magHidden: true, off: true, after: { spare: false, mag: true, off: null, hand: false, alive: 1 } }, 'finishClip mid-swap: everything back, the floor kept');
    // magFX
    assert.equal(r.magfx.medium.cap, 4); assert.equal(r.magfx.high.cap, 8); assert.equal(r.magfx.low.cap, 0);
    assert.ok(r.magfx.medium.max === 4 && r.magfx.medium.reused > 0, `Medium: capped at 4, reused round-robin (${JSON.stringify(r.magfx.medium)})`);
    assert.ok(r.magfx.high.max > 4 && r.magfx.high.max <= 8, `High: up to 8 (${r.magfx.high.max})`);
    assert.deepEqual([r.magfx.low.aliveAfterSwitch, r.magfx.low.max], [0, 0], 'Low: none');
    assert.equal(r.magfx.expired, 0, 'each lives 6 s');
    console.log('V23WP5MAGFX ' + JSON.stringify({ medium: r.magfx.medium, high: r.magfx.high, low: r.magfx.low, landed: r.magfx.landed, uploads: r.magfx.uploads }));
    console.log('V23WP5FEEL ' + JSON.stringify({ sway: r.sway, lock: r.lock, spare: r.spare, lefty: [r.lefty.handMax, r.lefty.turnMax], ea: [r.ea.off.handMax, r.ea.on.handMax, r.ea.onEmpty.handMax], eaTurn: [r.ea.off.turnMax, r.ea.on.turnMax, r.ea.onEmpty.turnMax] }));
    for (const m of r.magfx.meshes) assert.deepEqual([m.instanced, m.color, m.mapped, m.toneMapped], [true, null, false, true], `magFX ${m.cls}: instanced, no instanceColor, shellFX's program`);
    assert.ok(r.magfx.landed.count === 1 && r.magfx.landed.visible && r.magfx.landed.y > 0 && r.magfx.landed.y < 0.05, `the dropped magazine lies on the floor (${JSON.stringify(r.magfx.landed)})`);
    assert.equal(r.magfx.uploads.settled, 0, 'a settled magazine uploads nothing');
    assert.ok(r.magfx.uploads.fading > 0 && r.magfx.uploads.count === 0, `it fades over its last half second, then it is gone (${JSON.stringify(r.magfx.uploads)})`);
    // ADS
    assert.deepEqual(r.ads, {
        rifle: { hip: JSON.stringify({ x: 0.3, y: -0.3, z: -0.5 }), ads: JSON.stringify({ x: 0.0, y: -0.12, z: -0.36 }) },
        sniper: { hip: JSON.stringify({ x: 0.3, y: -0.3, z: -0.5 }), ads: JSON.stringify({ x: 0.0, y: -0.225, z: -0.32 }) },
        pistol: { hip: JSON.stringify({ x: 0.26, y: -0.28, z: -0.45 }), ads: JSON.stringify({ x: 0.0, y: -0.063, z: -0.42 }) }
    }, 'hip and ADS positions unchanged');
    // EA, left-handed
    assert.ok(r.ea.on.rest < 1e-6 && r.ea.onEmpty.rest < 1e-6, 'EA on: back at rest');
    assert.notEqual(r.ea.on.path, r.ea.off.path, 'EA adds its secondary motion');
    assert.ok(r.ea.on.hand && r.ea.on.off && r.ea.on.spare, 'EA on: the same off-hand reload');
    assert.deepEqual([r.lefty.mirrored, r.lefty.side], [true, 'R'], 'left-handed: the right hand reloads, mirrored');
    assert.ok(r.lefty.handMax > 0 && r.lefty.handMax < 0.08, `left-handed: the reload hand moves at most 0.08 per 16 ms frame (${r.lefty.handMax})`);
    assert.ok(r.lefty.turnMax > 0 && r.lefty.turnMax < 0.35, `left-handed: the reload hand turns at most 0.35 rad per 16 ms frame (${r.lefty.turnMax})`);
    for (const k of ['off', 'on', 'onEmpty']) {
        assert.ok(r.ea[k].handMax < 0.08, `EA ${k}: the reload hand moves at most 0.08 per frame (${r.ea[k].handMax})`);
        assert.ok(r.ea[k].turnMax < 0.35, `EA ${k}: the reload hand turns at most 0.35 rad per frame (${r.ea[k].turnMax})`);
    }
    assert.ok(r.lefty.rest < 1e-6);
    for (const k of ['tac', 'empty']) {
        const x = r.identityOff[k];
        assert.ok(x.hand && x.off && x.spare && x.rest < 1e-6 && x.mag < 1e-9, `identity off, ${k}: the V2.3 reload with V2.2's hands, back at rest`);
        assert.ok(x.handMax < 0.08, `identity off, ${k}: the reload hand moves at most 0.08 per frame (${x.handMax})`);
        assert.ok(x.turnMax < 0.35, `identity off, ${k}: the reload hand turns at most 0.35 rad per frame (${x.turnMax})`);
        assert.deepEqual([x.after.off, x.after.hand, x.after.spare], [null, false, false]);
    }
    assert.equal(r.identityOff.tac.path, r.guns.vandal.tac.path, 'identity off: the same gun path');
    // V2.3 (EP-B, E10, review 2): the pistol with identity off: V2.2's flat hand on GRIP, its fingertips over the magazine's top edge
    for (const k of ['pistolTac', 'pistolEmpty']) {
        const x = r.identityOff[k];
        assert.ok(x.hand && x.off && x.spare && x.rest < 1e-6, `identity off, ${k}: the V2.3 reload with V2.2's hands, back at rest`);
        assert.ok(x.handMax < 0.08 && x.turnMax < 0.35, `identity off, ${k}: the reload hand within 0.08 and 0.35 rad per frame (${x.handMax}, ${x.turnMax})`);
    }
    const op = r.identityOff.pistol;
    assert.ok(op.frames >= 20 && op.v22Hand, `identity off: the pistol's spare magazine held by V2.2's hand (${op.frames} frames)`);
    assert.deepEqual([op.hold, op.err < 1e-6], [0, true], `identity off: the pistol held on GRIP every frame (hold ${op.hold}, the spare ${op.err} from GRIP's place)`);
    assert.ok(op.aboveMin >= 0 && op.aboveMax <= 0.02, `identity off: V2.2's fingertips over the pistol magazine's top edge, at most 20 mm past it (${op.aboveMin}..${op.aboveMax})`);
    // classic = V2.2
    for (const row of r.classic.concat(r.classicEA)) assert.ok(row[1], `'classic' ${row[0]}: the V2.2 clip exactly (${row[2]})`);
    assert.deepEqual([r.classicShown, r.classicShownEA], [[0, 0], [0, 0]], "'classic' shows none of V2.3's objects on any frame (spares, shells, magFX, the reload hand, the ghost)");
    assert.equal(r.vmRandom, 0, 'no Math.random inside V23.vm');
    // the viewmodel pass's draws mid-swap (p 0.3), 'v23' against 'classic' (logged for the report: the reload hand, its
    // forearm and the spare magazine are transient draws of a reload)
    const draws = await evaluate(() => {
        const count = (mode) => {
            game.userSettings.weaponAnims = mode;
            applyGunDef('vandal'); switchWeapon('rifle'); if (vmAnim.clip) vmAnim.finishClip(game.weapons.rifle);
            const w = game.weapons.rifle; w.ammo = 1; game.reloading = false; reload();
            const c = vmAnim.clip; c.dur = 1e8; const t = performance.now(); c.start = t - 0.3e8;
            updateWeaponPosition(); applyWeaponBobbing(t, false); V23.vm.step(0.016, t); syncViewmodelCamera();
            const ar = renderer.info.autoReset; renderer.info.autoReset = false; renderer.info.reset();
            renderer.render(viewmodelScene, viewmodelCamera);
            const n = renderer.info.render.calls; renderer.info.autoReset = ar;
            cancelReload(); game.reloading = false; V23.vm.step(0.016, t + 16);
            return n;
        };
        const out = { classic: count('classic'), v23: count('v23') };
        game.userSettings.weaponAnims = 'v23';
        return out;
    });
    console.log('V23WP5DRAWS ' + JSON.stringify(draws));

    // ---- V2.3 (M2): every gun in GUN_ORDER and the knife, the rest of design 8's list on each gun ----------------------
    // magFX through 20 empty reloads (each stepped past its drop, then run out: the class's own mesh, within the tier's cap,
    // kept on the floor by a reload that runs out; High for one gun of each other class); a reload cancelled past its
    // drop (switching refused while it runs, no refill, the floor cleared, the magazine, slide and moving parts at rest);
    // the whole draw from another slot (380 / 280 ms, its parts) and a draw cut by a shot (the holster ghost snapped away;
    // the knife's slash replaces its draw, which ends the ghost); the whole inspect (its parts) and inspects ended by ADS,
    // a cast and a shot; then the gun at full ADS sits exactly at its slot's ADS position
    const tEvery = Date.now();
    const every = await evaluate(() => {
        window.updateEnemies = () => {};
        window.presentPlayerCamera = () => {};
        const U = game.userSettings;
        U.infiniteAmmo = false; U.weaponAnims = 'v23'; U.leftHanded = false;
        enhancedAnim.set(false);
        adaptiveSettings.currentQuality = 'medium';
        const cc = characterController;
        cc.position.set(0, cc.standHeight, 22); cc.velocity.set(0, 0, 0); camera.position.copy(cc.position); camera.rotation.set(0, 0, 0, 'YXZ');
        const VS = V23.vm.state;
        const tag = (m) => m ? 'model ' + (m.name || m.uuid) : null;   // (a model by name, never itself: see the first block)
        let T = performance.now() + 2e7;
        const slotOf = (g) => g === 'knife' ? 'knife' : GUN_DEFS[g].slot;
        const take = (gun) => {
            if (vmAnim.clip) vmAnim.finishClip(game.weapons[game.activeWeapon]);
            game.reloading = false;
            if (gun !== 'knife') applyGunDef(gun);
            switchWeapon(slotOf(gun));
            if (vmAnim.clip) vmAnim.clip.start = T;
            __vm(T, T + 500); T += 516;
            game.reloading = false;
        };
        const settle = () => { __vm(T, T + 1600); T += 1616; };
        const drawn = () => Object.values(VS.meshes).reduce((n, m) => n + (m.visible ? m.count : 0), 0);
        const moved = () => Object.values(VS.parts).reduce((n, x) => n + x[1], 0);
        // V2.3 (M2, review 2): moved() at the step nearest each set point of a clip (acc: point -> [moved, distance]),
        // so a part posed at a zero offset of its track can be told from one off its rest
        const POINTS = [0.1, 0.2, 0.22, 0.28, 0.3, 0.41, 0.5, 0.58, 0.6, 0.74, 0.75, 0.95];
        const nearest = (acc, p) => {
            for (const q of POINTS) { const d = Math.abs(p - q); if (!acc[q] || d < acc[q][1]) acc[q] = [moved(), d]; }
            return acc;
        };
        const atPoints = (acc) => { const o = {}; for (const q in acc) o[q] = acc[q][0]; return o; };
        // V2.3 (M2): how far each moving part comes off its rest, by part id, into acc: [its meshes' largest move (m),
        // their largest turn (rad)], measured from the rest each mesh had when it was found (not from the 'moved' flag)
        const recsOf = {};
        const offRest = (acc) => {
            for (const id in VS.parts) {
                const L = recsOf[id] || (recsOf[id] = V23.vm._parts(id));
                const a = acc[id] || (acc[id] = [0, 0]);
                for (const r of L) {
                    const m = r.m, s = r.rest;
                    a[0] = Math.max(a[0], Math.hypot(m.position.x - s[0], m.position.y - s[1], m.position.z - s[2]));
                    a[1] = Math.max(a[1], Math.abs(m.rotation.x - s[3]), Math.abs(m.rotation.y - s[4]), Math.abs(m.rotation.z - s[5]));
                }
            }
            return acc;
        };
        const rounded = (acc) => { const o = {}; for (const id in acc) o[id] = acc[id].map((x) => +x.toFixed(4)); return o; };
        const atRest = (w) => (!w.magazine || (w.magazine.visible && Math.abs(w.magazine.position.y - w.magRestY) < 1e-9)) &&
            (!w.slide || w.slideRestZ === undefined || Math.abs(w.slide.position.z - w.slideRestZ) < 1e-9);
        const last = () => [vmAnim.last.px, vmAnim.last.py, vmAnim.last.pz, vmAnim.last.rx, vmAnim.last.ry, vmAnim.last.rz].map((x) => +x.toFixed(4));
        const burst = (w, n) => {
            let max = 0;
            for (let i = 0; i < n; i++) {
                w.ammo = 0; game.reloading = false; reload();
                const c = vmAnim.clip; c.start = T;
                __vm(T, T + 0.32 * c.dur, () => { max = Math.max(max, VS.alive); }); T += 0.32 * c.dur + 16;
                c.start = T - c.dur;   // it runs out on the next step (finishClip)
                __vm(T, T); T += 16;
                game.reloading = false;
            }
            return max;
        };
        const out = { guns: {} };
        for (const gun of GUN_ORDER.concat(['knife'])) {
            const slot = slotOf(gun), o = out.guns[gun] = { slot };
            take(gun);
            const w = game.weapons[slot];
            if (gun !== 'knife') {
                o.magfx = { cap: VS.cap, max: burst(w, 20), alive: VS.alive, cls: {} };
                for (const k in VS.meshes) o.magfx.cls[k] = VS.meshes[k].visible ? VS.meshes[k].count : 0;
                if (['classic', 'operator', 'outlaw', 'sheriff'].includes(gun)) {
                    adaptiveSettings.currentQuality = 'high';
                    o.magfx.high = { cap: VS.cap, max: burst(w, 20) };
                    adaptiveSettings.currentQuality = 'medium';
                    __vm(T, T + 32); T += 48;
                    o.magfx.high.backToMedium = VS.alive;
                }
                // a reload cancelled past its drop (0.32: the Sheriff's brass at 0.28 is the latest drop)
                w.ammo = 0; game.reloading = false; reload();
                const c = vmAnim.clip; c.start = T;
                __vm(T, T + 0.32 * c.dur); T += 0.32 * c.dur + 16;
                const dropped = VS.alive;   // (read before the switch: from V2.7.1 the switch itself cancels and clears the floor)
                switchWeapon(slot === 'rifle' ? 'pistol' : 'rifle');
                o.cancel = { refused: game.activeWeapon === slot && game.reloading, alive: dropped };
                cancelReload();
                o.cancel.after = { reloading: game.reloading, ammo: w.ammo, alive: VS.alive, rest: atRest(w), off: tag(VS.offModel), parts: moved() };
                __vm(T, T + 32); T += 48;
                Object.assign(o.cancel.after, { drawn: drawn(), hand: castFX.group.visible });
                settle();
                if (game.activeWeapon !== slot) { switchWeapon(slot); settle(); }   // (V2.7.1: that switch took; take the gun back)
                // V2.3 (M2): where the spent shells leave the gun (the floor pool is empty here: the cancel cleared it): the
                // Outlaw's from its breech, where its barrels drop open, the Sheriff's from the action's side. The step that
                // spawns them runs with dt 0 (magFX has not moved them yet); each shell record's spawn point is taken back
                // into the gun's own space: the FOV correction undone about the world camera, then the gun's matrix composed
                // up its parents (as VMANIM composes it, nothing updated)
                if (gun === 'outlaw' || gun === 'sheriff') {
                    w.ammo = 0; game.reloading = false; reload();
                    const c2 = vmAnim.clip, at = gun === 'outlaw' ? 0.24 : 0.28;   // its drop's time
                    c2.start = T;
                    __vm(T, T + (at - 0.03) * c2.dur);
                    const a0 = VS.alive, t = T + (at + 0.01) * c2.dur;
                    applyWeaponBobbing(t, false); V23.vm.step(0, t);
                    T = t + 16;
                    const mesh = VS.meshes.shell, M = new THREE.Matrix4(), P = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
                    const k1 = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.tan(THREE.MathUtils.degToRad(VIEWMODEL_FOV) / 2);
                    const Hc = new THREE.Matrix4().compose(camera.position, camera.quaternion, one), Hi = Hc.clone().invert();
                    const G = new THREE.Matrix4().compose(w.model.position, w.model.quaternion, w.model.scale);
                    for (let q = w.model.parent; q && q.parent; q = q.parent) G.premultiply(new THREE.Matrix4().compose(q.position, q.quaternion, q.scale));
                    const Gi = G.clone().invert();
                    const pts = [];
                    for (let i = 0; i < mesh.count; i++) {
                        mesh.getMatrixAt(i, M); P.setFromMatrixPosition(M);
                        P.applyMatrix4(Hi); P.x /= k1; P.y /= k1; P.applyMatrix4(Hc).applyMatrix4(Gi);
                        pts.push([P.x, P.y, P.z].map((v) => +v.toFixed(4)));
                    }
                    o.brass = { spawned: VS.alive - a0, drawn: mesh.visible ? mesh.count : 0, pts };
                    cancelReload(); if (vmAnim.clip) vmAnim.finishClip(w);
                    game.reloading = false;
                    settle();
                }
            }
            // the whole draw from another slot
            const from = slot === 'rifle' ? 'pistol' : 'rifle';
            switchWeapon(from); if (vmAnim.clip) vmAnim.clip.start = T; __vm(T, T + 500); T += 516;
            switchWeapon(slot);
            let dc = vmAnim.clip, dmax = 0;
            const dp = [], doff = {}, dat = {};
            dc.start = T; V23.vm._ghost.start = T;
            __vm(T, T + dc.dur + 100, (t) => { dmax = Math.max(dmax, moved()); offRest(doff); if (t - T < dc.dur) { dp.push(last()); nearest(dat, (t - T) / dc.dur); } }); T += dc.dur + 116;
            o.draw = { dur: dc.dur, parts: dmax, off: rounded(doff), at: atPoints(dat), after: moved(), path: JSON.stringify(dp), clip: vmAnim.clip ? vmAnim.clip.kind : null };
            // a draw cut by a shot 40 ms in: the holster ghost goes (the knife's slash replaces its draw: gone by the next step)
            switchWeapon(from); if (vmAnim.clip) vmAnim.clip.start = T; __vm(T, T + 500); T += 516;
            switchWeapon(slot);
            dc = vmAnim.clip;
            const prev = game.weapons[from].model;
            o.draw.ghost = VS.ghost === prev && prev.visible;
            dc.start = T; V23.vm._ghost.start = T;
            __vm(T, T + 40); T += 56;
            if (w.maxAmmo) w.ammo = w.maxAmmo;
            game.lastShot = 0; game.reloading = false;
            shoot();
            o.draw.atShot = { ghost: VS.ghost === prev, clip: vmAnim.clip ? vmAnim.clip.kind : null };
            // (a clip that replaced the draw, the knife's slash, starts now on this test's clock: play() stamps it with
            // the real clock, which this test's runs far ahead of, so the next step would end it at once and finishClip's
            // reset would end the ghost however the ghost rule read)
            if (vmAnim.clip && vmAnim.clip !== dc) vmAnim.clip.start = T;
            __vm(T, T); T += 16;
            o.draw.snapped = { ghost: tag(VS.ghost), visible: prev.visible };
            game.reloading = false;
            settle();
            // V2.3 (M2): a draw replaced 40 ms in by a reload (the knife: its flourish) or by an inspect: the holster ghost
            // goes with its draw at the next step. The new clip starts now on this test's clock, and the ghost's own 30%
            // (114 / 84 ms) has not run out, so only that rule can end it: [ghost at the start, the clip that replaced
            // the draw, { ghost, the put-away gun shown } after one step]
            const midDraw = (how) => {
                switchWeapon(from); if (vmAnim.clip) vmAnim.clip.start = T; __vm(T, T + 500); T += 516;
                game.reloading = false;
                switchWeapon(slot);
                const d = vmAnim.clip, pm = game.weapons[from].model;
                const res = { ghost: VS.ghost === pm && pm.visible };
                d.start = T; V23.vm._ghost.start = T;
                __vm(T, T + 40); T += 56;
                game.reloading = false;
                if (how === 'reload') { if (w.maxAmmo) w.ammo = 1; reload(); } else inspectWeapon();
                const c = vmAnim.clip;
                res.clip = c && c !== d ? c.kind : null;
                if (c && c !== d) c.start = T;
                __vm(T, T); T += 16;
                res.after = { ghost: tag(VS.ghost), visible: pm.visible };
                cancelReload(); if (vmAnim.clip) vmAnim.finishClip(w);
                game.reloading = false;
                settle();
                return res;
            };
            o.draw.byReload = midDraw('reload');
            o.draw.byInspect = midDraw('inspect');
            // the whole inspect, then inspects ended by ADS, a cast and a shot (the knife: its slash)
            game.reloading = false; inspectWeapon();
            const ic = vmAnim.clip;
            ic.start = T;
            let imax = 0;
            const ioff = {}, iat = {};
            __vm(T, T + 2500, (t) => { imax = Math.max(imax, moved()); offRest(ioff); if (t - T < ic.dur) nearest(iat, (t - T) / ic.dur); }); T += 2516;
            o.inspect = { dur: ic.dur, parts: imax, off: rounded(ioff), at: atPoints(iat), after: moved(), clip: vmAnim.clip ? vmAnim.clip.kind : null };
            settle();
            const insp = () => { game.reloading = false; game.lastShot = 0; inspectWeapon(); vmAnim.clip.start = T; __vm(T, T + 300); T += 316; };
            const ends = {};
            insp(); game.adsActive = true; __vm(T, T + 32); T += 48; ends.ads = vmAnim.clip ? vmAnim.clip.kind : null;
            game.adsActive = false; game.adsProgress = 0; settle();
            insp(); castFX.start('cast', 0x34d399, 'sage.q'); ends.cast = vmAnim.clip ? vmAnim.clip.kind : null;
            castFX.active = null; castFX.hide(); settle();
            insp(); if (w.maxAmmo) w.ammo = w.maxAmmo; game.lastShot = 0; shoot(); ends.shot = vmAnim.clip ? vmAnim.clip.kind : null;
            game.reloading = false; settle();
            ends.parts = moved();
            o.ends = ends;
            // the ADS position after all of it (the slot's adsPos; the gun's turn back at 0)
            if (gun !== 'knife') {
                if (vmAnim.clip) vmAnim.finishClip(w);
                game.adsProgress = 1;
                __vm(T, T + 4000); T += 4016;
                const m = w.model, a = w.adsPos;
                o.ads = [m.position.x - a.x, m.position.y - a.y, m.position.z - a.z, m.rotation.y, m.rotation.z].map((x) => Math.abs(x) < 1e-9 ? 0 : +x.toExponential(2));
                game.adsProgress = 0;
                settle();
            }
        }
        // the moving parts put back when their clip is cut short (High Detail on: its bolt and charging handle drawn):
        // [moved before the cut, after it]
        characterDetail.set(true);
        __vm(T, T + 16); T += 32;
        const cut = {};
        const cutInspect = (gun, p, how) => {
            take(gun);
            const w = game.weapons[slotOf(gun)];
            game.reloading = false; inspectWeapon(); vmAnim.clip.start = T;
            __vm(T, T + p * 2400); T += p * 2400 + 16;
            const before = moved();
            if (how === 'shot') { w.ammo = w.maxAmmo; game.lastShot = 0; shoot(); }
            else if (how === 'ads') { game.adsActive = true; __vm(T, T + 16); T += 32; game.adsActive = false; game.adsProgress = 0; }
            else castFX.start('cast', 0x34d399, 'sage.q');
            const after = moved();
            if (how === 'cast') { castFX.active = null; castFX.hide(); }
            game.reloading = false;
            settle();
            return [before, after];
        };
        const cutReload = (gun, p) => {
            take(gun);
            const w = game.weapons[slotOf(gun)];
            w.ammo = 0; game.reloading = false; reload();
            const c = vmAnim.clip; c.start = T;
            __vm(T, T + p * c.dur); T += p * c.dur + 16;
            const before = moved();
            cancelReload();
            const after = moved();
            settle();
            return [before, after];
        };
        cut.buckyInspect = cutInspect('bucky', 0.41, 'shot');
        cut.banditInspect = cutInspect('bandit', 0.225, 'ads');   // V2.3 (M2, review 2): its hammer held cocked (0.215-0.235)
        cut.marshalInspect = cutInspect('marshal', 0.58, 'cast');
        cut.outlawInspect = cutInspect('outlaw', 0.28, 'shot');   // V2.3 (M2): its break check, in the class's lift
        cut.buckyReload = cutReload('bucky', 0.8);
        cut.operatorReload = cutReload('operator', 0.79);
        cut.vandalReload = cutReload('vandal', 0.85);
        cut.outlawReload = cutReload('outlaw', 0.4);
        characterDetail.set(false);
        __vm(T, T + 16); T += 32;
        out.cut = cut;
        // the closest each gun comes to the viewmodel camera in each of its clips (its meshes' bounding spheres in
        // weaponGroup's space, where the camera sits at the origin; every other frame), 'v23' and V2.2's own ('classic')
        const sph = new THREE.Sphere();
        const near = () => {
            let best = Infinity;
            const walk = (o, mat) => {
                if (!o.visible) return;
                if (o.matrixAutoUpdate) o.updateMatrix();
                const mm = new THREE.Matrix4().multiplyMatrices(mat, o.matrix);
                if (o.isMesh && o.geometry && !o.userData.isHands && !o.userData.isAgentArm) {
                    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
                    sph.copy(o.geometry.boundingSphere).applyMatrix4(mm);
                    best = Math.min(best, sph.center.length() - sph.radius);
                }
                for (const k of o.children) walk(k, mm);
            };
            walk(game.weapons[game.activeWeapon].model, new THREE.Matrix4());
            return best;
        };
        const clipNear = (gun, kind) => {
            const slot = slotOf(gun), w = game.weapons[slot];
            if (kind === 'draw') { switchWeapon(slot === 'rifle' ? 'pistol' : 'rifle'); if (vmAnim.clip) vmAnim.clip.start = T; __vm(T, T + 500); T += 516; switchWeapon(slot); }
            else if (kind === 'inspect') { game.reloading = false; inspectWeapon(); }
            else { if (w.maxAmmo !== undefined) w.ammo = kind === 'empty' ? 0 : 1; game.reloading = false; reload(); }
            const c = vmAnim.clip;
            c.start = T;
            let min = Infinity, at = -1, i = 0;
            __vm(T, T + c.dur, (t) => { if (i++ % 2) return; const d = near(); if (d < min) { min = d; at = (t - T) / c.dur; } }); T += c.dur + 16;
            game.reloading = false;
            settle();
            return [+min.toFixed(4), +at.toFixed(2)];
        };
        out.near = {};
        for (const mode of ['classic', 'v23']) {
            U.weaponAnims = mode;
            for (const gun of GUN_ORDER.concat(['knife'])) {
                take(gun);
                const nr = out.near[mode + '.' + gun] = {};
                for (const k of (gun === 'knife' ? ['flourish', 'inspect', 'draw'] : ['tac', 'empty', 'inspect', 'draw'])) nr[k] = clipNear(gun, k);
            }
        }
        U.weaponAnims = 'v23';
        out.partsFound = VS.parts;
        // (which meshes they are: their rest positions, as the kits author them; a kit whose parts were reordered would
        // move the wrong meshes)
        out.partsAt = {};
        for (const id of Object.keys(VS.parts)) out.partsAt[id] = V23.vm._parts(id).map((x) => x.rest.slice(0, 3).map((v) => +v.toFixed(4)));
        take('vandal');
        return out;
    });
    console.log('V23WP5TIME ' + JSON.stringify({ everyMs: Date.now() - tEvery }));   // (the stepped checks of every gun, for the report)
    const DROP = (gun, o) => gun === 'outlaw' || gun === 'sheriff' ? 'shell' : o.slot;
    const NO_DROP = ['bucky', 'marshal'];
    const partsIn = { bucky: { draw: 4, inspect: 4 }, bandit: { inspect: 1 }, marshal: { inspect: 2 }, outlaw: { inspect: 4 } };
    // V2.3 (M2): the parts that come off their rest in a gun's draw or inspect: part id -> [0 its move (m) or 1 its turn
    // (rad), the floor it must pass]
    const PART_MOVES = { 'bucky.draw': { pump: [0, 0.07] }, 'bucky.inspect': { pump: [0, 0.07] }, 'bandit.inspect': { hammer: [1, 0.8] },
        'marshal.inspect': { bolt: [1, 1] }, 'outlaw.inspect': { barrel: [1, 0.25], barrelHD: [1, 0.25] } };
    // V2.3 (M2, review 2): how many meshes count as moved (state.parts) at the step nearest set points of a gun's draw or
    // inspect: 0 where its part track is at zero (before the track starts and after it ends), every mesh of the part at the
    // track's peak (the Bucky's pump: its draw's 0.66-0.84, its inspect's 0.37-0.46; the Bandit's hammer 0.175-0.265; the
    // Marshal's bolt 0.52-0.64; the Outlaw's barrels 0.2-0.36). A part posed at a zero offset is at its rest and is not
    // counted (VMANIM's _partsPose puts it back there)
    const PART_AT = { 'bucky.draw': { 0.2: 0, 0.74: 4, 0.95: 0 }, 'bucky.inspect': { 0.2: 0, 0.41: 4, 0.6: 0 },
        'bandit.inspect': { 0.1: 0, 0.22: 1, 0.5: 0 }, 'marshal.inspect': { 0.3: 0, 0.58: 2, 0.75: 0 }, 'outlaw.inspect': { 0.1: 0, 0.28: 4, 0.5: 0 } };
    console.log('V23WP5PARTAT ' + JSON.stringify(Object.fromEntries(Object.keys(PART_AT).map((k) => { const [g, kind] = k.split('.'); return [k, every.guns[g][kind].at]; }))));
    // V2.3 (M2): where the spent shells leave the gun, in its own space: the Outlaw's breech (BREECH, at the hinge where its
    // barrels drop open), the Sheriff's from the action's side (BRASS; its second shell 1.2 cm beside the first)
    const BREECH = [0, -0.01, -0.39], BRASS = [-0.02, 0.03, 0.05];
    const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    assert.equal(every.guns.outlaw.brass.spawned, 1, 'Outlaw: one spent shell into magFX (V2.2\'s casing is the other)');
    assert.deepEqual(every.guns.outlaw.brass.drawn, 1, 'Outlaw: drawn by the shell mesh');
    assert.ok(gap(every.guns.outlaw.brass.pts[0], BREECH) < 0.01 && gap(every.guns.outlaw.brass.pts[0], BRASS) > 0.3,
        `Outlaw: its spent shell leaves from its breech, not the side (${every.guns.outlaw.brass.pts[0]})`);
    assert.deepEqual([every.guns.sheriff.brass.spawned, every.guns.sheriff.brass.drawn], [2, 2], 'Sheriff: its two cases into magFX');
    for (const p of every.guns.sheriff.brass.pts) assert.ok(gap(p, BRASS) < 0.02, `Sheriff: its brass leaves from the action's side (${p})`);
    for (const [gun, o] of Object.entries(every.guns)) {
        if (gun !== 'knife') {
            const m = o.magfx;
            if (NO_DROP.includes(gun)) assert.deepEqual([m.max, m.alive], [0, 0], `${gun}: nothing drops into magFX`);
            else {
                assert.equal(m.cap, 4, `${gun}: Medium's cap`);
                assert.equal(m.max, 4, `${gun}: 20 empty reloads fill magFX up to its cap of 4 and never past it (${m.max})`);
                assert.ok(m.alive > 0, `${gun}: a reload that runs out (finishClip) leaves its drops on the floor (${m.alive})`);
                const want = DROP(gun, o);
                for (const [k, n] of Object.entries(m.cls)) assert.ok(k === want ? n > 0 : n === 0, `${gun}: its drops are drawn by magFX's ${want} mesh (${JSON.stringify(m.cls)})`);
            }
            if (m.high) {
                assert.equal(m.high.cap, 8, `${gun}: High's cap`);
                assert.ok(m.high.max > 4 && m.high.max <= 8, `${gun}: High holds up to 8 (${m.high.max})`);
                assert.ok(m.high.backToMedium <= 4, `${gun}: back on Medium, at most 4 (${m.high.backToMedium})`);
            }
            assert.deepEqual(o.cancel, { refused: !r.interrupts, alive: NO_DROP.includes(gun) ? 0 : o.cancel.alive,
                after: { reloading: false, ammo: 0, alive: 0, rest: true, off: null, parts: 0, drawn: 0, hand: false } },
            `${gun}: a reload cancelled past its drop: switching refused (V2.7.1: taken, and it cancels), no refill, the floor cleared, everything at rest`);
            if (!NO_DROP.includes(gun)) assert.ok(o.cancel.alive >= 1, `${gun}: it had dropped (${o.cancel.alive})`);
            assert.deepEqual(o.ads, [0, 0, 0, 0, 0], `${gun}: at full ADS exactly at its slot's ADS position (${o.ads})`);
        }
        assert.equal(o.draw.dur, gun === 'knife' ? 280 : 380, `${gun}: the draw keeps V2.2's length`);
        assert.equal(o.draw.clip, null, `${gun}: the draw ends`);
        const pc = partsIn[gun] || {};
        assert.equal(o.draw.parts, pc.draw || 0, `${gun}: the draw's moving parts (${o.draw.parts})`);
        assert.equal(o.draw.after, 0, `${gun}: the draw leaves every part at rest`);
        assert.ok(o.draw.ghost, `${gun}: the gun put away stays as a holster ghost`);
        assert.deepEqual(o.draw.snapped, { ghost: null, visible: false }, `${gun}: a shot (the knife's slash) snaps the ghost away`);
        if (gun !== 'knife') assert.deepEqual(o.draw.atShot, { ghost: false, clip: 'draw' }, `${gun}: at the shot itself`);
        else assert.deepEqual(o.draw.atShot, { ghost: true, clip: 'slash' }, 'knife: its slash replaces the draw (the ghost still there: the slash never reaches H19.5)');
        // V2.3 (M2): the ghost belongs to its draw: a reload (the knife's flourish) or an inspect that replaces the draw ends it
        assert.deepEqual(o.draw.byReload, { ghost: true, clip: gun === 'knife' ? 'inspect' : 'reload', after: { ghost: null, visible: false } },
            `${gun}: a ${gun === 'knife' ? 'flourish' : 'reload'} 40 ms into the draw ends its holster ghost`);
        assert.deepEqual(o.draw.byInspect, { ghost: true, clip: 'inspect', after: { ghost: null, visible: false } }, `${gun}: an inspect 40 ms into the draw ends its holster ghost`);
        // V2.3 (M2): each draw's and inspect's moving parts by how far they come off their rest ([m, rad]): the Bucky's
        // fore-end racks 8 cm on its draw and its inspect, the Bandit's hammer is cocked 0.9 rad, the Marshal's bolt lifts
        // 1.1 rad, the Outlaw's barrels (the sniper's own and High Detail's) drop open 0.3 rad; every other part stays put
        for (const k of ['draw', 'inspect']) {
            const want = PART_MOVES[gun + '.' + k] || {};
            for (const id of Object.keys(want)) assert.ok(o[k].off[id], `${gun} ${k}: its ${id} was found`);
            for (const [id, v] of Object.entries(o[k].off)) {
                if (want[id]) assert.ok(v[want[id][0]] > want[id][1], `${gun} ${k}: its ${id} comes off its rest by more than ${want[id][1]} ${want[id][0] ? 'rad' : 'm'} (${v})`);
                else assert.deepEqual(v, [0, 0], `${gun} ${k}: the ${id} stays at its rest`);
            }
        }
        assert.equal(o.inspect.parts, pc.inspect || 0, `${gun}: the inspect's moving parts (${o.inspect.parts})`);
        // V2.3 (M2, review 2): moved only while off its rest: 0 at a zero offset of the part's track, every mesh at its peak
        for (const k of ['draw', 'inspect']) {
            const want = PART_AT[gun + '.' + k];
            if (!want) continue;
            for (const [q, n] of Object.entries(want)) assert.equal(o[k].at[q], n, `${gun} ${k}: ${n} of its part's meshes count as moved at p ${q} (${JSON.stringify(o[k].at)})`);
        }
        assert.deepEqual([o.inspect.after, o.inspect.clip], [0, null], `${gun}: the inspect ends with every part at rest`);
        assert.deepEqual([o.ends.ads, o.ends.cast], [null, null], `${gun}: an inspect ends on ADS and on a cast`);
        assert.equal(o.ends.shot, gun === 'knife' ? 'slash' : null, `${gun}: and on a shot (the knife's slash)`);
        assert.equal(o.ends.parts, 0);
    }
    // per-gun draws: the Judge (an auto shotgun with no pump) ends its draw its own way, not on the class's pump
    assert.notEqual(every.guns.judge.draw.path, every.guns.bucky.draw.path, 'the Judge does not draw like the Bucky');
    assert.deepEqual(every.cut, { buckyInspect: [4, 0], banditInspect: [1, 0], marshalInspect: [2, 0], outlawInspect: [4, 0], buckyReload: [4, 0], operatorReload: [2, 0], vandalReload: [1, 0], outlawReload: [4, 0] },
        'moving parts cut short (a shot, ADS, a cast, a cancel) go back at once');
    // no V2.3 clip brings a gun closer to the camera than V2.2's own clips ever bring any gun (V2.2's sniper inspect, about
    // 2 mm of bounding sphere), with 5 mm of slack (M1's Outlaw break check swung its stock 9 cm into the camera)
    const nearV22 = Math.min(...Object.entries(every.near).filter(([k]) => k.startsWith('classic.')).flatMap(([, r]) => Object.values(r).map((x) => x[0])));
    for (const [k, r] of Object.entries(every.near)) {
        if (!k.startsWith('v23.')) continue;
        for (const [kind, [d, at]] of Object.entries(r)) assert.ok(d >= nearV22 - 0.005, `${k.slice(4)} ${kind}: the gun stays out of the camera (${d} m at p ${at}; V2.2's closest ${nearV22} m)`);
    }
    console.log('V23WP5NEAR ' + JSON.stringify({ v22: nearV22, v23: Object.fromEntries(Object.entries(every.near).filter(([k]) => k.startsWith('v23.')).map(([k, r]) => [k.slice(4), Math.min(...Object.values(r).map((x) => x[0]))])) }));
    assert.deepEqual(every.partsFound, { charge: [1, 0], pump: [4, 0], bolt: [2, 0], hammer: [1, 0], barrel: [1, 0], barrelHD: [3, 0] }, 'the moving parts found, all at rest');
    assert.deepEqual(every.partsAt, {
        pump: [[0, -0.042, -0.38], [0, -0.012, -0.33], [0, -0.012, -0.38], [0, -0.012, -0.43]],   // the Bucky's fore-end and grooves
        charge: [[0, 0.054, 0.27]],                                                              // High Detail's charging handle
        bolt: [[0.075, 0.025, 0.24], [0.112, 0.025, 0.24]],                                      // High Detail's bolt handle, knob
        hammer: [[0, 0.02, 0.19]],                                                               // the Bandit's hammer (on the slide)
        barrel: [[0, 0, -0.7]],                                                                  // the sniper's barrel
        barrelHD: [[0, 0, -1.03], [0, 0, -1.03], [0, 0, -0.45]]                                  // High Detail's brake and shroud
    }, 'the moving parts are the kits\' meshes they are meant to be');
    console.log('V23WP5EVERY ' + JSON.stringify(Object.fromEntries(Object.entries(every.guns).map(([g, o]) => [g, { magfx: o.magfx && [o.magfx.max, o.magfx.alive, o.magfx.high ? o.magfx.high.max : null], drops: o.cancel && o.cancel.alive, drawParts: o.draw.parts, inspectParts: o.inspect.parts }]))));
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark, 'no new shader programs');
    assert.equal(stalls, 0);
    assert.deepEqual(errors, []);
});
