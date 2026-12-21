'use strict';
// V2.5 Squad AI evaluation: seeded AI-against-AI matches (Squad AI 'spectate') played to the end on the fast
// simulation (no drawing). Each run records what the AI's own telemetry counted. Nothing here is estimated.
//
//   node tests/tools/v25-eval.js --runs "ascent:advanced/advanced:1,bind:expert/beginner:2" --out /path/eval.json [--swap]
//
// --swap: BLUE defends the first half (the game always has your side attack first; this test-only switch tells a
// difference between the squads from one between the halves)
//
// A run is map:blueTier/redTier:seed. The two tiers may differ (a developer override, for the tier matrix);
// in play, both teams use the one setting.
const { boot, closeBrowser } = require('../harness');
const fs = require('fs');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const runs = arg('runs', 'ascent:advanced/advanced:1').split(',').map((r) => {
    const [map, tiers, seed] = r.split(':');
    const [blue, red] = tiers.split('/');
    return { map, blue, red, seed: +seed };
});
const out = arg('out', null);
const file = arg('file', 'archive/versions/(V2.5) valorant-fps.html');
const swap = process.argv.includes('--swap');

(async () => {
    const results = [];
    for (const r of runs) {
        const t0 = Date.now();
        const { errors, evaluate } = await boot({ quality: 'low', file });
        await evaluate((r) => {
            if (r.swap) { const f = matchMode.sideForRound; matchMode.sideForRound = function (n) { const s = f.call(this, n); return n > this.cfg.halfRounds * 2 ? s : (s === 'attack' ? 'defend' : 'attack'); }; }
            if (game.mapPreset !== r.map) tacticalDirector.cycleMapPreset(r.map);
            game.userSettings.aiSquad = 'spectate';
            V25.ai.dev.setSeed(r.seed);
            V25.ai.dev.tiers(r.blue === r.red ? null : { blue: r.blue, red: r.red });
            game.userSettings.aiSkill = r.blue;
            tacticalDirector.setGameMode('match');
        }, Object.assign({ swap }, r));
        let guard = 0, phase = '';
        while (guard++ < 500) {
            phase = await evaluate(() => { V25.ai.dev.fast(10000); return matchMode.phase; });
            if (phase === 'over') break;
        }
        const t = await evaluate(() => {
            const T = V25.ai.dev.telemetry(), st = V25.ai.dev.state();
            return {
                map: game.mapPreset, blue: matchMode.us, red: matchMode.them, rounds: T.rounds.map((x) => ({ w: x.winner, why: x.reason, side: x.side, plan: x.plan, site: x.site, planted: x.planted, k: x.kills, fb: x.firstBlood, s: Math.round(x.ms / 1000) })),
                tel: T.tel, events: T.events.filter((e) => e.kind !== 'round' && e.kind !== 'roundEnd').length,
                actors: st.actors.map((a) => ({ n: a.name, t: a.team, k: a.kills, d: a.deaths, gun: a.gun }))
            };
        });
        const res = Object.assign({ run: r, phase, wallS: Math.round((Date.now() - t0) / 1000), errors: errors.slice(0, 5) }, t);
        results.push(res);
        const tl = res.tel;
        console.log(`${r.map} ${r.blue}/${r.red} seed ${r.seed}: ${phase} BLUE ${res.blue} - ${res.red} RED in ${res.rounds.length} rounds; ` +
            `kills ${tl.kills.blue}/${tl.kills.red}, hits ${tl.hits}/${tl.shots} (${(100 * tl.hits / Math.max(1, tl.shots)).toFixed(1)}%), ` +
            `plants ${res.rounds.filter((x) => x.planted).length}, utils ${tl.utils}, flash hits ${tl.flashHits || 0}, comms ${tl.comms}, ` +
            `stuck ${tl.stuck}, recover ${tl.recover}, think ${(tl.thinkMs / Math.max(1, tl.steps)).toFixed(3)} ms/step, step ${((tl.stepMs || 0) / Math.max(1, tl.steps)).toFixed(3)} ms (max ${(tl.stepMax || 0).toFixed(1)}), deferred ${tl.deferred || 0}, ` +
            `errors ${errors.length}, ${res.wallS} s`);
        if (out) fs.writeFileSync(out, JSON.stringify(results, null, 1));
    }
    await closeBrowser();
})().catch((e) => { console.error(e); process.exit(1); });
