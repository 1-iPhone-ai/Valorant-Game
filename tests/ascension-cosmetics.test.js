// Ascension cosmetics (V3.0 block COSMETICS): achievements from real events, granted once; rewards worn on the
// player card, the result screen and the headquarters; a collection view for mouse, keyboard and controller; and an
// older profile that keeps everything it had. Career matches are finished with test hooks (every defender is
// eliminated through the game's damage path).
// COS_SHOTS=<dir> saves screenshots of the screens it walks through.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { bootStandIn: boot, closeBrowser, programState } = require('./harness');
const { seedProfile, LEGACY } = require('./fixtures/profiles');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const VIEW = { width: 1280, height: 720 };
const KEY = 'valorant_v30_cosmetics';
const PAD = { A: 0, B: 1, LB: 4, RB: 5, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

// A scripted stand-in for navigator.getGamepads(): standard mapping, 18 buttons
function fakePad() {
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: () => Promise.resolve('complete') } };
    navigator.getGamepads = () => [pad, null, null, null];
    window.__tap = (i) => new Promise((done) => {
        const poll = gamepadController.poll;
        gamepadController.poll = function (delta, now) {
            gamepadController.poll = poll;
            pad.buttons[i].pressed = true; pad.buttons[i].value = 1;
            try { poll.call(this, delta, now); } finally { pad.buttons[i].pressed = false; pad.buttons[i].value = 0; done(); }
        };
    });
}

const shot = async (g, name) => {
    if (!process.env.COS_SHOTS) return;
    await g.frames(2);
    await g.page.screenshot({ path: path.join(process.env.COS_SHOTS, `cos-test-${name}.png`), timeout: 120000 });
};
const ready = async (g) => {
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    await g.frames(3);
};
const open = async (options) => {
    const g = await boot(Object.assign({ file: GAME, quality: 'low', menu: true, viewport: VIEW }, options));
    // As in the headquarters tests: a mouse click waits on about ten rendered frames, which in software can pass
    // Playwright's 30 s default on a slow runner, so clicks get the harness's loading budget
    g.page.setDefaultTimeout(180000);
    await ready(g);
    return g;
};
const reload = async (g) => {
    await g.page.reload();
    await g.page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0 && V26.competitive.state().booted, null, { timeout: 180000 });
    await g.evaluate(() => setQualitySettings('low'));
    await g.frames(6);
};
const record = (g) => g.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
const done = (g) => g.evaluate(() => V30.cosmetics.list().filter((a) => a.done).map((a) => a.id).sort());
// The toast goes up as the unlock is announced and leaves 3.2 s later, on a slow runner before the next call into the
// page. So the page itself reads it, 1.5 s after the announcement: timers run in the order they fall due, so this one
// runs before the toast's own however long a frame takes
const listen = (g) => g.evaluate(() => {
    window.__got = []; window.__toasts = [];
    V30.on('cosmetics.unlock', (u) => {
        window.__got.push(u.id);
        window.__toasts.push(new Promise((done) => setTimeout(() => {
            const t = document.querySelector('#v30-cos-toast.visible');
            done(t ? t.textContent : '');
        }, 1500)));
    });
});
const got = (g) => g.evaluate(() => window.__got.slice());
const view = (g) => g.evaluate(() => mainMenu.view);
const k = (key) => `[data-k="${key}"]`;
const openCollection = async (g) => {
    await g.page.click('.mm-view[data-view="main"] [data-act="career"]');
    await g.page.click('.mm-view[data-view="career"] [data-act="collection"]');
    await g.frames(2);
    assert.equal(await view(g), 'collection');
};
const clean = async (g) => {
    const [programs, watermark] = await programState(g.page);
    assert.equal(programs, watermark, 'no shader program after warm-up');
    assert.deepEqual(g.errors, []);
};

// ---- The match, finished with test hooks ---------------------------------------------------------------------------
const skipPhase = (g) => g.evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
const killDefence = (g) => g.evaluate(() => { for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso'); });
// Into the live part of the round that is about to start or is in its pause (damage dealt earlier would not count)
async function live(g) {
    for (let i = 0; i < 40; i++) {
        // Looked at and skipped in one call: a buy phase that runs out between two calls has been followed by the live
        // round, and "skipping" it then times that round out
        if (await g.evaluate(() => {
            if (matchMode.phase === 'live') return true;
            matchMode.phaseEndsAt = performance.now(); replayDirector.stop();
            return false;
        })) return;
        await g.frames(2);
    }
    assert.fail('no live round: ' + JSON.stringify(await g.evaluate(() => ({ mode: game.gameMode, active: matchMode.active, phase: matchMode.phase,
        endsIn: Math.round(matchMode.phaseEndsAt - performance.now()), round: matchMode.round, us: matchMode.us, them: matchMode.them,
        menu: mainMenu.open, view: mainMenu.view, lockWas: mainMenu.lockWas, dm: dmMode.active,
        scenario: V30.scenario.active() && V30.scenario.active().result }))) + ' errors: ' + JSON.stringify(g.errors));
}
// called: the player calls the first play of their side (and gives the go on attack) before the round is won
async function winRound(g, called) {
    await live(g);
    if (called) {
        assert.deepEqual(await g.evaluate(() => {
            const call = V30.playbook.call(V30.playbook.plays(matchMode.side)[0].id);
            return [call.ok, matchMode.side === 'attack' ? V30.playbook.go().ok : true];
        }), [true, true], 'the play is called');
    }
    const before = await g.evaluate(() => matchMode.us);
    for (let i = 0; i < 12; i++) {
        await killDefence(g);
        await g.frames(3);
        if (await g.evaluate((b) => matchMode.us > b, before)) return;
    }
    assert.fail('the round did not end');
}

// The next direction from the focused control to a target: a shortest path over the game's own spatial rule
function route({ selector }) {
    const gc = gamepadController, root = gc.menuRoot(), target = root && root.querySelector(selector);
    if (!target) return { missing: true };
    const items = gc.focusables(root), at = gc.navFocus;
    if (at === target) return { done: true };
    if (!items.includes(at)) return { dir: 'DOWN' };
    const rects = items.map((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const next = (i, dx, dy) => {
        let best = -1, score = Infinity;
        rects.forEach((b, j) => {
            const vx = b.x - rects[i].x, vy = b.y - rects[i].y, along = vx * dx + vy * dy;
            if (j === i || along <= 4) return;
            const s = along + Math.abs(vx * dy - vy * dx) * 2.5;
            if (s < score) { score = s; best = j; }
        });
        return best;
    };
    const DIRS = [['DOWN', 0, 1], ['UP', 0, -1], ['RIGHT', 1, 0], ['LEFT', -1, 0]];
    const start = items.indexOf(at), goal = items.indexOf(target), from = new Map([[start, null]]), queue = [start];
    while (queue.length) {
        const i = queue.shift();
        for (const [name, dx, dy] of DIRS) { const j = next(i, dx, dy); if (j >= 0 && !from.has(j)) { from.set(j, { i, name }); queue.push(j); } }
    }
    if (!from.has(goal)) return { unreachable: true };
    let j = goal;
    while (from.get(j).i !== start) j = from.get(j).i;
    return { dir: from.get(j).name };
}
const tap = async (g, button) => { await g.evaluate((i) => window.__tap(i), PAD[button]); await g.frames(2); };
async function steer(g, selector) {
    const trail = [];
    for (let i = 0; i < 60; i++) {
        const step = await g.evaluate(route, { selector });
        if (step.done) return;
        assert.ok(step.dir, `no way to ${selector}: ${JSON.stringify(step)} (${trail.join(' ')})`);
        trail.push(step.dir);
        await tap(g, step.dir);
    }
    assert.fail(`did not arrive at ${selector}: ${trail.join(' ')}`);
}
const press = async (g, selector) => { await steer(g, selector); await tap(g, 'A'); };
const padFocus = (g) => g.evaluate(() => { const f = gamepadController.navFocus; return f ? (f.dataset.k || f.dataset.act || f.id) : null; });

test('An older profile keeps every unlock and choice, and what its record shows is recognised once', { timeout: 900000 }, async () => {
    const g = await open({ initScript: seedProfile, initArg: LEGACY });
    const { evaluate, frames } = g;
    const owned = () => evaluate(() => ({ level: progression.level, skin: progression.unlocked.skin, spray: progression.unlocked.spray, card: progression.unlocked.card,
        worn: [game.userSettings.weaponSkin, progression.card, progression.spray], wins: V26.competitive.state().human.careerStats.wins }));
    const before = await owned();
    assert.equal(before.level, 5);
    assert.deepEqual(before.skin, ['ember']);
    assert.deepEqual(before.spray, ['star', 'chevrons']);
    assert.deepEqual(before.card, ['protocol', 'nightshift', 'skyline']);
    assert.equal(before.worn[0], 'ember');
    // Its one competitive win is on the record, so it is recognised; nothing else is
    assert.deepEqual(await done(g), ['first-win']);
    const first = await record(g);
    assert.equal(first.earned['first-win'].via, 'history');
    await evaluate(() => { V30.cosmetics.evaluate(); progression.save(); });
    await frames(20);
    assert.deepEqual((await record(g)).earned, first.earned);

    await listen(g);
    await reload(g);
    assert.deepEqual(await owned(), before, 'unlocks, choices and the record are as they were');
    assert.deepEqual((await record(g)).earned, first.earned, 'not granted a second time');
    assert.deepEqual(await done(g), ['first-win']);
    await clean(g);
});

test('Rewards: granted once from the profile record, worn from the collection with the mouse, kept after a reload', { timeout: 1500000 }, async () => {
    const g = await open();
    const { page, evaluate, frames } = g;
    await evaluate(() => localStorage.clear());
    await reload(g);
    await listen(g);
    assert.deepEqual(await done(g), [], 'a new profile has earned nothing');
    assert.deepEqual(await evaluate(() => [progression.unlocked.card, progression.unlocked.spray]), [['protocol'], ['star']]);
    assert.equal(await evaluate(() => V30.cosmetics.owns('finish', 'anodised')), false);
    assert.deepEqual(await evaluate(() => V30.cosmetics.equip('banner', 'eclipse')), { ok: false, reason: 'Win 3 clutches in Match or Ranked (0/3)' });

    // The 500th kill, counted by the profile itself
    await evaluate(() => { progression.stats.kills = 499; progression.onKill(false); });
    await page.waitForFunction(() => window.__got.length > 0, null, { timeout: 60000 });
    assert.deepEqual(await got(g), ['ironclad']);
    assert.match(await evaluate(() => window.__toasts[0]), /ACHIEVEMENT.*IRONCLAD.*IRONCLAD CARD \+ ANODISED WORKSHOP FINISH/);
    await evaluate(() => { progression.onKill(false); V30.cosmetics.evaluate(); progression.save(); });
    await frames(20);
    assert.deepEqual(await got(g), ['ironclad'], 'once');
    assert.deepEqual(await evaluate(() => progression.unlocked.card), ['protocol', 'ironclad']);

    // Worn from the collection (Profile, Collection)
    await openCollection(g);
    await shot(g, '01-achievements');
    assert.equal(await evaluate(() => document.querySelector('[data-k="ach:ironclad"]').dataset.done), 'true');
    assert.match(await evaluate(() => document.querySelector('[data-k="ach:ironclad"]').textContent), /NEW/);
    await page.click(k('tab:cards'));
    await page.click(k('eq:card:ironclad'));
    assert.equal(await evaluate(() => progression.card), 'ironclad');
    assert.match(await evaluate(() => document.querySelector('.v30-cos-head .v30-pc').textContent), /IRONCLAD/);
    // A locked one says what unlocks it and stays unworn
    await page.click(k('eq:banner:eclipse'), { force: true });
    assert.match(await evaluate(() => document.querySelector('.v30-cos .msg').textContent), /Locked: Win 3 clutches/);
    assert.equal(await evaluate(() => V30.cosmetics.equipped().banner), 'standard');
    await shot(g, '02-cards');
    await page.click(k('tab:titles'));
    await page.click(k('eq:title:recruit'));
    assert.equal(await evaluate(() => V30.cosmetics.equipped().title), 'RECRUIT');
    await page.click(k('eq:title:hub:COMPETITOR'));
    assert.equal(await evaluate(() => V30.cosmetics.equipped().title), 'COMPETITOR', 'a title of the competitive record is worn the same way');
    await page.click(k('eq:title:recruit'));

    // The workshop finish it unlocked can be chosen; the other stays locked
    await page.click(k('tab:sprays'));
    await page.click(k('finish:anodised'));
    assert.equal(await view(g), 'workshop');
    assert.match(await evaluate(() => document.querySelector('.ws-lock').textContent), /PEARL: Win 10 Match or Ranked games \(0\/10\)/);
    await page.click('[data-ws="finish:pearl"]', { force: true });
    assert.equal(await evaluate(() => skinWorkshop.draft.finish), 'satin');
    await page.click('[data-ws="finish:anodised"]');
    assert.equal(await evaluate(() => skinWorkshop.draft.finish), 'anodised');
    await shot(g, '03-workshop');
    await page.click('[data-ws="save"]');
    assert.equal(await evaluate(() => game.userSettings.customSkins[0].finish), 'anodised');

    // The player card in the menu shows it
    await evaluate(() => mainMenu.back());
    assert.equal(await view(g), 'main');
    assert.match(await evaluate(() => document.querySelector('#mm-card .pc-card').textContent), /IRONCLAD/);
    assert.equal(await evaluate(() => document.querySelector('#mm-card .v30-cos-tag').textContent), 'RECRUIT');
    await shot(g, '04-menu');

    const kept = await record(g);
    await reload(g);
    await listen(g);
    await frames(20);
    assert.deepEqual((await record(g)).earned, kept.earned);
    assert.deepEqual(await got(g), [], 'nothing granted again after a reload');
    assert.deepEqual(await evaluate(() => [progression.card, progression.unlocked.card, V30.cosmetics.equipped().title, game.userSettings.customSkins[0].finish]),
        ['ironclad', ['protocol', 'ironclad'], 'RECRUIT', 'anodised']);
    assert.equal(await evaluate(() => V30.cosmetics.owns('finish', 'anodised')), true);
    await clean(g);
});

test('A career fixture: the result shows what it unlocked, a result submitted again changes nothing', { timeout: 1500000 }, async () => {
    const g = await open();
    const { page, evaluate, frames } = g;
    await evaluate(() => localStorage.clear());
    await reload(g);
    await evaluate(() => {
        V30.career.create({ slot: 1, name: 'Tess', path: 'player', role: 'DUELIST', region: 'sun', seed: 31 });
        V30.career.accept(V30.career.offers()[0].id);
        window.__results = {};
        for (const n of ['roundEnd', 'matchResult', 'career.result', 'matchFinish']) V30.on(n, (p) => { window.__results[n] = p; });
    });
    await listen(g);
    await page.click('[data-act="hq"]');
    await frames(2);
    await page.click(k('play:'));
    await page.waitForFunction(() => matchMode.active && !mainMenu.open, null, { timeout: 120000 });
    await frames(3);
    const target = await evaluate(() => V30.career.nextFixture().winTarget);
    assert.ok(target >= 3, 'rounds to win: ' + target);
    for (let i = 0; i < target; i++) await winRound(g, true);
    await skipPhase(g);
    await page.waitForFunction(() => matchMode.phase === 'over', null, { timeout: 120000 });
    await frames(3);

    const earned = await done(g);
    assert.ok(earned.includes('debut'), earned.join());
    assert.ok(earned.includes('first-win'), earned.join());
    assert.deepEqual((await got(g)).slice().sort(), earned, 'each announced once');
    const result = await evaluate(() => {
        const o = matchMode.overlay, panel = o.querySelector('.v30-cos-result'), go = o.querySelector('#v30-career-continue').getBoundingClientRect();
        const box = panel.querySelector('.v30-pc').getBoundingClientRect();
        return { panels: o.querySelectorAll('.v30-cos-result').length, card: panel.querySelector('.v30-pc').textContent, text: panel.textContent,
            continueOnScreen: go.top >= 0 && go.bottom <= innerHeight && go.height > 0, cardOnScreen: box.top >= 0 && box.bottom <= go.top };
    });
    assert.equal(result.panels, 1);
    assert.match(result.card, /PROTOCOL/);
    assert.match(result.text, /UNLOCKED THIS MATCH/);
    assert.match(result.text, /DEBUT PROSPECT TITLE/);
    assert.ok(result.continueOnScreen, 'the way back stays on screen with the card under the report');
    assert.ok(result.cardOnScreen, 'the card is seen without scrolling at 1280x720');
    assert.equal(await evaluate(() => !!document.pointerLockElement), false, 'the result has let go of the mouse');
    await page.click('#v30-career-continue', { trial: true });   // nothing covers it
    await shot(g, '05-result');

    // Every round was won by eliminating the defence with the player's own shots; counted once per round
    const first = await record(g);
    assert.equal(first.counters.playWin, target, 'every round was won on a play the player called: ' + JSON.stringify(first.counters));
    assert.ok(first.counters.flawless >= 1 && first.counters.flawless <= target, 'rounds won with all five alive: ' + JSON.stringify(first.counters));
    assert.equal(first.applied.filter((x) => x.startsWith('flawless|')).length, first.counters.flawless || 0);
    assert.ok(first.applied.every((x) => /\|fx:car_/.test(x)), 'career rounds are keyed by the fixture: ' + first.applied.join());
    assert.ok((first.counters.ace || 0) >= 1, 'five kills in a round: ' + JSON.stringify(first.counters));
    assert.ok(earned.includes('clean-sweep'), earned.join());

    // The same results handed in again
    await evaluate(() => {
        for (let i = 0; i < 2; i++) for (const n of ['roundEnd', 'matchResult', 'career.result', 'matchFinish']) if (window.__results[n]) V30.emit(n, window.__results[n]);
    });
    await frames(20);
    const again = await record(g);
    assert.deepEqual(again.counters, first.counters);
    assert.deepEqual(again.earned, first.earned);
    assert.deepEqual(again.applied, first.applied);
    assert.deepEqual((await got(g)).slice().sort(), earned);
    assert.equal(await evaluate(() => matchMode.overlay.querySelectorAll('.v30-cos-result').length), 1);

    // The headquarters carries the card
    await page.click('#v30-career-continue');
    await page.waitForFunction(() => mainMenu.open && mainMenu.view === 'hq', null, { timeout: 60000 });
    await frames(3);
    assert.match(await evaluate(() => document.querySelector('.v30-hq .v30-cos-hqcard').textContent), /LEVEL \d/);
    assert.equal(await evaluate(() => document.querySelectorAll('.v30-cos-hqcard').length), 1);
    await shot(g, '06-hq');

    await reload(g);
    await listen(g);
    await evaluate(() => V30.career.load(1));
    await frames(20);
    assert.deepEqual((await record(g)).earned, first.earned);
    assert.deepEqual((await record(g)).counters, first.counters);
    assert.deepEqual(await got(g), [], 'loading the career again grants nothing');
    // Its team history and earned title are in the trophy case and the collection
    await openCollection(g);
    await page.click(k('tab:history'));
    assert.match(await evaluate(() => document.querySelector('.v30-cos-body').textContent), /TEAM HISTORY.*Tess/);
    await page.click(k('tab:titles'));
    await page.click(k('eq:title:prospect'));
    assert.equal(await evaluate(() => V30.cosmetics.equipped().title), 'PROSPECT');
    await clean(g);
});

test('Training drills count once each; a custom run counts for nothing', { timeout: 900000 }, async () => {
    const g = await open();
    const { evaluate, frames } = g;
    await evaluate(() => localStorage.clear());
    await reload(g);
    await listen(g);
    await evaluate(() => { mainMenu.selecting = false; mainMenu.started = true; mainMenu.hide(); });   // in play
    // The aim trainer's own result path
    const drill = () => evaluate(() => {
        aimTrainer.start();
        aimTrainer.begin('gridshot');
        aimTrainer.hits = 40; aimTrainer.score = 6000;
        aimTrainer.finish();
        const unlocked = aimTrainer.el.querySelector('.v30-cos-new');
        return unlocked ? unlocked.textContent : '';
    });
    assert.match(await drill(), /UNLOCKED BY THIS RUN.*QUICK DRAW QUICK DRAW SPRAY/);
    await shot(g, '12-aim-result');
    await evaluate(() => aimTrainer.stop());
    for (let i = 0; i < 8; i++) { await drill(); await evaluate(() => aimTrainer.stop()); }
    assert.equal((await record(g)).counters.drill, 9);
    // A drill another module reports: once per run id
    assert.deepEqual(await evaluate(() => [V30.cosmetics.training({ runId: 'lesson-1', kind: 'lesson' }), V30.cosmetics.training({ runId: 'lesson-1', kind: 'lesson' })]), [true, false]);
    await evaluate(() => V30.emit('training.result', { runId: 'lesson-1', kind: 'lesson' }));
    await frames(10);
    assert.equal((await record(g)).counters.drill, 10);
    assert.deepEqual(await done(g), ['quick-draw', 'warm-hands']);
    assert.deepEqual((await got(g)).slice().sort(), ['quick-draw', 'warm-hands']);
    assert.ok(await evaluate(() => progression.unlocked.spray.includes('quickdraw') && V30.cosmetics.owns('emblem', 'scope')));

    // An unlocked spray goes on the floor like any other, with no new shader program
    const sprayed = await evaluate(() => {
        progression.equip('spray', 'quickdraw');
        camera.rotation.set(-1.2, camera.rotation.y, 0, 'YXZ');
        return [progression.doSpray(performance.now()), progression.sprayMesh.geometry === progression.sprayGeo('quickdraw'), progression.sprayMesh.visible];
    });
    assert.deepEqual(sprayed, [true, true, true]);
    await frames(3);

    // The 30-bot range challenge, finished by the range's own routine: each run once
    await evaluate(() => { tacticalDirector.setGameMode('range'); for (let i = 0; i < 3; i++) tacticalDirector.completeRangeChallenge(performance.now()); });
    await frames(5);
    assert.deepEqual(await evaluate((key) => { const c = JSON.parse(localStorage.getItem(key)).counters; return [c.range, c.drill]; }, KEY), [3, 13]);
    assert.ok((await done(g)).includes('range-officer'));

    // A Deathmatch result carries the card too
    await evaluate(() => { document.getElementById('range-scorecard').classList.remove('visible'); tacticalDirector.setGameMode('deathmatch'); });
    await frames(5);
    await evaluate(() => dmMode.finish());
    await frames(3);
    const dm = await evaluate(() => {
        const o = dmMode.overlay, again = o.querySelector('#dm-again-btn').getBoundingClientRect();
        return { panels: o.querySelectorAll('.v30-cos-result .v30-pc').length, againOnScreen: again.height > 0 && again.top >= 0 && again.bottom <= innerHeight };
    });
    assert.deepEqual(dm, { panels: 1, againOnScreen: true });
    await evaluate(() => { if (mainMenu.open) mainMenu.hide(); });
    await shot(g, '11-deathmatch');
    await evaluate(() => dmMode.overlay.classList.remove('visible'));

    // A practice scenario: its rounds, kills and drills are not records, and its menus write nothing
    const before = await record(g), stored = await evaluate((key) => localStorage.getItem(key), KEY);
    await evaluate(() => { game.userSettings.aiSquad = 'off'; });
    assert.deepEqual(await evaluate(() => V30.scenario.start({
        id: 'test.wipe', label: 'Five down', map: 'bind', side: 'attack', objective: 'elim',
        team: [{ agentId: 'omen' }, { agentId: 'jett' }, { agentId: 'sova' }, { agentId: 'sage' }, { agentId: 'cypher' }],
        enemies: [{}, {}, {}, {}, {}], timeLimit: 60, buySeconds: 60, seed: 3
    }, { leave: true })), { ok: true });
    await frames(5);
    await live(g);
    await frames(3);
    for (let i = 0; i < 12 && await evaluate(() => V30.scenario.active().result === null); i++) { await killDefence(g); await frames(3); }
    assert.equal(await evaluate(() => V30.scenario.active().result && V30.scenario.active().result.won), true);
    assert.equal(await evaluate(() => V30.cosmetics.training({ runId: 'inside-custom', kind: 'lesson' })), false);
    await frames(20);
    await evaluate(() => { mainMenu.show('pause'); mainMenu.render(); V30.cosmetics.evaluate(); });
    assert.equal(await evaluate((key) => localStorage.getItem(key), KEY), stored, 'the saved record is untouched');
    const inside = await record(g);
    assert.deepEqual(inside.counters, before.counters);
    assert.deepEqual(inside.earned, before.earned);
    await clean(g);
});

test('Controller and keyboard reach the collection, its tabs and its choices', { timeout: 1800000 }, async () => {
    // Loaded at 1280x720 and then grown to 1920x1080 with the 3D scene behind the menu at half resolution: the pages are
    // what is checked here, and at the full size in software a slow runner took over 120 s for six frames of the load
    const g = await open({ initScript: seedProfile, initArg: LEGACY });
    // The same page also carries the fake pad
    await g.page.addInitScript(fakePad);
    await reload(g);
    const { page, evaluate, frames } = g;
    await evaluate(() => { game.userSettings.resolutionScale = 50; qualityController.applyPixelRatio(); });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await frames(3);
    assert.deepEqual(await evaluate(() => [innerWidth, innerHeight, renderer.getPixelRatio()]), [1920, 1080, 0.5]);
    const mm = (s) => `.mm-view[data-view="main"] ${s}`;
    await tap(g, 'DOWN');
    await press(g, mm('[data-act="career"]'));
    assert.equal(await view(g), 'career');
    await press(g, '.mm-view[data-view="career"] [data-act="collection"]');
    assert.equal(await view(g), 'collection');
    assert.deepEqual(await evaluate(() => [gamepadController.navFocus.dataset.k, document.querySelector('#main-menu .mm-side').scrollTop]), ['tab:achievements', 0], 'it opens at the top, on the tabs');
    await shot(g, '07-1080-achievements');
    await tap(g, 'RB');
    assert.equal(await padFocus(g), 'tab:cards');
    await press(g, k('eq:card:nightshift'));
    assert.equal(await evaluate(() => progression.card), 'nightshift');
    assert.equal(await padFocus(g), 'eq:card:nightshift', 'the highlight stays where it was after the page is redrawn');
    await shot(g, '08-1080-cards');
    await press(g, k('eq:card:summit'));
    assert.equal(await evaluate(() => progression.card), 'nightshift', 'locked stays locked');
    await tap(g, 'RB');
    assert.equal(await padFocus(g), 'tab:titles');
    await press(g, k('eq:title:contender'));
    assert.equal(await evaluate(() => V30.cosmetics.equipped().title), 'CONTENDER');
    await shot(g, '09-1080-titles');
    await tap(g, 'RB');
    await shot(g, '10-1080-sprays');
    await press(g, k('eq:spray:chevrons'));
    assert.equal(await evaluate(() => progression.spray), 'chevrons');
    await tap(g, 'LB');
    assert.equal(await padFocus(g), 'tab:titles');
    await tap(g, 'B');
    assert.equal(await view(g), 'career', 'B goes back to the profile it was opened from');
    await tap(g, 'B');
    assert.equal(await view(g), 'main');

    // Keyboard: in, E and Q over the tabs, arrows and Enter, Escape back
    await openCollection(g);
    await page.keyboard.press('e');
    assert.equal(await evaluate(() => document.activeElement.dataset.k), 'tab:cards');
    await page.keyboard.press('q');
    await page.keyboard.press('q');
    assert.equal(await evaluate(() => document.activeElement.dataset.k), 'tab:history');
    await page.keyboard.press('e');
    await page.keyboard.press('e');
    await page.keyboard.press('ArrowDown');
    const at = await evaluate(() => document.activeElement.dataset.k);
    assert.match(at, /^eq:card:/);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await evaluate(() => document.activeElement.dataset.k), at);
    await page.keyboard.press('ArrowRight');
    const next = await evaluate(() => document.activeElement.dataset.k);
    await page.keyboard.press('Enter');
    await frames(2);
    assert.equal(await evaluate(() => 'eq:card:' + progression.card), next);
    await page.keyboard.press('Escape');
    assert.equal(await view(g), 'career');
    await page.keyboard.press('Escape');
    assert.equal(await view(g), 'main');
    await clean(g);
});
