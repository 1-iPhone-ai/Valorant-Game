# Cross-branch integration

Nothing merges between permanent branches automatically, and whole permanent branches are never merged into each other. Changes move as selected commits.

## Main into graphics or engine

For fixes and improvements the experimental branch can use.

```bash
git switch -c work/graphics/sync-<version> graphics
```

```bash
git cherry-pick -x <commit>
```

Test, then open a pull request into `graphics` (or `engine`). `-x` records where the commit came from. Both sides edit one large file, so take small commits, in order, and resolve conflicts by reading both changes, never by taking one whole file.

**Review at every main release:** for each commit since the last review, take it, skip it with a reason, or defer it. Record the result and the last main commit reviewed in the branch's `STATUS.md`.

## Graphics or engine into main

Requires the user's **explicit approval** for that specific change, before the merge.

1. Branch `work/main/integrate-<topic>` from `main`.
2. Bring over only the approved commits, or reimplement them cleanly if they are tangled.
3. Validate all three, and write the results in the pull request:
   - **Gameplay:** full regression suite with `GAME_FILE=game/valorant-fps.html`, plus play-testing of affected modes.
   - **Graphics:** before and after pictures on every affected map and quality tier.
   - **Performance:** measurements per [benchmarking](benchmarking.md) on real hardware.
4. Merge only after approval, then tag a main release.

A feature that is not ready stays behind a setting that is off by default, or stays on its branch.

## Graphics and engine

Kept independent. An idea may be reimplemented on the other branch; commits are not transferred between them.
