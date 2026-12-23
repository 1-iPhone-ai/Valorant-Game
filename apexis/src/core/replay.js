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

/** Commands as one array of doubles, to hand to a worker without building thousands of objects. */
export const COMMAND_STRIDE = 12;

export function packCommands(commands) {
    const data = new Float64Array(commands.length * COMMAND_STRIDE);
    commands.forEach((c, i) => {
        data.set([c.tick, c.endMs, c.yaw, c.pitch, c.moveX, c.moveY, c.held, c.pressed,
            c.fire ? 1 : 0, c.fire ? c.fire.yaw : 0, c.fire ? c.fire.pitch : 0, c.fire ? c.fire.ms : 0], i * COMMAND_STRIDE);
    });
    return data;
}

export function unpackCommands(data) {
    const commands = [];
    for (let o = 0; o < data.length; o += COMMAND_STRIDE) {
        commands.push({
            tick: data[o], endMs: data[o + 1], yaw: data[o + 2], pitch: data[o + 3], moveX: data[o + 4], moveY: data[o + 5],
            held: data[o + 6], pressed: data[o + 7],
            fire: data[o + 8] ? { yaw: data[o + 9], pitch: data[o + 10], ms: data[o + 11] } : null,
        });
    }
    return commands;
}

/**
 * Steps `sim` through `commands` and stops at the first tick whose state hash differs:
 * {ok: true, ticks} or {ok: false, index, state, names}.
 */
export function checkRun(sim, commands, hashes) {
    for (let i = 0; i < commands.length; i++) {
        sim.step(commands[i]);
        const state = sim.stateVector();
        if (hashInts(state) !== hashes[i]) return { ok: false, index: i, state: [...state], names: sim.stateNames() };
    }
    return { ok: true, ticks: commands.length };
}

/** Turns a checkRun() outcome into the report verifyReplay() gives. */
export function replayReport(recording, outcome) {
    if (outcome.ok) return { ok: true, ticks: outcome.ticks, divergence: null };
    const { index, state, names } = outcome;
    const expected = recording.states ? recording.states[index] : null;
    const fields = [];
    if (expected) {
        for (let k = 0; k < Math.max(state.length, expected.length); k++) {
            if (state[k] !== expected[k]) fields.push({ name: names[k] || `field ${k}`, expected: expected[k], actual: state[k] });
        }
    }
    return { ok: false, ticks: index, divergence: { tick: recording.commands[index].tick, index, fields } };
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
    return replayReport(recording, checkRun(createSim(header), recording.commands, recording.hashes));
}
