// Ascension training (V3.0 block TRAINING): every drill runs to a score through the TRAINING screen, a seed gives the
// same layout again, trends and recommendations wait for enough data, drills leave no ranked or career records, and
// keyboard, controller and the storage opt-out are honoured.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { bootStandIn: boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const HELPERS = () => {
    window.__aimAt = (p) => {
        const cam = camera.position, dx = p.x - cam.x, dy = p.y - cam.y, dz = p.z - cam.z;
        camera.rotation.set(Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(-dx, -dz), 0, 'YXZ');
    };
    // A first-bullet shot: the last spray is over and the camera has settled
    window.__fire = () => { game.lastShot = 0; game.recoilHeat = 0; game.recoilAccumPitch = 0; game.recoilAccumYaw = 0; shoot(); };
};
const open = async (options) => {
    const g = await boot(Object.assign({ file: GAME, quality: 'low' }, options));
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    g.page.setDefaultTimeout(180000);
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    await g.evaluate(HELPERS);
    return g;
};
const noErrors = (g) => assert.deepEqual(g.errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);
const until = (g, fn, arg) => g.page.waitForFunction(fn, arg === undefined ? null : arg, { timeout: 180000, polling: 50 });
const VIEW = '#v30-view-training';
const tr = (act, v) => `${VIEW} [data-tr="${act}"]${v === undefined ? '' : `[data-v="${v}"]`}`;
const viewText = (g) => g.evaluate(() => V30.viewContainer('training').textContent.replace(/\s+/g, ' '));
async function openTraining(g, page = 'plan') {
    await g.evaluate(() => mainMenu.show('pause'));
    await g.page.click('#main-menu [data-act="modes"]');
    await g.page.click('#main-menu [data-act="training"]');
    if (page !== 'plan') await g.page.click(tr('tab', page));
}
const killEnemies = (g) => g.evaluate(() => {
    for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso');
});
async function live(g) {
    for (let i = 0; i < 40; i++) {
        // Looked at and skipped in one call: a phase that ends between two calls would have its successor, a live round, timed out
        const phase = await g.evaluate(() => {
            const p = matchMode.phase;
            if (p !== 'live' && p !== 'over') { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); }
            return p;
        });
        if (phase === 'live' || phase === 'over') return;
        await g.frames(2);
    }
    assert.fail('no live round');
}
const cardText = (g) => g.evaluate(() => {
    const el = document.getElementById('v30-md-result');
    return el && el.classList.contains('visible') ? el.textContent.replace(/\s+/g, ' ') : null;
});
// Everything this browser has stored: localStorage and every IndexedDB store
const stored = (g) => g.evaluate(async () => {
    const ls = {}, db = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); }
    const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    for (const info of await indexedDB.databases()) {
        const d = await req(indexedDB.open(info.name));
        for (const s of Array.from(d.objectStoreNames)) db[info.name + '/' + s] = JSON.stringify(await req(d.transaction(s, 'readonly').objectStore(s).getAll()));
        d.close();
    }
    return { ls, db };
});

// Which way to press next to get from the focused button to another, worked out from where the buttons are by the rule
// the menus use (the nearest one in the direction pressed). root: a selector, or the controller's menu root
function route({ root, sel, pad }) {
    const el = pad ? (aimTrainer.active && !mainMenu.open ? aimTrainer.el : gamepadController.menuRoot()) : document.querySelector(root);
    const t = el && el.querySelector(sel);
    if (!t) return 'missing';
    const from = pad ? gamepadController.navFocus : document.activeElement;
    if (from === t) return 'there';
    const items = gamepadController.focusables(el);
    if (!from || items.indexOf(from) < 0) return 'Down';
    const at = items.map((b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const dirs = { Up: [0, -1], Down: [0, 1], Left: [-1, 0], Right: [1, 0] };
    const next = (k, [dx, dy]) => {
        let best = -1, score = Infinity;
        at.forEach((b, j) => {
            const vx = b.x - at[k].x, vy = b.y - at[k].y, along = vx * dx + vy * dy;
            if (j === k || along <= 4) return;
            const sc = along + Math.abs(vx * dy - vy * dx) * 2.5;
            if (sc < score) { score = sc; best = j; }
        });
        return best;
    };
    const start = items.indexOf(from), goal = items.indexOf(t), seen = new Map([[start, '']]), queue = [start];
    while (queue.length && !seen.has(goal)) {
        const k = queue.shift();
        for (const name in dirs) { const j = next(k, dirs[name]); if (j >= 0 && !seen.has(j)) { seen.set(j, seen.get(k) || name); queue.push(j); } }
    }
    return seen.get(goal) || 'unreachable';
}
async function arrows(g, root, sel) {
    for (let i = 0; i < 30; i++) {
        const d = await g.evaluate(route, { root, sel });
        if (d === 'there') return;
        assert.ok(d !== 'missing' && d !== 'unreachable', `${sel}: ${d}`);
        await g.page.keyboard.press('Arrow' + d);
    }
    assert.fail('the arrows never reached ' + sel);
}

// The countdown takes 3 s of capped frame time: cut it short, then the drill is live
async function goLive(g) {
    await g.evaluate(() => { aimTrainer.countdown = 0; });
    await until(g, () => aimTrainer.state === 'live');
}
// Start an aim drill from its card on the DRILLS page
async function startCard(g, id, live = goLive) {
    await g.page.click(tr('start', id));
    assert.deepEqual(await g.evaluate(() => [mainMenu.open, game.gameMode, aimTrainer.drill, aimTrainer.hub, game.weapons[game.activeWeapon].gunId]),
        [false, 'aim', id, true, 'vandal'], id + ' starts with the Vandal');
    await live(g);
}
// Live, with one shot into the air before the first target can be up. That comes after a second of game time, which the
// frames between two calls from here can add up to
const goLiveShooting = (g) => g.evaluate(() => new Promise((done) => {
    aimTrainer.countdown = 0;
    const shot = () => {
        if (aimTrainer.state !== 'live') { requestAnimationFrame(shot); return; }
        camera.rotation.set(1.2, 0, 0, 'YXZ'); __fire();
        aimTrainer.run.nextAt = Infinity;   // no target until one is asked for
        done();
    };
    requestAnimationFrame(shot);
}));
const timeUp = async (g) => { await g.evaluate(() => { aimTrainer.t = 999; }); await until(g, () => aimTrainer.state === 'done'); };
const lastRun = (g) => g.evaluate(() => { const r = V30.training.data().runs; return r[r.length - 1] || null; });
const doneCard = (g) => g.evaluate(() => aimTrainer.el.textContent.replace(/\s+/g, ' '));
// From the result card back to the DRILLS page, with the card's own button
async function backToDrills(g) {
    await g.page.click('#aim-trainer [data-tr="hub"]');
    assert.deepEqual(await g.evaluate(() => [mainMenu.open, mainMenu.view]), [true, 'training']);
    await g.page.click(tr('tab', 'drills'));
}
const hitAll = (g, n) => g.evaluate((n) => { for (let i = 0; i < n; i++) { const t = aimTrainer.targets.find((x) => x.alive); __aimAt(t.mesh.position); __fire(); } }, n);

test('Training: under MODES, every drill listed and explained, nothing recommended without data, keyboard reaches it', { timeout: 600000 }, async () => {
    const g = await open();
    const { page, frames, evaluate } = g;
    await evaluate(() => mainMenu.show('pause'));
    await page.click('#main-menu [data-act="modes"]');
    assert.deepEqual(await evaluate(() => {
        const list = Array.from(document.querySelectorAll('.mm-view[data-view="modes"] button'));
        const i = list.findIndex((b) => b.dataset.act === 'training');
        return [i > 0 && list[i - 1].dataset.mode, document.querySelectorAll('.mm-view[data-view="main"] [data-act="training"]').length];
    }), ['aim', 0], 'the button sits after AIM TRAINER, not on the first screen');
    await page.click('#main-menu [data-act="training"]');
    assert.equal(await evaluate(() => mainMenu.view), 'training');
    let text = await viewText(g);
    assert.match(text, /SUGGESTED SESSION.*Not enough data to recommend/);
    assert.doesNotMatch(text, /Browser storage is off/);
    assert.deepEqual(await evaluate(() => Array.from(document.querySelectorAll('#v30-view-training .v30-tr-signal')).map((s) => s.classList.contains('few'))), Array(13).fill(true), 'every figure says it has too little data');
    assert.match(text, /0 of 30 kills needed/);

    await page.keyboard.press('KeyE');
    assert.equal(await evaluate(() => document.querySelectorAll('#v30-view-training .v30-tr-card').length), 10);
    text = await viewText(g);
    for (const name of ['GRIDSHOT', 'FLICK', 'TRACKING', 'REACTION', 'RECOIL', 'STOP & SHOOT', 'RETAKE', 'POST-PLANT', 'CLUTCH 1 v 3', 'TEAM EXECUTE']) assert.ok(text.includes(name), name);
    for (const d of await evaluate(() => V30.training.drills())) for (const m of d.metrics) assert.ok(m.help.length > 10, d.id + ' ' + m.k + ' is explained');
    await page.keyboard.press('KeyE');
    assert.match(await viewText(g), /No training runs recorded yet/);
    await page.keyboard.press('KeyQ');

    // Arrows reach a seed button; Enter presses it and keeps the focus there
    await arrows(g, '.mm-view[data-view="training"]', '[data-tr="seed-up"][data-v="flick"]');
    await page.keyboard.press('Enter');
    await frames(2);
    assert.equal(await evaluate(() => V30.training.seed('flick')), 2);
    assert.deepEqual(await evaluate(() => [document.activeElement.dataset.tr, document.activeElement.dataset.v]), ['seed-up', 'flick']);
    await page.keyboard.press('Escape');
    assert.equal(await evaluate(() => mainMenu.view), 'modes', 'Escape goes back to MODES');

    const [programs, watermark] = await programState(page);
    assert.equal(programs, watermark, 'no new shader programs');
    noErrors(g);
});

test('Training: each aim drill runs to a score from the screen, a seed lays it out the same again, the gun comes back', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, frames, evaluate } = g;
    await evaluate(() => { game.userSettings.localStorageEnabled = true; applyGunDef('phantom'); switchWeapon('knife'); });
    const gear = await evaluate(() => [game.activeWeapon, game.primaryVariant]);

    // Gridshot, twice on seed 1 and once on seed 2
    const layout = async () => { await startCard(g, 'gridshot'); const l = await evaluate(() => aimTrainer.layout.slice(0, 3)); return l; };
    await openTraining(g, 'drills');
    const first = await layout();
    assert.equal(first.length, 3);
    await hitAll(g, 3);
    await timeUp(g);
    let run = await lastRun(g);
    assert.deepEqual([run.d, run.s, run.g, run.m.accuracy], ['gridshot', 1, 'vandal', 100]);
    assert.ok(run.v >= 300 && run.v === run.m.score, 'score ' + run.v);
    assert.match(await doneCard(g), /seed 1 with the Vandal.*1 run recorded.*Too little data for a trend \(1 of 4 runs\)/);
    await backToDrills(g);
    assert.deepEqual(await layout(), first, 'the same seed puts the same targets up');
    await hitAll(g, 2);
    await timeUp(g);
    await backToDrills(g);
    await page.click(tr('seed-up', 'gridshot'));
    assert.notDeepEqual(await layout(), first, 'another seed, another layout');
    await timeUp(g);
    assert.equal(await evaluate(() => V30.training.data().runs.length), 2, 'a run with no shot is not recorded');
    assert.match(await doneCard(g), /Nothing was measured/);
    await backToDrills(g);

    // Flick and Tracking
    await startCard(g, 'flick');
    const flick = await evaluate(() => aimTrainer.layout[0]);
    await hitAll(g, 1);
    await timeUp(g);
    assert.equal((await lastRun(g)).d, 'flick');
    await backToDrills(g);
    await startCard(g, 'flick');
    assert.deepEqual(await evaluate(() => aimTrainer.layout[0]), flick);
    await openTraining(g, 'drills');

    await startCard(g, 'tracking');
    const path = await evaluate(() => aimTrainer.layout[0]);
    for (let i = 0; i < 6; i++) { await evaluate(() => __aimAt(aimTrainer.targets[0].mesh.position)); await frames(1); }
    await timeUp(g);
    run = await lastRun(g);
    assert.equal(run.d, 'tracking');
    assert.ok(run.m.onTarget > 0 && run.v === run.m.onTarget, 'on target ' + run.v);
    await backToDrills(g);
    await startCard(g, 'tracking');
    assert.deepEqual(await evaluate(() => aimTrainer.layout[0]), path);
    await openTraining(g, 'drills');

    // Reaction: one early shot, then twelve targets
    const react = async () => {
        await startCard(g, 'reaction', goLiveShooting);
        for (let i = 0; i < 12; i++) {
            // Aimed and fired in the frame that puts the target up: a target lasts 2 s of real time, which the round
            // trips between test and page can use up on a slow machine
            await evaluate(() => new Promise((done) => {
                aimTrainer.run.nextAt = aimTrainer.t;
                const fire = () => {
                    if (!aimTrainer.targets[0].alive) { requestAnimationFrame(fire); return; }
                    __aimAt(aimTrainer.targets[0].mesh.position); __fire(); __fire();   // a click held for a second bullet
                    aimTrainer.run.nextAt = Infinity;   // the next one waits to be asked for, or a slow call lets it time out
                    done();
                };
                requestAnimationFrame(fire);
            }));
        }
        await until(g, () => aimTrainer.state === 'done');
        return evaluate(() => aimTrainer.layout.slice());
    };
    const trials = await react();
    assert.equal(trials.length, 12);
    run = await lastRun(g);
    assert.deepEqual([run.d, run.m.early, run.m.timeouts], ['reaction', 1, 0]);
    assert.ok(run.v > 0 && run.v < 2000 && run.v === run.m.median, 'median ' + run.v);
    await backToDrills(g);
    assert.deepEqual(await react(), trials, 'the same seed gives the same twelve places');
    await backToDrills(g);

    // A target too slow to hit: a shot before any frame without it has been drawn (a slow machine still shows it) is
    // that target's shot, one well after is early
    await startCard(g, 'reaction');
    const late = await evaluate(() => new Promise((done) => {
        const t = aimTrainer.targets[0];
        const up = () => {
            if (!t.alive) { requestAnimationFrame(up); return; }
            t.bornAt -= 2000;   // overdue: the next frame takes it away
            requestAnimationFrame(gone);
        };
        const gone = () => {
            if (t.alive) { requestAnimationFrame(gone); return; }
            aimTrainer.run.nextAt = Infinity;   // no next target while this is measured
            const until = performance.now() + 300;
            while (performance.now() < until);   // that frame takes 300 ms to reach the screen
            __fire();
            const first = aimTrainer.run.early, f0 = frameIndex;
            const later = () => {
                if (frameIndex < f0 + 2) { requestAnimationFrame(later); return; }
                setTimeout(() => { __fire(); done([aimTrainer.run.timeouts, first, aimTrainer.run.early]); }, 300);
            };
            requestAnimationFrame(later);
        };
        aimTrainer.run.nextAt = aimTrainer.t;
        requestAnimationFrame(up);
    }));
    assert.deepEqual(late, [1, 0, 1], 'timed out, then not early on the screen that still showed it, early after');
    await openTraining(g, 'drills');

    // Recoil: five sprays of ten bullets
    await startCard(g, 'recoil');
    const spot = await evaluate(() => aimTrainer.layout[0]);
    // A burst of three does not count; a frame between sprays refills the magazine, as in play
    for (const n of [3, 10, 10, 10, 10, 10]) {
        await evaluate((n) => {
            game.lastShot = 0; game.recoilHeat = 0; game.recoilAccumPitch = 0; game.recoilAccumYaw = 0;
            for (let i = 0; i < n; i++) {
                __aimAt(aimTrainer.targets[0].mesh.position);
                if (i) game.lastShot = Date.now() - game.weapons[game.activeWeapon].fireRate - 5;
                shoot();
            }
        }, n);
        await frames(2);
    }
    await until(g, () => aimTrainer.state === 'done');
    run = await lastRun(g);
    assert.deepEqual([run.d, run.m.sprays], ['recoil', 5]);
    assert.ok(run.m.onTarget > 0 && run.m.onTarget <= 100 && run.m.error >= 0, JSON.stringify(run.m));
    assert.equal(await evaluate(() => aimTrainer.run.short), 1);
    await backToDrills(g);
    await startCard(g, 'recoil');
    assert.deepEqual(await evaluate(() => aimTrainer.layout[0]), spot);
    await openTraining(g, 'drills');

    // Stop & shoot: standing does not count, a shot on the move does not count, a stopped shot after moving does
    await startCard(g, 'movement');
    assert.deepEqual(await evaluate(() => aimTrainer.targets.map((t) => t.mesh.material.emissiveIntensity)), [0.8, 0.8, 0.8], 'the last drill left no glow');
    const place = await evaluate(() => aimTrainer.layout[0]);
    assert.deepEqual(await evaluate(() => { __aimAt(aimTrainer.targets[0].mesh.position); __fire(); return [aimTrainer.run.clean, aimTrainer.targets[0].alive]; }), [0, true]);
    await evaluate(() => { const cc = characterController; cc.position.x += 2; cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0); });
    await until(g, () => aimTrainer.run.armed);
    const moved = await evaluate(() => {
        characterController.velocity.set(6, 0, 0);
        __aimAt(aimTrainer.targets[0].mesh.position); __fire();
        const onTheMove = [aimTrainer.run.clean, aimTrainer.run.moving];
        characterController.velocity.set(0, 0, 0);
        __aimAt(aimTrainer.targets[0].mesh.position); __fire();
        return { onTheMove, after: [aimTrainer.run.clean, aimTrainer.run.moving] };
    });
    assert.deepEqual(moved, { onTheMove: [0, 1], after: [1, 1] });
    await timeUp(g);
    run = await lastRun(g);
    assert.deepEqual([run.d, run.m.clean, run.m.stopped], ['movement', 1, 67]);
    assert.ok(run.v > 0);
    await backToDrills(g);
    await startCard(g, 'movement');
    assert.deepEqual(await evaluate(() => aimTrainer.layout[0]), place);

    // A custom game started from the pause menu in the middle of a drill does not keep the drill's Vandal
    const customGames = async () => {
        await evaluate(() => mainMenu.show('pause'));
        await page.click('#main-menu [data-act="modes"]');
        await page.click('#main-menu [data-act="custom"]');
    };
    await customGames();
    await page.click('#v30-view-custom [data-a="new"][data-v="clutch"]');
    await page.click('#v30-view-custom [data-a="play"]');
    await frames(3);
    assert.notEqual(await evaluate(() => V30.scenario.active()), null);
    await customGames();
    await page.click('#v30-view-custom [data-a="exit"]');
    await frames(3);
    assert.equal(await evaluate(() => V30.scenario.active()), null);

    // Leaving the range gives back the gun you held
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    await frames(2);
    assert.deepEqual(await evaluate(() => [game.activeWeapon, game.primaryVariant]), gear);
    const [programs, watermark] = await programState(page);
    assert.equal(programs, watermark, 'no new shader programs');
    noErrors(g);
});

test('Training: the aim trainer picker takes the seed and the keyboard, and still lists its three drills', { timeout: 600000 }, async () => {
    const g = await open();
    const { page, frames, evaluate } = g;
    await evaluate(() => tacticalDirector.setGameMode('aim'));
    await frames(2);
    assert.deepEqual(await evaluate(() => Array.from(document.querySelectorAll('#aim-trainer .aim-card b')).map((b) => b.textContent)), ['GRIDSHOT', 'FLICK', 'TRACKING']);
    const pickText = () => evaluate(() => document.getElementById('v30-tr-pickseed').textContent);
    // Until a seed is chosen the aim trainer is as it was: new targets every run
    assert.equal(await pickText(), 'RANDOM');
    // A window open over the picker keeps its own keyboard
    await page.keyboard.press('KeyO');
    await page.focus('#v26-hub-close');
    await page.keyboard.press('ArrowDown');
    assert.equal(await evaluate(() => document.activeElement.id), 'v26-hub-close', 'the arrows stay in the hub');
    await page.keyboard.press('Enter');
    await frames(2);
    assert.equal(await evaluate(() => document.querySelectorAll('.v26-modal.open').length), 0, 'Enter presses the hub button');
    const randomRun = async () => {
        await page.click('#aim-trainer [data-aim="drill:gridshot"]');
        await goLive(g);
        const l = await evaluate(() => [aimTrainer.seed, aimTrainer.layout.slice(0, 3), document.getElementById('round-substatus').textContent]);
        await hitAll(g, 1);
        await timeUp(g);
        return l;
    };
    const one = await randomRun();
    assert.match(await doneCard(g), /on a random layout with/);
    await page.click('#aim-trainer [data-aim="again"]');
    await goLive(g);
    const again = await evaluate(() => [aimTrainer.seed, aimTrainer.layout.slice(0, 3)]);
    await timeUp(g);
    await page.click('#aim-trainer [data-aim="pick"]');
    assert.deepEqual([one[0], again[0], one[2]], [0, 0, 'GRIDSHOT • RANDOM LAYOUT']);
    assert.notDeepEqual(again[1], one[1]);
    assert.equal((await lastRun(g)).s, 0, 'recorded, as a random layout');
    assert.equal(await evaluate(() => V30.training.trend('gridshot', 0).n), 1);
    await page.click('#aim-trainer [data-tr="pick-seed"][data-v="1"]');
    assert.equal(await pickText(), '2');
    await page.waitForTimeout(500);
    await arrows(g, '#aim-trainer', '[data-aim="drill:gridshot"]');
    await page.keyboard.press('Enter');
    assert.deepEqual(await evaluate(() => [aimTrainer.state, aimTrainer.seed, aimTrainer.hub]), ['countdown', 2, false]);
    await goLive(g);
    await hitAll(g, 1);
    await timeUp(g);
    assert.equal((await lastRun(g)).s, 2);
    assert.match(await evaluate(() => document.getElementById('round-substatus').textContent), /^\w+ • SEED 2$/, 'the line under the title names the run');
    // Back at the picker, its own button opens the other drills and the plan
    await page.click('#aim-trainer [data-aim="pick"]');
    await page.click('#aim-trainer [data-tr="pick-seed"][data-v="off"]');
    assert.equal(await pickText(), 'RANDOM');
    await page.click('#aim-trainer .aim-panel [data-tr="hub"]');
    assert.deepEqual(await evaluate(() => [mainMenu.open, mainMenu.view]), [true, 'training']);
    noErrors(g);
});

test('Training: situation drills run to a score, a seed sets the same round, execute calls the play, nothing ranked or career is written', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, frames, evaluate } = g;
    await evaluate(() => {
        game.userSettings.localStorageEnabled = true;
        V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
        settingsManager.saveToStorage();
        progression.save();
        rankedLadder.save && rankedLadder.save();
        window.__rounds = [];
        V30.on('roundStart', () => {
            if (!V30.scenario.active()) return;
            const S = V25.ai.v30.state();
            window.__rounds.push({ map: game.mapPreset, agent: game.activeAgent, red: S.red.map((x) => [x.agentId, x.gun, Math.round(x.ref.mesh.position.x), Math.round(x.ref.mesh.position.z)]), blue: S.blue.map((x) => [x.agentId, x.gun]) });
        });
    });
    await frames(20);
    const before = await stored(g);
    const xp = await evaluate(() => progression.xp);
    const strip = (s) => { delete s.ls.valorant_v30_training; delete s.ls.valorant_v30_modes_results; return s; };

    // The same seed gives the same definition; another seed another
    const defs = await evaluate(() => ['retake', 'postplant', 'clutch', 'execute'].map((id) => {
        const a = V30.training.scenarioFor(id, 5), b = V30.training.scenarioFor(id, 5), c = V30.training.scenarioFor(id, 6);
        const seeds = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => V30.scenario.validate(V30.training.scenarioFor(id, n)).errors.join(';'));
        return { same: JSON.stringify(a) === JSON.stringify(b), differs: JSON.stringify(a) !== JSON.stringify(c), errors: seeds.filter(Boolean) };
    }));
    for (const d of defs) assert.deepEqual(d, { same: true, differs: true, errors: [] });

    const play = async (id, finish) => {
        await openTraining(g, 'drills');
        await page.click(tr('start', id));
        await until(g, (id) => { const a = V30.scenario.active(); return !!a && a.def.id === 'training.' + id + '.1'; }, id);
        await finish();
        await until(g, () => { const el = document.getElementById('v30-md-result'); return !!el && el.classList.contains('visible') && !!el.querySelector('.v30-tr-result'); });
        const run = await lastRun(g);
        assert.deepEqual([run.d, run.s], [id, 1]);
        assert.ok(run.v >= 0 && run.v <= 1000 && (run.m.won === 0 || run.m.won === 1), JSON.stringify(run));
        assert.match(await cardText(g), /on seed 1\..*1 run recorded/);
        return run;
    };
    const wipeOut = async () => { await live(g); await frames(3); await killEnemies(g); };

    // Retake: let the spike go off
    let run = await play('retake', async () => {
        await live(g);
        await frames(3);
        assert.equal(await evaluate(() => tacticalDirector.spikeState), 'planted');
        await evaluate(() => { tacticalDirector.spikeDetonateAt = performance.now() + 50; });
    });
    assert.equal(run.m.won, 0);
    assert.ok(run.v < 600);
    // Restart from the card: the same round again
    await page.click('#v30-md-result [data-r="restart"]');
    await frames(3);
    const rounds = await evaluate(() => __rounds.slice());
    assert.equal(rounds.length, 2);
    assert.deepEqual(rounds[1], rounds[0], 'the same seed starts the same round');

    run = await play('postplant', wipeOut);
    assert.equal(run.m.won, 1);
    assert.ok(run.v >= 600);
    run = await play('clutch', wipeOut);
    assert.equal(run.m.won, 1);

    run = await play('execute', async () => {
        await until(g, () => !!V30.playbook.current());
        assert.equal(await evaluate(() => V30.playbook.current().type), 'execute');
        await live(g);
        await frames(3);
        // The one with the flash goes down before throwing it: a teammate takes it over, and it is one throw, not two
        await evaluate(() => {
            const m = V30.playbook.log(matchMode.round).mates.find((x) => x.agent === 'gekko');
            const a = V25.ai.v30.state().byId[m.actor];
            a.alive = false; a.hp = 0; a.g.visible = false;
        });
        await until(g, () => V30.playbook.log(matchMode.round).mates.some((m) => m.utility.some((u) => u.covered)));
        await page.keyboard.press('Digit5');
        await frames(3);
        await killEnemies(g);
    });
    const call = await evaluate(() => V30.training.data().calls.slice(-1)[0]);
    assert.deepEqual([call.ctx, call.type, call.expected > 0, call.arrived !== null], ['drill', 'execute', true, true], JSON.stringify(call));
    assert.equal(run.m.inPosition, Math.round(call.arrived / call.expected * 100));
    assert.match(await cardText(g), /GO with \d of \d in position; \d+ of 3 utility cast/);

    // Out through the card's TRAINING button: how things were, and only training (and custom-game results) written
    await page.click('#v30-md-result [data-tr="hub"]');
    assert.deepEqual(await evaluate(() => [V30.scenario.active(), mainMenu.view, currentModeId()]), [null, 'training', 'wave']);
    await frames(20);
    // The four finished situation drills count toward the drill achievements (too few to unlock one), and only there
    const after = await stored(g), cosmetics = (s) => JSON.parse(s.ls.valorant_v30_cosmetics || '{"counters":{}}');
    assert.equal(cosmetics(after).counters.drill, (cosmetics(before).counters.drill || 0) + 4);
    assert.deepEqual(cosmetics(after).earned, cosmetics(before).earned || {});
    const rest = (s) => { delete s.ls.valorant_v30_cosmetics; return strip(s); };
    assert.deepEqual(rest(after), rest(before));
    assert.equal(await evaluate(() => progression.xp), xp);
    noErrors(g);
});

// A stored history with junk in it, there before the game loads
const HISTORY = () => {
    if (sessionStorage.getItem('v30-seeded')) return;
    sessionStorage.setItem('v30-seeded', '1');
    const run = (d, s, v, m) => ({ d, s, g: d === 'reaction' ? 'vandal' : '', t: 1, v, m });
    const runs = [];
    for (let i = 0; i < 90; i++) runs.push(run('flick', 1, 100, { score: 100, accuracy: 50 }));
    for (const v of [700, 690, 520, 500]) runs.push(run('reaction', 1, v, { median: v }));
    for (const v of [500, 600, 700]) runs.push(run('reaction', 2, v, { median: v }));
    runs.push(run('nothing', 1, 1, {}), run('reaction', -4, 1, {}), { d: 'reaction' }, null, run('recoil', 1, 'x', {}));
    localStorage.setItem('valorant_v30_training', JSON.stringify({ v: 1, seeds: { flick: 7, gridshot: 'no', bogus: 3 }, runs, calls: [null, { t: 'x' }] }));
};

test('Training: figures and trends wait for enough data; recommendations and sessions follow what was recorded', { timeout: 600000 }, async () => {
    const g = await open({ initScript: HISTORY });
    const { page, frames, evaluate } = g;

    // The thresholds, one step below and at each
    const out = await evaluate(() => {
        const match = (kills, hs, deaths, rounds, ca, cw) => ({ rounds, stats: { kills, headshots: hs, deaths, clutchAttempts: ca || 0, clutchWins: cw || 0 } });
        const A = V30.training.analyse;
        const of = (data, id) => { const s = A(data).signals.find((x) => x.id === id); return [s.status, s.n]; };
        const run = (d, m) => ({ d, s: 1, g: '', t: 0, v: 0, m });
        const call = (arrived) => ({ arrived, expected: 4 });
        return {
            empty: [A({}).kind, A({}).items.length, A({}).baseline.map((i) => i.drill)],
            hs29: of({ matches: [match(10, 1, 1, 1), match(10, 1, 1, 1), match(9, 0, 1, 1)] }, 'headshots'),
            hs30: of({ matches: [match(10, 1, 1, 1), match(10, 1, 1, 1), match(10, 0, 1, 1)] }, 'headshots'),
            hsTwoMatches: of({ matches: [match(40, 1, 1, 1), match(40, 1, 1, 1)] }, 'headshots'),
            hsGood: of({ matches: [match(10, 3, 1, 1), match(10, 3, 1, 1), match(10, 3, 1, 1)] }, 'headshots'),
            deaths39: of({ matches: [match(1, 0, 39, 39)] }, 'deaths'), deaths40: of({ matches: [match(1, 0, 40, 40)] }, 'deaths'),
            clutch4: of({ matches: [match(1, 0, 1, 1, 4, 0)] }, 'clutchMatch'), clutch5: of({ matches: [match(1, 0, 1, 1, 5, 0)] }, 'clutchMatch'),
            react2: of({ runs: [run('reaction', { median: 900 }), run('reaction', { median: 900 })] }, 'reactionMs'),
            react3: of({ runs: [run('reaction', { median: 900 }), run('reaction', { median: 900 }), run('reaction', { median: 300 })] }, 'reactionMs'),
            retake3: of({ runs: [0, 0, 0].map((won) => run('retake', { won })) }, 'retakeDrill'), retake4: of({ runs: [0, 0, 0, 1].map((won) => run('retake', { won })) }, 'retakeDrill'),
            calls5: of({ calls: [0, 0, 0, 0, 0].map(call) }, 'timing'), calls6: of({ calls: [4, 4, 1, 1, 1, 1].map(call) }, 'timing'),
            neverGone: of({ calls: [1, 2, 3, 4, 5, 6].map(() => ({ arrived: null, expected: null })) }, 'timing'),
            form3: of({ career: [{ r: 0.5 }, { r: 0.5 }, { r: 0.5 }] }, 'form'), form4: of({ career: [{ r: 0.5 }, { r: 0.5 }, { r: 0.5 }, { r: 0.5 }] }, 'form'),
            clear: (() => { const a = A({ matches: [match(30, 12, 10, 45)] }); return [a.kind, a.items.length]; })(),
            personal: (() => { const a = A({ matches: [match(20, 0, 40, 20), match(20, 0, 2, 20), match(20, 0, 2, 20)], calls: [0, 0, 0, 0, 0, 0].map(call) }); return [a.kind, a.items.map((i) => i.drill), a.items[0].reason]; })()
        };
    });
    assert.deepEqual(out.empty, ['none', 0, ['reaction', 'flick', 'movement']]);
    assert.deepEqual([out.hs29, out.hs30, out.hsTwoMatches, out.hsGood], [['few', 29], ['flag', 30], ['few', 80], ['ok', 30]]);
    assert.deepEqual([out.deaths39, out.deaths40, out.clutch4, out.clutch5], [['few', 39], ['flag', 40], ['few', 4], ['flag', 5]]);
    assert.deepEqual([out.react2, out.react3, out.retake3, out.retake4], [['few', 2], ['flag', 3], ['few', 3], ['flag', 4]]);
    assert.deepEqual([out.calls5, out.calls6, out.neverGone, out.form3, out.form4], [['few', 5], ['flag', 6], ['few', 0], ['few', 3], ['flag', 4]]);
    assert.deepEqual(out.clear, ['clear', 0], 'measured and fine: nothing is recommended');
    assert.equal(out.personal[0], 'personal');
    assert.deepEqual(out.personal[1], ['recoil', 'execute', 'flick'], 'worst first, one drill per weakness before a second');
    assert.match(out.personal[2], /Headshot share of your kills: 0% from 60 kills/);

    // Stored history: junk is dropped, a drill keeps 60 runs, trends need four on the same seed
    const data = await evaluate(() => V30.training.data());
    assert.deepEqual(data.seeds, { flick: 7 });
    assert.equal(data.runs.filter((r) => r.d === 'flick').length, 60);
    assert.equal(data.runs.length, 67);
    assert.equal(data.calls.length, 0);
    const trends = await evaluate(() => [V30.training.trend('reaction', 1).verdict, V30.training.trend('reaction', 1).best, V30.training.trend('reaction', 2).verdict, V30.training.trend('reaction', 2).n, V30.training.trend('flick', 1).verdict, V30.training.trend('reaction', 1, 'ghost').n]);
    assert.deepEqual(trends, ['better', 500, 'few', 3, 'flat', 0]);
    await openTraining(g, 'trends');
    const text = await viewText(g);
    assert.match(text, /REACTION.*Lower is better\..*Improving/);
    assert.match(text, /Too little data for a trend \(3 of 4 runs\)/);

    // The plan is built from it, and a session starts from the screen and marks what was run
    await page.click(tr('tab', 'plan'));
    const plan = await evaluate(() => V30.training.plan());
    assert.equal(plan.kind, 'personal');
    assert.deepEqual(plan.items.map((i) => i.drill), ['reaction', 'flick', 'gridshot'].filter((d) => plan.items.some((i) => i.drill === d)));
    assert.match(await viewText(g), /Picked from your recorded data.*Reaction drill median: \d+ ms from 7 runs/);
    assert.equal(await evaluate(() => V30.training.session()), null);
    await page.click(tr('item', '0'));
    const first = await evaluate(() => [V30.training.session().items[0].drill, aimTrainer.drill, aimTrainer.seed, V30.training.session().items[0].done]);
    assert.deepEqual(first, [plan.items[0].drill, plan.items[0].drill, plan.items[0].seed, false]);
    await goLive(g);
    if (plan.items[0].drill === 'reaction') {
        await evaluate(() => { aimTrainer.run.nextAt = aimTrainer.t; });
        // Too slow a shot and the target is taken away (2 s of real time, less than some software frames): it is shot by
        // the same call that finds it up
        await until(g, () => { const t = aimTrainer.targets[0]; if (!t.alive) return false; __aimAt(t.mesh.position); __fire(); return true; });
    } else await hitAll(g, 1);
    await timeUp(g);
    assert.equal(await evaluate(() => V30.training.session().items[0].done), true);
    const next = await evaluate(() => document.querySelector('#aim-trainer [data-tr="next"]').textContent);
    assert.match(next, /^NEXT: /);
    await page.click('#aim-trainer [data-tr="next"]');
    assert.equal(await evaluate(() => aimTrainer.drill), plan.items[1].drill);

    // Wiping storage takes the history with it; with storage off nothing is written
    await evaluate(() => settingsManager.wipeStorage());
    assert.deepEqual(await evaluate(() => [localStorage.getItem('valorant_v30_training'), V30.training.data().runs.length, V30.training.session()]), [null, 0, null]);
    await evaluate(() => { game.userSettings.localStorageEnabled = false; aimTrainer.begin('gridshot'); });
    await goLive(g);
    await hitAll(g, 1);
    await timeUp(g);
    assert.deepEqual(await evaluate(() => [V30.training.data().runs.length, localStorage.getItem('valorant_v30_training')]), [1, null]);
    await openTraining(g);
    assert.match(await viewText(g), /Browser storage is off/);
    await frames(2);
    noErrors(g);
});

test('Training: a play called in a real match is kept for the plan, and a round without a call is not', { timeout: 600000 }, async () => {
    const g = await open();
    const { page, frames, evaluate } = g;
    const buy = async () => {
        await page.waitForFunction(() => matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 180000 });
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 240000; });
        await frames(2);
    };
    await evaluate(() => { game.userSettings.localStorageEnabled = true; tacticalDirector.setGameMode('match'); });
    await buy();
    const called = await evaluate(() => V30.playbook.call(matchMode.side === 'attack' ? 'execute:A' : 'stack:A', { mode: 'call' }));
    assert.equal(called.ok, true, JSON.stringify(called));
    const side = await evaluate(() => matchMode.side);
    // A round only ends once it is live
    const winRound = async () => {
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 30; });
        await page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 180000 });
        await frames(2);
        // (the pause after the round is held: it is 4.5 s, which three slow frames outlast)
        await evaluate(() => { matchMode.endRound(true, 'TEST ROUND WON', performance.now()); matchMode.phaseEndsAt = performance.now() + 240000; });
        await frames(3);
        assert.equal(await evaluate(() => matchMode.phase), 'post');
    };
    await winRound();
    const calls = await evaluate(() => V30.training.data().calls);
    assert.equal(calls.length, 1, JSON.stringify(calls));
    assert.deepEqual([calls[0].ctx, calls[0].side, calls[0].r, calls[0].won, calls[0].arrived], ['match', side, 1, true, null], JSON.stringify(calls[0]));
    assert.ok(calls[0].planned >= calls[0].used);
    // The next round: nothing called, nothing kept
    await evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
    await buy();
    await winRound();
    assert.equal(await evaluate(() => V30.training.data().calls.length), 1);
    noErrors(g);
});

test('Training: a match in progress is not left without asking', { timeout: 600000 }, async () => {
    const g = await open();
    const { page, frames, evaluate } = g;
    await evaluate(() => tacticalDirector.setGameMode('ranked'));
    await frames(3);
    assert.deepEqual(await evaluate(() => [matchMode.active, matchMode.ranked]), [true, true]);
    assert.deepEqual(await evaluate(() => V30.training.start('clutch')), { ok: false, reason: 'match-in-progress' });
    await openTraining(g, 'drills');
    await page.click(tr('start', 'gridshot'));
    assert.match(await viewText(g), /LEAVE THE MATCH\?.*ranked match/);
    await page.click(tr('no'));
    assert.deepEqual(await evaluate(() => [matchMode.active, game.gameMode]), [true, 'match']);
    await page.click(tr('start', 'gridshot'));
    await page.click(tr('yes'));
    assert.deepEqual(await evaluate(() => [matchMode.active, game.gameMode, aimTrainer.drill, mainMenu.open]), [false, 'aim', 'gridshot', false]);
    noErrors(g);
});

// A scripted stand-in for navigator.getGamepads(), as tests/controller.test.js has
function fakePad() {
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
}
const PAD = { A: 0, B: 1, LB: 4, RB: 5, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

test('Training: the controller reaches the screen, switches tabs, starts a drill and comes back', { timeout: 600000 }, async () => {
    const g = await open({ initScript: fakePad });
    const { frames, evaluate } = g;
    const press = async (b) => {
        await evaluate((i) => __press(i, true), PAD[b]);
        await frames(2);
        await evaluate((i) => __press(i, false), PAD[b]);
        await frames(3);
    };
    const focusedData = () => evaluate(() => { const f = gamepadController.navFocus; return f ? Object.assign({}, f.dataset) : null; });
    const reach = async (sel) => {
        for (let i = 0; i < 40; i++) {
            const d = await evaluate(route, { sel, pad: true });
            if (d === 'there') return;
            assert.ok(d !== 'missing' && d !== 'unreachable', `${sel}: ${d}`);
            await press(d.toUpperCase());
        }
        assert.fail('the pad never reached ' + sel);
    };
    await evaluate(() => mainMenu.show('pause'));
    await frames(3);
    await reach('[data-act="modes"]');
    await press('A');
    await reach('[data-act="training"]');
    await press('A');
    assert.equal(await evaluate(() => mainMenu.view), 'training');
    await press('RB');
    assert.equal(await evaluate(() => document.querySelectorAll('#v30-view-training .v30-tr-card').length), 10);
    await press('RB');
    assert.match(await viewText(g), /No training runs recorded yet/);
    await press('LB');
    await reach('[data-tr="start"][data-v="flick"]');
    const drill = (await focusedData()).v;
    await press('A');
    assert.deepEqual(await evaluate(() => [mainMenu.open, aimTrainer.drill, aimTrainer.hub]), [false, drill, true]);
    await goLive(g);
    await evaluate(() => { aimTrainer.t = 999; });
    await until(g, () => aimTrainer.state === 'done');
    await reach('[data-tr="hub"]');
    await press('A');
    assert.deepEqual(await evaluate(() => [mainMenu.open, mainMenu.view]), [true, 'training']);
    await press('B');
    assert.equal(await evaluate(() => mainMenu.view), 'modes');
    noErrors(g);
});

test('Training: an aim run is filed under the gun that fired in it, not the one held at the end', { timeout: 600000 }, async () => {
    const g = await open();
    const { frames, evaluate } = g;
    await openTraining(g, 'drills');
    await startCard(g, 'flick');
    await hitAll(g, 1);
    await evaluate(() => switchWeapon('pistol'));
    await frames(3);
    await timeUp(g);
    assert.equal((await lastRun(g)).g, 'vandal', 'only the Vandal fired');
    await backToDrills(g);

    await startCard(g, 'flick');
    await hitAll(g, 1);
    await evaluate(() => switchWeapon('pistol'));
    await frames(3);
    await hitAll(g, 1);
    await timeUp(g);
    assert.equal((await lastRun(g)).g, 'mixed');
    assert.match(await doneCard(g), /with more than one gun\./);
    noErrors(g);
});
