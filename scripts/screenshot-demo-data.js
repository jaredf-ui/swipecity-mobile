// Demo listings for App Store screenshots. NOT part of the app's code:
// scripts/screenshot-build.sh copies this over apps/web/src/config/screenshotDemoData.js
// for the simulator-only screenshot build, and "off" restores the empty version.
export const buildDemoItems = () => {
  const img = (name) => `${process.env.PUBLIC_URL || ''}/demo/${name}.png`;
  const now = Date.now();
  const base = (i, o) => ({
    id: `demo-${i}`,
    seller_id: `demo-seller-${String(i).padStart(14, '0')}`, // 20+ chars: treated as a real listing, not a sample
    status: 'active',
    created_at: now - i * 3600 * 1000,
    ...o,
    images: [o.image_url],
  });
  return [
  base(1, { title: 'Mid-century armchair', price: 85, condition: 'Good', category: 'furniture', city: 'Raleigh, NC', seller_name: 'Maya R.', image_url: img('lounge-chair'), description: 'Solid walnut arms, slate cushions. No rips or stains. Pickup near Five Points.' }),
  base(2, { title: 'Road bike, 54cm', price: 240, condition: 'Good', category: 'sports', city: 'Durham, NC', seller_name: 'Chris L.', image_url: img('road-bike'), description: 'Aluminum frame, 18 speeds, new tires this fall. Fits riders about 5\'6" to 5\'10".' }),
  base(3, { title: 'Turntable with walnut case', price: 120, condition: 'Like New', category: 'electronics', city: 'Raleigh, NC', seller_name: 'Dana K.', image_url: img('record-player'), description: 'Belt drive, built-in preamp, plays great. Dust cover included.' }),
  base(4, { title: 'Big leafy houseplant + pot', price: 35, condition: 'Good', category: 'home', city: 'Cary, NC', seller_name: 'Priya S.', image_url: img('monstera-plant'), description: 'About 3 ft tall, healthy and growing. Terracotta pot included.' }),
  base(5, { title: 'Acoustic guitar', price: 150, condition: 'Good', category: 'music', city: 'Durham, NC', seller_name: 'Jordan T.', image_url: img('acoustic-guitar'), description: 'Full size, warm tone, new strings. Soft case included.' }),
  base(6, { title: 'White leather sneakers, size 10', price: 45, condition: 'Like New', category: 'fashion', city: 'Raleigh, NC', seller_name: 'Sam W.', image_url: img('sneakers'), description: 'Worn twice. Wrong size for me. Clean soles.' }),
  base(7, { title: 'Adjustable desk lamp', price: 20, condition: 'Good', category: 'home', city: 'Raleigh, NC', seller_name: 'Alex M.', image_url: img('desk-lamp'), description: 'Metal arm, warm LED bulb included. Great for a reading nook.' }),
  base(8, { title: 'Stand mixer', price: 180, condition: 'Like New', category: 'home', city: 'Cary, NC', seller_name: 'Tess B.', image_url: img('stand-mixer'), description: 'Used a handful of times. Bowl, whisk, paddle and dough hook.' }),
  ];
};
