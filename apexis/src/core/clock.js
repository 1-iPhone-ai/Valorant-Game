// Fixed-step clock.
//
// Simulation ticks lie on a fixed grid: tick k ends at start + k * dt in wall-clock time,
// whatever the render schedule, unless time is dropped. Input events are assigned to ticks by
// their timestamps (see core/input.js), so the same event trace produces the same ticks at
// 30, 60, 144 or 240 frames per second.
//
// Stalls: at most `maxStepsPerFrame` ticks run per frame; older time is dropped and counted.
// Pause and hidden tabs: nothing accumulates, and resume() starts from "now", so no backlog
// is ever simulated afterwards.

/** Events this close to a tick's end belong to the next tick (absorbs timestamp jitter). */
export const TICK_TOLERANCE_MS = 0.25;

export class FixedClock {
    constructor({ hz = 60, maxStepsPerFrame = 4 } = {}) {
        this.hz = hz;
        this.dt = 1 / hz;
        this.dtMs = 1000 / hz;
        this.maxStepsPerFrame = maxStepsPerFrame;
        this.reset();
    }

    reset() {
        this.tick = 0;
        this.lastMs = null;
        this.accMs = 0;
        this.paused = false;
        this.droppedMs = 0;
        this.droppedFrames = 0;
    }

    /**
     * Advances to `nowMs` and returns the ticks to simulate as {tick, endMs}.
     * `endMs` is the wall-clock time the tick ends: input up to it belongs to that tick.
     */
    advance(nowMs) {
        if (this.lastMs === null) { this.lastMs = nowMs; return []; }
        const elapsed = Math.max(0, nowMs - this.lastMs);
        this.lastMs = nowMs;
        if (this.paused) return [];
        this.accMs += elapsed;
        const budget = this.dtMs * this.maxStepsPerFrame;
        if (this.accMs > budget + TICK_TOLERANCE_MS) {
            this.droppedMs += this.accMs - budget;
            this.droppedFrames++;
            this.accMs = budget;
        }
        const ticks = [];
        while (this.accMs >= this.dtMs - TICK_TOLERANCE_MS) {
            this.accMs -= this.dtMs;
            this.tick++;
            ticks.push({ tick: this.tick, endMs: nowMs - this.accMs });
        }
        return ticks;
    }

    /**
     * Timestamp for input that is polled rather than delivered as an event (a gamepad's state):
     * the start of the time the next advance(nowMs) will simulate, so its ticks all see it.
     */
    inputStamp(nowMs) {
        if (this.lastMs === null || this.paused) return nowMs;
        return Math.max(this.lastMs - this.accMs, nowMs - this.maxStepsPerFrame * this.dtMs);
    }

    /** Fraction of the way from the last tick to the next, for interpolation. */
    get alpha() { return Math.min(1, Math.max(0, this.accMs / this.dtMs)); }

    pause() { this.paused = true; }

    resume(nowMs) {
        this.paused = false;
        this.lastMs = nowMs;
        this.accMs = 0;
    }
}

/**
 * A frame rate limit: whether the display frame at `nowMs` should be drawn. Draws keep to a
 * steady schedule, so the average rate is the limit on any display; a late frame restarts it.
 */
export class FrameLimiter {
    constructor() { this.next = 0; }

    due(nowMs, maxFps) {
        if (!maxFps) return true;
        const step = 1000 / maxFps;
        if (nowMs + Math.min(2, step / 4) < this.next) return false; // 2 ms of timestamp jitter
        this.next = nowMs - this.next > step ? nowMs + step : this.next + step;
        return true;
    }
}
