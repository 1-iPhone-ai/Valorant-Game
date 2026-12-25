// Ascension demonstrations (V3.0), one test per demonstration, through the real game. Demonstration 4 (record,
// review, practice retry, return, record unchanged) is tests/ascension-debrief.test.js.
// What is shortened or forced: the wait in a buy or post-round pause (matchMode.phaseEndsAt); once a round is live,
// its decision (every defender is eliminated through the game's damage path, or matchMode.endRound); and in the first
// meeting of demonstration 1 the player is moved onto site A at each round start and nobody can be hurt until the
// spike is planted (with the pad), so that there is something for the opponents to remember. Demonstration 1 also holds
// a buy phase open while the playbook wheel is used; demonstration 5 holds team deathmatch's five-minute clock and cuts
// a training drill's count-in and time.
// The controller is a scripted stand-in for navigator.getGamepads(). DEMO_SHOTS=<dir> saves screenshots.
// Every "# demo N {...}" line in the output is a measured result (docs/reports/ascension-demonstrations.md).
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { boot, closeBrowser, programState } = require('./harness');
const { seedProfile, LEGACY } = require('./fixtures/profiles');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
const report = (n, data) => console.log(`demo ${n} ${JSON.stringify(data)}`);

// ---- The controller ----------------------------------------------------------------------------------------------
// Standard mapping, 18 buttons. __tap: one press the game reads exactly once, whatever the frame rate. __route: the
// next D-pad press towards a control, planned with the game's own focus rule (the press goes through the real poll).
function padInit(id) {
    const pad = { id, index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: () => Promise.resolve('complete') } };
    navigator.getGamepads = () => [pad, null, null, null];
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    window.__stick = (x, y) => { pad.axes[0] = x; pad.axes[1] = y; };
    window.__plug = (on) => {
        pad.connected = on;
        const e = new Event(on ? 'gamepadconnected' : 'gamepaddisconnected');
        e.gamepad = pad;
        window.dispatchEvent(e);
    };
    window.__tap = (i) => new Promise((done) => {
        const poll = gamepadController.poll;
        gamepadController.poll = function (delta, now) {
            gamepadController.poll = poll;
            window.__press(i, true);
            try { poll.call(this, delta, now); } finally { window.__press(i, false); done(); }
        };
    });
    window.__route = (selector) => {
        const gp = gamepadController, root = gp.menuRoot();
        if (!root) return null;
        const items = gp.focusables(root), keep = gp.navFocus && items.includes(gp.navFocus) ? gp.navFocus : null;
        const goal = items.find((el) => el.matches(selector));
        if (!goal) return null;
        if (!keep) return 13;
        if (keep === goal) return 'here';
        const stage = window.V23 && V23.stage, onFocus = stage && stage.onFocus;
        if (stage) stage.onFocus = () => null;   // planning must not rebuild the picker's figure
        const seen = new Set([keep]), queue = [[keep, null]];
        let found = null;
        try {
            while (queue.length && found === null) {
                const [el, first] = queue.shift();
                for (const [dx, dy, b] of [[0, -1, 12], [0, 1, 13], [-1, 0, 14], [1, 0, 15]]) {
                    if (dx && el.matches('input[type=range], input[type=number], select')) continue;
                    gp.clearNavFocus(); gp.setNavFocus(el); gp.moveFocus(root, dx, dy);
                    const to = gp.navFocus;
                    if (to === el || seen.has(to)) continue;
                    seen.add(to);
                    if (to === goal) { found = first === null ? b : first; break; }
                    queue.push([to, first === null ? b : first]);
                }
            }
        } finally {
            gp.clearNavFocus(); gp.setNavFocus(keep);
            if (stage) stage.onFocus = onFocus;
        }
        return found;
    };
}

// ---- Page helpers ------------------------------------------------------------------------------------------------
const ready = async (g) => {
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 300000 });
    await g.frames(3);
};
async function open(options) {
    const g = await boot(Object.assign({ file: GAME, quality: 'low' }, options));
    g.page.setDefaultTimeout(300000);
    await ready(g);
    return g;
}
const reload = async (g) => {
    await g.page.reload();
    await g.page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0, null, { timeout: 300000 });
    await ready(g);
    await g.evaluate(() => setQualitySettings('low'));
    await g.frames(6);
};
const until = (g, fn, arg, timeout = 900000) => g.page.waitForFunction(fn, arg === undefined ? null : arg, { timeout, polling: 'raf' });
const shot = async (g, name) => {
    if (!process.env.DEMO_SHOTS) return;
    await g.frames(2);
    await g.page.screenshot({ path: path.join(process.env.DEMO_SHOTS, `demo-${name}.png`), timeout: 300000 });
};
const tap = async (g, button) => { await g.evaluate((i) => window.__tap(i), PAD[button]); await g.frames(2); };
// What the menus looked like when a press could not be planned
function menuState(selector) {
    const gp = gamepadController, root = gp.menuRoot(), items = root ? gp.focusables(root) : [];
    const label = (el) => el && (el.dataset.k || el.dataset.act || el.dataset.mode || el.textContent.trim().slice(0, 30));
    return { open: mainMenu.open, view: mainMenu.view, root: root && (root.id || root.className), exists: !!(root && root.querySelector(selector)),
        shown: items.some((el) => el.matches(selector)), focus: label(gp.navFocus), items: items.map(label) };
}
// Moves the focus to a control with the D-pad alone
async function go(g, selector) {
    const trail = [];
    for (let i = 0; i < 90; i++) {
        const step = await g.evaluate((s) => window.__route(s), selector);
        if (step === 'here') return;
        if (step === null) assert.fail(`the pad cannot reach ${selector} (${trail.join(' ')}) ${JSON.stringify(await g.evaluate(menuState, selector))}`);
        trail.push(step);
        await g.evaluate((i) => window.__tap(i), step);
        await g.frames(1);
    }
    assert.fail(`the pad did not arrive at ${selector}: ${trail.join(' ')}`);
}
const choose = async (g, selector) => { await go(g, selector); await tap(g, 'A'); };
const k = (key) => `[data-k="${key}"]`;
const padFocus = (g) => g.evaluate(() => { const f = gamepadController.navFocus; return f ? (f.dataset.k || f.dataset.act || f.id) : null; });
const hq = (g) => g.evaluate(() => ({ open: mainMenu.open, view: mainMenu.view, page: V30.hq.page(), text: (document.querySelector('.v30-hq') || {}).textContent || '' }));

// ---- Match helpers (the only shortcuts) --------------------------------------------------------------------------
// Ends the named phase (in ms) only if the match is still in it, looked at and ended in one call: at a few seconds a
// frame a buy or post phase runs out between two calls, and "ending" it then timed out the live round that had followed
const skipFrom = (g, phase, ms = 0) => g.evaluate(([p, ms]) => {
    if (matchMode.phase !== p) return false;
    matchMode.phaseEndsAt = performance.now() + ms; replayDirector.stop();
    return true;
}, [phase, ms]);
async function toBuy(g) {
    for (let i = 0; i < 300; i++) {
        const p = await g.evaluate(() => matchMode.phase);
        if (p === 'buy' || p === 'live' || p === 'over') return p;
        if (p === 'post') await skipFrom(g, 'post');
        await g.frames(2);
    }
    assert.fail('no next round');
}
async function toLive(g) {
    if (await toBuy(g) === 'live') return;
    await skipFrom(g, 'buy', 30);
    await until(g, () => matchMode.phase === 'live');
    await g.frames(2);
}
// The live round is won: every defender eliminated through the damage path; a planted spike on defence is ended
// with the game's own round end
async function winLive(g) {
    const before = await g.evaluate(() => matchMode.us + matchMode.them);
    for (let i = 0; i < 8; i++) {
        await g.evaluate(() => { for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso'); });
        await g.frames(3);
        if (await g.evaluate((b) => matchMode.us + matchMode.them > b, before)) return;
    }
    await g.evaluate(() => matchMode.endRound(true, 'DEMO: ROUND DECIDED', performance.now()));
    await g.frames(2);
}
async function winRest(g) {
    for (let i = 0; i < 30; i++) {
        if (await toBuy(g) === 'over') return;
        if (await g.evaluate(() => matchMode.isMatchDecided())) break;
        await toLive(g);
        await winLive(g);
    }
    for (let i = 0; i < 300; i++) {
        const p = await g.evaluate(() => matchMode.phase);
        if (p === 'over') return;
        if (p === 'post') await skipFrom(g, 'post');
        await g.frames(2);
    }
    assert.fail('the match did not finish');
}
const playStarted = async (g) => { await until(g, () => matchMode.active && !mainMenu.open); await g.frames(3); };
// The career report's button takes the focus by itself; A goes back to the headquarters
async function backToHq(g) {
    await until(g, () => !!(gamepadController.navFocus && gamepadController.navFocus.id === 'v30-career-continue'));
    await tap(g, 'A');
    await g.frames(3);
    const v = await hq(g);
    assert.deepEqual([v.open, v.view], [true, 'hq']);
    return v;
}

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
    await frames(40);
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

// ---- Demonstration 2 ---------------------------------------------------------------------------------------------
// Ten seasons of one world through the public career API (the manager's path: every fixture simulated, a save after
// every step), with the structure of the circuit checked after each step. Runs in the page.
function tenSeasons({ slot, seed, region }) {
    const cr = V30.career, problems = [];
    const bad = (m) => { if (problems.length < 20) problems.push(`s${world().season}w${world().week}: ${m}`); };
    const world = () => cr.active().world;
    const made = cr.create({ slot, name: 'Demo', path: 'coach', region, seed, org: { name: 'Demo Unit', tag: 'DMO', color: '#38f6ff', accent: '#0369a1', emblem: 'bolt' } });
    if (!made.ok) return { problems: [made.reason] };
    const seen = { steps: 0, simulated: 0, fixtures: 0, champions: [], cups: [], moved: 0, signedFromFree: 0, transfers: 0, left: 0, joined: 0, leftAges: [], retiredNamed: 0, newsTransfers: 0, biggest: 0, duplicateNames: 0, signed: 0, released: 0, hof: 0, worldPlayers: [] };
    let prevCareer = new Map();   // id -> career stats at the last season's end

    const rosters = () => {
        const w = world(), seat = new Map(), ids = new Set();
        for (const p of w.players) { if (ids.has(p.id)) bad('duplicate player id ' + p.id); ids.add(p.id); }
        for (const t of w.teams) {
            if (t.st.length !== 5) bad(`${t.id} fields ${t.st.length}`);
            if (t.bn.length > 3) bad(`${t.id} benches ${t.bn.length}`);
            for (const id of t.st.concat(t.bn)) {
                if (!ids.has(id)) bad(`${t.id} lists a missing player ${id}`);
                if (seat.has(id)) bad(`${id} is on two teams`);
                seat.set(id, t.id);
            }
        }
        for (const p of w.players) if ((p.tid || null) !== (seat.get(p.id) || null)) bad(`${p.id} team field disagrees with the rosters`);
    };
    // Ten league weeks: each team once a week, and every pair of a region twice, once at each home
    const schedule = () => {
        const w = world(), league = w.fixtures.filter((f) => f.st === 'league');
        if (league.length !== 120) bad('league fixtures ' + league.length);
        const weekly = new Set(), pairs = new Map();
        for (const f of league) {
            for (const t of [f.a, f.b]) { if (weekly.has(f.w + t)) bad(`${t} twice in week ${f.w}`); weekly.add(f.w + t); }
            pairs.set(f.a + '>' + f.b, (pairs.get(f.a + '>' + f.b) || 0) + 1);
        }
        if (weekly.size !== 240) bad('team weeks ' + weekly.size);
        for (const region of w.regions) {
            const teams = w.teams.filter((t) => t.region === region);
            if (teams.length !== 6) bad(`${region} has ${teams.length} teams`);
            for (const a of teams) for (const b of teams) if (a !== b && pairs.get(a.id + '>' + b.id) !== 1) bad(`${a.id} v ${b.id} at home ${pairs.get(a.id + '>' + b.id)} times`);
        }
    };
    // Wins, losses and round difference, counted here from the fixtures and compared with the standings and the bracket
    const table = (region) => {
        const rows = new Map(world().teams.filter((t) => t.region === region).map((t) => [t.id, { w: 0, l: 0, rd: 0 }]));
        for (const f of world().fixtures) if (f.st === 'league' && f.r === region && f.done) {
            const a = rows.get(f.a), b = rows.get(f.b);
            a.rd += f.sa - f.sb; b.rd += f.sb - f.sa;
            if (f.sa > f.sb) { a.w++; b.l++; } else { b.w++; a.l++; }
        }
        return rows;
    };
    const winner = (f) => (f.sa > f.sb ? f.a : f.b);
    let checkedSemis = 0, checkedFinals = 0;
    const bracket = () => {
        const w = world();
        for (const region of w.regions) {
            const semis = w.fixtures.filter((f) => f.st === 'semi' && f.r === region);
            if (semis.length && checkedSemis < w.season * 4) {
                checkedSemis++;
                const rows = table(region), games = [...rows.values()];
                if (games.some((r) => r.w + r.l !== 10) || games.reduce((s, r) => s + r.w, 0) !== 30 || games.reduce((s, r) => s + r.rd, 0) !== 0) bad(region + ' league table does not add up');
                const stored = V30.world.standings(w, region);
                for (const r of stored) { const x = rows.get(r.tid); if (x.w !== r.w || x.l !== r.l || x.rd !== r.rw - r.rl) bad(`${r.tid} standing differs from its fixtures`); }
                const score = (id) => rows.get(id).w * 10000 + rows.get(id).rd;
                const inIds = semis.flatMap((f) => [f.a, f.b]);
                const worstIn = Math.min(...inIds.map(score)), bestOut = Math.max(...[...rows.keys()].filter((id) => !inIds.includes(id)).map(score));
                if (new Set(inIds).size !== 4 || bestOut > worstIn) bad(region + ' semi-finalists are not the top four');
            }
            const final = w.fixtures.find((f) => f.st === 'final' && f.r === region);
            if (final && checkedFinals < w.season * 4) {
                checkedFinals++;
                const sw = semis.map(winner);
                if (!sw.includes(final.a) || !sw.includes(final.b)) bad(region + ' final is not between the semi-final winners');
            }
        }
    };
    const size = () => { seen.biggest = Math.max(seen.biggest, localStorage.getItem(V30.store.key(slot)).length); };

    let scheduled = 0, ended = 0;
    for (let guard = 0; guard < 600 && cr.summary().season <= 10; guard++) {
        const season = cr.summary().season;
        if (scheduled < season) { scheduled = season; schedule(); rosters(); }
        if (cr.summary().status === 'offseason') {   // the season is over and the next not yet built
            const w = world();
            if (w.fixtures.some((f) => !f.done)) bad('the season ended with a fixture unplayed');
            const done = w.fixtures.length;
            seen.fixtures += done;
            const played = w.players.reduce((s, p) => s + p.s[0], 0);
            if (played !== done * 10) bad(`season appearances ${played}, expected ${done * 10}`);
            for (const p of w.players) {   // history: career = last season's career + this season
                const was = prevCareer.get(p.id) || null;
                for (let i = 0; i < 8; i++) if (was ? p.c[i] !== was[i] + p.s[i] : p.c[i] !== p.s[i]) { bad(`${p.id} career stat ${i} ${p.c[i]} != ${was ? was[i] : 0} + ${p.s[i]}`); break; }
            }
            prevCareer = new Map(w.players.map((p) => [p.id, p.c.slice()]));
            seen.duplicateNames = Math.max(seen.duplicateNames, w.players.length - new Set(w.players.map((p) => p.n)).size);
            const before = new Map(w.players.map((p) => [p.id, { tid: p.tid, age: p.age }]));
            const cup = w.fixtures.find((f) => f.st === 'if');
            const champs = w.regions.map((r) => winner(w.fixtures.find((f) => f.st === 'final' && f.r === r)));
            // A little squad business for the manager
            const best = cr.freeAgents()[0];
            if (best && cr.sign(best.id).ok) seen.signed++;
            const squad = cr.rosterFor();
            if (squad.length > 6 && cr.release(squad[squad.length - 1].id).ok) seen.released++;
            const r = cr.advance();
            if (!r.ok) { bad('advance ' + r.reason); break; }
            ended++;
            const after = world(), rec = after.records[after.records.length - 1];
            if (rec.s !== season || after.season !== season + 1) bad('season record missing');
            if (after.regions.some((reg, i) => rec.champ[reg] !== champs[i])) bad('recorded champions differ from the finals');
            if (rec.intl !== winner(cup)) bad('recorded cup winner differs from the final');
            seen.champions.push(champs.join(' ')); seen.cups.push(rec.intl);
            const ids = new Set(after.players.map((p) => p.id));
            for (const [id, was] of before) if (!ids.has(id)) { seen.left++; seen.leftAges.push(was.age + 1); }
            for (const p of after.players) {
                const was = before.get(p.id);
                if (!was) seen.joined++;
                else if (was.tid && p.tid && was.tid !== p.tid) seen.moved++;
                else if (!was.tid && p.tid) seen.signedFromFree++;
            }
            seen.transfers += rec.moves;   // the offseason's own count: free agents signed by clubs, and swaps
            seen.retiredNamed += rec.ret.length;
            seen.newsTransfers += after.news.filter((n) => n.k === 'transfer' && n.s === season).length;
            seen.worldPlayers.push(after.players.length);
            for (const id of [...prevCareer.keys()]) if (!ids.has(id)) prevCareer.delete(id);
        } else {
            const fx = cr.nextFixture();
            const r = fx ? cr.simulateFixture() : cr.advance();
            if (!r.ok) { bad((fx ? 'simulate ' : 'advance ') + r.reason); break; }
            if (fx) seen.simulated++;
            bracket();
        }
        rosters();
        const errs = cr.validate(cr.active());
        if (errs.length) bad('validate ' + errs[0]);
        seen.steps++;
        size();
    }
    const w = world();
    const veterans = w.players.slice().sort((a, b) => b.c[0] - a.c[0])[0];
    Object.assign(seen, {
        seasonsDone: ended, season: w.season, records: w.records.length, hof: w.hof.length, players: w.players.length, news: w.news.length,
        semisChecked: checkedSemis, finalsChecked: checkedFinals, differentCupWinners: new Set(seen.cups).size,
        differentRegionChampions: new Set(seen.champions.flatMap((c) => c.split(' '))).size,
        mostCareerMatches: veterans.c[0], leftAgeRange: [Math.min(...seen.leftAges), Math.max(...seen.leftAges)], leftUnder28: seen.leftAges.filter((a) => a < 28).length,
        history: cr.active().history.length, finalBytes: localStorage.getItem(V30.store.key(slot)).length,
        slotBytes: Object.keys(localStorage).filter((x) => x.startsWith(`valorant_v30_career${slot}`)).reduce((s, x) => s + localStorage.getItem(x).length, 0),
        loads: V30.store.load(slot).ok, seasonRows: cr.seasons().length
    });
    delete seen.leftAges; delete seen.champions; delete seen.cups;
    return { problems, seen };
}

test('Demonstration 2: ten seasons on each of three seeds keep rosters, schedules, tables, champions, history and size', { timeout: 3600000 }, async () => {
    const g = await open();
    await g.evaluate(() => localStorage.clear());
    const seeds = [{ slot: 1, seed: 11, region: 'north' }, { slot: 2, seed: 2027, region: 'sun' }, { slot: 3, seed: 90210, region: 'verd' }];
    const out = [];
    for (const s of seeds) {
        const t0 = Date.now();
        const r = await g.evaluate(tenSeasons, s);
        assert.deepEqual(r.problems, [], `seed ${s.seed}`);
        const x = r.seen;
        assert.equal(x.seasonsDone, 10);
        assert.equal(x.season, 11);
        assert.equal(x.records, 10);
        assert.equal(x.seasonRows, 10);
        assert.equal(x.semisChecked, 40, 'ten seasons, four regions');
        assert.equal(x.finalsChecked, 40);
        assert.ok(x.moved > 0 && x.transfers > 0 && x.newsTransfers > 0, 'players move between teams, and it is reported');
        assert.ok(x.left > 0 && x.retiredNamed > 0, 'players retire');
        assert.ok(x.joined > 0, 'new talent arrives');
        // Retirement starts at 30 (at 28 without a team); the pool of free agents is also trimmed at its bottom end
        assert.ok(x.leftAgeRange[1] >= 30, 'veterans leave: ' + x.leftAgeRange);
        assert.ok(x.hof <= 100 && x.news <= 120 && x.history <= 80 && x.players <= 400);
        assert.ok(x.biggest < 800000 && x.slotBytes < 1600000, `save size ${x.biggest} / ${x.slotBytes}`);
        assert.equal(x.loads, true);
        out.push(Object.assign({ seed: s.seed, ms: Date.now() - t0 }, x));
    }
    const all = await g.evaluate(() => Object.keys(localStorage).filter((x) => x.startsWith('valorant_v30')).reduce((s, x) => s + localStorage.getItem(x).length, 0));
    for (const x of out) report(2, x);
    report(2, { threeSlotsChars: all });
    assert.deepEqual(g.errors, []);
});

// ---- Demonstration 3 ---------------------------------------------------------------------------------------------
const stored = (g, key) => g.evaluate((key) => new Promise((res, rej) => {
    const open = indexedDB.open('valorant_v26_ecosystem_db');
    open.onerror = () => rej(open.error);
    open.onsuccess = () => {
        const db = open.result, req = db.transaction('state', 'readonly').objectStore('state').get(key);
        req.onsuccess = () => { db.close(); res(req.result || null); };
        req.onerror = () => { db.close(); rej(req.error); };
    };
}), key);
// Everything a player would miss: the competitive record, the profile, and the worn and chosen things
const profile = (g) => g.evaluate(() => {
    const H = V26.competitive.state().human, s = game.userSettings;
    return {
        ranked: { placed: H.placed, placements: H.placements.length, step: H.step, rr: H.rr, mmr: H.mmr },
        competitive: { matches: H.careerStats.matches, wins: H.careerStats.wins, losses: H.careerStats.losses, kills: H.careerStats.kills, history: H.matchHistory.length },
        profile: { level: progression.level, xp: progression.totalXp, unlocked: progression.unlocked, card: progression.card, spray: progression.spray, matches: progression.stats.matches },
        settings: { skin: s.weaponSkin, sensitivity: s.sensitivity, crosshairColor: s.crosshairColor, crosshairDot: s.crosshairDot, difficulty: s.botDifficulty }
    };
});
const hubSave = async (g) => {
    await g.page.click('#mm-v26-hub-btn');
    await g.page.click('.v26-tab[data-htab="save"]');
};
const hubAct = async (g, act, expect) => {
    await g.evaluate(() => { document.getElementById('v26-save-msg').textContent = ''; });
    await g.page.click(`#v26-hub-body [data-act="${act}"]`);
    await g.page.waitForFunction(() => document.getElementById('v26-save-msg') && document.getElementById('v26-save-msg').textContent, null, { timeout: 300000 });
    const msg = await g.evaluate(() => document.getElementById('v26-save-msg').textContent);
    assert.match(msg, expect, act);
    return msg;
};

test('Demonstration 3: an older profile, a restored backup, damaged imports, interrupted writes and a result sent twice', { timeout: 3600000 }, async () => {
    let g = await open({ menu: true, viewport: { width: 1280, height: 720 }, initScript: seedProfile, initArg: LEGACY });
    const out = {};

    // (a) A profile written by V2.6.1: nothing is lost, after the first load and after a reload
    const old = {
        prog: JSON.parse(LEGACY.localStorage.valorant_v17_progression),
        set: JSON.parse(LEGACY.localStorage.valorant_v16_user_settings),
        main: LEGACY.indexedDB.valorant_v26_ecosystem_db.state.main
    };
    const p0 = await profile(g);
    const h = old.main.human;
    assert.deepEqual(p0.ranked, { placed: h.placed, placements: h.placements.length, step: h.step, rr: h.rr, mmr: h.mmr });
    assert.deepEqual(p0.competitive, { matches: h.careerStats.matches, wins: h.careerStats.wins, losses: h.careerStats.losses, kills: h.careerStats.kills, history: h.matchHistory.length });
    assert.deepEqual([p0.profile.level, p0.profile.xp, p0.profile.unlocked, p0.profile.card, p0.profile.spray, p0.profile.matches],
        [old.prog.level, old.prog.totalXp, old.prog.unlocked, old.prog.card, old.prog.spray, old.prog.stats.matches]);
    assert.deepEqual(p0.settings, { skin: old.set.weaponSkin, sensitivity: old.set.sensitivity, crosshairColor: old.set.crosshairColor, crosshairDot: old.set.crosshairDot, difficulty: old.set.botDifficulty });
    await reload(g);
    assert.deepEqual(await profile(g), p0, 'unchanged by a reload');
    out.legacy = p0;

    // (b) Back up, lose the record, restore it, from the Competitive Hub's own buttons
    await hubSave(g);
    await hubAct(g, 'backup-create', /Backup created/);
    await g.evaluate(async () => {
        const H = V26.competitive.state().human;
        H.matchHistory = []; H.placements = []; H.careerStats.matches = 0; H.careerStats.wins = 0; H.careerStats.losses = 0; H.mmr = 800;
        await V26.competitive.saveEcosystem();
    });
    assert.equal((await profile(g)).competitive.history, 0);
    await hubAct(g, 'backup-restore', /Restored backup/);
    assert.deepEqual(await profile(g), p0, 'restored in memory');
    await reload(g);
    assert.deepEqual(await profile(g), p0, 'restored on disk');

    // (c) Damaged imports are refused and change nothing
    await hubSave(g);
    await hubAct(g, 'export-json', /Exported/);
    const good = await g.evaluate(() => document.getElementById('v26-json-box').value);
    const variants = {
        truncated: good.slice(0, good.length >> 1),
        notASave: '{"hello":1}',
        ratingChanged: good.replace(`"mmr":${h.mmr}`, `"mmr":${h.mmr + 400}`),
        // one value changed outside the fields the short checksum reads (the export's full checksum covers it)
        rankChanged: good.replace('"step":0,"rr":0,', '"step":20,"rr":90,'),
        historyChanged: good.replace('"matchHistory":[{', '"matchHistory":[{"rigged":true,')
    };
    out.damagedImports = {};
    for (const [name, text] of Object.entries(variants)) {
        assert.notEqual(text, good, name);
        await g.evaluate((t) => { document.getElementById('v26-json-box').value = t; }, text);
        out.damagedImports[name] = await hubAct(g, 'import-json', /Import rejected/);
        assert.deepEqual(await profile(g), p0, name + ' changed nothing');
    }
    await g.evaluate((t) => { document.getElementById('v26-json-box').value = t; }, good);
    await hubAct(g, 'import-json', /Imported/);
    assert.deepEqual(await profile(g), p0, 'the undamaged export loads');

    // (d) The competitive write is interrupted (IndexedDB aborts the transaction) after the record changed
    const interrupted = await g.evaluate(async () => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, key) { const r = put.call(this, value, key); if (key === 'main') this.transaction.abort(); return r; };
        try {
            V26.competitive.state().human.titles.push('interrupted-write-marker');
            return await V26.competitive.saveEcosystem();
        } finally { IDBObjectStore.prototype.put = put; }
    });
    assert.equal(interrupted.ok, true, JSON.stringify(interrupted));
    assert.equal(interrupted.backend, 'localStorage');
    assert.ok(!(await stored(g, 'main')).human.titles.includes('interrupted-write-marker'), 'IndexedDB kept the previous record whole');
    await reload(g);
    assert.ok(await g.evaluate(() => V26.competitive.state().human.titles.includes('interrupted-write-marker')), 'the newer record, saved beside it, is the one loaded');
    assert.deepEqual(await profile(g), p0);
    out.interruptedRanked = interrupted.backend;

    // (e) The career write is interrupted three ways; the slot is never left without a good copy
    const careerCrash = await g.evaluate(() => {
        const cr = V30.career, st = V30.store;
        const made = cr.create({ slot: 1, name: 'Ines', role: 'INITIATOR', agent: 'sova', region: 'north', path: 'player', seed: 77 });
        cr.accept(cr.offers()[1].id);
        const money = () => cr.active().money;
        const set = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
        const results = {};
        // 1: storage refuses the current copy (full): the save fails and says so, the stored career is untouched
        const before = localStorage.getItem(st.key(1));
        Storage.prototype.setItem = function (k2, v) { if (k2 === st.key(1)) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k2, v); };
        let r = cr.mutate((c) => { c.money += 111; }, 'demo');
        Storage.prototype.setItem = set;
        results.refused = { saved: r.saved, reason: r.saveReason, untouched: localStorage.getItem(st.key(1)) === before };
        cr.load(1);
        results.refused.money = money();
        // 2: the page dies halfway through writing the current copy: half a file, the staged copy still there
        Storage.prototype.setItem = function (k2, v) { if (k2 === st.key(1)) { set.call(this, k2, v.slice(0, v.length >> 1)); Storage.prototype.removeItem = () => {}; throw new Error('killed'); } return set.call(this, k2, v); };
        r = cr.mutate((c) => { c.money += 222; }, 'demo');
        Storage.prototype.setItem = set; Storage.prototype.removeItem = remove;
        let l = st.load(1);
        cr.load(1);
        results.killedWithStaging = { saved: r.saved, recovered: l.recovered, money: money() };
        // 3: the current copy is damaged and nothing is staged: the previous copy, and the damaged one is kept aside
        cr.mutate((c) => { c.money += 333; }, 'demo');
        const cur = localStorage.getItem(st.key(1));
        localStorage.setItem(st.key(1), cur.slice(0, cur.length >> 1));
        l = st.load(1);
        cr.load(1);
        results.damagedCurrent = { recovered: l.recovered, quarantined: l.quarantined, kept: localStorage.getItem(st.key(1, 'bad')) != null, money: money() };
        // A damaged career code is refused and writes nothing
        const code = st.exportCode(1).code, stored1 = localStorage.getItem(st.key(1));
        const flipped = code.slice(0, 2000) + (code[2000] === 'A' ? 'B' : 'A') + code.slice(2001);
        results.codes = [st.importCode(1, flipped).reason, st.importCode(1, code.slice(0, code.length - 40)).reason, st.importCode(2, 'hello').reason];
        results.codeLeftSlotAlone = localStorage.getItem(st.key(1)) === stored1 && localStorage.getItem(st.key(2)) === null;
        results.made = made.ok;
        return results;
    });
    assert.deepEqual([careerCrash.refused.saved, careerCrash.refused.reason, careerCrash.refused.untouched, careerCrash.refused.money], [false, 'quota', true, 0]);
    assert.deepEqual([careerCrash.killedWithStaging.recovered, careerCrash.killedWithStaging.money], ['staging', 222], 'the verified staged copy is used');
    assert.deepEqual([careerCrash.damagedCurrent.recovered, careerCrash.damagedCurrent.quarantined, careerCrash.damagedCurrent.kept, careerCrash.damagedCurrent.money], ['previous', true, true, 222]);
    assert.equal(careerCrash.codeLeftSlotAlone, true);
    out.careerWrites = careerCrash;

    // (f) A real career fixture, then its result submitted again, and again after a reload
    const listen = () => g.evaluate(() => {
        const c = V26.competitive, finish = c.onLiveMatchFinished;
        c.onLiveMatchFinished = (info) => { window.__info = info; window.__returns = (window.__returns || []).concat([finish(info) === null]); return finish(info); };
        V30.on('matchResult', (x) => { window.__result = x; });
    });
    const tally = () => g.evaluate(() => {
        const c = V30.career.active(), H = V26.competitive.state().human;
        return { money: c.money, matches: c.totals.m, wins: c.totals.w, kills: c.totals.k, history: c.history.length, applied: c.applied.length, trust: c.coachTrust,
            relations: c.relations, milestones: c.milestones.length, competitive: H.careerStats.matches, mmr: H.mmr, ranked: [H.step, H.rr], matchHistory: H.matchHistory.length,
            xp: progression.totalXp, profileMatches: progression.stats.matches, unlocked: progression.unlocked, cosmetics: localStorage.getItem('valorant_v30_cosmetics') };
    });
    await listen();
    const fx = await g.evaluate(() => { V30.career.playFixture(); return V30.career.liveFixture().fixtureId; });
    await playStarted(g);
    await winRest(g);
    await g.frames(20);
    const once = await tally();
    assert.equal(once.applied, 1);
    assert.equal(once.matches, 1);
    const again = await g.evaluate(() => {
        const before = window.__returns.slice();
        const second = V26.competitive.onLiveMatchFinished(window.__info);
        V30.emit('matchResult', window.__result);
        V30.emit('matchResult', window.__result);
        return { first: before, second, simulate: V30.career.simulateFixture().reason || null };
    });
    assert.equal(again.second, null, 'the competitive core refuses the same match');
    await g.frames(20);
    const twice = await tally();
    assert.deepEqual(twice, once, 'nothing is paid or counted twice');
    await reload(g);
    assert.deepEqual(await tally(), once, 'the same after a reload');
    out.resultTwice = { fixture: fx, money: once.money, matches: once.matches, xp: once.xp, secondCall: again.second };

    // (g) The page closes after the last round but the result could not be saved: it is recorded once on load
    const second = await g.evaluate(() => V30.career.nextFixture().id);
    await g.evaluate(() => V30.career.playFixture());
    await playStarted(g);
    await g.evaluate(() => {
        const set = Storage.prototype.setItem, key = V30.store.key(1);
        Storage.prototype.setItem = function (k2, v) { if (k2 === key || k2 === key + '_staging') throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k2, v); };
    });
    await winRest(g);
    await g.frames(10);
    const unsaved = await g.evaluate(() => { const l = V30.store.loadLive(1); return { decided: !!(l && l.decided), stored: V30.store.load(1).data.applied.length }; });
    assert.deepEqual(unsaved, { decided: true, stored: 1 });
    const memory = await tally();
    await reload(g);
    const recovered = await tally();
    assert.equal(recovered.applied, 2);
    assert.deepEqual([recovered.matches, recovered.money, recovered.wins, recovered.trust], [2, memory.money, memory.wins, memory.trust], 'applied once on load');
    assert.equal(await g.evaluate((id) => V30.career.history().filter((x) => x.id === id).length, second), 1);
    await reload(g);
    assert.deepEqual(await tally(), recovered, 'and not again');
    out.decidedThenReload = { fixture: second, money: recovered.money, matches: recovered.matches };

    // (h) Migration from the keys older than V2.6 (no competitive record yet): the originals are kept as they were
    const v17 = { localStorage: {}, indexedDB: null };
    for (const key of ['valorant_v16_ls_consent', 'valorant_v16_user_settings', 'valorant_v17_progression', 'valorant_v17_ranked']) v17.localStorage[key] = LEGACY.localStorage[key];
    g = await open({ initScript: seedProfile, initArg: v17 });
    const m = await g.evaluate(() => {
        const H = V26.competitive.state().human, b = JSON.parse(localStorage.getItem('valorant_v26_pre_migration_backup'));
        return { placements: H.placements, matches: H.careerStats.matches, wins: H.careerStats.wins, level: progression.level, skin: progression.unlocked.skin, backup: b };
    });
    const oldRanked = JSON.parse(v17.localStorage.valorant_v17_ranked);
    assert.deepEqual(m.placements, oldRanked.placements);
    assert.deepEqual([m.matches, m.wins], [oldRanked.matches, oldRanked.wins]);
    assert.equal(m.backup.ranked, v17.localStorage.valorant_v17_ranked);
    // The profile loads before the migration and deals the day's challenges; everything else is backed up unchanged
    const { daily: _kept, ...backedUp } = JSON.parse(m.backup.progression), { daily: _old, ...original } = JSON.parse(v17.localStorage.valorant_v17_progression);
    assert.deepEqual(backedUp, original);
    assert.deepEqual([m.level, m.skin], [old.prog.level, old.prog.unlocked.skin]);
    out.v17 = { placements: m.placements.length, matches: m.matches, wins: m.wins, level: m.level };
    report(3, out);
    assert.deepEqual(g.errors.filter((e) => !/QuotaExceeded|\[V30\]/.test(e)), []);
});

// ---- Demonstration 5 ---------------------------------------------------------------------------------------------
// What moved, shot and died while the game ran `ms` of its own time
async function play(g, ms) {
    await g.evaluate(() => {
        window.__start = { t: gameNow(), at: enemyObjects.concat(window.V25 && V25.ai.v30.state().active ? V25.ai.v30.state().blue.filter((a) => a.ref).map((a) => a.ref) : [])
            .filter((e) => e.isActive && e.mesh).map((e) => [e, e.mesh.position.x, e.mesh.position.z]) };
    });
    await until(g, (ms) => gameNow() - window.__start.t > ms || (typeof matchMode !== 'undefined' && matchMode.active && matchMode.phase === 'over'), ms);
    return g.evaluate(() => ({ actors: window.__start.at.length, moved: window.__start.at.filter(([e, x, z]) => Math.hypot(e.mesh.position.x - x, e.mesh.position.z - z) > 1).length,
        seconds: +((gameNow() - window.__start.t) / 1000).toFixed(1) }));
}
// Holds the pad's trigger until a round leaves the magazine
async function fire(g) {
    const ammo = () => g.evaluate(() => game.weapons[game.activeWeapon].ammo);
    const before = await ammo();
    await g.evaluate(() => __press(7, true));
    await g.frames(6);
    await g.evaluate(() => __press(7, false));
    await g.frames(2);
    return { before, after: await ammo() };
}
// The same pull by a player who is up from its first frame to its last: bots shoot a player who stands still, and a dead
// one fires nothing with any device (team deathmatch brings them back after 3 s of game time)
async function fireUp(g) {
    for (let i = 0; i < 4; i++) {
        await until(g, () => matchMode.phase !== 'live' || (!matchMode.playerDead && !game.reloading && game.weapons[game.activeWeapon].ammo > 0));
        const deaths = await g.evaluate(() => matchMode.stats.deaths);
        const shot = await fire(g);
        if (await g.evaluate((d) => matchMode.stats.deaths === d, deaths)) {
            return Object.assign(shot, await g.evaluate(() => ({ phase: matchMode.phase, dead: matchMode.playerDead, deaths: matchMode.stats.deaths, weapon: game.activeWeapon,
                reloading: !!game.reloading, pad: gamepadController.index, mouseDown: game.mouseDown, rearm: gamepadController.rearm })));
        }
    }
    assert.fail('the player did not live through one trigger pull in four');
}
async function walk(g) {
    const at = () => g.evaluate(() => [characterController.position.x, characterController.position.z]);
    const a = await at();
    await g.evaluate(() => __stick(0, -1));
    await g.frames(20);
    await g.evaluate(() => __stick(0, 0));
    await g.frames(2);
    const b = await at();
    return +Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(2);
}
const where = (g) => g.evaluate(() => ({ mode: currentModeId(), match: matchMode.active ? matchMode.variant : null, menu: mainMenu.open, squad: V25.ai.v30.state().active, watching: !!V25.ai.v30.state().spectator, weapon: game.activeWeapon }));
// From play to the pause menu, a mode from MODES, PLAY; by pad, or by arrow keys and Enter
async function pickMode(g, mode, keyboard) {
    if (keyboard) {
        const press = async (key) => { await g.page.keyboard.press(key); await g.frames(2); };
        const steer = async (selector) => {
            const index = () => g.evaluate((s) => { const root = gamepadController.menuRoot(), items = gamepadController.focusables(root); return [items.indexOf(document.activeElement), items.findIndex((el) => el.matches(s))]; }, selector);
            for (let i = 0; i < 40; i++) {
                const [at, goal] = await index();
                assert.ok(goal >= 0, selector);
                if (at === goal) return press('Enter');
                await press(at < 0 || at < goal ? 'ArrowDown' : 'ArrowUp');
            }
            assert.fail('the keys did not arrive at ' + selector);
        };
        await press('Escape');
        assert.equal(await g.evaluate(() => mainMenu.open), true, 'Escape opens the pause menu');
        await steer('[data-act="modes"]');
        await steer(`[data-mode="${mode}"]`);
        await steer('#main-menu [data-act="play"]');
    } else {
        await tap(g, 'MENU');
        assert.equal(await g.evaluate(() => mainMenu.open), true, 'MENU opens the pause menu');
        await choose(g, '[data-act="modes"]');
        await choose(g, `[data-mode="${mode}"]`);
        await choose(g, '#main-menu [data-act="play"]');
    }
    await until(g, () => !mainMenu.open);
    await g.frames(3);
}
const resultCard = (g) => g.evaluate(() => { const el = document.getElementById('v30-md-result'); return el && el.classList.contains('visible') ? el.textContent.replace(/\s+/g, ' ') : null; });

test('Demonstration 5: quick play, every added mode, spectating, AI off, controller reconnect and keyboard fallback', { timeout: 3600000 }, async () => {
    const g = await open({ menu: true, viewport: { width: 1280, height: 720 }, initScript: padInit, initArg: XBOX });
    const { evaluate, frames, errors, page } = g;
    const out = {};

    // The old quick play: QUICK PLAY, the agent picker, waves of bots
    await choose(g, '[data-act="play"]');
    await frames(3);
    if (await evaluate(() => game.agentPickerOpen)) await tap(g, 'Y');
    await until(g, () => !mainMenu.open && !game.agentPickerOpen);
    await frames(5);
    assert.equal((await where(g)).mode, 'wave');
    const quick = { walked: await walk(g), shot: await fire(g), bots: await play(g, 5000) };
    assert.ok(quick.walked > 0.5 && quick.shot.after < quick.shot.before, JSON.stringify(quick));
    assert.ok(quick.bots.moved > 0, JSON.stringify(quick));
    await shot(g, '5-quickplay');
    out.quickPlay = quick;

    // Controller unplugged mid-fight with the trigger held: the game pauses and stops firing
    await evaluate(() => __press(7, true));
    await frames(3);
    await evaluate(() => __plug(false));
    await frames(3);
    const unplugged = await evaluate(() => ({ menu: mainMenu.open, kind: mainMenu.kind, ammo: game.weapons[game.activeWeapon].ammo, firing: !!game.isFiring }));
    assert.deepEqual([unplugged.menu, unplugged.kind], [true, 'pause']);
    await frames(10);
    assert.equal(await evaluate(() => game.weapons[game.activeWeapon].ammo), unplugged.ammo);
    // Keyboard fallback while it is gone: close the menu, walk, pause, and go on to another mode by keys alone
    await page.keyboard.press('Escape');
    await frames(3);
    assert.equal(await evaluate(() => mainMenu.open), false, 'Escape resumes');
    const p0 = await evaluate(() => [characterController.position.x, characterController.position.z]);
    await page.keyboard.down('KeyS');
    await frames(20);
    await page.keyboard.up('KeyS');
    const keyWalk = await evaluate(([x, z]) => +Math.hypot(characterController.position.x - x, characterController.position.z - z).toFixed(2), p0);
    assert.ok(keyWalk > 0.5, 'the keys move you: ' + keyWalk);
    await pickMode(g, 'tdm', true);
    assert.equal((await where(g)).mode, 'tdm');
    // Plugged in again with the trigger still held: nothing fires until it is pressed anew
    const held = await evaluate(() => game.weapons[game.activeWeapon].ammo);
    await evaluate(() => { __press(7, true); __plug(true); });
    await frames(8);
    assert.equal(await evaluate(() => game.weapons[game.activeWeapon].ammo), held, 'a trigger held through the reconnect does not fire');
    await evaluate(() => __press(7, false));
    await frames(3);
    out.reconnect = { paused: true, ammoWhileUnplugged: unplugged.ammo, keyboardWalked: keyWalk };

    // The five added modes, started from MODES; each plays for real for some seconds, then is taken to its result
    const modes = {};
    const run = async (name, ms) => {
        if ((await where(g)).match) await toLive(g);
        // Team deathmatch is one round on a five-minute clock of real time, which slow frames use up: it is held
        if (name === 'tdm') await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });
        await frames(3);
        const at = await where(g);
        assert.equal(at.mode, name, JSON.stringify(at));
        const m = modes[name] = { bots: await play(g, ms) };
        assert.ok(m.bots.moved > 0, name + ' bots move: ' + JSON.stringify(m.bots));
        await shot(g, `5-${name}`);
        return m;
    };
    const tdm = await run('tdm', 6000);
    tdm.shot = await fireUp(g);
    assert.ok(tdm.shot.after < tdm.shot.before, 'the pad fires after the reconnect: ' + JSON.stringify(tdm.shot));
    // The mode list scrolls, with BACK pinned over its foot: the D-pad still goes down it one card a press
    await tap(g, 'MENU');
    await choose(g, '[data-act="modes"]');
    await go(g, '[data-mode="wave"]');
    const listed = await evaluate(() => [...document.querySelectorAll('#main-menu .mm-view[data-view="modes"] > .mm-btn')].map((b) => b.dataset.mode || b.dataset.act));
    const focused = () => evaluate(() => { const f = gamepadController.navFocus; return f && (f.dataset.mode || f.dataset.act); });
    const trail = [await focused()];
    for (let i = 1; i < listed.length; i++) { await tap(g, 'DOWN'); trail.push(await focused()); }
    assert.deepEqual(trail, listed);
    out.modeList = trail.length;
    await tap(g, 'A');   // BACK
    await tap(g, 'MENU');
    await until(g, () => !mainMenu.open);
    for (const name of ['gungame', 'elim', 'duel', 'retakes']) {
        await pickMode(g, name, false);
        await run(name, 6000);
    }
    // One of them to its end and result card, by the game's own damage path
    await pickMode(g, 'duel', false);
    for (let i = 0; i < 12 && !(await resultCard(g)); i++) {
        await toLive(g);
        await winLive(g);
        await toBuy(g);
    }
    await until(g, () => { const el = document.getElementById('v30-md-result'); return el && el.classList.contains('visible'); });
    modes.duel.result = (await resultCard(g)).slice(0, 80);
    await shot(g, '5-duel-result');
    await tap(g, 'B');
    await frames(3);
    out.modes = modes;
    await evaluate(() => { if (!mainMenu.open) mainMenu.show('pause'); mainMenu.setView('main'); });
    await frames(3);

    // A custom game and a training drill, from MODES
    await choose(g, '[data-act="modes"]');
    await choose(g, '#main-menu [data-act="custom"]');
    await choose(g, '#main-menu [data-a="new"][data-v="clutch"]');
    await choose(g, '#main-menu [data-a="play"]');
    await until(g, () => !!V30.scenario.active() && !mainMenu.open);
    await toLive(g);
    await play(g, 3000);
    out.custom = await evaluate(() => ({ label: V30.scenario.active().label, mode: currentModeId(), enemies: enemyObjects.filter((e) => e.isActive && !e.hit).length }));
    await shot(g, '5-custom');
    await evaluate(() => V30.scenario.exit());
    await frames(3);
    await evaluate(() => { if (!mainMenu.open) mainMenu.show('pause'); mainMenu.setView('main'); });
    await frames(3);
    await choose(g, '[data-act="modes"]');
    await choose(g, '#main-menu [data-act="training"]');
    await tap(g, 'RB');   // the DRILLS tab
    await choose(g, '#main-menu [data-tr="start"][data-v="flick"]');
    await until(g, () => aimTrainer.active && !mainMenu.open);
    await evaluate(() => { aimTrainer.countdown = 0; });   // the 3 s count in, cut short
    await until(g, () => aimTrainer.state === 'live');
    await fire(g);
    await frames(5);
    await shot(g, '5-training');
    await evaluate(() => { aimTrainer.t = 999; });
    await until(g, () => aimTrainer.state === 'done');
    out.training = await evaluate(() => ({ mode: currentModeId(), drill: aimTrainer.drill, state: aimTrainer.state }));
    await evaluate(() => { tacticalDirector.setGameMode('wave'); mainMenu.show('pause'); mainMenu.setView('main'); });
    await frames(3);

    // Spectating: the broadcast desk
    await choose(g, '[data-act="broadcast"]');
    await choose(g, '[data-bc="watch"]');
    await until(g, () => matchMode.active && V25.ai.v30.state().spectator);
    await frames(3);
    if (await evaluate(() => !!document.querySelector('.v30-bc-go'))) {
        await until(g, () => !!(gamepadController.navFocus && gamepadController.navFocus.classList.contains('v30-bc-go'))).catch(() => {});
        await choose(g, '.v30-bc-go');
    }
    await frames(5);
    await toLive(g);
    const watched = await play(g, 6000);
    out.broadcast = Object.assign({ watching: await evaluate(() => V30.broadcast.watching()) }, watched);
    assert.ok(watched.moved > 0);
    await shot(g, '5-spectate-broadcast');
    // Spectating through the Squad AI setting, then the same mode with Squad AI off
    await evaluate(() => { tacticalDirector.setGameMode('wave'); });
    const squadSetting = async (value) => {
        await evaluate(() => { if (!mainMenu.open) mainMenu.show('pause'); mainMenu.setView('main'); });
        await frames(2);
        await page.click('#main-menu [data-act="settings"]');
        await page.evaluate((v) => document.querySelector(`#setting-ai-squad-pills [data-aisquad="${v}"]`).click(), value);
        await evaluate(() => settingsManager.toggleSettings(false));
        await frames(2);
        assert.equal(await evaluate(() => game.userSettings.aiSquad), value);
    };
    await squadSetting('spectate');
    await choose(g, '[data-act="modes"]');
    await choose(g, '[data-mode="match"]');
    await choose(g, '#main-menu [data-act="play"]');
    await until(g, () => matchMode.active && !mainMenu.open);
    await toLive(g);
    const spec = await play(g, 5000);
    out.squadSpectate = Object.assign(await where(g), spec);
    assert.equal(out.squadSpectate.watching, true);
    assert.ok(spec.moved > 0);
    await shot(g, '5-spectate-squad');
    await evaluate(() => { tacticalDirector.setGameMode('wave'); });
    await squadSetting('off');
    await choose(g, '[data-act="modes"]');
    await choose(g, '[data-mode="match"]');
    await choose(g, '#main-menu [data-act="play"]');
    await until(g, () => matchMode.active && !mainMenu.open);
    await toLive(g);
    const walked = await walk(g);
    const off = await play(g, 5000);
    out.aiOff = Object.assign(await where(g), off, { walked });
    assert.equal(out.aiOff.squad, false, 'no squad AI');
    assert.equal(await evaluate(() => V30.aimind.active()), false);
    assert.ok(off.moved > 0, 'the plain bots still play');
    await shot(g, '5-ai-off');

    const [programs, watermark] = await programState(page);
    out.programs = [programs, watermark];
    report(5, out);
    assert.equal(programs, watermark, 'no shader is compiled after warm-up');
    assert.deepEqual(errors, []);
});
