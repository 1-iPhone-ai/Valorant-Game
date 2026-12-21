# Valorant-Game

A single-file browser FPS built on Three.js r128.

## Play

Open [`game/valorant-fps.html`](game/valorant-fps.html) in a desktop browser. It is the whole game; the only thing it downloads is Three.js from cdnjs.

- **Keyboard and mouse:** press **P** in game for settings and keybinds.
- **Controller (PS4 / PS5 / Xbox):** connect it and press any button. The full layout is in **Settings → Controls → Controller**.

## Branches

| Branch | For | Versions |
|---|---|---|
| `main` | The stable game | `vX.Y.Z` |
| `graphics` | Graphics and performance work | `graphics-vX.Y.Z` |
| `engine` | A custom engine to replace Three.js (not started) | `engine-vX.Y.Z` |

Each branch keeps its own status, roadmap, known issues and benchmarks in `docs/branches/<branch>/`. See [branch architecture](docs/architecture/branches.md).

## Layout

```
game/valorant-fps.html   the active build
archive/versions/        every earlier build, unchanged (V1 to V2.8.1)
docs/                    architecture, development guides, reports, per-branch notes
tests/                   headless browser tests and tools
.github/workflows/       CI
AGENTS.md, CLAUDE.md     instructions for AI coding agents
CHANGELOG.md             mainline release history
```

## Develop

- [Workflow and commits](docs/development/workflow.md)
- [Testing](docs/development/testing.md)
- [Versioning](docs/development/versioning.md)
- [Integration between branches](docs/development/integration.md)
- [Rollback](docs/development/rollback.md)
- [Benchmarking](docs/development/benchmarking.md)
