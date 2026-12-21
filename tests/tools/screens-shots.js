#!/usr/bin/env node
'use strict';
// V2.3 (WP9): screenshots of the killcam identity, the death recap and the MVP card (a tool, not a test).
// One boot of the V2.3 build (GAME_FILE to override) at deviceScaleFactor 2, Medium quality, Wave mode on Ascent, bots
// frozen in place, wingmen off. It plays at 480x270 (SwiftShader frames at 1920x1080 x2 take seconds, longer than the
// kill cam's window) and each shot holds the frame and is taken at every size (default 1920x1080 and 480x270):
//   bot A is the killer drawn as Omen, bot B is drawn as Sage, then dies and respawns as Brimstone (another archetype)
//   inside the killcam's window; you switch to Sage before the death, then to Omen while dead (the ghost stays Sage).
// Shots (<out>/<name>-<w>x<h>.png):
//   killcam-before   a replay frame before B's respawn (A as Omen, B as Sage with their kits, the ghost)
//   killcam-after    a replay frame after it (B as Brimstone with the recorded new kit, colours and scale)
//   killcam-ghost    the slow-motion finish (your agent's world LOD toppling)
//   recap            the death recap element during the kill cam
//   recap-off        the whole screen with the kill cam off (Wave): the recap outside a replay, two sources
//   mvp              the round MVP card (the DOM card: V23.stage.renderPose is WP3's)
//   mvp-cell         the same card with renderPose answering true (layout only: the clear cell WP3's pose draws into),
//                    its round ended at the first size; the round card's cell is hidden at the compact size, so the
//                    resize to 480x270 hides the pose and shows the DOM card alone
//   recap-post       the whole screen in a Match post-round lost to a bot, after the kill cam's clip: the recap beside
//                    V2.2's round MVP card
// Usage: NODE_PATH=tests/node_modules node tests/tools/screens-shots.js [--out <dir>] [--sizes 1920x1080,480x270]
//        [--only killcam|mvp]
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const REPO = path.resolve(__dirname, '..', '..');
const GAME = path.resolve(REPO, process.env.GAME_FILE || 'archive/versions/(V2.3) valorant-fps.html');
const THREE_JS = fs.readFileSync(require.resolve('three/build/three.min.js'));
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = path.resolve(arg('out', path.join(REPO, 'tests', 'out', 'screens')));
const SIZES = arg('sizes', '1920x1080,480x270').split(',').map((s) => s.split('x').map(Number));
const ONLY = arg('only', null);

async function shoot(browser) {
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
    await page.evaluate(() => setQualitySettings('medium'));
    await frames(12);
    const tag = 'all';
    // every size: resize, let the game lay out and draw, then shoot (the held frame stays put)
    const snap = async (name, el) => {
        for (const [w, h] of SIZES) {
            await page.setViewportSize({ width: w, height: h });
            await frames(3);
            const file = path.join(OUT, `${name}-${w}x${h}.png`);
            if (el) await (await page.$(el)).screenshot({ path: file, timeout: 600000 }); else await page.screenshot({ path: file, timeout: 600000 });
            console.log('saved', file);
        }
        await page.setViewportSize({ width: 480, height: 270 });
        await frames(2);
    };
    if (ONLY !== 'mvp') await killcam(page, frames, snap);
    if (ONLY !== 'mvp') await recapOff(page, frames, snap);
    if (ONLY !== 'killcam') await mvps(page, frames, snap);
    if (ONLY !== 'killcam') await recapPost(page, frames, snap);
    const prog = await page.evaluate(() => [renderer.info.programs.length, perfTelemetry.programWatermark, perfTelemetry.firstUseStalls]);
    console.log(tag, 'programs', prog, 'errors', errors);
    await ctx.close();
}

async function killcam(page, frames, snap) {
    const tag = 'all';
    // the scene: two bots in front of you, frozen
    await page.evaluate(() => {
        window.updateEnemies = () => {};
        tacticalEnhancements.toggleWingmanAI(false);   // no wingman shoots the frozen bots
        // hold a replay frame: the clip's time stays at __holdPt (its real-time step is zero), slow motion as recorded
        const bf = replayDirector.beginFrame;
        replayDirector.beginFrame = function (now) { if (window.__holdPt != null && this.clip) { this.pt = __holdPt; this.lastReal = now; } return bf.call(this, now); };
        const L = enemyObjects.filter((x) => x.isActive && !x.hit);
        const p = characterController.position;
        const [a, b] = L;
        window.__a = a; window.__b = b;
        a.mesh.position.set(p.x + 3.5, 0, p.z - 8.5); a.mesh.rotation.set(0, Math.atan2(-3.5, 8.5) + Math.PI, 0);
        b.mesh.position.set(p.x - 1.4, 0, p.z - 4.6); b.mesh.rotation.set(0, Math.PI * 0.85, 0);
        for (const e of [a, b]) { e.poseDirty = true; syncEnemyBroadphase(e); }
        const force = (e, id) => { e.agentId = id; e.lookIdx = AGENT_ORDER.indexOf(id); e.colorDirty = true; };
        force(a, 'omen'); force(b, 'sage');
        agentSystem.selectAgent('sage');
    });
    await page.waitForFunction(() => replayRec.count > 3 && replayRec.newest() - replayRec.oldest() > 2600, null, { timeout: 120000 });
    await page.evaluate(() => {
        damageEnemyActor(__a, 12, performance.now(), Date.now(), 'Vandal', 'torso');
        damageEnemyActor(__a, 5, performance.now(), Date.now(), 'Vandal', 'head');
        damageEnemyActor(__b, 9999, performance.now(), Date.now(), 'Vandal', 'head');
    });
    await page.waitForTimeout(700);
    await page.evaluate(() => {
        const b = __b, p = characterController.position;
        activateEnemy(b, p.x - 1.4, 0, p.z - 4.6, 'sniper');
        b.mesh.rotation.set(0, Math.PI * 0.85, 0);
        b.agentId = 'brimstone'; b.lookIdx = AGENT_ORDER.indexOf('brimstone'); b.colorDirty = true; b.poseDirty = true;
        window.__respawnAt = performance.now();
    });
    await page.waitForFunction(() => replayRec.newest() - __respawnAt > 1400, null, { timeout: 60000 });
    await page.evaluate(() => {
        game.shield = 25;
        for (let i = 0; i < 10 && game.health > 0; i++) takeDamage(22, __a.mesh.position, { enemy: __a, weapon: V23.replay.weaponLabel(__a) });
        agentSystem.selectAgent('omen');   // while dead: the ghost stays your agent at death
    });
    await page.waitForFunction(() => !!replayDirector.clip, null, { timeout: 30000 });
    // hold the clip at chosen times (the frame's own pass draws it)
    const hold = async (t) => {
        await page.evaluate((t) => { window.__holdPt = t; }, t);
        await frames(4);
    };
    const T = await page.evaluate(() => ({ respawn: __respawnAt, death: replayDirector.clip.deathT, from: replayDirector.clip.from }));
    await hold(Math.max(T.from + 50, T.respawn - 250));
    await snap('killcam-before');
    await hold(T.respawn + 500);
    await snap('killcam-after');
    await hold(T.death + 300);   // the clip ends at deathT + 350
    await snap('killcam-ghost');
    await snap('recap', '#death-recap');
    const info = await page.evaluate(() => ({ stats: V23.replay._stats, lod: V23.replay._state.ghost.agentId, recap: document.getElementById('death-recap').innerText, tag: (document.querySelector('.replay-agent') || {}).innerText }));
    console.log(tag, JSON.stringify(info));
    await page.evaluate(() => { window.__holdPt = null; replayDirector.skip(); });
    await page.waitForFunction(() => !replayDirector.clip && game.health > 0, null, { timeout: 60000 });
}

// the kill cam off (Wave): the respawn's V2.2 callback is held while the recap is shot, then run
async function recapOff(page, frames, snap) {
    await page.evaluate(() => {
        game.userSettings.killCam = false;
        window.__ar = replayDirector.afterReplays;
        replayDirector.afterReplays = function (fn) { window.__heldRespawn = fn; };
        game.shield = 25;
        takeDamage(9, __a.mesh.position, { label: 'Incendiary Mortar' });
        for (let i = 0; i < 10 && game.health > 0; i++) takeDamage(22, __a.mesh.position, { enemy: __a, weapon: V23.replay.weaponLabel(__a) });
    });
    await page.waitForFunction(() => { const el = document.getElementById('death-recap'); return el.classList.contains('visible') && getComputedStyle(el).opacity === '1' && el.getAnimations().length === 0; }, null, { timeout: 30000 });
    await snap('recap-off');
    console.log('recap-off', JSON.stringify(await page.evaluate(() => document.getElementById('death-recap').innerText)));
    await page.waitForFunction(() => typeof __heldRespawn === 'function', null, { timeout: 30000 });
    await page.evaluate(() => { replayDirector.afterReplays = __ar; game.userSettings.killCam = true; const fn = __heldRespawn; window.__heldRespawn = null; replayDirector.afterReplays(fn); });
    await page.waitForFunction(() => game.health === 100, null, { timeout: 60000 });
}

// a Match round lost to a bot: the kill cam plays (skipped once it has started), then the held post-round with the recap
// and V2.2's round MVP card
async function recapPost(page, frames, snap) {
    await page.evaluate(() => { clearInterval(window.__god); window.__god = null; replayDirector.stop(); if (matchMode.phase === 'post') matchMode.phaseEndsAt = performance.now(); });
    await page.waitForFunction(() => { replayDirector.stop(); if (matchMode.phase === 'post' || matchMode.phase === 'buy') matchMode.phaseEndsAt = performance.now(); return matchMode.phase === 'live'; }, null, { timeout: 60000, polling: 200 });
    await page.evaluate(() => {
        const p = characterController.position, e = enemyObjects.find((x) => x.isActive && !x.hit);
        e.mesh.position.set(p.x + 2, 0, p.z - 7); e.poseDirty = true; syncEnemyBroadphase(e);
        damageEnemyActor(e, 12, performance.now(), Date.now(), 'Vandal', 'torso');
        damageEnemyActor(e, 8, performance.now(), Date.now(), 'Vandal', 'head');
        window.__start0 = V23.replay._stats.startAt;
        game.shield = 25;
        takeDamage(9, e.mesh.position, { label: 'Incendiary Mortar' });
        for (let i = 0; i < 12 && game.health > 0; i++) takeDamage(22, e.mesh.position, { enemy: e, weapon: V23.replay.weaponLabel(e) });
        matchMode.phaseEndsAt = performance.now() + 600000;
    });
    await page.waitForFunction(() => { if (replayDirector.clip) { replayDirector.skip(); return false; } return V23.replay._stats.startAt !== __start0 && !replayDirector.busy(); }, null, { timeout: 60000, polling: 100 });
    await page.evaluate(() => { clearTimeout(replayDirector._mvpT); document.getElementById('round-mvp').classList.add('visible'); });
    await page.waitForFunction(() => { const el = document.getElementById('death-recap'); return el.classList.contains('visible') && getComputedStyle(el).opacity === '1' && el.getAnimations().length === 0; }, null, { timeout: 30000 });
    await snap('recap-post');
    console.log('recap-post', JSON.stringify(await page.evaluate(() => ({ recap: document.getElementById('death-recap').innerText, mvp: document.getElementById('round-mvp').innerText, phase: matchMode.phase }))));
}

async function mvps(page, frames, snap) {
    await page.evaluate(() => { window.updateEnemies = () => {}; tacticalEnhancements.toggleWingmanAI(false); });
    // a won Match round: the MVP card
    const mvp = async (name, posed) => {
        await page.evaluate((posed) => {
            if (posed) { window.__rp = V23.stage.renderPose; V23.stage.renderPose = function () { return true; }; }
            if (game.gameMode !== 'match') tacticalDirector.setGameMode('match');
            else { replayDirector.stop(); matchMode.phaseEndsAt = performance.now(); }
            window.__god = window.__god || setInterval(() => { if (game.health > 0) { game.health = 100; game.shield = 50; } }, 30);
            matchMode.phaseEndsAt = performance.now();
        }, posed);
        await page.waitForFunction(() => { if (matchMode.phase === 'buy') matchMode.phaseEndsAt = performance.now(); return matchMode.phase === 'live'; }, null, { timeout: 60000, polling: 200 });
        // the posed card's round ends at the first (large) size: the round card's cell is hidden at the compact size
        // (520 px wide or 300 px tall and less), so placed there it shows the DOM card alone
        if (posed) { const [w, h] = SIZES[0]; await page.setViewportSize({ width: w, height: h }); await frames(2); }
        await page.evaluate(() => {
            const alive = enemyObjects.filter((x) => x.isActive && !x.hit);
            damageEnemyActor(alive[0], 9999, performance.now(), Date.now(), 'Vandal', 'head');
            for (const e of alive.slice(1)) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Vandal', 'torso');
            replayDirector.stop();
            // the card and the post-round held in the same call (at 1920x1080 x2 a frame can outlast the 4.5 s post-round)
            if (matchMode.phase === 'post') { clearTimeout(replayDirector._mvpT); matchMode.phaseEndsAt = performance.now() + 600000; }
        });
        await page.waitForFunction(() => document.getElementById('round-mvp').classList.contains('visible'), null, { timeout: 30000 });
        // the card and the post-round pause stay up for the shots (frames at 1920x1080 x2 take seconds)
        await page.evaluate(() => { clearTimeout(replayDirector._mvpT); matchMode.phaseEndsAt = performance.now() + 600000; });
        await page.waitForTimeout(400);
        await snap(name);
        console.log(name, JSON.stringify(await page.evaluate(() => ({ mvp: V23.replay._state.lastMvp, pose: V23.replay._state.lastPose && Object.assign({}, V23.replay._state.lastPose, { host: undefined, cell: undefined }), text: document.getElementById('round-mvp').innerText }))));
        await page.evaluate((posed) => { if (posed) V23.stage.renderPose = __rp; document.getElementById('round-mvp').classList.remove('visible'); replayDirector.stop(); matchMode.phaseEndsAt = performance.now(); }, posed);
    };
    await mvp('mvp', false);
    try {
        await page.waitForFunction(() => { replayDirector.stop(); if (matchMode.phase === 'post') matchMode.phaseEndsAt = performance.now(); return matchMode.round >= 2 && matchMode.phase !== 'post'; }, null, { timeout: 60000, polling: 200 });
    } catch (e) {
        console.log('state', JSON.stringify(await page.evaluate(() => ({ phase: matchMode.phase, round: matchMode.round, ends: matchMode.phaseEndsAt - performance.now(), busy: replayDirector.busy(), mode: game.gameMode, health: game.health, frame: frameIndex, active: matchMode.active }))));
        throw e;
    }
    await mvp('mvp-cell', true);
}

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    const browser = await chromium.launch({ args: LAUNCH_ARGS });
    try { await shoot(browser); } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
