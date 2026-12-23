// A sentry: walks a patrol, turns toward what it half notices, goes to check noises, and once
// sure, hunts and shoots. It senses and decides when the scheduler gives it a turn (ai/scheduler)
// and moves, aims and fires every tick. Browser-free and deterministic.

import { vec3, anglesFromDirection, wrapAngle, approach, DEG } from '../../src/core/math.js';
import { Unit } from '../../src/framework/unit.js';
import { createAwareness, updateAwareness, sight, hearing } from '../../src/ai/perception.js';

const PHASES = ['patrol', 'look', 'investigate', 'combat', 'search', 'dead'];
const FIRE_CONE = 25 * DEG; // only shoots once turned this close to the target
const SCAN = 50 * DEG;      // how far the head sweeps to each side while standing watch

export class Sentry extends Unit {
    constructor({ id, world, cover, nav, config, rng, route }) {
        super({ world, config, rng, cover, footIk: true });
        this.id = id;
        this.nav = nav;
        this.route = route;
        this.reset();
    }

    reset() {
        const [from, to] = this.route;
        this.place(from, anglesFromDirection({ x: to[0] - from[0], y: 0, z: to[2] - from[2] }).yaw);
        this.phase = 'patrol';
        this.waypoint = 0; // the next one is picked at once
        this.timer = 0;
        this.path = null;
        this.pathIndex = 0;
        this.awareness = createAwareness();
        this.heard = [];
        this.seen = 0;
        this.thoughtAt = 0;
        this.lostFor = 10;
        this.engagedFor = 0;
        this.reaction = this.rng.range(...this.config.reactionTime);
        this.burstLeft = 0;
        this.nextShot = 0;
        this.aimHead = false;
        this.justAlerted = false;
        this.heading = null; // where it means to look while standing
        this.updateParts();
    }

    /** A noise reaching this sentry waits until it next thinks. */
    hear(sound) {
        if (!this.alive) return false;
        const strength = hearing(this.config.senses, this.eye(), sound, this.world);
        if (strength <= 0) return false;
        this.heard.push({ strength, loud: !!sound.loud, x: sound.x, y: sound.y, z: sound.z });
        return true;
    }

    /** Told where the trouble is: by a shout, or by being shot. */
    alarm(at) {
        if (!this.alive) return;
        const a = this.awareness;
        a.level = 1;
        a.alert = true;
        a.lastKnown = vec3(at.x, at.y, at.z);
        a.sinceSensed = 0;
        a.source = 'alarm';
        if (this.phase !== 'combat') this.fight();
    }

    onHurt() { this.flinch = 1; }

    /** One decision. `player`: {x, y, z, height, alive}; `light` is how lit the player is. */
    think(now, player, light) {
        if (!this.alive) return;
        const dt = now - this.thoughtAt;
        this.thoughtAt = now;
        // the eyes are where the head points, not the body
        this.seen = player.alive ? sight(this.config.senses, this.eye(), this.yaw + this.headYaw, player, this.cover, light) : 0;
        const a = this.awareness;
        const state = updateAwareness(a, this.config.senses, dt, { seen: this.seen, target: player, sounds: this.heard });
        this.heard = [];

        if (state === 'alert') {
            if (this.phase !== 'combat') { this.fight(); this.justAlerted = true; }
            // out of sight for a moment: go after where it was last sensed
            if (this.seen === 0 && this.lostFor > 1 && !this.path && a.lastKnown) {
                if (this.at([a.lastKnown.x, 0, a.lastKnown.z], 1.2)) this.search();
                else this.goTo(a.lastKnown);
            } else if (this.seen > 0 && player.alive) {
                const far = Math.hypot(player.x - this.body.x, player.z - this.body.z) > 16;
                if (far && !this.path) this.goTo(player);
                else if (!far) this.path = null;
            }
        } else if (state === 'suspicious' && a.lastKnown) {
            if (this.phase === 'patrol') {
                this.phase = 'look';
                this.timer = this.rng.range(...this.config.lookTime);
                this.path = null;
                this.heading = a.lastKnown;
            } else if ((this.phase === 'look' && this.timer <= 0) || (this.phase === 'search' && a.sinceSensed === 0)) {
                this.phase = 'investigate';
                this.goTo(a.lastKnown);
            } else if (this.phase === 'look') {
                this.heading = a.lastKnown;
            }
        } else if (this.phase === 'combat') {
            this.search(); // it has given up on the trail
        }
    }

    fight() {
        this.phase = 'combat';
        this.path = null;
        this.engagedFor = 0;
        this.burstLeft = 0;
        this.reaction = this.rng.range(...this.config.reactionTime);
    }

    search() {
        this.phase = 'search';
        this.timer = this.config.searchTime;
        this.path = null;
        this.heading = null;
    }

    goTo(at) {
        const b = this.body;
        const path = this.nav.findPath({ x: b.x, y: b.y, z: b.z }, { x: at.x, y: at.y ?? 0, z: at.z });
        this.path = path ? path.slice(1) : null;
        this.pathIndex = 0;
    }

    nextWaypoint() {
        this.waypoint = (this.waypoint + 1) % this.route.length;
        const [x, y, z] = this.route[this.waypoint];
        this.goTo({ x, y, z });
    }

    /** Follows the path; returns the direction to walk, or nothing once there. */
    follow() {
        while (this.path && this.pathIndex < this.path.length) {
            const p = this.path[this.pathIndex];
            if (Math.hypot(p.x - this.body.x, p.z - this.body.z) > 0.3) return this.wish([p.x, p.y, p.z]);
            this.pathIndex++;
        }
        this.path = null;
        return null;
    }

    /** One tick. Returns events: {type: 'oppShot' | 'oppStep'}. */
    step(dt, time, player) {
        const events = [];
        const cfg = this.config;
        this.flinch = Math.max(0, this.flinch - dt * 4);
        if (this.phase === 'dead') {
            this.collapse(dt);
            return events;
        }
        this.timer -= dt;
        this.visible = this.phase === 'combat' && player.alive && this.seen > 0
            && this.cover.lineOfSight(this.eye(), vec3(player.x, player.y + player.height * 0.75, player.z));
        this.lostFor = this.visible ? 0 : this.lostFor + dt;

        let wish = null, speed = cfg.patrolSpeed;
        if (this.phase === 'patrol') {
            wish = this.follow();
            if (!wish && this.timer <= 0) { this.nextWaypoint(); this.timer = this.rng.range(1.5, 3.5); }
            else if (wish) this.timer = Math.max(this.timer, this.rng.range(1.5, 3.5)); // it pauses on arrival
        } else if (this.phase === 'investigate') {
            wish = this.follow();
            speed = cfg.speed * 0.6;
            if (!wish) this.search();
        } else if (this.phase === 'combat') {
            wish = this.follow();
            speed = cfg.speed;
        } else if (this.phase === 'search') {
            // look around, one way and then the other
            this.heading = { x: this.body.x + Math.sin(time * 1.6 + this.id) * 3, y: this.body.y + 1.6, z: this.body.z + Math.cos(time * 1.6 + this.id) * 3 };
            if (this.timer <= 0) { this.phase = 'patrol'; this.timer = 0.5; this.awareness.level = 0; this.awareness.alert = false; }
        }

        const step = this.move(dt, { ...(wish || {}), speed, crouch: false });
        if (step.stepped) events.push({ type: 'oppStep', x: this.body.x, y: this.body.y, z: this.body.z, unit: this.id });

        const known = this.awareness.lastKnown;
        let aimAt = null;
        if (this.visible) aimAt = vec3(player.x, player.y + 1.1, player.z);
        else if (this.phase === 'combat' && known) aimAt = vec3(known.x, known.y + 1.1, known.z);
        else if ((this.phase === 'look' || this.phase === 'search') && this.heading) aimAt = vec3(this.heading.x, this.body.y + 1.6, this.heading.z);
        this.turn(dt, aimAt, step.moved, step.before);
        // standing still on its round, or searching, it looks to each side in turn
        const scanning = this.phase === 'search' || (this.phase === 'patrol' && !wish);
        this.headYaw = approach(this.headYaw, scanning ? Math.sin(time * 1.1 + this.id * 2) * SCAN : 0, dt * 3);
        this.updateShooting(dt, time, player, events);
        this.updateParts();
        return events;
    }

    updateShooting(dt, time, player, events) {
        const cfg = this.config;
        if (!this.visible || !player.alive) {
            if (this.lostFor > 0.35) { this.engagedFor = 0; this.burstLeft = 0; }
            return;
        }
        this.engagedFor += dt;
        const aim = anglesFromDirection({ x: player.x - this.body.x, y: 0, z: player.z - this.body.z }).yaw;
        if (Math.abs(wrapAngle(aim - this.yaw)) > FIRE_CONE) return;
        if (this.engagedFor < this.reaction || time < this.nextShot || this.flinch > 0.6) return;
        if (this.burstLeft <= 0) {
            this.burstLeft = cfg.burst[0] + this.rng.int(cfg.burst[1] - cfg.burst[0] + 1);
            this.aimHead = this.rng.next() < cfg.headChance;
        }
        events.push({ ...this.shootAt(player, this.aimHead), unit: this.id });
        this.burstLeft--;
        this.nextShot = time + (this.burstLeft > 0 ? cfg.shotInterval : this.rng.range(...cfg.burstPause));
    }

    stateValues() {
        const b = this.body, a = this.awareness, known = a.lastKnown;
        return [
            PHASES.indexOf(this.phase), this.health, b.x, b.y, b.z, this.yaw, this.headYaw, this.timer, this.waypoint, this.pathIndex,
            a.level, a.alert ? 1 : 0, known ? known.x : 0, known ? known.z : 0, this.engagedFor, this.nextShot, this.burstLeft,
        ];
    }
    static stateNames(i) {
        return ['phase', 'health', 'x', 'y', 'z', 'yaw', 'headYaw', 'timer', 'waypoint', 'pathIndex', 'awareness', 'alert',
            'knownX', 'knownZ', 'engagedFor', 'nextShot', 'burstLeft'].map((n) => `sentry${i}.${n}`);
    }
}
