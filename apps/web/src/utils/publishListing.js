// A listing is confirmed only after every photo and the shared record succeed.
export async function publishListing(service, listing, images) {
  if (!images || images.length === 0) return { success: false, stage: 'upload' };
  // Photos go in the seller's own folder (storage rules only allow that).
  const uid = service.currentUser?.uid || listing.seller_id;
  if (!uid) return { success: false, stage: 'upload' };
  const uploadedImages = [];
  try {
    for (let i = 0; i < images.length; i++) {
      const image = images[i];
      const path = `item-photos/${uid}/${listing.id}/${i}_${Date.now()}.jpg`;
      const result = await service.uploadDataUrl(path, image.url);
      if (!result?.success || !result.url) return { success: false, stage: 'upload' };
      uploadedImages.push({ url: result.url, name: image.name });
    }
  } catch (error) {
    return { success: false, stage: 'upload' };
  }

  const payload = { ...listing, images: uploadedImages, image_url: uploadedImages[0].url };
  try {
    const result = await service.createItem(payload);
    if (!result?.success || !result.item?.id) return { success: false, stage: 'publish' };
    return { success: true, item: { ...payload, ...result.item } };
  } catch (error) {
    return { success: false, stage: 'publish' };
  }
}

