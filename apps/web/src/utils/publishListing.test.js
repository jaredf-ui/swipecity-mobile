import { publishListing } from './publishListing';

const listing = { id: 'draft-1', title: 'Chair' };
const images = [{ url: 'data:one', name: 'one' }, { url: 'data:two', name: 'two' }];
const service = () => ({
  currentUser: { uid: 'seller-1' },
  uploadDataUrl: jest.fn().mockResolvedValue({ success: true, url: 'https://example.test/photo' }),
  createItem: jest.fn().mockResolvedValue({ success: true, item: { id: 'shared-1' } }),
});

test('confirms only after uploading every image and creating the shared item', async () => {
  const api = service();
  api.uploadDataUrl.mockResolvedValueOnce({ success: true, url: 'https://example.test/one' });
  api.uploadDataUrl.mockResolvedValueOnce({ success: true, url: 'https://example.test/two' });
  const result = await publishListing(api, listing, images);
  expect(api.uploadDataUrl).toHaveBeenCalledTimes(2);
  // Photos go in the seller's own folder (required by storage rules).
  for (const [path] of api.uploadDataUrl.mock.calls) {
    expect(path.startsWith('item-photos/seller-1/draft-1/')).toBe(true);
  }
  expect(api.createItem).toHaveBeenCalledWith({
    ...listing, images: [{ url: 'https://example.test/one', name: 'one' },
      { url: 'https://example.test/two', name: 'two' }], image_url: 'https://example.test/one',
  });
  expect(result.success).toBe(true);
  expect(result.item.id).toBe('shared-1');
  expect(images[0].url).toBe('data:one');
});

test('does not create an item when a photo upload fails or lacks a URL', async () => {
  for (const response of [{ success: false }, { success: true }]) {
    const api = service();
    api.uploadDataUrl.mockResolvedValueOnce({ success: true, url: 'https://example.test/one' });
    api.uploadDataUrl.mockResolvedValueOnce(response);
    expect(await publishListing(api, listing, images)).toEqual({ success: false, stage: 'upload' });
    expect(api.createItem).not.toHaveBeenCalled();
  }
});

test('does not create an item when upload throws or no photos are supplied', async () => {
  const api = service();
  api.uploadDataUrl.mockRejectedValue(new Error('offline'));
  expect(await publishListing(api, listing, images)).toEqual({ success: false, stage: 'upload' });
  expect(await publishListing(api, listing, [])).toEqual({ success: false, stage: 'upload' });
  expect(api.createItem).not.toHaveBeenCalled();
});

test('does not confirm a failed, incomplete or thrown shared write', async () => {
  for (const response of [{ success: false }, { success: true, item: {} }]) {
    const api = service();
    api.createItem.mockResolvedValue(response);
    expect(await publishListing(api, listing, images)).toEqual({ success: false, stage: 'publish' });
  }
  const api = service();
  api.createItem.mockRejectedValue(new Error('offline'));
  expect(await publishListing(api, listing, images)).toEqual({ success: false, stage: 'publish' });
});


test('does not upload when there is no signed-in seller', async () => {
  const api = { ...service(), currentUser: null };
  expect(await publishListing(api, listing, images)).toEqual({ success: false, stage: 'upload' });
  expect(api.uploadDataUrl).not.toHaveBeenCalled();
});
