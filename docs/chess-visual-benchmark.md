# Visual feedback benchmark

This test runs on a disposable Android emulator, against the repository's offline 5+0 chess fixture. The 45-ply scripted replay is the same as the [input benchmark](chess-input-benchmark.md). Timing begins at host dispatch of a two-tap, allowlisted MCP request. A separate video-only scrcpy connection sends H.264 continuously; the existing control connection performs the input. The observer decodes raw luma, samples a board crop aligned with accessibility bounds, and accepts a move only when the latest eligible frame contains the expected piece identity on all 64 squares. No screenshot request or base64 image round trip is on the live path.

Calibration extracts glyph templates from the known starting position. A fresh frame must be newer than the last decoded frame at dispatch, carry a later scrcpy presentation timestamp, and arrive after host dispatch. Every expected board in the replay is unique. Older frames, frames with the wrong board, and squares with ambiguous nearest glyphs are not confirmations. The host does not synchronize its clock to Android. An independent logcat listener checks that the fixture accepted exactly the expected move and that no move was rejected; it never feeds the visual classifier.

Each live mode records host dispatch to verified pixels, host dispatch until both the MCP response and verified pixels are available, and packet-arrival to decode timing separately. A completed replay that exceeds the 50 ms p95 target still publishes its evidence and reports that it missed. An incomplete replay is an experiment failure, not a slow successful sample.

This is a board- and font-specific benchmark, not a general chess vision model, a model inference benchmark, or a physical-device latency claim. Stage timings exclude choosing moves and include host scheduling. Use the workflow artifact for raw timing samples, independently recorded app events, and final-board evidence.

## Initial Android 15 result

[Run 48786350016](https://github.com/EF-Code/android-agent-mcp/actions/runs/48786350016) confirmed every board in two 45-ply replays with no rejected taps. The foreground allowlist continued to block input at the launcher.

| Mode | MCP response p95 | Dispatch to both response and visual evidence p95 |
| --- | ---: | ---: |
| Input only, scrcpy | 22.61 ms | Not measured |
| MCP visual with ADB frame | 202.31 ms | Not measured: only frame delivery |
| Full-display scrcpy, replay 1 | 88.26 ms | 134.76 ms |
| Full-display scrcpy, replay 2 | 99.16 ms | 233.27 ms |

The visual path missed the 50 ms p95 target in both runs. The median was 132.44 ms and 135.54 ms. MCP response itself slowed with capture enabled, so optimizing the classifier alone cannot close the gap. The [artifact](https://github.com/EF-Code/android-agent-mcp/actions/runs/48786350016/artifacts/16522797180) contains raw timing and board evidence.
