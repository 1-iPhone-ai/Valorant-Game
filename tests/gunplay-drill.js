// Drill clock for the gunplay tests: the game's own frame loop, timers and clocks, stepped by hand at a chosen frame
// rate. performance.now, Date.now, setTimeout, setInterval and requestAnimationFrame become virtual, so a drill at
// 30, 60 or 144 Hz gives the same numbers on any machine, however slowly it renders.
//
//   await installDrill(page);                       // after boot()
//   await page.evaluate(() => __drill.run(500, 60)); // 500 virtual ms of 60 Hz frames
//
// What it models: a timer runs when it is due, between frames. With `busy` (0..0.95) each frame keeps the main thread
// for that share of its period, so timers due meanwhile run late, when the frame has finished (a loaded machine).
// What it does not model: input hardware latency, display latency, the browser's own timer clamping.
'use strict';

const PAGE = () => {
    const perf0 = performance.now.bind(performance), date0 = Date.now.bind(Date);
    const native = { setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window), clearInterval: window.clearInterval.bind(window) };
    let t = perf0();
    const dateOffset = date0() - t;
    const timers = new Map();
    let nextId = 1000000;
    let frames = [];
    let framesRun = 0, lastFrameAt = t;
    const add = (fn, ms, args, every) => {
        const id = nextId++;
        const wait = Math.max(0, Number(ms) || 0);
        timers.set(id, { due: t + wait, every: every ? Math.max(1, wait) : 0, fn, args });
        return id;
    };
    performance.now = () => t;
    Date.now = () => Math.floor(t + dateOffset);
    window.setTimeout = (fn, ms, ...args) => add(fn, ms, args, false);
    window.setInterval = (fn, ms, ...args) => add(fn, ms, args, true);
    window.clearTimeout = (id) => { if (!timers.delete(id)) native.clearTimeout(id); };
    window.clearInterval = (id) => { if (!timers.delete(id)) native.clearInterval(id); };
    window.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };

    // Runs every timer due by `until`, in due order. `late` is the earliest moment the thread is free to run one.
    const runTimers = (until, late) => {
        for (let guard = 0; guard < 100000; guard++) {
            let id = null, best = null;
            for (const [k, v] of timers) if (v.due <= until && (!best || v.due < best.due || (v.due === best.due && k < id))) { id = k; best = v; }
            if (!best) break;
            t = Math.max(t, best.due, late || 0);
            if (best.every) {
                best.due += best.every;
                if (best.due <= t) best.due = t + best.every;   // a late interval does not catch up with a burst
            } else timers.delete(id);
            if (typeof best.fn === 'function') best.fn(...best.args);
        }
    };

    window.__drill = {
        now: () => t,
        ready: () => frames.length > 0,
        frames: () => framesRun,
        // Runs `ms` of virtual time at `hz`. `each(t)` runs after every frame; returning true stops the run
        run: function (ms, hz, opts) {
            const o = opts || {}, period = 1000 / hz, end = t + ms;
            let next = Math.max(lastFrameAt + period, t);
            while (next <= end + 1e-6) {
                const freeAt = o.busy ? lastFrameAt + period * o.busy : 0;
                runTimers(next, freeAt);
                t = Math.max(t, next);
                lastFrameAt = t;
                const due = frames;
                frames = [];
                for (const cb of due) cb(t);
                framesRun++;
                next = lastFrameAt + period;
                if (o.each && o.each(t)) return t;
            }
            runTimers(end, o.busy ? lastFrameAt + period * o.busy : 0);
            t = Math.max(t, end);
            return t;
        },
        // Moves time on without a frame (input that arrives between two frames)
        advance: function (ms) {
            const end = t + ms;
            runTimers(end, 0);
            t = Math.max(t, end);
            return t;
        }
    };
};

async function installDrill(page, { stubRender = true } = {}) {
    await page.evaluate(PAGE);
    // the loop's next request lands in the drill's queue once the frame already scheduled has run
    await page.waitForFunction(() => __drill.ready(), null, { polling: 20, timeout: 120000 });
    await page.evaluate((stub) => {
        // Rendering costs real seconds under SwiftShader and no measurement here reads a pixel
        if (stub) { renderer.render = () => {}; if (typeof postFX !== 'undefined') postFX.render = () => {}; }
    }, stubRender);
}

module.exports = { installDrill };
