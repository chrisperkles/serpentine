/** What the desktop app offers the page (electron/preload.ts). Missing in a browser and on iOS. */
export interface Desktop {
  fitName?: (id: string) => Promise<string | null>;
  dragFit?: (id: string) => Promise<boolean>;
  about?: () => Promise<{ machine: string[]; log: string[] }>;
  /** A ride is open: no update check until it is over. */
  riding?: (on: boolean) => void;
  /** Answers in a dialog of its own. */
  checkForUpdates?: () => Promise<void>;
  copyDiagnostics?: () => Promise<void>;
  showLog?: () => Promise<void>;
}

export const desktop = (): Desktop | undefined => (globalThis as { serpentineApp?: Desktop }).serpentineApp;
