// A batch of coloured line segments for debug drawing: position and colour per vertex.

import { quatRotate, vec3 } from '../core/math.js';

export class LineList {
    constructor(maxLines = 6000) {
        this.data = new Float32Array(maxLines * 12);
        this.vertices = 0;
    }
    clear() { this.vertices = 0; }

    line(a, b, color) {
        if (this.vertices * 6 + 12 > this.data.length) return;
        this.data.set([a.x, a.y, a.z, color[0], color[1], color[2], b.x, b.y, b.z, color[0], color[1], color[2]], this.vertices * 6);
        this.vertices += 2;
    }

    cross(p, size, color) {
        this.line({ x: p.x - size, y: p.y, z: p.z }, { x: p.x + size, y: p.y, z: p.z }, color);
        this.line({ x: p.x, y: p.y - size, z: p.z }, { x: p.x, y: p.y + size, z: p.z }, color);
        this.line({ x: p.x, y: p.y, z: p.z - size }, { x: p.x, y: p.y, z: p.z + size }, color);
    }

    box(center, half, q, color) {
        const corners = [];
        for (let i = 0; i < 8; i++) {
            const local = vec3(i & 1 ? half.x : -half.x, i & 2 ? half.y : -half.y, i & 4 ? half.z : -half.z);
            const r = q ? quatRotate(vec3(), q, local) : local;
            corners.push(vec3(center.x + r.x, center.y + r.y, center.z + r.z));
        }
        for (let i = 0; i < 8; i++) {
            for (const bit of [1, 2, 4]) if (!(i & bit)) this.line(corners[i], corners[i | bit], color);
        }
    }

    circle(c, r, axis, color, segments = 16) {
        let previous = null;
        for (let i = 0; i <= segments; i++) {
            const t = (i / segments) * Math.PI * 2, a = Math.cos(t) * r, b = Math.sin(t) * r;
            const p = axis === 0 ? vec3(c.x, c.y + a, c.z + b) : axis === 1 ? vec3(c.x + a, c.y, c.z + b) : vec3(c.x + a, c.y + b, c.z);
            if (previous) this.line(previous, p, color);
            previous = p;
        }
    }

    sphere(c, r, color) {
        for (let axis = 0; axis < 3; axis++) this.circle(c, r, axis, color);
    }

    capsule(a, b, r, color) {
        this.circle(a, r, 1, color);
        this.circle(b, r, 1, color);
        for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
            this.line({ x: a.x + dx, y: a.y, z: a.z + dz }, { x: b.x + dx, y: b.y, z: b.z + dz }, color);
        }
        this.sphere(a, r, color);
        this.sphere(b, r, color);
    }

    /** A posed part as produced by framework/humanoid.js. */
    part(part, color) {
        if (part.shape === 'sphere') this.sphere(part.c, part.r, color);
        else if (part.shape === 'capsule') this.capsule(part.a, part.b, part.r, color);
        else this.box(part.c, part.half, part.q, color);
    }
}
