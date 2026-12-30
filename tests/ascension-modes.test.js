// Ascension custom games (V3.0 block MODES): the scenario service leaves no records and puts everything back, every
// added mode plays to an end, impossible set-ups are refused, share codes survive a round trip and no tampering, the
// editor works with mouse and controller, and a ranked match or career fixture is not left without asking.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { bootStandIn: boot, closeBrowser } = require('./harness');
const { drawSmall } = require('./ascension-demos-kit');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
// A click, a fill or a screenshot waits on software-rendered frames, and Playwright's 30 s default for them has run out
// on CI: they get the harness's loading budget. Most of a frame is the 3D scene's pixels, which nothing here looks at,
// so it is drawn small (not for screenshots)
const open = async (options) => {
    const g = await boot(Object.assign({ file: GAME, quality: 'low' }, options));
    g.page.setDefaultTimeout(180000);
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    if (!process.env.MODES_SHOTS) await drawSmall(g);
    await g.evaluate(() => {
        window.__events = [];
        for (const n of ['scenario.start', 'scenario.end', 'scenario.exit', 'modes.start', 'modes.end']) V30.on(n, (e) => window.__events.push({ n, e }));
    });
    return g;
};
const noErrors = (g) => assert.deepEqual(g.errors.filter((e) => !/ERR_FAILED|net::/.test(e)), []);
const until = (g, fn, arg) => g.page.waitForFunction(fn, arg === undefined ? null : arg, { timeout: 180000, polling: 50 });
const skipPhase = (g) => g.evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
const killEnemies = (g) => g.evaluate(() => {
    for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso');
});
// A custom run's GET READY is 3 s of wall clock, which a few software-rendered frames can outlast: the next one is held
// open until the test ends it (live() below)
const holdBuy = (g) => g.evaluate(() => { const off = V30.on('roundStart', ({ mode }) => { mode.phaseEndsAt = performance.now() + 900000; off(); }); });
// Into the live part of the round that is about to start or is in its pause
async function live(g) {
    for (let i = 0; i < 40; i++) {
        // Looked at and skipped in one call: a phase that ends between two calls would have its successor, a live round, timed out
        const phase = await g.evaluate(() => {
            const p = matchMode.phase;
            if (p !== 'live' && p !== 'over') { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); }
            return p;
        });
        if (phase === 'live' || phase === 'over') return;
        await g.frames(2);
    }
    assert.fail('no live round');
}
const result = (g) => g.evaluate(() => {
    const el = document.getElementById('v30-md-result');
    return el && el.classList.contains('visible') ? el.textContent.replace(/\s+/g, ' ') : null;
});
// The result card takes keys once it has focused its first button (a moment after it opens)
const armed = (g) => until(g, () => !!(document.activeElement && document.activeElement.closest('#v30-md-result')));
// A mode picked in the menu's MODES list, then PLAY
async function pickMode(g, mode) {
    await g.evaluate(() => mainMenu.show('pause'));
    await g.page.click('#main-menu [data-act="modes"]');
    await g.page.click(`#main-menu [data-mode="${mode}"]`);
    await g.page.click('#main-menu [data-act="play"]');
    await g.frames(3);
}
// Everything this browser has stored: localStorage and every IndexedDB store
const stored = (g) => g.evaluate(async () => {
    const ls = {}, db = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); }
    const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    for (const info of await indexedDB.databases()) {
        const d = await req(indexedDB.open(info.name));
        for (const s of Array.from(d.objectStoreNames)) db[info.name + '/' + s] = JSON.stringify(await req(d.transaction(s, 'readonly').objectStore(s).getAll()));
        d.close();
    }
    return { ls, db };
});
const setting = (g) => g.evaluate(() => ({
    mode: currentModeId(), map: game.mapPreset, agent: game.activeAgent, aiSquad: game.userSettings.aiSquad, weapon: game.activeWeapon,
    guns: [game.primaryVariant, game.sniperVariant, game.pistolVariant], creds: game.creds, squad: V25.ai.v30.state().active,
    roster: V25.ai.v30.state().externalRoster, xp: progression.xp, level: progression.level
}));
const RETAKE = {
    id: 'test.retake', label: 'B retake', map: 'bind', side: 'defend', objective: 'retake',
    team: [{ agentId: 'omen', weapon: 'phantom', armor: 25, hp: 80 }, { agentId: 'jett' }, { agentId: 'sova', weapon: 'sheriff' }],
    enemies: [{ weapon: 'vandal' }, { weapon: 'spectre', hp: 60 }, { weapon: 'operator' }],
    spike: { state: 'planted', site: 'B', secondsLeft: 40 }, timeLimit: 45, seed: 11, note: 'reconstructed'
};

test('Scenario: no ranked, career, competitive or profile records, and everything comes back on exit', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, frames, evaluate } = g;
    await evaluate(() => {
        game.userSettings.localStorageEnabled = true;
        game.userSettings.aiSquad = 'off';
        V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
        tacticalDirector.cycleMapPreset('haven');
        agentSystem.selectAgent('sage');
        switchWeapon('knife');
        settingsManager.saveToStorage();
        progression.save();
        rankedLadder.save && rankedLadder.save();
    });
    await frames(20);
    const before = await stored(g), was = await setting(g);
    assert.equal(was.map, 'haven');

    // The spike is a wall-clock timer (40 s here): at a few seconds a frame it was read late, and ran out before the
    // defuse below was through. As the round goes live and puts the spike down, the time is noted and the timer is pushed
    // back by ten minutes; the read below takes both off again
    await evaluate(() => {
        const off = V30.on('roundLive', () => {
            off();
            window.__plantedAt = performance.now();
            tacticalDirector.spikeDetonateAt += 600000;
        });
    });
    const started = await evaluate((def) => V30.scenario.start(def), RETAKE);
    assert.deepEqual(started, { ok: true });
    await frames(5);
    const setup = await evaluate(() => {
        const S = V25.ai.v30.state(), a = V30.scenario.active(), tag = document.getElementById('v30-md-tag');
        return {
            id: a.id, label: a.label, phase: a.phase, mode: currentModeId(), map: game.mapPreset, agent: game.activeAgent,
            health: game.health, shield: game.shield, gun: game.weapons[game.activeWeapon].gunId,
            allies: S.blue.filter((x) => x.kind === 'ally').map((x) => [x.agentId, x.gun, x.alive]),
            enemies: S.red.map((x) => [x.gun, x.ref.health, x.ref.isActive && !x.ref.hit]),
            tag: tag.classList.contains('visible') && tag.textContent, events: __events.map((x) => x.n)
        };
    });
    assert.equal(setup.mode, 'custom');
    assert.equal(setup.map, 'bind');
    assert.equal(setup.agent, 'omen');
    assert.deepEqual([setup.health, setup.shield, setup.gun], [80, 25, 'phantom']);
    assert.deepEqual(setup.allies, [['jett', 'vandal', true], ['sova', 'sheriff', true]]);
    assert.deepEqual(setup.enemies, [['vandal', 100, true], ['spectre', 60, true], ['operator', 100, true]]);
    assert.match(setup.tag, /CUSTOM SCENARIO.*B retake.*RECONSTRUCTED.*Not ranked, not career/);
    assert.deepEqual(setup.events, ['scenario.start']);

    await live(g);
    await frames(3);
    const planted = await evaluate(() => ({ spike: tacticalDirector.spikeState, site: tacticalDirector.activeSpikeSiteKey, left: (tacticalDirector.spikeDetonateAt - 600000 - window.__plantedAt) / 1000, canPlant: matchMode.canPlayerPlant(), sub: document.getElementById('round-substatus').textContent }));
    assert.equal(planted.spike, 'planted');
    assert.equal(planted.site, 'B');
    assert.ok(planted.left > 25 && planted.left <= 40, 'spike timer ' + planted.left);
    assert.match(planted.sub, /SPIKE AT B/);

    // The attackers die, then the player defuses with the real key: the objective decides it
    await killEnemies(g);
    await frames(3);
    assert.equal(await evaluate(() => V30.scenario.active().result), null, 'eliminating everyone does not defuse the spike');
    await evaluate(() => {
        const p = tacticalDirector.activeSpikeSitePos;
        game.health = 80;
        characterController.position.set(p.x + 0.5, characterController.standHeight, p.z);
        characterController.prevSimPosition.copy(characterController.position);
    });
    await page.keyboard.down('f');
    // The defuse is 4 s of play, 40 frames at the least: stepped on the game's clock, with the key held
    await evaluate(() => V25.ai.dev.fast(8000));
    await until(g, () => V30.scenario.active().result !== null);
    await page.keyboard.up('f');
    const end = await evaluate(() => __events.filter((x) => x.n === 'scenario.end').map((x) => ({ won: x.e.won, reason: x.e.reason, id: x.e.def.id, kills: x.e.stats.kills })));
    assert.deepEqual(end, [{ won: true, reason: 'SPIKE DEFUSED', id: 'test.retake', kills: 3 }]);
    assert.match(await result(g), /OBJECTIVE COMPLETE.*nothing here counts toward ranked, career or your profile/);

    // R restarts the same scenario from its start
    await armed(g);
    await holdBuy(g);
    await page.keyboard.press('r');
    await frames(5);
    const again = await evaluate(() => ({ a: V30.scenario.active(), health: game.health, spike: tacticalDirector.spikeState }));
    assert.equal(again.a.result, null);
    assert.equal(again.a.phase, 'buy');
    assert.equal(again.health, 80);
    assert.equal(await result(g), null);

    // This time the player is killed and the teammates with them: a loss
    await live(g);
    await evaluate(() => {
        for (const a of V25.ai.v30.state().blue) if (a.kind === 'ally') { a.alive = false; a.hp = 0; a.g.visible = false; }
        takeDamage(9999);
    });
    await until(g, () => V30.scenario.active().result !== null);
    assert.equal(await evaluate(() => V30.scenario.active().result.won), false);
    assert.match(await result(g), /OBJECTIVE FAILED/);

    assert.equal((await evaluate(() => V30.scenario.exit())).ok, true);
    await frames(8);
    assert.deepEqual(await setting(g), was);
    assert.equal(await evaluate(() => V30.scenario.active()), null);
    assert.equal(await evaluate(() => document.getElementById('v30-md-tag').classList.contains('visible')), false);
    assert.equal(await evaluate(() => __events.filter((x) => x.n === 'scenario.exit').length), 1);

    const afterRun = await stored(g);
    assert.deepEqual(afterRun.db, before.db, 'IndexedDB is unchanged');
    const changed = Object.keys(Object.assign({}, before.ls, afterRun.ls)).filter((k) => before.ls[k] !== afterRun.ls[k]);
    assert.deepEqual(changed, ['valorant_v30_modes_results'], 'only the custom results key is written');
    assert.deepEqual(JSON.parse(afterRun.ls.valorant_v30_modes_results), { custom: { played: 2, won: 1 } });
    noErrors(g);
});

test('Scenario: post-plant, clutch and plant drills reach their ends; a match in progress is not thrown away', { timeout: 900000 }, async () => {
    const g = await open();
    const { frames, evaluate } = g;
    const run = async (def) => {
        // A drill's time limit is wall clock (30 s here), which the frames between going live and the next steps can
        // outlast: the round is held from the moment it goes live, and the drills that want it out of time end it below
        await evaluate(() => { const off = V30.on('roundLive', ({ mode }) => { mode.phaseEndsAt = performance.now() + 900000; off(); }); });
        const r = await evaluate((d) => V30.scenario.start(d), def);
        assert.deepEqual(r, { ok: true });
        await frames(4);
        await live(g);
        await frames(2);
    };
    const ended = async () => {
        await until(g, () => V30.scenario.active().result !== null);
        return evaluate(() => V30.scenario.active().result);
    };

    // Post-plant, attacking: the spike goes off
    await run({ map: 'ascent', side: 'attack', objective: 'plant', team: [{}, {}], enemies: [{}, {}], spike: { state: 'planted', site: 'A', secondsLeft: 30 } });
    await evaluate(() => { tacticalDirector.spikeDetonateAt = performance.now(); });
    assert.deepEqual(await ended(), { won: true, reason: 'SPIKE DETONATED' });

    // Clutch: alone against three, no spike; all three fall
    await run({ map: 'split', side: 'attack', objective: 'elim', team: [{}], enemies: [{}, {}, {}], timeLimit: 30 });
    assert.equal(await evaluate(() => V25.ai.v30.state().blue.length), 1);
    assert.equal(await evaluate(() => matchMode.canPlayerPlant()), false, 'no spike to plant');
    await killEnemies(g);
    assert.deepEqual(await ended(), { won: true, reason: 'ALL DEFENDERS ELIMINATED' });

    // The same drill defending: running the clock out leaves the enemy standing, so it is not won
    await run({ map: 'split', side: 'defend', objective: 'elim', team: [{}], enemies: [{}], timeLimit: 30 });
    await evaluate(() => { matchMode.phaseEndsAt = performance.now(); });
    assert.deepEqual(await ended(), { won: false, reason: 'TIME RAN OUT' });

    // Carried spike: the clock runs out on the attackers
    await run({ map: 'haven', side: 'attack', objective: 'plant', team: [{}], enemies: [{}], spike: { state: 'carried' } });
    assert.equal(await evaluate(() => matchMode.canPlayerPlant()), true);
    await evaluate(() => { matchMode.phaseEndsAt = performance.now(); });
    assert.deepEqual(await ended(), { won: false, reason: 'TIME RAN OUT' });

    // Restart keeps the definition; exit returns to wave mode
    assert.equal((await evaluate(() => V30.scenario.restart())).ok, true);
    await frames(3);
    assert.equal(await evaluate(() => V30.scenario.active().def.map), 'haven');
    await evaluate(() => V30.scenario.exit());
    await frames(3);
    assert.deepEqual(await evaluate(() => [currentModeId(), V30.scenario.restart().reason, V30.scenario.exit().reason]), ['wave', 'not-active', 'not-active']);

    // With a match running, a scenario is refused unless the caller says to leave it
    await evaluate(() => tacticalDirector.setGameMode('match'));
    await frames(3);
    assert.deepEqual(await evaluate((d) => V30.scenario.start(d), RETAKE), { ok: false, reason: 'match-in-progress' });
    assert.equal(await evaluate(() => matchMode.active && currentModeId()), 'match');
    assert.deepEqual(await evaluate((d) => V30.scenario.start(d, { leave: true }), RETAKE), { ok: true });
    await frames(3);
    await evaluate(() => V30.scenario.exit());
    await frames(3);
    assert.equal(await evaluate(() => currentModeId()), 'wave');
    noErrors(g);
});

test('Validation refuses impossible set-ups with a reason', { timeout: 600000 }, async () => {
    const g = await open();
    const report = await g.evaluate((base) => {
        const with_ = (patch) => Object.assign(JSON.parse(JSON.stringify(base)), patch);
        const unit = (patch) => with_({ team: [Object.assign({ agentId: 'omen' }, patch)] });
        const cases = {
            map: with_({ map: 'nowhere' }),
            side: with_({ side: 'north' }),
            elimSpike: with_({ objective: 'elim' }),
            plantDefend: with_({ objective: 'plant' }),
            retakeAttack: with_({ side: 'attack' }),
            retakeNoSpike: with_({ spike: { state: 'none' } }),
            defuseNoSpike: with_({ objective: 'defuse', spike: { state: 'none' } }),
            noSiteC: with_({ spike: { state: 'planted', site: 'C' } }),
            noSite: with_({ spike: { state: 'planted' } }),
            tooLate: with_({ spike: { state: 'planted', site: 'B', secondsLeft: 5 } }),
            noTeam: with_({ team: [] }),
            sixEnemies: with_({ enemies: [{}, {}, {}, {}, {}, {}] }),
            twins: with_({ team: [{ agentId: 'omen' }, { agentId: 'omen' }] }),
            weapon: unit({ weapon: 'railgun' }),
            proto: unit({ weapon: 'constructor' }),
            armor: unit({ armor: 30 }),
            hp: unit({ hp: 0 }),
            offMap: unit({ spawn: { x: 90, z: 0 } }),
            sameSpot: with_({ team: [{ spawn: { x: 1, z: 1 } }, { spawn: { x: 1.2, z: 1 } }] }),
            tooClose: with_({ team: [{ spawn: { x: 1, z: 1 } }], enemies: [{ spawn: { x: 3, z: 1 } }] }),
            time: with_({ timeLimit: 5 }),
            credits: with_({ credits: 100000 }),
            unknown: with_({ god: true })
        };
        const out = {};
        for (const k in cases) { const r = V30.scenario.start(cases[k]); out[k] = r.ok ? 'ACCEPTED' : r.reason; }
        out.valid = V30.scenario.validate(base).ok;
        // A spawn inside a wall is found once the map is there; the map then goes back
        let wall = null;
        navGrid.ensure();
        tacticalDirector.cycleMapPreset('bind');
        navGrid.ensure();
        for (let x = 10; x < 40 && !wall; x++) for (let z = -40; z < 40 && !wall; z++) if (navGrid.blocked[navGrid._cell(x + 0.5, z + 0.5)]) wall = { x: x + 0.5, z: z + 0.5 };
        tacticalDirector.cycleMapPreset('ascent');
        const r = V30.scenario.start(unit({ spawn: wall }));
        out.wall = r.ok ? 'ACCEPTED' : r.reason;
        out.untouched = [game.mapPreset, currentModeId(), V30.scenario.active()];
        return out;
    }, RETAKE);
    const expect = {
        map: /map that exists/, side: /attack or defend/, elimSpike: /no spike/, plantDefend: /attacking objective/, retakeAttack: /defending objective/,
        retakeNoSpike: /planted spike/, defuseNoSpike: /needs a spike/, noSiteC: /no site C/, noSite: /Choose the site/, tooLate: /explodes before/,
        noTeam: /1 to 5 players/, sixEnemies: /1 to 5 players/, twins: /already on this team/, weapon: /unknown weapon/, proto: /unknown weapon/,
        armor: /armor is 0, 25 or 50/, hp: /health is 1 to 100/, offMap: /off the map/, sameSpot: /same spot/, tooClose: /within 4 m/,
        time: /15 to 600/, credits: /0 to 9000/, unknown: /Unknown setting "god"/, wall: /inside a wall/
    };
    for (const k in expect) assert.match(report[k], expect[k], k);
    assert.equal(report.valid, true);
    assert.deepEqual(report.untouched, ['ascent', 'wave', null]);
    noErrors(g);
});

test('Share codes: a round trip keeps the scenario; damaged and crafted codes are refused', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate((base) => {
        const SC = V30.scenario, out = {};
        const def = Object.assign(JSON.parse(JSON.stringify(base)), { label: 'Ünïcode retake <b>', team: [{ agentId: 'omen', spawn: { x: -3.5, z: 7, yaw: 1.2 } }] });
        const code = SC.encode(def).code;
        const back = SC.decode(code);
        out.code = code;
        out.same = SC.encode(back.def).code === code;
        out.def = back.def;
        out.spaced = SC.decode(' ' + code.slice(0, 30) + '\n' + code.slice(30) + ' ').ok;
        const craft = (json) => {
            const body = btoa(unescape(encodeURIComponent(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            return `VG3S1.${body}.${V30.hash('VG3S1:' + body).toString(16).padStart(8, '0')}`;
        };
        const plain = JSON.stringify(back.def);
        const at = 20, flip = code[at] === 'A' ? 'B' : 'A';
        const bad = {
            flipped: code.slice(0, at) + flip + code.slice(at + 1),
            checksum: code.slice(0, -1) + (code.endsWith('0') ? '1' : '0'),
            cut: code.slice(0, code.length - 12),
            prefix: code.replace('VG3S1', 'VG3S9'),
            junk: 'hello there',
            empty: '',
            huge: 'VG3S1.' + 'A'.repeat(20000) + '.00000000',
            notJson: craft('not json'),
            array: craft('[1,2]'),
            polluted: craft(plain.replace('{', '{"__proto__":{"polluted":1},')),
            nested: craft(plain.replace('"spike":{', '"spike":{"constructor":1,')),
            extra: craft(plain.replace('{', '{"cheat":true,')),
            badMap: craft(plain.replace('"map":"bind"', '"map":"__nope"')),
            badHp: craft(plain.replace('"hp":100', '"hp":5000'))
        };
        out.refused = {};
        for (const k in bad) { const d = SC.decode(bad[k]); out.refused[k] = d.ok ? 'ACCEPTED' : d.reason; }
        out.polluted = ({}).polluted;
        return out;
    }, RETAKE);
    assert.match(r.code, /^VG3S1\.[A-Za-z0-9_-]+\.[0-9a-f]{8}$/);
    assert.equal(r.same, true);
    assert.equal(r.spaced, true);
    assert.equal(r.def.label, 'Ünïcode retake <b>');
    assert.deepEqual(r.def.team[0].spawn, { x: -3.5, z: 7, yaw: 1.2 });
    assert.equal(r.def.note, 'reconstructed');
    const expect = {
        flipped: /checksum/, checksum: /checksum/, cut: /cut off|checksum/, prefix: /not a scenario code/, junk: /not a scenario code/, empty: /first/,
        huge: /too long/, notJson: /could not be read/, array: /no scenario/, polluted: /could not be read/, nested: /could not be read/,
        extra: /Unknown setting/, badMap: /map that exists/, badHp: /health is 1 to 100/
    };
    for (const k in expect) assert.match(r.refused[k], expect[k], k);
    assert.equal(r.polluted, undefined);
    noErrors(g);
});

test('Bot skill: teammates and enemy are set apart in the editor, and codes from before stay as written', { timeout: 900000 }, async () => {
    const g = await open({ menu: true, viewport: { width: 1100, height: 680 } });
    const { page, frames, evaluate } = g;
    // Codes: a scenario that leaves teammates unsaid is written as it always was; one that names them round-trips
    const codes = await evaluate((base) => {
        const SC = V30.scenario, old = SC.encode(base).code, back = SC.decode(old);
        const set = SC.decode(SC.encode(Object.assign({}, base, { botProfile: 'beginner', teamProfile: 'elite' })).code);
        const unsaid = SC.encode(Object.assign({}, base, { teamProfile: 'default' })).code;
        return { same: SC.encode(back.def).code === old && unsaid === old, key: 'teamProfile' in back.def, set: [set.def.teamProfile, set.def.botProfile],
            bad: SC.validate(Object.assign({}, base, { teamProfile: 'godlike' })).errors };
    }, RETAKE);
    assert.deepEqual(codes, { same: true, key: false, set: ['elite', 'beginner'], bad: ['Unknown teammate skill profile'] });

    // The editor names both, and each steps on from MY SETTING by itself
    const click = async (sel) => { await page.click('#main-menu ' + sel, { timeout: 180000 }); await frames(1); };
    const rows = () => evaluate(() => Object.fromEntries(Array.from(V30.viewContainer('custom').querySelectorAll('.md-row'))
        .map((r) => [r.querySelector('span').textContent, r.querySelector('b').textContent]).filter(([k]) => / SKILL$/.test(k))));
    await click('[data-act="modes"]');
    await click('[data-act="custom"]');
    await click('[data-a="new"][data-v="retake"]');
    assert.deepEqual(await rows(), { 'TEAMMATE SKILL': 'MY SETTING', 'ENEMY SKILL': 'MY SETTING' });
    await click('[data-a="set"][data-v="teamProfile:1"]');
    assert.deepEqual(await rows(), { 'TEAMMATE SKILL': 'BEGINNER', 'ENEMY SKILL': 'MY SETTING' });
    await click('[data-a="set"][data-v="teamProfile:-1"]');
    await click('[data-a="set"][data-v="teamProfile:-1"]');
    await click('[data-a="set"][data-v="botProfile:1"]');
    assert.deepEqual(await rows(), { 'TEAMMATE SKILL': 'ELITE', 'ENEMY SKILL': 'BEGINNER' });
    await evaluate(() => mainMenu.hide());

    // A run takes each side's own, and your settings come back after it
    const tiers = () => evaluate(() => V25.ai.v30.state().devTiers);
    const before = await tiers();
    const run = async (extra) => {
        assert.deepEqual(await evaluate((d) => V30.scenario.start(d, { leave: true }), Object.assign({}, RETAKE, extra)), { ok: true });
        return tiers();
    };
    assert.deepEqual(await run({ teamProfile: 'elite', botProfile: 'beginner' }), { red: 'beginner', blue: 'elite' });
    assert.deepEqual(await run({ teamProfile: 'advanced' }), { blue: 'advanced' });
    assert.deepEqual(await run({ botProfile: 'expert' }), { red: 'expert' });
    assert.equal(await run({}), null);
    await evaluate(() => V30.scenario.exit());
    assert.deepEqual(await tiers(), before);
    noErrors(g);
});

test('Editor with the mouse: template, rules, spawn picking, save, share, load, play, restart, exit', { timeout: 900000 }, async () => {
    const g = await open({ menu: true, viewport: { width: 1100, height: 680 } });
    const { page, frames, evaluate } = g;
    // A click here costs several software-rendered frames of the 3D scene behind the menu (the map step also rebuilds
    // the map), and one has passed Playwright's 30 s on CI (KNOWN-ISSUES)
    const click = async (sel) => { await page.click('#main-menu ' + sel, { timeout: 180000 }); await frames(1); };
    const text = () => evaluate(() => V30.viewContainer('custom').textContent.replace(/\s+/g, ' '));
    await evaluate(() => { game.userSettings.localStorageEnabled = true; });
    await click('[data-act="modes"]');
    await click('[data-act="custom"]');
    assert.match(await text(), /CUSTOM GAMES.*NEW SCENARIO.*SAVED \(0 \/ 8\)/);
    await click('[data-a="new"][data-v="retake"]');
    assert.match(await text(), /SCENARIO EDITOR.*Ready to play/);

    // Changing the map rebuilds it for the editor, and leaving the editor puts yours back
    await click('[data-a="set"][data-v="map:1"]');
    assert.equal(await evaluate(() => game.mapPreset), 'bind');
    await click('[data-a="set"][data-v="spike:1"]');
    assert.match(await text(), /RETAKE needs a planted spike/);
    assert.equal(await page.isDisabled('#main-menu [data-a="play"]'), true);
    await click('[data-a="set"][data-v="spike:-1"]');
    assert.match(await text(), /Ready to play/);

    // Spawn picking: PLACE, then a click on open floor of the map view
    await click('[data-a="place"][data-v="enemies.0"]');
    const target = await evaluate(() => {
        navGrid.ensure();
        const site = mapLayout().sites.A;
        const open = (x, z) => [-1, 0, 1].every((i) => [-1, 0, 1].every((j) => !navGrid.blocked[navGrid._cell(x + i, z + j)]));
        for (let r = 0; r < 8; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
            const x = Math.floor(site.x) + dx + 0.5, z = Math.floor(site.z) + dz + 0.5;   // a cell centre with open cells round it
            if (open(x, z)) return { x, z };
        }
        return null;
    });
    const box = await page.locator('#main-menu canvas.md-map').boundingBox();
    await page.mouse.click(box.x + (target.x + 50) / 100 * box.width, box.y + (target.z + 50) / 100 * box.height);
    await frames(2);
    assert.match(await text(), /Ready to play/);
    await click('[data-a="set"][data-v="timeLimit:1"]');
    await page.fill('#main-menu [data-f="label"]', 'My bind retake');
    await click('[data-a="save"]');
    assert.match(await text(), /Saved in slot 1\./);
    const saved = await evaluate(() => V30.scenario.slots()[0].def);
    assert.equal(saved.label, 'My bind retake');
    assert.equal(saved.map, 'bind');
    assert.equal(saved.timeLimit, 60);
    assert.ok(Math.abs(saved.enemies[0].spawn.x - target.x) <= 1 && Math.abs(saved.enemies[0].spawn.z - target.z) <= 1, 'the clicked spot: ' + JSON.stringify([saved.enemies[0].spawn, target]));

    // Share, then load the code back after deleting the slot
    await click('[data-a="share"]');
    const code = await page.inputValue('#main-menu [data-f="out"]');
    assert.equal(code, await evaluate(() => V30.scenario.slots()[0].code));
    await click('[data-a="home"]');
    await click('[data-a="delete"][data-v="0"]');
    assert.match(await text(), /SAVED \(0 \/ 8\)/);
    await click('[data-a="code"]');
    await page.fill('#main-menu [data-f="in"]', code.slice(0, -3) + 'zzz');
    await click('[data-a="import"]');
    assert.match(await text(), /cut off|checksum/);
    await page.fill('#main-menu [data-f="in"]', code);
    await click('[data-a="import"]');
    assert.match(await text(), /SCENARIO EDITOR.*Code loaded/);
    assert.equal(await page.inputValue('#main-menu [data-f="label"]'), 'My bind retake');
    await click('[data-a="home"]');
    await click('.mm-view.active [data-act="back"]');
    assert.equal(await evaluate(() => game.mapPreset), 'ascent', 'your map is back once you leave the editor');

    // Load it again and play it
    await click('[data-act="custom"]');
    await click('[data-a="code"]');
    await page.fill('#main-menu [data-f="in"]', code);
    await click('[data-a="import"]');
    // A scenario's GET READY is 3 s of wall time, which a few frames on a slow machine can outlast: every start is held
    // there, so the bots are still on their spawns when they are read
    await evaluate(() => V30.on('roundStart', ({ mode }) => { mode.phaseEndsAt = performance.now() + 600000; }));
    await click('[data-a="play"]');
    await frames(5);
    const playing = await evaluate(() => ({ menu: mainMenu.open, map: game.mapPreset, label: V30.scenario.active().label, e: (() => { const e = V25.ai.v30.state().red[0].ref.mesh.position; return { x: e.x, z: e.z }; })() }));
    assert.equal(playing.menu, false);
    assert.equal(playing.map, 'bind');
    assert.equal(playing.label, 'My bind retake');
    assert.ok(Math.hypot(playing.e.x - saved.enemies[0].spawn.x, playing.e.z - saved.enemies[0].spawn.z) < 1.5, 'the first enemy starts where it was placed');
    await page.screenshot({ path: process.env.MODES_SHOTS ? process.env.MODES_SHOTS + '/playing.png' : undefined });

    // Pause: restart (from a live round, back to its start) and exit from the custom games screen
    await live(g);
    assert.equal(await evaluate(() => V30.scenario.active().phase), 'live');
    await page.keyboard.press('Escape');
    await frames(2);
    await click('[data-act="modes"]');
    await click('[data-act="custom"]');
    assert.match(await text(), /Playing: My bind retake/);
    await click('[data-a="restart"]');
    await frames(3);
    assert.equal(await evaluate(() => V30.scenario.active().phase), 'buy');
    await page.keyboard.press('Escape');
    await frames(2);
    await click('[data-act="modes"]');
    await click('[data-act="custom"]');
    await click('[data-a="exit"]');
    await frames(3);
    assert.deepEqual(await evaluate(() => [currentModeId(), game.mapPreset, V30.scenario.active()]), ['wave', 'ascent', null]);
    noErrors(g);
});

// A scripted stand-in for navigator.getGamepads(), as tests/controller.test.js has
function fakePad() {
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
}
const PAD = { A: 0, B: 1, X: 2, LB: 4, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

// Which way to press next to get from the focused button to another: worked out from where the buttons are, by the rule
// the menus use (the nearest one in the direction pressed), and worked out again after every press (the list scrolls)
function route({ sel, pad }) {
    const root = pad ? gamepadController.menuRoot() : V30.viewContainer('custom').parentElement, t = root.querySelector(sel);
    if (!t) return { missing: true };
    const from = pad ? gamepadController.navFocus : document.activeElement;
    if (from === t) return { there: true };
    const items = gamepadController.focusables(root);
    if (!from || items.indexOf(from) < 0) return { dir: 'DOWN' };
    const at = items.map((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const dirs = { UP: [0, -1], DOWN: [0, 1], LEFT: [-1, 0], RIGHT: [1, 0] };
    const next = (k, [dx, dy]) => {
        let best = -1, score = Infinity;
        at.forEach((b, j) => {
            if (j === k) return;
            const vx = b.x - at[k].x, vy = b.y - at[k].y, along = vx * dx + vy * dy;
            if (along <= 4) return;
            const sc = along + Math.abs(vx * dy - vy * dx) * 2.5;
            if (sc < score) { score = sc; best = j; }
        });
        return best;
    };
    const start = items.indexOf(from), goal = items.indexOf(t), seen = new Map([[start, '']]), queue = [start];
    while (queue.length && !seen.has(goal)) {
        const k = queue.shift();
        for (const name in dirs) { const j = next(k, dirs[name]); if (j >= 0 && !seen.has(j)) { seen.set(j, seen.get(k) || name); queue.push(j); } }
    }
    return { dir: seen.get(goal) || 'DOWN', unreachable: !seen.has(goal) };
}

test('Keyboard only: into the editor, place a spawn and start; the map key is held off during the run', { timeout: 900000 }, async () => {
    const g = await open({ menu: true, viewport: { width: 1100, height: 680 } });
    const { page, frames, evaluate } = g;
    const key = async (k) => { await page.keyboard.press(k); await frames(1); };
    const focused = (sel) => evaluate((sel) => !!document.activeElement && document.activeElement.matches(sel), sel);
    // The menu's own lists go up and down
    const listTo = async (sel) => {
        for (let i = 0; i < 40; i++) { if (await focused(sel)) return; await key('ArrowUp'); }
        assert.fail('not in the list: ' + sel);
    };
    const to = async (sel) => {
        for (let i = 0; i < 40; i++) {
            const d = await evaluate(route, { sel, pad: false });
            assert.ok(!d.missing, 'no such button: ' + sel);
            if (d.there) return;
            await key('Arrow' + d.dir[0] + d.dir.slice(1).toLowerCase());
        }
        assert.fail('the focus never reached ' + sel);
    };
    await listTo('[data-act="modes"]');
    await key('Enter');
    await listTo('[data-act="custom"]');
    await key('Enter');
    await to('[data-a="new"][data-v="postplant"]');
    await key('Enter');
    await to('[data-a="place"][data-v="enemies.0"]');
    await key('Enter');
    assert.match(await evaluate(() => V30.viewContainer('custom').textContent), /PLACING/);
    await key('Escape');
    assert.doesNotMatch(await evaluate(() => V30.viewContainer('custom').textContent), /PLACING/);
    await to('[data-a="place"][data-v="enemies.0"]');
    await key('Enter');
    await key('ArrowLeft');
    await key('ArrowRight');
    await key('q');
    await key('Enter');
    assert.match(await evaluate(() => V30.viewContainer('custom').querySelector('[data-a="place"][data-v="enemies.0"]').textContent), /MOVE/);
    await to('[data-a="play"]');
    await key('Enter');
    await frames(4);
    assert.deepEqual(await evaluate(() => [mainMenu.open, typeof V30.scenario.active().def.enemies[0].spawn.x, V30.scenario.active().def.spike.state]), [false, 'number', 'planted']);
    const map = await evaluate(() => game.mapPreset);
    await key('F4');
    assert.equal(await evaluate(() => game.mapPreset), map);
    await key('Escape');
    assert.equal(await evaluate(() => mainMenu.open), true);
    noErrors(g);
});

test('Controller only: into the editor, place a spawn, start, pause and exit', { timeout: 900000 }, async () => {
    const g = await open({ menu: true, viewport: { width: 1100, height: 680 }, initScript: fakePad });
    const { frames, evaluate } = g;
    // Held for exactly one game frame: software frames are slow enough for a longer hold to repeat a direction
    const press = async (i) => {
        await evaluate((i) => new Promise((done) => {
            const f0 = frameIndex;
            const release = () => { if (frameIndex > f0) { __press(i, false); done(); } else requestAnimationFrame(release); };
            __press(i, true);
            requestAnimationFrame(release);
        }), i);
        await frames(2);
    };
    // Walk the highlight to a button with the D-pad alone
    const padTo = async (selector) => {
        const trail = [];
        for (let i = 0; i < 40; i++) {
            const d = await evaluate(route, { sel: selector, pad: true });
            assert.ok(!d.missing, 'no such button: ' + selector);
            if (d.there) return;
            trail.push(d.dir + (d.unreachable ? '?' : ''));
            await press(PAD[d.dir]);
        }
        assert.fail('the highlight never reached ' + selector + ': ' + trail.join(' '));
    };
    const choose = async (selector) => { await padTo('#main-menu ' + selector); await press(PAD.A); };
    await choose('[data-act="modes"]');
    await choose('[data-act="custom"]');
    await choose('[data-a="new"][data-v="clutch"]');
    assert.equal(await evaluate(() => !!V30.viewContainer('custom').querySelector('canvas.md-map')), true);
    await choose('[data-a="set"][data-v="timeLimit:1"]');
    await choose('[data-a="place"][data-v="team.0"]');
    assert.match(await evaluate(() => V30.viewContainer('custom').textContent), /PLACING/);
    // B cancels, then place again: move with the D-pad, turn with the bumper, A sets it
    await press(PAD.B);
    assert.doesNotMatch(await evaluate(() => V30.viewContainer('custom').textContent), /PLACING/);
    await choose('[data-a="place"][data-v="team.0"]');
    await press(PAD.RIGHT);
    await press(PAD.LEFT);
    await press(PAD.LB);
    await press(PAD.A);
    assert.match(await evaluate(() => V30.viewContainer('custom').querySelector('[data-a="place"][data-v="team.0"]').textContent), /MOVE/);
    await choose('[data-a="play"]');
    await frames(5);
    const a = await evaluate(() => V30.scenario.active() && { n: V30.scenario.active().def.enemies.length, t: V30.scenario.active().def.timeLimit, spawn: V30.scenario.active().def.team[0].spawn });
    assert.equal(a.n, 3);
    assert.equal(a.t, 100);
    assert.equal(typeof a.spawn.x, 'number');
    // The result card is driven by the controller too
    await live(g);
    await killEnemies(g);
    await until(g, () => V30.scenario.active().result !== null);
    await armed(g);
    await padTo('#v30-md-result [data-r="exit"]');
    await press(PAD.A);
    await frames(3);
    assert.deepEqual(await evaluate(() => [V30.scenario.active(), currentModeId(), mainMenu.open]), [null, 'wave', true]);
    noErrors(g);
});

test('Modes: team deathmatch and gun game are played to a result', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, frames, evaluate } = g;
    const xp = await evaluate(() => progression.xp);
    await pickMode(g, 'tdm');
    assert.deepEqual(await evaluate(() => [currentModeId(), matchMode.variant, V25.ai.v30.state().blue.length, V25.ai.v30.state().red.length]), ['tdm', 'custom', 5, 5]);
    await live(g);
    assert.equal(await evaluate(() => matchMode.cfg.roundMs), 300000, 'a 5 minute clock');
    // The clock runs on real time, respawns (3 s) on game time, which a few frames a second only moves 0.1 s a frame:
    // waiting in frames, a slow machine got five waves in before the clock ran out. The wait is run as sim steps
    const respawnWait = () => evaluate(() => V25.ai.dev.fast(3200));
    let waves = 0, deathsSeen = false;
    for (let i = 0; i < 1500 && !(await result(g)); i++) {
        const n = await evaluate(() => matchMode.botsAlive());
        if (n === 5 || (n > 0 && i % 8 === 7)) {
            if (!deathsSeen) {   // the player goes down once and comes back
                await evaluate(() => takeDamage(9999));
                await until(g, () => matchMode.playerDead === true);
                await respawnWait();
                await until(g, () => matchMode.playerDead === false && game.health === 100);
                deathsSeen = true;
            }
            await killEnemies(g);
            await respawnWait();
            waves++;
        }
        await frames(4);
    }
    const tdm = await result(g);
    assert.match(tdm, /VICTORY|DEFEAT/);
    const end = await evaluate(() => __events.filter((x) => x.n === 'modes.end')[0].e);
    assert.equal(end.mode, 'tdm');
    assert.equal(Math.max(end.stats.us, end.stats.them), 30, 'first to 30: ' + JSON.stringify(end.stats));
    assert.ok(waves >= 4, 'enemies came back: ' + waves);

    await pickMode(g, 'gungame');
    assert.deepEqual(await evaluate(() => [currentModeId(), game.gameMode, loadout.mode(), game.weapons[game.activeWeapon].gunId, document.getElementById('v30-md-tag').classList.contains('visible')]),
        ['gungame', 'deathmatch', 'locked', 'classic', true]);
    const ladder = ['classic', 'ghost', 'sheriff', 'stinger', 'spectre', 'bulldog', 'phantom', 'vandal', 'operator', 'knife'];
    for (let i = 0; i < 2000 && !(await result(g)); i++) {
        const got = await evaluate(() => {
            const e = enemyObjects.find((x) => x.isActive && !x.hit);
            if (!e) return false;
            damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso');
            return true;
        });
        await frames(3);
        if (!got) continue;
        const at = await evaluate(() => ({ kills: dmMode.scores.get('you').kills, active: game.activeWeapon, gun: game.activeWeapon === 'knife' ? 'knife' : game.weapons[game.activeWeapon].gunId, over: dmMode.over }));
        if (!at.over && at.kills < ladder.length) assert.equal(at.gun, ladder[at.kills], 'weapon after ' + at.kills + ' kills');
    }
    assert.match(await result(g), /VICTORY.*10 \/ 10 weapons/);
    const seconds = await evaluate(() => __events.filter((x) => x.n === 'modes.end' && x.e.mode === 'gungame')[0].e.stats.seconds);
    assert.ok(seconds >= 1, 'gun game time ' + seconds);
    await frames(3);
    assert.equal(await evaluate(() => mainMenu.open), false, 'letting go of the mouse does not put the pause menu over the card');
    assert.deepEqual(await evaluate(() => [progression.xp, dmMode.over]), [xp, true], 'no profile XP');
    await armed(g);
    await page.keyboard.press('r');
    await frames(3);
    assert.deepEqual(await evaluate(() => [currentModeId(), dmMode.over, game.weapons[game.activeWeapon].gunId]), ['gungame', false, 'classic']);
    await pickMode(g, 'wave');
    assert.deepEqual(await evaluate(() => [currentModeId(), loadout.mode(), V30.modes.active(), document.getElementById('v30-md-tag').classList.contains('visible')]), ['wave', 'free', null, false]);
    noErrors(g);
});

test('Modes: elimination, 1v1 and team retakes are played to a result', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, frames, evaluate } = g;
    // Wins rounds until the mode is over
    const playOut = async (mode, sizes, win) => {
        await pickMode(g, mode);
        assert.deepEqual(await evaluate(() => [currentModeId(), V25.ai.v30.state().blue.length, V25.ai.v30.state().red.length]), [mode, ...sizes]);
        const sides = new Set();
        for (let i = 0; i < 30; i++) {
            await live(g);
            await frames(2);
            if (await evaluate(() => matchMode.phase === 'over')) break;
            sides.add(await evaluate(() => matchMode.side));
            const before = await evaluate(() => [matchMode.us, matchMode.them]);
            await win();
            await until(g, (b) => matchMode.us + matchMode.them > b[0] + b[1] || matchMode.phase === 'over', before);
            if (await evaluate(() => matchMode.phase === 'over')) break;
        }
        await until(g, () => V30.modes.active().result !== null);
        return { sides: [...sides], end: await evaluate((m) => __events.filter((x) => x.n === 'modes.end' && x.e.mode === m)[0].e, mode), card: await result(g) };
    };
    const killAll = () => killEnemies(g);

    const elim = await playOut('elim', [5, 5], killAll);
    assert.deepEqual([elim.end.won, elim.end.stats.us, elim.end.stats.them], [true, 5, 0]);
    assert.deepEqual(elim.sides.sort(), ['attack', 'defend'], 'ends swap after four rounds');
    assert.match(elim.card, /VICTORY.*5 : 0/);
    assert.equal(await evaluate(() => tacticalDirector.spikeState), 'unplanted');

    const duel = await playOut('duel', [1, 1], killAll);
    assert.deepEqual([duel.end.won, duel.end.stats.us], [true, 5]);
    assert.deepEqual(duel.sides.sort(), ['attack', 'defend']);

    // The spike counts down in wall time, a defuse advances by at most 0.1 s a frame, and a slow runner can spend the
    // whole 40 s before the test has done a thing. This test is of the modes' rules, so the spike waits for the defuser:
    // its timer is pushed back as each round goes live with it down
    await evaluate(() => { window.__waits = V30.on('roundLive', () => { tacticalDirector.spikeDetonateAt = performance.now() + 600000; }); });
    const retakes = await playOut('retakes', [4, 3], async () => {
        await killAll();
        await frames(2);
        await evaluate(() => {
            const p = tacticalDirector.activeSpikeSitePos;
            game.health = 100;
            characterController.position.set(p.x + 0.5, characterController.standHeight, p.z);
            characterController.prevSimPosition.copy(characterController.position);
        });
        await page.keyboard.down('f');
        await until(g, () => tacticalDirector.spikeState !== 'planted');
        await page.keyboard.up('f');
    });
    await evaluate(() => window.__waits());
    assert.deepEqual([retakes.end.won, retakes.end.stats.us, retakes.end.stats.defuses], [true, 4, 4]);
    assert.deepEqual(retakes.sides, ['defend']);
    assert.match(retakes.card, /VICTORY.*4 : 0/);
    noErrors(g);
});

test('Leaving a ranked match or a career fixture asks first', { timeout: 900000 }, async () => {
    const g = await open({ menu: true, viewport: { width: 1100, height: 680 } });
    const { page, frames, evaluate } = g;
    const click = async (sel) => { await page.click('#main-menu ' + sel); await frames(2); };
    const text = () => evaluate(() => V30.viewContainer('custom').textContent.replace(/\s+/g, ' '));
    const winRound = async () => {
        await live(g);
        const us = await evaluate(() => matchMode.us);
        await killEnemies(g);
        await until(g, (us) => matchMode.us > us, us);
        await skipPhase(g);
        await frames(3);
    };
    const chooseAndPlay = async (mode) => {
        await click('[data-act="modes"]');
        await click(`[data-mode="${mode}"]`);
        await click('[data-act="play"]');
    };
    await click('[data-act="ranked"]');
    await click('[data-act="playranked"]');
    await page.click('#agent-picker-lock-btn');   // from the start screen: the agent first
    await frames(3);
    assert.equal(await evaluate(() => matchMode.ranked), true);
    await winRound();
    await page.keyboard.press('Escape');
    await frames(2);
    await chooseAndPlay('deathmatch');
    assert.match(await text(), /LEAVE THE RANKED MATCH\?.*costs ranked rating/);
    assert.deepEqual(await evaluate(() => [matchMode.active, matchMode.ranked, dmMode.active, mainMenu.open]), [true, true, false, true]);
    await click('[data-a="no"]');
    await click('[data-act="play"]');
    assert.deepEqual(await evaluate(() => [matchMode.active && matchMode.ranked, mainMenu.open, currentModeId()]), [true, false, 'ranked']);
    // So does the Competitive Hub's own start button
    await page.keyboard.press('o');
    await page.click('[data-act="play-comp"]');
    await frames(2);
    assert.match(await text(), /LEAVE THE RANKED MATCH\?/);
    assert.equal(await evaluate(() => matchMode.active && matchMode.ranked), true);
    await click('[data-a="no"]');
    await click('[data-act="play"]');
    assert.equal(await evaluate(() => matchMode.active && matchMode.ranked && !mainMenu.open), true);
    // A mode key asks too
    await page.keyboard.press('F1');
    await frames(2);
    assert.match(await text(), /LEAVE THE RANKED MATCH\?/);
    await click('[data-a="yes"]');
    assert.deepEqual(await evaluate(() => [currentModeId(), matchMode.active]), ['wave', false]);

    // A career fixture: recorded as a forfeit only after the player says so
    assert.deepEqual(await evaluate(() => {
        game.userSettings.localStorageEnabled = true;
        const made = V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
        const offer = V30.career.offers().find((o) => o.role === 'starter');
        const accepted = V30.career.accept(offer.id);
        return [made.ok, accepted.ok, V30.career.playFixture().ok];
    }), [true, true, true]);
    await until(g, () => matchMode.active && V30.career.liveFixture() && V30.career.liveFixture().inMatch);
    await evaluate(() => { if (mainMenu.open) mainMenu.resume(); });
    await frames(3);
    await winRound();
    await page.keyboard.press('Escape');
    await frames(2);
    await chooseAndPlay('tdm');
    assert.match(await text(), /LEAVE THE CAREER MATCH\?.*forfeit/);
    assert.equal(await evaluate(() => V30.career.liveFixture().inMatch), true);
    await click('[data-a="no"]');
    // The custom games screen asks as well before it would end the fixture
    await click('[data-act="modes"]');
    await click('[data-act="custom"]');
    await click('[data-a="new"][data-v="clutch"]');
    assert.match(await text(), /LEAVE THE CAREER MATCH\?/);
    await click('[data-a="no"]');
    assert.equal(await evaluate(() => V30.career.liveFixture().inMatch && currentModeId()), 'match');
    // From the hub, saying yes ends the fixture and goes on to what was pressed
    await click('[data-act="play"]');
    await page.keyboard.press('o');
    await page.click('[data-act="play-comp"]');
    await frames(2);
    assert.match(await text(), /LEAVE THE CAREER MATCH\?/);
    await click('[data-a="yes"]');
    await frames(3);
    assert.equal(await evaluate(() => !!(V30.career.liveFixture() && V30.career.liveFixture().inMatch) || matchMode.active), false);
    assert.equal(await page.locator('#v26-lobby-lock').isVisible(), true);
    await page.click('#v26-lobby-cancel');
    await evaluate(() => mainMenu.show('pause'));
    await chooseAndPlay('tdm');
    await frames(3);
    assert.deepEqual(await evaluate(() => [currentModeId(), !!(V30.career.liveFixture() && V30.career.liveFixture().inMatch)]), ['tdm', false]);
    noErrors(g);
});

// A match with one round on the board, so leaving it is an abandonment that gets scored
async function oneRound(g) {
    await live(g);
    const us = await g.evaluate(() => matchMode.us);
    await killEnemies(g);
    await until(g, (us) => matchMode.us > us, us);
}

test('Leaving a match for a scenario: the left match stays ended and the Squad AI setting stays the player\'s', { timeout: 900000 }, async () => {
    const g = await open();
    const { frames, evaluate } = g;
    const scenarioAndBack = async () => {
        assert.deepEqual(await evaluate((d) => V30.scenario.start(d, { leave: true }), RETAKE), { ok: true });
        await frames(4);
        await evaluate(() => V30.scenario.exit());
        await frames(4);
    };

    // A ranked match: left for a scenario, it is scored once and never handed to the next match
    await evaluate(() => { game.userSettings.aiSquad = 'off'; tacticalDirector.setGameMode('ranked'); });
    await oneRound(g);
    const left = await evaluate(() => matchMode.v26Cm.id);
    await scenarioAndBack();
    assert.equal(await evaluate(() => V26.competitive.state().currentMatch), null);
    await evaluate(() => tacticalDirector.setGameMode('ranked'));
    await frames(3);
    const next = await evaluate(() => ({ id: matchMode.v26Cm.id, processed: !!matchMode.v26Cm._processed, listed: V26.competitive.state().processedMatchIds.includes(matchMode.v26Cm.id) }));
    assert.notEqual(next.id, left);
    assert.deepEqual([next.processed, next.listed], [false, false]);
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    await frames(3);

    // A career fixture forces Squad AI for its own length only: the player had it off and gets it back
    assert.deepEqual(await evaluate(() => {
        game.userSettings.localStorageEnabled = true;
        game.userSettings.aiSquad = 'off';
        const made = V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
        const accepted = V30.career.accept(V30.career.offers().find((o) => o.role === 'starter').id);
        return [made.ok, accepted.ok, V30.career.playFixture().ok];
    }), [true, true, true]);
    await until(g, () => matchMode.active && V30.career.liveFixture() && V30.career.liveFixture().inMatch);
    await evaluate(() => { if (mainMenu.open) mainMenu.resume(); });
    await oneRound(g);
    await scenarioAndBack();
    assert.deepEqual(await evaluate(() => [game.userSettings.aiSquad, V26.competitive.state().currentMatch]), ['off', null]);
    noErrors(g);
});

test('A match started from the Competitive Hub during a custom run keeps the picks made for it', { timeout: 900000 }, async () => {
    const g = await open({ viewport: { width: 1280, height: 800 } });
    const { page, frames, evaluate } = g;
    await evaluate(() => { tacticalDirector.cycleMapPreset('haven'); agentSystem.selectAgent('sage'); });
    assert.deepEqual(await evaluate((d) => V30.scenario.start(d), RETAKE), { ok: true });
    await frames(5);
    await page.keyboard.press('o');
    await page.click('[data-act="play-comp"]');
    await page.click('[data-pickag]:not(.taken):not([data-pickag="sage"]):not([data-pickag="omen"])');
    const agent = await evaluate(() => document.querySelector('.v26-ag-btn.sel').dataset.pickag);
    await page.click('#v26-lobby-lock');
    await frames(6);
    const got = await evaluate(() => {
        const cm = V26.competitive.state().currentMatch, r = V25.ai.v30.state().externalRoster;
        return { run: V30.scenario.active(), mode: currentModeId(), map: game.mapPreset, wantMap: cm.map, agent: game.activeAgent,
            roster: !!r && !r.exact && r.red === cm.mm.red };
    });
    assert.equal(got.run, null);
    assert.equal(got.mode, 'match');
    assert.equal(got.map, got.wantMap);
    assert.equal(got.agent, agent);
    assert.equal(got.roster, true, 'the matchmade players are the ones fielded');
    noErrors(g);
});

test('The map and the agent of a run cannot be changed by any way round the menu', { timeout: 900000 }, async () => {
    const g = await open({ viewport: { width: 1280, height: 800 } });
    const { page, frames, evaluate } = g;
    const picks = () => evaluate(() => [game.mapPreset, game.activeAgent, game.agentPickerOpen]);
    // A run's buy phase is 3 s of wall clock, and going live shuts the armory: held open, so that a slow machine still has
    // both cards in front of it
    assert.deepEqual(await evaluate((d) => { const r = V30.scenario.start(d); matchMode.phaseEndsAt = performance.now() + 900000; return r; }, RETAKE), { ok: true });
    await frames(5);
    // The armory's cards, in the buy phase
    await page.keyboard.press('b');
    await until(g, () => game.buyMenuOpen);
    assert.equal(await evaluate(() => matchMode.phase), 'buy');
    await page.click('.buy-card[data-buy="cycle_map"]');
    await page.click('.buy-card[data-buy="open_agent_picker"]');
    assert.deepEqual(await picks(), ['bind', 'omen', false]);
    await page.keyboard.press('b');
    // [Tab], the agent strip, the HUD button and the call the controller's View hold makes
    await page.keyboard.press('Tab');
    assert.deepEqual(await picks(), ['bind', 'omen', false]);
    await evaluate(() => { document.getElementById('agent-switcher-bar').click(); document.getElementById('open-agents-btn').click(); tacticalDirector.toggleAgentPicker(true); });
    await frames(2);
    assert.deepEqual(await picks(), ['bind', 'omen', false]);
    // Out of the run the same key works again
    await evaluate(() => V30.scenario.exit());
    await frames(3);
    const agent = await evaluate(() => game.activeAgent);
    await page.keyboard.press('Tab');
    assert.notEqual(await evaluate(() => game.activeAgent), agent);
    noErrors(g);
});

test('Elimination: once it is time to go looking, no bot habit holds a bot back from it', { timeout: 900000 }, async () => {
    const g = await open();
    await pickMode(g, 'elim');
    await live(g);
    await g.frames(4);
    // Every bot is given a rotation call to think about, which the habit of a patient player answers by waiting
    const tasks = await g.evaluate(() => {
        const ai = V25.ai.v30, S = ai.state(), now = performance.now();
        S.liveAt = now - 200000;
        const out = [];
        for (const a of S.actors) {
            if (a.kind === 'player' || !ai.isAlive(a)) continue;
            const B = S.team[a.team];
            a.task = ''; a.rotateTo = 'A'; B.rotateAt = now;
            V30.claim('v25.planGoal', { a, now, side: ai.sideOf(a.team), B, P: B.plan });
            out.push(a.team + ':' + a.task);
        }
        return out;
    });
    assert.ok(tasks.length >= 6, tasks.join(' '));
    assert.deepEqual(tasks.filter((t) => !t.endsWith(':roam')), [], tasks.join(' '));
    noErrors(g);
});

test('The tournament start buttons and the armory map card ask before they end a ranked match', { timeout: 900000 }, async () => {
    const g = await open({ viewport: { width: 1280, height: 800 } });
    const { page, frames, evaluate } = g;
    const asked = () => evaluate(() => mainMenu.open && /LEAVE THE RANKED MATCH\?/.test(V30.viewContainer('custom').textContent));
    const state = () => evaluate(() => [matchMode.active && matchMode.ranked, matchMode.us, game.mapPreset]);
    const stay = async () => { await page.click('#main-menu [data-a="no"]'); await evaluate(() => mainMenu.resume()); await frames(3); };
    await evaluate(() => tacticalDirector.setGameMode('ranked'));
    await oneRound(g);
    // The armory is a buy-phase screen, and the clicks below outlast the 15 s buy phase at a few seconds a frame: round
    // two's is held. (The pause before it may already have ended by itself)
    await evaluate(() => {
        const hold = (mode) => { mode.phaseEndsAt = performance.now() + 900000; };
        if (matchMode.phase === 'buy') { hold(matchMode); return; }
        const off = V30.on('roundStart', ({ mode }) => { hold(mode); off(); });
        matchMode.phaseEndsAt = performance.now(); replayDirector.stop();
    });
    await until(g, () => matchMode.phase === 'buy');
    const before = await state();

    // The armory's map card, in the buy phase
    await page.keyboard.press('b');
    await until(g, () => game.buyMenuOpen);
    await page.click('.buy-card[data-buy="cycle_map"]');
    await frames(2);
    assert.equal(await asked(), true);
    assert.deepEqual(await state(), before);
    assert.equal(await evaluate(() => game.buyMenuOpen), false, 'no shop left open behind the question');
    await stay();

    // Both of a tournament's start buttons
    for (const spectate of [false, true]) {
        await page.keyboard.press('o');
        await page.click('[data-htab="tournaments"]');
        await page.click(`[data-act="${spectate ? 't-create-spec' : 't-create-play'}"]`);
        await page.click(spectate ? '[data-twatch]' : '[data-tplay]');
        await frames(2);
        assert.equal(await asked(), true, spectate ? 'watch' : 'play');
        assert.deepEqual(await state(), before);
        await stay();
    }
    // Saying yes ends the match and goes on to what was pressed: the watched match starts in its place
    await page.keyboard.press('o');
    await page.click('[data-twatch]');
    await frames(2);
    await page.click('#main-menu [data-a="yes"]');
    await page.waitForFunction(() => matchMode.active && !matchMode.ranked, null, { timeout: 120000 });
    assert.equal(await evaluate(() => V26.competitive.state().currentMatch.spectator), true);
    noErrors(g);
});

test('A preset mode leaves back to where it was opened from; a run is left for a benchmark and stays out of the combat report', { timeout: 900000 }, async () => {
    const g = await open();
    const { frames, evaluate } = g;
    for (const [from, preset] of [['range', 'tdm'], ['deathmatch', 'gungame']]) {
        await evaluate((m) => tacticalDirector.setGameMode(m), from);
        await frames(3);
        await evaluate((m) => tacticalDirector.setGameMode(m), preset);
        await frames(3);
        assert.equal(await evaluate(() => currentModeId()), preset);
        await evaluate(() => V30.scenario.exit());
        await frames(3);
        assert.equal(await evaluate(() => currentModeId()), from, 'leaving ' + preset);
    }

    // Kills and a death in a run are not part of the [K] combat report
    await evaluate(() => { window.__report = () => JSON.stringify([tacticalEnhancements.combatMatrix, tacticalEnhancements.acesCount, tacticalEnhancements.finisherCount, game.playerDeaths || 0]); });
    const report = () => evaluate(() => __report());
    // Read in the call that starts the run: the deathmatch the loop left on is still being played, and on a slow machine a
    // bot can kill you between two calls, which was then counted as the run's
    const [before, started] = await evaluate((d) => [__report(), V30.scenario.start(d, { leave: true })], RETAKE);
    assert.deepEqual(started, { ok: true });
    await frames(4);
    await live(g);
    await evaluate(() => damageEnemyActor(enemyObjects.find((e) => e.isActive && !e.hit), 9999, performance.now(), Date.now(), 'Test', 'torso'));
    await evaluate(() => takeDamage(9999));
    await frames(3);
    assert.equal(await report(), before);
    await evaluate(() => V30.scenario.exit());
    await frames(3);

    // A benchmark notes the settings it will put back: the player's Squad AI choice, not the run's
    await evaluate(() => { game.userSettings.aiSquad = 'off'; });
    assert.deepEqual(await evaluate((d) => V30.scenario.start(d, { leave: true }), RETAKE), { ok: true });
    await frames(4);
    assert.equal(await evaluate(() => game.userSettings.aiSquad), 'on');
    await evaluate(() => V27.bench.captureState());
    assert.deepEqual(await evaluate(() => [V30.scenario.active(), game.userSettings.aiSquad]), [null, 'off']);
    await evaluate(() => V27.bench.restoreState());
    await frames(3);
    assert.equal(await evaluate(() => game.userSettings.aiSquad), 'off');
    noErrors(g);
});

test('Added modes: nobody from the mode just left comes back, and a spawn nobody chose looks into open space', { timeout: 900000 }, async () => {
    const g = await open();
    const { frames, evaluate } = g;
    const up = () => evaluate(() => enemyObjects.filter((e) => e.isActive && !e.hit).length);
    // Bots that fell in the wave game wait ten seconds to respawn: a 1v1 started meanwhile stays one against one
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    await frames(6);
    const fallen = await evaluate(() => {   // every one of them; a 1v1 only stands up the first again
        let n = 0;
        for (let i = 0; i < enemyObjects.length; i++) { const e = enemyObjects[i]; if (e.isActive && !e.hit) { damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso'); if (i > 0) n++; } }
        return n;
    });
    assert.ok(fallen >= 1, `wave bots down and waiting: ${fallen}`);
    await pickMode(g, 'duel');
    await live(g);
    assert.equal(await up(), 1);
    await evaluate(() => { for (const ev of actorEvents) ev.at = 0; nextActorEventAt = 0; });   // their ten seconds are over
    await frames(4);
    assert.equal(await up(), 1, 'the duel stays one against one');

    // No wall close up: nothing within 4 m straight ahead at a round start or after a Gun Game respawn
    const blocked = () => evaluate(() => {
        const eye = characterController.position.clone(), yaw = camera.rotation.y;
        return !agentSystem.hasWallLineOfSight(eye, new THREE.Vector3(eye.x - Math.sin(yaw) * 4, eye.y, eye.z - Math.cos(yaw) * 4), 4);
    });
    assert.equal(await blocked(), false, 'the 1v1 opens looking into the map');
    for (const map of ['haven', 'bind']) {
        await evaluate((m) => { tacticalDirector.setGameMode('wave'); if (game.mapPreset !== m) tacticalDirector.cycleMapPreset(m); }, map);
        await frames(4);
        await pickMode(g, 'gungame');
        const opening = await blocked();   // where you stood and faced goes in the message: failures of this are rare
        assert.equal(opening, false, `${map}: Gun Game opens looking into the map` + (opening ? ` ${JSON.stringify(await evaluate(() => ({
            at: characterController.position.toArray().map((v) => +v.toFixed(2)), heading: +camera.rotation.y.toFixed(3), health: game.health })))}` : ''));
        let facingWall = 0;
        for (let i = 0; i < 40; i++) {
            await evaluate(() => dmMode.respawnPlayer());
            if (await blocked()) facingWall++;
        }
        assert.ok(facingWall <= 2, `${map}: ${facingWall} of 40 respawns look at a wall`);
        // A passage too narrow for the fan of rays a heading is judged by (found by trying every spot): a spawn there
        // looks along it, whatever the view was before
        const [x, z] = { haven: [23.5, 35], bind: [21.5, -35] }[map];
        assert.equal(await evaluate(([x, z]) => resolveEnemyMapCollision(new THREE.Vector3(x, 0, z), 0.8, true), [x, z]), false, `${map}: the passage is open floor`);
        for (let i = 0; i < 8; i++) {
            await evaluate(([x, z, yaw]) => {
                const find = findOpenSpot;
                findOpenSpot = () => new THREE.Vector3(x, 0, z);
                camera.rotation.set(0, yaw, 0, 'YXZ');
                dmMode.respawnPlayer();
                findOpenSpot = find;
            }, [x, z, i * Math.PI / 4]);
            assert.equal(await blocked(), false, `${map}: a spawn in the narrow passage, from heading ${i}`);
        }
    }
    noErrors(g);
});
