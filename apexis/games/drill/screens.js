// The drill's menu screens. Each function returns a screen description for ui/menu.js.

import { buttonName } from '../../src/platform/gamepad.js';
import { PROFILES, TARGETS, profileById, profileOf } from '../../src/framework/calibration.js';
import { describeShot } from './inspector.js';

const ACTION_LABELS = {
    forward: 'Move forward', back: 'Move back', left: 'Strafe left', right: 'Strafe right', jump: 'Jump', crouch: 'Crouch',
    walk: 'Walk (quiet)', fire: 'Fire', ads: 'Aim down sights', reload: 'Reload', pause: 'Pause', inspect: 'Shot inspector',
};
const CODE_NAMES = {
    Mouse0: 'Left mouse', Mouse1: 'Middle mouse', Mouse2: 'Right mouse', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5',
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift',
    ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', Escape: 'Esc', Space: 'Space',
};

export const keyName = (code) => CODE_NAMES[code] || code.replace(/^Key|^Digit/, '');
export const keyList = (codes) => (codes.length ? codes.map(keyName).join(' / ') : 'Unbound');
export const padList = (buttons, family) => (buttons.length ? buttons.map((b) => buttonName(b, family)).join(' / ') : 'Unbound');

/** What a rebinding changed on other actions, as sentences. */
export function movedBindings(device, before, after, action, family) {
    const list = (inputs) => (device === 'keys' ? keyList(inputs) : padList(inputs, family));
    return Object.keys(after)
        .filter((other) => other !== action && String(after[other]) !== String(before[other]))
        .map((other) => `${ACTION_LABELS[other] || other} is now ${after[other].length ? list(after[other]) : 'unbound'}.`);
}

const button = (label, run, extra = {}) => ({ kind: 'button', label, run, ...extra });
const note = (text) => ({ kind: 'note', text });
const percent = (v) => `${Math.round(v * 100)}%`;

export function titleScreen(app) {
    const arena = app.scenario;
    return {
        id: 'title',
        kicker: `APEXIS engine · ${arena.kicker}`,
        title: arena.title,
        subtitle: arena.subtitle(app.config),
        items: [
            ...(app.scenarios.length > 1
                ? [{ kind: 'choice', label: 'Arena', get: () => app.scenario.id, set: (v) => app.selectScenario(v), options: app.scenarios.map((s) => [s.id, s.title]) }]
                : []),
            button(`Start ${arena.mode}`, () => app.startDrill({ fromClick: true }), { primary: true }),
            button('Settings', () => app.showSettings('title')),
            button('Controls', () => app.showControls('title')),
            note(() => app.statusText()),
        ],
        hint: () => app.hintText(),
    };
}

export function pauseScreen(app, reason) {
    return {
        id: 'pause',
        kicker: reason ? `Paused: ${reason}` : 'Paused',
        title: app.scenario.title,
        items: [
            note(() => (app.device.lost ? 'Waiting for the graphics device…' : '')),
            button('Resume', () => app.resume(true), { primary: true }),
            button(`Restart ${app.scenario.mode}`, () => app.startDrill({ fromClick: true })),
            button('Shot inspector', () => app.showInspector('pause'), { disabled: !app.hasShots() }),
            button('Settings', () => app.showSettings('pause')),
            button('Controls', () => app.showControls('pause')),
            button('Quit to title', () => app.quit()),
        ],
        onBack: () => app.resume(false),
        hint: () => app.hintText(),
    };
}

export function resultsScreen(app, sim, extra) {
    const s = sim.stats;
    const title = sim.phase === 'won' ? app.scenario.won : sim.health <= 0 ? 'You were taken down' : 'Time ran out';
    return {
        id: 'results',
        guardMs: extra.guardMs,
        kicker: 'Results',
        title,
        items: [
            { kind: 'table', rows: () => [
                ['Score', sim.score], ['Best score', extra.best ?? '—'],
                [app.scenario.targets, `${s.kills} / ${app.config.rules.killsToWin}`], ['Accuracy', `${percent(sim.accuracy())} (${s.hits}/${s.shots})`],
                ...(app.scenario.stealth ? [['Ever spotted', sim.seenAlert ? 'Yes' : 'No']] : []),
                ['Headshots', s.headshots], ['Damage taken', s.damageTaken],
                ['Time used', `${(app.config.rules.duration - sim.timeLeft).toFixed(1)} s`], ['Seed', sim.seed],
            ] },
            note(() => (app.device.lost ? 'Waiting for the graphics device…' : '')),
            button('Restart', () => app.startDrill({ fromClick: true }), { primary: true }),
            button('Shot inspector', () => app.showInspector('results'), { disabled: !app.hasShots() }),
            button('Watch replay', () => app.startReplay()),
            button('Verify replay', () => app.checkReplay()),
            button('Title screen', () => app.quit()),
            note(() => app.replayStatus),
        ],
        hint: () => app.hintText(),
    };
}

export function replayScreen(app) {
    return {
        id: 'replay-controls',
        className: 'corner',
        title: 'Replay',
        items: [
            note(() => app.replayProgress()),
            button('Stop', () => app.stopReplay(), { primary: true }),
        ],
        onBack: () => app.stopReplay(),
    };
}

export function calibratingScreen(app) {
    return {
        id: 'calibrating',
        className: 'corner',
        title: 'Calibrating',
        items: [
            note(() => app.calibrationProgress()),
            note(() => 'Sound and vibration are off while measuring.'),
            button('Cancel', () => app.cancelCalibration('Calibration cancelled.'), { primary: true }),
        ],
        onBack: () => app.cancelCalibration('Calibration cancelled.'),
    };
}

const fpsText = (v) => (v ? `${v.toFixed(0)} frames/s` : '—');

export function calibrationScreen(app, report, returnTo) {
    const recommended = report.recommended && profileById(report.recommended);
    const rows = [
        ['Profile', 'Frame time (95th)', '1% low', 'GPU (95th)', `Holds ${report.targetFps}`],
        ...report.levels.map((level) => [
            profileById(level.id).label, `${level.p95.toFixed(1)} ms`, fpsText(level.low1),
            level.gpuP95 === null ? 'not measurable' : `${level.gpuP95.toFixed(1)} ms`, level.fits ? 'Yes' : 'No',
        ]),
    ];
    const screen = report.refreshHz ? `The display drew about ${report.refreshHz.toFixed(0)} frames/s on its own. ` : '';
    const verdict = report.unjudged
        ? `${screen}That is below the target and this browser cannot time the GPU, so the target cannot be checked here.`
        : report.meets ? `${screen}${recommended.label} is the most demanding profile that holds ${report.targetFps} frames/s.`
            : `${screen}No profile held ${report.targetFps} frames/s; ${recommended.label} is the lightest.`;
    return {
        id: 'calibration',
        className: 'settings',
        startAtTop: true,
        title: 'Calibration result',
        subtitle: verdict,
        items: [
            { kind: 'table', rows },
            note(() => `Now: ${app.profileName()}. Nothing changes until you choose.`),
            ...(recommended ? [button(`Use ${recommended.label}`, () => { app.applyProfile(recommended.id); app.showSettings(returnTo); }, { primary: true })] : []),
            button('Keep current settings', () => app.showSettings(returnTo), { primary: !recommended }),
        ],
        onBack: () => app.showSettings(returnTo),
    };
}

export function settingsScreen(app, returnTo) {
    const s = app.settings;
    const range = (label, group, key, min, max, step, format = (v) => v.toFixed(2)) =>
        ({ kind: 'range', label, min, max, step, format, get: () => s[group][key], set: (v) => app.changeSetting(group, key, v) });
    const toggle = (label, group, key) => ({ kind: 'toggle', label, get: () => s[group][key], set: (v) => app.changeSetting(group, key, v) });
    const family = app.padFamily();
    const bindings = (device) => Object.keys(device === 'keys' ? s.keyBindings : s.padBindings).map((action) => ({
        kind: 'binding',
        label: ACTION_LABELS[action] || action,
        get: () => (app.capturing && app.capturing.action === action && app.capturing.device === device ? 'Press now…'
            : device === 'keys' ? keyList(s.keyBindings[action]) : padList(s.padBindings[action], family)),
        capture: () => app.startCapture(device, action),
    }));
    return {
        id: 'settings',
        className: 'settings',
        title: 'Settings',
        subtitle: 'Changes apply at once and are saved in this browser.',
        items: [
            { kind: 'heading', text: 'Mouse' },
            range('Sensitivity horizontal', 'look', 'mouseSensX', 0.1, 5, 0.05),
            range('Sensitivity vertical', 'look', 'mouseSensY', 0.1, 5, 0.05),
            toggle('Invert vertical', 'look', 'mouseInvertY'),
            range('Aiming multiplier', 'look', 'mouseAdsScale', 0.1, 2, 0.05),
            { kind: 'heading', text: 'Controller' },
            range('Turn speed horizontal', 'look', 'padYawSpeed', 0.5, 10, 0.1, (v) => `${v.toFixed(1)} rad/s`),
            range('Turn speed vertical', 'look', 'padPitchSpeed', 0.5, 8, 0.1, (v) => `${v.toFixed(1)} rad/s`),
            toggle('Invert vertical', 'look', 'padInvertY'),
            range('Aiming multiplier', 'look', 'padAdsScale', 0.1, 1.5, 0.05),
            range('Look deadzone', 'pad', 'lookDeadzone', 0, 0.4, 0.01, percent),
            range('Move deadzone', 'pad', 'moveDeadzone', 0, 0.4, 0.01, percent),
            range('Outer deadzone', 'pad', 'outerDeadzone', 0, 0.3, 0.01, percent),
            range('Look response curve', 'pad', 'lookCurve', 1, 3, 0.1, (v) => (v === 1 ? 'Linear' : `Power ${v.toFixed(1)}`)),
            toggle('Vibration', 'pad', 'vibration'),
            { kind: 'heading', text: 'Aim assistance (controller only, off by default)' },
            toggle('Aim assistance', 'aimAssist', 'enabled'),
            range('Strength', 'aimAssist', 'strength', 0, 1, 0.05, percent),
            { kind: 'heading', text: 'Game and display' },
            toggle('Aim: press to toggle', 'game', 'toggleAds'),
            toggle('Crouch: press to toggle', 'game', 'toggleCrouch'),
            range('Volume', 'audio', 'volume', 0, 1, 0.05, percent),
            range('Field of view', 'video', 'fov', 70, 120, 1, (v) => `${v.toFixed(0)}° wide`),
            {
                // a manual change to any of these shows as Custom
                kind: 'choice', label: 'Profile', get: () => profileOf(s.video), set: (v) => app.applyProfile(v),
                get options() {
                    const list = PROFILES.map((p) => [p.id, p.label]);
                    return profileOf(s.video) === 'custom' ? [...list, ['custom', 'Custom']] : list;
                },
            },
            range('Resolution scale', 'video', 'renderScale', 0.5, 2, 0.1, percent),
            toggle('Shadows', 'video', 'shadows'),
            {
                kind: 'choice', label: 'Frame rate limit', get: () => s.video.maxFps, set: (v) => app.changeSetting('video', 'maxFps', v),
                options: [[0, 'Off'], [30, '30'], [60, '60'], [120, '120'], [144, '144'], [240, '240']],
            },
            {
                kind: 'choice', label: 'Renderer', get: () => s.video.backend, set: (v) => app.changeSetting('video', 'backend', v),
                options: [['auto', 'Automatic (WebGL 2)'], ['webgl2', 'WebGL 2'], ['webgpu', 'WebGPU (new)']],
            },
            note(() => app.rendererLine()),
            { kind: 'heading', text: 'Performance' },
            {
                kind: 'choice', label: 'Calibration target', get: () => app.targetFps, set: (v) => { app.targetFps = v; },
                options: TARGETS.map((v) => [v, `${v} frames/s`]),
            },
            button('Calibrate graphics', () => app.startCalibration(returnTo)),
            button('Save performance log (CSV)', () => app.exportPerformance('csv')),
            button('Save performance log (JSON)', () => app.exportPerformance('json')),
            note(() => app.exportNote),
            { kind: 'heading', text: 'Keyboard and mouse bindings' },
            ...bindings('keys'),
            { kind: 'heading', text: 'Controller bindings (back buttons work when the system maps them)' },
            ...bindings('pad'),
            { kind: 'note', text: () => app.captureMessage, sticky: true },
            button('Restore defaults', () => app.resetSettings()),
            button('Back', () => app.returnFrom(returnTo), { primary: false }),
        ],
        onBack: () => app.returnFrom(returnTo),
    };
}

export function controlsScreen(app, returnTo) {
    const s = app.settings;
    const family = app.padFamily();
    return {
        id: 'controls',
        title: 'Controls',
        items: [
            { kind: 'table', rows: () => [
                ['Action', 'Keyboard and mouse', 'Controller'],
                ['Move', `${['forward', 'left', 'back', 'right'].map((a) => keyName(s.keyBindings[a][0] || '')).join(' ')}`, 'Left stick'],
                ['Look', 'Mouse', 'Right stick'],
                ...['fire', 'ads', 'jump', 'crouch', 'walk', 'reload', 'pause', 'inspect'].map((a) =>
                    [ACTION_LABELS[a], keyList(s.keyBindings[a] || []), padList(s.padBindings[a] || [], family)]),
                ['Performance overlay', 'F3', '—'],
                ['Hit boxes', 'F4', '—'],
            ] },
            button('Back', () => app.returnFrom(returnTo), { primary: true }),
        ],
        onBack: () => app.returnFrom(returnTo),
    };
}

export function inspectorScreen(app, returnTo) {
    const record = () => app.inspected();
    const description = () => describeShot(record(), { world: app.world, config: app.config, noun: app.scenario.noun });
    return {
        id: 'inspector',
        className: 'side',
        startAtTop: true,
        title: 'Shot inspector',
        items: [
            note(() => description().title),
            note(() => description().verdict),
            { kind: 'table', rows: () => description().rows },
            button('‹ Older shot', () => app.stepInspector(-1)),
            button('Newer shot ›', () => app.stepInspector(1)),
            { kind: 'toggle', label: 'Camera beside the shot', get: () => app.inspectorView, set: (v) => { app.inspectorView = v; } },
            button('Back', () => app.returnFrom(returnTo), { primary: true }),
        ],
        onBack: () => app.returnFrom(returnTo),
        hint: 'Ray and hit boxes are shown as they were when the shot was fired. Yellow head, green body, blue limbs.',
    };
}
