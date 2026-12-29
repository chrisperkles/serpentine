// Email and password, and what they open: the key to the vault (seal.ts), kept sealed on the server. Neither
// of the two leaves the device. The server finds the account by a fingerprint of the email and gets a proof
// made from the password, so it can't send a new password by mail either: that takes the recovery code, or a
// device that is still logged in.

import { fromBase64, toBase64, toHex } from './base64.ts';

/** OWASP's figure for PBKDF2-SHA256. Under a second on a phone, and as long for every guess at a password. */
const ROUNDS = 600_000;
export const MIN_PASSWORD = 10;

const bytes = (s: string) => new TextEncoder().encode(s);

export const normalizeEmail = (s: string) => s.trim().toLowerCase();
export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(s));

export interface AccountKeys {
  id: string;
  token: string;
  /** The vault's key, sealed with the password. */
  wrap(code: string): Promise<string>;
  unwrap(sealed: string): Promise<string>;
}

/** Where the account of an email is. */
export async function accountId(email: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', bytes(`serpentine-account-v1:${normalizeEmail(email)}`));
  return toHex(new Uint8Array(h).subarray(0, 16));
}

export async function accountKeys(email: string, password: string, rounds = ROUNDS): Promise<AccountKeys> {
  const id = await accountId(email);
  // the same characters typed on another keyboard may be other bytes
  const typed = await crypto.subtle.importKey('raw', bytes(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const stretched = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(`serpentine-account-v1:${normalizeEmail(email)}`), iterations: rounds }, typed, 256);
  const root = await crypto.subtle.importKey('raw', stretched, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const from = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: bytes(info) });
  const token = new Uint8Array(await crypto.subtle.deriveBits(from('token'), root, 256));
  const key = await crypto.subtle.deriveKey(from('wrap'), root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const additionalData = bytes(id);
  return {
    id,
    token: toBase64(token),
    async wrap(code) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, bytes(code)));
      return toBase64(new Uint8Array([...iv, ...sealed]));
    },
    async unwrap(text) {
      const all = fromBase64(text);
      return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12), additionalData }, key, all.subarray(12)));
    },
  };
}
