// The account in the running app: creating one, logging in and out, and the sync that comes with it. Without
// an account none of this does anything and everything stays on the device. The sync waits while someone
// rides, and only one tab of the app does it at a time.

import { noteProblem } from '../problems.ts';
import { activeProfile, listProfiles } from '../sim/profiles.ts';
import {
  SyncError, freshState, lookInside, newRiderId, syncOnce,
  type Fetched, type Post, type Progress, type RemoteRider, type SyncState,
} from './engine.ts';
import { MIN_PASSWORD, accountId, accountKeys, easyPassword, isEmail, normalizeEmail } from './account.ts';
import { local } from './local.ts';
import { SYNC_PROTOCOL, type AccountOp, type LoginReply, type SyncErrorCode } from './protocol.ts';
import { canSync, isSyncCode, newCode, normalizeSyncCode, vaultKeys } from './seal.ts';
import { STATE_KEY, arrived, deletions, noteDeleted, onLocalChange } from './signal.ts';

const DEFAULT_SERVER = 'https://serpentine-sync.skyline-media.workers.dev';

/** ?sync=http://127.0.0.1:8788 for a local server (`npm run dev:sync` in relay/). Only on this computer: a link
 * from elsewhere must not be able to send the keys to another server. */
function server(): string {
  const own = new URLSearchParams(location.search).get('sync');
  try {
    if (own && ['127.0.0.1', 'localhost'].includes(new URL(own).hostname)) return own.replace(/\/$/, '');
  } catch {
    /* not an address */
  }
  return DEFAULT_SERVER;
}

/** After a change, so that several in a row go out together. */
const SETTLE_MS = 5_000;
/** Coming back to the app looks for changes, but not on every switch of windows. */
const LOOK_AGAIN_MS = 60_000;
const RETRY_MS = [30_000, 120_000, 600_000];

const PROBLEMS: Record<SyncErrorCode | 'offline', string> = {
  offline: 'The sync server can’t be reached. Everything is saved here and syncs when it can.',
  gone: 'This account was deleted. Everything stays on this device.',
  denied: 'The sync server refused this account. Log out and in again.',
  taken: 'There is already an account with this email. Log in instead.',
  locked: 'Too many wrong passwords. Wait a while and try again.',
  full: 'The account is full, so new rides stay on this device.',
  busy: 'The sync server is busy. Trying again shortly.',
  version: 'This Serpentine is too old to sync. Update it to carry on.',
  bad: 'The sync server did not understand this app.',
};

export interface SyncView {
  /** Logged in. */
  on: boolean;
  email: string | null;
  /** The key to everything online, to write down. */
  recovery: string | null;
  running: boolean;
  progress: Progress | null;
  /** Last complete sync, epoch ms. */
  last: number;
  problem: string | null;
}

function load(): SyncState | null {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    return raw ? (JSON.parse(raw) as SyncState) : null;
  } catch {
    return null;
  }
}

async function send(path: string, body: object): Promise<unknown> {
  let res: Response;
  try {
    // a plain string and no headers of our own: the browser asks once, without a preflight
    res = await fetch(`${server()}/${path}`, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  } catch {
    throw new SyncError('offline');
  }
  const reply = (await res.json().catch(() => null)) as { error?: SyncErrorCode } | null;
  if (res.ok && reply) return reply;
  throw new SyncError(reply?.error && reply.error in PROBLEMS ? reply.error : 'offline');
}

const poster =
  (vault: string): Post =>
  (op, body) =>
    send(`vault/${vault}/${op}`, body);
const account = (id: string, op: AccountOp, body: object) => send(`account/${id}/${op}`, { v: SYNC_PROTOCOL, ...body });

/** What is in an account, before anything on this device changes. */
export interface Found {
  email: string;
  code: string;
  riders: RemoteRider[];
  fetched: Fetched;
}

class Sync {
  view: SyncView = this.fresh();
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private started = false;
  private held = false;
  private again = false;
  private failures = 0;
  private lookedAt = 0;

  private fresh(problem: string | null = null): SyncView {
    const s = load();
    return { on: !!s, email: s?.account ?? null, recovery: s?.code ?? null, running: false, progress: null, last: s?.last ?? 0, problem };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  snapshot = () => this.view;

  private show(v: Partial<SyncView>) {
    this.view = { ...this.view, ...v };
    for (const fn of this.listeners) fn();
  }

  /** Once, when the app is up. */
  start() {
    if (this.started) return;
    this.started = true;
    onLocalChange(() => this.request(SETTLE_MS));
    window.addEventListener('online', () => this.request(1000));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && Date.now() - this.lookedAt > LOOK_AGAIN_MS) this.request(500);
    });
    this.request(1500);
  }

  /** While a ride loads and runs, nothing is sent, fetched or written. */
  hold(on: boolean) {
    this.held = on;
    if (!on && this.again) this.request(1000);
  }

  request(ms: number) {
    if (!this.view.on || !canSync()) return;
    this.again = true;
    if (this.held || this.view.running) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), ms);
  }

  /** A new account takes everything on this device along. */
  async createAccount(email: string, password: string): Promise<void> {
    this.check(email, password);
    const code = newCode();
    const [vault, mine] = await Promise.all([vaultKeys(code), accountKeys(email, password)]);
    // the account first: if the rest fails, logging in makes up for it
    await this.saying(async () => account(mine.id, 'create', { token: mine.token, owner: vault.owner, vault: vault.vault, key: await mine.wrap(code) }));
    await this.saying(() => poster(vault.vault)('create', { v: SYNC_PROTOCOL, token: vault.token }));
    this.begin(email, code, Object.fromEntries(listProfiles().map((p) => [p.id, newRiderId()])));
    void this.run();
  }

  async login(email: string, password: string, onItems?: (n: number) => void): Promise<Found> {
    if (!isEmail(email)) throw new Error('Enter the email of your account.');
    const mine = await accountKeys(email, password);
    const { key } = (await this.saying(() => account(mine.id, 'login', { token: mine.token }), {
      denied: 'No account with this email and password.',
    })) as LoginReply;
    return this.look(email, await mine.unwrap(key), onItems);
  }

  /** Forgotten password: the recovery code opens the account and gets a new one. */
  async recover(email: string, recovery: string, password: string, onItems?: (n: number) => void): Promise<Found> {
    this.check(email, password);
    const code = normalizeSyncCode(recovery);
    if (!isSyncCode(code)) throw new Error('That is not a recovery code. It has 20 letters and numbers; check for a typing error.');
    await this.newPassword(email, code, password);
    return this.look(email, code, onItems);
  }

  /** From a device that is logged in; the others stay logged in. */
  async changePassword(password: string): Promise<void> {
    const { email, recovery } = this.view;
    if (!email || !recovery) return;
    this.check(email, password);
    await this.newPassword(email, recovery, password);
  }

  private async newPassword(email: string, code: string, password: string) {
    const [vault, mine] = await Promise.all([vaultKeys(code), accountKeys(email, password)]);
    await this.saying(async () => account(mine.id, 'password', { token: vault.owner, next: mine.token, key: await mine.wrap(code) }), {
      denied: 'This recovery code doesn’t belong to an account with this email.',
    });
  }

  private check(email: string, password: string) {
    if (!isEmail(email)) throw new Error('Enter your email.');
    if (password.length < MIN_PASSWORD) throw new Error(`Use a password of at least ${MIN_PASSWORD} characters.`);
    if (easyPassword(password, email)) throw new Error('This password is easy to guess. A few words in a row make a good one.');
  }

  private async look(email: string, code: string, onItems?: (n: number) => void): Promise<Found> {
    const keys = await vaultKeys(code);
    const { riders, fetched } = await this.saying(async () => {
      try {
        return await lookInside(keys, poster(keys.vault), onItems);
      } catch (e) {
        if (!(e instanceof SyncError) || e.code !== 'gone') throw e;
        // not used for over a year, or never finished: start again with what is here
        await poster(keys.vault)('create', { v: SYNC_PROTOCOL, token: keys.token });
        return { riders: [], fetched: { items: [], cursor: 0 } };
      }
    });
    return { email, code, riders, fetched };
  }

  /** Bring this device and the account together. `who`: which rider in the account each one here is, null for
   * someone new; their rides, plans, workouts and routes all go along (match.ts). */
  async merge(found: Found, who: Record<string, string | null>): Promise<void> {
    this.begin(found.email, found.code, Object.fromEntries(listProfiles().map((p) => [p.id, who[p.id] ?? newRiderId()])));
    await this.run(found.fetched);
  }

  /** This device only; it keeps everything. */
  logout(problem: string | null = null) {
    if (this.timer) clearTimeout(this.timer);
    localStorage.removeItem(STATE_KEY);
    deletions.forget(deletions.list());
    this.view = this.fresh(problem);
    this.show({});
  }

  /** The account and everything online; every device keeps what it has. */
  async deleteAccount(): Promise<void> {
    const { email, recovery } = this.view;
    if (!email || !recovery) return;
    const [vault, id] = await Promise.all([vaultKeys(recovery), accountId(email)]);
    const unlessGone = (e: unknown) => {
      if (!(e instanceof SyncError) || (e.code !== 'gone' && e.code !== 'denied')) throw e;
    };
    // both, also when an earlier try got only halfway
    await this.saying(async () => {
      await poster(vault.vault)('delete', { v: SYNC_PROTOCOL, token: vault.token }).catch(unlessGone);
      await account(id, 'delete', { token: vault.owner }).catch(unlessGone);
    });
    this.logout();
  }

  /** Before a rider is removed in the app: they go on every device. */
  riderRemoved(profile: string) {
    const id = load()?.riders[profile];
    if (id) noteDeleted(`rider:${id}`);
  }

  private begin(email: string, code: string, riders: Record<string, string>) {
    // deletions from an earlier login mean nothing here
    deletions.forget(deletions.list());
    localStorage.setItem(STATE_KEY, JSON.stringify({ ...freshState(code, riders), account: normalizeEmail(email) } satisfies SyncState));
    this.view = this.fresh();
    this.show({});
  }

  /** The server's answers as sentences, for things someone is waiting for. */
  private async saying<T>(fn: () => Promise<T>, own: Partial<Record<SyncErrorCode, string>> = {}): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof SyncError) || e.code === 'paused') throw e;
      noteProblem('[sync] refused:', e.code);
      if (e.code === 'offline') throw new Error('The sync server can’t be reached. Check the internet connection and try again.');
      throw new Error(own[e.code] ?? PROBLEMS[e.code]);
    }
  }

  private async run(prefetched?: Fetched): Promise<void> {
    if (this.view.running) return;
    if (this.held) {
      this.again = true;
      return;
    }
    this.again = false;
    this.show({ running: true, progress: null });
    try {
      // another tab of the app is at it: its result is ours too
      const locks = navigator.locks as LockManager | undefined;
      if (locks) await locks.request('serpentine-sync', { ifAvailable: true }, (lock) => (lock ? this.once(prefetched) : undefined));
      else await this.once(prefetched);
    } finally {
      this.show({ running: false, progress: null });
      if (this.again) this.request(SETTLE_MS);
    }
  }

  private async once(prefetched?: Fetched): Promise<void> {
    const state = load();
    if (!state) return;
    this.lookedAt = Date.now();
    const rider = activeProfile();
    let changed = false;
    try {
      const keys = await vaultKeys(state.code);
      const r = await syncOnce(
        {
          local: watched(() => (changed = true)),
          keys,
          post: poster(keys.vault),
          state,
          save: (s) => {
            // logged out, or into another account, while this ran
            if (load()?.code !== s.code) throw new SyncError('paused');
            localStorage.setItem(STATE_KEY, JSON.stringify(s));
          },
          deleted: deletions,
          onProgress: (progress) => this.show({ progress }),
          paused: () => this.held,
        },
        prefetched,
      );
      this.failures = 0;
      this.show({
        last: state.last,
        problem: r.newer
          ? 'Another device runs a newer Serpentine. Update this one to get everything.'
          : r.failed
            ? `${r.failed === 1 ? 'One item' : `${r.failed} items`} could not be synced. Trying again next time.`
            : null,
      });
    } catch (e) {
      const code = e instanceof SyncError ? e.code : null;
      if (code === 'paused') this.again = true;
      else if (code === 'gone') this.logout(PROBLEMS.gone);
      else {
        if (code) noteProblem('[sync] stopped:', code);
        else console.warn('[sync]', e);
        this.show({ problem: code ? PROBLEMS[code] : 'Something here could not be read. Trying again later.' });
        if (!code || code === 'offline' || code === 'busy') {
          const wait = RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]!;
          if (this.timer) clearTimeout(this.timer);
          this.timer = setTimeout(() => void this.run(), wait);
        }
      }
    } finally {
      if (changed && activeProfile() === rider) arrived();
    }
  }
}

/** `local`, telling when something was written, so the screens read again even if the sync broke off. */
function watched(onWrite: () => void): typeof local {
  const w = { ...local };
  for (const k of ['saveRide', 'deleteRide', 'saveRoute', 'deleteRoute', 'saveWorkout', 'deleteWorkout'] as const) {
    const fn = local[k] as (...args: unknown[]) => Promise<void>;
    (w as Record<string, unknown>)[k] = async (...args: unknown[]) => {
      await fn(...args);
      onWrite();
    };
  }
  return w;
}

export const sync = new Sync();
