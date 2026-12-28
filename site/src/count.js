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
