// Named jobs, run in background workers started from the page's own script, so they run the very
// same code as the page. Where that is not possible (turned off, no Worker, refused by the
// browser, crashed or silent) the same handlers run on this thread instead, after a turn of the
// event loop so that the screen can say what is happening.
//
// A handler takes the payload and returns {result, transfer}; `transfer` lists buffers to hand
// back without copying. Payloads are copied, not handed over, so a job can still run here if its
// worker fails.

export const WORKER_TIMEOUT_MS = 30000;

/** The worker side: answers each {id, name, payload} message. */
export function serveJobs(scope, handlers) {
    scope.addEventListener('message', (event) => {
        const { id, name, payload } = event.data || {};
        try {
            const out = handlers[name](payload);
            scope.postMessage({ id, ok: true, result: out.result }, out.transfer || []);
        } catch (error) {
            scope.postMessage({ id, ok: false, error: String((error && error.message) || error) });
        }
    });
}

export class Jobs {
    /** `source` is the script to start workers from, or null to run everything here. */
    constructor({ win, source = null, handlers, size, timeoutMs = WORKER_TIMEOUT_MS }) {
        this.win = win;
        this.handlers = handlers;
        this.timeoutMs = timeoutMs;
        const cores = (win.navigator && win.navigator.hardwareConcurrency) || 2;
        this.size = size || Math.max(1, Math.min(4, cores - 1));
        this.slots = []; // {worker, job}
        this.queue = [];
        this.nextId = 1;
        this.url = null;
        this.unavailable = !source ? 'turned off' : !win.Worker ? 'this browser has no workers' : '';
        if (!this.unavailable) {
            try {
                this.url = win.URL.createObjectURL(new win.Blob([source], { type: 'text/javascript' }));
            } catch (error) {
                this.unavailable = error.message;
            }
        }
    }

    /** Resolves to {result, where: 'worker' | 'main'}. */
    run(name, payload) {
        return new Promise((resolve, reject) => {
            const job = { name, payload, resolve, reject };
            if (this.unavailable) this.runHere(job);
            else {
                this.queue.push(job);
                this.dispatch();
            }
        });
    }

    dispatch() {
        while (this.queue.length) {
            let slot = this.slots.find((s) => !s.job);
            if (!slot) {
                if (this.slots.length >= this.size) return;
                slot = this.spawn();
                if (!slot) return; // giveUp() has taken the queue
            }
            const job = this.queue.shift();
            slot.job = job;
            job.id = this.nextId++;
            job.timer = this.win.setTimeout(() => this.giveUp('a worker did not answer'), this.timeoutMs);
            try {
                slot.worker.postMessage({ id: job.id, name: job.name, payload: job.payload });
            } catch (error) {
                this.giveUp(error.message);
                return;
            }
        }
    }

    spawn() {
        let worker;
        try {
            worker = new this.win.Worker(this.url);
        } catch (error) {
            this.giveUp(error.message);
            return null;
        }
        const slot = { worker, job: null };
        worker.onmessage = (event) => this.settle(slot, event.data);
        worker.onerror = (event) => {
            if (event && event.preventDefault) event.preventDefault();
            this.giveUp((event && event.message) || 'a worker failed');
        };
        this.slots.push(slot);
        return slot;
    }

    settle(slot, reply) {
        const job = slot.job;
        if (!job || !reply || reply.id !== job.id) return;
        this.win.clearTimeout(job.timer);
        slot.job = null;
        if (reply.ok) job.resolve({ result: reply.result, where: 'worker' });
        else this.runHere(job); // here it either works or fails with the real error
        this.dispatch();
    }

    /** Workers cannot be relied on: stop them and do their jobs, and all later ones, here. */
    giveUp(reason) {
        if (this.unavailable) return;
        this.unavailable = reason || 'workers failed';
        const jobs = [...this.slots.map((s) => s.job).filter(Boolean), ...this.queue];
        this.stop();
        for (const job of jobs) this.runHere(job);
    }

    runHere(job) {
        this.win.setTimeout(() => {
            try {
                job.resolve({ result: this.handlers[job.name](job.payload).result, where: 'main' });
            } catch (error) {
                job.reject(error);
            }
        }, 0);
    }

    stop() {
        for (const slot of this.slots) {
            if (slot.job) this.win.clearTimeout(slot.job.timer);
            slot.worker.terminate();
        }
        this.slots = [];
        this.queue = [];
    }

    /** Ends idle workers; they are started again when needed. */
    release() {
        for (const slot of this.slots.filter((s) => !s.job)) slot.worker.terminate();
        this.slots = this.slots.filter((s) => s.job);
    }
}
