# Engine branch: status

| | |
|---|---|
| Purpose | A custom rendering and game engine, long term replacing Three.js |
| Current version | **engine-v1.0.0**: the baseline only (tag not on GitHub yet) |
| Custom engine code | **none.** Nothing has been written; the game still runs on Three.js r128 |
| Active build | `game/valorant-fps.html`, the V2.8.1 build, as the reference to reproduce |
| SHA-256 | `68f1383c0e22722279d4fb0e230ffbdfdd113810edd97290eea3b40227d5ef57` |
| Baseline commit | `c71bcab759cb676bee954f537c1ca15f85e37189` (`engine-v1.0.0`) |
| Branched from main at | `ec49d0d5507a869ed224604dffe39d8f0691e01c` (game content V2.8.1, `6fd1cd7`) |
| Last main commit reviewed | `ec49d0d5507a869ed224604dffe39d8f0691e01c` |

## Why V2.8.1

It is the newest build that was merged into main. The V2.9 line has no tests here, and V2.9.2 replaces parts of Three.js's own shader code, so it is a poor reference for replacing Three.js.
