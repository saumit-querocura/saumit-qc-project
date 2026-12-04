# Smart scheduling design

People can type a task, reminder, or event in ordinary language and inspect the interpreted schedule before saving. The existing explicit task date controls and event time fields remain editable and always take precedence over parsed text. A dedicated New event button sits immediately below New task.

Use a maintained date parser for natural phrases, with a small intent layer for `remind me` and `schedule an event from … to …`. Preserve the existing `@`, `#`, `!`, `^`, `+`, and `~` shortcuts. If a phrase is incomplete or ambiguous, retain it in the title and ask for explicit times in the form rather than silently guess. Show parsed times in a preview. Event reminders default to none and offer start time plus before-start offsets. The server stores the offsets and sends an alarm notification once per event, offset, and start time to its creator and attendees. Stronger alarm audio retains mute, autoplay fallback, and a bounded duration.

Alternatives considered: custom regex only (too brittle for varied phrasing), a remote AI parser (latency, privacy, cost, uncertain output), and a local maintained parser with deterministic intent handling. The last provides broad language coverage with inspectable results and no network dependency at entry time.

Constraints: no automatic release publication; event times use the team's existing wall-clock model; reminders are idempotent and respect edits and deletions; malformed and past times must not create surprise reminders.

## Language expansion

Accept common variants such as polite reminder requests, “set an alarm,” “by 6pm,” “6 tonight,” event ranges using “between” or “until,” and events expressed as a start plus duration. A task work interval fills its start and due fields. Preserve ordinary titles that merely contain a weekday, clock time, or event-related noun; require clear scheduling context before extracting these phrases. Show the interpreted type and cleaned title in the quick-add preview. Explicitly chosen schedule controls remain authoritative.
