// Static collision shapes and ray tests. Browser-free.
//
// A collider is a box or a ramp (wedge) rotated about +Y only:
//   { kind: 'box' | 'ramp', cx, cz, hx, hz, minY, maxY, cos, sin, id, material, solid }
// A ramp rises along its local +Z, from minY at local z = -hz to maxY at local z = +hz.

import { EPSILON } from '../core/math.js';

export function makeCollider({ kind = 'box', id = '', position, size, yaw = 0, material = 'concrete', tags = [] }) {
    const [x, y, z] = position;
    const [sx, sy, sz] = size;
    return {
        kind, id, material, tags,
        cx: x, cz: z, hx: sx / 2, hz: sz / 2,
        minY: y - sy / 2, maxY: y + sy / 2,
        yaw, cos: Math.cos(yaw), sin: Math.sin(yaw),
    };
}

// local = rotate by -yaw about the collider's centre
export function localX(c, x, z) { return (x - c.cx) * c.cos - (z - c.cz) * c.sin; }
export function localZ(c, x, z) { return (x - c.cx) * c.sin + (z - c.cz) * c.cos; }
export function worldFromLocalX(c, lx, lz) { return c.cx + lx * c.cos + lz * c.sin; }
export function worldFromLocalZ(c, lx, lz) { return c.cz - lx * c.sin + lz * c.cos; }

/** World-space XZ bounds of a rotated footprint. */
export function footprintBounds(c) {
    const ex = Math.abs(c.cos) * c.hx + Math.abs(c.sin) * c.hz;
    const ez = Math.abs(c.sin) * c.hx + Math.abs(c.cos) * c.hz;
    return { minX: c.cx - ex, maxX: c.cx + ex, minZ: c.cz - ez, maxZ: c.cz + ez };
}

/** Height of the walkable surface over local point (lx, lz), clamped to the footprint. */
export function topAtLocal(c, lx, lz) {
    if (c.kind !== 'ramp') return c.maxY;
    const t = Math.min(1, Math.max(0, (lz + c.hz) / (2 * c.hz)));
    return c.minY + (c.maxY - c.minY) * t;
}

/**
 * Closest footprint point to (x, z): returns the squared distance, and writes the local
 * point into `out` when given.
 */
export function footprintDistanceSq(c, x, z, out) {
    const lx = localX(c, x, z), lz = localZ(c, x, z);
    const px = Math.min(c.hx, Math.max(-c.hx, lx));
    const pz = Math.min(c.hz, Math.max(-c.hz, lz));
    if (out) { out.x = px; out.z = pz; }
    return (lx - px) * (lx - px) + (lz - pz) * (lz - pz);
}

// ---------------------------------------------------------------- ray tests
// Rays are origin (o) + t * dir (d) with unit d. Hits write t and a unit normal.

/** Ray vs collider. Returns {t, nx, ny, nz} or null. A ray starting inside hits at t = 0. */
export function rayCollider(c, ox, oy, oz, dx, dy, dz, maxT) {
    const lox = localX(c, ox, oz), loz = localZ(c, ox, oz);
    const ldx = dx * c.cos - dz * c.sin, ldz = dx * c.sin + dz * c.cos;

    let t0 = 0, t1 = maxT;
    let nx = 0, ny = 0, nz = 0;

    // slabs: x, y, z
    for (let axis = 0; axis < 3; axis++) {
        const o = axis === 0 ? lox : axis === 1 ? oy : loz;
        const d = axis === 0 ? ldx : axis === 1 ? dy : ldz;
        const lo = axis === 0 ? -c.hx : axis === 1 ? c.minY : -c.hz;
        const hi = axis === 0 ? c.hx : axis === 1 ? c.maxY : c.hz;
        if (Math.abs(d) < EPSILON) {
            if (o < lo || o > hi) return null;
            continue;
        }
        let near = (lo - o) / d, far = (hi - o) / d;
        let sign = -1;
        if (near > far) { const tmp = near; near = far; far = tmp; sign = 1; }
        if (near > t0) {
            t0 = near;
            nx = axis === 0 ? sign : 0; ny = axis === 1 ? sign : 0; nz = axis === 2 ? sign : 0;
        }
        if (far < t1) t1 = far;
        if (t0 > t1) return null;
    }

    if (c.kind === 'ramp') {
        // keep the part under the slope: f(p) = y - slope * z - mid <= 0
        const slope = (c.maxY - c.minY) / (2 * c.hz);
        const mid = c.minY + slope * c.hz;
        const f0 = oy - slope * loz - mid;
        const fd = dy - slope * ldz;
        if (Math.abs(fd) < EPSILON) {
            if (f0 > 0) return null;
        } else {
            const cross = -f0 / fd;
            if (fd < 0) { // entering the half-space
                if (cross > t0) {
                    t0 = cross;
                    const len = Math.hypot(1, slope);
                    nx = 0; ny = 1 / len; nz = -slope / len;
                }
            } else if (cross < t1) t1 = cross;
            if (t0 > t1) return null;
        }
    }

    // back to world space
    return { t: t0, nx: nx * c.cos + nz * c.sin, ny, nz: -nx * c.sin + nz * c.cos };
}

/** Ray vs sphere: entry distance, 0 if the origin is inside, -1 for a miss. */
export function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r, maxT) {
    const px = ox - cx, py = oy - cy, pz = oz - cz;
    const b = px * dx + py * dy + pz * dz;
    const c = px * px + py * py + pz * pz - r * r;
    if (c <= 0) return 0;
    if (b > 0) return -1;
    const disc = b * b - c;
    if (disc < 0) return -1;
    const t = -b - Math.sqrt(disc);
    return t >= 0 && t <= maxT ? t : -1;
}

/** Ray vs capsule (segment a-b, radius r). Entry distance, 0 if inside, -1 for a miss. */
export function rayCapsule(ox, oy, oz, dx, dy, dz, a, b, r, maxT) {
    const bax = b.x - a.x, bay = b.y - a.y, baz = b.z - a.z;
    const oax = ox - a.x, oay = oy - a.y, oaz = oz - a.z;
    const baba = bax * bax + bay * bay + baz * baz;
    if (baba < EPSILON) return raySphere(ox, oy, oz, dx, dy, dz, a.x, a.y, a.z, r, maxT);
    // inside test
    const h = Math.min(1, Math.max(0, (oax * bax + oay * bay + oaz * baz) / baba));
    const ix = oax - bax * h, iy = oay - bay * h, iz = oaz - baz * h;
    if (ix * ix + iy * iy + iz * iz <= r * r) return 0;

    const bard = bax * dx + bay * dy + baz * dz;
    const baoa = bax * oax + bay * oay + baz * oaz;
    const rdoa = dx * oax + dy * oay + dz * oaz;
    const oaoa = oax * oax + oay * oay + oaz * oaz;
    const qa = baba - bard * bard;
    const qb = baba * rdoa - baoa * bard;
    const qc = baba * oaoa - baoa * baoa - r * r * baba;
    let best = Infinity;
    if (qa > EPSILON) {
        const disc = qb * qb - qa * qc;
        if (disc >= 0) {
            const t = (-qb - Math.sqrt(disc)) / qa;
            const y = baoa + t * bard;
            if (t >= 0 && y > 0 && y < baba) best = t; // cylindrical body
        }
    }
    const ta = raySphere(ox, oy, oz, dx, dy, dz, a.x, a.y, a.z, r, maxT);
    if (ta >= 0 && ta < best) best = ta;
    const tb = raySphere(ox, oy, oz, dx, dy, dz, b.x, b.y, b.z, r, maxT);
    if (tb >= 0 && tb < best) best = tb;
    return best <= maxT ? best : -1;
}

/** Ray vs box with half extents `h` rotated by quaternion q. Returns {t, nx, ny, nz} or null. */
export function rayOrientedBox(ox, oy, oz, dx, dy, dz, center, h, q, maxT) {
    // box axes in world space
    const x = q.x, y = q.y, z = q.z, w = q.w;
    const axes = [
        [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)],
        [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)],
        [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)],
    ];
    const half = [h.x, h.y, h.z];
    const px = center.x - ox, py = center.y - oy, pz = center.z - oz;
    let t0 = 0, t1 = maxT, nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < 3; i++) {
        const [ax, ay, az] = axes[i];
        const e = ax * px + ay * py + az * pz;
        const f = ax * dx + ay * dy + az * dz;
        if (Math.abs(f) < EPSILON) {
            if (Math.abs(e) > half[i]) return null;
            continue;
        }
        let near = (e - half[i]) / f, far = (e + half[i]) / f;
        if (near > far) { const tmp = near; near = far; far = tmp; }
        if (near > t0) {
            t0 = near;
            const s = f > 0 ? -1 : 1; // the face turned toward the ray
            nx = ax * s; ny = ay * s; nz = az * s;
        }
        if (far < t1) t1 = far;
        if (t0 > t1) return null;
    }
    return { t: t0, nx, ny, nz };
}

/**
 * Closest approach between a ray and segment a-b: {distance, t (along the ray)}.
 * Used to explain near misses.
 */
export function closestRaySegment(ox, oy, oz, dx, dy, dz, a, b) {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
    const wx = ox - a.x, wy = oy - a.y, wz = oz - a.z;
    const bb = dx * ux + dy * uy + dz * uz;
    const cc = ux * ux + uy * uy + uz * uz;
    const dd = dx * wx + dy * wy + dz * wz;
    const ee = ux * wx + uy * wy + uz * wz;
    const denom = cc - bb * bb;
    let s, t;
    if (cc < EPSILON) s = 0;
    else if (denom < EPSILON) s = Math.min(1, Math.max(0, ee / cc));
    else s = Math.min(1, Math.max(0, (ee - bb * dd) / denom));
    t = Math.max(0, bb * s - dd);
    if (cc >= EPSILON) s = Math.min(1, Math.max(0, (ee + bb * t) / cc));
    const px = ox + dx * t - (a.x + ux * s);
    const py = oy + dy * t - (a.y + uy * s);
    const pz = oz + dz * t - (a.z + uz * s);
    return { distance: Math.hypot(px, py, pz), t };
}
