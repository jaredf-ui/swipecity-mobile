jest.mock('../services/firebase', () => ({
  initializeFirebaseServices: jest.fn(),
  getFirestoreService: jest.fn(),
}));

let firebase;
let api;

beforeEach(() => {
  jest.resetModules();
  firebase = require('../services/firebase');
  api = require('./dataIntegration');
  firebase.initializeFirebaseServices.mockResolvedValue();
});

test('returns unavailable when Firebase is not initialized', async () => {
  expect(await api.DataService.getUserCount()).toBeNull();
  expect(firebase.getFirestoreService).not.toHaveBeenCalled();
});

test('returns a successful live count including zero', async () => {
  const getUserCount = jest.fn().mockResolvedValue({ success: true, count: 0 });
  firebase.getFirestoreService.mockReturnValue({ getUserCount });
  await api.initializeDataServices();
  expect(await api.DataService.getUserCount()).toBe(0);
  getUserCount.mockResolvedValue({ success: true, count: 42 });
  expect(await api.DataService.getUserCount()).toBe(42);
});

test('returns unavailable when a live count fails', async () => {
  const getUserCount = jest.fn().mockResolvedValue({ success: false });
  firebase.getFirestoreService.mockReturnValue({ getUserCount });
  await api.initializeDataServices();
  expect(await api.DataService.getUserCount()).toBeNull();
  getUserCount.mockRejectedValue(new Error('offline'));
  expect(await api.DataService.getUserCount()).toBeNull();
});

test('returns unavailable when initialized service is missing or throws', async () => {
  await api.initializeDataServices();
  firebase.getFirestoreService.mockReturnValue(null);
  expect(await api.DataService.getUserCount()).toBeNull();
  firebase.getFirestoreService.mockImplementation(() => { throw new Error('no service'); });
  expect(await api.DataService.getUserCount()).toBeNull();
});

test('returns unavailable after initialization fails', async () => {
  firebase.initializeFirebaseServices.mockRejectedValue(new Error('init failed'));
  await api.initializeDataServices();
  expect(await api.DataService.getUserCount()).toBeNull();
});

