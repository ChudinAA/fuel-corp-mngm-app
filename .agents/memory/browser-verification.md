---
name: Browser verification constraints
description: Avoiding false results when verifying protected UI with the installed Chromium
---

A successful browser debugging connection is not proof that the application page was exercised. Installed Chromium exposes extension/background targets as well as page targets.

**Why:** selecting the first debugging target produced evaluations in an extension background page rather than the app. Coordinate-driven checks produced false failures during dialog exit animations, and document-wide text checks could pass on old table content before related values finished loading in a form.

**How to apply:** verify the target type and application URL before interpreting results. Scope UI assertions to the active dialog and the required dependent values inside it, wait for asynchronous defaults/related records before submitting, and distinguish driver failures from application failures. Verify each interaction directly.

When launching a separate Chromium process for authenticated UI checks, poll the debugging endpoint until a page target exists instead of sleeping for a fixed short interval.

**Why:** Chromium startup time varies; a fixed 1.5-second delay produced a false connection-refused failure before the browser was ready.

**How to apply:** wait with a bounded retry before selecting the page target, then clean up the browser profile only after the process exits.

For authenticated smoke coverage across a Vite app's protected routes, load one protected route directly after login, then navigate to additional routes through the app's SPA history events instead of forcing repeated document reloads.

**Why:** a cold Vite module graph can take longer to render than expected, and repeated full reloads stalled headless Chromium in this environment even though the same routes rendered through client-side navigation.

**How to apply:** keep at least one real protected-route document load in the smoke test, then use the router's normal client-side navigation for the remaining read-only page checks.

When opening Radix dropdown menus through CDP, a DOM `.click()` on the trigger does not emit the `pointerdown` event the menu listens for.

**Why:** synthetic clicks alone left row action menus closed in headless browser tests, creating false failures in edit flows.

**How to apply:** dispatch a primary mouse `pointerdown` on the trigger before asserting that its menu items appeared.

Radix tabs switch on `mousedown` or keyboard activation, not on a synthetic DOM `.click()`.

**Why:** a browser test clicked the tab element programmatically but left the previous panel active.

**How to apply:** use a real CDP mouse press/release or focus the tab and send Enter/Space before asserting the new panel.

For forms that save a parent record and related chain rows through several HTTP writes, wait for every related write response before querying the child tables.

**Why:** the parent record may already reflect an edit while follow-up child replacements are still pending, so checking the parent alone can observe stale or transient child state.

**How to apply:** capture the expected child-write requests before submitting, wait for each successful response, then assert the final related rows and audit state.

When a browser test changes fixture data directly in PostgreSQL, an already-open React Query session may continue showing its cached result.

**Why:** toggling a nomenclature default in the database during an active UI test did not reliably refresh the client query; a full reload can briefly leave the browser on a transient route state.

**How to apply:** prepare fixtures before the browser session starts, or use a separate clean session. If direct database inserts are unavoidable after the session starts, reload and wait for the exact target rows before asserting; do not assume the write invalidates client query caches.

Radix popovers and dialogs render through portals outside the page's `main` element, and some dialogs reset inputs when their related query finishes.

**Why:** scenario-comment text was present in the popover but missing from a `main`-scoped assertion; an allocated-volume lookup also finished after the test had started typing.

**How to apply:** inspect the active portal through `document.body` or its dialog/popover role, and wait for related query data before entering values.

When a value is displayed inside an input, assert its `.value` or accessible label instead of searching `document.body.innerText`.

**Why:** input values are not part of `innerText`; checking the full page text for a shared ID that existed only in an input produced a false timeout.

**How to apply:** use a field-specific selector and inspect `.value` for form values; use visible text assertions only for rendered labels and content.

For Radix Select controls, focus the trigger and send Enter through the browser input channel before selecting an option from its portal.

**Why:** synthetic clicks and pointer events did not open the selector in the headless browser, while keyboard activation reliably exposed its options.

**How to apply:** use keyboard activation for Select triggers, then assert or choose the visible option; do not assume a DOM click opened the list.

CDP `Input.insertText` does not reliably create native browser undo history.

**Why:** a headless Chromium test expected Ctrl+Z to erase text inserted through `Input.insertText`, but the field value remained even though the application correctly left its own undo history untouched.

**How to apply:** when testing shortcut boundaries around text fields, assert that the application state did not change; do not require native text undo unless the text was entered through real keyboard events.

After triggering a UI mutation, do not immediately query the same record once and treat a missing result as a product failure; the save request may still be in flight.

**Why:** the planning comment test occasionally fetched before its POST completed, although the comment appeared in the database moments later.

**How to apply:** wait for the successful write response or poll the exact persisted scope with a bounded timeout before asserting the saved record.
