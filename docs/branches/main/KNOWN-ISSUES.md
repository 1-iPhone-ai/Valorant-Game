# Main branch: known issues

## Testing

- **CI was already failing before the reorganization.** At `6fd1cd7`, on the default builds: `viewmodel` (draw, recoil, reload choreography) in one shard, and three `v281-agpe` tests (GPU tests, quick full benchmark, cancel and context loss) in another. The three `v281-agpe` tests failed both on PR #46 and after its merge.
- **After the reorganization** (2026-12-21, three runs of the same tests): quick full benchmark and cancel/context loss failed in all three, GPU tests in two, `viewmodel` in one.
- Other tests have failed in single runs only: `photo mode`, a High Fidelity Duelists budget test, a first-person `gate` test and the PlayStation pad test ("holding L2 aims"; not reproduced in four local runs on 2026-12-23). Treat as suspected flaky until shown otherwise.
- The viewmodel and `v281-agpe` failures above are fixed (test timing and Chromium 158 assumptions, plus two benchmark faults). The GPU test still depends on frame speed.
- **The two benchmark faults are fixed in the active build only.** The archived V2.8.1 never changes, so on the default builds (pull requests and pushes) the `v281-agpe` GPU tests and cancel/context loss can still fail on Chromium 158 (both reproduced on CI's build, 2026-12-24: a GPU step left without a time after a long stall, and a lost context reported as "GPU workload failed: Cannot read properties of null (reading 'trim')"). A run with `game_file` = `game/valorant-fps.html` tests the active build there too; before 2026-12-24 that file read only `GAME_FILE_V281`, so CI run 51537405935 ran it against the archive.
- **Full suite on the current build** (CI run 51410881607, `main` at `93358d0`, 65 failures). Fixed since: `ranked`, `cinematic`, `cast`, `menu`, the Match economy test, `viewmodel`, `v281-agpe`, the AudioContext checks in `audio-identity`, the rendering, animation and structure failures (`anim`, `bot-anim`, `body`, `bot-motion`, `bot-identity`, `v23-static`, `agent-roster`, `identity-budget`, `world`, `audio-pad`, `ultra`, `weapon-anims`, `arena-polish`, `hud-settings`), and `match`, the map bot tests (`ascent`, `bind-haven`, `split-skyline`, `icebox-lotus`), `v25-ai`, `bot-mechanics`, `replay` and `replay-identity`. The last group was written for V2.4 (first to 7, `updateEnemies` driving every bot, your death ending the round); the squads now have their own walk, plant, defuse and map-device tests, which also found squad bots sticking under practice targets and on doorway edges, and a displaced planter or defuser never finishing (both fixed). These were checked locally with software rendering; see the latest CI run on the Ascension branch for the combined result.
- On CI run 51537405935 a mouse click on the career's name field (`ascension-hq`) passed Playwright's 30 s default. Not reproduced on Chromium 158 or 159; the test now allows 180 s, as for loading.
- On CI run 51619647217 the three `ascension-cosmetics` failures were wall-clock limits: two mouse clicks on the collection's titles tab passed Playwright's 30 s, and six frames of the 1920x1080 load passed 120 s. Not reproduced on Chromium 159 (all five tests pass unchanged, 2026-12-24), and no cost was traced to the cosmetics code: a menu frame takes the same as on `main` (about 400 ms at 1280x720 and 800 ms at 1920x1080 in software), with the collection open 360-400 ms at 1280x720. Clicks now get 180 s, and the controller test loads at 1280x720 and draws the 3D scene at half size at 1920x1080.
- **Most of the suite tests V2.4, not the current build** (the harness default). Set `GAME_FILE=game/valorant-fps.html`.
- V2.5.1, V2.6, V2.6.1, V2.7.1 and V2.7.2 have no tests and no reports.

## Runtime

- Three.js r128 is loaded from `cdnjs.cloudflare.com`; the game does not start offline unless the browser has it cached.

- The competitive record is written a moment after a match, off the combat frames; a write still waiting is flushed on `pagehide`. A crashed or killed tab can still lose it.
- Squad AI bots do not plan routes through Bind's teleporters or Lotus's standing wall: they take a pad they walk onto, and shoot the wall only while next to it. The "Bots Use Map Mechanics" setting governs the other bots only.
- The floating practice targets stay in Matches. Squad bots walk under them; with Squad AI off (and in Wave mode) a bot can still catch on one that hangs low (the walk grid does not include them), as since V2.1.
- Enhanced Animations: someone who chose Off before 2026-12-23 gets the quality tier's default (on) until choosing Off again.
- Since V2.7 the unified animation drives the bots, so V2.3's ready dip, aim spring, mass-scaled stagger and idle styles do not show on Wave, Deathmatch and Range bots unless Settings > "Unified enemies" is off. Windups, casts, reloads, plant and defuse, door pushes and death poses show either way.
- Below 10 frames a second a spike plant or defuse takes longer than its stated time (progress advances by at most 0.1 s a frame), while the round and spike clocks keep wall time, so a spike can go off on a defuse that would have made it. In `main` as well. With frames delayed by 1.2 s, every Team Retakes round ended "SPIKE DETONATED" (2026-12-24).

Other game bugs are not tracked anywhere yet. Add them here or as GitHub issues.
