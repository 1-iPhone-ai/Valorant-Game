// A humanoid unit's body: movement with the same character controller as the player, procedural
// animation, hit zones that match what is drawn, turning to aim, and firing with spread. Games
// subclass it with their behaviour. Browser-free; randomness comes from the stream given.
//
// config: {health, spread, movingSpread (degrees), damage, headDamage}
// `cover` is what stops sight and bullets (the world, or the world with its props); `world` is
// what the unit walks on.

import { vec3, clamp, approach, wrapAngle, DEG, anglesFromDirection, directionFromAngles } from '../core/math.js';
import { CharacterController } from '../physics/character.js';
import { rayCapsule } from '../physics/shapes.js';
import { humanoidParts, rayHumanoid, layDown } from './humanoid.js';

const STRIDE = 3.4; // walk cycle radians per metre

export class Unit {
    /** `footIk`: place the feet on the ground under them (stairs, ramps, edges). */
    constructor({ world, config, rng, cover = world, footIk = false }) {
        this.world = world;
        this.groundAt = footIk ? (x, z, rise = this.body.params.stepHeight) => {
            const ground = world.groundAt(x, z, 0.06, this.body.y + rise);
            return ground && ground.y;
        } : null;
        this.solidAt = footIk ? (x, y, z) => world.overlaps(x, z, 0.02, y, 1e-3, 0).length > 0 : null;
        this.cover = cover;
        this.config = config;
        this.rng = rng;
        this.body = new CharacterController(world, { radius: 0.32, standHeight: 1.8, crouchHeight: 1.25 });
        this.parts = [];
        this.health = config.health;
        this.phase = 'idle';
    }

    /** Puts the unit at `position` facing `yaw`, unhurt and still. */
    place(position, yaw) {
        const [x, y, z] = position;
        this.body.reset({ x, y, z });
        this.health = this.config.health;
        this.yaw = yaw;
        this.aimPitch = 0;
        this.walkPhase = 0;
        this.walkBlend = 0;
        this.strafe = 0;
        this.headYaw = 0;
        this.flinch = 0;
        this.death = 0;
        this.deathTilt = 0;
        this.lie = null; // how the body comes to rest, once it falls
        this.visible = false;
    }

    get alive() { return this.phase !== 'dead'; }
    eye() { return vec3(this.body.x, this.body.y + this.body.eyeHeight, this.body.z); }

    /** One tick of walking. Returns where it was, how far it went, and footstep events. */
    move(dt, { wishX = 0, wishZ = 0, speed, crouch = false }) {
        const before = { x: this.body.x, z: this.body.z };
        this.body.step({ wishX, wishZ, maxSpeed: speed, jump: false, crouch }, dt);
        const moved = Math.hypot(this.body.x - before.x, this.body.z - before.z);
        this.walkBlend = approach(this.walkBlend, clamp(moved / dt / this.config.speed, 0, 1), dt * 6);
        const previousPhase = this.walkPhase;
        this.walkPhase += moved * STRIDE;
        const stepped = Math.floor(this.walkPhase / Math.PI) !== Math.floor(previousPhase / Math.PI) && this.walkBlend > 0.3;
        return { before, moved, stepped };
    }

    /** The direction toward a position, as {wishX, wishZ}. */
    wish(position) {
        const dx = position[0] - this.body.x, dz = position[2] - this.body.z;
        const d = Math.hypot(dx, dz) || 1;
        return { wishX: dx / d, wishZ: dz / d };
    }

    at(position, tolerance) {
        return Math.hypot(position[0] - this.body.x, position[2] - this.body.z) <= tolerance;
    }

    /** Turns (at a limited rate) toward a point to aim at, or along the way walked. */
    turn(dt, aimAt, moved, before) {
        let targetYaw = this.yaw, targetPitch = 0;
        if (aimAt) {
            const eye = this.eye();
            const a = anglesFromDirection({ x: aimAt.x - eye.x, y: aimAt.y - eye.y, z: aimAt.z - eye.z });
            targetYaw = a.yaw;
            targetPitch = a.pitch;
        } else if (moved > 0.01) {
            targetYaw = anglesFromDirection({ x: this.body.x - before.x, y: 0, z: this.body.z - before.z }).yaw;
        }
        const rate = 9 * dt;
        this.yaw += clamp(wrapAngle(targetYaw - this.yaw), -rate, rate);
        this.aimPitch = approach(this.aimPitch, targetPitch, rate);
        // sideways component of travel, for the strafing leg animation
        if (moved > 0.001) {
            const mx = (this.body.x - before.x) / moved, mz = (this.body.z - before.z) / moved;
            this.strafe = approach(this.strafe, mx * Math.cos(this.yaw) - mz * Math.sin(this.yaw), dt * 6);
        } else this.strafe = approach(this.strafe, 0, dt * 6);
    }

    /** Fires one bullet at the player (or at point `at` on it); returns the oppShot event. */
    shootAt(player, aimHead, at = null) {
        const cfg = this.config;
        const eye = this.eye();
        const ty = at ? at.y : player.y + (aimHead ? player.height - 0.18 : player.height * 0.62);
        const angles = anglesFromDirection({ x: player.x - eye.x, y: ty - eye.y, z: player.z - eye.z });
        const spread = (this.walkBlend > 0.25 ? cfg.movingSpread : cfg.spread) * DEG;
        const r = Math.sqrt(this.rng.next()) * spread, t = this.rng.next() * Math.PI * 2;
        const dir = directionFromAngles(vec3(), angles.yaw + r * Math.cos(t), angles.pitch + r * Math.sin(t));

        const wall = this.cover.raycast(eye, dir, 80);
        const maxT = wall ? wall.t : 80;
        const a = vec3(player.x, player.y + 0.32, player.z), b = vec3(player.x, player.y + player.height - 0.2, player.z);
        const hitT = rayCapsule(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, a, b, 0.3, maxT);
        const end = hitT >= 0 ? hitT : maxT;
        const impact = vec3(eye.x + dir.x * end, eye.y + dir.y * end, eye.z + dir.z * end);
        const head = hitT >= 0 && impact.y > player.y + player.height - 0.34;
        return {
            type: 'oppShot', from: this.muzzlePosition(), to: impact, hit: hitT >= 0, head,
            damage: hitT >= 0 ? (head ? cfg.headDamage : cfg.damage) : 0,
            surface: wall && hitT < 0 ? wall.collider.material : null,
            normal: wall && hitT < 0 ? { x: wall.nx, y: wall.ny, z: wall.nz } : null,
            prop: wall && hitT < 0 ? wall.collider.body || null : null,
            dir,
        };
    }

    muzzlePosition() {
        const rifle = this.parts.find((p) => p.name === 'rifle');
        const forward = directionFromAngles(vec3(), this.yaw, this.aimPitch);
        const c = rifle ? rifle.c : this.eye();
        return vec3(c.x + forward.x * 0.32, c.y + forward.y * 0.32, c.z + forward.z * 0.32);
    }

    updateParts() {
        this.parts = humanoidParts({
            x: this.body.x, y: this.body.y, z: this.body.z,
            yaw: this.yaw, aimPitch: this.aimPitch, crouch: this.body.crouch,
            walkPhase: this.walkPhase, walkBlend: this.walkBlend, strafe: this.strafe,
            flinch: this.flinch, death: this.death, deathTilt: this.deathTilt,
            lookYaw: this.headYaw, groundAt: this.groundAt, solidAt: this.solidAt, lie: this.lie,
        });
    }

    hitTest(origin, dir, maxT) {
        return this.alive ? rayHumanoid(this.parts, origin, dir, maxT) : null;
    }

    /** Applies damage; returns true when this hit takes the unit down. */
    takeDamage(amount, respawnDelay) {
        if (!this.alive) return false;
        this.health -= amount;
        this.flinch = 1;
        if (this.health > 0) {
            this.onHurt();
            return false;
        }
        this.health = 0;
        this.phase = 'dead';
        this.timer = respawnDelay;
        this.death = 0;
        this.deathTilt = this.rng.range(-1, 1);
        this.lie = null;
        this.visible = false;
        return true;
    }

    /** Game hook: how the unit reacts to a hit that does not take it down. */
    onHurt() {}

    /** The fall after being taken down. */
    collapse(dt) {
        if (!this.lie && this.groundAt) {
            this.lie = layDown({
                x: this.body.x, y: this.body.y, z: this.body.z, yaw: this.yaw, crouch: this.body.crouch,
                deathTilt: this.deathTilt, groundAt: this.groundAt, solidAt: this.solidAt,
            });
        }
        this.death = Math.min(1, this.death + dt / 0.55);
        this.updateParts();
    }
}
