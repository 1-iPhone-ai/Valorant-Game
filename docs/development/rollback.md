# Rollback

Prefer adding a commit that undoes the problem. Do not reset or force-push a permanent branch.

## Undo a commit

```bash
git revert <commit>
```

## Put an earlier release back as the active build

Releases made after the reorganization:

```bash
git show v2.8.2:game/valorant-fps.html > game/valorant-fps.html
```

(Use the tag you want; `graphics-v…` and `engine-v…` work the same way.)

Builds up to V2.8.1 are files in the archive:

```bash
cp "archive/versions/(V2.8.1) valorant-fps.html" game/valorant-fps.html
```

Then test, commit and record it in the changelog.

## Checkpoints

Until [the tag script](../reports/2026-12-21-create-tags.sh) has been run, these tags are not on GitHub; the script lists the commit for each.

| Tag | Holds |
|---|---|
| `checkpoint/pre-reorg-2026-12-21` | the repository exactly as it was before the reorganization (`6fd1cd7`) |
| `checkpoint/graphics-v2.9-wip` | graphics branch with the unfinished V2.9 build |
| `checkpoint/graphics-v2.9.1` | graphics branch with V2.9.1 |
| `checkpoint/graphics-v2.9.2` | graphics branch with V2.9.2 |
| `checkpoint/graphics-v2.9.3` | graphics branch with V2.9.3 |

To look around a checkpoint without changing anything: `git switch --detach <tag>`.

Before a risky change, add your own: `git tag -a checkpoint/<branch>-<date>-<topic> -m "<why>"`.
