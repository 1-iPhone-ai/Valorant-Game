# Engine branch: known issues

## APEXIS drill: not verified

- **No physical controller has been used.** All gamepad results come from a simulated DualSense in the tests. Stick feel, default sensitivity, trigger thresholds, vibration and back buttons are untested on hardware.
- **No real GPU has been used.** Rendering was checked with software rendering (SwiftShader) in headless Chromium. Frame rates, frame pacing and input-to-display latency are unknown.
- Firefox and Safari are untested.
- Sound has not been listened to; tests only check that sounds are started.

## APEXIS: limitations

- WebGL 2 is needed: it is the default and the fallback. Without it the page shows a diagnostic and stops, unless WebGPU was asked for and works.
- WebGPU has only run on a software adapter (SwiftShader) in headless Chromium, where it is many times slower than WebGL 2 on the same machine. That says nothing about real GPUs; nobody has run it on one.
- GPU times need timestamp queries (WebGPU) or `EXT_disjoint_timer_query_webgl2` (WebGL 2), which some browsers do not expose. Without them a display slower than the calibration target leaves the result undecided.
- Calibration has only run in software rendering. Its thresholds are untuned, and its scripted walk is lighter than a busy fight.
- The JavaScript heap figure exists only in Chromium-based browsers, and is approximate.
- Replays are promised only for the same build and JavaScript engine.
- Back buttons work only where the browser exposes them as buttons, or where the device maps them to standard buttons.
- Browsers give `file://` pages limited storage. Where it is blocked, settings and best score last only until the page is closed. Headless Chromium loses `file://` storage on reload unless it has an on-disk profile.
- Both arenas share one weapon. Cover Fire has one opponent.
- Night Yard's sight, hearing, light and timings have not been tuned by a person playing it.
- A sentry taken down at the edge of the dock or the top of the steps can still lie partly over the drop when every way of falling would leave some of it there.
- Lamps cast no shadows, so a lamp lights through walls, in the picture and for the sentries.
- Drums slide but do not tip over or stack, and are the only loose objects. Sentries do not take cover or flank.
- Drums pushed into a corner can box the player in until they jump out or push a free one aside.
- In a fall backward, an elbow can be flattened into the floor (both arenas).
- In very small windows parts of the HUD overlap: a message can cover the reload prompt below about 420 px tall, and the health and ammo plates meet below about 360 px wide.
- Only the sentries place their feet on steps; the Cover Fire opponent keeps its earlier pose.
- A press older than 200 ms when it is simulated is dropped, so below about 5 frames per second some presses are lost.
- The opponent cannot see a few places from which its head can be shot: about 2% of them from the decks and 6% behind the north barrier.
- The test that restarts the browser waits for Chromium to write storage to disk. On a loaded machine that can take over a minute and fail; it passes when run alone.
- The longest play session run so far is 20 minutes in software rendering (`node tests/tools/apexis-soak.js`): 53 rounds with restarts and arena switches. Longer sessions and real hardware are untested.

## APEXIS Studio: limitations

- Only tested in headless Chromium with software rendering; Firefox, Safari and a real GPU are untried, and browsers differ in what storage a page opened from disk may use.
- Projects live in the browser's storage, a few megabytes. Imported images fill it quickly; earlier saves are dropped first, and if a project still does not fit, the console says so: export it to a file.
- Two Studio tabs open on one project overwrite each other's drafts and saves; the earlier save is kept in the history.
- The view has no scale handle (sizes are typed in the inspector) and turns things only about the vertical.
- Exported games have one weapon, targets that walk but do not shoot back, and no scripting.
- Terrain, material and shader graphs, animation timelines, particles, audio zones, navigation, interface design and visual scripting editors are not started (milestone 3.0).

## Reference game

- No real-hardware performance baseline has been recorded.
- With `GAME_FILE` pointing at the active build, 37 tests fail on the untouched game in the cloud container used here (headless software rendering, a Chromium other than the one `tests/` pins), and fail the same way with the engine hit tests on. Causes not investigated: `bot-motion` (6), `v23-static` (5), `bot-mechanics` (4), `audio-identity` and `match` (3 each), `bind-haven`, `cast`, `icebox-lotus` and `split-skyline` (2 each), and one each in `arena-polish`, `ascent`, `bot-identity`, `fp-identity`, `gunplay`, `replay-identity`, `showroom` and `weapon-anims`.
- Of twenty further suites run for the enemy and target hit tests, ten also fail tests on the untouched game in that container, with the same names on both builds (18 tests: `anim` 5, `ranked` and `v25-ai` 3 each, and one each in `agent-roster`, `bot-anim`, `bot-identity-medium`, `replay`, `ultra`, `v28-agpe` and `v281-agpe`). Causes not investigated.
- `v281-agpe.test.js` has one failing test on this branch, as on main; see the [baseline audit](BASELINE-AUDIT.md).
- The [main branch known issues](../main/KNOWN-ISSUES.md) apply too.
