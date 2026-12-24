// The project format, its editing commands and its assets, run directly in Node.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { load } = require('./apexis-harness.js');

let loaded = null;
function modules() {
    loaded ??= Promise.all([
        load('apexis/src/project/format.js'), load('apexis/src/project/edit.js'), load('apexis/src/project/assets.js'),
        load('apexis/src/framework/scene.js'), load('apexis/src/framework/materials.js'),
    ]).then(([format, edit, assets, scene, materials]) => ({ ...format, ...edit, ...assets, ...scene, ...materials }));
    return loaded;
}

/** A small PNG of one colour, made by hand: no image library. */
function png(size, [r, g, b]) {
    const crc = (bytes) => zlib.crc32(bytes) >>> 0;
    const chunk = (type, data) => {
        const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
        const body = Buffer.concat([Buffer.from(type), data]);
        const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
        return Buffer.concat([length, body, sum]);
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4);
    header[8] = 8; header[9] = 6; // 8 bits, RGBA
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) row.set([r, g, b, 255], 1 + x * 4);
    const pixels = Buffer.concat(Array.from({ length: size }, () => row));
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
        chunk('IDAT', zlib.deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]);
}

const CUBE_OBJ = `# a 2 x 4 x 2 m block, quads without normals
v -1 0 -1
v 1 0 -1
v 1 0 1
v -1 0 1
v -1 4 -1
v 1 4 -1
v 1 4 1
v -1 4 1
f 1 2 3 4
f 5 8 7 6
f 1 5 6 2
f 2 6 7 3
f 3 7 8 4
f 4 8 5 1
`;

/** The Studio acceptance scene, built with the editing commands. */
async function arena() {
    const m = await modules();
    const history = new m.History(m.newProject({ id: 'p1', name: 'Test yard' }));
    const add = (entity) => {
        const { project, id } = m.addEntity(history.project, entity);
        history.commit(project, `add ${id}`);
        return id;
    };
    add({ id: 'floor', type: 'box', position: [0, -0.25, 0], size: [20, 0.5, 20], material: 'floor' });
    // hides a standing target's chest from a crouched eye (1.1 m), not from a standing one (1.62 m)
    add({ id: 'cover', type: 'box', position: [0, 0.675, -2], size: [2, 1.35, 0.5], material: 'concrete' });
    add({ id: 'lamp', type: 'light', position: [0, 3, 0], color: [1, 0.8, 0.6], intensity: 4, radius: 9 });
    add({ id: 'spawn', type: 'spawn', position: [0, 0, 8], yaw: 0 });
    add({ id: 'target', type: 'target', position: [-3, 0, -6], speed: 2, health: 100, path: [[3, 0, -6]] });
    return { m, history };
}

test('a blank project opens, and says what it still needs before it can be played', async () => {
    const m = await modules();
    const project = m.newProject({ id: 'p1', name: 'Blank' });
    assert.deepEqual(m.validateProject(project), []);
    const problems = m.playProblems(project).join(' | ');
    assert.match(problems, /spawn/);
    assert.match(problems, /floor/);
    assert.match(problems, /target/);
});

test('the acceptance scene: prefab, duplicate, undo and redo a move, save and read back', async () => {
    const { m, history } = await arena();
    assert.deepEqual(m.playProblems(history.project), []);

    const before = history.project;
    const made = m.makePrefab(history.project, ['target'], 'runner');
    history.commit(made.project, 'make prefab');
    assert.equal(made.project.scene.entities.filter((e) => e.type === 'target').length, 0);
    const instance = made.project.scene.entities.find((e) => e.id === made.id);
    assert.deepEqual([instance.type, instance.prefab, instance.position], ['instance', 'runner', [-3, 0, -6]]);
    // the expanded scene has the target where it was, path included
    const expanded = m.expandScene(made.project).entities.find((e) => e.type === 'target');
    assert.deepEqual(expanded.position, [-3, 0, -6]);
    assert.deepEqual(expanded.path, [[3, 0, -6]]);
    assert.equal(before.scene.entities.length, 5, 'the earlier state is untouched');

    const copy = m.duplicateEntities(history.project, [made.id], [0, 0, -3]);
    history.commit(copy.project, 'duplicate');
    assert.equal(m.expandScene(copy.project).entities.filter((e) => e.type === 'target').length, 2);
    assert.deepEqual(m.expandScene(copy.project).entities.filter((e) => e.type === 'target')[1].path, [[3, 0, -9]]);

    const moved = m.moveEntities(history.project, copy.ids, [2, 0, 0]);
    history.commit(moved, 'move');
    const position = (p) => p.scene.entities.find((e) => e.id === copy.ids[0]).position;
    assert.deepEqual(position(history.project), [-1, 0, -9]);
    assert.equal(history.undo(), 'move');
    assert.deepEqual(position(history.project), [-3, 0, -9]);
    assert.equal(history.redo(), 'move');
    assert.deepEqual(position(history.project), [-1, 0, -9]);

    const text = m.serializeProject(history.project);
    const read = m.readProject(text).project;
    assert.deepEqual(read, history.project);
    assert.deepEqual(m.playProblems(read), []);
});

test('a drag is one undo step, and a change after undo drops the redo', async () => {
    const { m, history } = await arena();
    const steps = history.at;
    for (let i = 1; i <= 5; i++) history.commit(m.moveEntities(history.project, ['cover'], [0.1, 0, 0]), 'drag', 'drag-1');
    assert.equal(history.at, steps + 1);
    history.undo();
    assert.equal(history.project.scene.entities.find((e) => e.id === 'cover').position[0], 0);
    history.commit(m.setName(history.project, 'Renamed'), 'rename');
    assert.equal(history.canRedo, false);
});

test('turning a prefab instance turns its parts and their paths about it', async () => {
    const { m, history } = await arena();
    const made = m.makePrefab(history.project, ['cover', 'target'], 'group');
    const instance = made.project.scene.entities.find((e) => e.id === made.id);
    const turned = m.rotateEntities(made.project, [made.id], Math.PI / 2, instance.position);
    const scene = m.expandScene(turned);
    const cover = scene.entities.find((e) => e.id === `${made.id}/0`);
    assert.ok(Math.abs(cover.yaw - Math.PI / 2) < 1e-6);
    const target = scene.entities.find((e) => e.id === `${made.id}/1`);
    // the path ran along +x from the target; a quarter turn sends it along -z
    assert.ok(Math.abs(target.path[0][0] - target.position[0]) < 1e-3);
    assert.ok(target.path[0][2] < target.position[2] - 5.9);
    // unpacking gives loose entities where they were drawn
    const loose = m.unpackInstance(turned, made.id);
    assert.equal(loose.ids.length, 2);
    assert.deepEqual(loose.project.scene.entities.find((e) => e.id === loose.ids[1]).position, target.position.map((v) => Math.round(v * 1000) / 1000));
});

test('changing a prefab part changes every instance', async () => {
    const { m, history } = await arena();
    const made = m.makePrefab(history.project, ['target'], 'runner');
    const twice = m.duplicateEntities(made.project, [made.id]).project;
    const faster = m.updatePart(twice, 'runner', 0, { speed: 4 });
    assert.deepEqual(m.expandScene(faster).entities.filter((e) => e.type === 'target').map((e) => e.speed), [4, 4]);
    assert.throws(() => m.removePrefab(faster, 'runner'), /used by 2 instances/);
});

test('malformed projects are refused with what is wrong', async () => {
    const m = await modules();
    const good = m.newProject({ id: 'p1', name: 'Bad' });
    const broken = (edit) => {
        const p = JSON.parse(JSON.stringify(good));
        edit(p);
        return m.validateProject(p).join(' | ');
    };
    assert.match(m.validateProject(null).join(), /not a project/);
    assert.match(broken((p) => { p.format = 'x'; }), /not an APEXIS project/);
    assert.match(broken((p) => { p.version = 9; }), /version 9 is not supported/);
    assert.match(broken((p) => { p.scene.entities = [{ id: 'a', type: 'box', position: [0, 0, 0], size: [1, 0, 1], material: 'floor' }]; }), /positive numbers/);
    assert.match(broken((p) => { p.scene.entities = [{ id: 'a', type: 'box', position: [0, 0, 0], size: [1, 1, 1], material: 'constructor' }]; }), /unknown material/);
    assert.match(broken((p) => { p.scene.entities = [{ id: 'a', type: 'instance', prefab: 'toString', position: [0, 0, 0] }]; }), /no prefab/);
    assert.match(broken((p) => { p.scene.entities = [{ id: '__proto__', type: 'spawn', position: [0, 0, 0] }]; }), /not allowed/);
    assert.match(broken((p) => { p.scene.entities = [{ id: 'a', type: 'spawn', position: [0, 0, 1e9] }]; }), /within 1000 m/);
    assert.match(broken((p) => { p.scene.environment.sunDirection = [0, 0, 0]; }), /sunDirection/);
    assert.match(broken((p) => { p.rules.duration = 1; }), /duration/);
    assert.match(broken((p) => { p.prefabs = { a: { name: 'a', parts: [{ type: 'spawn', position: [0, 0, 0] }] } }; }), /cannot hold "spawn"/);
    assert.match(broken((p) => { p.assets = { a: { kind: 'image', name: 'a', source: '', license: 'CC0', data: 'AAAA' } }; }), /"source" must say/);
    assert.throws(() => m.readProject('{'), /not JSON/);
    assert.throws(() => m.readProject('{"format":"apexis.project","version":1}'), /"id"/);
});

test('limits count prefab parts, and hold for targets and embedded data', async () => {
    const m = await modules();
    const project = m.newProject({ id: 'p1', name: 'Limits' });
    const crate = { type: 'box', position: [0, 0.5, 0], size: [1, 1, 1], material: 'crate' };
    const target = { type: 'target', position: [0, 0, 0] };
    const withPrefab = (parts, copies) => ({ ...project,
        prefabs: { group: { name: 'group', parts } },
        scene: { ...project.scene, entities: Array.from({ length: copies }, (_, i) => ({ id: `g${i}`, type: 'instance', prefab: 'group', position: [i % 50, 0, 0] })) },
    });
    const crates = Array.from({ length: 200 }, () => crate);
    assert.deepEqual(m.validateProject(withPrefab(crates, 10)), []);
    assert.match(m.validateProject(withPrefab(crates, 11)).join(), /more than 2000 things/);
    assert.deepEqual(m.validateProject(withPrefab([target], 32)), []);
    assert.match(m.validateProject(withPrefab([target], 33)).join(), /more than 32 targets/);
    const asset = { kind: 'mesh', name: 'big', source: 'test', license: 'CC0', data: 'A'.repeat(17 * 1024 * 1024), vertexCount: 1, triangleCount: 1, size: [1, 1, 1] };
    assert.match(m.validateProject({ ...project, assets: { big: asset } }).join(), /mesh|16 MB/);
});

test('a bare scene file is wrapped in a project', async () => {
    const m = await modules();
    const scene = { format: 'apexis.scene', version: 1, name: 'Loose', environment: m.ENVIRONMENTS.night,
        entities: [{ id: 'floor', type: 'box', position: [0, -0.5, 0], size: [8, 1, 8], material: 'floor' }] };
    const { project, notes } = m.readProject(JSON.stringify(scene), { id: 'p9' });
    assert.equal(project.name, 'Loose');
    assert.equal(project.id, 'p9');
    assert.equal(notes.length, 1);
});

test('an OBJ mesh is centred, sized and kept through encoding', async () => {
    const m = await modules();
    const mesh = m.parseObj(CUBE_OBJ);
    assert.deepEqual(mesh.size, [2, 4, 2]);
    assert.equal(mesh.indices.length, 36);
    assert.equal(mesh.vertices.length / 6, 24, 'flat normals: four corners per face');
    for (let i = 0; i < mesh.vertices.length; i += 6) {
        for (let a = 0; a < 3; a++) assert.ok(Math.abs(Math.abs(mesh.vertices[i + a]) - 0.5) < 1e-6, 'every corner of a block is on the unit cube');
        assert.ok(Math.abs(Math.hypot(mesh.vertices[i + 3], mesh.vertices[i + 4], mesh.vertices[i + 5]) - 1) < 1e-6);
    }
    // faces wind counter-clockwise from outside, so every normal points away from the centre
    for (let i = 0; i < mesh.vertices.length; i += 6) {
        const out = mesh.vertices[i] * mesh.vertices[i + 3] + mesh.vertices[i + 1] * mesh.vertices[i + 4] + mesh.vertices[i + 2] * mesh.vertices[i + 5];
        assert.ok(out > 0, `vertex ${i / 6} faces inwards`);
    }
    const back = m.decodeMesh(m.encodeMesh(mesh));
    assert.deepEqual(back.indices, mesh.indices);
    assert.deepEqual(back.vertices, mesh.vertices);
    assert.throws(() => m.parseObj('v 0 0 0\nf 1 2 3'), /line 2: index 2 is out of range/);
    assert.throws(() => m.parseObj('v 0 0 x'), /line 1/);
    assert.throws(() => m.parseObj('v 0 0 0'), /no faces/);
    assert.throws(() => m.decodeMesh('AAAAAAAAAAAA'), /counts/);
});

test('assets need a source and licence, and cannot be removed while used', async () => {
    const { m, history } = await arena();
    const data = png(256, [200, 40, 40]).toString('base64');
    let { project, id } = m.addAsset(history.project, { kind: 'image', name: 'Red paint', source: 'made for this test', license: 'CC0', data });
    assert.equal(id, 'Red-paint');
    ({ project } = { project: project });
    const added = m.addMaterial(project, { name: 'Red', texture: id, tint: 0xffffff, roughness: 0.7, metalness: 0, emissive: 0, scale: 0.5, surface: 'concrete' });
    project = m.updateEntity(added.project, 'cover', { material: added.id });
    assert.deepEqual(m.validateProject(project), []);
    const materials = m.projectMaterials(project);
    assert.equal(materials[added.id].layer, m.TEXTURE_LAYERS.length, 'the first picture follows the built-in patterns');
    assert.throws(() => m.removeAsset(project, id), /used by material Red/);
    assert.throws(() => m.removeMaterial(project, added.id), /in use/);

    const small = { ...project, assets: { ...project.assets, [id]: { ...project.assets[id], data: png(64, [0, 0, 0]).toString('base64') } } };
    assert.match(m.validateProject(small).join(), /256 x 256/);

    const layer = m.imageLayer(new Uint8Array([255, 0, 128, 255]));
    assert.deepEqual([...layer], [255, 0, 55, 128], 'sRGB becomes linear, roughness untouched');
});

/** The acceptance scene ready to play, as the exported game builds it. */
async function playable(edit = (p) => p) {
    const [{ m, history }, { projectScenario }, { CollisionWorld }, { BIT }] = await Promise.all([
        arena(), load('apexis/games/player/scenario.js'), load('apexis/src/physics/world.js'), load('apexis/src/core/input.js'),
    ]);
    const project = edit(history.project, m);
    const scenario = projectScenario(project);
    const scene = m.loadScene(scenario.scene, m.MATERIALS);
    const world = new CollisionWorld(scene.colliders);
    const sim = new scenario.Sim({ scene, world, config: scenario.config, seed: 5 });
    return { m, scenario, scene, world, sim, BIT, project };
}

function tick(sim, input = {}) {
    const n = sim.tick + 1;
    return sim.step({ tick: n, endMs: n * 1000 / 60, yaw: sim.yaw, pitch: sim.pitch, moveX: 0, moveY: 0, held: 0, pressed: 0, fire: null, ...input });
}

/** Aim at a target's chest from the eye. */
function aimAt(sim, unit) {
    const eye = sim.eye(), chest = unit.parts.find((p) => p.name === 'chest').c;
    const dx = chest.x - eye.x, dy = chest.y - eye.y, dz = chest.z - eye.z;
    return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

test('a target walks there and back along its path', async () => {
    const { sim } = await playable();
    const [target] = sim.units;
    const xs = [];
    for (let i = 0; i < 60 * 8; i++) { tick(sim); xs.push(target.body.x); }
    assert.ok(Math.max(...xs) > 2.6, `reached the far end (${Math.max(...xs).toFixed(2)})`);
    assert.ok(Math.min(...xs.slice(60 * 4)) < -2.6, 'and came back');
    assert.ok(Math.abs(target.body.z + 6) < 0.2, 'on its line');
});

test('cover stops shots, targets fall, and taking them all down wins', async () => {
    const { sim, BIT } = await playable((project, m) => m.addEntity(project, { type: 'target', id: 'still', position: [0, 0, -6], speed: 0 }).project);
    const still = sim.units.find((u) => u.def.id === 'still');
    // crouched, the low wall at z -2 hides the still target's chest
    for (let i = 0; i < 90; i++) tick(sim, { held: BIT.crouch });
    const aim = aimAt(sim, still);
    tick(sim, { ...aim, held: BIT.crouch | BIT.fire, pressed: BIT.fire, fire: { ...aim, ms: sim.tick * 1000 / 60 } });
    assert.equal(sim.shotLog.at(-1).result, 'blocked');
    assert.equal(sim.shotLog.at(-1).first.name, 'cover');

    // standing: fire bursts at whichever target lives until none do
    for (let i = 0; i < 60 * 40 && sim.phase === 'playing'; i++) {
        const unit = sim.units.find((u) => u.alive);
        const aim = aimAt(sim, unit);
        const pull = i % 20 === 0;
        tick(sim, { ...aim, held: pull ? BIT.fire : 0, pressed: pull ? BIT.fire : 0, fire: pull ? { ...aim, ms: 0 } : null });
    }
    assert.equal(sim.phase, 'won', `kills ${sim.stats.kills}, time left ${sim.timeLeft.toFixed(1)}`);
    assert.equal(sim.stats.kills, 2);
    assert.equal(sim.units.filter((u) => u.alive).length, 0, 'targets stay down with no respawn');
});

test('with respawn on, a target gets up again and the goal counts takedowns', async () => {
    const { sim } = await playable((project, m) => m.setRules(project, { respawn: 1, goal: 3 }));
    const [target] = sim.units;
    assert.equal(sim.config.rules.killsToWin, 3);
    target.takeDamage(1000, sim.config.rules.respawnDelay);
    for (let i = 0; i < 90; i++) tick(sim);
    assert.ok(target.alive, 'up again after a second');
    assert.ok(Math.abs(target.body.x + 3) < 3, 'from the start of its path');
});

test('a played round replays the same way', async () => {
    const { sim, scenario, scene, world, BIT } = await playable();
    const { Recorder, verifyReplay } = await load('apexis/src/core/replay.js');
    const recorder = new Recorder({ seed: sim.seed, hz: 60 });
    for (let i = 0; i < 240; i++) {
        const aim = aimAt(sim, sim.units[0]);
        const pull = i % 30 === 5;
        const n = sim.tick + 1;
        const command = { tick: n, endMs: n * 1000 / 60, ...aim, moveX: 0, moveY: i < 60 ? 1 : 0, held: pull ? BIT.fire : 0, pressed: pull ? BIT.fire : 0, fire: pull ? { ...aim, ms: 0 } : null };
        sim.step(command);
        recorder.record(command, sim);
    }
    const result = verifyReplay(recorder.toJSON(), () => new scenario.Sim({ scene, world, config: scenario.config, seed: sim.seed }));
    assert.equal(result.ok, true, JSON.stringify(result.divergence));
});

test('an exported page holds the project safely and only once', async () => {
    const { m } = await arena();
    const { exportGame, fileName, PROJECT_PLACE } = await load('apexis/src/project/export.js');
    const template = `<title>APEXIS game</title><script type="application/json" id="apexis-project">${PROJECT_PLACE}</script>`;
    const project = m.newProject({ id: 'p1', name: '</script><img src=x onerror=alert(1)> & "q"' });
    const html = exportGame(template, project);
    assert.equal(html.indexOf('</script>'), html.lastIndexOf('</script>'), 'nothing in the data ends the element');
    assert.match(html, /<title>&#60;\/script&#62;&#60;img src=x onerror=alert\(1\)&#62; &#38; &#34;q&#34;<\/title>/);
    const data = html.slice(html.indexOf('>', html.indexOf('<script')) + 1, html.lastIndexOf('</script>'));
    assert.equal(JSON.parse(data).name, project.name);
    assert.throws(() => exportGame('<p>', project), /no single place/);
    assert.equal(fileName('  My Yard: Night!  ', 'html'), 'my-yard-night.html');
    assert.equal(fileName('§§', 'json'), 'apexis-project.json');
});

// ------------------------------------------------------------ found in review

test('files that would break the Studio later are refused when they are read', async () => {
    const { m, history } = await arena();
    const problems = (mutate) => {
        const project = structuredClone(history.project);
        mutate(project);
        return m.validateProject(project).join(' | ');
    };
    // every type carries a peek and a path along when it is moved or placed, so both are checked
    assert.match(problems((p) => { p.scene.entities[0].path = 5; }), /"path" must be/);
    assert.match(problems((p) => { p.scene.entities[2].peek = 1; }), /"peek" is out of range/);
    assert.match(problems((p) => {
        p.prefabs.set = { name: 'Set', parts: [{ type: 'box', position: [0, 0.5, 0], size: [1, 1, 1], material: 'crate', path: {} }] };
    }), /"path" must be/);
    // long or hostile values make short messages, never an exception
    const long = 'k'.repeat(200000);
    assert.ok(problems((p) => { p.prefabs = { [long]: { name: 'x', parts: [{ type: 'spawn', position: [0, 0, 0] }] } }; }).length < 200);
    assert.match(problems((p) => { p.version = { toString: 1 }; }), /version \(an object\) is not supported/);
    assert.match(problems((p) => { p.scene.entities[0].type = { toString: 1 }; }), /unknown type/);
    assert.match(problems((p) => { p.scene.entities[0].material = { toString: 1 }; }), /unknown material/);
    assert.match(problems((p) => { p.scene.entities[2].mesh = { toString: 1 }; }), /no mesh asset/);
    assert.match(problems((p) => { p.scene.entities[3].yaw = 1e308; }), /"yaw" is out of range/);
    const deep = JSON.parse(`${'['.repeat(40)}${']'.repeat(40)}`);
    const text = m.serializeProject({ ...history.project, note: deep });
    assert.throws(() => m.readProject(text), /nested more than 16 levels/);
});

test('pictures must be whole, models may be any size, and built-in names are kept free', async () => {
    const { m, history } = await arena();
    const data = png(256, [10, 200, 90]);
    const asset = (bytes) => ({ kind: 'image', name: 'x', source: 'made for this test', license: 'CC0', data: bytes.toString('base64') });
    const withAsset = (bytes) => m.validateProject({ ...history.project, assets: { x: asset(bytes) } }).join();
    assert.equal(withAsset(data), '');
    assert.match(withAsset(data.subarray(0, 40)), /cut short/);
    const flipped = Buffer.from(data);
    flipped[50] ^= 1;
    assert.match(withAsset(flipped), /damaged/);

    // a model in millimetres is placed at a sensible size, not refused
    const mesh = m.parseObj(CUBE_OBJ.replace(/^v (.+)$/gm, (_, v) => `v ${v.split(' ').map((n) => n * 1000).join(' ')}`));
    const big = { kind: 'mesh', name: 'big', source: 'made for this test', license: 'CC0', data: m.encodeMesh(mesh), vertexCount: mesh.vertices.length / 6, triangleCount: mesh.indices.length / 3, size: mesh.size };
    assert.deepEqual(m.validateProject({ ...history.project, assets: { big } }), []);

    const added = m.addAsset(history.project, asset(data), 'wood');
    assert.equal(added.id, 'wood-2', '"wood" is a built-in texture');
    assert.deepEqual(m.validateProject(added.project), []);
    const many = Object.fromEntries(Array.from({ length: m.MAX_IMAGES + 1 }, (_, i) => [`p${i}`, asset(data)]));
    assert.match(m.validateProject({ ...history.project, assets: many }).join(), /more than 128 pictures/);
});

test('turning a selection one way and back leaves it where it was, and a drag back keeps redo', async () => {
    const { m, history } = await arena();
    const { selectionCentre } = await load('apexis/studio/viewport.js');
    let project = history.project;
    const ids = ['cover', 'spawn', 'target'];
    const made = m.makePrefab(project, ['cover', 'lamp'], 'pair');
    for (const [start, chosen] of [[project, ids], [made.project, [made.id, 'target']]]) {
        let turned = start;
        for (const degrees of [15, 15, 15, 15, 15, -15, -15, -15, -15, -15]) {
            turned = m.rotateEntities(turned, chosen, degrees * Math.PI / 180, selectionCentre(turned, new Set(chosen)));
        }
        for (const e of turned.scene.entities) {
            const before = start.scene.entities.find((x) => x.id === e.id);
            for (let a = 0; a < 3; a++) assert.ok(Math.abs(e.position[a] - before.position[a]) < 1e-4, `${e.id} drifted`);
        }
    }

    history.commit(m.moveEntities(history.project, ['cover'], [1, 0, 0]), 'move');
    history.undo();
    assert.ok(history.canRedo);
    const base = history.project;
    history.commit(m.moveEntities(base, ['cover'], [2, 0, 0]), 'move', 'drag-9');
    history.commit(base, 'move', 'drag-9'); // back to the start
    history.drop('drag-9');
    assert.equal(history.project, base);
    assert.ok(history.canRedo, 'the step undone before the drag can still be redone');
    history.redo();
    assert.equal(history.project.scene.entities.find((e) => e.id === 'cover').position[0], 1);
});

/** Storage like localStorage, in memory, that can be told to refuse writes. */
function fakeStorage() {
    const data = new Map();
    return {
        data,
        full: false,
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem(k, v) { if (this.full) throw new Error('QuotaExceededError'); data.set(k, String(v)); },
        removeItem: (k) => { data.delete(k); },
        key: (i) => [...data.keys()][i] ?? null,
        get length() { return data.size; },
    };
}

test('the library keeps earlier saves, repairs its list and says when a copy is damaged', async () => {
    const { m, history } = await arena();
    const { Library } = await load('apexis/studio/library.js');
    const storage = fakeStorage();
    const library = new Library({ storage, persistent: true });
    const one = history.project;
    const two = m.setName(one, 'Second');
    library.save(one, 1);
    library.save(two, 2);
    for (let i = 3; i < 10; i++) library.save(two, i); // nothing new: the first stays in the history
    assert.deepEqual(library.history(one.id).map((r) => r.project.name), ['Test yard']);

    library.draft(m.setName(two, 'Drafted'), 20);
    assert.equal(library.list()[0].name, 'Drafted');
    library.dropDraft(one.id);
    assert.deepEqual([library.list()[0].name, library.list()[0].at], ['Second', 9], 'the list shows the save again');

    const other = { ...one, id: 'p2', name: 'Other' };
    library.save(other, 30);
    storage.setItem('apexis.studio.index', '{"version":1,"projects":[{"id');
    const repaired = new Library({ storage, persistent: true });
    assert.deepEqual(repaired.list().map((p) => p.name).sort(), ['Other', 'Second']);
    assert.match(repaired.notes.join(), /2 stored projects were added back/);
    storage.setItem('apexis.studio.index', '{"version":1,"projects":{}}');
    assert.equal(new Library({ storage, persistent: true }).list().length, 2);
    storage.setItem('apexis.studio.index', JSON.stringify({ version: 1, projects: [{ id: 'p1', name: { toString: null }, at: 'x' }] }));
    assert.equal(new Library({ storage, persistent: true }).list().find((p) => p.id === 'p1').name, '(unnamed)');

    storage.setItem('apexis.studio.project.p2', '{"version":1,"at":');
    assert.equal(library.load('p2').saved.problem, 'it is damaged');
    assert.equal(library.load('nothing').saved.problem, null);
    storage.setItem('apexis.studio.history.p1', '[null, {}, 7]');
    assert.deepEqual(library.history('p1'), []);

    storage.full = true;
    assert.equal(library.save(m.setName(two, 'Third'), 40), false);
});

test('a full browser storage is still read', async () => {
    const { browserStorage } = await load('apexis/src/platform/storage.js');
    const storage = fakeStorage();
    storage.setItem('apexis.studio.index', '{}');
    storage.full = true;
    const found = browserStorage({ localStorage: storage });
    assert.equal(found.storage, storage);
    assert.equal(found.full, true);
    assert.equal(browserStorage({ get localStorage() { throw new Error('SecurityError'); } }).persistent, false);
});

test('a level works at any height, prefab names stay apart, and discarded changes can come back', async () => {
    const { m, history } = await arena();
    // the whole level 20 m down: nobody is sent back to a spawn for standing on it
    const low = structuredClone(history.project);
    for (const e of low.scene.entities) {
        e.position[1] -= 20;
        for (const p of e.path || []) p[1] -= 20;
    }
    assert.deepEqual(m.playProblems(low), []);
    const { loadScene } = await load('apexis/src/framework/scene.js');
    const { CollisionWorld } = await load('apexis/src/physics/world.js');
    const { MATERIALS } = await load('apexis/src/framework/materials.js');
    const { projectScenario } = await load('apexis/games/player/scenario.js');
    const { arenaFor, simFor } = await load('apexis/games/drill/scenarios.js');
    const scenario = projectScenario(low);
    const scene = loadScene(scenario.scene, MATERIALS);
    const arenaLow = arenaFor(scenario, scene);
    assert.ok(arenaLow.world instanceof CollisionWorld);
    assert.equal(arenaLow.nav, null, 'no navigation grid for targets that walk their own paths');
    const sim = simFor(scenario, arenaLow, 1);
    const walk = { moveX: 1, moveY: 0, yaw: 0, pitch: 0, fire: false, held: 0, pressed: 0, endMs: 0 };
    const from = sim.player.x;
    for (let i = 0; i < 60; i++) sim.step(walk);
    assert.ok(sim.player.x > from + 3, `walked from ${from} to ${sim.player.x}`);
    for (const body of [sim.player, ...sim.units.map((u) => u.body)]) assert.ok(body.y > -20.6 && body.y < -19, `standing at ${body.y}`);

    const first = m.makePrefab(history.project, ['cover'], 'Box');
    const second = m.makePrefab(first.project, ['lamp'], 'Box');
    assert.deepEqual(Object.values(second.project.prefabs).map((p) => p.name), ['Box', 'Box 2']);

    const { Library } = await load('apexis/studio/library.js');
    const library = new Library({ storage: fakeStorage(), persistent: true });
    library.save(history.project, 1);
    library.draft(m.setName(history.project, 'Unsaved'), 2);
    assert.equal(library.shelveDraft(history.project.id), true);
    assert.equal(library.load(history.project.id).draft.project, null);
    assert.deepEqual(library.history(history.project.id).map((r) => [r.project.name, r.unsaved]), [['Unsaved', true]]);
});
