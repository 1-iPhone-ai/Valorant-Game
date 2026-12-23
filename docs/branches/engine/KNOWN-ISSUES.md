# Engine branch: known issues

## APEXIS drill: not verified

- **No physical controller has been used.** All gamepad results come from a simulated DualSense in the tests. Stick feel, default sensitivity, trigger thresholds, vibration and back buttons are untested on hardware.
- **No real GPU has been used.** Rendering was checked with software rendering (SwiftShader) in headless Chromium. Frame rates, frame pacing and input-to-display latency are unknown.
- Firefox and Safari are untested.
- Sound has not been listened to; tests only check that sounds are started.

## APEXIS: limitations

- WebGL 2 is the only renderer. Without it the page shows a diagnostic and stops.
- Replays are promised only for the same build and JavaScript engine.
- Back buttons work only where the browser exposes them as buttons, or where the device maps them to standard buttons.
- Browsers give `file://` pages limited storage. Where it is blocked, settings and best score last only until the page is closed. Headless Chromium loses `file://` storage on reload unless it has an on-disk profile.
- The drill is one weapon, one court and one opponent.
- A press older than 200 ms when it is simulated is dropped, so below about 5 frames per second some presses are lost.
- The opponent cannot see a few places from which its head can be shot: about 2% of them from the decks and 6% behind the north barrier.

## Reference game

- No real-hardware performance baseline has been recorded.
- `v281-agpe.test.js` has one failing test on this branch, as on main; see the [baseline audit](BASELINE-AUDIT.md).
- The [main branch known issues](../main/KNOWN-ISSUES.md) apply too.
