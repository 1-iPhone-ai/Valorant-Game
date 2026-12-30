// Ascension saves and data safety (V3.0 blocks STORE, CAREER, HQ, MODES): another tab changing the same slot, a full
// browser store, a checkpoint written elsewhere, leaving after the deciding round, and hostile imported careers.
// Another tab is played by writing to storage behind the loaded career's back (V30.store.save and saveLive do not
// tell it anything).
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { bootStandIn: boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const open = async (options) => {
    const g = await boot(Object.assign({ file: GAME, quality: 'low' }, options));
    // Playwright's 30 s default for a click, a fill or a screenshot can run out on a slow runner (software-rendered frames):
    // they get the harness's loading budget
    g.page.setDefaultTimeout(180000);
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    return g;
};
const reload = async (g) => {
    await g.page.reload();
    await g.page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0 && V26.competitive.state().booted, null, { timeout: 180000 });
    await g.evaluate(() => setQualitySettings('low'));
    await g.frames(6);
};
const skipPhase = (g) => g.evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
// Skips the named phase only if the match is still in it, looked at and skipped in one call: at a few seconds a frame a buy
// phase runs out between two calls, and "skipping" it then timed out the live round that had followed
const skipFrom = (g, phase) => g.evaluate((p) => {
    if (matchMode.phase !== p) return false;
    matchMode.phaseEndsAt = performance.now(); replayDirector.stop();
    return true;
}, phase);
// Ends the round in play: a win by eliminating every defender through the damage path, a loss through the engine
async function playRound(g, won) {
    if (await skipFrom(g, 'post')) await g.frames(3);
    if (await skipFrom(g, 'buy')) await g.frames(3);
    const before = await g.evaluate(() => matchMode.us + matchMode.them);
    for (let i = 0; i < 12; i++) {
        await g.evaluate((won) => {
            if (!won) matchMode.endRound(false, 'TEST', performance.now());
            else for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso');
            // The pause after the round is held from the moment it begins: its 4.5 s can pass before the caller reads it
            if (matchMode.phase === 'post') matchMode.phaseEndsAt = performance.now() + 600000;
        }, won);
        await g.frames(3);
        if (await g.evaluate((b) => matchMode.us + matchMode.them > b, before)) return;
    }
    assert.fail('the round did not end');
}
// A new player career in slot 1 on a starter's trial, its first fixture due
const signUp = (g) => g.evaluate(() => {
    game.userSettings.aiSquad = 'off';
    const made = V30.career.create({ slot: 1, overwrite: true, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
    const accepted = V30.career.accept(V30.career.offers().find((o) => o.role === 'starter').id);
    return { ok: made.ok && accepted.ok, fx: V30.career.nextFixture().id };
});

test('Saves: a slot another tab changed is adopted or left alone, and a full store at creation does not wedge the career', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const st = V30.store, cr = V30.career, out = {};
        const copy = () => JSON.parse(JSON.stringify(cr.active()));
        const add = () => { const x = cr.mutate((c) => { c.money += 1; }, 't'); return [x.ok, x.saved, x.saveReason]; };
        // Another tab empties the slot and fills it: storage only, this tab hears nothing
        const otherTab = (data) => {
            for (const k of Object.keys(localStorage)) if (k.startsWith(st.key(1))) localStorage.removeItem(k);
            st.save(1, data);
        };
        cr.create({ slot: 1, name: 'Ash', role: 'CONTROLLER', agent: 'omen', region: 'north', seed: 5 });
        cr.commit('t'); cr.commit('t');   // well ahead of a freshly filled slot's sequence

        // The same career, put back into an emptied slot by another tab (an import there): its sequence starts again
        const theirs = copy(); theirs.money = 555555;
        otherTab(theirs);
        out.adopt = [add(), cr.active().money, st.load(1).data.money];

        // A different career in the slot: not one byte of it is written over
        const other = copy(); other.id = 'car_other1'; other.profile.name = 'Bea'; other.money = 42;
        otherTab(other);
        const bytes = localStorage.getItem(st.key(1));
        out.replaced = [add(), add()];
        out.play = cr.playFixture().reason;
        out.kept = [localStorage.getItem(st.key(1)) === bytes, st.load(1).data.profile.name, cr.active().profile.name];
        V30.hq.open('slots');
        out.buttons = Array.from(document.querySelectorAll('.hq-btn[data-v="1"]')).map((b) => b.dataset.a);

        // The browser store fills up as a new career replaces this one; room is made afterwards
        cr.load(1);
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('valorant_v30_career')) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); };
        const made = cr.create({ slot: 1, overwrite: true, name: 'Nia', role: 'SENTINEL', region: 'sun', seed: 99 });
        Storage.prototype.setItem = set;
        out.full = [made.ok, made.saved, made.reason, st.peek(1).s.name];
        out.after = [add(), st.peek(1).s.name];
        return out;
    });
    assert.deepEqual(r.adopt, [[true, true, null], 555556, 555556]);
    assert.deepEqual(r.replaced, [[true, false, 'replaced'], [true, false, 'replaced']]);
    assert.equal(r.play, 'replaced', 'no match is started that could not be saved');
    assert.deepEqual(r.kept, [true, 'Bea', 'Ash']);
    assert.ok(r.buttons.includes('load') && !r.buttons.includes('resume'), 'the other career is loaded, not continued: ' + r.buttons);
    assert.deepEqual(r.full, [true, false, 'quota', 'Bea']);
    assert.deepEqual(r.after, [[true, true, null], 'Nia']);
    assert.deepEqual(g.errors.filter((e) => !/career/.test(e)), []);
});

test('Saves: a fixture half played elsewhere is resumed, not restarted or signed away, and counts as played once decided', { timeout: 900000 }, async () => {
    const g = await open();
    const s = await signUp(g);
    assert.equal(s.ok, true);
    const before = await g.evaluate(() => V30.store.exportCode(1).code);
    await g.evaluate(() => V30.career.playFixture());
    await g.frames(4);
    await playRound(g, true);
    // Another tab's checkpoint: kept, the career put back to before the fixture, then written as that tab would
    const r = await g.evaluate((before) => {
        const cp = V30.store.loadLive(1);
        tacticalDirector.setGameMode('wave');
        const back = V30.store.importCode(1, before);
        V30.store.saveLive(1, cp);
        return { back: back.ok, held: [cp.us, cp.them, cp.round], applied: V30.career.active().applied.length };
    }, before);
    assert.deepEqual(r, { back: true, held: [1, 0, 2], applied: 0 });

    // Offers that arrive mid-season cannot be used to walk out of the half-played fixture
    const signed = await g.evaluate(() => {
        const t = V30.career.active().contract.teamId;
        const offered = V30.career.mutate((c) => {
            c.offers = [{ id: 'o_test', kind: 'transfer', teamId: c.world.teams.find((x) => x.id !== t).id, team: 'X', role: 'starter', salary: 100, bonus: 0, seasons: 1, guarantee: 0, goal: '', fit: 1, pros: [], cons: [] }];
        }, 't');
        const a = V30.career.accept('o_test');
        return [offered.ok, a.ok, a.reason, V30.career.active().contract.teamId === t];
    });
    assert.deepEqual(signed, [true, false, 'live', true]);

    const resumed = await g.evaluate(() => { const x = V30.career.playFixture(); return [x.ok, matchMode.us, matchMode.them, matchMode.round]; });
    assert.deepEqual(resumed, [true, 1, 0, 2]);
    await g.frames(4);
    for (let i = 0; i < 3; i++) await playRound(g, true);
    assert.deepEqual(await g.evaluate(() => [matchMode.phase, matchMode.us, matchMode.them, matchMode.isMatchDecided()]), ['post', 4, 0, true]);
    // A mode key in the pause after the deciding round: nothing left to forfeit, so no question, and the win stands
    await g.page.keyboard.press('F1');
    await g.frames(3);
    const out = await g.evaluate(() => {
        const res = V30.career.lastResult(), c = V30.career.active();
        return { mode: currentModeId(), asked: /LEAVE THE CAREER MATCH/.test(document.body.innerText), res: [res.fixtureId, res.us, res.them, res.won, res.forfeit], applied: c.applied.slice(), live: V30.store.loadLive(1) };
    });
    assert.deepEqual(out, { mode: 'wave', asked: false, res: [s.fx, 4, 0, true, false], applied: [s.fx], live: null });
    assert.deepEqual(g.errors.filter((e) => !/career/.test(e)), []);
});

test('Saves: a result the full browser store could not keep survives the next fixture and is applied on reload', { timeout: 900000 }, async () => {
    const g = await open();
    const s = await signUp(g);
    await g.evaluate(() => V30.career.playFixture());
    await g.frames(4);
    // The career copy no longer fits, the small checkpoint still does
    await g.evaluate(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (/^valorant_v30_career1(_staging|_prev)?$/.test(String(k))) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); };
    });
    for (let i = 0; i < 4; i++) await playRound(g, true);
    await skipPhase(g);
    await g.page.waitForFunction(() => matchMode.phase === 'over', null, { timeout: 60000 });
    const held = () => g.evaluate(() => { const cp = V30.store.loadLive(1); return cp && [cp.fixtureId, !!cp.decided, cp.us, cp.them]; });
    assert.deepEqual(await held(), [s.fx, true, 4, 0]);

    // The next fixture is played, then left: neither writes over the result still waiting to be saved
    const next = await g.evaluate(() => { tacticalDirector.setGameMode('wave'); const f = V30.career.nextFixture().id; V30.career.playFixture(); return f; });
    assert.notEqual(next, s.fx);
    await g.frames(4);
    await playRound(g, false);
    assert.deepEqual(await held(), [s.fx, true, 4, 0]);
    await g.evaluate(() => tacticalDirector.setGameMode('wave'));
    assert.deepEqual(await held(), [s.fx, true, 4, 0]);

    await reload(g);
    const after1 = await g.evaluate(() => {
        const c = V30.career.active(), res = V30.career.lastResult();
        return { applied: c.applied.slice(), res: [res.fixtureId, res.us, res.them, res.won], week: c.world.week, matches: c.history.length, live: V30.store.loadLive(1) };
    });
    assert.deepEqual(after1, { applied: [s.fx], res: [s.fx, 4, 0, true], week: 2, matches: 1, live: null });
});

test('Saves: a tampered career that would break the screens or stick the calendar is refused on import', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const st = V30.store, cr = V30.career;
        const bodyOf = () => { const raw = localStorage.getItem(st.key(1)); return raw.slice(raw.indexOf('\n') + 1); };
        cr.create({ slot: 1, name: 'Tess', region: 'north', seed: 2024 });   // a new player: trial offers on the table
        const offered = bodyOf();
        cr.create({ slot: 1, overwrite: true, name: 'Mara', path: 'coach', region: 'verd', seed: 9 });
        for (let i = 0; i < 6; i++) { const x = cr.nextFixture() ? cr.simulateFixture() : cr.advance(); if (!x.ok) return { failed: x }; }
        const body = bodyOf();
        // A code as the game writes it, around an edited body
        const encode = (text) => {
            const head = { m: 'ascension', f: 1, v: 1, seq: 1, t: 0, len: text.length, sum: V30.hash(text).toString(16).padStart(8, '0'), s: {} };
            return 'ASC1.' + btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(head) + '\n' + text)).toString());
        };
        const edits = {
            untouched: () => {},
            worldDifficulty: (c) => { c.world.difficulty = 'toString'; },
            profileDifficulty: (c) => { c.profile.difficulty = 'constructor'; },
            potential: (c) => { delete c.world.players[0].pot; },
            chemistry: (c) => { c.world.teams[0].chem = true; },
            newsEntry: (c) => { c.world.news.push(null); },
            hallEntry: (c) => { c.world.hof.push(null); },
            recordEntry: (c) => { c.world.records.push(7); },
            ratingTally: (c) => { c.season.rm = 'x'; },
            extraRegion: (c) => { c.world.regions.push('nowhere'); }
        };
        const offerEdits = {
            offered: () => {},
            offerWithoutReasons: (c) => { delete c.offers[0].pros; },
            offerReasonsAsText: (c) => { c.offers[0].cons = 'many'; },
            offerFit: (c) => { c.offers[0].fit = 'x'; }
        };
        const out = {};
        for (const [base, set] of [[body, edits], [offered, offerEdits]]) {
            for (const [name, edit] of Object.entries(set)) {
                const c = JSON.parse(base);
                edit(c);
                const x = st.importCode(2, encode(JSON.stringify(c)));
                out[name] = x.ok ? 'ok' : x.reason;
                st.remove(2);
            }
        }
        return out;
    });
    const refused = ['worldDifficulty', 'profileDifficulty', 'potential', 'chemistry', 'newsEntry', 'hallEntry', 'recordEntry', 'ratingTally', 'extraRegion',
        'offerWithoutReasons', 'offerReasonsAsText', 'offerFit'];
    assert.deepEqual(r, Object.assign({ untouched: 'ok', offered: 'ok' }, Object.fromEntries(refused.map((k) => [k, 'invalid']))));
    assert.deepEqual(g.errors.filter((e) => !/career|save/i.test(e)), []);
});

test('Saves: switching browser storage off does not delete saved careers on a single click', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        V30.career.create({ slot: 1, name: 'Tess', region: 'north', seed: 7 });
        const click = () => document.getElementById('settings-ls-toggle-btn').click();
        const state = () => [game.userSettings.localStorageEnabled, V30.store.list().filter((x) => !x.empty).length];
        const out = [];
        click(); out.push(state());
        click(); out.push(state());
        return out;
    });
    assert.deepEqual(r, [[true, 1], [false, 0]]);
    assert.deepEqual(g.errors, []);
});

test('Saves: training history and plays another tab saved are kept', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const TK = 'valorant_v30_training', PK = 'valorant_v30_playbook';
        V30.training.seed('gridshot', 5);   // this tab has read its history
        const play = V30.playbook.draftFrom(V30.playbook.plays('attack', game.mapPreset)[0].id);
        play.name = 'MINE';
        const first = V30.playbook.save(0, play);
        // Another tab records a run and a call, and saves a play of its own
        const t = JSON.parse(localStorage.getItem(TK));
        t.runs.push({ d: 'gridshot', s: 5, g: 'vandal', t: 1000, v: 4200, m: { score: 4200 } });
        t.calls.push({ t: 2000, m: 'other', r: 1, side: 'attack', type: 'execute', used: 0, planned: 0, won: true, ctx: 'match' });
        t.seeds.tracking = 9;
        localStorage.setItem(TK, JSON.stringify(t));
        const p = JSON.parse(localStorage.getItem(PK));
        p.slots[1] = Object.assign({}, p.slots[0], { name: 'THEIRS' });
        localStorage.setItem(PK, JSON.stringify(p));
        // Then this tab saves again
        V30.training.seed('flick', 7);
        const second = V30.playbook.save(2, play);
        const after = JSON.parse(localStorage.getItem(TK));
        return {
            saved: [first.ok, second.ok],
            runs: after.runs.map((x) => x.v), calls: after.calls.map((x) => x.m), seeds: [after.seeds.gridshot, after.seeds.flick, after.seeds.tracking],
            plays: JSON.parse(localStorage.getItem(PK)).slots.slice(0, 3).map((x) => x && x.name)
        };
    });
    assert.deepEqual(r, { saved: [true, true], runs: [4200], calls: ['other'], seeds: [5, 7, 9], plays: ['MINE', 'THEIRS', 'MINE'] });
    assert.deepEqual(g.errors, []);
});

test('Saves: a player with as much money as a save may hold is still paid and plays on', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career;
        cr.create({ slot: 1, name: 'Juno', path: 'player', role: 'SENTINEL', agent: 'sage', region: 'sun', seed: 404 });
        cr.accept(cr.offers()[1].id);
        // On the bench, so the fixture can be simulated, with the balance at the bound a save code may carry
        const set = cr.mutate((c) => {
            c.status = 'active'; c.trialLeft = 0; c.contract.role = 'bench'; c.coachTrust = 10; c.money = 1e9;
            const t = c.world.teams.find((x) => x.id === c.contract.teamId);
            if (!t.st.includes('az_you')) return;
            const sub = t.bn.find((id) => id !== 'az_you');
            t.st[t.st.indexOf('az_you')] = sub;
            t.bn[t.bn.indexOf(sub)] = 'az_you';
        }, 't');
        const played = cr.simulateFixture();
        return { set: set.ok, played: [played.ok, played.reason || null], money: cr.active().money, salary: cr.active().contract.salary > 0, matches: cr.active().history.length };
    });
    assert.deepEqual(r, { set: true, played: [true, null], money: 1e9, salary: true, matches: 1 });
    assert.deepEqual(g.errors, []);
});

test('Saves: a career created while the store was full is the one played once there is room', { timeout: 900000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const st = V30.store, cr = V30.career;
        cr.create({ slot: 1, name: 'Ash', region: 'north', seed: 5 });
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('valorant_v30_career')) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); };
        const made = cr.create({ slot: 1, overwrite: true, name: 'Mara', path: 'coach', region: 'verd', seed: 9 });
        Storage.prototype.setItem = set;   // room is made
        V30.hq.open('slots');
        const buttons = Array.from(document.querySelectorAll('.hq-btn[data-v="1"]')).map((b) => b.dataset.a);
        const play = cr.playFixture();
        return { made: [made.ok, made.saved, made.reason], resume: buttons.includes('resume'), play: [play.ok, play.reason || null], stored: st.peek(1).s.name };
    });
    assert.deepEqual(r, { made: [true, false, 'quota'], resume: true, play: [true, null], stored: 'Mara' });
    await g.evaluate(() => tacticalDirector.setGameMode('wave'));
    assert.deepEqual(g.errors.filter((e) => !/career/.test(e)), []);
});
