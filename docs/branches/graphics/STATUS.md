# Graphics branch: status

| | |
|---|---|
| Purpose | Graphics fidelity and rendering performance |
| Current version | **graphics-v1.0.0** (tag not on GitHub yet) |
| Active build | `game/valorant-fps.html`, the V2.9.3 build |
| SHA-256 | `2eb9a153cf4f6789ab4b20a9d4e59bf6cb625d8c20427ebcd112ed4a78eed5c6` |
| Baseline commit | `80c207c7de13e8e4abf99400ce5e08159d73844e` (`checkpoint/graphics-v2.9.3`) |
| Branched from main at | `ec49d0d5507a869ed224604dffe39d8f0691e01c` (game content V2.8.1, `6fd1cd7`) |
| Last main commit reviewed | `ec49d0d5507a869ed224604dffe39d8f0691e01c` |

## Where the baseline came from

V2.9.3 is the intended foundation. The owner supplied it on 2026-12-23. It is a direct edit of V2.9.2 (662 lines added, 90 changed or removed) and was committed on top of it.

## Before building on this baseline

V2.9.3 has one known new bug, a one-off hitch in Ultra Realism ([known issues](KNOWN-ISSUES.md)). The full regression suite has not been run on it.

The V2.9 line has no tests of its own and no reports here. What has been checked is listed in [verification](../../reports/2026-12-21-verification.md).
