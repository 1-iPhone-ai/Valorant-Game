// Ascension BROADCAST (V3.0): a watched match has a director camera that holds its shots, can be taken over at any time,
// says only public facts, cuts to a replay between rounds and keeps a series score. None of it runs while you play.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { bootStandIn: boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';

// A scripted stand-in for navigator.getGamepads(): standard mapping, 18 buttons
function fakePad() {
    const pad = {
        id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: () => Promise.resolve('complete') }
    };
    window.__pad = pad;
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
}
const PAD = { A: 0, B: 1, Y: 3, LB: 4, RB: 5, UP: 12, DOWN: 13 };

async function open(options) {
    const g = await boot(Object.assign({ file: GAME, quality: 'low', menu: true, viewport: { width: 960, height: 540 } }, options));
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    g.page.setDefaultTimeout(180000);
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    // Some things last a few seconds of the page's clock, which a slow machine can spend between two steps of a test.
    // __stopClock(at) holds that clock still while such a thing is read, __pass(ms) moves it on, and __goClock() lets it
    // run again, never backwards
    await g.evaluate(() => {
        window.__stopClock = (from) => {
            const real = performance.now.bind(performance);
            let at = from === undefined ? real() : from;
            performance.now = () => at;
            window.__pass = (ms) => { at += ms; };
            window.__goClock = () => {
                const ahead = Math.max(0, at - real());
                performance.now = () => real() + ahead;
            };
        };
    });
    // One press the game reads exactly once, whatever the frame rate: the button goes down and up round a single poll.
    // Held for two frames of a slow machine a D-pad press repeated (after 380 ms) and the highlight stepped past the
    // button walk() was after
    g.press = async (i) => {
        await g.evaluate((i) => new Promise((done) => {
            const poll = gamepadController.poll;
            gamepadController.poll = function (delta, now) {
                gamepadController.poll = poll;
                __press(i, true);
                try { poll.call(this, delta, now); } finally { __press(i, false); done(); }
            };
        }), i);
        await g.frames(2);
    };
    g.live = async () => {
        // Not over a live round: a buy phase that ran out by itself since the caller last looked has been followed by it,
        // and ending "the phase" would then time the round out
        await g.evaluate(() => { if (matchMode.phase !== 'live') matchMode.phaseEndsAt = performance.now(); });
        await g.page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 60000, polling: 20 });
    };
    return g;
}

// Through the squads' own damage path: the first living player of `team` takes the first living opponent
const KILL = (team) => {
    const st = V25.ai.v30.state(), up = (t) => st.actors.find((a) => a.team === t && a.kind !== 'player' && V25.ai.v30.isAlive(a));
    const k = up(team), v = up(team === 'blue' ? 'red' : 'blue');
    if (!k || !v) return null;
    V25.ai.dev.hit(k.id, v.id, 999, true);
    return { killer: k.name, victim: v.name };
};
// The squads hold their fire and stand still, so only what a test does happens
const CALM = () => {
    if (window.__calm) return;
    window.__calm = V30.on('simStep', () => { for (const a of V25.ai._actors()) { a.nextThink = 1e15; a.goal = null; a.target = null; a.blindUntil = performance.now() + 5000; } });
};
// End the map for one side from its last round
const FINISH_MAP = (blueWins) => {
    matchMode.us = blueWins ? matchMode.cfg.winTarget - 1 : 0;
    matchMode.them = blueWins ? 0 : matchMode.cfg.winTarget - 1;
    matchMode.endRound(blueWins, blueWins ? 'ALL DEFENDERS ELIMINATED' : 'ALL ATTACKERS ELIMINATED', performance.now());
    replayDirector.stop();
    matchMode.phaseEndsAt = performance.now();
};
// The first buy phase, which the intro card is read in, is wall clock, and so is the card's own 45 s fallback: on a slow
// machine either can run out between two steps of a test. The desk starts both on the second frame of a match, when the
// card is on screen. What is left of the buy phase there is noted, the phase is held open, and the page's clock stands
// still until the card has gone. (Subscribed after the desk's own listener, so it runs after it.)
const HOLD_INTRO_BUY = () => {
    let n = 0;
    const off = V30.on('frame', ({ now }) => {
        if (!matchMode.active || matchMode.phase !== 'buy' || ++n < 2) return;
        window.__introBuy = { left: Math.round(matchMode.phaseEndsAt - now), whole: matchMode.cfg.buyMs };
        matchMode.phaseEndsAt = now + 900000;
        off();
        __stopClock(now);
        const offCard = V30.on('frame', () => {
            if (document.getElementById('v30-bc-intro')) return;
            __goClock();
            offCard();
        });
    });
};
// A slow machine: the first frame drawn of the next match takes `ms`
const SLOW_FIRST_FRAME = (ms) => {
    let due = false;
    const offStart = V30.on('matchStart', () => { due = true; });
    const offDraw = V30.on('preRender', () => {
        if (!due) return;
        const t = performance.now();
        while (performance.now() - t < ms) { /* still drawing */ }
        offStart();
        offDraw();
    });
};
// V26's own pre-match banner closes itself after 3.8 s, which can be over before a slow machine looks for it: note whether
// it ever opened
const WATCH_V26_BANNER = () => {
    window.__v26Opened = false;
    const seen = new MutationObserver(() => {
        if (!document.querySelector('#v26-banner.open')) return;
        window.__v26Opened = true;
        seen.disconnect();
    });
    seen.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
};
// The commentators' caption with this line is on screen
const CAPTIONED = (text) => Array.from(document.querySelectorAll('#v30-captions .v30-line'))
    .some((l) => /Quill|Vance/.test(l.querySelector('b').textContent) && l.textContent.endsWith(text));
const CHROME = () => ({
    watching: V30.broadcast.watching(), bar: !!document.getElementById('v30-bc-bar'), intro: !!document.getElementById('v30-bc-intro'),
    cls: document.body.classList.contains('v30-bc'), squad: game.userSettings.aiSquad
});

test('Broadcast Desk: intro, director holds and priorities, manual override, commentary from real events, replay cut, series', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, frames, evaluate, errors } = g;
    await page.click('[data-act="broadcast"]');
    await frames(1);
    assert.equal(await evaluate(() => mainMenu.view), 'broadcast');
    // the keyboard walks the desk's buttons (the menu's own arrows)
    await page.keyboard.press('ArrowDown');
    assert.equal(await evaluate(() => document.activeElement.dataset.bc), 'series');
    await page.keyboard.press('Enter');
    await frames(1);
    assert.equal(await evaluate(() => game.userSettings.v30Broadcast.series), 3);
    assert.equal(await evaluate(() => document.activeElement.dataset.bc), 'series', 'the focus stays on the button just used');
    // The first frame of a new map can take a slow machine longer than the whole 15 s buy phase: here it does, and the
    // card still has to be there to read
    await evaluate(SLOW_FIRST_FRAME, 16000);
    await evaluate(HOLD_INTRO_BUY);
    await evaluate(WATCH_V26_BANNER);
    await page.click('[data-bc="watch"]');
    await frames(3);

    const start = await evaluate(() => ({
        w: V30.broadcast.watching(), squad: game.userSettings.aiSquad, saved: (JSON.parse(localStorage.getItem('valorant3d.settings') || '{}').aiSquad) || null,
        se: V30.broadcast.series(), v26: window.__v26Opened, mode: matchMode.cfg.winTarget, spec: V25.ai.v30.state().specMode,
        rows: Array.from(document.querySelectorAll('#v30-bc-intro li b')).map((b) => b.firstChild.textContent),
        text: (document.getElementById('v30-bc-intro') || {}).textContent || '', names: V25.ai.v30.state().actors.filter((a) => a.kind !== 'player').map((a) => a.name.replace(/ \[AI\]$/, ''))
    }));
    assert.equal(start.w, true);
    assert.equal(start.squad, 'on', 'your own Squad AI setting is put back');
    assert.ok(start.saved === null || start.saved === 'on', `not saved as spectate (${start.saved})`);
    assert.deepEqual([start.se.kind, start.se.bestOf, start.se.blue, start.se.red, start.se.map], ['exhibition', 3, 0, 0, 1]);
    assert.equal(start.v26, false, 'one introduction, not two');
    assert.equal(start.mode, 7, 'the desk plays short maps unless asked');
    assert.equal(start.spec, 'auto', 'the director has the camera');
    assert.deepEqual(start.rows.slice().sort(), start.names.slice().sort(), 'both rosters are on the card');
    const introBuy = await evaluate(() => window.__introBuy);
    assert.equal(introBuy.left, introBuy.whole, 'the whole buy phase is still ahead of the card once it is on screen');
    assert.match(start.text, /BEST OF 3/);
    assert.match(start.text, /first to 2 maps/);
    // it stays through the buy phase however slow the frames are, and a key sends it away: ten seconds are waited out (for
    // a timer of its own), and the page's clock is moved on all but the last half second of a buy phase
    await page.waitForTimeout(10000);
    await evaluate(() => __pass(matchMode.cfg.buyMs - 500));
    await frames(2);
    assert.deepEqual(await evaluate(() => [!!document.getElementById('v30-bc-intro'), matchMode.phase]), [true, 'buy'], 'the card is still up in the buy phase');
    await page.keyboard.press('Space');
    await frames(2);
    assert.equal(await evaluate(() => !!document.getElementById('v30-bc-intro')), false);
    assert.match(await evaluate(() => document.getElementById('v30-bc-bar').textContent), /BO3 • MAP 1 .*DIRECTOR ON.*COMMENTARY ON/);

    await g.live();
    await evaluate(CALM);
    // The round stays live until the kills below end it: its 100 s of wall clock can run out first on a software-rendered
    // runner, and the replay cut is then of whatever had happened by that time
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });
    const programs = await programState(page);

    // ---- the director: two players trading the action must not make the picture flicker; a plant takes it at once
    const dir = await evaluate(() => {
        const st = V25.ai.v30.state(), all = st.actors.filter((a) => a.kind !== 'player');
        const blue = all.filter((a) => a.team === 'blue'), red = all.filter((a) => a.team === 'red');
        const quiet = () => { for (const a of all) { a.firedAt = 0; a.target = null; a.planting = a.defusing = false; } };
        V30.broadcast.setDirector(true);
        const t0 = performance.now() + 1e6;
        const step = (t) => { const ctx = { S: st, now: t, cam: null }; V30.claim('spec.direct', ctx); return ctx; };
        const from = V30.broadcast.director().cuts.length;
        for (let t = 0; t < 20000; t += 200) {
            quiet();
            (Math.floor(t / 400) % 2 ? blue[0] : red[0]).firedAt = t0 + t;
            step(t0 + t);
        }
        const flicker = V30.broadcast.director().cuts.slice(from);
        // a plant outranks a fight: the camera goes to the planter within the urgent hold
        const planter = blue.find((a) => a.id !== st.spec.a.id && a !== blue[0]);
        let took = -1, cam = null;
        for (let t = 20000; t < 24000 && took < 0; t += 200) {
            quiet();
            red[0].firedAt = t0 + t;
            planter.planting = true;
            const ctx = step(t0 + t);
            if (st.spec.a === planter) { took = t - 20000; cam = ctx.cam; }
        }
        const after = V30.broadcast.director();
        quiet();
        return { flicker, took, level: after.level, why: after.why, cam: !!cam };
    });
    for (let i = 1; i < dir.flicker.length; i++) {
        const gap = dir.flicker[i].at - dir.flicker[i - 1].at;
        assert.ok(gap >= 2600, `a shot is held (${gap} ms) ${JSON.stringify(dir.flicker)}`);
        if (i > 1 && dir.flicker[i].id === dir.flicker[i - 2].id && dir.flicker[i].level < 3) assert.ok(dir.flicker[i].at - dir.flicker[i - 1].at >= 2600, 'no ping-pong');
    }
    assert.ok(dir.flicker.length >= 2 && dir.flicker.length <= 8, `the action is followed without flickering (${dir.flicker.length} cuts in 20 s of alternating fire)`);
    assert.ok(dir.took >= 0 && dir.took <= 1600, `the planter is shown (after ${dir.took} ms)`);
    assert.deepEqual([dir.level, dir.why], [4, 'plant']);

    // ---- manual override: [L] takes the camera and it stays taken; [R] gives it back
    await evaluate(() => V30.broadcast.setDirector(true));
    await frames(2);
    await page.keyboard.press('KeyL');
    await frames(1);
    const taken = await evaluate(() => ({ spec: V25.ai.v30.state().specMode, on: V30.broadcast.director().on, id: V25.ai.v30.state().spec.a.id, cuts: V30.broadcast.director().cuts.length }));
    assert.deepEqual([taken.spec, taken.on], ['follow', false]);
    await evaluate(() => { const st = V25.ai.v30.state(); st.actors.find((a) => a.kind !== 'player' && a.alive && a !== st.spec.a).planting = true; });
    await frames(6);
    assert.deepEqual(await evaluate(() => [V25.ai.v30.state().spec.a.id, V30.broadcast.director().cuts.length]), [taken.id, taken.cuts], 'the director leaves your choice alone');
    await evaluate(() => { for (const a of V25.ai._actors()) a.planting = false; });
    await page.keyboard.press('Digit7');
    await frames(2);
    assert.equal(await evaluate(() => V25.ai.v30.state().spec.a === V25.ai.v30.state().red[1]), true, '7 picks the second red player');
    assert.match(await evaluate(() => document.getElementById('v30-bc-bar').textContent), /DIRECTOR OFF/);
    await page.keyboard.press('KeyR');
    await frames(2);
    assert.equal(await evaluate(() => V30.broadcast.director().on), true);

    // ---- commentary: what happened, never twice in a row, and silent when turned off
    // A caption is up for 5.2 s of the page's clock: the clock stands still while the first kill is called and its caption
    // read, moved on first so that the desk is not still between two lines, which would keep this one back
    await evaluate(() => { __stopClock(); __pass(2000); });
    const before = await evaluate(() => V30.broadcast.lines().length);
    const k1 = await evaluate(KILL, 'blue');
    await page.waitForFunction((n) => V30.broadcast.lines().length > n, before, { timeout: 30000 });
    const first = await evaluate(() => V30.broadcast.lines().slice(-1)[0]);
    const bare = (n) => n.replace(/ \[AI\]$/, '');
    assert.ok(first.text.includes(bare(k1.killer)) && first.text.includes(bare(k1.victim)), `the first kill is called: ${first.text}`);
    await page.waitForFunction(CAPTIONED, first.text, { timeout: 30000 });
    // and it stays up long enough to be read: it is still there three seconds of the page's clock later
    await evaluate(() => __pass(3000));
    await frames(2);
    assert.equal(await evaluate(CAPTIONED, first.text), true, 'the caption is still up after 3 s');
    await evaluate(() => __goClock());
    await page.keyboard.press('KeyT');
    await frames(1);
    const offAt = await evaluate(() => [V30.broadcast.lines().length, game.userSettings.v30Broadcast.commentary]);
    assert.equal(offAt[1], 'off');
    await page.waitForTimeout(2000);
    await evaluate(KILL, 'blue');
    await frames(3);
    assert.equal(await evaluate(() => V30.broadcast.lines().length), offAt[0], 'no commentary while it is off');
    await page.keyboard.press('KeyT');
    await frames(1);
    await page.waitForTimeout(2000);
    // The next round's buy phase is 15 s of the page's clock, and the replay cut's checks can take longer than that on a
    // slow machine: it is held open from the frame it starts, so the series below still finds it
    await evaluate(() => { const off = V30.on('roundStart', () => { off(); matchMode.phaseEndsAt = performance.now() + 900000; }); });
    await evaluate(KILL, 'blue');
    await evaluate(KILL, 'blue');
    await evaluate(KILL, 'blue');   // five dead: the round is won
    await page.waitForFunction(() => matchMode.phase !== 'live', null, { timeout: 30000 });

    // ---- the replay cut between rounds: the system's own player, over the shoulder of whoever made the play
    const rep = await evaluate(() => V30.broadcast.replay());
    assert.ok(rep, 'a cut is queued');
    assert.match(rep.name, /KILL|ACE/);
    const card = await evaluate(() => document.getElementById('round-mvp').textContent);
    assert.ok(card.includes(bare(k1.killer)) && !/\bYOU\b/.test(card), `the round card names the player, not you: ${card}`);
    await evaluate(() => {
        window.__cut = { near: [], moved: [] };
        const allies = () => V25.ai.v30.state().blue.filter((a) => a.kind === 'ally').map((a) => a.g.position.toArray().concat(a.fig.rotation.x).map((v) => Math.round(v * 1000)));
        let live = null;
        V30.on('frame', () => { live = replayDirector.clip ? JSON.stringify(allies()) : null; });
        V30.on('preRender', () => {
            const c = replayDirector.clip;
            if (!c || !c.v30) return;
            const k = V25.ai.v30.state().byId[c.v30.kid], p = V25.ai.v30.posOf(k);
            __cut.near.push(Math.hypot(camera.position.x - p.x, camera.position.z - p.z));
        });
        V30.on('postRender', () => { if (live !== null && replayDirector.clip) { __cut.moved.push(live !== JSON.stringify(allies())); live = null; } });
    });
    await page.waitForFunction(() => replayDirector.clip && __cut.near.length >= 3, null, { timeout: 90000, polling: 20 });
    const playing = await evaluate(() => ({ captions: getComputedStyle(document.getElementById('v30-captions')).visibility, near: __cut.near, moved: __cut.moved }));
    assert.ok(playing.near.every((d) => d < 4.5), `the camera stays with the player (${playing.near.map((d) => d.toFixed(1))})`);
    assert.ok(playing.moved.every((m) => !m), 'the live players are put back after each replayed frame');
    assert.equal(playing.captions, 'visible', 'commentary shows over the replay');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !replayDirector.busy(), null, { timeout: 60000 });
    await frames(3);
    assert.equal(await evaluate(() => weaponGroup.visible), false, 'no viewmodel on the watched view after the cut');
    assert.deepEqual((await programState(page)).slice(0, 2), programs.slice(0, 2), 'no new shader programs');

    const said = await evaluate(() => V30.broadcast.lines().map((l) => l.text));
    assert.equal(new Set(said).size, said.length, `no line said twice: ${JSON.stringify(said)}`);
    assert.ok(said.every((t) => !/\b(HP|health|credits?|armou?r|ult|ammo)\b/i.test(t)), `public facts only: ${JSON.stringify(said)}`);

    // ---- the series: two maps to blue, each through the result screen
    await page.waitForFunction(() => matchMode.phase === 'buy', null, { timeout: 60000 });
    await g.live();
    await evaluate(FINISH_MAP, true);
    await page.waitForFunction(() => matchMode.phase === 'over' && document.getElementById('v30-bc-next'), null, { timeout: 60000 });
    const res1 = await evaluate(() => ({ title: document.querySelector('#match-result .match-result-title').textContent.trim(), score: document.querySelector('.v30-bc-result').textContent,
        next: document.getElementById('v30-bc-next').textContent, again: getComputedStyle(document.getElementById('match-again-btn')).display, se: V30.broadcast.series(), name: V30.broadcast.series().blueName }));
    assert.equal(res1.title, `${res1.name} WIN`);
    assert.deepEqual([res1.se.blue, res1.se.red, res1.se.done, res1.again], [1, 0, false, 'none']);
    assert.match(res1.next, /NEXT MAP \(2\)/);
    assert.match(res1.score, /BEST OF 3/);
    const fit = await evaluate(() => {
        const c = document.querySelector('#match-result .match-result-card').getBoundingClientRect(), b = document.getElementById('v30-bc-next').getBoundingClientRect();
        return { top: c.top, bottom: c.bottom, h: innerHeight, button: b.bottom, own: getComputedStyle(document.querySelector('#match-result .match-result-grid')).display };
    });
    assert.ok(fit.top >= 0 && fit.bottom <= fit.h && fit.button <= fit.h, `the result fits the screen ${JSON.stringify(fit)}`);
    assert.equal(fit.own, 'none', 'no personal stat tiles for a watched match');
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'v30-bc-next', null, { timeout: 30000 });
    await evaluate(HOLD_INTRO_BUY);   // map 2's card is read below
    await page.keyboard.press('Enter');   // the keyboard starts map 2
    await page.waitForFunction(() => matchMode.phase === 'buy' && V30.broadcast.watching(), null, { timeout: 60000 });
    await frames(2);
    const map2 = await evaluate(() => ({ se: V30.broadcast.series(), text: document.getElementById('v30-bc-intro').textContent, squad: game.userSettings.aiSquad }));
    assert.deepEqual([map2.se.map, map2.se.blue, map2.se.maps.length, map2.squad], [2, 1, 1, 'on']);
    assert.notEqual(await evaluate(() => V26.competitive.state().currentMatch.map), map2.se.maps[0].map, 'another map');
    assert.match(map2.text, /can take the series \(.* 1 – 0 /);
    await page.keyboard.press('Space');
    await g.live();
    await evaluate(FINISH_MAP, true);
    await page.waitForFunction(() => matchMode.phase === 'over' && document.getElementById('v30-bc-next'), null, { timeout: 60000 });
    const res2 = await evaluate(() => ({ se: V30.broadcast.series(), next: document.getElementById('v30-bc-next').textContent, lines: V30.broadcast.lines().map((l) => l.text) }));
    assert.deepEqual([res2.se.blue, res2.se.done, res2.se.winner, res2.next], [2, true, 'blue', 'WATCH ANOTHER MATCH']);
    assert.ok(res2.lines.some((t) => /series/i.test(t) && /2/.test(t)), `the series is called: ${JSON.stringify(res2.lines)}`);

    // ---- leaving releases everything
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    await frames(3);
    assert.deepEqual(await evaluate(CHROME), { watching: false, bar: false, intro: false, cls: false, squad: 'on' });
    assert.deepEqual(errors, []);
});

test('Broadcast from the controller, the settings it keeps, and nothing of it while you play', { timeout: 1500000 }, async () => {
    const g = await open({ initScript: fakePad });
    const { page, frames, evaluate, errors, press } = g;
    const focused = () => evaluate(() => { const f = gamepadController.navFocus; return f ? f.dataset.bc || f.dataset.act || f.classList[0] : null; });
    // D-pad presses towards a button: the menu is a grid at this size, one column on larger screens
    const walk = async (to) => {
        for (let i = 0; i < 24 && (await focused()) !== to; i++) {
            const way = await evaluate((to) => {
                const f = gamepadController.navFocus, t = gamepadController.menuRoot().querySelector(`[data-bc="${to}"], [data-act="${to}"]`);
                if (!f || !t) return 13;
                const a = f.getBoundingClientRect(), b = t.getBoundingClientRect(), dy = (b.top + b.height / 2) - (a.top + a.height / 2);
                return Math.abs(dy) > a.height / 2 ? (dy > 0 ? 13 : 12) : (b.left > a.left ? 15 : 14);
            }, to);
            await press(way);
        }
        assert.equal(await focused(), to);
    };
    await press(PAD.DOWN);
    await walk('broadcast');
    await press(PAD.A);
    assert.equal(await evaluate(() => mainMenu.view), 'broadcast');
    await walk('watch');
    await evaluate(HOLD_INTRO_BUY);
    await press(PAD.A);
    await page.waitForFunction(() => V30.broadcast.watching(), null, { timeout: 60000 });
    await frames(2);
    assert.equal(await focused(), 'v30-bc-go', 'the intro is under the pad');
    assert.match(await evaluate(() => document.querySelector('.v30-bc-go').textContent), /CONTINUE \[A\]/);
    await press(PAD.A);
    assert.equal(await evaluate(() => !!document.getElementById('v30-bc-intro')), false);
    // A watcher holds no seat: no health, weapons or score of their own, and no order to buy or plant
    const seat = () => evaluate(() => ({ own: ['.hud .vitals-panel', '.hud-right-column'].map((s) => getComputedStyle(document.querySelector(s)).visibility),
        line: document.getElementById('round-substatus').textContent }));
    // Every banner and feed line shown from here on: none may tell the watcher to do anything
    await evaluate(() => {
        const told = window.__told = [];
        for (const id of ['notification', 'kill-feed']) {
            const el = document.getElementById(id), read = () => told.push(el.textContent);
            read();
            new MutationObserver(read).observe(el, { childList: true, characterData: true, subtree: true });
        }
    });
    await frames(2);
    assert.deepEqual(await seat(), { own: ['hidden', 'hidden'], line: 'BUY PHASE' });
    // The round stays live until the test ends it below: its 100 s of wall clock can run out first on a
    // software-rendered runner, and the plant and the round end would then come after a round already timed out
    await evaluate(() => { const off = V30.on('roundLive', () => { off(); matchMode.phaseEndsAt = performance.now() + 900000; }); });
    await g.live();
    await frames(2);
    assert.match((await seat()).line, /^(ATTACKERS|DEFENDERS) ALIVE: 5$/);
    // ...nor can they shop, and a plant and a round end are told without "you"
    // (asked directly: a key press here would turn the desk's prompts from the pad's to the keyboard's)
    assert.equal(await evaluate(() => { tacticalDirector.toggleBuyMenu(true); return game.buyMenuOpen; }), false, 'no armory for a watcher');
    // ...nor cast, change agent or call a surrender vote
    const acted = await evaluate(() => {
        const seen = () => JSON.stringify([game.activeAgent, game.ultPoints, agentSystem.stateByAgent[game.activeAgent]]);
        const before = seen();
        agentSystem.grantFullUltimate();
        for (const k of ['c', 'q', 'e', 'x']) agentSystem.castAbility(k);
        agentSystem.cycleAgent();
        V26.ui.openSurrenderModal();
        return { same: seen() === before, vote: document.getElementById('v26-surrender').classList.contains('open') };
    });
    assert.deepEqual(acted, { same: true, vote: false });
    // (one at a time: the observer reads what is up once the call is over)
    await evaluate(() => tacticalDirector.matchBotPlant('A', performance.now()));
    await evaluate(() => matchMode.endRound(true, 'TEST REASON', performance.now()));
    const told = await evaluate(() => window.__told.join(' | '));
    assert.match(told, /SPIKE PLANTED AT SITE A/);
    assert.match(told, /TAKES THE ROUND — TEST REASON/);
    assert.doesNotMatch(told, /\bYou\b|BUY PHASE \[|HOLD THE SITE|hold it|HOLD F|ROUND WON|ROUND LOST/);
    await evaluate(() => { matchMode.phaseEndsAt = performance.now(); });
    await g.live();
    const spec = () => evaluate(() => ({ spec: V25.ai.v30.state().specMode, talk: game.userSettings.v30Broadcast.commentary, bar: document.getElementById('v30-bc-bar').textContent }));
    await page.waitForFunction(() => /D↑/.test(document.getElementById('v30-bc-bar').textContent), null, { timeout: 30000 });
    const s = await spec();
    assert.equal(s.spec, 'auto');
    assert.match(s.bar, /\[D↑\] DIRECTOR ON.*\[LB\] COMMENTARY ON/, 'the switches name the pad\'s buttons');
    await press(PAD.RB);
    await frames(2);
    assert.equal((await spec()).spec, 'follow', 'RB takes the camera');
    await press(PAD.UP);
    await frames(2);
    assert.equal((await spec()).spec, 'auto', 'D-pad up gives it back');
    await press(PAD.LB);
    await frames(2);
    assert.equal((await spec()).talk, 'off', 'LB turns the commentary off');
    await press(PAD.Y);
    await frames(2);
    assert.equal((await spec()).spec, 'overview', 'Y still cycles the camera');

    // The switches are saved; a new watched match starts from them
    await evaluate(() => { tacticalDirector.setGameMode('wave'); game.userSettings.v30Broadcast.director = 'off'; game.userSettings.v30Broadcast.intro = 'off'; settingsManager.saveToStorage(); });
    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0 && V26.competitive.state().booted, null, { timeout: 180000 });
    assert.deepEqual(await evaluate(() => [game.userSettings.v30Broadcast.commentary, game.userSettings.v30Broadcast.director, game.userSettings.v30Broadcast.intro]), ['off', 'off', 'off']);
    // The desk's map is borrowed: whatever it drew, yours is back when the watched match has gone
    await evaluate(() => tacticalDirector.cycleMapPreset('bind'));
    assert.equal(await evaluate(() => V30.broadcast.watch({ map: 'haven' })), true);
    assert.equal(await evaluate(() => game.mapPreset), 'haven');
    await frames(3);
    const off = await evaluate(() => ({ spec: V25.ai.v30.state().specMode, intro: !!document.getElementById('v30-bc-intro'), lines: V30.broadcast.lines().length, v26: !!document.querySelector('#v26-banner.open') }));
    assert.deepEqual([off.spec, off.intro, off.lines], ['follow', false, 0]);

    // ---- playing: no desk, no director, no commentary, the keys are the game's own, also when you are spectating a mate
    assert.equal(await evaluate(() => { tacticalDirector.setGameMode('wave'); return game.mapPreset; }), 'bind');
    // a benchmark started over a watched match loads its own map and then stops that match: the desk leaves it alone
    assert.equal(await evaluate(() => V30.broadcast.watch({ map: 'haven' })), true);
    await frames(3);
    assert.equal(await evaluate(() => {
        const flag = Object.getOwnPropertyDescriptor(V27.bench, 'active');   // a getter: the suite's own state
        Object.defineProperty(V27.bench, 'active', { configurable: true, get: () => true });
        tacticalDirector.setGameMode('wave');
        Object.defineProperty(V27.bench, 'active', flag);
        const map = game.mapPreset;
        tacticalDirector.cycleMapPreset('bind');
        return map;
    }), 'haven');
    await evaluate(() => {
        if (mainMenu.open) { mainMenu.started = true; mainMenu.hide(); }
        Object.assign(game.userSettings.v30Broadcast, { director: 'on', commentary: 'on', intro: 'on' });
        game.userSettings.aiSquad = 'on';
        V26.competitive.state().currentMatch = null;
        tacticalDirector.setGameMode('match');
        // Your own buy line is read below, and a slow machine's frames can outlast the buy phase
        matchMode.phaseEndsAt = performance.now() + 900000;
    });
    await frames(3);
    assert.deepEqual(await evaluate(CHROME), { watching: false, bar: false, intro: false, cls: false, squad: 'on' });
    const mine = await seat();
    assert.deepEqual(mine.own, ['visible', 'visible'], 'your own seat has its health, weapons and score');
    assert.match(mine.line, /^BUY PHASE — \[B\] BUY/);
    await g.live();
    await evaluate(CALM);
    const down = await evaluate(() => {
        const e = enemyObjects.find((x) => x.isActive && !x.hit);
        game.shield = 0;
        for (let i = 0; i < 6; i++) takeDamage(25, e.mesh.position, { enemy: e });
        replayDirector.stop();
        return { dead: matchMode.playerDead, phase: matchMode.phase };
    });
    assert.deepEqual(down, { dead: true, phase: 'live' });
    await page.waitForFunction(() => document.getElementById('v25-spec').classList.contains('on'), null, { timeout: 30000 });
    const seen = await evaluate(() => {
        const t = performance.now() + 1e6, ctx = { S: V25.ai.v30.state(), now: t, cam: null };
        return {
            claims: [V30.claim('spec.direct', ctx), V30.claim('match.intro', { cm: V26.competitive.state().currentMatch })],
            mode: V25.ai.v30.state().specMode, lines: V30.broadcast.lines().length, casters: V30.comms.history().filter((h) => /Quill|Vance/.test(h.name)).length
        };
    });
    assert.deepEqual([seen.claims, seen.lines, seen.casters], [[false, false], 0, 0]);
    await page.keyboard.press('KeyR');
    await page.keyboard.press('KeyT');
    await frames(2);
    assert.deepEqual(await evaluate(() => [game.userSettings.v30Broadcast.director, game.userSettings.v30Broadcast.commentary]), ['on', 'on'], 'the desk keys do nothing while you play');
    await evaluate(KILL, 'red');
    await frames(3);
    assert.equal(await evaluate(() => V30.broadcast.lines().length), 0);
    assert.deepEqual(await evaluate(CHROME), { watching: false, bar: false, intro: false, cls: false, squad: 'on' });
    // your own result screen is the game's own
    await evaluate(() => { replayDirector.stop(); });
    await page.waitForFunction(() => matchMode.phase !== 'live', null, { timeout: 60000 }).catch(() => {});
    // (the round's clock may have run out by now: held, or the next frame ends it by time before the map is finished)
    await evaluate(() => { matchMode.phase = 'live'; matchMode.playerDead = false; matchMode.phaseEndsAt = performance.now() + 900000; });
    await evaluate(FINISH_MAP, true);
    await page.waitForFunction(() => matchMode.phase === 'over', null, { timeout: 60000 });
    const own = await evaluate(() => ({ next: !!document.getElementById('v30-bc-next'), box: !!document.querySelector('.v30-bc-result'), grid: getComputedStyle(document.querySelector('#match-result .match-result-grid')).display,
        title: document.querySelector('#match-result .match-result-title').textContent }));
    assert.deepEqual([own.next, own.box, own.grid], [false, false, 'grid']);
    assert.doesNotMatch(own.title, /SQUAD/);
    assert.deepEqual(errors, []);
});

test('Broadcast: nothing a watcher clicks or presses reaches the match, and your radar click still works when you play', { timeout: 900000 }, async () => {
    const g = await open({ menu: false, initScript: fakePad });
    const { page, frames, evaluate, errors, press } = g;
    // The radar's own listener, at a point of the map (a tap, or a click with the pointer free, arrives this way)
    const RADAR = (how) => {
        const c = document.getElementById('minimap-canvas'), r = c.getBoundingClientRect();
        c.dispatchEvent(new MouseEvent('mousedown', Object.assign({ bubbles: true, cancelable: true, clientX: r.left + r.width * 0.65, clientY: r.top + r.height * 0.4 }, how)));
    };
    const MADE = () => [window.__made.smoke, window.__made.ping];
    // Smokes and pings are counted as they are made, so that one running out between two reads changes nothing. A squad's
    // own smoke names its side (the ninth argument); yours names none
    await evaluate(() => {
        window.__made = { smoke: 0, ping: 0 };
        const smoke = agentSystem.spawnSmokeSphere, ping = tacticalEnhancements.spawnWorldPing;
        agentSystem.spawnSmokeSphere = function (...a) { if (a[8] === undefined) window.__made.smoke++; return smoke.apply(this, a); };
        tacticalEnhancements.spawnWorldPing = function (...a) { window.__made.ping++; return ping.apply(this, a); };
    });
    const hold = async () => {
        await g.live();
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });
        await frames(2);
    };

    // Playing: a smoke agent's radar click drops the sky smoke and marks it, as before
    await evaluate(() => { game.userSettings.v30Broadcast.intro = 'off'; game.userSettings.v30Broadcast.director = 'off'; tacticalDirector.setGameMode('match'); });
    await evaluate(CALM);
    await hold();
    await evaluate(RADAR, {});
    assert.deepEqual([await evaluate(() => [matchMode.watched(), game.activeAgent]), await evaluate(MADE)], [[false, 'jett'], [1, 1]]);
    // and a held [H] is the broadcast HUD, not the emergency reset that moves you (as main still does)
    const where = () => evaluate(() => [characterController.position.x, characterController.position.z].map(Math.round));
    const stood = await where();
    await page.keyboard.down('KeyH');
    await page.keyboard.down('KeyH');
    await page.keyboard.up('KeyH');
    assert.deepEqual(await where(), stood);

    // Watching: the same click, and every other input that acted on the hidden player, leaves no trace
    await evaluate(() => V30.broadcast.watch({ map: 'haven' }));
    await page.waitForFunction(() => V30.broadcast.watching() && matchMode.phase === 'buy', null, { timeout: 60000 });
    await hold();
    // the free camera over a floor, where a spray has something to land on
    await evaluate(() => { const S = V25.ai.v30.state(); S.specMode = 'free'; Object.assign(S.specFree, { x: 0, y: 3, z: 0, yaw: 0, pitch: -0.9 }); });
    await frames(2);
    // (a knife flourish is over in half a second, so it is counted as it starts)
    await evaluate(() => {
        window.__flourishes = 0;
        const play = vmAnim.play;
        vmAnim.play = function (name) { if (name === 'inspect') window.__flourishes++; return play.apply(this, arguments); };
    });
    const TRACE = () => JSON.stringify({ made: window.__made, spray: !!(progression.sprayMesh && progression.sprayMesh.visible), picker: game.agentPickerOpen,
        map: game.mapPreset, weapon: game.activeWeapon, flourishes: window.__flourishes, aiming: game.adsActive,
        at: [characterController.position.x, characterController.position.z].map(Math.round) });
    const bound = (action) => evaluate((a) => gamepadController.map[a], action);
    const inputs = {
        'radar click': () => evaluate(RADAR, {}),
        'radar Shift+click': () => evaluate(RADAR, { shiftKey: true }),
        'radar right click': () => evaluate(RADAR, { button: 2 }),
        'G': () => page.keyboard.press('KeyG'),
        'N': () => page.keyboard.press('KeyN'),
        'Y': () => page.keyboard.press('KeyY'),
        'H held': async () => { await page.keyboard.down('KeyH'); await page.keyboard.down('KeyH'); await page.keyboard.up('KeyH'); },
        'wheel': () => evaluate(() => window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }))),
        // a watched Spike Rush hands the hidden player a gun with sights
        'right mouse button': () => evaluate(() => {
            const held = game.activeWeapon;
            game.activeWeapon = 'sniper';
            for (const type of ['mousedown', 'mouseup']) document.body.dispatchEvent(new MouseEvent(type, { button: 2, bubbles: true }));
            game.activeWeapon = held;
        }),
        'pad inspect': async () => press(await bound('inspect')),
        'pad reload': async () => press(await bound('reload')),
        'F4': () => page.keyboard.press('F4')
    };
    const reached = [];
    for (const [name, input] of Object.entries(inputs)) {
        // (with the knife out, reload is its flourish)
        if (name === 'pad reload') await evaluate(() => switchWeapon('knife'));
        const was = await evaluate(TRACE);
        await input();
        const is = await evaluate(TRACE);
        if (is !== was) reached.push(`${name}: ${was} -> ${is}`);
        // each input is tried on its own: what one opened or raised does not stand in the next one's way
        await evaluate(() => { if (game.agentPickerOpen) tacticalDirector.toggleAgentPicker(false); setAdsState(false); });
    }
    assert.deepEqual(reached, []);
    assert.equal(await evaluate(() => matchMode.watched()), true);
    assert.deepEqual(errors, []);
});

test('Broadcast: a tournament series is the bracket\'s own score, and the next map follows from the result', { timeout: 900000 }, async () => {
    const g = await open({ menu: false });
    const { page, frames, evaluate, errors } = g;
    await evaluate(HOLD_INTRO_BUY);
    const id = await evaluate(() => {
        const T = V26.competitive.createTournament({ size: 4, bestOf: 3 });
        const m = T.rounds[0].matches[0];
        V26.ui.openTournamentVeto(m.id, true);
        return m.id;
    });
    await page.waitForFunction(() => V30.broadcast.watching() && !!document.getElementById('v30-bc-intro'), null, { timeout: 60000 });
    const start = await evaluate(() => ({ se: V30.broadcast.series(), text: document.getElementById('v30-bc-intro').textContent, stage: V26.competitive.state().currentMatch.tournamentStage }));
    assert.deepEqual([start.se.kind, start.se.bestOf, start.se.blue, start.se.red, start.se.map], ['tournament', 3, 0, 0, 1]);
    assert.ok(start.text.includes(start.stage) && /BEST OF 3/.test(start.text), start.text);
    await g.live();
    await page.waitForFunction(() => !document.getElementById('v30-bc-intro'), null, { timeout: 30000 });   // the round going live removes it
    await evaluate(FINISH_MAP, false);
    await page.waitForFunction(() => matchMode.phase === 'over' && document.getElementById('v30-bc-next'), null, { timeout: 60000 });
    const after1 = await evaluate((id) => {
        const m = V26.competitive.findTournamentMatch(id);
        return { a: m.winsA, b: m.winsB, se: V30.broadcast.series(), score: document.querySelector('.v30-bc-result').textContent };
    }, id);
    assert.deepEqual([after1.a + after1.b, after1.se.red, after1.se.blue, after1.se.done], [1, 1, 0, false]);
    await evaluate(HOLD_INTRO_BUY);   // map 2's buy phase is held while it is looked at
    await evaluate(WATCH_V26_BANNER);
    await page.click('#v30-bc-next');
    await page.waitForFunction(() => matchMode.phase === 'buy' && V30.broadcast.watching(), null, { timeout: 60000 });
    await frames(2);
    const second = await evaluate(() => ({ se: V30.broadcast.series(), bar: document.getElementById('v30-bc-bar').textContent, v26: window.__v26Opened }));
    assert.deepEqual([second.se.map, second.se.red, second.v26], [2, 1, false]);
    assert.match(second.bar, /BO3 • MAP 2 /);
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    await frames(2);
    assert.deepEqual(errors, []);
});

test('Broadcast: a pause between the intro card\'s first two frames leaves one buy phase, and the card', { timeout: 900000 }, async () => {
    const g = await open({ menu: false });
    const { page, frames, evaluate, errors } = g;
    // The desk holds the buy clock at a match's first frame event and starts it at the second: the pause menu opens
    // between the two (this listener is subscribed after the desk's own, so it runs after it)
    await evaluate(() => {
        const off = V30.on('frame', () => {
            if (!V30.broadcast.watching()) return;
            off();
            window.__held = matchMode.phaseEndsAt - performance.now();
            mainMenu.show('pause');
        });
        V30.broadcast.watch();
    });
    await page.waitForFunction(() => mainMenu.open, null, { timeout: 60000 });
    await frames(3);
    assert.equal(await evaluate(() => window.__held > matchMode.cfg.buyMs), true, 'the pause opened while the clock was held');
    // A pause longer than the card's own 45 s fallback: the page's clock is moved a minute on rather than waited out
    await evaluate(() => { const real = performance.now.bind(performance); performance.now = () => real() + 60000; });
    await frames(3);
    const back = await evaluate(() => {
        mainMenu.resume();
        return { left: Math.round(matchMode.phaseEndsAt - performance.now()), whole: matchMode.cfg.buyMs, phase: matchMode.phase,
            card: !!document.getElementById('v30-bc-intro') };
    });
    assert.equal(back.phase, 'buy');
    assert.ok(back.left <= back.whole, `no more than one buy phase is left after the pause: ${back.left} of ${back.whole} ms`);
    assert.ok(back.left > back.whole - 1000, `and all of it: ${back.left} of ${back.whole} ms`);
    assert.equal(back.card, true, 'a pause longer than the card\'s fallback leaves the card up');
    assert.deepEqual(errors, []);
});

test('Broadcast: commentary is shown with radio captions off or on important only, and the bar says when the HUD hides it', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, frames, evaluate, errors } = g;
    // Radio captions are off before the match, so the desk's opening line is the first test. Lines go after 5.2 s,
    // which a few slow frames can outlast: they are collected as they are put up
    await evaluate(() => {
        V30.comms.captions('off');
        game.userSettings.v30Broadcast.intro = 'off';
        window.__shown = [];
        new MutationObserver((changes) => { for (const c of changes) for (const n of c.addedNodes) if (n.nodeType === 1 && n.classList.contains('v30-line')) window.__shown.push({ kind: n.dataset.kind, text: n.querySelector('b').nextSibling.textContent }); })
            .observe(document.getElementById('ui-root'), { childList: true, subtree: true });
    });
    assert.equal(await evaluate(() => V30.broadcast.watch()), true);
    await page.waitForFunction(() => V30.broadcast.watching() && V30.broadcast.lines().length > 0, null, { timeout: 120000 });
    await page.waitForFunction(() => __shown.some((l) => l.text === V30.broadcast.lines()[0].text), null, { timeout: 60000 });
    // ... while a teammate's call stays off the screen
    await evaluate(() => { const a = V25.ai.v30.state().actors.find((x) => x.kind !== 'player' && x.team === 'blue'); V30.comms.say({ who: a, text: 'Holding.', kind: 'ack', priority: 3 }); });
    await frames(3);
    assert.deepEqual(await evaluate(() => __shown.filter((l) => l.kind !== 'cast')), []);

    // Important only: the desk's ordinary kill lines (priority 1) are shown too
    await evaluate(() => V30.comms.captions('important'));
    await g.live();
    await evaluate(CALM);
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });
    await evaluate(KILL, 'blue');
    await page.waitForTimeout(8000);   // the desk has finished talking, so the next kill's line is not dropped
    await evaluate(KILL, 'blue');
    const colour = await evaluate(() => V30.broadcast.lines().filter((l) => l.priority === 1).pop());
    assert.ok(colour, `an ordinary kill was called: ${JSON.stringify(await evaluate(() => V30.broadcast.lines()))}`);
    await page.waitForFunction((t) => __shown.some((l) => l.text === t), colour.text, { timeout: 60000 });

    // Turning captions off takes the teammates' lines off the screen and leaves the commentary
    const kept = await evaluate(() => {
        V30.comms.captions('all');
        const a = V25.ai.v30.state().actors.find((x) => x.kind !== 'player' && x.team === 'blue');
        V30.comms.say({ who: a, text: 'Falling back.', kind: 'help', priority: 3 });
        V30.comms.say({ who: { name: 'Booth', team: 'cast' }, text: 'Still here.', kind: 'cast', priority: 2, public: true });
        const count = () => Array.from(document.querySelectorAll('#v30-captions .v30-line'), (l) => l.querySelector('b').nextSibling.textContent);   // the words after the name
        const before = count();
        V30.comms.captions('off');
        return { before, after: count() };
    });
    assert.ok(kept.before.includes('Falling back.') && kept.before.includes('Still here.'), JSON.stringify(kept));
    assert.ok(!kept.after.includes('Falling back.') && kept.after.includes('Still here.'), JSON.stringify(kept));

    // A HUD layout can hide the caption box itself: the desk's switch then says where the words went
    const bar = () => evaluate(() => document.getElementById('v30-bc-bar').textContent);
    await evaluate(() => V30.access.hud.set('captions', { on: false }));
    await page.waitForFunction(() => /COMMENTARY ON \(CAPTION BOX HIDDEN\)/.test(document.getElementById('v30-bc-bar').textContent), null, { timeout: 60000 });
    await evaluate(() => V30.access.hud.set('captions', { on: true }));
    await page.waitForFunction(() => !/HIDDEN/.test(document.getElementById('v30-bc-bar').textContent), null, { timeout: 60000 });
    assert.match(await bar(), /COMMENTARY ON/);
    assert.deepEqual(errors, []);
});

// How a watched match lies on the window: the HUD panels the spectator line lies on, as it reads now and at its longest,
// and how much of the radio captions' visible text that line and the desk bar cover, each beside what it covered as it was
// (the line centred, at most half the window wide; the bar one row of any length). Given `say`, the caption box is first filled with six lines of commentary, so that it is measured full and in the
// same turn (a line lasts a few seconds, which a slow machine can spend between two steps)
const LAYOUT = (say) => {
    // (v25: a line from V25's own radio, which is not spaced out from the speaker's last one)
    if (say) for (let i = 1; i <= 6; i++) V30.comms.say({ who: { name: 'DESK', team: 'cast' }, public: true, v25: true, kind: 'cast', priority: 2,
        text: `Line ${i} at ${say}: both sides are setting up for the round, and nobody has shown yet.` });
    const rect = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
    const over = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const up = (e) => { const s = getComputedStyle(e); return s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity !== 0 && e.getBoundingClientRect().width > 0; };
    const bar = document.getElementById('v30-bc-bar'), spec = document.getElementById('v25-spec');
    const parts = () => Array.from(bar.children).filter(up).map(rect);

    const panels = ['.hud .vitals-panel', '#weapon-selector', '.hud-right-column .score', '#controls-hint-pill', '#minimap-container', '#kill-feed', '#tactical-top-bar']
        .map((sel) => [sel, document.querySelector(sel)]).filter(([, e]) => e && up(e)).map(([sel, e]) => [sel, rect(e)]);
    const lies = () => panels.filter(([, p]) => over(rect(spec), p) > 0).map(([sel]) => sel);
    // Each caption line, cut to its box
    const box = document.getElementById('v30-captions'), text = [];
    if (box && up(box)) {
        const b = rect(box);
        for (const l of box.querySelectorAll('.v30-line')) {
            const r = rect(l), seen = { left: r.left, right: r.right, top: Math.max(r.top, b.top), bottom: Math.min(r.bottom, b.bottom) };
            if (seen.bottom > seen.top) text.push(seen);
        }
    }
    const covered = (rects) => text.reduce((sum, l) => sum + rects.reduce((t, r) => t + over(l, r), 0), 0);
    // The spectator line as it was: a copy under another id, so that none of today's rules reach it, placed as its rules then
    // were (V25's font shorthand is not valid CSS, so the copy, like the line, takes its type from the page)
    const lineBefore = () => {
        const c = spec.cloneNode(true);
        c.id = 'v25-spec-before';
        c.style.cssText = 'display:block;position:fixed;left:50%;bottom:36px;transform:translateX(-50%);padding:6px 16px;border:1px solid transparent;letter-spacing:0.06em;visibility:hidden';
        for (const e of c.querySelectorAll('span, i')) e.style.cssText = 'margin-left:8px;font-style:normal';
        spec.parentNode.appendChild(c);
        const r = rect(c);
        c.remove();
        return r;
    };
    const onCaptions = (as) => ({ as, now: covered([rect(spec)]), before: covered([lineBefore()]) });
    const specOn = lies(), said = spec.innerHTML, captions = [onCaptions('as it reads')];
    spec.innerHTML = 'SPECTATING <b>Strider_Mako [AI]</b> <small>(BRIMSTONE)</small> <span>OPERATOR 30/90 [RELOADING] • 100 HP • ULT 7/8</span> <i>[L] NEXT • [V] CAM:OVERVIEW</i>';
    const longest = { on: lies(), bar: parts().filter((p) => over(rect(spec), p) > 0).length, box: rect(spec) };
    captions.push(onCaptions('at its longest'));
    spec.innerHTML = said;
    // The bar as it was: a copy under another id, so that none of today's rules reach it, styled as its rules then were
    const before = bar.cloneNode(true);
    before.id = 'v30-bc-bar-before';
    before.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);display:flex;align-items:center;gap:8px;white-space:nowrap;visibility:hidden';
    const chip = ';border:1px solid transparent;font-weight:800;letter-spacing:0.08em';
    before.querySelector('.v30-bc-series').style.cssText += chip + ';padding:5px 12px;font-size:12px';
    for (const b of before.querySelectorAll('button')) b.style.cssText += chip + ';padding:5px 10px;font-family:inherit;font-size:11px;font-weight:700';
    bar.parentNode.appendChild(before);
    const old = Array.from(before.children).filter((c) => c.getBoundingClientRect().width).map(rect);
    before.remove();
    return { specOn, longest, captions, lines: text.length, covered: covered(parts()), coveredBefore: covered(old) };
};
// The spectator line lies on no HUD panel, does not run under the bar and covers no more of the captions' text than the old
// line did, as it reads now and at its longest
const specWrong = (at, lies) => [
    ...lies.captions.filter((c) => c.now > c.before + 1)
        .map((c) => `${at}: the spectator line, ${c.as}, covers ${Math.round(c.now)} px² of the captions' text, before ${Math.round(c.before)}`),
    lies.specOn.length && `${at}: the spectator line lies on ${lies.specOn.join(', ')}`,
    lies.longest.on.length && `${at}: the longest spectator line lies on ${lies.longest.on.join(', ')}`,
    lies.longest.bar && `${at}: the longest spectator line runs under the bar`
].filter(Boolean);
// The window sizes the desk bar and the spectator line are checked at
const SIZES = [[640, 360], [800, 450], [800, 600], [960, 540], [1024, 768], [1152, 648], [1280, 720], [1366, 768], [1920, 1080]];

test('Broadcast: with a series on and the caption box hidden the desk bar fits the window and keeps the score', { timeout: 900000 }, async () => {
    const g = await open({ viewport: { width: 640, height: 360 } });
    const { page, frames, evaluate, errors } = g;
    // Long team names, so that the score line is as long as it gets; the hidden caption box gives the longest switch
    const names = ['Northern Lights Collective', 'Southern Cross Athletic Club'];
    assert.equal(await evaluate(([teamBlueName, teamRedName]) => {
        game.userSettings.v30Broadcast.intro = 'off';
        V30.access.hud.set('captions', { on: false });
        const mm = V26.competitive.findMatch({ spectator: true, humanAgent: 'jett', teamBlueName, teamRedName });
        return V30.broadcast.watch({ series: 3, mm });
    }, names), true);
    await page.waitForFunction(() => /CAPTION BOX HIDDEN/.test((document.getElementById('v30-bc-bar') || {}).textContent || ''), null, { timeout: 120000 });

    const wrong = [];
    for (const [width, height] of SIZES) {
        const at = `${width}x${height}`;
        await page.setViewportSize({ width, height });
        await frames(3);
        const seen = await evaluate(() => {
            const box = (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width }; };
            const spec = document.getElementById('v25-spec');
            return {
                parts: Array.from(document.getElementById('v30-bc-bar').children, (c) => Object.assign(box(c), { text: c.textContent, cut: c.scrollWidth > c.clientWidth + 1 })),
                spec: box(spec)
            };
        });
        const [score, director, talk] = seen.parts;
        assert.match(score.text, /^BO3 • MAP 1 • /, at);
        for (const name of names) assert.ok(score.text.includes(name), `${at}: ${score.text}`);
        assert.match(talk.text, /COMMENTARY ON \(CAPTION BOX HIDDEN\)$/, at);
        for (const p of seen.parts) {
            assert.ok(p.width > 0 && !p.cut, `${at}: shown whole: ${JSON.stringify(p)}`);
            assert.ok(p.left >= 0 && p.top >= 0 && p.right <= width && p.bottom <= height, `${at}: inside the window: ${JSON.stringify(p)}`);
        }
        const clash = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
        assert.ok(!clash(score, director) && !clash(score, talk) && !clash(director, talk), `${at}: ${JSON.stringify(seen.parts)}`);
        // ... and it stays off the line that says who is being watched
        assert.ok(seen.spec.width > 0, `${at}: the spectator line is up`);
        assert.ok(seen.parts.every((p) => !clash(p, seen.spec)), `${at}: ${JSON.stringify(seen)}`);
        // A wide window has room for one row, as before
        if (width >= 1280) assert.ok(seen.parts.every((p) => p.top < score.bottom && p.bottom > score.top), `${at}: one row: ${JSON.stringify(seen.parts)}`);
        // The spectator line lies on no HUD panel and keeps under the bar, however long it reads
        wrong.push(...specWrong(at, await evaluate(LAYOUT)));
    }
    assert.deepEqual(wrong, []);
    assert.deepEqual(errors, []);
});

// (about thirty window sizes of rendered frames: 10 minutes on one CI runner, over 15 on a slower one)
test('Broadcast: with the caption box shown the desk bar keeps inside the window and hides no more of the captions than before', { timeout: 1800000 }, async () => {
    const g = await open({ viewport: { width: 640, height: 360 } });
    const { page, frames, evaluate, errors } = g;
    let lined = 0, lineLined = 0;
    const wrong = [];
    const SHORT = ['BLUE SQUAD', 'RED SQUAD'], LONG = ['Northern Lights Collective', 'Southern Cross Athletic Club'];
    // An organisation's name may be 32 long: one of W's is checked at the widths where one row can hold the score
    const WIDE = ['W'.repeat(32), LONG[1]];
    // ... and the Large HUD preset, whose caption column is wider
    const CASES = [[SHORT, 'default', SIZES], [LONG, 'default', SIZES], [SHORT, 'large', SIZES], [WIDE, 'default', SIZES.filter(([width]) => width >= 900)]];
    for (const [names, preset, sizes] of CASES) {
        await page.setViewportSize({ width: 640, height: 360 });
        assert.equal(await evaluate(([[teamBlueName, teamRedName], preset]) => {
            game.userSettings.v30Broadcast.intro = 'off';
            V30.access.hud.preset(preset);
            const mm = V26.competitive.findMatch({ spectator: true, humanAgent: 'jett', teamBlueName, teamRedName });
            return V30.broadcast.watch({ series: 3, mm });
        }, [names, preset]), true);
        await page.waitForFunction((n) => (document.querySelector('#v30-bc-bar .v30-bc-series') || {}).textContent.includes(n), names[0], { timeout: 120000 });
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });

        for (const [width, height] of sizes) {
            const at = `${names[0]}, ${preset}, ${width}x${height}`;
            await page.setViewportSize({ width, height });
            await frames(3);
            const seen = await evaluate(() => ({
                type: getComputedStyle(document.querySelector('#v30-bc-bar .v30-bc-series')).fontSize,
                parts: Array.from(document.getElementById('v30-bc-bar').children, (c) => {
                    const r = c.getBoundingClientRect();
                    return { text: c.textContent, left: r.left, top: r.top, right: r.right, bottom: r.bottom, cut: c.scrollWidth > c.clientWidth + 1 };
                })
            }));
            for (const p of seen.parts) {
                if (p.cut || p.left < 0 || p.top < 0 || p.right > width || p.bottom > height) wrong.push(`${at}: not whole inside the window: ${p.text}`);
            }
            for (const name of names) assert.ok(seen.parts[0].text.includes(name), `${at}: ${seen.parts[0].text}`);
            // The usual type where the words fit at it, compact where they do not (and there, still one row)
            if (names === SHORT && width >= 960 && seen.type !== '12px') wrong.push(`${at}: short names set at ${seen.type}`);
            if (names === WIDE && width <= 1024 && seen.type !== '10px') wrong.push(`${at}: a very long score set at ${seen.type}`);
            if (names === WIDE && seen.parts[0].bottom - seen.parts[0].top > 30) wrong.push(`${at}: the score wraps`);
            const lies = await evaluate(LAYOUT, `${width}x${height}, ${names[1]}`);
            assert.ok(lies.lines >= 2, `${at}: the commentary is up (${lies.lines} lines in view)`);
            if (lies.coveredBefore > 0) lined++;
            if (lies.captions.some((c) => c.before > 0)) lineLined++;
            // A tall window 900 px wide or more has room beside the captions: the line is clear of their text
            if (height > 560 && width >= 900 && lies.captions.some((c) => c.now > 0)) wrong.push(`${at}: the spectator line covers caption text`);
            // (one px² for rounding: where the bar is styled as before, the two figures are the same)
            if (lies.covered > lies.coveredBefore + 1) wrong.push(`${at}: the bar covers ${Math.round(lies.covered)} px² of the captions' text, before ${Math.round(lies.coveredBefore)}`);
            wrong.push(...specWrong(at, lies));
        }
    }
    assert.deepEqual(wrong, []);
    // The comparisons meant something: at some of these sizes the old bar and the old line did lie over the words
    assert.ok(lined >= 6, `${lined} sizes where the old bar covered caption text`);
    assert.ok(lineLined >= 6, `${lineLined} sizes where the old spectator line covered caption text`);
    assert.deepEqual(errors, []);
});
