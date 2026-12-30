'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

function fakePad() {
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: () => Promise.resolve('complete') } };
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
}

test('start screen: game paused under an orbiting camera; keyboard menus; agent select with descriptions; lock in starts the chosen mode', { timeout: 400000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'medium', menu: true, viewport: { width: 1024, height: 600 } });
    const start = await evaluate(() => ({
        open: mainMenu.open, kind: mainMenu.kind, play: document.querySelector('[data-act="play"]').textContent,
        hud: getComputedStyle(document.getElementById('crosshair')).visibility,
        p: characterController.position.toArray(), cam: camera.position.toArray(),
        bots: enemyObjects.filter((e) => e.isActive).map((e) => e.mesh.position.x)
    }));
    // (V3.0 renamed PLAY to QUICK PLAY; the default build under test is older)
    const label = await evaluate(() => typeof V30 !== 'undefined' ? 'QUICK PLAY' : 'PLAY');
    assert.deepEqual([start.open, start.kind, start.play, start.hud], [true, 'start', label, 'hidden']);
    // Paused: holding W does nothing and the bots stand still; the camera orbits
    await evaluate(() => { game.keys.w = true; });
    await frames(20);
    const paused = await evaluate(() => {
        const r = { p: characterController.position.toArray(), cam: camera.position.toArray(), bots: enemyObjects.filter((e) => e.isActive).map((e) => e.mesh.position.x), showcase: mainMenu.showcase.visible };
        game.keys.w = false;
        return r;
    });
    assert.deepEqual(paused.p, start.p, 'player does not move');
    assert.deepEqual(paused.bots, start.bots, 'bots do not move');
    assert.notDeepEqual(paused.cam, start.cam, 'camera orbits the map');
    assert.ok(paused.showcase, 'agent preview shown');

    // Keyboard: down to MODES, Enter, pick MATCH, Escape back. V2.6 put COMPETITIVE HUB between PLAY and MODES and V3.0
    // put CAREER MODE directly under QUICK PLAY. The focus starts on PLAY, and each press of the arrow moves it exactly one
    // button down the column as it is on screen
    const focused = () => evaluate(() => document.activeElement && (document.activeElement.dataset.act || document.activeElement.id));
    // (V2.6 on: the hub button is added once the competitive module has booted)
    if (await evaluate(() => typeof V26 !== 'undefined' && !!V26.competitive)) await page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    const column = await evaluate(() => Array.from(document.querySelectorAll('.mm-view[data-view="main"] .mm-btn')).filter((b) => b.offsetParent).map((b) => b.dataset.act || b.id));
    if (await evaluate(() => typeof V30 !== 'undefined')) assert.deepEqual(column.slice(0, 4), ['play', 'hq', 'mm-v26-hub-btn', 'modes']);
    assert.equal(await focused(), 'play', 'the start screen focuses PLAY');
    assert.ok(column.indexOf('modes') > 0, `MODES is under PLAY (${column.join(', ')})`);
    for (const next of column.slice(1, column.indexOf('modes') + 1)) {
        await page.keyboard.press('ArrowDown');
        assert.equal(await focused(), next, `the arrow keys move the focus down to ${next}`);
    }
    await page.keyboard.press('Enter');
    assert.equal(await evaluate(() => mainMenu.view), 'modes');
    await page.click('[data-mode="match"]');
    assert.deepEqual(await evaluate(() => [mainMenu.view, mainMenu.mode, document.getElementById('mm-mode-val').textContent]), ['main', 'match', 'MATCH']);
    await page.click('[data-act="controls"]');
    assert.match(await evaluate(() => document.querySelector('.mm-view.active').textContent), /Abilities and ultimate/);
    await page.keyboard.press('Escape');
    assert.equal(await evaluate(() => mainMenu.view), 'main');

    // PLAY: agent select; Escape out goes back to the menu
    await page.click('[data-act="play"]');
    assert.deepEqual(await evaluate(() => [game.agentPickerOpen, document.body.classList.contains('agent-select')]), [true, true]);
    await page.keyboard.press('Escape');
    assert.deepEqual(await evaluate(() => [game.agentPickerOpen, mainMenu.open, mainMenu.selecting]), [false, true, false]);
    await page.click('[data-act="play"]');
    // Every agent has a description for all four abilities, shown in the inspector
    const descs = await evaluate(() => {
        const missing = AGENT_ORDER.filter((id) => !ABILITY_DESC[id] || ABILITY_DESC[id].length !== 4 || ABILITY_DESC[id].some((d) => !d || d.length < 10));
        tacticalDirector.inspectAgentInPicker('sage');
        return { missing, shown: document.querySelectorAll('#inspector-abilities-list .inspector-ability-desc').length, text: document.getElementById('inspector-abilities-list').textContent };
    });
    assert.deepEqual(descs.missing, []);
    assert.equal(descs.shown, 4);
    assert.match(descs.text, /Healing orb/);
    await page.click('#agent-picker-lock-btn');
    await frames(3);
    const menuShown = () => evaluate(() => getComputedStyle(document.getElementById('main-menu')).display !== 'none');
    const play = await evaluate(() => ({ open: mainMenu.open, started: mainMenu.started, agent: game.activeAgent, mode: game.gameMode, match: matchMode.active,
        hud: getComputedStyle(document.getElementById('crosshair')).visibility, showcase: mainMenu.showcase.visible, gun: weaponGroup.visible }));
    assert.deepEqual(play, { open: false, started: true, agent: 'sage', mode: 'match', match: true, hud: 'visible', showcase: false, gun: true });
    assert.equal(await menuShown(), false, 'the menu panel is gone from the screen once the game starts');

    // Esc in play: the pause menu, which also pauses the round timer
    // The buy phase is 15 s of wall time; on CI's software rendering the lock-in, the match's first frames and the checks
    // above could spend all of it (left -4180 ms), and the overdue switch to the round then landed inside the pause. The
    // subject here is the freeze, so the running phase is given 10 s or more before pausing
    await evaluate(() => { const now = performance.now(); if (matchMode.phaseEndsAt - now < 10000) matchMode.phaseEndsAt = now + 10000; });
    await page.keyboard.press('Escape');
    const pause = await evaluate(() => ({ open: mainMenu.open, kind: mainMenu.kind, play: document.querySelector('[data-act="play"]').textContent, left: (mainMenu._freezeTimers(performance.now()), matchMode.phaseEndsAt - performance.now()) }));
    assert.deepEqual([pause.open, pause.kind, pause.play], [true, 'pause', 'RESUME']);
    // Including a slow frame right after pausing (a stalled page must not leak time)
    await evaluate(() => { const t = performance.now(); while (performance.now() - t < 1500) {} });
    await page.waitForTimeout(1500);
    // Read the timer the way the round logic does: after the frame's freeze is applied
    // (between frames, the time since the last frame has not been pushed back yet)
    const left2 = await evaluate(() => { mainMenu._freezeTimers(performance.now()); return matchMode.phaseEndsAt - performance.now(); });
    assert.ok(Math.abs(left2 - pause.left) < 600, `buy timer paused (${Math.round(pause.left)} -> ${Math.round(left2)} ms)`);
    assert.equal(await menuShown(), true, 'pause menu on screen');
    await page.keyboard.press('Escape');
    assert.equal(await evaluate(() => mainMenu.open), false, 'Esc again resumes');
    assert.equal(await menuShown(), false, 'and the menu panel is gone again');
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark, 'the menu and the agent preview add no shader programs');
    assert.equal(stalls, 0);
    assert.deepEqual(errors, []);
});

test('controller drives the menu (Start pauses, D-pad and A select, B backs out); Skip Menu On Start is remembered', { timeout: 400000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'low', menu: true, initScript: fakePad });
    // Held for one frame: a D-pad held past 380 ms auto-repeats, and on a slow software-rendered
    // frame (the walled Ascent behind the menu) a two-frame hold could pass that
    const press = async (i) => { await evaluate((i) => __press(i, true), i); await frames(1); await evaluate((i) => __press(i, false), i); await frames(2); };
    assert.equal(await evaluate(() => mainMenu.open), true);
    // D-pad to MODES, then A (start screen: PLAY, MODES, SETTINGS, CONTROLS; AGENT SELECT is hidden).
    // Steer from either side: a held D-pad auto-repeats, so a slow frame can move twice.
    const focusAct = () => evaluate(() => gamepadController.navFocus && gamepadController.navFocus.dataset.act);
    // V2.3: the column as it is on screen, top to bottom. A fixed list (play, modes, settings, controls) predated MAP,
    // RANKED, CAREER and WORKSHOP: once a slow frame's repeat overshot MODES onto one of them, it was not in the list
    // and the steering pressed down, away from MODES, until it gave up.
    const order = await evaluate(() => Array.from(document.querySelectorAll('#main-menu .mm-view[data-view="main"] [data-act]'))
        .filter((b) => b.offsetParent !== null).map((b) => b.dataset.act));
    const target = order.indexOf('modes');
    assert.ok(target > 0, `MODES is in the start screen's column (${order.join(', ')})`);
    await press(13);
    for (let i = 0; i < 10; i++) {
        const at = order.indexOf(await focusAct());
        if (at === target) break;
        await press(at > target ? 12 : 13);
    }
    assert.equal(await focusAct(), 'modes', 'D-pad moves the focus');
    await press(0);
    assert.equal(await evaluate(() => mainMenu.view), 'modes');
    await press(1);
    assert.equal(await evaluate(() => mainMenu.view), 'main', 'B goes back');
    // Start the game from the menu, then Start pauses and Start resumes
    await evaluate(() => { mainMenu.openAgentSelect(); tacticalDirector.lockInPickerAgent('jett'); });
    await frames(3);
    assert.equal(await evaluate(() => mainMenu.open), false);
    await press(9);
    assert.deepEqual(await evaluate(() => [mainMenu.open, mainMenu.kind]), [true, 'pause']);
    await press(9);
    assert.equal(await evaluate(() => mainMenu.open), false);
    assert.equal(await evaluate(() => getComputedStyle(document.getElementById('main-menu')).display), 'none', 'menu panel hidden after resuming');

    // Skip Menu On Start: saved, and the next load goes straight into the game
    await evaluate(() => document.querySelector('#setting-skipmenu-pills [data-skipmenu="on"]').click());
    assert.equal(await evaluate(() => JSON.parse(localStorage.getItem('valorant_v16_user_settings') || '{}').skipMenu), true);
    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0 && typeof mainMenu !== 'undefined' && mainMenu.el, null, { timeout: 180000 });
    await page.waitForFunction(() => mainMenu.started || mainMenu.open, null, { timeout: 30000 });
    assert.deepEqual(await evaluate(() => [mainMenu.open, mainMenu.started]), [false, true]);
    assert.deepEqual(errors, []);
});
