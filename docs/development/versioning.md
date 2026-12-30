# Versioning

Each permanent branch has its own numbers, tags and changelog.

| Branch | Tag | Changelog | Next |
|---|---|---|---|
| `main` | `vX.Y.Z` | `CHANGELOG.md` | `v2.8.2` for fixes, `v2.10.0` for features; `v3.0.0` proposed (below) |
| `graphics` | `graphics-vX.Y.Z` | `docs/branches/graphics/CHANGELOG.md` | see that branch's status |
| `engine` | `engine-vX.Y.Z` | `docs/branches/engine/CHANGELOG.md` | `engine-v1.0.0` is the baseline |

**Why main skips 2.9:** V2.9 to V2.9.3 already name builds on the graphics line. `v2.9.x` is kept for the case where that work is approved into main; other mainline features start at 2.10.

## Proposed major release: V3.0 Ascension

**Proposed, not shipped.** Nothing is tagged or released, and the game still shows V2.8.1. "V3.0 Ascension" is the name of a gameplay expansion in development on `work/main/ascension` ([architecture](../architecture/ascension.md), [status](../branches/main/STATUS.md)).

The proposal is to release it on `main` as `v3.0.0` instead of the next feature number, `v2.10.0`, because of its size: a career with its own saves, a squad playbook, match replay and coaching, training, new modes, controller and accessibility work. `v2.9.x` stays reserved for the graphics line either way. The owner decides; until then changelog entries stay marked as unreleased.

Before it could be released: the steps below (none of the version, tag or `STATUS.md` release steps has been done), and the owner's decisions listed in the [roadmap](../branches/main/ROADMAP.md).

## Releasing

1. Make sure the branch's tests pass or every failure is written down in `KNOWN-ISSUES.md`.
2. Update the version shown in the game (page title, loading screen, menu) if the game changed.
3. Add the changelog entry and update `STATUS.md`: version, commit, SHA-256 of `game/valorant-fps.html`.
4. Tag the commit and push the tag: `git tag -a <tag> -m "<summary>"`, then `git push origin <tag>`.

Never move, reuse or delete a published tag. A bad release gets a new, higher number.

`graphics` and `engine` numbers are branch release numbers. The label inside the game file is a separate thing: the graphics baseline, for example, shows "V2.9.3" on screen while the branch release is 1.0.0.

## Tags from before this scheme

These tags, and the checkpoint tags, are **not on GitHub yet**: run [the tag script](../reports/2026-12-21-create-tags.sh) once from a clone with push access. Delete this paragraph afterwards.

Tags `v1.5.0` to `v2.8.1` were made in December 2026 for existing commits, where each build reached its final form. In those commits the builds sit in the repository root under their `(Vx)` names. V2.5.1, V2.6, V2.6.1, V2.7.1 and V2.7.2 have no tag because they were never committed; they are in `archive/versions/`.
