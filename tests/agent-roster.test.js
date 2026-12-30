'use strict';
// V2.3 agent roster (design 17.1, WP2): one boot of the V2.3 build with the start screen open (the sim is paused), data-
// driven by AGENT_ORDER (ROLE=<role> narrows the per-agent rows), after one baseline boot of 'archive/versions/(V2.2) valorant-fps.html'
// (same quality and menu) that gives the program count and watermark V2.3 must match (design 15: programs +0). Since V2.4
// (whose warm-up adds its world's programs) the count to match is the same build's, booted with Agent Identity off; a
// build without V2.4's world must still equal V2.2 there. Checks:
//  - the roster sets are equal: AGENT_ORDER, AGENT_DEFS and AGENT_LOOKS hold the same 29 ids;
//  - every entry resolves; Sage and Omen are full entries, every other entry is flagged a stub (role batches add full
//    entries without touching this file); full entries pass the whole lint and the validator reports nothing;
//    deliberately broken entries are rejected and leave the registry as it was;
//  - builds are deterministic (the geometry hash of a second, fresh build equals the first) and make no Math.random call
//    once the object pool exists (a counting wrapper around Math.random); every build takes from the pool (no misses);
//  - show LODs within 7,000 vertices and 36 draws, world LODs within 6 meshes, body LODs within 36 draws; the pilots'
//    own build times next to the median;
//  - the show LOD's hand nodes (children of the forearms at the wrist) swap the hand key's shared pose geometry by
//    reference as the motion samples, and V23.motion.sample allocates nothing on the JS heap once warm;
//  - intros are interruptible: an idle sampled right after an intro (into the same pose and the same root) equals a
//    fresh idle, nothing carried over; Omen's idle turns his head on one seeded schedule (every interval in
//    idle.tic.every, across the schedule's loop too) and flexes his right hand on its own (design 4.2);
//  - seams and clearances on every show LOD's primitives (no shells that coincide or graze): the upper arm's capsule
//    dome shares the sleeve's end ring, the elbow ball stands proud of both limb ends, coaxial cylinders on one node
//    are 6 mm apart where they overlap and never stack caps within 3 mm, shoulder caps clear the sleeve, the pelvis
//    floor clears the thighs; Omen's rift key stays clear of his right hand and forearm in every clip;
//  - every kit module of every tier inside the union hit volume +0.03 m at every archetype scale; Medium modules at most
//    48 vertices each (design 3.4);
//  - the staged builder never steps in unpaused combat; in the menu it spreads a figure over frames, starting a unit only
//    while the frame is under its budget; define() gives the old LODs back to the pool and queues show and world;
//  - after building and upload-drawing every LOD of every agent (show, world and body) and drawing each with its own
//    materials where it is drawn in the game (show: the stage's light set, every hand pose; world and body: the game
//    scene): programs == watermark == the reference's (V2.2's before V2.4), 0 stalls;
//  - silhouettes (64 x 64 masks, front and 3/4) and idle feature vectors between full entries; palette pairs;
//  - V23MATRIX rows for the coverage matrix (tests/tools/matrix.js reads them).
// V2.3 (EP-A) adds, for the role batches (coordinator items C1, C2, C12, C21, C27, C39, C41, C46, C47, C48, E5):
//  - bot verbs: V23.CONTRACT.botVerbs and every agent's resolved verbs equal design 10's table (C41); verbs outside the
//    vocabulary or another pool's are rejected; the custom-module count includes the wrist (C39), a custom name takes no
//    variant and one null-at role at most (C12); the roster-wide colour rules (E5, G8) on a planted list and on a pair
//    planted in the registry for a moment (restored after; only that pair's rows are compared exactly);
//  - seams: a look that names a custom module skips the node-count comparison (its pool count is by expansion, C1), node
//    names are unique, and the base body's parts are picked as the last match (the body runs last; custom traps on the
//    limb and pelvis bones no longer fail it with a misleading message, C46); every full entry's prop node clears the body
//    by 6 mm with no crossing on its stance, idle and tic (a known contact is listed exactly, C47), and every orbiting prop
//    clears its forearm by 1.5 cm in every clip;
//  - PARTS: the tabard preset's skirt (C21), tanksPair p.lie (G15), agentParts.define and the cx helpers (C2, C48), a
//    composite custom module (C12), and last, through the seams' own node checks (nodeProblems), a look with a custom prop
//    and a custom prop that names its node twice (C1).
// V2.3 (E1-late, E7) adds, on test-only looks (a pilot's entry copied with one field changed, restored after): carry 'hip'
//  rests the right fist on the hip (C26), and no roster look uses it yet; the Low kit holds 13 modules with backDisc (22), so
//  no kit draws the backPole as a stand-in on any tier; the intros lensRise and linemanTurn (their rises, turns and glow,
//  at most 1.4 s, interruptible), and braceRise is not registered. V2.3 (E11, fix round): and items.md C26's own test on probe4's
//  heavy-rig copy of Omen (with the poised idle the hip looks use, and with Omen's coiled idle) and on every full look with
//  carry 'hip': the hand's inner edge 3-20 mm outside the body's side in the idle's hand shape, never in the coat in a finger
//  flex or in c, q, e and x (hand and forearm, cell by cell).
// V2.3 (E11b, E11e): every agent's boot tail as CORE runs it at a boot (V23.core._tailFor): the world LOD whole in frame 1,
//  the show LOD within the upload window, every tail frame and every 3 frames in a row at most 256 KB; the programs column
//  prints under its own name, 'programs == watermark, 0 stalls'.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { boot, closeBrowser, programState, GAME_FILE } = require('./harness');

after(closeBrowser);

const ROLE = process.env.ROLE || null;
const matrix = (agent, column, ok, detail) => console.log('V23MATRIX ' + JSON.stringify({ agent, column, ok: !!ok, detail: detail === undefined ? '' : detail }));

// The union hit volume, read from buildActorTemplates in the game source (the hit proxies never change): the detailed
// boxes (Medium content tier and up) and the Low ones, each { c: [x, y, z], h: [half sizes] }
function hitBoxes() {
    const src = fs.readFileSync(GAME_FILE, 'utf8');
    const a = src.indexOf('function buildActorTemplates()');
    const body = src.slice(a, src.indexOf('\n        }\n', a));
    const split = body.indexOf('} else {');
    const parse = (txt) => {
        const out = [];
        const re = /box\(([\d.]+), ([\d.]+), ([\d.]+)\), matrix: partMatrix\((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)/g;
        let m;
        while ((m = re.exec(txt))) out.push({ c: [+m[4], +m[5], +m[6]], h: [m[1] / 2, m[2] / 2, m[3] / 2] });
        return out;
    };
    const head = parse(body.slice(body.indexOf('T.enemyHead')));
    const detailed = parse(body.slice(0, split)).concat(head);
    const low = parse(body.slice(split, body.indexOf('T.enemyHead'))).concat(head);
    return { detailed, low };
}

// V2.3 (EP-A, C1; review 1): the seams' node checks on one look's show expansion X (V23.parts._prims(look, 'show')), shared
// by the seams loop and the C1 probe at the end of the file (each page evaluate rebuilds it from this source, so both run
// this one function). A null node count means the look names a custom module and the pool counts its show nodes by
// expansion (_poolNeeds): the built figure has one mesh per expanded node, so there is nothing to compare here (the builds
// section checks the pool against the built figures); a number is the count from the entry (_nodeCount) and must equal
// the expansion's. Node names are unique either way (a custom module that pushes a node itself bypasses _node's dedupe).
// Returns the problems, [] when there are none.
function nodeProblems(X) {
    const out = [];
    if (X.nodeCount !== null && X.nodeCount !== X.nodes.length) out.push('node count from the entry ' + X.nodeCount + ' != ' + X.nodes.length);
    if (new Set(X.nodes.map((n) => n.name)).size !== X.nodes.length) out.push('duplicate node names ' + X.nodes.map((n) => n.name).join(','));
    return out;
}
const NODE_PROBLEMS = nodeProblems.toString();

test('agent roster: registry, lint, builds, budgets, hit volume, staged builder, programs', { timeout: 900000 }, async () => {
    const boxes = hitBoxes();
    assert.equal(boxes.detailed.length, 7, 'detailed hit boxes: body, two arms, two legs, weapon, head');
    assert.equal(boxes.low.length, 4, 'low hit boxes: body, arms block, legs, head');

    // ---- the baseline: V2.2's own program count and watermark, booted the same way (menu, Medium) -----------------------
    // (programs == watermark inside V2.3 alone cannot catch a program V2.3's boot adds: its warm-up folds it into the
    // watermark; V2.2's numbers can)
    const base = await boot({ file: 'archive/versions/(V2.2) valorant-fps.html', menu: true });
    await base.frames(10);
    const v22 = await programState(base.page);
    assert.deepEqual(base.errors, [], 'V2.2 boots cleanly');
    console.log('# V2.2 baseline: programs', v22[0], 'watermark', v22[1], 'stalls', v22[2]);
    // V2.4 adds its world's programs to the boot warm-up whatever the settings (+45, compiled there so that switching World
    // Detail compiles nothing in play; V2.4 report), so V2.2's count no longer stands for "this build without identity".
    // The reference is now the build under test booted the same way with Agent Identity off from boot: identity must add
    // nothing to it. A build without V2.4's world (V2.3) must still match V2.2 there, as before.
    const refBoot = await boot({
        menu: true,
        initScript: () => { try { const k = 'valorant_v16_user_settings'; const o = JSON.parse(localStorage.getItem(k) || '{}'); o.agentIdentity = 'off'; localStorage.setItem(k, JSON.stringify(o)); } catch (e) {} }
    });
    await refBoot.frames(10);
    const ref = await programState(refBoot.page);
    const refInfo = await refBoot.evaluate(() => ({ identity: game.userSettings.agentIdentity, world: typeof V24 !== 'undefined' && !!V24.world }));
    assert.deepEqual(refBoot.errors, [], 'the reference boot (identity off) is clean');
    assert.equal(refInfo.identity, 'off', 'the reference boot has Agent Identity off');
    console.log('# reference (this build, identity off): programs', ref[0], 'watermark', ref[1], 'stalls', ref[2], refInfo.world ? '(V2.4 world)' : '');
    if (!refInfo.world) assert.deepEqual(ref.slice(0, 2), v22.slice(0, 2), 'without V2.4\'s world, the identity-off boot is V2.2\'s');
    else {
        // V2.4's world only added programs to V2.2's. Later versions replaced shaders and compile post effects and Ultra
        // Realism on first use, so V2.2's count no longer bounds this build's: the reference must be a clean warmed boot.
        assert.deepEqual(ref, [ref[1], ref[1], 0], 'the reference boot: programs == watermark, 0 stalls');
    }

    const { page, errors, frames, evaluate } = await boot({
        menu: true,
        // a counter around Math.random from the first script on (the harness's own calls do not go through V23)
        initScript: () => {
            const real = Math.random;
            window.__rand = { n: 0, on: false };
            Math.random = function () { if (window.__rand.on) window.__rand.n++; return real(); };
        }
    });
    await frames(10);
    // V2.3's boot, identity on (the default): the same program count and watermark as V2.2's
    const atBoot = await programState(page);
    console.log('# V2.3 boot: programs', atBoot[0], 'watermark', atBoot[1], 'stalls', atBoot[2]);
    assert.equal(atBoot[1], ref[1], 'boot watermark with identity on == with it off (design 15: programs +0)');
    assert.equal(atBoot[0], ref[0], 'program count at the menu with identity on == with it off');
    assert.equal(atBoot[2], 0, 'no first-use stalls at boot');

    // ---- roster sets, resolve, stubs ---------------------------------------------------------------------------------
    const reg = await evaluate(() => {
        const keysLooks = Object.keys(AGENT_LOOKS), keysDefs = Object.keys(AGENT_DEFS);
        const res = {};
        for (const id of AGENT_ORDER) {
            const L = V23.core.resolve(id);
            res[id] = L ? { stub: L.stub, entryStub: !!(AGENT_LOOKS[id] && AGENT_LOOKS[id].stub), role: L.role, frozen: Object.isFrozen(L) && Object.isFrozen(L.palette) && Object.isFrozen(L.previews.c), same: V23.core.resolve(id) === L,
                gestures: ['c', 'q', 'e', 'x'].map((s) => L.gestures[s]), recipes: ['c', 'q', 'e', 'x'].map((s) => L.previews[s].recipe), sounds: ['c', 'q', 'e', 'x'].map((s) => (L.previews[s].sound.calls || []).length),
                introMs: V23.motion.idle(id).introMs, intro: L.showroom.intro, pool: L.bot.pool, kit: L.bot.kit.slice(), codename: L.codename, avoid: L.avoid.length,
                verbs: L.bot.verbs.slice() } : null;
        }
        return { order: AGENT_ORDER.slice(), keysLooks, keysDefs, res, validate: V23.core.validate(), menuOpen: mainMenu.open, paused: mainMenu.paused(),
            botVerbs: Object.assign({}, V23.CONTRACT.botVerbs), pools: Object.keys(BOT_POOLS) };
    });
    assert.equal(reg.order.length, 29, '29 agents in AGENT_ORDER');
    assert.deepEqual([...reg.keysDefs].sort(), [...reg.order].sort(), 'AGENT_DEFS holds exactly AGENT_ORDER');
    assert.deepEqual([...reg.keysLooks].sort(), [...reg.order].sort(), 'AGENT_LOOKS holds exactly AGENT_ORDER');
    assert.deepEqual(reg.validate, [], 'V23.core.validate() reports nothing for the roster');
    assert.ok(reg.menuOpen && reg.paused, 'the start screen is open and the sim paused');
    // data-driven: Sage and Omen are full entries (more arrive with each role batch); every other entry is flagged a stub
    const full = reg.order.filter((id) => !reg.res[id].stub);
    assert.ok(full.includes('sage') && full.includes('omen'), 'Sage and Omen are full entries');
    for (const id of reg.order) assert.equal(reg.res[id].stub, reg.res[id].entryStub, id + ': resolve(id).stub matches its entry (' + (reg.res[id].stub ? 'stub' : 'full') + ')');
    console.log('# full entries:', full.join(', '), '| stubs:', reg.order.length - full.length);
    const agents = reg.order.filter((id) => !ROLE || reg.res[id].role === ROLE.toUpperCase());
    for (const id of reg.order) {
        const r = reg.res[id];
        assert.ok(r, id + ' resolves');
        assert.ok(r.frozen && r.same, id + ': the resolved look is frozen and cached');
        assert.ok(r.gestures.every(Boolean) && r.recipes.every(Boolean) && r.sounds.every((n) => n > 0), id + ': every slot has a gesture, a recipe and a sound');
        assert.ok(r.introMs <= 1400, id + ': intro at most 1.4 s');
    }
    assert.equal(reg.res.sage.codename, 'Crystal Medic');
    assert.equal(reg.res.omen.codename, 'Rift Infiltrator');
    // V2.3 (EP-A, C41): the verb vocabulary, one non-rusher pool per verb, and design 10's verbs for every agent (resolve
    // fills them in for stubs; a full entry's own verbs must match)
    assert.deepEqual(Object.keys(reg.botVerbs).sort(), ['flashPeek', 'slowEntry', 'smokeChoke'], 'V23.CONTRACT.botVerbs holds exactly the three verbs');
    for (const [v, p] of Object.entries(reg.botVerbs)) assert.ok(reg.pools.includes(p) && p !== 'rusher', v + ' belongs to a non-rusher pool (' + p + ')');
    const VERBS = { flashPeek: ['kayo', 'skye', 'fade', 'cypher'], slowEntry: ['sage', 'breach', 'gekko', 'tejo', 'deadlock', 'vyse', 'veto'],
        smokeChoke: ['omen', 'viper', 'clove', 'harbor', 'astra', 'miks'] };
    const wantVerbs = (id) => Object.keys(VERBS).filter((v) => VERBS[v].includes(id));
    assert.deepEqual(reg.order.filter((id) => JSON.stringify(reg.res[id].verbs) !== JSON.stringify(wantVerbs(id))).map((id) => id + ' ' + JSON.stringify(reg.res[id].verbs)), [],
        'every agent\'s bot.verbs are design 10\'s (17 with one verb, the other 12 none)');
    assert.equal(reg.order.filter((id) => reg.res[id].verbs.length === 0).length, 12, '12 agents carry no verb');
    for (const id of agents) {
        const r = reg.res[id];
        matrix(id, 'look entry valid (validator)', true, r.stub ? 'stub (role default ' + r.role + ')' : 'full entry, lint clean');
    }

    // ---- the full lint for Sage and Omen and rejected entries -------------------------------------------------------
    const lint = await evaluate(() => {
        const out = {};
        for (const id of ['sage', 'omen']) {
            const L = V23.core.resolve(id), e = AGENT_LOOKS[id];
            out[id] = { fields: ['codename', 'concept', 'avoid', 'rig', 'height', 'shoulderScale', 'hips', 'stance', 'palette', 'head', 'outfit', 'shoulders', 'back', 'equipment',
                'gloves', 'prop', 'motion', 'idle', 'showroom', 'gestures', 'previews', 'fp', 'sound', 'bot', 'mvp'].filter((f) => e[f] === undefined),
                avoid: L.avoid.slice(), tempo: L.motion.tempo, snap: L.motion.snap, intro: L.showroom.intro, x: L.gestures.x, pool: L.bot.pool, kit: L.bot.kit.slice(),
                hair: L.head.hair, gear: L.head.gear.slice(), outfit: L.outfit.map((o) => o.m), glove: L.gloves.type, tips: L.gloves.tips, prop: L.prop.m, hold: L.prop.hold,
                gestureKeys: Object.keys(L.gestures).sort(), idle: L.idle.hands, breath: L.idle.breath.slice() };
        }
        const tryDef = (id, mut) => {
            const before = JSON.stringify(AGENT_LOOKS[id]), resolved = V23.core.resolve(id);
            const d = JSON.parse(before);
            mut(d);
            let threw = null;
            try { V23.core.define(id, d); } catch (e) { threw = e.message; }
            return { threw, kept: JSON.stringify(AGENT_LOOKS[id]) === before && V23.core.resolve(id) === resolved };
        };
        // V2.3 (EP-A, C39, C12): empty custom modules registered in this page only (no look uses them, so later sections are
        // unaffected; V23.parts.define is the run-time form of agentParts.define)
        out.defined = ['cTestCoat', 'cTestPack', 'cTestCuff', 'cTestPiece'].map((n) => V23.parts.define(n, () => {}));
        out.broken = [
            tryDef('sage', (d) => { delete d.gloves; }),
            tryDef('sage', (d) => { d.showroom.introMs = 2000; }),
            tryDef('omen', (d) => { d.outfit[0].m = 'noSuchModule'; }),
            tryDef('omen', (d) => { d.gestures.q = 'noSuchGesture'; }),
            tryDef('sage', (d) => { d.palette.base.c = 'white'; }),
            tryDef('omen', (d) => { d.bot.pool = 'healer'; }),
            tryDef('sage', (d) => { d.stance.carry = 'juggle'; }),
            tryDef('omen', (d) => { d.motion.tempo = 2; }),
            // design 3.1: second presses are c2, q2 and e2 only
            tryDef('omen', (d) => { d.gestures.x2 = 'fingerSnap'; }),
            // V2.3 (EP-A, C41): a verb outside the vocabulary; another pool's verb
            tryDef('omen', (d) => { d.bot.verbs = ['rushPush']; }),
            tryDef('sage', (d) => { d.bot.verbs = ['flashPeek']; }),
            // V2.3 (EP-A, C12 a): a custom module named with a variant; (C12 b) one custom module as the outfit and the prop
            tryDef('omen', (d) => { d.equipment = d.equipment.concat([{ m: 'cTestPiece.v', at: 'belt', slot: 'trim' }]); }),
            tryDef('omen', (d) => { d.outfit[0].m = 'cTestPiece'; d.prop = Object.assign({}, d.prop, { m: 'cTestPiece' }); }),
            // V2.3 (EP-A, C39): the wrist module counts toward the 2 custom modules (these two stay last: their message is checked)
            tryDef('omen', (d) => { d.outfit[0].m = 'cTestCoat'; d.back = { m: 'cTestPack', slot: 'trim' }; d.gloves.wrist.m = 'cTestCuff'; d.fp.wrist = 'cTestCuff'; }),
            tryDef('omen', (d) => { d.outfit[0].m = 'cTestCoat'; d.back = { m: 'cTestPack', slot: 'trim' }; d.fp.wrist = 'cTestCuff'; })
        ];
        // V2.3 (EP-A, C12): the same module under two keys counts once (a composite: a coat and its own back piece), and a
        // custom wrist that is the second key is accepted: define then restore Omen's entry
        const omen0 = JSON.stringify(AGENT_LOOKS.omen);
        const comp = JSON.parse(omen0);
        comp.outfit[0].m = 'cTestCoat'; comp.back = { m: 'cTestCoat', slot: 'trim' }; comp.gloves.wrist.m = 'cTestCuff'; comp.fp.wrist = 'cTestCuff';
        try { V23.core.define('omen', comp); out.composite = 'accepted'; } catch (e) { out.composite = e.message; }
        V23.core.define('omen', JSON.parse(omen0));
        out.compositeRestored = JSON.stringify(AGENT_LOOKS.omen) === omen0;
        let unknown = null;
        try { V23.core.define('notAnAgent', JSON.parse(JSON.stringify(AGENT_LOOKS.sage))); } catch (e) { unknown = e.message; }
        out.unknown = unknown;
        // V2.3 (EP-A, E5 / G8): the roster-wide colour rules on a planted list (pure data, no roster entry): plain pairs under 10,
        // pairs on a shared rig or pool under 15, glows under 10 where the bases are within 25; passing pairs say nothing
        out.planted = V23.core._paletteRules([{ id: 'pa', rig: 'lean', pool: 'rusher', base: 0x5a6070, glow: 0xff5a36 }, { id: 'pb', rig: 'std', pool: 'sniper', base: 0x606878, glow: 0x36a0ff },
            { id: 'pc', rig: 'lean', pool: 'armored', base: 0x4a5a7a, glow: 0xff6a40 }, { id: 'pd', rig: 'heavy', pool: 'sniper', base: 0x6a6050, glow: 0xff5a36 },
            { id: 'pe', rig: 'compact', pool: 'sniper', base: 0x506a80, glow: 0x9a6bff }, { id: 'pf', rig: 'lean', pool: 'rusher', base: 0x5c6274, glow: 0xffd166 }]);
        // and through validate(): chamber's entry (a stub until the Sentinel batch lands) replaced for a moment by a copy of
        // Sage's entry (sniper pool) with a base 9 dE76 from hers, then with a far base, then restored (its entry and its
        // stub flag come back exactly). V2.3 (EP-A, review 1): only the planted pair's own palette rows (id 'sage/chamber')
        // are compared exactly. Every other row the twin brings, against a validate() taken before it, must be one of the
        // twin's own pairs: with Sage (a copy of her: signature and sound) or with another full entry (a role batch's entry
        // may sit near the twin's colours, as fade does near the near twin)
        const chamber0 = JSON.stringify(AGENT_LOOKS.chamber), chamberStub0 = V23.core.resolve('chamber').stub;
        const before = V23.core.validate().map((p) => JSON.stringify(p));
        const isPair = (p) => p.rule === 'palette' && p.id === 'sage/chamber';
        const pairRows = (list) => list.filter(isPair);
        const otherRows = (list) => list.filter((p) => !isPair(p) && before.indexOf(JSON.stringify(p)) < 0);
        const twin = JSON.parse(JSON.stringify(AGENT_LOOKS.sage));
        twin.bot = { pool: 'sniper', kit: [9, 14], accent: 'glow', verbs: [] };
        // V2.3 (M2 sign-off S1): Sage's base is deep ochre 0xa0702a now (was white 0xeef1ec), so the near twin is re-picked at
        // the same 9.0 dE76 from her (was 0xe9e1d0); the asserted rows are unchanged
        twin.palette.base.c = 0xa27e2a;
        V23.core.define('chamber', twin);
        const near = V23.core.validate();
        out.twinNear = pairRows(near);
        out.twinNearOther = otherRows(near);
        twin.palette.base.c = 0x355e3b;
        V23.core.define('chamber', twin);
        const far = V23.core.validate();
        out.twinFar = pairRows(far);
        out.twinFarOther = otherRows(far);
        V23.core.define('chamber', JSON.parse(chamber0));
        out.chamberRestored = JSON.stringify(AGENT_LOOKS.chamber) === chamber0 && V23.core.resolve('chamber').stub === chamberStub0;
        out.validateAfter = V23.core.validate();
        return out;
    });
    for (const id of ['sage', 'omen']) assert.deepEqual(lint[id].fields, [], id + ': every schema field is in the entry itself');
    assert.deepEqual(lint.sage.avoid, ['hair bun or top-knot', 'mandarin or qipao-style collar', 'orb held like a ball', 'dress silhouette']);
    assert.deepEqual(lint.omen.avoid, ['hood or cloak', 'tattered robes', 'arm bandages', 'glowing eye marks on a shadow face']);
    // the avoid lists, kept by construction: no bun or knot hair and no standing collar for Sage, the crystal floats; no
    // hood, cloak or robe module for Omen, gauntlets (no wraps), a slatted visor on a sealed helm (no eye marks)
    assert.ok(!/knot|bun/i.test(lint.sage.hair) && lint.sage.outfit.indexOf('collarFunnel') < 0 && lint.sage.hold === 'float' && lint.sage.outfit.indexOf('gownCoat') < 0);
    assert.ok(lint.omen.hair === null && !lint.omen.outfit.some((m) => /robe|cloak|hood/i.test(m)) && lint.omen.glove === 'gauntlet' && lint.omen.gear.indexOf('helmSealed') === 0);
    assert.deepEqual(lint.omen.gestureKeys, ['c', 'c2', 'e', 'e2', 'q', 'q2', 'x'], 'second presses c2, q2, e2 (no x2: design 3.1)');
    assert.equal(lint.sage.intro, 'assembleCrystal');
    assert.equal(lint.omen.intro, 'riftStep');
    assert.deepEqual([lint.sage.pool, lint.sage.kit, lint.omen.pool, lint.omen.kit], ['armored', [2, 11, 13], 'standard', [1, 15, 12]]);
    for (const b of lint.broken) {
        assert.ok(b.threw && /V23\.core\.define/.test(b.threw), 'a broken entry is rejected: ' + b.threw);
        assert.ok(b.kept, 'and the registry keeps the entry it had');
    }
    assert.ok(lint.unknown && /unknown agent/.test(lint.unknown), 'an id outside AGENT_DEFS is rejected');
    // V2.3 (EP-A): what each new rejection says
    assert.deepEqual(lint.defined, [true, true, true, true], 'the test modules registered (letters-only names)');
    const said = (k) => lint.broken[lint.broken.length - k].threw;
    assert.match(said(6), /bot\.verbs holds its pool's verbs/, 'C41: a verb outside the vocabulary is rejected');
    assert.match(said(5), /bot\.verbs holds its pool's verbs/, 'C41: another pool\'s verb is rejected');
    assert.match(said(4), /custom module cTestPiece\.v takes no \.variant or :count \(name it cTestPiece\)/, 'C12 a: a custom name takes no variant');
    assert.match(said(3), /custom module cTestPiece takes at most one null-at role \(outfit, prop\)/, 'C12 b: one null-at role per custom module');
    assert.ok(lint.broken.slice(-2).every((b) => /at most 2 custom modules/.test(b.threw)), 'design 3.4: the wrist module counts toward the 2 custom modules (C39)');
    assert.equal(lint.composite, 'accepted', 'C12: one custom module in two fields counts once, a custom wrist as the second');
    assert.ok(lint.compositeRestored, 'and Omen\'s entry was restored');
    // V2.3 (EP-A, E5 / G8): the exact problems for the planted list, and for the pair planted in the registry
    assert.deepEqual(lint.planted, [
        { id: 'pa/pb', rule: 'palette', msg: 'base Lab dE76 3.2 < 10' },
        { id: 'pa/pc', rule: 'palette', msg: 'base Lab dE76 10.6 < 15 (shared rig lean)' },
        { id: 'pa/pc', rule: 'palette', msg: 'glow Lab dE76 7.3 < 10 (bases 10.6 apart, within 25)' },
        { id: 'pa/pd', rule: 'palette', msg: 'glow Lab dE76 0.0 < 10 (bases 20.4 apart, within 25)' },
        { id: 'pa/pe', rule: 'palette', msg: 'base Lab dE76 8.0 < 10' },
        { id: 'pa/pf', rule: 'palette', msg: 'base Lab dE76 1.5 < 15 (shared rig lean and pool rusher)' },
        { id: 'pb/pe', rule: 'palette', msg: 'base Lab dE76 6.8 < 15 (shared pool sniper)' },
        { id: 'pb/pf', rule: 'palette', msg: 'base Lab dE76 2.7 < 10' },
        { id: 'pc/pe', rule: 'palette', msg: 'base Lab dE76 9.6 < 10' },
        { id: 'pc/pf', rule: 'palette', msg: 'base Lab dE76 9.8 < 15 (shared rig lean)' },
        { id: 'pe/pf', rule: 'palette', msg: 'base Lab dE76 7.3 < 10' }
    ], 'E5: the colour rules on the planted list');
    assert.deepEqual(lint.twinNear, [{ id: 'sage/chamber', rule: 'palette', msg: 'base Lab dE76 9.0 < 15 (shared rig lean)' },
        { id: 'sage/chamber', rule: 'palette', msg: 'glow Lab dE76 0.0 < 10 (bases 9.0 apart, within 25)' }], 'E5: validate() reports a near pair of full entries');
    assert.deepEqual(lint.twinFar, [], 'E5: and nothing for the pair once the bases are far apart');
    // V2.3 (EP-A, review 1): every other row the twin brings names it (one of its own pairs, any rule)
    console.log('# E5 twin: other rows (near, far)', JSON.stringify([lint.twinNearOther, lint.twinFarOther]));
    assert.deepEqual(lint.twinNearOther.concat(lint.twinFarOther).filter((p) => p.id.split('/').indexOf('chamber') < 0), [], 'E5: the twin adds no row outside its own pairs');
    assert.ok(lint.chamberRestored, 'chamber\'s entry and its stub flag were restored');
    assert.deepEqual(lint.validateAfter, [], 'the roster still validates after the rejected entries');

    // ---- builds: no Math.random once the pool exists, budgets, deterministic hashes, build times ---------------------
    const builds = await evaluate(() => {
        // the pool exists after core.init (identity is on by default); a first build would make it otherwise
        V23.core.build(game.activeAgent, 'show');
        const pool0 = Object.assign({}, { made: V23.parts.pool.made, meshes: V23.parts.pool.meshes, madeMs: V23.parts.pool.madeMs }), miss0 = V23.parts.stats.poolMisses;
        window.__rand.n = 0; window.__rand.on = true;
        const out = { show: {}, world: {}, ms: [] };
        for (const id of AGENT_ORDER) {
            for (const tier of ['show', 'world']) {
                const had = (V23.core.stats.built[id] || []).indexOf(tier) >= 0, b0 = V23.parts.stats.builds;
                const t0 = performance.now();
                const root = V23.core.build(id, tier);
                const ms = performance.now() - t0;
                const v = root.userData.v23;
                let meshes = 0;
                root.traverse((o) => { if (o.isMesh && o.geometry.groups.length) meshes++; });
                out[tier][id] = Object.assign({ hash: v.hash, objMeshes: meshes, nodes: v.nodeList.length }, v.stats);
                // build: the figure itself (V23.parts' job time); total: with core.build's upload draw
                if (!had && V23.parts.stats.builds === b0 + 1) out.ms.push({ id, tier, ms: V23.parts.stats.lastMs, total: ms, units: V23.parts.stats.lastUnits, handMs: V23.parts.stats.lastHandMs });
            }
        }
        // motion sampling on a built root draws nothing either
        for (const id of ['sage', 'omen']) for (const clip of ['idle', 'intro', 'lockIn', 'mvp', 'c', 'q', 'e', 'x']) for (let t = 0; t < 3; t += 0.25) V23.motion.sample(id, clip, t, V23.core.build(id, 'show'));
        out.rand = window.__rand.n;
        window.__rand.on = false;
        out.pool = pool0;
        out.misses = V23.parts.stats.poolMisses - miss0;
        // a second, fresh build of every show LOD (V23.parts.figure) has the same hash; each goes back to the pool after
        const free0 = [V23.parts.pool.meshes, V23.parts.pool.groups, V23.parts.pool.vm];
        out.again = {};
        // (each one's job time too: these are warm builds, with the hand keys' pose geometries and the primitives cached)
        out.warmMs = {};
        for (const id of AGENT_ORDER) { const r = V23.parts.figure(V23.core.resolve(id), 'show'); out.warmMs[id] = V23.parts.stats.lastMs; out.again[id] = r.userData.v23.hash; out.released = V23.parts._release(r); }
        out.poolBack = [V23.parts.pool.meshes, V23.parts.pool.groups, V23.parts.pool.vm].join() === free0.join();
        out.missesAll = V23.parts.stats.poolMisses - miss0;
        out.poolSize = V23.parts.pool.size;
        out.poolNeedsMs = V23.parts.pool.needsMs;
        out.kit = ['low', 'medium', 'high', 'ultra'].map((t) => { const g = V23.parts.kitSuperset(t); return { tier: t, v: g.userData.kit.vertices, hash: g.userData.kit.hash, again: V23.parts.kitSuperset(t) === g, modules: g.userData.kit.modules.map((m) => [m.name, m.vertices]) }; });
        // the first-person arm sets WP4 attaches: a sleeve and a detail geometry in hand space, slots from the look's fp;
        // cached per agent (a second call returns the same set and takes nothing from the pool)
        out.fp = {};
        const g0 = V23.parts.pool.geoms;
        for (const id of AGENT_ORDER) V23.parts.fpArms(V23.core.resolve(id));
        const g1 = V23.parts.pool.geoms;
        out.fpCached = AGENT_ORDER.every((id) => V23.parts.fpArms(V23.core.resolve(id)) === V23.parts.fpArms(V23.core.resolve(id))) && V23.parts.pool.geoms === g1;
        out.fpTaken = g0 - g1;
        // design 7.2: the arm set is at most 3 draws (sleeve groups + detail groups), for every agent
        out.fpDraws = AGENT_ORDER.map((id) => { const a = V23.parts.fpArms(V23.core.resolve(id)); return [id, a.draws, a.sleeve.groups.length + a.detail.groups.length, a.cuffFolded]; });
        for (const id of ['sage', 'omen']) {
            const a = V23.parts.fpArms(V23.core.resolve(id));
            a.sleeve.computeBoundingBox();
            out.fp[id] = { sleeve: a.sleeve.attributes.position.count, detail: a.detail.attributes.position.count, groups: [a.sleeve.groups.length, a.detail.groups.length],
                slots: a.slots, wrist: a.wrist, overlay: a.overlay, draws: a.draws, folded: a.cuffFolded, box: [a.sleeve.boundingBox.min.toArray().map((v) => +v.toFixed(2)), a.sleeve.boundingBox.max.toArray().map((v) => +v.toFixed(2))] };
        }
        return out;
    });
    for (const id of ['sage', 'omen']) {
        const f = builds.fp[id];
        assert.ok(f.sleeve > 0 && f.detail > 0 && f.groups[0] >= 1 && f.groups[1] >= 1, id + ': first-person sleeve and detail geometry');
        // both forearms, from the wrists (+-0.08, -0.09) down and back toward the camera
        assert.ok(f.box[0][0] < -0.05 && f.box[1][0] > 0.05 && f.box[0][1] < -0.2 && f.box[1][2] > 0.15, id + ': sleeves in hand space ' + JSON.stringify(f.box));
        console.log('#', id, 'fp arms', JSON.stringify(f));
    }
    assert.deepEqual([builds.fp.sage.slots.sleeve, builds.fp.sage.wrist], [['base', 'skin'], 'ampouleCuff'], 'Sage: a white sleeve over a bare forearm, jade ampoule cuffs');
    // design 7.2: at most 3 draws per arm set; Sage's rolled sleeve needs four materials, so her cuff parts take the sleeve's
    for (const [id, draws, groups] of builds.fpDraws) assert.ok(draws <= 3 && draws === groups, id + ': first-person arm set ' + draws + ' draws (<= 3)');
    assert.deepEqual([builds.fp.sage.draws, builds.fp.sage.folded, builds.fp.sage.slots.detail], [3, true, ['glow']], 'Sage: [base, skin] + [glow], the cuff folded into the sleeve');
    assert.deepEqual([builds.fp.omen.draws, builds.fp.omen.folded], [2, false], 'Omen: [under] + [trim]');
    assert.deepEqual([builds.fp.omen.slots.sleeve, builds.fp.omen.wrist, builds.fp.omen.overlay], [['under'], 'plateRing', 'basePlatesL'], 'Omen: the undersuit sleeve, plate rings, left forearm plates');
    assert.equal(builds.rand, 0, 'no Math.random call while every agent\'s show and world LOD builds and while motion samples');
    assert.ok(builds.pool.made, 'the object pool exists');
    assert.equal(builds.misses, 0, 'every build took its objects from the pool');
    assert.equal(builds.missesAll, 0, 'and so did 29 fresh builds, each released after');
    assert.ok(builds.released && builds.poolBack, 'V23.parts._release gave every fresh build\'s meshes, group and materials back');
    assert.ok(builds.fpCached, 'fpArms is cached per agent');
    assert.ok(builds.fpTaken <= 2 * 29, 'one arm set (2 geometries) per agent at most: ' + builds.fpTaken);
    console.log('# pool', JSON.stringify(builds.poolSize), 'sized in', builds.poolNeedsMs.toFixed(1), 'ms, made in', builds.pool.madeMs.toFixed(1), 'ms');
    // the pool's node count, read from the entries, or by expansion for a look that names a custom module (V2.3 (EP-A,
    // C1)), is exactly what the built figures hold
    const shownMeshes = reg.order.reduce((n, id) => n + 11 + builds.show[id].nodes, 0);
    assert.equal(builds.poolSize.showMeshes, shownMeshes, 'the pool counts each agent\'s show meshes exactly (11 bones + its nodes)');
    // medians: the true middle (the mean of the two middle values for an even count)
    const median = (a) => { const b = a.slice().sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[n >> 1] : (b[n / 2 - 1] + b[n / 2]) / 2) : NaN; };
    const fix2 = (v) => (isFinite(v) ? v.toFixed(2) : '-');
    const fresh = builds.ms;
    const allMs = fresh.map((b) => b.ms), showMs = fresh.filter((b) => b.tier === 'show').map((b) => b.ms);
    console.log('# build ms per figure (V23.parts job time; ' + fresh.length + ' figures built here): median', fix2(median(allMs)),
        '| show median', fix2(median(showMs)), '| max', allMs.length ? Math.max(...allMs).toFixed(2) : '-');
    // the full entries' show figures apart (the stubs are cheap; each role batch adds full entries: re-measure then): cold
    // is their first build here (a new hand key builds its eight pose geometries inside it), warm a rebuild
    const fullShow = reg.order.filter((id) => !reg.res[id].stub);
    const cold = fresh.filter((b) => b.tier === 'show' && fullShow.includes(b.id));
    console.log('# full-entry show figures (' + fullShow.join(', ') + '): cold median', fix2(median(cold.map((b) => b.ms))), 'ms (' + cold.map((b) => b.id + ' ' + b.ms.toFixed(2) + ', ' + b.units + ' units, ' + b.handMs.toFixed(2) + ' ms of it its hand key\'s 8 poses').join('; ') +
        ') | warm median', fix2(median(fullShow.map((id) => builds.warmMs[id]))), 'ms (' + fullShow.map((id) => id + ' ' + builds.warmMs[id].toFixed(2)).join('; ') + ') | target <= 8 ms per figure');
    for (const id of ['sage', 'omen']) {
        const own = fresh.filter((b) => b.id === id);
        console.log('#', id, 'build ms', own.map((b) => b.tier + ' ' + b.ms.toFixed(2) + ' (' + b.units + ' units; with the upload draw ' + b.total.toFixed(2) + ')').join(', ') || '(built at boot)',
            '| show', JSON.stringify(builds.show[id]), 'world', JSON.stringify(builds.world[id]));
    }
    for (const id of reg.order) {
        const s = builds.show[id], w = builds.world[id];
        assert.ok(s.vertices <= 7000, `${id} show LOD ${s.vertices} vertices <= 7,000`);
        assert.ok(s.draws <= 36 && s.objMeshes <= 36, `${id} show LOD ${s.draws} draws, ${s.objMeshes} meshes <= 36`);
        assert.ok(w.meshes <= 6 && w.draws <= 6, `${id} world LOD ${w.draws} draws in ${w.meshes} mesh(es) <= 6`);
        assert.equal(builds.again[id], s.hash, `${id}: a fresh build has the same geometry hash`);
    }
    assert.equal(builds.show.sage.nodes, 9, 'Sage: the prop, its six shards and the two hands are nodes');
    assert.equal(builds.show.omen.nodes, 13, 'Omen: the rift key, ten plates and the two hands are nodes');
    for (const id of agents) matrix(id, 'show LOD within budget (<= 7k vertices, <= 36 meshes)', builds.show[id].vertices <= 7000 && builds.show[id].draws <= 36,
        `${builds.show[id].vertices} v, ${builds.show[id].draws} draws; world ${builds.world[id].draws} draws`);
    // ---- hand nodes: the show LOD's hands swap their key's shared pose geometry by reference ----------------------------
    const hands = await evaluate(() => {
        const out = {};
        for (const id of AGENT_ORDER) {
            const root = V23.core.build(id, 'show'), v = root.userData.v23, H = v.hands;
            const set = H && H.set;
            const r = { key: set && set.key, idle: H && H.idle, poses: set ? Object.keys(set.geoms).sort() : [], uploaded: !!(set && set.uploaded),
                parents: H ? [H.R.parent === v.bones[4], H.L.parent === v.bones[6]] : [], mirror: H ? [H.R.scale.x, H.L.scale.x] : [],
                groups: set ? Object.values(set.geoms).map((g) => g.groups.length) : [], shared: true, seen: {} };
            // a few clips: the hands take the poses the clip names, and the geometry is the set's own object (by reference)
            for (const clip of ['idle', 'c', 'q', 'e', 'x', 'lockIn', 'mvp']) for (let t = 0; t < 1.6; t += 0.02) {
                const pose = V23.motion.sample(id, clip, t, root);
                for (const side of ['R', 'L']) {
                    const m = H[side], want = set.geoms[pose.hands[side]];
                    if (m.geometry !== want) r.shared = false;
                    r.seen[pose.hands[side]] = 1;
                }
            }
            r.seen = Object.keys(r.seen).sort();
            V23.motion.sample(id, 'idle', 0, root);
            out[id] = r;
        }
        // the six cast-hand poses (design 7.1) lead the list
        out.poses = V23.motion.HAND_POSES.slice();
        out.casts = V23.motion.CAST_POSES.slice();
        // Omen's finger snap: the flick releases at 90 ms of the 1.1 s clip (tempo 1.25), Sage's palm press at about 200 ms
        const rel = (id, slot) => { for (let t = 0; t < 0.6; t += 0.002) { const p = V23.motion.sample(id, slot, t, null); if (p.events.some((e) => e.kind === 'release')) return Math.round(p.events.find((e) => e.kind === 'release').t * 1100); } return null; };
        out.release = { omenC: rel('omen', 'c'), sageE: rel('sage', 'e') };
        // breath periods as authored: the spine's breath term repeats every breath[1] seconds
        out.breath = {};
        for (const id of ['sage', 'omen']) {
            const L = V23.core.resolve(id), per = L.idle.breath[1];
            const a = V23.motion.sample(id, 'idle', 0.3, null).bones[3 * 1], b = V23.motion.sample(id, 'idle', 0.3 + per, null).bones[3 * 1];
            out.breath[id] = { per, same: Math.abs(a - b) };
        }
        return out;
    });
    assert.deepEqual(hands.casts, ['open', 'cup', 'fist', 'point', 'snap', 'flat'], 'the six cast-hand poses');
    for (const id of reg.order) {
        const h = hands[id];
        assert.ok(h.key, id + ': a hand key');
        assert.deepEqual(h.poses, hands.poses.slice().sort(), id + ': its hand key holds all eight pose geometries');
        assert.ok(h.uploaded, id + ': the pose geometries were upload-drawn');
        assert.deepEqual(h.parents, [true, true], id + ': the hand nodes are children of the forearms');
        assert.deepEqual(h.mirror, [1, -1], id + ': the left hand mirrors the shared geometry');
        assert.ok(h.shared, id + ': each sampled pose swapped the shared geometry in by reference');
        assert.ok(new Set(h.groups).size === 1 && h.groups[0] >= 1 && h.groups[0] <= 3, id + ': every pose has the same groups ([glove, tips, trim])');
    }
    assert.deepEqual([hands.sage.key, hands.omen.key], ['fingerless|tips', 'gauntlet|one'], 'Sage: bare tips apart from the glove; Omen: one gauntlet draw');
    assert.ok(hands.omen.seen.includes('snap') && hands.omen.seen.includes('clawLow') && hands.sage.seen.includes('flat') && hands.sage.seen.includes('cup'),
        'the clips change the hand shapes: ' + JSON.stringify([hands.sage.seen, hands.omen.seen]));
    console.log('# hand poses seen: sage', hands.sage.seen.join(' '), '| omen', hands.omen.seen.join(' '), '| release ms', JSON.stringify(hands.release));
    assert.ok(hands.release.omenC >= 80 && hands.release.omenC <= 100, 'Omen\'s finger snap releases near 90 ms (tempo 1.25): ' + hands.release.omenC);
    assert.ok(hands.release.sageE >= 180 && hands.release.sageE <= 220, 'Sage\'s palm press releases near 200 ms (tempo 0.78): ' + hands.release.sageE);
    for (const id of ['sage', 'omen']) assert.ok(hands.breath[id].same < 1e-4, id + ': the breath repeats every ' + hands.breath[id].per + ' s (authored period)');
    for (const id of agents) matrix(id, 'show LOD hand nodes swap pose geometry by reference', hands[id].shared, hands[id].key + ', idle ' + hands[id].idle);

    // ---- intros are interruptible; Omen's idle schedules ------------------------------------------------------------
    // The sampler keeps no state between calls: an idle sampled right after an intro, into the same pose object and onto the
    // same root, equals the idle sampled with nothing before it (bones, root, scale, glow, rift card, hand shapes, every node)
    const motion = await evaluate(() => {
        const snapRoot = (root) => {
            const v = root.userData.v23, o = [];
            root.updateMatrixWorld(true);
            for (const b of v.bones) if (b) o.push(b.position.toArray(), b.rotation.toArray().slice(0, 3), b.scale.toArray());
            for (const n of v.nodeList) { const m = v.nodes[n]; o.push(m.position.toArray(), m.rotation.toArray().slice(0, 3), m.scale.toArray(), [m.visible ? 1 : 0]); }
            if (v.hands) o.push([v.hands.R.geometry.name, v.hands.L.geometry.name]);
            const gi = v.slots.indexOf('glow');
            if (gi >= 0) o.push([v.materials[gi].emissiveIntensity]);
            return JSON.stringify(o);
        };
        const snapPose = (p) => {
            const nodes = {};
            for (const k of Object.keys(p.nodes)) { const a = Array.from(p.nodes[k]); if (a.some((x, i) => x !== (i >= 6 ? 1 : 0))) nodes[k] = a; }
            return JSON.stringify([Array.from(p.bones), Array.from(p.root), p.scale, p.glow, p.fx.rift.open, p.hands.L, p.hands.R, p.events.length, nodes]);
        };
        const out = { interrupt: {} };
        for (const id of AGENT_ORDER) {
            const root = V23.core.build(id, 'show'), r = { root: true, pose: true, differs: false };
            for (const t of [0.05, 0.3, 0.7, 1.1]) {
                V23.motion.sample(id, 'idle', t, root);
                const a = snapRoot(root);
                V23.motion.sample(id, 'intro', t, root);
                if (snapRoot(root) !== a) r.differs = true;
                V23.motion.sample(id, 'idle', t, root);
                if (snapRoot(root) !== a) r.root = false;
                const fresh = snapPose(V23.motion.sample(id, 'idle', t, null));
                const P = V23.motion.sample(id, 'intro', t, null);
                if (snapPose(V23.motion.sample(id, 'idle', t, P)) !== fresh) r.pose = false;
            }
            V23.motion.sample(id, 'idle', 0, root);
            out.interrupt[id] = r;
        }
        // Omen's idle for 300 s at 50 Hz (past the 48-event schedule's loop): his head yaw only changes in snaps, so a snap
        // starts at the first sample that differs from the one before; his right hand flexes, his left never does
        const L = V23.core.resolve('omen'), every = L.idle.tic.every.slice();
        let pose = null, prevYaw = null, quiet = 0;
        const starts = [], flex = [], flexL = [];
        let inFlex = false;
        for (let k = 0; k <= 300 * 50; k++) {
            const t = k / 50;
            pose = V23.motion.sample('omen', 'idle', t, pose);
            const yaw = pose.bones[2 * 3 + 1];
            if (prevYaw !== null && Math.abs(yaw - prevYaw) > 1e-6) { if (quiet >= 25) starts.push(t); quiet = 0; } else quiet++;
            prevYaw = yaw;
            const f = pose.hands.R !== L.idle.hands;
            if (f && !inFlex) flex.push([t, pose.hands.R]);
            if (inFlex && !f) flex[flex.length - 1].push(t);
            inFlex = f;
            if (pose.hands.L !== L.idle.hands) flexL.push(t);
        }
        out.snaps = { every, starts };
        out.flex = { flex, flexL: flexL.length, idleHand: L.idle.hands };
        return out;
    });
    for (const id of reg.order) {
        const r = motion.interrupt[id];
        assert.ok(r.root && r.pose, id + ': an intro cut short leaves nothing behind (root ' + r.root + ', pose ' + r.pose + ')');
        assert.ok(r.differs, id + ': (the intro does move the figure, so the comparison means something)');
    }
    for (const id of agents) {
        const r = reg.res[id], m = motion.interrupt[id];
        matrix(id, 'intro <= 1.4 s and interruptible', r.introMs <= 1400 && m.root && m.pose, r.intro + ' ' + r.introMs + ' ms; idle after a cut intro equals a fresh idle');
    }
    // one head-snap schedule: every interval between snaps inside idle.tic.every [4, 6] s (+-1 sample), the loop included
    const st = motion.snaps.starts, gaps = st.slice(1).map((t, i) => t - st[i]);
    console.log('# omen head snaps in 300 s:', st.length, '| intervals', Math.min(...gaps).toFixed(2), '-', Math.max(...gaps).toFixed(2), 's (tic.every ' + motion.snaps.every.join('-') + ')');
    assert.ok(st.length >= 300 / motion.snaps.every[1] - 1 && st.length <= 300 / motion.snaps.every[0] + 1, 'Omen snaps his head ' + st.length + ' times in 300 s');
    assert.deepEqual(gaps.filter((g) => g < motion.snaps.every[0] - 0.021 || g > motion.snaps.every[1] + 0.021).map((g) => +g.toFixed(3)), [], 'every snap interval inside idle.tic.every: one schedule');
    // the finger flex: the right hand leaves clawLow for about 150 ms every 5-8 s; the left hand never flexes
    // (a flex already under way at t = 0 is cut by the window: it is not counted)
    const fx = motion.flex.flex.filter((f) => f[0] > 0), fgaps = fx.slice(1).map((f, i) => f[0] - fx[i][0]), fdur = fx.filter((f) => f.length > 2).map((f) => f[2] - f[0]);
    console.log('# omen finger flexes in 300 s:', fx.length, '(' + [...new Set(fx.map((f) => f[1]))].join(', ') + ') | intervals', Math.min(...fgaps).toFixed(2), '-', Math.max(...fgaps).toFixed(2), 's | lengths', Math.min(...fdur).toFixed(2), '-', Math.max(...fdur).toFixed(2), 's');
    assert.ok(fx.length >= 300 / 8 - 1 && fx.every((f) => f[1] === 'relaxed'), 'Omen\'s right hand flexes to relaxed on its schedule: ' + fx.length);
    assert.deepEqual(fgaps.filter((g) => g < 5 - 0.021 || g > 8 + 0.021), [], 'flex intervals in [5, 8] s');
    assert.ok(fdur.every((d) => d >= 0.13 && d <= 0.17), 'each flex lasts about 150 ms');
    assert.equal(motion.flex.flexL, 0, 'the left hand keeps its idle shape');

    // ---- V2.3 (E1-late, E7): the hip carry row and the two shared intros, on test-only looks -------------------------------
    // Probe looks only: a pilot's entry copied with one field changed, defined for the moment of the check and restored
    // (as tryDef does), so no roster look changes. C26: carry 'hip' puts the right fist on the right hip (the hand 0.95-1.12 m
    // up and within 8 cm of the body's plane, the elbow 10 cm or more further out than the hand), the left arm hanging (its
    // hand under 1.1 m), at rest and over a 6 s idle; at the base the row raised the arm (the hand at 1.445 m). E7: lensRise
    // is a slight crouch that rises (the root 7 cm down at its start, back by 0.75 s) while the glow climbs from 0.35 to 1
    // and never above it; linemanTurn turns the root a quarter turn to face front by 0.75 s with the head turned ahead of
    // the body (never more than 0.35 rad), the root's height and the glow untouched (no crouch, no glow ramp); both at most
    // 1.4 s, both stateless (an idle sampled after a cut intro equals a fresh idle, on the root and on a reused pose)
    const probes = await evaluate(() => {
        const out = { hipLooks: AGENT_ORDER.filter((id) => V23.core.resolve(id).stance.carry === 'hip') };
        const withLook = (id, mut, fn) => {
            const keep = JSON.stringify(AGENT_LOOKS[id]), d = JSON.parse(keep);
            mut(d);
            V23.core.define(id, d);
            try { return fn(); } finally { V23.core.define(id, JSON.parse(keep)); }
        };
        // C26: hand, elbow and left hand in the root's frame
        out.hip = withLook('omen', (d) => { d.stance = { kind: 'wide', weight: 'centre', carry: 'hip' }; }, () => {
            const root = V23.core.build('omen', 'show'), v = root.userData.v23, rows = [];
            const inv = new THREE.Matrix4(), q = new THREE.Vector3();
            const at = (o) => q.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv).toArray();
            const sample = (clip, t) => {
                V23.motion.sample('omen', clip, t, root);
                root.updateMatrixWorld(true);
                inv.copy(root.matrixWorld).invert();
                const hR = at(v.nodes.handR || v.hands.R), fo = at(v.bones[4]), hL = at(v.nodes.handL || v.hands.L);
                rows.push({ clip, t: +t.toFixed(2), hand: hR.map((x) => +x.toFixed(3)), elbowOut: +(fo[0] - hR[0]).toFixed(3), handL: +hL[1].toFixed(3) });
            };
            sample('stance', 0);
            for (let t = 0; t <= 6.001; t += 0.1) sample('idle', t);
            V23.motion.sample('omen', 'idle', 0, root);
            return rows;
        });
        // V2.3 (E11, fix round; review 1): items.md C26's own test. Probe4's heavy-rig copy of Omen (rig heavy, hips 1.02,
        // shoulderScale 1.04, stance wide/centre/hip, the idle's hands 'fist', the prop floating) with the idle style the hip
        // looks use (poised: C26's note on brimstone and tejo) and with Omen's own (coiled: its finger flex), and every full
        // look with carry 'hip' as it is: stance and idle 0-6 s by 0.1 s (the hand node's root-local y and z, the forearm
        // pivot's x against the wrist's, the left wrist's y, and the right hand mesh's inner edge against the furthest-out
        // pelvis, spine and outfit vertex over the hand's height and depth: probe4's measure as written), then in every
        // sample, and 'c', 'q', 'e' and 'x'
        // 0-1.6 s by 0.1 s: whether a vertex of the right hand or forearm lies inside the coat, cell by cell (the body's
        // pelvis, spine and outfit vertices binned by 2 cm of height and depth, each cell taken as filled out to its
        // furthest-out vertex; a limb vertex in a cell and short of that edge is inside by the difference: a slab over the
        // forearm's whole height compared its wrist with the shoulder plates). Each sample also names the hand shape it shows
        // (a finger flex swaps it)
        const c26 = (id, mut) => withLook(id, mut, () => {
            const root = V23.core.build(id, 'show'), v = root.userData.v23, look = V23.core.resolve(id), m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Vector3(), inv = new THREE.Matrix4();
            const hn = v.nodes.handR || v.hands.R, hand = [], H = v.hands;
            hn.traverse((c) => { if (c.isMesh) hand.push(c); });
            const fore = v.bones[4] && v.bones[4].isMesh ? [v.bones[4]] : [];
            // the coat for the inside test: the pelvis and spine meshes (each bone is a mesh of its own primitives) and the
            // outfit nodes they carry (plates and the like), not the other bones they parent (thighs, arms, head) nor the prop
            const bones = new Set(v.bones.filter(Boolean)), body = [];
            for (const k of [0, 1]) { const b = v.bones[k]; if (b && b.isMesh) body.push(b); for (const c of (b ? b.children : [])) if (c.isMesh && !bones.has(c) && c !== v.nodes.prop) body.push(c); }
            const box = (L) => { let x0 = 1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9; for (const c of L) { m.multiplyMatrices(inv, c.matrixWorld); const g = c.geometry.attributes.position; for (let i = 0; i < g.count; i++) { p.fromBufferAttribute(g, i).applyMatrix4(m); x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); } } return { x0, y0, y1, z0, z1 }; };
            // probe4's side, as items.md's test names it: the meshes the pelvis and spine bones parent, vertices out past 10 cm
            // between 0.85 and 1.25 m, the furthest out over the hand's height and depth
            const side = (b) => { let sx = -1; for (const k of [0, 1]) for (const c of v.bones[k].children) { if (!c.isMesh) continue; m.multiplyMatrices(inv, c.matrixWorld); const a = c.geometry.attributes.position; for (let i = 0; i < a.count; i++) { p.fromBufferAttribute(a, i).applyMatrix4(m); if (p.x > 0.1 && p.y > 0.85 && p.y < 1.25 && p.y >= b.y0 && p.y <= b.y1 && p.z >= b.z0 && p.z <= b.z1 && p.x > sx) sx = p.x; } } return sx; };
            const at = (o) => q.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv).toArray();
            const CELL = 0.02, cells = new Map(), key = (y, z) => Math.floor(y / CELL) * 4096 + Math.floor(z / CELL);
            const fill = () => { cells.clear(); for (const c of body) { m.multiplyMatrices(inv, c.matrixWorld); const a = c.geometry.attributes.position; for (let i = 0; i < a.count; i++) { p.fromBufferAttribute(a, i).applyMatrix4(m); if (p.x <= 0) continue; const kk = key(p.y, p.z), was = cells.get(kk); if (was === undefined || p.x > was) cells.set(kk, p.x); } } };
            const inside = (L) => { let d = 0; for (const c of L) { m.multiplyMatrices(inv, c.matrixWorld); const g = c.geometry.attributes.position; for (let i = 0; i < g.count; i++) { p.fromBufferAttribute(g, i).applyMatrix4(m); const e = cells.get(key(p.y, p.z)); if (e !== undefined && p.x < e && e - p.x > d) d = e - p.x; } } return +(d * 1000).toFixed(1); };
            const shapeOf = () => { const g = H && H.R && H.R.geometry, G = H && H.set && H.set.geoms; if (!G) return null; for (const k in G) if (G[k] === g) return k; return '?'; };
            const rows = [];
            const sample = (clip, t) => {
                V23.motion.sample(id, clip, t, root);
                root.updateMatrixWorld(true);
                inv.copy(root.matrixWorld).invert();
                const hb = box(hand), hs = side(hb);
                const hR = at(hn), fo = at(v.bones[4]), hL = at(v.nodes.handL || v.hands.L);
                fill();
                rows.push({ clip, t: +t.toFixed(2), shape: shapeOf(), hand: hR.map((x) => +x.toFixed(3)), elbowOut: +(fo[0] - hR[0]).toFixed(3), handL: +hL[1].toFixed(3),
                    gapMm: hs < 0 ? null : +((hb.x0 - hs) * 1000).toFixed(1), handIn: inside(hand), foreIn: inside(fore) });
            };
            sample('stance', 0);
            for (let t = 0; t <= 6.001; t += 0.1) sample('idle', t);
            for (const s of ['c', 'q', 'e', 'x']) for (let t = 0; t <= 1.6001; t += 0.1) sample(s, t);
            V23.motion.sample(id, 'idle', 0, root);
            return { id, idleHands: look.idle.hands, style: look.idle.style, rig: look.rig, fore: fore.length, rows };
        });
        const heavy = (style) => (d) => { d.rig = 'heavy'; d.hips = 1.02; d.shoulderScale = 1.04; d.stance = { kind: 'wide', weight: 'centre', carry: 'hip' }; d.idle.hands = 'fist'; if (style) d.idle.style = style; d.prop = { m: d.prop.m, hold: 'float', slot: d.prop.slot }; };
        out.c26 = [Object.assign(c26('omen', heavy('poised')), { probe: 'heavy, poised' }), Object.assign(c26('omen', heavy(null)), { probe: 'heavy, Omen\'s coiled idle' })]
            .concat(out.hipLooks.map((id) => Object.assign(c26(id, () => {}), { probe: 'roster look' })));
        // E7: each intro on a pilot's copy (Sage for the glow slot, Omen for a second rig); the pose relative to the idle
        const intro = (id, name) => withLook(id, (d) => { d.showroom.intro = name; d.showroom.introMs = 1000; }, () => {
            const r = { name, introMs: V23.motion.idle(id).introMs, rows: [], root: true, pose: true, events: 0 };
            const root = V23.core.build(id, 'show');
            const snapRoot = () => { root.updateMatrixWorld(true); const o = []; root.traverse((x) => { if (x.isObject3D) o.push(x.position.toArray(), x.rotation.toArray().slice(0, 3), x.scale.toArray()); }); return JSON.stringify(o); };
            let P = null, I = null;
            for (let t = 0; t <= 1.4001; t += 0.05) {
                I = V23.motion.sample(id, 'idle', t, I);
                const iy = I.root[1], iyaw = I.root[3], ihead = I.bones[2 * 3 + 1], iglow = I.glow, iev = I.events.length;
                P = V23.motion.sample(id, 'intro', t, P);
                r.events += P.events.length - iev;
                r.rows.push({ t: +t.toFixed(2), dy: +(P.root[1] - iy).toFixed(4), yaw: +(P.root[3] - iyaw).toFixed(4), head: +(P.bones[2 * 3 + 1] - ihead).toFixed(4), glow: +P.glow.toFixed(4), idleGlow: iglow,
                    dx: +(P.root[0] - I.root[0]).toFixed(4), dz: +(P.root[2] - I.root[2]).toFixed(4) });
                // interruptible: an idle right after the intro equals a fresh idle (on the root and on the reused pose)
                V23.motion.sample(id, 'idle', t, root);
                const a = snapRoot();
                V23.motion.sample(id, 'intro', t, root);
                V23.motion.sample(id, 'idle', t, root);
                if (snapRoot() !== a) r.root = false;
                const fresh = JSON.stringify(Array.from(V23.motion.sample(id, 'idle', t, null).bones));
                if (JSON.stringify(Array.from(V23.motion.sample(id, 'idle', t, V23.motion.sample(id, 'intro', t, null)).bones)) !== fresh) r.pose = false;
            }
            V23.motion.sample(id, 'idle', 0, root);
            return r;
        });
        out.lens = intro('sage', 'lensRise');
        out.turn = intro('omen', 'linemanTurn');
        out.braceRise = !!V23.motion.INTROS.braceRise;
        out.names = Object.keys(V23.motion.INTROS);
        return out;
    });
    console.log('# carry hip: looks that use it:', probes.hipLooks.join(', ') || 'none', '| probe: hand', JSON.stringify(probes.hip[0].hand), 'elbow out', probes.hip[0].elbowOut, 'left hand y', probes.hip[0].handL);
    // V2.3 (M2 integration): stub-era expectation updated: with the role looks merged, brimstone is the one look that
    // carries 'hip' (WP15); the C26 checks below hold its stance and idle to the hip pose
    assert.deepEqual(probes.hipLooks, ['brimstone'], 'only brimstone uses carry \'hip\' (the C26 checks below cover its pose)');
    const hipBad = probes.hip.filter((r) => !(r.hand[1] >= 0.95 && r.hand[1] <= 1.12 && Math.abs(r.hand[2]) <= 0.08 && r.elbowOut >= 0.1 && r.handL < 1.1));
    assert.deepEqual(hipBad, [], 'C26: carry \'hip\' rests the right fist on the hip, elbow out, the left arm hanging (stance and a 6 s idle)');
    assert.equal(probes.hip.length, 62, 'C26: the stance and 61 idle samples');
    // V2.3 (E11, fix round): C26's test (see the probe): in stance and idle the hand node 0.95-1.12 m up and within 8 cm of
    // the body's plane, the forearm pivot 10 cm or more further out than the wrist, the left wrist under 1.1 m, and the hand
    // mesh's inner edge 3-20 mm outside the body's side in the hand's own shape (a finger flex, which opens the hand for
    // 150 ms, is held to 3 mm outside: never in the coat); in the gesture clips the hand and forearm never inside the coat
    for (const P of probes.c26) {
        const rest = P.rows.filter((r) => r.clip === 'stance' || r.clip === 'idle'), gest = P.rows.filter((r) => r.clip !== 'stance' && r.clip !== 'idle');
        const own = rest.filter((r) => r.shape === P.idleHands || r.clip === 'stance'), flex = rest.filter((r) => !(r.shape === P.idleHands || r.clip === 'stance'));
        assert.equal(rest.length, 62, `C26 ${P.id} (${P.probe}): the stance and 61 idle samples`);
        assert.equal(gest.length, 68, `C26 ${P.id} (${P.probe}): 17 samples of each gesture clip`);
        assert.equal(P.fore, 1, `C26 ${P.id}: the forearm mesh measured`);
        assert.deepEqual(rest.filter((r) => !(r.hand[1] >= 0.95 && r.hand[1] <= 1.12 && Math.abs(r.hand[2]) <= 0.08 && r.elbowOut >= 0.1 && r.handL < 1.1)).map((r) => r.clip + ' ' + r.t), [],
            `C26 ${P.id} (${P.probe}): the fist on the hip, elbow out, the left arm hanging`);
        assert.ok(own.length >= 50, `C26 ${P.id} (${P.probe}): samples in the idle's own hand shape (${own.length})`);
        assert.deepEqual(own.filter((r) => !(r.gapMm !== null && r.gapMm >= 3 && r.gapMm <= 20)).map((r) => `${r.clip} ${r.t}: ${r.gapMm} mm`), [], `C26 ${P.id} (${P.probe}): the hand's inner edge 3-20 mm outside the body's side`);
        assert.deepEqual(flex.filter((r) => !(r.gapMm !== null && r.gapMm >= 3)).map((r) => `${r.clip} ${r.t} (${r.shape}): ${r.gapMm} mm`), [], `C26 ${P.id} (${P.probe}): a finger flex keeps the hand outside the coat`);
        assert.deepEqual(P.rows.filter((r) => r.handIn > 0 || r.foreIn > 0).map((r) => `${r.clip} ${r.t}: hand ${r.handIn}, forearm ${r.foreIn} mm inside`), [], `C26 ${P.id} (${P.probe}): the right hand and forearm never inside the coat (stance, idle, and c, q, e, x)`);
        const rng = (L, k) => { const v = L.map((r) => r[k]).filter((x) => x !== null); return v.length ? Math.min(...v) + '..' + Math.max(...v) : 'none'; };
        console.log(`# C26 ${P.id} (${P.probe}, rig ${P.rig}, idle ${P.style}): stance gap ${rest[0].gapMm} mm, idle (own shape ${P.idleHands}) ${rng(own.slice(1), 'gapMm')} mm, flex samples ${flex.length} ${rng(flex, 'gapMm')} mm; gestures: hand's inner edge ${rng(gest, 'gapMm')} mm off the side, deepest vertex inside the coat in any sample: hand ${Math.max(...P.rows.map((r) => r.handIn))} mm, forearm ${Math.max(...P.rows.map((r) => r.foreIn))} mm`);
    }
    assert.ok(!probes.braceRise, 'E7: the retired key braceRise is not registered');
    for (const n of ['lensRise', 'linemanTurn']) assert.ok(probes.names.includes(n), 'E7: ' + n + ' is registered');
    for (const r of [probes.lens, probes.turn]) {
        assert.ok(r.introMs <= 1400 && r.introMs === 1000, `${r.name}: ${r.introMs} ms (at most 1.4 s)`);
        assert.ok(r.root && r.pose, `${r.name}: interruptible (root ${r.root}, pose ${r.pose})`);
        assert.equal(r.events, 0, `${r.name}: no cue events (the AUDIO timeline's fallback plays the motif)`);
        assert.deepEqual(r.rows.filter((x) => x.dx !== 0 || x.dz !== 0).map((x) => x.t), [], `${r.name}: the root stays in place (no step)`);
    }
    const L = probes.lens.rows, row = (rows, t) => rows.find((x) => Math.abs(x.t - t) < 1e-6);
    console.log('# lensRise: dy', L.filter((x, i) => i % 4 === 0).map((x) => x.t + ':' + x.dy).join(' '), '| glow', L.filter((x, i) => i % 4 === 0).map((x) => x.glow).join(' '));
    assert.ok(Math.abs(row(L, 0).dy + 0.07) < 1e-3 && L.every((x) => x.dy <= 1e-6 && x.dy >= -0.0701), 'lensRise: a 7 cm crouch at the start, never lower');
    assert.ok(L.filter((x) => x.t >= 0.75).every((x) => Math.abs(x.dy) < 1e-6), 'lensRise: risen by 0.75 s');
    assert.ok(Math.abs(row(L, 0).glow - 0.35) < 1e-6 && L.filter((x) => x.t >= 0.75).every((x) => Math.abs(x.glow - 1) < 1e-6) && L.every((x) => x.glow <= 1 + 1e-9), 'lensRise: the glow climbs from 0.35 to 1, never above it');
    assert.ok(L.every((x, i) => i === 0 || x.glow >= L[i - 1].glow - 1e-9), 'lensRise: the glow only climbs');
    assert.ok(L.every((x) => x.yaw === 0 && x.head <= 0), 'lensRise: no turn');
    const T = probes.turn.rows;
    console.log('# linemanTurn: yaw', T.filter((x, i) => i % 4 === 0).map((x) => x.t + ':' + x.yaw).join(' '), '| head', T.filter((x, i) => i % 2 === 0).map((x) => x.head).join(' '));
    assert.ok(Math.abs(row(T, 0).yaw - 1.5708) < 1e-3 && T.filter((x) => x.t >= 0.75).every((x) => Math.abs(x.yaw) < 1e-6), 'linemanTurn: a quarter turn, facing front by 0.75 s');
    assert.ok(T.every((x, i) => i === 0 || x.yaw <= T[i - 1].yaw + 1e-9), 'linemanTurn: one way');
    assert.ok(T.every((x) => x.head <= 1e-9 && x.head >= -0.35 - 1e-6) && T.some((x) => x.head < -0.3), 'linemanTurn: the head turns ahead of the body (at most 0.35 rad)');
    assert.ok(T.every((x) => Math.abs(x.dy) < 1e-9 && Math.abs(x.glow - x.idleGlow) < 1e-9), 'linemanTurn: no crouch and no glow ramp');

    // ---- seams and clearances on the show LODs' primitives (no coincident or grazing shells) ---------------------------
    const seams = await evaluate((NP) => {
        const nodeProblems = new Function('return ' + NP)();
        const R0 = V23.parts.rig().rest, out = { problems: [], pairs: 0, checked: {}, traps: {}, keys: {}, clear: {} };
        const bad = (id, what) => out.problems.push(id + ': ' + what);
        const S1 = new THREE.Vector3(1, 1, 1);
        // a primitive's frame (position and rotation; non-uniformly scaled primitives are left out of the cylinder pairs)
        const frame = (s) => new THREE.Matrix4().compose(new THREE.Vector3(s.at[0], s.at[1], s.at[2]),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(s.rot ? s.rot[0] : 0, s.rot ? s.rot[1] : 0, s.rot ? s.rot[2] : 0, s.order || 'XYZ')), S1);
        const axisOf = (s) => new THREE.Vector3(0, 1, 0).transformDirection(frame(s));
        const keyOf = (s) => (s.node !== undefined && s.node !== null ? 'n:' + s.node : 'b' + (s.bone === undefined ? 0 : s.bone));
        const uniform = (s) => !s.scl || s.scl.every((v) => Math.abs(v - 1) < 1e-9);
        const near = (s, p) => new THREE.Vector3(...s.at).distanceTo(new THREE.Vector3(p[0], p[1], p[2])) < 1e-6;
        // V2.3 (EP-A, C46): sections (2)-(4) on one look's primitives, reporting through report(what). The base body runs after
        // every module (_expand), so each body part is the LAST primitive its pick matches: a custom part on a limb or pelvis
        // bone comes earlier and is never taken for the body's own (the old first or longest match could take a strap for
        // the sleeve and fail with a misleading message). A missing part is reported, not thrown.
        function check(X, report, log) {
            const P = X.prims, done = [];
            // (2) each arm: a capsule (the dome on the sleeve's axis at its top end, the same radius and columns) and, unless a
            // rolled sleeve's roll covers it, an elbow of two shells on the pivot: a hemisphere coaxial with the upper arm and
            // in phase with it, 9 mm or more proud of both limb ends, and a whole ball inside it, coaxial with the forearm
            for (const side of ['R', 'L']) {
                const up = side === 'R' ? 3 : 5, fo = up + 1, el = side === 'R' ? R0.elbowR : R0.elbowL;
                const arm = P.filter((s) => s.prim === 'cyl' && s.bone === up && s.node === undefined).pop();
                const fore = P.filter((s) => s.prim === 'cyl' && s.bone === fo && s.node === undefined && !s.hand).pop();
                if (!arm || !fore) { report(side + ': no upper-arm/forearm cylinder'); continue; }
                const top = new THREE.Vector3(0, arm.size[2] / 2, 0).applyMatrix4(frame(arm));
                const dome = P.filter((s) => s.prim === 'sph' && s.bone === up && s.hemi === 0.5 && near(s, top.toArray())).pop();
                if (!dome) report(side + ': no capsule dome on the sleeve\'s top end');
                else if (Math.abs(dome.size[0] - arm.size[0]) > 1e-9 || dome.seg[0] !== arm.seg || axisOf(dome).dot(axisOf(arm)) < 0.999999) report(side + ': the capsule dome does not share the sleeve\'s end ring');
                const upper = P.filter((s) => s.prim === 'sph' && s.bone === up && s.hemi === 0.5 && near(s, el)).pop();
                const ball = P.filter((s) => s.prim === 'sph' && !s.hemi && s.bone === fo && near(s, el)).pop();
                if (X.flags.rolled) { if (upper || ball) report(side + ': an elbow joint under a rolled sleeve'); }
                else if (!upper || !ball) report(side + ': the elbow joint is missing a shell');
                else {
                    const proud = upper.size[0] - Math.max(arm.size[1], fore.size[0]);
                    if (proud < 0.009) report(side + ': the elbow is only ' + (proud * 1000).toFixed(1) + ' mm proud of the limbs');
                    if (upper.seg[0] !== arm.seg || axisOf(upper).dot(axisOf(arm)) < 0.999999) report(side + ': the elbow hemisphere is not coaxial and in phase with the upper arm');
                    if (ball.seg[0] !== fore.seg || axisOf(ball).dot(axisOf(fore)) < 0.999999) report(side + ': the elbow ball is not coaxial and in phase with the forearm');
                    if (!(ball.size[0] < upper.size[0] && ball.size[0] >= fore.size[0] + 0.009 && ball.size[0] > arm.size[1] + 0.004)) report(side + ': the forearm ball does not sit inside the hemisphere and proud of both limbs');
                }
                // (3) every open dome on the upper arm (a shoulder cap, or any module's dome there) clears the capsule everywhere
                // by 6 mm (a real grazing rule: the message names the dome, not a shoulder cap, since a custom part can be one)
                for (const cap of P.filter((s) => s.prim === 'sph' && s.bone === up && s.hemi > 0.5 && s.hemi < 1)) {
                    const F = frame(cap), a = new THREE.Vector3(...el), b = top, ab = b.clone().sub(a), L2 = ab.lengthSq();
                    let min = 1e9;
                    for (let j = 0; j <= 24; j++) for (let k = 0; k < 48; k++) {
                        const th = Math.PI * cap.hemi * j / 24, ph = k / 48 * Math.PI * 2;
                        const q = new THREE.Vector3(-Math.cos(ph) * Math.sin(th) * cap.size[0], Math.cos(th) * cap.size[1], Math.sin(ph) * Math.sin(th) * cap.size[2]).applyMatrix4(F);
                        const t = Math.max(0, Math.min(1, q.clone().sub(a).dot(ab) / L2));
                        const dist = q.distanceTo(a.clone().add(ab.clone().multiplyScalar(t))) - (arm.size[1] + (arm.size[0] - arm.size[1]) * t);
                        if (dist < min) min = dist;
                    }
                    if (min < 0.006) report(side + ': an open dome on the upper arm (hemi ' + cap.hemi + ' at ' + cap.at.map((v) => v.toFixed(3)) + ') comes within ' + (min * 1000).toFixed(1) + ' mm of the sleeve');
                    if (log) log('cap', (min * 1000).toFixed(1));
                }
            }
            done.push('arms');
            // (4) the pelvis floor holds both thighs' cross-sections with a centimetre to spare (rest pose)
            const pel = P.filter((s) => s.prim === 'lathe' && s.bone === 0).pop();
            if (!pel) report('no pelvis shell');
            else {
                const fy = pel.pts[1][1], Rx = pel.pts[1][0], Rz = Rx * (pel.scl ? pel.scl[2] : 1);
                for (const bone of [9, 11]) {
                    const th = P.filter((s) => s.prim === 'cyl' && s.bone === bone && s.node === undefined).pop();
                    if (!th) { report('no thigh cylinder on bone ' + bone); continue; }
                    const h = th.size[2], u = axisOf(th), c0 = new THREE.Vector3(...th.at);
                    const t = (fy - c0.y) / u.y, c = c0.clone().add(u.clone().multiplyScalar(t)), r = th.size[1] + (th.size[0] - th.size[1]) * (t + h / 2) / h;
                    let worst = 1e9;
                    for (let k = 0; k < 64; k++) {
                        const a = k / 64 * Math.PI * 2, qx = c.x + Math.cos(a) * r / Math.abs(u.y), qz = c.z + Math.sin(a) * r;
                        // the gap to the floor's rim along the ray from the pelvis's centre through the point
                        const e = Math.sqrt((qx / Rx) * (qx / Rx) + (qz / Rz) * (qz / Rz));
                        worst = Math.min(worst, (1 - e) * Math.hypot(qx, qz) / e);
                    }
                    // (a NaN fails too)
                    if (!(worst >= 0.01)) report('thigh ' + bone + ' passes the pelvis floor only ' + (worst * 1000).toFixed(1) + ' mm inside its rim');
                    if (log) log('floor', (worst * 1000).toFixed(1));
                }
            }
            done.push('pelvis');
            return done;
        }
        for (const id of AGENT_ORDER) {
            const look = V23.core.resolve(id), X = V23.parts._prims(look, 'show'), P = X.prims;
            const done = [];
            // V2.3 (EP-A, C1): the node count (skipped for a look that names a custom module) and unique node names, through
            // the function the C1 probe at the end of the file runs too
            for (const w of nodeProblems(X)) bad(id, w);
            // (1) coaxial cylinders on one node: at least 6 mm apart (less any tilt) where they overlap, and facing caps of
            // cylinders that do not overlap at least 3 mm apart across the whole cap
            const cyl = P.filter((s) => s.prim === 'cyl' && uniform(s));
            for (let i = 0; i < cyl.length; i++) for (let j = i + 1; j < cyl.length; j++) {
                const a = cyl[i], b = cyl[j];
                if (keyOf(a) !== keyOf(b)) continue;
                const ua = axisOf(a), dot = ua.dot(axisOf(b));
                if (Math.abs(dot) < 0.999) continue;
                const d = new THREE.Vector3(b.at[0] - a.at[0], b.at[1] - a.at[1], b.at[2] - a.at[2]), along = d.dot(ua);
                if (d.clone().sub(ua.clone().multiplyScalar(along)).length() > 0.004) continue;
                out.pairs++;
                const ha = a.size[2] / 2, hb = b.size[2] / 2, sg = dot > 0 ? 1 : -1;
                const rA = (y) => a.size[1] + (a.size[0] - a.size[1]) * (y + ha) / (2 * ha);
                const rB = (y) => { const yb = (y - along) * sg; return b.size[1] + (b.size[0] - b.size[1]) * (yb + hb) / (2 * hb); };
                const lo = Math.max(-ha, along - hb), hi = Math.min(ha, along + hb), ov = hi - lo;
                const tilt = Math.sqrt(Math.max(0, 1 - dot * dot)), rmax = Math.max(a.size[0], a.size[1], b.size[0], b.size[1]);
                if (ov > 0.002) {
                    const dr = Math.min(Math.abs(rA(lo) - rB(lo)), Math.abs(rA(hi) - rB(hi)));
                    if (dr - rmax * tilt < 0.006) bad(id, 'coaxial cylinders on ' + keyOf(a) + ' only ' + (dr * 1000).toFixed(1) + ' mm apart over ' + (ov * 1000).toFixed(1) + ' mm');
                } else if (!a.open && !b.open && -ov - 2 * rmax * tilt < 0.003) bad(id, 'stacked caps on ' + keyOf(a) + ' ' + (-ov * 1000).toFixed(1) + ' mm apart, tilted ' + tilt.toFixed(3));
            }
            done.push('cylinders');
            // (2)-(4)
            for (const k of check(X, (w) => bad(id, w), (kind, mm) => (out.checked[kind] = out.checked[kind] || []).push(id + ' ' + mm))) done.push(k);
            out.checked[id] = done;
        }
        // V2.3 (EP-A, C46): page-only trap modules (letters-only names no agent uses), each one shape where a first or longest
        // match took it for the body's own part: a reel drum on the pelvis bone, a strap tube along the upper arm (longer
        // than it), a cuff tube along the forearm, a hemisphere on the elbow pivot, a rod along the thigh (longer than it).
        // Each is added to a copy of Omen (sleeves not rolled) and of Sage (rolled, with shoulder caps): the body checks
        // find nothing. (Not the elbow trap on Sage: under a rolled sleeve a dome at the elbow pivot is what (2) forbids; the
        // PARTS header's custom-module rules tell the role batches so.)
        // A stud dome on the upper arm grazes the sleeve for real and stays reported, under its own name.
        const put = (s) => function (cx) { cx.out.push(Object.assign({ rot: null, slot: 'trim' }, JSON.parse(JSON.stringify(s)))); };
        const TRAPS = {
            seamTrapLathe: { prim: 'lathe', size: null, at: [-0.27, 0.95, 0], rot: [0, 0, Math.PI / 2], bone: 0, seg: 12, pts: [[0.0, -0.03], [0.045, -0.03], [0.045, 0.03], [0.0, 0.03]] },
            seamTrapArm: { prim: 'cyl', size: [0.018, 0.018, 0.31], at: [0.55, 1.4, 0], rot: [0, 0, 0.05], bone: 3, seg: 8 },
            seamTrapFore: { prim: 'cyl', size: [0.02, 0.02, 0.27], at: [0.55, 1.12, 0], rot: null, bone: 4, seg: 8 },
            seamTrapElbow: { prim: 'sph', size: [0.07, 0.07, 0.07], at: R0.elbowR.slice(), rot: [Math.PI, 0, 0], bone: 3, hemi: 0.5, seg: [10, 4] },
            seamTrapThigh: { prim: 'cyl', size: [0.015, 0.015, 0.5], at: [0.34, 0.7, 0], rot: null, bone: 9, seg: 8 },
            seamTrapDome: { prim: 'sph', size: [0.02, 0.02, 0.02], at: [0.5, 1.38, 0], rot: [0, 0, -Math.PI / 2], bone: 3, hemi: 0.7, seg: [8, 5] }
        };
        out.trapDefined = Object.keys(TRAPS).map((n) => V23.parts.define(n, put(TRAPS[n])));
        const withTrap = (id, m) => { const L = JSON.parse(JSON.stringify(V23.core.resolve(id))); L.equipment = L.equipment.concat([{ m: m, at: 'belt', slot: 'trim' }]); return L; };
        const runTrap = (id, m) => { const P = []; check(V23.parts._prims(withTrap(id, m), 'show'), (w) => P.push(w)); return P; };
        for (const m of ['seamTrapLathe', 'seamTrapArm', 'seamTrapFore', 'seamTrapElbow', 'seamTrapThigh']) out.traps['omen+' + m] = runTrap('omen', m);
        for (const m of ['seamTrapLathe', 'seamTrapArm', 'seamTrapFore', 'seamTrapThigh']) out.traps['sage+' + m] = runTrap('sage', m);
        out.trapDome = runTrap('sage', 'seamTrapDome');
        // (5) an orbiting prop (hold orbitR: Omen's rift key, and any full entry's), in the right forearm's frame where it
        // orbits, stays 1.5 cm or more outside every vertex of the forearm mesh and the right hand, over the idle, the intro,
        // the lock-in, the MVP pose and every slot clip. V2.3 (EP-A, C47): for every full entry with that hold
        const inv = new THREE.Matrix4(), m = new THREE.Matrix4(), p = new THREE.Vector3();
        const ext = (mesh, into) => { m.multiplyMatrices(inv, mesh.matrixWorld); const a = mesh.geometry.attributes.position; for (let i = 0; i < a.count; i++) { p.fromBufferAttribute(a, i).applyMatrix4(m); if (p.x < into[0]) into[0] = p.x; if (p.x > into[1]) into[1] = p.x; } };
        for (const id of AGENT_ORDER) {
            const look = V23.core.resolve(id);
            if (look.stub || look.prop.hold !== 'orbitR') continue;
            const root = V23.core.build(id, 'show'), v = root.userData.v23, fo = v.bones[4], hand = v.nodes.handR, prop = v.nodes.prop;
            if (!prop) { bad(id, 'the orbiting prop is not a \'prop\' node'); continue; }
            let gap = 1e9, samples = 0;
            for (const clip of ['idle', 'intro', 'lockIn', 'mvp', 'c', 'q', 'e', 'x']) for (let t = 0; t < 6; t += 0.05) {
                V23.motion.sample(id, clip, t, root);
                root.updateMatrixWorld(true);
                inv.copy(fo.matrixWorld).invert();
                const k = [1e9, -1e9], h = [1e9, -1e9];
                ext(prop, k); ext(hand, h); ext(fo, h);
                gap = Math.min(gap, k[0] - h[1]);
                samples++;
            }
            V23.motion.sample(id, 'idle', 0, root);
            out.keys[id] = { parent: prop.parent === fo, gap, samples };
        }
        out.key = out.keys.omen;
        // (6) V2.3 (EP-A, C47): every full entry's prop node (and everything under it: Sage's shards) against the rest of its
        // own show figure (every visible mesh but the holding hand's, for a hand hold), on the stance, the idle from 0 to
        // max(12, tic.every[1] + 1) s every 0.1 s and the tic clip every 0.05 s: the closest vertex-to-triangle distance both
        // ways and the triangle edges that cross a triangle both ways (Moller-Trumbore), within the prop's box grown by 3 cm.
        // A contact is a body part (bone or node) closer than 6 mm or crossed, named with the clip it happens in.
        function d2PT(px, py, pz, A, ia, ib, ic) {
            const ax = A[ia], ay = A[ia + 1], az = A[ia + 2], bx = A[ib], by = A[ib + 1], bz = A[ib + 2], cx = A[ic], cy = A[ic + 1], cz = A[ic + 2];
            const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az, apx = px - ax, apy = py - ay, apz = pz - az;
            const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
            let qx, qy, qz;
            if (d1 <= 0 && d2 <= 0) { qx = ax; qy = ay; qz = az; } else {
                const bpx = px - bx, bpy = py - by, bpz = pz - bz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
                if (d3 >= 0 && d4 <= d3) { qx = bx; qy = by; qz = bz; } else {
                    const vc = d1 * d4 - d3 * d2;
                    if (vc <= 0 && d1 >= 0 && d3 <= 0) { const t = d1 / (d1 - d3); qx = ax + t * abx; qy = ay + t * aby; qz = az + t * abz; } else {
                        const cpx = px - cx, cpy = py - cy, cpz = pz - cz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
                        if (d6 >= 0 && d5 <= d6) { qx = cx; qy = cy; qz = cz; } else {
                            const vb = d5 * d2 - d1 * d6;
                            if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); qx = ax + w * acx; qy = ay + w * acy; qz = az + w * acz; } else {
                                const va = d3 * d6 - d5 * d4;
                                if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); qx = bx + w * (cx - bx); qy = by + w * (cy - by); qz = bz + w * (cz - bz); }
                                else { const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; qx = ax + abx * v + acx * w; qy = ay + aby * v + acy * w; qz = az + abz * v + acz * w; }
                            }
                        }
                    }
                }
            }
            const dx = px - qx, dy = py - qy, dz = pz - qz;
            return dx * dx + dy * dy + dz * dz;
        }
        function segTri(P, ip, iq, A, ia, ib, ic) {
            const ox = P[ip], oy = P[ip + 1], oz = P[ip + 2], dx = P[iq] - ox, dy = P[iq + 1] - oy, dz = P[iq + 2] - oz;
            const e1x = A[ib] - A[ia], e1y = A[ib + 1] - A[ia + 1], e1z = A[ib + 2] - A[ia + 2], e2x = A[ic] - A[ia], e2y = A[ic + 1] - A[ia + 1], e2z = A[ic + 2] - A[ia + 2];
            const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x, a = e1x * hx + e1y * hy + e1z * hz;
            if (Math.abs(a) < 1e-12) return false;
            const f = 1 / a, sx = ox - A[ia], sy = oy - A[ia + 1], sz = oz - A[ia + 2], u = f * (sx * hx + sy * hy + sz * hz);
            if (u < 0 || u > 1) return false;
            const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = f * (dx * qx + dy * qy + dz * qz);
            if (v < 0 || u + v > 1) return false;
            const t = f * (e2x * qx + e2y * qy + e2z * qz);
            return t > 1e-6 && t < 1 - 1e-6;
        }
        const visible = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
        const wv = new THREE.Vector3();
        function soup(meshes) {
            let nv = 0, nt = 0;
            for (const mm of meshes) { const g = mm.geometry, a = g.attributes.position; if (!a) continue; nv += a.count; nt += g.index ? g.index.count / 3 : a.count / 3; }
            const P = new Float32Array(nv * 3), T = new Int32Array(nt * 3), who = new Int32Array(nt);
            let ov = 0, ot = 0;
            meshes.forEach((mm, mi) => {
                const g = mm.geometry, a = g.attributes.position;
                if (!a) return;
                for (let i = 0; i < a.count; i++) { wv.fromBufferAttribute(a, i).applyMatrix4(mm.matrixWorld); P[(ov + i) * 3] = wv.x; P[(ov + i) * 3 + 1] = wv.y; P[(ov + i) * 3 + 2] = wv.z; }
                const n = g.index ? g.index.count : a.count;
                for (let k = 0; k < n; k++) T[ot * 3 + k] = (ov + (g.index ? g.index.getX(k) : k)) * 3;
                for (let k = 0; k < n / 3; k++) who[ot + k] = mi;
                ov += a.count; ot += n / 3;
            });
            return { P, T, who, nt };
        }
        function clearance(root, info, look) {
            const hold = look.prop && look.prop.hold, propSet = new Set(), skip = new Set();
            info.nodes.prop.traverse((o) => propSet.add(o));
            const holder = hold === 'handR' ? info.nodes.handR : hold === 'handL' ? info.nodes.handL : null;
            if (holder) holder.traverse((o) => skip.add(o));
            const pm = [], bm = [];
            root.traverse((o) => { if (!o.isMesh || !visible(o)) return; if (propSet.has(o)) pm.push(o); else if (!skip.has(o)) bm.push(o); });
            const S = soup(pm), B = soup(bm), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
            for (let i = 0; i < S.P.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], S.P[i + k] - 0.03); hi[k] = Math.max(hi[k], S.P[i + k] + 0.03); }
            const nearT = [];
            for (let t = 0; t < B.nt; t++) {
                const a = B.T[t * 3], b = B.T[t * 3 + 1], c = B.T[t * 3 + 2];
                let ok = true;
                for (let k = 0; k < 3 && ok; k++) if (Math.max(B.P[a + k], B.P[b + k], B.P[c + k]) < lo[k] || Math.min(B.P[a + k], B.P[b + k], B.P[c + k]) > hi[k]) ok = false;
                if (ok) nearT.push(t);
            }
            const label = (mi) => { const wm = bm[mi], bi = info.bones.indexOf(wm); if (bi >= 0) return 'bone' + bi; const k = Object.keys(info.nodes).find((kk) => info.nodes[kk] === wm); if (k) return k;
                const pk = wm.parent && Object.keys(info.nodes).find((kk) => info.nodes[kk] === wm.parent); return pk ? 'child:' + pk : (wm.parent && info.bones.indexOf(wm.parent) >= 0 ? 'child:bone' + info.bones.indexOf(wm.parent) : 'mesh' + mi); };
            const per = {};
            const note = (mi, d2, x) => { const l = label(mi), e = per[l] || (per[l] = { mm: 1e9, cross: 0 }); if (d2 !== null) e.mm = Math.min(e.mm, Math.sqrt(d2) * 1000); e.cross += x; };
            let best = 1e9, cross = 0;
            for (const t of nearT) {
                const a = B.T[t * 3], b = B.T[t * 3 + 1], c = B.T[t * 3 + 2];
                for (let i = 0; i < S.P.length; i += 3) { const d = d2PT(S.P[i], S.P[i + 1], S.P[i + 2], B.P, a, b, c); note(B.who[t], d, 0); if (d < best) best = d; }
                for (let u = 0; u < S.nt; u++) {
                    const q0 = S.T[u * 3], q1 = S.T[u * 3 + 1], q2 = S.T[u * 3 + 2];
                    if (segTri(S.P, q0, q1, B.P, a, b, c) || segTri(S.P, q1, q2, B.P, a, b, c) || segTri(S.P, q2, q0, B.P, a, b, c)) { cross++; note(B.who[t], null, 1); }
                    if (segTri(B.P, a, b, S.P, q0, q1, q2) || segTri(B.P, b, c, S.P, q0, q1, q2) || segTri(B.P, c, a, S.P, q0, q1, q2)) { cross++; note(B.who[t], null, 1); }
                }
            }
            const seen = new Set();
            for (const t of nearT) for (let j = 0; j < 3; j++) {
                const i = B.T[t * 3 + j];
                if (seen.has(i)) continue;
                seen.add(i);
                for (let u = 0; u < S.nt; u++) { const d = d2PT(B.P[i], B.P[i + 1], B.P[i + 2], S.P, S.T[u * 3], S.T[u * 3 + 1], S.T[u * 3 + 2]); note(B.who[t], d, 0); if (d < best) best = d; }
            }
            return { gap: cross ? 0 : Math.sqrt(best), cross, per };
        }
        const steps = (end, dt) => Array.from({ length: Math.round(end / dt) + 1 }, (_, i) => i * dt);
        for (const id of AGENT_ORDER) {
            const look = V23.core.resolve(id);
            if (look.stub) continue;
            const root = V23.core.build(id, 'show'), v = root.userData.v23;
            if (!v.nodes.prop) { bad(id, 'a full entry\'s prop is a \'prop\' node'); continue; }
            const tic = look.idle.tic, runs = [['stance', [0]], ['idle', steps(Math.max(12, (tic && tic.every ? tic.every[1] : 0) + 1), 0.1)]];
            if (tic && tic.clip) runs.push(['tic:' + tic.clip, steps(1, 0.05)]);
            const contacts = {};
            let worst = null, samples = 0;
            for (const [clip, ts] of runs) for (const t of ts) {
                V23.motion.sample(id, clip, t, root);
                root.updateMatrixWorld(true);
                const c = clearance(root, v, look);
                samples++;
                for (const [l, e] of Object.entries(c.per)) if (e.cross > 0 || e.mm < 6) {
                    const k = contacts[l + '@' + clip] || (contacts[l + '@' + clip] = { mm: 1e9, cross: 0, t: [t, t] });
                    k.mm = Math.min(k.mm, e.mm); k.cross += e.cross; k.t[1] = t;
                }
                if (!worst || c.gap < worst.gap || (c.gap === worst.gap && c.cross > worst.cross)) worst = { clip: clip, t: +t.toFixed(2), gap: c.gap, mm: c.gap > 1 ? '>30' : +(c.gap * 1000).toFixed(1), cross: c.cross };
            }
            // information only: the casts and the showroom clips (one-hand casts and intros move parts through the arms by
            // design; these stay on the contact sheet's eye check)
            const info = {};
            for (const clip of ['c', 'q', 'e', 'x', 'intro', 'lockIn', 'mvp']) {
                let mn = 1e9, x = 0;
                for (const t of steps(2.5, 0.1)) { V23.motion.sample(id, clip, t, root); root.updateMatrixWorld(true); const c = clearance(root, v, look); mn = Math.min(mn, c.gap); x += c.cross; }
                info[clip] = (mn > 1 ? '>30' : (mn * 1000).toFixed(1)) + ' mm' + (x ? ', ' + x + ' crossings' : '');
            }
            V23.motion.sample(id, 'idle', 0, root);
            out.clear[id] = { contacts: Object.keys(contacts).sort(), detail: Object.keys(contacts).sort().map((k) => k + ' ' + contacts[k].mm.toFixed(1) + ' mm, ' + contacts[k].cross + ' crossings, t ' + contacts[k].t.map((x) => x.toFixed(2)).join('-')), worst, samples, info };
        }
        return out;
    }, NODE_PROBLEMS);
    console.log('# seams: ' + seams.pairs + ' coaxial cylinder pairs checked; open domes on the upper arms clear by (mm)', (seams.checked.cap || []).join(', '), '| pelvis floor margins (mm)',
        [...new Set((seams.checked.floor || []).map((s) => s.split(' ')[1]))].join(', '), '| orbiting props', Object.entries(seams.keys).map(([id, k]) => id + ' ' + (k.gap * 1000).toFixed(1) + ' mm over ' + k.samples + ' samples').join(', '));
    assert.deepEqual(seams.problems, [], 'no coincident or grazing shells, capsule shoulders, elbow balls, cap and floor clearances');
    for (const id of reg.order) assert.deepEqual(seams.checked[id], ['cylinders', 'arms', 'pelvis'], id + ': seam checks ran');
    // V2.3 (EP-A, C46): the traps are not taken for the body's own parts; the stud dome grazes for real, named as a dome
    assert.deepEqual(seams.trapDefined, [true, true, true, true, true, true], 'the trap modules registered in this page');
    assert.equal(Object.keys(seams.traps).length, 9, 'nine trap cases ran');
    for (const [k, p] of Object.entries(seams.traps)) assert.deepEqual(p, [], 'C46: ' + k + ': a custom part on a limb or pelvis bone is not taken for the body\'s own');
    assert.equal(seams.trapDome.length, 1, 'C46: the stud dome is the one problem: ' + JSON.stringify(seams.trapDome));
    assert.match(seams.trapDome[0], /^R: an open dome on the upper arm \(hemi 0\.7 at 0\.500,1\.380,0\.000\) comes within -?\d+\.\d mm of the sleeve$/, 'C46: the dome is named as a dome');
    // (5) orbiting props
    assert.ok(seams.key && seams.key.parent, 'Omen\'s rift key rides his right forearm');
    assert.ok(seams.key.gap >= 0.015, 'the rift key stays 1.5 cm or more off the right hand and forearm in every clip: ' + (seams.key.gap * 1000).toFixed(1) + ' mm');
    for (const [id, k] of Object.entries(seams.keys)) {
        assert.ok(k.parent, id + ': the orbiting prop rides the right forearm');
        assert.ok(k.gap >= 0.015, id + ': the orbiting prop stays 1.5 cm or more off the right hand and forearm in every clip: ' + (k.gap * 1000).toFixed(1) + ' mm');
    }
    // (6) V2.3 (EP-A, C47): every full entry's prop clears its body by 6 mm with no crossing on the stance, idle and tic. A
    // known contact is listed exactly (a new contact fails, and the entry goes when its fix lands): Sage's crystal lattice
    // against her torso (bone 1: the stance on, through the idle and the tic) and her hands in the idle and tic, a pilot fix
    // the coordinator owns (C47 option b)
    const KNOWN_CONTACT = { sage: ['bone1@idle', 'bone1@stance', 'bone1@tic:checkAmpoule', 'handL@idle', 'handR@idle', 'handR@tic:checkAmpoule'] };
    assert.deepEqual(Object.keys(seams.clear).sort(), full.slice().sort(), 'C47: every full entry\'s prop was measured');
    for (const [id, c] of Object.entries(seams.clear)) {
        console.log('# prop clearance', id, c.samples, 'samples: worst', JSON.stringify(c.worst), '| contacts', c.detail.join('; ') || 'none', '| casts and showroom clips (information)', JSON.stringify(c.info));
        assert.deepEqual(c.contacts, KNOWN_CONTACT[id] || [], id + ': the prop clears the body by 6 mm with no crossing on its stance, idle and tic (C47)');
    }

    // ---- V23.motion.sample allocates nothing once warm (design 15: no per-frame allocation in V23 update paths) ----------
    // The sampling heap profiler (64-byte interval, collected objects kept) attributes every JS heap allocation to its call
    // stack. A control run (a fresh pose per call) shows the probe sees allocations under V23.motion.sample; then 9,000
    // samples of idles, intros, gestures, lock-ins, tics and MVP poses into reused poses must allocate less than a byte
    // per 2 samples there (one 16-byte object per call would be 8 bytes per sample; what remains is one-time JIT data).
    const cdp = await page.context().newCDPSession(page);
    const sampleBatch = (n, reuse) => evaluate(([n, reuse]) => {
        const ids = ['sage', 'omen', 'jett', 'killjoy'], clips = ['idle', 'intro', 'c', 'q', 'e', 'x', 'lockIn', 'mvp', 'tic:checkAmpoule'];
        const roots = ids.map((id) => V23.core.build(id, 'show'));
        let k = 0;
        for (let i = 0; i < n; i++) for (let a = 0; a < ids.length; a++) { V23.motion.sample(ids[a], clips[i % clips.length], (i % 97) * 0.017, reuse ? roots[a] : null); k++; }
        return k;
    }, [n, reuse]);
    // V23.motion.sample by its line in the page (perfTelemetry has a 'sample' too); profile lines are 0-based
    const srcLines = fs.readFileSync(GAME_FILE, 'utf8').split('\n');
    const sampleLine = srcLines.findIndex((l) => /^\s*sample: function \(agentId, clip, t, out\) \{/.test(l));
    assert.ok(sampleLine > 0, 'V23.motion.sample found in the source');
    const profiled = async (n, reuse) => {
        await cdp.send('HeapProfiler.enable');
        await cdp.send('HeapProfiler.startSampling', { samplingInterval: 64, includeObjectsCollectedByMinorGC: true, includeObjectsCollectedByMajorGC: true });
        const count = await sampleBatch(n, reuse);
        const { profile } = await cdp.send('HeapProfiler.stopSampling');
        await cdp.send('HeapProfiler.disable');
        let under = 0, total = 0;
        const sites = {};
        const walk = (node, inSample) => {
            const here = inSample || (node.callFrame.functionName === 'sample' && node.callFrame.lineNumber === sampleLine);
            const bytes = node.selfSize || 0;
            total += bytes;
            if (here && bytes) { under += bytes; const k = node.callFrame.functionName + ':' + (node.callFrame.lineNumber + 1); sites[k] = (sites[k] || 0) + bytes; }
            for (const c of node.children || []) walk(c, here);
        };
        walk(profile.head, false);
        return { count, under, total, sites };
    };
    // the control first: a fresh pose per call allocates under sample, and the profile sees it (the probe can fail)
    await sampleBatch(300, false);
    const control = await profiled(300, false);
    // then warm the reuse path again (ending a profiler session drops optimized code, and unoptimized frames box their
    // doubles: VM allocations that optimized code does not make), and measure
    await sampleBatch(5000, true);
    const steady = await profiled(2250, true);
    console.log('# heap: control (new pose each call)', control.count, 'samples,', control.under, 'bytes under V23.motion.sample | reused poses', steady.count, 'samples,',
        steady.under, 'bytes', JSON.stringify(steady.sites), '(all sampled allocations', steady.total, 'bytes)');
    assert.ok(control.under > 50 * control.count, 'the heap probe attributes a fresh pose\'s allocations to V23.motion.sample: ' + control.under + ' bytes');
    assert.ok(steady.under < 0.5 * steady.count, 'V23.motion.sample allocates nothing per call once warm: ' + steady.under + ' bytes over ' + steady.count + ' samples ' + JSON.stringify(steady.sites));

    const kitBudget = { low: 600, medium: 1100, high: 2400, ultra: 3000 };
    for (const k of builds.kit) {
        assert.ok(k.v <= kitBudget[k.tier], `kit superset ${k.tier}: ${k.v} vertices <= ${kitBudget[k.tier]}`);
        assert.ok(k.again, `kit superset ${k.tier} is cached`);
    }
    // design 3.4: kit modules at most 48 vertices each (the Medium tier, boxes and the halo's half torus)
    const medium = builds.kit.find((k) => k.tier === 'medium');
    assert.deepEqual(medium.modules.filter(([, v]) => v > 48), [], 'every Medium kit module has at most 48 vertices');
    console.log('# Medium kit module vertices:', medium.modules.map(([n, v]) => n + ' ' + v).join(', '));

    // ---- kit modules inside the union hit volume +0.03 m at every archetype scale --------------------------------------
    const kitData = await evaluate(() => ['low', 'medium', 'high', 'ultra'].map((t) => {
        const g = V23.parts.kitSuperset(t);
        return { tier: t, p: Array.from(g.attributes.position.array), uv: Array.from(g.attributes.uv.array), bone: Array.from(g.attributes.aBone.array), idx: Array.from(g.index.array) };
    }));
    const scales = await evaluate(() => Object.values(ENEMY_ARCHETYPES).map((a) => [a.id, a.scale.x, a.scale.y, a.scale.z]));
    // the page's own template bounds agree with the boxes read from the source (Low is this machine's content tier)
    const tplLow = await evaluate(() => CONTENT.detailedModels ? null : ['enemyTorso', 'enemyLegs', 'enemyHead'].map((k) => { const g = actorTemplates[k]; g.computeBoundingBox(); return [g.boundingBox.min.toArray(), g.boundingBox.max.toArray()]; }));
    if (tplLow) {
        const ext = (list) => [0, 1, 2].map((a) => [Math.min(...list.map((b) => b.c[a] - b.h[a])), Math.max(...list.map((b) => b.c[a] + b.h[a]))]);
        const torso = ext(boxes.low.slice(0, 2)), legs = ext([boxes.low[2]]), head = ext([boxes.low[3]]);
        for (const [i, e] of [torso, legs, head].entries()) for (let a = 0; a < 3; a++) {
            assert.ok(Math.abs(tplLow[i][0][a] - e[a][0]) < 1e-4 && Math.abs(tplLow[i][1][a] - e[a][1]) < 1e-4, 'the Low hit boxes match actorTemplates');
        }
    }
    const MARGIN = 0.03;
    const outside = {};
    const inside = (q, list, s) => list.some((b) => Math.abs(q[0] - b.c[0] * s[0]) <= b.h[0] * s[0] + MARGIN + 1e-6 && Math.abs(q[1] - b.c[1] * s[1]) <= b.h[1] * s[1] + MARGIN + 1e-6 && Math.abs(q[2] - b.c[2] * s[2]) <= b.h[2] * s[2] + MARGIN + 1e-6);
    const modulesSeen = {};
    for (const k of kitData) {
        const list = k.tier === 'low' ? boxes.low : boxes.detailed;
        const n = k.p.length / 3;
        const mod = (i) => Math.round(k.uv[i * 2]) - 2;
        // every vertex and every triangle centroid
        const pts = [];
        for (let i = 0; i < n; i++) pts.push([k.p[i * 3], k.p[i * 3 + 1], k.p[i * 3 + 2], mod(i)]);
        for (let t = 0; t < k.idx.length; t += 3) {
            const a = k.idx[t], b = k.idx[t + 1], c = k.idx[t + 2];
            pts.push([(k.p[a * 3] + k.p[b * 3] + k.p[c * 3]) / 3, (k.p[a * 3 + 1] + k.p[b * 3 + 1] + k.p[c * 3 + 1]) / 3, (k.p[a * 3 + 2] + k.p[b * 3 + 2] + k.p[c * 3 + 2]) / 3, mod(a)]);
        }
        for (const [aid, sx, sy, sz] of scales) for (const q of pts) {
            (modulesSeen[k.tier] = modulesSeen[k.tier] || new Set()).add(q[3]);
            if (!inside([q[0] * sx, q[1] * sy, q[2] * sz], list, [sx, sy, sz])) (outside[k.tier + '/' + aid + '/' + q[3]] = outside[k.tier + '/' + aid + '/' + q[3]] || []).push(q.slice(0, 3).map((v) => +v.toFixed(3)));
        }
        // uv.y is a zone (0, 1 or 2); aBone a kit bone (head 2, back 1, shoulders 3 / 5, orb 4, tails 0)
        for (let i = 0; i < n; i++) { assert.ok([0, 1, 2].indexOf(Math.round(k.uv[i * 2 + 1])) >= 0, 'zone'); assert.ok([0, 1, 2, 3, 4, 5].indexOf(k.bone[i]) >= 0, 'bone'); }
    }
    assert.deepEqual(Object.keys(outside).map((k) => k + ' ' + JSON.stringify(outside[k].slice(0, 2))), [], 'every kit point inside the union hit volume + 0.03 m at every archetype scale');
    assert.equal(modulesSeen.medium.size, 24, 'Medium holds all 24 modules');
    // V2.3 (E1-late, G9 / R5-3): backDisc (22) joined the Low tier, so it draws itself there: no kit draws the backPole (21)
    // as its stand-in on any tier (a mask holds 21 only for a kit that names it), and a kit with 22 draws 22 on every tier
    assert.equal(modulesSeen.low.size, 13, 'Low holds 13 modules');
    assert.ok(modulesSeen.low.has(22) && modulesSeen.low.has(21), 'Low holds backDisc (22) next to backPole (21)');
    const kitMasks = await evaluate(() => ({ kitLow: V23.parts.kitLow.slice(), rows: AGENT_ORDER.map((id) => { const kit = V23.core.resolve(id).bot.kit.slice(); return { id, kit, bits: ['low', 'medium', 'high', 'ultra'].map((t) => { const m = V23.bots._kitMask(id, t), b = []; for (let k = 0; k < 24; k++) if (Math.floor(m / Math.pow(2, k)) % 2 === 1) b.push(k); return b; }) }; }) }));
    assert.deepEqual(kitMasks.kitLow, [0, 1, 2, 9, 11, 12, 13, 15, 16, 19, 21, 22, 23], 'V23.parts.kitLow');
    const poleStandIn = [], discMissing = [];
    for (const r of kitMasks.rows) r.bits.forEach((b, i) => {
        const tier = ['low', 'medium', 'high', 'ultra'][i];
        if (b.includes(21) && !r.kit.includes(21)) poleStandIn.push(r.id + '/' + tier + ' [' + r.kit + '] -> [' + b + ']');
        if (r.kit.includes(22) && !b.includes(22)) discMissing.push(r.id + '/' + tier + ' [' + r.kit + '] -> [' + b + ']');
    });
    assert.deepEqual(poleStandIn, [], 'no kit draws the backPole as a stand-in on any tier');
    assert.deepEqual(discMissing, [], 'a kit with the backDisc draws it on every tier');
    console.log('# kits with the backDisc (22), Low masks:', kitMasks.rows.filter((r) => r.kit.includes(22)).map((r) => r.id + ' [' + r.bits[0] + ']').join(', ') || 'none');
    for (const id of agents) matrix(id, 'bot pool and kit inside the hit volume (all tiers)', true, reg.res[id].pool + ' [' + reg.res[id].kit.join(', ') + '] + orb');

    // ---- the staged builder: never in unpaused combat; steps in the menu -----------------------------------------------
    const staged = await evaluate(() => {
        const out = {};
        V23.core.onAgentChanged('jett');   // re-queues jett's world and show LODs if missing (they are built: nothing to do)
        // unpaused combat: menu closed, picker closed, alive, no killcam
        mainMenu.hide();
        out.combat = { open: mainMenu.open, picker: game.agentPickerOpen, paused: mainMenu.paused(), allowed: V23.core.stats.allowed };
        const q0 = V23.core.stats.queue.length, s0 = V23.core.stats.steps;
        let any = false;
        for (let i = 0; i < 200; i++) any = V23.core.stagedStep(3) || any;
        out.combatStepped = any || V23.core.stats.steps !== s0;
        out.queueKept = V23.core.stats.queue.length === q0;
        out.q0 = q0;
        return out;
    });
    assert.ok(!staged.combat.open && !staged.combat.picker && !staged.combat.paused && !staged.combat.allowed, 'live combat: no menu, no picker, not paused');
    assert.ok(!staged.combatStepped, 'the staged builder never steps in unpaused combat');
    assert.ok(staged.queueKept, 'and leaves its queue alone');
    // a look redefined after it was built (in combat): its old LODs go back to the pool, show and world are queued, nothing
    // builds there; the menu then builds them
    const staged2 = await evaluate(() => {
        const out = {};
        const old = { show: V23.core.build('miks', 'show'), world: V23.core.build('miks', 'world') };
        const oldInfo = old.show.userData.v23;
        const released0 = V23.parts.stats.released;
        V23.core.define('miks', JSON.parse(JSON.stringify(AGENT_LOOKS.miks)));
        out.queued = ['miks|show', 'miks|world'].map((k) => V23.core.stats.queue.indexOf(k) >= 0);
        out.released = V23.parts.stats.released - released0;
        out.oldGone = !old.show.userData.v23 && !old.world.userData.v23;
        out.combat = V23.core.stagedStep(3);
        mainMenu.show('pause');
        out.allowed = V23.core.stats.allowed;
        let n = 0;
        // V2.3 (engine prep integration): each step here stands for a frame, so the game's frame counter moves with it:
        // EP-B's staged builder holds its uploads to 256 KB over any three frames in a row, counted by frameIndex (only
        // V2.3's CORE reads it), and a loop that never moves it waits forever once the window is full
        for (let i = 0; i < 400 && (V23.core.stats.queue.length || V23.core.stats.job); i++) { frameIndex++; if (V23.core.stagedStep(3)) n++; }
        out.steps = n;
        out.left = V23.core.stats.queue.length;
        out.built = V23.core.stats.built.miks || [];
        // (the pool may hand the same Group back: a fresh build has a fresh figure record)
        out.fresh = V23.core.build('miks', 'show').userData.v23 !== oldInfo;
        return out;
    });
    assert.deepEqual(staged2.queued, [true, true], 'define() after a build queues both the show and the world LOD');
    assert.equal(staged2.released, 2, 'and gives both old LODs back to the pool');
    assert.ok(staged2.oldGone, 'the old roots are emptied');
    assert.ok(!staged2.combat, 'nothing builds in combat');
    assert.ok(staged2.allowed && staged2.steps >= 1 && staged2.left === 0, 'the menu runs the staged builder through its queue');
    assert.ok(staged2.built.includes('show') && staged2.built.includes('world') && staged2.fresh, 'miks has fresh show and world LODs');

    // the per-frame budget (design 2.5): a figure is built as units over several frames, and a frame starts a unit only
    // while its spend is under the budget (so it overruns by at most its last unit); a tight budget makes it visible.
    // The builder spends wall-clock time, so on a fast machine several units fit in 0.5 ms and a show LOD took only two
    // frames (CI): for this loop the builder reads the test's clock, which moves UNIT_MS per reading, so a unit costs at
    // least UNIT_MS and the frame counts depend on the units alone, not on the machine
    const staged3 = await evaluate(() => {
        for (const id of ['sage', 'omen']) V23.core.define(id, JSON.parse(JSON.stringify(AGENT_LOOKS[id])));
        const q0 = V23.core.stats.queue.slice();
        const log = [];
        const BUDGET = 0.5, UNIT_MS = 0.3;   // (one unit leaves 2 x UNIT_MS spent: over the budget, so one unit a frame)
        let clock = performance.now();
        performance.now = () => (clock += UNIT_MS);
        try {
            // V2.3 (engine prep integration): a frame per step, as above (the upload window is counted by frameIndex)
            for (let i = 0; i < 2000 && (V23.core.stats.queue.length || V23.core.stats.job); i++) { frameIndex++; V23.core.stagedStep(BUDGET); log.push(Object.assign({}, V23.core.stats.lastStep)); }
        } finally {
            delete performance.now;
        }
        const perKey = {};
        for (const l of log) perKey[l.key] = (perKey[l.key] || 0) + 1;
        return { q0, budget: BUDGET, steps: log.length, perKey, maxMs: Math.max(...log.map((l) => l.ms)), maxUnit: Math.max(...log.map((l) => l.maxUnitMs)),
            lateStarts: log.filter((l) => l.units > 1 && l.beforeLast >= l.budget).length, empty: log.filter((l) => l.units < 1).length,
            left: V23.core.stats.queue.length, job: V23.core.stats.job, built: ['sage', 'omen'].map((id) => (V23.core.stats.built[id] || []).slice().sort().join()) };
    });
    console.log('# staged builder at', staged3.budget, 'ms per frame:', staged3.steps, 'frames for', JSON.stringify(staged3.perKey), '| longest frame', staged3.maxMs.toFixed(2), 'ms, longest unit', staged3.maxUnit.toFixed(2), 'ms');
    assert.deepEqual(staged3.q0.slice().sort(), ['omen|show', 'omen|world', 'sage|show', 'sage|world'], 'redefining Sage and Omen queued both tiers of each');
    assert.equal(staged3.lateStarts, 0, 'no frame starts a unit once its budget is spent');
    assert.equal(staged3.empty, 0, 'every frame makes progress');
    assert.ok(staged3.perKey['sage|show'] >= 3 && staged3.perKey['omen|show'] >= 3, 'each show LOD is spread over several frames: ' + JSON.stringify(staged3.perKey));
    assert.ok(staged3.maxMs <= staged3.budget + staged3.maxUnit + 0.5, 'a frame spends at most its budget plus one unit');
    assert.ok(staged3.left === 0 && !staged3.job && staged3.built.every((b) => b === 'show,world'), 'Sage and Omen rebuilt');

    // V2.3 (E11b): the boot tail for every agent (stubs now, the role batches' full looks when they land), run by CORE as a
    // boot with that agent runs it (V23.core._tailFor: its LODs given back and queued as the tail, its hand key's pose set
    // counted as unsent), a staged step a frame: frame 1 holds the world LOD whole and the show LOD follows within the
    // window, so every tail frame, and every 3 frames in a row, sends at most 256 KB of the agent's show + world first
    // upload (the world LOD alone, measured and not capped, must fit 256 KB); the two LODs together are reported, and an
    // agent over 256 KB in all finishes in a later frame
    const tails = await evaluate(() => {
        const out = {};
        for (const id of AGENT_ORDER) {
            frameIndex += 3;   // (each tail starts on an empty window, as a boot does: the frames before sent nothing)
            const ok = V23.core._tailFor(id);
            let n = 0;
            for (; n < 30 && V23.core.stats.tailPending; n++) { frameIndex++; V23.core.stagedStep(); }
            const R = V23.core.stats.tail;
            out[id] = { ok, steps: n, pending: V23.core.stats.tailPending, rec: R ? JSON.parse(JSON.stringify(R)) : null, built: (V23.core.stats.built[id] || []).slice().sort().join() };
        }
        return out;
    });
    const KB256 = 256 * 1024, tailBad = [];
    for (const id of reg.order) {
        const t = tails[id], R = t.rec;
        if (!t.ok || t.pending || !R || !R.done) { tailBad.push(`${id}: the tail did not run to its end (${JSON.stringify(t)})`); continue; }
        if (R.forced) tailBad.push(`${id}: forced (${R.forced})`);
        if (t.built.indexOf('show') < 0 || t.built.indexOf('world') < 0) tailBad.push(`${id}: built ${t.built}`);
        if (!(R.world > 0) || R.frames[0][0] !== R.frame || R.frames[0][1] < R.world) tailBad.push(`${id}: the world LOD is not frame 1's (${JSON.stringify(R)})`);
        if (R.world + R.show !== R.bytes) tailBad.push(`${id}: world ${R.world} + show ${R.show} != ${R.bytes}`);
        for (const [f, b] of R.frames) if (b > KB256) tailBad.push(`${id}: frame ${f - R.frame + 1} sent ${b} B`);
        const by = new Map(R.frames);
        for (const [f] of R.frames) { const w = (by.get(f) || 0) + (by.get(f + 1) || 0) + (by.get(f + 2) || 0); if (w > KB256) tailBad.push(`${id}: frames ${f - R.frame + 1}-${f - R.frame + 3} sent ${w} B`); }
    }
    const tailLine = (id) => { const R = tails[id].rec; return `${id} ${R.bytes} B (world ${R.world}, show ${R.show}) in frame(s) ${R.frames.map(([f, b]) => (f - R.frame + 1) + ':' + b).join(' ')}`; };
    console.log('# boot tails (E11b):', reg.order.filter((id) => tails[id].rec).map(tailLine).join('; '));
    assert.deepEqual(tailBad, [], 'every agent\'s boot tail: the world LOD whole in frame 1, the show LOD within the window, at most 256 KB a frame and over any 3 frames');
    for (const id of reg.order) {
        const R = tails[id].rec;
        // the frames the tail took follow from its total: one frame when the two LODs fit 256 KB together
        assert.equal(R.frames.length === 1, R.bytes <= KB256, `${id}: ${R.bytes} B in ${R.frames.length} frame(s) (one when it fits 256 KB)`);
    }
    // V2.3 (E11, fix round; review 1): define() of the tail's agent while its tail is pending. Before the tail's first step
    // (core.init, then a define before frame 1) the tail keeps its keys and builds the new look itself, as before the split
    // (round 1 dropped them, and nothing queued them again); with the tail's show LOD under way (after its first step), that
    // job is let go of and its key goes back to the tail, which builds it with the new look (the world LOD it had registered
    // is given back and queued as an ordinary unit, as a define after the tail always did). Sage: a tail of two frames
    const redef = await evaluate(() => {
        const id = 'sage', look = JSON.stringify(AGENT_LOOKS[id]), out = {};
        const run = () => { let n = 0; for (; n < 30 && V23.core.stats.tailPending; n++) { frameIndex++; V23.core.stagedStep(); } return { steps: n, pending: V23.core.stats.tailPending, done: !!(V23.core.stats.tail && V23.core.stats.tail.done), built: (V23.core.stats.built[id] || []).slice().sort().join(), queued: V23.core.stats.queue.filter((k) => k.startsWith(id + '|')) }; };
        frameIndex += 3;
        out.a0 = V23.core._tailFor(id);
        V23.core.define(id, JSON.parse(look));
        out.aKept = V23.core.stats.tailPending;
        out.a = run();
        frameIndex += 3;
        out.b0 = V23.core._tailFor(id);
        frameIndex++; V23.core.stagedStep();
        out.bMid = { pending: V23.core.stats.tailPending, built: (V23.core.stats.built[id] || []).slice().sort().join() };
        V23.core.define(id, JSON.parse(look));
        out.bKept = V23.core.stats.tailPending;
        out.b = run();
        return out;
    });
    assert.deepEqual([redef.a0, redef.aKept, redef.a.pending, redef.a.done, redef.a.built], [true, true, false, true, 'show,world'], `a define before the tail's first step: the tail keeps its keys and builds both LODs (${JSON.stringify(redef)})`);
    assert.deepEqual([redef.b0, redef.bMid.pending, redef.bMid.built, redef.bKept, redef.b.pending, redef.b.done], [true, true, 'world', true, false, true], `a define with the tail's show LOD under way: the tail goes on and ends (${JSON.stringify(redef)})`);
    assert.ok(redef.b.built.split(',').includes('show') && (redef.b.built.split(',').includes('world') || redef.b.queued.includes('sage|world')), `the show LOD built by the tail with the new look, the world LOD queued again (${JSON.stringify(redef.b)})`);

    // ---- programs: upload-draw every LOD, then draw each with its own materials where the game draws it ----------------
    // show (the stage: the viewmodel's light set) in every hand pose; world and body (the killcam ghost, the prototypes:
    // the game scene). The body LOD of every agent is built with V23.parts.figure, drawn and given back to the pool.
    const prog = await evaluate(() => {
        const before = [renderer.info.programs.length, perfTelemetry.programWatermark, perfTelemetry.firstUseStalls];
        const tgt = new THREE.WebGLRenderTarget(64, 64);
        tgt.texture.encoding = THREE.sRGBEncoding;
        const prev = renderer.getRenderTarget();
        let uploads = 0, poseDraws = 0;
        const body = {};
        camera.updateMatrixWorld();
        const ahead = new THREE.Vector3(0, 0, -4).applyMatrix4(camera.matrixWorld);
        const inScene = (root) => { scene.add(root); root.position.copy(ahead); renderer.render(scene, camera); scene.remove(root); root.position.set(0, 0, 0); };
        const m0 = V23.parts.stats.poolMisses;
        for (const id of AGENT_ORDER) for (const tier of ['show', 'world', 'body']) {
            const root = tier === 'body' ? V23.parts.figure(V23.core.resolve(id), 'body') : V23.core.build(id, tier);
            if (V23.core.uploadDraw(root)) uploads++;
            renderer.setRenderTarget(tgt);
            if (tier === 'show') {
                // the stage: exactly the viewmodel's light set and environment, once per hand pose
                const H = root.userData.v23.hands;
                viewmodelScene.add(root);
                for (const pose of V23.motion.HAND_POSES) { H.R.geometry = H.set.geoms[pose]; H.L.geometry = H.set.geoms[pose]; renderer.render(viewmodelScene, viewmodelCamera); poseDraws++; }
                viewmodelScene.remove(root);
                V23.motion.sample(id, 'idle', 0, root);
            } else inScene(root);
            renderer.setRenderTarget(prev);
            if (tier === 'body') {
                const v = root.userData.v23;
                let meshes = 0;
                root.traverse((o) => { if (o.isMesh && o.geometry.groups.length) meshes++; });
                body[id] = { draws: v.stats.draws, meshes: meshes, vertices: v.stats.vertices, released: V23.parts._release(root) };
            }
        }
        tgt.dispose();
        return { before, uploads, poseDraws, body, misses: V23.parts.stats.poolMisses - m0, after: [renderer.info.programs.length, perfTelemetry.programWatermark, perfTelemetry.firstUseStalls] };
    });
    await frames(10);
    const [programs, watermark, stalls] = await programState(page);
    console.log('# programs before', prog.before.join('/'), 'after', prog.after.join('/'), 'uploads', prog.uploads, 'hand-pose draws', prog.poseDraws, '| V2.2', v22.join('/'), '| reference', ref.join('/'));
    console.log('# body LODs (draws/meshes/vertices): sage', JSON.stringify(prog.body.sage), 'omen', JSON.stringify(prog.body.omen));
    assert.equal(prog.uploads, 3 * reg.order.length, 'every LOD of every agent (show, world, body) was upload-drawn');
    for (const id of reg.order) {
        const b = prog.body[id];
        assert.ok(b.draws <= 36 && b.meshes <= 36, `${id} body LOD ${b.draws} draws, ${b.meshes} meshes <= 36`);
        assert.ok(b.released, `${id} body LOD released`);
    }
    assert.equal(prog.misses, 0, 'the body LODs came from the pool and went back');
    assert.equal(prog.after[0], prog.before[0], 'drawing every LOD in every hand pose made no program');
    assert.equal(programs, watermark, 'programs == watermark');
    assert.equal(watermark, ref[1], 'the watermark is the reference\'s (V2.2\'s before V2.4)');
    assert.equal(programs, ref[0], 'and so is the program count after every LOD was drawn');
    assert.equal(stalls, 0, 'no first-use stalls');
    // V2.3 (E11e, C37 item 6): the matrix column's own name (its cell still also requires the reference watermark, as asserted above)
    for (const id of agents) matrix(id, 'programs == watermark, 0 stalls', programs === watermark && watermark === ref[1] && stalls === 0, `${programs}/${watermark} (reference ${ref[1]}, V2.2 ${v22[1]}), stalls ${stalls}`);

    // ---- silhouettes (64 x 64 masks, front and 3/4) and idle vectors between full entries; info for the rest -----------
    const sil = await evaluate((ids) => {
        const S = 64, tgt = new THREE.WebGLRenderTarget(S, S), px = new Uint8Array(S * S * 4), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
        const prev = renderer.getRenderTarget(), masks = {};
        const hidden = viewmodelScene.children.filter((c) => !c.isLight && c.visible);
        for (const c of hidden) c.visible = false;
        for (const id of ids) {
            const root = V23.core.build(id, 'show');
            V23.motion.sample(id, 'stance', 0, root);
            const holder = new THREE.Group();
            holder.add(root);
            viewmodelScene.add(holder);
            masks[id] = [];
            for (const yaw of [0, -Math.PI / 4]) {
                holder.rotation.y = yaw;
                cam.position.set(0, 1.1, -7.2); cam.lookAt(0, 1.1, 0);
                renderer.setRenderTarget(tgt);
                renderer.setClearColor(0x000000, 0);
                renderer.clear(true, true, true);
                renderer.render(viewmodelScene, cam);
                renderer.readRenderTargetPixels(tgt, 0, 0, S, S, px);
                const m = [];
                for (let i = 0; i < S * S; i++) m.push(px[i * 4 + 3] > 0 ? 1 : 0);
                masks[id].push(m);
            }
            holder.remove(root);
            viewmodelScene.remove(holder);
        }
        renderer.setRenderTarget(prev);
        for (const c of hidden) c.visible = true;
        tgt.dispose();
        // idle feature vectors: 6 s of the 13 bones' angles at 10 Hz: the mean and spread of each channel and its mean speed
        const feats = {};
        for (const id of ids) {
            const rows = [];
            let pose = null;
            for (let k = 0; k < 60; k++) { pose = V23.motion.sample(id, 'idle', k / 10, pose); rows.push(Array.from(pose.bones).concat(Array.from(pose.root))); }
            const f = [];
            for (let c = 0; c < rows[0].length; c++) {
                const col = rows.map((r) => r[c]);
                const mean = col.reduce((a, b) => a + b, 0) / col.length;
                const sd = Math.sqrt(col.reduce((a, b) => a + (b - mean) * (b - mean), 0) / col.length);
                let sp = 0;
                for (let k = 1; k < col.length; k++) sp += Math.abs(col[k] - col[k - 1]);
                f.push(mean, sd * 4, sp / col.length * 10);
            }
            feats[id] = f;
        }
        return { masks, feats, roles: ids.map((id) => [id, AGENT_DEFS[id].role, V23.core.resolve(id).stub]) };
    }, reg.order);
    const iou = (a, b) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { if (a[k] || b[k]) u++; if (a[k] && b[k]) i++; } return u ? i / u : 1; };
    const dist = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) * (v - b[i]), 0));
    const roleOf = Object.fromEntries(sil.roles.map(([id, r, stub]) => [id, { r, stub }]));
    const IDLE_MIN = 0.15;
    for (const id of agents) {
        // the most similar same-role agent (info for stubs: they are their role's default by construction)
        let worst = 0, worstId = null;
        for (const o of reg.order) {
            if (o === id || roleOf[o].r !== roleOf[id].r) continue;
            const v = Math.max(iou(sil.masks[id][0], sil.masks[o][0]), iou(sil.masks[id][1], sil.masks[o][1]));
            if (!roleOf[o].stub && v > worst) { worst = v; worstId = o; }
        }
        matrix(id, 'distinct silhouette (mask IoU <= 0.9 vs same role)', roleOf[id].stub ? false : worst <= 0.9, roleOf[id].stub ? 'stub' : (worstId ? `max IoU ${worst.toFixed(3)} vs ${worstId}` : 'no other full entry in ' + roleOf[id].r));
        let near = 1e9, nearId = null;
        for (const o of reg.order) { if (o === id || roleOf[o].stub) continue; const d = dist(sil.feats[id], sil.feats[o]); if (d < near) { near = d; nearId = o; } }
        matrix(id, 'distinct idle (feature-vector distance)', roleOf[id].stub ? false : near >= IDLE_MIN, roleOf[id].stub ? 'stub' : `nearest ${nearId} at ${near.toFixed(3)}`);
    }
    // between full entries: same role IoU <= 0.9, and every pair's idles at least IDLE_MIN apart
    const fullIds = reg.order.filter((id) => !roleOf[id].stub);
    for (let i = 0; i < fullIds.length; i++) for (let j = i + 1; j < fullIds.length; j++) {
        const a = fullIds[i], b = fullIds[j];
        const v = [0, 1].map((k) => iou(sil.masks[a][k], sil.masks[b][k]));
        console.log(`# silhouette IoU ${a}/${b}: front ${v[0].toFixed(3)}, 3/4 ${v[1].toFixed(3)}; idle distance ${dist(sil.feats[a], sil.feats[b]).toFixed(3)}`);
        if (roleOf[a].r === roleOf[b].r) assert.ok(Math.max(...v) <= 0.9, `${a}/${b} silhouettes IoU <= 0.9`);
        assert.ok(dist(sil.feats[a], sil.feats[b]) >= IDLE_MIN, `${a}/${b} idles differ`);
    }

    // ---- V2.3 (EP-A): PARTS for the role batches: the tabard (C21), tanksPair p.lie (G15 / C27), agentParts.define (C2), the cx
    // helpers (C48) and a composite custom module's calls (C12). The modules defined here live in this page only, and no look
    // uses them (every check that reads the roster ran above)
    const parts = await evaluate(() => {
        const out = {};
        // C21: the tabard's skirt panels (on the pelvis, 2.6 cm thick): the preset, panels 8 and panels 6 each keep two in front
        // (at z < 0) and two behind, left-right symmetric; the world tier keeps them too
        const skirt = (p, tier) => V23.parts.module('tabard', p, tier || 'show').filter((s) => s.bone === 0 && s.size && Math.abs(s.size[2] - 0.026) < 1e-9);
        out.tabard = [null, { panels: 8 }, { panels: 6 }].map((p) => { const S = skirt(p); return { n: S.length, front: S.filter((s) => s.at[2] < 0).length, back: S.filter((s) => s.at[2] > 0).length, symmetric: Math.abs(S.reduce((a, s) => a + s.at[0], 0)) < 1e-6 }; });
        out.tabardWorld = skirt(null, 'world').length;
        // G15 / C27: tanksPair's default is the upright pair exactly; p.lie lays the pair across the lower back
        const strip = (l) => l.map((s) => ({ prim: s.prim, size: s.size, at: s.at.map((v) => +v.toFixed(6)), rot: s.rot, bone: s.bone }));
        out.tanksUp = strip(V23.parts.module('tanksPair', null, 'show'));
        const lie = V23.parts.module('tanksPair', { lie: true }, 'show');
        out.tanksLie = { cyl: lie.filter((s) => s.prim === 'cyl').map((s) => s.rot), sph: lie.filter((s) => s.prim === 'sph').length, bones: [...new Set(lie.map((s) => s.bone))],
            x: Math.max(...lie.map((s) => Math.abs(s.at[0]) + (s.prim === 'sph' ? s.size[0] : s.size[2] / 2))),
            y: [Math.min(...lie.map((s) => s.at[1] - s.size[0])), Math.max(...lie.map((s) => s.at[1] + s.size[0]))], n: lie.length };
        // C2: agentParts.define, the load-time entry point: letters-only free names, false otherwise; the run-time
        // V23.parts.define is the same closure
        const box = function (cx, p, slot) { cx.add({ prim: 'box', size: [0.04, 0.04, 0.04], at: [0, 1.0, -0.2], bone: 0, slot: slot }); };
        out.agentParts = { frozen: Object.isFrozen(agentParts), keys: Object.keys(agentParts), first: agentParts.define('cxProbeBox', box), again: agentParts.define('cxProbeBox', box),
            runtimeAgain: V23.parts.define('cxProbeBox', box), builtIn: agentParts.define('band', box), dotted: agentParts.define('cxProbe.v', box), digits: agentParts.define('cxProbe2', box),
            notFn: agentParts.define('cxProbeNot', 5), stored: V23.parts.library.custom.cxProbeBox === box, runtimeNew: V23.parts.define('cxProbeRun', box), agentAfter: agentParts.define('cxProbeRun', box) };
        // C48 (a): cx.add applies the world rules on the world and body tiers (and keeps a tiny part on show only), (e) the
        // context's own keys are the 11 they were
        let keys = null;
        V23.parts.define('cxProbeAdd', function (cx) {
            keys = Object.keys(cx).sort().join(',');
            cx.add({ prim: 'box', size: [0.008, 0.008, 0.008], at: [0, 1.4, -0.15], bone: 1, slot: 'trim', tiny: true });
            cx.add({ prim: 'rbox', size: [0.1, 0.1, 0.1], r: 0.02, seg: 2, at: [0, 1.3, -0.15], bone: 1, slot: 'trim' });
            cx.add({ prim: 'rbox', size: [0.2, 0.2, 0.2], r: 0.05, seg: 2, at: [0, 1.3, -0.15], bone: 1, slot: 'trim' });
            cx.add({ prim: 'cyl', size: [0.05, 0.05, 0.1], seg: 12, at: [0, 1.2, -0.15], bone: 1, slot: 'trim' });
            cx.add({ prim: 'sph', size: [0.05, 0.05, 0.05], seg: [10, 7], at: [0, 1.1, -0.15], bone: 1, slot: 'trim' });
            cx.add({ prim: 'torus', size: [0.05, 0.01], seg: [5, 14], at: [0, 1.0, -0.15], bone: 1, slot: 'trim' });
        });
        const sum = (list) => list.map((s) => s.prim + (s.seg !== undefined ? ':' + JSON.stringify(s.seg) : '') + (s.tiny ? ':tiny' : '') + (s.node ? '@' + s.node : '') + (s.bone !== undefined ? '#' + s.bone : ''));
        out.addShow = sum(V23.parts.module('cxProbeAdd', null, 'show'));
        out.addWorld = sum(V23.parts.module('cxProbeAdd', null, 'world'));
        out.addBody = sum(V23.parts.module('cxProbeAdd', null, 'body'));
        out.cxKeys = keys;
        // (b) a custom prop made of cx.propNode() and cx.module('crystalLattice') is Sage's own figure on every tier, its prop
        // node at the cradle point
        const pn = {};
        V23.parts.define('cxProbeProp', function (cx, p, slot) { pn[cx.tier] = cx.propNode(); cx.module('crystalLattice', p, slot); });
        const sage = V23.core.resolve('sage'), sageP = Object.assign({}, sage, { prop: Object.assign({}, sage.prop, { m: 'cxProbeProp' }) });
        const fig = (look, tier) => { const f = V23.parts.figure(look, tier), i = f.userData.v23, r = [i.hash, i.stats.vertices, i.stats.draws, i.nodeList.join('/')].join(','); V23.parts._release(f); return r; };
        out.sageOwn = ['show', 'world', 'body'].map((t) => fig(sage, t));
        out.sageCustomProp = ['show', 'world', 'body'].map((t) => fig(sageP, t));
        out.propNodeShow = pn.show; out.propNodeWorld = pn.world;
        out.sageOwnPropNode = V23.parts._prims(sage, 'show').nodes.find((n) => n.name === 'prop');
        // (c) a built-in through cx.module keeps the look's sizes and nodes (Omen's first outfit module, wrapped: his own
        // figure); the look-free V23.parts.module copy drops them (a different figure)
        const omen = V23.core.resolve('omen'), o0 = omen.outfit[0];
        V23.parts.define('cxProbeWrapIn', function (cx, p, slot, at, side) { cx.module(o0.m, p, slot, at, side); });
        V23.parts.define('cxProbeWrapOut', function (cx, p, slot) { for (const s of V23.parts.module(o0.m, Object.assign({ slot: slot }, p || {}), cx.tier)) cx.out.push(s); });
        const swap = (m) => Object.assign({}, omen, { outfit: [Object.assign({}, o0, { m: m })].concat(omen.outfit.slice(1)) });
        out.omen = { own: fig(omen, 'show'), wrapIn: fig(swap('cxProbeWrapIn'), 'show'), wrapOut: fig(swap('cxProbeWrapOut'), 'show') };
        // (d) cx.module refuses a custom name and the base body (no recursion; the two-custom-module limit holds)
        V23.parts.define('cxProbeSelf', function (cx) { cx.module('cxProbeAdd'); });
        V23.parts.define('cxProbeBody', function (cx) { cx.module('body'); });
        for (const n of ['cxProbeSelf', 'cxProbeBody']) { try { V23.parts.module(n, null, 'show'); out[n] = false; } catch (e) { out[n] = e.message; } }
        // C12: a composite custom module is called once per field that names it, with that field's at, side, slot and p
        const calls = [];
        V23.parts.define('cxProbeKit', function (cx, p, slot, at, side) {
            calls.push([cx.tier, at, side, slot, p ? JSON.stringify(p) : null]);
            const A = at && cx.A[at];
            if (A) cx.add({ prim: 'box', size: [0.03, 0.03, 0.03], at: [A[1], A[2], A[3]], bone: A[0], slot: slot });
        });
        const kit = JSON.parse(JSON.stringify(omen));
        kit.back = { m: 'cxProbeKit', slot: 'dark', p: { piece: 'pack' } };
        kit.equipment = kit.equipment.concat([{ m: 'cxProbeKit', at: 'chestL', slot: 'trim' }, { m: 'cxProbeKit', at: 'kneeR', slot: 'glow' }, { m: 'cxProbeKit', at: 'belt', slot: 'trim', p: { piece: 'buckle' } }]);
        const X = V23.parts._prims(kit, 'show');
        out.kitCalls = calls.slice();
        out.kitNodeCount = X.nodeCount;
        return out;
    });
    assert.deepEqual(parts.tabard, [{ n: 4, front: 2, back: 2, symmetric: true }, { n: 4, front: 2, back: 2, symmetric: true }, { n: 4, front: 2, back: 2, symmetric: true }],
        'C21: the tabard preset, panels 8 and panels 6 each draw two front and two back skirt panels, symmetric (the preset drew none)');
    assert.equal(parts.tabardWorld, 4, 'C21: and the world tier keeps the four panels');
    assert.deepEqual(parts.tanksUp, [
        { prim: 'cyl', size: [0.055, 0.055, 0.36], at: [-0.09, 1.3, 0.235], rot: null, bone: 1 }, { prim: 'sph', size: [0.055, 0.055, 0.055], at: [-0.09, 1.48, 0.235], rot: null, bone: 1 },
        { prim: 'cyl', size: [0.055, 0.055, 0.36], at: [0.09, 1.3, 0.235], rot: null, bone: 1 }, { prim: 'sph', size: [0.055, 0.055, 0.055], at: [0.09, 1.48, 0.235], rot: null, bone: 1 }
    ], 'G15: tanksPair without p.lie is the upright pair, exactly as before');
    assert.deepEqual([parts.tanksLie.n, parts.tanksLie.cyl, parts.tanksLie.sph, parts.tanksLie.bones], [6, [[0, 0, Math.PI / 2], [0, 0, Math.PI / 2]], 4, [1]], 'G15: p.lie: two lying cylinders capped by four spheres, on the spine');
    assert.ok(parts.tanksLie.x <= 0.21 && parts.tanksLie.y[0] >= 1.02 && parts.tanksLie.y[1] <= 1.26, 'G15: the lying pair sits low and inside the lean waist: ' + JSON.stringify(parts.tanksLie));
    const AP = parts.agentParts;
    assert.deepEqual([AP.frozen, AP.keys, AP.first, AP.again, AP.runtimeAgain, AP.builtIn, AP.dotted, AP.digits, AP.notFn, AP.stored, AP.runtimeNew, AP.agentAfter],
        [true, ['define'], true, false, false, false, false, false, false, true, true, false], 'C2: agentParts.define takes letters-only free names (false otherwise), through the same closure as V23.parts.define');
    assert.deepEqual(parts.addShow, ['box:tiny#1', 'rbox:2#1', 'rbox:2#1', 'cyl:12#1', 'sph:[10,7]#1', 'torus:[5,14]#1'], 'C48: cx.add on show keeps every part as given');
    assert.deepEqual(parts.addWorld, ['box:1#1', 'rbox:1#1', 'cyl:7#1', 'sph:[6,4]#1', 'torus:[4,8]#1'], 'C48: cx.add on world applies the world rules (tiny dropped, sharp rbox to box, fewer segments)');
    assert.deepEqual(parts.addBody, parts.addWorld, 'C48: and on body the same');
    assert.equal(parts.cxKeys, 'A,D,flags,fp,kit,look,nodes,out,show,tier,world', 'C48: the context keeps its 11 own keys (the helpers sit on its prototype)');
    assert.deepEqual(parts.sageCustomProp, parts.sageOwn, 'C48: a custom prop from cx.propNode + cx.module(\'crystalLattice\') is Sage\'s own figure on show, world and body');
    assert.deepEqual([parts.propNodeShow.node, parts.propNodeShow.hold, parts.propNodeShow.parent, parts.propNodeShow.at, parts.propNodeShow.o], ['prop', 'float', parts.sageOwnPropNode.parent, parts.sageOwnPropNode.pivot, { node: 'prop' }],
        'C48: cx.propNode gives the prop node at the cradle point');
    assert.deepEqual([parts.propNodeWorld.node, parts.propNodeWorld.bone, parts.propNodeWorld.o, parts.propNodeWorld.at], [null, parts.sageOwnPropNode.parent, null, parts.sageOwnPropNode.pivot], 'C48: off the show tier: no node, the parent bone');
    assert.equal(parts.omen.wrapIn, parts.omen.own, 'C48: cx.module runs a built-in at the look\'s own sizes, with its nodes');
    assert.notEqual(parts.omen.wrapOut, parts.omen.own, 'C48: (the look-free V23.parts.module copy does not)');
    assert.match(String(parts.cxProbeSelf), /cx\.module runs a built-in module, not cxProbeAdd/, 'C48: cx.module refuses a custom module');
    assert.match(String(parts.cxProbeBody), /cx\.module runs a built-in module, not body/, 'C48: and the base body');
    assert.deepEqual(parts.kitCalls, [['show', 'back', null, 'dark', '{"piece":"pack"}'], ['show', 'chestL', 'L', 'trim', null], ['show', 'kneeR', 'R', 'glow', null], ['show', 'belt', null, 'trim', '{"piece":"buckle"}']],
        'C12: a composite module is called once per field, with its at, side, slot and p');
    assert.equal(parts.kitNodeCount, null, 'C1: a look that names a custom module has no node count from its entry');

    // ---- V2.3 (EP-A, C1): the last check in the file (it registers two more modules that nothing later sees), through the
    // seams loop's own nodeProblems: a look whose prop is a custom module expands to the prop node and the two hands, has a
    // null node count and reports nothing; Sage's own count matches; a forced mismatch on a non-custom look is reported;
    // and a custom prop that pushes a second 'prop' node next to cx.propNode's (bypassing _node's dedupe) is reported as
    // duplicate node names. V2.3 (EP-A, review 1): so the node-count predicate and the unique-name guard the loop runs are
    // exercised on a custom look and on a duplicate name, not a copy of them
    const c1 = await evaluate((NP) => {
        const nodeProblems = new Function('return ' + NP)();
        const ok = [V23.parts.define('zzRosterProbe', function (cx, p, slot) { const P = cx.propNode(); cx.add(Object.assign({ prim: 'box', size: [0.05, 0.05, 0.05], at: P.at, bone: P.bone, slot: slot || 'glow' }, P.o)); }),
            V23.parts.define('zzRosterDupe', function (cx, p, slot) {
                const P = cx.propNode();
                cx.add(Object.assign({ prim: 'box', size: [0.05, 0.05, 0.05], at: P.at, bone: P.bone, slot: slot || 'glow' }, P.o));
                if (P.node) cx.nodes.push({ name: P.node, parent: P.parent, pivot: P.at.slice() });
            })];
        const sage = V23.core.resolve('sage');
        const withProp = (m) => { const L = JSON.parse(JSON.stringify(sage)); L.prop.m = m; return V23.parts._prims(L, 'show'); };
        const X = withProp('zzRosterProbe'), D = withProp('zzRosterDupe'), Y = V23.parts._prims(sage, 'show');
        return { ok, nodeCount: X.nodeCount, nodes: X.nodes.map((n) => n.name), problems: nodeProblems(X), sage: [Y.nodeCount, Y.nodes.length, nodeProblems(Y)],
            forced: nodeProblems(Object.assign({}, Y, { nodeCount: Y.nodeCount + 1 })), dupe: [D.nodeCount, D.nodes.map((n) => n.name), nodeProblems(D)] };
    }, NODE_PROBLEMS);
    assert.deepEqual(c1.ok, [true, true], 'C1: the probe modules registered');
    assert.deepEqual([c1.nodeCount, c1.nodes, c1.problems], [null, ['prop', 'handR', 'handL'], []], 'C1: a custom prop: null node count, the prop node and the hands, nothing reported');
    assert.deepEqual([c1.sage, c1.forced], [[9, 9, []], ['node count from the entry 10 != 9']], 'C1: Sage\'s own count matches, and a forced mismatch is still reported');
    assert.deepEqual(c1.dupe, [null, ['prop', 'prop', 'handR', 'handL'], ['duplicate node names prop,prop,handR,handL']], 'C1: a node named twice is reported');
    assert.deepEqual(errors, []);
});
