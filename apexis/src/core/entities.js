// Stable entity handles. A handle is (generation << 16 | slot + 1); 0 means "no entity".
// Destroying an entity bumps its slot's generation, so a stale handle never aliases a new one.

export const NULL_HANDLE = 0;
const MAX_SLOTS = 0xffff;

export class EntityRegistry {
    constructor() {
        this.generations = [];
        this.live = [];
        this.free = [];
        this.count = 0;
    }
    create() {
        let slot;
        if (this.free.length > 0) slot = this.free.pop();
        else {
            if (this.generations.length >= MAX_SLOTS) throw new Error('entity registry is full');
            slot = this.generations.push(0) - 1;
        }
        this.live[slot] = true;
        this.count++;
        return ((this.generations[slot] << 16) | (slot + 1)) >>> 0;
    }
    isAlive(handle) {
        const slot = (handle & 0xffff) - 1;
        return slot >= 0 && this.live[slot] === true && this.generations[slot] === (handle >>> 16);
    }
    destroy(handle) {
        if (!this.isAlive(handle)) return false;
        const slot = (handle & 0xffff) - 1;
        this.live[slot] = false;
        this.generations[slot] = (this.generations[slot] + 1) & 0xffff;
        this.free.push(slot);
        this.count--;
        return true;
    }
}
