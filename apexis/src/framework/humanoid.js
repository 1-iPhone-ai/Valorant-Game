// Procedural humanoid: pose in, parts out. The same parts are drawn and hit-tested, so what
// you see is what a shot can hit. Browser-free.
//
// Parts are {name, zone, material, shape, ...}:
//   shape 'sphere'  {c, r}
//   shape 'capsule' {a, b, r}
//   shape 'box'     {c, half, q}
// `zone` is 'head', 'body', 'limb', or null for parts a shot passes through (the weapon).

import { quat, quatFromAxisAngle, quatMultiply, quatRotate, vec3, clamp, lerp, smoothstep } from '../core/math.js';
import { solveTwoBone } from '../anim/ik.js';
import { rayCapsule, raySphere, rayOrientedBox, closestRaySegment } from '../physics/shapes.js';

const AXIS_X = { x: 1, y: 0, z: 0 }, AXIS_Y = { x: 0, y: 1, z: 0 }, AXIS_Z = { x: 0, y: 0, z: 1 };

/**
 * pose: {x, y, z, yaw, aimPitch, crouch (0..1), walkPhase, walkBlend (0..1),
 *        strafe (-1..1), flinch (0..1), death (0..1), deathTilt (-1..1),
 *        lookYaw (how far the head is turned from the body),
 *        groundAt (x, z, rise) => surface height or null: the feet stand on it (stairs, ramps,
 *        edges) and a fallen body lies by it,
 *        solidAt (x, y, z) => whether that point is inside something: a body falls clear of it,
 *        lie (from layDown(); worked out from the pose when missing)}
 */
export function humanoidParts(pose) {
    const death = smoothstep(0, 1, clamp(pose.death || 0, 0, 1));
    const lie = death > 0 && pose.groundAt ? pose.lie || layDown(pose) : FLAT;
    return toWorld(localParts(pose, death, lie.way < 0 ? death : 0), pose, death, lie);
}

/**
 * The standing figure's parts in its own space, before any fall, turn or move. `flung` (0..1)
 * raises the arms and gun past the head, for a fall forward: held in front they would go under it.
 */
function localParts(pose, death, flung = 0) {
    const crouch = clamp(pose.crouch || 0, 0, 1);
    const flinch = clamp(pose.flinch || 0, 0, 1);
    const walk = clamp(pose.walkBlend || 0, 0, 1) * (1 - death);
    const phase = pose.walkPhase || 0;
    const pitch = clamp(pose.aimPitch || 0, -0.7, 0.7) * (1 - death);
    const look = clamp(pose.lookYaw || 0, -1.2, 1.2) * (1 - death);

    // where the feet go (swinging along the direction of travel) and the ground under each
    const strafe = clamp(pose.strafe || 0, -1, 1);
    const stride = 0.34 * walk;
    const feet = [1, -1].map((side) => {
        const swing = Math.sin(phase + (side > 0 ? 0 : Math.PI));
        const lift = Math.max(0, Math.cos(phase + (side > 0 ? 0 : Math.PI))) * 0.16 * walk;
        const x = 0.14 * side + swing * stride * strafe;
        const z = -swing * stride * (1 - Math.abs(strafe)) + side * 0.05 + (crouch > 0.5 && side < 0 ? 0.22 : 0);
        return { side, x, z, lift, ground: footing(pose, x, z) * (1 - death) };
    });
    // the hips sink as far as the lower foot needs to reach
    const hipY = lerp(0.96, 0.6, crouch) + walk * 0.025 * Math.cos(phase * 2) + Math.min(0, feet[0].ground, feet[1].ground);
    const lean = lerp(0.06, 0.38, crouch) + flinch * -0.18;
    const parts = [];

    // --- local space: x right, y up, z back (the figure faces -z)
    const at = (x, y, z) => ({ x, y, z });
    // upper body: rotate about the hips by the lean, then aim about the chest by pitch
    const chestPivot = at(0, hipY + 0.38, 0);
    const bend = (p) => {
        const y = p.y - hipY, z = p.z;
        const c = Math.cos(-lean), s = Math.sin(-lean);
        return at(p.x, hipY + y * c - z * s, y * s + z * c);
    };
    const aim = (p) => {
        const y = p.y - chestPivot.y, z = p.z - chestPivot.z;
        const c = Math.cos(pitch), s = Math.sin(pitch);
        return at(p.x, chestPivot.y + y * c - z * s, chestPivot.z + y * s + z * c);
    };
    const upper = (x, y, z) => bend(at(x, y, z));
    const aimed = (x, y, z) => bend(aim(at(x, y, z)));

    const torsoQ = quatFromAxisAngle(quat(), AXIS_X, -lean);
    const chestQ = quatMultiply(quat(), torsoQ, quatFromAxisAngle(quat(), AXIS_X, pitch * 0.5));

    parts.push({ name: 'pelvis', zone: 'body', material: 'armor', shape: 'box', c: at(0, hipY + 0.02, 0), half: at(0.17, 0.11, 0.12), q: quat() });
    parts.push({ name: 'belly', zone: 'body', material: 'armor', shape: 'box', c: upper(0, hipY + 0.2, 0), half: at(0.17, 0.1, 0.11), q: torsoQ });
    parts.push({ name: 'chest', zone: 'body', material: 'armor-light', shape: 'box', c: upper(0, hipY + 0.42, 0), half: at(0.23, 0.16, 0.14), q: chestQ });
    parts.push({ name: 'pack', zone: 'body', material: 'armor', shape: 'box', c: upper(0, hipY + 0.42, 0.19), half: at(0.14, 0.15, 0.06), q: chestQ });
    const headC = upper(0, hipY + 0.73, -0.01);
    parts.push({ name: 'neck', zone: 'body', material: 'armor', shape: 'capsule', a: upper(0, hipY + 0.55, 0), b: upper(0, hipY + 0.66, 0), r: 0.055 });
    parts.push({ name: 'head', zone: 'head', material: 'armor', shape: 'sphere', c: headC, r: 0.135 });
    // the head turns on the neck, and the visor with it
    const headQ = quatMultiply(quat(), quatFromAxisAngle(quat(), AXIS_Y, look),
        quatMultiply(quat(), torsoQ, quatFromAxisAngle(quat(), AXIS_X, pitch)));
    parts.push({ name: 'visor', zone: 'head', material: 'visor', shape: 'box', c: at(headC.x - 0.115 * Math.sin(look), headC.y + 0.01, headC.z - 0.115 * Math.cos(look)), half: at(0.1, 0.028, 0.03), q: headQ });

    // --- weapon held in front of the chest
    const fling = (p, x, y) => (flung > 0 ? at(lerp(p.x, x, flung), lerp(p.y, y, flung), lerp(p.z, 0.02, flung)) : p);
    const gunC = fling(aimed(0.09, hipY + 0.39, -0.36), 0.42, hipY + 0.6);
    const gunQ = quatMultiply(quat(), torsoQ, quatFromAxisAngle(quat(), AXIS_X, pitch + flung * Math.PI / 2));
    parts.push({ name: 'rifle', zone: null, material: 'gun-body', shape: 'box', c: gunC, half: at(0.028, 0.06, 0.3), q: gunQ });
    parts.push({ name: 'rifle-sight', zone: null, material: 'gun-accent', shape: 'box', c: fling(aimed(0.09, hipY + 0.47, -0.34), 0.42, hipY + 0.62), half: at(0.012, 0.018, 0.04), q: gunQ });
    const grip = fling(aimed(0.1, hipY + 0.33, -0.18), 0.38, hipY + 0.92);
    const fore = fling(aimed(0.07, hipY + 0.35, -0.52), -0.38, hipY + 0.92);

    // --- arms
    for (const side of [1, -1]) {
        const shoulder = upper(0.27 * side, hipY + 0.5, 0.01);
        const hand = side > 0 ? grip : fore;
        const pole = at(side * 0.8, -1, 0.4);
        const { joint: elbow, end: wrist } = solveTwoBone(shoulder, hand, 0.29, 0.3, pole);
        parts.push({ name: side > 0 ? 'shoulderR' : 'shoulderL', zone: 'limb', material: 'armor-light', shape: 'sphere', c: shoulder, r: 0.085 });
        parts.push({ name: side > 0 ? 'upperArmR' : 'upperArmL', zone: 'limb', material: 'armor', shape: 'capsule', a: shoulder, b: elbow, r: 0.058 });
        parts.push({ name: side > 0 ? 'forearmR' : 'forearmL', zone: 'limb', material: 'armor-light', shape: 'capsule', a: elbow, b: wrist, r: 0.05 });
    }

    // --- legs: knees solved by IK to reach the feet
    for (const { side, x, z, lift, ground } of feet) {
        const hip = at(0.1 * side, hipY - 0.02, 0);
        const foot = at(x, 0.09 + lift + ground, z);
        const { joint: knee, end: ankle } = solveTwoBone(hip, foot, 0.45, 0.45, at(0.1 * side, 0, -1));
        parts.push({ name: side > 0 ? 'thighR' : 'thighL', zone: 'limb', material: 'armor', shape: 'capsule', a: hip, b: knee, r: 0.082 });
        parts.push({ name: side > 0 ? 'shinR' : 'shinL', zone: 'limb', material: 'armor-light', shape: 'capsule', a: knee, b: ankle, r: 0.065 });
        parts.push({ name: side > 0 ? 'footR' : 'footL', zone: 'limb', material: 'armor', shape: 'box', c: at(ankle.x, ankle.y - 0.035, ankle.z - 0.05), half: at(0.065, 0.045, 0.12), q: quat() });
    }

    return parts;
}

const FOOT_REACH = 0.4;

/** Height of the ground under a foot at local (x, z), above or below where the body stands. */
function footing(pose, x, z) {
    if (!pose.groundAt) return 0;
    const c = Math.cos(pose.yaw || 0), s = Math.sin(pose.yaw || 0);
    const y = pose.groundAt(pose.x + x * c + z * s, pose.z - x * s + z * c);
    if (y === null || y - pose.y < -FOOT_REACH) return 0; // a drop: the foot does not reach down it
    return Math.min(y - pose.y, FOOT_REACH);
}

const FALL_RISE = 1.5; // how far above its feet a falling body looks for ground

/** 1 to fall backward, -1 forward: whichever way the ground is nearer the height of the feet. */
function fallDirection(pose) {
    const c = Math.cos(pose.yaw || 0), s = Math.sin(pose.yaw || 0);
    const gap = (z) => {
        const y = pose.groundAt(pose.x + z * s, pose.z + z * c, FALL_RISE);
        return y === null ? Infinity : Math.abs(y - pose.y);
    };
    return gap(-1) < gap(1) - 0.05 ? -1 : 1;
}

const FLAT = Object.freeze({ way: 1, amount: 1 }); // the whole way over, backward
const HANGING = 0.45; // a head, chest or hips this far above what is under it is in mid-air

/**
 * How a body comes to rest: {way, amount}, backward (1) or forward (-1) and how much of a whole
 * fall, leaving the fewest parts inside walls, crates or steps and keeping the body from lying
 * out in the air over a drop. Judged once on the finished pose, so the figure turns about its
 * feet as one and is never pulled apart.
 */
export function layDown(pose) {
    const first = fallDirection(pose);
    if (!pose.solidAt) return { way: first, amount: 1 };
    const still = { ...pose, death: 1, flinch: 0, walkBlend: 0 };
    const figures = { 1: localParts(still, 1), '-1': localParts(still, 1, 1) };
    // (not the feet and shins: on stairs one is often inside the next step while standing)
    const buried = (part) => !/^(foot|shin)/.test(part.name)
        && (part.shape === 'capsule' ? [part.a, part.b] : [part.c]).some((p) => pose.solidAt(p.x, p.y + 0.05, p.z));
    const hanging = (part) => /^(head|chest|pelvis)$/.test(part.name)
        && part.c.y - (pose.groundAt(part.c.x, part.c.z, part.c.y - pose.y) ?? -Infinity) >= HANGING;
    let best = null;
    for (const way of [first, -first]) {
        for (let k = 0; k <= 3; k++) { // never less than 0.7 of a fall: it must look dead
            const lie = { way, amount: 1 - k / 10 };
            const laid = toWorld(figures[way].map((p) => ({ ...p })), still, 1, lie);
            // a body in mid-air looks far worse than a limb in a step
            const faults = laid.filter(buried).length + 3 * laid.filter(hanging).length;
            if (!best || faults < best.faults || (faults === best.faults && lie.amount > best.lie.amount)) best = { lie, faults };
        }
    }
    return best.lie;
}

/** Applies the death fall (about the feet), then yaw and position. */
function toWorld(parts, pose, death, lie) {
    const fall = lie.way * lie.amount * death * (Math.PI / 2 - 0.08);
    const roll = death * (pose.deathTilt || 0) * 0.5;
    const cy = Math.cos(pose.yaw || 0), sy = Math.sin(pose.yaw || 0);
    const cf = Math.cos(fall), sf = Math.sin(fall);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const sink = death * 0.02;
    const point = (p) => {
        // fall backward about the feet, roll a little to one side
        let { x, y, z } = p;
        if (death > 0) {
            const fy = y * cf - z * sf, fz = y * sf + z * cf;
            const rx = x * cr - fy * sr, ry = x * sr + fy * cr;
            x = rx; y = Math.max(0.06, ry - sink); z = fz;
        }
        return { x: pose.x + x * cy + z * sy, y: pose.y + y, z: pose.z - x * sy + z * cy };
    };
    const yawQ = quatFromAxisAngle(quat(), AXIS_Y, pose.yaw || 0);
    const fallQ = quatMultiply(quat(), quatFromAxisAngle(quat(), AXIS_Z, roll), quatFromAxisAngle(quat(), AXIS_X, fall));
    const worldQ = quatMultiply(quat(), yawQ, fallQ);
    for (const part of parts) {
        if (part.shape === 'capsule') { part.a = point(part.a); part.b = point(part.b); }
        else part.c = point(part.c);
        if (part.q) part.q = quatMultiply(quat(), worldQ, part.q);
    }
    return parts;
}

/**
 * Nearest hittable part along a ray: {t, part, nx, ny, nz} or null. Head parts are preferred
 * on ties within 1 cm so a visor hit counts as a head hit.
 */
export function rayHumanoid(parts, o, d, maxT) {
    let best = null;
    for (const part of parts) {
        if (!part.zone) continue;
        let t = -1, n = null;
        if (part.shape === 'sphere') t = raySphere(o.x, o.y, o.z, d.x, d.y, d.z, part.c.x, part.c.y, part.c.z, part.r, maxT);
        else if (part.shape === 'capsule') t = rayCapsule(o.x, o.y, o.z, d.x, d.y, d.z, part.a, part.b, part.r, maxT);
        else {
            const hit = rayOrientedBox(o.x, o.y, o.z, d.x, d.y, d.z, part.c, part.half, part.q, maxT);
            if (hit) { t = hit.t; n = hit; }
        }
        if (t < 0) continue;
        const better = !best || t < best.t - 0.01 || (t < best.t + 0.01 && part.zone === 'head' && best.part.zone !== 'head');
        if (better) best = { t, part, nx: n ? n.nx : -d.x, ny: n ? n.ny : -d.y, nz: n ? n.nz : -d.z };
    }
    return best;
}

/**
 * True if any part a shot can hit has an outline point in line of sight from `eye`: the ends
 * and sides of rounded parts and the corners of boxes, not just their middles.
 */
export function anyPartVisible(world, eye, parts) {
    for (const part of parts) {
        if (!part.zone) continue;
        for (const point of outline(part, eye)) if (world.lineOfSight(eye, point)) return true;
    }
    return false;
}

function outline(part, eye) {
    if (part.shape === 'box') {
        const points = [part.c];
        for (let i = 0; i < 8; i++) {
            const r = quatRotate(vec3(), part.q, vec3(
                i & 1 ? part.half.x : -part.half.x, i & 2 ? part.half.y : -part.half.y, i & 4 ? part.half.z : -part.half.z));
            points.push(vec3(part.c.x + r.x, part.c.y + r.y, part.c.z + r.z));
        }
        return points;
    }
    const centres = part.shape === 'capsule'
        ? [part.a, part.b, vec3((part.a.x + part.b.x) / 2, (part.a.y + part.b.y) / 2, (part.a.z + part.b.z) / 2)]
        : [part.c];
    // sideways as seen from the eye
    const dx = centres[0].x - eye.x, dz = centres[0].z - eye.z;
    const length = Math.hypot(dx, dz) || 1;
    const sx = -dz / length * part.r, sz = dx / length * part.r;
    const points = [];
    for (const c of centres) {
        points.push(c, vec3(c.x + sx, c.y, c.z + sz), vec3(c.x - sx, c.y, c.z - sz), vec3(c.x, c.y + part.r, c.z));
    }
    return points;
}

/** How close a missed ray came to each zone, for the shot inspector. */
export function nearMiss(parts, o, d, maxT) {
    let best = null;
    for (const part of parts) {
        if (!part.zone) continue;
        const a = part.shape === 'capsule' ? part.a : part.c;
        const b = part.shape === 'capsule' ? part.b : part.c;
        const r = part.shape === 'box' ? Math.min(part.half.x, part.half.y, part.half.z) : part.r;
        const c = closestRaySegment(o.x, o.y, o.z, d.x, d.y, d.z, a, b);
        if (c.t <= 0 || c.t > maxT) continue; // not behind the shooter
        const gap = Math.max(0, c.distance - r);
        if (!best || gap < best.gap) best = { gap, t: c.t, part: part.name, zone: part.zone };
    }
    return best;
}
