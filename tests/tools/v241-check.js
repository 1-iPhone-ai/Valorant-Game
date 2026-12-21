#!/usr/bin/env node
'use strict';
// V2.4.1 check (a tool, not a test): loads two builds and, map by map, compares everything that is gameplay:
// the collision pieces (shape, centre, size), the bot nav grid's blocked cells, the shootable list and the spawns,
// sites and mechanics of the layout. Then, on the second build only, it reads the world block's audit (decor
// violations), its meshes (contact shadows, the decor that casts shadows), the draw calls and triangles, and the map
// switch time. Prints one JSON document.
//
// Usage (repository root): NODE_PATH=tests/node_modules node tests/tools/v241-check.js
//   [--a 'archive/versions/(V2.4) valorant-fps.html'] [--b 'archive/versions/(V2.4.1) valorant-fps.html'] [--quality high] [--maps ascent,bind]
const path = require('path');
process.env.GAME_FILE = process.env.GAME_FILE || 'archive/versions/(V2.4.1) valorant-fps.html';
const { boot, closeBrowser } = require(path.resolve(__dirname, '..', 'harness.js'));
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const A = args.a || 'archive/versions/(V2.4) valorant-fps.html', B = args.b || 'archive/versions/(V2.4.1) valorant-fps.html';
const MAPS = String(args.maps || 'ascent,bind,haven,icebox,lotus,split,skyline').split(',');
const QUALITY = args.quality || 'high';

function gameplay() {
    const r = (v) => Math.round(v * 1000) / 1000;
    const pieces = mapPieces.map((p) => [p.shape, r(p.x), r(p.y), r(p.z), r(p.scaleX), r(p.scaleY), r(p.scaleZ), p.visible !== false ? 1 : 0]);
    if (!navGrid.blocked || navGrid.builtFor !== game.mapPreset) navGrid.build();
    let blocked = 0, hash = 0;
    const b = navGrid.blocked;
    for (let i = 0; i < b.length; i++) if (b[i]) { blocked++; hash = (hash * 31 + i) >>> 0; }
    const L = mapLayout();
    const layout = JSON.stringify({ spawns: L.spawns, sites: tacticalDirector.sitePositions ? tacticalDirector.sitePositions() : null, tele: L.teleporters, doors: L.doors, ropes: L.ropes, wall: L.breakWall });
    return { pieces: JSON.stringify(pieces), nPieces: pieces.length, shootables: environmentShootables.length, blocked, navHash: hash, layout };
}

async function main() {
    const out = { a: A, b: B, quality: QUALITY, maps: {} };
    const res = {};
    for (const file of [A, B]) {
        const { page, errors, frames } = await boot({ file, quality: QUALITY });
        for (const m of MAPS) {
            const t0 = Date.now();
            const ms = await page.evaluate((m) => { const t = performance.now(); rebuildMapPreset(m); return performance.now() - t; }, m);
            await frames(8);
            const g = await page.evaluate(gameplay);
            const extra = file === B ? await page.evaluate(() => {
                const W = V24.world, au = W.audit(), M = W.meshes;
                renderer.info.autoReset = false; renderer.info.reset();
                renderer.render(scene, camera);
                const calls = renderer.info.render.calls, tris = renderer.info.render.triangles;
                renderer.info.autoReset = true;
                return {
                    audit: { items: au.items, rejected: au.rejected, violations: au.violations, examples: au.examples },
                    ao: M.ao ? { visible: M.ao.visible, tris: M.ao.geometry.index.count / 3 } : null,
                    cast: ['worldc', 'vegc'].filter((k) => M[k]).map((k) => ({ k, castShadow: M[k].castShadow, visible: M[k].visible, tris: M[k].geometry.index.count / 3 })),
                    info: W.info(), status: W.statusText(), calls, tris,
                    programs: renderer.info.programs.length, watermark: perfTelemetry.programWatermark
                };
            }) : null;
            (res[m] = res[m] || {})[file === A ? 'a' : 'b'] = Object.assign({ switchMs: Math.round(ms), wallMs: Date.now() - t0 }, g, extra ? { extra } : {});
        }
        (out.errors = out.errors || {})[file] = errors.slice(0, 10);
    }
    for (const m of MAPS) {
        const a = res[m].a, b = res[m].b;
        out.maps[m] = {
            samePieces: a.pieces === b.pieces, nPieces: [a.nPieces, b.nPieces], sameShootables: a.shootables === b.shootables,
            sameNav: a.blocked === b.blocked && a.navHash === b.navHash, blocked: [a.blocked, b.blocked], sameLayout: a.layout === b.layout,
            switchMs: [a.switchMs, b.switchMs], b: b.extra
        };
    }
    console.log(JSON.stringify(out, null, 1));
    await closeBrowser();
}
main().catch(async (e) => { console.error(e); await closeBrowser(); process.exit(1); });
