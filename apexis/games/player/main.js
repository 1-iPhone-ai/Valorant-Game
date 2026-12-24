// Boot for an exported project: read the project held in the page, load its assets, create the
// renderer and run it in the game shell. A page that cannot start says why on screen.
//
// Optional address-bar flags for testing: #seed=123, #test (window.apexisTest) and
// #backend=webgpu or webgl2.

import { createRenderer } from '../../src/render/renderer.js';
import { loadScene } from '../../src/framework/scene.js';
import { readProject, playProblems } from '../../src/project/format.js';
import { loadContent } from '../../src/platform/content.js';
import { showFatal } from '../../src/ui/diagnostics.js';
import { Jobs } from '../../src/platform/jobs.js';
import { checkRun, unpackCommands } from '../../src/core/replay.js';
import { App, loadSettings } from '../drill/app.js';
import { arenaFor, simFor } from '../drill/scenarios.js';
import { projectScenario } from './scenario.js';

function flags(hash) {
    const options = {};
    for (const part of hash.replace(/^#/, '').split('&')) {
        const [key, value] = part.split('=');
        if (key === 'seed' && /^\d{1,10}$/.test(value || '')) options.seed = Number(value) >>> 0;
        if (key === 'test') options.test = true;
        if (key === 'backend' && (value === 'webgl2' || value === 'webgpu')) options.backend = value;
    }
    return options;
}

async function boot() {
    const canvas = document.getElementById('view');
    const options = flags(location.hash);
    const text = document.getElementById('apexis-project').textContent;
    const { project } = readProject(text);
    const problems = playProblems(project);
    if (problems.length) throw new Error(`this project cannot be played yet: ${problems.join('; ')}`);
    const scenario = projectScenario(project);
    const content = await loadContent(window, project);
    const scene = loadScene(scenario.scene, content.materials);
    const saved = loadSettings(window, 'apexis.game.settings');
    let created;
    try {
        created = await createRenderer(canvas, {
            backend: options.backend || saved.settings.video.backend, freshCanvas: () => canvas.cloneNode(false),
            scene, shadows: saved.settings.video.shadows, ...content,
        });
    } catch (error) {
        showFatal(document, { title: 'This game could not start', message: 'This game needs WebGL 2, which is not available in this browser or on this device.', detail: error.message });
        return;
    }
    if (created.canvas !== canvas) canvas.replaceWith(created.canvas);
    document.title = project.name;
    // the replay check runs on this thread: the project lives in this page only
    const jobs = new Jobs({ win: window, source: null, handlers: {
        checkReplay: ({ seed, commands, hashes }) => ({
            result: checkRun(simFor(scenario, arenaFor(scenario, scene), seed), unpackCommands(commands), hashes),
        }),
    } });
    const app = new App({
        win: window, doc: document, canvas: created.canvas, device: created.device, renderer: created.renderer,
        scenario, scene, scenarios: [scenario], saved, attempts: created.attempts, options, jobs,
        textures: content.textures, content: { materials: content.materials, models: content.models },
        onFatal: (error) => showFatal(document, { title: 'The game stopped', message: error.message, detail: error.stack }),
    });
    app.start();
    if (options.test) window.apexisTest = app;
}

boot().catch((error) => showFatal(document, { title: 'This game could not start', message: error.message, detail: error.stack }));
