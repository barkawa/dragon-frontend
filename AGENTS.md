# DRAGON Network Explorer

Keep the app independent of other checkouts and datasets. Process selected files locally.
Keep scientific labels clear and leave implementation details out of the interface.
Keep expensive data processing and layout work off the UI thread.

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
