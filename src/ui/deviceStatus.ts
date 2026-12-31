import type { ConnectionState } from '../devices/types.ts';

/** How a connection looks everywhere: the dot (`.st-…` in styles.css) and the word next to it. */
export const STATUS = {
  disconnected: { dot: 'st-off', label: 'Not connected' },
  searching: { dot: 'st-look', label: 'Searching' },
  connecting: { dot: 'st-look', label: 'Connecting' },
  connected: { dot: 'st-on', label: 'Connected' },
  reconnecting: { dot: 'st-lost', label: 'Reconnecting' },
} as const satisfies Record<ConnectionState, { dot: string; label: string }>;
