import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.jaredfeeny.swipecity',
  appName: 'SwipeCity',
  webDir: 'apps/web/build',
  server: {
    cleartext: true,
    allowNavigation: [
      '*',
      'https://firebasestorage.googleapis.com',
      'https://*.googleapis.com',
      'https://storage.googleapis.com'
    ]
  },
  ios: {
    scheme: 'SwipeCity',
    contentInset: 'never', // Paired with viewport-fit=cover and CSS safe areas.
    backgroundColor: '#111111',
    allowsLinkPreview: false,
    scrollEnabled: true,
    webSecurity: true,
    allowsInlineMediaPlayback: true,
    allowsBackForwardNavigationGestures: true
  },
  plugins: {
    // Android: keep the WebView usable above the docked IME in edge-to-edge mode.
    Keyboard: { resizeOnFullScreen: true },
    SplashScreen: {
      launchShowDuration: 500,
      launchAutoHide: true,
      backgroundColor: '#111111',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      androidSpinnerStyle: 'large',
      iosSpinnerStyle: 'small',
      spinnerColor: '#ffffff',
      splashFullScreen: true,
      splashImmersive: true
    },
    StatusBar: {
      style: 'light',
      backgroundColor: '#111111'
    }
  }
};

export default config;
