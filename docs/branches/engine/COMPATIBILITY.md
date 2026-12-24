# Feature compatibility: reference game and APEXIS

Two systems of the reference game have moved onto APEXIS code (milestone 1.9): its hit tests against the map, and against enemies and targets. Everything else still runs on Three.js, and the APEXIS drill is a separate, original game. "Own version" means APEXIS has the capability but it does not reproduce the reference's behaviour or numbers.

## Moved onto APEXIS code

### Hit tests against the map

Shots, melee, beams, ability placement, camera and sight checks all ask the game's shot index which map pieces a ray meets.

| | |
|---|---|
| Before | Three.js `Mesh.raycast` on each piece's box or 8-, 16- or 32-sided cylinder proxy, then a box-entry fallback for rays that slip between a face's two triangles |
| After | `apexis/src/physics/unitrays.js`, slab and prism tests without triangles, copied into the game by `node apexis/embed.js` |
| Behaviour | none intended. Hits, their order and normals match on the rays tested; distances agree to rounding, not to the last bit |
| Still answered by Three.js | rays that rounding decides (grazes, edges, face diagonals, cap spokes, starting on or running along or nearly along a surface; the flatter the ray lies to a face, the wider that margin), hits within 0.001 of another hit (pieces that share a face, or an enemy or target standing in one) or of the end of the ray's reach, rays whose direction is not of length one (some ability and bot sight checks), and pieces outside the map list with their own geometry (Lotus doors, breakable wall, ice wall) |
| Switch | on by default; `window.APEXIS_HITS = false` in the browser console goes back to Three.js |
| Rollback | switch it off, or revert the commit that turned it on (leaving it in the game, off) |

Evidence:

- `tests/apexis-migration.test.js`: unit shapes against Three.js on random rays and on rays built to touch edges, diagonals and faces; the game carries the source unchanged; and in the game, 6,000 rays a map on all seven maps, a quarter aimed into shared faces and some of odd length, give the same hits in the same order. Deliberately broken copies fail it.
- An adversarial review ran about two and a half million rays against Three.js r128 with the game's own shot-index code. It found two differences, both fixed: ties on shared faces could give a shot another surface, and one drone could lose sight of a target through a drum. A later probe aimed at face edges with the ray almost flat to the face found a third, also fixed: within about 0.00001 radians of flat, a ray could hit on one path and miss on the other.
- The existing suites that touch shooting, sight and abilities give the same results with the switch on as the untouched game ([known issues](KNOWN-ISSUES.md)).
- Speed: see [benchmarks](BENCHMARKS.md).

### Hit tests against enemies and targets

Shots, melee, the ability beams, the sniper scope's rangefinder and the benchmark's ray kernel all ask `collectShotIntersections` which enemy and target parts a ray meets.

| | |
|---|---|
| Before | Three.js `Mesh.raycast` on each part's mesh: boxes merged into one mesh for each body part of an enemy; a disc or box with rings or bars for a target |
| After | `apexis/src/physics/meshray.js`: the same tests in the same order with the same arithmetic, copied into the game by `node apexis/embed.js` |
| Behaviour | none intended. Every hit record matches to the last bit on the rays tested, except that the new records carry no texture coordinates, which nothing reads |
| Still done by Three.js | placing the actors (their matrices) and their bounding spheres, and any mesh the code does not take: skinned, instanced, morphed, with several materials or with its own raycast (no enemy or target is one) |
| Switch | on by default; `window.APEXIS_ACTOR_HITS = false` in the browser console goes back to Three.js for enemies and targets, and `window.APEXIS_HITS = false` for every hit test |
| Rollback | switch it off, or revert the commit that turned it on (leaving it in the game, off) |

Evidence:

- `tests/apexis-migration.test.js`: in Node, 60,000 rays against Three.js bit for bit (boxes, merged boxes, rings, discs, spheres; turned, squashed and mirrored; all three face sides); in the game, 2,500 rays in each of twelve setups (every map; wave, range, retake, deathmatch and match; high and low content tiers) with enemies turned, pitched, rolled, rescaled and moving. Deliberately broken copies fail it.
- The older suites that touch shooting, actors and modes (59 of them) fail the same tests with the switch on as on the untouched game, and `tests/tools/same.js` finds no difference between the two builds across game modes and abilities.
- An adversarial review compared the module and the game's wrapper with Three.js r128 on adversarial inputs (odd attribute types and draw ranges, mirrored, sheared, singular and projective matrices, rays along edges): no record differed. It found the tie fault above and gaps in the tests, all fixed.
- Speed: see [benchmarks](BENCHMARKS.md).

| Feature | Reference (V2.8.1) | APEXIS today | Migration status |
|---|---|---|---|
| Offline from one file | needs Three.js from a CDN | yes | — |
| Simulation | 60 Hz movement; shots, reloads and some timers outside the tick | 60 Hz; everything in the tick | own version |
| Movement | hand-written, units about 10× human scale, mantle, slide, abilities | walk, run, crouch, jump, stairs, ramps | own version; no mantle, slide or abilities |
| Hit tests against the map | Three.js triangle tests in the shot index | grid colliders in the drill; unit box and prism tests in the reference game | **moved**, with a switch back (above) |
| Hit tests against enemies and targets | Three.js triangle tests on each body part | hit zones that follow the animation in the drill; the same triangle test, bit for bit, in the reference game | **moved**, with a switch back (above) |
| Weapons | 18 guns, knife, ultimates, wall penetration | one rifle, no penetration | not migrated |
| Hit zones | head, torso, legs boxes | head, chest, hips, limbs that follow the animation | own version |
| Opponents | squads, modes, agent abilities | one sparring unit with cover behaviour; patrolling sentries with sight and hearing | not migrated |
| Maps | several | two original arenas | not migrated |
| Rendering | Three.js r128, several pipelines and tiers | own renderer: WebGL 2 by default, WebGPU by choice; shadows on or off, resolution scale | own version |
| Audio | synthesized, HRTF, reverb | synthesized, HRTF, occlusion, room echo | own version |
| Controller | pad, rebinding, aim assist | pad, rebinding, aim assist, stale-input guards | own version |
| Settings and saves | many keys, IndexedDB career | versioned records for settings, the arena choice and a best score per arena | not migrated; keys do not collide |
| Replay and shot inspector | none | yes | new |
| Touch controls | yes | no | not migrated |
| HUD, menus, career, shop, photo mode | yes | drill HUD and menus only | not migrated |
| Quality settings and benchmark | graphics tiers and a benchmark | profiles, a calibration that recommends one, a frame log with CSV and JSON export | own version; not migrated |
