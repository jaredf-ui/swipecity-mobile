// Share a listing to Messages, Instagram, etc. via the native share sheet
// (Capacitor Share on iPhone/Android, Web Share or copy-link on the web).
// The link opens the SwipeCity web app with that listing first in the feed.
// Owner decision Dec 29, 2026: keep this web link until the app is approved,
// then point shares at the App Store page (SwipeCity stays phone-first).
import { Share } from '@capacitor/share';
import { LEGAL_SITE } from '../config/contact';

export const listingShareUrl = (item) => `${LEGAL_SITE}/?item=${encodeURIComponent(item.id)}`;

export function listingShareText(item) {
  const price = Number.isFinite(parseFloat(item.price)) ? ` for $${Math.round(parseFloat(item.price))}` : '';
  const place = item.city || item.location;
  return `${item.title || 'This'}${price}${place ? ` in ${place}` : ''}, on SwipeCity`;
}

// Returns 'shared' | 'copied' | 'cancelled' | 'failed'. Never throws.
export async function shareListing(item) {
  const url = listingShareUrl(item);
  const text = listingShareText(item);
  try {
    const { value } = await Share.canShare();
    if (value) {
      await Share.share({ title: item.title || 'SwipeCity listing', text, url, dialogTitle: 'Share this listing' });
      return 'shared';
    }
  } catch (e) {
    if (/cancel/i.test(e?.message || '')) return 'cancelled';
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    return 'copied';
  } catch (e) {
    return 'failed';
  }
}

// The listing id from a shared link (?item=<id>), or null.
export function sharedItemIdFromUrl() {
  try {
    return new URLSearchParams(window.location.search).get('item');
  } catch (e) {
    return null;
  }
}
