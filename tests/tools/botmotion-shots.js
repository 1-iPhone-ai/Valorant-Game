#!/usr/bin/env node
'use strict';
// V2.3 (WP7): bot motion screenshots (a tool, not a test). One boot of the V2.3 build (GAME_FILE to override) at
// deviceScaleFactor 2 (480x270 CSS pixels, the canvas drawn at 960x540), Medium quality, Wave on Ascent, Agent Identity
// on. The game's frame loop is stopped after boot; each shot poses the bots, steps the sim by hand and draws the scene
// once with a fixed camera (shadows refreshed) at the page's device pixel ratio, and the canvas is read back in the same
// task (toDataURL: the drawing buffer as drawn, 960x540; a Playwright screenshot would wait for frames the stopped loop
// no longer makes).
//   deaths: each of the 5 death styles (fallAway, kneeCrumple, backSnap, spinDrop, sideSlump) at 4 key moments (the
//           first 0.2 s, mid-fall, lying, dissolving with embers), in the classic look (Enhanced Animations off) and with
//           Enhanced Animations on: <out>/deaths/<path>-<n>-<style>-<moment>.png, and one contact sheet per path
//           (<out>/deaths/sheet-<path>.png: rows the styles, columns the moments)
//   poses:  Enhanced Animations on: Sage (armored) and Omen (standard) bots in their windups (load, release, follow-through)
//           and at rest (their idle styles), and codes 7-11 on a standard bot: <out>/poses/*.png and sheet-poses.png
// Usage: NODE_PATH=tests/node_modules node tests/tools/botmotion-shots.js [--out <dir>] [--only deaths|poses] [--color red]
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const REPO = path.resolve(__dirname, '..', '..');
const GAME = path.resolve(REPO, process.env.GAME_FILE || 'archive/versions/(V2.3) valorant-fps.html');
const THREE_JS = fs.readFileSync(require.resolve('three/build/three.min.js'));
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = path.resolve(arg('out', path.join(REPO, 'tests', 'out', 'botmotion')));
const ONLY = arg('only', null);
const COLOR = arg('color', 'red');

// first: bots frozen and silent, the wingmen off, every bot hazard ended (the game's frames then retire their looks)
const PREP = () => {
    window.updateEnemies = () => {};
    tacticalEnhancements.toggleWingmanAI(false);
    game.botAbilityAI = false;
    for (const h of tacticalDirector.botHazardsPool) { h.inUse = false; h.detonated = false; h.endTime = 0; h.group.visible = false; }
    for (const e of enemyObjects) { e.isActive = false; e.hit = true; e.renderActive = false; e.mesh.visible = false; }
};
const STAGE = () => {
    // the stage: the loop stopped, the HUD hidden; a bot is posed and drawn by hand
    window.requestAnimationFrame = () => 0;
    for (const el of document.body.children) if (el !== renderer.domElement && el.tagName !== 'SCRIPT') el.style.visibility = 'hidden';
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setSize(window.innerWidth, window.innerHeight);
    window.__cam = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
    window.__draw = (at, from) => {
        const cam = __cam;
        cam.position.set(from[0], from[1], from[2]); cam.lookAt(at[0], at[1], at[2]); cam.updateMatrixWorld();
        packEnemyBatches();
        for (const f of enemyFlashLights) f.object.visible = false;
        shadowManager.markEvent(); shadowManager.beforeRender(performance.now() + 1e5);
        // a new info frame: r128 uploads changed geometry attributes (instanceAnim2/3, instanceKit) once per info frame,
        // and the game, whose loop is stopped, resets it itself each frame
        renderer.info.reset();
        renderer.setRenderTarget(null);
        renderer.render(scene, cam);
        return renderer.domElement.toDataURL('image/png');
    };
    window.__only = (keep) => {
        for (const e of enemyObjects) if (keep.indexOf(e) < 0) { e.isActive = false; e.hit = true; e.renderActive = false; e.mesh.visible = false; }
        packEnemyBatches();
    };
    window.__force = (e, id) => { e.agentId = id; e.lookIdx = AGENT_ORDER.indexOf(id); e.colorDirty = true; };
    while (enemyObjects.length < 3) createEnemyActor('standard');
};

async function main() {
    fs.mkdirSync(path.join(OUT, 'deaths'), { recursive: true });
    fs.mkdirSync(path.join(OUT, 'poses'), { recursive: true });
    const browser = await chromium.launch({ args: LAUNCH_ARGS });
    const ctx = await browser.newContext({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.addInitScript(() => { window.__skipMainMenu = true; Element.prototype.requestPointerLock = function () {}; document.exitPointerLock = function () {}; });
    await page.route('https://cdnjs.cloudflare.com/**', (r) => r.fulfill({ body: THREE_JS, contentType: 'application/javascript' }));
    await page.route((url) => !url.href.startsWith('file:') && !url.href.startsWith('https://cdnjs.cloudflare.com'), (r) => r.abort());
    await page.goto('file://' + GAME, { timeout: 300000 });
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 300000 });
    const frames = async (n) => { const f0 = await page.evaluate(() => frameIndex); await page.waitForFunction(([f0, n]) => frameIndex >= f0 + n, [f0, n], { timeout: 120000, polling: 20 }); };
    await page.evaluate((c) => {
        setQualitySettings('medium');
        game.userSettings.agentIdentity = 'on'; V23.core.applySettings(game.userSettings, 'agentIdentity');
        game.userSettings.enemyHighlightColor = c; settingsManager.applyEnemyHighlightColor();
    }, COLOR);
    await frames(12);
    await page.evaluate(PREP);
    await frames(40);
    await page.evaluate(STAGE);
    const shot = async (file, url) => { fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64')); return file; };
    const sheets = {};
    const keep = (name, file, row, col, label) => { (sheets[name] = sheets[name] || []).push({ file, row, col, label }); };

    if (ONLY !== 'poses') {
        for (const ea of [false, true]) {
            const tag = ea ? 'ea' : 'classic';
            await page.evaluate((ea) => { enhancedAnim.set(ea); }, ea);
            for (let style = 0; style < 5; style++) {
                // a bot whose next death gets this style: a standard bot shown as Omen at the courtyard, you 6 m in front;
                // the generation is chosen so hash(slot, generation, zone, side) gives the style
                const info = await page.evaluate((style) => {
                    const e = enemyObjects[0];
                    __only([e]);
                    const P = characterController.position;
                    P.set(-11, 1.7, 10); characterController.prevSimPosition.copy(P);
                    let g = e.generation + 1;
                    const side = (bx, bz, th) => { const dx = bx - P.x, dz = bz - P.z, d = Math.hypot(dx, dz); return ((dx / d) * Math.cos(th) - (dz / d) * Math.sin(th)) >= 0 ? 1 : 0; };
                    const th = 0.35;
                    while (V23.bots._styleOf(e.slot, g, 1, side(-11, 4, th)) !== style) g++;
                    e.generation = g - 1;
                    activateEnemy(e, -11, 0, 4, 'standard');
                    e.mesh.rotation.set(0, th, 0);
                    __force(e, style % 2 ? 'sage' : 'omen');
                    e.hasSight = true; e.poseDirty = true;
                    for (let i = 0; i < 30; i++) { updateEnemyAnimation(1 / 60); gameTime += 1000 / 60; }
                    e.health = 1; e.armor = 0;
                    // the kill's game-side follow-ups are left out of the pictures: the last bot down would end the wave (a new
                    // wave reactivates the slot mid-death), and the kill rewards place markers on the spot
                    const td = tacticalDirector, keepFns = [td.onWaveEnemyKilled, td.registerKill, agentSystem.onActorEliminated];
                    td.onWaveEnemyKilled = td.registerKill = agentSystem.onActorEliminated = function () {};
                    try { damageEnemyActor(e, 999, performance.now(), Date.now(), 'Vandal', 'torso'); }
                    finally { [td.onWaveEnemyKilled, td.registerKill, agentSystem.onActorEliminated] = keepFns; }
                    window.__dying = e;
                    const a = actorAnimations.find((x) => x.actor === e && x.kind === 'topple');
                    return { gen: e.generation, style: a && a.v23 ? a.v23.name : 'none' };
                }, style);
                const moments = [['start', 12], ['mid', null], ['lying', null], ['dissolve', null]];
                // step to each moment: start = 12 ticks; mid = the angle past 0.7 rad; lying = lieT + 0.3 s; dissolve = lieT + 1.15 s
                let col = 0;
                for (const [m] of moments) {
                    const st = await page.evaluate((m) => {
                        const e = __dying, a = actorAnimations.find((x) => x.actor === e && x.kind === 'topple');
                        const tick = () => { stepActorAnimations(); updateEnemyAnimation(1 / 60); fxKit.update(1 / 60, performance.now()); gameTime += 1000 / 60; };
                        let n = 0;
                        const until = (f) => { while (a && !a.done && !f() && n < 600) { tick(); n++; } };
                        if (m === 'start') until(() => a.t >= 0.2);
                        else if (m === 'mid') until(() => a.angle >= 0.75 || a.lieT >= 0);
                        else if (m === 'lying') until(() => a.lieT >= 0 && a.t >= a.lieT + 0.3);
                        else until(() => a.lieT >= 0 && a.t >= a.lieT + 1.15);
                        const p = e.mesh.position;
                        const url = __draw([p.x, 0.5, p.z], [p.x + 3.9, 2.3, p.z + 3.3]);
                        return { url, t: a ? +a.t.toFixed(3) : -1, angle: a ? +a.angle.toFixed(3) : -1, lieT: a ? +(+a.lieT).toFixed(3) : -1, y: +p.y.toFixed(3), embers: V23.bots._motion.embers };
                    }, m);
                    const file = await shot(path.join(OUT, 'deaths', `${tag}-${style}-${info.style}-${m}.png`), st.url);
                    delete st.url;
                    keep('deaths-' + tag, file, style, col++, `${info.style} ${m} t=${st.t}`);
                    console.log(tag, info.style, m, JSON.stringify(st));
                }
                await page.evaluate(() => { const e = __dying; let n = 0; while (e.renderActive && n++ < 600) { stepActorAnimations(); fxKit.update(1 / 60, performance.now()); } respawnEnemy(e); });
            }
        }
    }

    if (ONLY !== 'deaths') {
        await page.evaluate(() => { enhancedAnim.set(true); });
        // Sage (armored: the mortar's two-hand channel) and Omen (standard: the smoke's underhand lob) windups and idles,
        // then codes 7-11 on one bot (variants: 7 overhand / lob, 9 tap / snap)
        const rows = [
            ['sage', 'armored', 8, 0], ['omen', 'standard', 7, 1], ['raze', 'rusher', 7, 0], ['cypher', 'sniper', 9, 0], ['chamber', 'sniper', 9, 1], ['killjoy', 'armored', 10, 0], ['omen', 'standard', 11, 0]
        ];
        let r = 0;
        for (const [id, arch, code, variant] of rows) {
            const phases = code === 11 ? [['dip', 1]] : [['rest', -1], ['load', 0.42], ['release', 0.56], ['follow', 0.8]];
            let col = 0;
            for (const [nm, ph] of phases) {
                const url = await page.evaluate(([id, arch, code, variant, ph]) => {
                    const e = enemyObjects[1];
                    __only([e]);
                    activateEnemy(e, -11, 0, 4, arch);
                    e.mesh.rotation.set(0, 0.5, 0);
                    __force(e, id);
                    // the values as BOTMOTION writes them, frozen through the replay override (packSlot draws eaRep)
                    if (!e.eaV) enhancedAnim._initState(e, e.mesh, e.slot);
                    const st = ['deliberate', 'coiled', 'bouncy', 'heavy', 'floaty', 'restless', 'poised', 'rhythmic'].indexOf(V23.core.resolve(id).idle.style) + 1;
                    const v = new Float32Array(12);
                    v[9] = 20 * st + 4.0;
                    if (ph >= 0) { v[6] = code + 0.99; v[7] = (code === 11 ? 0 : ph) + 2 * variant; }
                    v[3] = 0.05;
                    e.eaRep = v; e.eaRepOn = true; e.poseDirty = true;
                    const p = e.mesh.position;
                    const url = __draw([p.x, 1.05, p.z], [p.x + 2.6, 1.6, p.z + 2.6]);
                    e.eaRepOn = false;
                    return url;
                }, [id, arch, code, variant, ph]);
                const file = await shot(path.join(OUT, 'poses', `${id}-${code}${variant ? 'b' : ''}-${nm}.png`), url);
                keep('poses', file, r, col++, `${id} ${code}${variant ? 'b' : ''} ${nm}`);
            }
            r++;
        }
    }

    // contact sheets: drawn in the page from the PNGs (labels are tool output, not game art)
    for (const [name, list] of Object.entries(sheets)) {
        const data = list.map((x) => ({ src: 'data:image/png;base64,' + fs.readFileSync(x.file).toString('base64'), row: x.row, col: x.col, label: x.label }));
        const png = await page.evaluate(async (data) => {
            const imgs = await Promise.all(data.map((d) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = d.src; })));
            const w = imgs[0].width / 2, h = imgs[0].height / 2;
            const rows = Math.max(...data.map((d) => d.row)) + 1, cols = Math.max(...data.map((d) => d.col)) + 1;
            const c = document.createElement('canvas'); c.width = cols * w; c.height = rows * h;
            const g = c.getContext('2d');
            g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
            data.forEach((d, k) => { g.drawImage(imgs[k], d.col * w, d.row * h, w, h); g.fillStyle = '#fff'; g.font = '13px sans-serif'; g.fillText(d.label, d.col * w + 6, d.row * h + 16); });
            return c.toDataURL('image/png').split(',')[1];
        }, data);
        const file = path.join(OUT, name.startsWith('deaths') ? 'deaths' : 'poses', 'sheet-' + name + '.png');
        fs.writeFileSync(file, Buffer.from(png, 'base64'));
        console.log('sheet', file);
    }
    const prog = await page.evaluate(() => [renderer.info.programs.length, perfTelemetry.programWatermark, perfTelemetry.firstUseStalls, V23.bots._motion]);
    console.log('programs', JSON.stringify(prog), 'errors', JSON.stringify(errors));
    await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
