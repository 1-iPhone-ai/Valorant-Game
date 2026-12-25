// Review fixes for the Ascension career: states the public actions can reach that lost an audition, carried one season
// into the next, took money for nothing, or said on screen something the code did not do. One page serves every test;
// fixtures are finished through the match engine's own result path with the score given.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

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
        // One offseason offer, with a contract that runs on
        __signed({ region: 'sun', seed: 21 });
        for (let i = 0; i < 40 && cr.summary().status !== 'offseason'; i++) { if (cr.nextFixture()) __play(7, 3); else cr.advance(); }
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
