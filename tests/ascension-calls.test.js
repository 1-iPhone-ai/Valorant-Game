// V3.0 Ascension: the call that won or lost the round, and practising it. One real career fixture is played with
// five calls (one lost, won rounds where the play went, never went and was called off), then reviewed: what the
// summary says, which calls the career counts, which rounds it keeps, what the debrief shows, and a retry of the
// lost round with the same people and the same call. The matches are played by the game's own engine; rounds are
// decided with the game's damage and round-end calls so the run stays short. A second, shorter match covers a saved
// play called in defence.
// SHOT_DIR=<dir> saves screenshots of the screens it walks through.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const VIEW = { width: 1280, height: 720 };
const SHOTS = process.env.SHOT_DIR || '';

async function shot(g, name) {
    if (!SHOTS) return;
    await g.frames(3);
    await g.page.screenshot({ path: path.join(SHOTS, `calls-${name}.png`), timeout: 120000 });
}
// No real pointer lock: nothing here aims with the mouse. While Chrome Headless Shell 158 holds one, its browser sends input
// without end, and the page is busy with what piled up during a slow frame for longer than the frame took. A stand-in keeps
// what the game sees of it: who holds the mouse, and pointerlockchange when that changes. Put in before the game's own
// script, so a reload has it too
function standInLock() {
    let held = null;
    const tell = () => setTimeout(() => document.dispatchEvent(new Event('pointerlockchange')), 0);
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => held });
    Element.prototype.requestPointerLock = function () { if (held !== this) { held = this; tell(); } return Promise.resolve(); };
    document.exitPointerLock = () => { if (held) { held = null; tell(); } };
}
const skipFrom = (g, phase) => g.evaluate((p) => {
    if (matchMode.phase !== p) return false;
    matchMode.phaseEndsAt = performance.now(); replayDirector.stop();
    return true;
}, phase);
// Where the match stands, for a wait that ran out: a pause, a clock moved on or a round that ran out before the wait looked
// shows here, and so does a page too busy to answer (how long it took, or that it did not within a minute)
function where(g) {
    const asked = Date.now();
    const late = new Promise((resolve) => setTimeout(resolve, 60000, 'the page did not answer in 60 s').unref());
    const state = g.evaluate(() => ({
        phase: matchMode.phase, round: matchMode.round, msLeft: Math.round(matchMode.phaseEndsAt - performance.now()),
        menu: mainMenu.open ? mainMenu.kind : null, held: !!V30.holdSim(), mouseHeld: !!document.pointerLockElement, frame: frameIndex
    }));
    return Promise.race([state.catch((e) => e.message), late])
        .then((s) => JSON.stringify({ state: s, answeredInS: Math.round((Date.now() - asked) / 1000), errors: g.errors.slice(0, 5) }));
}
async function toLive(g) {
    try {
        if (await skipFrom(g, 'post')) await g.frames(3);
        if (await skipFrom(g, 'buy')) await g.frames(3);
        await g.page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 120000 });
    } catch (e) {
        // (the cause keeps its own stack: whether frames() or the wait for the live round ran out)
        throw new Error(`no live round: ${await where(g)}`, { cause: e });
    }
}
// Every buy phase from here on waits for the test to end it (toLive). It is 15 s of wall clock, 8 s in a practice, and the
// pause before it 4.5 s: at a few seconds a frame both can pass between two steps
const holdBuys = (g) => g.evaluate(() => { V30.on('roundStart', ({ mode }) => { mode.phaseEndsAt = performance.now() + 600000; }); });
// The round in play is won through the game's damage path, as soon as it is live. before: your score ahead of the round,
// from a caller that has dealt the damage already
async function winNow(g, before) {
    if (before === undefined) before = await g.evaluate(() => matchMode.us);
    for (let i = 0; i < 12; i++) {
        if (await g.evaluate((b) => matchMode.us > b || matchMode.phase !== 'live', before)) break;
        await g.evaluate(() => { for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso'); });
        await g.frames(2);
    }
    assert.equal(await g.evaluate(() => matchMode.us), before + 1, 'the round is won');
}
// The play's line on the HUD once a round is over (recorded as it is drawn: the next round wipes it)
const watchSummary = (g) => g.evaluate(() => {
    window.__summaries = [];
    new MutationObserver(() => {
        const el = document.querySelector('#v30-play .v30-head');
        const text = el && !el.querySelector('b') ? el.textContent : '';
        if (text && window.__summaries[window.__summaries.length - 1] !== text) window.__summaries.push(text);
    }).observe(document.body, { childList: true, subtree: true });
});
async function summaryOf(g, count) {
    await g.page.waitForFunction((n) => window.__summaries.length >= n, count, { timeout: 60000, polling: 100 });
    return g.evaluate((n) => window.__summaries[n - 1], count);
}
// Who is in the squads, as the engine has them
const people = () => V25.ai.v30.state().actors.filter((a) => a.kind !== 'player').map((a) => ({
    team: a.team, name: a.name, agentId: a.agentId, playerId: a.playerId, pers: Object.assign({}, a.pers), skill: a.skillProfile ? Object.assign({}, a.skillProfile) : null,
    form: a.formMod, rank: a.rankStep, charges: ['c', 'q', 'e'].map((k) => (a.kit && a.kit[k] ? a.kit[k].charges : null))
})).sort((x, y) => (x.team + x.name).localeCompare(y.team + y.name));
const level = () => { const S = V25.ai.v30.state(), t = (side) => (S.devTiers && S.devTiers[side]) || S.tier; return { blue: t('blue'), red: t('red') }; };
// Everything a practice run must not change
const records = (g) => g.evaluate(async () => {
    const dump = (name) => new Promise((resolve) => {
        const req = indexedDB.open(name);
        req.onerror = () => resolve('unreadable');
        req.onsuccess = () => {
            const db = req.result, names = Array.from(db.objectStoreNames), out = {};
            if (!names.length) { db.close(); resolve(out); return; }
            const tx = db.transaction(names, 'readonly');
            for (const n of names) { const all = tx.objectStore(n).getAll(); all.onsuccess = () => { out[n] = JSON.stringify(all.result); }; }
            tx.oncomplete = () => { db.close(); resolve(out); };
        };
    });
    return {
        v26: JSON.stringify(V26.competitive.state(), (k, v) => (k === 'booted' ? undefined : v)),
        db: await dump('valorant_v26_ecosystem_db'),
        career: JSON.stringify(V30.career.active()),
        saves: Object.keys(localStorage).filter((k) => /ranked|progression|career|v26/i.test(k)).sort().map((k) => [k, localStorage.getItem(k)]),
        xp: JSON.stringify(progression.data || null)
    };
});

test('the calls of a fixture: what they are credited with, what the debrief finds, and the lost one practised again', { timeout: 1800000 }, async () => {
    const g = await boot({ file: GAME, quality: 'low', viewport: VIEW, menu: true, initScript: standInLock });
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    g.page.setDefaultTimeout(180000);
    const { page, frames, evaluate, errors } = g;
    await page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    await frames(3);
    await holdBuys(g);
    await evaluate(() => {
        V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
        V30.career.accept(V30.career.offers().find((o) => o.role === 'starter').id);
        V30.career.playFixture();
        matchMode.phaseEndsAt = performance.now() + 600000;   // the buy phase waits
    });
    await frames(4);
    await watchSummary(g);

    // ---- Round 1: a split whose go is given at the barriers, before anyone is in place; the round is lost -------
    const first = await evaluate(() => {
        for (const a of V25.ai.v30.state().blue) {   // nobody has any utility left: every part of the call is refused
            if (a.kind !== 'ally') continue;
            a.credits = 0;
            for (const s of ['c', 'q', 'e']) a.kit[s].charges = 0;
        }
        return [V30.playbook.call('split:A', {}), V30.playbook.go()];
    });
    assert.deepEqual(first.map((r) => r.ok), [true, true], JSON.stringify(first));
    // The squad is called back in the frame its armed go is given. The times the report and the debrief give further down
    // are counted from the round going live: at a few seconds a frame a call made later read well past their "0:0x"
    await evaluate(() => {
        const off = V30.on('frame', () => {
            const c = V30.playbook.current();
            if (!c || c.state !== 'go') return;
            off();
            window.__fellBack = V30.playbook.fallback().ok;
        });
    });
    await toLive(g);
    const cast = await evaluate(people), tiers = await evaluate(level);
    await page.waitForFunction(() => window.__fellBack !== undefined, null, { timeout: 60000, polling: 100 });
    assert.equal(await evaluate(() => window.__fellBack), true);
    // The line is on the HUD as the round ends, before any frame is drawn: one that comes late finds the next round begun
    const atOnce = await evaluate(() => {
        for (let i = 0; i < 6 && matchMode.phase === 'live'; i++) V25.ai.dev.fast(1000);
        if (matchMode.phase === 'live') matchMode.endRound(false, 'YOUR TEAM WAS ELIMINATED', performance.now());
        return (document.querySelector('#v30-play .v30-head') || {}).textContent;
    });
    const lost = await summaryOf(g, 1);
    assert.equal(atOnce, lost);
    // when that was depends on how soon after the go the runner got there: the report says the time the playbook noted
    const fellAt = await evaluate(() => V30.playbook.log(1).fallback.at);
    assert.equal(lost, `A SPLIT: Fell back at ${Math.floor(fellAt / 60)}:${String(Math.floor(fellAt % 60)).padStart(2, '0')}: you called it`);
    assert.doesNotMatch(lost, /worked|round won/);

    // ---- Round 2: the same call, but the round is won before the go ----------------------------------------------
    await skipFrom(g, 'post');
    await page.waitForFunction(() => matchMode.phase === 'buy' && matchMode.round === 2, null, { timeout: 120000 });
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 600000; V30.playbook.call('split:A', {}); });
    // The play's deadline runs on the round's clock. At a few seconds a frame it passed between the round going live and
    // the win, and the squad fell back: the round is won in a frame of the game's, once the play's own tick (every 100 ms)
    // has seen it live
    await evaluate(() => {
        let liveAt = 0;
        const off = V30.on('frame', ({ now }) => {
            if (matchMode.phase !== 'live') return;
            if (!liveAt) liveAt = now;
            if (now - liveAt < 250) return;
            off();
            window.__split = { us: matchMode.us, state: V30.playbook.current().state };
            for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso');
        });
        matchMode.phaseEndsAt = performance.now(); replayDirector.stop();
    });
    await page.waitForFunction(() => window.__split, null, { timeout: 120000, polling: 100 });
    const split = await evaluate(() => window.__split);
    assert.equal(split.state, 'setup', 'the split has not gone');
    await winNow(g, split.us);
    assert.equal(await summaryOf(g, 2), 'A SPLIT: never went, round won');

    // ---- Rounds 3 and 5: a play that goes at the barriers, and the round is won -----------------------------------
    const goes = async (round, id, name, arm) => {
        await skipFrom(g, 'post');
        await page.waitForFunction((n) => matchMode.phase === 'buy' && matchMode.round === n, round, { timeout: 120000 });
        const called = await evaluate(([id, arm]) => {
            matchMode.phaseEndsAt = performance.now() + 600000;
            const r = V30.playbook.call(id, {});
            if (arm) V30.playbook.go();
            return r.ok || r.reason;
        }, [id, arm]);
        assert.equal(called, true);
        await toLive(g);
        await page.waitForFunction(() => { const c = V30.playbook.current(); return c && c.state === 'go'; }, null, { timeout: 60000, polling: 100 })
            .catch(async () => assert.fail(`${name} did not go in round ${round}: ` + JSON.stringify(await evaluate((n) => {
                const c = V30.playbook.current(), log = V30.playbook.log(n);
                return { phase: matchMode.phase, round: matchMode.round, side: matchMode.side, menu: mainMenu.open,
                    state: c && c.state, events: log && log.events };
            }, round))));
        await winNow(g);
        assert.equal(await summaryOf(g, round), `${name}: went, round won`);
    };
    await goes(3, 'rush:A', 'A RUSH', false);

    // ---- Round 4: called, then called off; the round is won all the same ------------------------------------------
    await skipFrom(g, 'post');
    await page.waitForFunction(() => matchMode.phase === 'buy' && matchMode.round === 4, null, { timeout: 120000 });
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 600000; V30.playbook.call('split:A', {}); V30.playbook.cancel(); });
    await toLive(g);
    await winNow(g);
    assert.equal(await summaryOf(g, 4), 'A SPLIT: called off, round won');

    // ---- Round 5: the sides have swapped; a stack with your go, and the fixture is over, four to one --------------
    await goes(5, 'stack:A', 'A STACK', true);
    await skipFrom(g, 'post');
    await page.waitForFunction(() => matchMode.phase === 'over', null, { timeout: 60000 });
    await frames(3);

    // ---- What the career counts: only the calls that reached their go; the rounds they won are kept ---------------
    const done = await evaluate(() => ({ res: V30.career.lastResult(), kept: V30.career.moments(), panel: document.querySelector('.v30-cr-result').textContent }));
    assert.equal(done.res.calls, 5);
    assert.equal(done.res.callWins, 2, 'not the one that never went, nor the one called off');
    // 0.75 for each of the two rounds a call landed, over five rounds, and nothing for the three that did not (this line
    // read 0.45 while every order made was worth 0.25 whatever came of it, which was the fault)
    assert.equal(done.res.parts.leadership, 0.3);
    assert.deepEqual(done.res.moments.map((m) => [m.r, m.play, m.w, m.opp]), [[3, 'A RUSH', done.res.week, done.res.opponent.name], [5, 'A STACK', done.res.week, done.res.opponent.name]]);
    assert.deepEqual(done.kept.map((m) => [m.s, m.r, m.play]), [[done.res.season, 5, 'A STACK'], [done.res.season, 3, 'A RUSH']], 'newest first');
    assert.match(done.panel, /CALLS THAT WON ROUNDS: R3 A RUSH \(2-1\) · R5 A STACK \(4-1\)/);
    await shot(g, 'report');

    // ---- The debrief's order tab: every finding, and each group against the go -----------------------------------
    await page.click('#v30-db-open');
    await frames(4);
    await evaluate(() => V30.debrief.seekRound(0));
    await page.click('#v30-db [data-db="tab"][data-v="order"]');
    await frames(3);
    const order = await evaluate(() => ({
        heading: document.querySelector('#v30-db .db-broke h3').textContent,
        found: Array.from(document.querySelectorAll('#v30-db .db-find li')).map((l) => l.textContent),
        notes: V30.playbook.log(1).notes, groups: document.querySelector('#v30-db .db-groups').textContent,
        rows: document.querySelectorAll('#v30-db .db-groups tr').length
    }));
    assert.equal(order.heading, 'WHERE THE TIMING BROKE');
    assert.ok(order.notes.length >= 2, JSON.stringify(order.notes));
    for (const n of order.notes) assert.ok(order.found.includes(n), `"${n}" is shown: ${JSON.stringify(order.found)}`);
    assert.ok(order.found.some((t) => /^Went on your call at 0:00 with 0 of 4 in position/.test(t)), JSON.stringify(order.found));
    assert.ok(order.found.includes('Split went with neither group in position'), 'both groups were short, not only the main one: ' + JSON.stringify(order.found));
    assert.ok(order.found.some((t) => /^Fell back at 0:0\d: you called it$/.test(t)), JSON.stringify(order.found));
    assert.match(await evaluate(() => document.querySelector('#v30-db .db-broke').textContent), /The play fell back\./);
    assert.equal(order.rows, 3, 'a heading and two groups');
    assert.match(order.groups, /ARRIVAL \/ THE GO[\s\S]*0 of 2 in place[\s\S]*\d+ m short/);
    await shot(g, 'broke');
    await evaluate(() => V30.debrief.seekRound(1));
    await frames(3);
    assert.match(await evaluate(() => document.querySelector('#v30-db .db-broke').textContent), /The play never went\./);

    // ---- Practise round 1 again with the same call ---------------------------------------------------------------
    await evaluate(() => V30.debrief.seekRound(0));
    await page.click('#v30-db [data-db="tab"][data-v="retry"]');
    await frames(3);
    const offered = await evaluate(() => {
        const d = V30.debrief.retryDef(0, 'start', undefined, { call: true });
        const who = (team, list) => list.map((m) => ({ team, name: m.displayName, charges: m.charges }));
        return { button: document.querySelector('#v30-db [data-db="retry"][data-call]').textContent, buy: d.def.buySeconds,
            recorded: who('blue', d.cast.blue.slice(1)).concat(who('red', d.cast.red)), text: document.querySelector('#v30-db .db-body').textContent };
    });
    assert.equal(offered.button, 'Retry with the same call: A SPLIT');
    assert.equal(offered.buy, 8, 'a short buy phase');
    assert.match(offered.text, /Teammates and opponents are the same players, with the skill, difficulty and tendencies they had/);
    assert.match(offered.text, /A SPLIT is called for you in a short buy phase \(8 s\), as in the match\. Your go at the barriers is armed\./);
    // The charges kept in the recording are the ones at the first live moment: what the engine showed a few frames
    // later can only be lower (a play's utility may be thrown by then)
    assert.equal(offered.recorded.length, cast.length);
    const recorded = cast.map((p) => offered.recorded.find((m) => m.team === p.team && m.name === p.name).charges);
    cast.forEach((p, i) => p.charges.forEach((n, k) => assert.ok(recorded[i][k] >= n, `${p.name} slot ${k}: recorded ${recorded[i][k]}, seen ${n}`)));
    const before = await records(g);
    // By keyboard: Tab to the button, Enter
    for (let i = 0; i < 60 && !(await evaluate(() => !!(document.activeElement && document.activeElement.dataset.call))); i++) await page.keyboard.press('Tab');
    assert.equal(await evaluate(() => !!(document.activeElement && document.activeElement.dataset.call)), true, 'Tab reaches the button');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => V30.scenario.active() && matchMode.phase === 'buy' && V30.playbook.current(), null, { timeout: 120000 });
    await frames(2);
    const arrived = async () => evaluate(() => { const c = V30.playbook.current(); return { id: c.id, armed: !!c.armed, mates: c.mates.length }; });
    const same = async (when) => {
        const now = await evaluate(people);
        const who = (list) => list.map((p) => [p.team, p.name, p.agentId, p.pers.aggression, p.pers.positioningDiscipline, p.pers.utilityPreference, p.skill, p.form, p.rank]);
        assert.deepEqual(who(now), who(cast), `the same players ${when}`);
        assert.deepEqual(now.map((p) => [p.name, p.charges]), cast.map((p, i) => [p.name, recorded[i]]), `with the charges the round started with ${when}`);
        assert.deepEqual(await evaluate(level), tiers, `at the same difficulty ${when}`);
    };
    assert.deepEqual(await arrived(), { id: 'split:A', armed: true, mates: 4 });
    await same('in practice');
    // An ability a teammate did not have (a fresh round would give it) is not reported as used: nothing has been used
    // in this round yet. (The restart below brings the run's own call back)
    const why = await evaluate(() => ['default:A', 'split:A', 'rush:A'].reduce((all, id) => all.concat(V30.playbook.call(id, {}).refusals.map((f) => `${f.name}: ${f.text}`)), []));
    assert.ok(why.length >= 1 && !why.some((t) => /already used/.test(t)), JSON.stringify(why));
    assert.equal(await evaluate(() => V30.scenario.restart().ok), true);
    await page.waitForFunction(() => V30.scenario.active() && matchMode.phase === 'buy' && V30.playbook.current(), null, { timeout: 120000 });
    await frames(2);
    assert.deepEqual(await arrived(), { id: 'split:A', armed: true, mates: 4 });
    await same('after a restart');
    await shot(g, 'practice');
    await toLive(g);
    await page.waitForFunction(() => { const c = V30.playbook.current(); return c && c.state === 'go'; }, null, { timeout: 60000, polling: 100 });
    await evaluate(() => { for (let i = 0; i < 4 && matchMode.phase === 'live'; i++) V25.ai.dev.fast(1000); if (matchMode.phase === 'live') matchMode.endRound(false, 'YOUR TEAM WAS ELIMINATED', performance.now()); });
    await frames(3);
    await evaluate(() => V30.scenario.exit());
    await page.waitForFunction(() => { const s = V30.debrief.state(); return s && s.tab === 'retry'; }, null, { timeout: 120000 });
    await frames(3);
    const compared = await evaluate(() => ({ text: document.querySelector('#v30-db .db-body').textContent,
        rows: Array.from(document.querySelectorAll('#v30-db .db-timing tr')).map((r) => Array.from(r.children).map((c) => c.textContent)) }));
    assert.match(compared.text, /PLANNED v PRACTISED TIMING/);
    assert.deepEqual(compared.rows[0], ['PLAN', 'MATCH', 'PRACTICE']);
    assert.equal(compared.rows.length, 6, 'the go and four teammates: ' + JSON.stringify(compared.rows));
    assert.match(compared.rows[1][0], /^Go/);
    for (const col of [1, 2]) assert.match(compared.rows[1][col], /^0:0\d0 of 4 in place$/, JSON.stringify(compared.rows[1]));
    assert.match(compared.text, /From the round start, A SPLIT called: lost/);
    assert.match(compared.text, /You called the fall back at 0:0\d: in practice call it yourself\./);
    assert.doesNotMatch(compared.text, /In practice you changed the call/);
    await shot(g, 'compared');
    // By keyboard: what lies below the panel's last button can be read
    const panel = () => evaluate(() => { const b = document.querySelector('#v30-db .db-body'); return { top: b.scrollTop, end: b.scrollHeight - b.clientHeight }; });
    assert.ok((await panel()).end > 0, 'the panel is longer than the screen');
    for (let i = 0; i < 4; i++) await page.keyboard.press('PageDown');
    await frames(2);
    const bottom = await panel();
    assert.ok(bottom.top >= bottom.end - 1, 'PgDn reaches the end: ' + JSON.stringify(bottom));
    await page.keyboard.press('PageUp');
    await frames(2);
    assert.ok((await panel()).top < bottom.top, 'PgUp goes back');
    const afterwards = await records(g);
    for (const k of Object.keys(before)) assert.deepEqual(afterwards[k], before[k], `${k} is unchanged by practice`);

    // ---- The moments stay with the save, and a save without them loads -------------------------------------------
    await evaluate(() => { V30.debrief.close(); V30.hq.open('record'); });
    await frames(3);
    const page1 = await evaluate(() => document.querySelector('.hq-calls') && document.querySelector('.hq-calls').textContent);
    assert.match(page1 || '', /A STACK · round 5 against .+, 4-1.*A RUSH · round 3 against .+, 2-1/);
    await shot(g, 'record');
    const reload = async () => {
        await page.reload();
        await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0 && V26.competitive.state().booted && V30.career.active(), null, { timeout: 180000 });
        await frames(3);
    };
    await reload();
    assert.equal(await evaluate(() => V30.career.moments().length), 2, 'kept across a reload');

    // ---- The recording kept for the fixture still practises with those people after a reload ------------------------
    const stored = async () => {
        await evaluate(() => V30.hq.open('home'));
        await page.click('[data-v30-db="fixture"]', { timeout: 120000 });
        await frames(4);
        await evaluate(() => V30.debrief.seekRound(0));
        await page.click('#v30-db [data-db="tab"][data-v="retry"]');
        await frames(3);
        return evaluate(() => {
            const d = V30.debrief.retryDef(0, 'start', 'fixture', { call: true });
            return { button: (document.querySelector('#v30-db [data-db="retry"][data-call]') || {}).textContent, ok: d.ok,
                names: d.ok ? d.cast.blue.slice(1).concat(d.cast.red).map((m) => m.displayName || '').sort() : d.reason,
                text: document.querySelector('#v30-db .db-body').textContent };
        });
    };
    const kept = await stored();
    assert.equal(kept.button, 'Retry with the same call: A SPLIT');
    assert.deepEqual(kept.names, cast.map((p) => p.name).sort());
    // A recording made before the same people were kept: it practises with default bots and says so
    await evaluate(() => V30.debrief.close());
    assert.equal(await evaluate(() => new Promise((resolve) => {
        const req = indexedDB.open('valorant_v30_debrief', 1);
        req.onsuccess = () => {
            const db = req.result, tx = db.transaction('rec', 'readwrite'), store = tx.objectStore('rec');
            store.get('fixture').onsuccess = (e) => {
                const r = e.target.result;
                delete r.level;
                for (const a of r.actors) delete a.bot;
                for (const x of r.rounds) {
                    delete x.kit;
                    if (!x.playbook) continue;
                    delete x.playbook.outcome; delete x.playbook.cancelled;
                    for (const play of x.playbook.plays) delete play.deadline;
                    for (const m of x.playbook.mates) delete m.short;
                }
                store.put(r, 'fixture');
            };
            tx.oncomplete = () => { db.close(); resolve(true); };
            tx.onerror = () => { db.close(); resolve(false); };
        };
    })), true);
    await reload();
    const old = await stored();
    assert.deepEqual([old.ok, old.button], [true, 'Retry with the same call: A SPLIT']);
    assert.match(old.text, /Opponents are bots with the same agents/);
    assert.match(old.text, /Ability charges and ultimate points are each agent’s defaults/);
    await page.click('#v30-db [data-db="tab"][data-v="order"]');
    await frames(3);
    assert.match(await evaluate(() => document.querySelector('#v30-db .db-broke').textContent), /Fell back at 0:0\d: you called it[\s\S]*not there/);
    await evaluate(() => V30.debrief.close());
    assert.equal(await evaluate(() => V30.career.mutate((c) => { delete c.moments; delete c.lastResult.moments; }, 'test').ok), true);
    await reload();
    assert.deepEqual(await evaluate(() => [V30.career.moments(), V30.career.active().history.length]), [[], 1]);
    assert.deepEqual(errors, []);
});

test('a play of your own, called in defence, is practised again as it was, also once its slot is gone', { timeout: 900000 }, async () => {
    const g = await boot({ file: GAME, quality: 'low', viewport: VIEW, initScript: standInLock });
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    g.page.setDefaultTimeout(180000);
    const { page, frames, evaluate, errors } = g;
    await page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    await holdBuys(g);
    // An unranked match cut to two rounds: the second is a defence
    await evaluate(() => document.getElementById('mode-match-btn').click());
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
    await evaluate(() => { matchMode.cfg = Object.assign({}, matchMode.cfg, { halfRounds: 1, winTarget: 2 }); matchMode.phaseEndsAt = performance.now() + 600000; });
    const lose = () => evaluate(() => matchMode.endRound(false, 'YOUR TEAM WAS ELIMINATED', performance.now()));
    await toLive(g);
    await lose();
    await skipFrom(g, 'post');
    await page.waitForFunction(() => matchMode.phase === 'buy' && matchMode.round === 2, null, { timeout: 120000 });
    const called = await evaluate(() => {
        matchMode.phaseEndsAt = performance.now() + 600000;
        const draft = V30.playbook.draftFrom('stack:A');
        V30.playbook.save(0, Object.assign(draft, { name: 'MY STACK' }));
        const r = V30.playbook.call('save:0', {});
        V30.playbook.go();
        return { side: matchMode.side, ok: r.ok || r.reason, jobs: V30.playbook.current().mates.map((m) => [m.name, m.role, m.stageName]).sort() };
    });
    assert.deepEqual([called.side, called.ok], ['defend', true]);
    await toLive(g);
    await page.waitForFunction(() => { const c = V30.playbook.current(); return c && c.state === 'go'; }, null, { timeout: 60000, polling: 100 });
    await lose();
    await skipFrom(g, 'post');
    await page.waitForFunction(() => matchMode.phase === 'over', null, { timeout: 60000 });
    await frames(3);
    // The slot is emptied: the recording has the play as it was called
    assert.equal(await evaluate(() => { V30.playbook.remove(0); return V30.playbook.saved()[0]; }), null);
    assert.equal(await evaluate(() => V30.debrief.open({ round: 1, tab: 'retry' }).ok), true);
    await frames(4);
    assert.equal(await evaluate(() => document.querySelector('#v30-db [data-db="retry"][data-call]').textContent), 'Retry with the same call: MY STACK');
    await page.click('#v30-db [data-db="retry"][data-call]');
    await page.waitForFunction(() => V30.scenario.active() && matchMode.phase === 'buy' && V30.playbook.current(), null, { timeout: 120000 });
    await frames(2);
    const again = await evaluate(() => {
        const c = V30.playbook.current();
        return { side: matchMode.side, name: c.name, armed: !!c.armed, jobs: c.mates.map((m) => [m.name, m.role, m.stageName]).sort() };
    });
    assert.deepEqual(again, { side: 'defend', name: 'MY STACK', armed: true, jobs: called.jobs }, 'the same teammates have the same jobs');
    await toLive(g);
    await page.waitForFunction(() => { const c = V30.playbook.current(); return c && c.state === 'go'; }, null, { timeout: 60000, polling: 100 });
    assert.equal(await evaluate(() => V30.playbook.assess(1).outcome), 'went');
    // Change the call in practice and leave: the timing says which call its practice column is
    assert.equal(await evaluate(() => V30.playbook.call('retake:A', {}).ok), true);
    await evaluate(() => V30.scenario.exit());
    await page.waitForFunction(() => { const s = V30.debrief.state(); return s && s.tab === 'retry'; }, null, { timeout: 120000 });
    await frames(3);
    assert.match(await evaluate(() => document.querySelector('#v30-db .db-body').textContent),
        /In practice you changed the call: the practice column is A RETAKE, not MY STACK\./);
    assert.deepEqual(errors, []);
});
