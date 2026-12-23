# Engine branch: changelog

## Unreleased: APEXIS first playable drill and WebGPU backend (milestones 1.1–1.5)

The reference game is unchanged.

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

## engine-v1.0.0: baseline

The repository and game as on main at V2.8.1. No engine code.
