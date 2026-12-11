# Android regression evidence demo

The emulator workflow installs the packed CLI and exercises it over MCP stdio against a synthetic counter app. The test runs on Android API 30 and 35. The workflow uses GitHub-hosted Linux runners; it does not need a persistent emulator or a physical phone.

Each run publishes two evidence bundles per Android version:

- **Normal flow:** launch the fixture, locate Increase, tap once, and verify the counter moves from 0 to 1.
- **Failure control:** run the same interaction, then deliberately expect 2. The regression runner must return a failure, name the exact assertion, and retain the screenshots from before and after the tap. The CI job fails if the control passes or fails at the wrong step.

The evidence consists of a versioned JSON report with step status and elapsed time, and PNGs with hashes and dimensions. The package allowlist is restricted to the fixture. These artifacts contain synthetic app data; do not publish screenshots from private applications to a public run.

This is a deterministic regression-test demo, not a crawler, a general test authoring system, or a claim about defect detection rates. The report and screenshots show what happened at one specific product assertion.
