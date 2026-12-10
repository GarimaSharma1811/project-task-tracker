# Database Schema

## Overview

The application uses SQLite through `better-sqlite3`.

The database stores user accounts, sessions, projects, tasks, project memberships, task assignments, task blockers, task events, and alert dismissals.

Dates are stored as text using the `YYYY-MM-DD` format. Timestamps are stored in UTC.

## Tables

### 1. users

Stores registered demo users.

- `id`: Primary key.
- `email`: Unique email address.
- `name`: User's display name.
- `password_hash`: Hashed password.
- `role`: Manager or member.
- `created_at`: Account creation timestamp.

### 2. sessions

Stores authenticated user sessions.

- `token`: Session token and primary key.
- `user_id`: Foreign key referencing users.
- `expires_at`: Session expiry timestamp.

### 3. projects

Stores project information.

- `id`: Primary key.
- `key`: Unique project identifier.
- `name`: Project name.
- `description`: Project description.
- `owner_id`: Foreign key referencing users.
- `next_number`: Counter used for generating task numbers.
- `archived_at`: Archive timestamp, nullable.
- `created_at`: Creation timestamp.

### 4. project_members

Stores project membership.

- `project_id`: Foreign key referencing projects.
- `user_id`: Foreign key referencing users.
- Composite primary key: `(project_id, user_id)`.

This table implements the many-to-many relationship between users and projects.

### 5. tasks

Stores individual tasks.

- `id`: Primary key.
- `project_id`: Foreign key referencing projects.
- `number`: Task number within its project.
- `title`: Task title.
- `description`: Task description.
- `priority`: Low, medium, high, or urgent.
- `status`: Backlog, in progress, in review, done, or blocked.
- `blocked_from`: Previous status when blocked.
- `due_date`: Optional due date.
- `created_by`: Foreign key referencing users.
- `created_at`: Creation timestamp.
- `updated_at`: Last update timestamp.
- `deleted_at`: Soft-deletion timestamp.

A unique constraint on `(project_id, number)` ensures task identifiers remain unique within each project.

### 6. task_blockers

Stores task dependency relationships.

- `task_id`: Task being blocked.
- `blocker_id`: Task causing the block.
- Composite primary key: `(task_id, blocker_id)`.

A task cannot block itself.

### 7. task_assignees

Stores task assignments.

- `task_id`: Foreign key referencing tasks.
- `user_id`: Foreign key referencing users.
- Composite primary key: `(task_id, user_id)`.

This table supports multiple assignees per task.

### 8. task_events

Stores the permanent task timeline.

- `id`: Primary key.
- `task_id`: Foreign key referencing tasks.
- `actor_id`: User responsible for the event.
- `type`: Event type.
- `field`: Field being changed, where applicable.
- `old_value`: Previous value.
- `new_value`: Updated value.
- `body`: Comment or event description.
- `created_at`: Event timestamp.

Database triggers prevent updates and deletions of timeline events.

### 9. alert_dismissals

Stores individual alert dismissal records.

- `user_id`: Foreign key referencing users.
- `task_id`: Foreign key referencing tasks.
- `due_date`: Due date associated with the dismissal.
- `dismissed_at`: Dismissal timestamp.

The user and task combination identifies the dismissal record.

## Relationships

- Users to sessions: One-to-many.
- Users to projects: One-to-many through project ownership.
- Users to projects: Many-to-many through `project_members`.
- Projects to tasks: One-to-many.
- Tasks to users: Many-to-many through `task_assignees`.
- Tasks to tasks: Many-to-many through `task_blockers`.
- Tasks to events: One-to-many.
- Users to task events: One-to-many through the event actor.
- Users to alert dismissals: One-to-many.
- Tasks to alert dismissals: One-to-many.

## Database-Level Constraints

The database uses:
- Primary keys.
- Foreign keys.
- Unique constraints.
- CHECK constraints for valid values.
- Date-format validation.
- Transactions.
- Triggers to protect task history.

## Application-Level Validation

Some rules require application logic because they depend on multiple records or the identity of the current user.

These include:
- Manager and member permissions.
- Project membership checks.
- Valid task status transitions.
- Blocker completion requirements.
- Assignment restrictions.
- Blocker cycle detection.
- Archived-project restrictions.

## Important Data Modelling Decisions

### Soft Deletion

Tasks are marked as deleted rather than permanently removed. This preserves their associated history.

### Immutable Timeline

Task history is append-only. Existing events cannot be edited or deleted.

### Task Numbering

Each project maintains a task counter to generate unique task identifiers.

### Alert Dismissals

Dismissals are associated with individual users and tasks, allowing alerts to be managed independently.

### Completion Statistics

Dashboard completion statistics are derived from task history rather than relying solely on a separate completion counter.

## Future Scalability

For a larger deployment, potential improvements include:

1. Moving from SQLite to PostgreSQL.
2. Introducing full-text search.
3. Optimising task-list queries.
4. Batching related database queries.
5. Adding dashboard aggregation caching.
6. Cleaning up expired sessions.
7. Paginating long task timelines.

**Implementation note:** This document describes the intended schema. Verify exact column names, constraints, triggers, and indexes against `server/db.js` before submission.