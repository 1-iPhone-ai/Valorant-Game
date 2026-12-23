// Rebuilds legacy-profile.json.gz (2 MB of JSON, mostly the 1000-player world, kept compressed): plays an archived build the way an older player would have (saving turned on, a few
// settings changed, some progression, ranked matches through the real finish path) and dumps what it stored.
// Everything in the profile is synthetic. Run from tests/:  node fixtures/make-legacy-profile.js
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { boot, closeBrowser } = require('../harness');

const BUILD = 'archive/versions/(V2.6.1) valorant-fps.html';

(async () => {
    const { page, evaluate, errors } = await boot({ file: BUILD, quality: 'low' });
    await page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 120000 });
    await evaluate(() => {
        window.updateEnemies = () => {};
        Object.assign(game.userSettings, { localStorageEnabled: true, botDifficulty: 'platinum', sensitivity: 0.0031, crosshairColor: '#2bf0a5', crosshairDot: false });
        // Level 4 (the Ember skin unlocks), then equip it
        progression.award(progression.need(1) + progression.need(2) + progression.need(3), 'fixture');
        document.querySelector('#setting-skin-cards [data-skin="ember"]').click();
        settingsManager.saveToStorage();
        // Two ranked matches (placements): a win and a loss
        const W = V26.competitive.MATCH_FORMATS.competitive.winTarget;
        for (const [us, them] of [[W, 4], [W - 3, W]]) {
            tacticalDirector.setGameMode('wave');
            matchMode.start('match', true);
            matchMode.us = us; matchMode.them = them; matchMode.round = us + them;
            matchMode.stats.kills = 17; matchMode.stats.deaths = 11;
            matchMode.finish(performance.now());
        }
        tacticalDirector.setGameMode('wave');
    });
    // The competitive record is written a moment after the match
    const stored = () => evaluate(() => new Promise((resolve) => {
        const req = indexedDB.open('valorant_v26_ecosystem_db');
        req.onsuccess = () => {
            const db = req.result, out = {};
            const tx = db.transaction('state', 'readonly'), cur = tx.objectStore('state').openCursor();
            cur.onsuccess = () => { const c = cur.result; if (c) { out[c.key] = c.value; c.continue(); } };
            tx.oncomplete = () => { db.close(); resolve(out); };
        };
    }));
    let rows = {};
    for (let i = 0; i < 100; i++) {
        rows = await stored();
        if (rows.main && rows.main.state && rows.main.state.human && rows.main.state.human.matchHistory.length === 2) break;
        await page.waitForTimeout(200);
    }
    const localData = await evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));
    if (errors.length) throw new Error(errors.join('\n'));
    const out = { build: 'V2.6.1', localStorage: localData, indexedDB: { valorant_v26_ecosystem_db: { state: { main: rows.main } } } };
    fs.writeFileSync(path.join(__dirname, 'legacy-profile.json.gz'), zlib.gzipSync(JSON.stringify(out), { level: 9 }));
    console.log('keys', Object.keys(localData), 'record', Object.keys(rows), 'bytes', JSON.stringify(out).length);
    await closeBrowser();
})().catch(async (e) => { console.error(e); await closeBrowser(); process.exitCode = 1; });
