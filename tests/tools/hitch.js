'use strict';
// V2.3 hitch probes (DESIGN.md 18 "Hitch probes", with 15's budgets and 2.5's staging and warm-up). A command-line
// tool, NOT a test: CI (.github/workflows/tests.yml) runs `npm test`, i.e. `node --test` in tests/ with Node's default
// patterns (**/*.test.js, **/*-test.js, **/*_test.js, **/test-*.js, **/test.js, **/test/**/*.js), none of which match
// tests/tools/hitch.js.
//
// Run from the repository root (it uses tests/harness.js and the tests' node_modules):
//   NODE_PATH=tests/node_modules node tests/tools/hitch.js --out /tmp/hitch.json
//   NODE_PATH=tests/node_modules node tests/tools/hitch.js --res --out /tmp/hitch-960.json
//   NODE_PATH=tests/node_modules node tests/tools/hitch.js --build 'archive/versions/(V2.2) valorant-fps.html' --out /tmp/hitch-v22.json
//   ... --only casts,chunk --agents sage --slots c,x       a subset (see --help)
//   ... --repeat 3                                          every session three times (a hitch that reproduces)
//
// Each probe event is measured on the game's real requestAnimationFrame loop with perfTelemetry: the frame interval
// that followed each animate callback and that callback's animate CPU time (perfTelemetry.record pairs them one frame
// later). The event's action runs inside animate (right after gamepadController.poll, where a controller's own input
// runs), so its own cost is in both figures. An event's frames are its trigger frame and the frames its first-use work
// lands in (a cast's whole first-person gesture, the release key; a killcam's pending window and the clip's first
// frames; the first stage draw of the picker or an MVP pose; a preview's release and peak), each followed by --tail
// frames; every one of them is held to max(2 x median, median + 12 ms) of the 60 recorded frames before the trigger, on
// the interval and on the animate CPU time, with perfTelemetry's first-use stalls 0 and programs == the warm-up
// watermark. Every event is reported with its numbers, the machine's load average and pass or fail; the exit code is
// non-zero on any failure. Setup as bench.js: V2.3 at Medium (adaptive quality off), 480x270 at dpr 1 (--res
// 960x540), Ascent, Wave, Bot Ability AI on, the saved settings written before load (contentTierMode 'medium',
// skipMenu true), damage to you clamped (except the forced death).
// V2.3 (review round 1): an event that fires as its own task (a keydown's place: the casts, the picker's open) has that
// task's time added to frame -1's animate CPU, the frame period it runs in, so a first-use stall in the task fails it;
// highlight round 1 runs straight after the open (chained to it, no settle), while the staged builder still holds
// unbuilt agents, and rounds 2 on run settled (cached swaps); the killcam runs after an agent change and, in a session
// of its own, with the boot agent; the staged builder's per-frame time is held to design 2.5's budget plus one unit and
// design 15's upload bound to the event's worst 3 frames in a row (its own uploads and the staged builder's), both as
// warnings. V2.3 (E11a): the bound is read over those 3 frames, not over the event's total (the staged builder's rule is
// 256 KB a frame and over any 3 consecutive frames; an event longer than 3 frames is not capped whole).
// V2.3 (review round 2): --trace marks a task event's own task (console.timeStamp around its fire), so the main-thread
// verdict adds the task's thread time to frame -1 as judge adds callMs, and the task's profile covers the task alone; a
// task's own gl.bufferData is reported on frame -1 (the counters, sampled before the task ran, put it on frame +0); the
// picker's open heads highlight round 1's chain whether or not it is probed (reported as round 1's context, not counted,
// when it is not); the showroom plan and the session viewport are pure functions the unit test pins.
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..', '..');
const harness = require(path.join(REPO, 'tests', 'harness.js'));

const ALL_PROBES = ['casts', 'chunk', 'variant', 'killcam', 'mvp', 'open', 'highlights', 'previews', 'interrupted'];
// probes a build without the V2.3 namespace (V2.2, the baseline) has no events for
const V23_ONLY = ['variant', 'mvp', 'highlights', 'previews', 'interrupted'];
const SLOTS = ['c', 'q', 'e', 'x'];

const HELP = `V2.3 hitch probes (tests/tools/hitch.js; DESIGN.md 18)

  --build <file>     the build to probe (default 'archive/versions/(V2.3) valorant-fps.html'); a path from the cwd or the repository
                     root. A build without the V2.3 namespace (V2.2) runs only the cast, chunk, killcam and showroom-open
                     probes (the baseline): it has none of the other events
  --only <list>      probes to run (default all): ${ALL_PROBES.join(', ')}
  --agents <list>    the agents whose casts are probed (default sage,omen)
  --slots <list>     their slots (default c,q,e,x; x is the ultimate, its points granted)
  --casts fresh|shared  fresh (default): a new boot for every cast, so each is that boot's first cast; shared: one boot
                     per agent, its slots in order (each its slot's first use)
  --cast-input key|pad  key (default): each cast is its own task between two frames, as a keydown is (its clip's
                     start is moved back to the next frame's rAF timestamp when that predates it: startShiftMs, see
                     PAGE_LIB's pre hook); pad: inside animate right after gamepadController.poll, where a controller's
                     cast runs, unadjusted (castFX.apply, on the frame's rAF timestamp, then clears the gesture in that
                     same frame: the event reports it)
  --agent <id>       the agent of the world session's killcam and of the MVP session (default sage), chosen through the
                     in-game picker (open, highlight, Lock In) after boot, as a player does; the showroom session keeps
                     the boot agent. The killcam also runs in a session of its own with the boot agent (no agent
                     change, its world LOD built at boot), so the killcam's own first use reads apart from the
                     on-demand world-LOD build an agent change leaves for the death
  --direct-agent     choose agents with agentSystem.selectAgent instead of the picker
  --preview-agents <list|all>  the agents whose 4 previews are probed (default all 29, AGENT_ORDER)
  --interrupts <n>   interrupted previews (default 30); --rounds <n> highlight rounds (default 3): round 1 runs
                     straight after the picker's open (chained to it: no settle), while the staged builder still has
                     agents queued (design 2.5: a highlighted agent that is not built yet is built in its frame; the
                     round fails when none was left unbuilt), rounds 2 on after a settle (cached swaps); the open heads
                     that chain even without --only open (then reported as round 1's context, not counted)
  --tail <n>         frames after each trigger and onset that still count as the event's (default 2)
  --baseline <n>     recorded frames before a trigger whose median sets the rule (default 60, at least 10)
  --res              960x540 instead of 480x270 (dpr 1); --viewport WxH for any other size. The MVP session needs a
                     view over 520x300 (smaller hides the round card's pose cell): it boots at 640x360 when the view is
                     smaller, and says so
  --repeat <n>       run every session n times (default 1); the summary gives, per event, the runs that failed and a
                     verdict: 'confirmed' only when it failed in every one of at least 3 runs with no other jobs on the
                     machine and no --trace; 'near the rule, not shown' when every failing run was within 15% of its
                     rule on the frame figures alone; otherwise 'reproducible, not confirmed', 'intermittent' or
                     'failed once, not confirmed'
  --keep-going       a session that fails is recorded and the next one starts (default: stop, after writing the report)
  --out <file>       JSON report, rewritten after every session; refused when the path exists and is not a regular file
  --run-dir <dir>    where the copy of the build goes (default <out>.builds/, or a new folder in the OS temp dir);
                     every session loads the copy, so edits to the source meanwhile change nothing
  --allow-load       run even while other browsers or test jobs are running (those sessions are flagged)
  --wait-idle <s>    without --allow-load: how long to wait before each session for them to finish (default 600); a
                     session that still finds them is refused
  --trace            attribute each event frame's animate time with a Chrome trace taken over the event (CDP
                     Tracing, devtools.timeline + v8): per frame the callback's wall time, its main-thread CPU time
                     (tdur) and the garbage collection inside it, so a slow frame reads as work, GC or time the OS
                     took the renderer off the CPU; and, from V8's sampled CPU profile in the same trace, the
                     functions (with their line in the build) the deciding frames' time went to: the worst frame on
                     each figure, every frame over the rule and a task event's own task (marked in the trace around its
                     fire: the message handler's span). Each traced event also gets a main-thread verdict: every event
                     frame's tdur held to the same rule, from the median of the traced baseline frames, a task event's
                     frame -1 with its task's tdur added (informative; pass and fail stay perfTelemetry's). tdur is less
                     sensitive to load than wall time, not free of it: thread CPU time also grows under contention
                     (cache and memory bandwidth shared with other jobs) and with the sampling profiler on, so a
                     margin of a few ms over the rule does not separate the page's work from the machine. Tracing
                     costs time of its own: use it to explain a failure; confirm one with --repeat 3, untraced, on a
                     quiet machine
  --min-health <n>   damage to you is clamped to keep this much health (default 25), except the forced death
  --seed <n>         Math.random seed for the boot (default 20221; 0 leaves Math.random alone)

  Frame figures: iv = the frame interval that followed the event frame (rAF timestamps: on SwiftShader these are
  whole vsync periods and carry the GPU process's raster time), cpu = that frame's animate() CPU time (perfTelemetry:
  main thread only). base = medians of the --baseline recorded frames before the trigger (for highlight round 1, the
  frames before the picker opened); rule = max(2 x base, base + 12 ms), separately for iv and cpu. A task event (a
  cast fired as a keydown is, the picker's open) runs its trigger as its own task between frame -1 and frame +0: that
  task's time (callMs) is added to frame -1's cpu, the frame period it ran in, and judged with it; its gl.bufferData is
  reported on frame -1 too. An event passes when every one of its frames is within both rules, its trigger frame (and
  frame -1 of a task event) has a perfTelemetry record, no first-use stall was counted and no program was compiled.
  Warnings (reported, not judged): design 15's upload bounds on the event's frames, its own uploads and the staged
  builder's together: the worst 3 frames in a row (256 KB, 512 KB with an on-demand build: the staged builder's rule
  is 256 KB a frame and over any 3 consecutive frames, so an event longer than 3 frames is not capped as a whole) and
  any single frame (over 256 KB, 512 KB in a frame that made an on-demand build); and the staged builder's time in any
  frame over design 2.5's budget (min(3 ms, 0.15 x median frame)) plus one unit, taken as the budget again: 2 x budget.
`;

const STALL_MS = 180000;   // a wait fails only when no frame at all is rendered for this long

// ---- options ------------------------------------------------------------------------------------------------
function parseArgs(argv) {
    const o = {
        build: 'archive/versions/(V2.3) valorant-fps.html', only: ALL_PROBES.slice(), agents: ['sage', 'omen'], slots: SLOTS.slice(), casts: 'fresh', castInput: 'key', agent: 'sage',
        directAgent: false, previewAgents: 'all', interrupts: 30, rounds: 3, tail: 2, baseline: 60, viewport: { width: 480, height: 270 },
        repeat: 1, keepGoing: false, out: null, runDir: null, allowLoad: false, waitIdle: 600, minHealth: 25, seed: 20221, trace: false
    };
    const list = (v) => String(v).split(',').map((s) => s.trim()).filter(Boolean);
    // V2.3: numbers are checked, never parsed leniently (a NaN would silently run no interrupts, or fail every event
    // with an empty baseline)
    const int = (k, v, min) => {
        if (!/^[+-]?\d+$/.test(String(v).trim())) throw new Error(`${k} needs an integer, not '${v}'`);
        const n = parseInt(v, 10);
        if (n < min) throw new Error(`${k} needs an integer of at least ${min}, not ${n}`);
        return n;
    };
    const num = (k, v, min) => {
        const n = Number(v);
        if (String(v).trim() === '' || !Number.isFinite(n) || n < min) throw new Error(`${k} needs a number of at least ${min}, not '${v}'`);
        return n;
    };
    for (let i = 0; i < argv.length; i++) {
        const k = argv[i];
        const val = () => { if (i + 1 >= argv.length) throw new Error(k + ' needs a value'); return argv[++i]; };
        switch (k) {
            case '--build': o.build = val(); break;
            case '--only': o.only = list(val()); for (const p of o.only) if (ALL_PROBES.indexOf(p) < 0) throw new Error('--only: unknown probe ' + p + ' (' + ALL_PROBES.join(', ') + ')'); break;
            case '--agents': o.agents = list(val()); break;
            case '--slots': o.slots = list(val()); for (const s of o.slots) if (SLOTS.indexOf(s) < 0) throw new Error('--slots: c, q, e or x'); break;
            case '--casts': o.casts = val(); if (o.casts !== 'fresh' && o.casts !== 'shared') throw new Error('--casts fresh|shared'); break;
            case '--cast-input': o.castInput = val(); if (o.castInput !== 'key' && o.castInput !== 'pad') throw new Error('--cast-input key|pad'); break;
            case '--agent': o.agent = val(); break;
            case '--direct-agent': o.directAgent = true; break;
            case '--preview-agents': { const v = val(); o.previewAgents = v === 'all' ? 'all' : list(v); break; }
            case '--interrupts': o.interrupts = int(k, val(), 1); break;
            case '--rounds': o.rounds = int(k, val(), 1); break;
            case '--tail': o.tail = int(k, val(), 0); break;
            case '--baseline': o.baseline = int(k, val(), 10); break;
            case '--res': o.viewport = { width: 960, height: 540 }; break;
            case '--viewport': { const m = /^(\d+)x(\d+)$/.exec(val()); if (!m || +m[1] < 1 || +m[2] < 1) throw new Error('--viewport WxH'); o.viewport = { width: +m[1], height: +m[2] }; break; }
            case '--repeat': o.repeat = int(k, val(), 1); break;
            case '--keep-going': o.keepGoing = true; break;
            case '--out': o.out = val(); break;
            case '--run-dir': o.runDir = val(); break;
            case '--allow-load': o.allowLoad = true; break;
            case '--wait-idle': o.waitIdle = num(k, val(), 0); break;
            case '--trace': o.trace = true; break;
            case '--min-health': o.minHealth = int(k, val(), 1); break;
            case '--seed': o.seed = int(k, val(), 0); break;
            case '-h': case '--help': console.log(HELP); process.exit(0); break;
            default: throw new Error('unknown option ' + k);
        }
    }
    // V2.3: the report is written to <out>.<pid>.tmp and renamed over --out, so --out must be a regular file or not
    // exist yet (a device, a folder or a link there would be replaced); the build folder is derived from it only then
    if (o.out !== null && !outIsRegular(o.out)) throw new Error(`--out ${o.out} exists and is not a regular file`);
    o.buildFile = resolveBuild(o.build);
    return o;
}
// V2.3: true when the path does not exist or is a regular file (lstat: a link is not one)
function outIsRegular(f) {
    let st;
    try { st = fs.lstatSync(path.resolve(f)); } catch (e) { if (e && e.code === 'ENOENT') return true; throw e; }
    return st.isFile();
}
function resolveBuild(f) {
    const cands = path.isAbsolute(f) ? [f] : [path.resolve(process.cwd(), f), path.resolve(REPO, f)];
    for (const c of cands) if (fs.existsSync(c)) return c;
    throw new Error('build not found: ' + f);
}
const rel = (f) => (f.startsWith(REPO + path.sep) ? path.relative(REPO, f) : f);

// ---- the build: copied once, every session loads the copy (as bench.js) ------------------------------------------
function fileInfo(f) {
    const buf = fs.readFileSync(f), st = fs.statSync(f), text = buf.toString('utf8');
    const m = /class="loading-text">[^<]*?\b(V\d+(?:\.\d+)+)/.exec(text);
    return { sha256: crypto.createHash('sha256').update(buf).digest('hex'), size: st.size, mtime: st.mtime.toISOString(), versionLabel: m ? m[1] : null,
        // the V2.3 namespace (the frozen contract literal): a build without it has none of the V2.3-only events
        hasV23: /V23\.CONTRACT\s*=\s*Object\.freeze\(/.test(text) };
}
function prepareBuild(args) {
    // V2.3: <out>.builds only beside a regular-file --out (parseArgs refuses any other)
    const dir = args.runDir ? path.resolve(args.runDir)
        : args.out && outIsRegular(args.out) ? path.resolve(args.out).replace(/\.json$/i, '') + '.builds'
        : fs.mkdtempSync(path.join(os.tmpdir(), 'valorant-hitch-'));
    fs.mkdirSync(dir, { recursive: true });
    const copy = path.join(dir, path.basename(args.buildFile));   // the same file name, so document.URL only changes its folder
    let si = null, ci = null;
    for (let tries = 0; tries < 3; tries++) {
        fs.copyFileSync(args.buildFile, copy);
        si = fileInfo(args.buildFile); ci = fileInfo(copy);
        if (si.sha256 === ci.sha256) break;
    }
    if (si.sha256 !== ci.sha256) throw new Error(args.buildFile + ' kept changing while it was copied');
    return { dir, source: rel(args.buildFile), copy, sha256: ci.sha256, size: ci.size, sourceMtime: si.mtime, versionLabel: ci.versionLabel, hasV23: ci.hasV23 };
}

// ---- other jobs on the machine (bench.js's check, the same rules) -------------------------------------------------
// Browsers and test jobs this tool did not start (ps: not this process or its children, nor its ancestors)
function foreignLoad() {
    const out = { at: new Date().toISOString(), loadavg: os.loadavg().map((v) => +v.toFixed(2)), browsers: 0, browserProcs: 0, jobs: [], busy: false };
    let text;
    try { text = execFileSync('ps', ['-eo', 'pid=,ppid=,stat=,args='], { encoding: 'utf8', maxBuffer: 32 << 20 }); }
    catch (e) { out.error = 'ps: ' + e.message; return out; }
    const procs = [], parent = new Map();
    for (const line of text.split('\n')) {
        const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
        if (!m || m[3].startsWith('Z')) continue;
        const p = { pid: +m[1], ppid: +m[2], args: m[4] };
        procs.push(p); parent.set(p.pid, p.ppid);
    }
    const mine = (pid) => { for (let p = pid, i = 0; p > 1 && i < 100; p = parent.get(p), i++) if (p === process.pid) return true; return false; };
    const ancestors = new Set();
    for (let p = process.ppid, i = 0; p > 1 && i < 100; p = parent.get(p), i++) ancestors.add(p);
    for (const p of procs) {
        if (mine(p.pid) || ancestors.has(p.pid)) continue;
        if (/chrome-headless-shell|\/chrom(e|ium)(\.real)?(\s|$)|chromium-browser|google-chrome/.test(p.args)) {
            out.browserProcs++;
            if (!/--type=/.test(p.args)) out.browsers++;
        } else if (/(^|\/)node(js)?\s/.test(p.args) && /--test\b|\.test\.js|tests\/tools\/|playwright/.test(p.args)) out.jobs.push(p.pid + ' ' + p.args.slice(0, 160));
    }
    out.busy = out.browsers > 0 || out.jobs.length > 0;
    return out;
}
const describeLoad = (L) => `load ${L.loadavg.join(' ')}, ${L.browsers} other browser(s) (${L.browserProcs} processes), ${L.jobs.length} test/tool job(s)` + (L.jobs.length ? ': ' + L.jobs.map((j) => j.slice(0, 90)).join(' | ') : '');
async function waitIdle(args, say) {
    let L = foreignLoad();
    if (!L.busy) return { load: L, refused: false, waitedS: 0 };
    if (args.allowLoad) { say('  WARNING: ' + describeLoad(L) + ' (--allow-load: running anyway; the session is flagged)'); return { load: L, refused: false, waitedS: 0 }; }
    say(`  other jobs are running (${describeLoad(L)}): waiting up to ${args.waitIdle} s for them to finish (--allow-load runs anyway)`);
    const t0 = Date.now();
    while (L.busy && Date.now() - t0 < args.waitIdle * 1000) { await sleep(15000); L = foreignLoad(); }
    return { load: L, refused: L.busy, waitedS: Math.round((Date.now() - t0) / 1000) };
}

// ---- in the page, before any game script (page.addInitScript through the harness) --------------------------
// Writes the saved settings the game reads at startup, stubs pointer lock (headless pointer lock leaks renderer memory:
// tests/tools/same.js partViews), seeds Math.random for the boot, and wraps requestAnimationFrame for the game's own loop
// (function animate) so the probe's hooks run around each callback.
const PRE_INIT = (cfg) => {
    try {
        localStorage.setItem('valorant_v16_ls_consent', 'true');
        localStorage.setItem('valorant_v16_user_settings', JSON.stringify(cfg.settings));
    } catch (e) { window.__hitchStorageError = String(e && e.message || e); }
    Element.prototype.requestPointerLock = function () {};
    document.exitPointerLock = function () {};
    const realPerf = window.__hitchRealPerf = performance.now.bind(performance);
    if (cfg.seed) {
        let s = cfg.seed >>> 0 || 1;
        window.__hitchBootRandom = true;
        Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    }
    const realRAF = window.requestAnimationFrame.bind(window);
    const hk = window.__hitchHooks = { pre: null, post: null, errors: 0, error: null };
    const run = (f, a, b) => { try { f(a, b); } catch (e) { hk.errors++; hk.error = String(e && e.stack || e).slice(0, 400); } };
    window.requestAnimationFrame = function (cb) {
        if (!cb || cb.name !== 'animate') return realRAF(cb);
        return realRAF(function (t) {
            const t0 = realPerf();
            if (hk.pre) run(hk.pre, t, t0);
            try { cb(t); } finally { if (hk.post) run(hk.post, t, t0); }
        });
    };
};

// ---- in the page, after boot: the frame log, the event hooks and the probes ---------------------------------
const PAGE_LIB = (cfg) => {
    if (window.__hitch) return true;
    const realPerf = window.__hitchRealPerf || performance.now.bind(performance);
    const hasV23 = typeof V23 !== 'undefined' && !!(V23 && V23.core && V23.CONTRACT);
    const N = cfg.capacity || 60000;
    // One row per animate callback, preallocated (the log allocates nothing per frame, so it adds no GC work to the
    // frames it measures). iv / cpu of row k are written by callback k + 1 (perfTelemetry pairs them there).
    // V2.3: sbg / smu are the staged builder's budget and its longest unit in the frame (V23.core.stats.lastStep of the
    // frame's step; NaN when it ran no step there)
    const COLS = ['fr', 'ts', 'iv', 'cpu', 'wall', 'st', 'pg', 'wm', 'dc', 'bdb', 'bdc', 'upb', 'hz', 'dmg', 'sbb', 'sms', 'sbg', 'smu'];
    const L = {};
    for (const c of COLS) L[c] = new Float64Array(N).fill(NaN);
    const H = window.__hitch = {
        hasV23, L, N, k: 0, cur: -1, tags: {}, armed: null, open: null, chain: [], done: {}, ids: 0, tail: cfg.tail | 0, errors: [],
        lastRun: -1, lastHead: -1, raw: { st: 0, bdb: 0, bdc: 0, upb: 0 }, off: { st: 0, bdb: 0, bdc: 0, upb: 0 }, resets: 0,
        hold: null, pvc: null, lastTs: null, worn: {}, wornAtStart: null, pagesCreated: 0, damage: 0, damageCalls: 0, clamped: 0, allowDeath: false,
        minHealth: cfg.minHealth || 25, overflow: false, castStarts: 0, stagedBytes: 0, stagedMs: 0, sfBudget: NaN, sfUnit: NaN
    };
    // V2.3: an event starts (its trigger frame k): the first frame judged is k, or k - 1 for a task event (the frame
    // period its task runs in)
    const start = (c, k) => {
        H.armed = null; H.open = c; c.k0 = k; c.first = c.mode === 'task' && k > 0 ? k - 1 : k;
        tag(k, c.kind);
    };
    const tag = (k, s) => { (H.tags[k] = H.tags[k] || []).push(s); };
    H.tag = tag;
    const has = (name) => { try { return typeof (0, eval)(name) !== 'undefined'; } catch (e) { return false; } };
    const aliveBots = () => enemyObjects.filter((e) => e.isActive && !e.hit);
    const shown = (e) => e.isActive && !e.hit && e.renderActive && e.mesh.visible;
    const alive = () => game.health > 0 && !replayDirector.busy();

    // perfTelemetry's cumulative counters, carried across a perfTelemetry.reset (it zeroes them)
    const cum = (key, raw) => { if (raw < H.raw[key]) { H.off[key] += H.raw[key]; H.resets++; } H.raw[key] = raw; return H.off[key] + raw; };
    const hazards = () => { const p = tacticalDirector.botHazardsPool; if (!p) return 0; let n = 0; for (let i = 0; i < p.length; i++) { const h = p[i]; if (h && (h.active || h.inUse)) n++; } return n; };

    // ---- the hooks: before the callback, inside animate (after gamepadController.poll) and after it ----
    const hk = window.__hitchHooks;
    hk.pre = (t) => {
        H.cur = H.k; H.inCb = true;
        if (H.traceOn) console.timeStamp('hitch:' + H.k);   // --trace: the callback's mark in the trace
        if (H.pvc && H.lastTs !== null) H.pvc.t += Math.min(0.1, Math.max(0, (t - H.lastTs) / 1000));   // the stage's display clock (animate's delta, capped)
        H.lastTs = t;
        // A cast fired as a task (the keyboard path) whose next frame's rAF timestamp predates it: castFX stamps its clip
        // with performance.now() but castFX.apply runs on the frame's rAF timestamp, so the clip would read p < 0 and be
        // cleared in this frame (V2.2's behaviour; a keydown that lands after Chrome took the next frame's timestamp
        // loses its gesture the same way). The clip's start is moved back to this frame's timestamp, as for a keydown
        // that came before the frame began; the shift is reported (startShiftMs)
        const o = H.open;
        if (o && o.kind === 'cast' && o.mode === 'task' && o.rec && !o.shifted) {
            o.shifted = true;
            if (o.rec.start > t) { o.extra.startShiftMs = +(o.rec.start - t).toFixed(3); o.rec.start = t; }
        }
        if (H.hold) {
            game.keys.w = false; game.keys.a = false; game.keys.s = false; game.keys.d = false;
            camera.rotation.set(H.hold[0], H.hold[1], 0, 'YXZ');
            if (characterController.targetRotation) characterController.targetRotation.y = H.hold[1];
        }
    };
    const origPoll = gamepadController.poll;
    gamepadController.poll = function () {
        const r = origPoll.apply(this, arguments);
        H.inFrame();
        return r;
    };
    // A 'pack' event fires inside animate right before packEnemyBatches (after the sim step, which would otherwise move
    // a bot it placed), so the frame packs and draws what it did
    if (typeof window.packEnemyBatches === 'function') {
        const real = window.packEnemyBatches;
        window.packEnemyBatches = function () {
            const c = H.armed;
            if (H.inCb && c && c.mode === 'pack' && (!c.when || c.when())) {
                start(c, H.cur);
                const t = realPerf();
                try { PROBES[c.kind].fire(c, H.cur); } catch (e) { c.err = 'fire: ' + e.message; }
                c.callMs = realPerf() - t;
            }
            return real.apply(this, arguments);
        };
    }
    H.inFrame = () => {
        const k = H.cur, c = H.armed;
        if (c && c.mode === 'animate' && (!c.when || c.when())) {
            start(c, k);
            const t = realPerf();
            try { PROBES[c.kind].fire(c, k); } catch (e) { c.err = 'fire: ' + e.message; }
            c.callMs = realPerf() - t;
        } else if (H.open && PROBES[H.open.kind].step) {
            const o = H.open, t = realPerf();
            try { PROBES[o.kind].step(o, k); } catch (e) { o.err = 'step: ' + e.message; }
            o.stepMs += realPerf() - t;
        }
    };
    // A 'task' event fires as its own task between two frames, as a keydown or a click does: posted right after a
    // callback, it runs before the next one, whose animate is then the event's first frame (k0); the frame before k0
    // (offset -1) is judged with the event's frames: its interval holds the task, and (V2.3) the task's own time
    // (callMs), which perfTelemetry's animate CPU leaves out, is added to that frame's animate CPU, the frame period's
    // main-thread work (H.result's task column)
    // V2.3 (review round 2): the task's own gl.bufferData (and bufferSubData, and any staged-builder bytes) is counted
    // around its fire: frame -1's post hook sampled the counters before the task ran, so they would put it in frame +0's
    // row; H.result moves it to frame -1, the frame period it ran in, as its time is. With --trace the fire is marked
    // (console.timeStamp 'hitch:task:<k0>:start' / ':end'), so the trace's main-thread verdict can add the task's own
    // thread time to frame -1 and its profile can be bounded to the task itself
    const mc = new MessageChannel();
    mc.port1.onmessage = () => {
        const c = H.armed;
        if (!c || c.mode !== 'task') return;
        start(c, H.k); H.cur = H.k;
        const P = perfTelemetry, b0 = P.glBufferDataBytes, u0 = P.glUploadBytes, s0 = H.stagedBytes;
        if (H.traceOn) console.timeStamp('hitch:task:' + c.k0 + ':start');
        const t = realPerf();
        try { PROBES[c.kind].fire(c, H.k); } catch (e) { c.err = 'fire: ' + e.message; }
        c.callMs = realPerf() - t;
        if (H.traceOn) console.timeStamp('hitch:task:' + c.k0 + ':end');
        // a perfTelemetry.reset inside the task would zero the counters: never a negative share
        c.task = { bdb: Math.max(0, P.glBufferDataBytes - b0), upb: Math.max(0, P.glUploadBytes - u0), sbb: Math.max(0, H.stagedBytes - s0) };
    };
    hk.post = (t, t0) => {
        const k = H.k, P = perfTelemetry;
        // the record this callback made (if any): the previous callback's following interval and animate CPU
        if (P.runCount !== H.lastRun || P.head !== H.lastHead) {
            const h = (P.head + P.capacity - 1) % P.capacity;
            if (k > 0 && P.count > 0) { L.iv[k - 1] = P.intervals[h]; L.cpu[k - 1] = P.cpu[h]; }
        }
        H.lastRun = P.runCount; H.lastHead = P.head;
        if (k >= N) { H.overflow = true; return; }
        L.fr[k] = frameIndex; L.ts[k] = t; L.wall[k] = realPerf() - t0;
        L.st[k] = cum('st', P.firstUseStalls); L.bdb[k] = cum('bdb', P.glBufferDataBytes); L.bdc[k] = cum('bdc', P.glBufferDataCalls); L.upb[k] = cum('upb', P.glUploadBytes);
        L.pg[k] = renderer.info.programs ? renderer.info.programs.length : 0; L.wm[k] = P.programWatermark; L.dc[k] = renderer.info.render.calls;
        L.hz[k] = hazards(); L.dmg[k] = H.damage;
        L.sbb[k] = H.stagedBytes; L.sms[k] = H.stagedMs;
        L.sbg[k] = H.sfBudget; L.smu[k] = H.sfUnit; H.sfBudget = NaN; H.sfUnit = NaN;
        if (hasV23) for (let i = 0; i < enemyObjects.length; i++) { const e = enemyObjects[i]; if (e.agentId && shown(e) && !H.worn[e.agentId]) H.worn[e.agentId] = k + 1; }
        const c = H.open;
        if (c && c.k0 >= 0) {
            let end = false;
            try { end = !!PROBES[c.kind].watch(c, k); } catch (e) { c.err = (c.err ? c.err + '; ' : '') + 'watch: ' + e.message; end = true; }
            if (!end && k - c.k0 >= c.maxFrames) { c.notes.push('window cut at ' + c.maxFrames + ' frames'); end = true; }
            if (end) {
                c.end = k; H.open = null;
                if (PROBES[c.kind].finish) { try { PROBES[c.kind].finish(c); } catch (e) { c.err = (c.err ? c.err + '; ' : '') + 'finish: ' + e.message; } }
                H.done[c.id] = c;
                // V2.3: a chained event (H.armList) is armed as this one ends, so it fires at the next frame with no settle
                // in between; its baseline is the chain head's (the frames before the chain began)
                if (H.chain.length) {
                    const n = H.chain.shift();
                    n.baseEnd = c.baseEnd >= 0 ? c.baseEnd : c.first; n.chainedTo = c.id;
                    H.armed = n;
                    snapshot(n);
                }
            }
        }
        H.k = k + 1; H.inCb = false;
        const a = H.armed;
        if (a && a.mode === 'task' && !a.posted && (!a.when || a.when())) { a.posted = true; mc.port2.postMessage(0); }
    };

    // ---- the game's state for the probes ----
    // Damage to you is clamped to keep minHealth, except the forced death (allowDeath)
    if (typeof window.takeDamage === 'function' && !H._clamp) {
        const real = window.takeDamage;
        window.takeDamage = function (amount) {
            const args = Array.prototype.slice.call(arguments);
            H.damageCalls++;
            if (!H.allowDeath && typeof amount === 'number') {
                const room = Math.max(0, game.health - H.minHealth);
                if (amount > room) { H.clamped += amount - room; args[0] = room; }
            }
            if (typeof args[0] === 'number') H.damage += args[0];
            return real.apply(this, args);
        };
        H._clamp = true;
    }
    // V2.2's createEnemyPage is a top-level function: the page made for a chunk no page holds yet is counted
    if (typeof window.createEnemyPage === 'function') {
        const real = window.createEnemyPage;
        window.createEnemyPage = function () { H.pagesCreated++; return real.apply(this, arguments); };
    }
    // castFX.start (both builds): a cast's first-person gesture started
    if (has('castFX') && typeof castFX.start === 'function') {
        const real = castFX.start;
        castFX.start = function () { H.castStarts++; return real.apply(this, arguments); };
    }
    // V2.3: the staged builder's share of each frame (design 2.5: V23.core.stagedStep, each frame from V23.stage.update,
    // builds the LOD queue while the menu or picker is open, in post-round, while you are dead or a killcam is pending):
    // its time and the gl.bufferData bytes its upload draws made, so an event's own uploads and work read apart from it
    // V2.3: and the budget its step used with its longest unit (V23.core.stats.lastStep, replaced by every step that ran a
    // unit), so a frame over design 2.5's budget plus one unit is flagged with the unit that overran it
    if (hasV23 && V23.core && typeof V23.core.stagedStep === 'function') {
        const real = V23.core.stagedStep, st = V23.core.stats;
        V23.core.stagedStep = function () {
            const b0 = perfTelemetry.glBufferDataBytes, ls0 = st ? st.lastStep : null, t0 = realPerf();
            try { return real.apply(this, arguments); }
            finally {
                H.stagedMs += realPerf() - t0; const d = perfTelemetry.glBufferDataBytes - b0; if (d > 0) H.stagedBytes += d;
                const ls = st ? st.lastStep : null;
                if (ls && ls !== ls0) { H.sfBudget = ls.budget; H.sfUnit = Number.isFinite(H.sfUnit) ? Math.max(H.sfUnit, ls.maxUnitMs) : ls.maxUnitMs; }
            }
        };
    }
    // V2.3's release-key sounds mark the gesture's release frame (FP calls V23.audio.motif there, ultSting at an
    // ultimate's t0)
    if (hasV23 && V23.audio) {
        for (const fn of ['motif', 'ultSting']) {
            const real = V23.audio[fn];
            if (typeof real !== 'function') continue;
            V23.audio[fn] = function () { if (H.open) H.open.marks.push([fn, H.cur]); tag(H.cur, fn); return real.apply(this, arguments); };
        }
    }

    H.info = () => {
        const gl = renderer.getContext();
        const lt = document.querySelector('.loading-text'), vm = lt && /V\d+(?:\.\d+)+/.exec(lt.textContent || '');
        let glRenderer = null;
        try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); glRenderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); } catch (e) { /* not exposed */ }
        return {
            versionLabel: vm ? vm[0] : null, hasV23, glRenderer, quality: adaptiveSettings.currentQuality, autoQuality: qualityController.auto,
            contentTier: has('contentTier') ? contentTier : null, map: game.mapPreset, mode: game.gameMode, botAbilityAI: game.botAbilityAI, killCam: game.userSettings.killCam,
            agent: game.activeAgent, weapon: game.activeWeapon, buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], pixelRatio: renderer.getPixelRatio(),
            programs: renderer.info.programs ? renderer.info.programs.length : 0, watermark: perfTelemetry.programWatermark, stalls: perfTelemetry.firstUseStalls,
            shaderWarmupMs: typeof perfTelemetry.shaderWarmupMs === 'number' ? +perfTelemetry.shaderWarmupMs.toFixed(1) : null,
            agentIdentity: game.userSettings.agentIdentity, identityOn: hasV23 ? !!V23.core.enabled() : null,
            bots: enemyObjects.map((e) => ({ slot: e.slot, active: !!e.isActive, hit: !!e.hit, arch: e.archetype, agent: e.agentId || null, gen: e.generation, chunk: e.page ? e.pageCx + ',' + e.pageCz : null })),
            chunks: [...enemyChunks.keys()], freePages: enemyPageFree.length,
            reserve: hasV23 && V23.bots && V23.bots._state ? V23.bots._state.reserve.length : null,
            built: hasV23 ? V23.core.stats.built : null, queue: hasV23 ? V23.core.stats.queue.length : null,
            wingmen: (tacticalEnhancements.wingmanBots || []).length, storageError: window.__hitchStorageError || null, bootRandomSeeded: !!window.__hitchBootRandom,
            frame: frameIndex, k: H.k, hookErrors: window.__hitchHooks.errors, hookError: window.__hitchHooks.error
        };
    };

    // The common start: Ascent, Wave, Bot Ability AI on, casts never run out, you at the Wave start facing north
    H.setup = () => {
        if (game.mapPreset !== 'ascent') tacticalDirector.cycleMapPreset('ascent');
        if (game.gameMode !== 'wave') tacticalDirector.setGameMode('wave');
        if (!game.botAbilityAI) tacticalDirector.toggleBotAbilityAI(true);
        game.userSettings.infiniteAbilities = true;
        game.userSettings.infiniteUlt = true;
        H.hold = [-0.04, 0];
        if (hasV23) { H.wornAtStart = Object.keys(H.worn); for (const e of enemyObjects) if (e.agentId && shown(e)) H.worn[e.agentId] = H.worn[e.agentId] || -1; }
        return H.info();
    };
    // The agent, as a player chooses one in play: the in-game picker opened, the agent highlighted, Lock In (the picker
    // closes in the same call), or straight through agentSystem.selectAgent
    H.pickAgent = (id, direct) => {
        if (game.activeAgent === id) return { agent: id, path: 'already active' };
        if (direct) agentSystem.selectAgent(id);
        else {
            tacticalDirector.toggleAgentPicker(true);
            tacticalDirector.inspectAgentInPicker(id);
            tacticalDirector.lockInPickerAgent(id);
            if (game.agentPickerOpen) tacticalDirector.toggleAgentPicker(false);
        }
        return { agent: game.activeAgent, path: direct ? 'agentSystem.selectAgent' : 'picker: open, highlight, Lock In', frame: frameIndex, built: hasV23 ? V23.core.stats.built[id] || [] : null };
    };
    const aimAt = (x, y, z) => {
        const p = camera.position, dx = x - p.x, dy = y - p.y, dz = z - p.z;
        H.hold = [Math.max(-0.6, Math.min(0.4, Math.atan2(dy, Math.hypot(dx, dz)))), Math.atan2(-dx, -dz)];
    };
    const endUlt = () => { game.ultActiveUntil = 0; game.ultAgent = null; game.ultChargesLeft = 0; };

    // ---- the probes: prepare (now, from the tool), fire (inside animate, at the trigger frame), step (inside animate,
    // each later frame of a sequence), watch (after each callback; true ends the event), finish (after its last frame) ----
    const tail = () => H.tail;
    const PROBES = {
        // the first cast of a slot: castAbility as the keyboard / pad does; its frames are the first-person gesture's
        // (castFX's clip: 360-1150 ms) with the release key's frame marked, then the tail
        cast: {
            prepare: (a) => {
                const pitch = typeof a.pitch === 'number' ? a.pitch : -0.2;
                H.hold = [pitch, (a.yaw || 0) + (a.yawOff || 0)];
                if (a.slot === 'x') { endUlt(); game.ultPoints = game.maxUltPoints; }
                return { agent: game.activeAgent, slot: a.slot, ultPoints: game.ultPoints, alive: alive(), castStartsBefore: H.castStarts };
            },
            fire: (c) => {
                c.s0 = H.castStarts; c.rec0 = castFX.active;
                agentSystem.castAbility(c.args.slot);
                c.rec = castFX.active !== c.rec0 ? castFX.active : null;
                c.extra.started = H.castStarts > c.s0 && !!c.rec;
                if (c.rec) { c.extra.clip = c.rec.kind; c.extra.clipMs = c.rec.dur; }
                c.recEnd = c.rec ? -1 : c.k0;
            },
            watch: (c, k) => {
                if (c.recEnd < 0) {
                    const a = castFX.active;
                    if (a !== c.rec) {
                        c.recEnd = k;
                        // castFX.apply runs on the frame's rAF timestamp: a gesture started after it (inside animate) has p < 0
                        // and is cleared in that same frame
                        if (k === c.k0) { c.extra.clearedAtFirstFrame = true; c.notes.push('no gesture: castFX.active was cleared in the cast\'s first frame (p < 0: castFX.apply runs on the rAF timestamp)'); }
                    }
                    else if (c.rec.kind === 'ult' && !c.m68 && (performance.now() - c.rec.start) / c.rec.dur >= 0.68) { c.m68 = true; c.marks.push(['ultRelease', k]); tag(k, 'ultRelease'); }
                }
                return c.recEnd >= 0 && k >= c.recEnd + tail();
            },
            finish: (c) => { c.extra.ultActive = !!game.ultAgent; c.extra.agent = game.activeAgent; }
        },
        // the first bot appearance in a chunk with no page: a live bot that shares its page is moved into it in view (the
        // free list set aside for that frame, as bot-identity.test does, so the page is one V2.2's createEnemyPage makes)
        chunk: {
            prepare: () => {
                const S = ENEMY_CHUNK_SIZE, cam = camera.position, used = new Set([...enemyChunks.keys()]);
                const live = enemyObjects.filter((e) => shown(e) && e.page);
                const out = { usedChunks: [...used], free: enemyPageFree.length };
                let bot = live.find((e) => e.page.members.length >= 2) || null;
                if (!bot && live.length >= 2) {
                    // nobody shares a page: one bot joins another's page first (alone, its page would be taken back)
                    const a = live[0], b = live[1];
                    a.mesh.position.copy(b.mesh.position); a.mesh.position.x += 0.8; a.position.x = a.mesh.position.x; a.position.z = a.mesh.position.z;
                    a.poseDirty = true; a.mesh.updateMatrixWorld(true); syncEnemyBroadphase(a);
                    bot = a; out.joined = [a.slot, b.slot];
                }
                if (!bot) { out.error = 'no live bot on a page'; return out; }
                // the nearest point of a page-less chunk (2 m inside it), clear of the map's walls; when the map has none
                // (Ascent's four chunks all hold pages from the start), the nearest one just outside its walls: the page
                // made there is as new as one inside
                let best = null;
                for (const inside of [true, false]) {
                    for (let cx = -3; cx <= 2; cx++) for (let cz = -3; cz <= 2; cz++) {
                        if (used.has(cx + ',' + cz)) continue;
                        const x = Math.max(cx * S + 2, Math.min((cx + 1) * S - 2, cam.x)), z = Math.max(cz * S + 2, Math.min((cz + 1) * S - 2, cam.z));
                        const p = new THREE.Vector3(x, 0, z);
                        if (inside) { resolveEnemyMapCollision(p, 0.75); if (Math.floor(p.x / S) !== cx || Math.floor(p.z / S) !== cz) continue; }
                        const d = Math.hypot(p.x - cam.x, p.z - cam.z);
                        if (!best || d < best.d) best = { cx, cz, x: p.x, z: p.z, d, inside };
                    }
                    if (best) break;
                }
                if (!best) { out.error = 'no page-less chunk found'; return out; }
                out.insideMap = best.inside;
                H._chunk = { bot, best };
                aimAt(best.x, 1.2, best.z);
                return Object.assign(out, { bot: bot.slot, botAgent: bot.agentId || null, pageMembers: bot.page.members.length, target: [best.cx, best.cz], at: [+best.x.toFixed(2), +best.z.toFixed(2)], distance: +best.d.toFixed(1) });
            },
            fire: (c) => {
                const C = H._chunk;
                if (!C) throw new Error('not prepared');
                const e = C.bot, p = C.best;
                c.extra.freeSetAside = enemyPageFree.length;
                c.stash = enemyPageFree.splice(0);
                c.p0 = H.pagesCreated;
                c.r0 = hasV23 && V23.bots._stats ? V23.bots._stats.reserveUsed : null;
                e.mesh.position.set(p.x, 0, p.z); e.position.x = p.x; e.position.y = 0; e.position.z = p.z;
                if ('animX' in e) { e.animX = p.x; e.animZ = p.z; }
                e.poseDirty = true; e.mesh.updateMatrixWorld(true); syncEnemyBroadphase(e);
                c.bot = e;
            },
            watch: (c, k) => {
                if (c.stash) {
                    // the trigger frame has packed and drawn: the free list back as it was
                    enemyPageFree.push(...c.stash); c.stash = null;
                    const e = c.bot;
                    Object.assign(c.extra, { pageCreated: H.pagesCreated - c.p0, reserveUsed: c.r0 === null ? null : V23.bots._stats.reserveUsed - c.r0,
                        chunk: e.page ? e.pageCx + ',' + e.pageCz : null, drawn: !!(e.page && e.page.meshes[0] && e.page.meshes[0].visible && e.page.meshes[0].count > 0) });
                }
                return k >= c.k0 + tail();
            }
        },
        // the control for the variant: the same spawn in place (activateEnemy with its own archetype) for a bot whose
        // next agent was drawn already, so the spawn's own (V2.2) cost shows apart from a new kit's
        respawn: {
            prepare: () => {
                if (!hasV23) return { error: 'no V2.3 namespace' };
                const V = H._variant, bots = enemyObjects.filter((e) => shown(e) && (!V || e !== V.bot)).sort((x, y) => x.mesh.position.distanceTo(camera.position) - y.mesh.position.distanceTo(camera.position));
                for (const e of bots) {
                    const was = e.isActive;
                    e.isActive = false;
                    let gen = -1, id = null;
                    try {
                        for (let g = e.generation + 1; g <= e.generation + 30 && gen < 0; g++) {
                            const dry = { slot: e.slot, generation: g, archetype: e.archetype, agentId: null, lookIdx: -1 };
                            V23.bots.assign(dry);
                            if (dry.agentId && H.worn[dry.agentId] && dry.agentId !== 'sage' && dry.agentId !== 'omen') { gen = g; id = dry.agentId; }
                        }
                    } finally { e.isActive = was; }
                    if (gen >= 0) { H._respawn = { bot: e, gen, id }; return { bot: e.slot, arch: e.archetype, from: e.agentId, to: id, generation: [e.generation, gen], distance: +e.mesh.position.distanceTo(camera.position).toFixed(1) }; }
                }
                return { error: 'no bot respawns as a drawn agent' };
            },
            fire: (c) => {
                const R = H._respawn, e = R.bot, p = e.mesh.position;
                e.generation = R.gen - 1;
                activateEnemy(e, p.x, 0, p.z, e.archetype);
                Object.assign(c.extra, { bot: e.slot, agent: e.agentId, arch: e.archetype, generation: e.generation });
            },
            watch: (c, k) => k >= c.k0 + tail()
        },
        // the first Sage or Omen kit drawn on a bot (V2.3): a live bot spawns again where it stands (activateEnemy, the
        // game's own spawn) with the archetype of that agent's pool, its generation stepped on to one BOTKIT's assign
        // gives that agent for (Wave's assignment, (5 x slot + 3 x generation + 7 x map) mod 9 in the armored pool, never
        // reaches Sage for the armored slots 2 and 5 on Ascent, so a slot whose residue can is used)
        variant: {
            prepare: (a) => {
                if (!hasV23) return { error: 'no V2.3 namespace' };
                const POOL = { sage: 'armored', omen: 'standard' }, out = { wornBefore: Object.keys(H.worn).filter((id) => H.worn[id]), player: game.activeAgent };
                const cands = (a.targets || ['sage', 'omen']).filter((id) => !H.worn[id] && id !== game.activeAgent);
                out.candidates = cands;
                for (const id of cands) {
                    const arch = POOL[id] || V23.core.resolve(id).bot.pool;
                    const bots = enemyObjects.filter((e) => shown(e) && e.agentId !== id).sort((x, y) => (x.archetype === arch ? 0 : 1) - (y.archetype === arch ? 0 : 1) || x.mesh.position.distanceTo(camera.position) - y.mesh.position.distanceTo(camera.position));
                    for (const e of bots) {
                        // assign excludes the actor itself from its duplicate check: so does this dry run
                        const was = e.isActive;
                        e.isActive = false;
                        let gen = -1;
                        try {
                            for (let g = e.generation + 1; g <= e.generation + 60 && gen < 0; g++) {
                                const dry = { slot: e.slot, generation: g, archetype: arch, agentId: null, lookIdx: -1 };
                                V23.bots.assign(dry);
                                if (dry.agentId === id) gen = g;
                            }
                        } finally { e.isActive = was; }
                        if (gen >= 0) {
                            H._variant = { bot: e, gen, id, arch };
                            aimAt(e.mesh.position.x, e.mesh.position.y + 1.2, e.mesh.position.z);
                            return Object.assign(out, { target: id, bot: e.slot, arch, fromArch: e.archetype, from: e.agentId, generation: [e.generation, gen], distance: +e.mesh.position.distanceTo(camera.position).toFixed(1) });
                        }
                    }
                }
                out.error = cands.length ? 'no live bot of the pool can be assigned ' + cands.join(' or ') : 'Sage and Omen kits were drawn already (' + out.wornBefore.join(', ') + ')';
                return out;
            },
            fire: (c) => {
                const V = H._variant;
                if (!V) throw new Error('not prepared');
                const e = V.bot, p = e.mesh.position;
                e.generation = V.gen - 1;   // activateEnemy steps it on
                activateEnemy(e, p.x, 0, p.z, V.arch);
                c.extra.agent = e.agentId; c.extra.lookIdx = e.lookIdx; c.extra.bot = e.slot; c.extra.arch = e.archetype; c.extra.generation = e.generation;
                c.kw0 = V23.bots._stats ? V23.bots._stats.kitWrites : null;
            },
            watch: (c, k) => {
                if (c.kw0 !== null && c.extra.kitWrites === undefined) c.extra.kitWrites = V23.bots._stats.kitWrites - c.kw0;
                return k >= c.k0 + tail();
            }
        },
        // the first killcam: a forced death to the nearest bot; its frames are the death frame, the pending window and
        // the clip's first frames (the clip start plus the tail)
        killcam: {
            prepare: () => { endUlt(); H.hold = [-0.04, 0]; return { agent: game.activeAgent, alive: alive(), killCam: game.userSettings.killCam, built: hasV23 ? V23.core.stats.built[game.activeAgent] || [] : null }; },
            fire: (c) => {
                const cc = characterController;
                let killer = null, bd = 1e9;
                for (const e of enemyObjects) { if (!e.isActive || e.hit) continue; const d = e.mesh.position.distanceTo(cc.position); if (d < bd) { bd = d; killer = e; } }
                if (!killer) killer = enemyObjects[0] || null;
                cc.dashTimer = 0;
                endUlt();
                if ('reynaDismissUntil' in agentSystem) agentSystem.reynaDismissUntil = 0;
                if (agentSystem.isoShieldActive) agentSystem.isoShieldActive = false;
                c.u0 = hasV23 ? V23.core.stats.uploads : null;
                const wb = hasV23 && (V23.core.stats.built[game.activeAgent] || []).indexOf('world') >= 0;
                H.allowDeath = true;
                try { takeDamage(1000, killer ? killer.mesh.position : null, killer ? { enemy: killer } : null); } finally { H.allowDeath = false; }
                Object.assign(c.extra, { killer: killer ? killer.slot : null, killerAgent: killer ? killer.agentId || null : null, dead: game.health <= 0, pending: !!replayDirector.pending,
                    worldLodBefore: hasV23 ? wb : null, worldLodBuiltAtDeath: hasV23 ? !wb && (V23.core.stats.built[game.activeAgent] || []).indexOf('world') >= 0 : null,
                    uploadsAtDeath: hasV23 ? V23.core.stats.uploads - c.u0 : null });
                c.clipK = -1;
            },
            watch: (c, k) => {
                if (c.clipK < 0 && replayDirector.clip) { c.clipK = k; c.marks.push(['clip', k]); tag(k, 'clip'); c.extra.clipKind = replayDirector.clip.kind || null; c.extra.pendingFrames = k - c.k0; }
                return c.clipK >= 0 && k >= c.clipK + Math.max(3, tail());
            },
            finish: (c) => {
                if (c.clipK < 0) c.notes.push('no killcam clip started');
                c.extra.played = replayDirector.played;
                // V2.3: the death frame made an on-demand build (the world LOD an agent change left unbuilt): design 15's 512 KB
                c.extra.onDemandFrames = c.extra.worldLodBuiltAtDeath ? [0] : [];
            }
        },
        // the first MVP pose (V2.3): a Match round won (matchMode.endRound, as the last kill calls it); its frames run
        // to the first stage pass of the pose (V23.stage.renderPose), plus the tail
        mvp: {
            prepare: () => { H.hold = [-0.04, 0]; return { phase: matchMode.phase, round: matchMode.round, agent: game.activeAgent, built: V23.core.stats.built[game.activeAgent] || [], stageActive: V23.stage.active() }; },
            fire: (c) => {
                c.r0 = V23.stage._state().stats.renders;
                c.u0 = V23.core.stats.uploads;
                matchMode.endRound(true, 'ALL DEFENDERS ELIMINATED', performance.now());
                c.extra.phase = matchMode.phase;
                c.extra.uploadsAtRoundEnd = V23.core.stats.uploads - c.u0;
                c.poseK = -1;
            },
            watch: (c, k) => {
                if (c.poseK < 0) {
                    const s = V23.stage._state();
                    if (s.ctx.mvp && s.stats.renders > c.r0) { c.poseK = k; c.marks.push(['pose', k]); tag(k, 'pose'); c.extra.pose = s.pose; c.extra.figAgent = s.figAgent; }
                    else if (k - c.k0 > 120) { c.notes.push('no MVP pose drawn within 120 frames'); return true; }
                }
                return c.poseK >= 0 && k >= c.poseK + tail();
            },
            finish: (c) => {
                const X = V23.replay._state || {};
                c.extra.lastPose = X.lastPose ? { ok: X.lastPose.ok, agentId: X.lastPose.agentId, kind: X.lastPose.kind } : null; c.extra.mvp = X.lastMvp ? { who: X.lastMvp.who, agentId: X.lastMvp.agentId, posed: X.lastMvp.posed } : null;
                c.extra.onDemandFrames = c.extra.uploadsAtRoundEnd > 0 ? [0] : [];   // V2.3: the round end built a figure now
            }
        },
        // the in-game G picker's first open (the stage's first draw in V2.3; V2.2's picker)
        open: {
            prepare: () => { H.hold = [-0.04, 0]; return { open: !!game.agentPickerOpen, stage: hasV23 ? V23.stage.active() : null, agent: game.activeAgent }; },
            fire: (c) => {
                c.r0 = hasV23 ? V23.stage._state().stats.renders : 0;
                const u0 = hasV23 ? V23.core.stats.uploads : null;
                tacticalDirector.toggleAgentPicker(true);
                c.extra.open = !!game.agentPickerOpen;
                // V2.3 (review round 2): the open highlights the active agent (inspectAgentInPicker): a show LOD not built
                // yet is built in this call, on demand (design 2.5)
                c.extra.uploadsInTrigger = hasV23 ? V23.core.stats.uploads - u0 : null;
                c.stageK = hasV23 ? -1 : c.k0;
            },
            watch: (c, k) => {
                if (c.stageK < 0) {
                    const s = V23.stage._state();
                    if (s.stats.renders > c.r0) { c.stageK = k; c.marks.push(['stage', k]); tag(k, 'stage'); c.extra.figAgent = s.figAgent; c.extra.stageDraws = s.stats.lastDraws; }
                    else if (k - c.k0 > 30) { c.notes.push('no stage pass within 30 frames'); return true; }
                }
                return c.stageK >= 0 && k >= c.stageK + tail();
            },
            // V2.3 (review round 2): an on-demand build in the trigger call is in frame -1 for a task event (its task ran
            // in that frame period; H.result moves its bytes there), in frame +0 when it fired inside animate
            finish: (c) => { c.extra.onDemandFrames = c.extra.uploadsInTrigger > 0 ? [c.mode === 'task' ? -1 : 0] : []; }
        },
        // 29 highlights, one at the start of each of 29 animate frames (H7 through inspectAgentInPicker); a highlight
        // that had to build the agent's show LOD there (design 2.5: never a stand-in) is marked 'built'
        highlights: {
            prepare: () => ({ open: !!game.agentPickerOpen, active: V23.stage.active(), queue: V23.core.stats.queue.length, built: Object.keys(V23.core.stats.built).filter((id) => V23.core.stats.built[id].indexOf('show') >= 0).length }),
            // V2.3: the staged builder's state as the round is armed (outside the measured callbacks: at the arm, or for a
            // round chained to the open in the post hook of the open's last frame): its queue, its current job and the
            // round's agents whose show LOD is not built yet (round 1's own case: design 2.5 builds such an agent in its
            // highlight frame)
            snapshot: (c) => {
                const st = V23.core.stats, b = st.built;
                c.extra.queueAtStart = st.queue.length; c.extra.jobAtStart = st.job;
                c.extra.unbuiltAtStart = c.args.ids.filter((id) => !b[id] || b[id].indexOf('show') < 0);
            },
            fire: (c, k) => { c.i = 0; c.seq = []; PROBES.highlights.step(c, k); },
            step: (c, k) => {
                if (c.i >= c.args.ids.length) return;
                const id = c.args.ids[c.i++], u0 = V23.core.stats.uploads, t = realPerf();
                tacticalDirector.inspectAgentInPicker(id);
                const ms = realPerf() - t, built = V23.core.stats.uploads > u0;
                c.seq.push([k, id, +ms.toFixed(3), built]);
                tag(k, 'highlight:' + id + (built ? ':built' : ''));
                if (c.i === c.args.ids.length) c.lastK = k;
            },
            watch: (c, k) => c.lastK !== undefined && k >= c.lastK + tail(),
            finish: (c) => {
                c.extra.highlights = c.seq.length;
                c.extra.consecutive = c.seq.every((s, i) => i === 0 || s[0] === c.seq[i - 1][0] + 1);
                c.extra.builtNow = c.seq.filter((s) => s[3]).map((s) => s[1]);
                c.extra.callMs = { max: Math.max(...c.seq.map((s) => s[2])), at: (c.seq.reduce((b, s) => (s[2] > b[2] ? s : b), c.seq[0]) || [])[1] };
                c.extra.seq = c.seq;
                // V2.3: what the staged builder built meanwhile, and the frames that built an agent on demand (design 15's 512 KB)
                const b = V23.core.stats.built, un = c.extra.unbuiltAtStart || [];
                c.extra.unbuiltAtEnd = c.args.ids.filter((id) => !b[id] || b[id].indexOf('show') < 0);
                c.extra.builtByStaged = un.filter((id) => c.extra.builtNow.indexOf(id) < 0 && c.extra.unbuiltAtEnd.indexOf(id) < 0);
                c.extra.queueAtEnd = V23.core.stats.queue.length;
                c.extra.onDemandFrames = c.seq.filter((s) => s[3]).map((s) => s[0] - c.k0);
            }
        },
        // one preview (V23.stage.preview, the picker's C / Q / E / X); its frames are the start, the release and the
        // peak (the preview's own times, on the stage's display clock), each with the tail
        preview: {
            fire: (c) => {
                c.extra.ok = H.startPreview(c.args.slot);
                const p = H.pvc;
                if (p) Object.assign(c.extra, { agent: V23.stage._state().agent, dur: p.dur, release: p.release, peak: p.peak, recipe: p.recipe, impact: p.impact });
                c.relK = -1; c.peakK = -1;
            },
            watch: (c, k) => {
                const p = H.pvc;
                if (!c.extra.ok || !p) return k >= c.k0 + tail();
                if (c.relK < 0 && p.release !== null && p.t >= p.release) { c.relK = k; c.marks.push(['release', k]); tag(k, 'release'); }
                if (c.peakK < 0 && p.peak !== null && p.t >= p.peak) { c.peakK = k; c.marks.push(['peak', k]); tag(k, 'peak'); }
                const last = Math.max(c.k0, c.relK, c.peakK);
                const waiting = (p.release !== null && c.relK < 0) || (p.peak !== null && c.peakK < 0);
                return !waiting && k >= last + tail();
            }
        },
        // a preview started while another is half way through (fired at the frame the running one passes half its
        // length); its frames are the trigger and the tail
        interrupt: {
            fire: (c) => {
                c.extra.from = H.pvc ? { slot: H.pvc.slot, t: +H.pvc.t.toFixed(3), dur: H.pvc.dur } : null;
                c.i0 = V23.stage._state().stats.interrupted;
                c.extra.ok = H.startPreview(c.args.slot);
                c.extra.interrupted = V23.stage._state().stats.interrupted - c.i0;
            },
            watch: (c, k) => k >= c.k0 + tail()
        }
    };
    H.PROBES = PROBES;
    // a preview, with the probe's copy of its clock (the stage's own times: dur, release and peak, in seconds)
    H.startPreview = (slot) => {
        const ok = V23.stage.preview(slot);
        const P = ok ? V23.stage._state().preview : null;
        H.pvc = P ? { slot, t: 0, dur: P.dur, release: typeof P.release === 'number' ? P.release : null, peak: typeof P.peak === 'number' ? P.peak : null, recipe: P.recipe || null, impact: P.impact || null } : null;
        return ok;
    };
    H.previewRunning = () => { const s = V23.stage._state(); return !!s.preview; };
    H.prepare = (kind, a) => { const P = PROBES[kind]; return P.prepare ? P.prepare(a || {}) : {}; };
    // V2.3: a probe's state as its event is armed (outside the measured callbacks)
    const snapshot = (c) => { const P = PROBES[c.kind]; if (P.snapshot) { try { P.snapshot(c); } catch (e) { c.err = 'snapshot: ' + e.message; } } };
    const make = (kind, a, opts) => {
        const c = { id: ++H.ids, kind, args: a || {}, mode: (opts && opts.mode) || 'animate', k0: -1, first: -1, end: -1, marks: [], extra: {}, notes: [], err: null, callMs: null, stepMs: 0,
            maxFrames: (opts && opts.maxFrames) || 600, armedAt: H.k, baseEnd: opts && typeof opts.baseEnd === 'number' ? opts.baseEnd : -1, chainedTo: null };
        if (opts && opts.when === 'previewHalf') c.when = () => !!H.pvc && H.pvc.t >= 0.5 * H.pvc.dur;
        return c;
    };
    // arm events: the first fires at the next animate frame (or the first one where `when` holds); V2.3: each later one is
    // chained, armed when the one before it ends (the post hook), so it fires at the frame after that one's window
    H.armList = (list) => {
        if (H.open || H.armed || H.chain.length) return { error: 'an event is still open: ' + (H.open || H.armed || H.chain[0]).kind };
        for (const [kind] of list) if (!PROBES[kind]) return { error: 'unknown probe ' + kind };
        if (!list.length) return { error: 'no event' };
        const cs = list.map(([kind, a, opts]) => make(kind, a, opts));
        H.armed = cs[0];
        snapshot(cs[0]);
        for (let i = 1; i < cs.length; i++) H.chain.push(cs[i]);
        return { ids: cs.map((c) => c.id) };
    };
    H.arm = (kind, a, opts) => { const r = H.armList([[kind, a, opts]]); return r.error ? r : { id: r.ids[0] }; };
    H.isDone = (id) => !!H.done[id] && H.k > H.done[id].end + 1;   // the last frame's own figures are written one frame later
    // the event's figures: the baseline before its trigger and every frame from the trigger to the window's end
    H.result = (id, B) => {
        const c = H.done[id];
        if (!c) return null;
        const r6 = (v) => (Number.isFinite(v) ? +v.toFixed(3) : null);
        const first = c.first >= 0 ? c.first : c.k0;
        // V2.3: a chained event's baseline ends where its chain began (a highlight round chained to the open: the frames
        // before the picker opened), or at an explicit frame (baseEnd)
        const bEnd = c.baseEnd >= 0 ? Math.min(first, c.baseEnd) : first;
        const base = [];
        for (let k = bEnd - 1; k >= 0 && base.length < B; k--) if (Number.isFinite(L.iv[k]) && Number.isFinite(L.cpu[k])) base.push(k);
        const med = (a) => { if (!a.length) return null; const s = Float64Array.from(a).sort(), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
        const frames = [];
        // V2.3 (review round 2): a task event's own bytes (counted around its fire) belong to frame -1, the frame period
        // its task ran in; the counters, sampled in frame -1's post hook before the task ran, put them in frame +0
        const tk = c.mode === 'task' && c.task && c.k0 > 0 && first === c.k0 - 1 ? c.task : null;
        const mv = (k, key) => (!tk ? 0 : k === c.k0 - 1 ? tk[key] : k === c.k0 ? -tk[key] : 0);
        // [offset from the trigger, interval, animate CPU, callback wall ms, draw calls, gl.bufferData bytes, bufferSubData bytes, tags]
        // [..., tags, the staged builder's gl.bufferData bytes in the frame, its ms in the frame (V2.3)]
        // V2.3: [..., the trigger task's ms (a task event's frame -1: the task ran in that frame period), the staged
        // builder's budget in the frame, its longest unit in the frame]
        for (let k = first; k <= c.end; k++) frames.push([k - c.k0, r6(L.iv[k]), r6(L.cpu[k]), r6(L.wall[k]), L.dc[k], (k > 0 ? L.bdb[k] - L.bdb[k - 1] : 0) + mv(k, 'bdb'), (k > 0 ? L.upb[k] - L.upb[k - 1] : 0) + mv(k, 'upb'), (H.tags[k] || []).join(' '),
            (k > 0 ? L.sbb[k] - L.sbb[k - 1] : 0) + mv(k, 'sbb'), k > 0 ? r6(L.sms[k] - L.sms[k - 1]) : 0,
            c.mode === 'task' && k === c.k0 - 1 ? r6(c.callMs) || 0 : 0, r6(L.sbg[k]), r6(L.smu[k])]);
        const before = first > 0 ? first - 1 : first;
        let pgMax = 0;
        for (let k = first; k <= c.end; k++) if (L.pg[k] > pgMax) pgMax = L.pg[k];
        return {
            id: c.id, kind: c.kind, args: c.args, mode: c.mode, k0: c.k0, end: c.end, frame0: L.fr[c.k0], err: c.err, notes: c.notes, marks: c.marks, extra: c.extra,
            callMs: r6(c.callMs), stepMs: r6(c.stepMs), chainedTo: c.chainedTo,
            base: { n: base.length, iv: r6(med(base.map((k) => L.iv[k]))), cpu: r6(med(base.map((k) => L.cpu[k]))), from: base.length ? base[base.length - 1] - c.k0 : 0,
                to: base.length ? base[0] - c.k0 : 0, beforeChain: c.baseEnd >= 0 },
            frames,
            stalls: L.st[c.end] - L.st[before], programsMax: pgMax, watermark: L.wm[c.end], programsAtEnd: L.pg[c.end],
            bufferDataBytes: L.bdb[c.end] - L.bdb[before], bufferDataCalls: L.bdc[c.end] - L.bdc[before], uploadBytes: L.upb[c.end] - L.upb[before],
            stagedBufferDataBytes: L.sbb[c.end] - L.sbb[before], stagedMs: r6(L.sms[c.end] - L.sms[before]),
            hazardsMax: Math.max(...frames.map((f, i) => L.hz[first + i])), damageInWindow: L.dmg[c.end] - L.dmg[before]
        };
    };
    H.summary = () => {
        let stalls = 0;
        for (let k = H.k - 1; k >= 0; k--) if (Number.isFinite(L.st[k])) { stalls = L.st[k]; break; }
        return { k: H.k, stalls, programs: renderer.info.programs ? renderer.info.programs.length : 0, watermark: perfTelemetry.programWatermark, resets: H.resets, overflow: H.overflow,
            hookErrors: window.__hitchHooks.errors, hookError: window.__hitchHooks.error, clamped: H.clamped, damageCalls: H.damageCalls, worn: hasV23 ? H.worn : null };
    };
    return true;
};

// ---- the sessions ------------------------------------------------------------------------------------------------
// The route's cast aims (bench.js's): each cast lands where the bench route casts it
const CAST_AIM = {
    'sage.c': { pitch: -0.25, yawOff: 1.3 }, 'sage.q': { pitch: -0.15 }, 'sage.e': { pitch: -0.4 }, 'sage.x': { pitch: -0.1 },
    'omen.c': { pitch: -0.6 }, 'omen.q': { pitch: -0.05 }, 'omen.e': { pitch: -0.2 }, 'omen.x': { pitch: -0.5 }
};
function planSessions(args, build) {
    const want = new Set(args.only), out = [], skipped = [];
    if (!build.hasV23) for (const p of V23_ONLY) if (want.has(p)) { want.delete(p); skipped.push(p); }
    if (want.has('casts')) {
        for (const agent of args.agents) {
            if (args.casts === 'fresh') for (const slot of args.slots) out.push({ name: `cast ${agent}.${slot}`, kind: 'casts', agent, slots: [slot] });
            else out.push({ name: `casts ${agent}.${args.slots.join('')}`, kind: 'casts', agent, slots: args.slots.slice() });
        }
    }
    if (want.has('chunk') || want.has('variant') || want.has('killcam')) out.push({ name: 'world', kind: 'world', probes: ['chunk', 'variant', 'killcam'].filter((p) => want.has(p)) });
    // V2.3: the killcam again with the boot agent (no agent change: its world LOD was built at boot), so the killcam's
    // own first use reads apart from the on-demand world-LOD build the world session's agent change leaves for the death
    if (want.has('killcam')) out.push({ name: 'killcam boot agent', kind: 'killcam' });
    if (want.has('mvp')) out.push({ name: 'mvp', kind: 'mvp' });
    if (want.has('open') || want.has('highlights') || want.has('previews') || want.has('interrupted')) out.push({ name: 'showroom', kind: 'showroom', probes: ['open', 'highlights', 'previews', 'interrupted'].filter((p) => want.has(p)) });
    return { sessions: out, skipped };
}

// n more rendered frames, however slow: fails only when no frame at all comes for STALL_MS
async function waitFrames(page, n, what) {
    let last = await page.evaluate(() => frameIndex);
    const target = last + n;
    for (;;) {
        try { await page.waitForFunction((t) => frameIndex >= t, target, { timeout: STALL_MS, polling: 100 }); return; }
        catch (e) {
            if (!/timeout/i.test(String(e && e.message))) throw e;
            const f = await page.evaluate(() => frameIndex);
            if (f === last) throw new Error(`${what}: no frame rendered in ${STALL_MS / 1000} s (frame ${f}, waiting for ${target})`);
            last = f;
        }
    }
}
// a page condition, waited for as long as frames keep coming (and at most maxMs)
async function waitUntil(page, fn, arg, what, maxMs) {
    const t0 = Date.now();
    let last = await page.evaluate(() => frameIndex);
    for (;;) {
        try { await page.waitForFunction(fn, arg, { timeout: 30000, polling: 100 }); return; }
        catch (e) {
            if (!/timeout/i.test(String(e && e.message))) throw e;
            const f = await page.evaluate(() => frameIndex);
            if (f === last && Date.now() - t0 > STALL_MS) throw new Error(`${what}: no frame rendered in ${STALL_MS / 1000} s`);
            if (maxMs && Date.now() - t0 > maxMs) throw new Error(`${what}: not reached in ${Math.round(maxMs / 1000)} s`);
            last = f;
        }
    }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r2 = (v) => (typeof v === 'number' && isFinite(v) ? +v.toFixed(2) : v);
const rule = (m) => (typeof m === 'number' ? Math.max(2 * m, m + 12) : null);

// One event: armed now, fired by the page at its next frame (or when `opts.when` holds), its window watched by the
// page; the result read once its last frame's figures are written. Judged here.
async function runEvent(S, kind, a, label, opts) {
    return (await runEvents(S, [{ kind, a, label, opts }]))[0];
}
// V2.3: a chain of events ({ kind, a, label, opts }), armed together: the first as runEvent arms it, each later one
// when the one before it ends (it fires at the next frame, with no settle in between, and keeps the chain's baseline)
async function runEvents(S, list) {
    const { page, args } = S;
    const label0 = list.map((e) => e.label).join(' + ');
    const tr = args.trace ? await traceStart(S) : null;
    // V2.3: --trace covers the baseline too (the frames before the trigger), so each frame's main-thread CPU time can be
    // held to the same rule as the animate CPU, from a median of the same frames (less sensitive to the machine's load
    // than wall time, not free of it: see --help)
    if (tr) await waitFrames(page, args.baseline + 2, label0 + ': traced baseline');
    // V2.3: an interrupted preview needs one running to cut: the traced baseline outlasts the preview the previous event
    // started, so that one is started again here when it has ended (untraced, the event follows it while it runs)
    const o0 = list[0].opts;
    if (o0 && o0.restart) await page.evaluate((s) => { if (!__hitch.previewRunning()) __hitch.startPreview(s); }, o0.restart);
    const armed = await page.evaluate((L) => __hitch.armList(L), list.map((e) => [e.kind, e.a || {}, e.opts || {}]));
    if (armed.error) throw new Error(label0 + ': ' + armed.error);
    await waitUntil(page, (id) => __hitch.isDone(id), armed.ids[armed.ids.length - 1], label0, 20 * 60000);
    const rs = await page.evaluate(([ids, B]) => ids.map((id) => __hitch.result(id, B)), [armed.ids, args.baseline]);
    const T = tr ? await traceEnd(S, tr) : null;
    return rs.map((r, i) => {
        const ev = judge(r, args);
        if (T) ev.trace = traceFrames(T, ev);
        ev.label = list[i].label; ev.session = S.name; ev.run = S.run; ev.load1 = os.loadavg()[0]; ev.at = new Date().toISOString();
        S.events.push(ev);
        S.say(eventLine(ev));
        if (ev.trace) S.say('    ' + traceLine(ev));
        return ev;
    });
}
// V2.3: one event's line: its verdict and figures; the worst CPU frame's trigger task and staged-builder share; a
// highlight round's staged queue and builds
function eventLine(ev) {
    const w = ev.worst.cpu, share = [];
    if (w.task) share.push(`animate ${fmt(w.animate)} + trigger task ${fmt(w.task)}`);
    if (w.staged) share.push(`staged builder ${fmt(w.staged)} of it`);
    const x = ev.extra || {};
    return `  ${pad(ev.label, 30)} ${ev.control ? '(' + notCounted(ev) + ', not counted) ' : ''}${ev.pass ? 'pass' : 'FAIL'}  base iv ${fmt(ev.base.iv)} cpu ${fmt(ev.base.cpu)}${ev.base.beforeChain ? ' (before the chain)' : ''} | worst iv ${fmt(ev.worst.iv.v)}${at(ev.worst.iv)} (rule ${fmt(ev.rule.iv)}) cpu ${fmt(w.v)}${at(w)}${share.length ? ' (' + share.join(', ') + ')' : ''} (rule ${fmt(ev.rule.cpu)})` +
        ` | ${ev.frames.length} fr${ev.missingFrames ? ` (${ev.missingFrames} unmeasured)` : ''}, stalls ${ev.stalls}, prog ${ev.programsMax}/${ev.watermark}, bufferData ${(ev.bufferDataBytes / 1024).toFixed(1)} KB/${ev.bufferDataCalls}` +
        (ev.stagedBufferDataBytes || ev.stagedMs ? ` (staged builder ${(ev.stagedBufferDataBytes / 1024).toFixed(1)} KB, ${fmt(ev.stagedMs)} ms)` : '') + (ev.mode === 'task' ? `, task ${fmt(ev.callMs)} ms` : '') + `, load ${ev.load1.toFixed(2)}` +
        (ev.fails.length ? '  [' + ev.fails.join('; ') + ']' : '') + (ev.warnings.length ? '  (warning: ' + ev.warnings.join('; ') + ')' : '') +
        (ev.kind === 'highlights' ? `\n    round ${ev.args.round || '?'}: staged queue ${x.queueAtStart} at its start (job ${x.jobAtStart || '-'}), ${(x.unbuiltAtStart || []).length} agent(s) unbuilt; built in their highlight frame (design 2.5): ${(x.builtNow || []).join(', ') || 'none'}; built by the staged builder meanwhile: ${(x.builtByStaged || []).length}; queue ${x.queueAtEnd} at its end` : '');
}

// V2.3 (review round 2): why an event is reported but not counted: a control (the variant's respawn) or another
// event's context (the open heading highlight round 1 when the open is not probed)
function notCounted(ev) { return ev.args && ev.args.context ? 'context of ' + ev.args.context : 'control'; }

// ---- --trace: a Chrome trace over one event ------------------------------------------------------------------------
// The page marks each animate callback (console.timeStamp 'hitch:<k>'); the trace's FireAnimationFrame span holding
// the mark gives the callback's wall time (dur) and main-thread CPU time (tdur), and the main thread's MinorGC, MajorGC
// and V8.GCIncrementalMarking spans inside it its garbage collection. V2.3: the trace also carries V8's sampled CPU
// profile of the main thread (disabled-by-default-v8.cpu_profiler, about one sample per 0.2 ms), so the frames that
// decide the verdict (the worst on each figure and every frame over the rule, plus a task event's own task between two
// frames) list the functions their time went to, with their line in the build: the cause of a hitch, not only its size
// V2.3 (review round 2): and a task event's own task: marked 'hitch:task:<k0>:start' / ':end' around its fire, held by
// the FunctionCall span of the message handler that runs it (its tdur: the task's main-thread time)
const GC_NAMES = new Set(['MinorGC', 'MajorGC', 'V8.GCIncrementalMarking']);
const TRACE_KEEP = new Set(['FireAnimationFrame', 'TimeStamp', 'Profile', 'ProfileChunk', 'FunctionCall']);
async function traceStart(S) {
    if (!S.cdp) S.cdp = await S.page.context().newCDPSession(S.page);
    const T = { events: [] };
    T.onData = ({ value }) => { for (const e of value) if (TRACE_KEEP.has(e.name) || GC_NAMES.has(e.name)) T.events.push(e); };
    S.cdp.on('Tracing.dataCollected', T.onData);
    await S.cdp.send('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline', 'v8', 'disabled-by-default-v8.cpu_profiler'], recordMode: 'recordAsMuchAsPossible' }, transferMode: 'ReportEvents' });
    await S.page.evaluate(() => { __hitch.traceOn = true; });
    return T;
}
async function traceEnd(S, T) {
    await S.page.evaluate(() => { __hitch.traceOn = false; });
    const done = new Promise((r) => S.cdp.once('Tracing.tracingComplete', r));
    await S.cdp.send('Tracing.end');
    await done;
    S.cdp.off('Tracing.dataCollected', T.onData);
    return T.events;
}
// V2.3: the main thread's sampled profile from the trace: Profile (its thread and start) and ProfileChunk events (nodes
// with their parent, sample ids and time deltas) joined by id; samples on the trace clock (the marks' clock), in order
function traceProfile(events, tid) {
    const P = new Map();
    for (const e of events) {
        if (e.name !== 'Profile' && e.name !== 'ProfileChunk') continue;
        const key = e.pid + ':' + e.id, d = (e.args && e.args.data) || {};
        let p = P.get(key);
        if (!p) P.set(key, p = { tid: null, start: null, nodes: new Map(), ids: [], deltas: [] });
        if (e.name === 'Profile') { p.tid = e.tid; p.start = d.startTime; continue; }
        const cp = d.cpuProfile || {}, s = cp.samples || [], t = d.timeDeltas || [];
        for (const n of cp.nodes || []) p.nodes.set(n.id, n);
        for (let i = 0; i < s.length; i++) { p.ids.push(s[i]); p.deltas.push(t[i] || 0); }
    }
    const p = [...P.values()].find((x) => x.tid === tid && typeof x.start === 'number');
    if (!p || !p.ids.length) return null;
    let t = p.start;
    const samples = p.ids.map((id, i) => { t += p.deltas[i]; return [t, id]; }).sort((a, b) => a[0] - b[0]);
    // the sampling interval (the median gap): a sample stands for at most this long (the last one before an idle gap)
    const gaps = [];
    for (let i = 1; i < samples.length; i++) { const g = samples[i][0] - samples[i - 1][0]; if (g > 0) gaps.push(g); }
    gaps.sort((x, y) => x - y);
    return { nodes: p.nodes, samples, intervalUs: gaps.length ? gaps[gaps.length >> 1] : 1000 };
}
// a node's label: the function and its line in the build (callFrame lines are 0-based); V8's own (program), (garbage
// collector) and (idle) as they are
const nodeLabel = (n) => {
    const c = n.callFrame || {}, f = c.functionName || (c.url ? '(anonymous)' : '');
    if (!c.url) return f || '(unknown)';
    return f + ':' + (c.lineNumber + 1) + (/valorant-fps\.html$/.test(decodeURIComponent(c.url)) ? '' : ' ' + path.basename(decodeURIComponent(c.url)));
};
// the time the samples in [a, b) (trace microseconds) went to: self (the sampled function) and inclusive (it or a
// function it called), the top n of each in ms; a sample counts until the next one, at most one sampling interval
function profileWindow(prof, a, b, n) {
    const self = new Map(), incl = new Map(), S = prof.samples;
    let total = 0;
    for (let i = 0; i < S.length; i++) {
        const t = S[i][0];
        if (t < a || t >= b) continue;
        const w = Math.min(i + 1 < S.length ? S[i + 1][0] : b, b, t + prof.intervalUs) - t;
        if (w <= 0) continue;
        total += w;
        let node = prof.nodes.get(S[i][1]);
        if (!node) continue;
        const l0 = nodeLabel(node);
        self.set(l0, (self.get(l0) || 0) + w);
        const seen = new Set();
        for (let d = 0; node && d < 200; node = prof.nodes.get(node.parent), d++) {
            const l = nodeLabel(node);
            if (l === '(root)' || seen.has(l)) continue;
            seen.add(l); incl.set(l, (incl.get(l) || 0) + w);
        }
    }
    const top = (m) => [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, n).map(([l, us]) => [l, +(us / 1000).toFixed(2)]);
    // V2.3: the window's time with no sample (over 3 sampling intervals): the thread was off the CPU there, blocked in a
    // call (a sync wait shows the same call on both sides, run after run) or preempted (anywhere); each gap with the
    // stack before and after it (the sampled function, then its nearest callers in the build)
    const gaps = [], ix = [];
    for (let i = 0; i < S.length; i++) if (S[i][0] >= a && S[i][0] < b) ix.push(i);
    const edges = [a].concat(ix.map((i) => S[i][0]), [b]);
    for (let j = 0; j + 1 < edges.length; j++) {
        const g = edges[j + 1] - edges[j];
        if (g > 3 * prof.intervalUs) gaps.push([+(g / 1000).toFixed(2), j > 0 ? stackOf(prof, S[ix[j - 1]][1]) : '(window start)', j < ix.length ? stackOf(prof, S[ix[j]][1]) : '(window end)']);
    }
    gaps.sort((x, y) => y[0] - x[0]);
    return { sampledMs: +(total / 1000).toFixed(2), self: top(self), inclusive: top(incl), gaps: gaps.slice(0, 4), gapMs: +(gaps.reduce((t, g) => t + g[0], 0)).toFixed(2) };
}
// a sample's stack, short: its function, then up to two callers in the build
function stackOf(prof, id) {
    let node = prof.nodes.get(id);
    if (!node) return '?';
    const out = [nodeLabel(node)];
    for (let p = prof.nodes.get(node.parent), d = 0; p && out.length < 3 && d < 200; p = prof.nodes.get(p.parent), d++) {
        const c = p.callFrame || {};
        if (c.url && /valorant-fps\.html$/.test(decodeURIComponent(c.url))) out.push(nodeLabel(p));
    }
    return out.join(' < ');
}
function traceFrames(events, r) {
    const marks = new Map();
    let tid = null;
    for (const e of events) {
        const m = e.name === 'TimeStamp' && e.args && e.args.data && /^hitch:(\d+)$/.exec(e.args.data.message || '');
        if (m) { marks.set(+m[1], e.ts); tid = e.tid; }
    }
    if (tid === null) return { error: 'no callback marks in the trace' };
    const faf = events.filter((e) => e.name === 'FireAnimationFrame' && e.ph === 'X' && e.tid === tid);
    const gc = events.filter((e) => GC_NAMES.has(e.name) && e.ph === 'X' && e.tid === tid);
    const gcIn = (a0, b0) => { let g = 0; for (const e of gc) { const a = Math.max(e.ts, a0), b = Math.min(e.ts + e.dur, b0); if (b > a) g += b - a; } return g; };
    // V2.3 (review round 2): a task event's own task (a keydown or click's place), from its marks: the outermost
    // FunctionCall span on the main thread that holds both (the message handler that ran it: its tdur is the task's
    // main-thread time), else the marks themselves (their thread clocks, tts); its time is frame -1's, as judge adds
    // callMs to that frame's animate CPU
    let task = null;
    if (r.mode === 'task') {
        let a = null, z = null;
        for (const e of events) {
            const m = e.name === 'TimeStamp' && e.tid === tid && e.args && e.args.data && /^hitch:task:(\d+):(start|end)$/.exec(e.args.data.message || '');
            if (m && +m[1] === r.k0) { if (m[2] === 'start') a = e; else z = e; }
        }
        if (a && z && z.ts >= a.ts) {
            const span = events.filter((e) => e.name === 'FunctionCall' && e.ph === 'X' && e.tid === tid && e.ts <= a.ts && z.ts <= e.ts + e.dur).sort((x, y) => y.dur - x.dur)[0] || null;
            const w0 = span ? span.ts : a.ts, w1 = span ? span.ts + span.dur : z.ts;
            const thr = span && typeof span.tdur === 'number' ? span.tdur : typeof a.tts === 'number' && typeof z.tts === 'number' ? z.tts - a.tts : null;
            task = { source: span ? 'the FunctionCall span holding the hitch:task marks' : 'the hitch:task marks (no FunctionCall span holds them)', window: [w0, w1],
                wallMs: +((w1 - w0) / 1000).toFixed(2), threadMs: thr === null ? null : +(thr / 1000).toFixed(2), gcMs: +(gcIn(w0, w1) / 1000).toFixed(2) };
        }
    }
    const frames = [], spans = new Map();
    for (const f of r.frames) {
        const k = r.k0 + f[0], ts = marks.get(k);
        // V2.3 (review round 2): the fifth column, a task event's trigger task on its frame -1 (main-thread ms)
        const tk = task && f[0] === -1 && task.threadMs !== null ? task.threadMs : 0;
        if (ts === undefined) { frames.push([f[0], null, null, null, tk]); continue; }
        const span = faf.find((e) => e.ts <= ts && ts <= e.ts + e.dur);
        if (!span) { frames.push([f[0], null, null, null, tk]); continue; }
        spans.set(f[0], span);
        frames.push([f[0], +(span.dur / 1000).toFixed(2), typeof span.tdur === 'number' ? +(span.tdur / 1000).toFixed(2) : null, +(gcIn(span.ts, span.ts + span.dur) / 1000).toFixed(2), tk]);
    }
    const out = { basis: '[offset, rAF span wall ms, its main-thread CPU ms (tdur), GC ms inside it, the trigger task\'s main-thread ms (a task event\'s frame -1)]', frames };
    if (r.mode === 'task') out.task = task ? { source: task.source, wallMs: task.wallMs, threadMs: task.threadMs, gcMs: task.gcMs } : { error: 'no hitch:task marks for frame ' + r.k0 + ' in the trace' };
    // V2.3: the main-thread CPU verdict: the baseline frames' tdur median, the same rule, every event frame held to it
    // (V2.3, review round 2: frame -1 of a task event with its trigger task's thread time added)
    const tdurOf = (k) => { const ts = marks.get(k); if (ts === undefined) return null; const sp = faf.find((e) => e.ts <= ts && ts <= e.ts + e.dur); return sp && typeof sp.tdur === 'number' ? sp.tdur / 1000 : null; };
    const firstOff = r.frames.length ? r.frames[0][0] : 0, bt = [];
    // V2.3: the baseline's own frames (base.from .. base.to: before the chain for a chained event), else up to the event
    const bTo = r.base && r.base.n && typeof r.base.to === 'number' ? r.base.to : firstOff - 1;
    if (r.base && typeof r.base.from === 'number') for (let o = r.base.from; o <= bTo; o++) { const v = tdurOf(r.k0 + o); if (v !== null) bt.push(v); }
    if (bt.length >= 10) {
        bt.sort((x, y) => x - y);
        const med = bt.length % 2 ? bt[(bt.length - 1) / 2] : (bt[bt.length / 2 - 1] + bt[bt.length / 2]) / 2, rl = rule(med);
        const judged = frames.filter((f) => f[2] !== null).map((f) => ({ at: f[0], v: +(f[2] + f[4]).toFixed(2) }));
        let worst = null;
        for (const f of judged) if (!worst || f.v > worst.v) worst = f;
        out.thread = { basis: 'main-thread CPU (tdur) of each event frame, a task event\'s frame -1 with its trigger task\'s, against max(2 x median, median + 12 ms) of the traced baseline frames (informative: the verdict is perfTelemetry\'s)',
            base: +med.toFixed(2), n: bt.length, rule: +rl.toFixed(2), worst, over: judged.filter((f) => f.v > rl).map((f) => f.at) };
        if (r.mode === 'task' && (!task || task.threadMs === null)) out.thread.note = 'the trigger task is not in the trace: frame -1 is judged without it';
        out.thread.pass = out.thread.over.length === 0;
    } else out.thread = { error: 'the trace holds ' + bt.length + ' baseline frames' };
    // V2.3: where the deciding frames' time went (the judged result: worst frames and frames over the rule)
    const prof = traceProfile(events, tid);
    if (!prof) { out.profile = { error: 'no CPU profile in the trace' }; return out; }
    const pick = [], th = out.thread && !out.thread.error ? out.thread : null;
    // V2.3: the main-thread verdict's own frames first (its worst, then those over its rule): the frames whose time was
    // the page's own work, so the ones whose functions name a hitch's cause
    const cand = th ? [th.worst && th.worst.at].concat(th.over) : [];
    for (const o of cand.concat([r.worst && r.worst.cpu && r.worst.cpu.at, r.worst && r.worst.iv && r.worst.iv.at], r.framesOver || [])) if (typeof o === 'number' && pick.indexOf(o) < 0 && pick.length < 6) pick.push(o);
    out.profile = { basis: 'per frame: the callback span\'s sampled ms, then the top functions by self and by inclusive ms (function:line in the build)', frames: [] };
    for (const o of pick.sort((x, y) => x - y)) {
        const sp = spans.get(o);
        if (sp) out.profile.frames.push(Object.assign({ at: o, window: 'callback', wallMs: +(sp.dur / 1000).toFixed(2) }, profileWindow(prof, sp.ts, sp.ts + sp.dur, 16)));
    }
    // a task event (a keydown or click's place): its own task. V2.3 (review round 2): bounded to the task itself (the
    // span holding its marks), not the whole gap between the callbacks -1 and 0, which holds whatever else the thread
    // ran or waited for there
    if (task) out.profile.task = Object.assign({ window: 'task (' + task.source + ')', wallMs: task.wallMs }, profileWindow(prof, task.window[0], task.window[1], 16));
    else if (r.mode === 'task') out.profile.task = { error: out.task.error };
    return out;
}
// V2.3 (review round 2): one profiled window, as printed: its sampled ms, top inclusive and self functions, unsampled gaps
function profileText(name, pf) {
    return `\n      ${name}: sampled ${fmt(pf.sampledMs)} ms; inclusive: ` + pf.inclusive.filter((x) => x[1] < 0.95 * pf.sampledMs).slice(0, 6).map((x) => x[0] + ' ' + fmt(x[1])).join(', ') + '\n      self: ' + pf.self.slice(0, 5).map((x) => x[0] + ' ' + fmt(x[1])).join(', ') +
        (pf.gaps.length ? `\n      no samples for ${fmt(pf.gapMs)} ms: ` + pf.gaps.slice(0, 2).map((g) => `${fmt(g[0])} ms between [${g[1]}] and [${g[2]}]`).join('; ') : '');
}
// the worst animate-CPU frame, read through the trace: work on the thread, GC, or off the CPU; then where it went
function traceLine(ev) {
    const T = ev.trace;
    if (!T || T.error) return 'trace: ' + (T ? T.error : 'none');
    const w = T.frames.find((f) => f[0] === ev.worst.cpu.at);
    if (!w || w[1] === null) return 'trace: the worst frame is not in the trace';
    const off = w[2] === null ? null : Math.max(0, w[1] - w[2]);
    const th = T.thread;
    let s = (th && !th.error ? `main-thread CPU (trace): base ${fmt(th.base)}, worst ${fmt(th.worst && th.worst.v)} @${th.worst && th.worst.at >= 0 ? '+' : ''}${th.worst ? th.worst.at : '-'} (rule ${fmt(th.rule)}): ${th.pass ? 'within' : 'OVER at ' + th.over.join(',')}${th.note ? ' (' + th.note + ')' : ''}; ` : '') +
        `worst cpu frame ${at(ev.worst.cpu).trim()}: rAF span ${fmt(w[1])} ms, on the main thread ${fmt(w[2])} ms (GC ${fmt(w[3])} ms), off the CPU ${fmt(off)} ms`;
    // V2.3 (review round 2): frame -1 of a task event holds its trigger task too: the task's own thread and wall time
    const tk = T.task;
    if (ev.worst.cpu.at === -1 && tk) s += tk.error ? ` (its trigger task: ${tk.error})` : `; its trigger task ${fmt(tk.threadMs)} ms on the main thread (GC ${fmt(tk.gcMs)} ms), ${fmt(tk.wallMs)} ms wall`;
    // V2.3: the profile shown is the main-thread verdict's worst frame when it is over the rule (the page's own work),
    // otherwise the worst animate-CPU frame's; for frame -1 of a task event, the task's own profile with it
    const pAt = th && !th.error && !th.pass && th.worst ? th.worst.at : ev.worst.cpu.at;
    const pf = T.profile && T.profile.frames && T.profile.frames.find((f) => f.at === pAt);
    if (pf) s += profileText(`frame ${pAt >= 0 ? '+' : ''}${pAt}`, pf);
    else if (T.profile && T.profile.error) s += ' (' + T.profile.error + ')';
    if (pAt === -1 && T.profile && T.profile.task && !T.profile.task.error) s += profileText('its trigger task', T.profile.task);
    return s;
}
// a frame's offset from the trigger, as printed (' @+1', ' @-1')
const at = (w) => (w.v === null ? '' : ' @' + (w.at >= 0 ? '+' : '') + w.at);
const offStr = (o) => (o >= 0 ? '+' : '') + o;
const kb = (b) => (b / 1024).toFixed(0);
// V2.3: an event whose failures are frame figures only, each within this share over its rule, is 'near the rule': on a
// shared machine that is not shown to be the page's own work until quiet, untraced repeats confirm it
const NEAR_RULE = 1.15;
function judge(r, args) {
    const fails = [];
    const R = { iv: rule(r.base.iv), cpu: rule(r.base.cpu) };
    const worst = { iv: { v: null, at: null, tags: '' }, cpu: { v: null, at: null, tags: '', task: 0, staged: 0 } };
    const over = [], missingAt = [];
    let margin = null;
    for (const f of r.frames) {
        const [off, iv, cpu, , , , , tags] = f;
        if (iv === null || cpu === null) { missingAt.push(off); continue; }
        // V2.3: a task event's frame -1 carries its trigger task's time (column 10): the frame period's main-thread work
        // is that frame's animate CPU plus the task, held to the CPU rule
        const task = f[10] || 0, cpuJ = cpu + task;
        if (worst.iv.v === null || iv > worst.iv.v) worst.iv = { v: iv, at: off, tags };
        if (worst.cpu.v === null || cpuJ > worst.cpu.v) worst.cpu = { v: +cpuJ.toFixed(3), at: off, tags, task, staged: f[9] || 0, animate: cpu };
        if ((R.iv !== null && iv > R.iv) || (R.cpu !== null && cpuJ > R.cpu)) over.push(off);
        for (const m of [R.iv ? iv / R.iv : null, R.cpu ? cpuJ / R.cpu : null]) if (m !== null && (margin === null || m > margin)) margin = m;
    }
    const missing = missingAt.length;
    if (r.err) fails.push('error: ' + r.err);
    if (r.base.n < Math.min(30, args.baseline)) fails.push(`baseline has ${r.base.n} frames`);
    if (!r.frames.length || missing === r.frames.length) fails.push('no measured frame');
    // V2.3: the trigger frame (and a task event's frame -1, which holds its task) must have been measured: a missing
    // record there would let the event pass on its other frames
    else for (const o of r.mode === 'task' ? [-1, 0] : [0]) if (missingAt.indexOf(o) >= 0 || !r.frames.some((f) => f[0] === o)) fails.push(`frame ${offStr(o)} has no perfTelemetry record`);
    const figure = [];
    if (R.iv !== null && worst.iv.v !== null && worst.iv.v > R.iv) figure.push(`interval ${worst.iv.v.toFixed(1)} ms at ${at(worst.iv).slice(2)} over ${R.iv.toFixed(1)}`);
    if (R.cpu !== null && worst.cpu.v !== null && worst.cpu.v > R.cpu) figure.push(`animate CPU ${worst.cpu.v.toFixed(1)} ms at ${at(worst.cpu).slice(2)}` + (worst.cpu.task ? ` (with the trigger task's ${worst.cpu.task.toFixed(1)} ms)` : '') + ` over ${R.cpu.toFixed(1)}`);
    fails.push(...figure);
    if (r.stalls !== 0) fails.push(`${r.stalls} first-use stall(s)`);
    // V2.3 (review round 2): the count at the window's end named when it is what differs (a program released)
    if (r.programsMax > r.watermark || r.programsAtEnd !== r.watermark) fails.push(`programs ${r.programsMax}/${r.watermark}` + (r.programsAtEnd !== r.programsMax ? ` (${r.programsAtEnd} at the window's end)` : ''));
    // the probe's own preconditions (the event really happened)
    const x = r.extra || {};
    if (r.kind === 'cast' && !x.started) fails.push('the cast did not start its gesture');
    if (r.kind === 'chunk' && !(x.pageCreated > 0)) fails.push('no new page was made');
    if (r.kind === 'chunk' && x.pageCreated > 0 && !x.drawn) fails.push('the new page was not drawn in the trigger frame');   // V2.3
    if (r.kind === 'variant' && x.agent !== (r.args && r.args.target)) fails.push(`assigned ${x.agent}`);
    if (r.kind === 'killcam' && r.marks.every((m) => m[0] !== 'clip')) fails.push('no killcam clip');
    if (r.kind === 'mvp' && r.marks.every((m) => m[0] !== 'pose')) fails.push('no MVP pose drawn');
    if (r.kind === 'open' && !x.open) fails.push('the picker did not open');
    if (r.kind === 'preview' && !x.ok) fails.push('the preview did not start');
    if (r.kind === 'interrupt' && !(x.ok && x.interrupted >= 1)) fails.push('no preview was interrupted');
    // V2.3: the highlights must be one per frame, and round 1 (straight after the open) must have found agents unbuilt
    if (r.kind === 'highlights' && x.consecutive === false) fails.push('the highlights were not on consecutive frames');
    if (r.kind === 'highlights' && r.args && r.args.expectUnbuilt && !(x.unbuiltAtStart && x.unbuiltAtStart.length)) fails.push(`no agent was left unbuilt at the round's start (staged queue ${x.queueAtStart}): only cached swaps were measured`);
    for (const n of r.notes || []) if (/^no /.test(n)) fails.push(n);
    const warnings = [];
    if (missing) warnings.push(`${missing} event frame(s) without a perfTelemetry record (at ${missingAt.map(offStr).join(', ')})`);
    // design 15's upload bounds, reported beside the result (the probe's pass rule is the frame figures above): at
    // most 256 KB of new buffers per event, 512 KB for an on-demand figure build. V2.3: held to the event window's whole
    // gl.bufferData, its own and the staged builder's (design 2.5's background builds, which run in a death, a killcam,
    // the picker or a post-round whatever the event; design 15 does not exempt them), with the own share shown apart; and
    // any single frame over 256 KB (512 KB in a frame that made an on-demand build). V2.3 (E11a): 'per event' is any 3
    // frames in a row (the staged builder's rule: 256 KB a frame and over any 3 consecutive frames): the warning reads the
    // event's worst 3-frame window, not its total, so an event that spans more than 3 frames (a killcam's pending window,
    // an MVP) is not capped as a whole; the window holds frames whose offsets are 3 in a row (a missing row counts 0)
    const total = r.bufferDataBytes || 0, staged = r.stagedBufferDataBytes || 0, own = total - staged;
    const odf = Array.isArray(x.onDemandFrames) ? x.onDemandFrames : [];
    const onDemand = odf.length > 0 || !!(x.worldLodBuiltAtDeath || (x.builtNow && x.builtNow.length) || x.uploadsAtRoundEnd);
    const bound = (onDemand ? 512 : 256) * 1024;
    let maxFrame = { bytes: 0, own: 0, staged: 0, at: null };
    const bigFrames = [];
    for (const f of r.frames) {
        const b = f[5] || 0, s = f[8] || 0;
        if (b > maxFrame.bytes) maxFrame = { bytes: b, own: b - s, staged: s, at: f[0] };
        const fb = (odf.indexOf(f[0]) >= 0 ? 512 : 256) * 1024;
        if (b > fb) bigFrames.push(`${offStr(f[0])} ${kb(b)} KB (own ${kb(b - s)}, staged builder ${kb(s)}; at most ${fb / 1024})`);
    }
    // V2.3 (E11a): the worst window of 3 frames in a row (its first frame's offset), its own and staged shares
    const byOff = new Map();
    for (const f of r.frames) { const e = byOff.get(f[0]) || [0, 0]; e[0] += f[5] || 0; e[1] += f[8] || 0; byOff.set(f[0], e); }
    let win = { bytes: 0, staged: 0, at: null };
    for (const o of byOff.keys()) {
        let b = 0, st = 0;
        for (let k = 0; k < 3; k++) { const e = byOff.get(o + k); if (e) { b += e[0]; st += e[1]; } }
        if (b > win.bytes) win = { bytes: b, staged: st, at: o };
    }
    if (win.bytes > bound) warnings.push(`gl.bufferData ${kb(win.bytes)} KB in 3 frames in a row (${offStr(win.at)} to ${offStr(win.at + 2)}), own ${kb(win.bytes - win.staged)} KB and staged builder ${kb(win.staged)} KB (design 15: at most ${bound / 1024} KB over any 3 frames${onDemand ? ' with an on-demand build' : ''}; the event's ${r.frames.length} frames: ${kb(total)} KB, own ${kb(own)} KB)`);
    if (bigFrames.length) warnings.push(`gl.bufferData over design 15's bound in ${bigFrames.length} frame(s): ${bigFrames.join(', ')}`);
    // V2.3: the staged builder's time in a frame over design 2.5's budget (min(3 ms, 0.15 x median frame), column 11)
    // plus one unit, a unit allowed the budget's length again: 2 x budget; with its longest unit there (column 12)
    const stagedOver = [];
    for (const f of r.frames) { const ms = f[9], b = f[11]; if (typeof ms === 'number' && typeof b === 'number' && b > 0 && ms > 2 * b) stagedOver.push([f[0], ms, b, typeof f[12] === 'number' ? f[12] : null]); }
    if (stagedOver.length) warnings.push(`the staged builder over design 2.5's budget plus one unit (2 x budget) in ${stagedOver.length} frame(s): ` + stagedOver.map(([o, ms, b, u]) => `${offStr(o)} ${ms.toFixed(1)} ms (budget ${b.toFixed(1)}, longest unit ${u === null ? '-' : u.toFixed(1)})`).join(', '));
    const pass = fails.length === 0;
    // V2.3: a failure on the frame figures alone, each within NEAR_RULE of its rule
    const nearRule = !pass && figure.length > 0 && figure.length === fails.length && margin !== null && margin <= NEAR_RULE;
    // a control event (the variant's respawn with a drawn kit) is reported, not counted: it shows the spawn's own cost.
    // V2.3 (review round 2): so is a context event (args.context: the picker's open heading highlight round 1's chain
    // when the open is not probed)
    return Object.assign(r, { rule: R, worst, framesOver: over, missingFrames: missing, missingAt, pass, fails, warnings, margin: margin === null ? null : +margin.toFixed(3), nearRule,
        maxFrameBufferData: maxFrame, maxWindowBufferData: win, stagedOver, control: r.kind === 'respawn' || !!(r.args && r.args.context) });
}

async function bootSession(S, build, viewport) {
    const settings = { contentTierMode: 'medium', skipMenu: true, qualityMode: 'medium' };
    const t0 = Date.now();
    const g = await harness.boot({ file: build.copy, viewport, quality: 'medium', initScript: PRE_INIT, initArg: { settings, seed: S.args.seed } });
    S.g = g; S.page = g.page;
    S.launchAndBootMs = Date.now() - t0;
    const bp = await harness.programState(g.page);
    S.bootPrograms = { programs: bp[0], watermark: bp[1], stalls: bp[2] };
    await g.page.evaluate(PAGE_LIB, { tail: S.args.tail, minHealth: S.args.minHealth, capacity: 60000 });
    S.info = await g.page.evaluate(() => __hitch.setup());
    S.viewport = viewport;
    S.say(`  booted in ${(S.launchAndBootMs / 1000).toFixed(1)} s at ${viewport.width}x${viewport.height}: ${S.info.versionLabel}, ${S.info.quality} (auto ${S.info.autoQuality}), ${S.info.map}/${S.info.mode}, bot AI ${S.info.botAbilityAI}, agent ${S.info.agent}, programs ${S.bootPrograms.programs}/${S.bootPrograms.watermark}, stalls ${S.bootPrograms.stalls}` +
        (S.info.hasV23 ? `, identity ${S.info.identityOn ? 'on' : 'off'}, bots ${S.info.bots.filter((b) => b.active).map((b) => b.slot + ':' + b.arch + '/' + b.agent).join(' ')}` : ''));
}
async function pickAgent(S, id) {
    const r = await S.page.evaluate(([id, d]) => __hitch.pickAgent(id, d), [id, S.args.directAgent]);
    S.agentPick = r;
    S.say(`  agent ${r.agent} (${r.path}${r.built ? ', its LODs now: ' + (r.built.join(', ') || 'none') : ''})`);
    return r;
}
async function prepare(S, kind, a) {
    const p = await S.page.evaluate(([k, a]) => __hitch.prepare(k, a), [kind, a || {}]);
    if (p && p.error) throw new Error(kind + ': ' + p.error + ' ' + JSON.stringify(p));
    return p;
}
// the baseline: the given number of rendered frames (plus a few) with nothing armed
const settle = (S, n) => waitFrames(S.page, (n === undefined ? S.args.baseline : n) + 5, 'baseline');

async function sessionCasts(S) {
    await pickAgent(S, S.def.agent);
    for (const slot of S.def.slots) {
        const key = S.def.agent + '.' + slot;
        const p = await prepare(S, 'cast', Object.assign({ slot }, CAST_AIM[key] || {}));
        await settle(S);
        const ev = await runEvent(S, 'cast', { slot }, 'cast ' + key, { mode: S.args.castInput === 'pad' ? 'animate' : 'task' });
        ev.prepared = p;
        // a shared session: the next slot after this cast's effects have played out a little
        if (S.def.slots.length > 1) await settle(S, 120);
    }
}
async function sessionWorld(S) {
    const P = S.def.probes;
    if (P.indexOf('chunk') >= 0) {
        const p = await prepare(S, 'chunk');
        S.say(`  chunk: bot ${p.bot} (${p.botAgent || '-'}, page of ${p.pageMembers}${p.joined ? ', joined ' + p.joined.join('->') : ''}) to chunk ${p.target} at ${p.at} (${p.distance} m${p.insideMap ? '' : ', outside the map\'s walls: every chunk inside holds a page'}); free pages ${p.free}`);
        await settle(S);
        const ev = await runEvent(S, 'chunk', {}, 'chunk (first bot in a new chunk)', { mode: 'pack' });
        ev.prepared = p;
    }
    if (P.indexOf('variant') >= 0) {
        // the control first (a spawn in place that draws a kit drawn already), then the variant itself
        const pc = await prepare(S, 'respawn');
        S.say(`  control: bot ${pc.bot} (${pc.arch} ${pc.from}, ${pc.distance} m) spawns in place as ${pc.to}, a kit drawn already (generation ${pc.generation.join(' -> ')})`);
        await settle(S);
        const evc = await runEvent(S, 'respawn', {}, 'variant control (respawn, drawn kit)');
        evc.prepared = pc;
        const p = await prepare(S, 'variant', { targets: ['sage', 'omen'] });
        S.say(`  variant: bot ${p.bot} (${p.fromArch} ${p.from}, ${p.distance} m) spawns in place as ${p.arch} for ${p.target} (generation ${p.generation.join(' -> ')}); kits drawn before: ${p.wornBefore.join(', ')}`);
        await settle(S);
        const ev = await runEvent(S, 'variant', { target: p.target }, `variant (first ${p.target} kit)`);
        ev.prepared = p;
    }
    if (P.indexOf('killcam') >= 0) await killcamEvent(S, true);
}
// V2.3: the first killcam, after an agent change to --agent (the world session: the change leaves the new agent's world
// LOD for the death to build on demand) or with the boot agent (its own session: the world LOD was built at boot), and
// its shares: the on-demand build in the death frame's trigger call, and the staged builder's time and uploads
async function killcamEvent(S, change) {
    const pick = change ? await pickAgent(S, S.args.agent) : null;
    const p = await prepare(S, 'killcam');
    await settle(S);
    const what = !change ? 'boot agent ' + p.agent : pick.path === 'already active' ? S.args.agent + ' already active' : 'after a change to ' + S.args.agent;
    const ev = await runEvent(S, 'killcam', { agentChange: !!change }, `killcam (first, ${what})`, { maxFrames: 900 });
    ev.prepared = p;
    S.say(killcamShares(ev));
    return ev;
}
// V2.3: the killcam's shares line: where its world LOD came from, its trigger call (once: review round 2), and the
// staged builder's time and uploads over its frames
function killcamShares(ev) {
    const x = ev.extra || {}, w = ev.worst.cpu;
    const lod = x.worldLodBefore === null || x.worldLodBefore === undefined ? 'none (no V2.3 namespace)' : x.worldLodBuiltAtDeath ? 'built on demand in the death frame, inside its trigger call (frame +0)' : x.worldLodBefore ? 'built before the death' : 'not built';
    return `    shares: world LOD ${lod}; trigger call ${fmt(ev.callMs)} ms; ` +
        `staged builder ${fmt(ev.stagedMs)} ms and ${((ev.stagedBufferDataBytes || 0) / 1024).toFixed(0)} KB over the ${ev.frames.length} frames; worst cpu frame ${at(w).trim()}: ${fmt(w.v)} ms, staged builder ${fmt(w.staged)} ms of it` +
        (ev.stagedOver && ev.stagedOver.length ? `; frames over the staged budget plus one unit: ${ev.stagedOver.map((s) => offStr(s[0])).join(', ')}` : '');
}
async function sessionKillcam(S) { await killcamEvent(S, false); }
async function sessionMvp(S) {
    await pickAgent(S, S.args.agent);
    await S.page.evaluate(() => { tacticalDirector.setGameMode('match'); });
    // the Match's buy phase ends now, round 1 goes live
    await waitUntil(S.page, () => { if (matchMode.phase === 'buy') matchMode.phaseEndsAt = performance.now(); return matchMode.active && matchMode.phase === 'live'; }, null, 'match live', 10 * 60000);
    const p = await prepare(S, 'mvp');
    await settle(S);
    const ev = await runEvent(S, 'mvp', {}, 'mvp (first pose, round won)', { maxFrames: 300 });
    ev.prepared = p;
}
// V2.3 (review round 2): the showroom session's open and highlight rounds, as data (the unit test pins it). The head is
// one chain: the picker's open (the G key: a keydown task), then highlight round 1 straight after it, while the staged
// builder still holds unbuilt agents (design 2.5 builds a highlighted one in its frame): it fires at the frame after
// the open's window (the open's own first stage pass stays in the open's frames), with no settle, and its baseline is
// the frames before the picker opened. The open heads that chain whether or not it is probed: without 'open' it is
// reported as round 1's context, not counted, so round 1 is measured the same way (and, with --trace, the trace starts
// before the open). The rounds after it run settled, one event each (cached swaps). An empty head (previews or
// interrupts alone) opens the picker unmeasured.
function showroomPlan(args, probes, hasV23, order) {
    const wantOpen = probes.indexOf('open') >= 0, wantHl = !!hasV23 && probes.indexOf('highlights') >= 0;
    const round = (r) => ({ kind: 'highlights', a: { ids: order, round: r + 1, expectUnbuilt: r === 0 }, label: `highlights round ${r + 1} (29 frames, ${r === 0 ? 'unsettled' : 'settled'})`, opts: {} });
    const head = [];
    if (wantOpen || wantHl) head.push({ kind: 'open', a: wantOpen ? {} : { context: 'highlight round 1' }, label: wantOpen ? 'open (in-game picker, first)' : 'open (in-game picker, first; round 1\'s context)', opts: { mode: 'task' } });
    if (wantHl) head.push(round(0));
    const settled = [];
    if (wantHl) for (let r = 1; r < args.rounds; r++) settled.push(round(r));
    return { head, settled };
}
// V2.3 (review round 2): a session's viewport (the unit test pins it): the MVP session needs a view over 520x300, as the
// round card's pose cell is hidden below that (SCREENS' small-screen rule), so it boots at 640x360 then and says so
function sessionViewport(def, args) {
    const v = args.viewport;
    if (def.kind === 'mvp' && (v.width <= 520 || v.height <= 300)) return { viewport: { width: 640, height: 360 }, note: `booted at 640x360: at ${v.width}x${v.height} the round card's pose cell is hidden (SCREENS' small-screen rule), so no pose is drawn` };
    return { viewport: v, note: null };
}
async function sessionShowroom(S) {
    const P = S.def.probes, page = S.page;
    const hasV23 = S.info.hasV23;
    await prepare(S, 'open');
    await settle(S);
    const ORDER = hasV23 ? await page.evaluate(() => AGENT_ORDER.slice()) : null;
    const plan = showroomPlan(S.args, P, hasV23, ORDER);
    if (plan.head.length) await runEvents(S, plan.head);
    else await page.evaluate(() => { tacticalDirector.toggleAgentPicker(true); });
    if (!hasV23) return;
    for (const e of plan.settled) {
        await settle(S);
        await runEvents(S, [e]);
    }
    // a highlight for the previews: the agent shown, its intro played out (the stage back on its idle)
    const show = async (id) => {
        await page.evaluate((id) => { __hitch.pvc = null; tacticalDirector.inspectAgentInPicker(id); }, id);
        await waitUntil(page, () => { const s = V23.stage._state(); return s.clip === 'idle' && !s.preview; }, null, 'intro of ' + id, 5 * 60000);
        await waitFrames(page, 10, 'after the intro');
    };
    if (P.indexOf('previews') >= 0) {
        const list = S.args.previewAgents === 'all' ? ORDER : S.args.previewAgents;
        for (const id of list) {
            await show(id);
            for (const slot of SLOTS) {
                await runEvent(S, 'preview', { slot }, `preview ${id}.${slot}`);
                await waitUntil(page, () => !__hitch.previewRunning(), null, `preview ${id}.${slot} end`, 5 * 60000);
            }
        }
    }
    if (P.indexOf('interrupted') >= 0) {
        const n = S.args.interrupts, half = Math.ceil(n / 2);
        let slotI = 0;
        for (let i = 0; i < n; i++) {
            if (i === 0 || i === half) {
                await show(i === 0 ? 'sage' : 'omen');
                await page.evaluate((s) => __hitch.startPreview(s), SLOTS[slotI++ % 4]);
                await settle(S, 0);
            }
            const prev = SLOTS[(slotI - 1) % 4], slot = SLOTS[slotI++ % 4];
            await runEvent(S, 'interrupt', { slot }, `interrupted preview ${i + 1} (${slot})`, { when: 'previewHalf', restart: prev });
        }
    }
}

async function runSession(S, build) {
    const V = sessionViewport(S.def, S.args);
    if (V.note) S.notes.push(V.note);
    await bootSession(S, build, V.viewport);
    if (S.def.kind === 'casts') await sessionCasts(S);
    else if (S.def.kind === 'world') await sessionWorld(S);
    else if (S.def.kind === 'killcam') await sessionKillcam(S);
    else if (S.def.kind === 'mvp') await sessionMvp(S);
    else if (S.def.kind === 'showroom') await sessionShowroom(S);
    await waitFrames(S.page, 3, 'session end');
    S.summary = await S.page.evaluate(() => __hitch.summary());
    S.errors = S.g.errors.slice();
}

// ---- report --------------------------------------------------------------------------------------------------
function pad(s, n) { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); }
function lpad(s, n) { s = String(s); return s.length >= n ? s : ' '.repeat(n - s.length) + s; }
function fmt(v, d = 1) { return typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '-'; }
function sessionRecord(S) {
    return {
        name: S.name, run: S.run, kind: S.def.kind, def: S.def, viewport: S.viewport || null, notes: S.notes, launchAndBootMs: S.launchAndBootMs || null,
        startedAt: S.startedAt || null, durationS: S.durationS || null,
        bootPrograms: S.bootPrograms || null, info: S.info || null, agentPick: S.agentPick || null, summary: S.summary || null,
        errors: S.errors || (S.g ? S.g.errors.slice() : []), load: S.load || null, contaminated: !!S.contaminated, failed: S.failed || null,
        ok: !S.failed && !!S.summary && S.summary.stalls === 0 && S.summary.programs === S.summary.watermark && !(S.errors && S.errors.length) && !S.summary.hookErrors && !S.summary.overflow
    };
}
function makeReport(ctx, status) {
    const { args, build } = ctx;
    const events = ctx.sessions.flatMap((s) => s.events);
    // per event label over the runs (--repeat): how many runs it failed in
    const byLabel = {};
    for (const S of ctx.sessions) for (const e of S.events) {
        const b = byLabel[e.label] = byLabel[e.label] || { label: e.label, kind: e.kind, control: !!e.control, notCounted: e.control ? notCounted(e) : null, runs: 0, failed: 0, worstIvOverRule: null, worstCpuOverRule: null, traced: 0, threadOver: 0,
            tracedRuns: 0, loadedRuns: 0, failedLoaded: 0, failedTraced: 0, nearRuleFails: 0 };
        b.runs++;
        // V2.3: what each run was measured under: other jobs on the machine (its session flagged) and --trace (the
        // profiler's own cost)
        const loaded = !!S.contaminated, traced = !!e.trace;
        if (loaded) b.loadedRuns++;
        if (traced) b.tracedRuns++;
        if (!e.pass) { b.failed++; if (loaded) b.failedLoaded++; if (traced) b.failedTraced++; if (e.nearRule) b.nearRuleFails++; }
        // V2.3: --trace's main-thread CPU verdict, per run (informative: see --help)
        if (e.trace && e.trace.thread && !e.trace.thread.error) { b.traced++; if (!e.trace.thread.pass) b.threadOver++; }
        const ri = e.worst.iv.v !== null && e.rule.iv ? e.worst.iv.v / e.rule.iv : null, rc = e.worst.cpu.v !== null && e.rule.cpu ? e.worst.cpu.v / e.rule.cpu : null;
        if (ri !== null && (b.worstIvOverRule === null || ri > b.worstIvOverRule)) b.worstIvOverRule = +ri.toFixed(3);
        if (rc !== null && (b.worstCpuOverRule === null || rc > b.worstCpuOverRule)) b.worstCpuOverRule = +rc.toFixed(3);
    }
    for (const b of Object.values(byLabel)) Object.assign(b, verdictOf(b));
    const sess = ctx.sessions.map(sessionRecord);
    return {
        tool: 'tests/tools/hitch.js (V2.3 hitch probes, DESIGN.md 18)', status, startedAt: ctx.startedAt, updatedAt: new Date().toISOString(),
        build: { source: build.source, copy: build.copy, sha256: build.sha256, size: build.size, versionLabel: build.versionLabel, hasV23: build.hasV23 },
        viewport: args.viewport, options: { only: args.only, agents: args.agents, slots: args.slots, casts: args.casts, castInput: args.castInput, agent: args.agent, directAgent: args.directAgent,
            previewAgents: args.previewAgents, interrupts: args.interrupts, rounds: args.rounds, tail: args.tail, baseline: args.baseline, repeat: args.repeat, minHealth: args.minHealth, seed: args.seed, trace: args.trace },
        skippedProbes: ctx.skipped.map((p) => ({ probe: p, why: 'the build has no V2.3 namespace (no such event)' })),
        rule: 'every event frame at most max(2 x median, median + 12 ms) of the ' + args.baseline + ' recorded frames before the trigger (highlight round 1: before the picker opened), on the frame interval and on animate CPU (a task event\'s frame -1 with its trigger task\'s time added); the trigger frame (and a task event\'s frame -1) measured; first-use stalls 0; programs == watermark',
        frameBasis: 'iv: perfTelemetry frame interval following the frame (rAF timestamps); cpu: that frame\'s animate() CPU (perfTelemetry); the event\'s action runs inside animate right after gamepadController.poll, or as its own task before frame +0 (a task event: callMs, added to frame -1)',
        frameColumns: '[offset from the trigger, iv, cpu, callback wall ms, draw calls, gl.bufferData bytes, bufferSubData bytes, tags, the staged builder\'s gl.bufferData bytes (V2.3), its ms (V2.3), the trigger task\'s ms (a task event\'s frame -1), the staged builder\'s budget in the frame, its longest unit in the frame]',
        verdicts: 'byLabel[].verdict: pass; confirmed (failed in every one of at least 3 runs, none under load or traced); near the rule, not shown (every failing run failed on the frame figures alone, within ' + Math.round((NEAR_RULE - 1) * 100) + '% of the rule); reproducible, not confirmed (failed every run, but fewer than 3, or some under load or traced); intermittent; failed once, not confirmed',
        launcher: { kind: 'harness', note: 'headless SwiftShader (tests/harness.js LAUNCH_ARGS)' },
        machine: { cpus: os.cpus().length, node: process.version, loadAtStart: ctx.loadAtStart, loadAtEnd: ctx.loadAtEnd || null },
        contaminatedSessions: sess.filter((s) => s.contaminated).map((s) => s.name + '#' + s.run),
        totals: { sessions: sess.length, sessionsFailed: sess.filter((s) => !s.ok).length, events: events.filter((e) => !e.control).length, eventsFailed: events.filter((e) => !e.pass && !e.control).length,
            controls: events.filter((e) => e.control).length },
        byLabel: Object.values(byLabel), sessions: sess, events
    };
}
// V2.3: an event label's verdict over its runs (see the report's 'verdicts')
function verdictOf(b) {
    const reproducible = b.runs > 1 && b.failed === b.runs;
    const confirmed = reproducible && b.runs >= 3 && b.loadedRuns === 0 && b.tracedRuns === 0;
    // a control (the variant's respawn with a drawn kit) or a context event (V2.3) is reported, never counted
    const verdict = b.control ? (b.notCounted || 'control') + ', not counted' : b.failed === 0 ? 'pass' : confirmed ? 'confirmed' : b.nearRuleFails === b.failed ? 'near the rule, not shown'
        : reproducible ? 'reproducible, not confirmed' : b.runs === 1 ? 'failed once, not confirmed' : 'intermittent';
    return { reproducible, confirmed, verdict };
}
// V2.3: the exit decision: non-zero when the run stopped, no session ran, or any event or session failed
function exitCode(report, stopped) {
    const t = report.totals;
    return stopped || !t.sessions || t.eventsFailed || t.sessionsFailed ? 1 : 0;
}
// V2.3: written to a temporary file beside --out (created exclusively) and renamed over it; --out must be a regular file
// or not exist (parseArgs checks it, and so does every write)
function writeReport(args, report) {
    if (!args.out) return;
    const f = path.resolve(args.out);
    if (!outIsRegular(f)) throw new Error(`--out ${args.out} exists and is not a regular file`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = f + '.' + process.pid + '.tmp';
    if (fs.existsSync(tmp)) { if (!fs.lstatSync(tmp).isFile()) throw new Error(tmp + ' exists and is not a regular file'); fs.unlinkSync(tmp); }
    fs.writeFileSync(tmp, JSON.stringify(report, null, 1), { flag: 'wx' });
    fs.renameSync(tmp, f);
}
function printTable(report) {
    const head = [pad('event', 34), lpad('run', 3), lpad('load', 5), lpad('fr', 3), lpad('baseIv', 7), lpad('ruleIv', 7), lpad('worstIv', 8), lpad('@', 3), lpad('baseCpu', 7), lpad('ruleCpu', 7), lpad('worstCpu', 8), lpad('@', 3),
        lpad('stall', 5), lpad('prog/wm', 8), lpad('bufKB', 7), lpad('callMs', 7), '  result'].join(' ');
    console.log(head);
    for (const e of report.events) {
        console.log([pad(e.label.slice(0, 34), 34), lpad(e.run, 3), lpad(fmt(e.load1, 2), 5), lpad(e.frames.length, 3), lpad(fmt(e.base.iv), 7), lpad(fmt(e.rule.iv), 7), lpad(fmt(e.worst.iv.v), 8), lpad(e.worst.iv.at === null ? '-' : e.worst.iv.at, 3),
            lpad(fmt(e.base.cpu), 7), lpad(fmt(e.rule.cpu), 7), lpad(fmt(e.worst.cpu.v), 8), lpad(e.worst.cpu.at === null ? '-' : e.worst.cpu.at, 3), lpad(e.stalls, 5), lpad(e.programsMax + '/' + e.watermark, 8),
            lpad(fmt(e.bufferDataBytes / 1024), 7), lpad(fmt(e.callMs, 2), 7), '  ' + (e.control ? '(' + notCounted(e) + ', not counted) ' : '') + (e.pass ? 'pass' : 'FAIL: ' + e.fails.join('; '))].join(' '));
    }
    for (const e of report.events) for (const w of e.warnings || []) console.log(`WARNING ${e.label} (run ${e.run}): ${w}`);
    console.log('(fr: the event\'s frames; base: medians of the frames before the trigger; @: the worst frame\'s offset from the trigger; worstCpu: animate CPU, plus the trigger task for a task event\'s frame -1; bufKB: gl.bufferData in the event\'s frames, its own and the staged builder\'s; callMs: the trigger call itself, inside animate or (a task event) its own task)');
    for (const s of report.sessions) {
        const sm = s.summary;
        console.log(`session ${s.name}#${s.run} (${s.durationS} s): ${s.ok ? 'ok' : 'NOT ok'}${s.failed ? ' FAILED: ' + s.failed.split('\n')[0].slice(0, 200) : ''}` + (sm ? `, programs ${sm.programs}/${sm.watermark}, stalls ${sm.stalls}, page errors ${s.errors.length}, hook errors ${sm.hookErrors}` : '') +
            (s.load ? `, load ${s.load.before.loadavg[0]}${s.contaminated ? ' (other jobs running)' : ''}` : '') + (s.notes.length ? ' (' + s.notes.join('; ') + ')' : ''));
        for (const e of s.errors.slice(0, 5)) console.log('   page error: ' + String(e).slice(0, 200));
    }
    if (report.skippedProbes.length) console.log(`not run on this build (no V2.3 namespace): ${report.skippedProbes.map((p) => p.probe).join(', ')}`);
    // V2.3: every label that failed or went over the main-thread rule, with its verdict and what its runs were measured under
    for (const b of report.byLabel) if (b.failed || b.threadOver) console.log(`${b.label}: failed in ${b.failed} of ${b.runs} run(s): ${b.verdict}` +
        (b.failed ? ` (worst over its rule: iv x${fmt(b.worstIvOverRule, 2)}, cpu x${fmt(b.worstCpuOverRule, 2)}; failing runs under load ${b.failedLoaded}, traced ${b.failedTraced}, near the rule ${b.nearRuleFails})` : '') +
        (b.traced ? `; main-thread CPU over the rule in ${b.threadOver} of ${b.traced} traced runs` : ''));
    if (report.contaminatedSessions.length) console.log(`(other browsers or test jobs were running during sessions ${report.contaminatedSessions.join(', ')}: their frame figures carry that load)`);
    const t = report.totals;
    console.log(`${report.build.source} (${report.build.versionLabel || '?'}, sha256 ${report.build.sha256.slice(0, 12)}) at ${report.viewport.width}x${report.viewport.height}: ${t.events - t.eventsFailed}/${t.events} events pass, ${t.sessions - t.sessionsFailed}/${t.sessions} sessions ok; status ${report.status}`);
}

// ---- main ----------------------------------------------------------------------------------------------------
async function main() {
    let args;
    try { args = parseArgs(process.argv.slice(2)); }
    catch (e) { console.error('hitch.js: ' + e.message + ' (see --help)'); process.exit(2); }
    const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
    // V2.3: the plan first, from the source (nothing is copied when there is nothing to run): no session (a V2.2 build
    // asked only for V2.3-only probes) is an error, not '0/0 events pass'
    const plan = planSessions(args, fileInfo(args.buildFile));
    if (!plan.sessions.length) { console.error(`hitch.js: no session to run on ${rel(args.buildFile)}: ${plan.skipped.length ? plan.skipped.join(', ') + ' need the V2.3 namespace, which this build does not have' : '--only selects no probe'}`); process.exit(2); }
    const build = prepareBuild(args);
    if (planSessions(args, build).sessions.length !== plan.sessions.length) throw new Error('the build changed while it was copied');
    const ctx = { args, build, skipped: plan.skipped, sessions: [], startedAt: new Date().toISOString(), loadAtStart: foreignLoad() };
    say(`hitch probes on ${build.source} (${build.versionLabel || '?'}${build.hasV23 ? '' : ', no V2.3 namespace' + (plan.skipped.length ? ': ' + plan.skipped.join(', ') + ' not run' : '')}) at ${args.viewport.width}x${args.viewport.height}, ` +
        `${plan.sessions.length} session(s) x ${args.repeat}; copy in ${build.copy}`);
    let stopped = false;
    for (let run = 1; run <= args.repeat && !stopped; run++) {
        for (const def of plan.sessions) {
            const S = { name: def.name, def, run, args, events: [], notes: [], say, startedAt: new Date().toISOString() };
            const tS = Date.now();
            ctx.sessions.push(S);
            say(`session ${def.name} (run ${run}/${args.repeat})`);
            const before = await waitIdle(args, say);
            const during = { samples: 0, busy: 0, maxLoad1: 0, jobs: [] };
            const sampler = setInterval(() => {
                const L = foreignLoad();
                during.samples++; during.maxLoad1 = Math.max(during.maxLoad1, L.loadavg[0]);
                if (L.busy) { during.busy++; for (const j of L.jobs) if (during.jobs.length < 20 && !during.jobs.includes(j)) during.jobs.push(j); }
            }, 15000);
            try {
                if (before.refused) throw new Error(`refused: other jobs still running after ${before.waitedS} s (${describeLoad(before.load)}); --allow-load runs anyway`);
                const now = fileInfo(build.copy);
                if (now.sha256 !== build.sha256) throw new Error(`the copy ${build.copy} changed since start-up`);
                await runSession(S, build);
            } catch (e) {
                S.failed = String(e && e.stack || e).split('\n').slice(0, 6).join('\n');
                if (S.page) { try { S.summary = await S.page.evaluate(() => (window.__hitch ? __hitch.summary() : null)); } catch (e2) { /* the page is gone */ } }
                say(`  session ${def.name} FAILED: ${String(e && e.message || e).split('\n')[0]}`);
            }
            clearInterval(sampler);
            await harness.closeBrowser().catch(() => {});
            S.durationS = Math.round((Date.now() - tS) / 1000);
            const after = foreignLoad();
            S.load = { before: before.load, during, after, waitedS: before.waitedS };
            S.contaminated = !!(before.load.busy || during.busy || after.busy);
            S.page = null; S.g = S.g ? { errors: S.g.errors } : null;
            writeReport(args, makeReport(ctx, 'incomplete'));
            if (S.failed && !args.keepGoing) { stopped = true; break; }
        }
    }
    ctx.loadAtEnd = foreignLoad();
    const report = makeReport(ctx, stopped ? 'stopped' : 'complete');
    console.log('');
    printTable(report);
    writeReport(args, report);
    if (args.out) console.log('report: ' + path.resolve(args.out));
    process.exitCode = exitCode(report, stopped);
}

// the pure parts, for tests/hitch-tool.test.js (no browser); run as a command, the tool starts here
// V2.3: and the in-page parts (PRE_INIT, PAGE_LIB), which the test runs against a stub page in a vm context
// V2.3 (review round 2): and the session plans (showroomPlan, sessionViewport) and the killcam's shares line
module.exports = { parseArgs, planSessions, judge, rule, fileInfo, traceFrames, traceLine, traceProfile, profileWindow, makeReport, verdictOf, exitCode, writeReport, outIsRegular, eventLine,
    showroomPlan, sessionViewport, killcamShares, notCounted, PRE_INIT, PAGE_LIB, NEAR_RULE, ALL_PROBES, V23_ONLY, CAST_AIM };
if (require.main === module) {
    main().catch(async (e) => {
        console.error(e && e.stack || e);
        await harness.closeBrowser().catch(() => {});
        process.exit(1);
    });
}
