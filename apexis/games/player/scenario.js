// What a project looks like to the game shell (games/drill/app.js): its scene, rules and words.
// The weapon and movement are the drill's.

import { expandScene } from '../../src/project/format.js';
import { DRILL_CONFIG } from '../drill/config.js';
import { ProjectSim } from './sim.js';

/** `project` must pass playProblems. */
export function projectScenario(project, { bestKey = `apexis.game.best.${project.id}` } = {}) {
    const scene = expandScene(project);
    const targets = scene.entities.filter((e) => e.type === 'target').length;
    const { rules } = project;
    const config = Object.freeze({
        version: 1,
        hz: DRILL_CONFIG.hz,
        player: DRILL_CONFIG.player,
        weapon: DRILL_CONFIG.weapon,
        rules: { duration: rules.duration, killsToWin: rules.goal || targets, respawnDelay: rules.respawn },
    });
    const goal = config.rules.killsToWin;
    return {
        id: 'project',
        title: project.name,
        kicker: 'made with APEXIS Studio',
        subtitle: () => `Take down ${goal} target${goal === 1 ? '' : 's'} within ${config.rules.duration} seconds.`,
        scene,
        config,
        Sim: ProjectSim,
        navigation: false, // targets walk their own paths
        bestKey,
        mode: 'drill',
        noun: 'target',
        targets: 'Targets',
        start: 'Take them down',
        won: 'Range cleared',
        lost: 'Drill failed',
        stealth: false,
    };
}
