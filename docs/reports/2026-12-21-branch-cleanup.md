# Branch cleanup recommendations, 2026-12-21

**Nothing has been deleted.** Deleting any of these needs the owner's approval.

Checked for each branch: commits ahead of `main`, and whether merging it into `main` would change any file (this also catches squash merges).

| Branch | Tip | Ahead of main | Merging changes | Pull request | Classification |
|---|---|---|---|---|---|
| `claude/brave-bohr-xhefb9` | `3ac7e1c` | 0 | nothing | #40 (and earlier) | Fully merged: safe to delete |
| `claude/charming-fermi-f03ue2` | `8cb7bcb` | 0 | nothing | #42 | Fully merged: safe to delete |
| `claude/compassionate-fermat-n48veh` | `4e31a5d` | 0 | nothing | #4 to #22 | Fully merged: safe to delete |
| `claude/cool-lovelace-9j0v4h` | `214bf50` | 1 | nothing | #46, squash-merged | Fully merged: safe to delete |
| `claude/festive-cori-fp0xev` | `ff581eb` | 0 | nothing | #24 | Fully merged: safe to delete |
| `claude/map-detail-brightness-fix` | `0dec33f` | 0 | nothing | #25 | Fully merged: safe to delete |
| `claude/v1.7-gameplay-fixes` | `eeb36bc` | 0 | nothing | #2, #3 | Fully merged: safe to delete |
| `claude/vibrant-shannon-4uc4qo` | `5527e9a` | 0 | nothing | #23 | Fully merged: safe to delete |
| `claude/blissful-fermi-nub31x` | this work | 0 once merged | nothing | none | Active: delete after the reorganization is accepted |

None is superseded with unique work, and none needs manual review. Pull request heads stay reachable on GitHub (`refs/pull/N/head`) after a branch is deleted.

Recommended, if approved:

```bash
git push origin --delete claude/brave-bohr-xhefb9 claude/charming-fermi-f03ue2 claude/compassionate-fermat-n48veh claude/cool-lovelace-9j0v4h claude/festive-cori-fp0xev claude/map-detail-brightness-fix claude/v1.7-gameplay-fixes claude/vibrant-shannon-4uc4qo
```

Also worth turning on in the repository settings: automatic deletion of merged pull request branches, and protection of `main`, `graphics` and `engine` against force pushes and deletion (none are protected today).
