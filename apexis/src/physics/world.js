// Static collision world with a uniform XZ grid as its broad phase. Browser-free.
// Shot and sight queries use these colliders only: cosmetic geometry can never block a bullet.

import {
    footprintBounds, footprintDistanceSq, topAtLocal, rayCollider, localX, localZ,
} from './shapes.js';

const EPS = 1e-6;

export class CollisionWorld {
    constructor(colliders, { cellSize = 4 } = {}) {
        this.colliders = colliders;
        this.cellSize = cellSize;
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        this.bounds = colliders.map((c, i) => {
            c.index = i;
            const b = footprintBounds(c);
            minX = Math.min(minX, b.minX); maxX = Math.max(maxX, b.maxX);
            minZ = Math.min(minZ, b.minZ); maxZ = Math.max(maxZ, b.maxZ);
            return b;
        });
        if (!colliders.length) { minX = minZ = 0; maxX = maxZ = 1; }
        this.minX = minX; this.minZ = minZ;
        this.cols = Math.max(1, Math.ceil((maxX - minX) / cellSize));
        this.rows = Math.max(1, Math.ceil((maxZ - minZ) / cellSize));
        this.maxX = minX + this.cols * cellSize;
        this.maxZ = minZ + this.rows * cellSize;
        this.cells = Array.from({ length: this.cols * this.rows }, () => []);
        for (let i = 0; i < colliders.length; i++) {
            const b = this.bounds[i];
            const c0 = this.col(b.minX), c1 = this.col(b.maxX);
            const r0 = this.row(b.minZ), r1 = this.row(b.maxZ);
            for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.cells[r * this.cols + c].push(i);
        }
        this.stamps = new Uint32Array(colliders.length);
        this.stamp = 0;
        this.scratch = [];
    }

    col(x) { return Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.minX) / this.cellSize))); }
    row(z) { return Math.min(this.rows - 1, Math.max(0, Math.floor((z - this.minZ) / this.cellSize))); }

    nextStamp() {
        if (++this.stamp === 0xffffffff) { this.stamps.fill(0); this.stamp = 1; }
        return this.stamp;
    }

    /** Colliders whose cells overlap the XZ rectangle, each once, in index order. */
    query(minX, minZ, maxX, maxZ, out = []) {
        out.length = 0;
        const stamp = this.nextStamp();
        const c0 = this.col(minX), c1 = this.col(maxX);
        const r0 = this.row(minZ), r1 = this.row(maxZ);
        for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
                const cell = this.cells[r * this.cols + c];
                for (let k = 0; k < cell.length; k++) {
                    const i = cell[k];
                    if (this.stamps[i] === stamp) continue;
                    this.stamps[i] = stamp;
                    const b = this.bounds[i];
                    if (b.maxX < minX || b.minX > maxX || b.maxZ < minZ || b.minZ > maxZ) continue;
                    out.push(this.colliders[i]);
                }
            }
        }
        out.sort((a, b) => a.index - b.index);
        return out;
    }

    /** First collider hit along a unit direction, or null: {t, nx, ny, nz, collider}. */
    raycast(origin, dir, maxT, filter) {
        const stamp = this.nextStamp();
        let best = null;
        const ox = origin.x, oy = origin.y, oz = origin.z;
        const dx = dir.x, dy = dir.y, dz = dir.z;

        // clip the ray to the grid's XZ extent (colliders never extend past it)
        let tEnter = 0, tExit = maxT;
        for (let axis = 0; axis < 2; axis++) {
            const o = axis === 0 ? ox : oz, d = axis === 0 ? dx : dz;
            const lo = axis === 0 ? this.minX : this.minZ, hi = axis === 0 ? this.maxX : this.maxZ;
            if (Math.abs(d) < 1e-12) { if (o < lo - EPS || o > hi + EPS) return null; continue; }
            let a = (lo - o) / d, b = (hi - o) / d;
            if (a > b) { const t = a; a = b; b = t; }
            tEnter = Math.max(tEnter, a); tExit = Math.min(tExit, b);
        }
        if (tEnter > tExit) return null;

        const sx = ox + dx * tEnter, sz = oz + dz * tEnter;
        let c = this.col(sx), r = this.row(sz);
        const stepC = dx > 0 ? 1 : -1, stepR = dz > 0 ? 1 : -1;
        const cs = this.cellSize;
        let tMaxX = Math.abs(dx) < 1e-12 ? Infinity : ((this.minX + (c + (dx > 0 ? 1 : 0)) * cs) - ox) / dx;
        let tMaxZ = Math.abs(dz) < 1e-12 ? Infinity : ((this.minZ + (r + (dz > 0 ? 1 : 0)) * cs) - oz) / dz;
        const tDeltaX = Math.abs(dx) < 1e-12 ? Infinity : cs / Math.abs(dx);
        const tDeltaZ = Math.abs(dz) < 1e-12 ? Infinity : cs / Math.abs(dz);

        for (;;) {
            const cell = this.cells[r * this.cols + c];
            for (let k = 0; k < cell.length; k++) {
                const i = cell[k];
                if (this.stamps[i] === stamp) continue;
                this.stamps[i] = stamp;
                const col = this.colliders[i];
                if (filter && !filter(col)) continue;
                const hit = rayCollider(col, ox, oy, oz, dx, dy, dz, best ? best.t : maxT);
                if (hit && (!best || hit.t < best.t)) { hit.collider = col; best = hit; }
            }
            const next = Math.min(tMaxX, tMaxZ);
            // a hit inside the cells walked so far cannot be beaten by a later cell
            if (best && best.t <= next + EPS) break;
            if (next > tExit + EPS) break;
            if (tMaxX < tMaxZ) { c += stepC; tMaxX += tDeltaX; }
            else { r += stepR; tMaxZ += tDeltaZ; }
            if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) break;
        }
        return best;
    }

    /** Reference implementation without the grid (tests compare against it). */
    raycastBrute(origin, dir, maxT, filter) {
        let best = null;
        for (const col of this.colliders) {
            if (filter && !filter(col)) continue;
            const hit = rayCollider(col, origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, best ? best.t : maxT);
            if (hit && (!best || hit.t < best.t)) { hit.collider = col; best = hit; }
        }
        return best;
    }

    /** True when nothing solid lies between a and b. */
    lineOfSight(a, b) {
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const len = Math.hypot(dx, dy, dz);
        if (len < 1e-6) return true;
        return this.raycast(a, { x: dx / len, y: dy / len, z: dz / len }, len - 1e-4) === null;
    }

    /** Highest walkable surface at or below `maxY` under a circle of `radius`: {y, collider}. */
    groundAt(x, z, radius, maxY) {
        const near = this.query(x - radius, z - radius, x + radius, z + radius, this.scratch);
        const p = { x: 0, z: 0 };
        let best = null;
        for (const c of near) {
            if (c.minY > maxY) continue;
            if (footprintDistanceSq(c, x, z, p) >= radius * radius - EPS) continue;
            const y = topAtLocal(c, p.x, p.z);
            if (y <= maxY + EPS && (!best || y > best.y)) best = { y, collider: c };
        }
        return best;
    }

    /** Lowest underside at or above `fromY` over a circle of `radius` (Infinity if open). */
    ceilingAt(x, z, radius, fromY) {
        const near = this.query(x - radius, z - radius, x + radius, z + radius, this.scratch);
        let best = Infinity;
        for (const c of near) {
            if (c.minY < fromY - EPS || c.minY >= best) continue;
            if (footprintDistanceSq(c, x, z) >= radius * radius - EPS) continue;
            best = c.minY;
        }
        return best;
    }

    /**
     * Does collider `c` block a standing circle there? Not if it can be stepped onto (its top
     * at the contact is within `step` of the feet) or passed under (its underside clears the head).
     */
    blocksAt(c, lx, lz, feetY, height, step) {
        return c.minY < feetY + height - EPS && topAtLocal(c, lx, lz) > feetY + step + EPS;
    }

    /**
     * Sweeps a circle from (x, z) by (dx, dz) against blocking colliders.
     * Returns the earliest {t in [0,1], nx, nz, collider}, or null.
     */
    sweepCircle(x, z, dx, dz, radius, feetY, height, step) {
        const near = this.query(
            Math.min(x, x + dx) - radius, Math.min(z, z + dz) - radius,
            Math.max(x, x + dx) + radius, Math.max(z, z + dz) + radius, this.scratch);
        let best = null;
        for (const c of near) {
            const hit = sweepCircleRect(c, x, z, dx, dz, radius);
            if (!hit || (best && hit.t >= best.t)) continue;
            if (!this.blocksAt(c, hit.px, hit.pz, feetY, height, step)) continue;
            hit.collider = c;
            best = hit;
        }
        return best;
    }

    /** Blocking colliders overlapping a standing circle, with push-out vectors. */
    overlaps(x, z, radius, feetY, height, step) {
        const near = this.query(x - radius, z - radius, x + radius, z + radius, this.scratch);
        const found = [];
        const p = { x: 0, z: 0 };
        for (const c of near) {
            const distSq = footprintDistanceSq(c, x, z, p);
            if (distSq >= radius * radius - 1e-5) continue;
            if (!this.blocksAt(c, p.x, p.z, feetY, height, step)) continue;
            let nx, nz, depth;
            const lx = localX(c, x, z), lz = localZ(c, x, z);
            if (distSq > 1e-10) {
                const d = Math.sqrt(distSq);
                nx = (lx - p.x) / d; nz = (lz - p.z) / d; depth = radius - d;
            } else {
                // centre inside the footprint: leave through the nearest face
                const exits = [
                    [c.hx - lx, 1, 0], [c.hx + lx, -1, 0],
                    [c.hz - lz, 0, 1], [c.hz + lz, 0, -1],
                ].sort((a, b) => a[0] - b[0]);
                depth = exits[0][0] + radius; nx = exits[0][1]; nz = exits[0][2];
            }
            found.push({ collider: c, depth, nx: nx * c.cos + nz * c.sin, nz: -nx * c.sin + nz * c.cos });
        }
        return found;
    }
}

/**
 * Circle of `radius` moving by (dx, dz) against a rotated rectangle: the Minkowski sum is two
 * expanded rectangles and four corner circles. Returns {t, nx, nz, px, pz} (contact normal in
 * world space, contact point in the collider's local space) or null.
 */
export function sweepCircleRect(c, x, z, dx, dz, radius) {
    const ox = localX(c, x, z), oz = localZ(c, x, z);
    const vx = dx * c.cos - dz * c.sin, vz = dx * c.sin + dz * c.cos;
    const { hx, hz } = c;

    // Already overlapping: only a move deeper into the shape counts.
    const cx0 = Math.min(hx, Math.max(-hx, ox)), cz0 = Math.min(hz, Math.max(-hz, oz));
    const d0 = Math.hypot(ox - cx0, oz - cz0);
    if (d0 < radius - 1e-6) {
        let nx, nz;
        if (d0 > 1e-6) { nx = (ox - cx0) / d0; nz = (oz - cz0) / d0; }
        else {
            const ex = hx - Math.abs(ox), ez = hz - Math.abs(oz);
            if (ex < ez) { nx = Math.sign(ox) || 1; nz = 0; } else { nx = 0; nz = Math.sign(oz) || 1; }
        }
        if (vx * nx + vz * nz >= 0) return null;
        return { t: 0, nx: nx * c.cos + nz * c.sin, nz: -nx * c.sin + nz * c.cos, px: cx0, pz: cz0 };
    }

    let best = Infinity;
    const consider = (t) => { if (t >= -1e-9 && t <= 1 && t < best) best = Math.max(0, t); };

    // expanded rectangles: [hx + r] x [hz] and [hx] x [hz + r]
    for (const [ex, ez] of [[hx + radius, hz], [hx, hz + radius]]) {
        let t0 = -Infinity, t1 = Infinity, ok = true;
        for (const [o, v, e] of [[ox, vx, ex], [oz, vz, ez]]) {
            if (Math.abs(v) < 1e-12) { if (Math.abs(o) >= e - 1e-9) ok = false; continue; }
            let a = (-e - o) / v, b = (e - o) / v;
            if (a > b) { const tmp = a; a = b; b = tmp; }
            t0 = Math.max(t0, a); t1 = Math.min(t1, b);
        }
        if (ok && t0 <= t1 && t1 > 0) consider(t0);
    }
    // corner circles
    const a = vx * vx + vz * vz;
    if (a > 1e-12) {
        for (const sx of [-hx, hx]) {
            for (const sz of [-hz, hz]) {
                const px = ox - sx, pz = oz - sz;
                const b = px * vx + pz * vz;
                const cc = px * px + pz * pz - radius * radius;
                const disc = b * b - a * cc;
                if (disc < 0 || b >= 0) continue;
                consider((-b - Math.sqrt(disc)) / a);
            }
        }
    }
    if (best === Infinity) return null;

    const qx = ox + vx * best, qz = oz + vz * best;
    const px = Math.min(hx, Math.max(-hx, qx)), pz = Math.min(hz, Math.max(-hz, qz));
    let nx = qx - px, nz = qz - pz;
    const len = Math.hypot(nx, nz);
    if (len < 1e-9) return null;
    nx /= len; nz /= len;
    if (vx * nx + vz * nz >= -1e-12) return null; // grazing or leaving
    return { t: best, nx: nx * c.cos + nz * c.sin, nz: -nx * c.sin + nz * c.cos, px, pz };
}
