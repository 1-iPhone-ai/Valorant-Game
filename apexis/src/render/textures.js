// Procedural texture array: RGB multiplies the material tint, alpha nudges roughness (0.5 = no
// change). Built from an integer hash, never Math.random, so captures are reproducible.

import { TEXTURE_LAYERS } from './materials.js';

export const TEXTURE_SIZE = 256;

function hash(x, y, seed) {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise with `px` x `py` cells across the texture. */
function noise(u, v, px, py, seed) {
    const x = u * px, y = v * py;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const at = (i, j) => hash(((x0 + i) % px + px) % px, ((y0 + j) % py + py) % py, seed);
    const top = at(0, 0) + (at(1, 0) - at(0, 0)) * sx;
    const bottom = at(0, 1) + (at(1, 1) - at(0, 1)) * sx;
    return top + (bottom - top) * sy;
}

function fbm(u, v, period, seed, octaves = 4) {
    let sum = 0, amplitude = 0.5, p = period;
    for (let i = 0; i < octaves; i++) {
        sum += amplitude * noise(u, v, p, p, seed + i * 31);
        amplitude *= 0.5;
        p *= 2;
    }
    return sum / (1 - amplitude * 2);
}

const fract = (x) => x - Math.floor(x);
const edge = (t) => Math.min(t, 1 - t); // distance to the nearest cell edge
const gray = (value, rough) => [value, value, value, rough];

const PATTERNS = {
    flat: (u, v) => gray(1, 0.5 + (noise(u, v, 32, 32, 1) - 0.5) * 0.08),

    concrete: (u, v, px, py) => {
        const n = fbm(u, v, 6, 11, 5);
        const speckle = hash(px, py, 17) < 0.015 ? -0.13 : 0;
        return gray(0.9 + (n - 0.5) * 0.3 + speckle, 0.5 + (n - 0.5) * 0.5);
    },

    tiles: (u, v) => {
        const tu = fract(u * 2), tv = fract(v * 2);
        const d = Math.min(edge(tu), edge(tv));
        const shade = 0.9 + 0.1 * hash(Math.floor(u * 2), Math.floor(v * 2), 23);
        const n = fbm(u, v, 8, 29);
        if (d < 0.012) return gray(0.52, 0.8);
        const bevel = d < 0.028 ? 0.82 : 1;
        return gray((shade + (n - 0.5) * 0.2) * bevel, 0.45 + (n - 0.5) * 0.4);
    },

    panel: (u, v) => {
        const tv = fract(v * 2);
        const seam = Math.min(edge(fract(u)), edge(tv) / 2);
        const brushed = noise(u, v, 4, 128, 41);
        let value = 0.93 + (brushed - 0.5) * 0.12 + (fbm(u, v, 4, 43) - 0.5) * 0.1;
        let rough = 0.45 + (brushed - 0.5) * 0.3;
        if (seam < 0.006) { value *= 0.55; rough = 0.8; }
        const rivetU = Math.abs(edge(fract(u)) - 0.045), rivetV = Math.abs(edge(tv) - 0.09) / 2;
        if (Math.hypot(rivetU, rivetV) < 0.014) { value = 1; rough = 0.3; }
        return gray(value, rough);
    },

    corrugated: (u, v) => {
        const wave = Math.sin(u * Math.PI * 2 * 8);
        const grime = fbm(u, v, 5, 53);
        const streak = noise(u, v, 48, 3, 59);
        const value = 0.82 + 0.16 * wave - Math.max(0, grime - 0.6) * 0.7 - Math.max(0, streak - 0.72) * 0.35;
        return gray(value, 0.5 + (grime - 0.5) * 0.6 - wave * 0.08);
    },

    wood: (u, v) => {
        const planks = 5;
        const plank = Math.floor(v * planks);
        const tv = fract(v * planks);
        const offset = hash(plank, 0, 61);
        const grain = noise(fract(u + offset), v, 3, 40, 67) * 0.65 + noise(fract(u + offset), v, 9, 120, 71) * 0.35;
        let value = 0.78 + 0.22 * grain + (hash(plank, 1, 73) - 0.5) * 0.12;
        if (edge(tv) < 0.03) value *= 0.62;
        const frame = Math.min(Math.abs(fract(u) - 0.5), Math.abs(fract(v) - 0.5));
        if (frame < 0.045) value = 0.66 + 0.1 * grain;
        if (frame >= 0.045 && frame < 0.052) value *= 0.6;
        return gray(value, 0.5 + (grain - 0.5) * 0.4);
    },

    hazard: (u, v) => {
        const stripe = fract((u + v) * 4);
        const wear = fbm(u, v, 10, 79);
        const c = stripe < 0.5 ? [0.92, 0.66, 0.05] : [0.035, 0.035, 0.04];
        const k = 1 - Math.max(0, wear - 0.62) * 0.9;
        return [c[0] * k, c[1] * k, c[2] * k, 0.5 + (wear - 0.5) * 0.5];
    },

    grate: (u, v) => {
        const tu = fract(u * 8), tv = fract(v * 8);
        const hole = edge(tu) > 0.17 && edge(tv) > 0.17;
        const n = fbm(u, v, 8, 83);
        if (hole) return gray(0.3 + n * 0.1, 0.8);
        return gray(0.95 + (n - 0.5) * 0.25, 0.4 + (n - 0.5) * 0.4);
    },

    armor: (u, v) => {
        const weave = Math.sin(u * Math.PI * 64) * Math.sin(v * Math.PI * 64);
        const n = fbm(u, v, 6, 89);
        const line = Math.min(edge(fract(u * 2 + 0.25)), edge(fract(v * 2 + 0.25)));
        let value = 0.92 + weave * 0.05 + (n - 0.5) * 0.16;
        if (line < 0.012) value *= 0.6;
        return gray(value, 0.5 + weave * 0.1 + (n - 0.5) * 0.3);
    },
};

/** The named layers (all of them by default), RGBA8, one after another. */
export function buildTextureLayers(size = TEXTURE_SIZE, names = TEXTURE_LAYERS) {
    const data = new Uint8Array(size * size * 4 * names.length);
    let i = 0;
    for (const name of names) {
        const pattern = PATTERNS[name];
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const [r, g, b, a] = pattern((x + 0.5) / size, (y + 0.5) / size, x, y);
                data[i++] = Math.max(0, Math.min(255, Math.round(r * 255)));
                data[i++] = Math.max(0, Math.min(255, Math.round(g * 255)));
                data[i++] = Math.max(0, Math.min(255, Math.round(b * 255)));
                data[i++] = Math.max(0, Math.min(255, Math.round(a * 255)));
            }
        }
    }
    return { width: size, height: size, layers: names.length, data };
}

/** All layers, each built by `buildLayer(name)` (perhaps in a worker), joined in order. */
export async function joinTextureLayers(buildLayer, size = TEXTURE_SIZE) {
    const parts = await Promise.all(TEXTURE_LAYERS.map((name) => buildLayer(name)));
    const data = new Uint8Array(size * size * 4 * parts.length);
    parts.forEach((part, i) => data.set(part, i * size * size * 4));
    return { width: size, height: size, layers: parts.length, data };
}
