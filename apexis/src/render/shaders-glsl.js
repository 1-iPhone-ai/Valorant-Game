// GLSL ES 3.00 shaders for the WebGL 2 backend. shaders-wgsl.js holds the matching WGSL.
// Uniform blocks use only vec4 and mat4 so std140 and WGSL lay them out identically.

export const FRAME_FLOATS = 128; // see FRAME_BLOCK below

const FRAME_BLOCK = `
layout(std140) uniform Frame {
    mat4 uViewProj;
    mat4 uShadowMatrix;
    mat4 uInvViewProj;
    vec4 uCameraPos;     // xyz, w = time
    vec4 uSunDirection;  // toward the sun, w = intensity
    vec4 uSunColor;
    vec4 uSkyColor;
    vec4 uGroundColor;
    vec4 uHorizonColor;
    vec4 uFogColor;      // rgb, a = density
    vec4 uParams;        // x exposure, y shadow texel, z light count, w shadow depth bias (0 = no shadows)
    vec4 uLightPos[6];   // xyz, w = radius
    vec4 uLightColor[6];
};`;

const OUTPUT_TRANSFORM = `
vec3 tonemap(vec3 c) {
    vec3 x = c * uParams.x;
    vec3 mapped = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
    return pow(clamp(mapped, 0.0, 1.0), vec3(1.0 / 2.2));
}
vec3 applyFog(vec3 color, vec3 world) {
    float d = length(world - uCameraPos.xyz);
    float f = 1.0 - exp(-uFogColor.a * d);
    return mix(color, uFogColor.rgb, clamp(f, 0.0, 1.0));
}`;

export const LIT = {
    vertex: `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 iModel0;
layout(location = 3) in vec4 iModel1;
layout(location = 4) in vec4 iModel2;
layout(location = 5) in vec4 iModel3;
layout(location = 6) in vec4 iColor;   // linear rgb, a = emissive
layout(location = 7) in vec4 iParams;  // texture layer, roughness, metalness, texture scale
${FRAME_BLOCK}
out vec3 vWorld;
out vec3 vNormal;
out vec3 vLocal;
out vec3 vLocalNormal;
flat out vec4 vColor;
flat out vec4 vParams;
void main() {
    mat4 model = mat4(iModel0, iModel1, iModel2, iModel3);
    vec4 world = model * vec4(aPosition, 1.0);
    vec3 sx = model[0].xyz, sy = model[1].xyz, sz = model[2].xyz;
    vec3 lengths2 = vec3(dot(sx, sx), dot(sy, sy), dot(sz, sz));
    vNormal = mat3(sx, sy, sz) * (aNormal / max(lengths2, vec3(1e-8)));
    vLocal = aPosition * sqrt(lengths2);
    vLocalNormal = aNormal;
    vWorld = world.xyz;
    vColor = iColor;
    vParams = iParams;
    gl_Position = uViewProj * world;
}`,
    fragment: `#version 300 es
precision highp float;
precision highp sampler2DArray;
precision highp sampler2DShadow;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vLocal;
in vec3 vLocalNormal;
flat in vec4 vColor;
flat in vec4 vParams;
${FRAME_BLOCK}
uniform sampler2DArray uAlbedo;
uniform sampler2DShadow uShadow;
out vec4 outColor;
const float PI = 3.14159265;
${OUTPUT_TRANSFORM}
float sunShadow(vec3 world) {
    if (uParams.w <= 0.0) return 1.0;
    vec4 s = uShadowMatrix * vec4(world, 1.0);
    vec3 p = s.xyz / s.w;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
    float texel = uParams.y;
    float sum = 0.0;
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            sum += texture(uShadow, vec3(p.xy + vec2(float(x), float(y)) * texel, p.z - uParams.w));
        }
    }
    return sum / 9.0;
}
void main() {
    vec3 ln = abs(vLocalNormal);
    vec2 uv = ln.y > 0.5 ? vLocal.xz : (ln.x > ln.z ? vec2(vLocal.z, -vLocal.y) : vec2(vLocal.x, -vLocal.y));
    vec4 tex = texture(uAlbedo, vec3(uv * vParams.w, vParams.x));
    vec3 albedo = tex.rgb * vColor.rgb;
    float roughness = clamp(vParams.y + (tex.a - 0.5) * 0.6, 0.06, 1.0);
    float metal = vParams.z;

    vec3 N = normalize(vNormal);
    vec3 V = normalize(uCameraPos.xyz - vWorld);
    vec3 L = uSunDirection.xyz;
    vec3 F0 = mix(vec3(0.04), albedo, metal);
    vec3 diffuse = albedo * (1.0 - metal);

    float ndl = max(dot(N, L), 0.0);
    float ndv = max(dot(N, V), 1e-3);
    float a = roughness * roughness;
    float shadow = ndl > 0.0 ? sunShadow(vWorld + N * 0.03) : 0.0;
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    float denom = ndh * ndh * (a * a - 1.0) + 1.0;
    float D = a * a / max(PI * denom * denom, 1e-6);
    float k = a * 0.5;
    float vis = 0.25 / ((ndl * (1.0 - k) + k) * (ndv * (1.0 - k) + k) + 1e-4);
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(V, H), 0.0), 5.0);
    vec3 sun = uSunColor.rgb * uSunDirection.w;
    vec3 color = sun * ndl * shadow * (diffuse + min(PI * D * vis, 20.0) * F);

    // hemisphere ambient with a little contact darkening near the floor
    float ao = mix(0.6, 1.0, smoothstep(-0.05, 0.9, vWorld.y + abs(N.y) * 1.2));
    vec3 sky = mix(uSkyColor.rgb, uHorizonColor.rgb, 0.5);
    vec3 ambient = mix(uGroundColor.rgb, sky, N.y * 0.5 + 0.5) * uGroundColor.a;
    vec3 reflection = mix(uGroundColor.rgb, sky, reflect(-V, N).y * 0.5 + 0.5);
    color += ambient * diffuse * ao + reflection * F0 * (1.0 - roughness) * ao;

    int count = int(uParams.z + 0.5);
    for (int i = 0; i < count; i++) {
        vec3 toLight = uLightPos[i].xyz - vWorld;
        float dist = length(toLight);
        float radius = uLightPos[i].w;
        if (dist >= radius) continue;
        float x = dist / radius;
        float falloff = (1.0 - x * x);
        falloff = falloff * falloff / (1.0 + dist * dist * 0.15);
        vec3 l = toLight / max(dist, 1e-4);
        float nl = max(dot(N, l), 0.0);
        vec3 h = normalize(l + V);
        float spec = pow(max(dot(N, h), 0.0), mix(64.0, 4.0, roughness)) * (1.0 - roughness);
        color += uLightColor[i].rgb * nl * falloff * (diffuse + F0 * spec * 2.0);
    }

    color += albedo * vColor.a;
    outColor = vec4(tonemap(applyFog(color, vWorld)), 1.0);
}`,
};

export const DEPTH = {
    vertex: `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 2) in vec4 iModel0;
layout(location = 3) in vec4 iModel1;
layout(location = 4) in vec4 iModel2;
layout(location = 5) in vec4 iModel3;
layout(std140) uniform Shadow { mat4 uLightViewProj; };
void main() {
    gl_Position = uLightViewProj * mat4(iModel0, iModel1, iModel2, iModel3) * vec4(aPosition, 1.0);
}`,
    fragment: `#version 300 es
precision highp float;
void main() {}`,
};

export const SKY = {
    vertex: `#version 300 es
precision highp float;
${FRAME_BLOCK}
out vec3 vRay;
void main() {
    vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
    vec4 far = uInvViewProj * vec4(p, 1.0, 1.0);
    vRay = far.xyz / far.w - uCameraPos.xyz;
    gl_Position = vec4(p, 1.0, 1.0); // on the far plane: drawn only where nothing else is
}`,
    fragment: `#version 300 es
precision highp float;
in vec3 vRay;
${FRAME_BLOCK}
out vec4 outColor;
${OUTPUT_TRANSFORM}
void main() {
    vec3 dir = normalize(vRay);
    float up = clamp(dir.y, 0.0, 1.0);
    vec3 color = mix(uHorizonColor.rgb, uSkyColor.rgb, pow(up, 0.55));
    if (dir.y < 0.0) color = mix(uHorizonColor.rgb, uGroundColor.rgb, clamp(-dir.y * 4.0, 0.0, 1.0));
    float s = max(dot(dir, uSunDirection.xyz), 0.0);
    color += uSunColor.rgb * (pow(s, 900.0) * 6.0 + pow(s, 24.0) * 0.18);
    outColor = vec4(tonemap(color), 1.0);
}`,
};

/** Camera-facing sprites, streaks and surface decals, expanded from per-instance data. */
export const FX = {
    vertex: `#version 300 es
precision highp float;
layout(location = 0) in vec4 iA;      // position, w = half size
layout(location = 1) in vec4 iB;      // streak end or decal normal, w = kind
layout(location = 2) in vec4 iColor;  // rgb, a = opacity
${FRAME_BLOCK}
out vec2 vUv;
flat out vec4 vColor;
flat out int vKind;
void main() {
    int i = gl_VertexID;
    vec2 c = vec2((i == 1 || i == 2 || i == 4) ? 1.0 : -1.0, (i == 2 || i == 4 || i == 5) ? 1.0 : -1.0);
    int kind = int(iB.w + 0.5);
    vec3 world;
    if (kind == 1) {
        vec3 p = mix(iA.xyz, iB.xyz, c.y * 0.5 + 0.5);
        vec3 axis = normalize(iB.xyz - iA.xyz);
        vec3 side = cross(axis, normalize(uCameraPos.xyz - p));
        float len = length(side);
        side = len > 1e-4 ? side / len : vec3(1.0, 0.0, 0.0);
        world = p + side * c.x * iA.w;
    } else if (kind == 3) {
        vec3 n = normalize(iB.xyz);
        vec3 t = normalize(abs(n.y) < 0.99 ? cross(vec3(0.0, 1.0, 0.0), n) : cross(vec3(1.0, 0.0, 0.0), n));
        vec3 bt = cross(n, t);
        world = iA.xyz + n * 0.004 + (t * c.x + bt * c.y) * iA.w;
    } else {
        vec3 f = normalize(uCameraPos.xyz - iA.xyz);
        vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), f) + vec3(1e-5, 0.0, 0.0));
        vec3 u = cross(f, r);
        world = iA.xyz + (r * c.x + u * c.y) * iA.w;
    }
    vUv = c;
    vColor = iColor;
    vKind = kind;
    gl_Position = uViewProj * vec4(world, 1.0);
}`,
    fragment: `#version 300 es
precision highp float;
in vec2 vUv;
flat in vec4 vColor;
flat in int vKind;
out vec4 outColor;
void main() {
    float d = length(vUv);
    float a;
    if (vKind == 1) {
        a = (1.0 - abs(vUv.x)) * mix(0.25, 1.0, vUv.y * 0.5 + 0.5);
    } else if (vKind == 2) {
        float core = max(0.0, 1.0 - d * 1.6);
        float spikes = pow(max(0.0, 1.0 - abs(vUv.x * vUv.y) * 14.0), 4.0) * max(0.0, 1.0 - d);
        a = clamp(core + spikes, 0.0, 1.0);
    } else if (vKind == 3) {
        a = 1.0 - smoothstep(0.45, 1.0, d);
    } else {
        a = pow(max(0.0, 1.0 - d), 1.5);
    }
    a *= vColor.a;
    if (a < 0.004) discard;
    outColor = vec4(vColor.rgb, a);
}`,
};

export const LINES = {
    vertex: `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aColor;
${FRAME_BLOCK}
out vec3 vColor;
void main() {
    vColor = aColor;
    gl_Position = uViewProj * vec4(aPosition, 1.0);
}`,
    fragment: `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 outColor;
void main() { outColor = vec4(vColor, 1.0); }`,
};
