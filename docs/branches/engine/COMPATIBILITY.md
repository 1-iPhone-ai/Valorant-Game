# Feature compatibility: reference game and APEXIS

One system of the reference game has moved onto APEXIS code: its hit tests against the map (milestone 1.9). Everything else still runs on Three.js, and the APEXIS drill is a separate, original game. "Own version" means APEXIS has the capability but it does not reproduce the reference's behaviour or numbers.

## Moved onto APEXIS code

### Hit tests against the map

Shots, melee, beams, ability placement, camera and sight checks all ask the game's shot index which map pieces a ray meets.

| | |
|---|---|
| Before | Three.js `Mesh.raycast` on each piece's box or 8-, 16- or 32-sided cylinder proxy, then a box-entry fallback for rays that slip between a face's two triangles |
| After | `apexis/src/physics/unitrays.js`, slab and prism tests without triangles, copied into the game by `node apexis/embed.js` |
| Behaviour | none intended. Hits, their order and normals match on the rays tested |
| Still answered by Three.js | rays that rounding decides (grazes, edges, face diagonals, cap spokes, starting on or running along or nearly along a surface), hits within 0.001 of another hit (pieces that share a face, or an enemy or target standing in one), rays whose direction is not of length one (some ability and bot sight checks), and pieces outside the map list with their own geometry (Lotus doors, breakable wall, ice wall) |
| Switch | on by default; `window.APEXIS_HITS = false` in the browser console goes back to Three.js |
| Rollback | switch it off, or revert the commit that turned it on (leaving it in the game, off) |

Evidence:

- `tests/apexis-migration.test.js`: unit shapes against Three.js on random rays and on rays built to touch edges, diagonals and faces; the game carries the source unchanged; and in the game, 6,000 rays a map on all seven maps, a quarter aimed into shared faces and some of odd length, give the same hits in the same order. Deliberately broken copies fail it.
- An adversarial review ran about two and a half million rays against Three.js r128 with the game's own shot-index code. It found two differences, both fixed: ties on shared faces could give a shot another surface, and one drone could lose sight of a target through a drum.
- The existing suites that touch shooting, sight and abilities give the same results with the switch on as the untouched game ([known issues](KNOWN-ISSUES.md)).
- Speed: see [benchmarks](BENCHMARKS.md).

| Feature | Reference (V2.8.1) | APEXIS today | Migration status |
|---|---|---|---|
| Offline from one file | needs Three.js from a CDN | yes | — |
| Simulation | 60 Hz movement; shots, reloads and some timers outside the tick | 60 Hz; everything in the tick | own version |
| Movement | hand-written, units about 10× human scale, mantle, slide, abilities | walk, run, crouch, jump, stairs, ramps | own version; no mantle, slide or abilities |
| Hit tests against the map | Three.js triangle tests in the shot index | grid colliders in the drill; unit box and prism tests in the reference game | **moved**, with a switch back (above) |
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
