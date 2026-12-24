# APEXIS architecture

APEXIS is the engine being built on this branch. Source is in `apexis/`, plain ES modules with no dependencies. A small Node script assembles it into one HTML file.

```
apexis/src/core        math, fixed clock and frame limiter, seeded streams, input pipeline, replay, handles, ownership, frame log
apexis/src/physics     shapes, grid collision world, character controller, upright rigid bodies
apexis/src/ai          navigation grid and A*, senses and awareness, budgeted scheduler
apexis/src/anim        two-bone inverse kinematics
apexis/src/framework   scene format, material library, weapon, humanoid and hit zones, unit body, combat simulation, settings, aim assist, profiles and calibration
apexis/src/render      device interface, WebGL 2 and WebGPU backends, renderer, procedural meshes and textures, effects
apexis/src/platform    keyboard and mouse, gamepad, audio, storage, page lifecycle, background jobs, file download
apexis/src/ui          menus and the failure screen
apexis/games/drill     the application (menus, HUD, presentation, replay, inspector), Cover Fire, the arena list, the background jobs
apexis/games/nightyard Night Yard: scene, tuning, sentry behaviour, rules
apexis/src/project     the project format and its checks, editing commands with undo, assets, export
apexis/games/player    the game an exported project becomes: its targets, rules and start page
apexis/studio          APEXIS Studio: panels, 3D view, project storage and play mode
apexis/build.js        the bundler
```

The Intelligence layer so far is graphics calibration (`framework/calibration.js`).

**Dependency rule.** `core`, `physics`, `ai`, `anim`, `framework`, `project`, the drill's `sim`, `opponent`, `config` and `arena`, all of `nightyard` and the player's `sim` and `scenario` never import `render`, `platform` or `ui`, and never touch browser objects, `Math.random` or the wall clock. A test enforces this. Game rules and tuning live in `games/`, not in `src`. An arena is a scenario (`games/drill/scenarios.js`): a scene, its tuning, a simulation class and its wording.

## Conventions

- Metres; simulation time in seconds; input timestamps in milliseconds.
- Right-handed, +Y up. Yaw 0 looks down −Z, positive yaw turns left, positive pitch looks up.
- Matrices are column-major `Float32Array(16)`. Projections take `zeroToOne` (false for WebGL).
- Material tints are written in sRGB and lit in linear space. The shaders apply fog, then an ACES-like curve, then gamma 2.2.
- Scenes are JSON-like data, format `apexis.scene` version 1 (`framework/scene.js`). Invalid scenes are rejected with every problem listed.
- Settings and best score are stored under versioned records; bad data is reported, copied aside and replaced by defaults.

## Frame and tick order

Per rendered frame (`games/drill/app.js`):

1. Poll gamepads. Resize if needed.
2. `FixedClock.advance` returns the ticks that are due: 60 Hz, at most 4 per frame, older time dropped and counted.
3. Per tick: aim assist, `InputPipeline.command`, the arena simulation's `step`, record for replay, presentation events.
4. With a frame rate limit, stop here unless a drawn frame is due (`FrameLimiter`). The limit never delays input or ticks.
5. Draw with positions interpolated between the last two ticks. View angles include input not yet simulated (`peekView`), so looking is not delayed by the tick.
6. Record the frame's costs in the frame log.

Per tick (`framework/combat.js`): player movement, weapon and shot (walls first, then drums, then units), then the arena's own step. Cover Fire's step moves the opponent and respawns it. Night Yard's step works out how lit the player is, moves the drums, makes the noises of the tick, lets the sentries hear them, gives up to two of them a turn to think, then moves and fires them and passes on shouts. Timer and win or loss come last.

## Input time

- Keyboard and mouse events keep their own timestamps and belong to the tick that covers them, so a given event trace produces the same ticks at 30, 60, 144 or 240 frames per second.
- A gamepad is polled, not evented. Its changes are stamped at the start of the time about to be simulated, so the frame that reads a press also simulates it. It is read once a frame, so at a low or uneven frame rate a press or release can move by up to a frame: a recorded trace gives the same shots at 60, 144 and 240 frames per second, shots within two ticks at 30, and a shot or two more or fewer with uneven frames.
- A fire press records the aim of the view on screen at that moment, not the aim at the end of the tick. A controller press is only seen at the next poll, so it also carries the previous poll's time, and the shot leaves where that frame's view pointed even while the stick is turning.
- Presses older than 200 ms are dropped. Pause, a hidden tab, lost focus, lost pointer lock, a lost controller and a lost graphics context all release held input and stop the clock. Resuming starts from "now": no backlog is simulated.

## Perception (`ai/perception.js`)

- Sight: a 120° cone around where the head points, reaching 24 m into light and 6 m into darkness, blocked by walls and drums. Anything closer than 2.5 m is noticed.
- Light: the lamps' falloff as drawn, plus moonlight. Crouching still dims you; a muzzle flash lights you fully for a moment. Lamps cast no shadows, in the picture or here.
- Hearing: each sound has a reach; a wall on the way cuts it to 45%.
- Awareness builds while something is sensed and fades after: calm, suspicious (turn, then go and look), alert (fight, then search). A sentry that becomes alert shouts.

## Determinism and replay

Gameplay randomness uses four seeded streams (spread, recoil, AI, spawn). Effects use their own stream, so turning them off changes nothing. A replay is the seed, tuning version, scene, build hash and one command per tick, with a state vector quantized to 1/10,000 per tick. Verification reports the first differing tick and fields. It is promised only for the same build and JavaScript engine.

## Measurement, profiles and calibration

Every drawn frame is logged (`core/profiler.js`, the last 3,600): the interval since the previous draw, this thread's time in input, simulation and drawing, the newest GPU time if a new one arrived, ticks, dropped time, draw calls, triangles and upload bytes. `F3` shows percentiles, the 1% low, CPU means, GPU time per pass, resources and, where the browser reports it, the JavaScript heap. Settings saves the log as CSV or JSON to the downloads folder; nothing is sent anywhere. CPU times are the main thread's own work only, not the browser's compositing.

A profile (`framework/calibration.js`) is a named set of video settings: resolution scale, shadows, frame rate limit and, for Compatibility, the renderer. Profiles never touch the simulation, hit boxes or AI. Settings that match no profile show as Custom.

Calibration first watches the display with nothing drawn, to learn its refresh interval, then plays the same scripted walk, with looking, aiming and bursts of fire, under one profile at a time: Balanced first, then heavier profiles while they hold the target, or lighter ones while they do not. A profile holds the target when the 95th percentile frame interval is at most 15% over the frame budget (or over the display's interval, if the display is slower), and measured CPU and GPU work fit within 85% of the budget. A display slower than the target hides any headroom, so only GPU times can judge then; without them the result says so and recommends nothing. The sound is off and the controller does not vibrate while it runs, the paused game is left as it was, and nothing changes until the player chooses the recommendation.

## Background jobs

The page starts workers from its own script (a `blob:` URL, so a double-clicked file works), and a script without a page only answers jobs (`games/drill/jobs.js`). One job exists: replaying the last round to check it. (Building the procedural textures in workers was tried and measured: it took longer than building them on the page.) Workers are optional: turned off with `#workers=off`, missing, refused, failed or silent for 30 s, each job runs on the page instead, after a turn of the event loop. Payloads are copied, so a job can still be run here if its worker dies. Verification gives the same result on either path, and says which one ran.

## Renderer

`render/device.js` defines a small WebGPU-shaped interface: buffers, textures, shadow map, pipelines, bind groups, passes and diagnostics. Two backends implement it, `webgl2.js` (GLSL in `shaders-glsl.js`) and `webgpu.js` (WGSL in `shaders-wgsl.js`), and the renderer above is the same for both. Every GPU object is created from a description kept on the CPU and rebuilt after a lost context or device.

**Choosing.** The default, "Automatic", is WebGL 2 until measurements on real hardware justify another. WebGPU is chosen in Settings, or with `#backend=webgpu` at the end of the address. When it cannot be used (no `navigator.gpu`, no adapter, no device, or a shader or pipeline the GPU rejects), the drill runs on WebGL 2 and the title screen says why. A lost WebGPU device is rebuilt; if that fails, it is lost more than three times within a minute, or it reports twenty unexpected errors within 120 frames, the drill carries on with WebGL 2 on a new canvas. If that cannot start either, the page says to reload. Changing the setting pauses the drill and builds the renderer again on a new canvas. WebGPU draws with 4× MSAA. The drawing buffer is never larger than the GPU's largest texture.

**GPU times.** WebGPU uses timestamp queries when the adapter offers them, one pair per pass, read back a few frames later. WebGL 2 uses `EXT_disjoint_timer_query_webgl2` per pass when the browser exposes it, and discards disjoint results. Without them the GPU time is "unavailable".

Passes: sun shadow map → scene (instanced static and actor boxes, sky, sprites) → first-person weapon (depth cleared, 50° vertical FOV) → debug lines. The arena is a handful of instanced draws.

## Physics and hit tests

Colliders are yawed boxes and ramps in a uniform grid; stairs expand to boxes. Drums are upright cylinders that slide, bounce, push each other, fall off ledges and sleep; a drum rests across a gap too narrow for it. Walkers and bullets shove them, and bullets and sight stop at them. A walker is kept out of a drum that cannot give way a little each tick and never pushed into a wall. Sentries' feet are placed on the ground under each (two-bone IK), so hit zones follow steps. A figure that is taken down falls as one rigid body, about its feet, the way that leaves the fewest parts in anything solid. The character controller sweeps in substeps, slides, steps up, follows ramps and recovers from being inside geometry or out of the world. Shots, sight and aim assist query the same colliders; drawn-only `decor` never blocks. Hit zones are the capsules and boxes of the animated humanoid, the same ones that are drawn. The player and the opponent are pushed apart, so neither can stand inside the other.

**Drill rules that depend on geometry.** Cover the opponent hides behind is 1.45 m tall, above the 1.41 m top of its crouched head. It only appears at a cover point whose whole hiding pose is out of the player's sight. On the decks it steps out past the raised cover, so it can see the places that can see it. All three are tested against the arena data.

## Projects and the Studio

A project is JSON, format `apexis.project` version 1: a name, rules (seconds, takedowns to win, respawn delay), a scene (`apexis.scene` version 1, which may still lack a spawn point or floor while it is edited), prefabs, materials and assets. Assets are embedded as base64 with their source and licence: images as 256×256 PNG, meshes as vertices and indices in a unit cube. A file is checked field by field when read, limited to 24 MB, 2,000 things (counting every part of every prefab copy), 32 targets, 16 MB of embedded data and 20,000 triangles a mesh, and everything wrong with it is listed. The Studio runs the same checks after every edit and refuses one that would leave a project it could not open again. A prefab instance is expanded to its parts, turned and placed, only when the scene is drawn or played.

Editing commands (`project/edit.js`) return a new project and leave the old one as it was, so undo keeps whole versions (200 of them); a drag is one step. The Studio stores projects in `localStorage` under `apexis.studio.*`: each project, five earlier saves and a draft of unsaved changes, written within half a second of a change and when the page is hidden. Exported games keep their settings and scores under `apexis.game.*`.

Play mode builds a game from a deep copy of the project on a canvas and renderer of its own, and destroys both on stop. Export fills the player page, which the Studio carries inside it, with the project as JSON with `<` escaped; the game checks the project again when it starts. A game is exported only if it has a spawn point, something solid, a target, and a takedown goal it can reach.

## Build

`node apexis/build.js` writes `tests/out/apexis/arena.html` (ignored by Git); `--game studio` writes `studio.html`, and `--project <file>` builds an exported project file into its game. The bundler accepts only relative, named imports and exports, rejects cycles, and fails on `THREE.`, Three.js file names, `http(s)` or `ws` URLs, `eval` and `new Function`. The output is deterministic, carries a source hash and has a Content-Security-Policy that blocks network connections and `eval`. The policy allows workers only from `blob:` URLs, and workers inherit the page's policy.
