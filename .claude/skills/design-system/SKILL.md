---
name: design-system
description: Look, layout and behaviour rules for web screens. Use when building or reviewing UI.
---

# Design system (web)

Calm, clear and quick. A new estate manager should finish the main task on the first try.

**Layout**
- Phone first. One column at 375px, with a side menu from about 900px.
- One main action on each screen. Everything else is quieter.
- Lists become stacked rows on phones. Never scroll sideways.

**Look**
- Use tokens from the shared styles, never loose colour values in components.
- Body text is at least 16px. Contrast meets WCAG AA. Status is never shown by colour alone.
- Touch targets are at least 44px. Focus is always visible.
- Numbers use tabular figures.

**Forms**
- Labels sit above fields. Set the right keyboard and autocomplete.
- Show errors beside the field, and keep everything that was typed.
- Buttons show progress and can't be pressed twice.

**States**
- Loading, empty, no matches, error with "Try again", and an offline banner.
- Confirm only what ends access or moves money, and say what will happen.

**Code**
- Shared pieces live in `packages/ui-web`. Extend them before making a second version.
- Record each screen in `docs/SCREENS.md`.
