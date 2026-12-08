'use strict';
// V2.3 (EP-C, coordinator item C37) coverage-matrix tool (tests/tools/matrix.js): its rules, with no browser (a second).
//  - the rows are the game file's AGENT_ORDER with each agent's AGENT_DEFS role (29 agents, 8 / 7 / 7 / 7);
//  - a cell is green only if every print of it is ok and every log it was printed in ends with 0 failures (TAP's
//    '# fail 0' or the spec reporter's); a log with no summary gives no green cell; a cell nothing printed is not green;
//  - a cancelled test fails its run (review 2): a timed-out test or a never-settling one is counted under 'cancelled',
//    not 'fail', so a summary passes only with 'fail 0' AND 'cancelled 0' (TAP and spec), a summary with no cancelled
//    count does not pass, and a top-level TAP 'not ok' (not a TODO) fails the run; the log line names the cancelled;
//  - one node --test run per log (review 1): every summary is read; a log with prints and runs appended (two summaries or
//    two TAP headers) is an error (exit 2), so an earlier failed run's cells never turn green by a later run's summary;
//    a print after the last summary is not green; a log without prints passes only if every summary says 0 failures;
//  - an unknown column or agent, a malformed print and a printed originality cell are errors (exit 2); the info column
//    is read as documented; V2.3 (E11e, C37 item 6): agent-roster's programs column has its own name, the stopgap alias
//    for its pre-rename name is gone, and that name is an error like any other;
//  - --review fills only the originality column (alone) and the bot variant's readability half (with bot-identity's
//    printed cell), and an entry signed off needs its evidence;
//  - --role narrows the rows; --md prints one table row per agent; exit 0 only when every selected row is green.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const M = require('./tools/matrix.js');
const { GAME_FILE } = require('./harness');

const PRINT = (agent, column, ok, detail) => '# V23MATRIX ' + JSON.stringify({ agent, column, ok, detail: detail || '' });
// V2.3 (EP-C, review 2): node 22's summary lines (cancelled, skipped and todo included)
const TAP_OK = ['1..1', '# tests 1', '# suites 0', '# pass 1', '# fail 0', '# cancelled 0', '# skipped 0', '# todo 0', '# duration_ms 5'].join('\n');
const TAP_FAIL = ['1..2', '# tests 2', '# suites 0', '# pass 1', '# fail 1', '# cancelled 0', '# skipped 0', '# todo 0', '# duration_ms 5'].join('\n');
// a two-agent game file in the game's own literal forms
const FAKE_GAME = [
    "        const AGENT_ORDER = ['aa', 'bb'];",
    '        const AGENT_DEFS = {',
    '            aa: {',
    "                id: 'aa',",
    "                name: 'Aa',",
    "                role: 'DUELIST',",
    '            },',
    '            bb: {',
    "                id: 'bb',",
    "                name: 'Bb',",
    "                role: 'SENTINEL',",
    '            }',
    '        };'
].join('\n');
const ROSTER = M.readRoster(FAKE_GAME);
const PRINTED = M.COLUMNS.filter((c) => M.REVIEW_COLUMNS.indexOf(c) < 0 || c === 'bot variant drawn and readable in red/yellow/purple/cyan');
const ORIG = 'originality review signed off (contact sheet)', BOT = 'bot variant drawn and readable in red/yellow/purple/cyan';
const review = (entries) => M.readReview(writeTmp('review.json', JSON.stringify(entries)), ROSTER);
let tmp = null;
function writeTmp(name, text) { if (!tmp) tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'matrix-tool-test-')); const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; }
process.on('exit', () => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });
const log = (name, lines, tail) => M.readLog(name, lines.join('\n') + '\n' + (tail === undefined ? TAP_OK : tail));

test('the rows: the game file\'s AGENT_ORDER and roles; the 22 columns', () => {
    const r = M.readRoster(fs.readFileSync(GAME_FILE, 'utf8'));
    assert.equal(r.order.length, 29);
    const n = (role) => r.order.filter((id) => r.role[id] === role).length;
    assert.deepEqual([n('DUELIST'), n('INITIATOR'), n('CONTROLLER'), n('SENTINEL')], [8, 7, 7, 7]);
    assert.equal(M.COLUMNS.length, 22);
    assert.deepEqual(ROSTER, { order: ['aa', 'bb'], role: { aa: 'DUELIST', bb: 'SENTINEL' } });
});

test('a cell is green only when every print is ok and its runs passed', () => {
    const c = 'first-person sleeve';
    const A = log('a.log', [PRINT('aa', c, true), PRINT('bb', c, true)]);
    const B = log('b.log', [PRINT('aa', c, true), PRINT('bb', c, false, 'no sleeve')]);
    const m = M.build(ROSTER, [A, B], null);
    assert.deepEqual(m.errors, []);
    assert.equal(m.cell('aa', c).green, true, 'ok in both logs');
    assert.equal(m.cell('bb', c).green, false, 'red in one log');
    assert.match(m.cell('bb', c).why.join(), /no sleeve/);
    assert.equal(m.cell('aa', 'preview Q').green, false, 'nothing printed: not green');
    assert.deepEqual(m.cell('aa', 'preview Q').why, ['not printed']);
    // a run that failed later, or a log with no summary: none of its cells is green
    for (const tail of [TAP_FAIL, '', '# tests 1\n# pass 1']) {
        const m2 = M.build(ROSTER, [log('c.log', [PRINT('aa', c, true)], tail)], null);
        assert.equal(m2.cell('aa', c).green, false, JSON.stringify(tail));
        assert.match(m2.cell('aa', c).why.join(), /did not pass \(c\.log\)/);
    }
    // the spec reporter's summary (node 22's: its cancelled count follows the fail count; review 2)
    assert.equal(M.readLog('s.log', PRINT('aa', c, true) + '\nℹ tests 1\nℹ pass 1\nℹ fail 0\nℹ cancelled 0\n').passed, true);
    assert.equal(M.readLog('s.log', 'ℹ fail 2\n').passed, false);
});

// V2.3 (EP-C, review 1): a log holds one run; appended runs are refused, not judged by their last summary
test('one run per log: appended runs are an error; a print after the last summary is not green', () => {
    const c = 'first-person sleeve';
    const TAP = (t) => 'TAP version 13\n' + t;
    // an appended failed run, then a passing one (node --test ... >> x.log twice): refused, whatever the last summary says
    const appended = TAP([PRINT('aa', c, true), PRINT('bb', c, true), TAP_FAIL].join('\n')) + '\n' + TAP([PRINT('aa', c, true), TAP_OK].join('\n')) + '\n';
    const L = M.readLog('x.log', appended);
    assert.deepEqual(L.summaries.map((x) => x.fails), [1, 0], 'both summaries read');
    assert.equal(L.passed, false, 'a failed run in the log: not passed');
    assert.equal(L.bad.length, 1, L.bad.join(' | '));
    assert.match(L.bad[0], /x\.log: 2 node --test runs in one log \(2 summaries, 2 TAP headers/);
    const m = M.build(ROSTER, [L], null);
    assert.ok(m.errors.some((e) => /2 node --test runs in one log/.test(e)), 'build reports it as an error');
    assert.equal(m.cell('bb', c).green, false, 'the earlier run\'s cell is never green');
    // the other order, and the spec reporter's summaries (no TAP header): refused too
    assert.equal(M.readLog('y.log', TAP([PRINT('aa', c, true), TAP_OK].join('\n')) + '\n' + TAP([PRINT('aa', c, true), TAP_FAIL].join('\n'))).bad.length, 1);
    const spec = M.readLog('s.log', [PRINT('aa', c, true), 'ℹ tests 1', 'ℹ fail 1', PRINT('aa', c, true), 'ℹ tests 1', 'ℹ fail 0'].join('\n'));
    assert.equal(spec.passed, false);
    assert.match(spec.bad.join(), /s\.log: 2 node --test runs in one log \(2 summaries, 0 TAP headers/);
    // two TAP headers and one summary (a run that crashed, then one that passed): refused
    assert.match(M.readLog('z.log', TAP(PRINT('aa', c, true)) + '\n' + TAP([PRINT('aa', c, true), TAP_OK].join('\n'))).bad.join(), /2 node --test runs in one log \(1 summaries, 2 TAP headers/);
    // a print after the log's last summary: in a run that never ended, not green
    const late = M.readLog('l.log', TAP([PRINT('aa', c, true), TAP_OK, PRINT('bb', c, true)].join('\n')));
    assert.deepEqual([late.bad, late.unended, late.passed], [[], 1, false]);
    assert.equal(M.build(ROSTER, [late], null).cell('aa', c).green, false);
    // a log without prints: reported, not refused; passed only if every summary says 0 failures
    const quiet = M.readLog('q.log', TAP(TAP_FAIL) + '\n' + TAP(TAP_OK));
    assert.deepEqual([quiet.bad, quiet.passed], [[], false]);
    assert.equal(M.readLog('q2.log', TAP(TAP_OK) + '\n' + TAP(TAP_OK)).passed, true);
    // one run: one summary, one header (the common case)
    const one = M.readLog('o.log', TAP([PRINT('aa', c, true), TAP_OK].join('\n')));
    assert.deepEqual([one.bad, one.summaries.length, one.unended, one.passed], [[], 1, 0, true]);
});

// V2.3 (EP-C, review 2): node 22 logs of a run whose test printed its cell and then timed out (TAP and spec reporters)
// or never settled: '# fail 0', '# cancelled 1', exit 1 (as node wrote them; the location paths shortened)
const TIMEOUT_TAP = ['TAP version 13', PRINT('aa', 'preview Q', true), '# Subtest: prints then times out', 'not ok 1 - prints then times out', '  ---',
    '  duration_ms: 301.216876', "  type: 'test'", "  location: 'timeout.test.js:2:1'", "  failureType: 'testTimeoutFailure'", "  error: 'test timed out after 300ms'",
    "  code: 'ERR_TEST_FAILURE'", '  ...', '1..1', '# tests 1', '# suites 0', '# pass 0', '# fail 0', '# cancelled 1', '# skipped 0', '# todo 0', '# duration_ms 3420.286788'].join('\n') + '\n';
const TIMEOUT_SPEC = ['V23MATRIX ' + JSON.stringify({ agent: 'aa', column: 'preview Q', ok: true, detail: '' }), '✖ prints then times out (309.274613ms)', 'ℹ tests 1', 'ℹ suites 0',
    'ℹ pass 0', 'ℹ fail 0', 'ℹ cancelled 1', 'ℹ skipped 0', 'ℹ todo 0', 'ℹ duration_ms 3957.329646', '', '✖ failing tests:', '', 'test at timeout.test.js:2:1',
    '✖ prints then times out (309.274613ms)', "  'test timed out after 300ms'"].join('\n') + '\n';
const PENDING_TAP = ['TAP version 13', PRINT('aa', 'preview Q', true), '# Subtest: prints then never resolves (event loop empties)', 'not ok 1 - prints then never resolves (event loop empties)',
    '  ---', '  duration_ms: 36.34915', "  type: 'test'", "  location: 'pending.test.js:2:1'", "  failureType: 'cancelledByParent'",
    "  error: 'Promise resolution is still pending but the event loop has already resolved'", "  code: 'ERR_TEST_FAILURE'", '  ...', '1..1', '# tests 1', '# suites 0',
    '# pass 0', '# fail 0', '# cancelled 1', '# skipped 0', '# todo 0', '# duration_ms 804.775151'].join('\n') + '\n';

test('a cancelled test fails its run: a timeout or a never-settling test turns none of its printed cells green', () => {
    const c = 'preview Q';
    // the bare summaries: TAP '# fail 0 / # cancelled 1' and the spec reporter's 'ℹ fail 0 / ℹ cancelled 1'
    for (const [name, text] of [['tap.log', PRINT('aa', c, true) + '\n# tests 1\n# pass 0\n# fail 0\n# cancelled 1\n'], ['spec.log', 'V23MATRIX ' + JSON.stringify({ agent: 'aa', column: c, ok: true }) + '\nℹ tests 1\nℹ pass 0\nℹ fail 0\nℹ cancelled 1\n'],
        ['timeout.log', TIMEOUT_TAP], ['timeout-spec.log', TIMEOUT_SPEC], ['pending.log', PENDING_TAP]]) {
        const L = M.readLog(name, text);
        assert.deepEqual([L.prints.length, L.fails, L.cancelled, L.passed], [1, 0, 1, false], name);
        assert.equal(M.runStatus(L), '1 cancelled (its cells are not green)', name);
        const m = M.build(ROSTER, [L], null);
        assert.deepEqual(m.errors, [], name);
        assert.equal(m.cell('aa', c).green, false, name + ': its printed cell is not green');
        assert.match(m.cell('aa', c).why.join(), new RegExp('its run did not pass \\(' + name.replace('.', '\\.') + '\\)'), name);
    }
    // a summary with no cancelled count does not pass (node 22 always prints one)
    const nocount = M.readLog('n.log', PRINT('aa', c, true) + '\n# tests 1\n# pass 1\n# fail 0\n');
    assert.deepEqual([nocount.uncounted, nocount.passed], [1, false]);
    assert.equal(M.runStatus(nocount), '1 summaries with no cancelled count (its cells are not green)');
    // a top-level 'not ok' fails a TAP run whatever its summary says; a TODO's 'not ok' and an indented subtest's do not
    const notok = M.readLog('k.log', ['TAP version 13', PRINT('aa', c, true), 'not ok 1 - a test file', TAP_OK].join('\n'));
    assert.deepEqual([notok.notOk, notok.passed], [1, false]);
    assert.equal(M.runStatus(notok), "1 top-level 'not ok' results (its cells are not green)");
    const todo = M.readLog('t.log', ['TAP version 13', PRINT('aa', c, true), '    not ok 1 - a subtest # TODO', 'not ok 1 - a todo test # TODO', 'ok 2 - a test', TAP_OK].join('\n'));
    assert.deepEqual([todo.notOk, todo.passed], [0, true]);
    // the same log with 'cancelled 0' passes (the common case), so the check is the count, not the line
    assert.equal(M.readLog('p.log', TIMEOUT_TAP.replace('# cancelled 1', '# cancelled 0').replace('not ok 1 - prints', 'ok 1 - prints')).passed, true);
    // the command: the log line names the cancelled test and the cell is not green (exit 1)
    const game = writeTmp('game-cancel.html', FAKE_GAME);
    const dir = path.join(tmp, 'cancel');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'timeout.log'), TIMEOUT_TAP);
    fs.writeFileSync(path.join(dir, 'timeout-spec.log'), TIMEOUT_SPEC);
    const r = spawnSync(process.execPath, [path.join(__dirname, 'tools', 'matrix.js'), '--game', game, dir], { encoding: 'utf8', timeout: 30000 });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /^log timeout\.log: 1 cells, 1 cancelled \(its cells are not green\)$/m);
    assert.match(r.stdout, /^log timeout-spec\.log: 1 cells, 1 cancelled \(its cells are not green\)$/m);
    assert.match(r.stdout, /^ 1 cells,  0 green \| preview Q  \[only: aa\]  \[not green: aa \(its run did not pass \(timeout-spec\.log, timeout\.log\)\)\]$/m);
});

test('errors: an unknown column or agent, a malformed print, a printed originality cell; the info column; the programs column by its name', () => {
    const m = M.build(ROSTER, [log('a.log', [PRINT('aa', 'preview Z', true), PRINT('zz', 'preview Q', true), '# V23MATRIX {"agent": "aa"', '# V23MATRIX {"agent": "aa", "column": "preview Q"}', PRINT('bb', ORIG, true)])], null);
    assert.equal(m.errors.length, 5, m.errors.join('\n'));
    for (const re of [/a\.log:1: 'preview Z' is not a matrix column/, /a\.log:2: unknown agent 'zz'/, /a\.log:3: not JSON/, /a\.log:4: a V23MATRIX print needs agent, column and ok/, /a\.log:5: .*only the coordinator's review fills it/])
        assert.ok(m.errors.some((e) => re.test(e)), re + ' in ' + m.errors.join(' | '));
    const ok = M.build(ROSTER, [log('r.log', [PRINT('aa', 'show LOD hand nodes swap pose geometry by reference', true), PRINT('aa', 'programs == watermark, 0 stalls', true)])], null);
    assert.deepEqual(ok.errors, []);
    assert.equal(ok.info['show LOD hand nodes swap pose geometry by reference'], 1, 'the info column is read and set aside');
    assert.equal(ok.cell('aa', 'programs == watermark, 0 stalls').green, true, 'agent-roster\'s printer fills the programs column by its own name');
    // V2.3 (E11e, C37 item 6): the stopgap alias is gone with the printer's rename: the pre-rename name is an unknown column
    assert.ok(!('ALIASES' in M) && !('aliased' in ok), 'no alias table, no alias count');
    const old = M.build(ROSTER, [log('o.log', [PRINT('aa', 'programs == watermark == V2.2, 0 stalls', true)])], null);
    assert.deepEqual(old.errors, ['o.log:1: \'programs == watermark == V2.2, 0 stalls\' is not a matrix column'], 'the pre-rename name is an error');
    assert.equal(old.cell('aa', 'programs == watermark, 0 stalls').green, false, 'and fills nothing');
});

test('the review: originality from the review alone, the bot variant from both halves, evidence required', () => {
    const L = [log('b.log', [PRINT('aa', BOT, true, 'drawn; readability: review'), PRINT('bb', BOT, true)])];
    const r = review([{ agent: 'aa', column: ORIG, ok: true, evidence: 'contact/aa.png; avoid list checked' }, { agent: 'aa', column: BOT, ok: true, evidence: 'botsheet medium-GRID-aa' },
        { agent: 'bb', column: BOT, ok: false, detail: 'reads as another agent at 25 m' }]);
    const m = M.build(ROSTER, L, r);
    assert.equal(m.cell('aa', ORIG).green, true);
    assert.equal(m.cell('bb', ORIG).green, false, 'no review entry');
    assert.equal(m.cell('aa', BOT).green, true, 'printed ok and readable');
    assert.equal(m.cell('bb', BOT).green, false, 'printed ok, not readable');
    assert.match(m.cell('bb', BOT).why.join(), /reads as another agent/);
    assert.equal(M.build(ROSTER, [], r).cell('aa', BOT).green, false, 'readable but not printed');
    assert.equal(M.build(ROSTER, L, null).cell('aa', BOT).green, false, 'printed but not reviewed');
    assert.throws(() => review([{ agent: 'aa', column: ORIG, ok: true }]), /needs its evidence/);
    assert.throws(() => review([{ agent: 'aa', column: 'preview Q', ok: true, evidence: 'x' }]), /fills only/);
    assert.throws(() => review([{ agent: 'zz', column: ORIG, ok: false }]), /unknown agent zz/);
    assert.throws(() => review({ rows: [] }), /an array of entries/);
});

test('the command: exit 0 only when every selected row is green; 1 otherwise; 2 on an error; --role and --md', () => {
    const game = writeTmp('game.html', FAKE_GAME);
    const dir = path.join(tmp, 'logs');
    fs.mkdirSync(dir);
    const tool = path.join(__dirname, 'tools', 'matrix.js');
    const run = (...a) => spawnSync(process.execPath, [tool, '--game', game, ...a], { encoding: 'utf8', timeout: 30000 });
    fs.writeFileSync(path.join(dir, 'all.log'), PRINTED.map((c) => PRINT('aa', c, true)).concat(PRINTED.map((c) => PRINT('bb', c, c !== 'preview X'))).join('\n') + '\n' + TAP_OK + '\n');
    const rv = writeTmp('rv.json', JSON.stringify(['aa', 'bb'].flatMap((a) => [{ agent: a, column: ORIG, ok: true, evidence: 'sheet' }, { agent: a, column: BOT, ok: true, evidence: 'grid' }])));
    const both = run('--review', rv, '--md', dir);
    assert.equal(both.status, 1, both.stdout + both.stderr);
    assert.match(both.stdout, /rows all green: 1 \/ 2/);
    assert.match(both.stdout, /\| 1 \| aa \| DUELIST \| (yes \| ){21}yes \|\n/);
    assert.match(both.stdout, /\| 2 \| bb \| SENTINEL \| (yes \| ){9}NO \| /, 'bb\'s preview X is red');
    const duel = run('--review', rv, '--role', 'duelist', dir);
    assert.equal(duel.status, 0, 'the DUELIST row alone is green: ' + duel.stdout + duel.stderr);
    assert.match(duel.stdout, /rows all green: 1 \/ 1 \(DUELIST\)/);
    assert.equal(run(dir).status, 1, 'no review: the originality and bot-variant cells are open');
    fs.writeFileSync(path.join(dir, 'typo.log'), PRINT('aa', 'preview Qx', true) + '\n' + TAP_OK + '\n');
    const typo = run('--review', rv, dir);
    assert.equal(typo.status, 2);
    assert.match(typo.stderr, /'preview Qx' is not a matrix column/);
    assert.equal(run('--role', 'HEALER', dir).status, 2);
    assert.equal(run(path.join(tmp, 'no-such-dir')).status, 2);
    // V2.3 (EP-C, review 1): runs appended into one log: exit 2, naming the log
    const two = path.join(tmp, 'two');
    fs.mkdirSync(two);
    fs.writeFileSync(path.join(two, 'appended.log'), 'TAP version 13\n' + PRINT('aa', 'preview Q', true) + '\n' + TAP_FAIL + '\nTAP version 13\n' + PRINT('aa', 'preview Q', true) + '\n' + TAP_OK + '\n');
    const app = run(two);
    assert.equal(app.status, 2, app.stdout + app.stderr);
    assert.match(app.stderr, /appended\.log: 2 node --test runs in one log/);
    // V2.3 (E11e, C37 item 6): the pre-rename programs column is an error now (exit 2, named), not an alias
    const al = path.join(tmp, 'alias');
    fs.mkdirSync(al);
    fs.writeFileSync(path.join(al, 'roster.log'), PRINT('aa', 'programs == watermark == V2.2, 0 stalls', true) + '\n' + TAP_OK + '\n');
    const alias = run(al);
    assert.equal(alias.status, 2, alias.stdout + alias.stderr);
    assert.match(alias.stderr, /roster\.log:1: 'programs == watermark == V2\.2, 0 stalls' is not a matrix column/);
    assert.doesNotMatch(alias.stdout, /alias used/);
});
