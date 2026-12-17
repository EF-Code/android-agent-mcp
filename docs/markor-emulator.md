# Markor release smoke test

The Markor persistence workflow uses the unmodified F-Droid build 164, pinned by SHA-256. It uses a fresh Android 11 or 15 emulator and synthetic note text. The app receives its documented file access only on that disposable test device. The workflow does not sign in to network services or use a physical phone.

The packed Android Agent MCP drives the QuickNote flow over stdio: launch, finish onboarding, enter a note, save, force-stop, relaunch, and verify the same text in the editor. The evidence bundle contains a dated run report and screenshots; failure captures describe the last visible state. This tests the released app as a black box, not a deliberately modified Markor build.
