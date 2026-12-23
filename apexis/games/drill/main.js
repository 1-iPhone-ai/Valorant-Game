// Boot: load the settings and the last arena, create the renderer and start. A game that cannot
// start says why on screen.
//
// Optional address-bar flags for testing: #seed=123 fixes the drill's random seed, #test exposes
// the running app as window.apexisTest, #backend=webgpu or webgl2 picks a renderer,
// #arena=cover or night picks an arena and #workers=off keeps all work on this thread.
//
// The background workers run this same script: without a page, it only answers their jobs.

import { createRenderer } from '../../src/render/renderer.js';
import { TEXTURE_SIZE, joinTextureLayers } from '../../src/render/textures.js';
import { loadScene } from '../../src/framework/scene.js';
import { MATERIALS } from '../../src/render/materials.js';
import { showFatal } from '../../src/ui/diagnostics.js';
import { Jobs, serveJobs } from '../../src/platform/jobs.js';
import { App, loadSettings, lastScenario } from './app.js';
import { JOBS } from './jobs.js';

const inPage = typeof document !== 'undefined';
// only available while this script first runs
const SOURCE = inPage && document.currentScript ? document.currentScript.textContent : null;

function flags(hash) {
    const options = {};
    for (const part of hash.replace(/^#/, '').split('&')) {
        const [key, value] = part.split('=');
        if (key === 'seed' && /^\d{1,10}$/.test(value || '')) options.seed = Number(value) >>> 0;
        if (key === 'test') options.test = true;
        if (key === 'backend' && (value === 'webgl2' || value === 'webgpu')) options.backend = value;
        if (key === 'arena' && /^[a-z]+$/.test(value || '')) options.arena = value;
        if (key === 'workers' && value === 'off') options.workers = false;
    }
    return options;
}

/** The procedural textures, built in workers where possible. */
async function buildTextures(jobs) {
    const started = performance.now();
    const where = new Set();
    const textures = await joinTextureLayers(async (name) => {
        const done = await jobs.run('textureLayer', { size: TEXTURE_SIZE, name });
        where.add(done.where);
        return done.result;
    });
    jobs.release();
    textures.timing = { ms: performance.now() - started, where: [...where].join('+') };
    return textures;
}

async function boot() {
    const canvas = document.getElementById('view');
    const options = flags(location.hash);
    const jobs = new Jobs({ win: window, source: options.workers === false ? null : SOURCE, handlers: JOBS });
    const texturesReady = buildTextures(jobs);
    const saved = loadSettings(window);
    const { store: scenarioStore, scenario } = lastScenario(window, options.arena);
    const scene = loadScene(scenario.scene, MATERIALS);
    let created, textures;
    try {
        textures = await texturesReady;
        created = await createRenderer(canvas, {
            backend: options.backend || saved.settings.video.backend, freshCanvas: () => canvas.cloneNode(false),
            scene, shadows: saved.settings.video.shadows, textures,
        });
    } catch (error) {
        showFatal(document, {
            message: 'This drill needs WebGL 2, which is not available in this browser or on this device.',
            detail: error.message,
        });
        return;
    }
    if (created.canvas !== canvas) canvas.replaceWith(created.canvas);
    const app = new App({
        win: window, doc: document, canvas: created.canvas, device: created.device, renderer: created.renderer,
        scenario, scene, scenarioStore, saved, attempts: created.attempts, options, jobs, textures,
        onFatal: (error) => showFatal(document, { title: 'The drill stopped', message: error.message, detail: error.stack }),
    });
    app.start();
    if (options.test) window.apexisTest = app;
}

if (inPage) boot().catch((error) => showFatal(document, { message: error.message, detail: error.stack }));
else serveJobs(self, JOBS);
