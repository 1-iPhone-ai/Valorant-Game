# Engine branch: benchmark history

Method: [benchmarking](../../development/benchmarking.md).

**No performance results exist.** Nothing has been measured on real hardware, for APEXIS or for the reference build. The reference build's [benchmark report](../../reports/V2.8.1-benchmark-calibration-report.md) was measured in software rendering. A frame-rate comparison between the drill and the full game would not be meaningful anyway: the drill is a far smaller scene.

## Workload size (not speed)

These counts do not depend on hardware. Start of a round, 1280×720, shadows on, WebGL 2; WebGPU reported the same for Cover Fire:

| Arena | Draw calls | Triangles (all passes) | GPU buffers | Buffer memory | Texture memory |
|---|---|---|---|---|---|
| Cover Fire | 14 | 18,777 | 23 | 0.48 MB | 19.9 MB (albedo array and 2048² shadow map, estimated) |
| Night Yard | 12 | 53,561 | 22 | 0.48 MB | 19.9 MB |

The one build with both arenas is 451 KiB. A simulation tick of the Night Yard averaged under 0.2 ms in Node on the build machine (no rendering), which says nothing about other hardware.

## To record on real hardware

1. Open the drill and press `F3` in play to show frame timing.
2. Note machine, GPU, browser, resolution, refresh rate, resolution scale and shadows.
3. Record the median and 99th-percentile frame time over the same 60 seconds, several times.
