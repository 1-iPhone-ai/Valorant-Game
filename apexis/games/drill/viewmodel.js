// The Kestrel KS-9 in the player's hands, built from parts in camera space (x right, y up,
// -z forward), with its animation: raise, aim down sights, kick, bob, sway, reload.

import { quat, quatFromAxisAngle, quatMultiply, quatRotate, clamp, lerp, smoothstep, vec3 } from '../../src/core/math.js';

const AXIS_X = { x: 1, y: 0, z: 0 }, AXIS_Y = { x: 0, y: 1, z: 0 }, AXIS_Z = { x: 0, y: 0, z: 1 };
const HIP = vec3(0.145, -0.166, -0.5);
const SIGHT = vec3(0, 0.093, -0.035); // the reticle dot, in gun space
const ADS_DEPTH = -0.4;
const MUZZLE = vec3(0, 0.01, -0.41);

const box = (name, c, half, material, pitch = 0) => ({ name, shape: 'box', c, half, material, pitch });
const capsule = (name, a, b, r, material) => ({ name, shape: 'capsule', a, b, r, material });
const p = vec3;

const BODY = [
    box('receiver', p(0, 0, 0), p(0.027, 0.044, 0.155), 'gun-body'),
    box('rail', p(0, 0.05, -0.02), p(0.013, 0.007, 0.17), 'gun-grip'),
    box('handguard', p(0, -0.004, -0.225), p(0.025, 0.031, 0.072), 'gun-grip'),
    capsule('barrel', p(0, 0.01, -0.16), p(0, 0.01, -0.37), 0.011, 'gun-body'),
    box('brake', p(0, 0.01, -0.385), p(0.017, 0.017, 0.022), 'gun-body'),
    box('strip-r', p(0.0278, 0.012, -0.04), p(0.0015, 0.005, 0.09), 'gun-accent'),
    box('strip-l', p(-0.0278, 0.012, -0.04), p(0.0015, 0.005, 0.09), 'gun-accent'),
    box('grip', p(0, -0.075, 0.072), p(0.016, 0.043, 0.023), 'gun-grip', 0.28),
    box('trigger-guard', p(0, -0.055, 0.035), p(0.004, 0.004, 0.03), 'gun-body'),
    capsule('buffer', p(0, 0.012, 0.15), p(0, 0.012, 0.22), 0.016, 'gun-body'),
    box('stock', p(0, -0.014, 0.235), p(0.019, 0.038, 0.04), 'gun-grip'),
    box('sight-base', p(0, 0.063, -0.025), p(0.018, 0.007, 0.03), 'gun-body'),
    box('sight-left', p(-0.0205, 0.092, -0.035), p(0.0026, 0.023, 0.006), 'gun-body'),
    box('sight-right', p(0.0205, 0.092, -0.035), p(0.0026, 0.023, 0.006), 'gun-body'),
    box('sight-top', p(0, 0.1176, -0.035), p(0.023, 0.0026, 0.006), 'gun-body'),
    { name: 'reticle', shape: 'sphere', c: SIGHT, r: 0.0017, material: 'gun-accent' },
];

const RIGHT_HAND = [
    box('glove-r', p(0.006, -0.068, 0.078), p(0.027, 0.032, 0.03), 'glove', 0.25),
    box('thumb-r', p(-0.02, -0.042, 0.055), p(0.008, 0.01, 0.024), 'glove'),
    capsule('arm-r', p(0.018, -0.095, 0.11), p(0.11, -0.25, 0.4), 0.034, 'sleeve'),
];
const LEFT_HAND = [
    box('glove-l', p(-0.016, -0.04, -0.21), p(0.028, 0.018, 0.036), 'glove'),
    box('fingers-l', p(0.022, -0.03, -0.215), p(0.008, 0.018, 0.028), 'glove'),
    capsule('arm-l', p(-0.035, -0.058, -0.19), p(-0.25, -0.25, 0.08), 0.029, 'sleeve'),
];
const MAGAZINE = [
    box('magazine', p(0, -0.096, -0.028), p(0.0155, 0.055, 0.027), 'gun-body', -0.13),
    box('mag-base', p(0, -0.153, -0.036), p(0.018, 0.006, 0.031), 'gun-accent', -0.13),
];
const HANDLE = [box('charging-handle', p(0.034, 0.028, 0.06), p(0.008, 0.006, 0.012), 'gun-accent')];

export function createViewmodelState() {
    return { raise: 0, kickZ: 0, kickPitch: 0, phase: 0, bob: 0, swayX: 0, swayY: 0, dip: 0 };
}

export function viewmodelShot(state, adsT) {
    state.kickZ = Math.min(0.06, state.kickZ + lerp(0.032, 0.014, adsT));
    state.kickPitch = Math.min(0.14, state.kickPitch + lerp(0.07, 0.016, adsT));
}

export function viewmodelLand(state, speed) {
    state.dip = Math.min(0.05, speed * 0.006);
}

/** speed (m/s), grounded, yawRate and pitchRate (rad/s). */
export function updateViewmodel(state, dt, { speed, grounded, yawRate, pitchRate }) {
    state.raise = Math.min(1, state.raise + dt / 0.35);
    const settle = Math.exp(-16 * dt);
    state.kickZ *= settle;
    state.kickPitch *= settle;
    state.dip *= Math.exp(-9 * dt);
    const moving = grounded ? clamp(speed / 5.4, 0, 1) : 0;
    state.bob = lerp(state.bob, moving, 1 - Math.exp(-8 * dt));
    state.phase += dt * (6.2 + 3 * moving) * (moving > 0.05 ? 1 : 0);
    const k = 1 - Math.exp(-12 * dt);
    state.swayX = lerp(state.swayX, clamp(yawRate * 0.004, -0.018, 0.018), k);
    state.swayY = lerp(state.swayY, clamp(-pitchRate * 0.004, -0.014, 0.014), k);
}

const ramp = (a, b, t) => smoothstep(a, b, t);

/**
 * Returns {parts, muzzle} in camera space. `aim` = {yaw, pitch} is the direction of the next
 * shot relative to the view, so that in ADS the dot sits where the bullet goes.
 */
export function viewmodelParts(state, { adsT, reload, aim, worldFovY, viewFovY }) {
    const ads = smoothstep(0, 1, adsT);
    const hipWeight = 1 - ads;
    const position = vec3(
        lerp(HIP.x, -SIGHT.x, ads),
        lerp(HIP.y, -SIGHT.y, ads),
        lerp(HIP.z, ADS_DEPTH, ads),
    );

    // bob, sway and landing dip fade out while aiming: fully aimed, the dot must mark the shot
    const calm = 1 - ads;
    position.x += (Math.sin(state.phase) * 0.0075 * state.bob + state.swayX) * calm;
    position.y += (-Math.abs(Math.cos(state.phase)) * 0.008 * state.bob + state.swayY - state.dip) * calm;
    position.y -= (1 - smoothstep(0, 1, state.raise)) * 0.22;
    position.z += state.kickZ;

    let pitch = state.kickPitch + (1 - state.raise) * -0.5;
    let yaw = 0.028 * hipWeight;
    let roll = -0.03 * hipWeight;

    // reload: tip the gun, drop the old magazine, seat the new one, rack it if it was empty
    let magOffset = 0, magVisible = true, handToMag = 0, handle = 0;
    if (reload) {
        const t = clamp(reload.elapsed / reload.duration, 0, 1);
        const tilt = ramp(0, 0.14, t) * (1 - ramp(0.84, 1, t));
        pitch += 0.22 * tilt;
        roll += 0.55 * tilt;
        yaw += 0.12 * tilt;
        position.x -= 0.035 * tilt * hipWeight;
        position.y -= 0.02 * tilt;
        const commit = reload.commitAt / reload.duration;
        if (t > 0.16 && t < 0.4) { magOffset = ramp(0.16, 0.4, t) * 0.32; }
        else if (t >= 0.4 && t < commit - 0.16) magVisible = false;
        else if (t >= commit - 0.16 && t < commit) magOffset = (1 - ramp(commit - 0.16, commit, t)) * 0.26;
        handToMag = ramp(0.08, 0.18, t) * (1 - ramp(commit, commit + 0.1, t));
        if (reload.empty) handle = ramp(0.76, 0.84, t) * (1 - ramp(0.86, 0.9, t));
    }

    // in ADS, shift the gun so the dot marks the next shot, in the view's own projection
    if (ads > 0 && aim) {
        const scale = Math.tan(viewFovY / 2) / Math.tan(worldFovY / 2);
        const depth = -(position.z + SIGHT.z); // the kick moves the dot closer
        position.x += -Math.tan(aim.yaw) * depth * scale * ads;
        position.y += Math.tan(aim.pitch) * depth * scale * ads;
    }

    const q = quatFromAxisAngle(quat(), AXIS_Y, yaw);
    quatMultiply(q, q, quatFromAxisAngle(quat(), AXIS_X, pitch));
    quatMultiply(q, q, quatFromAxisAngle(quat(), AXIS_Z, roll));
    const pivot = vec3(SIGHT.x * ads, SIGHT.y * ads, SIGHT.z * ads); // rotate about the dot when aiming
    const place = (local, offset) => {
        const r = quatRotate(vec3(), q, vec3(local.x - pivot.x + (offset?.x || 0), local.y - pivot.y + (offset?.y || 0), local.z - pivot.z + (offset?.z || 0)));
        return vec3(position.x + pivot.x + r.x, position.y + pivot.y + r.y, position.z + pivot.z + r.z);
    };

    const parts = [];
    const add = (part, offset) => {
        if (part.shape === 'capsule') parts.push({ ...part, a: place(part.a, offset), b: place(part.b, offset) });
        else if (part.shape === 'sphere') parts.push({ ...part, c: place(part.c, offset) });
        else {
            const local = part.pitch ? quatFromAxisAngle(quat(), AXIS_X, part.pitch) : quat();
            parts.push({ ...part, c: place(part.c, offset), q: quatMultiply(quat(), q, local) });
        }
    };
    for (const part of BODY) add(part);
    for (const part of RIGHT_HAND) add(part);
    const magShift = { x: 0, y: -magOffset, z: magOffset * 0.15 };
    if (magVisible) for (const part of MAGAZINE) add(part, magShift);
    const hand = { x: 0.012 * handToMag, y: (-0.075 - magOffset) * handToMag, z: 0.17 * handToMag };
    for (const part of LEFT_HAND) add(part, part.name === 'arm-l' ? { x: hand.x * 0.6, y: hand.y * 0.5, z: hand.z * 0.4 } : hand);
    for (const part of HANDLE) add(part, { x: 0, y: 0, z: handle * 0.06 });

    return { parts, muzzle: place(MUZZLE) };
}
