// Ascension career core (V3.0 blocks STORE, WORLD, CAREER): the circuit over ten seasons, the save slots and their
// failure cases, and a real career played through the game's match engine across page reloads.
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
// Skipping a phase also skips any round-highlight replay (the post-round pause waits for it)
const skipPhase = (g) => g.evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
// Starts the fixture and holds its buy phase open: the briefing card goes when the first round goes live, which a slow
// machine can reach before the card is read (winRound skips the buy phase)
const playHeld = (g) => g.evaluate(() => { const r = V30.career.playFixture(); matchMode.phaseEndsAt = performance.now() + 600000; return r; });
// Skips the named phase only if the match is still in it, looked at and skipped in one call: at a few seconds a frame a buy
// phase runs out between two calls, and "skipping" it then timed out the live round that had followed
const skipFrom = (g, phase) => g.evaluate((p) => {
    if (matchMode.phase !== p) return false;
    matchMode.phaseEndsAt = performance.now(); replayDirector.stop();
    return true;
}, phase);
// Wins the round in play: out of the buy phase, then every defender is eliminated through the game's damage path
async function winRound(g) {
    if (await skipFrom(g, 'post')) await g.frames(3);
    if (await skipFrom(g, 'buy')) await g.frames(3);
    const before = await g.evaluate(() => matchMode.us);
    for (let i = 0; i < 12; i++) {
        await g.evaluate(() => {
            for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso');
            // The pause after the round is held from the moment it begins: its 4.5 s can pass before the caller reads it
            if (matchMode.phase === 'post') matchMode.phaseEndsAt = performance.now() + 600000;
        });
        await g.frames(3);
        if (await g.evaluate((b) => matchMode.us > b, before)) return;
    }
    assert.fail('the round did not end: ' + JSON.stringify(await g.evaluate(() => ({ phase: matchMode.phase, us: matchMode.us, them: matchMode.them }))));
}
// The match ends when the pause after the deciding round runs out
async function finishMatch(g) {
    await skipPhase(g);
    await g.page.waitForFunction(() => matchMode.phase === 'over', null, { timeout: 60000 });
    await g.frames(2);
}
// The player's V26 profile totals (ranked and unranked statistics): career fixtures stay out of them
const profileTotals = (g) => g.evaluate(() => {
    const E = V26.competitive.state(), H = E.human, sum = (o) => Object.values(o || {}).reduce((s, x) => s + x.matches, 0);
    const of = (s) => [s.matches, s.wins, s.losses, s.rounds, s.kills, s.deaths, s.mvps];
    return { career: of(H.careerStats), season: of(H.seasonStats), maps: sum(H.mapStats), agents: sum(H.agentStats), played: E.season.matchesPlayed };
});
// The squads on the field as the match engine holds them
const squads = (g) => g.evaluate(() => {
    const S = V25.ai.v30.state();
    return {
        active: S.active, spectator: S.spectator,
        blue: S.blue.map((a) => (a.kind === 'player' ? 'you' : a.playerId)),
        red: S.red.map((a) => a.playerId),
        cm: V26.competitive.state().currentMatch && V26.competitive.state().currentMatch.careerFixtureId
    };
});

test('World: ten seasons from three seeds keep rosters, schedules, standings and size bounded', { timeout: 600000 }, async () => {
    const g = await open();
    const runs = [];
    for (const seed of [11, 4242, 987654]) {
        const r = await g.evaluate((seed) => {
            const W = V30.world, problems = [];
            const check = (ok, what) => { if (!ok && problems.length < 20) problems.push(what); };
            const world = W.create({ seed, difficulty: 'rookie' });
            const avg = () => Math.round(world.teams.reduce((s, t) => s + W.teamStrength(world, t), 0) / world.teams.length);
            const startAvg = avg(), startIds = new Set(world.players.map((p) => p.id));
            check(world.teams.length === 24 && world.players.length >= 164, 'world size ' + world.players.length);
            check(new Set(world.players.map((p) => p.n)).size === world.players.length, 'duplicate names at creation');
            let fixtures = 0, biggest = 0, maxPlayers = 0;
            const t0 = performance.now();
            for (let s = 1; s <= 10; s++) {
                check(world.season === s, 'season number ' + world.season);
                for (let guard = 0; guard < 30 && world.phase !== 'offseason'; guard++) {
                    fixtures += W.playWeek(world);
                    const errs = W.validate(world, []);
                    check(!errs.length, `s${s} w${world.week}: ${errs[0]}`);
                    check(W.endWeek(world), `s${s}: week ${world.week} did not close`);
                }
                check(world.phase === 'offseason', 'season ' + s + ' did not finish');
                for (const region of world.regions) {
                    const table = W.standings(world, region);
                    check(table.length === 6 && table.every((x) => x.w + x.l === 10), `s${s} ${region}: every team plays ten league matches`);
                    check(table.reduce((a, x) => a + x.w, 0) === 30 && table.every((x, i) => !i || table[i - 1].pts >= x.pts), `s${s} ${region}: table order`);
                    for (const tid of table.map((x) => x.tid)) {
                        const mine = world.fixtures.filter((f) => f.st === 'league' && (f.a === tid || f.b === tid));
                        const opponents = {};
                        for (const f of mine) { const o = f.a === tid ? f.b : f.a; opponents[o] = (opponents[o] || 0) + 1; }
                        check(Object.keys(opponents).length === 5 && Object.values(opponents).every((n) => n === 2), `s${s}: double round robin for ${tid}`);
                    }
                }
                const by = (st) => world.fixtures.filter((f) => f.st === st);
                check(by('semi').length === 8 && by('final').length === 4 && by('iq').length === 4 && by('is').length === 2 && by('if').length === 1, `s${s}: bracket shape`);
                const finalists = new Set(by('final').flatMap((f) => [f.a, f.b]));
                check(by('iq').flatMap((f) => [f.a, f.b]).every((t) => finalists.has(t)) && finalists.size === 8, `s${s}: qualification`);
                const rec = W.offseason(world);
                check(rec.s === s && world.regions.every((x) => rec.champ[x]) && rec.intl && rec.ru && rec.intl !== rec.ru, `s${s}: season record`);
                const errs = W.validate(world, []);
                check(!errs.length, `after s${s}: ${errs[0]}`);
                biggest = Math.max(biggest, JSON.stringify(world).length);
                maxPlayers = Math.max(maxPlayers, world.players.length);
            }
            const gone = Array.from(startIds).filter((id) => !W.playerOf(world, id)).length;
            return {
                problems, fixtures, biggest, maxPlayers, ms: Math.round(performance.now() - t0), startAvg, endAvg: avg(),
                gone, fresh: world.players.filter((p) => !startIds.has(p.id)).length, hof: world.hof.length,
                news: world.news.length, records: world.records.length,
                champions: new Set(world.records.map((x) => x.intl)).size,
                oldest: Math.max(...world.players.map((p) => p.age))
            };
        }, seed);
        runs.push(Object.assign({ seed }, r));
    }
    console.log('world runs', JSON.stringify(runs));
    for (const r of runs) {
        assert.deepEqual(r.problems, [], 'seed ' + r.seed);
        assert.equal(r.fixtures, 10 * (120 + 8 + 4 + 4 + 2 + 1), 'every fixture of ten seasons simulated once');
        assert.ok(r.biggest < 700000, 'world stays small: ' + r.biggest);
        assert.ok(r.maxPlayers <= 260, 'players bounded: ' + r.maxPlayers);
        assert.equal(r.records, 10);
        assert.ok(r.news <= 120 && r.hof <= 100);
        assert.ok(r.gone > 20 && r.fresh > 20, 'retirement and new talent turn the league over');
        assert.ok(r.champions >= 2, 'the cup does not always go to one side');
        assert.ok(Math.abs(r.endAvg - r.startAvg) < 250, `ratings do not run away: ${r.startAvg} -> ${r.endAvg}`);
        assert.ok(r.oldest < 40, 'players retire: ' + r.oldest);
    }
    // The same seed gives the same circuit, a different seed another one
    const same = await g.evaluate(() => {
        const run = (seed) => { const w = V30.world.create({ seed, difficulty: 'pro' }); V30.world.simulateSeasons(w, 2); return JSON.stringify(w); };
        const a = run(77), b = run(77), c = run(78);
        return { equal: a === b, differs: a !== c };
    });
    assert.deepEqual(same, { equal: true, differs: true });
    assert.deepEqual(g.errors, []);
});

test('Store: verified writes, recovery, quarantine, interrupted and quota writes, import, migration, opt-out, erase', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const st = V30.store, cr = V30.career, out = {};
        const raw = (part, slot = 1) => localStorage.getItem(st.key(slot, part));
        const put = (part, v, slot = 1) => localStorage.setItem(st.key(slot, part), v);
        const bump = () => cr.mutate((c) => { c.money += 100; }, 'test');
        const made = cr.create({ slot: 1, name: 'Vex', path: 'player', role: 'INITIATOR', region: 'sun', seed: 5 });
        out.made = [made.ok, made.saved, cr.active().status, cr.offers().length];
        out.occupied = cr.create({ slot: 1, name: 'Other', seed: 6 }).reason;
        bump(); bump();
        out.list = st.list().map((s) => [s.slot, s.empty, s.ok || false]);
        const good = raw(''), prev = raw('prev');
        out.keptPrevious = !!prev && JSON.parse(prev.split('\n')[1]).money === 100 && JSON.parse(good.split('\n')[1]).money === 200;

        // A damaged current copy: the previous one is used, the damaged text is set aside
        const nl = good.indexOf('\n'), broken = good.slice(0, nl) + good.slice(nl).replace('"money":200', '"money":999');
        put('', broken);
        let l = st.load(1);
        out.damaged = [broken !== good, l.ok, l.recovered, l.reason, l.quarantined, l.data.money, raw('bad') === broken];
        // A write cut off half way
        put('', good.slice(0, 200));
        l = st.load(1);
        out.truncated = [l.ok, l.recovered, l.data.money, raw('bad2') !== null];
        // The page closed after the new copy was staged and verified, before it replaced the current one
        cr.load(1);
        const before = raw('');
        bump();
        const newer = raw('');
        put('', before); put('staging', newer);
        l = st.load(1);
        out.staged = [l.ok, l.recovered, l.data.money, raw('staging')];
        // Both copies damaged: reported, nothing thrown away
        const keepCur = raw(''), keepPrev = raw('prev');
        put('', 'nonsense'); put('prev', 'more nonsense');
        l = st.load(1);
        out.bothDamaged = [l.ok, l.reason, [raw('bad'), raw('bad2')].includes('nonsense') && [raw('bad'), raw('bad2')].includes('more nonsense')];
        put('', keepCur); put('prev', keepPrev);
        cr.load(1);

        // Quota: the write is refused and the last good copy stays
        const set = Storage.prototype.setItem;
        const held = raw(''), money = cr.active().money;
        Storage.prototype.setItem = function (k, v) {
            if (String(k).startsWith('valorant_v30_career')) throw new DOMException('full', 'QuotaExceededError');
            return set.call(this, k, v);
        };
        const q = bump();
        const direct = st.save(1, cr.active());
        Storage.prototype.setItem = set;
        out.quota = [q.ok, q.saved, q.saveReason, direct.reason, raw('') === held, raw('staging'), cr.active().money - money];
        out.quotaLater = [bump().saved, JSON.parse(raw('').split('\n')[1]).money - money];
        // Quota hit only when the current copy is replaced
        const held2 = raw('');
        Storage.prototype.setItem = function (k, v) {
            if (k === st.key(1)) throw new DOMException('full', 'QuotaExceededError');
            return set.call(this, k, v);
        };
        const q2 = bump();
        Storage.prototype.setItem = set;
        out.quotaCurrent = [q2.saveReason, raw('') === held2, st.load(1).ok];
        cr.load(1);

        // A change that would break the save is refused and nothing moves
        const snapshot = JSON.stringify(cr.active()), stored = raw('');
        const refused = cr.mutate((c) => { c.world.teams[1].st[0] = c.world.teams[0].st[0]; }, 'bad');
        out.refused = [refused.ok, refused.reason, JSON.stringify(cr.active()) === snapshot, raw('') === stored];
        // Another tab saved a newer copy: it is adopted, not overwritten
        const theirs = JSON.parse(raw('').split('\n')[1]);
        theirs.money += 5000;
        const seqBefore = st.peek(1).seq;
        st.save(1, theirs);
        bump();
        out.conflict = [cr.active().money - theirs.money, st.peek(1).seq > seqBefore + 1];

        // Export and import
        const code = st.exportCode(1).code;
        const imported = st.importCode(2, code);
        out.imported = [imported.ok, imported.summary.name, st.list()[1].ok, st.load(2).data.id === cr.active().id];
        st.remove(2);
        const forge = (mutate, header) => {
            const data = JSON.parse(raw('').split('\n')[1]);
            const made = mutate(data);
            const body = typeof made === 'string' ? made : JSON.stringify(data);
            const h = Object.assign({ m: 'ascension', f: 1, v: 1, seq: 1, t: 0, len: body.length, sum: V30.hash(body).toString(16).padStart(8, '0'), s: {} }, header);
            const bytes = new TextEncoder().encode(JSON.stringify(h) + '\n' + body);
            let bin = '';
            for (const b of bytes) bin += String.fromCharCode(b);
            return 'ASC1.' + btoa(bin);
        };
        const tries = {
            text: 'hello', b64: 'ASC1.!!!not base64', cut: code.slice(0, code.length - 40),
            checksum: forge(() => {}, { sum: '00000000' }),
            twoTeams: forge((d) => { d.world.teams[1].st[0] = d.world.teams[0].st[0]; }),
            missingRef: forge((d) => { d.world.teams[2].st[1] = 'az_9999'; }),
            bounds: forge((d) => { d.money = 1e15; }),
            proto: forge((d) => JSON.stringify(d).replace('{', '{"__proto__":{"x":1},')),
            newer: forge((d) => { d.v = 99; }, { v: 99 }),
            array: forge(() => '[1,2,3]')
        };
        out.imports = {};
        for (const k in tries) { const x = st.importCode(2, tries[k]); out.imports[k] = x.ok ? 'IMPORTED' : x.reason; }
        out.slot2Untouched = [st.list()[1].empty, raw('', 2), raw('prev', 2)];

        // A save from a newer version of the game is neither loaded nor overwritten
        const current = raw('');
        const future = current.replace('"v":1,', '"v":99,');
        put('', future);
        out.newer = [st.load(1).reason, st.save(1, cr.active()).reason, raw('') === future];
        put('', current);

        // Migration: the old copy is backed up before the upgraded one replaces it
        const schema = st.schema();
        st.register(Object.assign({}, schema, {
            version: 2,
            validate: (d) => (d.v === 2 && d.migrated === true ? schema.validate(Object.assign({}, d, { v: 1 })) : ['not migrated']),
            migrations: [{ from: 1, run: (d) => { d.migrated = true; return d; } }]
        }));
        const m = st.load(1);
        out.migration = [m.ok, m.migratedFrom, m.data.v, m.data.migrated, raw('premigration') === current, st.peek(1).v];
        st.register(schema);
        put('', current);
        cr.load(1);

        // Saving switched off, and a benchmark running: nothing is written
        const quiet = raw('');
        game.userSettings.localStorageEnabled = false;
        const off = bump();
        out.optOut = [off.saved, off.saveReason, raw('') === quiet, st.saveLive(1, { a: 1 }), st.importCode(2, code).reason];
        game.userSettings.localStorageEnabled = true;
        const flag = Object.getOwnPropertyDescriptor(V27.bench, 'active');   // read-only in the game: stood in for here
        Object.defineProperty(V27.bench, 'active', { configurable: true, get: () => true });
        const bench = bump();
        out.benchmark = [bench.saved, bench.saveReason, raw('') === quiet, st.saveLive(1, { a: 1 }), V30.career.playFixture().reason];
        Object.defineProperty(V27.bench, 'active', flag);

        // Erase saved data removes every slot
        st.importCode(3, code);
        const hadTwo = st.list().filter((s) => !s.empty).length;
        settingsManager.wipeStorage();
        out.wiped = [hadTwo, Object.keys(localStorage).filter((k) => k.startsWith('valorant_v30')), cr.active()];
        return out;
    });
    assert.deepEqual(r.made, [true, true, 'unsigned', 3]);
    assert.equal(r.occupied, 'occupied');
    assert.deepEqual(r.list, [[1, false, true], [2, true, false], [3, true, false]]);
    assert.equal(r.keptPrevious, true);
    assert.deepEqual(r.damaged, [true, true, 'previous', 'checksum', true, 100, true]);
    assert.deepEqual(r.truncated, [true, 'previous', 100, true]);
    assert.deepEqual(r.staged.slice(0, 2), [true, 'staging']);
    assert.equal(r.staged[3], null);
    assert.deepEqual(r.bothDamaged, [false, 'corrupt', true]);
    assert.deepEqual(r.quota, [true, false, 'quota', 'quota', true, null, 100]);
    assert.deepEqual(r.quotaLater, [true, 200]);
    assert.deepEqual(r.quotaCurrent, ['quota', true, true]);
    assert.deepEqual(r.refused, [false, 'invalid', true, true]);
    assert.deepEqual(r.conflict, [100, true]);
    assert.deepEqual(r.imported, [true, 'Vex', true, true]);
    assert.deepEqual(r.imports, {
        text: 'not-a-code', b64: 'damaged', cut: 'checksum', checksum: 'checksum', twoTeams: 'invalid', missingRef: 'invalid',
        bounds: 'invalid', proto: 'corrupt', newer: 'newer', array: 'invalid'
    });
    assert.deepEqual(r.slot2Untouched, [true, null, null]);
    assert.deepEqual(r.newer, ['newer', 'newer', true]);
    assert.deepEqual(r.migration, [true, 1, 2, true, true, 2]);
    assert.deepEqual(r.optOut, [false, 'storage-off', true, false, 'storage-off']);
    assert.deepEqual(r.benchmark, [false, 'benchmark', true, false, 'benchmark']);
    assert.deepEqual(r.wiped, [2, [], null]);
    // The one console error is the refused change above, reported on purpose
    assert.equal(g.errors.filter((e) => !e.includes('career bad refused')).join('\n'), '');
});

test('Career: ten manager seasons through the public API stay consistent and under the size limit', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        localStorage.clear();
        const cr = V30.career, problems = [];
        const made = cr.create({ slot: 1, name: 'Orla', path: 'coach', region: 'coast', seed: 31, org: { name: 'TEST <b>ORG</b>', tag: 'tst', color: '#ff0000', accent: 'red', emblem: 'bolt' } });
        const team = cr.team();
        let sims = 0, advances = 0, biggest = 0, signed = 0, released = 0;
        const t0 = performance.now();
        for (let guard = 0; guard < 600 && cr.summary().season <= 10; guard++) {
            const fx = cr.nextFixture();
            const res = fx ? cr.simulateFixture() : cr.advance();
            if (!res.ok) { problems.push(`${fx ? 'sim' : 'advance'} s${cr.summary().season}w${cr.summary().week}: ${res.reason}`); break; }
            if (fx) sims++; else advances++;
            if (!fx && cr.summary().status === 'active') {   // some squad business between seasons
                const best = cr.freeAgents()[0];
                if (best && cr.sign(best.id).ok) signed++;
                const roster = cr.rosterFor();
                if (roster.length > 6 && cr.release(roster[roster.length - 1].id).ok) released++;
            }
            const raw = localStorage.getItem(V30.store.key(1));
            biggest = Math.max(biggest, raw.length);
        }
        const c = cr.active();
        const total = Object.keys(localStorage).filter((k) => k.startsWith('valorant_v30')).reduce((s, k) => s + localStorage.getItem(k).length, 0);
        return {
            problems, made: made.ok, team: [team.name, team.tag, team.color, team.accent, team.emblem], sims, advances, signed, released,
            ms: Math.round(performance.now() - t0), biggest, total, season: c.world.season, seasons: cr.seasons().length, matches: c.totals.m,
            history: c.history.length, applied: c.applied.length, milestones: c.milestones.length, news: c.world.news.length, records: c.world.records.length,
            errors: cr.validate(c), loads: V30.store.load(1).ok, money: c.money, trophies: c.trophies.length, rivals: Object.keys(c.rivals).length
        };
    });
    console.log('manager career', JSON.stringify(r));
    assert.deepEqual(r.problems, []);
    assert.equal(r.made, true);
    assert.deepEqual(r.team, ['TEST bORG/b', 'TST', '#ff0000', '#0369a1', 'bolt']);   // markup and a bad colour are not taken
    assert.equal(r.season, 11);
    assert.equal(r.seasons, 10);
    assert.ok(r.matches >= 100 && r.matches === r.sims, `every simulated fixture counted once: ${r.matches} ${r.sims}`);
    assert.ok(r.history <= 80 && r.applied <= 60 && r.milestones <= 200 && r.news <= 120 && r.records === 10);
    assert.ok(r.signed > 0, 'the manager signed players');
    assert.ok(r.biggest < 800000, 'one copy of a ten-season career: ' + r.biggest);
    assert.ok(r.total < 1500000, 'the slot with its previous copy: ' + r.total);
    assert.deepEqual(r.errors, []);
    assert.equal(r.loads, true);
    assert.deepEqual(g.errors, []);
});

test('Career: trial, a fixture with the career rosters, a call, the result once, reload, resume, forfeit and next roster', { timeout: 1500000 }, async () => {
    const g = await open({ menu: true });
    const { page, frames, evaluate } = g;

    // From the start screen: a new player career, a trial, the first fixture
    const start = await evaluate(() => {
        game.userSettings.aiSquad = 'off';   // the fixture forces the squads and puts this back
        const made = V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
        const blocked = V30.career.playFixture().reason;
        const offer = V30.career.offers().find((o) => o.role === 'starter');
        const accepted = V30.career.accept(offer.id);
        const fx = V30.career.nextFixture();
        return { ok: made.ok && accepted.ok, blocked, status: V30.career.active().status, fx, menu: mainMenu.open, money: V30.career.active().money,
            roster: V30.career.rosterFor().map((p) => p.id), standings: V30.career.standings().map((s) => [s.tid, s.w, s.l]) };
    });
    assert.ok(start.ok && start.menu);
    assert.equal(start.blocked, 'no-fixture');
    assert.equal(start.status, 'trial');
    assert.equal(start.fx.format, 'trial');
    assert.equal(start.fx.lineup.length, 4, 'four named teammates');
    assert.equal(new Set(start.fx.lineup.concat(start.fx.opposition).map((p) => p.id)).size, 9, 'nobody is on both teams');

    const totals = await profileTotals(g);
    // The agents headquarters names for this match: your lineup's AGENT column, theirs in the scouting report (given the
    // money for it here, so the pay assertions below are untouched)
    const named = await evaluate(() => {
        V30.career.mutate((c) => { c.money += V30.career.REPORT_COST; }, 'test');
        V30.career.buyReport();
        V30.openView('hq');
        const rows = (selector, at) => Array.from(document.querySelectorAll(selector)).map((tr) => [tr.cells[0].querySelector('b').textContent, at(tr).textContent]);
        return rows('.v30-hq .hq-home .hq-table:not(.hq-report-table) tbody tr:not(.you)', (tr) => tr.cells[2])
            .concat(rows('.v30-hq .hq-report-table tbody tr', (tr) => tr.cells[0].querySelector('small')));
    });
    const launched = await playHeld(g);
    assert.deepEqual([launched.ok, launched.spectator], [true, false]);
    await frames(4);
    const field = await squads(g);
    assert.equal(field.active, true);
    assert.equal(field.cm, start.fx.id);
    assert.deepEqual(field.blue.slice().sort(), ['you'].concat(start.fx.lineup.map((p) => p.id)).sort(), 'your side is exactly the career roster');
    assert.deepEqual(field.red.slice().sort(), start.fx.opposition.map((p) => p.id).sort(), 'the opposition is exactly theirs');
    const fielded = await evaluate(() => V25.ai.v30.state().actors.filter((a) => a.kind !== 'player')
        .map((a) => [V30.world.playerOf(V30.career.active().world, a.playerId).n, AGENT_DEFS[a.agentId].name]));
    assert.deepEqual(named.sort(), fielded.sort(), 'headquarters names the agents that are fielded');
    assert.deepEqual(await evaluate(() => [mainMenu.open, matchMode.cfg.winTarget, matchMode.round, game.activeAgent, game.mapPreset, !!document.getElementById('v30-cr-brief')]),
        [false, 4, 1, 'omen', start.fx.map, true]);

    // A squad order through the keyboard counts as a call
    await page.keyboard.press('KeyL');
    await page.keyboard.press('Digit4');
    for (let i = 0; i < 4; i++) await winRound(g);
    await finishMatch(g);
    const after1 = await evaluate(() => {
        const c = V30.career.active(), res = V30.career.lastResult(), overlay = document.getElementById('match-result');
        return {
            phase: matchMode.phase, res, money: c.money, salary: c.contract.salary, applied: c.applied.slice(), history: c.history.length, status: c.status,
            trialLeft: c.trialLeft, week: c.world.week, live: localStorage.getItem(V30.store.key(1, 'live')), squad: game.userSettings.aiSquad,
            text: overlay.textContent, again: !!overlay.querySelector('#match-again-btn'), go: !!overlay.querySelector('#v30-career-continue'),
            standings: V30.career.standings().map((s) => [s.tid, s.w, s.l]), rival: V30.career.rivalMemory(res.opponent.id),
            relations: V30.career.relations().filter((x) => x.teammate).map((x) => [x.id, x.trust]).sort(), trophies: c.trophies.length
        };
    });
    assert.equal(after1.phase, 'over');
    assert.deepEqual([after1.res.fixtureId, after1.res.us, after1.res.them, after1.res.won, after1.res.playing, after1.res.forfeit], [start.fx.id, 4, 0, true, true, false]);
    assert.equal(after1.res.calls, 1);
    assert.equal(after1.res.callWins, 1);
    assert.ok(after1.res.line.kills >= 1, 'your kills are on the record');
    assert.equal(after1.res.relations.length, 4);
    assert.ok(after1.res.relations.every((x) => x.d !== 0 && x.why.length), 'each teammate changed for a stated reason');
    assert.deepEqual(after1.applied, [start.fx.id]);
    assert.equal(after1.history, 1);
    assert.equal(after1.money, start.money + after1.salary + after1.res.money.bonus);
    assert.deepEqual([after1.trialLeft, after1.week, after1.live, after1.squad], [1, 2, null, 'off']);
    assert.ok(after1.standings.some(([tid, w]) => tid === start.fx.myTeam.id && w === 1), 'the table moved');
    assert.equal(after1.standings.reduce((s, x) => s + x[1], 0), 3, 'the whole region played the week');
    assert.equal(after1.rival.met, 1);
    assert.ok(after1.text.includes('CAREER') && after1.go && !after1.again, 'career result panel, no rematch button');
    assert.deepEqual(await profileTotals(g), totals, 'a career fixture adds nothing to the profile totals');
    assert.equal(await evaluate(() => V26.competitive.state().human.matchHistory[0].careerFixtureId), start.fx.id, 'it is still in the match list, marked as the career\'s');

    // The same result cannot be recorded again, by the engine or by a second event
    const twice = await evaluate(() => {
        const snapshot = JSON.stringify(V30.career.active());
        const cm = { careerFixtureId: V30.career.lastResult().fixtureId };
        V30.emit('matchResult', { cm, info: { us: 4, them: 0, rounds: 4 }, stats: null, v25Sum: null, out: {} });
        return JSON.stringify(V30.career.active()) === snapshot;
    });
    assert.equal(twice, true);
    await page.click('#v30-career-continue');
    await frames(3);
    assert.deepEqual(await evaluate(() => [mainMenu.open, game.gameMode]), [true, 'wave']);

    // Reload: the same career, the same roster, nothing awarded twice
    await reload(g);
    const again = await evaluate(() => {
        const c = V30.career.active();
        return c && { money: c.money, applied: c.applied.slice(), history: c.history.length, trophies: c.trophies.length, week: c.world.week,
            fx: V30.career.nextFixture(), roster: V30.career.rosterFor().map((p) => p.id), resumable: V30.career.liveFixture(),
            standings: V30.career.standings().map((s) => [s.tid, s.w, s.l]),
            relations: V30.career.relations().filter((x) => x.teammate).map((x) => [x.id, x.trust]).sort() };
    });
    assert.ok(again, 'the career loads at boot');
    assert.deepEqual([again.money, again.applied, again.history, again.trophies, again.week, again.resumable],
        [after1.money, after1.applied, 1, after1.trophies, 2, null]);
    assert.deepEqual(again.standings, after1.standings);
    assert.deepEqual(again.relations, after1.relations);
    assert.deepEqual(again.roster, start.roster, 'same roster after the reload');
    assert.notEqual(again.fx.id, start.fx.id);
    assert.deepEqual(again.fx.lineup.map((p) => p.id).sort(), start.fx.lineup.map((p) => p.id).sort(), 'same four teammates');
    assert.ok(again.fx.notes.some((n) => /trust|chemistry/i.test(n)), 'the first match shows in the second: ' + again.fx.notes.join(' | '));

    // From the pause menu in the middle of another match: that one is left first
    await evaluate(() => { game.userSettings.aiSquad = 'on'; tacticalDirector.setGameMode('match'); });
    await frames(4);
    const other = await evaluate(() => { mainMenu.show('pause'); return { active: matchMode.active, cm: V26.competitive.state().currentMatch.careerFixtureId }; });
    assert.deepEqual(other, { active: true, cm: null });
    assert.equal((await playHeld(g)).ok, true);
    await frames(4);
    const field2 = await squads(g);
    assert.equal(field2.cm, again.fx.id);
    assert.deepEqual(field2.blue.slice().sort(), ['you'].concat(start.fx.lineup.map((p) => p.id)).sort());
    assert.deepEqual(field2.red.slice().sort(), again.fx.opposition.map((p) => p.id).sort());
    const card = await evaluate(() => document.getElementById('v30-cr-brief').textContent);
    assert.ok(again.fx.notes.every((n) => card.includes(n)), 'the briefing card shows what changed: ' + card);
    // The playbook opens in the card's place, and the card comes back when it closes
    const behind = () => evaluate(() => [V30.playbook.isOpen(), getComputedStyle(document.getElementById('v30-cr-brief')).visibility]);
    await page.keyboard.press('Backquote');
    await frames(2);
    assert.deepEqual(await behind(), [true, 'hidden']);
    await page.keyboard.press('Backquote');
    await frames(2);
    assert.deepEqual(await behind(), [false, 'visible']);
    // ...and the [L] order wheel takes its place the same way
    await page.keyboard.press('KeyL');
    await frames(2);
    assert.deepEqual(await behind(), [false, 'hidden']);
    await page.keyboard.press('KeyL');
    await frames(2);
    assert.deepEqual(await behind(), [false, 'visible']);

    // Two rounds, then the page is closed: the fixture resumes at the start of round three
    await winRound(g);
    await winRound(g);
    const saved = await evaluate(() => ({ kills: matchMode.stats.kills, blueKills: V25.ai.v30.state().blue.reduce((s, a) => s + (a.kind === 'player' ? 0 : a.kills), 0), history: V30.career.active().history.length }));
    assert.equal(saved.history, 1, 'nothing is awarded for an unfinished match');
    await reload(g);
    const paused = await evaluate(() => ({ live: V30.career.liveFixture(), resume: V30.career.nextFixture().resume, money: V30.career.active().money, squad: game.userSettings.aiSquad }));
    assert.deepEqual([paused.live.resumable, paused.live.fixtureId, paused.live.round, paused.live.us, paused.live.them], [true, again.fx.id, 3, 2, 0]);
    assert.equal(paused.resume.round, 3);
    assert.equal(paused.money, again.money);
    const resumed = await playHeld(g);
    assert.equal(resumed.resumedFrom, 3);
    await frames(4);
    const state = await evaluate(() => ({ round: matchMode.round, us: matchMode.us, them: matchMode.them, kills: matchMode.stats.kills,
        blueKills: V25.ai.v30.state().blue.reduce((s, a) => s + (a.kind === 'player' ? 0 : a.kills), 0), note: document.getElementById('v30-cr-brief').textContent }));
    assert.deepEqual([state.round, state.us, state.them, state.kills, state.blueKills], [3, 2, 0, saved.kills, saved.blueKills]);
    assert.match(state.note, /Resumed from the start of round 3/);
    assert.deepEqual((await squads(g)).red.slice().sort(), again.fx.opposition.map((p) => p.id).sort());
    await winRound(g);
    await winRound(g);
    await finishMatch(g);
    const after2 = await evaluate(() => {
        const c = V30.career.active();
        return { res: V30.career.lastResult(), money: c.money, history: c.history.length, applied: c.applied.length, status: c.status, offers: V30.career.offers(), salary: c.contract.salary, rounds: matchMode.round };
    });
    assert.deepEqual([after2.res.us, after2.res.them, after2.res.rounds, after2.history, after2.applied, after2.status], [4, 0, 4, 2, 2, 'deciding']);
    assert.equal(after2.money, again.money + after2.salary + after2.res.money.bonus);
    assert.ok(after2.offers.length >= 2 && after2.offers.some((o) => o.role === 'starter'), 'contract offers after the trial');

    // Sign a contract, then leave the third fixture after a round: a forfeit, recorded once
    const signed = await evaluate(() => {
        tacticalDirector.setGameMode('wave');
        const offer = V30.career.offers().find((o) => o.role === 'starter' && o.kind === 'trial-end') || V30.career.offers().find((o) => o.role === 'starter');
        const ok = V30.career.accept(offer.id).ok;
        game.userSettings.aiSquad = 'spectate';
        return { ok, offer, status: V30.career.active().status, fx: V30.career.nextFixture() };
    });
    assert.deepEqual([signed.ok, signed.status, signed.fx.playing, signed.fx.format], [true, 'active', true, 'short']);
    assert.equal((await evaluate(() => V30.career.playFixture())).ok, true);
    await frames(4);
    assert.deepEqual((await squads(g)).blue.slice().sort(), ['you'].concat(signed.fx.lineup.map((p) => p.id)).sort());
    await winRound(g);
    await evaluate(() => tacticalDirector.setGameMode('wave'));
    await frames(3);
    const left = await evaluate(() => ({ res: V30.career.lastResult(), history: V30.career.active().history.length, live: localStorage.getItem(V30.store.key(1, 'live')),
        squad: game.userSettings.aiSquad, cm: V26.competitive.state().currentMatch }));
    assert.deepEqual([left.res.fixtureId, left.res.forfeit, left.res.won, left.res.us, left.res.them, left.history], [signed.fx.id, true, false, 1, 7, 3]);
    assert.ok(left.res.relations.every((x) => x.d < 0), 'walking out costs trust');
    assert.deepEqual([left.live, left.squad, left.cm], [null, 'spectate', null]);
    assert.deepEqual(await profileTotals(g), totals, 'nor does a fixture played through, resumed or forfeited');

    // The page closes after the deciding round but before the result screen: recorded once on the next load
    const last = await evaluate(() => {
        game.userSettings.aiSquad = 'on';
        const fx = V30.career.nextFixture(), r = V30.career.playFixture();
        return { fx, ok: r.ok, money: V30.career.active().money };
    });
    assert.ok(last.ok && last.fx.playing);
    await frames(4);
    await evaluate(() => { matchMode.us = 6; });
    await winRound(g);
    assert.deepEqual(await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 120000; return [matchMode.phase, matchMode.us, V30.career.active().history.length]; }), ['post', 7, 3]);
    await reload(g);
    const applied = () => evaluate(() => ({ res: V30.career.lastResult(), history: V30.career.active().history.length, money: V30.career.active().money,
        salary: V30.career.active().contract.salary, live: localStorage.getItem(V30.store.key(1, 'live')), resumable: V30.career.liveFixture(), next: V30.career.nextFixture() }));
    const once = await applied();
    assert.deepEqual([once.res.fixtureId, once.res.won, once.res.us, once.history, once.live, once.resumable], [last.fx.id, true, 7, 4, null, null]);
    assert.equal(once.money, last.money + once.salary + once.res.money.bonus);
    assert.ok(!once.next || once.next.id !== last.fx.id);
    await reload(g);
    const twiceLoaded = await applied();
    assert.deepEqual([twiceLoaded.history, twiceLoaded.money], [4, once.money], 'loading again awards nothing');

    // Ordinary play afterwards leaves the career alone
    const unranked = await profileTotals(g);
    const quick = await evaluate(() => {
        const snapshot = JSON.stringify(V30.career.active());
        game.userSettings.aiSquad = 'off';
        tacticalDirector.setGameMode('match');
        matchMode.us = 6; matchMode.round = 6;
        matchMode.endRound(true, 'TEST', performance.now());
        if (matchMode.phase !== 'over') matchMode.finish(performance.now());
        const same = JSON.stringify(V30.career.active()) === snapshot;
        const actors = V25.ai.v30.state().actors.length;
        tacticalDirector.setGameMode('wave');
        return { same, actors };
    });
    assert.deepEqual(quick, { same: true, actors: 0 });
    const counted = await profileTotals(g);
    assert.deepEqual([counted.career[0], counted.season[0], counted.played], [unranked.career[0] + 1, unranked.season[0] + 1, unranked.played + 1], 'an ordinary match still counts');
    assert.deepEqual(g.errors, []);
});

test('Career: a resumed fixture keeps ability charges and ult points, also in overtime', { timeout: 900000 }, async () => {
    const g = await open({ menu: true });
    const { evaluate, frames } = g;
    await evaluate(() => {
        V30.career.create({ slot: 1, name: 'Tess', role: 'CONTROLLER', agent: 'omen', region: 'north', path: 'player', seed: 2024 });
        V30.career.accept(V30.career.offers().find((o) => o.role === 'starter').id);
    });
    assert.equal((await playHeld(g)).ok, true);
    await frames(4);
    // Halves of one round, so the third round is overtime
    await evaluate(() => { matchMode.cfg = Object.assign({}, matchMode.cfg, { halfRounds: 1 }); });
    await winRound(g);
    await skipPhase(g);
    await g.page.waitForFunction(() => matchMode.phase === 'buy' && matchMode.round === 2, null, { timeout: 60000 });
    // Utility spent (its charges a long way off) and ult charge earned, by you and by the squads
    await evaluate(() => {
        for (const k of ['c', 'c', 'e']) agentSystem.consumeCharge(k, gameNow());
        for (const k of ['c', 'e']) agentSystem.stateByAgent.omen[k].rechargeEnd = gameNow() + 600000;
        game.ultPoints = 3;
        V30.on('roundEnd', () => {
            const utilOf = (a) => [a.playerId, ['c', 'q', 'e'].map((k) => a.kit[k].charges)];
            window.__atEnd = {
                charges: ['c', 'q', 'e'].map((k) => agentSystem.stateByAgent.omen[k].charges), ult: game.ultPoints,
                util: Object.fromEntries(V25.ai.v30.state().actors.filter((a) => a.kind !== 'player').map(utilOf))
            };
        });
    });
    await winRound(g);
    const kept = await evaluate(() => window.__atEnd);
    assert.ok(kept.ult >= 3, 'ult points: ' + kept.ult);
    assert.equal(kept.charges[0], 0, 'both Shrouded Step charges are spent');
    assert.ok(Object.values(kept.util).some((u) => u.some((n) => n === 0)) && Object.values(kept.util).some((u) => u.some((n) => n > 0)), 'the squads hold a mix: ' + JSON.stringify(kept.util));

    await reload(g);
    await evaluate(() => {
        V30.on('matchStart', ({ mode }) => { mode.cfg = Object.assign({}, mode.cfg, { halfRounds: 1 }); });
        // (registered after the career's own, so this is what the buy phase starts from)
        V30.on('v25.matchStart', ({ S }) => {
            window.__util = Object.fromEntries(S.actors.filter((a) => a.kind !== 'player').map((a) => [a.playerId, ['c', 'q', 'e'].map((k) => a.kit[k].charges)]));
        });
    });
    assert.equal((await playHeld(g)).resumedFrom, 3);
    await frames(4);
    const back = await evaluate(() => ({ round: matchMode.round, ult: game.ultPoints, charges: ['c', 'q', 'e'].map((k) => agentSystem.stateByAgent.omen[k].charges), util: window.__util,
        wait: agentSystem.stateByAgent.omen.c.rechargeEnd - gameNow(), shown: document.getElementById('ability-bar').textContent }));
    assert.equal(back.round, 3);
    assert.equal(back.ult, kept.ult, 'your ult points, in overtime');
    assert.deepEqual(back.charges, kept.charges, 'your charges');
    assert.ok(back.wait > 500000, 'the charge is still as far off: ' + back.wait);
    assert.deepEqual(back.util, kept.util, 'the squads come back with the utility they had left');
    assert.deepEqual(g.errors, []);
});

test('Career: a manager fixture is watched with the organisation squad, or simulated, and counts once', { timeout: 900000 }, async () => {
    const g = await open();
    const { frames, evaluate } = g;
    const made = await evaluate(() => {
        localStorage.clear();
        game.userSettings.aiSquad = 'on';
        const r = V30.career.create({ slot: 2, name: 'Mara', path: 'coach', region: 'verd', seed: 9, org: { name: 'PALE HARBOR', tag: 'PLH', color: '#22c55e', accent: '#14532d', emblem: 'wave' } });
        return { ok: r.ok, fx: V30.career.nextFixture() };
    });
    assert.ok(made.ok);
    assert.deepEqual([made.fx.playing, made.fx.lineup.length, made.fx.myTeam.name], [false, 5, 'PALE HARBOR']);
    // What headquarters names for both fives. The agent selected for your own matches is one of yours here: you only
    // watch, so it must not be taken from your five
    const named = await evaluate((oppId) => {
        const five = (id) => V30.career.rosterFor(id).filter((p) => p.starter);
        const all = five().concat(five(oppId));
        agentSystem.selectAgent(all[0].agent);
        return all.map((p) => [p.id, p.agent]);
    }, made.fx.opponent.id);
    const launched = await evaluate(() => V30.career.playFixture());
    assert.deepEqual([launched.ok, launched.spectator], [true, true]);
    await frames(4);
    const field = await squads(g);
    assert.equal(field.spectator, true);
    assert.deepEqual(field.blue.slice().sort(), made.fx.lineup.map((p) => p.id).sort());
    assert.deepEqual(field.red.slice().sort(), made.fx.opposition.map((p) => p.id).sort());
    assert.deepEqual(await evaluate(() => V25.ai.v30.state().actors.map((a) => [a.playerId, a.agentId]).sort()), named.sort(), 'the watched match fields the named agents');
    // Leaving before anything happened changes nothing
    const dropped = await evaluate(() => {
        tacticalDirector.setGameMode('wave');
        return { history: V30.career.active().history.length, squad: game.userSettings.aiSquad, fx: V30.career.nextFixture(), live: V30.career.liveFixture() };
    });
    assert.deepEqual([dropped.history, dropped.squad, dropped.fx.id, dropped.live], [0, 'on', made.fx.id, null]);
    const sim = await evaluate(() => {
        const first = V30.career.simulateFixture(), c = V30.career.active();
        return { ok: first.ok, res: first.result, history: c.history.length, applied: c.applied.slice(), next: V30.career.nextFixture().id };
    });
    assert.ok(sim.ok && sim.res.simulated);
    assert.equal(sim.history, 1);
    assert.deepEqual(sim.applied, [made.fx.id]);
    assert.notEqual(sim.next, made.fx.id);
    assert.deepEqual(g.errors, []);
});

test('Career: a player through seasons of offers, benching, transfers and retirement stays consistent', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, out = { problems: [], offers: {} };
        const check = (ok, what) => { if (!ok && out.problems.length < 20) out.problems.push(what); };
        const act = (res, what) => check(res.ok, `${what}: ${res.reason}`);
        cr.create({ slot: 3, name: 'Juno', path: 'player', role: 'SENTINEL', agent: 'sage', region: 'sun', seed: 404 });
        // Turning the first round of trials down leaves them on the table until one is taken
        act(cr.decline(cr.offers()[0].id), 'decline');
        check(cr.offers().length === 2 && cr.active().status === 'unsigned', 'declined one trial');
        act(cr.advance(), 'free agent week');
        check(cr.offers().length === 3 && cr.summary().week === 2, 'new trials after a week');
        act(cr.accept(cr.offers()[1].id), 'accept');
        // The trial itself is played in the browser test; here it is closed and the player benched, so fixtures can be simulated
        const bench = (c) => {
            const t = c.world.teams.find((x) => x.id === c.contract.teamId);
            if (!t.st.includes('az_you')) return;
            const sub = t.bn.find((id) => id !== 'az_you');
            t.st[t.st.indexOf('az_you')] = sub;
            t.bn[t.bn.indexOf(sub)] = 'az_you';
        };
        act(cr.mutate((c) => { c.status = 'active'; c.trialLeft = 0; c.contract.role = 'bench'; c.coachTrust = 10; bench(c); }, 'test'), 'bench');
        const teams = new Set([cr.summary().team.id]);
        let sims = 0, asked = false, trained = 0, recalled = 0, guard = 0;
        while (cr.summary().season <= 6 && guard++ < 500) {
            const s = cr.summary();
            if (s.status === 'deciding' || (s.status === 'offseason' && cr.offers().length && (!s.contract || s.contract.until <= s.season))) {
                const offer = cr.offers()[cr.offers().length - 1];
                out.offers[offer.kind] = (out.offers[offer.kind] || 0) + 1;
                act(cr.accept(offer.id), 'accept ' + offer.kind);
                teams.add(cr.summary().team.id);
                continue;
            }
            if (s.status === 'unsigned') { act(cr.accept(cr.offers()[0].id), 'new trial'); act(cr.mutate((c) => { c.status = 'active'; c.trialLeft = 0; c.contract.role = 'bench'; bench(c); }, 'test'), 'bench'); continue; }
            const fx = cr.nextFixture();
            if (fx && fx.playing) { recalled++; act(cr.mutate((c) => { c.contract.role = 'bench'; c.coachTrust = 10; bench(c); }, 'test'), 'bench again'); continue; }
            if (fx) { const res = cr.simulateFixture(); act(res, `sim s${s.season}w${s.week}`); if (!res.ok) break; sims++; }
            else { const res = cr.advance(); act(res, `advance s${s.season}w${s.week} ${s.status}`); if (!res.ok) break; }
            if (!asked && s.season === 2 && cr.summary().status === 'active') { asked = true; act(cr.requestTransfer(), 'transfer request'); }
            if (cr.summary().status === 'active' && cr.summary().money >= cr.TRAIN_COST && cr.train('aim').ok) { trained++; check(cr.train('aim').reason === 'once-a-week', 'one session a week'); }
            check(!cr.validate(cr.active()).length, 'valid after each step');
        }
        const before = cr.summary();
        out.before = { season: before.season, money: before.money, matches: before.totals.m, seasons: cr.seasons().length };
        // This run never put the player on the field, so the record below is given to them: the Hall of Fame takes a great
        // career only, and the line that follows checks that it takes this one, once
        cr.mutate((c) => { const me = c.world.players.find((p) => p.id === 'az_you'); me.c[0] = 30; me.c[7] = 14; }, 'test');
        act(cr.retire(), 'retire');
        out.after = { status: cr.summary().status, team: cr.summary().team, next: cr.nextFixture(), hall: cr.hallOfFame().filter((h) => h.human).length,
            again: cr.retire().reason, advance: cr.advance().reason, play: cr.playFixture().reason };
        out.sims = sims; out.teams = teams.size; out.trained = trained; out.recalled = recalled;
        out.bytes = localStorage.getItem(V30.store.key(3)).length;
        out.reload = [cr.load(3).ok, cr.summary().status, cr.milestones().some((m) => m.k === 'retired')];
        return out;
    });
    console.log('player career', JSON.stringify(r));
    assert.deepEqual(r.problems, []);
    assert.equal(r.before.season, 7);
    assert.equal(r.before.seasons, 6);
    assert.ok(r.sims >= 40 && r.before.matches === r.sims, `every fixture counted once: ${r.before.matches} ${r.sims}`);
    assert.ok(r.teams >= 2, 'moved at least once');
    assert.ok(r.before.money > 0 && r.trained > 0);
    assert.deepEqual(r.after, { status: 'retired', team: null, next: null, hall: 1, again: 'retired', advance: 'retired', play: 'no-fixture' });
    assert.ok(r.bytes < 800000, 'save size ' + r.bytes);
    assert.deepEqual(r.reload, [true, 'retired', true]);
    assert.deepEqual(g.errors, []);
});

test('Career: a title is awarded once with its prize, and a mid-season transfer moves the player', { timeout: 600000 }, async () => {
    const g = await open();
    const title = await g.evaluate(() => {
        const cr = V30.career;
        cr.create({ slot: 1, name: 'Ivo', path: 'coach', region: 'north', seed: 12, org: { name: 'IRON TIDE', tag: 'IRT', color: '#3b82f6', accent: '#1e3a8a', emblem: 'crown' } });
        // A side far above the circuit, so the season ends with silverware
        cr.mutate((c) => {
            for (const id of c.world.teams.find((t) => t.id === 'az_t_org').st) {
                const p = c.world.players.find((x) => x.id === id);
                p.mmr = 2650; p.sk = p.sk.map(() => 960);
            }
        }, 'test');
        for (let i = 0; i < 40 && cr.summary().status !== 'offseason'; i++) {
            const res = cr.nextFixture() ? cr.simulateFixture() : cr.advance();
            if (!res.ok) return { failed: res.reason };
        }
        const c = cr.active();
        return { trophies: c.trophies.map((t) => t.kind), milestones: c.milestones.filter((m) => m.k === 'title' || m.k === 'cup').length,
            money: c.money, season: cr.seasons()[0], titles: cr.team().titles };
    });
    assert.ok(!title.failed, title.failed);
    assert.ok(title.trophies.includes('region'), 'regional title: ' + JSON.stringify(title));
    assert.equal(title.milestones, title.trophies.length);
    assert.equal(title.season.champion, true);
    assert.equal(title.titles, 1);
    await reload(g);
    const after1 = await g.evaluate(() => ({ trophies: V30.career.trophies().map((t) => t.kind), money: V30.career.active().money, seasons: V30.career.seasons().length }));
    assert.deepEqual(after1, { trophies: title.trophies, money: title.money, seasons: 1 }, 'loading again awards nothing');
    const next = await g.evaluate(() => {
        const ok = V30.career.advance().ok;
        return { ok, trophies: V30.career.trophies().length, money: V30.career.active().money, season: V30.career.summary().season };
    });
    assert.deepEqual(next, { ok: true, trophies: title.trophies.length, money: title.money, season: 2 });

    const move = await g.evaluate(() => {
        const cr = V30.career;
        cr.create({ slot: 2, name: 'Nix', path: 'player', role: 'DUELIST', region: 'coast', seed: 88 });
        cr.accept(cr.offers()[1].id);
        cr.mutate((c) => {
            c.status = 'active'; c.trialLeft = 0; c.contract.role = 'bench'; c.coachTrust = 10;
            const t = c.world.teams.find((x) => x.id === c.contract.teamId), sub = t.bn.find((id) => id !== 'az_you');
            t.st[t.st.indexOf('az_you')] = sub; t.bn[t.bn.indexOf(sub)] = 'az_you';
        }, 'test');
        const from = cr.summary().team.id;
        const asked = cr.requestTransfer().ok, sim = cr.simulateFixture().ok;
        const offer = cr.offers().find((o) => o.teamId !== from && o.role === 'starter');
        const ok = !!offer && cr.accept(offer.id).ok;
        const t = cr.active().world.teams;
        return { asked, sim, ok, moved: cr.summary().team.id !== from, starter: cr.summary().starter, status: cr.summary().status, offers: cr.offers().length,
            seats: t.filter((x) => x.st.concat(x.bn).includes('az_you')).length, errors: cr.validate(cr.active()) };
    });
    assert.deepEqual(move, { asked: true, sim: true, ok: true, moved: true, starter: true, status: 'active', offers: 0, seats: 1, errors: [] });
    assert.deepEqual(g.errors, []);
});
