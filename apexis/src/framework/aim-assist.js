// Optional gamepad aim assistance: slows stick look near a visible target and follows a little of
// its apparent motion while the player is steering. Never snaps and never works through cover.
// Off by default. Browser-free.

import { wrapAngle, anglesFromDirection, clamp, DEG } from '../core/math.js';

const WINDOW = 3.5 * DEG; // margin around the target's silhouette
const MAX_FOLLOW = 1.2 * DEG; // per tick

export class AimAssist {
    constructor() { this.reset(); }
    reset() { this.last = null; }

    /**
     * {strength (0..1), eye, yaw, pitch, targets: [{id, x, y, z, radius}], visible(point),
     * steering} -> {friction, yaw, pitch}
     */
    update({ strength, eye, yaw, pitch, targets, visible, steering }) {
        const none = { friction: 1, yaw: 0, pitch: 0 };
        let best = null;
        for (const target of targets) {
            const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
            const distance = Math.hypot(dx, dy, dz);
            if (distance < 0.5 || distance > 60) continue;
            const angles = anglesFromDirection({ x: dx, y: dy, z: dz });
            const offset = Math.hypot(wrapAngle(angles.yaw - yaw) * Math.cos(pitch), angles.pitch - pitch);
            const window = Math.atan2(target.radius, distance) + WINDOW;
            if (offset > window || (best && offset >= best.offset) || !visible(target)) continue;
            best = { id: target.id, offset, angles };
        }
        if (!best) {
            this.last = null;
            return none;
        }
        let followYaw = 0, followPitch = 0;
        if (this.last && this.last.id === best.id && steering) {
            followYaw = clamp(wrapAngle(best.angles.yaw - this.last.angles.yaw) * 0.45 * strength, -MAX_FOLLOW, MAX_FOLLOW);
            followPitch = clamp((best.angles.pitch - this.last.angles.pitch) * 0.45 * strength, -MAX_FOLLOW, MAX_FOLLOW);
        }
        this.last = best;
        return { friction: 1 - 0.5 * strength, yaw: followYaw, pitch: followPitch };
    }
}
