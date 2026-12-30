// Review: the game that existed before V3.0 keeps the player's own choices in the old modes (Quick Play, Ranked).
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, bootStandIn, closeBrowser } = require('./harness');

const GAME = process.env.GAME_FILE_OLDGAME || 'game/valorant-fps.html';

after(closeBrowser);

async function open(start = bootStandIn) {
    const t = await start({ file: GAME, viewport: { width: 640, height: 360 }, quality: 'low' });
    const { page, evaluate, frames } = t;
    t.startMatch = async () => {
        await evaluate(() => document.getElementById('mode-match-btn').click());
        await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 240000; });
        await frames(3);
    };
    t.goLive = async () => {
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 30; });
        await page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 120000 });
        await frames(2);
    };
    return t;
}

test('a key you bound yourself is never taken by the playbook', { timeout: 600000 }, async () => {
    const { page, errors, evaluate, frames, startMatch, goLive } = await open();
    // Reload moved to the backtick through Settings, as a player would
    await evaluate(() => {
        settingsManager.toggleSettings(true);
        document.querySelector('#keybind-remap-grid .keybind-remap-btn[data-bind-action="reload"]').click();
    });
    await page.keyboard.press('Backquote');
    assert.equal(await evaluate(() => game.userSettings.keybinds.reload), 'Backquote');
    await evaluate(() => settingsManager.toggleSettings(false));
    await startMatch();
    const buyHint = await evaluate(() => { const el = document.getElementById('v30-play'); return el && getComputedStyle(el).display !== 'none' ? el.textContent || '(empty box)' : ''; });
    await goLive();
    await evaluate(() => { game.weapons[game.activeWeapon].ammo -= 4; });
    // Whether the press reloaded is read as the game handles it (this listener runs after the game's): a reload is over in
    // under 2 s of real time, which two software frames can outlast
    await evaluate(() => window.addEventListener('keydown', () => { window.__reloadingAtPress = game.reloading; }, { once: true }));
    await page.keyboard.press('Backquote');
    await frames(2);
    assert.deepEqual(await evaluate(() => ({ reloading: window.__reloadingAtPress, wheel: V30.playbook.isOpen() })), { reloading: true, wheel: false });
    assert.equal(buyHint, '', 'no hint offers a key that does something else');

    // Given back, the backtick opens the playbook again
    await evaluate(() => { game.userSettings.keybinds.reload = 'KeyR'; });
    await page.keyboard.press('Backquote');
    await frames(2);
    assert.equal(await evaluate(() => V30.playbook.isOpen()), true);
    assert.deepEqual(errors, []);
});

test('Teammate Callouts off: no teammate is captioned', { timeout: 600000 }, async () => {
    const { page, errors, evaluate, frames, startMatch, goLive } = await open();
    await evaluate(() => document.querySelector('#setting-ai-callouts-pills [data-aicalls="off"]').click());
    await startMatch();
    await goLive();
    // A teammate is close enough to call the trade when you die
    assert.ok(await evaluate(() => {
        const api = V25.ai.v30, p = characterController.position;
        return api.state().blue.some((a) => a.kind === 'ally' && api.isAlive(a) && Math.hypot(api.posOf(a).x - p.x, api.posOf(a).z - p.z) < 14);
    }), 'a teammate is beside you');
    await evaluate(() => takeDamage(500));
    await page.waitForTimeout(2000);
    await frames(3);
    const heard = () => evaluate(() => ({
        captions: Array.from(document.querySelectorAll('#v30-captions .v30-line')).map((l) => l.textContent),
        teammates: V30.comms.history().filter((l) => l.key !== 'YOU').map((l) => l.text)
    }));
    assert.deepEqual(await heard(), { captions: [], teammates: [] });
    // Public lines (commentary) and your own still arrive; teammates return with the setting
    const say = () => evaluate(() => {
        const mate = V25.ai.v30.state().blue.find((a) => a.kind === 'ally');
        return {
            mate: V30.comms.say({ who: mate, text: 'Holding.' }),
            cast: V30.comms.say({ who: 'CASTER', text: 'A clean round.', public: true }),
            you: V30.comms.say({ who: 'YOU', text: 'Fall back!' })
        };
    });
    assert.deepEqual(await say(), { mate: false, cast: true, you: true });
    await evaluate(() => document.querySelector('#setting-ai-callouts-pills [data-aicalls="on"]').click());
    assert.equal((await say()).mate, true);
    assert.deepEqual(errors, []);
});

// Bots further off are posed less often (30 times a second at mid range and 15 far off, at Medium animation quality).
// An update made early (a dead bot is posed every frame, and a near one on a display faster than 60 Hz) added a whole
// interval to the schedule, so it ran ahead of the clock and the bot then held one pose for seconds. The clock is ours.
test('a bot that fell, or was near on a fast display, is posed on schedule at a distance', { timeout: 600000 }, async () => {
    const { errors, evaluate } = await open();
    const r = await evaluate(() => {
        const A = V27.animation, was = { quality: A.cfg.animQuality, lod: A.cfg.lodOverride };
        A.cfg.animQuality = 'medium';
        const bot = () => {
            const actor = { id: 1, kind: 'enemy', agentId: 'jett', alive: true, gun: 'vandal', aimYaw: 0, aimPitch: 0, crouch: false };
            const st = A.createAnimState(actor, 'gpu'), pos = new THREE.Vector3();
            let now = 1000;
            // frames of a display at `fps` with the bot at a level of detail: how many of them posed it anew
            const run = (lod, fps, frames) => {
                A.cfg.lodOverride = lod;
                let posed = 0;
                for (let i = 0; i < frames; i++) {
                    now += 1000 / fps;
                    if (A.stepAnimState(st, actor, pos, 1 / fps, now, { overrideGroundY: 0 })) posed++;
                }
                return posed;
            };
            // 60 Hz frames until the next new pose
            const wait = (lod) => { let n = 1; while (n < 3000 && !run(lod, 60, 1)) n++; return n; };
            return { actor, run, wait };
        };
        try {
            // Down for ten seconds at mid or far range, then up again (a squad bot keeps its state into the next round)
            const fallen = [1, 2].map((lod) => {
                const b = bot();
                b.run(lod, 60, 60);
                b.actor.alive = false;
                b.run(lod, 60, 600);
                b.actor.alive = true;
                return b.wait(lod);
            });
            // Ten seconds near on a 144 Hz display, then far off
            const near = bot();
            near.run(0, 144, 1440);
            const fast = near.wait(2);
            // Updates on schedule still keep their rate between frames: four seconds of 50 Hz frames
            const steady = [1, 2].map((lod) => { const b = bot(); b.run(lod, 50, 50); return b.run(lod, 50, 200); });
            return { fallen, fast, steady };
        } finally { A.cfg.animQuality = was.quality; A.cfg.lodOverride = was.lod; }
    });
    const seen = JSON.stringify(r);
    assert.ok(r.fallen[0] <= 3 && r.fallen[1] <= 5 && r.fast <= 5, 'the next pose is at most one interval away: ' + seen);
    assert.ok(Math.abs(r.steady[0] - 120) <= 2 && Math.abs(r.steady[1] - 60) <= 2, '30 and 15 poses a second: ' + seen);
    assert.deepEqual(errors, []);
});

test('a blinded bot that a wall stops waits there instead of pushing on', { timeout: 600000 }, async () => {
    const { errors, evaluate, startMatch, goLive } = await open();
    await startMatch();
    await goLive();
    // In one page call, so that no frame runs between the steps: a teammate is blinded and picks the spot it backs
    // away to, then an ability wall comes down across the way, as an enemy Sage's can early in a round. Twice: on the
    // spot (a bot is pushed 1.15 m off a wall, so it can get no nearer than 2 m) and halfway there
    const runs = await evaluate(() => {
        const S = V25.ai.v30.state();
        V25.ai.dev.budget(1e9);   // no think is put off on a slow machine
        const rest = V25.ai._actors().filter((x) => x.kind !== 'player');
        const mates = S.blue.filter((x) => x.kind !== 'player' && x.alive);
        return [0.9, 1.8].map((short, n) => {
            const a = mates[n];
            for (const x of rest) { x.nextThink = 1e15; x.goal = null; x.target = null; x.blindUntil = 0; }
            const at = () => { const p = V25.ai.v30.posOf(a); return { x: p.x, z: p.z }; };
            a.blindUntil = 1e15; a.blindFallback = null; a.nextThink = 0; a.stuckT = 0; a.stuckStage = 0;
            V25.ai.dev.fast(50);
            const fb = { x: a.blindFallback.x, z: a.blindFallback.z }, from = at();
            const dx = fb.x - from.x, dz = fb.z - from.z, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
            const cx = fb.x - ux * short, cz = fb.z - uz * short, px = -uz * 6, pz = ux * 6;
            const wall = { x1: cx - px, z1: cz - pz, x2: cx + px, z2: cz + pz, blocksMove: true, until: 1e15 };
            S.aiWalls.push(wall);
            const before = [S.tel.stuck, S.tel.recover];
            let worst = 0, stage = 0;
            for (let i = 0; i < 80; i++) {
                for (const x of rest) if (x !== a) x.nextThink = 1e15;
                V25.ai.dev.fast(50);
                worst = Math.max(worst, a.stuckT); stage = Math.max(stage, a.stuckStage);
            }
            const end = at();
            S.aiWalls.splice(S.aiWalls.indexOf(wall), 1);
            return { short, task: a.task, gap: len, worst, stage, counted: [S.tel.stuck - before[0], S.tel.recover - before[1]],
                toGoal: Math.hypot(a.goal.x - end.x, a.goal.z - end.z), toSpot: Math.hypot(fb.x - end.x, fb.z - end.z) };
        });
    });
    for (const r of runs) {
        assert.ok(r.gap > 2, `it had somewhere to go: ${JSON.stringify(r)}`);
        assert.deepEqual([r.task, r.stage, r.counted], ['blind', 0, [0, 0]], JSON.stringify(r));
        assert.ok(r.toGoal < 0.6, `it waits where it was stopped: ${JSON.stringify(r)}`);
    }
    assert.deepEqual(errors, []);
});

// The way onto Bind A is narrow enough that a team-mate holding in it deflects a carrier into rocking a metre to and
// fro: each swing counted as progress, so it never shouldered past and the round ran out with the spike a few metres short
test('a carrier gets past a team-mate holding in the doorway, on its way to plant and on its last steps', { timeout: 600000 }, async () => {
    const { errors, evaluate } = await boot({ file: GAME, quality: 'low' });
    const rows = await evaluate(() => {
        let bot = null, mate = null;
        V30.on('simStep', () => {
            if (game.health > 0) { game.health = 100; game.shield = 50; }
            if (!bot) return;
            // (the dormant sides' utility still works: a turret or a molotov already down would hurt, slow or in the end
            // kill the walkers)
            const S = V25.ai.v30.state();
            S.aiZones.length = 0; S.aiDeployables.length = 0; S.pending.length = 0;
            for (const a of V25.ai._actors()) if (a.team === bot.team && a.kind !== 'player') { a.hp = 100; a.armor = 50; }
            for (const a of V25.ai._actors()) if (a !== bot && a.kind !== 'player') { a.nextThink = Infinity; a.pace = 'hold'; a.target = null; a.blindUntil = performance.now() + 1000; }
            bot.target = null;
        });
        game.userSettings.v30AiMind = 'off';
        V25.ai.dev.setSeed(5);
        tacticalDirector.setGameMode('wave');
        rebuildMapPreset('bind');
        tacticalDirector.setGameMode('match');
        matchMode.round = 0;
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        // (no bot is to think in this test, from the start. The hook silences them only after a tick, so a think the
        // warm-up's budget had put off came on the first tick of the first start: a red Sage holding the way in then
        // walled it off for longer than a start is given. The squads are drawn anew each run, whatever the seed)
        for (const a of V25.ai._actors()) a.nextThink = Infinity;
        V25.ai.dev.fast(50);
        const far = mapLayout().spawns.attack, cc = characterController;
        cc.position.set(far.x, cc.standHeight, far.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        const S = V25.ai.v30.state();
        const blue = V25.ai._actors().filter((a) => a.team === 'blue' && a.kind !== 'player').sort((x, y) => x.id - y.id);
        bot = blue[blue.length - 1];
        mate = blue[0];   // (the lower id is the one that pushes)
        const out = [];
        for (const [task, pace] of [['toPlant', 'run'], ['plant', 'walk']]) {
            for (const [mx, mz] of [[5.9, -31.0], [5.9, -31.3], [6.1, -31.0], [6.0, -30.8], [5.6, -31.2]]) {
                for (const [bx, bz] of [[4.6, -31.4], [5.1, -30.8], [4.7, -30.5]]) {
                    // (nothing carried over from the start before: a planned path lasts 2 s if its goal is the same)
                    for (const x of blue) { x.goal = null; x.v30Mark = null; x.v30PastUntil = 0; x.stuckT = 0; x.stuckStage = 0; x.path.navLen = 0; x.path.navReplanAt = 0; }
                    let k = 0;
                    for (const x of blue) if (x !== bot && x !== mate) V25.ai.dev.place(x.id, far.x + 2 * k++, far.z);
                    V25.ai.dev.place(mate.id, mx, mz);
                    V25.ai.dev.place(bot.id, bx, bz);
                    S.spike.carrier = bot;
                    matchMode.phaseEndsAt = performance.now() + 60000;   // the starts together run longer than a round
                    V25.ai.v30.setGoal(mate, mx, mz, 'hold', 'lurk');
                    V25.ai.v30.setGoal(bot, 9, -39, pace, task);
                    bot.nextThink = Infinity; bot.blindUntil = 0; bot.stimUntil = bot.hasteUntil = bot.slowedUntil = bot.concussedUntil = 0;
                    let secs = -1;
                    for (let i = 0; i < 120 && secs < 0; i++) {
                        V25.ai.dev.fast(100);
                        const p = V25.ai.v30.posOf(bot);
                        if (Math.hypot(p.x - 9, p.z + 39) < 1.8) secs = (i + 1) / 10;
                    }
                    const end = V25.ai.v30.posOf(bot);
                    out.push({ task, mate: [mx, mz], from: [bx, bz], secs, phase: matchMode.phase, ends: [+end.x.toFixed(1), +end.z.toFixed(1)] });
                }
            }
        }
        return out;
    });
    assert.equal(rows.length, 30);
    assert.ok(rows.every((r) => r.phase === 'live'), 'all in the one live round: ' + JSON.stringify(rows.filter((r) => r.phase !== 'live')[0]));
    assert.deepEqual(rows.filter((r) => r.secs < 0), [], 'every start reaches the plant spot within 12 s');
    assert.deepEqual(errors, []);
});

// A bot with no way round an ability wall waits for it, but only while the wall stands and its order does
test('a bot waiting at an ability wall goes as soon as it is ordered elsewhere or the wall drops', { timeout: 600000 }, async () => {
    const { errors, evaluate } = await boot({ file: GAME, quality: 'low' });
    const rows = await evaluate(() => {
        let bot = null;
        V30.on('simStep', () => {
            if (game.health > 0) { game.health = 100; game.shield = 50; }
            if (!bot) return;
            // (the dormant sides' utility still works: a turret or a molotov already down would hurt, slow or in the end
            // kill the walkers)
            const S = V25.ai.v30.state();
            S.aiZones.length = 0; S.aiDeployables.length = 0; S.pending.length = 0;
            for (const a of V25.ai._actors()) if (a.team === bot.team && a.kind !== 'player') { a.hp = 100; a.armor = 50; }
            for (const a of V25.ai._actors()) if (a !== bot && a.kind !== 'player') { a.nextThink = Infinity; a.pace = 'hold'; a.target = null; a.blindUntil = performance.now() + 1000; }
            bot.target = null;
        });
        game.userSettings.v30AiMind = 'off';
        V25.ai.dev.setSeed(5);
        tacticalDirector.setGameMode('wave');
        rebuildMapPreset('bind');
        tacticalDirector.setGameMode('match');
        matchMode.round = 0;
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        for (const a of V25.ai._actors()) a.nextThink = Infinity;   // (no bot is to think, from the start: as above)
        V25.ai.dev.fast(50);
        const far = mapLayout().spawns.attack, cc = characterController;
        cc.position.set(far.x, cc.standHeight, far.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        const S = V25.ai.v30.state();
        const blue = V25.ai._actors().filter((a) => a.team === 'blue' && a.kind !== 'player').sort((x, y) => x.id - y.id);
        bot = blue[0];
        const at = () => { const p = V25.ai.v30.posOf(bot); return { x: p.x, z: p.z }; };
        return ['stays', 'new order', 'wall gone'].map((what) => {
            matchMode.phaseEndsAt = performance.now() + 60000;
            let k = 0;
            for (const x of blue) if (x !== bot) V25.ai.dev.place(x.id, far.x + 2 * k++, far.z);
            V25.ai.dev.place(bot.id, 5.1, -31);
            bot.goal = null; bot.stuckT = 0; bot.stuckStage = 0; bot.v30WaitUntil = 0; bot.v30PastUntil = 0; bot.path.navLen = 0; bot.path.navReplanAt = 0;
            bot.nextThink = Infinity; bot.blindUntil = 0; bot.stimUntil = bot.hasteUntil = bot.slowedUntil = bot.concussedUntil = 0;
            // walls closed round the bot: no way round on the walk grid, and nothing to slide along to a way out
            const from = at(), R = 2;
            const corners = [[-R, -R], [R, -R], [R, R], [-R, R]].map(([i, j]) => [from.x + i, from.z + j]);
            const box = corners.map((q, n) => ({ x1: q[0], z1: q[1], x2: corners[(n + 1) % 4][0], z2: corners[(n + 1) % 4][1], blocksMove: true, until: performance.now() + 120000 }));
            S.aiWalls.push(...box);
            // (the goal lies past a corner of the box: against a flat wall a bot slides along it and need not wait)
            V25.ai.v30.setGoal(bot, from.x + 8, from.z + 8, 'run', 'execute');
            const before = { stuck: S.tel.stuck, recover: S.tel.recover };
            let waited = false;
            // (run into the corner first, with the earlier steps of the stuck recovery held off: its sidestep can carry a
            // bot over an ability wall. Then from the last step before the wait, as often as it takes to catch a tick on
            // which the bot does not budge: how long it would take to get there by itself varies)
            for (let i = 0; i < 40; i++) { bot.stuckT = 0; V25.ai.dev.fast(50); }
            for (let i = 0; i < 200 && !waited; i++) {
                bot.stuckT = 2.35; bot.stuckStage = 1;
                V25.ai.dev.fast(50);
                waited = bot.v30WaitUntil > performance.now();
            }
            const stop = at();
            if (what === 'new order') V25.ai.v30.setGoal(bot, stop.x - 6, stop.z, 'run', 'fallback');
            if (what === 'wall gone') for (const w of box) S.aiWalls.splice(S.aiWalls.indexOf(w), 1);
            let movedMs = -1;
            for (let i = 0; i < 20 && movedMs < 0; i++) {
                V25.ai.dev.fast(50);
                const p = at();
                if (Math.hypot(p.x - stop.x, p.z - stop.z) > 0.3) movedMs = (i + 1) * 50;
            }
            for (const w of box) { const i = S.aiWalls.indexOf(w); if (i >= 0) S.aiWalls.splice(i, 1); }
            return { what, waited, movedMs, stuck: S.tel.stuck - before.stuck, recover: S.tel.recover - before.recover, phase: matchMode.phase };
        });
    });
    const got = JSON.stringify(rows);
    assert.ok(rows.every((r) => r.phase === 'live' && r.waited), 'each case got as far as waiting at the wall: ' + got);
    assert.deepEqual(rows.map((r) => [r.stuck, r.recover]), [[0, 0], [0, 0], [0, 0]], 'waiting is not counted as stuck: ' + got);
    assert.equal(rows[0].movedMs, -1, 'with the wall and the order unchanged it stands: ' + got);
    assert.ok(rows[1].movedMs > 0 && rows[1].movedMs <= 500, 'a new order is followed at once: ' + got);
    assert.ok(rows[2].movedMs > 0 && rows[2].movedMs <= 500, 'it goes on as soon as the wall drops: ' + got);
    assert.deepEqual(errors, []);
});

// Both results let go of the mouse, which the game otherwise answers with the pause menu, over the result (as on V2.8.1
// onwards). A real click takes a real mouse lock in headless Chromium
test('a Deathmatch, range or surrendered result stays on screen when the mouse was captured', { timeout: 600000 }, async () => {
    const { page, errors, evaluate, frames } = await open(boot);   // the real lock: a captured mouse is what is tested
    const shown = (id) => evaluate((key) => {
        const el = document.getElementById(key);
        return { locked: !!document.pointerLockElement, menu: mainMenu.open, result: el.classList.contains('visible') && getComputedStyle(el).visibility };
    }, id);
    // In play, with the mouse held by the element a click or a closed panel leaves holding it
    const hold = async (mode, canvas) => {
        await evaluate((m) => { mainMenu.selecting = false; mainMenu.started = true; tacticalDirector.setGameMode(m); mainMenu.hide(); }, mode);
        await frames(3);
        if (canvas) await evaluate(() => { document.exitPointerLock(); renderer.domElement.requestPointerLock(); });
        else await page.mouse.click(320, 180);
        await frames(3);
        await evaluate(() => { if (mainMenu.open) mainMenu.hide(); });
        await frames(2);
        assert.equal(await evaluate(() => !!document.pointerLockElement), true, 'the mouse is held');
    };

    await hold('deathmatch', false);
    await evaluate(() => dmMode.finish());
    await frames(5);
    assert.deepEqual(await shown('dm-result'), { locked: false, menu: false, result: 'visible' });

    await hold('range', true);
    await evaluate(() => tacticalDirector.completeRangeChallenge(performance.now()));
    await frames(5);
    assert.deepEqual(await shown('range-scorecard'), { locked: false, menu: false, result: 'visible' });

    // A surrender vote lets go of the mouse to be clicked, which pauses; the match it ends is not left behind that
    await evaluate(() => {
        document.getElementById('range-scorecard').classList.remove('visible');
        window.__v26SkipBanners = true;
        V26.competitive.evaluateSurrenderVote = () => ({ ok: true, passed: true, yesCount: 5, total: 5, votes: [] });
    });
    await hold('match', false);
    await page.keyboard.press('F10');
    await page.click('#v26-surr-go');
    await page.waitForFunction(() => matchMode.phase === 'over', null, { timeout: 60000 });
    await frames(5);
    assert.deepEqual(await shown('match-result'), { locked: false, menu: false, result: 'visible' });

    // With no result up, letting go of the mouse still pauses
    await hold('wave', false);
    await evaluate(() => document.exitPointerLock());
    await page.waitForFunction(() => mainMenu.open, null, { timeout: 60000 });
    assert.deepEqual(errors, []);
});
