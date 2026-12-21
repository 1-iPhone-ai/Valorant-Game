# Reorganization and verification, 2026-12-21

What changed, what was checked, what was not, and what is still open. The state before is in the [repository audit](2026-12-21-repository-audit.md).

## Baselines

| Branch | Baseline commit | Game build | SHA-256 of `game/valorant-fps.html` |
|---|---|---|---|
| `main` | `6fd1cd719412747579cce7ef0be693715498aab4` (`v2.8.1`) | V2.8.1 | `68f1383c0e22722279d4fb0e230ffbdfdd113810edd97290eea3b40227d5ef57` |
| `graphics` | `683422bab020e1f5375e117beddab8fc399bb8e9` (`checkpoint/graphics-v2.9.2`) | V2.9.2, **provisional** | `c7820187ba47b97f03a1c1fb867e6ff7970d3554d4d1095286062ccad3cdfef9` |
| `engine` | `c71bcab759cb676bee954f537c1ca15f85e37189` (`engine-v1.0.0`) | V2.8.1, no engine code | `68f1383c0e22722279d4fb0e230ffbdfdd113810edd97290eea3b40227d5ef57` |

`graphics` was meant to start from V2.9.3. None was found, so V2.9.2 is used and `graphics-v1.0.0` is not tagged ([why](2026-12-21-repository-audit.md#the-v29-line)).

## Structure

| Before | After |
|---|---|
| 22 builds in the repository root | `archive/versions/`: those 22 plus 5 recovered builds, and `SHA256SUMS` |
| no fixed name for the current build | `game/valorant-fps.html` on every branch |
| `README.md`, 55 KB, mostly test notes | short `README.md`; test notes in `docs/development/testing.md` |
| reports loose in `docs/` | `docs/reports/`, with an index |
| no agent instructions, changelog or ignore file | `AGENTS.md`, `CLAUDE.md`, `CHANGELOG.md`, `.gitignore`, `.gitattributes` |
| | `docs/architecture/`, `development/`, `performance/`, `benchmarks/`, `branches/<branch>/` |

Development tools stay in `tests/tools/` because they share the test dependencies; a separate `tools/` folder would have meant a second install.

## Every modification

| Change | Where |
|---|---|
| 22 builds moved, contents and names unchanged | `archive/versions/` |
| Active build added as a byte copy of V2.8.1 | `game/valorant-fps.html` |
| V2.5.1, V2.6, V2.6.1, V2.7.1, V2.7.2 added | `archive/versions/` |
| Paths updated for the move; the smoke test reads the version from the page title when the filename has none | `tests/`, `tests/tools/`, `tests/package.json` (description only) |
| Documentation added or reorganized | root and `docs/` |
| CI runs on all three branches, checks the archive hashes, smoke-tests the active build, and can be started with a chosen build | `.github/workflows/tests.yml` |
| Branches `graphics` and `engine` created from `ec49d0d` | |
| V2.9, V2.9.1, V2.9.2 committed in order, then branch documents | `graphics` |
| Branch documents | `engine` |
| Tags prepared, not yet pushed | see below |

No gameplay or graphics code was written or edited. Nothing was deleted, no history was rewritten, no branch was force-pushed, and no pull request was opened.

### Tags

**Not on GitHub yet.** The session could push branches, but tag pushes were refused (HTTP 403). Publish them once from a clone with push access:

```bash
git fetch origin && git show origin/main:docs/reports/2026-12-21-create-tags.sh | bash
```

- Historical releases on existing commits: `v1.5.0`, `v1.7.0`, `v1.8.1`, `v1.9.0`, `v1.9.1`, `v2.0.0`, `v2.1.0`, `v2.2.0`, `v2.3.0`, `v2.4.0`, `v2.4.1`, `v2.5.0`, `v2.7.0`, `v2.7.3`, `v2.8.0`, `v2.8.1`
- Checkpoints: `checkpoint/pre-reorg-2026-12-21`, `checkpoint/graphics-v2.9-wip`, `checkpoint/graphics-v2.9.1`, `checkpoint/graphics-v2.9.2`
- Branch baseline: `engine-v1.0.0`

## Verification

### Completed

Run locally in headless Chromium with software rendering:

| Check | Result |
|---|---|
| The 22 builds that were moved, hashed before and after | 22 of 22 identical |
| `archive/versions/SHA256SUMS` | 27 of 27 match |
| Boot: page loads, draws and keeps rendering with no page or console errors | 31 of 31: the main active build, all 27 archived builds, V2.9, V2.9.1, V2.9.2 |
| Static and tool tests (`v23-static`, `hitch-tool`, `bench-tool`, `matrix-tool`, `botsheet-tool`) | 56 of 56 pass |
| Tests that load builds by path (`smoke`, `v281-agpe`, `anim`, `audio-pad`) | 22 of 22 pass |
| `smoke` with `GAME_FILE=game/valorant-fps.html` on `main`, `graphics` and `engine` | 3 of 3 pass on each |

One test failed during the work: `hitch-tool` expected a build's old path. Its expected pattern was updated for the move.

The full regression suite was not run locally; CI ran it.

### CI after the reorganization

The smoke test of each branch's active build passed on all three. The 16 test shards use the same test files and archived builds on every branch, so they do **not** test V2.9.2, and differences between the three runs do not come from the branches.

| Branch and commit | Failed tests | New compared with `6fd1cd7` |
|---|---|---|
| `main`, `1df7af1` | `v281-agpe`: quick full benchmark; cancel and context loss | none |
| `graphics`, `f62a55a` | `v281-agpe`: all three below; PlayStation pad (holding L2 did not aim) | PlayStation pad |
| `engine`, `a472b00` | `v281-agpe`: all three below; `viewmodel`; first-person `gate` | `gate`, which had failed on an earlier `main` push |

Before the change, `6fd1cd7` failed `viewmodel` and three `v281-agpe` tests (GPU tests, quick full benchmark, cancel and context loss). The PlayStation pad test passed on `main` and `engine`, so it is probably intermittent; it was not re-run.

### Not tested

- Play by a person, on any branch.
- Real GPUs, frame rates, controllers, audio output, and browsers other than headless Chromium.
- The full regression suite against the new features of V2.9 to V2.9.2: it has no tests for them.
- Whether V2.9.x is complete and works as its author intended: no report for it was available.

## Outstanding issues

1. **Tags are not published** (see [Tags](#tags)).
2. **V2.9.3.** If it exists on the development computer, add it on top of `graphics`; if not, confirm V2.9.2 and tag `graphics-v1.0.0`.
3. **CI was already failing** before this work ([known issues](../branches/main/KNOWN-ISSUES.md)).
4. **Most tests run older builds by default.** Moving the default to the active build will expose differences that need triage one by one.
5. **Eight merged `claude/*` branches** can be deleted once approved ([cleanup](2026-12-21-branch-cleanup.md)).
6. **No branch protection.** Protect `main`, `graphics` and `engine` against force pushes and deletion.
7. **The repository is public**, so the five recovered builds and the V2.9 line are now public too.

## Recommendations, in order

1. Publish the tags and settle V2.9.3.
2. Fix the failing tests on `main`, then make the active build the default test target.
3. Turn on branch protection.
4. Record a real-hardware benchmark for V2.8.1 and V2.9.2 before any graphics or engine change.
