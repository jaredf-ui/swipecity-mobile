// Screenshot-only demo feed for App Store screenshots.
// Normal builds have no demo listings: screenshotDemoData.js is empty unless
// scripts/screenshot-build.sh swaps in the demo data for a simulator-only build.
import { buildDemoItems } from './screenshotDemoData';

export const SCREENSHOT_DEMO = process.env.REACT_APP_SCREENSHOT_DEMO === '1';

// Which screen the screenshot build opens on: "feed:<index>" or "seller".
const SCREEN = (SCREENSHOT_DEMO && process.env.REACT_APP_SCREENSHOT_SCREEN) || 'feed:0';
export const SCREENSHOT_START = {
  mode: SCREEN === 'seller' ? 'seller' : 'buyer',
  index: SCREEN.startsWith('feed:') ? Number(SCREEN.slice(5)) || 0 : 0, // rotates DEMO_ITEMS
};

// The feed resets to its first card on load, so "feed:N" puts listing N first.
const all = SCREENSHOT_DEMO ? buildDemoItems() : [];
export const DEMO_ITEMS = [...all.slice(SCREENSHOT_START.index), ...all.slice(0, SCREENSHOT_START.index)];
