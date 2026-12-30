// Review fixes for the Ascension career: states the public actions can reach that lost an audition, carried one season
// into the next, took money for nothing, or said on screen something the code did not do. One page serves every test;
// fixtures are finished through the match engine's own result path with the score given.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { bootStandIn: boot, closeBrowser } = require('./harness');

after(closeBrowser);

let game = null;
async function open() {
    if (!game) {
        game = await boot({ file: 'game/valorant-fps.html', quality: 'low', menu: true });
        await game.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
        await game.evaluate(() => {
            window.__play = (us, them) => {
                const r = V30.career.playFixture();
                if (!r.ok || r.applied) return r;
                matchMode.round = us + them;
                matchMode.us = us;
                matchMode.them = them;
                matchMode.finish(performance.now());
                tacticalDirector.setGameMode('wave');
                return r;
            };
            // Signed to a club outright, past the trial
            window.__signed = (opts, over) => {
                localStorage.clear();
                const cr = V30.career;
                cr.create(Object.assign({ slot: 1, overwrite: true, name: 'Rev', path: 'player', region: 'north', seed: 21 }, opts));
                cr.accept(cr.offers()[1].id);
                cr.mutate((c) => Object.assign(c, { status: 'active', trialLeft: 0 }) && Object.assign(c.contract, { role: 'starter', until: 3, guarantee: 99 }, over), 'test');
            };
            window.__org = (opts) => {
                localStorage.clear();
                V30.career.create(Object.assign({ slot: 1, overwrite: true, name: 'Boss', path: 'coach', region: 'north', seed: 4,
                    org: { name: 'PALE TIDE', tag: 'PTI', color: '#22c55e', accent: '#14532d', emblem: 'wave' } }, opts));
            };
        });
    }
    return game;
}

test('A trial with no matches left in the season carries over and its auditions are still played', { timeout: 900000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        localStorage.clear();
        const cr = V30.career;
        cr.create({ slot: 1, name: 'Ola', path: 'player', region: 'north', seed: 7 });
        for (let i = 0; i < 10; i++) cr.advance();
        const offer = cr.offers().find((o) => !cr.fixtures({ week: cr.summary().week, team: o.teamId }).length);
        cr.accept(offer.id);
        const out = { week: cr.summary().week, fx: cr.nextFixture(), end: cr.advance().ok };
        out.closed = [cr.summary().status, cr.active().trialLeft, cr.offers().length, cr.milestones().filter((m) => m.k === 'goal').length];
        V30.hq.open('home');
        out.card = V30.viewContainer('hq').querySelector('.hq-next').textContent;
        out.begin = cr.advance().ok;
        out.next = [cr.summary().status, cr.summary().season, cr.nextFixture().trial, cr.nextFixture().playing, cr.summary().team.id === offer.teamId];
        __play(4, 1);
        __play(4, 2);
        out.after = [cr.summary().status, cr.active().trialLeft, cr.offers().length > 0];
        mainMenu.hide();
        return out;
    });
    assert.equal(r.week, 11);
    assert.equal(r.fx, null, 'the trial side is out of the playoffs');
    assert.equal(r.end, true);
    assert.deepEqual(r.closed, ['offseason', 2, 0, 0], 'no verdict and no season goal for a trial that was not played');
    assert.match(r.card, /trial carries into the new season/);
    assert.equal(r.begin, true);
    assert.deepEqual(r.next, ['trial', 2, true, true, true]);
    assert.deepEqual(r.after, ['deciding', 0, true]);
    assert.deepEqual(g.errors, []);
});

test('A free agent\'s record starts again with the new season, and the old one is filed', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        localStorage.clear();
        const cr = V30.career;
        cr.create({ slot: 1, name: 'Uma', path: 'player', region: 'north', seed: 5 });
        cr.accept(cr.offers()[1].id);
        __play(4, 1);
        __play(1, 4);
        for (const o of cr.offers()) cr.decline(o.id);
        for (let i = 0; i < 30 && cr.summary().season === 1; i++) cr.advance();
        return { status: cr.summary().status, season: cr.summary().season, tally: cr.summary().tally.m,
            seasons: cr.seasons().map((x) => [x.s, x.team, x.w, x.l]), opened: cr.milestones().filter((m) => m.k === 'season').length, totals: cr.summary().totals.m };
    });
    assert.deepEqual(r, { status: 'unsigned', season: 2, tally: 0, seasons: [[1, null, 1, 1]], opened: 1, totals: 2 });
});

test('Transfer offers asked for while knocked out stop the calendar so they can be answered', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        __signed({ region: 'coast', seed: 33 });
        const cr = V30.career;
        for (let i = 0; i < 20 && cr.summary().week <= 10; i++) { if (cr.nextFixture()) __play(1, 7); else cr.advance(); }
        const out = { fixture: cr.nextFixture(), asked: cr.requestTransfer().ok };
        const adv = cr.advance();
        // the transfer window's own choice of clubs, not the single offer the season's end would leave
        out.adv = [adv.ok, cr.summary().status, cr.summary().week < 15, cr.offers().length > 1];
        out.on = cr.advance().ok;   // and the season still ends from there
        for (let i = 0; i < 5 && cr.summary().status !== 'offseason'; i++) cr.advance();
        out.end = cr.summary().status;
        return out;
    });
    assert.deepEqual(r, { fixture: null, asked: true, adv: [true, 'active', true, true], on: true, end: 'offseason' });
});

test('A substitute contract is not undone by the first match watched from the bench', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        __signed({ region: 'verd', seed: 3 });
        const cr = V30.career, out = [];
        const from = cr.summary().team.id;
        const to = cr.standings().find((t) => t.tid !== from).tid;
        cr.mutate((c) => { c.offers = [{ id: 'of_test', teamId: to, team: 'X', kind: 'transfer', role: 'bench', salary: 500, bonus: 100, seasons: 2, guarantee: 0, goal: 'playoffs', fit: 1, pros: [], cons: [] }]; }, 'test');
        out.push(cr.accept('of_test').ok, cr.active().coachTrust, cr.summary().starter);
        const sim = cr.simulateFixture();
        out.push(sim.ok, cr.summary().starter, cr.active().contract.role);
        return out;
    });
    assert.deepEqual(r, [true, 40, false, true, false, 'bench']);
});

test('Extra training moves the coach\'s trust, and is not sold where it cannot', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        __signed({}, {});
        const cr = V30.career;
        cr.mutate((c) => { c.money = 10000; c.coachTrust = 50; }, 'test');
        const out = { ok: cr.train('aim').ok, trust: cr.active().coachTrust, money: cr.active().money };
        cr.mutate((c) => { c.trainedWeek = ''; c.coachTrust = 100; }, 'test');
        out.full = [cr.train('aim').reason, cr.active().money];
        V30.hq.open('contract');
        const root = V30.viewContainer('hq');
        out.label = /your coach notices \(\+2 trust\)/.test(root.textContent) && !/when your matches are simulated/.test(root.textContent);
        mainMenu.hide();
        // With no club there is nobody to notice
        localStorage.clear();
        cr.create({ slot: 1, overwrite: true, name: 'Free', path: 'player', region: 'north', seed: 2 });
        cr.mutate((c) => { c.money = 10000; }, 'test');
        out.unsigned = [cr.train('aim').reason, cr.active().money];
        V30.hq.open('contract');
        out.buttons = Array.from(V30.viewContainer('hq').querySelectorAll('[data-a="train"]')).every((b) => b.disabled);
        mainMenu.hide();
        return out;
    });
    assert.deepEqual(r, { ok: true, trust: 52, money: 8500, full: ['coach-full', 8500], label: true, unsigned: ['no-coach', 10000], buttons: true });
});

test('A watched match with rounds on the board cannot be swapped for a simulated one', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        __org();
        const cr = V30.career, st = V30.store;
        const id = cr.nextFixture().id;
        cr.playFixture();
        matchMode.them = 2;
        matchMode.round = 2;
        V30.emit('roundEnd', { mode: matchMode, won: false, reason: 'test', now: performance.now() });
        // The page closes here: the save and its checkpoint are what is left
        const keys = [st.key(1), st.key(1, 'live')], kept = keys.map((k) => localStorage.getItem(k));
        tacticalDirector.setGameMode('wave');
        keys.forEach((k, i) => localStorage.setItem(k, kept[i]));
        cr.load(1);
        V30.hq.open('home');
        const buttons = Array.from(V30.viewContainer('hq').querySelectorAll('.hq-next .hq-btn')).map((b) => b.dataset.a);
        const out = { same: cr.nextFixture().id === id, resume: cr.nextFixture().resume && cr.nextFixture().resume.round, buttons, sim: cr.simulateFixture().reason,
            history: cr.active().history.length, kept: !!localStorage.getItem(st.key(1, 'live')) };
        mainMenu.hide();
        // Before a round is over there is nothing to protect
        __org();
        cr.playFixture();
        const at = [st.key(1), st.key(1, 'live')], was = at.map((k) => localStorage.getItem(k));
        tacticalDirector.setGameMode('wave');
        at.forEach((k, i) => localStorage.setItem(k, was[i]));
        cr.load(1);
        out.fresh = cr.simulateFixture().ok;

        // Nor can a player sign for another club and leave the match behind
        __signed();
        const to = cr.standings().find((x) => x.tid !== cr.summary().team.id).tid;
        cr.mutate((c) => { c.offers = [{ id: 'of_test', teamId: to, team: 'X', kind: 'transfer', role: 'starter', salary: 500, bonus: 100, seasons: 2, guarantee: 0, goal: 'playoffs', fit: 1, pros: [], cons: [] }]; }, 'test');
        cr.playFixture();
        matchMode.them = 2;
        matchMode.round = 2;
        V30.emit('roundEnd', { mode: matchMode, won: false, reason: 'test', now: performance.now() });
        const on = [st.key(1), st.key(1, 'live')], then = on.map((k) => localStorage.getItem(k));
        tacticalDirector.setGameMode('wave');
        on.forEach((k, i) => localStorage.setItem(k, then[i]));
        cr.load(1);
        const team = cr.summary().team.id;
        out.sign = [cr.accept('of_test').reason, cr.summary().team.id === team];
        return out;
    });
    assert.deepEqual(r, { same: true, resume: 3, buttons: ['play'], sim: 'started', history: 0, kept: true, fresh: true, sign: ['started', true] });
    assert.deepEqual(g.errors, []);
});

test('A manager\'s squad can be paid at every circuit strength', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const out = [];
        for (const difficulty of ['rookie', 'pro', 'elite']) {
            for (const seed of [1, 2, 3]) {
                __org({ difficulty, seed });
                const sim = V30.career.simulateFixture();
                // income less wages, before any win bonus
                out.push([difficulty, seed, sim.result.money.salary]);
            }
        }
        return out;
    });
    for (const [difficulty, seed, net] of r) assert.ok(net > 0, `${difficulty} seed ${seed}: a week nets ${net}`);
});

test('The decline question and a manager\'s retirement card say what the career does', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, out = {};
        const root = () => V30.viewContainer('hq');
        const askDecline = () => {
            V30.hq.open('contract');
            root().querySelector('[data-a="decline"]').click();
            const text = root().querySelector('.hq-confirm p').textContent;
            root().querySelector('[data-a="yes"]').click();
            return text;
        };
        // One offseason offer, with a contract that runs on (a losing season: a cup would bring a second, from abroad)
        __signed({ region: 'sun', seed: 21 });
        for (let i = 0; i < 40 && cr.summary().status !== 'offseason'; i++) { if (cr.nextFixture()) __play(3, 7); else cr.advance(); }
        out.offers = cr.offers().length;
        out.kept = [askDecline(), cr.offers().length, !!cr.active().contract];
        // The same question for the last offer of a contract that is over
        __signed({ region: 'sun', seed: 21 }, { until: 1 });
        for (let i = 0; i < 40 && cr.summary().status !== 'offseason'; i++) { if (cr.nextFixture()) __play(7, 3); else cr.advance(); }
        for (const o of cr.offers().slice(1)) cr.decline(o.id);
        out.freed = [askDecline(), cr.offers().length, !!cr.active().contract];

        // A manager is not entered in the Hall of Fame, and is not told they are
        __org();
        cr.retire();
        V30.hq.open('home');
        out.card = root().querySelector('.hq-next').textContent;
        out.hof = cr.hallOfFame().filter((h) => h.human).length;
        mainMenu.hide();
        return out;
    });
    assert.equal(r.offers, 1);
    assert.doesNotMatch(r.kept[0], /free agent/);
    assert.match(r.kept[0], /current contract stands/);
    assert.deepEqual(r.kept.slice(1), [0, true]);
    assert.match(r.freed[0], /makes you a free agent/);
    assert.deepEqual(r.freed.slice(1), [0, false]);
    assert.doesNotMatch(r.card, /Hall of Fame/);
    assert.equal(r.hof, 0);
    assert.deepEqual(g.errors, []);
});

test('A long career trims old milestones without recording a one-off one again', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, out = {};
        __org();
        cr.simulateFixture();
        cr.mutate((c) => { for (let i = 0; i < 199; i++) c.milestones.push({ s: 1, w: 1, k: 'sign', t: 'Signed a player' }); c.milestones.length = 200; }, 'test');
        for (let i = 0; i < 6; i++) { const best = cr.freeAgents()[0]; cr.mutate((c) => { c.money = 100000; }, 'test'); cr.sign(best.id); cr.release(best.id); }
        cr.advance();
        cr.simulateFixture();
        out.miles = [cr.milestones().length, cr.milestones().filter((m) => m.k === 'start').length, cr.milestones().filter((m) => m.k === 'first-match').map((m) => m.w)];
        return out;
    });
    assert.deepEqual(r.miles, [200, 1, [1]]);
    assert.deepEqual(g.errors, []);
});

test('Trial offers, a losing week and a retired manager\'s squad page are worded for what happened', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, W = V30.world, out = {};
        const root = () => V30.viewContainer('hq');
        localStorage.clear();
        const promises = [];
        for (const seed of [1, 2, 3, 4, 5]) {
            cr.create({ slot: 1, overwrite: true, name: 'Ivo', path: 'player', region: 'north', seed });
            for (const o of cr.offers()) promises.push(...o.pros.filter((p) => /starting/i.test(p)));
        }
        out.promises = [promises.length > 0, promises.every((p) => p.startsWith('A good trial earns a '))];

        // Five salaries no income covers: the week is reported as a loss, not as a negative payment
        __org();
        cr.mutate((c) => { for (const p of cr.rosterFor()) W.playerOf(c.world, p.id).mmr = 2600; c.money = 500000; }, 'test');
        const sim = cr.simulateFixture();
        V30.hq.open('home');
        out.pay = [sim.result.money.salary < 0, /Wages over income/.test(root().textContent), /Paid -/.test(root().textContent)];

        cr.retire();
        V30.hq.open('squad');
        out.squad = [/stepped down/.test(root().textContent), /playing days/.test(root().textContent)];
        mainMenu.hide();
        return out;
    });
    assert.deepEqual(r, { promises: [true, true], pay: [true, true, false], squad: [true, false] });
    assert.deepEqual(g.errors, []);
});

test('A champion who retires before the season closes keeps the title', { timeout: 900000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, W = V30.world, out = {};
        const champion = () => {
            cr.mutate((c) => { for (const p of cr.rosterFor()) if (!p.isHuman) W.playerOf(c.world, p.id).mmr = 2600; }, 'test');
            for (let i = 0; i < 30 && cr.summary().week <= 12; i++) {
                if (!cr.nextFixture()) cr.advance();
                else if (!cr.simulateFixture().ok) __play(7, 1);
            }
            return [cr.summary().week, cr.team().titles];
        };
        const books = () => [cr.trophies().map((t) => t.kind), cr.seasons().map((x) => [x.s, x.champion])];
        __org({ seed: 1 });
        out.coach = [champion(), cr.retire().ok, books()];
        __signed({ seed: 1 });
        out.player = [champion(), cr.retire().ok, books(), cr.hallOfFame().find((h) => h.human).ti];
        return out;
    });
    const kept = [['region'], [[1, true]]];
    assert.deepEqual(r.coach, [[13, 1], true, kept], 'the organisation keeps the title and the season is filed');
    assert.deepEqual(r.player, [[13, 1], true, kept, 1], 'the Hall of Fame counts it');
    assert.deepEqual(g.errors, []);
});

test('A trial whose last audition ends the season is decided on the offers that trial earned', { timeout: 900000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        localStorage.clear();
        const cr = V30.career, out = {};
        cr.create({ slot: 1, name: 'Ola', path: 'player', region: 'north', seed: 2 });
        for (let i = 0; i < 13; i++) cr.advance();
        const offer = cr.offers().find((o) => cr.fixtures({ week: 14, team: o.teamId }).length);
        cr.accept(offer.id);
        __play(4, 1);
        out.second = [cr.summary().week, cr.nextFixture().stage];
        __play(4, 2);
        out.state = [cr.summary().status, cr.summary().trialLeft, cr.offers().map((o) => o.kind).includes('renewal'), cr.offers()[0].kind];
        V30.hq.open('home');
        out.card = V30.viewContainer('hq').querySelector('.hq-next').textContent;
        out.sign = cr.accept(cr.offers()[0].id).ok;
        out.begin = cr.advance().ok;
        out.next = [cr.summary().season, cr.summary().status, !!cr.nextFixture()];
        mainMenu.hide();
        return out;
    });
    assert.deepEqual(r.second, [15, 'if']);
    assert.deepEqual(r.state, ['offseason', 0, false, 'trial-end']);
    assert.doesNotMatch(r.card, /trial carries/);
    assert.match(r.card, /DECIDE YOUR CONTRACT/);
    assert.deepEqual([r.sign, r.begin, r.next], [true, true, [2, 'active', true]]);
    assert.deepEqual(g.errors, []);
});

test('A good trial is offered at least the terms its card showed', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        localStorage.clear();
        const cr = V30.career, W = V30.world;
        cr.create({ slot: 1, name: 'Ada', path: 'player', region: 'north', seed: 19 });
        const card = cr.offers()[2];
        cr.accept(card.id);
        // The club climbs the table of strength during the trial, which on its own changes what it would offer
        cr.mutate((c) => { for (const p of cr.rosterFor()) if (!p.isHuman) W.playerOf(c.world, p.id).mmr = 2600; }, 'test');
        __play(4, 1);
        __play(4, 2);
        const offer = cr.offers().find((o) => o.teamId === card.teamId);
        return { card: [card.role, card.guarantee, card.seasons, card.goal], offer: [offer.role, offer.guarantee, offer.seasons, offer.goal],
            pays: offer.salary >= card.salary && offer.bonus >= card.bonus, said: offer.pros.includes('Starting place guaranteed for 6 matches') };
    });
    assert.deepEqual(r.card, ['starter', 6, 2, 'development']);
    assert.deepEqual(r.offer, r.card);
    assert.deepEqual([r.pays, r.said], [true, true]);
    assert.deepEqual(g.errors, []);
});

test('A part-played fixture resumes at its own length, and a match in progress keeps its five', { timeout: 900000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, st = V30.store, out = {};
        __org();
        cr.setFormat('competitive');
        // With five players there is nobody to swap, so no swap is offered
        const swaps = () => { V30.hq.open('squad'); return Array.from(V30.viewContainer('hq').querySelectorAll('[data-a="swap"]')).map((b) => b.disabled); };
        cr.rosterFor().filter((p) => !p.starter).forEach((p) => cr.release(p.id));
        out.swaps = [swaps()];
        cr.sign(cr.freeAgents()[0].id);
        out.swaps.push(swaps());
        cr.playFixture();
        matchMode.round = 19;
        matchMode.us = 10;
        matchMode.them = 9;
        V30.emit('roundEnd', { mode: matchMode, won: true, reason: 'test', now: performance.now() });
        const five = cr.rosterFor().filter((p) => p.starter).map((p) => p.id), spare = cr.rosterFor().find((p) => !p.starter).id;
        out.live = [cr.release(five[0]).reason, cr.setLineup([spare].concat(five.slice(1))).reason, cr.rosterFor().filter((p) => p.starter).map((p) => p.id).join() === five.join()];
        // The page closes here: the save and its checkpoint are what is left
        const keys = [st.key(1), st.key(1, 'live')], kept = keys.map((k) => localStorage.getItem(k));
        tacticalDirector.setGameMode('wave');
        keys.forEach((k, i) => localStorage.setItem(k, kept[i]));
        cr.load(1);
        cr.setFormat('short');
        out.card = [cr.nextFixture().format, cr.nextFixture().winTarget];
        cr.playFixture();
        out.match = [matchMode.cfg.winTarget, matchMode.us, matchMode.them, matchMode.phase === 'over'];
        matchMode.us = 13;
        matchMode.round = 22;
        matchMode.finish(performance.now());
        tacticalDirector.setGameMode('wave');
        out.result = [cr.lastResult().us, cr.lastResult().them];
        // The new length is used from the next fixture
        out.next = cr.nextFixture() ? cr.nextFixture().winTarget : 7;
        return out;
    });
    assert.deepEqual(r.swaps, [Array(5).fill(true), Array(6).fill(false)]);
    assert.deepEqual(r.live, ['live', 'live', true]);
    assert.deepEqual(r.card, ['competitive', 13]);
    assert.deepEqual(r.match, [13, 10, 9, false]);
    assert.deepEqual(r.result, [13, 9]);
    assert.equal(r.next, 7);
    assert.deepEqual(g.errors, []);
});

test('Headquarters speaks of the right match, season and club, and offers nothing it cannot do', { timeout: 900000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, out = {};
        const root = () => V30.viewContainer('hq');
        const click = (sel) => root().querySelector(sel).click();
        const since = () => { V30.hq.open('home'); const el = root().querySelector('.hq-since'); return el ? el.textContent : ''; };

        // A new coach: what trust did belongs to the match, not to where it stands now
        __signed();
        __play(1, 7);
        const to = cr.standings().find((x) => x.tid !== cr.summary().team.id).tid;
        cr.mutate((c) => { c.offers = [{ id: 'of_test', teamId: to, team: 'X', kind: 'transfer', role: 'starter', salary: 500, bonus: 100, seasons: 3, guarantee: 99, goal: 'playoffs', fit: 1, pros: [], cons: [] }]; }, 'test');
        cr.accept('of_test');
        out.trust = since();
        // A pick that works clears the refusal of the one before
        cr.mutate((c) => { c.money = 10000; }, 'test');
        V30.hq.open('contract');
        click('[data-a="train"]');
        click('[data-a="train"]');
        out.refused = !!root().querySelector('.hq-msg.bad');
        click('[data-a="setagent"][data-v="sage"]');
        out.cleared = !root().querySelector('.hq-msg.bad');
        // Asked once, the transfer button says so
        click('[data-a="transfer"]');
        click('[data-a="yes"]');
        const t = root().querySelector('[data-a="transfer"]');
        out.asked = [t.disabled, t.textContent];
        // Next season, last season's match says which season it was
        for (let i = 0; i < 40 && cr.summary().season === 1; i++) {
            if (cr.nextFixture()) __play(7, 3);
            else if (!cr.advance().ok) cr.accept(cr.offers()[0].id);
        }
        out.season = since();
        cr.retire();
        V30.hq.open('squad');
        out.retired = Array.from(root().querySelectorAll('.hq-page .hq-btn')).map((b) => b.textContent);

        // A weak club offering its bench does not promise playing time, or claim its players are young
        localStorage.clear();
        cr.create({ slot: 1, overwrite: true, name: 'Ben', path: 'player', region: 'north', seed: 8 });
        cr.accept(cr.offers()[2].id);
        cr.mutate((c) => { c.status = 'active'; c.trialLeft = 0; Object.assign(c.contract, { role: 'starter', until: 3, guarantee: 99 }); c.coachTrust = 42; c.transferWish = true; }, 'test');
        const club = cr.summary().team.id;
        __play(1, 7);
        const own = cr.offers().find((o) => o.teamId === club);
        out.bench = [own.role, own.pros];
        mainMenu.hide();
        return out;
    });
    assert.match(r.trust, /Coach trust (rose|fell) by \d+ in that match\./);
    assert.deepEqual([r.refused, r.cleared], [true, true]);
    assert.deepEqual(r.asked, [true, 'TRANSFER REQUESTED']);
    assert.match(r.season, /Season 1, week \d+:/);
    assert.deepEqual(r.retired, ['SEE THE RECORD']);
    assert.equal(r.bench[0], 'bench');
    assert.ok(r.bench[1].includes('A rebuilding side') && !r.bench[1].some((p) => /playing time|young/.test(p)), r.bench[1].join('; '));
    assert.deepEqual(g.errors, []);
});

test('A season goal that is met is paid and recorded when the season closes', { timeout: 900000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career;
        __signed();
        cr.mutate((c) => { c.contract.goal = 'development'; c.contract.until = 3; c.contract.guarantee = 99; }, 'test');
        let before = null;
        for (let i = 0; i < 60 && cr.summary().status !== 'offseason'; i++) {
            // A season rating of 2 keeps the development goal met whatever the matches give
            cr.mutate((c) => { c.season.rsum = 2 * (c.season.rm || 1); c.season.rm = c.season.rm || 1; }, 'test');
            before = [cr.summary().money, cr.summary().contract.salary];
            if (!cr.nextFixture()) cr.advance();
            else if (!cr.simulateFixture().ok) __play(7, 3);
        }
        const goal = cr.milestones().filter((m) => m.k === 'goal').map((m) => m.t);
        return { status: cr.summary().status, goal, gained: cr.summary().money - before[0], salary: before[1] };
    });
    assert.equal(r.status, 'offseason');
    assert.deepEqual(r.goal, ['Met the season goal (development)']);
    assert.ok(r.gained >= r.salary * 4, `${r.gained} paid on a salary of ${r.salary}`);
    assert.deepEqual(g.errors, []);
});

test('The market\'s price tells no more than the stars do, and a signing is paid what was agreed', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        __org({ seed: 2024, difficulty: 'pro' });
        const cr = V30.career, W = V30.world, out = {};
        const mmr = (id) => W.playerOf(cr.active().world, id).mmr;
        cr.mutate((c) => { c.money = 1000000; }, 'test');
        const agents = cr.freeAgents();
        // Unscouted, the wage and the fee are exactly what the stars say
        out.asStars = agents.every((a) => a.wage === W.wage({ mmr: 600 + a.rating * 320 }) && a.fee === a.wage * 4);
        // so players far apart in rating can ask the same
        out.hidden = agents.some((a) => agents.some((b) => a.wage === b.wage && Math.abs(mmr(a.id) - mmr(b.id)) >= 150));
        // A report narrows the stars and leaves the price
        out.held = agents.slice(0, 12).every((a) => {
            cr.scout(a.id); cr.scout(a.id); cr.scout(a.id);
            const s = cr.scoutReport(a.id);
            return s.level === 3 && s.wage === a.wage && s.fee === a.fee;
        });
        // A signing costs the fee shown and adds the wage shown to the weekly bill
        const pick = agents.find((a) => a.wage !== W.wage({ mmr: mmr(a.id) }));
        const before = [cr.summary().money, cr.summary().wages];
        out.signed = cr.sign(pick.id).ok;
        out.paid = [before[0] - cr.summary().money === pick.fee, cr.summary().wages - before[1] === pick.wage,
            cr.rosterFor().find((p) => p.id === pick.id).wage === pick.wage, cr.scoutReport(pick.id).wage === pick.wage];
        out.valid = cr.validate(cr.active());
        // A save from before the agreed wages were kept is still a career
        const old = JSON.parse(JSON.stringify(cr.active()));
        delete old.deals;
        out.old = cr.validate(old);
        out.released = [cr.release(pick.id).ok, Object.keys(cr.active().deals).length];
        return out;
    });
    assert.deepEqual(r, { asStars: true, hidden: true, held: true, signed: true, paid: [true, true, true, true], valid: [], old: [], released: [true, 0] });
    assert.deepEqual(g.errors, []);
});

test('Players the market shows with the same stars are listed in no order of their rating, the same after a reload', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, W = V30.world, out = { pairs: 0, better: 0, earlier: 0, sorted: true, same: true };
        for (const [seed, difficulty] of [[2024, 'rookie'], [2024, 'pro'], [2024, 'elite'], [7, 'rookie'], [7, 'pro'], [7, 'elite']]) {
            __org({ seed, difficulty });
            const list = cr.freeAgents(), order = list.map((p) => p.id).join();
            const mmr = (id) => W.playerOf(cr.active().world, id).mmr;
            list.forEach((a, i) => {
                if (i && a.rating > list[i - 1].rating) out.sorted = false;
                for (const b of list.slice(i + 1)) {
                    if (a.rating !== b.rating || mmr(a.id) === mmr(b.id)) continue;
                    out.pairs++;
                    if (mmr(a.id) > mmr(b.id)) out.better++;   // the one listed first is the better player
                    if (a.id < b.id) out.earlier++;            // or was made first: ids went out from about the best down
                }
            });
            out.same = out.same && cr.load(1).ok && cr.freeAgents().map((p) => p.id).join() === order;
        }
        mainMenu.hide();
        return out;
    });
    assert.equal(r.sorted, true, 'most stars first');
    assert.equal(r.same, true, 'the order holds across a reload');
    assert.ok(r.pairs > 500, `${r.pairs} pairs with equal stars and unequal ratings`);
    for (const k of ['better', 'earlier']) assert.ok(r[k] / r.pairs > 0.4 && r[k] / r.pairs < 0.6, `${k}: ${r[k]} of ${r.pairs}`);
    assert.deepEqual(g.errors, []);
});

test('A title goes to whoever was on the winning club when it won', { timeout: 900000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, W = V30.world, out = {};
        const world = () => cr.active().world;
        const champions = (region) => W.winner(world().fixtures.find((f) => f.st === 'final' && f.r === region));
        const strong = (id) => cr.mutate((c) => {
            const t = W.teamOf(c.world, id);
            for (const pid of t.st.concat(t.bn)) if (pid !== 'az_you') W.playerOf(c.world, pid).mmr = 2600;
        }, 'test');
        const offer = (teamId) => ({ id: 'of_test', teamId, team: 'X', kind: 'transfer', role: 'starter', salary: 500, bonus: 0, seasons: 3, guarantee: 99, goal: 'title', fit: 1, pros: [], cons: [] });
        const join = (teamId) => { cr.mutate((c) => { c.offers = [offer(teamId)]; }, 'test'); return cr.accept('of_test').ok; };
        const playTo = (done, us, them) => {
            for (let i = 0; i < 30 && !done(); i++) {
                if (!cr.nextFixture()) cr.advance();
                else if (!cr.simulateFixture().ok) __play(us, them);
            }
        };
        const finalsPlayed = () => cr.summary().week > 12;
        const over = () => cr.summary().status === 'offseason';
        const books = () => ({ trophies: cr.trophies().map((t) => [t.kind, t.team]), titles: cr.milestones().filter((m) => m.k === 'title').length,
            goals: cr.milestones().filter((m) => m.k === 'goal').map((m) => m.t), rows: cr.seasons().map((x) => x.champion) });

        // Losing a regional final, then signing with the side that won it, before the season closes
        __signed({ seed: 1 });
        const own = cr.summary().team;
        strong(own.id);
        playTo(() => { const f = cr.nextFixture(); return !!f && f.stage === 'final'; }, 7, 1);
        __play(1, 7);
        const champ = champions(own.region), name = W.teamOf(world(), champ).name;
        const was = champ !== own.id && cr.summary().status === 'active', joined = join(champ);
        const inSeason = cr.summary().status === 'active';
        playTo(over, 7, 1);
        const cup = W.winner(world().fixtures.find((f) => f.st === 'if')) === champ;   // won with you there, if it was
        out.late = { setUp: [was, joined, inSeason, over()], books: books(), expect: cup ? [['intl', name]] : [] };

        // Winning it, then leaving before the books close
        __signed({ seed: 1 });
        const first = cr.summary().team;
        strong(first.id);
        playTo(finalsPlayed, 7, 1);
        const won = champions(first.region) === first.id, moved = join(cr.standings().find((x) => x.tid !== first.id).tid);
        playTo(over, 7, 1);
        out.moved = { setUp: won && moved, region: books().trophies.filter((t) => t[0] === 'region'), name: first.name };

        // Winning it, then ending the season with no club at all
        __signed({ seed: 1 });
        const club = cr.summary().team;
        strong(club.id);
        playTo(finalsPlayed, 7, 1);
        cr.mutate((c) => { c.status = 'deciding'; c.offers = [offer(club.id)]; }, 'test');
        cr.decline('of_test');
        const free = cr.summary().status;
        for (let i = 0; i < 10 && cr.summary().season === 1; i++) cr.advance();
        out.free = { status: free, region: books().trophies.filter((t) => t[0] === 'region'), name: club.name };
        mainMenu.hide();
        return out;
    });
    assert.deepEqual(r.late.setUp, [true, true, true, true], 'signed after the final and before the season closed');
    assert.deepEqual(r.late.books.trophies, r.late.expect, 'no regional title for a final played before you joined');
    assert.equal(r.late.books.titles, 0);
    assert.deepEqual(r.late.books.goals, [], 'a title goal the club had already won is neither met nor missed');
    assert.deepEqual(r.late.books.rows, [false]);
    assert.equal(r.moved.setUp, true);
    assert.deepEqual(r.moved.region, [['region', r.moved.name]]);
    assert.equal(r.free.status, 'unsigned');
    assert.deepEqual(r.free.region, [['region', r.free.name]]);
    assert.deepEqual(g.errors, []);
});

test('The Hall of Fame takes a great career, not every career', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, out = {};
        const root = () => V30.viewContainer('hq');
        // [matches of your own, MVP awards]: signed up and retired at once, then either side of the bar
        out.entered = [[0, 0], [29, 13], [30, 5], [30, 6], [14, 14]].map(([m, mvps]) => {
            localStorage.clear();
            cr.create({ slot: 1, overwrite: true, name: 'Nobody', path: 'player', region: 'north', seed: 3 });
            cr.mutate((c) => { const me = c.world.players.find((p) => p.id === 'az_you'); me.c[0] = m; me.c[7] = mvps; }, 'test');
            cr.retire();
            V30.hq.open('home');
            const card = /Hall of Fame/.test(root().querySelector('.hq-next').textContent);
            V30.hq.open('record');
            return [cr.hallOfFame().filter((h) => h.human).length, card, /Nobody/.test(root().textContent.split('HALL OF FAME')[1])];
        });
        mainMenu.hide();
        return out;
    });
    const no = [0, false, false], yes = [1, true, true];
    assert.deepEqual(r.entered, [no, no, no, yes, yes]);
    assert.deepEqual(g.errors, []);
});

test('A club loses a fifth of its matches together with each newcomer to its five, from when that five plays', { timeout: 600000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, W = V30.world, out = {};
        // The circuit's own moves
        const world = W.create({ seed: 5, difficulty: 'rookie' });
        const team = world.teams[0];
        const fits = () => team.chem === W.chemistry(world, team, W.index(world));
        team.tg = 60;
        team.chem = W.chemistry(world, team, W.index(world));
        const first = team.st[0], whole = team.chem;
        const fa = W.freeAgents(world)[0];
        W.replaceStarter(world, team, first, fa);
        out.one = [W.together(team), fits()];
        // Nothing is lost until that five plays: put the man back and it has all it had
        W.replaceStarter(world, team, fa.id, W.playerOf(world, first));
        out.back = [W.together(team), team.chem === whole, 'lp' in team];
        W.replaceStarter(world, team, first, fa);
        W.recordFixture(world, world.fixtures.find((f) => f.w === 1 && (f.a === team.id || f.b === team.id)), 7, 1);
        out.played = [W.together(team), team.tg, 'lp' in team, fits()];
        for (const id of team.st.slice(0, 2)) {   // two leave the circuit, as retirements do
            W.removeFromTeams(world, id);
            world.players.splice(world.players.findIndex((p) => p.id === id), 1);
        }
        W.fillRosters(world);
        out.two = [W.together(team), team.st.length, fits()];
        // A season on: whoever changed players at the offseason has less than a season's matches more than they had
        for (let i = 0; i < 20 && world.phase !== 'offseason'; i++) { W.playWeek(world); W.endWeek(world); }
        const was = world.teams.map((t) => [W.together(t), t.st.slice()]);
        W.offseason(world);
        const moved = world.teams.map((t, i) => ({ tg: W.together(t), was: was[i][0], fresh: t.st.filter((id) => !was[i][1].includes(id)).length }));
        out.season = [moved.some((t) => t.fresh), moved.filter((t) => t.fresh).every((t) => t.tg <= Math.round(t.was * 0.8)),
            moved.some((t) => !t.fresh && t.tg === t.was), moved.every((t) => t.tg <= t.was)];
        // and the next week's matches fix what each new five is left with
        W.playWeek(world);
        out.kept = world.teams.every((t, i) => t.tg === moved[i].tg + 1 && !('lp' in t));

        // A manager's own moves
        __org();
        const mine = () => W.teamOf(cr.active().world, 'az_t_org');
        cr.mutate((c) => { c.money = 1000000; const t = W.teamOf(c.world, 'az_t_org'); t.tg = 50; t.chem = W.chemistry(c.world, t, W.index(c.world)); }, 'test');
        const tg = () => W.together(mine());
        const five = () => cr.rosterFor().filter((p) => p.starter).map((p) => p.id);
        const sub = cr.rosterFor().find((p) => !p.starter).id;
        cr.setLineup(five().reverse());
        out.order = tg();
        const start = five(), chem = mine().chem, swapped = [sub].concat(start.slice(1));
        const swaps = [0, 1, 2].map(() => {
            cr.setLineup(swapped);
            const there = tg();
            cr.setLineup(start);
            return [there, tg(), mine().chem === chem];
        });
        out.swaps = swaps;
        // The change is kept by the save while it waits, and a save without the field is still a career
        cr.setLineup(swapped);
        out.saved = [cr.load(1).ok, tg(), cr.validate(cr.active()).length];
        const old = JSON.parse(JSON.stringify(cr.active()));
        for (const t of old.world.teams) delete t.lp;
        out.old = cr.validate(old).length;
        // A match with the changed five settles the charge
        out.match = [cr.simulateFixture().ok, tg(), mine().tg, 'lp' in mine()];
        cr.sign(cr.freeAgents()[0].id);
        out.signed = tg();
        cr.release(five()[0]);
        out.released = tg();
        return out;
    });
    assert.deepEqual(r.one, [48, true]);
    assert.deepEqual(r.back, [60, true, false], 'a change undone before a match costs nothing');
    assert.deepEqual(r.played, [49, 49, false, true]);
    assert.deepEqual(r.two, [29, 5, true]);
    assert.deepEqual(r.season, [true, true, true, true], 'every five with a newcomer lost experience, and one left alone kept it');
    assert.equal(r.kept, true);
    assert.equal(r.order, 50);
    assert.deepEqual(r.swaps, [[40, 50, true], [40, 50, true], [40, 50, true]], 'swap and swap back, as often as you like');
    assert.deepEqual(r.saved, [true, 40, 0]);
    assert.equal(r.old, 0);
    assert.deepEqual(r.match, [true, 41, 41, false]);
    assert.deepEqual([r.signed, r.released], [41, 33], 'the bench costs nothing; replacing a starter who played does');
    assert.deepEqual(g.errors, []);
});

test('A call earns its credit only when it lands', { timeout: 900000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, out = {};
        // One order in one round, that round and the match won or lost as given
        const play = (won) => {
            __signed({ seed: 21 });
            cr.playFixture();
            V25.ai.dev.command('regroup');
            V30.emit('roundEnd', { mode: matchMode, won, reason: 'test', now: performance.now() });
            matchMode.round = 8; matchMode.us = won ? 7 : 1; matchMode.them = won ? 1 : 7;
            matchMode.finish(performance.now());
            const res = cr.lastResult();
            tacticalDirector.setGameMode('wave');
            return { calls: res.calls, landed: res.callWins, leadership: res.parts.leadership, liked: res.relations.some((x) => x.why.includes('they liked the comms')) };
        };
        out.lost = play(false);
        out.won = play(true);
        // An order with no smoke to throw is no call
        __signed({ seed: 21 });
        cr.playFixture();
        const S = V25.ai.v30.state();
        let told = 0;
        const count = () => { told++; };
        V30.on('v25.command', count);
        for (const a of S.blue) if (a.kind === 'ally') { a.util.smoke = 0; a.util.recon = 0; a.util.flash = 0; }
        V25.ai.dev.command('smoke');
        V25.ai.dev.command('recon');
        const refused = told;
        V25.ai.dev.command('regroup');
        out.told = [refused, told];
        tacticalDirector.setGameMode('wave');
        mainMenu.hide();
        return out;
    });
    assert.deepEqual(r.lost, { calls: 1, landed: 0, leadership: 0, liked: false });
    assert.deepEqual([r.won.calls, r.won.landed, r.won.leadership > 0], [1, 1, true]);
    assert.deepEqual(r.told, [0, 1]);
    assert.deepEqual(g.errors, []);
});

test('A strong record brings an offer from another region beside the home ones, and the career goes on there', { timeout: 900000 }, async () => {
    const g = await open();
    const r = await g.evaluate(() => {
        const cr = V30.career, out = {};
        const region = (id) => cr.team(id).region;
        const fromOthers = () => { const own = cr.summary().team; return cr.offers().filter((o) => o.teamId !== own.id); };
        const flags = (list) => list.map((o) => [region(o.teamId) !== cr.summary().team.region, o.pros.some((p) => /was noticed there/.test(p))]);
        const home = (list) => list.filter((o) => region(o.teamId) === cr.summary().team.region).map((o) => o.teamId);
        const rated = (c) => { c.totals.rm = 40; c.totals.rsum = 56; };
        const cup = (c) => { c.trophies.push({ s: 1, kind: 'intl', team: 'X' }); };
        // Ask for a transfer and play the week: the offers from other clubs, as [from abroad, says why]
        const ask = (record) => {
            __signed({ region: 'north', seed: 21 });
            if (record) cr.mutate(record, 'test');
            cr.requestTransfer();
            __play(4, 7);
            return fromOthers();
        };
        const none = ask(null);
        out.none = flags(none);
        const usual = home(none).join();
        const byRating = ask(rated);
        out.rated = flags(byRating);
        out.stillHome = [home(byRating).join() === usual];
        // The season's end: under contract one home side asks, with a contract run out both do
        const atEnd = (record, until) => {
            __signed({ region: 'north', seed: 21 }, { until });
            if (record) cr.mutate(record, 'test');
            for (let i = 0; i < 30 && cr.summary().status !== 'offseason'; i++) { if (cr.nextFixture()) __play(1, 7); else cr.advance(); }
            return [cr.summary().status, fromOthers().map((o) => region(o.teamId) !== cr.summary().team.region), cr.validate(cr.active()).length];
        };
        out.ends = [atEnd(null, 3), atEnd(cup, 3), atEnd(null, 1), atEnd(cup, 1)];
        const byCup = ask(cup);
        out.cup = flags(byCup);
        out.stillHome.push(home(byCup).join() === usual);
        return out;
    });
    assert.deepEqual(r.none, [[false, false], [false, false]]);
    assert.deepEqual(r.rated, [[false, false], [true, true], [false, false]]);
    assert.deepEqual(r.cup, [[false, false], [true, true], [false, false]]);
    assert.deepEqual(r.stillHome, [true, true], 'the home clubs that ask are the ones that asked without the record');
    assert.deepEqual(r.ends, [
        ['offseason', [false], 0], ['offseason', [false, true], 0],
        ['offseason', [false, false], 0], ['offseason', [false, true, false], 0]]);

    // Four cards, the most one window of offers holds, on small screens too
    for (const [width, height] of [[1280, 720], [800, 600]]) {
        await g.page.setViewportSize({ width, height });
        await g.frames(3);
        const fit = await g.evaluate(() => {
            mainMenu.show();
            V30.hq.open('contract');
            const cards = Array.from(V30.viewContainer('hq').querySelectorAll('.hq-offer')), side = document.querySelector('#main-menu .mm-side');
            const inside = (el) => { const b = el.getBoundingClientRect(); return !b.width || (b.left >= -1 && b.right <= innerWidth + 1); };
            return {
                cards: cards.length,
                sideways: side.scrollWidth - side.clientWidth,
                wide: cards.filter((c) => c.scrollWidth > c.clientWidth + 1 || ![c, ...c.querySelectorAll('*')].every(inside)).length,
                reached: cards.every((c) => {
                    const sign = c.querySelector('button.go');
                    sign.scrollIntoView({ block: 'center' });
                    const b = sign.getBoundingClientRect(), hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
                    return b.top >= 0 && b.bottom <= innerHeight && !!hit && sign.contains(hit);
                })
            };
        });
        assert.deepEqual(fit, { cards: 4, sideways: 0, wide: 0, reached: true }, `${width}x${height}`);
    }
    await g.page.setViewportSize({ width: 480, height: 270 });
    await g.evaluate(() => mainMenu.hide());

    const move = await g.evaluate(() => {
        const cr = V30.career, out = {};
        const region = (id) => cr.team(id).region;
        const from = cr.summary().team.region;
        const offer = cr.offers().find((o) => region(o.teamId) !== from);
        const to = region(offer.teamId);
        out.signed = cr.accept(offer.id).ok;
        V30.hq.open('home');
        const name = V30.world.REGIONS.find((x) => x.id === to).name;
        const header = V30.viewContainer('hq').querySelector('.hq-who').textContent;
        out.there = [cr.summary().team.region === to, header.endsWith(name), cr.news(1)[0].t.includes(`moves to ${name}`),
            cr.standings().some((x) => x.mine), cr.validate(cr.active()).length === 0];
        // The new club's fixtures are yours, and its region is where the home offers come from
        out.fx = !!cr.nextFixture() && cr.nextFixture().region === to;
        cr.requestTransfer();
        __play(4, 7);
        const own = cr.summary().team;
        out.next = cr.offers().filter((o) => o.teamId !== own.id).map((o) => region(o.teamId) === to);
        mainMenu.hide();
        return out;
    });
    assert.equal(move.signed, true);
    assert.deepEqual(move.there, [true, true, true, true, true]);
    assert.equal(move.fx, true);
    assert.deepEqual(move.next, [true, false, true], 'two from where you now play, one from abroad still');
    assert.deepEqual(g.errors, []);
});
