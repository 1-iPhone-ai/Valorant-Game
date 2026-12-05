#!/usr/bin/env node
'use strict';
// V2.3 (EP-C, coordinator item C37): matrix.js, the coverage matrix (DESIGN-extra coverageMatrixColumns, design 17.1)
// from the tests' V23MATRIX lines (a tool, not a test). Each printer is a console.log of
//   V23MATRIX {"agent": "<id>", "column": "<a column below>", "ok": true|false, "detail": "..."}
// (agent-roster, agent-previews, showroom, fp-identity, agent-casts, bot-identity, replay-identity, audio-identity). The
// rows are AGENT_ORDER with each agent's role, read from the game file; the columns are the 22 below, verbatim.
//  - A cell is green only if every print of it says ok AND every log it was printed in ends its run with a node --test
//    summary of 0 failures and 0 cancelled tests ('# fail 0' and '# cancelled 0', or the spec reporter's 'ℹ fail 0' and
//    'ℹ cancelled 0'): a cell printed by a run that failed later, or by a log with no summary (a crash, a tool), is not
//    green. A cell nothing printed is not green.
//  - V2.3 (EP-C, review 2): a cancelled test fails its run. Node counts a test that exceeds its { timeout }, and one whose
//    promise never settles, under 'cancelled', not 'fail' ('# fail 0', '# cancelled 1', exit 1), and every printer
//    prints its cells before its assertions, so a run whose test timed out has printed cells that must not turn green.
//    A summary passes only if it says 'fail 0' AND 'cancelled 0' (a summary with no cancelled count does not pass);
//    in a TAP log a top-level 'not ok' line (other than a '# TODO' one) fails the run too, whatever the summary says.
//  - One node --test run per log (V2.3 (EP-C), review 1): every summary in a log is read, not only the last. A log with
//    V23MATRIX prints and more than one run (more than one summary, or more than one 'TAP version' header: runs appended
//    with >>) is an error (exit 2), so an earlier run's cells are never judged by a later run's summary; a print after
//    the log's last summary belongs to a run that never ended (not green). A log without prints is reported, not
//    refused, and has passed only if every one of its summaries says 0 failures and 0 cancelled.
//  - A column name that is not one of the 22 is an error (exit 2), except the info column 'show LOD hand nodes swap pose
//    geometry by reference' (agent-roster's, read and ignored) and agent-roster's pre-rename name of the programs column,
//    'programs == watermark == V2.2, 0 stalls' (its stricter check, read as 'programs == watermark, 0 stalls'; C37 item 6
//    renames the printer). The alias is a stopgap (agent-roster.test.js belongs to another work package this run): each
//    use is printed ('alias used: ...'), never accepted in silence, and at integration the printer is renamed and the
//    alias deleted, so the old name is an error again. An agent not in AGENT_ORDER is an error too.
//  - --review <file.json>: the coordinator's entries, [{ agent, column, ok, detail, evidence }] (or { entries: [...] }),
//    for two columns only: 'originality review signed off (contact sheet)' (green only from a review entry: a printed
//    V23MATRIX line for it is an error, so originality never turns green by itself) and 'bot variant drawn and readable
//    in red/yellow/purple/cyan' (green only when bot-identity's printed cell AND the review's readability entry are ok).
//    An entry with ok true needs its evidence (the contact-sheet image, the avoid list checked); a later entry for the
//    same cell replaces an earlier one.
//  - --role R narrows the rows to that role (DUELIST, INITIATOR, CONTROLLER, SENTINEL); --md prints the matrix as a
//    Markdown table (for the README; it names the game file's commit and hash); --game <file> another build.
// Exit 0 when every selected row is green in every column, 1 when not, 2 on an error (an unknown column or agent, a
// printed originality cell, a bad review file, no log). Give it one run's logs (a directory of *.log files, or the files):
// cells from different commits should not be mixed.
//
// Usage (from the repository root): node tests/tools/matrix.js [--role R] [--review file.json] [--md] [--game <file>]
//        <log | directory>...
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const REPO = path.resolve(__dirname, '..', '..');

// DESIGN-extra coverageMatrixColumns, after '#, agent id (AGENT_ORDER)' and 'role' (verbatim)
const COLUMNS = Object.freeze([
    'look entry valid (validator)',
    'originality review signed off (contact sheet)',
    'distinct silhouette (mask IoU <= 0.9 vs same role)',
    'show LOD within budget (<= 7k vertices, <= 36 meshes)',
    'distinct idle (feature-vector distance)',
    'intro <= 1.4 s and interruptible',
    'preview C (gesture + FX + sound)',
    'preview Q',
    'preview E',
    'preview X',
    'Lock In through lockInPickerAgent',
    'first-person sleeve',
    'first-person glove and tips',
    'first-person wrist detail',
    'first-person gestures C/Q/E/X match the mapping',
    'ultimate cue keeps the centre clear',
    'in-match casts C/Q/E/X and ult functional with the new presentation',
    'bot pool and kit inside the hit volume (all tiers)',
    'bot variant drawn and readable in red/yellow/purple/cyan',
    'killcam identity (kit and agent tag)',
    'sound palette distinct',
    'programs == watermark, 0 stalls'
]);
const ORIGINALITY = 'originality review signed off (contact sheet)';
const BOT_VARIANT = 'bot variant drawn and readable in red/yellow/purple/cyan';
const REVIEW_COLUMNS = Object.freeze([ORIGINALITY, BOT_VARIANT]);
const INFO_COLUMNS = Object.freeze(['show LOD hand nodes swap pose geometry by reference']);
const ALIASES = Object.freeze({ 'programs == watermark == V2.2, 0 stalls': 'programs == watermark, 0 stalls' });
const ROLES = ['DUELIST', 'INITIATOR', 'CONTROLLER', 'SENTINEL'];

class UsageError extends Error {}

function parseArgs(argv) {
    const o = { role: null, review: null, md: false, game: null, inputs: [] };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const val = () => { if (i + 1 >= argv.length) throw new UsageError(a + ' needs a value'); return argv[++i]; };
        if (a === '--role') o.role = String(val()).toUpperCase();
        else if (a === '--review') o.review = val();
        else if (a === '--md') o.md = true;
        else if (a === '--game') o.game = val();
        else if (a === '-h' || a === '--help') o.help = true;
        else if (a.startsWith('--')) throw new UsageError('unknown option ' + a);
        else o.inputs.push(a);
    }
    if (o.role && ROLES.indexOf(o.role) < 0) throw new UsageError(`--role is one of ${ROLES.join(', ')}, not ${o.role}`);
    return o;
}

// the rows: AGENT_ORDER and each agent's AGENT_DEFS role, from the game source
function readRoster(src) {
    const m = /const AGENT_ORDER = (\[[^\]]+\])/.exec(src);
    if (!m) throw new UsageError('no AGENT_ORDER in the game file');
    const order = JSON.parse(m[1].replace(/'/g, '"'));
    const role = {};
    for (const r of src.matchAll(/\n\s+(\w+): \{\n\s+id: '(\w+)',\n\s+name: '[^']*',\n\s+role: '(\w+)'/g)) if (r[1] === r[2] && order.indexOf(r[1]) >= 0) role[r[1]] = r[3];
    const missing = order.filter((id) => !role[id]);
    if (missing.length) throw new UsageError('no AGENT_DEFS role for ' + missing.join(', '));
    return { order, role };
}

// the logs: a directory gives its *.log files (sorted), a file itself
function listLogs(inputs) {
    const out = [];
    for (const a of inputs) {
        const p = path.resolve(a);
        let st;
        try { st = fs.statSync(p); } catch (e) { throw new UsageError('no such log or directory: ' + a); }
        if (st.isDirectory()) for (const f of fs.readdirSync(p).filter((f) => f.endsWith('.log')).sort()) out.push(path.join(p, f));
        else out.push(p);
    }
    if (!out.length) throw new UsageError('no log given');
    return out;
}

// one log: its V23MATRIX prints and whether its node --test run ended with 0 failures and 0 cancelled
// V2.3 (EP-C, review 1): every summary is collected (a log is one run: one summary, at most one TAP header); a log with
// prints and more than one run is refused (bad, exit 2); a print after the last summary is in a run with no summary
function readLog(file, text) {
    const prints = [], bad = [], summaries = [];
    let headers = 0, notOk = 0;
    text.split('\n').forEach((line, i) => {
        const k = line.indexOf('V23MATRIX ');
        if (k >= 0) {
            let r = null;
            try { r = JSON.parse(line.slice(k + 10)); } catch (e) { bad.push(`${path.basename(file)}:${i + 1}: not JSON after V23MATRIX`); return; }
            if (!r || typeof r.agent !== 'string' || typeof r.column !== 'string' || typeof r.ok !== 'boolean') { bad.push(`${path.basename(file)}:${i + 1}: a V23MATRIX print needs agent, column and ok`); return; }
            prints.push({ agent: r.agent, column: r.column, ok: r.ok, detail: r.detail === undefined ? '' : String(r.detail), line: i + 1 });
        }
        const f = /^(?:#|ℹ) fail (\d+)\s*$/.exec(line);
        if (f) summaries.push({ fails: +f[1], cancelled: null, line: i + 1 });
        // V2.3 (EP-C, review 2): the summary's cancelled count (node prints it after 'fail'): a timed-out test, or one
        // whose promise never settled, is counted there and not under 'fail'
        const c = /^(?:#|ℹ) cancelled (\d+)\s*$/.exec(line);
        if (c && summaries.length && summaries[summaries.length - 1].cancelled === null) summaries[summaries.length - 1].cancelled = +c[1];
        // V2.3 (EP-C, review 2): a top-level TAP result that is not ok (a test file's or a top-level test's; subtests are
        // indented, and a test's own output is a '# ' line), unless it is a TODO
        if (/^not ok \d+\b/.test(line) && !/#\s*TODO\b/i.test(line)) notOk++;
        if (/^TAP version \d+\s*$/.test(line)) headers++;
    });
    const runs = Math.max(summaries.length, headers);
    if (prints.length && runs > 1) bad.push(`${path.basename(file)}: ${runs} node --test runs in one log (${summaries.length} summaries, ${headers} TAP headers: appended with >>?); give one run per log`);
    const last = summaries.length ? summaries[summaries.length - 1].line : 0;
    const unended = prints.filter((p) => p.line > last).length;
    const fails = summaries.length ? summaries.reduce((n, x) => n + x.fails, 0) : null;
    const cancelled = summaries.reduce((n, x) => n + (x.cancelled || 0), 0), uncounted = summaries.filter((x) => x.cancelled === null).length;
    // V2.3 (EP-C, review 2): passed only if every summary says fail 0 AND cancelled 0, and no top-level result is not ok
    const passed = summaries.length > 0 && summaries.every((x) => x.fails === 0 && x.cancelled === 0) && notOk === 0 && unended === 0;
    return { file, prints, bad, fails, cancelled, uncounted, notOk, summaries, unended, passed };
}

// V2.3 (EP-C, review 2): a log's run, in words (the 'log ...' line): 'run passed', or every reason its cells are not green
function runStatus(L) {
    if (!L.summaries.length) return 'no node --test summary (its cells are not green)';
    const why = [];
    if (L.fails > 0) why.push(L.fails + ' failed');
    if (L.cancelled > 0) why.push(L.cancelled + ' cancelled');
    if (L.uncounted) why.push(L.uncounted + ' summaries with no cancelled count');
    if (L.notOk && !L.fails && !L.cancelled) why.push(L.notOk + " top-level 'not ok' results");
    if (L.unended) why.push(L.unended + ' prints after its summary (a run with no summary)');
    return why.length ? why.join(', ') + ' (its cells are not green)' : 'run passed';
}

function readReview(file, roster) {
    let j;
    try { j = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new UsageError('--review ' + file + ': ' + e.message); }
    const list = Array.isArray(j) ? j : (j && Array.isArray(j.entries) ? j.entries : null);
    if (!list) throw new UsageError('--review: an array of entries, or { entries: [...] }');
    const problems = [], out = {};
    list.forEach((e, i) => {
        const at = `--review entry ${i + 1}`;
        if (!e || typeof e !== 'object') { problems.push(at + ': not an object'); return; }
        if (roster.order.indexOf(e.agent) < 0) problems.push(`${at}: unknown agent ${e.agent}`);
        if (REVIEW_COLUMNS.indexOf(e.column) < 0) problems.push(`${at}: the review fills only '${REVIEW_COLUMNS.join("' and '")}', not '${e.column}'`);
        if (typeof e.ok !== 'boolean') problems.push(`${at}: ok must be true or false`);
        if (e.ok === true && !(typeof e.evidence === 'string' && e.evidence.trim())) problems.push(`${at}: ok true needs its evidence (the contact-sheet image, the avoid list checked)`);
        out[e.agent + '|' + e.column] = { ok: e.ok === true, detail: e.detail === undefined ? '' : String(e.detail), evidence: e.evidence || '' };
    });
    if (problems.length) throw new UsageError(problems.join('\n'));
    return out;
}

// the matrix from the logs (and the review): cells keyed agent|column
function build(roster, logs, review) {
    const errors = [], cells = {}, info = {}, aliased = {};
    for (const L of logs) {
        errors.push(...L.bad);
        for (const p of L.prints) {
            const column = ALIASES[p.column] || p.column;
            if (ALIASES[p.column]) aliased[p.column] = (aliased[p.column] || 0) + 1;   // V2.3 (EP-C, review 1): each use is printed
            if (roster.order.indexOf(p.agent) < 0) { errors.push(`${path.basename(L.file)}:${p.line}: unknown agent '${p.agent}'`); continue; }
            if (INFO_COLUMNS.indexOf(column) >= 0) { info[column] = (info[column] || 0) + 1; continue; }
            if (COLUMNS.indexOf(column) < 0) { errors.push(`${path.basename(L.file)}:${p.line}: '${p.column}' is not a matrix column`); continue; }
            if (column === ORIGINALITY) { errors.push(`${path.basename(L.file)}:${p.line}: '${ORIGINALITY}' is printed by a test; only the coordinator's review fills it`); continue; }
            const k = p.agent + '|' + column, c = cells[k] || (cells[k] = { prints: [], logs: new Set() });
            c.prints.push({ ok: p.ok, detail: p.detail, log: path.basename(L.file), passed: L.passed });
            c.logs.add(path.basename(L.file));
        }
    }
    const cell = (agent, column) => {
        const c = cells[agent + '|' + column], r = review ? review[agent + '|' + column] : null;
        const printedOk = !!c && c.prints.every((p) => p.ok && p.passed);
        const why = [];
        if (column === ORIGINALITY) {
            if (!r) why.push('no review entry');
            else if (!r.ok) why.push('review: ' + (r.detail || 'not signed off'));
            return { green: !!r && r.ok, printed: false, reviewed: !!r, why, detail: r ? (r.detail || r.evidence) : '' };
        }
        if (!c) why.push('not printed');
        else {
            const red = c.prints.filter((p) => !p.ok), unpassed = [...new Set(c.prints.filter((p) => !p.passed).map((p) => p.log))];
            if (red.length) why.push(red.map((p) => p.detail || 'not ok').join(' | '));
            if (unpassed.length) why.push('its run did not pass (' + unpassed.join(', ') + ')');
        }
        if (column === BOT_VARIANT) {
            if (!r) why.push('readability: no review entry');
            else if (!r.ok) why.push('readability: ' + (r.detail || 'not signed off'));
            return { green: printedOk && !!r && r.ok, printed: !!c, reviewed: !!r, why, detail: c ? c.prints[c.prints.length - 1].detail : '' };
        }
        return { green: printedOk, printed: !!c, reviewed: false, why, detail: c ? c.prints[c.prints.length - 1].detail : '' };
    };
    return { errors, cells, info, aliased, cell };
}

function main(argv) {
    const o = parseArgs(argv);
    if (o.help) {   // V2.3 (EP-C): the header comment, whatever its length
        const lines = fs.readFileSync(__filename, 'utf8').split('\n').slice(2), n = lines.findIndex((l) => !l.startsWith('//'));
        console.log(lines.slice(0, n < 0 ? lines.length : n).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
        return 0;
    }
    const game = path.resolve(REPO, o.game || process.env.GAME_FILE || '(V2.3) valorant-fps.html');
    const src = fs.readFileSync(game, 'utf8');
    const roster = readRoster(src);
    const logs = listLogs(o.inputs).map((f) => readLog(f, fs.readFileSync(f, 'utf8')));
    const review = o.review ? readReview(o.review, roster) : null;
    const M = build(roster, logs, review);
    if (M.errors.length) { for (const e of M.errors) console.error('matrix: ' + e); return 2; }
    const rows = roster.order.filter((id) => !o.role || roster.role[id] === o.role);
    const grid = rows.map((id) => ({ id, role: roster.role[id], cells: COLUMNS.map((c) => M.cell(id, c)) }));
    const allGreen = grid.filter((r) => r.cells.every((c) => c.green));
    // the logs read and their runs
    for (const L of logs) console.log(`log ${path.basename(L.file)}: ${L.prints.length} cells, ${runStatus(L)}` + (L.summaries.length > 1 ? ` [${L.summaries.length} summaries]` : ''));
    for (const [c, n] of Object.entries(M.info)) console.log(`info column '${c}': ${n} prints (not a matrix column)`);
    // V2.3 (EP-C, review 1): the stopgap alias is never used in silence (C37 item 6 renames the printer at integration)
    for (const [c, n] of Object.entries(M.aliased)) console.log(`alias used: ${n} prints of '${c}' read as '${ALIASES[c]}' (a stopgap: rename the printer, C37 item 6, and delete the alias)`);
    // per column: cells printed (or reviewed) and green
    COLUMNS.forEach((c, j) => {
        const have = grid.filter((r) => r.cells[j].printed || r.cells[j].reviewed), green = grid.filter((r) => r.cells[j].green);
        const red = grid.filter((r) => (r.cells[j].printed || r.cells[j].reviewed) && !r.cells[j].green);
        console.log(`${String(have.length).padStart(2)} cells, ${String(green.length).padStart(2)} green | ${c}` + (have.length && have.length < grid.length ? `  [only: ${have.map((r) => r.id).join(' ')}]` : '') +
            (red.length ? `  [not green: ${red.map((r) => r.id + ' (' + r.cells[j].why.join('; ').slice(0, 160) + ')').join(', ')}]` : ''));
    });
    console.log(`rows all green: ${allGreen.length} / ${grid.length}${o.role ? ' (' + o.role + ')' : ''}`);
    for (const role of ROLES) {
        const rs = grid.filter((r) => r.role === role);
        if (rs.length) console.log(`${role}: ${rs.map((r) => r.id + ' ' + r.cells.filter((c) => !c.green).length).join(', ')} (cells not green per row)`);
    }
    if (o.md) {
        let commit = null;
        try { commit = execFileSync('git', ['-C', path.dirname(game), 'log', '-1', '--format=%h', '--', path.basename(game)], { encoding: 'utf8' }).trim() || null; } catch (e) { commit = null; }
        const sha = crypto.createHash('sha256').update(src).digest('hex').slice(0, 12);
        const esc = (s) => String(s).replace(/\|/g, '\\|');
        const out = [];
        out.push(`Coverage matrix: ${path.basename(game)}${commit ? ' at ' + commit : ''} (sha256 ${sha}), ${logs.length} logs${o.role ? ', ' + o.role : ''}; ${allGreen.length} of ${grid.length} rows green.`);
        out.push('');
        out.push('| # | agent | role | ' + COLUMNS.map(esc).join(' | ') + ' |');
        out.push('|' + ' --- |'.repeat(COLUMNS.length + 3));
        grid.forEach((r) => out.push(`| ${roster.order.indexOf(r.id) + 1} | ${r.id} | ${r.role} | ` + r.cells.map((c) => (c.green ? 'yes' : (c.printed || c.reviewed) ? 'NO' : '-')).join(' | ') + ' |'));
        out.push('');
        out.push('yes: green; NO: printed (or reviewed) and not green; -: no cell.');
        console.log(out.join('\n'));
    }
    return allGreen.length === grid.length ? 0 : 1;
}

module.exports = { COLUMNS, REVIEW_COLUMNS, INFO_COLUMNS, ALIASES, parseArgs, readRoster, readLog, runStatus, readReview, build, main, UsageError };
if (require.main === module) {
    let code;
    try { code = main(process.argv.slice(2)); } catch (e) {
        if (e instanceof UsageError) { console.error('matrix: ' + e.message + ' (see --help)'); code = 2; } else throw e;
    }
    process.exitCode = code;
}
