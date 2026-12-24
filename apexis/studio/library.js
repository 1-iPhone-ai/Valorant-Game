// The Studio's projects in browser storage: each saved project, a few earlier saves of it, and
// unsaved changes kept for recovery after a closed or crashed page. Its keys all start with
// apexis.studio, apart from any game's settings and scores.

import { readProject, serializeProject } from '../src/project/format.js';

const PREFIX = 'apexis.studio.';
export const HISTORY_KEPT = 5;

export class Library {
    /** `storage` behaves like localStorage; `persistent` says whether it survives the page. */
    constructor({ storage, persistent }) {
        this.storage = storage;
        this.persistent = persistent;
    }

    read(key) {
        const raw = this.storage.getItem(PREFIX + key);
        if (raw === null) return null;
        try { return JSON.parse(raw); } catch {
            this.write(`${key}.bad`, raw);
            return null;
        }
    }

    /** True when it was stored; false when storage is full or refused. */
    write(key, value) {
        try {
            this.storage.setItem(PREFIX + key, typeof value === 'string' ? value : JSON.stringify(value));
            return true;
        } catch {
            return false;
        }
    }

    remove(key) {
        try { this.storage.removeItem(PREFIX + key); } catch { /* gone already */ }
    }

    /** Saved and drafted projects, newest first: [{id, name, at, entities, saved}]. */
    list() {
        const index = this.read('index');
        const entries = index && Array.isArray(index.projects) ? index.projects : [];
        return entries.filter((e) => e && typeof e.id === 'string').sort((a, b) => b.at - a.at);
    }

    note(project, at, saved) {
        const entries = this.list().filter((e) => e.id !== project.id);
        const before = this.list().find((e) => e.id === project.id);
        entries.push({ id: project.id, name: project.name, at, entities: project.scene.entities.length, saved: saved || !!(before && before.saved) });
        return this.write('index', { version: 1, projects: entries });
    }

    /**
     * Saves a project, keeping what it replaces in its history. Returns false when it could not be
     * stored; older history is given up first to make room.
     */
    save(project, at) {
        const previous = this.read(`project.${project.id}`);
        const history = this.history(project.id);
        if (previous) history.unshift(previous);
        history.length = Math.min(history.length, HISTORY_KEPT);
        const record = { version: 1, at, project };
        while (!this.write(`project.${project.id}`, record)) {
            if (!history.length) return false;
            history.pop();
            this.write(`history.${project.id}`, history);
        }
        while (history.length && !this.write(`history.${project.id}`, history)) history.pop();
        this.remove(`draft.${project.id}`);
        this.note(project, at, true);
        return true;
    }

    /** Keeps unsaved changes, in case the page goes before they are saved. */
    draft(project, at) {
        const ok = this.write(`draft.${project.id}`, { version: 1, at, project });
        if (ok) this.note(project, at, false);
        return ok;
    }

    dropDraft(id) { this.remove(`draft.${id}`); }

    history(id) {
        const list = this.read(`history.${id}`);
        return Array.isArray(list) ? list : [];
    }

    /** A stored record as a checked project, or why it cannot be used. */
    open(record) {
        if (!record || !record.project) return { project: null, problem: null };
        try {
            return { project: readProject(serializeProject(record.project)).project, at: record.at, problem: null };
        } catch (error) {
            return { project: null, problem: error.message };
        }
    }

    /** {saved, draft}: each {project, at, problem}. */
    load(id) {
        return { saved: this.open(this.read(`project.${id}`)), draft: this.open(this.read(`draft.${id}`)) };
    }

    delete(id) {
        for (const key of ['project', 'history', 'draft']) this.remove(`${key}.${id}`);
        this.write('index', { version: 1, projects: this.list().filter((e) => e.id !== id) });
    }

    get last() { return this.read('session')?.last || null; }
    set last(id) { this.write('session', { version: 1, last: id }); }
}
