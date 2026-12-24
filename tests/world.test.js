'use strict';
// V2.4: the World & Environment block (V24.world). Every map builds its world with no errors, no shader compiles after
// warm-up and no decor item that breaks the placement rules (the audit: nothing new to stand on or hide behind, no
// invisible walls, the mechanics kept clear); every switch and level changes the scene without compiles; Off hides it
// all; Competitive keeps V2.3's sky; a map switch leaves no meshes behind; the world's sound follows its switch and
// the ambience settings; Photo Mode's time of day is put back on exit and never saved.
// The pixel proof that World Detail OFF draws as V2.3 does is same.js --parts views (it renders both builds).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

const MAPS = ['ascent', 'bind', 'haven', 'icebox', 'lotus', 'split', 'skyline'];

test('every map: the world builds, passes the placement audit and compiles nothing after warm-up', { timeout: 900000 }, async () => {
    const { page, errors, frames } = await boot({ quality: 'high' });
    for (const id of MAPS) {
        await page.evaluate((id) => { tacticalDirector.cycleMapPreset(id); }, id);
        await frames(4);
        const r = await page.evaluate(() => {
            const a = V24.world.audit(), i = V24.world.info();
            const meshes = scene.children.filter((o) => o.name && o.name.indexOf('v24-') === 0);
            return { info: i, violations: a.violations, examples: a.examples, items: a.items, meshes: meshes.length, own: Object.keys(V24.world.meshes).length,
                     visible: meshes.filter((m) => m.visible).length, sky: V24.world.sky.visible, vista: !!V24.world.meshes.vista };
        });
        assert.equal(r.info.map, id, `${id}: the world is this map's`);
        assert.equal(r.info.error, null, `${id}: the build raised no error`);
        assert.ok(r.items > 500, `${id}: decor was placed (${r.items})`);
        assert.equal(r.violations, 0, `${id}: no decor item breaks the placement rules ${JSON.stringify(r.examples)}`);
        assert.equal(r.info.level, 3, `${id}: High is level 3`);
        // (V2.7.3 draws the distant vista with its own unlit material: one kind more, so one mesh and one call more)
        assert.ok(r.info.drawCalls <= 10 + (r.vista ? 1 : 0), `${id}: the world draws in at most 10 calls, and one for the vista (${r.info.drawCalls})`);
        // this map's meshes (one per material kind) + the sky, the motes and the warm-up rig: none left from the last map
        assert.equal(r.meshes, r.own + 3, `${id}: no world mesh left from the last map (${r.meshes} in the scene, ${r.own} this map's)`);
        assert.ok(r.own <= 9 + (r.vista ? 1 : 0), `${id}: one mesh per material kind (${r.own})`);
        assert.ok(r.sky, `${id}: the sky dome is up`);
        const [programs, watermark] = await programState(page);
        assert.equal(programs, watermark, `${id}: no shader compiles`);
    }
    assert.deepEqual(errors, []);
});

test('levels, switches, atmospheres and qualities change the world without compiles; Off hides it all', { timeout: 600000 }, async () => {
    const { page, errors, frames } = await boot({ quality: 'medium' });
    const [base] = await programState(page);
    const set = (k, v) => page.evaluate(([k, v]) => { game.userSettings[k] = v; V24.world.applySettings(); }, [k, v]);
    const tri = () => page.evaluate(() => { const g = V24.world.meshes.world.geometry; return g.drawRange.count; });
    const counts = {};
    for (const lv of ['low', 'medium', 'high', 'ultra']) {
        await set('worldDetail', lv);
        await frames(3);
        counts[lv] = await tri();
        assert.equal((await programState(page))[0], base, `World Detail ${lv}: no compiles`);
    }
    assert.ok(counts.low < counts.medium && counts.medium < counts.high && counts.high < counts.ultra, `each level draws more (${JSON.stringify(counts)})`);
    // Auto follows the graphics quality
    await set('worldDetail', 'auto');
    for (const [q, lv] of [['low', 1], ['medium', 2], ['high', 3], ['ultra', 4]]) {
        await page.evaluate((q) => setQualitySettings(q), q);
        await frames(3);
        assert.equal(await page.evaluate(() => V24.world.level), lv, `Auto on ${q} is level ${lv}`);
        assert.equal((await programState(page))[0], base, `quality ${q}: no compiles`);
    }
    // Each switch does something
    const vis = () => page.evaluate(() => { const o = {}; for (const k in V24.world.meshes) o[k] = V24.world.meshes[k].visible; o.sky = V24.world.sky.visible; o.motes = V24.world.motes.visible; o.mat = V24.world.matOn(); return o; });
    await page.evaluate(() => tacticalDirector.cycleMapPreset('lotus'));
    await frames(4);
    let v = await vis();
    assert.ok(v.veg && v.water && v.sky && v.motes && v.mat, `Lotus on Ultra: plants, water, sky, motes, materials ${JSON.stringify(v)}`);
    for (const [k, key] of [['worldVegetation', 'veg'], ['worldWater', 'water'], ['worldAtmos', 'sky'], ['worldParticles', 'motes'], ['worldMaterials', 'mat']]) {
        await set(k, 'off');
        await frames(2);
        assert.equal((await vis())[key], false, `${k} off hides ${key}`);
        await set(k, 'on');
        await frames(2);
        assert.equal((await vis())[key], true, `${k} on shows ${key}`);
    }
    // Near distance drops the far vista layer (V2.7.3 moved the vista layers from the world mesh to their own mesh)
    const farRange = () => page.evaluate(() => { const r = (V24.world.meshes.vista || V24.world.meshes.world).geometry.drawRange; return [r.start, r.start + r.count]; });
    const before = await farRange();
    await set('worldDistance', 'near');
    const near = await farRange();
    assert.ok(near[0] > before[0], `Near skips the far vista (${before} -> ${near})`);
    assert.equal(near[1], before[1], 'and draws the rest as before');
    await set('worldDistance', 'far');
    assert.deepEqual(await farRange(), before, 'Far draws it again');
    // World Animation: the world clock runs (sway, water, fans, clouds); off, it stops and the sway goes to zero
    const clock = () => page.evaluate(() => ({ t: V24U.uV24T.value, wind: V24U.uV24Wind.value.x, drift: V24.world.sky.material.uniforms.uDrift.value }));
    let c0 = await clock();
    await frames(6);
    let c1 = await clock();
    assert.ok(c1.t !== c0.t && c1.wind > 0 && c1.drift > 0, `World Animation on: the clock runs ${JSON.stringify([c0, c1])}`);
    await set('worldAnim', 'off');
    await frames(2);
    c0 = await clock();
    await frames(6);
    c1 = await clock();
    assert.ok(c1.t === c0.t && c1.wind === 0 && c1.drift === 0, `World Animation off: everything still ${JSON.stringify([c0, c1])}`);
    await set('worldAnim', 'on');
    // Atmospheres: every mode, no compiles; Competitive keeps V2.3's sky colour (no V2.4 look)
    for (const m of ['daylight', 'morning', 'afternoon', 'sunset', 'dawn', 'night', 'competitive', 'daylight']) {
        await page.evaluate((m) => { game.userSettings.atmosphereMode = m; settingsManager.applyAtmosphereTheme(); }, m);
        await frames(2);
        assert.equal((await programState(page))[0], base, `${m}: no compiles`);
        if (m === 'competitive') {
            const c = await page.evaluate(() => ({ bg: scene.background.getHex(), look: V24.world.look }));
            assert.equal(c.bg, 0x1e293b, 'Competitive keeps its clear sky');
            assert.equal(c.look, null, 'Competitive has no V2.4 look');
        }
    }
    // Off: nothing of the world is drawn
    await set('worldDetail', 'off');
    await frames(2);
    v = await vis();
    assert.ok(Object.keys(v).every((k) => v[k] === false), `Off hides everything ${JSON.stringify(v)}`);
    assert.equal((await programState(page))[0], base);
    assert.deepEqual(errors, []);
});

test('the world\'s sound follows World Audio and the ambience settings; Photo Mode\'s time of day is put back and never saved', { timeout: 300000 }, async () => {
    const { page, errors, frames } = await boot({ quality: 'low' });
    await page.evaluate(() => { game.userSettings.ambienceEnabled = true; game.userSettings.ambienceVolume = 80; tacticalDirector.cycleMapPreset('lotus'); });
    await frames(4);
    // Stand at a waterfall
    const fall = await page.evaluate(() => { const s = V24.world.snd; for (let i = 0; i < s.length; i += 4) if (s[i] === 2) return [s[i + 1], s[i + 3]]; return null; });
    assert.ok(fall, 'Lotus has waterfall sound points');
    await page.evaluate((f) => { characterController.position.set(f[0], 1.7, f[1]); }, fall);
    await page.waitForFunction(() => V24.world.audioInfo().built && V24.world.audioInfo().levels.water > 0.1, null, { timeout: 60000, polling: 100 });
    let a = await page.evaluate(() => V24.world.audioInfo());
    assert.ok(a.levels.wind > 0, 'wind plays');
    await page.evaluate(() => { game.userSettings.worldAudio = 'off'; V24.world.applySettings(); });
    await page.waitForFunction(() => { const l = V24.world.audioInfo().levels; return l.water === 0 && l.wind === 0; }, null, { timeout: 30000, polling: 100 });
    // Its voices go into the ambience bus, so Ambience off silences them with the rest
    assert.equal(await page.evaluate(() => { game.userSettings.ambienceEnabled = false; return ambientAudio._levels().amb; }), 0);
    // Photo Mode: a time of day while it is open, put back on exit, never saved
    const r = await page.evaluate(() => {
        game.userSettings.atmosphereMode = 'daylight'; settingsManager.applyAtmosphereTheme();
        const out = { bgDay: scene.background.getHex() };
        photoMode.enter();
        photoMode.setTime('night');
        out.during = game.userSettings.atmosphereMode;
        out.bgNight = scene.background.getHex();
        let saved = null;
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (k === settingsManager.LS_DATA_KEY) saved = JSON.parse(v); };
        const was = game.userSettings.localStorageEnabled;
        game.userSettings.localStorageEnabled = true;
        settingsManager.saveToStorage();
        game.userSettings.localStorageEnabled = was;
        Storage.prototype.setItem = orig;
        out.saved = saved && saved.atmosphereMode;
        photoMode.exit();
        out.after = game.userSettings.atmosphereMode;
        out.pending = V24.photoTod;
        return out;
    });
    assert.equal(r.during, 'night');
    assert.notEqual(r.bgNight, r.bgDay, 'the night sky while Photo Mode is open');
    assert.equal(r.saved, 'daylight', 'a save while it is open keeps the mode as set');
    assert.equal(r.after, 'daylight', 'exit puts the mode back');
    assert.equal(r.pending, null);
    const [programs, watermark] = await programState(page);
    assert.equal(programs, watermark);
    assert.deepEqual(errors, []);
});
