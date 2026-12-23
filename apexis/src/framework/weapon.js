// Data-driven hitscan weapon: cadence, magazine, reload with a commit point, aim down sights,
// recoil pattern with recovery, and spread. Browser-free; a game supplies the numbers.
//
// Time is simulation time in seconds. Shots that are due between ticks keep their schedule, so
// the average rate of fire is exact at any tick rate.

import { clamp, lerp, DEG, directionFromAngles, vec3 } from '../core/math.js';

export function createWeaponState(def) {
    return {
        ammo: def.magazine,
        nextShotTime: 0,
        lastShotTime: -1e9,
        sprayIndex: 0,
        recoilPitch: 0,
        recoilYaw: 0,
        adsT: 0,
        reload: null, // {elapsed, duration, commitAt, committed, empty}
        shots: 0,
    };
}

/** Kick (radians) for the n-th bullet of a spray: the pattern, then its tail repeated. */
export function patternKick(def, n) {
    const p = def.recoil.pattern;
    const tail = def.recoil.loopFrom ?? Math.max(0, p.length - 6);
    const i = n < p.length ? n : tail + ((n - tail) % (p.length - tail));
    return { pitch: p[i][0] * DEG, yaw: p[i][1] * DEG };
}

/** Spread cone half-angle in degrees for the current state. */
export function spreadDegrees(def, w, ctx) {
    const s = def.spread;
    const ads = w.adsT;
    let deg = lerp(s.hip, s.ads, ads);
    const fraction = clamp((ctx.speed - s.accurateSpeed) / Math.max(0.01, ctx.runSpeed - s.accurateSpeed), 0, 1);
    deg += s.move * fraction * lerp(1, s.adsMoveScale, ads);
    if (ctx.airborne) deg += s.air;
    deg *= lerp(1, s.crouchScale, ctx.crouch);
    deg += Math.min(s.bloomMax, s.bloomPerShot * w.sprayIndex) * lerp(1, s.adsBloomScale, ads);
    return deg;
}

/**
 * One tick. ctx: {time, pressed, held, ads, reload, speed, runSpeed, airborne, crouch,
 * aimYaw, aimPitch, pressAim, canAct, rng, recoilRng}. Returns {shot, events, refusal}.
 */
export function stepWeapon(def, w, ctx, dt) {
    const events = [];
    let refusal = null;

    if (w.reload) {
        const r = w.reload;
        r.elapsed += dt;
        if (!r.committed && r.elapsed >= r.commitAt - 1e-9) {
            r.committed = true;
            w.ammo = def.magazine;
            events.push({ type: 'reloadCommit' });
        }
        if (r.elapsed >= r.duration - 1e-9) {
            w.reload = null;
            events.push({ type: 'reloadDone' });
        }
    }

    // recover once the trigger has rested longer than the recovery delay
    const rest = ctx.time - w.lastShotTime;
    if (rest > def.recoil.recoveryDelay) {
        const k = Math.exp(-def.recoil.recoveryRate * dt);
        w.recoilPitch *= k;
        w.recoilYaw *= k;
        if (Math.abs(w.recoilPitch) < 1e-6) w.recoilPitch = 0;
        if (Math.abs(w.recoilYaw) < 1e-6) w.recoilYaw = 0;
        w.sprayIndex = Math.max(0, w.sprayIndex - def.recoil.sprayDecay * dt);
    }

    const adsTarget = ctx.ads && !w.reload && ctx.canAct ? 1 : 0;
    const adsStep = dt / def.adsTime;
    w.adsT = adsTarget > w.adsT ? Math.min(adsTarget, w.adsT + adsStep) : Math.max(adsTarget, w.adsT - adsStep);

    if (ctx.canAct && ctx.reload && !w.reload && w.ammo < def.magazine) startReload(def, w, events);

    const wantsShot = ctx.canAct && (ctx.pressed || (def.automatic && ctx.held));
    let shot = null;
    if (wantsShot) {
        if (w.reload && ctx.pressed && w.ammo > 0) {
            w.reload = null; // a fresh trigger pull cancels the reload
            events.push({ type: 'reloadCancel' });
        }
        if (w.reload) {
            if (ctx.pressed) refusal = 'reloading';
        } else if (w.ammo <= 0) {
            if (ctx.pressed) { refusal = 'empty'; events.push({ type: 'dryFire' }); }
            startReload(def, w, events);
        } else if (ctx.time < w.nextShotTime - 1e-6) {
            if (ctx.pressed) refusal = 'cooldown';
        } else {
            shot = fire(def, w, ctx, dt);
        }
    }
    return { shot, events, refusal };
}

function startReload(def, w, events) {
    const empty = w.ammo === 0;
    const duration = empty ? def.reload.emptyTime : def.reload.time;
    w.reload = { elapsed: 0, duration, commitAt: duration * def.reload.commitFraction, committed: false, empty };
    events.push({ type: 'reloadStart', empty });
}

function fire(def, w, ctx, dt) {
    const spreadDeg = spreadDegrees(def, w, ctx);
    const usePress = ctx.pressed && ctx.pressAim;
    const aimYaw = usePress ? ctx.pressAim.yaw : ctx.aimYaw;
    const aimPitch = usePress ? ctx.pressAim.pitch : ctx.aimPitch;

    // uniform sample over the disk of the cone's cross-section
    const u = ctx.rng.next(), v = ctx.rng.next();
    const radius = Math.sqrt(u) * Math.tan(spreadDeg * DEG);
    const theta = v * Math.PI * 2;

    const yaw = aimYaw + w.recoilYaw, pitch = aimPitch + w.recoilPitch;
    const dir = directionFromAngles(vec3(), yaw, pitch);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw); // view right
    const ux = Math.sin(yaw) * Math.sin(pitch), uy = Math.cos(pitch), uz = Math.cos(yaw) * Math.sin(pitch); // view up
    const a = radius * Math.cos(theta), b = radius * Math.sin(theta);
    dir.x += rx * a + ux * b;
    dir.y += uy * b;
    dir.z += rz * a + uz * b;
    const len = Math.hypot(dir.x, dir.y, dir.z);
    dir.x /= len; dir.y /= len; dir.z /= len;

    const shot = {
        index: w.shots,
        sprayIndex: Math.floor(w.sprayIndex),
        aimYaw, aimPitch,
        recoilYaw: w.recoilYaw, recoilPitch: w.recoilPitch,
        spreadDeg, spreadU: u, spreadV: v,
        dir,
        pressed: !!ctx.pressed,
    };

    // this bullet's kick moves where the next one goes
    const kick = patternKick(def, Math.floor(w.sprayIndex));
    const jitter = ctx.recoilRng ? ctx.recoilRng.range(1 - def.recoil.jitter, 1 + def.recoil.jitter) : 1;
    const scale = lerp(1, def.recoil.adsScale, w.adsT) * lerp(1, def.recoil.crouchScale, ctx.crouch) * jitter;
    w.recoilPitch += kick.pitch * scale;
    w.recoilYaw += kick.yaw * scale;
    w.sprayIndex = Math.min(def.magazine, w.sprayIndex + 1);

    w.ammo -= 1;
    w.shots += 1;
    const interval = def.fireInterval;
    // a shot due between ticks keeps its place on the schedule; anything later starts a new one
    const onSchedule = w.shots > 1 && ctx.time - w.nextShotTime < dt + 1e-6;
    w.nextShotTime = onSchedule ? w.nextShotTime + interval : ctx.time + interval;
    w.lastShotTime = ctx.time;
    return shot;
}
