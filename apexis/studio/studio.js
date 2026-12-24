// The Studio: one open project, its undo history, the 3D view and the panels around it, saving,
// importing and exporting. Play mode lives in play.js.

import { el } from './dom.js';
import { renderHierarchy, renderInspector, renderAssets } from './panels.js';
import { OrbitCamera, drawEditor, pick, selectionCentre, onPlane, onUpright, drawn } from './viewport.js';
import { startPlay } from './play.js';
import { newProject, expandScene, playProblems, readProject, serializeProject, validateProject, isId, ENVIRONMENTS } from '../src/project/format.js';
import * as edit from '../src/project/edit.js';
import { exportGame, fileName } from '../src/project/export.js';
import { parseObj, encodeMesh, MAX_SOURCE_BYTES } from '../src/project/assets.js';
import { importImage, loadContent } from '../src/platform/content.js';
import { downloadText } from '../src/platform/download.js';
import { Scope } from '../src/core/ownership.js';
import { createRenderer } from '../src/render/renderer.js';
import { buildTextureLayers } from '../src/render/textures.js';
import { LineList } from '../src/render/lines.js';
import { MATERIALS, TEXTURE_LAYERS } from '../src/framework/materials.js';
import { loadScene } from '../src/framework/scene.js';
import { makeCollider, rayCollider } from '../src/physics/shapes.js';

const DEG = Math.PI / 180;
const AUTOSAVE_MS = 400;
const CLICK_SLOP = 4; // pixels a pointer may move and still count as a click

const rounded = (v) => Math.round(v * 1000) / 1000;

const solidType = (e) => e.type === 'box' || e.type === 'ramp' || e.type === 'stairs';
/** Big flat boxes are ground to stand on, not things to step around. */
const isGround = (e) => e.type === 'box' && e.size[0] * e.size[2] >= 36;

/** Half the width and depth a thing covers, turned as it is. */
function extent(e) {
    if (!e.size) return [0.45, 0.45];
    const cos = Math.abs(Math.cos(e.yaw || 0)), sin = Math.abs(Math.sin(e.yaw || 0));
    return [(e.size[0] * cos + e.size[2] * sin) / 2, (e.size[0] * sin + e.size[2] * cos) / 2];
}

/** Offsets around a point, nearest first. */
const AROUND = [];
for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) AROUND.push([i, j]);
AROUND.sort((a, b) => Math.hypot(...a) - Math.hypot(...b) || b[1] - a[1] || b[0] - a[0]);

export class Studio {
    constructor({ win, doc, library, playerTemplate }) {
        Object.assign(this, { win, doc, library, playerTemplate });
        this.scope = new Scope('studio');
        this.history = null;
        this.selection = new Set();
        this.snap = 0.5;
        this.tool = 'move';
        this.camera = new OrbitCamera();
        this.lines = new LineList(8000);
        this.saved = null; // the project as last saved
        this.base = buildTextureLayers();
        this.content = null;
        this.shown = null; // the project the renderer holds
        this.loading = false;
        this.dirty = true;
        this.drag = null;
        this.gestures = 0;
        this.keys = new Set();
        this.messages = [];
        this.pendingAsset = null;
        this.playing = null;
        this.frames = 0;
        this.draftTimer = null;
        this.panelTimer = null;
        this.pointerDown = false;
        this.roots = {
            canvas: doc.getElementById('editor-view'),
            hierarchy: doc.getElementById('hierarchy'),
            inspector: doc.getElementById('inspector'),
            assets: doc.getElementById('assets'),
            console: doc.getElementById('console'),
            dialog: doc.getElementById('dialog'),
            title: doc.getElementById('project-name'),
        };
    }

    get project() { return this.history ? this.history.project : null; }
    get unsaved() { return !!this.project && this.project !== this.saved; }

    async start() {
        const canvas = this.roots.canvas;
        const empty = newProject({ id: 'none', name: 'none' });
        const created = await createRenderer(canvas, {
            freshCanvas: () => canvas.cloneNode(false), textures: this.base,
            scene: loadScene(empty.scene, MATERIALS, { draft: true }),
        });
        if (created.canvas !== canvas) { canvas.replaceWith(created.canvas); this.roots.canvas = created.canvas; }
        this.renderer = created.renderer;
        this.device = created.device;
        this.device.onRestored(() => { this.shown = null; this.dirty = true; });
        this.bindViewport();
        this.bindToolbar();
        this.scope.listen(this.win, 'keydown', (e) => this.key(e));
        this.scope.listen(this.win, 'keyup', (e) => this.keys.delete(e.code));
        this.scope.listen(this.win, 'blur', () => { this.keys.clear(); this.pointerDown = false; });
        this.scope.listen(this.win, 'pointerdown', () => { this.pointerDown = true; }, { capture: true });
        for (const type of ['pointerup', 'pointercancel']) this.scope.listen(this.win, type, () => { this.pointerDown = false; }, { capture: true });
        this.scope.listen(this.win, 'resize', () => { this.dirty = true; });
        // keep the unsaved changes before the page goes, whatever the autosave timer was doing
        this.scope.listen(this.win, 'pagehide', () => this.writeDraft());
        this.scope.listen(this.doc, 'visibilitychange', () => { if (this.doc.visibilityState === 'hidden') this.writeDraft(); });
        const loop = () => {
            this.frameHandle = this.win.requestAnimationFrame(loop);
            try { this.frame(); } catch (error) {
                this.log('error', `The view stopped: ${error.message}`);
                this.win.cancelAnimationFrame(this.frameHandle);
            }
        };
        this.frameHandle = this.win.requestAnimationFrame(loop);
        if (!this.library.persistent) this.log('warn', 'This browser will not keep projects after the page closes: export them to files.');

        const last = this.library.last;
        if (last && this.library.list().some((p) => p.id === last)) this.openStored(last);
        else this.showLibrary();
    }

    log(level, text) {
        this.messages.push({ level, text, at: new Date() });
        if (this.messages.length > 100) this.messages.shift();
        const list = this.roots.console;
        list.append(el(this.doc, 'li', { class: level }, el(this.doc, 'time', {}, new Date().toLocaleTimeString()), text));
        while (list.children.length > 100) list.firstChild.remove();
        list.scrollTop = list.scrollHeight;
    }

    // ------------------------------------------------------------ the project

    newId() {
        const word = new Uint32Array(1);
        this.win.crypto.getRandomValues(word);
        return `p-${Date.now().toString(36)}-${word[0].toString(36)}`;
    }

    /** Shows `project`, with its own fresh history. `saved` is what is stored, if anything. */
    open(project, { saved = null } = {}) {
        this.writeDraft(); // whatever is open now keeps its unsaved changes
        this.history = new edit.History(project);
        this.saved = saved;
        this.selection.clear();
        this.pendingAsset = null;
        this.library.last = project.id;
        this.closeDialog();
        this.frameAll();
        this.changed({ autosave: false });
        this.log('info', `Opened “${project.name}”.`);
    }

    openStored(id) {
        // already open: opening it again would lose its undo history
        if (this.project && this.project.id === id) return this.closeDialog();
        this.writeDraft(); // the open project's latest changes, before anything is read back
        const { saved, draft } = this.library.load(id);
        for (const record of [saved, draft]) if (record.problem) this.log('error', `A stored copy could not be read: ${record.problem}`);
        const newer = draft.project && (!saved.project || draft.at > saved.at);
        if (newer && saved.project) {
            this.dialog('Unsaved changes', [
                el(this.doc, 'p', {}, `Changes made after the last save were kept (${new Date(draft.at).toLocaleString()}).`),
                el(this.doc, 'div', { class: 'actions' },
                    el(this.doc, 'button', { type: 'button', 'data-action': 'restore', onclick: () => this.open(draft.project, { saved: saved.project }) }, 'Restore them'),
                    el(this.doc, 'button', {
                        type: 'button', 'data-action': 'discard', onclick: () => {
                            this.history = null; // nothing open: opening must not draft it back
                            this.library.dropDraft(id);
                            this.open(saved.project, { saved: saved.project });
                        },
                    }, 'Open the saved version')),
            ]);
            return;
        }
        if (newer) { this.open(draft.project); this.log('info', 'This project has never been saved: restored from the autosave.'); return; }
        if (saved.project) { this.open(saved.project, { saved: saved.project }); return; }
        this.showLibrary();
    }

    /** Applies a command; reports why it could not. */
    apply(label, command, { merge = null, select = null } = {}) {
        let next;
        try {
            next = command(this.project);
        } catch (error) {
            this.log('warn', `Cannot ${label}: ${error.message}`);
            return false;
        }
        const project = next.project || next;
        if (project !== this.project && !this.acceptable(project, label)) return false;
        this.history.commit(project, label, merge);
        if (select) this.selection = new Set(select(next));
        this.changed();
        return true;
    }

    /**
     * Whether an edit leaves a project that would open again: the same checks as loading a file.
     * If not, says why, and puts the old values back in the panels.
     */
    acceptable(project, label) {
        const problems = validateProject(project);
        if (!problems.length) return true;
        const message = `Cannot ${label}: ${problems[0]}`;
        // a drag asks again at every movement: say it once
        if (this.messages.at(-1)?.text !== message) this.log('warn', message);
        this.schedulePanels();
        return false;
    }

    attempt(label, command) { return this.apply(label, command); }

    /** The project changed: redraw the panels and keep a draft. */
    changed({ autosave = true } = {}) {
        const ids = new Set(this.project.scene.entities.map((e) => e.id));
        for (const id of this.selection) if (!ids.has(id)) this.selection.delete(id);
        this.dirty = true;
        this.schedulePanels();
        if (autosave && !this.draftTimer) this.draftTimer = this.win.setTimeout(() => this.writeDraft(), AUTOSAVE_MS);
    }

    writeDraft() {
        this.win.clearTimeout(this.draftTimer);
        this.draftTimer = null;
        if (!this.project) return;
        if (!this.unsaved) { this.library.dropDraft(this.project.id); return; }
        if (!this.library.draft(this.project, Date.now())) {
            this.log('error', 'Autosave failed: browser storage is full or refused. Export the project to keep it.');
        }
    }

    /**
     * Redraws the panels once the click or key press that changed something is over. A field
     * commits as the pointer goes down elsewhere or as Tab leaves it: redrawing then would take
     * the thing being clicked, or the field being moved to, out from under it.
     */
    schedulePanels() {
        if (this.panelTimer) return;
        const redraw = () => {
            if (this.pointerDown) { this.panelTimer = this.win.setTimeout(redraw, 30); return; }
            this.panelTimer = null;
            if (this.project) this.renderPanels();
        };
        this.panelTimer = this.win.setTimeout(redraw, 0);
    }

    renderPanels() {
        renderHierarchy(this, this.roots.hierarchy);
        renderInspector(this, this.roots.inspector);
        renderAssets(this, this.roots.assets);
        this.roots.title.textContent = `${this.project.name}${this.unsaved ? ' •' : ''}`;
        this.roots.title.title = this.unsaved ? 'Not saved yet' : 'Saved';
        const set = (action, disabled) => { const b = this.doc.querySelector(`#toolbar [data-action="${action}"]`); if (b) b.disabled = disabled; };
        set('undo', !this.history.canUndo);
        set('redo', !this.history.canRedo);
    }

    save() {
        const project = this.project;
        if (!this.library.save(project, Date.now())) {
            this.log('error', 'Not saved: browser storage is full or refused. Export the project to a file to keep it.');
            return false;
        }
        this.saved = project;
        this.win.clearTimeout(this.draftTimer);
        this.draftTimer = null;
        this.renderPanels();
        this.log('info', `Saved “${project.name}”.`);
        return true;
    }

    undo() {
        const label = this.history.undo();
        if (label) { this.log('info', `Undid: ${label}`); this.changed(); }
    }

    redo() {
        const label = this.history.redo();
        if (label) { this.log('info', `Redid: ${label}`); this.changed(); }
    }

    // ------------------------------------------------------------ editing

    select(id, { add = false } = {}) {
        if (!add) this.selection = new Set(id ? [id] : []);
        else if (this.selection.has(id)) this.selection.delete(id);
        else this.selection.add(id);
        this.dirty = true;
        this.renderPanels();
    }

    rename(id, next) {
        if (next === id) return;
        if (!isId(next) || this.project.scene.entities.some((e) => e.id === next)) {
            this.log('warn', `“${next}” is not a free name: letters, digits, dot, dash and underscore, not used by another thing.`);
            this.schedulePanels();
            return;
        }
        this.apply(`rename ${id}`, (p) => edit.updateEntity(p, id, { id: next }), { select: () => [next] });
    }

    /** The height of what is highest at (x, z), or the ground. */
    heightAt(x, z) {
        let top = 0;
        for (const { e } of drawn(this.project)) {
            if (!solidType(e)) continue;
            const [ex, ey, ez] = e.position, [w, h, d] = e.size;
            const cos = Math.cos(e.yaw || 0), sin = Math.sin(e.yaw || 0);
            const lx = (x - ex) * cos - (z - ez) * sin, lz = (x - ex) * sin + (z - ez) * cos;
            if (Math.abs(lx) <= w / 2 && Math.abs(lz) <= d / 2) top = Math.max(top, ey + h / 2);
        }
        return rounded(top);
    }

    /**
     * Where a new thing goes: the middle of the view, on what is there. Given how much room it
     * takes (half its width and depth), it steps aside from whatever already stands there.
     */
    groundPoint(room = null) {
        const snap = this.snap || 0.1;
        const x = rounded(Math.round(this.camera.target[0] / snap) * snap), z = rounded(Math.round(this.camera.target[2] / snap) * snap);
        if (!room) return [x, this.heightAt(x, z), z];
        const standing = drawn(this.project).map((d) => d.e).filter((e) => e.type !== 'light' && e.type !== 'decor' && e.type !== 'cover' && !isGround(e));
        const step = Math.max(snap, 1);
        for (const [i, j] of AROUND) {
            const at = [rounded(x + i * step), rounded(z + j * step)];
            const taken = standing.some((e) => {
                const [w, d] = extent(e);
                return Math.abs(e.position[0] - at[0]) < w + room[0] && Math.abs(e.position[2] - at[1]) < d + room[1];
            });
            if (!taken) return [at[0], this.heightAt(...at), at[1]];
        }
        return [x, this.heightAt(x, z), z];
    }

    /** A straight walk of a few metres from `from` with nothing in the way, for a new moving target. */
    clearWalk(from) {
        const [x, y, z] = from;
        const solids = drawn(this.project).map((d) => d.e).filter(solidType)
            .map((e) => makeCollider({ kind: e.type === 'ramp' ? 'ramp' : 'box', position: e.position, size: e.size, yaw: e.yaw || 0 }));
        for (const [dx, dz] of [[5, 0], [-5, 0], [0, 5], [0, -5], [3, 0], [-3, 0], [0, 3], [0, -3]]) {
            const length = Math.hypot(dx, dz);
            const blocked = solids.some((c) => rayCollider(c, x, y + 0.5, z, dx / length, 0, dz / length, length + 0.4));
            // and ground under the far end
            if (!blocked && Math.abs(this.heightAt(x + dx, z + dz) - y) < 0.3) return [rounded(x + dx), y, rounded(z + dz)];
        }
        return [rounded(x + 3), y, z];
    }

    add(kind) {
        const sizes = { wall: [6, 3, 0.4], cover: [2, 1.35, 0.6], crate: [1.2, 1.2, 1.2], ramp: [3, 1.5, 5], stairs: [3, 1.5, 3.6] };
        const room = sizes[kind] ? [sizes[kind][0] / 2, sizes[kind][2] / 2] : ['spawn', 'mover', 'target'].includes(kind) ? [0.5, 0.5] : null;
        const [x, y, z] = this.groundPoint(room);
        const box = (id, size, material, lift = size[1] / 2) => ({ id, type: 'box', position: [x, rounded(y + lift), z], size, material });
        // a new spawn point faces the way the view looks, to the nearest quarter turn
        const facing = Math.round(this.camera.yaw / (Math.PI / 2)) * (Math.PI / 2);
        const hadSpawn = this.project.scene.entities.some((e) => e.type === 'spawn');
        const thing = {
            floor: () => ({ id: 'floor', type: 'box', position: [x, -0.25, z], size: [24, 0.5, 24], material: 'floor' }),
            wall: () => box('wall', sizes.wall, 'wall'),
            cover: () => box('cover', sizes.cover, 'concrete'),
            crate: () => box('crate', sizes.crate, 'crate'),
            ramp: () => ({ ...box('ramp', sizes.ramp, 'grate'), type: 'ramp' }),
            stairs: () => ({ ...box('stairs', sizes.stairs, 'concrete'), type: 'stairs', steps: 6 }),
            decor: () => ({ ...box('line', [0.2, 0.01, 3], 'paint-teal', 0.006), type: 'decor' }),
            light: () => ({ id: 'light', type: 'light', position: [x, rounded(y + 3), z], color: [1, 0.8, 0.6], intensity: 5, radius: 10 }),
            spawn: () => ({ id: 'spawn', type: 'spawn', position: [x, y, z], yaw: rounded(facing) }),
            mover: () => ({ id: 'target', type: 'target', position: [x, y, z], speed: 2, health: 100, path: [this.clearWalk([x, y, z])] }),
            target: () => ({ id: 'target', type: 'target', position: [x, y, z], speed: 0, health: 100 }),
        }[kind]();
        if (this.apply(`add ${thing.id}`, (p) => edit.addEntity(p, thing), { select: (r) => [r.id] }) && kind === 'spawn' && hadSpawn) {
            this.log('info', 'The game starts at the first spawn point, or at the one named spawn-player.');
        }
    }

    duplicate() {
        if (!this.selection.size) return;
        const step = this.snap || 0.5;
        const delta = [step * 2, 0, step * 2];
        this.apply('duplicate', (p) => edit.duplicateEntities(p, [...this.selection], delta), { select: (r) => r.ids });
    }

    remove() {
        if (!this.selection.size) return;
        this.apply('delete', (p) => edit.removeEntities(p, [...this.selection]), { select: () => [] });
    }

    makePrefab() {
        const ids = [...this.selection];
        if (!ids.length) return;
        const name = this.win.prompt('Name the prefab', ids[0]);
        if (name === null || !name.trim()) return;
        this.apply(`make prefab ${name.trim()}`, (p) => edit.makePrefab(p, ids, name.trim()), { select: (r) => [r.id] });
    }

    unpack(id) {
        this.apply('unpack', (p) => edit.unpackInstance(p, id), { select: (r) => r.ids });
    }

    placePrefab(prefabId) {
        const parts = this.project.prefabs[prefabId].parts;
        const reach = (a) => Math.max(0.45, ...parts.map((p) => Math.abs(p.position[a]) + extent(p)[a === 0 ? 0 : 1]));
        const at = this.groundPoint([reach(0), reach(2)]);
        this.apply(`place ${prefabId}`, (p) => edit.placeInstance(p, prefabId, at), { select: (r) => [r.id] });
    }

    rotateSelection(degrees) {
        const centre = selectionCentre(this.project, this.selection);
        if (centre) this.apply('turn', (p) => edit.rotateEntities(p, [...this.selection], degrees * DEG, centre));
    }

    nudge(right, forward, up) {
        if (!this.selection.size) return;
        const step = this.snap || 0.1;
        // along the world axis closest to the way the view faces
        const quarter = Math.round(this.camera.yaw / (Math.PI / 2)) * (Math.PI / 2);
        const fx = -Math.round(Math.sin(quarter)), fz = -Math.round(Math.cos(quarter));
        const delta = [(fx * forward - fz * right) * step, up * step, (fz * forward + fx * right) * step].map(rounded);
        this.apply('move', (p) => edit.moveEntities(p, [...this.selection], delta));
    }

    customMaterial(entityId) {
        const e = this.project.scene.entities.find((x) => x.id === entityId);
        const base = MATERIALS[e.material];
        const material = {
            name: `${e.material} copy`, texture: TEXTURE_LAYERS[base.layer], tint: base.tint, roughness: base.roughness,
            metalness: base.metalness, emissive: base.emissive, scale: base.scale, surface: base.surface,
        };
        this.apply('new material', (p) => {
            const added = edit.addMaterial(p, material, `${e.material}-copy`);
            return edit.updateEntity(added.project, entityId, { material: added.id });
        });
    }

    imageMaterial(assetId) {
        const asset = this.project.assets[assetId];
        const material = { name: asset.name.slice(0, 60), texture: assetId, tint: 0xffffff, roughness: 0.8, metalness: 0, emissive: 0, scale: 0.5, surface: 'concrete' };
        const solids = this.project.scene.entities.filter((e) => this.selection.has(e.id) && (e.type === 'box' || e.type === 'ramp' || e.type === 'stairs' || e.type === 'decor'));
        this.apply(`material from ${asset.name}`, (p) => {
            const added = edit.addMaterial(p, material, `${assetId}-material`);
            return solids.reduce((next, e) => edit.updateEntity(next, e.id, { material: added.id }), added.project);
        });
        this.log('info', solids.length ? 'The selection now wears it.' : 'Choose it under Material on anything solid.');
    }

    addMesh(assetId) {
        const asset = this.project.assets[assetId];
        const scale = Math.min(1, 4 / Math.max(...asset.size));
        const size = asset.size.map((s) => rounded(Math.max(0.05, s * scale)));
        const [x, y, z] = this.groundPoint([size[0] / 2, size[2] / 2]);
        const entity = { id: assetId, type: 'box', position: [x, rounded(y + size[1] / 2), z], size, material: 'metal', mesh: assetId };
        this.apply(`add ${asset.name}`, (p) => edit.addEntity(p, entity), { select: (r) => [r.id] });
    }

    // ------------------------------------------------------------ assets

    async chooseAsset(kind, file) {
        const name = file.name.replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9 _.-]+/g, ' ').trim().slice(0, 60) || kind;
        try {
            if (kind === 'image') {
                const data = await importImage(this.win, file);
                this.pendingAsset = { kind, name, data, source: '', license: '' };
            } else {
                if (file.size > MAX_SOURCE_BYTES) throw new Error(`the file is larger than ${MAX_SOURCE_BYTES / 1048576} MB`);
                const mesh = parseObj(await file.text());
                this.pendingAsset = {
                    kind, name, data: encodeMesh(mesh), source: '', license: '',
                    vertexCount: mesh.vertices.length / 6, triangleCount: mesh.indices.length / 3, size: mesh.size.map(rounded),
                    detail: `${mesh.indices.length / 3} triangles, ${mesh.size.map((s) => rounded(s)).join(' × ')}`,
                };
            }
        } catch (error) {
            this.pendingAsset = null;
            this.log('error', `${file.name} could not be imported: ${error.message}`);
        }
        if (this.project) renderAssets(this, this.roots.assets);
    }

    addPendingAsset() {
        const { detail, ...asset } = this.pendingAsset;
        asset.source = asset.source.trim();
        asset.license = asset.license.trim();
        if (!asset.source || !asset.license) {
            this.log('warn', 'Say where the asset came from and what permits its use before adding it.');
            return;
        }
        // a refused asset stays in the form, with what was typed about it
        if (this.apply(`add asset ${asset.name}`, (p) => edit.addAsset(p, asset))) this.pendingAsset = null;
    }

    cancelAsset() {
        this.pendingAsset = null;
        renderAssets(this, this.roots.assets);
    }

    // ------------------------------------------------------------ files

    exportProject() {
        downloadText(this.doc, this.win, fileName(this.project.name, 'apexis.json'), serializeProject(this.project), 'application/json');
        this.log('info', 'Project file exported.');
    }

    exportGame() {
        const problems = playProblems(this.project);
        if (problems.length) {
            this.log('warn', `Not exported: ${problems.join('; ')}.`);
            return false;
        }
        const html = exportGame(this.playerTemplate(), this.project);
        downloadText(this.doc, this.win, fileName(this.project.name, 'html'), html, 'text/html');
        this.log('info', `Exported ${fileName(this.project.name, 'html')} (${Math.round(html.length / 1024)} KB). Open it in any browser; it needs nothing else.`);
        return true;
    }

    async importProject(file) {
        try {
            const { project, notes } = readProject(await file.text(), { id: this.newId() });
            // a copy of its own, so that importing never overwrites a stored project
            const copy = { ...project, id: this.newId() };
            this.open(copy);
            for (const note of notes) this.log('info', note);
            this.writeDraft();
        } catch (error) {
            this.log('error', `${file.name} could not be opened: ${error.message}`);
        }
    }

    // ------------------------------------------------------------ dialogs

    dialog(title, content) {
        const root = this.roots.dialog;
        root.textContent = '';
        root.append(el(this.doc, 'div', { class: 'sheet', role: 'dialog', 'aria-label': title }, el(this.doc, 'h2', {}, title), content));
        root.hidden = false;
    }

    closeDialog() {
        this.roots.dialog.hidden = true;
        this.roots.dialog.textContent = '';
    }

    showLibrary() {
        const doc = this.doc;
        const projects = this.library.list();
        const name = el(doc, 'input', { type: 'text', 'data-key': 'new.name', value: 'My arena', maxlength: 80, 'aria-label': 'New project name' });
        const preset = el(doc, 'select', { 'data-key': 'new.preset', 'aria-label': 'Sky' }, Object.keys(ENVIRONMENTS).map((k) => el(doc, 'option', { value: k }, k)));
        const create = () => {
            // a pasted tab or other control character would make a project that cannot be reopened
            const typed = name.value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80);
            const project = newProject({ id: this.newId(), name: typed || 'My arena', environment: preset.value });
            this.open(project);
            this.writeDraft();
        };
        this.dialog('Projects', [
            el(doc, 'form', { class: 'new', onsubmit: (e) => { e.preventDefault(); create(); } },
                name, preset, el(doc, 'button', { type: 'submit', 'data-action': 'create' }, 'New blank project')),
            projects.length ? el(doc, 'ul', { class: 'projects' }, projects.map((p) => el(doc, 'li', { 'data-project': p.id },
                el(doc, 'b', {}, p.name), el(doc, 'small', {}, `${p.entities} things · ${new Date(p.at).toLocaleString()}${p.saved ? '' : ' · never saved'}`),
                el(doc, 'div', { class: 'actions' },
                    el(doc, 'button', { type: 'button', 'data-action': 'open', onclick: () => this.openStored(p.id) }, 'Open'),
                    el(doc, 'button', { type: 'button', 'data-action': 'copy', onclick: () => this.copyStored(p.id) }, 'Duplicate'),
                    el(doc, 'button', { type: 'button', 'data-action': 'history', onclick: () => this.showHistory(p.id) }, 'Earlier saves'),
                    el(doc, 'button', { type: 'button', 'data-action': 'delete-project', onclick: () => this.deleteStored(p.id, p.name) }, 'Delete')))))
                : el(doc, 'p', { class: 'muted' }, 'No projects yet.'),
            el(doc, 'div', { class: 'actions' },
                el(doc, 'label', { class: 'file-button' }, 'Import a project file…',
                    el(doc, 'input', { type: 'file', accept: '.json', 'data-import': 'project', onchange: (e) => { if (e.target.files[0]) this.importProject(e.target.files[0]); } })),
                this.project ? el(doc, 'button', { type: 'button', 'data-action': 'close', onclick: () => this.closeDialog() }, 'Back to the editor') : null),
        ]);
    }

    copyStored(id) {
        const { saved, draft } = this.library.load(id);
        const source = draft.project && (!saved.project || draft.at > saved.at) ? draft.project : saved.project;
        if (!source) return;
        const copy = edit.setName({ ...source, id: this.newId() }, `${source.name} copy`.slice(0, 80));
        this.library.save(copy, Date.now());
        this.showLibrary();
    }

    showHistory(id) {
        const doc = this.doc;
        const list = this.library.history(id);
        this.dialog('Earlier saves', [
            list.length ? el(doc, 'ul', { class: 'projects' }, list.map((record, i) => el(doc, 'li', {},
                el(doc, 'b', {}, new Date(record.at).toLocaleString()), el(doc, 'small', {}, `${record.project?.scene?.entities?.length ?? '?'} things`),
                el(doc, 'button', { type: 'button', 'data-action': 'restore-save', onclick: () => this.restoreSave(id, i) }, 'Restore'))))
                : el(doc, 'p', { class: 'muted' }, 'Only the current save is stored so far.'),
            el(doc, 'div', { class: 'actions' }, el(doc, 'button', { type: 'button', onclick: () => this.showLibrary() }, 'Back')),
        ]);
    }

    /**
     * Brings back an earlier save as a change like any other: undo returns to how the project was,
     * unsaved changes included, and saving keeps the current save in the history.
     */
    restoreSave(id, index) {
        const earlier = this.library.open(this.library.history(id)[index]);
        if (!earlier.project) return this.log('error', `That save cannot be read: ${earlier.problem}`);
        if (this.project && this.project.id === id) this.closeDialog();
        else {
            const { saved, draft } = this.library.load(id);
            const latest = draft.project && (!saved.project || draft.at > saved.at) ? draft.project : saved.project;
            this.open(latest || earlier.project, { saved: saved.project });
        }
        this.apply('restore an earlier save', () => earlier.project);
    }

    deleteStored(id, name) {
        if (!this.win.confirm(`Delete the project “${name}” and its earlier saves from this browser?`)) return;
        this.library.delete(id);
        if (this.project && this.project.id === id) { this.history = null; this.saved = null; this.clearPanels(); }
        this.showLibrary();
    }

    clearPanels() {
        for (const root of [this.roots.hierarchy, this.roots.inspector, this.roots.assets]) root.textContent = '';
        this.roots.title.textContent = '';
        this.selection.clear();
        this.dirty = true;
    }

    // ------------------------------------------------------------ play

    async play() {
        if (this.playing || this.starting || !this.project) return;
        const problems = playProblems(this.project);
        if (problems.length) { this.log('warn', `Cannot play yet: ${problems.join('; ')}.`); return; }
        this.starting = true;
        try {
            this.playing = await startPlay(this);
            this.log('info', 'Playing a copy of the project. Changes made while playing are not kept.');
        } catch (error) {
            this.log('error', `Play could not start: ${error.message}`);
        } finally {
            this.starting = false;
        }
    }

    stopPlay() {
        if (!this.playing) return;
        this.playing.stop();
        this.playing = null;
        this.keys.clear();
        this.dirty = true;
        this.log('info', 'Stopped.');
    }

    // ------------------------------------------------------------ the view

    frameAll() {
        const things = this.project ? drawn(this.project).map((d) => d.e) : [];
        if (!things.length) { this.camera.target = [0, 0, 0]; this.camera.distance = 24; return; }
        const along = (a) => things.map((e) => e.position[a]);
        const middle = (a) => (Math.min(...along(a)) + Math.max(...along(a))) / 2;
        const spread = Math.max(Math.max(...along(0)) - Math.min(...along(0)), Math.max(...along(2)) - Math.min(...along(2)));
        this.camera.target = [middle(0), 0, middle(2)];
        this.camera.distance = Math.min(80, Math.max(16, spread * 1.6));
    }

    frameSelection() {
        const centre = selectionCentre(this.project, this.selection);
        if (!centre) return this.frameAll();
        this.camera.target = centre;
        this.camera.distance = Math.min(this.camera.distance, 12);
        this.dirty = true;
    }

    size() {
        const canvas = this.roots.canvas;
        return { width: canvas.clientWidth || 1, height: canvas.clientHeight || 1 };
    }

    /** Brings the renderer up to date with the project; loading new assets takes a moment. */
    sync() {
        const project = this.project;
        if (!project || this.shown === project || this.loading) return;
        const assets = !this.content || project.assets !== this.shown?.assets || project.materials !== this.shown?.materials;
        if (!assets) {
            try {
                this.renderer.setScene(loadScene(expandScene(project), this.content.materials, { draft: true }));
            } catch (error) {
                this.log('error', `The scene could not be shown: ${error.message}`);
            }
            this.shown = project;
            return;
        }
        this.loading = true;
        loadContent(this.win, project, this.base).then((content) => {
            this.content = content;
            this.renderer.setAssets({ ...content, scene: loadScene(expandScene(project), content.materials, { draft: true }) });
            this.shown = project;
        }).catch((error) => {
            this.log('error', `The assets could not be shown: ${error.message}`);
            this.shown = project; // do not try again until something changes
        }).finally(() => { this.loading = false; this.dirty = true; });
    }

    frame() {
        if (this.playing || this.device.lost) return;
        this.flyCamera();
        this.sync();
        const canvas = this.roots.canvas;
        const ratio = Math.min(2, this.win.devicePixelRatio || 1);
        const { width, height } = this.size();
        if (this.renderer.width !== Math.round(width * ratio) || this.renderer.height !== Math.round(height * ratio)) {
            this.renderer.resize(width, height, ratio);
            this.dirty = true;
        }
        if (!this.dirty || this.loading || !canvas.clientWidth) return;
        this.dirty = false;
        const project = this.project;
        const grid = !project || !project.scene.entities.some((e) => e.type === 'box' || e.type === 'instance');
        const parts = project ? drawEditor(project, this.selection, this.lines, { grid }) : [];
        if (!project) this.lines.clear();
        this.renderer.render({ camera: this.camera.camera(), parts, lines: this.lines, time: 0 });
        this.frames++;
    }

    flyCamera() {
        const right = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
        const forward = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
        if (!right && !forward) return;
        const step = this.camera.distance * 0.012;
        this.camera.walk(right * step, forward * step);
        this.dirty = true;
    }

    // ------------------------------------------------------------ pointer and keys

    bindViewport() {
        const canvas = this.roots.canvas;
        const point = (e) => {
            const box = canvas.getBoundingClientRect();
            return { x: e.clientX - box.left, y: e.clientY - box.top };
        };
        this.scope.listen(canvas, 'contextmenu', (e) => e.preventDefault());
        this.scope.listen(canvas, 'wheel', (e) => {
            e.preventDefault();
            this.camera.zoom(Math.exp(e.deltaY * 0.001));
            this.dirty = true;
        }, { passive: false });
        this.scope.listen(canvas, 'pointerdown', (e) => {
            if (!this.project) return;
            e.preventDefault();
            canvas.focus();
            canvas.setPointerCapture(e.pointerId);
            const p = point(e);
            const { width, height } = this.size();
            const hit = e.button === 0 ? pick(this.project, this.camera.ray(p.x, p.y, width, height)) : null;
            const modifier = e.ctrlKey || e.metaKey || (e.shiftKey && e.button === 0 && !(hit && this.selection.has(hit.owner)));
            let mode = e.button === 2 ? (e.shiftKey ? 'pan' : 'orbit') : e.button === 1 ? 'pan' : 'click';
            if (mode === 'click' && hit && this.selection.has(hit.owner) && !modifier) mode = this.tool === 'rotate' ? 'turn' : 'move';
            this.drag = {
                mode, hit, modifier, start: p, last: p, moved: false, key: `gesture-${++this.gestures}`,
                base: this.project, ids: [...this.selection], upright: e.shiftKey,
            };
        });
        this.scope.listen(canvas, 'pointermove', (e) => this.dragTo(point(e), e));
        const end = () => {
            const drag = this.drag;
            this.drag = null;
            if (!drag) return;
            if (drag.mode === 'click' && !drag.moved) this.select(drag.hit ? drag.hit.owner : null, { add: drag.modifier && !!drag.hit });
            else if (drag.mode === 'move' || drag.mode === 'turn') {
                if (drag.moved && this.history.project.scene === drag.base.scene) this.history.drop(drag.key);
                this.changed();
            }
        };
        this.scope.listen(canvas, 'pointerup', end);
        this.scope.listen(canvas, 'pointercancel', end);
    }

    dragTo(p, e) {
        const drag = this.drag;
        if (!drag) return;
        const dx = p.x - drag.last.x, dy = p.y - drag.last.y;
        drag.last = p;
        if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < CLICK_SLOP) return;
        drag.moved = true;
        const { width, height } = this.size();
        if (drag.mode === 'click') drag.mode = 'orbit';
        if (drag.mode === 'orbit') this.camera.orbit(dx, dy);
        else if (drag.mode === 'pan') this.camera.pan(dx, dy, height);
        else if (drag.mode === 'move') this.dragMove(drag, p, e, width, height);
        else if (drag.mode === 'turn') {
            const centre = selectionCentre(drag.base, new Set(drag.ids));
            const step = e.altKey ? 1 : 15;
            const degrees = Math.round((p.x - drag.start.x) * 0.6 / step) * step;
            const turned = edit.rotateEntities(drag.base, drag.ids, degrees * DEG, centre);
            if (turned !== this.project && !this.acceptable(turned, 'turn')) return;
            if (this.history.commit(turned, 'turn', drag.key)) this.changed({ autosave: false });
        }
        this.dirty = true;
    }

    dragMove(drag, p, e, width, height) {
        const from = this.camera.ray(drag.start.x, drag.start.y, width, height), to = this.camera.ray(p.x, p.y, width, height);
        const anchor = drag.hit.point;
        const a = drag.upright ? onUpright(from, anchor) : onPlane(from, anchor.y);
        const b = drag.upright ? onUpright(to, anchor) : onPlane(to, anchor.y);
        if (!a || !b) return;
        const snap = e.altKey ? 0 : this.snap;
        const step = (v) => rounded(snap ? Math.round(v / snap) * snap : v);
        const delta = drag.upright ? [0, step(b.y - a.y), 0] : [step(b.x - a.x), 0, step(b.z - a.z)];
        const next = edit.moveEntities(drag.base, drag.ids, delta);
        if (next !== this.project && !this.acceptable(next, 'move')) return;
        // back where it started gives the base itself, so that the gesture can be dropped at the end
        if (this.history.commit(next, 'move', drag.key)) this.changed({ autosave: false });
    }

    key(e) {
        if (this.playing) {
            if (e.code === 'F8') { e.preventDefault(); this.stopPlay(); }
            else if (e.code === 'F9') { e.preventDefault(); this.playing.togglePause(); }
            else if (e.code === 'F10') { e.preventDefault(); this.playing.step(); }
            return;
        }
        if (!this.roots.dialog.hidden) {
            if (e.code === 'Escape' && this.project) this.closeDialog();
            return;
        }
        if (!this.project) return;
        const typing = e.target.closest && e.target.closest('input, textarea, select');
        const command = e.ctrlKey || e.metaKey;
        const act = (f) => { e.preventDefault(); f(); };
        // leaving the field being typed in commits it first
        if (command && e.code === 'KeyS') return act(() => { if (typing) e.target.blur(); this.save(); });
        if (command && e.code === 'Enter') return act(() => this.play());
        if (typing) return;
        if (command && e.code === 'KeyZ') return act(() => (e.shiftKey ? this.redo() : this.undo()));
        if (command && e.code === 'KeyY') return act(() => this.redo());
        if (command && e.code === 'KeyD') return act(() => this.duplicate());
        if (command && e.code === 'KeyA') return act(() => { this.selection = new Set(this.project.scene.entities.map((x) => x.id)); this.dirty = true; this.renderPanels(); });
        if (command || e.altKey) return;
        const arrows = { ArrowUp: [0, 1, 0], ArrowDown: [0, -1, 0], ArrowRight: [1, 0, 0], ArrowLeft: [-1, 0, 0], PageUp: [0, 0, 1], PageDown: [0, 0, -1] };
        if (arrows[e.code]) return act(() => this.nudge(...arrows[e.code]));
        if (e.code === 'Delete' || e.code === 'Backspace') return act(() => this.remove());
        if (e.code === 'Escape') return act(() => this.select(null));
        if (e.code === 'KeyF') return act(() => this.frameSelection());
        if (e.code === 'KeyQ') return act(() => this.rotateSelection(-15));
        if (e.code === 'KeyE') return act(() => this.rotateSelection(15));
        if (e.code === 'Digit1') return act(() => this.setTool('move'));
        if (e.code === 'Digit2') return act(() => this.setTool('rotate'));
        if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) { e.preventDefault(); this.keys.add(e.code); }
    }

    setTool(tool) {
        this.tool = tool;
        for (const button of this.doc.querySelectorAll('#toolbar [data-tool]')) button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
    }

    bindToolbar() {
        const doc = this.doc;
        const actions = {
            projects: () => this.showLibrary(),
            save: () => this.save(),
            undo: () => this.undo(),
            redo: () => this.redo(),
            play: () => this.play(),
            'export-project': () => this.exportProject(),
            'export-game': () => this.exportGame(),
            help: () => this.showHelp(),
        };
        for (const button of doc.querySelectorAll('#toolbar [data-action]')) {
            this.scope.listen(button, 'click', () => { if (this.project || button.dataset.action === 'projects') actions[button.dataset.action](); });
        }
        for (const button of doc.querySelectorAll('#toolbar [data-tool]')) this.scope.listen(button, 'click', () => this.setTool(button.dataset.tool));
        for (const button of doc.querySelectorAll('[data-add]')) this.scope.listen(button, 'click', () => { if (this.project) this.add(button.dataset.add); });
        const snap = doc.getElementById('snap');
        this.scope.listen(snap, 'change', () => { this.snap = Number(snap.value); });
    }

    showHelp() {
        const keys = [
            ['Click', 'Select (Ctrl or Shift adds)'], ['Drag the selection', 'Move on the ground (Shift: up and down; Alt: no snapping)'],
            ['Drag elsewhere, or right-drag', 'Orbit'], ['Middle-drag or Shift+right-drag', 'Pan'], ['Wheel', 'Zoom'], ['W A S D', 'Fly over the scene'],
            ['1 / 2', 'Move tool / turn tool'], ['Q / E', 'Turn the selection 15°'], ['Arrows, Page Up/Down', 'Nudge the selection'], ['F', 'Look at the selection'],
            ['Ctrl+D, Delete', 'Duplicate, delete'], ['Ctrl+Z, Ctrl+Y', 'Undo, redo'], ['Ctrl+S', 'Save'], ['Ctrl+Enter', 'Play'],
            ['While playing', 'F8 stop, F9 pause, F10 one tick'],
        ];
        this.dialog('Controls', [
            el(this.doc, 'table', {}, keys.map(([k, v]) => el(this.doc, 'tr', {}, el(this.doc, 'th', {}, k), el(this.doc, 'td', {}, v)))),
            el(this.doc, 'div', { class: 'actions' }, el(this.doc, 'button', { type: 'button', onclick: () => this.closeDialog() }, 'Close')),
        ]);
    }

    /** Read-only snapshot for tests. `screen` gives where each entity is drawn, for clicking. */
    inspect() {
        const project = this.project;
        const { width, height } = this.size();
        const box = this.roots.canvas.getBoundingClientRect();
        const screen = {};
        if (project) {
            for (const { owner, e } of drawn(project)) {
                const lift = e.type === 'target' || e.type === 'spawn' ? 1 : 0;
                const at = this.camera.project({ x: e.position[0], y: e.position[1] + lift, z: e.position[2] }, width, height);
                if (at && !screen[owner]) screen[owner] = { x: at.x + box.left, y: at.y + box.top };
            }
        }
        return {
            id: project && project.id,
            name: project && project.name,
            entities: project ? project.scene.entities.map((e) => e.id) : [],
            selection: [...this.selection],
            canUndo: !!this.history && this.history.canUndo,
            canRedo: !!this.history && this.history.canRedo,
            unsaved: this.unsaved,
            playing: !!this.playing,
            frames: this.frames,
            loading: this.loading,
            shown: this.shown === project,
            screen,
            messages: this.messages.map((m) => `${m.level}: ${m.text}`),
        };
    }
}
