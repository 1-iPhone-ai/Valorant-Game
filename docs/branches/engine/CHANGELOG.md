# Engine branch: changelog

## Unreleased: APEXIS first playable drill (milestones 1.1–1.4)

The reference game is unchanged.

- New engine in `apexis/`: math, fixed 60 Hz clock, seeded streams, timestamped input, replay, grid collision and character controller, navigation, scene format, weapon, humanoid hit zones, a raw WebGL 2 renderer, keyboard, mouse, gamepad, audio, storage and menus.
- Cover Fire, an original training drill: one court, one rifle, one opponent that moves between cover and fires back, score, timer, win or loss, instant restart, shot inspector and replay check.
- `node apexis/build.js` writes one offline HTML file with no Three.js and no network access.
- Settings for sensitivity per axis, deadzones, response curve, aiming multipliers, rebinding, optional aim assistance, field of view, resolution scale, shadows and volume.
- Tests: `tests/apexis-build.test.js`, `apexis-core.test.js`, `apexis-drill.test.js`.
- Documents: [architecture](ARCHITECTURE.md), [baseline audit](BASELINE-AUDIT.md), [compatibility](COMPATIBILITY.md), [progress](PROGRESS.md).

## engine-v1.0.0: baseline

The repository and game as on main at V2.8.1. No engine code.
