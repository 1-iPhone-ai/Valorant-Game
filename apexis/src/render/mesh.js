// Unit meshes (position, normal interleaved; uint16 indices). Instances scale and place them.
// Triangles wind counter-clockwise seen from outside.

function build(faces) {
    const vertices = [], indices = [];
    for (const { points, normal } of faces) {
        const base = vertices.length / 6;
        for (const p of points) vertices.push(...p, ...normal);
        for (let i = 1; i + 1 < points.length; i++) indices.push(base, base + i, base + i + 1);
    }
    return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

const h = 0.5;

/** Box spanning -0.5..0.5 on each axis. */
export function boxMesh() {
    return build([
        { normal: [1, 0, 0], points: [[h, -h, h], [h, -h, -h], [h, h, -h], [h, h, h]] },
        { normal: [-1, 0, 0], points: [[-h, -h, -h], [-h, -h, h], [-h, h, h], [-h, h, -h]] },
        { normal: [0, 1, 0], points: [[-h, h, h], [h, h, h], [h, h, -h], [-h, h, -h]] },
        { normal: [0, -1, 0], points: [[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]] },
        { normal: [0, 0, 1], points: [[-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h]] },
        { normal: [0, 0, -1], points: [[h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h]] },
    ]);
}

/** Ramp rising along +Z: zero height at z = -0.5, full height at z = +0.5 (matches colliders). */
export function wedgeMesh() {
    const n = 1 / Math.SQRT2; // normal of a 45 degree slope; instance scale corrects it
    return build([
        { normal: [0, n, -n], points: [[-h, -h, -h], [-h, h, h], [h, h, h], [h, -h, -h]] },
        { normal: [0, -1, 0], points: [[-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h]] },
        { normal: [0, 0, 1], points: [[-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h]] },
        { normal: [1, 0, 0], points: [[h, -h, h], [h, -h, -h], [h, h, h]] },
        { normal: [-1, 0, 0], points: [[-h, -h, -h], [-h, -h, h], [-h, h, h]] },
    ]);
}

/** Sphere of radius 1. */
export function sphereMesh(segments = 16, rings = 10) {
    const vertices = [], indices = [];
    for (let r = 0; r <= rings; r++) {
        const phi = (r / rings) * Math.PI;
        for (let s = 0; s <= segments; s++) {
            const theta = (s / segments) * Math.PI * 2;
            const x = Math.sin(phi) * Math.cos(theta), y = Math.cos(phi), z = -Math.sin(phi) * Math.sin(theta);
            vertices.push(x, y, z, x, y, z);
        }
    }
    const row = segments + 1;
    for (let r = 0; r < rings; r++) {
        for (let s = 0; s < segments; s++) {
            const a = r * row + s, b = a + row;
            indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
    }
    return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

/** Open cylinder of radius 1 along Y from -0.5 to 0.5 (capsule caps are spheres). */
export function cylinderMesh(segments = 14) {
    const vertices = [], indices = [];
    for (let s = 0; s <= segments; s++) {
        const theta = (s / segments) * Math.PI * 2;
        const x = Math.cos(theta), z = -Math.sin(theta);
        vertices.push(x, -h, z, x, 0, z, x, h, z, x, 0, z);
    }
    for (let s = 0; s < segments; s++) {
        const a = s * 2, b = a + 2;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}
