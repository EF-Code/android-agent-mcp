# Android regression evidence demo

The emulator workflow installs the packed CLI and exercises it over MCP stdio against a synthetic counter app on Android API 30 and 35. It uses GitHub-hosted Linux runners, with no persistent emulator or physical phone required.

The runner executes the **same test** three times:

| Trial | APK behaviour            | Expected result         |
| ----- | ------------------------ | ----------------------- |
| 1     | One tap adds one         | Pass                    |
| 2     | One tap adds two         | Fail: expected 1, saw 2 |
| 3     | Reference APK reinstated | Pass                    |

The defect is in a separately built and signed APK, not in the assertion. The runner checks that the APK hashes differ for trials 1 and 2 and match for trials 1 and 3, and that the test hash is identical for all three. Missing evidence, a failure at the wrong step, or a pass on the defective APK fails the CI job.

Each trial records a versioned JSON report with step status and elapsed time, plus before/after PNGs. The collection is limited to the synthetic fixture. Do not upload screenshots from private applications to a public run.

This demonstrates detection of one deliberate behavioural regression in a controlled fixture. It does not demonstrate autonomous exploration, discovery of unknown bugs, or performance on other applications.
