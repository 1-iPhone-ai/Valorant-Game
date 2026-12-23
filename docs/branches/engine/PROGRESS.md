# APEXIS: progress and how to resume

## Checkpoint

| | |
|---|---|
| Work branch | `work/engine/apexis`, from `engine` at `0efb8d5`; not merged |
| Last verified commit | `66c1c2f` |
| Runnable file | `tests/out/apexis/arena.html` (generated, not in Git) |
| Milestones | 1.1–1.5 done with simulated input and software GPUs; [roadmap](ROADMAP.md) |

## Build and play

From the repository root:

```bash
node apexis/build.js
```

Then double-click `tests/out/apexis/arena.html`. It needs no network and no server.

## Test

```bash
cd tests && node --test --test-concurrency=1 apexis-build.test.js apexis-core.test.js apexis-drill.test.js apexis-regressions.test.js apexis-webgpu.test.js
```

Needs the packages in `tests/` (`npm ci`) and a Chromium that Playwright can start. Set `APEXIS_CHROMIUM` to use a particular one. One file at a time: run in parallel, the browser tests compete for the CPU and can time out.

## Evidence at this commit

- 76 APEXIS tests pass: build rules, logic, the drill opened from disk with all non-file requests blocked, a regression for each fault two review passes found, and the WebGPU backend (picture parity with WebGL 2, fallback, device loss, switching).
- Keyboard and mouse and a simulated DualSense each played movement, aiming, firing, a blocked shot, damage both ways, reload, pause, completion and restart. In those runs a test hook places the player and aims; the shots and buttons go through the real input path.
- Renderers reported: WebGL 2 and WebGPU, both on SwiftShader (software).
- The game build's SHA-256 is unchanged.

## Not verified

Physical controller, real GPU, performance, latency, Firefox, Safari. See [known issues](KNOWN-ISSUES.md).

## Next

1. Play on real hardware with a physical controller, and compare WebGL 2 with WebGPU there.
2. Milestone 1.6: physics, animation and a second scene.
