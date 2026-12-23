import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { AuthProvider } from './contexts/AuthContextNative';
import firebaseNative from './services/firebaseNative';

const mockSignOut = jest.fn();
const mockUser = { uid: 'test-user', email: 'test@example.invalid',
  displayName: 'Test User', onboardingComplete: true };

jest.mock('./services/firebaseNative', () => ({
  __esModule: true,
  default: {
    restoreAuthFromStorage: jest.fn(),
    getUserProfile: jest.fn(),
    signOut: (...args) => mockSignOut(...args),
    getActiveItems: async () => [],
    getMyItems: async () => [],
    getIncomingInterests: async () => [],
    getMyInterests: async () => [],
    loadUserChats: async () => [],
  },
}));
jest.mock('./utils/dataIntegration', () => ({
  DataService: { getItems: async () => [] },
}));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('swipecity_native_user', JSON.stringify(mockUser));
  firebaseNative.restoreAuthFromStorage.mockReturnValue(true);
  firebaseNative.getUserProfile.mockResolvedValue(mockUser);
  localStorage.setItem('swipecity_onboarding_complete_test-user', 'true');
  mockSignOut.mockReset().mockResolvedValue({ success: true });
  window.matchMedia = () => ({ matches: false, addListener: () => {},
    removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {} });
  window.scrollTo = jest.fn();
  global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
});

test('buyer profile sign out invokes auth', async () => {
  render(<AuthProvider><App /></AuthProvider>);
  fireEvent.click(await screen.findByText('Profile'));
  fireEvent.click(await screen.findByRole('button', { name: /Sign Out/i }));
  await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(localStorage.getItem('swipecity_native_user')).toBeNull());
  await waitFor(() => expect(screen.queryByRole('button', { name: /Sign Out/i })).toBeNull());
});

test('seller profile sign out invokes auth', async () => {
  render(<AuthProvider><App /></AuthProvider>);
  fireEvent.click(await screen.findByRole('button', { name: /Sell/ }));
  fireEvent.click(await screen.findByText('Profile'));
  await screen.findByRole('button', { name: /Manage/ });
  fireEvent.click(await screen.findByRole('button', { name: /Sign Out/ }));
  await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(localStorage.getItem('swipecity_native_user')).toBeNull());
  await waitFor(() => expect(screen.queryByRole('button', { name: /Sign Out/i })).toBeNull());
});

afterEach(() => jest.restoreAllMocks());

test('buyer sees an error and can retry sign out', async () => {
  const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
  mockSignOut.mockRejectedValueOnce(new Error('offline'));
  render(<AuthProvider><App /></AuthProvider>);
  fireEvent.click(await screen.findByText('Profile'));
  const signOutButton = await screen.findByRole('button', { name: /Sign Out/ });
  fireEvent.click(signOutButton);
  await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Sign out failed: offline'));
  expect(localStorage.getItem('swipecity_native_user')).not.toBeNull();
  fireEvent.click(signOutButton);
  await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(localStorage.getItem('swipecity_native_user')).toBeNull());
});
