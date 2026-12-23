// The sparring unit: hides behind cover, steps out, takes aim after a reaction delay, fires in
// bursts, and moves between covers. A player within a few metres is answered even from cover,
// and a unit hit while hiding comes out. All randomness comes from its own seeded stream.
// Browser-free; it moves with the same character controller as the player.

import { vec3 } from '../../src/core/math.js';
import { Unit } from '../../src/framework/unit.js';

const PHASES = ['hide', 'peek', 'return', 'relocate', 'dead'];
const CLOSE_RANGE = 5; // metres: this near, being in cover does not keep it from shooting

/** How a unit waiting at `cover` is posed (see deploy), for checking what it would show. */
export function hidingPose(cover) {
    const [x, y, z] = cover.position;
    return { x, y, z, yaw: Math.PI, crouch: cover.stance === 'crouch' ? 1 : 0 };
}

export class Opponent extends Unit {
    constructor({ world, nav, covers, config, rng }) {
        super({ world, config, rng });
        this.nav = nav;
        this.covers = covers;
        this.phase = 'hide';
        this.coverIndex = 0;
        this.deploy(0, 0);
    }

    deploy(coverIndex, time) {
        const cover = this.covers[coverIndex];
        this.coverIndex = coverIndex;
        this.place(cover.position, Math.PI); // face the player's end of the court (see hidingPose)
        this.phase = 'hide';
        this.timer = this.rng.range(...this.config.hideTime);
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
        this.crouchWanted = cover.stance === 'crouch';
        this.body.crouch = this.crouchWanted ? 1 : 0;
        this.updateParts();
    }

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
            this.timer -= dt;
            this.collapse(dt);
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

        const step = this.move(dt, { wishX, wishZ, speed, crouch });
        if (step.stepped) events.push({ type: 'oppStep', x: this.body.x, y: this.body.y, z: this.body.z });
        // aim at where the player was last seen, a little below the eyes' height
        const aimAt = this.visible || this.lostFor < 1.2 ? this.lastSeen : null;
        this.turn(dt, aimAt && vec3(aimAt.x, aimAt.y + 1.1, aimAt.z), step.moved, step.before);
        this.updateShooting(dt, time, player, canFire, events);
        this.updateParts();
        return events;
    }

    enter(phase, duration) {
        this.phase = phase;
        this.timer = duration;
        if (phase !== 'relocate') this.path = null;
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
        events.push(this.shootAt(player, this.aimHead));
        this.burstLeft--;
        this.nextShot = time + (this.burstLeft > 0 ? cfg.shotInterval : this.rng.range(...cfg.burstPause));
    }

    onHurt() {
        // a hit unit often ducks back into cover; one hit while hiding comes out to answer
        if (this.phase === 'peek' && this.rng.next() < 0.55) this.enter('return', 2);
        else if (this.phase === 'hide') this.timer = Math.min(this.timer, this.rng.range(0.05, 0.2));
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
