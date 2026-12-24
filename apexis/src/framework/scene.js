// The APEXIS scene format (version 1): a plain JSON description that games load and Studio
// edits. Loading builds collision shapes and renderable instances from it. Browser-free.
//
// Positions are the centre of an entity's bounds; `size` is its full extent. Solid entities
// collide and stop shots; `decor` entities are drawn only.

import { makeCollider } from '../physics/shapes.js';

export const SCENE_FORMAT = 'apexis.scene';
export const SCENE_VERSION = 1;

const SOLID_TYPES = new Set(['box', 'ramp', 'stairs']);
const TYPES = new Set(['box', 'ramp', 'stairs', 'decor', 'light', 'spawn', 'cover', 'target']);
const MAX_ENTITIES = 4000;

const isVec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);

/** A value from a file as it can go into a message: short, and never something that throws. */
export function shown(value) {
    if (typeof value === 'string') return value.length > 40 ? `${value.slice(0, 40)}…` : value;
    if (value === null || typeof value !== 'object') return String(value);
    return Array.isArray(value) ? '(a list)' : '(an object)';
}

/** What is wrong with one entity, apart from its id. */
export function entityProblems(e, materials) {
    const problems = [];
    const fail = (message) => problems.push(message);
    if (!TYPES.has(e.type)) return [`unknown type "${shown(e.type)}"`];
    if (!isVec(e.position)) fail('"position" must be three numbers');
    if (e.yaw !== undefined && !Number.isFinite(e.yaw)) fail('"yaw" must be a number');
    if (SOLID_TYPES.has(e.type) || e.type === 'decor') {
        if (!isVec(e.size) || e.size.some((s) => !(s > 0))) fail('"size" must be three positive numbers');
        if (materials && !(typeof e.material === 'string' && Object.hasOwn(materials, e.material))) fail(`unknown material "${shown(e.material)}"`);
        if (e.mesh !== undefined && (typeof e.mesh !== 'string' || !e.mesh)) fail('"mesh" must name a mesh');
    }
    if (e.type === 'stairs' && !(Number.isInteger(e.steps) && e.steps >= 1 && e.steps <= 64)) {
        fail('"steps" must be a whole number from 1 to 64');
    }
    if (e.type === 'cover' && !isVec(e.peek)) fail('cover needs a "peek" position');
    if (e.type === 'light' && !(isVec(e.color) && e.radius > 0)) fail('light needs "color" and a positive "radius"');
    return problems;
}

/**
 * Returns a list of problems, empty when the scene is usable. `draft` accepts a scene still being
 * built, without a spawn point or anything solid.
 */
export function validateScene(scene, materials, { draft = false } = {}) {
    const errors = [];
    const fail = (message) => { if (errors.length < 50) errors.push(message); };
    if (!scene || typeof scene !== 'object') return ['the scene is not a JSON object'];
    if (scene.format !== SCENE_FORMAT) fail(`"format" must be "${SCENE_FORMAT}"`);
    if (scene.version !== SCENE_VERSION) fail(`scene version ${shown(scene.version)} is not supported (expected ${SCENE_VERSION})`);
    if (!Array.isArray(scene.entities)) return [...errors, '"entities" must be a list'];
    if (scene.entities.length > MAX_ENTITIES) fail(`too many entities (${scene.entities.length}, limit ${MAX_ENTITIES})`);
    const ids = new Set();
    let spawns = 0, solids = 0;
    scene.entities.forEach((e, i) => {
        const where = `entity ${i}${e && e.id ? ` ("${shown(e.id)}")` : ''}`;
        if (!e || typeof e !== 'object') return fail(`${where}: not an object`);
        if (typeof e.id !== 'string' || !e.id) fail(`${where}: missing "id"`);
        else if (ids.has(e.id)) fail(`${where}: duplicate id`);
        else ids.add(e.id);
        for (const problem of entityProblems(e, materials)) fail(`${where}: ${problem}`);
        if (SOLID_TYPES.has(e.type)) solids++;
        if (e.type === 'spawn') spawns++;
    });
    if (!spawns && !draft) fail('the scene has no spawn point');
    if (!solids && !draft) fail('the scene has no solid geometry');
    return errors;
}

/** Splits a stairs entity into solid steps rising along local +Z. */
function stairSteps(e) {
    const [w, h, d] = e.size;
    const [x, y, z] = e.position;
    const yaw = e.yaw || 0;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const bottom = y - h / 2;
    const run = d / e.steps;
    return Array.from({ length: e.steps }, (_, i) => {
        const height = h * (i + 1) / e.steps;
        const lz = -d / 2 + run * (i + 0.5);
        return {
            id: `${e.id}#${i}`, type: 'box', material: e.material, yaw,
            position: [x + lz * sin, bottom + height / 2, z + lz * cos],
            size: [w, height, run],
        };
    });
}

/**
 * Builds runtime data from a validated scene. Throws with all problems listed otherwise.
 */
export function loadScene(scene, materials, options) {
    const errors = validateScene(scene, materials, options);
    if (errors.length) throw new Error(`cannot load scene "${shown(scene && scene.name)}": ${errors.join('; ')}`);
    const colliders = [], boxes = [], ramps = [], lights = [], spawns = [], covers = [], targets = [];
    const addSolid = (e) => {
        colliders.push(makeCollider({ kind: e.type === 'ramp' ? 'ramp' : 'box', id: e.id, position: e.position, size: e.size, yaw: e.yaw || 0, material: e.material }));
        (e.type === 'ramp' ? ramps : boxes).push(e);
    };
    for (const e of scene.entities) {
        if (e.type === 'box' || e.type === 'ramp') addSolid(e);
        else if (e.type === 'stairs') stairSteps(e).forEach(addSolid);
        else if (e.type === 'decor') boxes.push(e);
        else if (e.type === 'light') lights.push(e);
        else if (e.type === 'spawn') spawns.push(e);
        else if (e.type === 'cover') covers.push(e);
        else if (e.type === 'target') targets.push(e);
    }
    return { name: scene.name, environment: { ...scene.environment }, colliders, boxes, ramps, lights, spawns, covers, targets };
}
