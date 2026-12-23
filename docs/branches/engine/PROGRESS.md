# APEXIS: progress and how to resume

## Checkpoint

| | |
|---|---|
| Work branch | `work/engine/apexis`, from `engine` at `0efb8d5`; not merged |
| Last verified commit | `389184f` |
| Runnable file | `tests/out/apexis/arena.html` (generated, not in Git) |
| Milestones | 1.1–1.4 done with simulated input; [roadmap](ROADMAP.md) |

## Build and play

From the repository root:

```bash
node apexis/build.js
```

Then double-click `tests/out/apexis/arena.html`. It needs no network and no server.

## Test

```bash
cd tests && node --test --test-concurrency=1 apexis-build.test.js apexis-core.test.js apexis-drill.test.js apexis-regressions.test.js
```

Needs the packages in `tests/` (`npm ci`) and a Chromium that Playwright can start. Set `APEXIS_CHROMIUM` to use a particular one. One file at a time: run in parallel, the browser tests compete for the CPU and can time out.

## Evidence at this commit

- 67 APEXIS tests pass: build rules, logic, the drill opened from disk with all non-file requests blocked, and a regression for each fault two review passes found.
- Keyboard and mouse and a simulated DualSense each played movement, aiming, firing, a blocked shot, damage both ways, reload, pause, completion and restart. In those runs a test hook places the player and aims; the shots and buttons go through the real input path.
- Renderer reported: WebGL 2 on SwiftShader (software).
- The game build's SHA-256 is unchanged.

## Not verified

Physical controller, real GPU, performance, latency, Firefox, Safari. See [known issues](KNOWN-ISSUES.md).

## Next

1. WebGPU backend (milestone 1.5) behind `apexis/src/render/device.js`, tested in headless Chromium with `--enable-unsafe-webgpu --use-angle=swiftshader --enable-features=Vulkan --use-vulkan=swiftshader`.
2. Play on real hardware with a physical controller.
