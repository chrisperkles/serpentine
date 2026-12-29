// The key to a rider's online copy and what it opens. Vault id, access token and the encryption key all come
// from it, so the server never sees anything that could open an item. An account (account.ts) keeps it sealed
// with the password; written down, it is the recovery code.

import { CODE_ALPHABET } from '../net/protocol.ts';
import { fromBase64, toBase64, toHex } from './base64.ts';

/** 19 random characters (95 bits) and one that catches typing errors. */
export const CODE_CHARS = 20;
const GROUP = 4;
/** First byte of a sealed item, so a later format can be told apart. */
const FORMAT = 1;
const IV = 12;

const bytes = (s: string) => new TextEncoder().encode(s);

function checkChar(body: string): string {
  let sum = 0;
  // the weight is odd, so any single wrong character and most swapped neighbours change the sum
  for (let i = 0; i < body.length; i++) sum += CODE_ALPHABET.indexOf(body[i]!) * (2 * i + 1);
  return CODE_ALPHABET[sum % CODE_ALPHABET.length]!;
}

export function newCode(): string {
  // the alphabet has 32 characters, so the low five bits pick one without favouring any
  const body = Array.from(crypto.getRandomValues(new Uint8Array(CODE_CHARS - 1)), (b) => CODE_ALPHABET[b & 31]!).join('');
  return body + checkChar(body);
}

/** What someone typed or pasted: any case, spaces and dashes; O and I are read as nothing we ever print. */
export function normalizeSyncCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isSyncCode(code: string): boolean {
  return code.length === CODE_CHARS && [...code].every((c) => CODE_ALPHABET.includes(c)) && checkChar(code.slice(0, -1)) === code.at(-1);
}

/** ABCD-EFGH-JKLM-NPQR-STUV */
export function formatCode(code: string): string {
  return code.match(new RegExp(`.{1,${GROUP}}`, 'g'))?.join('-') ?? '';
}

/** A sealed item this version can't open: written by a newer Serpentine. */
export class NewerFormat extends Error {}

export interface VaultKeys {
  vault: string;
  token: string;
  /** Proves to the account that someone holds the key, to set a new password or delete it. */
  owner: string;
  /** The server's name for an item: tells it nothing about the item, and is the same on every device. */
  itemId(key: string): Promise<string>;
  seal(key: string, value: unknown): Promise<string>;
  /** Throws when the data isn't what this code sealed under this id. */
  open(id: string, data: string): Promise<{ key: string; value: unknown; gone: boolean }>;
}

/** Without these (an old iPad, a page that isn't https or localhost) there is no sync. */
export const canSync = () => typeof crypto !== 'undefined' && !!crypto.subtle && typeof CompressionStream !== 'undefined';

const pipe = async (data: Uint8Array<ArrayBuffer>, via: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(via)).arrayBuffer());

export async function vaultKeys(code: string): Promise<VaultKeys> {
  const root = await crypto.subtle.importKey('raw', bytes(code), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const from = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: bytes('serpentine-sync-v1'), info: bytes(info) });
  const bits = async (info: string, n: number) => new Uint8Array(await crypto.subtle.deriveBits(from(info), root, n));
  const [vault, token, owner, names, data] = await Promise.all([
    bits('vault', 128),
    bits('token', 256),
    bits('owner', 256),
    crypto.subtle.deriveKey(from('names'), root, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
    crypto.subtle.deriveKey(from('data'), root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
  ]);
  const itemId = async (key: string) => toHex(new Uint8Array(await crypto.subtle.sign('HMAC', names, bytes(key))).subarray(0, 16));
  return {
    vault: toHex(vault),
    token: toBase64(token),
    owner: toBase64(owner),
    itemId,
    async seal(key, value) {
      // the key travels inside, so another device can read what the id stands for; a deleted item has no value
      const plain = await pipe(bytes(JSON.stringify(value === undefined ? { k: key, gone: 1 } : { k: key, v: value })), new CompressionStream('gzip'));
      const iv = crypto.getRandomValues(new Uint8Array(IV));
      // bound to its id, so the server can't hand out one item as another
      const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes(await itemId(key)) }, data, plain));
      const out = new Uint8Array(1 + IV + sealed.length);
      out[0] = FORMAT;
      out.set(iv, 1);
      out.set(sealed, 1 + IV);
      return toBase64(out);
    },
    async open(id, text) {
      const all = fromBase64(text);
      if (all[0] !== FORMAT) throw new NewerFormat(`format ${all[0]}`);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(1, 1 + IV), additionalData: bytes(id) }, data, all.subarray(1 + IV));
      const it = JSON.parse(new TextDecoder().decode(await pipe(new Uint8Array(plain), new DecompressionStream('gzip')))) as { k: string; v?: unknown; gone?: 1 };
      return { key: it.k, value: it.v, gone: !!it.gone };
    },
  };
}
