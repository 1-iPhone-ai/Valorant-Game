// Project assets: imported meshes and images, their limits, their storage form and what they cost.
// Decoding image files is the platform's job; this module works on text and bytes. Browser-free.

export const IMAGE_SIZE = 256; // every texture is one layer of the renderer's texture array
export const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
export const MAX_VERTICES = 65535; // uint16 indices
export const MAX_TRIANGLES = 20000;
export const ASSET_KINDS = ['image', 'mesh'];

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

export function bytesToBase64(bytes) {
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
}

export function base64ToBytes(text) {
    if (typeof text !== 'string' || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) throw new Error('not base64 data');
    const raw = atob(text);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return bytes;
}

/** Width and height from a PNG's header; throws when the bytes are not a PNG. */
export function pngSize(bytes) {
    if (bytes.length < 24 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) throw new Error('not a PNG image');
    const u32 = (o) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
    return { width: u32(16), height: u32(20) };
}

let crcTable = null;

function crc32(bytes, from, to) {
    crcTable ??= Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
    });
    let c = 0xffffffff;
    for (let i = from; i < to; i++) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

/** Throws when a PNG is cut short or damaged: every chunk whole and matching its checksum, to the end. */
export function checkPng(bytes) {
    pngSize(bytes);
    const u32 = (o) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
    let pixels = false;
    for (let at = 8; at + 12 <= bytes.length;) {
        const length = u32(at), end = at + 12 + length;
        if (end > bytes.length) break;
        if (crc32(bytes, at + 4, end - 4) !== u32(end - 4)) throw new Error('the PNG is damaged');
        const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
        if (type === 'IDAT') pixels = true;
        if (type === 'IEND' && pixels) return;
        at = end;
    }
    throw new Error('the PNG is cut short');
}

/** Decoded sRGB pixels as a texture layer: linear colour, with alpha leaving roughness as it is. */
export function imageLayer(rgba) {
    const out = new Uint8Array(rgba.length);
    const linear = new Uint8Array(256);
    for (let v = 0; v < 256; v++) {
        const s = v / 255;
        linear[v] = Math.round(255 * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4));
    }
    for (let i = 0; i < rgba.length; i += 4) {
        // see-through pixels are blended over mid grey: a surface has no holes
        const a = rgba[i + 3] / 255;
        for (let c = 0; c < 3; c++) out[i + c] = linear[Math.round(rgba[i + c] * a + 128 * (1 - a))];
        out[i + 3] = 128;
    }
    return out;
}

/**
 * A Wavefront OBJ file as a mesh in the engine's unit space: positions and normals interleaved,
 * centred, and scaled so that each side of its bounds is 1 (an entity's size stretches it back).
 * Returns {vertices, indices, size (the original bounds)}. Throws with the line at fault.
 */
export function parseObj(text) {
    if (typeof text !== 'string') throw new Error('the file is not text');
    if (text.length > MAX_SOURCE_BYTES) throw new Error(`the file is larger than ${MAX_SOURCE_BYTES / 1048576} MB`);
    const positions = [], normals = [], faces = [];
    const lines = text.split(/\r?\n/);
    for (let n = 0; n < lines.length; n++) {
        const parts = lines[n].trim().split(/\s+/);
        const fail = (message) => { throw new Error(`line ${n + 1}: ${message}`); };
        const numbers = () => {
            const v = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
            if (parts.length < 4 || v.some((x) => !Number.isFinite(x) || Math.abs(x) > 1e6)) fail('expected three numbers');
            return v;
        };
        if (parts[0] === 'v') positions.push(numbers());
        else if (parts[0] === 'vn') normals.push(numbers());
        else if (parts[0] === 'f') {
            if (parts.length < 4) fail('a face needs at least three corners');
            const corners = parts.slice(1).map((token) => {
                const [v, , vn] = token.split('/');
                const index = (value, list) => {
                    const i = Number(value);
                    const at = i < 0 ? list.length + i : i - 1;
                    if (!Number.isInteger(i) || at < 0 || at >= list.length) fail(`index ${value} is out of range`);
                    return at;
                };
                return { v: index(v, positions), vn: vn ? index(vn, normals) : -1 };
            });
            for (let i = 1; i + 1 < corners.length; i++) faces.push([corners[0], corners[i], corners[i + 1]]);
            if (faces.length > MAX_TRIANGLES) fail(`more than ${MAX_TRIANGLES} triangles`);
        }
    }
    if (!faces.length) throw new Error('the file has no faces');

    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const face of faces) {
        for (const { v } of face) {
            for (let a = 0; a < 3; a++) {
                min[a] = Math.min(min[a], positions[v][a]);
                max[a] = Math.max(max[a], positions[v][a]);
            }
        }
    }
    const size = [0, 1, 2].map((a) => Math.max(1e-3, max[a] - min[a]));
    const centre = [0, 1, 2].map((a) => (min[a] + max[a]) / 2);

    const vertices = [], indices = [], seen = new Map();
    for (const face of faces) {
        const [p, q, r] = face.map((c) => positions[c.v]);
        const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
        const flat = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        if (Math.hypot(...flat) < 1e-12) continue; // a sliver with no area shows nothing
        for (const corner of face) {
            let normal = corner.vn >= 0 && Math.hypot(...normals[corner.vn]) > 1e-9 ? normals[corner.vn] : flat;
            // normals of the unit mesh: the renderer divides by the size again
            normal = [normal[0] * size[0], normal[1] * size[1], normal[2] * size[2]];
            const length = Math.hypot(...normal);
            normal = normal.map((x) => x / length);
            const key = `${corner.v}/${normal.map((x) => x.toFixed(4)).join(',')}`;
            let at = seen.get(key);
            if (at === undefined) {
                at = vertices.length / 6;
                if (at >= MAX_VERTICES) throw new Error(`more than ${MAX_VERTICES} vertices`);
                seen.set(key, at);
                const v = positions[corner.v];
                vertices.push(...[0, 1, 2].map((a) => (v[a] - centre[a]) / size[a]), ...normal);
            }
            indices.push(at);
        }
    }
    if (!indices.length) throw new Error('every face in the file is empty');
    return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices), size };
}

/** A mesh as base64: vertex and index counts, then vertices (6 floats each) and indices. */
export function encodeMesh({ vertices, indices }) {
    const header = 8;
    const buffer = new ArrayBuffer(header + vertices.length * 4 + indices.length * 2);
    const view = new DataView(buffer);
    view.setUint32(0, vertices.length / 6, true);
    view.setUint32(4, indices.length, true);
    vertices.forEach((v, i) => view.setFloat32(header + i * 4, v, true));
    indices.forEach((v, i) => view.setUint16(header + vertices.length * 4 + i * 2, v, true));
    return bytesToBase64(new Uint8Array(buffer));
}

/** The inverse of encodeMesh, checking every count and index. */
export function decodeMesh(data) {
    const bytes = base64ToBytes(data);
    if (bytes.length < 8) throw new Error('mesh data is cut short');
    const view = new DataView(bytes.buffer);
    const vertexCount = view.getUint32(0, true), indexCount = view.getUint32(4, true);
    if (vertexCount > MAX_VERTICES || indexCount > MAX_TRIANGLES * 3 || indexCount % 3 || !vertexCount || !indexCount) {
        throw new Error('mesh data has impossible counts');
    }
    if (bytes.length !== 8 + vertexCount * 24 + indexCount * 2) throw new Error('mesh data has the wrong length');
    const vertices = new Float32Array(vertexCount * 6);
    for (let i = 0; i < vertices.length; i++) {
        vertices[i] = view.getFloat32(8 + i * 4, true);
        if (!Number.isFinite(vertices[i])) throw new Error('mesh data has a number that is not finite');
    }
    const indices = new Uint16Array(indexCount);
    for (let i = 0; i < indexCount; i++) {
        indices[i] = view.getUint16(8 + vertexCount * 24 + i * 2, true);
        if (indices[i] >= vertexCount) throw new Error('mesh data points past its vertices');
    }
    return { vertices, indices };
}

/** GPU memory an asset takes once loaded. */
export function assetMemory(asset) {
    if (asset.kind === 'image') return Math.round(IMAGE_SIZE * IMAGE_SIZE * 4 * 4 / 3);
    return asset.vertexCount * 24 + asset.triangleCount * 6;
}
