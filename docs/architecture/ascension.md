# Ascension (V3.0 project) architecture

Status: **in development** on `work/main/ascension`. "V3.0 Ascension" is the project name; nothing here is a shipped version.

The game stays one standalone file, `game/valorant-fps.html`. Ascension adds marked blocks near the end of the main script and reaches the older code only through guarded hooks.

## Blocks

`// ===== V3.0 BLOCK <NAME> =====` … `// ===== END V3.0 BLOCK <NAME> =====`, with styles between `/* ===== V3.0 CSS <NAME> ===== */` markers before `</style>`. Blocks run in this order, before `initGame()` is called:

| Block | Owns |
|---|---|
| CORE | `V30.on/emit/filter/claim`, settings registration, seeded RNG, extra menu views |
| STORE | Career save slots: validation, checksum, last-known-good, quarantine, export/import, migrations |
| WORLD | Persistent players, teams, seasons, fixtures, standings, transfers, news (data and simulation only) |
| CAREER | The career in play: create, trials, contracts, fixture launch, apply-once results, relationships, rivals |
| HQ | Career screens: new career, headquarters, roster, standings, results |
| PLAYBOOK | Plays, routes, assignments, utility requests, go and fallback calls, per-round order log |
| COMMS | Callouts and voice styles, captions, mute, speech |
| DEBRIEF | Match timeline, replay review, coaching notes, practice retry |
| AIMIND | Stable tendencies, decaying memory of observed events, pressure, match director |
| CONTROLLER | Controller 3.0: remapping, deadzones, curves, calibration, input display |
| TRAINING | Drills, seeds, trends, recommendations |
| MODES | Extra modes, custom rules, scenario editor, share codes |
| GUNPLAY | Hit marker and damage flash settings (tuning fixes live in the game code itself) |
| BROADCAST | Spectator director, replay cuts, commentary |
| ACCESS | Onboarding, settings search, HUD and crosshair profiles, accessibility |
| COSMETICS | Achievements, banners, titles, cards, sprays |
| UI | The design system (CSS), the two main actions' captions on the start and pause menu, the match HUD's quiet top bar |

Code inside a block may call any global. Code outside the blocks uses V3.0 only through the hooks below, each guarded (`V30.emit && ...`), so a missing block changes nothing.

## Core API

| Call | Meaning |
|---|---|
| `V30.on(name, fn)` | subscribe; returns an unsubscribe function |
| `V30.emit(name, payload)` | notify; a listener's error is reported as `[V30] ...` and does not stop the others |
| `V30.filter(name, value, ctx)` | each listener may return a replacement; `undefined` keeps the value |
| `V30.claim(name, ctx)` | `true` when a listener returned `true` (it handled the input) |
| `V30.has(name)` | any listener |
| `V30.defineSettings(defaults, validate)` | adds settings that save, load and reset with the others |
| `V30.rng(seed)` | the V26 seeded stream; use it for anything that must repeat |
| `V30.hash(s)`, `V30.esc(s)` | FNV-1a, HTML escaping |
| `V30.addView({ id, label, value, primary, wide, render, back, onClick, onKey })` | a main-menu button and its view; `primary` buttons sit under QUICK PLAY |
| `V30.openView(id)`, `V30.viewContainer(id)` | open a view (renders it) |

## Events, filters and claims

| Name | When | Payload |
|---|---|---|
| `boot`, `v26Ready` | after the menu opens; after V26 loads | |
| `settingsLoaded`, `wipeStorage` | settings applied or reset; "erase saved data" | |
| `matchStart`, `matchStop` | match mode starts, stops | `{ mode }` |
| `matchStopped` | the stopped match has been torn down, before whatever mode comes next | `{ mode }` |
| `roundStart`, `roundLive`, `roundEnd` | buy phase, round live, round over | `{ mode, now }`, `roundEnd` adds `won, reason` |
| `matchFinish` | results overlay built | `{ mode, won, draw, surrendered, overlay, cm, v26Post }` |
| `matchResult` | V26 recorded the result (once per match id) | `{ cm, info, stats, v25Sum, mapId, mvp, out }`; `out` is returned as `v26Post.v30` |
| `kill` | any death | `{ victim, killer, head, weapon, now }` (V25 actors, or `{ kind: 'player' }`) |
| `simStep`, `frame`, `preRender`, `postRender` | 60 Hz step; each frame | `{ dt, timeMs }`, `{ now, delta }`, `{ now }` |
| `shiftTimes` | after a pause | milliseconds to add to stored deadlines |
| `pad.connect`, `pad.disconnect`, `pad.active` | a controller is taken up or lost; the prompts change between pad and keyboard | `{ pad, gp }`, `{ pad }`, `true` / `false` |
| `v25.matchStart`, `v25.roundStart`, `v25.assigned`, `v25.command` | squads | `{ S }`, `{ S, side, now }`, `{ list, side, p, team }`, `{ kind }` |
| `v25.trade` | a bot is running to answer a teammate's death (at each think while it does) | `{ a }`; the order is `a.trade` = `{ x, z, t, confirmed, of, by }`, `of` the fallen actor's id and `by` the killer's (0: none) |
| `menu.init`, `menu.render` | menu built, redrawn | `{ menu }` |
| `dmStop` | the Deathmatch engine has finished stopping (`matchStopped`, above, is the Match one) | `{ mode }` |
| `spec.input` | the viewer took the spectator camera: `[L]` / `[V]` or the pad's equivalents | `{ kind: 'next' \| 'camera' }` |
| `broadcast.cut`, `broadcast.line`, `broadcast.replay` | BROADCAST: a director cut, a commentary line, a replay cut queued | `{ id, level, why }`, `{ text, kind }`, the clip |

| Filter | Value | Context |
|---|---|---|
| `v25.planWeights` | strategy weights (mutate) | `{ team, side, sw, keys }` (`sw` = site weights) |
| `v25.plan` | the round plan `{ strat, site, ... }` | `{ team, side, now, keys }` |
| `v25.go` | whether the attack commits | `{ team, B, P, bots, lm, staged, need, now }` |
| `v25.callout` | callout text (`null` silences it) | `{ a, kind }` |
| `v25.hurtAt` | health under which a fighting bot considers falling back | `{ a, mine, theirs }` |
| `overlayRoot` | the overlay the controller navigates, or `null` | |
| `match.cfg`, `match.side`, `match.enemyCount` | rules, the player's side and the number of enemies, for the `'custom'` Match variant only | `{ mode }` |
| `loadout.mode` | the loadout rule when no Match is running (`'free'`, `'locked'`) | |
| `match.substatus` | the line under the Match clock (the broadcast desk rewords it for a watched match) | the match mode |

| Claim | Handled when true |
|---|---|
| `key` | a keydown, before the game's own bindings |
| `pad.gameplay`, `pad.navigate` | controller input in play, in menus |
| `overlay.close` | controller B while an overlay is open |
| `holdSim` | the simulation is paused |
| `menu.act`, `menu.click`, `menu.back`, `menu.key` | main-menu input |
| `v25.planGoal` | a V3.0 block set this bot's goal instead of the built-in plan |
| `v25.hudCall` | a squad callout `{ from, text }` is shown by COMMS instead of the V25 line |
| `spec.direct` | a director owns the spectator's automatic camera this frame: it sets `S.spec.a` and may set `ctx.cam` (`{ x, y, z, lx, ly, lz }`). `{ S, now, cam }` |
| `match.intro` | V26's pre-match banner is not shown (another introduction is on screen). `{ cm }` |
| `v25.utility` | hold the bot's planned (phase) ability throws this think; requests, self-sustain and ultimates are not held. `{ a, now, side, B }` |
| `match.endRound`, `match.finish`, `match.hud` | a `'custom'` run ends the round (or changes `won`/`reason`), shows its own result, draws its own HUD |
| `dm.check`, `dm.board`, `dm.finish` | Gun Game's win check, scoreboard and time-up |
| `ability.cast` | an ability is refused (abilities off) |
| `menu.leaveMatch` | the menu is about to leave a match; MODES asks first for ranked and career matches |
| `menu.pauseOnUnlock` | the mouse was released by a result card, so no pause menu |

`V25.ai.v30` gives the squad helpers: `setGoal, holdAt, posOf, sitePos, stagingFor, spawnOf, openNear, reachableNear, mates, aliveOf, isAlive, siteKeys, callout, agentProfile, actorSkill, liveMs, sideOf, command, cast, state()`.

The career, headquarters and playbook services are described in [career.md](career.md) and the block headers.

## Custom games (MODES)

`V30.scenario` is the one way to set up a played situation (debrief retry, training drills, the editor).

```
V30.scenario.start(def, opts) -> { ok: true } | { ok: false, reason, errors }
V30.scenario.restart() / exit() -> { ok, reason }
V30.scenario.active() -> null | { id, label, def, phase, round, us, them, result: null | { won, reason } }
V30.scenario.validate(def) -> { ok, errors, def }      // the normalised definition; spawn walls need that map built
V30.scenario.encode(def) -> { ok, code } ; decode(code) -> { ok, def } | { ok: false, reason }
V30.scenario.slots() / save(def, slot?) / remove(slot)
```

`def = { id?, label?, map, side: 'attack'|'defend', objective: 'elim'|'plant'|'retake'|'defuse', team: [unit] (1 to 5, first is the player), enemies: [unit] (1 to 5), spike: { state: 'none'|'carried'|'planted', site, secondsLeft }, timeLimit, botProfile: 'default'|'beginner'|'intermediate'|'advanced'|'expert'|'elite', teamProfile?, seed, note: ''|'reconstructed', buySeconds?, credits?, abilities?, rounds? }` and `unit = { agentId?, weapon?, armor?: 0|25|50, hp?: 1..100, spawn?: 'default' | { x, z, yaw } }`. Unit and rule defaults: Vandal, 50 armor, 100 health, map spawns, one round, no buy time, abilities on. `botProfile` is the enemy's skill and `teamProfile` (same values) your teammates'; `'default'` is your own Bot Skill setting, and an unsaid `teamProfile` is left out of the normalised `def`, so codes and saves from before it stay as written. `opts.cast.tiers` take the place of both.

`opts`: `leave` ends a match in progress; `cast { blue, red, tiers, chem }` gives the bots of `def.team` (from the second) and `def.enemies` their names, ids, personalities, skill and ability charges (`blue[0]` carries your charges); `call { id, name, draft?, mode, arm }` is a playbook play called for you in the buy phase. Neither is part of `def` (the editor and share codes never see them); `restart` keeps both.

`start` refuses with `reason: 'match-in-progress'` while another match or deathmatch is running; pass `{ leave: true }` to end it. Events: `scenario.start { def }`, `scenario.end { def, won, reason, stats }` (only when the objective is decided; `stats = { kills, deaths, headshots, damage, plants, defuses, planted, us, them, rounds, seconds }`), `scenario.exit { def }` (left, decided or not). `restart` does not emit `scenario.exit`.

A run is the Match engine's `'custom'` variant: no V26 prepared match, no ladder, and `progression` is inert while it lasts, so nothing writes ranked, competitive, career or profile records. Leaving restores the mode, map, Squad AI setting and roster, agent, weapons, loadout, credits and vitals. A match that was in progress is ended (and scored or forfeited) before any of that is kept, so it is never handed back; a match prepared while a run is up (the Competitive Hub) keeps its own map, agent and roster. The map and the agent cannot be changed during a run. The only storage written is `valorant_v30_modes_*` (saves and custom results), and only with saving switched on.

The added modes (`tdm`, `gungame`, `elim`, `duel`, `retakes`) are `setGameMode` ids; `V30.modes.has(id)`, `current()`, `active()`, `results()`, events `modes.start { mode, def }` and `modes.end { mode, won, draw, reason, stats }`.

Launching a mode drops respawns still pending from the mode being left (bots that fell in Waves would otherwise return to a 1v1). A spawn the set-up did not choose, and every Gun Game spawn, faces open space: the heading it was given when there are 8 m clear ahead, else the nearest that has them.

The modes before V3.0, as audited: Wave (endless, no result), Match, Retake (solo against six guards, endless, no rounds or result), Practice Range, Deathmatch (free-for-all, first to 40 or 6 minutes), Spike Rush, Aim Trainer, Ranked. There was no team deathmatch, weapon progression, spikeless elimination, 1v1 or team retake.

## Rules

- One authoritative match result: V26 `onLiveMatchFinished` (deduplicated by match id). Career consequences apply in `matchResult`, keyed by the career fixture id, once.
- Career fixtures are V26 matches (`prepareMatch({ careerFixtureId, mm })`) with rosters passed to `buildOrgMatch(a, b, { includeHuman, byId, humanMmr })`. Quick play, ranked and tournaments are unchanged.
- Career saves are their own localStorage slots. They never change the V26 save schema or IndexedDB version (older builds would discard the save).
- Career population ids are prefixed `az_` so they never collide with V26 `ai_` ids.
- Bots and callouts use only what the team observed. Nothing reads the player's input or hidden positions.
- Practice and custom modes never write ranked or career records.
- UI is DOM. Creating a Three.js material after the shader warm-up breaks the "no new programs" tests.
- A module that keeps data in a career registers it: `V30.career.registerData(key, { create, validate })`, stored at `career.ext[key]`.
- The "NEW HERE" tour is offered only when `v30Onboarding` is `'new'` and nothing was saved before this visit (progression played, ladder placements, training, a career, settings from an older build, or saving switched off). Read once at the first `settingsLoaded`; for such a player the answer becomes `'skipped'` and goes with the next save, so a later visit does not offer it either.
- Leaving a mode releases what it took (listeners, timers, audio, buffers, scene objects); whatever is kept is bounded. `tests/ascension-lifecycle.test.js` counts it; a new mode belongs in `tests/tools/lifecycle-probe.js`.

## QUICK PLAY (MODES)

On the start screen, until a mode is picked or play starts, QUICK PLAY takes `v30QuickMode`: the mode last picked in MODES, or `match` (5v5) when none was. Ranked is never stored. `V30.modes.quick(menu)` says which mode that is (the UI block's sub-label uses it). Only the button path (`menu.act`) applies it; code that calls `mainMenu.resume()` itself keeps `mainMenu.mode`.

## AIMIND: tendencies, memory, pressure, director

Setting `v30AiMind` (`'on'` default, Settings > Squad AI "Tendencies & Adaptation"; turning it on applies from the next match). With it off, or with AI squads off, the squad AI behaves as before. A match a V27/V28 benchmark starts has no minds whatever the setting, so the squad AI's part of benchmark history stays comparable (DEBRIEF still records such a match).

- **Tendencies** (0..1): `aggression, positioning, patience, mechanics, risk, utility, adaptation, lurk`. Stored ratings for career and ranked players; other bots get V25 personalities hashed from their name, so they keep their habits across matches. They are the player's, not the agent's: who takes the lurk also weighs the agent being played, the `lurk` trait does not. They move holding positions (forward, deep, peeking), stage distance, execute timing, rotation delay, utility timing, lurking and saving.
- **Team memory:** per team, one record a round, from that team's own blackboard contacts (after callout delay) plus the public plant; at most 24 rounds, older rounds weigh 0.75 per round. An attack stops noting defenders once it has planted (that is the retake, not their set-up). In a career fixture both squads' rounds travel in CAREER's round checkpoint, so a resumed fixture keeps them. A defence that reads a favoured site moves one or two defenders to it (V25's rotation orders from the round before are cleared, or they would override it); an attack that reads a stacked site goes elsewhere.
- **Rival memory:** in career fixtures the opposition starts from `career.ext.aimind.opp[teamId]` (what it saw of you last time; falls back to `V30.career.rivalMemory(teamId)`), and saves what it saw when the result is applied (at most 30 opponents).
- **Pressure** (score, match point, loss streak, alive counts, clock) changes plan weights, the fall-back threshold and saving. It never touches weapons, accuracy, reactions or health.
- **Director:** a `V30.rng` stream per match seed, round and team varies commit timing and repeated sites. It never reads player input and never decides an outcome.
- **Dice:** with minds on, V25 draws each team's random numbers from its own stream, so one side's hidden activity cannot change the other side's decisions (`tests/ascension-aimind.test.js`).
- A live playbook play keeps blue's plan, assignments and movement (and drops the reason for the plan it replaced); squad orders keep the ordered bot.

| `V30.aimind` | |
|---|---|
| `enabled()`, `active()` | the setting; whether minds are running in this match |
| `tendencies(actorOrId)` | a bot's traits in the match (`null` for you) |
| `tendenciesFor({ playerId, name, personality, skills, agentId })` | the same for a roster entry outside a match |
| `describe(traits)` | short words: `'aggressive'`, `'lurks'`, ... |
| `playsLike(traits)` | what those traits do in a round, from the thresholds the hooks use: `'slow to rotate'`, `'likes to lurk'`, ... |
| `outlook(teamId, squadTraits, mapId)` | between matches, in a career: `{ adaptation, stack, avoid, pace }` that team starts the next meeting with, from the same prior the match gives it. Read only |
| `explanations({ round }?)` | `[{ round, team, kind: 'stack'|'avoid'|'hold'|'push', site, text }]`, finished rounds of the last match only |
| `memory(team)` | `{ hits, def, fast, slow, rounds }`: what that team currently believes (debrief and tests) |
| `stats()` | per team counts: `forwardHolds, deepHolds, peeks, slowRotations, deepLurks, saves, utilityHeld, adapted` |

Events: `aimind.explain` `{ round, team, kind, site, text }` at round end, only when memory actually changed that round's plan, worded from the viewer's seat: theirs are about you, your squad's about the enemy (the opposition's reasons also appear in the kill feed as `[READ]`); `aimind.remembered` `{ opponentId, fixtureId }` after rival memory is saved.

## DEBRIEF: match recording, replay, coaching, practice

Records Match, Ranked, Spike Rush and career fixtures (never custom or practice runs) from the `matchStart`, `round*`, `simStep`, `kill`, `matchFinish` and `matchStop` events and the V2.7 animation events `abilityActivated` and `shotFired`. About 8 position samples a second while live (2 a second for the last 6 s of the buy phase and 2.5 s after the round), 12 bytes per actor and sample, with events (kills, casts, smokes, fire, standing utility, plant), the playbook log and the AIMIND explanations. Bounds: 2400 samples and 600 events a round, 64 rounds, 8 MB of samples (the oldest rounds then lose their positions, not their events). Kept: the last match in memory, and the last career fixture also in its own IndexedDB `valorant_v30_debrief` when saving is on (`wipeStorage` deletes it). A match left before a round was decided is not kept (the career ignores it too), and a stored record that fails its field checks is not offered.

Utility that stands somewhere is one event per object (`type: 'zone' | 'wall' | 'device' | 'lane'`, `team`, `dur` once it is gone), read at each sample:

- the squad bots' walls, zones and deployables (turrets, cameras and traps, and their versions of roaming creatures and the decoy, which stay where put), and their teleport anchors and Run It Back points, which have no object in the match;
- yours: walls (a Shear's once raised, a Cascade once it stops) and zones; turrets, the Interceptor, spycams, traps and the ZERO/point blade; the recon dart, the Haunt and Leer eyes; the Rendezvous, Refract, Crosscut and Run It Back points, and a Gatecrash tether once it rests; the orbs kills leave and Gekko's globules; the lanes of Fault Line, Armageddon, Convergent Paths and Bassquake.

Smokes and your fire zones are `smoke` and `molly` events. The map draws discs, lines, squares and bands, the 3D view simple meshes, and the key lists what the round has. At most 160 of these a round, inside the 600 events; the round keeps `utilityLost` and the viewer says how many are missing. A new ability that leaves something standing needs a line in `scanUtility`. A debrief test casts every agent's abilities as the player, with the squad bots' utility off, and fails on a standing thing it finds in an `agentSystem` pool that the replay lacks; it skips the pools on its `NOT_STANDING` list. The squad bots' own devices are checked by the other utility test.

Not recorded:

- things while they move: thrown things and projectiles; waves (Paranoia, Undercut, Contingency, Nightfall, Rolling Thunder, Reckoning, a travelling Cascade); what roams or flies (your Boom Bot, Alarmbot, Fakeout, Trailblazer, Guiding Light, Seekers, Prowler, Wingman, Dizzy, Thrash and Stealth Drone, a travelling Gatecrash tether, Annihilation's cocoon);
- flashes, blasts, beams, and the rings and portals of dashes and teleports;
- what goes with a player: the Harmonize halo, your Evolution aura, NULL/cmd's pulses, heals and buffs;
- dropped guns.

The replay is a picture: figures on the real map, drawn between `preRender` and `postRender`, which put the live world back. It opens only when no match is live, and `retryDef` refuses while one is. While it is open the simulation is held and the paused mode's clocks stand still; if another map had to be built, the player, live bots and spike are put back on closing (breakables and doors are rebuilt fresh). A retry is a `V30.scenario` definition with `note: 'reconstructed'`: positions, facing, weapons, armour, health, survivors and a planted spike come from the recording. The same teammates and opponents are brought back (names, skill, difficulty, tendencies) with the ability charges they had as the round went live; smokes, walls, ultimate points, what a side had noticed earlier and bot decisions are not. A custom run that sets the squad's charges itself then calls `V30.playbook.restock()`, so that a refusal says "already used" only of something used in that run. `retryDef(ri, 'start', which, { call: true })` also calls the round's last play in an 8 s buy phase (a saved play from the copy kept in the round log); the practice tab then shows the go, each teammate's arrival and utility in the match beside the practice (`V30.playbook.log(1)` of the practice, taken when it is decided or left; a call changed in the practice is named above the table). PgUp and PgDn scroll the panel by keyboard. Records made before these fields existed practise as before and say so.

The order tab lists every finding of the round (`log.notes`) under WHERE THE TIMING BROKE, and each group's arrival against the go (or fall back) with its spread; a teammate not in place says how far short (`short`, metres) or when they died.

```
V30.debrief.open({ which?: 'last'|'fixture', round?, tab?: 'notes'|'order'|'retry', from? }) -> { ok, reason?, text? }   // 'live' while a match runs
V30.debrief.close() ; isOpen() ; recording()
V30.debrief.record(which?) -> { matchId, mapId, fixtureId, result, actors, rounds: [{ n, side, won, reason, seconds, samples, events, called }] } | null
V30.debrief.memory(which?) -> { rounds, samples, actors, sampleBytes, eventBytes, bytes, budget, trimmedRounds }
V30.debrief.coaching(roundIndex, which?) -> { notes: [{ cat, sev, t, actor, text, evidence }], checks: [{ cat, label, status: 'flagged'|'clear'|'no-data', why }], trades }
V30.debrief.order(roundIndex, which?) ; moments(roundIndex, which?) ; retryDef(roundIndex, moment, which?, { call }?) -> { ok, def, differs, cast, call }
V30.debrief.seek/seekRound/play/setSpeed/setCamera/setPlayer/setHeat/retry(moment, { call }?) ; state()   // act on the open viewer
```

Events: `debrief.recorded { matchId, fixtureId, rounds, bytes }`, `debrief.open { matchId, round, from }`, `debrief.close`, `debrief.retry { def }`.

## Controller input

`gamepadController` (outside the blocks) reads the pad and acts through `gamepadController.map`, an action to button index table (`GP_ACTIONS`; `null` = unbound). Read it instead of a button number: `pad.map.playbook`, not `15`. Menus keep fixed buttons (D-pad, A, B, LB/RB, Menu). A screen is reachable by pad when `overlayRoot` returns it and its controls are buttons, inputs or selects; add `overlay.close` for B. The D-pad walks a scrolled list to its end before leaving it, and the right stick scrolls what cannot be focused. Stick and look tuning is `userSettings.v30Pad`.

## Radio (COMMS)

V25's own lines are reworded in the speaker's voice: a table in COMMS matches V25's wording by call kind and gives each line five variants. The kind, and so the caption priority, stays V25's. A V25 line with no row is shown in plain sentence case, so a new line needs a row. V25 posts a death as the fallen bot's call; COMMS has the nearest teammate still up say it instead.

## Broadcast (watched matches)

BROADCAST runs only while `V30.broadcast.watching()` is true: a Match whose squads are spectated (Squad AI: Spectate, a career coach or manager, a week you sit out). A player who has died and follows a teammate is playing, not watching.

- Commentary says public facts only (kill feed, spike planted, alive counts, round results, score). It goes through `V30.comms.say` with `public: true` and `kind: 'cast'`. COMMS shows `cast` lines whatever Radio captions says (that setting is for radio calls); the speech setting applies; `v30Broadcast.commentary` turns it off. A HUD layout that hides the caption box hides it too, and the desk bar says so.
- An exhibition series is held in memory (a reload forgets it). A tournament series is the bracket's own `winsA` / `winsB`.
- Replay cuts are `replayDirector` highlight clips with a `v30` field. `replayRec` records only the red bots and the camera, so BROADCAST records the blue team at the same ring indices and poses it in `preRender`, restoring it in `postRender`. The settings' Kill Cam switch turns the cuts off too.
- A watched match started from the Broadcast Desk is a V26 spectated match, like the Competitive Hub's: the AI players' observed stats and tournament results are recorded, your rank and record are not.
- `watch()` borrows the map for the match it starts and gives the player's own back on `matchStopped`, as a career fixture does.

## Module services

| Service | Provided by | Used for |
|---|---|---|
| `V30.store.list/load/save/remove/exportCode/importCode` | STORE | slots |
| `V30.career.active/create/load/unload/commit/nextFixture/playFixture/liveFixture/lastResult/registerData/rosterFor` | CAREER | everything that asks about the career |
| `V30.playbook.plays/call/go/fallback/order/current/log/assess/restock` | PLAYBOOK | orders, the debrief, career call credit; `order(kind)` is one squad order at the crosshair (the `[L]` wheel's list, so the pad has it). A saved play's job may name a teammate (`who: { id, name }` by roster id, or `{ seat: 1..4, name }`); `call` gives it to them when they are here, up and not already taken, else to the best fit and says why (`stoodIn`, a `swap` log event and a radio line) |
| `V30.pad.actions/bindings/bind/plan/problems/resetBindings/capture/calibrate/screen/translate` | CONTROLLER | remapping, calibration, the screen the pad is on |
| `gamepadController.map`, `.glyphFor(action)`, `.glyphAt(button)`, `.glyph(name)` | game + CONTROLLER | which button does an action, and what to call it |
| `V30.comms.say/captions/styleOf/mute` | COMMS | any spoken or captioned line |
| `V30.broadcast.watching/watch/series/nextMap/director/lines/replay/setDirector/setCommentary` | BROADCAST | watched matches: whether one is on, the series score, starting one |
| `V30.aimind.tendencies/tendenciesFor/describe/explanations/memory/stats` | AIMIND | debrief, scouting |
| `V30.debrief.open/close/isOpen/record/memory/coaching/order/moments/retryDef` | DEBRIEF | review after a match, practice from it |
| `V30.training.drills/start/scenarioFor/seed/trend/analyse/plan/session/data` | TRAINING | the TRAINING screen's drills, seeds, trends and sessions; COSMETICS reads `drills()` |
| `V30.cosmetics.list/owns/lockText/equip/equipped/card/evaluate/training` | COSMETICS | achievements, rewards, the player card on any screen |
| `V30.access.option(name, value?)/volume(cat, value?)/voiceVolume/onboarding/search/hud/crosshair/resumeInfo/resumeNote` | ACCESS | comfort options, sound levels, the tour, HUD and crosshair profiles, the resume wording |

Training history is `valorant_v30_training` in `localStorage` (at most 300 runs, 60 a drill, and 120 called rounds; held in memory only while saving is off, removed by wipe; a write keeps the runs and calls another tab stored meanwhile, as does a play saved or removed outside a career). `V30.training.start(id, { seed, leave })` refuses with `match-in-progress` unless `leave` is set, so ask the player first. The aim trainer emits `aim.picker`, `aim.begin`, `aim.finish`, `aim.stop` and reads its picker seed through the `aim.seed` filter (0 or unanswered: a new layout every run, the default until a seed is chosen on the picker; recorded as seed 0). MODES emits `modes.hold` just before it keeps the player's guns and loadout, so a module that lent the player a gun takes it back first. In a playbook round log, a utility entry a teammate took over has `covered: true` beside the teammate's own `code: 'cover'` entry: count one of them.

## Achievements and cosmetics (COSMETICS)

- Cosmetic only. Cards and sprays are `PLAYER_CARDS` and `SPRAYS` (earned ones also join `progression.unlocked`, which
  older builds keep); banners, emblems and titles are the block's own; `anodised` and `pearl` are workshop finishes.
- Saved apart, under `localStorage['valorant_v30_cosmetics']` (`{ v: 1, earned, counters, applied, fresh, equipped,
  hubSeen }`), with the settings' consent and wiped with them.
- Most achievements read existing records (profile stats, the competitive record, the loaded career, aim bests), so
  nothing is counted twice and an older profile is recognised. What no record keeps (play calls, full-squad rounds,
  aces, comebacks, drills) is counted under an event id: career fixture and round, V26 match and round, or a run id.
- Drills: TRAINING's situation drills are counted from its `training.run` event; its aim drills run in the aim trainer,
  which is counted by a wrapper (when something was hit), as is the range challenge. Any other reporter can use
  `V30.emit('training.result', { runId, kind })` or `V30.cosmetics.training`, once per run (nothing in the game emits
  `training.result` today). Both do nothing during a custom run, and the event also ignores kind `aim` or `range`.

Events the services emit: `career.loaded`, `career.changed`, `career.result` (after consequences apply), `playbook.call`,
`playbook.event`, `training.run`, `training.session`, `cosmetics.unlock` `{ id, name, rewards }`.

## UI and design system (UI)

The V3.0 CSS UI block is last in the sheet. It restyles the older screens by CSS alone, so their markup, controller navigation and tests are unchanged.

- Tokens are `--asc-*` on `:root`. Gold is the next step and the brand, cyan (`--asc-focus`) is focus, red is the enemy or danger. New screens use them.
- Focus: one ring for `:focus-visible` and `.gp-focus`. Do not remove an outline without another ring; inside a scrolling column draw it inward (negative `outline-offset`).
- Text a player is asked to read is at least 10px; the one exception is a long ability name (9px).
- Rules added at run time by V25 and V26 `<style>` elements come after the sheet: override them with `#ui-root` and `!important`.
- World markers (`#wingman-hud-layer`, `#tactical-pings-layer`) are at z-index 39, under HUD panels (40 and up) and the menu; the result screen hides them with the rest of the HUD.
- Radio lines are COMMS captions (`#v30-captions`): they start under the Controls pill (above 560px of window height).
- The kill feed starts under the squad strip where the two would share space (V3.0 BLOCK UI wraps `hudScale.fitTopBar`). A feed or strip moved in the HUD layout editor is left alone. Reduced motion's 1 ms transition is switched off on the boxes `fitTopBar` and the layout pass measure or move.
- A layout pass (V3.0 BLOCK UI, `stack`, four times a second and after each top-bar fit) moves only what would overlap: the CUSTOM RULES tag, the career briefing card and the announcement are kept between the radar and the kill feed's column and dropped below what they cross, the playbook panel goes under that column, and an enlarged health panel steps up over the ability bar (not when the player has placed it). Over 560 px of window height, a playbook panel that would lie on the bottom HUD in a buy phase goes straight up, no higher than the briefing or that column, and takes `v30-play-compact` (closer lines, nothing left out) where it needs the room; where even that does not fit it stays. This never moves it sideways, an announcement does not count, and none of it happens in a live round or while the ability explanations are showing. It starts from the stylesheet's own places each time.
- Buy menu keyboard: arrows move through the items (the controller's spatial order and ring), Enter buys; Tab stays the agent key. The Competitive Hub and scoreboard keep the arrows while they are over the menu.
- `body.v30-ui-fight` is set while a match or deathmatch is on: the top bar keeps the score, the clock and Settings; the F-keys and the pause menu still switch modes. A touch screen keeps the mode buttons.
- A rule that depends on what is on screen elsewhere (result screen, MVP card, mode tag, career briefing, playbook box) reads a `v30-has-*` class on `body`, kept by a MutationObserver in V3.0 BLOCK UI. Do not write `body:has(...)`, or `:has()` on `html`, `:root` or `#ui-root`: the HUD changes every frame, and Chrome then restyles it on each change (about 0.5 to 1 ms a frame here). `:has()` scoped to one card or menu column is fine. `tests/ascension-ui.test.js` checks this.
- V3.0 BLOCK UI writes no game state: `data-sub` on the menu's `play` and `hq` buttons (drawn by `::after`, so `textContent` is unchanged), the fight class, a refit of the HUD when the top bar or squad strip changes size, and Tab kept inside the open Settings panel.
- `tests/ascension-ui.test.js` checks the main screens at 1280x720, 1920x1080 and 2560x1080; the pause menu and kill feed at 900x600; and the briefing, tag, announcement and feed at 960x540, 900x600 and 1280x720 at HUD Size 130.
- Known gaps: at 900x600 the pause menu's career card still scrolls. In the buy phase the stacked briefing card and announcement can reach past the crosshair (at 960x540 and 900x600; at 1280x720 with HUD Size 130 a three-line announcement does).

## Accessibility hooks (ACCESS)

- A CSS transition that carries game timing (a flash fading, a progress bar filling) needs the class `v30a-keep`, or reduced motion cuts it to nothing.
- Settings: `v30Onboarding`, `v30AbilityHints`, `v30Cues`, `v30Palette` (`default`/`safe`), `v30SoundCaptions`, `v30Vol`, `v30Hud`, `v30HudSlots`, `v30XhSlots`, `reducedMotion` (also mirrored into `V27.animation.cfg`). A module that animates should check `userSettings.reducedMotion` or live under `body.v30a-still`.
- A new movable HUD part needs a row in the block's `HUD` table and a `body.v30a-m-<id>` / `body.v30a-o-<id>` CSS rule.
- A new synthesised `soundFX` method is levelled as "abilities" unless listed in the block's `CATEGORY` table.
- The game's own code calls `V30.access.radarBlip(ctx, x, z, r, blinded)`, `radarMarks`, `voiceVolume` and (HQ) `resumeNote`, each only if the block is present.
