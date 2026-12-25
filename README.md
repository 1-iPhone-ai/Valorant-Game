# Valorant-Game

A single-file browser FPS built on Three.js r128.

## Play

Open [`game/valorant-fps.html`](game/valorant-fps.html) in a desktop browser. It is the whole game; the only thing it downloads is Three.js from cdnjs.

- **Keyboard and mouse:** press **P** in game for settings and keybinds.
- **Controller (PS4 / PS5 / Xbox):** connect it and press any button. The full layout is in **Settings → Controls → Controller**.

## Ascension (in development)

The active build includes unreleased work toward **V3.0 Ascension**, a project name and a proposed major release. It is not tagged or released, and the game still shows V2.8.1. It is on `work/main/ascension` until merged; open `game/valorant-fps.html` from there the same way, in a desktop browser.

- **QUICK PLAY:** from a fresh start a 5v5 Match with your squad (first to 13); afterwards the mode last picked in MODES.
- **CAREER MODE:** trials, contracts, a named squad, seasons and rivals, saved in this browser.
- **In a squad match:** call plays from the playbook (the backtick key, or hold D-pad right). After a match, MATCH DEBRIEF replays it and lets you practise a round.
- **Elsewhere in the menu:** PLAYBOOK (your own plays) and BROADCAST DESK; under MODES, TRAINING, CUSTOM GAMES, Team Deathmatch, Gun Game, Elimination, 1v1 Duel and Team Retakes; under PROFILE, COLLECTION.

It has been tested only in headless Chromium with software rendering and a simulated controller: no person has played it, and no physical controller, GPU or touch screen was used. See [status](docs/branches/main/STATUS.md), [known issues](docs/branches/main/KNOWN-ISSUES.md) and [demonstrations](docs/reports/ascension-demonstrations.md).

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
