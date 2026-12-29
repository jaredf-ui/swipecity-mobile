// Crash and error reports from real phones (Sentry). Off until SENTRY_DSN is
// set: create a free project at sentry.io (platform: Capacitor), paste its
// DSN below. A DSN is safe to ship in the app (it only allows sending events).
//
// Privacy: no IP or user data is attached (sendDefaultPii: false), console
// breadcrumbs are off (logs can contain emails and message text), and only
// the anonymous Firebase uid is set as the user id. Turning this on means
// declaring "Crash Data" (not linked to identity) in App Store privacy.
export const SENTRY_DSN = '';

let sentry = null;

export async function initMonitoring() {
  if (!SENTRY_DSN || process.env.NODE_ENV !== 'production' || sentry) return;
  try {
    const [Sentry, SentryReact] = await Promise.all([
      import('@sentry/capacitor'),
      import('@sentry/react'),
    ]);
    Sentry.init({
      dsn: SENTRY_DSN,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      integrations: (defaults) => defaults.filter((i) => i.name !== 'Breadcrumbs').concat(
        SentryReact.breadcrumbsIntegration({ console: false })
      ),
      beforeSend(event) {
        if (event.user) event.user = { id: event.user.id };
        return event;
      },
    }, SentryReact.init);
    sentry = Sentry;
  } catch (e) {
    console.warn('monitoring init skipped:', e?.message);
  }
}

export function reportError(error, context) {
  try { sentry?.captureException(error, context ? { extra: context } : undefined); } catch (e) { /* never break the app */ }
}

export function setMonitoringUser(uid) {
  try { sentry?.setUser(uid ? { id: uid } : null); } catch (e) { /* ignore */ }
}
