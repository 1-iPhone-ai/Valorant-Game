// The Studio's side panels: what is in the scene, the properties of the selection or of the
// project, and the assets. Rebuilt after every change; typing commits on leaving a field.

import { el, select } from './dom.js';
import { MATERIALS, TEXTURE_LAYERS } from '../src/framework/materials.js';
import { ENVIRONMENTS, SURFACES, imageAssetIds, meshAssetIds } from '../src/project/format.js';
import * as edit from '../src/project/edit.js';
import { assetMemory } from '../src/project/assets.js';

const ICONS = { box: '▢', ramp: '◺', stairs: '≡', decor: '▫', light: '☀', spawn: '⚑', cover: '◇', target: '◎', instance: '❖' };
const DEG = Math.PI / 180;
const fixed = (v) => String(Math.round(v * 1000) / 1000);
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const fromHex = (s) => parseInt(s.slice(1), 16);
const lightHex = (c) => hex(c.reduce((n, v) => (n << 8) | Math.round(Math.min(1, v) * 255), 0));
const kib = (bytes) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** A labelled number field that commits a number on change. */
function number(doc, key, label, value, onCommit, { step = 0.1, min, max } = {}) {
    const input = el(doc, 'input', {
        type: 'number', 'data-key': key, value: fixed(value), step, min, max, 'aria-label': label,
        onchange: (e) => {
            const v = Number(e.target.value);
            if (!Number.isFinite(v) || e.target.value.trim() === '') { e.target.value = fixed(value); return; }
            onCommit(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v)));
        },
    });
    return el(doc, 'label', { class: 'field' }, el(doc, 'span', {}, label), input);
}

/** Three number fields. `onCommit` gets a function from the vector as it is now to the new one. */
function vector(doc, key, label, value, onCommit, opts = {}) {
    return el(doc, 'div', { class: 'vector' }, el(doc, 'span', { class: 'vector-label' }, label),
        ['x', 'y', 'z'].map((axis, i) => number(doc, `${key}.${axis}`, axis.toUpperCase(), value[i],
            (v) => onCommit((now) => now.map((old, j) => (j === i ? v : old))), opts)));
}

const row = (doc, label, control) => el(doc, 'label', { class: 'field' }, el(doc, 'span', {}, label), control);
const button = (doc, label, onclick, attrs = {}) => el(doc, 'button', { type: 'button', onclick, ...attrs }, label);

/**
 * Empties and rebuilds `root` without taking the keyboard away: the field that had the focus gets
 * it back, with its caret. A rebuild can come between a click into a field and the first key.
 */
function rebuild(doc, root, build) {
    const active = doc.activeElement && root.contains(doc.activeElement) ? doc.activeElement : null;
    const key = active ? active.getAttribute('data-key') : null;
    const caret = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
    const scroll = root.scrollTop;
    root.textContent = '';
    build();
    root.scrollTop = scroll;
    const again = key ? root.querySelector(`[data-key="${CSS.escape(key)}"]`) : null;
    if (!again) return;
    again.focus();
    if (caret) again.setSelectionRange(...caret);
    else if (again.select) again.select(); // a number field, as tabbing into it would
}

export function describe(project, e) {
    if (e.type === 'instance') return project.prefabs[e.prefab].name;
    return e.id;
}

export function renderHierarchy(studio, root) {
    rebuild(studio.doc, root, () => hierarchy(studio, root));
}

function hierarchy(studio, root) {
    const { doc, project, selection } = studio;
    const list = el(doc, 'ul', { class: 'entities', role: 'listbox', 'aria-label': 'Scene' });
    for (const e of project.scene.entities) {
        list.append(el(doc, 'li', {
            role: 'option', 'aria-selected': selection.has(e.id) ? 'true' : 'false', 'data-id': e.id,
            class: selection.has(e.id) ? 'selected' : '',
            onclick: (ev) => studio.select(e.id, { add: ev.ctrlKey || ev.metaKey || ev.shiftKey }),
            ondblclick: () => studio.frameSelection(),
        }, el(doc, 'i', {}, ICONS[e.type] || '•'), describe(project, e), e.type === 'instance' ? el(doc, 'small', {}, e.id) : null));
    }
    if (!project.scene.entities.length) list.append(el(doc, 'li', { class: 'empty' }, 'Empty scene. Add a floor to start.'));
    root.append(el(doc, 'h2', {}, `Scene · ${project.scene.entities.length}`), list);

    const prefabs = Object.entries(project.prefabs);
    if (prefabs.length) {
        const copies = (id) => project.scene.entities.filter((e) => e.type === 'instance' && e.prefab === id).length;
        root.append(el(doc, 'h2', {}, 'Prefabs'), el(doc, 'ul', { class: 'prefabs' }, prefabs.map(([id, p]) => el(doc, 'li', {},
            el(doc, 'span', { title: id }, `${p.name} · ${copies(id)} placed`),
            button(doc, 'Place', () => studio.placePrefab(id), { 'data-place': id }),
            button(doc, '✕', () => studio.attempt('delete prefab', (now) => edit.removePrefab(now, id)), { title: 'Delete prefab', 'data-delete-prefab': id })))));
    }
}

function materialOptions(project) {
    return [
        ...Object.keys(MATERIALS).map((id) => [id, id]),
        ...Object.entries(project.materials).map(([id, m]) => [id, `${m.name} (project)`]),
    ];
}

/** The fields of a thing with a shape: a scene entity or a prefab part. */
function shapeFields(studio, key, e, change) {
    const { doc, project } = studio;
    const out = [];
    const solid = e.type === 'box' || e.type === 'ramp' || e.type === 'stairs' || e.type === 'decor';
    if (solid) {
        out.push(vector(doc, `${key}.size`, 'Size', e.size, (next) => change((now) => ({ size: next(now.size).map((s) => Math.max(0.01, s)) })), { min: 0.01 }));
        out.push(row(doc, 'Material', select(doc, {
            'data-key': `${key}.material`, onchange: (ev) => change({ material: ev.target.value }),
        }, materialOptions(project), e.material)));
        if (e.type === 'box' || e.type === 'decor') {
            const meshes = meshAssetIds(project);
            if (meshes.length || e.mesh) {
                out.push(row(doc, 'Shape', select(doc, {
                    'data-key': `${key}.mesh`, onchange: (ev) => change({ mesh: ev.target.value || undefined }),
                }, [['', 'Box'], ...meshes.map((id) => [id, project.assets[id].name])], e.mesh || '')));
            }
        }
        if (e.type === 'stairs') out.push(number(doc, `${key}.steps`, 'Steps', e.steps, (steps) => change({ steps: Math.round(steps) }), { step: 1, min: 1, max: 64 }));
    }
    if (e.type === 'light') {
        out.push(row(doc, 'Colour', el(doc, 'input', {
            type: 'color', 'data-key': `${key}.color`, value: lightHex(e.color),
            onchange: (ev) => { const n = fromHex(ev.target.value); change({ color: [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] }); },
        })));
        out.push(number(doc, `${key}.intensity`, 'Brightness', e.intensity, (intensity) => change({ intensity }), { min: 0, max: 100, step: 0.5 }));
        out.push(number(doc, `${key}.radius`, 'Reach (m)', e.radius, (radius) => change({ radius }), { min: 0.1, max: 100, step: 0.5 }));
    }
    if (e.type === 'target') {
        out.push(number(doc, `${key}.speed`, 'Speed (m/s)', e.speed ?? 2, (speed) => change({ speed }), { min: 0, max: 8, step: 0.25 }));
        out.push(number(doc, `${key}.health`, 'Health', e.health ?? 100, (health) => change({ health: Math.round(health) }), { min: 1, max: 1000, step: 10 }));
    }
    return out;
}

// a field still being typed in commits as a button here is pressed, so each change starts from the
// path as it then is, not as it was drawn
function pathFields(studio, key, e, change) {
    const { doc } = studio;
    const path = e.path || [];
    const points = (now) => now.path || [];
    return el(doc, 'div', { class: 'path' },
        el(doc, 'h3', {}, 'Path (there and back)'),
        path.map((p, i) => el(doc, 'div', { class: 'path-point' },
            vector(doc, `${key}.path${i}`, `Point ${i + 1}`, p, (next) => change((now) => ({ path: points(now).map((q, j) => (j === i ? next(q) : q)) }))),
            button(doc, '✕', () => change((now) => ({ path: points(now).length > 1 ? points(now).filter((_, j) => j !== i) : undefined })), { title: 'Remove point' }))),
        button(doc, 'Add point at view centre', () => change((now) => ({ path: [...points(now), studio.groundPoint()] })), { 'data-action': 'add-point', disabled: path.length >= 32 }));
}

/** A project material in use by the selection, edited in place. */
function materialEditor(studio, id) {
    const { doc, project } = studio;
    const m = project.materials[id];
    const change = (patch) => studio.apply('material', (now) => edit.updateMaterial(now, id, patch));
    const textures = [...TEXTURE_LAYERS.map((t) => [t, `pattern: ${t}`]), ...imageAssetIds(project).map((a) => [a, `image: ${project.assets[a].name}`])];
    return el(doc, 'div', { class: 'material' },
        el(doc, 'h3', {}, `Material “${m.name}”`),
        row(doc, 'Colour', el(doc, 'input', { type: 'color', 'data-key': `m.${id}.tint`, value: hex(m.tint), onchange: (e) => change({ tint: fromHex(e.target.value) }) })),
        row(doc, 'Texture', select(doc, { 'data-key': `m.${id}.texture`, onchange: (e) => change({ texture: e.target.value }) }, textures, m.texture)),
        number(doc, `m.${id}.scale`, 'Repeats per m', m.scale, (scale) => change({ scale }), { min: 0.01, max: 16, step: 0.05 }),
        number(doc, `m.${id}.roughness`, 'Roughness', m.roughness, (roughness) => change({ roughness }), { min: 0, max: 1, step: 0.05 }),
        number(doc, `m.${id}.metalness`, 'Metal', m.metalness, (metalness) => change({ metalness }), { min: 0, max: 1, step: 0.05 }),
        number(doc, `m.${id}.emissive`, 'Glow', m.emissive, (emissive) => change({ emissive }), { min: 0, max: 4, step: 0.1 }),
        row(doc, 'Sounds like', select(doc, { 'data-key': `m.${id}.surface`, onchange: (e) => change({ surface: e.target.value }) }, SURFACES.map((s) => [s, s]), m.surface)));
}

function entityInspector(studio, e) {
    const { doc, project } = studio;
    // the name may have changed since this was drawn: a field left by clicking here commits first
    const id = () => studio.current(e.id);
    const find = (now) => now.scene.entities.find((x) => x.id === id());
    const edited = (label, command) => (find(studio.project) ? studio.apply(`${label} ${id()}`, (now) => command(now, find(now))) : false);
    /** `patch` is an object, or a function from the thing as it is now to one. */
    const change = (patch) => edited('change', (now, thing) => edit.updateEntity(now, id(), typeof patch === 'function' ? patch(thing) : patch));
    const out = [el(doc, 'h2', {}, `${ICONS[e.type]} ${e.type === 'instance' ? `Prefab: ${project.prefabs[e.prefab].name}` : e.type}`)];
    out.push(row(doc, 'Name', el(doc, 'input', {
        type: 'text', 'data-key': 'e.id', value: e.id, maxlength: 64,
        onchange: (ev) => studio.rename(e.id, ev.target.value),
    })));
    out.push(vector(doc, 'e.position', e.type === 'spawn' || e.type === 'target' ? 'Feet' : 'Position', e.position, (next) =>
        edited('move', (now, thing) => edit.moveEntities(now, [id()], next(thing.position).map((v, i) => v - thing.position[i])))));
    if (e.type !== 'light' && e.type !== 'cover') {
        out.push(number(doc, 'e.yaw', 'Turn (°)', (e.yaw || 0) / DEG, (deg) =>
            edited('turn', (now, thing) => edit.rotateEntities(now, [id()], deg * DEG - (thing.yaw || 0), thing.position)), { step: 15 }));
    }
    if (e.type === 'instance') {
        const prefab = project.prefabs[e.prefab];
        out.push(el(doc, 'p', { class: 'muted' }, 'Changes to parts apply to every copy of this prefab.'));
        prefab.parts.forEach((part, i) => {
            const changePart = (patch) => studio.apply(`change prefab ${prefab.name}`, (now) =>
                edit.updatePart(now, e.prefab, i, typeof patch === 'function' ? patch(now.prefabs[e.prefab].parts[i]) : patch));
            out.push(el(doc, 'fieldset', {}, el(doc, 'legend', {}, `${ICONS[part.type]} ${part.type}`),
                shapeFields(studio, `p${i}`, part, changePart)));
        });
    } else {
        out.push(...shapeFields(studio, 'e', e, change));
        if (e.type === 'target') out.push(pathFields(studio, 'e', e, change));
        if (e.type === 'cover') out.push(vector(doc, 'e.peek', 'Peek', e.peek, (next) => change((now) => ({ peek: next(now.peek) }))));
        const material = ['box', 'ramp', 'stairs', 'decor'].includes(e.type) ? e.material : null;
        if (material && Object.hasOwn(project.materials, material)) out.push(materialEditor(studio, material));
        else if (material) out.push(button(doc, 'Customize this material', () => studio.customMaterial(e.id), { 'data-action': 'customize' }));
    }
    return out;
}

function selectionActions(studio) {
    const { doc, project, selection } = studio;
    const one = selection.size === 1 ? project.scene.entities.find((e) => selection.has(e.id)) : null;
    return el(doc, 'div', { class: 'actions' },
        button(doc, 'Duplicate', () => studio.duplicate(), { 'data-action': 'duplicate', title: 'Ctrl+D' }),
        button(doc, 'Delete', () => studio.remove(), { 'data-action': 'delete', title: 'Delete' }),
        one && one.type === 'instance'
            ? button(doc, 'Unpack', () => studio.unpack(one.id), { 'data-action': 'unpack' })
            : button(doc, 'Make prefab', () => studio.makePrefab(), { 'data-action': 'prefab' }));
}

function projectInspector(studio) {
    const { doc, project } = studio;
    const env = project.scene.environment;
    const rules = (patch) => studio.apply('rules', (now) => edit.setRules(now, patch));
    const environment = (patch) => studio.apply('sky', (now) => edit.setEnvironment(now, { ...now.scene.environment, ...patch }));
    const preset = Object.keys(ENVIRONMENTS).find((k) => JSON.stringify(ENVIRONMENTS[k]) === JSON.stringify(env)) || '';
    return [
        el(doc, 'h2', {}, 'Project'),
        row(doc, 'Name', el(doc, 'input', {
            type: 'text', 'data-key': 'name', value: project.name, maxlength: 80,
            onchange: (e) => { const name = e.target.value.trim(); if (name) studio.apply('rename', (now) => edit.setName(now, name)); else e.target.value = project.name; },
        })),
        el(doc, 'h3', {}, 'Rules'),
        number(doc, 'duration', 'Time (s)', project.rules.duration, (v) => rules({ duration: v }), { min: 10, max: 900, step: 10 }),
        number(doc, 'goal', 'Takedowns to win (0: all)', project.rules.goal, (v) => rules({ goal: Math.round(v) }), { min: 0, max: 200, step: 1 }),
        number(doc, 'respawn', 'Targets return after (s, 0: never)', project.rules.respawn, (v) => rules({ respawn: v }), { min: 0, max: 60, step: 0.5 }),
        el(doc, 'h3', {}, 'Sky and light'),
        row(doc, 'Preset', select(doc, {
            'data-key': 'preset', onchange: (e) => { if (e.target.value) environment(structuredClone(ENVIRONMENTS[e.target.value])); },
        }, [['', 'Custom'], ...Object.keys(ENVIRONMENTS).map((k) => [k, k])], preset)),
        number(doc, 'sun', 'Sun strength', env.sunIntensity, (sunIntensity) => environment({ sunIntensity }), { min: 0, max: 20, step: 0.1 }),
        number(doc, 'exposure', 'Exposure', env.exposure, (exposure) => environment({ exposure }), { min: 0, max: 8, step: 0.05 }),
        number(doc, 'fog', 'Fog', env.fogDensity, (fogDensity) => environment({ fogDensity }), { min: 0, max: 0.5, step: 0.001 }),
    ];
}

export function renderInspector(studio, root) {
    rebuild(studio.doc, root, () => inspector(studio, root));
}

function inspector(studio, root) {
    const { doc, project, selection } = studio;
    const chosen = project.scene.entities.filter((e) => selection.has(e.id));
    if (!chosen.length) root.append(...projectInspector(studio));
    else {
        root.append(selectionActions(studio));
        if (chosen.length === 1) root.append(...entityInspector(studio, chosen[0]));
        else root.append(el(doc, 'h2', {}, `${chosen.length} selected`), el(doc, 'p', { class: 'muted' }, 'Drag to move them together; Q and E turn them.'));
    }
}

export function renderAssets(studio, root) {
    rebuild(studio.doc, root, () => assets(studio, root));
}

function assets(studio, root) {
    const { doc, project } = studio;
    root.append(el(doc, 'h2', {}, 'Assets'));
    const pending = studio.pendingAsset;
    const picker = (accept, kind, label) => el(doc, 'label', { class: 'file-button' }, label,
        el(doc, 'input', { type: 'file', accept, 'data-import': kind, onchange: (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) studio.chooseAsset(kind, file); } }));
    root.append(el(doc, 'div', { class: 'actions' }, picker('.png,.jpg,.jpeg,.webp', 'image', 'Import image…'), picker('.obj', 'mesh', 'Import mesh…')));
    if (pending) {
        const source = el(doc, 'input', { type: 'text', 'data-key': 'asset.source', value: pending.source, maxlength: 200, placeholder: 'Who made it, or where it is from' });
        const license = el(doc, 'input', { type: 'text', 'data-key': 'asset.license', value: pending.license, maxlength: 100, placeholder: 'e.g. my own work, CC0, CC BY 4.0' });
        source.addEventListener('input', () => { pending.source = source.value; });
        license.addEventListener('input', () => { pending.license = license.value; });
        root.append(el(doc, 'form', { class: 'pending', onsubmit: (e) => { e.preventDefault(); studio.addPendingAsset(); } },
            el(doc, 'p', {}, `${pending.kind === 'image' ? 'Image' : 'Mesh'}: ${pending.name}${pending.detail ? ` · ${pending.detail}` : ''}`),
            el(doc, 'p', { class: 'muted' }, 'Record where it came from and what permits its use. Only add work you may use.'),
            row(doc, 'Source', source), row(doc, 'Licence', license),
            el(doc, 'div', { class: 'actions' }, el(doc, 'button', { type: 'submit', 'data-action': 'add-asset' }, 'Add to project'),
                button(doc, 'Cancel', () => studio.cancelAsset()))));
    }
    const ids = Object.keys(project.assets);
    if (!ids.length) root.append(el(doc, 'p', { class: 'muted' }, 'No assets. Images become textures; OBJ files become shapes.'));
    root.append(el(doc, 'ul', { class: 'assets' }, ids.map((id) => {
        const asset = project.assets[id];
        const detail = asset.kind === 'image' ? 'texture' : `${asset.triangleCount} triangles`;
        return el(doc, 'li', { 'data-asset': id },
            el(doc, 'b', {}, asset.name), el(doc, 'span', {}, `${detail} · ${kib(assetMemory(asset))} on the GPU`),
            el(doc, 'small', {}, `${asset.source} · ${asset.license}`),
            el(doc, 'div', { class: 'actions' },
                asset.kind === 'mesh'
                    ? button(doc, 'Add to scene', () => studio.addMesh(id), { 'data-action': 'add-mesh' })
                    : button(doc, 'Make material', () => studio.imageMaterial(id), { 'data-action': 'image-material' }),
                button(doc, 'Remove', () => studio.attempt('remove asset', (now) => edit.removeAsset(now, id)), { 'data-action': 'remove-asset' })));
    })));
}
