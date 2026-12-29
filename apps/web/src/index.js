import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/inter-tight/400.css';
import '@fontsource/inter-tight/600.css';
import '@fontsource/inter-tight/700.css';
import '@fontsource/inter-tight/800.css';
import '@fontsource/inter-tight/900.css';
import './index.css';

import reportWebVitals from './reportWebVitals';
import { AuthProvider } from './contexts/AuthContextNative';

// Import the main app
import App from './App';
import { initMonitoring } from './services/monitoring';

// Crash reports (no-op until SENTRY_DSN is set in services/monitoring.js).
initMonitoring();

// Store builds: silence routine logs. Many of them include emails, user ids
// and message text that shouldn't end up in device logs. Warnings and errors
// still show.
if (process.env.NODE_ENV === 'production') {
  // eslint-disable-next-line no-console
  console.log = () => {};
  // eslint-disable-next-line no-console
  console.debug = () => {};
  // eslint-disable-next-line no-console
  console.info = () => {};
}

// Simple app wrapper - let AuthContext handle all the complexity
function AppWithAuth() {
  return (
    <AuthProvider>
      <App />
    </AuthProvider>
  );
}

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <AppWithAuth />
  </React.StrictMode>
);

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();
