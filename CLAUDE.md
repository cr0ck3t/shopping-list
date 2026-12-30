# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# shopping-list

## What this project is

Lightweight offline PWA for grocery shopping — two-column board (Shopping List / In The Cart).
Tap an item to move it between columns; drag to reorder within a column or move it across.
Deployed on GitHub Pages at `https://cr0ck3t.github.io/shopping-list/`. No backend, no build step.

## For a future session (read first)

Orientation for whoever picks this up next (human or agent):

- **Warm-start:** read `Handoff.md` (rolling "where we left off").
- **How this project works:** see `docs/AGENT_GUIDE.md` — the methodology and the per-file rules
  (logbook, playbook, handoff, boards).
- **Read order when unsure:** `Handoff.md` → `docs/AGENT_GUIDE.md` → this file → the code.
- **Vault space:** your Obsidian vault's `Projects/shopping-list/` holds the Implementation
  Playbook (the forward plan), the Engineering Logbook (the real-time record), and the Kanban
  boards.

## Stack

- Vanilla JS (ES modules) + CSS + HTML — no framework, no bundler
- [SortableJS](https://sortablejs.github.io/Sortable/) — drag/reorder/cross-column, vendored at `js/vendor/Sortable.min.js`
- Service worker (`sw.js`) — cache-first offline shell
- Playwright (dev-only) — automated UI drive against a running local server

## Commands

```bash
npm run serve   # python3 -m http.server 8123 — serves at http://localhost:8123
npm test        # Playwright UI drive (65 checks); requires a running server
```

`npm install` once to get Playwright. Tests must pass before any change ships.

**Single test:** there's no per-test filter yet — `npm test` runs the full suite.

## Architecture

Three JS modules with hard boundaries:

- **`js/state.js`** — owns the lists (one per store, each with its own items, checkout undo and saved locations) and `localStorage`. Item functions act on the active list. All data logic, no DOM. Exports named functions only; nothing else should touch `localStorage`. Swapping this module is the intended path to a future sync backend.
- **`js/app.js`** — owns the DOM. Imports from `state.js`, calls `render()` after every mutation. Never reads `localStorage` directly.
- **`js/location.js`** — wraps browser geolocation and distance maths. Stores and sends nothing.

**Saved data:** lists live under `shopping-list-stores`. The old single-list key, `shopping-list`,
is read once to migrate and then left untouched so a rollback still finds its data.

**Location:** positions are only requested if a list has a saved location, only while the app is
open, and never leave the device. The app asks before switching lists; it never switches or
deletes anything by itself.

SortableJS is loaded as a UMD `<script>` before the module so `window.Sortable` is available when `app.js` runs. Don't move it into the module graph.

**Tap vs drag disambiguation:** `wasDragged` flag in `app.js` — set in `onStart`, cleared on the next tick after `onEnd`. Click handlers on `<li>` elements check it before calling `moveItem()`. The 200 ms `delay` (touch-only) is the threshold between a tap and a drag.

**Add-form gotcha:** hiding a focused `<input>` fires `focusout`, which would re-commit the text. `hideAddForm()` clears the field *before* hiding it, covering every exit path (Enter, Escape, leaving the form). Don't change that order. The form's buttons cancel
`mousedown` so pressing them doesn't move focus and commit early.

**Service worker deploys:** bump `CACHE_VERSION` in `sw.js` on every deploy — it's the only signal that triggers cache replacement on installed clients. New files must be added to `APP_SHELL` too. GitHub Pages CDN can take 2–3 minutes to propagate a new `sw.js`; verify by loading the file directly before assuming the update isn't working.

## Conventions

- **Human-readable names**, comments where the *why* isn't obvious.
- **Security is first-class** — flag potential vulnerabilities proactively; never ship code
  that could harm end users.
- **Review before trusting:** leave a review card/note rather than declaring things done.
- **Vault project space:** your vault's `Projects/shopping-list/` holds the Kanban boards,
  Engineering Logbook, Implementation Playbook, and supporting notes.
- **Engineering Logbook** is appended in real time: decisions, changes, thoughts (implemented or
  not), and completion — what got done and when. Append as you go, don't batch.
- **Implementation Playbook** is the forward plan only — checkbox-free; done work leaves it
  (completion is the logbook's job). Don't track status in both places.
- **Kanban discipline:** move the project card across columns as work progresses. Keep scope
  tight and visibly finish things.

See `docs/AGENT_GUIDE.md` for the full workflow.

## Environment

- Created 2026-07-22 by `project_scaffolder`.
- Your global agent instructions (if any) load separately.
