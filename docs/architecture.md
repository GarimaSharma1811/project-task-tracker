# Architecture

## What are the moving pieces, and how do they talk to each other?

Three pieces, one process:

1. **Browser app** (`client/`): a plain-JavaScript single-page app. No framework, no build step. It
   renders views and sends *intents* ("move this task to In Review") as JSON over HTTP. It never
   filters, sorts, paginates or decides what is legal; it only shows what the server returns.
2. **API server** (`server/`): Node + Express. It owns every rule: authentication, role checks,
   project visibility, the status state machine, assignment rules, bulk processing, search/filter/sort/paging,
   CSV export, dashboard aggregation, alert logic. Express also serves the static files in `client/`,
   so the UI and API share one origin (no CORS, and the session cookie is first-party).
3. **SQLite database** (`data/app.db`, via `better-sqlite3`): the only state. Besides storing data it
   enforces the invariants that must never be broken, such as valid enums, uniqueness, and an append-only
   timeline (triggers reject UPDATE/DELETE on `task_events`).

```
Browser (client/app.js) --HTTPS JSON + httpOnly cookie--> Express (server/) --sync SQL--> SQLite file
```

Code layout on the server, outside in:

- `routes/*`: thin HTTP handlers (parse, call, shape the response).
- `lib/tasks.js`: **the domain**: lifecycle rules, assignment, blockers, create/update/delete,
  timeline writes. Everything that changes a task goes through here.
- `lib/query.js`: the list/search/filter/sort/paginate/CSV builder and the bulk processor.
- `lib/auth.js`: sessions and role middleware. `db.js`: schema and connection. `seed.js`: demo data.

## Where does each piece run?

Locally: `npm install && npm start` runs everything on one port (default 3000).
Hosted: one free Render web service (`render.yaml`). It runs the same single process.
There is no separate database host or separate front-end host. See "what I decided not to build".

**Free-tier caveat:** Render's free instances sleep when idle and have an ephemeral disk. The
SQLite file is therefore recreated and re-seeded with demo data after a sleep/redeploy. That is fine for
a demo, but not for real data; the production answer is a managed Postgres (see `schema.md`).

## Request path: a member moves a task to In Review

1. The member clicks "→ In Review" on the task page. `client/app.js` calls
   `POST /api/tasks/42/status` with `{"status":"in_review"}`; the browser attaches the `sid` cookie.
2. Express parses the JSON. `requireAuth` looks the cookie token up in `sessions`, joins `users`, and
   sets `req.user` (role is read fresh from the DB on each request).
3. `routes/tasks.js` opens a transaction and calls `loadTask(user, 42, {write:true})`. This is where
   visibility is enforced: a non-member gets 404 (not 403, so project existence is not leaked), and a
   task in an archived project is rejected as read-only.
4. `applyStatus` calls `transitionError`: is `in_progress → in_review` in the `FLOW` table, and (for
   Done) are all blockers finished? If not it throws a 422 with a readable reason.
5. If legal: `UPDATE tasks SET status, blocked_from, updated_at`, then an INSERT into `task_events`
   (`field_change`, status, old, new, actor) in the **same transaction**, so state and history cannot
   diverge.
6. The route returns the re-serialised task, including `allowedTransitions` (already filtered by the
   same rules), so the UI shows only the moves that are currently legal. The client re-renders.

If step 4 fails, the toast shows the server's message verbatim, e.g. *"Cannot move from Backlog to
Done. From Backlog the only allowed move(s): In Progress."*

## What did I decide not to build, and why?

- **Separate front-end / back-end deployments and a framework (React etc.).** A second deploy target, CORS,
  cross-site cookies and a build pipeline would add failure modes without helping any of the 10 goals.
- **A hosted Postgres.** Would survive restarts, but adds an external dependency, connection config and
  async code everywhere. SQLite keeps the whole system runnable with one command. Trade-off recorded in `decisions.md`.
- **User management UI / sign-up / password reset.** The brief asks for sign-in and roles, not account
  administration. Accounts come from the seed.
- **Real-time updates (websockets).** Not required; views refresh on action and on navigation.
- **Email digests, drag-and-drop board, time tracking and other stretch items.** Out of scope; the 10
  goals come first.
- **Full-text search (FTS5).** `LIKE` is adequate at this size; noted as the first scaling fix.
