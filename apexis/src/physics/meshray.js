// A world ray against a triangle mesh, found and measured the way three.js r128 does it
// (Mesh.raycast): the same tests in the same order with the same arithmetic, so that a game moved
// off three.js gets the same numbers, bit for bit. Regrouping a sum or dividing where it multiplies
// by a reciprocal would change the last bits, and with them hits on edges and the order of ties.
// The triangle test is the one three.js takes from Geometric Tools. The method and order of
// operations follow three.js r128 (MIT licence, Copyright © 2010-2021 three.js authors).
// Browser-free.

/** Which side of a triangle counts, with three.js's values. */
export const FRONT_SIDE = 0;
export const BACK_SIDE = 1;
export const DOUBLE_SIDE = 2;

const inverse = new Float64Array(16);

// The inverse of a column-major 4x4 matrix by cofactors, term for term; all zeros if it has none.
function invertInto(m, out) {
    const n11 = m[0], n21 = m[1], n31 = m[2], n41 = m[3], n12 = m[4], n22 = m[5], n32 = m[6], n42 = m[7];
    const n13 = m[8], n23 = m[9], n33 = m[10], n43 = m[11], n14 = m[12], n24 = m[13], n34 = m[14], n44 = m[15];
    const t11 = n23 * n34 * n42 - n24 * n33 * n42 + n24 * n32 * n43 - n22 * n34 * n43 - n23 * n32 * n44 + n22 * n33 * n44;
    const t12 = n14 * n33 * n42 - n13 * n34 * n42 - n14 * n32 * n43 + n12 * n34 * n43 + n13 * n32 * n44 - n12 * n33 * n44;
    const t13 = n13 * n24 * n42 - n14 * n23 * n42 + n14 * n22 * n43 - n12 * n24 * n43 - n13 * n22 * n44 + n12 * n23 * n44;
    const t14 = n14 * n23 * n32 - n13 * n24 * n32 - n14 * n22 * n33 + n12 * n24 * n33 + n13 * n22 * n34 - n12 * n23 * n34;
    const det = n11 * t11 + n21 * t12 + n31 * t13 + n41 * t14;
    if (det === 0) { out.fill(0); return; }
    const inv = 1 / det;
    out[0] = t11 * inv;
    out[1] = (n24 * n33 * n41 - n23 * n34 * n41 - n24 * n31 * n43 + n21 * n34 * n43 + n23 * n31 * n44 - n21 * n33 * n44) * inv;
    out[2] = (n22 * n34 * n41 - n24 * n32 * n41 + n24 * n31 * n42 - n21 * n34 * n42 - n22 * n31 * n44 + n21 * n32 * n44) * inv;
    out[3] = (n23 * n32 * n41 - n22 * n33 * n41 - n23 * n31 * n42 + n21 * n33 * n42 + n22 * n31 * n43 - n21 * n32 * n43) * inv;
    out[4] = t12 * inv;
    out[5] = (n13 * n34 * n41 - n14 * n33 * n41 + n14 * n31 * n43 - n11 * n34 * n43 - n13 * n31 * n44 + n11 * n33 * n44) * inv;
    out[6] = (n14 * n32 * n41 - n12 * n34 * n41 - n14 * n31 * n42 + n11 * n34 * n42 + n12 * n31 * n44 - n11 * n32 * n44) * inv;
    out[7] = (n12 * n33 * n41 - n13 * n32 * n41 + n13 * n31 * n42 - n11 * n33 * n42 - n12 * n31 * n43 + n11 * n32 * n43) * inv;
    out[8] = t13 * inv;
    out[9] = (n14 * n23 * n41 - n13 * n24 * n41 - n14 * n21 * n43 + n11 * n24 * n43 + n13 * n21 * n44 - n11 * n23 * n44) * inv;
    out[10] = (n12 * n24 * n41 - n14 * n22 * n41 + n14 * n21 * n42 - n11 * n24 * n42 - n12 * n21 * n44 + n11 * n22 * n44) * inv;
    out[11] = (n13 * n22 * n41 - n12 * n23 * n41 - n13 * n21 * n42 + n11 * n23 * n42 + n12 * n21 * n43 - n11 * n22 * n43) * inv;
    out[12] = t14 * inv;
    out[13] = (n13 * n24 * n31 - n14 * n23 * n31 + n14 * n21 * n33 - n11 * n24 * n33 - n13 * n21 * n34 + n11 * n23 * n34) * inv;
    out[14] = (n14 * n22 * n31 - n12 * n24 * n31 - n14 * n21 * n32 + n11 * n24 * n32 + n12 * n21 * n34 - n11 * n22 * n34) * inv;
    out[15] = (n12 * n23 * n31 - n13 * n22 * n31 + n13 * n21 * n32 - n11 * n23 * n32 - n12 * n21 * n33 + n11 * n22 * n33) * inv;
}

// Whether the ray meets the box anywhere ahead of it, as a slab test with its ways with NaN.
function reachesBox(box, ox, oy, oz, dx, dy, dz) {
    let tmin, tmax, tymin, tymax, tzmin, tzmax;
    const invx = 1 / dx, invy = 1 / dy, invz = 1 / dz;
    if (invx >= 0) { tmin = (box.min.x - ox) * invx; tmax = (box.max.x - ox) * invx; }
    else { tmin = (box.max.x - ox) * invx; tmax = (box.min.x - ox) * invx; }
    if (invy >= 0) { tymin = (box.min.y - oy) * invy; tymax = (box.max.y - oy) * invy; }
    else { tymin = (box.max.y - oy) * invy; tymax = (box.min.y - oy) * invy; }
    if (tmin > tymax || tymin > tmax) return false;
    if (tymin > tmin || tmin !== tmin) tmin = tymin;
    if (tymax < tmax || tmax !== tmax) tmax = tymax;
    if (invz >= 0) { tzmin = (box.min.z - oz) * invz; tzmax = (box.max.z - oz) * invz; }
    else { tzmin = (box.max.z - oz) * invz; tzmax = (box.min.z - oz) * invz; }
    if (tmin > tzmax || tzmin > tmax) return false;
    if (tzmax < tmax || tmax !== tmax) tmax = tzmax;
    return !(tmax < 0);
}

/**
 * Appends every hit of the ray on the mesh to `hits`, in triangle order, and returns `hits`.
 *
 * mesh: {
 *   positions: vertex coordinates, x y z for each vertex,
 *   indices: vertex numbers, three for each triangle, or null for loose triangles,
 *   start, end: the drawn run of the indices (of the vertices when loose),
 *   side: FRONT_SIDE, BACK_SIDE or DOUBLE_SIDE,
 *   matrix: 16 numbers, column by column, from the mesh's space to the world,
 *   sphere: {center: {x, y, z}, radius} holding the mesh, in its space,
 *   box: {min: {x, y, z}, max: {x, y, z}} in its space, or null,
 * }
 * origin, direction: {x, y, z} in the world. near, far: the distances that count.
 * A hit: {distance, x, y, z, face, a, b, c, nx, ny, nz}: the point in the world, the triangle's
 * number and vertices, and its normal in the mesh's space. As in three.js, a ray through an edge
 * two triangles share may hit both, one or neither, as the rounding falls.
 */
export function raycastMesh(mesh, origin, direction, near, far, hits) {
    const e = mesh.matrix;
    const ox = origin.x, oy = origin.y, oz = origin.z;
    const dx = direction.x, dy = direction.y, dz = direction.z;

    // the sphere in the world first: most meshes are nowhere near the ray
    const center = mesh.sphere.center;
    const w = 1 / (e[3] * center.x + e[7] * center.y + e[11] * center.z + e[15]);
    const cx = (e[0] * center.x + e[4] * center.y + e[8] * center.z + e[12]) * w;
    const cy = (e[1] * center.x + e[5] * center.y + e[9] * center.z + e[13]) * w;
    const cz = (e[2] * center.x + e[6] * center.y + e[10] * center.z + e[14]) * w;
    const radius = mesh.sphere.radius * Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2],
        e[4] * e[4] + e[5] * e[5] + e[6] * e[6], e[8] * e[8] + e[9] * e[9] + e[10] * e[10]));
    const ahead = (cx - ox) * dx + (cy - oy) * dy + (cz - oz) * dz;
    let gx, gy, gz;
    if (ahead < 0) { gx = ox - cx; gy = oy - cy; gz = oz - cz; }
    else { gx = dx * ahead + ox - cx; gy = dy * ahead + oy - cy; gz = dz * ahead + oz - cz; }
    if (!(gx * gx + gy * gy + gz * gz <= radius * radius)) return hits;

    // then the ray in the mesh's space, with a direction of length one there
    invertInto(e, inverse);
    const i = inverse;
    const lw = 1 / (i[3] * ox + i[7] * oy + i[11] * oz + i[15]);
    const lox = (i[0] * ox + i[4] * oy + i[8] * oz + i[12]) * lw;
    const loy = (i[1] * ox + i[5] * oy + i[9] * oz + i[13]) * lw;
    const loz = (i[2] * ox + i[6] * oy + i[10] * oz + i[14]) * lw;
    let ldx = i[0] * dx + i[4] * dy + i[8] * dz;
    let ldy = i[1] * dx + i[5] * dy + i[9] * dz;
    let ldz = i[2] * dx + i[6] * dy + i[10] * dz;
    const shrink = 1 / (Math.sqrt(ldx * ldx + ldy * ldy + ldz * ldz) || 1);
    ldx *= shrink; ldy *= shrink; ldz *= shrink;
    if (mesh.box !== null && !reachesBox(mesh.box, lox, loy, loz, ldx, ldy, ldz)) return hits;

    const p = mesh.positions, indices = mesh.indices;
    const back = mesh.side === BACK_SIDE;
    const cull = mesh.side !== DOUBLE_SIDE;
    for (let k = mesh.start; k < mesh.end; k += 3) {
        const a = indices !== null ? indices[k] : k;
        const b = indices !== null ? indices[k + 1] : k + 1;
        const c = indices !== null ? indices[k + 2] : k + 2;
        const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
        const bx = p[b * 3], by = p[b * 3 + 1], bz = p[b * 3 + 2];
        const qcx = p[c * 3], qcy = p[c * 3 + 1], qcz = p[c * 3 + 2];
        // a back-sided face is tested with its corners the other way round
        const x0 = back ? qcx : ax, y0 = back ? qcy : ay, z0 = back ? qcz : az;
        const x2 = back ? ax : qcx, y2 = back ? ay : qcy, z2 = back ? az : qcz;
        const e1x = bx - x0, e1y = by - y0, e1z = bz - z0;
        const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        let facing = ldx * nx + ldy * ny + ldz * nz;
        let sign;
        if (facing > 0) {
            if (cull) continue;
            sign = 1;
        } else if (facing < 0) {
            sign = -1;
            facing = -facing;
        } else continue;
        const qx = lox - x0, qy = loy - y0, qz = loz - z0;
        const u = sign * (ldx * (qy * e2z - qz * e2y) + ldy * (qz * e2x - qx * e2z) + ldz * (qx * e2y - qy * e2x));
        if (u < 0) continue;
        const v = sign * (ldx * (e1y * qz - e1z * qy) + ldy * (e1z * qx - e1x * qz) + ldz * (e1x * qy - e1y * qx));
        if (v < 0) continue;
        if (u + v > facing) continue;
        const reach = -sign * (qx * nx + qy * ny + qz * nz);
        if (reach < 0) continue;

        const t = reach / facing;
        const px = ldx * t + lox, py = ldy * t + loy, pz = ldz * t + loz;
        const pw = 1 / (e[3] * px + e[7] * py + e[11] * pz + e[15]);
        const x = (e[0] * px + e[4] * py + e[8] * pz + e[12]) * pw;
        const y = (e[1] * px + e[5] * py + e[9] * pz + e[13]) * pw;
        const z = (e[2] * px + e[6] * py + e[10] * pz + e[14]) * pw;
        const fx = ox - x, fy = oy - y, fz = oz - z;
        const distance = Math.sqrt(fx * fx + fy * fy + fz * fz);
        if (distance < near || distance > far) continue;

        // the normal, from the corners in their own order: (c - b) x (a - b)
        const ux = qcx - bx, uy = qcy - by, uz = qcz - bz;
        const vx = ax - bx, vy = ay - by, vz = az - bz;
        let mx = uy * vz - uz * vy, my = uz * vx - ux * vz, mz = ux * vy - uy * vx;
        const size = mx * mx + my * my + mz * mz;
        if (size > 0) {
            const unit = 1 / Math.sqrt(size);
            mx *= unit; my *= unit; mz *= unit;
        } else mx = my = mz = 0;
        hits.push({ distance, x, y, z, face: Math.floor(k / 3), a, b, c, nx: mx, ny: my, nz: mz });
    }
    return hits;
}
