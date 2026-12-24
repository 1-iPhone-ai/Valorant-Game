// The APEXIS renderer. Draws a loaded scene, posed parts (actors and the first-person model),
// sprites and debug lines through the device interface (device.js). Holds no simulation state.
//
// Passes: sun shadow map, scene (opaque, sky, decals, additive), first-person model over a
// cleared depth buffer, debug lines on top.

import { mat4, mat4Compose, mat4Multiply, mat4Ortho, mat4LookAt, mat4TransformPoint, quat, quatFromAxisAngle, quatFromUnitVectors, vec3 } from '../core/math.js';
import { footprintBounds } from '../physics/shapes.js';
import { boxMesh, wedgeMesh, sphereMesh, cylinderMesh } from './mesh.js';
import { LIT, DEPTH, SKY, FX, LINES, FRAME_FLOATS } from './shaders-glsl.js';
import * as WGSL from './shaders-wgsl.js';
import { createDevice } from './device.js';
import { MATERIALS } from '../framework/materials.js';
import { linearColor } from './materials.js';
import { buildTextureLayers } from './textures.js';
import { createCameraMatrices, updateCamera } from './camera.js';
import { SpriteList } from './effects.js';

const INSTANCE_FLOATS = 24;
const MAX_LIGHTS = 6;
const UP = { x: 0, y: 1, z: 0 };
const IDENTITY_QUAT = quat();

const MESH_LAYOUT = {
    arrayStride: 24, stepMode: 'vertex',
    attributes: [
        { shaderLocation: 0, format: 'float32x3', offset: 0 },
        { shaderLocation: 1, format: 'float32x3', offset: 12 },
    ],
};
const INSTANCE_LAYOUT = {
    arrayStride: INSTANCE_FLOATS * 4, stepMode: 'instance',
    attributes: [2, 3, 4, 5, 6, 7].map((shaderLocation, i) => ({ shaderLocation, format: 'float32x4', offset: i * 16 })),
};
const SHADOW_MESH_LAYOUT = { arrayStride: 24, stepMode: 'vertex', attributes: [{ shaderLocation: 0, format: 'float32x3', offset: 0 }] };
const SHADOW_INSTANCE_LAYOUT = { arrayStride: INSTANCE_FLOATS * 4, stepMode: 'instance', attributes: INSTANCE_LAYOUT.attributes.slice(0, 4) };
const SPRITE_LAYOUT = {
    arrayStride: 48, stepMode: 'instance',
    attributes: [0, 1, 2].map((shaderLocation, i) => ({ shaderLocation, format: 'float32x4', offset: i * 16 })),
};
const LINE_LAYOUT = {
    arrayStride: 24, stepMode: 'vertex',
    attributes: [
        { shaderLocation: 0, format: 'float32x3', offset: 0 },
        { shaderLocation: 1, format: 'float32x3', offset: 12 },
    ],
};

/**
 * A device and a renderer on it. When WebGPU cannot start, or rejects the renderer, WebGL 2 takes
 * its place on a new canvas. Returns {device, renderer, canvas, attempts}; `attempts` lists what
 * failed on the way.
 */
export async function createRenderer(canvas, { backend = 'auto', freshCanvas, scene, shadows = true, textures, materials, models } = {}) {
    let created = await createDevice(canvas, { backend, freshCanvas });
    const attempts = [...created.attempts];
    const build = (device) => () => new Renderer(device, { scene, shadows, textures, materials, models });
    try {
        const renderer = await created.device.check(build(created.device));
        return { device: created.device, renderer, canvas: created.canvas, attempts };
    } catch (error) {
        const failed = created.device;
        failed.destroy();
        if (failed.kind === 'webgl2') throw error;
        attempts.push({ backend: failed.kind, error: error.message });
    }
    created = await createDevice(freshCanvas(), { backend: 'webgl2', freshCanvas });
    const renderer = build(created.device)();
    return { device: created.device, renderer, canvas: created.canvas, attempts };
}

export class Renderer {
    /**
     * `scene` is loaded scene data (framework/scene.js). `materials` names every material it uses
     * (`textures` must have their layers) and `models` every mesh: {id: {vertices, indices}}.
     */
    constructor(device, { scene, shadowSize = 2048, textureSize = 256, shadows = true, textures, materials = MATERIALS, models = {} } = {}) {
        this.device = device;
        this.shadows = shadows;
        this.shadowSize = shadowSize;
        this.width = 1;
        this.height = 1;
        this.pixelRatio = 1;
        this.viewFovY = 50 * Math.PI / 180;

        this.materials = materialTable(materials);
        this.models = new Map();
        this.meshes = {
            box: this.createMesh('box', boxMesh()),
            wedge: this.createMesh('wedge', wedgeMesh()),
            sphere: this.createMesh('sphere', sphereMesh()),
            cylinder: this.createMesh('cylinder', cylinderMesh()),
        };
        this.staticBatches = [];
        this.addModels(models);
        this.actors = new PartBatch(this, 768, 'actors'); // room for a project's 32 targets
        this.view = new PartBatch(this, 96, 'viewmodel');

        this.alphaSprites = this.createSpriteBatch('sprites-alpha', 768);
        this.addSprites = this.createSpriteBatch('sprites-add', 768);
        this.viewSprites = this.createSpriteBatch('sprites-view', 16);
        this.lineCapacity = 6000 * 12 * 4;
        this.lineBuffer = device.createBuffer({ label: 'lines', usage: 'vertex', size: this.lineCapacity, dynamic: true });
        this.lineVertices = 0;

        this.frameData = new Float32Array(FRAME_FLOATS);
        this.viewFrameData = new Float32Array(FRAME_FLOATS);
        this.frameUniforms = device.createBuffer({ label: 'frame', usage: 'uniform', size: FRAME_FLOATS * 4, dynamic: true });
        this.viewUniforms = device.createBuffer({ label: 'view-frame', usage: 'uniform', size: FRAME_FLOATS * 4, dynamic: true });

        const { width, height, layers, data } = textures || buildTextureLayers(textureSize);
        this.albedo = device.createTexture({ label: 'albedo', width, height, layers, data });
        this.shadowMap = device.createShadowMap({ label: 'sun-shadow', size: shadowSize });
        this.setScene(scene);

        this.createPipelines();
        this.camera = createCameraMatrices();
        this.viewCamera = createCameraMatrices();
    }

    /** Changes what is drawn around the actors: geometry, lights, sky and the sun's shadow. */
    setScene(scene) {
        this.environment = scene.environment;
        this.lights = scene.lights.slice(0, MAX_LIGHTS - 1); // the last slot is for muzzle flashes
        for (const batch of this.staticBatches) batch.buffer.destroy();
        const plain = scene.boxes.filter((e) => !e.mesh);
        this.staticBatches = [
            this.createStaticBatch(this.meshes.box, plain, 'box'),
            this.createStaticBatch(this.meshes.wedge, scene.ramps, 'wedge'),
            ...[...this.models].map(([id, mesh]) => this.createStaticBatch(mesh, scene.boxes.filter((e) => e.mesh === id), 'model')),
        ].filter(Boolean);
        this.fitShadow(scene.colliders);
        if (this.shadowUniforms) this.shadowUniforms.write(this.lightViewProjection);
        else this.shadowUniforms = this.device.createBuffer({ label: 'shadow', usage: 'uniform', data: this.lightViewProjection });
    }

    addModels(models) {
        for (const [id, mesh] of Object.entries(models)) this.models.set(id, this.createMesh(`model-${id}`, mesh));
    }

    /**
     * Replaces materials, textures and meshes (the editor, when a project's assets change).
     * `scene` is then drawn with them.
     */
    setAssets({ materials = MATERIALS, textures, models = {}, scene }) {
        this.materials = materialTable(materials);
        this.actors.materials = this.materials;
        this.view.materials = this.materials;
        for (const mesh of this.models.values()) { mesh.vertexBuffer.destroy(); mesh.indexBuffer.destroy(); }
        this.models.clear();
        this.addModels(models);
        const old = this.albedo;
        const { width, height, layers, data } = textures || buildTextureLayers();
        this.albedo = this.device.createTexture({ label: 'albedo', width, height, layers, data });
        this.createBindGroups();
        old.destroy();
        this.setScene(scene);
    }

    createPipelines() {
        const device = this.device;
        this.pipelines = {
            lit: device.createPipeline({
                label: 'lit', glsl: LIT, wgsl: WGSL.LIT, vertexBuffers: [MESH_LAYOUT, INSTANCE_LAYOUT], uniforms: ['Frame'],
                textures: [{ name: 'uAlbedo', type: 'array' }, { name: 'uShadow', type: 'depth' }],
                depth: { write: true, compare: 'less' }, blend: null, cull: 'back', topology: 'triangle-list',
            }),
            depth: device.createPipeline({
                label: 'shadow', glsl: DEPTH, wgsl: WGSL.DEPTH, target: 'shadow', vertexBuffers: [SHADOW_MESH_LAYOUT, SHADOW_INSTANCE_LAYOUT], uniforms: ['Shadow'],
                textures: [], depth: { write: true, compare: 'less' }, blend: null, cull: 'back', topology: 'triangle-list',
            }),
            sky: device.createPipeline({
                label: 'sky', glsl: SKY, wgsl: WGSL.SKY, vertexBuffers: [], uniforms: ['Frame'], textures: [],
                depth: { write: false, compare: 'less-equal' }, blend: null, cull: 'none', topology: 'triangle-list',
            }),
            spritesAlpha: device.createPipeline({
                label: 'sprites-alpha', glsl: FX, wgsl: WGSL.FX, vertexBuffers: [SPRITE_LAYOUT], uniforms: ['Frame'], textures: [],
                depth: { write: false, compare: 'less-equal' }, blend: 'alpha', cull: 'none', topology: 'triangle-list',
            }),
            spritesAdditive: device.createPipeline({
                label: 'sprites-additive', glsl: FX, wgsl: WGSL.FX, vertexBuffers: [SPRITE_LAYOUT], uniforms: ['Frame'], textures: [],
                depth: { write: false, compare: 'less-equal' }, blend: 'additive', cull: 'none', topology: 'triangle-list',
            }),
            lines: device.createPipeline({
                label: 'lines', glsl: LINES, wgsl: WGSL.LINES, vertexBuffers: [LINE_LAYOUT], uniforms: ['Frame'], textures: [],
                depth: null, blend: null, cull: 'none', topology: 'line-list',
            }),
        };
        this.createBindGroups();
    }

    createBindGroups() {
        const device = this.device;
        if (this.groups) for (const group of Object.values(this.groups)) group.destroy();
        const textures = [this.albedo, this.shadowMap];
        this.groups = {
            lit: device.createBindGroup(this.pipelines.lit, { uniforms: [this.frameUniforms], textures }),
            viewLit: device.createBindGroup(this.pipelines.lit, { uniforms: [this.viewUniforms], textures }),
            depth: device.createBindGroup(this.pipelines.depth, { uniforms: [this.shadowUniforms] }),
            frame: device.createBindGroup(this.pipelines.sky, { uniforms: [this.frameUniforms] }),
            viewFrame: device.createBindGroup(this.pipelines.spritesAdditive, { uniforms: [this.viewUniforms] }),
        };
    }

    createMesh(label, { vertices, indices }) {
        return {
            vertexBuffer: this.device.createBuffer({ label: `${label}-vertices`, usage: 'vertex', data: vertices }),
            indexBuffer: this.device.createBuffer({ label: `${label}-indices`, usage: 'index', data: indices }),
            indexCount: indices.length,
        };
    }

    createStaticBatch(mesh, entities, label) {
        if (!entities.length) return null;
        const data = new Float32Array(entities.length * INSTANCE_FLOATS);
        const q = quat();
        entities.forEach((e, i) => {
            const offset = i * INSTANCE_FLOATS;
            quatFromAxisAngle(q, UP, e.yaw || 0);
            mat4Compose(data, e.position[0], e.position[1], e.position[2], q, e.size[0], e.size[1], e.size[2], offset);
            data.set(this.materials.get(e.material), offset + 16);
        });
        return {
            mesh, count: entities.length,
            buffer: this.device.createBuffer({ label: `static-${label}`, usage: 'vertex', data }),
        };
    }

    createSpriteBatch(label, capacity) {
        const list = new SpriteList(capacity);
        return { list, buffer: this.device.createBuffer({ label, usage: 'vertex', size: list.data.byteLength, dynamic: true }) };
    }

    /** Orthographic sun frustum around all solid geometry; fixed, so shadows never shimmer. */
    fitShadow(colliders) {
        let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (const c of colliders) {
            const b = footprintBounds(c);
            minX = Math.min(minX, b.minX); maxX = Math.max(maxX, b.maxX);
            minZ = Math.min(minZ, b.minZ); maxZ = Math.max(maxZ, b.maxZ);
            minY = Math.min(minY, c.minY); maxY = Math.max(maxY, c.maxY);
        }
        if (!colliders.length) [minX, minY, minZ, maxX, maxY, maxZ] = [-10, 0, -10, 10, 0, 10]; // an empty editor scene
        maxY += 2.5; // standing figures
        const [sx, sy, sz] = this.environment.sunDirection;
        const length = Math.hypot(sx, sy, sz);
        this.sunDirection = vec3(sx / length, sy / length, sz / length);
        const center = vec3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
        const eye = vec3(center.x + this.sunDirection.x * 80, center.y + this.sunDirection.y * 80, center.z + this.sunDirection.z * 80);
        const up = Math.abs(this.sunDirection.y) > 0.99 ? vec3(0, 0, 1) : UP;
        const view = mat4LookAt(mat4(), eye, center, up);
        let l = Infinity, r = -Infinity, btm = Infinity, t = -Infinity, near = Infinity, far = -Infinity;
        for (let i = 0; i < 8; i++) {
            const p = mat4TransformPoint(vec3(), view, vec3(i & 1 ? maxX : minX, i & 2 ? maxY : minY, i & 4 ? maxZ : minZ));
            l = Math.min(l, p.x); r = Math.max(r, p.x);
            btm = Math.min(btm, p.y); t = Math.max(t, p.y);
            near = Math.min(near, -p.z); far = Math.max(far, -p.z);
        }
        near -= 1; far += 1;
        const zeroToOne = this.device.caps.zeroToOneDepth;
        const projection = mat4Ortho(mat4(), l, r, btm, t, near, far, zeroToOne);
        this.lightViewProjection = mat4Multiply(mat4(), projection, view);
        // world -> [0, 1] shadow texture coordinates and depth
        const bias = mat4();
        bias[0] = 0.5; bias[12] = 0.5;
        bias[5] = zeroToOne ? -0.5 : 0.5; bias[13] = 0.5;
        if (!zeroToOne) { bias[10] = 0.5; bias[14] = 0.5; }
        this.shadowMatrix = mat4Multiply(mat4(), bias, this.lightViewProjection);
        this.shadowBias = 0.04 / (far - near); // 4 cm, in depth units
    }

    /** CSS size of the canvas and the buffer pixels per CSS pixel wanted (fewer if the GPU cannot). */
    resize(cssWidth, cssHeight, pixelRatio = 1) {
        pixelRatio = Math.min(pixelRatio, this.device.caps.maxTextureSize / Math.max(1, cssWidth, cssHeight));
        this.pixelRatio = pixelRatio;
        this.width = Math.max(1, Math.round(cssWidth * pixelRatio));
        this.height = Math.max(1, Math.round(cssHeight * pixelRatio));
        this.device.resize(this.width, this.height);
    }

    writeFrame(data, buffer, matrices, camera, time, flash) {
        const env = this.environment;
        data.set(matrices.viewProjection, 0);
        data.set(this.shadowMatrix, 16);
        data.set(matrices.inverseViewProjection, 32);
        let o = 48;
        const vec4 = (x, y, z, w) => { data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = w; o += 4; };
        const s = this.sunDirection;
        vec4(camera.x, camera.y, camera.z, time);
        vec4(s.x, s.y, s.z, env.sunIntensity);
        vec4(...env.sunColor, 1);
        vec4(...env.skyColor, 1);
        vec4(...env.groundColor, env.ambientIntensity);
        vec4(...env.horizonColor, 1);
        vec4(...env.fogColor, env.fogDensity);
        const lights = flash ? [...this.lights, flash] : this.lights;
        vec4(env.exposure, 1 / this.shadowSize, lights.length, this.shadows ? this.shadowBias : 0);
        data.fill(0, o);
        lights.forEach((light, i) => {
            const p = light.position, c = light.color, k = light.intensity;
            data.set([p[0], p[1], p[2], light.radius], o + i * 4);
            data.set([c[0] * k, c[1] * k, c[2] * k, 1], o + MAX_LIGHTS * 4 + i * 4);
        });
        buffer.write(data);
    }

    /**
     * frame: {camera, time, parts, viewParts, effects, lines, flash, viewFovY}
     * viewParts are in camera space (x right, y up, -z forward).
     */
    render({ camera, time = 0, parts = [], viewParts = [], effects = null, lines = null, flash = null, viewFovY = this.viewFovY }) {
        const device = this.device;
        if (device.lost) return;
        const frame = device.beginFrame(); // first, so that this frame's uploads are counted as its own
        const aspect = this.width / this.height;
        const zeroToOne = device.caps.zeroToOneDepth;
        updateCamera(this.camera, camera, aspect, zeroToOne);
        updateCamera(this.viewCamera, { ...camera, fovY: viewFovY, near: 0.01, far: 20 }, aspect, zeroToOne);
        this.writeFrame(this.frameData, this.frameUniforms, this.camera, camera, time, flash);
        this.writeFrame(this.viewFrameData, this.viewUniforms, this.viewCamera, camera, time, flash);

        this.actors.fill(parts, null);
        this.view.fill(viewParts, this.camera.world);
        if (effects) effects.write(this.alphaSprites.list, this.addSprites.list, this.viewSprites.list);
        else { this.alphaSprites.list.clear(); this.addSprites.list.clear(); this.viewSprites.list.clear(); }
        for (const batch of [this.alphaSprites, this.addSprites, this.viewSprites]) {
            if (batch.list.count) batch.buffer.write(batch.list.data.subarray(0, batch.list.count * 12));
        }
        // never past the buffer: beyond its room, the last lines are left out
        this.lineVertices = lines ? Math.min(lines.vertices, this.lineCapacity / 24) : 0;
        if (this.lineVertices) this.lineBuffer.write(lines.data.subarray(0, this.lineVertices * 6));

        if (this.shadows) {
            const shadow = frame.beginPass({ label: 'shadow', target: this.shadowMap, clearDepth: 1 });
            shadow.setPipeline(this.pipelines.depth);
            shadow.setBindGroup(this.groups.depth);
            this.drawStatic(shadow);
            this.actors.draw(shadow);
            shadow.end();
        }

        const scene = frame.beginPass({ label: 'scene', target: 'canvas', clearColor: [0, 0, 0, 1], clearDepth: 1 });
        scene.setPipeline(this.pipelines.lit);
        scene.setBindGroup(this.groups.lit);
        this.drawStatic(scene);
        this.actors.draw(scene);
        scene.setPipeline(this.pipelines.sky);
        scene.setBindGroup(this.groups.frame);
        scene.draw(3);
        this.drawSprites(scene, this.pipelines.spritesAlpha, this.groups.frame, this.alphaSprites);
        this.drawSprites(scene, this.pipelines.spritesAdditive, this.groups.frame, this.addSprites);
        scene.end();

        if (viewParts.length || this.viewSprites.list.count) {
            const view = frame.beginPass({ label: 'weapon', target: 'canvas', clearDepth: 1 });
            view.setPipeline(this.pipelines.lit);
            view.setBindGroup(this.groups.viewLit);
            this.view.draw(view);
            this.drawSprites(view, this.pipelines.spritesAdditive, this.groups.viewFrame, this.viewSprites);
            view.end();
        }

        if (this.lineVertices) {
            const debug = frame.beginPass({ label: 'debug', target: 'canvas' });
            debug.setPipeline(this.pipelines.lines);
            debug.setBindGroup(this.groups.frame);
            debug.setVertexBuffer(0, this.lineBuffer);
            debug.draw(this.lineVertices);
            debug.end();
        }
        frame.submit();
    }

    drawStatic(pass) {
        for (const batch of this.staticBatches) {
            pass.setVertexBuffer(0, batch.mesh.vertexBuffer);
            pass.setVertexBuffer(1, batch.buffer);
            pass.setIndexBuffer(batch.mesh.indexBuffer);
            pass.drawIndexed(batch.mesh.indexCount, batch.count);
        }
    }

    drawSprites(pass, pipeline, group, batch) {
        if (!batch.list.count) return;
        pass.setPipeline(pipeline);
        pass.setBindGroup(group);
        pass.setVertexBuffer(0, batch.buffer);
        pass.setIndexBuffer(null);
        pass.draw(6, batch.list.count);
    }

    /** World position of a point given in camera space, for effects attached to the view. */
    viewToWorld(point) {
        return mat4TransformPoint(vec3(), this.camera.world, point);
    }
}

/** Dynamic instances built from parts each frame: boxes, spheres and capsules. */
class PartBatch {
    constructor(renderer, capacity, label) {
        this.materials = renderer.materials;
        this.scratch = mat4();
        this.q = quat();
        this.lists = ['box', 'sphere', 'cylinder'].map((key) => {
            const data = new Float32Array(capacity * INSTANCE_FLOATS);
            const buffer = renderer.device.createBuffer({ label: `${label}-${key}`, usage: 'vertex', size: data.byteLength, dynamic: true });
            return { key, mesh: renderer.meshes[key], data, buffer, count: 0, capacity };
        });
        [this.box, this.sphere, this.cylinder] = this.lists;
    }

    fill(parts, parent) {
        for (const list of this.lists) list.count = 0;
        for (const part of parts) this.add(part, parent);
        for (const list of this.lists) {
            if (list.count) list.buffer.write(list.data.subarray(0, list.count * INSTANCE_FLOATS));
        }
    }

    add(part, parent) {
        const material = this.materials.get(part.material) || this.materials.get('armor');
        if (part.shape === 'cylinder') { // upright, open: {c, r, h}
            this.push(this.cylinder, part.c, null, part.r, part.h, part.r, material, parent);
        } else if (part.shape === 'disc') { // a lid: a flattened sphere {c, r, h}
            this.push(this.sphere, part.c, null, part.r, part.h, part.r, material, parent);
        } else if (part.shape === 'box') {
            const h = part.half;
            this.push(this.box, part.c, part.q, h.x * 2, h.y * 2, h.z * 2, material, parent);
        } else if (part.shape === 'sphere') {
            this.push(this.sphere, part.c, null, part.r, part.r, part.r, material, parent);
        } else {
            const { a, b, r } = part;
            const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
            const length = Math.hypot(dx, dy, dz);
            if (length > 1e-5) {
                quatFromUnitVectors(this.q, UP, { x: dx / length, y: dy / length, z: dz / length });
                const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
                this.push(this.cylinder, mid, this.q, r, length, r, material, parent);
            }
            this.push(this.sphere, a, null, r, r, r, material, parent);
            this.push(this.sphere, b, null, r, r, r, material, parent);
        }
    }

    push(list, c, q, sx, sy, sz, material, parent) {
        if (list.count >= list.capacity) return;
        const offset = list.count * INSTANCE_FLOATS;
        mat4Compose(this.scratch, c.x, c.y, c.z, q || IDENTITY_QUAT, sx, sy, sz);
        if (parent) mat4Multiply(this.scratch, parent, this.scratch);
        list.data.set(this.scratch, offset);
        list.data.set(material, offset + 16);
        list.count++;
    }

    draw(pass) {
        for (const list of this.lists) {
            if (!list.count) continue;
            pass.setVertexBuffer(0, list.mesh.vertexBuffer);
            pass.setVertexBuffer(1, list.buffer);
            pass.setIndexBuffer(list.mesh.indexBuffer);
            pass.drawIndexed(list.mesh.indexCount, list.count);
        }
    }
}

/** name -> [r, g, b, emissive, layer, roughness, metalness, uvScale] (linear colour). */
function materialTable(materials) {
    return new Map(Object.entries(materials).map(([name, m]) => {
        const c = linearColor(m.tint);
        return [name, new Float32Array([c[0], c[1], c[2], m.emissive, m.layer, m.roughness, m.metalness, m.scale])];
    }));
}
