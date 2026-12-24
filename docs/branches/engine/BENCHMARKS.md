# Engine branch: benchmark history

Method: [benchmarking](../../development/benchmarking.md).

**No frame-rate results exist.** Nothing has been measured on real hardware, for APEXIS or for the reference build. The reference build's [benchmark report](../../reports/V2.8.1-benchmark-calibration-report.md) was measured in software rendering. A frame-rate comparison between the drill and the full game would not be meaningful anyway: the drill is a far smaller scene.

## Workload size (not speed)

These counts do not depend on hardware. Start of a round, 1280×720, shadows on, WebGL 2; WebGPU reported the same for Cover Fire:

| Arena | Draw calls | Triangles (all passes) | GPU buffers | Buffer memory | Texture memory |
|---|---|---|---|---|---|
| Cover Fire | 14 | 18,777 | 23 | 0.48 MB | 19.9 MB (albedo array and 2048² shadow map, estimated) |
| Night Yard | 12 | 53,561 | 22 | 0.48 MB | 19.9 MB |

The one build with both arenas is 505 KiB. A simulation tick of the Night Yard averaged 0.06 ms over two-minute rounds in Node on the build machine (no rendering), which says nothing about other hardware.

## APEXIS workers, in software rendering (milestone 1.7)

These compare two paths on one cloud machine drawing in software. They say nothing about frame rates on real hardware.

Build: source `9d14d8a202361155`. Machine: Intel Xeon 2.10 GHz (4 cores), 15 GB, Linux 6.18; Node 22.24.0; Chrome for Testing 159.0.8154.112, headless, SwiftShader, 480×270. Tool: `node tests/tools/apexis-measure.js 7`, which alternates the two paths.

Checking the replay of a whole Night Yard mission (14,400 ticks), medians and ranges of 7 rounds:

| | In a worker | On the page (`#workers=off`) |
|---|---|---|
| Time to check | 880 ms (842–958) | 706 ms (548–887) |
| Longest stall of the page while checking | 94 ms (87–105) | 748 ms (593–931) |
| Longest stall with nothing else running | 88 ms (82–125) | 104 ms (84–129) |

The worker takes about a quarter longer, and the page keeps drawing: its longest stall is what software drawing causes anyway. Every check found the replay identical. The check stays in a worker.

Building the procedural textures in three workers was also tried (commit `4c49aa2`, 5 rounds): 181 ms (168–195) against 154 ms (148–190) on the page, and the first frame at 554 ms (526–582) against 575 ms (521–619). Nothing was gained on this machine, so they are built on the page.

## Map hit tests in the reference game (milestone 1.9)

JavaScript time per query of the whole shot index (grid walk, piece tests, fallback and hit records) for the same 2,000 rays on each map, alternating the two paths for nine rounds after a warm-up, with nothing drawn meanwhile. Headless Chromium 159 on a 2.1 GHz Xeon virtual machine, 2026-12-24, two runs. Medians in microseconds per ray:

| Map | Three.js (run 1, run 2) | APEXIS (run 1, run 2) |
|---|---|---|
| Ascent | 12.5, 20.1 | 8.6, 13.6 |
| Bind | 10.8, 13.2 | 7.5, 8.1 |
| Skyline | 18.4, 12.4 | 12.1, 9.0 |

The engine path took 27–38% less time in every case. The machine's own speed varied between runs, so compare only within a run. A query takes tens of microseconds at most either way, so the saving is small in a frame; frame time was not measured, and nothing was measured on real hardware.

## Enemy and target hit tests in the reference game (milestone 1.9)

High content tier, wave mode, 16 enemies and targets; 2,000 rays from 3 to 30 units aimed at them, the two paths alternated for fifteen rounds after a warm-up, two runs a map. Same machine and browser as above. Medians in microseconds:

| | Three.js | APEXIS |
|---|---|---|
| One hit-mesh test, Ascent | 1.34, 2.20 | 0.53, 0.88 |
| One hit-mesh test, Bind | 1.14, 1.38 | 0.47, 0.58 |
| A whole shot query (map and actors), Ascent | 16.9, 28.9 | 13.0, 20.4 |
| A whole shot query (map and actors), Bind | 14.4, 18.9 | 10.6, 12.1 |

A hit-mesh test took 58–61% less time and a whole shot query 23–36% less. A query is a few tens of microseconds either way, so this is not a change anyone would feel; frame time was not measured.

## To record on real hardware

1. Open the drill and press `F3` in play to show frame timing.
2. Note machine, GPU, browser, resolution, refresh rate, resolution scale and shadows.
3. Record the median and 99th-percentile frame time over the same 60 seconds, several times.
