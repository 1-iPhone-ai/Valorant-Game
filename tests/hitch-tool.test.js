'use strict';
// V2.3 hitch-probe tool (tests/tools/hitch.js, design 18): its parts, with no browser (a few seconds).
// The tool itself boots the game and measures the real requestAnimationFrame loop, so it is a command-line tool run on
// a quiet machine, not a test; this file pins what decides its verdicts:
//  - the rule: an event frame passes at most max(2 x median, median + 12 ms) of the frames before the trigger, on the
//    interval and on the animate CPU time (a task event's frame -1 with its trigger task's time added), with its
//    trigger frame measured, no first-use stall and no program over the watermark;
//  - an event whose own precondition did not happen (a cast with no gesture, no new page or one not drawn, no killcam
//    clip, no pose, highlights not one per frame, a round 1 with nothing unbuilt) fails; a control event is reported
//    but not counted; design 15's upload bounds (the whole window and single frames) and design 2.5's staged budget are
//    warnings, not verdicts;
//  - the in-page measurement core (PRE_INIT and PAGE_LIB, run in a vm context against a stub page with perfTelemetry's
//    own pairing): each row's interval and CPU, the baseline window, a task event's frame -1 and its task time, the
//    chain (highlight round 1 straight after the open, its baseline before the chain), the staged builder's columns,
//    isDone and the cast's start shift;
//  - the report: per-label verdicts over runs, the totals and the exit decision; the options' refusals;
//  - the session plan, and the V2.2 baseline (a build without the V2.3 namespace runs only the cast, chunk, killcam and
//    showroom-open probes);
//  - no Node test pattern picks the tool up (CI's `npm test` is `node --test` in tests/).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const hitch = require('./tools/hitch.js');

const ARGS = { baseline: 60 };
// a result as the page's __hitch.result returns it: frames are [offset, interval, cpu, wall, draws, bufferData, bufferSubData, tags]
function result(over) {
    const frames = [[0, 34, 6, 6, 200, 0, 3000, 'cast'], [1, 36, 7, 7, 200, 0, 3000, 'motif'], [2, 33, 5, 5, 200, 0, 3000, '']];
    return Object.assign({ id: 1, kind: 'cast', args: { slot: 'c' }, mode: 'animate', k0: 100, end: 102, err: null, notes: [], marks: [['motif', 101]],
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
    const pre = hitch.judge(result({ mode: 'task', frames: [[-1, 80, 4, 4, 200, 0, 0, ''], [0, 34, 6, 6, 200, 0, 0, 'cast']] }), ARGS);
    assert.equal(pre.pass, false);
    assert.equal(pre.worst.iv.at, -1);
    // V2.3: and its trigger task's time (column 10) is added to that frame's animate CPU: 4 + 14 = 18 over max(10, 17)
    const task = hitch.judge(result({ mode: 'task', frames: [[-1, 34, 4, 4, 200, 0, 0, '', 0, 0, 14], [0, 34, 6, 6, 200, 0, 0, 'cast', 0, 0, 0]] }), ARGS);
    assert.equal(task.pass, false, 'a slow trigger task fails its event');
    assert.deepEqual([task.worst.cpu.v, task.worst.cpu.at, task.worst.cpu.task, task.worst.cpu.animate], [18, -1, 14, 4]);
    assert.match(task.fails.join(), /animate CPU 18\.0 ms at -1 \(with the trigger task's 14\.0 ms\) over 17\.0/);
    assert.equal(hitch.judge(result({ mode: 'task', frames: [[-1, 34, 4, 4, 200, 0, 0, '', 0, 0, 12], [0, 34, 6, 6, 200, 0, 0, 'cast']] }), ARGS).pass, true, '4 + 12 = 16 is within 17');
    // V2.3: the trigger frame (and a task event's frame -1) must be measured; any other unmeasured frame is a warning
    const noT = hitch.judge(result({ frames: [[0, null, null, 5, 200, 0, 0, 'cast'], [1, 34, 6, 6, 200, 0, 0, '']] }), ARGS);
    assert.match(noT.fails.join(), /frame \+0 has no perfTelemetry record/);
    const noPre = hitch.judge(result({ mode: 'task', frames: [[-1, null, null, 4, 200, 0, 0, ''], [0, 34, 6, 6, 200, 0, 0, 'cast']] }), ARGS);
    assert.match(noPre.fails.join(), /frame -1 has no perfTelemetry record/);
    assert.match(hitch.judge(result({ mode: 'task', frames: [[0, 34, 6, 6, 200, 0, 0, 'cast']] }), ARGS).fails.join(), /frame -1 has no perfTelemetry record/, 'a task event without its frame -1 row');
    const gap = hitch.judge(result({ frames: [[0, 34, 6, 6, 200, 0, 0, 'cast'], [1, null, null, 6, 200, 0, 0, ''], [2, 33, 5, 5, 200, 0, 0, '']] }), ARGS);
    assert.equal(gap.pass, true);
    assert.deepEqual([gap.missingFrames, gap.missingAt], [1, [1]]);
    assert.match(gap.warnings.join(), /1 event frame\(s\) without a perfTelemetry record \(at \+1\)/);
    assert.equal(hitch.judge(result({ stalls: 1 }), ARGS).pass, false, 'a first-use stall fails');
    assert.equal(hitch.judge(result({ programsMax: 151, programsAtEnd: 151 }), ARGS).pass, false, 'a program over the watermark fails');
    assert.equal(hitch.judge(result({ base: { n: 12, iv: 33, cpu: 5 } }), ARGS).pass, false, 'a short baseline fails');
    const none = hitch.judge(result({ frames: [[0, null, null, 5, 200, 0, 0, '']] }), ARGS);
    assert.equal(none.pass, false, 'no measured frame fails');
    assert.deepEqual(none.fails, ['no measured frame']);
});

test('judge: the event must have happened; a control is not counted; uploads warn', () => {
    const cases = [
        ['cast', { started: false }, /the cast did not start/],
        ['cast', { started: true }, /no gesture/, ['no gesture: castFX.active was cleared in the cast\'s first frame']],
        ['chunk', { pageCreated: 0 }, /no new page/],
        ['chunk', { pageCreated: 1, drawn: false }, /not drawn in the trigger frame/],
        ['highlights', { consecutive: false, unbuiltAtStart: ['jett'] }, /not on consecutive frames/],
        ['highlights', { consecutive: true, unbuiltAtStart: [], queueAtStart: 0 }, /no agent was left unbuilt at the round's start \(staged queue 0\)/],
        ['variant', { agent: 'gekko' }, /assigned gekko/],
        ['killcam', {}, /no killcam clip/],
        ['mvp', {}, /no MVP pose/],
        ['open', { open: false }, /did not open/],
        ['preview', { ok: false }, /did not start/],
        ['interrupt', { ok: true, interrupted: 0 }, /no preview was interrupted/]
    ];
    for (const [kind, extra, re, notes] of cases) {
        const r = hitch.judge(result({ kind, extra, marks: [], notes: notes || [], args: kind === 'variant' ? { target: 'sage' } : kind === 'highlights' ? { round: 1, expectUnbuilt: true } : {} }), ARGS);
        assert.equal(r.pass, false, kind);
        assert.match(r.fails.join('; '), re, kind);
    }
    assert.equal(hitch.judge(result({ kind: 'killcam', extra: {}, marks: [['clip', 104]] }), ARGS).pass, true);
    assert.equal(hitch.judge(result({ kind: 'chunk', extra: { pageCreated: 1, drawn: true } }), ARGS).pass, true);
    assert.equal(hitch.judge(result({ kind: 'highlights', args: { round: 2 }, extra: { consecutive: true, unbuiltAtStart: [] } }), ARGS).pass, true, 'a settled round may find everything built');
    const ctl = hitch.judge(result({ kind: 'respawn', extra: {} }), ARGS);
    assert.equal(ctl.control, true, 'the variant\'s respawn is a control');
    const up = hitch.judge(result({ bufferDataBytes: 400 * 1024, frames: [[0, 34, 6, 6, 200, 300 * 1024, 0, ''], [1, 34, 6, 6, 200, 100 * 1024, 0, '']] }), ARGS);
    assert.equal(up.pass, true, 'design 15\'s upload bound does not decide the verdict');
    assert.match(up.warnings[0], /gl\.bufferData 400 KB in the event's frames, own 400 KB and staged builder 0 KB \(design 15: at most 256 KB per event\)/);
    assert.match(up.warnings[1], /over design 15's bound in 1 frame\(s\): \+0 300 KB \(own 300, staged builder 0; at most 256\)/);
    assert.deepEqual(up.maxFrameBufferData, { bytes: 300 * 1024, own: 300 * 1024, staged: 0, at: 0 });
    const od = hitch.judge(result({ kind: 'killcam', marks: [['clip', 104]], extra: { worldLodBuiltAtDeath: true }, bufferDataBytes: 400 * 1024 }), ARGS);
    assert.deepEqual(od.warnings, [], 'an on-demand figure build may upload 512 KB');
    // V2.3: the staged builder's uploads count toward design 15's bounds (it does not exempt them), the own share shown
    // apart: 873 KB over the on-demand 512, and the staged builder's 573 KB frame over 256 (the on-demand frame +0's
    // own 300 KB build is held to 512)
    const st = hitch.judge(result({ kind: 'killcam', marks: [['clip', 104]], extra: { worldLodBuiltAtDeath: true, onDemandFrames: [0] }, bufferDataBytes: 873 * 1024, stagedBufferDataBytes: 573 * 1024,
        frames: [[0, 34, 6, 6, 200, 300 * 1024, 0, 'killcam', 0, 0], [1, 34, 6, 6, 200, 573 * 1024, 0, '', 573 * 1024, 2.5]] }), ARGS);
    assert.match(st.warnings[0], /873 KB in the event's frames, own 300 KB and staged builder 573 KB \(design 15: at most 512 KB per event with an on-demand build\)/);
    assert.match(st.warnings[1], /in 1 frame\(s\): \+1 573 KB \(own 0, staged builder 573; at most 256\)$/);
    assert.equal(st.warnings.length, 2);
    // V2.3: the staged builder's time over design 2.5's budget plus one unit (2 x budget), with its longest unit
    const sb = hitch.judge(result({ frames: [[0, 34, 6, 6, 200, 0, 0, '', 0, 5.9, 0, 3, 3.2], [1, 34, 16, 16, 200, 0, 0, '', 0, 12.1, 0, 3, 9.4], [2, 34, 6, 6, 200, 0, 0, '', 0, 0, 0, null, null]] }), ARGS);
    assert.deepEqual(sb.stagedOver, [[1, 12.1, 3, 9.4]], '5.9 ms is within 2 x 3 ms, 12.1 ms is not');
    assert.match(sb.warnings.join(), /staged builder over design 2\.5's budget plus one unit \(2 x budget\) in 1 frame\(s\): \+1 12\.1 ms \(budget 3\.0, longest unit 9\.4\)/);
    assert.deepEqual([sb.worst.cpu.at, sb.worst.cpu.staged], [1, 12.1], 'the worst frame carries its staged share');
});

test('judge: near the rule (a failure on the frame figures alone, within 15% of the rule)', () => {
    const near = hitch.judge(result({ base: { n: 60, iv: 33.3, cpu: 5 }, frames: [[0, 34, 19.5, 19.5, 200, 0, 0, '']] }), ARGS);
    assert.deepEqual([near.pass, near.nearRule, near.margin], [false, true, 1.147]);
    const far = hitch.judge(result({ base: { n: 60, iv: 33.3, cpu: 5 }, frames: [[0, 34, 19.6, 19.6, 200, 0, 0, '']] }), ARGS);
    assert.deepEqual([far.pass, far.nearRule], [false, false], '19.6 / 17 is over 1.15');
    const other = hitch.judge(result({ stalls: 1, frames: [[0, 34, 17.5, 17.5, 200, 0, 0, '']] }), ARGS);
    assert.equal(other.nearRule, false, 'a stall is not a margin');
    assert.equal(hitch.judge(result(), ARGS).nearRule, false, 'a pass is not near the rule');
});

test('--trace: each event frame\'s span, GC and the functions its time went to (a synthetic trace)', () => {
    // V2.3: two callbacks (k 100 and 101, marked hitch:<k>) and a task between them; V8's profile of the main thread
    // (tid 7, chunks on another thread joined by id) samples every 1 ms: the task in a click handler, then frame +0 in
    // a V2.3 build function under animate, with 2 ms of garbage collection
    const url = 'file:///x/(V2.3)%20valorant-fps.html', T0 = 1e6;
    const node = (id, parent, functionName, lineNumber) => ({ id, parent, callFrame: functionName === '(root)' || functionName === '(garbage collector)' ? { functionName, scriptId: 0 } : { functionName, url, lineNumber, columnNumber: 0 } });
    const nodes = [node(1, undefined, '(root)'), node(2, 1, 'animate', 71744), node(3, 2, 'buildShow', 40000), node(4, 1, 'onClick', 18000), node(5, 1, '(garbage collector)')];
    const samples = [], deltas = [];
    let last = T0;
    const at = (t, id) => { samples.push(id); deltas.push(t - last); last = t; };
    for (let t = T0 + 20000; t < T0 + 25000; t += 1000) at(t, 4);   // the task: 5 ms
    for (let t = T0 + 100000; t < T0 + 110000; t += 1000) at(t, t < T0 + 104000 ? 2 : t < T0 + 108000 ? 3 : 5);   // frame +0: 10 ms
    at(T0 + 200000, 2);
    const ev = (name, ts, extra) => Object.assign({ name, ts, pid: 1, tid: 7, ph: 'X' }, extra);
    const events = [
        ev('Profile', T0, { ph: 'P', id: '0x1', args: { data: { startTime: T0 } } }),
        ev('ProfileChunk', T0 + 1, { ph: 'P', id: '0x1', tid: 9, args: { data: { cpuProfile: { nodes, samples }, timeDeltas: deltas } } }),
        ev('FireAnimationFrame', T0, { dur: 6000, tdur: 5000 }), ev('TimeStamp', T0 + 10, { ph: 'I', args: { data: { message: 'hitch:99' } } }),
        ev('FireAnimationFrame', T0 + 100000, { dur: 10000, tdur: 9000 }), ev('TimeStamp', T0 + 100010, { ph: 'I', args: { data: { message: 'hitch:100' } } }),
        ev('MinorGC', T0 + 108000, { dur: 2000 })
    ];
    const r = { k0: 100, mode: 'task', frames: [[-1, 50, 6, 6, 0, 0, 0, ''], [0, 50, 10, 10, 0, 0, 0, 'open']], worst: { cpu: { at: 0, v: 10 }, iv: { at: -1, v: 50 } }, framesOver: [0] };
    const t = hitch.traceFrames(events, r);
    assert.deepEqual(t.frames, [[-1, 6, 5, 0], [0, 10, 9, 2]]);
    const f0 = t.profile.frames.find((f) => f.at === 0);
    assert.equal(f0.sampledMs, 10);
    assert.deepEqual(f0.self, [['animate:71745', 4], ['buildShow:40001', 4], ['(garbage collector)', 2]]);
    assert.deepEqual(f0.inclusive.slice(0, 2), [['animate:71745', 8], ['buildShow:40001', 4]], 'inclusive time counts the callee in its callers');
    assert.ok(t.profile.frames.find((f) => f.at === -1), 'the worst interval frame is attributed too');
    assert.equal(t.profile.task.wallMs, 94);
    assert.deepEqual(t.profile.task.self, [['onClick:18001', 5]], 'a task event\'s own task, between the two callbacks');
    // time with no sample (the thread off the CPU), with the stacks on both sides; none inside the busy frame
    assert.deepEqual(f0.gaps, []);
    assert.deepEqual(t.profile.task.gaps, [[76, 'onClick:18001', '(window end)'], [14, '(window start)', 'onClick:18001']]);
    assert.equal(t.profile.task.gapMs, 90);
    assert.deepEqual(hitch.traceFrames([], r), { error: 'no callback marks in the trace' });
    assert.deepEqual(hitch.traceFrames(events.filter((e) => !/^Profile/.test(e.name)), r).profile, { error: 'no CPU profile in the trace' });
});

test('--trace: the main-thread CPU verdict (traced baseline median, the same rule)', () => {
    // V2.3: 12 traced baseline frames (k 88..99) at 5 ms of thread time, then the event: +0 at 16 ms (within max(10, 17)),
    // +1 at 40 ms wall but 6 ms on the thread (descheduled: within), +2 at 18 ms on the thread (over)
    const events = [];
    const frame = (k, ts, dur, tdur) => { events.push({ name: 'FireAnimationFrame', ph: 'X', pid: 1, tid: 7, ts, dur, tdur }, { name: 'TimeStamp', ph: 'I', pid: 1, tid: 7, ts: ts + 1, args: { data: { message: 'hitch:' + k } } }); };
    for (let k = 88; k < 100; k++) frame(k, k * 1e5, 6000, 5000);
    frame(100, 100e5, 17000, 16000); frame(101, 101e5, 40000, 6000); frame(102, 102e5, 19000, 18000);
    const r = { k0: 100, mode: 'animate', base: { n: 12, iv: 50, cpu: 6, from: -12 }, frames: [[0, 50, 17, 17, 0, 0, 0, ''], [1, 50, 40, 40, 0, 0, 0, ''], [2, 50, 19, 19, 0, 0, 0, '']], worst: { cpu: { at: 1, v: 40 }, iv: { at: 0, v: 50 } }, framesOver: [1, 2] };
    const t = hitch.traceFrames(events, r);
    assert.deepEqual([t.thread.n, t.thread.base, t.thread.rule, t.thread.worst, t.thread.over, t.thread.pass], [12, 5, 17, { v: 18, at: 2 }, [2], false]);
    const short = hitch.traceFrames(events.slice(16), r);
    assert.match(short.thread.error, /holds 4 baseline frames/, 'too short a traced baseline gives no verdict');
    // the rule's 2 x median side: a 30 ms traced baseline gives max(60, 42) = 60, so a 50 ms frame is within it
    const slow = [];
    const sf = (k, ts, tdur) => { slow.push({ name: 'FireAnimationFrame', ph: 'X', pid: 1, tid: 7, ts, dur: tdur * 1000 + 500, tdur: tdur * 1000 }, { name: 'TimeStamp', ph: 'I', pid: 1, tid: 7, ts: ts + 1, args: { data: { message: 'hitch:' + k } } }); };
    for (let k = 88; k < 100; k++) sf(k, k * 1e5, 30);
    sf(100, 100e5, 50);
    const ts = hitch.traceFrames(slow, { k0: 100, mode: 'animate', base: { n: 12, iv: 50, cpu: 30, from: -12 }, frames: [[0, 50, 50, 50, 0, 0, 0, '']], worst: { cpu: { at: 0, v: 50 }, iv: { at: 0, v: 50 } }, framesOver: [] });
    assert.deepEqual([ts.thread.base, ts.thread.rule, ts.thread.pass], [30, 60, true]);
    // the frame over the thread rule is profiled even when perfTelemetry's verdict names another, and it is the one shown
    const url = 'file:///x/(V2.3)%20valorant-fps.html', samples = [], deltas = [];
    let last = 102e5;
    for (let t = 102e5 + 500; t < 102e5 + 18500; t += 1000) { samples.push(t < 102e5 + 12000 ? 3 : 2); deltas.push(t - last); last = t; }
    const nodes = [{ id: 1, callFrame: { functionName: '(root)', scriptId: 0 } }, { id: 2, parent: 1, callFrame: { functionName: 'animate', url, lineNumber: 71744 } }, { id: 3, parent: 2, callFrame: { functionName: 'roundMvp', url, lineNumber: 64278 } }];
    events.push({ name: 'Profile', ph: 'P', pid: 1, tid: 7, id: '0x2', ts: 102e5, args: { data: { startTime: 102e5 } } }, { name: 'ProfileChunk', ph: 'P', pid: 1, tid: 9, id: '0x2', ts: 102e5 + 1, args: { data: { cpuProfile: { nodes, samples }, timeDeltas: deltas } } });
    const r1 = Object.assign({}, r, { framesOver: [1] });
    const tp = hitch.traceFrames(events, r1);
    assert.deepEqual(tp.profile.frames.map((f) => f.at), [0, 1, 2], 'the thread verdict\'s worst frame (+2) is profiled with the judged ones');
    const line = hitch.traceLine(Object.assign({}, r1, { trace: tp }));
    assert.match(line, /OVER at 2;/);
    assert.match(line, /frame \+2: sampled 18.0 ms; inclusive: roundMvp:64279 12.0\n\s+self: roundMvp:64279 12.0, animate:71745 6.0/, 'the profile shown is the over frame\'s');
});

test('the session plan: a fresh boot per cast; V2.2 runs the baseline probes only', () => {
    const v23 = hitch.parseArgs([]);
    const p = hitch.planSessions(v23, { hasV23: true });
    // V2.3: the killcam twice: in the world session after an agent change, and in its own session with the boot agent
    assert.deepEqual(p.sessions.map((s) => s.name), ['cast sage.c', 'cast sage.q', 'cast sage.e', 'cast sage.x', 'cast omen.c', 'cast omen.q', 'cast omen.e', 'cast omen.x', 'world', 'killcam boot agent', 'mvp', 'showroom']);
    assert.deepEqual(p.sessions.find((s) => s.name === 'world').probes, ['chunk', 'variant', 'killcam']);
    assert.equal(p.sessions.find((s) => s.name === 'killcam boot agent').kind, 'killcam');
    assert.deepEqual(p.sessions.find((s) => s.name === 'showroom').probes, ['open', 'highlights', 'previews', 'interrupted']);
    assert.deepEqual(p.skipped, []);
    const v22 = hitch.planSessions(hitch.parseArgs(['--build', '(V2.2) valorant-fps.html']), { hasV23: false });
    assert.deepEqual(v22.skipped, ['variant', 'mvp', 'highlights', 'previews', 'interrupted']);
    assert.deepEqual(v22.sessions.map((s) => s.name), ['cast sage.c', 'cast sage.q', 'cast sage.e', 'cast sage.x', 'cast omen.c', 'cast omen.q', 'cast omen.e', 'cast omen.x', 'world', 'killcam boot agent', 'showroom']);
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
    // V2.3: numbers are checked (a NaN once ran 0 interrupts, or failed every event with an empty baseline)
    for (const [o, v, re] of [['--interrupts', 'abc', /--interrupts needs an integer, not 'abc'/], ['--baseline', 'x', /--baseline needs an integer/], ['--baseline', '5', /at least 10, not 5/],
        ['--tail', '-1', /at least 0/], ['--rounds', '0', /at least 1/], ['--repeat', '2.5', /needs an integer/], ['--min-health', '', /needs an integer/], ['--seed', 'seed', /needs an integer/],
        ['--wait-idle', 'soon', /needs a number/], ['--viewport', '0x270', /--viewport WxH/]]) assert.throws(() => hitch.parseArgs([o, v]), re, o + ' ' + v);
    assert.deepEqual([hitch.parseArgs(['--interrupts', '4']).interrupts, hitch.parseArgs(['--tail', '0']).tail, hitch.parseArgs(['--seed', '0']).seed, hitch.parseArgs(['--wait-idle', '0.5']).waitIdle], [4, 0, 0, 0.5]);
    // V2.3: --out must be a regular file or not exist (a device, a folder or a link would be replaced by the rename)
    assert.throws(() => hitch.parseArgs(['--out', os.devNull]), /exists and is not a regular file/);
    assert.throws(() => hitch.parseArgs(['--out', os.tmpdir()]), /exists and is not a regular file/);
    assert.equal(hitch.parseArgs(['--out', path.join(os.tmpdir(), 'no-such-dir-' + process.pid, 'r.json')]).out.endsWith('r.json'), true);
});

test('the report file: written beside --out and renamed; never over a device, a folder or a link', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hitch-tool-test-'));
    try {
        const f = path.join(dir, 'r.json');
        hitch.writeReport({ out: f }, { a: 1 });
        hitch.writeReport({ out: f }, { a: 2 });
        assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { a: 2 });
        assert.deepEqual(fs.readdirSync(dir), ['r.json'], 'no temporary file left');
        fs.mkdirSync(path.join(dir, 'd'));
        assert.throws(() => hitch.writeReport({ out: path.join(dir, 'd') }, {}), /not a regular file/);
        fs.symlinkSync(f, path.join(dir, 'link.json'));
        assert.throws(() => hitch.writeReport({ out: path.join(dir, 'link.json') }, {}), /not a regular file/);
        assert.equal(fs.lstatSync(path.join(dir, 'link.json')).isSymbolicLink(), true, 'the link is left alone');
        assert.equal(hitch.outIsRegular(os.devNull), false);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the command: refusals exit 2 with one hint; nothing to run on V2.2 is an error, not 0/0', () => {
    const tool = path.join(__dirname, 'tools', 'hitch.js');
    const run = (...a) => spawnSync(process.execPath, [tool, ...a], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 60000 });
    const bad = run('--interrupts', 'abc');
    assert.equal(bad.status, 2);
    assert.equal((bad.stderr.match(/see --help/g) || []).length, 1, bad.stderr);
    const unk = run('--frobnicate');
    assert.equal(unk.status, 2);
    assert.equal((unk.stderr.match(/see --help/g) || []).length, 1, unk.stderr);
    const none = run('--build', '(V2.2) valorant-fps.html', '--only', 'mvp,highlights');
    assert.equal(none.status, 2, none.stdout + none.stderr);
    assert.match(none.stderr, /no session to run on \(V2\.2\) valorant-fps\.html: mvp, highlights need the V2\.3 namespace/);
    const dev = run('--out', os.devNull);
    assert.equal(dev.status, 2);
    assert.equal(fs.statSync(os.devNull).isCharacterDevice(), true, os.devNull + ' is still a device');
});

// ---- V2.3: the in-page core (PRE_INIT and PAGE_LIB) against a stub page --------------------------------------------
// A vm context stands in for the page: a fake clock (performance.now), requestAnimationFrame and MessageChannel the test
// drives, and a game whose function animate does what the real one does for the probe: it re-arms rAF, polls the
// controller (the probe's in-frame hook), applies castFX on the rAF timestamp, renders the stage and steps the staged
// builder while the picker is open, spends the frame's scripted CPU time, and records perfTelemetry's pair at its end
// (the interval that just elapsed with the previous callback's CPU, as the game's own record call does).
const GAME = `
var frameIndex = 0, __prev = null, __prevCpu = null;
var game = { agentPickerOpen: false, health: 100, keys: {}, ultAgent: null, activeAgent: 'jett', userSettings: {} };
var camera = { rotation: { set() {} }, position: { x: 0, y: 0, z: 0 } };
var characterController = { targetRotation: null };
var renderer = { info: { programs: new Array(150), render: { calls: 200 } } };
var enemyObjects = [];
var replayDirector = { busy() { return false; } };
var gamepadController = { poll() {} };
var castFX = { active: null, start(kind) { this.active = { kind, start: performance.now(), dur: 100 }; } };
var agentSystem = { castAbility(slot) { __sim.now += __sim.castMs; castFX.start('cast'); } };
var perfTelemetry = { capacity: 600, intervals: new Float32Array(600), cpu: new Float32Array(600), count: 0, head: 0, runCount: 0, firstUseStalls: 0, programWatermark: 150,
    glBufferDataBytes: 0, glBufferDataCalls: 0, glUploadBytes: 0,
    record(iv, cpu) { this.intervals[this.head] = iv; this.cpu[this.head] = cpu; this.head = (this.head + 1) % this.capacity; if (this.count < this.capacity) this.count++; this.runCount++; } };
var __st = { queue: [], built: { jett: ['show', 'world'] }, uploads: 0, job: null, lastStep: null };
var tacticalDirector = { botHazardsPool: [], agentPickerSelectedId: null,
    toggleAgentPicker(open) { __sim.now += __sim.openMs; game.agentPickerOpen = open !== false; },
    inspectAgentInPicker(id) {
        this.agentPickerSelectedId = id;
        const b = __st.built[id];
        if (!b || b.indexOf('show') < 0) { __sim.now += 4; __st.uploads++; perfTelemetry.glBufferDataBytes += 520 * 1024; __st.built[id] = ['show']; __st.queue = __st.queue.filter((q) => q !== id); }
    } };
var V23 = { CONTRACT: {}, audio: { motif() {}, ultSting() {} },
    core: { stats: { get queue() { return __st.queue.slice(); }, get built() { const o = {}; for (const id in __st.built) o[id] = __st.built[id].slice(); return o; },
            get uploads() { return __st.uploads; }, get job() { return __st.job; }, get lastStep() { return __st.lastStep; } },
        stagedStep() {
            if (!game.agentPickerOpen || !__st.queue.length) return false;
            const id = __st.queue.shift(), p = __sim.staged[id] || { ms: 1, bytes: 1024, unit: 1 };
            __sim.now += p.ms; perfTelemetry.glBufferDataBytes += p.bytes; __st.built[id] = ['show'];
            __st.lastStep = { ms: p.ms, units: 1, budget: 3, maxUnitMs: p.unit, beforeLast: 0, key: id + '|show' };
            return true;
        } },
    stage: { renders: 0, _state() { return { stats: { renders: V23.stage.renders, lastDraws: 7 }, figAgent: tacticalDirector.agentPickerSelectedId }; } } };
function animate(t) {
    requestAnimationFrame(animate);
    const cpuStart = performance.now();
    const iv = __prev === null ? 0 : t - __prev;
    __prev = t;
    frameIndex++;
    gamepadController.poll();
    if (castFX.active) { const p = (t - castFX.active.start) / castFX.active.dur; if (p < 0 || p >= 1) castFX.active = null; }
    if (game.agentPickerOpen) { V23.stage.renders++; V23.core.stagedStep(); }
    __sim.now += __sim.work[frameIndex - 1] !== undefined ? __sim.work[frameIndex - 1] : 5;
    if (iv > 0 && __prevCpu !== null) perfTelemetry.record(iv, __prevCpu);
    __prevCpu = performance.now() - cpuStart;
}
`;
function stubPage(sim) {
    sim = Object.assign({ now: 0, raf: [], tasks: [], work: {}, castMs: 0, openMs: 0, staged: {} }, sim);
    const sb = {
        console, __sim: sim, localStorage: { setItem() {} }, Element: function Element() {}, document: {},
        performance: { now: () => sim.now },
        requestAnimationFrame: (cb) => { sim.raf.push(cb); return sim.raf.length; },
        MessageChannel: class { constructor() { const port1 = { onmessage: null }; this.port1 = port1; this.port2 = { postMessage: () => sim.tasks.push(port1) }; } }
    };
    sb.window = sb;
    const ctx = vm.createContext(sb);
    vm.runInContext('(' + hitch.PRE_INIT.toString() + ')(' + JSON.stringify({ settings: {}, seed: 0 }) + ')', ctx);
    vm.runInContext(GAME, ctx);
    assert.equal(vm.runInContext('(' + hitch.PAGE_LIB.toString() + ')(' + JSON.stringify({ tail: 2, minHealth: 25, capacity: 2000 }) + ')', ctx), true);
    vm.runInContext('requestAnimationFrame(animate)', ctx);
    // frame k's rAF timestamp: intervals of 20, 21 and 22 ms in turn, so a row paired with the wrong callback shows
    const T = [1000];
    for (let k = 0; k < 400; k++) T.push(T[k] + 20 + (k % 3));
    // results cross into the test as the tool's page.evaluate carries them: serialized (plain objects of this realm)
    const H = () => sb.__hitch;
    const P = {
        sim, ctx, T, H, st: () => vm.runInContext('__st', ctx),
        result: (id, B) => JSON.parse(JSON.stringify(H().result(id, B))),
        armList: (list) => JSON.parse(JSON.stringify(H().armList(list))),
        arm: (kind, a, opts) => JSON.parse(JSON.stringify(H().arm(kind, a, opts))),
        frame: (k) => { const cb = sim.raf.shift(); sim.now = Math.max(sim.now, T[k]); cb(T[k]); },
        // the tasks posted after a callback, run at the given clock time (a keydown handled before the next frame)
        tasks: (at) => { while (sim.tasks.length) { if (at !== undefined) sim.now = at; sim.tasks.shift().onmessage({}); } }
    };
    return P;
}

test('the in-page core: rows, the baseline, a task event\'s frame -1 and task time, the chain, the staged columns, isDone', () => {
    // the baseline frames 26..29 spend 4, 6, 8 and 10 ms (median 7: rule max(14, 19) = 19); every other frame 5 ms
    const P = stubPage({ work: { 26: 4, 27: 6, 28: 8, 29: 10 }, openMs: 15, staged: { sage: { ms: 7.5, bytes: 300 * 1024, unit: 6.5 } } });
    P.st().queue = ['x1', 'x2', 'x3', 'sage', 'x4', 'omen'];
    for (let k = 0; k < 30; k++) { P.frame(k); P.tasks(); }
    const H = P.H();
    assert.equal(H.k, 30);
    // the open as a keydown (its own task) and highlight round 1 chained to it (jett built, sage and omen not)
    const armed = P.armList([['open', {}, { mode: 'task' }], ['highlights', { ids: ['jett', 'sage', 'omen'], round: 1, expectUnbuilt: true }, {}]]);
    const [openId, hlId] = armed.ids;
    assert.match(P.armList([['open', {}, {}]]).error, /still open/);
    P.frame(30);
    assert.equal(P.sim.tasks.length, 1, 'the task is posted right after the callback');
    P.tasks(P.T[30] + 8);
    P.frame(31); P.tasks(); P.frame(32); P.tasks(); P.frame(33); P.tasks();
    assert.equal(H.isDone(openId), false, 'frame 33 ended the open; its own figures come with callback 34');
    P.frame(34); P.tasks();
    assert.equal(H.isDone(openId), true);
    for (let k = 35; k < 40; k++) { P.frame(k); P.tasks(); }
    assert.equal(H.isDone(hlId), true);

    const o = P.result(openId, 4);
    assert.deepEqual([o.k0, o.end, o.callMs], [31, 33, 15]);
    // each row: the interval that followed its callback (rAF timestamps) and that callback's animate CPU, the task's
    // 15 ms on frame -1 (the frame period it ran in) and not in any animate CPU
    assert.deepEqual(o.frames.map((f) => [f[0], f[1], f[2], f[10]]), [[-1, 20, 5, 15], [0, 21, 6, 0], [1, 22, 6, 0], [2, 20, 6, 0]]);
    // the baseline: the 4 measured frames before frame -1 (26..29), not frame -1 itself
    assert.deepEqual(o.base, { n: 4, iv: 21.5, cpu: 7, from: -5, to: -2, beforeChain: false });
    const jo = hitch.judge(o, { baseline: 4 });
    assert.deepEqual([jo.pass, jo.worst.cpu.v, jo.worst.cpu.at, jo.rule.cpu], [false, 20, -1, 19], 'frame -1: 5 ms of animate and the 15 ms task, over 19');
    assert.match(jo.fails.join(), /with the trigger task's 15\.0 ms/);

    const h = P.result(hlId, 4);
    assert.deepEqual([h.k0, h.end, h.chainedTo], [34, 38, openId], 'round 1 fires at the frame after the open\'s window');
    assert.deepEqual(h.base, { n: 4, iv: 21.5, cpu: 7, from: -8, to: -5, beforeChain: true }, 'its baseline: the frames before the open (the chain\'s start)');
    const x = h.extra;
    assert.deepEqual([x.queueAtStart, x.unbuiltAtStart, x.builtNow, x.builtByStaged, x.unbuiltAtEnd, x.onDemandFrames, x.consecutive], [3, ['sage', 'omen'], ['omen'], ['sage'], [], [2], true]);
    // the staged builder's columns: frame +0 built sage in 7.5 ms (300 KB, budget 3, longest unit 6.5); +2 built omen on demand
    assert.deepEqual(h.frames[0].slice(8), [300 * 1024, 7.5, 0, 3, 6.5]);
    assert.deepEqual([h.frames[0][2], h.frames[2][2], h.frames[2][5], h.frames[2][9], h.frames[2][11]], [12.5, 9, 520 * 1024, 0, null]);
    const jh = hitch.judge(h, { baseline: 4 });
    assert.equal(jh.pass, true, jh.fails.join('; '));
    assert.deepEqual(jh.stagedOver, [[0, 7.5, 3, 6.5]]);
    assert.match(jh.warnings.join(' | '), /821 KB in the event's frames, own 520 KB and staged builder 301 KB/);
    assert.match(jh.warnings.join(' | '), /\+0 300 KB \(own 0, staged builder 300; at most 256\), \+2 520 KB \(own 520, staged builder 0; at most 512\)/);
    assert.match(hitch.eventLine(Object.assign(jh, { label: 'highlights round 1', load1: 0 })), /round 1: staged queue 3 at its start .*2 agent\(s\) unbuilt; built in their highlight frame \(design 2\.5\): omen; built by the staged builder meanwhile: 1/);
});

test('the in-page core: a keydown cast whose next frame\'s timestamp predates it keeps its gesture (the start shift)', () => {
    const P = stubPage({ castMs: 9 });
    for (let k = 0; k < 30; k++) { P.frame(k); P.tasks(); }
    const H = P.H();
    const { id } = P.arm('cast', { slot: 'c' }, { mode: 'task' });
    P.frame(30);
    // the task runs 3 ms after frame 31's timestamp was taken; castAbility spends 9 ms, so the clip starts at T31 + 12
    P.tasks(P.T[31] + 3);
    let k = 31;
    for (; !H.isDone(id) && k < 80; k++) { P.frame(k); P.tasks(); }
    const r = P.result(id, 4);
    assert.equal(r.extra.startShiftMs, 12, 'moved back to frame 31\'s timestamp');
    assert.equal(r.extra.started, true);
    assert.deepEqual(r.notes, []);
    assert.equal(r.frames[0][10], 9, 'the cast\'s task time on frame -1');
    assert.ok(r.end - r.k0 >= 4 + 2, 'the 100 ms gesture spans its frames, then the tail');
    const j = hitch.judge(r, { baseline: 4 });
    assert.equal(j.pass, true, j.fails.join('; '));
    // an event inside animate (the controller's path) has no frame -1 and no task time
    const b = P.arm('open', {}, {});
    for (const k0 = k; !H.isDone(b.id) && k < k0 + 20; k++) { P.frame(k); P.tasks(); }
    const ro = P.result(b.id, 4);
    assert.deepEqual([ro.frames[0][0], ro.frames[0][10], ro.mode], [0, 0, 'animate']);
});

// ---- V2.3: the report's verdicts, totals and exit decision ----------------------------------------------------------
test('the report: per-label verdicts over runs, the totals and the exit decision', () => {
    // base cpu 5 (rule 17): 6 passes, 18 fails near the rule (x1.06), 40 fails far from it
    const ev = (label, cpu, o) => Object.assign(hitch.judge(result({ kind: (o && o.kind) || 'cast', frames: [[0, 34, cpu, cpu, 200, 0, 0, '']] }), ARGS), { label }, o && o.trace ? { trace: { thread: { pass: true } } } : {});
    const sessions = [];
    const S = (run, events, o) => sessions.push(Object.assign({ name: 's' + sessions.length, def: { kind: 'casts' }, run, events, notes: [], errors: [], contaminated: false,
        summary: { stalls: 0, programs: 150, watermark: 150, hookErrors: 0, overflow: false } }, o || {}));
    for (const run of [1, 2, 3]) {
        S(run, [ev('A far x3 quiet', 40), ev('D 1 of 3', run === 2 ? 40 : 6), ev('E passes', 6), ev('ctl', 40, { kind: 'respawn' })]);
        S(run, [ev('B far x3, one loaded', 40)], { contaminated: run === 3 });
        S(run, [ev('G far x3 traced', 40, { trace: true })]);
    }
    for (const run of [1, 2]) S(run, [ev('C near x2', 18)]);
    S(1, [ev('F once', 40)]);
    const ctx = { args: hitch.parseArgs([]), build: { source: 'b', copy: 'c', sha256: '0'.repeat(64), size: 1, versionLabel: 'V2.3', hasV23: true }, skipped: [], sessions, startedAt: 'now', loadAtStart: null };
    const rep = hitch.makeReport(ctx, 'complete');
    const v = Object.fromEntries(rep.byLabel.map((b) => [b.label, [b.runs, b.failed, b.verdict, b.reproducible, b.confirmed]]));
    assert.deepEqual(v, {
        'A far x3 quiet': [3, 3, 'confirmed', true, true],
        'D 1 of 3': [3, 1, 'intermittent', false, false],
        'E passes': [3, 0, 'pass', false, false],
        ctl: [3, 3, 'control, not counted', true, true],
        'B far x3, one loaded': [3, 3, 'reproducible, not confirmed', true, false],
        'G far x3 traced': [3, 3, 'reproducible, not confirmed', true, false],
        'C near x2': [2, 2, 'near the rule, not shown', true, false],
        'F once': [1, 1, 'failed once, not confirmed', false, false]
    });
    const b = rep.byLabel.find((x) => x.label === 'B far x3, one loaded');
    assert.deepEqual([b.loadedRuns, b.failedLoaded, b.tracedRuns], [1, 1, 0]);
    // the totals: controls are reported, not counted
    // 3 runs of 3 sessions, 2 of C, 1 of F: 12 sessions; 21 events, 3 of them controls
    assert.deepEqual(rep.totals, { sessions: 12, sessionsFailed: 0, events: 18, eventsFailed: 3 + 1 + 3 + 3 + 2 + 1, controls: 3 });
    assert.equal(hitch.exitCode(rep, false), 1, 'a failed event');
    const okCtx = Object.assign({}, ctx, { sessions: [Object.assign({}, sessions[0], { events: [ev('E passes', 6), ev('ctl', 40, { kind: 'respawn' })] })] });
    const ok = hitch.makeReport(okCtx, 'complete');
    assert.deepEqual([ok.totals.eventsFailed, ok.totals.controls, hitch.exitCode(ok, false)], [0, 1, 0], 'a failing control does not fail the run');
    assert.equal(hitch.exitCode(ok, true), 1, 'a stopped run');
    const sf = hitch.makeReport(Object.assign({}, okCtx, { sessions: okCtx.sessions.concat([Object.assign({}, sessions[0], { events: [], failed: 'boot: timeout' })]) }), 'complete');
    assert.deepEqual([sf.totals.sessionsFailed, hitch.exitCode(sf, false)], [1, 1], 'a failed session');
    const pe = hitch.makeReport(Object.assign({}, okCtx, { sessions: [Object.assign({}, okCtx.sessions[0], { errors: ['TypeError: x'] })] }), 'complete');
    assert.equal(hitch.exitCode(pe, false), 1, 'a page error fails its session');
    assert.equal(hitch.exitCode(hitch.makeReport(Object.assign({}, okCtx, { sessions: [] }), 'complete'), false), 1, 'no session');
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
