# SwipeCity roadmap to the App Store and Google Play

Owner decisions, Dec 23, 2026. Claude Code owns SwipeCity; Codex owns Dapped.

1. **Visual redesign.** The app should not look AI-built. Show the owner a few sample directions first, then build the one he picks.
2. **Marketplace reliability and safety.**
   - Done Dec 23: listings publish only after every photo and the shared record are saved (`utils/publishListing.js`).
   - Storage rules: any signed-in user can write to any `item-photos/` path, with no owner, size or file-type check. Tighten this.
   - Photos left behind when the listing save fails (each retry uploads to a new folder). Clean these up.
3. **Google and Apple sign-in, after the redesign and before store submission.** Apple requires Sign in with Apple whenever Google sign-in is offered.
   - Native plugin gets the Google/Apple token; exchange it with Firebase over REST (the native layer already uses REST).
   - Owner setup: Google OAuth client IDs (iOS, Android with debug/release/Play SHA-1), Firebase providers, Sign in with Apple capability in Apple Developer.
   - Keep "one account per email" in Firebase. Test signing in with Google using an email that already has a password account.
   - Account deletion must revoke the Apple token.
   - Until then, email sign-in only (`googleSignInAvailable = false` in AuthModal.js).
4. **Store submission** (iOS and Android). Then marketing.
