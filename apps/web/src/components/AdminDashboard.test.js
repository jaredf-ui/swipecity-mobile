import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import AdminDashboard from './AdminDashboard';
import { DataService } from '../utils/dataIntegration';
import { seedQuickDemo, seedFullPreProduction } from '../utils/dataSeeding';

jest.mock('../utils/dataIntegration', () => ({
  DataService: {
    getUserCount: jest.fn(),
    getListingCount: jest.fn(),
    getInterestCount: jest.fn(),
    getReportCount: jest.fn(),
    getRecentActivity: jest.fn()
  },
  clearSeededData: jest.fn()
}));
jest.mock('../utils/dataSeeding', () => ({
  seedQuickDemo: jest.fn(),
  seedFullPreProduction: jest.fn(),
  generateSampleListings: jest.fn(),
  generateSampleUsers: jest.fn()
}));
jest.mock('../utils/firebaseTest', () => ({ runFirebaseTests: jest.fn() }));

beforeEach(() => {
  jest.clearAllMocks();
  DataService.getListingCount.mockResolvedValue(3);
  DataService.getInterestCount.mockResolvedValue(2);
  DataService.getReportCount.mockResolvedValue(0);
  DataService.getRecentActivity.mockResolvedValue([]);
});

test('shows an unavailable user count through both seed actions', async () => {
  DataService.getUserCount.mockResolvedValue(null);
  seedQuickDemo.mockResolvedValue({ success: true, stats: { users: 5, listings: 20, interests: 0 } });
  seedFullPreProduction.mockResolvedValue({ success: true, stats: { users: 10, listings: 200, interests: 0 } });
  render(<AdminDashboard onClose={() => {}} />);
  await waitFor(() => expect(screen.getByText('Listings').parentElement).toHaveTextContent('3'));
  expect(screen.getByText('Users').parentElement).toHaveTextContent('Unavailable');
  fireEvent.click(screen.getByRole('button', { name: /Quick Demo/ }));
  await waitFor(() => expect(screen.getByText('Listings').parentElement).toHaveTextContent('23'));
  expect(screen.getByText('Users').parentElement).toHaveTextContent('Unavailable');
  fireEvent.click(screen.getByRole('button', { name: /Full Pre-Production/ }));
  await waitFor(() => expect(screen.getByText('Listings').parentElement).toHaveTextContent('223'));
  expect(screen.getByText('Users').parentElement).toHaveTextContent('Unavailable');
});

test('shows a successful zero user count', async () => {
  DataService.getUserCount.mockResolvedValue(0);
  render(<AdminDashboard onClose={() => {}} />);
  await waitFor(() => expect(screen.getByText('Users').parentElement).toHaveTextContent('0'));
});

