#!/usr/bin/env node
'use strict';
// V2.4 world shots (a tool, not a test): before and after pictures of every map from the same camera positions.
// Each build is loaded in its own page; the frame loop is stopped, bots are taken out and the gun is hidden, then every
// view is drawn from a fixed eye point taken from the map's plan (spawn, sites, an upward view, an overview).
// Writes <out>/<map>/<view>-<build>.png and one side-by-side sheet per map, <out>/<map>.png (A left, B right).
//
// Usage (from the repository root): NODE_PATH=tests/node_modules node tests/tools/world-shots.js --out <dir>
//   [--a 'archive/versions/(V2.3) valorant-fps.html'] [--b 'archive/versions/(V2.4) valorant-fps.html'] [--b none] [--quality high] [--size 640x360]
//   [--dpr 1] [--maps ascent,bind] [--views spawn,aSite] [--atmos daylight] [--js '<code run in each page after boot>']
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const REPO = path.resolve(__dirname, '..', '..');
const THREE_JS = fs.readFileSync(require.resolve('three/build/three.min.js'));
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];

const args = {};
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith('--')) { const n = process.argv[i + 1]; if (n === undefined || n.startsWith('--')) args[a.slice(2)] = true; else { args[a.slice(2)] = n; i++; } } }
if (args.help) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 10).join('\n')); process.exit(0); }
const OUT = path.resolve(args.out || 'world-shots');
const BUILDS = [args.a || 'archive/versions/(V2.3) valorant-fps.html', args.b || 'archive/versions/(V2.4) valorant-fps.html'].filter((b) => b !== 'none');
const DPR = +(args.dpr || 1);
const [W, H] = String(args.size || '640x360').split('x').map(Number);
const MAPS = String(args.maps || 'ascent,bind,haven,icebox,lotus,split,skyline').split(',');
const QUALITY = args.quality || 'high';
const ATMOS = args.atmos || '';
const ONLY = args.views ? String(args.views).split(',') : null;

async function shoot(browser, file) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.addInitScript(() => { window.__skipMainMenu = true; });
    await page.route('https://cdnjs.cloudflare.com/**', (r) => r.fulfill({ body: THREE_JS, contentType: 'application/javascript' }));
    await page.route((url) => !url.href.startsWith('file:') && !url.href.startsWith('https://cdnjs.cloudflare.com'), (r) => r.abort());
    await page.goto('file://' + path.resolve(REPO, file), { timeout: 300000 });
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 300000 });
    await page.evaluate(([q, atmos, js]) => {
        Element.prototype.requestPointerLock = function () {}; document.exitPointerLock = function () {};
        setQualitySettings(q);
        if (atmos) { game.userSettings.atmosphereMode = atmos; settingsManager.applyAtmosphereTheme(); }
        if (js) (0, eval)(js);
    }, [QUALITY, ATMOS, args.js || '']);
    const f0 = await page.evaluate(() => frameIndex);
    await page.waitForFunction((f0) => frameIndex >= f0 + 12, f0, { timeout: 180000, polling: 50 });
    const result = {};
    for (const map of MAPS) {
        // a few real frames on the new map (staged builders, world kits), then a still world
        await page.evaluate((map) => { if (game.mapPreset !== map) tacticalDirector.cycleMapPreset(map); }, map);
        const f1 = await page.evaluate(() => frameIndex);
        await page.waitForFunction((f1) => frameIndex >= f1 + 20, f1, { timeout: 180000, polling: 50 });
        result[map] = await page.evaluate((ONLY) => {
            const raf = window.requestAnimationFrame;
            window.requestAnimationFrame = () => 0;
            for (const e of enemyObjects) { e.isActive = false; e.hit = true; e.renderActive = false; if (e.broadKeys) actorBroadphase.remove(e); }
            packEnemyBatches();
            try { tacticalEnhancements.toggleWingmanAI(false); } catch (e) {}
            weaponGroup.visible = false;
            if (typeof playerBody !== 'undefined' && playerBody.group) playerBody.group.visible = false;
            const P = MAP_PRESETS[game.mapPreset].plan;
            const c = (r) => [(r[0] + r[1]) / 2, (r[2] + r[3]) / 2];
            const [sx, sz] = c(P.atkSpawn), [ax, az] = c(P.aSite), [bx, bz] = c(P.bSite);
            const views = [
                ['spawn', sx - 3, 1.7, sz, -Math.PI / 2, 0.06],
                ['aSite', P.aSite[0] + 1.5, 1.7, az, -Math.PI / 2, 0.05],
                ['aSiteUp', ax, 1.7, P.aSite[3] - 1.5, 0, 0.42],
                ['bSite', bx, 1.7, P.bSite[2] + 1.5, Math.PI, 0.18],
                ['overview', -44, 30, 44, -Math.PI / 4, -0.5]
            ].filter((v) => !ONLY || ONLY.includes(v[0]));
            const out = [];
            const now = performance.now();
            for (const v of views) {
                camera.position.set(v[1], v[2], v[3]);
                camera.rotation.set(v[5], v[4], 0, 'YXZ');
                camera.updateMatrixWorld();
                skyDome.position.copy(camera.position); skyDome.updateMatrix();
                if (typeof V24 !== 'undefined' && V24.world && V24.world.update) V24.world.update(0.016, now);
                if (renderer.shadowMap.enabled && !shadowManager.suspended) renderer.shadowMap.needsUpdate = true;
                renderer.setRenderTarget(null);
                if (typeof ultraPost !== 'undefined' && ultraPost.active) ultraPost.render(now);
                else if (postFX.enabled) postFX.render(now);
                else { renderer.setClearColor(scene.background, 1); renderer.clear(); renderer.render(scene, camera); }
                out.push([v[0], renderer.domElement.toDataURL('image/png')]);
            }
            const info = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, programs: renderer.info.programs.length, watermark: perfTelemetry.programWatermark };
            if (typeof V24 !== 'undefined' && V24.world && V24.world.info) { info.world = V24.world.info(); const a = V24.world.audit(); info.audit = { items: a.items, rejected: a.rejected, violations: a.violations, reasons: a.reasons }; }
            window.requestAnimationFrame = raf;
            requestAnimationFrame(animate);
            return { out, info };
        }, ONLY);
    }
    await ctx.close();
    return { result, errors };
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: LAUNCH_ARGS });
    const all = [];
    for (const b of BUILDS) { console.log('shooting', b); all.push(await shoot(browser, b)); }
    const report = { builds: BUILDS, quality: QUALITY, size: [W, H], maps: {}, errors: all.map((r) => r.errors) };
    const sheetPage = await (await browser.newContext()).newPage();
    for (const map of MAPS) {
        const dir = path.join(OUT, map);
        fs.mkdirSync(dir, { recursive: true });
        const rows = all[0].result[map].out.map(([name], k) => [name].concat(all.map((r) => r.result[map].out[k][1])));
        for (const row of rows) row.slice(1).forEach((src, i) => fs.writeFileSync(path.join(dir, `${row[0]}-${i ? 'b' : 'a'}.png`), Buffer.from(src.split(',')[1], 'base64')));
        const sheet = await sheetPage.evaluate(async (rows) => {
            const cols = rows[0].length - 1;
            const imgs = await Promise.all(rows.flatMap((r) => r.slice(1)).map((src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; })));
            const w = imgs[0].width, h = imgs[0].height, cv = document.createElement('canvas');
            cv.width = cols * (w + 6); cv.height = rows.length * (h + 6);
            const g = cv.getContext('2d');
            g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height);
            rows.forEach((r, k) => { for (let i = 0; i < cols; i++) g.drawImage(imgs[k * cols + i], i * (w + 6), k * (h + 6), w, h); });
            return cv.toDataURL('image/png');
        }, rows);
        fs.writeFileSync(path.join(OUT, map + '.png'), Buffer.from(sheet.split(',')[1], 'base64'));
        report.maps[map] = all.map((r) => r.result[map].info);
        console.log(map, JSON.stringify(report.maps[map]));
    }
    fs.writeFileSync(path.join(OUT, 'world-shots.json'), JSON.stringify(report, null, 1));
    console.log('errors', JSON.stringify(report.errors).slice(0, 600));
    await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
