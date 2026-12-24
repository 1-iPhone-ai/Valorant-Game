// The shot inspector: turns a shot-log record into a plain explanation, and draws its ray and
// the hit boxes as they were at that moment.

import { vec3, directionFromAngles, lerp, smoothstep, DEG } from '../../src/core/math.js';
import { rayHumanoid, nearMiss, anyPartVisible } from '../../src/framework/humanoid.js';

const deg = (radians) => `${(radians / DEG).toFixed(2)}°`;
const metres = (m) => `${m.toFixed(1)} m`;
const COLORS = { head: [1, 0.85, 0.2], body: [0.3, 1, 0.55], limb: [0.3, 0.8, 1], miss: [1, 0.35, 0.3], blocked: [1, 0.55, 0.15], prop: [0.7, 0.7, 1] };

/** Which zone, if any, a shot along (yaw, pitch) would have reached. */
function zoneAlong(record, world, range, yaw, pitch) {
    const dir = directionFromAngles(vec3(), yaw, pitch);
    const wall = world.raycast(record.origin, dir, range);
    const hit = rayHumanoid(record.parts, record.origin, dir, wall ? wall.t : range);
    return { zone: hit ? hit.part.zone : null, dir, wall };
}

/** Why a shot that did not hit, missed: aim, recoil or spread. */
export function explainMiss(record, { world, range, cameraFraction, noun = 'opponent' }) {
    if (!record.parts || !record.parts.length) return `The ${noun} was already down.`;
    // what was on screen: the camera shows part of the recoil, and down sights the dot shows the rest
    const ads = record.readiness.ads;
    const shown = lerp(cameraFraction, 1, smoothstep(0, 1, ads));
    const view = {
        yaw: record.aim.yaw + record.recoil.yaw * shown,
        pitch: record.aim.pitch + record.recoil.pitch * shown,
    };
    const crosshair = zoneAlong(record, world, range, view.yaw, view.pitch);
    const recoiled = zoneAlong(record, world, range, record.aim.yaw + record.recoil.yaw, record.aim.pitch + record.recoil.pitch);
    if (crosshair.zone && !recoiled.zone) {
        return `The crosshair was on the ${crosshair.zone}, but recoil not shown on screen (${deg(Math.hypot(record.recoil.yaw, record.recoil.pitch) * (1 - shown))}) carried the bullet off it. Fire in shorter bursts or pull down.`;
    }
    if (recoiled.zone) {
        const advice = ads > 0.99 ? 'Stand still or crouch to tighten it.' : 'Stand still, crouch or aim down sights to tighten it.';
        return `The aim was on the ${recoiled.zone}, but spread (a cone of ±${record.spread.degrees.toFixed(2)}°) sent this bullet past it. ${advice}`;
    }
    // cover, only if the crosshair would have been on the figure without the world in the way
    if (crosshair.wall && rayHumanoid(record.parts, record.origin, crosshair.dir, range)) {
        return `The crosshair was on ${crosshair.wall.collider.id}, in front of the ${noun}.`;
    }
    // no distance to a figure that could not be seen at all
    const near = anyPartVisible(world, record.origin, record.parts) ? nearMiss(record.parts, record.origin, crosshair.dir, range) : null;
    if (near && near.gap < 3) return `The crosshair was ${Math.max(1, Math.round(near.gap * 100))} cm from the ${near.zone === 'limb' ? 'limbs' : near.zone} when the shot left.`;
    return `The crosshair was not on the ${noun}.`;
}

/** {title, verdict, rows: [[label, value]]} for one record. */
export function describeShot(record, { world, config, noun = 'opponent' }) {
    const range = config.weapon.range;
    const cameraFraction = config.weapon.recoil.cameraFraction;
    const title = `Shot ${record.serial} · tick ${record.tick} · ${record.time.toFixed(2)} s`;
    const rows = [];
    const r = record.readiness;
    // a held trigger has no new input, so its times count from the end of its tick
    const since = (ms) => (ms === undefined ? 'not yet'
        : `${Math.max(0, ms - record.inputMs).toFixed(1)} ms after the ${record.source === 'press' ? 'press was read' : 'tick ended'}`);
    rows.push(['Input', record.source === 'press' ? 'trigger press' : 'trigger held (automatic fire)']);
    rows.push(['Simulated', `tick ${record.tick}, ${since(record.processedMs)}`]);
    rows.push(['Frame submitted', since(record.submitMs)]);
    rows.push(['Display latency', 'not measured: needs a camera or photodiode']);
    rows.push(['Weapon', `${r.ammo}/${record.magazine} rounds · ${r.reloading ? 'reloading' : r.ammo === 0 ? 'empty' : r.cooldownMs ? `cooling down ${r.cooldownMs} ms` : 'ready'} · ADS ${Math.round(r.ads * 100)}%`]);

    let verdict;
    if (record.result === 'refused') {
        const reasons = { cooldown: 'the next round was not ready yet', reloading: 'the weapon was reloading', empty: 'the magazine was empty' };
        verdict = `No shot: ${reasons[r.refused] || r.refused}.`;
        return { title, verdict, rows };
    }
    rows.push(['Aim', `yaw ${deg(record.aim.yaw)}, pitch ${deg(record.aim.pitch)}`]);
    rows.push(['Recoil', `${deg(record.recoil.pitch)} up, ${deg(record.recoil.yaw)} left (spray ${record.spread.sprayIndex + 1})`]);
    rows.push(['Spread', `±${record.spread.degrees.toFixed(2)}° · sample u ${record.spread.u.toFixed(3)}, v ${record.spread.v.toFixed(3)}`]);
    const first = record.first;
    rows.push(['First obstacle', first.kind === 'opponent' ? `${noun} (${first.name}) at ${metres(first.distance)}`
        : first.kind === 'world' ? `${first.name} (${first.material}) at ${metres(first.distance)}`
            : first.kind === 'prop' ? `${first.name} (a drum) at ${metres(first.distance)}` : 'nothing within range']);

    if (record.result === 'prop') {
        verdict = `Hit ${record.first.name}, a loose drum, ${metres(record.first.distance)} out. It moved.`;
    } else if (record.result === 'blocked') {
        verdict = `Blocked: ${record.blocked.by} stopped it ${metres(record.blocked.at)} out. Without that cover it would have hit the ${record.blocked.zone} at ${metres(record.blocked.targetAt)}.`;
    } else if (record.result === 'miss') {
        verdict = `Miss. ${explainMiss(record, { world, range, cameraFraction, noun })}`;
    } else {
        const zone = record.result === 'limb' ? 'limb' : record.result;
        verdict = `${record.result === 'head' ? 'Headshot' : 'Hit'}: ${zone}, ${record.damage} damage${record.killed ? ' — target down' : ''}.`;
    }
    return { title, verdict, rows };
}

/** Debug geometry for one record: its ray, what it met and the hit boxes at that moment. */
export function drawShot(lines, record) {
    if (!record || record.result === 'refused') return;
    const color = COLORS[record.result] || COLORS.miss;
    lines.line(record.origin, record.point, color);
    lines.cross(record.point, 0.08, color);

    for (const part of record.parts || []) {
        if (!part.zone) continue;
        const hit = record.first.kind === 'opponent' && part.name === record.first.name;
        lines.part(part, hit ? [1, 1, 1] : COLORS[part.zone]);
    }
    if (record.blocked) {
        const dir = record.dir;
        const beyond = vec3(record.origin.x + dir.x * record.blocked.targetAt, record.origin.y + dir.y * record.blocked.targetAt, record.origin.z + dir.z * record.blocked.targetAt);
        for (let i = 0; i < 12; i += 2) {
            const a = i / 12, b = (i + 1) / 12;
            lines.line(lerpPoint(record.point, beyond, a), lerpPoint(record.point, beyond, b), [0.6, 0.6, 0.6]);
        }
        lines.cross(beyond, 0.06, [0.8, 0.8, 0.8]);
    }
}

const lerpPoint = (a, b, t) => vec3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
