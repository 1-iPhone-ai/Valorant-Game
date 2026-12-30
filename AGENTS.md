# Instructions for AI coding agents

A single-file browser FPS (Three.js r128). The repository has three permanent branches that are developed independently.

## Before changing anything

1. **Identify the branch:** `git branch --show-current`. On a temporary branch, find which permanent branch it started from.
2. **Confirm the objective** and that it belongs on that branch (table below). If it does not, say so and ask before going on.
3. **Read that branch's documents** in `docs/branches/<main|graphics|engine>/`: `STATUS.md` first, then `ROADMAP.md`, `KNOWN-ISSUES.md`, `BENCHMARKS.md`.
4. **Identify the latest verified baseline** from `STATUS.md`, and check the active build still matches the hash it records, or that every later commit explains the difference.
5. **Stay on the branch.** Do not commit to, merge into or push another permanent branch unless the user asks for that integration.

A shallow clone hides history and tags. Run `git fetch --unshallow --tags` before judging what is merged or missing.

## Branches

| Branch | Belongs here | Does not belong | Versions |
|---|---|---|---|
| `main` | Stable game: gameplay, weapons, abilities, agents, maps, modes, animation, audio, UI, controller, bug fixes, approved integrations | Unapproved experimental graphics or engine work | `vX.Y.Z` |
| `graphics` | Lighting, shadows, reflections, materials, textures, environment, VFX, post-processing, quality tiers, rendering optimization, Graphics Intelligence, Deep PC Optimization, hardware-specific performance | Gameplay changes, custom engine work | `graphics-vX.Y.Z` |
| `engine` | Custom renderer and engine: WebGPU and WebGL backends, physics, collision, animation systems, memory, assets, hardware abstraction, threading, profiling, replacing Three.js | Gameplay features, visual features for the Three.js game | `engine-vX.Y.Z` |

The `engine` branch holds no custom engine yet. Its baseline is the Three.js game. Do not describe it as a custom engine.

Temporary branches are fine. Name them `work/<main|graphics|engine>/<topic>` (or `claude/<topic>`), start them from the permanent branch, and open any pull request back into that same branch. Git cannot hold both a branch `graphics` and a branch `graphics/topic`, hence the `work/` prefix.

## Files

| Path | What it is |
|---|---|
| `game/valorant-fps.html` | The active build. Edit this. Same name on every branch. |
| `archive/versions/` | Frozen builds up to V2.8.1. Never edit, rename or delete. Tests load some of them. |
| `tests/`, `tests/tools/` | Regression tests and development tools |
| `docs/` | [`architecture/`](docs/architecture/), [`development/`](docs/development/), `performance/`, `benchmarks/`, `reports/`, `branches/` |

- The game must stay **one standalone HTML file**. Do not split it or add a build step the player needs.
- Do not add version numbers to the active filename and do not create new `(Vx)` copies. Releases are Git tags.
- Do not add dependencies unless the task needs one and the user agrees.

## Testing, benchmarking, documentation

- Test the **active build**. `tests/harness.js` loads `game/valorant-fps.html` unless `GAME_FILE` says otherwise; a few files pin an archived build on purpose. See [testing](docs/development/testing.md).
- Report what ran, what failed and what was not tested. Never call something verified that was not run.
- Performance claims need measurements recorded as in [benchmarking](docs/development/benchmarking.md). Headless software rendering says nothing about frame rates on real hardware.
- Each change updates the branch's changelog (`CHANGELOG.md` on main, `docs/branches/<branch>/CHANGELOG.md` elsewhere) and, when they change, its status and known issues.

## Versions, commits, rollback, integration

- [Versioning](docs/development/versioning.md)
- [Workflow and commit conventions](docs/development/workflow.md)
- [Rollback](docs/development/rollback.md)
- [Cross-branch integration](docs/development/integration.md)

Never rewrite published history, force-push, move or reuse a tag, or delete a branch or historical build without the user's explicit approval.
