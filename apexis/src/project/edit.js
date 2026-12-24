// Editing a project. Every command returns a new project and leaves the old one as it was, so
// undo is simply going back to it (unchanged parts are shared, not copied). Browser-free.

import { MATERIALS, TEXTURE_LAYERS } from '../framework/materials.js';
import { placed, placePart } from './format.js';

const round = (v) => Math.round(v * 1000) / 1000;
const roundVec = (v) => v.map(round);
const fine = (v) => v.map((x) => Math.round(x * 1e6) / 1e6); // turning there and back must not creep
const wrap = (a) => Math.round(Math.atan2(Math.sin(a), Math.cos(a)) * 1e6) / 1e6;

/** An id not yet taken, from a base: box, box-2, box-3… */
export function freeId(base, taken) {
    const clean = String(base).replace(/[^A-Za-z0-9_.-]/g, '-').replace(/^[^A-Za-z0-9]+/, '').slice(0, 56) || 'item';
    if (!taken(clean)) return clean;
    const stem = clean.replace(/-\d+$/, '');
    let n = 2;
    while (taken(`${stem}-${n}`)) n++;
    return `${stem}-${n}`;
}

const withEntities = (project, entities) => ({ ...project, scene: { ...project.scene, entities } });
const entityIds = (project) => new Set(project.scene.entities.map((e) => e.id));

/** `object` with the patch applied; a field patched to undefined is removed. */
function patched(object, patch) {
    const next = { ...object, ...patch };
    for (const key of Object.keys(patch)) if (patch[key] === undefined) delete next[key];
    return next;
}

export function addEntity(project, entity) {
    const ids = entityIds(project);
    const id = freeId(entity.id || entity.type, (i) => ids.has(i));
    return { project: withEntities(project, [...project.scene.entities, { ...entity, id }]), id };
}

export function updateEntity(project, id, patch) {
    return withEntities(project, project.scene.entities.map((e) => (e.id === id ? patched(e, patch) : e)));
}

export function removeEntities(project, ids) {
    const gone = new Set(ids);
    return withEntities(project, project.scene.entities.filter((e) => !gone.has(e.id)));
}

/** An entity moved by `delta`, with its peek and path points. */
function movedBy(e, delta) {
    const add = (p) => roundVec([p[0] + delta[0], p[1] + delta[1], p[2] + delta[2]]);
    const next = { ...e, position: add(e.position) };
    if (e.peek) next.peek = add(e.peek);
    if (e.path) next.path = e.path.map(add);
    return next;
}

export function moveEntities(project, ids, delta) {
    if (delta.every((d) => !d)) return project;
    const chosen = new Set(ids);
    return withEntities(project, project.scene.entities.map((e) => (chosen.has(e.id) ? movedBy(e, delta) : e)));
}

/** Turns entities by `radians` about a vertical axis through `pivot`. */
export function rotateEntities(project, ids, radians, pivot) {
    if (!radians) return project;
    const chosen = new Set(ids);
    const turn = (p) => fine(placed([p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]], pivot, radians));
    return withEntities(project, project.scene.entities.map((e) => {
        if (!chosen.has(e.id)) return e;
        const next = { ...e, position: turn(e.position), yaw: wrap((e.yaw || 0) + radians) };
        if (e.peek) next.peek = turn(e.peek);
        if (e.path) next.path = e.path.map(turn);
        return next;
    }));
}

/** Copies of the chosen entities, set off by `delta`. Returns {project, ids of the copies}. */
export function duplicateEntities(project, ids, delta = [1, 0, 1]) {
    const chosen = new Set(ids);
    const taken = entityIds(project);
    const copies = [];
    for (const e of project.scene.entities) {
        if (!chosen.has(e.id)) continue;
        const id = freeId(e.id, (i) => taken.has(i));
        taken.add(id);
        copies.push(movedBy({ ...structuredClone(e), id }, delta));
    }
    return { project: withEntities(project, [...project.scene.entities, ...copies]), ids: copies.map((c) => c.id) };
}

/**
 * Turns the chosen entities into a prefab and puts one instance of it where they were. Instances
 * among them are unpacked into it: prefabs do not nest. Returns {project, prefabId, id}.
 */
export function makePrefab(project, ids, name) {
    const chosen = new Set(ids);
    const selected = project.scene.entities.filter((e) => chosen.has(e.id));
    const parts = selected.flatMap((e) => (e.type === 'instance'
        ? project.prefabs[e.prefab].parts.map((p, k) => placePart(p, `${e.id}/${k}`, e.position, e.yaw || 0))
        : [e]));
    if (!parts.length) throw new Error('select something to make a prefab of');
    if (parts.some((p) => p.type === 'spawn')) throw new Error('a spawn point cannot be part of a prefab');

    // the prefab's origin: the middle of its parts, at the level of the lowest one
    const along = (axis) => parts.map((p) => p.position[axis]);
    const middle = (axis) => (Math.min(...along(axis)) + Math.max(...along(axis))) / 2;
    const bottom = Math.min(...parts.map((p) => p.position[1] - (p.size ? p.size[1] / 2 : 0)));
    const origin = roundVec([middle(0), bottom, middle(2)]);
    const relative = parts.map(({ id, ...part }) => movedBy(part, origin.map((v) => -v)));

    const prefabId = freeId(name, (i) => Object.hasOwn(project.prefabs, i));
    const names = new Set(Object.values(project.prefabs).map((p) => p.name));
    let shown = String(name).slice(0, 60);
    for (let n = 2; names.has(shown); n++) shown = `${String(name).slice(0, 55)} ${n}`;
    const prefabs = { ...project.prefabs, [prefabId]: { name: shown, parts: relative } };
    const entities = project.scene.entities.filter((e) => !chosen.has(e.id));
    const taken = new Set(entities.map((e) => e.id));
    const id = freeId(prefabId, (i) => taken.has(i));
    // where the first of them stood in the list, so the order stays familiar
    const at = project.scene.entities.findIndex((e) => chosen.has(e.id));
    entities.splice(at, 0, { id, type: 'instance', prefab: prefabId, position: origin, yaw: 0 });
    return { project: withEntities({ ...project, prefabs }, entities), prefabId, id };
}

export function placeInstance(project, prefabId, position, yaw = 0) {
    if (!Object.hasOwn(project.prefabs, prefabId)) throw new Error(`no prefab "${prefabId}"`);
    return addEntity(project, { id: prefabId, type: 'instance', prefab: prefabId, position: roundVec(position), yaw });
}

/** Replaces an instance with loose copies of its parts. Returns {project, ids}. */
export function unpackInstance(project, id) {
    const at = project.scene.entities.findIndex((e) => e.id === id);
    const instance = project.scene.entities[at];
    if (!instance || instance.type !== 'instance') throw new Error('select a prefab instance to unpack');
    const taken = entityIds(project);
    taken.delete(id);
    const parts = project.prefabs[instance.prefab].parts.map((p) => {
        const placedPart = placePart(p, freeId(p.type, (i) => taken.has(i)), instance.position, instance.yaw || 0);
        taken.add(placedPart.id);
        return { ...placedPart, position: roundVec(placedPart.position), yaw: wrap(placedPart.yaw) };
    });
    const entities = [...project.scene.entities];
    entities.splice(at, 1, ...parts);
    return { project: withEntities(project, entities), ids: parts.map((p) => p.id) };
}

/** Changes one part of a prefab; every instance changes with it. */
export function updatePart(project, prefabId, index, patch) {
    const prefab = project.prefabs[prefabId];
    const parts = prefab.parts.map((p, i) => (i === index ? patched(p, patch) : p));
    return { ...project, prefabs: { ...project.prefabs, [prefabId]: { ...prefab, parts } } };
}

const instancesOf = (project, prefabId) => project.scene.entities.filter((e) => e.type === 'instance' && e.prefab === prefabId);

export function removePrefab(project, prefabId) {
    const used = instancesOf(project, prefabId).length;
    if (used) throw new Error(`the prefab is used by ${used} instance${used > 1 ? 's' : ''}`);
    const { [prefabId]: gone, ...prefabs } = project.prefabs;
    return { ...project, prefabs };
}

export function setName(project, name) {
    if (name === project.name) return project;
    return { ...project, name, scene: { ...project.scene, name } };
}

export function setRules(project, patch) {
    return { ...project, rules: { ...project.rules, ...patch } };
}

export function setEnvironment(project, environment) {
    return { ...project, scene: { ...project.scene, environment: { ...environment } } };
}

/** A name an asset or a project material cannot take: another has it, or something built in. */
const nameTaken = (project) => (i) => Object.hasOwn(project.assets, i) || Object.hasOwn(project.materials, i)
    || Object.hasOwn(MATERIALS, i) || TEXTURE_LAYERS.includes(i);

export function addAsset(project, asset, idHint = asset.name) {
    const id = freeId(idHint, nameTaken(project));
    return { project: { ...project, assets: { ...project.assets, [id]: asset } }, id };
}

/** Everything that draws with a mesh asset or a picture. */
export function assetUsers(project, id) {
    const parts = Object.entries(project.prefabs).flatMap(([p, prefab]) => prefab.parts.map((part) => ({ part, where: `prefab ${p}` })));
    const placedThings = [...project.scene.entities.map((e) => ({ part: e, where: e.id })), ...parts];
    return [
        ...placedThings.filter(({ part }) => part.mesh === id).map(({ where }) => where),
        ...Object.entries(project.materials).filter(([, m]) => m.texture === id).map(([m]) => `material ${m}`),
    ];
}

export function removeAsset(project, id) {
    const users = assetUsers(project, id);
    if (users.length) throw new Error(`the asset is used by ${users.slice(0, 4).join(', ')}${users.length > 4 ? '…' : ''}`);
    const { [id]: gone, ...assets } = project.assets;
    return { ...project, assets };
}

export function addMaterial(project, material, idHint = material.name) {
    const id = freeId(idHint, nameTaken(project));
    return { project: { ...project, materials: { ...project.materials, [id]: material } }, id };
}

export function updateMaterial(project, id, patch) {
    return { ...project, materials: { ...project.materials, [id]: patched(project.materials[id], patch) } };
}

export function removeMaterial(project, id) {
    const parts = Object.values(project.prefabs).flatMap((p) => p.parts);
    if ([...project.scene.entities, ...parts].some((e) => e.material === id)) throw new Error('the material is in use');
    const { [id]: gone, ...materials } = project.materials;
    return { ...project, materials };
}

/** Undo and redo over whole projects. */
export class History {
    constructor(project, { limit = 200 } = {}) {
        this.stack = [{ project, label: 'open' }];
        this.at = 0;
        this.limit = limit;
        this.mergeKey = null;
        this.redoable = []; // what the current gesture's first change took away
    }

    get project() { return this.stack[this.at].project; }
    get canUndo() { return this.at > 0; }
    get canRedo() { return this.at < this.stack.length - 1; }

    /** Records a new state. Commits sharing a `merge` key (one drag) count as one step. */
    commit(project, label, merge = null) {
        if (project === this.project) return false;
        const sameGesture = merge !== null && merge === this.mergeKey && this.at > 0;
        if (!sameGesture) this.redoable = this.stack.slice(this.at + 1);
        this.stack.length = this.at + 1; // a change drops what could have been redone
        if (sameGesture) this.stack[this.at] = { project, label };
        else {
            this.stack.push({ project, label });
            this.at++;
        }
        if (this.stack.length > this.limit + 1) {
            this.stack.shift();
            this.at--;
        }
        this.mergeKey = merge;
        return true;
    }

    /** Forgets the last gesture's change, as if it had not been made (a drag back to the start). */
    drop(merge) {
        if (merge === null || merge !== this.mergeKey || !this.canUndo) return;
        this.stack.length = this.at--;
        this.stack.push(...this.redoable);
        this.redoable = [];
        this.mergeKey = null;
    }

    /** Returns the label of the change undone, or null. */
    undo() {
        if (!this.canUndo) return null;
        this.mergeKey = null;
        return this.stack[this.at--].label;
    }

    redo() {
        if (!this.canRedo) return null;
        this.mergeKey = null;
        return this.stack[++this.at].label;
    }
}
