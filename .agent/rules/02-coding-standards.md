# Coding Standards and Patterns

Keith's working conventions, trimmed from his larger Nuxt projects to what fits a static, client-only page. See
[01-app-architecture.md](01-app-architecture.md) for what's decided and what's TBD.

## General

- Follow SOLID and shallow OOP principles where they improve clarity and reuse.
- Keep the math apart from the page: anything that computes goes in `forecast.js` (the forecast) or `chart.js` (the
  chart's geometry), with no DOM and no Vue, so it can be tested; `app.js` holds state, storage and the page's actions.
- **Nothing service-specific outside the service profile** (`SERVICE` in `app.js`): the service's name, its unit, its
  default limit, its environment names and its hints. A reading's value is `amount`, never a unit's name.
- Prefer a TDD-style loop for new or changed behavior:
  - Clarify the behavior in plain language.
  - Write or update focused tests for it (`tests/`, Node's own runner: `npm test`).
  - Implement the change.
  - Re-run the tests until they pass.
- When fixing a bug, add a minimal test that reproduces it first, where the bug is in the math.
- Avoid hard-coded values: anything configurable or reused is a named constant at the top of its file (the math's in
  `forecast.js`, the page's in `app.js`).
- Check the page in a browser after changing it (the `usage-eye` launch entry serves it on port 8073): the console
  stays empty, and it works at a phone's width.
- Comments: see [comments.md](comments.md). End comments with periods except for very short descriptors, and write for
  an unfamiliar team member reading this in 6+ months.

## Syntax

- Always use semicolons.
- Use trailing commas in multi-line arrays and objects.
- Use spaces, 2-space indentation. No tabs.
- CSS properties within a rule are alphabetized, unless an inline dependency order is clearly documented.
- Do not use `display: grid;`. Like tables, it is not very mobile-friendly. Use `flex`, or another approach instead.
  - **Open for Keith to reconsider.** A responsive `repeat(auto-fit, minmax(…))` grid reflows to a single column on
    narrow screens without media queries, which is a fair counterpoint. Keith's call; until he changes it, the ban
    stands.
  - Tabular data (the project and day tables) uses a real `<table>` inside a horizontally scrolling wrapper, for its
    semantics and screen readers.

## Vue

- Vue 3's Composition API, with `setup()` returning what the template uses. There are no single-file components (no
  build), so the template is in `index.html`.
- **The template is parsed by the browser before Vue sees it,** so it must be valid HTML: lower-case attribute names,
  no self-closing non-void elements, and table rows only inside `<tbody>`. Bind attributes plainly (`type="file"`,
  never `:type="'file'"`).
- No `async` computed properties: a computed returns its value, not a Promise. Hold async results in a ref.
- An async event handler (reading an imported file) handles its own rejection, so nothing is left as an unhandled
  promise.
- Avoid direct DOM access; the exceptions are moving focus (to a field, or back to a block's Up or Down button after
  Vue moves its block, by `id`), creating the download link for an export, measuring the chart's box (a function ref
  and a `ResizeObserver`), and measuring the blocks while one is dragged.
- **Refs inside a `v-for` are arrays.** The blocks are rendered in a `v-for`, so a string `ref` inside one is filled
  as an array; use a function ref (`:ref="setChartBox"`) for a single element there.
- **SVG in the template:** the browser lowercases attribute names it doesn't know, so a bound camelCase SVG attribute
  (`:viewBox`) arrives as `viewbox` and does nothing. The chart sets `width` and `height` in pixels instead of a
  `viewBox`.

## Storage

- `localStorage` for everything kept, under one versioned key. Bump the key's version if the stored shape changes in
  a way old data can't be read as.
- Read anything from storage, or from an imported file, as untrusted (another tab, an older version or a hand edit
  may have written it): check it item by item and fall back to nothing rather than failing.
- A write that fails (storage blocked or full) is said on the page, with export offered; never a silent loss.

## Errors and messages

- `catch` blocks are not for **expected** flows, even when those flows are themselves failures (an invalid field, a
  file that isn't JSON). Handle expected outcomes in normal control flow; `catch` only what can really throw
  (`JSON.parse`, storage access).
- No `console.*` in the shipped page; say what went wrong on the page instead.
- **How an action went** (saved, imported, deleted) is one line under the header, said with `report(text, tone)`:
  the tone is `'done'` (green, a tick) or `'problem'` (amber, "!"), for an action that didn't work (a file that
  couldn't be imported). Its `role="status"` region stays in the page even when empty, so screen readers announce
  each new line; the line inside is keyed by a count, so it's drawn afresh, with a brief glow, even when its words
  repeat. A problem the person must act on (storage blocked) is `role="alert"`, in the problem tone.
- **A form's problem** sits under the form, tied to its field with `aria-describedby`, marks the field `aria-invalid`,
  and moves focus to it. The form validates itself (`novalidate`) rather than relying on the browser's bubbles.
- `confirm()` before anything that loses data (deleting a reading, replacing readings with the sample, resetting),
  saying what will be lost.

## HTML structure

- Exactly one `<h1>`, headings in order without skipping levels, and landmark tags (`<header>`, `<section>` with an
  `aria-labelledby`, `<footer>`) where they fit.
- **Panels are `<details>` with the heading inside `<summary>`,** so they open and close without script and announce
  their state. Nothing interactive goes inside a `<summary>` (it would toggle the panel too); a panel's own buttons go
  at the top of its body.
- The page has its title and description meta, and a `<noscript>` line saying it needs JavaScript.

## Accessibility

- **Focus:** every focusable element shows one ring (`:focus-visible` in `app.css`, color `--focus-ring`). Never
  remove an outline.
- **Contrast (WCAG AA):** text 4.5:1 and the parts of controls 3:1, on every surface. `--text-muted` (slate-400) is the
  dimmest text color; don't go dimmer.
- **Color never carries meaning alone.** A project's place against its limit is a colored bar *and* words ("near the
  limit"); a struck-through reading is unticked.
- **Controls say what they are and what state they're in:** icon-only buttons have an `aria-label` naming their
  target ("Delete the SC34 Prod reading for 2026-12-11"); on/off toggles use `aria-pressed`; a project's checkbox is
  indeterminate when only some of its environments are ticked.
- **Forms:** every field has a visible `<label>`.
- **Motion:** follow `prefers-reduced-motion` (transitions and animations are turned off under it).
- **The chart** is an image named for what it shows (`aria-label`, with each line's projection), focusable, and read
  day by day with the arrow keys into a polite live region; its tooltip follows the pointer and the keys alike. Every
  number on it is also in the tables. A legend names the lines whenever there are two or more.

## CSS

- Plain CSS in `app.css`, no framework. Tokens (`:root` custom properties) for colors, fonts, radii and timings; the
  rest uses them rather than hard-coded values.
- Order in the file: tokens, base elements and utilities, then the page's parts.
- BEM names: `.block`, `.block__element`, `.block--modifier`. States are modifiers too (`.chip--off`,
  `.limit__fill--over`), or ARIA attributes where one exists (`.toggle[aria-pressed="true"]`).
- Buttons sit side by side and wrap when they run out of room; stack them only on purpose, with a modifier.

## Charts

- **Colors follow the line, never its rank:** a line's color comes from its place among everything the grouping
  could draw, ticked or not, so unticking one never repaints the rest.
- **The series colors are a fixed order** (`SERIES_COLORS` in `app.js`), checked for color-blind separation, the
  normal-vision floor and 3:1 against the panels' `#0f172a`. Never cycle them or add a ninth: past eight lines the rest
  fold into a grey "Other". Changing a color or the background means checking the set again.
- Lines 2px, dots 8px with a 2px ring in the panel's color, gridlines hairline and solid, reference lines (the limit)
  1.5px dashed in the muted text color with their name and number. Text on a chart wears the text colors, never a
  line's color.
- One y-axis. A reference line far above the data is said in words rather than squashing the lines
  (`LIMIT_IN_VIEW_SHARE` in `chart.js`).

## Releasing

- **Raise the version before publishing any change to `index.html`, `app.css`, `forecast.js`, `chart.js` or
  `app.js`:** `package.json`'s `version`, and the `?v=` on all four links in `index.html` to match (one version for
  all, so there's nothing to work out file by file). `npm test` fails while they disagree. A new feature raises the
  minor number (0.2.0 → 0.3.0), a fix the patch (0.2.0 → 0.2.1).
- Changes to the docs, tests or `favicon.svg` alone don't need it.

## Security

- Nothing from another origin. Vue is a pinned copy in `vendor/` (with its license); fonts are the system's; images
  are local. To update Vue, fetch the new version with `npm pack vue@<version>` (which checks the registry's integrity
  hash), copy `dist/vue.global.prod.js` to `vendor/vue-<version>.global.prod.js`, and change the `<script>` in
  `index.html`.
- No `eval` or `new Function` of our own. (Vue's in-browser template compiler uses `new Function`, which is why a
  strict content security policy would need the template precompiled; GitHub Pages can't send one anyway.)
- Never put readings or anything personal in a URL.
