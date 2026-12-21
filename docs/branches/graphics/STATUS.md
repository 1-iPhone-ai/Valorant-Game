# Graphics branch: status

| | |
|---|---|
| Purpose | Graphics fidelity and rendering performance |
| Current version | **graphics-v1.0.0, provisional** (not tagged) |
| Active build | `game/valorant-fps.html`, the V2.9.2 build |
| SHA-256 | `c7820187ba47b97f03a1c1fb867e6ff7970d3554d4d1095286062ccad3cdfef9` |
| Baseline commit | `683422bab020e1f5375e117beddab8fc399bb8e9` (`checkpoint/graphics-v2.9.2`) |
| Branched from main at | `ec49d0d5507a869ed224604dffe39d8f0691e01c` (game content V2.8.1, `6fd1cd7`) |
| Last main commit reviewed | `ec49d0d5507a869ed224604dffe39d8f0691e01c` |

## Open decision: V2.9.3

The intended foundation was **V2.9.3**. No V2.9.3 was found in GitHub, in the owner's cloud storage, or in the sessions that could be read; the owner's computer could not be connected. V2.9.2 is the newest build that could be verified, so it is used provisionally and `graphics-v1.0.0` has **not** been tagged.

- If a V2.9.3 exists: check that it descends from V2.9.2, commit it on top as `game/valorant-fps.html`, update this file, then tag `graphics-v1.0.0`. No history needs rewriting.
- If it does not: confirm V2.9.2, then tag `graphics-v1.0.0` on the branch tip.

## Before building on this baseline

The V2.9 line has no tests or reports here. What has been checked is listed in [verification](../../reports/2026-12-21-verification.md).
