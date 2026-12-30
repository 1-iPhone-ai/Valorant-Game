// Ascension headquarters (V3.0 block HQ): the career screens used as a player uses them. A controller-only run from the
// start menu through a trial, a fixture, the career report, a reload and the next fixture; then keyboard and mouse.
// The match itself is finished with test hooks (every defender is eliminated through the game's damage path).
// HQ_SHOTS=<dir> saves screenshots of the screens it walks through.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { bootStandIn: boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const VIEW = { width: 1280, height: 720 };
const PAD = { A: 0, B: 1, LB: 4, RB: 5, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

// A scripted stand-in for navigator.getGamepads(): standard mapping, 18 buttons
function fakePad() {
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: () => Promise.resolve('complete') } };
    navigator.getGamepads = () => [pad, null, null, null];
    // One press that the game reads exactly once, whatever the frame rate (a held D-pad repeats after 380 ms)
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
    if (!process.env.HQ_SHOTS) return;
    await g.frames(2);
    await g.page.screenshot({ path: path.join(process.env.HQ_SHOTS, `hq-test-${name}.png`), timeout: 120000 });
};
const ready = async (g) => {
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    await g.frames(3);
};
const open = async (options) => {
    const g = await boot(Object.assign({ file: GAME, quality: 'low', menu: true, viewport: VIEW }, options));
    // A mouse click waits on about ten rendered frames, one for each of its round trips: at 1280x720 in software that
    // can pass Playwright's 30 s default on a slow runner, so clicks and fills get the harness's loading budget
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

// The next direction from the focused control to a target: a shortest path over the game's own spatial rule
function route({ selector, keyboard }) {
    const gc = gamepadController, root = gc.menuRoot(), target = root && root.querySelector(selector);
    if (!target) return { missing: true };
    const items = gc.focusables(root), at = keyboard ? document.activeElement : gc.navFocus;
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
// Moves the focus to a control with the D-pad alone (or the arrow keys), one press at a time
async function steer(g, selector, keyboard = false) {
    const trail = [];
    for (let i = 0; i < 60; i++) {
        const step = await g.evaluate(route, { selector, keyboard });
        if (step.done) return;
        assert.ok(step.dir, `no way to ${selector}: ${JSON.stringify(step)} (${trail.join(' ')})`);
        trail.push(step.dir);
        if (keyboard) { await g.page.keyboard.press('Arrow' + step.dir[0] + step.dir.slice(1).toLowerCase()); await g.frames(1); }
        else await tap(g, step.dir);
    }
    assert.fail(`did not arrive at ${selector}: ${trail.join(' ')}`);
}
const k = (key) => `[data-k="${key}"]`;
const press = async (g, selector) => { await steer(g, selector); await tap(g, 'A'); };
const enter = async (g, selector) => { await steer(g, selector, true); await g.page.keyboard.press('Enter'); await g.frames(2); };

const padFocus = (g) => g.evaluate(() => { const f = gamepadController.navFocus; return f ? (f.dataset.k || f.dataset.act || f.id) : null; });
const keyFocus = (g) => g.evaluate(() => { const f = document.activeElement; return f && f !== document.body ? (f.dataset.k || f.dataset.act || f.id) : null; });
const view = (g) => g.evaluate(() => ({ open: mainMenu.open, view: mainMenu.view, page: V30.hq.page(), text: (document.querySelector('.v30-hq') || {}).textContent || '' }));

// Every screen it walks through: no control that a D-pad cannot reach, no two controls with one focus key (the focus
// would jump between them), nothing wider than the window
async function audit(g, label) {
    const r = await g.evaluate(() => {
        const gc = gamepadController, root = gc.menuRoot(), items = gc.focusables(root), v = document.querySelector('.v30-hq');
        const centre = items.map((el) => { const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
        const seen = new Set([Math.max(0, items.indexOf(document.activeElement))]), queue = [...seen];
        while (queue.length) {
            const i = queue.shift();
            for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
                let best = -1, score = Infinity;
                centre.forEach((b, j) => {
                    const vx = b.x - centre[i].x, vy = b.y - centre[i].y, along = vx * dx + vy * dy;
                    if (j === i || along <= 4) return;
                    const s = along + Math.abs(vx * dy - vy * dx) * 2.5;
                    if (s < score) { score = s; best = j; }
                });
                if (best >= 0 && !seen.has(best)) { seen.add(best); queue.push(best); }
            }
        }
        const keys = items.map((el) => el.dataset.k).filter(Boolean);
        const side = document.querySelector('#main-menu .mm-side');
        return {
            unreachable: items.filter((el, i) => !seen.has(i)).map((el) => el.dataset.k || el.textContent),
            duplicates: keys.filter((x, i) => keys.indexOf(x) !== i),
            wide: Array.from(v.querySelectorAll('*')).filter((el) => { const b = el.getBoundingClientRect(); return b.width && (b.right > innerWidth + 1 || b.left < -1); }).map((el) => el.className),
            sideways: side.scrollWidth - side.clientWidth
        };
    });
    assert.deepEqual(r, { unreachable: [], duplicates: [], wide: [], sideways: 0 }, label);
}
// The control is on screen without scrolling
const onScreen = (g, selector) => g.evaluate((s) => {
    const el = document.querySelector(s);
    if (!el) return false;
    const b = el.getBoundingClientRect(), side = document.querySelector('#main-menu .mm-side');
    return b.height > 0 && b.top >= 0 && b.bottom <= innerHeight && side.scrollTop === 0;
}, selector);

// ---- The match, finished with test hooks --------------------------------------------------------------------------
const skipPhase = (g) => g.evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
// Ends the named phase only if the match is still in it, looked at and ended in one call: at a few seconds a frame the
// 15 s buy phase can run out between two calls, and "skipping" it then timed out the live round, which the attack loses
const skipFrom = (g, phase) => g.evaluate((p) => {
    if (matchMode.phase !== p) return false;
    matchMode.phaseEndsAt = performance.now(); replayDirector.stop();
    return true;
}, phase);
async function winRound(g) {
    if (await skipFrom(g, 'post')) await g.frames(3);
    if (await skipFrom(g, 'buy')) await g.frames(3);
    const before = await g.evaluate(() => matchMode.us);
    for (let i = 0; i < 12; i++) {
        await g.evaluate(() => { for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso'); });
        await g.frames(3);
        if (await g.evaluate((b) => matchMode.us > b, before)) return;
    }
    assert.fail('the round did not end: ' + JSON.stringify(await g.evaluate(() => ({ phase: matchMode.phase, side: matchMode.side, round: matchMode.round, us: matchMode.us, them: matchMode.them,
        standing: enemyObjects.filter((e) => e.isActive && !e.hit).length, spike: tacticalDirector.spikeState, rounds: (matchMode.roundLog || []).map((r) => `${r.won ? 'won' : 'lost'}: ${r.reason}`) }))));
}
async function winMatch(g) {
    const target = await g.evaluate(() => V30.career.liveFixture().winTarget || V30.career.nextFixture().winTarget);
    for (let i = 0; i < target; i++) await winRound(g);
    await skipPhase(g);
    await g.page.waitForFunction(() => matchMode.phase === 'over', null, { timeout: 120000 });
    await g.frames(3);
}

test('Controller only: new career, trial, headquarters, fixture, report, reload, next fixture', { timeout: 1200000 }, async () => {
    const g = await open({ initScript: fakePad });
    const { evaluate, frames, errors, page } = g;

    // The career button sits directly under QUICK PLAY
    const order = await evaluate(() => Array.from(document.querySelectorAll('#main-menu .mm-view[data-view="main"] .mm-btn')).filter((b) => b.offsetParent).map((b) => b.dataset.act || b.id));
    assert.deepEqual(order.slice(0, 2), ['play', 'hq'], JSON.stringify(order));
    assert.equal(await evaluate(() => document.querySelector('[data-act="career"]').firstChild.nodeValue.trim()), 'PROFILE', 'the lifetime screen is not called CAREER');
    await tap(g, 'DOWN');
    await tap(g, 'DOWN');
    assert.equal(await padFocus(g), 'hq', 'two taps from the start menu');
    await shot(g, '01-menu');
    await tap(g, 'A');
    assert.deepEqual(await evaluate(() => [mainMenu.view, V30.hq.page()]), ['hq', 'slots']);
    assert.equal(await padFocus(g), 'new:1');
    await audit(g, 'save slots');
    assert.match(await evaluate(() => document.querySelector('.hq-foot').textContent), /A select · B back · LB\/RB tabs/);

    // New career without typing: a generated callsign, a role and an agent
    await tap(g, 'A');
    assert.equal((await view(g)).page, 'new');
    await audit(g, 'new career');
    const callsign = await evaluate(() => document.querySelectorAll('[data-a="name"]')[2].dataset.v);
    await press(g, k(`name:${callsign}`));
    await press(g, k('role:SENTINEL'));
    await press(g, k('agent:sage'));
    await shot(g, '02-new');
    // B steps back to the slots and keeps the form for that slot; forward again starts afresh
    await press(g, k('start:'));
    assert.deepEqual(await evaluate(() => { const s = V30.career.summary(); return [s.name, s.role, s.agent, s.status, V30.career.slot()]; }), [callsign, 'SENTINEL', 'sage', 'unsigned', 1]);

    // Three trial offers; accept one
    let v = await view(g);
    assert.equal(v.page, 'contract');
    assert.equal(await evaluate(() => document.querySelectorAll('.hq-offer').length), 3);
    await audit(g, 'trial offers');
    await shot(g, '03-offers');
    // The focus starts on the offer marked as the best fit
    const focused = await padFocus(g);
    const offer = await evaluate((id) => V30.career.offers().find((o) => `accept:${o.id}` === id), focused);
    assert.ok(offer, focused);
    assert.match(await evaluate(() => gamepadController.navFocus.closest('.hq-offer').textContent), /BEST FIT/);
    await tap(g, 'A');

    // Headquarters: the next opponent, the lineup with relationships, the stakes and one primary action
    v = await view(g);
    assert.equal(v.page, 'home');
    const fx = await evaluate(() => V30.career.nextFixture());
    assert.ok(v.text.includes(fx.opponent.name) && v.text.includes(offer.team), v.text.slice(0, 300));
    assert.match(v.text, /Audition 1 of 2/);
    assert.equal(await evaluate(() => document.querySelectorAll('.hq-next [data-primary]').length), 1);
    assert.equal(await padFocus(g), 'play:');
    assert.ok(await onScreen(g, '[data-k="play:"]'), 'PLAY is visible without scrolling at 1280x720');
    const mates = await evaluate(() => V30.career.rosterFor().filter((p) => p.starter && !p.isHuman).map((p) => p.name));
    assert.equal(mates.length, 4);
    for (const name of mates) assert.ok(v.text.includes(name), name);
    assert.match(v.text, /TRUST IN YOU/);
    await audit(g, 'headquarters');
    await shot(g, '04-home');

    // The bumpers go round the tabs; B returns to the headquarters
    for (const page of ['squad', 'season', 'contract', 'news', 'record', 'slots']) {
        await tap(g, 'RB');
        assert.equal((await view(g)).page, page);
        assert.equal(await padFocus(g), `tab:${page}`);
        await audit(g, page);
        await shot(g, `05-${page}`);
    }
    await tap(g, 'B');
    assert.equal((await view(g)).page, 'home');
    assert.equal(await padFocus(g), 'play:', 'B returns with the next step focused');

    // Play the fixture
    await tap(g, 'A');
    await page.waitForFunction(() => matchMode.active && !mainMenu.open, null, { timeout: 120000 });
    await frames(3);
    assert.equal(await evaluate(() => V30.career.liveFixture().fixtureId), fx.id);
    // Paused mid-fixture, the headquarters offers the way back in
    await tap(g, 'MENU');
    assert.deepEqual(await evaluate(() => [mainMenu.open, mainMenu.kind]), [true, 'pause']);
    await press(g, '[data-act="hq"]');
    assert.match((await view(g)).text, /MATCH IN PROGRESS/);
    await audit(g, 'headquarters during the match');
    assert.equal(await padFocus(g), 'return:');
    await tap(g, 'A');
    assert.equal(await evaluate(() => mainMenu.open), false);
    await winMatch(g);

    // The career report on the result screen, from the saved result
    await page.waitForFunction(() => gamepadController.navFocus && gamepadController.navFocus.id === 'v30-career-continue', null, { timeout: 60000 });
    const res = await evaluate(() => V30.career.lastResult());
    assert.equal(res.fixtureId, fx.id);
    const panel = await evaluate(() => document.querySelector('.v30-cr-result.hq-report').textContent);
    assert.match(panel, /CAREER REPORT/);
    assert.ok(panel.includes(`WIN ${res.us} : ${res.them}`) && panel.includes(fx.opponent.name), panel);
    assert.match(panel, /Coach trust/);
    for (const rel of res.relations) assert.ok(panel.includes(rel.n), rel.n);
    assert.equal(await evaluate(() => document.querySelector('#v30-career-continue').textContent), 'BACK TO HEADQUARTERS');
    assert.ok(await evaluate(() => { const b = document.querySelector('#v30-career-continue').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; }), 'the way back is on screen');
    await shot(g, '06-result');
    await tap(g, 'A');
    await frames(3);
    v = await view(g);
    assert.deepEqual([v.open, v.view, v.page], [true, 'hq', 'home']);
    // The next fixture refers to what happened in this one
    assert.ok(v.text.includes('SINCE LAST MATCH') && v.text.includes(`beat ${fx.opponent.name} ${res.us}-${res.them}`), v.text.slice(0, 600));
    assert.equal(await padFocus(g), 'play:');
    await shot(g, '07-home-after');

    // Reload, continue the career from the start menu and start the next fixture
    await reload(g);
    assert.equal(await evaluate(() => mainMenu.open && mainMenu.kind), 'start');
    assert.match(await evaluate(() => document.querySelector('[data-act="hq"]').textContent), new RegExp(`^CONTINUE CAREER ${callsign}`));
    await tap(g, 'DOWN');
    await tap(g, 'DOWN');
    assert.equal(await padFocus(g), 'hq');
    await tap(g, 'A');
    v = await view(g);
    assert.equal(v.page, 'home');
    const fx2 = await evaluate(() => V30.career.nextFixture());
    assert.notEqual(fx2.id, fx.id);
    assert.ok(v.text.includes(fx2.opponent.name) && v.text.includes(`beat ${fx.opponent.name}`), v.text.slice(0, 600));
    assert.equal(await padFocus(g), 'play:');
    await tap(g, 'A');
    await page.waitForFunction(() => matchMode.active && !mainMenu.open, null, { timeout: 120000 });
    await frames(3);
    assert.equal(await evaluate(() => V30.career.liveFixture().fixtureId), fx2.id);

    const [programs, watermark] = await programState(page);
    assert.equal(programs, watermark);
    assert.deepEqual(errors, []);
});

// The way back takes the focus 700 ms after the match ends; on every result screen the pad takes no A for 700 ms from the
// first frame that shows it, which is later by the rest of the frame that ended the match. A press made on the focused
// button in between was dropped, leaving the player on the result
test('Controller: A on the career result is taken as soon as the way back holds the focus, not before', { timeout: 900000 }, async () => {
    const g = await open({ initScript: fakePad, viewport: { width: 480, height: 270 } });
    const { evaluate, frames, errors, page } = g;
    await evaluate(() => {
        localStorage.clear();
        V30.career.create({ slot: 1, name: 'Tess', path: 'player', role: 'DUELIST', region: 'sun', seed: 31 });
        V30.career.accept(V30.career.offers()[0].id);
    });
    await press(g, '[data-act="hq"]');
    await press(g, k('play:'));
    await page.waitForFunction(() => matchMode.active && !mainMenu.open, null, { timeout: 120000 });
    await frames(3);
    await evaluate(() => {
        // Buttons given to the menus at once (as the controller suite presses them on a result screen)
        const give = (down) => gamepadController.navigate(navigator.getGamepads()[0], [], down, null, performance.now(), { x: 0, y: 0, mag: 0 });
        const pressA = () => give((b) => b === 0);
        const onResult = () => [mainMenu.open, mainMenu.view];
        // Listens after the career screens, in the frame that ends the match: the focus is not due yet
        const off = V30.on('matchFinish', ({ overlay }) => {
            off();
            // A does nothing, even with the focus already on the button (B gives it at once)
            gamepadController.setNavFocus(overlay.querySelector('#v30-career-continue'));
            pressA();
            window.__early = onResult();
            gamepadController.clearNavFocus();
            // Then A the moment the screen itself gives the focus
            const set = gamepadController.setNavFocus;
            gamepadController.setNavFocus = function (el) {
                set.call(this, el);
                if (!el || el.id !== 'v30-career-continue') return;
                gamepadController.setNavFocus = set;
                queueMicrotask(() => {
                    // A slow last frame leaves the pad's 700 ms still running when the focus comes. How slow this machine
                    // is does not decide it here: the pad is shown no result, then this one, so its wait begins now
                    overlay.classList.remove('visible');
                    give(() => false);
                    overlay.classList.add('visible');
                    pressA();
                    window.__late = onResult();
                });
            };
        });
        matchMode.us = matchMode.cfg.winTarget - 1;   // forced: match point
    });
    await winRound(g);
    await skipPhase(g);
    // (an early press that was taken opens the headquarters and no focus follows: the assertion below says so)
    await page.waitForFunction(() => window.__late || (window.__early && window.__early[0]), null, { timeout: 120000 });
    assert.deepEqual(await evaluate(() => [window.__early, window.__late]), [[false, 'hq'], [true, 'hq']], 'not before the focus is due, and at once with it');
    await frames(3);
    assert.deepEqual(await evaluate(() => [mainMenu.open, mainMenu.view, V30.hq.page(), game.gameMode]), [true, 'hq', 'home', 'wave']);
    assert.deepEqual(errors, []);
});

test('Keyboard and mouse: menu, new career, pages, back steps and confirmations', { timeout: 900000 }, async () => {
    const g = await open();
    const { evaluate, frames, errors, page } = g;
    const key = async (name) => { await page.keyboard.press(name); await frames(2); };
    await evaluate(() => { localStorage.clear(); });

    await enter(g, '[data-act="hq"]');
    assert.deepEqual(await evaluate(() => [mainMenu.view, V30.hq.page()]), ['hq', 'slots']);
    await enter(g, k('new:1'));
    // Typing a name: the field keeps its keys (Q, E, N and K would otherwise act) and Enter leaves it
    await page.click('#v30-hq-name');
    await page.keyboard.type('Nikqe');
    assert.equal(await evaluate(() => [V30.hq.page(), game.agentPickerOpen, document.querySelector('#v30-hq-name').value].join()), 'new,false,Nikqe');
    await key('Enter');
    assert.equal(await keyFocus(g), 'start:');
    await key('Escape');
    assert.equal((await view(g)).page, 'slots');
    assert.equal(await keyFocus(g), 'new:1');
    await key('Enter');
    await page.click('#v30-hq-name');
    await page.keyboard.type('Nikqe');
    await page.click(k('start:'));
    await frames(2);
    assert.equal(await evaluate(() => V30.career.summary().name), 'Nikqe');

    // Space presses the focused button once
    const offer = await evaluate(() => V30.career.offers()[1]);
    await steer(g, k(`accept:${offer.id}`), true);
    await key('Space');
    assert.deepEqual(await evaluate(() => [V30.career.summary().status, V30.career.summary().team.name]), ['trial', offer.team]);

    // Q and E change tabs, Escape steps back: page, then the headquarters, then the start menu (which stays)
    await key('KeyE');
    assert.equal((await view(g)).page, 'squad');
    await key('KeyQ');
    await key('KeyQ');
    assert.equal((await view(g)).page, 'slots');
    await key('Escape');
    assert.equal((await view(g)).page, 'home');
    await enter(g, k('agentpick:'));
    await audit(g, 'agent choice');
    await enter(g, k('setagent:cypher'));
    assert.equal(await evaluate(() => V30.career.summary().agent), 'cypher');
    assert.equal(await keyFocus(g), 'agentpick:');
    await key('Escape');
    assert.equal(await evaluate(() => mainMenu.view), 'main');
    await key('Escape');
    assert.equal(await evaluate(() => mainMenu.open), true, 'the start screen does not close on Escape');

    // Contract: a confirmation starts on CANCEL and Escape leaves everything as it was
    await page.click('[data-act="hq"]');
    await frames(2);
    await page.click(k('tab:contract'));
    await page.click(k('retire:'));
    await frames(2);
    assert.equal((await view(g)).page, 'confirm');
    assert.equal(await keyFocus(g), 'no:');
    await audit(g, 'confirmation');
    await key('Escape');
    assert.equal((await view(g)).page, 'contract');
    assert.equal(await keyFocus(g), 'retire:');
    assert.equal(await evaluate(() => V30.career.summary().status), 'trial');

    // Export, copy into another slot, import over it, delete
    await page.click(k('tab:slots'));
    await page.click(k('export:1'));
    await frames(2);
    const code = await evaluate(() => document.querySelector('#v30-hq-code').value);
    assert.match(code, /^ASC1\./);
    await audit(g, 'export');
    await page.click(k('dupe:2'));
    await frames(2);
    assert.equal(await evaluate(() => V30.store.list()[1].summary.name), 'Nikqe');
    await key('Escape');
    await page.click(k('import:3'));
    await frames(2);
    await audit(g, 'import');
    await page.fill('#v30-hq-code', 'not a career');
    await page.click(k('doimport:'));
    await frames(2);
    assert.equal(await evaluate(() => V30.store.list()[2].empty), true);
    assert.ok(await evaluate(() => !!document.querySelector('.hq-msg.bad')), 'a bad code is refused with a reason');
    await page.fill('#v30-hq-code', code);
    await page.click(k('doimport:'));
    await frames(2);
    assert.equal(await evaluate(() => V30.store.list()[2].summary.name), 'Nikqe');
    assert.equal((await view(g)).page, 'slots');
    await page.click(k('delete:2'));
    await frames(2);
    await key('Enter');   // CANCEL holds the focus
    assert.equal(await evaluate(() => V30.store.list()[1].empty), false);
    await page.click(k('delete:2'));
    await page.click(k('yes:'));
    await frames(2);
    assert.equal(await evaluate(() => V30.store.list()[1].empty), true);
    // A used slot is only replaced after a confirmation
    await page.click(k('new:3'));
    await page.click(k('start:'));
    await frames(2);
    assert.equal((await view(g)).page, 'confirm');
    await page.click(k('no:'));
    await frames(2);
    assert.equal(await evaluate(() => V30.store.list()[2].summary.name), 'Nikqe');

    // Manager: an organisation of your own, scouting, signing, the lineup, watching and simulating
    await key('Escape');
    assert.equal((await view(g)).page, 'slots');
    await page.click(k('new:2'));
    await page.click(k('path:coach'));
    await frames(2);
    await audit(g, 'new organisation');
    await page.fill('#v30-hq-org', 'Lantern Works');
    await page.click('[data-a="emblem"]:nth-of-type(3)');
    await page.click('[data-a="color"]:nth-of-type(5)');
    await frames(2);
    assert.equal(await evaluate(() => document.querySelector('#v30-hq-org').value), 'Lantern Works', 'choices do not wipe the typed name');
    await shot(g, '10-new-manager');
    await page.click(k('start:'));
    await frames(2);
    assert.deepEqual(await evaluate(() => [V30.career.summary().team.name, V30.career.summary().path, V30.career.slot()]), ['LANTERN WORKS', 'coach', 2]);
    await audit(g, 'manager headquarters');
    assert.ok(await onScreen(g, '[data-k="play:"]'));
    // Team chemistry is a percentage wherever it is shown: the tile here, the squad page's header below
    const chemistry = () => evaluate(() => `${(V30.career.team().chemistry * 100).toFixed(1)}%`);
    assert.equal(await evaluate(() => Array.from(document.querySelectorAll('.hq-tiles > div')).find((d) => d.querySelector('span').textContent === 'CHEMISTRY').querySelector('b').textContent),
        await chemistry(), 'the CHEMISTRY tile');
    await shot(g, '11-manager-home');

    await page.click(k('tab:market'));
    await frames(2);
    await audit(g, 'scouting');
    const target = await evaluate(() => document.querySelector('[data-a="scout"]').dataset.v);
    const funds = await evaluate(() => V30.career.summary().money);
    await page.click(k(`scout:${target}`));
    await frames(2);
    assert.ok(await evaluate((id) => V30.career.scoutReport(id).level === 1, target));
    assert.equal(await keyFocus(g), `scout:${target}`, 'the scouted player keeps the row and the focus');
    await page.click(k(`sign:${target}`));
    await page.click(k('yes:'));
    await frames(2);
    const after = await evaluate((id) => ({ money: V30.career.summary().money, squad: V30.career.rosterFor().map((p) => p.id), has: V30.career.rosterFor().some((p) => p.id === id) }), target);
    assert.ok(after.has && after.money < funds, JSON.stringify(after));

    await page.click(k('tab:squad'));
    await frames(2);
    await audit(g, 'manager squad');
    assert.equal(((await view(g)).text.match(/chemistry ([^ ]+) ·/) || [])[1], await chemistry(), "the squad page's header");
    const [starter, bench] = await evaluate((id) => [V30.career.rosterFor().find((p) => p.starter).id, id], target);
    await page.click(k(`swap:${starter}`));
    await frames(2);
    await audit(g, 'choosing a swap');
    await page.click(k(`swapwith:${bench}`));
    await frames(2);
    assert.deepEqual(await evaluate(([a, b]) => { const r = V30.career.rosterFor(); return [r.find((p) => p.id === a).starter, r.find((p) => p.id === b).starter]; }, [starter, bench]), [false, true]);
    await page.click(k(`release:${starter}`));
    await page.click(k('yes:'));
    await frames(2);
    assert.equal(await evaluate((id) => V30.career.rosterFor().some((p) => p.id === id), starter), false);

    await page.click(k('tab:home'));
    const week = await evaluate(() => V30.career.summary().week);
    await page.click(k('simulate:'));
    await frames(2);
    const v = await view(g);
    assert.equal(await evaluate(() => V30.career.summary().week), week + 1);
    assert.match(v.text, /SIMULATED/);
    assert.match(v.text, /SINCE LAST MATCH/);
    await audit(g, 'after a simulated result');
    await shot(g, '12-manager-after');

    // The lifetime profile keeps working under its new name
    await key('Escape');
    await page.click('[data-act="career"]');
    await frames(2);
    assert.deepEqual(await evaluate(() => [mainMenu.view, !!document.getElementById('mm-career').textContent.trim()]), ['career', true]);
    await key('Escape');
    assert.equal(await evaluate(() => mainMenu.view), 'main');

    const [programs, watermark] = await programState(page);
    assert.equal(programs, watermark);
    assert.deepEqual(errors, []);
});

test('Keyboard and mouse on the result screen; the season ends and a career retires into the record', { timeout: 900000 }, async () => {
    const g = await open();
    const { evaluate, frames, errors, page } = g;
    await evaluate(() => {
        localStorage.clear();
        V30.career.create({ slot: 1, name: 'Tess', path: 'player', role: 'DUELIST', region: 'sun', seed: 31 });
        V30.career.accept(V30.career.offers()[0].id);
    });
    await page.click('[data-act="hq"]');
    await frames(2);
    await page.click(k('play:'));
    await page.waitForFunction(() => matchMode.active && !mainMenu.open, null, { timeout: 120000 });
    await frames(3);
    await winMatch(g);
    // The way back takes the focus by itself; the arrows move between the two actions; a held jump key presses nothing
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'v30-career-continue', null, { timeout: 60000 });
    assert.equal(await evaluate(() => !!document.pointerLockElement), false, 'the result has let go of the mouse');
    await page.click('#v30-career-continue', { trial: true });   // the mouse can reach it
    await page.keyboard.press('ArrowRight');
    assert.equal(await keyFocus(g), 'match-exit-btn');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await keyFocus(g), 'v30-career-continue');
    await page.keyboard.press('Space');
    await frames(2);
    assert.equal(await evaluate(() => mainMenu.open), false, 'Space does not leave the result');
    await page.keyboard.press('Enter');
    await frames(3);
    let v = await view(g);
    assert.deepEqual([v.open, v.view, v.page], [true, 'hq', 'home']);
    assert.match(v.text, /LAST RESULT/);
    assert.equal(await evaluate(() => game.gameMode), 'wave');

    // To the end of the season by simulation (benched, since your own matches are played), then retirement
    await evaluate(() => {
        const cr = V30.career;
        const bench = () => cr.mutate((c) => {
            c.status = 'active'; c.trialLeft = 0; c.contract.role = 'bench'; c.coachTrust = 10;
            const t = c.world.teams.find((x) => x.id === c.contract.teamId), sub = t.bn.find((id) => id !== 'az_you');
            if (t.st.includes('az_you')) { t.st[t.st.indexOf('az_you')] = sub; t.bn[t.bn.indexOf(sub)] = 'az_you'; }
        }, 'test');
        for (let i = 0; i < 40 && cr.active().status !== 'offseason'; i++) {
            const fx = cr.nextFixture();
            if (!fx) { cr.advance(); continue; }
            if (fx.playing) bench();
            cr.simulateFixture();
        }
        // One match on the field is no great career: give the player one, for the Hall of Fame check at the end
        cr.mutate((c) => { const me = c.world.players.find((p) => p.id === 'az_you'); me.c[0] = 30; me.c[7] = 14; }, 'test');
        V30.hq.open('home');
    });
    await frames(3);
    v = await view(g);
    assert.match(v.text, /SEASON 1 COMPLETE/);
    assert.match(v.text, /LAST SEASON/);
    assert.doesNotMatch(v.text, /RECORD0W 0L/, 'the finished season is still on show');
    await audit(g, 'offseason');
    await shot(g, '13-offseason');
    await page.click(k('tab:record'));
    await frames(2);
    await audit(g, 'record');
    await page.click(k('tab:contract'));
    await page.click(k('retire:'));
    await page.click(k('yes:'));
    await frames(2);
    v = await view(g);
    assert.match(v.text, /CAREER COMPLETE/);
    assert.equal(await keyFocus(g), 'open:record', 'the primary action holds the focus');
    await audit(g, 'retired');
    await page.click(k('open:record'));
    await frames(2);
    assert.ok((await view(g)).text.includes('HALL OF FAME'));
    assert.ok(await evaluate(() => V30.career.hallOfFame().some((h) => h.n === 'Tess')));
    await shot(g, '14-hall-of-fame');

    const [programs, watermark] = await programState(page);
    assert.equal(programs, watermark);
    assert.deepEqual(errors, []);
});
