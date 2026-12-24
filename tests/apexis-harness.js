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
// WebGPU on SwiftShader's Vulkan: a software adapter, so it exercises the code and not a GPU.
const WEBGPU_ARGS = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader'];
// Some environments ship a Chromium that is not the one this Playwright version expects.
const SYSTEM_CHROMIUM = '/opt/pw-browsers/chromium';

const load = (relative) => import(pathToFileURL(path.join(ROOT, relative)).href);

let built = null;
/** Builds the artifact once per test process and returns {out, html, sourceHash, modules}. */
function build() {
    if (!built) built = load('apexis/build.js').then((b) => b.writeBuild({ out: OUT }));
    return built;
}

function launchOptions(webgpu = false) {
    const { chromium } = require('playwright');
    let executablePath = process.env.APEXIS_CHROMIUM || undefined;
    if (!executablePath && !fs.existsSync(chromium.executablePath()) && fs.existsSync(SYSTEM_CHROMIUM)) executablePath = SYSTEM_CHROMIUM;
    return { args: webgpu ? [...LAUNCH_ARGS, ...WEBGPU_ARGS] : LAUNCH_ARGS, executablePath };
}

const browsers = new Map(); // one per set of launch flags
function getBrowser(webgpu = false) {
    if (!browsers.has(webgpu)) browsers.set(webgpu, require('playwright').chromium.launch(launchOptions(webgpu)));
    return browsers.get(webgpu);
}
async function closeBrowser() {
    const open = [...browsers.values()];
    browsers.clear();
    for (const promise of open) await (await promise).close();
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
 * Opens the built drill. options: {viewport, hash (default '#test&seed=7'), initScript (or a list),
 * gamepad: true, profile: dir, file, hooks, minFrames}. Each call is a fresh browser context unless
 * `profile` names a directory, which keeps storage on disk across calls like a player's own
 * browser. `file` opens another built page instead of the drill; `hooks` names what its #test
 * flag exposes on window (default 'apexisTest'), and `minFrames` how many frames to wait for
 * (default 2; a page that draws only on change may draw once).
 * Returns page helpers plus the recorded requests and errors. `requests` are loads from anywhere
 * but memory; `blobs` are the blob: URLs the page made itself, `workers` the workers it started.
 */
async function boot(options = {}) {
    const artifact = options.file ? { out: options.file } : await build();
    const viewport = options.viewport || { width: 480, height: 270 };
    const context = options.profile
        ? await require('playwright').chromium.launchPersistentContext(options.profile, { ...launchOptions(options.webgpu), viewport })
        : await (await getBrowser(options.webgpu)).newContext({ viewport });
    const requests = [], blobs = [], workers = [], errors = [];
    await context.route('**/*', (route) => {
        const url = route.request().url();
        if (url.startsWith('file:') || url.startsWith('blob:')) return route.continue();
        return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(90000);
    page.on('request', (r) => (r.url().startsWith('blob:') ? blobs : requests).push(r.url()));
    page.on('worker', (w) => workers.push(w.url()));
    page.on('pageerror', (e) => errors.push(e.stack || e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    for (const script of [].concat(options.initScript || [])) await page.addInitScript(script);
    if (options.gamepad) await page.addInitScript(fakeGamepad);
    const hash = options.hash === undefined ? '#test&seed=7' : options.hash;
    const close = () => context.close();
    try {
        await page.goto(pathToFileURL(artifact.out).href + hash);
        if (hash.includes('test') && !options.noWait) {
            await page.waitForFunction(([name, n]) => window[name] && window[name].frames >= n, [options.hooks || 'apexisTest', options.minFrames ?? 2]);
        }
    } catch (error) {
        error.message += `\nerrors: ${errors.join(' | ')}`;
        await close(); // a failed boot must not leave a profile's browser holding the process
        throw error;
    }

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
    return { page, context, artifact, requests, blobs, workers, errors, inspect, frames, ticks, until, close };
}

module.exports = { ROOT, OUT, build, boot, closeBrowser, load };
