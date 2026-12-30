'use strict';
// V2.5 Squad AI (V25.ai): the 5v5 round modes, the fairness rules (no wallhacks, no free knowledge, no free guns),
// orders, spectating, and AI-against-AI matches run on the fast simulation (no drawing; the page clocks move with it).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

after(closeBrowser);

const FILE = process.env.GAME_FILE ? undefined : 'archive/versions/(V2.5) valorant-fps.html';
const skipPhase = (evaluate) => evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
// The teammates' models: V2.5's own figures, and from V2.7.1 the articulated rigs
const FIGURES = () => scene.children.filter((o) => /^(v25-ally-|v271-rig-)/.test(o.name)).length;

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
            // V2.5.1 and later buy real guns and agent ability charges: what each bot's holdings cost (null on V2.5,
            // which counts utility instead). The signature charge is free and has no price.
            spent: V25.ai._actors ? V25.ai._actors().filter((a) => a.kind !== 'player').map((a) => ({
                name: a.name, credits: a.credits, held: [a.primary && a.primary.id, a.sidearm.id, a.armor, ...['c', 'q', 'e'].map((k) => a.kit[k].charges)],
                total: [a.primary, a.sidearm].reduce((sum, g) => sum + ((g && GUN_DEFS[g.id] && GUN_DEFS[g.id].price) || 0), 0) + (a.armor === 50 ? 1000 : a.armor === 25 ? 400 : 0)
                    + ['c', 'q', 'e'].reduce((sum, k) => sum + a.kit[k].charges * a.kit[k].cost, 0)
            })) : null,
            plan: st.plan, hud: document.getElementById('v25-hud').classList.contains('on'),
            chips: document.querySelectorAll('#v25-hud .v25-chip').length, diag: getComputedStyle(document.getElementById('v25-diag')).display, phase: matchMode.phase
        };
    });
    assert.equal(s.phase, 'buy');
    assert.deepEqual(s.blue, ['player', 'ally', 'ally', 'ally', 'ally']);
    assert.equal(s.red, 5);
    assert.deepEqual(s.redHp, [100, 100, 100, 100, 100], 'the opponents have 100 health, as you');
    assert.equal(await evaluate(FIGURES), 4);
    assert.ok(s.hud && s.chips === 10, 'team strip');
    assert.equal(s.diag, 'none', 'diagnostics are off by default');
    assert.ok(s.plan.blue && s.plan.red, 'both squads plan');
    // the pistol round: each bot spent at most its 800 and holds only what it paid for
    const COST = { classic: 0, ghost: 500, sheriff: 800, spectre: 1600, bulldog: 2050, phantom: 2900, vandal: 2900, operator: 4700 };
    for (const b of s.spent || []) assert.equal(b.total + b.credits, 800, `${b.name}: ${JSON.stringify(b.held)} cost ${b.total} with ${b.credits} left = 800`);
    if (s.spent) assert.equal(s.spent.length, 9);
    for (const b of s.spent ? [] : s.bots) {
        const armor = b.armor === 50 ? 1000 : (b.armor === 25 ? 400 : 0);
        const util = (b.util.smoke || 0) * 150 + (b.util.flash || 0) * 250 + (b.util.recon || 0) * 300 + (b.util.sensor || 0) * 200;
        assert.ok(COST[b.gun] + armor + util + b.credits === 800, `${b.name}: ${b.gun} ${armor} ${util} + ${b.credits} left = 800`);
    }
    // Squad AI off: the V2.4.1 round (no teammates, the bots drive themselves)
    await evaluate(() => { game.userSettings.aiSquad = 'off'; tacticalDirector.setGameMode('wave'); tacticalDirector.setGameMode('match'); });
    await frames(4);
    assert.deepEqual(await evaluate(() => [V25.ai.info().active, enemyObjects.some((e) => e.v25)]), [false, false]);
    assert.equal(await evaluate(FIGURES), 0);
    // other modes never start it
    await evaluate(() => { game.userSettings.aiSquad = 'on'; tacticalDirector.setGameMode('deathmatch'); });
    await frames(4);
    assert.equal(await evaluate(() => V25.ai.info().active), false);
    assert.deepEqual(errors, []);
});

test('fairness: sight needs eyes, a field of view, no walls and no smoke; sounds have an error; callouts take time and stay in the team', { timeout: 300000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'low', file: FILE });
    await evaluate(() => { V25.ai.dev.setSeed(7); document.getElementById('mode-match-btn').click(); matchMode.phaseEndsAt = performance.now() + 600000; });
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
        agentSystem.spawnSmokeSphere((a.x + f.x) / 2, 1.4, (a.z + f.z) / 2, 0x888888, 3, 8000, gameNow(), false);
        return { facing, behind, side, at: { ax: a.x, az: a.z, fx: f.x, fz: f.z, yaw: yawTo } };
    }, r);
    // V2.5.1 keeps a line of sight for 100 ms: look again once that has passed. The buy phase is held open (outside a live
    // round the squad bots do not move, shoot or use abilities), and each look also puts both back and turns the ally to
    // the foe in the same call as canSee; with the smoke taken away the same look sees the foe
    const look = () => evaluate(({ ally, foe, at }) => {
        const A = V25.ai.dev;
        A.place(ally, at.ax, at.az); A.place(foe, at.fx, at.fz); A.setYaw(ally, at.yaw);
        return A.canSee(ally, foe);
    }, { ally: r.ally, foe: r.foe, at: sight.at });
    await page.waitForTimeout(150);
    sight.smoked = await look();
    await evaluate(() => { for (const s of agentSystem.smokes) { s.inUse = false; s.group.visible = false; } });
    await page.waitForTimeout(150);
    sight.cleared = await look();
    assert.equal(sight.facing, 2, 'seen when faced in the open');
    assert.equal(sight.behind, 0, 'not seen behind its back');
    assert.equal(sight.side, 1, 'peripheral');
    assert.equal(sight.smoked, 0, 'not seen through smoke');
    assert.equal(sight.cleared, 2, 'seen again from the same spots once the smoke is gone');
    // sounds: a heard shot is remembered with an error, not as a position
    const heard = await evaluate(({ ally, foe }) => {
        const A = V25.ai.dev, st = A.state();
        const f = st.actors.find((x) => x.id === foe), a = st.actors.find((x) => x.id === ally);
        A.hearAs(foe, 'shot', f.x, f.z);
        const m = A.memory(ally).find((x) => x.id === foe);
        return m ? { err: m.err, off: Math.hypot(m.x - f.x, m.z - f.z), src: m.src, conf: m.conf } : null;
    }, r);
    // (V2.5.1 and later note what was heard: 'hear_shot')
    assert.ok(heard && ['hear', 'hear_shot'].includes(heard.src) && heard.err >= 3 && heard.conf < 1, `heard, with an error radius and less than full confidence (${JSON.stringify(heard)})`);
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
    // The squads use their abilities, and a dismiss, a shield block or a second life outlasts one hit (the round was once
    // still live, locally and on CI, after every teammate had been hit for 999): take those away just before the hits
    // (V2.5, the archive this file loads by default, has none of those and does not hand out its actors, so there is
    // nothing to take; V2.7 and later, the active game included, do)
    await evaluate(() => {
        window.__mortal = () => {
            for (const a of V25.ai._actors ? V25.ai._actors() : []) { a.intangibleUntil = 0; a.shieldHitBlock = 0; a.rewindUntil = 0; a.selfReviveCount = 0; a.ultPoints = 0; }
        };
    });
    // a teammate's kill: the enemy is down, your kill count is not touched
    const kill = await evaluate(() => {
        __mortal();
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
        __mortal();
        const st = V25.ai.dev.state();
        const foe = st.actors.find((a) => a.team === 'red' && a.alive);
        for (const a of st.actors) if (a.kind === 'ally' && a.alive) V25.ai.dev.hit(foe.id, a.id, 999, false);
        V25.ai.dev.fast(50);
        return [matchMode.phase, matchMode.them];
    });
    assert.deepEqual(lost, ['post', 1]);
    assert.deepEqual(errors, []);
});

// A squad bot's kill used to reward you as your own: an ultimate point, a step to the signature recharge, the orbs and
// the kill passives. (The active build: the fix is not in V2.5.)
test('a teammate\'s kill gives you no ultimate point, signature charge, orb or kill passive; your own kill does', { timeout: 300000 }, async () => {
    const { errors, frames, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    await evaluate(() => { V25.ai.dev.setSeed(11); document.getElementById('mode-match-btn').click(); });
    await skipPhase(evaluate);
    await frames(3);
    const r = await evaluate(() => {
        const actors = V25.ai._actors();
        const ally = actors.find((a) => a.kind === 'ally' && a.alive);
        const foes = actors.filter((a) => a.team === 'red' && a.alive);
        // (whatever would keep a foe up: a revive, a one-hit shield, a moment untouchable)
        const bare = (a) => { a.selfReviveCount = 0; a.rewindUntil = 0; a.shieldHitBlock = 0; a.intangibleUntil = 0; a.ultPoints = 0; };
        const teammates = (a) => { bare(a); V25.ai.dev.hit(ally.id, a.id, 1e6); return !a.alive; };
        const yours = (a) => { bare(a); damageEnemyActor(a.ref, 1e6, performance.now(), Date.now(), 'VANDAL', 'torso'); return a.ref.hit; };
        const ready = (agent) => {
            agentSystem.selectAgent(agent);
            const sig = agentSystem.stateByAgent[agent].e;
            sig.charges = 0; sig.rechargeEnd = 0;
            game.ultPoints = 0; game.signatureKillCounter = 0; game.health = 50; game.shield = 0;
            game.ultAgent = null; game.ultActiveUntil = 0; agentSystem.miksHarmonizeUntil = 0; agentSystem.isoDoubleTapUntil = 0;
            for (const o of agentSystem.soulOrbs.concat(agentSystem.isoEnergyOrbs)) o.inUse = false;
        };
        const got = () => ({
            ult: game.ultPoints, signature: agentSystem.stateByAgent[game.activeAgent].e.charges, towards: game.signatureKillCounter,
            soulOrbs: agentSystem.soulOrbs.filter((o) => o.inUse).length, isoOrbs: agentSystem.isoEnergyOrbs.filter((o) => o.inUse).length,
            hp: game.health, shield: game.shield, kills: matchMode.stats.kills
        });
        const none = { ult: 0, signature: 0, towards: 0, soulOrbs: 0, isoOrbs: 0, hp: 50, shield: 0, kills: 0 };
        const out = { phase: matchMode.phase, foes: foes.length, none };

        // two teammate's kills: the ultimate point, the two-kill signature recharge, soul orbs, Vyse's heal and armour
        ready('vyse');
        out.down = [teammates(foes[0]), teammates(foes[1])];
        out.mate = got();
        // one more during your Jett ultimate, Iso's Double Tap and Miks's Harmonize
        ready('jett');
        const now = gameNow();
        game.ultAgent = 'jett'; game.ultActiveUntil = now + 5000;
        agentSystem.isoDoubleTapUntil = now + 5000; agentSystem.miksHarmonizeUntil = now + 2000;
        game.weapons[game.activeWeapon].ammo = 1;
        out.down.push(teammates(foes[2]));
        out.mateInUlt = Object.assign(got(), {
            ammo: game.weapons[game.activeWeapon].ammo, ultLeft: Math.round(game.ultActiveUntil - now), harmonizeLeft: Math.round(agentSystem.miksHarmonizeUntil - now)
        });
        // two of your own: all of it, as before
        ready('vyse');
        out.down.push(yours(foes[3]), yours(foes[4]));
        out.own = got();
        return out;
    });
    assert.deepEqual([r.phase, r.foes, r.down], ['live', 5, [true, true, true, true, true]], 'five opponents go down in the live round');
    assert.deepEqual(r.mate, r.none, 'a teammate\'s kills give you nothing');
    assert.deepEqual(r.mateInUlt, Object.assign({}, r.none, { ammo: 1, ultLeft: 5000, harmonizeLeft: 2000 }), 'nor your ultimate\'s and abilities\' kill bonuses');
    assert.deepEqual(r.own, { ult: 2, signature: 2, towards: 0, soulOrbs: 2, isoOrbs: 0, hp: 74, shield: 30, kills: 2 }, 'your own kills do');
    assert.deepEqual(errors, []);
});

// The squad bots' smokes come from your smoke pool: a bot Viper's poison used to damage your opponents as your own
// damage (also an opposing Viper's, on her own side), and an opposing Omen or Cypher smoke marked her own side for you.
test('a bot Viper\'s smoke or pit kill pays you nothing and an opposing bot\'s smoke leaves its own side alone; your own smoke kill pays', { timeout: 300000 }, async () => {
    const { errors, frames, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    await evaluate(() => {
        const squad = (ids) => ids.map((agentId) => ({ agentId }));
        agentSystem.selectAgent('vyse');
        V25.ai.dev.setSeed(11);
        V25.ai.setExternalRoster({ player: null, blue: squad(['viper', 'omen', 'sage', 'jett']), red: squad(['viper', 'omen', 'cypher', 'sage', 'jett']) });
        V25.ai.setExternalRoster = () => {};   // starting a match sets its own squads: keep these
        document.getElementById('mode-match-btn').click();
    });
    await skipPhase(evaluate);
    await frames(3);
    assert.deepEqual(await evaluate(() => V25.ai._actors().map((a) => a.team + ' ' + a.agentId)), [
        'blue vyse', 'blue viper', 'blue omen', 'blue sage', 'blue jett', 'red viper', 'red omen', 'red cypher', 'red sage', 'red jett'
    ], 'the squads the casts need');
    const r = await evaluate(() => {
        const S = V25.ai.v30.state();
        S.noUtil = true;   // only the casts below
        const actors = V25.ai._actors();
        const bot = (team, agent) => actors.find((a) => a.team === team && a.agentId === agent && a.kind !== 'player');
        const mateViper = bot('blue', 'viper'), mateOmen = bot('blue', 'omen');
        const redViper = bot('red', 'viper'), redOmen = bot('red', 'omen'), redCypher = bot('red', 'cypher'), redSage = bot('red', 'sage'), redJett = bot('red', 'jett');
        for (const a of actors) if (a.kind !== 'player') a.blindUntil = performance.now() + 600000;   // nobody shoots
        const at = V25.ai.v30.posOf(redSage), x = at.x, z = at.z;
        const kills = [];
        V30.on('kill', ({ killer, victim }) => kills.push([killer && killer.id, victim.id]));

        const clear = () => {
            for (const s of agentSystem.smokes) { s.inUse = false; s.group.visible = false; }
            for (const zone of S.aiZones) if (zone.mesh) scene.remove(zone.mesh);
            S.aiZones.length = 0; S.pending.length = 0;
            S.team.blue.claims.length = 0; S.team.red.claims.length = 0;
        };
        const ready = () => {
            const sig = agentSystem.stateByAgent[game.activeAgent].e;
            sig.charges = 0; sig.rechargeEnd = gameNow() + 600000;   // only a kill brings it back, not its cooldown
            game.ultPoints = 0; game.signatureKillCounter = 0; game.health = 50; game.shield = 0;
            for (const o of agentSystem.soulOrbs.concat(agentSystem.isoEnergyOrbs)) o.inUse = false;
        };
        const stats = () => ({
            score: game.score, credits: game.creds, matchKills: matchMode.stats.kills, xpKills: progression.stats.kills, xp: progression.totalXp,
            ult: game.ultPoints, signature: agentSystem.stateByAgent[game.activeAgent].e.charges, towards: game.signatureKillCounter,
            orbs: agentSystem.soulOrbs.concat(agentSystem.isoEnergyOrbs).filter((o) => o.inUse).length, hp: game.health, shield: game.shield
        });
        const changed = (before) => Object.fromEntries(Object.entries(stats()).filter(([k, v]) => v !== before[k]).map(([k, v]) => [k, v - before[k]]));
        const weaken = (a, hp) => {
            a.selfReviveCount = 0; a.rewindUntil = 0; a.shieldHitBlock = 0; a.intangibleUntil = 0; a.ultPoints = 0;
            a.hp = hp; a.armor = 0; a.ref.health = hp; a.ref.armor = 0;
            a.ref.revealedUntil = 0; a.ref.slowedUntil = 0; a.ref.burningUntil = 0;
        };
        // every opponent back up and whole before a cast, so no cast depends on the last and no bystander falls
        const heal = () => {
            for (const a of actors) {
                if (a.team !== 'red') continue;
                if (!a.alive) V25.ai.v30.revive(a, x + 20, z, 0);
                weaken(a, 100);
            }
        };
        // cast a bot's smoke (q or e) or pit (x) over a target held at (x, z), for up to 3 s or until it falls
        const over = (caster, slot, target, hp) => {
            clear(); ready(); heal(); weaken(target, hp);
            caster.suppressedUntil = 0;
            if (slot === 'x') { V25.ai.dev.place(caster.id, x + 3, z); caster.ultPoints = caster.kit.x.ultCost; }
            else { caster.kit[slot].charges = 1; caster.kit[slot].readyAt = 0; }
            V25.ai.dev.place(target.id, x, z);
            const before = stats();
            const cast = V25.ai.dev.castAbility(caster.id, slot, x, z);
            let inside = false, revealed = false, slowed = false;
            for (let i = 0; i < 60 && target.alive; i++) {
                V25.ai.dev.place(target.id, x, z);
                V25.ai.dev.fast(50);
                const p = V25.ai.v30.posOf(target);
                inside = inside || agentSystem.smokes.some((s) => s.inUse && Math.hypot(s.position.x - p.x, s.position.z - p.z) <= s.radius);
                revealed = revealed || target.ref.revealedUntil > gameNow();
                slowed = slowed || target.ref.slowedUntil > gameNow();
            }
            return { cast, inside, alive: target.alive, hp: target.ref.health, revealed, slowed, player: changed(before) };
        };

        const out = { ids: { mateViper: mateViper.id, redSage: redSage.id, redJett: redJett.id, redCypher: redCypher.id } };
        // the opposing bots' smokes over their own side: nothing happens to it
        out.redViperSmoke = over(redViper, 'q', redOmen, 6);
        out.redViperPit = over(redViper, 'x', redOmen, 6);
        out.redDarkCover = over(redOmen, 'e', redCypher, 100);
        out.redCage = over(redCypher, 'q', redSage, 100);
        // a teammate's smoke still marks an opponent
        out.mateDarkCover = over(mateOmen, 'e', redCypher, 100);
        // a teammate Viper's smoke and pit kill, as the Viper's own kills
        out.mateViperSmoke = over(mateViper, 'q', redSage, 6);
        out.mateViperPit = over(mateViper, 'x', redJett, 6);
        out.kills = kills.slice();
        // your own Viper smoke, thrown as you throw it
        clear(); agentSystem.selectAgent('viper'); ready();
        agentSystem.castViperPoisonCloud(gameNow());
        let cloud = null;
        for (let i = 0; i < 100 && !cloud; i++) { V25.ai.dev.fast(50); cloud = agentSystem.smokes.find((s) => s.inUse && s.isPoisonCloud); }
        heal(); weaken(redCypher, 6);
        const before = stats();
        for (let i = 0; cloud && i < 60 && redCypher.alive; i++) { V25.ai.dev.place(redCypher.id, cloud.position.x, cloud.position.z); V25.ai.dev.fast(50); }
        out.own = { cloud: !!cloud, alive: redCypher.alive, player: changed(before) };
        out.phase = matchMode.phase;
        return out;
    });
    const untouched = { cast: true, inside: true, alive: true, revealed: false, slowed: false, player: {} };
    assert.deepEqual(r.redViperSmoke, Object.assign({ hp: 6 }, untouched), 'an opposing Viper\'s smoke does not hurt or mark her own side');
    assert.deepEqual(r.redViperPit, Object.assign({ hp: 6 }, untouched), 'nor does her pit');
    assert.deepEqual(r.redDarkCover, Object.assign({ hp: 100 }, untouched), 'an opposing Omen\'s smoke does not mark his own side');
    assert.deepEqual(r.redCage, Object.assign({ hp: 100 }, untouched), 'nor does an opposing Cypher\'s cage');
    assert.deepEqual([r.mateDarkCover.inside, r.mateDarkCover.revealed, r.mateDarkCover.slowed, r.mateDarkCover.player], [true, true, true, {}], 'a teammate\'s smoke marks an opponent, as before');
    for (const k of ['mateViperSmoke', 'mateViperPit']) {
        assert.deepEqual([r[k].cast, r[k].inside, r[k].alive, r[k].player], [true, true, false, {}], `${k}: the opponent falls and nothing of yours changes`);
    }
    assert.deepEqual(r.kills, [[r.ids.mateViper, r.ids.redSage], [r.ids.mateViper, r.ids.redJett]], 'both kills are the teammate Viper\'s');
    assert.deepEqual([r.own.cloud, r.own.alive], [true, false], 'your own smoke kills');
    const p = r.own.player;
    assert.deepEqual([p.matchKills, p.xpKills, p.ult, p.credits > 0, p.score > 0], [1, 1, 1, true, true], `your own smoke kill pays you: ${JSON.stringify(p)}`);
    assert.equal(r.phase, 'live');
    assert.deepEqual(errors, []);
});

// Iso's Kill Contract paid on the target's death, whoever dealt it. (The active build: the fix is not in V2.5.)
test('a teammate killing your Kill Contract target ends it unpaid; killing it yourself wins it', { timeout: 300000 }, async () => {
    const { errors, frames, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    await evaluate(() => { agentSystem.selectAgent('iso'); V25.ai.dev.setSeed(11); document.getElementById('mode-match-btn').click(); });
    await skipPhase(evaluate);
    await frames(3);
    const r = await evaluate(() => {
        if (game.activeAgent !== 'iso') agentSystem.selectAgent('iso');
        const actors = V25.ai._actors();
        const ally = actors.find((a) => a.kind === 'ally' && a.alive);
        // (nobody else is to hurt or heal you meanwhile, or your health would not say what the contract paid)
        V25.ai.v30.state().noUtil = true;
        for (const a of actors) if (a.team === 'red') a.blindUntil = performance.now() + 600000;
        const duel = (kill) => {
            game.ultPoints = game.maxUltPoints; game.ultActiveUntil = 0; game.ultAgent = null;
            agentSystem.castAbility('x');
            const kc = agentSystem.isoKillContract, target = actors.find((a) => a.ref === kc.targetEnemy);
            if (!kc.active || !target) return { cast: false };
            game.health = 40; game.shield = 0; agentSystem.isoDoubleTapUntil = 0;
            target.selfReviveCount = 0; target.rewindUntil = 0; target.shieldHitBlock = 0; target.intangibleUntil = 0; target.ultPoints = 0;
            kill(target);
            V25.ai.dev.fast(50);
            return { cast: true, down: !target.alive || !!target.ref.hit, open: kc.active, hp: game.health, shield: game.shield, doubleTap: agentSystem.isoDoubleTapUntil > 0 };
        };
        return {
            phase: matchMode.phase,
            mate: duel((t) => V25.ai.dev.hit(ally.id, t.id, 1e6)),
            own: duel((t) => damageEnemyActor(t.ref, 1e6, performance.now(), Date.now(), 'VANDAL', 'torso'))
        };
    });
    assert.equal(r.phase, 'live');
    assert.deepEqual(r.mate, { cast: true, down: true, open: false, hp: 40, shield: 0, doubleTap: false }, 'a teammate\'s kill of your target pays you nothing');
    // (40, and 35 for the duel, and 35 for a kill during your ultimate, as before)
    assert.deepEqual(r.own, { cast: true, down: true, open: false, hp: 100, shield: 50, doubleTap: true }, 'your own kill wins the duel');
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
    const fmt = await evaluate(() => ({ win: matchMode.cfg.winTarget, byTwo: !!matchMode.cfg.winByTwo, def: typeof V26 !== 'undefined' && V26.competitive ? 13 : 7 }));
    assert.equal(fmt.win, fmt.def, 'the default format: first to 7 in V2.5, to 13 from V2.6');
    // the match ends at the target: past it only when it must be won by two rounds, then by exactly two
    const top = Math.max(t.us, t.them), lead = Math.abs(t.us - t.them);
    assert.ok(fmt.byTwo ? top >= fmt.win && lead >= 2 && (top === fmt.win || lead === 2) : top === fmt.win, `first to ${fmt.win} (${t.us} : ${t.them})`);
    assert.ok(t.tel.kills.blue > 0 && t.tel.kills.red > 0, 'both sides kill');
    assert.ok(t.tel.shots > 0 && t.tel.hits > 0 && t.tel.hits < t.tel.shots, 'aim misses as well as hits');
    assert.ok(t.rounds.some((r) => r.planted), 'a spike planted at least once');
    assert.ok(t.tel.utils > 0, 'utility used');
    assert.deepEqual(errors, []);
});

// The squad bot that is planting or defusing stands still ('hold'). Moved off the spot by a flash or a crowd of teammates
// it used to hold where it stood, out of reach, until the round ran out. (The active build: the fix is not in V2.5.)
test('a planter or defuser moved off its spot walks back and finishes', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    await evaluate(() => {
        const S = { blind: null, force: null };
        window.__s = S;
        V30.on('v25.plan', (p, ctx) => (S.force && ctx.team === 'red' ? Object.assign({}, p, { site: S.force, alt: S.force }) : undefined));
        // The other squad sees nothing, and this squad cannot die (the other's mollies and ults still land)
        V30.on('simStep', () => {
            if (game.health > 0) { game.health = 100; game.shield = 50; }
            for (const a of V25.ai._actors()) {
                if (a.kind === 'player') continue;
                if (a.team === S.blind) a.blindUntil = performance.now() + 1000;
                else if (S.blind && a.alive) { if (a.kind === 'enemy') a.ref.health = 1e4; else a.hp = 1e4; }
            }
        });
        // A live round with the opposing squad attacking site A
        window.__round = (blind) => {
            S.blind = blind; S.force = 'A';
            V25.ai.dev.setSeed(21);
            tacticalDirector.setGameMode('wave');
            tacticalDirector.setGameMode('match');
            matchMode.round = matchMode.cfg.halfRounds;
            matchMode.startRound(performance.now());
            matchMode.phaseEndsAt = performance.now();
            V25.ai.dev.fast(50);
        };
        // Runs until a bot of the team has the flag, then puts it `far` metres from the spot (on open floor).
        // alone: its squad mates die there and then, so nobody else can finish the job for it
        window.__move = (team, flag, spot, far, alone) => {
            let bot = null;
            for (let i = 0; i < 900 && !bot && matchMode.phase === 'live'; i++) {
                V25.ai.dev.fast(100);
                bot = V25.ai._actors().find((a) => a.team === team && a.kind !== 'player' && a.alive && a[flag]);
            }
            if (!bot) return { found: false };
            const s = spot();
            for (let k = 0; k < 16; k++) {
                const q = V25.ai.v30.openNear(s.x + Math.cos(k * Math.PI / 8) * far, s.z + Math.sin(k * Math.PI / 8) * far, 0.2);
                const d = Math.hypot(q.x - s.x, q.z - s.z);
                if (d > far - 0.4 && d < far + 0.4 && navGrid.routeLength(q.x, q.z, s.x, s.z) >= 0 && navGrid.routeLength(q.x, q.z, s.x, s.z) < far + 2) {
                    V25.ai.dev.place(bot.id, q.x, q.z);
                    if (alone) {
                        const foe = V25.ai._actors().find((a) => a.team !== team);
                        for (const a of V25.ai._actors()) {
                            for (let n = 0; n < 3 && a.team === team && a.kind !== 'player' && a !== bot && a.alive; n++) V25.ai.dev.hit(foe.id, a.id, 1e6);
                        }
                    }
                    return { found: true, moved: true, from: d };
                }
            }
            return { found: true, moved: false };
        };
    });
    const plant = await evaluate(() => {
        __round('blue');
        const out = __move('red', 'planting', () => tacticalDirector.spikeSites.A.pos, 3.8);
        for (let i = 0; i < 20 && tacticalDirector.spikeState !== 'planted' && matchMode.phase === 'live'; i++) V25.ai.dev.fast(1000);
        out.state = tacticalDirector.spikeState;
        return out;
    });
    assert.ok(plant.found && plant.moved, `a planter was moved off its spot (${JSON.stringify(plant)})`);
    assert.equal(plant.state, 'planted', 'it walks back and plants');

    const defuse = await evaluate(() => {
        __round('red');
        tacticalDirector.matchBotPlant('A', performance.now());
        let reason = null;
        const end = matchMode.endRound;
        matchMode.endRound = function (won, why) { if (this.phase === 'live') reason = why; return end.apply(this, arguments); };
        const out = __move('blue', 'defusing', () => tacticalDirector.activeSpikeSitePos, 3, true);
        for (let i = 0; i < 20 && matchMode.phase === 'live'; i++) V25.ai.dev.fast(1000);
        matchMode.endRound = end;
        out.reason = reason;
        return out;
    });
    assert.ok(defuse.found && defuse.moved, `a defuser was moved off the spike (${JSON.stringify(defuse)})`);
    assert.match(String(defuse.reason), /^SPIKE DEFUSED BY /, 'it walks back and defuses');
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    assert.deepEqual(errors, []);
});

// The box practice targets hang over the lanes with their undersides at head height, and the walk grid does not have
// them: a squad bot sent down such a lane pressed into one until the round ran out
test('a squad bot walks on under a practice target that hangs in its lane', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    const r = await evaluate(() => {
        let bot = null;
        const goal = { x: 13, z: 4 };
        V30.on('v25.planGoal', ({ a }) => {
            if (a !== bot) return false;
            V25.ai.v30.setGoal(a, goal.x, goal.z, 'run', 'test');
            return true;
        });
        V30.on('simStep', () => {
            if (game.health > 0) { game.health = 100; game.shield = 50; }
            for (const a of V25.ai._actors()) if (a.kind !== 'player' && a !== bot) a.blindUntil = performance.now() + 1000;
        });
        // The squad minds off (V3.0): their lurk, stage and wait orders take a bot's goal ahead of the hook above
        // (V30.claim stops at the first), so whether this bot walked the lane hung on the habits of the player the
        // matchmaker put in its seat. The walk round a hanging target is the squad's own movement either way
        game.userSettings.v30AiMind = 'off';
        V25.ai.dev.setSeed(5);
        tacticalDirector.setGameMode('wave');
        rebuildMapPreset('lotus');   // its Torch Passage: a 4 m lane along z = 4
        tacticalDirector.setGameMode('match');
        matchMode.round = matchMode.cfg.halfRounds;   // the opposing squad attacks
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        V25.ai.dev.fast(50);
        // A box target at that lane's low spot (where respawns and map changes put one)
        const target = targetObjects.find((t) => t.collider);
        activateTarget(target, 9, 3, 4, null);
        target.health = 1e9;   // (a stray round or a grenade must not take it out of the lane during the walk)
        const underside = target.collider.minY;
        const carrier = V25.ai.v30.state().spike.carrier;
        bot = V25.ai._actors().find((a) => a.team === 'red' && a !== carrier);
        V25.ai.dev.place(bot.id, 5, 4);
        bot.goal = null; bot.blindUntil = 0;
        // Nobody to fight on the way: its opponents are put down (you, far off at your spawn, stay up, so the round goes on)
        const far = mapLayout().spawns.defend, cc = characterController;
        cc.position.set(far.x, cc.standHeight, far.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        for (let n = 0; n < 3; n++) for (const a of V25.ai._actors()) if (a.team === 'blue' && a.kind !== 'player' && a.alive) V25.ai.dev.hit(bot.id, a.id, 1e6);
        const up = V25.ai._actors().filter((a) => a.team === 'blue' && a.kind !== 'player' && a.alive).length;
        const stuck = V25.ai.dev.telemetry().tel.stuck;
        let secs = -1;
        for (let i = 0; i < 100 && secs < 0; i++) {
            V25.ai.dev.fast(100);
            if (V25.ai.v30.posOf(bot).x > 11.5) secs = i / 10;
        }
        const p = V25.ai.v30.posOf(bot);
        const at = { x: +p.x.toFixed(2), z: +p.z.toFixed(2), task: bot.task }, still = target.active && target.collider.minY === underside;
        tacticalDirector.setGameMode('wave');
        return { up, secs, at, still, underside, stuck: V25.ai.dev.telemetry().tel.stuck - stuck };
    });
    assert.ok(r.underside < 2.1, `the target hangs into a walker's head room (${r.underside} m)`);
    assert.ok(r.still, 'it still hangs there');
    assert.equal(r.up, 0, 'no opponent is left to stop for');
    assert.ok(r.secs >= 0, `the bot gets past it within 10 s (${JSON.stringify(r.at)})`);
    assert.equal(r.stuck, 0, 'without sticking');
    assert.deepEqual(errors, []);
});

// Ability walls are not in the walk grid either. On Haven's C site a defuser held up between a wall cast across the
// spike and the block beside it sidestepped past the wall's end, and from there the middle of the grid cell ahead lay
// dead beyond that end: each step into it was pushed straight back, and it marked time there until the next recovery
test('a squad bot held up at the end of an ability wall goes round it', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    const r = await evaluate(() => {
        let bot = null, wall = null;
        const goal = { x: 8, z: 37 };   // Haven's C spike spot
        V30.on('v25.planGoal', ({ a }) => {
            if (a !== bot) return false;
            V25.ai.v30.setGoal(a, goal.x, goal.z, 'run', 'test');
            return true;
        });
        V30.on('simStep', () => {
            if (game.health > 0) { game.health = 100; game.shield = 50; }
            for (const a of V25.ai._actors()) if (a.kind !== 'player' && a !== bot) a.blindUntil = performance.now() + 1000;
            const w = V25.ai.v30.state().aiWalls;   // the test's wall alone
            for (let i = w.length - 1; i >= 0; i--) if (w[i] !== wall) w.splice(i, 1);
        });
        game.userSettings.v30AiMind = 'off';   // (as above: the walk is under test, so the bot's goal is the test's)
        V25.ai.dev.setSeed(5);
        tacticalDirector.setGameMode('wave');
        rebuildMapPreset('haven');
        tacticalDirector.setGameMode('match');
        matchMode.round = matchMode.cfg.halfRounds;
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        V25.ai.dev.fast(50);
        const carrier = V25.ai.v30.state().spike.carrier;
        bot = V25.ai._actors().find((a) => a.team === 'red' && a !== carrier);
        // Just past the wall's end, and already marking time, as after that sidestep
        V25.ai.dev.place(bot.id, 12.02, 38.78);
        V25.ai.v30.setGoal(bot, goal.x, goal.z, 'run', 'test');
        bot.stuckT = 0.8; bot.stuckStage = 1; bot.blindUntil = 0;
        const far = mapLayout().spawns.defend, cc = characterController;
        cc.position.set(far.x, cc.standHeight, far.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        for (let n = 0; n < 3; n++) for (const a of V25.ai._actors()) if (a.team === 'blue' && a.kind !== 'player' && a.alive) V25.ai.dev.hit(bot.id, a.id, 1e6);
        // The wall runs through the spot, its end between the spot and the block
        wall = { team: 'blue', x1: 5, z1: 35.8, x2: 11, z2: 38.2, blocksMove: true, blocksSight: false, mesh: null, until: performance.now() + 60000 };
        V25.ai.v30.state().aiWalls.push(wall);
        const stuck = V25.ai.dev.telemetry().tel.stuck;
        let secs = -1;
        for (let i = 0; i < 100 && secs < 0; i++) {
            V25.ai.dev.fast(100);
            const p = V25.ai.v30.posOf(bot);
            if (Math.hypot(p.x - goal.x, p.z - goal.z) < 1.45) secs = i / 10;   // (near enough to defuse)
        }
        const p = V25.ai.v30.posOf(bot);
        const out = { secs, at: [+p.x.toFixed(2), +p.z.toFixed(2)], stuck: V25.ai.dev.telemetry().tel.stuck - stuck };
        tacticalDirector.setGameMode('wave');
        return out;
    });
    assert.ok(r.secs >= 0, `the bot gets to the spot within 10 s (${JSON.stringify(r.at)})`);
    assert.equal(r.stuck, 0, 'without sticking');
    assert.deepEqual(errors, []);
});

// A bot marking time is steered at the middle of the grid cell ahead (for a doorway's jamb), and the grid knows nothing
// of ability walls: beside one, that turned its step into the wall, and the push sent it straight back. On Bind a wall
// across Caravan Road held a bot by its north end like that (the wall as it stood in a seeded round)
test('a squad bot marking time against an ability wall is not steered into it, and gets round its end', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    const r = await evaluate(() => {
        let bot = null, wall = null;
        const goal = { x: 10, z: 38 };
        V30.on('simStep', () => {
            if (game.health > 0) { game.health = 100; game.shield = 50; }
            const w = V25.ai.v30.state().aiWalls;   // the test's wall alone
            for (let i = w.length - 1; i >= 0; i--) if (w[i] !== wall) w.splice(i, 1);
            if (!bot) return;
            for (const a of V25.ai._actors()) if (a !== bot && a.kind !== 'player') { a.nextThink = Infinity; a.pace = 'hold'; a.target = null; a.blindUntil = performance.now() + 1000; }
            // (facing east all the way: the stuck recovery's first sidestep goes to one side of the way the bot faces, by its
            // id, and for this bot that is due north, along the wall)
            bot.yaw = bot.aimYaw = Math.PI / 2;
        });
        game.userSettings.v30AiMind = 'off';
        V25.ai.dev.setSeed(5);
        tacticalDirector.setGameMode('wave');
        rebuildMapPreset('bind');
        tacticalDirector.setGameMode('match');
        matchMode.round = 0;
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        V25.ai.dev.fast(50);
        const far = mapLayout().spawns.attack, cc = characterController;
        cc.position.set(far.x, cc.standHeight, far.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        const S = V25.ai.v30.state();
        bot = V25.ai._actors().filter((a) => a.team === 'blue' && a.kind !== 'player' && a !== S.spike.carrier && a.id % 2 === 0).sort((x, y) => x.id - y.id)[0];
        wall = { team: 'red', x1: -9.31, z1: 37.33, x2: -8.77, z2: 43.81, blocksMove: true, blocksSight: false, mesh: null, until: performance.now() + 60000 };
        S.aiWalls.push(wall);
        V25.ai.dev.place(bot.id, -16, 43.8);
        V25.ai.v30.setGoal(bot, goal.x, goal.z, 'run', 'test');
        bot.nextThink = Infinity; bot.blindUntil = 0; bot.target = null; bot.stimUntil = bot.hasteUntil = bot.slowedUntil = bot.concussedUntil = 0;
        const tel = () => V25.ai.dev.telemetry().tel, before = [tel().stuck, tel().recover];
        // (which side of a, b the point c is on: a step goes through the wall where each segment's ends are on both sides)
        const side = (a, b, c) => Math.sign((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
        const w1 = { x: wall.x1, z: wall.z1 }, w2 = { x: wall.x2, z: wall.z2 };
        let secs = -1, through = 0, was = { x: -16, z: 43.8 };
        for (let i = 0; i < 100 && secs < 0; i++) {
            V25.ai.dev.fast(100);
            const p = V25.ai.v30.posOf(bot), at = { x: p.x, z: p.z };
            if (side(was, at, w1) !== side(was, at, w2) && side(w1, w2, was) !== side(w1, w2, at)) through++;
            was = at;
            if (Math.hypot(p.x - goal.x, p.z - goal.z) < 1.45) secs = i / 10;
        }
        const out = { secs, through, at: [+was.x.toFixed(2), +was.z.toFixed(2)], stuck: tel().stuck - before[0], recover: tel().recover - before[1] };
        tacticalDirector.setGameMode('wave');
        return out;
    });
    assert.ok(r.secs >= 0, `the bot gets to its spot within 10 s (${JSON.stringify(r)})`);
    assert.equal(r.through, 0, `round the wall's end, not through it (${JSON.stringify(r)})`);
    assert.deepEqual([r.stuck, r.recover], [0, 0], `without sticking (${JSON.stringify(r)})`);
    assert.deepEqual(errors, []);
});

// Nor does the grid know your Barrier Orb, which stops a bot by its box, as the map's boxes do. On Ascent, with the Orb
// across its way, a bot marking time against it was steered into it until the stuck recovery moved it
test('a squad bot marking time against your Barrier Orb is not steered into it, and gets round it', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    const r = await evaluate(() => {
        let bot = null;
        const goal = { x: 27.5, z: 4.5 }, spot = { x: 36.04, z: 19.93 };
        V30.on('simStep', () => {
            if (game.health > 0) { game.health = 100; game.shield = 50; }
            V25.ai.v30.state().aiWalls.length = 0;   // your Orb is the only wall
            if (!bot) return;
            for (const a of V25.ai._actors()) if (a !== bot && a.kind !== 'player') { a.nextThink = Infinity; a.pace = 'hold'; a.target = null; a.blindUntil = performance.now() + 1000; }
        });
        game.userSettings.v30AiMind = 'off';
        V25.ai.dev.setSeed(5);
        tacticalDirector.setGameMode('wave');
        rebuildMapPreset('ascent');
        tacticalDirector.setGameMode('match');
        matchMode.round = 0;
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        V25.ai.dev.fast(50);
        const cc = characterController, put = (x, z) => { cc.position.set(x, cc.standHeight, z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0); };
        // cast as you would: a step short of the spot, looking north, level
        put(spot.x, spot.z + AGENT_TUNING.sage.c.spawnAheadM);
        camera.rotation.x = 0; camera.rotation.y = 0;
        agentSystem.castSageBarrierOrb(gameNow());
        const orb = agentSystem.iceWalls.find((w) => w.inUse), box = orb.collider;
        const far = mapLayout().spawns.attack;
        put(far.x, far.z);
        const S = V25.ai.v30.state();
        bot = V25.ai._actors().filter((a) => a.team === 'blue' && a.kind !== 'player' && a !== S.spike.carrier && a.id % 2 === 0).sort((x, y) => x.id - y.id)[0];
        V25.ai.dev.place(bot.id, 37.6, 30.57);
        V25.ai.v30.setGoal(bot, goal.x, goal.z, 'run', 'test');
        bot.nextThink = Infinity; bot.blindUntil = 0; bot.target = null; bot.stimUntil = bot.hasteUntil = bot.slowedUntil = bot.concussedUntil = 0;
        // (facing up the map, with no look point left from its plan and a fresh route: the sidestep of the stuck recovery
        // goes to one side of the way the bot faces, by its id)
        bot.look = null; bot.yaw = bot.aimYaw = Math.PI; bot.speed = 0; bot.stuckT = bot.stuckStage = 0;
        bot.path.navLen = 0; bot.path.navReplanAt = 0;
        const tel = () => V25.ai.dev.telemetry().tel, before = [tel().stuck, tel().recover];
        const mid = (box.minZ + box.maxZ) / 2;
        let secs = -1, through = 0, against = 0, was = V25.ai.v30.posOf(bot).clone();
        for (let i = 0; i < 130 && secs < 0; i++) {
            V25.ai.dev.fast(100);
            const p = V25.ai.v30.posOf(bot);
            if ((was.z - mid) * (p.z - mid) < 0 && p.x > box.minX && p.x < box.maxX) through++;
            if (bot.stuckT > 0.3 && Math.hypot(p.x - spot.x, p.z - spot.z) < 3.5) against++;
            was = p.clone();
            if (Math.hypot(p.x - goal.x, p.z - goal.z) < 1.45) secs = i / 10;
        }
        const out = { secs, through, against, standing: orb.inUse, size: [+(box.maxX - box.minX).toFixed(2), +(box.maxZ - box.minZ).toFixed(2)],
            at: [+was.x.toFixed(2), +was.z.toFixed(2)], stuck: tel().stuck - before[0], recover: tel().recover - before[1] };
        tacticalDirector.setGameMode('wave');
        return out;
    });
    assert.deepEqual(r.size, [4.8, 1.15], 'your Orb stands across the way, long side along x');
    assert.ok(r.secs >= 0, `the bot gets to its spot within 13 s (${JSON.stringify(r)})`);
    assert.ok(r.standing && r.against > 0, `it marked time by the Orb, which still stands (${JSON.stringify(r)})`);
    assert.equal(r.through, 0, `round the Orb, not through it (${JSON.stringify(r)})`);
    assert.deepEqual([r.stuck, r.recover], [0, 0], `without sticking (${JSON.stringify(r)})`);
    assert.deepEqual(errors, []);
});

// The steering rule keeps off the spots your walls would push a bot from (agentSystem.wallPushesBot), which has its own
// copy of each wall's shape. Held against the code that does the pushing, each wall cast for real
test('what the steering treats as one of your walls is where that wall pushes a bot', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    const r = await evaluate(() => {
        game.userSettings.v30AiMind = 'off';
        V25.ai.dev.setSeed(5);
        tacticalDirector.setGameMode('wave');
        rebuildMapPreset('ascent');
        tacticalDirector.setGameMode('match');
        matchMode.round = 0;
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        V25.ai.dev.fast(50);
        const cc = characterController, sys = agentSystem, out = {};
        const red = V25.ai._actors().find((a) => a.team === 'red'), e = red.ref, pos = e.mesh.position;
        for (const x of enemyObjects) if (x !== e) x.isActive = false;   // one hostile, the one moved about
        const alive = () => { e.isActive = true; e.hit = false; e.health = e.maxHealth; };
        const aim = () => { cc.position.set(36, cc.standHeight, 25); cc.prevSimPosition.copy(cc.position); cc.supportY = 0; camera.position.copy(cc.position); camera.rotation.set(-0.2, 0, 0, 'YXZ'); camera.updateMatrixWorld(); };
        // every spot of a grid round (cx, cz) that push() moves a bot from, against what the steering is told
        const hold = (name, cx, cz, reach, push) => {
            const t = { pushed: 0, spots: 0, wrong: [], mates: 0 };
            for (let x = cx - reach; x <= cx + reach; x += 0.37) for (let z = cz - reach; z <= cz + reach; z += 0.37) {
                alive(); pos.set(x, 0, z);
                const told = sys.wallPushesBot(x, 0, z, e), mate = sys.wallPushesBot(x, 0, z, null);
                const moved = push();
                if (moved === null) continue;   // (the map itself pushes from this spot: nothing to tell apart)
                t.spots++; if (moved) t.pushed++; if (mate) t.mates++;
                if (told !== moved && t.wrong.length < 5) t.wrong.push([+x.toFixed(2), +z.toFixed(2), told, moved]);
            }
            out[name] = t;
        };
        const stepped = () => { const x = pos.x, z = pos.z; sys.stepSimulation(1 / 60, performance.now()); return Math.hypot(pos.x - x, pos.z - z) > 1e-6; };
        const bumped = () => { const q = pos.clone(); resolveEnemyMapCollision(q, 0.6, false, true); return Math.hypot(q.x - pos.x, q.z - pos.z) > 1e-6; };
        aim(); camera.rotation.set(0, 0, 0, 'YXZ'); camera.updateMatrixWorld();
        sys.castSageBarrierOrb(gameNow());
        const orb = sys.iceWalls.find((w) => w.inUse), ox = orb.group.position.x, oz = orb.group.position.z;
        cc.position.set(-30, cc.standHeight, -30); cc.prevSimPosition.copy(cc.position);
        // (the Orb pushes by the collision the map's boxes push by: asked without it first)
        hold('orb', ox, oz, 4, () => {
            collisionIndex.remove(orb.collider);
            const map = bumped();
            collisionIndex.insert(orb.collider);
            return map ? null : bumped();
        });
        sys.deactivateIceWall(orb);
        aim();
        sys.castVyseShear(gameNow());
        const vs = sys.vyseShears.find((w) => w.inUse);
        alive(); pos.set(vs.position.x, 0, vs.position.z); sys.stepSimulation(1 / 60, performance.now());   // a hostile springs it
        cc.position.set(-30, cc.standHeight, -30); cc.prevSimPosition.copy(cc.position);
        out.sprung = vs.popped;
        hold('shear', vs.position.x, vs.position.z, 6, stepped);
        vs.inUse = false;
        aim();
        sys.castDeadlockBarrierMesh(gameNow());
        const db = sys.deadlockBarriers.find((w) => w.inUse);
        db.nextTickAt = Infinity;   // (no shocks: the hostile is to stay alive)
        cc.position.set(-30, cc.standHeight, -30); cc.prevSimPosition.copy(cc.position);
        hold('mesh', db.position.x, db.position.z, 7, stepped);
        db.inUse = false;
        aim();
        sys.spawnIsoKillContract(gameNow());
        const kc = sys.isoKillContract;
        cc.position.set(-30, cc.standHeight, -30); cc.prevSimPosition.copy(cc.position);
        out.target = kc.active && kc.targetEnemy === e;
        hold('contract', kc.position.x, kc.position.z, 11, stepped);
        kc.active = false; kc.group.visible = false;
        out.after = sys.wallPushesBot(kc.position.x + 10, 0, kc.position.z, e);
        tacticalDirector.setGameMode('wave');
        return out;
    });
    assert.ok(r.sprung && r.target && !r.after, JSON.stringify([r.sprung, r.target, r.after]));
    for (const name of ['orb', 'shear', 'mesh', 'contract']) {
        const t = r[name];
        assert.ok(t.pushed > 20 && t.pushed < t.spots, `${name} pushes from some spots (${t.pushed} of ${t.spots})`);
        assert.deepEqual(t.wrong, [], `${name}: [x, z, told, pushed]`);
    }
    assert.ok(r.orb.mates === r.orb.pushed && !r.shear.mates && !r.mesh.mates && !r.contract.mates, 'your Orb stops your teammates too; your traps only hostiles');
    assert.deepEqual(errors, []);
});

// A squad bot's walk is stopped by a teammate that holds still, when that is all there is room for: on Icebox's B site a
// Sage wall cast across the spike leaves a strip beside the container stack, and the defuser filled it (positions from a
// measured round). Head-on, the sidestep only came back to the same spot, and the walk waited for the stuck recovery
test('a squad bot gets past a teammate holding still between an ability wall and a stack', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    const r = await evaluate(() => {
        let holder = null, bot = null, wall = null;
        const at = { x: 7.78, z: 39.35 }, goal = { x: 7.05, z: 35.22 };
        V30.on('simStep', () => {
            if (game.health > 0) { game.health = 100; game.shield = 50; }
            const w = V25.ai.v30.state().aiWalls;   // the test's wall alone
            for (let i = w.length - 1; i >= 0; i--) if (w[i] !== wall) w.splice(i, 1);
        });
        game.userSettings.v30AiMind = 'off';
        V25.ai.dev.setSeed(5);
        tacticalDirector.setGameMode('wave');
        rebuildMapPreset('icebox');
        tacticalDirector.setGameMode('match');
        matchMode.round = matchMode.cfg.halfRounds;   // the opposing squad attacks
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        V25.ai.dev.fast(50);
        const far = mapLayout().spawns.defend, cc = characterController;
        cc.position.set(far.x, cc.standHeight, far.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        const v30 = V25.ai.v30, S = v30.state();
        const blue = V25.ai._actors().filter((a) => a.team === 'blue' && a.kind !== 'player');
        const red = V25.ai._actors().filter((a) => a.team === 'red' && a !== S.spike.carrier).sort((x, y) => x.id - y.id);
        // (of two that meet, the later one is the one pushed back)
        holder = red[0];
        bot = red[red.length - 1];
        for (const a of V25.ai._actors()) if (a.team === 'red' && a !== holder && a !== bot) V25.ai.dev.hit(blue[0].id, a.id, 1e6);
        for (const a of blue) V25.ai.dev.hit(holder.id, a.id, 1e6);
        V25.ai.dev.fast(50);
        wall = { team: 'red', x1: 4.25, z1: 40.53, x2: 10.75, z2: 40.47, blocksMove: true, blocksSight: false, mesh: null, until: performance.now() + 60000 };
        S.aiWalls.push(wall);
        V25.ai.dev.place(holder.id, at.x, at.z);
        V25.ai.dev.place(bot.id, 8.77, 39.34);
        V25.ai.v30.setGoal(holder, at.x, at.z, 'hold', 'test');
        V25.ai.v30.setGoal(bot, goal.x, goal.z, 'run', 'test');
        // (neither thinks again: one stands, the other walks, and nothing else is under test)
        for (const a of [holder, bot]) { a.nextThink = Infinity; a.blindUntil = 0; a.target = null; }
        // already marking time against it, its sidestep spent (in that round the sidestep led straight back here)
        bot.stuckT = 0.8; bot.stuckStage = 1;
        const tel = () => V25.ai.dev.telemetry().tel, before = [tel().stuck, tel().recover];
        let secs = -1;
        for (let i = 0; i < 80 && secs < 0; i++) {
            V25.ai.dev.fast(100);
            const p = v30.posOf(bot);
            if (Math.hypot(p.x - goal.x, p.z - goal.z) < 1.45) secs = i / 10;
        }
        const h = v30.posOf(holder), p = v30.posOf(bot);
        const out = { secs, at: [+p.x.toFixed(2), +p.z.toFixed(2)], held: [+h.x.toFixed(2), +h.z.toFixed(2)], stuck: tel().stuck - before[0], recover: tel().recover - before[1] };
        tacticalDirector.setGameMode('wave');
        return out;
    });
    assert.ok(r.secs >= 0, `the bot gets to its spot within 8 s (${JSON.stringify(r)})`);
    assert.deepEqual([r.stuck, r.recover], [0, 0], `without sticking (${JSON.stringify(r)})`);
    assert.deepEqual(errors, []);
});

// A wall's line can also leave no way between itself and a crate, and the walk grid, knowing nothing of it, sent the bot
// back the same way until the stuck recovery moved it. The commonest case measured on Ascent: a defuser between B site's
// tall crate and a wall its own squad cast across the spike (wall and first position as in a measured round). A wall
// that leaves only the far side of the map as the way round is a choke, and the bot does not set off round it: not when
// it is first met, nor when the goal or the walls change, or the bot is moved, while it is already going round another
test('a squad bot caught between an ability wall and a crate goes round the wall, and never the long way', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    const r = await evaluate(() => {
        let walls = [];
        V30.on('simStep', () => {
            if (game.health > 0) { game.health = 100; game.shield = 50; }
            const w = V25.ai.v30.state().aiWalls;   // the test's walls alone
            for (let i = w.length - 1; i >= 0; i--) if (!walls.includes(w[i])) w.splice(i, 1);
        });
        game.userSettings.v30AiMind = 'off';
        const cast = (line) => {
            const w = { team: 'blue', x1: line[0], z1: line[1], x2: line[2], z2: line[3], blocksMove: true, blocksSight: false, mesh: null, until: performance.now() + 60000 };
            walls.push(w);
            V25.ai.v30.state().aiWalls.push(w);
        };
        // then: what happens 0.3 s after the bot has started to go round (stop: leave the walk there)
        const walk = ([from, goal, lines, then = {}]) => {
            walls = [];
            V25.ai.dev.setSeed(5);
            tacticalDirector.setGameMode('wave');
            rebuildMapPreset('ascent');
            tacticalDirector.setGameMode('match');
            matchMode.round = matchMode.cfg.halfRounds;   // the opposing squad attacks
            matchMode.startRound(performance.now());
            matchMode.phaseEndsAt = performance.now();
            V25.ai.dev.fast(50);
            const far = mapLayout().spawns.defend, cc = characterController;
            cc.position.set(far.x, cc.standHeight, far.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
            const v30 = V25.ai.v30, S = v30.state();
            const blue = V25.ai._actors().filter((a) => a.team === 'blue' && a.kind !== 'player');
            const bot = V25.ai._actors().find((a) => a.team === 'red' && a !== S.spike.carrier);
            for (const a of V25.ai._actors()) if (a.team === 'red' && a !== bot) V25.ai.dev.hit(blue[0].id, a.id, 1e6);
            for (const a of blue) V25.ai.dev.hit(bot.id, a.id, 1e6);
            V25.ai.dev.fast(50);
            for (const line of lines) cast(line);
            V25.ai.dev.place(bot.id, from[0], from[1]);
            v30.setGoal(bot, goal[0], goal[1], 'run', 'test');
            // (it does not think again, and starts with the stuck recovery's first sidestep marked as taken: the walk alone
            // is under test)
            bot.nextThink = Infinity; bot.blindUntil = 0; bot.target = null; bot.stuckT = 0; bot.stuckStage = 1;
            const tel = () => V25.ai.dev.telemetry().tel, before = [tel().stuck, tel().recover];
            navGrid.ensure();
            const grid = Array.from(navGrid.blocked);
            let origin = from, to = goal, secs = -1, strayed = 0, round = 0, after = -1;
            for (let i = 0; i < 80 && secs < 0; i++) {
                V25.ai.dev.fast(100);
                if (bot.v30RoundUntil > performance.now()) round++;
                if (then.stop && round) break;
                if (after < 0 && round >= 3) {
                    after = 0;
                    if (then.goal) { to = then.goal; v30.setGoal(bot, to[0], to[1], 'run', 'test'); }
                    if (then.wall) cast(then.wall);
                    if (then.move) { origin = then.move; strayed = 0; V25.ai.dev.place(bot.id, origin[0], origin[1]); }
                }
                const p = v30.posOf(bot);
                strayed = Math.max(strayed, Math.hypot(p.x - origin[0], p.z - origin[1]));
                if (Math.hypot(p.x - to[0], p.z - to[1]) < 1.45) secs = i / 10;   // (near enough to defuse)
            }
            const p = v30.posOf(bot);
            return { secs, at: [+p.x.toFixed(2), +p.z.toFixed(2)], strayed: +strayed.toFixed(1), round, stuck: tel().stuck - before[0], recover: tel().recover - before[1],
                cellsLeftShut: navGrid.blocked.reduce((n, v, c) => n + (v !== grid[c] ? 1 : 0), 0) };
        };
        const crate = [1.27, 29.33, 2.73, 35.67], link = [-3.5, 25.8, 4, 25.8];
        const out = {
            atTheCrate: walk([[2.6, 29.9], [2, 32.5], [crate]]),
            behindTheCrate: walk([[4, 29.7], [2, 32.5], [crate]])
        };
        const long = {
            sealed: walk([[-3.4, 34.88], [-0.82, 32.14], [[3.11, 31.18, -2.76, 33.97]]]),
            newGoal: walk([[2.6, 29.9], [2, 32.5], [crate, link], { goal: [0, 16] }]),
            newWall: walk([[2.6, 29.9], [2, 32.5], [crate], { wall: [-3, 27.6, 6, 27.6] }]),
            movedAcross: walk([[2.6, 29.9], [2, 32.5], [crate, link], { move: [0, 23.5] }])
        };
        // a round that starts while the bot is going round clears that
        walk([[2.6, 29.9], [2, 32.5], [crate], { stop: true }]);
        const bot = V25.ai._actors().find((a) => a.team === 'red' && a.v30RoundUntil > performance.now());
        let reset = null;
        if (bot) {
            matchMode.round++;
            matchMode.startRound(performance.now());
            reset = [bot.v30RoundUntil, bot.v30TryAt, bot.v30Round || null];
        }
        tacticalDirector.setGameMode('wave');
        return { out, long, reset };
    });
    for (const [name, c] of Object.entries(r.out)) {
        assert.ok(c.secs >= 0, `${name}: the bot gets to its spot within 8 s (${JSON.stringify(c)})`);
        assert.deepEqual([c.stuck, c.recover], [0, 0], `${name}: without sticking (${JSON.stringify(c)})`);
        assert.ok(c.round > 0, `${name}: by going round (${JSON.stringify(c)})`);
        assert.equal(c.cellsLeftShut, 0, `${name}: the wall is left off everyone else's walk grid (${JSON.stringify(c)})`);
    }
    for (const [name, c] of Object.entries(r.long)) {
        assert.ok(c.strayed < 10, `${name}: with only the long way round, the bot does not set off across the map (${JSON.stringify(c)})`);
        if (name !== 'sealed') assert.ok(c.round >= 3, `${name}: it was going round when that changed (${JSON.stringify(c)})`);
    }
    assert.deepEqual(r.reset, [0, 0, null], 'a new round starts with no way round in hand');
    assert.deepEqual(errors, []);
});

// A squad's own wall could shut the way altogether: on Ascent B the end of a Sage wall at the stairs leaves no way past the
// tall crate, and the walk grid has no other to the spot south of it, so squadmates pressed against the crate until the
// stuck recovery moved them. The Sage holds that wall back; one that leaves the way open she throws as before
test('a squad Sage does not throw her wall where it would shut her own squad off', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    const r = await evaluate(() => {
        const set = V25.ai.setExternalRoster;   // a Sage in your squad
        V25.ai.setExternalRoster = (roster) => {
            if (roster) {
                for (const m of roster.blue) if (m.agentId === 'sage') m.agentId = 'cypher';
                roster.blue[0] = Object.assign({}, roster.blue[0], { agentId: 'sage' });
            }
            return set(roster);
        };
        game.userSettings.v30AiMind = 'off';
        V30.on('simStep', () => { if (game.health > 0) { game.health = 100; game.shield = 50; } });
        const run = (claimFirst) => {
            V25.ai.dev.setSeed(5);
            tacticalDirector.setGameMode('wave');
            rebuildMapPreset('ascent');
            tacticalDirector.setGameMode('match');
            matchMode.round = 0;   // your squad attacks
            matchMode.startRound(performance.now());
            matchMode.phaseEndsAt = performance.now();
            V25.ai.dev.fast(50);
            const v30 = V25.ai.v30, S = v30.state(), B = S.team.blue, actors = V25.ai._actors();
            const sage = actors.find((a) => a.team === 'blue' && a.agentId === 'sage');
            const far = mapLayout().spawns.defend;
            for (const a of actors) {
                if (a === sage || a.kind === 'player') continue;
                a.nextThink = Infinity; a.blindUntil = performance.now() + 60000; a.goal = null;
                V25.ai.dev.place(a.id, a.team === 'red' ? far.x : -10 - 2 * (a.id % 5), a.team === 'red' ? far.z : 27);
            }
            // where an attack's two site smokes and walls go: either side of the line in, past the site
            const s = v30.sitePos('B'), sp = v30.spawnOf('blue'), away = Math.atan2(s.x - sp.x, s.z - sp.z);
            const spot = [-0.55, 0.55].map((off) => ({ x: s.x + Math.sin(away + off) * 7.5, z: s.z + Math.cos(away + off) * 7.5 }));
            B.claims.length = 0;   // (in some rosters a teammate has smoked one of the spots as the round opened)
            B.requests.length = 0;
            if (claimFirst) B.claims.push({ kind: 'smoke', x: spot[0].x, z: spot[0].z, until: performance.now() + 60000, by: 0 });
            sage.kit.c.charges = 1; sage.kit.c.readyAt = 0;
            const mine = () => S.aiWalls.filter((w) => w.srcId === sage.id && w.blocksMove);
            let thinks = 0;
            for (; thinks < 80 && !mine().length; thinks++) {
                B.plan.site = 'B'; B.plan.alt = 'A'; B.phase = 'execute'; B.phaseAt = performance.now();
                V25.ai.dev.place(sage.id, 3, 25.5);
                sage.nextThink = 0;
                V25.ai.dev.fast(100);
            }
            const w = mine()[0];
            return { thinks, charges: sage.kit.c.charges, at: w ? [+w.cx.toFixed(1), +w.cz.toFixed(1)] : null, spot: spot.map((p) => [+p.x.toFixed(1), +p.z.toFixed(1)]) };
        };
        const out = { open: run(false), shuts: run(true) };
        tacticalDirector.setGameMode('wave');
        return out;
    });
    assert.deepEqual(r.open.at, r.open.spot[0], `a wall that leaves the way open is thrown (${JSON.stringify(r.open)})`);
    assert.deepEqual([r.shuts.at, r.shuts.charges], [null, 1], `one that would shut the squad off is kept (${JSON.stringify(r.shuts)})`);
    assert.deepEqual(errors, []);
});

// The nearest teammate to a dropped spike is sent for it. "Nearest" was asked again at every think, as the crow flies: the
// one going round a wall got further off for a while, the other one (on its own errand on the far side) became the nearest,
// and the two swapped the job until the round ran out
test('a dropped spike goes to a nearer bot once: the two do not pass it to and fro', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    const r = await evaluate(() => {
        let pair = [];
        // What the plan asks of the one that is not fetching: stand just across the wall from the spike
        V30.on('v25.planGoal', ({ a }) => {
            if (!pair.includes(a)) return false;
            V25.ai.v30.setGoal(a, 8, -4, 'run', 'test');
            return true;
        });
        V30.on('simStep', () => {
            if (game.health > 0) { game.health = 100; game.shield = 50; }
        });
        game.userSettings.v30AiMind = 'off';
        V25.ai.dev.setSeed(5);
        tacticalDirector.setGameMode('wave');
        rebuildMapPreset('haven');   // a 24 m wall (z -3 to 1) between the Lamp Window lane and the Shrine Doors lane
        tacticalDirector.setGameMode('match');
        matchMode.round = matchMode.cfg.halfRounds;   // the opposing squad attacks
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        V25.ai.dev.fast(50);
        const far = mapLayout().spawns.defend, cc = characterController;
        cc.position.set(far.x, cc.standHeight, far.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        const v30 = V25.ai.v30, spike = () => v30.state().spike;
        const actors = V25.ai._actors(), blue = actors.filter((a) => a.team === 'blue' && a.kind !== 'player');
        const carrier = spike().carrier, others = actors.filter((a) => a.team === 'red' && a !== carrier);
        pair = others.slice(0, 2);
        // The two that will be left take their places, and then the carrier goes down on the other side of the wall, with
        // the rest, and both are due a think at the next step, the first of them first. So the job is given from these
        // places, to the nearer one. (By chance otherwise: from the spawns, or to the second once its errand, under way
        // before the first had thought, had brought it nearer)
        V25.ai.dev.place(pair[0].id, 8, -5);
        V25.ai.dev.place(pair[1].id, 10.5, -5);
        V25.ai.dev.place(carrier.id, 8, 2.75);
        V25.ai.dev.hit(blue[0].id, carrier.id, 1e6);
        for (const a of others.slice(2)) V25.ai.dev.hit(blue[0].id, a.id, 1e6);
        for (const a of blue) V25.ai.dev.hit(pair[0].id, a.id, 1e6);
        for (const a of pair) { a.goal = null; a.trade = null; a.blindUntil = 0; a.nextThink = 0; }
        V25.ai.dev.fast(50);
        const dropped = spike().drop ? { x: +spike().drop.x.toFixed(2), z: +spike().drop.z.toFixed(2) } : null;
        let secs = -1, swaps = 0, was = null, first = -1;
        for (let i = 0; i < 300 && secs < 0; i++) {
            V25.ai.dev.fast(100);
            const on = pair.find((a) => a.task === 'pickup');
            if (on && !was) first = pair.indexOf(on);
            if (on && was && on !== was) swaps++;
            was = on || was;
            if (spike().carrier) secs = i / 10;
        }
        const out = { dropped, up: pair.filter((a) => v30.isAlive(a)).length, secs, first, swaps, by: pair.indexOf(spike().carrier), at: pair.map((a) => { const p = v30.posOf(a); return [+p.x.toFixed(1), +p.z.toFixed(1), a.task]; }) };
        tacticalDirector.setGameMode('wave');
        return out;
    });
    assert.ok(r.dropped && Math.hypot(r.dropped.x - 8, r.dropped.z - 2.75) < 1.5, `the spike lies where the carrier fell (${JSON.stringify(r.dropped)})`);
    assert.equal(r.up, 2, 'both fetchers are still up');
    assert.ok(r.secs >= 0, `one of them has it within 30 s (${JSON.stringify(r)})`);
    assert.equal(r.first, 0, 'the nearer of the two is sent first');
    assert.equal(r.swaps, 1, 'the nearer one takes the job over, and the first does not take it back');
    assert.equal(r.by, 1, 'the one that took it over fetches it');
    assert.deepEqual(errors, []);
});

// The same wedge for the one going for a dropped spike: a teammate standing just off Haven's long wall, the fetcher between
// the two, pushed out by the one and back by the other. Nobody fetched it. Two placements. The first was taken from a run of
// the test above: the fetcher marks time there, so the shoulder past a still teammate (further up) frees it too. The second
// jostles it fast enough to pass for walking: its stuck clock never gets going, and only the fetcher's own escape (three
// seconds without getting a metre further) gets it out
test('the one going for a dropped spike gets past a teammate that has it wedged against a wall', { timeout: 300000 }, async () => {
    // A live round, the carrier downed across the wall: of the two left, the mate holds its place and the other starts
    // between it and the wall
    const wedge = async (mate, from) => {
        const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
        const r = await evaluate(({ at, from }) => {
            let pair = [], stuckT = 0;
            V30.on('v25.planGoal', ({ a }) => {
                if (!pair.includes(a)) return false;
                V25.ai.v30.setGoal(a, at.x, at.z, 'run', 'test');
                return true;
            });
            V30.on('simStep', () => {
                if (game.health > 0) { game.health = 100; game.shield = 50; }
                if (pair.length) stuckT = Math.max(stuckT, pair[1].stuckT);
            });
            game.userSettings.v30AiMind = 'off';
            V25.ai.dev.setSeed(5);
            tacticalDirector.setGameMode('wave');
            rebuildMapPreset('haven');
            tacticalDirector.setGameMode('match');
            matchMode.round = matchMode.cfg.halfRounds;   // the opposing squad attacks
            matchMode.startRound(performance.now());
            matchMode.phaseEndsAt = performance.now();
            V25.ai.dev.fast(50);
            const far = mapLayout().spawns.defend, cc = characterController;
            cc.position.set(far.x, cc.standHeight, far.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
            const v30 = V25.ai.v30, spike = () => v30.state().spike;
            // (no abilities: which agents are dealt differs from boot to boot, and one that dashes can leave the placement
            // before the wedge forms)
            v30.state().noUtil = true;
            const actors = V25.ai._actors(), blue = actors.filter((a) => a.team === 'blue' && a.kind !== 'player');
            const red = actors.filter((a) => a.team === 'red').sort((x, y) => x.id - y.id);
            // (who carries is picked anew each match, and whether a pair wedges depends on who is in it: the last one
            // carries here, so the two are always the same. The one pushed out of a crowd is the later of them: that one is
            // nearer the spike, and is sent)
            const carrier = red[red.length - 1];
            spike().carrier = carrier; spike().drop = null;
            pair = [red[0], red[1]];
            V25.ai.dev.place(pair[0].id, at.x, at.z);
            V25.ai.dev.place(pair[1].id, from.x, from.z);
            V25.ai.dev.place(carrier.id, 8, 2.75);
            V25.ai.dev.hit(blue[0].id, carrier.id, 1e6);
            for (const a of red) if (!pair.includes(a) && a !== carrier) V25.ai.dev.hit(blue[0].id, a.id, 1e6);
            for (const a of blue) V25.ai.dev.hit(pair[0].id, a.id, 1e6);
            for (const a of pair) { a.goal = null; a.trade = null; a.blindUntil = 0; a.nextThink = 0; }
            let secs = -1, early = null;
            for (let i = 0; i < 200 && secs < 0; i++) {
                V25.ai.dev.fast(100);
                // a second on: who has the job, and how far it has got
                if (i === 9) { const p = v30.posOf(pair[1]); early = { task: pair[1].task, gone: +Math.hypot(p.x - from.x, p.z - from.z).toFixed(2) }; }
                if (spike().carrier) secs = i / 10;
            }
            const out = { secs, early, stuckT: +stuckT.toFixed(2), at: pair.map((a) => { const p = v30.posOf(a); return [+p.x.toFixed(2), +p.z.toFixed(2), a.task, v30.isAlive(a)]; }) };
            tacticalDirector.setGameMode('wave');
            return out;
        }, { at: mate, from });
        assert.deepEqual(errors, []);
        // (without this a placement that no longer wedges would pass whatever the squads did)
        assert.ok(r.early && r.early.task === 'pickup' && r.early.gone < 1, `it is wedged: a second on, the one sent has not got a metre (${JSON.stringify(r)})`);
        return r;
    };
    const seen = await wedge({ x: 7.77, z: -4.19 }, { x: 8.47, z: -3.6 });
    assert.ok(seen.secs >= 0, `the spike is picked up within 20 s (${JSON.stringify(seen.at)})`);
    const jostled = await wedge({ x: 7.4, z: -4.6 }, { x: 7.4, z: -3.6 });
    assert.ok(jostled.stuckT < 0.6, `jostled fast enough to pass for walking: the stuck clock never gets going (${jostled.stuckT} s)`);
    assert.ok(jostled.secs >= 0, `the spike is picked up within 20 s there too (${JSON.stringify(jostled.at)})`);
});

// A teammate standing by a box corner could wedge the walking carrier against it (positions taken from a measured round on
// ascent). Jostled to and fro fast enough to pass for walking, it never tripped the stuck check, and the clock ran out
// five metres short of the site
test('the carrier gets past a teammate that has it wedged against a box corner', { timeout: 300000 }, async () => {
    const { errors, evaluate } = await boot({ quality: 'low', file: 'game/valorant-fps.html' });
    const r = await evaluate(() => {
        let holder = null;
        const at = { x: -2.7, z: -34.3 };
        V30.on('v25.planGoal', ({ a }) => {
            if (a !== holder) return false;
            V25.ai.v30.setGoal(a, at.x, at.z, 'run', 'test');
            return true;
        });
        V30.on('simStep', () => {
            if (game.health > 0) { game.health = 100; game.shield = 50; }
        });
        game.userSettings.v30AiMind = 'off';
        V25.ai.dev.setSeed(5);
        tacticalDirector.setGameMode('wave');
        rebuildMapPreset('ascent');
        tacticalDirector.setGameMode('match');
        matchMode.round = matchMode.cfg.halfRounds;   // the opposing squad attacks
        matchMode.startRound(performance.now());
        matchMode.phaseEndsAt = performance.now();
        V25.ai.dev.fast(50);
        const far = mapLayout().spawns.defend, cc = characterController;
        cc.position.set(far.x, cc.standHeight, far.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
        const v30 = V25.ai.v30, S = v30.state();
        const blue = V25.ai._actors().filter((a) => a.team === 'blue' && a.kind !== 'player');
        const red = V25.ai._actors().filter((a) => a.team === 'red').sort((x, y) => x.id - y.id);
        // (the one pushed out of a crowd is the later of the two)
        holder = red[0];
        const carrier = red[red.length - 1];
        S.spike.carrier = carrier; S.spike.drop = null;
        for (const a of red) if (a !== holder && a !== carrier) V25.ai.dev.hit(blue[0].id, a.id, 1e6);
        for (const a of blue) V25.ai.dev.hit(holder.id, a.id, 1e6);
        V25.ai.dev.fast(50);
        S.team.red.plan.site = 'A'; S.team.red.phase = 'execute';
        // (the game moves the plant spot with the plan's site; with only the plan moved, a match planned for B left the
        // carrier standing on A for good)
        matchMode.plantSiteKey = 'A';
        V25.ai.dev.place(holder.id, at.x, at.z);
        V25.ai.dev.place(carrier.id, -2.1, -35.02);
        for (const a of [holder, carrier]) { a.goal = null; a.trade = null; a.blindUntil = 0; }
        let secs = -1;
        for (let i = 0; i < 200 && secs < 0; i++) {
            V25.ai.dev.fast(100);
            if (tacticalDirector.spikeState === 'planted') secs = i / 10;
        }
        const out = { secs, at: [holder, carrier].map((a) => { const p = v30.posOf(a); return [+p.x.toFixed(2), +p.z.toFixed(2), a.task, v30.isAlive(a)]; }) };
        tacticalDirector.setGameMode('wave');
        return out;
    });
    assert.ok(r.secs >= 0, `the spike is down within 20 s (${JSON.stringify(r.at)})`);
    assert.deepEqual(errors, []);
});
