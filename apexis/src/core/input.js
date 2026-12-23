// Input pipeline: timestamped device events in, one command per simulation tick out. Browser-free.
//
// Device layers (keyboard, mouse, gamepad, touch or a recorded trace) push events:
//   {t, type: 'down' | 'up', action, source}   digital actions
//   {t, type: 'look', dx, dy}                  mouse counts
//   {t, type: 'stick', mx, my, lx, ly}         sticks in [-1, 1], already shaped (see shapeStick)
//   {t, type: 'reset'}                         focus lost, pause, disconnect: release everything
// `t` decides which tick an event belongs to. Polled devices also pass `ms`, the time the state
// was read, which is what a press reports as its input time.
//
// command(tick, endMs) consumes the events up to the tick's end, in timestamp order, so events
// keep their order within a tick and a press records the aim it was made with. A polled press
// also carries `seen`, the time of the frame on screen when it was made: its aim is the view
// drawn then, not where a turning stick has moved since. Presses older than STALE_PRESS_MS are
// dropped: a stalled page never replays a backlog of shots.

import { clamp } from './math.js';
import { TICK_TOLERANCE_MS } from './clock.js';

export const ACTIONS = ['forward', 'back', 'left', 'right', 'jump', 'crouch', 'walk', 'fire', 'ads', 'reload'];
export const BIT = Object.freeze(Object.fromEntries(ACTIONS.map((a, i) => [a, 1 << i])));

// long enough to keep a tap made during a short hitch, short enough that a stall replays nothing
export const STALE_PRESS_MS = 200;
export const PITCH_LIMIT = 89 * Math.PI / 180;
const MAX_STICK_STEP_MS = 100;

export const DEFAULT_LOOK = Object.freeze({
    mouseSensX: 1.0,
    mouseSensY: 1.0,
    mouseInvertY: false,
    mouseAdsScale: 0.75,
    padYawSpeed: 3.6, // rad/s at full deflection
    padPitchSpeed: 2.4,
    padInvertY: false,
    padAdsScale: 0.6,
});
/** Radians per mouse count at sensitivity 1. */
export const MOUSE_RADIANS_PER_COUNT = 0.0022;

/**
 * Radial deadzone and response curve for one stick. Inputs and outputs in [-1, 1].
 * `inner` is ignored, `outer` saturates; the curve is applied to the magnitude only, so the
 * stick's direction is preserved.
 */
export function shapeStick(x, y, { inner = 0.12, outer = 0.05, exponent = 1 } = {}) {
    const m = Math.hypot(x, y);
    if (!(m > inner)) return { x: 0, y: 0 };
    const span = Math.max(1e-6, 1 - inner - outer);
    const k = clamp((m - inner) / span, 0, 1) ** exponent;
    return { x: x / m * k, y: y / m * k };
}

export class InputPipeline {
    constructor(look = {}) {
        this.look = { ...DEFAULT_LOOK, ...look };
        this.queue = [];
        this.yaw = 0;
        this.pitch = 0;
        this.resetState();
        this.lastStickMs = null;
        this.assist = null;
    }

    resetState() {
        this.held = new Map(); // action -> Set of sources holding it
        this.stick = { mx: 0, my: 0, lx: 0, ly: 0 };
        this.deferred = 0; // presses waiting for the next tick
    }

    setView(yaw, pitch) {
        this.yaw = yaw;
        this.pitch = clamp(pitch, -PITCH_LIMIT, PITCH_LIMIT);
    }

    /** Events may arrive slightly out of order across devices; keep the queue sorted by time. */
    push(event) {
        const q = this.queue;
        let i = q.length;
        while (i > 0 && q[i - 1].t > event.t) i--;
        q.splice(i, 0, event);
    }

    isHeld(action) {
        const s = this.held.get(action);
        return !!s && s.size > 0;
    }

    heldMask() {
        let mask = 0;
        for (const [action, sources] of this.held) if (sources.size) mask |= BIT[action];
        return mask;
    }

    integrateStick(state, untilMs) {
        if (state.lastStickMs === null) { state.lastStickMs = untilMs; return; }
        const ms = clamp(untilMs - state.lastStickMs, 0, MAX_STICK_STEP_MS);
        state.lastStickMs = Math.max(state.lastStickMs, untilMs);
        const { lx, ly } = state.stick;
        if (!ms || (!lx && !ly)) return;
        const L = this.look;
        const scale = (state.ads ? L.padAdsScale : 1) * (this.assist ? this.assist.friction : 1);
        const s = ms / 1000;
        state.yaw -= lx * L.padYawSpeed * scale * s;
        state.pitch = clamp(state.pitch - ly * L.padPitchSpeed * scale * s * (L.padInvertY ? -1 : 1), -PITCH_LIMIT, PITCH_LIMIT);
    }

    applyMouse(state, e) {
        const L = this.look;
        const scale = MOUSE_RADIANS_PER_COUNT * (state.ads ? L.mouseAdsScale : 1);
        state.yaw -= e.dx * scale * L.mouseSensX;
        state.pitch = clamp(state.pitch - e.dy * scale * L.mouseSensY * (L.mouseInvertY ? -1 : 1), -PITCH_LIMIT, PITCH_LIMIT);
    }

    /** The command for the tick ending at `endMs`. */
    command(tick, endMs) {
        const limit = endMs - TICK_TOLERANCE_MS;
        const state = { yaw: this.yaw, pitch: this.pitch, lastStickMs: this.lastStickMs, stick: this.stick, ads: this.isHeld('ads') };
        let pressed = this.deferred;
        this.deferred = 0;
        let fire = null;
        let drawn = null, drawnAt; // the view on screen when one poll's controller events happened
        let used = 0;
        const q = this.queue;
        while (used < q.length && q[used].t <= limit) {
            const e = q[used++];
            if (e.seen !== undefined && e.seen !== drawnAt) {
                // taken before any of that poll's events: aiming down sights changes the turn rate
                drawnAt = e.seen;
                drawn = { ...state };
                this.integrateStick(drawn, e.seen);
            }
            this.integrateStick(state, e.t);
            if (e.type === 'look') {
                this.applyMouse(state, e);
            } else if (e.type === 'stick') {
                state.stick = { mx: e.mx, my: e.my, lx: e.lx, ly: e.ly };
                this.stick = state.stick;
            } else if (e.type === 'down') {
                let sources = this.held.get(e.action);
                if (!sources) this.held.set(e.action, sources = new Set());
                const wasHeld = sources.size > 0;
                sources.add(e.source || 'default');
                if (!wasHeld && endMs - e.t <= STALE_PRESS_MS) {
                    // within a tick the weapon reloads before it fires, so a reload asked for
                    // after the shot waits a tick instead of meeting a full magazine
                    if (e.action === 'reload' && (pressed & BIT.fire)) this.deferred |= BIT.reload;
                    else pressed |= BIT[e.action];
                    if (e.action === 'fire' && !fire) {
                        const aim = e.seen !== undefined ? drawn : state;
                        fire = { yaw: aim.yaw, pitch: aim.pitch, ms: e.ms ?? e.t };
                    }
                }
            } else if (e.type === 'up') {
                const sources = this.held.get(e.action);
                if (sources) sources.delete(e.source || 'default');
            } else if (e.type === 'reset') {
                this.resetState();
                state.stick = this.stick;
            }
            state.ads = this.isHeld('ads');
        }
        if (used) q.splice(0, used);
        this.integrateStick(state, endMs);
        this.yaw = state.yaw;
        this.pitch = state.pitch;
        this.lastStickMs = state.lastStickMs;
        if (this.assist) {
            this.yaw += this.assist.yaw || 0;
            this.pitch = clamp(this.pitch + (this.assist.pitch || 0), -PITCH_LIMIT, PITCH_LIMIT);
        }

        const held = this.heldMask();
        let moveX = (this.isHeld('right') ? 1 : 0) - (this.isHeld('left') ? 1 : 0) + this.stick.mx;
        let moveY = (this.isHeld('forward') ? 1 : 0) - (this.isHeld('back') ? 1 : 0) - this.stick.my;
        const len = Math.hypot(moveX, moveY);
        if (len > 1) { moveX /= len; moveY /= len; }
        return { tick, endMs, yaw: this.yaw, pitch: this.pitch, moveX, moveY, held, pressed, fire };
    }

    /** View angles including events not yet consumed, for responsive camera presentation. */
    peekView(nowMs) {
        const state = { yaw: this.yaw, pitch: this.pitch, lastStickMs: this.lastStickMs, stick: this.stick, ads: this.isHeld('ads') };
        for (const e of this.queue) {
            if (e.t > nowMs) break;
            this.integrateStick(state, e.t);
            if (e.type === 'look') this.applyMouse(state, e);
            else if (e.type === 'stick') state.stick = e;
            else if (e.action === 'ads') state.ads = e.type === 'down';
        }
        this.integrateStick(state, nowMs);
        return { yaw: state.yaw, pitch: state.pitch };
    }

    /** Drops everything pending and releases every action (pause, tab change, restart). */
    clear() {
        this.queue.length = 0;
        this.resetState();
        this.lastStickMs = null;
    }
}
