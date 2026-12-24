// The APEXIS project format (version 1): what Studio edits and saves, and what an exported game
// carries. A scene, reusable prefabs, project materials, assets with where they came from, and
// the rules of play. Reading one checks everything and says what is wrong. Browser-free.

import { SCENE_FORMAT, SCENE_VERSION, entityProblems, shown } from '../framework/scene.js';
import { MATERIALS, TEXTURE_LAYERS } from '../framework/materials.js';
import { ASSET_KINDS, IMAGE_SIZE, base64ToBytes, checkPng, decodeMesh, pngSize } from './assets.js';

export const PROJECT_FORMAT = 'apexis.project';
export const PROJECT_VERSION = 1;
export const MAX_PROJECT_CHARS = 24 * 1024 * 1024;
export const MAX_ENTITIES = 2000; // counting every part of every prefab instance
export const MAX_TARGETS = 32; // the renderer draws no more figures than this
export const MAX_ASSET_CHARS = 16 * 1024 * 1024; // embedded data, so that the whole file stays readable
export const MAX_IMAGES = 128; // each is a layer of one texture array, which every GPU must hold
const MAX_DEPTH = 16; // a file nested deeper than this could be read but never written again
export const PART_TYPES = ['box', 'ramp', 'stairs', 'decor', 'light', 'cover', 'target'];
export const SURFACES = ['concrete', 'metal', 'wood', 'armor'];

// Linear light values, as scenes use them.
export const ENVIRONMENTS = Object.freeze({
    day: {
        sunDirection: [0.52, 0.66, 0.42], sunColor: [1.0, 0.86, 0.66], sunIntensity: 2.3,
        skyColor: [0.1, 0.19, 0.36], horizonColor: [0.42, 0.38, 0.36], groundColor: [0.11, 0.095, 0.085],
        ambientIntensity: 1.1, fogColor: [0.3, 0.31, 0.34], fogDensity: 0.007, exposure: 0.85,
    },
    dusk: {
        sunDirection: [-0.7, 0.28, 0.35], sunColor: [1.0, 0.52, 0.28], sunIntensity: 1.7,
        skyColor: [0.05, 0.06, 0.16], horizonColor: [0.4, 0.2, 0.16], groundColor: [0.06, 0.045, 0.045],
        ambientIntensity: 1.0, fogColor: [0.2, 0.13, 0.14], fogDensity: 0.01, exposure: 1.0,
    },
    night: {
        sunDirection: [-0.4, 0.75, 0.3], sunColor: [0.62, 0.72, 1.0], sunIntensity: 0.16,
        skyColor: [0.006, 0.01, 0.022], horizonColor: [0.022, 0.026, 0.04], groundColor: [0.012, 0.012, 0.016],
        ambientIntensity: 0.75, fogColor: [0.012, 0.015, 0.024], fogDensity: 0.014, exposure: 1.0,
    },
});

export const DEFAULT_RULES = Object.freeze({ duration: 90, goal: 0, respawn: 0 });

// names become object keys and file names: letters, digits, dot, dash, underscore
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
export const isId = (value) => typeof value === 'string' && ID.test(value);

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const inRange = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
const isVec = (v, limit = 1000) => Array.isArray(v) && v.length === 3 && v.every((x) => inRange(x, -limit, limit));
const isYaw = (v) => v === undefined || inRange(v, -1000, 1000); // parts add their instance's

export function newProject({ id, name, environment = 'day' }) {
    return {
        format: PROJECT_FORMAT,
        version: PROJECT_VERSION,
        id,
        name,
        rules: { ...DEFAULT_RULES },
        scene: {
            format: SCENE_FORMAT, version: SCENE_VERSION, name,
            environment: structuredClone(ENVIRONMENTS[environment]),
            entities: [],
        },
        prefabs: {},
        materials: {},
        assets: {},
    };
}

function environmentProblems(env) {
    if (!isObject(env)) return ['"environment" is missing'];
    const problems = [];
    for (const key of ['sunColor', 'skyColor', 'horizonColor', 'groundColor', 'fogColor']) {
        if (!(isVec(env[key]) && env[key].every((x) => x >= 0 && x <= 10))) problems.push(`environment "${key}" must be three numbers from 0 to 10`);
    }
    if (!(isVec(env.sunDirection) && Math.hypot(...env.sunDirection) > 1e-3)) problems.push('environment "sunDirection" must point somewhere');
    for (const [key, max] of [['sunIntensity', 20], ['ambientIntensity', 20], ['fogDensity', 0.5], ['exposure', 8]]) {
        if (!inRange(env[key], 0, max)) problems.push(`environment "${key}" must be a number from 0 to ${max}`);
    }
    return problems;
}

/** Checks shared by scene entities and prefab parts. */
function placedProblems(e, materials, assets) {
    const problems = entityProblems(e, materials);
    if (problems.length) return problems;
    if (!isVec(e.position)) problems.push('"position" must stay within 1000 m of the origin');
    if (!isYaw(e.yaw)) problems.push('"yaw" is out of range');
    if (e.size !== undefined && !(isVec(e.size) && e.size.every((s) => s >= 0.001))) problems.push('"size" must be from 0.001 to 1000 m');
    if (e.mesh !== undefined && !(typeof e.mesh === 'string' && Object.hasOwn(assets, e.mesh) && assets[e.mesh].kind === 'mesh')) {
        problems.push(`no mesh asset "${shown(e.mesh)}"`);
    }
    // every type carries these along when it is moved or placed, so they are checked on every type
    if (e.peek !== undefined && !isVec(e.peek)) problems.push('"peek" is out of range');
    if (e.path !== undefined && !(Array.isArray(e.path) && e.path.length <= 32 && e.path.every((p) => isVec(p)))) {
        problems.push('"path" must be up to 32 points');
    }
    if (e.type === 'ramp' && e.mesh !== undefined) problems.push('a ramp cannot have a mesh');
    if (e.type === 'light') {
        if (!(inRange(e.intensity, 0, 100) && inRange(e.radius, 0.1, 100) && e.color.every((c) => c >= 0 && c <= 10))) {
            problems.push('light values are out of range');
        }
    }
    if (e.type === 'target') {
        if (e.speed !== undefined && !inRange(e.speed, 0, 8)) problems.push('"speed" must be from 0 to 8 m/s');
        if (e.health !== undefined && !(Number.isInteger(e.health) && inRange(e.health, 1, 1000))) problems.push('"health" must be a whole number from 1 to 1000');
    }
    return problems;
}

function materialProblems(m, id, assets) {
    const problems = [];
    if (!isId(id) || Object.hasOwn(MATERIALS, id)) problems.push('its id is not allowed, or belongs to a built-in material');
    if (!isObject(m)) return ['not an object'];
    if (!isText(m.name, 60)) problems.push('"name" is missing');
    const picture = typeof m.texture === 'string' && Object.hasOwn(assets, m.texture) && assets[m.texture].kind === 'image';
    if (!TEXTURE_LAYERS.includes(m.texture) && !picture) problems.push(`no texture "${shown(m.texture)}"`);
    if (!(Number.isInteger(m.tint) && inRange(m.tint, 0, 0xffffff))) problems.push('"tint" must be a colour');
    for (const [key, min, max] of [['roughness', 0, 1], ['metalness', 0, 1], ['emissive', 0, 4], ['scale', 0.01, 16]]) {
        if (!inRange(m[key], min, max)) problems.push(`"${key}" must be from ${min} to ${max}`);
    }
    if (!SURFACES.includes(m.surface)) problems.push(`"surface" must be one of ${SURFACES.join(', ')}`);
    return problems;
}

// The Studio checks a project after every edit, and decoding the data each time would be slow.
// Assets are replaced, never edited in place, so one check per object is enough.
const assetChecks = new WeakMap();

function assetProblems(asset, id) {
    if (!isId(id) || TEXTURE_LAYERS.includes(id)) return ['its id is not allowed'];
    if (!isObject(asset)) return ['not an object'];
    if (!assetChecks.has(asset)) assetChecks.set(asset, assetContentProblems(asset));
    return assetChecks.get(asset);
}

function assetContentProblems(asset) {
    const problems = [];
    if (!ASSET_KINDS.includes(asset.kind)) return [`unknown kind "${shown(asset.kind)}"`];
    if (!isText(asset.name, 80)) problems.push('"name" is missing');
    if (!isText(asset.source, 200)) problems.push('"source" must say where it came from');
    if (!isText(asset.license, 100)) problems.push('"license" must say what permits its use');
    try {
        if (asset.kind === 'image') {
            const bytes = base64ToBytes(asset.data);
            const size = pngSize(bytes);
            if (size.width !== IMAGE_SIZE || size.height !== IMAGE_SIZE) problems.push(`the image must be ${IMAGE_SIZE} x ${IMAGE_SIZE}`);
            else checkPng(bytes);
        } else {
            const mesh = decodeMesh(asset.data);
            if (asset.vertexCount !== mesh.vertices.length / 6 || asset.triangleCount !== mesh.indices.length / 3) {
                problems.push('its counts do not match its data');
            }
            // the model's own size, in whatever units it was made in: placing it scales it to fit
            if (!(isVec(asset.size, 1e7) && asset.size.every((s) => s > 0))) problems.push('"size" is missing');
        }
    } catch (error) {
        problems.push(error.message);
    }
    return problems;
}

/** Everything wrong with a project, empty when it can be opened. */
export function validateProject(project) {
    const errors = [];
    const fail = (message) => { if (errors.length < 50) errors.push(message); };
    if (!isObject(project)) return ['this is not a project (not a JSON object)'];
    if (project.format !== PROJECT_FORMAT) return [`this is not an APEXIS project ("format" must be "${PROJECT_FORMAT}")`];
    if (project.version !== PROJECT_VERSION) return [`project version ${shown(project.version)} is not supported (this Studio reads ${PROJECT_VERSION})`];
    if (!isId(project.id)) fail('"id" is missing or not allowed');
    if (!isText(project.name, 80)) fail('"name" must be 1 to 80 characters');
    for (const key of ['rules', 'scene', 'prefabs', 'materials', 'assets']) {
        if (!isObject(project[key])) fail(`"${key}" is missing`);
    }
    if (errors.length) return errors;

    const { rules, scene, prefabs, materials, assets } = project;
    if (!inRange(rules.duration, 10, 900)) fail('rules: "duration" must be from 10 to 900 seconds');
    if (!(Number.isInteger(rules.goal) && inRange(rules.goal, 0, 200))) fail('rules: "goal" must be a whole number from 0 to 200');
    if (!inRange(rules.respawn, 0, 60)) fail('rules: "respawn" must be from 0 to 60 seconds');

    for (const [id, asset] of Object.entries(assets)) for (const p of assetProblems(asset, id)) fail(`asset "${shown(id)}": ${p}`);
    if (errors.length) return errors; // the checks below look things up in the assets
    const embedded = Object.values(assets).reduce((sum, a) => sum + a.data.length, 0);
    if (embedded > MAX_ASSET_CHARS) fail(`assets: more than ${MAX_ASSET_CHARS / 1048576} MB of embedded data`);
    if (Object.values(assets).filter((a) => a.kind === 'image').length > MAX_IMAGES) fail(`assets: more than ${MAX_IMAGES} pictures`);
    for (const [id, m] of Object.entries(materials)) for (const p of materialProblems(m, id, assets)) fail(`material "${shown(id)}": ${p}`);
    const all = { ...MATERIALS, ...materials };

    for (const [id, prefab] of Object.entries(prefabs)) {
        if (!isId(id)) { fail(`prefab "${shown(id)}": its id is not allowed`); continue; }
        if (!isObject(prefab) || !isText(prefab.name, 60)) { fail(`prefab "${id}": "name" is missing`); continue; }
        if (!Array.isArray(prefab.parts) || !prefab.parts.length || prefab.parts.length > 200) {
            fail(`prefab "${id}": "parts" must list 1 to 200 parts`);
            continue;
        }
        prefab.parts.forEach((part, i) => {
            const where = `prefab "${id}" part ${i}`;
            if (!isObject(part)) return fail(`${where}: not an object`);
            if (!PART_TYPES.includes(part.type)) return fail(`${where}: a prefab cannot hold "${shown(part.type)}"`);
            for (const p of placedProblems(part, all, assets)) fail(`${where}: ${p}`);
        });
    }

    if (scene.format !== SCENE_FORMAT || scene.version !== SCENE_VERSION) fail(`scene: expected ${SCENE_FORMAT} version ${SCENE_VERSION}`);
    environmentProblems(scene.environment).forEach(fail);
    if (!Array.isArray(scene.entities)) fail('scene: "entities" must be a list');
    else {
        if (scene.entities.length > MAX_ENTITIES) fail(`scene: more than ${MAX_ENTITIES} entities`);
        const ids = new Set();
        scene.entities.forEach((e, i) => {
            const where = `entity ${i}${isObject(e) && typeof e.id === 'string' ? ` ("${shown(e.id)}")` : ''}`;
            if (!isObject(e)) return fail(`${where}: not an object`);
            if (!isId(e.id)) fail(`${where}: "id" is missing or not allowed`);
            else if (ids.has(e.id)) fail(`${where}: duplicate id`);
            else ids.add(e.id);
            if (e.type === 'instance') {
                if (!(typeof e.prefab === 'string' && Object.hasOwn(prefabs, e.prefab))) fail(`${where}: no prefab "${shown(e.prefab)}"`);
                if (!isVec(e.position)) fail(`${where}: "position" must be three numbers within 1000 m`);
                if (!isYaw(e.yaw)) fail(`${where}: "yaw" must be a number within 1000 radians`);
                return;
            }
            for (const p of placedProblems(e, all, assets)) fail(`${where}: ${p}`);
        });
        if (!errors.length) {
            // what the scene holds once every instance stands for its parts
            let things = 0, targets = 0;
            for (const e of scene.entities) {
                const parts = e.type === 'instance' ? prefabs[e.prefab].parts : [e];
                things += parts.length;
                targets += parts.filter((p) => p.type === 'target').length;
            }
            if (things > MAX_ENTITIES) fail(`scene: more than ${MAX_ENTITIES} things once prefabs are counted`);
            if (targets > MAX_TARGETS) fail(`scene: more than ${MAX_TARGETS} targets`);
        }
    }
    return errors;
}

/** `point` turned by yaw about the origin, then moved by `offset`. */
export function placed(point, offset, yaw) {
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const [x, y, z] = point;
    return [offset[0] + x * cos + z * sin, offset[1] + y, offset[2] - x * sin + z * cos];
}

/** A prefab part as it stands in the world when its instance is at `position` facing `yaw`. */
export function placePart(part, id, position, yaw) {
    const e = { ...part, id, position: placed(part.position, position, yaw), yaw: (part.yaw || 0) + yaw };
    if (part.peek) e.peek = placed(part.peek, position, yaw);
    if (part.path) e.path = part.path.map((p) => placed(p, position, yaw));
    return e;
}

/** The plain scene a project plays: every prefab instance replaced by its parts. */
export function expandScene(project) {
    const entities = [];
    for (const e of project.scene.entities) {
        if (e.type !== 'instance') { entities.push(e); continue; }
        project.prefabs[e.prefab].parts.forEach((part, k) => {
            entities.push(placePart(part, `${e.id}/${k}`, e.position, e.yaw || 0));
        });
    }
    return { ...project.scene, name: project.name, entities };
}

/** What stops a (valid) project from being played, empty when it can be. */
export function playProblems(project) {
    const invalid = validateProject(project);
    if (invalid.length) return invalid;
    const { entities } = expandScene(project);
    const problems = [];
    const count = (type) => entities.filter((e) => e.type === type).length;
    if (!count('spawn')) problems.push('add a spawn point: the player needs somewhere to start');
    if (!entities.some((e) => e.type === 'box' || e.type === 'ramp' || e.type === 'stairs')) problems.push('add a floor or other solid to stand on');
    const targets = count('target');
    if (!targets) problems.push('add a target to take down');
    else if (!project.rules.respawn && project.rules.goal > targets) {
        problems.push(`the goal asks for ${project.rules.goal} targets but there are ${targets}, and they do not come back`);
    }
    return problems;
}

/** The order image assets take in the texture array, after the built-in patterns. */
export function imageAssetIds(project) {
    return Object.keys(project.assets).filter((id) => project.assets[id].kind === 'image').sort();
}

export function meshAssetIds(project) {
    return Object.keys(project.assets).filter((id) => project.assets[id].kind === 'mesh').sort();
}

/** The built-in materials and the project's own, each with its texture layer. */
export function projectMaterials(project) {
    const pictures = imageAssetIds(project);
    const own = Object.entries(project.materials).map(([id, m]) => {
        const at = TEXTURE_LAYERS.indexOf(m.texture);
        const layer = at >= 0 ? at : TEXTURE_LAYERS.length + pictures.indexOf(m.texture);
        return [id, { layer, tint: m.tint, roughness: m.roughness, metalness: m.metalness, emissive: m.emissive, scale: m.scale, surface: m.surface }];
    });
    return { ...MATERIALS, ...Object.fromEntries(own) };
}

/**
 * Parses, migrates and checks a saved or imported file. A bare scene (apexis.scene) becomes a new
 * project around it. Returns {project, notes}; throws with every problem listed.
 */
export function readProject(text, { id = 'imported' } = {}) {
    if (typeof text !== 'string' || text.length > MAX_PROJECT_CHARS) throw new Error('the file is too large to be a project');
    let data;
    try { data = JSON.parse(text); } catch (error) { throw new Error(`the file is not JSON (${error.message})`); }
    const notes = [];
    if (isObject(data) && data.format === SCENE_FORMAT) {
        const name = isText(data.name, 80) ? data.name : 'Imported scene';
        data = { ...newProject({ id, name }), scene: { ...data, name } };
        notes.push('A scene file: wrapped in a new project.');
    }
    if (nestedDeeper(data, MAX_DEPTH)) throw new Error(`the file is nested more than ${MAX_DEPTH} levels deep`);
    const errors = validateProject(data);
    if (errors.length) throw new Error(errors.join('; '));
    return { project: data, notes };
}

/** Whether anything in `value` sits more than `limit` levels down. */
function nestedDeeper(value, limit) {
    const open = [[value, 0]];
    while (open.length) {
        const [v, depth] = open.pop();
        if (v === null || typeof v !== 'object') continue;
        if (depth >= limit) return true;
        for (const child of Object.values(v)) open.push([child, depth + 1]);
    }
    return false;
}

export function serializeProject(project) {
    return JSON.stringify(project);
}
