import { auth, getAuthService, initializeFirebaseServices } from './firebase';

jest.mock('firebase/app', () => ({ initializeApp: jest.fn(() => ({})) }));
jest.mock('firebase/auth', () => ({ getAuth: jest.fn(() => ({ onAuthStateChanged: jest.fn() })) }));
jest.mock('firebase/firestore', () => ({ getFirestore: jest.fn(() => ({})) }));
jest.mock('firebase/storage', () => ({ getStorage: jest.fn(() => ({})) }));

test('auth state listener forwards callback and unsubscribe', () => {
    const callback = jest.fn();
    const unsubscribe = jest.fn();
    auth.onAuthStateChanged.mockReturnValue(unsubscribe);
    initializeFirebaseServices();
    expect(getAuthService().onAuthStateChanged(callback)).toBe(unsubscribe);
    expect(auth.onAuthStateChanged).toHaveBeenCalledWith(callback);
});
