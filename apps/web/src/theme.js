// SwipeCity "Transit" look (direction F, chosen Dec 23, 2026).
// City-signage style: black sign bars, one yellow accent, round neighborhood badges.
export const T = {
  ink: '#111111',
  inkSoft: '#2A2A2A',
  paper: '#FFFFFF',
  ground: '#F4F4F2',
  photo: '#ECEBE7',
  line: '#E2E2E2',
  muted: '#4A4A4A',
  yellow: '#FFC20E',
  font: "'Inter Tight', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
};

// Round neighborhood badge colors, picked by the city's first letter so the
// same place always gets the same color. Dark text passes contrast on all.
const BADGE_COLORS = ['#FFC20E', '#E2543A', '#3FA9F5', '#4CC38A', '#F28CC0', '#B79CF2'];
export const badgeFor = (place) => {
  const name = (place || '').trim();
  const letter = name ? name[0].toUpperCase() : '•';
  const color = BADGE_COLORS[(letter.charCodeAt(0) || 0) % BADGE_COLORS.length];
  return { letter, color };
};
