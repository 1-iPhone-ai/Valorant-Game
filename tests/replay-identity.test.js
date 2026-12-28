'use strict';
// V2.3 killcam identity, death recap and MVP pose (design 13, 17.1; WP9). One boot of the V2.3 build (Agent Identity on,
// the default), about 3 minutes, Medium, 480x270 (the compact recap), Wave on Ascent with the bots frozen in place and
// the wingmen off. Checks:
//  - recording: the id / gen / arch rings (4 bytes per bot per record: Uint8, Uint16, Uint8) are N x E and follow the
//    live bots;
//  - a bot killed and respawned as another agent and archetype (a forced generation) inside the window replays its old
//    kit (BOTKIT's kitRep and the page's instanceKit), colours and scale before the respawn frame (its toppling body
//    included), and its new life from its first recorded frame on; every replay frame puts the live world back bit-exact (positions, rotations, scale,
//    leaf colours, the kit override; the instanceKit after the next pack);
//  - the clip records killerAgent / killerGen / killerArch / playerAgent; .replay-name stays the archetype shortName
//    (replay.test); the .replay-agent tag names the killer's agent; a killer that respawned inside the pending window is
//    flagged (clip.v23Reused) and still replays as the agent it was;
//  - the ghost is your agent's world LOD at the death (not the agent you switched to while dead): at most 6 meshes and
//    6 draws, castShadow as V2.2's figure, built in the 650 ms pending window (V2.3 (EP-B): by the staged builder, never
//    inside onPlayerDeath: ghostBuilds 0 at the death), and the clip's first frame builds nothing (V23.parts builds and
//    CORE uploads unchanged from the death to the running clip outside the staged builder);
//  - Space, Enter, pad A, a mouse click and a touch press on .replay-skip skip (the game never sees the press); an A
//    held into the clip does not skip its first frames; killCam off means no clip and V2.2's 3 s respawn;
//  - the recap (fields at 480x270, inside the viewport, clear of the kill cam's skip prompt and agent tag): killer
//    agent, codename, role chip, archetype badge, distance, health and armour, weapon, 'took' with the shield / health
//    split, 'dealt' with hits, head / body / legs counts and HS% (an ability hit counts without a location); its compact
//    two-column layout outside a replay (the kill cam off, and a Match post-round after the clip) measured, not read:
//    inside the viewport, its top on screen, every killer field inside the killer column and none over the took / dealt
//    rows, nothing past the panel's edges;
//  - a mortar death names its caster's agent, starts no kill cam and keeps the 3 s respawn;
//  - V2.3 (EP-C, coordinator item C37): every agent (AGENT_ORDER; ROLE=<role> filters) as the kill cam draws a killer:
//    bot A's live instanceKit as that agent equals kitRep(A, { agentId }) over A's own agent, kitRep(A, null) puts A's
//    own back bit-exact, and the agent has a codename for the tag; each prints its coverage-matrix cell 'killcam identity
//    (kit and agent tag)' (the tag's DOM path proven once above, with Omen);
//  - Agent Identity off: V2.2's ghost figure, no agent tag, no kit or archetype override, no agent in the recap;
//  - M2 (Match): rs.you and rs.byEnemy (first blood, kills on you, damage to you); the MVP from them (a won round: you,
//    posed even without a kill or damage, tallied only with one; a lost one: the killer); V23.stage.renderPose(agentId,
//    the .mvp-pose cell's rect, the look's mvp clip, 2500) alone when the stage answers (spies answering true or false
//    for the protocol checks), never V23.stage.open / close, and renderPose(null) to stop a pose the stage took when its
//    card hides; the DOM card alone with a stage that declines, with no data, with identity off and at the compact size
//    (the round cell hidden there); the pose hides with the card; the match MVP beside #match-result; the card and
//    result texts V2.2's; then WP3's real stage (V2.3 coordinator): the figure drawn by the stage pass in the card's cell,
//    its last frame held while the card stays, the stage closed (0 draws) when the card hides; V2.3 (EP-B): the pose is
//    placed a frame after its card (the round's end and the match's finish read no layout: no getBoundingClientRect,
//    getClientRects, getComputedStyle or elementFromPoint between the round's end and the end of its frame);
//  - the ring reset on a mode change and on a map change;
//  - zero Math.random calls while a V23.replay function runs; programs == watermark, 0 stalls, no page errors.
// V2.3 (gate; EP-B): a second, fresh boot: a picker Lock In in play queues your world LOD, and the first death after it
// builds nothing (ghostBuilds 0 at the death): the staged builder builds it in the pending window; a change in play the
// same; no clip's first frame builds (see its comment below).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser, programState } = require('./harness');

after(closeBrowser);

// V2.3 (EP-C): a coverage-matrix cell (tests/tools/matrix.js reads them); ROLE=<role> narrows the every-agent kit loop
const matrix = (agent, column, ok, detail) => console.log('V23MATRIX ' + JSON.stringify({ agent, column, ok: !!ok, detail: detail === undefined ? '' : detail }));
const ROLE = process.env.ROLE ? String(process.env.ROLE).toUpperCase() : null;

// No pointer lock in headless runs (it leaks renderer memory); a scriptable gamepad (window.__pad)
const INIT = () => {
    Element.prototype.requestPointerLock = function () {};
    document.exitPointerLock = function () {};
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => (window.__pad ? [window.__pad] : []) });
    window.__mkPad = (a) => ({ id: 'test pad', index: 0, connected: true, mapping: 'standard', timestamp: performance.now(), axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 0 && a, touched: i === 0 && a, value: i === 0 && a ? 1 : 0 })) });
};

test('replay identity: recorded agents across respawns, liveIntact, the agent ghost, skips, the recap, the MVP pose', { timeout: 600000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'medium', initScript: INIT });
    const [, watermark0] = await programState(page);
    // the recap once it has settled (V2.2's 0.2 s fade and slide finished: the element's own state, no fixed sleep)
    const recapSettled = () => page.waitForFunction(() => {
        const el = document.getElementById('death-recap');
        return el && el.classList.contains('visible') && getComputedStyle(el).opacity === '1' && el.getAnimations().length === 0;
    }, null, { timeout: 30000 });
    // the compact recap's geometry (outside a replay): the panel inside the viewport, every killer field inside the killer
    // column and none over the took / dealt rows, nothing past the panel's edges (measured: innerText passes overlaps)
    const recapFit = () => evaluate(() => {
        const R = (el) => { const x = el.getBoundingClientRect(); return { l: x.left, t: x.top, r: x.right, b: x.bottom }; };
        const over = (p, q) => p.l < q.r - 0.5 && q.l < p.r - 0.5 && p.t < q.b - 0.5 && q.t < p.b - 0.5;
        const el = document.getElementById('death-recap'), rc = R(el);
        const killer = el.querySelector('.v23-recap-killer'), rows = el.querySelector('.v23-recap-rows');
        const kr = R(killer), rr = R(rows);
        const kids = [...killer.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().width > 0).map((x) => ({ c: x.className || x.tagName, r: R(x) }));
        return {
            vw: innerWidth, vh: innerHeight, rc, kr, rr, replay: document.body.classList.contains('replay-active'),
            inside: rc.l >= 0 && rc.t >= 0 && rc.r <= innerWidth && rc.b <= innerHeight,
            overRows: kids.filter((d) => over(d.r, rr)).map((d) => d.c),
            outOfColumn: kids.filter((d) => d.r.l < kr.l - 0.5 || d.r.r > kr.r + 0.5).map((d) => d.c),
            clipped: [...el.querySelectorAll('*')].filter((x) => { const q = x.getBoundingClientRect(); return q.width > 0 && (q.left < rc.l - 1 || q.right > rc.r + 1 || q.top < rc.t - 1 || q.bottom > rc.b + 1); }).map((x) => x.className || x.tagName),
            rows: [...rows.querySelectorAll('.death-recap-row')].filter((x) => x.getBoundingClientRect().width > 0).length,
            text: el.innerText
        };
    });
    const assertFit = (f, what) => {
        assert.deepEqual([f.vw, f.vh, f.replay], [480, 270, false], `${what}: 480x270, outside a replay`);
        assert.ok(f.inside, `${what}: the recap fits the viewport, its KILLED BY line on screen: ${JSON.stringify(f.rc)}`);
        assert.ok(f.kr.r <= f.rr.l, `${what}: two columns, the killer block left of the rows: ${JSON.stringify([f.kr, f.rr])}`);
        assert.deepEqual(f.overRows, [], `${what}: no killer field over the took / dealt rows`);
        assert.deepEqual(f.outOfColumn, [], `${what}: every killer field inside the killer column`);
        assert.deepEqual(f.clipped, [], `${what}: nothing past the panel's edges`);
        for (const s of ['KILLED BY', 'took', 'dealt']) assert.ok(f.text.includes(s), `${what}: shows ${s}: ${f.text}`);
    };
    const setup = await evaluate(() => {
        tacticalEnhancements.toggleWingmanAI(false);   // no wingman shoots the frozen bots
        window.updateEnemies = () => {};
        // V2.3: Math.random calls while any V23.replay function is on the stack (CORE's quiet() swaps Math.random for a
        // V23.rand stream while it constructs, so a build there is not counted: it takes no draw from the game's stream)
        window.__rr = { inside: 0, calls: 0, sites: [] };
        for (const k of Object.keys(V23.replay)) {
            const f = V23.replay[k];
            if (typeof f !== 'function') continue;
            V23.replay[k] = function () { __rr.inside++; try { return f.apply(this, arguments); } finally { __rr.inside--; } };
        }
        const mr = Math.random;
        Math.random = function () { if (__rr.inside > 0) { __rr.calls++; if (__rr.sites.length < 5) __rr.sites.push(String(new Error().stack).split('\n')[2]); } return mr(); };
        // the game's own mousedown handler sees no press on the skip target
        window.__md = 0;
        document.addEventListener('mousedown', () => { __md++; });
        // the live world a replay frame must leave as it found it: every bot's pose, scale, visibility, death flag, leaf
        // colours and BOTKIT override state
        window.__snap = () => JSON.stringify(enemyObjects.map((x) => {
            const s = V23.bots._state.slots[x.slot | 0];
            return [x.mesh.position.toArray(), x.mesh.rotation.toArray(), x.mesh.scale.toArray(), x.renderActive, x.mesh.visible, x.hit,
                x.leaves.map((l) => l.material.color.toArray()), s ? [s.rep, s.arch] : null];
        }));
        // independent of SCREENS' own bookkeeping: no BOTKIT slot left with a kit or archetype override, and every live bot
        // at its live archetype's rest colours (V2.2's enemyPartPalette, linear as activateEnemy sets them) and scale
        window.__restOf = (arch) => enemyPartPalette(ENEMY_ARCHETYPES[arch]).map((h) => new THREE.Color().setHex(h).convertSRGBToLinear().toArray());
        window.__restCheck = () => {
            const bad = [];
            V23.bots._state.slots.forEach((s, i) => { if (s && (s.rep !== -1 || s.arch !== -1)) bad.push(`slot ${i}: rep ${s.rep} arch ${s.arch}`); });
            for (const x of enemyObjects) {
                if (!x.isActive || x.hit) continue;
                const rest = __restOf(x.archetype), sc = ENEMY_ARCHETYPES[x.archetype].scale;
                for (let p = 0; p < x.leaves.length && p < 4; p++) if (JSON.stringify(x.leaves[p].material.color.toArray()) !== JSON.stringify(rest[p])) bad.push(`slot ${x.slot}: leaf ${p} ${x.leaves[p].material.color.getHexString()}`);
                if (x.mesh.scale.x !== sc.x || x.mesh.scale.y !== sc.y || x.mesh.scale.z !== sc.z) bad.push(`slot ${x.slot}: scale ${x.mesh.scale.toArray()}`);
            }
            return bad;
        };
        const L = enemyObjects.filter((x) => x.isActive && !x.hit);
        const p = characterController.position;
        const [a, b] = L;
        window.__a = a; window.__b = b;
        a.mesh.position.set(p.x + 3.5, 0, p.z - 8.5);
        b.mesh.position.set(p.x - 1.4, 0, p.z - 4.6);
        for (const e of [a, b]) { e.poseDirty = true; syncEnemyBroadphase(e); }
        const force = (e, id) => { e.agentId = id; e.lookIdx = AGENT_ORDER.indexOf(id); e.colorDirty = true; };
        force(a, 'omen'); force(b, 'sage');
        agentSystem.selectAgent('jett');
        const R = replayRec;
        return { n: L.length, E: R.E, N: R.N, a: a.slot, b: b.slot, bArch: b.archetype, identity: V23.core.enabled(), saved: V23.replay.SAVED,
            rings: [R.id.constructor.name, R.gen.constructor.name, R.arch.constructor.name, R.id.length, R.gen.length, R.arch.length],
            bytes: R.id.BYTES_PER_ELEMENT + R.gen.BYTES_PER_ELEMENT + R.arch.BYTES_PER_ELEMENT };
    });
    assert.ok(setup.n >= 2, 'two live bots');
    assert.equal(setup.identity, true, 'Agent Identity on (the default)');
    assert.equal(setup.saved, 4, 'the saved stride is 10 + 4');
    assert.deepEqual(setup.rings, ['Uint8Array', 'Uint16Array', 'Uint8Array', setup.N * setup.E, setup.N * setup.E, setup.N * setup.E], 'id / gen / arch rings, N x E');
    assert.equal(setup.bytes, 4, '4 bytes per bot per record');
    console.log(`V23WP9 ring: ${setup.E} bots x ${setup.bytes} B = ${setup.E * setup.bytes} B per record, ${setup.N * setup.E * setup.bytes} B for the ${setup.N}-record ring`);
    await frames(4);
    // the live kit of B as Sage (the page's instanceKit primary), and the rings follow the live bots
    const live0 = await evaluate(() => {
        const b = __b, pg = b.page, k = pg.members.indexOf(b), R = replayRec, j = ((R.head - 1 + R.N) % R.N) * R.E;
        return { kitY: pg.kit.userData.v23.attr.getY(k), rec: [R.id[j + b.slot], R.gen[j + b.slot], R.arch[j + b.slot]], want: [b.lookIdx + 1, b.generation, ENEMY_ARCHETYPE_ORDER.indexOf(b.archetype) + 1] };
    });
    assert.deepEqual(live0.rec, live0.want, 'the newest record holds B\'s agent, generation and archetype');
    await page.waitForFunction(() => replayRec.count > 3 && replayRec.newest() - replayRec.oldest() > 2600, null, { timeout: 120000 });

    // ---- B dies and comes back as another agent and archetype inside the window ------------------------------------
    const killB = await evaluate(() => {
        damageEnemyActor(__a, 12, performance.now(), Date.now(), 'Vandal', 'torso');
        damageEnemyActor(__a, 5, performance.now(), Date.now(), 'Vandal', 'head');
        damageEnemyActor(__a, 5, performance.now(), Date.now(), 'Shock Bolt', false);   // an ability hit: no location
        window.__bKilledAt = performance.now();
        damageEnemyActor(__b, 9999, performance.now(), Date.now(), 'Vandal', 'head');
        return { hit: __b.hit, gen: __b.generation };
    });
    assert.equal(killB.hit, true);
    await page.waitForFunction(() => replayRec.newest() - __bKilledAt > 350, null, { timeout: 60000 });
    const resp = await evaluate((oldArch) => {
        const b = __b, p = characterController.position;
        const arch = oldArch === 'sniper' ? 'standard' : 'sniper';
        activateEnemy(b, p.x - 1.4, 0, p.z - 4.6, arch);
        b.agentId = 'brimstone'; b.lookIdx = AGENT_ORDER.indexOf('brimstone'); b.colorDirty = true;
        window.__respawnAt = performance.now();
        return { gen: b.generation, arch: b.archetype, scale: b.mesh.scale.toArray() };
    }, setup.bArch);
    assert.equal(resp.gen, killB.gen + 1, 'a new generation');
    // and at least three records after it: the replay frame below draws the second, which must fall before your death
    // (the clip's end). At a fast frame rate 300 ms holds many records; at stock Chromium's 2-3 frames a second on CI it
    // could hold just two, the second past the clip's end, where beginFrame ends the clip and draws nothing (V2.4)
    await page.waitForFunction(() => {
        const R = replayRec;
        let n = 0;
        for (let j = 0; j < R.count; j++) if (R.t[(R.head - R.count + j + R.N) % R.N] > __respawnAt) n++;
        return R.newest() - __respawnAt > 300 && n >= 3;
    }, null, { timeout: 120000 });
    const kitNew = await evaluate(() => { const b = __b, pg = b.page; return pg.kit.userData.v23.attr.getY(pg.members.indexOf(b)); });
    assert.notEqual(kitNew, live0.kitY, 'Brimstone\'s kit colour differs from Sage\'s');

    // ---- your death to A (Omen): the clip's identity, the ghost built in the pending window ------------------------
    const death = await evaluate(() => {
        agentSystem.selectAgent('sage');
        const p0 = V23.parts.stats.builds, g0 = V23.replay._stats.ghostBuilds;
        game.shield = 25;
        for (let i = 0; i < 10 && game.health > 0; i++) takeDamage(22, __a.mesh.position, { enemy: __a, weapon: V23.replay.weaponLabel(__a) });
        const c = replayDirector.pending && replayDirector.pending.clip;
        const out = {
            health: game.health, pending: !!c, kind: c && c.kind,
            clip: c ? [c.killerAgent, c.killerGen, c.killerArch, c.playerAgent] : null,
            want: [__a.agentId, __a.generation, ENEMY_ARCHETYPE_ORDER.indexOf(__a.archetype), 'sage'],
            builds: V23.parts.stats.builds - p0, ghostBuilds: V23.replay._stats.ghostBuilds - g0, built: V23.core.stats.built.sage || [],
            queued: V23.core.stats.queue.indexOf('sage|world') >= 0, ghostQueued: V23.replay._stats.ghostQueued,
            recap: document.getElementById('death-recap').innerText, a: { health: __a.health, max: __a.maxHealth, armor: __a.armor, maxArmor: __a.maxArmor, arch: __a.archetype },
            label: ENEMY_ARCHETYPES[__a.archetype].label, short: ENEMY_ARCHETYPES[__a.archetype].shortName, weapon: V23.replay.weaponLabel(__a).name, codename: V23.core.resolve('omen').codename
        };
        agentSystem.selectAgent('omen');   // while dead: the ghost stays your agent at the death
        out.nowActive = game.activeAgent;
        window.__afterDeath = { builds: V23.parts.stats.builds, uploads: V23.core.stats.uploads };
        // V2.3 (coordinator): the staged builder runs while you are dead and while a killcam is pending (design 2.5), so
        // from here it builds the agent you switched to (and the queue after it) on its per-frame budget; those builds
        // are counted apart, and everything else (the replay itself) must build and upload nothing until the clip runs
        const realStep = V23.core.stagedStep;
        window.__staged = { builds: 0, uploads: 0, steps: 0, overBudget: 0, pendCalls: 0, real: realStep };
        V23.core.stagedStep = function () {
            const b0 = V23.parts.stats.builds, u0 = V23.core.stats.uploads, r = realStep.apply(this, arguments), st = window.__staged;
            st.builds += V23.parts.stats.builds - b0; st.uploads += V23.core.stats.uploads - u0;
            // (the director's clock held, as in E11c: until Sage's world LOD is built, or 40 pending steps at most)
            if (replayDirector.pending) st.pendCalls++;
            if (window.__pendAt !== undefined && replayDirector.pending && ((V23.core.stats.built.sage || []).indexOf('world') >= 0 || st.pendCalls >= 40)) { replayDirector.pending.startAt = window.__pendAt; window.__pendAt = undefined; }
            // V2.3 (gate): beforeLast is the spend the builder decided its last unit's start on (CORE records its own check, so
            // a thread preempted between that check and the unit no longer reads as a late start: review 2)
            if (r) { st.steps++; const ls = V23.core.stats.lastStep; if (ls.beforeLast >= ls.budget) st.overBudget++; }
            return r;
        };
        // V2.4: the pending window is 650 ms of real time; in stock Chromium's software WebGL (CI's) a frame of V2.4's world
        // can take longer than that, so the clip started at the first pending frame, whose staged step yields (0 steps). As in
        // E11c (see its header), the director's clock is held instead: the clip keeps its start time aside (startAt Infinity)
        // until the builder has built Sage's world LOD in the window (at most 40 pending steps), then gets it back. The
        // builder reads only whether a killcam is pending, never its times, so what it does is the same; the window's steps
        // are now certain, not timed
        if (replayDirector.pending) { window.__pendAt = replayDirector.pending.startAt; replayDirector.pending.startAt = Infinity; }
        // the live world before any replay frame (the pending window: no clip has drawn yet)
        out.baseClip = !!replayDirector.clip;
        window.__base = __snap();
        out.baseRest = __restCheck();
        return out;
    });
    assert.equal(death.baseClip, false, 'the baseline is taken before the clip starts');
    assert.deepEqual(death.baseRest, [], 'before the clip: no override, every live bot at its rest colours and scale');
    assert.equal(death.health, 0);
    assert.equal(death.pending, true, 'kill cam queued');
    assert.deepEqual(death.clip, death.want, 'the clip records killerAgent, killerGen, killerArch and playerAgent');
    // V2.3 (EP-B): nothing is built at the death: Sage's world LOD was queued at the change, and the staged builder builds
    // it in the pending window (checked at the running clip below)
    assert.equal(death.ghostBuilds, 0, 'your agent\'s world LOD is not built inside onPlayerDeath');
    assert.deepEqual([death.built.indexOf('world') >= 0, death.queued, death.ghostQueued], [false, true, 1], 'it is queued for the pending window');
    assert.equal(death.nowActive, 'omen', 'you switched agents while dead');
    // the recap's fields (identity on)
    const rt = death.recap;
    for (const s of ['KILLED BY', death.short, 'OMEN', death.codename, 'CONTROLLER', death.label, death.weapon, 'ARMOR', 'Damage you dealt this life'])
        assert.ok(rt.includes(s), `recap shows ${s}: ${rt}`);
    assert.match(rt, /\d+ m/, 'distance');
    assert.ok(rt.includes(`HP ${Math.round(death.a.health)}/${death.a.max}`), `the killer's remaining health: ${rt}`);
    const took = /took (\d+) \((\d+) hits?\) (\d+) shield \/ (\d+) health/.exec(rt);
    assert.ok(took, `took <raw> (hits) with the shield / health split: ${rt}`);
    assert.equal(+took[3] + +took[4], +took[1], 'the split adds up to the raw damage');
    assert.match(rt, /dealt 37 3 hits · 1H 1B 0L · HS 50%/, 'dealt <n> with hits, zones and HS% (the ability hit has no zone)');
    await page.waitForFunction(() => !!replayDirector.clip, null, { timeout: 30000 });
    const mid = await evaluate(() => {
        const X = V23.replay._state, st = V23.replay._stats, g = replayDirector.ghost, lod = X.ghost.lod;
        let meshes = 0;
        if (lod) lod.traverse((o) => { if (o.isMesh) meshes++; });
        const ov = document.getElementById('replay-overlay');
        return {
            startBuilds: st.startBuilds, builds: V23.parts.stats.builds - __afterDeath.builds - __staged.builds, uploads: V23.core.stats.uploads - __afterDeath.uploads - __staged.uploads,
            staged: (() => { const s = __staged; V23.core.stagedStep = s.real; return { builds: s.builds, steps: s.steps, overBudget: s.overBudget }; })(),
            ghost: X.ghost.agentId, inGroup: !!lod && lod.parent === g, v22Hidden: g.children.filter((c) => c !== lod).every((c) => !c.visible), visible: g.visible,
            meshes: meshes, draws: lod ? lod.userData.v23.stats.draws : -1, shadow: lod ? lod.children.every((m) => m.castShadow === true) : null,
            name: ov.querySelector('.replay-name').textContent, tag: ov.querySelector('.replay-agent').textContent, tagShown: ov.querySelector('.replay-agent').classList.contains('visible'),
            reused: replayDirector.clip.v23Reused, sageWorld: (V23.core.stats.built.sage || []).indexOf('world') >= 0, late: V23.replay._stats.ghostLate
        };
    });
    assert.deepEqual([mid.sageWorld, mid.staged.builds >= 1, mid.late], [true, true, 0], `the staged builder built Sage's world LOD in the pending window (${mid.staged.builds} builds, ${mid.staged.steps} steps), so the clip's first frame had nothing to build`);
    assert.equal(mid.startBuilds, 0, 'the clip\'s first frame builds nothing');
    assert.equal(mid.builds, 0, `no build from the death to the running clip outside the staged builder (it built ${mid.staged.builds})`);
    assert.equal(mid.uploads, 0, 'no upload draw from the death to the running clip outside the staged builder');
    assert.equal(mid.staged.overBudget, 0, 'each staged step started its last unit under its per-frame budget');
    assert.equal(mid.ghost, 'sage', 'the ghost is your agent at the death, not the current one');
    assert.ok(mid.inGroup && mid.v22Hidden && mid.visible, 'the LOD stands in V2.2\'s ghost group, whose own figure is hidden');
    assert.ok(mid.meshes >= 1 && mid.meshes <= 6, `at most 6 meshes (${mid.meshes})`);
    assert.ok(mid.draws >= 1 && mid.draws <= 6, `at most 6 draws (${mid.draws})`);
    assert.equal(mid.shadow, true, 'castShadow as V2.2\'s figure');
    assert.equal(mid.name, death.short, '.replay-name is still the archetype shortName');
    assert.ok(mid.tagShown && mid.tag.includes('OMEN') && mid.tag.includes(death.codename), `agent tag: ${mid.tag}`);
    assert.equal(mid.reused, false);
    // the compact recap during the kill cam: inside the viewport, bottom-left and narrow, below the replay view's centre,
    // clear of the progress bar, the skip prompt and the agent tag (once V2.2's 0.2 s slide to the bottom-left and its
    // fade have finished: waited on the element's own state, no fixed sleep)
    await page.waitForFunction(() => {
        const el = document.getElementById('death-recap'), cs = getComputedStyle(el);
        return cs.transform === 'none' && cs.opacity === '1' && el.getAnimations().length === 0;
    }, null, { timeout: 30000 });
    const fit = await evaluate(() => {
        const r = (sel) => { const x = document.querySelector(sel).getBoundingClientRect(); return { l: x.left, t: x.top, r: x.right, b: x.bottom }; };
        const over = (p, q) => p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b;
        const rc = r('#death-recap'), sk = r('#replay-overlay .replay-skip'), tg = r('#replay-overlay .replay-agent'), pr = r('#replay-overlay .replay-progress');
        // nothing in the panel reaches past its edges
        const clipped = [...document.querySelectorAll('#death-recap *')].filter((el) => { const x = el.getBoundingClientRect(); return x.width > 0 && (x.left < rc.l - 1 || x.right > rc.r + 1 || x.top < rc.t - 1 || x.bottom > rc.b + 1); }).length;
        const shown = (sel) => [...document.querySelectorAll(sel)].some((el) => el.getBoundingClientRect().width > 0);
        // the replay view between the letterbox bars (each 9vh) is centred on the viewport's middle
        const barT = document.querySelector('#replay-overlay .replay-bar.top').getBoundingClientRect().bottom, barB = document.querySelector('#replay-overlay .replay-bar.bottom').getBoundingClientRect().top;
        return { vw: innerWidth, vh: innerHeight, rc, centre: (barT + barB) / 2, inside: rc.l >= 0 && rc.t >= 0 && rc.r <= innerWidth && rc.b <= innerHeight, skip: over(rc, sk), tag: over(rc, tg), progress: over(rc, pr),
            clipped, active: document.body.classList.contains('replay-active'), text: document.getElementById('death-recap').innerText,
            how: shown('#death-recap .v23-recap-how'), foot: shown('#death-recap .death-recap-foot'), rows: [...document.querySelectorAll('#death-recap .v23-recap-rows .death-recap-row')].filter((el) => el.getBoundingClientRect().width > 0).length };
    });
    assert.deepEqual([fit.vw, fit.vh, fit.active], [480, 270, true]);
    assert.ok(fit.inside, `the recap fits 480x270: ${JSON.stringify(fit.rc)}`);
    assert.ok(fit.rc.t > fit.centre, `the recap stays below the replay view's vertical centre (${fit.centre}): ${JSON.stringify(fit.rc)}`);
    assert.ok(fit.rc.l <= 24 && fit.rc.r <= fit.vw * 0.6 + 13, `bottom-left and narrow during the replay: ${JSON.stringify(fit.rc)}`);
    assert.equal(fit.progress, false, 'the recap leaves the progress bar clear');
    assert.equal(fit.skip, false, 'the recap leaves the skip prompt clear');
    assert.equal(fit.tag, false, 'the recap leaves the agent tag clear');
    assert.equal(fit.clipped, 0);
    assert.deepEqual([fit.how, fit.foot, fit.rows], [false, false, 1], 'during the clip: the killer line and one took / dealt row');
    for (const s of ['KILLED BY', death.short, 'OMEN', 'took', 'dealt']) assert.ok(fit.text.includes(s), `the compact replay recap shows ${s}: ${fit.text}`);

    // ---- replay frames: B's old life, its death, its new life; the live world back bit-exact after each ------------
    // (compared with the baseline taken in the pending window, before any replay frame was drawn, and checked against
    // the live archetypes independently of SCREENS)
    const frame = await evaluate((oldArch) => {
        const b = __b, slot = b.slot | 0;
        const st = V23.replay._stats, k0 = st.kitOverrides, a0 = st.archOverrides;
        const out = { now: __snap() === __base, nowRest: __restCheck(), liveTorso: b.leaves[0].material.color.toArray(), restOld: __restOf(oldArch)[0], restNew: __restOf(b.archetype)[0] };
        const oldA = ENEMY_ARCHETYPES[oldArch];
        // the recorded frames' own times: B's last frame before its death, its first while toppling, its second after
        // the respawn (a bracket at a record's time draws that record)
        const R = replayRec, ts = [];
        for (let j = 0; j < R.count; j++) ts.push(R.t[(R.head - R.count + j + R.N) % R.N]);
        const before = ts.filter((t) => t < __bKilledAt), dying = ts.filter((t) => t > __bKilledAt && t < __respawnAt), fresh = ts.filter((t) => t > __respawnAt);
        out.times = [before.length, dying.length, fresh.length];
        for (const [name, t] of [['old', before[before.length - 1]], ['dying', dying[0]], ['new', fresh[1]]]) {
            replayDirector.pt = t; replayDirector.lastReal = performance.now();
            replayDirector.beginFrame(performance.now());
            const pg = b.page, k = pg ? pg.members.indexOf(b) : -1, s = V23.bots._state.slots[slot];
            out[name] = { rep: s.rep, arch: s.arch, scale: b.mesh.scale.toArray(), kitY: pg && k >= 0 ? pg.kit.userData.v23.attr.getY(k) : null, shown: b.renderActive,
                torso: b.leaves[0].material.color.toArray(), sx: oldA.scale.x };
            replayDirector.endFrame();
            out[name].intact = __snap() === __base;
            out[name].rest = __restCheck();
        }
        out.kit = st.kitOverrides - k0; out.archN = st.archOverrides - a0; out.liveIntact = st.liveIntact; out.fix = st.restoreFix;
        return out;
    }, setup.bArch);
    assert.equal(frame.now, true, 'the live world during the clip equals the pre-clip baseline');
    assert.deepEqual(frame.nowRest, [], 'during the clip (between frames): no override left, rest colours and scale');
    assert.equal(frame.old.shown, true);
    assert.equal(frame.old.rep, AGENT_INDEX('sage'), 'before the respawn: the recorded agent (Sage) is drawn');
    assert.equal(frame.old.kitY, live0.kitY, 'before the respawn: Sage\'s kit colour in the page\'s instanceKit');
    assert.equal(frame.old.arch, ARCH_INDEX(setup.bArch), 'before the respawn: the recorded archetype');
    assert.ok(Math.abs(frame.old.scale[0] - frame.old.sx) < 1e-9, 'and its scale');
    assert.deepEqual(frame.old.torso, frame.restOld, 'and its rest torso colour (the old archetype\'s, linear as BOTKIT sets it)');
    assert.notDeepEqual(frame.old.torso, frame.liveTorso, 'which is not the live torso colour');
    assert.deepEqual(frame.liveTorso, frame.restNew, 'the live torso is the live archetype\'s rest colour');
    assert.deepEqual(frame.new.torso, frame.restNew, 'after the respawn: the live archetype\'s torso colour');
    assert.ok(frame.times[0] > 0 && frame.times[1] > 0 && frame.times[2] > 1, `records before, during and after: ${frame.times}`);
    assert.equal(frame.dying.shown, true, 'its toppling body is drawn');
    assert.equal(frame.dying.rep, AGENT_INDEX('sage'), 'as the agent it was');
    assert.equal(frame.new.shown, true);
    assert.equal(frame.new.rep, -1, 'after the respawn: its live agent (no override)');
    assert.equal(frame.new.kitY, kitNew, 'after the respawn: Brimstone\'s kit colour');
    assert.deepEqual(frame.new.scale, resp.scale, 'and the new archetype\'s scale');
    for (const n of ['old', 'dying', 'new']) {
        assert.equal(frame[n].intact, true, `${n}: the live world is restored bit-exact (against the pre-clip baseline)`);
        assert.deepEqual(frame[n].rest, [], `${n}: no override left, every live bot at its rest colours and scale`);
    }
    assert.ok(frame.kit >= 1 && frame.archN >= 1);
    assert.equal(frame.liveIntact, true);
    assert.equal(frame.fix, 0);
    await frames(3);
    assert.equal(await evaluate(() => { const b = __b, pg = b.page; return pg.kit.userData.v23.attr.getY(pg.members.indexOf(b)); }), kitNew, 'the live instanceKit is repacked after the replay frames');

    // ---- skips: Space (V2.2), then the clip ends, the ghost and tag go, you respawn ---------------------------------
    await evaluate(() => { window.__clip = replayDirector.clip; });
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !replayDirector.clip, null, { timeout: 30000 });
    const ended = await evaluate(() => ({ same: __snap() === __base, rest: __restCheck() }));
    assert.deepEqual(ended, { same: true, rest: [] }, 'after the clip: the live world equals the pre-clip baseline, no override left');
    await page.waitForFunction(() => game.health === 100 && !replayDirector.busy(), null, { timeout: 60000 });
    const done = await evaluate(() => ({ skipped: __clip.skipped === true, lod: V23.replay._state.ghost.lod, kids: replayDirector.ghost.children.every((c) => c.visible), ghost: replayDirector.ghost.visible,
        tag: document.querySelector('.replay-agent').classList.contains('visible') }));
    assert.deepEqual(done, { skipped: true, lod: null, kids: true, ghost: false, tag: false });

    // a death, then a skip by `how`; prep runs right after the death (in the pending window)
    const cycle = async (how, prep) => {
        await evaluate(() => { game.shield = 0; for (let i = 0; i < 8 && game.health > 0; i++) takeDamage(25, __a.mesh.position, { enemy: __a, weapon: V23.replay.weaponLabel(__a) }); });
        if (prep) await evaluate(prep);
        await page.waitForFunction(() => !!replayDirector.clip, null, { timeout: 30000 });
        await evaluate(() => { window.__clip = replayDirector.clip; window.__md0 = __md; window.__tap0 = V23.replay._stats.tapSkips; });
        const r = await how();
        await page.waitForFunction(() => !replayDirector.clip, null, { timeout: 30000 });
        const out = await evaluate(() => ({ skipped: __clip.skipped === true, md: __md - __md0, taps: V23.replay._stats.tapSkips - __tap0, reused: __clip.v23Reused }));
        await page.waitForFunction(() => game.health === 100 && !replayDirector.busy(), null, { timeout: 60000 });
        return Object.assign(out, r || {});
    };
    // Enter, with the killer respawned as another agent inside the pending window (a reused record)
    const enter = await cycle(async () => {
        const r = await evaluate(() => {
            replayDirector.pt = replayDirector.clip.from + 200; replayDirector.lastReal = performance.now();
            replayDirector.beginFrame(performance.now());
            const rep = V23.bots._state.slots[__a.slot | 0].rep;
            replayDirector.endFrame();
            return { rep, live: __a.lookIdx, tag: document.querySelector('.replay-agent').textContent };
        });
        await page.keyboard.press('Enter');
        return r;
    }, () => {
        const a = __a, p = a.mesh.position.clone();
        damageEnemyActor(a, 9999, performance.now(), Date.now(), 'Vandal', 'torso');
        activateEnemy(a, p.x, 0, p.z, a.archetype);
        a.agentId = 'viper'; a.lookIdx = AGENT_ORDER.indexOf('viper'); a.colorDirty = true;
    });
    assert.equal(enter.skipped, true, 'Enter skips');
    assert.equal(enter.reused, true, 'the killer\'s respawn inside the window is flagged');
    assert.equal(enter.rep, AGENT_INDEX('omen'), 'and its recorded life replays as the agent it was');
    assert.equal(enter.live, AGENT_INDEX('viper'));
    assert.ok(enter.tag.includes('OMEN'), 'the tag names the killer\'s agent at the death');
    // pad A held into the clip: no skip on the first frames; a new press skips
    const pad = await cycle(async () => {
        await frames(6);
        const held = await evaluate(() => ({ clip: !!replayDirector.clip && !replayDirector.clip.skipped, primed: V23.replay._stats.padPrimed }));
        await evaluate(() => { window.__pad = __mkPad(false); });
        await frames(2);
        await evaluate(() => { window.__pad = __mkPad(true); });
        await frames(3);
        await evaluate(() => { window.__pad = null; });
        return held;
    }, () => { window.__pad = __mkPad(true); });
    assert.equal(pad.clip, true, 'an A held into the clip does not skip it');
    assert.ok(pad.primed >= 1);
    assert.equal(pad.skipped, true, 'a new A press skips');
    // a mouse click on the skip prompt (the game's own mousedown never sees it)
    const click = await cycle(async () => {
        const box = await (await page.$('#replay-overlay .replay-skip')).boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    });
    assert.deepEqual([click.skipped, click.taps, click.md], [true, 1, 0], 'a click on .replay-skip skips');
    // a touch press
    const touch = await cycle(async () => {
        await evaluate(() => { const el = document.querySelector('#replay-overlay .replay-skip'), r = el.getBoundingClientRect(); el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true, cancelable: true, clientX: r.x + 4, clientY: r.y + 4 })); });
    });
    assert.deepEqual([touch.skipped, touch.taps, touch.md], [true, 1, 0], 'a tap on .replay-skip skips');

    // ---- killCam off: no clip, V2.2's 3 s respawn ----------------------------------------------------------------------
    await evaluate(() => document.querySelector('#setting-killcam-pills [data-killcam="off"]').click());
    const off = await evaluate(() => { game.shield = 0; for (let i = 0; i < 8 && game.health > 0; i++) takeDamage(25, __a.mesh.position, { enemy: __a }); window.__deadAt = performance.now(); return !!replayDirector.pending; });
    assert.equal(off, false, 'killCam off: no clip');
    await page.waitForFunction(() => game.health === 100, null, { timeout: 60000 });
    assert.ok(await evaluate(() => performance.now() - __deadAt >= 2900), 'the 3 s respawn');
    // the compact recap with the kill cam off (two sources: a mortar and the killer), measured settled: the respawn's
    // V2.2 callback is held (afterReplays keeps it) and run once the panel is measured
    await evaluate(() => {
        window.__ar = replayDirector.afterReplays;
        replayDirector.afterReplays = function (fn) { window.__heldRespawn = fn; };
        game.shield = 25;
        takeDamage(9, __a.mesh.position, { label: 'Incendiary Mortar' });
        for (let i = 0; i < 10 && game.health > 0; i++) takeDamage(22, __a.mesh.position, { enemy: __a, weapon: V23.replay.weaponLabel(__a) });
    });
    await page.waitForFunction(() => typeof __heldRespawn === 'function', null, { timeout: 30000 });
    await recapSettled();
    const offFit = await recapFit();
    assertFit(offFit, 'kill cam off');
    assert.equal(offFit.rows, 2, 'kill cam off: both sources shown');
    await evaluate(() => { replayDirector.afterReplays = __ar; const fn = __heldRespawn; window.__heldRespawn = null; replayDirector.afterReplays(fn); });
    await page.waitForFunction(() => game.health === 100, null, { timeout: 60000 });
    await evaluate(() => document.querySelector('#setting-killcam-pills [data-killcam="on"]').click());

    // ---- a mortar death: its caster in the recap, no kill cam, the 3 s respawn ----------------------------------------
    const mortar = await evaluate(() => {
        const b = __b;
        const caster = { enemy: b, slot: b.slot, generation: b.generation, agentId: b.agentId, archetype: b.archetype };   // BOTUTIL's hz.caster
        game.shield = 0;
        for (let i = 0; i < 40 && game.health > 0; i++) takeDamage(4, b.mesh.position, { label: 'Incendiary Mortar', caster: caster });
        window.__deadAt = performance.now();
        return { pending: !!replayDirector.pending, busy: replayDirector.busy(), text: document.getElementById('death-recap').innerText, name: AGENT_DEFS[b.agentId].name,
            codename: V23.core.resolve(b.agentId).codename, label: ENEMY_ARCHETYPES[b.archetype].label, hp: `HP ${Math.round(b.health)}/${b.maxHealth}` };
    });
    assert.equal(mortar.pending, false, 'a utility death starts no kill cam (as V2.2)');
    for (const s of ['KILLED BY', 'Incendiary Mortar', 'cast by', mortar.name, mortar.codename, mortar.label, mortar.hp])
        assert.ok(mortar.text.includes(s), `the mortar recap shows ${s}: ${mortar.text}`);
    await page.waitForFunction(() => game.health === 100, null, { timeout: 60000 });
    assert.ok(await evaluate(() => performance.now() - __deadAt >= 2900), 'the respawn keeps its 3 s timer');

    // ---- V2.3 (EP-C, C37): every agent's killcam kit and tag text -------------------------------------------------------
    // bot A's live pack as each agent (agentId and lookIdx set, one frame), then A back as its own agent with kitRep naming
    // that agent (one frame: the same instanceKit row), then kitRep(A, null) (one frame: A's own row, bit-exact); the cell
    // is printed before any assertion
    const kcIds = await evaluate((role) => AGENT_ORDER.filter((id) => !role || AGENT_DEFS[id].role === role), ROLE);
    await evaluate(() => {
        window.__kcRow = () => { const a = __a, pg = a.page, k = pg ? pg.members.indexOf(a) : -1, A = pg && pg.kit.userData.v23.attr; return k >= 0 ? Array.from(A.array.slice(k * A.itemSize, (k + 1) * A.itemSize)) : null; };
        window.__kcOwn = [__a.agentId, __a.lookIdx];
    });
    await frames(1);
    const kcBase = await evaluate(() => __kcRow());
    const KC_COL = 'killcam identity (kit and agent tag)', kcBad = [];
    for (const id of kcIds) {
        await evaluate((id) => { const a = __a; a.agentId = id; a.lookIdx = AGENT_ORDER.indexOf(id); a.colorDirty = true; }, id);
        await frames(1);
        const k1 = await evaluate((id) => {
            const live = __kcRow(), a = __a;
            a.agentId = __kcOwn[0]; a.lookIdx = __kcOwn[1]; a.colorDirty = true;
            return { live, took: V23.bots.kitRep(a, { agentId: id }), codename: V23.core.resolve(id).codename || '' };
        }, id);
        await frames(1);
        const rep = await evaluate(() => { const r = __kcRow(); V23.bots.kitRep(__a, null); return r; });
        await frames(1);
        const back = await evaluate(() => __kcRow());
        const same = (x, y) => !!x && !!y && JSON.stringify(x) === JSON.stringify(y);
        const ok = k1.took === true && same(k1.live, rep) && same(back, kcBase) && k1.codename.length > 0;
        const detail = `kitRep ${k1.took ? 'took' : 'refused'} ${id}: instanceKit ${same(k1.live, rep) ? 'equals' : 'differs from'} the live pack ([${(k1.live || []).map((v) => +v.toFixed(3)).join(', ')}]), ` +
            `restored ${same(back, kcBase) ? 'bit-exact' : 'NOT bit-exact'}; codename '${k1.codename}'; the agent tag's DOM path proven once, with Omen`;
        matrix(id, KC_COL, ok, detail);
        if (!ok) kcBad.push(id + ': ' + detail);
    }
    assert.ok(kcBase && kcBase.length > 0, 'A is on a page with an instanceKit row');
    assert.deepEqual(kcBad, [], `every agent's killcam kit through kitRep equals its live pack and restores (${kcIds.length} agents${ROLE ? ', ROLE ' + ROLE : ''})`);
    assert.deepEqual(await evaluate(() => [__a.agentId, __a.lookIdx, V23.bots._state.slots[__a.slot | 0].rep]), [await evaluate(() => __kcOwn[0]), await evaluate(() => __kcOwn[1]), -1], 'A is its own agent again, no override');

    // ---- Agent Identity off: V2.2's ghost, no tag, no override, no agent in the recap -----------------------------------
    await evaluate(() => document.querySelector('#setting-agent-identity-pills [data-agentidentity="off"]').click());
    const offRun = await evaluate(() => {
        game.shield = 0;
        for (let i = 0; i < 8 && game.health > 0; i++) takeDamage(25, __a.mesh.position, { enemy: __a, weapon: V23.replay.weaponLabel(__a) });
        return { identity: V23.core.enabled(), pending: !!replayDirector.pending, recap: document.getElementById('death-recap').innerText, weapon: V23.replay.weaponLabel(__a).name };
    });
    assert.deepEqual([offRun.identity, offRun.pending], [false, true]);
    assert.ok(!/VIPER|OMEN|CONTROLLER/.test(offRun.recap), `no agent in the recap with identity off: ${offRun.recap}`);
    assert.ok(offRun.recap.includes(offRun.weapon) && /took \d+/.test(offRun.recap), 'the telemetry fields stay');
    await page.waitForFunction(() => !!replayDirector.clip, null, { timeout: 30000 });
    const offClip = await evaluate(() => {
        const b = __b, st = V23.replay._stats, k0 = st.kitOverrides, a0 = st.archOverrides, keep = b.lookIdx, keepArch = b.archetype;
        b.lookIdx = (b.lookIdx + 1) % AGENT_ORDER.length;   // a mismatch with every recorded frame of B
        b.archetype = b.archetype === 'rusher' ? 'standard' : 'rusher';
        replayDirector.pt = replayDirector.clip.from + 300; replayDirector.lastReal = performance.now();
        replayDirector.beginFrame(performance.now());
        const s = V23.bots._state.slots[b.slot | 0];
        const r = { rep: s.rep, arch: s.arch, kit: st.kitOverrides - k0, archN: st.archOverrides - a0, lod: V23.replay._state.ghost.lod, kids: replayDirector.ghost.children.every((c) => c.visible),
            tag: document.querySelector('.replay-agent').classList.contains('visible') };
        replayDirector.endFrame();
        b.lookIdx = keep; b.archetype = keepArch;
        return r;
    });
    assert.deepEqual(offClip, { rep: -1, arch: -1, kit: 0, archN: 0, lod: null, kids: true, tag: false }, 'identity off: V2.2\'s replay picture');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => game.health === 100 && !replayDirector.busy(), null, { timeout: 60000 });
    await evaluate(() => document.querySelector('#setting-agent-identity-pills [data-agentidentity="on"]').click());

    // ---- the dissolve: a frame recorded while a bot was alive draws no dissolve, though the bot dissolves live ---------
    // (design 9.8 and 13.1: the replay shows the recorded death). B dies, its live dissolve passes 0.3, and a replay
    // frame (a highlight clip, as the director draws one) is drawn from its last record before the death
    await page.waitForFunction(() => replayRec.recording && replayRec.count > 20, null, { timeout: 60000 });
    // B's respawn is a wall-clock event 10 s after the kill, while its topple and dissolve run in game time: on CI's
    // software rendering 10 s of wall time is about 1 s of game time, and B came back (hit false, topple at 1.08 s, the
    // dissolve starting at 1.55 s) before its dissolve passed 0.3. The respawn is held while the dissolve is read and put
    // back after it
    await evaluate(() => {
        window.__cKilledAt = performance.now(); damageEnemyActor(__b, 9999, performance.now(), Date.now(), 'Vandal', 'torso');
        window.__respawnHeld = actorEvents.filter((ev) => ev.actor === __b && ev.generation === __b.generation);
        for (const ev of __respawnHeld) { ev.heldAt = ev.at; ev.at = Infinity; }
    });
    await page.waitForFunction(() => { const s = V23.bots._state.slots[__b.slot | 0]; return __b.hit && __b.renderActive && s && s.d > 0.3; }, null, { timeout: 240000, polling: 100 }).catch(async (e) => {
        const st = await evaluate(() => { const s = V23.bots._state.slots[__b.slot | 0], a = s && s.anim; return { held: __respawnHeld.length, hit: __b.hit, shown: __b.renderActive, active: __b.isActive, d: s && s.d, t: a && a.t, lieT: a && a.lieT, frame: frameIndex, sinceKill: Math.round(performance.now() - __cKilledAt) }; });
        throw new Error(`B's live dissolve never passed 0.3 while drawn: ${JSON.stringify(st)} (${e.message})`);
    });
    const dz = await evaluate(() => {
        const b = __b, slot = b.slot | 0, R = replayRec, S = V23.bots._state.slots[slot];
        const w = () => { const pg = b.page, k = pg ? pg.members.indexOf(b) : -1; return pg && pg.kit && k >= 0 ? pg.kit.userData.v23.attr.getW(k) : null; };
        const frac = (x) => (x === null ? null : x - Math.floor(x + 1e-4));   // instanceKit w = flags (1, +2 a flash) + the dissolve
        const recs = [];
        for (let j = 0; j < R.count; j++) { const i = (R.head - R.count + j + R.N) % R.N; recs.push({ t: R.t[i], q: R.arch[i * R.E + slot] >> 3, a: R.arch[i * R.E + slot] & 7 }); }
        const before = recs.filter((r) => r.t < __cKilledAt), after = recs.filter((r) => r.t > __cKilledAt);
        const out = { liveD: S.d, liveW: frac(w()), hit: b.hit, qBefore: before[before.length - 1].q, aBefore: before[before.length - 1].a, archWant: ENEMY_ARCHETYPE_ORDER.indexOf(b.archetype) + 1,
            qNewest: after[after.length - 1].q, qAfterMax: Math.max(...after.map((r) => r.q)) };
        const calls = [], kr = V23.bots.kitRep;
        V23.bots.kitRep = function (e, rec) { if (e === b && rec) calls.push({ lookIdx: rec.lookIdx, d: rec.d, orb: rec.orb }); return kr.apply(this, arguments); };
        const draw = (t) => {
            replayDirector.clip = { kind: 'highlight', from: t - 100, to: t + 60000, slowFrom: t + 1e9, slowRate: 1, tag: 'TEST', name: 'TEST', color: '#fff' };
            replayDirector.pt = t; replayDirector.lastReal = performance.now(); replayDirector.lastShotT = t;
            replayDirector.beginFrame(performance.now());
            const r = { shown: b.renderActive, hit: b.hit, w: frac(w()), rep: S.rep, call: calls[calls.length - 1] || null };
            replayDirector.endFrame();
            replayDirector.clip = null;
            r.hitAfter = b.hit;
            r.same = __snap();
            return r;
        };
        const live = __snap();
        out.alive = draw(before[before.length - 1].t);
        out.alive.same = out.alive.same === live;
        out.dying = draw(after[after.length - 1].t);
        out.dying.same = out.dying.same === live;
        V23.bots.kitRep = kr;
        out.liveIntact = V23.replay._stats.liveIntact;
        // V2.3 (gate): B's topple (and with it its dissolve clock) held from here until the live pack is read below, so
        // the read does not race the dissolve's end on a slow machine (frames(3) at load 16 took B past its last dissolve
        // frame: the value read 0); V23.bots.deathStep (H26) returning true skips V2.2's topple step for B alone
        const ds = V23.bots.deathStep;
        window.__dsHeld = ds;
        V23.bots.deathStep = function (actor) { return actor === __b ? true : ds.apply(this, arguments); };
        return out;
    });
    assert.equal(dz.hit, true);
    assert.ok(dz.liveW > 0.3, `B dissolves live (instanceKit w fraction ${dz.liveW})`);
    assert.deepEqual([dz.qBefore, dz.aBefore], [0, dz.archWant], 'the record before the death: a living life (q 0) and the archetype in bits 0-2');
    assert.ok(dz.qAfterMax > 1 && dz.qNewest >= 1, `the records after the death carry its dissolve (q ${dz.qNewest}, max ${dz.qAfterMax})`);
    assert.ok((dz.qAfterMax - 1) / 30 <= dz.liveD + 0.04, 'the recorded dissolve never runs ahead of the live one');
    assert.equal(dz.alive.shown, true, 'the frame recorded alive draws B');
    assert.ok(Math.abs(dz.alive.w) < 1e-6, `the frame recorded alive draws no dissolve (instanceKit w fraction ${dz.alive.w})`);
    assert.equal(dz.alive.hit, true, 'the live death flag is untouched by the replay frame');
    assert.deepEqual(dz.alive.call, { lookIdx: AGENT_INDEX(await evaluate(() => __b.agentId)), d: 0, orb: false }, 'kitRep gets the recorded agent, dissolve 0 and no windup orb');
    assert.ok(Math.abs(dz.dying.w - (dz.qNewest - 1) / 30) < 1e-4, `the frame recorded while dissolving draws its recorded dissolve (instanceKit w fraction ${dz.dying.w}, q ${dz.qNewest})`);
    assert.ok(dz.dying.call && Math.abs(dz.dying.call.d - (dz.qNewest - 1) / 30) < 1e-9 && dz.dying.call.orb === false, `a frame recorded while dissolving passes its recorded dissolve (q - 1) / 30 and no orb to kitRep (${JSON.stringify(dz.dying.call)})`);
    assert.deepEqual([dz.alive.hitAfter, dz.dying.hitAfter, dz.alive.same, dz.dying.same, dz.liveIntact], [true, true, true, true, true], 'enemy.hit and the live world are back after each frame');
    await frames(3);
    const [dzLive, dzNow] = await evaluate(() => {
        const b = __b, pg = b.page, k = pg ? pg.members.indexOf(b) : -1, x = pg && pg.kit && k >= 0 ? pg.kit.userData.v23.attr.getW(k) : null;
        const now = V23.bots._state.slots[b.slot | 0].d;
        V23.bots.deathStep = window.__dsHeld;   // B's topple runs on
        for (const ev of __respawnHeld) { ev.at = ev.heldAt; nextActorEventAt = Math.min(nextActorEventAt, ev.at); }   // and its respawn is due again
        return [x === null ? null : x - Math.floor(x + 1e-4), now];
    });
    assert.ok(dzLive >= dz.liveD - 1e-3, `the live dissolve is packed again after the replay frames (${dzLive})`);
    assert.ok(Math.abs(dzLive - dzNow) < 1e-4, `the packed dissolve is the live one (${dzLive}, live ${dzNow})`);

    // ---- M2: Match round stats and the MVP pose ----------------------------------------------------------------------
    // push the Match into round `n`'s live phase (buy and post end now, replays stopped)
    const toLive = (n) => page.waitForFunction((n) => {
        replayDirector.stop();
        if (matchMode.phase === 'post' || (matchMode.phase === 'buy' && matchMode.round === n)) matchMode.phaseEndsAt = performance.now();
        return matchMode.phase === 'live' && matchMode.round === n;
    }, n, { timeout: 120000, polling: 100 });
    // hold: the post-round the last kill starts is held open and its card left up (toLive ends it): both are 4.5 s of wall
    // clock, which a slow runner can spend before it has read them. The card's timer is made a long one as it is set, so a
    // card set to go sooner than V2.2's 4.5 s still goes, and is still caught below
    const killAll = (hold = false) => evaluate((hold) => {
        const alive = enemyObjects.filter((x) => x.isActive && !x.hit);
        const later = window.setTimeout;
        if (hold) window.setTimeout = (fn, ms, ...rest) => later(fn, ms === 4500 ? 600000 : ms, ...rest);
        damageEnemyActor(alive[0], 9999, performance.now(), Date.now(), 'Vandal', 'head');
        for (const e of alive.slice(1)) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Vandal', 'torso');
        window.setTimeout = later;
        if (hold && matchMode.phase === 'post') matchMode.phaseEndsAt = performance.now() + 600000;
        return alive.length;
    }, hold);
    const card = () => evaluate(() => {
        const el = document.getElementById('round-mvp'), X = V23.replay._state;
        return { text: el.innerText, visible: el.classList.contains('visible'), cls: el.classList.contains('v23-pose'), cell: !!el.querySelector('.mvp-pose'),
            mvp: X.lastMvp, pose: X.lastPose ? { ok: X.lastPose.ok, agentId: X.lastPose.agentId, kind: X.lastPose.kind } : null, calls: V23.replay._stats.poseCalls,
            rs: matchMode.rs ? { you: matchMode.rs.you, byEnemy: matchMode.rs.byEnemy.filter(Boolean), dmg: matchMode.rs.dmg } : null };
    });
    const reset = await evaluate(() => {
        const r0 = V23.replay._stats.ringResets;
        window.__god = setInterval(() => { if (game.health > 0) { game.health = 100; game.shield = 50; } }, 30);
        // Squad AI off (V2.5 and later turn it on): round 2 below is lost the moment you die, to the bot that shot you; with
        // the squads your team would play on (match.test.js covers that round and the card it ends with)
        game.userSettings.aiSquad = 'off';
        tacticalDirector.setGameMode('match');
        // V2.3 (EP-B): the layout reads (getBoundingClientRect, getClientRects, getComputedStyle, elementFromPoint) made
        // between a round's end (or the match's finish) and the end of the task or animation frame it ran in: the pose is
        // placed a frame after its card, so none
        window.__endReads = []; window.__inEnd = null;
        const rec = (k) => { if (__inEnd) __endReads.push(__inEnd + ': ' + k + ' < ' + ((new Error().stack || '').split('\n')[3] || '').trim()); };
        for (const [o, k] of [[Element.prototype, 'getBoundingClientRect'], [Element.prototype, 'getClientRects'], [window, 'getComputedStyle'], [Document.prototype, 'elementFromPoint']]) {
            const f = o[k];
            o[k] = function () { rec(k); return f.apply(this, arguments); };
        }
        for (const k of ['endRound', 'finish']) {
            const f = matchMode[k];
            matchMode[k] = function () { window.__inEnd = k + ' ' + matchMode.round; queueMicrotask(() => { window.__inEnd = null; }); return f.apply(this, arguments); };
        }
        return { resets: V23.replay._stats.ringResets - r0, count: replayRec.count };
    });
    assert.ok(reset.resets >= 1 && reset.count === 0, 'a mode change empties the replay ring');
    // round 1, won, at 480x270 (the compact size: the round card's pose cell is hidden): the DOM card alone
    await toLive(1);
    const n1 = await killAll(true);
    await frames(3);   // V2.3 (EP-B): the pose is placed a frame after its card
    const c1 = await card();
    await evaluate(() => document.getElementById('round-mvp').classList.remove('visible'));   // hidden as V2.2's timeout hides it
    assert.ok(c1.visible && /ROUND 1 MVP/.test(c1.text) && /YOU/.test(c1.text) && /headshot/.test(c1.text), `V2.2's card: ${c1.text}`);
    assert.equal(c1.rs.you.kills, n1);
    assert.equal(c1.rs.you.headshots, 1);
    assert.equal(c1.rs.you.firstBlood, 1, 'first blood is yours');
    assert.equal(c1.rs.you.damage, Math.round(c1.rs.dmg));
    assert.deepEqual([c1.mvp.who, c1.mvp.agentId, c1.mvp.score], ['you', 'omen', 150 * n1 + c1.rs.you.damage + 50], 'a won round: you, scored 150 x kills + damage + 50 x first blood');
    assert.deepEqual([c1.pose && c1.pose.ok, c1.cls, c1.cell, c1.mvp.posed], [false, false, false, false], 'the compact size: the DOM card alone');
    // round 2, lost to a bot, the stage answering: the pose on the card (at 1280x720: the round card's cell is hidden at the
    // compact size)
    await evaluate(() => {
        const st = V23.stage;
        window.__stage = { rp: st.renderPose, open: st.open, close: st.close };
        window.__poses = []; window.__opens = 0; window.__closes = 0; window.__stops = 0;
        st.renderPose = function (agentId, rect, clip, ms) {
            if (!agentId) { __stops++; return false; }   // renderPose(null): stop the pose
            const c = document.querySelector('#match-result .mvp-pose') || document.querySelector('#round-mvp .mvp-pose'), cr = c ? c.getBoundingClientRect() : null;
            const host = c ? c.parentNode : null;
            __poses.push({ agentId, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, clip, ms,
                cell: cr ? { x: cr.x, y: cr.y, width: cr.width, height: cr.height, round: !!c.closest('#round-mvp'), match: !!c.closest('#match-result') } : null,
                hostPose: host ? host.classList.contains('v23-pose') : null, vw: innerWidth });
            return __stageAnswer !== false;
        };
        window.__stageAnswer = true;
        // the cell's rect once its card has settled (V2.2's slide-in finished)
        window.__cellRect = (sel) => { const c = document.querySelector(sel); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
        st.open = function (ctx) { if (ctx === 'mvp') __opens++; return __stage.open.call(this, ctx); };
        st.close = function (ctx) { if (ctx === 'mvp') __closes++; return __stage.close.call(this, ctx); };
    });
    await toLive(2);
    await page.setViewportSize({ width: 1280, height: 720 });
    await frames(3);
    // the kill cam needs history to replay: replayDirector.onPlayerDeath (V1.7) queues one only once the ring holds at
    // least 3 samples spanning over 1 s (span = age of the oldest sample - 0.1 s >= 1). The ring was emptied by the mode
    // change above and is sampled once a rendered frame (20 Hz at most), so on a slow runner round 2's live phase can be
    // reached with less than that recorded: wait for that designed state (the game's own condition) before the death
    await page.waitForFunction(() => replayRec.count >= 3 && (performance.now() - replayRec.oldest()) / 1000 - 0.1 >= 1, null, { timeout: 120000, polling: 100 });
    const lost = await evaluate(() => {
        clearInterval(__god);
        window.__start0 = V23.replay._stats.startAt;
        const e = enemyObjects.find((x) => x.isActive && !x.hit);
        game.shield = 0;
        for (let i = 0; i < 8 && game.health > 0; i++) takeDamage(25, e.mesh.position, { enemy: e, weapon: V23.replay.weaponLabel(e) });
        const cam = !!(replayDirector.pending && replayDirector.pending.clip && replayDirector.pending.clip.kind === 'killcam');
        if (matchMode.phase === 'post') matchMode.phaseEndsAt = performance.now() + 600000;   // the post-round held for the recap checks
        clearTimeout(replayDirector._mvpT);   // the card stays up for the checks (hidden below as V2.2's timeout hides it)
        return { slot: e.slot, agentId: e.agentId, clip: V23.core.resolve(e.agentId).mvp, short: ENEMY_ARCHETYPES[e.archetype].shortName, phase: matchMode.phase, cam };
    });
    assert.equal(lost.phase, 'post');
    assert.equal(lost.cam, true, 'a kill cam is queued');
    await frames(3);   // V2.3 (EP-B): the pose is placed a frame after its card
    const c2 = await card();
    const p2 = await evaluate(() => __poses.slice());
    assert.ok(c2.visible && /ROUND 2 MVP/.test(c2.text) && c2.text.includes(lost.short) && /took you down • 100 damage to you/.test(c2.text), `V2.2's card: ${c2.text}`);
    const be = c2.rs.byEnemy.find((s) => s.slot === lost.slot);
    assert.deepEqual([be.killsOnYou, be.damageToYou, be.firstBlood, be.agentIdx], [1, 100, 1, AGENT_INDEX(lost.agentId)], 'byEnemy: the kill on you, its damage and first blood');
    assert.equal(c2.rs.you.kills, 0);
    assert.deepEqual([c2.mvp.who, c2.mvp.agentId, c2.mvp.posed], ['enemy', lost.agentId, true], 'a lost round: the bot that killed you');
    assert.equal(p2.length, 1, 'renderPose called once');
    assert.deepEqual([p2[0].agentId, p2[0].clip, p2[0].ms], [lost.agentId, lost.clip, 2500], 'renderPose(agentId, rect, the look\'s mvp clip, 2500)');
    assert.ok(p2[0].cell && p2[0].cell.round, 'the .mvp-pose cell is in #round-mvp');
    assert.equal(p2[0].hostPose, false, 'the card gets v23-pose only after renderPose answers');
    // the rect is where the cell settles once V2.2's slide-in has finished (waited on the card's own animations)
    await page.waitForFunction(() => document.getElementById('round-mvp').getAnimations().length === 0, null, { timeout: 30000 });
    const settled2 = await evaluate(() => __cellRect('#round-mvp .mvp-pose'));
    for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(p2[0].rect[k] - settled2[k]) < 0.5, `renderPose got the cell's settled rect (${k}: ${p2[0].rect[k]} vs ${settled2[k]})`);
    assert.ok(p2[0].rect.width >= 16 && p2[0].rect.height >= 16);
    assert.ok(c2.cls && c2.cell, 'the card shows the pose cell');
    assert.deepEqual(await evaluate(() => [__opens, __closes, __stops]), [0, 0, 0], 'renderPose alone: no stage context opened or closed, nothing stopped');
    // the pose hides with the card (as V2.2's timeout hides it), stopped on the stage with renderPose(null)
    await evaluate(() => document.getElementById('round-mvp').classList.remove('visible'));
    await frames(2);
    assert.deepEqual(await evaluate(() => [document.getElementById('round-mvp').classList.contains('v23-pose'), !!document.querySelector('#round-mvp .mvp-pose'), __stops, __opens, __closes]), [false, false, 1, 0, 0], 'the pose hides with the card and is stopped on the stage');
    // the recap after the kill cam's clip, in the held post-round at 480x270: the compact two columns, measured
    await page.waitForFunction(() => {
        if (replayDirector.clip) { replayDirector.skip(); return false; }
        return V23.replay._stats.startAt !== __start0 && !replayDirector.busy();
    }, null, { timeout: 60000, polling: 100 });
    await page.setViewportSize({ width: 480, height: 270 });
    await frames(3);
    await recapSettled();
    const postFit = await recapFit();
    assertFit(postFit, 'Match post-round after the clip');
    assert.equal(postFit.rows, 1, 'one source (the killer)');
    assert.ok(postFit.text.includes(lost.short), `the killer's shortName: ${postFit.text}`);
    assert.equal(await evaluate(() => matchMode.phase), 'post');
    // round 3, time runs out with no contact: no data, the DOM card alone
    await toLive(3);
    await evaluate(() => { window.__god = setInterval(() => { if (game.health > 0) { game.health = 100; game.shield = 50; } }, 30); matchMode.phaseEndsAt = performance.now(); });
    await page.waitForFunction(() => matchMode.phase === 'post', null, { timeout: 60000 });
    await frames(3);
    const c3 = await card();
    assert.ok(/ROUND 3 MVP/.test(c3.text) && /ENEMY TEAM/.test(c3.text), `V2.2's card: ${c3.text}`);
    assert.deepEqual([c3.mvp.who, c3.cls, c3.cell, await evaluate(() => __poses.length)], [null, false, false, 1], 'no data: no pose');
    // round 4, won with Agent Identity off: the DOM card alone
    await evaluate(() => document.querySelector('#setting-agent-identity-pills [data-agentidentity="off"]').click());
    await toLive(4);
    await killAll();
    await frames(3);
    const c4 = await card();
    assert.deepEqual([c4.mvp.who, c4.cls, c4.cell, await evaluate(() => __poses.length)], ['you', false, false, 1], 'identity off: no pose');
    await evaluate(() => document.querySelector('#setting-agent-identity-pills [data-agentidentity="on"]').click());
    // round 5 ends the match: the match MVP (most round MVPs) beside #match-result
    await evaluate(() => { matchMode.us = matchMode.cfg.winTarget - 1; });   // first to 7 in V2.4, 13 in V2.6
    await toLive(5);
    await page.setViewportSize({ width: 1280, height: 720 });
    await frames(3);
    await killAll();
    // the post-round is ended only once the round-5 card's pose has been placed on the stage (posePlaced runs a frame
    // after the card): ending it in the card's own frame (a slow machine) lets the match pose replace a pose that never
    // reached the stage, which is (correctly) not stopped, and the stop this test counts would not exist
    await page.waitForFunction(() => {
        replayDirector.stop();
        if (matchMode.phase === 'post' && document.getElementById('round-mvp').classList.contains('v23-pose')) matchMode.phaseEndsAt = performance.now();
        return matchMode.phase === 'over';
    }, null, { timeout: 120000, polling: 100 });
    await frames(3);   // V2.3 (EP-B): the match pose is placed a frame after the result
    const fin = await evaluate(() => {
        const el = document.getElementById('match-result');
        return { text: el.innerText, mvp: V23.replay._state.lastMatchMvp, poses: __poses.slice(), cls: el.classList.contains('v23-pose'), active: game.activeAgent, clip: V23.core.resolve(game.activeAgent).mvp,
            stops: __stops, oc: [__opens, __closes] };
    });
    assert.ok(/VICTORY/.test(fin.text) && /ROUND MVPS/.test(fin.text) && /K\/D/.test(fin.text), 'V2.2\'s result screen');
    assert.deepEqual([fin.mvp.key, fin.mvp.rounds, fin.mvp.agentId], ['you', 3, fin.active], 'the match MVP: you, three round MVPs to one');
    const pm = fin.poses[fin.poses.length - 1];
    assert.ok(pm.cell && pm.cell.match, 'the match pose cell is in #match-result');
    assert.deepEqual([pm.agentId, pm.clip, pm.ms], [fin.active, fin.clip, 2500]);
    for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(pm.rect[k] - pm.cell[k]) < 0.5, `renderPose got the result cell's rect (${k})`);
    assert.ok(fin.cls && fin.mvp.posed);
    assert.equal(pm.hostPose, false, 'the result gets v23-pose only after renderPose answers');
    assert.deepEqual([fin.stops, fin.oc], [2, [0, 0]], 'the last round card\'s pose stopped when the match pose took its place; no stage context');
    // a resize while the match pose shows: the cell measured again and renderPose given its new rect; under 760x420 the
    // cell is hidden, so the pose hides (the DOM result alone)
    const n0 = fin.poses.length;
    await page.setViewportSize({ width: 1100, height: 700 });
    await page.waitForFunction((n0) => __poses.length > n0, n0, { timeout: 30000 });
    const rs1 = await evaluate(() => ({ last: __poses[__poses.length - 1], cell: __cellRect('#match-result .mvp-pose'), cls: document.getElementById('match-result').classList.contains('v23-pose') }));
    assert.equal(rs1.last.vw, 1100);
    for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(rs1.last.rect[k] - rs1.cell[k]) < 0.5, `after a resize renderPose got the result cell's new rect (${k})`);
    assert.equal(rs1.cls, true);
    await page.setViewportSize({ width: 700, height: 400 });
    await page.waitForFunction(() => !document.getElementById('match-result').classList.contains('v23-pose'), null, { timeout: 30000 });
    const rs2 = await evaluate((n) => ({ calls: __poses.length - n, cell: !!document.querySelector('#match-result .mvp-pose'), text: document.getElementById('match-result').innerText, stops: __stops }), n0 + 1);
    assert.deepEqual([rs2.calls, rs2.cell, rs2.stops], [0, false, 3], 'a cell hidden by the small-screen rule: the pose hides and is stopped, no renderPose call');
    assert.ok(/VICTORY/.test(rs2.text), 'the result screen stays');
    await page.setViewportSize({ width: 1280, height: 720 });
    await frames(2);
    // the match pose placed again (as finish places it) at this size, then leaving: the mode change hides the pose, stops
    // it on the stage and empties the ring
    await evaluate(() => { V23.replay.matchFinish(matchMode, true); });
    await frames(3);
    const again = await evaluate(() => ({ cls: document.getElementById('match-result').classList.contains('v23-pose'), cell: !!document.querySelector('#match-result .mvp-pose'), stops: __stops }));
    assert.deepEqual(again, { cls: true, cell: true, stops: 3 }, 'the match pose shows again at 1280x720');
    // V2.3 (EP-B): no layout read in any round's end or the match's finish (the pose is placed a frame later)
    assert.deepEqual(await evaluate(() => __endReads.slice(0, 8)), [], 'no getBoundingClientRect, getClientRects, getComputedStyle or elementFromPoint between a round\'s end (or the finish) and the end of its frame');
    const leave = await evaluate(() => {
        const r0 = V23.replay._stats.ringResets;
        tacticalDirector.setGameMode('wave');
        return { resets: V23.replay._stats.ringResets - r0, count: replayRec.count, cls: document.getElementById('match-result').classList.contains('v23-pose'), cell: !!document.querySelector('#match-result .mvp-pose'),
            stops: __stops, oc: [__opens, __closes] };
    });
    assert.deepEqual([leave.resets >= 1, leave.count, leave.cls, leave.cell, leave.stops, leave.oc], [true, 0, false, false, 4, [0, 0]], 'a mode change ends the match pose (stopped on the stage), no stage context');
    await evaluate(() => { clearInterval(__god); const st = V23.stage; st.renderPose = __stage.rp; st.open = __stage.open; st.close = __stage.close; });

    // ---- the round card: V2.2's slide-in kept on the stub path, a won round with no kill or damage, a resize ------------
    // (a round's end as roundEndExtras makes it: V2.2's showMvp, then the H30.22 hook, on one test match record)
    await evaluate(() => {
        window.__fm = { round: 9, stats: { plants: 0, defuses: 0 }, playerDead: false };
        window.__fakeRound = (kills, dmg) => {
            const rs = { kills: Array.from({ length: kills }, () => ({ t: 0, hs: true })), dmg: dmg, killer: null,
                you: { kills: kills, headshots: kills, damage: 0, firstBlood: kills ? 1 : 0, plants: 0, defuses: 0 }, byEnemy: [], v23: { firstBy: kills ? 'you' : null, plants0: 0, defuses0: 0 } };
            replayDirector.showMvp('<div class="round-mvp-tag">ROUND 9 MVP</div><div class="round-mvp-name">YOU</div><div class="round-mvp-stats">test</div>', 4500);
            const r0 = __endReads.length;
            window.__inEnd = 'roundMvp';
            try { V23.replay.roundMvp(__fm, true, 'TEST', rs); } finally { window.__inEnd = null; }
            clearTimeout(replayDirector._mvpT);   // the card stays up for the checks
            const el = document.getElementById('round-mvp'), X = V23.replay._state;
            return { who: X.lastMvp.who, tally: X.tally && X.tally.stats === __fm.stats ? Object.assign({}, X.tally.n) : null,
                slide: el.getAnimations().filter((a) => a.transitionProperty === 'transform').length, reads: __endReads.length - r0 };
        };
        // V2.3 (EP-B): the pose a frame after the card: its state read once it is placed
        window.__cardState = () => { const el = document.getElementById('round-mvp'); return { posed: V23.replay._state.lastMvp.posed, cls: el.classList.contains('v23-pose'), cell: !!el.querySelector('.mvp-pose') }; };
        window.__hideCard = () => { clearTimeout(replayDirector._mvpT); document.getElementById('round-mvp').classList.remove('visible'); };
    });
    const cardIdle = () => page.waitForFunction(() => { const el = document.getElementById('round-mvp'); return !el.classList.contains('visible') && el.getAnimations().length === 0; }, null, { timeout: 30000 });
    await evaluate(() => __hideCard());
    await cardIdle();
    // a stage that declines (as WP3's stub did): the DOM card alone
    await evaluate(() => { V23.stage.renderPose = () => false; });
    const slide0 = await evaluate(() => __fakeRound(1, 100));
    await frames(3);
    const slide = Object.assign(slide0, await evaluate(() => __cardState()));
    assert.deepEqual([slide.who, slide.posed, slide.cls, slide.cell, slide.reads], ['you', false, false, false, 0], 'a stage that declines: the DOM card alone (and no layout read at the round\'s end)');
    assert.equal(slide.slide, 1, 'V2.2\'s 8 px slide-in still runs on the card (no transform change from the pose path)');
    assert.deepEqual(slide.tally, { you: 1 });
    // the stage answering: a won round with no kill and no damage poses you (V2.2's card names YOU) but is not tallied
    // (V2.2's youMvp, so the match MVP agrees with ROUND MVPS); a won round with a kill: the pose, V2.2's slide-in kept,
    // and a resize gives renderPose the cell's new rect; at the compact size the round cell is hidden: the pose hides and
    // is stopped on the stage
    await evaluate(() => {
        const st = V23.stage;
        window.__poses = []; window.__stops = 0;
        st.renderPose = function (agentId, rect, clip, ms) {
            if (!agentId) { __stops++; return false; }
            const c = document.querySelector('#round-mvp .mvp-pose'), r = c ? c.getBoundingClientRect() : null;
            __poses.push({ agentId, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }, vw: innerWidth, cell: r ? { x: r.x, y: r.y, width: r.width, height: r.height } : null });
            return true;
        };
        __hideCard();
    });
    await cardIdle();
    const empty0 = await evaluate(() => Object.assign(__fakeRound(0, 0), { tallied: V23.replay._state.lastMvp.tally, agentId: V23.replay._state.lastMvp.agentId, active: game.activeAgent, calls0: __poses.length }));
    await frames(3);
    const empty = Object.assign(empty0, await evaluate(() => Object.assign(__cardState(), { calls: __poses.length })));
    assert.deepEqual([empty.who, empty.posed, empty.cls, empty.cell, empty.calls0, empty.calls, empty.agentId, empty.reads], ['you', true, true, true, 0, 1, empty.active, 0], 'a won round with no kill and no damage: your agent posed on the card (it names YOU), a frame after it (no layout read at the round\'s end)');
    assert.deepEqual([empty.tallied, empty.tally], [false, { you: 1 }], 'and not tallied (V2.2\'s youMvp)');
    await evaluate(() => __hideCard());
    await cardIdle();
    assert.deepEqual(await evaluate(() => [__stops, !!document.querySelector('#round-mvp .mvp-pose')]), [1, false], 'the pose hides with its card and is stopped on the stage');
    const shown0 = await evaluate(() => __fakeRound(1, 100));
    await frames(3);
    const shown = Object.assign(shown0, await evaluate(() => __cardState()));
    assert.deepEqual([shown.posed, shown.cls, shown.cell, shown.slide, shown.tally, shown.reads], [true, true, true, 1, { you: 2 }, 0], 'the pose on the card, V2.2\'s slide-in kept, tallied');
    await page.waitForFunction(() => document.getElementById('round-mvp').getAnimations().length === 0, null, { timeout: 30000 });
    const settled = await evaluate(() => ({ first: __poses[__poses.length - 1], cell: __cellRect('#round-mvp .mvp-pose'), n: __poses.length }));
    for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(settled.first.rect[k] - settled.cell[k]) < 0.5, `renderPose got the round cell's settled rect (${k}: ${settled.first.rect[k]} vs ${settled.cell[k]})`);
    // V2.3 (EP-B): measured a frame after the card's write, still mid-slide (V2.2's translateY(-8px) to 0 over 0.25 s), and the
    // rect is where the card settles (above)
    const dy = settled.first.rect.y - settled.first.cell.y;
    assert.ok(dy > 0.5 && dy < 8.5, `measured mid-slide (the card ${dy.toFixed(2)} px above where it settles), the rect is where the card settles`);
    await page.setViewportSize({ width: 1100, height: 700 });
    await page.waitForFunction((n) => __poses.length > n, settled.n, { timeout: 30000 });
    const resized = await evaluate(() => ({ last: __poses[__poses.length - 1], cell: __cellRect('#round-mvp .mvp-pose'), cls: document.getElementById('round-mvp').classList.contains('v23-pose'), n: __poses.length }));
    assert.equal(resized.last.vw, 1100);
    for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(resized.last.rect[k] - resized.cell[k]) < 0.5, `after a resize renderPose got the round cell's new rect (${k})`);
    assert.equal(resized.cls, true);
    await page.setViewportSize({ width: 480, height: 270 });
    await page.waitForFunction(() => !document.getElementById('round-mvp').classList.contains('v23-pose'), null, { timeout: 30000 });
    const compact = await evaluate((n) => ({ calls: __poses.length - n, cell: !!document.querySelector('#round-mvp .mvp-pose'), stops: __stops, visible: document.getElementById('round-mvp').classList.contains('visible'), text: document.getElementById('round-mvp').innerText }), resized.n);
    assert.deepEqual([compact.calls, compact.cell, compact.stops, compact.visible], [0, false, 2, true], 'at the compact size the round cell is hidden: the pose hides and is stopped, no renderPose call, the DOM card stays');
    assert.ok(/ROUND 9 MVP/.test(compact.text) && /YOU/.test(compact.text), `V2.2's card: ${compact.text}`);
    await evaluate(() => __hideCard());
    await cardIdle();
    await evaluate(() => { V23.stage.renderPose = __stage.rp; });
    // V2.3 (coordinator): WP3's real stage. At 1280x720 a won round's card poses your agent: the stage pass draws the
    // figure in the card's cell in its MVP clip, holds the clip's last frame while the card stays, and closes (0 stage
    // draws) when the card hides
    await page.setViewportSize({ width: 1280, height: 720 });
    await frames(2);
    const real0 = await evaluate(() => Object.assign(__fakeRound(1, 100), { r0: V23.stage._state().stats.renders }));
    await frames(1);
    await page.waitForFunction(() => !!V23.stage._state().ctx.mvp || V23.replay._state.lastMvp.posed !== false, null, { timeout: 30000 });
    const real = Object.assign(real0, await evaluate(() => {
        const s = V23.stage._state();
        return Object.assign(__cardState(), { active: s.active, ctx: s.ctx.mvp, fig: s.figAgent, clip: s.clip, agent: game.activeAgent, look: V23.core.resolve(game.activeAgent).mvp });
    }));
    assert.ok(typeof real.look === 'string' && real.look.length > 0, `your look names its MVP clip (${real.look})`);
    assert.deepEqual([real.posed, real.cls, real.cell, real.active, real.ctx, real.fig, real.clip], [true, true, true, true, true, real.agent, real.look],
        'the real stage: the card shows the pose cell and the stage poses your agent in its look\'s MVP clip');
    await page.waitForFunction(() => document.getElementById('round-mvp').getAnimations().length === 0, null, { timeout: 30000 });
    await frames(3);
    const drawn = await evaluate(() => { const s = V23.stage._state(); return { rect: s.rect, cell: __cellRect('#round-mvp .mvp-pose'), renders: s.stats.renders, draws: s.stats.lastDraws }; });
    assert.ok(drawn.renders > real.r0 && drawn.draws > 0, `the stage pass draws the figure (${drawn.renders - real.r0} passes, ${drawn.draws} draws)`);
    const rectOf = (r) => [r.x, r.y, r.w, r.h], cellOf = (c) => [c.x, c.y, c.width, c.height];
    rectOf(drawn.rect).forEach((v, i) => assert.ok(Math.abs(v - cellOf(drawn.cell)[i]) < 1, `the stage draws in the cell's rect (${rectOf(drawn.rect)} vs ${cellOf(drawn.cell)})`));
    await page.waitForFunction(() => { const p = V23.stage._state().pose; return !!p && p.t >= p.dur; }, null, { timeout: 120000, polling: 100 });
    await frames(2);
    const held = await evaluate(() => { const s = V23.stage._state(), b = JSON.stringify(V23.stage._pose().bones); return { active: s.active, ctx: s.ctx.mvp, clip: s.clip, b, draws: s.stats.lastDraws }; });
    await frames(2);
    const held2 = await evaluate(() => JSON.stringify(V23.stage._pose().bones));
    assert.deepEqual([held.active, held.ctx, held.clip, held.draws > 0, held.b === held2], [true, true, real.look, true, true], 'after the clip, its last frame is held while the card stays');
    await evaluate(() => __hideCard());
    await cardIdle();
    await frames(2);
    const shut = await evaluate(() => { const s = V23.stage._state(); return { active: s.active, ctx: s.ctx.mvp, renders: s.stats.renders, cell: !!document.querySelector('#round-mvp .mvp-pose') }; });
    await frames(3);
    const shut2 = await evaluate(() => V23.stage._state().stats.renders);
    assert.deepEqual([shut.active, shut.ctx, shut.cell, shut2 - shut.renders], [false, false, false, 0], 'the card hidden: the pose stopped, the stage closed, 0 stage passes');
    await page.setViewportSize({ width: 480, height: 270 });
    await frames(3);
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(watermark, watermark0);
    assert.equal(programs, watermark, 'programs == watermark');
    assert.equal(stalls, 0, 'no first-use stall');
    // a map change empties the ring too (design 13.1: no kill cam replays old-map positions)
    const map = await evaluate(() => {
        const r0 = V23.replay._stats.ringResets;
        tacticalDirector.cycleMapPreset('bind');
        return { resets: V23.replay._stats.ringResets - r0, count: replayRec.count, map: game.mapPreset };
    });
    assert.deepEqual([map.map, map.resets >= 1, map.count], ['bind', true, 0], 'a map change empties the replay ring');
    const rr = await evaluate(() => ({ calls: __rr.calls, sites: __rr.sites }));
    assert.equal(rr.calls, 0, `no Math.random call while a V23.replay function runs: ${rr.sites.join(' | ')}`);
    assert.deepEqual(errors, []);
});

// V2.3 (gate; EP-B): your agent's world LOD (the killcam ghost) around an agent change, in normal play (a fresh boot, Agent
// Identity on, the bots frozen, the wingmen off):
//  - a Lock In through the in-game picker (lockInPickerAgent: selectAgent, onAgentLocked, toggleAgentPicker(false), so
//    play resumes in the same call and no staged step comes between) queues that agent's world LOD first (CORE's
//    onAgentChanged; V2.3 (EP-B): the gate built it there, 2-40 ms in the Lock In's task), so the first death after it,
//    in the first frames of play, builds nothing (ghostBuilds 0, V23.parts builds and CORE upload draws unchanged at the
//    death: the E8 regression), the staged builder builds it as units in the 650 ms pending window (a pending killcam's
//    ghost comes first), and the clip's first frame builds nothing (startBuilds 0, no late build) with that agent as the
//    ghost;
//  - an agent changed in play (Tab's cycleAgent) the same: only queued (first: the staged builder never steps in combat),
//    nothing built at the death, built in the pending window.
// V2.3 (EP-B, review 1): the pending window is V2.2's 650 ms of real time, so on a slow machine it may hold fewer staged
// frames than a world LOD has units (the death's own frame is yielded). A world LOD's units are counted first (the same
// look built apart: its build units and its upload draw), and the staged steps that ran units inside each window: the
// window built it (no late build, the clip's first frame builds nothing) whenever it held that many; with fewer, the
// fallback is recorded (one late build at the clip's first frame, ghostLate) and the ghost is still your agent.
test('gate: a picker lock-in in play queues your world LOD; the first death after it builds nothing; the pending window builds it (also after a change in play)', { timeout: 600000 }, async () => {
    const { page, errors, frames, evaluate } = await boot({ quality: 'medium', initScript: INIT });
    const setup = await evaluate(() => {
        tacticalEnhancements.toggleWingmanAI(false);
        window.updateEnemies = () => {};
        const L = enemyObjects.filter((x) => x.isActive && !x.hit), p = characterController.position;
        window.__k = L[0];
        __k.mesh.position.set(p.x + 3.5, 0, p.z - 8.5); __k.poseDirty = true; syncEnemyBroadphase(__k);
        window.__die = () => { game.shield = 0; for (let i = 0; i < 8 && game.health > 0; i++) takeDamage(25, __k.mesh.position, { enemy: __k, weapon: V23.replay.weaponLabel(__k) }); };
        const W = (id) => (V23.core.stats.built[id] || []).indexOf('world') >= 0;
        window.__W = W;
        // V2.3 (EP-B, review 1): a world LOD's units (Omen's, built apart and given back), and the staged steps that ran units
        // while a killcam was pending
        const J = V23.parts._job(V23.core.resolve('omen'), 'world', 'omen');
        let units = 1;
        while (!V23.parts._jobStep(J)) units++;
        V23.parts._release(J.root);
        window.__K = units + 1;   // (its upload draw: one more unit at least)
        window.__win = { steps: 0, units: 0 };
        const step = V23.core.stagedStep;
        V23.core.stagedStep = function () {
            const pend = !!replayDirector.pending, u0 = V23.core.stats.units;
            const r = step.apply(this, arguments);
            if (pend && r) { __win.steps++; __win.units += V23.core.stats.units - u0; }
            return r;
        };
        return { n: L.length, active: game.activeAgent, worlds: ['jett', 'omen', 'raze'].map(W), identity: V23.core.enabled(), K: __K };
    });
    // the window's staged steps against a world LOD's units: built in the window (late 0, the first frame builds nothing)
    // when the window ran at least K steps; otherwise the fallback, recorded, with your agent the ghost all the same
    const windowCheck = (c, w, id, label) => {
        if (w.steps >= setup.K || c.late === 0) assert.deepEqual(c, { startBuilds: 0, ghost: id, late: 0, world: true }, `${label}: the staged builder built it in the pending window (${w.steps} steps, ${w.units} units; a world LOD has ${setup.K}); the clip's first frame builds nothing; ${id} is the ghost`);
        else {
            assert.deepEqual([c.ghost, c.late, c.world], [id, 1, true], `${label}: the window held ${w.steps} staged steps (${w.units} units) of the ${setup.K} a world LOD needs: the fallback built the rest at the clip's first frame (recorded), and ${id} is the ghost`);
            console.log(`# ${label}: the pending window held ${w.steps} staged steps of ${setup.K}: the fallback built at the clip's first frame (ghostLate)`);
        }
    };
    assert.deepEqual([setup.n >= 1, setup.active, setup.worlds, setup.identity], [true, 'jett', [true, false, false], true], 'the boot agent\'s world LOD is built at boot; Omen\'s and Raze\'s are not');
    await frames(3);
    // the Lock In
    const lock = await evaluate(() => {
        const p0 = V23.parts.stats.builds;
        tacticalDirector.toggleAgentPicker(true);
        tacticalDirector.inspectAgentInPicker('omen');
        const open = game.agentPickerOpen, before = __W('omen');
        tacticalDirector.lockInPickerAgent('omen');
        return { open, before, after: __W('omen'), closed: !game.agentPickerOpen, active: game.activeAgent, allowed: V23.core.stats.allowed, builds: V23.parts.stats.builds - p0, queued: V23.core.stats.queue[0] };
    });
    assert.deepEqual([lock.open, lock.before, lock.after, lock.closed, lock.active, lock.allowed, lock.queued], [true, false, false, true, 'omen', false, 'omen|world'],
        'the picker Lock In queues the agent\'s world LOD first (not built there) and leaves for play in the same call (the staged builder off again)');
    assert.equal(lock.builds, 1, `in the picker only the highlight's show LOD is built (${lock.builds} V23.parts builds); the world LOD waits for staged units`);
    // the first death, in the first frames of play
    await frames(2);
    const d1 = await evaluate(() => {
        __win.steps = 0; __win.units = 0;
        const g0 = V23.replay._stats.ghostBuilds, q0 = V23.replay._stats.ghostQueued, p0 = V23.parts.stats.builds, u0 = V23.core.stats.uploads;
        __die();
        const c = replayDirector.pending && replayDirector.pending.clip;
        return { dead: game.health <= 0, kind: c && c.kind, player: c && c.playerAgent, ghostBuilds: V23.replay._stats.ghostBuilds - g0, builds: V23.parts.stats.builds - p0, uploads: V23.core.stats.uploads - u0,
            queued: V23.replay._stats.ghostQueued - q0, world: __W('omen') };
    });
    assert.deepEqual(d1, { dead: true, kind: 'killcam', player: 'omen', ghostBuilds: 0, builds: 0, uploads: 0, queued: 1, world: false },
        'the first death after a lock-in in play builds and uploads nothing (ghostBuilds 0 at the death): the world LOD waits for the pending window');
    await page.waitForFunction(() => !!replayDirector.clip, null, { timeout: 30000 });
    const c1 = await evaluate(() => ({ startBuilds: V23.replay._stats.startBuilds, ghost: V23.replay._state.ghost.agentId, late: V23.replay._stats.ghostLate, world: __W('omen') }));
    const w1 = await evaluate(() => Object.assign({}, __win));
    windowCheck(c1, w1, 'omen', 'the first death after the lock-in');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !replayDirector.clip, null, { timeout: 30000 });
    await page.waitForFunction(() => game.health === 100 && !replayDirector.busy(), null, { timeout: 60000 });
    // an agent changed in play (Tab: cycleAgent), then a death at once
    const d2 = await evaluate(() => {
        __win.steps = 0; __win.units = 0; window.__late0 = V23.replay._stats.ghostLate;
        agentSystem.cycleAgent();
        const id = game.activeAgent, queued = V23.core.stats.queue[0], atChange = __W(id), allowed = V23.core.stats.allowed;
        const g0 = V23.replay._stats.ghostBuilds;
        __die();
        const c = replayDirector.pending && replayDirector.pending.clip;
        return { id, queued, atChange, allowed, player: c && c.playerAgent, ghostBuilds: V23.replay._stats.ghostBuilds - g0, after: __W(id) };
    });
    assert.deepEqual(d2, { id: 'raze', queued: 'raze|world', atChange: false, allowed: false, player: 'raze', ghostBuilds: 0, after: false },
        'a change in play only queues the world LOD (first); the death right after builds nothing');
    await page.waitForFunction(() => !!replayDirector.clip, null, { timeout: 30000 });
    const c2 = await evaluate(() => ({ startBuilds: V23.replay._stats.startBuilds, ghost: V23.replay._state.ghost.agentId, late: V23.replay._stats.ghostLate - __late0, world: __W('raze') }));
    const w2 = await evaluate(() => Object.assign({}, __win));
    windowCheck(c2, w2, 'raze', 'the death after a change in play');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !replayDirector.clip, null, { timeout: 30000 });
    const [programs, watermark, stalls] = await programState(page);
    assert.equal(programs, watermark, 'programs == watermark');
    assert.equal(stalls, 0, 'no first-use stall');
    assert.deepEqual(errors, []);
});

// V2.3 (E11c): the killcam's hold on the staged builder. From the death to the clip's third frame (the 650 ms pending window
// and the clip's first 3 frames: the frame it starts in, whose staged step still saw it pending, and the two after) the
// builder runs only the ghost's own LOD units, so roster units add no CPU to the clip's start (the reviewers' traces had
// 3-5 ms and 292-547 KB of queued roster units there). A fresh boot in play leaves every other agent's show LOD queued (a
// boot that skips the start screen builds them in the next staged state); one unit of the queue's next job is run in a
// pause menu so a roster job is under way, then play resumes, an agent change in play queues its world LOD (the ghost's),
// and the player dies: every staged step from the death to the clip's third frame runs the ghost's key alone (the step's
// keys), the roster job is parked untouched and is the first thing resumed after the hold.
// V2.3 (E11, fix round; review 1): the pending window is 650 ms of real time, so two staged steps inside it needed frames
// under about 325 ms; under load the clip could start at the first pending frame. The test holds the director's clock
// instead: the death's clip keeps its start time aside (startAt Infinity) until two pending steps have run, then gets it
// back (it starts at the next frame's beginFrame if that time has passed). The builder reads only whether a killcam is
// pending, never its times, so the hold it is held to is the same; the two pending steps are now certain, not timed.
test('E11c: a killcam holds the staged builder to its ghost from the death to the clip\'s third frame', { timeout: 600000 }, async () => {
    const { page, errors, evaluate } = await boot({ quality: 'medium', initScript: INIT });
    const setup = await evaluate(() => {
        tacticalEnhancements.toggleWingmanAI(false);
        window.updateEnemies = () => {};
        const L = enemyObjects.filter((x) => x.isActive && !x.hit), p = characterController.position;
        window.__k = L[0];
        __k.mesh.position.set(p.x + 3.5, 0, p.z - 8.5); __k.poseDirty = true; syncEnemyBroadphase(__k);
        window.__die = () => { game.shield = 0; for (let i = 0; i < 8 && game.health > 0; i++) takeDamage(25, __k.mesh.position, { enemy: __k, weapon: V23.replay.weaponLabel(__k) }); };
        // a roster unit under way: the pause menu is a staged state (its first step yields), one unit there, then play
        mainMenu.show('pause');
        V23.core.stagedStep(0.0001);
        frameIndex++;
        V23.core.stagedStep(0.0001);   // (a budget under any unit's length: one unit)
        const job = V23.core.stats.job, units = V23.core.stats.units;
        mainMenu.hide();
        // every staged step from here on: its frame, the hold it read, the keys whose units it ran, the parked job
        window.__rec = [];
        const step = V23.core.stagedStep;
        V23.core.stagedStep = function () {
            const u0 = V23.core.stats.units, pend = !!replayDirector.pending, clip = !!replayDirector.clip;
            const r = step.apply(this, arguments);
            const ran = V23.core.stats.units - u0;
            __rec.push({ f: frameIndex, pend, clip, hold: V23.core.stats.kcHold, ran, keys: ran ? V23.core.stats.lastStep.keys.slice() : [], parked: V23.core.stats.parked, job: V23.core.stats.job });
            // (the director's clock held until two pending steps ran: see the test's header)
            if (window.__pendAt !== undefined && replayDirector.pending && __rec.filter((x) => x.pend).length >= 2) { replayDirector.pending.startAt = window.__pendAt; window.__pendAt = undefined; }
            return r;
        };
        return { job, units, queue: V23.core.stats.queue.length, active: game.activeAgent, identity: V23.core.enabled() };
    });
    assert.ok(setup.identity && setup.job && /\|show$/.test(setup.job) && setup.units >= 1 && setup.queue > 10, `a roster job under way in play, the queue still full (${JSON.stringify(setup)})`);
    const d = await evaluate(() => {
        agentSystem.cycleAgent();
        const id = game.activeAgent, queued = V23.core.stats.queue[0];
        __die();
        const P = replayDirector.pending, c = P && P.clip;
        if (P) { window.__pendAt = P.startAt; P.startAt = Infinity; }
        return { id, queued, player: c && c.playerAgent, kind: c && c.kind };
    });
    assert.deepEqual([d.queued, d.player, d.kind], [d.id + '|world', d.id, 'killcam'], 'an agent change in play queues its world LOD; the death pends a killcam with that agent');
    // the clip and four more staged steps after its start
    await page.waitForFunction(() => __rec.filter((r) => r.clip && !r.pend).length >= 4, null, { timeout: 60000, polling: 50 });
    const r = await evaluate(() => ({ rec: __rec.slice(), parks: V23.core.stats.parks, built: (V23.core.stats.built[game.activeAgent] || []).slice() }));
    const ghost = d.id + '|world', rec = r.rec.filter((x, i) => i >= r.rec.findIndex((y) => y.pend));
    const pend = rec.filter((x) => x.pend), clip = rec.filter((x) => x.clip && !x.pend);
    assert.ok(pend.length >= 2, `staged steps in the pending window (${pend.length})`);
    assert.deepEqual(pend.map((x) => x.hold), pend.map(() => ghost), 'the pending window: every step held to the ghost\'s world LOD');
    // the clip starts after its frame's staged step (the director runs after it): that step was the last pending one; the
    // next two steps are the clip's second and third frames, still held; the fourth frame's step is not
    assert.deepEqual(clip.slice(0, 3).map((x) => x.hold), [ghost, ghost, null], 'held in the clip\'s 2nd and 3rd frames (its 1st frame\'s step was pending), released in the 4th');
    assert.equal(clip[1].f - clip[0].f, 1, 'the clip\'s frames follow one another');
    const held = rec.filter((x) => x.hold !== null);
    const other = held.filter((x) => x.keys.some((k) => k !== ghost));
    assert.deepEqual(other, [], 'every staged step under the hold ran the ghost\'s own units only (no roster unit)');
    assert.ok(held.some((x) => x.keys.length && x.keys.every((k) => k === ghost)), 'the hold built the ghost\'s world LOD');
    assert.ok(held.every((x) => x.parked === setup.job && x.job !== setup.job), `the roster job (${setup.job}) is parked through the hold`);
    assert.ok(r.parks >= 1, 'parked once');
    // after the hold: the parked job is the first thing resumed (the ghost's world LOD was done in the hold)
    const after = rec.filter((x) => x.hold === null && x.ran > 0);
    if (r.built.indexOf('world') >= 0 && after.length) assert.equal(after[0].keys[0], setup.job, 'the parked roster job resumes first after the hold');
    console.log(`# E11c: ${pend.length} pending steps and ${clip.length} clip steps recorded; units under the hold ${held.reduce((a, x) => a + x.ran, 0)} (ghost only); resumed after: ${after.length ? after[0].keys.join(',') : 'none yet'}`);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !replayDirector.clip, null, { timeout: 30000 });
    assert.deepEqual(errors, []);
});

// V2.3 (E11, fix round; review 1): a switch-on still pending is held too. Identity off at boot (the saved setting), turned on
// in play with the pill's path (applySettings with its key): its phases run only in staged states, so none has run when the
// player dies. Before the fix its phases (up to 30 ms each) ran through the pending window and the clip's first frames;
// now no switch-on phase runs under the hold, the hold's steps run the ghost's own units only (startSwitch queued the active
// agent's world LOD first), and the phases go on once the hold ends. The director's clock is held as in the E11c test.
const INIT_OFF = () => {
    Element.prototype.requestPointerLock = function () {};
    document.exitPointerLock = function () {};
    try { localStorage.setItem('valorant_v16_ls_consent', 'true'); const k = 'valorant_v16_user_settings', o = JSON.parse(localStorage.getItem(k) || '{}'); o.agentIdentity = 'off'; localStorage.setItem(k, JSON.stringify(o)); } catch (e) {}
};
test('E11 (fix round): a switch-on still pending at a death waits through the killcam\'s hold; the hold runs the ghost\'s units', { timeout: 600000 }, async () => {
    const { page, errors, evaluate } = await boot({ quality: 'medium', initScript: INIT_OFF });
    const setup = await evaluate(() => {
        const was = V23.core.enabled();
        tacticalEnhancements.toggleWingmanAI(false);
        window.updateEnemies = () => {};
        const L = enemyObjects.filter((x) => x.isActive && !x.hit), p = characterController.position;
        window.__k = L[0];
        __k.mesh.position.set(p.x + 3.5, 0, p.z - 8.5); __k.poseDirty = true; syncEnemyBroadphase(__k);
        window.__die = () => { game.shield = 0; for (let i = 0; i < 8 && game.health > 0; i++) takeDamage(25, __k.mesh.position, { enemy: __k, weapon: V23.replay.weaponLabel(__k) }); };
        // the pill in play: the switch-on starts, its phases wait for a staged state
        game.userSettings.agentIdentity = 'on';
        V23.core.applySettings(game.userSettings, 'agentIdentity');
        window.__rec = [];
        const step = V23.core.stagedStep;
        V23.core.stagedStep = function () {
            const so = V23.core.stats.switchOn, n0 = so ? so.frames.length : 0, u0 = V23.core.stats.units, pend = !!replayDirector.pending, clip = !!replayDirector.clip;
            const r = step.apply(this, arguments);
            const so1 = V23.core.stats.switchOn, ran = V23.core.stats.units - u0;
            __rec.push({ f: frameIndex, pend, clip, hold: V23.core.stats.kcHold, sw: (so1 ? so1.frames.length : 0) - n0, ran, keys: ran ? V23.core.stats.lastStep.keys.slice() : [], switching: V23.core.stats.switching });
            if (window.__pendAt !== undefined && replayDirector.pending && __rec.filter((x) => x.pend).length >= 2) { replayDirector.pending.startAt = window.__pendAt; window.__pendAt = undefined; }
            return r;
        };
        return { was, now: V23.core.enabled(), switching: V23.core.stats.switching, frames: V23.core.stats.switchOn ? V23.core.stats.switchOn.frames.length : -1, queue0: V23.core.stats.queue[0], active: game.activeAgent };
    });
    assert.deepEqual([setup.was, setup.now, setup.switching, setup.frames, setup.queue0], [false, true, true, 0, setup.active + '|world'],
        `identity off at boot, turned on in play: the switch-on pending, no phase run yet, the active agent's world LOD queued first (${JSON.stringify(setup)})`);
    // a few live frames: no phase runs in live play
    await page.waitForFunction(() => __rec.length >= 6, null, { timeout: 60000, polling: 50 });
    const live = await evaluate(() => __rec.filter((x) => x.sw > 0).length);
    assert.equal(live, 0, 'no switch-on phase in live play');
    const d = await evaluate(() => {
        __die();
        const P = replayDirector.pending, c = P && P.clip;
        if (P) { window.__pendAt = P.startAt; P.startAt = Infinity; }
        return { player: c && c.playerAgent, kind: c && c.kind, switching: V23.core.stats.switching, n: __rec.length };
    });
    assert.deepEqual([d.player, d.kind, d.switching], [setup.active, 'killcam', true], 'the death pends a killcam while the switch-on is still pending');
    // the clip, its first frames, and steps after the hold until a switch-on phase has run there
    await page.waitForFunction((n) => { const r = __rec.slice(n); const i = r.findIndex((x) => x.clip && !x.pend && x.hold === null); return i >= 0 && r.slice(i).some((x) => x.sw > 0); }, d.n, { timeout: 120000, polling: 50 });
    const rec = (await evaluate(() => __rec.slice())).slice(d.n);
    const ghost = setup.active + '|world', held = rec.filter((x) => x.hold !== null), pend = rec.filter((x) => x.pend), clip = rec.filter((x) => x.clip && !x.pend);
    assert.ok(pend.length >= 2, `staged steps in the pending window (${pend.length})`);
    assert.deepEqual(held.map((x) => x.hold), held.map(() => ghost), 'every step from the death to the clip\'s third frame held to the ghost\'s world LOD');
    assert.deepEqual(clip.slice(0, 3).map((x) => x.hold), [ghost, ghost, null], 'held in the clip\'s 2nd and 3rd frames, released in the 4th');
    assert.deepEqual(held.filter((x) => x.sw > 0).map((x) => x.f), [], 'no switch-on phase ran under the hold');
    assert.deepEqual(held.filter((x) => x.keys.some((k) => k !== ghost)).map((x) => x.keys), [], 'the hold\'s steps ran the ghost\'s own units only');
    assert.ok(held.some((x) => x.ran > 0), 'the hold built the ghost\'s world LOD');
    const after = rec.filter((x) => x.hold === null && x.clip);
    assert.ok(after.some((x) => x.sw > 0), 'the switch-on\'s phases go on once the hold ends');
    const st = await evaluate(() => ({ late: V23.replay._stats.ghostLate, built: (V23.core.stats.built[game.activeAgent] || []).slice() }));
    console.log(`# E11 fix round: switch-on held: ${pend.length} pending and ${clip.length} clip steps; under the hold ${held.reduce((a, x) => a + x.ran, 0)} ghost units, 0 switch-on phases; after it ${after.filter((x) => x.sw > 0).length} phase steps; ghostLate ${st.late}, built ${JSON.stringify(st.built)}`);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => !replayDirector.clip, null, { timeout: 30000 });
    assert.deepEqual(errors, []);
});

// AGENT_ORDER and ENEMY_ARCHETYPE_ORDER as the game declares them (the assertions above compare indices)
const AGENT_ORDER = ['jett', 'phoenix', 'sova', 'sage', 'reyna', 'omen', 'raze', 'killjoy', 'cypher', 'brimstone', 'viper', 'yoru', 'neon', 'chamber', 'kayo', 'skye', 'fade', 'breach', 'iso', 'clove', 'gekko', 'deadlock', 'harbor', 'astra', 'vyse', 'tejo', 'waylay', 'veto', 'miks'];
function AGENT_INDEX(id) { return AGENT_ORDER.indexOf(id); }
function ARCH_INDEX(id) { return ['standard', 'rusher', 'sniper', 'armored'].indexOf(id); }
