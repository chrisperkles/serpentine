# rideserpentine.com

Plain HTML, CSS and a little JavaScript, built with `node build.mjs`. The clips and elevation come from `public/`, so a
new road in the app appears here by itself, with its own page, once it has a clip in `public/previews/road/`. It is separate from the app and has its own
`package.json`.

| What | Where |
| --- | --- |
| Start page | `src/index.html`, `src/style.css`, `src/main.js` |
| The page of each road | `src/road.html`, filled from `public/routes` |
| Longer texts: a road's story, and the pages under `/guides` | `text/roads/<id>.md`, `text/guides/<address>.md`; the Markdown they can use is in `text.mjs`. The gradient and time tables of the climbs are worked out by the build |
| Questions and answers | `faq.json`; the only markup is `[text](address)` |
| Opening film | `scenes.json` lists the shots: road, km, light, seconds, camera, caption. `scripts/bake-hero.mjs` records them from the 3D engine into `shots/hero` (one shot again by its id, `--still` for a picture), `node hero.mjs` cuts them into `src/hero*` (needs ffmpeg). Commit the result, and keep the AV1 level in `src/index.html` the same as ffprobe reports |
| For search engines and agents: structured data, `sitemap.xml`, `robots.txt`, `llms.txt`, a Markdown copy of every page | written by `build.mjs` from the same data |
| Picture for shared links | `src/share.jpg`, 1200 × 630 |
| Markdown instead of a page, for agents that ask for it | `middleware.js` |
| Contact, imprint and privacy | `src/contact.html`, `src/privacy.html`; name, address and email in `site.json` |
| Domain | `url` in `site.json` |
| `/coffee`, the voluntary support | the redirect in `vercel.json` leads to a Stripe payment link. Amount, texts and invoice are set in Stripe |
| Visits and clicks | `src/count.js` |
| `/download`, straight to the newest `.dmg` | `api/download.js` |
| Sign-ups for iPhone, iPad and Windows | `api/notify.js` |

```bash
cd site && npm ci && node build.mjs
```

`npx vercel dev` then shows it with `/download` and the form. Tests: `node scripts/test-site.ts` in the project root.

## What to keep true

- The page compares Serpentine with Zwift by name. That is fine as long as it's fair and correct, says that the two aren't
  connected (the footer does), and never uses Zwift's logo or pictures.
- Only claim what the app does today. Something new in the app belongs in `faq.json` and in `FACTS` in `build.mjs`.

## How it is set up

1. Check `owner` in `site.json`, the imprint. A production build stops if something is missing there: people need an
   address to have their email deleted.
2. **Vercel:** the project `serpentine` is linked to this repository, with **Root Directory** `site`. Everything else is in
   `vercel.json`.
3. **Storage:** the private Blob store `serpentine-signups` in Frankfurt is connected to the project. Sign-ups are kept there.
4. **Analytics:** Web Analytics is on. It counts visits, where they came from, and clicks on Download, without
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
