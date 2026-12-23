// WGSL shaders for the WebGPU backend, matching shaders-glsl.js line for line where the two
// languages allow. The Frame struct has the same layout as the GLSL uniform block, so the renderer
// fills one buffer for either backend.
//
// Binding numbers (see webgpu.js): uniform blocks first, then each texture with its sampler.

const FRAME_STRUCT = /* wgsl */`
struct Frame {
    viewProj: mat4x4<f32>,
    shadowMatrix: mat4x4<f32>,
    invViewProj: mat4x4<f32>,
    cameraPos: vec4<f32>,     // xyz, w = time
    sunDirection: vec4<f32>,  // toward the sun, w = intensity
    sunColor: vec4<f32>,
    skyColor: vec4<f32>,
    groundColor: vec4<f32>,
    horizonColor: vec4<f32>,
    fogColor: vec4<f32>,      // rgb, a = density
    params: vec4<f32>,        // x exposure, y shadow texel, z light count, w shadow depth bias (0 = no shadows)
    lightPos: array<vec4<f32>, 6>,   // xyz, w = radius
    lightColor: array<vec4<f32>, 6>,
};
@group(0) @binding(0) var<uniform> frame: Frame;
`;

const OUTPUT_TRANSFORM = /* wgsl */`
fn tonemap(c: vec3<f32>) -> vec3<f32> {
    let x = c * frame.params.x;
    let mapped = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    return pow(clamp(mapped, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2));
}
fn applyFog(color: vec3<f32>, world: vec3<f32>) -> vec3<f32> {
    let d = length(world - frame.cameraPos.xyz);
    let f = 1.0 - exp(-frame.fogColor.a * d);
    return mix(color, frame.fogColor.rgb, clamp(f, 0.0, 1.0));
}
`;

export const LIT = /* wgsl */`
${FRAME_STRUCT}
@group(0) @binding(1) var albedoMap: texture_2d_array<f32>;
@group(0) @binding(2) var albedoSampler: sampler;
@group(0) @binding(3) var shadowMap: texture_depth_2d;
@group(0) @binding(4) var shadowSampler: sampler_comparison;
const PI: f32 = 3.14159265;
${OUTPUT_TRANSFORM}

struct VertexIn {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) model0: vec4<f32>,
    @location(3) model1: vec4<f32>,
    @location(4) model2: vec4<f32>,
    @location(5) model3: vec4<f32>,
    @location(6) color: vec4<f32>,   // linear rgb, a = emissive
    @location(7) params: vec4<f32>,  // texture layer, roughness, metalness, texture scale
};
struct VertexOut {
    @builtin(position) position: vec4<f32>,
    @location(0) world: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) local: vec3<f32>,
    @location(3) localNormal: vec3<f32>,
    @location(4) @interpolate(flat) color: vec4<f32>,
    @location(5) @interpolate(flat) params: vec4<f32>,
};

@vertex fn vs(in: VertexIn) -> VertexOut {
    var out: VertexOut;
    let model = mat4x4<f32>(in.model0, in.model1, in.model2, in.model3);
    let world = model * vec4<f32>(in.position, 1.0);
    let sx = model[0].xyz;
    let sy = model[1].xyz;
    let sz = model[2].xyz;
    let lengths2 = vec3<f32>(dot(sx, sx), dot(sy, sy), dot(sz, sz));
    out.normal = mat3x3<f32>(sx, sy, sz) * (in.normal / max(lengths2, vec3<f32>(1e-8)));
    out.local = in.position * sqrt(lengths2);
    out.localNormal = in.normal;
    out.world = world.xyz;
    out.color = in.color;
    out.params = in.params;
    out.position = frame.viewProj * world;
    return out;
}

fn sunShadow(world: vec3<f32>) -> f32 {
    if (frame.params.w <= 0.0) { return 1.0; }
    let s = frame.shadowMatrix * vec4<f32>(world, 1.0);
    let p = s.xyz / s.w;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) { return 1.0; }
    let texel = frame.params.y;
    var sum = 0.0;
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let offset = vec2<f32>(f32(x), f32(y)) * texel;
            sum += textureSampleCompareLevel(shadowMap, shadowSampler, p.xy + offset, p.z - frame.params.w);
        }
    }
    return sum / 9.0;
}

@fragment fn fs(in: VertexOut) -> @location(0) vec4<f32> {
    let ln = abs(in.localNormal);
    let side = select(vec2<f32>(in.local.x, -in.local.y), vec2<f32>(in.local.z, -in.local.y), ln.x > ln.z);
    let uv = select(side, in.local.xz, ln.y > 0.5);
    let tex = textureSample(albedoMap, albedoSampler, uv * in.params.w, i32(round(in.params.x)));
    let albedo = tex.rgb * in.color.rgb;
    let roughness = clamp(in.params.y + (tex.a - 0.5) * 0.6, 0.06, 1.0);
    let metal = in.params.z;

    let N = normalize(in.normal);
    let V = normalize(frame.cameraPos.xyz - in.world);
    let L = frame.sunDirection.xyz;
    let F0 = mix(vec3<f32>(0.04), albedo, metal);
    let diffuse = albedo * (1.0 - metal);

    let ndl = max(dot(N, L), 0.0);
    let ndv = max(dot(N, V), 1e-3);
    let a = roughness * roughness;
    var shadow = 0.0;
    if (ndl > 0.0) { shadow = sunShadow(in.world + N * 0.03); }
    let H = normalize(L + V);
    let ndh = max(dot(N, H), 0.0);
    let denom = ndh * ndh * (a * a - 1.0) + 1.0;
    let D = a * a / max(PI * denom * denom, 1e-6);
    let k = a * 0.5;
    let vis = 0.25 / ((ndl * (1.0 - k) + k) * (ndv * (1.0 - k) + k) + 1e-4);
    let F = F0 + (1.0 - F0) * pow(max(1.0 - max(dot(V, H), 0.0), 0.0), 5.0);
    let sun = frame.sunColor.rgb * frame.sunDirection.w;
    var color = sun * ndl * shadow * (diffuse + min(PI * D * vis, 20.0) * F);

    // hemisphere ambient with a little contact darkening near the floor
    let ao = mix(0.6, 1.0, smoothstep(-0.05, 0.9, in.world.y + abs(N.y) * 1.2));
    let sky = mix(frame.skyColor.rgb, frame.horizonColor.rgb, 0.5);
    let ambient = mix(frame.groundColor.rgb, sky, N.y * 0.5 + 0.5) * frame.groundColor.a;
    let reflection = mix(frame.groundColor.rgb, sky, reflect(-V, N).y * 0.5 + 0.5);
    color += ambient * diffuse * ao + reflection * F0 * (1.0 - roughness) * ao;

    let count = i32(frame.params.z + 0.5);
    for (var i = 0; i < count; i++) {
        let toLight = frame.lightPos[i].xyz - in.world;
        let dist = length(toLight);
        let radius = frame.lightPos[i].w;
        if (dist >= radius) { continue; }
        let x = dist / radius;
        var falloff = 1.0 - x * x;
        falloff = falloff * falloff / (1.0 + dist * dist * 0.15);
        let l = toLight / max(dist, 1e-4);
        let nl = max(dot(N, l), 0.0);
        let h = normalize(l + V);
        let spec = pow(max(dot(N, h), 1e-6), mix(64.0, 4.0, roughness)) * (1.0 - roughness);
        color += frame.lightColor[i].rgb * nl * falloff * (diffuse + F0 * spec * 2.0);
    }

    color += albedo * in.color.a;
    return vec4<f32>(tonemap(applyFog(color, in.world)), 1.0);
}
`;

export const DEPTH = /* wgsl */`
struct Shadow { lightViewProj: mat4x4<f32> };
@group(0) @binding(0) var<uniform> shadow: Shadow;

@vertex fn vs(
    @location(0) position: vec3<f32>,
    @location(2) model0: vec4<f32>,
    @location(3) model1: vec4<f32>,
    @location(4) model2: vec4<f32>,
    @location(5) model3: vec4<f32>,
) -> @builtin(position) vec4<f32> {
    return shadow.lightViewProj * mat4x4<f32>(model0, model1, model2, model3) * vec4<f32>(position, 1.0);
}
`;

export const SKY = /* wgsl */`
${FRAME_STRUCT}
${OUTPUT_TRANSFORM}
struct VertexOut {
    @builtin(position) position: vec4<f32>,
    @location(0) ray: vec3<f32>,
};

@vertex fn vs(@builtin(vertex_index) i: u32) -> VertexOut {
    let p = vec2<f32>(select(-1.0, 3.0, i == 1u), select(-1.0, 3.0, i == 2u));
    let far = frame.invViewProj * vec4<f32>(p, 1.0, 1.0);
    var out: VertexOut;
    out.ray = far.xyz / far.w - frame.cameraPos.xyz;
    out.position = vec4<f32>(p, 1.0, 1.0); // on the far plane: drawn only where nothing else is
    return out;
}

@fragment fn fs(in: VertexOut) -> @location(0) vec4<f32> {
    let dir = normalize(in.ray);
    let up = clamp(dir.y, 0.0, 1.0);
    var color = mix(frame.horizonColor.rgb, frame.skyColor.rgb, pow(max(up, 1e-6), 0.55));
    if (dir.y < 0.0) { color = mix(frame.horizonColor.rgb, frame.groundColor.rgb, clamp(-dir.y * 4.0, 0.0, 1.0)); }
    let s = max(dot(dir, frame.sunDirection.xyz), 1e-6);
    color += frame.sunColor.rgb * (pow(s, 900.0) * 6.0 + pow(s, 24.0) * 0.18);
    return vec4<f32>(tonemap(color), 1.0);
}
`;

/** Camera-facing sprites, streaks and surface decals, expanded from per-instance data. */
export const FX = /* wgsl */`
${FRAME_STRUCT}
struct VertexOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) @interpolate(flat) color: vec4<f32>,
    @location(2) @interpolate(flat) kind: i32,
};

@vertex fn vs(
    @builtin(vertex_index) i: u32,
    @location(0) a: vec4<f32>,      // position, w = half size
    @location(1) b: vec4<f32>,      // streak end or decal normal, w = kind
    @location(2) color: vec4<f32>,  // rgb, a = opacity
) -> VertexOut {
    let c = vec2<f32>(
        select(-1.0, 1.0, i == 1u || i == 2u || i == 4u),
        select(-1.0, 1.0, i == 2u || i == 4u || i == 5u),
    );
    let kind = i32(b.w + 0.5);
    var world: vec3<f32>;
    if (kind == 1) {
        let p = mix(a.xyz, b.xyz, c.y * 0.5 + 0.5);
        let axis = normalize(b.xyz - a.xyz);
        var side = cross(axis, normalize(frame.cameraPos.xyz - p));
        let len = length(side);
        side = select(vec3<f32>(1.0, 0.0, 0.0), side / len, len > 1e-4);
        world = p + side * c.x * a.w;
    } else if (kind == 3) {
        let n = normalize(b.xyz);
        let axis = select(vec3<f32>(1.0, 0.0, 0.0), vec3<f32>(0.0, 1.0, 0.0), abs(n.y) < 0.99);
        let t = normalize(cross(axis, n));
        let bt = cross(n, t);
        world = a.xyz + n * 0.004 + (t * c.x + bt * c.y) * a.w;
    } else {
        let f = normalize(frame.cameraPos.xyz - a.xyz);
        let r = normalize(cross(vec3<f32>(0.0, 1.0, 0.0), f) + vec3<f32>(1e-5, 0.0, 0.0));
        let u = cross(f, r);
        world = a.xyz + (r * c.x + u * c.y) * a.w;
    }
    var out: VertexOut;
    out.uv = c;
    out.color = color;
    out.kind = kind;
    out.position = frame.viewProj * vec4<f32>(world, 1.0);
    return out;
}

@fragment fn fs(in: VertexOut) -> @location(0) vec4<f32> {
    let d = length(in.uv);
    var a: f32;
    if (in.kind == 1) {
        a = (1.0 - abs(in.uv.x)) * mix(0.25, 1.0, in.uv.y * 0.5 + 0.5);
    } else if (in.kind == 2) {
        let core = max(0.0, 1.0 - d * 1.6);
        let spikes = pow(max(0.0, 1.0 - abs(in.uv.x * in.uv.y) * 14.0), 4.0) * max(0.0, 1.0 - d);
        a = clamp(core + spikes, 0.0, 1.0);
    } else if (in.kind == 3) {
        a = smoothstep(0.45, 1.0, d);
        a = 1.0 - a;
    } else {
        a = pow(max(0.0, 1.0 - d), 1.5);
    }
    a *= in.color.a;
    if (a < 0.004) { discard; }
    return vec4<f32>(in.color.rgb, a);
}
`;

export const LINES = /* wgsl */`
${FRAME_STRUCT}
struct VertexOut {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec3<f32>,
};

@vertex fn vs(@location(0) position: vec3<f32>, @location(1) color: vec3<f32>) -> VertexOut {
    var out: VertexOut;
    out.color = color;
    out.position = frame.viewProj * vec4<f32>(position, 1.0);
    return out;
}

@fragment fn fs(in: VertexOut) -> @location(0) vec4<f32> {
    return vec4<f32>(in.color, 1.0);
}
`;
