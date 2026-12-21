# Engine branch: roadmap

No engine development has started. Start only when the owner asks for it.

First decisions, before code:

1. What the engine must reproduce, measured from the reference build (features, visuals, frame times on real hardware).
2. How it lives beside the single-file requirement: source layout, and how it is assembled into one HTML file.
3. Migration order, so the game stays playable while Three.js is replaced piece by piece.

Areas in scope: custom renderer; engine architecture; WebGPU and WebGL backends; physics and collision; animation; memory and resource management; assets; hardware abstraction; multithreading; profiling.
