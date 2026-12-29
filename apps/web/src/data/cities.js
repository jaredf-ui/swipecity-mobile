// Canonical list of cities SwipeCity supports. Buyers pick which of these they
// want to shop in; sellers pick one when posting. Because both sides choose from
// THIS exact list, a buyer's city selection always matches a listing's city.
// No device location is ever read: distances below are between city centers
// (owner decision Dec 29, 2026: city distance, no GPS).
//
// Raleigh is the launch market, so the NC Triangle leads the list; major US
// metros follow. Keep strings in "City, ST" form and keep this list as the
// single source of truth (seeded seller locations should use these exact values).

export const SUPPORTED_CITIES = [
  // Launch market — NC Triangle
  'Raleigh, NC',
  'Durham, NC',
  'Cary, NC',
  'Chapel Hill, NC',
  'Charlotte, NC',
  'Greensboro, NC',
  // Major US metros
  'Atlanta, GA',
  'Austin, TX',
  'Boston, MA',
  'Chicago, IL',
  'Dallas, TX',
  'Denver, CO',
  'Houston, TX',
  'Los Angeles, CA',
  'Miami, FL',
  'Nashville, TN',
  'New York, NY',
  'Philadelphia, PA',
  'Phoenix, AZ',
  'Portland, OR',
  'San Francisco, CA',
  'Seattle, WA',
  'Washington, DC',
];

// The market we lead with; used as a sensible default selection.
export const DEFAULT_CITY = 'Raleigh, NC';

// City-center coordinates, used only to measure city-to-city distance.
export const CITY_COORDS = {
  'Raleigh, NC': [35.7796, -78.6382],
  'Durham, NC': [35.9940, -78.8986],
  'Cary, NC': [35.7915, -78.7811],
  'Chapel Hill, NC': [35.9132, -79.0558],
  'Charlotte, NC': [35.2271, -80.8431],
  'Greensboro, NC': [36.0726, -79.7920],
  'Atlanta, GA': [33.7490, -84.3880],
  'Austin, TX': [30.2672, -97.7431],
  'Boston, MA': [42.3601, -71.0589],
  'Chicago, IL': [41.8781, -87.6298],
  'Dallas, TX': [32.7767, -96.7970],
  'Denver, CO': [39.7392, -104.9903],
  'Houston, TX': [29.7604, -95.3698],
  'Los Angeles, CA': [34.0522, -118.2437],
  'Miami, FL': [25.7617, -80.1918],
  'Nashville, TN': [36.1627, -86.7816],
  'New York, NY': [40.7128, -74.0060],
  'Philadelphia, PA': [39.9526, -75.1652],
  'Phoenix, AZ': [33.4484, -112.0740],
  'Portland, OR': [45.5152, -122.6784],
  'San Francisco, CA': [37.7749, -122.4194],
  'Seattle, WA': [47.6062, -122.3321],
  'Washington, DC': [38.9072, -77.0369],
};

// A buyer who picks a city also sees listings from cities within this many
// miles (the whole Triangle for a Raleigh, Durham, Cary or Chapel Hill buyer).
export const NEARBY_MILES = 30;

// Straight-line miles between two supported cities, or null if either is unknown.
export function milesBetween(cityA, cityB) {
  if (cityA === cityB && cityA) return 0;
  const a = CITY_COORDS[cityA];
  const b = CITY_COORDS[cityB];
  if (!a || !b) return null;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
}

// Miles from a listing's city to the closest of the buyer's chosen cities.
// null when the buyer chose no cities or the listing's city is unknown.
export function milesToNearestChosen(itemCity, chosenCities) {
  if (!itemCity || !chosenCities || chosenCities.length === 0) return null;
  let best = null;
  for (const c of chosenCities) {
    const d = milesBetween(itemCity, c);
    if (d !== null && (best === null || d < best)) best = d;
  }
  return best;
}

export default SUPPORTED_CITIES;
