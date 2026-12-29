// V3.0 Ascension: what the radio has a bot say, against what that bot then does. Each case is set up and read inside
// one page call, so no frame comes between and a slow machine changes nothing. Kits, places, orders and health are set
// directly (a real match would take rounds to bring them about); no bot decides anything on its own.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

after(closeBrowser);

// A squad match in its buy phase, with window.__t to set cases up and read the radio
async function open() {
    const ctx = await boot({ viewport: { width: 640, height: 360 }, quality: 'low' });
    ctx.page.setDefaultTimeout(180000);
    const { page, evaluate, frames } = ctx;
    // Held from inside the call that starts the round: the first frames of a match can outlast its 15 s buy phase
    await evaluate(() => { document.getElementById('mode-match-btn').click(); matchMode.phaseEndsAt = performance.now() + 240000; });
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy' && V25.ai.v30.state().active, null, { timeout: 120000 });
    await frames(2);
    await evaluate(() => {
        matchMode.endRound = () => {};
        V25.ai.dev.budget(1e9);   // no think a case asks for is put off on a slow machine
        const h = V25.ai.v30, S = h.state();
        const clean = (a) => a.name.replace(/ \[AI\]$/, '');
        const mates = () => S.blue.filter((a) => a.kind === 'ally');
        const t = window.__t = {
            h, S, clean, mates, calls: 0,
            still: () => { for (const a of S.actors) { a.nextThink = 1e15; a.target = null; a.blindUntil = 0; a.reloadingUntil = 0; } },
            say: (a, kind, data) => [clean(a), V30.comms.phrase(a, kind, data)],
            // What Squad AI puts on your team's radio from here on, as [who, line in their voice]
            radio: () => {
                const old = new Set(S.events);
                return () => S.events.filter((e) => e.team === 'blue' && !old.has(e)).map((e) => [clean(S.byId[e.from]), e.text]);
            },
            // ...and what reaches the captions from here on, teammates only
            heard: () => {
                const n = V30.comms.history(), last = n.length ? n[n.length - 1] : null;
                return (kind) => {
                    const now = V30.comms.history(), from = last ? now.map((l) => l.text + l.at).lastIndexOf(last.text + last.at) + 1 : 0;
                    return now.slice(from).filter((l) => l.name !== 'YOU' && (!kind || l.kind === kind)).map((l) => [l.name, l.text]);
                };
            },
            // A kit that is exactly what the case says: { c, q, e } = [kind, ms until ready]
            kit: (a, slots) => {
                for (const s of ['c', 'q', 'e']) {
                    const want = slots[s];
                    Object.assign(a.kit[s], { kind: want ? want[0] : 'molly', name: want ? want[0].toUpperCase() : 'NOTHING', charges: want ? 1 : 0, maxCharges: 1,
                        readyAt: want && want[1] ? performance.now() + want[1] : 0, cooldownMs: 30000, signature: false, cost: 0 });
                }
                a.suppressedUntil = 0;
                h.syncUtil(a);
            },
            // A death through the real damage path, with nothing that would save them
            fall: (a, by) => {
                Object.assign(a, { hp: 1, armor: 0, overheal: 0, ultPoints: 0, selfReviveCount: 0, rewindPos: null, intangibleUntil: 0, shieldHitBlock: 0 });
                if (a.kind === 'enemy') { a.ref.health = 1; a.ref.armor = 0; }
                a.mem.clear();
                V25.ai.dev.hit(by.id, a.id, 999, true);
            },
            allUp: () => { for (const a of mates()) if (!h.isAlive(a)) h.revive(a, h.posOf(a).x, h.posOf(a).z, 0); }
        };
        V30.on('v25.command', () => { t.calls++; });
    });
    const goLive = async () => {
        await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 30; });
        await page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 120000 });
        await frames(2);
        // The radio keeps its trade calls 6 s apart, counting from 0 on the page's clock
        await page.waitForFunction(() => performance.now() > 10000, null, { timeout: 60000 });
    };
    return Object.assign(ctx, { goLive });
}

test('radio: an [L] smoke or utility order is thrown as it is acknowledged, or declined with why', { timeout: 600000 }, async () => {
    const t = await open();
    const { evaluate, errors } = t;

    // In the buy phase nothing can be thrown, and the squad's radio does not run yet
    const buy = await evaluate(() => {
        const t = __t, m = t.mates(), P = t.h.aimPoint();
        t.still();
        m.forEach((a, i) => { t.kit(a, i ? {} : { e: ['smoke'] }); V25.ai.dev.place(a.id, P.x + i * 3, P.z); });
        const radio = t.radio(), heard = t.heard();
        V25.ai.dev.command('smoke');
        return { phase: matchMode.phase, radio: radio(), heard: heard(), want: [t.say(m[0], 'refuse', { why: 'wait for the barriers' })],
            charges: m[0].kit.e.charges, asked: V25.ai.dev.board('blue').requests.length, calls: t.calls };
    });
    assert.equal(buy.phase, 'buy');
    assert.deepEqual(buy.heard, buy.want, 'declined at once, with why');
    assert.deepEqual([buy.radio, buy.charges, buy.asked, buy.calls], [[], 1, 0, 0], 'nothing is promised for later');

    await t.goLive();
    const r = await evaluate(() => {
        const t = __t, m = t.mates();
        const order = (kind, setup) => {
            t.still();
            const B = t.S.team.blue, P = t.h.aimPoint(), calls = t.calls;
            B.claims.length = 0; B.requests.length = 0;
            m.forEach((a, i) => { t.kit(a, {}); V25.ai.dev.place(a.id, P.x + i * 3, P.z); });
            setup(P);
            const charges = () => m.flatMap((a) => ['c', 'q', 'e'].map((s) => a.kit[s].charges));
            const before = charges(), radio = t.radio();
            V25.ai.dev.command(kind);
            const after = charges();
            return { said: radio(), thrown: before.map((n, i) => (after[i] < n ? [t.clean(m[i / 3 | 0]), m[i / 3 | 0].kit['cqe'[i % 3]].kind] : null)).filter(Boolean), calls: t.calls - calls };
        };
        const cases = {};
        cases.recharging = [order('smoke', () => t.kit(m[0], { e: ['smoke', 60000] })), [t.say(m[0], 'refuse', { why: 'smoke not ready' })]];
        // A wall flash is a flash, and a wall you cannot walk through is no smoke
        cases.noSmoke = [order('smoke', () => { t.kit(m[0], { q: ['wall_flash'] }); t.kit(m[1], { c: ['ice_wall'] }); }), [t.say(m[0], 'nosmoke', {})]];
        cases.far = [order('smoke', (P) => { t.kit(m[0], { e: ['smoke'] }); V25.ai.dev.place(m[0].id, P.x + 50, P.z); }), [t.say(m[0], 'refuse', { why: 'out of range' })]];
        cases.covered = [order('smoke', (P) => { t.kit(m[0], { e: ['smoke'] }); t.S.team.blue.claims.push({ kind: 'smoke', x: P.x, z: P.z, until: performance.now() + 60000, by: 0 }); }),
            [t.say(m[0], 'refuse', { why: 'already covered' })]];
        // Counted as utility, but a camera and a trap to set up: nothing thrown to a spot on an order
        cases.notThese = [order('recon', () => { t.kit(m[0], { c: ['spycam'], q: ['arc_rose'] }); }),
            [t.say(m[0], 'refuse', { why: 'not with what we carry' })]];
        // The nearest holder's is recharging: the next one throws, at once, and is the one who says so
        const smoke = order('smoke', () => { t.kit(m[0], { e: ['smoke', 60000] }); t.kit(m[1], { e: ['smoke'] }); });
        const recon = order('recon', () => { t.kit(m[0], { c: ['spycam'] }); t.kit(m[2], { e: ['recon_bolt'] }); });
        // A thrown blind or a hunter answers it too, as they do the playbook's order
        const blind = order('recon', () => t.kit(m[1], { q: ['paranoia_wave'] }));
        const hunter = order('recon', () => t.kit(m[2], { c: ['prowler'] }));
        t.S.noUtil = true;
        cases.noUtil = [order('smoke', () => t.kit(m[0], { e: ['smoke'] })), [t.say(m[0], 'refuse', { why: 'no abilities in these rules' })]];
        t.S.noUtil = false;
        return { cases, smoke, recon, blind, hunter, blindLine: t.say(m[1], 'recon', {}), smokeLine: t.say(m[1], 'smoke', {}), reconLine: t.say(m[2], 'recon', {}), who: [t.clean(m[1]), t.clean(m[2])] };
    });
    for (const [name, [got, said]] of Object.entries(r.cases)) {
        assert.deepEqual(got.said, said, `${name}: declined, with why`);
        assert.deepEqual([got.thrown, got.calls], [[], 0], `${name}: nothing is thrown and no call is counted`);
    }
    for (const [name, got, line, who, kind] of [['smoke', r.smoke, r.smokeLine, r.who[0], 'smoke'], ['recon', r.recon, r.reconLine, r.who[1], 'recon_bolt'],
        ['blind', r.blind, r.blindLine, r.who[0], 'paranoia_wave'], ['hunter', r.hunter, r.reconLine, r.who[1], 'prowler']]) {
        assert.deepEqual(got.thrown, [[who, kind]], `${name}: thrown as the order is given`);
        assert.ok(got.said.some((s) => s[0] === line[0] && s[1] === line[1]), `${name}: the thrower says so: ${JSON.stringify(got.said)}`);
        assert.equal(got.calls, 1, `${name}: counted`);
    }

    // With the round decided there are no barriers to wait for
    const after = await evaluate(() => {
        const t = __t, m = t.mates(), P = t.h.aimPoint();
        t.still();
        m.forEach((a, i) => { t.kit(a, i === 3 ? { e: ['smoke'] } : {}); V25.ai.dev.place(a.id, P.x + i * 3, P.z); });
        const heard = t.heard(), calls = t.calls;
        matchMode.phase = 'post';
        V25.ai.dev.command('smoke');
        matchMode.phase = 'live';
        return { heard: heard(), want: [t.say(m[3], 'refuse', { why: 'the round is over' })], charges: m[3].kit.e.charges, calls: t.calls - calls };
    });
    assert.deepEqual(after.heard, after.want);
    assert.deepEqual([after.charges, after.calls], [1, 0]);
    assert.deepEqual(errors, []);
});

test('radio: a squad move is announced, and an order taken, by a bot that acts on it', { timeout: 600000 }, async () => {
    const t = await open();
    const { evaluate, errors } = t;

    // A flank order goes to the teammate nearest you: that one answers
    const flank = await evaluate(() => {
        const t = __t, m = t.mates(), you = characterController.position;
        t.still();
        m.forEach((a, i) => V25.ai.dev.place(a.id, you.x + (i === 2 ? 1 : 15 + i * 3), you.z));
        const heard = t.heard();
        const ok = V30.playbook.order('flank').ok;
        return { ok, heard: heard('ack'), took: m.filter((a) => a.cmd && a.cmd.kind === 'flank').map(t.clean), want: [t.say(m[2], 'order', {})] };
    });

    await t.goLive();
    const r = await evaluate(() => {
        const t = __t, m = t.mates(), B = t.S.team.blue, out = {};
        const until = () => performance.now() + 600000;
        const order = (a) => { a.cmd = { kind: 'hold', id: 1, x: t.h.posOf(a).x, z: t.h.posOf(a).z, until: until() }; };
        const think = () => {
            const radio = t.radio();
            t.still();
            t.S.teamAt = 0;
            V25.ai.step(0.016, performance.now());
            return radio();
        };
        // The attack's go, past its deadline
        const go = (free) => {
            m.forEach((a, i) => { a.cmd = null; a.assign = i ? 'support' : 'entry'; if (!free.includes(i)) order(a); });
            B.phase = 'setup';
            Object.assign(B.plan, { switched: true, strat: 'default', deadline: -1, commitAt: 1e9 });
            const said = think();
            return { said, phase: B.phase, want: free.length ? [t.say(m[free[0]], 'execute', { site: B.plan.site })] : [] };
        };
        out.go = [go([2]), go([])];

        // A defence's rotation: two of the other team seen on A
        const side = matchMode.side, A = t.h.sitePos('A');
        matchMode.side = 'defend';
        const turn = (rotators, ordered) => {
            m.forEach((a, i) => { a.cmd = null; a.home = rotators.includes(i) ? 'B' : 'A'; a.assign = rotators.includes(i) ? 'rotator' : 'anchor'; a.rotateTo = null; if (ordered.includes(i)) order(a); });
            B.phase = 'hold'; B.rotate = null; B.contacts.clear();
            for (const id of [901, 902]) B.contacts.set(id, { x: A.x, z: A.z, t: performance.now(), until: until(), conf: 0.9, err: 1, obsClass: 'confirmed' });
            const said = think();
            const goes = rotators.find((i) => !ordered.includes(i));
            return { said, seen: B.rotate, want: goes === undefined ? [] : [t.say(m[goes], 'turn', { site: 'A' })] };
        };
        out.turn = { nobodyToSend: turn([], []), one: turn([1], []), firstHeld: turn([1, 2], [1]), allHeld: turn([1], [1]) };
        matchMode.side = side;
        for (const a of m) a.cmd = null;
        return out;
    });
    for (const [i, g] of r.go.entries()) {
        assert.equal(g.phase, 'execute', `go ${i}: the squad goes`);
        assert.deepEqual(g.said, g.want, `go ${i}: called by one who is not under your order, or by nobody`);
    }
    for (const [name, c] of Object.entries(r.turn)) {
        assert.equal(c.seen, 'A', `${name}: the plan sees them on A`);
        assert.deepEqual(c.said, c.want, `${name}: called by one who goes, or by nobody`);
    }

    // An automatic fall back leaves your orders standing: the one holding for you does not say it is falling back.
    // (The wait is for the radio's gap between two lines of one speaker, after the call's own acknowledgements.)
    const called = await evaluate(() => ({ ok: V30.playbook.call('default:A').ok, at: performance.now() }));
    assert.equal(called.ok, true);
    await t.page.waitForFunction((at) => performance.now() > at + 4000, called.at, { timeout: 120000 });
    const back = await evaluate(() => {
        const t = __t, jobs = V30.playbook.current().mates;
        const first = t.S.byId[jobs[0].actor], second = t.S.byId[jobs[1].actor];
        first.cmd = { kind: 'hold', id: 1, x: t.h.posOf(first).x, z: t.h.posOf(first).z, until: performance.now() + 600000 };
        const heard = t.heard();
        const ok = V30.playbook.fallback('lost two before the go').ok;
        const said = heard('ack'), want = [t.say(second, 'fallback', {})];
        V30.playbook.cancel('over');
        return { ok, said, want };
    });
    assert.equal(back.ok, true);
    assert.deepEqual(back.said, back.want);
    assert.equal(flank.ok, true);
    assert.deepEqual(flank.took, [flank.want[0][0]]);
    assert.deepEqual(flank.heard, flank.want, 'the teammate who takes the order answers it');
    assert.deepEqual(errors, []);
});

test('radio: "in place" is claimed only for the squad that is there', { timeout: 600000 }, async () => {
    const t = await open();
    const { evaluate, errors } = t;
    await t.goLive();

    const ready = await evaluate(() => {
        const t = __t, m = t.mates();
        t.still();
        const settle = (id, lose) => {
            t.allUp();
            const ok = V30.playbook.call(id).ok;
            const jobs = V30.playbook.current().mates;
            if (lose >= 0) t.fall(t.S.byId[jobs[lose].actor], t.S.red[0]);
            for (const j of jobs) if (t.h.isAlive(t.S.byId[j.actor])) V25.ai.dev.place(j.actor, j.stage.x, j.stage.z);
            const heard = t.heard();
            window.__at = Math.max(window.__at || 0, performance.now()) + 500;
            V30.emit('frame', { now: window.__at, delta: 0 });   // the call's own tick
            t.still();
            const lead = t.S.byId[jobs.find((j, i) => i !== lose && !j.optional).actor];
            return { ok, ready: V30.playbook.current().ready, said: heard('plan'), all: t.say(lead, 'ready', {}), some: t.say(lead, 'readyShort', { n: m.length - 1 }) };
        };
        // (one down first: said the other way round, a repeat of the whole squad's line would be dropped as a repeat)
        const short = settle('default:B', 1), whole = settle('default:A', -1);
        V30.playbook.cancel('over');
        return { whole, short };
    });
    assert.deepEqual([ready.short.ok, ready.short.ready], [true, true]);
    assert.deepEqual(ready.short.said, [ready.short.some], 'one is down: only how many are in place');
    assert.deepEqual([ready.whole.ok, ready.whole.ready], [true, true]);
    assert.deepEqual(ready.whole.said, [ready.whole.all], 'the whole squad is there: it says so');
    assert.deepEqual(errors, []);
});

test('radio: a fallen bot does not report its own death', { timeout: 600000 }, async () => {
    const t = await open();
    const { evaluate, errors } = t;
    await t.goLive();
    const deaths = await evaluate(() => {
        const t = __t, m = t.mates(), foe = t.S.red[0];
        t.allUp();
        t.still();
        const at = t.h.posOf(m[0]);
        m.forEach((a, i) => V25.ai.dev.place(a.id, at.x + i * 3, at.z));
        const dies = (victim) => {
            const heard = t.heard();
            t.fall(victim, foe);
            V25.ai.dev.deliver(1e15);
            return { victim: t.clean(victim), up: m.filter((a) => t.h.isAlive(a)).map(t.clean), said: heard('death').filter((l) => l[1].includes(t.clean(victim))) };
        };
        const out = m.map(dies);
        t.allUp();
        return out;
    });
    assert.equal(deaths.length, 4);
    for (const [i, d] of deaths.entries()) {
        if (i === 3) { assert.deepEqual(d.said, [], 'no teammate is left to say it'); continue; }
        assert.equal(d.said.length, 1, `${d.victim}: ${JSON.stringify(d.said)}`);
        assert.equal(d.said[0][0], d.up[0], `the nearest teammate still up says it, not ${d.victim}`);
    }
    assert.deepEqual(errors, []);
});

test('radio: a trade you can no longer make is not called, and an ultimate is named for what it did', { timeout: 600000 }, async () => {
    const t = await open();
    const { evaluate, errors } = t;
    await t.goLive();

    // The teammate sent to trade goes, but once you know the killer is down there is nothing to call
    const trade = await evaluate(() => {
        const t = __t, [fallen, goes, two, three] = t.mates(), foe = t.S.red[1], you = t.S.blue.find((a) => a.kind === 'player');
        t.allUp();
        t.still();
        const p = t.h.posOf(fallen);
        for (const [a, dx, dz, teamOrientation] of [[goes, 0, 9, 0.9], [two, 3, 0, 0.1], [three, -6, 0, 0.1]]) {
            V25.ai.dev.place(a.id, p.x + dx, p.z + dz);
            a.pers = Object.assign({}, a.pers, { teamOrientation });
            a.cmd = null; a.trade = null;
        }
        const heard = t.heard();
        t.fall(fallen, foe);
        t.fall(foe, goes);
        goes.trade.t -= 1500;   // past its reaction time
        goes.nextThink = 0;
        for (const a of t.S.red) if (a !== foe) a.alive = false;   // nobody in sight while it thinks
        V25.ai.step(0.016, performance.now());
        for (const a of t.S.red) if (a !== foe) a.alive = true;
        return { killer: t.h.isAlive(foe), task: goes.task, said: heard('trade'), you: t.h.isAlive(you) };
    });
    assert.deepEqual([trade.killer, trade.you, trade.task], [false, true, 'trade']);
    assert.deepEqual(trade.said, []);

    // ...and none when the one who did it was down before the teammate fell (a molly already thrown)
    const late = await evaluate(() => {
        const t = __t, [fallen, goes] = t.mates(), foe = t.S.red[2];
        t.allUp();
        t.still();
        const p = t.h.posOf(fallen);
        V25.ai.dev.place(goes.id, p.x, p.z + 9);
        goes.trade = null; goes.task = 'idle';
        const heard = t.heard();
        t.fall(foe, goes);
        foe.deadAt -= 5000;   // well before the teammate falls
        t.fall(fallen, foe);
        goes.trade.t -= 1500;   // past its reaction time
        goes.nextThink = 0;
        const was = t.S.red.map((a) => a.alive);
        for (const a of t.S.red) a.alive = false;
        V25.ai.step(0.016, performance.now());
        t.S.red.forEach((a, i) => { a.alive = was[i]; });
        return { killer: t.h.isAlive(foe), task: goes.task, said: heard('trade') };
    });
    assert.deepEqual([late.killer, late.task], [false, 'trade']);
    assert.deepEqual(late.said, []);

    const ults = await evaluate(() => {
        const t = __t, [a] = t.mates();
        t.allUp();
        t.still();
        const cast = (kind, name) => {
            Object.assign(a.kit.x, { kind, name, ultCost: 6, durationMs: 12000 });
            a.ultPoints = 6;
            const p = t.h.posOf(a), radio = t.radio();
            const ok = V25.ai.dev.castAbility(a.id, 'x', p.x, p.z);
            return { ok, said: radio() };
        };
        const res = cast('ult_resurrect', 'RESURRECTION'), saved = a.selfReviveCount, back = cast('ult_rewind', 'RUN IT BACK');
        return { res, saved, back, self: t.say(a, 'selfres', {}) };
    });
    assert.deepEqual([ults.res.ok, ults.saved], [true, 1], 'with nobody to raise, it is a self-revive');
    assert.deepEqual(ults.res.said, [ults.self]);
    assert.match(ults.self[1], /self-revive/i);
    assert.equal(ults.back.said.length, 1);
    assert.match(ults.back.said[0][1], /run it back/i);
    assert.doesNotMatch(ults.back.said[0][1], /going in|in I go|entering|here I go/i, 'casting it moves nobody forward');
    assert.deepEqual(errors, []);
});
