// Milestone 1.9: systems of the reference game moved onto APEXIS code, each compared with what it
// replaces. Uses the Three.js the old tests use (tests/node_modules), as the reference.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, ROOT } = require('./apexis-harness.js');

/** Front-face hits from Three.js and from unitrays for one mesh, over many seeded rays. */
function compare(THREE, mesh, analytic, rng, count) {
    const raycaster = new THREE.Raycaster();
    const origin = new THREE.Vector3(), target = new THREE.Vector3(), direction = new THREE.Vector3();
    const e = mesh.matrixWorld.elements;
    const out = { t: 0, nx: 0, ny: 0, nz: 0 };
    let hits = 0, contacts = 0;
    const mismatches = [];
    const span = (s) => (rng.next() - 0.5) * s;
    for (let i = 0; i < count; i++) {
        // around the shape, sometimes inside it
        const reach = i % 4 === 0 ? 1 : 4;
        origin.set(e[12] + span(e[0] * reach), e[13] + span(e[5] * reach), e[14] + span(e[10] * reach));
        // mostly at the shape, sometimes anywhere
        target.set(e[12] + span(e[0] * 2.2), e[13] + span(e[5] * 1.1), e[14] + span(e[10] * 2.2));
        direction.subVectors(target, origin);
        if (i % 7 === 0) direction.set(span(1), span(1), span(1));
        if (direction.lengthSq() < 1e-12) continue;
        direction.normalize();

        raycaster.set(origin, direction);
        const three = raycaster.intersectObject(mesh);
        const hit = analytic((origin.x - e[12]) / e[0], (origin.y - e[13]) / e[5], (origin.z - e[14]) / e[10],
            direction.x / e[0], direction.y / e[5], direction.z / e[10], out);
        if (hit === null) { contacts++; continue; } // left to Three.js
        const agree = hit === three.length > 0 && (!hit || (Math.abs(out.t - three[0].distance) <= 1e-7 * (1 + out.t)
            && Math.abs(out.nx - three[0].face.normal.x) + Math.abs(out.ny - three[0].face.normal.y) + Math.abs(out.nz - three[0].face.normal.z) < 1e-6));
        if (hit) hits++;
        if (!agree) {
            mismatches.push({ i, origin: origin.toArray(), direction: direction.toArray(), analytic: hit ? { ...out } : null,
                three: three.map((h) => ({ t: h.distance, n: h.face.normal.toArray() })) });
        }
    }
    return { hits, contacts, mismatches };
}

test('box and prism rays match Three.js front-face triangle tests', async () => {
    const THREE = require('three');
    const [{ rayUnitBox, rayUnitPrism }, { Rng }] = await Promise.all([load('apexis/src/physics/unitrays.js'), load('apexis/src/core/rng.js')]);
    const rng = new Rng(19);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const shapes = [
        ['box', box, rayUnitBox],
        ...[8, 16, 32].map((sides) => [`prism ${sides}`, new THREE.CylinderGeometry(1, 1, 1, sides), (...ray) => rayUnitPrism(sides, ...ray)]),
    ];
    for (const [name, geometry, analytic] of shapes) {
        for (let trial = 0; trial < 6; trial++) {
            const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
            mesh.position.set((rng.next() - 0.5) * 80, rng.next() * 6, (rng.next() - 0.5) * 80);
            mesh.scale.set(0.05 + rng.next() * 20, 0.05 + rng.next() * 8, 0.05 + rng.next() * 20);
            mesh.updateMatrixWorld(true);
            const { hits, contacts, mismatches } = compare(THREE, mesh, analytic, rng, 4000);
            assert.ok(hits > 800, `${name}: only ${hits} hits, too few to compare`);
            assert.ok(contacts < 8, `${name}: ${contacts} random rays left to Three.js`);
            assert.deepEqual(mismatches.slice(0, 3), [], `${name}: ${mismatches.length} of 4000 rays differ`);
        }
    }
});

/**
 * Rays nearly along a face, aimed at its edges, corners and diagonals: the flatter the ray, the
 * further rounding can put a distance, and a margin that does not grow with it calls hits wrong.
 */
test('rays skimming a face answer like Three.js or not at all', async () => {
    const THREE = require('three');
    const [{ rayUnitBox, rayUnitPrism }, { Rng }] = await Promise.all([load('apexis/src/physics/unitrays.js'), load('apexis/src/core/rng.js')]);
    const rng = new Rng(31);
    const pick = (list) => list[Math.floor(rng.next() * list.length)];
    const small = (lo, hi) => 10 ** -(lo + rng.next() * (hi - lo));
    const raycaster = new THREE.Raycaster(), material = new THREE.MeshBasicMaterial();
    const geometries = new Map([[0, new THREE.BoxGeometry(1, 1, 1)], ...[8, 16, 32].map((n) => [n, new THREE.CylinderGeometry(1, 1, 1, n)])]);
    // the game's fallback when a box is missed by a ray that plainly passes through it
    const entry = (o, d, min, max) => {
        let near = -Infinity, far = Infinity, axis = null;
        for (const a of ['x', 'y', 'z']) {
            if (Math.abs(d[a]) < 1e-12) { if (o[a] <= min[a] || o[a] >= max[a]) return null; continue; }
            const [t1, t2] = [(min[a] - o[a]) / d[a], (max[a] - o[a]) / d[a]].sort((x, y) => x - y);
            if (t1 > near) { near = t1; axis = a; }
            far = Math.min(far, t2);
        }
        return axis === null || near <= 1e-6 || far - near <= 1e-4 || near > 110 ? null : near;
    };
    let answered = 0, rays = 0;
    const differences = [];
    for (let i = 0; i < 120000; i++) {
        const sides = pick([0, 0, 0, 0, 8, 16, 32]);
        const scale = sides ? [pick([0.5, 1, 2, 3]), pick([1, 2, 3, 9]), 0] : [pick([0.4, 1, 2.5, 4, 9, 17, 36]), pick([0.4, 1, 2, 3, 9]), pick([0.4, 1, 2, 4, 6, 36])];
        if (sides) scale[2] = scale[0];
        const position = [pick([-35.5, -5.5, 0, 7, 41.35]), scale[1] / 2 + pick([0, 0.3]), pick([-46, -4, 0, 3.5, 16])];
        const half = sides ? [scale[0], scale[1] / 2, scale[2]] : scale.map((v) => v / 2);
        // a point on an edge of face a, or a hair inside or outside it
        const a = pick([0, 1, 2]), b = pick([0, 1, 2].filter((x) => x !== a)), c = 3 - a - b;
        const s = pick([-1, 1]), t = pick([-1, 1]);
        const aim = [...position];
        aim[a] += s * half[a];
        aim[b] += t * half[b] + pick([-1, 0, 1]) * small(2, 14);
        const where = rng.next();
        if (where < 0.2) aim[c] += pick([-1, 1]) * half[c] + pick([-1, 0, 1]) * small(2, 14); // a corner
        else if (where < 0.35) aim[c] += (aim[b] - position[b]) / half[b] * half[c] * pick([-1, 1]); // a diagonal
        else aim[c] += (rng.next() * 2 - 1) * half[c];
        const turn = rng.next() * 2 * Math.PI, away = [0, 0, 0];
        away[b] = Math.cos(turn);
        away[c] = Math.sin(turn);
        away[a] = s * small(1, 11);
        const reach = rng.next() < 0.15 ? small(0, 3) : 0.5 + rng.next() * 108;
        const origin = new THREE.Vector3(...aim.map((v, k) => v + away[k] * reach));
        const direction = new THREE.Vector3(...aim).sub(origin).normalize();
        const mesh = new THREE.Mesh(geometries.get(sides), material);
        mesh.position.set(...position);
        mesh.scale.set(...scale);
        mesh.updateMatrixWorld(true);
        const e = mesh.matrixWorld.elements, out = { t: 0, nx: 0, ny: 0, nz: 0 };
        const local = [(origin.x - e[12]) / e[0], (origin.y - e[13]) / e[5], (origin.z - e[14]) / e[10],
            direction.x / e[0], direction.y / e[5], direction.z / e[10], out];
        const hit = sides ? rayUnitPrism(sides, ...local) : rayUnitBox(...local);
        rays++;
        if (hit === null) continue;
        answered++;
        raycaster.set(origin, direction);
        raycaster.far = 110;
        const three = raycaster.intersectObject(mesh);
        let was = three.length ? three[0].distance : null, is = hit && out.t <= 110 ? out.t : null;
        const normal = was !== null && is !== null ? three[0].face.normal : null;
        if (!sides) {
            const min = { x: position[0] - half[0], y: position[1] - half[1], z: position[2] - half[2] };
            const max = { x: position[0] + half[0], y: position[1] + half[1], z: position[2] + half[2] };
            was = was ?? entry(origin, direction, min, max);
            is = is ?? entry(origin, direction, min, max);
        }
        if ((was === null) !== (is === null) || (was !== null && Math.abs(was - is) > 5e-4)
            || (normal && Math.abs(out.nx - normal.x) + Math.abs(out.ny - normal.y) + Math.abs(out.nz - normal.z) > 1e-6)) {
            differences.push({ sides, position, scale, origin: origin.toArray(), direction: direction.toArray(), three: was, engine: is });
        }
    }
    assert.deepEqual(differences.slice(0, 3), [], `${differences.length} of ${answered} answers differ`);
    assert.ok(answered > rays / 4, `only ${answered} of ${rays} answered: the margin now turns too much away`);
});

/**
 * Rays between points on the shapes' own planes, axes and spokes, so that they graze edges, start
 * on surfaces and hit triangle diagonals, where Three.js's answer depends on rounding. Boxes are
 * compared as the game uses them: Three.js, then its fallback for a box it lets a ray through.
 */
test('where rays only touch or meet triangle edges, the engine code answers like Three.js or not at all', async () => {
    const THREE = require('three');
    const [{ rayUnitBox, rayUnitPrism }, { Rng }] = await Promise.all([load('apexis/src/physics/unitrays.js'), load('apexis/src/core/rng.js')]);
    const rng = new Rng(23);
    const pick = (list) => list[Math.floor(rng.next() * list.length)];
    const raycaster = new THREE.Raycaster(), material = new THREE.MeshBasicMaterial();
    const geometries = new Map([[0, new THREE.BoxGeometry(1, 1, 1)], ...[8, 16, 32].map((n) => [n, new THREE.CylinderGeometry(1, 1, 1, n)])]);
    // the game's fallback when the triangle test misses a box the ray plainly passes through
    const fallback = (o, d, min, max) => {
        let near = -Infinity, far = Infinity, axis = null;
        for (const a of ['x', 'y', 'z']) {
            if (Math.abs(d[a]) < 1e-12) { if (o[a] <= min[a] || o[a] >= max[a]) return null; continue; }
            const [t1, t2] = [(min[a] - o[a]) / d[a], (max[a] - o[a]) / d[a]].sort((x, y) => x - y);
            if (t1 > near) { near = t1; axis = a; }
            far = Math.min(far, t2);
        }
        return axis === null || near <= 1e-6 || far - near <= 1e-4 ? null : near;
    };
    let answered = 0, contacts = 0;
    const differences = [];
    for (let i = 0; i < 60000; i++) {
        const sides = pick([0, 0, 0, 8, 16, 32]);
        const scale = sides ? [pick([0.5, 1, 2, 3]), pick([1, 2, 3, 9]), 0] : [pick([1, 2, 4, 9, 17]), pick([1, 2, 3, 9]), pick([1, 2, 4, 6])];
        if (sides) scale[2] = scale[0];
        const position = [pick([-5.5, -3, 0, 2.5, 7]), scale[1] / 2, pick([-4, 0, 3.5, 16])];
        const half = sides ? [scale[0], scale[1] / 2, scale[2]] : scale.map((v) => v / 2);
        const point = () => new THREE.Vector3(...position.map((c, a) => c + half[a] * pick([-1, 1, 0, -0.5, 0.5, -5, 5])));
        // and some a hair off them, which makes rays very nearly parallel to a face
        const nudge = (v) => { if (rng.next() < 0.2) v[pick(['x', 'y', 'z'])] += pick([-1, 1]) * 10 ** -pick([6, 7, 8, 9, 10, 11, 12]); return v; };
        const origin = nudge(point()), target = nudge(point());
        if (origin.distanceTo(target) < 0.1) continue;
        const direction = target.sub(origin).normalize();
        const mesh = new THREE.Mesh(geometries.get(sides), material);
        mesh.position.set(...position);
        mesh.scale.set(...scale);
        mesh.updateMatrixWorld(true);
        const e = mesh.matrixWorld.elements, out = { t: 0, nx: 0, ny: 0, nz: 0 };
        const local = [(origin.x - e[12]) / e[0], (origin.y - e[13]) / e[5], (origin.z - e[14]) / e[10],
            direction.x / e[0], direction.y / e[5], direction.z / e[10], out];
        let hit = sides ? rayUnitPrism(sides, ...local) : rayUnitBox(...local);
        if (hit === null) { contacts++; continue; }
        answered++;
        raycaster.set(origin, direction);
        const three = raycaster.intersectObject(mesh);
        let was = three.length ? three[0].distance : null, is = hit ? out.t : null;
        if (!sides) {
            const min = { x: position[0] - half[0], y: position[1] - half[1], z: position[2] - half[2] };
            const max = { x: position[0] + half[0], y: position[1] + half[1], z: position[2] + half[2] };
            was = was ?? fallback(origin, direction, min, max);
            is = is ?? fallback(origin, direction, min, max);
        }
        if ((was === null) !== (is === null) || (was !== null && Math.abs(was - is) > 1e-9)) {
            differences.push({ sides, position, scale, origin: origin.toArray(), direction: direction.toArray(), three: was, engine: is });
        }
    }
    assert.deepEqual(differences.slice(0, 3), [], `${differences.length} of ${answered} answers differ`);
    assert.ok(answered > 20000 && contacts > 5000, `${answered} answered, ${contacts} left to Three.js: the rays no longer cover both`);

    // the case the old tests found: a line of sight from a box's edge, leaving it
    const [o, b] = [new THREE.Vector3(-14, 1.6, 14), new THREE.Vector3(-2, 1.6, 12)];
    const d = b.sub(o).normalize();
    assert.equal(rayUnitBox((o.x + 5.5) / 17, (o.y - 4.5) / 9, (o.z - 16) / 4, d.x / 17, d.y / 9, d.z / 4, {}), null);
});

test('the game carries the engine code exactly as it is in apexis/', async () => {
    const { embed, block, EMBEDDED, GAME } = await load('apexis/embed.js');
    const html = fs.readFileSync(GAME, 'utf8');
    assert.equal(embed(html), html, 'run node apexis/embed.js');
    for (const entry of EMBEDDED) {
        // nothing exported gets dropped on the way into the game
        const inGame = new Function(`${block(entry)}\nreturn ${entry.as};`)();
        assert.deepEqual(Object.keys(inGame).sort(), Object.keys(await load(entry.module)).sort());
    }
    // a checkout with Windows line endings embeds the same bytes, and an export it cannot carry is refused
    const source = fs.readFileSync(path.join(ROOT, EMBEDDED[0].module), 'utf8');
    assert.equal(block(EMBEDDED[0], source.replace(/\n/g, '\r\n')), block(EMBEDDED[0], source));
    for (const odd of ['export default rayUnitBox;', 'export * from "./x.js";', 'export { PARALLEL };', 'export let count = 0;', 'export async function later() {}']) {
        assert.throws(() => block(EMBEDDED[0], `${source}\n${odd}\n`), /cannot be embedded|imports/, odd);
    }
});

/** Several boxes as one indexed geometry, as the enemy's hit volumes are built. */
function mergedBoxes(THREE, rng) {
    const positions = [], uvs = [], indices = [];
    for (let box = 0; box < 4; box++) {
        const geometry = new THREE.BoxGeometry(0.1 + rng.next() * 0.5, 0.1 + rng.next() * 0.7, 0.1 + rng.next() * 0.4);
        if (box % 2) geometry.rotateZ(rng.next() * 3);
        geometry.translate((rng.next() - 0.5) * 0.6, (rng.next() - 0.5) * 1.2, (rng.next() - 0.5) * 0.4);
        const first = positions.length / 3;
        positions.push(...geometry.attributes.position.array);
        uvs.push(...geometry.attributes.uv.array);
        for (const i of geometry.index.array) indices.push(first + i);
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    merged.setIndex(indices);
    return merged;
}

/** A Three.js mesh as raycastMesh takes it. */
function described(mesh) {
    const { geometry } = mesh;
    const { index, drawRange } = geometry;
    const position = geometry.attributes.position;
    const total = index ? index.count : position.count;
    return {
        positions: position.array, indices: index ? index.array : null,
        start: Math.max(0, drawRange.start), end: Math.min(total, drawRange.start + drawRange.count),
        side: mesh.material.side, matrix: mesh.matrixWorld.elements, sphere: geometry.boundingSphere, box: geometry.boundingBox,
    };
}

test('mesh rays get the hits Three.js gets, to the last bit', async () => {
    const THREE = require('three');
    const [{ raycastMesh, FRONT_SIDE, BACK_SIDE, DOUBLE_SIDE }, { Rng }] = await Promise.all(
        [load('apexis/src/physics/meshray.js'), load('apexis/src/core/rng.js')]);
    assert.deepEqual([FRONT_SIDE, BACK_SIDE, DOUBLE_SIDE], [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]);
    const rng = new Rng(31);
    const pick = (list) => list[Math.floor(rng.next() * list.length)];
    const shapes = [
        new THREE.BoxGeometry(0.6, 0.9, 0.4), mergedBoxes(THREE, rng), mergedBoxes(THREE, rng), mergedBoxes(THREE, rng).toNonIndexed(),
        new THREE.CylinderGeometry(1, 1, 0.1, 32), new THREE.CircleGeometry(0.4, 24), new THREE.RingGeometry(0.2, 0.5, 20),
        new THREE.SphereGeometry(0.5, 12, 8),
    ];
    const drawn = mergedBoxes(THREE, rng);
    drawn.setDrawRange(36, 60);
    shapes.push(drawn);
    const raycaster = new THREE.Raycaster();
    const corner = new THREE.Vector3(), origin = new THREE.Vector3(), target = new THREE.Vector3(), direction = new THREE.Vector3();
    const differences = [];
    /** Both sides cast the raycaster's ray at the mesh; returns Three.js's hits. */
    const compare = (mesh, trial, i) => {
        const three = raycaster.intersectObject(mesh);
        const mine = raycastMesh(described(mesh), raycaster.ray.origin, raycaster.ray.direction, raycaster.near, raycaster.far, []);
        mine.sort((p, q) => p.distance - q.distance); // intersectObject sorts; both sorts are stable
        const plain = (h) => [h.distance, h.point.x, h.point.y, h.point.z, h.faceIndex, h.face.a, h.face.b, h.face.c, ...h.face.normal.toArray()];
        const own = (h) => [h.distance, h.x, h.y, h.z, h.face, h.a, h.b, h.c, h.nx, h.ny, h.nz];
        const is = mine.map(own), was = three.map(plain);
        if (is.length !== was.length || is.some((hit, n) => hit.some((value, m) => !Object.is(value, was[n][m])))) {
            differences.push({ trial, i, was, is });
        }
        return three;
    };
    let rays = 0, struck = 0, double = 0;
    for (let trial = 0; trial < 500; trial++) {
        const geometry = pick(shapes);
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        if (trial % 2) geometry.computeBoundingBox(); else geometry.boundingBox = null;
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: pick([THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]) }));
        mesh.position.set((rng.next() - 0.5) * 60, rng.next() * 4, (rng.next() - 0.5) * 60);
        mesh.rotation.set(trial % 3 ? 0 : (rng.next() - 0.5) * 3, rng.next() * 7, trial % 5 ? 0 : (rng.next() - 0.5) * 3, 'YXZ');
        // turned targets are flat on a side, mirrored and squashed meshes come too, and one with no inverse
        if (trial % 4 === 0) mesh.scale.set(pick([-1, 1]) * (0.2 + rng.next() * 3), 0.2 + rng.next() * 3, 0.2 + rng.next() * 3);
        if (trial % 97 === 96) mesh.scale.y = 0;
        mesh.updateMatrixWorld(true);
        const drawnCount = geometry.index ? geometry.index.count : geometry.attributes.position.count;
        const at = (k) => corner.fromBufferAttribute(geometry.attributes.position, geometry.index ? geometry.index.array[k] : k)
            .applyMatrix4(mesh.matrixWorld).clone();
        for (let i = 0; i < 120; i++) {
            const k = 3 * Math.floor(rng.next() * (drawnCount / 3));
            const [a, b, c] = [at(k), at(k + 1), at(k + 2)];
            // at a corner, along an edge, or inside the triangle
            const u = pick([0, 0.5, 1, rng.next()]), v = pick([0, 1 - u, (1 - u) * rng.next()]);
            target.copy(a).multiplyScalar(1 - u - v).addScaledVector(b, u).addScaledVector(c, v);
            const span = () => (rng.next() - 0.5) * pick([0.3, 6, 40]);
            origin.set(mesh.position.x + span(), mesh.position.y + span(), mesh.position.z + span());
            if (i % 11 === 0) origin.x = target.x; // along an axis
            if (i % 13 === 0) { origin.x = target.x; origin.y = target.y; }
            direction.subVectors(target, origin);
            if (i % 9 === 0) direction.set(rng.next() - 0.5, rng.next() - 0.5, rng.next() - 0.5);
            if (i % 17 !== 16) direction.normalize(); // some callers' rays are not of length one
            raycaster.ray.origin.copy(origin);
            raycaster.ray.direction.copy(direction);
            raycaster.near = i % 19 === 18 ? 2 : 0;
            raycaster.far = i % 7 === 6 ? rng.next() * 30 : Infinity;
            const three = compare(mesh, trial, i);
            rays++;
            if (three.length) struck++;
            if (three.length > 1) double++;
            if (three.length && i % 5 === 0) { // a hit exactly at near or far still counts
                raycaster.near = three[0].distance;
                raycaster.far = three[three.length - 1].distance;
                compare(mesh, trial, i);
            }
        }
    }
    // a mesh with no inverse straight after a sound one in the same place: nothing of the first may linger
    const sound = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const flat = sound.clone();
    flat.scale.y = 0;
    for (const mesh of [sound, flat]) {
        mesh.geometry.computeBoundingSphere();
        mesh.position.set(3, 1, -2);
        mesh.updateMatrixWorld(true);
    }
    raycaster.near = 0;
    raycaster.far = Infinity;
    raycaster.ray.origin.set(3.1, 1.2, 4);
    raycaster.ray.direction.set(0, -0.05, -1).normalize();
    assert.ok(compare(sound, 'sound', 0).length > 0);
    assert.equal(compare(flat, 'flat', 0).length, 0);
    assert.deepEqual(differences.slice(0, 2), [], `${differences.length} of ${rays} rays differ`);
    assert.ok(struck > rays / 4 && double > rays / 50, `${struck} rays struck, ${double} more than once, of ${rays}`);
});

const MAPS = ['ascent', 'bind', 'haven', 'icebox', 'lotus', 'split', 'skyline'];

/** Runs in the game: casts seeded rays through the shot index with both hit tests and compares. */
function compareShotIndex({ map, rays }) {
    rebuildMapPreset(map);
    let state = 7 + map.length * 977;
    const random = () => { // mulberry32
        let t = (state = (state + 0x6d2b79f5) | 0);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pieces = mapPieces.filter((p) => !p.disabled);
    const area = pieces.reduce((box, p) => box.union(p.bounds), new THREE.Box3());
    const size = area.getSize(new THREE.Vector3());
    const normalMatrix = new THREE.Matrix3();
    const cast = (origin, direction, far, engine) => {
        window.APEXIS_HITS = engine;
        raycaster.near = 0;
        raycaster.far = far;
        raycaster.ray.origin.copy(origin);
        raycaster.ray.direction.copy(direction);
        _shotHits.length = 0;
        envShotIndex.raycast(raycaster.ray, far);
        _shotHits.sort(compareHitDistance);
        const hits = [];
        for (const h of _shotHits) {
            // a ray through the diagonal of a face meets both its triangles: count the surface once
            if (hits.some((o) => o.object === h.object && Math.abs(o.distance - h.distance) < 1e-6)) continue;
            const n = h.face.normal.clone().applyMatrix3(normalMatrix.getNormalMatrix(h.object.matrixWorld)).normalize();
            hits.push({ object: h.object, distance: h.distance, normal: n, point: h.point.clone() });
        }
        return hits;
    };
    /** Whether a hit lies on an edge of its piece's bounds, where two faces meet. */
    const onEdge = (hit) => {
        const b = new THREE.Box3().setFromObject(hit.object);
        let faces = 0;
        for (const axis of ['x', 'y', 'z']) if (Math.min(Math.abs(hit.point[axis] - b.min[axis]), Math.abs(hit.point[axis] - b.max[axis])) < 1e-5) faces++;
        return faces >= 2;
    };
    const same = (a, b) => a.object === b.object && Math.abs(a.distance - b.distance) <= 1e-6 * (1 + a.distance) && a.normal.distanceTo(b.normal) < 1e-5;

    // faces of two pieces in one plane, overlapping: a ray there meets both at one distance
    const seams = [];
    for (const p of pieces) for (const q of pieces) {
        if (p === q) continue;
        for (const axis of ['x', 'y', 'z']) for (const side of ['min', 'max']) {
            if (p.bounds[side][axis] !== q.bounds[side][axis]) continue;
            const lo = {}, hi = {};
            const others = ['x', 'y', 'z'].filter((a) => a !== axis);
            for (const a of others) { lo[a] = Math.max(p.bounds.min[a], q.bounds.min[a]); hi[a] = Math.min(p.bounds.max[a], q.bounds.max[a]); }
            if (others.every((a) => hi[a] - lo[a] > 0.01)) seams.push({ axis, others, out: side === 'max' ? 1 : -1, at: p.bounds[side][axis], lo, hi });
        }
    }
    /** A ray from outside that face, at a random point of the overlap. */
    const aimAtSeam = (origin, direction) => {
        const seam = seams[Math.floor(random() * seams.length)];
        origin[seam.axis] = seam.at + seam.out * (0.5 + random() * 10);
        const point = new THREE.Vector3();
        point[seam.axis] = seam.at;
        for (const a of seam.others) {
            point[a] = seam.lo[a] + random() * (seam.hi[a] - seam.lo[a]);
            origin[a] = point[a] + (random() - 0.5) * 8;
        }
        direction.subVectors(point, origin);
    };

    // count what the engine code answers, so a change that sends everything to Three.js cannot pass
    const real = window.apexisRaycastLeaf;
    let asked = 0, answered = 0;
    window.apexisRaycastLeaf = (proxy) => {
        const done = real(proxy);
        if (Math.abs(raycaster.ray.direction.lengthSq() - 1) < 1e-9) { asked++; if (done) answered++; }
        return done;
    };

    let compared = 0, struck = 0, edges = 0, reordered = 0;
    const differences = [];
    const origin = new THREE.Vector3(), target = new THREE.Vector3(), direction = new THREE.Vector3();
    for (let i = 0; i < rays; i++) {
        origin.set(area.min.x + random() * size.x, random() * Math.min(12, area.max.y + 2), area.min.z + random() * size.z);
        if (i % 4 === 3 && seams.length) aimAtSeam(origin, direction);
        else if (i % 3 === 0) direction.set(random() - 0.5, (random() - 0.5) * 0.4, random() - 0.5);
        else {
            // at a piece: anywhere on it, or near one of its edges
            const b = pieces[Math.floor(random() * pieces.length)].bounds;
            const pick = (axis) => (random() < (i % 3 === 1 ? 0 : 0.66) ? (random() < 0.5 ? b.min[axis] : b.max[axis]) + (random() - 0.5) * 1e-3
                : b.min[axis] + random() * (b.max[axis] - b.min[axis]));
            target.set(pick('x'), pick('y'), pick('z'));
            direction.subVectors(target, origin);
        }
        if (direction.lengthSq() < 1e-9) continue;
        direction.normalize();
        if (i % 7 === 6) direction.multiplyScalar(0.4 + random() * 1.6); // some callers' rays are not of length one
        const far = i % 5 === 0 ? 5 + random() * 40 : WEAPON_RANGE;
        const before = cast(origin, direction, far, false);
        const after = cast(origin, direction, far, true);
        compared++;
        if (before.length) struck++;
        if (before.length === after.length && before.every((h, k) => same(h, after[k]))) continue;
        const odd = [...before.filter((h) => !after.some((o) => same(h, o))), ...after.filter((h) => !before.some((o) => same(o, h)))];
        // the same hits in another order would give a shot another surface where pieces share a face
        if (!odd.length && before.length === after.length) reordered++;
        // two faces meet on an edge, and the two tests may name different ones
        if (odd.length && odd.every(onEdge)) { edges++; continue; }
        differences.push({ i, origin: origin.toArray(), direction: direction.toArray(), far,
            three: before.map((h) => [h.distance, ...h.normal.toArray()]), engine: after.map((h) => [h.distance, ...h.normal.toArray()]) });
    }
    window.APEXIS_HITS = false;
    window.apexisRaycastLeaf = real;
    return { pieces: pieces.length, seams: seams.length, asked, answered, compared, struck, reordered, edges, differences: differences.slice(0, 3), count: differences.length };
}

test('in the game, the shot index hits the same with engine code as with Three.js, on every map', { timeout: 900000 }, async () => {
    const { boot, closeBrowser } = require('./harness.js');
    try {
        const { page, errors } = await boot({ file: 'game/valorant-fps.html' });
        // the engine code is in use unless it is switched off
        const byDefault = await page.evaluate(() => {
            rebuildMapPreset('ascent');
            const real = window.apexisRaycastLeaf;
            const count = () => {
                let answered = 0;
                window.apexisRaycastLeaf = (proxy) => { const done = real(proxy); if (done) answered++; return done; };
                raycaster.near = 0;
                raycaster.far = WEAPON_RANGE;
                raycaster.ray.origin.set(0, 1.7, 0);
                raycaster.ray.direction.set(0.6, 0, 0.8);
                _shotHits.length = 0;
                envShotIndex.raycast(raycaster.ray, WEAPON_RANGE);
                window.apexisRaycastLeaf = real;
                return answered;
            };
            delete window.APEXIS_HITS;
            const unset = count();
            window.APEXIS_HITS = false;
            return { unset, off: count() };
        });
        assert.ok(byDefault.unset > 0, 'the engine code is not used by default');
        assert.equal(byDefault.off, 0, 'window.APEXIS_HITS = false does not switch the engine code off');
        for (const map of MAPS) {
            const result = await page.evaluate(compareShotIndex, { map, rays: 6000 });
            console.log(`${map}: ${result.pieces} pieces, ${result.seams} shared faces, ${result.compared} rays, ${result.struck} hit something, `
                + `engine code answered ${result.answered} of ${result.asked} piece tests, ${result.reordered} reordered, ${result.edges} differ on an edge`);
            assert.ok(result.struck > result.compared / 3, `${map}: too few hits to compare`);
            assert.deepEqual(result.differences, [], `${map}: ${result.count} rays differ`);
            assert.equal(result.reordered, 0, `${map}: hits came out in another order`);
            assert.equal(result.edges, 0, `${map}: rays differ on an edge`);
            assert.ok(result.answered > result.asked * 0.9, `${map}: the engine code is not doing the hit tests`);
        }
        // Veto's interceptor passes the flat distance as its sight ray's length: through a drum on Haven
        // Three.js lets that ray by, and the switch must not change what the drone can zap
        const zap = await page.evaluate(() => {
            rebuildMapPreset('haven');
            const drone = new THREE.Vector3(18.21474376320839, 10.65, 38.528085792437196);
            const enemy = new THREE.Vector3(10.861622257311002, 0, 43.66928060656729);
            const sees = (engine) => {
                window.APEXIS_HITS = engine;
                const clear = agentSystem.hasWallLineOfSight(drone, enemy, Math.hypot(enemy.x - drone.x, enemy.z - drone.z));
                window.APEXIS_HITS = false;
                return clear;
            };
            return { three: sees(false), engine: sees(true) };
        });
        assert.deepEqual(zap, { three: true, engine: true });
        // a target standing flush in a wall: both are met at one distance, and Three.js's order must hold
        const flush = await page.evaluate(() => {
            rebuildMapPreset('ascent');
            const target = targetObjects.find((t) => t.type === 'box');
            const walls = mapPieces.filter((p) => !p.disabled && p.proxy.geometry === unitBoxGeometry && p.bounds.max.x - p.bounds.min.x >= 2.5
                && p.bounds.min.y <= 0.2 && p.bounds.max.y >= 2.5).slice(0, 6);
            let seed = 5;
            const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
            const off = () => (random() < 0.5 ? -1 : 1) * (0.3 + random() * 0.6); // past the cross on the target's face
            let tied = 0, differ = 0;
            for (const wall of walls) {
                const face = wall.bounds.max.z, middle = (wall.bounds.min.x + wall.bounds.max.x) / 2;
                activateTarget(target, middle, 1.3, face - Math.fround(0.05), null); // its face in the wall's face
                target.mesh.rotation.set(0, 0, 0);
                for (let i = 0; i < 4000; i++) {
                    const point = new THREE.Vector3(middle + off(), 1.3 + off(), face);
                    const origin = new THREE.Vector3(point.x + (random() - 0.5) * 6, point.y + (random() - 0.5) * 2, face + 1 + random() * 9);
                    if (i % 2) { // and nearly along the face, where the distances differ most
                        const away = (random() < 0.5 ? -1 : 1) * (1 + random() * 30);
                        origin.set(point.x + away, point.y + (random() - 0.5) * 0.2, face + Math.abs(away) * 10 ** (-6 + random() * 3));
                    }
                    const met = (engine) => {
                        window.APEXIS_HITS = engine;
                        raycaster.near = 0;
                        raycaster.far = WEAPON_RANGE;
                        raycaster.ray.origin.copy(origin);
                        raycaster.ray.direction.copy(point).sub(origin).normalize();
                        const hits = collectShotIntersections().slice(0, 2).map((h) => shootableOwners.get(h.object).kind);
                        window.APEXIS_HITS = undefined;
                        return hits.join();
                    };
                    const three = met(false), engine = met(undefined);
                    if (three.includes('env') && three.includes('target')) tied++;
                    if (three !== engine) differ++;
                }
            }
            // one ray found 2.5 millionths of a radian off such a face: the engine's wall distance there is
            // a billionth short of the target's, where Three.js's is just past it
            rebuildMapPreset('bind');
            activateTarget(target, -48.25, 1.3, -10 - Math.fround(0.05), null);
            target.mesh.rotation.set(0, 0, 0);
            const nearly = (engine) => {
                window.APEXIS_HITS = engine;
                raycaster.near = 0;
                raycaster.far = WEAPON_RANGE;
                raycaster.ray.origin.set(-30.946933759865352, 0.9516458362806588, -9.999956987683545);
                raycaster.ray.direction.set(-0.999997422318248, -0.002270539683943945, -0.0000025304290735610135);
                const hits = collectShotIntersections().slice(0, 2).map((h) => shootableOwners.get(h.object).kind);
                window.APEXIS_HITS = undefined;
                return hits.join();
            };
            return { walls: walls.length, tied, differ, nearly: [nearly(false), nearly(undefined)] };
        });
        console.log(`a target flush in ${flush.walls} walls: ${flush.tied} rays met both first, ${flush.differ} in another order`);
        assert.ok(flush.tied > 2000, 'the rays met too few ties');
        assert.equal(flush.differ, 0, 'a wall and a target at one distance came out in another order');
        assert.deepEqual(flush.nearly, ['target,env', 'target,env'], 'along a face, a wall and a target came out in another order');
        // a hit at the very end of a ray's reach: whether it counts is down to how Three.js measures it.
        // So end each ray's reach exactly on the first thing it meets, as either side measures it
        const ends = await page.evaluate(() => {
            let seed = 13, rays = 0;
            const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
            const differ = [];
            for (const map of ['bind', 'skyline']) {
                rebuildMapPreset(map);
                const pieces = mapPieces.filter((p) => !p.disabled);
                for (let i = 0; i < 3000; i++) {
                    const b = pieces[Math.floor(random() * pieces.length)].bounds;
                    const target = new THREE.Vector3(b.min.x + random() * (b.max.x - b.min.x), b.min.y + random() * (b.max.y - b.min.y),
                        b.min.z + random() * (b.max.z - b.min.z));
                    const origin = new THREE.Vector3(target.x + (random() - 0.5) * 30, 0.3 + random() * 4, target.z + (random() - 0.5) * 30);
                    const direction = target.sub(origin).normalize();
                    const met = (engine, near, far) => {
                        window.APEXIS_HITS = engine;
                        raycaster.near = near;
                        raycaster.far = far;
                        raycaster.ray.origin.copy(origin);
                        raycaster.ray.direction.copy(direction);
                        const hits = collectShotIntersections().filter((h) => shootableOwners.get(h.object).kind === 'env');
                        window.APEXIS_HITS = undefined;
                        return { pieces: hits.map((h) => h.object.id).join(), first: hits.length ? hits[0].distance : 0 };
                    };
                    for (const limit of new Set([met(false, 0, WEAPON_RANGE).first, met(undefined, 0, WEAPON_RANGE).first])) {
                        if (!limit) continue;
                        rays++;
                        for (const [near, far] of [[0, limit], [limit, WEAPON_RANGE]]) {
                            const three = met(false, near, far).pieces, engine = met(undefined, near, far).pieces;
                            if (three !== engine && differ.length < 5) differ.push({ map, i, near, far, three, engine });
                        }
                    }
                }
            }
            raycaster.near = 0;
            return { rays, differ };
        });
        assert.ok(ends.rays > 5000, `only ${ends.rays} rays met something to end on`);
        assert.deepEqual(ends.differ, [], 'at the end of a reach another set of pieces was met');
        assert.deepEqual(errors, []);
    } finally {
        await closeBrowser();
    }
});

/**
 * Runs in the game: poses the enemies and targets as play can leave them, then casts seeded rays
 * with three settings of the switches and compares every hit record.
 */
function compareActorHits({ seed, rays }) {
    let state = seed;
    const random = () => { // mulberry32
        let t = (state = (state + 0x6d2b79f5) | 0);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const actors = () => enemyObjects.filter((e) => e.isActive && !e.hit).concat(targetObjects.filter((t) => t.active && !t.hit));
    const enemies = enemyObjects.filter((e) => e.isActive && !e.hit);
    enemies.forEach((e, i) => {
        const x = -8 + (i % 3) * 2.5 + random(), z = Math.floor(i / 3) * 3 - 2 + random();
        e.mesh.position.set(x, 0, z);
        Object.assign(e.position, { x, y: 0, z });
        // turned; one left pitched as a revived bot can be, one swaying as a reloading bot can
        e.mesh.rotation.set(i === 1 ? -1.15 : 0, random() * Math.PI * 2 - Math.PI, i === 2 ? 0.16 : 0);
        if (i === 3) e.mesh.scale.set(1.18, 1.06, 1.18);
        // and the last stands exactly in the first, so that two actors are met at one distance
        if (i === enemies.length - 1 && i > 0) {
            e.mesh.position.copy(enemies[0].mesh.position);
            Object.assign(e.position, { x: enemies[0].position.x, y: 0, z: enemies[0].position.z });
            e.mesh.rotation.copy(enemies[0].mesh.rotation);
            e.mesh.scale.copy(enemies[0].mesh.scale);
        }
        e.poseDirty = true;
        syncEnemyBroadphase(e);
    });
    // a box target flush in a wall: the wall and the target's face are one plane
    const flush = targetObjects.find((t) => t.type === 'box' && t.active && !t.hit);
    const wall = mapPieces.find((p) => !p.disabled && p.proxy.geometry === unitBoxGeometry && p.bounds.max.x - p.bounds.min.x >= 2.5
        && p.bounds.min.y <= 0.2 && p.bounds.max.y >= 2.5);
    if (flush && wall) {
        activateTarget(flush, (wall.bounds.min.x + wall.bounds.max.x) / 2, 1.3, wall.bounds.max.z - Math.fround(0.05), null);
        flush.mesh.rotation.set(0, 0, 0);
    }
    simTime = 1000 + random() * 100000; // moving targets are posed from the clock

    const list = actors();
    for (const a of list) a.mesh.updateMatrixWorld(true);
    // between shots, as in play: an enemy walks and turns without being placed anew, and the clock runs on
    const move = () => {
        const movable = enemies.slice(1, -1); // the two that stand in each other stay
        const e = movable[Math.floor(random() * movable.length)];
        if (e) {
            e.mesh.position.x += random() - 0.5;
            e.mesh.position.z += random() - 0.5;
            Object.assign(e.position, { x: e.mesh.position.x, z: e.mesh.position.z });
            e.mesh.rotation.y += random() - 0.5;
            e.poseDirty = true;
            syncEnemyBroadphase(e);
        }
        simTime += random() * 3000;
    };
    const box = new THREE.Box3(), at = new THREE.Vector3(), other = new THREE.Vector3(), origin = new THREE.Vector3();
    const aim = (i) => {
        let a = list[Math.floor(random() * list.length)];
        if (flush && wall && i % 8 === 3) a = flush;
        if (a.moveData) { evaluateMovingTargetPose(a, simTime); a.mesh.updateMatrixWorld(true); }
        box.setFromObject(a.mesh).expandByScalar(0.15);
        at.set(box.min.x + random() * (box.max.x - box.min.x), box.min.y + random() * (box.max.y - box.min.y),
            box.min.z + random() * (box.max.z - box.min.z));
        if (i % 4 === 1) { // a corner of a hit triangle, or a point on its edge
            const leaf = a.leaves[Math.floor(random() * a.leaves.length)];
            const { position } = leaf.geometry.attributes, index = leaf.geometry.index;
            const k = Math.floor(random() * (index.count / 3)) * 3;
            at.fromBufferAttribute(position, index.getX(k));
            at.lerp(other.fromBufferAttribute(position, index.getX(k + 1)), random() < 0.5 ? 0 : random()).applyMatrix4(leaf.matrixWorld);
        }
        const distance = i % 5 === 0 ? 0.3 + random() * 3 : 3 + random() * 25;
        const yaw = random() * Math.PI * 2, pitch = (random() - 0.45) * 1.2;
        origin.set(at.x + Math.cos(yaw) * Math.cos(pitch) * distance, Math.max(0.05, at.y + Math.sin(pitch) * distance),
            at.z + Math.sin(yaw) * Math.cos(pitch) * distance);
        if (i % 11 === 0) box.getCenter(origin); // from inside the actor
        if (i % 6 === 2) {
            // level and side-on at leg height, where the legs' outer faces lie in the torso's planes
            const y = 0.2 + random() * 0.55, z = (random() - 0.5) * 0.3;
            a.mesh.localToWorld(origin.set((random() < 0.5 ? -1 : 1) * (2 + random() * 8), y, z));
            a.mesh.localToWorld(at.set(0, y, z));
        }
        if (flush && wall && i % 8 === 3) { // straight into the flush target, past its cross
            at.set(flush.mesh.position.x + (random() < 0.5 ? -1 : 1) * (0.3 + random() * 0.6),
                flush.mesh.position.y + (random() < 0.5 ? -1 : 1) * (0.3 + random() * 0.6), wall.bounds.max.z);
            origin.set(at.x + (random() - 0.5) * 6, at.y + (random() - 0.5) * 2, at.z + 1 + random() * 9);
        }
        const direction = at.clone().sub(origin);
        if (i % 13 === 0) direction.set(random() - 0.5, random() - 0.5, random() - 0.5);
        if (direction.lengthSq() < 1e-9) return false;
        raycaster.near = 0;
        raycaster.far = i % 6 === 0 ? 3.8 : i % 6 === 1 ? 30 : WEAPON_RANGE; // a knife's reach, a short beam, a gun
        raycaster.ray.origin.copy(origin);
        raycaster.ray.direction.copy(direction.normalize());
        return true;
    };

    const cast = (engine, engineActors) => {
        window.APEXIS_HITS = engine;
        window.APEXIS_ACTOR_HITS = engineActors;
        const records = collectShotIntersections().map((h) => {
            const owner = shootableOwners.get(h.object), n = h.face.normal;
            return { env: owner.kind === 'env', object: h.object, distance: h.distance,
                exact: [h.distance, h.point.x, h.point.y, h.point.z, h.faceIndex, h.face.a, h.face.b, h.face.c, n.x, n.y, n.z] };
        });
        window.APEXIS_HITS = window.APEXIS_ACTOR_HITS = undefined;
        return records;
    };
    const identical = (a, b) => a.object === b.object && a.exact.every((value, i) => Object.is(value, b.exact[i]));
    // against Three.js for the map too, a map distance may differ in its last bits, but not the order
    const sameOrder = (a, b) => a.object === b.object && (a.env ? Math.abs(a.distance - b.distance) <= 1e-9 * (1 + a.distance) : identical(a, b));

    const real = window.apexisRaycastActor, realLeaf = window.raycastLeaf;
    let asked = 0, answered = 0, strayed = 0;
    window.apexisRaycastActor = (leaf) => { const done = real(leaf); asked++; if (done) answered++; return done; };
    window.raycastLeaf = (leaf) => { // with the switch on, no enemy or target leaf may reach Three.js
        if (window.APEXIS_ACTOR_HITS !== false && window.APEXIS_HITS !== false && shootableOwners.get(leaf).kind !== 'env') strayed++;
        realLeaf(leaf);
    };
    const result = { enemies: enemies.length, targets: list.length - enemies.length, rays: 0, struck: 0, partTies: 0, actorTies: 0, wallTies: 0, differences: [] };
    const describe = (records) => records.map((r) => [r.env ? 'map' : shootableOwners.get(r.object).actor.leaves.indexOf(r.object), ...r.exact.slice(0, 4)]);
    for (let i = 0; i < rays; i++) {
        if (i % 50 === 49) move();
        if (!aim(i)) continue;
        const ray = [...raycaster.ray.origin.toArray(), ...raycaster.ray.direction.toArray(), raycaster.far];
        const three = cast(false, false), before = cast(undefined, false), engine = cast(undefined, true);
        result.rays++;
        const hits = engine.filter((r) => !r.env);
        if (hits.length) result.struck++;
        for (let k = 1; k < engine.length; k++) {
            if (engine[k].distance - engine[k - 1].distance > 1e-9) continue;
            if (engine[k].env !== engine[k - 1].env) result.wallTies++;
            else if (engine[k].env || engine[k].object === engine[k - 1].object) continue;
            else if (shootableOwners.get(engine[k].object).actor === shootableOwners.get(engine[k - 1].object).actor) result.partTies++;
            else result.actorTies++;
        }
        const matches = (other, same) => other.length === engine.length && other.every((r, k) => same(r, engine[k]));
        if (!matches(before, identical) || !matches(three, sameOrder)) {
            result.differences.push({ i, ray, three: describe(three), before: describe(before), engine: describe(engine) });
        }
    }
    window.apexisRaycastActor = real;
    window.raycastLeaf = realLeaf;
    return { ...result, asked, answered, strayed, count: result.differences.length, differences: result.differences.slice(0, 2) };
}

test('in the game, shots hit enemies and targets the same with engine code as with Three.js', { timeout: 900000 }, async () => {
    const { boot, closeBrowser } = require('./harness.js');
    // the content tier decides the hit volumes: high has arms, a weapon and ringed targets
    const tier = (value) => localStorage.setItem('valorant_v16_user_settings', JSON.stringify({ contentTierMode: value }));
    const run = async (value, scenarios) => {
        const { page, errors, frames } = await boot({ file: 'game/valorant-fps.html', quality: 'low', initScript: tier, initArg: value });
        assert.equal(await page.evaluate(() => contentTier), value);
        for (const [seed, [mode, map]] of scenarios.entries()) {
            await page.evaluate(([mode, map]) => { tacticalDirector.setGameMode(mode); tacticalDirector.cycleMapPreset(map); }, [mode, map]);
            await frames(2);
            const result = await page.evaluate(compareActorHits, { seed: seed * 101 + value.length, rays: 2500 });
            console.log(`${value} ${mode} ${map}: ${result.enemies} enemies, ${result.targets} targets, ${result.struck} of ${result.rays} rays `
                + `struck one; ties: ${result.partTies} between an actor's parts, ${result.actorTies} between actors, ${result.wallTies} with the map; `
                + `${result.answered} of ${result.asked} leaf tests`);
            assert.deepEqual(result.differences, [], `${value} ${mode} ${map}: ${result.count} rays differ`);
            assert.ok(result.struck > result.rays / 3, `${mode} ${map}: too few hits to compare`);
            assert.ok(result.asked > 0 && result.answered === result.asked && result.strayed === 0,
                `${mode} ${map}: ${result.strayed} leaf tests went past the engine code, ${result.asked - result.answered} were turned down`);
            if (mode === 'wave') {
                assert.ok(result.partTies > 0 && result.actorTies > 0 && result.wallTies > 0, `${mode} ${map}: the rays met too few kinds of tie`);
            }
        }
        assert.deepEqual(errors, []);
    };
    try {
        const { page } = await boot({ file: 'game/valorant-fps.html', quality: 'low' });
        const calls = await page.evaluate(() => {
            const real = window.apexisRaycastActor;
            const used = (engine, engineActors) => {
                let count = 0;
                window.apexisRaycastActor = (leaf) => { count++; return real(leaf); };
                const actor = enemyObjects.find((e) => e.isActive && !e.hit);
                raycaster.near = 0;
                raycaster.far = WEAPON_RANGE;
                raycaster.ray.origin.copy(actor.mesh.position).add(new THREE.Vector3(0, 1, 8));
                raycaster.ray.direction.set(0, 0, -1);
                window.APEXIS_HITS = engine;
                window.APEXIS_ACTOR_HITS = engineActors;
                collectShotIntersections();
                window.APEXIS_HITS = window.APEXIS_ACTOR_HITS = undefined;
                window.apexisRaycastActor = real;
                return count;
            };
            return { unset: used(undefined, undefined), on: used(undefined, true), off: used(undefined, false), allOff: used(false, true) };
        });
        assert.ok(calls.unset > 0, 'the actor hit tests are not on by default');
        assert.ok(calls.on > 0, 'window.APEXIS_ACTOR_HITS = true does not switch them on');
        assert.deepEqual([calls.off, calls.allOff], [0, 0], 'a switch does not turn them off');
        await run('high', [...MAPS.map((map) => ['wave', map]), ['range', 'ascent'], ['retake', 'bind'], ['deathmatch', 'icebox'], ['match', 'haven']]);
        await run('low', [['wave', 'ascent']]);
    } finally {
        await closeBrowser();
    }
});
