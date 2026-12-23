# Android keyboard regression notes

`Keyboard.resizeOnFullScreen: true` is an uncommitted candidate.
Capacitor Keyboard 7 documents it as an Android WebView resize workaround.
It affects the native content view globally, not just the signup modal.

## Evidence (2026-12-19)
On a dedicated API 36 emulator with hardware keyboard attached and
docked Gboard enabled, the prior build overlaid the signup submit button.
An isolated build with the flag resized the modal. A touch drag exposed
Create Account and Sign In above the keyboard. Hiding it and closing the
modal restored the guest navigation. No credentials were entered.
A manually opened floating keyboard can still cover content; that is a
distinct IME mode. The sample saved item used for a check was removed.

## Before release
- Build and sync the current native assets; this was a temporary APK.
- Test docked and floating IMEs on physical devices and older Android.
- Test signup, sign-in, reset, saved search and authenticated forms.
- Check show/hide, close, background/return and navigation restoration.
- Verify large text, screen readers and repeated keyboard transitions.
- Do not infer real authentication or sign-out from this guest test.

