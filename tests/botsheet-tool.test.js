'use strict';
// V2.3 (EP-C, review 2) bot readability sheet tool (tests/tools/botsheet.js, coordinator item C17): its options, with no
// browser (a second). Every mistake is a usage error (exit 2) before the boot, with no file written, never a silent
// fall back to Sage and Omen or to a default:
//  - an unknown option (a misspelt --agnets, the singular --agent), an argument that is no option's value, an option
//    given twice, an option with no value (--out, --size, --tier), --agents with no ids (bare, empty, only commas), a
//    --size that is not WxH, a --tier that is not low, medium or high;
//  - each option takes its value as the next argument or after '=' (--agents=jett,reyna reads jett and reyna);
//  - absent options keep their defaults (./botsheet, 960x540, the machine's own tier, Sage and Omen); --help exits 0.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const B = require('./tools/botsheet.js');

const TOOL = path.join(__dirname, 'tools', 'botsheet.js');

test('the options: values after a space or after =; the defaults when absent', () => {
    const d = B.parseArgs([]);
    assert.deepEqual([d.help, d.out, d.w, d.h, d.tier, d.agents], [false, path.resolve('botsheet'), 960, 540, null, ['sage', 'omen']]);
    const a = B.parseArgs(['--out', 'x/sheet', '--size', '1280x720', '--tier', 'medium', '--agents', 'jett, reyna,cypher']);
    assert.deepEqual([a.out, a.w, a.h, a.tier, a.agents], [path.resolve('x/sheet'), 1280, 720, 'medium', ['jett', 'reyna', 'cypher']]);
    const e = B.parseArgs(['--out=x/sheet', '--size=1280x720', '--tier=High', '--agents=jett,reyna']);
    assert.deepEqual([e.out, e.w, e.h, e.tier, e.agents], [path.resolve('x/sheet'), 1280, 720, 'high', ['jett', 'reyna']], 'the = form reads the same values');
    assert.deepEqual(B.parseArgs(['--agents=jett']).agents, ['jett'], 'review 2: --agents=jett draws Jett, not Sage and Omen');
    assert.deepEqual(B.parseArgs(['--agents', 'all']).agents, ['all']);
    assert.equal(B.parseArgs(['--help']).help, true);
    assert.equal(B.parseArgs(['-h', '--agents', 'jett']).help, true);
});

test('every mistake is a usage error, never a silent default', () => {
    const cases = [
        [['--agent', 'jett'], /unknown option --agent \(the options: --out, --size, --tier, --agents\)/],
        [['--agnets=jett'], /unknown option --agnets/],
        [['--agent=jett'], /unknown option --agent\b/],
        [['--Agents', 'jett'], /unknown option --Agents/],
        [['--agents', 'jett', 'reyna'], /unexpected argument 'reyna'/],
        [['jett'], /unexpected argument 'jett'/],
        [['-a', 'jett'], /unexpected argument '-a'/],
        [['--agents', 'jett', '--agents', 'reyna'], /--agents given twice/],
        [['--agents=jett', '--agents', 'reyna'], /--agents given twice/],
        [['--agents'], /--agents needs a comma list of agent ids/],
        [['--agents', ''], /--agents needs a comma list/],
        [['--agents='], /--agents needs a comma list/],
        [['--agents', ' , ,'], /--agents needs a comma list/],
        [['--agents', '--tier', 'medium'], /--agents needs a comma list/],
        [['--out'], /--out needs a value/],
        [['--out='], /--out needs a value/],
        [['--out', '--agents', 'jett'], /--out needs a value/],
        [['--size'], /--size needs a value/],
        [['--size', '960'], /--size is WxH in pixels \(960x540\), not '960'/],
        [['--size', '0x540'], /--size is WxH/],
        [['--size', '960x540x2'], /--size is WxH/],
        [['--tier'], /--tier needs a value/],
        [['--tier', 'med'], /--tier is one of low, medium, high, not 'med'/],
        [['--tier=ultra'], /--tier is one of/]
    ];
    for (const [argv, re] of cases) assert.throws(() => B.parseArgs(argv), (e) => e instanceof B.UsageError && re.test(e.message), JSON.stringify(argv));
});

test('the command: a usage error exits 2 before the boot with no file written; --help exits 0', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'botsheet-tool-test-'));
    try {
        const out = path.join(tmp, 'sheet');
        for (const argv of [['--agent', 'jett'], ['--agnets=jett'], ['--agents'], ['--agents', 'jett', 'reyna'], ['--tier', 'med'], ['--size', 'big']]) {
            const r = spawnSync(process.execPath, [TOOL, '--out', out, ...argv], { encoding: 'utf8', timeout: 30000 });
            assert.equal(r.status, 2, JSON.stringify(argv) + ': ' + r.stdout + r.stderr);
            assert.match(r.stderr, /^botsheet: /, JSON.stringify(argv));
            assert.ok(r.stderr.indexOf(B.USAGE) >= 0, JSON.stringify(argv) + ': the usage line is printed');
            assert.equal(r.stdout, '', JSON.stringify(argv) + ': nothing drawn');
            assert.equal(fs.existsSync(out), false, JSON.stringify(argv) + ': no file written');
        }
        // --help, run in the empty directory: prints the header, writes nothing (not even the default ./botsheet)
        const h = spawnSync(process.execPath, [TOOL, '--help'], { encoding: 'utf8', timeout: 30000, cwd: tmp });
        assert.equal(h.status, 0, h.stderr);
        assert.match(h.stdout, /the bot readability sheet/);
        assert.match(h.stdout, /Usage \(from the repository root\): node tests\/tools\/botsheet\.js/);
        assert.deepEqual(fs.readdirSync(tmp), [], '--help writes nothing');
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});
