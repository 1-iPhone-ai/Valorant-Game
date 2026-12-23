// Tuning for the Night Yard. Game data, not engine code.

import { DRILL_CONFIG } from '../drill/config.js';
import { DEFAULT_SENSES } from '../../src/ai/perception.js';

export const NIGHT_CONFIG = Object.freeze({
    version: 1,
    hz: 60,
    targetNoun: 'sentry',
    player: DRILL_CONFIG.player,
    weapon: DRILL_CONFIG.weapon,
    rules: {
        duration: 240,
        killsToWin: 3,
        respawnDelay: Infinity, // a sentry taken down stays down
        healthPerKill: 15,
        headshotBonus: 250,
        silentBonus: 500,   // taking down a sentry that had not noticed you
        unseenBonus: 2000,  // finishing without any sentry ever becoming alert
    },
    ambientLight: 0.04, // the moon, for what a sentry can see
    crouchStillScale: 0.55, // crouched and still, you are harder to make out
    sentry: {
        health: 100,
        speed: 3.6,
        patrolSpeed: 1.5,
        reactionTime: [0.45, 0.7],
        burst: [2, 4],
        shotInterval: 0.13,
        burstPause: [0.5, 0.9],
        damage: 9,
        headDamage: 16,
        headChance: 0.15,
        spread: 3.0,
        movingSpread: 5.0,
        lookTime: [1.0, 1.8],
        searchTime: 5,
        thinkCalm: 8,  // ticks between decisions while nothing is wrong
        thinkAlert: 3, // and once something is
        senses: { ...DEFAULT_SENSES, range: 24, darkRange: 6, sightRate: 1.4 },
    },
    // patrol routes, walked in order and then again
    sentries: [
        { route: [[-4, 0, -10.5], [3.5, 0, -11.5], [0.5, 0, -5.5]] },
        { route: [[15.5, 0, -12], [15, 0, 11], [6.5, 0, 13]] },
        { route: [[-13, 1.2, -6], [-6, 0, 2.5], [-5.5, 0, -6]] },
    ],
    drums: [
        [1.6, 0, -6.4], [2.45, 0, -6.8], [2.0, 0, -7.5],
        [-7.8, 0, -3.3], [-6.9, 0, -3.7],
        [10, 0, 6.4], [12.6, 0, 9],
        [-13.2, 1.2, -11.6],
    ],
    // places that echo (heard, not simulated): the inside of the warehouse shed
    rooms: [{ min: [-7, 0, -16], max: [7, 3.5, -9], echo: 0.45 }],
    // how far each noise carries in the open, in metres
    noise: { shot: 70, run: 10, walk: 3.5, land: 8, shout: 24, thudPerSpeed: 4, thudMax: 18 },
});
