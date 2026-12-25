# Changelog: main branch

Mainline releases, newest first. Graphics and Engine keep their own changelogs in `docs/branches/<branch>/CHANGELOG.md` on their own branch.

Up to V2.8.1 every build was a separate file; those are frozen in [`archive/versions/`](archive/versions/) under their original names, which is what the entries below refer to. From now on the active build is `game/valorant-fps.html` and releases are Git tags.


- **Debrief:** the timeline tab says WHERE THE TIMING BROKE with everything the round log found, and shows each group against the go (who was in place, how early, how far apart, how far short the others were).
- **After a round:** the play line says whether it went, fell back, was called off or never went, instead of "worked".
- **Career:** a call counts as landed only if it reached its go or used its utility and was not called off. Rounds you won with a play that went are kept and shown in the match report and on the Record page.
- **Practice:** a retried round brings back the same teammates and opponents (skill, difficulty, tendencies, ability charges), can call the same play in a short buy phase, and compares the match's timing with the practice.


- **Single orders from the playbook** (new SQUAD tab): follow, hold, regroup, push, defend, rotate, watch flank, smoke, recon or flash and fall back, where you are looking, with the teammate's answer or the reason they cannot. A controller now has what only the keyboard's `L` wheel had. A GO or fall back you give a play ends the single orders still being followed.
- **The play on the map:** the radar shows where each teammate is setting up and the way there; the play editor draws a play's routes from above.
- Jump and crouch work with the playbook open whichever keys they are bound to.
- A dead player cannot call, and is told so. A defence play no longer keeps utility locked to the end of the round when no go comes (45 s, the plant, or your death).
## Unreleased (development, not shipped): front door

- **QUICK PLAY is a quick match:** from a fresh start it is a 5v5 Match with your squad (it was endless Wave). Afterwards it offers the mode last picked in MODES; Wave stays there.
- The "NEW HERE?" tour is no longer offered to players who already have a saved profile.
- V27 and V28 benchmark matches run without AI Mind, so the squad AI plays them as in earlier builds. Other Ascension additions (the replay debrief's recording among them) still run during one.
- The test harness loads the active build by default.

## Unreleased (development, not shipped): interface and visual identity

- **Start menu:** QUICK PLAY (it says the mode and map) and CONTINUE CAREER (it names the next opponent and map, or what the career is waiting for) are the two large actions; the pause menu says it is paused. The mode list shows all modes at once on a 720p screen.
- **One look:** the same panels, buttons, type and focus ring (keyboard and controller) across the menus, agent select, buy menu, scoreboard, results, settings and career screens; Settings has its sections down the side on wide screens.
- **In a match:** the top bar keeps the score, the clock and Settings; the squad strip sits under it with whole names, teammate nameplates pass behind HUD panels, and the custom scenario banner no longer overlaps the strip.
- **Readability:** clipped and very small labels enlarged or wrapped (ability names, buy cards, telemetry, results, crosshair import); the result screen puts the HUD away behind it.
- **Review fixes:** radio lines no longer cover the Controls pill, the kill feed starts under the squad strip where they would collide, teammate nameplates are gone from the result screen, Tab stays inside Settings, a focused row is not left under a sticky Back button, the pause menu fits 900x600, and a manager's start menu no longer says "on the bench".
- **Later fixes:** bots that fell in Waves no longer respawn into a 1v1, retake or custom game started right after; round starts and Gun Game spawns turn away from a wall close up when there is open space to turn to; on narrow windows and large sizes the CUSTOM RULES tag, briefing card, announcement, kill feed and playbook strip stay clear of each other, and the Large HUD preset's health panel clears the ability bar; the buy menu takes the arrow keys and Enter; the menu footer hint and Settings' dim telemetry text are easier to read.
## Unreleased: Ascension engineering checks (development, not shipped; no game change)

- **Lifecycle test** (`tests/ascension-lifecycle.test.js`): every mode entered and left five times releases its listeners, timers, observers, looping sounds, DOM and GPU objects; a 12-season career stays within its bounds. No leak was found.
- **Comparison tool** (`tests/tools/ascension-perf.js`): the same seeded scenarios on two builds. Figures against `main`, in software rendering only, in [benchmarks](docs/branches/main/BENCHMARKS.md#ascension-engineering-baseline-comparison-and-lifecycle).

## Unreleased: Ascension rivals on screen (development, not shipped)

- The next-match card and the fixture brief say what the opponents saw of you in earlier meetings and what to expect from it, and nothing they did not see.
- Teammates and opponents are described by their habits (lineup, squad, market once scouted, brief).
- After the match the report says in which rounds their read was used against you and when you hit away from it.
- RIVALS shows what each rival has read; RELATIONSHIPS stays when you have no team.
- Career money buys a full scouting report on the next opponent (400 MK); the training text says what it does not do.
- A transfer asked for in the season's last week is no longer lost when the season ends.
- While the fixture brief is up, radio lines and the playbook box move below it on windows where it would cover them; on a phone on its side it shows what changed only.
- A bought report keeps the controller focus and can be folded away.
- Hitting away from a stack and losing is not reported as beating it, and a fixture resumed from an older build's save claims nothing about their reads.

## Unreleased: Ascension career review fixes (development, not shipped)

- A trial accepted with no matches left in the season keeps its auditions for the next one, instead of ending unplayed.
- A free agent's season record is filed and reset when the year turns over.
- Pro and elite managers are no longer in debt every week: income follows the circuit's wage level.
- Extra training now moves coach trust (+2); it did nothing you could play.
- A substitute contract lasts longer than one watched match; requested transfer offers wait to be read.
- A part-played match found after a closed page can only be resumed, not simulated or walked away from.
- The decline question, a manager's retirement card and a trial offer's promises say what the career does.

## Unreleased (development, not shipped): achievements and cosmetics

- **Collection** (Profile, Collection): 30 achievements in teamwork, mastery, career, competitive and training, each with its progress and what it unlocks. Rewards are player cards, banners, emblems, titles, sprays and two workshop finishes (Anodised, Pearl). Cosmetic only.
- **Worn where you are seen:** the card (banner, emblem and title) is in the main menu, on Match, Spike Rush and Deathmatch results and in the career headquarters. Competitive Hub titles, season badges, tournament and career trophies and your team history are in the same place.
- **Older profiles** keep every level unlock and choice; what their records already show is recognised once. Achievements are granted once, and a result handed in again counts once. Custom games count for nothing.
## Unreleased: Ascension save safety (development, not shipped)

- **Two tabs:** a career another tab put in a slot is not written over; a fixture half played in one tab is resumed, not signed away or replayed, in the other; training runs, called rounds and plays saved elsewhere are kept.
- **Full storage:** a finished result that could not be saved is applied on the next load, even after a later fixture; a career created while storage was full can be played and saves once there is room.
- **Forfeit:** leaving after the deciding round, before the result screen, records the match as played.
- **Imports:** careers whose tampered values crashed the headquarters or stuck the calendar are refused, and one with the most money a save holds still plays on.
- **Erase saved data:** with a career saved it takes a second click.

## Unreleased: Ascension accessibility and onboarding (development, not shipped)

- **First visit:** a six-screen tour is offered beside the start menu; it can be skipped at once and replayed from Settings. Its comfort screen has the same switches as the new Accessibility page.
- **Settings:** a search box in the header (`/` or Ctrl+F, or FIND with a controller, which adds topic buttons and on-screen keys) goes to the option and focuses it; a ninth page, Accessibility.
- **HUD layout:** move, resize (60 to 150%) or hide eleven parts of the match HUD with the keyboard, mouse or controller; Default, Large and Focus presets, three profiles, and checksummed `V30HUD1` codes that are checked before use.
- **Crosshair:** three profiles and `V30XH1` codes in Crosshair Studio.
- **Cues without colour (off by default):** triangles for enemies and a lettered square for the spike on the radar, team shapes in the kill feed and squad strip, hit direction, spike and low health in words; a blue and orange team colour scheme.
- **Reduced motion:** also stops camera shake, slide tilt, the start screen's circling camera and menu and HUD animation. Flash fades, the reload bar and damage arcs keep their length.
- **Sound:** levels for gunfire, footsteps, abilities, spike, hit feedback and spoken radio; optional captions for footsteps, gunfire, ability casts and the spike, with a direction. Ping, door and rope sounds now follow Master volume.
- **Ability explanations:** optional text for your four abilities in buy time and after changing agent.
- **Career:** the pause menu, start screen and career home say which round and score a save resumes at; a hidden tab pauses a career match.
- Reset to Defaults keeps saved HUD and crosshair profiles.

## Unreleased: fixes to the existing game (2026-12-23)

- **Ascension, loose ends (development, not shipped):** career fixtures stay out of the profile's totals and a resumed fixture keeps ability charges; surrender and abandon scores stop at the format's target; tournament start buttons and the armory map card ask before ending a ranked match; preset modes return to the mode they were opened from, a benchmark leaves a custom run, and custom hits stay out of the [K] report; with a controller, a result waits before taking A, the Hub keeps the focus on its lists and closing Settings asks for no pointer lock; typing in a text box no longer opens windows; Reload and browser shortcuts are not swallowed by overlays; Reduce Flashes softens the damage flash; HUD presets leave a hidden radar or hint hidden; settings search finds "calibrate"; aim runs are filed under the gun that fired; respawns wait while the game is paused.
- **Ascension, match debrief (development, not shipped):** after a Match, Ranked or career match, MATCH DEBRIEF on the result screen (and on the last fixture at career headquarters) replays it from recorded positions: seek, round markers, speed, any player's view, follow, free and top-down cameras, a tactical map with heatmaps, the order timeline, coaching notes with their time and evidence, and a practice retry of a round, labelled as reconstructed. Replay only after the match; practice writes no records.
- **Competitive (V2.6):** a Radiant rating above 99 can be saved; a failed restore or import also rolls back your record and season; the IndexedDB copy is the one the checksum was made from; a tournament played as the second team is recorded the right way round; a match you quit is not replayed by the next one, and abandoning scores the right match.
- **Ranked:** your Bot Skill setting is no longer replaced after a match.
- **Competitive saves:** a save the browser database refuses, kept in local storage instead, is now the one loaded next time; before, the older database copy replaced it. The Competitive Hub now says when a backup was restored or a save imported.
- **Controller:** View closing the career screen no longer reopens it, and Y locking in an agent no longer changes weapon.
- **Controller, scrolling menus:** going down the MODES list no longer jumps to the BACK button between cards; a pinned button is reached once no row is left.
- **Controller, settings page (Ascension, not shipped):** up and down walk the controller's own settings line by line; before, down from Sticks & aim jumped past every slider to the reset button at the foot of the page.
- **Settings:** equipped level-reward weapon skins survive a reload; choosing Enhanced Animations Off survives a reload, and the setting shows what is on (still on by default since V2.7).
- **Audio:** no audio context is made before the first click or key press.
- **Benchmark:** a lost WebGL context is reported as that; a GPU step no longer ends without a time after one long stall.
- **HUD:** HUD Size scales the minimap, top bar, spike and status panels again.
- **First-person body:** Show Body takes effect at once, without a reload.
- **Bots:** under V2.7's unified animation, Wave, Deathmatch and Range bots show reloads, casts, plant and defuse, door pushes, windups and death poses again, and step the way they strafe; with "Unified enemies" off they animate instead of freezing, and leaning heads stay in their hit boxes.
- **Tests:** rendering, animation and structure tests follow V2.5 to V2.7.3 (Enhanced Animations by default, warm-ups on first use, the vista mesh, per-agent cast lengths, switching interrupts a reload).
- **Squad AI (V2.5):** teammates and opponents no longer stick under the floating practice targets in the lanes of Haven, Lotus and other maps, or on the edge of a doorway; a planter or defuser pushed off its spot walks back and finishes.
- **Competitive save:** a match record still waiting to be written is written when the page closes.
- **Tests:** `tests/fixtures/` (a clean profile, a V2.6.1 save, a seeded match), `active-fixes`, `v26-integrity` and `fixtures` tests; `ranked`, `cinematic`, `cast`, `menu`, `viewmodel`, the benchmark and Match economy tests updated for the current build.
- **Gunplay (development, not shipped; no weapon or balance change):** the knife inspect on R can no longer end a reload started after switching away; the knife's heavy stab no longer swings while you are down or in the buy phase; a second hit restarts the red and blue screen flashes instead of being cut off by the first one's timer; below 60 frames a second your and bots' footsteps keep the same spacing (at 30 the knife sprint was silent); Camera Motion and Reduced Motion now also scale the slide tilt; new Hit Marker (show, hide) and Damage Screen Flash (full, soft, off) settings under Audio & HUD. Drills at 30, 60 and 144 Hz: `tests/ascension-gunplay.test.js`, figures in [benchmarks](docs/branches/main/BENCHMARKS.md#gunplay-drills). The first-person drift check in `fp-identity` now lets the weapon sway settle before it samples rest (it failed on a camera shake left over from its own earlier pass, not on a game fault).
- **Training (Ascension, in development, not shipped):** a TRAINING screen under MODES with the aim trainer's drills, new Reaction, Recoil and Stop & Shoot drills, and Retake, Post-plant, 1 v 3 Clutch and Team Execute rounds; seeds that repeat a layout; trends per drill and seed; short sessions picked from recorded data, which say when there is too little of it. The aim trainer's picker still gives a new layout every run unless a seed is chosen there.
- **Ascension (in development, not shipped), broadcast desk:** watched matches have a director camera (holds its shots; [L], [V] or a number takes over), an intro card with rosters and stakes, commentary on public events (optional), replay cuts between rounds and a best-of-3 or 5 series score.

## Repository reorganization (2026-12-21, no version change)

- The active build is `game/valorant-fps.html`, byte-identical to V2.8.1.
- All earlier builds moved, unchanged, to `archive/versions/`; reports moved to `docs/reports/`.
- V2.5.1, V2.6, V2.6.1, V2.7.1 and V2.7.2 added to the archive. They had never been committed.
- Added branch architecture, agent instructions, per-branch status documents and a CI check of the active build.

## v2.8.1

**V2.8.1 (Advanced CPU & GPU Benchmarking, Hardware Calibration & Diagnostic Accuracy)** is `(V2.8.1) valorant-fps.html`, built from an unchanged copy of `(V2.8) valorant-fps.html`. It adds:

- More accurate diagnostics:
  - CPU work paired with the frame it produced; stalls kept and counted.
  - Exact values for long frames, and a fix for a V2.8 histogram bug.
  - Statistics per context (gameplay, menu, showroom, photo, replay, benchmark).
  - GPU sample expiry and invalidation, and a full-frame GPU timer.
  - A pacing breakdown, target-consistency checks, a gated 360 Hz adaptive target and a statistics self-check.
- A **Benchmark & Calibration Center** in **Settings → 8. System & Performance**:
  - CPU benchmarks on the real engine (raycasting, collision, pathfinding, scene graph, JS, Web Workers).
  - Bounded GPU benchmarks that use the GPU timer, or are labelled indirect.
  - Deterministic gameplay benchmarks, extending V27.bench.
  - Quick (~25 s), Standard (~3 min) and Extended (~8 min) modes, with progress, ETA and cancel at any time; settings are always restored.
  - CPU, GPU, gameplay and stability scores with a documented method, and a bottleneck verdict from controlled comparisons.
  - Calibration profiles with explicit apply and rollback.
  - Local history, comparison and JSON, CSV or text export.

Nothing runs or changes without the user starting it. Details: [docs/V2.8.1-benchmark-calibration-report.md](docs/reports/V2.8.1-benchmark-calibration-report.md). Tests: `tests/v281-agpe.test.js`.

## v2.8.0

**V2.8 (Hardware Intelligence & Performance Diagnostics)** is `(V2.8) valorant-fps.html`. The file previously uploaded under that name held V2.7.3; it is kept unchanged as `(V2.7.3) valorant-fps.html`, the baseline. V2.8 adds:

- Hardware and capability detection, with every value tagged detected, estimated, manual or unavailable.
- A Personal PC Profile.
- Low-overhead rolling performance statistics (lows, percentiles, CPU update and render split, GPU timer where supported, bottleneck estimate).
- An optional in-game overlay (Off, Minimal, Detailed or Advanced).
- A **Settings → 8. System & Performance** center with an exportable system report.
- 165 and 360 FPS caps, and tracking of WebGL context loss and restore.

It changes no graphics setting automatically. Details, measurements and limitations: [docs/V2.8-AGPE-report.md](docs/reports/V2.8-AGPE-report.md). Tests: `tests/v28-agpe.test.js`.

## Earlier releases

Summaries from commit and pull request titles and, for builds that had neither, from the page title inside the file.

| Version | Summary | Source |
|---|---|---|
| V2.7.3 | Animation 3.0, QA & Performance Polish | page title |
| V2.7.2 | Performance & Polish 2.0 | page title; recovered file |
| V2.7.1 | Animation Fidelity 2.0 | page title; recovered file |
| V2.7 | Animation, Performance & Gameplay Polish | page title |
| V2.6.1 | Competitive Ecosystem Refinement | page title; recovered file |
| V2.6 | Competitive Evolution | page title; recovered file |
| V2.5.1 | Tactical Intelligence Refinement | page title; recovered file |
| V2.5 | Tactical Intelligence: 5v5 squad AI | PR #42 |
| V2.4.1 | World refinement | PR #42 |
| V2.4 | World & Environment Overhaul | PR #41 |
| V2.3 | Agent Identity: looks and identity for all 29 agents | PRs #36 to #40 |
| V2.2 | Ability timers on game time, Enhanced Animations, High Fidelity for every ability | PRs #32 to #35 |
| V2.1 | Own layouts for Bind, Haven, Icebox, Lotus, Split and Skyline | PRs #29 to #31 |
| V2.0 | High Fidelity ability effects | PR #28 |
| V1.9.1 | `AGENT_TUNING` table for the Duelists' ability numbers | PR #27 |
| V1.9 | HUD layout rework, Ability Names, Classic HUD option | PR #26 |
| V1.8.1 | Content tier, Bandit ammo and weapon name fixes (in the `(V1.8)` file) | PR #24 |
| V1.8 | Gunplay depth, real Ascent layout, Ultra Realism tier | PR #23 |
| V1.7 | Graphics and lighting, controller support, bots, match mode, ranked ladder | PRs #1 to #22 |
| V1 to V1.5 | Initial uploads | no notes recorded |

There is no V1.6 release: the only file with that number was a renamed copy of V1.5.
