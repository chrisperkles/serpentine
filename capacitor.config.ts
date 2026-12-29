// The iOS app (docs/ios.md): Capacitor serves dist/ inside a web view. `npm run ios:sync` copies a new build in.

import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'at.skyline.serpentine',
  appName: 'Serpentine',
  webDir: 'dist',
  // behind the web view while it starts (styles.css --ink)
  backgroundColor: '#0d1b24',
  // `cap sync` writes the project's iOS 27 minimum into Package.swift, and Swift tools before 6.4 don't know it
  experimental: { ios: { spm: { swiftToolsVersion: '6.4' } } },
  plugins: {
    // light status bar text on the dark app
    SystemBars: { style: 'DARK' },
  },
};

export default config;
