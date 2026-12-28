# The landing page

Plain HTML, CSS and a little JavaScript, built with `node build.mjs`. The clips and elevation come from `public/`, so a
new route in the app appears here by itself. It is separate from the app and has its own `package.json`.

| What | Where |
| --- | --- |
| Text and layout | `src/index.html`, `src/style.css`, `src/main.js` |
| Imprint and privacy | `src/privacy.html`; name, address and email in `site.json` |
| Domain | `url` in `site.json` |
| `/download`, straight to the newest `.dmg` | `api/download.js` |
| Sign-ups for iPhone, iPad and Windows | `api/notify.js` |

```bash
cd site && npm ci && node build.mjs
```

`npx vercel dev` then shows it with `/download` and the form. Tests: `node scripts/test-site.ts` in the project root.

## Putting it online (once)

1. Check `owner` in `site.json`, the imprint. A production build stops if something is missing there: people need an
   address to have their email deleted.
2. **Vercel:** the project `serpentine` is linked to this repository, with **Root Directory** `site`. Everything else is in
   `vercel.json`.
3. **Storage:** create a **private** Blob store in Frankfurt and connect it to the project. Sign-ups are kept there.
4. **Analytics:** switch on Web Analytics. It counts visits, where they came from, and clicks on Download, without
   cookies.
5. **Domain:** `rideserpentine.com` is registered at INWX and stays there, name servers included. It is added to the
   Vercel project, `www` redirects to it. The DNS records at INWX, in place of the parking ones INWX sets itself:

   | Name | Type | Value |
   | --- | --- | --- |
   | (empty) | A | `216.150.1.1` |
   | (empty) | A | `216.150.16.1` |
   | `www` | CNAME | `e00e061d8768168f.vercel-dns-016.com` |

After that, every push to `main` that touches the page, the clips or the routes updates the site.

## Reading the numbers

- Visits and clicks on **Download**: Web Analytics in Vercel.
- Real downloads, updates and how much the app is used: the
  [`stats` branch](https://github.com/chrisperkles/serpentine/tree/stats), once a day.
- Sign-ups, one file per person and device:

```bash
npx vercel blob list --prefix signups/ios/
```

```bash
npx vercel blob list --prefix signups/windows/
```

When Serpentine is ready for a device, write to those people once, then delete their files. The privacy page promises it.
