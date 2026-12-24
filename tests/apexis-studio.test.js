// APEXIS Studio in the built file: the brief's acceptance run through the Studio's own controls,
// recovery of unsaved work, project files, and imported assets.
//
// "Test hook" means window.apexisStudio (#test) or the playing app: it reads state, and where
// noted places the player and points the view. Editing, moving, firing and menus go through the
// same input a user gives.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { boot, closeBrowser, load } = require('./apexis-harness.js');

const OUT = path.join(__dirname, 'out', 'apexis', 'studio.html');
const VIEW = { width: 1280, height: 720 };
const temps = [];
const temp = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apexis-studio-')); temps.push(dir); return dir; };

let built = null;
const studioFile = () => {
    if (!built) built = load('apexis/build.js').then((b) => b.writeBuild({ game: 'studio', out: OUT }).out);
    return built;
};

after(async () => {
    await closeBrowser();
    for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

/** Opens the Studio; `prompts` answers its name prompts in turn, and confirmations are accepted. */
const step = (m) => { if (process.env.STEPS) fs.appendFileSync(process.env.STEPS, `[${(performance.now() / 1000).toFixed(1)}s] ${m}\n`); };
async function open({ prompts = [], profile } = {}) {
    const game = await boot({ file: await studioFile(), hash: '#test', hooks: 'apexisStudio', minFrames: 1, viewport: VIEW, profile });
    const { page } = game;
    page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? prompts.shift() : undefined));
    const studio = () => page.evaluate(() => window.apexisStudio.inspect());
    const project = () => page.evaluate(() => JSON.parse(JSON.stringify(window.apexisStudio.project)));
    const settled = () => page.waitForFunction(() => {
        const s = window.apexisStudio;
        return !s.loading && s.shown === s.project && !s.dirty;
    });
    const add = (kind) => page.click(`#left [data-add="${kind}"]`);
    const click = (action) => page.click(`[data-action="${action}"]`);
    return { ...game, studio, project, settled, add, click };
}

const create = async (s, name) => {
    if (name) await s.page.fill('#dialog [data-key="new.name"]', name);
    await s.page.click('#dialog [data-action="create"]');
};

const entity = (project, id) => project.scene.entities.find((e) => e.id === id);

/** Downloads what `action` produces into a fresh directory. */
async function download(s, action) {
    const [file] = await Promise.all([s.page.waitForEvent('download'), s.click(action)]);
    const to = path.join(temp(), file.suggestedFilename());
    await file.saveAs(to);
    return to;
}

/** Test hook on the playing app (`a`): stand at `spot` and aim at `point`, both [x, y, z]. */
const AIM = `(a, spot, point) => {
    const s = a.sim;
    if (spot) s.player.reset({ x: spot[0], y: spot[1], z: spot[2] });
    const eye = s.eye();
    const d = { x: point[0] - eye.x, y: point[1] - eye.y, z: point[2] - eye.z };
    a.input.setView(Math.atan2(-d.x, -d.z) - s.weapon.recoilYaw, Math.atan2(d.y, Math.hypot(d.x, d.z)) - s.weapon.recoilPitch);
}`;

/** Waits for the playing app's simulation: the Studio's play mode, or a game on its own. The
 * pages' security policy forbids evaluating strings, so the predicate is a function. */
const simReaches = async (page, key, atLeast) => {
    try {
        await page.waitForFunction(([key, n]) => {
            const a = window.apexisStudio ? window.apexisStudio.playing.app : window.apexisTest;
            return a.sim[key] >= n;
        }, [key, atLeast], { polling: 'raf', timeout: 30000 });
    } catch (error) {
        const state = await page.evaluate(() => {
            const a = window.apexisStudio ? window.apexisStudio.playing && window.apexisStudio.playing.app : window.apexisTest;
            return a ? { state: a.state, phase: a.sim && a.sim.phase, tick: a.sim && a.sim.tick, menu: a.menu.screen && a.menu.screen.id, frames: a.frames, device: a.deviceKind, log: window.apexisStudio && window.apexisStudio.messages.map((m) => m.text).slice(-4) } : null;
        });
        throw new Error(`waiting for ${key} >= ${atLeast}: ${JSON.stringify(state)}`, { cause: error });
    }
};

/**
 * Test hook points the view at a body part of unit `index`, where it is now, and pulls the
 * trigger through the input pipeline, then waits for the tick that simulates it. No mouse: under
 * pointer lock, headless Chromium reports large false movements around its clicks.
 */
async function aimAndFire(page, app, index, name) {
    const before = await page.evaluate(`(() => {
        const a = ${app}, u = a.sim.units[${index}], before = a.sim.shotSerial;
        const part = u.parts.find((p) => p.name === '${name}');
        const c = part.c || { x: (part.a.x + part.b.x) / 2, y: (part.a.y + part.b.y) / 2, z: (part.a.z + part.b.z) / 2 };
        (${AIM})(a, null, [c.x, c.y, c.z]);
        for (const type of ['down', 'up']) a.emit({ t: performance.now(), type, action: 'fire', source: 'test' });
        return before;
    })()`);
    await simReaches(page, 'shotSerial', before + 1);
    return page.evaluate(`(() => { const shot = ${app}.sim.shotLog.at(-1); return { result: shot.result, damage: shot.damage, first: shot.first && shot.first.name }; })()`);
}

const ticks = async (page, app, count) => {
    const from = await page.evaluate(`${app}.sim.tick`);
    await simReaches(page, 'tick', from + count);
};

/**
 * Blocked by cover, then a clean hit, on whatever stands in the playing app. Walking targets
 * hold still meanwhile: on a loaded machine one could step out from under a thin aim point
 * before the tick that fires. That they walk is checked on its own.
 */
async function shootAround(page, app, coverId) {
    await page.evaluate(`${app}.sim.units.forEach((u) => { if (u.walks) { u.held = true; u.walks = false; u.phase = 'waiting'; } })`);
    // behind the cover from a target, aiming low: the cover must stop it
    const setup = await page.evaluate(`(() => {
        const a = ${app}, s = a.sim;
        const cover = a.scene.colliders.find((c) => c.id === ${JSON.stringify(coverId)});
        for (const [unit, u] of s.units.entries()) {
            if (!u.alive) continue;
            const dx = cover.cx - u.body.x, dz = cover.cz - u.body.z, d = Math.hypot(dx, dz);
            for (const back of [1.6, 2.5, 3.5]) {
                const spot = [cover.cx + dx / d * back, 0, cover.cz + dz / d * back];
                if (!s.player.fits(...spot)) continue;
                return { spot, unit, point: [u.body.x, 0.45, u.body.z], health: s.units.map((x) => x.health) };
            }
        }
        return null;
    })()`);
    assert.ok(setup, 'somewhere to stand with the cover in the way');
    await page.evaluate(`(${AIM})(${app}, ${JSON.stringify(setup.spot)}, ${JSON.stringify(setup.point)})`);
    await ticks(page, app, 30); // the weapon settles after the move
    const blocked = await aimAndFire(page, app, setup.unit, 'shinR'); // low, behind the cover
    assert.equal(blocked.result, 'blocked', JSON.stringify(blocked));
    assert.equal(blocked.first, coverId);
    assert.deepEqual(await page.evaluate(`${app}.sim.units.map((x) => x.health)`), setup.health, 'nothing was hurt');

    // from where it can be seen, aiming at its chest
    const clear = await page.evaluate(`(() => {
        const a = ${app}, s = a.sim;
        const u = s.units.find((u) => u.alive);
        for (let i = 0; i < 16; i++) {
            const angle = i / 16 * Math.PI * 2;
            const spot = [u.body.x + Math.cos(angle) * 4, 0, u.body.z + Math.sin(angle) * 4];
            const chest = { x: u.body.x, y: 1.2, z: u.body.z };
            if (s.player.fits(...spot) && a.world.lineOfSight({ x: spot[0], y: 1.62, z: spot[2] }, chest)) {
                return { spot, point: [chest.x, chest.y, chest.z], unit: s.units.indexOf(u), health: u.health };
            }
        }
        return null;
    })()`);
    assert.ok(clear, 'somewhere with a clear shot');
    await page.evaluate(`(${AIM})(${app}, ${JSON.stringify(clear.spot)}, ${JSON.stringify(clear.point)})`);
    await ticks(page, app, 30);
    const hit = await aimAndFire(page, app, clear.unit, 'chest');
    if (!(hit.damage > 0)) {
        const why = await page.evaluate(`(() => { const s = ${app}.sim, shot = s.shotLog.at(-1), u = s.units[${clear.unit}];
            return { origin: shot.origin, dir: shot.dir, aim: shot.aim, recoil: shot.recoil, spread: shot.spread, first: shot.first, unit: [u.body.x, u.body.y, u.body.z], alive: u.alive, tick: shot.tick }; })()`);
        console.log('MISS', JSON.stringify(why));
        fs.appendFileSync(process.env.STEPS || '/dev/null', `MISS ${JSON.stringify(why)}\n`);
    }
    assert.ok(hit.damage > 0, `a clean shot hurts: ${JSON.stringify(hit)}`);
    assert.ok(await page.evaluate(`${app}.sim.units[${clear.unit}].health`) < clear.health);
    await page.evaluate(`${app}.sim.units.forEach((u) => { if (u.held) u.walks = true; })`);
}

test('acceptance: build a scene, prefab and undo, play it, reopen it, export it and play it alone', async () => {
    const profile = temp();
    const s = await open({ prompts: ['Sentry'], profile });
    const { page } = s;
    let before, exported;
    try {
        step('add');
        await create(s, 'Studio check');
        for (const kind of ['floor', 'cover', 'light', 'spawn', 'mover']) await s.add(kind);
        let project = await s.project();
        assert.deepEqual(project.scene.entities.map((e) => e.type), ['box', 'box', 'light', 'spawn', 'target']);
        const spots = project.scene.entities.filter((e) => e.type !== 'light' && e.id !== 'floor').map((e) => `${e.position[0]},${e.position[2]}`);
        assert.equal(new Set(spots).size, spots.length, 'nothing is stacked on another');

        step('prefab');
        await s.click('prefab');
        project = await s.project();
        const first = (await s.studio()).selection[0];
        assert.equal(entity(project, first).type, 'instance');
        assert.equal(Object.values(project.prefabs)[0].name, 'Sentry');

        await s.click('duplicate');
        const copy = (await s.studio()).selection[0];
        assert.notEqual(copy, first);
        project = await s.project();
        assert.equal(entity(project, copy).prefab, entity(project, first).prefab);

        step('drag');
        // drag the copy across the ground with the pointer
        await s.settled();
        const at = (await s.studio()).screen[copy];
        const start = entity(project, copy).position;
        await page.mouse.move(at.x, at.y);
        await page.mouse.down();
        for (let i = 1; i <= 8; i++) await page.mouse.move(at.x + i * 14, at.y + i * 3);
        await page.mouse.up();
        const moved = entity(await s.project(), copy).position;
        assert.notDeepEqual(moved, start, 'the drag moved it');
        assert.equal(moved[1], start[1], 'along the ground');
        assert.ok([moved[0] - start[0], moved[2] - start[2]].every((v) => Math.abs(v * 2 - Math.round(v * 2)) < 1e-6), 'in snap steps');
        await page.keyboard.press('Control+z');
        assert.deepEqual(entity(await s.project(), copy).position, start, 'one undo takes back the whole drag');
        await page.keyboard.press('Control+y');
        assert.deepEqual(entity(await s.project(), copy).position, moved);

        await page.keyboard.press('Control+s');
        assert.equal((await s.studio()).unsaved, false);
        before = await s.project();
        await s.settled();
        await page.screenshot({ path: path.join(__dirname, 'out', 'apexis', 'studio-edit.png') });

        step('play');
        // ---- play mode
        await s.click('play');
        await page.waitForFunction(() => window.apexisStudio.playing && window.apexisStudio.playing.app.state === 'playing');
        const app = 'window.apexisStudio.playing.app';
        await ticks(page, app, 10);
        // the mouse button fires
        const shots = await page.evaluate(`${app}.sim.shotSerial`);
        await page.mouse.down();
        await page.mouse.up();
        await simReaches(page, 'shotSerial', shots + 1);
        await ticks(page, app, 10);
        const units = () => page.evaluate(`${app}.sim.units.map((u) => [u.body.x, u.body.z])`);
        const from = await units();
        await ticks(page, app, 60);
        const later = await units();
        assert.equal(later.length, 2);
        assert.ok(later.some((u, i) => Math.hypot(u[0] - from[i][0], u[1] - from[i][1]) > 0.5), 'the targets walk');

        step('cover');
        // walking into the cover stops at it
        const cover = entity(before, 'cover');
        await page.evaluate(`(${AIM})(${app}, [${cover.position[0]}, 0, ${cover.position[2] + 3}], [${cover.position[0]}, 1.62, ${cover.position[2] - 3}])`);
        await page.keyboard.down('KeyW');
        await ticks(page, app, 90);
        await page.keyboard.up('KeyW');
        const z = await page.evaluate(`${app}.sim.player.z`);
        assert.ok(z > cover.position[2] + cover.size[2] / 2 + 0.25 && z < cover.position[2] + 1.2, `stopped at the cover: z ${z}`);

        step('shoot');
        await shootAround(page, app, 'cover');

        step('pause');
        // pause, one tick, resume, then stop: the project is as it was
        await page.keyboard.press('F9');
        await page.waitForFunction(() => window.apexisStudio.playing.app.state === 'paused');
        const paused = await page.evaluate(`${app}.sim.tick`);
        await page.keyboard.press('F10');
        assert.equal(await page.evaluate(`${app}.sim.tick`), paused + 1);
        await page.screenshot({ path: path.join(__dirname, 'out', 'apexis', 'studio-play.png') });
        await page.keyboard.press('F8');
        assert.equal((await s.studio()).playing, false);
        assert.deepEqual(await s.project(), before, 'play did not change the project');
        assert.equal(await page.locator('#view').count(), 0, 'the game view is gone');

        step('reload');
        // ---- reload: the saved project comes back exactly
        await page.reload();
        await page.waitForFunction(() => window.apexisStudio && window.apexisStudio.project && window.apexisStudio.frames > 0);
        assert.deepEqual(await s.project(), before);

        step('export');
        exported = await download(s, 'export-game');
        assert.deepEqual(s.errors, []);
        assert.equal(s.requests.filter((u) => !u.startsWith('file:')).length, 0, s.requests.join(', '));
    } finally {
        await s.close();
    }

        step('exported run');
    // ---- the exported file, alone, in a profile that has never seen the Studio
    assert.equal(path.basename(exported), 'studio-check.html');
    const html = fs.readFileSync(exported, 'utf8');
    assert.ok(!html.includes('apexis.studio.') && !html.includes('APEXIS Studio could not start'), 'no editor in the game');
    const g = await boot({ file: exported, profile: temp(), viewport: VIEW });
    try {
        const { page: p } = g;
        assert.equal(await p.title(), 'Studio check');
        assert.match(await p.textContent('#menu'), /Studio check.*Take down 2 targets/s);
        await p.keyboard.press('Enter');
        await g.until(() => window.apexisTest.state === 'playing');
        const app = 'window.apexisTest';
        await ticks(p, app, 10);
        step('exported shoot');
        await shootAround(p, app, 'cover');
        step('finish');
        // finish it: aim at whatever still stands and fire until the range is clear
        for (let i = 0; i < 40 && await p.evaluate(() => window.apexisTest.state === 'playing'); i++) {
            const live = await p.evaluate(() => {
                const a = window.apexisTest, s = a.sim, u = s.units.find((x) => x.alive);
                if (!u) return null;
                for (let k = 0; k < 16; k++) {
                    const angle = k / 16 * Math.PI * 2;
                    const spot = [u.body.x + Math.cos(angle) * 4, 0, u.body.z + Math.sin(angle) * 4];
                    if (s.player.fits(...spot) && a.world.lineOfSight({ x: spot[0], y: 1.62, z: spot[2] }, { x: u.body.x, y: 1.6, z: u.body.z })) {
                        s.player.reset({ x: spot[0], y: spot[1], z: spot[2] });
                        break;
                    }
                }
                return s.units.indexOf(u);
            });
            if (live === null) break;
            await ticks(p, app, 20);
            if (await p.evaluate(() => window.apexisTest.sim.weapon.ammo === 0)) await p.keyboard.press('KeyR');
            else await aimAndFire(p, app, live, 'head');
            await ticks(p, app, 6);
        }
        await g.until(() => window.apexisTest.state === 'results');
        assert.match(await p.textContent('#menu'), /Range cleared/);
        await p.screenshot({ path: path.join(__dirname, 'out', 'apexis', 'studio-export.png') });
        assert.equal(g.requests.length, 1, `only the file itself: ${g.requests.join(', ')}`);
        assert.deepEqual(g.errors, []);
    } finally {
        await g.close();
    }
});

// ------------------------------------------------------------ recovery, files, keys

test('unsaved work is recovered, earlier saves come back, and project files go out and in', async () => {
    const s = await open();
    const { page } = s;
    try {
        await create(s, 'Recovery');
        await s.add('floor');
        await s.add('crate');
        await page.keyboard.press('Control+s');
        const firstSave = await s.project();
        await s.add('wall');
        const unsaved = await s.project();
        // leaving the page keeps the change, even before the autosave timer fires
        await page.reload();
        await page.waitForSelector('#dialog [data-action="restore"]');
        await s.click('restore');
        assert.deepEqual(await s.project(), unsaved);
        assert.equal((await s.studio()).unsaved, true);
        await page.reload();
        await page.waitForSelector('#dialog [data-action="discard"]');
        await s.click('discard');
        assert.deepEqual(await s.project(), firstSave, 'the saved version');
        await page.reload();
        await page.waitForFunction(() => window.apexisStudio && window.apexisStudio.project);
        assert.equal(await page.locator('#dialog').isHidden(), true, 'the discarded changes are gone');

        // a second save, then back to the first one, with a change that was not saved
        await s.add('spawn');
        await page.keyboard.press('Control+s');
        await s.add('wall');
        const unsavedWall = await s.project();
        await s.click('projects');
        await s.click('open'); // already open: the history of changes stays
        assert.equal((await s.studio()).canUndo, true);
        await s.click('projects');
        await s.click('history');
        await s.click('restore-save');
        assert.deepEqual(await s.project(), firstSave);
        assert.equal((await s.studio()).unsaved, true, 'restoring does not overwrite until saved');
        await page.keyboard.press('Control+z');
        assert.deepEqual(await s.project(), unsavedWall, 'the unsaved change comes back');
        await page.keyboard.press('Control+z');
        assert.equal((await s.project()).scene.entities.length, 3);

        // keyboard editing: multi-select, nudge, turn, duplicate, delete
        await page.click('#hierarchy [data-id="crate"]');
        await page.click('#hierarchy [data-id="spawn"]', { modifiers: ['Control'] });
        assert.deepEqual((await s.studio()).selection, ['crate', 'spawn']);
        const at = async () => (await s.project()).scene.entities.filter((e) => e.id === 'crate' || e.id === 'spawn').map((e) => e.position);
        const before = await at();
        await page.keyboard.press('ArrowRight');
        const after = await at();
        assert.ok(after.every((p, i) => Math.abs(Math.hypot(p[0] - before[i][0], p[2] - before[i][2]) - 0.5) < 1e-6), 'one snap step each');
        await page.keyboard.press('PageUp');
        assert.ok((await at()).every((p, i) => Math.abs(p[1] - after[i][1] - 0.5) < 1e-6));
        await page.keyboard.press('e');
        await page.keyboard.press('Control+d');
        assert.equal((await s.studio()).entities.length, 5);
        await page.keyboard.press('Delete');
        assert.equal((await s.studio()).entities.length, 3);

        // a typed field commits when saved with the keyboard
        await page.click('#hierarchy [data-id="crate"]');
        await page.fill('#inspector [data-key="e.size.y"]', '2.5');
        await page.keyboard.press('Control+s');
        assert.equal(entity(await s.project(), 'crate').size[1], 2.5);
        assert.equal((await s.studio()).unsaved, false);

        // leaving an edited field: Tab moves to the next, and a click elsewhere is not lost
        const focused = (key) => page.waitForFunction((k) => document.activeElement?.getAttribute('data-key') === k, key);
        await page.fill('#inspector [data-key="e.position.x"]', '3');
        await page.keyboard.press('Tab');
        await focused('e.position.y');
        await page.fill('#inspector [data-key="e.position.x"]', '4');
        await page.click('#hierarchy [data-id="floor"]');
        await page.waitForFunction(() => window.apexisStudio.selection.has('floor'));
        assert.equal(entity(await s.project(), 'crate').position[0], 4);
        await page.click('#hierarchy [data-id="crate"]');
        await page.fill('#inspector [data-key="e.position.x"]', '5');
        await page.click('#inspector [data-action="duplicate"]');
        await page.waitForFunction(() => window.apexisStudio.project.scene.entities.length === 4);
        assert.equal(entity(await s.project(), 'crate').position[0], 5);
        await page.keyboard.press('Control+z');

        // a value the saved project could not be opened with is refused, and the field shows the old one
        await page.click('#hierarchy [data-id="crate"]');
        const intact = await s.project();
        await page.fill('#inspector [data-key="e.position.x"]', '5000');
        await page.keyboard.press('Tab');
        await page.waitForFunction(() => document.querySelector('#inspector [data-key="e.position.x"]').value === '5');
        assert.deepEqual(await s.project(), intact);
        assert.match((await s.studio()).messages.at(-1), /Cannot move crate: .*within 1000 m/);

        // out as a file, and in again as a copy
        const file = await download(s, 'export-project');
        const json = JSON.parse(fs.readFileSync(file, 'utf8'));
        assert.equal(json.format, 'apexis.project');
        assert.deepEqual(json.scene, (await s.project()).scene);
        const original = await s.project();
        await s.click('projects');
        await page.setInputFiles('#dialog [data-import="project"]', file);
        await page.waitForFunction((id) => window.apexisStudio.project.id !== id, original.id);
        const copy = await s.project();
        assert.deepEqual(copy.scene, original.scene);
        assert.notEqual(copy.id, original.id);

        // a broken file says why, and what is open stays
        const broken = path.join(temp(), 'broken.apexis.json');
        fs.writeFileSync(broken, JSON.stringify({ ...json, scene: { ...json.scene, entities: [{ id: 'a', type: 'box', position: [0, 'x', 0], size: [1, 1, 1], material: 'floor' }] } }));
        await s.click('projects');
        await page.setInputFiles('#dialog [data-import="project"]', broken);
        await page.waitForFunction(() => window.apexisStudio.messages.some((m) => m.level === 'error'));
        const said = (await s.studio()).messages.filter((m) => m.startsWith('error:'));
        assert.match(said.at(-1), /broken\.apexis\.json could not be opened: .*position/);
        assert.deepEqual(await s.project(), copy);

        // delete the copy; the original is still listed
        await page.click(`#dialog [data-project="${copy.id}"] [data-action="delete-project"]`);
        assert.equal(await page.locator(`#dialog [data-project="${copy.id}"]`).count(), 0);
        assert.equal(await page.locator(`#dialog [data-project="${original.id}"]`).count(), 1);
        assert.deepEqual(s.errors, []);
    } finally {
        await s.close();
    }
});

// ------------------------------------------------------------ imported assets

/** A width x height PNG of orange and dark checks. */
function checkerPng(width = 32, height = 32) {
    const raw = Buffer.alloc(height * (1 + width * 4));
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const on = ((x >> 3) + (y >> 3)) % 2;
            raw.set(on ? [240, 140, 40, 255] : [40, 30, 20, 255], y * (1 + width * 4) + 1 + x * 4);
        }
    }
    const chunk = (type, data) => {
        const body = Buffer.concat([Buffer.from(type), data]);
        const out = Buffer.alloc(8 + data.length + 4);
        out.writeUInt32BE(data.length, 0);
        body.copy(out, 4);
        out.writeUInt32BE(zlib.crc32(body), 8 + data.length);
        return out;
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// a four-sided pyramid, twice as wide as it is tall
const PYRAMID = `v -1 0 -1
v 1 0 -1
v 1 0 1
v -1 0 1
v 0 1 0
f 1 2 3 4
f 1 5 2
f 2 5 3
f 3 5 4
f 4 5 1
`;

test('an imported image and mesh keep their provenance and reach the exported game', async () => {
    const s = await open();
    const { page } = s;
    let exported;
    try {
        await create(s, 'Assets');
        for (const kind of ['floor', 'spawn', 'target', 'crate']) await s.add(kind);
        const dir = temp();
        fs.writeFileSync(path.join(dir, 'checks.png'), checkerPng());
        fs.writeFileSync(path.join(dir, 'pyramid.obj'), PYRAMID);

        await page.setInputFiles('#assets [data-import="image"]', path.join(dir, 'checks.png'));
        await page.waitForSelector('#assets .pending');
        await s.click('add-asset');
        assert.equal(Object.keys((await s.project()).assets).length, 0, 'not without saying where it is from');
        await page.fill('#assets [data-key="asset.source"]', 'drawn for this test');
        await page.fill('#assets [data-key="asset.license"]', 'CC0');
        await s.click('add-asset');
        let project = await s.project();
        const [imageId] = Object.keys(project.assets);
        assert.deepEqual([project.assets[imageId].source, project.assets[imageId].license], ['drawn for this test', 'CC0']);

        await page.click('#hierarchy [data-id="crate"]');
        await s.click('image-material');
        project = await s.project();
        const material = entity(project, 'crate').material;
        assert.equal(project.materials[material].texture, imageId);

        await page.setInputFiles('#assets [data-import="mesh"]', path.join(dir, 'pyramid.obj'));
        await page.waitForSelector('#assets .pending');
        await page.fill('#assets [data-key="asset.source"]', 'written for this test');
        await page.fill('#assets [data-key="asset.license"]', 'CC0');
        await s.click('add-asset');
        project = await s.project();
        const meshId = Object.keys(project.assets).find((id) => id !== imageId);
        assert.equal(project.assets[meshId].triangleCount, 6);
        await page.click(`#assets [data-asset="${meshId}"] [data-action="add-mesh"]`);
        project = await s.project();
        const placed = project.scene.entities.find((e) => e.mesh === meshId);
        assert.ok(placed && Math.abs(placed.size[0] / placed.size[1] - 2) < 0.01, `its proportions: ${placed && placed.size}`);

        // in use, so not removable
        await page.click(`#assets [data-asset="${meshId}"] [data-action="remove-asset"]`);
        assert.ok((await s.project()).assets[meshId], 'kept');
        assert.match((await s.studio()).messages.at(-1), /^warn: Cannot remove asset/);

        await s.settled();
        const loaded = await page.evaluate(([mesh]) => {
            const studio = window.apexisStudio;
            return { layers: studio.content.textures.layers, base: studio.base.layers, model: studio.renderer.models.has(mesh), errors: studio.device.errors?.length || 0 };
        }, [meshId]);
        assert.deepEqual(loaded, { layers: loaded.base + 1, base: loaded.base, model: true, errors: 0 });
        await page.keyboard.press('Escape');
        await page.keyboard.press('f');
        await s.settled();
        await page.screenshot({ path: path.join(__dirname, 'out', 'apexis', 'studio-assets.png') });

        // the pyramid is solid in play, as the box it is shown in
        await s.click('play');
        await page.waitForFunction(() => window.apexisStudio.playing && window.apexisStudio.playing.app.state === 'playing');
        const solid = await page.evaluate((mesh) => window.apexisStudio.playing.app.scene.colliders.some((c) => c.id === mesh), placed.id);
        assert.equal(solid, true);
        await page.keyboard.press('F8');
        exported = await download(s, 'export-game');
        assert.deepEqual(s.errors, []);
    } finally {
        await s.close();
    }

    const g = await boot({ file: exported, profile: temp(), viewport: VIEW });
    try {
        const drawn = await g.page.evaluate(() => {
            const a = window.apexisTest;
            return { models: a.renderer.models.size, layers: a.textures.layers, errors: a.device.errors?.length || 0, calls: a.inspect().gpu.drawCalls };
        });
        assert.equal(drawn.models, 1);
        assert.equal(drawn.errors, 0);
        assert.ok(drawn.calls > 0);
        await g.page.keyboard.press('Enter');
        await g.until(() => window.apexisTest.state === 'playing');
        await ticks(g.page, 'window.apexisTest', 30);
        assert.equal(g.requests.length, 1, g.requests.join(', '));
        assert.deepEqual(g.errors, []);
    } finally {
        await g.close();
    }
});

// ------------------------------------------------------------ found in review

/** A 256 x 256 PNG whose chunks are all whole and checksummed, around pixel data that is not. */
function unreadablePng() {
    const chunk = (type, data) => {
        const body = Buffer.concat([Buffer.from(type), data]);
        const out = Buffer.alloc(12 + data.length);
        out.writeUInt32BE(data.length, 0);
        body.copy(out, 4);
        out.writeUInt32BE(zlib.crc32(body), 8 + data.length);
        return out;
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(256, 0);
    ihdr.writeUInt32BE(256, 4);
    ihdr.set([8, 6, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', Buffer.from('not zlib at all')), chunk('IEND', Buffer.alloc(0))]);
}

test('typing, clicking away, dragging and leaving lose nothing', async () => {
    const s = await open();
    const { page } = s;
    try {
        await create(s, 'Careful');
        await s.add('floor');
        await s.add('crate');
        const at = async (id) => entity(await s.project(), id);
        const row = (id) => page.click(`#left li[data-id="${id}"]`);
        const field = (key) => page.locator(`[data-key="${key}"]`);

        // leaving a changed number for the asset form must not leave the keys to the editor
        const picture = path.join(temp(), 'wood.png');
        fs.writeFileSync(picture, checkerPng(256, 256));
        await page.setInputFiles('[data-import="image"]', picture);
        await page.waitForSelector('[data-key="asset.source"]');
        await field('e.position.x').fill('3');
        await field('asset.source').click();
        await page.keyboard.type('textures from my own camera');
        await page.keyboard.press('Backspace');
        assert.equal(await field('asset.source').inputValue(), 'textures from my own camer');
        const crate = await at('crate');
        assert.deepEqual([crate.position[0], crate.yaw || 0], [3, 0], 'typing turned or deleted nothing');
        // a picture named like a built-in texture gets a name of its own
        await field('asset.license').fill('CC0');
        await page.click('[data-action="add-asset"]');
        assert.deepEqual(Object.keys((await s.project()).assets), ['wood-2']);

        // Enter finishes a field and gives the keys back
        await row('crate');
        await field('e.size.y').fill('3');
        await field('e.size.y').press('Enter');
        await page.keyboard.press('Control+z');
        assert.equal((await at('crate')).size[1], 1.2);
        await page.keyboard.press('Control+y');

        // renaming by clicking the thing's own row keeps it selected
        await field('e.id').fill('box9');
        await row('crate');
        assert.deepEqual((await s.studio()).selection, ['box9']);

        // keys during a drag change nothing; Escape calls the drag off
        await s.settled();
        const before = await at('box9');
        const { x, y } = (await s.studio()).screen.box9;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 60, y + 20, { steps: 4 });
        await page.keyboard.press('Delete');
        await page.keyboard.press('e');
        await page.mouse.move(x + 80, y + 20, { steps: 2 });
        assert.ok(await at('box9'), 'not deleted mid-drag');
        await page.keyboard.press('Escape');
        await page.mouse.up();
        assert.deepEqual(await at('box9'), before);

        // a path point typed and then used by a button keeps what was typed
        await s.add('mover');
        await field('e.path0.x').fill('7.5');
        await page.click('[data-action="add-point"]');
        const mover = await at('target');
        assert.deepEqual([mover.path.length, mover.path[0][0]], [2, 7.5]);

        // Ctrl+Enter from a field plays what was just typed
        await s.add('spawn');
        await page.keyboard.press('Escape');
        await field('duration').fill('555');
        await field('duration').press('Control+Enter');
        await page.waitForFunction(() => window.apexisStudio.playing && window.apexisStudio.playing.app.sim);
        assert.ok(await page.evaluate(() => window.apexisStudio.playing.app.sim.timeLeft > 500));
        await page.keyboard.press('F8');

        // selecting hundreds of things does not stop the view
        await row('box9');
        await s.click('duplicate');
        for (let i = 0; i < 9; i++) {
            await page.keyboard.press('Control+a');
            await page.keyboard.press('Control+d');
        }
        await page.keyboard.press('Control+a');
        await s.settled();
        const frames = (await s.studio()).frames;
        await page.keyboard.press('Escape');
        await page.waitForFunction((n) => window.apexisStudio.frames > n, frames);
        assert.equal((await s.studio()).messages.filter((m) => /could not be drawn/.test(m)).length, 0);
        await page.keyboard.press('Control+z'); // the last doubling
        const careful = (await s.studio()).id;

        // when the changes cannot be kept, leaving asks, and staying keeps them
        const asked = [];
        page.removeAllListeners('dialog');
        page.on('dialog', (d) => { asked.push(d.message()); d.dismiss(); });
        await page.evaluate(() => { window.apexisStudio.library.storage = { getItem: () => null, setItem: () => { throw new Error('full'); }, removeItem: () => {}, key: () => null, length: 0 }; });
        await s.add('light');
        await s.click('projects');
        await create(s, 'Elsewhere');
        assert.match(asked.join(), /could not be kept/);
        assert.equal((await s.studio()).id, careful);
        assert.deepEqual(s.errors, []);
    } finally {
        await s.close();
    }
});

test('an unreadable picture in a project file shows grey and stops the export', async () => {
    const s = await open();
    const { page } = s;
    try {
        await create(s, 'Broken art');
        await s.add('floor');
        await s.add('spawn');
        await s.add('target');
        const project = await s.project();
        project.assets.smear = { kind: 'image', name: 'Smear', source: 'made for this test', license: 'CC0', data: unreadablePng().toString('base64') };
        const file = path.join(temp(), 'smear.apexis.json');
        fs.writeFileSync(file, JSON.stringify(project));
        await s.click('projects');
        await page.setInputFiles('#dialog [data-import="project"]', file);
        await page.waitForFunction(() => window.apexisStudio.messages.some((m) => /“Smear” cannot be read/.test(m.text)));
        await s.click('export-game');
        await page.waitForFunction(() => window.apexisStudio.messages.some((m) => /Not exported: the picture/.test(m.text)));
    } finally {
        await s.close();
    }
});

test('the play bar works, and the keyboard goes where it is meant to', async () => {
    const s = await open();
    const { page } = s;
    try {
        await create(s, 'Keys');
        await s.add('floor');
        await s.add('spawn');
        await s.add('target');
        await s.add('crate');
        const at = async (id) => entity(await s.project(), id);
        const selected = async () => (await s.studio()).selection;

        // the bar over a paused game: its buttons are on top and do what they say
        await page.keyboard.press('Control+Enter');
        await page.waitForFunction(() => window.apexisStudio.playing && window.apexisStudio.playing.app.sim);
        assert.equal(await page.evaluate(() => window.apexisStudio.playing.app.nav), null);
        await page.keyboard.press('F9');
        await page.click('[data-play="pause"]', { timeout: 5000 });
        await page.waitForFunction(() => window.apexisStudio.playing.app.state === 'playing');
        await page.keyboard.press('F9');
        const tick = await page.evaluate(() => window.apexisStudio.playing.app.sim.tick);
        await page.click('[data-play="step"]', { timeout: 5000 });
        await page.waitForFunction((n) => window.apexisStudio.playing.app.sim.tick === n + 1, tick);
        await page.click('[data-play="stop"]', { timeout: 5000 });
        assert.equal(await page.evaluate(() => window.apexisStudio.playing), null);
        assert.equal(await page.locator('.toast').count(), 0, 'nothing of the game stays behind');

        // a list chosen with the pointer gives the keys back; typed letters never choose from a list
        await page.click('#left li[data-id="crate"]');
        const material = page.locator('[data-key="e.material"]');
        await material.dispatchEvent('pointerdown');
        await material.selectOption('metal');
        await page.waitForFunction(() => document.activeElement === document.body);
        await material.focus();
        await page.keyboard.press('w');
        assert.equal((await at('crate')).material, 'metal');
        await page.keyboard.press('Control+z');
        assert.notEqual((await at('crate')).material, 'metal');

        // commands follow the letter typed, wherever the layout puts it
        const press = (key, code) => page.evaluate(([key, code]) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, code, ctrlKey: true, bubbles: true, cancelable: true })), [key, code]);
        const before = (await s.project()).scene.entities.length;
        await press('d', 'KeyD');
        await press('z', 'KeyY'); // German layout
        assert.equal((await s.project()).scene.entities.length, before);
        await press('a', 'KeyQ'); // French layout
        assert.equal((await selected()).length, before);

        // one plain click picks one thing out of a selection
        await s.settled();
        const point = (await s.studio()).screen.crate;
        await page.mouse.click(point.x, point.y);
        assert.deepEqual(await selected(), ['crate']);

        // behind a dialog nothing can be reached
        await s.click('help');
        const things = (await s.project()).scene.entities.length;
        for (let i = 0; i < 30; i++) await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        assert.equal((await s.project()).scene.entities.length, things);
        assert.equal(await page.evaluate(() => !!document.activeElement.closest('#editor')), false);
        await page.keyboard.press('Escape');
        assert.deepEqual(s.errors, []);
    } finally {
        await s.close();
    }
});
