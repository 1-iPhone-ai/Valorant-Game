// Gamepads through the standard Gamepad API (DualSense, Xbox and others with the standard
// mapping). Polled once per frame: button edges and stick positions become input events. Each
// carries `t`, the start of the time about to be simulated, so the frame that reads a press also
// simulates it, `ms`, the time it was read, and `seen`, the time of the poll before: the view
// drawn then is what the player was looking at when they pressed.

import { shapeStick } from '../core/input.js';

/** Standard-mapping indices with their names on each pad family. */
const GLYPHS = {
    playstation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'D-up', 'D-down', 'D-left', 'D-right', 'PS', 'Touchpad'],
    xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'D-up', 'D-down', 'D-left', 'D-right', 'Guide'],
};
const PRESS = 0.5, RELEASE = 0.35; // trigger hysteresis, so a resting finger does not chatter
const NAV_DELAY_MS = 380, NAV_REPEAT_MS = 110;
// raw deflection that means a thumb is on the stick: a worn stick can rest outside the deadzone
const HELD = 0.25;
const SCROLL_PX_PER_MS = 1.2; // right stick in menus, at full deflection
const CENTRED = { x: 0, y: 0 };
const STILL = '0.000,0.000,0.000,0.000'; // the game's stick state when nothing is deflected

export function padFamily(id = '') {
    // Xbox first: its pads are also called "Wireless Controller", which alone means a Sony pad
    if (/045e|xbox|xinput/i.test(id)) return 'xbox';
    if (/054c|dualsense|dualshock|playstation|^wireless controller/i.test(id)) return 'playstation';
    return 'generic';
}

export function buttonName(index, family) {
    const names = GLYPHS[family] || GLYPHS.xbox;
    return names[index] ?? `Button ${index}`;
}

export class Gamepads {
    /**
     * handlers: {emit(event), isPlaying(), onAction(action) for pause/inspect, onMenu(nav),
     * onScroll(pixels), onActivity(kind), onDisconnect(), onCapture(index) -> bool}
     */
    constructor({ win, scope, getButtons, getPadSettings, handlers }) {
        this.win = win;
        this.getButtons = getButtons;
        this.getPadSettings = getPadSettings;
        this.h = handlers;
        this.pads = new Map(); // index -> {pressed, blocked, moveHeld, lookHeld, navStick, navLatch, scrollLatch}
        this.stickKey = STILL; // the stick state last sent to the game
        this.known = new Set(); // ids that have been connected before
        this.active = null; // {index, id, family, mapping}
        this.nav = { direction: null, next: 0 };
        this.connectedCount = 0;
        this.stamp = null; // `t` for the events of the current poll
        this.seen = undefined; // time of the poll before the current one
        this.lastPoll = undefined;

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
        this.stickKey = STILL;
        this.pads.delete(index);
        this.nav.direction = null;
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
        this.h.emit({ t: this.stamp ?? now, ms: now, seen: this.seen, ...event });
    }

    /**
     * Called on pause, restart, focus loss and when a menu opens. Buttons held now must be
     * released before they act again, and a stick still pushed does not move through or scroll
     * the menu until it has been back to the middle.
     */
    rearm() {
        for (const pad of this.read()) {
            const state = this.stateFor(pad);
            state.blocked = this.held(pad);
            state.pressed = new Set();
            state.navStick = null;
            state.navLatch = true;
            state.scrollLatch = true;
        }
        this.stickKey = STILL;
        this.nav.direction = null;
    }

    held(pad) {
        return new Set(pad.buttons.map((b, i) => (this.isDown(b, false) ? i : -1)).filter((i) => i >= 0));
    }

    /**
     * A pad that reconnects, or appears during play, may arrive with a trigger or stick already
     * held. Those count only after being released (each stick on its own, so a little drift on
     * one does not hold both). A first connection from a menu does not wait: the browser reveals
     * a pad on its first button press, and that press should work.
     */
    stateFor(pad) {
        let state = this.pads.get(pad.index);
        if (!state) {
            const wait = this.known.has(pad.id) || this.h.isPlaying();
            state = { pressed: new Set(), blocked: wait ? this.held(pad) : new Set(), moveHeld: wait, lookHeld: wait, navStick: null, navLatch: false, scrollLatch: false };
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
        this.seen = this.lastPoll;
        this.lastPoll = now;
        const pads = this.read();
        this.connectedCount = pads.length;
        const seen = new Set(pads.map((p) => p.index));
        for (const index of [...this.pads.keys()]) if (!seen.has(index)) this.drop(index);
        const sticks = new Map();
        for (const pad of pads) sticks.set(pad.index, this.pollPad(pad, now));
        this.pollSticks(sticks, now);
        this.pollMenuRepeat(now);
        this.stamp = null;
        this.seen = undefined; // events made between polls (a disconnect) have no drawn frame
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

        // a reload asked for in the same poll as a shot is sent after it, so the shot is taken first
        const actions = this.getButtons();
        const order = pad.buttons.map((_, i) => i).sort((a, b) => (actions.get(a) === 'reload') - (actions.get(b) === 'reload'));
        order.forEach((i) => {
            const button = pad.buttons[i];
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
        const rawMove = Math.hypot(axis(0), axis(1)), rawLook = Math.hypot(axis(2), axis(3));
        // a stick held over from before stays ignored until released, or covered by the deadzone
        if (state.moveHeld) { if (rawMove > HELD && (move.x || move.y)) move = CENTRED; else state.moveHeld = false; }
        if (state.lookHeld) { if (rawLook > HELD && (look.x || look.y)) look = CENTRED; else state.lookHeld = false; }
        // drift alone does not switch the game to controller prompts
        if (((move.x || move.y) && rawMove > HELD) || ((look.x || look.y) && rawLook > HELD)) activity();
        const sticks = { move, look };
        if (this.h.isPlaying()) {
            state.navStick = null;
            return sticks;
        }
        // the left stick also moves through menus, and the right one scrolls them
        const direction = Math.abs(move.y) > 0.6 ? (move.y < 0 ? 'up' : 'down')
            : Math.abs(move.x) > 0.6 ? (move.x < 0 ? 'left' : 'right') : null;
        if (state.navLatch) {
            if (!direction) state.navLatch = false;
        } else if (direction !== state.navStick) {
            const released = !direction && state.navStick;
            state.navStick = direction;
            if (direction) this.navigate(direction, now);
            else if (released === this.nav.direction) this.nav.direction = null;
        }
        if (state.scrollLatch) {
            if (Math.abs(look.y) <= 0.3) state.scrollLatch = false;
        } else if (Math.abs(look.y) > 0.3 && this.h.onScroll && this.seen !== undefined) {
            this.h.onScroll(look.y * Math.min(100, now - this.seen) * SCROLL_PX_PER_MS);
        }
        return sticks;
    }

    /**
     * The game has one pair of sticks: those of the pad last used, so a second pad lying idle
     * or drifting neither cancels nor steers it.
     */
    pollSticks(sticks, now) {
        if (!this.h.isPlaying()) { this.stickKey = STILL; return; }
        const inUse = (this.active && sticks.get(this.active.index)) || sticks.values().next().value;
        const { move, look } = inUse || { move: CENTRED, look: CENTRED };
        const key = [move.x, move.y, look.x, look.y].map((v) => v.toFixed(3)).join(',');
        if (key !== this.stickKey || look.x || look.y) {
            this.emit({ type: 'stick', mx: move.x, my: move.y, lx: look.x, ly: look.y }, now);
        }
        this.stickKey = key;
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
        else if (i >= 12 && i <= 15) this.navigate(['up', 'down', 'left', 'right'][i - 12], now);
        else if (action === 'pause') this.h.onMenu('resume');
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
