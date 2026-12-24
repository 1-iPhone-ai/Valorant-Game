// Exact front-face hits on the two unit shapes a game instances: the box [-0.5, 0.5]^3, and an
// upright prism of radius 1 and height 1 whose corner k is at angle k / sides · 2π from +Z toward
// +X (a polygonal "cylinder"). Browser-free.
//
// Only faces seen from outside count, as with front-face triangle tests: a ray that starts
// inside hits nothing. The direction need not be normalized, so a world ray divided by a shape's
// scale keeps its world distances. A hit writes {t, nx, ny, nz}, the normal in the shape's space.
// Corners are taken in single precision, as a vertex buffer (and Three.js geometry) holds them.
//
// Returns true for a hit, false for a miss, and null for an exact contact: a ray that only grazes
// an edge, starts on the surface, runs along a face (or very nearly), or enters exactly on an edge, of the shape or
// of the triangles Three.js builds it from (a face's diagonal, a cap's spokes). Which of these a
// triangle test counts depends on rounding, so the caller has to decide them. The flatter a ray
// lies to a face, the wider the margin that counts as a contact.

const PARALLEL = 1e-12;
const CONTACT = 1e-9;
const NEARLY = 1e-6; // a face the ray is this close to lying in: its distances are mostly rounding
const ROUNDING = 1e-12; // over a ray's speed toward a face: how far off its distance there may be, with room to spare
const sideFaces = new Map(); // sides -> [nx, nz, d, cx, cz, ...] with corner k at the start of side k

function facesFor(sides) {
    let faces = sideFaces.get(sides);
    if (!faces) {
        faces = new Float64Array(sides * 5);
        const corner = (k) => {
            const angle = k / sides * (2 * Math.PI);
            return [Math.fround(Math.sin(angle)), Math.fround(Math.cos(angle))];
        };
        for (let k = 0; k < sides; k++) {
            const [ax, az] = corner(k), [bx, bz] = corner(k + 1);
            const length = Math.hypot(bx - ax, bz - az);
            const nx = (az - bz) / length, nz = (bx - ax) / length; // outward
            faces.set([nx, nz, nx * ax + nz * az, ax, az], k * 5);
        }
        sideFaces.set(sides, faces);
    }
    return faces;
}

// The ray clipped by one face plane n·p = d after another: the latest entry, the one before it,
// the earliest exit, and whether the ray runs along a face.
let enter = 0, before = 0, leave = 0, along = false, face = 0, faceX = 0, faceY = 0, faceZ = 0;
let unsure = CONTACT; // distances closer than this cannot be told apart

function start() {
    enter = before = -Infinity;
    leave = Infinity;
    along = false;
    unsure = CONTACT;
}

/** False when this face alone shows a miss. */
function clip(nx, ny, nz, d, ox, oy, oz, dx, dy, dz, id = -1) {
    const speed = nx * dx + ny * dy + nz * dz;
    const outside = nx * ox + ny * oy + nz * oz - d;
    if (Math.abs(speed) <= NEARLY && Math.abs(outside) <= NEARLY) along = true;
    if (Math.abs(speed) < PARALLEL) return outside <= CONTACT;
    unsure = Math.max(unsure, ROUNDING / Math.abs(speed));
    const t = -outside / speed;
    if (speed < 0) {
        if (t > enter) { before = enter; enter = t; face = id; faceX = nx; faceY = ny; faceZ = nz; } else if (t > before) before = t;
    } else if (t < leave) leave = t;
    return true;
}

function finish(out) {
    if (along) return null;
    // clearly missed, behind the start, or entered behind it (the ray starts inside)
    if (enter > leave + unsure || leave < -unsure || enter < -unsure) return false;
    if (leave - enter <= unsure || enter <= unsure || enter - before <= unsure) return null;
    out.t = enter;
    out.nx = faceX; out.ny = faceY; out.nz = faceZ;
    return true;
}

/** How far off a point on the ray may be, its distance being unsure. */
function reach(dx, dy, dz) {
    return Math.max(CONTACT, unsure * (Math.abs(dx) + Math.abs(dy) + Math.abs(dz)));
}

export function rayUnitBox(ox, oy, oz, dx, dy, dz, out) {
    start();
    for (let axis = 0; axis < 3; axis++) {
        const x = axis === 0 ? 1 : 0, y = axis === 1 ? 1 : 0, z = axis === 2 ? 1 : 0;
        if (!clip(x, y, z, 0.5, ox, oy, oz, dx, dy, dz)) return false;
        if (!clip(-x, -y, -z, 0.5, ox, oy, oz, dx, dy, dz)) return false;
    }
    const hit = finish(out);
    if (hit) {
        // on the face's diagonal, where its two triangles meet?
        const x = ox + out.t * dx, y = oy + out.t * dy, z = oz + out.t * dz;
        const a = out.nx !== 0 ? y : x, b = out.nz !== 0 ? y : z;
        if (Math.abs(Math.abs(a) - Math.abs(b)) <= reach(dx, dy, dz)) return null;
    }
    return hit;
}

export function rayUnitPrism(sides, ox, oy, oz, dx, dy, dz, out) {
    start();
    if (!clip(0, 1, 0, 0.5, ox, oy, oz, dx, dy, dz)) return false;
    if (!clip(0, -1, 0, 0.5, ox, oy, oz, dx, dy, dz)) return false;
    const faces = facesFor(sides);
    for (let k = 0; k < sides * 5; k += 5) {
        if (!clip(faces[k], 0, faces[k + 1], faces[k + 2], ox, oy, oz, dx, dy, dz, k)) return false;
    }
    const hit = finish(out);
    if (hit) {
        const x = ox + out.t * dx, z = oz + out.t * dz, near = reach(dx, dy, dz);
        if (out.ny !== 0) {
            // on a cap: along one of the fan's edges?
            for (let k = 0; k < sides * 5; k += 5) {
                const cx = faces[k + 3], cz = faces[k + 4];
                if (Math.abs(x * cz - z * cx) <= near && x * cx + z * cz >= -near) return null;
            }
        } else {
            // on a side: the diagonal from the bottom of corner k to the top of corner k + 1
            const ax = faces[face + 3], az = faces[face + 4];
            const next = (face + 5) % (sides * 5);
            const ex = faces[next + 3] - ax, ez = faces[next + 4] - az;
            const u = ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez);
            if (Math.abs(u - (oy + out.t * dy + 0.5)) <= near * 8) return null; // u is in edge lengths
        }
    }
    return hit;
}
