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

## Full-display vs. board-only encoding

[Run 48787037537](https://github.com/EF-Code/android-agent-mcp/actions/runs/48787037537) alternated the two modes in full/crop/crop/full order. All 180 live plies were visually confirmed; no taps were rejected and the out-of-scope input was blocked.

| Video mode | p95 MCP response | p95 dispatch to response and verified board | Median dispatch to response and verified board |
| --- | ---: | ---: | ---: |
| Full-display, first | 111.56 ms | 169.31 ms | 151.29 ms |
| Board crop, first | 109.35 ms | 264.61 ms | 164.49 ms |
| Board crop, second | 118.51 ms | 168.28 ms | 150.55 ms |
| Full-display, second | 110.72 ms | 261.12 ms | 150.61 ms |

The same runner measured 31.92 ms p95 for the scrcpy tool response with no video and 230.97 ms p95 for the ADB-based visual tool response (frame delivery only). The crop produced no consistent end-to-end improvement and no live replay met the 50 ms p95 target. The best live p95 was still 168.28 ms in this ablation. The two variants each produced one particularly slow tail, so do not rank them by a single replay. See the [artifact](https://github.com/EF-Code/android-agent-mcp/actions/runs/48787037537/artifacts/16524745146) for raw samples.

Two observations narrow the next experiment:

- The video session exposed the primary display and a second display in all 32 focus probes. The existing strictly single-display parser rejects this shape and takes its slower fallback. Preserve the guard: benchmark a current, authoritative focused-window query in the multi-display case rather than trusting a cached result or assuming display 0 is focused.
- H.264 packet receipt to decoded frame took at most 1.57 ms p95 across the four live replays; decoded frame to verified board took at most 1.83 ms p95. Most of the additional wait occurs before the relevant encoded frame reaches the host. Scrcpy's board crop narrows encoding, but [its capture implementation](https://github.com/Genymobile/scrcpy/blob/v4.1/server/src/main/java/com/genymobile/scrcpy/video/ScreenCapture.java) still feeds the full display to an on-device OpenGL filter. Board-only encoding does not eliminate the virtual display or that rendering work.

## Shadow focus and frame arrival

This experiment follows the [Skydive design](https://openai.com/index/meet-skydive/) at the harness level: continuous observation, independent input and video measurements, and policy enforcement on the action path. It does not use the Skydive model or protocol.

With video running, eight read-only samples per live mode compare the Android input dispatcher's globally focused display/window with Window Manager focus. A Window Manager read on each side screens out visible focus transitions; an unparseable or absent candidate is an abstention, not a match. Both query timings include the same host ADB transport. They are not timings of a production fast path. The candidate never allows, denies, or dispatches input, and the launcher denial check remains in place. The report records eligibility, agreement, disagreement, and timings without storing raw focus dumps.

For each visually verified move, the replay now records host dispatch to arrival of the matching H.264 packet separately from packet-to-decode and decode-to-verification. The host packet timestamp does not distinguish device rendering, encoding, and transport. The acceptance gate remains p95 under 50 ms for the MCP response and verified pixels together, with every move independently confirmed by the fixture.

### Android 15 result, 2026-12-16

[Run 49868948185](https://github.com/EF-Code/android-agent-mcp/actions/runs/49868948185) completed four live replays: all 180 plies matched the expected board and independent app receipts, with no rejected taps. The existing guard rejected the final off-scope launcher input. The input-only scrcpy path measured 49.91 ms p95 from dispatch to both the MCP response and the app receipt (31.58 ms p95 for the response alone); that path did not verify pixels.

| Live mode | MCP response p95 | Dispatch to matching packet p95 | Dispatch to response and verified pixels p95 |
| --- | ---: | ---: | ---: |
| Full-display | 109.09 ms | 165.00 ms | 168.04 ms |
| Board crop | 111.52 ms | 248.16 ms | 251.30 ms |
| Board crop, repeat | 107.82 ms | 248.44 ms | 251.30 ms |
| Full-display, repeat | 104.82 ms | 163.19 ms | 166.04 ms |

No live replay passed 50 ms p95. Packet-to-decode p95 was at most 1.62 ms; decode-to-verification p95 was at most 2.64 ms. The observed delay was already present at matching packet receipt. These measurements cannot apportion the elapsed time between foreground preflight, app rendering, Android capture/encoding, and transport. The crop was slower in this run and did not consistently help in the earlier run.

The dispatcher candidate was ineligible on all 32 live samples; none had a comparable stable Window Manager reference under the experiment's parser, so there were zero valid agreement comparisons, not a 0% agreement result. Neither command reported a transport error. Pooled dispatcher query median/p95 was 32.83/41.84 ms versus 25.96/38.61 ms for the diagnostic reference. The candidate did not earn an input-path change. A follow-up should first report non-sensitive record shapes and parse rejection categories, and independently trace the time from app acceptance to frame presentation and capture. No runtime policy or default changed.
