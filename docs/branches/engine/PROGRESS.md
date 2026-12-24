# APEXIS: progress and how to resume

## Checkpoint

| | |
|---|---|
| Work branch | `work/engine/apexis`, from `engine` at `0efb8d5`; not merged |
| Last verified commit | `99d546b` |
| Milestones | 1.1–1.8 done with simulated input and software GPUs; 1.9 started (hit tests against the map, enemies and targets moved, on by default); [roadmap](ROADMAP.md) |
| Runnable files | `tests/out/apexis/arena.html` (Cover Fire and Night Yard) and `tests/out/apexis/studio.html` (APEXIS Studio), both generated and not in Git |
| Still on the legacy runtime | the reference game `game/valorant-fps.html` (Three.js r128, except its hit tests). APEXIS's own arenas, Studio and exported games use none of it |

## Build and play

From the repository root:

```bash
node apexis/build.js
```

```bash
node apexis/build.js --game studio
```

Then double-click the file under `tests/out/apexis/`. Neither needs a network or a server. A game exported from the Studio, or built with `node apexis/build.js --project <file.json>`, is a file of its own.

After changing an APEXIS module that the reference game embeds:

```bash
node apexis/embed.js
```

## Test

```bash
cd tests && node --test --test-concurrency=1 apexis-*.test.js
```

A long session on the drill (20 minutes by default):

```bash
node tests/tools/apexis-soak.js
```

The reference game's suites take the game from three variables, for example:

```bash
cd tests && GAME_FILE=game/valorant-fps.html GAME_FILE_V28=game/valorant-fps.html GAME_FILE_V281=game/valorant-fps.html node --test smoke.test.js
```

Both need the packages in `tests/` (`npm ci`) and a Chromium that Playwright can start. `APEXIS_CHROMIUM` picks one for the APEXIS tests. Run one file at a time: in parallel, the browser tests compete for the processor and can time out.

## Evidence

- All 183 APEXIS tests pass at `99d546b`, run one file at a time: build rules, logic, both arenas and the Studio opened from disk with every non-file request blocked, faults found in reviews, both renderers, senses and drums, restarts without leaks, profiling, calibration and the worker, project files and export, and the migrated hit tests against Three.js.
- The settings-survive-a-restart test has timed out under load waiting for Chromium to write its profile; it passes alone.
- Keyboard and mouse and a simulated DualSense each played movement, aiming, firing, a blocked shot, damage both ways, reload, pause, completion and restart. In those runs a test hook places the player and aims; the shots and buttons go through the real input path.
- Renderers reported: WebGL 2 and WebGPU, both on SwiftShader (software).
- A 20-minute session of seeded random play (53 rounds, restarts and arena switches) kept every live resource count the same, held the JavaScript heap between 5 and 9 MB without climbing, and raised no errors.
- The reference game's 39 suites that touch shooting, sight, bots and abilities, with all engine hit tests on: 175 tests pass and 37 fail, and the same 37 fail on the untouched game ([known issues](KNOWN-ISSUES.md)). Twenty more suites that touch actors and modes fail only tests that also fail on the untouched game. Both sets ran at `de9de5b`, before the last small fix at the end of a ray's reach.
- `tests/tools/same.js`, all parts, between the untouched game and `99d546b`: no difference in settings, still views, wave on every map, the other game modes or any agent's abilities. A copy with the enemy and target hit tests broken on purpose differs in all five combat scenarios.
- Map hit-test queries take 27–38% less time than with Three.js in software-VM JavaScript ([benchmarks](BENCHMARKS.md)).

## Not verified

Physical controller, real GPU, frame rates, latency, Firefox, Safari. See [known issues](KNOWN-ISSUES.md).

## Next

1. Play on real hardware with a physical controller: tune the two arenas, compare WebGL 2 with WebGPU, and record frame times ([benchmarks](BENCHMARKS.md)).
2. 1.9, next: drawing. Record fixed-camera pictures of the reference for each map and graphics profile, and list what each pass takes from Three.js (shader patches, texture arrays, shadow passes, post-processing, the weapon camera), so a first piece of drawing can move to APEXIS and be compared. With the hit tests done, matrices and hit geometry still come from Three.js's scene graph.
3. Then 2.0 and later, in the order of the [roadmap](ROADMAP.md).
