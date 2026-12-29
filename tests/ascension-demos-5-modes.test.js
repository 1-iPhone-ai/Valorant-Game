// Ascension demonstration 5 (V3.0): quick play, every added mode, spectating, AI off, controller reconnect and keyboard
// fallback, through the real game. Shared helpers and what every demonstration shortens: ascension-demos-kit.js. Only
// here: team deathmatch's five-minute clock is held, a training drill's count-in and time are cut, and the match with
// the Squad AI off is put on Ascent.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { closeBrowser, programState } = require('./harness');
const { XBOX, report, padInit, open, until, shot, tap, go, choose, toBuy, toLive, winLive } = require('./ascension-demos-kit');

after(closeBrowser);

// ---- Demonstration 5 ---------------------------------------------------------------------------------------------
// What moved, shot and died while the game ran `ms` of its own time. untilMoved: and longer, until a bot has set off (at
// most 30 s). A 1v1 defender holds its spot for the first 6 s of the live round and only then goes looking (the mode's
// roam order, timed in real time): at a few frames a second 6 s of game time took far longer than that.
// In a match it is all measured inside one live round: 6 s of game time is 60 frames or more (a frame advances the game
// by 0.1 s at most), which on a slow machine outlasts the 100 s round clock, and the next round puts the bots back where
// they start. So the round's clock is held, and a round that bots end first ends the measurement, on what was last seen
async function play(g, ms, { untilMoved = false } = {}) {
    for (let i = 0; ; i++) {
        if (await g.evaluate(() => matchMode.active && matchMode.phase !== 'over')) await toLive(g);
        // looked at and started in one call: the round can change between two
        if (await g.evaluate(() => {
            const round = matchMode.active ? matchMode.round : null;
            if (round !== null && matchMode.phase !== 'live' && matchMode.phase !== 'over') return false;
            if (round !== null) matchMode.phaseEndsAt = performance.now() + 900000;
            const at = enemyObjects.concat(window.V25 && V25.ai.v30.state().active ? V25.ai.v30.state().blue.filter((a) => a.ref).map((a) => a.ref) : [])
                .filter((e) => e.isActive && e.mesh).map((e) => [e, e.mesh.position.x, e.mesh.position.z]);
            window.__start = { round, t: gameNow(), seen: gameNow(), at, end: at.map(([, x, z]) => [x, z]) };
            return true;
        })) break;
        assert.ok(i < 5, 'no live round to measure in');
    }
    await until(g, ([ms, untilMoved]) => {
        const s = window.__start;
        if (s.round !== null && !(matchMode.active && matchMode.phase === 'live' && matchMode.round === s.round)) return true;
        s.seen = gameNow();
        s.end = s.at.map(([e]) => [e.mesh.position.x, e.mesh.position.z]);
        const t = s.seen - s.t;
        const set = () => s.at.some(([, x, z], i) => Math.hypot(s.end[i][0] - x, s.end[i][1] - z) > 1);
        return t > ms && (!untilMoved || t > 30000 || set());
    }, [ms, untilMoved]);
    return g.evaluate(() => {
        const s = window.__start;
        return { actors: s.at.length, moved: s.at.filter(([, x, z], i) => Math.hypot(s.end[i][0] - x, s.end[i][1] - z) > 1).length,
            seconds: +((s.seen - s.t) / 1000).toFixed(1) };
    });
}
// Holds the pad's trigger until a round leaves the magazine
async function fire(g) {
    const ammo = () => g.evaluate(() => game.weapons[game.activeWeapon].ammo);
    const before = await ammo();
    await g.evaluate(() => __press(7, true));
    await g.frames(6);
    await g.evaluate(() => __press(7, false));
    await g.frames(2);
    return { before, after: await ammo() };
}
// The same pull by a player who is up from its first frame to its last: bots shoot a player who stands still, and a dead
// one fires nothing with any device (team deathmatch brings them back after 3 s of game time)
async function fireUp(g) {
    for (let i = 0; i < 4; i++) {
        // The deaths so far come from the look that found you up: read in a second call, a death between the two was
        // counted already, and a dead player's pull was taken for yours
        const up = await until(g, () => (matchMode.phase !== 'live' || (!matchMode.playerDead && !game.reloading && game.weapons[game.activeWeapon].ammo > 0))
            && { deaths: matchMode.stats.deaths });
        const { deaths } = await up.jsonValue();
        const shot = await fire(g);
        if (await g.evaluate((d) => matchMode.stats.deaths === d, deaths)) {
            return Object.assign(shot, await g.evaluate(() => ({ phase: matchMode.phase, dead: matchMode.playerDead, deaths: matchMode.stats.deaths, weapon: game.activeWeapon,
                reloading: !!game.reloading, pad: gamepadController.index, mouseDown: game.mouseDown, rearm: gamepadController.rearm })));
        }
    }
    assert.fail('the player did not live through one trigger pull in four');
}
// The stick forward for 2 s of game time: what 20 frames came to at full size under software rendering (a frame advances
// the game by 0.1 s at most). Drawn small, 20 frames are a shorter walk, and the plain bots, which stand still beyond the
// activity radius (60 m at low quality), can then all be out of reach
async function walk(g) {
    const at = () => g.evaluate(() => [characterController.position.x, characterController.position.z]);
    const a = await at();
    const t = await g.evaluate(() => { __stick(0, -1); return gameNow(); });
    await until(g, (t) => gameNow() - t >= 2000, t);
    await g.evaluate(() => __stick(0, 0));
    await g.frames(2);
    const b = await at();
    return +Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(2);
}
const where = (g) => g.evaluate(() => ({ mode: currentModeId(), match: matchMode.active ? matchMode.variant : null, menu: mainMenu.open, squad: V25.ai.v30.state().active, watching: !!V25.ai.v30.state().spectator, weapon: game.activeWeapon }));
// From play to the pause menu, a mode from MODES, PLAY; by pad, or by arrow keys and Enter
async function pickMode(g, mode, keyboard) {
    if (keyboard) {
        const press = async (key) => { await g.page.keyboard.press(key); await g.frames(2); };
        const steer = async (selector) => {
            const index = () => g.evaluate((s) => { const root = gamepadController.menuRoot(), items = gamepadController.focusables(root); return [items.indexOf(document.activeElement), items.findIndex((el) => el.matches(s))]; }, selector);
            for (let i = 0; i < 40; i++) {
                const [at, goal] = await index();
                assert.ok(goal >= 0, selector);
                if (at === goal) return press('Enter');
                await press(at < 0 || at < goal ? 'ArrowDown' : 'ArrowUp');
            }
            assert.fail('the keys did not arrive at ' + selector);
        };
        await press('Escape');
        assert.equal(await g.evaluate(() => mainMenu.open), true, 'Escape opens the pause menu');
        await steer('[data-act="modes"]');
        await steer(`[data-mode="${mode}"]`);
        await steer('#main-menu [data-act="play"]');
    } else {
        await tap(g, 'MENU');
        assert.equal(await g.evaluate(() => mainMenu.open), true, 'MENU opens the pause menu');
        await choose(g, '[data-act="modes"]');
        await choose(g, `[data-mode="${mode}"]`);
        await choose(g, '#main-menu [data-act="play"]');
    }
    await until(g, () => !mainMenu.open);
    await g.frames(3);
}
// A watched match's intro card is up for its first buy phase: 15 s of wall clock from the second frame of the match, which
// a few slow frames use up before the pad has got to the card's button. The page's clock stands still from that frame until
// the card has gone. (Subscribed after the desk's own listener, so it runs after it.)
const HOLD_CARD_CLOCK = () => {
    let n = 0;
    const off = V30.on('frame', ({ now }) => {
        if (!V30.broadcast.watching() || matchMode.phase !== 'buy' || ++n < 2) return;
        off();
        const real = performance.now.bind(performance);
        performance.now = () => now;
        const offCard = V30.on('frame', () => {
            if (document.getElementById('v30-bc-intro')) return;
            performance.now = real;
            offCard();
        });
    });
};
const resultCard = (g) => g.evaluate(() => { const el = document.getElementById('v30-md-result'); return el && el.classList.contains('visible') ? el.textContent.replace(/\s+/g, ' ') : null; });

test('Demonstration 5: quick play, every added mode, spectating, AI off, controller reconnect and keyboard fallback', { timeout: 3600000 }, async () => {
    const g = await open({ menu: true, viewport: { width: 1280, height: 720 }, initScript: padInit, initArg: XBOX });
    const { evaluate, frames, errors, page } = g;
    const out = {};

    // The old quick play: Wave (picked in MODES: a fresh start's QUICK PLAY is a 5v5 Match), the agent picker, waves of bots
    await choose(g, '[data-act="modes"]');
    await choose(g, '[data-mode="wave"]');
    await choose(g, '[data-act="play"]');
    await frames(3);
    if (await evaluate(() => game.agentPickerOpen)) await tap(g, 'Y');
    await until(g, () => !mainMenu.open && !game.agentPickerOpen);
    await frames(5);
    assert.equal((await where(g)).mode, 'wave');
    const quick = { walked: await walk(g), shot: await fire(g), bots: await play(g, 5000) };
    assert.ok(quick.walked > 0.5 && quick.shot.after < quick.shot.before, JSON.stringify(quick));
    assert.ok(quick.bots.moved > 0, JSON.stringify(quick));
    await shot(g, '5-quickplay');
    out.quickPlay = quick;

    // Controller unplugged mid-fight with the trigger held: the game pauses and stops firing
    // (with more rounds in the gun than three slow frames can fire: run dry, its reload finished behind the pause menu and
    // changed the count, and an empty gun would have shown nothing about the trigger either way)
    await until(g, () => !game.reloading);
    await evaluate(() => { game.weapons[game.activeWeapon].ammo = 500; });
    await evaluate(() => __press(7, true));
    await frames(3);
    await evaluate(() => __plug(false));
    await frames(3);
    const unplugged = await evaluate(() => ({ menu: mainMenu.open, kind: mainMenu.kind, ammo: game.weapons[game.activeWeapon].ammo, firing: !!game.isFiring }));
    assert.deepEqual([unplugged.menu, unplugged.kind], [true, 'pause']);
    assert.ok(unplugged.ammo > 0 && unplugged.ammo < 500, `the held trigger was firing: ${unplugged.ammo} left`);
    await frames(10);
    assert.equal(await evaluate(() => game.weapons[game.activeWeapon].ammo), unplugged.ammo);
    // Keyboard fallback while it is gone: close the menu, walk, pause, and go on to another mode by keys alone
    await page.keyboard.press('Escape');
    await frames(3);
    assert.equal(await evaluate(() => mainMenu.open), false, 'Escape resumes');
    const p0 = await evaluate(() => [characterController.position.x, characterController.position.z]);
    await page.keyboard.down('KeyS');
    await frames(20);
    await page.keyboard.up('KeyS');
    const keyWalk = await evaluate(([x, z]) => +Math.hypot(characterController.position.x - x, characterController.position.z - z).toFixed(2), p0);
    assert.ok(keyWalk > 0.5, 'the keys move you: ' + keyWalk);
    await pickMode(g, 'tdm', true);
    assert.equal((await where(g)).mode, 'tdm');
    // Plugged in again with the trigger still held: nothing fires until it is pressed anew
    const held = await evaluate(() => game.weapons[game.activeWeapon].ammo);
    await evaluate(() => { __press(7, true); __plug(true); });
    await frames(8);
    assert.equal(await evaluate(() => game.weapons[game.activeWeapon].ammo), held, 'a trigger held through the reconnect does not fire');
    await evaluate(() => __press(7, false));
    await frames(3);
    out.reconnect = { paused: true, ammoWhileUnplugged: unplugged.ammo, keyboardWalked: keyWalk };

    // The five added modes, started from MODES; each plays for real for some seconds, then is taken to its result
    const modes = {};
    const run = async (name, ms, how) => {
        if ((await where(g)).match) await toLive(g);
        // Team deathmatch is one round on a five-minute clock of real time, which slow frames use up: it is held
        if (name === 'tdm') await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });
        await frames(3);
        const at = await where(g);
        assert.equal(at.mode, name, JSON.stringify(at));
        const m = modes[name] = { bots: await play(g, ms, how) };
        assert.ok(m.bots.moved > 0, name + ' bots move: ' + JSON.stringify(m.bots));
        await shot(g, `5-${name}`);
        return m;
    };
    const tdm = await run('tdm', 6000);
    tdm.shot = await fireUp(g);
    assert.ok(tdm.shot.after < tdm.shot.before, 'the pad fires after the reconnect: ' + JSON.stringify(tdm.shot));
    // The mode list scrolls, with BACK pinned over its foot: the D-pad still goes down it one card a press
    await tap(g, 'MENU');
    await choose(g, '[data-act="modes"]');
    await go(g, '[data-mode="wave"]');
    const listed = await evaluate(() => [...document.querySelectorAll('#main-menu .mm-view[data-view="modes"] > .mm-btn')].map((b) => b.dataset.mode || b.dataset.act));
    const focused = () => evaluate(() => { const f = gamepadController.navFocus; return f && (f.dataset.mode || f.dataset.act); });
    const trail = [await focused()];
    for (let i = 1; i < listed.length; i++) { await tap(g, 'DOWN'); trail.push(await focused()); }
    assert.deepEqual(trail, listed);
    out.modeList = trail.length;
    await tap(g, 'A');   // BACK
    await tap(g, 'MENU');
    await until(g, () => !mainMenu.open);
    for (const name of ['gungame', 'elim', 'duel', 'retakes']) {
        await pickMode(g, name, false);
        await run(name, 6000, { untilMoved: name === 'duel' });
    }
    // One of them to its end and result card, by the game's own damage path
    await pickMode(g, 'duel', false);
    for (let i = 0; i < 12 && !(await resultCard(g)); i++) {
        await toLive(g);
        await winLive(g);
        await toBuy(g);
    }
    await until(g, () => { const el = document.getElementById('v30-md-result'); return el && el.classList.contains('visible'); });
    modes.duel.result = (await resultCard(g)).slice(0, 80);
    await shot(g, '5-duel-result');
    await tap(g, 'B');
    await frames(3);
    out.modes = modes;
    await evaluate(() => { if (!mainMenu.open) mainMenu.show('pause'); mainMenu.setView('main'); });
    await frames(3);

    // A custom game and a training drill, from MODES
    await choose(g, '[data-act="modes"]');
    await choose(g, '#main-menu [data-act="custom"]');
    await choose(g, '#main-menu [data-a="new"][data-v="clutch"]');
    await choose(g, '#main-menu [data-a="play"]');
    await until(g, () => !!V30.scenario.active() && !mainMenu.open);
    await toLive(g);
    await play(g, 3000);
    out.custom = await evaluate(() => ({ label: V30.scenario.active().label, mode: currentModeId(), enemies: enemyObjects.filter((e) => e.isActive && !e.hit).length }));
    await shot(g, '5-custom');
    await evaluate(() => V30.scenario.exit());
    await frames(3);
    await evaluate(() => { if (!mainMenu.open) mainMenu.show('pause'); mainMenu.setView('main'); });
    await frames(3);
    await choose(g, '[data-act="modes"]');
    await choose(g, '#main-menu [data-act="training"]');
    await tap(g, 'RB');   // the DRILLS tab
    await choose(g, '#main-menu [data-tr="start"][data-v="flick"]');
    await until(g, () => aimTrainer.active && !mainMenu.open);
    await evaluate(() => { aimTrainer.countdown = 0; });   // the 3 s count in, cut short
    await until(g, () => aimTrainer.state === 'live');
    await fire(g);
    await frames(5);
    await shot(g, '5-training');
    await evaluate(() => { aimTrainer.t = 999; });
    await until(g, () => aimTrainer.state === 'done');
    out.training = await evaluate(() => ({ mode: currentModeId(), drill: aimTrainer.drill, state: aimTrainer.state }));
    await evaluate(() => { tacticalDirector.setGameMode('wave'); mainMenu.show('pause'); mainMenu.setView('main'); });
    await frames(3);

    // Spectating: the broadcast desk
    await choose(g, '[data-act="broadcast"]');
    await evaluate(HOLD_CARD_CLOCK);
    await choose(g, '[data-bc="watch"]');
    await until(g, () => matchMode.active && V25.ai.v30.state().spectator);
    await frames(3);
    assert.equal(await evaluate(() => !!document.querySelector('.v30-bc-go')), true, 'a watched match opens with its intro card');
    await until(g, () => !!(gamepadController.navFocus && gamepadController.navFocus.classList.contains('v30-bc-go'))).catch(() => {});
    await choose(g, '.v30-bc-go');
    assert.equal(await evaluate(() => !!document.getElementById('v30-bc-intro')), false, 'the pad sends the card away');
    await frames(5);
    await toLive(g);
    const watched = await play(g, 6000);
    out.broadcast = Object.assign({ watching: await evaluate(() => V30.broadcast.watching()) }, watched);
    assert.ok(watched.moved > 0);
    await shot(g, '5-spectate-broadcast');
    // Spectating through the Squad AI setting, then the same mode with Squad AI off
    await evaluate(() => { tacticalDirector.setGameMode('wave'); });
    const squadSetting = async (value) => {
        await evaluate(() => { if (!mainMenu.open) mainMenu.show('pause'); mainMenu.setView('main'); });
        await frames(2);
        await page.click('#main-menu [data-act="settings"]');
        await page.evaluate((v) => document.querySelector(`#setting-ai-squad-pills [data-aisquad="${v}"]`).click(), value);
        await evaluate(() => settingsManager.toggleSettings(false));
        await frames(2);
        assert.equal(await evaluate(() => game.userSettings.aiSquad), value);
    };
    await squadSetting('spectate');
    await choose(g, '[data-act="modes"]');
    await choose(g, '[data-mode="match"]');
    await choose(g, '#main-menu [data-act="play"]');
    await until(g, () => matchMode.active && !mainMenu.open);
    await toLive(g);
    const spec = await play(g, 5000);
    out.squadSpectate = Object.assign(await where(g), spec);
    assert.equal(out.squadSpectate.watching, true);
    assert.ok(spec.moved > 0);
    await shot(g, '5-spectate-squad');
    await evaluate(() => { tacticalDirector.setGameMode('wave'); });
    await squadSetting('off');
    // The broadcast desk drew its map at random and left it picked. A plain bot stands still once it is beyond the
    // activity radius (60 m at low quality), and one over 32 m away circles its post, 5 m out. On Icebox every circle
    // reaches past the radius from the attack spawn, walk included, so all five can end up standing. So this match is
    // on Ascent, where four of the circles stay inside it
    await evaluate(() => tacticalDirector.cycleMapPreset('ascent'));
    await choose(g, '[data-act="modes"]');
    await choose(g, '[data-mode="match"]');
    await choose(g, '#main-menu [data-act="play"]');
    await until(g, () => matchMode.active && !mainMenu.open);
    await toLive(g);
    const walked = await walk(g);
    const off = await play(g, 5000);
    out.aiOff = Object.assign(await where(g), off, { walked });
    assert.equal(out.aiOff.squad, false, 'no squad AI');
    assert.equal(await evaluate(() => V30.aimind.active()), false);
    assert.ok(off.moved > 0, 'the plain bots still play: ' + JSON.stringify(out.aiOff) + ' bots at ' + await evaluate(() => enemyObjects.filter((e) => e.isActive && !e.hit)
        .map((e) => `${Math.round(e.mesh.position.distanceTo(characterController.position))}m ${e.tier}`).join(', ')));
    await shot(g, '5-ai-off');

    const [programs, watermark] = await programState(page);
    out.programs = [programs, watermark];
    report(5, out);
    assert.equal(programs, watermark, 'no shader is compiled after warm-up');
    assert.deepEqual(errors, []);
});
