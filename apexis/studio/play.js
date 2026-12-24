// Play mode: the game shell running a deep copy of the project on a canvas of its own, so that
// nothing done while playing reaches the editor. Stopping tears all of it down.

import { App, loadSettings } from '../games/drill/app.js';
import { projectScenario } from '../games/player/scenario.js';
import { createRenderer } from '../src/render/renderer.js';
import { loadScene } from '../src/framework/scene.js';
import { loadContent } from '../src/platform/content.js';
import { Jobs } from '../src/platform/jobs.js';
import { checkRun, unpackCommands } from '../src/core/replay.js';
import { CollisionWorld } from '../src/physics/world.js';

export async function startPlay(studio) {
    const { win, doc } = studio;
    const project = structuredClone(studio.project);
    const scenario = projectScenario(project, { bestKey: `apexis.studio.best.${project.id}` });
    const content = await loadContent(win, project, studio.base);
    const scene = loadScene(scenario.scene, content.materials);
    const root = doc.getElementById('play');
    const hud = doc.getElementById('hud'), menu = doc.getElementById('menu');
    const canvas = doc.createElement('canvas');
    canvas.id = 'view';
    canvas.tabIndex = -1;
    canvas.setAttribute('aria-label', 'Game view');
    root.prepend(canvas);
    root.hidden = false;
    const saved = loadSettings(win, 'apexis.studio.settings');
    let created;
    try {
        created = await createRenderer(canvas, {
            backend: saved.settings.video.backend, freshCanvas: () => canvas.cloneNode(false),
            scene, shadows: saved.settings.video.shadows, ...content,
        });
    } catch (error) {
        canvas.remove();
        root.hidden = true;
        throw error;
    }
    if (created.canvas !== canvas) canvas.replaceWith(created.canvas);
    const world = new CollisionWorld(scene.colliders);
    const jobs = new Jobs({ win, source: null, handlers: {
        checkReplay: ({ seed, commands, hashes }) => ({
            result: checkRun(new scenario.Sim({ scene, world, config: scenario.config, seed }), unpackCommands(commands), hashes),
        }),
    } });
    const app = new App({
        win, doc, canvas: created.canvas, device: created.device, renderer: created.renderer,
        scenario, scene, scenarios: [scenario], saved, attempts: created.attempts, options: {}, jobs,
        textures: content.textures, content: { materials: content.materials, models: content.models },
        // back to the editor, once the game's own frame has finished failing
        onFatal: (error) => {
            studio.log('error', `The game stopped: ${error.message}`);
            win.setTimeout(() => studio.stopPlay(), 0);
        },
    });
    app.start();
    app.startDrill({ fromClick: true });

    const bar = doc.getElementById('play-bar');
    const pauseButton = bar.querySelector('[data-play="pause"]');
    const label = () => { pauseButton.textContent = app.state === 'playing' ? 'Pause (F9)' : 'Resume (F9)'; };
    const scope = new AbortController(); // the bar's listeners, gone when play stops
    const controller = {
        app,
        togglePause() {
            if (app.state === 'playing') app.pause('from the Studio');
            else if (app.state === 'paused') app.resume(true);
            label();
        },
        /** One tick, pausing first. */
        step() {
            if (app.state === 'playing') app.pause('stepping');
            app.stepOnce();
            label();
        },
        stop() {
            scope.abort();
            win.clearInterval(refresh);
            app.menu.close();
            app.keyboard.exitLock();
            app.destroy();
            app.canvas.remove();
            hud.textContent = '';
            hud.hidden = true;
            menu.textContent = '';
            menu.hidden = true;
            root.hidden = true;
        },
    };
    const refresh = win.setInterval(label, 250);
    label();
    const actions = { pause: () => controller.togglePause(), step: () => controller.step(), stop: () => studio.stopPlay() };
    for (const button of bar.querySelectorAll('[data-play]')) {
        // without this a clicked button keeps the focus, and Space or Enter would press it again
        button.addEventListener('click', () => { button.blur(); actions[button.dataset.play](); }, { signal: scope.signal });
    }
    return controller;
}
