// Seeded random streams. Each stream has its own restorable state, so gameplay and cosmetic
// randomness never disturb each other: drawing extra particles cannot change a spread sample.

/** FNV-1a over the UTF-16 code units. */
export function hashString(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

function splitmix32(seed) {
    let x = seed >>> 0;
    return () => {
        x = (x + 0x9e3779b9) >>> 0;
        let z = x;
        z = Math.imul(z ^ (z >>> 16), 0x21f0aaad);
        z = Math.imul(z ^ (z >>> 15), 0x735a2d97);
        return (z ^ (z >>> 15)) >>> 0;
    };
}

/** sfc32 generator. `name` separates streams that share one seed. */
export class Rng {
    constructor(seed, name = '') {
        const mix = splitmix32((seed >>> 0) ^ hashString(name));
        this.a = mix(); this.b = mix(); this.c = mix(); this.d = mix();
        for (let i = 0; i < 12; i++) this.nextUint32();
    }
    nextUint32() {
        let a = this.a | 0, b = this.b | 0, c = this.c | 0, d = this.d | 0;
        const t = (((a + b) | 0) + d) | 0;
        d = (d + 1) | 0;
        a = b ^ (b >>> 9);
        b = (c + (c << 3)) | 0;
        c = (((c << 21) | (c >>> 11)) + t) | 0;
        this.a = a >>> 0; this.b = b >>> 0; this.c = c >>> 0; this.d = d >>> 0;
        return t >>> 0;
    }
    /** Uniform in [0, 1). */
    next() { return this.nextUint32() / 4294967296; }
    range(lo, hi) { return lo + (hi - lo) * this.next(); }
    int(n) { return Math.floor(this.next() * n); }
    pick(list) { return list[this.int(list.length)]; }
    getState() { return [this.a, this.b, this.c, this.d]; }
    setState(s) { [this.a, this.b, this.c, this.d] = s; return this; }
}
