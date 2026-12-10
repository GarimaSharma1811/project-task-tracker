# Plan

## How did you break the work into sessions?

The work was done in one sitting, in six passes. Each pass ended with something runnable and tested, so each could be a commit.

1. **Foundation: schema and rules.** Database schema with constraints and the append-only triggers; the error type.
2. **Domain.** `lib/tasks.js`: the status graph, assignment, blockers with cycle detection, create/update/delete, timeline events.
3. **API.** Auth and roles, projects, tasks, the list/search/filter/sort/page/CSV query builder, bulk, dashboard, alerts.
4. **Seed data and tests.** Backdated demo data (so charts and alerts are not empty); 13 API tests covering each rule that the brief spells out.
5. **UI.** Login, dashboard, projects, the shared task list with bulk bar, task detail with timeline, alerts. Then a headless-browser pass.
6. **Docs and deployment config.**

## What order did you build in, and why that order?

Rules before screens. The riskiest goals are the ones with precise behaviour (4: lifecycle, 7: bulk reporting, 9: immutable history, 10: alert
reappearance). They are cheap to get right in the data layer and expensive to retrofit under a UI, so they were built and tested first. The task list, the largest piece of UI,
was written once as a component and reused for All tasks, My tasks and each project page.

## What did you estimate versus what it actually took?

The brief budgets about 12 hours. I did not track wall-clock time by activity. **[Fill in your own real hours before submitting; this
section is only honest if it reflects your time and your review.]** Where my effort went by size, from largest to smallest: the task domain logic, the task list UI with bulk actions, the
query builder, the test suite, and the dashboard/alerts. Unplanned time went to three bugs found by testing, listed in `ai-prompts.md`.

## What did you cut when you ran short?

Nothing from the 10 goals. Cut or left simple on purpose:

- No user-management screens (accounts are seeded); no password reset.
- No FTS search (plain `LIKE`); no websockets; no drag-and-drop board.
- Alerts are per-assignee (see `decisions.md`); managers use the dashboard and the Overdue filter.
- The cross-page "select all N matches" bulk selection: selection works across pages, but there is no one-click "select everything matching".
- None of the stretch ideas. The cycle check on blockers (a stretch item) was kept because it was a few lines and prevents an impossible state.
