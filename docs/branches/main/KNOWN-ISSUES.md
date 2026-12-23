# Main branch: known issues

## Testing

- **CI was already failing before the reorganization.** At `6fd1cd7`, on the default builds: `viewmodel` (draw, recoil, reload choreography) in one shard, and three `v281-agpe` tests (GPU tests, quick full benchmark, cancel and context loss) in another. The three `v281-agpe` tests failed both on PR #46 and after its merge.
- **After the reorganization** (2026-12-21, three runs of the same tests): quick full benchmark and cancel/context loss failed in all three, GPU tests in two, `viewmodel` in one.
- Other tests have failed in single runs only: `photo mode`, a High Fidelity Duelists budget test, a first-person `gate` test and the PlayStation pad test. Treat as suspected flaky until shown otherwise.
- **Three tests fail on V2.8.1** (`GAME_FILE=game/valorant-fps.html`), and the same way on V2.9.2 and V2.9.3: `arena-polish` "brief lights at release keys", `cinematic` "above Ultra ... post passes compiled in the warm-up", `fp-identity` "first-person identity: arms, gloves..." (Jett gesture drift). Whether the game or the test is at fault is not yet known.
- **Most of the suite tests V2.4, not the current build** (the harness default). Set `GAME_FILE=game/valorant-fps.html`.
- V2.5.1, V2.6, V2.6.1, V2.7.1 and V2.7.2 have no tests and no reports.

## Runtime

- Three.js r128 is loaded from `cdnjs.cloudflare.com`; the game does not start offline unless the browser has it cached.

Game bugs are not tracked anywhere yet. Add them here or as GitHub issues.
