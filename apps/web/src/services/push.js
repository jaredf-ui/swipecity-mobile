// Real push notifications on iPhone (and Android) through Firebase Cloud
// Messaging. Off unless PUSH_ENABLED is true; does nothing on the web.
//
// Each signed-in device saves its push token in the user's own profile
// (users/{uid}.fcm_tokens, max 5). The `push` Cloud Functions read that list
// to notify the seller of a new interest, the buyer when it is accepted, and
// the other person when a chat message arrives.
import { Capacitor } from '@capacitor/core';
import { FirebaseMessaging } from '@capacitor-firebase/messaging';
import { PUSH_ENABLED } from '../config/features';

const MAX_TOKENS = 5;
let currentToken = null;
let tapListenerAdded = false;

export const pushAvailable = () => PUSH_ENABLED && Capacitor.isNativePlatform();

async function saveToken(service, token) {
  const uid = service.currentUser?.uid;
  if (!uid || !token) return;
  const profile = await service.getUserProfile(uid);
  const existing = Array.isArray(profile?.fcm_tokens) ? profile.fcm_tokens : [];
  if (existing[0] === token) return;
  const next = [token, ...existing.filter(t => t !== token)].slice(0, MAX_TOKENS);
  await service.updateUserFields({ fcm_tokens: next });
}

// Ask for permission (only when `prompt` is true) and save this device's token.
// Call with prompt=false on sign-in to refresh a token the user already allowed,
// and prompt=true at a moment where alerts clearly help (after sending an
// interest or listing an item). Never throws.
export async function registerForPush(service, { prompt = false } = {}) {
  if (!pushAvailable() || !service.currentUser?.uid) return { enabled: false };
  try {
    let { receive } = await FirebaseMessaging.checkPermissions();
    if (receive !== 'granted' && prompt && receive !== 'denied') {
      ({ receive } = await FirebaseMessaging.requestPermissions());
    }
    if (receive !== 'granted') return { enabled: false, permission: receive };
    const { token } = await FirebaseMessaging.getToken();
    currentToken = token;
    await saveToken(service, token);
    return { enabled: true };
  } catch (e) {
    console.warn('push registration skipped:', e?.message);
    return { enabled: false, error: e?.message };
  }
}

// Remove this device's token from the profile before signing out, so the next
// account on this phone doesn't get the previous user's alerts.
export async function unregisterPush(service) {
  if (!pushAvailable() || !service.currentUser?.uid) return;
  try {
    const token = currentToken || (await FirebaseMessaging.getToken()).token;
    const profile = await service.getUserProfile(service.currentUser.uid);
    const existing = Array.isArray(profile?.fcm_tokens) ? profile.fcm_tokens : [];
    if (token && existing.includes(token)) {
      await service.updateUserFields({ fcm_tokens: existing.filter(t => t !== token) });
    }
    await FirebaseMessaging.deleteToken();
    currentToken = null;
  } catch (e) {
    console.warn('push unregister skipped:', e?.message);
  }
}

// Tapping a notification opens the app; `onOpen` gets its data
// ({ type: 'interest' | 'accepted' | 'message', chatId?, itemId? }).
export function onPushTap(onOpen) {
  if (!pushAvailable() || tapListenerAdded) return;
  tapListenerAdded = true;
  FirebaseMessaging.addListener('notificationActionPerformed', (event) => {
    onOpen(event?.notification?.data || {});
  }).catch(() => { tapListenerAdded = false; });
}
