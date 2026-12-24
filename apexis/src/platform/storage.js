// Versioned JSON in browser storage, with a fallback when storage is unavailable and a backup
// of anything unreadable, so a bad record is never silently overwritten.

function memoryStorage() {
    const data = new Map();
    return {
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => { data.set(k, String(v)); },
        removeItem: (k) => { data.delete(k); },
        key: (i) => [...data.keys()][i] ?? null,
        get length() { return data.size; },
    };
}

/**
 * window.localStorage when it works (it can throw on file://, in private modes or when full).
 * A full one is still used, marked `full`: what it holds must stay readable.
 */
export function browserStorage(win) {
    let storage;
    try {
        storage = win.localStorage;
        storage.getItem('apexis.probe');
    } catch {
        return { storage: memoryStorage(), persistent: false };
    }
    try {
        storage.setItem('apexis.probe', '1');
        storage.removeItem('apexis.probe');
        return { storage, persistent: true };
    } catch {
        return storage.length ? { storage, persistent: true, full: true } : { storage: memoryStorage(), persistent: false };
    }
}

export class JsonStore {
    constructor(key, { storage = memoryStorage(), persistent = false } = {}) {
        this.key = key;
        this.storage = storage;
        this.persistent = persistent;
    }

    /** Returns {value, problem}. value is null when there is nothing usable. */
    load() {
        let raw = null;
        try { raw = this.storage.getItem(this.key); } catch (error) { return { value: null, problem: `storage could not be read (${error.message})` }; }
        if (raw === null) return { value: null, problem: null };
        try {
            return { value: JSON.parse(raw), problem: null, raw };
        } catch {
            this.backup(raw);
            return { value: null, problem: 'the saved data was not readable JSON; a copy was kept' };
        }
    }

    /** Keeps a copy of a record that could not be used (never replaces an older copy). */
    backup(raw) {
        try {
            let key = `${this.key}.bad`;
            for (let i = 2; this.storage.getItem(key) !== null && this.storage.getItem(key) !== raw; i++) key = `${this.key}.bad${i}`;
            this.storage.setItem(key, raw);
        } catch { /* storage full or gone: nothing more can be done */ }
    }

    save(value) {
        try {
            this.storage.setItem(this.key, JSON.stringify(value));
            return true;
        } catch {
            return false;
        }
    }
}
