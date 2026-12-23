// Player settings: defaults, validation and versioned loading. Browser-free.
//
// Loading never trusts the stored record: every field is checked and clamped, anything wrong
// falls back to its default and is reported.

import { DEFAULT_LOOK } from '../core/input.js';

export const SETTINGS_VERSION = 1;

export const PAD_ACTIONS = ['fire', 'ads', 'jump', 'crouch', 'reload', 'walk', 'pause', 'inspect'];
export const KEY_ACTIONS = ['forward', 'back', 'left', 'right', 'jump', 'crouch', 'walk', 'fire', 'ads', 'reload', 'pause', 'inspect'];

export const DEFAULT_SETTINGS = Object.freeze({
    version: SETTINGS_VERSION,
    look: DEFAULT_LOOK,
    pad: { moveDeadzone: 0.12, lookDeadzone: 0.08, outerDeadzone: 0.05, lookCurve: 1.6, vibration: true },
    // standard-mapping button indices; 17 is the DualSense touchpad click
    padBindings: { fire: [7], ads: [6], jump: [0], crouch: [1], reload: [2], walk: [10], pause: [9], inspect: [8, 17] },
    keyBindings: {
        forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
        jump: ['Space'], crouch: ['KeyC'], walk: ['ShiftLeft'], reload: ['KeyR'], // no Ctrl: Ctrl+W closes the tab
        fire: ['Mouse0'], ads: ['Mouse2'], pause: ['KeyP', 'Escape'], inspect: ['KeyI'],
    },
    game: { toggleAds: false, toggleCrouch: false },
    aimAssist: { enabled: false, strength: 0.5 },
    audio: { volume: 0.7 },
    video: { fov: 103, renderScale: 1, shadows: true, backend: 'auto', maxFps: 0 },
});

const RANGES = {
    'look.mouseSensX': [0.1, 5], 'look.mouseSensY': [0.1, 5], 'look.mouseAdsScale': [0.1, 2],
    'look.padYawSpeed': [0.5, 10], 'look.padPitchSpeed': [0.5, 8], 'look.padAdsScale': [0.1, 1.5],
    'pad.moveDeadzone': [0, 0.5], 'pad.lookDeadzone': [0, 0.5], 'pad.outerDeadzone': [0, 0.3], 'pad.lookCurve': [1, 3],
    'aimAssist.strength': [0, 1], 'audio.volume': [0, 1], 'video.fov': [70, 120], 'video.renderScale': [0.5, 2], 'video.maxFps': [0, 240],
};

const CHOICES = { 'video.backend': ['auto', 'webgl2', 'webgpu'] };

export function defaultSettings() {
    return structuredClone(DEFAULT_SETTINGS);
}

const validButtons = (v) => Array.isArray(v) && v.length <= 4 && v.every((b) => Number.isInteger(b) && b >= 0 && b < 64);
const validCodes = (v) => Array.isArray(v) && v.length <= 4 && v.every((c) => typeof c === 'string' && /^[A-Za-z0-9]{1,32}$/.test(c));

/** Returns {settings, problems}. `raw` may be anything at all. */
export function sanitizeSettings(raw) {
    const settings = defaultSettings();
    const problems = [];
    if (raw === null || raw === undefined) return { settings, problems };
    if (typeof raw !== 'object' || Array.isArray(raw)) return { settings, problems: ['the saved settings are not an object'] };
    if (raw.version !== SETTINGS_VERSION) {
        return { settings, problems: [`saved settings have version ${JSON.stringify(raw.version)}; this build reads version ${SETTINGS_VERSION}`] };
    }
    for (const [group, defaults] of Object.entries(settings)) {
        if (group === 'version' || raw[group] === undefined) continue;
        const saved = raw[group];
        if (!saved || typeof saved !== 'object') { problems.push(`"${group}" is not an object`); continue; }
        for (const [key, fallback] of Object.entries(defaults)) {
            const value = saved[key];
            if (value === undefined) continue;
            const path = `${group}.${key}`;
            let ok;
            if (group === 'padBindings') ok = validButtons(value);
            else if (group === 'keyBindings') ok = validCodes(value);
            else if (typeof fallback === 'number') {
                ok = Number.isFinite(value);
                if (ok && RANGES[path]) {
                    const [lo, hi] = RANGES[path];
                    if (value < lo || value > hi) problems.push(`"${path}" was out of range and was limited`);
                    defaults[key] = Math.min(hi, Math.max(lo, value));
                    continue;
                }
            } else ok = typeof value === typeof fallback && (!CHOICES[path] || CHOICES[path].includes(value));
            if (ok) defaults[key] = structuredClone(value);
            else problems.push(`"${path}" was not valid and was reset`);
        }
    }
    return { settings, problems };
}

/** Binding lookup tables: code -> action and button -> action. */
export function bindingMaps(settings) {
    const keys = new Map(), buttons = new Map();
    for (const [action, codes] of Object.entries(settings.keyBindings)) for (const code of codes) keys.set(code, action);
    for (const [action, list] of Object.entries(settings.padBindings)) for (const index of list) buttons.set(index, action);
    return { keys, buttons };
}

/**
 * Rebinds `action` to one input (keeping its previous first binding as a second), removing the
 * input from any other action. An action left with nothing takes over what this one gave up, so
 * a rebinding never silently unbinds anything that can be kept. Refuses (returns false) to take
 * away the only way to pause.
 */
export function rebind(bindings, action, input) {
    if (action !== 'pause' && bindings.pause && bindings.pause.length === 1 && bindings.pause[0] === input) return false;
    const previous = bindings[action].filter((b) => b !== input);
    for (const [other, list] of Object.entries(bindings)) {
        const i = list.indexOf(input);
        if (i < 0) continue;
        list.splice(i, 1);
        if (other !== action && !list.length) {
            // Escape always opens the menu, so it cannot work for anything else
            const spare = previous.findIndex((b) => b !== 'Escape');
            if (spare >= 0) list.push(...previous.splice(spare, 1));
        }
    }
    bindings[action] = [input, ...previous].slice(0, 2);
    return true;
}
