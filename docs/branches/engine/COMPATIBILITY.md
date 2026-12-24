# Feature compatibility: reference game and APEXIS

Nothing has been migrated yet. The reference game still runs entirely on Three.js, and the APEXIS drill is a separate, original game. This table is the starting point for milestone 1.9. "Own version" means APEXIS has the capability but it does not reproduce the reference's behaviour or numbers.

| Feature | Reference (V2.8.1) | APEXIS today | Migration status |
|---|---|---|---|
| Offline from one file | needs Three.js from a CDN | yes | — |
| Simulation | 60 Hz movement; shots, reloads and some timers outside the tick | 60 Hz; everything in the tick | own version |
| Movement | hand-written, units about 10× human scale, mantle, slide, abilities | walk, run, crouch, jump, stairs, ramps | own version; no mantle, slide or abilities |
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
