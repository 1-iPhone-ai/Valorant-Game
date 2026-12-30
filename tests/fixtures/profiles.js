// Repeatable starting points for comparisons: a clean profile, a profile an older build wrote (legacy-profile.json.gz,
// see make-legacy-profile.js) and a seeded match.
//
//   const { boot } = require('../harness');
//   const { seedProfile, CLEAN, LEGACY, seededMatch } = require('./fixtures/profiles');
//   const { page } = await boot({ file, initScript: seedProfile, initArg: LEGACY });
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const DB = 'valorant_v26_ecosystem_db';
const CLEAN = { localStorage: {}, indexedDB: null };
const LEGACY = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'legacy-profile.json.gz'))));

// An init script (it runs before the game's own scripts, so it must not use anything from this file). Only the first
// load in a tab seeds the storage: a page.reload() keeps what the game saved. The database requests are queued
// before the game opens the database, so the game reads the seeded record.
function seedProfile(profile) {
    if (sessionStorage.getItem('fixture-profile')) return;
    sessionStorage.setItem('fixture-profile', '1');
    localStorage.clear();
    for (const k of Object.keys(profile.localStorage)) localStorage.setItem(k, profile.localStorage[k]);
    const DB = 'valorant_v26_ecosystem_db';
    indexedDB.deleteDatabase(DB);
    if (!profile.indexedDB) return;
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('state');
    req.onsuccess = () => {
        const db = req.result, tx = db.transaction('state', 'readwrite'), rows = profile.indexedDB[DB].state;
        for (const k of Object.keys(rows)) tx.objectStore('state').put(rows[k], k);
        tx.oncomplete = () => db.close();
    };
}

// Start a squad match from a fixed seed and describe what was dealt: the same seed gives the same teams, agents,
// roles, assignments, guns and round plans. V2.6 picks the players by the clock, so the matchmaker is seeded as well as
// the squad AI (V2.5 dev hooks). Call it on a booted page (the competitive record loaded).
function seededMatch(evaluate, seed) {
    return evaluate((seed) => {
        game.userSettings.aiSquad = 'spectate'; game.userSettings.aiSkill = 'advanced';
        V25.ai.dev.setSeed(seed);
        if (game.gameMode === 'match') tacticalDirector.setGameMode('wave');
        const c = V26.competitive;
        c.prepareMatch({ ranked: false, spectator: true, matchmaking: c.findMatch({ spectator: true, seed, targetMmr: 1500, rd: 80 }) });
        tacticalDirector.setGameMode('match');
        V25.ai.dev.fast(100);   // into the round: each side has chosen its plan
        const s = V25.ai.dev.state();
        // (the plans carry the clock times they were made at: left out)
        const plan = JSON.parse(JSON.stringify(s.plan, (k, v) => /^at$|At$/.test(k) ? undefined : v));
        return { seed: s.seed, plan, roster: s.actors.map((a) => [a.team, a.name, a.agentId, a.role, a.assign, a.gun]) };
    }, seed);
}

module.exports = { DB, CLEAN, LEGACY, seedProfile, seededMatch };
