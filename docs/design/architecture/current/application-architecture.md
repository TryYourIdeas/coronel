# Application Architecture — Coronel Planner (Current)

TOGAF architecture domain: **Application**. Companion documents in this
directory: `business-architecture.md`, `data-architecture.md`,
`technology-architecture.md`.

## 1. Purpose and Scope

This document describes the current application architecture of Coronel
Planner: the application components, their responsibilities, the interfaces
between them, and how they realize the business capabilities. Technology
choices (runtimes, versions, environment) are covered in
`technology-architecture.md`; the data they manipulate in
`data-architecture.md`.

## 2. Application Landscape Overview

One deployable application (the Nuxt/Nitro app) plus one out-of-process adapter
(the MCP server):

```
┌──────────────────────────────┐      ┌──────────────────────┐
│ Human (product owner)        │      │ External AI assistant │
└──────────┬───────────────────┘      └──────────┬───────────┘
           │ browser                             │ MCP over stdio
┌──────────▼──────────────────────────┐ ┌────────▼───────────┐
│ Nuxt app (coronel-planner)          │ │ MCP server         │
│ ┌─────────────────────────────────┐ │ │ (mcp/server.ts)    │
│ │ Frontend (Vue 3 SPA pages,      │ │ │ REST proxy, parent │
│ │ components, composables)        │ │ │ checks, "projects" │
│ └──────────────┬──────────────────┘ │ │ alias for products │
│                │ $fetch (HTTP)      │ └────────┬───────────┘
│ ┌──────────────▼──────────────────┐ │          │ HTTP
│ │ Nitro server (server/)          │◄┼──────────┘
│ │  • REST API (generic CRUD,      │ │
│ │    boards, ai/chat)             │ │
│ │  • store (single writer)        │ │      ┌────────────────┐
│ │  • ai util (Anthropic tool use) │──────► │ Anthropic API  │
│ └──────────────┬──────────────────┘ │      └────────────────┘
└─────────────────┼────────────────────┘
                  │ fs read/write
          ┌───────▼────────┐
          │ data/db.json   │
          └────────────────┘
```

Event plane (autonomous agent):

```
Nitro store ──MQTT publish──► Mosquitto ──subscribe──► planner-agent (container)
 (create/update of              :1883                    │ Anthropic Messages tool-loop
  epic/story/task)                                       │ skills + subagent tasks
                                                         └─ stdio child: mcp/server.ts ──HTTP──► Nitro API
```

The agent's writes re-enter the event stream tagged `source: "agent"` and are
skipped by the agent itself (loop protection).

## 3. Application Components

### 3.1 Frontend (Nuxt `app/`)

Server-rendered/hydrated Vue 3 UI for the product owner.

| Component group | Members | Responsibility |
| --- | --- | --- |
| Pages — overview | `pages/index.vue`, `pages/tree.vue` | Product listing/entry; full hierarchy tree navigation (`TreeItem.vue` renders recursively) |
| Pages — structure | `pages/products/[id].vue`, `pages/applications/[id].vue`, `pages/modules/[id].vue` | Inspect and edit one structural entity and its children |
| Pages — work | `pages/epics/[id].vue`, `pages/stories/[id].vue`, `pages/boards/[id].vue` | Inspect/edit epics and stories; product board view (epics + stories with task done/total counts) |
| Shared components | `StatusBadge.vue`, `StatusSelect.vue` | Consistent status display and lifecycle transitions |
| AI panel | `AiChatPanel.vue` + `composables/useAiContext.ts` | Per-page chat with the embedded assistant; the composable captures live page context (entity on screen, its children, and visible form states) and sends it with each message |
| Constants | `utils/constants.ts` | Shared enums/labels (statuses, document types) |

The frontend has no direct data access: every read/write is an HTTP call to
the Nitro REST API.

### 3.2 REST API (Nitro `server/api/`)

| Endpoint group | Files | Responsibility |
| --- | --- | --- |
| Generic collection CRUD | `[collection]/index.get.ts`, `index.post.ts`, `[id].get.ts`, `[id].put.ts`, `[id].delete.ts` | One handler set serving all eight collections; collection name validated against the store's catalog; GET list supports equality filters via query params |
| Boards | `boards/[id].get.ts` | Derived read model: product + epics + stories enriched with `epicTitle`, `taskTotal`, `taskDone` |
| AI chat | `ai/chat.post.ts` | Conversational endpoint driving an Anthropic tool-use loop (max 8 steps) over the page context; executes `update_entity`, `create_story`, `create_task`, `fill_form` and returns the reply plus applied `dataChanges`/`formUpdates` |

### 3.3 Store (`server/utils/store.ts`)

The data access layer and single writer (see `data-architecture.md`). Exposes
`listItems`, `getItem`, `createItem`, `updateItem`, `deleteItem` with
field allow-lists, required-field validation, status validation, UUID/timestamp
assignment, and cascade deletion. All API handlers and the AI util go through
it.

### 3.4 AI util (`server/utils/ai.ts`)

Encapsulates the embedded-assistant behavior: Anthropic client construction
(cached, env-configured), tool definitions built from the page context (forms
on screen become a `fill_form` enum), system prompt assembly, and tool
execution against the store. `fill_form` results are returned to the frontend
as instructions — the AI can propose form content, but only the user submits.

### 3.5 MCP server (`mcp/server.ts`)

Separate long-running Node process, started by MCP clients over stdio.

- Pure **REST proxy**: calls `PLANNER_BASE_URL/api/...`; never imports the
  store or touches `db.json`, preserving the single-writer rule.
- Exposes 17 tools: `list_projects`, `get_project`, and
  `list/get/create/update/set-status` for epics, stories, tasks.
- Every outgoing request carries `x-planner-source: agent`, which the planner
  tags onto published MQTT events (loop protection for the event agent).
- Vocabulary adapter: renames the `products` collection to `projects` for MCP
  consumers and hides status on projects.
- Guard: `create_*` tools verify the parent exists before creating (the REST
  API does not).
- Requires the Nuxt app to be running; fails with an actionable error
  otherwise.

### 3.6 Event publishing (`server/utils/events.ts`)

The store publishes an MQTT event after every successful create/update of an
**epic, story or task** (deletes and other collections are silent):
topic `planner/events/{collection}/{action}`, payload
`{collection, action, id, at, source, entity, changes?}` where `changes` is an
old→new field diff. `source` comes from an `AsyncLocalStorage` scope set by
the API handlers (`user`, or `agent` when the `x-planner-source: agent`
header is present; the AI chat endpoint scopes its writes to `ai-chat`).
Publishing is fire-and-forget and swallows all errors — a down broker never
fails a planner write. The client connects eagerly at server startup so the
first write after boot is not dropped.

### 3.7 Event-driven planning agent (`agent/`)

Separate long-running Node process (own container), plain TypeScript:

| Module | Responsibility |
| --- | --- |
| `index.ts` | MQTT subscriber (`planner/events/#`, QoS 1); skips `source: "agent"` events; serializes handling (one LLM run at a time); assembles system prompt (role + skill index + rules) |
| `loop.ts` | Anthropic Messages tool-loop (max `MAX_TOOL_STEPS`, default 12), logging every tool call/result |
| `mcp.ts` | MCP **client**: spawns `mcp/server.ts` as a stdio child (`PLANNER_BASE_URL` → planner container); tools exposed to the LLM as `mcp__<name>` |
| `skills.ts` | Scans `agent/skills/<name>/SKILL.md`, parses frontmatter; index goes into the system prompt, bodies load on demand via the `load_skill` tool |
| `tasks.ts` | Subagents: `spawn_task` runs `loop.ts` asynchronously with a fresh isolated context (MCP + skill tools, no recursion); `get_task_result` returns only the final result text; `list_tasks` shows statuses |
| `config.ts` | Env contract (`ANTHROPIC_*`, `MQTT_URL`, `PLANNER_BASE_URL`, `MAX_TOOL_STEPS`, paths) |

Behavior per event: fresh conversation (stateless across events), the event
JSON as the user message; the agent decides autonomously — act via MCP tools,
delegate via `spawn_task`, or explicitly do nothing — following the
`planner-conventions` skill (hierarchy, status lifecycle, per-event-type
rules, loop safety).

## 4. Interfaces

| Interface | Style | Consumers → Provider | Notes |
| --- | --- | --- | --- |
| Planning REST API | HTTP/JSON, generic CRUD per collection | Frontend → Nitro; MCP server → Nitro | No auth; no pagination; equality filters only |
| Board API | HTTP/JSON, derived read model | Frontend → Nitro | `GET /api/boards/{productId}` |
| AI chat API | HTTP/JSON, conversation + page context in, reply + actions out | `AiChatPanel` → Nitro → Anthropic | Tool loop capped at 8 steps; 503 when AI env vars absent |
| MCP protocol | JSON-RPC over stdio | External AI client / event agent → MCP server | 17 tools; zod-validated arguments; requests to the API carry `x-planner-source: agent` |
| Planning event stream | MQTT (Mosquitto), topic `planner/events/{collection}/{action}` | Nitro store → event agent | QoS 1, fire-and-forget; payload carries `source` for loop protection; deletes not published |
| Store API | In-process TypeScript functions | API handlers, AI util → store | The only code path that writes `db.json` |

## 5. Capability Realization Map

| Business capability (see business-architecture.md) | Realizing components |
| --- | --- |
| C1 Product portfolio management | Products pages, generic CRUD, store |
| C2 Structural decomposition | Products/applications/modules pages, generic CRUD, tree view |
| C3 Work decomposition | Epics/stories pages, generic CRUD, AI chat tools, MCP `create_*` |
| C4 Work status management | `StatusSelect`/`StatusBadge`, generic PUT, AI `update_entity`, MCP `set_*_status` |
| C5 Progress visualization | Boards page, boards API |
| C6 Document management | Generic CRUD for `documents`, story `documentIds` (thin UI support — a known gap) |
| C7 AI-assisted planning (conversational) | `AiChatPanel`, `useAiContext`, ai/chat endpoint, ai util |
| C8 AI-assisted planning (agentic) | MCP server |
| C9 Hierarchy navigation | `tree.vue` + `TreeItem.vue` |
| C12 Event-driven autonomous planning | `events.ts` publisher, Mosquitto, `agent/` (loop, MCP client, skills, subagents) |

## 6. Key Design Decisions

| Decision | Rationale |
| --- | --- |
| One generic CRUD handler set instead of per-entity endpoints | All collections share the same shape (id, parent ref, fields, optional status); a catalog-driven store keeps the API surface tiny |
| MCP proxies REST instead of sharing the store module | Guarantees a single writer to `db.json` and keeps the MCP process independent of the app's internals |
| AI chat executes data tools server-side but `fill_form` client-side | Direct edits apply immediately; drafts land in visible forms so the user reviews before committing |
| Page context (entity, children, live forms) is sent with each chat request | Keeps the server stateless per conversation and grounds the model in what the user is looking at |
| "Projects" alias only at the MCP boundary | MCP clients expect project vocabulary; internal model stays `products` |

## 7. Gaps and Evolution Candidates

| Gap | Candidate direction |
| --- | --- |
| No task-level page (tasks edited via story page only) | Add `pages/tasks/[id].vue` if task-centric workflows grow |
| Documents have CRUD but almost no UI/workflow | Build document management into product/story pages |
| Frontend and MCP duplicate validation knowledge (statuses, parents) | Share schemas via `shared/`; move parent validation server-side |
| No component-level UI beyond module pages (no `components/[id].vue`) | Add if component granularity becomes useful |
| AI chat limited to epics/stories/tasks | Extend editable collections once parent validation exists |
