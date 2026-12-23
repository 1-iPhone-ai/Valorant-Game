# Engine branch: benchmark history

Method: [benchmarking](../../development/benchmarking.md).

**No performance results exist.** Nothing has been measured on real hardware, for APEXIS or for the reference build. The reference build's [benchmark report](../../reports/V2.8.1-benchmark-calibration-report.md) was measured in software rendering. A frame-rate comparison between the drill and the full game would not be meaningful anyway: the drill is a far smaller scene.

## Workload size (not speed)

These counts do not depend on hardware. Drill, start of a round, 1280×720, shadows on; WebGL 2 and WebGPU report the same:

| Draw calls | Triangles (all passes) | GPU buffers | Buffer memory | Texture memory | Build size |
|---|---|---|---|---|---|
| 14 | 18,777 | 23 | 0.48 MB | 19.9 MB (albedo array and 2048² shadow map, estimated) | 387 KiB |

## To record on real hardware

1. Open the drill and press `F3` in play to show frame timing.
2. Note machine, GPU, browser, resolution, refresh rate, resolution scale and shadows.
3. Record the median and 99th-percentile frame time over the same 60 seconds, several times.
