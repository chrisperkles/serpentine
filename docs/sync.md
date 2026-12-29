# Accounts and sync

Riding needs no account: everything stays on the device. Someone with a free account has the same riders, rides, plans,
workouts and routes on every device: Mac, iPhone, iPad, and Windows or Linux from source.

## For riders

- **First start:** "Just on this device" or "On all your devices". An account can also be added later under
  **Settings, Account**.
- **Whatever is on the device goes along**, when creating an account and when logging in on a device that has been
  ridden before. Rides are never replaced or dropped, both histories become one. Riders are matched by name; if a name
  isn't found, the app asks "Who is riding here?". For someone who exists on both sides, weight, FTP and plan come from
  the account.
- **Afterwards it runs by itself**, a few seconds after a change and when the app opens, never during a ride. Offline
  everything works as before, and goes out later.
- **Log out** keeps everything on the device. **Delete account** removes everything online at once, and every device keeps
  what it has. The email is free again right away. Cloudflare can restore a deleted copy for up to 30 days; it stays sealed.
- **Removing a rider** deletes their rides and plan from the account. The recordings stay on the devices.
- **A lost or stolen device** stays logged in, also after a new password. To lock it out, delete the account on another device
  and create it again: the rides on that device go along, and the lost one can't sync any more.
- **Forgotten password:** set a new one on a device that is still logged in, or use the recovery code shown when the
  account was created (also under Settings, Account). Without either, nobody can open the online copy. The rides on the
  devices are not affected, and a new account takes them along.

Not synced, because they belong to one device: paired trainers and sensors, graphics, sound, the Strava connection and its
segment times. A first rider removed on one device stays on others where they are the first rider too.

## What the server knows

It keeps sealed boxes. The app encrypts everything before sending it, and the key never leaves the devices in the clear.

| The server has | It doesn't have |
| --- | --- |
| a fingerprint (hash) of the email, as the account's address | the email |
| the key, sealed with the password | the password, or the key |
| how many items there are, their size and when they changed | what they are: names, rides, places, weight |

The fingerprint is no secret: whoever knows an email can check whether it has an account. IP addresses are counted for a minute
against abuse and not stored. The data is kept in the EU. An account that no device has used for 400 days is deleted.

On the device the key lies next to the rides it protects: in the browser's storage, and in the Mac app also in
`data/local-settings.json` (readable only by the rider's own user).

## How it works

- **`src/sync/seal.ts`**: a random key of 20 characters, which is also the recovery code. HKDF makes everything else from
  it: the vault's id, the access token, the AES-256-GCM key, and the name of each item.
- **`src/sync/account.ts`**: PBKDF2 (600,000 rounds) turns email and password into a login token and a key that seals the
  vault's key. A new password seals it again; the vault stays as it is.
- **`src/sync/engine.ts`**: one sync, free of the browser. Fetch what changed since last time, merge, apply, send. The
  server numbers every change, and refuses one made on an outdated copy; then the device fetches first and tries again.
- **`src/sync/merge.ts`**: settings merge one by one against the last common state. If both sides changed the same one, the
  device that syncs later wins. A plan started or ended here beats sessions moved there.
- **`src/sync/pack.ts`**: a ride in columns of differences, zipped: about 22 KB an hour instead of 220.
- **Deleting is always said, never guessed.** Something that is merely missing on a device (storage emptied, a read that
  failed) comes back from the online copy.
- **`src/sync/local.ts`** says which settings sync. A new field in `AppSettings` doesn't compile until it is sorted there.
- **`src/sync/service.ts`**: when it happens, and what Settings show. **`relay/src/sync/`**: the server, one Durable Object
  for each account and each vault; `core.ts` and `account.ts` run without Cloudflare, for the tests.

Limits: 1 MB an item, 50 MB and 20,000 items an account (over 2,000 hours of riding). Ten wrong passwords in a row make the
account wait, from a minute up to an hour.

## Running and deploying the server

```sh
cd relay
npm ci
npm run dev:sync                # http://127.0.0.1:8788
npm run deploy:sync             # https://serpentine-sync.skyline-media.workers.dev
```

It is a worker of its own (`wrangler.sync.jsonc`), so deploying it doesn't touch group rides. The app uses `DEFAULT_SERVER` in
`src/sync/service.ts`; `?sync=http://127.0.0.1:8788` points a page at a local server, and only at one on the same computer.

**Cost:** it fits Cloudflare's free plan, 5 GB for all accounts together and 100,000 requests a day. An hour of riding a day is about 8 MB a year,
so that is several hundred years of one rider's riding, or one year of several hundred riders. On the free plan it stops when full instead of sending a bill.

**Someone can't log in any more and wants the account deleted:** they write from the account's address. Answer to that address
and wait for the confirmation, as a sender is easily faked. Then run `npm run erase -- <email>` in `relay/`. It needs the
server's secret, set once with `npx wrangler secret put ERASE_TOKEN --config wrangler.sync.jsonc`; without it nobody can erase
anything. It can only delete, not read. Accounts are also removed after 400 days without use.

**Known limits.** Emails aren't checked, so someone can take an address that isn't theirs; the erase above frees it. Someone who
knows an email can lock its login for up to an hour with wrong passwords; devices that are logged in and the recovery code still
work. The free plan's 100,000 requests a day are shared by every worker in the Cloudflare account, so a flood here also
stops group rides.

## Testing

- `node scripts/test-sync.ts` (in `npm test`): several devices against the real server code on Node's SQLite.
- Two devices on one Mac: start the app twice with different ports and data folders.

```sh
SERPENTINE_PORT=5301 SERPENTINE_DATA=/tmp/serpentine-a SERPENTINE_USER_DATA=/tmp/serpentine-a/app npm run app
```

## Not built

- Logging in by scanning a code from another device.
- Reading an account from somewhere else than the app, for example on the website.
