# iOS viewport regression check

The iOS Capacitor configuration uses `contentInset: 'never'` together with `viewport-fit=cover` in `apps/web/public/index.html`. Keep them paired: layouts use CSS safe-area insets. In the notched simulator, `never` without `cover` overlapped the status bar and home indicator. The default native keyboard resize is retained.

## Before release

- Build and sync the web assets and Capacitor configuration into the native app; verify the packaged app contains both settings.
- On a physical notched iPhone, home-button iPhone, and iPad, check portrait and landscape. Confirm headers, controls, and bottom navigation clear the status area and home indicator.
- In guest account forms, focus each field, scroll to the final action with the keyboard open, then dismiss the keyboard and close the modal. Check the entire navigation returns. Repeat after backgrounding and returning.
- Exercise search, saved items, and authenticated forms with the keyboard open and closed. Check that focused fields and actions remain reachable and that overlays restore properly.
- Check Safari and Android layouts as well, because the viewport meta tag is shared.

## Evidence and limits

An isolated build with the pair was checked in iOS simulators: an SE, an iPhone 16, and an iPad Air in a narrow phone-like viewport. Guest auth and foreground return were exercised on all three; saved-item search was checked on the SE and iPad. This is not physical-device or authenticated-flow validation; landscape keyboard behavior, Safari, and Android need release checks.
