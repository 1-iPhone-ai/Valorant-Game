// Heads-up display (DOM). Writes to the page only when a value changes.

import { wrapAngle } from '../../src/core/math.js';

const clock = (seconds) => {
    const s = Math.max(0, Math.ceil(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export class Hud {
    constructor(doc, root) {
        this.doc = doc;
        this.root = root;
        this.cache = new Map();
        this.timers = { hit: 0, banner: 0, toast: 0, damage: 0 };
        this.damageYaw = 0; // world direction the last hit came from
        root.textContent = '';
        const make = (className, parent = root, tag = 'div') => {
            const el = doc.createElement(tag);
            el.className = className;
            parent.appendChild(el);
            return el;
        };
        this.vignette = make('vignette');
        this.crosshair = make('crosshair');
        for (const side of ['t', 'b', 'l', 'r', 'dot']) make(side, this.crosshair, 'i');
        this.hitmarker = make('hitmarker');
        for (let i = 0; i < 4; i++) make('', this.hitmarker, 'i');
        this.damage = make('damage');
        make('arc', this.damage, 'i');
        const top = make('top');
        this.kills = make('kills', top);
        this.timer = make('timer', top);
        this.score = make('score', top);
        const health = make('health');
        make('label', health, 'span').textContent = 'Health';
        this.healthBar = make('fill', make('bar', health), 'i');
        this.healthValue = make('value', health, 'b');
        const ammo = make('ammo');
        this.ammoValue = make('value', ammo, 'b');
        this.ammoMax = make('max', ammo, 'span');
        this.weapon = make('weapon', ammo, 'small');
        const reload = make('reload', ammo);
        this.reloadBar = make('', reload, 'i');
        this.reload = reload;
        const stealth = make('stealth');
        this.stealthState = make('state', stealth, 'b');
        const gem = make('light', stealth);
        this.lightBar = make('', gem, 'i');
        stealth.hidden = true;
        this.stealth = stealth;
        this.prompt = make('prompt');
        this.banner = make('banner');
        this.toast = make('toast', doc.body); // outside the HUD, so notices also show over menus
        this.perf = make('perf', root, 'pre');
        this.perf.hidden = true;
    }

    set(key, value, apply) {
        if (this.cache.get(key) === value) return;
        this.cache.set(key, value);
        apply(value);
    }

    text(key, element, value) {
        this.set(key, value, (v) => { element.textContent = v; });
    }

    update(model, dt) {
        this.text('health', this.healthValue, String(Math.ceil(model.health)));
        this.set('healthBar', Math.round(model.health / model.maxHealth * 100), (v) => { this.healthBar.style.width = `${v}%`; });
        this.set('low', model.health <= 35, (v) => this.vignette.classList.toggle('low', v));
        this.text('ammo', this.ammoValue, String(model.ammo));
        this.text('ammoMax', this.ammoMax, `/ ${model.magazine}`);
        this.text('weapon', this.weapon, model.weaponName);
        this.set('ammoLow', model.ammo <= Math.ceil(model.magazine * 0.2), (v) => this.ammoValue.classList.toggle('low', v));
        this.set('reload', model.reload === null ? -1 : Math.round(model.reload * 100), (v) => {
            this.reload.hidden = v < 0;
            this.reloadBar.style.width = `${Math.max(0, v)}%`;
        });
        this.text('kills', this.kills, `${model.targets || 'Targets'} ${model.kills} / ${model.killsToWin}`);
        this.set('stealthOn', !!model.stealth, (v) => { this.stealth.hidden = !v; });
        if (model.stealth) {
            const words = { unseen: 'Unseen', noticed: 'Noticed', alert: 'Spotted' };
            this.set('stealth', model.stealth.state, (v) => { this.stealth.dataset.state = v; this.stealthState.textContent = words[v]; });
            this.set('light', Math.round(model.stealth.light * 20), (v) => { this.lightBar.style.width = `${v * 5}%`; });
        }
        this.text('timer', this.timer, clock(model.timeLeft));
        this.set('urgent', model.timeLeft <= 15, (v) => this.timer.classList.toggle('low', v));
        this.text('score', this.score, `Score ${model.score}`);
        this.set('gap', Math.round(model.crosshairGap), (v) => this.crosshair.style.setProperty('--gap', `${v}px`));
        this.set('crosshair', Math.round((1 - model.ads) * 10) / 10, (v) => { this.crosshair.style.opacity = v; });
        this.text('prompt', this.prompt, model.prompt);
        if (this.timers.damage > 0) {
            // the arc keeps pointing at the shooter while the player turns (yaw grows to the left)
            const turn = -wrapAngle(this.damageYaw - model.viewYaw) * 180 / Math.PI;
            this.set('damageTurn', Math.round(turn), (v) => { this.damage.style.transform = `rotate(${v}deg)`; });
        }

        for (const key of ['hit', 'banner', 'damage']) this.timers[key] = Math.max(0, this.timers[key] - dt);
        this.set('hitOn', this.timers.hit > 0, (v) => this.hitmarker.classList.toggle('on', v));
        this.set('bannerOn', this.timers.banner > 0, (v) => this.banner.classList.toggle('on', v));
        this.set('damageOn', this.timers.damage > 0, (v) => this.damage.classList.toggle('on', v));
    }

    /** Notices show on any screen, so they age every frame, drill or not. */
    tick(dt) {
        this.timers.toast = Math.max(0, this.timers.toast - dt);
        this.set('toastOn', this.timers.toast > 0, (v) => this.toast.classList.toggle('on', v));
    }

    hit(kind) {
        this.timers.hit = kind === 'kill' ? 0.35 : 0.14;
        this.cache.delete('hitOn');
        this.hitmarker.dataset.kind = kind;
    }

    /** `yaw`: the world direction toward what hit the player. */
    damageFrom(yaw) {
        this.timers.damage = 0.9;
        this.damageYaw = yaw;
        this.cache.delete('damageTurn');
    }

    showBanner(text, seconds = 1.6) {
        this.timers.banner = seconds;
        this.banner.textContent = text;
    }

    showToast(text, seconds = 3) {
        this.timers.toast = seconds;
        this.toast.textContent = text;
    }

    setPerf(text) {
        this.perf.hidden = !text;
        if (text) this.perf.textContent = text;
    }

    reset() {
        this.timers = { hit: 0, banner: 0, toast: this.timers.toast, damage: 0 };
        this.cache.clear();
        this.hitmarker.classList.remove('on');
        this.banner.classList.remove('on');
        this.damage.classList.remove('on');
    }
}
