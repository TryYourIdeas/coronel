# Business Architecture — Coronel Planner (Current)

TOGAF architecture domain: **Business**. Companion documents in this directory:
`data-architecture.md`, `application-architecture.md`, `technology-architecture.md`.

## 1. Purpose and Scope

This document describes the current business architecture of Coronel Planner:
its business drivers, stakeholders, capability map, value streams, business
services, and the business entities they operate on. It covers the system as it
exists today (single-user planning tool with AI-native access) and marks known
gaps.

Coronel Planner is an AI-native software development planning tool. Its job is
to let a product owner capture ideas, decompose them into structure
(product → application → module → component) and work
(product → epic → story → task), track progress, and do all of that either
through a web UI or through AI assistants acting on the owner's behalf.

## 2. Business Drivers and Vision

| Driver | Description |
| --- | --- |
| AI-native planning | Planning artifacts must be readable and writable by AI agents, not only by humans, so development work can be planned and executed in collaboration with assistants. |
| Single source of truth | All clients (UI, AI chat, MCP) share one consistent plan; there is exactly one writer to the backing store. |
| Low operational overhead | The tool serves an individual owner across several codebases/products; it must run locally without infrastructure to manage. |
| Traceability | Work items link to the structure they affect (story → application/module/component) and to supporting documents (specification, design, plan). |

Out of scope today: multi-user collaboration, authentication/authorization,
scheduling, estimation, and reporting beyond board views.

## 3. Business Organization — Actors and Stakeholders

| Actor | Type | Role in the business |
| --- | --- | --- |
| Product owner (the user) | Human | Creates and maintains products, decomposes work, prioritizes, reviews boards. Sole authority over the plan. |
| AI assistant (MCP client) | Agent | Reads and creates epics, stories, and tasks and updates their statuses on behalf of the owner via the MCP server. Cannot create products. |
| AI chat service | Agent | Answers planning questions inside the web UI with access to the plan. |
| Event-driven planning agent | Agent | Woken by MQTT events whenever an epic, story or task is created/updated; autonomously improves plan quality (clarifies vague items, decomposes new epics) through the MCP tools, per its installed skills. Ignores events caused by its own writes. |
| Coronel Planner system | System | Hosts the plan, exposes services, enforces the single-writer rule. |

There is no separation of duties or role-based access: every human action is
performed by the single owner, and agents act with the owner's full trust within
the tool boundaries noted above.

## 4. Business Capability Map

| Capability | Description | Maturity |
| --- | --- | --- |
| C1 Product portfolio management | Define products and their descriptions; list and inspect them. | Operational (products cannot be created via MCP) |
| C2 Structural decomposition | Model a product as applications, applications as modules, modules as components. | Operational |
| C3 Work decomposition | Model a product's work as epics, epics as stories, stories as tasks. Epic scope stays editable after creation: both the title and the description can be revised in place, with the description bounded by a length limit and each change stamped with a new update time. | Operational |
| C4 Work status management | Move epics, stories, and tasks through the status lifecycle. | Operational |
| C5 Progress visualization | Product board view aggregating epics and stories with task completion counts; epic lists (product page) and the epic header badge each epic with the number of User Stories it contains, while story lists, the story header and board cards badge each story with its Task count. | Operational |
| C6 Document management | Attach specification/design/plan/other documents to products and link them to stories. | Data model present; minimal workflow |
| C7 AI-assisted planning (conversational) | Chat endpoint that reasons over the current plan. | Operational |
| C8 AI-assisted planning (agentic) | MCP server exposing 19 tools so external AI clients can query and mutate the plan (read/create/update/status for epics, stories, tasks; read for projects; read/add comments). | Operational |
| C9 Hierarchy navigation | Tree view of the full product/structure/work hierarchy. | Operational |
| C12 Event-driven autonomous planning | Every epic/story/task create-or-update is published as an MQTT event; a resident agent reacts per its skills — clarifying vague items, decomposing epics, or deliberately doing nothing. Owner-authority guardrails: no deletes, no product creation, self-caused events ignored. | Operational |
| C13 Agent trace review | Every agent run (event agent, subagents, UI chat) is persisted to PostgreSQL as an ordered message sequence — including reasoning blocks and per-message/run token usage — and reviewable in the UI (`/traces`), supporting oversight of autonomous actions and token-efficiency comparison. | Operational |
| C14 Agent discovery and management | The Agents area (`/agents`, `GET /api/agents`) lists every agent in the system — all AFM definitions, including the event agent and the UI chat assistant themselves — with name, description, version and icon, plus search. Definitions can be created, edited, imported (validated before acceptance) and exported (lossless, re-importable) from the UI; both runtimes reread their definitions (event agent per event, chat per request), so changes take effect without a restart, and embedded defaults cover missing/corrupt files. | Operational |
| C15 Comments on planning items | Epics, stories and tasks carry a discussion thread: users read and add comments (author, text, server-set timestamp) in the UI next to the item, and MCP clients do the same via `read_comments`/`add_comment`. Comments cascade-delete with their entity and do not trigger events. | Operational |
| C16 Sprint planning | Work is organized into time-boxed iterations: sprints with a goal, start date and fixed duration (day/week/2 weeks/3 weeks/month) and a derived inclusive end date. Stories belong to at most one sprint (the API rejects direct moves between sprints), exactly one sprint can be active at a time (enforced in the API), the story board shows only sprint-assigned stories (no backlog column) and filters by sprint, and a planning board on the Sprints page lets unassigned backlog stories that have at least one task be dragged onto the active sprint or any sprint that has not finished yet; a sprint whose end date has passed no longer accepts new stories (existing assignments can still be removed). | Operational |
| C17 Research projects | The researcher product organizes work into Projects. A project holds research questions, each with a result (text plus references), and work reports assembled from the text and references of those results. Reports are versioned automatically on every save, any two versions can be compared in a line-and-reference diff, and a report or historical version exports to Markdown with a meaningful filename. Projects, questions, results, reports and versions all persist in the same JSON store. | Operational |
| C18 Application traceability | Applications carry an optional GitHub repository URL, validated as an http(s) URL and shown as a link wherever applications are listed. Every task must reference the application it modifies (module and component optional and scoped to it), so work is traced to a codebase; the task view links to that application's repository or prompts to configure it, and a story with any task missing an application cannot leave backlog. | Operational |

## 5. Value Streams and Business Processes

### 5.1 Primary value stream: Idea → Planned → Tracked work

```
Capture idea → Structure product → Plan work → Execute & update → Review progress
```

| Stage | Business process | Capabilities used |
| --- | --- | --- |
| Capture idea | Owner creates a product with a name and description. | C1 |
| Structure product | Owner decomposes the product into applications, modules, and components (the codebase-facing view). | C2 |
| Plan work | Owner (or AI assistant) creates epics for the product, stories under epics, and tasks under stories; stories are optionally linked to the application/module/component they affect and to documents. | C3, C6, C7, C8 |
| Execute & update | As work proceeds, statuses are advanced on tasks, stories, and epics. | C4, C7, C8 |
| Review progress | Owner inspects the product board (stories with task done/total counts) and the tree view. | C5, C9 |

### 5.2 Status lifecycle (process rule)

Every epic, story, and task moves through the same lifecycle:

```
backlog → todo → in_progress → finished → done
                                   ↘ cancelled (terminal, from any state in practice)
```

- `backlog`: captured, not committed.
- `todo`: committed to be worked.
- `in_progress`: actively being worked.
- `finished`: work complete, pending confirmation.
- `done`: accepted/terminal.
- `cancelled`: abandoned/terminal.

Aggregation rule of thumb: a story's progress is derived from its tasks
(counted on the board); epic status is maintained explicitly, not derived.

### 5.3 Supporting process: AI agent mutation

The MCP creation tools verify that the parent entity exists before creating a
child (the REST API itself tolerates dangling parent ids), which makes
"agent plans work" a guarded process: agents can create epics/stories/tasks and
change statuses, but cannot create products or corrupt the hierarchy through
the MCP channel.

## 6. Business Services

| Service | Consumer | Description |
| --- | --- | --- |
| Planning web UI | Product owner | Pages for products, applications, modules, epics, stories, boards, and a global tree view. |
| Planning REST API | Web UI, AI chat, MCP server | CRUD over every collection plus board and AI chat endpoints; the single write path to the store. |
| Board service | Product owner | Per-product board: epics plus stories enriched with epic title and task counts. |
| AI chat service | Product owner (via UI) | Conversational access to the plan. |
| MCP planning service | External AI assistants | stdio MCP server proxying the REST API; tools for list/get/create/update/status on epics, stories, tasks and read access to projects. |
| Planning event stream | Event-driven planning agent | Fire-and-forget MQTT publication of every epic/story/task create-or-update, tagged with the write's source (`user`, `ai-chat`, or `agent`). |
| Event-driven planning agent | The plan itself (autonomously) | Serialized Anthropic tool-loop per event; acts through the MCP tools within skill-defined rules; delegates substantial work to isolated subagents ("tasks") that return only their result. |
| Trace review | Product owner | PostgreSQL-backed record of every agent run's full message sequence, reviewable in the `/traces` UI — supports oversight of autonomous actions. |

## 7. Business Entities (conceptual)

Detailed attribute-level modeling belongs to `data-architecture.md`. At the
business level:

- **Product** — the top-level thing being planned (e.g. a codebase/platform).
- **Application / Module / Component** — the structural decomposition of a product, mirroring how its codebase is organized.
- **Epic / Story / Task** — the work decomposition of a product; stories may reference the structure they affect.
- **Document** — a specification, design, plan, or other artifact belonging to a product and linkable from stories.
- **Board** — a read-only progress view of one product (epics + stories with task counts).
- **Status** — the shared lifecycle state of all work items.

Key relationships: Product 1—N Epic 1—N Story 1—N Task;
Product 1—N Application 1—N Module 1—N Component;
Story N—1 Application/Module/Component (optional); Story N—N Document.

## 8. Governance and Constraints

- **Single writer**: all mutations flow through the REST API to one JSON-backed store; the MCP server proxies the API rather than writing directly. This is a deliberate business-integrity rule, not just a technical one.
- **Agent loop safety**: writes through MCP are tagged `x-planner-source: agent`, so published events carry `source: "agent"` and the event-driven agent skips them — it never reacts to its own changes. The agent also has no delete capability and cannot create products.
- **Trust model**: no authentication; the tool is operated in a trusted local environment by one owner. Agents are trusted actors within the MCP tool boundaries.
- **Availability expectation**: the planner is a working tool for the owner's daily planning; the data file is fragile (concurrent UI edits happen), so bulk/automated writes must re-read current state before mutating and back up first.
- **Documentation obligation**: product documentation (`docs/index.md` structure) is kept in step with architecture changes.

## 9. Known Gaps and Evolution Candidates

| Gap | Impact | Candidate direction |
| --- | --- | --- |
| Products cannot be created via MCP | AI agents cannot bootstrap a new codebase's plan | Add guarded product creation |
| Document capability is under-used | Traceability driver only partially met | Wire documents into story workflows and UI |
| Epic status is not derived from children | Manual bookkeeping, possible drift | Optional roll-up rules |
| No prioritization or scheduling capability | Owner prioritizes implicitly via status | Explicit priority/order fields |
| REST API accepts dangling parent ids | Data integrity depends on client discipline | Server-side parent validation |
