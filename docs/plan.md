# Development Plan

## Development Approach

The application was developed iteratively, with the work divided into six major phases.

## Phase 1: Database and Foundation

- Reviewed the assignment requirements.
- Designed the relational database schema.
- Defined users, projects, tasks, assignments, blockers, sessions, and task events.
- Added database constraints and validation mechanisms.
- Established the initial project structure.

## Phase 2: Core Business Logic

- Implemented task creation and updating.
- Implemented task status transitions.
- Added assignment validation.
- Implemented blocker relationships.
- Added task history and timeline events.
- Implemented task deletion while preserving history.

## Phase 3: Backend API

- Implemented authentication and session handling.
- Added manager and member access controls.
- Implemented project management endpoints.
- Implemented task management endpoints.
- Added task searching, filtering, sorting, and pagination.
- Implemented bulk operations and CSV export.
- Added dashboard aggregation and overdue alerts.

## Phase 4: Testing and Debugging

- Added demo data.
- Created API tests.
- Tested authentication and role restrictions.
- Tested task lifecycle validation.
- Tested blockers and assignment rules.
- Tested bulk operations.
- Tested alert dismissal behaviour.
- Corrected issues identified during testing.

## Phase 5: Frontend Development and Refinement

- Implemented the login interface.
- Developed the Dashboard.
- Developed the Projects page.
- Implemented All Tasks and My Tasks.
- Added task details, comments, and timeline views.
- Developed the Alerts page.
- Improved chart styling, project searching, and project progress indicators.
- Reviewed the application using manager and member accounts.

## Phase 6: Documentation and Submission

- Prepared the architecture documentation.
- Documented the database schema.
- Recorded technical decisions.
- Documented the development process.
- Recorded AI usage.
- Prepared the GitHub repository and deployment deliverables.

## Development Order and Reasoning

Database design and business logic were prioritised before frontend development because the application depends on consistent task lifecycle rules, access restrictions, and permanent task history.

The API was developed around these rules before the frontend was connected to it.

The frontend was then built around the available API functionality and refined through browser-based testing.

## Time Management

The assignment specified approximately 12 hours of expected effort spread over one week.

Actual development time was not consistently recorded by activity. The candidate should enter the honest total time spent before submission rather than estimate or invent a figure.

## Scope Management

The primary focus was completing the ten required assignment goals.

Additional features such as real-time updates, advanced full-text search, drag-and-drop task boards, and email notifications were not prioritised because they were outside the essential scope.

## Final Verification

The application was reviewed locally using manager and member demo accounts.

The visible functionality checked included:
- Dashboard statistics and charts.
- Project listing and searching.
- Project completion progress.
- Task filters and pagination.
- Task selection and bulk-action interface.
- Member-specific task views.
- Overdue alerts and alert dismissal.

Additional automated and deployment checks should be completed before final submission.