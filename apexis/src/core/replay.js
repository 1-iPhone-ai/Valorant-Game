// Replays. A recording is the starting configuration (seed, tuning, scene) plus one command per
// tick, with a quantized state vector per tick to check playback against. Browser-free.
//
// Comparison is exact on the quantized values (see core/hash.js), so a divergence means the two
// runs differ by more than 1 / scale units in some field. Recordings are only promised to
// replay on the same build and JavaScript engine; other engines may differ in Math.sin etc.

import { hashInts } from './hash.js';

export const REPLAY_VERSION = 1;

export function cloneCommand(c) {
    return {
        tick: c.tick, endMs: c.endMs, yaw: c.yaw, pitch: c.pitch, moveX: c.moveX, moveY: c.moveY,
        held: c.held, pressed: c.pressed,
        fire: c.fire ? { yaw: c.fire.yaw, pitch: c.fire.pitch, ms: c.fire.ms } : null,
    };
}

export class Recorder {
    constructor(header) {
        this.header = { replayVersion: REPLAY_VERSION, ...header };
        this.commands = [];
        this.states = [];
        this.hashes = [];
        this.overflowed = false;
    }
    /** Call after sim.step(command). */
    record(command, sim, limit = 60 * 60 * 10) {
        if (this.commands.length >= limit) { this.overflowed = true; return; }
        this.commands.push(cloneCommand(command));
        const state = sim.stateVector();
        this.states.push(state);
        this.hashes.push(hashInts(state));
    }
    get length() { return this.commands.length; }
    toJSON() {
        return { header: this.header, commands: this.commands, hashes: this.hashes, states: this.states };
    }
}

/**
 * Re-runs a recording against a fresh simulation from `createSim(header)` and reports the first
 * tick whose state differs.
 */
export function verifyReplay(recording, createSim) {
    const header = recording.header;
    if (header.replayVersion !== REPLAY_VERSION) {
        return { ok: false, ticks: 0, error: `unsupported replay version ${header.replayVersion}` };
    }
    const sim = createSim(header);
    const names = sim.stateNames();
    for (let i = 0; i < recording.commands.length; i++) {
        sim.step(recording.commands[i]);
        const state = sim.stateVector();
        if (hashInts(state) !== recording.hashes[i]) {
            const expected = recording.states ? recording.states[i] : null;
            const fields = [];
            if (expected) {
                for (let k = 0; k < Math.max(state.length, expected.length); k++) {
                    if (state[k] !== expected[k]) {
                        fields.push({ name: names[k] || `field ${k}`, expected: expected[k], actual: state[k] });
                    }
                }
            }
            return { ok: false, ticks: i, divergence: { tick: recording.commands[i].tick, index: i, fields } };
        }
    }
    return { ok: true, ticks: recording.commands.length, divergence: null };
}
