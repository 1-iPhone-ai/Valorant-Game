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
| BROADCAST | Spectator director, replay cuts, commentary |
| ACCESS | Onboarding, settings search, HUD and crosshair profiles, accessibility |
| COSMETICS | Achievements, banners, titles, cards, sprays |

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
| `v25.matchStart`, `v25.roundStart`, `v25.assigned`, `v25.command` | squads | `{ S }`, `{ S, side, now }`, `{ list, side, p, team }`, `{ kind }` |
| `menu.init`, `menu.render` | menu built, redrawn | `{ menu }` |

| Filter | Value | Context |
|---|---|---|
| `v25.planWeights` | strategy weights (mutate) | `{ team, side, sw, keys }` (`sw` = site weights) |
| `v25.plan` | the round plan `{ strat, site, ... }` | `{ team, side, now, keys }` |
| `v25.go` | whether the attack commits | `{ team, B, P, bots, lm, staged, need, now }` |
| `v25.callout` | callout text (`null` silences it) | `{ a, kind }` |
| `overlayRoot` | the overlay the controller navigates, or `null` | |

| Claim | Handled when true |
|---|---|
| `key` | a keydown, before the game's own bindings |
| `pad.gameplay`, `pad.navigate` | controller input in play, in menus |
| `overlay.close` | controller B while an overlay is open |
| `holdSim` | the simulation is paused |
| `menu.act`, `menu.click`, `menu.back`, `menu.key` | main-menu input |
| `v25.planGoal` | a V3.0 block set this bot's goal instead of the built-in plan |
| `v25.hudCall` | a squad callout `{ from, text }` is shown by COMMS instead of the V25 line |

`V25.ai.v30` gives the squad helpers: `setGoal, holdAt, posOf, sitePos, stagingFor, spawnOf, openNear, reachableNear, mates, aliveOf, isAlive, siteKeys, callout, agentProfile, actorSkill, liveMs, sideOf, command, cast, state()`.

The career, headquarters and playbook services are described in [career.md](career.md) and the block headers.

## Rules

- One authoritative match result: V26 `onLiveMatchFinished` (deduplicated by match id). Career consequences apply in `matchResult`, keyed by the career fixture id, once.
- Career fixtures are V26 matches (`prepareMatch({ careerFixtureId, mm })`) with rosters passed to `buildOrgMatch(a, b, { includeHuman, byId, humanMmr })`. Quick play, ranked and tournaments are unchanged.
- Career saves are their own localStorage slots. They never change the V26 save schema or IndexedDB version (older builds would discard the save).
- Career population ids are prefixed `az_` so they never collide with V26 `ai_` ids.
- Bots and callouts use only what the team observed. Nothing reads the player's input or hidden positions.
- Practice and custom modes never write ranked or career records.
- UI is DOM. Creating a Three.js material after the shader warm-up breaks the "no new programs" tests.
- A module that keeps data in a career registers it: `V30.career.registerData(key, { create, validate })`, stored at `career.ext[key]`.

## Module services

| Service | Provided by | Used for |
|---|---|---|
| `V30.store.list/load/save/remove/exportCode/importCode` | STORE | slots |
| `V30.career.active/create/load/unload/commit/nextFixture/playFixture/liveFixture/lastResult/registerData/rosterFor` | CAREER | everything that asks about the career |
| `V30.playbook.plays/call/go/fallback/current/log` | PLAYBOOK | orders and the debrief |
| `V30.comms.say/captions/styleOf/mute` | COMMS | any spoken or captioned line |

Events the services emit: `career.loaded`, `career.changed`, `career.result` (after consequences apply), `playbook.call`, `playbook.event`.
