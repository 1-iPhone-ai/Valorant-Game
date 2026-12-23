# Graphics branch: known issues

- **Ultra Realism: one-off hitch at the first visible effect (new in V2.9.3).** The soft-particle shader is no longer compiled during warm-up, so it compiles during play. Cause: the `softSkip` path also skips that pass while warming up; with `?softskip=0` the problem goes away. Found by `tests/ultra.test.js` (`stalls` is 1, expected 0). Not fixed: the build is committed as supplied.
- `tests/ultra.test.js` also fails its 250 ms tier-switch time limit in software rendering, on both V2.9.2 (586 ms) and V2.9.3 (695 ms). The test stops there, so raise the limit in a local copy to reach its later checks.
- No tests cover what V2.9 to V2.9.3 added.
- No reports or benchmark data for V2.9 to V2.9.3 are in the repository; the build scripts and patch sources used for V2.9 stayed on the owner's computer.
- The V2.9 import (`checkpoint/graphics-v2.9-wip`) is unfinished; do not use it as a baseline.
- On screen the game says V2.9.3; branch release numbers are separate.
- The [main branch known issues](../main/KNOWN-ISSUES.md) apply too.
