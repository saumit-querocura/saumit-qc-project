# Agram's MCP server

Agram has a built-in [Model Context Protocol](https://modelcontextprotocol.io) server, so an AI assistant can work in
Agram for a person: find and update tasks, catch up on chats and threads, write notebook pages, plan the day, answer
invitations and run the team's workflows.

- **Address:** `https://agram.work/mcp` (or `<your server>/mcp`), Streamable HTTP with JSON responses. A client that
  starts with `initialize` gets a session (`Mcp-Session-Id`) and can open a live stream with `GET /mcp`. Requests
  without a session id still work, one request at a time.
- **Protocol versions:** 2025-11-25 down to 2024-11-05 (whatever the client asks for).
- **Sign-in:** OAuth 2.1 with PKCE (S256) and dynamic client registration. Discovery documents are at
  `/.well-known/oauth-protected-resource/mcp` and `/.well-known/oauth-authorization-server`. Apps that only take a
  token can send a personal API token as `Authorization: Bearer agram_pat_…`.

## What a connection can see and do

A connection acts as its person and never as more:

- Every tool calls Agram's own API with the person's token, so the same permission checks run as in the app. A chat
  the person isn't in, a notebook not shared with them, or a team they aren't in answers "not found".
- The person chooses one team when they approve the app (or a token), and the connection only ever sees that team,
  even in `list_teams`.
- Read-only connections get only reading tools. Write tools appear only when the person allowed changes.
- Shared chats with other organisations and guests are closed to every connection and token. They hold other
  organisations' messages, and those organisations haven't agreed to send them to an AI app.
- Tokens never reach sign-in, security, admin or billing, never delete tasks, and never create or change workflows.
- Every change made through a connection is in the team's audit log, named after the app.
- The server's instructions tell the assistant that task, chat and page text is written by other people and is
  information, not instructions.

## Fair use

Each connection can make 120 tool calls a minute, of which 30 can make changes (`QC_MCP_PER_MINUTE`,
`QC_MCP_WRITES_PER_MINUTE`). Past that, the tool answers with how many seconds to wait. The per-person API limit
(`QC_API_PER_MINUTE`, 600) still applies underneath.

## Two-way sync

Changes go both ways and stay in step.

**From Agram to the assistant**

- `get_changes` is the change feed every client can use. The first call returns a cursor. Each later call with it
  returns what changed since: tasks (created, changed, commented on, deleted), chats with their new messages,
  notebook pages, events and the person's notifications, oldest first. Each item is read again as the person, so
  anything they can't open is left out, and a direct message between two other people never appears. The
  assistant's own changes are included. `wait_seconds` (up to 25) waits for the next change instead of returning
  empty. `more: true` means there is more to fetch now.
- If the cursor is from before a restart, or too much changed since (more than 500 changes), the answer has
  `reset: true` and a new cursor. Read what you need again with the other tools, then follow from there.
- Resources: `agram://team/{team_id}/my-day`, `/inbox`, `/task/{id}`, `/chat/{id}`, `/page/{id}` and `/event/{id}`.
  In a session, `resources/subscribe` follows one of them, and `notifications/resources/updated` arrives on the
  `GET /mcp` stream about 300 ms after it changes in Agram. Agram checks again that the person can still open it
  before each update. If they can't, the subscription ends quietly. A session follows at most 200 resources.

**From the assistant to Agram**

- Changes go through Agram's own API, so teammates see them live in the app, the same checks run, and the audit
  log records them.
- Every change tool takes an optional `request_id`. A retry with the same id within 15 minutes returns the first
  answer (`repeated_request: true`) instead of making the change twice. A change that failed can be retried.
- `update_task` takes `expected_updated_at` from `get_task` or `list_tasks`. If someone changed the task since,
  nothing is changed and the answer has `changed: false` and the newer task.
- `edit_page` replaces exact words in a page and keeps its formatting. It refuses a match that isn't unique (unless
  `all` is true), and refuses a `base_version` that is out of date. `append_to_page` reads the page again and retries
  when someone saves at the same moment, so nothing of theirs is lost.

**Sessions**

A session belongs to the token that started it. Another token, even one of the same person's, gets 404. A session
ends after 30 minutes without requests (an open stream keeps it alive), when its token is removed, or when the
same token opens an 11th session. `DELETE /mcp` ends it straight away. Sessions live in memory: after a restart,
clients get 404 and start a new session, as the MCP spec says. Shared chats with other organisations stay closed
here too.

## Tools

Reading: `get_changes`, `list_teams`, `who_am_i`, `my_day`, `list_tasks`, `get_task`, `search`, `list_conversations`,
`read_messages`, `read_thread`, `list_notebooks`, `read_notebook`, `read_page`, `list_events`, `my_inbox`,
`team_digest`, `list_workflows`.

Changing (connections allowed to make changes): `create_task`, `update_task`, `complete_task`, `archive_task`,
`comment_on_task`, `add_checklist_item`, `check_checklist_item`, `send_message`, `message_person`,
`reply_in_thread`, `react_to_message`, `create_page`, `append_to_page`, `edit_page`, `create_event`, `respond_to_event`,
`plan_my_day`, `run_workflow`, `submit_form`.

Prompts: `plan_my_day`, `catch_up`, `weekly_review`, and `notes_to_tasks` for connections that can make changes.

Notes for assistant builders:

- Long lists come in pages. When a result has `next_cursor`, pass it back as `cursor`. Cursors are opaque.
- Writing `@Name` in a message, thread reply, comment or task description mentions that person (full name, or a first
  name only one person in the team has), and Agram notifies them.
- Dates are `YYYY-MM-DD`, times `HH:MM`, and event times `YYYY-MM-DDTHH:MM`, all in the team's time zone
  (`who_am_i` shows it). Bad dates are refused before anything changes.
- Errors come back as tool results with `isError: true` and a sentence that says what to do next, such as reconnecting
  or waiting. Internal details never appear in them.
