#!/usr/bin/env node
'use strict';
// V2.3 (WP8): a screenshot sequence of an agent-mode rusher (Bot Utility 'agent', design 10) winding up, throwing its
// flash at the corner it is heading for and pushing through that corner when the flash pops. A tool, not a test.
// One boot of the V2.3 build (GAME_FILE to override) at deviceScaleFactor 2, Medium quality, Wave on Ascent, one rusher,
// wingmen off. The game's own frame loop is stopped and play is stepped here, as the tests' __det driver does: 60 Hz
// ticks of game time (updateEnemies, updateEnemyAnimation, tacticalDirector.updateBotAbilities, updatePooledEffects)
// with performance.now, Date.now and Math.random fixed and a fixed clock base, so the run is the same every time. After
// the chosen ticks the world is drawn twice (each a new renderer info frame, so the poses Enhanced Animations and a
// windup write reach the GPU): from a vantage beside the corner (it sees the bot, the corner and the push) and from
// your eye (where the bot is out of sight until the push). The HUD is hidden for the run; the page is captured with
// the 3D canvas and the flash's screen wash (agentSystem's wash element) only. The wash fades over its 620 ms with a
// CSS transition on the real clock, which a stepped run cannot follow, so the tool holds the transition off and sets
// its opacity from the game time since the wash began (CSS ease-out, as the transition draws it): your eye frames show
// the wash as you would see it at that game time; the vantage frames never show it (it is your screen, not the world).
//   --orb-standin   while BOTMOTION's windup pose is a stub (WP7 lands it), show the windup with BOTKIT's windup-orb
//                   protocol (enemy.v23Orb, kit module 23 in the bot's right hand): V23.bots.windup is wrapped for this
//                   run only to set it from 0 < code, t < 1. Off by default; the files say which was used. (BOTKIT draws
//                   the orb only on a bot whose agent has a built look: on a stub look it shows nothing.)
//   --anim on|off   Enhanced Animations (game.userSettings.animDetail, through enhancedAnim.set; the game's default is
//                   off): BOTMOTION draws a windup's arm gesture with it on, the windup orb (kit module 23) with it off.
//                   Record the acceptance clip once with each: 'off' is what a player sees by default. V2.3 (lane, review
//                   1): the switch is made before Math.random is seeded: Enhanced Animations' first switch-on builds the
//                   wingmen's rigs (three.js uuids: 80 draws), which put an 'on' clip's seeded stream 80 draws ahead of an
//                   'off' one (its strafes differed from tick 1, its path from tick 130); now the two clips play the same
//                   game and differ only in the pose drawn.
//   --build-note s  a line saying where the build came from (for a scratch merge: the branches and commits merged);
//                   it goes into clip.json's build record with the file's own identity (below).
// The build: clip.json's 'build' names the game file the frames come from (its path, size, SHA-256 and git blob id,
// so `git rev-parse <commit or tree>:'archive/versions/(V2.3) valorant-fps.html'` can be compared with it) and, when the file sits in
// a git checkout, that checkout's HEAD, branch and whether the file equals HEAD's; the note above. The console prints it.
// The windup shown: clip.json's 'windupShown' says what the frames can show during the windup: 'gesture' (Enhanced
// Animations on and BOTMOTION's windup is not the WP1 stub), 'orb' (BOTKIT's windup orb, enemy.v23Orb, was on a tick
// into the windup), else 'none' (the tool warns: the clip then shows no windup).
// Your eye frames: one at the decision ('windup'), the throw, the pop, mid-push and after the push. The 'throw' frame is
// taken at the first frame after the release where the flash's orb is in your sight (a clear wall line from your eye
// to the orb and inside your view): from the release the orb is still in the bot's hand behind the wall. When it never
// is before the pop, there is no eye-throw.png and clip.json's eyeThrow says so.
// Output (<out>): NNN-<phase>-<ms>.png (the vantage; ms from the decision), bot-NNN-<phase>-<ms>.png (the windup and
// throw frames cropped to the bot, so the hand and its orb can be seen), eye-<phase>.png (your view) and clip.json (the
// build, the events, their game times and the positions, the wash's opacity in each eye frame, the orb's place and
// sight in each throw frame, the crops' boxes, the windup pose calls).
// Usage: NODE_PATH=tests/node_modules node tests/tools/bot-clip.js [--out <dir>] [--size 640x360] [--every 3]
//        [--orb-standin] [--anim on|off] [--quality medium] [--build-note <text>]
const path = require('path'), fs = require('fs'), crypto = require('crypto'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const REPO = path.resolve(__dirname, '..', '..');
const GAME = path.resolve(REPO, process.env.GAME_FILE || 'archive/versions/(V2.3) valorant-fps.html');
const THREE_JS = fs.readFileSync(require.resolve('three/build/three.min.js'));
const LAUNCH_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : d; };
const flag = (k) => process.argv.indexOf('--' + k) > 0;
if (flag('help')) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n')); process.exit(0); }
const OUT = path.resolve(arg('out', path.join(REPO, 'tests', 'out', 'bot-clip')));
const [W, H] = arg('size', '640x360').split('x').map(Number);
const EVERY = Math.max(1, +arg('every', 3));
const STANDIN = flag('orb-standin');
const QUALITY = arg('quality', 'medium');
const ANIM = arg('anim', null);
const NOTE = arg('build-note', null);

// The build the frames come from: the file's identity and, when it is in a git checkout, that checkout's state
function buildRecord(file) {
    const buf = fs.readFileSync(file);
    const rec = {
        file: path.basename(file), path: file, bytes: buf.length,
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
        // git's blob id (sha1 of 'blob <size>\0' + content): equal to `git rev-parse <rev>:<path>` for the same file
        blob: crypto.createHash('sha1').update('blob ' + buf.length + '\0').update(buf).digest('hex'),
        git: null, note: NOTE
    };
    const git = (args) => execFileSync('git', ['-C', path.dirname(file)].concat(args), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    try {
        const top = git(['rev-parse', '--show-toplevel']);
        const rel = path.relative(top, file);
        let headBlob = null;
        try { headBlob = git(['rev-parse', 'HEAD:' + rel]); } catch (e) { headBlob = null; }
        rec.git = { top, head: git(['rev-parse', 'HEAD']), branch: git(['rev-parse', '--abbrev-ref', 'HEAD']), path: rel, headBlob, equalsHead: headBlob === rec.blob };
    } catch (e) { rec.git = null; }
    return rec;
}
const BUILD = buildRecord(GAME);

// In the page: the stepped driver, the scene, the vantage and the event record
const PAGE = (anim) => {
    const S = window.__clip = { k: 0, events: [], T0: 0, el: 0, rows: [] };
    // V2.3 (lane, review 1): Enhanced Animations as asked, before the seeded numbers (its first switch-on builds the wingmen's
    // rigs: their uuids draw Math.random), so the stepped play is the same with it on and off (__scene's switch is then a
    // no-op)
    if (anim === 'on' || anim === 'off') { game.userSettings.animDetail = anim; enhancedAnim.set(anim === 'on'); }
    // the game's own frames stop (its next requestAnimationFrame is kept, never run): play is stepped from here
    window.requestAnimationFrame = () => 0;
    // the sound buffers made on first use take Math.random calls: made before the seeded numbers (as the tests do)
    const ctx = soundFX.ensureContext && soundFX.ensureContext();
    if (ctx) {
        soundFX._ensureReverb(ctx);
        if (!soundFX._noiseBuffer || soundFX._noiseBuffer.sampleRate !== ctx.sampleRate) {
            const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = b.getChannelData(0);
            for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
            soundFX._noiseBuffer = b;
        }
    }
    // a fixed clock base, past any real boot time: the float sums of the 60 Hz steps (and so the tick each timer lands
    // on) are then the same in every run (a base from the real clock moved the decision by a tick between runs)
    S.T0 = 1e8;
    if (performance.now() >= S.T0) throw new Error('the page has run longer than the clock base');
    let seed = 20221;
    performance.now = () => S.T0 + S.el;
    Date.now = () => 1.7e12 + S.T0 + S.el;
    Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    gameClock = S.T0; gameTime = S.T0;
    window.__tick = (n) => {
        for (let i = 0; i < n; i++) {
            game.health = 100; game.shield = 50; game.isDead = false;
            S.el += 1000 / 60;
            const now = S.T0 + S.el;
            gameClock = now; gameTime = now;
            updateEnemies(now, 1 / 60);
            updateEnemyAnimation(1 / 60);
            tacticalDirector.updateBotAbilities(1 / 60, gameNow());
            // the pooled effects' lifetimes, as the game's frame runs them (visual only): without it a bot's muzzle-flash
            // light (100 ms) stayed on to the end of the clip once the bot fired
            updatePooledEffects(now);
            S.k++;
            const e = S.e;
            if (e) {
                // every BOTUTIL event this tick (the pop and the push share one), from the newest back to the last seen
                const U = V23.util._stats.log, add = [];
                for (let j = U.length - 1; j >= 0 && U[j] !== S.lastLog; j--) add.unshift(U[j]);
                if (add.length) S.lastLog = add[add.length - 1];
                for (const q of add) if (q[1] === e.slot) S.events.push([S.k, q[0], q[2], +(q[3] - S.T0).toFixed(1)]);
                S.rows.push([S.k, +e.mesh.position.x.toFixed(3), +e.mesh.position.z.toFixed(3), e.botCast ? e.botCast.kind : '', e.aiState || '', e.dashUntil > gameNow() ? 1 : 0, e.hasSight ? 1 : 0]);
            }
        }
        return S.k;
    };
    // the scene: Wave on Ascent, wingmen off, every bot out but one rusher, out of your sight, whose route to you turns a
    // corner 3-10 m away that you can see (the bot-utility test's spot rule)
    window.__scene = (standin, anim) => {
        tacticalEnhancements.toggleWingmanAI(false);
        if (anim === 'on' || anim === 'off') { game.userSettings.animDetail = anim; enhancedAnim.set(anim === 'on'); }
        if (game.gameMode !== 'wave') tacticalDirector.setGameMode('wave');
        if (game.mapPreset !== 'ascent') rebuildMapPreset('ascent');
        for (const o of enemyObjects) { o.isActive = false; o.hit = true; o.renderActive = false; if (o.broadKeys) actorBroadphase.remove(o); }
        for (const h of tacticalDirector.botHazardsPool) { h.inUse = false; h.detonated = false; h.group.visible = false; }
        tacticalDirector.lastBotAbilityCastAt = 0;
        game.botAbilityAI = true;
        game.userSettings.botDifficulty = 'gold';
        game.userSettings.botUtility = 'agent';
        const L = mapLayout(), cc = characterController;
        cc.position.set(L.start.x, cc.standHeight, L.start.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        camera.position.copy(cc.position);
        camera.rotation.set(0, 0, 0, 'YXZ');
        V23.util.cancelWindups();
        const p = cc.position, eye = new THREE.Vector3(p.x, p.y - 0.2, p.z), tmp = [];
        let spot = null;
        for (let d = 10; d <= 18 && !spot; d += 1) for (let k = 0; k < 32 && !spot; k++) {
            const a = k * Math.PI / 16;
            const v = new THREE.Vector3(p.x + Math.sin(a) * d, 0, p.z - Math.cos(a) * d), w = v.clone();
            resolveEnemyMapCollision(w, 0.75);
            if (w.distanceTo(v) > 1e-6) continue;
            const t = new THREE.Vector3(v.x, 1.38, v.z);
            if (agentSystem.hasWallLineOfSight(eye, t, eye.distanceTo(t))) continue;
            const n = navGrid._plan(v.x, v.z, p.x, p.z, tmp);
            if (n < 2) continue;
            const c = tmp[0], dc = Math.hypot(c.x - v.x, c.z - v.z);
            if (dc < 3 || dc > 10) continue;
            const ct = new THREE.Vector3(c.x, 1.65, c.z);
            if (!agentSystem.hasWallLineOfSight(eye, ct, eye.distanceTo(ct))) continue;
            spot = [v.x, v.z, c.x, c.z];
        }
        if (!spot) return null;
        const e = S.e = enemyObjects[0];
        activateEnemy(e, spot[0], 0, spot[1], 'rusher');
        e.nextAbilityAt = gameNow() + 600; e.repositionAt = Infinity; e.nextFlankAt = Infinity;
        S.hold = [spot[0], e.mesh.position.y, spot[1]];
        // the windup pose calls [tick, code, t] (V23.bots.windup, what BOTMOTION draws), and the windup-orb stand-in (see
        // the header): BOTKIT's protocol, set from those calls
        const realWindup = V23.bots.windup;
        // BOTMOTION's windup before the wrap: the WP1 stub draws no gesture (WP7 lands the real one)
        S.motionStub = /^function\s*\(\s*enemy\s*,\s*code\s*,\s*t\s*\)\s*\{\s*return null;\s*\}$/.test(String(realWindup).trim());
        S.poses = [];
        V23.bots.windup = function (en, code, t) {
            if (en === S.e) S.poses.push([S.k, code, +t.toFixed(3)]);
            if (standin) { en.v23Orb = code > 0 && t < 1; en.colorDirty = true; }
            return realWindup.apply(this, arguments);
        };
        // the flash's screen wash: the game's own (agentSystem.triggerScreenWash), its start on the game clock; the
        // element is kept visible (data-wash) and its CSS transition held off: __draw sets its opacity
        const realWash = agentSystem.triggerScreenWash;
        S.wash = null;
        agentSystem.triggerScreenWash = function (css, ms) {
            const out = realWash.apply(this, arguments);
            const el = agentSystem._washEl;
            if (el) { el.setAttribute('data-wash', '1'); el.style.transition = 'none'; el.style.opacity = '0'; }
            S.wash = { at: gameNow(), ms: Math.max(60, ms || 400), css };
            return out;
        };
        // your eye toward the corner
        camera.rotation.set(0, Math.atan2(-(spot[2] - p.x), -(spot[3] - p.z)), 0, 'YXZ');
        if (cc.targetRotation) cc.targetRotation.y = camera.rotation.y;
        // the vantage: in front of the bot (toward you, where its right hand and the windup orb face), 6.5 m from the
        // middle of the bot and its corner, 3 m up: the first direction, from straight ahead outwards in 15 degree
        // steps, that sees the whole bot (feet to head, both shoulders), the corner and the point 3 m past it
        const mid = new THREE.Vector3((spot[0] + spot[2]) / 2, 1.2, (spot[1] + spot[3]) / 2);
        const cam = S.cam = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 300);
        const fwd = Math.atan2(p.x - spot[0], p.z - spot[1]);
        let best = null;
        for (let k = 0; k < 24 && !best; k++) {
            const a = fwd + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * Math.PI / 12, vp = new THREE.Vector3(mid.x + Math.sin(a) * 6.5, 3, mid.z + Math.cos(a) * 6.5);
            const ux = p.x - spot[2], uz = p.z - spot[3], ul = Math.hypot(ux, uz) || 1, sx = -(spot[1] - p.z), sz = spot[0] - p.x, sl = Math.hypot(sx, sz) || 1;
            const pts = [[spot[0], 0.4, spot[1]], [spot[0], 1.7, spot[1]], [spot[0] + sx / sl * 0.5, 1.2, spot[1] + sz / sl * 0.5], [spot[0] - sx / sl * 0.5, 1.2, spot[1] - sz / sl * 0.5],
                [spot[2], 1.6, spot[3]], [spot[2] + ux / ul * 3, 1.2, spot[3] + uz / ul * 3]];
            const ok = pts.every(([x, y, z]) => { const t = new THREE.Vector3(x, y, z); return agentSystem.hasWallLineOfSight(vp, t, vp.distanceTo(t)); });
            if (ok) best = vp;
        }
        cam.position.copy(best || new THREE.Vector3(mid.x, 14, mid.z + 0.01));
        cam.lookAt(mid);
        return { spot, vantage: [cam.position.x, cam.position.y, cam.position.z], fromAbove: !best, you: [p.x, p.z] };
    };
    // hold the bot until its decision (out of your sight), as the test does
    window.__step = (n) => {
        const e = S.e;
        for (let i = 0; i < n; i++) {
            if (!S.decided && e.botCast) S.decided = S.k;
            if (!S.decided && S.k > 0 && e.nextAbilityAt && e.nextAbilityAt !== S.firstTimer && S.firstTimer !== undefined) S.decided = S.k;
            if (S.firstTimer === undefined) S.firstTimer = e.nextAbilityAt;
            if (!S.decided) { e.mesh.position.set(S.hold[0], S.hold[1], S.hold[2]); e.poseDirty = true; syncEnemyBroadphase(e); }
            __tick(1);
            // what BOTKIT has for the bot a tick into its windup (the kit's state, the orb flag, the page's kit)
            if (S.decided && !S.kit && S.k > S.decided) S.kit = { on: V23.bots._state.on, built: V23.bots._state.built, kitWrites: V23.bots._stats.kitWrites, orb: e.v23Orb === true, pageKit: !!(e.page && e.page.kit), agentId: e.agentId, lookIdx: e.lookIdx };
        }
        return { k: S.k, cast: S.e.botCast ? S.e.botCast.kind : '', ai: S.e.aiState, decided: S.decided || 0 };
    };
    // CSS ease-out (cubic-bezier(0, 0, 0.58, 1)) at x in [0, 1]: the transition's progress
    const easeOut = (x) => {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        // the curve's parameter u where its x is x (bisection), then its y there (P1 = (0, 0), P2 = (0.58, 1))
        let lo = 0, hi = 1;
        for (let i = 0; i < 40; i++) { const u = (lo + hi) / 2, bx = 3 * u * u * (1 - u) * 0.58 + u * u * u; if (bx < x) lo = u; else hi = u; }
        const u = (lo + hi) / 2;
        return 3 * u * u * (1 - u) + u * u * u;
    };
    // the bot's flash orb (its hazard, before the pop) and whether it is in your sight: a clear wall line from your eye
    // (where __draw puts the camera) to the orb's world place, and inside your view; null with no orb in the air or down
    window.__orb = () => {
        const e = S.e;
        let hz = null;
        for (const h of tacticalDirector.botHazardsPool) if (h.inUse && h.owner === e && h.type === 'flash' && !h.detonated && h.orbMesh.visible) { hz = h; break; }
        if (!hz) return null;
        const w = new THREE.Vector3();
        hz.orbMesh.getWorldPosition(w);
        camera.position.copy(characterController.position);
        camera.updateMatrixWorld();
        const eye = camera.position, d = eye.distanceTo(w);
        const los = agentSystem.hasWallLineOfSight(eye, w, d);
        const ndc = w.clone().project(camera);
        const inView = ndc.z < 1 && Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1;
        const off = hz.orbMesh.position;
        return { k: S.k, pos: [+w.x.toFixed(3), +w.y.toFixed(3), +w.z.toFixed(3)], flying: off.lengthSq() > 1e-8, dist: +d.toFixed(2), los, inView, seen: los && inView };
    };
    // the bot's box on the page from the vantage (CSS pixels, padded, inside the viewport): the windup orb in its hand is
    // a few pixels across in a whole frame, so the windup and throw frames also get a crop of the bot
    window.__botBox = () => {
        const p = S.e.mesh.position, cam = S.cam, v = new THREE.Vector3();
        cam.updateMatrixWorld();
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const dx of [-0.7, 0.7]) for (const dy of [0, 2.1]) for (const dz of [-0.7, 0.7]) {
            v.set(p.x + dx, p.y + dy, p.z + dz).project(cam);
            const sx = (v.x + 1) / 2 * innerWidth, sy = (1 - v.y) / 2 * innerHeight;
            x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
        }
        const pad = 0.25 * Math.max(x1 - x0, y1 - y0);
        x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad));
        x1 = Math.min(innerWidth, Math.ceil(x1 + pad)); y1 = Math.min(innerHeight, Math.ceil(y1 + pad));
        return x1 - x0 >= 8 && y1 - y0 >= 8 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
    };
    // the wash's opacity at the game time now (1 when it began, 0 after its fade), 0 with no wash
    window.__washAt = () => {
        const w = S.wash;
        if (!w) return 0;
        return 1 - easeOut((gameNow() - w.at) / w.ms);
    };
    // draw the world from the vantage or your eye into the canvas; the wash shows on your eye only
    window.__draw = (which) => {
        const el = agentSystem._washEl;
        const wo = which === 'eye' ? __washAt() : 0;
        if (el) { el.style.transition = 'none'; el.style.opacity = String(wo); }
        packEnemyBatches();
        if (typeof packTargetBatches === 'function') packTargetBatches();
        const cam = which === 'eye' ? camera : S.cam;
        if (which === 'eye') { camera.position.copy(characterController.position); camera.updateMatrixWorld(); }
        cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
        // a new info frame: r128 uploads changed geometry attributes (instanceAnim, instanceAnim2/3: the walk, Enhanced
        // Animations' pose and a windup's gesture; instanceKit) once per info frame, which the game's own loop (stopped
        // here) starts; without it every frame would draw the poses of the first
        renderer.info.reset();
        renderer.setRenderTarget(null);
        renderer.render(scene, cam);
        return wo;
    };
};

(async () => {
    fs.mkdirSync(OUT, { recursive: true });
    for (const f of fs.readdirSync(OUT)) if (/\.(png|json)$/.test(f)) fs.unlinkSync(path.join(OUT, f));
    const browser = await chromium.launch({ args: LAUNCH_ARGS });
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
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
    await page.evaluate((q) => setQualitySettings(q), QUALITY);
    await frames(12);
    await page.evaluate(PAGE, ANIM);   // V2.3 (lane): ANIM switched before the seed
    // only the 3D canvas and the flash's wash: every other element hidden (the HUD, the minimap, notifications)
    await page.evaluate(() => {
        renderer.domElement.setAttribute('data-clip', '1');
        const st = document.createElement('style');
        st.textContent = 'body * { visibility: hidden !important; } canvas[data-clip], div[data-wash] { visibility: visible !important; }';
        document.head.appendChild(st);
    });
    const scene = await page.evaluate(([s, a]) => __scene(s, a), [STANDIN, ANIM]);
    if (!scene) throw new Error('no occluded spot with a corner on its route');
    console.log('scene', JSON.stringify(scene));
    let n = 0;
    const washes = {};
    // the page (the canvas and, on your eye, the wash over it) at the viewport's size
    const shot = async (name, which) => {
        const wo = await page.evaluate((w) => __draw(w), which);
        if (which === 'eye') washes[name] = +wo.toFixed(3);
        const file = path.join(OUT, name + '.png');
        await page.screenshot({ path: file, timeout: 600000 });
        return file;
    };
    // up to the decision (ticked quickly), then every EVERY ticks through the windup, the throw, the pop and the push
    let st = await page.evaluate(() => __step(1));
    while (!st.decided && st.k < 400) st = await page.evaluate(() => __step(1));
    if (!st.decided) throw new Error('no decision in 400 ticks');
    const kd = st.decided;
    const phase = (k, ev) => {
        const pop = ev.find((x) => x[1] === 'pop'), rel = ev.find((x) => x[1] === 'release'), push = ev.find((x) => x[1] === 'push');
        if (push && k > push[0] + 41) return 'after';
        if (pop && k < pop[0] + 6 && k >= pop[0]) return 'pop';
        if (push && k >= push[0]) return 'push';
        if (rel && k >= rel[0]) return 'throw';
        return 'windup';
    };
    const eyes = {};
    // the orb in each throw frame ({frame, k, pos, flying, dist, los, inView, seen}) and the eye-throw frame's own
    const orbs = [], crops = [];
    let eyeThrow = null;
    const sh = async () => {
        const info = await page.evaluate(() => ({ k: __clip.k, ev: __clip.events, el: __clip.el }));
        const ph = phase(info.k, info.ev);
        const ms = Math.round((info.k - kd) * 1000 / 60);
        const name = String(n++).padStart(3, '0') + '-' + ph + '-' + (ms >= 0 ? '+' : '') + ms + 'ms';
        const f = await shot(name, 'vantage');
        // the windup and the throw: the bot cropped from that same vantage frame (bot-NNN-...png, at the frame's density)
        if (ph === 'windup' || ph === 'throw') {
            const box = await page.evaluate(() => __botBox());
            if (box) { await page.screenshot({ path: path.join(OUT, 'bot-' + name + '.png'), clip: box, timeout: 600000 }); crops.push([name, box]); }
        }
        // the throw from your eye: only once the orb has cleared the corner into your sight (from the release it is in
        // the bot's hand, behind the wall, and the frame would show the windup's view again)
        let take = !eyes[ph];
        if (ph === 'throw') {
            const o = await page.evaluate(() => __orb());
            if (o) orbs.push(Object.assign({ frame: name }, o));
            take = take && !!(o && o.seen);
            if (take) eyeThrow = Object.assign({ frame: name, ms }, o);
        }
        if (take) { eyes[ph] = true; await shot('eye-' + ph, 'eye'); }
        return f;
    };
    await sh();
    for (let t = 0; t < 110; t += EVERY) { await page.evaluate((e) => __step(e), EVERY); await sh(); }
    const rec = await page.evaluate(() => ({ events: __clip.events, rows: __clip.rows, T0: __clip.T0, kit: __clip.kit, stats: V23.util._stats, poses: __clip.poses,
        wash: __clip.wash ? { at: +(__clip.wash.at - __clip.T0).toFixed(1), ms: __clip.wash.ms, css: __clip.wash.css } : null,
        anim: game.userSettings.animDetail, agentId: __clip.e.agentId, motionStub: __clip.motionStub,
        programs: [renderer.info.programs.length, perfTelemetry.programWatermark, perfTelemetry.firstUseStalls] }));
    delete rec.stats.log;
    // what the frames can show during the windup (see the header)
    const windupShown = rec.anim === 'on' && !rec.motionStub && rec.poses.length ? 'gesture' : (rec.kit && rec.kit.orb ? 'orb' : 'none');
    if (!eyeThrow) eyeThrow = { frame: null, why: orbs.length ? 'the orb was never in your sight before the pop' : 'no flash orb from this bot between the release and the pop' };
    fs.writeFileSync(path.join(OUT, 'clip.json'), JSON.stringify({ build: BUILD, scene, decisionTick: kd, standin: STANDIN, anim: rec.anim, motionStub: rec.motionStub, windupShown,
        agentId: rec.agentId, size: [W * 2, H * 2], quality: QUALITY, every: EVERY,
        events: rec.events, poses: rec.poses, wash: rec.wash, eyeWash: washes, eyeThrow, orbs, botCrops: crops, kit: rec.kit, stats: rec.stats, programs: rec.programs, rows: rec.rows, errors }, null, 1));
    console.log('build', JSON.stringify(BUILD));
    console.log('events', JSON.stringify(rec.events));
    console.log('wash', JSON.stringify(rec.wash), 'eye frames', JSON.stringify(washes), 'anim', rec.anim, 'agent', rec.agentId, 'poses', rec.poses.length);
    console.log('windup shown', windupShown, 'motion stub', rec.motionStub, 'kit', JSON.stringify(rec.kit), 'eye-throw', JSON.stringify(eyeThrow));
    if (windupShown === 'none') console.warn('WARNING: no windup in these frames (BOTMOTION stub with --anim on, or no windup orb with it off; --orb-standin shows the orb protocol)');
    console.log(n, 'frames in', OUT, 'programs', JSON.stringify(rec.programs), 'errors', JSON.stringify(errors));
    await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
