#!/usr/bin/env node
'use strict';
// V2.3 arena shots (a tool, not a test): before and after pictures of Ascent's chokes and doorways (design 11, WP11's
// acceptance). Each view is drawn twice in one still frame: 'off' with V23.arena.enabled false (V2.2's picture: same.js
// 'views' proves the two equal) and 'on' (the arena polish), at Medium, High and Competitive (Medium, Competitive
// atmosphere). The game's own frame loop is stopped first, the bots are taken out and the gun is hidden, so only the
// setting differs between a pair. Writes <out>/<tier>/<view>-off.png, -on.png and a side-by-side sheet <out>/<tier>.png.
//
// Usage (from the repository root): NODE_PATH=tests/node_modules node tests/tools/arena-shots.js --out <dir>
//   [--file 'archive/versions/(V2.3) valorant-fps.html'] [--dpr 2] [--size 640x360] [--tiers medium,high,competitive] [--views aMain,mid]
// A last pair ('marks', kept unless --views leaves it out) shows a frost and a scorch mark placed through V23.arena.mark in A main.
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const REPO = path.resolve(__dirname, '..', '..');
const THREE_JS = fs.readFileSync(require.resolve('three/build/three.min.js'));
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];

const args = {};
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith('--')) { const n = process.argv[i + 1]; if (n === undefined || n.startsWith('--')) args[a.slice(2)] = true; else { args[a.slice(2)] = n; i++; } } }
if (args.help) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 11).join('\n')); process.exit(0); }
const OUT = path.resolve(args.out || 'arena-shots');
const FILE = path.resolve(REPO, args.file || 'archive/versions/(V2.3) valorant-fps.html');
const DPR = +(args.dpr || 2);
const [W, H] = String(args.size || '640x360').split('x').map(Number);
const TIERS = String(args.tiers || 'medium,high,competitive').split(',');
// [name, eye x, y, z, yaw, pitch]: yaw 0 looks along -z, -PI/2 along +x
const VIEWS = [
    ['aMain', -31, 1.7, -37, -Math.PI / 2, -0.04],          // A main's arch from the attackers' side
    ['aMainSite', -11, 1.7, -36.5, Math.PI / 2, -0.04],      // the same arch from the site end of the lane
    ['mid', -26, 1.7, 4, -Math.PI / 2, -0.04],               // mid's arch
    ['aDoorW', -13, 1.7, -37.5, -Math.PI / 2, -0.03],       // A site's west door from the lane
    ['aDoorE', 5, 1.7, -31, -Math.PI / 2, -0.03],            // A site's east door from the site
    ['aLink', 2.6, 1.7, -31, 2.5, -0.03],                     // the link door from A site
    ['courtN', 6, 1.7, -3, 0, 0.02],                         // the courtyard's north mouth
    ['courtW', -6, 1.7, 4, Math.PI / 2, 0.0],                // the courtyard's west mouth
    ['bMain', -11, 1.7, 37, Math.PI / 2, -0.04],             // B main's arch from the site end
    ['bDoorE', 5, 1.7, 31, -Math.PI / 2, -0.03]              // B site's east door from the site
].filter((v) => !args.views || String(args.views).split(',').includes(v[0]));

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: LAUNCH_ARGS });
    const errors = [];
    const report = { file: path.basename(FILE), dpr: DPR, size: [W, H], tiers: {} };
    for (const tier of TIERS) {
        const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
        const page = await ctx.newPage();
        page.on('pageerror', (e) => errors.push(tier + ': ' + e.message));
        await page.addInitScript(() => { window.__skipMainMenu = true; });
        await page.route('https://cdnjs.cloudflare.com/**', (r) => r.fulfill({ body: THREE_JS, contentType: 'application/javascript' }));
        await page.route((url) => !url.href.startsWith('file:') && !url.href.startsWith('https://cdnjs.cloudflare.com'), (r) => r.abort());
        await page.goto('file://' + FILE, { timeout: 300000 });
        await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 300000 });
        await page.evaluate((q) => {
            Element.prototype.requestPointerLock = function () {}; document.exitPointerLock = function () {};
            setQualitySettings(q);
        }, tier === 'competitive' ? 'medium' : tier);
        const f0 = await page.evaluate(() => frameIndex);
        await page.waitForFunction((f0) => frameIndex >= f0 + 12, f0, { timeout: 180000, polling: 50 });
        const shots = await page.evaluate(([tier, VIEWS, SKIP_MARKS]) => {
            // a still world: no frame loop, no bots, no wingmen, no gun, no HUD over the canvas
            window.requestAnimationFrame = () => 0;
            if (game.mapPreset !== 'ascent') rebuildMapPreset('ascent');
            for (const e of enemyObjects) { e.isActive = false; e.hit = true; e.renderActive = false; if (e.broadKeys) actorBroadphase.remove(e); }
            packEnemyBatches();
            try { tacticalEnhancements.toggleWingmanAI(false); } catch (e) {}
            weaponGroup.visible = false;
            if (tier === 'competitive') { game.userSettings.atmosphereMode = 'competitive'; settingsManager.applyAtmosphereTheme(); }
            const out = [], state = {};
            const draw = (v) => {
                camera.position.set(v[1], v[2], v[3]);
                camera.rotation.set(v[5], v[4], 0, 'YXZ');
                camera.updateMatrixWorld();
                if (renderer.shadowMap.enabled && !shadowManager.suspended) renderer.shadowMap.needsUpdate = true;
                renderer.setRenderTarget(null);
                renderer.clear();
                renderer.render(scene, camera);
                return renderer.domElement.toDataURL('image/png');
            };
            for (const v of VIEWS) {
                V23.arena.enabled = false; V23.arena.applyTier();
                const off = draw(v);
                V23.arena.enabled = true; V23.arena.applyTier();
                const on = draw(v);
                out.push([v[0], off, on]);
            }
            // a frost and a scorch mark (V23.arena.mark) in A main, from above; the decal batch packed by hand (no frame loop)
            if (!SKIP_MARKS) {
                const v = ['marks', -30, 3.4, -31.2, 0, -0.62];
                V23.arena.enabled = false; V23.arena.applyTier(); packDecalBatch();
                const off = draw(v);
                V23.arena.enabled = true; V23.arena.applyTier();
                state.marks = [V23.arena.mark(-31.6, -36.6, 'frost'), V23.arena.mark(-28.2, -37.4, 'scorch')];
                packDecalBatch();
                const on = draw(v);
                out.push([v[0], off, on]);
            }
            const st = V23.arena._state();
            state.arena = { on: st.on, tier: st.tier, comp: st.comp, medN: st.medN, highN: st.highN, highVisible: st.highVisible, tone: st.tone, floor: st.floor };
            state.canvas = [renderer.domElement.width, renderer.domElement.height];
            state.programs = [renderer.info.programs.length, perfTelemetry.programWatermark, perfTelemetry.firstUseStalls];
            return { out, state };
        }, [tier, VIEWS, !!args.views && !String(args.views).split(',').includes('marks')]);
        const dir = path.join(OUT, tier);
        fs.mkdirSync(dir, { recursive: true });
        for (const [name, off, on] of shots.out) {
            fs.writeFileSync(path.join(dir, name + '-off.png'), Buffer.from(off.split(',')[1], 'base64'));
            fs.writeFileSync(path.join(dir, name + '-on.png'), Buffer.from(on.split(',')[1], 'base64'));
        }
        // a sheet: off | on per row, at half size
        const sheet = await page.evaluate(async (rows) => {
            const imgs = await Promise.all(rows.flatMap((r) => [r[1], r[2]]).map((src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; })));
            const w = imgs[0].width / 2, h = imgs[0].height / 2, c = document.createElement('canvas');
            c.width = w * 2 + 6; c.height = rows.length * (h + 6);
            const g = c.getContext('2d');
            g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
            rows.forEach((r, k) => { g.drawImage(imgs[k * 2], 0, k * (h + 6), w, h); g.drawImage(imgs[k * 2 + 1], w + 6, k * (h + 6), w, h); });
            return c.toDataURL('image/png');
        }, shots.out);
        fs.writeFileSync(path.join(OUT, tier + '.png'), Buffer.from(sheet.split(',')[1], 'base64'));
        report.tiers[tier] = shots.state;
        console.log(tier, JSON.stringify(shots.state));
        await ctx.close();
    }
    report.errors = errors;
    fs.writeFileSync(path.join(OUT, 'arena-shots.json'), JSON.stringify(report, null, 1));
    console.log('errors', errors.length, errors.slice(0, 5));
    await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
