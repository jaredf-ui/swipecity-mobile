// Push notifications for the core loop: a seller hears about a new interest,
// a buyer hears when it is accepted, and both hear about new chat messages.
//
// Tokens live in users/{uid}.fcm_tokens (written by the app, see
// apps/web/src/services/push.js). Tokens FCM reports as dead are removed.
// Uses the FCM v1 send API (sendEachForMulticast); the legacy sendToDevice
// used by the older triggers in index.ts was shut down by Google in 2024.
import * as functions from 'firebase-functions/v1';
import * as admin from 'firebase-admin';

const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

type PushData = Record<string, string>;

async function notifyUser(uid: string, title: string, body: string, data: PushData) {
  if (!uid) return;
  const db = admin.firestore();
  const userRef = db.collection('users').doc(uid);
  const snap = await userRef.get();
  const tokens: string[] = (snap.get('fcm_tokens') || []).filter((t: unknown) => typeof t === 'string');
  if (tokens.length === 0) return;

  const res = await admin.messaging().sendEachForMulticast({
    tokens,
    notification: { title, body },
    data,
    apns: { payload: { aps: { sound: 'default' } } },
  });

  const dead = tokens.filter((_, i) => {
    const r = res.responses[i];
    return !r.success && r.error && DEAD_TOKEN_CODES.has(r.error.code);
  });
  if (dead.length) {
    await userRef.update({ fcm_tokens: admin.firestore.FieldValue.arrayRemove(...dead) });
  }
}

const clip = (s: unknown, n = 120) => {
  const t = typeof s === 'string' ? s.trim() : '';
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

// New interest -> the seller.
export const pushOnNewInterest = functions.firestore
  .document('interests/{interestId}')
  .onCreate(async (snap) => {
    const i = snap.data();
    if (!i?.seller_id || i.seller_id === i.buyer_id) return;
    await notifyUser(
      i.seller_id,
      `${clip(i.buyer_name, 40) || 'Someone'} is interested`,
      clip(i.item_title) || 'Your listing',
      { type: 'interest', itemId: String(i.item_id || ''), mode: 'seller' },
    );
  });

// Interest accepted -> the buyer.
export const pushOnInterestAccepted = functions.firestore
  .document('interests/{interestId}')
  .onUpdate(async (change) => {
    const before = change.before.data();
    const after = change.after.data();
    if (before?.status === 'accepted' || after?.status !== 'accepted' || !after?.buyer_id) return;
    await notifyUser(
      after.buyer_id,
      `${clip(after.seller_name, 40) || 'The seller'} accepted`,
      `Start chatting about ${clip(after.item_title, 80) || 'the item'}`,
      { type: 'accepted', itemId: String(after.item_id || ''), mode: 'buyer' },
    );
  });

// New chat message -> everyone in the chat except the sender.
export const pushOnNewMessage = functions.firestore
  .document('chats/{chatId}/messages/{messageId}')
  .onCreate(async (snap, context) => {
    const m = snap.data();
    const chatId = context.params.chatId;
    const chat = (await admin.firestore().collection('chats').doc(chatId).get()).data();
    if (!m?.sender_id || !chat) return;
    const senderName = m.sender_id === chat.seller_id ? chat.seller_name : chat.buyer_name;
    const recipients: string[] = (chat.participants || []).filter((p: string) => p && p !== m.sender_id);
    await Promise.all(recipients.map((uid) => notifyUser(
      uid,
      clip(senderName, 40) || 'New message',
      clip(m.text) || 'Sent you a message',
      { type: 'message', chatId, mode: uid === chat.seller_id ? 'seller' : 'buyer' },
    )));
  });
