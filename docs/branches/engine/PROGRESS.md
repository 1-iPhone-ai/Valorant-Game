# APEXIS: progress and how to resume

## Checkpoint

| | |
|---|---|
| Work branch | `work/engine/apexis`, from `engine` at `0efb8d5`; not merged |
| Last verified commit | `26ce7a2` |
| Runnable file | `tests/out/apexis/arena.html` (generated, not in Git) |
| Milestones | 1.1–1.7 done with simulated input and software GPUs; [roadmap](ROADMAP.md) |

## Build and play

From the repository root:

```bash
node apexis/build.js
```

Then double-click `tests/out/apexis/arena.html`. It needs no network and no server. The title screen chooses the arena: Cover Fire or Night Yard.

## Test

```bash
cd tests && node --test --test-concurrency=1 apexis-*.test.js
```

Needs the packages in `tests/` (`npm ci`) and a Chromium that Playwright can start. Set `APEXIS_CHROMIUM` to use a particular one. One file at a time: run in parallel, the browser tests compete for the CPU and can time out.

## Evidence at this commit

- 146 APEXIS tests pass: build rules, logic, both arenas opened from disk with all non-file requests blocked, regressions for faults found in review, the two renderers (each drawn element compared, fallback, device loss, switching), senses, drums and fallen sentries, switching arenas without leaking resources, profiling, graphics profiles, calibration and the background worker.
- The settings-survive-a-restart test once timed out waiting for Chromium to write its profile, and passed 4 of 4 times alone.
- The replay-check worker is [measured](BENCHMARKS.md) against the single thread.
- Keyboard and mouse and a simulated DualSense each played movement, aiming, firing, a blocked shot, damage both ways, reload, pause, completion and restart. In those runs a test hook places the player and aims; the shots and buttons go through the real input path.
- Renderers reported: WebGL 2 and WebGPU, both on SwiftShader (software).
- The game build's SHA-256 is unchanged.

## Not verified

Physical controller, real GPU, performance, latency, Firefox, Safari. See [known issues](KNOWN-ISSUES.md).

## Next

1. Play on real hardware with a physical controller, tune the Night Yard, and compare WebGL 2 with WebGPU there.
2. Milestone 1.8: asset pipeline and the first Studio workflow (create a scene, edit, play, save, reopen, export one HTML file).
