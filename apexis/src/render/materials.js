// Material library. Content data for the renderer: texture pattern, tint (sRGB), roughness,
// metalness, emissive strength and the surface name footsteps and impacts use.

export const TEXTURE_LAYERS = ['flat', 'concrete', 'tiles', 'panel', 'corrugated', 'wood', 'hazard', 'grate', 'armor'];

const m = (layer, tint, { roughness = 0.8, metalness = 0, emissive = 0, scale = 0.5, surface = 'concrete' } = {}) =>
    ({ layer: TEXTURE_LAYERS.indexOf(layer), tint, roughness, metalness, emissive, scale, surface });

export const MATERIALS = Object.freeze({
    floor: m('tiles', 0x666c74, { roughness: 0.85, scale: 0.5 }),
    concrete: m('concrete', 0x8f8d86, { roughness: 0.92, scale: 0.35 }),
    wall: m('concrete', 0x6a6f78, { roughness: 0.9, scale: 0.25 }),
    metal: m('panel', 0x67737f, { roughness: 0.45, metalness: 0.55, surface: 'metal' }),
    'metal-dark': m('panel', 0x3c434d, { roughness: 0.5, metalness: 0.6, surface: 'metal' }),
    grate: m('grate', 0x66707a, { roughness: 0.6, metalness: 0.4, scale: 1, surface: 'metal' }),
    crate: m('wood', 0xb08a5c, { roughness: 0.75, scale: 0.83, surface: 'wood' }),
    hazard: m('hazard', 0xffffff, { roughness: 0.7, scale: 1.2, surface: 'metal' }),
    'container-orange': m('corrugated', 0xb8692f, { roughness: 0.55, metalness: 0.35, scale: 1, surface: 'metal' }),
    'container-teal': m('corrugated', 0x2f807c, { roughness: 0.55, metalness: 0.35, scale: 1, surface: 'metal' }),
    'glow-teal': m('flat', 0x49f2d9, { emissive: 1.6, surface: 'metal' }),
    'glow-orange': m('flat', 0xff9a3d, { emissive: 1.5, surface: 'metal' }),
    'glow-white': m('flat', 0xfff2df, { emissive: 1.8 }),
    'paint-teal': m('flat', 0x2e8f86, { roughness: 0.8 }),
    'paint-orange': m('flat', 0xb86a2c, { roughness: 0.8 }),
    armor: m('armor', 0x3a3f49, { roughness: 0.5, metalness: 0.45, scale: 2, surface: 'armor' }),
    'armor-light': m('armor', 0x8d939c, { roughness: 0.45, metalness: 0.35, scale: 2, surface: 'armor' }),
    visor: m('flat', 0xff5a36, { emissive: 1.4, surface: 'armor' }),
    'gun-body': m('panel', 0x4a525e, { roughness: 0.36, metalness: 0.6, scale: 6, surface: 'metal' }),
    'gun-grip': m('flat', 0x2a2f37, { roughness: 0.85, surface: 'metal' }),
    'gun-accent': m('flat', 0x35d0bd, { emissive: 0.9, roughness: 0.4, surface: 'metal' }),
    glove: m('flat', 0x23262d, { roughness: 0.85 }),
    sleeve: m('armor', 0x3a443c, { roughness: 0.9, scale: 8 }),
});

/** sRGB hex to linear RGB components. */
export function linearColor(hex) {
    const c = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
    return c.map((v) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
}
