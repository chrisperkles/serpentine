// The release text as plain lines for the update window. GitHub's feed sends it as HTML, a local test folder may send
// markdown or nothing. Never handed to the page as HTML.

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function plain(s: string): string {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function noteLines(notes: unknown, most = 8): string[] {
  if (typeof notes !== 'string') return [];
  const html = [...notes.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => m[1]);
  const items = html.length ? html : [...notes.matchAll(/^[-*] +(.+)$/gm)].map((m) => m[1]);
  return items.map(plain).filter(Boolean).slice(0, most);
}
