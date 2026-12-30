// Shared browser harness for the regression tests.
//
// Loads the game in headless Chromium (software WebGL via SwiftShader, so no GPU
// is needed in CI). The game's Three.js r128 <script> from cdnjs is served from
// node_modules instead, and every other network request is blocked, so the tests
// are hermetic.
//
// SwiftShader is slow and can stall for seconds while it compiles shaders, so
// never wait on wall-clock time for game behaviour: use frames(n), which waits
// until the game has actually rendered n more frames.
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

// The build under test: the active game unless GAME_FILE says otherwise. A test that means an archived build names
// it itself (boot's file option), so it does not move when this default does.
const GAME_FILE = path.resolve(__dirname, '..', process.env.GAME_FILE || 'game/valorant-fps.html');
const THREE_JS = fs.readFileSync(require.resolve('three/build/three.min.js'));

// Autoplay is allowed so the Web Audio graph runs without a user gesture (the
// audio tests inspect the nodes the game creates; nothing needs to be heard).
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];

let browserPromise = null;
function getBrowser() {
    if (!browserPromise) browserPromise = chromium.launch({ args: LAUNCH_ARGS });
    return browserPromise;
}

// A browser of its own for a profile kept on disk (options.profile). It runs the same executable as the suite's
// browser (a local setup may point Playwright at an installed Chromium), which is asked for its own path
let profileContext = null;
async function executablePath() {
    const b = await chromium.launch({ args: ['--enable-automation'] });
    try {
        const session = await b.newBrowserCDPSession();
        return (await session.send('Browser.getBrowserCommandLine')).arguments[0];
    } finally { await b.close(); }
}
async function closeProfile() {
    if (!profileContext) return;
    const c = profileContext;
    profileContext = null;
    await c.close();
}

async function closeBrowser() {
    currentPage = null;
    await closeProfile();
    if (browserPromise) {
        const b = await browserPromise;
        browserPromise = null;
        await b.close();
    }
}

// A stand-in for the pointer lock (bootStandIn), for a test that holds the mouse without needing a real lock. While CI's
// browser holds a real one it sends input events without end and keeps about two CPUs busy, and after one slow frame the
// page is busy with what piled up for far longer than the frame took. The stand-in keeps what the game sees of a lock: who
// holds the mouse, and pointerlockchange when that changes. And one thing a test can lean on without saying so: a press,
// click or wheel made while the mouse is held goes to the holder, not to what is under the point
function standInLock() {
    let held = null, freePress = false;
    const later = window.setTimeout.bind(window);   // (taken now: not one of the timers a test's probe counts)
    const tell = () => later(() => document.dispatchEvent(new Event('pointerlockchange')), 0);
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => held });
    Element.prototype.requestPointerLock = function () { if (held !== this) { held = this; tell(); } return Promise.resolve(); };
    document.exitPointerLock = () => { if (held) { held = null; tell(); } };
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'wheel']) {
        window.addEventListener(type, (e) => {
            if (!e.isTrusted) return;
            // A press that found the mouse free keeps its release and click, also if the game asks for the mouse on the way
            // down (it does on a mousedown): a real lock is granted too late to take them
            if (type === 'pointerdown') freePress = !held;
            // (a click with no detail is the keyboard's, which goes to the focus)
            if (!held || (freePress && type !== 'wheel') || e.target === held || (type.endsWith('click') && !e.detail)) return;
            e.stopImmediatePropagation();
            if (!type.startsWith('pointer')) e.preventDefault();   // (a cancelled pointerdown would take the mousedown with it)
            // Playwright's click() does not see this and returns, where a real lock makes it fail: errors says so
            if (type === 'click' && (e.target.closest('button, input, select, textarea, label') || getComputedStyle(e.target).cursor === 'pointer')) {
                console.error(`the mouse is held: a click on "${e.target.id || e.target.textContent.trim().slice(0, 40)}" went to its holder`);
            }
            held.dispatchEvent(new e.constructor(type, e));
        }, { capture: true, passive: false });
    }
}

/**
 * Opens the game and waits until initGame() (including shader warm-up) has run.
 * options.initScript: function run in the page before any game script.
 * options.quality: graphics profile to force (default 'medium'); pass null to keep Auto.
 * options.menu: true to keep the start screen (it is skipped by default).
 * options.file: path (from the repository root) of another build to load.
 * options.touch: true to open the page in a touch context (hasTouch: touch events and page.touchscreen work).
 * options.viewport: { width, height } (default 480x270).
 * options.standInLock: true to stand in for the pointer lock (see standInLock above); bootStandIn sets it.
 * options.profile: a directory for the browser's profile. The game opens in a browser of its own whose storage (saves,
 *     settings) is kept there, so closeBrowser() and boot() again on it is a player closing and reopening the game.
 * Returns { page, errors, frames, evaluate }.
 */
// Only one game runs at a time: a page left open keeps its render loop going
// and slows every later test (SwiftShader shares the CPU).
let currentPage = null;

async function boot(options = {}) {
    if (currentPage) { await currentPage.close().catch(() => {}); currentPage = null; }
    // V2.3: options.touch opens a hasTouch context (the showroom's touch input)
    const context = { viewport: options.viewport || { width: 480, height: 270 }, hasTouch: !!options.touch };
    let page;
    if (options.profile) {
        await closeProfile();
        profileContext = await chromium.launchPersistentContext(options.profile, Object.assign({ args: LAUNCH_ARGS, executablePath: await executablePath() }, context));
        page = profileContext.pages()[0] || await profileContext.newPage();
    } else page = await (await getBrowser()).newPage(context);
    currentPage = page;
    // Loading (goto here, page.reload in the tests) gets the time the warm-up below gets: V2.4's 5.5 MB page has run past
    // Playwright's 30 s default on a loaded CI runner
    page.setDefaultNavigationTimeout(180000);
    // Actions too (click, fill, screenshot, waitForEvent): a click waits on a dozen rendered frames, which on a slow runner
    // outlasts Playwright's 30 s default. A button that stays hidden or covered still fails, only later
    page.setDefaultTimeout(180000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    // The start screen pauses the game: tests start in play unless they ask for the menu
    if (!options.menu) await page.addInitScript(() => { window.__skipMainMenu = true; });
    // CI's browser (Chrome Headless Shell 158) answers a pointer lock with one mousemove nobody made: the movement is
    // minus the cursor's position, which it still reports. It turned the view after every RESUME, a new spawn's with it.
    // Chrome with a window and a real cursor (158 and 159, on Linux) sends nothing of the kind, so it is stopped here
    await page.addInitScript(() => {
        window.addEventListener('mousemove', (e) => {
            if (e.isTrusted && document.pointerLockElement && (e.movementX || e.movementY) &&
                e.movementX === -e.clientX && e.movementY === -e.clientY) e.stopImmediatePropagation();
        }, true);
    });
    if (options.standInLock) await page.addInitScript(standInLock);   // before the game's script, so a reload has it too
    if (options.initScript) await page.addInitScript(options.initScript, options.initArg);
    await page.route('https://cdnjs.cloudflare.com/**', (r) => r.fulfill({ body: THREE_JS, contentType: 'application/javascript' }));
    await page.route((url) => !url.href.startsWith('file:') && !url.href.startsWith('https://cdnjs.cloudflare.com'), (r) => r.abort());
    // options.file: another build to load instead (e.g. V1.7, to compare against)
    await page.goto('file://' + (options.file ? path.resolve(__dirname, '..', options.file) : GAME_FILE));
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 180000 });

    const frames = async (n = 1) => {
        const f0 = await page.evaluate(() => frameIndex);
        await page.waitForFunction(([f0, n]) => frameIndex >= f0 + n, [f0, n], { timeout: 120000, polling: 20 });
    };
    // GAME_SETTINGS (JSON, optional): settings put in place before the test runs, e.g. '{"aiSquad":"off"}' to run the
    // V2.4.1 round tests against V2.5 with its Squad AI switched off
    if (process.env.GAME_SETTINGS) await page.evaluate((s) => Object.assign(game.userSettings, s), JSON.parse(process.env.GAME_SETTINGS));
    const quality = options.quality === undefined ? 'medium' : options.quality;
    if (quality) {
        // Manual quality stops the Auto controller from switching profiles mid-test
        await page.evaluate((q) => setQualitySettings(q), quality);
        for (let i = 0; i < 3; i++) await frames(6);
    }
    return { page, errors, frames, evaluate: (fn, arg) => page.evaluate(fn, arg) };
}

// boot with the stand-in for the pointer lock, for a file that needs no real one: import it as boot
const bootStandIn = (options) => boot(Object.assign({ standInLock: true }, options));

/** [current program count, warm-up watermark, first-use stalls] */
function programState(page) {
    return page.evaluate(() => [renderer.info.programs.length, perfTelemetry.programWatermark, perfTelemetry.firstUseStalls]);
}

module.exports = { boot, bootStandIn, closeBrowser, programState, GAME_FILE };
