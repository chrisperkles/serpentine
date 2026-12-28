# Working on Serpentine

See [Development](README.md#development) for commands and the project layout.
Read [Contributing](CONTRIBUTING.md) before opening a PR. Run `npm run check` before committing.
CI also runs `npx vite build`.

## Local instructions in Git worktrees

When you create a worktree, copy any local `AGENTS.override.md` and `CLAUDE.local.md`
from the checkout you started in. If you first join a fresh worktree created by another
tool, check the main checkout for these files. Include `opencode.json` or `opencode.jsonc`
only if it's a personal override.

Copy only files Git ignores in both checkouts. Preserve symlinks and never overwrite
an existing file or link. Read the local instructions before starting work.

## Protect active rides and captures

- Use a separate headless browser with a fresh profile. Add `?nobt=1` to prevent automatic
  Bluetooth reconnection. Never use a rider's browser profile or connect to a trainer in use.
- If a ride may be in progress, ask before navigating or closing the app tab, restarting
  the dev server, or editing `src/`, `server/` or `vite.config.ts`. A reload can interrupt the ride.
- Wait for `flyover.mjs` and screenshot batches to finish before editing `src/`.
  The dev server reloads the page when source files change.

## Code and data

- Follow the surrounding naming and comment style. TypeScript uses `erasableSyntaxOnly`,
  so declare class fields explicitly instead of using constructor parameter properties.
- Pass every new material through `patchMaterial` in `src/engine/atmosphere.ts`.
  Place objects with `terrain.groundHeight` so they follow the flattened road surface.
- Never scrape Google Maps, Street View or Strava. Use the official Strava API with the
  owner's own app. Keep `strava.json` in the [data folder](README.md#strava-segments)
  with mode `0600`. Keep credentials and tokens out of Git and logs.
- Credit sources in the route's research notes. Never commit third-party photos,
  street-level frames or reference boards.

## Route visuals

For a new data-only route, follow [Adding a route](docs/adding-a-route.md). Its two-round
limit and acceptance criteria take precedence over the full review process below.

1. Read [the art direction](docs/art/README.md) and `docs/art/<route>.md` before building.
   If the brief is missing, create it from [the template](docs/art/_template.md).
   Record facts about the location in the brief.
2. Capture frames with `scripts/shots-set.mjs`. Use `scripts/match-shots.mjs` for references
   with a known heading. Retake any frame with pending tiles.
3. Ask an independent, read-only reviewer to follow the
   [serpentine-reviewer instructions](.claude/agents/serpentine-reviewer.md) and
   [scorecard](docs/art/scorecard.md). Never approve your own work. If no reviewer is
   available, mark the review as pending.
4. Save the review verbatim in `research/<route>/review-<date>.md`. On REJECT, fix blockers
   first, then the most serious findings. Recapture the same frames and repeat until APPROVE.
5. For each fix, record the symptom, cause, fix and location in [lessons](docs/lessons.md).
   Update the brief's status and log feedback with the reason behind it.
