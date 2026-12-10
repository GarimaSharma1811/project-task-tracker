# Submission

## Links

- **GitHub repository:** <public repo URL>   <!-- fill in after you push -->
- **Live application:** <deployed URL>   <!-- fill in after you deploy -->

## Notes for the reviewer

- **Free-tier host:** the app sleeps when idle and the first request can take up to a minute to wake it. The database is a SQLite
  file on an ephemeral disk, so it is **re-created and re-seeded with demo data** whenever the instance restarts. Anything you
  create during review may disappear after a sleep; that is a known trade-off (`docs/architecture.md`, `docs/decisions.md` #1).
- **Run it locally** (Node 20+): `npm install && npm start`, then open http://localhost:3000. An empty database is seeded automatically on first start.
  `npm run seed` resets and reseeds; `npm test` runs the API test suite (13 tests, real SQLite, no mocks).
- **Where to look first:** `server/lib/tasks.js` (all task rules), `server/lib/query.js` (search/filter/bulk/CSV), `server/db.js` (constraints and triggers), `docs/decisions.md`.
- **How this was built:** the first version was generated with an AI assistant and then verified by running it; see `docs/ai-prompts.md` for the honest account, including what came out wrong.

## Demo credentials

Every seeded account uses the password `Demo@1234` (change it with the `DEMO_PASSWORD` env var).

| Role | Email | Password |
|------|-------|----------|
| Manager | manager@demo.test | Demo@1234 |
| Manager (second) | manager2@demo.test | Demo@1234 |
| Member (in WEB, APP, SUP; **not** ERP, good for testing visibility) | member@demo.test | Demo@1234 |
| Member (busiest person; has overdue alerts) | karan@demo.test | Demo@1234 |

## Stack

| Layer | What you used | Why |
|-------|---------------|-----|
| Frontend | Plain JavaScript SPA (no framework or build step), hand-written CSS, inline SVG chart | The UI only renders and sends intents; no build pipeline to break, and text is inserted with `textContent` so user content cannot inject markup |
| Backend | Node.js 22 + Express 4 | Small, familiar, synchronous DB driver keeps transaction code simple |
| Database | SQLite (`better-sqlite3`) | Relational integrity, transactions and triggers (append-only timeline) with zero infrastructure; trade-offs in `docs/schema.md` |
| Hosting | One Render free web service (`render.yaml`) serving API + UI | One deploy target, same-origin cookies, no CORS |

## Goal checklist

| # | Goal | Status | Notes |
|---|------|--------|-------|
| 1 | Accounts and roles | Done | Email/password (bcrypt), httpOnly session cookie, role read from the DB per request. Manager-only actions are checked on the server and covered by tests. Members see only their projects (404 otherwise). **Partial point:** no UI to create users; accounts are seeded. |
| 2 | Projects | Done | Create/edit (key immutable by design), archive/restore, hidden from default views, data kept; archived projects are read-only. |
| 3 | Tasks inside projects | Done | Title, description, priority, optional due date, multiple same-project blockers (with cycle check). Create/edit/delete (delete is manager-only and soft). |
| 4 | Lifecycle with rules | Done | One state machine used by single edits, bulk, and UI. Illegal jumps and Done-with-open-blockers return 422 with a reason; UI shows only legal moves. Reopen goes to In Progress. |
| 5 | Assignment | Done | Many-to-many, members only; removing a project member unassigns them and logs it; "My tasks" page. |
| 6 | Finding things | Done | Search, filters (project, status, assignee, priority, overdue), sort (due/priority/updated), pagination with total, all in SQL. |
| 7 | Bulk actions | Done | Status move, add/remove assignee, set due date; per-task success/rejection report; CSV export of the filtered list (formula-injection safe). |
| 8 | Dashboard | Done | Open / overdue / due this week / completed this week, by status, by assignee, 8-week completion chart. "This week" = Monday to Sunday. |
| 9 | Immutable history | Done | Created, every field change (old and new, actor), assignments, comments. Database triggers reject edits and deletes. |
| 10 | Overdue alerts | Done | Badge + page; per-person dismissal that automatically reappears when the due date changes. Alerts are for tasks assigned to you (see decision 5). |

Not verified: the live deployment (I could not deploy from the build environment), so fill in the live link only after you have deployed and clicked through it.

## How much time did you actually spend?

**[Fill in honestly.]** Include the time you spend reading and understanding the code, testing it, deploying it, and rehearsing explanations for the follow-up call.

## What would you do next, with another 12 hours?

1. Move to Postgres so data survives restarts and the app can run more than one instance.
2. Account management for managers (invite, deactivate, role change), and password reset.
3. Batched queries for task serialisation and FTS for search, per the 100x analysis in `docs/schema.md`.
4. A "select all matching" bulk option and a board view.
5. Browser-level automated tests (the headless checks I ran by hand should be in CI).

## What are you least happy with in this codebase, and why?

The front end. `client/app.js` is one ~400-line file that rebuilds a whole view after each action, which loses unsaved form input (e.g. a half-typed comment if you change an assignee) and has
no automated tests. It is easy to read and has no build step, but it will not scale past a handful more screens. The server side is the part I trust more: its rules are centralised and tested.
