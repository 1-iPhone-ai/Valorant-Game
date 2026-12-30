# Ascension progress record

Status: **in development** on `work/main/ascension`. "V3.0 Ascension" is a project name and a proposed major release.
Nothing is tagged or released. The [versioning guide](../development/versioning.md) reserves 2.9 for graphics and names
2.10 as the next feature release, so the V3.0 number is a proposal for the owner.

Brought up to date against `bc66e85`; the base is `main` at `93358d0`, with its later documentation commit `bc678eb` merged in. The game is `game/valorant-fps.html`. All browser
runs are headless Chromium with software rendering (SwiftShader), and every controller is a script standing in for a
gamepad. No real controller, GPU or touch device was used, and no person has played it.

A test named below shows **what is checked**, not that it passes on the current head. Test files are in `tests/`.
Block names are the `V3.0 BLOCK` markers in the game file ([architecture](../architecture/ascension.md),
[career](../architecture/career.md)).

## Full-suite status

Complete CI runs on the game file as it was before the last screen fixes (`16f5829`):

- Against the active build, on `5b87a26` ([run 52166046028](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52166046028)): 579 tests, 574 passed, none failed, 5 are to-do placeholders.
- On the pull request's default builds, on `824a231` ([run 52169170395](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52169170395)): 579 tests, 574 passed, none failed, 5 to-do.
- On the pull request's default builds, on `8a1604b` ([run 52179855717](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52179855717)): 579 tests, 573 passed, 1 failed, 5 to-do. A squad smoke order in `ascension-tactics` was refused as already used. A teammate can spend their own smoke by themselves first, and the refusal then says so; the test now holds that back.

Commits after those change screens (the career tile, the briefing card under an open order wheel, a watched match), stop the viewer's keys acting in a match they only watch, and change tests; how a match you play goes is unchanged. Complete runs of that code, on `a82e583`:

- On the pull request's default builds ([run 52215283462](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52215283462)): 579 tests, 574 passed, none failed, 5 to-do.
- Against the active build ([run 52215282508](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52215282508)): 573 passed, 1 failed, 5 to-do. In `char-detail`, a check on the enemies' detailed models after a respawn was false. The check, and the code that builds and swaps those models, are as on `main`, and the pull-request run passed it on the same commit.
- On `bec879a`, which adds records and one failure message, on the default builds ([run 52232378346](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52232378346)): 579 tests, 573 passed, 1 failed, 5 to-do. A test in `ascension-access-review` timed out waiting for the kill feed and a sound caption to be on screen together. Both expire within seconds, and a 3 s delay before the test's first look fails it the same way. The test now fills them again when they empty; against a copy of the game whose HUD is not held on screen it still fails.
- On `29e5756`, on the default builds ([run 52246651952](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52246651952)): 579 tests, 570 passed, 4 failed, 5 to-do. A Gun Game start on Haven faced a wall because CI's browser sends a mouse movement of its own when the mouse is taken (the harness now stops it); the replay key listed a camera a bot had placed before the test stopped bot utility; a benchmark run recorded no samples (the game's sample window now stays open until it has frames); and a click in the Benchmark Center passed 30 s (the harness now allows 180 s). See [known issues](../branches/main/KNOWN-ISSUES.md#testing).
- On `295544e`, two runs, both failed on the same test: the default builds ([run 52302456782](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52302456782)), 579 tests, 573 passed, 1 failed, 5 to-do; against the active build ([run 52302462474](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52302462474)), 572 passed, 2 failed, 5 to-do. Both: a debrief test expected the attackers to plant against a blinded squad, whose utility can still wipe them; the test now switches utility off. The second also: a model-building step 0.2 ms over its limit on a slow runner. See [known issues](../branches/main/KNOWN-ISSUES.md#testing).
- On `63c5ed2`, two runs: the default builds ([run 52349287328](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52349287328)), 579 tests, 574 passed, none failed, 5 to-do; against the active build ([run 52349277056](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52349277056)), 573 passed, 1 failed, 5 to-do. The Deathmatch bot-facing test's own search picked a spot where one bot could not see the other; the test now makes the duel's check. `bc66e85` after it keeps a watcher's clicks and keys out of the match.
- On `555c808`, two runs, both failed (52426708351 and 52426701510): four tests, each traced to the test; see [known issues](../branches/main/KNOWN-ISSUES.md#testing).
- On `107b663`, two runs, both failed one test (52483151282 and 52483145138): a doorway start the test's own set-up could block, and a calls test's wait for a live round, cause not established.
- On `76ae63c`, two runs, both passed: the default builds ([run 52575964667](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52575964667)) and against the active build ([run 52575960329](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52575960329)), each 580 tests, 575 passed, none failed, 5 to-do. In the second, GitHub shut one shard's runner down with no test failed, and that job passed when run again. These are the first runs of the game file as it is now (since `bc66e85`) with no failure.
- On `25d7bae`, which adds only records, the default builds ([run 52603915306](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52603915306)) failed 1 test: an A press on a career result that the game dropped, since fixed; see [known issues](../branches/main/KNOWN-ISSUES.md#testing). Runs made after this record are listed in [pull request #47](https://github.com/1-iPhone-ai/Valorant-Game/pull/47).

Other runs have had failures: squad bot and test faults since corrected, and these, seen once each. No cause is known for that `char-detail` check, `ascension-cosmetics` training drills finding no live round, `ascension-calls` waiting a minute for a play that did not go, a click in the custom game editor passing 30 seconds, or that model-building limit. Gun Game on Bind opening with a wall in front of you (on `16f5829`, [run 52166047577](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52166047577)) had the same message as the Haven case above, so the browser's mouse movement is its likely cause, not shown. A High Fidelity creature not being drawn has a likely cause, a slow frame, not confirmed. See [known issues](../branches/main/KNOWN-ISSUES.md#testing).

Each shard's limit is 150 minutes, raised from 120 after one took 109; the longest since took 117 (84 in the runs of `76ae63c`).

Checked without a browser on `16f5829`: the 27 archive checksums match, and `v23-static.test.js` passes 20 of 20.

## The brief's story

| Step | Where it is checked |
|---|---|
| Trial with a fictional team, four named teammates | `ascension-career`: "Career: trial, a fixture with the career rosters, a call, the result once, reload, resume, forfeit and next roster"; `ascension-story` |
| Split called by controller in the buy phase, acknowledged, a refusal with its reason, a change of call | `ascension-playbook`: "controller: a split called in the buy phase, a refusal, a change of call, movement, a death and the go" (a quick match, not a career fixture); `ascension-story` does it in a career trial, emptying the teammates' flash charges and credits to force the refusal |
| After the loss, where the timing broke down, and practice of it | `ascension-calls`: "the calls of a fixture: what they are credited with, what the debrief finds, and the lost one practised again" (failed in CI on `d87a1e0`, where the fall back was noted at 0:12 and the test wanted under 0:10, changed in `8239177`; on `6c474fb`, where a wait for the play line timed out; and on `37cfa16`, where the split's deadline passed first, changed in `d88f0d2`; passed locally on 2026-12-26); `ascension-story` |
| The same opponents adjust to what they saw, and that can be used | `ascension-rivals`: "The rival who saw you hit A says so before the rematch, and the report says when you beat their read" (failed on `d87a1e0` in a local run and a CI shard, and in CI on `6c474fb`, where the briefing card was gone when measured, fixed in `6153842`; passed locally on 2026-12-26 and in CI on `ab286c1`); `ascension-demos-1-career`; `ascension-story` (with the rematch's match seed fixed) |
| Teammates, results, contract and rivalry survive closing the browser | `ascension-story` closes the browser and opens it again on the same profile; the career test above and demonstration 1 reload the page |

**Played from start to finish in one sitting, by controller:** `ascension-story` plays the whole sequence from a new profile by scripted controller: a trial, a split called with an
acknowledgement and then a refusal, a changed call, a lost round, the debrief and its practice, the rematch against
opponents who have adjusted, using that adjustment, closing and reopening the browser, and a quick match. It passed in
both CI runs on `126b4d2` ([run 52112253358](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52112253358), [run 52112253330](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52112253330));
its refusal check was changed afterwards (`99b63b6`), and it passed in CI runs 52166046028 and 52169170395. It forces
the career's seed, the waits, and the teammates' flash charges and credits (to get the refusal); in the B attack rounds
of the first match and the first round of the rematch nobody can be hurt until the spike is down, and the player is
moved onto the site to plant; it also forces how rounds end, the rematch's match seed and the quick match's score. So it
shows that the sequence works, not that it is fun or fair, or that a player would find the weakness. No person has
played it.

## Milestones

### A. Protect the existing game

- **Implementation:** fixes in the older game code (lost WebGL context and GPU steps in the benchmark, V2.6 competitive
  saving and results, ranked Bot Skill, weapon skins, Enhanced Animations, early AudioContext, controller and mouse
  faults), listed in the [changelog](../../CHANGELOG.md). The `viewmodel` test failures came from test timing and
  Chromium 158 assumptions and are fixed ([known issues](../branches/main/KNOWN-ISSUES.md)).
- **Evidence:** `active-fixes.test.js`, `v26-integrity.test.js`; `fixtures.test.js`: "two matches from the same seed
  deal the same teams and plans; another seed does not", "a profile written by V2.6.1 loads on the active build and is
  still there after a reload", "the clean profile is a new player". Screenshot tool: `tests/tools/ascension-shots.js`.
- **Gaps:** the baseline screenshots are not in the repository. One PlayStation pad test failure was not reproduced, and
  the GPU benchmark test still depends on frame speed ([known issues](../branches/main/KNOWN-ISSUES.md)).
- **Next:** nothing beyond the full-suite triage.

### B. The career loop

- **Implementation:** STORE, WORLD, CAREER and HQ. Fixtures are V26 matches with persistent roster IDs; a result is
  applied once, keyed by the fixture.
- **Evidence:** the career test above; `ascension-hq`: "Controller only: new career, trial, headquarters, fixture,
  report, reload, next fixture" and "Keyboard and mouse: menu, new career, pages, back steps and confirmations";
  demonstration 1; `ascension-story`.
- **Gaps:** the tests decide rounds themselves, so the loop is shown to work, not to be enjoyable or balanced.
- **Next:** a person plays two fixtures.

### D. Verify and deliver

- **Implementation:** the test harness now defaults to `game/valorant-fps.html`; a test that means an archived build
  names it. 32 files under `tests/` that `main` already had are changed, the harness among them. Some expected values
  follow what V2.5 to V2.7.3 already did on `main`, others follow behaviour this branch changed, and some older Match,
  map and bot tests now switch Squad AI or "Unified enemies" off to test the older movement. A review of these edits
  found checks that had become looser; they were tightened again.
- **Evidence:** the full-suite status above and the six demonstrations below.
- **Gaps:** where an older test switches a feature off, it no longer covers that feature's default state. The review of
  the older tests was by automated agents, not a person.
- **Next:** review draft pull request #47 to `main`. Nothing is merged, tagged or released.

## Divisions

### 01. AI intelligence

- **Implementation:** AIMIND (tendencies, decaying team and rival memory, pressure, match director), on by default
  (`v30AiMind`); off in V27/V28 benchmark matches. Sight, smoke, sound error, callout delay and team boundaries are the
  older V2.5 squad AI's, which AIMIND works within (`v25-ai`: "fairness: sight needs eyes, a field of view, no walls and
  no smoke; sounds have an error; callouts take time and stay in the team").
- **Evidence:** `ascension-aimind`: "Paired simulations: changing only what red cannot know leaves every red decision
  the same", "Paired simulations: changing only what your squad cannot know leaves what it does and says the same",
  "What red carries into the next round is only what it observed", "Rival memory: a pattern they saw changes their plan
  in the next meeting; one they never saw does not", "Tendencies last across matches and show in play; the setting and
  Squad AI off take them away". Measurement: `tests/tools/plant-rate.js`.
- **Gaps:** with AI Mind on, attackers win somewhat less often. In one measurement of an earlier build (your side
  attacking, you standing unhurt, 960 rounds per arm) they won 22.9% on against 29.6% off; not traced. The paired runs
  cover only the state they vary. `mechanics` is computed as a tendency but no AIMIND hook reads it; aim differences come from V25 personalities
  and skill.
- **Next:** trace the win-rate difference with `plant-rate.js`.

### 02. Communication and personality

- **Implementation:** COMMS (voice styles, priorities, per-speaker cooldown, captions, mute, optional speech, off by
  default); PLAYBOOK for orders and refusal reasons. The radio drops an opponent's line unless it is a public one
  (checked in `ascension-playbook`: "keyboard: open, call, go, fall back, mouse safety, captions and mute"); commentary
  is for watched matches and public events only.
- **Evidence:** `ascension-playbook`: "keyboard: open, call, go, fall back, mouse safety, captions and mute" and
  "radio: V25's own lines come in the speaker's voice with the same facts and priority";
  `ascension-tactics`: "controller: single squad orders from the wheel, at the crosshair, with answers and refusals";
  `ascension-review-oldgame`: "Teammate Callouts off: no teammate is captioned". `ascension-radio` checks that what a
  teammate says is what that bot then does: `[L]` orders thrown or declined with why, squad moves called by a bot that
  acts on them, "in place" only for those there, deaths reported by the living, no trade call once the killer is down.
  Automated reviews found the faults those cases cover, several of them also on `main`.
- **Gaps:** spoken output has never been listened to. No test covers interruption or cooldown. Lines are fixed phrases.
  No test drives the stack or retake callers, the "staying" line, the suppressed refusal or the save-advice gate in
  Spike Rush and custom games.
- **Next:** a test for priority and cooldown; hear the speech in a desktop browser.

### 03. Professional career

- **Implementation:** CAREER and HQ: trials, offers, roles, benching, transfers, titles, retirement and Hall of Fame; a
  manager path with organisation, colours, emblem, scouting and roster; fictional currency; a scouting report (400 MK).
  Offers differ in role, salary, bonus, length, guaranteed matches, season goal and role fit, and list their pros and
  cons. The match rating counts support (assists, trades, fighting beside a teammate), objective play and calls that
  landed, as well as kills and deaths.
- **Evidence:** `ascension-career`: "Career: a manager fixture is watched with the organisation squad, or simulated, and
  counts once", "Career: a player through seasons of offers, benching, transfers and retirement stays consistent",
  "Career: a title is awarded once with its prize, and a mid-season transfer moves the player"; `ascension-review-career`
  (23 tests); `ascension-hq`; `ascension-rivals`: "The scouting report is not sold without the money for it, and
  training says what it changes", "A manager sees the habits of a player once that player is scouted".
- **Gaps:** money buys little. In matches you play, extra training moves only coach trust. Habit words are free in the
  brief and lineup, and the paid report repeats them; the price is not balance-tested. A manager cannot call plays.
- **Next:** give money a second real use, or put only unseen information in the report.

### 04. Living competitive world

- **Implementation:** WORLD: persistent players and teams, regional seasons and playoffs, qualification to an
  eight-team international Ascension Cup, standings, transfers, retirement, new talent, player development by age and
  potential, bounded team chemistry (in played matches it affects coordination and communication), news from results,
  compact summaries. Background fixtures are simulated a week at a time, between matches.
- **Evidence:** `ascension-career`: "World: ten seasons from three seeds keep rosters, schedules, standings and size
  bounded", "Career: ten manager seasons through the public API stay consistent and under the size limit";
  `ascension-demos-2-seasons`; `ascension-lifecycle`: "a long career stays within its bounds and still saves".
- **Gaps:** direct club-to-club moves are rare (4 to 5 per seed in ten seasons). Whether the circuit is interesting or
  balanced was not judged.
- **Next:** decide whether the transfer market should be busier.

### 05. Tactical leadership

- **Implementation:** PLAYBOOK: presets for both sides, editor with six saved plays, wheel (plays, orders, squad orders,
  saved, comms), go and fall back, routes on the radar, per-round order log.
- **Evidence:** `ascension-playbook`: "every match map has valid presets for both sides", "utility is really thrown, a
  wrong kit is refused, and saved plays persist through the editor", "defence: a stack sets up on its site, and a retake
  waits back and goes in after the plant"; `ascension-tactics`: "defence: a dead caller gets a reason, and the utility
  held for their word is let go", "a live play is drawn on the radar: each teammate's set-up point and the way there",
  "the editor previews the routes top down, before and while editing a play"; `ascension-calls`.
- **Gaps:**
  - Only the round's last call is judged.
  - A squad order, and a go given at the barriers with nobody in place, still count as landed or "went".
  - Retake utility stays locked if the spike is never planted.
  - The 45 s and death release also frees charges that fire on contact, so Squad AI may spend them early.
  - The route preview is only in the play editor. Jump cannot be bound to G (an older handler takes G first).
  - A teammate who moves under 1.2 m in 6 s of real time is given up on, which matters at very low frame rates.
- **Next:** settle how calls are judged and credited.

### 06. Gunplay and movement

- **Implementation:** fixes in the older game code (knife inspect and reload, knife while down, footstep spacing below
  60 fps, damage flashes, slide tilt) and GUNPLAY (hit marker and damage flash settings). No weapon figure changed.
  Camera shake, weapon sway, view bob and camera motion were already adjustable in Settings and remain so.
- **Evidence:** `ascension-gunplay` (13 tests), for example "automatic fire keeps each gun's rate at every frame rate,
  mouse and controller", "recoil recovery takes the same time at every frame rate and returns the view", "footsteps fall
  at the same spacing at every frame rate"; [gunplay drills](../branches/main/BENCHMARKS.md#gunplay-drills) at 30, 60
  and 144 Hz on a virtual clock; hit feedback and low-health warning: `audio-feedback.test.js` (an older test, unchanged
  on this branch).
- **Gaps:** nobody has judged the feel; no device latency was measured. Left as they are: no buffer for an early
  semi-automatic click, one shared last-shot timer, mouse aim not re-entered after a reload. The mouse-wheel weapon
  switch has no dead check (older code).
- **Next:** add the dead check; the owner decides on the three feel items.

### 07. Controller 3.0

- **Implementation:** CONTROLLER: remapping with conflicts, independent axes, deadzones, curves, aim-down-sights
  overrides, calibration, input display, aim slowdown with an off switch. Rear buttons that a pad reports as extra
  buttons can be bound as Extra 1, 2 and so on, and the page explains what a web game cannot reach (tried with a
  scripted pad only).
- **Evidence:** `ascension-controller` (11 tests), for example "DualSense: remap with conflicts on the settings page,
  saved, then played, playbook included", "aim slowdown: only on an enemy the player can see, adjustable, off when off,
  and it never fires", "DualSense: disconnect, reconnect, focus loss, keyboard and pad switching, held aim after a
  reload", "Xbox: start menu, agent select, buy, play, pause, results and the other screens without a mouse".
- **Gaps:** no physical DualSense or Xbox pad, so browser mappings, rumble and Bluetooth are unverified. In Settings,
  Controls & Aim, the rows above the controller's own pages are not walked line by line.
- **Next:** play through on real pads.

### 08. UI and UX

- **Implementation:** UI and the `V3.0 CSS UI` styles: one visual system, two main actions, a layout pass that keeps HUD
  panels apart, arrow keys in the buy menu. The headquarters shows the next opponent, the lineup, the stakes and one
  primary action (checked in `ascension-hq`: "Controller only: new career, trial, headquarters, fixture, report, reload,
  next fixture").
- **Evidence:** `ascension-ui` (5 tests): "Start menu and menu screens at three sizes: two main actions first, nothing
  clipped or covered, focus visible, no trap", "Career, match HUD, buy menu, pause, results and a custom scenario at
  three sizes", "Narrow windows and large sizes: nothing crosses the briefing, tag, announcement or feed; buy menu by
  arrows; readable dim text; result names click", "Radio captions: clear of the crosshair at short and narrow windows,
  all six lines of a split call where there is room"; `ascension-review`: "At 1280x720 the whole pause menu is on screen,
  and keyboard focus stays visible on a shorter one".
- **Gaps:**
  - The older screens were restyled and repaired, not rebuilt.
  - On a phone held sideways the fixture brief still overlaps the playbook box and kill feed (a reviewer's
    measurement); the layout pass does not run on windows narrower than 761 or shorter than 481 px.
  - On small windows the brief or announcement can reach past the crosshair in the buy phase. `ascension-rivals` checks
    that the brief alone stays above it at 1280x720 and 900x600. At 960x540 and with HUD Size 130 it may not: `3c63924`
    measured the card from 2 px above to 13 px below the crosshair at 960x540, depending on the font, and the later fix
    (`6153842`) did not test either.
  - At 900x600 the pause menu's career card scrolls.
- **Next:** measure the brief and announcement against the crosshair at 960x540 and at HUD Size 130.

### 09. Replay and coaching

- **Implementation:** DEBRIEF: match recording, seekable timeline, speeds, player and free cameras, heatmaps, coaching
  notes with time and evidence, order timing, practice retry labelled as reconstructed, optionally with the same call;
  utility that stands (walls, zones, devices) is recorded and drawn.
- **Evidence:** `ascension-debrief` (11 tests), for example "a career fixture is recorded, reviewed, practised and
  returned to; records do not move; headquarters opens it again", "controller and keyboard alone: quick play result,
  replay controls, practice and back; the world is left as it was", "walls, zones and devices of both squads and of yours
  are recorded, drawn in the map and in 3D, until they go", "every agent’s every ability: whatever it leaves standing is
  in the replay"; `ascension-calls`: "a play of your own, called in defence, is practised again as it was, also once its
  slot is gone"; `ascension-story` drives the notes, the order timeline and the practice tab by controller.
- **Gaps:** practice does not restore ultimate points, smokes, walls, traps, dropped weapons or what a side had noticed.
  Benchmark matches are recorded too, so one can replace your last-match debrief. Only the last match, and the last
  career fixture on disk, are kept.
- **Next:** do not record during a benchmark.

### 10. Training center

- **Implementation:** TRAINING: aim, movement, recoil and reaction drills; retake, post-plant, clutch and team execute;
  seeds, trends, sessions from recorded data, and a notice when there is too little. Each drill explains its metrics.
- **Evidence:** `ascension-training` (9 tests), for example "Training: each aim drill runs to a score from the screen, a
  seed lays it out the same again, the gun comes back", "Training: figures and trends wait for enough data;
  recommendations and sessions follow what was recorded".
- **Gaps:** the thresholds behind recommendations are fixed figures, not tuned with players; nothing shows the drills
  improve play.
- **Next:** check the recommendations against a real player's history.

### 11. Modes and creation tools

- **Implementation:** MODES: Team Deathmatch, Gun Game, Elimination, 1v1 Duel, Team Retakes, custom rules, scenario
  editor, share codes. The editor previews spawns on a top-down map, refuses impossible set-ups with a reason, and
  saves, restarts and shares presets. From a fresh start QUICK PLAY is a 5v5 Match.
- **Evidence:** `ascension-modes` (18 tests), for example "Scenario: no ranked, career, competitive or profile records,
  and everything comes back on exit", "Modes: elimination, 1v1 and team retakes are played to a result", "Share codes: a
  round trip keeps the scenario; damaged and crafted codes are refused"; `ascension-front`: "a fresh start: QUICK PLAY
  and a lock-in are a 5v5 Match with your squad, career untouched; the next visit offers the last mode picked";
  `ascension-demos-5-modes`.
- **Gaps:** in Team Deathmatch, Elimination and Duel on Bind the attacker spawn faces a wall about 5 m away. A quick
  match is first to 13 by default. QUICK PLAY pressed before the competitive player pool has loaded starts default bots
  (seen only with loading delayed on purpose).
- **Next:** fix the Bind spawn facing; the owner decides the quick match length.

### 12. Broadcast and commentary

- **Implementation:** BROADCAST, for watched matches only: director camera with manual override, replay cuts,
  introductions, series score, optional commentary on public events. Camera holds and a minimum gap limit cuts, and
  recent commentary lines are not repeated.
- **Evidence:** `ascension-broadcast` (7 tests), for example "Broadcast Desk: intro, director holds and priorities,
  manual override, commentary from real events, replay cut, series", "Broadcast from the controller, the settings it
  keeps, and nothing of it while you play", "Broadcast: a tournament series is the bracket's own score, and the next map
  follows from the result", "Broadcast: commentary is shown with radio captions off or on important only, and the bar
  says when the HUD hides it".
- **Gaps:** an exhibition series is forgotten on reload; turning Kill Cam off also turns the cuts off; nobody has judged
  the camera or the lines.
- **Next:** a person watches a series.

### 13. Progression and customization

- **Implementation:** COSMETICS: 30 achievements, banners, emblems, titles, cards, sprays, two workshop finishes, and
  a trophy case with team history; the headquarters record page also lists trophies and seasons. Cosmetic only.
- **Evidence:** `ascension-cosmetics` (5 tests), for example "An older profile keeps every unlock and choice, and what
  its record shows is recognised once", "A career fixture: the result shows what it unlocked, a result submitted again
  changes nothing".
- **Gaps:** XP and level still count career matches although V26 season and career totals no longer do; saves that
  already counted them are not rewritten. Unlock pacing is untested with players.
- **Next:** decide whether career matches should give XP.

### 14. Accessibility and usability

- **Implementation:** ACCESS: skippable tour, settings search, HUD and crosshair profiles with checked codes, cues that
  do not rely on colour (off by default), captions, reduced motion, sound levels, ability explanations (off by default),
  exact resume point.
- **Evidence:** `ascension-access` (5 tests), for example "The tour is offered once, skippable and replayable, and
  settings search finds options by keyboard and controller", "Career: the pause menu and the start screen say exactly
  which round and score a save resumes at"; `ascension-access-review` (5); `ascension-front`: "the NEW HERE tour is
  offered to someone new, not to someone with a saved profile".
- **Gaps:** not tried on a touch device, where there is also no plant or defuse button (older code) and QUICK PLAY now
  starts a Match. Which parts a HUD preset hid is forgotten on reload, so they stay hidden until shown or Default is
  applied.
- **Next:** try the menus and HUD on a touch device.

### 15. Persistence

- **Implementation:** STORE (slots, checksum, last-known-good, quarantine, export and import, migrations), apply-once
  results in CAREER, and save fixes in V26. A migration first copies the old save aside, and each career change is saved
  as it is made.
- **Evidence:** `ascension-career`: "Store: verified writes, recovery, quarantine, interrupted and quota writes, import,
  migration, opt-out, erase"; `ascension-review-saves` (8 tests), for example "Saves: a result the full browser store
  could not keep survives the next fixture and is applied on reload"; `ascension-demos-3-saves`; `v26-integrity`.
- **Gaps:** imports accept wrong types in some display-only fields. A slot deleted in another tab is written again by
  this tab's next save. A second tab, full storage and interrupted writes were imitated, not produced by a real browser.
- **Next:** decide whether a delete should win; check the remaining field types.

### 16. Engineering and performance

- **Implementation:** guarded hooks, release on leaving a mode, comparison tools, CI in 20 shards.
- **Evidence:** `ascension-lifecycle`: "every mode entered and left again and again releases what it took: cycle 1 of 5"
  to "cycle 5 of 5" (split in `90ffffb` after the single test ran out of time in CI on `5fc3e5f`; all passed locally on
  2026-12-26); `tests/tools/ascension-perf.js` with
  [the comparison](../branches/main/BENCHMARKS.md#ascension-engineering-baseline-comparison-and-lifecycle).
- **Gaps:** the comparison is in software rendering; nothing was measured on real hardware. On the build at `63c5ed2`
  a frame's JavaScript is -0.1 to +0.1 ms from `main`'s at the median, -0.2 to +0.3 ms at p95 and -0.1 to +0.4 ms at p99, with
  the ranges overlapping (the run on `68679d6` measured up to 0.9 ms above at p99 when spectating); a squad bot's decision costs
  0 to 0.03 ms more, differing from one set of runs to the next; AI Mind is not the cause, and the rest is not traced. A reviewer's
  tab crashed after about 560 career matches in one page; not reproduced. The "no layout read" checks of
  `replay-identity.test.js` and `showroom.test.js` failed on `d87a1e0` on reads made by the UI layout pass; `8239177`
  moved the pass out of the frame and both files passed locally.
- **Next:** measure on real hardware, and trace the remaining cost.

## Older behaviour noticed, not changed

Both come from reading the code and were not tested.

- A bot's self-revive ultimate may not apply to your own shots: `damageEnemyActor` never calls the squad AI's revive
  check (`main` also calls it only from the squad AI's damage function).
- The live scoreboard shows opponents' ultimate points, as on `main`.

## Decision for the owner

The title and menu logo say "VALORANT", the crosshair presets carry real professional players' names, and the settings
mention "VCT". This conflicts with the brief's rule on original branding. It was left as it was.

Whether to reshape the head and leg hit boxes, which are the same on `main`
([known issues](../branches/main/KNOWN-ISSUES.md#hit-boxes-also-on-main-checked-by-two-automated-passes-not-changed)).
Either change alters what a shot does, so it was not made.

## The six demonstrations

Details, numbers and what each does not prove: [Ascension demonstrations](ascension-demonstrations.md). The Status column
gives what was reported when each was written, on earlier builds, and what has changed since. In CI run 51783766156 on
`d87a1e0`, read while it was still running, the tests of demonstrations 1, 2, 3 and 5 passed, and two tests in
demonstration 4's file failed. The latest full runs are under [Full-suite status](#full-suite-status).

| # | Demonstration | Test or tool | Status |
|---|---|---|---|
| 1 | Career fixture by controller, reload, changed playbook, same opponent | `ascension-demos-1-career` | Failed in CI on `5fc3e5f` (the fifth defender of the pad-fire round did not fall to the pad), changed in `1806e07`, passed in CI on `ab286c1`. Shortcuts: the first fixture's hits on A are scripted; the test decides rounds (all but one, shot with the pad at defenders it places); in the rematch's first round the opponents cannot draw a stack plan. It failed twice with no read explained (2026-12-25, and in CI on `cb5caa6`): most likely (the CI log names no plan) because a stack on A drawn by chance can leave their memory nothing to change. The test now takes that draw out; it passed in CI run 52066432473 on `4f3e7f0` |
| 2 | Ten seasons on several seeds | `ascension-demos-2-seasons` | Passed when reported: three seeds, no check failed |
| 3 | Legacy profile, backup, damaged import, interrupted write, repeated result | `ascension-demos-3-saves` | Passed when reported. Failures were imitated in the page |
| 4 | Record, review, practise, return, records unchanged | `ascension-debrief` | 8 of 8 when reported. The file now has 11 tests. The career fixture walk and a held respawn failed on `d87a1e0` (fixed in `7352830`); `b3beb34` reports all 11 passing |
| 5 | Every new mode, quick play, AI off, spectating, reconnect, keyboard | `ascension-demos-5-modes` | Failed in CI on `37cfa16` (the intro card had gone before the pad reached it), changed in `9b4bbfd` and `7307f93`, passed locally with each change. Failed in CI on `79dada2` (with Squad AI off no bot moved, on a map the demonstration had not chosen), changed in `e43252e`, passed in CI on `cb5caa6`. Modes ran a few seconds each; screenshots were looked at by the agent |
| 6 | Baseline against candidate | `tests/tools/ascension-perf.js` | `93358d0` against `95f52a0` (2026-12-24), `4f3e7f0`, `68679d6`, `7364e3a` and `16f5829` (2026-12-27) and `63c5ed2` (2026-12-28), three runs of each, software rendering only. A menu and live-play regression found between the first two candidates (CSS restyling the HUD) was fixed in `12da541`; a smaller difference remains |

## How to run the tests

From the repository root, in a POSIX shell. CI uses Node 22.

```sh
(cd archive/versions && sha256sum -c SHA256SUMS)
cd tests
npm ci
npx playwright install --with-deps chromium        # once
export GAME_FILE=game/valorant-fps.html
export GAME_FILE_V28="$GAME_FILE"
export GAME_FILE_V281="$GAME_FILE"
node --test v23-static.test.js                     # no browser
node --test --test-concurrency=1 smoke.test.js
node --test --test-concurrency=1 ascension-*.test.js
node --test --test-concurrency=1 ascension-demos-*.test.js   # demonstrations 1, 2, 3, 5 alone
npm test                                           # the whole suite; takes hours
npm test -- --test-shard=1/20                      # one CI shard
```

For CI: Actions, *Game regression tests*, *Run workflow*, `game_file` = `game/valorant-fps.html`. The comparison tool's
commands are in [benchmarks](../branches/main/BENCHMARKS.md#ascension-engineering-baseline-comparison-and-lifecycle).

## How to resume

Branch `work/main/ascension`, draft pull request #47 to `main`. To play it, open
`game/valorant-fps.html` in a desktop browser (Three.js loads from a CDN). From a fresh start QUICK PLAY is a match;
career mode is the second main button.

Next, in order:

1. Read the full-suite record above; it says what is verified. The new test files stand the pointer lock in (`bootStandIn` in `tests/harness.js`): CI's browser is slow and unsteady while a real one is held.
2. Review the draft pull request to `main` (#47). Do not merge, tag or release it.
3. Take the owner's decisions: version number, branding, quick match length, how calls are credited, hit boxes.
4. Test on real hardware: controllers, a GPU, a touch device, and a person playing.

Open problems are also listed in [known issues](../branches/main/KNOWN-ISSUES.md).
