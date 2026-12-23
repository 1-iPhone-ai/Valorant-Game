// Synthesised sound through the Web Audio API: no audio files. Positional sounds go through a
// PannerNode; sounds behind cover are muffled. Everything is a no-op when audio is unavailable.

const SURFACE_TONE = { concrete: 1500, wood: 900, metal: 2800, armor: 3200 };

export class AudioEngine {
    constructor(win, { volume = 0.7 } = {}) {
        this.win = win;
        this.Context = win.AudioContext || win.webkitAudioContext || null;
        this.ctx = null;
        this.volume = volume;
        this.error = this.Context ? null : 'this browser has no Web Audio';
        this.live = 0; // sources currently playing
        this.played = 0;
        this.seed = 12345;
        this.room = 0; // how much the listener's surroundings echo, 0..1
    }

    get available() { return !!this.Context && !this.error; }
    get running() { return !!this.ctx && this.ctx.state === 'running'; }

    /** Call from a user gesture: browsers only start audio after one. */
    unlock() {
        if (!this.available) return false;
        try {
            if (!this.ctx) this.build();
            if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        } catch (error) {
            this.error = error.message;
            return false;
        }
        return true;
    }

    build() {
        const ctx = new this.Context();
        this.ctx = ctx;
        this.master = ctx.createGain();
        this.master.gain.value = this.volume;
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -8;
        this.master.connect(limiter);
        limiter.connect(ctx.destination);
        const seconds = 1;
        this.noise = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
        const data = this.noise.getChannelData(0);
        let x = this.seed;
        for (let i = 0; i < data.length; i++) {
            x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
            data[i] = (x / 4294967296) * 2 - 1;
        }
        // a short echo for indoor spaces: a synthesised decaying response, fed by a send
        if (ctx.createConvolver) {
            const length = Math.floor(ctx.sampleRate * 0.7);
            const response = ctx.createBuffer(2, length, ctx.sampleRate);
            for (let c = 0; c < 2; c++) {
                const side = response.getChannelData(c);
                for (let i = 0; i < length; i++) side[i] = data[(i + c * 7919) % data.length] * Math.pow(1 - i / length, 2.6);
            }
            const convolver = ctx.createConvolver();
            convolver.buffer = response;
            this.send = ctx.createGain();
            this.send.gain.value = this.room;
            this.send.connect(convolver);
            convolver.connect(this.master);
        }
    }

    /** How much sounds echo where the listener is (0 in the open, about 0.5 in a small room). */
    setRoom(level) {
        if (level === this.room) return;
        this.room = level;
        if (this.send) this.send.gain.setTargetAtTime(level, this.ctx.currentTime, 0.08);
    }

    setVolume(volume) {
        this.volume = volume;
        if (this.master) this.master.gain.value = volume;
    }

    setListener(position, forward) {
        if (!this.running) return;
        const l = this.ctx.listener;
        const t = this.ctx.currentTime;
        if (l.positionX) {
            l.positionX.setValueAtTime(position.x, t); l.positionY.setValueAtTime(position.y, t); l.positionZ.setValueAtTime(position.z, t);
            l.forwardX.setValueAtTime(forward.x, t); l.forwardY.setValueAtTime(forward.y, t); l.forwardZ.setValueAtTime(forward.z, t);
            l.upX.setValueAtTime(0, t); l.upY.setValueAtTime(1, t); l.upZ.setValueAtTime(0, t);
        } else if (l.setPosition) {
            l.setPosition(position.x, position.y, position.z);
            l.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
        }
    }

    /** Output node for one sound: direct, or positioned in the world (optionally occluded). */
    output(position, occluded, gain) {
        const ctx = this.ctx;
        const volume = ctx.createGain();
        volume.gain.value = gain * (occluded ? 0.55 : 1);
        let tail = volume;
        if (occluded) {
            const filter = ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 800;
            volume.connect(filter);
            tail = filter;
        }
        if (position) {
            const panner = ctx.createPanner();
            panner.panningModel = 'HRTF';
            panner.distanceModel = 'inverse';
            panner.refDistance = 4;
            panner.rolloffFactor = 0.9;
            if (panner.positionX) {
                panner.positionX.value = position.x; panner.positionY.value = position.y; panner.positionZ.value = position.z;
            } else panner.setPosition(position.x, position.y, position.z);
            tail.connect(panner);
            tail = panner;
        }
        tail.connect(this.master);
        if (this.send) tail.connect(this.send);
        return volume;
    }

    start(source, when, duration) {
        this.live++;
        this.played++;
        source.onended = () => { this.live--; source.disconnect(); };
        source.start(when);
        source.stop(when + duration);
    }

    noiseBurst(out, { at = 0, duration = 0.1, type = 'lowpass', frequency = 2000, q = 0.8, gain = 1 }) {
        const ctx = this.ctx, when = ctx.currentTime + at;
        const source = ctx.createBufferSource();
        source.buffer = this.noise;
        source.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        filter.Q.value = q;
        const envelope = ctx.createGain();
        envelope.gain.setValueAtTime(gain, when);
        envelope.gain.exponentialRampToValueAtTime(0.001, when + duration);
        source.connect(filter);
        filter.connect(envelope);
        envelope.connect(out);
        this.start(source, when, duration + 0.01);
    }

    tone(out, { at = 0, duration = 0.1, frequency = 440, to = null, type = 'sine', gain = 0.3 }) {
        const ctx = this.ctx, when = ctx.currentTime + at;
        const source = ctx.createOscillator();
        source.type = type;
        source.frequency.setValueAtTime(frequency, when);
        if (to) source.frequency.exponentialRampToValueAtTime(to, when + duration);
        const envelope = ctx.createGain();
        envelope.gain.setValueAtTime(gain, when);
        envelope.gain.exponentialRampToValueAtTime(0.001, when + duration);
        source.connect(envelope);
        envelope.connect(out);
        this.start(source, when, duration + 0.01);
    }

    /** name: a key of SOUNDS. options: {position, gain, occluded, surface, quiet} */
    play(name, { position = null, gain = 1, occluded = false, surface = 'concrete', quiet = false } = {}) {
        if (!this.running || this.live > 64) return;
        const sound = SOUNDS[name];
        if (!sound) return;
        const out = this.output(position, occluded, gain * (quiet ? 0.35 : 1));
        sound(this, out, surface);
    }

    suspend() { if (this.running) this.ctx.suspend().catch(() => {}); }
    resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); }

    destroy() {
        if (this.ctx && this.ctx.state !== 'closed') this.ctx.close().catch(() => {});
        this.ctx = null;
        this.send = null;
    }
}

const SOUNDS = {
    shot: (a, out) => {
        a.noiseBurst(out, { duration: 0.03, type: 'highpass', frequency: 2500, gain: 0.55 });
        a.noiseBurst(out, { duration: 0.19, frequency: 2200, gain: 0.75 });
        a.tone(out, { duration: 0.13, frequency: 130, to: 45, type: 'triangle', gain: 0.8 });
    },
    enemyShot: (a, out) => {
        a.noiseBurst(out, { duration: 0.2, type: 'bandpass', frequency: 1100, q: 0.6, gain: 1.2 });
        a.tone(out, { duration: 0.16, frequency: 95, to: 40, type: 'triangle', gain: 0.9 });
    },
    step: (a, out, surface) => a.noiseBurst(out, { duration: 0.07, frequency: SURFACE_TONE[surface] || 1500, gain: 0.22 }),
    jump: (a, out) => a.noiseBurst(out, { duration: 0.06, frequency: 900, gain: 0.14 }),
    land: (a, out) => a.noiseBurst(out, { duration: 0.12, frequency: 600, gain: 0.45 }),
    impact: (a, out, surface) => a.noiseBurst(out, { duration: 0.08, type: 'bandpass', frequency: SURFACE_TONE[surface] || 1500, q: 1.4, gain: 0.6 }),
    reloadStart: (a, out) => {
        a.noiseBurst(out, { duration: 0.025, type: 'highpass', frequency: 3000, gain: 0.3 });
        a.noiseBurst(out, { at: 0.18, duration: 0.05, type: 'bandpass', frequency: 1200, gain: 0.4 });
    },
    reloadCommit: (a, out) => {
        a.tone(out, { duration: 0.05, frequency: 240, to: 160, type: 'square', gain: 0.12 });
        a.noiseBurst(out, { duration: 0.04, type: 'bandpass', frequency: 2200, gain: 0.45 });
    },
    reloadDone: (a, out) => a.noiseBurst(out, { duration: 0.035, type: 'bandpass', frequency: 3200, q: 2, gain: 0.4 }),
    dryFire: (a, out) => a.noiseBurst(out, { duration: 0.018, type: 'highpass', frequency: 4000, gain: 0.35 }),
    hit: (a, out) => a.tone(out, { duration: 0.05, frequency: 1500, type: 'square', gain: 0.09 }),
    head: (a, out) => {
        a.tone(out, { duration: 0.12, frequency: 2300, gain: 0.22 });
        a.tone(out, { at: 0.01, duration: 0.09, frequency: 3450, gain: 0.12 });
    },
    kill: (a, out) => {
        a.tone(out, { duration: 0.09, frequency: 660, gain: 0.2 });
        a.tone(out, { at: 0.08, duration: 0.14, frequency: 990, gain: 0.2 });
    },
    hurt: (a, out) => {
        a.tone(out, { duration: 0.2, frequency: 90, to: 55, type: 'sawtooth', gain: 0.35 });
        a.noiseBurst(out, { duration: 0.1, frequency: 500, gain: 0.5 });
    },
    win: (a, out) => [523, 659, 784, 1047].forEach((f, i) => a.tone(out, { at: i * 0.11, duration: 0.28, frequency: f, type: 'triangle', gain: 0.22 })),
    lose: (a, out) => [392, 330, 262].forEach((f, i) => a.tone(out, { at: i * 0.16, duration: 0.34, frequency: f, type: 'triangle', gain: 0.22 })),
    ui: (a, out) => a.tone(out, { duration: 0.035, frequency: 880, gain: 0.06 }),
    shout: (a, out) => {
        a.tone(out, { duration: 0.14, frequency: 420, to: 560, type: 'sawtooth', gain: 0.22 });
        a.tone(out, { at: 0.17, duration: 0.2, frequency: 520, to: 330, type: 'sawtooth', gain: 0.22 });
    },
    thud: (a, out) => {
        a.tone(out, { duration: 0.18, frequency: 180, to: 90, type: 'triangle', gain: 0.5 });
        a.noiseBurst(out, { duration: 0.09, type: 'bandpass', frequency: 700, q: 1.2, gain: 0.6 });
    },
};
