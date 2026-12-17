# Guard timing with and without live Android video

[Android 15 run 50014360271](https://github.com/EF-Code/android-agent-mcp/actions/runs/50014360271) replayed the same 45 moves with the same packed MCP input operation, in video-off / full-display video-on / full-display video-on / video-off order. All four replays passed; both live replays verified all 45 boards and the final launcher input was denied. Each block had one startup action excluded and 45 retained duration traces. Tracing is explicitly enabled for this fixture; it emits durations, not package names, content or coordinates. No policy or input routing was changed.

| Block | Guard median / p95 | Direct input write p95 | Client RPC p95 | Dispatch to verified pixels p95 |
| --- | ---: | ---: | ---: | ---: |
| Off A | 18.41 / 25.62 ms | 0.66 ms | 27.47 ms | — |
| Full A | 78.59 / 89.96 ms | 0.47 ms | 91.81 ms | 150.74 ms |
| Full B | 77.34 / 95.92 ms | 0.51 ms | 97.60 ms | 150.82 ms |
| Off B | 17.90 / 21.12 ms | 0.37 ms | 22.84 ms | — |

Per-ply full-minus-off guard intervals were +59.67/+71.75 ms (median/p95, first pair) and +59.29/+79.35 ms (second pair); paired write deltas were +0.01/+0.13 and +0.04/+0.19 ms. The measured input method's pre-guard work was at most 0.13 ms p95 and post-write work at most 0.03 ms p95. Host-client timings include transport, trace overhead and response handling.

This localizes the measured video-on RPC overhead to the guarded preflight on this emulator, not the input write. That measured guard spans the live focus fetch, parsing, any fallback, and the allowlist decision; the comparison cannot assign the delta to a specific subprocess. The live video session also showed two focus records in the fixture diagnostic, which is ineligible for the existing strict single-display shortcut. Keep the guard in charge and measure its constituent queries or validate an authoritative multi-display read in shadow before proposing an input-path change. No live replay met 50 ms p95. [Artifact](https://github.com/EF-Code/android-agent-mcp/actions/runs/50014360271/artifacts/17097206053).
