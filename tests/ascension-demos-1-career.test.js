// Ascension demonstration 1 (V3.0): a career fixture by controller alone, a reload, a changed playbook and the same
// opponent again, through the real game. Shared helpers and what every demonstration shortens: ascension-demos-kit.js.
// Only here: in the first meeting the player is moved onto site A at each round start and nobody can be hurt until the
// spike is planted (with the pad), so that there is something for the opponents to remember; a buy phase is held
// open while the playbook wheel is used; and in round 1 of the rematch their dice cannot draw a stack plan (see there).
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { closeBrowser, programState } = require('./harness');
const { XBOX, PAD, report, padInit, open, reload, until, shot, tap, go, choose, k, padFocus, hq, toBuy, toLive, winLive,
    winRest, playStarted, backToHq } = require('./ascension-demos-kit');

after(closeBrowser);

// ---- The playbook wheel, by pad ----------------------------------------------------------------------------------
async function openWheel(g) {
    await g.evaluate(() => __press(15, true));
    await g.frames(4);
    await g.page.waitForTimeout(600);
    await g.frames(3);
    await g.evaluate(() => __press(15, false));
    await g.frames(2);
    assert.equal(await g.evaluate(() => V30.playbook.isOpen()), true, 'holding D-pad right opens the playbook');
}
const selected = (g) => g.evaluate(() => { const b = document.querySelector('#v30-wheel .v30-item.sel b'); return b ? b.textContent : null; });
const wheelTab = (g) => g.evaluate(() => (document.querySelector('#v30-wheel .v30-tabs span.on') || {}).textContent || null);
async function toTab(g, name) {
    for (let i = 0; i < 6 && await wheelTab(g) !== name; i++) await tap(g, 'RB');
    assert.equal(await wheelTab(g), name);
}
async function callPreset(g, site, mode) {
    await openWheel(g);
    await toTab(g, 'PLAYS');
    for (let i = 0; i < 4 && !String(await selected(g)).startsWith(site + ' '); i++) await tap(g, 'RIGHT');
    for (let i = 0; i < 8 && await selected(g) !== `${site} ${mode}`; i++) await tap(g, 'DOWN');
    assert.equal(await selected(g), `${site} ${mode}`);
    await tap(g, 'A');
    assert.equal(await g.evaluate(() => V30.playbook.isOpen()), false, 'calling a play closes the wheel');
}
// First meeting only, so that there is something to remember whatever the fight does: at the start of each round the
// player is moved onto the site, nobody can be hurt, and the spike is planted with the pad's own Use button
async function plantAt(g, site) {
    await g.evaluate((key) => {
        const set = (until) => { const S = V25.ai.v30.state(); for (const a of S.blue.concat(S.red)) a.intangibleUntil = until; };
        window.__guard = setInterval(() => set(performance.now() + 1e9), 50);
        set(performance.now() + 1e9);
        const at = tacticalDirector.spikeSites[key].pos;
        characterController.position.set(at.x, characterController.standHeight, at.z);
        window.__open = () => { clearInterval(window.__guard); set(0); };
        // The round clock is held: the plant is 2.5 s of game time and a frame adds at most 0.1 s of it, so at a few
        // seconds a frame the 100 s round ran out first
        matchMode.phaseEndsAt = performance.now() + 600000;
        __press(13, true);
    }, site);
    // Read by the check that sees it: the spike detonates 45 s of wall clock after the plant, and on a slow runner the
    // frames that follow can take that long
    const seen = await g.page.waitForFunction(() => {
        const planted = tacticalDirector.spikeState === 'planted';
        return planted || matchMode.phase !== 'live' ? { planted: planted ? tacticalDirector.activeSpikeSiteKey : null, phase: matchMode.phase } : false;
    }, null, { timeout: 900000, polling: 'raf' });
    const result = await seen.jsonValue();
    await g.frames(4);
    await g.evaluate(() => { __press(13, false); window.__open(); });
    return result;
}
// ---- One round won with the pad's own trigger ---------------------------------------------------------------------
// The player buys a rifle with the pad, and in the live round the defenders are shot down one at a time with the right
// trigger. What the test arranges: each defender in turn is put a few metres away on an open line (the squad AI's dev
// placement hook) and the player is turned to face its chest; defenders are blinded so they do not shoot back;
// teammates are held out of the fight (intangible, so they neither fire nor are hit) and the squad AI's abilities are
// off (its noUtil rule: the botAbilityAI setting does not reach it, and an ability can kill a defender, or put a
// teammate's own shorter intangibility over the test's), so an elimination can only be the pad's. All of it is set in
// the buy phase, before anyone can act; and the round clock is held. Nothing calls winLive or endRound: the game ends
// the round itself.
async function winByPadFire(g) {
    assert.equal(await toBuy(g), 'buy');
    const before = await g.evaluate(() => {
        matchMode.phaseEndsAt = performance.now() + 600000;
        const S = V25.ai.v30.state();
        window.__noUtil = S.noUtil;
        S.noUtil = true;
        for (const a of S.blue) if (a.kind !== 'player') a.intangibleUntil = performance.now() + 1e9;
        // Every defender from the start, not only the one being shot: none may shoot the player down while waiting
        for (const a of S.red) agentSystem.applyEnemyBlind(a.ref, gameNow(), 600000);
        return { creds: game.creds, us: matchMode.us, kills: matchMode.stats.kills };
    });
    assert.ok(before.creds >= 2900, `a won pistol round pays for a rifle (${before.creds})`);
    // Hold Y for the buy menu, buy the Vandal, close it with B
    await g.evaluate((y) => window.__press(y, true), PAD.Y);
    await g.frames(2);
    await g.page.waitForTimeout(600);
    await g.frames(3);
    await g.evaluate((y) => window.__press(y, false), PAD.Y);
    await g.frames(2);
    assert.equal(await g.evaluate(() => game.buyMenuOpen), true, 'holding Y opens the buy menu');
    await choose(g, '.buy-card[data-buy="gun:vandal"]');
    await g.frames(2);
    await tap(g, 'B');
    assert.deepEqual(await g.evaluate(() => [game.buyMenuOpen, game.weapons[game.activeWeapon].gunId]), [false, 'vandal']);
    assert.ok(await g.evaluate((c) => game.creds < c, before.creds), 'the rifle was paid for');
    await toLive(g);
    // Where a defender can be stood: open lines from the player's eye, nearest of the chosen distances first
    const spots = await g.evaluate(() => {
        matchMode.phaseEndsAt = performance.now() + 600000;
        window.__padRound = { kills: [], others: [], end: null, shots: 0 };
        window.__padOff = [
            V30.on('kill', ({ killer, victim, weapon }) => {
                if (killer && killer.kind === 'player') window.__padRound.kills.push({ id: victim && victim.id, weapon });
                else window.__padRound.others.push({ id: victim && victim.id, by: killer ? killer.kind + ' ' + killer.agentId : null, weapon });   // for the message
            }),
            V30.on('roundEnd', ({ won, reason }) => { window.__padRound.end = { won, reason }; })
        ];
        const eye = camera.position, at = new THREE.Vector3(), out = [];
        for (const d of [6, 8, 4]) {
            for (let i = 0; i < 24 && out.length < 12; i++) {
                const a = i * Math.PI / 12, x = eye.x + Math.sin(a) * d, z = eye.z + Math.cos(a) * d;
                if ([1.6, 1.2, 0.6].every((h) => agentSystem.hasWallLineOfSight(eye, at.set(x, h, z), eye.distanceTo(at)))) out.push([x, z]);
            }
        }
        return out;
    });
    assert.ok(spots.length, 'there is an open line from where the player stands');
    let spot = 0, pulls = 0;
    for (; pulls < 80; pulls++) {
        if (await g.evaluate(() => matchMode.phase !== 'live')) break;
        if (await g.evaluate(() => game.weapons[game.activeWeapon].ammo < 8 && !game.reloading)) await tap(g, 'X');
        await until(g, () => !game.reloading);
        const aimed = await g.evaluate(([x, z]) => {
            const a = V25.ai.v30.state().red.find((r) => r.ref.isActive && !r.ref.hit);
            if (!a) return null;
            V25.ai.dev.place(a.id, x, z);
            agentSystem.applyEnemyBlind(a.ref, gameNow(), 600000);
            camera.lookAt(x, a.ref.mesh.position.y + 1.2, z);
            camera.rotation.reorder('YXZ');
            camera.updateMatrixWorld();
            const was = { id: a.id, hp: a.ref.health + a.ref.armor, ammo: game.weapons[game.activeWeapon].ammo };
            window.__press(7, true);
            return was;
        }, spots[spot]);
        if (!aimed) { await g.frames(2); continue; }
        await g.frames(2);
        await g.evaluate(() => window.__press(7, false));
        await g.frames(1);
        const after = await g.evaluate(([id, ammo]) => {
            const a = V25.ai.v30.state().red.find((r) => r.id === id);
            window.__padRound.shots += Math.max(0, ammo - game.weapons[game.activeWeapon].ammo);
            return { hp: a.ref.hit ? 0 : a.ref.health + a.ref.armor };
        }, [aimed.id, aimed.ammo]);
        // Nothing hit from there (a prop in the way): the next open line
        if (after.hp >= aimed.hp) spot = (spot + 1) % spots.length;
    }
    await until(g, () => matchMode.phase !== 'live');
    const round = await g.evaluate(() => {
        for (const off of window.__padOff) off();
        V25.ai.v30.state().noUtil = window.__noUtil;
        return Object.assign({ us: matchMode.us, stats: matchMode.stats.kills, defenders: V25.ai.v30.state().red.length, mouseDown: game.mouseDown }, window.__padRound);
    });
    const info = JSON.stringify(Object.assign({ pulls, spots: spots.length }, round));
    assert.equal(round.kills.length, round.defenders, 'every defender fell to the player: ' + info);
    assert.equal(new Set(round.kills.map((x) => x.id)).size, round.defenders, info);
    assert.ok(round.kills.every((x) => /Vandal/.test(x.weapon)), info);
    assert.deepEqual([round.end && round.end.won, round.us, round.stats - before.kills, round.mouseDown], [true, before.us + 1, round.defenders, false], info);
    return { defenders: round.defenders, shots: round.shots, reason: round.end.reason };
}
const meeting = (g) => g.evaluate(() => {
    const S = V25.ai.v30.state();
    return { redMemory: V30.aimind.memory('red'), redHomes: S.red.map((a) => a.home), blueSide: matchMode.side,
        brief: (document.getElementById('v30-cr-brief') || {}).textContent || '',
        against: V26.competitive.state().currentMatch.mm.redPlayers.map((p) => p.vsHuman.against) };
});

test('Demonstration 1: a career fixture by controller alone, reload, a changed playbook and the same opponent again', { timeout: 3600000 }, async () => {
    const g = await open({ menu: true, viewport: { width: 960, height: 540 }, initScript: padInit, initArg: XBOX });
    const { evaluate, frames, errors, page } = g;

    // Start menu to a new career, a trial offer and the headquarters
    await choose(g, '[data-act="hq"]');
    assert.equal(await padFocus(g), 'new:1');
    await tap(g, 'A');
    const callsign = await evaluate(() => document.querySelectorAll('[data-a="name"]')[1].dataset.v);
    await choose(g, k(`name:${callsign}`));
    await choose(g, k('role:SENTINEL'));
    await choose(g, k('start:'));
    assert.equal((await hq(g)).page, 'contract');
    const trial = await evaluate((id) => V30.career.offers().find((o) => `accept:${o.id}` === id), await padFocus(g));
    assert.ok(trial, 'the focus starts on an offer');
    await tap(g, 'A');
    assert.equal(await padFocus(g), 'play:');
    const first = await evaluate(() => V30.career.nextFixture());
    const rival = first.opponent;
    const before = await evaluate((id) => ({ rival: V30.career.rivalMemory(id), mind: (V30.career.data('aimind') || { opp: {} }).opp[id] || null, trust: V30.career.summary().coachTrust }), rival.id);
    assert.deepEqual([before.rival, before.mind], [null, null], 'nothing is remembered before the first meeting');

    // Fixture 1: A RUSH called from the wheel every round
    await tap(g, 'A');
    await playStarted(g);
    await toBuy(g);
    const meet1 = await meeting(g);
    assert.equal(meet1.blueSide, 'attack');
    assert.deepEqual(meet1.redMemory.hits, {}, 'the opponents start with no memory of you');
    const plants = [];
    for (let round = 1; round <= 4; round++) {
        await toBuy(g);
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 240000; });
        await callPreset(g, 'A', 'RUSH');
        assert.equal(await evaluate(() => V30.playbook.current().id), 'rush:A');
        await toLive(g);
        plants.push(await plantAt(g, 'A'));
        if (round === 1) await shot(g, '1-first-meeting');
        if (await evaluate(() => matchMode.phase === 'live')) await winLive(g);
    }
    await winRest(g);
    let v = await backToHq(g);
    const res1 = await evaluate(() => V30.career.lastResult());
    assert.equal(res1.fixtureId, first.id);
    const learned = await evaluate((id) => ({ rival: V30.career.rivalMemory(id), mind: V30.career.data('aimind').opp[id] }), rival.id);
    report(1, { firstMeeting: { result: `${res1.us}-${res1.them}`, plants, remembered: learned.mind } });
    assert.deepEqual(plants.map((p) => p.planted), ['A', 'A', 'A', 'A'], 'planted at A in every round, by the pad');
    assert.equal(learned.rival.met, 1);
    assert.ok(learned.mind.hits.A >= 2, 'their squad remembers your A hits: ' + JSON.stringify(learned.mind));
    assert.ok(v.text.includes('SINCE LAST MATCH') && v.text.includes(`${rival.name} ${res1.us}-${res1.them}`), v.text.slice(0, 500));

    // Reload and continue from the start menu: the result is still there
    await reload(g);
    assert.equal(await evaluate(() => mainMenu.open && mainMenu.kind), 'start');
    await choose(g, '[data-act="hq"]');
    assert.equal((await hq(g)).page, 'home');
    assert.deepEqual(await evaluate(() => V30.career.lastResult()), res1);
    assert.deepEqual(await evaluate((id) => V30.career.data('aimind').opp[id], rival.id), learned.mind);

    // The second audition (its second round won with the pad's own fire), then sign for the trial club, and three more
    // league weeks
    const audition = await evaluate(() => V30.career.nextFixture().id);
    await choose(g, k('play:'));
    await playStarted(g);
    await toLive(g);
    await winLive(g);
    const fired = await winByPadFire(g);
    await winRest(g);
    await backToHq(g);
    // The match with that round in it reaches the career like any other
    const res = await evaluate(() => V30.career.lastResult());
    const line = await evaluate(() => V30.career.history()[0]);
    assert.deepEqual([res.fixtureId, line.id, line.us, line.them, line.us >= 2], [audition, audition, res.us, res.them, true]);
    assert.ok(line.k >= fired.defenders, `the career counts the kills (${line.k})`);
    report(1, { padFireRound: Object.assign({ result: `${res.us}-${res.them}`, kills: line.k }, fired) });
    assert.equal(await evaluate(() => V30.career.summary().status), 'deciding');
    for (let i = 0; i < 8 && (await hq(g)).page !== 'contract'; i++) await tap(g, 'RB');
    const sign = await evaluate((teamId) => V30.career.offers().find((o) => o.teamId === teamId), trial.teamId);
    assert.ok(sign, 'the trial club offers a contract');
    await choose(g, k(`accept:${sign.id}`));
    assert.equal(await evaluate(() => V30.career.summary().status), 'active');
    for (let i = 0; i < 8 && (await hq(g)).page !== 'home'; i++) await tap(g, 'RB');
    while (await evaluate(() => V30.career.summary().week < 6)) {
        await choose(g, k('play:'));
        await playStarted(g);
        await winRest(g);
        await backToHq(g);
    }
    const again = await evaluate(() => V30.career.nextFixture());
    assert.equal(again.opponent.id, rival.id, 'week 6 is the return fixture');
    v = await hq(g);
    // A round can end in the push before the test decides it, so the first meeting is not always won
    assert.match(v.text, new RegExp(`Last time against ${rival.tag}: ${res1.us > res1.them ? 'won' : 'lost'} ${res1.us}-${res1.them} \\(season 1, week 1\\)`));
    await shot(g, '1-hq-before-rematch');

    // Change the playbook for them, by pad: the other site, saved to slot 1
    await tap(g, 'B');
    assert.equal((await hq(g)).view, 'main');
    await go(g, '[data-act="map"]');
    for (let i = 0; i < 9 && await evaluate((m) => game.mapPreset !== m, again.map); i++) await tap(g, 'A');
    await choose(g, '[data-act="playbook"]');
    assert.equal(await evaluate(() => mainMenu.view), 'playbook');
    const preset = () => evaluate(() => document.querySelector('#v30-view-playbook [data-from="1"]').parentElement.querySelector('b').textContent);
    for (let i = 0; i < 24 && !/^ATK B (SPLIT|EXECUTE)/.test(await preset()); i++) await choose(g, '#v30-view-playbook [data-from="1"]');
    assert.match(await preset(), /^ATK B (SPLIT|EXECUTE)/);
    await choose(g, '#v30-view-playbook [data-do="load"]');
    await choose(g, '#v30-view-playbook [data-f="deadline"][data-step="1"]');
    await choose(g, '#v30-view-playbook [data-do="save"]');
    const play = await evaluate(() => V30.playbook.saved()[0]);
    assert.ok(play && play.site === 'B' && play.map === again.map, JSON.stringify(play));
    await reload(g);
    assert.deepEqual(await evaluate(() => V30.playbook.saved()[0]), play, 'the saved play survives a reload');

    // The rematch. Its briefing card goes when the first round goes live, 15 s after the start, which at a few seconds a
    // frame is before the test can read it: the card is read as it is shown, and this buy phase is held from its start.
    // A kill feed line goes after 5 s, sooner than a few slow frames: the feed is collected as it is written
    await choose(g, '[data-act="hq"]');
    await evaluate(() => {
        window.__brief = '';
        new MutationObserver((changes) => { for (const c of changes) for (const n of c.addedNodes) if (n.id === 'v30-cr-brief') window.__brief = n.textContent; })
            .observe(document.getElementById('ui-root'), { childList: true });
        window.__feed = '';
        new MutationObserver((changes) => { for (const c of changes) for (const n of c.addedNodes) window.__feed += n.textContent + '\n'; })
            .observe(document.getElementById('kill-feed'), { childList: true });
        let hold = true;
        V30.on('roundStart', ({ mode }) => { if (hold) { hold = false; mode.phaseEndsAt = performance.now() + 240000; } });
        // Which plan they draw for round 1 is a throw of the match's dice (its seed comes from the clock). One draw
        // leaves nothing to tell: a stack on A, where their memory of you would send them anyway, so when the one left
        // on the other site is no rotator the memory moves nobody and the game rightly says nothing. The stack plan is
        // taken out of this one draw; from every other plan the memory has to move someone to A. A stack on another site,
        // which their memory turns to A, goes with it: that puts four on A without moving a defender, so it would not
        // check the move. The turning itself is not checked here
        V30.on('v25.planWeights', (w, { team, side }) => { if (team === 'red' && side === 'defend' && matchMode.round === 1) w.stack = 0; });
    });
    await choose(g, k('play:'));
    await playStarted(g);
    assert.equal(await toBuy(g), 'buy', 'the rematch is in its first buy phase');
    await frames(3);
    const meet2 = Object.assign(await meeting(g), { brief: await evaluate(() => window.__brief) });
    assert.ok(meet2.redMemory.hits.A > 0, 'they start the rematch expecting A: ' + JSON.stringify(meet2.redMemory));
    // And act on it: a plan other than a stack deals the five out site by site, A first, which puts ceil(5 / sites) on A
    const dealt = Math.ceil(meet2.redHomes.length / await evaluate(() => V25.ai.v30.siteKeys().length));
    assert.ok(meet2.redHomes.filter((s) => s === 'A').length > dealt, `they set up heavier on A: ${meet2.redHomes}`);
    assert.ok(meet2.brief.includes(rival.name), meet2.brief);
    assert.deepEqual([meet1.against, meet2.against], [[0, 0, 0, 0, 0], [1, 1, 1, 1, 1]], 'their players know they have met you');
    await shot(g, '1-rematch-briefing');
    await openWheel(g);
    await toTab(g, 'SAVED');
    await tap(g, 'A');
    assert.deepEqual(await evaluate(() => [V30.playbook.current().id, V30.playbook.current().site, V30.playbook.isOpen()]), ['save:0', 'B', false]);
    await toLive(g);
    if (process.env.DEMO_SHOTS) await frames(40);   // for the screenshot: the live round some way in (nothing is read here)
    await shot(g, '1-rematch-live');
    await winLive(g);
    const reads = await evaluate(() => V30.aimind.explanations({ round: 1 }).filter((e) => e.team === 'red'));
    const read = reads.find((e) => e.kind === 'stack' && e.site === 'A');
    assert.ok(read, 'their read of you is explained: ' + JSON.stringify(reads));
    assert.match(read.text, /past matches/);
    assert.match(await evaluate(() => window.__feed), /\[READ\]/);
    await toBuy(g);
    await shot(g, '1-rematch-read');
    await winRest(g);
    v = await backToHq(g);
    const res2 = await evaluate(() => V30.career.lastResult());
    const rec = await evaluate((id) => ({ rival: V30.career.rivalMemory(id), mind: V30.career.data('aimind').opp[id], trust: V30.career.summary().coachTrust }), rival.id);
    assert.equal(rec.rival.met, 2);
    assert.equal(rec.mind.met, 2);
    const [programs, watermark] = await programState(page);
    assert.equal(programs, watermark, 'no shader is compiled after warm-up');
    assert.deepEqual(errors, []);
    report(1, {
        opponent: rival.name, map1: first.map, map2: again.map,
        first: { result: `${res1.us}-${res1.them}`, redMemoryAtStart: meet1.redMemory.hits, redHomesRound1: meet1.redHomes },
        rememberedAfter: learned.mind, coachTrust: [before.trust, res1.coach.trust, rec.trust],
        rematch: { redMemoryAtStart: meet2.redMemory.hits, redHomesRound1: meet2.redHomes, playedAgainstYouBefore: meet2.against, briefing: meet2.brief, read: read.text, yourCall: play.name, result: `${res2.us}-${res2.them}`, met: rec.rival.met }
    });
});
