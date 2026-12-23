// The background jobs of this build. The worker runs this same bundle, so a job runs exactly the
// code the page would run. Browser-free: everything here also runs on the page's own thread.

import { buildTextureLayers } from '../../src/render/textures.js';
import { checkRun, unpackCommands } from '../../src/core/replay.js';
import { scenarioById, arenaFor, simFor } from './scenarios.js';

const arenas = new Map(); // scenario id -> its collision world and navigation, built once

export const JOBS = {
    textureLayer({ size, name }) {
        const { data } = buildTextureLayers(size, [name]);
        return { result: data, transfer: [data.buffer] };
    },
    checkReplay({ scenario: id, seed, commands, hashes }) {
        const scenario = scenarioById(id);
        if (!arenas.has(id)) arenas.set(id, arenaFor(scenario));
        return { result: checkRun(simFor(scenario, arenas.get(id), seed), unpackCommands(commands), hashes) };
    },
};
