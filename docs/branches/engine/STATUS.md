# Engine branch: status

| | |
|---|---|
| Purpose | A custom rendering and game engine, long term replacing Three.js |
| Current version | **engine-v1.0.0** baseline (tag not on GitHub). APEXIS work is unreleased |
| Custom engine code | `apexis/`, on the work branch `work/engine/apexis`, **not yet merged into `engine`** |
| What is playable | Cover Fire and Night Yard, one separate offline HTML file; APEXIS Studio, another, which makes small range games and exports each as its own file ([how to build them](PROGRESS.md)); WebGL 2 by default, WebGPU by choice; profiling and graphics calibration |
| Game build | `game/valorant-fps.html`, V2.8.1, on Three.js r128, with the first migrated system, map hit tests, on APEXIS code by default and a switch back ([compatibility](COMPATIBILITY.md)) |
| SHA-256 | `1b551c884bf0e33626ac794254ee3e98295361625f6f4e9b0f41d88fc361d1a7` (the baseline, at the commit below, is `68f1383c0e22722279d4fb0e230ffbdfdd113810edd97290eea3b40227d5ef57`) |
| Baseline commit | `c71bcab759cb676bee954f537c1ca15f85e37189` (`engine-v1.0.0`) |
| Branched from main at | `ec49d0d5507a869ed224604dffe39d8f0691e01c` (game content V2.8.1, `6fd1cd7`) |
| Last main commit reviewed | `ec49d0d5507a869ed224604dffe39d8f0691e01c` |

## Why V2.8.1

It is the newest build that was merged into main. The V2.9 line has no tests here, and V2.9.2 replaces parts of Three.js's own shader code, so it is a poor reference for replacing Three.js.

`AGENTS.md` still says this branch holds no custom engine. It is a shared file, so it changes on `main`, once APEXIS is merged.
