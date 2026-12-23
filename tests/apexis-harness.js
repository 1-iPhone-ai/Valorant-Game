// Harness for the APEXIS tests. Builds the offline drill from apexis/ and loads that file in
// headless Chromium with every network request blocked. Separate from harness.js, which serves
// Three.js to the legacy game; nothing here provides it.
//
// SwiftShader renders slowly, so tests wait on simulated ticks or rendered frames, never on a
// fixed wall-clock delay.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(__dirname, 'out', 'apexis', 'arena.html');
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
// Some environments ship a Chromium that is not the one this Playwright version expects.
const SYSTEM_CHROMIUM = '/opt/pw-browsers/chromium';

const load = (relative) => import(pathToFileURL(path.join(ROOT, relative)).href);

let built = null;
/** Builds the artifact once per test process and returns {out, html, sourceHash, modules}. */
function build() {
    if (!built) built = load('apexis/build.js').then((b) => b.writeBuild({ out: OUT }));
    return built;
}

function launchOptions() {
    const { chromium } = require('playwright');
    let executablePath = process.env.APEXIS_CHROMIUM || undefined;
    if (!executablePath && !fs.existsSync(chromium.executablePath()) && fs.existsSync(SYSTEM_CHROMIUM)) executablePath = SYSTEM_CHROMIUM;
    return { args: LAUNCH_ARGS, executablePath };
}

let browserPromise = null;
function getBrowser() {
    if (!browserPromise) browserPromise = require('playwright').chromium.launch(launchOptions());
    return browserPromise;
}
async function closeBrowser() {
    if (browserPromise) {
        const browser = await browserPromise;
        browserPromise = null;
        await browser.close();
    }
}

/** A standard-mapping gamepad the test can drive. It stands in for hardware; it is not one. */
function fakeGamepad() {
    const button = () => ({ pressed: false, touched: false, value: 0 });
    const pad = {
        id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', index: 0, mapping: 'standard',
        connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, button), timestamp: 0,
        vibrationActuator: { effects: 0, playEffect() { this.effects++; return Promise.resolve('complete'); } },
    };
    let present = false;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [present ? pad : null] });
    const announce = (type) => { const e = new Event(type); e.gamepad = pad; window.dispatchEvent(e); };
    window.fakePad = {
        connect() { present = true; pad.connected = true; announce('gamepadconnected'); },
        disconnect() { present = false; pad.connected = false; announce('gamepaddisconnected'); },
        button(i, value) { pad.buttons[i] = { pressed: value > 0.5, touched: value > 0, value }; pad.timestamp = performance.now(); },
        axis(i, value) { pad.axes[i] = value; pad.timestamp = performance.now(); },
        rumbles: () => pad.vibrationActuator.effects,
    };
}

/**
 * Opens the built drill. options: {viewport, hash (default '#test&seed=7'), initScript,
 * gamepad: true, profile: dir}. Each call is a fresh browser context unless `profile` names a
 * directory, which keeps storage on disk across calls like a player's own browser.
 * Returns page helpers plus the recorded requests and errors.
 */
async function boot(options = {}) {
    const artifact = await build();
    const viewport = options.viewport || { width: 480, height: 270 };
    const context = options.profile
        ? await require('playwright').chromium.launchPersistentContext(options.profile, { ...launchOptions(), viewport })
        : await (await getBrowser()).newContext({ viewport });
    const requests = [], errors = [];
    await context.route('**/*', (route) => {
        const url = route.request().url();
        if (url.startsWith('file:')) return route.continue();
        return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(90000);
    page.on('request', (r) => requests.push(r.url()));
    page.on('pageerror', (e) => errors.push(e.stack || e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    if (options.initScript) await page.addInitScript(options.initScript);
    if (options.gamepad) await page.addInitScript(fakeGamepad);
    const hash = options.hash === undefined ? '#test&seed=7' : options.hash;
    await page.goto(pathToFileURL(artifact.out).href + hash);
    const hasHooks = hash.includes('test');
    if (hasHooks && !options.noWait) await page.waitForFunction(() => window.apexisTest && window.apexisTest.frames > 1);

    const inspect = () => page.evaluate(() => window.apexisTest.inspect());
    /** Waits until `count` more frames have been drawn. */
    const frames = async (count = 2) => {
        const from = await page.evaluate(() => window.apexisTest.frames);
        await page.waitForFunction(([f, n]) => window.apexisTest.frames >= f + n, [from, count], { polling: 'raf' });
    };
    /** Waits until the simulation has advanced `count` more ticks. */
    const ticks = async (count) => {
        const from = await page.evaluate(() => window.apexisTest.sim.tick);
        await page.waitForFunction(([t, n]) => window.apexisTest.sim.tick >= t + n, [from, count], { polling: 'raf' });
    };
    /** Waits for fn() in the page; a timeout reports what the game was doing. */
    const until = async (fn, arg) => {
        try {
            await page.waitForFunction(fn, arg, { polling: 'raf' });
        } catch (error) {
            const state = await inspect().catch(() => null);
            error.message += `\nwaiting for ${fn}\ngame: ${JSON.stringify(state)}\nerrors: ${errors.join(' | ')}`;
            throw error;
        }
    };
    const close = () => context.close();
    return { page, context, artifact, requests, errors, inspect, frames, ticks, until, close };
}

module.exports = { ROOT, OUT, build, boot, closeBrowser, load };
