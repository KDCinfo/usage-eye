# Usage Eye: Neon CU-hours Forecaster

Log your Neon projects' month-to-date compute (CU-hours) once a day or so, and see where each project's month
will land, using a weighted average that trusts recent days more than early ones.

**Use it at <https://kdcinfo.com/app/usage-eye/>.**

It's one static page: no build, no server, no account, and no requests to anywhere else. Your readings stay in your
browser's local storage. Export a JSON file to back them up or move them to another device.

## Using it

1. In Neon's console, note each project's compute for the month so far (per environment, or branch, if you track
   them apart).
2. Log each one: the date, the project, the environment and the month-to-date CU-hours. Saving the same date,
   project and environment again replaces that reading.
3. Read the forecast: the month's totals for whatever is ticked, each project against its monthly limit, and the
   month on a chart, one line per project, per environment, or all together.

Untick an environment or a whole project to leave it out; every number and the chart are worked out again without
it. Each panel folds away, and the page remembers which. **Arrange panels** (in the header) lets you drag the panels
into another order, or move them with Up and Down buttons; the page remembers that too.

## How the forecast works

- **A day's usage** is the change in a month-to-date total since the reading before it. A reading on the 1st is that
  day's usage; a scope's first reading later in the month is only its starting point.
- **A missed day is shared out.** If an environment wasn't read for a day or two, its next reading's change is spread
  evenly over the days it covers, rather than counting as zero and then double.
- **A day counts once every ticked environment has been read on or after it.** Until then it shows as "waiting".
- **The daily rate** is a weighted average of the counted days, over the whole month or the last 7 days:
  - **Linearly weighted (LWMA):** weights 1, 2, 3 … n.
  - **Average of averages:** the average of the whole window, the window without its oldest day, and so on down to
    the newest day alone. Expanded, the newest of five days carries about 46%.
  - **Exponential:** each day weighs 0.75 times the day after it (a 7-day span).
  - **Simple average:** equal weights, like a spreadsheet's `AVERAGE`.
- **The projection** is each environment's latest total plus its weighted daily rate times the days left in the
  month after that reading.

## Running it locally

Open `index.html` in a browser, or serve the folder:

```bash
npm start
```

That serves it at <http://127.0.0.1:8073> (Python 3's built-in server).

## Tests

The forecast's math (`forecast.js`) and the chart's geometry (`chart.js`) have no DOM, and are checked with Node's own
test runner (Node 18 or newer, no dependencies):

```bash
npm test
```

## Deploying

Copy `index.html`, `app.js`, `app.css`, `forecast.js`, `chart.js`, `favicon.svg`, `og-image.png` and the `vendor/`
folder to any static host. Every path is relative, so it works at a domain's root, in a subfolder, or on GitHub Pages (Settings →
Pages → deploy from the branch's root; `.nojekyll` makes Pages serve the files as they are).

Before publishing a change to the page's files, raise the version in `package.json` and the matching `?v=` on the
four links in `index.html` (`app.css`, `forecast.js`, `chart.js`, `app.js`), so returning visitors' browsers fetch
the new files rather than mixing them with cached ones. `npm test` checks that the five agree.

Vue 3.5.47 is included in `vendor/`, under its own MIT license.

### Preview image

`og-image.png` (1200 × 630) is the picture link previews show. Its source is `og-image.svg`; after changing it,
render the PNG again with Chrome (macOS path shown):

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --hide-scrollbars --force-device-scale-factor=1 --window-size=1200,630 --screenshot="$PWD/og-image.png" "file://$PWD/og-image.svg"
```

The page's `og:image` tag names the image by its full address on kdcinfo.com, as link previews need, so the GitHub
Pages copy shows that one too.

## License

MIT: use it, change it, ship it. See [LICENSE](LICENSE).
