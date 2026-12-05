'use strict';
// V2.3 (WP11): Ascent as the V2.3 visual reference (design 11; the ARENA block). One V2.3 boot (plus a short V2.2 boot
// for the reference counts): the polish batch, the floor bake, the uniforms that leave every other map untouched, frost
// and scorch marks through the decal pool, the brief lights and seeded particles, the Competitive caps and the auto-fog
// fix, the tiers, and programs == watermark with no stalls throughout.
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

let ref = null;   // V2.2's facts on Ascent
let g = null;     // the V2.3 game (one boot for every test below)

test('V2.2 reference: Ascent\'s gameplay facts', { timeout: 300000 }, async () => {
    const r = await boot({ quality: 'low', file: '(V2.2) valorant-fps.html' });
    ref = await r.evaluate(GAMEPLAY_FACTS);
    assert.equal(ref.map, 'ascent');
    assert.ok(ref.pieces > 150 && ref.colliders > 150, JSON.stringify(ref));
    assert.deepEqual(r.errors, []);
});

test('Ascent at Medium: the polish batch is up; pieces, surfaces, colliders, shot index, walk grid, tactics and sightlines are V2.2\'s', { timeout: 300000 }, async () => {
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
    assert.ok(s.st.medVisible && s.st.medCount === s.st.medN && s.st.watchVisible, 'the Medium polish shows (and the watch runs)');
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
    // design 15's fallback (the Medium A/B over 1%): the floor's contact shading and pools, and their bake, from High up
    assert.deepEqual([s.st.floor[0], s.st.floor[1], s.st.bakedSerial], [0, 0, -1], 'no floor term or bake on Medium');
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

test('the floor bake (High): contact shading in .r, pools in .g on Ascent; every other map draws the same with the arena on and off', { timeout: 600000 }, async () => {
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
        assert.equal(r.diff, 0, `${map}: pixels identical with the arena on and off`);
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
    const marks = () => g.evaluate(() => { const s = V23.arena._state(); return { marks: s.marks, made: s.marksMade, tinted: s.tinted, kinds: s.markKinds, cap: s.markCap, fx: s.fxBursts }; });
    const waitMade = (n) => g.page.waitForFunction((n) => V23.arena._state().marksMade >= n, n, { timeout: 300000, polling: 100 });
    await kit.clear(g);
    let m0 = await marks();
    // a ground zone (Phoenix's fire: scorch), a wall (Sage's ice: frost) and a blast (Raze's paint shell: scorch)
    for (const [key, kind] of [['phoenix.c', 'scorch:molly'], ['sage.c', 'frost:wall'], ['raze.e', 'scorch:flash']]) {
        assert.equal(await kit.cast(g, key), null);
        await waitMade(m0.made + 1);
        const m = await marks();
        assert.ok(m.kinds.indexOf(kind) >= 0, `${key}: a ${kind} mark (${JSON.stringify(m.kinds)})`);
        assert.ok(m.tinted >= 2 && m.tinted <= m.marks * 2, `${key}: 2 tinted pool items per mark on Medium (${m.tinted} for ${m.marks})`);
        assert.ok(m.fx > m0.fx, `${key}: signature particles`);
        m0 = m;
    }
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
            t += 70;  watch();   // past p 0.13 of 620 ms
            const s1 = V23.arena._state();
            out.release = s1.lights - s0.lights;
            out.flash = abilityLights.flashes.length - lights0;
            out.flashLife = abilityLights.flashes.length ? abilityLights.flashes[abilityLights.flashes.length - 1].life : 0;
            // a cast whose ability lit its own light first: no extra light
            t += 1000;
            castFX.start('cast', 0x38f6ff, 'sage.c');
            watch();
            abilityLights.flash(0, 1, 0, 0xffffff, 4, 1, 300);
            t += 120; watch();
            const s2 = V23.arena._state();
            out.ownLight = [s2.lights - s1.lights, s2.ownLight - s1.ownLight];
            // an ultimate keeps its own release light
            t += 2000;
            castFX.start('ult', 0x38f6ff, 'sage.x');
            watch(); t += 400; watch();
            out.ult = V23.arena._state().lights - s2.lights;
            // a scripted mark (the API): seeded, tinted
            const s3 = V23.arena._state();
            out.mark = counted(() => V23.arena.mark(-30, 0, 'frost'));
            out.markFx = V23.arena._state().fxBursts - s3.fxBursts;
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
    assert.equal(r.ult, 0, 'the ultimate keeps its own release light');
    assert.equal(r.mark, true);
    assert.equal(r.markFx, 1, 'signature particles with the mark');
    assert.equal(r.draws, 0, 'no Math.random in lights, marks or particles');

    // bot pops: a flash hazard and a mortar, out of the player's reach, popped by the game's own update
    const p0 = await g.evaluate(() => {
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
        return { pops: st.pops, lights: st.lights, made: st.marksMade };
    });
    await g.page.waitForFunction((p0) => V23.arena._state().pops >= p0.pops + 2, p0, { timeout: 300000, polling: 100 });
    const p1 = await g.evaluate(() => { const s = V23.arena._state(); return { pops: s.pops, lights: s.lights, made: s.marksMade, kinds: s.markKinds }; });
    assert.ok(p1.lights >= p0.lights + 2, 'a light at each pop');
    assert.ok(p1.made >= p0.made + 1 && p1.kinds.indexOf('scorch:hazard') >= 0, `the armed mortar scorches (${JSON.stringify(p1.kinds)})`);
    await kit.clear(g);
    const [programs, watermark, stalls] = await programState(g.page);
    assert.equal(programs, watermark);
    assert.equal(stalls, 0);
    assert.deepEqual(g.errors, []);
});

test('High props, Competitive caps and the auto-quality fog fix', { timeout: 600000 }, async () => {
    await g.evaluate(() => setQualitySettings('high'));
    await g.frames(4);
    const hi = await g.evaluate(() => { const s = V23.arena._state(); return { tier: s.tier, high: s.highVisible, highN: s.highN, lamps: s.lamps, tone: s.tone }; });
    assert.equal(hi.tier, 2);
    assert.equal(hi.high, true, 'quoins, awnings, lamps and planters on High');
    assert.ok(hi.highN >= 100 && hi.lamps >= 10, `High plinths and props ${hi.highN}, lamps ${hi.lamps}`);
    assert.ok(hi.tone[0] === 1 && hi.tone[1] > 0, 'the bulbs glow');

    // Competitive: tone x0.5, pools x0.5, bulbs x0.6; the theme's fog 0.0012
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
