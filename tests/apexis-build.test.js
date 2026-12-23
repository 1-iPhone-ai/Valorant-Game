// The APEXIS build: one self-contained, deterministic HTML file with no Three.js in it.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, OUT, build, load } = require('./apexis-harness.js');

test('the artifact is one deterministic file with a strict policy and no Three.js or remote URL', async () => {
    const first = await build();
    const { buildPage } = await load('apexis/build.js');
    const second = buildPage();
    assert.equal(second.sourceHash, first.sourceHash);
    assert.equal(second.html, first.html, 'the same sources give the same bytes');
    const html = fs.readFileSync(OUT, 'utf8');
    assert.equal(html, first.html);
    assert.doesNotMatch(html, /\bTHREE\s*\.|three(\.min)?\.js|three\.module/i);
    assert.doesNotMatch(html, /(https?|wss?):\/\//i);
    assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href="(?!data:)/i, 'nothing is loaded from elsewhere');
    assert.match(html, /Content-Security-Policy[^>]+default-src 'none'[^>]+connect-src 'none'/);
    assert.ok(html.includes(first.sourceHash.slice(0, 16)), 'the build records its source hash');
    assert.ok(Buffer.byteLength(html) < 1024 * 1024, 'under 1 MiB');
});

test('the bundled modules export exactly what the source modules export', async () => {
    const { bundle } = await load('apexis/build.js');
    const { modules } = bundle(path.join(ROOT, 'apexis', 'games', 'drill', 'main.js'));
    assert.ok(modules.length > 30);
    for (const module of modules) {
        if (module.id === 'games/drill/main.js') continue; // runs the game when imported
        const native = await load(path.relative(ROOT, module.file).split(path.sep).join('/'));
        assert.deepEqual([...module.exports].sort(), Object.keys(native).sort(), module.id);
    }
});

test('the bundler refuses cycles, default and bare imports, missing names and remote URLs', async () => {
    const { bundle, buildPage } = await load('apexis/build.js');
    const base = path.join(ROOT, 'tests', 'out', 'apexis');
    fs.mkdirSync(base, { recursive: true });
    const dir = fs.mkdtempSync(path.join(base, 'bundler-'));
    const write = (name, source) => { fs.writeFileSync(path.join(dir, name), source); return path.join(dir, name); };
    try {
        write('b.js', "import { a } from './a.js';\nexport const b = a;\n");
        assert.throws(() => bundle(write('a.js', "import { b } from './b.js';\nexport const a = b;\n")), /import cycle/);
        assert.throws(() => bundle(write('d.js', "import x from './b.js';\n")), /default imports/);
        assert.throws(() => bundle(write('e.js', "import { x } from 'three';\n")), /only relative imports/);
        assert.throws(() => bundle(write('f.js', 'export default 1;\n')), /unsupported module syntax/);
        write('h.js', 'export const x = 1;\n');
        assert.throws(() => bundle(write('i.js', "import { x, y as z } from './h.js';\nexport const w = z;\n")), /imports y, which .* does not export/);
        assert.throws(() => buildPage({ entry: write('g.js', "export const u = 'https://example.com/lib.js';\n") }), /remote URL/);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
