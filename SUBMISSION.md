# Submission

## Links

- **GitHub repository:** https://github.com/GarimaSharma1811/project-task-tracker
- **Live application:** https://project-task-tracker-9duo.onrender.com

## Notes for the reviewer

- **Hosting:** The application is deployed on Render's free web service. The instance spins down after inactivity, so the first request may take around 50 seconds or longer to wake up.
- **Database:** The application uses SQLite. The free hosting filesystem is ephemeral, so the database may be recreated and reseeded with demo data after an instance restart or redeployment. Data created during review may not persist.
- **Run locally** (Node.js 22): `npm install && npm start`, then open http://localhost:3000. An empty database is seeded automatically on first start. `npm run seed` resets and reseeds the database; `npm test` runs the API test suite.
- **Where to look first:**
  - `server/lib/tasks.js` – task business rules.
  - `server/lib/query.js` – search, filtering, bulk operations and CSV export.
  - `server/db.js` – database constraints and triggers.
  - `docs/decisions.md` – key technical decisions.
- **How this was built:** The initial implementation was generated with AI assistance and subsequently modified, debugged and tested. See `docs/ai-prompts.md` for the AI usage disclosure and prompt summaries.

## Demo credentials

Every seeded account uses the password `Demo@1234` (change it using the `DEMO_PASSWORD` environment variable).

| Role | Email | Password |
|---|---|---|
| Manager | manager@demo.test | Demo@1234 |
| Manager (second) | manager2@demo.test | Demo@1234 |
| Member (assigned to WEB, APP and SUP; not ERP) | member@demo.test | Demo@1234 |
| Member (has overdue alerts) | karan@demo.test | Demo@1234 |

## Technology stack

| Layer | Technology | Reason |
|---|---|---|
| Frontend | Vanilla JavaScript, HTML and CSS, inline SVG charts | Lightweight single-page application without a frontend build pipeline. |
| Backend | Node.js 22, Express 4 | Simple REST API and server-side business logic. |
| Database | SQLite with `better-sqlite3` | Relational integrity, transactions and database triggers without requiring a separate database server. |
| Authentication | bcryptjs and HTTP-only session cookies | Password hashing and session-based authentication. |
| Hosting | Render | Single web service serving both the API and frontend. |

## Goal checklist

| # | Goal | Status | Implementation |
|---|---|---|---|
| 1 | Accounts and roles | Done | Email/password authentication, password hashing, HTTP-only session cookie and role-based authorization. Manager-only operations are enforced on the server. Members can access only their permitted projects. User accounts are seeded rather than created through the UI. |
| 2 | Projects | Done | Create, edit, archive and restore projects. Project keys remain immutable. Archived projects are hidden from default views and are read-only. |
| 3 | Tasks inside projects | Done | Create, edit and soft-delete tasks. Tasks support titles, descriptions, priorities, optional due dates and multiple blockers. Blocker cycles are checked. |
| 4 | Task lifecycle | Done | Centralized state-transition rules used by individual updates and bulk actions. Invalid transitions and completion with open blockers are rejected with an explanatory response. Reopening a completed task moves it to In Progress. |
| 5 | Assignment | Done | Multiple member assignments per task. Removing a project member also removes their assignments and records the change. Includes a My Tasks view. |
| 6 | Search and filtering | Done | Search, filtering by project, status, assignee, priority and overdue status, sorting, and pagination with total counts. |
| 7 | Bulk actions | Done | Bulk status changes, adding/removing assignees and setting due dates. Results report individual successes and rejections. Filtered tasks can be exported to CSV with formula-injection protection. |
| 8 | Dashboard | Done | Open, overdue, due-this-week and completed-this-week metrics; task breakdowns by status and assignee; and an eight-week completion chart. The week runs Monday to Sunday. |
| 9 | Immutable history | Done | Records task creation, field changes with old and new values, the acting user, assignments and comments. Database triggers prevent history edits and deletions. |
| 10 | Overdue alerts | Done | Overdue task alerts with a badge and alerts page. Users can dismiss their own alerts; alerts can reappear when the due date changes. Alerts are scoped to tasks assigned to the logged-in user. |

## How much time did you actually spend?

**[Enter your actual total hours.]**

Include time spent understanding the starter project, implementation, debugging, testing, documentation, deployment and preparation for the follow-up discussion.

## What would you do next, with another 12 hours?

1. Migrate SQLite to PostgreSQL so data persists across restarts and supports multiple application instances.
2. Add account management for managers, including invitations, deactivation, role changes and password resets.
3. Improve query performance with batched queries and full-text search.
4. Add a select-all-matching option for bulk operations and a Kanban-style board view.
5. Add automated browser-level tests and integrate them into CI.

## What are you least happy with in this codebase, and why?

The frontend is the area I would improve first. The application logic and UI are concentrated in `client/app.js`, which makes the file harder to maintain as more screens and interactions are added. Re-rendering views after actions can also discard partially entered form values. I would introduce clearer component boundaries and add automated browser tests.

The backend is comparatively more structured: business rules are centralized, database constraints protect data integrity, and API tests cover important operations. I would continue building on that separation while improving frontend maintainability.
