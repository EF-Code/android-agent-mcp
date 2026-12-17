# Five-minute chess input benchmark

The offline Android fixture replays the 45-ply Anderssen–Kieseritzky game (London, 1851) with 5 minutes per side and no increment. Both sides use the fixed legal line; no model inference, online opponent, or artificial wait enters the timings. The game can finish before five minutes. It measures UI control, not playing strength or visual recognition. Success requires every source/destination pair to reach the app in order, no rejects or time forfeits, and checkmate visibly on the board. Coordinates come from the fixture's accessibility nodes once, before the clock starts.

The same game runs through four paths: individual ADB taps, individual MCP taps, one batched MCP call per move, and one visual MCP call per move with a returned JPEG frame. The report separates host-observed tap and move round-trip latency from the Android app's source-tap-to-accepted-move time. App clock totals are measured on Android's monotonic clock, independently of host timestamps. The returned JPEG is checked for presence, not interpreted by a model. Final board and app event logs are saved. Each run uses a disposable AOSP emulator; latency is not physical-phone performance, and the fixed path order is not a randomized comparison.

## Android 15 result

[Run 48737219263](https://github.com/EF-Code/android-agent-mcp/actions/runs/48737219263), Android 15/API 35 x86_64 AOSP emulator on a GitHub-hosted Ubuntu 24.04 runner. The packaged MCP server was v0.7.0 at `d20fab79b79c`. Each path accepted all 45 plies (90 taps) without rejects or retries.

| Path       | Median host time per move | p95 host time per move | Time on game clock |
| ---------- | ------------------------: | ---------------------: | -----------------: |
| adb-taps   |                  43.16 ms |               47.24 ms |            1.993 s |
| mcp-taps   |                 134.09 ms |              146.89 ms |            6.127 s |
| mcp-batch  |                  84.10 ms |              103.91 ms |            3.916 s |
| mcp-visual |                 204.77 ms |              222.25 ms |            9.191 s |

Single-tap host latency was 21.08 ms median / 25.61 ms p95 for ADB and 66.21 ms median / 79.12 ms p95 for MCP. Batching two taps cut median MCP move latency by about 37%. The visual path used ADB for both input and frame retrieval. Its 204.77 ms median includes returning a frame, whereas the median between Android recording the source tap and accepting the move was 13 ms. Neither number includes vision inference or choosing a move. Raw timing samples, event logs, and final board images are available in the workflow artifact during its retention window.
