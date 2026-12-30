// V3.0 Ascension: tactics on a controller and on a map. Single squad orders from the playbook wheel, jump and crouch
// on other keys while it is open, a dead caller and a defence hold that is never called, the play on the radar and the
// routes in the editor. Real matches: the pad and keyboard paths go through the real input code; match state is only
// set directly to skip waiting, to fix a random squad's charges, to clear the enemy away or to kill the player.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { bootStandIn: boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = process.env.TACTICS_GAME || 'game/valorant-fps.html';   // the playbook exists only in the active build
const SHOTS = process.env.SHOT_DIR || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name) }); };

// A scripted stand-in for navigator.getGamepads(): standard mapping, 18 buttons (as in controller.test.js)
function fakePad(id) {
    const pad = { id, index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
}
const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
const BTN = { A: 0, B: 1, LB: 4, RB: 5, UP: 12, DOWN: 13, RIGHT: 15 };

async function open(options = {}) {
    const ctx = await boot(Object.assign({ file: GAME, viewport: { width: 640, height: 360 }, quality: 'low' }, options));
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
    // Live, and held open: the waits below can outlast a round on a slow machine
    const goLive = async () => {
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 30; });
        await page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 120000 });
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; matchMode.endRound = () => {}; });
        await frames(2);
    };
    const press = async (i) => {
        await evaluate((i) => __press(i, true), i);
        await frames(2);
        await evaluate((i) => __press(i, false), i);
        await frames(2);
    };
    const openByPad = async () => {
        await evaluate((i) => __press(i, true), BTN.RIGHT);
        await frames(4);
        await page.waitForTimeout(600);
        await frames(3);
        await evaluate((i) => __press(i, false), BTN.RIGHT);
        await frames(2);
        assert.equal(await evaluate(() => V30.playbook.isOpen()), true, 'holding D-pad right opens the playbook');
    };
    const key = async (code) => { await page.keyboard.press(code); await frames(2); };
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
    const isOpen = () => evaluate(() => V30.playbook.isOpen());
    const wheel = () => evaluate(() => {
        const el = document.getElementById('v30-wheel'), q = (s) => el.querySelector(s);
        const box = q('.v30-items'), sel = q('.v30-item.sel'), msg = q('.v30-msg');
        const inside = (node, frame) => { const a = node.getBoundingClientRect(), b = frame.getBoundingClientRect(); return a.top >= b.top - 1 && a.bottom <= b.bottom + 1; };
        return {
            tab: (q('.v30-tabs span.on') || {}).textContent, head: q('.v30-head').textContent, msg: msg.textContent, hint: q('.v30-hint').textContent,
            items: Array.from(el.querySelectorAll('.v30-item b')).map((b) => b.textContent), selected: sel && sel.querySelector('b').textContent,
            visible: !!sel && inside(sel, box) && inside(box, el) && inside(msg, el)
        };
    });
    const toTab = async (name) => {
        for (let i = 0; i < 6 && (await wheel()).tab !== name; i++) await press(BTN.RB);
        assert.equal((await wheel()).tab, name);
    };
    const select = async (label) => {
        for (let i = 0; i < 12 && (await wheel()).selected !== label; i++) await press(BTN.DOWN);
        assert.equal((await wheel()).selected, label);
    };
    return Object.assign(ctx, { startMatch, goLive, press, openByPad, key, fallBack, isOpen, wheel, toTab, select });
}

// In the page: teammates, the charges the playbook holds locked, and history lines
const HELPERS = () => {
    window.__mates = () => V25.ai.v30.state().blue.filter((a) => a.kind === 'ally');
    window.__held = () => __mates().reduce((n, a) => n + ['c', 'q', 'e'].filter((s) => a.kit[s].readyAt >= 1e14).length, 0);
    window.__said = (kind) => V30.comms.history().filter((h) => !kind || h.kind === kind).map((h) => `${h.name}: ${h.text}`);
    window.__SMOKE = /smoke|cage|cove_dome|toxic_wall|water_wall|twin_wall|cascade_wall|moving_wall/;
    // One teammate certainly carries a ready smoke (this squad's own, else one kit slot is made one)
    window.__giveSmoke = () => {
        let has = __mates().filter((a) => ['c', 'q', 'e'].some((s) => __SMOKE.test(a.kit[s].kind)));
        if (!has.length) { __mates()[0].kit.c.kind = 'smoke'; has = [__mates()[0]]; }
        for (const a of has) for (const s of ['c', 'q', 'e']) if (__SMOKE.test(a.kit[s].kind)) { a.kit[s].charges = 1; a.kit[s].readyAt = 0; }
        return has.length;
    };
    // The enemy is out of the way: nobody to fight, so nothing throws utility by itself and nobody dies
    window.__noEnemy = () => { for (const a of V25.ai.v30.state().red) { a.alive = false; a.hp = 0; } };
};

test('controller: single squad orders from the wheel, at the crosshair, with answers and refusals', { timeout: 900000 }, async () => {
    const t = await open({ initScript: fakePad, initArg: XBOX });
    const { page, errors, evaluate, frames, press } = t;
    await t.startMatch();
    await evaluate(HELPERS);

    await t.openByPad();
    await t.toTab('SQUAD');
    let w = await t.wheel();
    assert.deepEqual(w.items, ['FOLLOW ME', 'HOLD POSITIONS', 'REGROUP ON ME', 'PUSH THERE', 'DEFEND THERE', 'ROTATE', 'WATCH OUR FLANK', 'SMOKE THERE', 'RECON / FLASH THERE', 'FALL BACK']);
    assert.match(w.head, /THERE: \S/, 'the wheel says where "there" is');
    assert.doesNotMatch(w.head, /SITE ◀|◀ SITE/);

    // Buy phase: utility waits for the barriers, and says so
    await t.select('SMOKE THERE');
    w = await t.wheel();
    assert.ok(w.visible, 'the chosen line and the message are on screen at 640x360');
    await press(BTN.A);
    assert.equal(await t.isOpen(), true, 'a refused order leaves the wheel open');
    assert.equal((await t.wheel()).msg, 'wait for the barriers to drop');
    await shot(page, 'tactics-squad-tab.png');
    await press(BTN.B);

    // Follow: every living teammate, acknowledged by one of them
    await t.openByPad();
    await t.toTab('SQUAD');
    assert.equal((await t.wheel()).selected, 'FOLLOW ME');
    await press(BTN.A);
    assert.equal(await t.isOpen(), false, 'an order that was taken closes the wheel');
    assert.equal(await evaluate(() => !!game.keys.space), false, 'the A that gave it did not jump');
    assert.deepEqual(await evaluate(() => __mates().map((a) => a.cmd && a.cmd.kind)), ['follow', 'follow', 'follow', 'follow']);
    // Said aloud and answered at once, in the buy phase too
    await page.waitForFunction(() => __said().some((l) => /^YOU: Follow me/.test(l)) && __said('ack').some((l) => !/^YOU/.test(l)), null, { timeout: 60000 });
    assert.equal(await evaluate(() => matchMode.phase), 'buy');

    await t.goLive();
    // The squad keeps its utility for the orders: going onto a site a teammate throws a smoke of their own, and the order
    // is then rightly refused as already used (the hook is the one Squad AI asks before it spends utility by itself)
    await evaluate(() => { V30.on('v25.utility', ({ a }) => a.team === 'blue'); __noEnemy(); __giveSmoke(); });
    // Smoke there: one teammate throws it at the crosshair and says so
    const there = await evaluate(() => V25.ai.v30.aimPoint());
    // Charges by teammate: bots may spend smokes of their own meanwhile, so it is the thrower's that is counted
    const carried = () => evaluate(() => Object.fromEntries(__mates().map((a) => [a.id,
        ['c', 'q', 'e'].filter((s) => __SMOKE.test(a.kit[s].kind)).reduce((n, s) => n + a.kit[s].charges, 0)])));
    await t.openByPad();
    await t.toTab('SQUAD');
    await t.select('SMOKE THERE');
    const had = await carried();
    await press(BTN.A);
    assert.equal(await t.isOpen(), false, JSON.stringify(await evaluate(() => __said().slice(-4))));
    const claims = await evaluate(() => V25.ai.dev.board('blue').claims.filter((c) => c.kind === 'smoke'));
    const thrown = claims.find((c) => Math.hypot(c.x - there.x, c.z - there.z) < 3);
    assert.ok(thrown, `the smoke went where the crosshair was: ${JSON.stringify([there, claims])}`);
    assert.equal((await carried())[thrown.by], had[thrown.by] - 1, 'the teammate who threw it spent a charge');
    await page.waitForFunction(() => __said('ack').some((l) => !/^YOU/.test(l) && /smoke/i.test(l)), null, { timeout: 60000 });

    // None left: the refusal gives the real reason, on the wheel and on the radio
    // (A spent signature smoke comes back on a timer: that pending refill is dropped too, so "none left" stays true)
    await evaluate(() => { V25.ai.v30.state().pending.length = 0; for (const a of __mates()) { a.credits = 0; for (const s of ['c', 'q', 'e']) if (__SMOKE.test(a.kit[s].kind)) a.kit[s].charges = 0; } });
    await t.openByPad();
    await t.toTab('SQUAD');
    await t.select('SMOKE THERE');
    await press(BTN.A);
    w = await t.wheel();
    assert.equal(await t.isOpen(), true);
    assert.match(w.msg, /already used|no money|didn't buy/, w.msg);
    await page.waitForFunction((why) => __said('refuse').some((l) => l.toLowerCase().includes(why.toLowerCase())), w.msg, { timeout: 60000 });

    // Watch flank: one teammate. Fall back: all of them (the tenth line, reached upwards from the top)
    await t.select('WATCH OUR FLANK');
    await press(BTN.A);
    assert.equal(await evaluate(() => __mates().filter((a) => a.cmd && a.cmd.kind === 'flank').length), 1);
    await t.openByPad();
    await t.toTab('SQUAD');
    await press(BTN.UP);
    w = await t.wheel();
    assert.equal(w.selected, 'FALL BACK');
    assert.ok(w.visible, 'the last line is scrolled into view');
    await press(BTN.A);
    assert.ok(await evaluate(() => __mates().every((a) => a.cmd.kind === 'fallback')));

    // Hold during a called play: the squad obeys, and is not then reported as unable to reach its marks
    assert.equal((await evaluate(() => V30.playbook.call('split:A', { mode: 'call' }))).ok, true);
    await t.openByPad();
    await t.toTab('SQUAD');
    await t.select('HOLD POSITIONS');
    await press(BTN.A);
    assert.ok(await evaluate(() => __mates().every((a) => a.cmd && a.cmd.kind === 'hold')));
    await page.waitForTimeout(16000);   // the stuck check looks every six seconds and gives up on its second look
    await frames(4);
    const call = await evaluate(() => V30.playbook.current());
    assert.ok(call && call.mates.every((m) => m.status !== 'blocked'), JSON.stringify(call && call.mates.map((m) => m.status)));
    assert.deepEqual(errors, []);
});

test('jump and crouch bound to other keys still work with the wheel open', { timeout: 600000 }, async () => {
    const t = await open();
    const { errors, evaluate, frames, page, key } = t;
    await t.startMatch();
    // F is the wheel's own "fall back" key, V nothing of the wheel's: a bound key wins either way
    await evaluate(() => { game.userSettings.keybinds = Object.assign({}, game.userSettings.keybinds, { jump: 'KeyF', crouch: 'KeyV' }); });
    await t.goLive();
    await key('Backquote');
    assert.equal(await t.isOpen(), true);
    await page.keyboard.down('KeyF');
    await frames(2);
    assert.equal(await evaluate(() => !!game.keys.space), true, 'the bound jump key is held');
    await page.keyboard.up('KeyF');
    await frames(2);
    assert.equal(await evaluate(() => !!game.keys.space), false);
    const crouched = () => evaluate(() => !!characterController.isCrouching);
    assert.equal(await crouched(), false);
    await key('KeyV');
    assert.equal(await crouched(), true, 'the bound crouch key crouches');
    await key('KeyV');
    assert.equal(await crouched(), false);
    assert.equal(await t.isOpen(), true, 'and the wheel stays open');
    const hint = (await t.wheel()).hint;
    assert.doesNotMatch(hint, /F fall back/, 'the wheel does not offer a key that is your jump');
    assert.match(hint, /G go/);
    // A key the wheel uses and that is neither is still the wheel's
    await key('BracketRight');
    assert.equal((await t.wheel()).tab, 'ORDERS');
    assert.deepEqual(errors, []);
});

// Round two of a match with one-round halves: the player's side is defence
async function toDefence(t) {
    const { page, evaluate, frames } = t;
    await t.startMatch();
    await evaluate(() => { matchMode.cfg = Object.assign({}, matchMode.cfg, { halfRounds: 1 }); });
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 30; });
    await page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 120000 });
    await evaluate(() => matchMode.endRound(true, 'TEST ROUND WON', performance.now()));
    await page.waitForFunction(() => matchMode.round === 2 && matchMode.phase === 'buy', null, { timeout: 120000 });
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 240000; });
    await frames(2);
    assert.equal(await evaluate(() => matchMode.side), 'defend');
    await evaluate(HELPERS);
}
// A defence play whose first job holds a smoke for the word
const callHold = (t) => t.evaluate(() => {
    __giveSmoke();
    const md = V30.playbook._map(), at = md.sites.A.holds[0];
    const near = md.callouts.slice().sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0];
    return V30.playbook.call({ name: 'HOLD A', map: game.mapPreset, side: 'defend', site: 'A', mode: 'call', deadline: 45, fallback: 'other',
        roles: [{ role: 'support', via: '', stage: near.name, util: 'smoke', target: 'entrance', when: 'go' }] });
});

test('defence: a dead caller gets a reason, and the utility held for their word is let go', { timeout: 900000 }, async () => {
    const t = await open({ initScript: fakePad, initArg: XBOX });
    const { page, errors, evaluate, frames, press, key } = t;
    await toDefence(t);
    const r = await callHold(t);
    assert.equal(r.ok, true, r.reason);
    assert.deepEqual(r.refusals, []);
    await t.goLive();
    await evaluate(() => __noEnemy());
    await page.waitForTimeout(1000);
    await frames(3);
    assert.equal(await evaluate(() => __held()), 1, 'held while the caller can still say the word');

    await evaluate(() => takeDamage(9999));
    await page.waitForFunction(() => matchMode.playerDead === true, null, { timeout: 60000 });
    await page.waitForFunction(() => __held() === 0, null, { timeout: 60000 });
    let call = await evaluate(() => V30.playbook.current());
    assert.equal(call.freed, 'you are down');
    assert.equal(call.mates[0].utility[0].status, 'planned', 'the throw is still part of the play');
    const log = await evaluate(() => V30.playbook.log(2));
    assert.ok(log.events.some((e) => e.type === 'drop' && /free again: you are down/.test(e.text)), JSON.stringify(log.events));
    assert.match(await evaluate(() => document.getElementById('v30-play').textContent), /you are down/);

    // Every call is refused with the reason
    assert.deepEqual(await evaluate(() => [V30.playbook.call('stack:A').reason, V30.playbook.go().reason, V30.playbook.fallback().reason,
        V30.playbook.cancel().reason, V30.playbook.order('follow').reason]), Array(5).fill('you are down'));
    assert.ok(await evaluate(() => V30.playbook.current()), 'the running play was not replaced or called off');
    await t.openByPad();
    let w = await t.wheel();
    assert.match(w.head, /YOU ARE DOWN/);
    await press(BTN.A);
    assert.equal(await t.isOpen(), true);
    assert.equal((await t.wheel()).msg, 'Cannot call that: you are down');
    await t.toTab('SQUAD');
    await press(BTN.A);
    assert.equal((await t.wheel()).msg, 'Cannot call that: you are down');
    await shot(page, 'tactics-dead-caller.png');
    await press(BTN.B);
    // 5 on the keyboard, with no wheel
    await key('Digit5');
    assert.match(await evaluate(() => document.body.textContent), /Cannot call that: you are down/);
    assert.equal(await evaluate(() => V30.playbook.current().state), 'setup');
    assert.deepEqual(errors, []);
});

test('defence: a hold nobody calls lets its utility go after a while or at the plant; a retake keeps it', { timeout: 900000 }, async () => {
    const t = await open();
    const { page, errors, evaluate, frames } = t;
    await toDefence(t);
    assert.equal((await callHold(t)).ok, true);
    // Timed by the game's frames from the barriers: a clock read here after goLive starts late by however long the first
    // live frames took
    await evaluate(() => {
        V30.on('roundLive', ({ now }) => { window.__liveAt = now; });
        V30.on('frame', ({ now }) => { if (window.__liveAt && !window.__freedAt && __held() === 0) window.__freedAt = now; });
    });
    await t.goLive();
    await evaluate(() => __noEnemy());
    await page.waitForTimeout(8000);
    await frames(3);
    assert.equal(await evaluate(() => __held()), 1, 'still held a few seconds in');
    await page.waitForFunction(() => window.__freedAt && __held() === 0, null, { timeout: 180000, polling: 250 });
    const kept = await evaluate(() => window.__freedAt - window.__liveAt);
    assert.ok(kept > 30000, `not given up early (${kept} ms)`);
    assert.equal((await evaluate(() => V30.playbook.current())).freed, 'no go was called');
    assert.match(await evaluate(() => document.getElementById('v30-play').textContent), /held utility is free again: no go was called/);
    // A late word still throws what the teammate has left
    await evaluate(() => { const m = V30.playbook.current().mates[0]; V25.ai.dev.place(m.actor, m.stage.x, m.stage.z); __giveSmoke(); });
    assert.equal((await evaluate(() => V30.playbook.go())).ok, true);
    await page.waitForFunction(() => V30.playbook.log(2).mates[0].utility[0].status !== 'planned', null, { timeout: 120000, polling: 100 });
    assert.equal((await evaluate(() => V30.playbook.log(2))).mates[0].utility[0].status, 'used');

    // A retake is not waiting for your word after the plant, so it keeps its utility for the retake
    await evaluate(() => __giveSmoke());
    assert.equal((await evaluate(() => V30.playbook.call('retake:A'))).ok, true);
    const retake = await evaluate(() => __held());
    assert.ok(retake >= 1, 'the retake holds utility');
    await page.waitForTimeout(1000);
    await frames(3);
    assert.equal(await evaluate(() => __held()), retake);

    // A hold is over once the spike is down
    await evaluate(() => __giveSmoke());
    assert.equal((await callHold(t)).ok, true);
    assert.equal(await evaluate(() => __held()), 1);
    await evaluate(() => tacticalDirector.completeSpikePlant(performance.now(), 'A'));
    await page.waitForFunction(() => __held() === 0, null, { timeout: 60000, polling: 100 });
    assert.equal((await evaluate(() => V30.playbook.current())).freed, 'the spike is down');
    // A freed charge that is cooling down (as after a throw of the bot's own) is refused for that, not as "covered"
    await evaluate(() => {
        const m = V30.playbook.current().mates[0], a = V25.ai.v30.state().byId[m.actor];
        V25.ai.dev.place(m.actor, m.stage.x, m.stage.z);
        for (const s of ['c', 'q', 'e']) if (__SMOKE.test(a.kit[s].kind)) a.kit[s].readyAt = performance.now() + 600000;
    });
    assert.equal((await evaluate(() => V30.playbook.go())).ok, true);
    const last = () => { const R = V30.playbook.log(2), no = R.plays[R.plays.length - 1].no; return R.mates.find((m) => m.play === no && m.utility.length).utility[0]; };
    await page.waitForFunction(`(${last})().status !== 'planned'`, null, { timeout: 120000, polling: 100 });
    const u = await evaluate(last);
    assert.deepEqual([u.status, u.code], ['refused', 'cooldown'], u.reason);
    assert.deepEqual(errors, []);
});

test('the newest word wins: a GO or fall back ends single orders, and a buy-phase order is answered once', { timeout: 900000 }, async () => {
    const t = await open({ initScript: fakePad, initArg: XBOX });
    const { page, errors, evaluate, frames, press, key } = t;
    await t.startMatch();
    await evaluate(HELPERS);
    const answers = () => evaluate(() => __said('ack').filter((l) => !/^YOU/.test(l)));

    // Ordered in the buy phase: answered there, and not a second time when the barriers drop
    assert.equal((await evaluate(() => V30.playbook.order('follow'))).ok, true);
    await page.waitForFunction(() => __said('ack').some((l) => !/^YOU/.test(l)), null, { timeout: 60000 });
    const heard = await answers();
    await t.goLive();
    await evaluate(() => __noEnemy());
    await page.waitForTimeout(1500);
    await frames(4);
    assert.deepEqual(await answers(), heard, 'no second answer when the round goes live');

    // Hold, then the play's GO from the pad: they go
    const positions = () => evaluate(() => __mates().map((a) => ({ x: a.g.position.x, z: a.g.position.z })));
    const moved = (from) => page.waitForFunction((from) => __mates().every((a, i) => Math.hypot(a.g.position.x - from[i].x, a.g.position.z - from[i].z) > 1.5),
        from, { timeout: 25000, polling: 200 });
    const hold = async () => {
        assert.equal((await evaluate(() => V30.playbook.order('hold'))).ok, true);
        await frames(8);
        assert.ok(await evaluate(() => __mates().every((a) => a.cmd && a.cmd.kind === 'hold')));
        return positions();
    };
    assert.equal((await evaluate(() => V30.playbook.call('split:A', { mode: 'call' }))).ok, true);
    let from = await hold();
    await t.openByPad();
    await press(await evaluate(() => gamepadController.map.wheelGo));
    assert.equal(await evaluate(() => V30.playbook.current().state), 'go');
    assert.deepEqual(await evaluate(() => __mates().map((a) => a.cmd)), [null, null, null, null], 'the hold is over');
    await moved(from);

    // And the same for fall back, from the keyboard
    assert.equal((await evaluate(() => V30.playbook.call('split:B', { mode: 'call' }))).ok, true);
    await page.waitForTimeout(3000);
    from = await hold();
    const fell = await t.fallBack();
    assert.equal(fell.atKey, 'fallback');
    assert.ok(fell.later === 'fallback' || fell.away.every((d) => d <= 6), `the fall back lasts 6.5 s: ${JSON.stringify(fell)}`);
    assert.deepEqual(await evaluate(() => __mates().map((a) => a.cmd)), [null, null, null, null]);

    // The site arrows do nothing on the SQUAD tab (it has no site): the site is as it was on PLAYS
    await t.openByPad();
    const site = (await t.wheel()).head.match(/SITE ([ABC])/)[1];
    await t.toTab('SQUAD');
    await press(BTN.RIGHT);
    await press(BTN.LB);
    await press(BTN.LB);
    assert.equal((await t.wheel()).tab, 'PLAYS');
    assert.equal((await t.wheel()).head.match(/SITE ([ABC])/)[1], site);

    // Nobody left: every order says so, not that nobody carries a smoke
    await evaluate(() => { for (const a of __mates()) { a.alive = false; a.hp = 0; } });
    await t.toTab('SQUAD');
    const subs = await evaluate(() => Array.from(document.querySelectorAll('#v30-wheel .v30-item small')).map((n) => n.textContent));
    assert.deepEqual(subs, Array(10).fill('no teammate is alive'));
    assert.deepEqual(errors, []);
});

// Gold pixels of the radar, and whether there is a marker at a world point, after drawing a fresh frame
const radar = (points) => {
    const R = tacticalRadar;
    R.lastDrawAt = 0; R.update(performance.now());
    const data = R.ctx.getImageData(0, 0, R.width, R.height).data;
    const gold = (i) => data[i] > 205 && data[i + 1] > 145 && data[i + 1] < 215 && data[i + 2] < 115;
    let all = 0;
    for (let i = 0; i < data.length; i += 4) if (gold(i)) all++;
    const cx = R.width / 2, cy = R.height / 2, radius = cx - 2, scale = radius / R.worldRadius, yaw = camera.rotation.y, p = characterController.position;
    const at = points.map((q) => {
        let x = (q.x - p.x) * scale, z = (q.z - p.z) * scale;
        const d = Math.hypot(x, z);
        if (d > radius - 6) { x *= (radius - 6) / d; z *= (radius - 6) / d; }
        const sx = Math.round(cx + x * Math.cos(yaw) - z * Math.sin(yaw)), sy = Math.round(cy + x * Math.sin(yaw) + z * Math.cos(yaw));
        let n = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (gold(((sy + dy) * R.width + sx + dx) * 4)) n++;
        return n;
    });
    return { all, at };
};

test('a live play is drawn on the radar: each teammate\'s set-up point and the way there', { timeout: 600000 }, async () => {
    const t = await open({ viewport: { width: 1280, height: 720 } });
    const { page, errors, evaluate, frames } = t;
    await t.startMatch();
    await frames(3);
    const plain = await evaluate(radar, []);
    assert.equal((await evaluate(() => V30.playbook.call('split:A'))).ok, true);
    await frames(4);
    await page.waitForTimeout(400);
    await frames(3);
    const stages = await evaluate(() => V30.playbook.current().mates.map((m) => m.stage));
    const drawn = await evaluate(radar, stages);
    assert.ok(drawn.at.every((n) => n >= 5), `a marker at all four set-up points: ${drawn.at}`);
    assert.ok(drawn.all - plain.all > 4 * 30, `routes as well as markers: ${plain.all} gold pixels before, ${drawn.all} with the play`);
    await shot(page, 'tactics-radar.png');
    await evaluate(() => V30.playbook.cancel());
    await frames(4);
    await page.waitForTimeout(300);
    const gone = await evaluate(radar, stages);
    assert.ok(gone.at.every((n) => n === 0) && gone.all <= plain.all + 10, `nothing left once called off: ${gone.at} ${gone.all}`);
    assert.deepEqual(errors, []);
});

test('the editor previews the routes top down, before and while editing a play', { timeout: 600000 }, async () => {
    const t = await open({ viewport: { width: 1280, height: 720 } });
    const { page, errors, evaluate, frames } = t;
    await t.startMatch();
    await evaluate(() => { mainMenu.show('pause'); });
    await frames(2);
    await page.click('#main-menu [data-act="playbook"]');
    await frames(2);
    // Route colours (one per teammate) on the floor plan
    const preview = () => evaluate(() => {
        const cv = document.querySelector('#v30-view-playbook canvas.v30-map');
        if (!cv) return null;
        const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        const count = (r, g, b) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] === r && d[i + 1] === g && d[i + 2] === b) n++; return n; };
        return { lines: [count(56, 246, 255), count(245, 185, 66), count(43, 240, 165), count(196, 181, 253)], label: cv.getAttribute('aria-label'), url: cv.toDataURL(),
            width: cv.getBoundingClientRect().width };
    });
    const first = await preview();
    assert.ok(first, 'there is a preview before any draft: the preset\'s routes');
    assert.ok(first.lines.every((n) => n > 150), `four routes: ${first.lines}`);
    assert.match(first.label, /teammate 1 to \S.*teammate 4 to \S/);
    assert.ok(first.width > 200);

    await page.click('#v30-view-playbook [data-from="1"]');
    await frames(2);
    assert.notEqual((await preview()).url, first.url, 'the next preset draws its own');
    await page.click('#v30-view-playbook [data-do="load"]');
    await frames(2);
    const draft = await preview();
    await page.click('#v30-view-playbook [data-f="stage"][data-i="0"][data-step="1"]');
    await frames(2);
    const moved = await preview();
    assert.notEqual(moved.url, draft.url, 'moving a set-up point redraws its route');
    assert.notEqual(moved.label, draft.label);
    await evaluate(() => document.querySelector('#v30-view-playbook canvas.v30-map').scrollIntoView({ block: 'center' }));
    await frames(2);
    await shot(page, 'tactics-editor.png');
    assert.deepEqual(errors, []);
});
