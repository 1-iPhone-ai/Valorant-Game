# Engine branch: changelog

## Unreleased: APEXIS drill, WebGPU backend, Night Yard, measurement tools, Studio and the first migration steps (milestones 1.1–1.9)

Reference game (milestone 1.9):

- The reference game's map hit tests run on APEXIS code by default: rays against map boxes and cylinders are tested by `apexis/src/physics/unitrays.js` instead of Three.js triangle tests. `window.APEXIS_HITS = false` goes back. Nothing else in the game changes.
- Shots against enemies and targets are tested by APEXIS code too (`apexis/src/physics/meshray.js`), with the same numbers as Three.js to the last bit. `window.APEXIS_ACTOR_HITS = false` goes back.
- `node apexis/embed.js` copies the modules into `game/valorant-fps.html`, so the game stays one file.
- Rays that rounding decides, ties on shared faces and rays not of length one still go to Three.js, so results match ([compatibility](COMPATIBILITY.md)).
- Fixed: a shot skimming almost flat along a wall and past its edge could hit with the engine code where it misses with Three.js, or the other way round. Such rays now go to Three.js.
- Fixed: a map hit exactly at the end of a ray's reach could count with the engine code and not with Three.js, or the other way round. Hits within 0.001 of the end now go to Three.js.
- Fixed: a wall and an enemy or target at the same distance could be met in the other order than with Three.js, as with a target standing flush in a wall. Hits within 0.001 of one another are now re-asked of Three.js, enemies and targets included.
- Tests: `tests/apexis-migration.test.js`.
- `node tests/tools/apexis-soak.js` plays the APEXIS drill for a long session and checks that resources stay level.

- New engine in `apexis/`: math, fixed 60 Hz clock, seeded streams, timestamped input, replay, grid collision and character controller, navigation, scene format, weapon, humanoid hit zones, a raw WebGL 2 renderer, keyboard, mouse, gamepad, audio, storage and menus.
- Cover Fire, an original training drill: one court, one rifle, one opponent that moves between cover and fires back, score, timer, win or loss, instant restart, shot inspector and replay check.
- `node apexis/build.js` writes one offline HTML file with no Three.js and no network access.
- Settings for sensitivity per axis, deadzones, response curve, aiming multipliers, rebinding, optional aim assistance, field of view, resolution scale, shadows and volume.
- Tests: `tests/apexis-build.test.js`, `apexis-core.test.js`, `apexis-drill.test.js`, `apexis-regressions.test.js`.
- Documents: [architecture](ARCHITECTURE.md), [baseline audit](BASELINE-AUDIT.md), [compatibility](COMPATIBILITY.md), [progress](PROGRESS.md).

WebGPU backend (milestone 1.5):

- A WGSL renderer behind the same interface as WebGL 2, chosen in Settings or with `#backend=webgpu`; "Automatic" stays WebGL 2.
- When WebGPU cannot start, is lost and cannot be restored, or rejects a shader, the drill runs on WebGL 2 and says why.
- The bundler now fails when an import names something the module does not export.
- Fixed the soft edge of bullet marks in the GLSL effect shader, which relied on undefined behaviour (`smoothstep` with reversed edges).
- Tests: `tests/apexis-webgpu.test.js`, comparing both backends' pictures, fallback, device loss and switching.

Fixed after a review of the two backends:

- A window or resolution scale too large for the GPU is drawn at a smaller scale. WebGPU went black past 8192 pixels, and WebGL 2 could draw cropped and off centre.
- WebGPU errors that nothing was checking for, memory and internal ones included, move the drill to WebGL 2. A rebuild after a lost device is checked the same way. If WebGL 2 cannot start either, the page says to reload.
- Renderer notices show over menus, the settings screen says what is drawing, and a shadow setting changed during a switch is kept.
- Switching renderers gives the old WebGL context back. The F3 upload figure is no longer zero.
- The title screen says when the browser has no gamepad support, cannot capture the mouse, or offers only software WebGPU.
- Stronger tests: each drawn element is compared between the backends, the picture is compared after a rebuild, and real device loss and renderer selection are covered. Three deliberately broken builds now fail.

A test compares a recorded controller trace (tap, sustained fire, bursts, rapid aiming, interrupted reload, stick aiming) across 30, 60, 144, 240 and irregular frame rates.

Night Yard and world systems (milestone 1.6):

- A second original arena, Night Yard, chosen on the title screen or with `#arena=night`: take down three sentries within four minutes.
- Sentries patrol, look around with their heads, see in a cone that reaches further into light, hear shots, steps and knocked drums, call each other and fight. Low and still in the dark keeps them unaware; the HUD shows how lit you are and whether you are noticed.
- Drums slide when shot or bumped, stop bullets and sight, and raise dust and noise when they land. Feet find steps and edges with two-bone IK, the warehouse shed echoes, and each arena keeps its own best score.
- Engine: senses and awareness (`ai/perception`), a budgeted scheduler (`ai/scheduler`), upright rigid bodies (`physics/rigid`), and a shared combat simulation and unit body (`framework/combat`, `framework/unit`) used by both arenas. Cover Fire plays as before.
- Tests: `apexis-world.test.js`, `apexis-night.test.js`, `apexis-night-play.test.js`.

Fixed after a review of Night Yard and a second review of those fixes:

- Sentries that lose the player search and go back to their rounds. Before, two or more could shout at each other about thirty times a second for the rest of the mission. A sentry calls out at most once every four seconds.
- A sentry that loses interest after becoming suspicious no longer stands still for good.
- A wounded sentry that survives now counts as having seen you, and a sentry taken down before it can call out pays the silent bonus, which could hardly be earned before.
- A sentry fires at whatever it can see, even a head alone over cover.
- Sentries no longer stand inside one another or push each other off the dock, give up on a way they cannot walk, and go to the ground under a noise, or as near as they can to a place they cannot reach.
- Drums can no longer be pushed or jumped through walls, fences or stairs, or squeeze the player into a narrow gap. A drum rests across a gap too narrow for it, one that does get wedged can still be pushed free, and it drops off a ledge without snapping sideways. A pinned drum is heard once instead of alerting the yard with every step, and whether a knocked drum is heard no longer depends on its place in the list.
- Sentries keep their footing at ledges, and fallen ones lie in one piece, clear of walls, crates and steps.
- The shot inspector no longer measures a miss against a sentry that was behind you or completely hidden, the shed's echo stops when a mission is left, and the stealth readout covers neither the health plate nor the messages in small windows.
- Tests cover what the reviews showed could break unnoticed: the senses, noise, reactions, shouting, patrols and fire, the drums, the fallen sentries and switching arenas.
- A third check of those fixes found three faults, now fixed: a drum could hang in mid-air in the corner beside the dock steps, a sentry taken down on the steps could come to rest out over the drop, and in short windows the replay and calibration panels hid the stealth readout.

Fixed after a review of the drill, before release:

- Controller shots leave where the view on screen pointed, also while the right stick is turning or the aim button changes.
- The opponent no longer shows its head over cover while hiding, appears in view, wedges on the stairs, or can be walked into. It waits its reaction time, answers a player close by and comes out when hit.
- The cover it hides behind is 1.45 m tall, and on the decks it steps out past that cover, so it can see nearly every spot that can see it. Standing up beside the west crates works.
- Crouch is on C only: with Left Ctrl, crouching forward closed the tab. Leaving a running drill now asks first, Tab stays in the game, and a bound side mouse button no longer sends the browser back.
- A click away from a waiting rebind leaves it, and the rebinding message stays in view. A rebind that takes another action's only input gives it the one given up, except Esc, and says so.
- Controllers: a drifting, held or idle stick no longer disables the other stick or cancels a second pad, or moves through or scrolls menus. A worn stick covered by the deadzone works after a reconnect. Two controllers no longer move the menu twice. Xbox pads show Xbox button names.
- A reload pressed right after a shot, or together with it, is no longer lost.
- Shot inspector: weapon state as it was at the press, miss reasons that match the view (including cover in front), a camera that stays out of walls and clear of the panel, and scrolling with the right stick.
- Muzzle flashes and tracers show in the frame of the shot. The damage arc follows the view. HUD labels have a dark background. The aiming dot stays true while moving or landing.
- Resume, restart and replay wait for a lost graphics device, and the results say so. Results ignore presses for 0.8 s, and a win counts even if the drill is restarted before the results.

Measurement, workers and calibration (milestone 1.7):

- `F3` shows frame-time percentiles, the 1% low, CPU time in input, simulation and drawing, GPU time per pass where the browser can measure it, draw and upload counts, resources and dropped simulation time. Settings saves the last frames as CSV or JSON.
- Graphics profiles (Battery Saver, Compatibility, Performance, Competitive, Balanced, Quality, Ultra, or Custom) and a frame rate limit. Profiles change only how the game is drawn.
- Calibration plays a scripted walk under one profile at a time, recommends the most demanding one that holds the chosen target, and changes nothing until asked. A screen slower than the target, without GPU timing, gets no recommendation.
- The replay check runs in a background worker started from the page itself, with the same work on the page when workers are off or fail. It takes longer than on the page but no longer freezes it ([measured](BENCHMARKS.md)). Building textures in workers was measured, gained nothing and was left out.
- WebGPU now reports GPU time per pass; WebGL 2 times each pass separately.
- Tests: `tests/apexis-perf.test.js`.

Asset pipeline and first Studio workflow (milestone 1.8):

- APEXIS Studio (`node apexis/build.js --game studio`, then open `tests/out/apexis/studio.html`): a project browser, the scene as a list, a 3D view with picking, dragging, turning and snapping, an inspector, prefabs, undo and redo, saved projects with earlier saves and recovery of unsaved changes, and project files in and out. It runs offline from disk.
- Play mode runs a copy of the project inside the Studio, with pause and single-tick stepping. Nothing done while playing changes the project.
- "Export game" writes one HTML file that plays the project offline without the Studio. `node apexis/build.js --project <file>` builds the same game from a saved project file.

Fixed after a review of the Studio (45 findings, each reproduced before it was fixed):

- A project file can no longer leave the Studio unable to start: values it would trip over are refused with a short message, pictures must be whole, and a damaged project list is rebuilt from the stored projects.
- Unsaved work is not lost without asking: leaving a project whose changes cannot be kept asks first, and "Open the saved version" moves them to the earlier saves. Saving with no change no longer pushes older versions out.
- Editing: fields keep the focus through redraws, keys wait while something is dragged, lists and dialogs no longer swallow or misdirect keys, shortcuts follow the typed letter on any layout, and turning a selection does not move it.
- Play mode: the Pause, Step and Stop buttons work, nothing is left on screen after stopping, a level built below the ground plays, and a large floor no longer costs hundreds of megabytes.
- Project format `apexis.project` version 1: rules, a scene, prefabs, materials and assets, each asset with its source and licence. A broken file is refused with what is wrong; a bare scene file is wrapped in a project.
- Assets: a PNG, JPEG or WebP image becomes a 256×256 texture, an OBJ file a shape with its own normals.
- The renderer takes a project's textures, materials and meshes and swaps them without a reload.
- Exported games: walking and still targets, a time limit, a takedown goal and optional respawn, with the drill's weapon, controls, settings, shot inspector and replay.
- Tests: `tests/apexis-project.test.js`, `tests/apexis-studio.test.js` (the Studio acceptance run through its own controls, then the exported file alone in a fresh browser profile).

## engine-v1.0.0: baseline

The repository and game as on main at V2.8.1. No engine code.
