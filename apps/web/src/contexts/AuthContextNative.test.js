import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from './AuthContextNative';
import firebaseNative from '../services/firebaseNative';

jest.mock('../services/firebaseNative', () => ({
  __esModule: true,
  default: {
    restoreAuthFromStorage: jest.fn(),
    getUserProfile: jest.fn(),
    signOut: jest.fn(),
  },
}));

function Harness() {
  const { user, signOut } = useAuth();
  const [result, setResult] = useState('');
  return (
    <div>
      <span data-testid="user">{user ? user.uid : 'guest'}</span>
      <span data-testid="result">{result}</span>
      <button onClick={async () => {
        const outcome = await signOut();
        setResult(outcome.success ? 'success' : outcome.error);
      }}>Sign out</button>
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
  localStorage.setItem('swipecity_native_user', JSON.stringify({ uid: 'user-1' }));
  firebaseNative.restoreAuthFromStorage.mockReturnValue(true);
  firebaseNative.getUserProfile.mockResolvedValue(null);
  window.setGlobalUser = jest.fn();
});

afterEach(() => {
  localStorage.clear();
  delete window.setGlobalUser;
});

test('sign out clears restored user state and cached identities', async () => {
  ['swipecity_demo_user', 'swipecity_mock_user', 'swipecity_user']
    .forEach((key) => localStorage.setItem(key, 'cached'));
  firebaseNative.signOut.mockResolvedValue({ success: true });
  render(<AuthProvider><Harness /></AuthProvider>);
  await screen.findByText('user-1');
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(screen.getByTestId('result').textContent).toBe('success'));
  expect(screen.getByTestId('user').textContent).toBe('guest');
  expect(firebaseNative.signOut).toHaveBeenCalledTimes(1);
  expect(window.setGlobalUser).toHaveBeenCalledWith(null);
  ['swipecity_native_user', 'swipecity_demo_user', 'swipecity_mock_user', 'swipecity_user']
    .forEach((key) => expect(localStorage.getItem(key)).toBeNull());
});

test('a sign-out error leaves the user intact and permits a retry', async () => {
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
  firebaseNative.signOut.mockRejectedValueOnce(new Error('unavailable'))
    .mockResolvedValueOnce({ success: true });
  render(<AuthProvider><Harness /></AuthProvider>);
  await screen.findByText('user-1');
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(screen.getByTestId('result').textContent).toBe('unavailable'));
  expect(screen.getByTestId('user').textContent).toBe('user-1');
  expect(localStorage.getItem('swipecity_native_user')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(screen.getByTestId('result').textContent).toBe('success'));
  expect(screen.getByTestId('user').textContent).toBe('guest');
  expect(firebaseNative.signOut).toHaveBeenCalledTimes(2);
  quiet.mockRestore();
});

