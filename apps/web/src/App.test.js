import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';

jest.mock('./contexts/AuthContextNative', () => ({ useAuth: () => ({ user: null, userProfile: null, loading: false, isAuthenticated: false, needsOnboarding: false }) }));
jest.mock('./services/firebaseNative', () => ({ __esModule: true, default: { getActiveItems: async () => [], getMyItems: async () => [], getIncomingInterests: async () => [], getMyInterests: async () => [], loadUserChats: async () => [] } }));
jest.mock('./utils/dataIntegration', () => ({ DataService: { getItems: async () => [] } }));

test('guest can browse and open the account modal', async () => {
  localStorage.clear();
  window.matchMedia = () => ({ matches: false, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {} });
  window.scrollTo = jest.fn();
  global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'SwipeCity' })).toBeInTheDocument();
  fireEvent.click(screen.getByText('Profile'));
  expect(await screen.findByLabelText('Email Address')).toBeInTheDocument();
});
