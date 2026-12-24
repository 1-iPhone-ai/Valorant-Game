// The Studio's 3D view: an orbiting camera, picking what is under the pointer, and drawing what a
// game would not (targets at rest, spawn points, lights, paths, the selection).

import { vec3, directionFromAngles, quat, quatFromYawPitchRoll, quatRotate, clamp } from '../src/core/math.js';
import { makeCollider, rayCollider, raySphere, rayCapsule } from '../src/physics/shapes.js';
import { humanoidParts } from '../src/framework/humanoid.js';
import { placePart } from '../src/project/format.js';

export const EDITOR_FOV = 50 * Math.PI / 180;
const SELECTED = [1, 0.85, 0.2];
const PATH = [0.3, 0.9, 0.8];
const MARK = [0.6, 0.75, 0.9];

export class OrbitCamera {
    constructor() {
        this.target = [0, 0, 0];
        this.yaw = 0.6;
        this.pitch = -0.65;
        this.distance = 24;
    }

    forward() { return directionFromAngles(vec3(), this.yaw, this.pitch); }

    position() {
        const f = this.forward();
        const [x, y, z] = this.target;
        return { x: x - f.x * this.distance, y: y - f.y * this.distance, z: z - f.z * this.distance };
    }

    camera() {
        return { ...this.position(), yaw: this.yaw, pitch: this.pitch, fovY: EDITOR_FOV, near: 0.1, far: 400 };
    }

    axes() {
        const q = quatFromYawPitchRoll(quat(), this.yaw, this.pitch, 0);
        return { f: this.forward(), r: quatRotate(vec3(), q, vec3(1, 0, 0)), u: quatRotate(vec3(), q, vec3(0, 1, 0)) };
    }

    orbit(dx, dy) {
        this.yaw -= dx * 0.006;
        this.pitch = clamp(this.pitch - dy * 0.006, -1.5, 1.2);
    }

    /** Slides the point looked at across the screen; `height` is the view's height in pixels. */
    pan(dx, dy, height) {
        const { r, u } = this.axes();
        const k = 2 * this.distance * Math.tan(EDITOR_FOV / 2) / Math.max(1, height);
        this.target = [
            this.target[0] - (r.x * dx - u.x * dy) * k,
            this.target[1] - (r.y * dx - u.y * dy) * k,
            this.target[2] - (r.z * dx - u.z * dy) * k,
        ];
    }

    /** Moves the point looked at along the ground, `right` and `forward` metres. */
    walk(right, forward) {
        const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
        this.target = [this.target[0] + fx * forward - fz * right, this.target[1], this.target[2] + fz * forward + fx * right];
    }

    zoom(factor) { this.distance = clamp(this.distance * factor, 1.5, 150); }

    /** The ray through pixel (x, y) of a view width x height. */
    ray(x, y, width, height) {
        const { f, r, u } = this.axes();
        const t = Math.tan(EDITOR_FOV / 2);
        const sx = (2 * x / width - 1) * t * (width / height);
        const sy = (1 - 2 * y / height) * t;
        const d = vec3(f.x + r.x * sx + u.x * sy, f.y + r.y * sx + u.y * sy, f.z + r.z * sx + u.z * sy);
        const length = Math.hypot(d.x, d.y, d.z);
        return { origin: this.position(), dir: vec3(d.x / length, d.y / length, d.z / length) };
    }

    /** Where a world point shows in a view width x height, or null when it is behind. */
    project(point, width, height) {
        const { f, r, u } = this.axes();
        const eye = this.position();
        const v = { x: point.x - eye.x, y: point.y - eye.y, z: point.z - eye.z };
        const depth = v.x * f.x + v.y * f.y + v.z * f.z;
        if (depth <= 0.1) return null;
        const t = Math.tan(EDITOR_FOV / 2);
        const sx = (v.x * r.x + v.y * r.y + v.z * r.z) / (depth * t * (width / height));
        const sy = (v.x * u.x + v.y * u.y + v.z * u.z) / (depth * t);
        return { x: (sx + 1) / 2 * width, y: (1 - sy) / 2 * height };
    }
}

/** Where a ray meets the horizontal plane y = height, or null. */
export function onPlane({ origin, dir }, height) {
    const t = (height - origin.y) / dir.y;
    return Number.isFinite(t) && t > 0 && t < 1000 ? vec3(origin.x + dir.x * t, height, origin.z + dir.z * t) : null;
}

/** Where a ray meets the upright plane through `point` that faces the camera, or null. */
export function onUpright({ origin, dir }, point) {
    const n = { x: dir.x, z: dir.z };
    const length = Math.hypot(n.x, n.z);
    if (length < 1e-3) return null;
    const t = ((point.x - origin.x) * n.x + (point.z - origin.z) * n.z) / (dir.x * n.x + dir.z * n.z);
    return t > 0 ? vec3(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t) : null;
}

/** Every drawn thing with the project entity it belongs to: [{owner, e, part}]. */
export function drawn(project) {
    return project.scene.entities.flatMap((e) => (e.type === 'instance'
        ? project.prefabs[e.prefab].parts.map((p, k) => ({ owner: e.id, part: k, e: placePart(p, `${e.id}/${k}`, e.position, e.yaw || 0) }))
        : [{ owner: e.id, part: null, e }]));
}

const solid = (e) => e.type === 'box' || e.type === 'ramp' || e.type === 'stairs' || e.type === 'decor';

function rayEntity(e, o, d, maxT) {
    const [x, y, z] = e.position;
    if (solid(e)) {
        // flat things (floor markings) are given some thickness to be clicked on
        const size = e.size.map((s) => Math.max(s, 0.08));
        const hit = rayCollider(makeCollider({ kind: e.type === 'ramp' ? 'ramp' : 'box', position: e.position, size, yaw: e.yaw || 0 }),
            o.x, o.y, o.z, d.x, d.y, d.z, maxT);
        return hit ? hit.t : -1;
    }
    if (e.type === 'light') return raySphere(o.x, o.y, o.z, d.x, d.y, d.z, x, y, z, 0.35, maxT);
    if (e.type === 'cover') return raySphere(o.x, o.y, o.z, d.x, d.y, d.z, x, y + 0.2, z, 0.35, maxT);
    return rayCapsule(o.x, o.y, o.z, d.x, d.y, d.z, vec3(x, y + 0.35, z), vec3(x, y + 1.6, z), 0.35, maxT);
}

/** The nearest thing a ray meets: {owner, part, t, point} or null. */
export function pick(project, ray) {
    let best = null;
    for (const item of drawn(project)) {
        const t = rayEntity(item.e, ray.origin, ray.dir, best ? best.t : 1000);
        if (t >= 0 && (!best || t < best.t)) {
            const { origin, dir } = ray;
            best = { owner: item.owner, part: item.part, t, point: vec3(origin.x + dir.x * t, origin.y + dir.y * t, origin.z + dir.z * t) };
        }
    }
    return best;
}

/**
 * The point the chosen entities turn about and are looked at from: the average of where they are
 * placed (turning about it leaves it where it is, so turning back returns them), at their lowest.
 */
export function selectionCentre(project, ids) {
    const chosen = project.scene.entities.filter((e) => ids.has(e.id));
    if (!chosen.length) return null;
    const mean = (a) => chosen.reduce((sum, e) => sum + e.position[a], 0) / chosen.length;
    const bottom = Math.min(...drawn(project).filter((d) => ids.has(d.owner)).map(({ e }) => e.position[1] - (e.size ? e.size[1] / 2 : 0)));
    return [mean(0), bottom, mean(2)];
}

const figure = (e) => humanoidParts({
    x: e.position[0], y: e.position[1], z: e.position[2], yaw: e.yaw || 0, aimPitch: 0, crouch: 0,
    walkPhase: 0, walkBlend: 0, strafe: 0, flinch: 0, death: 0, deathTilt: 0, lookYaw: 0,
});

function markers(e) {
    const [x, y, z] = e.position;
    if (e.type === 'target') return figure(e);
    if (e.type === 'light') return [{ shape: 'sphere', material: 'glow-white', c: vec3(x, y, z), r: 0.12 }];
    if (e.type === 'spawn') {
        return [
            { shape: 'cylinder', material: 'paint-teal', c: vec3(x, y + 0.03, z), r: 0.45, h: 0.06 },
            { shape: 'capsule', material: 'glow-teal', a: vec3(x, y + 0.35, z), b: vec3(x, y + 1.45, z), r: 0.12 },
        ];
    }
    if (e.type === 'cover') return [{ shape: 'sphere', material: 'paint-orange', c: vec3(x, y + 0.2, z), r: 0.14 }];
    return [];
}

/** Draws the editing aids: figures for what has no solid shape, and lines on top. */
export function drawEditor(project, selection, lines, { grid = false } = {}) {
    const parts = [];
    lines.clear();
    if (grid) {
        for (let i = -20; i <= 20; i++) {
            const c = i === 0 ? [0.45, 0.55, 0.7] : [0.22, 0.26, 0.32];
            lines.line(vec3(i, 0, -20), vec3(i, 0, 20), c);
            lines.line(vec3(-20, 0, i), vec3(20, 0, i), c);
        }
    }
    for (const { owner, e } of drawn(project)) {
        const selected = selection.has(owner);
        parts.push(...markers(e));
        const [x, y, z] = e.position;
        if (e.type === 'target' && e.path && e.path.length) {
            let from = vec3(x, y + 0.05, z);
            for (const p of e.path) {
                const to = vec3(p[0], p[1] + 0.05, p[2]);
                lines.line(from, to, selected ? SELECTED : PATH);
                lines.cross(to, 0.2, selected ? SELECTED : PATH);
                from = to;
            }
        }
        if (e.type === 'spawn') {
            const yaw = e.yaw || 0;
            const tip = vec3(x - Math.sin(yaw) * 1.1, y + 0.9, z - Math.cos(yaw) * 1.1);
            lines.line(vec3(x, y + 0.9, z), tip, selected ? SELECTED : MARK);
            lines.cross(tip, 0.12, selected ? SELECTED : MARK);
        }
        if (e.type === 'cover') lines.line(vec3(x, y + 0.2, z), vec3(e.peek[0], e.peek[1] + 0.2, e.peek[2]), selected ? SELECTED : MARK);
        if (!selected) continue;
        if (solid(e)) {
            const q = quatFromYawPitchRoll(quat(), e.yaw || 0, 0, 0);
            lines.box(vec3(x, y, z), vec3(e.size[0] / 2 + 0.02, e.size[1] / 2 + 0.02, e.size[2] / 2 + 0.02), q, SELECTED);
        } else if (e.type === 'light') {
            lines.sphere(vec3(x, y, z), 0.35, SELECTED);
            lines.circle(vec3(x, y, z), e.radius, 1, [0.6, 0.5, 0.2], 32);
        } else {
            lines.capsule(vec3(x, y + 0.35, z), vec3(x, y + 1.6, z), 0.4, SELECTED);
        }
    }
    const centre = selection.size ? selectionCentre(project, selection) : null;
    if (centre) {
        const [x, y, z] = centre;
        lines.line(vec3(x, y, z), vec3(x + 1.2, y, z), [1, 0.25, 0.25]);
        lines.line(vec3(x, y, z), vec3(x, y + 1.2, z), [0.35, 1, 0.35]);
        lines.line(vec3(x, y, z), vec3(x, y, z + 1.2), [0.35, 0.55, 1]);
    }
    return parts;
}
