// On-device photo check (nsfwjs, MobileNetV2): blocks nudity and sexual
// content before a photo is added to a listing or profile. Runs entirely on
// the phone; photos are never sent anywhere for this check.
//
// The model (~2.7 MB) and TensorFlow.js load lazily the first time a photo is
// added. Only "Porn" and "Hentai" block; "Sexy" is ignored so swimwear and
// clothing listings still work. If the model can't load, photos are allowed
// (in-app reporting still covers anything that slips through).
const BLOCK_CLASSES = ['Porn', 'Hentai'];
const BLOCK_AT = 0.7;

export const BLOCKED_PHOTO_MESSAGE =
  "This photo can't be used on SwipeCity. Photos can't include nudity or sexual content.";

let modelPromise = null;

function getModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      const tf = await import('@tensorflow/tfjs');
      await tf.ready();
      const { load } = await import('nsfwjs/core');
      // Model files are served by the app itself (public/models/nsfw, written
      // by scripts/extract-nsfw-model.cjs), so nothing is fetched elsewhere.
      return load(`${window.location.origin}/models/nsfw/`, { size: 224 });
    })().catch((e) => {
      modelPromise = null;
      throw e;
    });
  }
  return modelPromise;
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });
}

// Start loading the model early (e.g. when the listing form opens).
export function warmUpPhotoCheck() {
  getModel().catch(() => {});
}

// Pure decision on nsfwjs predictions; exported for tests.
export function shouldBlock(predictions) {
  return (predictions || []).some(
    (p) => BLOCK_CLASSES.includes(p.className) && p.probability >= BLOCK_AT
  );
}

// Resolves true if the photo may be used. Never throws.
export async function isPhotoAllowed(dataUrl) {
  try {
    const [model, img] = await Promise.all([getModel(), loadImage(dataUrl)]);
    const predictions = await model.classify(img, 5);
    return !shouldBlock(predictions);
  } catch (e) {
    console.warn('photo check skipped:', e?.message);
    return true;
  }
}
