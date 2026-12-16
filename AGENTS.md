# DRAGON Network Explorer

Keep the app independent of other checkouts and datasets. Process selected files locally.
Keep scientific labels clear and leave implementation details out of the interface.
Keep expensive data processing and layout work off the UI thread.

## UI design

Use the current daisyUI theme for standard UI elements. Do not modify the theme.
Keep default component styles wherever possible.

Keep the interface minimal. Give every element a functional purpose and omit
decoration. Make each control's purpose clear through its label, appearance
and placement. Do not add text explaining what controls do.

## Code readability

Write for the next person who will read and change the code.
Group related statements, separating validation, preparation and state changes
with whitespace. Prefer ordinary control flow over dense expressions that hide
branches, side effects or error handling. Name intermediate results when useful.

Use domain names, boolean conditions that read naturally and familiar abbreviations.
Add concise comments where names and structure leave context or flow unclear.

Start from today's behavior. Extract helpers for meaningful operations and shared
rules. Introduce general interfaces only for concrete uses. Weigh clarity against
the cost of indirection.

Run npm run check, npm test and npm run build before handing off changes.
