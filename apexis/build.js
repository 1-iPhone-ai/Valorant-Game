#!/usr/bin/env node
// Builds one offline HTML file from the APEXIS sources. No dependencies.
//
//   node apexis/build.js [--game drill] [--out tests/out/apexis/arena.html]
//   node apexis/build.js --game studio           (holds the player page it exports with)
//   node apexis/build.js --game player --project my.apexis.json
//
// The sources are ES modules restricted to named imports/exports (no default exports, no
// side-effect imports, no cycles). Each module becomes a function in a single classic script, so
// the page runs from file:// without a server. The output is deterministic: the same sources give
// the same bytes.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { exportGame } from './src/project/export.js';
import { readProject } from './src/project/format.js';

export const APEXIS_ROOT = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.dirname(APEXIS_ROOT);
export const DEFAULT_OUT = path.join(REPO_ROOT, 'tests', 'out', 'apexis', 'arena.html');

const IMPORT = /^import\s+([^'";]+?)\s+from\s+(['"])([^'"]+)\2;?[ \t]*$/gm;
// Anything that must never reach a player build.
const FORBIDDEN = [
    [/\bTHREE\s*\./, 'a Three.js reference'],
    [/three(\.module|\.core)?(\.min)\.js|three\.(module|core)\.js|three@\d/i, 'a Three.js file or package reference'],
    [/\b(?:https?|wss?):\/\//i, 'a remote URL'],
    [/\beval\s*\(|new\s+Function\s*\(/, 'eval or new Function'],
];

const moduleId = (file) => path.relative(APEXIS_ROOT, file).split(path.sep).join('/');

/** Names a module's import clause binds, as destructuring or namespace declarations. */
function importStatement(clause, id) {
    const namespace = clause.match(/^\*\s+as\s+(\w+)$/);
    if (namespace) return `const ${namespace[1]} = __require(${JSON.stringify(id)});`;
    const named = clause.match(/^\{([\s\S]*)\}$/);
    if (!named) throw new Error(`unsupported import clause "${clause}" (default imports are not allowed)`);
    const bindings = named[1].split(',').map((s) => s.trim()).filter(Boolean)
        .map((s) => s.replace(/^(\w+)\s+as\s+(\w+)$/, '$1: $2'));
    return `const { ${bindings.join(', ')} } = __require(${JSON.stringify(id)});`;
}

/** Turns one module into a factory body. Returns the code, what it imports and what it exports. */
export function transformModule(source, file) {
    const dependencies = [], imports = [];
    let code = source.replace(IMPORT, (match, clause, quote, spec) => {
        if (!spec.startsWith('.')) throw new Error(`${moduleId(file)}: only relative imports are allowed, not "${spec}"`);
        const target = path.resolve(path.dirname(file), spec);
        dependencies.push(target);
        const named = clause.trim().match(/^\{([\s\S]*)\}$/);
        if (named) imports.push({ target, names: named[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean) });
        // keep the line count so stack traces still point at the right source line
        const newlines = match.split('\n').length - 1;
        return importStatement(clause.trim(), moduleId(target)) + '\n'.repeat(newlines);
    });
    const exported = [];
    code = code.replace(/^export\s+((?:async\s+)?function\s*\*?\s*(\w+)|class\s+(\w+)|(?:const|let)\s+(\w+))/gm,
        (match, declaration, fn, cls, variable) => {
            exported.push(fn || cls || variable);
            return declaration;
        });
    code = code.replace(/^export\s*\{([^}]*)\};?/gm, (match, list) => {
        for (const item of list.split(',').map((s) => s.trim()).filter(Boolean)) {
            const [, local, as] = item.match(/^(\w+)(?:\s+as\s+(\w+))?$/) || [];
            if (!local) throw new Error(`${moduleId(file)}: unsupported export list item "${item}"`);
            exported.push({ local, as: as || local });
        }
        return '';
    });
    const left = code.match(/^\s*(import|export)\b.*$/m);
    if (left) throw new Error(`${moduleId(file)}: unsupported module syntax: ${left[0].trim()}`);
    const tail = exported.map((e) => (typeof e === 'string' ? `__exports.${e} = ${e};` : `__exports.${e.as} = ${e.local};`));
    return { code: `${code}\n${tail.join('\n')}`, dependencies, imports, exports: exported.map((e) => (typeof e === 'string' ? e : e.as)) };
}

/** Resolves the module graph from `entry`, in dependency order. */
export function bundle(entry) {
    const modules = [];
    const state = new Map();
    const visit = (file, chain) => {
        if (state.get(file) === 'done') return;
        if (state.get(file) === 'visiting') throw new Error(`import cycle: ${[...chain, file].map(moduleId).join(' -> ')}`);
        state.set(file, 'visiting');
        const source = fs.readFileSync(file, 'utf8');
        const module = transformModule(source, file);
        for (const dependency of module.dependencies) visit(dependency, [...chain, file]);
        state.set(file, 'done');
        modules.push({ id: moduleId(file), file, source, ...module });
    };
    visit(path.resolve(entry), []);
    // a misspelled import would otherwise build, and fail only when the line runs
    const exportsOf = new Map(modules.map((m) => [m.file, new Set(m.exports)]));
    for (const module of modules) {
        for (const { target, names } of module.imports) {
            const missing = names.filter((name) => !exportsOf.get(target).has(name));
            if (missing.length) throw new Error(`${module.id} imports ${missing.join(', ')}, which ${moduleId(target)} does not export`);
        }
    }
    const factories = modules.map((m) => `__modules[${JSON.stringify(m.id)}] = function (__exports, __require) {\n${m.code}\n};`);
    const code = [
        "'use strict';",
        '(() => {',
        'const __modules = Object.create(null);',
        'const __cache = Object.create(null);',
        'const __require = (id) => {',
        '    if (!(id in __cache)) { const exports = __cache[id] = {}; __modules[id](exports, __require); }',
        '    return __cache[id];',
        '};',
        ...factories,
        `__require(${JSON.stringify(moduleId(path.resolve(entry)))});`,
        '})();',
    ].join('\n');
    return { code, modules };
}

/** Where a game's page lives: games/<name>, or the named folder beside them. */
const gameFolder = (game) => (game === 'studio' ? path.join(APEXIS_ROOT, 'studio') : path.join(APEXIS_ROOT, 'games', game));

export function buildPage({ game = 'drill', entry, project } = {}) {
    const gameRoot = gameFolder(game);
    const template = fs.readFileSync(path.join(gameRoot, 'index.html'), 'utf8');
    // a page may share another's style sheet: <meta name="apexis-styles" content="a.css b.css">
    const listed = template.match(/<meta name="apexis-styles" content="([^"]*)">/);
    const style = (listed ? listed[1].split(/\s+/) : ['style.css'])
        .map((file) => fs.readFileSync(path.join(gameRoot, file), 'utf8')).join('\n');
    const { code, modules } = bundle(entry || path.join(gameRoot, 'main.js'));
    // the Studio carries the player page, so that it can export games without a build step
    const player = template.includes('__APEXIS_PLAYER__') ? buildPage({ game: 'player' }) : null;

    const hash = crypto.createHash('sha256');
    for (const part of [template, style, ...modules.map((m) => `${m.id}\n${m.source}`), player ? player.sourceHash : '']) hash.update(part).update('\0');
    const sourceHash = hash.digest('hex');

    for (const [name, text] of [['style.css', style], ...modules.map((m) => [m.id, m.source])]) {
        for (const [pattern, what] of FORBIDDEN) {
            const found = text.match(pattern);
            if (found) throw new Error(`${name} contains ${what}: "${found[0]}"`);
        }
    }
    const info = { game, sourceHash, modules: modules.length };
    // the same script also runs in the background workers, where there is no window
    const script = `globalThis.APEXIS_BUILD = Object.freeze(${JSON.stringify(info)});\n${code}`;
    if (/<\/script/i.test(script)) throw new Error('the script contains "</script"');
    if (/<\/style/i.test(style)) throw new Error('the style sheet contains "</style"');
    new vm.Script(script, { filename: 'apexis-bundle.js' }); // fail on syntax errors now, not in the browser

    const fill = (text, marker, value) => {
        if (!text.includes(marker)) throw new Error(`index.html is missing ${marker}`);
        return text.split(marker).join(value);
    };
    let html = fill(template, '__APEXIS_BUILD__', sourceHash.slice(0, 16));
    html = fill(html, '/*__APEXIS_STYLE__*/', style);
    html = fill(html, '/*__APEXIS_SCRIPT__*/', script);
    if (player) html = fill(html, '__APEXIS_PLAYER__', JSON.stringify(player.html).replace(/</g, '\\u003c'));
    if (project !== undefined) html = exportGame(html, project);
    return { html, sourceHash, modules };
}

export function writeBuild(options = {}) {
    const named = options.game && options.game !== 'drill' ? path.join(path.dirname(DEFAULT_OUT), `${options.game}.html`) : DEFAULT_OUT;
    const out = path.resolve(options.out || named);
    const result = buildPage(options);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    // swap the file in whole, so a browser or test reading it never sees half a build
    const partial = `${out}.${process.pid}.tmp`;
    fs.writeFileSync(partial, result.html);
    fs.renameSync(partial, out);
    return { out, bytes: Buffer.byteLength(result.html), ...result };
}

/** Whether the module at `url` is the script Node was started with, however its path was written. */
export function runDirectly(url) {
    try {
        return Boolean(process.argv[1]) && createRequire(url).resolve(path.resolve(process.argv[1])) === fileURLToPath(url);
    } catch {
        return false;
    }
}

if (runDirectly(import.meta.url)) {
    const args = process.argv.slice(2);
    const value = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
    try {
        const file = value('--project');
        const project = file ? readProject(fs.readFileSync(file, 'utf8')).project : undefined;
        // a project file builds into the player, the game the Studio exports
        const result = writeBuild({ game: value('--game') || (project && 'player'), out: value('--out'), project });
        console.log(`Built ${path.relative(process.cwd(), result.out)} (${(result.bytes / 1024).toFixed(0)} KiB, `
            + `${result.modules.length} modules, source ${result.sourceHash.slice(0, 16)})`);
    } catch (error) {
        console.error(`Build failed: ${error.message}`);
        process.exit(1);
    }
}
