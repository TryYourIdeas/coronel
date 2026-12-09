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
│ │  • store (Drizzle, async)       │ │      ┌────────────────┐
│ │  • ai util (Anthropic tool use) │──────► │ Anthropic API  │
│ └──────────────┬──────────────────┘ │      └────────────────┘
└─────────────────┼────────────────────┘
                  │ SQL (pg Pool)
   ┌──────────────▼──────────────────┐
   │ PostgreSQL (DATABASE_URL)       │
   └─────────────────────────────────┘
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
| Pages — structure | `pages/products/[id].vue`, `pages/applications/[id].vue`, `pages/modules/[id].vue` | Inspect and edit one structural entity and its children; the product page lists its epics with a User Story count badge (derived by `storyCountsByEpic` in `shared/boards.ts`) and shows a Repo link on applications with a repository URL; the application page edits that optional GitHub repository URL (`validateRepositoryUrl` in `shared/validation.ts`) |
| Pages — work | `pages/epics/[id].vue`, `pages/stories/[id].vue`, `pages/tasks/[id].vue`, `pages/boards/[id].vue` | Inspect/edit epics, stories and tasks; the epic page header badges the epic with its User Story count, and story rows plus the story header badge each story with its Task count (`taskCountsByStory` in `shared/boards.ts`); the story task form requires an application and cascades module/component; the task detail page handles status, description, its required application and optional module/component, a repository link (or a prompt to configure it), and comments; product board view (epics + stories with task done/total counts, sprint filter) showing only sprint-assigned stories — no backlog column |
| Pages — sprints | `pages/sprints/index.vue`, `pages/sprints/[id].vue` | Sprint list (goal, derived dates, duration, active badge) with create form, activate/deactivate and delete, plus a planning board: backlog column (unassigned `backlog` stories) and one column per sprint still open for work (the active one and any whose end date has not passed), with drag-and-drop assignment of stories that have tasks; detail page edits the sprint and manages its stories (add unassigned stories that have tasks / remove, showing each story's Task count badge, with adding hidden once the sprint has ended). Shared date/duration helpers in `shared/sprints.ts`, board logic in `shared/boards.ts`; the story page carries a Sprint select that moves a story by unassign-then-assign, is disabled for an unassigned story with no tasks, and omits sprints that have ended unless that is the story's current sprint |
| Pages — traces | `pages/traces/index.vue`, `pages/traces/[id].vue` | Trace review: newest-first list with initial message/agent/status/total tokens; detail page rendering the full ordered message sequence with color-coded kinds (incl. reasoning), per-message usage badges, aggregated totals, and expandable payloads (helpers in `app/utils/traces.ts`) |
| Pages — research | `pages/projects/index.vue`, `pages/projects/[id].vue`, `pages/reports/[id].vue` | Projects list/create/delete; project detail edits the project, manages questions and their results (text + references), creates work reports and appends a result's text/references to a chosen report; report page edits title/content, removes references, shows the current version and history, opens any version read-only, compares two versions (line + reference diff), and exports the report or a version as Markdown (helpers in `shared/reports.ts`: LCS line diff, reference diff, Markdown rendering, filename slug) |
| Pages — agents | `pages/agents/index.vue`, `pages/agents/new.vue`, `pages/agents/[id].vue`, `components/AgentForm.vue` | Agents area: card grid of built-in and AFM agents (avatar, name, version, truncated description with fallback), live case-insensitive search, loading/empty/error-with-retry states, Add/Import/Edit/Export actions; the editor form offers structured fields plus a raw AFM tab with shared client/server validation, dirty-form navigation guard, and save-error recovery that keeps input |
| Shared components | `StatusBadge.vue`, `StatusSelect.vue`, `CommentsSection.vue`, `StoryBoardCard.vue` | Consistent status display and lifecycle transitions; reusable comment thread (list + add form) embedded in the epic, story and task pages; shared kanban card (epic tag, Task-count badge, title, short id, task progress bar) used by the story board and the sprint planning board |
| AI panel | `AiChatPanel.vue` + `composables/useAiContext.ts` | Per-page chat with the embedded assistant; the composable captures live page context (entity on screen, its children, and visible form states) and sends it with each message |
| Constants | `utils/constants.ts` | Shared enums/labels (statuses, document types) |

The frontend has no direct data access: every read/write is an HTTP call to
the Nitro REST API.

### 3.2 REST API (Nitro `server/api/`)

| Endpoint group | Files | Responsibility |
| --- | --- | --- |
| Generic collection CRUD | `[collection]/index.get.ts`, `index.post.ts`, `[id].get.ts`, `[id].put.ts`, `[id].delete.ts` | One handler set serving all fifteen collections; collection name validated against the store's catalog; GET list supports equality filters via query params |
| Boards | `boards/[id].get.ts` | Derived read model: product + epics + stories enriched with `epicTitle`, `taskTotal`, `taskDone`; sprint filtering happens client-side on the board page |
| Planning board | `planning-board.get.ts` | Derived read model for the sprint planning board: `shared/boards.ts` assembles a backlog column (unassigned `backlog` stories) plus one column per sprint still open for work (`planningBoardSprints`: `active`, or `endDate` not yet past; start-date order), stories enriched as in the board API |
| Reports | `reports/index.get.ts`, `reports/index.post.ts`, `reports/[id].get.ts`, `reports/[id].put.ts`, `reports/[id].delete.ts`, `reports/[id]/diff.get.ts`, `reports/[id]/export.get.ts` | CRUD for work reports — explicit handlers because the static `reports/` directory shadows the generic `[collection]` route — plus a diff between any two versions of a report and a Markdown export of the current report or a selected version (`Content-Disposition` filename from the project/report names) |
| Traces | `traces/index.post.ts`, `index.get.ts`, `[id].get.ts`, `[id].patch.ts`, `[id]/messages.post.ts` | Trace ingestion (create run, append message with optional usage, finish with optional token totals) and review reads (list newest-first with initial message and total tokens, detail with ordered messages); backed by `tracedb.ts` (PostgreSQL) |
| Agents | `agents/index.get.ts`, `index.post.ts`, `import.post.ts`, `[id].get.ts`, `[id].put.ts` + `server/utils/agents.ts` | Lists every agent in the system for the Agents area — all AFM definitions scanned from `agent/agents/` (shared parser `shared/afm.ts`, form model/validator `shared/afm-form.ts`; the built-in registry is currently empty — event agent and UI chat ship as AFM files too); bounded by `limit`. Create/update/import write AFM files through the same shared validation (field-level 400s, 409 on duplicates, renames move the file) |
| AI chat | `ai/chat.post.ts` | Conversational endpoint driving an Anthropic tool-use loop (max 8 steps) over the page context; executes `update_entity`, `create_epic`, `create_story`, `create_task`, `fill_form` and returns the reply plus applied `dataChanges`/`formUpdates`. Available on product (epics list), epic, and story pages |

### 3.3 Store (`server/utils/store.ts`)

The async data access layer (Drizzle ORM over PostgreSQL; see
`data-architecture.md`). Exposes `await`-able `listItems`, `getItem`,
`createItem`, `updateItem`, `deleteItem` with
field allow-lists, required-field validation, status validation, description
length validation (`shared/validation.ts`, shared with the editors so client and
server cannot drift), UUID/timestamp assignment, and cascade deletion. Sprint
invariants live here too: derived `endDate`, single-active rejection (409), the
story at-most-one-sprint rule (409 on direct moves), rejection of new
assignments to sprints whose end date has passed (409), and rejection of
assignments for stories without tasks (409). Report versioning also lives here:
create snapshots version 1, every update increments the version and stores a
snapshot, `reportVersions` is read-only through the public store functions, and
research parents and report references are validated. Task traceability also
lives here: an existing application is required, module/component scoping is
validated, changing the application clears incompatible selections, and a story
with unassociated tasks cannot leave backlog (409). Multi-row writes run in
PostgreSQL transactions, report versions increment under a row lock, and
foreign keys (not hand-written recursion) provide cascade deletes. All API
handlers and the AI util go through it, awaiting each call.

### 3.4 AI util (`server/utils/ai.ts` + `server/utils/ai-chat-prompt.ts`)

Encapsulates the embedded-assistant behavior: Anthropic client construction
(cached, env-configured), tool definitions built from the page context (forms
on screen become a `fill_form` enum; `create_epic` defaults to the product on
screen, available on the product page's epics list), system prompt assembly,
and tool execution against the store. The system prompt identity/rules come
from the editable `agent/agents/ai-chat.afm.md` definition (embedded fallback
in `DEFAULT_AI_CHAT_PROMPT`), while page context, tool names, and the status
vocabulary are generated per request. `fill_form` results are returned to the
frontend as instructions — the AI can propose form content, but only the user
submits.

### 3.5 MCP server (`mcp/server.ts`)

Separate long-running Node process, started by MCP clients over stdio.

- Pure **REST proxy**: calls `PLANNER_BASE_URL/api/...`; never imports the
  store or touches PostgreSQL directly, keeping the Nitro server as the only
  application writer.
- Exposes 19 tools: `list_projects`, `get_project`,
  `list/get/create/update/set-status` for epics, stories, tasks, plus
  `read_comments` and `add_comment` (registered from `mcp/comments.ts`).
- Every outgoing request carries `x-planner-source: agent`, which the planner
  tags onto published MQTT events (loop protection for the event agent).
- Vocabulary adapter: renames the `products` collection to `projects` for MCP
  consumers and hides status on projects.
- Guard: `create_*` and `add_comment` tools verify the parent/entity exists
  before writing (the REST API does not).
- Requires the Nuxt app to be running; fails with an actionable error
  otherwise.

### 3.6 Event publishing (`server/utils/events.ts`)

The store publishes an MQTT event after every committed create/update of an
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
| `index.ts` | MQTT subscriber (`planner/events/#`, QoS 1); skips `source: "agent"` events; serializes handling (one LLM run at a time). The event agent's own system prompt comes from its AFM definition (`agent/agents/event-agent.afm.md`, resolved per event, honouring `max_iterations`/`model.name`) with an embedded fallback (`event-agent.ts`) plus runtime-generated context (skills index, subagents index) |
| `loop.ts` | Anthropic Messages tool-loop (max `MAX_TOOL_STEPS`, default 12), logging every tool call/result |
| `mcp.ts` | MCP **client**: spawns `mcp/server.ts` as a stdio child (`PLANNER_BASE_URL` → planner container); tools exposed to the LLM as `mcp__<name>` |
| `skills.ts` | Scans `agent/skills/<name>/SKILL.md`, parses frontmatter; index goes into the system prompt, bodies load on demand via the `load_skill` tool |
| `subagents.ts` | Loads Agent-Flavored Markdown definitions (AFM v0.4.0) from `agent/agents/<name>.afm.md`; only frontmatter (name, description, version, `max_iterations`, `model.name`) is kept in memory and indexed in the system prompt; the `# Role`/`# Instructions` body is read from disk when the subagent is spawned |
| `tasks.ts` | Subagents: `spawn_task` (optional `subagent` name, defaulting to `general-purpose`) runs `loop.ts` asynchronously with a fresh isolated context — the AFM body as system prompt plus a fixed return contract, and the definition's iteration/model overrides; `get_task_result` returns only the final result text; `list_tasks` shows statuses |
| `trace.ts` | Fire-and-forget HTTP trace sink: posts each run's ordered message sequence (initial → agent/reasoning → tool_call/tool_result → end_turn) with per-message token usage and run-level totals to the planner's `/api/traces*` endpoints; ordered via an internal promise chain; failures logged once, never break the run |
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
| Board API | HTTP/JSON, derived read model | Frontend → Nitro | `GET /api/boards/{productId}`, `GET /api/planning-board` |
| AI chat API | HTTP/JSON, conversation + page context in, reply + actions out | `AiChatPanel` → Nitro → Anthropic | Tool loop capped at 8 steps; 503 when AI env vars absent |
| MCP protocol | JSON-RPC over stdio | External AI client / event agent → MCP server | 19 tools; zod-validated arguments; requests to the API carry `x-planner-source: agent` |
| Planning event stream | MQTT (Mosquitto), topic `planner/events/{collection}/{action}` | Nitro store → event agent | QoS 1, fire-and-forget; payload carries `source` for loop protection; deletes not published |
| Trace API | HTTP/JSON (`/api/traces*`) | Agent trace sink + AI chat (in-process `tracedb`) → Nitro → PostgreSQL | Write endpoints tag `x-planner-source: agent`; reads power the `/traces` UI |
| Store API | In-process async TypeScript functions | API handlers, AI util → store | The only code path that writes planning tables (Drizzle/PostgreSQL) |

## 5. Capability Realization Map

| Business capability (see business-architecture.md) | Realizing components |
| --- | --- |
| C1 Product portfolio management | Products pages, generic CRUD, store |
| C2 Structural decomposition | Products/applications/modules pages, generic CRUD, tree view |
| C3 Work decomposition | Epics/stories pages (incl. inline Epic title editing), generic CRUD, AI chat tools, MCP `create_*` |
| C4 Work status management | `StatusSelect`/`StatusBadge`, generic PUT, AI `update_entity`, MCP `set_*_status` |
| C5 Progress visualization | Boards page, boards API |
| C6 Document management | Generic CRUD for `documents`, story `documentIds` (thin UI support — a known gap) |
| C7 AI-assisted planning (conversational) | `AiChatPanel`, `useAiContext`, ai/chat endpoint, ai util |
| C8 AI-assisted planning (agentic) | MCP server |
| C9 Hierarchy navigation | `tree.vue` + `TreeItem.vue` |
| C12 Event-driven autonomous planning | `events.ts` publisher, Mosquitto, `agent/` (loop, MCP client, skills, subagents) |
| C15 Comments on planning items | `CommentsSection.vue`, task page, generic CRUD for `comments`, store cascade + entityType validation, MCP `read_comments`/`add_comment` |
| C16 Sprint planning | Sprints pages (incl. planning board with drag-and-drop assignment), generic CRUD for `sprints`, `planning-board.get.ts` + `shared/boards.ts`, store invariants (derived end date, single-active, one-sprint-per-story, ended sprints reject new stories, stories need tasks to be planned), story page sprint select, board sprint filter |
| C17 Research projects | Projects/reports pages, generic CRUD for `projects`/`questions`/`results` and explicit `reports` handlers, `shared/reports.ts` (diff, Markdown, filename), store invariants (report snapshots and read-only versions, reference validation, cascades) |
| C18 Application traceability | Application repository field + validation, story/task forms with application/module/component selects, task page repository link, store invariants (task application required, scoped module/component, backlog guard) |

## 6. Key Design Decisions

| Decision | Rationale |
| --- | --- |
| One generic CRUD handler set instead of per-entity endpoints | All collections share the same shape (id, parent ref, fields, optional status); a catalog-driven store keeps the API surface tiny |
| MCP proxies REST instead of sharing the store module | Keeps the Nitro server as the only application writer to PostgreSQL and the MCP process independent of the app's internals |
| AI chat executes data tools server-side but `fill_form` client-side | Direct edits apply immediately; drafts land in visible forms so the user reviews before committing |
| Page context (entity, children, live forms) is sent with each chat request | Keeps the server stateless per conversation and grounds the model in what the user is looking at |
| "Projects" alias only at the MCP boundary | MCP clients expect project vocabulary; internal model stays `products` |

## 7. Gaps and Evolution Candidates

| Gap | Candidate direction |
| --- | --- |
| Documents have CRUD but almost no UI/workflow | Build document management into product/story pages |
| Frontend and MCP duplicate validation knowledge (statuses, parents) | Share schemas via `shared/`; move parent validation server-side |
| No component-level UI beyond module pages (no `components/[id].vue`) | Add if component granularity becomes useful |
| AI chat limited to epics/stories/tasks | Extend editable collections once parent validation exists |
