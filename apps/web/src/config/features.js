// Feature switches. Flip a switch only when everything it needs is live.
//
// PUSH_ENABLED: real iPhone push notifications (new interest, accepted
// interest, new chat message). Needs, before turning on: the Apple push key
// uploaded in the Firebase console, the Push Notifications capability in
// Xcode, and the `push` Cloud Functions deployed. Off until then.
export const PUSH_ENABLED = false;
