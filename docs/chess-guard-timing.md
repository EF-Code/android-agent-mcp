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

## Follow-up: query-level split

[Run 50018542639](https://github.com/EF-Code/android-agent-mcp/actions/runs/50018542639) repeated ABBA under duration-only query instrumentation. Video-off used only the native display query on all 90 moves. Full-display video triggered the CLI display, windows and activity queries on all 90 moves. No plies were rejected in either board replay; the launcher negative control was denied. Both live blocks verified all 45 plies, at 183.80 and 182.56 ms p95 from dispatch to both response and verified pixels.

| Stage | Off A median / p95 | Full A median / p95 | Full B median / p95 | Off B median / p95 |
| --- | ---: | ---: | ---: | ---: |
| Native display query | 20.68 / 25.62 ms | 18.84 / 27.53 ms | 17.91 / 27.77 ms | 21.11 / 25.42 ms |
| Fallback CLI display query | — | 25.83 / 34.14 ms | 24.85 / 32.43 ms | — |
| Windows query | — | 29.17 / 43.82 ms | 30.99 / 41.30 ms | — |
| Activity query | — | 17.18 / 28.80 ms | 17.45 / 28.94 ms | — |
| Entire guard | 20.75 / 25.67 ms | 94.28 / 116.60 ms | 94.21 / 122.92 ms | 21.16 / 25.47 ms |

Each parser and the policy assertion individually took at most 0.06 ms p95. Together with the earlier run, this indicates that extra queries dominate guard overhead on this emulator. These query timings include host-to-device transport and command work; their percentile values should not be added. The next safety-preserving experiment is an authoritative multi-display focused-window query evaluated in shadow against the unchanged guard, including launcher and genuinely ambiguous focus cases. [Raw board and host timing artifact](https://github.com/EF-Code/android-agent-mcp/actions/runs/50018542639/artifacts/17098592980); query timings are in the workflow logs.
