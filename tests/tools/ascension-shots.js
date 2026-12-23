#!/usr/bin/env node
'use strict';
// V3.0 Ascension: screenshots of the four screens the baseline and the candidate are compared on (a tool, not a test).
//   menu     the start screen
//   buy      Match, round 1, buy phase
//   live     Match, live round HUD
//   results  the Match result card
// Usage: GAME_FILE=game/valorant-fps.html node tests/tools/ascension-shots.js [--out <dir>] [--size 1280x720] [--prefix base]
const path = require('path');
const fs = require('fs');
const { boot, closeBrowser } = require('../harness');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = path.resolve(arg('out', path.join(__dirname, '..', 'out', 'ascension-shots')));
const [W, H] = arg('size', '1280x720').split('x').map(Number);
const PREFIX = arg('prefix', 'shot');

async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    const snap = async (page, name) => {
        const file = path.join(OUT, `${PREFIX}-${name}-${W}x${H}.jpg`);
        await page.screenshot({ path: file, type: 'jpeg', quality: 82, timeout: 600000 });
        console.log('saved', file);
    };

    const menu = await boot({ menu: true, viewport: { width: W, height: H } });
    await menu.frames(8);
    await snap(menu.page, 'menu');

    const m = await boot({ viewport: { width: W, height: H } });
    await m.evaluate(() => document.getElementById('mode-match-btn').click());
    await m.frames(8);
    await snap(m.page, 'buy');
    await m.evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); game.health = 100; game.shield = 50; });
    await m.frames(8);
    await snap(m.page, 'live');
    // one round from the end, then win it: the result card
    await m.evaluate(() => {
        matchMode.us = matchMode.cfg.winTarget - 1;
        matchMode.them = Math.max(0, matchMode.cfg.winTarget - 3);
        for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso');
    });
    await m.frames(4);
    for (let i = 0; i < 12; i++) {
        const phase = await m.evaluate(() => { replayDirector.stop(); if (matchMode.phase === 'post') matchMode.phaseEndsAt = performance.now(); return matchMode.phase; });
        if (phase === 'over') break;
        await m.frames(3);
    }
    await m.frames(4);
    await snap(m.page, 'results');
    console.log(JSON.stringify({ phase: await m.evaluate(() => matchMode.phase), errors: m.errors.concat(menu.errors) }));
}

main().then(closeBrowser, async (e) => { console.error(e); await closeBrowser(); process.exit(1); });
