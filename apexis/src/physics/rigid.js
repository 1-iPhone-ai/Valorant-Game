// Simple dynamic props on the static world: upright cylinders (drums) that slide, fall, bounce off
// walls and each other, are knocked by shots and shoved by walking characters. They do not rotate
// or stack: enough for cover that moves. Browser-free and deterministic.
//
// Positions are the centre of a body's base (metres), velocities metres per second.

import { clamp } from '../core/math.js';

/** A steel drum: a crouched head (1.05 m) shows just over it. */
export const DRUM = Object.freeze({ radius: 0.36, height: 0.92 });

const GRAVITY = 18;          // as characters fall (physics/character.js)
const STEP = 0.05;           // a ledge this low is slid over
const SLEEP_SPEED = 0.05;
const SLEEP_AFTER = 0.5;     // seconds at rest before a body is left alone
const SUPPORT = 0.05;        // a body stands while ground is this close under its centre
const EASE = 0.05;           // metres a tick a falling body is moved clear of the ledge it leaves
const HUSH = 0.3;            // a body knocking again within this long makes no new sound
const FALL_LIMIT = -20;      // below this a body has left the world and returns to its start

export function makeBody({ id, x, y, z, radius = DRUM.radius, height = DRUM.height, mass = 30, restitution = 0.3, friction = 7 }) {
    return {
        id, x, y, z, vx: 0, vy: 0, vz: 0, radius, height, mass, restitution, friction,
        home: { x, y, z }, grounded: true, still: 0, asleep: true,
        hush: 0, // seconds until it can be heard knocking again
        tag: null, // who last moved it, for the game to read
    };
}

export class BodySet {
    constructor(world, bodies = []) {
        this.world = world;
        this.bodies = bodies;
        this.events = [];
    }

    wake(body) {
        body.asleep = false;
        body.still = 0;
    }

    /** An instant change of momentum (kg m/s), as from a bullet. */
    impulse(body, ix, iy, iz, tag = null) {
        body.tag = tag;
        body.vx += ix / body.mass;
        body.vy += iy / body.mass;
        body.vz += iz / body.mass;
        this.wake(body);
    }

    /** A hard knock. One that goes on knocking (leant on, or wedged) is heard once. */
    knock(body, speed) {
        if (body.hush <= 0) this.events.push({ type: 'thud', body, speed });
        body.hush = HUSH;
    }

    /**
     * One tick. `pushers` are walking characters {x, y, z, radius, height, vx, vz}: they are not
     * slowed, but their pushOut() afterwards keeps them out of bodies that cannot give way.
     * Returns events {type: 'thud', body, speed} for hard knocks.
     */
    step(dt, pushers = []) {
        this.events = [];
        for (const b of this.bodies) b.hush = Math.max(0, b.hush - dt);
        for (const b of this.bodies) if (!b.asleep) this.integrate(b, dt);
        for (const p of pushers) this.shove(p);
        this.separate();
        for (const b of this.bodies) {
            if (b.asleep) continue;
            const resting = b.grounded && Math.hypot(b.vx, b.vz) < SLEEP_SPEED && Math.abs(b.vy) < SLEEP_SPEED;
            b.still = resting ? b.still + dt : 0;
            if (b.still >= SLEEP_AFTER) { b.asleep = true; b.vx = b.vy = b.vz = 0; }
        }
        return this.events;
    }

    integrate(b, dt) {
        let dx = b.vx * dt, dz = b.vz * dt;
        for (let i = 0; i < 3 && Math.abs(dx) + Math.abs(dz) > 1e-7; i++) {
            const hit = this.world.sweepCircle(b.x, b.z, dx, dz, b.radius, b.y, b.height, STEP);
            if (!hit) { b.x += dx; b.z += dz; break; }
            const t = Math.max(0, hit.t - 1e-3);
            b.x += dx * t;
            b.z += dz * t;
            const into = b.vx * hit.nx + b.vz * hit.nz;
            if (into < 0) {
                b.vx -= (1 + b.restitution) * into * hit.nx;
                b.vz -= (1 + b.restitution) * into * hit.nz;
                if (into < -1.5) this.knock(b, -into);
            }
            dx = b.vx * dt * (1 - t);
            dz = b.vz * dt * (1 - t);
        }
        this.settle(b);

        b.vy -= GRAVITY * dt;
        let ground = this.world.groundAt(b.x, b.z, SUPPORT, b.y + STEP);
        // no room to drop into (a gap narrower than itself): it stays resting across the ledge
        if (ground && ground.y < b.y - STEP && !this.fits(b, ground.y)) {
            ground = this.world.groundAt(b.x, b.z, b.radius, b.y + STEP);
        }
        const floor = ground ? ground.y : -Infinity;
        const next = b.y + b.vy * dt;
        if (next <= floor) {
            if (b.vy < -3) this.knock(b, -b.vy);
            b.y = floor;
            b.vy = b.vy < -2 ? -b.vy * b.restitution : 0;
            b.grounded = true;
        } else {
            b.y = next;
            b.grounded = false;
        }
        if (b.y < FALL_LIMIT) {
            Object.assign(b, b.home);
            b.vx = b.vy = b.vz = 0;
        }
        if (b.grounded) {
            const speed = Math.hypot(b.vx, b.vz);
            const keep = speed > 0 ? Math.max(0, speed - b.friction * dt) / speed : 0;
            b.vx *= keep;
            b.vz *= keep;
        }
    }

    /**
     * Pushes a body out of static geometry it overlaps, deepest first. A falling one is eased out
     * a little each tick, so leaving a ledge does not snap it sideways.
     */
    settle(b, passes = 4) {
        for (let i = 0; i < passes; i++) {
            const found = this.world.overlaps(b.x, b.z, b.radius, b.y, b.height, STEP);
            if (!found.length) return;
            const worst = found.reduce((a, o) => (o.depth > a.depth ? o : a));
            const move = b.grounded ? worst.depth + 1e-4 : Math.min(worst.depth + 1e-4, EASE);
            b.x += worst.nx * move;
            b.z += worst.nz * move;
            if (!b.grounded) return;
        }
    }

    /** Whether the body has room at height y, here or pushed just clear of what it overlaps. */
    fits(b, y) {
        const probe = { x: b.x, y, z: b.z, radius: b.radius, height: b.height, grounded: true };
        // between two faces the pushes alternate and close in slowly, so give them room to
        this.settle(probe, 24);
        return !this.world.overlaps(probe.x, probe.z, b.radius, y, b.height, STEP).length;
    }

    shove(p) {
        for (const b of this.bodies) {
            const contact = touch(p, b);
            if (!contact) continue;
            const { nx, nz, depth } = contact;
            const x = b.x, z = b.z;
            // one already inside something (wedged) is pushed freely, so it can be worked loose
            if (this.world.overlaps(b.x, b.z, b.radius, b.y, b.height, STEP).length) {
                b.x += nx * depth;
                b.z += nz * depth;
            } else slideCircle(this.world, b, nx * depth, nz * depth, STEP);
            this.settle(b);
            // the body leaves at least as fast as the character walks into it, as far as it can
            // go at all: a pinned one takes no speed from whoever leans on it
            const given = clamp(((b.x - x) * nx + (b.z - z) * nz) / depth, 0, 1);
            const closing = ((p.vx || 0) * nx + (p.vz || 0) * nz) * given;
            const own = b.vx * nx + b.vz * nz;
            if (closing > own) {
                b.vx += (closing - own) * nx;
                b.vz += (closing - own) * nz;
            }
            if (p.tag && given > 0.1) b.tag = p.tag;
            this.wake(b);
        }
    }

    separate() {
        const list = this.bodies;
        for (let i = 0; i < list.length; i++) {
            for (let j = i + 1; j < list.length; j++) {
                const a = list[i], b = list[j];
                if (a.asleep && b.asleep) continue;
                const contact = touch(a, b);
                if (!contact) continue;
                const { nx, nz, depth } = contact;
                const total = a.mass + b.mass;
                slideCircle(this.world, a, -nx * depth * (b.mass / total), -nz * depth * (b.mass / total), STEP);
                slideCircle(this.world, b, nx * depth * (a.mass / total), nz * depth * (a.mass / total), STEP);
                // whatever one could not give way, the other does
                for (const [still, moving] of [[a, b], [b, a]]) {
                    const rest = touch(still, moving);
                    if (rest) slideCircle(this.world, moving, rest.nx * rest.depth, rest.nz * rest.depth, STEP);
                }
                this.settle(a);
                this.settle(b);
                const approach = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
                if (approach < 0) {
                    // the one knocked into was set moving by whoever moved the other
                    const mover = Math.hypot(a.vx, a.vz) >= Math.hypot(b.vx, b.vz) ? a : b;
                    const knocked = mover === a ? b : a;
                    knocked.tag = mover.tag;
                    const j2 = -(1 + Math.min(a.restitution, b.restitution)) * approach / (1 / a.mass + 1 / b.mass);
                    a.vx -= j2 * nx / a.mass;
                    a.vz -= j2 * nz / a.mass;
                    b.vx += j2 * nx / b.mass;
                    b.vz += j2 * nz / b.mass;
                    if (approach < -1.5) this.knock(knocked, -approach);
                }
                this.wake(a);
                this.wake(b);
            }
        }
    }

    /** Where a character overlapping bodies has to go: the sum of the pushes out, or null. */
    pushOut(p) {
        let x = 0, z = 0;
        const touching = [];
        for (const b of this.bodies) {
            const contact = touch(b, p);
            if (contact) { x += contact.nx * contact.depth; z += contact.nz * contact.depth; touching.push(b); }
        }
        if (!x && !z) return null;
        const depth = Math.hypot(x, z);
        // how fast the bodies are already giving way: a walker may keep up with that
        const giving = Math.max(0, ...touching.map((b) => -(b.vx * x + b.vz * z) / depth));
        return { x, z, giving };
    }

    /** First body a ray hits, as the upright cylinder it is drawn as: {t, nx, ny, nz, body} or null. */
    raycast(origin, dir, maxT) {
        let best = null;
        for (const b of this.bodies) {
            const hit = rayUpright(origin, dir, b, best ? best.t : maxT);
            if (hit) best = { ...hit, body: b };
        }
        return best;
    }

    /** Numbers that must match for two runs to have moved the props alike. */
    state() {
        return this.bodies.flatMap((b) => [b.x, b.y, b.z, b.vx, b.vy, b.vz, b.asleep ? 1 : 0, b.hush]);
    }
}

/**
 * Moves a standing circle {x, y, z, radius, height} by (dx, dz) as far as the static world lets
 * it, sliding along what it meets: a push never carries anything into a wall or a narrower gap.
 */
export function slideCircle(world, c, dx, dz, step) {
    for (let i = 0; i < 3 && Math.abs(dx) + Math.abs(dz) > 1e-7; i++) {
        const hit = world.sweepCircle(c.x, c.z, dx, dz, c.radius, c.y, c.height, step);
        if (!hit) { c.x += dx; c.z += dz; return; }
        const t = Math.max(0, hit.t - 1e-3);
        c.x += dx * t;
        c.z += dz * t;
        const rx = dx * (1 - t), rz = dz * (1 - t);
        const into = rx * hit.nx + rz * hit.nz;
        dx = rx - into * hit.nx;
        dz = rz - into * hit.nz;
    }
}

/** Ray against a body's side and caps: {t, nx, ny, nz} within maxT, or null. */
function rayUpright(o, d, b, maxT) {
    const ox = o.x - b.x, oz = o.z - b.z, r = b.radius;
    if (ox * ox + oz * oz <= r * r && o.y >= b.y && o.y <= b.y + b.height) return { t: 0, nx: -d.x, ny: -d.y, nz: -d.z };
    let best = null;
    const a = d.x * d.x + d.z * d.z;
    const half = ox * d.x + oz * d.z;
    const inside = half * half - a * (ox * ox + oz * oz - r * r);
    if (a > 1e-12 && inside >= 0) {
        const t = (-half - Math.sqrt(inside)) / a;
        const y = o.y + d.y * t;
        if (t >= 0 && t <= maxT && y >= b.y && y <= b.y + b.height) best = { t, nx: (ox + d.x * t) / r, ny: 0, nz: (oz + d.z * t) / r };
    }
    if (Math.abs(d.y) > 1e-9) {
        for (const [cap, ny] of [[b.y, -1], [b.y + b.height, 1]]) {
            const t = (cap - o.y) / d.y;
            if (t < 0 || t > maxT || (best && t >= best.t)) continue;
            const x = ox + d.x * t, z = oz + d.z * t;
            if (x * x + z * z <= r * r) best = { t, nx: 0, ny, nz: 0 };
        }
    }
    return best;
}

/** The static world with the props standing in it, for sight and bullets (not for walking). */
export function coverWorld(world, props) {
    return {
        raycast(origin, dir, maxT) {
            const wall = world.raycast(origin, dir, maxT);
            const prop = props.raycast(origin, dir, wall ? wall.t : maxT);
            if (!prop) return wall;
            return { t: prop.t, nx: prop.nx, ny: prop.ny, nz: prop.nz, collider: { id: prop.body.id, material: 'metal', body: prop.body } };
        },
        lineOfSight(a, b) {
            if (!world.lineOfSight(a, b)) return false;
            const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
            const d = Math.hypot(dx, dy, dz);
            return d < 1e-6 || !props.raycast(a, { x: dx / d, y: dy / d, z: dz / d }, d);
        },
    };
}

/** Overlap of two upright cylinders: the direction from `a` to `b` and how deep, or null. */
function touch(a, b) {
    if (a.y >= b.y + b.height || b.y >= a.y + a.height) return null;
    const dx = b.x - a.x, dz = b.z - a.z;
    const d = Math.hypot(dx, dz);
    const depth = a.radius + b.radius - d;
    if (depth <= 1e-4) return null;
    return d > 1e-6 ? { nx: dx / d, nz: dz / d, depth } : { nx: 1, nz: 0, depth };
}
