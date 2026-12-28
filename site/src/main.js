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

// the caption follows the film: [seconds, place] per scene, in order
const place = $('hero-place');
const scenes = JSON.parse(place.dataset.scenes);
const caption = () => {
  let left = hero.currentTime;
  const now = scenes.find(([length]) => (left -= length) < 0) ?? scenes.at(-1);
  if (place.textContent !== now[1]) place.textContent = now[1];
};
if (hero.requestVideoFrameCallback) {
  const frame = () => {
    caption();
    hero.requestVideoFrameCallback(frame);
  };
  hero.requestVideoFrameCallback(frame);
} else hero.addEventListener('timeupdate', caption);

// the roads: a click shows the road here, its own page is one link further
const num = (n) => n.toLocaleString('en');
const clip = $('clip');
const links = [...document.querySelectorAll('#list a')];

function show(r) {
  $('route-name').textContent = r.name;
  $('route-region').textContent = r.region;
  $('route-km').textContent = `${num(r.km)} km`;
  $('route-gain').textContent = `${num(r.gain)} m`;
  $('route-top').textContent = `${num(r.top)} m`;
  $('profile').innerHTML = r.svg;
  $('profile').setAttribute('aria-label', `Elevation profile of ${r.name}`);
  $('route-more').textContent = `More about ${r.name}`;
  $('route-more').href = `/roads/${r.id}`;
  clip.poster = `/clips/${r.id}.jpg`;
  clip.src = `/clips/${r.id}.webm`;
  clip.setAttribute('aria-label', `A short ride on ${r.name}, as it looks in Serpentine`);
  if (!calm) clip.play().catch(() => {});
  for (const a of links) {
    if (a.dataset.id === r.id) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  }
}

clip.controls = Boolean(calm);
fetch('/routes.json').then((res) => res.json()).then((routes) => {
  $('list').addEventListener('click', (e) => {
    const a = e.target.closest('a');
    // a new tab or window gets the road's own page
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    show(routes.find((r) => r.id === a.dataset.id));
  });
}).catch(() => {}); // the links still lead to the road pages

// play the clip only while it is on screen
new IntersectionObserver(([e]) => {
  if (calm) return;
  if (!e.isIntersecting) return clip.pause();
  if (!clip.src) clip.src = '/clips/alpe-dhuez.webm';
  clip.play().catch(() => {});
}, { threshold: 0.4 }).observe(clip);

// the prompts for coding agents: copy one, or select it where the browser won't let us copy
for (const b of document.querySelectorAll('[data-copy]')) {
  b.addEventListener('click', async () => {
    const text = $(b.dataset.copy);
    try {
      await navigator.clipboard.writeText(text.textContent);
      b.textContent = 'Copied';
    } catch {
      getSelection().selectAllChildren(text);
      b.textContent = 'Selected';
    }
    setTimeout(() => (b.textContent = 'Copy'), 2000);
  });
}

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
