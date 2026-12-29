import * as functions from 'firebase-functions/v1';
import * as admin from 'firebase-admin';

// Initialize Firebase Admin
admin.initializeApp();

const db = admin.firestore();
const messaging = admin.messaging();

// Push notification functions
export const sendNotificationOnNewMessage = functions.firestore
  .document('chats/{chatId}')
  .onUpdate(async (change, context) => {
    const beforeData = change.before.data();
    const afterData = change.after.data();
    
    // Check if messages array length increased
    const beforeMessageCount = beforeData?.messages?.length || 0;
    const afterMessageCount = afterData?.messages?.length || 0;
    
    if (afterMessageCount > beforeMessageCount) {
      const latestMessage = afterData.messages[afterMessageCount - 1];
      const participants = afterData.participants || [];
      
      // Send notification to all participants except the sender
      const notificationPromises = participants
        .filter((participantId: string) => participantId !== latestMessage.sender_id)
        .map(async (participantId: string) => {
          // Get user's push tokens
          const tokensSnapshot = await db
            .collection('pushTokens')
            .where('userId', '==', participantId)
            .get();
          
          const tokens = tokensSnapshot.docs.map(doc => doc.data().token);
          
          if (tokens.length > 0) {
            const payload = {
              notification: {
                title: `New message from ${latestMessage.sender_name}`,
                body: latestMessage.text.length > 100 
                  ? latestMessage.text.substring(0, 100) + '...' 
                  : latestMessage.text,
                icon: '/logo192.png'
              },
              data: {
                type: 'new_message',
                chatId: context.params.chatId,
                senderId: latestMessage.sender_id
              }
            };
            
            return messaging.sendToDevice(tokens, payload);
          }
          return Promise.resolve();
        });
      
      await Promise.all(notificationPromises.filter(Boolean));
    }
  });

// Match detection function
export const detectMatch = functions.firestore
  .document('interactions/{interactionId}')
  .onCreate(async (snap, context) => {
    const interaction = snap.data();
    
    if (interaction.type === 'like') {
      // Check if the item seller also liked this user
      const reciprocalLike = await db
        .collection('interactions')
        .where('userId', '==', interaction.itemSellerId)
        .where('targetUserId', '==', interaction.userId)
        .where('type', '==', 'like')
        .get();
      
      if (!reciprocalLike.empty) {
        // It's a match! Create a chat and send notifications
        const chatData = {
          participants: [interaction.userId, interaction.itemSellerId],
          item_id: interaction.itemId,
          item_title: interaction.itemTitle,
          item_image: interaction.itemImage,
          created_at: admin.firestore.FieldValue.serverTimestamp(),
          lastMessageTime: admin.firestore.FieldValue.serverTimestamp(),
          messages: [{
            id: 'system_match',
            sender_id: 'system',
            sender_name: 'SwipeCity',
            text: '🎉 You matched! Start chatting now.',
            timestamp: new Date().toLocaleTimeString()
          }]
        };
        
        const chatRef = await db.collection('chats').add(chatData);
        
        // Send match notifications to both users
        const users = [interaction.userId, interaction.itemSellerId];
        const notificationPromises = users.map(async (userId) => {
          const tokensSnapshot = await db
            .collection('pushTokens')
            .where('userId', '==', userId)
            .get();
          
          const tokens = tokensSnapshot.docs.map(doc => doc.data().token);
          
          if (tokens.length > 0) {
            const payload = {
              notification: {
                title: '🎉 New Match!',
                body: `You matched on ${interaction.itemTitle}`,
                icon: '/logo192.png'
              },
              data: {
                type: 'new_match',
                chatId: chatRef.id,
                itemId: interaction.itemId
              }
            };
            
            return messaging.sendToDevice(tokens, payload);
          }
          return Promise.resolve();
        });
        
        await Promise.all(notificationPromises.filter(Boolean));
      }
    }
  });

// Push token management
export const registerPushToken = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }
  
  const { token, platform } = data;
  const userId = context.auth.uid;
  
  // Store the push token
  await db.collection('pushTokens').doc(`${userId}_${platform}`).set({
    userId,
    token,
    platform,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    lastUsed: admin.firestore.FieldValue.serverTimestamp()
  });
  
  return { success: true };
});

export const unregisterPushToken = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }
  
  const { platform = 'web' } = data;
  const userId = context.auth.uid;
  
  // Remove the push token
  await db.collection('pushTokens').doc(`${userId}_${platform}`).delete();
  
  return { success: true };
});

// Clean up old tokens
export const cleanupOldTokens = functions.pubsub
  .schedule('every 24 hours')
  .onRun(async (context) => {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    
    const oldTokens = await db
      .collection('pushTokens')
      .where('lastUsed', '<', thirtyDaysAgo)
      .get();
    
    const deletePromises = oldTokens.docs.map(doc => doc.ref.delete());
    await Promise.all(deletePromises);
    
    console.log(`Cleaned up ${oldTokens.size} old push tokens`);
  });

// Content moderation
export const moderateNewItem = functions.firestore
  .document('items/{itemId}')
  .onCreate(async (snap, context) => {
    const item = snap.data();
    
    // Basic content filtering
    const inappropriateWords = ['spam', 'scam', 'fake', 'illegal'];
    const title = item.title.toLowerCase();
    const description = item.description.toLowerCase();
    
    const containsInappropriate = inappropriateWords.some(word => 
      title.includes(word) || description.includes(word)
    );
    
    if (containsInappropriate) {
      // Flag for review
      await snap.ref.update({
        flagged: true,
        flagReason: 'Inappropriate content detected',
        moderationStatus: 'pending'
      });
      
      // Notify moderators (you'd implement this based on your needs)
      console.log(`Item ${context.params.itemId} flagged for review`);
    }
  });

// Analytics functions
export const trackUserInteraction = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }
  
  const { event, properties } = data;
  const userId = context.auth.uid;
  
  // Store analytics event
  await db.collection('analytics').add({
    userId,
    event,
    properties,
    timestamp: admin.firestore.FieldValue.serverTimestamp(),
    userAgent: context.rawRequest.headers['user-agent'] || '',
    ip: context.rawRequest.ip || ''
  });
  
  return { success: true };
});

// User cleanup on delete
// When an account is deleted, remove everything that belongs to it: profile,
// listings, interests, chats (with their messages) and uploaded photos.
// Reports the user filed or received are kept so moderation history survives.
// Each step is independent, so one failure doesn't stop the others.
const storagePathFromUrl = (url: unknown): string | null => {
  if (typeof url !== 'string') return null;
  const m = url.match(/\/o\/([^?]+)/);
  return m ? decodeURIComponent(m[1]) : null;
};

const deleteQuery = async (query: admin.firestore.Query) => {
  const snap = await query.get();
  await Promise.all(snap.docs.map(d => d.ref.delete()));
  return snap.size;
};

export const cleanupUserData = functions.auth.user().onDelete(async (user) => {
  const userId = user.uid;
  const bucket = admin.storage().bucket();
  const results: Record<string, unknown> = {};

  const step = async (name: string, fn: () => Promise<unknown>) => {
    try { results[name] = await fn(); } catch (e: any) { results[name] = `error: ${e?.message || e}`; }
  };

  // Listings, plus photos stored in the old per-listing folders.
  await step('items', async () => {
    const snap = await db.collection('items').where('seller_id', '==', userId).get();
    for (const doc of snap.docs) {
      const images = Array.isArray(doc.get('images')) ? doc.get('images') : [];
      const paths = [doc.get('image_url'), ...images.map((i: any) => (i && i.url) || i)]
        .map(storagePathFromUrl)
        .filter((p): p is string => !!p && p.startsWith('item-photos/'));
      await Promise.all([...new Set(paths)].map(p => bucket.file(p).delete().catch(() => null)));
      await doc.ref.delete();
    }
    return snap.size;
  });

  await step('interestsAsBuyer', () => deleteQuery(db.collection('interests').where('buyer_id', '==', userId)));
  await step('interestsAsSeller', () => deleteQuery(db.collection('interests').where('seller_id', '==', userId)));

  // Chats the user was in, including every message in them.
  await step('chats', async () => {
    const snap = await db.collection('chats').where('participants', 'array-contains', userId).get();
    for (const doc of snap.docs) await db.recursiveDelete(doc.ref);
    return snap.size;
  });

  // Photos in the user's own folders (new layout and profile photos).
  await step('itemPhotos', () => bucket.deleteFiles({ prefix: `item-photos/${userId}/` }));
  await step('profilePhotos', () => bucket.deleteFiles({ prefix: `profile-photos/${userId}/` }));

  await step('pushTokens', () => deleteQuery(db.collection('pushTokens').where('userId', '==', userId)));
  await step('interactions', () => deleteQuery(db.collection('interactions').where('userId', '==', userId)));
  await step('profile', () => db.collection('users').doc(userId).delete());

  console.log(`Cleaned up data for deleted user ${userId}:`, JSON.stringify(results));
});
export { suggestListing } from './suggestListing';
export { pushOnNewInterest, pushOnInterestAccepted, pushOnNewMessage } from './push';
