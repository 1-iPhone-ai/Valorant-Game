// Perspective camera matrices. A camera is {x, y, z, yaw, pitch, roll, fovY, near, far}
// with the conventions of core/math.js.

import { mat4, mat4Compose, mat4Invert, mat4Multiply, mat4Perspective, quat, quatFromYawPitchRoll } from '../core/math.js';

export function createCameraMatrices() {
    return { world: mat4(), view: mat4(), projection: mat4(), viewProjection: mat4(), inverseViewProjection: mat4() };
}

export function updateCamera(out, camera, aspect, zeroToOne) {
    const q = quatFromYawPitchRoll(quat(), camera.yaw, camera.pitch, camera.roll || 0);
    mat4Compose(out.world, camera.x, camera.y, camera.z, q, 1, 1, 1);
    mat4Invert(out.view, out.world);
    mat4Perspective(out.projection, camera.fovY, aspect, camera.near ?? 0.05, camera.far ?? 200, zeroToOne);
    mat4Multiply(out.viewProjection, out.projection, out.view);
    mat4Invert(out.inverseViewProjection, out.viewProjection);
    return out;
}
