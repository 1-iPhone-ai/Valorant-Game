// Keyboard and mouse. Turns browser events into timestamped input events (core/input.js), with
// pointer lock when the browser allows it and a usable fallback when it does not.

const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ControlLeft', 'ControlRight', 'Tab']);

export class KeyboardMouse {
    /**
     * handlers: {emit(event), onPause(), onInspect(), isPlaying(), onActivity(kind),
     * onLockChange(locked), onLockError(message), onCapture(code, event) -> bool}
     */
    constructor({ canvas, doc, win, scope, getKeys, handlers }) {
        this.canvas = canvas;
        this.doc = doc;
        this.win = win;
        this.getKeys = getKeys;
        this.h = handlers;
        this.locked = false;
        this.failures = 0; // refused capture requests made by a click
        this.fromClick = false;
        this.requesting = false; // a promise-based request reports its own failure
        this.unsupported = !canvas.requestPointerLock;
        this.down = new Set();
        this.swallowClick = false;

        scope.listen(win, 'keydown', (e) => this.key(e, true));
        scope.listen(win, 'keyup', (e) => this.key(e, false));
        // on the window, so a mouse button can also be captured while rebinding in a menu
        scope.listen(win, 'mousedown', (e) => this.button(e, true));
        scope.listen(win, 'mouseup', (e) => this.button(e, false));
        // a press taken by rebinding must not also click whatever is under the pointer
        scope.listen(win, 'mousedown', () => { this.swallowClick = false; }, { capture: true });
        scope.listen(win, 'click', (e) => {
            if (!this.swallowClick) return;
            this.swallowClick = false;
            e.stopPropagation();
            e.preventDefault();
        }, { capture: true });
        scope.listen(doc, 'mousemove', (e) => this.move(e));
        // over menus too, where the right button may be what is being bound
        scope.listen(win, 'contextmenu', (e) => e.preventDefault());
        // the side buttons are the browser's Back and Forward: not while playing, or once bound
        for (const type of ['mousedown', 'pointerup', 'mouseup', 'auxclick']) {
            scope.listen(win, type, (e) => {
                if (e.button !== 3 && e.button !== 4) return;
                if (this.h.isPlaying() || this.getKeys().has(`Mouse${e.button}`)) e.preventDefault();
            });
        }
        scope.listen(doc, 'pointerlockchange', () => {
            this.locked = doc.pointerLockElement === this.canvas;
            if (this.locked) this.failures = 0;
            this.h.onLockChange(this.locked);
        });
        scope.listen(doc, 'pointerlockerror', () => { if (!this.requesting) this.refused(); });
    }

    /** The view was replaced (a new renderer needs a new canvas). */
    setCanvas(canvas) {
        this.exitLock();
        this.canvas = canvas;
        this.locked = false;
    }

    /** True when the mouse cannot be captured, so the view follows the cursor instead. */
    get fallback() { return this.unsupported || this.failures >= 3; }

    refused() {
        if (this.fromClick) this.failures++;
        this.fromClick = false;
        this.h.onLockError('the browser refused to capture the mouse');
    }

    /** Browsers only grant capture from a click or key press; `fromClick` counts refusals. */
    requestLock(fromClick = false) {
        if (this.locked || this.unsupported || this.requesting) return;
        this.fromClick = fromClick;
        const done = () => { this.requesting = false; };
        const fail = () => { this.requesting = false; this.refused(); };
        const plain = () => {
            try {
                const request = this.canvas.requestPointerLock();
                if (request && request.then) { this.requesting = true; request.then(done, fail); }
                else done();
            } catch { fail(); }
        };
        try {
            // raw, unaccelerated motion where supported
            const request = this.canvas.requestPointerLock({ unadjustedMovement: true });
            if (request && request.then) {
                this.requesting = true;
                request.then(done, (error) => {
                    if (error && error.name === 'NotSupportedError') plain();
                    else fail();
                });
            }
        } catch {
            plain();
        }
    }

    exitLock() {
        if (this.locked && this.doc.exitPointerLock) this.doc.exitPointerLock();
    }

    key(e, isDown) {
        const code = e.code || e.key;
        // auto-repeat of the key that started a rebinding must not become the binding
        if (isDown && !e.repeat && this.h.onCapture(code, e)) { e.preventDefault(); return; }
        const action = this.getKeys().get(code);
        if (isDown) {
            if (e.repeat) { if (this.h.isPlaying() && PREVENT.has(code)) e.preventDefault(); return; }
            this.h.onActivity('keyboard');
            if (action === 'pause' || code === 'Escape') {
                if (this.h.isPlaying()) { e.preventDefault(); this.h.onPause(); }
                return;
            }
            if (action === 'inspect') {
                if (this.h.isPlaying()) { e.preventDefault(); this.h.onInspect(); }
                return;
            }
            // keys the page must keep even when unbound: Tab would move focus out of the game
            if (this.h.isPlaying() && PREVENT.has(code)) e.preventDefault();
            if (!this.h.isPlaying() || !action) return;
            if (e.ctrlKey) e.preventDefault();
            this.down.add(code);
            this.h.emit({ t: e.timeStamp, type: 'down', action, source: `key:${code}` });
        } else if (this.down.delete(code) && action) {
            this.h.emit({ t: e.timeStamp, type: 'up', action, source: `key:${code}` });
        }
    }

    button(e, isDown) {
        const code = `Mouse${e.button}`;
        if (isDown && this.h.onCapture(code, e)) { e.preventDefault(); this.swallowClick = true; return; }
        const action = this.getKeys().get(code);
        if (isDown) {
            this.h.onActivity('keyboard');
            if (!this.h.isPlaying() || e.target !== this.canvas) return;
            e.preventDefault();
            this.canvas.focus({ preventScroll: true });
            if (action === 'pause') { this.h.onPause(); return; }
            if (action === 'inspect') { this.h.onInspect(); return; }
            // a click on an uncaptured view captures the mouse and does nothing else
            if (!this.locked) {
                this.requestLock(true);
                if (!this.fallback) return;
            }
            if (!action) return;
            this.down.add(code);
            this.h.emit({ t: e.timeStamp, type: 'down', action, source: `mouse:${e.button}` });
        } else if (this.down.delete(code) && action) {
            this.h.emit({ t: e.timeStamp, type: 'up', action, source: `mouse:${e.button}` });
        }
    }

    move(e) {
        if (!this.h.isPlaying()) return;
        // without pointer lock the view follows the cursor while it is over the game
        if (!this.locked && !(this.fallback && e.target === this.canvas)) return;
        const dx = e.movementX || 0, dy = e.movementY || 0;
        if (!dx && !dy) return;
        this.h.emit({ t: e.timeStamp, type: 'look', dx, dy });
    }

    /** Forgets what is held (the input pipeline releases it through its own reset). */
    reset() {
        this.down.clear();
    }
}
