'use strict';
// V2.3 (WP11): Ascent as the V2.3 visual reference (design 11; the ARENA block). One V2.3 boot (plus a short V2.2 boot
// for the reference counts): the polish batch, the floor bake (at load), what reaches the screen (frames, tone, floor
// shading, pools, bulbs, the decal colour line), the uniforms that leave every other map untouched, frost and scorch
// marks through the decal pool, the brief lights and the seeded particles that ride on the game's own (no upload of
// their own), the Competitive caps and the auto-fog fix, the tiers, and programs == watermark with no stalls throughout.
// The pixel proof that every other map draws as V2.2 does is same.js --parts views (it renders both builds).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { boot, closeBrowser, programState, GAME_FILE } = require('./harness');
const kit = require('./hifi-kit');

after(closeBrowser);

// What a map build leaves for gameplay: pieces and their surfaces, colliders, the shot index, the walk grid, the bots'
// tactics data and a fixed set of sightlines (all of it read from the game's own structures)
const GAMEPLAY_FACTS = () => {
    const h = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; } return x.toString(16); };
    const f3 = (v) => v.toFixed(3);
    const pieces = mapPieces.map((p) => [p.shape, f3(p.bounds.min.x), f3(p.bounds.max.x), f3(p.bounds.min.y), f3(p.bounds.max.y), f3(p.bounds.min.z), f3(p.bounds.max.z), p.color, p.surf].join(','));
    let cells = 0, entries = 0;
    envShotIndex.cells.forEach((c) => { cells++; entries += Array.isArray(c) ? c.length : (c && c.length) || 0; });
    navGrid.ensure();
    let nav = 0;
    if (navGrid.blocked) for (let i = 0; i < navGrid.blocked.length; i++) nav = (nav * 31 + navGrid.blocked[i]) >>> 0;
    const sight = [];
    for (let i = 0; i < 48; i++) {
        const ax = -45 + (i * 37) % 90, az = -45 + (i * 53) % 90, bx = -45 + (i * 71 + 20) % 90, bz = -45 + (i * 29 + 40) % 90;
        const a = new THREE.Vector3(ax, 1.6, az), b = new THREE.Vector3(bx, 1.6, bz);
        sight.push(agentSystem.hasWallLineOfSight(a, b, a.distanceTo(b)) ? 1 : 0);
    }
    const tactics = h(JSON.stringify(enemyTactics.covers, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : (v && v.isVector3 ? [f3(v.x), f3(v.y), f3(v.z)] : v))));
    return {
        map: game.mapPreset, pieces: pieces.length, piecesHash: h(pieces.join(';')), surf: mapPieces.map((p) => p.surf).join(''),
        colliders: staticColliders.length, collidersHash: h(staticColliders.map((c) => [c.minX, c.maxX, c.minZ, c.maxZ, c.minY, c.maxY].map((v) => (typeof v === 'number' ? f3(v) : v)).join(',')).join(';')),
        shootables: environmentShootables.length, shotCells: cells, shotEntries: entries, nav: nav, sight: sight.join(''), covers: enemyTactics.covers.length, tactics: tactics
    };
};

// Still renders in one evaluate (nothing moves between them): the view drawn twice with one thing changed. A pixel counts
// as changed when its RGB moves by more than 6 in sum; lum is the mean luminance of a (2r+1)^2 patch.
const SCREEN = () => {
    const gl = renderer.getContext();
    const shot = () => {
        if (renderer.shadowMap.enabled && !shadowManager.suspended) renderer.shadowMap.needsUpdate = true;
        renderer.setRenderTarget(null); renderer.clear(); renderer.render(scene, camera);
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, p = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p);
        return { w, h, p };
    };
    const look = (x, y, z, yaw, pitch) => { camera.position.set(x, y, z); camera.rotation.set(pitch, yaw, 0, 'YXZ'); camera.updateMatrixWorld(); };
    const diff = (a, b) => { let n = 0; for (let i = 0; i < a.p.length; i += 4) if (Math.abs(a.p[i] - b.p[i]) + Math.abs(a.p[i + 1] - b.p[i + 1]) + Math.abs(a.p[i + 2] - b.p[i + 2]) > 6) n++; return n; };
    const proj = (x, y, z, img) => { const v = new THREE.Vector3(x, y, z).project(camera); return [Math.round((v.x + 1) / 2 * img.w), Math.round((v.y + 1) / 2 * img.h), v.z]; };
    const lum = (img, at, r) => {
        let s = 0, n = 0;
        for (let y = at[1] - r; y <= at[1] + r; y++) for (let x = at[0] - r; x <= at[0] + r; x++) {
            if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue;
            const i = (y * img.w + x) * 4; s += 0.2126 * img.p[i] + 0.7152 * img.p[i + 1] + 0.0722 * img.p[i + 2]; n++;
        }
        return n ? s / n : -1;
    };
    return { shot, look, diff, proj, lum };
};

// A mark's layers (V23.arena._state().markLayers[k]) make a round disc (design 11 change 5): n layers (3 on every tier: V2.3
// (lane, review 1) Medium's 2 read as a faceted 16-gon at 3 m), all its own and tinted, each turned 45/n degrees from the
// first (within the seeded jitter), all about one size (no small 8-sided core)
const roundMark = (layers, n, what) => {
    assert.equal(layers.length, n, `${what}: ${n} layers (${JSON.stringify(layers)})`);
    assert.ok(layers.every((l) => l && typeof l.tint === 'number'), `${what}: every layer its own and tinted`);
    const q = Math.PI / 4, step = q / n;
    for (let j = 1; j < n; j++) {
        let d = (layers[j].yaw - layers[0].yaw) % q;
        if (d < 0) d += q;
        assert.ok(Math.abs(d - j * step) < 0.06, `${what}: layer ${j} turned ${(d * 180 / Math.PI).toFixed(1)} deg from the first (want ${(j * step * 180 / Math.PI).toFixed(1)})`);
    }
    const sc = layers.map((l) => l.sc);
    assert.ok(Math.min(...sc) / Math.max(...sc) > 0.92, `${what}: the layers are about one size (${sc.map((x) => x.toFixed(2))})`);
};

let ref = null;   // V2.2's facts on Ascent
let g = null;     // the V2.3 game (one boot for every test below)

test('V2.2 reference: Ascent\'s gameplay facts', { timeout: 300000 }, async () => {
    const r = await boot({ quality: 'low', file: 'archive/versions/(V2.2) valorant-fps.html' });
    ref = await r.evaluate(GAMEPLAY_FACTS);
    assert.equal(ref.map, 'ascent');
    assert.ok(ref.pieces > 150 && ref.colliders > 150, JSON.stringify(ref));
    assert.deepEqual(r.errors, []);
});

test('Ascent at Medium: the polish laid out at load (drawn from High); pieces, surfaces, colliders, shot index, walk grid, tactics and sightlines are V2.2\'s', { timeout: 300000 }, async () => {
    g = await kit.bootHifi({ look: 'classic', quality: 'medium' });
    await g.frames(3);
    const facts = await g.evaluate(GAMEPLAY_FACTS);
    assert.deepEqual(facts, ref, 'nothing the arena does reaches gameplay data');
    const s = await g.evaluate(() => {
        const st = V23.arena._state();
        const m = V23.arena._meshes();
        const polish = new Set(m);
        return {
            st,
            meshes: m.map((x) => ({ mat: x.material === mapMaterial, cast: x.castShadow, inst: !!x.instanceColor, surf: !!x.geometry.attributes.aSurf, parent: x.parent && x.parent.parent === scene })),
            // no polish object is a collider, a shootable or in the shot index
            leaked: staticColliders.some((c) => polish.has(c.owner) || polish.has(c.piece)) || environmentShootables.some((p) => polish.has(p) || polish.has(p.proxy)),
            programs: [renderer.info.programs.length, perfTelemetry.programWatermark, perfTelemetry.firstUseStalls]
        };
    });
    assert.equal(s.st.on, true);
    assert.equal(s.st.tier, 1);
    assert.ok(s.st.medN >= 50, `jambs and lintel bands: ${s.st.medN} instances`);
    // design 15's fallback (the second review's render A/B: the frames batch +2.3% of a Medium render, mostly its one
    // draw call): the frames and bands are built at load on Medium but drawn from High up (test 7 checks them there)
    assert.ok(!s.st.medVisible && s.st.medCount === 0 && s.st.watchVisible, 'Medium: no polish batch drawn; the watch runs');
    assert.equal(s.st.watchHost, 'empty', 'the watch rides on the empty batch (count 0: no GL draw)');
    assert.equal(s.st.highVisible, false, 'the plinths and props wait for High');
    // every choke and doorway of design 11 has a frame on at least one face, both jambs on at least one
    const byId = {};
    for (const f of s.st.frames) (byId[f.id] = byId[f.id] || []).push(f);
    for (const id of ['aMain', 'mid', 'bMain', 'aDoorW', 'aDoorE', 'bDoorW', 'bDoorE', 'aLink', 'bLink', 'aLinkMouth', 'bLinkMouth', 'midWMouth', 'midEMouth']) {
        assert.ok(byId[id] && byId[id].some((f) => f.jambs === 2 && f.band), `${id} framed: ${JSON.stringify(byId[id])}`);
    }
    for (const m of s.meshes) assert.deepEqual(m, { mat: true, cast: false, inst: true, surf: true, parent: true }, 'on mapMaterial with the map attributes, no shadows');
    assert.equal(s.leaked, false);
    assert.deepEqual(s.st.tone.slice(0, 2), [1, 0], 'tone on, no bulbs on Medium');
    // design 15's fallback (the Medium A/B over 1%): the floor's contact shading and pools from High up; the bake itself
    // is made at load (the map build), so a later step to High (an automatic one mid-combat too) only sets uniforms
    assert.deepEqual([s.st.floor[0], s.st.floor[1]], [0, 0], 'no floor term on Medium');
    assert.equal(s.st.bakedSerial, s.st.mapSerial, 'the floor bake made at load on Medium');
    assert.equal(s.programs[0], s.programs[1]);
    assert.equal(s.programs[2], 0);
    // the ARENA block never builds map pieces or colliders
    const src = fs.readFileSync(GAME_FILE, 'utf8');
    const block = src.slice(src.indexOf('// ===== V2.3 BLOCK ARENA [WP11] ====='), src.indexOf('// ===== END V2.3 BLOCK ARENA ====='))
        .split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');   // its code (the comments name what it leaves alone)
    for (const word of ['createBox(', 'createCylinder(', 'registerMapPiece(', 'staticColliders.push', 'envShotIndex.insert', 'environmentShootables.push', 'MAP_PRESETS.ascent', '.surf =']) {
        assert.equal(block.indexOf(word), -1, `the ARENA block has no ${word}`);
    }
    assert.deepEqual(g.errors, []);
});

test('what reaches the screen: the tone on Medium; frames, contact shading, pools and glowing bulbs on High; the decal colour line tints marks and greys a reused item', { timeout: 600000 }, async () => {
    await kit.setLook(g, 'classic');
    await kit.clear(g);
    // The views below are of the map, and the bots are frozen wherever this load's clock stopped them: the rusher patrols a
    // 5 m circle round (-30, -37), where these views stand, and at some stops it is between the camera and the floor sampled
    // (the pools: about 3.1 s on that clock, every 12.6 s after; the wall's foot: about 3.9 s). All are moved far off, as
    // the kit's casts do
    await g.evaluate(() => {
        for (const e of enemyObjects) {
            if (!e.isActive || e.hit) continue;
            e.mesh.position.set(40, 0, -40);
            e.poseDirty = true;
            syncEnemyBroadphase(e);
        }
    });
    await g.frames(2);
    // Medium, A main's arch from the attackers' lane: the tone changes what is drawn; the frames wait for High
    const med = await g.evaluate((src) => {
        const { shot, look, diff } = (0, eval)('(' + src + ')')();
        const T = mapMaterial.userData.v23Tone.value, t0 = T.clone();
        const polish = V23.arena._meshes().slice(1), vis = polish.map((m) => m.visible);
        look(-31, 1.7, -37, -Math.PI / 2, -0.04);
        const full = shot();
        T.x = 0; const toneOff = shot(); T.copy(t0);
        polish.forEach((m) => { m.visible = false; }); const polishOff = shot(); polish.forEach((m, i) => { m.visible = vis[i]; });
        V23.arena.enabled = false; V23.arena.applyTier(); const off = shot();
        V23.arena.enabled = true; V23.arena.applyTier(); const back = shot();
        return { n: full.p.length / 4, tone: diff(full, toneOff), polish: diff(full, polishOff), off: diff(full, off), back: diff(full, back), tier: V23.arena._state().tier };
    }, SCREEN.toString());
    assert.equal(med.tier, 1);
    assert.ok(med.tone > med.n * 0.1, `the tone reaches the walls (${med.tone} of ${med.n} pixels change)`);
    assert.equal(med.polish, 0, 'Medium: no frames or lintel bands drawn (design 15\'s fallback: High up)');
    assert.ok(med.off > med.n * 0.1, `enabled false: the tone goes (${med.off} pixels change)`);
    assert.equal(med.back, 0, 'enabled true again: the same picture');

    // the H32.4 colour line: a mark's layers in their tint while the item is still the mark's; a reused item grey
    const dec = await g.evaluate(() => {
        const lin = (hex) => linearColorFromHex(hex).toArray();
        const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-5);
        const placed = V23.arena.mark(-30, 0, 'frost', 0x9fd8ff);
        packDecalBatch();
        const mesh = effectBatches.decals.mesh, col = mesh.instanceColor.array, pool = objectPools.bulletImpacts;
        const slotOf = (item) => { let n = 0; for (const it of pool) { if (!it.inUse || !it.renderVisible) continue; if (it === item) return n; n++; } return -1; };
        const tinted = pool.filter((it) => it.inUse && it.tint !== undefined && it.tintSeq === it.acquireSequence);
        const drawn = tinted.map((it) => { const k = slotOf(it); return [k, near([col[k * 3], col[k * 3 + 1], col[k * 3 + 2]], lin(it.tint)), it.tint !== 0x333333]; });
        // reuse: the first tinted item goes back to the pool and is taken again (by the game's own getFromPool) as a plain decal
        const it = tinted[tinted.length - 1];
        releaseToPool(it, 'bulletImpacts');
        const taken = [];
        let got = null;
        while (taken.length < pool.length && got !== it) { got = getFromPool('bulletImpacts'); taken.push(got); }
        got.renderVisible = true; got.fadeOpacity = 0.8;
        for (const x of taken) if (x !== got) releaseToPool(x, 'bulletImpacts');
        packDecalBatch();
        const k = slotOf(got);
        const reused = [got === it, got.tint !== undefined, k >= 0 && near([col[k * 3], col[k * 3 + 1], col[k * 3 + 2]], lin(0x333333))];
        releaseToPool(got, 'bulletImpacts');
        packDecalBatch();
        return { placed, drawn, reused };
    });
    assert.equal(dec.placed, true);
    assert.ok(dec.drawn.length >= 2, `the mark's layers are in the pool (${JSON.stringify(dec.drawn)})`);
    for (const d of dec.drawn) assert.deepEqual(d.slice(1), [true, true], `a layer drawn in its tint (instanceColor slot ${d[0]})`);
    assert.deepEqual(dec.reused, [true, true, true], 'a reused item (its old tint still on it) draws V2.2\'s grey 0x333333');

    // High: the step only sets uniforms (the bake was made at load); then the floor's contact shading, the pools and the
    // bulbs each change what is drawn
    const b0 = await g.evaluate(() => V23.arena._state().bakes);
    await g.evaluate(() => setQualitySettings('high'));
    await g.frames(4);
    const hi = await g.evaluate((src) => {
        const { shot, look, diff, proj, lum } = (0, eval)('(' + src + ')')();
        const st = V23.arena._state();
        const T = mapMaterial.userData.v23Tone.value, Fl = floorMaterial.userData.v23Floor.value, t0 = T.clone(), f0 = Fl.clone();
        const out = { tier: st.tier, bakes: st.bakes, floorHD: floorHDUniform.value, f0: f0.toArray() };
        // the frames and lintel bands at A main's arch (the Medium list, drawn from High up), batch on and off
        look(-31, 1.7, -37, -Math.PI / 2, -0.04);
        const meds = V23.arena._meshes().slice(1, 1 + st.batches[0]);
        const framesOn = shot();
        meds.forEach((m) => { m.visible = false; }); const framesOff = shot(); meds.forEach((m) => { m.visible = true; });
        out.frames = [diff(framesOn, framesOff), framesOn.p.length / 4];
        // the warm pool in front of A main's arch (-23.4, -37) seen from the lane, pools on and off (contact shading kept)
        look(-30, 1.7, -37, -Math.PI / 2, -0.3);
        Fl.set(f0.x, f0.y, 0, 0); const poolOn = shot();
        Fl.set(f0.x, 0, 0, 0); const poolOff = shot();
        const pp = proj(-23.4, 0, -37, poolOn);
        out.pool = [lum(poolOn, pp, 3), lum(poolOff, pp, 3), diff(poolOn, poolOff)];
        // the contact shading at the wall's foot (-22.3, -40), on and off (no pools)
        Fl.set(0, 0, 0, 0); const aoOff = shot();
        Fl.set(f0.x, 0, 0, 0); const aoOn = shot();
        const pa = proj(-22.3, 0, -40, aoOn);
        out.ao = [lum(aoOn, pa, 3), lum(aoOff, pa, 3), diff(aoOn, aoOff)];
        Fl.copy(f0);
        // a lamp's bulb from 2.5 m in front of its wall, glow on and off (the first lamps; the best of them)
        out.bulb = null;
        const lamps = V23.arena._lamps();
        for (let i = 0; i < Math.min(6, lamps.length); i++) {
            const [x, y, z, nx, nz] = lamps[i];
            camera.position.set(x + nx * 2.5, 1.7, z + nz * 2.5); camera.lookAt(x, y, z); camera.updateMatrixWorld();
            const on = shot();
            T.y = 0; const off = shot(); T.copy(t0);
            const pb = proj(x, y, z, on), d = [lum(on, pb, 1), lum(off, pb, 1), diff(on, off)];
            if (!out.bulb || d[0] - d[1] > out.bulb[0] - out.bulb[1]) out.bulb = d;
        }
        return out;
    }, SCREEN.toString());
    assert.equal(hi.tier, 2);
    assert.ok(hi.frames[0] > hi.frames[1] * 0.005, `High: the frames and lintel bands are drawn (${hi.frames[0]} pixels)`);
    assert.equal(hi.bakes, b0, 'the step to High baked nothing (the load-time bake serves it)');
    assert.equal(hi.floorHD, 0, 'High Detail off: the arena\'s own contact shading applies');
    assert.ok(hi.f0[0] > 0 && hi.f0[1] > 0, `the floor term on at High (${hi.f0})`);
    assert.ok(hi.pool[0] > hi.pool[1] * 1.5 && hi.pool[0] - hi.pool[1] > 20, `the floor in front of A main's arch is brighter with the pools (${hi.pool})`);
    assert.ok(hi.ao[0] < hi.ao[1] && hi.ao[2] > 1000, `the floor at the wall's foot is darker with the contact shading (${hi.ao})`);
    assert.ok(hi.bulb, 'the High batch has lamps');
    assert.ok(hi.bulb[0] > 200 && hi.bulb[0] - hi.bulb[1] > 60, `a bulb glows (luminance ${hi.bulb[0].toFixed(1)} against ${hi.bulb[1].toFixed(1)} without; ${hi.bulb[2]} pixels change)`);
    await g.evaluate(() => setQualitySettings('medium'));
    await g.frames(3);
    const [programs, watermark, stalls] = await programState(g.page);
    assert.equal(programs, watermark);
    assert.equal(stalls, 0);
    assert.deepEqual(g.errors, []);
});

test('the floor bake (High): contact shading in .r, pools in .g on Ascent; the arena leaves no state on other maps (their pixels against V2.2: same.js --parts views)', { timeout: 600000 }, async () => {
    await g.evaluate(() => setQualitySettings('high'));
    await g.frames(4);
    const bake = await g.evaluate(() => {
        const img = floorAOTexture.image, n = img.width, ext = FLOOR_AO_EXTENT, cell = ext * 2 / n;
        const at = (x, z, c) => img.data[(Math.floor((z + ext) / cell) * n + Math.floor((x + ext) / cell)) * 4 + c];
        return {
            n, baked: V23.arena._state().bakedSerial === V23.arena._state().mapSerial, floor: V23.arena._state().floor,
            poolDoor: at(-23.4, -37, 1), poolFar: at(44, 0, 1), aoWall: at(-22.3, -40, 0)
        };
    });
    assert.equal(bake.n, 256);
    assert.equal(bake.baked, true);
    assert.ok(bake.floor[0] > 0 && bake.floor[1] > 0, 'contact shading and pools on (High)');
    assert.ok(bake.poolDoor > 100, `a warm pool in front of A main's arch (.g ${bake.poolDoor})`);
    assert.equal(bake.poolFar, 0, 'no pool far from doorways and lamps');
    assert.ok(bake.aoWall < 200, `contact shading at a wall's foot (.r ${bake.aoWall})`);

    for (const map of ['bind', 'haven', 'icebox', 'lotus', 'split', 'skyline']) {
        await g.evaluate((m) => tacticalDirector.cycleMapPreset(m), map);
        await g.frames(2);
        const r = await g.evaluate(() => {
            const st = V23.arena._state();
            const shot = () => {
                camera.position.set(0, 1.7, 30); camera.rotation.set(-0.08, 0, 0, 'YXZ'); camera.updateMatrixWorld();
                if (renderer.shadowMap.enabled && !shadowManager.suspended) renderer.shadowMap.needsUpdate = true;
                renderer.setRenderTarget(null); renderer.clear(); renderer.render(scene, camera);
                const gl = renderer.getContext(), px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
                gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
                return px;
            };
            const on = shot();
            V23.arena.enabled = false; V23.arena.applyTier();
            const off = shot();
            V23.arena.enabled = true; V23.arena.applyTier();
            let diff = 0;
            for (let i = 0; i < on.length; i++) if (on[i] !== off[i]) diff++;
            return { on: st.on, tone: st.tone, floor: st.floor, med: st.medVisible, high: st.highVisible, diff, map: game.mapPreset };
        });
        assert.equal(r.map, map);
        assert.deepEqual([r.on, r.tone, r.floor, r.med, r.high], [false, [0, 0, 0, 0], [0, 0, 0, 0], false, false], `${map}: the arena is off`);
        // (no arena state: the same picture with the arena on and off; that both equal V2.2's, the untaken shader branches
        // included, is what same.js --parts views proves by rendering both builds)
        assert.equal(r.diff, 0, `${map}: the arena leaves no state (pixels identical with it on and off)`);
    }
    await g.evaluate(() => tacticalDirector.cycleMapPreset('ascent'));
    await g.frames(3);
    const back = await g.evaluate(() => { const s = V23.arena._state(); return [s.on, s.bakedSerial === s.mapSerial, s.floor[0] > 0 && s.floor[1] > 0]; });
    assert.deepEqual(back, [true, true, true], 'back on Ascent: baked again, on');
    await g.evaluate(() => setQualitySettings('medium'));
    await g.frames(3);
    const [programs, watermark, stalls] = await programState(g.page);
    assert.equal(programs, watermark);
    assert.equal(stalls, 0);
    assert.deepEqual(g.errors, []);
});

test('frost and scorch marks in Classic: groundZone, blast and wall casts; within the cap; gone under High Fidelity; none on Low', { timeout: 900000 }, async () => {
    // fx: the signature particles tried (emitted, or none because nothing of the game's own was alive to ride on)
    const marks = () => g.evaluate(() => { const s = V23.arena._state(); return { marks: s.marks, made: s.marksMade, tinted: s.tinted, kinds: s.markKinds, cap: s.markCap, fx: s.fxBursts + s.fxQuiet }; });
    const waitMade = (n) => g.page.waitForFunction((n) => V23.arena._state().marksMade >= n, n, { timeout: 300000, polling: 100 });
    await kit.clear(g);
    let m0 = await marks();
    // a ground zone (Phoenix's fire: scorch), a wall (Sage's ice: frost) and a blast (Raze's paint shell: scorch)
    for (const [key, kind] of [['phoenix.c', 'scorch:molly'], ['sage.c', 'frost:wall'], ['raze.e', 'scorch:flash']]) {
        assert.equal(await kit.cast(g, key), null);
        await waitMade(m0.made + 1);
        const m = await marks();
        assert.ok(m.kinds.indexOf(kind) >= 0, `${key}: a ${kind} mark (${JSON.stringify(m.kinds)})`);
        // V2.3 (lane, review 1): 3 layers a mark on Medium too (was 2)
        assert.ok(m.tinted >= 3 && m.tinted <= m.marks * 3, `${key}: 3 tinted pool items per mark on Medium (${m.tinted} for ${m.marks})`);
        assert.ok(m.fx > m0.fx, `${key}: signature particles tried`);
        m0 = m;
    }
    // the hold: while Sage's wall is out (game time stands still inside one evaluate) its mark keeps every layer's
    // opacity, through 3 s of 100 ms frames and then one 6 s gap (a tab-away or a hitch), each step the pool's own fade
    // (updatePooledEffects, as animate runs it before the render) and then the watch, on a stubbed real clock
    const hold = await g.evaluate(() => {
        const real = performance.now.bind(performance);
        let t = real();
        performance.now = () => t;
        const at = () => { const s = V23.arena._state(), k = s.markKinds.indexOf('frost:wall'); return { k, live: s.markLive[k], layers: s.markLayers[k] }; };
        try {
            const out = { before: at() };
            for (let i = 0; i < 30; i++) { t += 100; updatePooledEffects(t); V23.arena._watch(); }
            out.frames = at();
            t += 6000; updatePooledEffects(t); V23.arena._watch();
            out.gap = at();
            return out;
        } finally { performance.now = real; }
    });
    assert.ok(hold.before.k >= 0 && hold.before.live === true, `the wall's mark, its wall still out (${JSON.stringify(hold.before)})`);
    roundMark(hold.before.layers, 3, 'Medium frost');   // V2.3 (lane): 3 layers on Medium (was 2)
    assert.ok(hold.before.layers.every((l) => l.fadeAt === 'hold'), 'held: no fade time while the wall is out');
    const alphas = (h) => h.layers && h.layers.map((l) => l && l.a);
    assert.deepEqual(alphas(hold.frames), alphas(hold.before), 'the layers keep their opacity through 3 s of frames');
    assert.deepEqual(alphas(hold.gap), alphas(hold.before), 'and through a 6 s gap between two frames');
    // the wall ends (the game's own update, kit.clear): the tail (0.7 s, each later layer 140 ms after the one before) starts at the
    // first watch that sees it gone, then the pool's fade takes the mark (the real clock stubbed again from there)
    await kit.clear(g);
    const fade = await g.evaluate(() => {
        const real = performance.now.bind(performance);
        let t = real();
        performance.now = () => t;
        const at = () => { const s = V23.arena._state(), k = s.markKinds.indexOf('frost:wall'); return { k, live: s.markLive[k], layers: s.markLayers[k] }; };
        try {
            const out = { ended: at(), t: t, steps: 0 };
            while (at().k >= 0 && out.steps < 100) { t += 50; updatePooledEffects(t); V23.arena._watch(); out.steps++; }
            out.gone = at().k < 0;
            return out;
        } finally { performance.now = real; }
    });
    if (fade.ended.k >= 0) {
        assert.equal(fade.ended.live, false, 'the wall is gone');
        // V2.3 (lane): layer j's tail 140 ms x j after the first (the bound per layer; it was 700 + 140 for both of Medium's 2)
        assert.ok(fade.ended.layers.every((l, j) => l === null || (typeof l.fadeAt === 'number' && l.fadeAt <= fade.t + 700 + 140 * j + 1)), `the tail started (${JSON.stringify(fade.ended.layers)})`);
    }
    // (0.7 s tail, the last layer 2 x 140 ms later (V2.3 (lane): 3 layers), then 0.2 / 0.05 steps of 200 ms: about
    // 1.8 s, at most 2.3 s, 46 steps of 50 ms)
    assert.ok(fade.gone && fade.steps <= 46, `the mark fades after the wall ends (${fade.steps} steps of 50 ms)`);
    m0 = await marks();
    // the cap: at most min(4, maxDecals / 3) marks, also with a lower decal setting
    for (let i = 0; i < 3; i++) { assert.equal(await kit.cast(g, 'raze.e'), null); await waitMade(m0.made + 1); m0 = await marks(); }
    assert.ok(m0.marks <= 4 && m0.cap === 4, `at most 4 marks (${m0.marks}, cap ${m0.cap})`);
    await g.evaluate(() => { window.__decals = adaptiveSettings.maxDecals; adaptiveSettings.maxDecals = 6; });
    for (let i = 0; i < 2; i++) { assert.equal(await kit.cast(g, 'raze.e'), null); await waitMade(m0.made + 1); m0 = await marks(); }
    assert.ok(m0.marks <= 2 && m0.cap === 2, `maxDecals 6: at most 2 marks (${m0.marks})`);
    const active = await g.evaluate(() => [adaptiveSettings.activeDecals.length, adaptiveSettings.maxDecals]);
    await g.frames(2);
    assert.ok((await g.evaluate(() => adaptiveSettings.activeDecals.length)) <= 6, `the decal cap holds (${active})`);
    await g.evaluate(() => { adaptiveSettings.maxDecals = window.__decals; });
    // High Fidelity draws its own: the marks go and no new one comes (the baseline taken once it draws, after the
    // paint shells' late clusters)
    await kit.clear(g);
    await kit.setLook(g, 'hifi');
    await g.frames(2);
    let h = await marks();
    assert.deepEqual([h.marks, h.tinted], [0, 0], 'no marks under High Fidelity');
    assert.equal(await kit.cast(g, 'phoenix.c'), null);
    await kit.waitGame(g, 2300);
    const h2 = await marks();
    assert.equal(h2.made, h.made, 'High Fidelity claims the cast: no mark');
    await kit.setLook(g, 'classic');
    await kit.clear(g);
    // Low: none of the arena (and the decal colour line back to grey for every item)
    await g.evaluate(() => setQualitySettings('low'));
    await g.frames(3);
    const low = await g.evaluate(() => { const s = V23.arena._state(); return [s.on, s.medVisible, s.highVisible, s.tone, s.floor, s.marks, s.tinted]; });
    assert.deepEqual(low, [false, false, false, [0, 0, 0, 0], [0, 0, 0, 0], 0, 0]);
    const made = (await marks()).made;
    assert.equal(await kit.cast(g, 'phoenix.c'), null);
    await kit.waitGame(g, 2300);
    assert.equal((await marks()).made, made, 'no mark on Low');
    await g.evaluate(() => setQualitySettings('medium'));
    await g.frames(3);
    const [programs, watermark, stalls] = await programState(g.page);
    assert.equal(programs, watermark);
    assert.equal(stalls, 0);
    assert.deepEqual(g.errors, []);
});

test('brief lights at release keys without a light of their own and at bot pops; particles seeded (no Math.random)', { timeout: 600000 }, async () => {
    await kit.setLook(g, 'classic');
    await kit.clear(g);
    const r = await g.evaluate(() => {
        const out = {};
        // one still moment on a stubbed real clock: the watch steps by hand (the frame loop runs between evaluates only)
        const real = performance.now.bind(performance);
        let t = real() + 10000;
        let draws = 0;
        const mr = Math.random;
        // Math.random counted only while the arena's own code runs
        const counted = (fn) => { Math.random = function () { draws++; return mr(); }; try { return fn(); } finally { Math.random = mr; } };
        const watch = () => counted(() => V23.arena._watch());
        performance.now = () => t;
        try {
            agentSystem.selectAgent('sage');
            if (castFX.active) { castFX.active = null; castFX.hide(); }
            watch();   // the watch lets go of any clip it followed before
            const lights0 = abilityLights.flashes.length;
            const s0 = V23.arena._state();
            castFX.start('cast', 0x38f6ff, 'sage.q');
            watch();
            t += 30;  watch();   // before the release key: no light yet
            out.early = V23.arena._state().lights - s0.lights;
            // past the key at p 0.13 of the clip (620 ms; since V2.7.1 the agent's own cast length, 420-920 ms)
            t = castFX.active.start + 0.13 * castFX.active.dur + 2;  watch();
            const s1 = V23.arena._state();
            out.release = s1.lights - s0.lights;
            out.flash = abilityLights.flashes.length - lights0;
            out.flashLife = abilityLights.flashes.length ? abilityLights.flashes[abilityLights.flashes.length - 1].life : 0;
            // a cast whose ability lit its own light first (at your hand): no extra light
            t += 1000;
            castFX.start('cast', 0x38f6ff, 'sage.c');
            watch();
            const cp = camera.position;
            abilityLights.flash(cp.x + 0.5, cp.y - 0.4, cp.z, 0xffffff, 4, 1, 300);
            t += 122; watch();
            const s1b = V23.arena._state();
            out.ownLight = [s1b.lights - s1.lights, s1b.ownLight - s1.ownLight];
            // a flash born meanwhile 20 m away (a bot's pop, a far impact) is not the cast's own: the release key lights
            t += 1000;
            castFX.start('cast', 0x38f6ff, 'sage.e');
            watch();
            abilityLights.flash(cp.x + 20, 1, cp.z, 0xffffff, 6, 2, 240);
            t += 122; watch();
            const s2 = V23.arena._state();
            out.farLight = [s2.lights - s1b.lights, s2.ownLight - s1b.ownLight];
            // an ultimate keeps its own release light
            t += 2000;
            castFX.start('ult', 0x38f6ff, 'sage.x');
            watch(); t += 400; watch();
            out.ult = V23.arena._state().lights - s2.lights;
            // a scripted mark (the API): seeded, tinted
            const s3 = V23.arena._state();
            out.mark = counted(() => V23.arena.mark(-30, 0, 'frost'));
            const s4 = V23.arena._state();
            out.markFx = (s4.fxBursts + s4.fxQuiet) - (s3.fxBursts + s3.fxQuiet);
            // the same with a game particle alive to ride on: on Medium still none (High up: design 15's fallback)
            fxKit._emit(fxKit.parts, FX_KIND.spark, -30, 1, 4, 0, 1, 0, 0xffffff, 0.5, 0.1, 0.05, 1, 1, 0);
            out.mark2 = counted(() => V23.arena.mark(-30, 4, 'scorch'));
            out.markFx2 = V23.arena._state().fxBursts - s4.fxBursts;
        } finally {
            performance.now = real;
            Math.random = mr;
            if (castFX.active) { castFX.active = null; castFX.hide(); }
        }
        out.draws = draws;
        return out;
    });
    assert.equal(r.early, 0, 'no light before the release key');
    assert.equal(r.release, 1, 'one light at the release key');
    assert.equal(r.flash, 1, 'through abilityLights.flash');
    assert.ok(r.flashLife > 0 && r.flashLife <= 250, `at most 250 ms (${r.flashLife})`);
    assert.deepEqual(r.ownLight, [0, 1], 'a cast with its own light gets none');
    assert.deepEqual(r.farLight, [1, 0], 'a far flash in the same moment does not count as the cast\'s own');
    assert.equal(r.ult, 0, 'the ultimate keeps its own release light');
    assert.equal(r.mark, true);
    assert.equal(r.markFx, 1, 'signature particles tried with the mark');
    assert.deepEqual([r.mark2, r.markFx2], [true, 0], 'no signature particles on Medium (design 15\'s fallback: High up), a game particle alive or not');
    assert.equal(r.draws, 0, 'no Math.random in lights, marks or particles');

    // bot pops: a flash hazard and a mortar, out of the player's reach, popped by the game's own update (pool slots 4
    // and 5; each call pops them again with a new start)
    const pops = () => g.evaluate(() => {
        const st = V23.arena._state();
        const now = gameNow(), pool = tacticalDirector.botHazardsPool;
        const put = (hz, type, x, z) => {
            Object.assign(hz, { inUse: true, type, x, y: 0.1, z, radius: 3.8, startTime: now, detonateAt: now + 50, endTime: now + 6000, detonated: false, lastTickAt: now });
            hz.group.position.set(x, 0.1, z); hz.group.visible = true;
        };
        // (within the arena's 30 m pop-light range of the player at the kit's spot (0, 22), outside the flash's 17.5 m
        // blind check and the mortar's reach)
        const cc = characterController;
        put(pool[4], 'flash', cc.position.x + 20, cc.position.z - 14);
        put(pool[5], 'mortar', cc.position.x - 20, cc.position.z - 12);
        pool[5].endTime = now + 20000;   // (it burns past the Medium tail check below, which ends it by hand)
        return { pops: st.pops, lights: st.lights, made: st.marksMade };
    });
    const popped = async (p0) => {
        await g.page.waitForFunction((p0) => V23.arena._state().pops >= p0.pops + 2, p0, { timeout: 300000, polling: 100 });
        return g.evaluate(() => { const s = V23.arena._state(); return { pops: s.pops, lights: s.lights, made: s.marksMade, kinds: s.markKinds, tier: s.tier }; });
    };
    // Medium: the pops are seen and the armed mortar scorches; no light (design 15's fallback: the pops' lights from High)
    let p0 = await pops();
    let p1 = await popped(p0);
    assert.equal(p1.tier, 1);
    assert.equal(p1.lights, p0.lights, 'no pop light on Medium');
    assert.ok(p1.made >= p0.made + 1 && p1.kinds.indexOf('scorch:hazard') >= 0, `the armed mortar scorches (${JSON.stringify(p1.kinds)})`);
    // its mark is held while the mortar burns, and fades after it ends: exactly the 0.7 s tail (each later layer 140 ms
    // after the one before) from the watch that sees it gone, then the pool's own steps (a stubbed real clock; game time stands still)
    const tail = await g.evaluate(() => {
        const real = performance.now.bind(performance);
        let t = real();
        performance.now = () => t;
        const at = () => { const s = V23.arena._state(), k = s.markKinds.lastIndexOf('scorch:hazard'); return { k, live: s.markLive[k], layers: s.markLayers[k] }; };
        const step = (ms) => { for (let e = 0; e < ms; e += 50) { t += 50; updatePooledEffects(t); V23.arena._watch(); } };
        try {
            const out = { held0: at() };
            step(2000);
            out.held1 = at();
            // the game ends the hazard as tacticalDirector.updateBotAbilities does at its endTime
            const hz = tacticalDirector.botHazardsPool[5];
            hz.inUse = false; hz.group.visible = false;
            V23.arena._watch();
            out.ended = at(); out.t0 = t;
            step(650);
            out.inTail = at();
            step(2000);
            out.after = at();
            return out;
        } finally { performance.now = real; }
    });
    const alphas = (h) => h.layers && h.layers.map((l) => l && l.a);
    assert.ok(tail.held0.k >= 0 && tail.held0.live === true && tail.held0.layers.every((l) => l && l.fadeAt === 'hold'), `held while the mortar burns (${JSON.stringify(tail.held0)})`);
    roundMark(tail.held0.layers, 3, 'Medium scorch');   // V2.3 (lane): 3 layers on Medium (was 2)
    assert.deepEqual(alphas(tail.held1), alphas(tail.held0), 'the layers keep their opacity for 2 s of frames');
    assert.equal(tail.ended.live, false);
    assert.ok(tail.ended.layers.every((l, j) => typeof l.fadeAt === 'number' && Math.abs(l.fadeAt - (tail.t0 + 700 + 140 * j)) < 1e-6),
        `the tail starts at the watch that sees the mortar end (${JSON.stringify(tail.ended.layers)}, t ${tail.t0})`);
    assert.deepEqual(alphas(tail.inTail), alphas(tail.held0), 'no fade within the tail');
    assert.equal(tail.after.k, -1, 'then the pool fades the mark out');

    // High: the particles' upload rule (design 15): fxKit uploads a pool's whole buffers every frame one of its
    // particles lives, so the signature particles only ride on the game's own: none while nothing of the game's lives,
    // and none outliving it; and a light at each pop
    await kit.clear(g);
    await g.evaluate(() => setQualitySettings('high'));
    await g.frames(3);
    const fx = await g.evaluate(() => {
        const alive = (pool) => pool.filter((p) => p.alive);
        const horizon = (pool) => alive(pool).reduce((h, p) => Math.max(h, p.life - p.t), 0);
        for (const p of fxKit.parts) p.alive = false;
        for (const p of fxKit.smokes) p.alive = false;
        const out = { tier: V23.arena._state().tier };
        const s0 = V23.arena._state();
        V23.arena.mark(-30, 0, 'scorch');
        const s1 = V23.arena._state();
        out.quiet = [s1.fxQuiet - s0.fxQuiet, s1.fxBursts - s0.fxBursts, alive(fxKit.parts).length, alive(fxKit.smokes).length];
        out.layers = s1.markLayers[s1.markLayers.length - 1];
        // one game spark of 0.5 s: the embers come, the soot does not (no game smoke alive), and none lives longer
        const gp = fxKit._emit(fxKit.parts, FX_KIND.spark, -30, 1, 2, 0, 1, 0, 0xffffff, 0.5, 0.1, 0.05, 1, 1, 0);
        const h0 = horizon(fxKit.parts);
        // (Math.random counted while the arena's code runs: the particles draw only from its seeded stream)
        const mr = Math.random;
        let draws = 0;
        Math.random = function () { draws++; return mr(); };
        try { V23.arena.mark(-30, 2, 'scorch'); } finally { Math.random = mr; }
        out.draws = draws;
        const s2 = V23.arena._state();
        out.ride = [s2.fxBursts - s1.fxBursts, alive(fxKit.parts).length > 1, horizon(fxKit.parts) <= h0 + 1e-9, alive(fxKit.smokes).length];
        // they end with it: the frame its last game particle dies, the pool has nothing alive (no upload of its own)
        let frames = 0;
        while (gp.alive && frames < 200) { fxKit.update(1 / 60, performance.now()); frames++; }
        out.end = [frames, alive(fxKit.parts).length, fxKit.add.count];
        return out;
    });
    assert.equal(fx.tier, 2);
    roundMark(fx.layers, 3, 'High scorch');   // 3 layers on High, 15 degrees apart
    assert.deepEqual(fx.quiet, [1, 0, 0, 0], 'nothing of the game\'s alive: no signature particle');
    assert.deepEqual(fx.ride, [1, true, true, 0], 'with a game spark alive: embers held to its life, no soot');
    assert.equal(fx.draws, 0, 'the particles are seeded (no Math.random)');
    assert.ok(fx.end[0] >= 29 && fx.end[0] <= 31 && fx.end[1] === 0 && fx.end[2] === 0, `they end with the game's spark (${fx.end})`);
    p0 = await pops();
    p1 = await popped(p0);
    assert.equal(p1.tier, 2);
    assert.ok(p1.lights >= p0.lights + 2, 'High: a light at each pop');
    // a pop 40 m from the camera (past POP_LIGHT_M, 30 m) is seen, but lights nothing and sparks nothing
    const far0 = await g.evaluate(() => {
        const st = V23.arena._state(), now = gameNow(), hz = tacticalDirector.botHazardsPool[4], cp = camera.position;
        const x = cp.x + 24, z = cp.z - 32;
        Object.assign(hz, { inUse: true, type: 'flash', x, y: 0.1, z, radius: 3.8, startTime: now, detonateAt: now + 50, endTime: now + 6000, detonated: false, lastTickAt: now });
        hz.group.position.set(x, 0.1, z); hz.group.visible = true;
        return { pops: st.pops, lights: st.lights, fx: st.fxBursts + st.fxQuiet, d: Math.hypot(24, 32) };
    });
    await g.page.waitForFunction((n) => V23.arena._state().pops >= n, far0.pops + 1, { timeout: 300000, polling: 100 });
    const far1 = await g.evaluate(() => {
        const s = V23.arena._state(), hz = tacticalDirector.botHazardsPool[4], cp = camera.position;
        return { lights: s.lights, fx: s.fxBursts + s.fxQuiet, d: Math.hypot(hz.x - cp.x, hz.z - cp.z) };
    });
    assert.ok(far1.d > 35, `the pop is ${far1.d.toFixed(1)} m from the camera`);
    assert.deepEqual([far1.lights, far1.fx], [far0.lights, far0.fx], 'a far pop: no light, no signature particles');
    await kit.clear(g);
    await g.evaluate(() => setQualitySettings('medium'));
    await g.frames(3);
    // a pop while the arena is off is not acted on when it comes back on (no late light, spark or scorch): the same
    // hazard slot pops again with the arena off, then the arena turns on
    await kit.clear(g);
    await g.frames(2);
    const q0 = await g.evaluate(() => {
        V23.arena.enabled = false; V23.arena.applyTier();
        const now = gameNow(), hz = tacticalDirector.botHazardsPool[4], cc = characterController;
        Object.assign(hz, { inUse: true, type: 'flash', x: cc.position.x + 20, y: 0.1, z: cc.position.z - 14, radius: 3.8, startTime: now, detonateAt: now + 50, endTime: now + 6000, detonated: false, lastTickAt: now });
        hz.group.position.set(hz.x, 0.1, hz.z); hz.group.visible = true;
        const s = V23.arena._state();
        return { pops: s.pops, lights: s.lights };
    });
    await g.page.waitForFunction(() => tacticalDirector.botHazardsPool[4].detonated, null, { timeout: 300000, polling: 100 });
    await g.evaluate(() => { V23.arena.enabled = true; V23.arena.applyTier(); settingsManager.applyAtmosphereTheme(); });
    await g.frames(4);
    const q1 = await g.evaluate(() => { const s = V23.arena._state(); return { pops: s.pops, lights: s.lights, primed: s.primed, on: s.on }; });
    assert.deepEqual(q1, { pops: q0.pops, lights: q0.lights, primed: true, on: true }, 'a pop from the off time is noted, not lit');
    await kit.clear(g);
    const [programs, watermark, stalls] = await programState(g.page);
    assert.equal(programs, watermark);
    assert.equal(stalls, 0);
    assert.deepEqual(g.errors, []);
});

test('High props, Competitive caps and the auto-quality fog fix', { timeout: 600000 }, async () => {
    await g.evaluate(() => setQualitySettings('high'));
    await g.frames(4);
    const hi = await g.evaluate(() => { const s = V23.arena._state(); return { tier: s.tier, high: s.highVisible, highN: s.highN, lamps: s.lamps, tone: s.tone, med: s.medVisible, medN: s.medN, medCount: s.medCount, host: s.watchHost }; });
    assert.equal(hi.tier, 2);
    assert.ok(hi.med && hi.medCount === hi.medN, 'the frames and lintel bands on High (design 15\'s fallback)');
    assert.equal(hi.host, 'frames', 'the watch rides on the frames batch (no draw of its own)');
    assert.equal(hi.high, true, 'quoins, awnings, lamps and planters on High');
    assert.ok(hi.highN >= 100 && hi.lamps >= 10, `High plinths and props ${hi.highN}, lamps ${hi.lamps}`);
    assert.ok(hi.tone[0] === 1 && hi.tone[1] > 0, 'the bulbs glow');

    // the first signature particle of a frost mark (a game spark alive to ride on): its a0 (daylight 0.85)
    const sigA0 = () => g.evaluate(() => {
        for (const p of fxKit.parts) p.alive = false;
        for (const p of fxKit.smokes) p.alive = false;
        fxKit._emit(fxKit.parts, FX_KIND.spark, -30, 1, 2, 0, 1, 0, 0xffffff, 0.5, 0.1, 0.05, 1, 1, 0);
        const i0 = fxKit.nextAdd;
        const placed = V23.arena.mark(-30, 2, 'frost');
        const p = fxKit.parts[i0];
        const out = { placed, alive: p.alive, kind: p.kind, a0: p.a0, comp: V23.arena._state().comp };
        for (const q of fxKit.parts) q.alive = false;
        return out;
    });
    const dayA0 = await sigA0();
    // Competitive: tone x0.5, pools x0.5, bulbs x0.6, particle alpha x0.5; the theme's fog 0.0012
    const comp = await g.evaluate(() => {
        const before = V23.arena._state();
        game.userSettings.atmosphereMode = 'competitive';
        settingsManager.applyAtmosphereTheme();
        const s = V23.arena._state();
        return { before: [before.tone, before.floor], after: [s.tone, s.floor], comp: s.comp, fog: scene.fog.density };
    });
    assert.equal(comp.comp, true);
    assert.equal(comp.after[0][0], comp.before[0][0] * 0.5, 'tone x0.5');
    assert.ok(Math.abs(comp.after[0][1] - comp.before[0][1] * 0.6) < 1e-6, 'bulb glow x0.6');
    assert.ok(comp.before[1][1] > 0, 'pools on High');
    assert.equal(comp.after[1][1], comp.before[1][1] * 0.5, 'pools x0.5');
    assert.equal(comp.after[1][0], comp.before[1][0], 'contact shading kept');
    assert.equal(comp.fog, 0.0012);
    const compA0 = await sigA0();
    assert.ok(dayA0.placed && dayA0.alive && dayA0.kind === compA0.kind && compA0.placed && compA0.alive && !dayA0.comp && compA0.comp, JSON.stringify([dayA0, compA0]));
    assert.ok(dayA0.a0 > 0.8, `the daylight glint's alpha (${dayA0.a0})`);
    assert.equal(compA0.a0, dayA0.a0 * 0.5, 'signature particle alpha x0.5 in Competitive');

    // an automatic quality step keeps 0.0012 (V2.2 put the profile's fog back); a manual step is V2.2's
    const fog = await g.evaluate(() => {
        const out = {};
        applyGraphicsProfile('medium', 'auto');
        out.auto = scene.fog.density;
        applyGraphicsProfile('high', 'auto');
        out.auto2 = scene.fog.density;
        setQualitySettings('medium');
        out.manual = scene.fog.density;
        out.profile = GRAPHICS_PROFILES.medium.fogDensity;
        settingsManager.applyAtmosphereTheme();
        out.theme = scene.fog.density;
        // the debug override off: V2.2's auto step exactly
        V23.arena.enabled = false;
        settingsManager.applyAtmosphereTheme();
        applyGraphicsProfile('medium', 'auto');
        out.off = scene.fog.density;
        V23.arena.enabled = true;
        settingsManager.applyAtmosphereTheme();
        out.back = scene.fog.density;
        return out;
    });
    assert.deepEqual(fog, { auto: 0.0012, auto2: 0.0012, manual: 0.008, profile: 0.008, theme: 0.0012, off: 0.008, back: 0.0012 });
    await g.frames(2);
    assert.equal(await g.evaluate(() => scene.fog.density), 0.0012, 'weather keeps it');
    await g.evaluate(() => { game.userSettings.atmosphereMode = 'daylight'; settingsManager.applyAtmosphereTheme(); });
    const st = await g.evaluate(() => { const s = V23.arena._state(); return [s.comp, s.tone[0]]; });
    assert.deepEqual(st, [false, 1]);
    const [programs, watermark, stalls] = await programState(g.page);
    assert.equal(programs, watermark);
    assert.equal(stalls, 0);
    assert.deepEqual(g.errors, []);
});

test('the Ultra kit replaces the polish props and follows its Detail switch: never both, never neither', { timeout: 600000 }, async () => {
    // (the same 480x270 page: Ultra's programs were compiled by the boot's warm-up)
    assert.equal(await g.evaluate(() => ultraRealism.isSupported()), true, 'WebGL 2 here');
    const state = () => g.evaluate(() => {
        const s = V23.arena._state();
        return { kit: !!(ultraDecor.group && ultraDecor.group.visible), med: s.medVisible, high: s.highVisible, host: s.watchHost, ultraKit: s.ultraKit, on: s.on };
    });
    // the Detail switch alone (Settings > Video calls ultraRealism.refresh: no tier or atmosphere event)
    const detail = (on) => g.evaluate((on) => {
        game.userSettings.ultraFx = Object.assign({}, game.userSettings.ultraFx, { detail: on });
        ultraRealism.refresh();
    }, on);
    const KIT = { kit: true, med: false, high: false, host: 'empty', ultraKit: true, on: true };
    const POLISH = { kit: false, med: true, high: true, host: 'frames', ultraKit: false, on: true };
    await g.evaluate(() => { setQualitySettings('ultraRealism'); ultraPrep.finish(); });
    await g.frames(3);
    assert.deepEqual(await state(), KIT, 'Ultra Realism with Detail: its own kit, not the polish');
    await detail(false);
    await g.frames(2);
    assert.deepEqual(await state(), POLISH, 'Detail off: the polish comes back (a doorway never stays without a frame)');
    await detail(true);
    await g.frames(2);
    assert.deepEqual(await state(), KIT, 'Detail on again: the kit, the polish hidden');
    // a tier event while Detail is off, then Detail on: the polish goes (no overlap with the kit)
    await detail(false);
    await g.evaluate(() => { setQualitySettings('cinematic'); setQualitySettings('ultraRealism'); ultraPrep.finish(); });
    await g.frames(2);
    assert.deepEqual(await state(), POLISH, 'Ultra Realism entered with Detail off: the polish');
    await detail(true);
    await g.frames(2);
    assert.deepEqual(await state(), KIT, 'then Detail on: the kit alone');
    await g.evaluate(() => setQualitySettings('high'));
    await g.frames(3);
    assert.deepEqual(await state(), POLISH, 'High: the polish');
    const [programs, watermark, stalls] = await programState(g.page);
    assert.equal(programs, watermark);
    assert.equal(stalls, 0);
    assert.deepEqual(g.errors, []);
});
