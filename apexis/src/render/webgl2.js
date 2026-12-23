// WebGL 2 implementation of the APEXIS device interface (see device.js).
//
// Every GPU object is created from a description that is kept on the CPU, so after a lost
// context the device rebuilds all of them and rendering carries on with no help from callers.

const FORMAT_COMPONENTS = { float32: 1, float32x2: 2, float32x3: 3, float32x4: 4 };
const MAX_ATTRIBUTES = 16;

export class WebGL2Device {
    constructor(canvas, { antialias = true, powerPreference = 'high-performance' } = {}) {
        const gl = canvas.getContext('webgl2', {
            antialias, alpha: false, depth: true, stencil: false, powerPreference,
            preserveDrawingBuffer: false,
        });
        if (!gl) throw new Error('WebGL 2 is not available in this browser.');
        this.kind = 'webgl2';
        this.canvas = canvas;
        this.gl = gl;
        this.resources = new Set();
        this.bindGroups = new Set();
        this.nextId = 1;
        this.lost = false;
        this.lostListeners = [];
        this.restoredListeners = [];
        this.stats = emptyStats();
        this.frameStats = emptyFrame();
        this.lastFrame = emptyFrame();
        this.queries = []; // one list of pass timer queries per frame still being measured
        this.gpuMs = null; // the latest finished frame's GPU time, if it can be measured
        this.gpuPasses = null; // the same, per pass label
        this.gpuSerial = 0; // counts finished measurements

        this.onContextLost = (event) => {
            event.preventDefault();
            this.lost = true;
            this.queries = [];
            for (const f of this.lostListeners) f();
        };
        this.onContextRestored = () => {
            this.lost = false;
            this.setup();
            for (const r of this.resources) r.create();
            for (const f of this.restoredListeners) f();
        };
        canvas.addEventListener('webglcontextlost', this.onContextLost);
        canvas.addEventListener('webglcontextrestored', this.onContextRestored);
        this.setup();
    }

    setup() {
        const gl = this.gl;
        const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
        const debug = gl.getExtension('WEBGL_debug_renderer_info');
        this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
        this.loseExtension = gl.getExtension('WEBGL_lose_context');
        this.aniso = aniso;
        this.caps = {
            backend: 'webgl2',
            zeroToOneDepth: false,
            maxAnisotropy: aniso ? gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) : 1,
            maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
            gpuTimer: !!this.timer,
            adapter: debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : 'not exposed',
        };
        this.state = {};
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    }

    track(resource) {
        resource.id = this.nextId++;
        resource.device = this;
        this.resources.add(resource);
        if (!this.lost) resource.create();
        return resource;
    }
    release(resource) {
        if (!this.resources.delete(resource)) return false;
        if (!this.lost) resource.free();
        return true;
    }

    createBuffer({ label = 'buffer', usage, data, size, dynamic = false }) {
        const device = this;
        const gl = this.gl;
        const bytes = data ? data.byteLength : size;
        const target = usage === 'index' ? gl.ELEMENT_ARRAY_BUFFER : usage === 'uniform' ? gl.UNIFORM_BUFFER : gl.ARRAY_BUFFER;
        const buffer = {
            label, usage, size: bytes,
            mirror: new Uint8Array(bytes),
            create() {
                this.handle = gl.createBuffer();
                if (target === gl.ELEMENT_ARRAY_BUFFER) gl.bindVertexArray(null);
                gl.bindBuffer(target, this.handle);
                gl.bufferData(target, this.mirror, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
            },
            free() { gl.deleteBuffer(this.handle); },
            write(source, byteOffset = 0) {
                const view = new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
                if (byteOffset + view.byteLength > this.size) throw new Error(`${label}: write past the end of the buffer`);
                this.mirror.set(view, byteOffset);
                if (device.lost) return;
                if (target === gl.ELEMENT_ARRAY_BUFFER) gl.bindVertexArray(null);
                gl.bindBuffer(target, this.handle);
                gl.bufferSubData(target, byteOffset, view);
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
        const gl = this.gl;
        const levels = mipmaps ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1;
        const texture = {
            label, kind: 'array', width, height, layers,
            create() {
                this.handle = gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.handle);
                gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, width, height, layers);
                gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, width, height, layers, gl.RGBA, gl.UNSIGNED_BYTE, data);
                if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
                gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
                gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
                if (device.aniso) {
                    gl.texParameterf(gl.TEXTURE_2D_ARRAY, device.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, device.caps.maxAnisotropy));
                }
            },
            free() { gl.deleteTexture(this.handle); },
            destroy() { if (device.release(this)) { device.stats.textures--; device.stats.textureBytes -= this.bytes; } },
        };
        texture.bytes = Math.round(width * height * layers * 4 * (mipmaps ? 4 / 3 : 1));
        this.stats.textures++;
        this.stats.textureBytes += texture.bytes;
        return this.track(texture);
    }

    /** A depth texture that shaders sample with a comparison (hardware PCF). */
    createShadowMap({ label = 'shadow', size }) {
        const device = this;
        const gl = this.gl;
        const map = {
            label, kind: 'shadow', width: size, height: size,
            create() {
                this.handle = gl.createTexture();
                gl.bindTexture(gl.TEXTURE_2D, this.handle);
                gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
                this.framebuffer = gl.createFramebuffer();
                gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
                gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.handle, 0);
                gl.drawBuffers([gl.NONE]);
                gl.readBuffer(gl.NONE);
                const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
                gl.bindFramebuffer(gl.FRAMEBUFFER, null);
                if (status !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
                    throw new Error(`${label}: shadow framebuffer incomplete (0x${status.toString(16)})`);
                }
            },
            free() { gl.deleteFramebuffer(this.framebuffer); gl.deleteTexture(this.handle); },
            destroy() { if (device.release(this)) { device.stats.textures--; device.stats.textureBytes -= size * size * 4; } },
        };
        this.stats.textures++;
        this.stats.textureBytes += size * size * 4;
        return this.track(map);
    }

    /**
     * descriptor: {label, glsl: {vertex, fragment}, vertexBuffers, uniforms: [blockName],
     * textures: [{name, type}], depth: {write, compare} | null, blend, cull, topology}
     */
    createPipeline(descriptor) {
        const device = this;
        const gl = this.gl;
        const pipeline = {
            ...descriptor,
            create() {
                this.program = buildProgram(gl, descriptor);
                (descriptor.uniforms || []).forEach((name, binding) => {
                    const index = gl.getUniformBlockIndex(this.program, name);
                    if (index !== gl.INVALID_INDEX) gl.uniformBlockBinding(this.program, index, binding);
                });
                gl.useProgram(this.program);
                (descriptor.textures || []).forEach((t, unit) => {
                    const location = gl.getUniformLocation(this.program, t.name);
                    if (location !== null) gl.uniform1i(location, unit);
                });
                this.vao = gl.createVertexArray();
                device.state.program = null;
            },
            free() { gl.deleteProgram(this.program); gl.deleteVertexArray(this.vao); },
            destroy() { if (device.release(this)) device.stats.pipelines--; },
        };
        this.stats.pipelines++;
        return this.track(pipeline);
    }

    /** Uniform buffers and textures in the order the pipeline declared them. */
    createBindGroup(pipeline, { uniforms = [], textures = [] }) {
        this.stats.bindGroups++;
        const device = this;
        const group = {
            uniforms, textures, destroyed: false,
            destroy() {
                if (this.destroyed) return;
                this.destroyed = true;
                device.stats.bindGroups--;
                device.bindGroups.delete(this);
            },
        };
        this.bindGroups.add(group);
        return group;
    }

    resize(width, height) {
        if (this.canvas.width !== width) this.canvas.width = width;
        if (this.canvas.height !== height) this.canvas.height = height;
    }

    beginFrame() {
        this.frameStats = emptyFrame();
        return new Frame(this);
    }

    /** WebGL reports errors as they happen, so building is the check. */
    async check(build) { return build(); }

    onLost(f) { this.lostListeners.push(f); }
    onRestored(f) { this.restoredListeners.push(f); }
    onFailed() {} // a WebGL context is restored by the browser or stays lost
    /** Test hooks: drop and restore the context. */
    loseContext() { if (this.loseExtension) this.loseExtension.loseContext(); }
    restoreContext() { if (this.loseExtension) this.loseExtension.restoreContext(); }

    destroy() {
        this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
        this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
        for (const g of [...this.bindGroups]) g.destroy();
        for (const r of [...this.resources]) r.destroy();
        // browsers allow only a few live contexts: give this one back now, not at garbage collection
        if (!this.lost && this.loseExtension) this.loseExtension.loseContext();
    }

    /** Finished GPU timer results, oldest frame first. */
    collectTimer() {
        const gl = this.gl;
        while (this.queries.length) {
            const frame = this.queries[0];
            if (!frame.every((p) => gl.getQueryParameter(p.query, gl.QUERY_RESULT_AVAILABLE))) break;
            this.queries.shift();
            const disjoint = gl.getParameter(this.timer.GPU_DISJOINT_EXT);
            const passes = {};
            for (const { query, label } of frame) {
                if (!disjoint) passes[label] = (passes[label] || 0) + gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
                gl.deleteQuery(query);
            }
            if (!disjoint) {
                this.gpuPasses = passes;
                this.gpuMs = Object.values(passes).reduce((a, b) => a + b, 0);
                this.gpuSerial++;
            }
        }
    }
}

class Frame {
    constructor(device) {
        this.device = device;
        this.timed = !device.lost && !!device.timer && device.queries.length < 4;
        this.passes = [];
        this.open = false;
    }
    /** Timer queries cannot nest, so each pass ends the one before it. */
    time(label) {
        const gl = this.device.gl;
        if (this.open) gl.endQuery(this.device.timer.TIME_ELAPSED_EXT);
        this.open = false;
        if (!label) return;
        const query = gl.createQuery();
        gl.beginQuery(this.device.timer.TIME_ELAPSED_EXT, query);
        this.passes.push({ query, label });
        this.open = true;
    }
    beginPass({ label = 'pass', target = 'canvas', clearColor = null, clearDepth = null }) {
        const device = this.device;
        const gl = device.gl;
        if (!device.lost) {
            if (this.timed) this.time(label);
            const toCanvas = target === 'canvas';
            gl.bindFramebuffer(gl.FRAMEBUFFER, toCanvas ? null : target.framebuffer);
            // a browser may give a smaller drawing buffer than the canvas asked for (very large windows)
            gl.viewport(0, 0, toCanvas ? gl.drawingBufferWidth : target.width, toCanvas ? gl.drawingBufferHeight : target.height);
            let mask = 0;
            if (clearColor) { gl.clearColor(...clearColor); mask |= gl.COLOR_BUFFER_BIT; }
            if (clearDepth !== null) {
                gl.depthMask(true);
                device.state.depthWrite = true;
                gl.clearDepth(clearDepth);
                mask |= gl.DEPTH_BUFFER_BIT;
            }
            if (mask) gl.clear(mask);
        }
        return new Pass(device);
    }
    submit() {
        const device = this.device;
        const gl = device.gl;
        if (this.timed && !device.lost) {
            this.time(null);
            if (this.passes.length) device.queries.push(this.passes);
        }
        if (!device.lost && device.timer) device.collectTimer();
        device.lastFrame = device.frameStats;
    }
}

class Pass {
    constructor(device) {
        this.device = device;
        this.pipeline = null;
        this.group = null;
        this.vertexBuffers = [];
        this.indexBuffer = null;
        this.indexType = null;
    }
    setPipeline(p) { this.pipeline = p; }
    setBindGroup(g) { this.group = g; }
    setVertexBuffer(slot, buffer, offset = 0) { this.vertexBuffers[slot] = { buffer, offset }; }
    setIndexBuffer(buffer, format = 'uint16') { this.indexBuffer = buffer; this.indexType = format; }

    apply() {
        const device = this.device;
        const gl = device.gl;
        const s = device.state;
        const p = this.pipeline;
        if (s.program !== p.program) { gl.useProgram(p.program); s.program = p.program; }
        const depthTest = !!p.depth;
        if (s.depthTest !== depthTest) { (depthTest ? gl.enable : gl.disable).call(gl, gl.DEPTH_TEST); s.depthTest = depthTest; }
        const depthWrite = !!(p.depth && p.depth.write);
        if (s.depthWrite !== depthWrite) { gl.depthMask(depthWrite); s.depthWrite = depthWrite; }
        const func = p.depth ? p.depth.compare : 'less';
        if (s.depthFunc !== func) {
            gl.depthFunc(func === 'less' ? gl.LESS : func === 'less-equal' ? gl.LEQUAL : gl.ALWAYS);
            s.depthFunc = func;
        }
        const blend = p.blend || 'none';
        if (s.blend !== blend) {
            if (blend === 'none') gl.disable(gl.BLEND);
            else {
                gl.enable(gl.BLEND);
                if (blend === 'additive') gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
                else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            }
            s.blend = blend;
        }
        const cull = p.cull || 'back';
        if (s.cull !== cull) {
            if (cull === 'none') gl.disable(gl.CULL_FACE);
            else { gl.enable(gl.CULL_FACE); gl.cullFace(cull === 'back' ? gl.BACK : gl.FRONT); }
            s.cull = cull;
        }

        const group = this.group;
        for (let i = 0; i < group.uniforms.length; i++) gl.bindBufferBase(gl.UNIFORM_BUFFER, i, group.uniforms[i].handle);
        for (let i = 0; i < group.textures.length; i++) {
            const t = group.textures[i];
            gl.activeTexture(gl.TEXTURE0 + i);
            gl.bindTexture(t.kind === 'array' ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, t.handle);
        }

        gl.bindVertexArray(p.vao);
        let used = 0;
        const layouts = p.vertexBuffers || [];
        for (let slot = 0; slot < layouts.length; slot++) {
            const layout = layouts[slot];
            const { buffer, offset } = this.vertexBuffers[slot];
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer.handle);
            for (const a of layout.attributes) {
                used |= 1 << a.shaderLocation;
                gl.enableVertexAttribArray(a.shaderLocation);
                gl.vertexAttribPointer(a.shaderLocation, FORMAT_COMPONENTS[a.format], gl.FLOAT, false, layout.arrayStride, offset + a.offset);
                gl.vertexAttribDivisor(a.shaderLocation, layout.stepMode === 'instance' ? 1 : 0);
            }
        }
        for (let i = 0; i < MAX_ATTRIBUTES; i++) if (!(used & (1 << i))) gl.disableVertexAttribArray(i);
        if (this.indexBuffer) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer.handle);
    }

    count(vertices, instances) {
        const f = this.device.frameStats;
        f.drawCalls++;
        if (this.pipeline.topology === 'line-list') f.lines += vertices / 2 * instances;
        else f.triangles += vertices / 3 * instances;
    }
    draw(vertexCount, instanceCount = 1, firstVertex = 0) {
        if (this.device.lost || !instanceCount || !vertexCount) return;
        const gl = this.device.gl;
        this.apply();
        const mode = this.pipeline.topology === 'line-list' ? gl.LINES : gl.TRIANGLES;
        gl.drawArraysInstanced(mode, firstVertex, vertexCount, instanceCount);
        this.count(vertexCount, instanceCount);
    }
    drawIndexed(indexCount, instanceCount = 1, firstIndex = 0) {
        if (this.device.lost || !instanceCount || !indexCount) return;
        const gl = this.device.gl;
        this.apply();
        const type = this.indexType === 'uint32' ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
        const size = this.indexType === 'uint32' ? 4 : 2;
        gl.drawElementsInstanced(this.pipeline.topology === 'line-list' ? gl.LINES : gl.TRIANGLES, indexCount, type, firstIndex * size, instanceCount);
        this.count(indexCount, instanceCount);
    }
    end() { if (!this.device.lost) this.device.gl.bindVertexArray(null); }
}

function buildProgram(gl, descriptor) {
    const compile = (type, source) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
            const log = gl.getShaderInfoLog(shader);
            gl.deleteShader(shader);
            throw new Error(`${descriptor.label}: shader did not compile: ${log}`);
        }
        return shader;
    };
    const vs = compile(gl.VERTEX_SHADER, descriptor.glsl.vertex);
    const fs = compile(gl.FRAGMENT_SHADER, descriptor.glsl.fragment);
    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
        throw new Error(`${descriptor.label}: program did not link: ${gl.getProgramInfoLog(program)}`);
    }
    return program;
}

function emptyStats() {
    return { buffers: 0, textures: 0, pipelines: 0, bindGroups: 0, bufferBytes: 0, textureBytes: 0 };
}
function emptyFrame() {
    return { drawCalls: 0, triangles: 0, lines: 0, uploadBytes: 0 };
}
