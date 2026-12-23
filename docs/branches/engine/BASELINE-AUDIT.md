# Baseline audit: what the reference game does

The reference is `game/valorant-fps.html` (V2.8.1, SHA-256 `68f1383c…57`), 98,190 lines, unchanged on this branch. Line numbers refer to it. Most of this was **read from the code, not run**. It guides later migration; the APEXIS drill is original and reuses none of it.

## Dependencies

- One external file: Three.js r128 from `cdnjs.cloudflare.com` (line 5968). The reference therefore needs the network unless the browser has it cached. The APEXIS drill needs none.
- 2,460 `THREE.` references. Heaviest: `Mesh`, `Vector3`, `MeshBasicMaterial`, additive blending, `Group`.
- Geometry, textures and sounds are generated at run time. There are no image, model or audio files.

## Baseline results (headless Chromium, SwiftShader)

| Check | Result |
|---|---|
| SHA-256 matches `STATUS.md` | yes |
| `smoke.test.js` on the active build | 3/3 pass |
| `viewmodel.test.js` | 2/2 pass |
| `v281-agpe.test.js` | 12/13; "GPU tests: bounded workloads are disposed…" fails |

The [main branch known issues](../main/KNOWN-ISSUES.md) list three more V2.8.1 failures (arena-polish brief lights, cinematic Ultra post passes, fp-identity Jett gesture). They were not re-run here.

## Timing and input

- 60 Hz simulation, at most 4 steps a frame, surplus dropped; render delta capped at 0.1 s (27729, 97893). Only camera **position** is interpolated.
- Shooting is outside the tick: the click or trigger calls `shoot()` at once, automatics repeat on a 35 ms `setInterval` (21320). Cadence uses `Date.now()`, reload and respawn use `setTimeout`, so both keep running while paused.
- Mouse 0.002 rad per count without `unadjustedMovement`; pitch clamp ±(π/2 − 0.1). Pad: radial deadzone 12 %, curve ^1.8, yaw 3.4 and pitch 2.4 rad/s, triggers above 0.4, menu repeat 380/140 ms. Aim assist off by default.
- Jump presses are buffered without expiry.

## Weapons and hit tests

- One `shoot()` (57958) handles cadence, spread, hitscan, penetration, damage and recoil. Vandal: 40 damage, head ×4, magazine 25, reload 2.2 s, 102 ms per round, fixed spray table (6662).
- Shots are cast from the rendered camera, including shake and interpolation, against invisible Three.js meshes (`Raycaster`).
- By box sizes, leg boxes sit inside the torso box, so leg hits score as body hits.
- `Math.random` is one unseeded stream shared by spread, viewmodel kick, particles and audio.

## Movement

- Hand-written controller (8996–9606): per-tick velocity units mixed with `dt`-scaled gravity, about 10 times human speed, no sweep. At sprint speed it passed through thin walls in part of the approach offsets tried (Node run of the extracted code).
- Feel depends on 60 Hz and on collider resolution order.

## Rendering

- One r128 `WebGLRenderer`: sRGB, per-material ACES (unlit and viewmodel materials skip it), PCF soft shadows, a separate viewmodel pass at a fixed 75° vertical FOV.
- Materials patch r128 shader chunks (`onBeforeCompile`), and the benchmark wraps renderer internals. FOV is vertical 75° (about 107.5° horizontal at 16:9).

## Reuse, boundary, replace

| Area | Reusable as data or pure code | Needs a boundary first | Must be replaced |
|---|---|---|---|
| Timing and input | stick deadzone, pad glyphs, 60 Hz constants, actor event queue | accumulator, look update, pad poll, action dispatch | `requestAnimationFrame` shell, auto-fire and reload timers, DOM listeners |
| Weapons | `GUN_DEFS`, spray build, falloff, ray/box/sphere tests | cadence, spread, penetration, damage | shot ray setup, mesh raycasts, hit proxies, effects spawning |
| Movement | collider records and order, mantle curve, landing spring | controller, collision, stance and dash logic | Three.js containers, camera creation, viewmodel bob |
| Rendering | texture generators, GLSL snippets, graphics profiles | shadow manager, quality controller, lights, map batches | renderer setup, material patches, post pipelines, benchmark workloads |
| Audio and storage | gun, step and ambience recipes | tone and noise voices, 3D placement, settings load/save | line-of-sight query, pooled Three.js effects |

## Hazards for migration

- Look state is `camera.rotation`, written by mouse, pad, recoil and shake and read by movement. It needs one owner before the renderer can change.
- Moving shots and timers into the tick changes cadence and latency. That is a behaviour change to measure, not a refactor.
- Colour space is mixed per value, and fog is applied after tone mapping. A linear HDR pipeline will not match by construction; compare captures.
- Replacing Three.js shifts seeded runs, because its UUIDs draw from `Math.random`.
