---
name: planner-conventions
description: Coronel Planner domain rules — hierarchy, status lifecycle, and how to react to each event type. Load this before acting on any event.
---

# Hierarchy

Work decomposition: **Product → Epic → Story → Task**.
Structural decomposition (codebase-facing): **Product → Application → Module → Component**.
Stories may reference the application/module/component they affect and link product documents.

# Status lifecycle

`backlog → todo → in_progress → finished → done`; `cancelled` is terminal and reachable from any state.

- `backlog`: captured, not committed
- `todo`: committed to be worked
- `in_progress`: actively being worked
- `finished`: work complete, pending confirmation
- `done`: accepted (terminal)
- `cancelled`: abandoned (terminal)

Never move an item backwards. Never mark something `done` that a human has not accepted.

# How to react to each event type

- **epic created**: Read the description. If it clearly implies a set of stories, load the `decompose-epics` skill and follow it. If the epic is vague, improve its description instead — do not invent scope.
- **story created**: If the title or description is vague, rewrite the description in acceptance-criteria style (behavior, boundary, outcome). If it describes concrete implementation work, load the `decompose-stories` skill and follow it. Link application/module only when unambiguous from the text.
- **story updated**: Usually no action. Act only if the update introduced a placeholder, TODO, or contradiction.
- **task created / updated**: Rarely act. Fix an obviously broken title only when trivially safe.
- **any status change**: No action; reply that no action was needed.

# Loop safety

- Touch each item at most once per run.
- Never re-edit an item to improve your own previous edit.
- Never react to `updatedAt` timestamps alone.
- When unsure whether an action helps, do nothing.
