// The Night Yard on the engine's combat core: three sentries with senses and scheduled decisions,
// drums that can be shoved and shot, noise, and light that decides how easily you are seen.
// Browser-free and deterministic.

import { CombatSim } from '../../src/framework/combat.js';
import { makeBody, BodySet, coverWorld } from '../../src/physics/rigid.js';
import { Scheduler } from '../../src/ai/scheduler.js';
import { lightAt } from '../../src/ai/perception.js';
import { Sentry } from './sentry.js';

const FLASH_TIME = 0.15; // a muzzle flash lights the shooter up this long

export class NightSim extends CombatSim {
    constructor({ scene, world, nav, config, seed = 1 }) {
        super({ scene, world, config, seed });
        this.props = new BodySet(world, config.drums.map(([x, y, z], i) => makeBody({ id: `drum-${i + 1}`, x, y, z })));
        const cover = coverWorld(world, this.props); // drums hide you and stop their bullets
        this.units = config.sentries.map((s, i) => new Sentry({ id: i, world, cover, nav, config: config.sentry, rng: this.rng.ai, route: s.route }));
        this.scheduler = new Scheduler({ budget: 2 });
        for (let i = 0; i < this.units.length; i++) this.scheduler.add(config.sentry.thinkCalm);
        this.flashLeft = 0;
        this.visibility = 0; // how lit the player is, 0..1
        this.seenAlert = false; // has any sentry ever been alert
    }

    /** How lit the player is: the lamps and the moon, a muzzle flash, and keeping still and low. */
    playerLight(command) {
        const p = this.player;
        let light = lightAt({ x: p.x, y: p.y + p.height * 0.6, z: p.z }, this.scene.lights, this.config.ambientLight);
        if (p.crouch > 0.5 && p.horizontalSpeed < 0.3 && !(command && command.moveX) && !(command && command.moveY)) light *= this.config.crouchStillScale;
        return this.flashLeft > 0 ? 1 : light;
    }

    /** Noises the player made this tick, from the tick's events. */
    noises() {
        const n = this.config.noise, p = this.player, sounds = [];
        for (const e of this.events) {
            if (e.type === 'shot') sounds.push({ x: e.from.x, y: e.from.y, z: e.from.z, reach: n.shot, loud: true });
            else if (e.type === 'step' && e.player && p.crouch <= 0.5) sounds.push({ x: p.x, y: p.y + 0.2, z: p.z, reach: e.quiet ? n.walk : n.run });
            else if (e.type === 'land' && e.player && (e.speed || 0) > 2) sounds.push({ x: p.x, y: p.y + 0.2, z: p.z, reach: n.land });
        }
        return sounds;
    }

    stepGame(command, dt) {
        this.flashLeft = Math.max(0, this.flashLeft - dt);
        if (this.events.some((e) => e.type === 'shot')) this.flashLeft = FLASH_TIME;
        this.visibility = this.playerLight(command);

        // the drums, shoved by whoever walks into them; the walkers stay out of them
        const walkers = [this.player, ...this.units.filter((u) => u.alive).map((u) => u.body)];
        const pushers = walkers.map((b) => ({
            x: b.x, y: b.y, z: b.z, radius: b.params.radius, height: b.height, vx: b.vx, vz: b.vz, tag: b === this.player ? 'player' : 'sentry',
        }));
        const sounds = this.noises();
        for (const e of this.props.step(dt, pushers)) {
            // a drum the player set moving draws them; one a sentry bumped is just the yard
            if (e.body.tag === 'player') {
                const reach = Math.min(this.config.noise.thudMax, e.speed * this.config.noise.thudPerSpeed);
                sounds.push({ x: e.body.x, y: e.body.y + 0.5, z: e.body.z, reach });
            }
            this.events.push({ type: 'thud', x: e.body.x, y: e.body.y + 0.4, z: e.body.z, speed: e.speed });
        }
        walkers.forEach((b) => {
            const out = this.props.pushOut({ x: b.x, y: b.y, z: b.z, radius: b.params.radius, height: b.height });
            if (out) { b.x += out.x; b.z += out.z; b.depenetrate(); }
        });

        // a sentry that was hit knows where it came from
        const at = { x: this.player.x, y: this.player.y, z: this.player.z };
        for (const e of this.events) if (e.type === 'hit' && !e.killed) e.unit.alarm(at);

        for (const sound of sounds) {
            this.units.forEach((u, i) => { if (u.hear(sound)) this.scheduler.wake(i); });
        }
        const player = this.playerVolume();
        for (const i of this.scheduler.due(this.tick)) {
            const unit = this.units[i];
            unit.think(this.time, player, this.visibility);
            this.scheduler.setInterval(i, unit.awareness.level > 0 ? this.config.sentry.thinkAlert : this.config.sentry.thinkCalm);
        }

        for (const unit of this.units) {
            for (const e of unit.step(dt, this.time, player)) {
                this.events.push(e);
                if (e.type !== 'oppShot') continue;
                if (e.hit && this.alive) this.hurtPlayer(e);
                else if (e.prop) this.props.impulse(e.prop, e.dir.x * 40, 0, e.dir.z * 40, 'sentry');
            }
        }
        this.separate();
        this.shouts();

        this.timeLeft = Math.max(0, this.timeLeft - dt);
        if (this.stats.kills >= this.config.rules.killsToWin) this.finish('won');
        else if (!this.alive || this.timeLeft <= 0) this.finish('lost');
    }

    /** A sentry that has just become sure calls the others within earshot. */
    shouts() {
        for (const unit of this.units) {
            if (!unit.justAlerted) continue;
            unit.justAlerted = false;
            this.seenAlert = true;
            const at = unit.awareness.lastKnown;
            this.events.push({ type: 'shout', x: unit.body.x, y: unit.body.y + 1.6, z: unit.body.z, unit: unit.id });
            for (const other of this.units) {
                if (other !== unit && other.alive && other.phase !== 'combat'
                    && Math.hypot(other.body.x - unit.body.x, other.body.z - unit.body.z) < this.config.noise.shout) {
                    other.alarm(at);
                    this.scheduler.wake(other.id);
                }
            }
        }
    }

    aftermath(dt) {
        for (const unit of this.units) for (const e of unit.step(dt, this.time, { ...this.playerVolume(), alive: false })) this.events.push(e);
    }

    onKill(head, unit) {
        this.score += 1000;
        if (head) this.score += this.config.rules.headshotBonus;
        if (!unit.awareness.alert) this.score += this.config.rules.silentBonus;
        this.health = Math.min(this.config.player.health, this.health + this.config.rules.healthPerKill);
    }

    bonus(result) {
        if (result !== 'won') return 0;
        return Math.round(this.timeLeft * 10 + this.accuracy() * 1500) + (this.seenAlert ? 0 : this.config.rules.unseenBonus);
    }

    gameState() {
        return [this.flashLeft, this.seenAlert ? 1 : 0, ...this.units.flatMap((u) => u.stateValues()), ...this.props.state(), ...this.scheduler.state()];
    }
    gameStateNames() {
        const props = this.props.bodies.flatMap((b) => ['x', 'y', 'z', 'vx', 'vy', 'vz', 'asleep'].map((n) => `${b.id}.${n}`));
        const schedule = this.units.flatMap((u, i) => [`think${i}.next`, `think${i}.interval`]);
        return ['flash', 'seenAlert', ...this.units.flatMap((u, i) => Sentry.stateNames(i)), ...props, ...schedule];
    }
}
