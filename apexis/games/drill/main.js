// Boot: create the renderer, load the arena and start the drill. A game that cannot start says
// why on screen.
//
// Optional address-bar flags for testing: #seed=123 fixes the drill's random seed, and #test
// exposes the running app as window.apexisTest.

import { createDevice } from '../../src/render/device.js';
import { loadScene } from '../../src/framework/scene.js';
import { MATERIALS } from '../../src/render/materials.js';
import { showFatal } from '../../src/ui/diagnostics.js';
import { TRAINING_COURT } from './arena.js';
import { DRILL_CONFIG } from './config.js';
import { App } from './app.js';

function flags(hash) {
    const options = {};
    for (const part of hash.replace(/^#/, '').split('&')) {
        const [key, value] = part.split('=');
        if (key === 'seed' && /^\d{1,10}$/.test(value || '')) options.seed = Number(value) >>> 0;
        if (key === 'test') options.test = true;
    }
    return options;
}

async function boot() {
    const canvas = document.getElementById('view');
    let device;
    try {
        ({ device } = await createDevice(canvas));
    } catch (error) {
        showFatal(document, {
            message: 'This drill needs WebGL 2, which is not available in this browser or on this device.',
            detail: error.message,
        });
        return;
    }
    const scene = loadScene(TRAINING_COURT, MATERIALS);
    const options = flags(location.hash);
    const app = new App({
        win: window, doc: document, canvas, device, scene, config: DRILL_CONFIG, options,
        onFatal: (error) => showFatal(document, { title: 'The drill stopped', message: error.message, detail: error.stack }),
    });
    app.start();
    if (options.test) window.apexisTest = app;
}

boot().catch((error) => showFatal(document, { message: error.message, detail: error.stack }));
