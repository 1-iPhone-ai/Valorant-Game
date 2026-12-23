// Kinematic character controller: a vertical cylinder moved with swept collision, wall sliding,
// step-up, ramps, jumping and crouching. Browser-free and deterministic for a given input.
//
// The feet position (x, y, z) is authoritative. Horizontal motion is swept, so speed cannot
// tunnel through walls; vertical motion lands on any surface it crosses.

import { approach } from '../core/math.js';

const SKIN = 0.001;

export const DEFAULT_CHARACTER = Object.freeze({
    radius: 0.32,
    standHeight: 1.76,
    crouchHeight: 1.2,
    standEye: 1.62,
    crouchEye: 1.1,
    stepHeight: 0.45, // ledges walked up without jumping
    airStepHeight: 0.2, // smaller while airborne: a jump clears about 1.25 m, not 1.5 m
    stepDown: 0.45,
    gravity: 18,
    jumpSpeed: 6.2,
    terminalSpeed: 30,
    groundAccel: 55,
    groundDecel: 45,
    airAccel: 10,
    crouchRate: 7, // crouch fraction per second
    jumpBufferTicks: 6, // a jump pressed just before landing still fires
    killY: -8,
});

export class CharacterController {
    constructor(world, params = {}) {
        this.world = world;
        this.params = { ...DEFAULT_CHARACTER, ...params };
        this.spawn = { x: 0, y: 0, z: 0 };
        this.reset({ x: 0, y: 0, z: 0 });
    }

    /** Places the character. Recovers from a spawn inside geometry or over a void. */
    reset(position, { safe } = {}) {
        this.spawn = { x: position.x, y: position.y, z: position.z };
        this.vx = 0; this.vy = 0; this.vz = 0;
        this.grounded = false;
        this.crouch = 0;
        this.jumpBuffer = 0;
        this.recoveries = 0;
        const spot = this.findFreeSpot(position.x, position.y, position.z) || safe || position;
        if (spot.x !== position.x || spot.z !== position.z || spot.y !== position.y) this.recoveries++;
        this.x = spot.x; this.y = spot.y; this.z = spot.z;
        const ground = this.world.groundAt(this.x, this.z, this.params.radius * 0.8, this.y + this.params.stepHeight);
        if (ground && this.y - ground.y < 0.05) { this.y = ground.y; this.grounded = true; }
    }

    get height() {
        const p = this.params;
        return p.standHeight + (p.crouchHeight - p.standHeight) * this.crouch;
    }
    get eyeHeight() {
        const p = this.params;
        return p.standEye + (p.crouchEye - p.standEye) * this.crouch;
    }
    get horizontalSpeed() { return Math.hypot(this.vx, this.vz); }
    get stepAllowance() { return this.grounded ? this.params.stepHeight : this.params.airStepHeight; }

    /**
     * One simulation step. `input`: {wishX, wishZ} world-space wish direction with length
     * 0..1, maxSpeed (m/s), jump (pressed this tick), crouch (held). Returns events.
     */
    step(input, dt) {
        const p = this.params;
        const events = [];
        this.updateCrouch(input.crouch, dt);
        this.updateVelocity(input, dt);

        if (input.jump) this.jumpBuffer = p.jumpBufferTicks;
        if (this.jumpBuffer > 0) {
            this.jumpBuffer--;
            if (this.grounded) {
                this.vy = p.jumpSpeed;
                this.grounded = false;
                this.jumpBuffer = 0;
                events.push({ type: 'jump' });
            }
        }

        this.moveHorizontal(this.vx * dt, this.vz * dt);
        this.moveVertical(dt, events);
        this.depenetrate();

        if (this.y < p.killY) {
            const s = this.spawn;
            this.reset(s);
            events.push({ type: 'recovered' });
        }
        return events;
    }

    updateCrouch(held, dt) {
        const p = this.params;
        let target = held ? 1 : 0;
        if (!held && this.crouch > 0) {
            // stand only with headroom
            const ceiling = this.world.ceilingAt(this.x, this.z, p.radius, this.y + p.crouchHeight - 0.01);
            if (ceiling < this.y + p.standHeight) target = 1;
        }
        this.crouch = approach(this.crouch, target, p.crouchRate * dt);
    }

    updateVelocity(input, dt) {
        const p = this.params;
        let wx = input.wishX || 0, wz = input.wishZ || 0;
        const len = Math.hypot(wx, wz);
        if (len > 1) { wx /= len; wz /= len; }
        const max = input.maxSpeed;
        if (this.grounded) {
            const tx = wx * max, tz = wz * max;
            const dx = tx - this.vx, dz = tz - this.vz;
            const dist = Math.hypot(dx, dz);
            const rate = (len > 0.01 ? p.groundAccel : p.groundDecel) * dt;
            if (dist <= rate) { this.vx = tx; this.vz = tz; }
            else { this.vx += dx / dist * rate; this.vz += dz / dist * rate; }
        } else if (len > 0.01) {
            // air control steers but never adds speed beyond what the jump carried
            const before = Math.hypot(this.vx, this.vz);
            this.vx += wx * p.airAccel * dt;
            this.vz += wz * p.airAccel * dt;
            const after = Math.hypot(this.vx, this.vz);
            const cap = Math.max(before, max * Math.min(1, len));
            if (after > cap) { this.vx *= cap / after; this.vz *= cap / after; }
        }
    }

    moveHorizontal(dx, dz) {
        const p = this.params;
        const total = Math.hypot(dx, dz);
        if (total < 1e-9) return;
        const steps = Math.max(1, Math.ceil(total / (p.radius * 0.9)));
        for (let s = 0; s < steps; s++) {
            let rx = dx / steps, rz = dz / steps;
            for (let iteration = 0; iteration < 4; iteration++) {
                const len = Math.hypot(rx, rz);
                if (len < 1e-7) break;
                const hit = this.world.sweepCircle(this.x, this.z, rx, rz, p.radius, this.y, this.height, this.stepAllowance);
                if (!hit) { this.x += rx; this.z += rz; break; }
                const travel = Math.max(0, hit.t - SKIN / len);
                this.x += rx * travel;
                this.z += rz * travel;
                rx *= 1 - travel;
                rz *= 1 - travel;
                // slide: remove the part of the motion (and velocity) that goes into the wall
                const into = rx * hit.nx + rz * hit.nz;
                if (into < 0) { rx -= hit.nx * into; rz -= hit.nz * into; }
                const vInto = this.vx * hit.nx + this.vz * hit.nz;
                if (vInto < 0) { this.vx -= hit.nx * vInto; this.vz -= hit.nz * vInto; }
            }
        }
    }

    moveVertical(dt, events) {
        const p = this.params;
        const footprint = p.radius * 0.8;
        if (this.grounded) {
            const ground = this.world.groundAt(this.x, this.z, footprint, this.y + p.stepHeight);
            if (ground && ground.y >= this.y - p.stepDown) {
                this.y = ground.y;
                this.vy = 0;
                this.surface = ground.collider.material;
                return;
            }
            this.grounded = false;
        }
        this.vy = Math.max(this.vy - p.gravity * dt, -p.terminalSpeed);
        let ny = this.y + this.vy * dt;
        if (this.vy <= 0) {
            const ground = this.world.groundAt(this.x, this.z, footprint, this.y + p.airStepHeight);
            if (ground && ny <= ground.y) {
                events.push({ type: 'land', speed: -this.vy, surface: ground.collider.material });
                this.y = ground.y;
                this.vy = 0;
                this.grounded = true;
                this.surface = ground.collider.material;
                return;
            }
        } else {
            const ceiling = this.world.ceilingAt(this.x, this.z, footprint, this.y + this.height - 0.05);
            if (ny + this.height > ceiling) {
                ny = ceiling - this.height;
                this.vy = 0;
            }
        }
        this.y = ny;
    }

    depenetrate() {
        const p = this.params;
        for (let iteration = 0; iteration < 4; iteration++) {
            const found = this.world.overlaps(this.x, this.z, p.radius, this.y, this.height, this.stepAllowance);
            if (!found.length) return;
            const worst = found.reduce((a, b) => (b.depth > a.depth ? b : a));
            this.x += worst.nx * (worst.depth + SKIN);
            this.z += worst.nz * (worst.depth + SKIN);
            const vInto = this.vx * worst.nx + this.vz * worst.nz;
            if (vInto < 0) { this.vx -= worst.nx * vInto; this.vz -= worst.nz * vInto; }
        }
    }

    /** True if a standing character fits at the position with ground to stand on. */
    fits(x, y, z) {
        const p = this.params;
        const ground = this.world.groundAt(x, z, p.radius * 0.8, y + p.stepHeight);
        if (!ground || y - ground.y > 1.5) return false;
        if (this.world.overlaps(x, z, p.radius, ground.y, p.standHeight, p.stepHeight).length) return false;
        return this.world.ceilingAt(x, z, p.radius, ground.y + p.stepHeight) >= ground.y + p.standHeight;
    }

    /** The position itself if free, else the nearest free spot on rings out to 4 m. */
    findFreeSpot(x, y, z) {
        const at = (px, pz) => {
            const ground = this.world.groundAt(px, pz, this.params.radius * 0.8, y + this.params.stepHeight);
            return { x: px, y: ground ? Math.max(ground.y, y) : y, z: pz };
        };
        if (this.fits(x, y, z)) return { x, y, z };
        for (let r = 0.5; r <= 4; r += 0.5) {
            for (let i = 0; i < 16; i++) {
                const a = (i / 16) * Math.PI * 2;
                const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
                if (this.fits(px, y, pz)) return at(px, pz);
            }
        }
        return null;
    }

    getState() {
        return [this.x, this.y, this.z, this.vx, this.vy, this.vz, this.crouch, this.grounded ? 1 : 0, this.jumpBuffer];
    }
    setState(s) {
        [this.x, this.y, this.z, this.vx, this.vy, this.vz, this.crouch] = s;
        this.grounded = s[7] === 1;
        this.jumpBuffer = s[8];
    }
}
