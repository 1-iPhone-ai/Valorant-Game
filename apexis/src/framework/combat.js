// The authoritative core of a first-person combat simulation: the player, the weapon, shots
// resolved against the world, units and props, the shot log, and damage. A game extends it with
// its units, rules and score. Advanced one fixed tick at a time from input commands;
// browser-free and deterministic.
//
// A unit provides {body, alive, health, parts, hitTest(origin, dir, maxT), takeDamage(amount,
// respawnDelay), updateParts(), eye()}. Props are a physics/rigid.js BodySet.
//
// Presentation code reads this state and the events of the last tick; it never writes it.

import { vec3, directionFromAngles } from '../core/math.js';
import { Rng } from '../core/rng.js';
import { quantize } from '../core/hash.js';
import { BIT } from '../core/input.js';
import { CharacterController } from '../physics/character.js';
import { createWeaponState, stepWeapon } from './weapon.js';
import { nearMiss, anyPartVisible } from './humanoid.js';

export const PHASES = ['playing', 'won', 'lost'];
const SHOT_LOG_LIMIT = 64;
const HIT_POINTS = 10;

export class CombatSim {
    /** `world` is built from the loaded scene. config: {hz, player, weapon, rules}. */
    constructor({ scene, world, config, seed = 1 }) {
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
        this.units = [];
        this.props = null;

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

    /** Advances one tick from a command (see core/input.js). */
    step(command) {
        const dt = this.dt;
        this.tick++;
        this.time += dt;
        this.events = [];

        if (this.phase !== 'playing') {
            this.aftermath(dt); // let the last animations finish; nothing else changes
            return this.events;
        }

        this.yaw = command.yaw;
        this.pitch = command.pitch;
        this.movePlayer(command, dt);
        this.stepGun(command, dt);
        this.stepGame(command, dt);
        return this.events;
    }

    /** Game hooks: the units, props and rules of a tick; and what still moves after the end. */
    stepGame() {}
    aftermath() {}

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
        for (const e of events) this.events.push({ ...e, player: true });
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

    /** No two bodies share space (a shot fired from inside a unit would hit its head). */
    separate() {
        for (const unit of this.units) this.separateUnit(unit);
    }

    separateUnit(unit) {
        const p = this.player, o = unit.body;
        if (!unit.alive || p.y >= o.y + o.height || o.y >= p.y + p.height) return;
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
        unit.updateParts();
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

    /** The nearest living unit a ray reaches within maxT: {t, part, unit} or null. */
    hitUnits(origin, dir, maxT) {
        let best = null;
        for (const unit of this.units) {
            const hit = unit.hitTest(origin, dir, best ? best.t : maxT);
            if (hit && (!best || hit.t < best.t)) best = { t: hit.t, part: hit.part, unit };
        }
        return best;
    }

    /** The living unit in view that a ray passed closest to: {unit, miss} or null. */
    closestUnit(origin, dir, maxT) {
        let best = null;
        for (const unit of this.units) {
            if (!unit.alive || !anyPartVisible(this.world, origin, unit.parts)) continue;
            const miss = nearMiss(unit.parts, origin, dir, maxT);
            if (miss && (!best || miss.gap < best.miss.gap)) best = { unit, miss };
        }
        return best;
    }

    resolveShot(shot, command) {
        const def = this.config.weapon;
        const eye = this.eye();
        const dir = shot.dir;
        const wall = this.world.raycast(eye, dir, def.range);
        let maxT = wall ? wall.t : def.range;
        const prop = this.props ? this.props.raycast(eye, dir, maxT) : null;
        if (prop) maxT = prop.t;
        const hit = this.hitUnits(eye, dir, maxT);
        this.stats.shots++;

        const end = hit ? hit.t : maxT;
        const point = vec3(eye.x + dir.x * end, eye.y + dir.y * end, eye.z + dir.z * end);
        let damage = 0, killed = false;
        const record = { shot, command, eye, point, first: null, result: 'miss', unit: null };

        if (hit) {
            const zone = hit.part.zone;
            const multiplier = zone === 'head' ? def.headMultiplier : zone === 'limb' ? def.limbMultiplier : 1;
            damage = Math.round(def.damage * multiplier);
            const dealt = Math.min(damage, hit.unit.health);
            killed = hit.unit.takeDamage(damage, this.config.rules.respawnDelay);
            this.stats.hits++;
            this.stats.damageDealt += dealt;
            if (zone === 'head') this.stats.headshots++;
            this.score += HIT_POINTS;
            record.unit = hit.unit;
            record.first = { kind: 'opponent', name: hit.part.name, distance: hit.t };
            record.result = zone === 'head' ? 'head' : zone === 'limb' ? 'limb' : 'body';
            this.events.push({ type: 'hit', zone, damage, killed, point, unit: hit.unit });
            if (killed) this.registerKill(zone === 'head', hit.unit);
        } else if (prop) {
            const push = def.impulse ?? 60; // kg m/s
            this.props.impulse(prop.body, dir.x * push, Math.max(0, dir.y) * push, dir.z * push, 'player');
            record.first = { kind: 'prop', name: prop.body.id, distance: prop.t };
            record.result = 'prop';
            this.events.push({ type: 'impact', point, normal: { x: prop.nx, y: prop.ny, z: prop.nz }, material: 'metal', prop: prop.body });
        } else if (wall) {
            record.first = { kind: 'world', name: wall.collider.id, material: wall.collider.material, distance: wall.t };
            this.events.push({ type: 'impact', point, normal: { x: wall.nx, y: wall.ny, z: wall.nz }, material: wall.collider.material });
        } else {
            record.first = { kind: 'none', distance: def.range };
        }
        if (!hit && this.units.some((u) => u.alive)) {
            // would the ray have hit a unit without the cover in front of it?
            const beyond = wall || prop ? this.hitUnits(eye, dir, def.range) : null;
            if (beyond) {
                record.result = 'blocked';
                record.blocked = { by: record.first.name, at: maxT, zone: beyond.part.zone, targetAt: beyond.t };
                record.unit = beyond.unit;
            } else {
                // along the whole range: cover in front of a unit in view is for the inspector to say
                const near = this.closestUnit(eye, dir, def.range);
                if (near) { record.nearMiss = near.miss; record.unit = near.unit; }
            }
        }
        record.damage = damage;
        record.killed = killed;
        this.events.push({ type: 'shot', from: eye, to: point, dir, hit: !!hit });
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
            const shown = entry.unit || this.units.find((u) => u.alive);
            record.parts = shown && (shown.alive || entry.killed) ? shown.parts.map(copyPart) : [];
            // the rest of the scene that moves, for drawing the moment again
            record.others = this.units.filter((u) => u !== shown).flatMap((u) => u.parts.map(copyPart));
            record.props = this.props ? this.props.bodies.map((b) => ({ x: b.x, y: b.y, z: b.z })) : [];
        } else {
            record.result = 'refused';
        }
        this.shotLog.push(record);
        if (this.shotLog.length > SHOT_LOG_LIMIT) this.shotLog.shift();
    }

    registerKill(head, unit) {
        this.stats.kills++;
        if (head) this.stats.headshotKills++;
        this.onKill(head, unit);
        this.events.push({ type: 'kill', head, unit });
    }

    /** Game hook: score and reward for taking a unit down. */
    onKill() {}

    /** e: {damage, from, head}. */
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
        this.score = Math.max(0, this.score + this.bonus(result) - this.stats.damageTaken * 2);
        this.events.push({ type: 'finish', result });
    }

    /** Game hook: points for how the drill ended. */
    bonus() { return 0; }

    /** Quantized state for replay checks (integers only). */
    stateVector() {
        const p = this.player, w = this.weapon;
        const values = [
            this.tick, PHASES.indexOf(this.phase), ...p.getState(), this.yaw, this.pitch, this.health,
            w.ammo, w.nextShotTime, w.lastShotTime < -1e8 ? -1 : w.lastShotTime, w.sprayIndex, w.recoilPitch, w.recoilYaw, w.adsT,
            w.reload ? w.reload.elapsed : -1,
            this.stats.kills, this.stats.shots, this.stats.hits, this.stats.headshots, this.timeLeft, this.score,
            ...this.gameState(),
        ].map((v) => quantize(v));
        for (const stream of Object.values(this.rng)) for (const word of stream.getState()) values.push(word | 0);
        return values;
    }

    stateNames() {
        const names = ['tick', 'phase', 'player.x', 'player.y', 'player.z', 'player.vx', 'player.vy', 'player.vz',
            'player.crouch', 'player.grounded', 'player.jumpBuffer', 'yaw', 'pitch', 'health',
            'ammo', 'nextShotTime', 'lastShotTime', 'sprayIndex', 'recoilPitch', 'recoilYaw', 'adsT', 'reloadElapsed',
            'kills', 'shots', 'hits', 'headshots', 'timeLeft', 'score', ...this.gameStateNames()];
        for (const key of Object.keys(this.rng)) for (let i = 0; i < 4; i++) names.push(`rng.${key}${i}`);
        return names;
    }

    /** Game hooks: the game's own state, and the names of those values. */
    gameState() { return []; }
    gameStateNames() { return []; }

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
