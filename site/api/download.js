// /download: straight to the newest Mac app. GitHub redirects releases/latest to the tag, which names the file. This
// asks for no API quota, and doesn't read latest-mac.yml, whose downloads show how much the app is used.

const LATEST = 'https://github.com/chrisperkles/serpentine/releases/latest';

export function dmgUrl(location) {
  const version = /\/releases\/tag\/v(\d+\.\d+\.\d+)$/.exec(location ?? '')?.[1];
  return version ? `${LATEST.replace('/latest', '')}/download/v${version}/Serpentine-${version}.dmg` : null;
}

// link checkers ask with HEAD
export { GET as HEAD };

export async function GET() {
  let file = null;
  try {
    const res = await fetch(LATEST, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(4000) });
    file = dmgUrl(res.headers.get('location'));
  } catch {
    // GitHub is slow or down: its own page explains more than an error here
  }
  return new Response(null, {
    status: 302,
    headers: { location: file ?? LATEST, 'cache-control': file ? 'public, s-maxage=300' : 'no-store' },
  });
}
