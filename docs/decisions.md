# Technical Decisions

## Decision 1: SQLite as the Database

**Chosen:** SQLite using `better-sqlite3`.

**Alternatives considered:** PostgreSQL, an in-memory database, and a document database.

**Reasoning:** SQLite provides relational data storage, transactions, constraints, and joins without requiring a separate database server. This keeps the project easy to install and run locally.

The main trade-off is limited write concurrency and dependence on the host's filesystem persistence. For a larger production deployment, PostgreSQL would be a suitable alternative.

## Decision 2: Centralised Task Lifecycle Rules

**Chosen:** A central status-transition mechanism.

**Alternatives considered:** Implementing separate validation rules in each API endpoint or allowing the frontend to control status changes.

**Reasoning:** Centralising the lifecycle rules helps ensure that individual task updates and bulk operations follow consistent validation. It also prevents users from bypassing business rules through direct API requests.

## Decision 3: Immutable Task History

**Chosen:** Task history is stored in a dedicated `task_events` table, protected by database triggers.

**Alternatives considered:** Allowing history edits or deleting events when tasks are deleted.

**Reasoning:** The assignment requires task history to remain permanent. Keeping history append-only ensures that changes and comments remain available even after a task is removed from active views.

## Decision 4: Soft Deletion of Tasks

**Chosen:** A `deleted_at` field is used to mark deleted tasks.

**Alternatives considered:** Permanently deleting tasks and their associated history.

**Reasoning:** Soft deletion allows managers to remove tasks from normal application views without destroying the audit trail.

## Decision 5: Per-User Alert Dismissals

**Chosen:** Alert dismissals are associated with individual users and tasks.

**Alternatives considered:** A shared dismissed flag on each task.

**Reasoning:** Dismissing an alert for one user should not hide the same alert from another assigned user. Associating dismissals with users preserves individual alert behaviour.

## Decision 6: Bulk Operations with Individual Results

**Chosen:** Bulk operations return individual success or failure results for each selected task.

**Alternatives considered:** Rejecting the entire batch if any task fails.

**Reasoning:** Different tasks may have different permissions or lifecycle constraints. Individual results allow valid operations to succeed while clearly reporting rejected operations.

## Decision 7: Resource Visibility

**Chosen:** Project membership is checked by the backend before returning project and task data.

**Alternatives considered:** Hiding inaccessible projects only through frontend navigation.

**Reasoning:** Backend access control is necessary because frontend restrictions alone can be bypassed by direct API requests.

## Decision 8: Immutable Project Keys

**Chosen:** Project keys remain unchanged after project creation.

**Alternatives considered:** Allowing project-key modifications.

**Reasoning:** Task identifiers use project keys. Keeping these keys stable prevents existing task references from becoming inconsistent.

## Decision 9: Session-Based Authentication

**Chosen:** Server-managed sessions with an httpOnly cookie.

**Alternatives considered:** Storing authentication tokens in browser local storage.

**Reasoning:** An httpOnly cookie prevents JavaScript from directly reading the session token and provides a straightforward authentication mechanism for a same-origin application.

## Decision 10: Persistent Bulk-Operation Feedback

**Chosen:** The frontend retains the results of bulk operations until the user dismisses them.

**Alternatives considered:** Clearing the result panel immediately after the selected tasks are processed.

**Reasoning:** The assignment requires users to understand which tasks succeeded and which were rejected. Keeping the results visible makes the operation easier to review.

## Future Improvements

Potential improvements for a larger deployment include:
- Moving to PostgreSQL.
- Adding more comprehensive automated integration tests.
- Improving search performance with full-text indexing.
- Adding real-time task updates.
- Introducing persistent hosting storage and automated backups.