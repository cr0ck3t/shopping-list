# Agent Guide

How to work in a project scaffolded by `project_scaffolder` — for a human, but especially for an
AI agent picking the project up. This file is copied into every generated project's `docs/`, so
wherever you're reading it, the rules are the same.

## Philosophy

**The script builds the empty house; you furnish the rooms.** The scaffolder creates a
consistent, empty structure (files with headers, boards with columns, folders with READMEs). You
fill it with real content as work happens. Deterministic structure means you spend no effort
re-deriving *where* things go — only *what* goes in them.

## The files, and how to use each

Read these in this order when you arrive cold:
**`Handoff.md` → Implementation Playbook → `CLAUDE.md` → this guide → the code.**

### In the repo

- **`CLAUDE.md`** — the project's standing instructions (what it is, stack, conventions).
  Auto-loaded by the agent, so it's the guaranteed entry point. Read it first; keep it current.
- **`docs/AGENT_GUIDE.md`** — this file. The methodology. Points back to `CLAUDE.md` as the
  entry point.
- **`Handoff.md`** — a *rolling* "where we left off / next step" note. Gitignored and
  **overwritten each session** — it's a warm-start, not a history. Keep it short.
- **`CLAUDE.local.md`** — local, uncommitted, machine-specific context. Gitignored. Never put
  secrets in the repo; this is for notes about where secrets live, local paths, etc.

### In the vault (the project's `Projects/<Name>/` space)

The project-management docs live in an Obsidian vault, separate from the code repo.

- **Engineering Logbook** — the durable record, appended **in real time** as you work:
  decisions, changes, half-formed thoughts (implemented or not), **and completion — what got
  done and when**. Append as you go; do **not** batch it at the end. Link to images/docs/commits.
- **Implementation Playbook** — the **forward plan only**. Intent, approach, what's next.
  **Checkbox-free**: completion is the logbook's job, so done work simply *leaves* the playbook
  rather than getting a ✓. Never track status in both places.
- **Kanban boards** — `Kanban.md` (main) tracks task status; move cards across columns as work
  progresses. `Testing Kanban.md` tracks test cases, whose cards link to notes in
  `testing/notes/`.
- **Supporting folders** — `notes/` (misc), `database/` (schema/data reference), `proposals/`,
  `agent-reviews/` (saved review outputs), `testing/`.

The one rule that's easy to get wrong: **the Logbook records what happened (including
completion); the Playbook only looks forward.** Keep them from overlapping.

## Working norms

- Append the Logbook as decisions happen, not retroactively.
- Keep scope tight and *visibly finish* things — move the Kanban card when you start and when
  you're done.
- Security is first-class: flag vulnerabilities proactively; never ship code that could harm
  users.
- Review before trusting: leave a review card/note rather than declaring something done.
