'use strict';
// V2.5 Squad AI (V25.ai): the 5v5 round modes, the fairness rules (no wallhacks, no free knowledge, no free guns),
// orders, spectating, and AI-against-AI matches run on the fast simulation (no drawing; the page clocks move with it).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

after(closeBrowser);

const FILE = process.env.GAME_FILE ? undefined : 'archive/versions/(V2.5) valorant-fps.html';
const skipPhase = (evaluate) => evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });

test('5v5 set-up: teams, figures, fair health, the buy by the rules, plans, HUD; Squad AI off is the V2.4.1 round', { timeout: 300000 }, async () => {
    const { errors, frames, evaluate } = await boot({ quality: 'low', file: FILE });
    assert.deepEqual(await evaluate(() => [game.userSettings.aiSquad, game.userSettings.aiDiag, game.userSettings.aiSkill]), ['on', 'off', 'auto']);
    await evaluate(() => document.getElementById('mode-match-btn').click());
    await frames(4);
    const s = await evaluate(() => {
        const st = V25.ai.dev.state();
        return {
            info: V25.ai.info(), blue: st.actors.filter((a) => a.team === 'blue').map((a) => a.kind), red: st.actors.filter((a) => a.team === 'red').length,
            redHp: st.actors.filter((a) => a.team === 'red').map((a) => a.hp), bots: st.actors.filter((a) => a.kind !== 'player'),
            figures: scene.children.filter((o) => /^v25-ally-/.test(o.name)).length, plan: st.plan, hud: document.getElementById('v25-hud').classList.contains('on'),
            chips: document.querySelectorAll('#v25-hud .v25-chip').length, diag: getComputedStyle(document.getElementById('v25-diag')).display, phase: matchMode.phase
        };
    });
    assert.equal(s.phase, 'buy');
    assert.deepEqual(s.blue, ['player', 'ally', 'ally', 'ally', 'ally']);
    assert.equal(s.red, 5);
    assert.deepEqual(s.redHp, [100, 100, 100, 100, 100], 'the opponents have 100 health, as you');
    assert.equal(s.figures, 4);
    assert.ok(s.hud && s.chips === 10, 'team strip');
    assert.equal(s.diag, 'none', 'diagnostics are off by default');
    assert.ok(s.plan.blue && s.plan.red, 'both squads plan');
    // the pistol round: each bot spent at most its 800 and holds only what it paid for
    const COST = { classic: 0, ghost: 500, sheriff: 800, spectre: 1600, bulldog: 2050, phantom: 2900, vandal: 2900, operator: 4700 };
    for (const b of s.bots) {
        const armor = b.armor === 50 ? 1000 : (b.armor === 25 ? 400 : 0);
        const util = (b.util.smoke || 0) * 150 + (b.util.flash || 0) * 250 + (b.util.recon || 0) * 300 + (b.util.sensor || 0) * 200;
        assert.ok(COST[b.gun] + armor + util + b.credits === 800, `${b.name}: ${b.gun} ${armor} ${util} + ${b.credits} left = 800`);
    }
    // Squad AI off: the V2.4.1 round (no teammates, the bots drive themselves)
    await evaluate(() => { game.userSettings.aiSquad = 'off'; tacticalDirector.setGameMode('wave'); tacticalDirector.setGameMode('match'); });
    await frames(4);
    assert.deepEqual(await evaluate(() => [V25.ai.info().active, scene.children.filter((o) => /^v25-ally-/.test(o.name)).length, enemyObjects.some((e) => e.v25)]), [false, 0, false]);
    // other modes never start it
    await evaluate(() => { game.userSettings.aiSquad = 'on'; tacticalDirector.setGameMode('deathmatch'); });
    await frames(4);
    assert.equal(await evaluate(() => V25.ai.info().active), false);
    assert.deepEqual(errors, []);
});

test('fairness: sight needs eyes, a field of view, no walls and no smoke; sounds have an error; callouts take time and stay in the team', { timeout: 300000 }, async () => {
    const { errors, frames, evaluate } = await boot({ quality: 'low', file: FILE });
    await evaluate(() => { V25.ai.dev.setSeed(7); document.getElementById('mode-match-btn').click(); });
    await frames(3);
    const r = await evaluate(() => {
        const A = V25.ai.dev, st = A.state();
        const ally = st.actors.find((a) => a.kind === 'ally'), foe = st.actors.find((a) => a.team === 'red');
        // a wall: a map piece at least 2.4 m tall, 2 m wide and 1 m deep; the two stand either side of it, facing
        const piece = mapPieces.find((p) => p.visible !== false && p.bounds && (p.bounds.max.y - p.bounds.min.y) > 2.4 && (p.bounds.max.x - p.bounds.min.x) > 2 && (p.bounds.max.z - p.bounds.min.z) > 1);
        const b = piece.bounds, cx = (b.min.x + b.max.x) / 2;
        A.place(ally.id, cx, b.min.z - 1.2); A.place(foe.id, cx, b.max.z + 1.2);
        A.setYaw(ally.id, 0);
        const wall = A.canSee(ally.id, foe.id);
        // then both on the near side, in the open
        A.place(foe.id, cx, b.min.z - 9);
        return { out: { wall }, ally: ally.id, foe: foe.id };
    });
    assert.equal(r.out.wall, 0, 'no sight through a wall');
    // turn the ally toward the foe, then away, through the debug hook of its yaw (the state is read back)
    const sight = await evaluate(({ ally, foe }) => {
        const A = V25.ai.dev;
        const st = A.state();
        const a = st.actors.find((x) => x.id === ally), f = st.actors.find((x) => x.id === foe);
        const yawTo = Math.atan2(f.x - a.x, f.z - a.z);
        A.setYaw(ally, yawTo); const facing = A.canSee(ally, foe);
        A.setYaw(ally, yawTo + Math.PI); const behind = A.canSee(ally, foe);
        A.setYaw(ally, yawTo + 1.1); const side = A.canSee(ally, foe);
        // a smoke between them blocks it
        A.setYaw(ally, yawTo);
        agentSystem.spawnSmokeSphere((a.x + f.x) / 2, 1.4, (a.z + f.z) / 2, 0x888888, 3, 8000, gameNow(), false);
        const smoked = A.canSee(ally, foe);
        return { facing, behind, side, smoked };
    }, r);
    assert.equal(sight.facing, 2, 'seen when faced in the open');
    assert.equal(sight.behind, 0, 'not seen behind its back');
    assert.equal(sight.side, 1, 'peripheral');
    assert.equal(sight.smoked, 0, 'not seen through smoke');
    // sounds: a heard shot is remembered with an error, not as a position
    const heard = await evaluate(({ ally, foe }) => {
        const A = V25.ai.dev, st = A.state();
        const f = st.actors.find((x) => x.id === foe), a = st.actors.find((x) => x.id === ally);
        A.hearAs(foe, 'shot', f.x, f.z);
        const m = A.memory(ally).find((x) => x.id === foe);
        return m ? { err: m.err, off: Math.hypot(m.x - f.x, m.z - f.z), src: m.src, conf: m.conf } : null;
    }, r);
    assert.ok(heard && heard.src === 'hear' && heard.err >= 3 && heard.conf < 1, 'heard, with an error radius and less than full confidence');
    // callouts: the team's board gets a sighting only after the caller's delay; the other team's never does
    const calls = await evaluate(({ ally, foe }) => {
        const A = V25.ai.dev;
        const before = A.board('blue').contacts.length;
        A.callout(ally, foe, 0);
        A.deliver(performance.now());
        const now = A.board('blue').contacts.length;
        A.deliver(performance.now() + 5000);
        return { before, now, later: A.board('blue').contacts.length, red: A.board('red').contacts.filter((c) => c.id === ally).length };
    }, r);
    assert.equal(calls.now, calls.before, 'not before the delay');
    assert.equal(calls.later, calls.before + 1, 'after it');
    assert.equal(calls.red, 0, 'the other team does not hear your team\'s callouts');
    assert.deepEqual(errors, []);
});

test('rounds with you in them: you go down and the team plays on (spectating); a teammate\'s kill is not yours; orders move them', { timeout: 300000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'low', file: FILE });
    await evaluate(() => { V25.ai.dev.setSeed(11); document.getElementById('mode-match-btn').click(); });
    await skipPhase(evaluate);
    await frames(3);
    // the order keys: L opens the squad orders and Esc closes them; T is still V2.4.1's crosshair ping, not the orders
    const wheel = () => evaluate(() => document.getElementById('v25-wheel').classList.contains('on'));
    await page.keyboard.press('KeyT'); await frames(2);
    assert.equal(await wheel(), false, 'T does not open the squad orders');
    await page.keyboard.press('KeyL'); await frames(2);
    assert.equal(await wheel(), true, 'L opens the squad orders');
    await page.keyboard.press('Escape'); await frames(2);
    assert.equal(await wheel(), false, 'Esc closes them');
    // an order: follow me, then the teammates close on you (fast simulation, 4 s; the enemies are far)
    const follow = await evaluate(() => {
        const st0 = V25.ai.dev.state(), p = characterController.position;
        const d = (st) => st.actors.filter((a) => a.kind === 'ally').map((a) => Math.hypot(a.x - p.x, a.z - p.z));
        V25.ai.dev.command('follow');
        const cmd = V25.ai.dev.state().actors.filter((a) => a.kind === 'ally').map((a) => a.cmd);
        V25.ai.dev.fast(4000);
        const after = d(V25.ai.dev.state());
        return { cmd, before: d(st0), after, phase: matchMode.phase };
    });
    assert.ok(follow.cmd.every((c) => c === 'follow'));
    if (follow.phase === 'live') assert.ok(follow.after.reduce((s, x) => s + x, 0) / 4 < 7, `teammates within reach after following (${follow.after.map((x) => x.toFixed(1))})`);
    // you go down: the round goes on while teammates live; you spectate one
    const down = await evaluate(() => {
        const e = enemyObjects.find((x) => x.isActive && !x.hit);
        game.shield = 0;
        for (let i = 0; i < 6; i++) takeDamage(25, e.mesh.position, { enemy: e });
        return { phase: matchMode.phase, dead: matchMode.playerDead, them: matchMode.them };
    });
    assert.deepEqual(down, { phase: 'live', dead: true, them: 0 }, 'the round goes on');
    await frames(3);
    assert.equal(await evaluate(() => document.getElementById('v25-spec').classList.contains('on') || replayDirector.busy()), true, 'spectating (or the kill cam first)');
    // a teammate's kill: the enemy is down, your kill count is not touched
    const kill = await evaluate(() => {
        const st = V25.ai.dev.state();
        const ally = st.actors.find((a) => a.kind === 'ally' && a.alive), foe = st.actors.find((a) => a.team === 'red' && a.alive);
        const k0 = matchMode.stats.kills;
        V25.ai.dev.hit(ally.id, foe.id, 999, false);
        const st2 = V25.ai.dev.state();
        return { kills: matchMode.stats.kills - k0, foeAlive: st2.actors.find((a) => a.id === foe.id).alive, allyKills: st2.actors.find((a) => a.id === ally.id).kills, active: enemyObjects.filter((e) => e.isActive && !e.hit).length };
    });
    assert.deepEqual([kill.kills, kill.foeAlive, kill.allyKills], [0, false, 1]);
    // the last teammate down: the round is lost
    const lost = await evaluate(() => {
        const st = V25.ai.dev.state();
        const foe = st.actors.find((a) => a.team === 'red' && a.alive);
        for (const a of st.actors) if (a.kind === 'ally' && a.alive) V25.ai.dev.hit(foe.id, a.id, 999, false);
        V25.ai.dev.fast(50);
        return [matchMode.phase, matchMode.them];
    });
    assert.deepEqual(lost, ['post', 1]);
    assert.deepEqual(errors, []);
});

test('AI against AI (spectate): a seeded match plays out on the fast simulation; plants, defuses, kills on both sides, nothing stuck for good', { timeout: 900000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: FILE });
    const res = await evaluate(() => {
        game.userSettings.aiSquad = 'spectate'; game.userSettings.aiSkill = 'advanced';
        V25.ai.dev.setSeed(2025);
        tacticalDirector.setGameMode('match');
        return V25.ai.info();
    });
    assert.equal(res.spectator, true);
    assert.equal(res.blue, 5);
    let guard = 0;
    while (guard++ < 400) {
        const ph = await evaluate(() => { V25.ai.dev.fast(10000); return matchMode.phase; });
        if (ph === 'over') break;
    }
    const t = await evaluate(() => Object.assign(V25.ai.dev.telemetry(), { us: matchMode.us, them: matchMode.them, phase: matchMode.phase, roundNo: matchMode.round }));
    console.log('AI v AI:', JSON.stringify({ us: t.us, them: t.them, roundNo: t.roundNo, tel: t.tel, rounds: t.rounds.map((r) => [r.winner, r.reason, r.planted]) }));
    assert.equal(t.phase, 'over', 'the match finished');
    assert.ok(Math.max(t.us, t.them) === 7, 'first to 7');
    assert.ok(t.tel.kills.blue > 0 && t.tel.kills.red > 0, 'both sides kill');
    assert.ok(t.tel.shots > 0 && t.tel.hits > 0 && t.tel.hits < t.tel.shots, 'aim misses as well as hits');
    assert.ok(t.rounds.some((r) => r.planted), 'a spike planted at least once');
    assert.ok(t.tel.utils > 0, 'utility used');
    assert.deepEqual(errors, []);
});
