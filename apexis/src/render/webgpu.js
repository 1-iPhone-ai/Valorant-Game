// WebGPU implementation of the APEXIS device interface (see device.js).
//
// As with the WebGL 2 backend, every GPU object is created from a description kept on the CPU. When
// the GPU device is lost a new one is requested and everything is rebuilt from those descriptions;
// if that fails, onFailed tells the host so it can move to another backend.

const ADAPTER_TIMEOUT_MS = 5000;
const DEPTH_FORMAT = 'depth24plus';
const SHADOW_FORMAT = 'depth32float';
const SAMPLES = 4;
const MAX_RECOVERIES = 3; // within RECOVERY_WINDOW_MS; more means the GPU keeps failing
const RECOVERY_WINDOW_MS = 60000;
const TIMED_PASSES = 8;
const ERRORS_KEPT = 20;
const ERROR_BURST = 20;       // this many errors within ERROR_BURST_FRAMES: the backend cannot draw here
const ERROR_BURST_FRAMES = 120;

/** Rejects if `promise` has not settled after `ms`, so a stuck driver cannot stall the boot. */
function withTimeout(promise, ms, message) {
    let timer;
    const late = new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
    return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

async function requestGpu() {
    if (!navigator.gpu) throw new Error('WebGPU is not available in this browser.');
    const adapter = await withTimeout(navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }),
        ADAPTER_TIMEOUT_MS, 'WebGPU did not answer in time.');
    if (!adapter) throw new Error('WebGPU found no usable graphics adapter.');
    const requiredFeatures = adapter.features && adapter.features.has('timestamp-query') ? ['timestamp-query'] : [];
    const gpu = await withTimeout(adapter.requestDevice({ requiredFeatures }), ADAPTER_TIMEOUT_MS, 'WebGPU did not open a device in time.');
    return { adapter, gpu };
}

export class WebGPUDevice {
    static async create(canvas, { antialias = true } = {}) {
        const { adapter, gpu } = await requestGpu();
        const context = canvas.getContext('webgpu');
        if (!context) {
            gpu.destroy();
            throw new Error('This canvas cannot present with WebGPU.');
        }
        return new WebGPUDevice(canvas, context, adapter, gpu, antialias);
    }

    constructor(canvas, context, adapter, gpu, antialias) {
        this.kind = 'webgpu';
        this.canvas = canvas;
        this.context = context;
        this.sampleCount = antialias ? SAMPLES : 1;
        this.format = navigator.gpu.getPreferredCanvasFormat();
        this.resources = new Set();
        this.bindGroups = new Set();
        this.layouts = new Map();
        this.nextId = 1;
        this.lost = false;
        this.destroyed = false;
        this.simulatedLoss = false;
        this.failNextRecovery = false;
        this.recoveries = [];
        this.lostListeners = [];
        this.restoredListeners = [];
        this.failedListeners = [];
        this.errors = []; // the first few, for bug reports
        this.failure = null; // why this device cannot carry on, once it cannot
        this.frames = 0;
        this.burst = 0;
        this.burstStart = 0;
        this.stats = emptyStats();
        this.frameStats = emptyFrame();
        this.lastFrame = emptyFrame();
        this.gpuMs = null; // the latest finished frame's GPU time, if it can be measured
        this.gpuPasses = null; // the same, per pass label
        this.gpuSerial = 0; // counts finished measurements
        this.targets = null;
        this.setup(adapter, gpu);
    }

    /** Everything that belongs to one GPU device. */
    setup(adapter, gpu) {
        this.gpu = gpu;
        this.layouts.clear();
        this.targets = null;
        const info = adapter.info || {};
        const name = [info.vendor, info.architecture, info.device, info.description].filter(Boolean).join(' ');
        this.caps = {
            backend: 'webgpu',
            zeroToOneDepth: true,
            maxAnisotropy: 16,
            maxTextureSize: gpu.limits.maxTextureDimension2D,
            gpuTimer: !!(gpu.features && gpu.features.has('timestamp-query')),
            adapter: name || 'not exposed',
            // the browser's stand-in when there is no usable GPU for WebGPU
            software: !!(info.isFallbackAdapter ?? adapter.isFallbackAdapter),
        };
        this.context.configure({ device: gpu, format: this.format, alphaMode: 'opaque' });
        this.timer = this.caps.gpuTimer ? this.createTimer(gpu) : null;
        this.samplers = {
            repeat: gpu.createSampler({
                magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear',
                addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8,
            }),
            compare: gpu.createSampler({ magFilter: 'linear', minFilter: 'linear', compare: 'less-equal' }),
        };
        gpu.addEventListener('uncapturederror', (event) => {
            if (gpu === this.gpu && !this.destroyed) this.report(event.error.message);
        });
        gpu.lost.then((lost) => this.handleLoss(gpu, lost));
    }

    /** Timestamps around each pass, resolved into a buffer and read back a few frames later. */
    createTimer(gpu) {
        const size = TIMED_PASSES * 16;
        return {
            set: gpu.createQuerySet({ type: 'timestamp', count: TIMED_PASSES * 2 }),
            resolve: gpu.createBuffer({ size, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }),
            free: [0, 1, 2].map(() => gpu.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST })),
        };
    }

    readTimes(timer, buffer, labels) {
        buffer.mapAsync(GPUMapMode.READ).then(() => {
            const times = new BigInt64Array(buffer.getMappedRange(0, labels.length * 16));
            const passes = {};
            labels.forEach((label, i) => {
                const ns = Number(times[2 * i + 1] - times[2 * i]);
                if (ns >= 0) passes[label] = (passes[label] || 0) + ns / 1e6;
            });
            buffer.unmap();
            timer.free.push(buffer);
            if (timer !== this.timer) return; // a new device since
            this.gpuPasses = passes;
            this.gpuMs = Object.values(passes).reduce((a, b) => a + b, 0);
            this.gpuSerial++;
        }).catch(() => {}); // the device is gone
    }

    /** An error nothing was checking for. Many of them in a short time count as a failed backend. */
    report(message) {
        if (this.errors.length < ERRORS_KEPT) {
            this.errors.push(message);
            console.error(`WebGPU: ${message}`);
        }
        if (this.frames - this.burstStart > ERROR_BURST_FRAMES) { this.burstStart = this.frames; this.burst = 0; }
        if (++this.burst === ERROR_BURST && !this.failure) this.fail(new Error(message.split('\n')[0]));
    }

    /** This device cannot carry on: whoever listens is told, now or when they start listening. */
    fail(error) {
        this.failure = error;
        for (const f of this.failedListeners) f(error);
    }

    handleLoss(gpu, info) {
        if (this.destroyed || gpu !== this.gpu) return;
        // destroy() is the only way to lose a device on purpose; tests use it through loseContext()
        if (info.reason === 'destroyed' && !this.simulatedLoss) return;
        this.lost = true;
        for (const f of this.lostListeners) f();
        if (!this.simulatedLoss) this.recover();
    }

    async recover() {
        const now = performance.now();
        this.recoveries = this.recoveries.filter((t) => now - t < RECOVERY_WINDOW_MS);
        try {
            if (this.recoveries.length >= MAX_RECOVERIES) throw new Error('the GPU device keeps being lost');
            this.recoveries.push(now);
            if (this.failNextRecovery) throw new Error('recovery failed (test)');
            const { adapter, gpu } = await requestGpu();
            if (this.destroyed) { gpu.destroy(); return; }
            this.setup(adapter, gpu);
            await this.check(() => {
                for (const r of this.resources) r.create();
                for (const g of this.bindGroups) g.create();
                this.lost = false;
            });
            if (this.destroyed || gpu !== this.gpu || this.lost) return;
            for (const f of this.restoredListeners) f();
        } catch (error) {
            this.lost = true;
            if (!this.destroyed) this.fail(error);
        }
    }

    track(resource) {
        resource.id = this.nextId++;
        this.resources.add(resource);
        if (!this.lost) resource.create();
        return resource;
    }
    release(resource) {
        if (!this.resources.delete(resource)) return false;
        if (!this.lost) resource.free();
        return true;
    }

    createBuffer({ label = 'buffer', usage, data, size }) {
        const device = this;
        const bytes = data ? data.byteLength : size;
        const padded = Math.max(4, (bytes + 3) & ~3); // writes must be whole 4-byte words
        const flag = usage === 'index' ? GPUBufferUsage.INDEX : usage === 'uniform' ? GPUBufferUsage.UNIFORM : GPUBufferUsage.VERTEX;
        const buffer = {
            label, usage, size: bytes,
            mirror: new Uint8Array(padded),
            create() {
                this.handle = device.gpu.createBuffer({ label, size: padded, usage: flag | GPUBufferUsage.COPY_DST });
                device.gpu.queue.writeBuffer(this.handle, 0, this.mirror);
            },
            free() { this.handle.destroy(); },
            write(source, byteOffset = 0) {
                const view = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
                if (byteOffset + view.byteLength > this.size) throw new Error(`${label}: write past the end of the buffer`);
                this.mirror.set(view, byteOffset);
                if (device.lost) return;
                const start = byteOffset & ~3, end = (byteOffset + view.byteLength + 3) & ~3;
                device.gpu.queue.writeBuffer(this.handle, start, this.mirror, start, end - start);
                device.frameStats.uploadBytes += view.byteLength;
            },
            destroy() { if (device.release(this)) { device.stats.buffers--; device.stats.bufferBytes -= this.size; } },
        };
        if (data) buffer.mirror.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
        this.stats.buffers++;
        this.stats.bufferBytes += bytes;
        return this.track(buffer);
    }

    /** A 2D texture array, RGBA8. `data` holds all layers one after another. */
    createTexture({ label = 'texture', width, height, layers, data, mipmaps = true }) {
        const device = this;
        // WebGPU does not generate mipmaps, so they are built once on the CPU with a box filter
        const levels = [{ width, height, data }];
        while (mipmaps && (levels[levels.length - 1].width > 1 || levels[levels.length - 1].height > 1)) {
            levels.push(halve(levels[levels.length - 1], layers));
        }
        const texture = {
            label, kind: 'array', width, height, layers,
            create() {
                this.handle = device.gpu.createTexture({
                    label, size: [width, height, layers], mipLevelCount: levels.length, format: 'rgba8unorm',
                    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
                });
                levels.forEach((level, mipLevel) => {
                    device.gpu.queue.writeTexture({ texture: this.handle, mipLevel }, level.data,
                        { bytesPerRow: level.width * 4, rowsPerImage: level.height }, [level.width, level.height, layers]);
                });
                this.view = this.handle.createView({ dimension: '2d-array' });
            },
            free() { this.handle.destroy(); },
            destroy() { if (device.release(this)) { device.stats.textures--; device.stats.textureBytes -= this.bytes; } },
        };
        texture.bytes = levels.reduce((sum, level) => sum + level.width * level.height * layers * 4, 0);
        this.stats.textures++;
        this.stats.textureBytes += texture.bytes;
        return this.track(texture);
    }

    /** A depth texture that shaders sample with a comparison (hardware PCF). */
    createShadowMap({ label = 'shadow', size }) {
        const device = this;
        const map = {
            label, kind: 'shadow', width: size, height: size,
            create() {
                this.handle = device.gpu.createTexture({
                    label, size: [size, size], format: SHADOW_FORMAT,
                    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
                });
                this.view = this.handle.createView();
            },
            free() { this.handle.destroy(); },
            destroy() { if (device.release(this)) { device.stats.textures--; device.stats.textureBytes -= size * size * 4; } },
        };
        this.stats.textures++;
        this.stats.textureBytes += size * size * 4;
        return this.track(map);
    }

    /** Pipelines with the same uniforms and textures share a layout, so bind groups fit them all. */
    layoutFor(uniforms, textures) {
        const key = `${uniforms}:${textures.map((t) => t.type).join(',')}`;
        let layout = this.layouts.get(key);
        if (!layout) {
            const entries = [];
            const shaders = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
            for (let i = 0; i < uniforms; i++) entries.push({ binding: i, visibility: shaders, buffer: { type: 'uniform' } });
            textures.forEach((t, i) => {
                const depth = t.type === 'depth';
                entries.push({
                    binding: uniforms + i * 2, visibility: GPUShaderStage.FRAGMENT,
                    texture: { sampleType: depth ? 'depth' : 'float', viewDimension: t.type === 'array' ? '2d-array' : '2d' },
                });
                entries.push({ binding: uniforms + i * 2 + 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: depth ? 'comparison' : 'filtering' } });
            });
            const group = this.gpu.createBindGroupLayout({ entries });
            layout = { group, pipeline: this.gpu.createPipelineLayout({ bindGroupLayouts: [group] }) };
            this.layouts.set(key, layout);
        }
        return layout;
    }

    /**
     * descriptor: {label, wgsl, target: 'canvas'|'shadow', vertexBuffers, uniforms: [blockName],
     * textures: [{name, type}], depth: {write, compare} | null, blend, cull, topology}
     */
    createPipeline(descriptor) {
        const device = this;
        const pipeline = {
            ...descriptor,
            create() {
                const { label, wgsl, target = 'canvas', vertexBuffers = [], uniforms = [], textures = [], depth, blend, cull, topology } = descriptor;
                const module = device.gpu.createShaderModule({ label, code: wgsl });
                const shadow = target === 'shadow';
                this.handle = device.gpu.createRenderPipeline({
                    label,
                    layout: device.layoutFor(uniforms.length, textures).pipeline,
                    vertex: { module, entryPoint: 'vs', buffers: vertexBuffers },
                    fragment: shadow ? undefined : {
                        module, entryPoint: 'fs', targets: [{ format: device.format, blend: blendState(blend) }],
                    },
                    primitive: { topology: topology || 'triangle-list', cullMode: cull || 'back', frontFace: 'ccw' },
                    depthStencil: {
                        format: shadow ? SHADOW_FORMAT : DEPTH_FORMAT,
                        depthWriteEnabled: !!(depth && depth.write),
                        depthCompare: depth ? depth.compare : 'always',
                    },
                    multisample: { count: shadow ? 1 : device.sampleCount },
                });
            },
            free() {},
            destroy() { if (device.release(this)) device.stats.pipelines--; },
        };
        this.stats.pipelines++;
        return this.track(pipeline);
    }

    /** Uniform buffers and textures in the order the pipeline declared them. */
    createBindGroup(pipeline, { uniforms = [], textures = [] }) {
        const device = this;
        const group = {
            uniforms, textures, destroyed: false,
            create() {
                const entries = uniforms.map((u, i) => ({ binding: i, resource: { buffer: u.handle } }));
                textures.forEach((t, i) => {
                    entries.push({ binding: uniforms.length + i * 2, resource: t.view });
                    entries.push({ binding: uniforms.length + i * 2 + 1, resource: device.samplers[t.kind === 'shadow' ? 'compare' : 'repeat'] });
                });
                const layout = device.layoutFor(uniforms.length, pipeline.textures || []).group;
                this.handle = device.gpu.createBindGroup({ layout, entries });
            },
            destroy() {
                if (this.destroyed) return;
                this.destroyed = true;
                device.stats.bindGroups--;
                device.bindGroups.delete(this);
            },
        };
        this.stats.bindGroups++;
        this.bindGroups.add(group);
        if (!this.lost) group.create();
        return group;
    }

    resize(width, height) {
        if (this.canvas.width !== width) this.canvas.width = width;
        if (this.canvas.height !== height) this.canvas.height = height;
    }

    /** The multisampled colour and the depth buffer, sized to the canvas. */
    ensureTargets() {
        const { width, height } = this.canvas;
        const t = this.targets;
        if (t && t.width === width && t.height === height) return t;
        if (t) { if (t.color) t.color.destroy(); t.depth.destroy(); }
        const make = (format) => this.gpu.createTexture({
            size: [width, height], format, sampleCount: this.sampleCount, usage: GPUTextureUsage.RENDER_ATTACHMENT,
        });
        const color = this.sampleCount > 1 ? make(this.format) : null;
        const depth = make(DEPTH_FORMAT);
        this.targets = { width, height, color, colorView: color && color.createView(), depth, depthView: depth.createView() };
        return this.targets;
    }

    beginFrame() {
        this.frames++;
        this.frameStats = emptyFrame();
        return new Frame(this);
    }

    /** Runs `build` and rejects if WebGPU reports any error from it (invalid, internal or memory). */
    async check(build) {
        const gpu = this.gpu;
        const scopes = ['out-of-memory', 'internal', 'validation'].filter((filter) => {
            try { gpu.pushErrorScope(filter); return true; } catch { return false; } // an older browser
        });
        let result, thrown;
        try { result = build(); } catch (error) { thrown = error; }
        const failed = (await Promise.all(scopes.map(() => gpu.popErrorScope()))).find(Boolean);
        if (thrown) throw thrown;
        if (failed) throw new Error(`WebGPU rejected the renderer: ${failed.message}`);
        return result;
    }

    onLost(f) { this.lostListeners.push(f); }
    onRestored(f) { this.restoredListeners.push(f); }
    onFailed(f) {
        this.failedListeners.push(f);
        if (this.failure) queueMicrotask(() => f(this.failure));
    }
    /** Test hooks: lose the device, and bring a new one up (or fail to). */
    loseContext() {
        if (this.lost) return;
        this.simulatedLoss = true;
        this.gpu.destroy();
    }
    restoreContext({ fail = false } = {}) {
        if (!this.simulatedLoss) return;
        this.simulatedLoss = false;
        this.failNextRecovery = fail;
        this.recover();
    }

    destroy() {
        this.destroyed = true;
        for (const g of [...this.bindGroups]) g.destroy();
        for (const r of [...this.resources]) r.destroy();
        if (this.targets) { if (this.targets.color) this.targets.color.destroy(); this.targets.depth.destroy(); this.targets = null; }
        this.context.unconfigure();
        this.gpu.destroy();
    }
}

class Frame {
    constructor(device) {
        this.device = device;
        this.encoder = device.lost ? null : device.gpu.createCommandEncoder();
        this.screen = null; // this frame's canvas texture view, once something draws to the canvas
        this.timer = this.encoder && device.timer && device.timer.free.length ? device.timer : null;
        this.timed = [];
    }
    stamps(label) {
        if (!this.timer || this.timed.length >= TIMED_PASSES) return undefined;
        const i = this.timed.push(label) - 1;
        return { querySet: this.timer.set, beginningOfPassWriteIndex: 2 * i, endOfPassWriteIndex: 2 * i + 1 };
    }
    beginPass({ label = 'pass', target = 'canvas', clearColor = null, clearDepth = null }) {
        const device = this.device;
        if (!this.encoder || device.lost) return new Pass(device, null);
        const depthOps = (view) => ({
            view, depthStoreOp: 'store', depthLoadOp: clearDepth === null ? 'load' : 'clear', depthClearValue: clearDepth ?? 1,
        });
        if (target !== 'canvas') {
            return new Pass(device, this.encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: depthOps(target.view), timestampWrites: this.stamps(label) }));
        }
        const targets = device.ensureTargets();
        if (!this.screen) this.screen = device.context.getCurrentTexture().createView();
        return new Pass(device, this.encoder.beginRenderPass({
            colorAttachments: [{
                view: targets.colorView || this.screen,
                loadOp: clearColor ? 'clear' : 'load', storeOp: 'store',
                clearValue: clearColor ? { r: clearColor[0], g: clearColor[1], b: clearColor[2], a: clearColor[3] } : undefined,
            }],
            depthStencilAttachment: depthOps(targets.depthView),
            timestampWrites: this.stamps(label),
        }));
    }
    submit() {
        const device = this.device;
        if (this.encoder && !device.lost) {
            if (this.screen && device.targets && device.targets.colorView) {
                // resolve the multisampled picture onto the canvas once, after the last pass
                this.encoder.beginRenderPass({
                    colorAttachments: [{ view: device.targets.colorView, resolveTarget: this.screen, loadOp: 'load', storeOp: 'discard' }],
                    timestampWrites: this.stamps('resolve'),
                }).end();
            }
            let staging = null;
            if (this.timer && this.timed.length) {
                staging = this.timer.free.pop();
                this.encoder.resolveQuerySet(this.timer.set, 0, this.timed.length * 2, this.timer.resolve, 0);
                this.encoder.copyBufferToBuffer(this.timer.resolve, 0, staging, 0, this.timed.length * 16);
            }
            device.gpu.queue.submit([this.encoder.finish()]);
            if (staging) device.readTimes(this.timer, staging, this.timed);
        }
        device.lastFrame = device.frameStats;
    }
}

/** A render pass; `encoder` is null while the device is lost, and every call is then ignored. */
class Pass {
    constructor(device, encoder) {
        this.device = device;
        this.encoder = encoder;
        this.pipeline = null;
    }
    setPipeline(p) { this.pipeline = p; if (this.encoder) this.encoder.setPipeline(p.handle); }
    setBindGroup(g) { if (this.encoder) this.encoder.setBindGroup(0, g.handle); }
    setVertexBuffer(slot, buffer, offset = 0) { if (this.encoder) this.encoder.setVertexBuffer(slot, buffer.handle, offset); }
    setIndexBuffer(buffer, format = 'uint16') { if (this.encoder && buffer) this.encoder.setIndexBuffer(buffer.handle, format); }

    count(vertices, instances) {
        const f = this.device.frameStats;
        f.drawCalls++;
        if (this.pipeline.topology === 'line-list') f.lines += vertices / 2 * instances;
        else f.triangles += vertices / 3 * instances;
    }
    draw(vertexCount, instanceCount = 1, firstVertex = 0) {
        if (!this.encoder || !instanceCount || !vertexCount) return;
        this.encoder.draw(vertexCount, instanceCount, firstVertex);
        this.count(vertexCount, instanceCount);
    }
    drawIndexed(indexCount, instanceCount = 1, firstIndex = 0) {
        if (!this.encoder || !instanceCount || !indexCount) return;
        this.encoder.drawIndexed(indexCount, instanceCount, firstIndex);
        this.count(indexCount, instanceCount);
    }
    end() { if (this.encoder) this.encoder.end(); }
}

function blendState(blend) {
    if (!blend) return undefined;
    const dstFactor = blend === 'additive' ? 'one' : 'one-minus-src-alpha';
    return {
        color: { srcFactor: 'src-alpha', dstFactor, operation: 'add' },
        alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    };
}

/** The next mip level: each texel is the average of the 2x2 block above it. */
function halve({ width, height, data }, layers) {
    const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1);
    const out = new Uint8Array(w * h * 4 * layers);
    for (let layer = 0; layer < layers; layer++) {
        const from = layer * width * height * 4, to = layer * w * h * 4;
        for (let y = 0; y < h; y++) {
            const y0 = Math.min(height - 1, y * 2), y1 = Math.min(height - 1, y * 2 + 1);
            for (let x = 0; x < w; x++) {
                const x0 = Math.min(width - 1, x * 2), x1 = Math.min(width - 1, x * 2 + 1);
                for (let c = 0; c < 4; c++) {
                    const sum = data[from + (y0 * width + x0) * 4 + c] + data[from + (y0 * width + x1) * 4 + c]
                        + data[from + (y1 * width + x0) * 4 + c] + data[from + (y1 * width + x1) * 4 + c];
                    out[to + (y * w + x) * 4 + c] = Math.round(sum / 4);
                }
            }
        }
    }
    return { width: w, height: h, data: out };
}

function emptyStats() {
    return { buffers: 0, textures: 0, pipelines: 0, bindGroups: 0, bufferBytes: 0, textureBytes: 0 };
}
function emptyFrame() {
    return { drawCalls: 0, triangles: 0, lines: 0, uploadBytes: 0 };
}
