// The drill on top of the engine's combat core (framework/combat.js): one sparring unit that
// uses cover, a kill target and a time limit. Browser-free and deterministic: given the same seed,
// configuration and commands it produces the same state (on the same JavaScript engine).

import { vec3, directionFromAngles, clamp, DEG } from '../../src/core/math.js';
import { CombatSim } from '../../src/framework/combat.js';
import { humanoidParts, anyPartVisible } from '../../src/framework/humanoid.js';
import { Opponent, hidingPose } from './opponent.js';

export class DrillSim extends CombatSim {
    /** `world` and `nav` are built from the loaded scene (they are immutable and shared). */
    constructor({ scene, world, nav, config, seed = 1 }) {
        super({ scene, world, config, seed });
        this.opponent = new Opponent({ world, nav, covers: scene.covers, config: config.opponent, rng: this.rng.ai });
        this.units = [this.opponent];
        this.opponent.deploy(this.pickSpawnCover(), 0);
    }

    /** A far cover where the unit appears fully out of sight, so it never pops into view. */
    pickSpawnCover() {
        const p = this.player;
        const eye = this.eye();
        const hidden = [], far = [];
        this.scene.covers.forEach((c, i) => {
            const d = Math.hypot(c.position[0] - p.x, c.position[2] - p.z);
            if (d < 12) return;
            far.push(i);
            if (!anyPartVisible(this.world, eye, humanoidParts(hidingPose(c)))) hidden.push(i);
        });
        const options = hidden.length ? hidden : far.length ? far : [0];
        return options[this.rng.spawn.int(options.length)];
    }

    aftermath(dt) {
        this.opponent.step(dt, this.time, this.playerVolume(), false).forEach((e) => this.events.push(e));
    }

    stepGame(command, dt) {
        const { config } = this;
        const oppEvents = this.opponent.step(dt, this.time, this.playerVolume(), this.time > config.rules.graceTime);
        this.separate(); // it may have walked into the player
        for (const e of oppEvents) {
            this.events.push(e);
            if (e.type === 'oppShot' && e.hit && this.alive) this.hurtPlayer(e);
        }
        if (this.opponent.phase === 'dead' && this.opponent.timer <= 0) {
            this.opponent.deploy(this.pickSpawnCover(), this.time);
            this.events.push({ type: 'oppDeploy' });
        }

        this.timeLeft = Math.max(0, this.timeLeft - dt);
        if (this.stats.kills >= config.rules.killsToWin) this.finish('won');
        else if (!this.alive || this.timeLeft <= 0) this.finish('lost');
    }

    onKill(head) {
        this.score += 1000;
        if (head) this.score += this.config.opponent.headshotBonus;
        this.health = Math.min(this.config.player.health, this.health + this.config.rules.healthPerKill);
    }

    bonus(result) {
        return result === 'won' ? Math.round(this.timeLeft * 25 + this.accuracy() * 1500) : 0;
    }

    gameState() { return this.opponent.stateValues(); }
    gameStateNames() { return Opponent.stateNames(); }
}

export function aimError(yaw, pitch, from, to) {
    const dir = directionFromAngles(vec3(), yaw, pitch);
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    return Math.acos(clamp((dir.x * dx + dir.y * dy + dz * dir.z) / len, -1, 1)) / DEG;
}
