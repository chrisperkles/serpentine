// One rider's online copy: sealed items in SQLite, each with the number of the change that wrote it. Kept free
// of Cloudflare so scripts/test-sync.ts can run it on Node's SQLite. Everything here is synchronous, so two
// devices can't get in each other's way halfway through a push.

import { fromBase64, toBase64 } from '../../../src/sync/base64.ts';
import {
  EXPIRES_MS, LIMITS, SYNC_PROTOCOL, isItemId,
  type PullReply, type PushReply, type SyncErrorCode, type SyncOp,
} from '../../../src/sync/protocol.ts';

export interface VaultStore {
  sql(query: string, ...params: (string | number | Uint8Array)[]): Iterable<Record<string, unknown>>;
  /** Run it all or nothing. */
  tx<T>(fn: () => T): T;
  clear(): void;
  setAlarm(at: number): void;
}

/** Turned into a status code and `{ error }` by the worker. */
export class VaultError extends Error {
  code: SyncErrorCode;
  constructor(code: SyncErrorCode) {
    super(code);
    this.code = code;
  }
}

interface Meta {
  token: string;
  seq: number;
  bytes: number;
  items: number;
  used: number;
}

const DAY = 86_400_000;
const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

export class VaultCore {
  private store: VaultStore;
  private now: () => number;

  constructor(store: VaultStore, now: () => number = Date.now) {
    this.store = store;
    this.now = now;
  }

  /** `token` is the hash of the one the device sent: the server keeps nothing that would open the door. */
  run(op: SyncOp, token: string, req: Record<string, unknown>): unknown {
    if (req.v !== SYNC_PROTOCOL) throw new VaultError('version');
    const meta = this.meta();
    if (op === 'create') return this.create(meta, token);
    if (!meta) throw new VaultError('gone');
    if (meta.token !== token) throw new VaultError('denied');
    if (op === 'delete') {
      this.store.clear();
      return {};
    }
    this.touch(meta);
    return op === 'pull' ? this.pull(meta, req.since) : this.push(meta, req.items);
  }

  exists(): boolean {
    return this.meta() !== null;
  }

  /** With its account, see AccountCore.erase. */
  erase() {
    this.store.clear();
  }

  /** Nobody has asked for this copy for over a year. */
  alarm() {
    const meta = this.meta();
    if (!meta) return;
    if (this.now() - meta.used >= EXPIRES_MS) this.store.clear();
    else this.store.setAlarm(meta.used + EXPIRES_MS);
  }

  private meta(): Meta | null {
    // a wrong code must not leave tables behind, so they are only made in create()
    if (![...this.store.sql("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'vault'")].length) return null;
    return ([...this.store.sql('SELECT token, seq, bytes, items, used FROM vault')][0] as unknown as Meta | undefined) ?? null;
  }

  private create(meta: Meta | null, token: string) {
    // the same device asking again because the first answer got lost
    if (meta) {
      if (meta.token === token && meta.seq === 0) return {};
      throw new VaultError('denied');
    }
    this.store.tx(() => {
      this.store.sql('CREATE TABLE vault (token TEXT NOT NULL, seq INTEGER NOT NULL, bytes INTEGER NOT NULL, items INTEGER NOT NULL, used INTEGER NOT NULL)');
      this.store.sql('CREATE TABLE items (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, data BLOB NOT NULL)');
      this.store.sql('CREATE UNIQUE INDEX items_seq ON items (seq)');
      this.store.sql('INSERT INTO vault (token, seq, bytes, items, used) VALUES (?, 0, 0, 0, ?)', token, this.now());
    });
    this.store.setAlarm(this.now() + EXPIRES_MS);
    return {};
  }

  /** Remember that the copy is in use, once a day at most: every write counts towards the free plan. */
  private touch(meta: Meta) {
    if (this.now() - meta.used < DAY) return;
    this.store.sql('UPDATE vault SET used = ?', this.now());
  }

  private pull(meta: Meta, since: unknown): PullReply {
    if (!isCount(since)) throw new VaultError('bad');
    const items: PullReply['items'] = [];
    let bytes = 0;
    for (const row of this.store.sql('SELECT id, seq, data FROM items WHERE seq > ? ORDER BY seq', since)) {
      const data = new Uint8Array(row.data as ArrayBuffer | Uint8Array);
      if (items.length && bytes + data.length > LIMITS.page) return { items, cursor: items[items.length - 1]!.seq, more: true };
      bytes += data.length;
      items.push({ id: row.id as string, seq: row.seq as number, data: toBase64(data) });
    }
    return { items, cursor: meta.seq, more: false };
  }

  private push(meta: Meta, input: unknown): PushReply {
    if (!Array.isArray(input) || input.length > LIMITS.push) throw new VaultError('bad');
    const items = input.map((x: { id?: unknown; base?: unknown; data?: unknown } | null) => {
      if (typeof x?.id !== 'string' || !isItemId(x.id) || !isCount(x.base) || typeof x.data !== 'string') throw new VaultError('bad');
      let data: Uint8Array;
      try {
        data = fromBase64(x.data);
      } catch {
        throw new VaultError('bad');
      }
      if (!data.length) throw new VaultError('bad');
      if (data.length > LIMITS.item) throw new VaultError('full');
      return { id: x.id, base: x.base, data };
    });
    return this.store.tx(() => {
      let { seq, bytes, items: count } = meta;
      const stored: PushReply['stored'] = [];
      const refused: string[] = [];
      for (const it of items) {
        const old = [...this.store.sql('SELECT seq, length(data) AS size FROM items WHERE id = ?', it.id)][0] as { seq: number; size: number } | undefined;
        if ((old?.seq ?? 0) !== it.base) {
          refused.push(it.id);
          continue;
        }
        bytes += it.data.length - (old?.size ?? 0);
        if (!old) count++;
        // a smaller version of something always fits, so a full copy can still be tidied up
        if ((bytes > LIMITS.vault && it.data.length > (old?.size ?? 0)) || count > LIMITS.items) throw new VaultError('full');
        this.store.sql('INSERT INTO items (id, seq, data) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET seq = excluded.seq, data = excluded.data', it.id, ++seq, it.data);
        stored.push([it.id, seq]);
      }
      if (stored.length) this.store.sql('UPDATE vault SET seq = ?, bytes = ?, items = ?', seq, bytes, count);
      return { head: meta.seq, cursor: seq, stored, refused };
    });
  }
}
