// Spreads agents' decisions over ticks, so a group never thinks all at once and the cost per tick
// stays bounded as their number grows. Deterministic: which agent thinks on which tick depends
// only on the order they were added and on what was asked. Browser-free.

export class Scheduler {
    /** At most `budget` agents think on one tick. */
    constructor({ budget = 2 } = {}) {
        this.budget = budget;
        this.entries = [];
        this.tick = 0;
    }

    /** Adds an agent that thinks every `interval` ticks; returns its id. */
    add(interval = 8) {
        const id = this.entries.length;
        this.entries.push({ id, interval, next: this.tick + 1 + (id % interval) });
        return id;
    }

    /** How often an agent thinks from now on; a shorter interval takes effect at once. */
    setInterval(id, interval) {
        const e = this.entries[id];
        e.interval = interval;
        e.next = Math.min(e.next, this.tick + interval);
    }

    /** Makes an agent think on the next tick (a shot nearby, say). */
    wake(id) { this.entries[id].next = Math.min(this.entries[id].next, this.tick + 1); }

    /** Advances to `tick` and returns the ids that think on it, the longest waiting first. */
    due(tick) {
        this.tick = tick;
        const ready = this.entries.filter((e) => e.next <= tick).sort((a, b) => a.next - b.next || a.id - b.id).slice(0, this.budget);
        for (const e of ready) e.next = tick + e.interval;
        return ready.map((e) => e.id);
    }

    /** Numbers that must match for two runs to have scheduled alike. */
    state() { return this.entries.flatMap((e) => [e.next, e.interval]); }
}
