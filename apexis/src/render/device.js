// The rendering interface and backend selection.
//
// A device provides:
//   kind, caps {backend, zeroToOneDepth, maxAnisotropy, maxTextureSize, gpuTimer, adapter}
//   createBuffer({label, usage: 'vertex'|'index'|'uniform', data | size, dynamic}) -> {write, destroy}
//   createTexture({label, width, height, layers, data, mipmaps}) -> {destroy}   (RGBA8 array)
//   createShadowMap({label, size}) -> {destroy}
//   createPipeline({label, glsl, wgsl, target: 'canvas'|'shadow', vertexBuffers, uniforms, textures,
//                   depth, blend, cull, topology})
//   createBindGroup(pipeline, {uniforms: [buffer], textures: [texture]}) -> {destroy}
//   resize(width, height)
//   beginFrame() -> {beginPass({target, clearColor, clearDepth}) -> pass, submit()}
//   pass: setPipeline, setBindGroup, setVertexBuffer(slot, buffer, offset), setIndexBuffer(buffer),
//         draw(vertexCount, instanceCount, firstVertex), drawIndexed(indexCount, instanceCount), end
//   check(build) -> Promise of build(), rejected if the backend finds anything in it invalid
//   onLost(f), onRestored(f), onFailed(f) (lost and cannot be restored), loseContext(),
//   restoreContext(), destroy()
//   stats (live resources), lastFrame (draw calls, triangles, lines, upload bytes), gpuMs
//
// Resources are owned by the device and rebuilt by it after a lost context.

import { WebGL2Device } from './webgl2.js';
import { WebGPUDevice } from './webgpu.js';

export const BACKENDS = ['webgl2', 'webgpu'];

const CREATE = {
    webgl2: (canvas, options) => new WebGL2Device(canvas, options),
    webgpu: (canvas, options) => WebGPUDevice.create(canvas, options),
};
// 'auto' is WebGL 2 until measurements justify another default. Asking for WebGPU falls back to it.
const ORDER = { auto: ['webgl2'], webgpu: ['webgpu', 'webgl2'] };

/** The backend `choice` asks for first. */
export const preferred = (choice) => (ORDER[choice] || [choice])[0];

/**
 * backend: 'auto' or one of BACKENDS. Returns {device, canvas, attempts}; throws with every failed
 * attempt listed when none works. `freshCanvas` supplies a new canvas for a later attempt: a canvas
 * keeps the first context type it was given.
 */
export async function createDevice(canvas, { backend = 'auto', antialias = true, freshCanvas } = {}) {
    const attempts = [];
    for (const name of ORDER[backend] || [backend]) {
        try {
            if (!CREATE[name]) throw new Error('this build has no such renderer backend');
            if (attempts.length && freshCanvas) canvas = freshCanvas();
            return { device: await CREATE[name](canvas, { antialias }), canvas, attempts };
        } catch (error) {
            attempts.push({ backend: name, error: error.message });
        }
    }
    const error = new Error(attempts.map((a) => `${a.backend}: ${a.error}`).join('; '));
    error.attempts = attempts;
    throw error;
}
