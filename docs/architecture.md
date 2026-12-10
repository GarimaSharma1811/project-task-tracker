# Architecture

## System Overview

The application consists of three main components:

1. **Frontend (`client/`):** A plain JavaScript single-page application without a frontend framework or build step. It renders the user interface, handles user interactions, and communicates with the backend through HTTP requests. Task filtering, sorting, pagination, and business-rule validation are handled by the server. The frontend also supports lightweight project-list searching.

2. **Backend (`server/`):** A Node.js and Express application responsible for authentication, role-based access control, project management, task lifecycle management, assignments, blockers, bulk operations, filtering, sorting, pagination, CSV export, dashboard statistics, and overdue alerts.

3. **Database (`data/app.db`):** SQLite, accessed using `better-sqlite3`. It stores application data, user accounts, sessions, projects, tasks, assignments, blockers, and task history. Database constraints and triggers protect important data invariants, including the immutability of task history.

## High-Level Architecture

```text
Browser
  |
  | HTTP/HTTPS requests
  | JSON + httpOnly session cookie
  |
  v
Node.js / Express Server
  |
  |-- Authentication and authorization
  |-- Project and task routes
  |-- Task lifecycle and business rules
  |-- Query and bulk processing
  |-- Dashboard and alerts
  |
  v
SQLite Database
```

The Express server also serves the static frontend files. This keeps the frontend and backend on the same origin and avoids the need for a separate frontend deployment or cross-origin configuration.

## Backend Structure

- `routes/`: HTTP route handlers responsible for receiving requests, validating input, invoking application logic, and returning responses.
- `lib/tasks.js`: Core task domain logic, including lifecycle transitions, assignment rules, blockers, task creation, updates, deletion, and timeline events.
- `lib/query.js`: Task filtering, searching, sorting, pagination, CSV export, and bulk processing.
- `lib/auth.js`: Authentication, session handling, and role-based authorization.
- `db.js`: Database connection and schema initialization.
- `seed.js`: Demo users, projects, tasks, and sample data.

## Authentication and Request Flow

The application uses session-based authentication.

1. A user signs in through the frontend.
2. The backend validates the credentials.
3. A session is created and an httpOnly cookie is issued.
4. Subsequent requests include the session cookie.
5. Authentication middleware identifies the user and attaches the user's information to the request.
6. Authorization checks determine whether the user can access the requested resource.

Role and project membership checks are performed on the backend rather than relying on frontend visibility alone.

## Example: Updating a Task Status

When a member attempts to move a task into In Review:

1. The frontend sends a request to the task status endpoint.
2. The Express server authenticates the user using the session cookie.
3. The server checks project membership and whether the project is archived.
4. The task lifecycle rules validate the requested transition.
5. Blocker rules are checked where applicable.
6. If the transition is valid, the task is updated.
7. A corresponding timeline event is inserted in the same transaction.
8. The updated task and its permitted transitions are returned to the frontend.

If validation fails, the server returns an appropriate error response without applying the invalid change.

## Database Consistency

SQLite is used as the persistent data store.

Important invariants are protected through:
- Primary and foreign keys.
- Unique constraints.
- CHECK constraints.
- Database transactions.
- Triggers preventing updates and deletions of task history.

Application-level rules handle permissions, project membership, status transitions, blocker validation, and assignment restrictions.

## Deployment

Locally, the application can be started using:

```bash
npm install
npm start
```

The application runs through a single Node.js process, using port 3000 by default.

The hosting configuration uses Render through `render.yaml`.

**Deployment consideration:** If SQLite is stored on an ephemeral hosting filesystem, data may not survive restarts or redeployments. A persistent disk or managed PostgreSQL database would be preferable for production use.

## Technology Decisions and Scope

The application uses a lightweight frontend and a single backend deployment to keep the project straightforward to run and review.

The following were intentionally kept outside the initial scope:

- Separate frontend and backend deployments.
- Real-time WebSocket updates.
- User registration and password-reset interfaces.
- Drag-and-drop task boards.
- Advanced full-text search.
- Email notification systems.

The implementation prioritises the ten required assignment goals over additional features.