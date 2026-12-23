// Frame measurements: what each drawn frame cost, kept for a while, summarised and exported.
// Browser-free; the caller supplies the times. CPU times are this page's own work on the main
// thread; GPU time is the latest result the browser had finished, when it can measure at all.

export const CPU_SECTIONS = ['input', 'sim', 'draw'];
const COLUMNS = ['at', 'interval', 'input', 'sim', 'draw', 'gpu', 'ticks', 'droppedMs', 'drawCalls', 'triangles', 'uploadBytes', 'state'];

/** Nearest-rank percentile of an ascending list; null when empty. */
export function percentile(sorted, q) {
    if (!sorted.length) return null;
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

const mean = (values) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null);

function spread(values) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length ? { mean: mean(sorted), p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95), p99: percentile(sorted, 0.99), max: sorted[sorted.length - 1] } : null;
}

/** Frames per second of the slowest 1% of intervals (at least one), the "1% low". */
export function onePercentLow(intervals) {
    if (!intervals.length) return null;
    const slowest = [...intervals].sort((a, b) => b - a).slice(0, Math.max(1, Math.round(intervals.length / 100)));
    return 1000 / mean(slowest);
}

export function summarise(frames) {
    const intervals = frames.map((f) => f.interval).filter((v) => v > 0);
    const total = intervals.reduce((s, v) => s + v, 0);
    const gpu = frames.map((f) => f.gpu).filter((v) => v !== null && v !== undefined);
    return {
        frames: frames.length,
        seconds: total / 1000,
        fps: total > 0 ? (1000 * intervals.length) / total : null,
        low1: onePercentLow(intervals),
        interval: spread(intervals),
        cpu: Object.fromEntries(CPU_SECTIONS.map((k) => [k, spread(frames.map((f) => f[k] || 0))])),
        cpuTotal: spread(frames.map((f) => CPU_SECTIONS.reduce((s, k) => s + (f[k] || 0), 0))),
        gpu: gpu.length ? spread(gpu) : null,
        ticks: frames.reduce((s, f) => s + (f.ticks || 0), 0),
        droppedMs: frames.reduce((s, f) => s + (f.droppedMs || 0), 0),
    };
}

/** The last `capacity` frames. */
export class FrameLog {
    constructor(capacity = 3600) {
        this.capacity = capacity;
        this.clear();
    }

    clear() {
        this.items = [];
        this.next = 0;
    }

    add(frame) {
        if (this.items.length < this.capacity) this.items.push(frame);
        else this.items[this.next] = frame;
        this.next = (this.next + 1) % this.capacity;
    }

    /** Oldest first. */
    frames() {
        return this.items.length < this.capacity ? this.items.slice() : [...this.items.slice(this.next), ...this.items.slice(0, this.next)];
    }

    summary(last = this.capacity) {
        return summarise(this.frames().slice(-last));
    }

    toCSV() {
        const cell = (v) => (v === null || v === undefined ? '' : typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : String(v).replace(/[",\n]/g, ' '));
        return [COLUMNS.join(','), ...this.frames().map((f) => COLUMNS.map((c) => cell(f[c])).join(','))].join('\n') + '\n';
    }

    toJSON(about = {}) {
        return { about, summary: this.summary(), columns: COLUMNS, frames: this.frames().map((f) => COLUMNS.map((c) => (f[c] === undefined ? null : f[c]))) };
    }
}
