// Walkable grid built from the collision world, with A* search and path smoothing. Browser-free.
// One walkable level per cell (the highest surface up to `maxHeight`): raised platforms that are
// reached by stairs or ramps work; bridges over walkable floor are not supported.

const SQRT2 = Math.SQRT2;

export class NavGrid {
    constructor(world, { cell = 0.5, radius = 0.34, height = 1.76, step = 0.45, maxHeight = 3.5 } = {}) {
        this.cell = cell;
        this.step = step;
        this.minX = world.minX;
        this.minZ = world.minZ;
        this.cols = Math.ceil((world.maxX - world.minX) / cell);
        this.rows = Math.ceil((world.maxZ - world.minZ) / cell);
        const n = this.cols * this.rows;
        this.heights = new Float64Array(n);
        this.walkable = new Uint8Array(n);
        for (let r = 0; r < this.rows; r++) {
            for (let c = 0; c < this.cols; c++) {
                const i = r * this.cols + c;
                const x = this.minX + (c + 0.5) * cell, z = this.minZ + (r + 0.5) * cell;
                const ground = world.groundAt(x, z, 0.05, maxHeight);
                if (!ground) continue;
                const y = ground.y;
                if (world.overlaps(x, z, radius, y, height, step).length) continue;
                if (world.ceilingAt(x, z, radius, y + step) < y + height) continue;
                this.heights[i] = y;
                this.walkable[i] = 1;
            }
        }
        this.links = this.buildLinks();
    }

    index(x, z) {
        const c = Math.floor((x - this.minX) / this.cell), r = Math.floor((z - this.minZ) / this.cell);
        if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
        return r * this.cols + c;
    }
    center(i) {
        const c = i % this.cols, r = Math.floor(i / this.cols);
        return { x: this.minX + (c + 0.5) * this.cell, y: this.heights[i], z: this.minZ + (r + 0.5) * this.cell };
    }

    connected(a, b) {
        return this.walkable[a] && this.walkable[b] && Math.abs(this.heights[a] - this.heights[b]) <= this.step;
    }

    buildLinks() {
        const links = [];
        const { cols, rows } = this;
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const i = r * cols + c;
                const out = [];
                if (this.walkable[i]) {
                    for (let dr = -1; dr <= 1; dr++) {
                        for (let dc = -1; dc <= 1; dc++) {
                            if (!dr && !dc) continue;
                            const nr = r + dr, nc = c + dc;
                            if (nr < 0 || nc < 0 || nr >= rows || nc >= cols) continue;
                            const j = nr * cols + nc;
                            if (!this.connected(i, j)) continue;
                            // no diagonal corner cutting
                            if (dr && dc && !(this.connected(i, r * cols + nc) && this.connected(i, nr * cols + c))) continue;
                            out.push(j, dr && dc ? SQRT2 : 1);
                        }
                    }
                }
                links.push(out);
            }
        }
        return links;
    }

    /**
     * Nearest walkable cell to a position, searching rings outwards. Given a height, only cells
     * within a step or two of it (not the top of a crate beside a corner).
     */
    nearest(x, z, maxRings = 8, y = null) {
        const start = this.index(
            Math.min(this.minX + this.cols * this.cell - 1e-6, Math.max(this.minX, x)),
            Math.min(this.minZ + this.rows * this.cell - 1e-6, Math.max(this.minZ, z)));
        const level = (i) => this.walkable[i] && (y === null || Math.abs(this.heights[i] - y) <= 0.7);
        if (start >= 0 && level(start)) return start;
        const c0 = start % this.cols, r0 = Math.floor(start / this.cols);
        for (let ring = 1; ring <= maxRings; ring++) {
            let best = -1, bestDist = Infinity;
            for (let r = r0 - ring; r <= r0 + ring; r++) {
                for (let c = c0 - ring; c <= c0 + ring; c++) {
                    if (r < 0 || c < 0 || r >= this.rows || c >= this.cols) continue;
                    if (Math.max(Math.abs(r - r0), Math.abs(c - c0)) !== ring) continue;
                    const i = r * this.cols + c;
                    if (!level(i)) continue;
                    const p = this.center(i);
                    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
                    if (d < bestDist) { bestDist = d; best = i; }
                }
            }
            if (best >= 0) return best;
        }
        return -1;
    }

    /**
     * True if the straight segment stays on walkable cells of one height. Used to drop waypoints:
     * across steps and ramps the grid's own route is kept, since a shortcut can clip a riser.
     */
    walkLine(a, b) {
        const dx = b.x - a.x, dz = b.z - a.z;
        const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (this.cell * 0.25)));
        let prev = this.index(a.x, a.z);
        for (let s = 1; s <= n; s++) {
            const i = this.index(a.x + dx * s / n, a.z + dz * s / n);
            if (i < 0 || !this.walkable[i]) return false;
            if (i !== prev && prev >= 0 && (!this.connected(prev, i) || Math.abs(this.heights[i] - this.heights[prev]) > 1e-6)) return false;
            prev = i;
        }
        return true;
    }

    /**
     * Smoothed list of waypoints from `from` to `to`, or null when unreachable. With `reach`, a
     * goal that cannot be reached gives the way to the reachable cell nearest it, and both ends
     * keep to their own height.
     */
    findPath(from, to, { reach = false } = {}) {
        const cellFor = (p) => {
            const at = reach && p.y !== undefined ? this.nearest(p.x, p.z, 8, p.y) : -1;
            return at >= 0 ? at : this.nearest(p.x, p.z);
        };
        const start = cellFor(from), goal = cellFor(to);
        if (start < 0 || goal < 0) return null;
        const n = this.walkable.length;
        const g = new Float64Array(n).fill(Infinity);
        const parent = new Int32Array(n).fill(-1);
        const closed = new Uint8Array(n);
        const gc = goal % this.cols, gr = Math.floor(goal / this.cols);
        const heuristic = (i) => {
            const dc = Math.abs((i % this.cols) - gc), dr = Math.abs(Math.floor(i / this.cols) - gr);
            return Math.max(dc, dr) + (SQRT2 - 1) * Math.min(dc, dr);
        };
        const heap = new MinHeap();
        g[start] = 0;
        heap.push(start, heuristic(start));
        let closest = start;
        while (heap.size) {
            const i = heap.pop();
            if (i === goal) break;
            if (closed[i]) continue;
            closed[i] = 1;
            if (heuristic(i) < heuristic(closest)) closest = i;
            const links = this.links[i];
            for (let k = 0; k < links.length; k += 2) {
                const j = links[k];
                const cost = g[i] + links[k + 1];
                if (cost < g[j]) { g[j] = cost; parent[j] = i; heap.push(j, cost + heuristic(j)); }
            }
        }
        if (g[goal] === Infinity && !reach) return null;
        const cells = [];
        for (let i = g[goal] === Infinity ? closest : goal; i !== -1; i = parent[i]) cells.push(this.center(i));
        cells.reverse();
        // string pulling: keep only the corners
        const path = [cells[0]];
        let anchor = 0;
        for (let i = 2; i < cells.length; i++) {
            if (!this.walkLine(cells[anchor], cells[i])) { path.push(cells[i - 1]); anchor = i - 1; }
        }
        if (cells.length > 1) path.push(cells[cells.length - 1]);
        return path;
    }
}

class MinHeap {
    constructor() { this.ids = []; this.keys = []; }
    get size() { return this.ids.length; }
    push(id, key) {
        let i = this.ids.length;
        this.ids.push(id); this.keys.push(key);
        while (i > 0) {
            const up = (i - 1) >> 1;
            if (this.keys[up] <= key) break;
            this.ids[i] = this.ids[up]; this.keys[i] = this.keys[up];
            i = up;
        }
        this.ids[i] = id; this.keys[i] = key;
    }
    pop() {
        const top = this.ids[0];
        const id = this.ids.pop(), key = this.keys.pop();
        const n = this.ids.length;
        if (n) {
            let i = 0;
            for (;;) {
                let child = i * 2 + 1;
                if (child >= n) break;
                if (child + 1 < n && this.keys[child + 1] < this.keys[child]) child++;
                if (this.keys[child] >= key) break;
                this.ids[i] = this.ids[child]; this.keys[i] = this.keys[child];
                i = child;
            }
            this.ids[i] = id; this.keys[i] = key;
        }
        return top;
    }
}
