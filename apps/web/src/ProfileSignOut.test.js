import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';

const mockSignOut = jest.fn();
const mockUser = { uid: 'test-user', email: 'test@example.invalid',
  displayName: 'Test User', onboardingComplete: true };

jest.mock('./contexts/AuthContextNative', () => ({
  useAuth: () => ({
    user: mockUser, userProfile: mockUser, loading: false,
    isAuthenticated: true, needsOnboarding: false, signOut: mockSignOut,
  }),
}));
jest.mock('./services/firebaseNative', () => ({
  __esModule: true,
  default: {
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
  localStorage.setItem('swipecity_onboarding_complete_test-user', 'true');
  mockSignOut.mockReset().mockResolvedValue({ success: true });
  window.matchMedia = () => ({ matches: false, addListener: () => {},
    removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {} });
  window.scrollTo = jest.fn();
  global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
});

test('buyer profile sign out invokes auth', async () => {
  render(<App />);
  fireEvent.click(await screen.findByText('Profile'));
  fireEvent.click(await screen.findByRole('button', { name: /Sign Out/i }));
  await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
});

test('seller profile sign out invokes auth', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /Sell/ }));
  fireEvent.click(await screen.findByText('Profile'));
  await screen.findByRole('button', { name: /Manage/ });
  fireEvent.click(await screen.findByRole('button', { name: /Sign Out/ }));
  await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(1));
});

afterEach(() => jest.restoreAllMocks());

test('buyer sees an error and can retry sign out', async () => {
  const alertSpy = jest.spyOn(window, 'alert').mockImplementation(() => {});
  mockSignOut.mockResolvedValueOnce({ success: false, error: 'offline' });
  render(<App />);
  fireEvent.click(await screen.findByText('Profile'));
  const signOutButton = await screen.findByRole('button', { name: /Sign Out/ });
  fireEvent.click(signOutButton);
  await waitFor(() => expect(alertSpy).toHaveBeenCalledWith('Sign out failed: offline'));
  fireEvent.click(signOutButton);
  await waitFor(() => expect(mockSignOut).toHaveBeenCalledTimes(2));
});

