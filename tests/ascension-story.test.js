// The sequence the Ascension expansion promises, played through the real game by controller alone from a fresh profile:
// a trial with a fictional team; a split called in the buy phase; a teammate acknowledging and then refusing the
// utility; the call changed; the round lost; where its timing broke down in the debrief; that moment practised; the
// same opponents met again, having adjusted to what they saw; the adjustment exploited; all of it still there after the
// browser is closed; and a quick match, a round of it and its end, that touches no career.
// Forced, and nothing else: the career's world seed; the wait in a buy or post-round pause; every teammate's flash
// charges and credits emptied before the first call (the game's own rules then make one refuse); in the rounds that
// build and exploit the pattern, nobody can be hurt until the spike is down and the player is moved onto the site to
// plant; rounds are decided with the game's own round end or damage path; the match seed of the rematch, so that
// their own dice do not stack B by chance (then what they learned changes nothing, and nothing is said); and the
// quick match's score, put at match point after its first round.
// DEMO_SHOTS=<dir> saves a screenshot of each step.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { closeBrowser, programState } = require('./harness');
const { XBOX, padInit, open, until, shot, tap, choose, k, padFocus, hq, toBuy, toLive, winLive, winRest, playStarted,
    backToHq } = require('./ascension-demos-kit');

const SEED = 20261;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-story-'));
after(async () => { await closeBrowser(); fs.rmSync(profile, { recursive: true, force: true }); });

// The 3D scene is drawn small between screenshots even with DEMO_SHOTS: at full size, software rendering is so slow
// that the match's clock runs far ahead of its simulation and teammates never get where a call sends them
async function openGame() {
    const g = await open({ menu: true, viewport: { width: 960, height: 540 }, initScript: padInit, initArg: XBOX, profile });
    if (process.env.DEMO_SHOTS) await g.evaluate(() => {
        const set = renderer.setPixelRatio.bind(renderer), now = renderer.getPixelRatio();
        window.__scale = 0.25;
        renderer.setPixelRatio = (ratio) => set(ratio * window.__scale);
        renderer.setPixelRatio(now);
    });
    return g;
}
const drawAt = (g, scale) => g.evaluate((s) => {
    const ratio = renderer.getPixelRatio() / window.__scale;
    window.__scale = s;
    renderer.setPixelRatio(ratio);
}, scale);
async function snap(g, name) {
    if (!process.env.DEMO_SHOTS) return;
    await drawAt(g, 1);
    await shot(g, name);
    await drawAt(g, 0.25);
}

// Every buy phase waits until the test ends it (the wheel, the captions and the checks take longer than 15 s here)
const holdBuys = (g) => g.evaluate(() => {
    window.__holdBuy = true;
    V30.on('roundStart', ({ mode }) => { if (window.__holdBuy) mode.phaseEndsAt = performance.now() + 600000; });
});

// ---- The playbook wheel, by pad -----------------------------------------------------------------------------------
async function openWheel(g) {
    await g.evaluate(() => __press(15, true));
    await g.frames(4);
    await g.page.waitForTimeout(600);
    await g.frames(3);
    await g.evaluate(() => __press(15, false));
    await g.frames(2);
    assert.equal(await g.evaluate(() => V30.playbook.isOpen()), true, 'holding D-pad right opens the playbook');
}
const selected = (g) => g.evaluate(() => (document.querySelector('#v30-wheel .v30-item.sel b') || {}).textContent || null);
const wheelItems = (g) => g.evaluate(() => Array.from(document.querySelectorAll('#v30-wheel .v30-item'))
    .map((n) => ({ name: n.querySelector('b').textContent, lack: (n.querySelector('i.no') || {}).textContent || '' })));
// Opens the wheel on the plays of one site
async function openPlays(g, site) {
    await openWheel(g);
    for (let i = 0; i < 4 && !(await wheelItems(g)).some((x) => x.name === `${site} DEFAULT`); i++) await tap(g, 'RIGHT');
    const items = await wheelItems(g);
    assert.ok(items.some((x) => x.name === `${site} DEFAULT`), `the ${site} plays: ${JSON.stringify(items)}`);
    return items;
}
async function pick(g, name) {
    for (let i = 0; i < 10 && await selected(g) !== name; i++) await tap(g, 'DOWN');
    assert.equal(await selected(g), name);
    await tap(g, 'A');
    assert.equal(await g.evaluate(() => V30.playbook.isOpen()), false, 'calling a play closes the wheel');
    assert.equal(await g.evaluate(() => V30.playbook.current().name), name);
}
async function callPlay(g, site, name) {
    await openPlays(g, site);
    await pick(g, name);
}
// GO from the wheel, when the call still waits for it
async function giveGo(g) {
    if (await g.evaluate(() => V30.playbook.current().state) !== 'setup') return;
    await openWheel(g);
    await tap(g, 'Y');
    assert.equal(await g.evaluate(() => V30.playbook.current().state), 'go');
    if (await g.evaluate(() => V30.playbook.isOpen())) await tap(g, 'B');
}

// ---- The forced parts ---------------------------------------------------------------------------------------------
const guard = (g) => g.evaluate(() => {
    const set = (t) => { const S = V25.ai.v30.state(); for (const a of S.blue.concat(S.red)) a.intangibleUntil = t; };
    clearInterval(window.__guard);
    window.__guard = setInterval(() => set(performance.now() + 1e9), 50);
    set(performance.now() + 1e9);
});
const unguard = (g) => g.evaluate(() => {
    clearInterval(window.__guard);
    const S = V25.ai.v30.state();
    for (const a of S.blue.concat(S.red)) a.intangibleUntil = 0;
});
// The player is moved onto the site and plants with the pad's own Use button (D-pad down)
async function plant(g, site) {
    await g.evaluate((key) => {
        const at = tacticalDirector.spikeSites[key].pos;
        characterController.position.set(at.x, characterController.standHeight, at.z);
        __press(13, true);
    }, site);
    await until(g, () => tacticalDirector.spikeState === 'planted' || matchMode.phase !== 'live');
    await g.evaluate(() => __press(13, false));
    await g.frames(2);
    assert.equal(await g.evaluate(() => tacticalDirector.spikeState === 'planted' && tacticalDirector.activeSpikeSiteKey), site, `planted on ${site} with the pad`);
}
const endRound = async (g, won, reason) => {
    await g.evaluate(([w, r]) => matchMode.endRound(w, r, performance.now()), [won, reason]);
    await g.frames(3);
};

// ---- Reading the screen -------------------------------------------------------------------------------------------
const panel = (g) => g.evaluate(() => (document.getElementById('v30-play') || {}).textContent || '');
const debrief = (g) => g.evaluate(() => {
    const el = document.getElementById('v30-db');
    return el ? { tab: V30.debrief.state().tab, round: el.querySelector('.db-body').textContent, text: el.textContent,
        notes: Array.from(el.querySelectorAll('.db-note')).map((n) => n.textContent) } : null;
});
const careerSaves = (g) => g.evaluate(() => Object.keys(localStorage).filter((key) => /^valorant_v30_(career|active)/.test(key))
    .sort().map((key) => [key, localStorage.getItem(key)]));
const summary = (g) => g.evaluate(() => V30.career.summary());

test('the story: a split, a refusal, a new call, a lost round, the debrief and its practice, the rematch and what survives', { timeout: 3600000 }, async () => {
    let g = await openGame();
    const errorsBefore = [];

    // ---- A trial with a fictional team, from the start screen -------------------------------------------------------
    const ownMap = await g.evaluate(() => game.mapPreset);
    await g.evaluate((seed) => {
        const create = V30.career.create;
        V30.career.create = (o) => create.call(V30.career, Object.assign({ seed }, o));   // the same world every run
    }, SEED);
    await holdBuys(g);
    await choose(g, '[data-act="hq"]');
    assert.equal(await padFocus(g), 'new:1', 'an empty slot is offered first');
    await tap(g, 'A');
    await choose(g, k('start:'));
    let v = await hq(g);
    assert.equal(v.page, 'contract');
    const offer = await g.evaluate((key) => V30.career.offers().find((o) => `accept:${o.id}` === key), await padFocus(g));
    assert.ok(offer, 'the focus starts on a trial offer');
    await snap(g, 'story-01-trial-offers');
    await tap(g, 'A');
    assert.equal(await padFocus(g), 'play:', 'the headquarters offers the first match');
    v = await hq(g);
    assert.match(v.text, /on trial with/);
    await snap(g, 'story-02-headquarters');
    const first = await g.evaluate(() => V30.career.nextFixture());
    const rival = first.opponent;

    // ---- The buy phase: a split, an acknowledgement and then a refusal ------------------------------------------------
    await tap(g, 'A');
    await playStarted(g);
    assert.equal(await toBuy(g), 'buy');
    assert.equal(await g.evaluate(() => matchMode.side), 'attack');
    // Forced: no teammate has a flash charge or the money for one, so a split's flash cannot be had (the game's rules)
    await g.evaluate(() => {
        for (const a of V25.ai.v30.state().blue) {
            if (a.kind !== 'ally') continue;
            a.credits = 0;
            for (const s of ['c', 'q', 'e']) if (/flash|leer|paranoia|dizzy/.test(a.kit[s].kind)) a.kit[s].charges = 0;
        }
        V30.playbook.restock();
        // Each refusal as it appears, with what else was on screen then
        window.__refusals = [];
        const seen = new WeakSet();
        new MutationObserver(() => {
            for (const r of document.querySelectorAll('#v30-captions .v30-line[data-kind="refuse"]')) {
                if (seen.has(r)) continue;
                seen.add(r);
                window.__refusals.push({ who: r.querySelector('b').textContent, text: r.textContent,
                    lines: Array.from(document.querySelectorAll('#v30-captions .v30-line')).map((l) => [l.dataset.kind, l.querySelector('b').textContent, l.textContent]) });
            }
        }).observe(document.getElementById('ui-root'), { childList: true, subtree: true });
    });
    let items = await openPlays(g, 'B');
    assert.match(items.find((x) => x.name === 'B SPLIT').lack, /flash/, 'the wheel says the squad has no flash for a split');
    await snap(g, 'story-03-wheel');
    await pick(g, 'B SPLIT');
    const flash = await g.evaluate(() => V30.playbook.log()[0].mates.flatMap((m) => m.utility.map((u) => Object.assign({ name: m.name }, u)))
        .find((u) => u.want === 'flash' && u.status === 'refused'));
    assert.ok(flash && ['money', 'save', 'kit', 'used'].includes(flash.code), JSON.stringify(flash));
    // Another teammate may have to turn the smoke down too: the flasher's own refusal is the one looked at
    await until(g, (name) => window.__refusals.some((r) => r.who === name), flash.name, 120000);
    const refusal = await g.evaluate((name) => window.__refusals.find((r) => r.who === name), flash.name);
    assert.ok(refusal.text.toLowerCase().includes(flash.reason.toLowerCase().slice(0, 12)), `the caption gives the reason: ${refusal.text}`);
    // Their acknowledgement of the job itself, not a later line of theirs that is also an 'ack'
    const logged = await g.evaluate(() => V30.playbook.log()[0].events.filter((e) => e.type === 'ack' || e.type === 'refuse'));
    const ack = logged.find((e) => e.type === 'ack' && e.who === flash.name);
    assert.ok(ack && refusal.lines.some(([kind, who, text]) => kind === 'ack' && who === refusal.who && text.includes(ack.text)),
        `${refusal.who}'s acknowledgement is still on screen when they refuse: ${JSON.stringify([ack, refusal.lines])}`);
    // And no teammate is captioned turning something down that the log does not hold
    for (const r of await g.evaluate(() => window.__refusals)) {
        assert.ok(logged.some((e) => e.type === 'refuse' && e.who === r.who && r.text.toLowerCase().includes(e.text.replace(/^\w+: /, '').toLowerCase().slice(0, 12))),
            `"${r.text}" is not in the log: ${JSON.stringify(logged)}`);
    }
    assert.match(await panel(g), /flash: /, 'the play panel keeps the reason');
    await snap(g, 'story-04-refused');

    // ---- Change the call ---------------------------------------------------------------------------------------------
    items = await openPlays(g, 'B');
    const next = (items.find((x) => x.name !== 'B SPLIT' && x.name.startsWith('B ') && !x.lack) || items.find((x) => x.name === 'B DEFAULT')).name;
    await pick(g, next);
    await until(g, (name) => (document.getElementById('v30-play') || {}).textContent.includes(name), next);
    const log1 = await g.evaluate(() => V30.playbook.log()[0]);
    assert.deepEqual(log1.plays.map((p) => p.name), ['B SPLIT', next]);
    await snap(g, 'story-05-changed');

    // ---- The round is lost ---------------------------------------------------------------------------------------------
    await guard(g);
    await toLive(g);
    // The go is given at once, before the teammates can be where the call put them: that is the timing that breaks
    assert.equal(await g.evaluate(() => V30.playbook.current().state), 'setup', 'the call still waits for its go');
    assert.match(await panel(g), /hold D→, then Y go/, 'the panel says how to give the go');
    await giveGo(g);
    await snap(g, 'story-06-go');
    await plant(g, 'B');
    await unguard(g);
    // The banner and the MVP card are measured the moment both are up: they stay a few seconds, a few frames here
    await g.evaluate(() => {
        const n = document.getElementById('notification'), c = document.getElementById('round-mvp');
        window.__banner = null;
        new MutationObserver((_, observer) => {
            if (!c.classList.contains('visible') || !/ROUND LOST/.test(n.textContent)) return;
            observer.disconnect();
            c.getAnimations().forEach((a) => a.finish());   // its entrance: measured where it comes to rest
            window.__banner = { mid: innerHeight / 2, boxes: [n, c].map((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; }) };
        }).observe(c, { attributes: true, attributeFilter: ['class'] });
    });
    await g.evaluate(() => matchMode.endRound(false, 'THE SPIKE WAS DEFUSED', performance.now()));
    const measured = await (await until(g, () => window.__banner)).jsonValue();
    if (process.env.DEMO_SHOTS) await g.page.screenshot({ path: path.join(process.env.DEMO_SHOTS, 'demo-story-07-round-lost.png') });
    const [banner, card] = measured.boxes;
    assert.ok(banner.top >= card.bottom || banner.bottom <= card.top || banner.left >= card.right || banner.right <= card.left,
        `the ROUND LOST banner is readable beside the MVP card: ${JSON.stringify([banner, card])}`);
    assert.ok(banner.bottom < measured.mid - 10 || banner.top > measured.mid + 10, `and not across the crosshair: ${JSON.stringify(banner)}`);

    // ---- The rest of the first meeting: B in every attack round (a trial swaps sides after four), so there is a
    // pattern to see. Their memory counts what they saw, and each attack without it fades it
    for (let round = 2; round <= 4; round++) {
        assert.equal(await toBuy(g), 'buy');
        await callPlay(g, 'B', 'B SPLIT');
        await guard(g);
        await toLive(g);
        await plant(g, 'B');
        await unguard(g);
        await endRound(g, true, 'THE SPIKE DETONATED');
    }
    // Halftime: its button names a pad button, not a keyboard key
    assert.equal(await toBuy(g), 'buy');
    await until(g, () => /SECOND HALF/.test((document.getElementById('v26-banner') || {}).textContent || ''));
    await g.frames(3);
    assert.doesNotMatch(await g.evaluate(() => document.getElementById('v26-banner').textContent), /\[SPACE/);
    await winRest(g);
    await until(g, () => !!(gamepadController.navFocus && gamepadController.navFocus.id === 'v30-career-continue'));
    const res1 = await g.evaluate(() => V30.career.lastResult());
    assert.equal(res1.fixtureId, first.id);
    assert.ok(res1.us > res1.them, `the first match is won ${res1.us}-${res1.them}`);
    await snap(g, 'story-08-result');

    // ---- Where the timing broke down ---------------------------------------------------------------------------------
    await choose(g, '#v30-db-open');
    await until(g, () => !!V30.debrief.isOpen());
    await g.frames(3);
    let d = await debrief(g);
    assert.equal(d.tab, 'notes');
    assert.match(d.round, /Round 1, attacking, lost/);
    assert.equal(new Set(d.notes).size, d.notes.length, `no note is said twice: ${JSON.stringify(d.notes)}`);
    assert.ok(!d.notes.some((n) => /No flash from/.test(n)), `the replaced split's refusal is not coached: ${JSON.stringify(d.notes)}`);
    assert.ok(d.notes.length > 0, 'the lost round has something to say');
    assert.ok(!(d.notes.some((n) => /The go went with/.test(n)) && d.notes.some((n) => /Why the call failed.*Went on/.test(n))),
        `the count of who was there at the go is said once: ${JSON.stringify(d.notes)}`);
    await snap(g, 'story-09-coaching');
    await choose(g, '#v30-db [data-db="tab"][data-v="order"]');
    d = await debrief(g);
    assert.match(d.round, /WHERE THE TIMING BROKE/i);
    assert.match(d.round, new RegExp(next));
    assert.match(d.round, /B SPLIT/, 'the replaced call is in the order of the round');
    // What broke is listed as a finding of its own, with the same count as the line about the go
    const [, arrived, expected] = d.round.match(/Go at \S+ \(player\), (\d+) of (\d+) in position\./) || [];
    assert.ok(+arrived < +expected, `the go went before everyone was in place: ${d.round}`);
    const found = await g.evaluate(() => Array.from(document.querySelectorAll('#v30-db .db-find li'))
        .filter((li) => li.getClientRects().length).map((li) => li.textContent));
    assert.ok(found.some((f) => new RegExp(`^Went on your call at \\S+ with ${arrived} of ${expected} in position$`).test(f)),
        `what broke at the go is listed: ${JSON.stringify(found)}`);
    await snap(g, 'story-10-timeline');

    // ---- Practise that moment ----------------------------------------------------------------------------------------
    await choose(g, '#v30-db [data-db="tab"][data-v="retry"]');
    await snap(g, 'story-11-practice-tab');
    await choose(g, '#v30-db [data-db="retry"][data-v="start"][data-call="1"]');
    await until(g, () => V30.scenario.active() && matchMode.active && !mainMenu.open);
    await g.frames(3);
    assert.equal(await g.evaluate(() => game.mapPreset), first.map, 'practice is on the map of the match, not on yours');
    await until(g, () => !!V30.playbook.current());
    assert.equal(await g.evaluate(() => V30.playbook.current().name), next, 'the same call');
    await snap(g, 'story-12-practice');
    await toLive(g);
    await giveGo(g);
    await endRound(g, true, 'THE DEFENDERS WERE ELIMINATED');
    await until(g, () => !!document.querySelector('#v30-md-result.visible') && !!gamepadController.navFocus && !!gamepadController.navFocus.closest('#v30-md-result'));
    const card2 = await g.evaluate(() => document.getElementById('v30-md-result').textContent);
    assert.doesNotMatch(card2, /\[R\]/, 'no keyboard hint is shown to a controller player');
    await snap(g, 'story-13-practice-over');
    await choose(g, '#v30-md-result [data-r="exit"]');
    await until(g, () => !!V30.debrief.isOpen());
    await g.frames(3);
    d = await debrief(g);
    assert.equal(d.tab, 'retry');
    assert.match(d.round, /PLANNED v PRACTISED TIMING/i);
    await snap(g, 'story-14-compared');
    await tap(g, 'B');
    await g.frames(3);
    v = await hq(g);
    assert.deepEqual([v.open, v.view], [true, 'hq'], 'after a career practice, closing the debrief leads to the headquarters');
    assert.equal(await g.evaluate(() => game.mapPreset), ownMap, 'your own map is back');
    await snap(g, 'story-15-back-at-hq');

    // ---- Onwards: the second audition, a contract, three league weeks -------------------------------------------------
    await choose(g, k('play:'));
    await playStarted(g);
    await winRest(g);
    await backToHq(g);
    assert.equal((await summary(g)).status, 'deciding');
    for (let i = 0; i < 8 && (await hq(g)).page !== 'contract'; i++) await tap(g, 'RB');
    const sign = await g.evaluate((teamId) => V30.career.offers().find((o) => o.teamId === teamId), offer.teamId);
    assert.ok(sign, 'the trial club offers a contract');
    await choose(g, k(`accept:${sign.id}`));
    assert.equal((await summary(g)).status, 'active');
    for (let i = 0; i < 8 && (await hq(g)).page !== 'home'; i++) await tap(g, 'RB');
    for (let i = 0; i < 6 && (await summary(g)).week < 6; i++) {
        await choose(g, k('play:'));
        await playStarted(g);
        await winRest(g);
        await backToHq(g);
    }

    // ---- The same opponents again: what they saw is said before the match ----------------------------------------------
    const again = await g.evaluate(() => V30.career.nextFixture());
    assert.equal(again.opponent.id, rival.id, 'week 6 is the return fixture');
    v = await hq(g);
    assert.match(v.text, /hit B/i);
    assert.match(v.text, /Expect B-heavy holds/);
    await snap(g, 'story-16-rematch-scouting');
    await g.evaluate(() => {
        window.__feed = '';
        new MutationObserver((changes) => { for (const c of changes) for (const n of c.addedNodes) window.__feed += n.textContent + '\n'; })
            .observe(document.getElementById('kill-feed'), { childList: true });
    });
    await g.evaluate(() => V25.ai.dev.setSeed(77));
    await choose(g, k('play:'));
    await playStarted(g);
    assert.equal(await toBuy(g), 'buy');
    assert.equal(await g.evaluate(() => matchMode.side), 'attack');
    await g.frames(2);
    const homes = await g.evaluate(() => V25.ai.v30.state().red.map((a) => a.home));
    assert.ok(homes.filter((s) => s === 'B').length > homes.filter((s) => s === 'A').length, `they set up heavier on B: ${homes}`);
    await snap(g, 'story-17-rematch-buy');

    // ---- Exploit it: A --------------------------------------------------------------------------------------------------
    await callPlay(g, 'A', 'A SPLIT');
    await guard(g);
    await toLive(g);
    await plant(g, 'A');
    await unguard(g);
    await endRound(g, true, 'THE SPIKE DETONATED');
    const reads = await g.evaluate(() => V30.aimind.explanations({ round: 1 }).filter((e) => e.team === 'red'));
    assert.ok(reads.some((e) => e.kind === 'stack' && e.site === 'B'), `their adjustment is explained: ${JSON.stringify(reads)}`);
    await until(g, () => /\[READ\][^\n]*stacked B/.test(window.__feed), undefined, 120000);
    await snap(g, 'story-18-their-read');
    await winRest(g);
    v = await backToHq(g);
    const res2 = await g.evaluate(() => V30.career.lastResult());
    assert.equal(res2.fixtureId, again.id);
    await snap(g, 'story-19-after-rematch');

    // ---- Close the browser and open it again ------------------------------------------------------------------------------
    const kept = () => g.evaluate((id) => ({ summary: V30.career.summary(), result: V30.career.lastResult(), rival: V30.career.rivalMemory(id),
        mind: V30.career.data('aimind').opp[id], mates: V30.career.rosterFor().map((p) => [p.id, p.name, p.trust, p.isHuman]) }), rival.id);
    const before = await kept();
    assert.equal(before.rival.met, 2);
    assert.equal(before.mind.met, 2);
    assert.equal(before.summary.contract.teamId, offer.teamId);
    const [programs, watermark] = await programState(g.page);
    assert.equal(programs, watermark, 'no shader is compiled after warm-up');
    errorsBefore.push(...g.errors);
    await closeBrowser();
    g = await openGame();
    assert.equal(await g.evaluate(() => mainMenu.open && mainMenu.kind), 'start');
    await snap(g, 'story-20-reopened');
    await choose(g, '[data-act="hq"]');
    assert.equal((await hq(g)).page, 'home');
    assert.deepEqual(await kept(), before, 'teammates, results, contract and rivalry are as they were');
    v = await hq(g);
    assert.match(v.text, new RegExp(`${res2.us} : ${res2.them}`));
    await snap(g, 'story-21-headquarters-reopened');

    // ---- A quick match without the career ----------------------------------------------------------------------------------
    const saves = await careerSaves(g);
    await tap(g, 'B');
    assert.equal((await hq(g)).view, 'main');
    await choose(g, '[data-act="play"]');
    await until(g, () => game.agentPickerOpen);
    // the button says it starts the game, and names the pad's button for it
    await until(g, () => { const t = document.getElementById('agent-picker-lock-btn').textContent; return /^PLAY AS .+\[/.test(t) && !/ENTER/.test(t); });
    await snap(g, 'story-22-quick-play-pick');
    await tap(g, 'Y');
    await playStarted(g);
    assert.deepEqual(await g.evaluate(() => [game.gameMode, matchMode.active, (V26.competitive.state().currentMatch || {}).careerFixtureId || null]), ['match', true, null]);
    assert.deepEqual(await careerSaves(g), saves, 'starting it leaves the career untouched');
    await snap(g, 'story-23-quick-match');
    // A round of it and then its end: a game writes what it keeps at both
    // (the new page has lost the hold of the buy phases: the round after this one is read in its own)
    await holdBuys(g);
    await toLive(g);
    await winLive(g);
    assert.equal(await toBuy(g), 'buy');
    assert.deepEqual(await g.evaluate(() => [matchMode.us, matchMode.them]), [1, 0]);
    assert.deepEqual(await careerSaves(g), saves, 'a round of it leaves the career untouched');
    await g.evaluate(() => { matchMode.us = matchMode.cfg.winTarget - 1; });   // forced: match point
    await winRest(g);
    await until(g, () => !!document.querySelector('#match-result.visible'));
    await g.frames(3);
    assert.deepEqual(await careerSaves(g), saves, 'and so does its end');
    await snap(g, 'story-24-quick-match-over');
    assert.deepEqual(errorsBefore.concat(g.errors), []);
});
