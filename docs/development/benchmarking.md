# Benchmarking standards

Two tools exist:

- **In the game (V2.8.1 and later):** Settings → 8. System & Performance → Benchmark & Calibration Center. Runs on the player's own hardware and exports JSON, CSV or text.
- **`tests/tools/bench.js`:** scripted A/B comparison of two builds. Run `node tests/tools/bench.js --help`.

## Rules

- Measure frame rate and frame time on **real hardware**. CI and cloud containers render WebGL in software; their timings only compare one build with another in the same place, roughly.
- Record with every result: build (commit and SHA-256), CPU, GPU, RAM, OS, browser and version, resolution, pixel ratio, quality tier, map, display refresh rate, power state.
- Compare A and B in alternating runs on the same machine in one sitting. Repeat until the difference is larger than the spread.
- Report average FPS, 1% low and frame-time percentiles, not a single average.
- Say what is measured and what is estimated. Do not report an expected gain as a result.
- Append results to the branch's `BENCHMARKS.md`. Keep the raw export beside the report in `docs/benchmarks/` if a decision depends on it.
