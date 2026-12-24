// The Studio's projects in browser storage: each saved project, a few earlier saves of it, and
// unsaved changes kept for recovery after a closed or crashed page. Its keys all start with
// apexis.studio, apart from any game's settings and scores.

import { readProject, serializeProject } from '../src/project/format.js';

const PREFIX = 'apexis.studio.';
export const HISTORY_KEPT = 5;

const isRecord = (r) => !!r && typeof r === 'object' && !!r.project && typeof r.project === 'object';

export class Library {
    /** `storage` behaves like localStorage; `persistent` says whether it survives the page. */
    constructor({ storage, persistent, full = false }) {
        Object.assign(this, { storage, persistent, full });
        this.notes = []; // what had to be repaired, for the console
    }

    raw(key) { return this.storage.getItem(PREFIX + key); }

    read(key) {
        const raw = this.raw(key);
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

    /** The ids of the projects storage holds, saved or drafted, whatever the index says. */
    storedIds() {
        const ids = new Set();
        for (let i = 0; i < this.storage.length; i++) {
            const found = /^apexis\.studio\.(?:project|draft)\.(.+?)(?<!\.bad)$/.exec(this.storage.key(i));
            if (found) ids.add(found[1]);
        }
        return ids;
    }

    /** Saved and drafted projects, newest first: [{id, name, at, entities, saved}]. */
    list() {
        const index = this.read('index');
        const listed = index && Array.isArray(index.projects) ? index.projects : [];
        const entries = listed.filter((e) => e && typeof e.id === 'string').map((e) => ({
            id: e.id,
            name: typeof e.name === 'string' ? e.name : '(unnamed)',
            at: Number.isFinite(e.at) ? e.at : 0,
            entities: Number.isFinite(e.entities) ? e.entities : 0,
            saved: e.saved === true,
        }));
        // a damaged or outdated index must not hide what is stored
        const known = new Set(entries.map((e) => e.id));
        const missing = [...this.storedIds()].filter((id) => !known.has(id));
        if (missing.length) {
            for (const id of missing) {
                const saved = this.read(`project.${id}`), record = isRecord(saved) ? saved : this.read(`draft.${id}`);
                entries.push({
                    id,
                    name: isRecord(record) && typeof record.project.name === 'string' ? record.project.name : '(damaged)',
                    at: Number.isFinite(record?.at) ? record.at : 0,
                    entities: record?.project?.scene?.entities?.length || 0,
                    saved: isRecord(saved),
                });
            }
            this.write('index', { version: 1, projects: entries });
            this.notes.push(`The list of projects was damaged or incomplete: ${missing.length} stored project${missing.length > 1 ? 's were' : ' was'} added back.`);
        }
        return entries.sort((a, b) => b.at - a.at);
    }

    note(project, at, saved) {
        const all = this.list();
        const before = all.find((e) => e.id === project.id);
        const entries = all.filter((e) => e.id !== project.id);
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
        // saving again without a change would only push older versions out
        if (previous && JSON.stringify(previous.project) !== JSON.stringify(project)) history.unshift(previous);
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

    /** Forgets unsaved changes: the list shows the saved project again. */
    dropDraft(id) {
        if (this.raw(`draft.${id}`) === null) return;
        this.remove(`draft.${id}`);
        const saved = this.read(`project.${id}`);
        if (isRecord(saved) && saved.project.scene) this.note(saved.project, saved.at, true);
        else this.write('index', { version: 1, projects: this.list().filter((e) => e.id !== id) });
    }

    /** Sets unsaved changes aside among the earlier saves, where they can be brought back. */
    shelveDraft(id) {
        const draft = this.read(`draft.${id}`);
        if (isRecord(draft)) {
            const history = [{ ...draft, unsaved: true }, ...this.history(id)].slice(0, HISTORY_KEPT);
            while (history.length && !this.write(`history.${id}`, history)) history.pop();
            if (!history.length) return false;
        }
        this.dropDraft(id);
        return true;
    }

    history(id) {
        const list = this.read(`history.${id}`);
        return Array.isArray(list) ? list.filter(isRecord) : [];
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

    /** The stored copy under `key`: {project, at, problem}, with no problem when there is none. */
    openStored(key) {
        if (this.raw(key) === null) return { project: null, problem: null };
        const record = this.read(key);
        return isRecord(record) ? this.open(record) : { project: null, problem: 'it is damaged' };
    }

    /** {saved, draft}: each {project, at, problem}. */
    load(id) {
        return { saved: this.openStored(`project.${id}`), draft: this.openStored(`draft.${id}`) };
    }

    delete(id) {
        for (const key of ['project', 'history', 'draft']) this.remove(`${key}.${id}`);
        this.write('index', { version: 1, projects: this.list().filter((e) => e.id !== id) });
    }

    get last() { return this.read('session')?.last || null; }
    set last(id) { this.write('session', { version: 1, last: id }); }
}
