# Decisions

## Decision 1: SQLite, with the invariants in the database

- **Chose:** SQLite via `better-sqlite3`, with CHECK constraints, unique keys and triggers carrying the rules that must never be broken.
- **Rejected:** Postgres on a managed free tier (e.g. Supabase); an in-memory store; a document database.
- **Why:** The brief rewards correctness and a clear explanation over infrastructure, and the whole system should be runnable
  by a reviewer with one command. SQLite is relational (I need joins, uniqueness and transactions for assignment, blockers and bulk actions) and
  synchronous, which keeps the transaction code simple. The cost is real and recorded: on a free host the disk is ephemeral, so the
  demo database is re-seeded after a sleep or redeploy, and at scale it would move to Postgres (see `schema.md`, "100x").

## Decision 2: The status graph is a table, and every change goes through one function

- **Chose:** A single `FLOW` map (`backlog→in_progress→in_review→done`, blocked from the middle two, reopen from done) plus one `transitionError()` that
  returns a human-readable reason. Single edits, bulk actions, and the "allowed moves" shown in the UI all call it.
- **Rejected:** Checking rules separately in each endpoint; letting the UI decide which buttons exist; a "free" status field with validation only on a few paths.
- **Why:** Goal 4 and goal 7 require identical rules in two places (one task and many tasks). One function means the bulk
  report's reasons are exactly the single-task error messages, and the UI cannot offer a move the server would refuse.
  Reopening goes to **In Progress** (the brief says "can be reopened" without a target; In Progress is the least surprising place to resume work).

## Decision 3: Soft-delete tasks so the timeline can be truly immutable

- **Chose:** `deleted_at` on tasks; `task_events` protected by triggers that abort UPDATE and DELETE.
- **Rejected:** Hard-deleting tasks and cascading to events; letting managers purge history.
- **Why:** Goal 1 lets managers delete tasks, and goal 9 says nothing in the timeline can be deleted, "including by managers". They only coexist
  if "delete" hides the task and keeps its history. Making the *database* refuse (not just omitting an endpoint) means no future code path can break the promise.

## Decision 4: Alert dismissals remember the due date they were for

- **Chose:** `alert_dismissals(user_id, task_id, due_date)`. An alert is shown unless a dismissal exists for the task's *current* due date.
- **Rejected:** A `dismissed` boolean that code must remember to reset whenever a due date changes; deleting dismissal rows from the update path.
- **Why:** The rule "comes back if the due date changes" falls out of the data model automatically, including for changes made through bulk actions or
  any future code path. There is nothing to forget.

## Decision 5: Alerts are per-assignee (and what that leaves out)

- **Chose:** The alerts area and the badge show overdue, unfinished tasks **assigned to me**; only an assignee can dismiss one.
- **Rejected:** Showing every overdue task to managers in the alerts area; per-task (rather than per-person) dismissal.
- **Why:** The brief says a person dismisses alerts "for a task they are assigned to", which implies alerts are personal and dismissal must not hide
  an alert from a teammate. The portfolio-wide "what is overdue" question is answered by the dashboard's Overdue tile and the "Overdue only" filter. The trade-off: a manager who is not
  assigned to anything sees no badge; that is a product question I would raise with the client.

## Decision 6: Bulk actions use one transaction per task, not per batch

- **Chose:** Each selected task is applied in its own transaction and reported individually (`ok` + message).
- **Rejected:** All-or-nothing for the batch; "best effort" with only an error count.
- **Why:** The brief says some changes will be illegal for some tasks and the result must say which and why. Per-task transactions let the valid ones
  succeed while a rejected one rolls back cleanly (no half-applied task). Unexpected (non-HTTP) errors are re-thrown instead of being reported as a rejection, so a real bug is
  never disguised as a business rule.

## Decision 7: Non-members get 404, not 403

- **Chose:** Anything in a project the viewer does not belong to returns "not found".
- **Rejected:** 403 Forbidden.
- **Why:** A 403 confirms that the task or project exists. Goal 1 says members "only see projects they belong to"; 404 makes that literally true, including for guessed ids.

## Decision 8: Immutable project keys

- **Chose:** `PATCH` rejects a changed `key`.
- **Rejected:** Allowing key renames (and re-keying every task).
- **Why:** Task keys like `WEB-12` get pasted into chats and emails; renaming would silently break every reference. Goal 2 only asks that projects be editable; name, description and owner are.

## Decision 9: `/api/auth/me` answers 200 with `user: null` when signed out

- **Chose (after reversing):** return `{ user: null }` with status 200.
- **First version:** protected like every other route, returning 401.
- **Later reversed:** In the browser test, a fresh visit logged a 401 error in the console on every page load, even though nothing was wrong:
  "am I signed in?" is a question whose answer can legitimately be "no". It is now a normal answer, so a real 401 in the console means something genuinely failed.

## Decision 10: Bulk results stay visible until dismissed

- **Chose (after reversing):** The bulk panel stays on screen after the action runs and shows per-task results until dismissed.
- **First version:** The panel was drawn only while tasks were selected, and the selection is cleared after applying, so the per-task report (the core of goal 7)
  vanished the instant it was produced.
- **Later reversed:** Found by driving the UI in a headless browser; the API was correct, the screen was not.
