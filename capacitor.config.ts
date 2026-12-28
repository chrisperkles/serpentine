// The iOS app (docs/ios.md): Capacitor serves dist/ inside a web view. `npm run ios:sync` copies a new build in.

import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'at.skyline.serpentine',
  appName: 'Serpentine',
  webDir: 'dist',
  // behind the web view while it starts (styles.css --ink)
  backgroundColor: '#0d1b24',
  plugins: {
    // light status bar text on the dark app
    SystemBars: { style: 'DARK' },
  },
};

export default config;
