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

2026-12-27. **Software rendering** (SwiftShader, no GPU) in headless Chromium on a shared 4-CPU Intel Xeon 2.10 GHz container, 640x360 window, low quality profile. These compare two builds on one machine. They are not a frame rate on real hardware; no real GPU, display, controller, phone, touch screen or audio device was measured (no pad, real or simulated, is part of these runs).

Baseline: `main` at `93358d0`, `game/valorant-fps.html` (sha256 `68f1383c0e227222…`). Candidate: the V3.0 development build at `68679d6` (`77968a303c1256dc…`). Three runs of each, alternating A B, B A, A B; the figures are the median with the lowest and highest run. Load average at the start of the runs was 0.15 to 1.17. The same seeds drive both builds, but the builds play them differently, so a Match is not the same Match. The game changed again after `68679d6` (what bots say on the radio, how `[L]` smoke and recon orders are carried out, and a blinded bot waiting at a wall); those changes were not benchmarked.

```sh
git show 93358d0:game/valorant-fps.html > game/_perf_baseline.html      # never committed; bc678eb has the same file
node tests/tools/ascension-perf.js --a game/_perf_baseline.html --b game/valorant-fps.html --out perf.json
node tests/tools/ascension-perf.js --report --out perf.json             # the tables again, no run
cd tests && node --test --test-concurrency=1 ascension-lifecycle.test.js
```

`*` marks a difference where every candidate run was worse than every baseline run, by more than 5% at the median. A dash: the mode is new.

### The game's JavaScript per frame, rasterisation taken out (ms, 12 s per scenario)

| Scenario | p50: baseline | p50: candidate | p95: baseline | p95: candidate | p99: baseline | p99: candidate |
|---|---|---|---|---|---|---|
| Menu | 1.80 (1.80-1.80) | 1.90 (1.70-2.00) | 2.60 (2.50-2.70) | 2.80 (2.30-2.90) | 2.90 (2.80-3.00) | 3.20 (2.70-3.30) |
| Wave | 1.90 (1.90-1.90) | 2.10 (1.80-2.20) | 2.70 (2.70-2.70) | 2.80 (2.50-3.00) | 3.30 (3.10-3.80) | 3.30 (3.20-3.90) |
| Deathmatch | 1.80 (1.80-2.00) | 2.00 (1.80-2.00) | 2.60 (2.60-2.90) | 2.90 (2.60-2.90) | 3.40 (3.20-3.60) | 3.40 (3.30-3.50) |
| Match | 2.50 (2.20-2.50) | 2.60 (2.30-2.60) | 3.40 (3.20-3.50) | 3.70 (3.30-3.70) | 4.40 (3.90-4.50) | 4.60 (4.30-4.70) |
| Spectated match | 2.40 (2.20-2.60) | 2.80 (2.30-2.80) | 3.20 (2.90-3.70) | 3.90 (3.10-3.90) | 3.90 (3.60-4.50) | 4.80 (3.70-4.90) |
| Broadcast | - | 2.70 (2.40-2.70) | - | 3.70 (3.40-3.90) | - | 4.60 (4.10-4.70) |
| Custom scenario | - | 2.30 (2.00-2.40) | - | 3.20 (2.80-3.30) | - | 3.80 (3.30-3.90) |
| Debrief replay | - | 2.80 (2.50-2.90) | - | 3.70 (3.10-3.80) | - | 4.10 (3.50-4.40) |

The game loop held 60 frames a second in all of them on both builds. The candidate's medians are 0 to 0.4 ms higher and
its p95 0.1 to 0.7 ms higher, the most in a spectated match, where p99 is 0.9 ms higher. In no row was every candidate
run worse than every baseline run by more than 5%. An earlier run on `4f3e7f0` gave the same picture at a slightly
smaller size (0.1 to 0.5 ms; menu the same as `main`). The heap grew more over those seconds of Wave (0.33 against
0.20 MB `*`); it is collected (lifecycle table below).

### With the software renderer (20 s; rasterisation is nearly all of a frame here)

| Measure | Baseline | Candidate |
|---|---|---|
| Wave: frames a second | 11.3 (8.60-13.4) | 10.7 (9.05-12.5) |
| Wave: 1% low FPS | 8.46 (6.06-9.47) | 7.64 (6.11-8.57) |
| Wave: frame time p50 / p95 / p99 (ms) | 87.1 / 108 / 116 | 93.5 / 105 / 129 |
| Match: frames a second | 11.2 (10.7-11.3) | 10.8 (10.7-11.7) |
| Match: 1% low FPS | 7.42 (7.31-7.86) | 8.19 (6.56-9.20) |
| Match: frame time p50 / p95 / p99 (ms) | 88.2 / 106 / 119 | 89.3 / 112 / 118 |

The ranges of the two builds overlap in every row.

### Squad AI and the simulation step

| Measure (ms) | Baseline | Candidate |
|---|---|---|
| Match scenario above: step mean / AI step mean | 0.55 / 0.43 | 0.59 / 0.45 |
| Spectated scenario above: step mean / AI step mean | 0.45 / 0.34 | 0.56 / 0.43 |
| Ten bots, stepped flat out: step mean / p99 | 0.08 / 0.50 | 0.10 / 0.60 * (mean) |
| Ten bots, stepped flat out: AI per decision | 0.12 (0.12-0.13) | 0.15 (0.14-0.17) * |
| Ten bots, stepped flat out: AI decisions a game second | 33.6 (31.5-34.0) | 36.6 (36.3-36.9) * |
| You and nine bots, flat out: step mean / p99 | 0.09 / 0.50 | 0.06 / 0.40 |
| You and nine bots, flat out: AI per decision | 0.14 (0.13-0.17) | 0.12 (0.10-0.15) |

The flat-out runs are 90 game seconds after 60 s of warm-up; the page's clock reads in 0.1 ms steps. With ten bots the
candidate makes 9% more AI decisions a game second and each cost 0.03 ms more (the run on `4f3e7f0` had 26% more at
0.14 against 0.13 ms); why was not traced. The "you and nine bots" rows are not like for like: you stand still and
cannot be hurt, and the two builds' rounds then go differently (31 against 28 decisions a game second).

### Saving, replay storage and a long career

| Measure | Baseline | Candidate |
|---|---|---|
| Competitive (V2.6) save, ms / of which holds the page | 410 / 43.7 (41.1-49.6) | 431 / 45.0 (43.5-46.7) |
| Competitive save, bytes | 1,931,884 | 1,931,884 |
| Kill-cam buffers, bytes | 334,200 | 334,200 |
| Career save, ms / slot bytes (new career) | - | 4.5 / 93,371 |
| Debrief recording of 8 rounds, bytes (budget 8 MB) | - | 152,018 (146,838-154,248) |
| localStorage characters: no career / one career | 3,398 / - | 4,206 / 191,009 |
| Achievement check after a kill, ms mean / p99 | - | 0.01 / 0.10 |

A coached career run for 20 seasons (249 actions; candidate, once): an action took 14.4 ms at the median and 21.4 ms at
worst; the slot grew from 92 KB to 145 KB, its save from 4.3 to 8.0 ms. Every list in it has a fixed cap.

### Memory and lifecycle

The counts below are from the build of 2026-12-24 (`95f52a0`); the same test passed in CI on later heads.

`tests/ascension-lifecycle.test.js` enters and leaves, five times over, the menu views, Wave, Deathmatch, Match, debrief replay, custom scenario, career fixture, two training drills, a spectated broadcast, Retake, Range, Aim, Spike Rush, Ranked, Team Deathmatch, Gun Game, Elimination, 1v1 Duel, Team Retakes, the custom-game editor and the playbook editor, and counts after a forced collection. No leak was found. Rounds are cut short and nobody can hurt you: the leaving is measured, not the play.

| After | Heap MB | DOM nodes | DOM listeners | Timers | Observers | Looping sounds | Geometries | Textures | Programs |
|---|---|---|---|---|---|---|---|---|---|
| 2 cycles | 72.0 | 8662 | 515 | 1 | 5 | 0 | 1064 | 21 | 40 |
| 5 cycles | 73.2 | 8639 | 515 | 1 | 5 | 0 | 1075 | 21 | 40 |

V3.0 subscriptions and window, document and body listeners were identical. Over nine cycles of the same transitions in one page the geometry count after each was 1048, 1054, 1055, 1057, 1071, 1072, 1074, 1075, 1074 and textures stayed at 21, so it levels off. Earlier, with a shorter list: in a longer look at Match alone, 0.8 of the 1.1 MB the heap gained over eight more matches was compiled code; Match and broadcast added geometries for the first few visits to a map, then levelled off (broadcast over random maps: 1051 to 1067 geometries and 24 to 29 textures).

### The V3.0 per-frame listeners (candidate, ms per frame)

| Scenario | All V3.0 listeners | Whole frame's JavaScript | Largest |
|---|---|---|---|
| Wave | 0.037 | 2.16 | UI frame 0.007 |
| Match | 0.066 | 2.56 | DEBRIEF simulation step 0.017 |
| Broadcast | 0.087 | 2.88 | DEBRIEF simulation step 0.013 |
| Debrief replay (no live combat) | 1.08 | 2.92 | DEBRIEF frame 0.84 |

### Style recalculation: a frame cost found and mostly removed (2026-12-27)

A first run of this comparison on a build of 2026-12-26 (`79dada2`) had the candidate's JavaScript per frame well above `main`'s: in the menu p50 1.80 against 1.10 ms and p99 3.40 against 1.70 ms, and higher in Wave, Deathmatch and Match too. Most of it was ten CSS rules added after `95f52a0` that asked `body:has(...)`: with them the browser restyled the HUD on every change of its text or inline style. They were replaced with classes on `<body>` (`12da541`). Six rounds in turn of `main`, the build before and the build after, in the menu, Deathmatch and Match:

| Median, main / before / after | Menu | Deathmatch | Match |
|---|---|---|---|
| Style recalculation, ms a frame | 0.09 / 0.59 / 0.08 | 0.03 / 0.39 / 0.03 | 0.06 / 0.71 / 0.08 |
| JavaScript per frame p95, ms | 1.25 / 1.70 / 1.10 | 1.30 / 1.80 / 1.15 | 1.60 / 2.20 / 1.85 |

A second, separate set of rounds agreed (p95 lower after the change in 6 of 6 rounds in all three). It also found the fixed build still using about 0.25 ms more main-thread time a frame than `main`; that rest was not traced. No frame-rate gain is claimed: the software renderer's ranges overlap.

For a change to CSS or the page's elements, the JavaScript-per-frame figure is not enough, because much of the style work happens between frames: record `RecalcStyleDuration` and `TaskDuration` too (CDP `Performance.getMetrics`). Identical builds differed by up to 0.6 ms in a single round, so three runs do not resolve a difference under about 0.5 ms.

### Looked into on the earlier build (`95f52a0`, 2026-12-24)

These were measured on the build of 2026-12-24 and not repeated, except where a line says so.

- **The competitive (V2.6) save held the page longer than on `main`** (37.2 against 44.9 ms then; 41.6 against 44.4 ms on `4f3e7f0`, then higher in every candidate run; 43.7 against 45.0 ms in the table above, where the ranges overlap). Part of it was a `JSON.parse` of the whole record in the same turn as the serialisation, there so that the stored record is the one that was checksummed. It now runs once the database is open, from the same string. Measured later, on the head (`--parts storage --repeats 5`; the part that holds the page, median ms and range): 51.3 (48.5-79.4) without the change against 46.7 (40.7-51.5) with it, and in a second pair of builds 46.1 (44.6-53.4) on `main` against 44.7 (42.2-48.7) with it. The main thread still does the parse, in a later turn: the longest block is shorter, the work is not less.
- **Spectated AI looked about 30% dearer in the first single run.** Over seven seeds in one page it is warm-up: the candidate's first game minutes step about 1.5 times slower while the code compiles, then the same (0.074 against 0.073 ms a step). The tool now plays 60 game seconds before it times.
- **Replay viewer, 0.63 ms a frame:** more than half is reading the view's rectangle every frame. Caching it halved the listener's time but not the page's busy time per frame (3.22 against 3.23 ms; the layout moves to the drawing step), so it was not changed.
- **Allocation in Wave** (CDP heap sampling): 39,200 to 40,500 bytes a frame on the candidate, 38,500 on `main`, nearly all in older code. `V30.emit` accounts for about 650 bytes with what is inlined into it; not copying its listener list saved about 150 bytes and did not move the total, so it was not changed.
- **Wave p99 (marked `*` in the 2026-12-24 table) did not repeat.** Six more runs of 30 s each: 3.10 (2.60-3.30) on `main`, 2.95 (2.80-3.40) on the candidate (`--scenarios wave --parts js --repeats 6 --seconds 30`). The heap's rise over those 30 s was higher in every candidate run (1.13-1.20 against 0.93-1.06 MB), probably the extra allocation above; it is collected (lifecycle table).
- **Rounds with a player who only stands there.** The first count (the clock ran out with no plant in 11 of 24 rounds on `main`, 15 on the candidate, 8 with `v30AiMind` off) was too few rounds. `tests/tools/plant-rate.js` on Ascent and Haven, seeds 101-120, the same ten players in every arm, 480 rounds per arm with your side attacking and you unhurt: 47% on `main` (95% 41-53), 43% on the candidate (38-48), 40% with `v30AiMind` off (34-45). Nearly all of those are rounds in which every attacking bot was already dead: only the clock can end a round whose last attacker never moves. It is why the AI figures for "you and nine bots" differ. Rounds that timed out with an attacking bot still alive were at most 4% in any arm and map. Two causes in the older squad code were fixed afterwards: a dropped spike passed to and fro between two bots, and the carrier wedged against a box corner by a teammate (on the same seeds, ten bots or you unhurt: 2 such rounds of 1592, against 8 of 1602 before; plant rate within its interval). Not a stall, and not changed: with `v30AiMind` on, attackers won less often than with it off (your side attacking, you unhurt, seeds 101-140, 960 rounds per arm: 23% against 30%, difference 2 to 12 points). The other set-ups lean the same way, several within noise. The cause was not traced.
