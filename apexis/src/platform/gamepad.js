// Gamepads through the standard Gamepad API (DualSense, Xbox and others with the standard
// mapping). Polled once per frame: button edges and stick positions become input events. Each
// carries `t`, the start of the time about to be simulated, so the frame that reads a press also
// simulates it, and `ms`, the time it was read.

import { shapeStick } from '../core/input.js';

/** Standard-mapping indices with their names on each pad family. */
const GLYPHS = {
    playstation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'D-up', 'D-down', 'D-left', 'D-right', 'PS', 'Touchpad'],
    xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'D-up', 'D-down', 'D-left', 'D-right', 'Guide'],
};
const PRESS = 0.5, RELEASE = 0.35; // trigger hysteresis, so a resting finger does not chatter
const NAV_DELAY_MS = 380, NAV_REPEAT_MS = 110;

export function padFamily(id = '') {
    if (/054c|dualsense|dualshock|playstation|wireless controller/i.test(id)) return 'playstation';
    if (/045e|xbox|xinput/i.test(id)) return 'xbox';
    return 'generic';
}

export function buttonName(index, family) {
    const names = GLYPHS[family] || GLYPHS.xbox;
    return names[index] ?? `Button ${index}`;
}

export class Gamepads {
    /**
     * handlers: {emit(event), isPlaying(), onAction(action) for pause/inspect, onMenu(nav),
     * onActivity(kind), onDisconnect(), onCapture(index) -> bool}
     */
    constructor({ win, scope, getButtons, getPadSettings, handlers }) {
        this.win = win;
        this.getButtons = getButtons;
        this.getPadSettings = getPadSettings;
        this.h = handlers;
        this.pads = new Map(); // index -> {pressed: Set, blocked: Set, stick: string, stickHeld}
        this.known = new Set(); // ids that have been connected before
        this.active = null; // {index, id, family, mapping}
        this.nav = { direction: null, next: 0 };
        this.connectedCount = 0;
        this.stamp = null; // `t` for the events of the current poll

        scope.listen(win, 'gamepadconnected', (e) => this.h.onActivity('gamepad-connected', e.gamepad.id));
        scope.listen(win, 'gamepaddisconnected', (e) => this.drop(e.gamepad.index));
    }

    read() {
        const nav = this.win.navigator;
        if (!nav.getGamepads) return [];
        try { return Array.from(nav.getGamepads()).filter((p) => p && p.connected !== false); } catch { return []; }
    }

    drop(index) {
        const state = this.pads.get(index);
        if (!state) return;
        const now = this.win.performance.now();
        for (const button of state.pressed) this.release(index, button, now);
        this.emit({ type: 'stick', mx: 0, my: 0, lx: 0, ly: 0 }, now);
        this.pads.delete(index);
        this.nav.direction = null;
        this.nav.stick = null;
        if (this.active && this.active.index === index) {
            this.active = null;
            this.h.onDisconnect();
        }
    }

    release(index, button, now) {
        const action = this.getButtons().get(button);
        if (action) this.emit({ type: 'up', action, source: `pad:${index}:${button}` }, now);
    }

    emit(event, now) {
        this.h.emit({ t: this.stamp ?? now, ms: now, ...event });
    }

    /** Buttons held now must be released before they act again (after pause, restart, focus loss). */
    rearm() {
        for (const pad of this.read()) {
            const state = this.stateFor(pad);
            state.blocked = this.held(pad);
            state.pressed = new Set();
            state.stick = '';
        }
    }

    held(pad) {
        return new Set(pad.buttons.map((b, i) => (this.isDown(b, false) ? i : -1)).filter((i) => i >= 0));
    }

    /**
     * A pad that reconnects, or appears during play, may arrive with a trigger or stick already
     * held. Those count only after being released. A first connection from a menu does not
     * wait: the browser reveals a pad on its first button press, and that press should work.
     */
    stateFor(pad) {
        let state = this.pads.get(pad.index);
        if (!state) {
            const wait = this.known.has(pad.id) || this.h.isPlaying();
            state = { pressed: new Set(), blocked: wait ? this.held(pad) : new Set(), stick: '', stickHeld: wait };
            this.known.add(pad.id);
            this.pads.set(pad.index, state);
        }
        return state;
    }

    isDown(button, wasDown) {
        const value = typeof button === 'number' ? button : button.value;
        if (typeof button !== 'number' && button.pressed && value === 0) return true;
        return wasDown ? value > RELEASE : value > PRESS;
    }

    /** `stamp` is the event time to use (see core/clock.js, inputStamp). */
    poll(now, stamp = now) {
        this.stamp = stamp;
        const pads = this.read();
        this.connectedCount = pads.length;
        const seen = new Set(pads.map((p) => p.index));
        for (const index of [...this.pads.keys()]) if (!seen.has(index)) this.drop(index);
        for (const pad of pads) this.pollPad(pad, now);
        this.pollMenuRepeat(now);
        this.stamp = null;
    }

    pollPad(pad, now) {
        const state = this.stateFor(pad);
        const settings = this.getPadSettings();
        const activity = () => {
            if (!this.active || this.active.index !== pad.index) {
                this.active = { index: pad.index, id: pad.id, family: padFamily(pad.id), mapping: pad.mapping };
            }
            this.h.onActivity('gamepad', pad.id);
        };

        pad.buttons.forEach((button, i) => {
            const was = state.pressed.has(i);
            const down = this.isDown(button, was || state.blocked.has(i));
            if (state.blocked.has(i)) {
                if (!down) state.blocked.delete(i);
                return;
            }
            if (down === was) return;
            if (down) {
                state.pressed.add(i);
                activity();
                this.pressed(pad, i, now);
            } else {
                state.pressed.delete(i);
                this.release(pad.index, i, now);
                if (i >= 12 && i <= 15) this.nav.direction = null;
            }
        });

        const axis = (i) => (Number.isFinite(pad.axes[i]) ? pad.axes[i] : 0);
        let move = shapeStick(axis(0), axis(1), { inner: settings.moveDeadzone, outer: settings.outerDeadzone });
        let look = shapeStick(axis(2), axis(3), { inner: settings.lookDeadzone, outer: settings.outerDeadzone, exponent: settings.lookCurve });
        if (state.stickHeld) {
            if (move.x || move.y || look.x || look.y) move = look = { x: 0, y: 0 };
            else state.stickHeld = false;
        }
        const key = [move.x, move.y, look.x, look.y].map((v) => v.toFixed(3)).join(',');
        if (key !== '0.000,0.000,0.000,0.000') activity();
        if (this.h.isPlaying()) {
            if (key !== state.stick || look.x || look.y) {
                this.emit({ type: 'stick', mx: move.x, my: move.y, lx: look.x, ly: look.y }, now);
            }
            state.stick = key;
        } else {
            state.stick = '';
            // the left stick also moves through menus
            const direction = Math.abs(move.y) > 0.6 ? (move.y < 0 ? 'up' : 'down')
                : Math.abs(move.x) > 0.6 ? (move.x < 0 ? 'left' : 'right') : null;
            if (direction !== this.nav.stick) {
                this.nav.stick = direction;
                if (direction) this.navigate(direction, now);
                else if (this.nav.fromStick) this.nav.direction = null;
                this.nav.fromStick = !!direction;
            }
        }
    }

    pressed(pad, i, now) {
        if (this.h.onCapture(i)) return;
        const action = this.getButtons().get(i);
        if (this.h.isPlaying()) {
            if (action === 'pause') return this.h.onAction('pause');
            if (action === 'inspect') return this.h.onAction('inspect');
            if (action) this.emit({ type: 'down', action, source: `pad:${pad.index}:${i}` }, now);
            return;
        }
        // menus: d-pad or stick to move, cross/A to choose, circle/B back, options to resume
        if (i === 0) this.h.onMenu('activate');
        else if (i === 1) this.h.onMenu('back');
        else if (action === 'pause') this.h.onMenu('resume');
        else if (i >= 12 && i <= 15) this.navigate(['up', 'down', 'left', 'right'][i - 12], now);
    }

    navigate(direction, now) {
        this.nav.direction = direction;
        this.nav.next = now + NAV_DELAY_MS;
        this.h.onMenu(direction);
    }

    pollMenuRepeat(now) {
        if (this.h.isPlaying()) { this.nav.direction = null; return; }
        if (this.nav.direction && now >= this.nav.next) {
            this.nav.next = now + NAV_REPEAT_MS;
            this.h.onMenu(this.nav.direction);
        }
    }

    /** Short rumble where the pad and browser support it. */
    vibrate(strong, weak, duration) {
        if (!this.active || !this.getPadSettings().vibration) return;
        const pad = this.read().find((p) => p.index === this.active.index);
        const actuator = pad && pad.vibrationActuator;
        if (!actuator || !actuator.playEffect) return;
        try {
            const effect = actuator.playEffect('dual-rumble', { duration, strongMagnitude: strong, weakMagnitude: weak });
            if (effect && effect.catch) effect.catch(() => {});
        } catch { /* unsupported effect */ }
    }
}
