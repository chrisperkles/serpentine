// Counts visits and downloads without cookies (Vercel Web Analytics). Only there on the live site.
window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
if (!/^(localhost|127\.)/.test(location.hostname)) {
  const s = document.createElement('script');
  s.defer = true;
  s.src = '/_vercel/insights/script.js';
  document.head.append(s);
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-event]');
  if (a) window.va('event', { name: a.dataset.event, data: { from: a.dataset.from || 'page' } });
});

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.connection?.saveData;

// the opening clip, with a way to stop it
const hero = $('hero-clip');
const pause = $('hero-pause');
hero.addEventListener('play', () => (pause.textContent = 'Pause video'));
hero.addEventListener('pause', () => (pause.textContent = 'Play video'));
pause.addEventListener('click', () => (hero.paused ? hero.play().catch(() => {}) : hero.pause()));
if (calm) pause.textContent = 'Play video';
else hero.play().catch(() => (pause.textContent = 'Play video'));

// the routes: a clip, the numbers, and the profile in the app's gradient colours
const KINDS = [['climb', 'Climbs'], ['rolling', 'Rolling'], ['flat', 'Flat'], ['city', 'City loops']];
const num = (n) => n.toLocaleString('en');
const shade = (g) => (g < 0 ? 'down' : g < 3 ? 'g0' : g < 6 ? 'g1' : g < 9 ? 'g2' : g < 12 ? 'g3' : 'g4');

function drawProfile(r) {
  const h = r.heights;
  const low = Math.min(...h);
  // a flat road has to look flat: nothing below 150 m of climbing fills the height
  const span = Math.max(150, Math.max(...h) - low);
  const y = (v) => 96 - ((v - low) / span) * 88;
  const step = (r.km * 1000) / (h.length - 1);
  const w = 1000 / (h.length - 1);
  const svg = $('profile');
  svg.setAttribute('viewBox', '0 0 1000 100');
  svg.setAttribute('aria-label', `Elevation profile of ${r.name}: from ${Math.round(h[0])} to ${Math.round(h.at(-1))} metres`);
  // neighbours of one colour become one shape: slice by slice, the seams show as stripes
  const runs = [];
  for (let i = 0; i < h.length - 1; i++) {
    const from = Math.max(0, i - 1);
    const to = Math.min(h.length - 1, i + 2);
    const c = shade(((h[to] - h[from]) / ((to - from) * step)) * 100);
    if (runs.at(-1)?.c === c) runs.at(-1).to = i + 1;
    else runs.push({ c, from: i, to: i + 1 });
  }
  svg.replaceChildren(
    ...runs.map((run) => {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      const top = h.slice(run.from, run.to + 1).map((v, i) => `L${(run.from + i) * w} ${y(v)}`).join('');
      p.setAttribute('class', run.c);
      p.setAttribute('d', `M${run.from * w} 100${top}L${run.to * w} 100Z`);
      return p;
    }),
  );
}

let shown = null;
function show(r, play) {
  shown = r.id;
  $('route-name').textContent = r.name;
  $('route-region').textContent = r.region;
  $('route-km').textContent = `${num(Math.round(r.km * 10) / 10)} km`;
  $('route-gain').textContent = `${num(r.gain)} m`;
  $('route-top').textContent = `${num(r.top)} m`;
  drawProfile(r);
  const clip = $('clip');
  clip.poster = `clips/${r.id}.jpg`;
  clip.src = `clips/${r.id}.webm`;
  clip.setAttribute('aria-label', `A short ride on ${r.name}, as it looks in Serpentine`);
  clip.controls = Boolean(calm);
  if (play && !calm) clip.play().catch(() => {});
  for (const b of document.querySelectorAll('#list button')) b.setAttribute('aria-pressed', String(b.dataset.id === r.id));
}

fetch('routes.json').then((res) => res.json()).then((routes) => {
  for (const [kind, title] of KINDS) {
    const group = document.createElement('div');
    const h = document.createElement('h3');
    h.textContent = title;
    group.append(h);
    for (const r of routes.filter((x) => x.kind === kind)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.id = r.id;
      const name = document.createElement('span');
      name.textContent = r.name;
      const facts = document.createElement('small');
      facts.textContent = `${Math.round(r.km)} km, ${num(r.gain)} m`;
      b.append(name, facts);
      b.addEventListener('click', () => show(r, true));
      group.append(b);
    }
    $('list').append(group);
  }
  const first = routes.find((r) => r.id === 'alpe-dhuez');
  show(first, false);
  // play the clip only while it is on screen
  new IntersectionObserver(([e]) => {
    if (calm || !shown) return;
    if (e.isIntersecting) $('clip').play().catch(() => {});
    else $('clip').pause();
  }, { threshold: 0.4 }).observe($('clip'));
});

// "tell me when it's ready"
const form = $('notify');
const status = $('notify-status');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const devices = [...form.querySelectorAll('[name=device]:checked')].map((c) => c.value);
  if (!devices.length) return void (status.textContent = 'Tick at least one device first.');
  if (!$('email').checkValidity()) {
    status.textContent = 'That email address looks incomplete.';
    return void $('email').focus();
  }
  const button = form.querySelector('button');
  button.disabled = true;
  status.textContent = 'Sending…';
  try {
    const res = await fetch('/api/notify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: $('email').value, devices, website: $('website').value }),
    });
    if (!res.ok) throw new Error(String(res.status));
    form.reset();
    status.textContent = "Thank you! You'll get one email when it's ready.";
    window.va('event', { name: 'Sign-up', data: { devices: devices.join('+') } });
  } catch {
    status.textContent = "That didn't work, and your address wasn't saved. Please try again later.";
  }
  button.disabled = false;
});
