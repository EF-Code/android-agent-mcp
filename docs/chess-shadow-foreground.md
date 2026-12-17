# One-read foreground shadow check

[Android 15 run 50023523259](https://github.com/EF-Code/android-agent-mcp/actions/runs/50023523259) tests one fresh Window Manager display dump. The candidate parses a single focused component on primary display 0, abstaining on unfamiliar, missing or multiple display or focus records. It neither dispatches nor authorizes input. Existing MCP foreground observations bracket each sample; the two observations must agree for the comparison to be eligible. This tests agreement, not security equivalence. The existing MCP input guard remains the only input decision maker.

| Scenario | Comparisons | Eligible | Agreements | Abstentions | Candidate query median / p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Stable single-display fixture | 10 | 10 | 10 | 0 | 15.53 / 27.02 ms |
| Fixture with video mirror | 10 | 0 | 0 | 10 | 15.86 / 33.34 ms |
| Stable launcher (not fixture) | 5 | 5 | 5 | 0 | 17.01 / 17.29 ms |
| Concurrent HOME control | 1 | 0 | 0 | 1 | 21.83 / 21.83 ms |

All 15 eligible comparisons agreed; 11 abstained. The actual MCP request at the launcher was rejected with `PACKAGE_NOT_ALLOWED`. In the HOME control the raw candidate did return a component; the harness excluded the sample by design. This is not evidence that a single read detects all transitions, or even that HOME changed focus during that sample. The static parser checks cover known fixture focus and null, multi-display and duplicate focus shapes. Timings cover query transport and parse on this host. The reference UI tool can do much more work than the query; its wall time should not be used as a speedup baseline.

The one-read candidate did not cover the mirrored condition that motivated this research, so it does not qualify as a replacement. No runtime API or guard behavior changed. [Run artifact](https://github.com/EF-Code/android-agent-mcp/actions/runs/50023523259/artifacts/17101716141).
