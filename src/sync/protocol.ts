// What a device and the sync server (relay/src/sync) say to each other. The server keeps sealed items: it
// knows how many there are, how big they are and in which order they came, and nothing of what is in them.

export const SYNC_PROTOCOL = 1;

/** Sizes in bytes of the sealed data. An hour's ride is about 25 KB. */
export const LIMITS = {
  /** One item. */
  item: 1_000_000,
  /** Everything one code holds. */
  vault: 50_000_000,
  /** Items one code holds, deleted ones included. */
  items: 20_000,
  /** One page of a pull, and one push. */
  page: 1_000_000,
  /** Items in one push. */
  push: 200,
  /** A request's text: a push in base64 with some room for its ids. */
  body: 3_000_000,
};

/** The online copy goes when no device has asked for it for this long. */
export const EXPIRES_MS = 400 * 86_400_000;

export const isVaultId = (s: string) => /^[0-9a-f]{32}$/.test(s);
export const isItemId = isVaultId;

export type SyncOp = 'create' | 'pull' | 'push' | 'delete';
export const isSyncOp = (s: string): s is SyncOp => s === 'create' || s === 'pull' || s === 'push' || s === 'delete';

/** An account is a sealed copy of the key to one vault, found by a fingerprint of the email. */
export type AccountOp = 'create' | 'login' | 'password' | 'delete';
export const isAccountOp = (s: string): s is AccountOp => s === 'create' || s === 'login' || s === 'password' || s === 'delete';

/** Every request. It is sent as plain text, so a browser asks the server once instead of twice (no preflight). */
export interface SyncRequest {
  v: number;
  token: string;
}

export interface PullRequest extends SyncRequest {
  /** The last change this device knows of. */
  since: number;
}

export interface WireItem {
  id: string;
  /** Counts up with every stored change in the vault. */
  seq: number;
  /** Sealed (src/sync/seal.ts), base64. */
  data: string;
}

export interface PullReply {
  items: WireItem[];
  /** Ask from here next time. */
  cursor: number;
  more: boolean;
}

export interface PushRequest extends SyncRequest {
  /** `base` is the change this one builds on, 0 for something new; the server refuses it if another device was faster. */
  items: { id: string; base: number; data: string }[];
}

export interface PushReply {
  /** The vault's last change before this push. */
  head: number;
  /** The vault's last change now. */
  cursor: number;
  stored: [id: string, seq: number][];
  refused: string[];
}

export interface AccountRequest extends SyncRequest {
  /** create, password: the vault's key, sealed with the password. */
  key?: string;
  /** create: proof for later that someone holds the vault's key, and which vault it is. */
  owner?: string;
  vault?: string;
  /** password: `token` is the owner's proof there, this the new password's. */
  next?: string;
}

export interface LoginReply {
  key: string;
}

/** taken: the email has an account. locked: too many wrong passwords. gone: no vault with that code. denied: wrong key. full: over the limits. busy: too many requests. */
export type SyncErrorCode = 'gone' | 'denied' | 'taken' | 'locked' | 'full' | 'busy' | 'version' | 'bad';

export const ERROR_STATUS: Record<SyncErrorCode, number> = { gone: 404, denied: 403, taken: 409, locked: 429, full: 507, busy: 429, version: 426, bad: 400 };
