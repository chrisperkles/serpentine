// "Tell me when it's on my device": keeps one small private file per address and device in Vercel Blob, so
// `vercel blob list --prefix signups/ios/` is both the count and the mailing list. Nothing else is stored.

import { createHash } from 'node:crypto';

const DEVICES = ['ios', 'windows'];

/** The files to write for a request, or null if it isn't one from the form. */
export function signups(body, now = new Date()) {
  if (!body || typeof body.email !== 'string' || !Array.isArray(body.devices)) return null;
  const email = body.email.trim().toLowerCase();
  const devices = DEVICES.filter((d) => body.devices.includes(d));
  if (email.length > 254 || !/^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:".]{2,}$/.test(email) || !devices.length) return null;
  // the same address twice is one file, not two people
  const id = createHash('sha256').update(email).digest('hex').slice(0, 32);
  return devices.map((d) => ({ path: `signups/${d}/${id}.json`, data: JSON.stringify({ email, date: now.toISOString().slice(0, 10) }) }));
}

const answer = (status, ok) => Response.json({ ok }, { status, headers: { 'cache-control': 'no-store' } });

export async function POST(request) {
  const text = await request.text();
  let body = null;
  try {
    if (text.length < 2000) body = JSON.parse(text);
  } catch {
    // handled below: no body, no sign-up
  }
  // people don't see this field, so only a bot fills it in; it gets a friendly answer and no file
  if (body?.website) return answer(200, true);
  const files = signups(body);
  if (!files) return answer(400, false);
  try {
    const { put } = await import('@vercel/blob');
    for (const f of files) {
      await put(f.path, f.data, { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' });
    }
  } catch (e) {
    console.error('sign-up not saved:', e instanceof Error ? e.message : e);
    return answer(500, false);
  }
  return answer(200, true);
}
