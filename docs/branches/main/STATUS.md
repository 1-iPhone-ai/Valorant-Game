# Main branch: status

| | |
|---|---|
| Purpose | Stable game development |
| Current version | **V2.8.1** (`v2.8.1`) |
| Active build | `game/valorant-fps.html` |
| SHA-256 | `68f1383c0e22722279d4fb0e230ffbdfdd113810edd97290eea3b40227d5ef57` |
| Baseline commit | `6fd1cd719412747579cce7ef0be693715498aab4` (PR #46) |
| State | Stable release; the reorganization changed no game content |
| Rollback | `checkpoint/pre-reorg-2026-12-21`, `v2.8.1`, `archive/versions/(V2.8.1) valorant-fps.html` |

The table above is the last released version. Nothing newer is released.

## In development: V3.0 Ascension

| | |
|---|---|
| Branch | `work/main/ascension`, from `main` at `93358d0`; not merged, not tagged, not released |
| Version | A project name, proposed as `v3.0.0` ([versioning](../../development/versioning.md#proposed-major-release-v30-ascension)); the game's title still reads V2.8.1 |
| Build | `game/valorant-fps.html` as of `bc66e85`, SHA-256 `9a972ae015fb2295f4dec1158194b2d167ad86d625344184a842ac4508ce1636` |
| Design | [Ascension](../../architecture/ascension.md), [career](../../architecture/career.md) |
| Rollback | `93358d0` or the archived V2.8.1. Careers are kept under their own storage keys; the competitive save's format is unchanged |

| In the build | Tests (`tests/ascension-*.test.js`) |
|---|---|
| Career: trials, contracts, a named squad, seasons, rivals, headquarters, three save slots | `career`, `hq`, `rivals`, `review-career`, `review-saves` |
| Playbook, squad orders, calls and captions | `playbook`, `tactics`, `calls` |
| Squad AI tendencies and memory | `aimind` |
| Match debrief and practice retry | `debrief`, `calls` |
| Training, added modes, custom games and scenario editor | `training`, `modes` |
| Broadcast desk | `broadcast` |
| Controller 3.0; gunplay fixes and hit settings | `controller`, `gunplay` |
| Interface, accessibility, collection, QUICK PLAY as a match | `ui`, `access`, `access-review`, `cosmetics`, `front` |
| Lifecycle and performance comparison | `lifecycle`, and `tests/tools/ascension-perf.js` |
| One sequence from trial to reopened browser, by controller | `story` |
| Checks added by review passes | `review`, `review-oldgame` |
| Bots drawn aiming where they shoot | `bot-facing` |
| What a teammate says on the radio is what that bot then does | `radio` |

The six demonstrations asked for are described in [the demonstrations report](../../reports/ascension-demonstrations.md) (1 to 5) and [benchmarks](BENCHMARKS.md#ascension-engineering-baseline-comparison-and-lifecycle) (6).

Every run so far was in headless Chromium with software rendering (SwiftShader) and a scripted gamepad; matches in the demonstrations are hurried and decided by the test (one round of demonstration 1 is shot with the pad). No person has played it, and it has not run on a physical controller, a real GPU, a phone or a touch screen.

### Full-suite status

Complete CI runs on the game file as it was before the last screen fixes (`16f5829`):

- Against the active build, on `5b87a26` ([run 52166046028](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52166046028)): 579 tests, 574 passed, none failed, 5 are to-do placeholders.
- On the pull request's default builds, on `824a231` ([run 52169170395](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52169170395)): 579 tests, 574 passed, none failed, 5 to-do.
- On the pull request's default builds, on `8a1604b` ([run 52179855717](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52179855717)): 579 tests, 573 passed, 1 failed, 5 to-do. A squad smoke order in `ascension-tactics` was refused as already used. A teammate can spend their own smoke by themselves first, and the refusal then says so; the test now holds that back.

Commits after those change screens (the career tile, the briefing card under an open order wheel, a watched match), stop the viewer's keys acting in a match they only watch, and change tests; how a match you play goes is unchanged. Complete runs of that code, on `a82e583`:

- On the pull request's default builds ([run 52215283462](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52215283462)): 579 tests, 574 passed, none failed, 5 to-do.
- Against the active build ([run 52215282508](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52215282508)): 573 passed, 1 failed, 5 to-do. In `char-detail`, a check on the enemies' detailed models after a respawn was false. The check, and the code that builds and swaps those models, are as on `main`, and the pull-request run passed it on the same commit.
- On `bec879a`, which adds records and one failure message, on the default builds ([run 52232378346](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52232378346)): 579 tests, 573 passed, 1 failed, 5 to-do. A test in `ascension-access-review` timed out waiting for the kill feed and a sound caption to be on screen together. Both expire within seconds, and a 3 s delay before the test's first look fails it the same way. The test now fills them again when they empty; against a copy of the game whose HUD is not held on screen it still fails.
- On `29e5756`, on the default builds ([run 52246651952](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52246651952)): 579 tests, 570 passed, 4 failed, 5 to-do. A Gun Game start on Haven faced a wall because CI's browser sends a mouse movement of its own when the mouse is taken (the harness now stops it); the replay key listed a camera a bot had placed before the test stopped bot utility; a benchmark run recorded no samples (the game's sample window now stays open until it has frames); and a click in the Benchmark Center passed 30 s (the harness now allows 180 s). See [known issues](KNOWN-ISSUES.md#testing).
- On `295544e`, two runs, both failed on the same test: the default builds ([run 52302456782](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52302456782)), 579 tests, 573 passed, 1 failed, 5 to-do; against the active build ([run 52302462474](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52302462474)), 572 passed, 2 failed, 5 to-do. Both: a debrief test expected the attackers to plant against a blinded squad, whose utility can still wipe them; the test now switches utility off. The second also: a model-building step 0.2 ms over its limit on a slow runner. See [known issues](KNOWN-ISSUES.md#testing).
- On `63c5ed2`, two runs: the default builds ([run 52349287328](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52349287328)), 579 tests, 574 passed, none failed, 5 to-do; against the active build ([run 52349277056](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52349277056)), 573 passed, 1 failed, 5 to-do. The Deathmatch bot-facing test's own search picked a spot where one bot could not see the other; the test now makes the duel's check. `bc66e85` after it keeps a watcher's clicks and keys out of the match.
- On `555c808`, two runs, both failed: the default builds ([run 52426708351](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52426708351)), 580 tests, 573 passed, 2 failed, 5 to-do; against the active build ([run 52426701510](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52426701510)), 573 passed, 2 ran past their time limits, 5 to-do. All four were traced to the tests, which are now fixed; see [known issues](KNOWN-ISSUES.md#testing).
- On `107b663`, two runs, both failed one test: the default builds ([run 52483151282](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52483151282)) and against the active build ([run 52483145138](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52483145138)), each 580 tests, 574 passed, 1 failed, 5 to-do; see [known issues](KNOWN-ISSUES.md#testing).
- On `76ae63c`, two runs, both passed: the default builds ([run 52575964667](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52575964667)) and against the active build ([run 52575960329](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52575960329)), each 580 tests, 575 passed, none failed, 5 to-do. In the second, GitHub shut one shard's runner down with no test failed, and that job passed when run again. These are the first runs of the game file as it is now (since `bc66e85`) with no failure.
- On `25d7bae`, which adds only records, the default builds ([run 52603915306](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52603915306)) failed 1 test: an A press on a career result that the game dropped, since fixed; see [known issues](KNOWN-ISSUES.md#testing). Runs made after this record are listed in [pull request #47](https://github.com/1-iPhone-ai/Valorant-Game/pull/47).

Other runs have had failures: squad bot and test faults since corrected, and these, seen once each. No cause is known for that `char-detail` check, `ascension-cosmetics` training drills finding no live round, `ascension-calls` waiting a minute for a play that did not go, a click in the custom game editor passing 30 seconds, or that model-building limit. Gun Game on Bind opening with a wall in front of you (on `16f5829`, [run 52166047577](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52166047577)) had the same message as the Haven case above, so the browser's mouse movement is its likely cause, not shown. A High Fidelity creature not being drawn has a likely cause, a slow frame, not confirmed. See [known issues](KNOWN-ISSUES.md#testing).

Each shard's limit is 150 minutes, raised from 120 after one took 109; the longest since took 117.

### The whole story, played by controller

`ascension-story` plays the whole sequence from a new profile by scripted controller: a trial, a split called with an
acknowledgement and then a refusal, a changed call, a lost round, the debrief and its practice, the rematch against
opponents who have adjusted, using that adjustment, closing and reopening the browser, and a quick match. It passed in
both CI runs on `126b4d2` ([run 52112253358](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52112253358), [run 52112253330](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52112253330));
its refusal check was changed afterwards (`99b63b6`), and it passed in CI runs 52166046028 and 52169170395. It forces
the career's seed, the waits, and the teammates' flash charges and credits (to get the refusal); in the B attack rounds
of the first match and the first round of the rematch nobody can be hurt until the spike is down, and the player is
moved onto the site to plant; it also forces how rounds end, the rematch's match seed and the quick match's score. So it
shows that the sequence works, not that it is fun or fair, or that a player would find the weakness. No person has
played it.

Next steps are in the [roadmap](ROADMAP.md); open problems in [known issues](KNOWN-ISSUES.md#ascension-in-development).

## Not on this branch

V2.9, V2.9.1 and V2.9.2 (hardware optimization, computer profiles, Deep PC Optimization, Graphics Intelligence) are on `graphics`. They have no tests or reports in the repository and have not been reviewed. Bringing them into main needs explicit approval ([integration](../../development/integration.md)).
