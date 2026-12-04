'use strict';
// V2.3 hitch-probe tool (tests/tools/hitch.js, design 18): its pure parts, with no browser (well under a second).
// The tool itself boots the game and measures the real requestAnimationFrame loop, so it is a command-line tool run on
// a quiet machine, not a test; this file pins what decides its verdicts:
//  - the rule: an event frame passes at most max(2 x median, median + 12 ms) of the frames before the trigger, on the
//    interval and on the animate CPU time, with no first-use stall and no program over the watermark;
//  - an event whose own precondition did not happen (a cast with no gesture, no new page, no killcam clip, no pose)
//    fails; a control event is reported but not counted; design 15's upload bound is a warning, not a verdict;
//  - the session plan, and the V2.2 baseline (a build without the V2.3 namespace runs only the cast, chunk, killcam and
//    showroom-open probes);
//  - no Node test pattern picks the tool up (CI's `npm test` is `node --test` in tests/).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const hitch = require('./tools/hitch.js');

const ARGS = { baseline: 60 };
// a result as the page's __hitch.result returns it: frames are [offset, interval, cpu, wall, draws, bufferData, bufferSubData, tags]
function result(over) {
    const frames = [[0, 34, 6, 6, 200, 0, 3000, 'cast'], [1, 36, 7, 7, 200, 0, 3000, 'motif'], [2, 33, 5, 5, 200, 0, 3000, '']];
    return Object.assign({ id: 1, kind: 'cast', args: { slot: 'c' }, mode: 'task', k0: 100, end: 102, err: null, notes: [], marks: [['motif', 101]],
        extra: { started: true }, callMs: 1, base: { n: 60, iv: 33.3, cpu: 5 }, frames, stalls: 0, programsMax: 150, watermark: 150, programsAtEnd: 150,
        bufferDataBytes: 0, bufferDataCalls: 0, uploadBytes: 9000 }, over || {});
}

test('the rule: max(2 x median, median + 12 ms)', () => {
    assert.equal(hitch.rule(5), 17);
    assert.equal(hitch.rule(12), 24);
    assert.equal(hitch.rule(33.3), 66.6);
    assert.equal(hitch.rule(null), null);
});

test('judge: every event frame within both rules, stalls 0, programs == watermark', () => {
    const ok = hitch.judge(result(), ARGS);
    assert.equal(ok.pass, true, ok.fails.join('; '));
    assert.deepEqual([ok.rule.iv, ok.rule.cpu], [66.6, 17]);
    assert.deepEqual([ok.worst.iv.v, ok.worst.iv.at, ok.worst.cpu.v, ok.worst.cpu.at], [36, 1, 7, 1]);
    // an interval over the rule in any of the event's frames (not only the trigger)
    const iv = hitch.judge(result({ frames: [[0, 34, 6, 6, 200, 0, 0, ''], [1, 70, 6, 6, 200, 0, 0, ''], [2, 33, 5, 5, 200, 0, 0, '']] }), ARGS);
    assert.equal(iv.pass, false);
    assert.match(iv.fails.join(), /interval 70\.0 ms at \+1 over 66\.6/);
    assert.deepEqual(iv.framesOver, [1]);
    // the animate CPU on its own rule (a 3 ms base: max(6, 15) = 15)
    const cpu = hitch.judge(result({ base: { n: 60, iv: 33.3, cpu: 3 }, frames: [[0, 34, 15.5, 16, 200, 0, 0, '']] }), ARGS);
    assert.equal(cpu.pass, false);
    assert.match(cpu.fails.join(), /animate CPU 15\.5 ms at \+0 over 15\.0/);
    // the frame before a task event's first frame (offset -1: its interval holds the task) counts too
    const pre = hitch.judge(result({ frames: [[-1, 80, 4, 4, 200, 0, 0, ''], [0, 34, 6, 6, 200, 0, 0, 'cast']] }), ARGS);
    assert.equal(pre.pass, false);
    assert.equal(pre.worst.iv.at, -1);
    assert.equal(hitch.judge(result({ stalls: 1 }), ARGS).pass, false, 'a first-use stall fails');
    assert.equal(hitch.judge(result({ programsMax: 151, programsAtEnd: 151 }), ARGS).pass, false, 'a program over the watermark fails');
    assert.equal(hitch.judge(result({ base: { n: 12, iv: 33, cpu: 5 } }), ARGS).pass, false, 'a short baseline fails');
    assert.equal(hitch.judge(result({ frames: [[0, null, null, 5, 200, 0, 0, '']] }), ARGS).pass, false, 'no measured frame fails');
});

test('judge: the event must have happened; a control is not counted; uploads warn', () => {
    const cases = [
        ['cast', { started: false }, /the cast did not start/],
        ['cast', { started: true }, /no gesture/, ['no gesture: castFX.active was cleared in the cast\'s first frame']],
        ['chunk', { pageCreated: 0 }, /no new page/],
        ['variant', { agent: 'gekko' }, /assigned gekko/],
        ['killcam', {}, /no killcam clip/],
        ['mvp', {}, /no MVP pose/],
        ['open', { open: false }, /did not open/],
        ['preview', { ok: false }, /did not start/],
        ['interrupt', { ok: true, interrupted: 0 }, /no preview was interrupted/]
    ];
    for (const [kind, extra, re, notes] of cases) {
        const r = hitch.judge(result({ kind, extra, marks: [], notes: notes || [], args: kind === 'variant' ? { target: 'sage' } : {} }), ARGS);
        assert.equal(r.pass, false, kind);
        assert.match(r.fails.join('; '), re, kind);
    }
    assert.equal(hitch.judge(result({ kind: 'killcam', extra: {}, marks: [['clip', 104]] }), ARGS).pass, true);
    const ctl = hitch.judge(result({ kind: 'respawn', extra: {} }), ARGS);
    assert.equal(ctl.control, true, 'the variant\'s respawn is a control');
    const up = hitch.judge(result({ bufferDataBytes: 400 * 1024, frames: [[0, 34, 6, 6, 200, 300 * 1024, 0, ''], [1, 34, 6, 6, 200, 100 * 1024, 0, '']] }), ARGS);
    assert.equal(up.pass, true, 'design 15\'s upload bound does not decide the verdict');
    assert.match(up.warnings.join(), /400 KB .*at most 256 KB per event.*largest frame 300 KB at \+0/);
    const od = hitch.judge(result({ kind: 'killcam', marks: [['clip', 104]], extra: { worldLodBuiltAtDeath: true }, bufferDataBytes: 400 * 1024 }), ARGS);
    assert.deepEqual(od.warnings, [], 'an on-demand figure build may upload 512 KB');
});

test('the session plan: a fresh boot per cast; V2.2 runs the baseline probes only', () => {
    const v23 = hitch.parseArgs([]);
    const p = hitch.planSessions(v23, { hasV23: true });
    assert.deepEqual(p.sessions.map((s) => s.name), ['cast sage.c', 'cast sage.q', 'cast sage.e', 'cast sage.x', 'cast omen.c', 'cast omen.q', 'cast omen.e', 'cast omen.x', 'world', 'mvp', 'showroom']);
    assert.deepEqual(p.sessions.find((s) => s.name === 'world').probes, ['chunk', 'variant', 'killcam']);
    assert.deepEqual(p.sessions.find((s) => s.name === 'showroom').probes, ['open', 'highlights', 'previews', 'interrupted']);
    assert.deepEqual(p.skipped, []);
    const v22 = hitch.planSessions(hitch.parseArgs(['--build', '(V2.2) valorant-fps.html']), { hasV23: false });
    assert.deepEqual(v22.skipped, ['variant', 'mvp', 'highlights', 'previews', 'interrupted']);
    assert.deepEqual(v22.sessions.map((s) => s.name), ['cast sage.c', 'cast sage.q', 'cast sage.e', 'cast sage.x', 'cast omen.c', 'cast omen.q', 'cast omen.e', 'cast omen.x', 'world', 'showroom']);
    assert.deepEqual(v22.sessions.find((s) => s.name === 'world').probes, ['chunk', 'killcam']);
    assert.deepEqual(v22.sessions.find((s) => s.name === 'showroom').probes, ['open']);
    const shared = hitch.planSessions(hitch.parseArgs(['--casts', 'shared', '--only', 'casts']), { hasV23: true });
    assert.deepEqual(shared.sessions.map((s) => [s.name, s.slots.join('')]), [['casts sage.cqex', 'cqex'], ['casts omen.cqex', 'cqex']]);
    assert.deepEqual(Object.keys(hitch.CAST_AIM).sort(), ['omen.c', 'omen.e', 'omen.q', 'omen.x', 'sage.c', 'sage.e', 'sage.q', 'sage.x'], 'every pilot cast has the bench route\'s aim');
});

test('options: defaults, sizes, and refusals', () => {
    const d = hitch.parseArgs([]);
    assert.deepEqual([d.viewport, d.baseline, d.tail, d.repeat, d.castInput, d.casts, d.interrupts, d.rounds, d.previewAgents], [{ width: 480, height: 270 }, 60, 2, 1, 'key', 'fresh', 30, 3, 'all']);
    assert.deepEqual(hitch.parseArgs(['--res']).viewport, { width: 960, height: 540 });
    assert.deepEqual(hitch.parseArgs(['--viewport', '640x360']).viewport, { width: 640, height: 360 });
    assert.throws(() => hitch.parseArgs(['--only', 'bogus']), /unknown probe bogus/);
    assert.throws(() => hitch.parseArgs(['--slots', 'z']), /--slots/);
    assert.throws(() => hitch.parseArgs(['--cast-input', 'mouse']), /--cast-input key\|pad/);
    assert.throws(() => hitch.parseArgs(['--build', 'no-such-build.html']), /build not found/);
    assert.throws(() => hitch.parseArgs(['--frobnicate']), /unknown option/);
});

test('the builds: the V2.3 namespace is found in V2.3, not in V2.2', () => {
    const root = path.resolve(__dirname, '..');
    assert.equal(hitch.fileInfo(path.join(root, '(V2.3) valorant-fps.html')).hasV23, true);
    assert.equal(hitch.fileInfo(path.join(root, '(V2.2) valorant-fps.html')).hasV23, false);
});

test('no Node test pattern matches the tools (CI runs node --test in tests/)', () => {
    // Node 22's default patterns (doc: test runner, "Running tests from the command line")
    const PATTERNS = [/\.test\.[cm]?js$/, /-test\.[cm]?js$/, /_test\.[cm]?js$/, /(^|\/)test-[^/]*\.[cm]?js$/, /(^|\/)test\.[cm]?js$/, /(^|\/)test\/.*\.[cm]?js$/];
    const tools = fs.readdirSync(path.join(__dirname, 'tools')).filter((f) => /\.[cm]?js$/.test(f)).map((f) => 'tools/' + f);
    assert.ok(tools.includes('tools/hitch.js') && tools.includes('tools/bench.js'));
    assert.deepEqual(tools.filter((f) => PATTERNS.some((p) => p.test(f))), [], 'no tool is a test file');
    assert.ok(PATTERNS.some((p) => p.test('hitch-tool.test.js')), 'this file is one');
});

test('the files `node --test` runs in tests/ (its own default pattern, expanded): this file, not the tools', () => {
    // V2.3: the list node --test itself would build (Node 22 has no --list): its runner's kDefaultPattern, globbed from
    // tests/ with node_modules left out, as createTestFileList does. That pattern is internal (--expose-internals); a
    // Node without it reports why and the documented patterns above still decide
    const { execFileSync } = require('child_process');
    const script = "const u = require('internal/test_runner/utils'); const fs = require('fs');" +
        "process.stdout.write(JSON.stringify({ pattern: u.kDefaultPattern, files: fs.globSync(u.kDefaultPattern, { exclude: (n) => n === 'node_modules' }) }));";
    let got = null, why = null;
    try { got = JSON.parse(execFileSync(process.execPath, ['--expose-internals', '-e', script], { cwd: __dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })); }
    catch (e) { why = String(e && e.message || e).split('\n')[0]; }
    if (!got) { console.log('node --test pattern not readable on ' + process.version + ': ' + why); return; }
    const files = got.files.map((f) => f.split(path.sep).join('/'));
    assert.ok(files.includes('hitch-tool.test.js'), got.pattern + ' finds this file');
    assert.ok(files.includes('v23-static.test.js'), got.pattern + ' finds the static test');
    assert.deepEqual(files.filter((f) => f.startsWith('tools/')), [], 'no file under tests/tools/ is run by node --test (' + got.pattern + ')');
});
