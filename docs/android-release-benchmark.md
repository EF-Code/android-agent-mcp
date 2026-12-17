# Android Agent MCP release comparison

Measured on 2026-12-16 on one Linux x64 host (AMD EPYC 9V74, Node 24.24.0). The builds used the same locked dependency versions. This is a device-free measurement; it is not evidence of Android input or display latency.

| Revision                                   | Role                                                        |
| ------------------------------------------ | ----------------------------------------------------------- |
| `e715e103f2f7392a157478103f6d9b7d72489443` | v0.5.1, before the streaming JPEG and selector changes      |
| `a39d85a18b2dd048c2c4550c6afe2ecb05fc4189` | v0.7.0, released implementation                             |
| `9d4044f6603cb032aaa80cd4b2fdaf4bb56abc17` | Experimental chess visual-stream branch, not in the release |

Each benchmark ran in three fresh processes per revision, with balanced order (before/release/research, release/research/before, research/before/release). Each process measured 30 iterations after warmup (eight for core, four for MCP); percentiles below pool 90 samples per cell and use nearest rank. The core benchmark verified result counts on every iteration. The MCP test used the same benchmark client and fake ADB executable from the benchmark-reporting branch, one volume key per call, PNG frames, and no change or stability wait. Every measured response returned a PNG through ADB with an unchanged hash. No scrcpy or Android device was involved.

## Timing results

Values are median / p95 in milliseconds.

| Workload                                 |           v0.5.1 |          v0.7.0 | Research branch |
| ---------------------------------------- | ---------------: | --------------: | --------------: |
| Fragmented 512 KiB JPEG assembly         | 73.804 / 118.310 |   0.943 / 1.686 |   0.821 / 1.580 |
| Ancestor regex in a 3,001-node hierarchy |  11.788 / 20.341 |   1.619 / 3.160 |   1.613 / 2.840 |
| Missing descendant in the same hierarchy |  25.030 / 36.152 |   0.643 / 1.089 |   0.633 / 1.987 |
| MCP client round trip, fake ADB          |  43.041 / 60.989 | 41.337 / 57.651 | 38.511 / 58.422 |

The v0.7.0 component medians were 78.3×, 7.3× and 38.9× faster. The mocked MCP round-trip median improved by about 4%, but its block medians overlapped (v0.5.1: 47.371, 36.424, 45.058 ms; v0.7.0: 40.507, 41.451, 41.079 ms). That path did not exercise either selector lookup or streamed JPEG assembly. Its timing includes host subprocess and IPC overhead, and cannot demonstrate a stable app-level speedup. The research branch's opt-in scrcpy input was not exercised.

## Separate on-device evidence

The [published Samsung Android 16 measurements](performance.md#physical-device-follow-up-2026-11-01) found a 1,456 → 766 ms median improvement in the matched v0.6.0 versus retry-cache prototype launcher test. The final v0.7.0 implementation was tested with a different foreground app, so its 915 ms median is not a controlled comparison. That result concerns repeated scrcpy startup failure and fallback, not the isolated workloads above.

The [separate chess experiment](https://github.com/EF-Code/android-agent-mcp/blob/9d4044f6603cb032aaa80cd4b2fdaf4bb56abc17/docs/chess-visual-benchmark.md) demonstrated a sub-50 ms p95 path for input acknowledgement on an Android 15 emulator, not for visually verified moves. A direct app-level comparison still needs an alternating run on the same Android target, with separate timings for input acknowledgement and verified pixels.
