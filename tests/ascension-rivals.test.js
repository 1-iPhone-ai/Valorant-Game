// Ascension rivals (V3.0 blocks CAREER and HQ, reading AIMIND): the rival who has worked you out is on screen before
// the match and after it, so it can be beaten. Real fixtures: the spike goes down where the test says (the game's own
// plant state), the opponents' own memory and plans do the rest, and the match ends through the game's result path.
// SHOT_DIR=<dir> saves screenshots of the screens it walks through.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { bootStandIn: boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const VIEW = { width: 1280, height: 720 };

// A scripted controller, the game stepped on a fixed clock with seeded Math.random, and the shortcuts around a match
const HELPERS = () => {
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: () => Promise.resolve('complete') } };
    navigator.getGamepads = () => [pad, null, null, null];
    window.__tap = (i) => new Promise((done) => {
        const poll = gamepadController.poll;
        gamepadController.poll = function (delta, now) {
            gamepadController.poll = poll;
            pad.buttons[i].pressed = true; pad.buttons[i].value = 1;
            try { poll.call(this, delta, now); } finally { pad.buttons[i].pressed = false; pad.buttons[i].value = 0; done(); }
        };
    });
    window.__run = (fn) => {
        const realPerf = performance.now.bind(performance), realDate = Date.now, realRandom = Math.random;
        const T0 = Math.max(window.__end || 0, 1e7) + 1000;
        let el = 0, seed = 20221, tick = 0;
        performance.now = () => T0 + el;
        Date.now = () => 1.7e12 + T0 + el;
        Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
        simClock = gameClock = gameTime = T0;
        const step = (secs, done) => {
            for (let k = 0; k < Math.round(secs * 60); k++) {
                el += SIM_DT * 1000; simClock += SIM_DT * 1000; gameClock += SIM_DT * 1000; gameTime = gameClock;
                game.health = 100;
                stepSimulation(SIM_DT, simClock);
                const now = performance.now();
                if (tick++ % 3 === 0) { runActorEvents(now); updatePooledEffects(now); agentSystem.updateRender(simClock, gameNow(), SIM_DT * 3); }
                tacticalDirector.update(SIM_DT, now);
                if (replayDirector.busy && replayDirector.busy()) replayDirector.stop();
                if (done && done(k)) return true;
            }
            return false;
        };
        try { return fn(step); } finally { window.__end = T0 + el; performance.now = realPerf; Date.now = realDate; Math.random = realRandom; }
    };
    // One round with your side attacking: the spike goes down at the site, then the round is ended (the score is held
    // at nil so the match never runs out). Returns the round's number
    window.__attack = (step, site) => {
        const live = () => { if (matchMode.phase === 'buy') matchMode.phaseEndsAt = performance.now(); step(40, () => matchMode.phase === 'live'); };
        const next = () => { matchMode.us = matchMode.them = 0; matchMode.endRound(true, 'TEST', performance.now()); step(30, () => matchMode.phase === 'buy'); };
        for (let i = 0; i < 30 && V25.ai.v30.sideOf('blue') !== 'attack'; i++) { live(); next(); }
        live();
        const n = matchMode.round, td = tacticalDirector;
        td.activeSpikeSiteKey = site; td.activeSpikeSitePos.copy(td.spikeSites[site].pos);
        td.spikeState = 'planted'; td.spikeDetonateDurationMs = 40000; td.spikeDetonateAt = performance.now() + 40000;
        step(0.5);
        next();
        return n;
    };
    // The match ends with this score, through the game's own result path
    window.__finish = (us, them) => { matchMode.round = us + them; matchMode.us = us; matchMode.them = them; matchMode.finish(performance.now()); };
    window.__play = (us, them) => { const r = V30.career.playFixture(); if (!r.ok || r.applied) return r; __finish(us, them); tacticalDirector.setGameMode('wave'); return r; };
    // Signed to a club outright, past the trial
    window.__signed = (opts, contract) => {
        localStorage.clear();
        const cr = V30.career;
        cr.create(Object.assign({ slot: 1, overwrite: true, name: 'Vee', path: 'player', region: 'north', seed: 21 }, opts));
        cr.accept(cr.offers()[1].id);
        cr.mutate((c) => Object.assign(c, { status: 'active', trialLeft: 0 }) && Object.assign(c.contract, { role: 'starter', until: 3, guarantee: 99 }, contract), 'test');
    };
};

// Progress on a slow machine (software rendering): which step a timed-out run had reached
const note = (what) => console.log(`# rivals ${new Date().toISOString().slice(11, 19)} ${what}`);
const shot = async (g, name) => {
    if (!process.env.SHOT_DIR) return;
    await g.frames(3);
    await g.page.screenshot({ path: path.join(process.env.SHOT_DIR, `rivals-${name}.png`), timeout: 120000 });
};
const ready = async (g) => {
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    await g.frames(3);
};
const open = async () => {
    const g = await boot({ file: GAME, quality: 'low', menu: true, viewport: VIEW, initScript: HELPERS });
    g.page.setDefaultTimeout(180000);
    await ready(g);
    return g;
};
// The headquarters on screen, as from the start menu (V30.hq.open alone only picks the view)
const hqText = (g, page, selector = '.v30-hq') => g.evaluate(({ page, selector }) => {
    if (!mainMenu.open) mainMenu.show();
    V30.hq.open(page);
    const el = document.querySelector(selector);
    return el ? el.textContent : null;
}, { page, selector });

// The next direction from the focused control to a target: a shortest path over the game's own spatial rule
function route({ selector, keyboard }) {
    const gc = gamepadController, root = gc.menuRoot(), target = root && root.querySelector(selector);
    if (!target) return { missing: true };
    const items = gc.focusables(root), at = keyboard ? document.activeElement : gc.navFocus;
    if (at === target) return { done: true };
    if (!items.includes(at)) return { dir: 'DOWN' };
    const rects = items.map((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    const next = (i, dx, dy) => {
        let best = -1, score = Infinity;
        rects.forEach((b, j) => {
            const vx = b.x - rects[i].x, vy = b.y - rects[i].y, along = vx * dx + vy * dy;
            if (j === i || along <= 4) return;
            const s = along + Math.abs(vx * dy - vy * dx) * 2.5;
            if (s < score) { score = s; best = j; }
        });
        return best;
    };
    const DIRS = [['DOWN', 0, 1], ['UP', 0, -1], ['RIGHT', 1, 0], ['LEFT', -1, 0]];
    const start = items.indexOf(at), goal = items.indexOf(target), from = new Map([[start, null]]), queue = [start];
    while (queue.length) {
        const i = queue.shift();
        for (const [name, dx, dy] of DIRS) { const j = next(i, dx, dy); if (j >= 0 && !from.has(j)) { from.set(j, { i, name }); queue.push(j); } }
    }
    if (!from.has(goal)) return { unreachable: true };
    let j = goal;
    while (from.get(j).i !== start) j = from.get(j).i;
    return { dir: from.get(j).name };
}
const PAD = { A: 0, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
// Moves to a control with the D-pad (or the arrow keys) alone and presses it
async function press(g, selector, keyboard = false) {
    const trail = [];
    for (let i = 0; i < 60; i++) {
        const step = await g.evaluate(route, { selector, keyboard });
        if (step.done) break;
        assert.ok(step.dir, `no way to ${selector}: ${JSON.stringify(step)} (${trail.join(' ')})`);
        trail.push(step.dir);
        if (keyboard) await g.page.keyboard.press('Arrow' + step.dir[0] + step.dir.slice(1).toLowerCase());
        else await g.evaluate((i) => window.__tap(i), PAD[step.dir]);
        await g.frames(1);
    }
    if (keyboard) await g.page.keyboard.press('Enter'); else await g.evaluate(() => window.__tap(0));
    await g.frames(2);
}
// No control a D-pad cannot reach, no two with one focus key, nothing wider than the window
const audit = async (g, label) => assert.deepEqual(await g.evaluate(() => {
    const gc = gamepadController, root = gc.menuRoot(), items = gc.focusables(root), v = document.querySelector('.v30-hq');
    const centre = items.map((el) => { const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    const seen = new Set([0]), queue = [0];
    while (queue.length) {
        const i = queue.shift();
        for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
            let best = -1, score = Infinity;
            centre.forEach((b, j) => {
                const vx = b.x - centre[i].x, vy = b.y - centre[i].y, along = vx * dx + vy * dy;
                if (j === i || along <= 4) return;
                const s = along + Math.abs(vx * dy - vy * dx) * 2.5;
                if (s < score) { score = s; best = j; }
            });
            if (best >= 0 && !seen.has(best)) { seen.add(best); queue.push(best); }
        }
    }
    const keys = items.map((el) => el.dataset.k).filter(Boolean), side = document.querySelector('#main-menu .mm-side');
    return {
        unreachable: items.filter((el, i) => !seen.has(i)).map((el) => el.dataset.k || el.textContent),
        duplicates: keys.filter((x, i) => keys.indexOf(x) !== i),
        wide: Array.from(v.querySelectorAll('*')).filter((el) => { const b = el.getBoundingClientRect(); return b.width && (b.right > innerWidth + 1 || b.left < -1); }).map((el) => el.className || el.tagName),
        sideways: side.scrollWidth - side.clientWidth
    };
}), { unreachable: [], duplicates: [], wide: [], sideways: 0 }, label);

const brief = (g) => g.evaluate(() => {
    const el = document.getElementById('v30-cr-brief');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { text: el.textContent, bottom: r.bottom, middle: innerHeight / 2 };
});

// A teammate's radio line and the playbook box stay readable while the brief is up
const clearOfBrief = async (g, label) => {
    await g.frames(3);
    assert.deepEqual(await g.evaluate((label) => {
        // said in the step that measures it: a line stays up for 5 s, which three slow frames can outlast
        V30.comms.say({ who: 'Ember', text: `Save it: I cannot buy this round (${label}).`, priority: 3, public: true });
        const b = document.getElementById('v30-cr-brief').getBoundingClientRect();
        return ['#v30-captions .v30-line', '#v30-play'].map((s) => {
            const r = document.querySelector(s).getBoundingClientRect();
            return r.width === 0 ? `${s} not shown` : (r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom ? `${s} under the brief` : null);
        }).filter(Boolean);
    }, label), [], label);
};

test('The rival who saw you hit A says so before the rematch, and the report says when you beat their read', { timeout: 1500000 }, async () => {
    const g = await open();
    note('open');
    const first = await g.evaluate(() => {
        game.userSettings.aiSquad = 'on'; game.userSettings.aiSkill = 'advanced';
        V25.ai.dev.setSeed(31);
        __signed({});
        const fx = V30.career.nextFixture();
        return { opp: fx.opponent.id, tag: fx.opponent.tag, met: V30.career.rivalRead(fx.opponent.id, fx.map).met, note: fx.rivalNote, lineup: fx.lineup.map((x) => x.habits), played: V30.career.playFixture() };
    });
    assert.ok(first.played.ok, JSON.stringify(first));
    assert.deepEqual([first.met, first.note], [0, null], 'nothing to say before the first meeting');
    assert.equal(first.lineup.length, 4);
    assert.ok(first.lineup.flat().length > 0, 'teammates are described: ' + JSON.stringify(first.lineup));
    await g.frames(3);
    const met = await g.evaluate(() => __run((step) => [__attack(step, 'A'), __attack(step, 'A')]));
    assert.equal(met.length, 2);
    note('first meeting played');
    const after = await g.evaluate(() => { __finish(7, 3); tacticalDirector.setGameMode('wave'); return V30.career.lastResult().reads; });
    assert.ok(Array.isArray(after), 'the match kept a record of their reads, even an empty one');

    // On to the return fixture (the weeks between are played straight to a result)
    const next = await g.evaluate((opp) => {
        const cr = V30.career;
        for (let i = 0; i < 20 && !(cr.nextFixture() && cr.nextFixture().opponent.id === opp); i++) { if (cr.nextFixture()) __play(7, 2); else cr.advance(); }
        const fx = cr.nextFixture();
        return fx && { opp: fx.opponent.id, map: fx.map, read: cr.rivalRead(opp, fx.map), note: fx.rivalNote, notes: fx.notes, money: cr.summary().money };
    }, first.opp);
    note('at the return fixture ' + JSON.stringify(next && next.read));
    assert.ok(next && next.opp === first.opp, 'they are met again: ' + JSON.stringify(next));
    assert.match(next.read.headline, /They have seen you hit A twice; expect A-heavy holds\./);
    assert.ok(next.read.seen.some((l) => /Their defenders saw you attack A twice/.test(l)), JSON.stringify(next.read.seen));
    assert.ok(next.note.startsWith(first.tag) && next.notes.includes(next.note), 'the brief carries it: ' + next.note);

    // The headquarters: the card, the habits in both lineups, the report to buy
    let home = await hqText(g, 'home', '.hq-next');
    assert.match(home, /SCOUTING/);
    assert.match(home, /They have seen you hit A twice; expect A-heavy holds\./);
    assert.match(home, /Only what their side saw/);
    const habits = await g.evaluate(() => ({ mine: document.querySelectorAll('.hq-table .hq-habit').length, theirs: document.querySelector('.hq-opp').textContent }));
    assert.equal(habits.mine, 4, 'each teammate has habits in the lineup');
    assert.match(habits.theirs, /aggressive|passive|patient|impatient|takes risks|cautious|lurks|holds tight angles|uses utility early|adapts fast|no strong habit/);
    await shot(g, '01-scouting');
    assert.ok(next.money >= 400, 'a few weeks of wages pay for a report: ' + next.money);
    await press(g, '[data-a="buyreport"]');
    const bought = await g.evaluate(() => ({ money: V30.career.summary().money, again: V30.career.buyReport().reason, rows: document.querySelectorAll('.hq-report-table tbody tr').length,
        card: document.querySelector('.hq-next').textContent, button: !!document.querySelector('[data-a="buyreport"]'), line: V30.career.nextFixture().report, errors: V30.career.validate(V30.career.active()) }));
    assert.deepEqual([bought.money, bought.again, bought.rows, bought.button, bought.errors], [next.money - 400, 'already-bought', 5, false, []]);
    assert.match(bought.card, /FULL REPORT.*two hits on one site/s);
    assert.match(bought.card, /IN A ROUND/);
    assert.match(bought.line, /^Report: /);
    // The focus stays with the report: a second press folds it away, it does not start the match
    // (a pixel of slack: a scroll position is rounded, and fonts differ between runners)
    const focused = await g.evaluate(() => { const el = gamepadController.navFocus, r = el.getBoundingClientRect(); return { key: el.dataset.k, top: r.top, bottom: r.bottom, height: innerHeight }; });
    assert.equal(focused.key, 'report:');
    assert.ok(focused.top >= -1 && focused.bottom <= focused.height + 1, `the focused report button is in view: ${JSON.stringify(focused)}`);
    const fold = async () => { await g.evaluate(() => window.__tap(0)); await g.frames(2); return g.evaluate(() => [matchMode.active, !!document.querySelector('.hq-report-table'), gamepadController.navFocus.dataset.k]); };
    assert.deepEqual(await fold(), [false, false, 'report:']);
    assert.deepEqual(await fold(), [false, true, 'report:']);
    await audit(g, 'home with the full report');
    note('report bought');
    await shot(g, '02-report');

    // The rematch: the brief, then one attack into their stack and one away from it
    const played = await g.evaluate(() => {
        V25.ai.dev.setSeed(77);
        const later = window.setTimeout;   // the card's own expiry is kept, to be run below
        window.setTimeout = function (fn, ms) {
            const id = later.apply(window, arguments);
            if (ms === 45000) window.__briefExpiry = () => { clearTimeout(id); fn(); };
            return id;
        };
        try { return V30.career.playFixture(); } finally { window.setTimeout = later; }
    });
    assert.ok(played.ok, JSON.stringify(played));
    await g.evaluate(() => { matchMode.phaseEndsAt = performance.now() + 600000; });
    await g.frames(3);
    // Its 45 s run on while the first buy phase is held (a pause, or a slow machine's frames): the card stays for that phase
    assert.equal(await g.evaluate(() => { window.__briefExpiry(); return matchMode.phase; }), 'buy');
    const card = await brief(g);
    assert.match(card.text, /They have seen you hit A twice; expect A-heavy holds\./);
    assert.match(card.text, /Report: /);
    assert.match(card.text, /YOUR SIDE/);
    await shot(g, '03-brief');
    assert.ok(card.bottom < card.middle, `the brief stays above the crosshair: ${card.bottom} of ${card.middle}`);
    await clearOfBrief(g, '1280x720');
    await g.page.setViewportSize({ width: 900, height: 600 });
    await g.frames(3);
    // with a line in the kill feed, as in a fixture's first seconds: the card is narrowest (and so tallest) then. A line is
    // up for under 5 s, which a few slow frames outlast: it is posted, the HUD laid out and the card measured in one step
    const small = await g.evaluate(() => {
        addCustomKillFeedMessage('[MATCH] First to 7 rounds. You attack first; sides swap after round 6.');
        hudScale.fitTopBar();
        const r = document.getElementById('v30-cr-brief').getBoundingClientRect();
        return { bottom: r.bottom, middle: innerHeight / 2, fed: !!document.querySelector('#kill-feed .kill-message') };
    });
    assert.equal(small.fed, true, 'the card is measured with a line in the kill feed');
    await shot(g, '03-brief-small');
    assert.ok(small.bottom < small.middle, `and on a small screen: ${small.bottom} of ${small.middle}`);
    await clearOfBrief(g, '900x600');
    await g.page.setViewportSize(VIEW);
    await g.frames(3);
    note('brief read');
    const rounds = await g.evaluate(() => __run((step) => [__attack(step, 'A'), __attack(step, 'B')]));
    note('rematch rounds ' + JSON.stringify(rounds));
    const kept = await g.evaluate(() => V30.store.loadLive(V30.career.slot()).facts.reads);
    const result = await g.evaluate(() => {
        __finish(7, 4);
        return { reads: V30.career.lastResult().reads, screen: (document.querySelector('.match-result-card .hq-reads') || {}).textContent || '' };
    });
    note('result ' + JSON.stringify(result.reads));
    await shot(g, '04-result');
    const stacked = result.reads.filter((x) => x.k === 'stack');
    assert.deepEqual(stacked.map((x) => [x.r, x.s, x.to]), [[rounds[0], 'A', 'A'], [rounds[1], 'A', 'B']], 'their reads and where you went: ' + JSON.stringify(result.reads));
    assert.deepEqual(kept, result.reads, 'a resumed match would still know them');
    assert.match(result.screen, /THEIR READ/);
    const used = Array.from(new Set(result.reads.map((x) => x.r))).sort((a, b) => a - b);
    assert.ok(used.includes(rounds[0]) && used.includes(rounds[1]));
    assert.match(result.screen, new RegExp(`Used against you in rounds ${used.join(', ')}\\. You beat it in round ${rounds[1]}\\.`));
    assert.match(result.screen, new RegExp(`R${rounds[0]} they stacked A on what they had seen\\. You hit A into it: round won\\.`));
    assert.match(result.screen, new RegExp(`R${rounds[1]} they stacked A on what they had seen\\. You hit B instead, away from the stack: round won\\.`));

    // It survives a reload, and the record shows what each rival has read
    await g.evaluate(() => tacticalDirector.setGameMode('wave'));
    await g.page.reload();
    await g.page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0 && V26.competitive.state().booted, null, { timeout: 180000 });
    await g.evaluate(() => setQualitySettings('low'));
    await g.frames(6);
    await g.evaluate(() => V30.career.load(1));
    home = await hqText(g, 'home');
    assert.match(home, /THEIR READ/);
    const record = await hqText(g, 'record');
    assert.match(record, /WHAT THEY HAVE READ/);
    assert.match(record, /hits: A \d+ times/);
    await audit(g, 'record with rivals');
    await shot(g, '05-record');
    assert.deepEqual(g.errors, []);
});

test('Hitting away from their stack and losing is not called beating it; a resume that never carried reads claims none', { timeout: 900000 }, async () => {
    const g = await open();
    const worded = await g.evaluate(() => {
        __signed({ region: 'north', seed: 8 });
        __play(3, 7);
        V30.career.mutate((c) => { c.lastResult.reads = [{ r: 1, k: 'stack', s: 'A', to: 'B', won: false }]; }, 'test');
        if (!mainMenu.open) mainMenu.show();
        V30.hq.open('home');
        return document.querySelector('.v30-hq .hq-reads').textContent;
    });
    assert.match(worded, /You hit away from their stack in round 1, but lost\./);
    assert.doesNotMatch(worded, /beat it/);

    // A checkpoint as an earlier build left it: rounds on the board, nothing about reads
    const played = await g.evaluate(() => V30.career.playFixture());
    assert.ok(played.ok, JSON.stringify(played));
    await g.frames(3);
    const resumed = await g.evaluate(() => {
        const st = V30.store, slot = V30.career.slot(), cp = st.loadLive(slot);
        const fresh = Array.isArray(cp.facts.reads);
        tacticalDirector.setGameMode('wave');   // left before a round was played: the checkpoint is put back below
        delete cp.facts.reads;
        Object.assign(cp, { round: 3, us: 1, them: 1 });
        st.saveLive(slot, cp);
        V30.career.load(slot);
        return { fresh, play: V30.career.playFixture() };
    });
    assert.equal(resumed.fresh, true, 'a fixture carries their reads from its first round');
    assert.equal(resumed.play.resumedFrom, 3, JSON.stringify(resumed.play));
    await g.frames(3);
    const after = await g.evaluate(() => {
        __run((step) => __attack(step, 'A'));
        __finish(7, 2);
        return { reads: V30.career.lastResult().reads, block: !!document.querySelector('.match-result-card .hq-reads') };
    });
    assert.deepEqual(after, { reads: null, block: false });
    assert.deepEqual(g.errors, []);
});

test('A transfer asked for in the season\'s last week is still on the table when the season ends', { timeout: 900000 }, async () => {
    const g = await open();
    const season = await g.evaluate(() => {
        __signed({ region: 'coast', seed: 33 });
        const cr = V30.career, out = {};
        for (let i = 0; i < 20 && cr.summary().week <= 10; i++) { if (cr.nextFixture()) __play(1, 7); else cr.advance(); }
        for (let i = 0; i < 8 && cr.summary().week < 15 && cr.summary().status === 'active'; i++) { cr.requestTransfer(); cr.advance(); }
        out.week = [cr.summary().week, cr.summary().status];
        out.asked = cr.requestTransfer().ok;
        cr.advance();
        out.status = cr.summary().status;
        out.offers = cr.offers().map((o) => [o.kind, o.teamId]);
        out.own = cr.summary().team && cr.summary().team.id;
        out.errors = cr.validate(cr.active());
        return out;
    });
    assert.deepEqual(season.week, [15, 'active']);
    assert.equal(season.asked, true);
    assert.equal(season.status, 'offseason');
    const others = season.offers.filter(([kind, team]) => kind === 'transfer' && team !== season.own);
    assert.ok(others.length >= 2, 'the clubs asked for are still there: ' + JSON.stringify(season.offers));
    assert.equal(new Set(season.offers.map((o) => o[1])).size, season.offers.length, 'one offer a club');
    assert.deepEqual(season.errors, []);
    assert.deepEqual(g.errors, []);
});

test('The scouting report is not sold without the money for it, and training says what it changes', { timeout: 600000 }, async () => {
    const g = await open();
    const money = await g.evaluate(() => {
        __signed({ region: 'north', seed: 3 });
        const cr = V30.career;
        cr.mutate((c) => { c.money = 100; }, 'test');
        if (!mainMenu.open) mainMenu.show();
        V30.hq.open('contract');
        const out = { training: document.querySelector('.v30-hq').textContent };
        V30.hq.open('home');
        const button = document.querySelector('[data-a="buyreport"]');
        out.button = button ? button.disabled : 'no button';
        out.poor = cr.buyReport && cr.buyReport().reason;
        return out;
    });
    assert.match(money.training, /It changes nothing in a match you play/);
    assert.deepEqual([money.button, money.poor], [true, 'money']);
    assert.deepEqual(g.errors, []);
});

test('Who you played with is still there with no team, and after you stop', { timeout: 600000 }, async () => {
    const g = await open();
    const left = await g.evaluate(() => {
        localStorage.clear();
        const cr = V30.career, out = {};
        cr.create({ slot: 1, overwrite: true, name: 'Uma', path: 'player', region: 'north', seed: 5 });
        cr.accept(cr.offers()[1].id);
        __play(4, 1);
        __play(1, 4);
        for (const o of cr.offers()) cr.decline(o.id);
        const names = cr.relations().map((r) => r.name);
        const listed = () => { const el = document.querySelector('.hq-rels'); return !!el && names.every((n) => el.textContent.includes(n)); };
        if (!mainMenu.open) mainMenu.show();
        V30.hq.open('squad');
        out.unsigned = [cr.summary().status, cr.rosterFor().length, names.length > 0, listed()];
        cr.retire();
        V30.hq.open('squad');
        out.retired = [cr.summary().status, listed()];
        return out;
    });
    assert.deepEqual(left.unsigned, ['unsigned', 0, true, true]);
    assert.deepEqual(left.retired, ['retired', true]);
    assert.deepEqual(g.errors, []);
});

test('A manager sees the habits of a player once that player is scouted', { timeout: 600000 }, async () => {
    const g = await open();
    const market = await g.evaluate(() => {
        localStorage.clear();
        const cr = V30.career;
        cr.create({ slot: 1, overwrite: true, name: 'Boss', path: 'coach', region: 'north', seed: 4, org: { name: 'PALE TIDE', tag: 'PTI', color: '#22c55e', accent: '#14532d', emblem: 'wave' } });
        if (!mainMenu.open) mainMenu.show();
        V30.hq.open('market');
        const row = () => Array.from(document.querySelectorAll('.v30-hq tbody tr')).find((r) => r.querySelector('[data-a="scout"]'));
        const habit = (r) => (r.querySelector('.hq-habit') || {}).textContent || null;
        const id = row().querySelector('[data-a="scout"]').dataset.v, out = { before: habit(row()) };
        out.scout = cr.scout(id).ok;
        V30.hq.open('market');
        out.after = habit(document.querySelector(`[data-a="scout"][data-v="${id}"]`).closest('tr'));
        out.words = cr.scoutReport(id).habits;
        return out;
    });
    assert.equal(market.before, 'habits unknown: scout them');
    assert.equal(market.scout, true);
    assert.equal(market.after, market.words.join(', ') || 'no strong habit');
    assert.deepEqual(g.errors, []);
});
