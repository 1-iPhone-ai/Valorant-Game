// The sparring unit: hides behind cover, steps out, takes aim after a reaction delay, fires in
// bursts, and moves between covers. A player within a few metres is answered even from cover,
// and a unit hit while hiding comes out. All randomness comes from its own seeded stream.
// Browser-free; it moves with the same character controller as the player.

import { vec3, clamp, approach, wrapAngle, DEG, anglesFromDirection, directionFromAngles } from '../../src/core/math.js';
import { CharacterController } from '../../src/physics/character.js';
import { rayCapsule } from '../../src/physics/shapes.js';
import { humanoidParts, rayHumanoid } from '../../src/framework/humanoid.js';

const PHASES = ['hide', 'peek', 'return', 'relocate', 'dead'];
const CLOSE_RANGE = 5; // metres: this near, being in cover does not keep it from shooting

/** How a unit waiting at `cover` is posed (see deploy), for checking what it would show. */
export function hidingPose(cover) {
    const [x, y, z] = cover.position;
    return { x, y, z, yaw: Math.PI, crouch: cover.stance === 'crouch' ? 1 : 0 };
}

export class Opponent {
    constructor({ world, nav, covers, config, rng }) {
        this.world = world;
        this.nav = nav;
        this.covers = covers;
        this.config = config;
        this.rng = rng;
        this.body = new CharacterController(world, { radius: 0.32, standHeight: 1.8, crouchHeight: 1.25 });
        this.parts = [];
        this.health = config.health;
        this.phase = 'hide';
        this.coverIndex = 0;
        this.deploy(0, 0);
    }

    deploy(coverIndex, time) {
        const cover = this.covers[coverIndex];
        this.coverIndex = coverIndex;
        const [x, y, z] = cover.position;
        this.body.reset({ x, y, z });
        this.health = this.config.health;
        this.phase = 'hide';
        this.timer = this.rng.range(...this.config.hideTime);
        this.yaw = Math.PI; // face the player's end of the court (see hidingPose)
        this.aimPitch = 0;
        this.path = null;
        this.pathIndex = 0;
        this.seenFor = 0;
        this.engagedFor = 0;
        this.lostFor = 0;
        this.lastSeen = null;
        this.burstLeft = 0;
        this.nextShot = time + 0.5;
        this.reaction = this.rng.range(...this.config.reactionTime);
        this.aimHead = false;
        this.walkPhase = 0;
        this.walkBlend = 0;
        this.strafe = 0;
        this.flinch = 0;
        this.death = 0;
        this.deathTilt = 0;
        this.crouchWanted = cover.stance === 'crouch';
        this.body.crouch = this.crouchWanted ? 1 : 0;
        this.visible = false;
        this.updateParts();
    }

    get alive() { return this.phase !== 'dead'; }
    eye() { return vec3(this.body.x, this.body.y + this.body.eyeHeight, this.body.z); }

    /** Can this unit see any of the player's head or chest? */
    sees(player) {
        const from = this.eye();
        const head = vec3(player.x, player.y + player.height - 0.15, player.z);
        const chest = vec3(player.x, player.y + player.height * 0.65, player.z);
        return this.world.lineOfSight(from, head) || this.world.lineOfSight(from, chest);
    }

    /**
     * One tick. `player`: {x, y, z, height, alive}. `canFire` is false during the opening
     * grace period. Returns events: {type: 'oppShot' | 'oppStep'}.
     */
    step(dt, time, player, canFire) {
        const events = [];
        const cfg = this.config;
        this.flinch = Math.max(0, this.flinch - dt * 4);
        if (this.phase === 'dead') {
            this.death = Math.min(1, this.death + dt / 0.55);
            this.timer -= dt;
            this.updateParts();
            return events;
        }
        this.timer -= dt;
        this.visible = player.alive && this.sees(player);
        if (this.visible) {
            this.seenFor += dt;
            this.lostFor = 0;
            this.lastSeen = vec3(player.x, player.y, player.z);
        } else {
            this.lostFor += dt;
            if (this.lostFor > 0.35) this.seenFor = 0;
        }

        const cover = this.covers[this.coverIndex];
        let wishX = 0, wishZ = 0, speed = cfg.speed;
        let crouch = false;

        if (this.phase === 'hide') {
            crouch = cover.stance === 'crouch';
            if (this.timer <= 0) this.enter('peek', this.rng.range(...cfg.peekTime));
            else if (this.visible && this.seenFor > 0.6 && this.rng.next() < dt * 1.5) this.relocate(player);
        } else if (this.phase === 'peek') {
            if (this.at(cover.peek, 0.12)) {
                if (this.timer <= 0) this.enter('return', 3);
                else if (this.lostFor > 1.4 && this.rng.next() < dt * 0.8) this.relocate(player);
            } else {
                ({ wishX, wishZ } = this.wish(cover.peek));
                speed = cfg.speed * 0.75;
                if (this.timer <= -3) this.enter('return', 2); // the way out is blocked
            }
        } else if (this.phase === 'return') {
            if (this.at(cover.position, 0.12) || this.timer <= 0) {
                this.enter('hide', this.rng.range(...cfg.hideTime));
                if (this.rng.next() < cfg.relocateChance) this.relocate(player);
            } else {
                ({ wishX, wishZ } = this.wish(cover.position));
            }
        } else if (this.phase === 'relocate') {
            const target = this.path && this.path[this.pathIndex];
            if (!target) {
                this.enter('hide', this.rng.range(0.4, 1.0));
            } else {
                if (Math.hypot(target.x - this.body.x, target.z - this.body.z) < 0.3) this.pathIndex++;
                else ({ wishX, wishZ } = this.wish([target.x, target.y, target.z]));
                if (this.timer <= -this.giveUp) this.enter('hide', 0.5); // stuck: give up
            }
        }

        const before = { x: this.body.x, z: this.body.z };
        this.body.step({ wishX, wishZ, maxSpeed: speed, jump: false, crouch }, dt);
        const moved = Math.hypot(this.body.x - before.x, this.body.z - before.z);
        const movingSpeed = moved / dt;
        this.walkBlend = approach(this.walkBlend, clamp(movingSpeed / cfg.speed, 0, 1), dt * 6);
        const previousPhase = this.walkPhase;
        this.walkPhase += moved * 3.4;
        if (Math.floor(this.walkPhase / Math.PI) !== Math.floor(previousPhase / Math.PI) && this.walkBlend > 0.3) {
            events.push({ type: 'oppStep', x: this.body.x, y: this.body.y, z: this.body.z });
        }

        this.face(dt, moved, before);
        this.updateShooting(dt, time, player, canFire, events);
        this.updateParts();
        return events;
    }

    enter(phase, duration) {
        this.phase = phase;
        this.timer = duration;
        if (phase !== 'relocate') this.path = null;
    }

    wish(position) {
        const dx = position[0] - this.body.x, dz = position[2] - this.body.z;
        const d = Math.hypot(dx, dz) || 1;
        return { wishX: dx / d, wishZ: dz / d };
    }

    at(position, tolerance) {
        return Math.hypot(position[0] - this.body.x, position[2] - this.body.z) <= tolerance;
    }

    /** Picks another cover to move to: not too near the player, and preferring a new angle. */
    relocate(player) {
        const options = [];
        this.covers.forEach((c, i) => {
            if (i === this.coverIndex) return;
            const d = Math.hypot(c.position[0] - player.x, c.position[2] - player.z);
            const fromHere = Math.hypot(c.position[0] - this.body.x, c.position[2] - this.body.z);
            if (d < 7 || fromHere > 24) return;
            options.push({ i, weight: 1 / (1 + fromHere * 0.15) });
        });
        if (!options.length) return;
        const total = options.reduce((s, o) => s + o.weight, 0);
        let pick = this.rng.next() * total;
        let chosen = options[options.length - 1];
        for (const o of options) { pick -= o.weight; if (pick <= 0) { chosen = o; break; } }
        const target = this.covers[chosen.i].position;
        const path = this.nav.findPath(
            { x: this.body.x, y: this.body.y, z: this.body.z }, { x: target[0], y: target[1], z: target[2] });
        if (!path) return;
        this.coverIndex = chosen.i;
        this.phase = 'relocate';
        this.timer = 0;
        this.path = path.slice(1);
        this.path.push({ x: target[0], y: target[1], z: target[2] });
        this.pathIndex = 0;
        // long routes are given time; a unit that is making no progress still stops trying
        let length = 0, from = this.body;
        for (const point of this.path) { length += Math.hypot(point.x - from.x, point.z - from.z); from = point; }
        this.giveUp = length / this.config.speed * 1.25 + 1;
    }

    face(dt, moved, before) {
        let targetYaw = this.yaw, targetPitch = 0;
        const aimAt = this.visible || this.lostFor < 1.2 ? this.lastSeen : null;
        if (aimAt) {
            const eye = this.eye();
            const d = { x: aimAt.x - eye.x, y: aimAt.y + 1.1 - eye.y, z: aimAt.z - eye.z };
            const a = anglesFromDirection(d);
            targetYaw = a.yaw;
            targetPitch = a.pitch;
        } else if (moved > 0.01) {
            targetYaw = anglesFromDirection({ x: this.body.x - before.x, y: 0, z: this.body.z - before.z }).yaw;
        }
        const turn = 9 * dt;
        this.yaw += clamp(wrapAngle(targetYaw - this.yaw), -turn, turn);
        this.aimPitch = approach(this.aimPitch, targetPitch, turn);
        // sideways component of travel, for the strafing leg animation
        if (moved > 0.001) {
            const mx = (this.body.x - before.x) / moved, mz = (this.body.z - before.z) / moved;
            this.strafe = approach(this.strafe, mx * Math.cos(this.yaw) - mz * Math.sin(this.yaw), dt * 6);
        } else this.strafe = approach(this.strafe, 0, dt * 6);
    }

    updateShooting(dt, time, player, canFire, events) {
        const cfg = this.config;
        const exposed = this.phase === 'peek' || this.phase === 'relocate'
            || Math.hypot(player.x - this.body.x, player.z - this.body.z) < CLOSE_RANGE;
        // the reaction delay counts only time spent able to shoot back, not time spent hiding
        if (exposed && this.visible) this.engagedFor += dt;
        else if (!exposed || this.lostFor > 0.35) this.engagedFor = 0;
        const engaged = exposed && this.visible;
        if (!canFire || !engaged || this.engagedFor < this.reaction || time < this.nextShot || this.flinch > 0.6) {
            if (!engaged) { this.burstLeft = 0; this.reaction = this.rng.range(...cfg.reactionTime); }
            return;
        }
        if (this.burstLeft <= 0) {
            this.burstLeft = cfg.burst[0] + this.rng.int(cfg.burst[1] - cfg.burst[0] + 1);
            this.aimHead = this.rng.next() < cfg.headChance;
        }
        const eye = this.eye();
        const tx = player.x, tz = player.z;
        const ty = player.y + (this.aimHead ? player.height - 0.18 : player.height * 0.62);
        const angles = anglesFromDirection({ x: tx - eye.x, y: ty - eye.y, z: tz - eye.z });
        const moving = this.walkBlend > 0.25;
        const spread = (moving ? cfg.movingSpread : cfg.spread) * DEG;
        const r = Math.sqrt(this.rng.next()) * spread, t = this.rng.next() * Math.PI * 2;
        const dir = directionFromAngles(vec3(), angles.yaw + r * Math.cos(t), angles.pitch + r * Math.sin(t));

        const wall = this.world.raycast(eye, dir, 80);
        const maxT = wall ? wall.t : 80;
        const a = vec3(player.x, player.y + 0.32, player.z), b = vec3(player.x, player.y + player.height - 0.2, player.z);
        const hitT = rayCapsule(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, a, b, 0.3, maxT);
        const end = hitT >= 0 ? hitT : maxT;
        const impact = vec3(eye.x + dir.x * end, eye.y + dir.y * end, eye.z + dir.z * end);
        const head = hitT >= 0 && impact.y > player.y + player.height - 0.34;
        const muzzle = this.muzzlePosition();
        events.push({
            type: 'oppShot', from: muzzle, to: impact, hit: hitT >= 0, head,
            damage: hitT >= 0 ? (head ? cfg.headDamage : cfg.damage) : 0,
            surface: wall && hitT < 0 ? wall.collider.material : null,
            normal: wall && hitT < 0 ? { x: wall.nx, y: wall.ny, z: wall.nz } : null,
        });
        this.burstLeft--;
        this.nextShot = time + (this.burstLeft > 0 ? cfg.shotInterval : this.rng.range(...cfg.burstPause));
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
            // a hit unit often ducks back into cover; one hit while hiding comes out to answer
            if (this.phase === 'peek' && this.rng.next() < 0.55) this.enter('return', 2);
            else if (this.phase === 'hide') this.timer = Math.min(this.timer, this.rng.range(0.05, 0.2));
            return false;
        }
        this.health = 0;
        this.phase = 'dead';
        this.timer = respawnDelay;
        this.death = 0;
        this.deathTilt = this.rng.range(-1, 1);
        this.visible = false;
        return true;
    }

    stateValues() {
        const b = this.body;
        return [
            PHASES.indexOf(this.phase), this.coverIndex, this.health, b.x, b.y, b.z, b.crouch,
            this.yaw, this.timer, this.seenFor, this.engagedFor, this.nextShot, this.burstLeft,
        ];
    }
    static stateNames() {
        return ['opp.phase', 'opp.cover', 'opp.health', 'opp.x', 'opp.y', 'opp.z', 'opp.crouch',
            'opp.yaw', 'opp.timer', 'opp.seenFor', 'opp.engagedFor', 'opp.nextShot', 'opp.burstLeft'];
    }
}
