// Night Yard: an original 36 x 32 m loading yard after dark, in the APEXIS scene format.
//
// The player slips in at the dark south-west corner. A lit warehouse shed sits to the north with
// an uplink console inside, a raised loading dock runs along the west wall, containers cut the
// yard into lanes, and floodlights leave pools of light with shadow between them.

const box = (id, position, size, material, extra = {}) => ({ id, type: 'box', position, size, material, ...extra });
const decor = (id, position, size, material, extra = {}) => ({ id, type: 'decor', position, size, material, ...extra });
const light = (id, position, color, intensity, radius) => ({ id, type: 'light', position, color, intensity, radius });

const entities = [
    box('floor', [0, -0.25, 0], [37, 0.5, 33], 'floor'),
    box('fence-north', [0, 2, -16.25], [37, 4, 0.5], 'wall'),
    box('fence-south', [0, 2, 16.25], [37, 4, 0.5], 'wall'),
    box('fence-west', [-18.25, 2, 0], [0.5, 4, 33], 'wall'),
    box('fence-east', [18.25, 2, 0], [0.5, 4, 33], 'wall'),

    // the warehouse shed, open to the south
    box('shed-west', [-7, 1.75, -12.5], [0.4, 3.5, 7], 'metal-dark'),
    box('shed-east', [7, 1.75, -12.5], [0.4, 3.5, 7], 'metal-dark'),
    box('shed-roof', [0, 3.6, -12.25], [14.4, 0.2, 8], 'metal-dark'),
    box('shed-post-west', [-3, 1.75, -8.6], [0.35, 3.5, 0.35], 'metal'),
    box('shed-post-east', [3, 1.75, -8.6], [0.35, 3.5, 0.35], 'metal'),
    box('shed-crate-west', [-5.3, 0.6, -14.6], [1.2, 1.2, 1.2], 'crate', { yaw: 0.2 }),
    box('shed-crate-east', [5.2, 0.6, -10.8], [1.2, 1.2, 1.2], 'crate', { yaw: -0.15 }),
    box('uplink', [0, 0.55, -15], [1.6, 1.1, 0.8], 'metal'),

    // containers and crates in the yard
    box('container-west', [-9, 1.25, 1], [2.4, 2.5, 6], 'container-teal'),
    box('container-mid', [6, 1.25, 3], [6, 2.5, 2.4], 'container-orange'),
    box('container-east', [11, 1.25, -6], [2.4, 2.5, 6], 'container-teal'),
    box('container-south', [-2, 1.25, 8], [5, 2.5, 2.4], 'container-orange'),
    box('crate-stack', [-2.6, 0.6, -1], [1.2, 1.2, 1.2], 'crate', { yaw: 0.3 }),
    box('crate-stack-top', [-2.6, 1.6, -1], [0.8, 0.8, 0.8], 'crate', { yaw: -0.1 }),
    box('crate-lane', [9.5, 0.6, 10], [1.2, 1.2, 1.2], 'crate'),

    // the loading dock along the west wall, with steps on its south side
    box('dock', [-14.1, 0.6, -8], [7.8, 1.2, 10], 'concrete'),
    { id: 'dock-steps', type: 'stairs', position: [-12, 0.6, -1.8], size: [2.5, 1.2, 2.4], yaw: Math.PI, steps: 4, material: 'concrete' },
    box('dock-crate', [-15.5, 1.8, -10], [1.2, 1.2, 1.2], 'crate', { yaw: 0.25 }),
    box('dock-crate-small', [-12, 1.65, -5], [0.9, 0.9, 0.9], 'crate'),

    // trim: dock edge, lamp posts and their lamps, the uplink's screen, painted lanes
    decor('dock-edge', [-10.25, 1.21, -8], [0.2, 0.02, 10], 'hazard'),
    decor('uplink-screen', [0, 1.0, -14.58], [1.0, 0.35, 0.04], 'glow-teal'),
    decor('post-center', [3.6, 2.25, -2.5], [0.18, 4.5, 0.18], 'metal-dark'),
    decor('post-east', [15.2, 2.25, 4], [0.18, 4.5, 0.18], 'metal-dark'),
    decor('post-south', [4.6, 2.25, 11], [0.18, 4.5, 0.18], 'metal-dark'),
    decor('lamp-center', [3.2, 4.45, -2.5], [0.55, 0.14, 0.3], 'glow-white'),
    decor('lamp-east', [14.8, 4.45, 4], [0.55, 0.14, 0.3], 'glow-white'),
    decor('lamp-south', [4.2, 4.45, 11], [0.55, 0.14, 0.3], 'glow-white'),
    decor('lamp-shed', [0, 3.45, -12], [1.6, 0.08, 0.25], 'glow-white'),
    decor('lamp-dock', [-17.95, 3.3, -6], [0.08, 0.2, 0.8], 'glow-orange'),
    decor('lane-east', [14, 0.006, -1], [0.16, 0.012, 22], 'paint-orange'),
    decor('lane-south', [1, 0.006, 13.5], [22, 0.012, 0.16], 'paint-teal'),

    light('shed', [0, 3.2, -12], [1, 0.86, 0.66], 12, 9),
    light('flood-center', [3.2, 4.2, -2.5], [0.76, 0.85, 1], 24, 11),
    light('flood-east', [14.8, 4.2, 4], [0.76, 0.85, 1], 21, 10),
    light('flood-south', [4.2, 4.2, 11], [0.76, 0.85, 1], 18, 9),
    light('dock-lamp', [-16.5, 3.2, -6], [1, 0.6, 0.3], 8, 8),

    { id: 'spawn-player', type: 'spawn', position: [-14, 0, 13], yaw: -0.8 },
];

export const NIGHT_YARD = Object.freeze({
    format: 'apexis.scene',
    version: 1,
    name: 'Night Yard',
    environment: {
        // a low, cold moon over a dark sky: the lamps do most of the work
        sunDirection: [-0.4, 0.75, 0.3],
        sunColor: [0.62, 0.72, 1.0],
        sunIntensity: 0.16,
        skyColor: [0.006, 0.01, 0.022],
        horizonColor: [0.022, 0.026, 0.04],
        groundColor: [0.012, 0.012, 0.016],
        ambientIntensity: 0.75,
        fogColor: [0.012, 0.015, 0.024],
        fogDensity: 0.014,
        exposure: 1.0,
    },
    entities,
});
