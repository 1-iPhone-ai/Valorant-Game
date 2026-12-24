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
        assert.deepEqual(errors, []);
    } finally {
        await closeBrowser();
    }
});
