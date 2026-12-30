# tests/

`drive.mjs` drives the real UI in a headless Chrome via Playwright — it is not a unit-test
suite. It covers the whole Testing Kanban checklist that's verifiable on desktop: add
(Enter/blur commit exactly once, Escape cancels — both were real bugs once), tap-to-move in
both directions, drag reorder within and across columns without triggering tap-to-move,
the Add / Add another buttons, × and Clear All with their 8-second undo, checkout + one-level undo
(including surviving a reload and expiring after 30 minutes), lists (switch, rename, delete/undo, upgrade from the
single-list format), offering a store's list by (faked) location, state persistence,
XSS-inertness of item and list names, and service worker registration.

What it can't cover: real GPS accuracy inside a shop, real-hardware touch feel (the 200 ms tap-vs-drag threshold), airplane-mode
offline, and the Add-to-Home-Screen install — those stay manual, on the phone, against the
deployed HTTPS URL.

## Running

```bash
npm install          # dev-only: Playwright library (uses the system Chrome, no download)
npm run serve        # terminal 1 — serves on http://127.0.0.1:8123
npm test             # terminal 2 — exits 0 on all-pass, 1 otherwise
```

Screenshots (`board-*.png`) land in this directory; they're gitignored.
