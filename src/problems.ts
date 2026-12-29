// What went wrong lately, kept on this device for "Report a problem" (ui/ReportProblem.tsx). Nothing here sends
// anything: the rider reads the report and mails it. Lines are cleaned before they are kept, so a report can't
// hold an address, a code, a place or the name of a ride file.

export interface Problem {
  /** Epoch ms, the latest time it happened. */
  at: number;
  text: string;
  times: number;
}

export const REPORT_TO = 'chris@perkles.at';
/** Not "serpentine.…": the Mac app copies those to disk and brings them back (electron/preload.ts). */
const KEY = 'serpentine-problems';
const KEEP = 60;
const LINE = 400;
/** The same line again soon only counts up: a broken material complains in every frame. */
const SAME = 12;
/** What fits into a mail link everywhere we tried; the newest lines matter most. */
const REPORT = 5000;

/** Take out what is nobody's business, whatever an error message happens to quote. */
export function clean(text: string): string {
  return text
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)]+/gi, shortUrl)
    .replace(/[^\s@"'<>(/]+@[^\s@"'<>)/]+\.[a-z]{2,}/gi, '<email>')
    .replace(/\/(?:Users|home)\/[^/\s]+/g, '~')
    // ride files carry the rider's name
    .replace(/\brides\/[^\n"')]+/g, 'rides/…')
    .replace(/\b(?:[0-9A-Z]{4}[- ]){4}[0-9A-Z]{4}\b/gi, '<code>')
    .replace(/\b[0-9A-Z]{20}\b/g, '<code>')
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|\b[0-9a-f]{16,}\b/gi, '<id>')
    .replace(/-?\b\d{1,3}\.\d{4,}\b(?!\.\d)/g, '<number>');
}

/** The app's own files stay readable for a stack; of anything else only the server's name: a map tile's address
 * says where someone rides, and an invite link is a key. */
function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    const own = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (!own) return u.protocol.startsWith('http') ? `${u.hostname}/…` : `${u.protocol}//…`;
    const [path, line = ''] = /^(.*?)((?::\d+){0,2})$/.exec(u.pathname)!.slice(1);
    return /\.(?:js|tsx?|mjs)$/.test(path!) ? path + line : path!.split('/').slice(0, 3).join('/') + line;
  } catch {
    return '<address>';
  }
}

/** Errors with the top of their stack. Of other objects only that there was one: they could hold a ride. */
export function describe(parts: readonly unknown[]): string {
  return parts
    .map((p) => {
      if (p instanceof Error || (typeof DOMException !== 'undefined' && p instanceof DOMException)) {
        const at = (p.stack ?? '').split('\n').filter((l) => /:\d+:\d+/.test(l)).slice(0, 4).map((l) => l.trim());
        return [`${p.name}: ${p.message}`, ...at].join(' | ');
      }
      return p !== null && (typeof p === 'object' || typeof p === 'function') ? '{…}' : String(p);
    })
    .join(' ');
}

export function add(list: readonly Problem[], text: string, at: number): Problem[] {
  const line = clean(text).replace(/\s+/g, ' ').trim().slice(0, LINE);
  const i = list.findLastIndex((p, k) => k >= list.length - SAME && p.text === line);
  const times = i < 0 ? 1 : list[i]!.times + 1;
  return [...list.filter((_, k) => k !== i), { at, text: line, times }].slice(-KEEP);
}

const two = (n: number) => String(n).padStart(2, '0');
function stamp(at: number): string {
  const d = new Date(at);
  return `${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

/** `about`: versions and device; `log`: the Mac app's own lines. */
export function report(about: readonly string[], list: readonly Problem[], log: readonly string[] = []): string {
  const head = about.filter(Boolean).map(clean).join('\n');
  const mac = log.length ? `\n\nMac app\n${log.map((l) => clean(l).slice(0, LINE)).join('\n').slice(-1200)}` : '';
  const lines: string[] = [];
  let room = REPORT - head.length - mac.length - 40;
  for (const p of [...list].reverse()) {
    const line = `${stamp(p.at)}  ${p.text}${p.times > 1 ? ` (${p.times} times)` : ''}`;
    if ((room -= line.length + 1) < 0) break;
    lines.push(line);
  }
  return `${head}\n\nLatest first\n${lines.join('\n') || 'nothing noted'}${mac}`;
}

export function mailLink(what: string, text: string): string {
  const body = `${what.trim() || '(What happened?)'}\n\n----\n${text}\n`.replace(/\n/g, '\r\n');
  return `mailto:${REPORT_TO}?subject=${encodeURIComponent('Serpentine: a problem')}&body=${encodeURIComponent(body)}`;
}

// ---- in the running app ----

let list: Problem[] | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let watching = false;

export function problems(): Problem[] {
  if (list) return list;
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Problem[];
    list = Array.isArray(kept) ? kept : [];
  } catch {
    list = [];
  }
  return list;
}

function store() {
  if (timer) clearTimeout(timer);
  timer = null;
  try {
    localStorage.setItem(KEY, JSON.stringify(problems()));
  } catch {
    /* storage full or blocked: noting must never get in the way */
  }
}

/** Something worth knowing when a rider writes that it didn't work. */
export function noteProblem(...parts: unknown[]) {
  try {
    list = add(problems(), describe(parts), Date.now());
    if (watching) timer ??= setTimeout(store, 1000);
  } catch {
    /* see store */
  }
}

/** Once, before anything else runs. */
export function watchProblems() {
  watching = true;
  for (const level of ['error', 'warn'] as const) {
    const print = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      print(...args);
      noteProblem(...args);
    };
  }
  window.addEventListener('error', (e) => noteProblem('error:', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => noteProblem('unhandled:', e.reason));
  window.addEventListener('pagehide', store);
}
