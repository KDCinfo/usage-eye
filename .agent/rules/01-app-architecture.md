# App Architecture: Usage Eye

A static, client-only page: no build, no server, no account. Anything marked **TBD** is undecided; don't guess, ask
or propose.

## Where it lives (decided 2026-12-12)

- **The repo:** `KDCinfo/usage-eye` on GitHub, public, MIT-licensed. `main` is the only branch.
- **The site:** `https://kdcinfo.com/app/usage-eye/` (the page's canonical address), and GitHub Pages from the repo's
  root (`.nojekyll` there, so Pages serves the files as they are). Every path in the page is relative, so both work
  unchanged.

## Files

| File | What it is |
|---|---|
| `index.html` | The page, with Vue's template written in the DOM (Vue's full build compiles it in the browser). |
| `app.js` | The Vue app: the service profile, state, browser storage, the panels, the chart's interaction, the form, import and export, sample data. |
| `forecast.js` | The forecast's math (`UsageForecast`): the day-by-day series, the weights, the projection, checking stored readings. No DOM. |
| `chart.js` | The chart's geometry (`UsageChart`): ticks, scales, paths, a day's value. No DOM. |
| `app.css` | The styles: tokens first, then base elements, then the page's parts (BEM). |
| `vendor/vue-3.5.47.global.prod.js` | Vue, pinned, with `vendor/vue-LICENSE.txt` (MIT). |
| `favicon.svg` | The icon (chosen 2026-12-12): an eye whose upper lid is a line chart (five readings, a dashed projection, an open end point), on a dark tile so it holds up on light tab bars. Redrawn from one of Google AI Mode's sketches. |
| `og-image.svg`, `og-image.png` | The link-preview image (1200 × 630): the SVG is its source, the PNG what's served. |
| `tests/` | Node's own test runner on `forecast.js` (the LibreOffice sheet's figures as the reference) and `chart.js`, and a check that `index.html` links its own files with `package.json`'s version. |
| `.claude/launch.json` | Serves the folder on port 8073 (Python's `http.server`) for the browser preview. |
| `LICENSE`, `README.md`, `package.json` | MIT; how it's used and how it works; `npm start` and `npm test`, no dependencies, and the release's version. |

- **Classic scripts, not ES modules,** so `index.html` also works opened straight from disk (browsers refuse modules
  over `file://`). `forecast.js` and `chart.js` define globals and export them through `module.exports` for Node. The
  scripts load with `defer`, in order: Vue, `forecast.js`, `chart.js`, `app.js`.
- **The page's own files are linked with a version** (decided 2026-12-12): `app.css?v=0.2.0` and the same on
  `forecast.js`, `chart.js` and `app.js`, the version being `package.json`'s. Without it a returning visitor's
  browser could pair a new `index.html` with a cached old `app.js`, whose template and script no longer match, and the
  page would break until the cache expired. No build, so the version is raised by hand; when, is under "Releasing" in
  `02-coding-standards.md`, and `tests/assets.test.js` fails if a link and `package.json` disagree. Vue's file name
  carries its own version.
- **Vue is self-hosted** (decided 2026-12-12): 3.5.47, fetched with `npm pack` (checked against the registry's
  integrity hash). The page makes no outside request at all. How to update it is under "Security" in
  `02-coding-standards.md`.
- **The preview image** (made 2026-12-12) is rendered from its SVG with headless Chrome (the command is in the
  README), so its text is the system font fixed in pixels. `og:image` names it by its full kdcinfo.com address, which
  link previews need; the GitHub Pages copy points there too.
- **No Tailwind.** The first draft used Tailwind's Play CDN, which is for development only (it compiles in the browser
  on every visit and warns in the console). The look was kept, in plain CSS with tokens.

## The page

In this order by default, since logging is what the page is opened for most days (Keith, 2026-12-12):

1. **Log a month-to-date reading.**
2. **Projects and environments** (what's ticked counts everywhere below), beside **Forecasting model** (the weighting,
   the window, the limit per project, the month).
3. **The month at a glance:** four cards (used, the weighted daily rate, the projection, the month's progress). Not
   collapsible.
4. **By project:** each project's used, remaining, rate, projection and place against its limit.
5. **The month on a chart.**
6. **Day by day:** the forecast's inputs, with each day's readings (deletable).

- **Every panel but the cards is collapsible** (`<details>`), and the browser remembers which are closed
  (`settings.collapsed`).
- **The blocks can be rearranged** (2026-12-12). The six items above are the blocks (`BLOCKS` in `app.js`); the two
  settings panels move as one, and so do the four cards. "Arrange panels" in the header turns on a mode in which each
  block folds to a bar: drag it (pointer events, so mouse, pen and touch; Escape cancels), or use its Up and Down
  buttons. The order is kept in `settings.blockOrder`; the mode isn't. The page renders the blocks with a `v-for` over
  that order, so the DOM's order (and the tab and reading order) matches what's seen, rather than CSS `order`.
  Dragging doesn't scroll the page by itself, so on a phone a long move is easier with the buttons.

## The data

- **A reading** is `{ id, date, project, env, amount }`: one scope's (project and environment's) month-to-date total
  on a date (YYYY-MM-DD, the device's own day), in the service's unit. One reading per date and scope; saving again
  replaces it. The first version called the amount `cuHours`; `cleanReading` still reads that name, and writes `amount`.
- **Stored** in localStorage under `usage-eye.<service id>.v1` (`usage-eye.neon.v1`): `{ readings, excluded, settings }`.
  `excluded` lists the unticked scopes (so a newly logged scope starts ticked); `settings` holds the model, the window,
  the limit per project, the month looked at (`''` for the latest), the chart's grouping, the closed panels and the
  blocks' order (`cleanBlockOrder` keeps known ids once each and adds any missing at the end). Read
  item by item as untrusted (`cleanReadings`, `cleanSettings`, `cleanExcluded`), and other tabs' changes come in
  through the `storage` event.
- **A scope's key** is `JSON.stringify([project, env])`, unambiguous whatever the names hold.
- **Export** writes `{ app, version, service, exportedAt, readings, settings }`; **import** takes that or a bare list of
  readings, refuses a file whose `service` is another one, and merges: a reading for the same date and scope is
  replaced, the rest kept.

## The service profile (prepared 2026-12-12)

The data model (month-to-date totals per project and environment) fits any metered service. Everything the page says
or suggests about Neon is in one constant, `SERVICE` in `app.js`: its id (which names the storage key and the export),
its name, the page's title, its unit (short and long), the default limit per project (100, from Keith's sheet), its
environment names, and the hint under the form. The template and the messages read it; nothing else names Neon or
CU-hours, except the static `<title>`, description and preview tags in `index.html`, which link previews need in the
HTML.

## The forecast (decided 2026-12-11)

`UsageForecast.forecast({ readings, scopes, month, model, window })` gives a row per calendar day from the month's
first reading to its last, and the month's totals. The README's "How the forecast works" says it for people; the
choices behind it:

- **A scope's first reading after the 1st is a starting point,** as the sheet's first row is: it holds several days'
  usage that can't be told apart. A first reading on the 1st is that day's usage.
- **A gap is shared out:** a scope's change between two readings is spread evenly over the days between them, so a
  missed day doesn't read as zero and then double.
- **A day counts only once every selected scope has been read on or after it** ("waiting" until then), so logging one
  project before another doesn't drag the rate down.
- **Each scope is projected from its own last reading** (its share of the weighted rate times the days after it), so
  a scope read less recently isn't under-projected.
- **A reading lower than the one before** is reported on its row and counted as no usage (month-to-date totals never
  go down, so it's a typo).
- **The weights:** LWMA (1 … n); the "average of averages" from Keith's notes (sample i weighs 1/n + … + 1/(n−i));
  exponential with a fixed 7-day span (each day 0.75 of the day after, not seeded with the oldest day, which in a
  short month would weigh the oldest day most); simple. The window is the whole month or the last 7 counted days.
  Until a ticked environment has more than 7 counted days the two give the same forecast, and a note under "Days to
  include" says so (`windowsAlike`: a group of environments counts no more days than each of its members).
- **Per project:** a service's allowance is per project, so each project gets its own forecast against a limit per
  project (0 hides it). "Near" the limit is 90% or more.
- **Checked against the sheet:** SC34's simple average gives 44.54 and TLD's 40.32, as the sheet's G25 and L25. The
  LWMA and "average of averages" figures in Keith's notes (48.61 and 49.47, from Google's answer) were wrong; the
  tests hold the right ones (47.66 and 48.83).

## The chart (decided 2026-12-12)

- **One line per project, per environment, or all together** (`settings.chartBy`), of what's ticked: Keith's sheet
  needed a second chart without SC34 Prod to see TSO; here, unticking does that.
- Each line is the month-to-date total at each reading date (solid), then a dashed projection from its last reading
  to the month's last day, at that group's own forecast. The x-axis is the month's days.
- **The y-axis holds steady across the forecasting model** (2026-12-12): it fits each line's highest projection
  under any weighting and window (`scaleTotal`), not just the chosen one's, so changing them moves only the dashed
  ends. Fitted to the chosen one alone, the axis jumped (50 to 60) as a projection crossed a round number, and a
  rising forecast could look like a falling line. Whether the limit line is in view uses the same maximum.
- **The limit line** shows only with one line per project (the limit is per project), and only once a line reaches
  half of it; further below, a sentence under the chart says the limit is above it.
- **Colors** come from a fixed, checked order and follow the entity (see "Charts" in `02-coding-standards.md`); past
  eight lines the rest fold into "Other".
- **Reading it:** a crosshair and tooltip follow the pointer; focused, the arrow keys (and Home, End) step through the
  days and a live region reads each one. Its size follows its box (`ResizeObserver`), 220 to 320 pixels tall.

## Principles

- **Nothing leaves the browser.** No analytics, tracking or outside calls; anything added needs Keith's sign-off,
  recorded here.
- **Data that can't be kept is said plainly:** blocked or full storage shows a note offering export, never a silent
  loss.
- **Never commit secrets,** and keep `_dev-notes/` out of the repo (it's in `.gitignore`).

## TBD

- **Choosing the service on the page:** a second profile (another service's name, unit, limit and hints) and a way to
  pick it, each with its own storage key. The profile is in place; the choice and the second profile aren't built.
  Left open on purpose (Keith, 2026-12-12): there's no second service with data to build it from yet, so it waits for
  one, perhaps from a contributor's pull request.
