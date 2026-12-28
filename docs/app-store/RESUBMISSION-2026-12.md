# iOS 1.0 resubmission: App Store Connect values (Dec 2026)

Everything to paste into App Store Connect for SwipeCity Marketplace 1.0 (build 5).
The reviewer password lives only in `scripts/app-review-account.local.json` (git-ignored). Never paste it anywhere else.

## App Information / version page

| Field | Value |
|---|---|
| Support URL | https://swipecity-marketplace.web.app/support |
| Marketing URL (optional) | https://swipecity-marketplace.web.app |
| Privacy Policy URL | https://swipecity-marketplace.web.app/privacy |
| Copyright | 2026 SwipeCity LLC |
| Screenshots, iPhone 6.9" | `app_store_assets/screenshots/iphone-6.9/` 1-armchair, 2-bike, 3-turntable, 4-guitar, 5-sell (1320x2868) |
| iPad screenshots | Not needed: the app is iPhone-only (TARGETED_DEVICE_FAMILY = 1) |
| Build | 1.0 (5), uploaded from Xcode (Product > Archive > Distribute) |

## Age rating (new questionnaire)

- User-generated content: **Yes** (listings and buyer/seller chat). Moderation: users can report listings and report/block other users; reports are reviewed.
- Messaging/chat between users: **Yes**.
- Unrestricted web access: No. Gambling, contests, violence, sexual content, drugs, alcohol, medical: **None**.
- Advertising: No. In-app purchases: No.
- Age assurance / parental controls: No. Users must be 13+ (Terms).

## App Privacy (data types, match PrivacyInfo.xcprivacy)

Collected, linked to the user, not used for tracking: Email address, Name, Photos (listing photos), User ID, Other user content (listings, messages), Product interaction, Search history.
Not collected: location, contacts, payment info, advertising ID, crash data. Tracking: **No**.

## App Review Information

- Sign-in required: **Yes**. Username and password: copy from `scripts/app-review-account.local.json`.
- Contact: owner's name and phone; email swipecityllc@gmail.com.
- Notes:

```
SwipeCity is a local buy-and-sell marketplace: swipe right on items you are interested in, left to pass, and chat with the seller once they accept.

You can browse the feed without an account. Signing in is only needed to show interest in an item, message a seller, or list something for sale. A demo account is provided above.

To test:
- Browse: swipe the feed (no sign-in needed).
- Interest and chat: sign in, swipe right on a listing, then open Messages.
- Sell: tap Sell, add photos (camera or library), title and price, then publish.
- Report and block: the flag on a listing reports it; in a chat, "Report or block" reports or blocks the other user.
- Delete account: Profile tab, scroll down, Delete Account. This permanently deletes the account and its data.

Optional "auto-fill" on the Sell screen sends the listing photo to an AI service only when the user taps it, to suggest a title and description.
```

## Resolution Center reply (to the Oct 2025 rejection)

```
Thank you for the review. We have addressed each issue in build 1.0 (5):

Guideline 2.3.3 (Accurate Metadata): SwipeCity is now an iPhone-only app, so iPad screenshots are no longer used. The new iPhone screenshots show the app's actual screens.

Guideline 5.1.1 (Data Collection and Storage):
- Registration is no longer required to browse. Anyone can open the app and swipe the feed; sign-in is only requested for account-based features (showing interest, messaging, selling).
- Account deletion is available in the app: Profile tab > Delete Account. It permanently deletes the user's account and data.

We have also updated the privacy policy and added a support page:
https://swipecity-marketplace.web.app/privacy
https://swipecity-marketplace.web.app/support

A demo account is included in App Review Information. Thank you.
```

## Before you press Submit

1. Real items in the feed: list 3-5 real things from your own account (the live feed is empty otherwise).
2. Test on your iPhone (Xcode Run), including the new icon.
3. Archive and upload build 5 from Xcode, then pick it on the version page.
