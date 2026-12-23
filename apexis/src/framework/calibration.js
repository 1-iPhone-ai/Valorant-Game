// Graphics profiles and calibration. Browser-free.
//
// Profiles change only what is drawn and how often: never the simulation, hit boxes or AI. A
// calibration measures real frames profile by profile, from a sensible start, and recommends the
// most demanding one that holds the target. It never applies anything by itself.

import { percentile, onePercentLow } from '../core/profiler.js';
import { BIT } from '../core/input.js';

export const PROFILES = Object.freeze([
    { id: 'battery', label: 'Battery Saver', video: { renderScale: 0.7, shadows: false, maxFps: 30 } },
    { id: 'compatibility', label: 'Compatibility', video: { renderScale: 0.7, shadows: false, maxFps: 0, backend: 'webgl2' } },
    { id: 'performance', label: 'Performance', video: { renderScale: 0.8, shadows: false, maxFps: 0 } },
    { id: 'competitive', label: 'Competitive', video: { renderScale: 1, shadows: false, maxFps: 0 } },
    { id: 'balanced', label: 'Balanced', video: { renderScale: 1, shadows: true, maxFps: 0 } },
    { id: 'quality', label: 'Quality', video: { renderScale: 1.3, shadows: true, maxFps: 0 } },
    { id: 'ultra', label: 'Ultra', video: { renderScale: 1.6, shadows: true, maxFps: 0 } },
]);

export const profileById = (id) => PROFILES.find((p) => p.id === id) || null;

/** The profile these video settings are exactly, else 'custom' (so a manual change shows). */
export function profileOf(video) {
    const same = (a, b) => (typeof b === 'number' ? Math.abs(a - b) < 1e-6 : a === b);
    const found = PROFILES.find((p) => Object.entries(p.video).every(([k, v]) => same(video[k], v)));
    return found ? found.id : 'custom';
}

/** Most demanding first; the battery and compatibility profiles are choices, not steps. */
export const LADDER = ['ultra', 'quality', 'balanced', 'competitive', 'performance'];
export const TARGETS = [30, 60, 120, 144, 240];
const HEADROOM = 0.85; // measured work must fit in this share of the frame budget
const LATE = 1.15;     // an interval this much over its budget counts as a missed frame

/**
 * Feed it every frame: add() says what to do next. It first watches the display with nothing
 * drawn (level null), then measures one profile at a time after a warm-up.
 */
/**
 * The command a calibration drives the game with: look around while walking, with bursts of fire
 * and aiming, so that the frames measured are like play. The same for every profile.
 */
export function tourCommand(sim, tick, endMs, hz) {
    const t = tick / hz;
    const yaw = sim.spawnYaw + Math.sin(t * 0.6) * 1.8 + t * 0.25;
    const pitch = -0.04 + Math.sin(t * 0.9) * 0.06;
    const firing = t % 2 < 0.5;
    const started = firing && (tick - 1) / hz % 2 >= 0.5;
    const empty = sim.weapon.ammo === 0 && !sim.weapon.reload;
    return {
        tick, endMs, yaw, pitch,
        moveX: Math.sin(t * 0.3) * 0.5, moveY: Math.sin(t * 0.45) > -0.4 ? 1 : 0,
        held: (firing ? BIT.fire : 0) | (t % 5 > 3.5 ? BIT.ads : 0),
        pressed: (started ? BIT.fire : 0) | (empty ? BIT.reload : 0),
        fire: started ? { yaw, pitch, ms: endMs } : null,
    };
}

export class Calibration {
    constructor({ targetFps, start = 'balanced', warmupMs = 1000, sampleMs = 3000, baselineMs = 500 }) {
        this.targetFps = targetFps;
        this.budget = 1000 / targetFps;
        this.warmupMs = warmupMs;
        this.sampleMs = sampleMs;
        this.baselineMs = baselineMs;
        this.start = LADDER.includes(start) ? start : 'balanced';
        this.results = new Map(); // profile id -> measurement
        this.refreshMs = null; // the display's own frame interval
        this.done = false;
        this.begin(null);
    }

    begin(level) {
        this.level = level;
        this.elapsed = 0;
        this.frames = [];
    }

    /** One drawn frame at the current level: {interval, cpu, gpu (ms or null)}. */
    add(frame) {
        if (this.done) return 'done';
        this.elapsed += frame.interval;
        if (this.level === null) {
            this.frames.push(frame);
            if (this.elapsed < this.baselineMs || this.frames.length < 5) return 'display';
            this.refreshMs = percentile(this.frames.map((f) => f.interval).sort((a, b) => a - b), 0.5);
            this.begin(this.start);
            return 'next';
        }
        if (this.elapsed <= this.warmupMs) return 'warming';
        this.frames.push(frame);
        if (this.elapsed < this.warmupMs + this.sampleMs || this.frames.length < 10) return 'sampling';
        this.results.set(this.level, this.measure(this.frames));
        const next = this.nextLevel();
        if (next) {
            this.begin(next);
            return 'next';
        }
        this.done = true;
        return 'done';
    }

    measure(frames) {
        const sorted = (key) => frames.map((f) => f[key]).filter((v) => v !== null && v !== undefined).sort((a, b) => a - b);
        const intervals = sorted('interval'), gpu = sorted('gpu'), cpu = sorted('cpu');
        this.refreshMs = Math.min(this.refreshMs, percentile(intervals, 0.1)); // if the display is faster than it looked
        const p95 = percentile(intervals, 0.95);
        const gpuP95 = gpu.length >= frames.length / 4 ? percentile(gpu, 0.95) : null;
        const cpuP95 = percentile(cpu, 0.95) || 0;
        return { frames: frames.length, p95, low1: onePercentLow(intervals), cpuP95, gpuP95, fits: this.fits({ p95, cpuP95, gpuP95 }) };
    }

    /** A screen slower than the target hides the headroom: then only measured GPU time can judge. */
    screenTooSlow() {
        return this.refreshMs > this.budget * LATE;
    }

    fits({ p95, cpuP95, gpuP95 }) {
        if (p95 > Math.max(this.budget, this.refreshMs) * LATE) return false;
        if (gpuP95 !== null) return Math.max(cpuP95, gpuP95) <= this.budget * HEADROOM;
        return this.screenTooSlow() ? false : cpuP95 <= this.budget * HEADROOM;
    }

    /** Up the ladder while it fits, down it while it does not; no level twice. */
    nextLevel() {
        const result = this.results.get(this.level);
        if (this.screenTooSlow() && result.gpuP95 === null) return null; // nothing to learn here
        const i = LADDER.indexOf(this.level);
        const next = result.fits ? i - 1 : i + 1;
        const level = LADDER[next];
        return level && !this.results.has(level) ? level : null;
    }

    /** 0 while watching the display, then which profile is being measured. */
    get step() { return this.level === null ? 0 : this.results.size + 1; }

    /** The recommendation and everything measured, once done. */
    report() {
        const fitting = LADDER.find((id) => this.results.has(id) && this.results.get(id).fits);
        const unjudged = this.screenTooSlow() && [...this.results.values()].every((r) => r.gpuP95 === null);
        return {
            targetFps: this.targetFps,
            recommended: unjudged ? null : fitting || LADDER[LADDER.length - 1],
            meets: !!fitting,
            unjudged,
            refreshHz: this.refreshMs ? 1000 / this.refreshMs : null,
            levels: LADDER.filter((id) => this.results.has(id)).map((id) => ({ id, ...this.results.get(id) })),
        };
    }
}
