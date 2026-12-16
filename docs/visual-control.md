# Low-latency visual control

Visual control sessions are the preferred MCP workflow for games, canvases, video controls, and other surfaces that are not represented reliably by UIAutomator.

The design follows the continuous frame → structured action → ADB → next-frame loop used by [Google's Android Computer Use quickstart](https://github.com/google-gemini/gemini-android-computer-use-quickstart), but it remains model-neutral. Android Agent MCP does not call a model; the connected agent supplies the action and interprets the returned image.

## Session loop

1. Select one authorized device with `device_select` when needed.
2. Call `visual_control_start`. The response contains an initial frame, a session ID, display dimensions, MIME type, and the default coordinate space. With scrcpy and FFmpeg installed, the server warms a persistent control connection and continuous JPEG stream; otherwise it falls back to bounded ADB capture and input. Pass `frame_format: "png"` only when lossless pixels are required.
3. Call `visual_control_action` for each visual decision. The server checks the session-pinned foreground package, dispatches the bounded action, and returns the next frame plus post-action foreground state.
4. Call `visual_control_stop` when the visual task is complete.

Do not call `screen_capture` between visual actions. The image returned by `visual_control_action` is the observation for the next model decision.

## Coordinates and actions

The default coordinate space is `normalized_1000`, matching the Google quickstart convention. Each axis is an integer from `0` through `999`; the server maps it to the selected phone's native screenshot dimensions. Use `device_pixels` only when the agent has deliberately calibrated native coordinates.

Actions are bounded to at most 32 taps, swipes, or allowlisted non-sensitive key presses per call. A chess move should be one swipe when the app supports drag-to-move, or two taps in one action otherwise:

```json
{
  "session_id": "session-id-from-start",
  "actions": [
    { "type": "tap", "x": 375, "y": 700 },
    { "type": "tap", "x": 458, "y": 700 }
  ],
  "coordinate_space": "normalized_1000",
  "wait_for_change_ms": 0
}
```

`wait_for_change_ms` is optional and bounded to 15 seconds. It polls frames only while the screen still matches the previous session frame. `settle_ms` delays the first observation when the app needs time to animate or an opponent needs time to respond. `stable_ms` requests a sampled quiet-frame window after a change, within the same polling budget. Keep all three at zero for immediate board actions; add only the shortest delay the app needs. Polling sleeps use the remaining budget, and no new capture starts after expiry; an already running ADB capture can finish after that budget under its command timeout.

The result reports `elapsed_ms`, `wait_elapsed_ms`, `changed`, `input_transport`, `frame_transport`, the frame hash/MIME type, and `timing_ms` split into preflight, input, settle, observation, and postflight. That distinguishes device overhead and fast-path use from the model's reasoning/tool-call latency.

`input_fallback_reason` gives a bounded diagnostic when direct control could not start or its client exited. Failed startup is cached for the selected device session so an incompatible server is not pushed and restarted before every action. Reselect the device after fixing the server path or installation to retry. The direct-control adapter currently uses the scrcpy 4.1 protocol; an installed scrcpy 5.x server can still provide a visible mirror and streamed frames while input falls back to ADB.

`changed` compares encoded hashes only when transport, MIME type, and dimensions match the previous session observation. When these differ, it returns `null` with `change_reason: "capture_pipeline_changed"`, skips further change polling, and returns the new observation. Callers must handle this third value. Encoded hash changes are not proof of a semantic UI change.

`stable` is `true` only after matching sampled frames span the requested quiet window, `false` when an observed change fails to settle before expiry, and `null` when stability was not evaluated. `timed_out` identifies an unmet change or stability request at expiry. `frame_transport` always describes the final image, including an ADB image returned after stream fallback or change polling.

Stream observations wait beyond a sequence barrier taken after input and settling. The stream timestamp records host receipt, which cannot prove device-side capture time because encoding and transport can buffer frames. Use a fresh ADB capture when strict verification requires an independent observation. Decoder exit clears cached frames so a dead stream cannot advertise stale observations as available.

## Physical latency benchmark

With one authorized device and a non-sensitive app in the foreground, run:

```zsh
npm run benchmark:visual -- --iterations 10
```

The benchmark uses reversible volume keys, performs an unmeasured warmup, and prints server p50/p95 and phase timings alongside the monotonic host MCP round trip, grouped by input and frame transport. The host round trip ends after the client receives the response; it includes transport and image delivery, not model vision or reasoning. Samples keep change, stability, and timeout outcomes, so a quick response with unchanged or incomparable pixels is not confused with confirmed action. A changed frame hash alone is not semantic confirmation. Use one action per sample to approximate a chess swipe, or the default two-action batch to approximate source/destination taps:

```sh
npm run benchmark:visual -- --iterations 10 --actions 1
npm run benchmark:visual -- --iterations 10 --actions 2
```

Compare JPEG and PNG directly when diagnosing a device:

```zsh
npm run benchmark:visual -- --iterations 10 --frame-format jpeg
npm run benchmark:visual -- --iterations 10 --frame-format png
```

## Safety and performance boundaries

- The session is bound to the selected device session and is invalidated after disconnect/reselection.
- Foreground package policy is checked before actions and after returned frames; sensitive packages remain blocked by default.
- UI hierarchy verification is intentionally not performed in this visual path.
- Screenshot content is returned with the action, avoiding an extra MCP round trip.
- When available, persistent scrcpy control injects taps, swipes, and keys without launching `adb shell input` for every action. The validated foreground-guarded ADB path remains the fallback.
- The session does not make model reasoning faster. Use the host's low-latency or low-thinking mode when available and keep one model decision per visual action.
- Use semantic `ui_dump`/`ui_find`/`ui_tap` for ordinary controls; do not use visual sessions as a replacement for accessibility-aware interaction.
