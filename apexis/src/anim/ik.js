// Two-bone inverse kinematics. Browser-free.

/**
 * Places the middle joint of a two-bone chain from `root` to reach `target`, bent toward
 * `pole` (a direction). Returns {joint, end}: `end` is the target, or the furthest point the
 * chain can reach toward it.
 */
export function solveTwoBone(root, target, upper, lower, pole) {
    let dx = target.x - root.x, dy = target.y - root.y, dz = target.z - root.z;
    let dist = Math.hypot(dx, dy, dz);
    const reach = upper + lower - 1e-4;
    const minReach = Math.abs(upper - lower) + 1e-4;
    if (dist < 1e-6) { dx = 0; dy = -1; dz = 0; dist = 1; }
    const ux = dx / dist, uy = dy / dist, uz = dz / dist;
    const d = Math.min(reach, Math.max(minReach, dist));

    // the pole direction with its component along the chain removed
    const along = pole.x * ux + pole.y * uy + pole.z * uz;
    let px = pole.x - ux * along, py = pole.y - uy * along, pz = pole.z - uz * along;
    let plen = Math.hypot(px, py, pz);
    if (plen < 1e-6) {
        // pole parallel to the chain: pick any perpendicular
        if (Math.abs(ux) < 0.9) { px = 1 - ux * ux; py = -ux * uy; pz = -ux * uz; }
        else { px = -uy * ux; py = 1 - uy * uy; pz = -uy * uz; }
        plen = Math.hypot(px, py, pz);
    }
    px /= plen; py /= plen; pz /= plen;

    const cosRoot = (upper * upper + d * d - lower * lower) / (2 * upper * d);
    const a = upper * Math.min(1, Math.max(-1, cosRoot));
    const h = Math.sqrt(Math.max(0, upper * upper - a * a));
    const joint = { x: root.x + ux * a + px * h, y: root.y + uy * a + py * h, z: root.z + uz * a + pz * h };
    const end = { x: root.x + ux * d, y: root.y + uy * d, z: root.z + uz * d };
    return { joint, end };
}
