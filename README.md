# shopping-list

Lightweight offline shopping-list PWA — two-column board, tap to move, drag to reorder or move

## Status

Scaffolded 2026-07-22 (`web-pwa` blueprint). App shell only — no behaviour yet.

## Architecture

- `index.html` + `css/style.css` + `js/app.js` — the whole app. No framework, no build step.
- `sw.js` — service worker; pre-caches the shell so the app opens offline.
- `manifest.webmanifest` — install metadata for "Add to Home Screen".
- `icons/` — needs real 192px and 512px PNGs before browsers will offer install.

## Development

```bash
# Service workers don't run from file:// — serve locally instead:
python3 -m http.server 8000
# then open http://localhost:8000
```

Installing on a phone requires HTTPS (localhost is exempt, but only on the same machine).
GitHub Pages is the zero-config deploy target.

**Deploy footgun:** the service worker serves from cache first. Bump `CACHE_VERSION` in
`sw.js` on *every* deploy or users keep the old version indefinitely.

## Stack

Vanilla HTML/CSS/JS · service worker · localStorage · no build step.
