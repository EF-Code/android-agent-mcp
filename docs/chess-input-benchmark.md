# Five-minute chess input benchmark

The offline Android fixture replays the 45-ply Anderssen–Kieseritzky game (London, 1851) with 5 minutes per side and no increment. Both sides use the fixed legal line; no model inference, online opponent, or artificial wait enters the timings. The game can finish before five minutes. It measures UI control, not playing strength or visual recognition. Success requires every source/destination pair to reach the app in order, no rejects or time forfeits, and checkmate visibly on the board. Coordinates come from the fixture's accessibility nodes once, before the clock starts.

The same game runs through four paths: individual ADB taps, individual MCP taps, one batched MCP call per move, and one visual MCP call per move with a returned JPEG frame. The report separates host-observed tap and move round-trip latency from the Android app's source-tap-to-accepted-move time. App clock totals are measured on Android's monotonic clock, independently of host timestamps. The returned JPEG is checked for presence, not interpreted by a model. Final board and app event logs are saved. Each run uses a disposable AOSP emulator; latency is not physical-phone performance, and the fixed path order is not a randomized comparison.

## Android 15 result

[Run 48737219263](https://github.com/EF-Code/android-agent-mcp/actions/runs/48737219263), Android 15/API 35 x86_64 AOSP emulator on a GitHub-hosted Ubuntu 24.04 runner. The packaged MCP server was v0.7.0 at `d20fab79b79c`. Each path accepted all 45 plies (90 taps) without rejects or retries.

| Path | Median host time per move | p95 host time per move | Time on game clock |
| --- | ---: | ---: | ---: |
| adb-taps | 43.16 ms | 47.24 ms | 1.993 s |
| mcp-taps | 134.09 ms | 146.89 ms | 6.127 s |
| mcp-batch | 84.10 ms | 103.91 ms | 3.916 s |
| mcp-visual | 204.77 ms | 222.25 ms | 9.191 s |

Single-tap host latency was 21.08 ms median / 25.61 ms p95 for ADB and 66.21 ms median / 79.12 ms p95 for MCP. Batching two taps cut median MCP move latency by about 37%. The visual path used ADB for both input and frame retrieval. Its 204.77 ms median includes returning a frame, whereas the median between Android recording the source tap and accepting the move was 13 ms. Neither number includes vision inference or choosing a move. Raw timing samples, event logs, and final board images are available in the workflow artifact during its retention window.


## Sub-50 ms input evaluation

[Run 48742052724](https://github.com/EF-Code/android-agent-mcp/actions/runs/48742052724) tested `06ca50f14ad2` on one Android 15 emulator. The pass criterion is p95 strictly below 50 ms from host dispatch until **both** the MCP response and the fixture's app-level acceptance receipt have arrived. A continuously connected logcat reader delivers the fixture receipt; sub-50 ms is not an every-move maximum. The receipt is available for this instrumented fixture, not arbitrary Android apps.

| Path | Accepted plies | Median dispatch to response and receipt | p95 | Max |
| --- | ---: | ---: | ---: | ---: |
| Raw ADB taps | 45 | 45.97 ms | 63.47 ms | 144.48 ms |
| Separate MCP taps | 45 | 134.78 ms | 159.29 ms | 214.61 ms |
| MCP batch via ADB | 45 | 88.79 ms | 122.01 ms | 167.13 ms |
| MCP batch via scrcpy, replay 1 | 45 | 33.16 ms | 35.29 ms | 153.35 ms |
| MCP visual with ADB frame | 45 | 207.01 ms | 226.91 ms | 293.76 ms |
| MCP batch via scrcpy, replay 2 | 45 | 33.13 ms | 35.52 ms | 116.21 ms |

Both scrcpy replays passed the p95 gate, with zero rejects on either replay. The MCP-only p95 was 22.94 ms and 22.20 ms. The foreground allowlist blocked a subsequent out-of-scope tap at the launcher.

The original focus lookup fell back to a second system query on all 30 diagnostic probes. On the [profiling run](https://github.com/EF-Code/android-agent-mcp/actions/runs/48740756689) the combined query was 58.29 ms p95 versus 28.52 ms for the narrower display lookup, with 30/30 matches. The implementation reads the narrowly scoped query over the existing ADB client without starting the host ADB CLI, only uses its result on an unambiguous primary display, and retains the standard foreground lookup as a fallback. It does not reuse stale focus. `screen_input_sequence` accepts opt-in `input_transport: "scrcpy"` (compatible server required), without changing the default ADB input path. It does not replay an action on ADB after a direct write fails.

The result covers scripted input, not a fresh screenshot or inference on every move. The visual baseline still included a returned ADB frame and exceeded the gate. Report JSON, event logs, and final-board screenshots are in the Actions artifact.
