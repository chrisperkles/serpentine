// Deletes an account for someone who can't log in any more and asks for it by email (docs/sync.md):
//   read -rs ERASE_TOKEN && export ERASE_TOKEN && npm run erase -- rider@example.com
// Only after the owner of the address confirmed it by answering from there. Nothing can be read this way.

import { accountId, isEmail } from '../src/sync/account.ts';

const [email = '', server = 'https://serpentine-sync.skyline-media.workers.dev'] = process.argv.slice(2);
const token = process.env.ERASE_TOKEN;
if (!isEmail(email) || !token) {
  console.error('Usage: ERASE_TOKEN=… npm run erase -- <email> [server]');
  process.exit(1);
}
const res = await fetch(`${server}/account/${await accountId(email)}/erase`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
const said: Record<number, string> = { 200: 'Account deleted.', 404: 'No account with this email, or the server has no ERASE_TOKEN.', 403: 'Wrong token.' };
console.log(said[res.status] ?? `Not deleted: ${res.status} ${await res.text()}`);
process.exitCode = res.ok ? 0 : 1;
