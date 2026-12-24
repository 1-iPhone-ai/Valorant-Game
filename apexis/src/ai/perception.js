// What an agent can perceive: sight within a view cone, shorter where the target stands in the
// dark, and sounds that fade with distance and behind walls. Awareness builds while something is
// sensed and fades after it, keeping the last place. Browser-free and free of randomness.
//
// Positions are world metres; yaw 0 looks down -Z and positive yaw turns left (core conventions).

import { vec3, clamp, wrapAngle, DEG } from '../core/math.js';

export const DEFAULT_SENSES = Object.freeze({
    fov: 120 * DEG,      // the whole view cone
    nearRange: 2.5,      // noticed this close whichever way the agent faces
    range: 30,           // sight in full light
    darkRange: 7,        // sight in darkness
    sightRate: 1.8,      // awareness per second for a target close by in full light
    forget: 0.16,        // awareness lost per second while nothing is sensed
    hearing: 1,          // scales how far sounds carry to this agent
    wallDamping: 0.45,   // share of a sound's reach left when a wall is in the way
});

/** Awareness from which an agent investigates, and from which it fights. */
export const SUSPICIOUS = 0.35;
export const ALERT = 1;

/**
 * How lit a point is, from 0 (dark) to 1, using the falloff the renderer draws point lights with.
 * `ambient` is the light everywhere (moon, sky); `lights` are {position, color, intensity, radius}.
 */
export function lightAt(point, lights, ambient = 0) {
    let total = ambient;
    for (const light of lights) {
        const [x, y, z] = light.position;
        const d = Math.hypot(x - point.x, y - point.y, z - point.z);
        if (d >= light.radius) continue;
        const k = d / light.radius;
        const falloff = (1 - k * k) ** 2 / (1 + d * d * 0.15);
        const [r, g, b] = light.color;
        total += light.intensity * falloff * (0.2126 * r + 0.7152 * g + 0.0722 * b);
    }
    return clamp(total, 0, 1);
}

/** The points of a target {x, y, z, height} that sight looks for: its head and its chest. */
export const headPoint = (target) => vec3(target.x, target.y + target.height - 0.15, target.z);
export const chestPoint = (target) => vec3(target.x, target.y + target.height * 0.62, target.z);

/**
 * How clearly the target is seen, from 0 (not at all) to 1. `target` is {x, y, z, height} with y
 * at the feet; `light` is lightAt() where it stands.
 */
export function sight(senses, eye, yaw, target, world, light = 1) {
    const dx = target.x - eye.x, dz = target.z - eye.z;
    const distance = Math.hypot(dx, dz);
    const reach = senses.darkRange + (senses.range - senses.darkRange) * clamp(light, 0, 1);
    if (distance > reach) return 0;
    if (distance > senses.nearRange) {
        const off = Math.abs(wrapAngle(Math.atan2(-dx, -dz) - yaw));
        if (off > senses.fov / 2) return 0;
    }
    const shown = (world.lineOfSight(eye, headPoint(target)) ? 0.5 : 0) + (world.lineOfSight(eye, chestPoint(target)) ? 0.5 : 0);
    // near things are plainer than far ones, and lit ones plainer than dark ones
    return shown * (1 - 0.65 * distance / reach) * (0.35 + 0.65 * clamp(light, 0, 1));
}

/**
 * How strongly a sound {x, y, z, reach} arrives at `ear`, from 0 to 1. `reach` is the distance in
 * metres at which it can just be heard in the open.
 */
export function hearing(senses, ear, sound, world) {
    let reach = sound.reach * senses.hearing;
    const d = Math.hypot(sound.x - ear.x, sound.y - ear.y, sound.z - ear.z);
    if (d >= reach) return 0;
    if (!world.lineOfSight(ear, sound)) reach *= senses.wallDamping;
    return d < reach ? clamp(1 - d / reach, 0.05, 1) : 0;
}

export function createAwareness() {
    return { level: 0, lastKnown: null, sinceSensed: Infinity, source: null, alert: false };
}

/**
 * One step of an agent's awareness. `seen` is sight() and the target's position; `sounds` are
 * {strength, x, y, z, loud} heard since the last step. A loud sound (a shot) is enough on its own
 * to make an agent suspicious. Returns the state: 'calm', 'suspicious' or 'alert'.
 */
export function updateAwareness(a, senses, dt, { seen = 0, target = null, sounds = [] } = {}) {
    let sensed = false;
    for (const s of sounds) {
        if (!(s.strength > 0)) continue;
        a.level = Math.min(ALERT, s.loud ? Math.max(a.level + 0.3, SUSPICIOUS + 0.3 * s.strength) : a.level + 0.45 * s.strength);
        a.lastKnown = vec3(s.x, s.y, s.z);
        a.source = 'sound';
        sensed = true;
    }
    if (seen > 0 && target) {
        a.level = Math.min(ALERT, a.level + seen * senses.sightRate * dt);
        a.lastKnown = vec3(target.x, target.y, target.z);
        a.source = 'sight';
        sensed = true;
    }
    if (sensed) a.sinceSensed = 0;
    else {
        a.sinceSensed += dt;
        a.level = Math.max(0, a.level - senses.forget * dt);
    }
    // once alert, an agent stays so until it has all but lost interest
    if (a.level >= ALERT - 1e-9) a.alert = true;
    else if (a.level < SUSPICIOUS) a.alert = false;
    return a.alert ? 'alert' : a.level >= SUSPICIOUS ? 'suspicious' : 'calm';
}
