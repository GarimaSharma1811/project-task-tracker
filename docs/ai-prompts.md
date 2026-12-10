# AI Prompts and Usage Disclosure

## 1. Honest Account of AI Usage

AI tools were used during the development, debugging, testing, documentation, and refinement of this application.

The initial complete application, its tests, and documentation were generated with assistance from Claude, based on the assignment brief.

ChatGPT was subsequently used to review the application, troubleshoot issues, improve the user interface, and assist with code modifications and verification.

I (the candidate) directed the development process, reviewed the outputs, ran the application locally, tested functionality, and take responsibility for the final submission.

This document records the significant AI-assisted work undertaken during development.

## 2. Initial Application Development — Claude

### Prompt 1: Assignment Review

Uploaded the take-home assignment ZIP containing the README, SUBMISSION.md, and documentation templates, along with the recruiter's email.

**Outcome:**
- Reviewed the assignment requirements.
- Identified the 10 application goals.
- Summarized the expected deliverables.
- Identified the submission requirements and deadline.

### Prompt 2: Application Generation

> make this project for me

**Outcome:**

Generated the initial full-stack application, including:
- Node.js and Express backend.
- SQLite database.
- JavaScript frontend.
- Database seed script.
- API tests.
- Initial documentation.
- Deployment configuration.

## 3. Initial Testing and Corrections

The following issues were identified and addressed during verification:

1. **Test command:** Corrected the Node.js test command to use the appropriate test-file glob.
2. **Incorrect test assertion:** Corrected the timeline test's handling of null values.
3. **Task detail implementation:** Simplified an unnecessarily complicated Promise expression.
4. **Bulk operation results:** Corrected the UI so bulk-operation results remain visible after selection is cleared.
5. **Authentication response:** Changed unauthenticated session checking to return an appropriate null-user response.
6. **Timeline ordering:** Corrected the order of seeded timeline events.
7. **Dashboard presentation:** Improved chart sizing and overdue statistic styling.

## 4. Subsequent UI Improvements and Debugging — ChatGPT

ChatGPT was used during the later development and refinement stages.

The following are summaries of the actual prompts and requests used, rather than claimed verbatim transcripts.

### Prompt 3: Dashboard Review

Requested a review of the Task Tracker dashboard and suggestions to improve its appearance and presentation for the BUSY Infotech hiring assignment.

**Outcome:**
- Reviewed dashboard layout and statistics.
- Improved chart presentation and styling.
- Refined spacing, cards, and visual consistency.

### Prompt 4: Project Page Improvements

Requested improvements to the Projects page while retaining existing functionality.

**Outcome:**
- Added project search.
- Added task completion progress bars.
- Displayed completed task counts and percentages.
- Improved the project listing layout.

### Prompt 5: Task Management Improvements

Requested a complete working replacement for the frontend JavaScript file, preserving the existing application features.

**Outcome:**
- Restored task selection and Select All functionality.
- Added bulk-action controls.
- Retained task filtering and sorting.
- Retained CSV export.
- Retained pagination.
- Preserved task details, comments, blockers, and timeline functionality.

### Prompt 6: Application Verification

Shared screenshots of the Dashboard, Projects, All Tasks, My Tasks, and Alerts pages for review.

**Outcome:**
- Reviewed the visual presentation of each page.
- Identified missing or incomplete functionality for further testing.
- Checked manager and member account views.
- Tested overdue alert dismissal.
- Reviewed project visibility and role-specific controls.

## 5. What Was Verified Manually

The application was run locally and its functionality was checked through the browser.

The following were visually or functionally verified during the final review:

- Dashboard statistics and charts.
- Project listing, search, and progress indicators.
- Task listing, filters, selection, and pagination.
- CSV export availability.
- Member-specific task views.
- Overdue alerts for assigned tasks.
- Alert dismissal and notification count updates.
- Project visibility under a member account.

These checks represent the functionality actually exercised during development; they should not be interpreted as a claim that every possible scenario or automated test was independently verified.

## 6. Technical Decisions

AI suggestions were reviewed against the assignment requirements rather than accepted automatically.

For example, the alert implementation follows the requirement that users see and dismiss alerts for tasks assigned to them. Managers can also monitor overdue work through the dashboard and task filters.

The final implementation and technical decisions remain the candidate's responsibility.

## 7. Candidate Responsibility

AI tools assisted with implementation and problem-solving, but their generated outputs were not treated as automatically correct.

I reviewed the application, ran it locally, tested the main user flows, identified issues, and made decisions about the final implementation.

I take responsibility for the submitted source code, documentation, testing, and application functionality.