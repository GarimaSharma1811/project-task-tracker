# Schema

SQLite. Dates are stored as text: `due_date` as `YYYY-MM-DD` (a calendar date with no timezone);
timestamps as UTC `YYYY-MM-DD HH:MM:SS`.

## Tables

**users**: `id` INTEGER PK · `email` TEXT UNIQUE (NOCASE) · `name` TEXT · `password_hash` TEXT (bcrypt) ·
`role` TEXT CHECK in (`manager`,`member`) · `created_at` TEXT

**sessions**: `token` TEXT PK (random 32 bytes, hex) · `user_id` FK→users (cascade) · `expires_at` TEXT

**projects**: `id` PK · `key` TEXT UNIQUE (e.g. `WEB`) · `name` · `description` · `owner_id` FK→users ·
`next_number` INTEGER (per-project counter for task keys) · `archived_at` TEXT NULL · `created_at`

**project_members**: `project_id` FK · `user_id` FK · PK(project_id, user_id)

**tasks**: `id` PK · `project_id` FK · `number` INTEGER (the 12 in `WEB-12`) · `title` · `description` ·
`priority` CHECK in (low, medium, high, urgent) · `status` CHECK in (backlog, in_progress, in_review, done, blocked) ·
`blocked_from` CHECK in (in_progress, in_review) NULL · `due_date` TEXT NULL (GLOB-checked format) ·
`created_by` FK · `created_at` · `updated_at` · `deleted_at` NULL · UNIQUE(project_id, number) ·
CHECK `(status='blocked') = (blocked_from IS NOT NULL)`

**task_blockers**: `task_id` FK · `blocker_id` FK · PK(both) · CHECK `task_id <> blocker_id`
(meaning: *task_id is blocked by blocker_id*)

**task_assignees**: `task_id` FK · `user_id` FK · PK(both)

**task_events** (the timeline): `id` PK · `task_id` FK · `actor_id` FK · `type` CHECK in (created,
field_change, assigned, unassigned, comment) · `field` · `old_value` · `new_value` · `body` · `created_at`.
Triggers abort any UPDATE or DELETE.

**alert_dismissals**: `user_id` FK · `task_id` FK · `due_date` TEXT · `dismissed_at` · PK(user_id, task_id)

## Relationships

- One-to-many: user→sessions; project→tasks; user→projects (owner); task→events; user→events (actor).
- Many-to-many: **users↔projects** (`project_members`), **users↔tasks** (`task_assignees`),
  **tasks↔tasks** (`task_blockers`, a self-referencing relation), **users↔tasks for dismissals** (`alert_dismissals`).

## What the database enforces vs. what the application enforces

**Database** (cannot be bypassed by any code path, including a future bug or a manual script):
enum values (CHECKs), `blocked ⇔ blocked_from` consistency, unique emails/keys/(project, number),
no self-blocking, valid date format, foreign keys, and **timeline immutability** (triggers).

**Application** (needs context a CHECK cannot see; all in `server/lib/tasks.js`):
role and membership permissions; the status graph and the "unfinished blockers" rule (depends on other rows);
"assignees must be project members" (a cross-table rule that could be a composite FK, but then removing a
member would need cascading logic that also writes timeline events, which only the app can do);
same-project blockers and cycle detection; archived-project read-only.

The line: a rule goes in the database when it is a property of a single row or an unconditional
invariant, and in the app when it depends on who is acting, on other rows, or has to write history as a side effect.

## Deliberate decisions in the model

- **Soft delete** (`tasks.deleted_at`): managers may delete tasks, but nobody may delete history. A hard
  delete would have to remove the timeline (or orphan it), contradicting goal 9. Deleted tasks vanish from every list, but
  their events remain.
- **Names snapshotted in events** (`assigned`/`unassigned` store the person's name, not an id): the timeline is
  a record of what was true then, so a later rename does not rewrite it.
- **Denormalised**: `projects.next_number` (cheap per-project task numbers without `MAX()+1` races);
  `tasks.updated_at` (so "sort by last update" is an index scan instead of a join over events). `blocked_from` is
  stored rather than derived from history, so "unblock returns to where it was" is a single read.
- **Alert dismissal stores the due date it was dismissed for.** An alert shows only if no dismissal row
  matches the task's *current* due date. Changing the date makes the row stale, so the alert returns with no
  extra code, trigger, or cleanup job.
- **Completions chart is derived from the timeline** (status→done events) instead of a `completed_at` column, so
  it cannot disagree with history. A reopened and re-finished task counts twice.

## What breaks first at 100x the data

1. **SQLite as a single writer on one disk.** Fine for tens of people; at 100x concurrent users, write
   contention and the lack of a second app instance become the limit. Move to Postgres (the queries are plain SQL;
   the sync `better-sqlite3` calls would become async).
2. **Search.** `LIKE '%term%'` on title/description is a table scan. Next step is FTS5 (SQLite) or `pg_trgm`/`tsvector` (Postgres).
3. **N+1 in serialisation.** Each task in a list page runs three small queries (assignees, blockers, transitions).
   Cheap at 20 rows per page, but should become batched `WHERE task_id IN (...)` queries.
4. **Dashboard aggregations** scan the visible tasks and the events table. Needs the existing indexes plus
   either a materialised daily summary or a cached result.
5. **Sessions are checked on every request** with a DB read, and expired ones are never purged; add a cleanup
   job and (if needed) a cache.
6. **The unbounded timeline** per task is returned in full; paginate if a task accumulates thousands of comments.
