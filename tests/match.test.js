'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

// The three round tests first written for V2.4 keep a lone player against the V2.4 bots: Squad AI off (V2.5 and later
// turn it on by default; V2.4 has no such setting). The 'with Squad AI' tests below check the same rules with the squads,
// on the active build.
const ACTIVE = 'game/valorant-fps.html';
const squadOff = (evaluate) => evaluate(() => { game.userSettings.aiSquad = 'off'; });
// The match format: V2.4 plays first to 7 with 6-round halves, V2.6 and later first to 13 with 12-round halves
const format = async (evaluate) => {
    const f = await evaluate(() => ({ half: matchMode.cfg.halfRounds, win: matchMode.cfg.winTarget, v26: typeof V26 !== 'undefined' && !!V26.competitive }));
    assert.deepEqual([f.half, f.win], f.v26 ? [12, 13] : [6, 7], 'the default match format');
    return f;
};
// Squad AI: the bots of a team (both when none is named) see nothing, so they shoot nobody
const blindSquad = (evaluate, team) => evaluate((team) => {
    for (const a of V25.ai._actors()) if (a.kind !== 'player' && (!team || a.team === team)) a.blindUntil = performance.now() + 600000;
}, team || null);
// Every ally taken out. One hit each is not always enough: depending on the squad the matchmaker drew, an ally may hold a
// one-hit shield (Iso's Double Tap, cast blind once the squad executes), a revive, or be untouchable for a moment (a snap
// back to an anchor). So whoever is left is hit again until nobody stands.
const killAllies = (page) => page.waitForFunction(() => {
    const actors = V25.ai._actors(), src = actors.find((a) => a.team === 'red');
    const left = () => actors.filter((a) => a.team === 'blue' && a.kind === 'ally' && a.alive);
    for (const a of left()) V25.ai.dev.hit(src.id, a.id, 9999, false);
    return !left().length;
}, null, { timeout: 60000, polling: 100 });

// Skipping a phase also skips any round-highlight replay (the post-round pause waits for it)
const skipPhase = (evaluate) => evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
const killAll = (evaluate) => evaluate(() => {
    for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso');
});

test('Match: buy phase locks the player; rounds, economy, death with no respawn, death recap', { timeout: 300000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'low' });
    await squadOff(evaluate);
    // The buy phase is 15 s of wall clock, which the frames below can outlast on a slow runner: it is held open from the
    // call that starts it (the test ends it itself)
    await evaluate(() => { document.getElementById('mode-match-btn').click(); matchMode.phaseEndsAt = performance.now() + 900000; });
    const start = await evaluate(() => ({
        mode: game.gameMode, phase: matchMode.phase, round: matchMode.round, side: matchMode.side,
        creds: game.creds, bots: matchMode.botsAlive(), x: Math.round(characterController.position.x),
        wingmen: tacticalEnhancements.wingmanGroup ? tacticalEnhancements.wingmanGroup.visible : false
    }));
    assert.deepEqual(start, { mode: 'match', phase: 'buy', round: 1, side: 'attack', creds: 800, bots: start.bots, x: -42, wingmen: start.wingmen });
    assert.ok(start.bots >= 2, 'defenders spawned');

    // Buy phase: holding W does not move the player, and shots are blocked
    const before = await evaluate(() => { game.keys.w = true; return [characterController.position.x, characterController.position.z, game.lastShot]; });
    await frames(20);
    const during = await evaluate(() => { shoot(); game.keys.w = false; return [characterController.position.x, characterController.position.z, game.lastShot]; });
    assert.deepEqual(during, before, 'frozen in the buy phase');
    assert.equal(await evaluate(() => tacticalEnhancements.wingmanGroup ? tacticalEnhancements.wingmanGroup.visible : false), false, 'no wingmen in a match');

    // Live: eliminating the defenders wins the round (+3000 and kill rewards)
    await skipPhase(evaluate);
    await frames(3);
    assert.equal(await evaluate(() => matchMode.phase), 'live');
    const credsLive = await evaluate(() => game.creds);
    await killAll(evaluate);
    await frames(3);
    const r1 = await evaluate(() => ({ phase: matchMode.phase, us: matchMode.us, them: matchMode.them, creds: game.creds }));
    assert.deepEqual([r1.phase, r1.us, r1.them], ['post', 1, 0]);
    assert.ok(r1.creds >= credsLive + 3000, 'round-win money');
    // Dead bots stay dead during the pause; the next round brings them back
    await skipPhase(evaluate);
    await frames(3);
    assert.deepEqual(await evaluate(() => [matchMode.phase, matchMode.round, matchMode.botsAlive() > 0]), ['buy', 2, true]);

    // Killed by a bot: round lost, no respawn, the recap names the killer
    await skipPhase(evaluate);
    await frames(3);
    const recap = await evaluate(() => {
        const e = enemyObjects.find((x) => x.isActive && !x.hit);
        game.shield = 0;
        for (let i = 0; i < 6; i++) takeDamage(25, e.mesh.position, { enemy: e });
        const el = document.getElementById('death-recap');
        return {
            them: matchMode.them, dead: matchMode.playerDead, health: game.health,
            visible: el.classList.contains('visible'), text: el.textContent,
            name: ENEMY_ARCHETYPES[e.archetype].shortName, lossBonus: game.creds
        };
    });
    assert.equal(recap.them, 1);
    assert.equal(recap.dead, true);
    assert.ok(recap.visible && recap.text.includes(recap.name), 'recap names the killer');
    assert.match(recap.text, /took 100/, 'recap shows the damage taken');
    await page.waitForTimeout(3600);
    assert.equal(await evaluate(() => game.health), 0, 'no respawn mid-round in a match');
    await skipPhase(evaluate);
    await frames(3);
    assert.deepEqual(await evaluate(() => [game.health, matchMode.playerDead, document.getElementById('death-recap').classList.contains('visible')]), [100, false, false]);
    assert.deepEqual(errors, []);
});

test('Match: attack plant and detonation; halftime swap; bots plant and the player defuses; victory screen', { timeout: 400000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'low' });
    await squadOff(evaluate);
    await evaluate(() => {
        tacticalDirector.setGameMode('match');
        window.__god = setInterval(() => { if (game.health > 0) { game.health = 100; game.shield = 50; } }, 30);
    });
    await skipPhase(evaluate);
    await frames(3);

    // Attack: plant on site A, detonation wins
    await evaluate(() => {
        const a = tacticalDirector.spikeSites.A.pos;
        window.__hold = setInterval(() => { characterController.position.set(a.x, 1.7, a.z); game.keys.f = true; }, 20);
    });
    await page.waitForFunction(() => tacticalDirector.spikeState === 'planted', null, { timeout: 60000 });
    await evaluate(() => { clearInterval(__hold); game.keys.f = false; });
    assert.equal(await evaluate(() => tacticalDirector.spikeDetonateDurationMs), 45000, 'match spike timer');
    await evaluate(() => { for (const e of enemyObjects) e.blindedUntil = performance.now() + 60000; tacticalDirector.spikeDetonateAt = performance.now() + 50; });
    await page.waitForFunction(() => matchMode.phase === 'post', null, { timeout: 60000 });
    assert.deepEqual(await evaluate(() => [matchMode.us, matchMode.them, matchMode.stats.plants]), [1, 0, 1]);

    // Jump to the end of the first half
    const cfg = await format(evaluate);
    await evaluate(({ half, win }) => { matchMode.round = half; matchMode.us = win - 2; matchMode.them = 1; game.creds = 7000; }, cfg);
    await skipPhase(evaluate);
    await frames(3);
    const half = await evaluate(() => ({ round: matchMode.round, side: matchMode.side, creds: game.creds, x: Math.round(characterController.position.x) }));
    assert.deepEqual(half, { round: cfg.half + 1, side: 'defend', creds: 800, x: 42 }, 'sides swap and money resets at half');

    // Bots carry the spike to the target site and plant it
    await skipPhase(evaluate);
    await frames(3);
    const plant = await evaluate(() => {
        const key = matchMode.plantSiteKey, site = tacticalDirector.spikeSites[key].pos;
        const goal = matchMode.botGoal();
        const e = enemyObjects.find((x) => x.isActive && !x.hit);
        e.mesh.position.set(site.x + 1, 0, site.z);
        e.blindedUntil = 0;
        matchMode.update(4.2, performance.now());
        return { key, goalIsSite: goal === site, state: tacticalDirector.spikeState, at: tacticalDirector.activeSpikeSiteKey };
    });
    assert.ok(plant.goalIsSite, 'attacking bots head for the target site');
    assert.equal(plant.state, 'planted');
    assert.equal(plant.at, plant.key);

    // The player defuses it: round won, one short of the match
    await evaluate(() => {
        for (const e of enemyObjects) if (e.isActive && !e.hit) e.blindedUntil = performance.now() + 60000;
        const p = tacticalDirector.activeSpikeSitePos;
        window.__hold = setInterval(() => { characterController.position.set(p.x, 1.7, p.z); game.keys.f = true; }, 20);
    });
    await page.waitForFunction(() => matchMode.phase === 'post', null, { timeout: 60000 });
    await evaluate(() => { clearInterval(__hold); game.keys.f = false; });
    assert.deepEqual(await evaluate(() => [matchMode.us, matchMode.stats.defuses]), [cfg.win - 1, 1]);

    await skipPhase(evaluate);
    await frames(3);
    await skipPhase(evaluate);
    await frames(3);
    await killAll(evaluate);
    await frames(3);
    await skipPhase(evaluate);
    await frames(3);
    const end = await evaluate(() => {
        const el = document.getElementById('match-result');
        return { phase: matchMode.phase, us: matchMode.us, visible: el && el.classList.contains('visible'), text: el ? el.textContent : '' };
    });
    assert.equal(end.phase, 'over');
    assert.equal(end.us, cfg.win);
    assert.ok(end.visible && /VICTORY/.test(end.text) && end.text.includes(`${cfg.win} : `), 'victory screen with the score');

    // Back to Wave mode from the result screen
    await evaluate(() => document.getElementById('match-exit-btn').click());
    await frames(3);
    assert.deepEqual(await evaluate(() => [game.gameMode, matchMode.active, document.getElementById('match-result').classList.contains('visible')]), ['wave', false, false]);
    await evaluate(() => clearInterval(__god));
    const [programs, watermark] = await programState(page);
    assert.equal(programs, watermark);
    assert.deepEqual(errors, []);
});

test('death recap in Wave mode: shown on death, gone after the respawn', { timeout: 400000 }, async () => {
    const { page, errors, evaluate } = await boot({ quality: 'low' });
    const r = await evaluate(() => {
        const e = enemyObjects.find((x) => x.isActive && !x.hit);
        damageEnemyActor(e, 20, performance.now(), Date.now(), 'Vandal', 'torso');
        game.shield = 0;
        for (let i = 0; i < 4; i++) takeDamage(30, e.mesh.position, { enemy: e });
        const el = document.getElementById('death-recap');
        return { visible: el.classList.contains('visible'), text: el.textContent };
    });
    assert.ok(r.visible);
    assert.match(r.text, /KILLED BY/);
    assert.match(r.text, /dealt 20/, 'shows the damage you dealt to the killer');
    // the respawn follows the kill cam, which plays its clip frame by frame (about 70 frames): about 10 s here, 42 s in
    // stock Chromium's software WebGL with V2.4's world (CI's), so 30 s was too short a wait there
    await page.waitForFunction(() => game.health === 100, null, { timeout: 180000 });
    assert.equal(await evaluate(() => document.getElementById('death-recap').classList.contains('visible')), false);
    assert.deepEqual(errors, []);
});

test('defence round: the bots route round the map to the site and plant on their own', { timeout: 560000 }, async () => {
    const { page, errors, evaluate } = await boot({ quality: 'low' });
    await squadOff(evaluate);
    const route = await evaluate(() => {
        tacticalDirector.setGameMode('match');
        window.__god = setInterval(() => { game.health = 100; }, 30);
        matchMode.round = matchMode.cfg.halfRounds;
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        // The round clock is wall time (performance.now) while the bots walk in game time. The plant comes about 22 s of
        // game time into the round on any browser, but stock Chromium on CI renders this at 2-3 frames a second, about a
        // tenth of game time per real second, so the 100 s round ran out first (V2.4's world). Hold the clock open while
        // the test watches; the game-time walk to the site and the plant are what is under test.
        window.__clock = setInterval(() => { if (matchMode.phase === 'live') matchMode.phaseEndsAt = Math.max(matchMode.phaseEndsAt, performance.now() + 60000); }, 250);
        // A route from the attacker spawn to the target site never crosses a blocked cell
        const site = tacticalDirector.spikeSites[matchMode.plantSiteKey].pos;
        const path = navGrid.findPath(-42, 0, site.x, site.z);
        let clear = !!path, prev = { x: -42, z: 0 };
        for (const p of path || []) { if (!navGrid._clearLine(prev.x, prev.z, p.x, p.z)) clear = false; prev = p; }
        return { side: matchMode.side, ok: clear, end: path ? path[path.length - 1] : null, site: { x: site.x, z: site.z } };
    });
    assert.equal(route.side, 'defend');
    assert.ok(route.ok, 'route stays clear of walls');
    assert.deepEqual(route.end, route.site, 'route ends at the site');
    await page.waitForFunction(() => tacticalDirector.spikeState === 'planted', null, { timeout: 420000, polling: 250 });
    assert.equal(await evaluate(() => tacticalDirector.activeSpikeSiteKey === matchMode.plantSiteKey), true);
    await evaluate(() => { clearInterval(__god); clearInterval(__clock); });
    assert.deepEqual(errors, []);
});

test('Match with Squad AI: your death leaves the round to your team, with no respawn; it is lost when the team is gone', { timeout: 400000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ file: ACTIVE, quality: 'low' });
    await evaluate(() => tacticalDirector.setGameMode('match'));
    await skipPhase(evaluate);
    await frames(3);
    await blindSquad(evaluate);
    const death = await evaluate(() => {
        const e = enemyObjects.find((x) => x.isActive && !x.hit);
        game.shield = 0;
        for (let i = 0; i < 6; i++) takeDamage(25, e.mesh.position, { enemy: e });
        const el = document.getElementById('death-recap');
        return {
            phase: matchMode.phase, them: matchMode.them, dead: matchMode.playerDead, health: game.health,
            allies: V25.ai._actors().filter((a) => a.team === 'blue' && a.kind === 'ally' && a.alive).length,
            visible: el.classList.contains('visible'), text: el.textContent, name: ENEMY_ARCHETYPES[e.archetype].shortName
        };
    });
    assert.deepEqual([death.phase, death.them, death.dead, death.health, death.allies], ['live', 0, true, 0, 4], 'your team plays on');
    assert.ok(death.visible && death.text.includes(death.name), 'recap names the killer');
    assert.match(death.text, /took 100/, 'recap shows the damage taken');
    await page.waitForTimeout(3600);
    assert.deepEqual(await evaluate(() => [game.health, matchMode.phase]), [0, 'live'], 'no respawn mid-round in a match');

    await killAllies(page);
    await page.waitForFunction(() => matchMode.phase === 'post', null, { timeout: 60000 });
    assert.deepEqual(await evaluate(() => [matchMode.us, matchMode.them, matchMode.roundLog[0].reason]), [0, 1, 'YOUR TEAM WAS ELIMINATED']);
    const card = await evaluate(() => document.getElementById('round-mvp').textContent);
    assert.ok(card.includes(death.name) && /took you down/.test(card), `the round card still names your killer: ${card}`);
    await skipPhase(evaluate);
    await frames(3);
    assert.deepEqual(await evaluate(() => [game.health, matchMode.playerDead, document.getElementById('death-recap').classList.contains('visible')]), [100, false, false]);
    assert.deepEqual(errors, []);
});

test('Match with Squad AI: sides swap at half; the squad plants on its own, you defuse, and the last round wins the match', { timeout: 560000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ file: ACTIVE, quality: 'low' });
    await evaluate(() => {
        tacticalDirector.setGameMode('match');
        // (while the squad is planting, more health than one hit can take: a headshot through the shield can exceed 100)
        V30.on('simStep', () => { if (game.health > 0) { game.health = window.__planting ? 1000 : 100; game.shield = 50; } });
    });
    const cfg = await format(evaluate);
    await evaluate(({ half, win }) => { matchMode.round = half; matchMode.us = win - 2; matchMode.them = 1; game.creds = 7000; matchMode.startRound(performance.now()); matchMode.phaseEndsAt = performance.now(); }, cfg);
    await frames(3);
    assert.deepEqual(await evaluate(() => [matchMode.phase, matchMode.round, matchMode.side, game.creds]), ['live', cfg.half + 1, 'defend', 800], 'sides swap and money resets at half');

    // The attacking squad walks to the site it chose and plants: your teammates see nothing, so the round is theirs to take.
    // Blind teammates still use their abilities, and a squad wiped by them plants nothing (about one round in ten), so the
    // attackers are kept alive: the walk and the plant are what is checked, not the fight
    await blindSquad(evaluate, 'blue');
    const plant = await evaluate(() => {
        const goal = matchMode.botGoal(), site = tacticalDirector.spikeSites[matchMode.plantSiteKey].pos;
        window.__planting = true;
        for (let i = 0; i < 100 && tacticalDirector.spikeState !== 'planted' && matchMode.phase === 'live'; i++) {
            for (const a of V25.ai._actors()) if (a.team === 'red' && a.alive) a.ref.health = 1e4;
            V25.ai.dev.fast(1000);
        }
        window.__planting = false;
        return { goalIsSite: goal === site, state: tacticalDirector.spikeState, at: tacticalDirector.activeSpikeSiteKey, key: matchMode.plantSiteKey };
    });
    assert.ok(plant.goalIsSite, 'attacking bots head for the target site');
    assert.equal(plant.state, 'planted');
    assert.equal(plant.at, plant.key);

    // You defuse it alone (both squads out of the way): round won
    await blindSquad(evaluate);
    await killAllies(page);
    await evaluate(() => {
        const p = tacticalDirector.activeSpikeSitePos;
        characterController.position.set(p.x, characterController.standHeight, p.z);
        characterController.prevSimPosition.copy(characterController.position);
        game.keys.f = true;
        for (let i = 0; i < 20 && matchMode.phase === 'live'; i++) V25.ai.dev.fast(1000);
        game.keys.f = false;
    });
    assert.deepEqual(await evaluate(() => [matchMode.phase, matchMode.us, matchMode.stats.defuses]), ['post', cfg.win - 1, 1]);

    await skipPhase(evaluate);
    await frames(3);
    await skipPhase(evaluate);
    await frames(3);
    await killAll(evaluate);
    await frames(3);
    await skipPhase(evaluate);
    await frames(3);
    const end = await evaluate(() => {
        const el = document.getElementById('match-result');
        return { phase: matchMode.phase, us: matchMode.us, visible: el && el.classList.contains('visible'), text: el ? el.textContent : '' };
    });
    assert.deepEqual([end.phase, end.us], ['over', cfg.win]);
    assert.ok(end.visible && /VICTORY/.test(end.text) && end.text.includes(`${cfg.win} : `), 'victory screen with the score');
    assert.deepEqual(errors, []);
});
