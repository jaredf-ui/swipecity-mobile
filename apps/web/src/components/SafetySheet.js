import React, { useState } from 'react';
import { T } from '../theme';

// "Report or block" sheet for a chat. Report sends a report to the team;
// Block hides the other person's listings and chats for this user.
const REASONS = ['Harassment or abuse', 'Scam or fraud', 'Inappropriate messages or photos', 'Spam', 'Other'];

const SafetySheet = ({ name, onReport, onBlock, onClose }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);

  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };

  const btn = (primary) => ({
    width: '100%', minHeight: '48px', borderRadius: '24px', fontSize: '15px', fontWeight: 800,
    cursor: busy ? 'default' : 'pointer', border: `2px solid ${T.ink}`,
    background: primary ? T.ink : T.paper, color: primary ? T.paper : T.ink, opacity: busy ? 0.6 : 1
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Report or block ${name}`}
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 3000, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: T.paper, width: '100%', maxWidth: '480px', borderRadius: '20px 20px 0 0', padding: '22px 20px', paddingBottom: 'max(22px, env(safe-area-inset-bottom))', fontFamily: T.font, color: T.ink }}
      >
        {!confirmBlock ? (
          <>
            <h2 style={{ margin: '0 0 4px', fontSize: '20px', fontWeight: 900 }}>Report or block {name}</h2>
            <p style={{ margin: '0 0 14px', fontSize: '14px', color: T.muted }}>We review reports within 24 hours. {name} won't know you reported them.</p>
            <div style={{ marginBottom: '16px' }}>
              {REASONS.map(r => (
                <label key={r} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 0', fontSize: '15px', cursor: 'pointer' }}>
                  <input type="radio" name="safety-reason" value={r} checked={reason === r} onChange={() => setReason(r)} style={{ width: '18px', height: '18px' }} />
                  {r}
                </label>
              ))}
            </div>
            <div style={{ display: 'grid', gap: '10px' }}>
              <button type="button" disabled={!reason || busy} onClick={() => run(() => onReport(reason))} style={{ ...btn(true), opacity: !reason || busy ? 0.4 : 1 }}>
                Report {name}
              </button>
              <button type="button" disabled={busy} onClick={() => setConfirmBlock(true)} style={btn(false)}>
                Block {name}
              </button>
              <button type="button" onClick={onClose} style={{ ...btn(false), border: 'none' }}>Cancel</button>
            </div>
          </>
        ) : (
          <>
            <h2 style={{ margin: '0 0 8px', fontSize: '20px', fontWeight: 900 }}>Block {name}?</h2>
            <p style={{ margin: '0 0 18px', fontSize: '14px', color: T.muted, lineHeight: 1.45 }}>
              You won't see their listings or chats anymore.{reason ? ` We'll also send your report (${reason.toLowerCase()}).` : ''}
            </p>
            <div style={{ display: 'grid', gap: '10px' }}>
              <button type="button" disabled={busy} onClick={() => run(() => onBlock(reason))} style={{ ...btn(true), background: '#D92D20', borderColor: '#D92D20' }}>
                {busy ? 'Blocking…' : `Block ${name}`}
              </button>
              <button type="button" onClick={() => setConfirmBlock(false)} style={btn(false)}>Back</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default SafetySheet;
