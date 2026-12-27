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
| Build | `game/valorant-fps.html` as of `16f5829`, SHA-256 `b14e13e95a6b431af68eeed12483a849dcc42b884c27c9c68296b650986912db` |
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

Latest complete CI runs, both on builds just before the head's squad bot code:

- Against the active build, on `56c86a4` ([run 52138704778](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52138704778)): 572 of 577 passed, none failed, 5 are to-do placeholders.
- On the pull request's default builds, on `f0a8e3f` ([run 52158972905](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52158972905)): 572 of 578 passed, 1 failed, 5 to-do. A High Fidelity ability was never drawn (it passed on rerun locally).

Since `f0a8e3f` a review of the squad bot change led to three fixes: a bot waiting at an ability wall now follows a new order or a dropped wall at once, and a held-up spike carrier pushes past after about 3 s again. The review, squad AI, map, mechanics and smoke tests (72) pass locally on that code.

Earlier runs had other failures: squad bot and test faults since corrected, and three whose cause is not known (`ascension-cosmetics` training drills found no live round, the Quick benchmark's reference run recorded no samples on a slow runner, and `ascension-calls` waited a minute for a play that did not go). See [known issues](KNOWN-ISSUES.md#testing).

The longest shard has taken 109 minutes, so each shard's limit is now 150. The pull request's description records the runs made since.

### The whole story, played by controller

`ascension-story` plays the whole sequence from a new profile by scripted controller: a trial, a split called with an
acknowledgement and then a refusal, a changed call, a lost round, the debrief and its practice, the rematch against
opponents who have adjusted, using that adjustment, closing and reopening the browser, and a quick match. It passed in
both CI runs on `126b4d2` ([run 52112253358](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52112253358), [run 52112253330](https://github.com/1-iPhone-ai/Valorant-Game/actions/runs/52112253330));
its refusal check was changed afterwards (`99b63b6`) and passed locally. It forces
the career's seed, the waits, and the teammates' flash charges and credits (to get the refusal); in the B attack rounds
of the first match and the first round of the rematch nobody can be hurt until the spike is down, and the player is
moved onto the site to plant; it also forces how rounds end, the rematch's match seed and the quick match's score. So it
shows that the sequence works, not that it is fun or fair, or that a player would find the weakness. No person has
played it.

Next steps are in the [roadmap](ROADMAP.md); open problems in [known issues](KNOWN-ISSUES.md#ascension-in-development).

## Not on this branch

V2.9, V2.9.1 and V2.9.2 (hardware optimization, computer profiles, Deep PC Optimization, Graphics Intelligence) are on `graphics`. They have no tests or reports in the repository and have not been reviewed. Bringing them into main needs explicit approval ([integration](../../development/integration.md)).
