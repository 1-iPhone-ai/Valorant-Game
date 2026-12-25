// Ascension demonstration 1 (V3.0): a career fixture by controller alone, a reload, a changed playbook and the same
// opponent again, through the real game. Shared helpers and what every demonstration shortens: ascension-demos-kit.js.
// Only here: in the first meeting the player is moved onto site A at each round start and nobody can be hurt until the
// spike is planted (with the pad), so that there is something for the opponents to remember; and a buy phase is held
// open while the playbook wheel is used.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { closeBrowser, programState } = require('./harness');
const { XBOX, report, padInit, open, reload, until, shot, tap, go, choose, k, padFocus, hq, toBuy, toLive, winLive,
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
        __press(13, true);
    }, site);
    await until(g, () => tacticalDirector.spikeState === 'planted' || matchMode.phase !== 'live');
    await g.frames(4);
    return g.evaluate(() => {
        __press(13, false);
        window.__open();
        return { planted: tacticalDirector.spikeState === 'planted' ? tacticalDirector.activeSpikeSiteKey : null, phase: matchMode.phase };
    });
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

    // The second audition, then sign for the trial club, and three more league weeks
    await choose(g, k('play:'));
    await playStarted(g);
    await winRest(g);
    await backToHq(g);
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
    });
    await choose(g, k('play:'));
    await playStarted(g);
    assert.equal(await toBuy(g), 'buy', 'the rematch is in its first buy phase');
    await frames(3);
    const meet2 = Object.assign(await meeting(g), { brief: await evaluate(() => window.__brief) });
    assert.ok(meet2.redMemory.hits.A > 0, 'they start the rematch expecting A: ' + JSON.stringify(meet2.redMemory));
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
