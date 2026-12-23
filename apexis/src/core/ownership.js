// Resource ownership. A Scope owns resources (anything with destroy(), or a cleanup function)
// and releases them in reverse order. Used for GPU resources, event listeners and audio nodes,
// so teardown is deterministic and leaks are countable.

export class Scope {
    constructor(label = 'scope') {
        this.label = label;
        this.items = [];
        this.disposed = false;
    }
    /** Registers a resource and returns it. */
    own(resource) {
        if (this.disposed) throw new Error(`${this.label}: already disposed`);
        this.items.push(resource);
        return resource;
    }
    /** Adds an event listener that is removed on dispose. */
    listen(target, type, handler, options) {
        target.addEventListener(type, handler, options);
        this.own(() => target.removeEventListener(type, handler, options));
    }
    get size() { return this.items.length; }
    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        const errors = [];
        for (let i = this.items.length - 1; i >= 0; i--) {
            const item = this.items[i];
            try {
                if (typeof item === 'function') item();
                else item.destroy();
            } catch (e) {
                errors.push(e);
            }
        }
        this.items.length = 0;
        if (errors.length) throw new Error(`${this.label}: ${errors.length} disposal error(s): ${errors[0].message}`);
    }
}
