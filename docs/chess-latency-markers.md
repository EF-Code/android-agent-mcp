# Replay latency markers

Run the chess input workflow on this branch. In the artifact's report JSON, hostTrace uses the benchmark process's monotonic milliseconds and fixtureTrace uses Android's elapsedRealtimeNanos, with rows joined by ply. Match the packet to visual evidence by its scrcpy PTS, not by comparing clocks. The frame-commit marker is a View renderer callback, not physical presentation or proof that the virtual display received it. Frame callbacks can be absent or coalesced; neither they nor input acknowledgments replace the expected-board pixel test. No timing from this instrumented fixture should be assigned to a production guard or encoder stage that was not measured.

## Android 15 result

[Run 50013206550](https://github.com/EF-Code/android-agent-mcp/actions/runs/50013206550) completed all 405 scripted plies (180 expected boards verified by pixels), with zero rejected taps in the games. The launcher negative control was denied. Host, acceptance, and render-submitted markers covered 405/405 plies; frame-commit coverage was 404/405 (one absent in video-off input). The [raw evidence](https://github.com/EF-Code/android-agent-mcp/actions/runs/50013206550/artifacts/17096037908) passed ZIP CRC validation.

Each cell is the median / p95 in milliseconds of per-ply durations, calculated before aggregating.

| Mode | Host input request → response | Host app receipt → matching video packet | Host dispatch → verified pixels | Android acceptance → View frame commit |
| --- | ---: | ---: | ---: | ---: |
| Input-only scrcpy | 24.78 / 36.45 | — | — | 21.10 / 25.05 |
| Full display 1 | 100.02 / 112.55 | 37.84 / 41.61 | 150.63 / 168.42 | 21.91 / 24.26 |
| Crop 1 | 94.26 / 111.73 | 88.65 / 139.68 | 199.32 / 250.73 | 22.44 / 25.41 |
| Crop 2 | 93.33 / 104.30 | 40.99 / 130.71 | 165.26 / 249.39 | 22.53 / 24.70 |
| Full display 2 | 96.62 / 111.08 | 38.72 / 43.90 | 150.42 / 213.89 | 22.18 / 24.15 |

The fixture's own acceptance-to-frame-commit interval was similar with and without video, while the input request and subsequent video wait were both substantial on the host. The app receipt timestamp is when host logcat received the event; receipt-to-packet is not Android capture latency. This run does not isolate the foreground check, virtual display rendering, encoder, and video transport from each other. Instrumenting those boundaries without changing the guard is the next step. No pixel-verified run met 50 ms p95.
