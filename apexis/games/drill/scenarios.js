// The arenas of this build: each names its scene, tuning, simulation and words. The app and the
// screens read these; nothing here is engine code.

import { loadScene } from '../../src/framework/scene.js';
import { CollisionWorld } from '../../src/physics/world.js';
import { NavGrid } from '../../src/ai/navgrid.js';
import { MATERIALS } from '../../src/framework/materials.js';
import { TRAINING_COURT } from './arena.js';
import { DRILL_CONFIG } from './config.js';
import { DrillSim } from './sim.js';
import { NIGHT_YARD } from '../nightyard/scene.js';
import { NIGHT_CONFIG } from '../nightyard/config.js';
import { NightSim } from '../nightyard/sim.js';

const minutes = (seconds) => `${seconds / 60} minutes`;

export const SCENARIOS = [
    {
        id: 'cover',
        title: 'Cover Fire',
        kicker: 'original training arena',
        subtitle: (config) => `Take down ${config.rules.killsToWin} sparring units within ${minutes(config.rules.duration)} before they take you down.`,
        scene: TRAINING_COURT,
        config: DRILL_CONFIG,
        Sim: DrillSim,
        bestKey: 'apexis.drill.best', mode: 'drill',
        noun: 'opponent',
        targets: 'Targets',
        start: 'Take them down',
        won: 'Drill complete',
        lost: 'Drill failed',
        stealth: false,
    },
    {
        id: 'night',
        title: 'Night Yard',
        kicker: 'original night arena',
        subtitle: (config) => `Take down ${config.sentries.length} sentries within ${minutes(config.rules.duration)}. Stay out of the light and keep quiet.`,
        scene: NIGHT_YARD,
        config: NIGHT_CONFIG,
        Sim: NightSim,
        bestKey: 'apexis.nightyard.best', mode: 'mission',
        noun: 'sentry',
        targets: 'Sentries',
        start: 'Stay in the dark',
        won: 'Yard cleared',
        lost: 'Mission failed',
        stealth: true,
    },
];

export const scenarioById = (id) => SCENARIOS.find((s) => s.id === id) || SCENARIOS[0];

/** What a scenario's simulation is built on: its loaded scene, collision world and navigation. */
export function arenaFor(scenario, scene = loadScene(scenario.scene, MATERIALS)) {
    const world = new CollisionWorld(scene.colliders);
    return { scene, world, nav: scenario.navigation === false ? null : new NavGrid(world) };
}

export function simFor(scenario, arena, seed) {
    return new scenario.Sim({ scene: arena.scene, world: arena.world, nav: arena.nav, config: scenario.config, seed });
}
