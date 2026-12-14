# Agram's MCP server

Agram has a built-in [Model Context Protocol](https://modelcontextprotocol.io) server, so an AI assistant can work in
Agram for a person: find and update tasks, catch up on chats and threads, write notebook pages, plan the day, answer
invitations and run the team's workflows.

- **Address:** `https://agram.work/mcp` (or `<your server>/mcp`), Streamable HTTP, stateless, JSON responses.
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

## Tools

Reading: `list_teams`, `who_am_i`, `my_day`, `list_tasks`, `get_task`, `search`, `list_conversations`,
`read_messages`, `read_thread`, `list_notebooks`, `read_notebook`, `read_page`, `list_events`, `my_inbox`,
`team_digest`, `list_workflows`.

Changing (connections allowed to make changes): `create_task`, `update_task`, `complete_task`, `archive_task`,
`comment_on_task`, `add_checklist_item`, `check_checklist_item`, `send_message`, `message_person`,
`reply_in_thread`, `react_to_message`, `create_page`, `append_to_page`, `create_event`, `respond_to_event`,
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
