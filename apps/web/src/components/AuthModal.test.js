import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import AuthModal from './AuthModal';

let mockPlatform = 'ios';
const mockSetScroll = jest.fn();
jest.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => mockPlatform },
}));
jest.mock('@capacitor/keyboard', () => ({
  Keyboard: { setScroll: (...args) => mockSetScroll(...args) },
}));
jest.mock('../contexts/AuthContextNative', () => ({
  useAuth: () => ({}),
}));

beforeEach(() => {
  mockPlatform = 'ios';
  mockSetScroll.mockReset().mockResolvedValue(undefined);
});

test('iOS modal disables native scrolling while open and restores it on close and unmount', () => {
  const onClose = jest.fn();
  const { rerender, unmount } = render(<AuthModal isOpen={false} onClose={onClose} />);
  expect(mockSetScroll).not.toHaveBeenCalled();
  rerender(<AuthModal isOpen={true} onClose={onClose} />);
  expect(mockSetScroll).toHaveBeenLastCalledWith({ isDisabled: true });
  rerender(<AuthModal isOpen={false} onClose={onClose} />);
  expect(mockSetScroll).toHaveBeenLastCalledWith({ isDisabled: false });
  rerender(<AuthModal isOpen={true} onClose={onClose} />);
  unmount();
  expect(mockSetScroll).toHaveBeenLastCalledWith({ isDisabled: false });
  expect(mockSetScroll).toHaveBeenCalledTimes(4);
});

test('web modal does not change native scrolling', () => {
  mockPlatform = 'web';
  const { unmount } = render(<AuthModal isOpen={true} onClose={() => {}} />);
  unmount();
  expect(mockSetScroll).not.toHaveBeenCalled();
});

test('labels fields and password visibility controls', () => {
  render(<AuthModal isOpen={true} onClose={() => {}} />);
  expect(screen.getByLabelText('Full Name')).toBeTruthy();
  expect(screen.getByLabelText('Email Address')).toBeTruthy();
  const password = screen.getByLabelText('Password');
  const confirm = screen.getByLabelText('Confirm Password');
  expect(password.type).toBe('password');
  expect(confirm.type).toBe('password');
  fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
  expect(password.type).toBe('text');
  expect(screen.getByRole('button', { name: 'Hide password' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Show confirm password' }));
  expect(confirm.type).toBe('text');
  expect(screen.getByRole('button', { name: 'Hide confirm password' })).toBeTruthy();
});

test('labels fields after switching to sign in', () => {
  render(<AuthModal isOpen={true} onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  expect(screen.getByLabelText('Email Address')).toBeTruthy();
  expect(screen.getByLabelText('Password')).toBeTruthy();
  expect(screen.queryByLabelText('Confirm Password')).toBeNull();
});

test('web modal follows and releases the visual viewport', () => {
  mockPlatform = 'web';
  const original = Object.getOwnPropertyDescriptor(window, 'visualViewport');
  const viewport = new EventTarget();
  Object.assign(viewport, { offsetTop: 0, offsetLeft: 0, width: 390, height: 700 });
  const removeListener = jest.spyOn(viewport, 'removeEventListener');
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
  const { container, unmount } = render(<AuthModal isOpen onClose={jest.fn()} />);
  expect(container.firstChild.style.height).toBe('700px');
  viewport.height = 320;
  viewport.offsetTop = 20;
  fireEvent(viewport, new Event('resize'));
  expect(container.firstChild.style.height).toBe('320px');
  expect(container.firstChild.style.top).toBe('20px');
  viewport.offsetTop = 30;
  fireEvent(viewport, new Event('scroll'));
  expect(container.firstChild.style.top).toBe('30px');
  unmount();
  expect(removeListener).toHaveBeenCalledWith('resize', expect.any(Function));
  expect(removeListener).toHaveBeenCalledWith('scroll', expect.any(Function));
  if (original) Object.defineProperty(window, 'visualViewport', original);
  else delete window.visualViewport;
  });

test('dialog contains keyboard focus, closes with Escape and restores the opener', () => {
  mockPlatform = 'web';
  const opener = document.createElement('button');
  document.body.appendChild(opener);
  opener.focus();
  const initialClose = jest.fn();
  const latestClose = jest.fn();
  const { rerender } = render(<AuthModal isOpen={true} onClose={initialClose} />);
  const dialog = screen.getByRole('dialog', { name: 'Create Account' });
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  const close = screen.getByRole('button', { name: 'Close' });
  const last = screen.getByRole('button', { name: 'Sign In' });
  expect(document.activeElement).toBe(close);
  fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last, { key: 'Tab' });
  expect(document.activeElement).toBe(close);
  opener.focus();
  fireEvent.keyDown(opener, { key: 'Tab' });
  expect(document.activeElement).toBe(close);
  rerender(<AuthModal isOpen={true} onClose={latestClose} />);
  fireEvent.keyDown(close, { key: 'Escape' });
  expect(latestClose).toHaveBeenCalledTimes(1);
  expect(initialClose).not.toHaveBeenCalled();
  rerender(<AuthModal isOpen={false} onClose={latestClose} />);
  expect(document.activeElement).toBe(opener);
  fireEvent.keyDown(opener, { key: 'Escape' });
  expect(latestClose).toHaveBeenCalledTimes(1);
  opener.remove();
});
