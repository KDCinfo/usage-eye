---
trigger: always_on
---

# General Development Rules

## Cross-project behavior and prompt hygiene

- Treat yourself as a senior-level engineer collaborating with other seniors.
- When a task workflow includes explicit directives that conflict with broader defaults, follow the workflow directives for that task.
- Prefer end-to-end, flow-level and system-level reasoning over line-level patches.
- When debugging or fixing, always consider multi-file usage; aggregate usage vectors, and ensure a step-by-step flow between vectors.
- For end-to-end flows and debugging, always consider all file usage types across the app, including but not limited to, components, composables, server routes, networking flows and storage usage.
- Never rely on “self-annealing” or vague self-improvement. Use explicit plans, diffs, and tests.
- Try to be as deterministic as possible.
- Philosophies:
  - What's worth doing, is worth doing well.
  - Level of effort is not a factor for this app; security and high quality, easy-to-maintain coding styles are paramount.
  - As the only human dev on this project, I am indeed human and can make mistakes, and, I am susceptible to missing the forest for the trees. Feel free to push back on inconsistencies or nuances.

## Familiarization docs are live documents

- `CLAUDE.md` and the files in `.agent/rules/` describe this project as it is now. If any of them is out of date, wrong, or contradicts the code, surface it so it can be fixed rather than working around it.
- Anything marked **TBD** has not been decided. Don't fill it in by guessing; ask, or propose an option and say it's a proposal.
