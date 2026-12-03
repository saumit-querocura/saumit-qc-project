# Agram: expressive workspace design

## Intent

Make the signed-in app feel immediately distinctive, lively, and enjoyable while people plan, collaborate, and finish work. The public website already has the vivid teal, coral, and sunflower palette; the app should carry that personality through its daily surfaces. Keep the existing tasks, events, messages, calls, focus mode, and team flows intact.

## Direction and approaches

The proposed lead direction is **a bold visual world**: a recognizable shape, color, and typography system shared across app views. Small motion and achievement feedback reinforce it.

Two other approaches were considered:

- **Motion first:** more animated transitions and feedback across the existing cards. This could feel lively but would leave the many views visually similar and would need careful reduced-motion handling.
- **Progress first:** turn milestones and stats into a more game-like layer. This could make achievements clearer, but would overemphasize scores in a tool where useful work and team context should lead.

The visual-world approach gives every view a coherent identity without making tasks harder to read. The palette remains vivid teal, coral, and sunflower, with no purple gradients or default grey surfaces.

## Visual system

- Use dark ink and saturated teal for navigation and anchor surfaces; use pale mint and warm white for working areas. Coral calls attention to action and new activity. Sunflower marks progress, success, and the active location.
- Use solid colors, layered shapes, editorial rules, and small illustrations or icons. Avoid diffuse glow, large multicolor gradients, and generic floating glass cards.
- Keep Manrope for text and Space Grotesk for display. Give page titles a clearer hierarchy, with a short human subtitle where helpful.
- Define shared tokens and reusable treatments for page headers, section titles, empty states, status labels, task cards, and action bars. Components should respond to light and dark themes.
- Make interactive states legible without depending on color alone. Maintain at least 4.5:1 contrast for regular text and visible keyboard focus.

## App surfaces

1. **Shell and navigation.** Make the current team, current destination, unread activity, and quick actions immediately distinguishable. Keep the existing information architecture and accessible mobile navigation.
2. **Home and achievements.** Give the opening screen a strong editorial welcome, a prominent next action, and a clear progress composition. Surface earned achievements as recognizable moments without turning incomplete work into failure.
3. **Tasks and board.** Make status columns and task cards easier to scan at speed. Use consistent priority, due, assignment, and drag states. Preserve dense mode and keyboard paths.
4. **Events and calendar.** Use the same visual language for scheduled time, task deadlines, overlap warnings, and creation controls. Conflicts must remain prominent and readable.
5. **Messages and calls.** Make conversation navigation and unread state clear; carry the palette into call controls, reactions, and recording indicators while preserving high contrast.
6. **Focus and overlays.** Keep focus mode visually quiet and full screen. Use expressive color only for entry, completion, alarms, and explicit controls. Modals and drawers share the same title and action hierarchy.
7. **Supporting pages.** Apply the shared header, card, filter, empty-state, and feedback system to insights, files, notebooks, people, settings, and archive/declined views.

## Interaction and motion

- Use brief, purposeful transitions for view entry, navigation selection, task movement, completion, and milestone reveal. Avoid motion that blocks input or repeats continuously.
- Respect `prefers-reduced-motion`; every state must be understandable without animation.
- Make drag targets, save confirmation, errors, and loading states explicit. Keep action labels plain and undo available where the existing behavior supports it.

## Constraints and non-goals

- No change to server data models, permissions, reminder delivery, release automation, or core task behavior in this pass.
- No new tracking, audio, gamification scoring, or external design dependency.
- Keep the app usable on narrow screens and with large text/simple mode. Preserve existing dark theme and branded team colors where they carry meaning.
- Work on a feature branch. The v2.16.0 release candidate remains separate; design work does not publish a release.

## Verification

Check representative flows at desktop and mobile widths: Home, board, task drawer, events, messages, achievements, focus mode, and Settings. Verify light/dark themes, keyboard focus, reduced motion, text contrast, and large text. Run the client build, existing browser tests, and relevant unit tests before a reviewable PR. Merge only after review and CI are green.
