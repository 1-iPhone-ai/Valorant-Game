// Colour conversion for materials; the material library itself is framework/materials.js.

/** sRGB hex to linear RGB components. */
export function linearColor(hex) {
    const c = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
    return c.map((v) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
}
