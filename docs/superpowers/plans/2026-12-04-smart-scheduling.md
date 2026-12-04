# Smart Scheduling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add plain-language scheduling, event reminders, a visible event action, and stronger alarms.

**Architecture:** Parse phrases locally into an editable draft. Store event reminder offsets on the event and deliver them through the existing server reminder loop with an idempotency table.

**Tech Stack:** React, Vite, Express, SQLite, Node tests.

**Spec:** `docs/superpowers/specs/2026-12-04-smart-scheduling-design.md`

## Global Constraints

- Keep v2.16.0 release PR open; do not publish.
- Preserve existing quick-add shortcuts and explicit scheduling controls.
- Keep team wall-clock and idempotent reminder semantics.

## Review Focus

- Ambiguous times should not silently schedule.
- A reminder on a moved event should use its new time.
- Duplicate sweeps should not duplicate notifications.
- Invited attendees should receive event reminders.
- A parsed time should remain editable before save.

---

### Task 1: Parse natural scheduling phrases

**Files:** `client/src/smart-schedule.js`, `client/src/components/overlays.jsx`, `client/src/views/Events.jsx`, `client/tests/smart-schedule.test.mjs`

- [x] Test task due time, reminder intent, event range, and ambiguous phrases.
- [x] Run tests and observe failures.
- [x] Implement parser and editable previews in the two forms.
- [x] Run tests and client build.
- [x] Commit.

### Task 2: Deliver event reminders

**Files:** `server/src/db.js`, `server/src/routes/events.js`, `server/src/routes/organize.js`, `server/test/event-reminders.test.js`, `client/src/views/Events.jsx`

- [x] Test event reminder validation, delivery, edit, duplicate sweep, and recipients.
- [x] Run tests and observe failures.
- [x] Add schema, API fields, event form controls, and scheduler.
- [x] Run server suite.
- [x] Commit.

### Task 3: Add entry point and stronger alarm

**Files:** `client/src/App.jsx`, `client/src/workspace-design.css`, `client/src/components/ReminderAlarm.jsx`

- [x] Add New event under New task, opening the event editor.
- [x] Raise alarm sound presence with safe output and existing mute behavior.
- [x] Run client build and alarm tests.
- [x] Commit.

### Task 4: Verify and review

- [x] Run full server suite, client tests, and client build.
- [x] Review diffs for time zones, accessibility, and release isolation.
- [x] Open a PR without merging the release PR.
