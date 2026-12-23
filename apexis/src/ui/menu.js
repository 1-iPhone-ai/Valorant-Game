// Menus that work with mouse, keyboard and gamepad alike.
//
// A screen is {id, title, subtitle, className, hint, items, onBack, guardMs, startAtTop}: activation
// is ignored for guardMs after opening, and startAtTop keeps a long panel at its top. Items:
//   {kind: 'button', label, run, primary, disabled}
//   {kind: 'toggle', label, get, set}
//   {kind: 'range', label, get, set, min, max, step, format}
//   {kind: 'choice', label, get, set, options: [[value, label]]}
//   {kind: 'binding', label, get, capture}
//   {kind: 'heading' | 'note', text}       (text may be a function; a sticky note stays in view)
//   {kind: 'table', rows: [[cell, ...]]}   (rows may be a function)

export class Menu {
    constructor({ doc, win, root, scope, sound }) {
        this.doc = doc;
        this.win = win;
        this.root = root;
        this.sound = sound || (() => {});
        this.screen = null;
        this.openedAt = 0;
        this.focusable = [];
        this.index = 0;
        scope.listen(win, 'keydown', (e) => this.key(e));
        // a button also clicks on Space release; the keydown above already handled it
        scope.listen(win, 'keyup', (e) => { if (this.screen && e.code === 'Space') e.preventDefault(); });
    }

    get isOpen() { return !!this.screen; }

    open(screen) {
        const keepIndex = this.screen && this.screen.id === screen.id ? this.index : null;
        this.screen = screen;
        this.openedAt = this.win.performance.now();
        this.root.hidden = false;
        this.render();
        const preferred = this.focusable.findIndex((f) => f.item.primary);
        this.focus(keepIndex ?? Math.max(0, preferred));
        if (screen.startAtTop && keepIndex === null) this.scroll(-Infinity);
    }

    /** Scrolls a panel too tall for the window. */
    scroll(pixels) {
        const panel = this.screen && this.root.querySelector('.panel');
        if (panel) panel.scrollTop = Math.max(0, panel.scrollTop + pixels);
    }

    close() {
        this.screen = null;
        this.root.hidden = true;
        this.root.textContent = '';
        this.focusable = [];
        this.doc.body.classList.remove('menu-open');
    }

    render() {
        const { doc } = this;
        const screen = this.screen;
        this.root.textContent = '';
        this.root.className = screen.className || '';
        const panel = this.element('div', 'panel');
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', screen.title);
        this.root.appendChild(panel);
        if (screen.kicker) panel.appendChild(this.element('p', 'kicker', screen.kicker));
        panel.appendChild(this.element('h1', '', screen.title));
        if (screen.subtitle) panel.appendChild(this.element('p', 'subtitle', screen.subtitle));
        const list = this.element('div', 'items');
        panel.appendChild(list);
        this.focusable = [];
        this.updaters = [];
        for (const item of screen.items) list.appendChild(this.renderItem(item));
        if (screen.hint) {
            const hint = panel.appendChild(this.element('p', 'hint'));
            // prompts follow the device in use, which can change while the screen is open
            const fill = () => { hint.textContent = typeof screen.hint === 'function' ? screen.hint() : screen.hint; };
            fill();
            this.updaters.push(fill);
        }
        doc.body.classList.add('menu-open');
    }

    element(tag, className, text) {
        const el = this.doc.createElement(tag);
        if (className) el.className = className;
        if (text !== undefined) el.textContent = text;
        return el;
    }

    renderItem(item) {
        const text = () => (typeof item.text === 'function' ? item.text() : item.text);
        if (item.kind === 'heading') return this.element('h2', '', text());
        if (item.kind === 'note') {
            const note = this.element('p', item.sticky ? 'note sticky' : 'note', text());
            this.updaters.push(() => { note.textContent = text(); });
            return note;
        }
        if (item.kind === 'table') {
            const table = this.element('table', '');
            const fill = () => {
                table.textContent = '';
                const rows = typeof item.rows === 'function' ? item.rows() : item.rows;
                for (const row of rows) {
                    const tr = table.appendChild(this.element('tr', ''));
                    for (const cell of row) tr.appendChild(this.element('td', '', String(cell)));
                }
            };
            fill();
            this.updaters.push(fill);
            return table;
        }

        const button = this.element('button', `item ${item.kind}${item.primary ? ' primary' : ''}`);
        button.type = 'button';
        button.disabled = !!item.disabled;
        button.appendChild(this.element('span', 'label', item.label));
        if (item.kind !== 'button') {
            const value = this.element('span', 'value');
            const adjustable = item.kind === 'range' || item.kind === 'choice';
            if (adjustable) value.appendChild(this.element('span', 'step', '‹')).dataset.step = '-1';
            const output = value.appendChild(this.element('span', 'output'));
            if (adjustable) value.appendChild(this.element('span', 'step', '›')).dataset.step = '1';
            button.appendChild(value);
            const update = () => { output.textContent = this.describe(item); };
            update();
            this.updaters.push(update);
        }
        const position = this.focusable.length;
        button.addEventListener('click', (e) => {
            this.focus(position); // Enter then acts on what is highlighted, even after an ignored click
            const step = e.target && e.target.dataset && e.target.dataset.step;
            if (step) this.adjust(item, Number(step));
            else this.activate();
        });
        button.addEventListener('focus', () => { this.index = position; });
        this.focusable.push({ item, button });
        return button;
    }

    describe(item) {
        if (item.kind === 'toggle') return item.get() ? 'On' : 'Off';
        if (item.kind === 'range') return item.format ? item.format(item.get()) : String(item.get());
        if (item.kind === 'choice') {
            const found = item.options.find(([v]) => v === item.get());
            return found ? found[1] : String(item.get());
        }
        return item.get();
    }

    refresh() {
        if (!this.screen) return;
        for (const update of this.updaters) update();
    }

    focus(index) {
        const n = this.focusable.length;
        if (!n) return;
        this.index = ((index % n) + n) % n;
        const { button } = this.focusable[this.index];
        button.focus({ preventScroll: true });
        button.scrollIntoView({ block: 'nearest' });
        this.focusable.forEach((f, i) => f.button.classList.toggle('focused', i === this.index));
    }

    navigate(direction) {
        if (!this.screen) return;
        if (direction === 'up' || direction === 'down') {
            let next = this.index;
            const step = direction === 'up' ? -1 : 1;
            for (let i = 0; i < this.focusable.length; i++) {
                next = (next + step + this.focusable.length) % this.focusable.length;
                if (!this.focusable[next].button.disabled) break;
            }
            this.focus(next);
            this.sound('ui');
            return;
        }
        const current = this.focusable[this.index];
        if (current) this.adjust(current.item, direction === 'left' ? -1 : 1);
    }

    adjust(item, direction) {
        if (item.kind === 'range') {
            const step = item.step || 1;
            const value = Math.min(item.max, Math.max(item.min, Math.round((item.get() + direction * step) / step) * step));
            item.set(Math.round(value * 1000) / 1000);
        } else if (item.kind === 'choice') {
            const i = item.options.findIndex(([v]) => v === item.get());
            item.set(item.options[(i + direction + item.options.length) % item.options.length][0]);
        } else if (item.kind === 'toggle') {
            item.set(!item.get());
        } else return;
        this.sound('ui');
        this.refresh();
        this.focus(this.index);
    }

    activate() {
        if (!this.screen) return;
        if (this.screen.guardMs && this.win.performance.now() - this.openedAt < this.screen.guardMs) return;
        const current = this.focusable[this.index];
        if (!current || current.button.disabled) return;
        const { item } = current;
        this.sound('ui');
        if (item.kind === 'button') item.run();
        else if (item.kind === 'binding') item.capture();
        else if (item.kind === 'toggle' || item.kind === 'choice') this.adjust(item, 1);
    }

    back() {
        if (this.screen && this.screen.onBack) {
            this.sound('ui');
            this.screen.onBack();
        }
    }

    key(e) {
        if (!this.screen || e.defaultPrevented) return;
        const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
        if (map[e.code]) {
            e.preventDefault();
            this.navigate(map[e.code]);
        } else if (e.code === 'Tab') {
            e.preventDefault();
            this.navigate(e.shiftKey ? 'up' : 'down');
        } else if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
            e.preventDefault();
            if (!e.repeat) this.activate();
        } else if (e.code === 'Escape' || e.code === 'Backspace' || e.code === 'KeyP') {
            e.preventDefault();
            if (!e.repeat) this.back();
        }
    }
}
