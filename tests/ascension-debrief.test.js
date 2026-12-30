// Ascension match debrief (V3.0 block DEBRIEF): a match is recorded, a moment of it is reviewed (seek, speed,
// perspective, free camera, heatmap), a lost round is practised and the player comes back, and the competitive and
// career records are compared before and after. The matches are played by the game's own engine; to keep the run
// short the sim is fast-forwarded and rounds are decided with the game's damage and round-end calls.
// SHOT_DIR=<dir> saves screenshots of the screens it walks through.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { bootStandIn: boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const VIEW = { width: 1280, height: 720 };
const SHOTS = process.env.SHOT_DIR || '';
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

async function shot(g, name) {
    if (!SHOTS) return;
    await g.frames(3);
    await g.page.screenshot({ path: path.join(SHOTS, `debrief-${name}.png`), timeout: 120000 });
}
async function open(options) {
    const g = await boot(Object.assign({ file: GAME, quality: 'low', viewport: VIEW }, options));
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    g.page.setDefaultTimeout(180000);
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    await g.frames(3);
    return g;
}
const state = (g) => g.evaluate(() => V30.debrief.state());
const skipPhase = (g) => g.evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
// Ends the named phase if the match is still in it, looked at and ended in one call: at a few seconds a frame a buy
// phase runs out between two calls, and skipping "it" then timed out the live round that had followed
const skipFrom = (g, phase) => g.evaluate((p) => {
    if (matchMode.phase !== p) return false;
    matchMode.phaseEndsAt = performance.now(); replayDirector.stop();
    return true;
}, phase);
async function toLive(g) {
    if (await skipFrom(g, 'post')) await g.frames(3);
    if (await skipFrom(g, 'buy')) await g.frames(3);
    await g.page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 120000 });
}
// Lets the squads fight for some seconds of game time (stops when the round ends by itself)
const fight = (g, seconds) => g.evaluate((s) => { for (let i = 0; i < s && matchMode.phase === 'live'; i++) V25.ai.dev.fast(1000); return matchMode.phase; }, seconds);
// One round, from wherever the match is to its end, in a single call. The round clock runs on real time, and the CI
// runner takes seconds to draw a frame: with calls and frames between the start of the round and its end, the clock ran
// out first ("TIME RAN OUT" instead of the win). No frame is drawn inside a call, so only the fast-forwarded seconds pass
const playRound = (g, seconds, win) => g.evaluate(([seconds, win]) => {
    // (one that went live between two calls has been running on real time since: it gets its full time back)
    if (matchMode.phase === 'live') matchMode.phaseEndsAt = performance.now() + matchMode.cfg.roundMs;
    // (post, then buy: each ended as skipFrom ends it)
    for (let i = 0; i < 4 && matchMode.phase !== 'live' && matchMode.phase !== 'over'; i++) {
        matchMode.phaseEndsAt = performance.now(); replayDirector.stop();
        V25.ai.dev.fast(50);
    }
    const from = matchMode.phase, before = matchMode.us;
    for (let i = 0; i < seconds && matchMode.phase === 'live'; i++) V25.ai.dev.fast(1000);
    if (!win) {
        if (matchMode.phase === 'live') matchMode.endRound(false, 'YOUR TEAM WAS ELIMINATED', performance.now());
    } else {
        for (let i = 0; i < 12 && matchMode.phase === 'live'; i++) {
            for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso');
            V25.ai.dev.fast(50);
        }
    }
    V25.ai.dev.fast(1500);
    return { from, before, us: matchMode.us, phase: matchMode.phase, spike: tacticalDirector.spikeState, rounds: (matchMode.roundLog || []).map((r) => `${r.won ? 'won' : 'lost'}: ${r.reason}`) };
}, [seconds, win]);
// The round in play is lost: the squads fight, then the round is ended against you if it has not ended already
async function loseRound(g, seconds) {
    const r = await playRound(g, seconds, false);
    assert.equal(r.from, 'live', 'the round went live: ' + JSON.stringify(r));
}
// The round in play is won through the game's damage path
async function winRound(g, seconds) {
    const after = await playRound(g, seconds || 6, true);
    assert.equal(after.from, 'live', 'the round went live: ' + JSON.stringify(after));
    assert.equal(after.us, after.before + 1, 'the round is won: ' + JSON.stringify(after));
}
async function finishMatch(g) {
    await skipPhase(g);
    await g.page.waitForFunction(() => matchMode.phase === 'over', null, { timeout: 60000 });
    await g.frames(3);
}
// V26 writes a finished match a moment later, off the combat frames: records that are to be compared later are read once
// that is down. The time of the result is taken from the game itself (asked for before the match ends), since a match can
// finish on its own between two calls of the test
const noteResult = (g) => g.evaluate(() => { window.__resultAt = 0; V30.on('matchResult', () => { window.__resultAt = Date.now(); }); });
const resultSaved = (g) => g.page.waitForFunction(() => window.__resultAt && V26.competitive.state().lastSavedAt >= window.__resultAt, null, { timeout: 60000 });
// Everything a practice run or a replay must not change: V26's state and database, ranked and progression saves,
// and the career with its save slots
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
    const v26 = V26.competitive.state();
    return {
        v26: JSON.stringify(v26, (k, v) => (k === 'booted' ? undefined : v)),
        db: await dump('valorant_v26_ecosystem_db'),
        career: JSON.stringify(V30.career.active()),
        saves: Object.keys(localStorage).filter((k) => /ranked|progression|career|v26/i.test(k)).sort().map((k) => [k, localStorage.getItem(k)]),
        xp: JSON.stringify(progression.data || null)
    };
});
function sameRecords(a, b, when) {
    for (const k of Object.keys(a)) assert.deepEqual(b[k], a[k], `${k} is unchanged ${when}`);
}
// What is in the world right now (to show a replay frame leaves no trace)
const worldState = (g) => g.evaluate(() => JSON.stringify({
    enemies: enemyObjects.map((e) => [!!e.renderActive, e.mesh.visible, +e.mesh.position.x.toFixed(3), +e.mesh.position.z.toFixed(3)]),
    allies: V25.ai.v30.state().actors.filter((a) => a.g).map((a) => a.g.visible),
    spike: !!(tacticalDirector.spikeGroup && tacticalDirector.spikeGroup.visible), weapon: weaponGroup.visible,
    stage: !!scene.getObjectByName('v30-debrief-stage'), map: game.mapPreset, draw: adaptiveSettings.drawDistance, fog: scene.fog && scene.fog.density
}));

test('a career fixture is recorded, reviewed, practised and returned to; records do not move; headquarters opens it again', { timeout: 1500000 }, async () => {
    const g = await open({ menu: true });
    const { page, frames, evaluate, errors } = g;

    const fx = await evaluate(() => {
        V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
        V30.career.accept(V30.career.offers().find((o) => o.role === 'starter').id);
        const next = V30.career.nextFixture();
        V30.career.playFixture();
        return next;
    });
    await frames(4);
    assert.equal(await evaluate(() => V30.debrief.recording()), true, 'the fixture is being recorded');
    // While the match is on, there is no debrief to be had
    assert.deepEqual(await evaluate(() => { const r = V30.debrief.open(); return [r.ok, r.reason, !!document.getElementById('v30-db')]; }), [false, 'live', false]);

    // Round 1: a split is called, the squads fight, the round is lost
    const call = await evaluate(() => V30.playbook.call('split:A', {}));
    assert.equal(call.ok, true, call.reason);
    await loseRound(g, 45);
    assert.equal((await evaluate(() => V30.debrief.open())).reason, 'live', 'not between rounds either');
    // Rounds 2-5 are won: the trial is first to four
    await noteResult(g);
    for (let i = 0; i < 4; i++) await winRound(g, 8);
    await finishMatch(g);
    assert.equal(await evaluate(() => V30.debrief.recording()), false);

    const rec = await evaluate(() => V30.debrief.record());
    assert.equal(rec.fixtureId, fx.id);
    assert.equal(rec.mapId, fx.map);
    assert.deepEqual([rec.result.us, rec.result.them, rec.rounds.length], [4, 1, 5]);
    assert.equal(rec.actors.length, 10);
    assert.equal(rec.actors.filter((a) => a.team === 'us').length, 5);
    assert.deepEqual([rec.rounds[0].won, rec.rounds[0].called], [false, true]);
    assert.ok(rec.rounds.every((r) => r.samples > 20 && r.seconds > 3), JSON.stringify(rec.rounds));
    const mem = await evaluate(() => V30.debrief.memory());
    console.log('five-round fixture recording', JSON.stringify(mem));
    assert.ok(mem.bytes > 0 && mem.bytes < mem.budget);

    // The result screen: the career's button is still there, the debrief beside it
    assert.equal(await evaluate(() => !!document.getElementById('v30-career-continue') && !!document.getElementById('v30-db-open')), true);
    await frames(3);
    await shot(g, 'result-career');
    await resultSaved(g);
    const before = await records(g);
    const programs = await programState(page);

    await page.click('#v30-db-open');
    await frames(4);
    let s = await state(g);
    assert.deepEqual([s.which, s.from, s.roundNo, s.camera, s.playing], ['last', 'result', 1, 'follow', false], 'it opens on the lost round');
    assert.equal(await evaluate(() => V30.holdSim()), true, 'the game stands still behind it');
    await shot(g, 'open');

    // The coaching notes carry a time and evidence; choosing one goes there, through that player's eyes
    const coach = await evaluate(() => V30.debrief.coaching(0));
    assert.ok(coach.checks.length >= 4);
    assert.ok(coach.checks.every((c) => ['flagged', 'clear', 'no-data'].includes(c.status)));
    assert.ok(coach.checks.filter((c) => c.status === 'no-data').every((c) => c.why), 'a check without data says why');
    assert.ok(coach.notes.every((n) => typeof n.t === 'number' && n.text && n.evidence), JSON.stringify(coach.notes));
    assert.ok(coach.notes.length >= 1, 'a lost round with a called play has something to say');
    await shot(g, 'coaching');
    const picked = await evaluate(() => {
        const b = Array.from(document.querySelectorAll('#v30-db .db-note')).find((x) => +x.dataset.actor >= 0) || document.querySelector('#v30-db .db-note');
        b.setAttribute('data-test', 'picked');
        return { t: +b.dataset.t, actor: +b.dataset.actor };
    });
    await page.click('#v30-db [data-test="picked"]');
    await frames(3);
    s = await state(g);
    assert.ok(s.t <= picked.t && s.t >= Math.min(picked.t, picked.t - 3.2), `three seconds before the note: ${s.t} for ${picked.t}`);
    if (picked.actor >= 0) assert.deepEqual([s.camera, s.player], ['first', picked.actor]);

    // Seek: the slider, the round markers, the keyboard
    await page.click('#v30-db [data-db="round"][data-v="1"]');
    await frames(3);
    assert.equal((await state(g)).roundNo, 2);
    await page.click('#v30-db [data-db="round"][data-v="0"]');
    await evaluate(() => { const bar = document.querySelector('#v30-db .db-seek'); bar.value = '20'; bar.dispatchEvent(new Event('input', { bubbles: true })); });
    await frames(3);
    s = await state(g);
    assert.equal(s.roundNo, 1);
    assert.ok(Math.abs(s.T - 20) < 0.6, 'the slider seeks the whole match: ' + s.T);
    await page.keyboard.press('ArrowRight');
    await frames(2);
    assert.ok(Math.abs((await state(g)).T - 25) < 0.6);
    await page.keyboard.press('Shift+ArrowLeft');
    await frames(2);
    assert.ok(Math.abs((await state(g)).T - 24) < 0.6);

    // Speed and playback
    await page.keyboard.press('BracketRight');
    await page.click('#v30-db [data-db="speed"]');
    await frames(2);
    assert.equal((await state(g)).speed, 4);
    const t0 = (await state(g)).T;
    await page.click('#v30-db [data-db="play"]');
    await page.waitForTimeout(1500);
    await frames(3);
    await page.click('#v30-db [data-db="play"]');
    s = await state(g);
    assert.equal(s.playing, false);
    assert.ok(s.T > t0 + 0.5, `playback moves the time on: ${t0} to ${s.T}`);
    await page.keyboard.press('Space');
    assert.equal((await state(g)).playing, true, 'Space plays');
    await page.keyboard.press('Space');

    // Perspective: every player can be taken; the eye follows the recorded position and aim
    await evaluate(() => V30.debrief.seekRound(0, 8));
    await evaluate(() => V30.debrief.setCamera('follow'));
    await page.click('#v30-db [data-db="player"][data-v="3"]');
    await evaluate(() => V30.debrief.setCamera('first'));
    await frames(3);
    s = await state(g);
    let who = s.actors[3];
    assert.deepEqual([s.player, s.camera], [3, 'first']);
    assert.ok(Math.hypot(s.eye.x - who.x, s.eye.z - who.z) < 0.05 && s.eye.y > who.y, 'first person: the eye is theirs');
    assert.ok(Math.abs(Math.atan2(Math.sin(s.eye.yaw - who.yaw), Math.cos(s.eye.yaw - who.yaw))) < 0.01);
    await shot(g, 'first-person');
    await page.keyboard.press('KeyP');
    await frames(3);
    assert.equal((await state(g)).player, 4);
    // The recording really moves people: a bot's position differs across the round. The whole round is looked at, not
    // its first seconds: the recording runs on the round clock, and at a few seconds a frame the frames drawn before
    // the fast-forward fill those seconds with only a few simulation steps (2.5 s frames: under 1 m by the 10 s mark)
    const path8 = await evaluate(() => {
        const at = (t) => { V30.debrief.seekRound(0, t); const s = V30.debrief.state(); return { t: s.t, p: s.actors.slice(1).map((a) => [a.x, a.z]) }; };
        const end = at(1e9).t, out = [];
        for (let i = 0; i <= 10; i++) out.push(at(end * i / 10));
        return out;
    });
    const walked = path8.map((q) => Math.max(...q.p.map((p, i) => Math.hypot(p[0] - path8[0].p[i][0], p[1] - path8[0].p[i][1]))));
    assert.ok(walked.some((d) => d > 3), 'positions change over time: ' + JSON.stringify(path8.map((q, i) => [+q.t.toFixed(1), +walked[i].toFixed(2)])));

    // Free camera: keys fly it, dragging turns it
    await evaluate(() => V30.debrief.seekRound(0, 8));
    await page.keyboard.press('KeyV');
    await frames(3);
    const eye0 = (await state(g)).eye;
    assert.equal((await state(g)).camera, 'free');
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyR');
    await page.waitForTimeout(1200);
    await frames(3);
    await page.keyboard.up('KeyW');
    await page.keyboard.up('KeyR');
    await frames(3);
    const eye1 = (await state(g)).eye;
    assert.ok(Math.hypot(eye1.x - eye0.x, eye1.y - eye0.y, eye1.z - eye0.z) > 1, 'it flew');
    await page.mouse.move(640, 300);
    await page.mouse.down();
    await page.mouse.move(760, 330, { steps: 4 });
    await page.mouse.up();
    await frames(3);
    assert.ok(Math.abs((await state(g)).eye.yaw - eye1.yaw) > 0.2, 'dragging looks around');
    await frames(3);
    const eye2 = (await state(g)).eye;
    await frames(3);
    assert.deepEqual((await state(g)).eye, eye2, 'letting go of the keys stops it');
    await shot(g, 'free-camera');
    await page.keyboard.press('Escape');
    assert.equal((await state(g)).camera, 'follow', 'Escape leaves the free camera before it leaves the debrief');

    // Heatmap and the tactical map
    await page.click('#v30-db [data-db="heat"]');
    await frames(3);
    s = await state(g);
    assert.equal(s.heat, 'us');
    assert.ok(s.heatCells > 10, 'your team left a trace: ' + s.heatCells);
    const roundCells = s.heatCells;
    await page.click('#v30-db [data-db="scope"]');
    await frames(3);
    s = await state(g);
    assert.equal(s.scope, 'match');
    assert.ok(s.heatCells > roundCells, 'all rounds cover more ground');
    await page.keyboard.press('KeyM');
    await frames(3);
    assert.equal((await state(g)).camera, 'map');
    await shot(g, 'map-heat');
    await page.keyboard.press('KeyH');
    await page.keyboard.press('KeyH');
    await page.keyboard.press('KeyH');
    await frames(2);
    assert.equal((await state(g)).heat, 'deaths');
    await page.keyboard.press('KeyM');
    await evaluate(() => V30.debrief.setCamera('top'));
    await evaluate(() => V30.debrief.seekRound(0, 12));
    await shot(g, 'top-down');

    // The order: what was asked, who got there, what the utility did, deaths and the result
    await page.click('#v30-db [data-db="tab"][data-v="order"]');
    await frames(2);
    const order = await evaluate(() => V30.debrief.order(0));
    assert.equal(order.called.name, 'A SPLIT');
    assert.equal(order.mates.length, 4);
    assert.ok(order.rows.some((r) => r.type === 'call') && order.rows.some((r) => r.type === 'end'));
    assert.ok(await evaluate(() => /A SPLIT/.test(document.querySelector('#v30-db .db-body').textContent)));
    await shot(g, 'timeline');

    // At 1920 x 1080 as well
    await page.setViewportSize({ width: 1920, height: 1080 });
    await evaluate(() => { V30.debrief.setCamera('follow'); V30.debrief.setHeat('us'); V30.debrief.seekRound(0, 10); });
    await page.click('#v30-db [data-db="tab"][data-v="notes"]');
    await frames(4);
    await shot(g, '1920-coaching');
    await page.click('#v30-db [data-db="tab"][data-v="order"]');
    await shot(g, '1920-timeline');
    await page.setViewportSize(VIEW);
    await frames(3);

    // Practice: the panel says what it is, the retry builds a labelled scenario from the recording
    await evaluate(() => V30.debrief.seekRound(0));
    await page.click('#v30-db [data-db="tab"][data-v="retry"]');
    await frames(3);
    const panel = await evaluate(() => document.querySelector('#v30-db .db-body').textContent);
    assert.ok(/RECONSTRUCTED PRACTICE/.test(panel) && /not the original restored/.test(panel), panel);
    await shot(g, 'practice');
    const planned = await evaluate(() => V30.debrief.retryDef(0, 'start'));
    assert.equal(planned.ok, true, planned.reason);
    assert.deepEqual([planned.def.note, planned.def.map, planned.def.side, planned.def.objective, planned.def.spike.state], ['reconstructed', fx.map, 'attack', 'plant', 'carried']);
    assert.deepEqual([planned.def.team.length, planned.def.enemies.length], [5, 5]);
    assert.ok(planned.differs.length >= 4);
    // The spawns are the recorded places (moved only where practice needs it)
    const recorded = await evaluate(() => { V30.debrief.seekRound(0, 0); return V30.debrief.state().actors.map((a) => [a.x, a.z]); });
    assert.ok(Math.hypot(planned.def.team[0].spawn.x - recorded[0][0], planned.def.team[0].spawn.z - recorded[0][1]) < 1.6, 'you start where you stood');

    await page.click('#v30-db [data-db="retry"][data-v="start"]');
    await page.waitForFunction(() => V30.scenario.active() && (matchMode.phase === 'buy' || matchMode.phase === 'live'), null, { timeout: 180000 });
    await frames(4);
    const run = await evaluate(() => ({ a: V30.scenario.active(), db: V30.debrief.isOpen(), recording: V30.debrief.recording(), tag: (document.getElementById('v30-md-tag') || {}).textContent || '',
        map: game.mapPreset, stage: !!scene.getObjectByName('v30-debrief-stage'), overlay: !!document.getElementById('v30-db') }));
    assert.deepEqual([run.a.id, run.db, run.recording, run.map, run.stage, run.overlay], ['debrief.r1.start', false, false, fx.map, false, false]);
    assert.equal(run.a.def.note, 'reconstructed');
    assert.ok(/RECONSTRUCTED/i.test(run.tag), run.tag);
    await shot(g, 'practice-run');
    // Play it out (the round-end call stands in for the fight), then leave through the practice card
    await toLive(g);
    await fight(g, 5);
    await evaluate(() => { if (matchMode.phase === 'live') matchMode.endRound(true, 'ALL DEFENDERS ELIMINATED', performance.now()); });
    await page.waitForFunction(() => !!document.querySelector('#v30-md-result [data-r="exit"]'), null, { timeout: 120000 });
    await page.waitForTimeout(900);
    await page.click('#v30-md-result [data-r="exit"]');
    await page.waitForFunction(() => V30.debrief.isOpen(), null, { timeout: 120000 });
    await frames(4);
    s = await state(g);
    assert.deepEqual([s.roundNo, s.tab, s.from], [1, 'retry', 'retry'], 'back in the debrief, on the round that was practised');
    assert.ok(await evaluate(() => /PRACTICE THIS VISIT/.test(document.querySelector('#v30-db .db-body').textContent)));
    await shot(g, 'returned');
    assert.equal((await evaluate(() => V30.debrief.record())).rounds.length, 5, 'the practice round did not replace the recording');
    await page.click('#v30-db [data-db="close"]');
    await frames(4);
    assert.equal(await evaluate(() => V30.debrief.isOpen() || !!document.getElementById('v30-db') || document.body.classList.contains('v30-db-on')), false);
    assert.deepEqual(await evaluate(() => [mainMenu.open, mainMenu.kind]), [true, 'pause'], 'the result screen went with its match: the pause menu takes its place');
    sameRecords(before, await records(g), 'after replay and practice');

    // The headquarters keeps the last fixture's debrief
    await evaluate(() => V30.hq.open('home'));
    await frames(4);
    assert.equal(await evaluate(() => !!document.querySelector('.hq-last [data-v30-db="fixture"]')), true);
    await shot(g, 'hq-button');
    const hqWorld = await worldState(g);
    await page.click('[data-v30-db="fixture"]');
    await frames(4);
    s = await state(g);
    assert.deepEqual([s.which, s.from, s.roundNo], ['fixture', 'hq', 1]);
    await page.keyboard.press('Escape');
    await frames(4);
    assert.deepEqual(await evaluate(() => [V30.debrief.isOpen(), mainMenu.open, mainMenu.view]), [false, true, 'hq'], 'back to the headquarters');
    assert.equal(await evaluate(() => document.activeElement && document.activeElement.dataset.v30Db), 'fixture');
    assert.equal(await worldState(g), hqWorld, 'nothing left behind in the world');
    sameRecords(before, await records(g), 'at the end');
    assert.ok(programs[0] > 0);
    const end = await programState(page);
    assert.equal(end[0], end[1], 'no shader was compiled after the warm-up: ' + JSON.stringify([programs, end]));

    // With saving on, the fixture's recording is still at headquarters after a reload
    assert.equal(await evaluate(() => game.userSettings.localStorageEnabled), true);
    await page.reload();
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0 && V26.competitive.state().booted, null, { timeout: 180000 });
    await evaluate(() => setQualitySettings('low'));
    await frames(6);
    assert.equal(await evaluate(() => V30.debrief.record('last')), null, 'a match that is only in memory is gone');
    await evaluate(() => { if (!mainMenu.open) mainMenu.show('pause'); V30.hq.open('home'); });
    await page.waitForSelector('.hq-last [data-v30-db="fixture"]', { timeout: 60000 });
    await page.click('[data-v30-db="fixture"]');
    await frames(4);
    s = await state(g);
    assert.deepEqual([s.which, s.roundNo], ['fixture', 1]);
    assert.equal((await evaluate(() => V30.debrief.record('fixture'))).rounds.length, 5);
    await evaluate(() => V30.debrief.seek(12));
    assert.ok((await state(g)).actors.filter((a) => a.present).length === 10, 'the stored positions replay');
    await page.keyboard.press('Escape');
    await frames(3);
    assert.deepEqual(errors, []);
});

function fakePad() {
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: () => Promise.resolve('complete') } };
    window.__pad = pad;
    navigator.getGamepads = () => [pad, null, null, null];
    // One press that the game reads exactly once, whatever the frame rate
    window.__tap = (i) => new Promise((done) => {
        const poll = gamepadController.poll;
        gamepadController.poll = function (delta, now) {
            gamepadController.poll = poll;
            pad.buttons[i].pressed = true; pad.buttons[i].value = 1;
            try { poll.call(this, delta, now); } finally { pad.buttons[i].pressed = false; pad.buttons[i].value = 0; done(); }
        };
    });
}

// The next direction from the highlighted control to a target: a shortest path, found by asking the game's own
// movement rule where each press would lead (and putting the highlight and the scrolling back afterwards)
function route(selector) {
    const gc = gamepadController, root = gc.menuRoot(), target = root && root.querySelector(selector);
    if (!target) return { missing: true };
    const at = gc.navFocus;
    if (at === target) return { done: true };
    if (!gc.focusables(root).includes(at)) return { dir: 'DOWN' };
    const boxes = Array.from(root.querySelectorAll('*')).filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => [e, e.scrollTop]);
    const restore = () => boxes.forEach(([e, top]) => { e.scrollTop = top; });
    const DIRS = [['DOWN', 0, 1], ['UP', 0, -1], ['RIGHT', 1, 0], ['LEFT', -1, 0]];
    const from = new Map([[at, null]]), queue = [at];
    while (queue.length && !from.has(target)) {
        const el = queue.shift();
        for (const [name, dx, dy] of DIRS) {
            if (dx && el.type === 'range') continue;   // left and right on the slider change its value
            restore(); gc.setNavFocus(el); gc.moveFocus(root, dx, dy);
            const next = gc.navFocus;
            if (next && next !== el && !from.has(next)) { from.set(next, { el, name }); queue.push(next); }
        }
    }
    restore(); gc.setNavFocus(at); restore();
    if (!from.has(target)) return { unreachable: true };
    let el = target;
    while (from.get(el).el !== at) el = from.get(el).el;
    return { dir: from.get(el).name };
}

test('controller and keyboard alone: quick play result, replay controls, practice and back; the world is left as it was', { timeout: 1500000 }, async () => {
    const g = await open({ initScript: fakePad });
    const { page, frames, evaluate, errors } = g;
    const tap = async (i) => { await evaluate((i) => __tap(i), i); await frames(2); };
    const focused = () => evaluate(() => { const f = gamepadController.navFocus; return f ? (f.id || f.dataset.db || f.textContent.trim()) : null; });
    // Walks the pad's highlight to a control, using only the D-pad
    const goto = async (selector) => {
        for (let i = 0; i < 60; i++) {
            const step = await evaluate(route, selector);
            assert.ok(!step.missing && !step.unreachable, `${selector}: ${JSON.stringify(step)}`);
            if (step.done) return;
            await tap(PAD[step.dir]);
        }
        assert.fail('could not reach ' + selector + ', at ' + await focused());
    };

    await tap(PAD.UP);   // the game takes the pad
    await evaluate(() => document.getElementById('mode-match-btn').click());
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
    await evaluate(() => { matchMode.cfg.winTarget = 2; });
    await noteResult(g);
    await loseRound(g, 30);
    await winRound(g);
    await loseRound(g, 20);
    await finishMatch(g);
    assert.equal(await evaluate(() => V30.debrief.record().result.them), 2);
    assert.equal(await evaluate(() => V30.debrief.record().fixtureId), null);
    await resultSaved(g);
    const before = await records(g);
    await frames(3);

    // The result screen's buttons answer the pad; B does nothing there
    await tap(PAD.DOWN);
    await goto('#v30-db-open');
    await tap(PAD.B);
    assert.equal(await evaluate(() => !!matchMode.overlay.classList.contains('visible')), true);
    await goto('#v30-db-open');
    await tap(PAD.A);
    await frames(3);
    let s = await state(g);
    assert.ok(s, 'the debrief is open');
    assert.equal(await focused(), 'play');
    assert.ok(await evaluate(() => /LB|RB/.test(document.querySelector('#v30-db .db-hints').textContent)), 'controller prompts');
    await shot(g, 'pad-open');

    // Rounds, seek, play, camera, player
    const first = s.round;
    await tap(PAD.LB);
    assert.equal((await state(g)).round, first - 1);
    await tap(PAD.RB);
    assert.equal((await state(g)).round, first);
    await evaluate(() => V30.debrief.seekRound(0, 4));
    let T = (await state(g)).T;
    await tap(PAD.RT);
    assert.ok(Math.abs((await state(g)).T - T - 5) < 0.6, 'RT: five seconds on');
    await tap(PAD.LT);
    assert.ok(Math.abs((await state(g)).T - T) < 0.6, 'LT: five seconds back');
    await tap(PAD.X);
    assert.equal((await state(g)).playing, true);
    await tap(PAD.X);
    assert.equal((await state(g)).playing, false);
    await tap(PAD.VIEW);
    assert.equal((await state(g)).player, 1);
    await tap(PAD.Y);
    assert.equal((await state(g)).camera, 'top');
    await tap(PAD.Y);
    assert.equal((await state(g)).camera, 'free');
    // The sticks fly and look; B comes back out of the free camera, not out of the debrief
    const eye = (await state(g)).eye;
    await evaluate(() => { __pad.axes[1] = -1; __pad.axes[2] = 0.8; });
    await page.waitForTimeout(1200);
    await frames(3);
    await evaluate(() => { __pad.axes[1] = 0; __pad.axes[2] = 0; });
    await frames(2);
    const eye2 = (await state(g)).eye;
    assert.ok(Math.hypot(eye2.x - eye.x, eye2.y - eye.y, eye2.z - eye.z) > 1 && Math.abs(eye2.yaw - eye.yaw) > 0.1, 'sticks fly and turn');
    await tap(PAD.B);
    s = await state(g);
    assert.deepEqual([s && s.camera], ['follow']);

    // The highlight reaches every part; the slider steps with left and right
    await goto('[data-db="heat"]');
    await tap(PAD.A);
    assert.equal((await state(g)).heat, 'us');
    await goto('.db-seek');
    T = (await state(g)).T;
    await tap(PAD.RIGHT);
    assert.ok((await state(g)).T > T, 'right on the slider moves on');
    await goto('[data-db="tab"][data-v="order"]');
    await tap(PAD.A);
    assert.equal((await state(g)).tab, 'order');
    await goto('[data-db="tab"][data-v="retry"]');
    await tap(PAD.A);
    assert.equal((await state(g)).tab, 'retry');

    // Practice from the pad, and back
    const roundNo = (await state(g)).roundNo;
    await goto('[data-db="retry"]');
    await tap(PAD.A);
    await page.waitForFunction(() => V30.scenario.active() && (matchMode.phase === 'buy' || matchMode.phase === 'live'), null, { timeout: 180000 });
    await toLive(g);
    await evaluate(() => { matchMode.endRound(false, 'YOUR TEAM WAS ELIMINATED', performance.now()); });
    await page.waitForFunction(() => !!document.querySelector('#v30-md-result [data-r="exit"]'), null, { timeout: 120000 });
    await page.waitForTimeout(900);
    await frames(2);
    await goto('[data-r="exit"]');
    await tap(PAD.A);
    await page.waitForFunction(() => V30.debrief.isOpen(), null, { timeout: 120000 });
    await frames(4);
    s = await state(g);
    assert.deepEqual([s.roundNo, s.tab], [roundNo, 'retry']);
    await tap(PAD.B);
    await frames(3);
    assert.equal(await evaluate(() => V30.debrief.isOpen()), false, 'B closes it');
    sameRecords(before, await records(g), 'after a controller replay and practice');

    // Keyboard: open again, walk with Tab, close with Escape
    assert.equal(await evaluate(() => V30.debrief.open().ok), true);
    await frames(3);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await frames(2);
    assert.ok(await evaluate(() => !!document.activeElement.closest('#v30-db')), 'Tab stays in the debrief');
    await page.keyboard.press('KeyC');
    await frames(2);
    assert.notEqual((await state(g)).camera, 'follow');
    await page.keyboard.press('Digit2');
    assert.equal((await state(g)).player, 1);
    await page.keyboard.press('KeyE');
    await page.keyboard.press('KeyQ');
    await page.keyboard.press('F2');   // mode keys do nothing behind it
    await frames(3);
    assert.ok(await state(g));
    assert.equal(await evaluate(() => game.gameMode), 'wave');
    await page.keyboard.press('Escape');
    await frames(3);
    assert.equal(await evaluate(() => V30.debrief.isOpen()), false);
    assert.deepEqual(errors, []);
});

test('from the result screen the world is restored exactly, and a 13-12 match stays within the memory budget', { timeout: 1500000 }, async () => {
    const g = await open({ viewport: { width: 640, height: 360 } });
    const { frames, evaluate, errors } = g;
    await evaluate(() => document.getElementById('mode-match-btn').click());
    await g.page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
    // 25 rounds, the squads playing each one out; the score is set after each round so the match goes the distance
    await evaluate(() => { matchMode.cfg = Object.assign({}, matchMode.cfg, { winTarget: 13, halfRounds: 12, winByTwo: false, maxRoundsCap: 50 }); });
    for (let n = 1; n <= 25; n++) {
        await toLive(g);
        await evaluate((n) => { if (n === 25) { matchMode.us = 12; matchMode.them = 12; } }, n);
        await fight(g, 160);
        await evaluate((n) => {
            if (matchMode.phase === 'live') matchMode.endRound(n % 2 === 1, 'TIME RAN OUT', performance.now());
            if (n < 25) { matchMode.us = Math.ceil(n / 2); matchMode.them = Math.floor(n / 2); }
        }, n);
        await evaluate(() => V25.ai.dev.fast(3000));
        if (n < 25) await g.page.waitForFunction(() => matchMode.phase === 'post' || matchMode.phase === 'buy', null, { timeout: 120000 });
    }
    await finishMatch(g);
    const rec = await evaluate(() => V30.debrief.record());
    const mem = await evaluate(() => V30.debrief.memory());
    const seconds = rec.rounds.reduce((s, r) => s + r.seconds, 0);
    console.log(`13-12 recording: ${mem.rounds} rounds, ${Math.round(seconds)} s replayable, ${mem.samples} samples, ${mem.sampleBytes} bytes of positions, ${mem.eventBytes} bytes of events and logs, ${mem.bytes} bytes in all, score ${rec.result.us}-${rec.result.them}`);
    assert.equal(mem.rounds, 25);
    assert.equal(mem.trimmedRounds, 0);
    assert.ok(mem.bytes < 4 * 1024 * 1024, 'under 4 MB: ' + mem.bytes);

    await frames(3);
    const world = await worldState(g);
    assert.equal((await evaluate(() => V30.debrief.open())).ok, true);
    await evaluate(() => { V30.debrief.seekRound(12, 20); V30.debrief.setHeat('them'); V30.debrief.setCamera('top'); });
    await frames(4);
    assert.ok((await state(g)).total > 600);
    await shot(g, '13-12');
    await evaluate(() => V30.debrief.close());
    await frames(3);
    assert.equal(await worldState(g), world, 'live bots, weapon, spike, fog and draw distance are as they were');
    assert.deepEqual(errors, []);
});

test('a defence round: the retake and the round start can be practised, and what the opponents drew on is shown', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, frames, evaluate, errors } = g;
    // The squads' abilities are off. Your squad is blinded below so that the attackers get to plant, but a blinded bot
    // still uses its utility (turrets, traps and mollies need no eyes, and a Veto's Interceptor clears its own blind),
    // which wiped the attackers before the plant in about one defence round in fifteen. Switched off in the call that
    // starts the match, as in the next test: a defender's setup goes down in the first seconds of a live round
    await evaluate(() => {
        V30.on('simStep', () => { if (matchMode.active && matchMode.variant === 'match' && game.health > 0) { game.health = 100; game.shield = 50; } });
        document.getElementById('mode-match-btn').click();
        V25.ai.v30.state().noUtil = true;
    });
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
    // Sides swap after the first round: the second is defended
    await evaluate(() => { matchMode.cfg = Object.assign({}, matchMode.cfg, { winTarget: 3, halfRounds: 1 }); });
    await loseRound(g, 5);
    await toLive(g);
    assert.equal(await evaluate(() => matchMode.side), 'defend');
    // Your squad sees nothing, so the attackers get to plant; a line from the opponents' memory arrives as AIMIND sends it
    const planted = await evaluate(() => {
        for (const a of V25.ai._actors()) if (a.kind !== 'player' && a.team === 'blue') a.blindUntil = performance.now() + 600000;
        V30.emit('aimind.explain', { round: matchMode.round, team: 'red', kind: 'stack', site: 'A', text: 'TEST READ about your defence.' });
        for (let i = 0; i < 100 && tacticalDirector.spikeState !== 'planted' && matchMode.phase === 'live'; i++) V25.ai.dev.fast(1000);
        return tacticalDirector.spikeState;
    });
    assert.equal(planted, 'planted');
    await evaluate(() => {
        V25.ai.dev.fast(4000);
        if (matchMode.phase === 'live') matchMode.endRound(false, 'SPIKE DETONATED', performance.now());
        V25.ai.dev.fast(1500);
    });
    await noteResult(g);
    await loseRound(g, 5);
    await finishMatch(g);

    const moments = await evaluate(() => V30.debrief.moments(1).map((m) => m.id));
    assert.ok(moments.includes('start') && moments.includes('plant'), moments.join());
    const start = await evaluate(() => V30.debrief.retryDef(1, 'start'));
    assert.equal(start.ok, true, start.reason);
    assert.deepEqual([start.def.side, start.def.objective, start.def.spike.state], ['defend', 'defuse', 'carried']);
    const retake = await evaluate(() => V30.debrief.retryDef(1, 'plant'));
    assert.equal(retake.ok, true, retake.reason);
    assert.deepEqual([retake.def.side, retake.def.objective, retake.def.spike.state, retake.def.note], ['defend', 'retake', 'planted', 'reconstructed']);
    assert.deepEqual(await evaluate(() => V30.debrief.order(1).rivals), ['TEST READ about your defence.']);

    await resultSaved(g);
    const before = await records(g);
    assert.equal((await evaluate(() => V30.debrief.open({ round: 1, tab: 'order' }))).ok, true);
    await frames(3);
    assert.ok(await evaluate(() => /TEST READ/.test(document.querySelector('#v30-db .db-body').textContent)));
    await page.click('#v30-db [data-db="tab"][data-v="retry"]');
    await page.click('#v30-db [data-db="retry"][data-v="plant"]');
    await page.waitForFunction(() => V30.scenario.active() && (matchMode.phase === 'buy' || matchMode.phase === 'live'), null, { timeout: 180000 });
    await toLive(g);
    await frames(3);
    assert.deepEqual(await evaluate(() => [V30.scenario.active().id, tacticalDirector.spikeState]), ['debrief.r2.plant', 'planted']);
    await shot(g, 'retake-practice');
    await evaluate(() => V30.scenario.exit());
    await page.waitForFunction(() => V30.debrief.isOpen(), null, { timeout: 120000 });
    await evaluate(() => V30.debrief.close());
    await frames(3);
    sameRecords(before, await records(g), 'after practising a retake');
    assert.deepEqual(errors, []);
});

// ---- Utility that stands somewhere ------------------------------------------------------------------------------------
// The bots' casts go through their own ability path (which agents were dealt does not matter: each caster is handed the
// ability for the cast), yours through the ability system's. Bots are told to place nothing else, in the call that starts
// the match: a defender's own setup (a dealt Cypher's camera and tripwire, an anchor) goes down in the first seconds of a
// live round, and on a slow runner those seconds had passed before a later call could switch it off.
test('walls, zones and devices of both squads and of yours are recorded, drawn in the map and in 3D, until they go', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, frames, evaluate, errors } = g;
    await evaluate(() => { if (mainMenu.open) mainMenu.hide(); document.getElementById('mode-match-btn').click(); V25.ai.v30.state().noUtil = true; });
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
    await evaluate(() => { matchMode.cfg = Object.assign({}, matchMode.cfg, { winTarget: 1, winByTwo: false }); });
    await toLive(g);
    const placed = await evaluate(() => {
        const S = V25.ai.v30.state();
        const own = S.tel.abilities;   // cast by the bots themselves before the casts below
        matchMode.phaseEndsAt = performance.now() + matchMode.cfg.roundMs;
        const up = (a) => a.kind !== 'player' && V25.ai.v30.isAlive(a);
        const mate = S.actors.find((a) => a.kind === 'ally' && up(a)), foe = S.actors.find((a) => a.kind === 'enemy' && up(a));
        const cast = (a, slot, kind, name, dx, dz) => {
            a.kit[slot] = { name, kind, charges: 1, maxCharges: 1, cooldownMs: 60000, readyAt: 0, cost: 0, durationMs: 10000 };
            a.suppressedUntil = 0;
            const p = V25.ai.v30.posOf(a);
            return V25.ai.dev.castAbility(a.id, slot, p.x + dx, p.z + dz);
        };
        const ok = [cast(mate, 'c', 'ice_wall', 'Barrier', 4, 1), cast(mate, 'q', 'slow_orb', 'Slow Orb', -5, 2), cast(mate, 'e', 'tripwire', 'Trapwire', 1, -3),
            cast(foe, 'c', 'molly', 'Molly', 3, 3), cast(foe, 'q', 'turret', 'Turret', -3, -2),
            cast(mate, 'c', 'stim_beacon', 'Stim Beacon', -2, -2), cast(mate, 'x', 'rendezvous_anchor', 'Rendezvous', 0, 0), cast(foe, 'x', 'ult_rewind', 'Run It Back', 0, 0)];
        agentSystem.castSageBarrierOrb(gameNow());
        agentSystem.castKilljoyTurret(gameNow());
        V25.ai.dev.fast(2500);
        const turret = S.aiDeployables.find((d) => d.kind === 'turret' && d.srcId === foe.id);
        const at = turret ? { x: turret.x, z: turret.z } : null;
        // gone early, as a device that fired is
        V25.ai.dev.fast(1500);
        if (turret) S.aiDeployables.splice(S.aiDeployables.indexOf(turret), 1);
        V25.ai.dev.fast(1500);
        return { own, ok, at, phase: matchMode.phase };
    });
    assert.deepEqual([placed.own, placed.ok, !!placed.at, placed.phase], [0, [true, true, true, true, true, true, true, true], true, 'live'], JSON.stringify(placed));
    await evaluate(() => {
        matchMode.endRound(false, 'YOUR TEAM WAS ELIMINATED', performance.now());
        V25.ai.dev.fast(1500);
    });
    await finishMatch(g);
    assert.equal((await evaluate(() => V30.debrief.open())).ok, true);
    await frames(3);
    // The moment with the most of it standing
    const seen = await evaluate((at) => {
        const isFoeTurret = (u) => u.type === 'device' && u.team === 'them' && Math.hypot(u.x - at.x, u.z - at.z) < 0.5;
        let best = { n: -1 }, firstT = null, lastT = null, gone = false;
        const end = (V30.debrief.seekRound(0, 1e9), V30.debrief.state().t);
        for (let t = 0; t <= end; t += 0.25) {
            V30.debrief.seekRound(0, t);
            const u = V30.debrief.state().utility;
            if (u.length > best.n) best = { n: u.length, t, u };
            if (u.some(isFoeTurret)) { if (firstT === null) firstT = t; lastT = t; } else if (lastT !== null) gone = true;
        }
        const c = document.querySelector('#v30-db .db-map').getContext('2d'), letters = [], fill = c.fillText;
        c.fillText = function (s) { letters.push(s); return fill.apply(this, arguments); };
        V30.debrief.seekRound(0, best.t);
        c.fillText = fill;
        return { best, letters, gone, stood: lastT === null ? 0 : lastT - firstT, key: document.querySelector('#v30-db .db-key').textContent };
    }, placed.at);
    const has = (type, kind, team) => seen.best.u.filter((u) => u.type === type && u.kind === kind && u.team === team).length;
    const all = JSON.stringify(seen.best.u);
    assert.ok(has('wall', '', 'us') >= 2, 'the teammate’s wall and yours: ' + all);
    assert.ok(has('zone', 'slow', 'us') >= 1 && has('zone', 'damage', 'them') >= 1, 'a slow zone and a fire zone: ' + all);
    assert.ok(has('device', 'trap', 'us') >= 1 && has('device', 'turret', 'them') >= 1 && has('device', 'turret', 'us') >= 1, 'a trap and both turrets: ' + all);
    assert.ok(has('device', 'anchor', 'us') >= 1 && has('device', 'anchor', 'them') >= 1, 'a bot’s teleport anchor and Run It Back point: ' + all);
    assert.ok(['D', 'S', 'T', 'X', '+', 'A'].every((l) => seen.letters.includes(l)), 'the map letters each kind: ' + JSON.stringify(seen.letters));
    assert.ok(/\+ stim/.test(seen.key) && /A teleport anchor/.test(seen.key) && /lines: walls/.test(seen.key), 'the key lists what is on the map: ' + seen.key);
    assert.doesNotMatch(seen.key, /C camera|strike lanes/);
    assert.ok(seen.gone && seen.stood > 1, 'the device that went is drawn until then and not after: ' + seen.stood);
    assert.match(seen.key, /D damage/);
    assert.doesNotMatch(seen.key, /not kept/);
    await frames(3);
    const solid = await evaluate(() => {
        const n = {};
        for (const m of scene.getObjectByName('v30-debrief-stage').children) if (m.visible && /^db-/.test(m.name)) n[m.name] = (n[m.name] || 0) + 1;
        return n;
    });
    assert.ok(solid['db-wall'] >= 2 && solid['db-zone'] >= 2 && solid['db-device'] >= 3, 'and in the 3D view: ' + JSON.stringify(solid));
    await shot(g, 'utility');
    await evaluate(() => V30.debrief.setCamera('top'));
    await shot(g, 'utility-top');
    await evaluate(() => V30.debrief.close());

    // Storage stays bounded: a round keeps 160 pieces and says how many more there were
    await evaluate(() => { if (mainMenu.open) mainMenu.hide(); document.getElementById('mode-match-btn').click(); });
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
    await evaluate(() => { matchMode.cfg = Object.assign({}, matchMode.cfg, { winTarget: 1, winByTwo: false }); });
    await toLive(g);
    await evaluate(() => {
        const S = V25.ai.v30.state();
        S.noUtil = true;
        matchMode.phaseEndsAt = performance.now() + matchMode.cfg.roundMs;
        const far = performance.now() + 1e7;
        for (let i = 0; i < 200; i++) S.aiZones.push({ srcId: 0, team: 'red', x: 300 + i, y: 0, z: 300, radius: 1, until: far, nextTickAt: far, tickMs: 1000, mesh: null });
        V25.ai.dev.fast(1000);
        matchMode.endRound(false, 'YOUR TEAM WAS ELIMINATED', performance.now());
        V25.ai.dev.fast(1500);
    });
    await finishMatch(g);
    const full = await evaluate(() => {
        V30.debrief.open({ round: 0 });
        V30.debrief.seekRound(0, 1e9);
        return { n: V30.debrief.state().utility.length, key: document.querySelector('#v30-db .db-key').textContent };
    });
    assert.ok(full.n > 100 && full.n <= 160, 'kept: ' + full.n);
    assert.match(full.key, /\d+ more pieces of utility this round are not kept/);
    await evaluate(() => V30.debrief.close());
    assert.deepEqual(errors, []);
});

// Every agent casts C, Q, E and X in a round of their own, and whatever any of it leaves standing has to be in that round's
// replay. The pools are read off the ability system itself, so a new one that stands somewhere fails here until it is
// recorded, or named below and under "Not recorded" in docs/architecture/ascension.md.
const STANDS_AS = {
    zone: ['slowZones', 'stimBeacons', 'gekkoMoshPits', 'vyseRazorvines', 'vipersPit', 'deadlockGravNets', 'waylaySaturateZones', 'fadeSeizeZones',
        'astraGravityWells', 'harborCoves', 'deadlockBarriers', 'vyseSteelGarden', 'kjLockdown', 'orbitalStrike', 'breachAftershocks', 'tejoGuidedSalvos',
        'astraNovaPulses', 'kayoFragments', 'vetoChokeholds', 'miksMPulses', 'isoKillContract'],
    device: ['kjTurrets', 'spycams', 'trapwires', 'deadlockSensors', 'vyseArcRoses', 'trademarks', 'zeroPointBlades', 'vetoInterceptors', 'recons', 'fadeHaunts',
        'leerEyes', 'chamberAnchor', 'waylayRefractBeacon', 'vetoCrosscutAnchor', 'phoenixAnchor', 'soulOrbs', 'isoEnergyOrbs', 'gekkoGlobules', 'yoruTether',
        'vyseShears'],
    wall: ['iceWalls', 'toxicScreens', 'harborHighTides', 'astraCosmicDivide', 'fastLanes', 'harborCascades', 'vyseShears:popped'],
    lane: ['breachFaultLines', 'tejoArmageddon', 'miksBassquake', 'waylayConvergentPaths']
};
// Moving things, instant effects and what goes with a player (smokes and mollies are recorded as their own events)
const NOT_STANDING = ['smokes', 'mollies', 'projectiles', 'flashes', 'windRings', 'shadowPortals', 'sovaBeam', 'neonBeam', 'soulTether', 'paranoiaWaves',
    'boomBots', 'yoruDecoys', 'skyePredators', 'skyeHawks', 'skyeSeekers', 'fadeProwlers', 'fadeNightfallWave', 'breachRollingThunder', 'isoContingencyWalls',
    'isoUndercutBolts', 'gekkoWingman', 'gekkoDizzy', 'gekkoThrash', 'deadlockCocoon', 'harborReckoning', 'tejoStealthDrones', 'vetoEvolutionAura', 'miksHarmonizeHalo'];
test('every agent’s every ability: whatever it leaves standing is in the replay', { timeout: 1500000 }, async () => {
    const g = await open();
    const { page, frames, evaluate, errors } = g;
    await evaluate(() => { if (mainMenu.open) mainMenu.hide(); document.getElementById('mode-match-btn').click(); });
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
    await evaluate(() => { matchMode.cfg = Object.assign({}, matchMode.cfg, { winTarget: 99, halfRounds: 99, winByTwo: false }); });
    await toLive(g);
    const agents = await evaluate(() => Object.keys(AGENT_DEFS));
    const cast = [];
    for (let i = 0; i < agents.length; i++) {
        const got = await evaluate(([id, last]) => {
            for (let k = 0; k < 4 && matchMode.phase !== 'live'; k++) { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); V25.ai.dev.fast(50); }
            const S = V25.ai.v30.state();
            S.noUtil = true;
            const keepUp = () => {   // the round stays on: nobody dies and the clock does not run out
                matchMode.phaseEndsAt = performance.now() + matchMode.cfg.roundMs;
                for (const e of enemyObjects) if (e.isActive && !e.hit) e.health = 1e6;
                for (const a of S.actors) if (a.kind === 'ally') a.hp = 1e6;
                game.health = 1000;
            };
            const step = (ms) => { keepUp(); V25.ai.dev.fast(ms); };
            const lists = () => Object.keys(agentSystem).filter((k) => k !== 'warmupMeshes' && k !== 'xrayMarkers' && k !== 'hudDiamonds').map((k) => {
                const v = agentSystem[k];
                return [k, Array.isArray(v) ? v : v && typeof v === 'object' && ('active' in v || 'inUse' in v) ? [v] : []];
            });
            const clear = () => {   // nothing of one agent's is left for the next one's round
                for (const [k, list] of lists()) for (const o of list) {
                    if (!o || typeof o !== 'object') continue;
                    if (k === 'iceWalls' && o.inUse) agentSystem.deactivateIceWall(o);
                    if ('inUse' in o) o.inUse = false;
                    if ('active' in o) o.active = false;
                    if (o.group) o.group.visible = false;
                }
                game.ultActiveUntil = 0; game.ultAgent = null; game.ultChargesLeft = 0;
            };
            clear();
            agentSystem.selectAgent(id);
            // Where each object stands: the middle of a wall or a lane, else its place
            const mid = (a, b) => [(a.x + b.x) / 2, (a.z + b.z) / 2];
            const ahead = (o, m) => [o.origin.x + o.dir.x * m, o.origin.z + o.dir.z * m];
            const places = (k, o) => {
                if (k === 'fastLanes') return [mid(o.leftStart, o.leftEnd), mid(o.rightStart, o.rightEnd)];
                if (k === 'tejoArmageddon') return [ahead(o, 14)];
                if (k === 'miksBassquake' || k === 'waylayConvergentPaths') return [ahead(o, o.length / 2)];
                if (k === 'breachFaultLines' || (o.startPos && o.endPos && (k !== 'vyseShears' || o.popped))) return [mid(o.startPos, o.endPos)];
                const p = o.position || (o.group && o.group.position);
                return p ? [[p.x, p.z]] : [];
            };
            const up = () => {
                const out = [];
                for (const [k, list] of lists()) list.forEach((o, n) => {
                    if (o && typeof o === 'object' && (o.inUse || o.active)) places(k, o).forEach((p, m) => out.push({ key: `${k}#${n}#${m}`, pool: k === 'vyseShears' && o.popped ? 'vyseShears:popped' : k, x: p[0], z: p[1] }));
                });
                return out;
            };
            const found = new Map();
            const look = () => {   // what is there, and in the same place a moment later
                const was = new Map(up().map((u) => [u.key, u]));
                step(200);
                for (const u of up()) {
                    const w = was.get(u.key);
                    if (w && Math.hypot(w.x - u.x, w.z - u.z) < 0.05) found.set(`${u.pool} ${u.x.toFixed(1)} ${u.z.toFixed(1)}`, u);
                }
            };
            const errs = [];
            const press = (slot) => {
                const st = agentSystem.stateByAgent[id];
                for (const s of ['c', 'q', 'e']) if (st[s]) { st[s].charges = st[s].maxCharges || 1; st[s].readyAt = 0; st[s].rechargeEnd = 0; }
                game.ultPoints = 20;
                keepUp();
                try { agentSystem.castAbility(slot); } catch (e) { errs.push(slot + ': ' + e.message); }
            };
            for (const slot of ['c', 'q', 'e']) { press(slot); step(150); }
            look();
            if (id === 'harbor') press('c');   // the Cascade is stopped where it has got to
            step(800);
            look();   // (Fade's Haunt is up for a short while only)
            step(1400);
            if (id === 'yoru') agentSystem.yoruTether.velocity.set(0, 0, 0);   // (as against a wall)
            look();
            if (id === 'gekko') { step(3000); look(); }   // the creatures' globules
            if (id === 'vyse') {   // an enemy walks into the Shear
                const shear = agentSystem.vyseShears.find((o) => o.inUse), foe = enemyObjects.find((e) => e.isActive && !e.hit);
                foe.mesh.position.set(shear.position.x, foe.mesh.position.y, shear.position.z);
                step(100);
                look();
            }
            press('x');
            step(100);
            look();
            const foe = enemyObjects.find((e) => e.isActive && !e.hit);   // and what a kill leaves
            foe.health = 1;
            damageEnemyActor(foe, 9999, performance.now(), Date.now(), 'Test', 'torso');
            look();
            step(400);
            const phase = matchMode.phase;
            if (last) matchMode.cfg = Object.assign({}, matchMode.cfg, { winTarget: matchMode.them + 1 });
            matchMode.endRound(false, 'YOUR TEAM WAS ELIMINATED', performance.now());
            V25.ai.dev.fast(1500);
            clear();
            return { id, active: game.activeAgent, phase, errs, found: [...found.values()] };
        }, [agents[i], i === agents.length - 1]);
        assert.deepEqual([got.active, got.phase, got.errs], [agents[i], 'live', []], agents[i]);
        cast.push(got);
        await frames(1);
    }
    await finishMatch(g);
    assert.equal((await evaluate(() => V30.debrief.open())).ok, true);
    // Everything each round's replay shows standing at some moment
    const shown = await evaluate((n) => {
        const rounds = [];
        for (let i = 0; i < n; i++) {
            const end = (V30.debrief.seekRound(i, 1e9), V30.debrief.state().t), all = new Map();
            for (let t = -6; t <= end + 0.2; t += 0.2) {
                V30.debrief.seekRound(i, Math.min(t, end));
                for (const u of V30.debrief.state().utility) all.set(`${u.type} ${u.x} ${u.z}`, u);
            }
            rounds.push([...all.values()]);
        }
        return rounds;
    }, cast.length);
    const known = Object.values(STANDS_AS).flat();
    const unknown = [], missing = [];
    let checked = 0;
    cast.forEach((c, i) => {
        for (const f of c.found) {
            if (NOT_STANDING.includes(f.pool)) continue;
            if (!known.includes(f.pool)) { unknown.push(`${c.id}: ${f.pool}`); continue; }
            const types = Object.keys(STANDS_AS).filter((t) => STANDS_AS[t].includes(f.pool));
            checked++;
            if (!shown[i].some((u) => types.includes(u.type) && Math.hypot(u.x - f.x, u.z - f.z) < 0.6)) missing.push(`${c.id}: ${f.pool} at ${f.x.toFixed(1)}, ${f.z.toFixed(1)}`);
        }
    });
    assert.deepEqual(unknown, [], 'a pool that stands, neither recorded nor named as not recorded');
    assert.deepEqual(missing, [], 'standing in the round and not in its replay');
    // and the casts did put all of it there
    const seen = new Set(cast.flatMap((c) => c.found.map((f) => f.pool)));
    assert.deepEqual(known.filter((k) => !seen.has(k)), [], `of ${checked} standing objects, every pool was met`);

    // A strike lane in 3D, and the key names the shapes of the round shown
    const at = await evaluate((i) => {
        const end = (V30.debrief.seekRound(i, 1e9), V30.debrief.state().t);
        for (let t = 0; t <= end; t += 0.2) {
            V30.debrief.seekRound(i, t);
            if (V30.debrief.state().utility.some((u) => u.type === 'lane')) break;
        }
        return document.querySelector('#v30-db .db-key').textContent;
    }, agents.indexOf('tejo'));
    assert.match(at, /bands: strike lanes/);
    assert.doesNotMatch(at, /lines: walls|A teleport anchor|not kept/);
    await frames(3);
    assert.ok(await evaluate(() => scene.getObjectByName('v30-debrief-stage').children.some((m) => m.name === 'db-lane' && m.visible)), 'the lane is in the 3D view');
    await shot(g, 'utility-lane');
    await evaluate(() => V30.debrief.close());
    assert.deepEqual(errors, []);
});

// ---- Found in review --------------------------------------------------------------------------------------------------
// A one-round quick match, lost, with a little fighting in it
async function oneRound(g, atBuy) {
    const { page, evaluate, frames } = g;
    await evaluate(() => { if (mainMenu.open) mainMenu.hide(); document.getElementById('mode-match-btn').click(); });
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
    await evaluate(() => { matchMode.cfg = Object.assign({}, matchMode.cfg, { winTarget: 1, winByTwo: false }); });
    if (atBuy) { await evaluate(atBuy); await frames(2); }
    await loseRound(g, 4);
    await finishMatch(g);
}
const standingNow = (g) => g.evaluate(() => {
    const at = (v) => [Math.round(v.x * 10) / 10, Math.round(v.z * 10) / 10];
    return { map: game.mapPreset, you: at(characterController.position), bots: enemyObjects.filter((e) => e.isActive && !e.hit).map((e) => at(e.mesh.position)) };
});

test('review: a paused session behind the replay keeps its clock, its places and its menu, and no game key reaches it', { timeout: 900000 }, async () => {
    const g = await open({ initScript: fakePad });
    const { page, frames, evaluate, errors } = g;
    await oneRound(g);
    const map = await evaluate(() => V30.debrief.record().mapId);
    // A retake with the spike down, on another map, paused
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    await frames(4);
    await evaluate((m) => tacticalDirector.cycleMapPreset(m === 'bind' ? 'ascent' : 'bind'), map);
    await evaluate(() => tacticalDirector.setGameMode('retake'));
    await frames(6);
    await evaluate(() => mainMenu.show('pause'));
    await frames(4);
    // What the spike's clock had left when it was last held: it never changes while held, however long the frames are
    // (read against performance.now() it was stale by up to a frame)
    const left = () => evaluate(() => tacticalDirector.spikeDetonateAt - mainMenu._lastNow);
    const before = await standingNow(g), clock = await left();
    assert.equal(await evaluate(() => tacticalDirector.spikeState), 'planted');
    assert.ok(before.bots.length > 0);
    assert.equal((await evaluate(() => V30.debrief.open())).ok, true);
    await page.waitForTimeout(4000);
    await frames(3);
    // The controller was in use and the window loses focus: the pause menu must not rise underneath the replay
    await evaluate(() => window.__tap(14));
    await frames(2);
    await evaluate(() => window.dispatchEvent(new Event('blur')));
    await frames(3);
    assert.deepEqual(await evaluate(() => [V30.debrief.isOpen(), mainMenu.open]), [true, false], 'the replay is still what is on screen');
    await evaluate(() => window.dispatchEvent(new Event('focus')));
    // A mode key held with Control is still the game's mode key: it stops here
    await page.keyboard.press('Control+F7');
    await frames(3);
    assert.deepEqual(await evaluate(() => [V30.debrief.isOpen(), matchMode.active]), [true, false], 'no match was started behind the replay');
    await evaluate(() => V30.debrief.close());
    await frames(3);
    const after_ = await standingNow(g), clockAfter = await left();
    // (the margin is for the few milliseconds between one holder of the clock letting go and the next taking it)
    assert.ok(Math.abs(clockAfter - clock) < 250, `the retake clock stood still: ${Math.round(clock)} then ${Math.round(clockAfter)}`);
    assert.deepEqual(after_, before, 'map, player and bots are where the pause left them');

    // Asked for while a match is being played, a retry definition changes nothing
    await evaluate(() => { mainMenu.hide(); tacticalDirector.setGameMode('match'); });
    await page.waitForFunction(() => matchMode.active && V25.ai.v30.state().active, null, { timeout: 120000 });
    await toLive(g);
    await frames(3);
    const live = await standingNow(g);
    assert.notEqual(live.map, map, 'the match is on another map than the recording');
    const asked = await evaluate(() => { const r = V30.debrief.retryDef(0, 'start'); return { ok: r.ok, reason: r.reason }; });
    assert.deepEqual(asked, { ok: false, reason: 'Replay is available only after the match is over.' });
    assert.deepEqual((await standingNow(g)).you, live.you, 'the player was not moved');
    assert.deepEqual(errors, []);
});

test('review: a restarted practice still comes back, a knife in hand does not cost the rifle, an unplayed match keeps the last replay', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, frames, evaluate, errors } = g;
    await oneRound(g, () => { loadout.primary = 'vandal'; applyGunDef('vandal'); switchWeapon('knife'); });
    const at = await evaluate(() => { const b = document.getElementById('v30-db-open').getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), innerHeight]; });
    assert.ok(at[0] >= 0 && at[1] <= at[2], 'MATCH DEBRIEF is on the screen at 1280x720 (top, bottom, height): ' + at.join(', '));
    const def = await evaluate(() => V30.debrief.retryDef(0, 'start').def);
    assert.equal(def.team[0].weapon, 'vandal', 'the rifle you owned, though the knife was out when the round went live');

    await page.click('#v30-db-open');
    await page.click('#v30-db [data-db="tab"][data-v="retry"]');
    await page.click('#v30-db [data-db="retry"][data-v="start"]');
    const running = async () => {
        await page.waitForFunction(() => V30.scenario.active() && (matchMode.phase === 'buy' || matchMode.phase === 'live'), null, { timeout: 180000 });
        await toLive(g);
    };
    const result = async (button) => {
        await evaluate(() => matchMode.endRound(false, 'YOUR TEAM WAS ELIMINATED', performance.now()));
        await page.waitForSelector(`#v30-md-result [data-r="${button}"]`, { timeout: 60000 });
        await page.waitForTimeout(900);
        await page.click(`#v30-md-result [data-r="${button}"]`);
    };
    await running();
    await result('restart');
    await frames(4);
    await running();
    await result('exit');
    await page.waitForFunction(() => V30.debrief.isOpen(), null, { timeout: 60000 });
    await frames(3);
    assert.equal((await state(g)).tab, 'retry');
    const runs = await evaluate(() => (document.querySelector('#v30-db .db-body').textContent.match(/From the round start: lost/g) || []).length);
    assert.equal(runs, 2, 'both runs are listed');
    await evaluate(() => V30.debrief.close());
    await frames(3);

    // A match left during its first round never counted: the recording of the one before is still there
    const kept = await evaluate(() => V30.debrief.record().matchId);
    await evaluate(() => { if (mainMenu.open) mainMenu.hide(); tacticalDirector.setGameMode('match'); });
    await page.waitForFunction(() => matchMode.active && V25.ai.v30.state().active, null, { timeout: 120000 });
    await toLive(g);
    await fight(g, 2);
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    await frames(4);
    assert.equal(await evaluate(() => V30.debrief.record().matchId), kept);
    assert.deepEqual(errors, []);
});

test('review: a damaged stored recording is not offered at headquarters', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, evaluate, errors } = g;
    const fx = await evaluate(() => {
        // (a manager's fixtures can be simulated, which gives a last result without playing one)
        V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'coach', seed: 2024 });
        const offer = V30.career.offers()[0];
        if (offer) V30.career.accept(offer.id);
        const sim = V30.career.simulateFixture();
        if (!sim.ok) throw new Error('simulate: ' + sim.reason);
        return { fixtureId: V30.career.lastResult().fixtureId, careerId: V30.career.active().id };
    });
    // A record of the right version for the right fixture whose round has lost its events
    await evaluate((fx) => new Promise((resolve, reject) => {
        const req = indexedDB.open('valorant_v30_debrief', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('rec');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
            const db = req.result, tx = db.transaction('rec', 'readwrite');
            tx.objectStore('rec').put({ v: 1, matchId: 'x', mapId: 'ascent', variant: 'match', ranked: false, fixtureId: fx.fixtureId, careerId: fx.careerId,
                actors: [{ key: 'player', team: 'us', you: true, name: 'You', agent: 'omen' }], sites: [], explain: {}, grid: new Uint8Array(1152), result: { us: 4, them: 1 },
                rounds: [{ n: 1, side: 'attack', count: 2, t: new Float32Array([0, 1]), pos: new Int16Array(6), att: new Uint8Array(12) }] }, 'fixture');
            tx.oncomplete = () => { db.close(); resolve(); };
        };
    }), fx);
    await evaluate(() => { if (!mainMenu.open) mainMenu.show('pause'); V30.hq.open('home'); });
    await page.waitForSelector('.hq-last .db-hq', { timeout: 60000 });
    await page.waitForTimeout(1500);
    assert.equal(await evaluate(() => !!document.querySelector('.hq-last [data-v30-db]')), false, 'no button for a recording that cannot be read');
    assert.deepEqual(errors, []);
});

test('review: on a ranked result at 1280x720 the MATCH DEBRIEF button is on the screen', { timeout: 900000 }, async () => {
    const g = await open();
    const { page, frames, evaluate, errors } = g;
    await evaluate(() => { mainMenu.show('pause'); mainMenu.setView('ranked'); });
    await frames(2);
    await evaluate(() => document.querySelector('[data-act="playranked"]').click());
    await page.waitForFunction(() => matchMode.active && matchMode.ranked && V25.ai.v30.state().active, null, { timeout: 120000 });
    await evaluate(() => { matchMode.cfg = Object.assign({}, matchMode.cfg, { winTarget: 1, winByTwo: false }); });
    await loseRound(g, 4);
    await finishMatch(g);
    await frames(3);
    const at = await evaluate(() => {
        const b = document.getElementById('v30-db-open').getBoundingClientRect();
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return { top: Math.round(b.top), bottom: Math.round(b.bottom), height: innerHeight, hit: hit && hit.id };
    });
    assert.ok(at.top >= 0 && at.bottom <= at.height, 'the button is inside the screen: ' + JSON.stringify(at));
    assert.equal(at.hit, 'v30-db-open', 'and nothing covers it');
    await page.click('#v30-db-open');
    await frames(3);
    assert.equal((await state(g)).from, 'result');
    await page.keyboard.press('Escape');
    await frames(3);
    assert.deepEqual(errors, []);
});

test('review: a respawn waits with the other timers while the game is held', { timeout: 600000 }, async () => {
    const g = await open();
    const { page, frames, evaluate, errors } = g;
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    await page.waitForFunction(() => enemyObjects.some((e) => e.isActive && !e.hit), null, { timeout: 60000 });
    // A bot is killed (its respawn is 10 s off) and the pause menu goes up for longer than that
    const down = await evaluate(() => {
        const i = enemyObjects.findIndex((e) => e.isActive && !e.hit);
        damageEnemyActor(enemyObjects[i], 9999, performance.now(), Date.now(), 'Test', 'torso');
        mainMenu.show('pause');
        return i;
    });
    await frames(3);
    const at = await evaluate((i) => [enemyObjects[i].hit, enemyObjects[i].mesh.position.x, enemyObjects[i].mesh.position.z], down);
    assert.equal(at[0], true);
    await page.waitForTimeout(11000);
    await frames(3);
    assert.deepEqual(await evaluate((i) => [enemyObjects[i].hit, enemyObjects[i].mesh.position.x, enemyObjects[i].mesh.position.z], down), at, 'still down, where it fell');
    // What is left of the wait is read in the call that resumes: on a slow machine a few frames take longer than the
    // whole 10 s, and the bot, rightly, is up again by then
    const back = await evaluate((i) => {
        mainMenu.resume();
        const e = enemyObjects[i];
        const due = actorEvents.find((x) => x.actor === e && x.generation === e.generation);
        return { hit: e.hit, due: due ? due.at : 0, left: due ? due.at - performance.now() : 0 };
    }, down);
    assert.equal(back.hit, true);
    assert.ok(back.left > 8000 && back.left <= 10000, 'and most of the wait is still to come: ' + back.left);
    await page.waitForFunction((i) => !enemyObjects[i].hit, down, { timeout: 120000 });
    assert.ok(await evaluate((due) => performance.now() >= due, back.due), 'and it is not up before its time');
    assert.deepEqual(errors, []);
});
