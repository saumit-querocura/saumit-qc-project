# Task workflows

Workspace admins can edit **Settings → Task workflows** on Teams Pro, Business or Enterprise. Use a destination status, choose a priority and/or an existing workspace label, check the preview, and enable and save the rule.

- One saved rule per destination status, per workspace.
- Runs only when an existing, non-archived task changes status through the task transition path, including bulk moves. Creating a task in that status or saving the same status does not trigger it.
- A workflow applies to the moved task, not to subtasks or its next recurring copy. Priority is set after manual status changes; labels are added without removing any existing labels. Deleted workspace labels are removed from rule actions.
- A run that changes task data appears in task activity with the original actor. Workflows never change status themselves, assign anybody, or send their own messages or notifications.
- Dialing back to Teams pauses all rules without deleting them. If the workspace comes back to Teams Pro or higher, enabled rules resume for future moves only.
- Multi-step automation, custom conditions, webhooks, and integrations are not part of this release.
