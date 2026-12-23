// APEXIS core math. Browser-free: used by the simulation, the renderer, tools and tests.
//
// Conventions, defined here once (see docs/branches/engine/ARCHITECTURE.md):
//  - distances in metres, simulation time in seconds, timestamps in milliseconds
//  - right-handed world, +Y up; a view at yaw 0 and pitch 0 looks down -Z
//  - yaw turns about +Y (positive turns left), pitch about the view's +X (positive looks up)
//  - matrices are column-major Float32Array(16) that multiply column vectors (GL/WebGPU layout)
//  - projections take `zeroToOne`: false for WebGL clip depth [-1, 1], true for WebGPU [0, 1]

export const EPSILON = 1e-9;
export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;

export function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
}
/** Moves `value` toward `target` by at most `maxDelta`. */
export function approach(value, target, maxDelta) {
    if (value < target) return Math.min(value + maxDelta, target);
    return Math.max(value - maxDelta, target);
}
/** Wraps an angle into (-PI, PI]. */
export function wrapAngle(a) {
    let r = (a + Math.PI) % TAU;
    if (r <= 0) r += TAU;
    return r - Math.PI;
}
export function lerpAngle(a, b, t) { return a + wrapAngle(b - a) * t; }

// ---------------------------------------------------------------- vec3 ({x, y, z})

export function vec3(x = 0, y = 0, z = 0) { return { x, y, z }; }
export function set3(out, x, y, z) { out.x = x; out.y = y; out.z = z; return out; }
export function copy3(out, a) { out.x = a.x; out.y = a.y; out.z = a.z; return out; }
export function clone3(a) { return { x: a.x, y: a.y, z: a.z }; }
export function add3(out, a, b) { return set3(out, a.x + b.x, a.y + b.y, a.z + b.z); }
export function sub3(out, a, b) { return set3(out, a.x - b.x, a.y - b.y, a.z - b.z); }
export function scale3(out, a, s) { return set3(out, a.x * s, a.y * s, a.z * s); }
export function addScaled3(out, a, b, s) { return set3(out, a.x + b.x * s, a.y + b.y * s, a.z + b.z * s); }
export function dot3(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
export function cross3(out, a, b) {
    return set3(out, a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}
export function lengthSq3(a) { return a.x * a.x + a.y * a.y + a.z * a.z; }
export function length3(a) { return Math.sqrt(lengthSq3(a)); }
export function distance3(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
/** Unit vector, or (0,0,0) for a degenerate input (never NaN). */
export function normalize3(out, a) {
    const len = length3(a);
    if (len < EPSILON) return set3(out, 0, 0, 0);
    return scale3(out, a, 1 / len);
}
export function lerp3(out, a, b, t) {
    return set3(out, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
}

/** Unit view direction for yaw/pitch (yaw 0, pitch 0 is -Z). */
export function directionFromAngles(out, yaw, pitch) {
    const cp = Math.cos(pitch);
    return set3(out, -Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
}
export function anglesFromDirection(d) {
    const flat = Math.hypot(d.x, d.z);
    return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, flat) };
}

// ---------------------------------------------------------------- quaternion ({x, y, z, w})

export function quat(x = 0, y = 0, z = 0, w = 1) { return { x, y, z, w }; }
export function quatFromAxisAngle(out, axis, angle) {
    const s = Math.sin(angle / 2);
    out.x = axis.x * s; out.y = axis.y * s; out.z = axis.z * s; out.w = Math.cos(angle / 2);
    return out;
}
/** Rotation applied as yaw (about Y), then pitch (about X), then roll (about Z). */
export function quatFromYawPitchRoll(out, yaw, pitch = 0, roll = 0) {
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2);
    const cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
    const cr = Math.cos(roll / 2), sr = Math.sin(roll / 2);
    out.x = cy * sp * cr + sy * cp * sr;
    out.y = sy * cp * cr - cy * sp * sr;
    out.z = cy * cp * sr - sy * sp * cr;
    out.w = cy * cp * cr + sy * sp * sr;
    return out;
}
export function quatMultiply(out, a, b) {
    const x = a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y;
    const y = a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x;
    const z = a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w;
    const w = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z;
    out.x = x; out.y = y; out.z = z; out.w = w;
    return out;
}
export function quatNormalize(out, q) {
    const len = Math.hypot(q.x, q.y, q.z, q.w);
    if (len < EPSILON) { out.x = 0; out.y = 0; out.z = 0; out.w = 1; return out; }
    out.x = q.x / len; out.y = q.y / len; out.z = q.z / len; out.w = q.w / len;
    return out;
}
export function quatConjugate(out, q) { out.x = -q.x; out.y = -q.y; out.z = -q.z; out.w = q.w; return out; }
export function quatSlerp(out, a, b, t) {
    let cos = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
    let bx = b.x, by = b.y, bz = b.z, bw = b.w;
    if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
    let k0 = 1 - t, k1 = t;
    // nearly parallel: a linear blend avoids dividing by a vanishing sine
    if (cos < 0.9995) {
        const theta = Math.acos(cos), sin = Math.sin(theta);
        k0 = Math.sin((1 - t) * theta) / sin;
        k1 = Math.sin(t * theta) / sin;
    }
    out.x = a.x * k0 + bx * k1; out.y = a.y * k0 + by * k1;
    out.z = a.z * k0 + bz * k1; out.w = a.w * k0 + bw * k1;
    return quatNormalize(out, out);
}
export function quatRotate(out, q, v) {
    const tx = 2 * (q.y * v.z - q.z * v.y);
    const ty = 2 * (q.z * v.x - q.x * v.z);
    const tz = 2 * (q.x * v.y - q.y * v.x);
    return set3(out,
        v.x + q.w * tx + (q.y * tz - q.z * ty),
        v.y + q.w * ty + (q.z * tx - q.x * tz),
        v.z + q.w * tz + (q.x * ty - q.y * tx));
}
/** Shortest rotation taking unit vector `from` onto unit vector `to`. */
export function quatFromUnitVectors(out, from, to) {
    let r = dot3(from, to) + 1;
    if (r < 1e-6) {
        // opposite directions: any axis perpendicular to `from`
        if (Math.abs(from.x) > Math.abs(from.z)) { out.x = -from.y; out.y = from.x; out.z = 0; }
        else { out.x = 0; out.y = -from.z; out.z = from.y; }
        out.w = 0;
    } else {
        out.x = from.y * to.z - from.z * to.y;
        out.y = from.z * to.x - from.x * to.z;
        out.z = from.x * to.y - from.y * to.x;
        out.w = r;
    }
    return quatNormalize(out, out);
}

// ---------------------------------------------------------------- mat4 (column-major)

export function mat4() {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
}
export function mat4Identity(out) {
    out.fill(0);
    out[0] = out[5] = out[10] = out[15] = 1;
    return out;
}
/** out = a * b (applies b first, then a). `out` may alias either input. */
export function mat4Multiply(out, a, b) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    for (let c = 0; c < 4; c++) {
        const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
        out[c * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
        out[c * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
        out[c * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
        out[c * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    }
    return out;
}
/** Translation * rotation * scale, written into `out` at `offset` (floats). */
export function mat4Compose(out, px, py, pz, q, sx, sy, sz, offset = 0) {
    const x = q.x, y = q.y, z = q.z, w = q.w;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    out[offset] = (1 - (yy + zz)) * sx;
    out[offset + 1] = (xy + wz) * sx;
    out[offset + 2] = (xz - wy) * sx;
    out[offset + 3] = 0;
    out[offset + 4] = (xy - wz) * sy;
    out[offset + 5] = (1 - (xx + zz)) * sy;
    out[offset + 6] = (yz + wx) * sy;
    out[offset + 7] = 0;
    out[offset + 8] = (xz + wy) * sz;
    out[offset + 9] = (yz - wx) * sz;
    out[offset + 10] = (1 - (xx + yy)) * sz;
    out[offset + 11] = 0;
    out[offset + 12] = px;
    out[offset + 13] = py;
    out[offset + 14] = pz;
    out[offset + 15] = 1;
    return out;
}
/** Inverse of a general 4x4 matrix, or null if it is singular. */
export function mat4Invert(out, a) {
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (Math.abs(det) < 1e-12) return null;
    det = 1 / det;
    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
}
export function mat4Perspective(out, fovY, aspect, near, far, zeroToOne = false) {
    const f = 1 / Math.tan(fovY / 2);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[11] = -1;
    if (zeroToOne) {
        out[10] = far / (near - far);
        out[14] = (far * near) / (near - far);
    } else {
        out[10] = (far + near) / (near - far);
        out[14] = (2 * far * near) / (near - far);
    }
    return out;
}
export function mat4Ortho(out, left, right, bottom, top, near, far, zeroToOne = false) {
    out.fill(0);
    out[0] = 2 / (right - left);
    out[5] = 2 / (top - bottom);
    out[12] = -(right + left) / (right - left);
    out[13] = -(top + bottom) / (top - bottom);
    out[15] = 1;
    if (zeroToOne) {
        out[10] = 1 / (near - far);
        out[14] = near / (near - far);
    } else {
        out[10] = 2 / (near - far);
        out[14] = (far + near) / (near - far);
    }
    return out;
}
export function mat4LookAt(out, eye, target, up) {
    let zx = eye.x - target.x, zy = eye.y - target.y, zz = eye.z - target.z;
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;
    let xx = up.y * zz - up.z * zy, xy = up.z * zx - up.x * zz, xz = up.x * zy - up.y * zx;
    len = Math.hypot(xx, xy, xz);
    if (len < EPSILON) { xx = 1; xy = 0; xz = 0; len = 1; }
    xx /= len; xy /= len; xz /= len;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
    out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
    out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
    out[12] = -(xx * eye.x + xy * eye.y + xz * eye.z);
    out[13] = -(yx * eye.x + yy * eye.y + yz * eye.z);
    out[14] = -(zx * eye.x + zy * eye.y + zz * eye.z);
    out[15] = 1;
    return out;
}
export function mat4TransformPoint(out, m, p) {
    const x = p.x, y = p.y, z = p.z;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
    return set3(out,
        (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
        (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
        (m[2] * x + m[6] * y + m[10] * z + m[14]) / w);
}
export function mat4TransformDirection(out, m, d) {
    const x = d.x, y = d.y, z = d.z;
    return set3(out,
        m[0] * x + m[4] * y + m[8] * z,
        m[1] * x + m[5] * y + m[9] * z,
        m[2] * x + m[6] * y + m[10] * z);
}
