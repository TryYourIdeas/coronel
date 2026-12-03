---
name: decompose-epics
description: How to decompose an epic into user stories — quality bar, decomposition patterns, and scope discipline. Load when an epic is created, or whenever you are asked to break an epic into stories.
---

# When to use this skill

Use it for `epics/created` events and any explicit request to break an epic into stories.

Do **not** decompose when:

- **The epic is vague** — no concrete scope in title or description. Improving the epic's description (what is missing, what the author should specify) is the correct action. Never invent scope to have something to split.
- **The epic is `done` or `cancelled`** — leave it alone.
- **Coverage already exists** — check first; do not create stories that duplicate existing ones.

# Read before writing

1. `mcp__get_epic` — read the full description.
2. `mcp__list_stories` for the epic — know what already exists; extend rather than duplicate.
3. Only if the epic references structure: `mcp__list_projects` / the epic's product context.

# What makes a good story here

- **Independently valuable and testable**: a reviewer can accept or reject the story alone, without its siblings.
- **Title = concrete visible behavior**, not a work category.
  - Good: "Board cards reorder by priority within each status column"
  - Bad: "Frontend work", "Priority support"
- **Description = acceptance criteria**, 2–5 bullets covering behavior, boundary, and outcome. Start bullets with observable results ("Cards dropped in a column…", "The API rejects…").
- **Sized for later task decomposition**: if a story would need more than a handful of tasks, it is probably two stories.
- **Status `backlog`** on creation (the default). Never choose a more advanced status for work nobody has committed to.

# Decomposition patterns

Pick the one that fits the epic's content; do not force a pattern:

- **Workflow steps** — the epic describes a flow: one story per meaningful step (capture → validate → present).
- **Business-rule variations** — the epic hinges on rules: one story per rule or rule family (" retention bounds snapshots", "restore rejects newer-format files").
- **Entity/CRUD slices** — the epic introduces data: stories per operation set that delivers standalone value (not one story per verb when a thinner slice is worthless alone).
- **Happy path vs. edge paths** — core behavior first; distinct error/edge handling as its own story only when it is substantial.
- **Spike first** — the epic depends on an unknown: one time-boxed investigation story whose outcome de-risks the rest.

# Scope discipline

- **3–7 stories per epic.** Fewer is fine for small epics; never pad to reach a number. If you need more than 7, the split is too fine — merge related slices.
- **Stories only.** Do not create tasks during epic decomposition; task breakdown happens later, driven by story-level events.
- Link a story to an application/module/component only when the epic text makes it unambiguous.
- Preserve the epic's own wording where possible; do not smuggle in features the epic does not mention.

# Single-pass rules

- One decomposition run per epic event. Create the stories, then stop.
- Touch each created story once; never re-edit it to polish your own output.
- If you discover mid-run that the epic is vaguer than it appeared, stop creating and leave a clarifying description on the epic instead.

# Worked example

Epic description:

> "Automated protection for the plan data: snapshot db.json on a bounded schedule, guard against two app instances writing at once, and version the file schema so future changes can migrate old data."

Correct decomposition (3 stories, workflow/pattern-matched, no padding):

1. **"Scheduled db.json snapshots with bounded retention"** — *Snapshots are written automatically on the configured trigger; each is timestamped and restorable; storage keeps at most N snapshots, dropping the oldest.*
2. **"Single-instance lock prevents concurrent writers"** — *Startup acquires a lock file next to the data file; a second instance exits with a clear message; a stale lock from a crashed process is detected and reported.*
3. **"Schema version field with forward migrations"** — *The file carries a version; on load, older versions migrate step-by-step to current; a pre-migration snapshot is taken and a failed migration aborts loudly without data loss.*

Wrong for this epic: a fourth "monitoring" story (not mentioned), tasks under any story, statuses above `backlog`, or splitting story 1 into "write snapshot" + "delete old snapshot" (neither slice is independently valuable).
