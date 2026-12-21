# How the game file is laid out (V2.8.1)

`game/valorant-fps.html` is one HTML document of about 98,000 lines: styles first (to about line 3,900), then markup, then script.

**External dependency:** Three.js r128, loaded from `cdnjs.cloudflare.com`. The game is one file but needs that download (or a browser cache of it) to run. The tests serve it from `tests/node_modules` instead.

Later features live in marked blocks, `// ===== V2.x BLOCK NAME =====`. Search for the marker; line numbers move.

| Namespace | Blocks |
|---|---|
| `V23` | Agent identity: `CORE`, `PARTS`, `ARENA`, `BOTKIT`, `BOTMOTION`, `BOTUTIL`, `FP`, `VMANIM`, `AUDIO`, `LOOKS-*`, `SCREENS`, `SHOWROOM`, `PROTO` |
| `V24` | `WORLD`: environment |
| `V25` | `TACTICAL AI` |
| `V26` | `COMPETITIVE EVOLUTION CORE`, `COMPETITIVE UI & PRESENTATION` |
| `V27` | Animation 2.0; profiler, audio 2.0, VFX 2.0, benchmark suite |
| `V28` | Adaptive Graphics & Performance Engine (hardware detection, diagnostics, benchmarks) |

`tests/v23-static.test.js` enforces the form and ownership of the V2.3 markers.

Settings, progression and benchmark history are stored in the browser's `localStorage` under keys starting `valorant_`. Renaming the game file or moving it to another folder can change which saved data a browser shows for `file://` pages, depending on the browser.

The `graphics` branch adds `V29`, `V291`, `V292` and `V292X` blocks (hardware optimization, computer profiles, engine execution paths).
