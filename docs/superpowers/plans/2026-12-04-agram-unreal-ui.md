# Expressive Agram Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the signed-in workspace distinctive and lively across its daily views without changing product behavior.

**Architecture:** Build on the existing React components and CSS tokens. Establish a small set of shared visual treatments in `client/src/styles.css`, then apply them to the shell, Home, work views, and supporting views. Preserve state and API flows; use CSS and limited semantic markup changes.

**Tech Stack:** React 19, Vite 6, CSS, existing Node and browser tests.

**Spec:** `docs/superpowers/specs/2026-12-04-agram-unreal-ui-design.md`

## Global Constraints

- Use vivid teal, coral, and sunflower; no purple gradients or default grey surfaces.
- Keep Manrope body text and Space Grotesk display text.
- Regular text contrast at least 4.5:1; visible keyboard focus and reduced-motion support.
- Preserve light/dark themes, narrow screens, large text, simple mode, and core flows.
- Do not change server models, permissions, reminders, release automation, or publish a release.

## Review Focus

- A long team or page name must wrap without hiding navigation or controls; inspect shell at 320px and desktop widths in Task 1.
- A user with reduced motion must receive state feedback without transitions; inspect Task 1 CSS media rules.
- An overdue task and a dragged card must remain distinguishable without color alone; inspect Task 3 states.
- An empty Home or achievements view must remain useful rather than implying failure; inspect Task 2.
- Dark theme and large text must preserve visible controls and readable overlays; inspect Tasks 2–4.

---

### Task 1: Shared workspace language

**Files:** Modify `client/src/styles.css`, `client/src/App.jsx` only if semantic shell markup is needed.

**Interfaces:** Reuse current CSS variables, `.sidebar`, `.topbar`, `.panel`, `.panel-h`, `.btn`, `.tag`, `.empty`, and mobile `.tabbar`; add narrowly named classes only where a reusable treatment needs one.

- [ ] Inspect the current shell at desktop and narrow widths, including long names, dark theme, and large text.
- [ ] Implement a clear active destination, page header, section heading, primary action, and empty-state treatment using existing tokens and solid layered color.
- [ ] Add explicit hover/focus states and a `prefers-reduced-motion` fallback to every new transition.
- [ ] Run `npm run build --prefix client`; expect a successful Vite build.
- [ ] Check `git diff --check` and commit the shell/system change.

### Task 2: Home and achievements

**Files:** Modify `client/src/views/Home.jsx`, the achievements UI in `client/src/views/pages.jsx`, and related rules in `client/src/styles.css`.

**Interfaces:** Keep existing `useStore`, progress calculations, route callbacks, and achievement data. No new API shape.

- [ ] Inspect populated and empty Home/achievement states, including narrow width and large text.
- [ ] Give Home an editorial welcome, a more legible next action, and a composed daily progress view; make earned achievements recognizable without hiding their names or criteria.
- [ ] Preserve task completion, focus, navigation, and quick add handlers.
- [ ] Verify a populated and empty state by rendering/building the app and checking relevant browser behavior; run `npm run build --prefix client`.
- [ ] Check `git diff --check` and commit Home/achievement work.

### Task 3: Work views and collaboration

**Files:** Modify `client/src/styles.css`; modify `client/src/views/TasksView.jsx`, `client/src/views/Events.jsx`, `client/src/views/Messages.jsx`, and `client/src/components/TaskDrawer.jsx` only where markup improves hierarchy.

**Interfaces:** Keep existing drag/drop, task, event, conversation, call, and drawer handlers. Continue to use the app's current status and priority values.

- [ ] Inspect board/list, events/calendar, messages, and task drawer in populated, empty, and conflict states.
- [ ] Apply consistent column, card, schedule, message, and drawer hierarchy with solid color accents and clear status text; keep overlap warnings prominent.
- [ ] Ensure drag, keyboard focus, unread activity, call recording, and overdue states remain visible without relying only on color.
- [ ] Run `npm run build --prefix client` and the existing alarm and server tests relevant to these views.
- [ ] Check `git diff --check` and commit work-view changes.

### Task 4: Supporting views and verification

**Files:** Modify `client/src/styles.css` and supporting view components only where needed for shared header, cards, filters, and empty-state consistency.

**Interfaces:** Reuse Task 1 shared treatments. Preserve all route IDs and existing handlers.

- [ ] Inspect insights, people, files, notebooks, settings, archived, declined, focus, and overlay surfaces for old generic or grey treatments.
- [ ] Apply the shared language, keeping focus mode quiet/full screen and dialogs usable at 320px.
- [ ] Check light/dark themes, reduced motion, keyboard focus, and large text; calculate contrast for new foreground/background pairs.
- [ ] Run client build, existing browser workflow, and relevant unit tests; expect no regressions.
- [ ] Request code review, fix material findings, and create a reviewable PR. Leave release PR #46 unchanged.
