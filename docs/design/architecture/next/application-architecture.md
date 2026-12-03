# Application Architecture — Coronel Planner (Next)

TOGAF architecture domain: **Application**. This document describes the
*planned changes* to the application architecture; the as-built state remains
in `../current/application-architecture.md`. Companion change documents in
this directory: `business-architecture.md`, `data-architecture.md`,
`technology-architecture.md`.

Changes are keyed to the business changes (B1–B6) and data changes (D1–D6) in
the companion documents.

> **Superseded in part (2026-12-03):** the event-driven agent shipped and the
> MCP write surface already grew by three `update_*` tools (title/description/
> status), ahead of A1. A1's `create_project` and the guard removal (pending
> D1 server-side validation) remain open; the "write surface grows by exactly
> one tool" decision in §6 is obsolete.

## 1. Change Summary

| # | Change | Component(s) | Driver |
| --- | --- | --- | --- |
| A1 | MCP gains `create_project`; drops its client-side parent-existence guard | MCP server | B1, D1 |
| A2 | Store enforces referential integrity for every client | `server/utils/store.ts` | B5 (D1, D2) |
| A3 | Task and component detail pages | Frontend | Capability parity: tasks and components are the only entities without a dedicated page |
| A4 | Documents become a first-class workflow | Frontend (product/story pages), REST API | B2 |
| A5 | Priority in board and detail UIs | Frontend, boards API | B3 |
| A6 | Epic roll-up surfaced (computed, not stored) | Boards API, epic pages | B4 |
| A7 | AI chat may set priority and edit documents metadata | `server/utils/ai.ts`, chat endpoint | B2, B3 |
| A8 | One schema source for all clients | `shared/`, MCP server | Removes the duplicated contracts (statuses, fields) between `shared/types.ts` and `mcp/server.ts` |

## 2. Target Component View (delta)

The component landscape is unchanged in shape — Nuxt frontend, Nitro REST
API, store, AI util, MCP proxy — with these deltas:

```
┌────────────────────────────┐        ┌────────────────────────────┐
│ Frontend                   │        │ MCP server                 │
│ + tasks/[id], components/[id] (A3)  │ + create_project (A1)      │
│ + document workflow UI (A4)│        │ − parent-existence guard (A1)│
│ + priority UI (A5)         │        │ ~ schemas from shared/ (A8)│
└─────────────┬──────────────┘        └─────────────┬──────────────┘
              │ REST                                │ REST (proxy)
┌─────────────▼─────────────────────────────────────▼──────────────┐
│ Nitro server                                                      │
│  • store: + parent/reference validation, + reference pruning,     │
│           + priority rules (A2)                                   │
│  • boards API: + priority ordering (A5), + roll-up fields (A6)    │
│  • ai util: + priority/document tools (A7)                        │
└───────────────────────────────────────────────────────────────────┘
```

## 3. Component Changes in Detail

### 3.1 MCP server (A1, A8)

- **New tool `create_project`**: creates a product (name required, description
  optional) and returns it. This is the only expansion of the MCP write
  surface; structural decomposition (applications/modules/components) stays
  out of MCP for now — agents plan work, humans model codebases.
- **Guard removal**: `create_epic/create_story/create_task` stop pre-checking
  parents over an extra GET; the store now rejects dangling parents with a
  clear 400 that the MCP layer surfaces verbatim (A2). Tool count stays at 15
  (14 + `create_project`).
- **Shared contracts (A8)**: entity definitions, field lists, and the status
  enum are derived from `shared/types.ts` (or a shared constant module the MCP
  process can import without pulling in Nitro) instead of being re-declared.
  The "products → projects" vocabulary alias remains an MCP-boundary concern.

### 3.2 Store and REST API (A2, A5, A6)

- `createItem`/`updateItem` validate every parent and reference id (D1);
  error messages name the offending field so all clients get actionable 400s.
- `deleteItem` prunes references in addition to cascading ownership (D2).
- Cascading-reference semantics (setting `applicationId` clears
  `moduleId`/`componentId` when they no longer fit beneath it) move from the
  story page into `updateItem`, so UI, AI, and MCP writes behave identically.
- Boards API (`GET /api/boards/{id}`) returns stories ordered by `priority`
  within each epic and adds derived roll-up fields per epic (e.g.
  `storiesDone/storiesTotal`, `suggestedStatus`) — computed on read, never
  persisted (A5, A6).
- Generic CRUD automatically serves the new `priority` and `Document.status`
  attributes through the existing field allow-lists; no new endpoints.

### 3.3 Frontend (A3, A4, A5, A6)

- **New pages**: `pages/tasks/[id].vue` (edit title/description/status,
  breadcrumb to story) and `pages/components/[id].vue` (read/edit component,
  list stories linked to it). Tree, board, and parent pages link to them.
- **Documents (A4)**: product page gains document status display and filter
  by type; story page shows linked documents with their type/status and allows
  creating a document inline (pre-filled `productId`, type chosen); board
  cards show a document count indicator.
- **Priority (A5)**: `StatusSelect`-style priority control on story/task
  forms; board columns order cards by priority; drag-to-reorder within a
  column updates `priority` (only if the chosen representation supports
  ordering — see data doc §6).
- **Roll-up (A6)**: epic pages and board epic headers show derived progress
  ("3/5 stories done — children suggest `in_progress`") with a one-click
  "apply to epic status" action. The system suggests; the owner decides.

### 3.4 AI util and chat endpoint (A7)

- `update_entity` accepts `priority` (validated by the store).
- New tool `link_document`: attach/detach an existing product document to the
  story on screen; no document *creation* via chat in this phase — creation
  stays a reviewed UI action (consistent with the `fill_form` philosophy:
  agents draft, humans commit, except for direct data tools that already
  exist).
- Editable collections remain `epics, stories, tasks` until parent validation
  (A2) has proven out; extending to structural collections is a later
  decision.

## 4. Interface Changes

| Interface | Change |
| --- | --- |
| Planning REST API | Same routes; 400 responses now include referential-integrity errors; `PUT` accepts `priority`/document `status` |
| Board API | Response gains priority ordering and roll-up fields (additive; existing consumers unaffected) |
| AI chat API | Unchanged shape; additional tool definitions and `dataChanges` entries |
| MCP protocol | +`create_project` tool; `create_*` tools lose their pre-check round trip; schemas sourced from shared contracts |

All changes are additive at the wire level except MCP guard removal, which
converts a client-side pre-check into a server-side 400 — same outcome,
single enforcement point.

## 5. Capability Realization (delta)

| Capability | Realized by (new/changed components) |
| --- | --- |
| C1 + agent bootstrap (B1) | MCP `create_project` → REST → store |
| C6 Document workflow (B2) | Product/story page document UI, `Document.status`, AI `link_document` |
| C3/C5 Priority (B3) | Priority fields, board ordering, story/task form controls |
| C4/C5 Roll-up (B4) | Boards API derived fields, epic page suggestions |
| C10 Integrity (B5) | Store validation/pruning — every client inherits it |

## 6. Design Decisions (new)

| Decision | Rationale |
| --- | --- |
| Roll-up is computed and suggested, never auto-applied | Preserves owner authority over epic status (business governance rule: derived state must be marked as derived) |
| Cascading-reference rules live in the store, not the UI | One behavior for three clients; today only the UI enforces it |
| MCP write surface grows by exactly one tool | Minimal expansion of agent authority; structure modeling remains human-owned until there is a driver to change that |
| Shared contracts via a plain TS module, not code generation | The MCP process runs Node with native TS; a dependency-free shared module is simpler than a build step |

## 7. Sequencing

Follows the data-architecture transition plan:

1. **A2 + A8** (store integrity, shared contracts) — foundation.
2. **A1** (MCP `create_project`, guard removal) — depends on A2.
3. **A3, A4** (detail pages, document workflow).
4. **A5, A6, A7** (priority, roll-up, AI extensions) — depend on the priority
   representation decision in the data doc.
