// The sync server on Cloudflare (docs/sync.md), a worker of its own, so nothing here can disturb a group ride:
//   POST /account/<fingerprint of the email>/<create|login|password|delete>  the sealed key to a vault
//   POST /vault/<id>/<create|pull|push|delete>                               that rider's sealed items
//   POST /account/<fingerprint of the email>/erase                           account and vault, by whoever runs this server
// One Durable Object for each account and each vault.

import { DurableObject } from 'cloudflare:workers';
import { toHex } from '../../../src/sync/base64.ts';
import {
  ERROR_STATUS, LIMITS, isAccountOp, isSyncOp, isVaultId, type AccountOp, type SyncErrorCode, type SyncOp,
} from '../../../src/sync/protocol.ts';
import { AccountCore } from './account.ts';
import { VaultCore, VaultError, type VaultStore } from './core.ts';

interface Env {
  /** Where the data is kept, "" for wherever the first request comes from. */
  REGION: '' | 'eu';
  ACCOUNTS: DurableObjectNamespace<Account>;
  VAULTS: DurableObjectNamespace<Vault>;
  /** Requests per minute and address: everyday ones, and those for a new vault or anything about an account. */
  REQUESTS: RateLimit;
  CREATES: RateLimit;
  /** Secret of whoever runs the server, for `npm run erase`. Not set: nobody can. */
  ERASE_TOKEN?: string;
}

interface Reply {
  status: number;
  body: string;
}

// any page may ask: without the key there is nothing to get, and there are no cookies to abuse
const HEADERS = { 'access-control-allow-origin': '*', 'cache-control': 'no-store', 'content-type': 'application/json' };

const failed = (error: SyncErrorCode): Reply => ({ status: ERROR_STATUS[error], body: JSON.stringify({ error }) });
const respond = (r: Reply) => new Response(r.body, { status: r.status, headers: HEADERS });

const digest = async (s: string) => toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));

const accounts = (env: Env) => (env.REGION ? env.ACCOUNTS.jurisdiction(env.REGION) : env.ACCOUNTS);
const vaults = (env: Env) => (env.REGION ? env.VAULTS.jurisdiction(env.REGION) : env.VAULTS);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname === '/') return new Response('Serpentine sync: encrypted copies for https://github.com/chrisperkles/serpentine\n');
    const [, root, id = '', op = '', ...rest] = pathname.split('/');
    const erase = root === 'account' && op === 'erase' && !!env.ERASE_TOKEN;
    const known = erase || (root === 'vault' && isSyncOp(op)) || (root === 'account' && isAccountOp(op));
    if (!known || !isVaultId(id) || rest.length) return new Response('Not found', { status: 404 });
    if (req.method !== 'POST') return new Response('Expected POST', { status: 405 });
    // only a key for counting, for a minute; it isn't stored
    const key = req.headers.get('cf-connecting-ip') ?? 'local';
    const limit = root === 'account' || op === 'create' ? env.CREATES : env.REQUESTS;
    if (!(await limit.limit({ key })).success) return respond(failed('busy'));
    if (Number(req.headers.get('content-length') ?? 0) > LIMITS.body) return respond(failed('full'));
    const body = await req.text();
    if (body.length > LIMITS.body) return respond(failed('full'));
    if (erase) {
      // hashes, so the time it takes says nothing about the secret
      if ((await digest(req.headers.get('authorization') ?? '')) !== (await digest(`Bearer ${env.ERASE_TOKEN}`))) return respond(failed('denied'));
      const vault = await accounts(env).getByName(id).vault();
      if (!vault) return respond(failed('gone'));
      // the account last: if this stops halfway, asking again still finds the vault
      await vaults(env).getByName(vault).erase();
      await accounts(env).getByName(id).erase();
      return respond({ status: 200, body: '{}' });
    }
    return respond(
      root === 'account' ? await accounts(env).getByName(id).run(op as AccountOp, body) : await vaults(env).getByName(id).run(op as SyncOp, body),
    );
  },
} satisfies ExportedHandler<Env>;

const store = (ctx: DurableObjectState): VaultStore => ({
  sql: (query, ...params) => ctx.storage.sql.exec(query, ...params),
  tx: (fn) => ctx.storage.transactionSync(fn),
  clear: () => void ctx.storage.deleteAll(),
  setAlarm: (at) => void ctx.storage.setAlarm(at),
});

/** Secrets are only kept and compared as hashes. */
async function hashed(v: unknown): Promise<string> {
  if (typeof v !== 'string' || !v || v.length > 100) throw new VaultError('bad');
  return digest(v);
}

async function answer(body: string, run: (req: Record<string, unknown>) => Promise<unknown>): Promise<Reply> {
  try {
    let req: Record<string, unknown> | null;
    try {
      req = JSON.parse(body) as Record<string, unknown> | null;
    } catch {
      return failed('bad');
    }
    if (!req || typeof req !== 'object') return failed('bad');
    return { status: 200, body: JSON.stringify(await run(req)) };
  } catch (e) {
    if (e instanceof VaultError) return failed(e.code);
    throw e;
  }
}

export class Vault extends DurableObject<Env> {
  private core: VaultCore;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.core = new VaultCore(store(ctx));
  }

  run(op: SyncOp, body: string): Promise<Reply> {
    return answer(body, async (req) => this.core.run(op, await hashed(req.token), req));
  }

  async exists(): Promise<boolean> {
    return this.core.exists();
  }

  async erase() {
    this.core.erase();
  }

  async alarm() {
    this.core.alarm();
  }
}

export class Account extends DurableObject<Env> {
  private core: AccountCore;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.core = new AccountCore(store(ctx));
  }

  run(op: AccountOp, body: string): Promise<Reply> {
    return answer(body, async (req) =>
      this.core.run(op, {
        v: req.v,
        key: req.key,
        vault: req.vault,
        token: await hashed(req.token),
        owner: req.owner === undefined ? undefined : await hashed(req.owner),
        next: req.next === undefined ? undefined : await hashed(req.next),
      }),
    );
  }

  async vault(): Promise<string | null> {
    return this.core.vault();
  }

  async erase() {
    this.core.erase();
  }

  async alarm() {
    await this.core.alarm((vault) => vaults(this.env).getByName(vault).exists());
  }
}
