// The same address answers people with the page and agents with Markdown, if that is what they ask for
// (Accept: text/markdown). The Markdown files come from build.mjs; an unknown address gets a Markdown 404.

export const config = { matcher: '/((?!api/|_vercel/|download|.*\\.).*)' };

/** How much a client wants a type, from its Accept header: 0 to 1. */
function wish(accept, type) {
  for (const part of accept.toLowerCase().split(',')) {
    const [name, ...params] = part.split(';').map((s) => s.trim());
    if (name !== type) continue;
    const q = params.find((s) => s.startsWith('q='));
    return q ? Number(q.slice(2)) || 0 : 1;
  }
  return 0;
}

export default async function middleware(request) {
  const accept = request.headers.get('accept') ?? '';
  const markdown = wish(accept, 'text/markdown');
  // nothing returned: Vercel goes on and serves the page
  if (!markdown || markdown < wish(accept, 'text/html')) return;

  const { origin, pathname } = new URL(request.url);
  const page = pathname.replace(/\/+$/, '');
  const copy = await fetch(`${origin}${page || '/index'}.md`);
  if (!copy.ok && copy.status !== 404) return;
  const headers = { 'content-type': 'text/markdown; charset=utf-8', vary: 'Accept' };
  if (copy.ok) return new Response(copy.body, { headers: { ...headers, link: `<${origin}${page || '/'}>; rel="canonical"` } });
  const lost = `# Page not found

There is no page at ${pathname} on this site.

- [Guide for agents](${origin}/llms.txt)
- [All pages](${origin}/sitemap.xml)
- [Start page as Markdown](${origin}/index.md)
`;
  return new Response(lost, { status: 404, headers });
}
