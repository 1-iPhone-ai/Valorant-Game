// Ascension ACCESS (V3.0 block): the first-visit tour, settings search, HUD and crosshair profiles with checked codes,
// cues that do not rely on colour, reduced motion, sound levels, captions for sounds, optional ability text and the
// career's resume wording, driven through the real menus with the keyboard, the mouse and a scripted controller.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { bootStandIn: boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const SHOTS = process.env.ACCESS_SHOTS || '';
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/access-${name}.png` }); };

// A scripted stand-in for navigator.getGamepads(): standard mapping, 18 buttons
function fakePad() {
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard',
        axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
}
const BTN = { A: 0, B: 1, LB: 4, RB: 5, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

const open = async (options) => {
    const g = await boot(Object.assign({ file: GAME, quality: 'low', viewport: { width: 1280, height: 720 } }, options));
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    g.page.setDefaultTimeout(180000);
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    // A tap: held for exactly one game frame, released inside the page (a slow software frame would otherwise let a
    // held direction repeat before the release arrives)
    g.press = async (name) => {
        await g.evaluate((i) => new Promise((done) => {
            const f0 = frameIndex;
            __press(i, true);
            const tick = () => { if (frameIndex > f0) { __press(i, false); done(); } else requestAnimationFrame(tick); };
            requestAnimationFrame(tick);
        }), BTN[name]);
        await g.frames(2);
    };
    return g;
};
// The bots' shots do nothing (the game's own intangibility window), so a slow run cannot get the player killed midway
const shielded = (g, on = true) => g.evaluate((on) => { agentSystem.reynaDismissUntil = on ? 1e12 : 0; }, on);
const reload = async (g) => {
    await g.page.reload();
    await g.page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0 && V26.competitive.state().booted, null, { timeout: 180000 });
    await g.evaluate(() => setQualitySettings('low'));
    await g.frames(4);
};
const focused = (g) => g.evaluate(() => { const a = document.activeElement; return a ? (a.dataset.v30a || a.dataset.v30aTour || a.dataset.act || a.dataset.k || a.id || a.tagName) : null; });

// Steers the controller's focus to an element with the D-pad alone, by where the two are on screen (a held direction
// repeats on a slow frame, so it corrects from either side)
async function padTo(g, selector) {
    const trail = [];
    for (let i = 0; i < 40; i++) {
        const at = await g.evaluate((selector) => {
            const t = document.querySelector(selector), f = gamepadController.navFocus;
            const name = f ? (f.dataset.k || f.dataset.v30a || f.dataset.v30aTour || f.dataset.act || f.id || f.textContent.slice(0, 14)) + (f.isConnected ? '' : ' (gone)') : 'none';
            if (!t) return { name, dir: 'missing' };
            if (!f || !f.isConnected) return { name, dir: 'DOWN' };
            if (f === t) return { name, dir: null };
            const a = f.getBoundingClientRect(), b = t.getBoundingClientRect();
            if (b.top < a.bottom - 1 && b.bottom > a.top + 1) return { name, dir: b.left > a.left ? 'RIGHT' : 'LEFT' };
            return { name, dir: b.top > a.top ? 'DOWN' : 'UP' };
        }, selector);
        if (at.dir === null) return true;
        trail.push(`${at.name} ${at.dir}`);
        if (at.dir === 'missing') break;
        await g.press(at.dir);
    }
    return trail.join(' > ');
}

test('The tour is offered once, skippable and replayable, and settings search finds options by keyboard and controller', { timeout: 900000 }, async () => {
    const g = await open({ menu: true, initScript: fakePad });
    const { page, errors, frames, evaluate, press } = g;
    await frames(3);
    const start = await evaluate(() => {
        const card = document.getElementById('v30a-card');
        return { card: !!card && !card.hidden, state: V30.access.onboarding.state(), hints: game.userSettings.v30AbilityHints, cues: game.userSettings.v30Cues, motion: game.userSettings.reducedMotion, classes: document.body.className,
            column: Array.from(document.querySelectorAll('.mm-view[data-view="main"] .mm-btn')).filter((b) => b.offsetParent).slice(0, 2).map((b) => b.dataset.act) };
    });
    assert.deepEqual([start.card, start.state, start.hints, start.cues, start.motion], [true, 'new', false, false, false], 'a first visit: offered, and every option off');
    assert.ok(!/v30a-/.test(start.classes), 'nothing changes the page until chosen: ' + start.classes);
    assert.deepEqual(start.column, ['play', 'hq'], 'the offer does not move the menu');
    await shot(page, 'start');

    // Keyboard: Right to the offer, Enter takes it; Enter walks the steps; the game stands still under it
    await page.keyboard.press('ArrowRight');
    assert.equal(await focused(g), 'tour');
    await page.keyboard.press('Enter');
    await frames(1);
    assert.deepEqual(await evaluate(() => [V30.access.onboarding.step(), V30.holdSim(), gamepadController.menuRoot().id]), [0, true, 'v30a-tour']);
    assert.equal(await focused(g), 'next');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    assert.equal(await evaluate(() => V30.access.onboarding.step()), 2);
    await shot(page, 'tour-abilities');
    // Escape skips it; the offer does not come back, also after a reload
    await page.keyboard.press('Escape');
    await frames(1);
    assert.deepEqual(await evaluate(() => [V30.access.onboarding.state(), !!document.getElementById('v30a-tour'), document.getElementById('v30a-card').hidden, mainMenu.open]), ['skipped', false, true, true]);
    await reload(g);
    assert.deepEqual(await evaluate(() => [V30.access.onboarding.state(), !!document.querySelector('#v30a-card:not([hidden])')]), ['skipped', false]);

    // Controller: Settings, the bumper to the Accessibility page, replay the tour, B steps back, finish it
    assert.equal(await padTo(g, '#main-menu [data-act="settings"]'), true, 'the pad reaches SETTINGS');
    await press('A');
    assert.equal(await evaluate(() => game.settingsOpen), true);
    await press('LB');
    assert.equal(await evaluate(() => document.querySelector('.settings-tab-btn.active').dataset.tab), 'access');
    assert.equal(await padTo(g, '#settings-tab-access [data-v30a="tour"]'), true, 'the pad reaches REPLAY THE TOUR');
    await press('A');
    assert.deepEqual(await evaluate(() => [V30.access.onboarding.step(), game.settingsOpen]), [0, false]);
    await press('A');
    await press('A');
    await press('B');
    assert.equal(await evaluate(() => V30.access.onboarding.step()), 1, 'B steps back');
    for (let i = 0; i < 8 && await evaluate(() => V30.access.onboarding.step()) !== -1; i++) {
        assert.equal(await padTo(g, '#v30a-tour [data-v30a-tour="next"]'), true);
        await press('A');
    }
    assert.deepEqual(await evaluate(() => [V30.access.onboarding.step(), V30.access.onboarding.state(), game.settingsOpen, document.querySelector('.settings-tab-btn.active').dataset.tab]),
        [-1, 'done', true, 'access'], 'finished, and back where it was opened');

    // Search by keyboard: "/" focuses it, letters do not reach the game, Enter goes to the option and focuses its control
    await evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('/');
    assert.equal(await focused(g), 'v30a-search');
    await page.keyboard.type('minimap');
    assert.deepEqual(await evaluate(() => [game.settingsOpen, !!document.querySelector('#v30a-results [data-v30a-hit]')]), [true, true], 'typing p did not close settings');
    await shot(page, 'search');
    await page.keyboard.press('Enter');
    await frames(1);
    const hit = await evaluate(() => {
        const row = document.querySelector('#settings-panel .v30a-hit');
        return { tab: document.querySelector('.settings-tab-btn.active').dataset.tab, text: row && row.textContent.toLowerCase(), inside: !!row && row.contains(document.activeElement), results: document.getElementById('v30a-results').hidden };
    });
    assert.ok(hit.tab === 'audio' && hit.text.includes('minimap') && hit.inside && hit.results, JSON.stringify(hit));
    // Words people use: subtitles finds captions; Escape empties, then closes the search and keeps the settings open
    assert.ok((await evaluate(() => V30.access.search('subtitles'))).some((r) => r.page === 'ACCESSIBILITY' && /captions/i.test(r.label)));
    assert.deepEqual(await evaluate(() => V30.access.search('zzzz nothing')), []);
    // Coming back to the box, typing replaces the old words; Down goes to the first result
    await page.focus('#v30a-search');
    await page.keyboard.type('crosshair');
    assert.equal(await page.inputValue('#v30a-search'), 'crosshair');
    await page.keyboard.press('ArrowDown');
    assert.equal(await evaluate(() => document.activeElement.dataset.v30aHit), '0');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    assert.deepEqual(await evaluate(() => [game.settingsOpen, document.getElementById('v30a-results').hidden, document.getElementById('v30a-search').value]), [true, true, '']);

    // Search by controller: FIND, a topic, a result
    assert.equal(await padTo(g, '#v30a-find-btn'), true, 'the pad reaches FIND');
    await press('A');
    assert.ok(await evaluate(() => document.querySelectorAll('#v30a-results [data-v30a-topic]').length >= 8 && !!document.querySelector('#v30a-results [data-v30a-key="a"]')), 'topics and on-screen keys');
    assert.equal(await padTo(g, '#v30a-results [data-v30a-topic="motion"]'), true, 'the pad reaches a topic');
    await press('A');
    await press('A');
    assert.ok(await evaluate(() => { const r = document.querySelector('#settings-panel .v30a-hit'); return !!r && /motion/i.test(r.textContent) && r.contains(gamepadController.navFocus); }), 'the pad lands on the reduced motion control');
    await press('B');
    assert.equal(await evaluate(() => game.settingsOpen), false);
    assert.deepEqual(errors, []);
});

test('Options: cues without colour, reduced motion, sound levels, sound captions and ability text work in a match', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, errors, frames, evaluate } = g;
    // The squads cast nothing: which agents are dealt differs from boot to boot, and a teammate with a heal (Sage, Skye)
    // puts the player back over 30 health before the frame that would draw the low-health words
    // (the buy phase is 15 s of wall clock, and the frames and clicks below take seconds under software rendering: it is
    // held open from the call that starts it)
    await evaluate(() => { game.userSettings.breakables = false; tacticalDirector.setGameMode('match'); matchMode.phaseEndsAt = performance.now() + 900000; V25.ai.v30.state().noUtil = true; });
    await frames(4);
    await shielded(g);
    assert.deepEqual(await evaluate(() => [matchMode.phase, !!document.getElementById('v30a-abil'), !!document.getElementById('v30a-spike'), /v30a-/.test(document.body.className),
        V30.access.radarBlip({ fillStyle: '' }, 0, 0, 3)]), ['buy', false, false, false, false], 'off by default: no ability text, no extra labels, the radar as before');

    // Turned on through the Accessibility page
    await evaluate(() => { settingsManager.toggleSettings(true); settingsManager.switchTab('access'); });
    for (const [name, value] of [['cues', 'on'], ['palette', 'safe'], ['abilityHints', 'on'], ['soundCaptions', 'on'], ['reducedMotion', 'on']]) await page.click(`#settings-tab-access [data-v30a-set="${name}"][data-v="${value}"]`);
    await shot(page, 'tab');
    const set = await evaluate(() => ({ s: [game.userSettings.v30Cues, game.userSettings.v30Palette, game.userSettings.v30AbilityHints, game.userSettings.v30SoundCaptions, game.userSettings.reducedMotion],
        enemy: game.userSettings.enemyHighlightColor, v27: V27.animation.cfg.reducedMotion, cls: ['v30a-cues', 'v30a-safe', 'v30a-still'].every((c) => document.body.classList.contains(c)) }));
    assert.deepEqual(set, { s: [true, 'safe', true, true, true], enemy: 'yellow', v27: true, cls: true });
    await evaluate(() => settingsManager.toggleSettings(false));
    await frames(3);
    await page.waitForFunction(() => { const el = document.getElementById('v30a-abil'); return !!el && !el.hidden; }, null, { timeout: 30000 });

    // Ability text in the buy phase: the agent's own four, with the ability bar's keys
    const abil = await evaluate(() => { const el = document.getElementById('v30a-abil'); return { shown: !!el && !el.hidden, text: el && el.textContent, desc: ABILITY_DESC[game.activeAgent], keys: el && Array.from(el.querySelectorAll('kbd')).map((k) => k.textContent) }; });
    assert.ok(abil.shown && abil.desc.every((d) => abil.text.includes(d)), 'ability descriptions: ' + abil.text);
    assert.deepEqual(abil.keys, ['C', 'Q', 'E', 'X']);
    await shot(page, 'buy-hints');
    await evaluate(() => { matchMode.phaseEndsAt = performance.now(); });
    await page.waitForFunction(() => matchMode.phase === 'live' && document.getElementById('v30a-abil').hidden, null, { timeout: 120000 });

    // Reduced motion: an explosion's shake and a slide's tilt do not move the camera
    const still = await evaluate(() => {
        window.__ue = window.updateEnemies; window.updateEnemies = () => {};
        const before = [camera.rotation.x, camera.rotation.y, camera.rotation.z];
        fxKit.shakeAt(camera.position.x, camera.position.y, camera.position.z, 1);
        fxKit.applyShake(performance.now(), 0.016);
        const cc = characterController, was = [cc.slideTimer, cc.grounded];
        cc.slideTimer = 1; cc.grounded = true;
        slideCamera.update(0.5);
        const roll = slideCamera.applied;
        cc.slideTimer = was[0]; cc.grounded = was[1];
        return { moved: Math.abs(camera.rotation.x - before[0]) + Math.abs(camera.rotation.y - before[1]) + Math.abs(camera.rotation.z - before[2]), trauma: fxKit.trauma, roll, anim: getComputedStyle(document.getElementById('ability-bar')).transitionDuration };
    });
    assert.ok(still.moved < 1e-6 && still.trauma === 0 && still.roll === 0, JSON.stringify(still));
    assert.ok(parseFloat(still.anim) <= 0.001, 'HUD transitions are instant: ' + still.anim);

    // Damage from the right says so; low health and the spike are words; the feed names teams with shapes
    await shielded(g, false);
    // The hit's words last 0.9 s and a feed line 5 s of real time, less than a few software frames can take: both are read
    // by the call that causes them (after the feed's observer has run)
    const brief = await evaluate(async () => {
        const a = -camera.rotation.y + Math.PI / 2;
        takeDamage(1, { x: characterController.position.x + Math.sin(a) * 8, y: 1.7, z: characterController.position.z - Math.cos(a) * 8 });
        agentSystem.reynaDismissUntil = 1e12;
        game.health = 22;
        tacticalDirector.matchBotPlant('A', performance.now());
        addCustomKillFeedMessage('<span style="color:#38f6ff">Ally</span> [Vandal] <span style="color:#ff4655">Foe</span>');
        const hit = document.querySelector('.v30a-dmg');
        const dmg = hit && hit.textContent;
        await null;
        const foes = Array.from(document.querySelectorAll('#kill-feed .v30a-enemy'));
        return { dmg, ally: Array.from(document.querySelectorAll('#kill-feed .v30a-ally')).map((e) => e.textContent), foe: foes.map((e) => e.textContent),
            foeColour: foes.length ? getComputedStyle(foes[foes.length - 1]).color : null };
    });
    assert.match(brief.dmg || '', /HIT RIGHT/);
    await page.waitForFunction(() => { const s = document.getElementById('v30a-spike'), l = document.getElementById('v30a-lowhp'); return s && !s.hidden && l && !l.hidden; }, null, { timeout: 60000 });
    const words = Object.assign(brief, await evaluate(() => ({ spike: document.getElementById('v30a-spike').textContent, low: document.getElementById('v30a-lowhp').textContent })));
    assert.match(words.spike, /SPIKE PLANTED · SITE A · \d+s/);
    assert.ok(await evaluate(() => document.getElementById('v30a-spike').getBoundingClientRect().top >= document.getElementById('notification').getBoundingClientRect().bottom), 'the spike words sit under the announcement, not on it');
    assert.match(words.low, /LOW HEALTH 22/);
    assert.ok(words.ally.includes('Ally') && words.foe.includes('Foe'), JSON.stringify(words));
    assert.equal(words.foeColour, 'rgb(255, 158, 27)', 'enemies are orange in the blue and orange scheme');
    // The radar: enemies are triangles (three corners, not an arc) and the planted spike a lettered square
    const radar = await evaluate(() => {
        const calls = [];
        const ctx = new Proxy({ getTransform: () => ({ a: 1, b: 0 }) }, { get: (t, k) => (k in t ? t[k] : (...args) => calls.push([k, ...args])), set: (t, k, v) => { t[k] = v; return true; } });
        const drew = V30.access.radarBlip(ctx, 0, 0, 3.4);
        V30.access.radarMarks(ctx, characterController.position.x, characterController.position.z, 2, 80);
        return { drew, corners: calls.filter((c) => c[0] === 'lineTo').length, s: calls.some((c) => c[0] === 'fillText' && c[1] === 'S') };
    });
    assert.deepEqual(radar, { drew: true, corners: 2, s: true });
    await shot(page, 'match-cues');

    // Sound captions: a step to the right is named with its side; a far one is not
    const captions = await evaluate(() => {
        soundFX.ensureContext();
        const a = -camera.rotation.y + Math.PI / 2, at = (d) => [camera.position.x + Math.sin(a) * d, 1, camera.position.z - Math.cos(a) * d];
        const near = at(14), far = at(70);
        soundFX.at(near[0], near[1], near[2], () => soundFX.enemyStep());
        soundFX.at(far[0], far[1], far[2], () => soundFX.enemyGunshot());
        return Array.from(document.querySelectorAll('#v30a-sounds div')).map((e) => e.textContent);
    });
    assert.ok(captions.includes('[Footsteps ▶ right]'), JSON.stringify(captions));
    assert.ok(!captions.some((c) => /Gunfire ▶/.test(c)), 'nothing from beyond hearing: ' + JSON.stringify(captions));

    // Sound levels: a category at 0 makes no voice, the others still do, and the master setting is left as it was
    const voices = await evaluate(() => {
        const ctx = soundFX.ensureContext(), real = ctx.createOscillator.bind(ctx);
        let n = 0;
        ctx.createOscillator = () => { n++; return real(); };
        const count = (fn) => { const before = n; fn(); return n - before; };
        const full = count(() => soundFX.spikePlant());
        V30.access.volume('spike', 0);
        const off = count(() => soundFX.spikePlant()), other = count(() => soundFX.hitTick());
        V30.access.volume('spike', 100);
        ctx.createOscillator = real;
        return { full, off, other, master: game.userSettings.masterVolume, voice: V30.access.voiceVolume() };
    });
    assert.ok(voices.full > 0 && voices.off === 0 && voices.other > 0, JSON.stringify(voices));
    assert.deepEqual([voices.master, voices.voice], [100, 1]);

    // Reset to defaults turns all of it off again (the palette gives the enemy colour back) and keeps saved profiles
    await evaluate(() => { V30.access.onboarding.skip(); V30.access.crosshair.saveSlot(1); V30.access.hud.saveSlot(2); settingsManager.toggleSettings(true); });
    await page.click('#settings-reset-btn');
    await frames(2);
    assert.deepEqual(await evaluate(() => [V30.access.onboarding.state(), !!game.userSettings.v30XhSlots[1], !!game.userSettings.v30HudSlots[2]]), ['skipped', true, true]);
    assert.deepEqual(await evaluate(() => [game.userSettings.v30Cues, game.userSettings.v30Palette, game.userSettings.reducedMotion, game.userSettings.enemyHighlightColor,
        V27.animation.cfg.reducedMotion, /v30a-(cues|safe|still)/.test(document.body.className)]), [false, 'default', false, 'red', false, false]);
    assert.deepEqual(errors, []);
});

test('HUD and crosshair profiles: edited by keyboard, mouse and controller, shared as checked codes, readable when wide', { timeout: 900000 }, async () => {
    const g = await open({ initScript: fakePad });
    const { page, errors, frames, evaluate, press } = g;
    await evaluate(() => { tacticalDirector.setGameMode('match'); });
    await frames(4);
    await shielded(g);
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });
    // The mode bar is as wide as its clock text: measured once the longer time ("14:59", not "0:14") has been drawn
    await frames(2);
    const IDS = ['#minimap-container', '.hud .vitals-panel', '#ability-bar', '.hud .ammo-display', '#weapon-selector', '#tactical-top-bar'];
    const rects = () => evaluate((ids) => ids.map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }), IDS);
    const original = await rects();
    assert.match(await evaluate(() => document.getElementById('round-timer').textContent), /^1\d:\d\d$/);

    await evaluate(() => { settingsManager.toggleSettings(true); settingsManager.switchTab('access'); });
    await page.click('[data-v30a="hud"]');
    await frames(2);
    const clock = await evaluate(() => matchMode.phaseEndsAt - performance.now());
    assert.deepEqual(await evaluate(() => [gamepadController.menuRoot().id, game.settingsOpen, V30.holdSim()]), ['v30a-hud', false, true]);
    await shot(page, 'hud-editor');

    // Keyboard: the chosen part (health) moves right and up, grows, and the radar is hidden through its own setting
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowUp', '+', '+']) await page.keyboard.press(k);
    await frames(1);
    const moved = await rects();
    assert.ok(moved[1][0] > original[1][0] + 20 && moved[1][1] < original[1][1] && moved[1][2] > original[1][2], JSON.stringify([original[1], moved[1]]));
    await page.click('[data-k="pick:radar"]');
    await page.keyboard.press('v');
    assert.deepEqual(await evaluate(() => [game.userSettings.showMinimap, getComputedStyle(document.getElementById('minimap-container')).display, V30.access.hud.get('radar').on]), [false, 'none', false]);
    await page.keyboard.press('v');
    // Mouse: the ability bar's outline is dragged up and left
    const box = await page.locator('.v30a-handle[data-hud="abilities"]').boundingBox();
    await page.mouse.move(box.x + 20, box.y + box.height - 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 20 - 128, box.y + box.height - 10 - 72, { steps: 3 });
    await page.mouse.up();
    await frames(1);
    assert.deepEqual(await evaluate(() => V30.access.hud.get('abilities')), { x: -10, y: -10, s: 100, on: true });
    // Controller: the size buttons are reachable, and pushed far off the screen a part is brought back
    await evaluate(() => gamepadController.setNavFocus(document.querySelector('[data-k="pick:weapons"]')));
    await press('A');
    assert.equal(await padTo(g, '[data-k="bigger"]'), true, 'the pad reaches the size buttons');
    await press('A');
    assert.equal(await evaluate(() => V30.access.hud.get('weapons').s), 105);
    await evaluate(() => V30.access.hud.set('weapons', { x: 90, y: 90 }));
    const inside = await rects();
    assert.ok(inside[4][0] + inside[4][2] <= 1281 && inside[4][1] + inside[4][3] <= 721, 'kept on screen: ' + inside[4]);
    assert.ok(Math.abs(await evaluate(() => matchMode.phaseEndsAt - performance.now()) - clock) < 1500, 'the round clock stood still under the editor');

    // Profile 1, then Default puts everything exactly back, then profile 1 again
    await page.click('[data-k="save:0"]');
    const custom = await rects();
    await page.click('[data-k="preset:default"]');
    await frames(1);
    assert.deepEqual(await rects(), original, 'the default layout is the untouched HUD');
    await page.click('[data-k="load:0"]');
    await frames(1);
    assert.deepEqual(await rects(), custom);
    // The same, read in the task that presses Default: the places are right at once, with no later layout pass to put
    // them right. (A pass run between the choice and its classes once left the health panel lifted for a moment.)
    const atOnce = await evaluate((ids) => {
        document.querySelector('[data-k="preset:default"]').click();
        return ids.map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; });
    }, IDS);
    assert.deepEqual(atOnce, original, 'the default layout is the untouched HUD as soon as it is chosen');
    await page.click('[data-k="load:0"]');
    await frames(1);
    assert.deepEqual(await rects(), custom);

    // Codes: exported, imported, and refused when damaged, out of range, unknown or oversized, with nothing changed
    await page.click('[data-k="export"]');
    const code = await page.inputValue('#v30a-hud-code');
    assert.match(code, /^V30HUD1\.[A-Za-z0-9_-]+\.[0-9a-f]{8}$/);
    const forged = (data) => evaluate((data) => {
        const b = btoa(JSON.stringify(data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        return `V30HUD1.${b}.${V30.hash('V30HUD1.' + b).toString(16).padStart(8, '0')}`;
    }, data);
    const base = { v: 1, els: {}, size: 100, radar: 1, hints: 1 };
    const bad = [
        code.slice(0, -1) + (code.endsWith('0') ? '1' : '0'), 'hello', 'x'.repeat(5000),
        await forged(Object.assign({}, base, { els: { vitals: [500, 0, 100, 1] } })),
        await forged(Object.assign({}, base, { els: { nosuchpart: [0, 0, 100, 1] } })),
        await forged(Object.assign({}, base, { els: { vitals: [0, 0, 100, '1); background:url(x'] } })),
        await forged(Object.assign({}, base, { size: 4000 }))
    ];
    for (const text of bad) {
        await page.fill('#v30a-hud-code', text);
        await page.click('[data-k="import"]');
        assert.ok(await evaluate(() => document.querySelector('#v30a-hud .v30a-status').classList.contains('bad')), 'refused: ' + text.slice(0, 40));
    }
    assert.deepEqual(await rects(), custom, 'a refused code changes nothing');
    await page.click('[data-k="preset:default"]');
    await page.fill('#v30a-hud-code', code);
    await page.click('[data-k="import"]');
    await frames(1);
    assert.deepEqual(await rects(), custom, 'the exported code restores the layout');
    await press('B');
    assert.deepEqual(await evaluate(() => [!!document.getElementById('v30a-hud'), game.settingsOpen]), [false, true], 'B closes the editor, back to settings');

    // Crosshair profiles: save, change, load; a code with a bad colour is refused
    await evaluate(() => settingsManager.switchTab('crosshair'));
    await page.click('[data-v30a="xh-save"][data-i="0"]');
    await page.click('[data-v30a="xh-export"]');
    const xh = await page.inputValue('#v30a-xh-code');
    assert.match(xh, /^V30XH1\./);
    await evaluate(() => { game.userSettings.crosshairColor = '#2bf0a5'; game.userSettings.crosshairBaseGap = 4; });
    await page.click('[data-v30a="xh-load"][data-i="0"]');
    assert.deepEqual(await evaluate(() => [game.userSettings.crosshairColor, game.userSettings.crosshairBaseGap]), ['#ffffff', 13]);
    const badXh = await evaluate(() => {
        const b = btoa(JSON.stringify({ c: 'red;x', d: true, o: true, z: 6, l: 10, t: 2, g: 13, b: 'dynamic' })).replace(/=+$/, '');
        return V30.access.crosshair.import(`V30XH1.${b}.${V30.hash('V30XH1.' + b).toString(16).padStart(8, '0')}`);
    });
    assert.equal(badXh.ok, false);
    assert.equal(await evaluate(() => game.userSettings.crosshairColor), '#ffffff');
    await shot(page, 'crosshair-profiles');
    await evaluate(() => settingsManager.toggleSettings(false));

    // Ultrawide and 1080p: the changed and the default layout stay inside the screen; a damaged stored layout is repaired
    for (const [w, h] of [[2560, 1080], [1920, 1080], [1280, 720]]) {
        await page.setViewportSize({ width: w, height: h });
        await frames(3);
        const now = await rects();
        assert.ok(now.every((r) => r[0] >= -1 && r[1] >= -1 && r[0] + r[2] <= w + 1 && r[1] + r[3] <= h + 1), `${w}x${h}: ${JSON.stringify(now)}`);
        await shot(page, `custom-${w}x${h}`);
    }
    // The presets add no overlap that the untouched HUD does not already have, at 720p and ultrawide
    const PARTS = IDS.concat(['#controls-hint-box', '#fps-display']);
    const overlaps = () => evaluate((sels) => {
        const r = sels.map((s) => { const n = document.querySelector(s), b = n && n.getBoundingClientRect(); return b && b.width > 2 && b.height > 2 && getComputedStyle(n).visibility !== 'hidden' ? b : null; });
        const out = [];
        for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
            if (r[i] && r[j] && r[i].left < r[j].right - 1 && r[j].left < r[i].right - 1 && r[i].top < r[j].bottom - 1 && r[j].top < r[i].bottom - 1) out.push(sels[i] + ' + ' + sels[j]);
        }
        return out;
    }, PARTS);
    for (const [w, h] of [[1280, 720], [2560, 1080]]) {
        await page.setViewportSize({ width: w, height: h });
        await evaluate(() => V30.access.hud.preset('default'));
        await frames(3);
        const base = await overlaps();
        for (const preset of ['large', 'focus']) {
            await evaluate((p) => V30.access.hud.preset(p), preset);
            await frames(3);
            assert.deepEqual((await overlaps()).filter((o) => !base.includes(o)), [], `${preset} at ${w}x${h}`);
            await shot(page, `${preset}-${w}x${h}`);
        }
    }
    await evaluate(() => V30.access.hud.preset('default'));

    const repaired = await evaluate(() => {
        game.userSettings.v30Hud = { radar: [999, 0, 100, 1], junk: [0, 0, 100, 1], vitals: [3, 0, 100, 1] };
        game.userSettings.v30HudSlots = ['nonsense', 5];
        game.userSettings.v30Vol = { weapons: 900, spike: 'loud' };
        V30.emit('settingsLoaded');
        return [game.userSettings.v30Hud, game.userSettings.v30HudSlots, game.userSettings.v30Vol.weapons, game.userSettings.v30Vol.spike];
    });
    assert.deepEqual(repaired, [{ vitals: [3, 0, 100, 1] }, [null, null, null], 100, 100]);
    assert.deepEqual(errors, []);
});

// Wins the round in play through the game's damage path
async function winRound(g) {
    // The buy phase is looked at and skipped in one call: at a few seconds a frame it runs out between two calls, and
    // "skipping" it then timed out the live round that had followed
    const skipped = await g.evaluate(() => {
        if (matchMode.phase !== 'buy') return false;
        matchMode.phaseEndsAt = performance.now(); replayDirector.stop();
        return true;
    });
    if (skipped) await g.frames(3);
    const before = await g.evaluate(() => matchMode.us);
    for (let i = 0; i < 12; i++) {
        await g.evaluate(() => { for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso'); });
        await g.frames(3);
        if (await g.evaluate((b) => matchMode.us > b, before)) return;
    }
    assert.fail('the round did not end');
}

test('Career: the pause menu and the start screen say exactly which round and score a save resumes at', { timeout: 900000 }, async () => {
    const g = await open({ menu: true });
    const { page, errors, frames, evaluate } = g;
    const launched = await evaluate(() => {
        V30.access.onboarding.skip();
        const made = V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
        const accepted = V30.career.accept(V30.career.offers().find((o) => o.role === 'starter').id);
        return made.ok && accepted.ok && V30.career.playFixture().ok;
    });
    assert.ok(launched);
    await frames(4);
    const cardText = () => evaluate(() => { const c = document.getElementById('v30a-career'); return c && !c.hidden ? c.textContent : null; });
    await evaluate(() => mainMenu.show('pause'));
    await frames(2);
    let text = await cardText();
    assert.match(text, /Round 1 · you 0 : 0 them/);
    assert.match(text, /resumes at the start of round 1, score 0 : 0/);
    assert.match(text, /only cancels the match/);
    await evaluate(() => mainMenu.resume());
    assert.equal(await cardText(), null);

    await winRound(g);
    // (the round highlight that follows is ended first: the menu is opened on the match, not on a replay)
    await evaluate(() => { replayDirector.stop(); mainMenu.show('pause'); });
    await frames(2);
    text = await cardText();
    assert.match(text, /resumes at the start of round 2, score 1 : 0/);
    assert.match(text, /forfeits the fixture/);
    await shot(page, 'career-pause');
    await evaluate(() => mainMenu.resume());
    await frames(2);
    // A tab that goes hidden mid-match pauses it (a controller holds no pointer lock that would)
    await evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; });
    assert.deepEqual(await evaluate(() => [mainMenu.open, mainMenu.kind]), [true, 'pause']);

    // The page is closed: the start screen and the career home name the same resume point, and it is what loads
    await reload(g);
    assert.equal(await evaluate(() => document.getElementById('v30-val-hq').textContent), 'RESUME ROUND 2 (1 : 0)');
    // ...and the tile says it once: the line under it names the opponent only
    assert.match(await evaluate(() => document.getElementById('v30-val-hq').closest('button').getAttribute('data-sub')), /^vs \S[^()]*$/);
    await page.click('[data-act="hq"]');
    await frames(2);
    assert.match(await evaluate(() => document.querySelector('#v30-view-hq .v30a-resume').textContent), /resumes at the start of round 2, score 1 : 0/);
    await shot(page, 'career-resume');
    const resumed = await evaluate(() => { const r = V30.career.playFixture(); return [r.ok, r.resumedFrom, matchMode.round, matchMode.us, matchMode.them]; });
    assert.deepEqual(resumed, [true, 2, 2, 1, 0]);
    assert.deepEqual(errors, []);
});

test('Search finds calibration; HUD presets leave your radar and hint choice; overlays leave the browser its keys; Reduce flashes softens the damage flash', { timeout: 900000 }, async () => {
    const g = await open();
    const { errors, frames, evaluate } = g;

    assert.ok((await evaluate(() => V30.access.search('calibrate'))).some((h) => h.tab === 'controls'), '"calibrate" finds the controller page');

    // What you turned off stays off under Large and Focus; what a preset hid comes back; Default shows everything
    const shown = () => evaluate(() => [game.userSettings.showMinimap, game.userSettings.showHints]);
    const preset = async (name) => { await evaluate((n) => V30.access.hud.preset(n), name); await frames(1); return shown(); };
    await evaluate(() => V30.access.hud.set('radar', { on: false }));
    assert.deepEqual(await preset('large'), [false, true]);
    assert.deepEqual(await preset('focus'), [false, false]);
    assert.deepEqual(await preset('large'), [false, true], 'the hint a preset hid is back, the radar you hid is not');
    await evaluate(() => V30.access.hud.set('hints', { on: false }));
    assert.deepEqual(await preset('large'), [false, false]);
    assert.deepEqual(await preset('focus'), [false, false]);
    assert.deepEqual(await preset('default'), [true, true]);

    // Under an overlay, reload and the browser's shortcuts are not swallowed, and the game does not act on them
    await evaluate(() => { settingsManager.toggleSettings(true); settingsManager.switchTab('access'); });
    await g.page.click('[data-v30a="hud"]');
    await frames(2);
    assert.equal(await evaluate(() => V30.holdSim()), true);
    const taken = (init) => evaluate((init) => {
        const e = new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init));
        const ai = game.botAbilityAI;
        document.body.dispatchEvent(e);
        return [e.defaultPrevented, game.botAbilityAI === ai];
    }, init);
    assert.deepEqual(await taken({ code: 'F5', key: 'F5' }), [false, true]);
    assert.deepEqual(await taken({ code: 'KeyR', key: 'r', ctrlKey: true }), [false, true]);
    await evaluate(() => { document.querySelector('#v30a-hud [data-k="done"]')?.click(); });
    await evaluate(() => settingsManager.toggleSettings(false));

    // Reduce flashes turns the full damage flash into the soft one, whichever is switched first
    const soft = () => evaluate(() => document.body.classList.contains('v30-dmgflash-soft'));
    assert.equal(await soft(), false);
    await evaluate(() => { game.userSettings.reduceFlashes = true; settingsManager.applyAccessibility(); });
    assert.equal(await soft(), true);
    await evaluate(() => { game.userSettings.reduceFlashes = false; settingsManager.applyAccessibility(); });
    assert.equal(await soft(), false);

    // The Tendencies switch says when it really applies
    assert.match(await evaluate(() => document.getElementById('setting-ai-mind-pills').closest('.settings-control-row').textContent), /OFF: the squad AI without them, at once\. ON applies from the next match/);
    assert.deepEqual(errors, []);
});
