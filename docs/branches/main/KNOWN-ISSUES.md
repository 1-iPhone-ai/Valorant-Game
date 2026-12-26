# Main branch: known issues

## Testing

- **CI was already failing before the reorganization.** At `6fd1cd7`, on the default builds: `viewmodel` (draw, recoil, reload choreography) in one shard, and three `v281-agpe` tests (GPU tests, quick full benchmark, cancel and context loss) in another. The three `v281-agpe` tests failed both on PR #46 and after its merge.
- **After the reorganization** (2026-12-21, three runs of the same tests): quick full benchmark and cancel/context loss failed in all three, GPU tests in two, `viewmodel` in one.
- Other tests have failed in single runs only: `photo mode`, a High Fidelity Duelists budget test, a first-person `gate` test and the PlayStation pad test ("holding L2 aims"; not reproduced in four local runs on 2026-12-23). Treat as suspected flaky until shown otherwise.
- The viewmodel and `v281-agpe` failures above are fixed (test timing and Chromium 158 assumptions, plus two benchmark faults). The GPU test still depends on frame speed.
- **The two benchmark faults are fixed in the active build only.** The archived V2.8.1 never changes, so on the default builds (pull requests and pushes) the `v281-agpe` GPU tests and cancel/context loss can still fail on Chromium 158 (both reproduced on CI's build, 2026-12-24: a GPU step left without a time after a long stall, and a lost context reported as "GPU workload failed: Cannot read properties of null (reading 'trim')"). A run with `game_file` = `game/valorant-fps.html` tests the active build there too; before 2026-12-24 that file read only `GAME_FILE_V281`, so CI run 51537405935 ran it against the archive.
- **Full suite on the current build** (CI run 51410881607, `main` at `93358d0`, 65 failures). Fixed since: `ranked`, `cinematic`, `cast`, `menu`, the Match economy test, `viewmodel`, `v281-agpe`, the AudioContext checks in `audio-identity`, the rendering, animation and structure failures (`anim`, `bot-anim`, `body`, `bot-motion`, `bot-identity`, `v23-static`, `agent-roster`, `identity-budget`, `world`, `audio-pad`, `ultra`, `weapon-anims`, `arena-polish`, `hud-settings`), and `match`, the map bot tests (`ascent`, `bind-haven`, `split-skyline`, `icebox-lotus`), `v25-ai`, `bot-mechanics`, `replay` and `replay-identity`. The last group was written for V2.4 (first to 7, `updateEnemies` driving every bot, your death ending the round); the squads now have their own walk, plant, defuse and map-device tests, which also found squad bots sticking under practice targets and on doorway edges, and a displaced planter or defuser never finishing (both fixed). These were checked locally with software rendering. Tests in `replay-identity`, `v25-ai` and `icebox-lotus` failed again on `d87a1e0` in CI run 51783766156; see [status](STATUS.md#full-suite-status) for the combined result.
- On CI run 51537405935 a mouse click on the career's name field (`ascension-hq`) passed Playwright's 30 s default. Not reproduced on Chromium 158 or 159; the test now allows 180 s, as for loading.
- On CI run 51619647217 the three `ascension-cosmetics` failures were wall-clock limits: two mouse clicks on the collection's titles tab passed Playwright's 30 s, and six frames of the 1920x1080 load passed 120 s. Not reproduced on Chromium 159 (all five tests pass unchanged, 2026-12-24), and no cost was traced to the cosmetics code: a menu frame takes the same as on `main` (about 400 ms at 1280x720 and 800 ms at 1920x1080 in software), with the collection open 360-400 ms at 1280x720. Clicks now get 180 s, and the controller test loads at 1280x720 and draws the 3D scene at half size at 1920x1080.
- The squad walk, plant and defuse rounds (`tests/squad-round.js`) use random agents, so a rare case can still fail: in 200 local Haven A attack rounds, one ran out of time with a bot still trading pistol shots with a blinded one across the map, and one counted a stuck hunter (2026-12-24).
- `v25-ai` "rounds with you in them" failed once locally (the round still live after every teammate was hit for 999) and passed six reruns; an agent's shield or untouchable state is the suspected cause (2026-12-24).
- On the CI run of `f4dd481` a mouse click on the custom game editor's map step (`ascension-modes`) passed Playwright's 30 s while waiting for the button to be visible and still. Unexplained and not reproduced: locally nothing in the editor moved, re-rendered or animated over 30 s of watching, and a click there takes 3 to 8 s at about 300 ms a frame (the map step also rebuilds the map in its handler, about 4.5 s). That test's clicks now get 180 s (2026-12-25).
- Two failures of the Ascension run at `f4dd481` were not reproduced, and their logs hold no state (2026-12-25). `ascension-demos` demonstration 5, "the pad fires after the reconnect": likely the player, standing still in team deathmatch, was dead at the pull (a dead player's pull leaves the magazine as it was, shown separately). `ascension-playbook` keyboard, the squad never heading for a mid-round call's marks: likely the call's real-time deadline, or a fight. Both tests no longer depend on these; demonstration 5 now prints the state if it fails.
- The harness default is the active build since Ascension. On `main` as released it is still V2.4: set `GAME_FILE=game/valorant-fps.html` there. A few files still test an archived build when `GAME_FILE` is unset (see [testing](../../development/testing.md)), so a plain run does not cover the active build in them.
- The result of the newest full run of the Ascension branch is in [status](STATUS.md#full-suite-status).
- Ascension demonstration 1 failed once because the rematch explained no read (match seeds come from the clock) and passed on a rerun. The likely cause, inferred from the code and not observed, is that their squad already had its defenders on A, so the memory changed nothing (2026-12-25).
- `ascension-playbook`, "a tap of D-pad right still pings", got no ping in two local runs and passed on rerun; a slow tap crossing the hold threshold is suspected, not confirmed (2026-12-25).
- V2.5.1, V2.6, V2.6.1, V2.7.1 and V2.7.2 have no tests and no reports.

## Runtime

- With a controller, the rows of Settings > Controls & Aim above the controller's own pages are not walked line by line: up from those pages' tabs goes up the keyboard bindings' left column, past the stick sliders and switches, which are reached from the right-hand column (2026-12-25).
- Three.js r128 is loaded from `cdnjs.cloudflare.com`; the game does not start offline unless the browser has it cached.
- A reviewer's tab crashed after about 560 career matches in one page. Not reproduced (2026-12-25, software rendering): 300 matches simulated from headquarters kept nodes and listeners flat and the heap within 61-65 MB; 40 manager and 30 player career matches launched in 3D and forced to a result, kept nodes and listeners flat with the heap at 72 MB and the renderer process near 500 MB. A full 560 launched matches was not run. A test harness that keeps element handles (Playwright `waitForSelector`) holds every old result card.

- The competitive record is written a moment after a match, off the combat frames; a write still waiting is flushed on `pagehide`. A crashed or killed tab can still lose it.
- Squad AI bots do not plan routes through Bind's teleporters or Lotus's standing wall: they take a pad they walk onto, and shoot the wall only while next to it. The "Bots Use Map Mechanics" setting governs the other bots only.
- The floating practice targets stay in Matches. Squad bots walk under them; with Squad AI off (and in Wave mode) a bot can still catch on one that hangs low (the walk grid does not include them), as since V2.1.
- Squad AI's walk grid does not include ability walls either. A bot marking time beside one plans round it when that way is at most 25 m longer, and checks that length again when its goal or the walls change or it is moved more than 2 m at once (2026-12-26). Otherwise (a wall across a choke, or across the only way the grid has, as past the east face of Ascent B's tall crate, the 2 m gap at the crate's other end being too narrow for the grid) it presses against the wall until it expires or the stuck recovery moves it. In 2,400 repeatable Ascent squad rounds (A and B, plant and defuse, both sides, the same rosters and a stepped clock for both builds) 4 counted a bot as stuck with this and 16 without it. In 1,500 Haven C defuse rounds with the wall-end fix, one still counted a bot as stuck (9 before it, 2026-12-24). On Icebox's B site the teammate defusing filled the gap such a wall leaves beside the container stack: 14 of 3,000 blue defuse rounds counted a bot as stuck (33 of 3,000 on `93358d0`, before Ascension), none once a bot marking time against a still teammate shoulders past it (2026-12-25; 3,000 Haven C rounds also counted none).
- A squad bot's own Sage wall is checked once, as it is thrown (2026-12-26): it is held back if it would cut off a teammate, a teammate's goal or, when attacking, a spot the squad takes on the site. Walls from a called play (the only way a squad bot throws Deadlock's), from the player or from Vyse's trap are not checked, and neither is a goal chosen after the throw. In 3,028 repeatable Ascent B attack rounds with a Sage and a Deadlock put into both squads, 9 on `748a22d` had a bot make no headway for 0.8 s at (6.1, 33.7) against its own squad's wall (1 counted it as stuck) and none with this check; 6 still counted a bot as stuck, each beside the other squad's wall. Such a wall is the likely cause of the Ascent squad test's stick at that spot in CI (shard 20), though the CI round itself could not be replayed and the test is unchanged.
- A squad bot that empties every weapon keeps facing its target instead of going back to the objective (seen only in test rounds, where attackers who cannot die fire pistols at blinded bots across the map).
- Enhanced Animations: someone who chose Off before 2026-12-23 gets the quality tier's default (on) until choosing Off again.
- Since V2.7 the unified animation drives the bots, so V2.3's ready dip, aim spring, mass-scaled stagger and idle styles do not show on Wave, Deathmatch and Range bots unless Settings > "Unified enemies" is off. Windups, casts, reloads, plant and defuse, door pushes and death poses show either way.
- Below 10 frames a second a spike plant or defuse takes longer than its stated time (progress advances by at most 0.1 s a frame), while the round and spike clocks keep wall time, so a spike can go off on a defuse that would have made it. In `main` as well. With frames delayed by 1.2 s, every Team Retakes round ended "SPIKE DETONATED" (2026-12-24).

- A playbook call gives up on a teammate ("can't get to") who has moved less than 1.2 m in 6 s of real time. Squad movement advances at most 66 ms of game time a frame, so at a frame every couple of seconds teammates who are walking normally can be dropped; with 2.5 s added to each frame all four were (2026-12-25).

## Ascension (in development)

Open items of the V3.0 work on `work/main/ascension`, as of `d87a1e0`. "Reviewer" means an automated review pass, not a person.

### Play

- Only a round's last playbook call is judged: a call that went and was then changed to one that never went reads "never went" and earns no credit.
- A squad order has no go, so a won round with only an order still counts as a call landed. A go given at the barriers counts as "went" even with nobody in position. A defence hold that sends no utility and gets no go reads "never went".
- Practising a round repeats only its last call and no fall back. It does not restore ultimate points, smokes, walls, traps, dropped weapons or what a side had noticed; the practice screen lists the differences.
- A retake play keeps its utility locked until the round ends if the spike is never planted.
- On defence, held utility freed by 45 s without a go, the plant or your death includes throws that were waiting for contact, so Squad AI may spend them before the attack arrives.
- Once a play has gone, a later HOLD order cannot be undone with GO ("already going"). An automatic GO leaves a teammate on your single order where they are.
- With AI Mind on, attackers win somewhat fewer rounds against a player who only stands there: 22.9% against 29.6% with it off, one measurement of 960 rounds each, cause not traced ([benchmarks](BENCHMARKS.md#ascension-engineering-baseline-comparison-and-lifecycle)).
- QUICK PLAY's match is first to 13 by default, long for a quick button.
- QUICK PLAY pressed before the competitive player pool has loaded starts a match against default bots. A reviewer reproduced it only by delaying the browser database by 120 s.
- A touch screen has no plant or defuse button (as before), and QUICK PLAY now starts a Match. Touch play was not tested.
- Jump cannot be bound to G: the older key handler opens agent select first (as on `main`).
- The mouse wheel, and keys 1 to 4, have no check for being down (as on `main`; from reading the code).
- The attacker spawn on Bind still faces a wall a few metres away in Team Deathmatch, Elimination and 1v1.

### Screens

- A play's route preview is in the play editor only, not in the playbook wheel.
- Teammates' and opponents' habit words are free in the fixture brief and lineup, and the paid scouting report (400 MK) repeats them.
- On a phone-size window (844x390) the fixture brief overlaps the playbook box and the kill feed (a reviewer's measurement).
- At 900x600 the pause menu's career card needs scrolling. In the buy phase the stacked briefing card and announcement can cover the crosshair at 960x540 and 900x600, and at 1280x720 with HUD Size 130.
- At 900x600 the squad strip cuts names short in 7 to 8 px text; locked skin labels are low in contrast.

### Saves and records

- An imported career code with wrong types in display-only fields (history, season, record, Hall of Fame, last result) is accepted. A reviewer's probe planted no markup or remote address. It affects whoever imports the edited code.
- A career slot deleted in another tab is written again by this tab's next save (from the code).
- The match debrief also records V27/V28 benchmark matches, so a benchmark can replace the last match's replay (from the code). Benchmark timings were not compared with `main`.

### Seen in older code (also on `main`; from reading the code, not reproduced)

- A bot's self-revive ultimate may not apply when your shot is the fatal one: the player's damage path does not call the revive.
- The live scoreboard shows the opposing team's ultimate points.

### Owner's decision

- The title and menu say "VALORANT", the crosshair presets are named after real professional players and the settings mention "VCT". This conflicts with Ascension's rule that branding be original. Left as it was.

### Not verified

- Ascension has been run only in headless Chromium with software rendering and a scripted gamepad. No person has played it. No physical controller, real GPU, phone, touch screen, audio hardware, Firefox or Safari was used.

Other game bugs are not tracked anywhere yet. Add them here or as GitHub issues.
