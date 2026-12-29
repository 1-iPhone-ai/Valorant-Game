// V3.0 Ascension: the playbook and squad comms, in real matches. The controller and keyboard paths go through the
// real input code (a scripted gamepad, page.keyboard); match state is only set directly to skip waiting (the buy
// phase), to fix a random squad (emptied charges) or to stand in for events a test cannot wait for (a death). The
// keyboard test also holds its round open, takes the other team off the field and runs the squad ahead (where done).
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { boot, closeBrowser } = require('./harness');

after(closeBrowser);

// The playbook exists only in the active build, whatever build the rest of the suite targets
const GAME = 'game/valorant-fps.html';
const SHOTS = process.env.SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name) }); };

// A scripted stand-in for navigator.getGamepads(): standard mapping, 18 buttons (as in controller.test.js)
function fakePad(id) {
    const pad = { id, index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
}
const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, RT: 7, DOWN: 13, LEFT: 14, RIGHT: 15 };
const VIEWPORT = { width: 640, height: 360 };

async function open(options = {}) {
    const ctx = await boot(Object.assign({ file: GAME, viewport: VIEWPORT, quality: 'low' }, options));
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    ctx.page.setDefaultTimeout(180000);
    const { page, evaluate, frames } = ctx;
    const startMatch = async () => {
        // Held from inside the call that starts the round: the first frames of a match can outlast its 15 s buy phase
        await evaluate(() => { document.getElementById('mode-match-btn').click(); matchMode.phaseEndsAt = performance.now() + 240000; });
        await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
        await frames(2);
    };
    const goLive = async () => {
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 30; });
        await page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 120000 });
        await frames(2);
    };
    const press = async (i) => {
        await evaluate((i) => __press(i, true), i);
        await frames(2);
        await evaluate((i) => __press(i, false), i);
        await frames(2);
    };
    // A tap through a hitch, which the game promises stays a tap (a hold is time and frames both): down for exactly two
    // polled frames with a stall longer than the playbook's hold time (420 ms) between them, then up. press() is no tap:
    // its round trips can let a third frame in, and after one slow frame that poll makes it a hold
    const tap = (i) => evaluate((i) => new Promise((done) => {
        // Our callback is queued after the game's, so the game has polled that frame by the time it runs
        const next = (then) => {
            const f = frameIndex, wait = () => requestAnimationFrame(() => (frameIndex > f ? then() : wait()));
            wait();
        };
        __press(i, true);
        next(() => {
            for (const from = performance.now(); performance.now() - from < 600;);
            next(() => { __press(i, false); next(done); });
        });
    }), i);
    const hold = async (i, ms) => {
        await evaluate((i) => __press(i, true), i);
        await frames(2);
        await page.waitForTimeout(ms);
        await frames(2);
        await evaluate((i) => __press(i, false), i);
        await frames(2);
    };
    const key = async (code) => { await page.keyboard.press(code); await frames(2); };
    const current = () => evaluate(() => V30.playbook.current());
    const selected = () => evaluate(() => { const b = document.querySelector('#v30-wheel .v30-item.sel b'); return b ? b.textContent : null; });
    const lines = () => evaluate(() => Array.from(document.querySelectorAll('#v30-captions .v30-line')).map((l) => l.textContent));
    // 6, the fall back. The regroup lasts 6.5 s of real time unless the whole squad gets to its regroup points first. On
    // a slow machine one frame can take longer than that, so neither the clock nor a frame count here can show that a timer
    // is too short: as the key is handled, the game is given one 'frame' event dated 6.5 s after the key, which runs the
    // call's own tick, and the state is read on both sides of it. Returns { atKey, later, away }: away is how far each
    // living teammate was from the site's back point. The regroup points are within 2 m of it and the game counts a
    // teammate within 4 m of theirs as there, so only a squad all within 6 m of it may have ended the regroup already
    const fallBack = async () => {
        await evaluate(() => {
            // On window: the capture listener runs before the game's handler (on document), the other one after it
            window.addEventListener('keydown', () => { window.__keyed = performance.now(); }, { once: true, capture: true });
            window.addEventListener('keydown', () => {
                const c = V30.playbook.current(), h = V25.ai.v30, back = V30.playbook._map().sites[c.site].back;
                const away = c.mates.filter((m) => m.status !== 'down').map((m) => { const p = h.posOf(h.state().byId[m.actor]); return Math.round(Math.hypot(p.x - back.x, p.z - back.z)); });
                V30.emit('frame', { now: window.__keyed + 6499, delta: 0 });
                window.__fell = { atKey: c.state, later: V30.playbook.current().state, away };
            }, { once: true });
        });
        await key('Digit6');
        return evaluate(() => window.__fell);
    };
    return Object.assign(ctx, { startMatch, goLive, press, tap, hold, key, current, selected, lines, fallBack });
}

// Every ally's flashes are spent and unaffordable, so a play that asks for one is refused with a reason
const emptyFlashes = () => {
    for (const a of V25.ai.v30.state().blue) {
        if (a.kind !== 'ally') continue;
        a.credits = 0;
        for (const s of ['c', 'q', 'e']) if (/flash|leer|paranoia|dizzy/.test(a.kit[s].kind)) a.kit[s].charges = 0;
    }
};
// Distance of every teammate on the call to the point they were told to set up at
const distances = () => V30.playbook.current().mates.map((m) => {
    const h = V25.ai.v30, p = h.posOf(h.state().byId[m.actor]);
    return Math.hypot(p.x - m.stage.x, p.z - m.stage.z);
});

test('controller: a split called in the buy phase, a refusal, a change of call, movement, a death and the go', { timeout: 900000 }, async () => {
    const t = await open({ initScript: fakePad, initArg: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)' });
    const { page, errors, frames, evaluate, press, tap, hold } = t;
    await t.startMatch();
    assert.equal(await evaluate(() => matchMode.side), 'attack', 'the first half starts on attack');
    await evaluate(emptyFlashes);
    await evaluate(() => { window.__pings = 0; const p = tacticalEnhancements.triggerCrosshairPing.bind(tacticalEnhancements); tacticalEnhancements.triggerCrosshairPing = () => { window.__pings++; return p(); }; });

    // Tap D-pad right: the ping, as before. Hold it: the wheel, and no ping
    await tap(BTN.RIGHT);
    assert.equal(await evaluate(() => window.__pings), 1, 'a tap of D-pad right still pings');
    assert.equal(await evaluate(() => V30.playbook.isOpen()), false);
    await hold(BTN.RIGHT, 700);
    assert.equal(await evaluate(() => V30.playbook.isOpen()), true, 'holding D-pad right opens the playbook');
    assert.equal(await evaluate(() => window.__pings), 1, 'the hold does not ping');
    await shot(page, 'playbook-wheel-pad.png');

    // While it is open the trigger, A, B and Y belong to the wheel: nothing fires, buys, crouches or switches weapon
    const before = await evaluate(() => ({ ammo: game.weapons[game.activeWeapon].ammo, weapon: game.activeWeapon, creds: game.creds, crouch: !!characterController.isCrouching }));
    await hold(BTN.RT, 300);
    assert.deepEqual(await evaluate(() => ({ ammo: game.weapons[game.activeWeapon].ammo, weapon: game.activeWeapon, creds: game.creds, crouch: !!characterController.isCrouching })), before);
    assert.equal(await evaluate(() => game.buyMenuOpen), false);

    // D-pad right changes the site, left goes back; down to A SPLIT, A to call it
    await press(BTN.RIGHT);
    assert.equal(await t.selected(), 'B DEFAULT');
    await press(BTN.LEFT);
    assert.equal(await t.selected(), 'A DEFAULT');
    await press(BTN.DOWN);
    await press(BTN.DOWN);
    assert.equal(await t.selected(), 'A SPLIT');
    // Every refusal caption from here on, kept as it appears: a line leaves the screen after a few seconds
    await evaluate(() => {
        window.__refusals = [];
        const seen = new WeakSet();
        new MutationObserver(() => {
            for (const el of document.querySelectorAll('#v30-captions .v30-line[data-kind="refuse"]')) {
                if (!seen.has(el)) { seen.add(el); window.__refusals.push(el.textContent); }
            }
        }).observe(document.getElementById('ui-root'), { childList: true, subtree: true });
    });
    await press(BTN.A);
    assert.equal(await evaluate(() => V30.playbook.isOpen()), false, 'calling a play closes the wheel');
    assert.equal(await evaluate(() => !!game.keys.space), false, 'the A that called it did not jump');

    let call = await t.current();
    assert.equal(call.id, 'split:A');
    assert.equal(call.state, 'setup');
    assert.equal(call.mates.length, 4, 'every living teammate has a job');
    assert.equal(new Set(call.mates.map((m) => m.actor)).size, 4);
    assert.equal(new Set(call.mates.map((m) => m.group)).size, 2, 'two groups');
    const mainGroup = call.mates.filter((m) => m.group === 1), second = call.mates.filter((m) => m.group === 2);
    assert.ok(mainGroup.length && second.length);
    assert.ok(Math.hypot(mainGroup[0].stage.x - second[0].stage.x, mainGroup[0].stage.z - second[0].stage.z) > 8, 'the groups set up in different places');

    // The refusal carries the real reason, on the log, on the status panel and in the captions
    let log = await evaluate(() => V30.playbook.log());
    const refused = log[0].mates.flatMap((m) => m.utility).filter((u) => u.status === 'refused' && u.want === 'flash');
    assert.equal(refused.length, 1, 'the flash was refused');
    assert.ok(['used', 'money', 'save', 'kit'].includes(refused[0].code) && refused[0].reason.length > 8, JSON.stringify(refused[0]));
    await page.waitForFunction(() => V30.comms.history().some((h) => h.kind === 'refuse'), null, { timeout: 60000 });
    // The squad is drawn at random and another teammate may have to turn the smoke down too: the caption looked for is
    // the one from whoever turned down the flash
    const by = log[0].mates.find((m) => m.utility.some((u) => u.status === 'refused' && u.want === 'flash')).name;
    await page.waitForFunction(([name, why]) => window.__refusals.some((x) => x.startsWith(name) && x.toLowerCase().includes(why)),
        [by, refused[0].reason.toLowerCase().slice(0, 12)], { timeout: 60000 })
        .catch(async () => assert.fail('no caption gives the reason: ' + JSON.stringify(await evaluate(() => window.__refusals))));
    // And no teammate is captioned turning something down that the log does not hold
    const [captions, logged] = await evaluate(() => [window.__refusals, V30.playbook.log()[0].events.filter((e) => e.type === 'refuse')]);
    for (const line of captions) {
        assert.ok(logged.some((e) => line.startsWith(e.who) && line.toLowerCase().includes(e.text.replace(/^\w+: /, '').toLowerCase().slice(0, 12))),
            `"${line}" is not in the log: ${JSON.stringify(logged)}`);
    }
    assert.match(await evaluate(() => document.getElementById('v30-play').textContent), /A SPLIT[\s\S]*flash/);
    await shot(page, 'playbook-captions-buy.png');

    // Change the call: B execute
    await hold(BTN.RIGHT, 700);
    await press(BTN.RIGHT);
    await press(BTN.DOWN);
    assert.equal(await t.selected(), 'B EXECUTE');
    await press(BTN.A);
    call = await t.current();
    assert.equal(call.id, 'execute:B');
    assert.equal(call.site, 'B');
    log = await evaluate(() => V30.playbook.log());
    assert.deepEqual(log[0].plays.map((p) => p.id), ['split:A', 'execute:B']);
    assert.ok(log[0].events.some((e) => e.type === 'cancel' && /changed/.test(e.text)));
    assert.ok(log[0].events.every((e) => e.t < 0), 'buy-phase times are before the round went live');
    assert.equal(await evaluate(() => V25.ai.v30.state().team.blue.plan.site), 'B', 'Squad AI is told the site');

    // Live: the squad walks to where it was told to set up, and waits there for the play, not V25's own timing
    const start = await evaluate(distances);
    await t.goLive();
    const total = (d) => d.reduce((a, b) => a + b, 0);
    await page.waitForFunction(([d0]) => {
        const c = V30.playbook.current();
        if (!c) return true;
        const h = V25.ai.v30;
        const d = c.mates.reduce((s, m) => { const p = h.posOf(h.state().byId[m.actor]); return s + Math.hypot(p.x - m.stage.x, p.z - m.stage.z); }, 0);
        return d < d0 - 12;
    }, [total(start)], { timeout: 180000, polling: 200 });
    call = await t.current();
    assert.ok(call, 'the call is still running');
    assert.equal(call.state, 'setup');
    assert.equal(await evaluate(() => V25.ai.v30.state().team.blue.phase), 'setup', 'V25 holds its own go');

    // A teammate dies: they are dropped. The rest are put on their marks (walking there is covered above), and the
    // play goes without waiting for the dead one
    const dead = call.mates[0].actor;
    await evaluate((id) => {
        const s = V25.ai.v30.state(), a = s.byId[id];
        a.alive = false; a.hp = 0;
        for (const m of V30.playbook.current().mates) if (m.actor !== id) V25.ai.dev.place(m.actor, m.stage.x, m.stage.z);
    }, dead);
    await page.waitForFunction(() => { const c = V30.playbook.current(); return c && c.state === 'go'; }, null, { timeout: 180000, polling: 100 });
    log = await evaluate(() => V30.playbook.log());
    assert.ok(log[0].events.some((e) => e.type === 'death'), 'the death is on the log');
    assert.equal(log[0].go.by, 'ready');
    assert.equal(log[0].go.expected, 3, 'the dead teammate is not waited for');
    assert.equal(log[0].go.arrived, 3);
    assert.equal((await t.current()).mates.find((m) => m.actor === dead).status, 'down');
    assert.ok(log[0].events.filter((e) => e.type === 'arrive').length >= 3, 'arrival times are logged');
    await page.waitForFunction(() => V25.ai.v30.state().team.blue.phase === 'execute', null, { timeout: 60000 });
    await shot(page, 'playbook-go.png');

    // We lose: the log says how the round went against the plan
    await evaluate(() => matchMode.endRound(false, 'TEST ROUND LOST', performance.now()));
    await frames(3);
    log = await evaluate(() => V30.playbook.log());
    assert.deepEqual(log[0].result, { won: false, reason: 'TEST ROUND LOST' });
    assert.ok(typeof log[0].failure === 'string' && log[0].failure.length > 10, log[0].failure);
    assert.ok(log[0].mates.every((m) => m.utility.every((u) => u.status !== 'planned')), 'nothing is left open');
    assert.equal(await evaluate(() => V30.playbook.current()), null);
    assert.deepEqual(errors, []);
});

test('keyboard: open, call, go, fall back, mouse safety, captions and mute', { timeout: 900000 }, async () => {
    const t = await open();
    const { page, errors, frames, evaluate, key } = t;
    await t.startMatch();

    await key('Backquote');
    assert.equal(await evaluate(() => V30.playbook.isOpen()), true);
    await shot(page, 'playbook-wheel-key.png');
    // A click neither fires nor buys while the wheel is open; game keys the wheel does not use are swallowed
    const ammo = await evaluate(() => game.weapons[game.activeWeapon].ammo);
    // No real pointer lock for this click: CI's browser burns two CPUs while one is held, and the rest of the test crawls
    await evaluate(() => { for (const el of [document.body, renderer.domElement]) el.requestPointerLock = () => Promise.resolve(); });
    await page.mouse.click(40, 200);
    await key('KeyB');
    await frames(3);
    assert.equal(await evaluate(() => game.weapons[game.activeWeapon].ammo), ammo);
    assert.equal(await evaluate(() => game.buyMenuOpen), false);
    await key('Escape');
    assert.equal(await evaluate(() => V30.playbook.isOpen()), false);
    assert.equal(await evaluate(() => mainMenu.open), false, 'Esc closed the wheel, not the match');

    // Digit 2 calls the execute; 5 arms the go for the barriers
    await key('Backquote');
    await key('Digit2');
    assert.equal((await t.current()).id, 'execute:A');
    await key('Digit5');
    assert.equal((await t.current()).armed, true);
    assert.equal((await t.current()).state, 'setup');
    await t.goLive();
    // The waits below can outlast a round on a slow machine (its clock, a plant or a wipe ends it, and the wheel does
    // not open between rounds): hold this one open
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; matchMode.endRound = () => {}; });
    // What is tested from here is what the keys do to the squad's call. A fight can take that call away at any moment (two
    // teammates down before a go and the squad falls back by itself, then leaves for the other site), so there is none:
    // the other team is taken off the field through the damage path
    await evaluate(() => { for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso'); });
    await page.waitForFunction(() => { const c = V30.playbook.current(); return c && c.state === 'go'; }, null, { timeout: 60000, polling: 50 });
    // With the squad order wheel up (L), 6 is its ROTATE order, not the play's fall back
    await key('KeyL');
    assert.equal(await evaluate(() => V25.ai.v30.state().wheel), true);
    await key('Digit6');
    assert.equal(await evaluate(() => V25.ai.v30.state().wheel), false);
    assert.equal((await t.current()).state, 'go', 'the order wheel took the key');
    let log = await evaluate(() => V30.playbook.log());
    assert.equal(log[0].go.by, 'player');
    assert.ok(log[0].go.at >= 0 && log[0].go.arrived < log[0].go.expected, 'went before anyone could be in position, and says so');

    // 6 falls back; the squad regroups and V25 takes it on to the other site
    const fell = await t.fallBack();
    assert.equal(fell.atKey, 'fallback');
    assert.ok(fell.later === 'fallback' || fell.away.every((d) => d <= 6), `the fall back lasts 6.5 s: ${JSON.stringify(fell)}`);
    await page.waitForFunction(() => V30.playbook.current() && V30.playbook.current().state === 'done', null, { timeout: 120000, polling: 200 });
    assert.equal(await evaluate(() => V25.ai.v30.state().team.blue.plan.site), 'B');
    log = await evaluate(() => V30.playbook.log());
    assert.equal(log[0].fallback.reason, 'you called it');

    // A new call mid-round: the squad is turned round, V25 waits for it again and they head for the new marks.
    // A call has until 15 s before the round's time is up to be carried out, counted in real time from the barriers, and a
    // teammate who has hardly moved in 6 s is given up on, while one frame moves the squad on by at most 66 ms of game
    // time. On a slow machine both have happened a few frames after the call. So the barriers are announced again as 3 is
    // pressed, which starts the count anew, and the rest is done as the key is handled, before another frame: the call is
    // read, the simulation runs 4 s of game time by itself, and the call is read once more after one tick of its own (which
    // would drop it, send it or call it off, if anything were going to)
    await key('Backquote');
    await evaluate(() => {
        window.addEventListener('keydown', () => V30.emit('roundLive', { mode: matchMode, now: performance.now() }), { once: true, capture: true });
        window.addEventListener('keydown', () => {
            const c = V30.playbook.current(), h = V25.ai.v30, phase = h.state().team.blue.phase;
            const total = () => c.mates.reduce((s, m) => { const p = h.posOf(h.state().byId[m.actor]); return s + Math.hypot(p.x - m.stage.x, p.z - m.stage.z); }, 0);
            const before = total();
            V25.ai.dev.fast(4000);
            window.__again = { id: c.id, state: c.state, phase, before: Math.round(before), after: Math.round(total()) };
            V30.emit('frame', { now: performance.now(), delta: 0 });
            const d = V30.playbook.current();
            window.__again.ticked = d && { id: d.id, state: d.state, phase: h.state().team.blue.phase };
        }, { once: true });
    });
    await key('Digit3');
    const again = await evaluate(() => window.__again);
    assert.equal(again.id, 'split:A');
    assert.equal(again.state, 'setup');
    assert.equal(again.phase, 'setup');
    assert.deepEqual(again.ticked, { id: 'split:A', state: 'setup', phase: 'setup' }, 'the call outlives a tick');
    assert.ok(again.after < again.before - 8, `they head for the new marks: ${again.before} m to go, ${again.after} m 4 s on`);
    log = await evaluate(() => V30.playbook.log());
    assert.deepEqual(log[0].plays.map((p) => p.id), ['execute:A', 'split:A']);
    assert.ok(log[0].plays[1].at >= 0, 'called after the round went live');

    // Captions and mute, from the wheel's COMMS tab. Nothing is spoken unless asked for
    assert.equal(await evaluate(() => game.userSettings.v30Speech), 'off');
    await evaluate(() => V30.comms.hush());
    const mate = await evaluate(() => { const a = V25.ai.v30.state().blue.find((x) => x.kind === 'ally'); return a.name.replace(/ \[AI\]$/, ''); });
    await key('Backquote');
    await key('BracketLeft');   // PLAYS -> COMMS
    const items = () => evaluate(() => Array.from(document.querySelectorAll('#v30-wheel .v30-item b')).map((b) => b.textContent));
    let list = await items();
    assert.equal(list[0], 'CAPTIONS: ALL');
    await key('Digit' + (list.indexOf('MUTE ' + mate.toUpperCase()) + 1));
    assert.ok((await items()).includes('UNMUTE ' + mate.toUpperCase()));
    await key('Escape');
    // A caption goes after 5.2 s, which three slow frames can outlast: lines are collected as they are put up
    await evaluate((name) => {
        window.__shown = [];
        new MutationObserver((changes) => { for (const c of changes) for (const n of c.addedNodes) if (n.nodeType === 1 && n.classList.contains('v30-line')) window.__shown.push(n.textContent); })
            .observe(document.getElementById('ui-root'), { childList: true, subtree: true });
        const a = V25.ai.v30.state().blue.find((x) => x.name.indexOf(name) === 0);
        V30.comms.say({ who: a, text: 'muted line', kind: 'info', priority: 2 });
        V30.comms.say({ who: 'YOU', text: 'heard line', kind: 'info', priority: 2 });
    }, mate);
    await frames(3);
    const shown = await evaluate(() => window.__shown);
    assert.ok(shown.some((l) => l.includes('heard line')) && !shown.some((l) => l.includes('muted line')), JSON.stringify(shown));

    await key('Backquote');
    await key('BracketLeft');
    await key('Digit1');   // captions: important only
    await key('Digit1');   // captions: off
    assert.equal(await evaluate(() => V30.comms.captions()), 'off');
    await key('Escape');
    await evaluate(() => V30.comms.say({ who: 'YOU', text: 'silent line', priority: 3 }));
    await frames(3);
    assert.deepEqual(await t.lines(), [], 'captions off shows nothing');
    assert.equal(await evaluate(() => V30.comms.history().some((h) => h.text === 'silent line')), true);
    await evaluate(() => V30.comms.captions('all'));

    // The other team is only heard on a public line; V25 lines are restyled, never dropped, without using V25's random stream
    const rules = await evaluate(() => {
        const red = V25.ai.v30.state().red[0], blue = V25.ai.v30.state().blue.find((x) => x.kind === 'ally');
        return {
            hidden: V30.comms.say({ who: red, text: 'we are all B', priority: 2 }),
            open: V30.comms.say({ who: red, text: 'good luck', priority: 0, public: true }),
            spot: V30.filter('v25.callout', 'ENEMY A MAIN', { a: blue, kind: 'spot' }),
            death: V30.filter('v25.callout', 'Rook [AI] DOWN — ENEMY B SITE', { a: blue, kind: 'death' }),
            plan: V30.filter('v25.callout', 'ROTATING B', { a: blue, kind: 'plan' }),
            enemy: V30.filter('v25.callout', 'ENEMY A MAIN', { a: red, kind: 'spot' }),
            styles: [V30.comms.styleOf(blue), V30.comms.styleOf(blue), V30.comms.styleOf({ name: 'Somebody' })]
        };
    });
    assert.equal(rules.hidden, false);
    assert.equal(rules.open, true);
    assert.match(rules.spot, /A main/);
    assert.match(rules.death, /Rook/);
    assert.match(rules.death, /B site/);
    assert.doesNotMatch(rules.death, /\[AI\]/);
    // A plan call is in its caller's voice too (it was 'Rotating B' from everyone, the fault an audit found)
    const turn = { terse: 'Rotating B.', calm: "Okay, we're rotating B.", hype: 'Rotate B, move!', methodical: 'Rotating to B now.', dry: 'B it is. Rotating.' };
    assert.equal(rules.plan, turn[rules.styles[0]]);
    assert.equal(rules.enemy, 'ENEMY A MAIN', 'the other team\'s calls are not touched');
    assert.equal(rules.styles[0], rules.styles[1]);
    assert.deepEqual(errors, []);
});

test('a job can name a teammate: picked with a controller, kept at the call, and a reason when it cannot be', { timeout: 900000 }, async () => {
    const t = await open({ initScript: fakePad, initArg: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)' });
    const { page, errors, frames, evaluate, press } = t;
    // A career on trial, for its squad's lasting identities; the match itself is a quick one, without that squad
    const squad = await evaluate(() => {
        V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
        V30.career.accept(V30.career.offers().find((o) => o.role === 'starter').id);
        return V30.career.relations().filter((r) => r.teammate).map((r) => ({ id: r.id, name: r.name }));
    });
    assert.ok(squad.length >= 4, JSON.stringify(squad));
    await t.startMatch();
    const seats = await evaluate(() => V25.ai.v30.state().blue.filter((a) => a.kind !== 'player').map((a) => ({ id: a.id, name: a.name.replace(/ \[AI\]$/, '') })));
    assert.equal(seats.length, 4);

    // The editor, from the pause menu: A on the WHO stepper walks the choices and keeps the focus on the button
    await evaluate(() => { mainMenu.show('pause'); });
    await frames(2);
    await page.click('#main-menu [data-act="playbook"]');
    await frames(2);
    await page.click('#v30-view-playbook [data-do="load"]');
    await frames(2);
    const who = () => evaluate(() => document.querySelector('#v30-view-playbook [data-f="who"][data-i="0"][data-step="1"]').parentNode.querySelector('b').textContent);
    assert.equal(await who(), 'BEST FIT');
    await evaluate(() => gamepadController.setNavFocus(document.querySelector('#v30-view-playbook [data-f="who"][data-i="0"][data-step="1"]')));
    const seen = [], want = `SEAT 3 · ${seats[2].name}`.toUpperCase();
    for (let i = 0; i < squad.length + 8 && (await who()) !== want; i++) { await press(BTN.A); seen.push(await who()); }
    assert.equal(await who(), want, seen.join(' | '));
    for (const m of squad) assert.ok(seen.includes(m.name.toUpperCase()), `the career squad is offered: ${m.name} in ${seen.join(' | ')}`);
    assert.ok(await evaluate(() => { const f = gamepadController.navFocus; return !!f && f.isConnected && f.dataset.f === 'who' && f.dataset.i === '0'; }), 'the focus stays on the stepper');
    assert.match(await evaluate(() => document.querySelector('#v30-view-playbook canvas.v30-map').getAttribute('aria-label')), new RegExp(`teammate 1, ${seats[2].name},`));
    await shot(page, 'playbook-who.png');
    await page.click('#v30-view-playbook [data-do="save"]');
    let saved = await evaluate(() => V30.playbook.saved()[0]);
    assert.deepEqual(saved.roles[0].who, { seat: 3, name: seats[2].name });
    assert.ok(saved.roles.slice(1).every((r) => !('who' in r)), 'the other jobs are as before');
    await evaluate(() => mainMenu.hide());

    // The call gives the job to that teammate
    let r = await evaluate(() => V30.playbook.call('save:0'));
    assert.equal(r.ok, true, r.reason);
    assert.deepEqual(r.stoodIn, []);
    assert.equal((await t.current()).mates[0].actor, seats[2].id);

    // By roster identity: not in this match, then (the same identity on a teammate) honoured
    const byId = JSON.parse(JSON.stringify(saved));
    byId.roles[0].who = { id: squad[0].id, name: squad[0].name };
    r = await evaluate((d) => V30.playbook.call(d), byId);
    assert.deepEqual(r.stoodIn.map((x) => [x.job, x.reason]), [[0, `${squad[0].name} is not in this match`]]);
    assert.equal((await t.current()).mates.length, 4, 'somebody else has the job');
    await evaluate(([id, pid]) => { V25.ai.v30.state().byId[id].playerId = pid; }, [seats[3].id, squad[0].id]);
    r = await evaluate((d) => V30.playbook.call(d), byId);
    assert.deepEqual(r.stoodIn, []);
    assert.equal((await t.current()).mates[0].actor, seats[3].id);

    // Named twice, and named while down: the reason is stated, on the radio and on the log, and the job still goes out
    const two = JSON.parse(JSON.stringify(saved));
    two.roles[1].who = { seat: 3 };
    two.roles[2].who = { seat: 2 };
    assert.ok((await evaluate((d) => V30.playbook.validate(d), two)).warnings.some((w) => /Job 2: seat 3 already has a job/.test(w)));
    await evaluate((id) => { const a = V25.ai.v30.state().byId[id]; a.alive = false; a.hp = 0; }, seats[1].id);
    r = await evaluate((d) => V30.playbook.call(d), two);
    assert.equal(r.ok, true, r.reason);
    assert.deepEqual(r.stoodIn.map((x) => [x.job, x.reason]), [[1, `${seats[2].name} already has a job`], [2, `${seats[1].name} is down`]]);
    const call = await t.current();
    assert.deepEqual(call.mates.map((m) => m.actor).sort(), [seats[0].id, seats[2].id, seats[3].id].sort(), 'every living teammate has one job');
    assert.equal(call.mates[0].actor, seats[2].id);
    const log = await evaluate(() => V30.playbook.log()[0]);
    assert.ok(log.events.some((e) => e.type === 'swap' && e.text.startsWith(`${seats[1].name} is down: `)), JSON.stringify(log.events.filter((e) => e.type === 'swap')));
    await page.waitForFunction((n) => V30.comms.history().some((h) => h.text.includes(`${n} is down`) || h.text.includes(`${n} is down`.toLowerCase())), seats[1].name, { timeout: 60000 });

    // A play saved before jobs could name anybody loads as it did, and a name that makes no sense is dropped
    const old = JSON.parse(JSON.stringify(saved));
    delete old.roles[0].who;
    old.roles[1].who = { seat: 9 };
    old.roles[2].who = { id: 7 };
    old.roles[3].who = 'Vex';
    assert.equal((await evaluate((d) => V30.playbook.save(1, d), old)).ok, true);
    saved = await evaluate(() => V30.playbook.saved()[1]);
    assert.ok(saved.roles.every((x) => !('who' in x)), JSON.stringify(saved.roles));
    r = await evaluate(() => V30.playbook.call('save:1'));
    assert.deepEqual([r.ok, r.stoodIn], [true, []]);
    assert.deepEqual(errors, []);
});

test('utility is really thrown, a wrong kit is refused, and saved plays persist through the editor', { timeout: 900000 }, async () => {
    const t = await open();
    const { page, errors, frames, evaluate, key } = t;
    await t.startMatch();

    // A play whose one job asks for utility this squad does carry, and one asking for something nobody carries
    const plan = await evaluate(() => {
        const bots = V25.ai.v30.state().blue.filter((a) => a.kind === 'ally');
        const kinds = { smoke: /smoke|cage|cove|toxic_wall|water_wall|twin_wall|cascade_wall|moving_wall/, flash: /flash|leer|paranoia|dizzy/, recon: /recon|suppress_knife|emp_drone|prowler/,
            wall: /wall|barrier/, molly: /molly|nanoswarm|mosh|slow_orb|hinder|razorvine|chokehold|shock_bolt|cluster|pulse_nade|aftershock|fault|concuss|salvo|nova|vulnerable|decay|seize|gravity|gravnet/ };
        const carried = Object.keys(kinds).filter((k) => bots.some((a) => ['c', 'q', 'e'].some((s) => kinds[k].test(a.kit[s].kind))));
        // Give that teammate a charge whatever the pistol round left them
        const have = carried[0];
        for (const a of bots) for (const s of ['c', 'q', 'e']) if (kinds[have].test(a.kit[s].kind)) a.kit[s].charges = Math.max(1, a.kit[s].charges);
        const md = V30.playbook._map(), near = md.callouts.slice().sort((x, y) => Math.hypot(x.x - md.sites.A.main.x, x.z - md.sites.A.main.z) - Math.hypot(y.x - md.sites.A.main.x, y.z - md.sites.A.main.z))[0];
        const draft = { name: 'TEST PLAY', map: game.mapPreset, side: 'attack', site: 'A', mode: 'call', deadline: 60, fallback: 'other',
            roles: [{ role: 'support', via: '', stage: near.name, util: have, target: 'entrance', when: 'go' }] };
        return { draft, have, missing: Object.keys(kinds).find((k) => !carried.includes(k)) || null };
    });
    let r = await evaluate((d) => V30.playbook.call(d), plan.draft);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.refusals, [], 'the carried utility is accepted');
    assert.equal(await evaluate(() => V30.playbook.current().mates.length), 1);
    await t.goLive();
    // Charges of the slot the play holds (the bot may spend its other abilities on its own)
    const charges = () => evaluate(() => {
        const m = V30.playbook.current().mates[0], a = V25.ai.v30.state().byId[m.actor];
        return Object.fromEntries(['c', 'q', 'e'].map((s) => [a.kit[s].name, a.kit[s].charges]));
    });
    const had = await charges();
    await evaluate(() => { const m = V30.playbook.current().mates[0]; V25.ai.dev.place(m.actor, m.stage.x, m.stage.z); });
    await page.waitForFunction(() => V30.playbook.current().mates[0].arrived, null, { timeout: 120000, polling: 100 });
    assert.equal((await evaluate(() => V30.playbook.go())).ok, true);
    await page.waitForFunction(() => V30.playbook.log()[0].mates[0].utility[0].status !== 'planned', null, { timeout: 120000, polling: 100 });
    const used = await evaluate(() => V30.playbook.log()[0].mates[0].utility[0]);
    assert.equal(used.status, 'used', JSON.stringify(used));
    assert.ok(used.at >= 0);
    assert.equal((await charges())[used.ability], had[used.ability] - 1, `the ${used.ability} charge was spent`);

    if (plan.missing) {
        const draft = Object.assign({}, plan.draft, { name: 'WRONG KIT', roles: [Object.assign({}, plan.draft.roles[0], { util: plan.missing })] });
        r = await evaluate((d) => V30.playbook.call(d), draft);
        assert.equal(r.refusals.length, 1);
        assert.equal(r.refusals[0].code, 'kit', JSON.stringify(r.refusals[0]));
        assert.match(r.refusals[0].text, new RegExp(plan.missing));
    }
    assert.deepEqual(await evaluate(() => V30.playbook.call('stack:A')), { ok: false, reason: 'that is a defence play', acks: [], refusals: [] });

    // The editor: a main-menu view. Start from a preset, save it, and it is there after a reload
    await evaluate(() => { mainMenu.show('pause'); });
    await frames(2);
    await page.click('#main-menu [data-act="playbook"]');
    await frames(2);
    await page.click('#v30-view-playbook [data-do="load"]');
    await frames(2);
    await page.fill('#v30-view-playbook input', '');
    await page.click('#v30-view-playbook [data-do="save"]');
    assert.match(await evaluate(() => document.getElementById('v30-view-playbook').textContent), /Give the play a name/);
    await page.fill('#v30-view-playbook input', 'Our Split');
    await page.click('#v30-view-playbook [data-f="deadline"][data-step="1"]');
    await page.click('#v30-view-playbook [data-f="stage"][data-i="0"][data-step="1"]');
    await page.click('#v30-view-playbook [data-do="save"]');
    assert.match(await evaluate(() => document.getElementById('v30-view-playbook').textContent), /Saved to slot 1/);
    await shot(page, 'playbook-editor.png');
    const saved = await evaluate(() => V30.playbook.saved());
    assert.equal(saved[0].name, 'Our Split');
    assert.equal(saved.filter(Boolean).length, 1);

    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 180000 });
    assert.deepEqual(await evaluate(() => V30.playbook.saved()), saved, 'save slots survive a reload');
    assert.ok(await evaluate(() => V30.playbook.plays('attack').some((p) => p.id === 'save:0' && p.name === 'Our Split')));
    assert.deepEqual(errors, []);
});

test('every match map has valid presets for both sides', { timeout: 600000 }, async () => {
    const t = await open();
    const { errors, evaluate } = t;
    await t.startMatch();
    const report = await evaluate(() => {
        const out = [];
        for (const id of Object.keys(MAP_PRESETS)) {
            tacticalDirector.cycleMapPreset(id);
            const sites = siteKeys(), list = V30.playbook.plays(undefined, id).filter((p) => !p.custom);
            for (const side of ['attack', 'defend']) {
                for (const p of list.filter((x) => x.side === side)) {
                    const draft = V30.playbook.draftFrom(p.id, side);
                    const v = draft ? V30.playbook.validate(draft) : { ok: false, errors: ['no draft'] };
                    if (!v.ok) out.push(`${id} ${side} ${p.id}: ${v.errors.join('; ')}`);
                }
            }
            const types = (side) => [...new Set(list.filter((x) => x.side === side).map((x) => x.type))].sort().join(' ');
            const md = V30.playbook._map();
            for (const k of sites) if (!md.sites[k].flank) out.push(`${id} ${k}: no second way in`);
            if (types('attack') !== 'default execute fake rush split') out.push(`${id} attack: ${types('attack')}`);
            if (types('defend') !== 'default retake stack') out.push(`${id} defend: ${types('defend')}`);
            if (list.length !== sites.length * 5 + sites.length * 2 + 1) out.push(`${id}: ${list.length} plays`);
        }
        return { maps: Object.keys(MAP_PRESETS).length, out };
    });
    assert.ok(report.maps >= 7);
    assert.deepEqual(report.out, []);
    assert.deepEqual(errors, []);
});

test('defence: a stack sets up on its site, and a retake waits back and goes in after the plant', { timeout: 900000 }, async () => {
    const t = await open();
    const { page, errors, frames, evaluate, key } = t;
    await t.startMatch();
    // Sides swap after one round here, so round two is on defence
    await evaluate(() => { matchMode.cfg = Object.assign({}, matchMode.cfg, { halfRounds: 1 }); });
    await t.goLive();
    await evaluate(() => matchMode.endRound(true, 'TEST ROUND WON', performance.now()));
    await page.waitForFunction(() => matchMode.round === 2 && matchMode.phase === 'buy', null, { timeout: 120000 });
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 240000; });
    await frames(2);
    assert.equal(await evaluate(() => matchMode.side), 'defend');

    await key('Backquote');
    const items = await evaluate(() => Array.from(document.querySelectorAll('#v30-wheel .v30-item b')).map((b) => b.textContent));
    assert.deepEqual(items, ['DEFAULT HOLD', 'A STACK', 'A RETAKE']);
    await key('Digit2');
    let call = await t.current();
    assert.equal(call.id, 'stack:A');
    assert.ok(call.mates.length === 4 && call.mates.every((m) => m.role));
    assert.ok(await evaluate(() => V30.playbook.current().mates.every((m) => V25.ai.v30.state().byId[m.actor].home === 'A')));
    const total = async () => (await evaluate(distances)).reduce((a, b) => a + b, 0);
    const d0 = await total();
    await t.goLive();
    // Held open: the walk, the throws and the retake below take dozens of rendered frames, which on a slow runner
    // outlast the 100 s round
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });
    await page.waitForFunction((d0) => {
        const c = V30.playbook.current(), h = V25.ai.v30;
        return !c || c.mates.reduce((s, m) => { const p = h.posOf(h.state().byId[m.actor]); return s + Math.hypot(p.x - m.stage.x, p.z - m.stage.z); }, 0) < d0 - 8;
    }, d0, { timeout: 180000, polling: 200 });
    assert.equal(await evaluate(() => V30.playbook.go().ok), true);
    await page.waitForFunction(() => V30.playbook.log(2).mates.every((m) => m.utility.every((u) => u.status !== 'planned')), null, { timeout: 180000, polling: 200 });

    // Retake: hold back from the site until the plant, then go in together
    let r = await evaluate(() => V30.playbook.call('retake:A'));
    assert.equal(r.ok, true, r.reason);
    call = await t.current();
    assert.equal(call.state, 'setup');
    const site = await evaluate(() => { const s = tacticalDirector.spikeSites.A.pos; return { x: s.x, z: s.z }; });
    assert.ok(call.mates.every((m) => Math.hypot(m.stage.x - site.x, m.stage.z - site.z) > 8), 'the gather point is off the site');
    await evaluate(() => { for (const m of V30.playbook.current().mates) V25.ai.dev.place(m.actor, m.stage.x, m.stage.z); });
    await page.waitForFunction(() => V30.playbook.current().ready, null, { timeout: 120000, polling: 100 });
    assert.equal((await t.current()).state, 'setup', 'no go before the plant');
    await evaluate(() => tacticalDirector.completeSpikePlant(performance.now(), 'A'));
    await page.waitForFunction(() => V30.playbook.current().state === 'go', null, { timeout: 180000, polling: 100 });
    const log = await evaluate(() => V30.playbook.log(2));
    assert.ok(log.go && log.go.arrived >= 1, JSON.stringify(log.go));
    assert.deepEqual(log.plays.map((p) => p.id), ['stack:A', 'retake:A']);
    await page.waitForFunction(() => V25.ai.v30.state().team.blue.phase === 'retakeGo', null, { timeout: 120000 });
    assert.equal(await evaluate(() => V30.playbook.call('stack:A').ok), true, 'a defence call is still allowed after the plant');
    assert.deepEqual(errors, []);
});

// V25's lines: [kind, as V25 writes it, what every voice must still say]
const V25_SAYS = [
    ['ack', 'FOLLOWING', ['follow']], ['ack', 'HOLDING', ['holding']], ['ack', 'COMING TO YOU', ['coming|on my way|regrouping']],
    ['ack', 'PUSHING', ['push']], ['ack', 'HOLDING THAT', ['that']], ['ack', 'FALLING BACK', ['falling back']], ['ack', 'WATCHING FLANK', ['flank']],
    ['ack', 'SMOKE ON THE WAY', ['smoke']], ['ack', 'UTILITY OUT', ['util']], ['ack', 'NO SMOKES LEFT', ['smoke', 'no |out of|gone']],
    ['ack', 'NO UTILITY LEFT', ['util', 'no |out of|gone']], ['ack', 'ROTATING B', ['rotat', '\\bB\\b']], ['req', 'FLASH ME IN', ['flash']],
    ['plan', 'STACKED A — ROTATING B', ['stacked|packed', '\\bA\\b', '\\bB\\b']], ['plan', 'EXECUTE B — GO!', ['execut', '\\bB\\b', 'go']],
    ['plan', 'RETAKE A TOGETHER', ['retake', '\\bA\\b', 'together|group']], ['spike', 'SPIKE DOWN A MAIN', ['spike', 'A main']],
    ['plan', 'RETAKE A NOW', ['retake', '\\bA\\b', 'now|go']], ['ack', "CAN'T: OUT OF RANGE", ['out of range']],
    ['spike', 'GOT THE SPIKE', ['spike']], ['ult', 'REWINDING TO ANCHOR!', ['rewind|anchor']], ['ult', 'Rook [AI]: NOT DEAD YET!', ['not dead yet']],
    ['ult', 'RUN IT BACK IS UP!', ['run(ning)? it back']], ['ult', 'RESURRECTED Rook [AI]!', ['Rook']], ['ult', 'SELF-REVIVE UP!', ['self-revive']],
    ['ult', 'NULL/CMD — SUPPRESSING AREA!', ['Null/Cmd', 'suppress']], ['ult', 'SEEKERS — TRACKING ENEMIES!', ['Seekers', 'track']],
    ['ult', 'EMPRESS ACTIVATED!', ['Empress']], ['ult', 'FROM THE SHADOWS REPOSITION!', ['From The Shadows']], ['ult', "VIPER'S PIT DEPLOYED!", ["Viper's Pit"]],
    ['ult', 'ORBITAL STRIKE ON B SITE!', ['Orbital Strike', 'B site']], ['ult', 'TOUR DE FORCE!', ['Tour De Force']],
    ['util', 'SKY SMOKE A SITE', ['Sky Smoke', 'A site']], ['util', 'CURVEBALL COMING!', ['Curveball']], ['util', 'POST-DEATH RUSE', ['Ruse']],
    ['util', 'HEALING YOU', ['heal', '\\byou\\b']], ['util', 'HEALING Rook [AI]', ['heal', 'Rook']], ['util', 'DEVOURING SOUL', ['soul|devour']],
    ['util', 'DISMISSING OUT', ['dismiss']], ['util', 'DOUBLE TAP SHIELD UP', ['Double Tap shield']], ['util', 'GATECRASH SNAP BACK', ['Gatecrash', 'back|return']],
    ['util', 'LEER ACTIVE', ['Leer']], ['util', 'TRADEMARK DEPLOYED', ['Trademark']], ['util', 'GATECRASH!', ['Gatecrash']],
    ['info', 'GRABBED ULT ORB', ['orb']], ['info', 'RECON BOLT: 2 A SITE', ['Recon Bolt', '\\b2\\b', 'A site']], ['info', 'TRAPWIRE TRIGGERED B MAIN', ['Trapwire', 'B main', '^(my )?Trapwire (tripped|went off|triggered|caught someone)']],
    // the buy phase's lines, which V25 puts on its HUD without a callout
    ['buy', "CAN'T AFFORD DROP FOR Vandal Rifle", ['Vandal Rifle', "can't|not enough|what money"]],
    ['buy', 'DROPPED YOU Vandal Rifle (-¤2900)', ['Vandal Rifle', '-¤2900']], ['buy', 'THANKS FOR THE Vandal Rifle!', ['Vandal Rifle', 'thank|cheers']]
];
// The phrases that name an ability: [kind, what a line about that name n must say]. The device in 'tripped' caught an
// enemy: it is what acted, never what was hit
const ABILITY_PHRASES = [
    ['at', () => /B site/], ['shown', () => /\b2\b.*B site/], ['placed', () => /\bset\b|place|\bout\b|deployed/],
    ['coming', () => /coming|on (the|its) way|inbound/], ['on', () => /\bon\b|\bup\b|activated/], ['snap', () => /\bback\b|returning/i],
    ['use', (n) => new RegExp(n)], ['suppress', () => /suppress/i], ['track', () => /tracking/], ['moving', () => /moving|reposition|off i go/i],
    ['tripped', (n) => new RegExp(`^(My )?${n} (tripped|went off|triggered|caught someone)\\b.*B site`)]
];
// A verb that would have to agree with the name before it, written out or joined to it (the name ready for a RegExp)
const AGREEING = "('s|'re|'ve| (are|were|have|do|isn't|aren't|wasn't|weren't|hasn't|haven't|doesn't|don't|[a-z]+s))\\b";

test('radio: V25\'s own lines come in the speaker\'s voice with the same facts and priority', { timeout: 600000 }, async () => {
    const t = await open();
    const { page, evaluate, errors } = t;
    const said = await evaluate((lines) => {
        // One teammate of each voice (without career traits it comes from the name)
        const who = {};
        for (let i = 0; i < 500 && Object.keys(who).length < 5; i++) {
            const a = { id: 9000 + i, name: 'N' + i, team: 'blue' };
            who[V30.comms.styleOf(a)] = who[V30.comms.styleOf(a)] || a;
        }
        return ['terse', 'calm', 'hype', 'methodical', 'dry'].map((style) => lines.map(([kind, text]) => {
            if (kind !== 'buy') return V30.filter('v25.callout', text, { a: who[style], kind });
            V30.claim('v25.hudCall', { from: who[style], text });
            return V30.comms.history().pop().text;
        }));
    }, V25_SAYS);
    V25_SAYS.forEach(([, text, facts], i) => {
        const voices = said.map((list) => list[i]);
        assert.equal(new Set(voices).size, 5, `${text}: five voices, ${JSON.stringify(voices)}`);
        for (const line of voices) {
            for (const f of facts) assert.match(line, new RegExp(f, 'i'), `${text} -> ${line}`);
            assert.doesNotMatch(line, /\[AI\]|[{}]|undefined/, `${text} -> ${line}`);
            assert.notEqual(line, text);
            assert.ok(line.length <= 50, `short enough for the caption box: ${line}`);
        }
    });
    // In one voice, two different lines never read the same
    for (const list of said) assert.equal(new Set(list).size, list.length, JSON.stringify(list));

    // Every ability name in every phrase that names one, in every voice
    const named = await evaluate((kinds) => {
        const who = {};
        for (let i = 0; i < 500 && Object.keys(who).length < 5; i++) {
            const a = { id: 9000 + i, name: 'N' + i, team: 'blue' };
            who[V30.comms.styleOf(a)] = who[V30.comms.styleOf(a)] || a;
        }
        const names = new Set(Object.values(AGENT_DEFS).flatMap((d) => Object.values(d.abilities).map((x) => x.name)));
        return Array.from(names, (name) => {
            const what = name.toLowerCase().replace(/(^|[\s/-])([a-z])/g, (_, p, c) => p + c.toUpperCase());
            return { what, lines: kinds.map((kind) => ['terse', 'calm', 'hype', 'methodical', 'dry']
                .map((style) => V30.comms.phrase(who[style], kind, { what, zone: 'B site', n: '2' }))) };
        });
    }, ABILITY_PHRASES.map(([kind]) => kind));
    assert.ok(named.length >= 100, `${named.length} ability names`);
    for (const plural of ['Seekers', 'Hot Hands', 'Paint Shells', 'Convergent Paths']) assert.ok(named.some((x) => x.what === plural), plural);
    for (const { what, lines } of named) {
        const esc = what.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        ABILITY_PHRASES.forEach(([kind, means], i) => {
            assert.equal(new Set(lines[i]).size, 5, `${kind}: five voices, ${JSON.stringify(lines[i])}`);
            for (const line of lines[i]) {
                assert.match(line, new RegExp(esc), `${kind} ${what}: ${line}`);
                assert.match(line, means(esc), `keeps what V25 said, ${kind}: ${line}`);
                // No verb has to agree with the name, so a plural one (Seekers, Paint Shells) reads right too
                assert.doesNotMatch(line, new RegExp(`${esc}('s| [a-z]+s)\\b`), `${kind}: ${line}`);
                assert.doesNotMatch(line, new RegExp(esc + AGREEING), `${kind}: ${line}`);
                assert.doesNotMatch(line, /[{}]|undefined/, `${kind}: ${line}`);
                assert.ok(line.length <= 50, `short enough for the caption box: ${line}`);
            }
        });
    }

    // Through a real match: the answer to a squad order, in its speaker's voice, at an acknowledgement's priority.
    // The squad's calls are delivered once the round is live
    await t.startMatch();
    await t.goLive();
    // The playbook's reasons for a refusal go out in the 'refuse' phrase. Two that name an ability, as the real code gives
    // them, for a smoke with a plural name that one teammate alone carries:
    // first while it recharges, then while a called play holds its only charge
    const refused = await evaluate(() => {
        const bots = V25.ai.v30.state().blue.filter((a) => a.kind === 'ally');
        const smokes = /smoke|cage|cove|toxic_wall|water_wall|twin_wall|cascade_wall|moving_wall/;
        for (const a of bots) for (const s of ['c', 'q', 'e']) if (smokes.test(a.kit[s].kind)) a.kit[s].kind = 'none';
        const ab = bots[0].kit.q;
        Object.assign(ab, { kind: 'smoke', name: 'PAINT SHELLS', charges: 1, readyAt: performance.now() + 600000 });
        const cooling = V30.playbook.order('smoke');
        ab.readyAt = 0;
        const md = V30.playbook._map();
        const call = V30.playbook.call({ name: 'HOLD THE SMOKE', map: game.mapPreset, side: matchMode.side, site: 'A', mode: 'call', deadline: 60, fallback: 'hold',
            roles: [{ role: 'support', via: '', stage: md.callouts[0].name, util: 'smoke', target: 'entrance', when: 'go' }] });
        const held = V30.playbook.order('smoke');
        V30.playbook.cancel();
        return { reasons: [cooling.reason, held.reason], call: { ok: call.ok, reason: call.reason, refusals: call.refusals },
            radio: V30.comms.history().filter((h) => h.kind === 'refuse').map((h) => h.text) };
    });
    assert.equal(refused.call.ok, true, JSON.stringify(refused.call));
    assert.deepEqual(refused.call.refusals, [], 'the play holds the charge');
    assert.match(refused.reasons[0], /recharg.*PAINT SHELLS|PAINT SHELLS.*recharg/, JSON.stringify(refused));
    assert.match(refused.reasons[1], /(promised|spoken for).*PAINT SHELLS|PAINT SHELLS.*(promised|spoken for)/, JSON.stringify(refused));
    assert.equal(refused.radio.length, 2, JSON.stringify(refused));
    const voiced = await evaluate((reasons) => {
        const who = {};
        for (let i = 0; i < 500 && Object.keys(who).length < 5; i++) {
            const a = { id: 9000 + i, name: 'N' + i, team: 'blue' };
            who[V30.comms.styleOf(a)] = who[V30.comms.styleOf(a)] || a;
        }
        return reasons.flatMap((why) => ['terse', 'calm', 'hype', 'methodical', 'dry'].map((style) => V30.comms.phrase(who[style], 'refuse', { why })));
    }, refused.reasons);
    assert.equal(new Set(voiced).size, 10, JSON.stringify(voiced));
    for (const line of refused.radio.concat(voiced)) {
        assert.match(line, /PAINT SHELLS/i, line);
        assert.doesNotMatch(line, new RegExp('PAINT SHELLS' + AGREEING, 'i'), line);
        assert.ok(line.length <= 50, `short enough for the caption box: ${line}`);
    }
    // The player reads these too (order wheel, round report, debrief), where "my" would be the player: the reason starts
    // with the ability's own name and speaks of nobody
    for (const why of refused.reasons) {
        assert.match(why, /^PAINT SHELLS /, why);
        assert.doesNotMatch(why, /\b(I|I'm|my|me|we|our)\b/i, why);
    }
    // ... and on the order wheel itself, through the keys: the line under SMOKE THERE, and the message once it is picked
    const onWheel = async () => {
        await t.key(await evaluate(() => game.userSettings.v30PlaybookKey));
        for (let i = 0; i < 2; i++) await t.key('BracketRight');
        const at = await evaluate(() => Array.from(document.querySelectorAll('#v30-wheel .v30-item b'), (b) => b.textContent).indexOf('SMOKE THERE'));
        assert.ok(at >= 0 && at < 10, `the smoke order is on the wheel: ${at}`);
        const line = await evaluate((i) => document.querySelectorAll('#v30-wheel .v30-item small')[i].textContent, at);
        await t.key(`Digit${(at + 1) % 10}`);
        const message = await evaluate(() => document.querySelector('#v30-wheel .v30-msg').textContent);
        await t.key('Escape');
        return { line, message };
    };
    await evaluate(() => { V25.ai.v30.state().blue.find((a) => a.kind === 'ally').kit.q.readyAt = performance.now() + 600000; });
    assert.deepEqual(await onWheel(), { line: refused.reasons[0], message: refused.reasons[0] });
    assert.equal(await evaluate(() => {
        V25.ai.v30.state().blue.find((a) => a.kind === 'ally').kit.q.readyAt = 0;
        const md = V30.playbook._map();
        return V30.playbook.call({ name: 'HOLD THE SMOKE', map: game.mapPreset, side: matchMode.side, site: 'A', mode: 'call', deadline: 60, fallback: 'hold',
            roles: [{ role: 'support', via: '', stage: md.callouts[0].name, util: 'smoke', target: 'entrance', when: 'go' }] }).ok;
    }), true);
    assert.deepEqual(await onWheel(), { line: refused.reasons[1], message: refused.reasons[1] });
    await evaluate(() => V30.playbook.cancel());
    // No reason, as written, puts a verb after an ability's name: this reads the game's source, so it also covers the
    // refusal of a late throw
    const source = fs.readFileSync(path.resolve(__dirname, '..', GAME), 'utf8');
    assert.ok(source.includes('${ab.name}'), 'the reasons still name the ability this way');
    assert.deepEqual(source.match(new RegExp('\\$\\{ab\\.name\\}' + AGREEING, 'g')) || [], []);
    await evaluate(() => V25.ai.v30.command('follow'));
    await page.waitForFunction(() => V30.comms.history().some((h) => h.kind === 'ack' && h.key !== 'YOU' && /follow/i.test(h.text)), null, { timeout: 120000 });
    const answer = await evaluate(() => {
        const h = V30.comms.history().filter((l) => l.kind === 'ack' && l.key !== 'YOU' && /follow/i.test(l.text)).pop();
        const a = V25.ai.v30.state().blue.find((x) => x.name.replace(/ \[AI\]$/, '') === h.key);
        return { text: h.text, priority: h.priority, style: V30.comms.styleOf(a) };
    });
    const follow = { terse: 'Following.', calm: 'Okay, following you.', hype: "Following, let's go!", methodical: 'Copy: following you.', dry: 'Following. Lead on.' };
    assert.equal(answer.text, follow[answer.style]);
    assert.equal(answer.priority, 1);
    assert.deepEqual(errors, []);
});

// A trade call is a promise about a teammate, so it comes only from one Squad AI really sends; and badly outnumbered the
// radio advises you, since nothing makes the squad save
test('radio: a trade is called only by a teammate who goes to trade, and outnumbered the line is advice to you', { timeout: 600000 }, async () => {
    const t = await open();
    const { page, evaluate, errors } = t;
    await t.startMatch();
    await t.goLive();
    // The radio keeps its trade calls 6 s apart, counting from 0 on the page's clock
    await page.waitForFunction(() => performance.now() > 10000, null, { timeout: 60000 });
    // One call, so no frame comes in between: deaths go through the real damage path, and Squad AI then thinks once
    const r = await evaluate(() => {
        const h = V25.ai.v30, S = h.state();
        matchMode.endRound = () => {};
        V25.ai.dev.budget(1e9);   // no teammate's think is put off on a slow machine
        const you = S.blue.find((a) => a.kind === 'player'), foe = S.red[0];
        const mates = S.blue.filter((a) => a.kind === 'ally'), [one, two, three, four] = mates;
        const clean = (a) => a.name.replace(/ \[AI\]$/, '');
        const said = (kind, since) => V30.comms.history().filter((l) => l.kind === kind && l.at >= since);
        // Around the fallen: 'near' is no team player (never sent), 'held' is under your order, 'free' can go. 'away' is
        // out of reach of any of it
        const stage = (p, near, held, free, away) => {
            const x = p.x, z = p.z;
            for (const [a, dx, dz, teamOrientation] of [[near, 3, 0, 0.1], [held, -6, 0, 0.9], [free, 0, 9, 0.9], [away, 0, -40, 0.9]]) {
                V25.ai.dev.place(a.id, x + dx, z + dz);
                a.pers = Object.assign({}, a.pers, { teamOrientation });
                a.cmd = null; a.trade = null;
            }
            const q = h.posOf(held);
            held.cmd = { kind: 'hold', id: 1, x: q.x, z: q.z, until: performance.now() + 600000 };
        };
        const kill = (a) => {
            if (a.kind !== 'player') Object.assign(a, { hp: 1, armor: 0, overheal: 0, ultPoints: 0, selfReviveCount: 0, intangibleUntil: 0, shieldHitBlock: 0 });
            a.mem.clear();
            V25.ai.dev.hit(foe.id, a.id, 999, true);
        };
        const dies = (victim) => {
            const since = performance.now();
            for (const a of S.actors) { a.target = null; a.nextThink = 1e15; a.blindUntil = 0; a.reloadingUntil = 0; }
            kill(victim);
            for (const a of mates) { if (a.trade) a.trade.t -= 1500; a.nextThink = 0; }   // past every reaction time
            // Nobody else in sight while the teammates think. The one who did it stays up: with them down there would be
            // nothing to call (they are across the map at their own spawn)
            for (const a of S.red) if (a !== foe) a.alive = false;
            V25.ai.step(0.016, performance.now());
            for (const a of S.red) if (a !== foe) a.alive = true;
            return { down: !h.isAlive(victim), going: mates.filter((a) => h.isAlive(a) && a.task === 'trade').map(clean), said: said('trade', since).map((l) => [l.name, l.text]) };
        };

        // Nobody will go: the nearest is no team player, the next is holding for you, the third is out of reach
        stage(h.posOf(one), two, three, four, four);
        const nobody = dies(one);

        // Two more fall, leaving you and one teammate against five
        const since = performance.now();
        kill(two); kill(three);
        const outnumbered = { up: S.blue.filter((a) => h.isAlive(a)).length, them: S.red.filter((a) => h.isAlive(a)).length,
            said: said('save', since).map((l) => [l.name, l.text]), advice: [clean(four), V30.comms.phrase(four, 'saveAdvice', {})] };

        // You fall, with them back up: the one free teammate calls it, not the nearer two
        for (const a of [one, two, three]) h.revive(a, h.posOf(a).x, h.posOf(a).z, 0);
        stage(characterController.position, two, three, one, four);
        const yours = dies(you);

        // Down yourself, two teammates left against five, in a round with no advice yet: there is nobody to advise
        matchMode.round += 1;
        const saves = () => V30.comms.history().filter((l) => l.kind === 'save').length, before = saves();   // the first advice still waits
        kill(two); kill(three);
        const down = [S.blue.filter((a) => h.isAlive(a)).length, S.red.filter((a) => h.isAlive(a)).length, h.isAlive(you), saves() - before];
        matchMode.round -= 1;

        // The advice in each voice, beside what a teammate says of a save buy
        const who = {};
        for (let i = 0; i < 500 && Object.keys(who).length < 5; i++) {
            const a = { id: 9000 + i, name: 'N' + i, team: 'blue' };
            who[V30.comms.styleOf(a)] = who[V30.comms.styleOf(a)] || a;
        }
        const voices = Object.values(who).map((a) => ({ advice: V30.comms.phrase(a, 'saveAdvice', {}), buy: V30.comms.phrase(a, 'save', {}) }));
        return { nobody, outnumbered, yours, down, one: clean(one), call: V30.comms.phrase(one, 'trade', { name: 'you' }), voices };
    });

    assert.equal(r.nobody.down, true);
    assert.deepEqual(r.nobody.going, [], 'none of the three is sent to trade');
    assert.deepEqual(r.nobody.said, [], 'so none says it is trading');

    assert.deepEqual([r.outnumbered.up, r.outnumbered.them], [2, 5]);
    assert.deepEqual(r.outnumbered.said, [r.outnumbered.advice]);
    assert.match(r.outnumbered.said[0][1], /\byou(r|rs)?\b/i, 'advice to you, not what the speaker is doing');
    assert.equal(r.voices.length, 5);
    assert.equal(new Set(r.voices.map((v) => v.advice)).size, 5, JSON.stringify(r.voices));
    for (const v of r.voices) {
        assert.match(v.advice, /\byou(r|rs)?\b/i, v.advice);
        assert.ok(v.advice.length <= 50, `short enough for the caption box: ${v.advice}`);
        assert.ok(!r.voices.some((o) => o.buy === v.advice), v.advice);
    }

    assert.equal(r.yours.down, true);
    assert.deepEqual(r.yours.going, [r.one], 'only the free teammate goes');
    assert.deepEqual(r.yours.said, [[r.one, r.call]]);
    assert.deepEqual(r.down, [2, 5, false, 0], 'no advice to a player who is down');
    assert.deepEqual(errors, []);
});
