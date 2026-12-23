// The authoritative drill simulation: player, weapon, opponent and rules, advanced one fixed tick
// at a time from input commands. Browser-free and deterministic: given the same seed,
// configuration and commands it produces the same state (on the same JavaScript engine).
//
// Presentation code reads this state and the events of the last tick; it never writes it.

import { vec3, directionFromAngles, clamp, DEG } from '../../src/core/math.js';
import { Rng } from '../../src/core/rng.js';
import { quantize } from '../../src/core/hash.js';
import { BIT } from '../../src/core/input.js';
import { CharacterController } from '../../src/physics/character.js';
import { createWeaponState, stepWeapon } from '../../src/framework/weapon.js';
import { nearMiss, humanoidParts, anyPartVisible } from '../../src/framework/humanoid.js';
import { Opponent, hidingPose } from './opponent.js';

const PHASES = ['playing', 'won', 'lost'];
const SHOT_LOG_LIMIT = 64;

export class DrillSim {
    /** `world` and `nav` are built from the loaded scene (they are immutable and shared). */
    constructor({ scene, world, nav, config, seed = 1 }) {
        this.scene = scene;
        this.world = world;
        this.config = config;
        this.seed = seed >>> 0;
        this.dt = 1 / config.hz;
        this.rng = {
            spread: new Rng(this.seed, 'spread'),
            recoil: new Rng(this.seed, 'recoil'),
            ai: new Rng(this.seed, 'ai'),
            spawn: new Rng(this.seed, 'spawn'),
        };
        this.tick = 0;
        this.time = 0;
        this.phase = 'playing';
        this.timeLeft = config.rules.duration;
        this.stats = { kills: 0, headshotKills: 0, shots: 0, hits: 0, headshots: 0, damageDealt: 0, damageTaken: 0 };
        this.score = 0;
        this.events = [];
        this.shotLog = [];
        this.shotSerial = 0;

        const spawn = scene.spawns.find((s) => s.id === 'spawn-player') || scene.spawns[0];
        this.player = new CharacterController(world);
        this.player.reset({ x: spawn.position[0], y: spawn.position[1], z: spawn.position[2] });
        this.spawnYaw = spawn.yaw || 0;
        this.yaw = this.spawnYaw;
        this.pitch = 0;
        this.health = config.player.health;
        this.weapon = createWeaponState(config.weapon);
        this.strideLeft = config.player.strideLength;
        this.lastDamage = { time: -10, yaw: 0 };

        this.opponent = new Opponent({ world, nav, covers: scene.covers, config: config.opponent, rng: this.rng.ai });
        this.opponent.deploy(this.pickSpawnCover(), 0);
    }

    get alive() { return this.health > 0; }
    eye() {
        return vec3(this.player.x, this.player.y + this.player.eyeHeight, this.player.z);
    }
    /** Where the view (and the next bullet's recoil share) points. */
    viewRecoil() {
        const f = this.config.weapon.recoil.cameraFraction;
        return { yaw: this.weapon.recoilYaw * f, pitch: this.weapon.recoilPitch * f };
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

    /** Advances one tick from a command (see core/input.js). */
    step(command) {
        const { config } = this;
        const dt = this.dt;
        this.tick++;
        this.time += dt;
        this.events = [];

        if (this.phase !== 'playing') {
            // let the last animation finish; nothing else changes
            this.opponent.step(dt, this.time, this.playerVolume(), false).forEach((e) => this.events.push(e));
            return this.events;
        }

        this.yaw = command.yaw;
        this.pitch = command.pitch;
        this.movePlayer(command, dt);
        this.stepGun(command, dt);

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
        return this.events;
    }

    playerVolume() {
        const p = this.player;
        return { x: p.x, y: p.y, z: p.z, height: p.height, alive: this.alive && this.phase === 'playing' };
    }

    movePlayer(command, dt) {
        const cfg = this.config.player;
        const held = command.held;
        const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
        const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
        const wishX = rx * command.moveX + fx * command.moveY;
        const wishZ = rz * command.moveX + fz * command.moveY;
        const crouching = (held & BIT.crouch) !== 0;
        let speed = (held & BIT.walk) !== 0 ? cfg.walkSpeed : cfg.runSpeed;
        if (crouching || this.player.crouch > 0.5) speed = cfg.crouchSpeed;
        if (this.weapon.adsT > 0.5) speed *= cfg.adsSpeedScale;

        const before = { x: this.player.x, z: this.player.z };
        const events = this.player.step({ wishX, wishZ, maxSpeed: speed, jump: (command.pressed & BIT.jump) !== 0, crouch: crouching }, dt);
        for (const e of events) this.events.push({ ...e, type: e.type === 'land' ? 'land' : e.type, player: true });
        this.separate();

        if (this.player.grounded) {
            this.strideLeft -= Math.hypot(this.player.x - before.x, this.player.z - before.z);
            if (this.strideLeft <= 0) {
                this.strideLeft += cfg.strideLength;
                const quiet = (held & BIT.walk) !== 0 || this.player.crouch > 0.5;
                this.events.push({ type: 'step', surface: this.player.surface, quiet, player: true });
            }
        }
    }

    /** The two bodies never share space (a shot fired from inside a unit would hit its head). */
    separate() {
        const p = this.player, o = this.opponent.body;
        if (!this.opponent.alive || p.y >= o.y + o.height || o.y >= p.y + p.height) return;
        const reach = p.params.radius + o.params.radius;
        let dx = p.x - o.x, dz = p.z - o.z;
        const distance = Math.hypot(dx, dz);
        if (distance >= reach) return;
        if (distance > 1e-6) { dx /= distance; dz /= distance; } else { dx = Math.sin(this.yaw); dz = Math.cos(this.yaw); }
        p.x = o.x + dx * reach;
        p.z = o.z + dz * reach;
        const into = p.vx * dx + p.vz * dz;
        if (into < 0) { p.vx -= dx * into; p.vz -= dz * into; }
        p.depenetrate(); // the walls still hold
        const gap = Math.hypot(p.x - o.x, p.z - o.z);
        if (gap >= reach - 1e-3) return;
        // pinned against one, the player cannot give way, so the unit does
        const ux = gap > 1e-6 ? (o.x - p.x) / gap : -dx, uz = gap > 1e-6 ? (o.z - p.z) / gap : -dz;
        o.x += ux * (reach - gap);
        o.z += uz * (reach - gap);
        o.depenetrate();
        this.opponent.updateParts();
    }

    stepGun(command, dt) {
        const def = this.config.weapon;
        const p = this.player;
        const ctx = {
            time: this.time,
            pressed: (command.pressed & BIT.fire) !== 0,
            held: (command.held & BIT.fire) !== 0,
            ads: (command.held & BIT.ads) !== 0,
            reload: (command.pressed & BIT.reload) !== 0,
            speed: p.horizontalSpeed,
            runSpeed: this.config.player.runSpeed,
            airborne: !p.grounded,
            crouch: p.crouch,
            aimYaw: this.yaw,
            aimPitch: this.pitch,
            pressAim: command.fire,
            canAct: this.alive,
            rng: this.rng.spread,
            recoilRng: this.rng.recoil,
        };
        const result = stepWeapon(def, this.weapon, ctx, dt);
        for (const e of result.events) this.events.push(e);
        if (result.shot) this.resolveShot(result.shot, command);
        else if (result.refusal) this.logShot({ refused: result.refusal, command });
    }

    resolveShot(shot, command) {
        const def = this.config.weapon;
        const eye = this.eye();
        const wall = this.world.raycast(eye, shot.dir, def.range);
        const maxT = wall ? wall.t : def.range;
        const hit = this.opponent.hitTest(eye, shot.dir, maxT);
        this.stats.shots++;

        const end = hit ? hit.t : maxT;
        const point = vec3(eye.x + shot.dir.x * end, eye.y + shot.dir.y * end, eye.z + shot.dir.z * end);
        let damage = 0, killed = false;
        const record = { shot, command, eye, point, first: null, result: 'miss' };

        if (hit) {
            const zone = hit.part.zone;
            const multiplier = zone === 'head' ? def.headMultiplier : zone === 'limb' ? def.limbMultiplier : 1;
            damage = Math.round(def.damage * multiplier);
            const dealt = Math.min(damage, this.opponent.health);
            killed = this.opponent.takeDamage(damage, this.config.rules.respawnDelay);
            this.stats.hits++;
            this.stats.damageDealt += dealt;
            if (zone === 'head') this.stats.headshots++;
            this.score += 10;
            record.first = { kind: 'opponent', name: hit.part.name, distance: hit.t };
            record.result = zone === 'head' ? 'head' : zone === 'limb' ? 'limb' : 'body';
            this.events.push({ type: 'hit', zone, damage, killed, point });
            if (killed) this.registerKill(zone === 'head');
        } else if (wall) {
            record.first = { kind: 'world', name: wall.collider.id, material: wall.collider.material, distance: wall.t };
            this.events.push({ type: 'impact', point, normal: { x: wall.nx, y: wall.ny, z: wall.nz }, material: wall.collider.material });
        } else {
            record.first = { kind: 'none', distance: def.range };
        }
        if (!hit && this.opponent.alive) {
            // would the ray have hit the opponent without the wall in front of it?
            const beyond = wall ? this.opponent.hitTest(eye, shot.dir, def.range) : null;
            if (beyond) {
                record.result = 'blocked';
                record.blocked = { by: wall.collider.id, at: wall.t, zone: beyond.part.zone, targetAt: beyond.t };
            } else {
                record.nearMiss = nearMiss(this.opponent.parts, eye, shot.dir, def.range);
            }
        }
        record.damage = damage;
        record.killed = killed;
        this.events.push({ type: 'shot', from: eye, to: point, dir: shot.dir, hit: !!hit });
        this.logShot(record);
    }

    /** Keeps what the shot inspector needs. Not part of the simulation state. */
    logShot(entry) {
        const { shot, command, refused } = entry;
        const w = this.weapon;
        const def = this.config.weapon;
        const record = {
            serial: ++this.shotSerial,
            tick: this.tick,
            time: this.time,
            inputMs: command.fire ? command.fire.ms : command.endMs,
            tickEndMs: command.endMs,
            source: command.fire ? 'press' : 'held',
            // as it was when the trigger was pulled: a shot's own round and cooldown not yet counted
            readiness: {
                ammo: shot ? w.ammo + 1 : w.ammo,
                cooldownMs: shot ? 0 : Math.max(0, Math.round((w.nextShotTime - this.time) * 1000)),
                reloading: !shot && refused !== 'empty' && !!w.reload,
                ads: Math.round(w.adsT * 100) / 100,
                refused: refused || null,
            },
            magazine: def.magazine,
        };
        if (shot) {
            record.aim = { yaw: shot.aimYaw, pitch: shot.aimPitch };
            record.recoil = { yaw: shot.recoilYaw, pitch: shot.recoilPitch };
            record.spread = { degrees: shot.spreadDeg, u: shot.spreadU, v: shot.spreadV, sprayIndex: shot.sprayIndex };
            record.dir = shot.dir;
            record.origin = entry.eye;
            record.point = entry.point;
            record.first = entry.first;
            record.result = entry.result;
            record.damage = entry.damage;
            record.killed = entry.killed;
            record.blocked = entry.blocked || null;
            record.nearMiss = entry.nearMiss || null;
            record.parts = this.opponent.alive || entry.killed ? this.opponent.parts.map(copyPart) : [];
        } else {
            record.result = 'refused';
        }
        this.shotLog.push(record);
        if (this.shotLog.length > SHOT_LOG_LIMIT) this.shotLog.shift();
    }

    registerKill(head) {
        this.stats.kills++;
        this.score += 1000;
        if (head) { this.stats.headshotKills++; this.score += this.config.opponent.headshotBonus; }
        this.health = Math.min(this.config.player.health, this.health + this.config.rules.healthPerKill);
        this.events.push({ type: 'kill', head });
    }

    hurtPlayer(e) {
        const damage = Math.min(e.damage, this.health);
        this.health -= damage;
        this.stats.damageTaken += damage;
        const dx = e.from.x - this.player.x, dz = e.from.z - this.player.z;
        this.lastDamage = { time: this.time, yaw: Math.atan2(-dx, -dz) };
        this.events.push({ type: 'hurt', damage, head: e.head, fromYaw: this.lastDamage.yaw });
        if (this.health <= 0) this.events.push({ type: 'down' });
    }

    finish(result) {
        this.phase = result;
        const s = this.stats;
        const accuracy = s.shots ? s.hits / s.shots : 0;
        if (result === 'won') this.score += Math.round(this.timeLeft * 25 + accuracy * 1500);
        this.score = Math.max(0, this.score - s.damageTaken * 2);
        this.events.push({ type: 'finish', result });
    }

    /** Quantized state for replay checks (integers only). */
    stateVector() {
        const p = this.player, w = this.weapon;
        const values = [
            this.tick, PHASES.indexOf(this.phase), ...p.getState(), this.yaw, this.pitch, this.health,
            w.ammo, w.nextShotTime, w.lastShotTime < -1e8 ? -1 : w.lastShotTime, w.sprayIndex, w.recoilPitch, w.recoilYaw, w.adsT,
            w.reload ? w.reload.elapsed : -1,
            ...this.opponent.stateValues(),
            this.stats.kills, this.stats.shots, this.stats.hits, this.stats.headshots, this.timeLeft, this.score,
        ].map((v) => quantize(v));
        for (const stream of Object.values(this.rng)) for (const word of stream.getState()) values.push(word | 0);
        return values;
    }

    stateNames() {
        const names = ['tick', 'phase', 'player.x', 'player.y', 'player.z', 'player.vx', 'player.vy', 'player.vz',
            'player.crouch', 'player.grounded', 'player.jumpBuffer', 'yaw', 'pitch', 'health',
            'ammo', 'nextShotTime', 'lastShotTime', 'sprayIndex', 'recoilPitch', 'recoilYaw', 'adsT', 'reloadElapsed',
            ...Opponent.stateNames(), 'kills', 'shots', 'hits', 'headshots', 'timeLeft', 'score'];
        for (const key of Object.keys(this.rng)) for (let i = 0; i < 4; i++) names.push(`rng.${key}${i}`);
        return names;
    }

    accuracy() {
        return this.stats.shots ? this.stats.hits / this.stats.shots : 0;
    }
}

function copyPart(p) {
    const c = { name: p.name, zone: p.zone, material: p.material, shape: p.shape, r: p.r };
    if (p.a) { c.a = { ...p.a }; c.b = { ...p.b }; }
    if (p.c) c.c = { ...p.c };
    if (p.half) { c.half = { ...p.half }; c.q = { ...p.q }; }
    return c;
}

export function aimError(yaw, pitch, from, to) {
    const dir = directionFromAngles(vec3(), yaw, pitch);
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    return Math.acos(clamp((dir.x * dx + dir.y * dy + dz * dir.z) / len, -1, 1)) / DEG;
}
