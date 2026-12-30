// Ascension demonstration 2 (V3.0): ten seasons on each of three seeds through the game's public career API.
// Shared helpers: ascension-demos-kit.js.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { closeBrowser } = require('./harness');
const { report, open } = require('./ascension-demos-kit');

after(closeBrowser);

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
