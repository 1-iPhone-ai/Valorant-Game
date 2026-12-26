# Main branch: benchmark history

Method: [benchmarking](../../development/benchmarking.md).

| Version | Where the measurements are |
|---|---|
| V2.4 to V2.5 | [comparison](../../reports/V2.4-V2.4.1-V2.5-comparison.md) and the three build reports |
| V2.8 | [AGPE report](../../reports/V2.8-AGPE-report.md) |
| V2.8.1 | [benchmark and calibration report](../../reports/V2.8.1-benchmark-calibration-report.md) |
| V3.0 Ascension (in development, not released) | [below](#ascension-engineering-baseline-comparison-and-lifecycle), software rendering only |

Add new results below (date, commit, hardware, browser, settings, average FPS, 1% low, frame-time percentiles).

No frame-rate run on real hardware has been recorded since the reorganization; the only frame figures since then are the software-rendering comparison under Ascension engineering below. The V2.8.1 report was measured in software rendering too, so there is no real-hardware baseline yet.

## Gunplay drills

2026-12-24, development build on `work/main/ascension-gunplay` (before: `3081696`). `tests/ascension-gunplay.test.js` drives the game loop on a virtual clock at exactly 30, 60 and 144 frames a second, with drawing switched off (`tests/gunplay-drill.js`), headless Chromium. These are the game's own timings. They say nothing about frame rate, display or device latency, and nothing was measured on real hardware or a physical controller.

Three values in a row are 30 / 60 / 144 Hz; one value means all three.

| Drill | Before | After |
|---|---|---|
| Mouse click or key to action | 0 ms (as the event arrives) | the same |
| Controller trigger to shot | 32 / 15 / 3 ms (the next frame) | the same |
| Automatic fire, ms a shot (mouse and pad): Vandal (set 102), Phantom (90), Spectre (75) | 103.2, 90.0-90.7, 75.4 | the same |
| View back after a burst: Vandal (4.45°), Phantom (3.95°), Sheriff (1.55°) | 388-398, 364-371, 425-434 ms | the same |
| Movement error: walk and strafe, sprint, crouch walk, airborne | 5.16°, 7.86°, 1.84°, 9.17° | the same |
| Accurate again after letting go: walk, sprint, crouch walk | 125-133, 174-200, 55-69 ms | the same |
| Aim down sights, in and out (Vandal, Operator, mouse and pad) | 385-400 ms | the same |
| Reload, Vandal (set 2200 ms) | 2231 / 2214 / 2207 ms | the same |
| Knife inspect, switch, reload pistol: reload still running at 0.56 s | no; a shot fired mid-reload | yes; no shot |
| Operator's first shot after a pistol shot | 1231 / 1214 / 1200 ms | the same |
| Knife, light and heavy, ms a swing | 400 / 383 / 382 and 733 / 733 / 722 | the same |
| Knife swings while down, in the buy phase (heavy) | 2, 1 | 0, 0 |
| Walk, m between footsteps | 3.40 / 2.55 / 2.55 | 2.55 |
| Crouch walk, m between footsteps | 1.87 / 1.40 / 1.40 | 1.40 |
| Sprint, gun out and knife out, m between footsteps | 2.95; silent / 3.68 / 3.68 | 2.95; 3.68 |
| A bot running, m between the footsteps you hear | 2.07 / 1.77 / 1.77 | 1.77 |
| Second hit 0.18 s after the first: flash still lit | no | yes |
| Slide tilt at Camera Motion 100, 50, 0, Reduced Motion | 0.060 rad at all four | 0.060, 0.030, 0, 0.012 |

No damage, fire rate, recoil pattern, spread, ADS or reload figure was changed.

Seen and left as it is (changing any of these changes the feel, which is the owner's call):

- A semi-automatic click a moment before the gun is ready is dropped; there is no input buffer.
- All guns and the knife share one "last shot" time, so a slower gun drawn right after a shot waits out its own rate from that shot. The knife's wait is set by the swing you ask for next (light 380 ms, heavy 720 ms), not by the last one.
- With the mouse, holding the right button through a reload does not aim again until it is pressed again (a controller does).
- The touch screen's automatic fire uses its own interval timer; it was not measured.

## Ascension engineering: baseline comparison and lifecycle

2026-12-24. **Software rendering** (SwiftShader, no GPU) in headless Chromium on a shared 4-CPU container with other browser jobs running (load average 2.1 to 3.1 at the start of the runs). These compare two builds on one machine. They are not a frame rate on real hardware; no real GPU, display, controller, phone, touch screen or audio device was measured (no pad, real or simulated, is part of these runs).

Baseline: `main` at `93358d0`, `game/valorant-fps.html` (sha256 `68f1383c0e227222…`). Candidate: the V3.0 development build at `95f52a0` (`57859f90f7bd1af7…`). Three runs of each, alternating A B, B A, A B; the figures are the median with the lowest and highest run. The same seeds drive both builds, but the builds play them differently, so a Match is not the same Match.

```sh
git show 93358d0:game/valorant-fps.html > game/_perf_baseline.html      # never committed
node tests/tools/ascension-perf.js --a game/_perf_baseline.html --b game/valorant-fps.html --out perf.json
node tests/tools/ascension-perf.js --report --out perf.json             # the tables again, no run
cd tests && node --test --test-concurrency=1 ascension-lifecycle.test.js
```

The comparison tool ran in headless Chromium 159 on a 4-CPU Intel Xeon 2.10 GHz container, in a 640x360 window on the low quality profile. The figures describe the candidate at `95f52a0`; the game file has changed since and they have not been run again.

`*` marks a difference where every candidate run was worse than every baseline run, by more than 5% at the median.

### The game's JavaScript per frame, rasterisation taken out (ms, 12 s per scenario)

| Scenario | p50: baseline | p50: candidate | p95: baseline | p95: candidate | p99: baseline | p99: candidate |
|---|---|---|---|---|---|---|
| Menu | 1.60 (1.50-1.70) | 1.50 (1.40-1.70) | 2.30 | 2.10 | 2.70 (2.50-2.80) | 2.60 (2.60-2.70) |
| Wave | 1.50 (1.50-1.70) | 1.60 (1.50-1.80) | 2.20 | 2.40 | 2.90 (2.70-3.70) | 4.00 (3.90-5.40) * |
| Deathmatch | 1.50 (1.40-1.70) | 1.60 (1.40-1.60) | 2.20 | 2.20 | 2.70 (2.60-3.00) | 3.00 (2.80-4.00) |
| Match | 1.90 (1.90-2.20) | 2.00 (1.80-2.30) | 3.20 | 3.10 | 5.00 (3.90-5.40) | 4.70 (4.30-5.10) |
| Spectated match | 2.00 (1.90-2.10) | 2.20 (1.90-2.60) | 2.80 | 3.30 | 4.50 (3.80-5.00) | 4.20 (3.40-5.20) |
| Broadcast | - | 2.10 (1.70-2.60) | - | 3.20 | - | 4.40 (3.70-5.30) |
| Custom scenario | - | 2.00 (1.60-2.10) | - | 3.60 | - | 5.40 (3.60-5.50) |
| Debrief replay | - | 2.30 (2.00-2.30) | - | 3.00 | - | 3.50 (3.50-3.60) |

The game loop held 60 frames a second in all of them on both builds.

### With the software renderer (20 s; rasterisation is nearly all of a frame here)

| Measure | Baseline | Candidate |
|---|---|---|
| Wave: frames a second | 9.65 (9.45-14.2) | 10.3 (9.30-14.2) |
| Wave: 1% low FPS | 8.30 (7.37-9.91) | 7.52 (6.90-11.4) |
| Wave: frame time p50 / p95 / p99 (ms) | 103 / 110 / 117 | 96.1 / 104 / 127 |
| Match: frames a second | 11.8 (11.5-12.0) | 11.8 (11.8-12.0) |
| Match: 1% low FPS | 9.49 (7.41-10.0) | 10.4 (9.98-11.1) |
| Match: frame time p50 / p95 / p99 (ms) | 84.1 / 89.7 / 97.6 | 84.3 / 90.4 / 94.4 |

### Squad AI and simulation step (Match stepped flat out, 90 game seconds after 60 s of warm-up)

| Measure (ms) | Baseline | Candidate |
|---|---|---|
| Ten bots: step mean / p99 | 0.08 / 0.50 | 0.09 / 0.50 |
| Ten bots: AI per decision | 0.13 (0.12-0.15) | 0.13 (0.12-0.15) |
| You and nine bots: step mean / p99 | 0.08 / 0.50 | 0.05 / 0.40 |
| You and nine bots: AI per decision | 0.15 (0.13-0.17) | 0.12 (0.10-0.13) |

The page's clock reads in 0.1 ms steps. The second pair of rows is not like for like: you stand still and cannot be hurt, and the two builds' rounds then go differently (21 against 31 AI decisions a game second), so only the cost per decision compares.

### Saving, replay storage and a long career

| Measure | Baseline | Candidate |
|---|---|---|
| Competitive (V2.6) save, ms / of which holds the page | 408 / 37.2 (36.9-45.3) | 409 / 44.9 (44.1-51.2) |
| Competitive save, bytes | 1,931,884 | 1,931,884 |
| Kill-cam buffers, bytes | 334,200 | 334,200 |
| Career save, ms / slot bytes (new career) | - | 3.7 / 93,235 |
| Debrief recording of 8 rounds, bytes (budget 8 MB) | - | 134,550 (130,940-137,636) |
| localStorage characters: no career / one career | 3,398 / - | 4,184 / 190,723 |
| Achievement check after a kill, ms mean / p99 | - | 0.01 / 0.10 |

A coached career run for 20 seasons (246 actions; candidate, once): an action took 11.7 ms at the median and 21.8 ms at worst; the slot grew from 92 KB to 145 KB, its save from 4 to 7 ms. Every list in it has a fixed cap.

### Memory and lifecycle

`tests/ascension-lifecycle.test.js` enters and leaves, five times over, the menu views, Wave, Deathmatch, Match, debrief replay, custom scenario, career fixture, two training drills, a spectated broadcast, Retake, Range, Aim, Spike Rush, Ranked, Team Deathmatch, Gun Game, Elimination, 1v1 Duel, Team Retakes, the custom-game editor and the playbook editor, and counts after a forced collection. No leak was found. Rounds are cut short and nobody can hurt you: the leaving is measured, not the play.

| After | Heap MB | DOM nodes | DOM listeners | Timers | Observers | Looping sounds | Geometries | Textures | Programs |
|---|---|---|---|---|---|---|---|---|---|
| 2 cycles | 72.0 | 8662 | 515 | 1 | 5 | 0 | 1064 | 21 | 40 |
| 5 cycles | 73.2 | 8639 | 515 | 1 | 5 | 0 | 1075 | 21 | 40 |

V3.0 subscriptions and window, document and body listeners were identical. Over nine cycles of the same transitions in one page the geometry count after each was 1048, 1054, 1055, 1057, 1071, 1072, 1074, 1075, 1074 and textures stayed at 21, so it levels off. Earlier, with a shorter list: in a longer look at Match alone, 0.8 of the 1.1 MB the heap gained over eight more matches was compiled code; Match and broadcast added geometries for the first few visits to a map, then levelled off (broadcast over random maps: 1051 to 1067 geometries and 24 to 29 textures).

### The V3.0 per-frame listeners (candidate, ms per frame)

| Scenario | All V3.0 listeners | Whole frame's JavaScript | Largest |
|---|---|---|---|
| Wave | 0.018 | 1.74 | CONTROLLER frame 0.003 |
| Match | 0.040 | 2.41 | AIMIND plan goal 0.008 |
| Broadcast | 0.057 | 2.55 | BROADCAST frame 0.009 |
| Debrief replay (no live combat) | 0.81 | 2.32 | DEBRIEF frame 0.63 |

### Looked into

- **The competitive (V2.6) save held the page longer than on `main`** (37.2 against 44.9 ms in the table above). Part of it was a `JSON.parse` of the whole record in the same turn as the serialisation, there so that the stored record is the one that was checksummed. It now runs once the database is open, from the same string. Measured later, on the head (`--parts storage --repeats 5`; the part that holds the page, median ms and range): 51.3 (48.5-79.4) without the change against 46.7 (40.7-51.5) with it, and in a second pair of builds 46.1 (44.6-53.4) on `main` against 44.7 (42.2-48.7) with it. The main thread still does the parse, in a later turn: the longest block is shorter, the work is not less.
- **Spectated AI looked about 30% dearer in the first single run.** Over seven seeds in one page it is warm-up: the candidate's first game minutes step about 1.5 times slower while the code compiles, then the same (0.074 against 0.073 ms a step). The tool now plays 60 game seconds before it times.
- **Replay viewer, 0.63 ms a frame:** more than half is reading the view's rectangle every frame. Caching it halved the listener's time but not the page's busy time per frame (3.22 against 3.23 ms; the layout moves to the drawing step), so it was not changed.
- **Allocation in Wave** (CDP heap sampling): 39,200 to 40,500 bytes a frame on the candidate, 38,500 on `main`, nearly all in older code. `V30.emit` accounts for about 650 bytes with what is inlined into it; not copying its listener list saved about 150 bytes and did not move the total, so it was not changed.
- **Wave p99 (the `*` above) did not repeat.** Six more runs of 30 s each: 3.10 (2.60-3.30) on `main`, 2.95 (2.80-3.40) on the candidate (`--scenarios wave --parts js --repeats 6 --seconds 30`). The heap's rise over those 30 s was higher in every candidate run (1.13-1.20 against 0.93-1.06 MB), probably the extra allocation above; it is collected (lifecycle table).
- **Rounds with a player who only stands there.** The first count (the clock ran out with no plant in 11 of 24 rounds on `main`, 15 on the candidate, 8 with `v30AiMind` off) was too few rounds. `tests/tools/plant-rate.js` on Ascent and Haven, seeds 101-120, the same ten players in every arm, 480 rounds per arm with your side attacking and you unhurt: 47% on `main` (95% 41-53), 43% on the candidate (38-48), 40% with `v30AiMind` off (34-45). Nearly all of those are rounds in which every attacking bot was already dead: only the clock can end a round whose last attacker never moves. It is why the AI figures for "you and nine bots" differ. Rounds that timed out with an attacking bot still alive were at most 4% in any arm and map. Two causes in the older squad code were fixed afterwards: a dropped spike passed to and fro between two bots, and the carrier wedged against a box corner by a teammate (on the same seeds, ten bots or you unhurt: 2 such rounds of 1592, against 8 of 1602 before; plant rate within its interval). Not a stall, and not changed: with `v30AiMind` on, attackers won less often than with it off (your side attacking, you unhurt, seeds 101-140, 960 rounds per arm: 23% against 30%, difference 2 to 12 points). The other set-ups lean the same way, several within noise. The cause was not traced.
