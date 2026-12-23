// Cosmetic effects: tracers, muzzle flashes, sparks, dust and bullet marks. Uses its own seeded
// stream, never the gameplay streams, and never touches simulation state.

import { Rng } from '../core/rng.js';

export const SPRITE = Object.freeze({ soft: 0, streak: 1, flash: 2, decal: 3 });
const FLOATS = 12;
const MAX_PARTICLES = 600;
const MAX_DECALS = 96;

/** Per-instance data for the sprite pipeline: a.xyz + size, b.xyz + kind, rgba. */
export class SpriteList {
    constructor(capacity) {
        this.capacity = capacity;
        this.data = new Float32Array(capacity * FLOATS);
        this.count = 0;
    }
    clear() { this.count = 0; }
    push(a, size, b, kind, color, alpha) {
        if (this.count >= this.capacity) return;
        const d = this.data, o = this.count * FLOATS;
        d[o] = a.x; d[o + 1] = a.y; d[o + 2] = a.z; d[o + 3] = size;
        d[o + 4] = b.x; d[o + 5] = b.y; d[o + 6] = b.z; d[o + 7] = kind;
        d[o + 8] = color[0]; d[o + 9] = color[1]; d[o + 10] = color[2]; d[o + 11] = alpha;
        this.count++;
    }
}

const SURFACE_DUST = {
    concrete: [0.62, 0.6, 0.56], wood: [0.55, 0.42, 0.28], metal: [0.45, 0.45, 0.48], armor: [0.35, 0.36, 0.4],
};
const ORIGIN = { x: 0, y: 0, z: 0 };

export class Effects {
    constructor(seed = 7) {
        this.seed = seed;
        this.enabled = true;
        this.clear();
    }

    clear() {
        this.rng = new Rng(this.seed, 'fx');
        this.particles = [];
        this.decals = [];
        this.tracers = [];
        this.flashes = [];
    }

    tracer(from, to, color = [1, 0.84, 0.52]) {
        if (!this.enabled) return;
        const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
        const length = Math.hypot(dx, dy, dz);
        if (length < 0.6) return;
        // a head start, so the streak has length in the frame it first appears
        this.tracers.push({ from: { ...from }, dir: { x: dx / length, y: dy / length, z: dz / length }, length, age: 1 / 120, color });
        if (this.tracers.length > 32) this.tracers.shift();
    }

    /** `view` flashes are drawn with the first-person model. */
    muzzle(position, size, view = false) {
        if (!this.enabled) return;
        this.flashes.push({ position: { ...position }, size: size * this.rng.range(0.85, 1.2), age: 0, life: 0.05, view });
    }

    /** `mark: false` leaves no bullet mark (on things that move). */
    impact(point, normal, surface = 'concrete', { mark = true } = {}) {
        if (!this.enabled) return;
        if (mark && surface !== 'armor') {
            this.decals.push({ point: { ...point }, normal: { ...normal }, size: this.rng.range(0.035, 0.055), age: 0, life: 24 });
            if (this.decals.length > MAX_DECALS) this.decals.shift();
        }
        const metal = surface === 'metal' || surface === 'armor';
        const sparks = metal ? 9 : 4;
        for (let i = 0; i < sparks; i++) {
            const speed = this.rng.range(1.5, metal ? 5 : 3);
            this.particle(point, {
                x: (normal.x + this.rng.range(-0.8, 0.8)) * speed,
                y: (normal.y + this.rng.range(-0.5, 0.9)) * speed,
                z: (normal.z + this.rng.range(-0.8, 0.8)) * speed,
            }, {
                life: this.rng.range(0.08, 0.28), size: 0.016, grow: 0, gravity: 9, additive: true,
                color: surface === 'armor' ? [1, 0.55, 0.3] : [1, 0.8, 0.45], alpha: 1,
            });
        }
        const dust = SURFACE_DUST[surface] || SURFACE_DUST.concrete;
        for (let i = 0; i < 3; i++) {
            this.particle(point, {
                x: normal.x * this.rng.range(0.2, 0.7) + this.rng.range(-0.15, 0.15),
                y: normal.y * this.rng.range(0.2, 0.7) + this.rng.range(0, 0.25),
                z: normal.z * this.rng.range(0.2, 0.7) + this.rng.range(-0.15, 0.15),
            }, { life: this.rng.range(0.25, 0.55), size: 0.05, grow: 0.35, gravity: 0.2, additive: false, color: dust, alpha: 0.55 });
        }
    }

    /** A puff of dust where something heavy lands or is knocked along. */
    puff(point, surface = 'concrete', count = 8) {
        if (!this.enabled) return;
        const dust = SURFACE_DUST[surface] || SURFACE_DUST.concrete;
        for (let i = 0; i < count; i++) {
            const angle = this.rng.range(0, Math.PI * 2), speed = this.rng.range(0.4, 1.2);
            this.particle(point, { x: Math.cos(angle) * speed, y: this.rng.range(0.1, 0.5), z: Math.sin(angle) * speed },
                { life: this.rng.range(0.4, 0.8), size: 0.08, grow: 0.5, gravity: 0.3, additive: false, color: dust, alpha: 0.5 });
        }
    }

    particle(point, velocity, options) {
        this.particles.push({ x: point.x, y: point.y, z: point.z, vx: velocity.x, vy: velocity.y, vz: velocity.z, age: 0, ...options });
        if (this.particles.length > MAX_PARTICLES) this.particles.splice(0, this.particles.length - MAX_PARTICLES);
    }

    update(dt) {
        for (const p of this.particles) {
            p.age += dt;
            p.vy -= p.gravity * dt;
            const drag = Math.exp(-3 * dt);
            p.vx *= drag; p.vz *= drag;
            p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        }
        this.particles = this.particles.filter((p) => p.age < p.life);
        for (const t of this.tracers) t.age += dt;
        this.tracers = this.tracers.filter((t) => t.age * 320 < t.length + 5);
        for (const f of this.flashes) f.age += dt;
        this.flashes = this.flashes.filter((f) => f.age < f.life);
        for (const d of this.decals) d.age += dt;
        this.decals = this.decals.filter((d) => d.age < d.life);
    }

    /** Writes the sprite lists the renderer draws: world alpha, world additive and view additive. */
    write(alpha, additive, view) {
        alpha.clear(); additive.clear(); view.clear();
        for (const d of this.decals) {
            const fade = Math.min(1, (d.life - d.age) / 4);
            alpha.push(d.point, d.size, d.normal, SPRITE.decal, [0.05, 0.05, 0.06], 0.85 * fade);
        }
        for (const p of this.particles) {
            const t = p.age / p.life;
            const size = p.size + p.grow * p.age;
            if (p.additive) additive.push(p, size, ORIGIN, SPRITE.soft, p.color, p.alpha * (1 - t * t));
            else alpha.push(p, size, ORIGIN, SPRITE.soft, p.color, p.alpha * (1 - t));
        }
        for (const t of this.tracers) {
            const head = Math.min(t.length, t.age * 320);
            const tail = Math.max(0, head - 5);
            const a = { x: t.from.x + t.dir.x * tail, y: t.from.y + t.dir.y * tail, z: t.from.z + t.dir.z * tail };
            const b = { x: t.from.x + t.dir.x * head, y: t.from.y + t.dir.y * head, z: t.from.z + t.dir.z * head };
            if (head - tail > 0.05) additive.push(a, 0.012, b, SPRITE.streak, t.color, 0.9);
        }
        for (const f of this.flashes) {
            const k = 1 - f.age / f.life;
            const list = f.view ? view : additive;
            list.push(f.position, f.size, ORIGIN, SPRITE.flash, [1, 0.78, 0.42], 0.95 * k);
            list.push(f.position, f.size * 2.4, ORIGIN, SPRITE.soft, [1, 0.55, 0.2], 0.35 * k);
        }
    }
}
