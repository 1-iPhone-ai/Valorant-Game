# Engine branch: changelog

## Unreleased: APEXIS first playable drill (milestones 1.1–1.4)

The reference game is unchanged.

- New engine in `apexis/`: math, fixed 60 Hz clock, seeded streams, timestamped input, replay, grid collision and character controller, navigation, scene format, weapon, humanoid hit zones, a raw WebGL 2 renderer, keyboard, mouse, gamepad, audio, storage and menus.
- Cover Fire, an original training drill: one court, one rifle, one opponent that moves between cover and fires back, score, timer, win or loss, instant restart, shot inspector and replay check.
- `node apexis/build.js` writes one offline HTML file with no Three.js and no network access.
- Settings for sensitivity per axis, deadzones, response curve, aiming multipliers, rebinding, optional aim assistance, field of view, resolution scale, shadows and volume.
- Tests: `tests/apexis-build.test.js`, `apexis-core.test.js`, `apexis-drill.test.js`.
- Documents: [architecture](ARCHITECTURE.md), [baseline audit](BASELINE-AUDIT.md), [compatibility](COMPATIBILITY.md), [progress](PROGRESS.md).

Fixed after a review of the drill, before release:

- The opponent no longer shows its head over cover while hiding, appears in view, wedges on the stairs, or can be walked into. It waits its reaction time, answers a player close by and comes out when hit.
- The cover it hides behind is 1.45 m tall, and on the decks it steps out past that cover, so it can see nearly every spot that can see it. Standing up beside the west crates works.
- Shot log: the weapon is shown as it was when the trigger was pulled.

## engine-v1.0.0: baseline

The repository and game as on main at V2.8.1. No engine code.
