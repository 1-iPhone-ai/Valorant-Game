'use strict';
// V3.0 lifecycle probe, shared by tests/ascension-lifecycle.test.js and tests/tools/ascension-perf.js. It is not a test.
//
// PROBE runs in the page before the game (an init script) and counts what outlives a mode if nobody releases it:
// pending timers and animation frames, listeners on window/document/body, V3.0 subscriptions, MutationObservers and
// sounds that were started and never ended. SNAPSHOT reads those counts with the renderer's and the DOM's. Chrome's
// own counters (DOM nodes and event listeners, detached ones too, and the heap after a forced collection) come from
// the DevTools protocol in metrics().

const PROBE = () => {
    const P = window.__probe = { timers: new Map(), rafs: new Set(), v30: {}, listeners: new Map(), observers: new Set(), sounds: new Set() };
    // A page-side Math.random that can be restarted, so the same transition picks the same agents, rigs and maps
    let s = 1;
    window.__seed = (n) => { s = (n >>> 0) || 1; };
    window.__seed(20240);
    Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };

    const where = () => (new Error().stack || '').split('\n').slice(3, 5).map((l) => l.replace(/.*\.html:/, 'L').replace(/:\d+\)?$/, '').trim()).join(' < ');
    const rST = window.setTimeout.bind(window), rSI = window.setInterval.bind(window), rCT = window.clearTimeout.bind(window), rCI = window.clearInterval.bind(window);
    window.setTimeout = function (fn, ms, ...a) {
        let id = 0;
        id = rST(function () { P.timers.delete(id); if (typeof fn === 'function') fn.apply(window, a); }, ms);
        P.timers.set(id, { every: false, ms: +ms || 0, at: where() });
        return id;
    };
    window.setInterval = function (fn, ms, ...a) { const id = rSI(fn, ms, ...a); P.timers.set(id, { every: true, ms: +ms || 0, at: where() }); return id; };
    window.clearTimeout = function (id) { P.timers.delete(id); return rCT(id); };
    window.clearInterval = function (id) { P.timers.delete(id); return rCI(id); };
    const rRAF = window.requestAnimationFrame.bind(window), rCAF = window.cancelAnimationFrame.bind(window);
    window.requestAnimationFrame = function (cb) {
        if (cb && cb.name === 'animate') return rRAF(cb);   // the game loop itself
        let id = 0;
        id = rRAF((t) => { P.rafs.delete(id); cb(t); });
        P.rafs.add(id);
        return id;
    };
    window.cancelAnimationFrame = function (id) { P.rafs.delete(id); return rCAF(id); };

    const add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener;
    const named = (t) => (t === window ? 'window' : t === document ? 'document' : t === document.body ? 'body' : null);
    const key = (t, type, o) => named(t) + ':' + type + ':' + !!(o === true || (o && o.capture));
    EventTarget.prototype.addEventListener = function (type, fn, o) {
        if (fn && named(this) && !(o && o.once)) {
            const k = key(this, type, o);
            let m = P.listeners.get(k);
            if (!m) P.listeners.set(k, m = new Set());
            m.add(fn);
        }
        return add.call(this, type, fn, o);
    };
    EventTarget.prototype.removeEventListener = function (type, fn, o) {
        if (fn && named(this)) { const m = P.listeners.get(key(this, type, o)); if (m) m.delete(fn); }
        return rem.call(this, type, fn, o);
    };

    const MO = window.MutationObserver;
    window.MutationObserver = class extends MO {
        observe(t, o) { P.observers.add(this); return super.observe(t, o); }
        disconnect() { P.observers.delete(this); return super.disconnect(); }
    };

    if (window.AudioScheduledSourceNode) {
        const start = AudioScheduledSourceNode.prototype.start;
        AudioScheduledSourceNode.prototype.start = function (...a) {
            P.sounds.add(this);
            add.call(this, 'ended', () => P.sounds.delete(this), { once: true });
            return start.apply(this, a);
        };
    }

    // `var V30 = {}` then `V30.on = ...`: count the subscriptions by event name
    let V = null;
    Object.defineProperty(window, 'V30', {
        configurable: true,
        get() { return V; },
        set(v) {
            V = v;
            let on = null;
            Object.defineProperty(v, 'on', {
                configurable: true, enumerable: true,
                get() { return on; },
                set(real) {
                    on = (name, fn) => {
                        P.v30[name] = (P.v30[name] || 0) + 1;
                        const off = real(name, fn);
                        let done = false;
                        return () => { if (!done) { done = true; P.v30[name]--; } off(); };
                    };
                }
            });
        }
    });
};

// In the page: what there is now. Nothing here walks the game's state except the renderer and the scene graph.
const SNAPSHOT = () => {
    const P = window.__probe;
    let objects = 0;
    const count = (root) => root.traverse(() => { objects++; });
    count(scene); count(viewmodelScene);
    const listeners = {};
    for (const [k, s] of P.listeners) if (s.size) listeners[k] = s.size;
    const sounds = Array.from(P.sounds);
    return {
        geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, programs: renderer.info.programs.length,
        objects, elements: document.getElementsByTagName('*').length,
        timers: P.timers.size, intervals: Array.from(P.timers.values()).filter((t) => t.every).length,
        timerList: Array.from(P.timers.values()).map((t) => (t.every ? 'every ' : 'after ') + t.ms + 'ms ' + t.at),
        rafs: P.rafs.size, observers: P.observers.size,
        loops: sounds.filter((n) => n.loop === true).length,
        v30: Object.assign({}, P.v30), listeners
    };
};

// Heap after two forced collections, Chrome's DOM counters and the page's own counts
async function metrics(g, cdp) {
    await g.frames(3);
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    const dom = await cdp.send('Memory.getDOMCounters');
    const page = await g.evaluate(SNAPSHOT);
    return Object.assign({ heapMB: +(heap.usedSize / 1048576).toFixed(2), nodes: dom.nodes, jsListeners: dom.jsEventListeners, documents: dom.documents }, page);
}

// ---- Mode transitions, each entering a mode and leaving it for Wave -------------------------------------------------
const RETAKE = {
    id: 'probe.retake', label: 'B retake', map: 'bind', side: 'defend', objective: 'retake',
    team: [{ agentId: 'omen', weapon: 'phantom', armor: 25, hp: 80 }, { agentId: 'jett' }, { agentId: 'sova', weapon: 'sheriff' }],
    enemies: [{ weapon: 'vandal' }, { weapon: 'spectre', hp: 60 }, { weapon: 'operator' }],
    spike: { state: 'planted', site: 'B', secondsLeft: 40 }, timeLimit: 45, seed: 11, note: 'reconstructed'
};

// g is a harness page. Each transition returns null, or a string saying why it could not run.
function transitions(g, opts) {
    const { evaluate, frames } = g;
    const gameplay = (opts && opts.gameplayMs) || 3000;
    const live = async () => {
        for (let i = 0; i < 6; i++) {
            if (await evaluate(() => matchMode.phase === 'live')) return true;
            await evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
            await frames(2);
        }
        return evaluate(() => matchMode.phase === 'live');
    };
    const fast = (ms) => evaluate((ms) => V25.ai.dev.fast(ms), ms);
    const toWave = async () => { await evaluate(() => tacticalDirector.setGameMode('wave')); await frames(2); };
    const reseed = (n) => evaluate((n) => { window.__seed(n); if (V25.ai) V25.ai.dev.setSeed(n); }, n);
    // A round is decided, so a match counts as played (and the debrief keeps it)
    const decide = async (won) => {
        await evaluate((won) => { if (matchMode.phase === 'live') matchMode.endRound(won, won ? 'ALL ATTACKERS ELIMINATED' : 'YOUR TEAM WAS ELIMINATED', performance.now()); }, won);
        await fast(1500);
        await evaluate(() => replayDirector.stop());
        await frames(2);
    };
    return {
        menu: async () => {
            await evaluate(() => mainMenu.show('main'));
            await frames(2);
            for (const v of ['hq', 'broadcast', 'training', 'modes', 'cosmetics']) {
                await evaluate((v) => V30.openView && V30.openView(v), v);
                await frames(1);
            }
            await evaluate(() => { mainMenu.setView('main'); settingsManager.toggleSettings(true); });
            await frames(2);
            await evaluate(() => { settingsManager.toggleSettings(false); mainMenu.hide(); });
            await frames(1);
            return null;
        },
        wave: async () => { await reseed(1); await toWave(); await frames(6); return null; },
        deathmatch: async () => {
            await reseed(2);
            await evaluate(() => tacticalDirector.setGameMode('deathmatch'));
            await frames(10);
            await toWave();
            return null;
        },
        match: async () => {
            await reseed(3);
            await evaluate(() => tacticalDirector.setGameMode('match'));
            await frames(2);
            if (!await live()) return 'match never went live';
            await fast(gameplay);
            await decide(false);
            await toWave();
            return null;
        },
        // After a match or career fixture with a decided round
        debrief: async () => {
            const r = await evaluate(() => V30.debrief.open({ which: 'last' }));
            if (!r.ok) return 'debrief: ' + r.reason;
            await frames(3);
            await evaluate(() => { V30.debrief.setCamera('top'); V30.debrief.setHeat('us'); V30.debrief.seek(2); V30.debrief.play(true); });
            await frames(5);
            await evaluate(() => V30.debrief.close());
            await frames(2);
            return null;
        },
        scenario: async () => {
            await reseed(4);
            const r = await evaluate((d) => V30.scenario.start(d, { leave: true }), RETAKE);
            if (!r.ok) return 'scenario: ' + r.reason;
            await frames(3);
            await live();
            await fast(Math.min(2000, gameplay));
            await frames(3);
            await evaluate(() => V30.scenario.exit());
            await frames(2);
            return null;
        },
        // Left before a round is decided, so the career does not move and the next time is the same fixture
        career: async () => {
            await reseed(5);
            await toWave();
            const r = await evaluate(() => V30.career.playFixture());
            if (!r.ok) return 'career: ' + r.reason;
            await frames(3);
            await live();
            await fast(Math.min(1500, gameplay));
            await frames(3);
            await toWave();
            return null;
        },
        training: async () => {
            await reseed(6);
            const drills = await evaluate(() => V30.training.drills().map((d) => [d.id, d.kind]));
            const picks = [drills.find((d) => d[1] !== 'aim'), drills.find((d) => d[1] === 'aim')].filter(Boolean);
            for (const d of picks) {
                const r = await evaluate((id) => V30.training.start(id, { leave: true, seed: 5 }), d[0]);
                if (!r.ok) return 'training ' + d[0] + ': ' + r.reason;
                await frames(5);
                await evaluate(() => { if (V30.scenario.active()) V30.scenario.exit(); else tacticalDirector.setGameMode('wave'); });
                await frames(2);
            }
            await toWave();
            return null;
        },
        broadcast: async () => {
            await reseed(7);
            const ok = await evaluate(() => V30.broadcast.watch({ series: 1, length: 'short', map: 'ascent' }));
            if (!ok) return 'broadcast refused';
            await frames(3);
            await live();
            await fast(gameplay);
            await frames(4);
            await decide(true);
            await toWave();
            return null;
        }
    };
}

module.exports = { PROBE, SNAPSHOT, metrics, transitions, RETAKE };
