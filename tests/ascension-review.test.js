// Ascension review: the problems an adversarial pass found in the merged career, headquarters and playbook, each held
// by the behaviour that was broken.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const open = async (options) => {
    const g = await boot(Object.assign({ file: GAME, quality: 'low' }, options));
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
    const r = await g.evaluate(() => V30.career.playFixture());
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

