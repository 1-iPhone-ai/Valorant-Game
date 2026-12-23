# Permanent branch architecture

```
main      ──● 6fd1cd7 (V2.8.1) ──● reorganization ──► stable releases vX.Y.Z
                                   │
graphics                           ├──● V2.9 ──● V2.9.1 ──● V2.9.2 ──● V2.9.3 ──► graphics-vX.Y.Z
                                   │
engine                             └──► engine-vX.Y.Z   (no engine code yet)
```

| Branch | Active build at creation | Starting point |
|---|---|---|
| `main` | V2.8.1 | the last mainline build that was merged and run by CI |
| `graphics` | V2.9.3 | the intended graphics foundation, supplied by the owner |
| `engine` | V2.8.1 | the same verified build as main, used as the behaviour to reproduce |

Exact commits are in each branch's `docs/branches/<branch>/STATUS.md`.

## Dependencies between branches

- `graphics` depends on `main` V2.8.1: V2.9 to V2.9.3 are successive edits of that file.
- `engine` depends on `main` V2.8.1 as a reference for gameplay and visuals only. No code depends on it yet.
- `graphics` and `engine` do not depend on each other and are never merged into each other.
- Shared files (agent instructions, `docs/architecture/`, `docs/development/`, CI, test harness, archive) are changed on `main` first and then cherry-picked, so they stay identical.
- Branch-specific documents have their own paths under `docs/branches/`, so integration does not collide on them.

See [integration](../development/integration.md) for how changes move between branches.
