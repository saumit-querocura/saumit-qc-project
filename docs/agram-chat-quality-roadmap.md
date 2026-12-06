# Agram chat: what to close next

The goal is to make a busy team useful to catch up with, not to reproduce every Slack feature. Keep chat, tasks, and notebooks connected. Use [Slack's search guide](https://slack.com/help/articles/202528808-Search-in-Slack-Search-in-Slack-) and [keyboard navigation guide](https://slack.com/help/articles/115003340723-Navigate-Slack-with-your-keyboard) as benchmarks for finding and recovering context, not as release claims.

| Priority | User job | Acceptance before release |
| --- | --- | --- |
| Next candidate | Find a decision or attachment in a long chat | Search the selected chat's retained messages and file names; page older hits, show nearby context, and preserve the transcript position. Prove another member of the workspace cannot search a private chat they are not in. |
| Next | Keep a side discussion out of the main flow | Evaluate threaded replies separately from the existing quoted replies. Design unread counts, participant scope, notifications, and a phone layout before expanding the message model. |
| Next | Catch the things that need a response | Verify a realistic mix of mentions, group conversations, and cross-workspace alerts. Check mute, quick reply, and notification deduplication using actual desktop/phone builds, not only browser tests. |
| Then | Find a decision without remembering which chat it was in | Build on existing workspace search. Evaluate sender/date filters, message context, and file results. Measure realistic older-history queries before adopting an indexed search service or exposing broader results. |
| Then | Turn a conversation into work without copying text back and forth | Audit the existing task-from-message entry point before expanding links between chat, tasks, and notebooks. Source links must respect chat membership. |

Track missed notifications, finishing time for a catch-up task, and finding a seeded older decision on a narrow phone and desktop. Do not call a capability live before validating the released build.
