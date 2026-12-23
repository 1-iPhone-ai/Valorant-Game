# Repository audit, 2026-12-21

State before the reorganization, at `6fd1cd719412747579cce7ef0be693715498aab4`.

**Update, 2026-12-23:** V2.9.3 has since been supplied and added to `graphics` ([details](2026-12-21-verification.md#v293-added-2026-12-23)).

## Summary

- GitHub stopped at V2.8.1. **Eight builds existed only outside the repository**, including V2.9, V2.9.1 and V2.9.2.
- **No V2.9.3 was found** in any place that could be searched.
- **CI on `main` had been failing** since V2.8.
- Most of the regression suite tested V2.4, not the latest build.
- No unmerged work on any remote branch.

## Branches, commits, pull requests

- `main` and eight `claude/*` branches. No tags, no releases, no open issues.
- 46 pull requests, all merged; none open or closed unmerged.
- No branch has content that `main` lacks ([details](2026-12-21-branch-cleanup.md)).
- A V2.3 checkpoint bundle (`v23-checkpoint/`, removed from the tree in `1a978c7`) held 11 branches; all 11 tips are in `main`.
- The working clone was shallow. Full history was fetched before any comparison.
- No uncommitted, untracked or stashed work in the cloud checkout.

## Game versions

22 builds were tracked, V1 to V2.8.1, each as a separate file in the root (about 66 MB).

Compared by content with copies in the owner's cloud storage:

| Outside copy | Finding |
|---|---|
| "V2.8.1" | identical to the repository |
| "V2.8" | actually **V2.7.3** (the same misnaming fixed on GitHub in PR #44) |
| "V1.6" | a renamed copy of **V1.5** |
| Several "V1.7" copies | intermediate states already in git history |
| V2.5.1, V2.6, V2.6.1, V2.7.1, V2.7.2 | **not in git**: added to `archive/versions/` |
| V2.9, V2.9.1, V2.9.2 | **not in git**: committed in order on `graphics` |

A scan of the eight added files for email addresses, common key formats and user paths found nothing, and V2.9.2 adds no new external URL over V2.8.1.

### The V2.9 line

| Build | Contents | Note |
|---|---|---|
| V2.9 | rendering optimizations, texture filtering, floor reflection settings, benchmark changes | **unfinished**: no Hardware Optimization Center yet; page title still says V2.8.1 |
| V2.9.1 | the Hardware Optimization Center and My Computers dashboard | completes V2.9 |
| V2.9.2 | engine execution paths, Deep PC Optimization, Graphics Intelligence | newest build found |

Each is an edit of the one before, starting from V2.8.1.

The local session that produced V2.9 kept its patch sources and build script in a temporary folder on the owner's computer. They, and any reports or tests for V2.9 to V2.9.2, are not in the repository and were not available.

## Local and remote differences

The owner's computer could not be connected. The comparison used cloud-storage copies and the transcript of the local V2.9 session, so **files that exist only on that computer have not been seen**, possibly including a V2.9.3.

## Documentation

- `README.md` (55 KB) was mostly test documentation, with release notes only for V2.8 and V2.8.1.
- Nine build reports and pictures in `docs/`. No `CLAUDE.md`, `AGENTS.md`, changelog or `.gitignore` at the root.

## Environment, dependencies, automation

- Game: Three.js r128 from cdnjs; no other external dependency.
- Tests: Node 22, Playwright 1.65.0, three 0.128.0 (`tests/package.json`, locked).
- `.agents/environment.json`: install command for test environments. No secrets.
- CI: `.github/workflows/tests.yml`, 16 shards, on pull requests and pushes to `main`.
- The harness default was `(V2.4) valorant-fps.html`; tools defaulted to V2.2 or V2.3.

### CI before the change

At `6fd1cd7`: 14 shards passed, 2 failed (`viewmodel`; three `v281-agpe` tests). The two pushes to `main` before it also failed. See [known issues](../branches/main/KNOWN-ISSUES.md).

## Duplicate, obsolete, missing

- Duplicates: `(Backup) (V1.8)` is a different, earlier state of V1.8, not an exact copy; it was kept.
- Obsolete: nothing removed. Old builds are tests' fixtures as well as history.
- Missing: the V2.9 line and five intermediate builds (above); tests and reports for them.
