# Usage Eye: Neon CU-hours Forecaster

**Log a metered service's month-to-date usage each day, and forecast where each project's month will land.** The first
(and so far only) service is Neon's compute, in CU-hours.

- **How it began (2026-12-11):** Keith tracked three Neon projects' compute in a LibreOffice sheet (month-to-date
  totals per project and environment, a daily delta, and `AVERAGE(deltas) × days left + used` as the projection),
  wondered whether recent days should count more, and had Google's AI Mode draft a single-file Vue page. That draft
  never ran (template-literal placeholders without their backticks). Claude rebuilt it the same day: the math in its
  own tested module, plain CSS in place of Tailwind's Play CDN, and a forecast per project, since Neon's limit is per
  project. Keith's notes, the sheet's screenshot and the original draft are in `_dev-notes/` (gitignored).
- **Before the first commit (2026-12-12):** Keith settled the first round's TBDs. The repo is `KDCinfo/usage-eye`
  (public, MIT) and the site `https://kdcinfo.com/app/usage-eye/`, with GitHub Pages too; Vue is self-hosted in
  `vendor/`; the page gained a chart (one line per project, per environment or in all, following what's ticked), the
  log first and collapsible panels; and every Neon-specific word moved into one service profile, ready for other
  services.
- **Read `README.md`** for how it's used and how the forecast works, and `.agent/rules/01-app-architecture.md` for the
  files and the decisions behind them.

## Keith's conventions

- **Git:** Keith usually handles it, in GitHub Desktop; Claude commits or pushes only when he asks.
- **Keep it small.** A static page that runs from any folder, with no build step. A build, a framework (Nuxt was
  floated as a "maybe, someday") or a backend is Keith's call, not a refactor to slip in.
- **`_dev-notes/` is Keith's.** Read it for context; never edit it, and never publish it.

The project rules:

See @.agent/rules/00-global-rules.md
See @.agent/rules/01-app-architecture.md
See @.agent/rules/02-coding-standards.md
See @.agent/rules/comments.md
