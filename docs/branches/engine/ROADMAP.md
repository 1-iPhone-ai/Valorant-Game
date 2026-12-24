# Engine branch: roadmap

Version numbers are proposed milestones. `engine-v1.0.0` is the recorded baseline version; no engine tag is on GitHub yet. No tag is created until a milestone is merged into `engine` and released.

| Milestone | Scope | State |
|---|---|---|
| 1.1 | Baseline record, module boundaries, repeatable build, first reference trace | done; the reference trace is the audit and smoke results, not a recorded input trace of the old game |
| 1.2 | Math, fixed clock, handles, events, resource ownership; edge cases, pause and disposal tests | done; handles are not used by the drill yet |
| 1.3 | Original arena on WebGL 2: depth, camera, draw counts, context restoration | done |
| 1.4 | Offline drill and acceptance test | done with simulated input; physical DualSense and real GPU checks are open |
| 1.5 | WebGPU backend with WGSL behind the same interface; adapter failure, device loss, selection, WebGL 2 recovery | done, tested on a software adapter only; not yet run on a GPU |
| 1.6 | More physics, animation, IK, navigation, perception, behaviour, particles, decals, audio; second scene | done, tested in software only: Night Yard shows rigid drums, foot IK, head scanning, patrols, sight and hearing, scheduled thinking, dust, room echo and occlusion |
| 1.7 | Profiling, worker jobs, hardware calibration with measured trade-offs | done in software only: `F3` profiling with CSV and JSON logs, profiles and calibration, a replay-check worker measured against one thread ([benchmarks](BENCHMARKS.md)); not yet calibrated on a GPU |
| 1.8 | Asset pipeline and first Studio workflow with standalone export | done, tested in software only: the Studio acceptance run, image and mesh import, offline export; scripting, materials graphs and the other editors are 3.0 |
| 1.9 | Migrate eligible reference systems one at a time ([compatibility](COMPATIBILITY.md)) | started: hit tests against the map, enemies and targets moved, with switches back |
| 2.0 | Fully independent runtime for the shipped game | not started; the shipped game is still on Three.js |
| 2.5–4.0 | Advanced rendering, Studio completion, second game, multiplayer and AI assistance | not started |

## Next

1. Play both arenas on real hardware with a DualSense and record what feels wrong, plus frame times ([benchmarks](BENCHMARKS.md)).
2. Record mouse and pad input traces on the reference game, to compare cadence, recoil and camera motion before any migration.
3. Compare WebGL 2 and WebGPU frame times on real GPUs before choosing a default.
