# Weekly capacity planning

**Insights → Weekly capacity** is available in Teams Pro, Business and Enterprise workspaces. Active workspace members can view the live plan. Admins and managers can set, edit or clear one person's availability in a selected Monday–Sunday week. Availability is specific to that week; it's never inferred from a previous week or used as an employment-hours record. A blank value means it hasn't been set. An explicit zero means the person is unavailable.

Allocation uses each open, unarchived top-level task in the active workspace, excluding archived projects. It counts the task once in its due week (or its start week if only a start date is present). A task with neither date is counted in the unscheduled backlog, not in the weekly hours. A scheduled task without any active, accepted assignee appears in the unassigned tally. If several active assignees have accepted the task, it divides estimated hours equally. Missing estimates increase the missing-estimate count, not the hours; the displayed open capacity is only an upper bound until estimates are entered. Subtasks are excluded to avoid counting the same work at two levels.

Earlier weeks are a live view of tasks still open today, not a record of past utilization. The panel doesn't calculate calendar availability from meetings, leaves or public holidays, and isn't a timesheet. Availability and aggregates are isolated to the selected workspace.

API:
- `GET /api/workload-capacity?week_of=YYYY-MM-DD`. Omitting the date defaults to the current Monday in the workspace time zone.
- `PUT /api/workload-capacity/:userId` with `{ "week_of": "YYYY-MM-DD", "capacity_hours": 24 }`. Pass `null` to clear; finite values from 0 to 168 fit within the hours in a week. The API enforces the plan, active membership and edit role independently of the UI.
