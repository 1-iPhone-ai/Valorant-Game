// Turns simulation state and events into what the player sees and hears: the camera, the posed
// units and props, the weapon in hand, effects, sound, rumble and the HUD. Reads the simulation only.

import { DRUM } from '../../src/physics/rigid.js';
import { vec3, lerp, clamp, smoothstep, directionFromAngles, wrapAngle, DEG, mat4, mat4Compose, mat4TransformPoint, quat, quatFromYawPitchRoll, quatSlerp } from '../../src/core/math.js';
import { spreadDegrees } from '../../src/framework/weapon.js';
import { createViewmodelState, updateViewmodel, viewmodelParts, viewmodelShot, viewmodelLand } from './viewmodel.js';

export const VIEW_FOV_Y = 50 * DEG;
const TELEPORT = 2; // metres in one tick: a respawn, not a movement

export function verticalFov(horizontalAt16By9) {
    return 2 * Math.atan(Math.tan(horizontalAt16By9 * DEG / 2) * 9 / 16);
}

const lerpVec = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });

/** A steel drum standing at {x, y, z}, as tall as the body that stops shots (physics/rigid.js). */
export function drumParts({ x, y, z }) {
    const ring = (dy) => ({ shape: 'cylinder', material: 'metal-dark', c: { x, y: y + dy, z }, r: DRUM.radius + 0.012, h: 0.05 });
    const top = DRUM.height - 0.02;
    return [
        { shape: 'cylinder', material: 'container-orange', c: { x, y: y + top / 2, z }, r: DRUM.radius - 0.005, h: top },
        ring(0.03), ring(top / 2), ring(top - 0.015),
        { shape: 'disc', material: 'metal', c: { x, y: y + top, z }, r: DRUM.radius - 0.01, h: 0.025 },
    ];
}

function blendParts(previous, current, alpha) {
    if (!previous || previous.length !== current.length) return current;
    return current.map((part, i) => {
        const before = previous[i];
        if (part.shape === 'capsule') return { ...part, a: lerpVec(before.a, part.a, alpha), b: lerpVec(before.b, part.b, alpha) };
        const c = lerpVec(before.c, part.c, alpha);
        return part.q ? { ...part, c, q: quatSlerp(quat(), before.q, part.q, alpha) } : { ...part, c };
    });
}

export class Presentation {
    constructor({ renderer, audio, effects, hud, world, config, scenario, gamepads }) {
        this.renderer = renderer;
        this.audio = audio;
        this.effects = effects;
        this.hud = hud;
        this.gamepads = gamepads;
        this.use({ scenario, world, config });
    }

    /** The arena being shown. */
    use({ scenario, world, config }) {
        this.scenario = scenario;
        this.world = world;
        this.config = config;
        this.reset(null);
    }

    reset(sim) {
        this.viewmodel = createViewmodelState();
        this.effects.clear();
        this.hud.reset();
        if (this.audio.setRoom) this.audio.setRoom(0); // no room's echo follows out of it
        this.current = sim ? this.snapshot(sim) : null;
        this.previous = this.current;
        this.pending = [];
        this.lastView = sim ? { yaw: sim.yaw, pitch: sim.pitch } : { yaw: 0, pitch: 0 };
        this.flash = null;
        this.downTime = 0;
        this.camera = null;
    }

    snapshot(sim) {
        const p = sim.player, w = sim.weapon;
        const f = this.config.weapon.recoil.cameraFraction;
        return {
            x: p.x, y: p.y, z: p.z, eye: p.eyeHeight,
            recoilYaw: w.recoilYaw * f, recoilPitch: w.recoilPitch * f, adsT: w.adsT,
            units: sim.units.map((u) => ({ parts: u.parts, x: u.body.x, z: u.body.z })),
            props: sim.props ? sim.props.bodies.map((b) => ({ x: b.x, y: b.y, z: b.z })) : [],
        };
    }

    /** The units and props between two ticks. */
    movingParts(prev, cur, alpha) {
        const parts = [];
        cur.units.forEach((u, i) => {
            const before = prev.units[i];
            const jumped = !before || Math.hypot(u.x - before.x, u.z - before.z) > TELEPORT;
            parts.push(...blendParts(jumped ? null : before.parts, u.parts, alpha));
        });
        cur.props.forEach((p, i) => {
            const before = prev.props[i] || p;
            parts.push(...drumParts(Math.hypot(p.x - before.x, p.z - before.z) > TELEPORT ? p : lerpVec(before, p, alpha)));
        });
        return parts;
    }

    /** Call after every sim.step. */
    afterTick(sim) {
        this.previous = this.current || this.snapshot(sim);
        this.current = this.snapshot(sim);
        for (const event of sim.events) this.pending.push(event);
    }

    handle(event, sim, listener) {
        const audio = this.audio, hud = this.hud, effects = this.effects;
        const occluded = (p) => !this.world.lineOfSight(listener, vec3(p.x, p.y, p.z));
        switch (event.type) {
            case 'shot': {
                viewmodelShot(this.viewmodel, sim.weapon.adsT);
                this.playerShot = event;
                audio.play('shot', { gain: 0.8 });
                if (this.gamepads) this.gamepads.vibrate(0.25, 0.55, 60);
                break;
            }
            case 'impact':
                // no bullet mark on a prop: it would hang in the air once the prop moves
                effects.impact(event.point, event.normal, surfaceOf(event.material), { mark: !event.prop });
                audio.play('impact', { position: event.point, surface: surfaceOf(event.material), occluded: occluded(event.point) });
                break;
            case 'hit': {
                const back = { x: listener.x - event.point.x, y: listener.y - event.point.y, z: listener.z - event.point.z };
                const length = Math.hypot(back.x, back.y, back.z) || 1;
                effects.impact(event.point, { x: back.x / length, y: back.y / length, z: back.z / length }, 'armor');
                hud.hit(event.killed ? 'kill' : event.zone === 'head' ? 'head' : 'body');
                audio.play(event.zone === 'head' ? 'head' : 'hit');
                break;
            }
            case 'kill': {
                const noun = this.scenario.noun === 'sentry' ? 'sentry' : 'target';
                hud.showBanner(event.head ? `Headshot: ${noun} down` : `${noun[0].toUpperCase()}${noun.slice(1)} down`);
                audio.play('kill');
                break;
            }
            case 'oppShot': {
                effects.tracer(event.from, event.to, [1, 0.5, 0.3]);
                effects.muzzle(event.from, 0.14);
                if (!event.hit && event.surface && event.normal) effects.impact(event.to, event.normal, surfaceOf(event.surface), { mark: !event.prop });
                audio.play('enemyShot', { position: event.from, occluded: occluded(event.from) });
                this.flash = { position: [event.from.x, event.from.y, event.from.z], color: [1, 0.55, 0.25], intensity: 3, radius: 6, until: this.time + 0.05 };
                break;
            }
            case 'shout':
                audio.play('shout', { position: event, occluded: occluded(event), gain: 1.3 });
                hud.showToast('Spotted', 1.4);
                break;
            case 'thud':
                audio.play('thud', { position: event, occluded: occluded(event), gain: clamp(event.speed / 5, 0.3, 1) });
                this.effects.puff({ x: event.x, y: event.y - 0.35, z: event.z }, 'concrete', Math.min(12, 3 + Math.round(event.speed * 2)));
                break;
            case 'oppStep':
                audio.play('step', { position: event, occluded: occluded(vec3(event.x, event.y + 1, event.z)), surface: 'metal', gain: 1.4 });
                break;
            case 'hurt':
                hud.damageFrom(event.fromYaw);
                audio.play('hurt');
                if (this.gamepads) this.gamepads.vibrate(0.8, 0.4, 180);
                break;
            case 'down':
                hud.showBanner('You were taken down', 2.5);
                break;
            case 'step':
                audio.play('step', { surface: surfaceOf(event.surface), quiet: event.quiet, gain: 0.55 });
                break;
            case 'jump':
                audio.play('jump');
                break;
            case 'land':
                viewmodelLand(this.viewmodel, event.speed || 0);
                if ((event.speed || 0) > 2) audio.play('land', { gain: clamp((event.speed || 0) / 8, 0.3, 1) });
                break;
            case 'recovered':
                hud.showToast('Moved you back to safe ground');
                break;
            case 'reloadStart': case 'reloadCommit': case 'reloadDone': case 'dryFire':
                audio.play(event.type);
                break;
            case 'finish':
                audio.play(event.result === 'won' ? 'win' : 'lose');
                hud.showBanner(event.result === 'won' ? this.scenario.won : this.scenario.lost, 2.5);
                break;
            default:
                break;
        }
    }

    /**
     * Draws one frame. options: {view: {yaw, pitch}, alpha, dt (0 freezes the world), hudDt, time,
     * fov (vertical, hip),
     * prompt, lines, camera (override), shotParts (override for everything that moves), showViewmodel}
     */
    frame(sim, options) {
        const { view, alpha, dt, hudDt = dt, time, fov, prompt = '', lines = null, showViewmodel = true, shotParts = null } = options;
        this.time = time;
        const config = this.config;
        const cur = this.current || this.snapshot(sim);
        const prev = this.previous || cur;
        const teleported = Math.hypot(cur.x - prev.x, cur.z - prev.z) > TELEPORT;
        const a = teleported ? 1 : alpha;
        const eyeY = lerp(prev.y + prev.eye, cur.y + cur.eye, a);
        const adsT = lerp(prev.adsT, cur.adsT, a);
        const recoil = { yaw: lerp(prev.recoilYaw, cur.recoilYaw, a), pitch: lerp(prev.recoilPitch, cur.recoilPitch, a) };

        // collapse when taken down
        this.downTime = sim.health <= 0 ? Math.min(1, this.downTime + dt / 0.7) : 0;
        const fall = smoothstep(0, 1, this.downTime);
        const zoom = lerp(1, config.weapon.adsZoom, smoothstep(0, 1, adsT));
        const fovY = 2 * Math.atan(Math.tan(fov / 2) / zoom);
        const camera = options.camera || {
            x: lerp(prev.x, cur.x, a), y: lerp(eyeY, cur.y + 0.35, fall), z: lerp(prev.z, cur.z, a),
            yaw: view.yaw + recoil.yaw, pitch: clamp(view.pitch + recoil.pitch, -1.55, 1.55),
            roll: fall * 0.5, fovY, near: 0.05, far: 200,
        };
        this.camera = camera;

        const forward = directionFromAngles(vec3(), camera.yaw, camera.pitch);
        const listener = vec3(camera.x, camera.y, camera.z);
        this.audio.setListener(listener, forward);
        // age what is already there first, so this frame's flashes and tracers are drawn fresh
        this.effects.update(dt);
        const events = this.pending.splice(0);
        for (const event of events) this.handle(event, sim, listener);
        if (this.audio.setRoom) this.audio.setRoom(roomAt(this.scenario.config.rooms, listener));

        // weapon in hand
        const speed = sim.player.horizontalSpeed;
        const yawRate = dt > 0 ? wrapAngle(view.yaw - this.lastView.yaw) / dt : 0;
        const pitchRate = dt > 0 ? (view.pitch - this.lastView.pitch) / dt : 0;
        this.lastView = { yaw: view.yaw, pitch: view.pitch };
        updateViewmodel(this.viewmodel, dt, { speed, grounded: sim.player.grounded, yawRate, pitchRate });
        let viewParts = [];
        if (showViewmodel && sim.health > 0) {
            const remaining = 1 - config.weapon.recoil.cameraFraction;
            const model = viewmodelParts(this.viewmodel, {
                adsT, reload: sim.weapon.reload, worldFovY: fovY, viewFovY: VIEW_FOV_Y,
                aim: { yaw: sim.weapon.recoilYaw * remaining, pitch: sim.weapon.recoilPitch * remaining },
            });
            viewParts = model.parts;
            if (this.playerShot) this.showPlayerShot(camera, model.muzzle, this.playerShot, time);
        }
        this.playerShot = null;

        const flash = this.flash && this.flash.until > time ? this.flash : null;
        const parts = shotParts || this.movingParts(prev, cur, alpha);
        this.renderer.render({ camera, time, parts, viewParts, effects: this.effects, lines, flash, viewFovY: VIEW_FOV_Y });
        this.updateHud(sim, camera, adsT, prompt, hudDt);
    }

    showPlayerShot(camera, muzzle, shot, time) {
        const q = quatFromYawPitchRoll(quat(), camera.yaw, camera.pitch, camera.roll || 0);
        const world = mat4Compose(mat4(), camera.x, camera.y, camera.z, q, 1, 1, 1);
        // the weapon is drawn with its own field of view: match its on-screen position
        const k = Math.tan(camera.fovY / 2) / Math.tan(VIEW_FOV_Y / 2);
        const from = mat4TransformPoint(vec3(), world, vec3(muzzle.x * k, muzzle.y * k, muzzle.z));
        this.effects.tracer(from, shot.to);
        this.effects.muzzle(mat4TransformPoint(vec3(), world, muzzle), 0.035, true);
        this.flash = { position: [from.x, from.y, from.z], color: [1, 0.68, 0.34], intensity: 4, radius: 7, until: time + 0.05 };
    }

    updateHud(sim, camera, adsT, prompt, dt) {
        const w = sim.weapon, def = this.config.weapon, p = sim.player;
        const spread = spreadDegrees(def, w, {
            speed: p.horizontalSpeed, runSpeed: this.config.player.runSpeed, airborne: !p.grounded, crouch: p.crouch,
        });
        const gap = Math.tan(spread * DEG) / Math.tan(camera.fovY / 2) * (this.renderer.height / 2) / (this.renderer.pixelRatio || 1);
        this.hud.update({
            health: sim.health, maxHealth: this.config.player.health,
            ammo: w.ammo, magazine: def.magazine, weaponName: def.name,
            reload: w.reload ? w.reload.elapsed / w.reload.duration : null,
            kills: sim.stats.kills, killsToWin: this.config.rules.killsToWin, targets: this.scenario.targets,
            stealth: this.scenario.stealth ? stealthOf(sim) : null,
            timeLeft: sim.timeLeft, score: sim.score, ads: adsT,
            crosshairGap: Math.max(3, gap + 3), prompt, viewYaw: camera.yaw,
        }, dt);
    }
}

/** How exposed the player is: how lit, and the worst any sentry knows. */
export function stealthOf(sim) {
    let level = 0, alert = false;
    for (const unit of sim.units) {
        if (!unit.alive || !unit.awareness) continue;
        level = Math.max(level, unit.awareness.level);
        alert = alert || unit.awareness.alert;
    }
    return { light: sim.visibility, state: alert ? 'alert' : level >= 0.35 ? 'noticed' : 'unseen' };
}

/** How much a listener's room echoes: 0 in the open. `rooms`: [{min, max, echo}]. */
export function roomAt(rooms, p) {
    for (const room of rooms || []) {
        if (p.x >= room.min[0] && p.x <= room.max[0] && p.y >= room.min[1] && p.y <= room.max[1] && p.z >= room.min[2] && p.z <= room.max[2]) return room.echo;
    }
    return 0;
}

/** Sound and dust category of a material name. */
export function surfaceOf(material) {
    if (!material) return 'concrete';
    if (/crate|wood/.test(material)) return 'wood';
    if (/metal|grate|container|hazard|glow|gun/.test(material)) return 'metal';
    if (/armor|visor/.test(material)) return 'armor';
    return 'concrete';
}
