'use strict';
// V2.3 (EP-C) benchmark tool (tests/tools/bench.js, design 18): its report file, with no browser (a second or two).
// The tool writes its JSON report to <out>.<pid>.tmp and renames it over --out after every run, so --out must be a
// regular file or not exist yet: a folder, a device or a link there would be replaced by the rename (hitch.js has the
// same rule). The options refuse such a path before any build is copied or browser launched, and so does every write.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const bench = require('./tools/bench.js');

test('--out: a regular file or a new path; never a folder, a device or a link', () => {
    assert.throws(() => bench.parseArgs(['--out', os.devNull]), /exists and is not a regular file/);
    assert.throws(() => bench.parseArgs(['--out', os.tmpdir()]), /exists and is not a regular file/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-tool-test-'));
    try {
        const f = path.join(dir, 'r.json');
        assert.equal(bench.parseArgs(['--out', path.join(dir, 'no-such-dir', 'r.json')]).out.endsWith('r.json'), true, 'a path that does not exist yet');
        fs.writeFileSync(f, '{}');
        assert.equal(bench.parseArgs(['--out', f]).out, f, 'an existing regular file');
        fs.symlinkSync(f, path.join(dir, 'link.json'));
        assert.throws(() => bench.parseArgs(['--out', path.join(dir, 'link.json')]), /exists and is not a regular file/, 'a link, even to a regular file');
        assert.equal(bench.outIsRegular(f), true);
        assert.equal(bench.outIsRegular(path.join(dir, 'nothing.json')), true);
        assert.equal(bench.outIsRegular(dir), false);
        assert.equal(bench.outIsRegular(path.join(dir, 'link.json')), false);
        assert.equal(bench.outIsRegular(os.devNull), false);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the report file: written beside --out and renamed; never over a folder or a link', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-tool-test-'));
    try {
        const f = path.join(dir, 'r.json');
        bench.writeReport({ out: f }, { a: 1 });
        bench.writeReport({ out: f }, { a: 2 });
        assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { a: 2 });
        assert.deepEqual(fs.readdirSync(dir), ['r.json'], 'no temporary file left');
        bench.writeReport({ out: null }, { a: 3 });
        assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { a: 2 }, 'no --out: nothing written');
        // the path changed into a folder or a link after the options were read (a long run): the write refuses it
        fs.mkdirSync(path.join(dir, 'd'));
        assert.throws(() => bench.writeReport({ out: path.join(dir, 'd') }, {}), /not a regular file/);
        assert.equal(fs.lstatSync(path.join(dir, 'd')).isDirectory(), true, 'the folder is left alone');
        fs.symlinkSync(f, path.join(dir, 'link.json'));
        assert.throws(() => bench.writeReport({ out: path.join(dir, 'link.json') }, {}), /not a regular file/);
        assert.equal(fs.lstatSync(path.join(dir, 'link.json')).isSymbolicLink(), true, 'the link is left alone');
        assert.deepEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { a: 2 }, 'and so is its target');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the command: a folder as --out is refused before any build is copied or browser launched', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-tool-test-'));
    try {
        const r = spawnSync(process.execPath, [path.join(__dirname, 'tools', 'bench.js'), '--quick', '--out', dir], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 60000 });
        assert.equal(r.status, 1, r.stdout + r.stderr);
        assert.match(r.stderr, /exists and is not a regular file/);
        assert.deepEqual(fs.readdirSync(dir), [], 'nothing written into the folder');
        assert.equal(fs.existsSync(dir.replace(/\.json$/i, '') + '.builds'), false, 'no <out>.builds folder made');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
