// Writes the nsfwjs MobileNetV2 model as plain files the app serves itself
// (apps/web/public/models/nsfw/). The package ships them as browserify JS
// bundles that the CRA bundler can't build. Re-run after upgrading nsfwjs:
//   node scripts/extract-nsfw-model.cjs
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '../node_modules/nsfwjs/dist/models/mobilenet_v2');
const out = path.join(__dirname, '../apps/web/public/models/nsfw');
const model = require(path.join(src, 'model.min.js'));
const weights = require(path.join(src, 'group1-shard1of1.min.js'));
fs.mkdirSync(out, { recursive: true });
const json = model.default || model;
json.weightsManifest[0].paths = ['group1-shard1of1.bin'];
fs.writeFileSync(path.join(out, 'model.json'), JSON.stringify(json));
fs.writeFileSync(path.join(out, 'group1-shard1of1.bin'), Buffer.from(weights.default || weights, 'base64'));
console.log('wrote', fs.readdirSync(out).map(f => `${f} ${fs.statSync(path.join(out, f)).size}`).join(', '));
