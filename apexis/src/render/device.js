// The rendering interface and backend selection.
//
// A device provides:
//   kind, caps {backend, zeroToOneDepth, maxAnisotropy, maxTextureSize, gpuTimer, adapter}
//   createBuffer({label, usage: 'vertex'|'index'|'uniform', data | size, dynamic}) -> {write, destroy}
//   createTexture({label, width, height, layers, data, mipmaps}) -> {destroy}   (RGBA8 array)
//   createShadowMap({label, size}) -> {destroy}
//   createPipeline({label, glsl, wgsl, vertexBuffers, uniforms, textures, depth, blend, cull, topology})
//   createBindGroup(pipeline, {uniforms: [buffer], textures: [texture]}) -> {destroy}
//   resize(width, height)
//   beginFrame() -> {beginPass({target, clearColor, clearDepth}) -> pass, submit()}
//   pass: setPipeline, setBindGroup, setVertexBuffer(slot, buffer, offset), setIndexBuffer(buffer),
//         draw(vertexCount, instanceCount, firstVertex), drawIndexed(indexCount, instanceCount), end
//   onLost(f), onRestored(f), loseContext(), restoreContext(), destroy()
//   stats (live resources), lastFrame (draw calls, triangles, lines, upload bytes), gpuMs
//
// Resources are owned by the device and rebuilt by it after a lost context.

import { WebGL2Device } from './webgl2.js';

export const BACKENDS = ['webgl2'];

/**
 * backend: 'auto' or one of BACKENDS. Returns {device, attempts}; throws with every failed
 * attempt listed when none works.
 */
export async function createDevice(canvas, { backend = 'auto', antialias = true } = {}) {
    const attempts = [];
    const order = backend === 'auto' ? BACKENDS : [backend];
    for (const name of order) {
        try {
            if (name !== 'webgl2') throw new Error('this build has no such renderer backend');
            return { device: new WebGL2Device(canvas, { antialias }), attempts };
        } catch (error) {
            attempts.push({ backend: name, error: error.message });
        }
    }
    const error = new Error(attempts.map((a) => `${a.backend}: ${a.error}`).join('; '));
    error.attempts = attempts;
    throw error;
}
