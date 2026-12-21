#!/usr/bin/env node
'use strict';
// V2.3 (WP3): showroom screenshots (a tool, not a test). One browser context at deviceScaleFactor --dpr (default 2),
// the game booted with its start screen (the harness's routing: three.js from node_modules, nothing else from the
// network), the viewport resized in place through --views. For each view and each agent in --agents it saves:
//   <view>-menu-<agent>.png     the main-menu showcase (the agent locked first, so the menu shows it)
//   <view>-select-<agent>.png   Agent Select from the start screen, the agent highlighted
//   <view>-ingame-<agent>.png   the in-game G picker (after a Lock In started play), the agent highlighted
// and with --fx, at the first view: <agent>-intro-<t>.png, the agent's intro at 0.2, 0.5 and 1.0 s, and
// <agent>-fx-<slot>.png, one frame at the FX peak of each of the agent's four previews (the stage's ticked display clock,
// V23.stage._manual / _step, holds each frame), full page plus a crop of the stage (-stage.png).
// Each shot waits for the intro to end (display clock), then a few frames. Prints programs / watermark / stalls at the end.
// Usage (repository root): NODE_PATH=tests/node_modules node tests/tools/showroom-shots.js --out <dir>
//   [--views 1920x1080,1024x600,480x270,390x844] [--agents sage,omen] [--dpr 2] [--fx] [--fx-only] [--quality medium]
// --fx-only skips the per-view shots (play is started by a Lock In, then the FX frames at the first view).
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const REPO = path.resolve(__dirname, '..', '..');
const THREE_JS = fs.readFileSync(require.resolve('three/build/three.min.js'));
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const args = {};
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith('--')) { const k = a.slice(2), v = process.argv[i + 1]; if (v && !v.startsWith('--')) { args[k] = v; i++; } else args[k] = true; } }
const OUT = path.resolve(args.out || 'showroom-shots');
const VIEWS = String(args.views || '1920x1080,1024x600,480x270,390x844').split(',').map((v) => v.split('x').map(Number));
const AGENTS = String(args.agents || 'sage,omen').split(',');
const DPR = +(args.dpr || 2);
const FILE = path.resolve(REPO, process.env.GAME_FILE || 'archive/versions/(V2.3) valorant-fps.html');

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: LAUNCH_ARGS });
    const ctx = await browser.newContext({ viewport: { width: VIEWS[0][0], height: VIEWS[0][1] }, deviceScaleFactor: DPR });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.addInitScript(() => { Element.prototype.requestPointerLock = function () {}; document.exitPointerLock = function () {}; });
    await page.route('https://cdnjs.cloudflare.com/**', (r) => r.fulfill({ body: THREE_JS, contentType: 'application/javascript' }));
    await page.route((url) => !url.href.startsWith('file:') && !url.href.startsWith('https://cdnjs.cloudflare.com'), (r) => r.abort());
    await page.goto('file://' + FILE);
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 240000 });
    const ev = (fn, a) => page.evaluate(fn, a);
    const frames = async (n) => { const f0 = await ev(() => frameIndex); await page.waitForFunction(([f0, n]) => frameIndex >= f0 + n, [f0, n], { timeout: 240000, polling: 50 }); };
    await ev((q) => setQualitySettings(q), args.quality || 'medium');
    await frames(4);
    // the stage's intro over (display clock), and a short idle
    const settle = async () => {
        await page.waitForFunction(() => { const s = V23.stage._state(); return s.active && s.clip === 'idle' && s.fade >= 1 && s.idleT > 2.2 && s.beat === 0; }, null, { timeout: 240000, polling: 100 });
        await frames(2);
    };
    // a software-rendered frame at 1920x1080 x2 can take many seconds: generous screenshot timeouts
    // each saved shot logs the stage pass's rect (CSS px), so the stage region can be measured in the image
    const shot = async (name) => {
        await page.screenshot({ path: path.join(OUT, name + '.png'), timeout: 300000 });
        const r = await ev(() => V23.stage._state().rect);
        console.log('saved', name, 'rect', JSON.stringify(r));
    };
    const resize = async (w, h) => { await page.setViewportSize({ width: w, height: h }); await frames(3); };
    for (const [w, h] of (args['fx-only'] ? [] : VIEWS)) {
        await resize(w, h);
        for (const id of AGENTS) {
            // the main menu shows the active agent
            await ev((id) => { agentSystem.selectAgent(id); }, id);
            await frames(2);
            await ev(() => { if (!mainMenu.open) mainMenu.show('start'); mainMenu.setView('main'); });
            await settle();
            await shot(`${w}x${h}-menu-${id}`);
            await ev((id) => { mainMenu.openAgentSelect(); tacticalDirector.inspectAgentInPicker(id); }, id);
            await settle();
            await shot(`${w}x${h}-select-${id}`);
            await ev(() => tacticalDirector.toggleAgentPicker(false));
            await frames(2);
        }
    }
    // play: Lock In from Agent Select starts the game; then the in-game G picker per view
    await ev(() => { mainMenu.openAgentSelect(); tacticalDirector.lockInPickerAgent('jett'); });
    await frames(3);
    for (const [w, h] of (args['fx-only'] ? [] : VIEWS)) {
        await resize(w, h);
        for (const id of AGENTS) {
            await ev((id) => { if (!game.agentPickerOpen) tacticalDirector.toggleAgentPicker(true); tacticalDirector.inspectAgentInPicker(id); }, id);
            await settle();
            await shot(`${w}x${h}-ingame-${id}`);
        }
        await ev(() => tacticalDirector.toggleAgentPicker(false));
        await frames(2);
    }
    if (args.fx) {
        await resize(VIEWS[0][0], VIEWS[0][1]);
        for (const id of AGENTS) {
            await ev(() => { if (!game.agentPickerOpen) tacticalDirector.toggleAgentPicker(true); });
            // the intro at 0.2, 0.5 and 1.0 s: highlighted again from another agent, then held on the ticked clock
            for (const at of [0.2, 0.5, 1.0]) {
                const info = await ev(([id, at]) => {
                    tacticalDirector.inspectAgentInPicker(AGENT_ORDER.find((x) => x !== id));
                    V23.stage._manual(true);
                    tacticalDirector.inspectAgentInPicker(id);
                    for (let t = 0; t < at - 1e-9; t += 1 / 60) V23.stage._step(1 / 60);
                    const s = V23.stage._state();
                    return { clip: s.clip, clipT: s.clipT, rift: s.rift, turn: s.riftYaw, sparks: s.sparks, rect: s.rect };
                }, [id, at]);
                await frames(2);
                await shot(`${id}-intro-${at}`);
                const r = info.rect;
                await page.screenshot({ path: path.join(OUT, `${id}-intro-${at}-stage.png`), clip: { x: r.x, y: r.y, width: r.w, height: r.h }, timeout: 300000 });
                console.log(id, 'intro', at, JSON.stringify(info));
                await ev(() => V23.stage._manual(false));
            }
            await ev((id) => tacticalDirector.inspectAgentInPicker(id), id);
            await settle();
            for (const slot of ['c', 'q', 'e', 'x']) {
                // the ticked clock: start the preview, step the stage to its FX peak, hold it there for the screenshot
                const info = await ev(([slot]) => {
                    V23.stage._manual(true);
                    V23.stage.preview(slot);
                    const p = V23.stage._state().preview;
                    let t = 0;
                    while (t < p.peak) { V23.stage._step(1 / 60); t += 1 / 60; }
                    const s = V23.stage._state();
                    return { recipe: s.preview && s.preview.recipe, impact: s.preview && s.preview.impact, t: s.preview && s.preview.t, peak: p.peak, busy: s.busy, rect: s.rect };
                }, [slot]);
                await frames(2);
                await shot(`${id}-fx-${slot}`);
                const r = info.rect;
                await page.screenshot({ path: path.join(OUT, `${id}-fx-${slot}-stage.png`), clip: { x: r.x, y: r.y, width: r.w, height: r.h }, timeout: 300000 });
                console.log(id, slot, JSON.stringify(info));
                // the rest of the preview on the ticked clock too (software frames at this size take seconds each)
                await ev(() => { for (let i = 0; i < 400 && V23.stage._state().preview; i++) V23.stage._step(1 / 60); V23.stage._manual(false); });
            }
        }
        await ev(() => tacticalDirector.toggleAgentPicker(false));
    }
    const prog = await ev(() => [renderer.info.programs.length, perfTelemetry.programWatermark, perfTelemetry.firstUseStalls]);
    console.log('programs', prog.join(' / '), 'errors', errors.length ? errors : 'none');
    await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
