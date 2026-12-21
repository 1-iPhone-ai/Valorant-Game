'use strict';
// V2.3 agent sound (WP10; design 12, 17.1). One boot on Ascent, bots frozen (the last subtest moves to Icebox and Split
// for their rope decks). The AudioContext's node creation is spied (every oscillator, filter, buffer source, gain and
// panner the game makes, with its scheduled values and its connections), and V23.audio's own trace says which recipe
// made each voice. It checks:
//  - boot: no AudioContext and no shared buffer before the first user gesture, and no V2.3 event (motif, sting, bot
//    cue, atShared, a trial, a preview with no user activation) makes one; the gesture listeners are the activation
//    events (a touch pointerdown waits for its pointerup); identity off at a gesture builds nothing (V2.2's timing);
//    the gesture builds the context and the noise and reverb buffers (V23.audio.prebuild) with no draw from the game's
//    Math.random stream; soundEnabled off at the first gesture waits for the next;
//  - palettes, from what the engine plays: every full look's resolved sound field equals its design family's
//    reference vector field by field; the resolved full-look palettes are pairwise distinct and same-role ones differ
//    in wave or interval set; the 29 reference vectors (what the role batches copy) are too; every agent resolves to a
//    known family (a stub to its role default); each family's reference vector played through the engine
//    (state.trial) gives a 2-voice motif at <= 0.06 and a 3-voice sting, no detuned pair summing above its voice's gain,
//    and all 10 recipes; prints the motif table and the V23MATRIX 'sound palette distinct' cells, computed from the
//    resolved palettes (a stub shares its role default, so its cell is open until its role batch);
//  - Sage (glass) and Omen (void): their motif node graphs differ in wave, intervals and filter (reported), each
//    motif is 2 voices at gain <= 0.06; a real cast (castAbility) plays the ability's own method at t 0 and the motif at
//    the gesture's release key; the ultimate sting is 3 voices, also from a real ultimate;
//  - positional events: one gain and one HRTF panner per event (a bot's cast, windup and warning sting; the mortar's
//    sting placed at the hazard), the occlusion low-pass on the shared path; the warning sting is 300 ms in all (its
//    voices from the trace, and the envelopes the spy saw scheduled), also on a clock that moves 1 ms at every read (one
//    time base per event, M2); 'sig.<k>' driven by its kind string alone (the contract's kinds and agent mode's verbs)
//    is the warning sting; windup and cast of each of the 5 utility kinds play; a kind outside the contract's (a bad
//    event, an empty k, a windup or cast of another k, an arm other than 'arm.mortar') makes no node (M2);
//  - surface steps: a piece of each surface id (Ascent's concrete, stone, metal and wood piece tops: walls and roofs,
//    the mapping only) gives that enemyStep kind; the 0.3 m rule at the edge (0.25 m above or below a piece's top gives
//    the piece, 0.35 m above or below, or y 0 under the raised piece, the open floor); where Ascent's bots really walk (every open nav cell at y 0) the
//    open-floor rule answers; a box that is no map piece (a barrel) gives V2.2's step; open floor follows the player's
//    weather rule; the cache; footwear from the look, its tones kept on every surface; enemyStep(kind) makes one noise
//    call (filter and duration of the surface), its tones and one panner, with exactly 1 Math.random; enemyStep() makes
//    V2.2's nodes exactly, with 1 Math.random; neither touches the player's step counters; the live enemyAudio path
//    passes the kind; on Icebox's container deck (a rope deck: the piece tops a V2.2 bot reaches, botMechanics on) the
//    live path, with botMechanics._air walking the bot, gives metal steps with its footwear; Split's decks are metal
//    and concrete pieces (concrete while the open-floor rule would say snow), and a bot at y 0 under a deck's exit gets
//    the open floor, not the deck; the live enemyAudio path (H31.1) with a bot walking on an Ascent piece of each
//    surface passes that kind (one Math.random, one noise call, one panner a step), on a prop V2.2's step (its 7 nodes),
//    and sound off, enemy footsteps off, 3D audio off, Master volume 0 and Agent Identity off behave there as V2.2 (M2);
//  - step loudness (tests/tools/step-meter.js): each surface step against V2.2's enemy step, rendered offline 3 m ahead
//    through the HRTF panner and weighed A (perceived loudness, IEC 61672), K and unweighted: within 1 dB(A) with a
//    boot, within 2 dB(A) for every surface x footwear (unweighted RMS alone would hide a brighter, louder step);
//  - settings: soundEnabled off makes no node, enemyFootsteps off and the 22 m range make no step, positionalAudio off
//    makes no panner and leaves a bot cue's bus at unity (V2.2's level for positional sounds then), masterVolume scales
//    every voice, Agent Identity off silences the in-match layers (previews stay), headshotVolume still scales the dink
//    and no V2.3 voice joins it;
//  - previews: Sage's chime and Omen's tear and 10 plate clacks on a bus of their own (no reverb), the cast's own soundFX
//    methods inside V23.seeded, the bus ramped to 0 in 30 ms by the next preview or preview(null), soundFX._out honoured;
//  - no Math.random from any V2.3 sound; programs equal the warm-up watermark, no first-use stalls;
//  - a boot of its own (M2): the live bot cue path, WP8's classic windups, casts and mortar arming on a fixed 60 Hz sim
//    clock: the rusher's warning sting at its head before each throw, the cast layer at the throw, the armored bot's
//    windup voice, cast layer and arming sting at the hazard, one panner each, inside V23.seeded with no game-stream
//    draw; none with Agent Identity off.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');
const kit = require('./hifi-kit');
const meter = require('./tools/step-meter');

after(closeBrowser);

const ROLE = process.env.ROLE ? String(process.env.ROLE).toUpperCase() : null;
const matrix = (agent, column, ok, detail) => console.log('V23MATRIX ' + JSON.stringify({ agent, column, ok: !!ok, detail: detail === undefined ? '' : detail }));

// In the page before any game script: pointer lock stubbed (headless leaks), AudioContext constructions counted with
// their stacks, and the game's Math.random counted while a gesture's listeners run, by whether prebuild is on the stack
function init() {
    Element.prototype.requestPointerLock = function () {};
    document.exitPointerLock = function () {};
    const AC = window.AudioContext || window.webkitAudioContext;
    window.__ac = { n: 0, stacks: [] };
    if (AC) {
        const Wrapped = function () { window.__ac.n++; window.__ac.stacks.push(String(new Error().stack)); return new AC(...arguments); };
        Wrapped.prototype = AC.prototype;
        window.AudioContext = Wrapped;
        if (window.webkitAudioContext) window.webkitAudioContext = Wrapped;
    }
    window.__rnd = { armed: false, prebuild: 0, all: 0 };
    const real = Math.random;
    Math.random = function () {
        if (window.__rnd.armed) {
            window.__rnd.all++;
            if (/prebuild|_ensureReverb|_noise/.test(String(new Error().stack))) window.__rnd.prebuild++;
        }
        return real();
    };
    // armed before the game's own listeners (this one is registered first, in the capture phase), disarmed after them
    for (const t of ['pointerdown', 'pointerup', 'keydown', 'touchend']) window.addEventListener(t, () => { window.__rnd.armed = true; setTimeout(() => { window.__rnd.armed = false; }, 0); }, true);
}

test('agent sound: palettes, motifs, stings, positional cues, surface steps, previews and settings', { timeout: 600000 }, async (t) => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'medium', initScript: init });

    // ---- boot and the first gesture ------------------------------------------------------------------------------
    await t.test('nothing is built and no AudioContext is made before the first gesture; the gesture builds the buffers quietly', async () => {
        const before = await evaluate(() => ({ ac: __ac.n, ctx: !!soundFX.ctx, nb: !!soundFX._noiseBuffer, rv: soundFX._reverb, listening: V23.audio.state.listening, prebuilt: V23.audio.state.prebuilt, map: game.mapPreset,
            gestures: V23.audio.state.gestures, identity: V23.core.enabled() }));
        assert.equal(before.map, 'ascent');
        assert.equal(before.identity, true, 'Agent Identity on by default');
        assert.equal(before.ac, 0, 'no AudioContext at boot');
        assert.deepEqual([before.ctx, before.nb, before.rv], [false, false, null], 'no context, noise buffer or reverb at boot');
        assert.deepEqual([before.listening, before.prebuilt], [true, false], 'the gesture listeners wait');
        assert.deepEqual(before.gestures, ['pointerdown', 'pointerup', 'keydown', 'touchend'], 'the user-activation events (no touchstart)');
        // no V2.3 event makes a context: a motif, a sting, a bot's cues (WP8 sends them on its sim tick, with no gesture),
        // atShared, a trial, and a preview while the page holds no user activation (the harness's page.evaluate runs as a
        // user gesture, so for the preview the page's activation is stubbed off: no gesture, as on a showroom timer)
        const none = await evaluate(() => {
            const e = enemyObjects.find((x) => x.isActive && !x.hit), cc = characterController;
            V23.audio.motif('sage', 'c'); V23.audio.ultSting('omen');
            V23.audio.botCue(e, 'windup.smoke'); V23.audio.botCue(e, 'windup.flash'); V23.audio.botCue(e, 'arm.mortar', { x: cc.position.x, y: 0.07, z: cc.position.z });
            V23.audio.atShared(1, 1, 1, () => {}); V23.audio.state.trial(V23.audio.state.families.glass.v, 'motif', 'c');
            Object.defineProperty(navigator, 'userActivation', { configurable: true, get: () => ({ isActive: false, hasBeenActive: false }) });
            try { V23.audio.preview('sage', 'intro'); V23.audio.preview(null); } finally { delete navigator.userActivation; }
            return { ac: __ac.n, ctx: !!soundFX.ctx, events: V23.audio.state.stats.events, restored: typeof navigator.userActivation.isActive === 'boolean' && !Object.prototype.hasOwnProperty.call(navigator, 'userActivation') };
        });
        assert.deepEqual([none.ac, none.ctx, none.events], [0, false, 0], 'no V2.3 event makes an AudioContext (and none plays without one)');
        assert.ok(none.restored, 'navigator.userActivation restored');
        // a touch pointerdown is no activation (its pointerup is), nor is Escape: nothing is built
        const touch = await evaluate(() => {
            window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            return { ac: __ac.n, listening: V23.audio.state.listening, prebuilt: V23.audio.state.prebuilt };
        });
        assert.deepEqual(touch, { ac: 0, listening: true, prebuilt: false }, 'a touch pointerdown or Escape: no context, still listening');
        // Agent Identity off at a gesture: nothing is built (V2.2's timing: the context waits for V2.2's first sound). A
        // key that plays nothing (Shift: walk); a click in play would fire the rifle, whose gunshot makes the context in
        // V2.2 as well (probed: shoot > gunshot > noiseLayer > ensureContext in both builds)
        await evaluate(() => { game.userSettings.agentIdentity = 'off'; V23.core.applySettings(game.userSettings, 'agentIdentity'); });
        await page.keyboard.press('Shift');
        await frames(1);
        const idOff = await evaluate(() => ({ ac: __ac.n, ctx: !!soundFX.ctx, listening: V23.audio.state.listening, prebuilt: V23.audio.state.prebuilt }));
        await evaluate(() => { game.userSettings.agentIdentity = 'on'; V23.core.applySettings(game.userSettings, 'agentIdentity'); });
        assert.deepEqual(idOff, { ac: 0, ctx: false, listening: true, prebuilt: false }, 'identity off at the gesture: no context, still listening');
        // soundEnabled off at the first gesture: nothing is made, the listeners stay for the next one
        await evaluate(() => { game.soundEnabled = false; });
        await page.mouse.click(5, 5);
        await frames(1);
        const off = await evaluate(() => ({ ac: __ac.n, listening: V23.audio.state.listening, prebuilt: V23.audio.state.prebuilt }));
        assert.deepEqual(off, { ac: 0, listening: true, prebuilt: false }, 'sound off: no context, still listening');
        await evaluate(() => { game.soundEnabled = true; __rnd.all = 0; __rnd.prebuild = 0; });
        await page.mouse.click(5, 5);
        await frames(1);
        const after = await evaluate(() => ({ ac: __ac.n, fromPrebuild: /prebuild/.test(__ac.stacks[0] || ''), nb: !!soundFX._noiseBuffer, nbRate: soundFX._noiseBuffer && soundFX._noiseBuffer.sampleRate === soundFX.ctx.sampleRate,
            rv: !!(soundFX._reverb && soundFX._reverb.conv), listening: V23.audio.state.listening, prebuilt: V23.audio.state.prebuilt, rnd: Object.assign({}, __rnd) }));
        assert.equal(after.ac, 1, 'one AudioContext, at the gesture');
        assert.ok(after.fromPrebuild, 'made by V23.audio.prebuild');
        assert.deepEqual([after.nb, after.nbRate, after.rv], [true, true, true], 'the noise buffer and the reverb exist');
        assert.deepEqual([after.listening, after.prebuilt], [false, true], 'listeners removed once built');
        assert.equal(after.rnd.prebuild, 0, `no draw from the game's Math.random while the buffers were built (${after.rnd.all} draws by the game's own listeners)`);
    });

    // ---- the spy -------------------------------------------------------------------------------------------------
    await evaluate((SPOT) => {
        window.updateEnemies = () => {};
        try { tacticalEnhancements.toggleWingmanAI(false); } catch (e) {}
        tacticalDirector.setGameMode('range');
        window.updateEnemies = () => {};
        game.userSettings.infiniteAbilities = true;
        game.userSettings.infiniteUlt = true;
        window.__SPOT = SPOT;
        const ctx = window.__ctx = soundFX.ensureContext();
        const S = window.__spy = { on: true, nodes: [] };
        const M = ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setValueCurveAtTime', 'setTargetAtTime'];
        const wrapParam = (rec, name, p) => {
            const log = rec.p[name] = [];
            for (const m of M) { const o = p[m].bind(p); p[m] = function (v, a, b) { log.push([m, v && v.length !== undefined ? Math.max.apply(null, Array.from(v)) : v, a, b]); return o(v, a, b); }; }
        };
        const wrapNode = (kind, n) => {
            if (!S.on) return n;
            const rec = { kind, n, p: {}, to: [] };
            S.nodes.push(rec);
            const oc = n.connect.bind(n);
            n.connect = function (dst) { rec.to.push(dst); return oc.apply(null, arguments); };
            for (const k of ['frequency', 'gain', 'Q', 'detune']) if (n[k] instanceof AudioParam) wrapParam(rec, k, n[k]);
            return n;
        };
        for (const [m, kind] of [['createOscillator', 'osc'], ['createBiquadFilter', 'filter'], ['createBufferSource', 'noise'], ['createGain', 'gain'], ['createPanner', 'panner']]) {
            const o = ctx[m].bind(ctx);
            ctx[m] = function () { return wrapNode(kind, o()); };
        }
        const first = (log, m) => { const e = (log || []).find((x) => !m || x[0] === m); return e ? e[1] : undefined; };
        // the spied nodes since the last take, as plain data: kind, wave/type, start Hz, Q, peak gain, panner position, and
        // where each connects ('dest', another node's index, 'param' for an AudioParam, 'ext' for a node made earlier)
        window.__take = () => {
            const recs = S.nodes.slice();
            S.nodes.length = 0;
            const idx = new Map(recs.map((r, i) => [r.n, i]));
            return recs.map((r) => {
                const o = { k: r.kind };
                if (r.kind === 'osc') { o.type = r.n.type; const f = first(r.p.frequency, 'setValueAtTime'); o.f = +(f !== undefined ? f : r.n.frequency.value).toFixed(2); }
                if (r.kind === 'filter') { o.type = r.n.type; const f = first(r.p.frequency, 'setValueAtTime'); o.f = +(f !== undefined ? f : r.n.frequency.value).toFixed(1); o.q = +r.n.Q.value.toFixed(2); const e = first(r.p.frequency, 'exponentialRampToValueAtTime'); if (e !== undefined) o.f1 = +e.toFixed(1); }
                // a gain's peak: its scheduled values when it has automation (its .value still reads the default then), else .value
                if (r.kind === 'gain') { const log = (r.p.gain || []).filter((x) => x[0] !== 'exponentialRampToValueAtTime').map((x) => x[1]); o.peak = +(log.length ? Math.max.apply(null, log) : r.n.gain.value).toFixed(5); }
                if (r.kind === 'panner') o.pos = [r.n.positionX.value, r.n.positionY.value, r.n.positionZ.value].map((v) => +v.toFixed(3));
                o.to = r.to.map((d) => (d === ctx.destination ? 'dest' : idx.has(d) ? idx.get(d) : (d instanceof AudioParam ? 'param' : 'ext')));
                return o;
            });
        };
        // Math.random draws while fn runs
        window.__draws = (fn) => { const real = Math.random; let n = 0; Math.random = function () { n++; return real(); }; try { fn(); } finally { Math.random = real; } return n; };
        window.__bot = () => enemyObjects.find((x) => x.isActive && !x.hit);
        window.__identity = (on) => { game.userSettings.agentIdentity = on ? 'on' : 'off'; V23.core.applySettings(game.userSettings, 'agentIdentity'); };
        window.__lastTrace = (n) => V23.audio.state.trace.slice(-(n || 1));
        // no wall between by default (a deterministic graph); the occlusion check sets its own
        window.__occ = soundFX.isOccluded;
        soundFX.isOccluded = () => false;
        __take();
    }, kit.SPOT);

    // ---- palettes ------------------------------------------------------------------------------------------------
    await t.test('palettes from what the engine plays: full looks equal their family vector, distinct palettes, same-role pairs differ, every family through the engine', async () => {
        const r = await evaluate(() => {
            const F = V23.audio.state.families, out = { fam: [], pals: [], problems: [], trials: [] };
            const design = Object.keys(F).filter((k) => F[k].agent);
            out.design = design;
            out.recipes = V23.audio.state.recipes.slice();
            // the palette's sound fields (what a look carries and the engine reads), and a key for distinctness: those
            // fields and the family's recipes (two palettes with one key would play alike)
            const FIELDS = ['family', 'wave', 'base', 'intervals', 'noise', 'attack', 'tail', 'shimmer', 'sub', 'footwear'];
            const val = (x) => JSON.stringify(x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, k) => { o[k] = x[k]; return o; }, {}) : x);
            const key = (v, f) => FIELDS.filter((k) => k !== 'family').map((k) => val(v[k])).concat([f.motif.map((x) => x[0]).join('+'), f.sting.map((x) => x[0]).join('+'), f.cue[0]]).join('|');
            for (const k of design) {
                const f = F[k], def = AGENT_DEFS[f.agent];
                if (!def) { out.problems.push(k + ': no agent ' + f.agent); continue; }
                out.fam.push({ family: k, agent: f.agent, role: def.role, wave: f.v.wave, iv: f.v.intervals.join(' '), key: key(f.v, f) });
            }
            // every agent as the engine plays it: V23.audio.state.palette (the resolved look's sound field)
            for (const id of AGENT_ORDER) {
                const p = V23.audio.state.palette(id), fam = F[p.family], ref = design.find((k) => F[k].agent === id) || null;
                // a full look against its family's reference vector, field by field (the two copies cannot drift)
                const drift = (!p.stub && fam && fam.v) ? FIELDS.filter((k) => val(p[k]) !== val(fam.v[k])).map((k) => `${k} ${val(p[k])} vs ${val(fam.v[k])}`) : null;
                out.pals.push({ id, role: AGENT_DEFS[id].role, stub: p.stub, family: p.family, known: p.known, wave: p.wave, base: p.base, iv: p.intervals.join(' '),
                    noise: p.noise.type + ' ' + p.noise.f + ' Q' + p.noise.q, attack: p.attack, tail: p.tail, shimmer: p.shimmer, sub: p.sub, footwear: p.footwear,
                    motif: p.motif.join('+'), sting: p.sting.join('+'), cue: p.cue, roots: [p.roots.c, p.roots.q, p.roots.e].join(' / '), designFamily: ref,
                    hasV: !!(fam && fam.v), drift, key: fam ? key(p, fam) : null });
            }
            // each family's reference vector through the engine (state.trial), spied: the motif and the sting voices, and
            // every gain that mixes two oscillators (a detuned pair: its inputs' sum must stay at or under 1)
            for (const k of design) {
                __take();
                const m = V23.audio.state.trial(F[k].v, 'motif', 'c') || [];
                const gm = __take();
                const u = V23.audio.state.trial(F[k].v, 'ult') || [];
                const gu = __take();
                let mixes = 0, mixMax = 0;
                for (const g of [gm, gu]) g.forEach((n, i) => {
                    if (n.k !== 'gain') return;
                    const osc = g.filter((x) => x.k === 'osc' && x.to.includes(i)).length;
                    if (osc >= 2) { mixes++; mixMax = Math.max(mixMax, n.peak * osc); }
                });
                out.trials.push({ family: k, motif: m.map((v) => [v.r, v.gain]), ult: u.map((v) => [v.r, v.gain]), mixes, mixMax: +mixMax.toFixed(4),
                    recipes: m.concat(u).map((v) => v.r) });
            }
            return out;
        });
        // the reference table: 29 families, one per agent, pairwise distinct, same-role pairs differ in wave or intervals
        assert.equal(r.design.length, 29, '29 design families');
        assert.deepEqual(r.fam.map((x) => x.agent).sort(), await evaluate(() => AGENT_ORDER.slice().sort()), 'one family per AGENT_ORDER agent');
        assert.deepEqual(r.problems, []);
        assert.equal(r.recipes.length, 10);
        // the clashes in a set of palettes: the same key, or the same role with the same wave and interval set
        const distinct = (rows) => {
            const seen = new Map(), clash = [];
            for (const x of rows) { if (seen.has(x.key)) clash.push(`${seen.get(x.key)}=${x.name}`); else seen.set(x.key, x.name); }
            for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
                const a = rows[i], b = rows[j];
                if (a.role === b.role && a.wave === b.wave && a.iv === b.iv) clash.push(`${a.name}~${b.name}`);
            }
            return clash;
        };
        assert.deepEqual(distinct(r.fam.map((x) => ({ name: x.family, key: x.key, role: x.role, wave: x.wave, iv: x.iv }))), [], 'the 29 reference vectors: pairwise distinct, same-role pairs differ in wave or interval set');
        // what the game plays: every agent resolves; a stub to its role default; a full look to its design family, with
        // its sound field equal to the family's reference vector field by field
        const roleFam = { DUELIST: 'duelist', INITIATOR: 'initiator', CONTROLLER: 'controller', SENTINEL: 'sentinel' };
        for (const p of r.pals) {
            assert.ok(p.known, `${p.id}: a known family (${p.family})`);
            if (p.stub) assert.equal(p.family, roleFam[p.role], `${p.id}: a stub plays its role default`);
            else {
                assert.equal(p.family, p.designFamily, `${p.id}: a full look names its design family`);
                assert.ok(p.hasV, `${p.id}: its family has a reference vector`);
                assert.deepEqual(p.drift, [], `${p.id}: its resolved sound field equals the ${p.family} reference vector`);
            }
        }
        // the resolved full-look palettes: pairwise distinct, same-role ones differ in wave or interval set
        const rows = r.pals.map((p) => ({ name: p.id, key: p.key, role: p.role, wave: p.wave, iv: p.iv, stub: p.stub }));
        const full = rows.filter((x) => !x.stub);
        assert.ok(full.length >= 2, `full looks: ${full.map((x) => x.name).join(', ')}`);
        assert.deepEqual(distinct(full), [], 'resolved full-look palettes: pairwise distinct, same-role pairs differ in wave or interval set');
        // every family's reference vector through the engine: the motif 2 voices at <= 0.06, the sting 3 at <= 0.08, no
        // detuned pair above its voice's gain, all 10 recipes played
        const played = new Set();
        let mixes = 0;
        for (const tr of r.trials) {
            assert.equal(tr.motif.length, 2, `${tr.family}: a 2-voice motif`);
            for (const v of tr.motif) assert.ok(v[1] <= 0.06 + 1e-9, `${tr.family}: motif voice ${v[0]} gain ${v[1]} <= 0.06`);
            assert.equal(tr.ult.length, 3, `${tr.family}: a 3-voice sting`);
            for (const v of tr.ult) assert.ok(v[1] <= 0.08 + 1e-9, `${tr.family}: sting voice ${v[0]} gain ${v[1]} <= 0.08`);
            assert.ok(tr.mixMax <= 1 + 1e-9, `${tr.family}: a detuned pair sums to ${tr.mixMax} (<= 1, so the voice peaks at its gain)`);
            mixes += tr.mixes;
            tr.recipes.forEach((x) => played.add(x));
        }
        assert.ok(mixes >= 3, `detuned pairs exercised (${mixes})`);
        // the windup recipe is the family's cue (one per family); the motif and sting cover the rest
        const cues = await evaluate(() => Object.values(V23.audio.state.families).filter((f) => f.agent).map((f) => f.cue[0]));
        cues.forEach((x) => played.add(x));
        assert.deepEqual([...played].sort(), r.recipes.slice().sort(), 'every one of the 10 recipes is played');
        // V23MATRIX, computed from the resolved palettes of all 29 agents: distinct when no other agent's palette has its
        // key and no same-role agent shares its wave and interval set (and a full look equals its family vector); a stub
        // shares its role default with the other stubs of its role, so its cell stays open until its role batch
        const pals = r.pals.filter((x) => !ROLE || x.role === ROLE);
        console.log('# MOTIF agent | role | stub | family | wave | base | intervals | noise | attack | tail | shimmer | sub | footwear | motif | sting | windup | roots c/q/e | design family');
        for (const p of pals) {
            console.log(`# MOTIF ${p.id} | ${p.role} | ${p.stub ? 'stub (role default)' : 'full'} | ${p.family} | ${p.wave} | ${p.base} | ${p.iv} | ${p.noise} | ${p.attack} | ${p.tail} | ${p.shimmer} | ${p.sub} | ${p.footwear} | ${p.motif} | ${p.sting} | ${p.cue} | ${p.roots} | ${p.designFamily}`);
            const me = rows.find((x) => x.name === p.id), clash = [];
            for (const o of rows) if (o.name !== p.id && (o.key === me.key || (o.role === me.role && o.wave === me.wave && o.iv === me.iv))) clash.push(o.name);
            const ok = clash.length === 0 && (p.stub || (p.drift && p.drift.length === 0));
            matrix(p.id, 'sound palette distinct', ok, `${p.family} ${p.wave} ${p.base} Hz [${p.iv}]` + (clash.length ? `; shares wave and intervals with ${clash.slice(0, 4).join(', ')}${clash.length > 4 ? ' and ' + (clash.length - 4) + ' more' : ''}` : '') +
                (p.stub ? ` (role default until its role batch; its design family ${p.designFamily} is ready)` : ''));
        }
        console.log('# FAMILIES ' + r.fam.map((x) => `${x.family}(${x.agent}) ${x.wave} [${x.iv}]`).join('; '));
        console.log('# TRIALS ' + r.trials.map((x) => `${x.family}: ${x.motif.map((v) => v[0]).join('+')} / ${x.ult.map((v) => v[0]).join('+')}${x.mixes ? ' pair ' + x.mixMax : ''}`).join('; '));
    });

    // ---- Sage and Omen: motif graphs --------------------------------------------------------------------------------
    const motifGraph = (agent) => evaluate((agent) => {
        const out = { slots: {} };
        for (const s of ['c', 'q', 'e']) {
            __take();
            V23.audio.motif(agent, s);
            const g = __take(), tr = __lastTrace()[0];
            out.slots[s] = { g, trace: tr };
        }
        out.palette = V23.audio.state.palette(agent);
        return out;
    }, agent);
    await t.test("Sage's (glass) and Omen's (void) motif node graphs differ in wave, intervals and filter", async () => {
        const sage = await motifGraph('sage'), omen = await motifGraph('omen');
        const summary = (G) => {
            const waves = new Set(), filters = [], carriers = [];
            for (const s of ['c', 'q', 'e']) {
                const g = G.slots[s].g, tr = G.slots[s].trace;
                assert.equal(tr.ev, 'motif');
                assert.equal(tr.voices.length, 2, `${G.palette.agent}.${s}: 2 voices`);
                for (const v of tr.voices) assert.ok(v.gain <= 0.06 + 1e-9, `${G.palette.agent}.${s}: voice gain ${v.gain} <= 0.06`);
                for (const n of g) { if (n.k === 'osc') waves.add(n.type); if (n.k === 'filter') filters.push(`${n.type} ${n.f} Q${n.q}`); }
                // the first voice's root, spied: the oscillator whose start frequency is the trace's root (an FM carrier, not its modulator)
                const root = tr.voices.find((v) => v.f);
                const osc = g.find((n) => n.k === 'osc' && Math.abs(n.f - (root ? Math.min(18000, root.f) : -1)) < 0.05);
                assert.ok(osc, `${G.palette.agent}.${s}: an oscillator at the root ${root && root.f}`);
                carriers.push(osc.f);
                // every voice ends on the destination (2D)
                assert.ok(g.some((n) => n.to.includes('dest')), `${G.palette.agent}.${s}: routed to the destination`);
                assert.equal(g.filter((n) => n.k === 'panner').length, 0, `${G.palette.agent}.${s}: 2D, no panner`);
            }
            const semis = carriers.map((f) => Math.round(12 * Math.log2(f / carriers[0])));
            return { waves: [...waves].sort(), filters: [...new Set(filters)].sort(), carriers, semis };
        };
        const a = summary(sage), b = summary(omen);
        console.log('# GRAPH sage (glass): waves ' + a.waves.join(',') + ' | roots ' + a.carriers.join(' / ') + ' Hz | intervals ' + a.semis.join(' ') + ' | filters ' + a.filters.join('; '));
        console.log('# GRAPH omen (void): waves ' + b.waves.join(',') + ' | roots ' + b.carriers.join(' / ') + ' Hz | intervals ' + b.semis.join(' ') + ' | filters ' + b.filters.join('; '));
        assert.deepEqual(a.semis, [0, 7, 12], 'Sage plays her intervals [0, 7, 12]');
        assert.deepEqual(b.semis, [0, 6, 13], 'Omen plays his intervals [0, 6, 13]');
        assert.ok(a.waves.includes('sine') && !a.waves.includes('sawtooth'), 'Sage: sine voices');
        assert.ok(b.waves.includes('sawtooth'), 'Omen: a sawtooth voice');
        assert.notDeepEqual(a.waves, b.waves, 'the waves differ');
        assert.notDeepEqual(a.semis, b.semis, 'the intervals differ');
        assert.ok(a.filters.some((f) => /^bandpass 4200 Q6$/.test(f)), 'Sage: her bandpass 4200 Hz Q 6 (glass)');
        assert.ok(b.filters.some((f) => /^lowpass/.test(f)) && !b.filters.some((f) => /^bandpass/.test(f)), 'Omen: low-pass filters (void)');
        assert.equal(a.filters.filter((f) => b.filters.includes(f)).length, 0, 'no filter in common');
        assert.equal(a.carriers[0], 660);
        assert.equal(b.carriers[0], 110);
    });

    await t.test('a real cast: the ability\'s own sound at t 0, the motif at the gesture release key; the ultimate sting', async () => {
        for (const agent of ['sage', 'omen']) {
            // castFX runs on the real clock and SwiftShader frames here take longer than a cast clip, so the viewmodel is
            // stepped on a fake clock at 16 ms (as agent-casts does): vmAnim.end -> castFX.apply -> V23.fp's pose, whose
            // release key calls V23.audio.motif
            const got = await evaluate(([agent]) => {
                __identity(true);
                agentSystem.selectAgent(agent);
                switchWeapon('rifle');
                const cc = characterController;
                cc.position.set(__SPOT[0], __SPOT[1], __SPOT[2]); cc.prevSimPosition.copy(cc.position);
                camera.position.copy(cc.position); camera.rotation.set(-0.3, 0, 0, 'YXZ');
                if (castFX.active) { castFX.active = null; castFX.hide(); }
                const row = V23.core.resolve(agent).previews.c.sound.calls[0][0];
                let own = 0;
                const orig = soundFX[row];
                soundFX[row] = function () { own++; return orig.apply(this, arguments); };
                const st = agentSystem.stateByAgent[agent].c; st.charges = st.maxCharges;
                const realNow = performance.now.bind(performance), m0 = V23.audio.state.stats.motifs;
                let fake = realNow() + 20000;
                performance.now = () => fake;
                const out = { row };
                try {
                    __take();
                    agentSystem.castAbility('c');
                    out.own = own; out.motifsAtCast = V23.audio.state.stats.motifs - m0; out.kind = castFX.active ? castFX.active.kind : null;
                    const model = game.weapons[game.activeWeapon].model;
                    let steps = 0, p = null;
                    while (steps < 200 && V23.audio.state.stats.motifs === m0 && castFX.active) {
                        fake += 16; vmAnim.begin(model); vmAnim.end(model, fake); steps++;
                        const cur = V23.fp.state.cur;
                        if (cur && cur.released && p === null) p = cur.releasedAt;
                    }
                    out.steps = steps; out.releasedAt = p; out.pr = V23.fp.state.cur ? V23.fp.state.cur.pr : null;
                    out.motifs = V23.audio.state.stats.motifs - m0;
                    const tr = V23.audio.state.trace.filter((e) => e.ev === 'motif' && e.agent === agent && e.slot === 'c');
                    out.trace = tr.length ? tr[tr.length - 1] : null;
                    out.g = __take();
                    // the rest of the clip plays out
                    while (steps < 400 && castFX.active) { fake += 16; vmAnim.begin(model); vmAnim.end(model, fake); steps++; }
                } finally { performance.now = realNow; soundFX[row] = orig; }
                return out;
            }, [agent]);
            assert.equal(got.kind, 'cast', `${agent}.c: a cast clip`);
            assert.equal(got.own, 1, `${agent}.c: the ability's own soundFX method (${got.row}) plays at the cast`);
            assert.equal(got.motifsAtCast, 0, `${agent}.c: no palette layer before the release key`);
            assert.equal(got.motifs, 1, `${agent}.c: one motif, at the release key (after ${got.steps} steps of 16 ms)`);
            assert.ok(got.trace && got.trace.voices.length === 2, `${agent}.c: 2 voices`);
            assert.ok(got.releasedAt >= 0.09 && got.releasedAt <= 0.2, `${agent}.c: at the release key (p ${got.releasedAt}, key ${got.pr})`);
            const pal = await evaluate((a) => V23.audio.state.palette(a), agent);
            const oscs = got.g.filter((n) => n.k === 'osc');
            assert.ok(oscs.some((n) => Math.abs(n.f - pal.roots.c) < 0.05), `${agent}.c: a spied oscillator at the family root ${pal.roots.c} Hz (${oscs.map((n) => n.type + ' ' + n.f).join(', ')})`);
            assert.ok(oscs.some((n) => n.type === pal.wave), `${agent}.c: the family wave ${pal.wave}`);
            console.log(`# CAST ${agent}.c: ${got.row} at the cast, then the motif ${got.trace.voices.map((v) => v.r + ' ' + v.wave + (v.f ? ' ' + v.f.toFixed(1) : '')).join(' + ')} at p ${got.releasedAt.toFixed(3)} (key ${got.pr.toFixed(3)})`);
            // the ultimate: the sting at activation (V23.fp.ultCue), 3 voices
            const u = await evaluate(([agent]) => {
                if (castFX.active) { castFX.active = null; castFX.hide(); }
                game.ultActiveUntil = 0; game.ultAgent = null; game.ultChargesLeft = 0;
                game.ultPoints = game.maxUltPoints;
                const s0 = V23.audio.state.stats.stings;
                __take();
                agentSystem.castAbility('x');
                const tr = V23.audio.state.trace.filter((e) => e.ev === 'ult' && e.agent === agent);
                const g = __take();
                game.ultActiveUntil = 0; game.ultAgent = null; game.ultChargesLeft = 0;
                if (castFX.active) { castFX.active = null; castFX.hide(); }
                return { stings: V23.audio.state.stats.stings - s0, voices: tr.length ? tr[tr.length - 1].voices : [], panners: g.filter((n) => n.k === 'panner').length };
            }, [agent]);
            assert.equal(u.stings, 1, `${agent}.x: one sting at activation`);
            assert.equal(u.voices.length, 3, `${agent}.x: 3 voices`);
            for (const v of u.voices) assert.ok(v.gain <= 0.08 + 1e-9, `${agent}.x: voice gain ${v.gain} <= 0.08`);
            console.log(`# ULT ${agent}: ${u.voices.map((v) => v.r + ' ' + v.wave + (v.f ? ' ' + v.f.toFixed(1) : '') + ' g' + v.gain.toFixed(3) + ' +' + v.at.toFixed(3) + 's').join(' | ')}`);
        }
    });

    // ---- positional events ---------------------------------------------------------------------------------------
    await t.test('positional events: one gain and one HRTF panner per event; the mortar sting at the hazard; occlusion on the shared path', async () => {
        const r = await evaluate(() => {
            __identity(true);
            const e = __bot(), out = {};
            const cc = characterController;
            e.mesh.position.set(cc.position.x + 6, 0, cc.position.z - 4);
            // V2.3 (E11, fix round; review 1): the warnings run on a context clock that moves on by one render quantum
            // (128 frames) at every read, as a loaded machine's clock can between two voices built in one task. Read once
            // per event (E11f), the span stays 0.3 s exactly; read per voice (before E11f), it widens by a quantum a voice on
            // every run, not only under load (the instance getter is removed after the event)
            const run = (kind, hz, tick) => {
                __take();
                const ctx = tick ? soundFX.ensureContext() : null;
                let reads = 0;
                if (ctx) { let t = ctx.currentTime; const q = 128 / ctx.sampleRate; Object.defineProperty(ctx, 'currentTime', { configurable: true, get() { reads++; t += q; return t; } }); }
                try { if (hz) V23.audio.botCue(e, kind, hz); else V23.audio.botCue(e, kind); } finally { if (ctx) delete ctx.currentTime; }
                // the event's schedule as the spy saw it: from the first gain automation to the last one's end (an
                // envelope's final ramp, or a curve's start plus its length), in context seconds
                let t0 = Infinity, t1 = -Infinity;
                for (const rec of __spy.nodes) if (rec.kind === 'gain') for (const x of (rec.p.gain || [])) {
                    if (typeof x[2] !== 'number') continue;
                    t0 = Math.min(t0, x[2]);
                    t1 = Math.max(t1, x[0] === 'setValueCurveAtTime' ? x[2] + x[3] : x[2]);
                }
                const g = __take(), tr = __lastTrace()[0];
                const panners = g.map((n, i) => [n, i]).filter((x) => x[0].k === 'panner');
                // the event's bus: the gain that connects to the panner (or to the occlusion filter in front of it)
                const voices = tr.voices.length;
                const envs = g.filter((n) => n.k === 'gain' && n.to.length && n.to.every((d) => typeof d === 'number' && g[d].k === 'gain' && g[d].to.some((x) => typeof x === 'number' && (g[x].k === 'panner' || g[x].k === 'filter'))));
                return { kind, ev: tr.ev, voices, panners: panners.length, pos: panners.length ? panners[0][0].pos : null, envOnBus: envs.length, dest: g.filter((n) => n.to.includes('dest')).map((n) => n.k), agent: tr.agent,
                    lens: tr.voices.map((v) => [+v.at.toFixed(4), +v.dur.toFixed(4)]), span: t1 > t0 ? +(t1 - t0).toFixed(4) : null, reads, tick: !!ctx };
            };
            out.cast = run('cast.smoke');
            out.windup = run('windup.smoke');
            out.warnFlash = run('windup.flash', null, true);
            const hz = { x: cc.position.x + 1.5, y: 0.07, z: cc.position.z - 1, type: 'mortar' };
            out.arm = run('arm.mortar', hz, true);
            out.hz = [hz.x, hz.y + 0.6, hz.z].map((v) => +v.toFixed(3));
            out.sig = run('sig.smokeChoke', null, true);
            // V2.3 (M2): a 'sig.<k>' is driven by its kind string alone (agent mode's verbs and the contract's kinds): each
            // the warning sting; a kind outside the contract's (below) makes no node and no event
            out.sigs = ['sig.flash', 'sig.smoke', 'sig.mortar', 'sig.sonar', 'sig.teleport', 'sig.flashPeek', 'sig.slowEntry', 'sig.constructor'].map((k) => run(k, null, true));   // V2.3 (M2 base): on ENG's moving clock too
            // every windup and cast of the contract's utility kinds plays (BOTUTIL's protocol: flash, sonar, mortar, smoke,
            // teleport): the windup voice (the flash's: the warning sting) and the 2-voice cast layer
            out.kinds = [];
            for (const u of ['flash', 'sonar', 'mortar', 'smoke', 'teleport']) for (const ev of ['windup', 'cast']) out.kinds.push(run(ev + '.' + u));
            // V2.3 (M2): the time base, deterministically: a currentTime that moves 1 ms at every read (a slow main thread:
            // the audio clock ticking while each voice is built). Every voice is scheduled from the one time base read at the
            // event's start, so each sting's envelopes still span exactly 0.3 s (a per-voice ctx.currentTime, the pre-M2
            // line, gives 0.302-0.311 s here on every run). The getter is the instance's own and is deleted after, so the
            // context's real clock is back for the rest of the test
            const actx = soundFX.ctx, clock = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'currentTime');
            let moved = 0;
            Object.defineProperty(actx, 'currentTime', { configurable: true, get() { moved += 0.001; return clock.get.call(this) + moved; } });
            out.slow = [];
            try {
                for (const k of ['windup.flash', 'arm.mortar', 'sig.smokeChoke', 'sig.flash', 'windup.flash', 'arm.mortar']) out.slow.push(k === 'arm.mortar' ? run(k, hz) : run(k));
            } finally { delete actx.currentTime; }
            out.slowReads = Math.round(moved * 1000);
            out.clockRestored = !Object.prototype.hasOwnProperty.call(actx, 'currentTime');
            out.unknown = {};
            // V2.3 (M2): beside a bad event or an empty k, a known event with a k outside its contract kinds: windup and cast
            // take only the utility kinds (own keys, so no prototype name), arm only 'mortar'
            for (const k of ['flash', 'ult.flash', 'boom.mortar', 'sig', 'sig.', '.flash', 'windup', 'constructor.flash', '',
                'cast.bogus', 'windup.slow', 'arm.smoke', 'arm.flash', 'arm.', 'windup.constructor', 'cast.toString', 'cast.flash.x']) {
                const ev0 = V23.audio.state.stats.events, u0 = V23.audio.state.stats.unknown;
                __take();
                V23.audio.botCue(e, k);
                out.unknown[k] = [__take().length, V23.audio.state.stats.events - ev0, V23.audio.state.stats.unknown - u0];
            }
            // a wall between: soundFX.at's low-pass sits once on the shared path, before the one panner
            soundFX.isOccluded = () => true;
            __take();
            V23.audio.botCue(e, 'cast.flash');
            const g = __take();
            soundFX.isOccluded = () => false;
            out.occluded = { lp: g.filter((n) => n.k === 'filter' && n.type === 'lowpass' && n.f === 650).length, panners: g.filter((n) => n.k === 'panner').length };
            out.agent = e.agentId;
            return out;
        });
        for (const k of ['cast', 'windup', 'warnFlash', 'arm', 'sig']) {
            const x = r[k];
            assert.equal(x.panners, 1, `${x.kind}: one panner`);
            assert.ok(x.voices >= 1, `${x.kind}: voices`);
            assert.equal(x.envOnBus, x.voices, `${x.kind}: every voice goes into the one bus`);
            assert.deepEqual(x.dest, ['panner'], `${x.kind}: only the panner reaches the destination`);
        }
        assert.equal(r.cast.voices, 2, 'a cast layer: 2 voices');
        assert.equal(r.windup.voices, 1, 'a windup: 1 voice');
        for (const x of r.sigs) {
            assert.equal(x.panners, 1, `${x.kind}: one panner`);
            assert.equal(x.envOnBus, x.voices, `${x.kind}: every voice goes into the one bus`);
            assert.deepEqual(x.dest, ['panner'], `${x.kind}: only the panner reaches the destination`);
        }
        for (const [k, v] of Object.entries(r.unknown)) assert.deepEqual(v, [0, 0, 1], `'${k}': not a contract kind: no node, no event (counted unknown)`);
        assert.equal(r.kinds.length, 10, 'windup and cast of the 5 utility kinds');
        for (const x of r.kinds) {
            const warn = x.kind === 'windup.flash', ev = x.kind.slice(0, x.kind.indexOf('.'));
            assert.deepEqual([x.ev, x.voices, x.panners], [warn ? 'warn' : ev, warn ? 3 : ev === 'cast' ? 2 : 1, 1], `${x.kind}: a contract kind plays (${warn ? 'the warning sting' : ev === 'cast' ? 'the 2-voice cast layer' : 'the 1-voice windup'}, one panner)`);
            assert.equal(x.envOnBus, x.voices, `${x.kind}: every voice goes into the one bus`);
        }
        // the deterministic time base: the clock moved at every read, and each sting still spans exactly 0.3 s
        assert.equal(r.clockRestored, true, 'the test clock is removed afterwards');
        assert.ok(r.slowReads >= r.slow.length, `the moving clock was read (${r.slowReads} reads for ${r.slow.length} stings)`);
        for (const x of r.slow) {
            assert.deepEqual([x.ev, x.voices, x.panners], ['warn', 3, 1], `${x.kind} on a moving clock: the 3-voice warning sting, one panner`);
            const ends = x.lens.map((v) => v[0] + v[1]);
            assert.ok(ends.every((t) => t <= 0.3 + 1e-6) && Math.abs(Math.max.apply(null, ends) - 0.3) < 1e-6, `${x.kind} on a moving clock: the sting ends at 0.3 s (${JSON.stringify(x.lens)})`);
            assert.ok(x.span !== null && Math.abs(x.span - 0.3) < 1e-6, `${x.kind} on a clock that moves 1 ms a read: the scheduled envelopes span exactly 0.3 s, from the event's one time base (${x.span})`);
        }
        for (const x of [r.warnFlash, r.arm, r.sig].concat(r.sigs)) {
            assert.equal(x.ev, 'warn', `${x.kind}: the warning sting`);
            assert.equal(x.voices, 3, `${x.kind}: 3 voices`);
            // 300 ms in all (design 12.3, open decision 7): every voice ends by 0.3 s and the last one at it, each at least
            // 0.2 s long; and the spied envelopes (what the context plays) span 0.3 s: exactly, whatever the machine's load,
            // since M2 schedules every voice of an event from one time base (WP10's S.base; ENG's E11f per-call t0 folded
            // into it at the M2 base merge). Before, each voice read ctx.currentTime, and a slow main thread stretched a
            // sting to 0.309 s (it was held to 0.3 s + 6 ms and still failed at load 15-19)
            const ends = x.lens.map((v) => v[0] + v[1]);
            assert.ok(ends.every((t) => t <= 0.3 + 1e-6) && Math.abs(Math.max.apply(null, ends) - 0.3) < 1e-6, `${x.kind}: the sting ends at 0.3 s (voices [at, dur] ${JSON.stringify(x.lens)})`);
            assert.ok(x.lens.every((v) => v[1] >= 0.2 && v[0] >= 0), `${x.kind}: each voice 0.2-0.3 s (${JSON.stringify(x.lens)})`);
            assert.ok(x.span !== null && x.span >= 0.29 && x.span <= 0.3 + 0.006, `${x.kind}: the scheduled envelopes span ${x.span} s (0.3 s)`);
            assert.ok(Math.abs(x.span - 0.3) < 1e-6, `${x.kind}: the scheduled envelopes span exactly 0.3 s from the event's one time base (${x.span})`);
            assert.ok(x.tick && x.reads >= 1, `${x.kind}: run on the moving clock (${x.reads} reads)`);
            assert.ok(x.span !== null && Math.abs(x.span - 0.3) <= 1e-4, `${x.kind}: the scheduled envelopes span ${x.span} s on a clock that moves at every read (0.3 s, from one clock reading)`);
        }
        assert.deepEqual(r.arm.pos, r.hz, 'the mortar sting is placed at the hazard');
        assert.deepEqual(r.occluded, { lp: 1, panners: 1 }, 'occluded: one low-pass and one panner for the event');
        console.log(`# CUES bot ${r.agent}: cast ${r.cast.voices} voices, windup ${r.windup.voices}, warnings ${r.warnFlash.voices}/${r.arm.voices}/${r.sig.voices}, sig.<k> ${r.sigs.map((x) => x.kind.slice(4) + ' ' + x.voices).join('/')}, windup/cast kinds ${r.kinds.map((x) => x.kind + ' ' + x.voices).join(' ')}, one panner each; unknown kinds ${Object.keys(r.unknown).length} silent; warning spans ${r.warnFlash.span}/${r.arm.span}/${r.sig.span} s (clock reads ${r.warnFlash.reads}/${r.arm.reads}/${r.sig.reads}, a quantum each), on a moving clock (${r.slowReads} reads) ${r.slow.map((x) => x.span).join('/')} s, voices [at, dur] ${JSON.stringify(r.warnFlash.lens)}`);
    });

    // ---- surface steps -------------------------------------------------------------------------------------------
    await t.test('surface steps: each surface id gives its kind, Ascent\'s walked floor is open floor, a prop gives V2.2\'s step, the weather rule, footwear kept; one Math.random per step', async () => {
        const r = await evaluate(() => {
            __identity(true);
            const e = __bot(), out = { found: {}, steps: {} }, agent0 = e.agentId;
            const want = { 1: 'concrete', 2: 'stone', 3: 'metal', 4: 'wood' };
            // the mapping: a piece of each surface id. Ascent has no piece top a bot reaches (bots walk at y 0 and the map
            // floor is no collision box; its low tops, 0.5-0.6 m, block the nav grid), so these are wall and roof tops: they
            // show the surf % 10 mapping and each surface's node graph, not a walked surface (the rope decks, last subtest)
            const under = (x, z, y) => collisionIndex.query(x, z, x, z, []).filter((rc) => x >= rc.minX && x <= rc.maxX && z >= rc.minZ && z <= rc.maxZ && Math.abs(rc.maxY - y) <= 0.3);
            for (const pc of mapPieces) {
                if (pc.shape !== 'box') continue;
                const id = pc.surf % 10;
                if (!want[id] || out.found[want[id]]) continue;
                const b = pc.bounds;
                if (b.max.x - b.min.x < 0.6 || b.max.z - b.min.z < 0.6) continue;
                const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, top = b.max.y, u = under(cx, cz, top);
                if (u.length !== 1 || u[0].owner !== pc) continue;
                out.found[want[id]] = [cx, top, cz];
            }
            // the 0.3 m rule at a piece's top (design 12.4): on a piece of each surface, a bot 0.25 m above or below its top
            // gets the piece, one 0.35 m above or below gets the open-floor rule, and one at y 0 under it (a raised piece:
            // its top far above the feet) gets the open-floor rule, not the piece. Snow is forced, so the open floor answers
            // 'snow' and cannot pass for a concrete piece. Spots are taken where, by the independent check (under), the
            // piece is the only box within 0.3 m at +-0.25 and no box is within 0.3 m at +-0.35 or at y 0
            const snowE = weatherSurf.uSnow.value;
            weatherSurf.uSnow.value = 1;
            out.edge = {};
            for (const pc of mapPieces) {
                if (pc.shape !== 'box') continue;
                const id = pc.surf % 10;
                if (!want[id] || out.edge[want[id]]) continue;
                const b = pc.bounds;
                if (b.max.x - b.min.x < 0.6 || b.max.z - b.min.z < 0.6 || b.max.y < 0.8) continue;
                const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, top = b.max.y;
                const only = (y) => { const u = under(cx, cz, y); return u.length === 1 && u[0].owner === pc; };
                if (!only(top + 0.25) || !only(top - 0.25) || under(cx, cz, top + 0.35).length || under(cx, cz, top - 0.35).length || under(cx, cz, 0).length) continue;
                const got = {};
                for (const [name, y] of [['+0.25', top + 0.25], ['-0.25', top - 0.25], ['+0.35', top + 0.35], ['-0.35', top - 0.35], ['y0', 0]]) {
                    e.mesh.position.set(cx, y, cz);
                    const k = V23.audio.surfAt(e);
                    got[name] = k === undefined ? 'undefined' : k === null ? 'null' : k.surf;
                }
                out.edge[want[id]] = { at: [+cx.toFixed(2), +top.toFixed(2), +cz.toFixed(2)], got };
            }
            weatherSurf.uSnow.value = snowE;
            // a step at p: the kind surfAt gives, then that step played inside soundFX.at, spied, with its Math.random draws
            const stepAt = (p) => {
                e.mesh.position.set(p[0], p[1], p[2]);
                const kind = V23.audio.surfAt(e);
                const s0 = [soundFX.stepsPlayed, soundFX.lastStep];
                __take();
                const draws = __draws(() => soundFX.at(p[0], p[1] + 0.1, p[2], () => soundFX.enemyStep(kind)));
                const g = __take();
                return { kind: kind === undefined ? 'undefined' : kind === null ? 'null' : kind, kindRef: kind, draws, g, counters: [soundFX.stepsPlayed, soundFX.lastStep], s0 };
            };
            for (const s of Object.keys(out.found)) out.steps[s] = stepAt(out.found[s]);
            out.same = Object.keys(out.steps).every((s) => out.steps[s].kindRef === V23.audio.state.step(s, out.steps[s].kindRef.foot));
            // where Ascent's bots really walk: every open nav cell's centre at y 0, with snow forced so the open-floor rule
            // answers 'snow' and a piece would still answer its own surface
            navGrid.ensure();
            const snow0 = weatherSurf.uSnow.value;
            weatherSurf.uSnow.value = 1;
            out.walk = {};
            for (let j = 0; j < navGrid.N; j++) for (let i = 0; i < navGrid.N; i++) {
                if (navGrid.blocked[j * navGrid.N + i]) continue;
                e.mesh.position.set(i - navGrid.EXT + 0.5, 0, j - navGrid.EXT + 0.5);
                const k = V23.audio.surfAt(e), key = k === undefined ? 'prop' : k === null ? 'null' : k.surf === 'snow' ? 'open floor' : 'piece ' + k.surf;
                out.walk[key] = (out.walk[key] || 0) + 1;
            }
            weatherSurf.uSnow.value = snow0;
            // footwear tones on every surface: all of the footwear's, then the surface's in the room left (3 in all)
            out.tones = [];
            const SS = V23.audio.state.surfSteps, FW = V23.audio.state.footwear;
            for (const sf of Object.keys(SS)) for (const fw of Object.keys(FW)) {
                const k = V23.audio.state.step(sf, fw), has = (t) => k.tones.some((x) => x.join() === t.join());
                out.tones.push({ sf, fw, n: k.tones.length, foot: FW[fw].every(has), surf: SS[sf].tones.slice(0, Math.max(0, 3 - FW[fw].length)).every(has), hz: k.tones.map((x) => x[0]) });
            }
            // a prop: a barrel's top (a collider whose owner is no map piece), or one made for the test
            let prop = (breakables.barrels || []).find((b) => b.rec && b.rec.indexed);
            let made = null;
            if (!prop) {
                made = createColliderRecord('static', null);
                const x = __SPOT[0] + 3, z = __SPOT[2] - 3;
                setColliderFromBox3(made, new THREE.Box3(new THREE.Vector3(x - 0.5, 0, z - 0.5), new THREE.Vector3(x + 0.5, 0.25, z + 0.5)), x, z);
                collisionIndex.insert(made);
                prop = { rec: made };
            }
            const pr = prop.rec;
            out.propKind = made ? 'test collider' : 'barrel';
            out.prop = stepAt([(pr.minX + pr.maxX) / 2, pr.maxY, (pr.minZ + pr.maxZ) / 2]);
            if (made) collisionIndex.remove(made);
            // open floor: a spot with no box under it, then the weather rule
            let open = null;
            for (let dx = 0; dx < 30 && !open; dx += 1.5) { const x = __SPOT[0] + dx, z = __SPOT[2] - 2; if (!under(x, z, 0).length) open = [x, 0, z]; }
            out.open = stepAt(open);
            weatherSurf.uSnow.value = 1;
            out.snow = V23.audio.surfAt(e).surf;
            weatherSurf.uSnow.value = 0; weatherSurf.uWet.value = 1;
            out.wet = V23.audio.surfAt(e).surf;
            weatherSurf.uWet.value = 0;
            // the cache: the same 0.5 m cell is not looked up again; another cell is
            const st0 = V23.audio.state.stats;
            V23.audio.surfAt(e); V23.audio.surfAt(e);
            const st1 = V23.audio.state.stats;
            e.mesh.position.x += 0.6;
            V23.audio.surfAt(e);
            const st2 = V23.audio.state.stats;
            out.cache = [st1.surfCached - st0.surfCached, st1.surfLookups - st0.surfLookups, st2.surfLookups - st1.surfLookups];
            // footwear from the look (brimstone's full look since the M2 merge)
            out.foot = {};
            for (const id of ['sage', 'omen', 'jett', 'brimstone']) { e.agentId = id; out.foot[id] = V23.audio.surfAt(e).foot; }
            e.agentId = agent0;
            // V2.2's step: enemyStep() with no kind, spied
            e.mesh.position.set(open[0], 0, open[2]);
            __take();
            out.v22draws = __draws(() => soundFX.at(open[0], 0.1, open[2], () => soundFX.enemyStep()));
            out.v22 = __take();
            out.v22counters = [soundFX.stepsPlayed, soundFX.lastStep];
            out.mm = game.userSettings.masterVolume / 100;
            for (const s of Object.keys(out.steps)) delete out.steps[s].kindRef;
            return out;
        });
        assert.deepEqual(Object.keys(r.found).sort(), ['concrete', 'metal', 'stone', 'wood'], 'Ascent has a piece top of each surface (the mapping)');
        // the 0.3 m rule at the edge: within 0.3 m of the top the piece, beyond it (and at y 0 under a raised piece) open floor
        assert.deepEqual(Object.keys(r.edge).sort(), ['concrete', 'metal', 'stone', 'wood'], `a piece of each surface for the edge cases (${JSON.stringify(r.edge)})`);
        for (const sf of Object.keys(r.edge)) {
            const x = r.edge[sf];
            assert.deepEqual(x.got, { '+0.25': sf, '-0.25': sf, '+0.35': 'snow', '-0.35': 'snow', y0: 'snow' }, `${sf} piece top ${x.at[1]} m at ${x.at[0]}, ${x.at[2]}: the piece within 0.3 m of the feet only`);
        }
        assert.ok(r.same, 'surfAt gives the same frozen recipe as state.step');
        // Ascent's walked floor: the open-floor rule (the common case for real enemy steps)
        const walked = Object.values(r.walk).reduce((a, b) => a + b, 0);
        assert.ok(walked > 1000, `open nav cells sampled (${walked})`);
        assert.ok((r.walk['open floor'] || 0) / walked >= 0.95, `the open-floor rule answers where bots walk: ${JSON.stringify(r.walk)}`);
        // footwear kept on every surface (the plate tick of a plated bot on metal too)
        for (const x of r.tones) {
            assert.ok(x.n <= 3, `${x.sf}/${x.fw}: at most 3 tones`);
            assert.ok(x.foot, `${x.sf}/${x.fw}: every footwear tone kept (${x.hz.join(', ')})`);
            assert.ok(x.surf, `${x.sf}/${x.fw}: the surface's first tones in the room left (${x.hz.join(', ')})`);
        }
        const mp = r.tones.find((x) => x.sf === 'metal' && x.fw === 'plated');
        assert.deepEqual(mp.hz, [410, 95, 2600], 'metal x plated: the metal ring, the heel and the plate tick');
        const checkStep = (label, s, surf) => {
            assert.equal(typeof s.kind, 'object', `${label}: a step kind`);
            assert.equal(s.kind.surf, surf, `${label}: kind ${s.kind.surf}`);
            assert.equal(s.draws, 1, `${label}: exactly one Math.random`);
            const noise = s.g.filter((n) => n.k === 'noise'), filt = s.g.filter((n) => n.k === 'filter'), osc = s.g.filter((n) => n.k === 'osc'), pan = s.g.filter((n) => n.k === 'panner');
            assert.equal(noise.length, 1, `${label}: one noise call`);
            assert.ok(filt.some((f) => f.type === s.kind.noise[1] && Math.abs(f.f - s.kind.noise[2]) < 0.5), `${label}: the surface's filter ${s.kind.noise[1]} ${s.kind.noise[2]}`);
            assert.equal(osc.length, s.kind.tones.length, `${label}: its ${s.kind.tones.length} tones`);
            assert.equal(pan.length, 1, `${label}: one panner for the step`);
            assert.deepEqual(s.counters, s.s0, `${label}: the player's step counters untouched`);
            // the noise voice's gain argument is 0.16 (V2.2's): its peak is 0.16 x Master volume
            const peaks = s.g.filter((n) => n.k === 'gain').map((n) => n.peak);
            assert.ok(peaks.some((p) => Math.abs(p - 0.16 * r.mm) < 1e-4), `${label}: the noise call's gain 0.16`);
        };
        for (const s of ['concrete', 'stone', 'metal', 'wood']) checkStep(s + ' piece', r.steps[s], s);
        checkStep('open floor', r.open, 'concrete');
        assert.equal(r.snow, 'snow');
        assert.equal(r.wet, 'wet');
        assert.equal(r.prop.kind, 'undefined', `a ${r.propKind}: undefined (V2.2's step)`);
        assert.equal(r.prop.draws, 1, 'the prop step: one Math.random');
        assert.deepEqual(r.cache, [2, 0, 1], 'cached per 0.5 m cell');
        // V2.3 (M2 integration): stub-era expectation updated: brimstone's merged look (final/controllers.js, WP15) gives
        // footwear 'heavy'; the stub's role default was 'soft'
        assert.deepEqual(r.foot, { sage: 'soft', omen: 'plated', jett: 'runner', brimstone: 'heavy' }, 'footwear from the look');
        // enemyStep(): V2.2's nodes exactly (playNoise(0.07, 0.16, 0, 520) and playTone(95, 55, 0.08, 'sine', 0.07, 0), each
        // through its own panner inside soundFX.at), one Math.random
        const v22 = r.v22.map((n) => [n.k, n.type || '', n.f !== undefined ? n.f : '', n.f1 !== undefined ? n.f1 : '', n.peak !== undefined ? +n.peak.toFixed(4) : ''].join(':'));
        const mm = r.mm;
        assert.deepEqual(v22, ['noise::::', 'filter:lowpass:520:120:', 'gain::::' + +(0.16 * mm).toFixed(4), 'panner::::', 'osc:sine:95::', 'gain::::' + +(0.07 * mm).toFixed(4), 'panner::::'], 'enemyStep(): V2.2\'s step');
        assert.equal(r.v22draws, 1, 'enemyStep(): one Math.random');
        assert.deepEqual(r.prop.g.map((n) => n.k), r.v22.map((n) => n.k), 'the prop step is V2.2\'s');
        console.log(`# STEPS piece tops (mapping) ${JSON.stringify(r.found)}; prop: ${r.propKind}; foot ${JSON.stringify(r.foot)}; Ascent's open nav cells at y 0: ${JSON.stringify(r.walk)}`);
        console.log(`# EDGE ${Object.keys(r.edge).map((k) => `${k} top ${r.edge[k].at[1]}: ${JSON.stringify(r.edge[k].got)}`).join('; ')}`);
        console.log('# STEPTONES ' + r.tones.map((x) => `${x.sf}/${x.fw} [${x.hz.join(' ')}]`).join('; '));
    });

    // ---- step loudness ---------------------------------------------------------------------------------------------
    await t.test("step loudness: every surface step is about as loud as V2.2's enemy step, A-weighted (perceived), not only in RMS", async () => {
        // tests/tools/step-meter.js: each step rendered offline 3 m ahead of a level listener through the HRTF panner, the
        // mean over 128 noise buffer offsets (each render with its own seeded noise buffer: the same table on every run; 8 renders of the game's page-load noise buffer moved a step by up to 1.5 dB between runs), weighed A (IEC 61672), K (BS.1770) and unweighted;
        // each render is made twice, a pass apart, and counted once two copies weigh the same (Chromium's offline HRTF panner
        // now and then renders one differently: on CI it left V2.2's step, the shared reference, 1.4 and 3.0 dB quieter in
        // some runs, every surface step unchanged), with the live context suspended meanwhile. V2.2's step is a low thud
        // (most of its energy below 500 Hz) and the surface steps are brighter, so equal RMS would sound louder: the check
        // is A-weighted. The game's frames are held meanwhile (each requestAnimationFrame callback kept and handed back
        // after): the renders need none, and SwiftShader's would take the CPU the offline audio rendering needs
        await evaluate(meter.install);
        const r = await page.evaluate(async () => {
            __identity(true);
            const raf = window.requestAnimationFrame, held = [];
            window.requestAnimationFrame = (cb) => { held.push(cb); return 0; };
            // the live context is suspended meanwhile: its audio thread then runs no HRTF panner next to the offline renders
            // (the HRTF database is shared per sample rate); resumed after
            const live = soundFX.ctx, wasRunning = !!live && live.state === 'running';
            const settle = (p) => Promise.race([p.catch(() => {}), new Promise((res) => setTimeout(res, 2000))]);
            if (wasRunning) await settle(live.suspend());
            const s0 = { renders: window.__meter.stats.renders, redone: window.__meter.stats.redone };
            const c0 = camera.position.clone();   // reported: how far the camera moved while the table was measured
            try {
                const M = window.__meter, n = 128, out = { rows: [] }, db = (x, ref) => +(10 * Math.log10(x / ref)).toFixed(2);
                const pairs = [];
                for (const sf of Object.keys(V23.audio.state.surfSteps)) for (const fw of Object.keys(V23.audio.state.footwear)) pairs.push([sf, fw]);
                const ref = await M.step(null, null, n);
                for (const [sf, fw] of pairs) {
                    const e = await M.step(sf, fw, n);
                    out.rows.push({ surf: sf, foot: fw, a: db(e.a, ref.a), k: db(e.k, ref.k), plain: db(e.plain, ref.plain) });
                }
                out.rate = soundFX.ctx.sampleRate;
                out.renders = window.__meter.stats.renders - s0.renders;
                out.redone = window.__meter.stats.redone - s0.redone;
                out.moved = +camera.position.distanceTo(c0).toFixed(3);
                return out;
            } finally {
                if (wasRunning) await settle(live.resume());
                window.requestAnimationFrame = raf; for (const cb of held) raf(cb);
            }
        });
        await frames(2);
        console.log(`# STEPLEVELS vs V2.2's enemy step at ${r.rate} Hz (${r.renders} renders, ${r.redone} whose two copies differed and were rendered again; the camera moved ${r.moved} m meanwhile), dB A / K / unweighted: ` + r.rows.map((x) => `${x.surf}/${x.foot} ${x.a} / ${x.k} / ${x.plain}`).join('; '));
        assert.equal(r.rows.length, 35, 'every surface x footwear step (7 x 5)');
        for (const x of r.rows) {
            assert.ok(Math.abs(x.a) <= 2, `${x.surf}/${x.foot}: ${x.a} dB(A) from V2.2's step (within 2)`);
            if (x.foot === 'boot') assert.ok(Math.abs(x.a) <= 1, `${x.surf}/boot: ${x.a} dB(A) from V2.2's step (within 1 with a boot)`);
        }
    });

    await t.test('the live path: enemyAudio passes the kind; enemyFootsteps off and beyond 22 m make no step', async () => {
        const r = await evaluate(() => {
            __identity(true);
            const e = __bot(), cc = characterController, args = [];
            const orig = soundFX.enemyStep;
            soundFX.enemyStep = function (k) { args.push(k === undefined ? 'undefined' : k === null ? 'null' : k.surf); return orig.call(this, k); };
            const walk = (dz) => {
                args.length = 0;
                e._stepX = undefined;
                e.mesh.position.set(cc.position.x - 3, 0, cc.position.z + dz);
                enemyAudio.update();
                for (let i = 0; i < 12; i++) { e.mesh.position.x += 0.6; enemyAudio.update(); }
                return args.slice();
            };
            const out = {};
            out.near = walk(-5);
            out.far = walk(-30);
            game.userSettings.enemyFootsteps = false;
            out.off = walk(-5);
            game.userSettings.enemyFootsteps = true;
            __identity(false);
            out.idOff = walk(-5);
            __identity(true);
            soundFX.enemyStep = orig;
            return out;
        });
        assert.ok(r.near.length >= 3, `steps within 22 m (${r.near.length})`);
        assert.ok(r.near.every((k) => k === 'concrete' || k === 'stone' || k === 'metal' || k === 'wood' || k === 'undefined'), `the kind passed: ${r.near.join(',')}`);
        assert.ok(r.near.includes('concrete'), 'open floor steps are concrete');
        assert.equal(r.far.length, 0, 'no step beyond 22 m');
        assert.equal(r.off.length, 0, 'enemyFootsteps off: no step');
        assert.ok(r.idOff.length >= 3 && r.idOff.every((k) => k === 'null'), 'identity off: V2.2\'s step (surfAt null)');
    });

    // ---- the live step path on Ascent's surface pieces (M2) ------------------------------------------------------------
    await t.test("the live path on Ascent's pieces: enemyAudio over a concrete, stone, metal and wood piece passes that kind, over a prop V2.2's step; one Math.random a step; settings off make no node", async () => {
        const r = await evaluate(() => {
            __identity(true);
            const e = __bot(), cc = characterController, out = { surf: {}, set: {} };
            const p0 = cc.position.clone(), e0 = e.mesh.position.clone(), agent0 = e.agentId;
            const want = { 1: 'concrete', 2: 'stone', 3: 'metal', 4: 'wood' };
            const under = (x, z, y) => collisionIndex.query(x, z, x, z, []).filter((rc) => x >= rc.minX && x <= rc.maxX && z >= rc.minZ && z <= rc.maxZ && Math.abs(rc.maxY - y) <= 0.3);
            // a spot on a box's top: two points 0.5 m apart along x (the bot walks between them), each with that box the
            // only one whose top is within 0.3 m of the feet (by the independent check above)
            const spotOn = (rec, owner) => {
                const cx = (rec.minX + rec.maxX) / 2, cz = (rec.minZ + rec.maxZ) / 2, y = rec.maxY, a = [cx - 0.25, cz], b = [cx + 0.25, cz];
                const only = (q) => { const u = under(q[0], q[1], y); return u.length === 1 && u[0].owner === owner; };
                return only(a) && only(b) ? { x: cx, z: cz, y, a, b } : null;
            };
            const spots = {};
            for (const pc of mapPieces) {
                if (pc.shape !== 'box') continue;
                const id = pc.surf % 10;
                if (!want[id] || spots[want[id]]) continue;
                const b = pc.bounds, box = { minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, maxY: b.max.y };
                if (box.maxX - box.minX < 0.6 || box.maxZ - box.minZ < 0.6) continue;
                const sp = spotOn(box, pc);
                if (sp) spots[want[id]] = sp;
            }
            // a prop: a collider whose owner is no map piece (a barrel when one is indexed, else one made for the test)
            let made = null, prop = (breakables.barrels || []).find((b) => b.rec && b.rec.indexed && spotOn(b.rec, b.rec.owner));
            if (!prop) {
                made = createColliderRecord('static', null);
                const x = __SPOT[0] + 3, z = __SPOT[2] - 3;
                setColliderFromBox3(made, new THREE.Box3(new THREE.Vector3(x - 0.5, 0, z - 0.5), new THREE.Vector3(x + 0.5, 0.25, z + 0.5)), x, z);
                collisionIndex.insert(made);
                prop = { rec: made };
            }
            out.propKind = made ? 'test collider' : 'barrel';
            spots.prop = spotOn(prop.rec, prop.rec.owner);
            // the live path (H31.1): enemyAudio.update for 16 moves of 0.5 m between the spot's two points (a step each
            // 1.7 m walked), the player 6 m away (inside the 22 m range); each enemyStep call's kind, the spied nodes and
            // the Math.random draws over the walk
            const orig = soundFX.enemyStep;
            let calls = null;
            soundFX.enemyStep = function (k) { if (calls) calls.push(k === undefined ? 'undefined' : k === null ? 'null' : k.surf); return orig.call(this, k); };
            const walk = (sp) => {
                calls = [];
                cc.position.set(sp.x + 6, p0.y, sp.z);
                e._stepX = undefined;
                e.mesh.position.set(sp.a[0], sp.y, sp.a[1]);
                __take();
                const draws = __draws(() => {
                    enemyAudio.update();
                    for (let i = 0; i < 16; i++) { const q = i % 2 ? sp.a : sp.b; e.mesh.position.set(q[0], sp.y, q[1]); enemyAudio.update(); }
                });
                const g = __take(), n = (k) => g.filter((x) => x.k === k).length;
                const res = { calls: calls.slice(), draws, nodes: g.length, panners: n('panner'), noise: n('noise'), osc: n('osc') };
                calls = null;
                return res;
            };
            try {
                out.found = Object.keys(spots).filter((k) => spots[k]);
                for (const k of out.found) out.surf[k] = walk(spots[k]);
                // the settings on the concrete piece (design 12.5): sound off, enemy footsteps off, 3D audio off, Master
                // volume 0; and Agent Identity off (V2.2's step)
                const sp = spots.concrete;
                if (sp) {
                    game.soundEnabled = false; out.set.soundOff = walk(sp); game.soundEnabled = true;
                    game.userSettings.enemyFootsteps = false; out.set.stepsOff = walk(sp); game.userSettings.enemyFootsteps = true;
                    game.userSettings.positionalAudio = false; out.set.pos3dOff = walk(sp); game.userSettings.positionalAudio = true;
                    const mv = game.userSettings.masterVolume;
                    game.userSettings.masterVolume = 0; out.set.mv0 = walk(sp); game.userSettings.masterVolume = mv;
                    __identity(false); out.set.idOff = walk(sp); __identity(true);
                }
            } finally {
                soundFX.enemyStep = orig;
                if (made) collisionIndex.remove(made);
                cc.position.copy(p0);
                e.mesh.position.copy(e0); e._stepX = undefined; e.agentId = agent0;
            }
            out.at = {};
            for (const k of out.found) out.at[k] = [+spots[k].x.toFixed(2), +spots[k].y.toFixed(2), +spots[k].z.toFixed(2)];
            return out;
        });
        assert.deepEqual(r.found.filter((k) => k !== 'prop').sort(), ['concrete', 'metal', 'stone', 'wood'], `a walkable spot on a piece of each surface (${JSON.stringify(r.at)})`);
        assert.ok(r.found.includes('prop'), `a spot on the ${r.propKind}`);
        for (const sf of ['concrete', 'stone', 'metal', 'wood']) {
            const w = r.surf[sf];
            assert.ok(w.calls.length >= 3, `${sf}: steps on the walk (${w.calls.length})`);
            assert.ok(w.calls.every((k) => k === sf), `${sf} piece: every live step passes the ${sf} kind (${w.calls.join(',')})`);
            assert.deepEqual([w.draws, w.noise, w.panners], [w.calls.length, w.calls.length, w.calls.length], `${sf}: one Math.random, one noise call and one panner a step`);
        }
        const pw = r.surf.prop;
        assert.ok(pw.calls.length >= 3 && pw.calls.every((k) => k === 'undefined'), `the ${r.propKind}: V2.2's step (kind undefined): ${pw.calls.join(',')}`);
        assert.deepEqual([pw.draws, pw.noise, pw.osc, pw.panners, pw.nodes], [1, 1, 1, 2, 7].map((m) => m * pw.calls.length), `the ${r.propKind}: V2.2's nodes a step (a noise, a tone, each with its panner) and one Math.random`);
        const S = r.set, n = r.surf.concrete.calls.length;
        assert.deepEqual([S.soundOff.calls.length, S.soundOff.nodes, S.soundOff.draws], [0, 0, 0], 'soundEnabled off: no step, no node, no draw');
        assert.deepEqual([S.stepsOff.calls.length, S.stepsOff.nodes, S.stepsOff.draws], [0, 0, 0], 'enemyFootsteps off: no step, no node, no draw');
        assert.equal(S.pos3dOff.calls.length, n, 'positionalAudio off: the steps still play');
        assert.ok(S.pos3dOff.calls.every((k) => k === 'concrete') && S.pos3dOff.nodes > 0, 'positionalAudio off: the concrete kind, its nodes');
        assert.deepEqual([S.pos3dOff.panners, S.pos3dOff.draws], [0, n], 'positionalAudio off: no panner; one Math.random a step');
        assert.deepEqual([S.mv0.calls.length, S.mv0.nodes, S.mv0.draws], [n, 0, 0], 'masterVolume 0: the steps are called, no node and no draw (V2.2 returns before its draw too)');
        assert.ok(S.idOff.calls.length === n && S.idOff.calls.every((k) => k === 'null'), 'identity off: surfAt null, V2.2\'s step');
        assert.deepEqual([S.idOff.draws, S.idOff.noise, S.idOff.osc, S.idOff.panners, S.idOff.nodes], [1, 1, 1, 2, 7].map((m) => m * n), 'identity off: V2.2\'s nodes and one Math.random a step');
        console.log(`# LIVESTEPS ${['concrete', 'stone', 'metal', 'wood', 'prop'].map((k) => `${k} at [${r.at[k].join(' ')}]: ${r.surf[k].calls.length} steps ${r.surf[k].calls[0]}, ${r.surf[k].nodes} nodes, ${r.surf[k].panners} panners, ${r.surf[k].draws} draws`).join('; ')}`);
    });

    // ---- settings ------------------------------------------------------------------------------------------------
    await t.test('settings: soundEnabled, masterVolume, positionalAudio, Agent Identity and headshotVolume', async () => {
        const r = await evaluate(() => {
            __identity(true);
            const e = __bot(), out = {}, cc = characterController;
            e.mesh.position.set(cc.position.x + 12, 0, cc.position.z - 9);
            const desc = V23.audio.surfAt(e);
            const all = () => {
                V23.audio.motif('sage', 'c'); V23.audio.ultSting('omen');
                V23.audio.botCue(e, 'cast.flash'); V23.audio.botCue(e, 'windup.flash'); V23.audio.botCue(e, 'arm.mortar', { x: cc.position.x, y: 0.07, z: cc.position.z });
                V23.audio.preview('sage', 'intro'); V23.audio.preview(null);
                V23.audio.atShared(1, 1, 1, () => soundFX.playTone(440, 440, 0.1, 'sine', 0.05, 0));
                soundFX.at(e.mesh.position.x, 0.1, e.mesh.position.z, () => soundFX.enemyStep(desc));
            };
            // sound off: ensureContext is null, so no node at all
            game.soundEnabled = false;
            __take();
            all();
            out.soundOff = __take().length;
            game.soundEnabled = true;
            // Master volume scales every V2.3 voice
            const peaks = () => { __take(); V23.audio.motif('sage', 'c'); return __lastTrace()[0].voices.map((v) => v.gain); };
            const mv = game.userSettings.masterVolume;
            game.userSettings.masterVolume = 100; out.full = peaks();
            game.userSettings.masterVolume = 50; out.half = peaks();
            game.userSettings.masterVolume = 0;
            __take();
            out.zeroDraws = __draws(() => soundFX.at(e.mesh.position.x, 0.1, e.mesh.position.z, () => soundFX.enemyStep(desc)));
            V23.audio.motif('sage', 'c');
            out.zero = __take().length;
            game.userSettings.masterVolume = mv;
            // 3D audio off: no panner, and the cue's bus stays at unity (soundFX.at plays straight: V2.2's level for its
            // positional sounds, the same bot's gunshot and steps, then)
            game.userSettings.positionalAudio = false;
            __take();
            V23.audio.botCue(e, 'cast.flash');
            const g = __take();
            soundFX.at(e.mesh.position.x, 0.1, e.mesh.position.z, () => soundFX.enemyStep(desc));
            const gs = __take();
            out.pos3dOff = { panners: g.concat(gs).filter((n) => n.k === 'panner').length, busPeak: g.filter((n) => n.k === 'gain' && n.to.includes('dest')).map((n) => n.peak), stepNodes: gs.length };
            game.userSettings.positionalAudio = true;
            out.dist = Math.hypot(e.mesh.position.x - camera.position.x, 1.3 - camera.position.y, e.mesh.position.z - camera.position.z);
            // Agent Identity off: no in-match layer; the showroom previews still play
            __identity(false);
            __take();
            V23.audio.motif('sage', 'c'); V23.audio.ultSting('sage'); V23.audio.botCue(e, 'cast.flash'); V23.audio.botCue(e, 'windup.flash');
            out.idOff = __take().length;
            out.idOffSurf = V23.audio.surfAt(e);
            V23.audio.preview('omen', 'c');
            out.idOffPreview = __take().length;
            V23.audio.preview(null);
            __identity(true);
            // headshotVolume: V2.2's dink scales; no V2.3 voice joins it
            const hv = game.userSettings.headshotVolume, n0 = V23.audio.state.trace.length, ev0 = V23.audio.state.stats.events;
            game.userSettings.headshotVolume = 50;
            __take();
            soundFX.headshotDink();
            out.dink = __take().filter((n) => n.k === 'gain').map((n) => n.peak);
            game.userSettings.headshotVolume = hv;
            out.dinkEvents = V23.audio.state.stats.events - ev0;
            out.mv = mv / 100;
            return out;
        });
        assert.equal(r.soundOff, 0, 'soundEnabled off: no node');
        assert.equal(r.full.length, 2);
        r.full.forEach((g, i) => assert.ok(Math.abs(r.half[i] - g * 0.5) < 1e-6, `masterVolume 50 halves voice ${i} (${g} -> ${r.half[i]})`));
        assert.equal(r.zero, 0, 'masterVolume 0: no node');
        assert.equal(r.zeroDraws, 0, 'masterVolume 0: no draw (V2.2\'s step draws none there either)');
        assert.equal(r.pos3dOff.panners, 0, 'positionalAudio off: no panner');
        assert.ok(r.pos3dOff.stepNodes > 0, 'positionalAudio off: the step still plays');
        assert.equal(r.pos3dOff.busPeak.length, 1, 'positionalAudio off: one bus reaches the destination');
        assert.equal(r.pos3dOff.busPeak[0], 1, `positionalAudio off: the cue's bus at unity, as V2.2's positional sounds then (the bot ${r.dist.toFixed(1)} m away)`);
        assert.equal(r.idOff, 0, 'identity off: no motif, sting or bot cue');
        assert.equal(r.idOffSurf, null, 'identity off: surfAt null (V2.2\'s step)');
        assert.ok(r.idOffPreview > 0, 'identity off: previews still play');
        assert.deepEqual(r.dink.map((p) => +p.toFixed(4)), [+(0.15 * 0.5 * r.mv).toFixed(4), +(0.10 * 0.5 * r.mv).toFixed(4)], 'headshotVolume scales the dink');
        assert.equal(r.dinkEvents, 0, 'no V2.3 voice on a headshot');
    });

    // ---- previews ------------------------------------------------------------------------------------------------
    await t.test("previews: Sage's chime, Omen's tear and plate clacks, the cast's own methods, a bus of their own ramped to 0 in 30 ms", async () => {
        const r = await evaluate(() => {
            __identity(true);
            const out = {};
            const one = (agent, slot) => {
                __take();
                V23.audio.preview(agent, slot);
                const g = __take(), tr = __lastTrace()[0];
                const bus = g.findIndex((n) => n.k === 'gain' && n.to.includes('dest'));
                return { voices: tr.voices, ev: tr.ev, dest: g.filter((n) => n.to.includes('dest')).length, ext: g.filter((n) => n.to.includes('ext')).length, bus, toBus: g.filter((n) => n.to.includes(bus)).length, panners: g.filter((n) => n.k === 'panner').length };
            };
            out.sage = one('sage', 'intro');
            out.omen = one('omen', 'intro');
            // the next preview (or preview(null)) ramps the last bus to 0 in 30 ms
            const S = __spy;
            __take();
            V23.audio.preview('omen', 'clack');
            const nodes = S.nodes.slice(), bus = nodes.find((n) => n.kind === 'gain' && n.to.includes(__ctx.destination));
            __take();
            V23.audio.preview(null);
            const log = (bus && bus.p.gain) || [], set = log.find((x) => x[0] === 'setValueAtTime');
            out.fade = log.filter((x) => x[0] === 'linearRampToValueAtTime').map((x) => [x[1], +(x[2] - (set ? set[2] : 0)).toFixed(3)]);
            // the cast's own soundFX methods (PREVIEW_SOUNDS) inside V23.seeded, on the bus
            const calls = [];
            const wrap = (m) => { const o = soundFX[m]; soundFX[m] = function () { calls.push([m, typeof soundFX._rand === 'function', !!soundFX._out]); return o.apply(this, arguments); }; return () => { soundFX[m] = o; }; };
            const un = [wrap('ult'), wrap('omenTeleport')];
            out.omenX = one('omen', 'x');
            un.forEach((f) => f());
            out.calls = calls;
            // the showroom's own bus in soundFX._out: the preview's bus feeds it
            const show = __ctx.createGain();
            show.connect(__ctx.destination);
            __take();
            soundFX._out = show;
            V23.audio.preview('sage', 'c');
            const g = __take();
            soundFX._out = null;
            out.showBus = g.filter((n) => n.k === 'gain' && n.to.includes('ext')).length;
            V23.audio.preview(null);
            return out;
        });
        const chime = r.sage.voices.filter((v) => v.r === 'fmBell' && Math.abs(v.f - 1320) < 0.01 && Math.abs(v.at - 1.0) < 1e-6);
        assert.equal(chime.length, 1, "Sage's intro: the glass chime (FM bell at 1320 Hz) at 1.0 s");
        assert.ok(r.sage.voices.some((v) => v.r === 'swell' && v.at < 0.2), "Sage's intro: the shards gather");
        assert.equal(r.omen.voices.filter((v) => v.r === 'clickTrain').length, 10, "Omen's intro: 10 plate clacks");
        const clacks = r.omen.voices.filter((v) => v.r === 'clickTrain').map((v) => v.at);
        assert.ok(clacks.every((a, i) => i === 0 || Math.abs(a - clacks[i - 1] - 0.06) < 1e-6), 'the clacks 60 ms apart');
        assert.ok(r.omen.voices.some((v) => v.r === 'noiseSweep' && v.at === 0 && v.filter[0] === 'lowpass'), "Omen's intro: the rift tear");
        for (const k of ['sage', 'omen', 'omenX']) {
            assert.equal(r[k].dest, 1, `${k}: only the preview's bus reaches the destination`);
            assert.equal(r[k].ext, 0, `${k}: no voice reaches the shared reverb`);
            assert.equal(r[k].panners, 0, `${k}: 2D`);
            assert.ok(r[k].toBus >= r[k].voices.length, `${k}: every voice on the bus`);
        }
        assert.deepEqual(r.fade, [[0, 0.03]], 'the last bus ramps to 0 in 30 ms');
        assert.deepEqual(r.calls, [['ult', true, true], ['omenTeleport', true, true]], "omen.x: the cast's own methods, inside V23.seeded, on the bus");
        assert.equal(r.omenX.voices.length, 3, 'the ultimate preview: the 3-voice sting');
        assert.equal(r.showBus, 1, "soundFX._out set: the preview's bus feeds it");
    });

    // ---- randomness and programs -----------------------------------------------------------------------------------
    await t.test('no Math.random from any V2.3 sound; prebuild draws none; programs unaffected', async () => {
        const r = await evaluate((role) => {
            __identity(true);
            const e = __bot(), cc = characterController;
            e.mesh.position.set(cc.position.x + 5, 0, cc.position.z - 5);
            const ids = AGENT_ORDER.filter((id) => !role || AGENT_DEFS[id].role === role);
            const out = {};
            out.casts = __draws(() => { for (const id of ids) { for (const s of ['c', 'q', 'e', 'x']) V23.audio.motif(id, s); V23.audio.ultSting(id); } });
            out.previews = __draws(() => { for (const id of ids) for (const s of ['c', 'q', 'e', 'x', 'intro', 'lockIn', 'chime', 'tear', 'close', 'clack', 'gather', 'land']) V23.audio.preview(id, s); V23.audio.preview(null); });
            const ag0 = e.agentId;
            out.cues = __draws(() => { for (const id of ids) { e.agentId = id; for (const k of ['windup.flash', 'cast.flash', 'windup.sonar', 'cast.sonar', 'windup.mortar', 'cast.mortar', 'windup.smoke', 'cast.smoke', 'cast.teleport', 'sig.slowEntry']) V23.audio.botCue(e, k); V23.audio.botCue(e, 'arm.mortar', { x: cc.position.x, y: 0.07, z: cc.position.z }); } });
            e.agentId = ag0;
            out.shared = __draws(() => V23.audio.atShared(2, 1, 2, () => soundFX.playTone(440, 440, 0.05, 'sine', 0.03, 0)));
            out.trials = __draws(() => { const F = V23.audio.state.families; for (const k of Object.keys(F)) if (F[k].v) { V23.audio.state.trial(F[k].v, 'motif', 'e'); V23.audio.state.trial(F[k].v, 'ult'); } });
            out.surf = __draws(() => { for (let i = 0; i < 20; i++) { e.mesh.position.x += 0.3; V23.audio.surfAt(e); } });
            // prebuild from scratch: both buffers made again, no draw from Math.random
            const nb = soundFX._noiseBuffer, rv = soundFX._reverb;
            soundFX._noiseBuffer = null; soundFX._reverb = null;
            out.prebuild = __draws(() => V23.audio.prebuild());
            out.rebuilt = [!!soundFX._noiseBuffer, !!(soundFX._reverb && soundFX._reverb.conv)];
            soundFX._noiseBuffer = nb; soundFX._reverb = rv;
            out.events = V23.audio.state.stats.events;
            __spy.on = false;
            soundFX.isOccluded = __occ;
            return out;
        }, ROLE);
        assert.deepEqual([r.casts, r.previews, r.cues, r.shared, r.trials, r.surf, r.prebuild], [0, 0, 0, 0, 0, 0, 0], 'no Math.random from V2.3 sound (motifs and stings, previews, bot cues, atShared, the 29 families\' trials, surfAt, prebuild)');
        assert.deepEqual(r.rebuilt, [true, true], 'prebuild rebuilds both buffers');
        await frames(5);
        const [programs, watermark, stalls] = await programState(page);
        assert.equal(programs, watermark, 'no shader compiled after the warm-up');
        assert.equal(stalls, 0, 'no first-use stalls');
        console.log(`# EVENTS ${r.events} V2.3 sound events in this run`);
    });

    // ---- rope decks: the piece tops a V2.2 bot reaches -----------------------------------------------------------------
    await t.test("rope decks (the piece tops a bot reaches): the live path on Icebox's container deck gives metal steps with the footwear; Split's decks are pieces", async () => {
        await evaluate(() => rebuildMapPreset('icebox'));
        await frames(3);
        const r = await evaluate(() => {
            __identity(true);
            __spy.on = true;
            soundFX.isOccluded = () => false;
            window.updateEnemies = () => {};
            const e = __bot(), cc = characterController, L = mapLayout(), rope = L.ropes[0], agent0 = e.agentId;
            const out = { map: game.mapPreset, rope: rope.name, steps: [], snow: weatherSurf.uSnow.value };
            e.agentId = 'omen';   // plated footwear: the plate tick on metal
            const deckY = rope.topY - 0.2, pos = e.mesh.position;
            // the player on the ground 6 m from the deck's exit (inside the 22 m range)
            cc.position.set(rope.exit.x + 6, cc.position.y, rope.exit.z);
            camera.position.copy(cc.position);
            // each call of the step detector: its kind, its spied nodes and its Math.random draws, and whether it is this
            // bot's (soundFX.at's position is the bot's)
            const orig = soundFX.enemyStep;
            soundFX.enemyStep = function (k) {
                __take();
                const real = Math.random;
                let n = 0;
                Math.random = function () { n++; return real(); };
                try { orig.call(this, k); } finally { Math.random = real; }
                const g = __take(), x = pos.x, z = pos.z, y = pos.y;
                const under = collisionIndex.query(x, z, x, z, []).filter((rc) => x >= rc.minX && x <= rc.maxX && z >= rc.minZ && z <= rc.maxZ && Math.abs(rc.maxY - y) <= 0.3);
                out.steps.push({ at: [+x.toFixed(2), +y.toFixed(2), +z.toFixed(2)], mine: !!(soundFX._pos && Math.abs(soundFX._pos.x - x) < 1e-6 && Math.abs(soundFX._pos.z - z) < 1e-6),
                    surf: k ? k.surf : String(k), foot: k ? k.foot : null, hz: k ? k.tones.map((q) => q[0]) : [],
                    piece: under.length ? (under[0].owner && typeof under[0].owner.surf === 'number' ? under[0].owner.surf % 10 : -1) : 0, draws: n,
                    noise: g.filter((q) => q.k === 'noise').length, osc: g.filter((q) => q.k === 'osc').length, panners: g.filter((q) => q.k === 'panner').length });
            };
            // botMechanics._air walks the bot at deckY from the cable to the exit ('onTop') and back ('back'), as in a match
            // with botMechanics on (mechHoldMs set, so the perch at the exit draws no hold time); enemyAudio.update is the
            // live step path (H31.1)
            const bm = botMechanics, keepLayout = bm.layout;
            bm.layout = L;
            e._stepX = undefined;
            pos.set(rope.x, deckY, rope.z);
            Object.assign(e, { mechState: 'onTop', mechKind: 'rope', mechIdx: 0, mechAir: true, mechX: rope.x, mechZ: rope.z, mechHoldMs: 1500 });
            let now = gameNow();
            e.mechUntil = now + 1500;
            const tick = () => { bm._air(e, pos, cc.position, 36, now, Date.now(), 1 / 60, 1, 1, 1); enemyAudio.update(); now += 1000 / 60; };
            enemyAudio.update();
            try {
                for (let i = 0; i < 120 && e.mechState === 'onTop'; i++) tick();
                out.reached = e.mechState;
                e.mechState = 'back';
                e.mechUntil = now + 1500;
                for (let i = 0; i < 120 && e.mechState === 'back'; i++) tick();
                out.after = e.mechState;
            } finally {
                soundFX.enemyStep = orig;
                bm.clear(e);
                e.mechHoldMs = 0; pos.y = 0; e._stepX = undefined; e.agentId = agent0;
                bm.layout = keepLayout;
            }
            return out;
        });
        assert.equal(r.map, 'icebox');
        assert.equal(r.reached, 'perch', `the bot walked the deck to the exit (${r.rope})`);
        assert.equal(r.after, 'down', 'and back to the cable');
        const mine = r.steps.filter((x) => x.mine);
        assert.ok(mine.length >= 2, `steps on the deck walk (${mine.length})`);
        const metal = mine.filter((x) => x.piece === 3);
        assert.ok(metal.length >= 1, 'at least one step over the container deck');
        for (const x of mine) {
            assert.equal(x.surf, x.piece === 3 ? 'metal' : x.piece === 0 ? (r.snow > 0.4 ? 'snow' : 'concrete') : x.surf, `a step at ${x.at.join(', ')}: the surface under it`);
            assert.equal(x.foot, 'plated', 'its footwear from the look');
            assert.deepEqual([x.noise, x.panners, x.osc, x.draws], [1, 1, x.hz.length, 1], `a step at ${x.at.join(', ')}: one noise call, one panner, its tones, one Math.random`);
        }
        for (const x of metal) assert.deepEqual(x.hz, [410, 95, 2600], 'a plated step on metal: the ring, the heel and the plate tick');
        console.log(`# DECK ${r.map} ${r.rope}: ${mine.map((x) => `${x.surf}/${x.foot} at [${x.at.join(' ')}] [${x.hz.join(' ')}]`).join('; ')}`);
        // Split: the Underpass deck is metal and the Crossing deck a concrete piece (concrete while open floor says snow)
        await evaluate(() => rebuildMapPreset('split'));
        await frames(3);
        const s = await evaluate(() => {
            const e = __bot(), L = mapLayout(), out = { map: game.mapPreset, decks: [] }, p0 = e.mesh.position.clone(), snow0 = weatherSurf.uSnow.value;
            weatherSurf.uSnow.value = 1;
            const under = (x, z, y) => collisionIndex.query(x, z, x, z, []).filter((rc) => x >= rc.minX && x <= rc.maxX && z >= rc.minZ && z <= rc.maxZ && Math.abs(rc.maxY - y) <= 0.3);
            out.below = [];
            for (const rope of L.ropes) {
                e.mesh.position.set(rope.exit.x, rope.topY - 0.2, rope.exit.z);
                const k = V23.audio.surfAt(e);
                e.mesh.position.set(rope.x, rope.topY - 0.2, rope.z);   // over the cable's foot: no box, the open-floor rule
                const k0 = V23.audio.surfAt(e);
                out.decks.push([rope.name, k ? k.surf : String(k), k0 ? k0.surf : String(k0)]);
                // at y 0 under the deck's exit (the deck's top far above the feet): the open-floor rule, not the deck
                e.mesh.position.set(rope.exit.x, 0, rope.exit.z);
                const kb = V23.audio.surfAt(e);
                out.below.push([rope.name, kb ? kb.surf : String(kb), under(rope.exit.x, rope.exit.z, 0).length, +(rope.topY - 0.2).toFixed(2)]);
            }
            weatherSurf.uSnow.value = snow0;
            e.mesh.position.copy(p0);
            return out;
        });
        assert.equal(s.map, 'split');
        assert.deepEqual(s.decks, [['UNDERPASS ASCENDER', 'metal', 'snow'], ['CROSSING ASCENDER', 'concrete', 'snow']], "Split's decks: a metal and a concrete piece (open floor beside them: snow forced)");
        for (const b of s.below) {
            assert.equal(b[2], 0, `${b[0]}: no box top within 0.3 m of y 0 under the deck's exit (the deck at ${b[3]} m)`);
            assert.equal(b[1], 'snow', `${b[0]}: a bot at y 0 under the deck gets the open floor, not the deck (${b[1]})`);
        }
        console.log(`# DECK split: ${s.decks.map((d) => d[0] + ' ' + d[1]).join('; ')}; at y 0 under the exits: ${s.below.map((b) => `${b[0]} ${b[1]} (deck at ${b[3]} m)`).join('; ')}`);
        await frames(5);
        const [programs, watermark, stalls] = await programState(page);
        assert.equal(programs, watermark, 'no shader compiled after the warm-up (two map switches)');
        assert.equal(stalls, 0, 'no first-use stalls');
    });

    assert.deepEqual(errors, []);
});

// V2.3 (gate, review round 1): a preview that makes the AudioContext (the page holding a transient user activation; the
// harness's page.evaluate runs as a user gesture, as the gate's pad presses did) builds both shared buffers at once, as
// prebuild does, so the frames after it take exactly the game-stream draws V2.2 takes on the same screen (V2.2 has no
// preview: the same activation, the same wait). Before the fix the preview left the reverb unbuilt and V2.2's
// acoustics.update filled its IR from Math.random on the next frame (176,400 draws).
test("a preview that makes the AudioContext builds the reverb too: the next frames take V2.2's game-stream draws", { timeout: 600000 }, async () => {
    const run = async (file) => {
        const { page, errors, frames, evaluate } = await boot({ menu: true, initScript: init, file });
        const r0 = await evaluate(() => {
            // every Math.random call from now on (V23.core._quiet swaps its own stream in and puts this one back)
            const real = Math.random;
            window.__n = 0;
            Math.random = function () { window.__n++; return real.apply(this, arguments); };
            const out = { menu: mainMenu.open, ctx0: !!soundFX.ctx, ac0: __ac.n, at: performance.now(), hasPreview: typeof V23 !== 'undefined' && !!(V23.audio && V23.audio.preview), activation: navigator.userActivation.isActive };
            if (out.hasPreview) V23.audio.preview('sage', 'c');
            out.inCall = window.__n;
            return out;
        });
        // until acoustics.update has run after the call (it runs every 250 ms of the page's clock, with or without a context)
        await page.waitForFunction((t) => acoustics.nextAt >= t + 250, r0.at, { timeout: 120000 });
        await frames(3);
        const r1 = await evaluate(() => ({ n: window.__n, ctx: !!soundFX.ctx, ac: __ac.n, made: __ac.stacks.length ? /preview/.test(__ac.stacks[__ac.stacks.length - 1]) : false,
            noise: !!soundFX._noiseBuffer, reverb: !!(soundFX._reverb && soundFX._reverb.conv), menu: mainMenu.open }));
        const [programs, watermark, stalls] = await programState(page);
        return Object.assign({ r0, programs, watermark, stalls, errors: errors.slice() }, r1);
    };
    const v22 = await run('archive/versions/(V2.2) valorant-fps.html');
    const v23 = await run();
    assert.deepEqual([v22.r0.menu, v22.r0.ctx0, v22.r0.hasPreview, v22.ctx], [true, false, false, false], 'V2.2 on the start screen: no context before or after');
    assert.deepEqual([v23.r0.menu, v23.r0.ctx0, v23.r0.ac0, v23.r0.activation], [true, false, 0, true], 'V2.3 on the start screen: no context yet, the page holds a user activation');
    assert.deepEqual([v23.ctx, v23.ac, v23.made], [true, 1, true], 'the preview made the AudioContext');
    assert.deepEqual([v23.noise, v23.reverb], [true, true], 'with both shared buffers (the noise from V23.rand, the reverb inside V23.core._quiet)');
    assert.equal(v23.r0.inCall, 0, 'no game-stream draw inside the preview');
    assert.equal(v23.n, v22.n, `the frames after the preview take V2.2's game-stream draws (${v23.n} against V2.2's ${v22.n})`);
    for (const r of [v22, v23]) {
        assert.equal(r.programs, r.watermark, 'no shader compiled after the warm-up');
        assert.equal(r.stalls, 0, 'no first-use stalls');
        assert.deepEqual(r.errors, []);
    }
});

// V2.3 (M2): the live bot cue path. WP8's classic utility (BOTUTIL, its real calls) drives V23.audio.botCue on its sim
// tick: a rusher held 12 m away winds up its flash ('windup.flash': the 300 ms warning sting, design 12.3) and throws it
// ('cast.flash': the 2-voice cast layer); an armored bot winds up its mortar ('windup.mortar': 1 voice), casts it and the
// mortar arms 850 ms later ('arm.mortar': the warning sting at the hazard). Every cue makes its voices into one bus and
// one HRTF panner (at the bot's head, or the hazard), inside V23.seeded with no draw from the game's Math.random, and the
// warning sting comes before the throw. With Agent Identity off no cue plays. Driven on a fixed 60 Hz sim clock (the
// bot-utility test's driver: game time, performance.now and Date.now moved by the tick, a seeded Math.random, nothing
// drawn). Agent mode's 'sig.<k>' casts are driven by their kind string in the positional subtest above.
test("the live bot path: WP8's windups, casts and mortar arming play the cue layers and warning stings (one panner, inside V23.seeded, no game-stream draw)", { timeout: 600000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'medium', initScript: init });
    const r = await evaluate(() => {
        V23.audio.prebuild();   // the context and the shared buffers, as at the first gesture
        const ctx = soundFX.ctx, cc = characterController;
        const idSet = (v) => { game.userSettings.agentIdentity = v; V23.core.applySettings(game.userSettings, 'agentIdentity'); };
        // the node spy: counts of every node the context makes, and the panners made while a cue runs
        const made = { n: 0 }, pan = [];
        const kinds = ['createGain', 'createOscillator', 'createBufferSource', 'createBiquadFilter', 'createPanner'];
        for (const m of kinds) {
            const o = ctx[m].bind(ctx);
            ctx[m] = function () { const node = o(); made.n++; if (m === 'createPanner') pan.push(node); return node; };
        }
        // every botCue call: its kind, the nodes and panners it made, the game-stream draws inside it, whether it ran inside
        // V23.seeded, its trace event, and where the bot (head) and the hazard (+0.6) were
        const realCue = V23.audio.botCue, cues = [];
        let tickNo = -1, cueDraws = 0, inCue = false;
        V23.audio.botCue = function (en, kind, hz) {
            const n0 = made.n, p0 = pan.length, d0 = cueDraws, ev0 = V23.audio.state.stats.events, seeded = typeof soundFX._rand === 'function';
            inCue = true;
            try { return realCue.apply(this, arguments); } finally {
                inCue = false;
                const tr = V23.audio.state.stats.events > ev0 ? V23.audio.state.trace.slice(-1)[0] : null, p = en.mesh.position;
                cues.push({ k: tickNo, slot: en.slot, kind, seeded, draws: cueDraws - d0, nodes: made.n - n0,
                    panners: pan.slice(p0).map((q) => [q.positionX.value, q.positionY.value, q.positionZ.value].map((v) => +v.toFixed(3))),
                    ev: tr ? tr.ev : null, voices: tr ? tr.voices.length : 0, ends: tr ? tr.voices.map((v) => +(v.at + v.dur).toFixed(4)) : [],
                    bot: [p.x, p.y + 1.3, p.z].map((v) => +v.toFixed(3)), hz: hz && typeof hz.x === 'number' ? [hz.x, (hz.y || 0) + 0.6, hz.z].map((v) => +v.toFixed(3)) : null });
            }
        };
        // the scenario: Wave on Ascent, no wingmen, every bot and hazard cleared, one bot of `arch` held `d` m from you in
        // sight for `secs` of 60 Hz sim ticks (the bot-utility driver)
        const realPerf = performance.now.bind(performance), realDate = Date.now, realRandom = Math.random;
        let simT = 0;
        const run = (arch, d, secs) => {
            tacticalEnhancements.toggleWingmanAI(false);
            if (game.gameMode !== 'wave') tacticalDirector.setGameMode('wave');
            if (game.mapPreset !== 'ascent') rebuildMapPreset('ascent');
            while (enemyObjects.length < 4) createEnemyActor(ENEMY_ARCHETYPE_ORDER[enemyObjects.length % ENEMY_ARCHETYPE_ORDER.length]);
            for (const o of enemyObjects) {
                o.isActive = false; o.hit = true; o.renderActive = false;
                if (o.broadKeys) actorBroadphase.remove(o);
                o.nextAbilityAt = 0; o.nextTpAt = 0; o.dashUntil = 0; o.lastLosCheckAt = 0; o.strafeNextSwitch = 0;
            }
            for (const h of tacticalDirector.botHazardsPool) { h.inUse = false; h.detonated = false; h.group.visible = false; }
            tacticalDirector.lastBotAbilityCastAt = 0;
            game.botAbilityAI = true;
            game.userSettings.botDifficulty = 'gold';
            const L = mapLayout();
            cc.position.set(L.start.x, cc.standHeight, L.start.z); cc.prevSimPosition.copy(cc.position); cc.velocity.set(0, 0, 0);
            camera.position.copy(cc.position);
            camera.rotation.set(0, 0, 0, 'YXZ');
            if (cc.targetRotation) cc.targetRotation.y = 0;
            V23.util.cancelWindups();
            // a free spot d m away that you can see
            let sp = null;
            const p = cc.position;
            for (let k = 0; k < 16 && !sp; k++) {
                const a = k * Math.PI / 8, v = new THREE.Vector3(p.x + Math.sin(a) * d, 0, p.z - Math.cos(a) * d), w = v.clone();
                resolveEnemyMapCollision(w, 0.75);
                if (w.distanceTo(v) > 1e-6) continue;
                const o = new THREE.Vector3(p.x, p.y - 0.2, p.z), t = new THREE.Vector3(v.x, 1.4, v.z);
                if (agentSystem.hasWallLineOfSight(o, t, o.distanceTo(t))) sp = [v.x, v.z];
            }
            const e = enemyObjects[0];
            activateEnemy(e, sp[0], 0, sp[1], arch);
            const hy = e.mesh.position.y, c0 = cues.length, ev0 = V23.audio.state.stats.events, st0 = Object.assign({}, V23.util._stats);
            const T0 = Math.max(realPerf(), simT) + 1000;
            let el = 0, seed = 20221;
            performance.now = () => T0 + el;
            Date.now = () => 1.7e12 + T0 + el;
            Math.random = () => { if (inCue) cueDraws++; seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
            gameClock = T0; gameTime = T0;
            try {
                for (let k = 0; k < secs * 60; k++) {
                    tickNo = k;
                    e.mesh.position.set(sp[0], hy, sp[1]); e.poseDirty = true; syncEnemyBroadphase(e);
                    game.health = 100; game.shield = 50; game.isDead = false;
                    el += 1000 / 60;
                    const now = T0 + el;
                    gameClock = now; gameTime = now;
                    updateEnemies(now, 1 / 60);
                    updateEnemyAnimation(1 / 60);
                    tacticalDirector.updateBotAbilities(1 / 60, gameNow());
                }
            } finally {
                performance.now = realPerf; Date.now = realDate; Math.random = realRandom;
                simT = T0 + el;
                tickNo = -1;
            }
            const st = V23.util._stats;
            return { arch: e.archetype, cues: cues.slice(c0), events: V23.audio.state.stats.events - ev0, casts: st.casts - st0.casts, windups: st.windups - st0.windups, arms: st.arms - st0.arms };
        };
        const out = {};
        try {
            idSet('on');
            out.rusher = run('rusher', 12, 30);
            out.armored = run('armored', 13, 30);
            idSet('off');
            out.off = run('rusher', 12, 20);
            idSet('on');
        } finally {
            V23.audio.botCue = realCue;
            for (const m of kinds) delete ctx[m];
            V23.util.cancelWindups();
        }
        return out;
    });
    const R = r.rusher, A = r.armored;
    const of = (x, kind) => x.cues.filter((c) => c.kind === kind);
    assert.equal(R.arch, 'rusher');
    assert.equal(A.arch, 'armored');
    // every cue: inside V23.seeded, no game-stream draw, its voices into one bus and one panner
    for (const c of R.cues.concat(A.cues)) {
        assert.equal(c.seeded, true, `${c.kind} at tick ${c.k}: inside V23.seeded`);
        assert.equal(c.draws, 0, `${c.kind} at tick ${c.k}: no draw from the game's Math.random`);
        assert.equal(c.panners.length, 1, `${c.kind} at tick ${c.k}: one panner (${c.nodes} nodes)`);
    }
    // the rusher: the warning sting at its head before each throw, the cast layer at the throw
    const wf = of(R, 'windup.flash'), cf = of(R, 'cast.flash');
    assert.ok(cf.length >= 2, `the rusher threw its flash (${cf.length} casts, ${R.casts} by WP8's count)`);
    assert.equal(cf.length, R.casts, 'a cast cue on every cast');
    for (const c of wf) {
        assert.deepEqual([c.ev, c.voices], ['warn', 3], `windup.flash at tick ${c.k}: the 3-voice warning sting`);
        assert.ok(c.ends.every((t) => t <= 0.3 + 1e-6) && Math.max.apply(null, c.ends) > 0.3 - 1e-6, `windup.flash at tick ${c.k}: 300 ms (${c.ends})`);
        assert.deepEqual(c.panners[0], c.bot, `windup.flash at tick ${c.k}: placed at the bot's head`);
    }
    for (const c of cf) {
        assert.deepEqual([c.ev, c.voices], ['cast', 2], `cast.flash at tick ${c.k}: the 2-voice cast layer`);
        assert.deepEqual(c.panners[0], c.bot, `cast.flash at tick ${c.k}: placed at the bot's head`);
        const lead = wf.filter((w) => w.slot === c.slot && w.k <= c.k && c.k - w.k <= 25);
        assert.equal(lead.length, 1, `cast.flash at tick ${c.k}: its warning sting came first, within 25 ticks (${wf.map((w) => w.k)})`);
    }
    assert.ok(wf.length <= cf.length + 1, `no extra warning stings (${wf.length} for ${cf.length} throws)`);
    // the armored bot: a 1-voice windup, the cast layer, then the arming sting at the hazard 850 ms after the cast
    const wm = of(A, 'windup.mortar'), cm = of(A, 'cast.mortar'), am = of(A, 'arm.mortar');
    assert.ok(cm.length >= 2, `the armored bot cast its mortar (${cm.length}, ${A.casts} by WP8's count)`);
    assert.equal(am.length, A.arms, 'an arming sting on every arming WP8 counted');
    assert.ok(am.length >= 2, `the mortar armed (${am.length})`);
    assert.equal(wm.length, cm.length, `a windup cue for every mortar cast (${wm.length} windups, ${cm.length} casts)`);
    for (const c of wm) assert.deepEqual([c.ev, c.voices, c.panners[0]], ['windup', 1, c.bot], `windup.mortar at tick ${c.k}: one voice at the bot`);
    for (const c of cm) {
        assert.deepEqual([c.ev, c.voices, c.panners[0]], ['cast', 2, c.bot], `cast.mortar at tick ${c.k}: the cast layer at the bot`);
        const lead = wm.filter((w) => w.slot === c.slot && w.k <= c.k && c.k - w.k <= 25);
        assert.equal(lead.length, 1, `cast.mortar at tick ${c.k}: its windup voice came first, within 25 ticks (${wm.map((w) => w.k)})`);
    }
    for (const c of am) {
        assert.deepEqual([c.ev, c.voices], ['warn', 3], `arm.mortar at tick ${c.k}: the 3-voice warning sting`);
        assert.ok(c.hz, `arm.mortar at tick ${c.k}: the hazard passed`);
        assert.deepEqual(c.panners[0], c.hz, `arm.mortar at tick ${c.k}: placed at the hazard`);
        const cast = cm.filter((x) => x.k < c.k && c.k - x.k <= 60);
        assert.equal(cast.length, 1, `arm.mortar at tick ${c.k}: about 850 ms after its cast (${cm.map((x) => x.k)})`);
    }
    // Agent Identity off: WP8's casts go on, no cue plays
    assert.ok(r.off.casts >= 2, `identity off: the rusher still casts (${r.off.casts})`);
    assert.equal(r.off.events, 0, 'identity off: no V2.3 sound event');
    assert.equal(r.off.cues.reduce((a, c) => a + c.nodes, 0), 0, 'identity off: no cue node');
    console.log(`# LIVECUES rusher: ${R.casts} casts, windup.flash stings at ticks ${wf.map((c) => c.k)}, cast.flash at ${cf.map((c) => c.k)} (${cf[0] ? cf[0].nodes : 0} nodes each); armored: windup.mortar ${wm.map((c) => c.k)}, cast.mortar ${cm.map((c) => c.k)}, arm.mortar ${am.map((c) => c.k)} at ${am.map((c) => '[' + c.hz.join(' ') + ']').join(' ')}; identity off: ${r.off.casts} casts, ${r.off.cues.length} cue calls, 0 events`);
    await frames(5);
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark, 'no shader compiled after the warm-up');
    assert.equal(stalls, 0, 'no first-use stalls');
    assert.deepEqual(errors, []);
});
