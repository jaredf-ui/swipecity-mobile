import React from 'react';
import { T } from '../theme';

// Bottom Navigation Component: Transit look. Same buttons and behavior as before
// (Buy/Sell mode switch, Chats, Help in buyer mode, Profile).
const Badge = ({ count }) => (count > 0 ? (
  <span style={{
    position: 'absolute',
    top: '-6px',
    right: '-10px',
    background: T.yellow,
    color: T.ink,
    border: `2px solid ${T.ink}`,
    borderRadius: '10px',
    minWidth: '20px',
    height: '20px',
    padding: '0 5px',
    fontSize: '11px',
    fontWeight: 900,
    lineHeight: '16px',
    textAlign: 'center',
    boxSizing: 'border-box'
  }}>
    {count > 9 ? '9+' : count}
  </span>
) : null);

const Icon = ({ name, color }) => {
  const common = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: color, strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (name === 'chats') return <svg {...common}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>;
  if (name === 'help') return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14" /><path d="M12 17.5v.01" /></svg>;
  return <svg {...common}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>;
};

const NavButton = ({ active, label, icon, onClick, children }) => (
  <button
    onClick={onClick}
    aria-current={active ? 'page' : undefined}
    style={{
      background: 'none',
      border: 'none',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '2px',
      cursor: 'pointer',
      minWidth: '56px',
      minHeight: '48px',
      padding: '4px',
      color: active ? T.ink : T.muted,
      fontFamily: T.font,
      boxShadow: active ? `inset 0 -3px 0 ${T.yellow}` : 'none'
    }}
  >
    <span style={{ position: 'relative', display: 'flex' }}>
      <Icon name={icon} color={active ? T.ink : T.muted} />
      {children}
    </span>
    <span style={{ fontSize: '11px', fontWeight: active ? 800 : 600 }}>{label}</span>
  </button>
);

const BottomNavigation = ({ currentView, currentMode, onViewChange, onModeChange, onShowTutorial, chatBadge = 0, sellBadge = 0 }) => {
  // Detect if we're on Android (Capacitor provides this info)
  const isAndroid = /android/i.test(navigator.userAgent) || window.Capacitor?.getPlatform?.() === 'android';

  // Android needs extra padding for system navigation bar
  const bottomPadding = isAndroid
    ? 'max(48px, env(safe-area-inset-bottom))' // 48px for Android nav bar
    : 'max(8px, env(safe-area-inset-bottom))';  // iOS uses safe area

  const modeButton = (mode, label, badge) => {
    const active = currentMode === mode;
    return (
      <button
        onClick={() => onModeChange(mode)}
        aria-pressed={active}
        style={{
          background: active ? T.yellow : 'transparent',
          color: active ? T.ink : T.paper,
          border: 'none',
          borderRadius: '999px',
          minHeight: '36px',
          padding: '0 16px',
          fontSize: '13px',
          fontWeight: 800,
          fontFamily: T.font,
          cursor: 'pointer',
          position: 'relative',
          transition: 'background 0.2s ease'
        }}
      >
        {label}
        {!active && <Badge count={badge} />}
      </button>
    );
  };

  return (
    <div style={{
      position: 'fixed',
      bottom: 0,
      left: 0,
      right: 0,
      background: T.paper,
      borderTop: `2px solid ${T.ink}`,
      display: 'flex',
      alignItems: 'center',
      paddingBottom: bottomPadding,
      paddingTop: '6px',
      zIndex: 1000,
      fontFamily: T.font
    }}>
      {/* Mode Toggle (Buy/Sell) */}
      <div style={{ flex: 2, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '0 6px' }}>
        <div style={{ display: 'flex', background: T.ink, borderRadius: '999px', padding: '4px' }}>
          {modeButton('buyer', 'Buy', 0)}
          {modeButton('seller', 'Sell', sellBadge)}
        </div>
      </div>

      {/* View Navigation */}
      <div style={{ flex: 2, display: 'flex', justifyContent: 'space-around', alignItems: 'center' }}>
        <NavButton active={currentView === 'chats'} label="Chats" icon="chats" onClick={() => onViewChange('chats')}>
          <Badge count={chatBadge} />
        </NavButton>

        {/* Help button only shown in buyer mode */}
        {currentMode === 'buyer' && (
          <NavButton active={false} label="Help" icon="help" onClick={onShowTutorial} />
        )}

        <NavButton active={currentView === 'profile'} label="Profile" icon="profile" onClick={() => onViewChange('profile')} />
      </div>
    </div>
  );
};

export default BottomNavigation;
