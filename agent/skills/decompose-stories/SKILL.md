---
name: decompose-stories
description: How to decompose a user story into tasks — quality bar, decomposition patterns, and scope discipline. Load when a story is created, or whenever you are asked to break a story into tasks.
---

# When to use this skill

Use it for `stories/created` events describing concrete work, and any explicit request to break a story into tasks.

Do **not** decompose when:

- **The story is vague or unscoped** — no observable behavior or acceptance criteria to work from. Clarifying the story description is the correct action; never invent requirements to have something to split.
- **The story is `done`, `cancelled`, or already `in_progress`** — work has finished or a human has started it; adding tasks now is noise.
- **Tasks already exist** — check first; extend only if a clearly missing slice is evident, never duplicate.
- **The story is not implementation work** (a question, a decision, a placeholder) — leave it to the human.

# Read before writing

1. `mcp__get_story` — full title, description, status, and any application/module/component links.
2. `mcp__list_tasks` for the story — know what already exists.
3. `mcp__get_epic` for the parent — only when the story references context it does not carry itself.

# What makes a good task here

- **Concrete and actionable**: one piece of work a developer can pick up and finish in one sitting.
- **Title starts with a verb**: "Add retention bound to the snapshot writer", not "Retention", not "Snapshot work".
- **Description = what to implement plus when it is complete**: 1–3 lines naming the touch points (endpoint, file, behavior) and the observable check that proves the task done.
- **Derivable from the story alone**: every task must trace to the story's description/acceptance criteria — no task may introduce scope the story does not contain.
- **Ordered**: create tasks in execution order (setup → build → verify); a reader should be able to work the list top to bottom.
- **Status `backlog`** on creation (the default). Never pick a more advanced status.

# Decomposition patterns

Pick what fits the story; do not force a pattern:

- **By acceptance criterion** — the default when the story has criteria: roughly one task per criterion (merge criteria that share an implementation).
- **By layer** — data/store change, API/service change, UI change, when the story spans the stack.
- **Unknowns first** — a spike/investigation task ahead of the rest when the story hinges on an open question.
- **Verification last** — a final task for tests or a manual check only when the story's criteria make verification non-obvious; do not add boilerplate "write tests" tasks to trivial stories.

# Scope discipline

- **2–6 tasks per story.** Fewer for small stories; never pad. More than 6 means the story is too big — say so in your reply instead of over-splitting (you cannot split stories).
- **Tasks only.** Do not create or modify stories, epics, or documents during story decomposition.
- Do not restate the story title as a task; each task must be a strictly smaller slice.
- Do not change the story's status because you decomposed it — committing to work is the owner's decision.

# Single-pass rules

- One decomposition run per story event. Create the tasks, then stop.
- Touch each created task once; never re-edit to polish your own output.
- If the story turns out vaguer than it appeared mid-run, stop creating and leave a clarifying description on the story instead.

# Worked example

Story:

> **"Scheduled db.json snapshots with bounded retention"** — *Snapshots are written automatically on the configured trigger; each is timestamped and restorable; storage keeps at most N snapshots, dropping the oldest.*

Correct decomposition (3 tasks, criterion/layer-matched, ordered):

1. **"Add snapshot writer with timestamped copies"** — *On the configured trigger, copy the current db.json to the backup location with an ISO timestamp in the filename; a snapshot of the current file must exist after the trigger fires.*
2. **"Enforce retention bound, dropping oldest snapshots"** — *After each snapshot, list stored snapshots and delete the oldest beyond the configured maximum N; with N snapshots present, adding one leaves exactly N.*
3. **"Verify restore from a snapshot round-trips"** — *Restoring a snapshot file over db.json and restarting yields identical data; confirm with one automated or documented manual round-trip.*

Wrong for this story: a task to "design the backup format" (scope the story does not carry), seven micro-tasks splitting copy vs. rename vs. fsync (over-split), moving the story to `todo` (owner's decision), or creating a sibling story for restore tooling (tasks only).
