// A project being played: its targets walk their paths until taken down. Built on the engine's
// combat core; browser-free and deterministic like the games beside it.

import { CombatSim } from '../../src/framework/combat.js';
import { Unit } from '../../src/framework/unit.js';

const PHASES = ['walking', 'waiting', 'dead'];
const PAUSE = 0.4; // seconds at a path point before going on
const STUCK = 1.5; // seconds of getting nowhere before it gives that point up

export class TargetUnit extends Unit {
    /** `def` is a scene target: {position, yaw, speed, health, path}. */
    constructor({ world, rng, def }) {
        const speed = def.speed ?? 2;
        super({ world, config: { health: def.health ?? 100, speed: Math.max(0.1, speed) }, rng, footIk: true });
        this.def = def;
        this.walks = speed > 0 && !!def.path && def.path.length > 0;
        this.route = [def.position, ...(this.walks ? def.path : [])];
        this.deploy();
    }

    deploy() {
        this.place(this.route[0], this.def.yaw || 0);
        this.phase = this.walks ? 'walking' : 'waiting';
        this.next = this.walks ? 1 : 0;
        this.way = 1;
        this.timer = 0;
        this.stuck = 0;
        this.updateParts();
    }

    /** One tick. Returns footstep events. */
    step(dt) {
        this.flinch = Math.max(0, this.flinch - dt * 4);
        if (!this.alive) {
            this.timer -= dt;
            this.collapse(dt);
            return [];
        }
        const goal = this.walks ? this.route[this.next] : null;
        if (goal && this.phase === 'waiting') {
            this.timer -= dt;
            if (this.timer <= 0) this.phase = 'walking';
        }
        const walking = this.phase === 'walking';
        const step = this.move(dt, { ...(walking ? this.wish(goal) : {}), speed: this.config.speed });
        if (walking) {
            this.stuck = step.moved < this.config.speed * dt * 0.2 ? this.stuck + dt : 0;
            if (this.at(goal, 0.15) || this.stuck > STUCK) this.arrive();
        }
        // face the way it is going, even when it goes slowly
        this.turn(dt, walking ? { x: goal[0], y: this.eye().y, z: goal[2] } : null, step.moved, step.before);
        this.updateParts();
        return step.stepped ? [{ type: 'oppStep', x: this.body.x, y: this.body.y, z: this.body.z }] : [];
    }

    /** There and back: the path is walked to its end, then in reverse. */
    arrive() {
        if (this.next + this.way < 0 || this.next + this.way >= this.route.length) this.way = -this.way;
        this.next += this.way;
        this.phase = 'waiting';
        this.timer = PAUSE;
        this.stuck = 0;
    }
}

export class ProjectSim extends CombatSim {
    constructor({ scene, world, config, seed = 1 }) {
        super({ scene, world, config, seed });
        this.units = scene.targets.map((def) => new TargetUnit({ world, rng: this.rng.ai, def }));
        // a level may be built at any height: the void that sends a body back starts below its lowest thing
        const killY = world.colliders.reduce((low, c) => Math.min(low, c.minY), 0) - 8;
        for (const body of [this.player, ...this.units.map((u) => u.body)]) body.params = { ...body.params, killY };
    }

    stepGame(command, dt) {
        const { rules } = this.config;
        for (const unit of this.units) {
            for (const e of unit.step(dt)) this.events.push(e);
            if (!unit.alive && rules.respawnDelay > 0 && unit.timer <= 0) unit.deploy();
        }
        this.separate(); // one may have walked into the player
        this.timeLeft = Math.max(0, this.timeLeft - dt);
        if (this.stats.kills >= rules.killsToWin) this.finish('won');
        else if (this.timeLeft <= 0) this.finish('lost');
    }

    aftermath(dt) {
        for (const unit of this.units) unit.step(dt);
    }

    onKill(head) {
        this.score += head ? 1300 : 1000;
    }

    bonus(result) {
        return result === 'won' ? Math.round(this.timeLeft * 25 + this.accuracy() * 1500) : 0;
    }

    gameState() {
        return this.units.flatMap((u) => [PHASES.indexOf(u.alive ? u.phase : 'dead'), u.health, u.body.x, u.body.y, u.body.z, u.yaw, u.timer, u.next]);
    }

    gameStateNames() {
        return this.units.flatMap((u, i) => ['phase', 'health', 'x', 'y', 'z', 'yaw', 'timer', 'next'].map((n) => `target${i}.${n}`));
    }
}
