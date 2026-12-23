# Main branch: known issues

## Testing

- **CI was already failing before the reorganization.** At `6fd1cd7`, on the default builds: `viewmodel` (draw, recoil, reload choreography) in one shard, and three `v281-agpe` tests (GPU tests, quick full benchmark, cancel and context loss) in another. The three `v281-agpe` tests failed both on PR #46 and after its merge.
- **After the reorganization** (2026-12-21, three runs of the same tests): quick full benchmark and cancel/context loss failed in all three, GPU tests in two, `viewmodel` in one.
- Other tests have failed in single runs only: `photo mode`, a High Fidelity Duelists budget test, a first-person `gate` test and the PlayStation pad test ("holding L2 aims"; not reproduced in four local runs on 2026-12-23). Treat as suspected flaky until shown otherwise.
- The viewmodel and `v281-agpe` failures above are fixed (test timing and Chromium 158 assumptions, plus two benchmark faults). The GPU test still depends on frame speed.
- **Full suite on the current build** (CI run 51410881607, `main` at `93358d0`). Fixed since: `ranked`, `cinematic`, `cast`, `menu`, the Match economy test, `viewmodel`, `v281-agpe`, the AudioContext checks in `audio-identity`. Still failing:
  - `anim` (5) and `bot-anim` (1): Enhanced Animations is on by default since V2.7 and V2.7 animates differently (`bot-anim` passes with it off).
  - `body` (2), `bot-motion` (6), `bot-identity` wingman rig (2): fail with Enhanced Animations off too; not investigated.
  - `match` (3), map bot tests (`ascent`, `bind-haven`, `split-skyline`, `icebox-lotus`), `v25-ai` (3), `bot-mechanics` (4), `replay` and `replay-identity`: not investigated. V2.5 squad play (rounds outlive you, squads drive the bots) is the likely cause, unchecked.
  - `v23-static` (5), `agent-roster` program set, `identity-budget` boot order (2), `world` (2): structure checks written for V2.3 and V2.4.
  - `audio-pad` pad-only session: the number of `Math.random` draws at boot differs from V2.2's.
  - `ultra` switch time: a wall-clock budget on software rendering.
  - `weapon-anims` (a `null` clip), `arena-polish` (release-key light), `hud-settings` (minimap overlaps the FPS readout and controls hint at 80% HUD size, possibly a real layout bug): not investigated.
- **Most of the suite tests V2.4, not the current build** (the harness default). Set `GAME_FILE=game/valorant-fps.html`.
- V2.5.1, V2.6, V2.6.1, V2.7.1 and V2.7.2 have no tests and no reports.

## Runtime

- Three.js r128 is loaded from `cdnjs.cloudflare.com`; the game does not start offline unless the browser has it cached.

- The competitive record is written a moment after a match, off the combat frames: closing the page within about a second loses that match's record.
- Enhanced Animations: someone who chose Off before 2026-12-23 gets the quality tier's default (on) until choosing Off again.

Other game bugs are not tracked anywhere yet. Add them here or as GitHub issues.
