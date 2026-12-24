// The drill host: owns the frame loop, input devices, the simulation and the screens. The loop
// advances the simulation at a fixed rate from timestamped input and draws an interpolated view.

import { FixedClock, FrameLimiter } from '../../src/core/clock.js';
import { InputPipeline } from '../../src/core/input.js';
import { Recorder, verifyReplay, packCommands, replayReport } from '../../src/core/replay.js';
import { Scope } from '../../src/core/ownership.js';
import { directionFromAngles, anglesFromDirection, lerpAngle, lerp, vec3 } from '../../src/core/math.js';
import { KeyboardMouse } from '../../src/platform/keyboard-mouse.js';
import { Gamepads, padFamily, buttonName } from '../../src/platform/gamepad.js';
import { AudioEngine } from '../../src/platform/audio.js';
import { watchLifecycle } from '../../src/platform/lifecycle.js';
import { JsonStore, browserStorage } from '../../src/platform/storage.js';
import { sanitizeSettings, defaultSettings, bindingMaps, rebind } from '../../src/framework/settings.js';
import { AimAssist } from '../../src/framework/aim-assist.js';
import { Menu } from '../../src/ui/menu.js';
import { createRenderer } from '../../src/render/renderer.js';
import { FrameLog } from '../../src/core/profiler.js';
import { Calibration, tourCommand, profileById, profileOf, LADDER } from '../../src/framework/calibration.js';
import { downloadText } from '../../src/platform/download.js';
import { preferred } from '../../src/render/device.js';
import { Effects } from '../../src/render/effects.js';
import { LineList } from '../../src/render/lines.js';
import { Hud } from './hud.js';
import { Presentation, verticalFov, drumParts } from './presentation.js';
import { drawShot } from './inspector.js';
import * as screens from './screens.js';
import { SCENARIOS, arenaFor, simFor } from './scenarios.js';

const FINISH_DELAY = 1.8; // seconds of aftermath before the results
const RESULTS_GUARD_MS = 800; // a jump or shot still being pressed as the drill ends does nothing
const ZONE_COLORS = { head: [1, 0.85, 0.2], body: [0.3, 1, 0.55], limb: [0.3, 0.8, 1] };
const RENDERER_NAMES = { webgl2: 'WebGL 2', webgpu: 'WebGPU' };

const describeUnit = (u) => ({
    phase: u.phase, health: u.health, alive: u.alive, x: u.body.x, y: u.body.y, z: u.body.z,
    awareness: u.awareness ? u.awareness.level : null,
});

/** The player's storage, settings and any problem found reading them. */
export function loadSettings(win, key = 'apexis.drill.settings') {
    const { storage, persistent } = browserStorage(win);
    const store = new JsonStore(key, { storage, persistent });
    const loaded = store.load();
    const { settings, problems } = sanitizeSettings(loaded.value);
    if (problems.length && loaded.raw) store.backup(loaded.raw);
    return { storage, persistent, store, settings, problems: [loaded.problem, ...problems].filter(Boolean) };
}

/** The arena last played, or the one asked for. */
export function lastScenario(win, asked) {
    const { storage, persistent } = browserStorage(win);
    const store = new JsonStore('apexis.drill.scenario', { storage, persistent });
    const saved = store.load().value;
    const id = asked || (saved && saved.version === 1 && saved.id);
    return { store, scenario: SCENARIOS.find((s) => s.id === id) || SCENARIOS[0] };
}

export class App {
    /**
     * `renderer` draws on `canvas` through `device` (see createRenderer). `scenario` is one of
     * `scenarios` and `scene` its loaded scene. `content` ({materials, models}) is what a
     * renderer needs besides, for scenes with their own.
     */
    constructor({ win, doc, canvas, device, renderer, scenario, scene, scenarios = SCENARIOS, content = {}, scenarioStore, saved = loadSettings(win), attempts = [], options = {}, jobs, textures, onFatal = () => {} }) {
        Object.assign(this, { win, doc, canvas, device, renderer, scenario, scene, scenarios, content, config: scenario.config, scenarioStore, options, jobs, textures, onFatal });
        this.scope = new Scope('drill');
        const arena = arenaFor(scenario, scene);
        this.world = arena.world;
        this.nav = arena.nav;
        this.checking = null; // the recording a background job is checking

        const { storage, persistent, store, settings, problems } = saved;
        this.storage = { storage, persistent };
        this.settingsStore = store;
        this.bestStore = new JsonStore(scenario.bestKey, this.storage);
        this.settings = settings;
        this.settingsProblems = problems;
        this.maps = bindingMaps(settings);
        this.rendererNote = '';
        this.switching = false;
        this.effects = new Effects(7);
        this.audio = new AudioEngine(win, { volume: settings.audio.volume });
        this.hudRoot = doc.getElementById('hud');
        this.hud = new Hud(doc, this.hudRoot);
        this.input = new InputPipeline(settings.look);
        this.clock = new FixedClock({ hz: this.config.hz });
        this.assist = new AimAssist();
        this.lines = new LineList();
        this.toggled = new Set();
        this.deviceKind = 'keyboard';
        this.state = 'title';
        this.sim = null;
        this.recorder = null;
        this.replay = null;
        this.replayStatus = '';
        this.capturing = null;
        this.captureMessage = '';
        this.inspectorView = true;
        this.inspectIndex = 0;
        this.showPerf = false;
        this.showHitboxes = false;
        this.profileLog = new FrameLog();
        this.cost = { input: 0, sim: 0, draw: 0, ticks: 0 }; // this thread's work since the last drawn frame
        this.lastDrawAt = null;
        this.drawDt = 0;
        this.limiter = new FrameLimiter();
        this.gpuSeen = 0;
        this.droppedSeen = 0;
        this.perfNext = 0;
        this.calibration = null;
        this.calibrationVideo = null; // drawn with while calibrating; never saved
        this.calibrationTimes = {}; // shortened by tests
        this.lastCalibration = null;
        this.targetFps = 60;
        this.exportNote = '';
        this.restarts = 0;
        this.lastFrame = win.performance.now();
        this.frameHandle = null;
        this.frames = 0;

        // keyboard before the menu, so a pause key is consumed before the menu sees it
        this.keyboard = new KeyboardMouse({
            canvas, doc, win, scope: this.scope, getKeys: () => this.maps.keys,
            handlers: {
                emit: (e) => this.emit(e),
                onPause: () => this.pause(),
                onInspect: () => { this.pause(); this.showInspector('pause'); },
                isPlaying: () => this.state === 'playing',
                onActivity: () => this.setDeviceKind('keyboard'),
                onLockChange: (locked) => { if (!locked && this.state === 'playing') this.pause('the mouse was released'); },
                onLockError: () => { if (this.deviceKind === 'keyboard') this.hud.showToast('Click the view to capture the mouse'); },
                onCapture: (code, event) => this.capture('keys', code, event),
            },
        });
        this.gamepads = new Gamepads({
            win, scope: this.scope, getButtons: () => this.maps.buttons, getPadSettings: () => this.settings.pad,
            handlers: {
                emit: (e) => this.emit(e),
                isPlaying: () => this.state === 'playing',
                onAction: (action) => {
                    this.pause();
                    if (action === 'inspect') this.showInspector('pause');
                },
                onMenu: (nav) => this.menuNav(nav),
                onScroll: (pixels) => this.menu.scroll(pixels),
                onActivity: (kind, id) => {
                    if (kind === 'gamepad') this.setDeviceKind('gamepad');
                    else this.hud.showToast(`Controller connected: ${id.slice(0, 48)}`);
                    if (this.menu && this.menu.isOpen) this.menu.refresh();
                },
                onDisconnect: () => {
                    this.setDeviceKind('keyboard');
                    if (this.state === 'playing') this.pause('the controller disconnected');
                    this.hud.showToast('Controller disconnected');
                    if (this.menu.isOpen) this.menu.refresh();
                },
                onCapture: (index) => this.capture('pad', index),
            },
        });
        this.menu = new Menu({ doc, win, root: doc.getElementById('menu'), scope: this.scope, sound: () => this.audio.play('ui') });
        this.presentation = new Presentation({
            renderer: this.renderer, audio: this.audio, effects: this.effects, hud: this.hud,
            world: this.world, config: this.config, scenario, gamepads: this.gamepads,
        });

        watchLifecycle({ doc, win, scope: this.scope, onInterrupt: (reason) => this.interrupt(reason), onReturn: () => {} });
        this.attachDevice(device);
        this.announceRenderer('', attempts);
        this.scope.listen(win, 'keydown', (e) => this.debugKey(e));
        // closing or reloading mid-drill asks first: saved bindings may still make Ctrl+W easy to hit
        this.scope.listen(win, 'beforeunload', (e) => {
            if (!this.sim || this.sim.phase !== 'playing') return;
            e.preventDefault();
            e.returnValue = '';
        });
        // browsers start audio only from a user gesture
        for (const type of ['pointerdown', 'keydown']) this.scope.listen(win, type, () => this.audio.unlock(), { capture: true });
    }

    start() {
        this.menu.open(screens.titleScreen(this));
        this.setState('title');
        const loop = () => {
            this.frameHandle = this.win.requestAnimationFrame(loop);
            try {
                this.frame();
            } catch (error) {
                // stop, and say why, instead of repeating the same failure every frame
                this.win.cancelAnimationFrame(this.frameHandle);
                this.frameHandle = null;
                this.onFatal(error);
            }
        };
        this.frameHandle = this.win.requestAnimationFrame(loop);
    }

    attachDevice(device) {
        const current = (f) => (value) => { if (device === this.device && !this.destroyed) f(value); };
        device.onLost(current(() => { this.interrupt('the graphics device was lost'); this.menu.refresh(); }));
        device.onRestored(current(() => { this.hud.showToast('Graphics restored'); this.menu.refresh(); }));
        device.onFailed(current((error) => this.recoverRenderer(error)));
    }

    /** A lost device that cannot be restored: carry on with WebGL 2. */
    async recoverRenderer(error) {
        if (this.switching) return;
        this.switching = true;
        try { await this.switchRenderer('webgl2', `WebGPU stopped working (${error.message})`); }
        finally { this.switching = false; this.menu.refresh(); }
    }

    /** Moves to the backend chosen in the settings. The choice may change while a switch runs. */
    async followBackendSetting() {
        if (this.switching) return;
        this.switching = true;
        try {
            let tried;
            while (tried !== this.settings.video.backend) {
                tried = this.settings.video.backend;
                if (preferred(tried) !== this.device.kind) await this.switchRenderer(preferred(tried));
            }
        } finally { this.switching = false; this.menu.refresh(); }
    }

    /** Builds the renderer on `backend` with a new canvas, then swaps both in. */
    async switchRenderer(backend, why = '') {
        if (this.state === 'playing') this.pause(why || 'the renderer is changing');
        this.menu.refresh();
        try {
            const next = await createRenderer(this.canvas.cloneNode(false), {
                backend, freshCanvas: () => this.canvas.cloneNode(false), scene: this.scene, shadows: this.settings.video.shadows,
                textures: this.textures, ...this.content,
            });
            const old = this.device;
            this.canvas.replaceWith(next.canvas);
            this.canvas = next.canvas;
            this.device = next.device;
            this.renderer = next.renderer;
            this.renderer.shadows = this.settings.video.shadows; // it may have changed while this was built
            this.presentation.renderer = next.renderer;
            this.keyboard.setCanvas(next.canvas);
            this.attachDevice(next.device);
            old.destroy();
            this.resize();
            this.announceRenderer(why, next.attempts);
        } catch (error) {
            this.rendererNote = `The renderer could not be changed (${error.message})`;
            this.hud.showToast(this.rendererNote);
            // nothing is left that can draw: say so, rather than wait for ever
            if (this.device.failure) this.onFatal(new Error(`The graphics stopped working and could not be restarted (${error.message}). Reload the page to carry on.`));
        }
        this.menu.refresh();
    }

    /** What is drawing now, and why when that is not what was asked for. */
    rendererLine() {
        if (this.switching) return 'Changing renderer…';
        return [`Drawing with ${RENDERER_NAMES[this.device.kind]}`, this.rendererNote].filter(Boolean).join(' · ');
    }

    /** Says why, when the renderer is not the one asked for or changed by itself. */
    announceRenderer(why, attempts) {
        const failed = attempts.map((a) => `${RENDERER_NAMES[a.backend] || a.backend} is unavailable: ${a.error}`);
        const notes = [why, ...failed].filter(Boolean);
        this.rendererNote = notes.join(' · ');
        if (notes.length) this.hud.showToast(`${this.rendererNote} · using ${RENDERER_NAMES[this.device.kind]}`);
    }

    destroy() {
        this.destroyed = true;
        this.win.cancelAnimationFrame(this.frameHandle);
        this.scope.dispose();
        this.audio.destroy();
        this.device.destroy();
        this.hud.toast.remove(); // it lives outside the HUD
    }

    now() { return this.win.performance.now(); }

    // ------------------------------------------------------------ input

    emit(event) {
        if (this.state !== 'playing') return;
        const toggles = this.settings.game;
        if ((event.action === 'ads' && toggles.toggleAds) || (event.action === 'crouch' && toggles.toggleCrouch)) {
            if (event.type !== 'down') return;
            const on = !this.toggled.has(event.action);
            if (on) this.toggled.add(event.action);
            else this.toggled.delete(event.action);
            this.input.push({ ...event, type: on ? 'down' : 'up', source: 'toggle' });
            return;
        }
        this.input.push(event);
    }

    /** Forgets everything held, so nothing carries across a pause, restart or focus change. */
    releaseInput() {
        this.input.clear();
        this.toggled.clear();
        this.keyboard.reset();
        this.gamepads.rearm();
    }

    setDeviceKind(kind) {
        if (this.deviceKind === kind) return;
        this.deviceKind = kind;
        if (this.menu && this.menu.isOpen) this.menu.refresh();
    }

    padFamily() {
        return this.gamepads.active ? this.gamepads.active.family : 'playstation';
    }

    menuNav(nav) {
        // moving through the menu while a binding waits (stick, or the other device) leaves it
        this.cancelCapture();
        if (nav === 'activate') this.menu.activate();
        else if (nav === 'back') this.menu.back();
        else if (nav === 'resume') { if (this.state === 'paused') this.resume(false); }
        else this.menu.navigate(nav);
    }

    // ------------------------------------------------------------ drill flow

    createSim(seed) {
        return simFor(this.scenario, this, seed);
    }

    /** Changes the arena, from the title screen only: a drill never changes under its player. */
    selectScenario(id) {
        const scenario = this.scenarios.find((s) => s.id === id);
        if (!scenario || scenario === this.scenario || this.state !== 'title' || this.switching) return;
        const { scene, world, nav } = arenaFor(scenario);
        Object.assign(this, { scenario, scene, world, nav, config: scenario.config });
        this.sim = null;
        this.recorder = null;
        this.replay = null;
        this.best = undefined;
        this.bestStore = new JsonStore(scenario.bestKey, this.storage);
        this.clock = new FixedClock({ hz: this.config.hz });
        this.renderer.setScene(scene);
        this.presentation.use({ scenario, world: this.world, config: this.config });
        if (this.scenarioStore) this.scenarioStore.save({ version: 1, id });
        this.menu.open(screens.titleScreen(this));
    }

    nextSeed() {
        if (this.options.seed !== undefined) return this.options.seed >>> 0;
        const word = new Uint32Array(1);
        this.win.crypto.getRandomValues(word);
        return word[0];
    }

    setState(state) {
        this.state = state;
        this.hudRoot.hidden = state === 'title' || state === 'inspector' || state === 'results';
    }

    startDrill({ fromClick = false, seed } = {}) {
        if (this.device.lost || this.switching) return this.waitForDevice();
        if (this.sim) this.restarts++;
        const drillSeed = seed ?? this.nextSeed();
        this.sim = this.createSim(drillSeed);
        this.recorder = new Recorder({
            seed: drillSeed, hz: this.config.hz, scene: this.scene.name, config: this.config.version,
            build: this.win.APEXIS_BUILD ? this.win.APEXIS_BUILD.sourceHash : 'dev',
        });
        this.menu.close();
        this.releaseInput();
        this.input.setView(this.sim.spawnYaw, 0);
        this.clock.reset();
        this.assist.reset();
        this.input.assist = null;
        this.presentation.reset(this.sim);
        this.finishTimer = 0;
        this.replayStatus = '';
        this.replay = null;
        this.setState('playing');
        this.audio.unlock();
        this.captureMouse(fromClick);
        this.hud.showBanner(this.scenario.start, 1.4);
    }

    pause(reason = '') {
        if (this.state !== 'playing') return;
        this.setState('paused');
        this.clock.pause();
        this.releaseInput();
        this.keyboard.exitLock();
        this.menu.open(screens.pauseScreen(this, reason));
    }

    resume(fromClick) {
        if (this.state !== 'paused') return;
        if (this.device.lost || this.switching) return this.waitForDevice();
        this.capturing = null;
        this.captureMessage = '';
        this.menu.close();
        this.releaseInput();
        this.setState('playing');
        this.clock.resume(this.now());
        this.audio.resume();
        this.captureMouse(fromClick);
    }

    /** One simulation tick while paused, with nothing pressed (Studio's step button). */
    stepOnce() {
        if (this.state !== 'paused' || !this.sim || this.sim.phase !== 'playing' || this.device.lost) return false;
        this.clock.tick++;
        const command = this.input.command(this.clock.tick, this.now());
        this.sim.step(command);
        this.recorder.record(command, this.sim);
        this.presentation.afterTick(this.sim);
        return true;
    }

    waitForDevice() {
        this.hud.showToast('Waiting for the graphics device');
        this.menu.refresh();
    }

    captureMouse(fromClick) {
        // a controller player needs no mouse, and the browser would refuse a pad press anyway
        if (this.deviceKind === 'keyboard') this.keyboard.requestLock(fromClick);
        this.canvas.focus({ preventScroll: true });
    }

    interrupt(reason) {
        this.lastDrawAt = null; // the gap ahead is not a frame time
        if (this.state === 'playing') this.pause(reason);
        else if (this.state === 'calibrating') this.cancelCalibration(`Calibration stopped: ${reason}.`);
        else this.releaseInput();
    }

    quit() {
        this.sim = null;
        this.replay = null;
        this.presentation.reset(null);
        this.keyboard.exitLock();
        this.releaseInput();
        this.setState('title');
        this.menu.open(screens.titleScreen(this));
    }

    saveBest() {
        const sim = this.sim;
        const stored = this.bestStore.load().value;
        let best = stored && stored.version === 1 && Number.isFinite(stored.score) ? stored.score : null;
        if (best === null || sim.score > best) {
            best = sim.score;
            this.bestStore.save({ version: 1, score: best });
        }
        this.best = best;
    }

    showResults() {
        this.releaseInput();
        this.keyboard.exitLock();
        this.setState('results');
        this.menu.open(screens.resultsScreen(this, this.sim, { best: this.best, guardMs: RESULTS_GUARD_MS }));
    }

    returnFrom(target) {
        this.capturing = null;
        this.captureMessage = '';
        if (target === 'title') {
            this.setState('title');
            this.menu.open(screens.titleScreen(this));
        } else if (target === 'results') {
            this.setState('results');
            this.menu.open(screens.resultsScreen(this, this.sim, { best: this.best }));
        } else {
            this.setState('paused');
            this.menu.open(screens.pauseScreen(this, ''));
        }
    }

    // ------------------------------------------------------------ settings

    showSettings(from) { this.menu.open(screens.settingsScreen(this, from)); }
    showControls(from) { this.menu.open(screens.controlsScreen(this, from)); }

    changeSetting(group, key, value) {
        this.settings[group][key] = value;
        this.applySettings();
        this.settingsStore.save(this.settings);
        if (group === 'video' && key === 'backend') this.followBackendSetting();
    }

    applySettings() {
        Object.assign(this.input.look, this.settings.look);
        this.audio.setVolume(this.settings.audio.volume);
        this.renderer.shadows = this.video().shadows;
        this.maps = bindingMaps(this.settings);
        if (!this.settings.game.toggleAds) this.toggled.delete('ads');
        if (!this.settings.game.toggleCrouch) this.toggled.delete('crouch');
    }

    resetSettings() {
        // in place: an open settings screen reads these same objects
        for (const [group, values] of Object.entries(defaultSettings())) {
            if (typeof values === 'object') Object.assign(this.settings[group], values);
        }
        this.applySettings();
        this.settingsStore.save(this.settings);
        this.followBackendSetting();
        this.capturing = null;
        this.captureMessage = 'Defaults restored.';
        this.menu.open(this.menu.screen);
    }

    startCapture(device, action) {
        // the row being bound: a left click anywhere else leaves instead of binding
        const row = this.menu.focusable[this.menu.index]?.button;
        this.capturing = { device, action, row };
        this.gamepads.nav.direction = null; // a held direction must not repeat and cancel this
        this.captureMessage = device === 'keys'
            ? 'Press a key or mouse button (click the row again for Left mouse). Esc cancels.'
            : 'Press a controller button (Options cancels, except when rebinding Pause).';
        this.menu.refresh();
        row?.scrollIntoView({ block: 'nearest' }); // the message must not cover it
    }

    cancelCapture() {
        if (!this.capturing) return;
        this.capturing = null;
        this.captureMessage = 'Unchanged.';
        this.menu.refresh();
    }

    /** Returns true when the input was consumed by a pending rebinding. */
    capture(device, input, event) {
        const pending = this.capturing;
        if (!pending) return false;
        // the left button binds only on the row itself; anywhere else it is clicking away
        const clickedAway = event && event.type === 'mousedown' && event.button === 0 && !pending.row?.contains(event.target);
        // so is a key or click while a controller button is awaited
        const otherDevice = pending.device === 'pad' && device === 'keys' && input !== 'Escape';
        if (clickedAway || otherDevice) { this.cancelCapture(); return false; }
        // Options cancels too, except while the Pause button is what is being bound
        const cancel = input === 'Escape'
            || (device === 'pad' && input === 9 && !(pending.device === 'pad' && pending.action === 'pause'));
        if (!cancel && pending.device !== device) return false;
        if (cancel) this.captureMessage = 'Unchanged.';
        else {
            const table = device === 'keys' ? this.settings.keyBindings : this.settings.padBindings;
            const before = structuredClone(table);
            if (!rebind(table, pending.action, input)) this.captureMessage = 'That input opens the menu. Rebind Pause first.';
            else {
                this.captureMessage = ['Saved.', ...screens.movedBindings(device, before, table, pending.action, this.padFamily())].join(' ');
                this.maps = bindingMaps(this.settings);
                this.settingsStore.save(this.settings);
            }
        }
        this.capturing = null;
        this.menu.refresh();
        return true;
    }

    // ------------------------------------------------------------ shot inspector and replay

    hasShots() { return !!this.sim && this.sim.shotLog.length > 0; }
    inspected() { return this.sim.shotLog[this.inspectIndex]; }

    showInspector(from) {
        if (!this.hasShots()) return;
        this.inspectIndex = this.sim.shotLog.length - 1;
        this.setState('inspector');
        this.menu.open(screens.inspectorScreen(this, from));
    }

    stepInspector(step) {
        this.inspectIndex = Math.min(this.sim.shotLog.length - 1, Math.max(0, this.inspectIndex + step));
        this.menu.refresh();
    }

    /** A camera beside the shooter's eye, looking along the shot, kept in front of walls. */
    inspectorCamera(record) {
        if (!record || !record.origin) return null;
        const o = record.origin, d = record.dir;
        const length = Math.hypot(d.x, d.z) || 1;
        const rx = -d.z / length, rz = d.x / length;
        const beside = (side) => vec3(o.x - d.x * 1.4 + rx * 0.9 * side, o.y - d.y * 1.4 + 0.45, o.z - d.z * 1.4 + rz * 0.9 * side);
        /** The wall between the eye and a camera position (with some room to spare), or null. */
        const blocked = (p) => {
            const to = vec3(p.x - o.x, p.y - o.y, p.z - o.z);
            const far = Math.hypot(to.x, to.y, to.z);
            const hit = this.world.raycast(o, vec3(to.x / far, to.y / far, to.z / far), far + 0.2);
            return hit && { t: hit.t, far, to };
        };
        let position = beside(1);
        const right = blocked(position);
        if (right) {
            // the other side if it is open, else as far back as the wall allows
            const left = beside(-1);
            const k = Math.max(0, right.t - 0.2) / right.far;
            position = blocked(left) ? vec3(o.x + right.to.x * k, o.y + right.to.y * k, o.z + right.to.z * k) : left;
        }
        const reach = Math.min(12, Math.hypot(record.point.x - o.x, record.point.y - o.y, record.point.z - o.z));
        const look = anglesFromDirection(vec3(o.x + d.x * reach - position.x, o.y + d.y * reach - position.y, o.z + d.z * reach - position.z));
        return { ...position, yaw: look.yaw, pitch: look.pitch, fovY: verticalFov(75), near: 0.05, far: 200 };
    }

    /** Turns the inspector view so the shot sits in the middle of the space beside the panel. */
    panelOffset(fovY) {
        const panel = this.menu.root.querySelector('.panel');
        const width = this.win.innerWidth;
        if (!panel || !width) return 0;
        const centre = Math.min(0, panel.getBoundingClientRect().left / width - 1); // in clip space
        return Math.atan(centre * Math.tan(fovY / 2) * (this.renderer.width / this.renderer.height));
    }

    startReplay() {
        if (!this.recorder || !this.recorder.length) return;
        if (this.device.lost || this.switching) return this.waitForDevice();
        const clock = new FixedClock({ hz: this.config.hz });
        this.replay = { sim: this.createSim(this.recorder.header.seed), index: 0, clock, previous: null, done: 0 };
        this.presentation.reset(this.replay.sim);
        this.menu.open(screens.replayScreen(this));
        this.setState('replay');
    }

    replayProgress() {
        const r = this.replay;
        return r ? `Tick ${r.index} of ${this.recorder.length}` : '';
    }

    stopReplay() {
        this.replay = null;
        this.presentation.reset(this.sim);
        this.releaseInput(); // a stick still held must not run through the results
        this.returnFrom('results');
    }

    /** Replays the last round on this thread and reports whether it went the same way. */
    verifyReplayNow() {
        const started = this.now();
        const result = verifyReplay(this.recorder.toJSON(), (header) => this.createSim(header.seed));
        return this.reportReplay(result, this.now() - started, 'main');
    }

    /** The same in a background worker where possible, so that the screen stays responsive. */
    async checkReplay() {
        const recorder = this.recorder;
        if (!recorder || !recorder.length || this.checking === recorder) return null;
        this.checking = recorder;
        this.replayStatus = 'Checking the replay…';
        this.menu.refresh();
        const started = this.now();
        try {
            const { result, where } = await this.jobs.run('checkReplay', {
                scenario: this.scenario.id, seed: recorder.header.seed,
                commands: packCommands(recorder.commands), hashes: Uint32Array.from(recorder.hashes),
            });
            if (this.recorder !== recorder) return null; // a new round has started meanwhile
            return this.reportReplay(replayReport(recorder.toJSON(), result), this.now() - started, where);
        } catch (error) {
            if (this.recorder !== recorder) return null;
            return this.reportReplay({ ok: false, ticks: 0, error: error.message }, this.now() - started, 'main');
        } finally {
            if (this.checking === recorder) this.checking = null;
        }
    }

    reportReplay(result, took, where) {
        const ms = took.toFixed(0);
        const place = where === 'worker' ? ' in the background' : '';
        if (result.ok) this.replayStatus = `Replay verified: ${result.ticks} ticks identical (checked${place} in ${ms} ms).`;
        else if (result.error) this.replayStatus = `Replay could not be checked: ${result.error}`;
        else {
            const d = result.divergence;
            const fields = d.fields.slice(0, 4).map((f) => `${f.name}: ${f.expected} → ${f.actual}`).join('; ');
            this.replayStatus = `Replay first differs at tick ${d.tick}: ${fields}`;
        }
        this.lastVerification = { ...result, where, ms: took };
        this.menu.refresh();
        return this.lastVerification;
    }

    // ------------------------------------------------------------ frame

    frame() {
        const now = this.now();
        const elapsed = now - this.lastFrame;
        const dt = Math.min(0.1, Math.max(0, elapsed / 1000));
        this.lastFrame = now;
        this.frames++;
        this.gamepads.poll(now, this.clock.inputStamp(now));
        this.cost.input += this.now() - now;
        this.resize();
        this.hud.tick(dt);
        if (this.state === 'calibrating') { this.stepCalibration(now, elapsed); return; }
        if (this.state === 'playing') this.stepDrill(now, dt);
        else if (this.state === 'replay') this.stepReplay(now, dt);
        // with a frame rate limit only some display frames are drawn; input and ticks never wait
        this.drawDt += dt;
        if (!this.limiter.due(now, this.settings.video.maxFps)) return;
        this.timed('draw', () => this.draw(now, this.drawDt));
        this.drawDt = 0;
        this.record(now);
        this.perf(now);
    }

    /** Runs f, adding its time to this thread's work on `section`. */
    timed(section, f) {
        const started = this.now();
        const result = f();
        this.cost[section] += this.now() - started;
        return result;
    }

    /** One drawn frame for the performance log. */
    record(now) {
        const device = this.device;
        const fresh = device.gpuSerial !== this.gpuSeen;
        this.gpuSeen = device.gpuSerial;
        const interval = this.lastDrawAt === null ? 0 : now - this.lastDrawAt;
        this.lastDrawAt = now;
        const droppedMs = Math.max(0, this.clock.droppedMs - this.droppedSeen);
        this.droppedSeen = this.clock.droppedMs;
        const { drawCalls, triangles, uploadBytes } = device.lastFrame;
        const frame = {
            at: now, interval, input: this.cost.input, sim: this.cost.sim, draw: this.cost.draw, ticks: this.cost.ticks,
            droppedMs, gpu: fresh ? device.gpuMs : null, drawCalls, triangles: Math.round(triangles), uploadBytes, state: this.state,
        };
        this.profileLog.add(frame);
        this.cost = { input: 0, sim: 0, draw: 0, ticks: 0 };
        return frame;
    }

    /** The video settings being drawn with: a calibration's while one runs. */
    video() { return this.calibrationVideo || this.settings.video; }

    resize() {
        const ratio = Math.min(2, this.win.devicePixelRatio || 1) * this.video().renderScale;
        this.renderer.resize(this.canvas.clientWidth || this.win.innerWidth, this.canvas.clientHeight || this.win.innerHeight, ratio);
    }

    updateAssist() {
        const s = this.settings.aimAssist;
        const sim = this.sim;
        const units = sim.units.filter((u) => u.alive);
        if (!s.enabled || this.deviceKind !== 'gamepad' || !units.length || sim.phase !== 'playing') {
            this.input.assist = null;
            this.assist.reset();
            return;
        }
        const eye = sim.eye();
        const stick = this.input.stick;
        const targets = units.flatMap((unit) => {
            const part = (name) => unit.parts.find((p) => p.name === name);
            const chest = part('chest'), head = part('head'), i = sim.units.indexOf(unit);
            return [{ id: `chest${i}`, ...chest.c, radius: 0.3 }, { id: `head${i}`, ...head.c, radius: head.r }];
        });
        this.input.assist = this.assist.update({
            strength: s.strength, eye, yaw: this.input.yaw, pitch: this.input.pitch, targets,
            visible: (target) => this.world.lineOfSight(eye, target),
            steering: Math.hypot(stick.lx, stick.ly, stick.mx, stick.my) > 0.05,
        });
    }

    stepDrill(now, dt) {
        for (const tick of this.clock.advance(now)) {
            const command = this.timed('input', () => {
                this.updateAssist();
                return this.input.command(tick.tick, tick.endMs);
            });
            this.timed('sim', () => {
                this.sim.step(command);
                this.markProcessed(this.sim);
                this.recorder.record(command, this.sim);
            });
            this.timed('draw', () => this.presentation.afterTick(this.sim));
            this.cost.ticks++;
        }
        if (this.sim.phase !== 'playing') {
            // saved on the finishing tick, so pausing and restarting during the aftermath keeps it
            if (this.finishTimer === 0) this.saveBest();
            this.finishTimer += dt;
            if (this.finishTimer >= FINISH_DELAY) this.showResults();
        }
    }

    stepReplay(now, dt) {
        const r = this.replay;
        for (const tick of r.clock.advance(now)) {
            if (r.index >= this.recorder.commands.length) break;
            r.previous = this.recorder.commands[Math.max(0, r.index - 1)];
            this.timed('sim', () => r.sim.step(this.recorder.commands[r.index++]));
            this.timed('draw', () => this.presentation.afterTick(r.sim));
            this.cost.ticks++;
        }
        if (r.index >= this.recorder.commands.length) {
            r.done += dt;
            if (r.done > 1.5) this.stopReplay();
        } else this.menu.refresh();
    }

    replayView() {
        const r = this.replay;
        const current = this.recorder.commands[Math.max(0, r.index - 1)];
        const previous = r.previous || current;
        if (!current) return { yaw: r.sim.spawnYaw, pitch: 0 };
        const a = r.clock.alpha;
        return { yaw: lerpAngle(previous.yaw, current.yaw, a), pitch: lerp(previous.pitch, current.pitch, a) };
    }

    draw(now, dt) {
        const time = now / 1000;
        if (!this.sim) {
            // slow orbit over the empty court behind the title screen
            const angle = time * 0.06;
            const position = vec3(Math.sin(angle) * 15, 7.5, Math.cos(angle) * 17);
            const look = anglesFromDirection(vec3(-position.x, 1 - position.y, -position.z - 3));
            this.renderer.render({ camera: { ...position, yaw: look.yaw, pitch: look.pitch, fovY: verticalFov(85) }, time });
            return;
        }
        const state = this.state;
        const sim = state === 'replay' ? this.replay.sim : this.sim;
        const view = state === 'playing' ? this.input.peekView(now)
            : state === 'replay' ? this.replayView() : { yaw: this.input.yaw, pitch: this.input.pitch };
        this.lines.clear();
        let camera = null, shotParts = null;
        if (state === 'inspector') {
            const record = this.inspected();
            drawShot(this.lines, record);
            if (this.inspectorView) camera = this.inspectorCamera(record);
            if (camera) camera.yaw += this.panelOffset(camera.fovY);
            // everything as it stood when the shot was fired
            if (record.parts) shotParts = [...record.parts, ...record.others, ...record.props.flatMap((p) => drumParts(p))];
        } else if (this.showHitboxes) {
            for (const unit of sim.units) for (const part of unit.parts) if (part.zone) this.lines.part(part, ZONE_COLORS[part.zone]);
            const last = sim.shotLog[sim.shotLog.length - 1];
            if (last && last.origin && sim.time - last.time < 1.5) this.lines.line(last.origin, last.point, [1, 1, 1]);
        }
        const running = state === 'playing' || state === 'replay';
        this.presentation.frame(sim, {
            view,
            alpha: state === 'playing' ? this.clock.alpha : state === 'replay' ? this.replay.clock.alpha : 1,
            dt: running ? dt : 0,
            hudDt: dt,
            time,
            fov: verticalFov(this.settings.video.fov),
            prompt: this.prompt(),
            lines: this.lines,
            camera,
            shotParts,
            showViewmodel: state !== 'inspector',
        });
        this.markSubmitted(sim);
    }

    /** Application timing only: when each shot was simulated, and when its frame was submitted. */
    markProcessed(sim) {
        const last = sim.shotLog[sim.shotLog.length - 1];
        if (last && last.processedMs === undefined) last.processedMs = this.now();
    }

    markSubmitted(sim) {
        const log = sim.shotLog;
        const now = this.now();
        for (let i = log.length - 1; i >= 0 && log[i].submitMs === undefined; i--) log[i].submitMs = now;
    }

    prompt() {
        if (this.state !== 'playing') return '';
        if (this.deviceKind === 'keyboard' && !this.keyboard.locked && !this.keyboard.fallback) return 'Click to capture the mouse';
        const w = this.sim.weapon;
        const pad = this.deviceKind === 'gamepad';
        const input = (pad ? this.settings.padBindings : this.settings.keyBindings).reload[0];
        const reload = input === undefined ? '' : pad ? buttonName(input, this.padFamily()) : screens.keyName(input);
        if (!w.reload && w.ammo === 0) return reload ? `${reload} to reload` : 'Out of ammo · Reload is unbound';
        if (!w.reload && w.ammo <= 5) return reload ? `Low ammo · ${reload} to reload` : 'Low ammo';
        if (this.audio.available && !this.audio.running) return 'Click or press a key to turn sound on';
        return '';
    }

    statusText() {
        const pad = this.gamepads.active;
        const parts = [
            `Renderer: ${RENDERER_NAMES[this.device.kind]}`,
            ...(this.rendererNote ? [this.rendererNote] : []),
            ...(this.device.caps.software ? ['This WebGPU is software: choose WebGL 2 in Settings if it is slow'] : []),
            !this.win.navigator.getGamepads ? 'Controller: this browser has no gamepad support'
                : pad ? `Controller: ${pad.id.slice(0, 40)}${pad.mapping === 'standard' ? '' : ' (non-standard layout)'}` : 'Controller: press any button on it',
            ...(this.keyboard.fallback ? ['Mouse capture unavailable: the view follows the pointer'] : []),
            this.audio.running ? 'Sound: on' : this.audio.available ? 'Sound: starts after a click or key press' : `Sound: unavailable (${this.audio.error})`,
        ];
        if (this.switching) parts.push('Changing renderer…');
        if (this.device.lost) parts.push('Waiting for the graphics device');
        if (!this.settingsStore.persistent) parts.push('Settings cannot be saved in this browser');
        if (this.settingsProblems.length) parts.push(`Settings: ${this.settingsProblems.join('; ')}`);
        return parts.join(' · ');
    }

    hintText() {
        return this.deviceKind === 'gamepad'
            ? `${buttonName(0, this.padFamily())} choose · ${buttonName(1, this.padFamily())} back · D-pad or left stick to move`
            : 'Arrows to move · Enter to choose · Esc to go back · or use the mouse';
    }

    debugKey(e) {
        if (e.code === 'F3') {
            e.preventDefault();
            this.showPerf = !this.showPerf;
            if (!this.showPerf) this.hud.setPerf('');
        } else if (e.code === 'F4') {
            e.preventDefault();
            this.showHitboxes = !this.showHitboxes;
        }
    }

    perf(now) {
        if (!this.showPerf || now < this.perfNext) return;
        this.perfNext = now + 500;
        this.hud.setPerf(this.perfLines().join('\n'));
    }

    perfLines() {
        const s = this.profileLog.summary(600);
        const ms = (v, digits = 1) => (v === null || v === undefined ? '—' : v.toFixed(digits));
        const device = this.device;
        const frame = device.lastFrame;
        const passes = Object.entries(device.gpuPasses || {}).map(([name, v]) => `${name} ${v.toFixed(2)}`).join(' · ');
        const gpu = !device.caps.gpuTimer ? 'unavailable: this browser cannot time the GPU'
            : device.gpuMs === null ? 'waiting for the first result' : `${device.gpuMs.toFixed(2)}  (${passes})`;
        const memory = this.win.performance.memory;
        return [
            `${ms(s.fps, 0)} frames/s · 1% low ${ms(s.low1, 0)} · last ${s.frames} frames`,
            `frame ms  p50 ${ms(s.interval && s.interval.p50)}  p95 ${ms(s.interval && s.interval.p95)}  p99 ${ms(s.interval && s.interval.p99)}`,
            `CPU ms    input ${ms(s.cpu.input && s.cpu.input.mean, 2)}  sim ${ms(s.cpu.sim && s.cpu.sim.mean, 2)}  draw ${ms(s.cpu.draw && s.cpu.draw.mean, 2)}  (means)`,
            `GPU ms    ${gpu}`,
            `draws ${frame.drawCalls}  triangles ${Math.round(frame.triangles)}  upload ${(frame.uploadBytes / 1024).toFixed(1)} KiB`,
            `buffers ${device.stats.buffers}  textures ${device.stats.textures}  pipelines ${device.stats.pipelines}  JS heap ${memory ? `about ${(memory.usedJSHeapSize / 1048576).toFixed(0)} MB` : 'unavailable'}`,
            `dropped sim time ${this.clock.droppedMs.toFixed(0)} ms in ${this.clock.droppedFrames} frames`,
            `profile ${this.profileName()} · ${RENDERER_NAMES[device.kind]} · ${device.caps.adapter}`,
        ];
    }

    profileName() {
        const found = profileById(profileOf(this.settings.video));
        return found ? found.label : 'Custom';
    }

    /** Applies a profile's video settings together; the others are left alone. */
    applyProfile(id) {
        const profile = profileById(id);
        if (!profile) return;
        const backend = this.settings.video.backend;
        Object.assign(this.settings.video, profile.video);
        this.applySettings();
        this.settingsStore.save(this.settings);
        if (this.settings.video.backend !== backend) this.followBackendSetting();
    }

    /** Saves the last frames' measurements to a file on this machine. */
    exportPerformance(format) {
        const build = this.win.APEXIS_BUILD;
        const name = `apexis-performance-${this.scenario.id}.${format}`;
        if (format === 'csv') downloadText(this.doc, this.win, name, this.profileLog.toCSV(), 'text/csv');
        else {
            const about = {
                build: build ? build.sourceHash : 'dev', scenario: this.scenario.id,
                renderer: this.device.kind, adapter: this.device.caps.adapter, gpuTimer: this.device.caps.gpuTimer,
                canvas: { width: this.canvas.width, height: this.canvas.height, devicePixelRatio: this.win.devicePixelRatio },
                video: { ...this.settings.video }, profile: profileOf(this.settings.video),
                textures: this.textures ? this.textures.timing : null, userAgent: this.win.navigator.userAgent,
                units: { interval: 'ms between drawn frames', input: 'ms', sim: 'ms', draw: 'ms (CPU, including submission)', gpu: 'ms, latest finished frame, null when not new' },
            };
            downloadText(this.doc, this.win, name, JSON.stringify(this.profileLog.toJSON(about)), 'application/json');
        }
        this.exportNote = `Saved ${name} to your downloads.`;
        this.menu.refresh();
    }

    // ------------------------------------------------------------ calibration

    /** Measures profiles from the settings screen, then returns there with a recommendation. */
    startCalibration(from) {
        if (this.device.lost || this.switching) return this.waitForDevice();
        this.calibrationFrom = { from, state: this.state };
        this.calibration = new Calibration({ targetFps: this.targetFps, ...this.calibrationTimes });
        this.lastCalibration = null;
        this.releaseInput();
        this.presentation.reset(null);
        this.setState('calibrating');
        this.menu.open(screens.calibratingScreen(this));
        this.lastDrawAt = null;
        this.cost = { input: 0, sim: 0, draw: 0, ticks: 0 };
    }

    /** A fresh game for one profile to draw, the same every time. */
    calibrationGame(level) {
        this.calibrationVideo = { ...this.settings.video, ...profileById(level).video, maxFps: 0, backend: this.settings.video.backend };
        this.applySettings();
        this.audio.setVolume(0); // and the controller stays still: this is a measurement, not a game
        this.presentation.gamepads = null;
        const sim = this.createSim(1);
        this.presentation.reset(sim);
        this.calibrationRun = { sim, clock: new FixedClock({ hz: this.config.hz }) };
        this.lastDrawAt = null;
    }

    stepCalibration(now, elapsed) {
        const c = this.calibration;
        if (c.level !== null) {
            const { sim, clock } = this.calibrationRun;
            for (const tick of clock.advance(now)) {
                const command = tourCommand(sim, tick.tick, tick.endMs, this.config.hz);
                this.calibrationRun.view = { yaw: command.yaw, pitch: command.pitch };
                this.timed('sim', () => {
                    sim.step(command);
                    sim.health = 100; // the tour is not there to lose
                });
                this.timed('draw', () => this.presentation.afterTick(sim));
                this.cost.ticks++;
            }
            this.timed('draw', () => this.presentation.frame(sim, {
                view: this.calibrationRun.view || { yaw: sim.spawnYaw, pitch: 0 }, alpha: clock.alpha,
                dt: Math.min(0.1, elapsed / 1000), time: now / 1000, fov: verticalFov(this.settings.video.fov),
            }));
        }
        const frame = this.record(now);
        // before the first level nothing is drawn: those intervals are the display's own
        const interval = c.level === null ? Math.min(elapsed, 250) : frame.interval;
        if (interval <= 0) return;
        const outcome = c.add({ interval, cpu: frame.input + frame.sim + frame.draw, gpu: frame.gpu });
        if (outcome === 'next') this.calibrationGame(c.level);
        else if (outcome === 'done') this.finishCalibration(c.report());
        this.menu.refresh();
    }

    calibrationProgress() {
        const c = this.calibration;
        if (!c) return '';
        return c.level === null ? 'Watching the display…' : `Measuring ${profileById(c.level).label} (${c.step} of at most ${LADDER.length})`;
    }

    endCalibration() {
        const origin = this.calibrationFrom;
        this.calibration = null;
        this.calibrationRun = null;
        this.calibrationVideo = null;
        this.presentation.gamepads = this.gamepads;
        this.applySettings();
        this.presentation.reset(this.sim);
        this.setState(origin.state);
        this.lastDrawAt = null;
        return origin;
    }

    finishCalibration(report) {
        const origin = this.endCalibration();
        this.lastCalibration = report;
        this.menu.open(screens.calibrationScreen(this, report, origin.from));
    }

    cancelCalibration(note = '') {
        if (this.state !== 'calibrating') return;
        const origin = this.endCalibration();
        this.exportNote = note;
        this.showSettings(origin.from);
    }

    /** Read-only snapshot for tests and bug reports. */
    inspect() {
        const sim = this.sim;
        const last = sim && sim.shotLog[sim.shotLog.length - 1];
        return {
            state: this.state,
            scenario: this.scenario.id,
            menu: this.menu.screen ? this.menu.screen.id : null,
            device: this.deviceKind,
            frames: this.frames,
            restarts: this.restarts,
            view: { yaw: this.input.yaw, pitch: this.input.pitch },
            pointerLocked: this.keyboard.locked,
            audio: { running: this.audio.running, played: this.audio.played, live: this.audio.live },
            clock: { droppedMs: this.clock.droppedMs, droppedFrames: this.clock.droppedFrames },
            renderer: this.device.kind,
            gpu: { ...this.device.stats, errors: this.device.errors ? this.device.errors.length : 0, lost: this.device.lost, drawCalls: this.device.lastFrame.drawCalls, triangles: this.device.lastFrame.triangles },
            sim: sim && {
                seed: sim.seed, tick: sim.tick, time: sim.time, phase: sim.phase, health: sim.health, score: sim.score, timeLeft: sim.timeLeft,
                player: { x: sim.player.x, y: sim.player.y, z: sim.player.z, grounded: sim.player.grounded, crouch: sim.player.crouch },
                weapon: { ammo: sim.weapon.ammo, adsT: sim.weapon.adsT, reloading: !!sim.weapon.reload, shots: sim.weapon.shots },
                opponent: sim.opponent && describeUnit(sim.opponent),
                units: sim.units.map(describeUnit),
                props: sim.props ? sim.props.bodies.map((b) => ({ id: b.id, x: b.x, y: b.y, z: b.z })) : [],
                visibility: sim.visibility,
                stats: { ...sim.stats },
                shotCount: sim.shotSerial,
                lastShot: last ? {
                    serial: last.serial, result: last.result, damage: last.damage, first: last.first && { ...last.first },
                    refused: last.readiness.refused, blocked: last.blocked, source: last.source,
                    inputMs: last.inputMs, tickEndMs: last.tickEndMs, processedMs: last.processedMs, submitMs: last.submitMs,
                } : null,
            },
            recording: this.recorder ? this.recorder.length : 0,
        };
    }
}
