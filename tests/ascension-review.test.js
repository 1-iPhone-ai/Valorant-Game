// Ascension review: the problems an adversarial pass found in the merged career, headquarters and playbook, each held
// by the behaviour that was broken.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { bootStandIn: boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const open = async (options) => {
    const g = await boot(Object.assign({ file: GAME, quality: 'low' }, options));
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    g.page.setDefaultTimeout(180000);
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    await g.frames(3);
    return g;
};
// A career with its first trial accepted, on a map and agent that the fixture does not use
const trialCareer = (g) => g.evaluate(() => {
    V30.career.create({ slot: 1, path: 'player', role: 'INITIATOR', agent: 'sova', seed: 5, name: 'Sender' });
    V30.career.accept(V30.career.offers()[0].id);
    const map = V30.career.nextFixture().map;
    tacticalDirector.cycleMapPreset(map === 'split' ? 'haven' : 'split');
    agentSystem.selectAgent('jett');
    return { fixtureMap: map, map: game.mapPreset, agent: game.activeAgent };
});
const launch = async (g) => {
    // (the buy phase is held from the start: it is 15 s of wall clock, which the frames below can outlast)
    const r = await g.evaluate(() => { const r = V30.career.playFixture(); matchMode.phaseEndsAt = performance.now() + 600000; return r; });
    assert.equal(r.ok, true, JSON.stringify(r));
    await g.page.waitForFunction(() => matchMode.active && V25.ai.v30.state().active, null, { timeout: 120000 });
    await g.frames(3);
};
const where = (g) => g.evaluate(() => ({ map: game.mapPreset, agent: game.activeAgent }));

test('A crafted save code cannot put markup or a broken page into the headquarters', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        V30.career.create({ slot: 1, path: 'player', seed: 5, name: 'Sender' });
        V30.career.accept(V30.career.offers()[0].id);
        const code = V30.store.exportCode(1).code;
        // Anyone can edit a code and give it a matching checksum
        const prefix = code.slice(0, code.indexOf('.') + 1);
        const raw = new TextDecoder().decode(Uint8Array.from(atob(code.slice(prefix.length)), (c) => c.charCodeAt(0)));
        const nl = raw.indexOf('\n'), header = JSON.parse(raw.slice(0, nl));
        const pack = (edit) => {
            const data = JSON.parse(raw.slice(nl + 1));
            edit(data);
            const body = JSON.stringify(data);
            const h = Object.assign({}, header, { len: body.length, sum: V30.hash(body).toString(16).padStart(8, '0') });
            let bin = '';
            for (const b of new TextEncoder().encode(JSON.stringify(h) + '\n' + body)) bin += String.fromCharCode(b);
            return prefix + btoa(bin);
        };
        const mark = '<img src=x onerror="window.__injected=1">';
        const result = { week: 1, us: 1, them: 0, won: true, opponent: { name: 'THEM' }, money: {}, relations: [], chem: 1, chemAfter: 1, rating: null };
        const edits = {
            untouched: () => {},
            numberAsMarkup: (d) => { d.lastResult = Object.assign({}, result, { coach: { trust: mark, d: 1 } }); },
            playerName: (d) => { d.world.players[0].n = '<img src=x>'; },
            emptyResult: (d) => { d.lastResult = {}; },
            holeInHistory: (d) => { d.history = [null]; },
            textRating: (d) => { d.history = [{ id: 'x', r: 'high' }]; },
            // Module data is the module's own: a play may be called anything
            playName: (d) => { d.ext.playbook = { v: 1, slots: [] }; d.ext.note = { label: 'A<B' }; }
        };
        const out = {};
        for (const [name, edit] of Object.entries(edits)) {
            const res = V30.store.importCode(2, pack(edit));
            out[name] = res.ok ? 'ok' : res.reason;
        }
        // What the attack is after: open the headquarters on the imported copy
        V30.store.importCode(3, pack(edits.numberAsMarkup));
        const loaded = V30.career.load(3).ok;
        mainMenu.show('pause');
        V30.openView('hq');
        return { out, loaded };
    });
    await g.frames(5);
    assert.equal(await g.evaluate(() => window.__injected), undefined, 'markup from a save ran in the headquarters');
    assert.deepEqual(r.out, { untouched: 'ok', numberAsMarkup: 'invalid', playerName: 'invalid', emptyResult: 'invalid', holeInHistory: 'invalid', textRating: 'invalid', playName: 'ok' });
    assert.equal(r.loaded, false);
    assert.deepEqual(g.errors, []);
    await g.page.close();
});

test('A fixture gives back the map and the agent, and a forgotten career gives back the squad setting', { timeout: 900000 }, async () => {
    const g = await open();
    const start = await trialCareer(g);
    const mine = { map: start.map, agent: 'jett' };
    assert.deepEqual(await where(g), mine);

    await launch(g);
    assert.deepEqual(await where(g), { map: start.fixtureMap, agent: 'sova' });
    await g.evaluate(() => tacticalDirector.setGameMode('wave'));
    await g.frames(3);
    assert.deepEqual(await where(g), mine, 'after leaving the fixture');

    // Straight from the fixture into an ordinary match: it starts on the player's own map with their own agent
    await launch(g);
    await g.evaluate(() => tacticalDirector.setGameMode('match'));
    await g.page.waitForFunction(() => matchMode.active, null, { timeout: 120000 });
    await g.frames(3);
    assert.deepEqual(await where(g), mine, 'in the next quick match');
    assert.equal(await g.evaluate(() => V26.competitive.state().currentMatch.careerFixtureId || null), null);

    // A competitive lobby opened from the result screen offers this map and agent: its match keeps both
    await launch(g);
    await g.evaluate(() => matchMode.finish(performance.now(), { surrendered: true }));
    await g.frames(3);
    await g.evaluate(() => V26.ui.openCompetitiveLobby({ ranked: false }));
    await g.frames(2);
    await g.evaluate(() => document.getElementById('v26-lobby-lock').click());
    await g.page.waitForFunction(() => matchMode.active && matchMode.phase !== 'over', null, { timeout: 120000 });
    await g.frames(3);
    assert.deepEqual(await where(g), { map: start.fixtureMap, agent: 'sova' }, 'in the match the lobby set up');
    await g.evaluate(() => tacticalDirector.setGameMode('wave'));
    await g.frames(3);
    assert.deepEqual(await where(g), mine, 'after the match the lobby set up');

    // A map the player picks after the result is theirs: leaving the screen does not undo it
    await launch(g);
    await g.evaluate(() => matchMode.finish(performance.now(), { surrendered: true }));
    await g.frames(3);
    const chosen = await g.evaluate(() => { const m = ['icebox', 'lotus', 'bind'].find((x) => x !== game.mapPreset); tacticalDirector.cycleMapPreset(m); return m; });
    await g.evaluate(() => tacticalDirector.setGameMode('wave'));
    await g.frames(3);
    assert.deepEqual(await where(g), { map: chosen, agent: 'jett' });

    // A manager's fixture forces the spectator squad; erasing the saves mid-match must not leave it behind
    await g.evaluate(() => { game.userSettings.aiSquad = 'on'; V30.career.create({ slot: 2, path: 'coach', seed: 11, name: 'Boss' }); });
    await launch(g);
    assert.equal(await g.evaluate(() => game.userSettings.aiSquad), 'spectate');
    await g.evaluate(() => { game.userSettings.localStorageEnabled = false; settingsManager.wipeStorage(); });
    assert.equal(await g.evaluate(() => game.userSettings.aiSquad), 'on');
    assert.deepEqual(g.errors, []);
    await g.page.close();
});

test('The career result screen shows names as plain text; an ordinary match keeps its profile links', { timeout: 900000 }, async () => {
    const g = await open();
    const screen = () => g.evaluate(() => {
        const o = document.getElementById('match-result');
        const names = Array.from(o.querySelectorAll('[data-v26-profile]'));
        return {
            names: names.length,
            links: names.filter((n) => getComputedStyle(n).cursor === 'pointer' || getComputedStyle(n).textDecorationLine !== 'none').length,
            invites: /Click any AI player name/.test(o.textContent)
        };
    });
    await trialCareer(g);
    await launch(g);
    await g.evaluate(() => matchMode.finish(performance.now(), { surrendered: true }));
    await g.frames(3);
    const career = await screen();
    assert.ok(career.names > 0, 'the scoreboard lists the players');
    assert.deepEqual({ links: career.links, invites: career.invites }, { links: 0, invites: false });
    assert.equal(await g.evaluate(() => !!document.getElementById('v30-career-continue')), true);

    await g.evaluate(() => tacticalDirector.setGameMode('match'));
    await g.page.waitForFunction(() => matchMode.active && V25.ai.v30.state().active, null, { timeout: 120000 });
    await g.frames(3);
    await g.evaluate(() => matchMode.finish(performance.now(), { surrendered: true }));
    await g.frames(3);
    const quick = await screen();
    assert.ok(quick.links > 0, 'quick play names still open profiles');
    assert.equal(quick.invites, true);
    assert.deepEqual(g.errors, []);
    await g.page.close();
});

test('At 1280x720 the whole pause menu is on screen, and keyboard focus stays visible on a shorter one', { timeout: 600000 }, async () => {
    const g = await open({ menu: true, viewport: { width: 1280, height: 720 } });
    await g.evaluate(() => mainMenu.show('pause'));
    await g.frames(3);
    const buttons = () => g.evaluate(() => Array.from(document.querySelectorAll('#main-menu .mm-view.active .mm-btn'))
        .filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(); return { act: b.dataset.act, top: r.top, bottom: r.bottom }; }));
    const all = await buttons();
    assert.ok(all.length >= 12, 'the pause menu has its buttons');
    assert.deepEqual(all.filter((b) => b.top < 0 || b.bottom > 720).map((b) => b.act), [], 'buttons off screen');

    await g.page.setViewportSize({ width: 1024, height: 560 });
    await g.frames(3);
    // Up from the first button goes to the last, which this height cannot show without scrolling
    await g.page.keyboard.press('ArrowDown');
    await g.page.keyboard.press('ArrowUp');
    await g.page.keyboard.press('ArrowUp');
    await g.frames(2);
    const focus = await g.evaluate(() => { const b = document.activeElement, r = b.getBoundingClientRect(); return { act: b.dataset.act, top: r.top, bottom: r.bottom }; });
    assert.equal(focus.act, all[all.length - 1].act);
    assert.ok(focus.top >= 0 && focus.bottom <= 560, 'the focused button is off screen: ' + JSON.stringify(focus));
    assert.deepEqual(g.errors, []);
    await g.page.close();
});

test('A fixture resumed after a reload gives the player the gun, armour and ult charge they held', { timeout: 900000 }, async () => {
    const g = await open();
    const skip = () => g.evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
    await trialCareer(g);
    await launch(g);
    assert.equal(await g.evaluate(() => matchMode.phase), 'buy');
    await g.evaluate(() => { game.creds = 9000; tacticalDirector.buyGun('phantom'); game.shield = 50; game.ultPoints = 3; });
    await skip();
    await g.frames(3);
    for (let i = 0; i < 12 && !(await g.evaluate(() => matchMode.us > 0)); i++) {
        await g.evaluate(() => {
            for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso');
            // What the player holds is read in the pause after the round, so the next round has not begun
            if (matchMode.phase === 'post') matchMode.phaseEndsAt = performance.now() + 600000;
        });
        await g.frames(3);
    }
    const held = await g.evaluate(() => ({ primary: loadout.primary, shield: game.shield, ult: game.ultPoints, us: matchMode.us, dead: matchMode.playerDead }));
    assert.deepEqual({ primary: held.primary, us: held.us, dead: held.dead }, { primary: 'phantom', us: 1, dead: false });

    await g.page.reload();
    await g.page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0 && V26.competitive.state().booted, null, { timeout: 180000 });
    await g.evaluate(() => setQualitySettings('low'));
    await g.frames(6);
    await g.evaluate(() => { loadout.sidearm = 'frenzy'; });   // left in hand by some other match
    await launch(g);
    assert.deepEqual(await g.evaluate(() => ({ round: matchMode.round, primary: loadout.primary, sidearm: loadout.sidearm, inHand: loadout.primarySlot() === game.activeWeapon, shield: game.shield, ult: game.ultPoints })),
        { round: 2, primary: 'phantom', sidearm: 'classic', inHand: true, shield: held.shield, ult: held.ult });
    assert.deepEqual(g.errors, []);
    await g.page.close();
});

test('A play that browser storage refused inside a career is not reported as saved', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        V30.career.create({ slot: 1, path: 'player', seed: 5, name: 'Sender' });
        const play = () => Object.assign(V30.playbook.draftFrom('split:A'), { name: 'KEPT' });
        const fine = V30.playbook.save(0, play()).warnings;
        const real = Storage.prototype.setItem;
        Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
        let full;
        try { full = V30.playbook.save(1, play()).warnings; } finally { Storage.prototype.setItem = real; }
        return { fine, full };
    });
    const unsaved = (list) => list.some((w) => /this session only/.test(w));
    assert.equal(unsaved(r.fine), false, JSON.stringify(r.fine));
    assert.equal(unsaved(r.full), true, JSON.stringify(r.full));
    await g.page.close();
});

test('A surrender or an abandonment never scores past the format', { timeout: 600000 }, async () => {
    const g = await open();
    const { page, frames, evaluate } = g;
    // The score given to the other side, for each way a match is won
    assert.deepEqual(await evaluate(() => {
        const c = V26.competitive, f = c.MATCH_FORMATS;
        return [[0, 0, f.short], [6, 2, f.short], [3, 1, { winTarget: 4, winByTwo: false }], [5, 9, f.competitive], [12, 9, f.competitive], [14, 15, f.competitive]].map((a) => c.forfeitScore.apply(null, a));
    }), [7, 7, 4, 13, 14, 16]);

    // [F10] in a short match you lead 6 : 2 ends it at 7, not 8
    await evaluate(() => {
        window.__v26SkipBanners = true;
        V26.competitive.setMatchFormat('short');
        tacticalDirector.setGameMode('match');
        V26.competitive.evaluateSurrenderVote = () => ({ ok: true, passed: true, yesCount: 5, total: 5, votes: [] });
    });
    await frames(4);
    assert.equal(await evaluate(() => matchMode.cfg.winTarget), 7);
    await evaluate(() => { matchMode.us = 6; matchMode.them = 2; });
    await page.keyboard.press('F10');
    await page.click('#v26-surr-go');
    await page.waitForFunction(() => matchMode.phase === 'over', null, { timeout: 60000 });
    assert.deepEqual(await evaluate(() => [matchMode.us, matchMode.them]), [6, 7]);
    assert.deepEqual(g.errors, []);
});
