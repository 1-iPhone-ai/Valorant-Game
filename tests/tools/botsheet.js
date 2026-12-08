#!/usr/bin/env node
'use strict';
// V2.3 (WP6): the bot readability sheet (design 9.5): Sage (armored pool) and Omen (standard pool) bot variants at 15, 25
// and 35 m in all four highlight colours, in the default atmosphere and in Competitive (zero fog). Boots the game once on
// Ascent, freezes the AI, finds a spot with a clear 37 m line of sight (acoustics._dist at chest and head height), stands
// one bot there facing the camera and draws the game scene from the player's eye height with the game camera's field of
// view (no viewmodel, no HUD). For each image it saves the full frame and a crop around the bot scaled up 4x, plus one grid
// per agent and atmosphere (GRID-*.png; rows: red, yellow, purple, cyan; columns: 15, 25, 35 m; each crop scaled into a
// 256 px cell, nearest neighbour). Prints the program count before and after (they must be equal) and the bot's pixel
// footprint per distance. --tier low|medium|high forces the content tier through the saved contentTierMode (the default
// is the machine's own: Low on 4 or fewer hardware threads) and prefixes every file name with it.
// V2.3 (EP-C, coordinator item C17): --agents a,b,c draws those agents instead of Sage and Omen (the default), each as
// its look's bot pool archetype (V23.core.resolve(id).bot.pool: rusher, sniper, armored or standard, BOT_POOLS's), with
// its kit through V23.bots.kitRep; --agents all draws every agent in AGENT_ORDER. Files: [<tier>-]<agent>-<arch>-
// <daylight|competitive>-<red|yellow|purple|cyan>-<15|25|35>m.png, its -crop.png, and [<tier>-]GRID-<agent>-<arch>-
// <atmos>.png. Every id is checked before anything is drawn or written (an unknown id, or a kit kitRep refuses with
// Agent Identity off, exits 1 with no file written). One page call per atmosphere and agent, in the order the sheet has
// always used (daylight for every agent, then competitive), so a run of any length holds one agent's images at a time;
// the game's frame loop is held from the setup to the end, so no frame runs between those calls (as in the single call
// the sheet used to make: animated world effects, a bot's spawn effect among them, stay where the first image found them).
// V2.3 (EP-C): what is reproducible: the crops and the grids are pixel-identical from run to run (the contact sheet uses
// only those); the full frames are not guaranteed to be: where the world's animated decorations stand (the anti-aliased
// edge of an arc above the bot, say) depends on when, in real time, the hold begins, so two runs' full frames can differ
// by up to a few hundred pixels each (as with the sheet before C17), and two other runs can match.
// --agents given with no ids (a bare --agents, or only commas) exits 2 before the boot.
// V2.3 (EP-C, review 2): every option is checked before the boot (no browser started, no file written), and a mistake
// is a usage error (exit 2), never a silent default: an unknown option (--agent, --agnets), an argument that is not an
// option's value, an option given twice, an option with no value (--out, --size, --tier; --agents as above), a --size
// that is not WxH, or a --tier that is not low, medium or high. Each option takes its value as the next argument or
// after '=' (--agents=jett,reyna). --help prints this header. Defaults when an option is absent: --out ./botsheet,
// --size 960x540, the machine's own content tier, Sage and Omen.
//
// Usage (from the repository root): node tests/tools/botsheet.js --out <dir> [--size 960x540] [--tier medium]
//        [--agents jett,reyna | all]
const path = require('path'), fs = require('fs');

// V2.3 (EP-C, review 2): the options (parseArgs, exported for tests/botsheet-tool.test.js; no browser needed)
class UsageError extends Error {}
const USAGE = 'usage: node tests/tools/botsheet.js --out <dir> [--size 960x540] [--tier low|medium|high] [--agents jett,reyna | all]';
const OPTIONS = Object.freeze(['out', 'size', 'tier', 'agents']);
const TIERS = Object.freeze(['low', 'medium', 'high']);
function parseArgs(argv) {
    const args = {};
    let help = false;
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '-h' || a === '--help') { help = true; continue; }
        if (!a.startsWith('--')) throw new UsageError(`unexpected argument '${a}' (not an option's value; the options: --${OPTIONS.join(', --')})`);
        const eq = a.indexOf('='), k = eq < 0 ? a.slice(2) : a.slice(2, eq);
        if (OPTIONS.indexOf(k) < 0) throw new UsageError(`unknown option --${k} (the options: --${OPTIONS.join(', --')})`);
        if (k in args) throw new UsageError(`--${k} given twice`);
        // its value: after '=', else the next argument unless that is an option, else none ('')
        args[k] = eq >= 0 ? a.slice(eq + 1) : (i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[++i] : '');
    }
    for (const k of ['out', 'size', 'tier']) if (k in args && !args[k].trim()) throw new UsageError(`--${k} needs a value`);
    const size = 'size' in args ? args.size.trim() : '960x540';
    if (!/^[1-9]\d{0,4}x[1-9]\d{0,4}$/.test(size)) throw new UsageError(`--size is WxH in pixels (960x540), not '${args.size}'`);
    const tier = 'tier' in args ? args.tier.trim().toLowerCase() : null;
    if (tier !== null && TIERS.indexOf(tier) < 0) throw new UsageError(`--tier is one of ${TIERS.join(', ')}, not '${args.tier}'`);
    // V2.3 (EP-C): the agents to draw (C17): a comma list, 'all' (AGENT_ORDER, resolved in the page); Sage and Omen only
    // when --agents is absent. --agents given with no ids (bare, as `--agents $AG` with AG unset leaves it, or only
    // commas) is a usage error (exit 2, before the boot): it never falls back to Sage and Omen in silence.
    const agents = ('agents' in args ? args.agents : 'sage,omen').split(',').map((x) => x.trim()).filter(Boolean);
    if (!agents.length) throw new UsageError('--agents needs a comma list of agent ids, or all (it was given with none); leave --agents out for Sage and Omen');
    const [w, h] = size.split('x').map(Number);
    return { help, out: path.resolve('out' in args ? args.out : 'botsheet'), w, h, tier, agents };
}

async function main(o) {
    const OUT = o.out, W = o.w, H = o.h, TIER = o.tier, AGENTS = o.agents;
    const PRE = TIER ? TIER + '-' : '';
    const { boot, closeBrowser } = require(path.resolve(__dirname, '..', 'harness.js'));
    const { evaluate, errors, page } = await boot({ viewport: { width: W, height: H }, quality: 'medium', initArg: TIER,
        initScript: (tier) => {
            Element.prototype.requestPointerLock = function () {}; document.exitPointerLock = function () {};
            // V2.3 (EP-C): the game's frame loop can be held (__bsHold): a frame asked for meanwhile waits until __bsRelease
            const raf = window.requestAnimationFrame.bind(window), held = [];
            window.__bsHold = false;
            window.requestAnimationFrame = (cb) => { if (window.__bsHold) { held.push(cb); return 0; } return raf(cb); };
            window.__bsHeld = () => held.length;
            window.__bsRelease = () => { window.__bsHold = false; for (const cb of held.splice(0)) raf(cb); };
            if (tier) try { const k = 'valorant_v16_user_settings'; const o = JSON.parse(localStorage.getItem(k) || '{}'); o.contentTierMode = tier; localStorage.setItem(k, JSON.stringify(o)); } catch (e) {}
        } });
    // V2.3 (EP-C): the setup, once: the agents checked (every id in AGENT_ORDER, every kit taken by kitRep) before anything
    // is drawn or written; the spot and the bot found and kept on window for the per-agent calls below
    const setup = await evaluate((agents) => {
        window.__bsHold = true;   // V2.3 (EP-C): no game frame from here to the end of the sheet
        const ids = agents.length === 1 && agents[0] === 'all' ? AGENT_ORDER.slice() : agents;
        const bad = ids.filter((a) => AGENT_ORDER.indexOf(a) < 0);
        if (bad.length) return { error: 'unknown agent(s): ' + bad.join(', ') + ' (AGENT_ORDER: ' + AGENT_ORDER.join(', ') + ')' };
        // each agent's archetype from its look's bot pool (BOT_POOLS's, through resolve: no second table to drift)
        const pairs = ids.map((a) => [a, V23.core.resolve(a).bot.pool]);
        window.updateEnemies = () => {};
        if (tacticalEnhancements.wingmanEnabled) tacticalEnhancements.toggleWingmanAI(false);
        if (game.mapPreset !== 'ascent') tacticalDirector.cycleMapPreset('ascent');
        const programs0 = renderer.info.programs.length;
        // a clear 37 m line: bot at (x, z), camera along direction a
        // the spot: no wall within 0.9 m of the bot, and the line to 36 m clear at three heights and 0.4 m to each side
        let spot = null, best = 0;
        for (let x = -36; x <= 36; x += 2) for (let z = -36; z <= 36; z += 2) {
            if (resolveEnemyMapCollision(new THREE.Vector3(x, 0, z), 0.9, true)) continue;
            for (let k = 0; k < 16; k++) {
                const a = k * Math.PI / 8, d = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), side = new THREE.Vector3(d.z, 0, -d.x);
                let clear = 99;
                for (const h of [0.6, 1.2, 1.8]) for (const o of [-0.4, 0, 0.4]) clear = Math.min(clear, acoustics._dist(new THREE.Vector3(x + side.x * o, h, z + side.z * o), d, 45));
                if (clear >= 36 && Math.abs(x + d.x * 35) < 46 && Math.abs(z + d.z * 35) < 46 && clear > best) { best = clear; spot = { x: x, z: z, a: a, clear: clear }; }
            }
        }
        if (!spot) return { error: 'no clear line found' };
        const e = enemyObjects.find((x) => x.isActive && !x.hit) || enemyObjects[0];
        // V2.3 (EP-C): kitRep must take every agent (it refuses with Agent Identity off, and the sheet would then show the
        // bot's live kit under another agent's name)
        const refused = ids.filter((a) => V23.bots.kitRep(e, { agentId: a }) !== true);
        V23.bots.kitRep(e, null);
        if (refused.length) return { error: 'kitRep refused ' + refused.join(', ') + ' (identity off?)' };
        for (const x of enemyObjects) if (x !== e) { x.isActive = false; x.hit = true; x.renderActive = false; x.mesh.visible = false; }
        window.__bs = { spot: spot, e: e, programs0: programs0, keepPos: camera.position.clone(), keepRot: camera.rotation.clone() };
        return { spot: spot, pairs: pairs };
    }, AGENTS);
    if (setup.error) { console.error(setup.error); await closeBrowser(); process.exit(1); }
    // the frame already asked for when the hold began runs once, then the loop waits (no frame between the calls below)
    await page.waitForFunction(() => window.__bsHeld() > 0, null, { timeout: 120000, polling: 20 });
    fs.mkdirSync(OUT, { recursive: true });
    const png = (u) => Buffer.from(u.split(',')[1], 'base64');
    let written = 0, footprint = null;
    // one page call per atmosphere and agent (the sheet's order: daylight for every agent, then competitive): its 12
    // images and its grid, written before the next call, so one agent's images are held at a time
    for (const atmos of ['daylight', 'competitive']) for (const [agent, arch] of setup.pairs) {
        const res = await evaluate(([agent, arch, atmos]) => {
            const { spot, e } = window.__bs;
            const gl = renderer.getContext();
            const shots = [];
            const canvas = document.createElement('canvas'), g2 = canvas.getContext('2d');
            const crop = document.createElement('canvas'), gc = crop.getContext('2d');
            gc.imageSmoothingEnabled = false;
            const save = (name, w, h, px, box) => {
                canvas.width = w; canvas.height = h;
                const img = g2.createImageData(w, h);
                for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
                g2.putImageData(img, 0, 0);
                const full = canvas.toDataURL('image/png');
                const S = 4, cw = box[2], ch = box[3];
                crop.width = cw * S; crop.height = ch * S;
                gc.imageSmoothingEnabled = false;
                gc.drawImage(canvas, box[0], box[1], cw, ch, 0, 0, cw * S, ch * S);
                shots.push({ name: name, full: full, crop: crop.toDataURL('image/png') });
            };
            const out = { images: [], footprint: {} };
            const cam = camera;
            game.userSettings.atmosphereMode = atmos;
            settingsManager.applyAtmosphereTheme();
            activateEnemy(e, spot.x, 0, spot.z, arch);
            e.mesh.position.set(spot.x, 0, spot.z);   // the spot is clear of walls: no push needed
            e.mesh.rotation.set(0, spot.a, 0);   // its +Z (the drawn front) toward the camera
            e.poseDirty = true;
            if (V23.bots.kitRep(e, { agentId: agent }) !== true) return { error: 'kitRep refused ' + agent + ' (identity off?)' };
            for (const mode of ['red', 'yellow', 'purple', 'cyan']) {
                game.userSettings.enemyHighlightColor = mode;
                settingsManager.applyEnemyHighlightColor();
                e.colorDirty = true; e.poseDirty = true;
                for (const dist of [15, 25, 35]) {
                    cam.position.set(spot.x + Math.sin(spot.a) * dist, 1.6, spot.z + Math.cos(spot.a) * dist);
                    cam.lookAt(spot.x, 1.15, spot.z);
                    cam.updateMatrixWorld();
                    packEnemyBatches();
                    shadowManager.markEvent(); shadowManager.beforeRender(performance.now() + 1e5);
                    skyDome.position.copy(cam.position); skyDome.updateMatrix();
                    renderer.info.reset();   // a new info frame: r128 uploads changed geometry attributes (instanceKit) once per frame
                    renderer.setRenderTarget(null); renderer.setClearColor(scene.background, 1); renderer.clear(); renderer.render(scene, cam);
                    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
                    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
                    // the bot's screen box: its 2.3 m figure projected
                    const p0 = new THREE.Vector3(spot.x, 0, spot.z).project(cam), p1 = new THREE.Vector3(spot.x, 2.3, spot.z).project(cam);
                    const sx = (p0.x * 0.5 + 0.5) * w, y0 = (1 - (p0.y * 0.5 + 0.5)) * h, y1 = (1 - (p1.y * 0.5 + 0.5)) * h;
                    const bh = Math.max(8, Math.ceil(y0 - y1)), side = Math.ceil(bh * 1.4);
                    const box = [Math.max(0, Math.round(sx - side / 2)), Math.max(0, Math.round(y1 - bh * 0.2)), Math.min(side, w), Math.min(Math.ceil(bh * 1.4), h)];
                    const name = `${agent}-${arch}-${atmos}-${mode}-${dist}m`;
                    save(name, w, h, px, box);
                    out.footprint[dist] = bh;
                    out.images.push(name);
                }
            }
            out.shots = shots;
            return out;
        }, [agent, arch, atmos]);
        if (res.error) { console.error(res.error); await closeBrowser(); process.exit(1); }
        footprint = res.footprint;
        // the agent's grid in this atmosphere: rows the highlight colours, columns the distances, each crop fitted into a cell
        const grid = await evaluate(async ({ shots, agent, arch, atmos }) => {
            const CELL = 256, GAP = 4;
            const load = (u) => new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = bad; im.src = u; });
            const byName = new Map(shots.map((s) => [s.name, s.crop]));
            const c = document.createElement('canvas'), g = c.getContext('2d');
            c.width = 3 * CELL + 4 * GAP; c.height = 4 * CELL + 5 * GAP;
            g.fillStyle = '#202020'; g.fillRect(0, 0, c.width, c.height);
            g.imageSmoothingEnabled = false;
            const modes = ['red', 'yellow', 'purple', 'cyan'], dists = [15, 25, 35];
            for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) {
                const u = byName.get(`${agent}-${arch}-${atmos}-${modes[r]}-${dists[k]}m`);
                if (!u) continue;
                const im = await load(u), s = Math.min(CELL / im.width, CELL / im.height), w = Math.floor(im.width * s), h = Math.floor(im.height * s);
                g.drawImage(im, GAP + k * (CELL + GAP) + ((CELL - w) >> 1), GAP + r * (CELL + GAP) + ((CELL - h) >> 1), w, h);
            }
            return { name: `GRID-${agent}-${arch}-${atmos}`, url: c.toDataURL('image/png') };
        }, { shots: res.shots.map((s) => ({ name: s.name, crop: s.crop })), agent, arch, atmos });
        for (const s of res.shots) {
            fs.writeFileSync(path.join(OUT, PRE + s.name + '.png'), png(s.full));
            fs.writeFileSync(path.join(OUT, PRE + s.name + '-crop.png'), png(s.crop));
            written += 2;
        }
        fs.writeFileSync(path.join(OUT, PRE + grid.name + '.png'), png(grid.url));
        written++;
    }
    const fin = await evaluate(() => {
        const { e, programs0, keepPos, keepRot } = window.__bs, cam = camera;
        cam.position.copy(keepPos); cam.rotation.copy(keepRot); cam.updateMatrixWorld();
        game.userSettings.atmosphereMode = 'daylight'; settingsManager.applyAtmosphereTheme();
        game.userSettings.enemyHighlightColor = 'red'; settingsManager.applyEnemyHighlightColor();
        V23.bots.kitRep(e, null);
        window.__bsRelease();   // V2.3 (EP-C): the game's frames run again
        return { programs: [programs0, renderer.info.programs.length, perfTelemetry.programWatermark, perfTelemetry.firstUseStalls], identity: [enemyAnimUniforms.uIdentity.value, V23.bots._state.tier] };
    });
    console.log('spot', JSON.stringify(setup.spot), 'bot height in px by distance', JSON.stringify(footprint));
    console.log('agents and archetypes (look bot pools)', JSON.stringify(setup.pairs));
    console.log('programs before / after / watermark / stalls', JSON.stringify(fin.programs), 'uIdentity, tier', JSON.stringify(fin.identity));
    console.log('saved', written, 'images to', OUT, TIER ? '(content tier ' + TIER + ')' : '');
    console.log('errors', JSON.stringify(errors));
    await closeBrowser();
}

module.exports = { parseArgs, UsageError, USAGE, OPTIONS };
if (require.main === module) {
    let o;
    try { o = parseArgs(process.argv.slice(2)); } catch (e) {
        if (!(e instanceof UsageError)) throw e;
        console.error('botsheet: ' + e.message);
        console.error(USAGE);
        process.exit(2);
    }
    if (o.help) {   // V2.3 (EP-C, review 2): the header comment
        const lines = fs.readFileSync(__filename, 'utf8').split('\n').slice(2), n = lines.findIndex((l) => !l.startsWith('//'));
        console.log(lines.slice(0, n < 0 ? lines.length : n).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
        process.exit(0);
    }
    main(o).catch((e) => { console.error(e); process.exit(1); });
}
