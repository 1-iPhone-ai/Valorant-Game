// Stable hashes of simulation state, for replay verification. Numbers are quantized before
// hashing, so the tolerance of a comparison is explicit: 1 / scale units.

export const QUANTUM_SCALE = 10000; // 0.1 mm for positions

export function quantize(value, scale = QUANTUM_SCALE) {
    // -0 and +0 must hash the same; NaN and infinities are kept distinct from any real value
    if (Number.isNaN(value)) return 0x7fffffff;
    if (!Number.isFinite(value)) return value > 0 ? 0x7ffffffe : -0x7ffffffe;
    return Math.round(value * scale) | 0;
}

export function hashInts(values) {
    let h = 0x811c9dc5;
    for (let i = 0; i < values.length; i++) {
        let v = values[i] | 0;
        for (let k = 0; k < 4; k++) {
            h ^= v & 0xff;
            h = Math.imul(h, 0x01000193);
            v >>>= 8;
        }
    }
    return h >>> 0;
}
