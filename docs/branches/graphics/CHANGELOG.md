# Graphics branch: changelog

## graphics-v1.0.1

- Fixed a one-off hitch in Ultra Realism at the first visible effect, introduced in V2.9.3. Warm-up now draws the soft-particle pass even while it is empty, so its shaders are ready; `softSkip` still skips the empty pass during play.

The game still shows "V2.9.3" on screen.

## graphics-v1.0.0: build V2.9.3

Starting point: main V2.8.1 plus the four builds that existed only outside the repository, committed in order.

- **V2.9.3:** six new Ultra Realism rendering paths (`aoSparse`, `aoPack`, `msaaResolve`, `softSkip`, `nearHw`, `lumQuery`), each with a capability check, a fallback, counters and a page-address switch. Saved engine choices are now reused only for the game version that measured them. The build's own comments report that `aoPack` and `nearHw` change a small share of pixels very slightly, and give timings from one Apple M5 computer; neither was re-measured here.

- **V2.9.2:** engine execution paths (switchable shader and CPU paths), Deep PC Optimization with measured A/B probes, Graphics Intelligence across tiers, evidence dashboard and export.
- **V2.9.1:** Hardware Optimization Center; My Computers and Performance Dashboard; floor-reflection and light GPU optimizations.
- **V2.9 (unfinished snapshot):** matrix-update optimization, anisotropic texture filtering and floor reflection settings, benchmark and rollback changes.

These summaries come from comments and page titles in the files; no release notes accompanied the builds.
