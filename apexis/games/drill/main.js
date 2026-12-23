// Boot: load the settings and the last arena, create the renderer and start. A game that cannot
// start says why on screen.
//
// Optional address-bar flags for testing: #seed=123 fixes the drill's random seed, #test exposes
// the running app as window.apexisTest, #backend=webgpu or webgl2 picks a renderer and
// #arena=cover or night picks an arena.

import { createRenderer } from '../../src/render/renderer.js';
import { loadScene } from '../../src/framework/scene.js';
import { MATERIALS } from '../../src/render/materials.js';
import { showFatal } from '../../src/ui/diagnostics.js';
import { App, loadSettings, lastScenario } from './app.js';

function flags(hash) {
    const options = {};
    for (const part of hash.replace(/^#/, '').split('&')) {
        const [key, value] = part.split('=');
        if (key === 'seed' && /^\d{1,10}$/.test(value || '')) options.seed = Number(value) >>> 0;
        if (key === 'test') options.test = true;
        if (key === 'backend' && (value === 'webgl2' || value === 'webgpu')) options.backend = value;
        if (key === 'arena' && /^[a-z]+$/.test(value || '')) options.arena = value;
    }
    return options;
}

async function boot() {
    const canvas = document.getElementById('view');
    const options = flags(location.hash);
    const saved = loadSettings(window);
    const { store: scenarioStore, scenario } = lastScenario(window, options.arena);
    const scene = loadScene(scenario.scene, MATERIALS);
    let created;
    try {
        created = await createRenderer(canvas, {
            backend: options.backend || saved.settings.video.backend, freshCanvas: () => canvas.cloneNode(false),
            scene, shadows: saved.settings.video.shadows,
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
        scenario, scene, scenarioStore, saved, attempts: created.attempts, options,
        onFatal: (error) => showFatal(document, { title: 'The drill stopped', message: error.message, detail: error.stack }),
    });
    app.start();
    if (options.test) window.apexisTest = app;
}

boot().catch((error) => showFatal(document, { message: error.message, detail: error.stack }));
