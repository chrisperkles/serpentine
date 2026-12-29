// One account: the sealed key to a vault, handed to whoever proves they know the password. No email address,
// no password, nothing to read. Free of Cloudflare like core.ts, for the same tests.

import { EXPIRES_MS, SYNC_PROTOCOL, isVaultId, type AccountOp } from '../../../src/sync/protocol.ts';
import { VaultError, type VaultStore } from './core.ts';

/** Wrong passwords in a row before the account makes you wait, a minute at first and an hour at most. */
export const FREE_TRIES = 10;
const MINUTE = 60_000;

interface Account {
  token: string;
  owner: string;
  key: string;
  vault: string;
  tries: number;
  until: number;
}

const isKey = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 400;

export interface AccountInput {
  v?: unknown;
  key?: unknown;
  vault?: unknown;
  /** Hashes of what the device sent. */
  token: string;
  owner?: string;
  next?: string;
}

export class AccountCore {
  private store: VaultStore;
  private now: () => number;

  constructor(store: VaultStore, now: () => number = Date.now) {
    this.store = store;
    this.now = now;
  }

  run(op: AccountOp, req: AccountInput): unknown {
    if (req.v !== SYNC_PROTOCOL) throw new VaultError('version');
    const a = this.read();
    if (op === 'create') {
      if (a) throw new VaultError('taken');
      if (!isKey(req.key) || !req.owner || typeof req.vault !== 'string' || !isVaultId(req.vault)) throw new VaultError('bad');
      const { key, owner, vault } = req;
      this.store.tx(() => {
        this.store.sql('CREATE TABLE account (token TEXT NOT NULL, owner TEXT NOT NULL, key TEXT NOT NULL, vault TEXT NOT NULL, tries INTEGER NOT NULL, until INTEGER NOT NULL)');
        this.store.sql('INSERT INTO account (token, owner, key, vault, tries, until) VALUES (?, ?, ?, ?, 0, 0)', req.token, owner, key, vault);
      });
      this.store.setAlarm(this.now() + EXPIRES_MS);
      return {};
    }
    // no account and a wrong password get the same answer
    if (!a) throw new VaultError('denied');
    if (op === 'login') return this.login(a, req.token);
    // these two take the vault's key itself, not the password
    if (a.owner !== req.token) throw new VaultError('denied');
    if (op === 'delete') {
      this.store.clear();
      return {};
    }
    if (!isKey(req.key) || !req.next) throw new VaultError('bad');
    this.store.sql('UPDATE account SET token = ?, key = ?, tries = 0, until = 0', req.next, req.key);
    return {};
  }

  vault(): string | null {
    return this.read()?.vault ?? null;
  }

  /** Take the account away for someone who can't log in any more (docs/sync.md). Its vault goes first. */
  erase() {
    this.store.clear();
  }

  /** Goes with its vault. `alive`: whether that is still there. */
  async alarm(alive: (vault: string) => Promise<boolean>) {
    const a = this.read();
    if (!a) return;
    if (await alive(a.vault)) this.store.setAlarm(this.now() + EXPIRES_MS);
    else this.store.clear();
  }

  private login(a: Account, token: string) {
    if (a.until > this.now()) throw new VaultError('locked');
    if (a.token !== token) {
      const tries = a.tries + 1;
      const wait = tries < FREE_TRIES ? 0 : Math.min(60, 2 ** (tries - FREE_TRIES)) * MINUTE;
      this.store.sql('UPDATE account SET tries = ?, until = ?', tries, wait ? this.now() + wait : 0);
      throw new VaultError(wait ? 'locked' : 'denied');
    }
    if (a.tries) this.store.sql('UPDATE account SET tries = 0, until = 0');
    return { key: a.key };
  }

  private read(): Account | null {
    if (![...this.store.sql("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'account'")].length) return null;
    return ([...this.store.sql('SELECT token, owner, key, vault, tries, until FROM account')][0] as unknown as Account | undefined) ?? null;
  }
}
