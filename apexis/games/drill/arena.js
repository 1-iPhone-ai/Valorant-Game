// The training court: an original 32 x 40 m arena in the APEXIS scene format.
//
// Player enters from the south. A dais with a light pylon is the focal point. Two tall walls
// split a central lane from two side routes: west (teal) climbs a ramp to a raised deck, east
// (orange) climbs stairs to the other. Both outer lanes keep a long sightline.

const box = (id, position, size, material, extra = {}) => ({ id, type: 'box', position, size, material, ...extra });
const decor = (id, position, size, material, extra = {}) => ({ id, type: 'decor', position, size, material, ...extra });
const cover = (id, position, peek, stance = 'crouch') => ({ id, type: 'cover', position, peek, stance });
// Cover the opponent crouches behind is taller than a crouched head (1.41 m above the feet).
const light = (id, position, color, intensity, radius) => ({ id, type: 'light', position, color, intensity, radius });

const entities = [
    // ground and boundary
    box('floor', [0, -0.25, 0], [33, 0.5, 41], 'floor'),
    box('wall-north', [0, 2.5, -20.25], [33, 5, 0.5], 'wall'),
    box('wall-south', [0, 2.5, 20.25], [33, 5, 0.5], 'wall'),
    box('wall-west', [-16.25, 2.5, 0], [0.5, 5, 41], 'wall'),
    box('wall-east', [16.25, 2.5, 0], [0.5, 5, 41], 'wall'),

    // focal point: dais and light pylon
    box('dais', [0, 0.15, -3], [5, 0.3, 5], 'grate'),
    box('pylon', [0, 1.8, -3], [1.4, 3, 1.4], 'metal-dark'),

    // lane walls and spawn cover
    box('lane-wall-west', [-5.5, 1.1, 5], [0.5, 2.2, 8], 'concrete'),
    box('lane-wall-east', [5.5, 1.1, 5], [0.5, 2.2, 8], 'concrete'),
    box('spawn-barrier', [0, 0.65, 12], [4, 1.3, 0.5], 'concrete'),

    // central cover
    box('crate-west', [-2.8, 0.6, 2.4], [1.2, 1.2, 1.2], 'crate'),
    box('crate-west-top', [-2.8, 1.65, 2.4], [0.9, 0.9, 0.9], 'crate', { yaw: 0.35 }), // stays inside the crate below
    box('crate-east', [3.2, 0.6, 1], [1.2, 1.2, 1.2], 'crate', { yaw: -0.2 }),
    box('container-mid', [0, 1.25, -11], [5, 2.5, 2.2], 'container-orange'),

    // west route: barrier, pillar, ramp up to the raised deck
    box('barrier-west', [-10, 0.725, 4], [3, 1.45, 0.5], 'metal'),
    box('pillar-west', [-12.8, 1.25, 10], [0.6, 2.5, 3], 'concrete'),
    { id: 'ramp-west', type: 'ramp', position: [-12.5, 0.75, -6], size: [3, 1.5, 6], yaw: Math.PI, material: 'grate' },
    box('deck-west', [-11, 0.75, -13], [10, 1.5, 8], 'metal'),
    box('parapet-west', [-8.5, 2.225, -9.25], [4, 1.45, 0.5], 'concrete'),
    box('deck-west-crate', [-9.5, 2.1, -15], [1.2, 1.2, 1.2], 'crate', { yaw: 0.15 }),

    // east route: barrier, block, stairs up to the raised deck
    box('barrier-east', [10, 0.725, 1], [3, 1.45, 0.5], 'metal'),
    box('block-east', [9, 1.25, 10], [2.5, 2.5, 0.8], 'container-teal'),
    { id: 'stairs-east', type: 'stairs', position: [12.5, 0.75, -7.2], size: [3, 1.5, 3.6], yaw: Math.PI, steps: 6, material: 'concrete' },
    box('deck-east', [11, 0.75, -13], [10, 1.5, 8], 'metal'),
    box('parapet-east', [8.5, 2.1, -9.25], [4, 1.2, 0.5], 'concrete'),
    box('deck-east-crate', [9, 2.225, -11], [1.6, 1.45, 1], 'crate'),

    // back corridor
    box('barrier-north', [0, 0.9, -17], [3, 1.8, 0.6], 'container-teal'),

    // trim: hazard edges on the decks, route lines, pylon rings, wall bands, north emblem
    decor('edge-west', [-11, 1.51, -9.1], [10, 0.02, 0.2], 'hazard'),
    decor('edge-west-side', [-6.1, 1.51, -13], [0.2, 0.02, 8], 'hazard'),
    decor('edge-east', [11, 1.51, -9.1], [10, 0.02, 0.2], 'hazard'),
    decor('edge-east-side', [6.1, 1.51, -13], [0.2, 0.02, 8], 'hazard'),
    decor('line-west-a', [-8, 0.006, 12], [0.18, 0.012, 9], 'paint-teal'),
    decor('line-west-b', [-10.25, 0.006, 7.5], [4.5, 0.012, 0.18], 'paint-teal', { yaw: 0 }),
    decor('line-west-c', [-12.5, 0.006, 2.2], [0.18, 0.012, 10.4], 'paint-teal'),
    decor('line-east-a', [8, 0.006, 12], [0.18, 0.012, 9], 'paint-orange'),
    decor('line-east-b', [10.25, 0.006, 7.5], [4.5, 0.012, 0.18], 'paint-orange'),
    decor('line-east-c', [12.5, 0.006, 1], [0.18, 0.012, 13], 'paint-orange'),
    decor('spawn-pad', [0, 0.008, 16.5], [3, 0.016, 2], 'paint-teal'),
    decor('pylon-ring-low', [0, 1.1, -3], [1.5, 0.08, 1.5], 'glow-teal'),
    decor('pylon-ring-high', [0, 2.7, -3], [1.5, 0.14, 1.5], 'glow-teal'),
    decor('pylon-cap', [0, 3.38, -3], [1.6, 0.16, 1.6], 'metal'),
    decor('band-north', [0, 3.6, -19.98], [32, 0.12, 0.04], 'glow-teal'),
    decor('band-south', [0, 3.6, 19.98], [32, 0.12, 0.04], 'glow-orange'),
    decor('band-west', [-15.98, 3.6, 0], [0.04, 0.12, 40], 'glow-teal'),
    decor('band-east', [15.98, 3.6, 0], [0.04, 0.12, 40], 'glow-orange'),
    decor('emblem-left', [-0.55, 2.55, -19.97], [0.28, 2.2, 0.04], 'glow-white', { yaw: 0 }),
    decor('emblem-right', [0.55, 2.55, -19.97], [0.28, 2.2, 0.04], 'glow-white'),
    decor('emblem-top', [0, 3.5, -19.97], [1.4, 0.26, 0.04], 'glow-white'),
    decor('emblem-bar', [0, 2.3, -19.97], [1.1, 0.2, 0.04], 'glow-orange'),
    decor('lamp-head-1', [-15.85, 3.2, 6], [0.3, 0.3, 0.9], 'glow-white'),
    decor('lamp-head-2', [15.85, 3.2, 6], [0.3, 0.3, 0.9], 'glow-white'),
    decor('lamp-head-3', [-15.85, 3.2, -13], [0.3, 0.3, 0.9], 'glow-white'),
    decor('lamp-head-4', [15.85, 3.2, -13], [0.3, 0.3, 0.9], 'glow-white'),

    light('lamp-1', [-14.8, 3.1, 6], [1, 0.72, 0.42], 6, 9),
    light('lamp-2', [14.8, 3.1, 6], [0.45, 0.66, 1], 5, 9),
    light('lamp-3', [-14.8, 3.1, -13], [0.45, 0.66, 1], 5, 9),
    light('lamp-4', [14.8, 3.1, -13], [1, 0.72, 0.42], 6, 9),
    light('pylon-light', [0, 2.9, -2], [0.3, 1, 0.85], 4, 8),

    { id: 'spawn-player', type: 'spawn', position: [0, 0, 16.5], yaw: 0 },

    // where the opponent hides and where it steps out to shoot
    cover('cover-container-east', [0.8, 0, -13.2], [3.4, 0, -12.6], 'crouch'),
    cover('cover-container-west', [-0.8, 0, -13.2], [-3.4, 0, -12.6], 'crouch'),
    cover('cover-pylon', [0, 0.3, -4.6], [1.6, 0.3, -4.4], 'crouch'),
    // on the decks the unit steps out past the raised cover: standing up behind it shows its
    // head to places its own eyes cannot see
    cover('cover-deck-west', [-8.5, 1.5, -10.1], [-6.4, 1.5, -9.8], 'crouch'),
    cover('cover-deck-east', [9, 1.5, -12.3], [12.2, 1.5, -10.6], 'crouch'),
    cover('cover-barrier-west', [-10, 0, 3.25], [-10, 0, 3.25], 'crouch'),
    cover('cover-barrier-east', [10, 0, 0.25], [10, 0, 0.25], 'crouch'),
    cover('cover-lane-west', [-7, 0, 5], [-6.7, 0, 10], 'stand'),
    cover('cover-lane-east', [7, 0, 5], [6.7, 0, 10], 'stand'),
    cover('cover-crates', [-2.8, 0, 1.2], [-4.2, 0, 1.5], 'stand'),
    cover('cover-north', [0, 0, -18.2], [2.4, 0, -17.6], 'stand'),
];

export const TRAINING_COURT = Object.freeze({
    format: 'apexis.scene',
    version: 1,
    name: 'Training Court',
    environment: {
        // linear light values: a low warm sun over a cool sky
        sunDirection: [0.52, 0.66, 0.42],
        sunColor: [1.0, 0.86, 0.66],
        sunIntensity: 2.3,
        skyColor: [0.1, 0.19, 0.36],
        horizonColor: [0.42, 0.38, 0.36],
        groundColor: [0.11, 0.095, 0.085],
        ambientIntensity: 1.1,
        fogColor: [0.3, 0.31, 0.34],
        fogDensity: 0.007,
        exposure: 0.85,
    },
    entities,
});
