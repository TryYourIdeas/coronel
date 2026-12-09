# Data Architecture — Coronel Planner (Current)

TOGAF architecture domain: **Data**. Companion documents in this directory:
`business-architecture.md`, `application-architecture.md`,
`technology-architecture.md`.

## 1. Purpose and Scope

This document describes the current data architecture of Coronel Planner: the
logical data model, physical storage, data ownership and lifecycle, integrity
rules, and known gaps. It covers the planning data only — configuration and
source code are addressed in `technology-architecture.md`.

## 2. Data Architecture Principles

| Principle | Realization |
| --- | --- |
| Single source of truth | One JSON document (`data/db.json`) holds all planning data. |
| Single writer | Only the Nitro server (`server/utils/store.ts`) reads and writes the file. The UI, AI chat, and MCP server all go through the REST API. |
| Schema on write | Each collection has a declared field allow-list (`FIELDS`) and required fields (`REQUIRED`); unknown fields are dropped, missing required fields rejected. |
| Referential integrity by cascade | Deleting a parent recursively deletes its children (`CHILDREN` map). Parent existence on create is *not* enforced server-side (see gaps). |
| Fail loudly, never silently empty | A corrupt/unparseable data file crashes the load instead of falling back to an empty DB, which would let the next save overwrite real data. |

## 3. Logical Data Model

### 3.1 Entity catalog

Fifteen collections, grouped into four domains:

**Structural decomposition** (how a product's codebase is organized):

| Entity | Key attributes | Relationships |
| --- | --- | --- |
| Product | name, description, createdAt | root; parent of Document, Application, Epic |
| Application | productId, name, description, repositoryUrl? | child of Product; parent of Module |
| Module | applicationId, name, description | child of Application; parent of Component |
| Component | moduleId, name, description | child of Module |

**Work decomposition** (what is being built and its progress):

| Entity | Key attributes | Relationships |
| --- | --- | --- |
| Epic | productId, title, description, status | child of Product; parent of Story |
| Story | epicId, title, description, status, applicationId?, moduleId?, componentId?, documentIds[], sprintId? | child of Epic; parent of Task; optional refs to structure, Documents and Sprint |
| Task | storyId, title, description, status, applicationId (required), moduleId?, componentId? | child of Story; references the Application it modifies (required) plus an optional Module and Component from that application |
| Sprint | goal, startDate (`YYYY-MM-DD`), duration (`one_day` \| `one_week` \| `two_weeks` \| `three_weeks` \| `one_month`), endDate (derived, inclusive), active (boolean) | global (not product-scoped); referenced by Story.sprintId; at most one sprint active at a time |

**Collaboration**:

| Entity | Key attributes | Relationships |
| --- | --- | --- |
| Comment | entityType (`epic` \| `story` \| `task`), entityId, author, text, createdAt | polymorphic child of Epic/Story/Task (cascade-deleted with the commented entity) |

**Research work** (researcher product):

| Entity | Key attributes | Relationships |
| --- | --- | --- |
| Project | name, description, owner | root of a research effort; cascades questions, results, reports and versions |
| ResearchQuestion | projectId, title, description | child of Project; parent of Result |
| Result | projectId, questionId, text, references[] (strings) | child of ResearchQuestion; projectId must match the question's project |
| WorkReport | projectId, title, content, references[] ({resultId, questionId, text}), version (server-managed) | child of Project; parent of ReportVersion; references point back to the originating Result |
| ReportVersion | reportId, version, title, content, references[], createdAt | immutable snapshot of WorkReport; read-only through the API |

**Artifacts**:

| Entity | Key attributes | Relationships |
| --- | --- | --- |
| Document | productId, name, type (`specification` \| `design` \| `plan` \| `other`), url?, notes? | child of Product; referenced by Story.documentIds |

### 3.2 Entity relationships

```
Product ─┬─ Application ─── Module ─── Component
         ├─ Epic ─── Story ─── Task
         └─ Document ←····· (Story.documentIds, N:N)

Story ·····→ Application / Module / Component   (optional, nullable refs)
Story ·····→ Sprint                             (at most one; pruned when the sprint is deleted)
Comment ·····→ Epic | Story | Task              (polymorphic; cascades on delete of the commented entity)
```

Solid arrows: ownership (cascade-delete). Dotted arrows: references (no
cascade; nullable and unvalidated server-side).

### 3.3 Common record conventions

- `id`: UUID v4, generated server-side on create.
- `createdAt`: ISO-8601 timestamp, set on create.
- `updatedAt`: ISO-8601 timestamp, set on every update (not present until first update).
- `status`: constrained to the lifecycle enum
  `backlog | todo | in_progress | finished | done | cancelled`;
  defaults to `backlog` on create for Epic, Story, Task. Products,
  Applications, Modules, Components, Documents, and Comments carry no status.
- Derived view model (not stored): **Board** — per-product join of epics and
  stories, where each story is enriched with `epicTitle`, `taskTotal`, and
  `taskDone` (tasks with status `done` or `cancelled` count as done).

## 4. Physical Data Model and Storage

| Aspect | Current state |
| --- | --- |
| Store | Single JSON file, default `data/db.json` (override with `DATA_FILE` env var) |
| Format | One object with a key per collection, each an array of records; pretty-printed (2-space) JSON |
| Access pattern | Whole file read into memory on first use (lazy singleton), full-file rewrite on every mutation (`save()`) |
| Path resolution | Resolved per call, not at module load, so a renamed working directory cannot silently fork a second database |
| Concurrency | None: single in-process cache, no locking, no transactions; correctness relies on the single-writer principle and one running server instance |
| Durability | Synchronous `writeFileSync` on each mutation; no journaling, versioning, or backup mechanism |

### 4.1 Trace store (PostgreSQL)

Agent run traces live in a separate store: a `postgres:16-alpine` container
(`postgres-data` volume), accessed **only** by the Nitro server
(`server/utils/tracedb.ts`, `pg` pool via `DATABASE_URL`). Agents (event
agent, subagents) post traces through the REST API, preserving the
single-writer principle.

| Table | Columns | Notes |
| --- | --- | --- |
| `traces` | id (TEXT PK), agent, label, status (`running`/`finished`/`error`), created_at, finished_at, total_input_tokens, total_output_tokens, total_tokens, model_calls | One row per agent run; token columns nullable (legacy runs show "usage unavailable") |
| `messages` | id (BIGSERIAL), trace_id (FK, cascade), seq (unique per trace), kind (`initial`/`agent`/`reasoning`/`tool_call`/`tool_result`/`end_turn`/`error`), role, content, payload (JSONB), usage (JSONB), created_at | Full ordered message sequence; seq computed server-side; usage holds the producing model call's input/output/total tokens |

Schema is created idempotently on first use (`CREATE TABLE IF NOT EXISTS` plus
`ADD COLUMN IF NOT EXISTS` upgrades).
Trace persistence is best-effort: database failures are logged and never
fail an agent run or a planner write. Traces are review data, not plan data —
the plan of record remains `data/db.json`.

## 5. Data Lifecycle

| Stage | Mechanism |
| --- | --- |
| Create | `POST /api/{collection}` — required-field validation, field allow-list, UUID + `createdAt` assignment, status default. |
| Read | `GET /api/{collection}` (with equality filters via query params), `GET /api/{collection}/{id}`, `GET /api/boards/{id}` (derived join). |
| Update | `PUT /api/{collection}/{id}` — partial update restricted to allow-listed fields; status enum validated; `updatedAt` stamped. |
| Delete | `DELETE /api/{collection}/{id}` — recursive cascade to children per the `CHILDREN` map, plus comments attached to a deleted epic/story/task. Reference fields pointing at deleted records (e.g. `Story.applicationId`, `documentIds`) are **not** cleaned up. |

## 6. Data Distribution Across Consumers

| Consumer | Path to the data | Operations |
| --- | --- | --- |
| Web UI (Nuxt pages/components) | REST API | Full CRUD on all collections, board reads |
| AI chat (`/api/ai/chat`) | In-process store calls (`getItem`, `createItem`, `updateItem`) | Reads/writes limited to epics, stories, tasks |
| MCP server (`mcp/server.ts`) | REST API over HTTP (proxy; never touches the file) | List/get projects; list/get/create/status-set epics, stories, tasks; read/add comments (`read_comments`, `add_comment`); parent existence checked client-side before create and before commenting |

Note: the AI chat is the one component that bypasses HTTP and calls the store
directly — acceptable because it runs inside the same Nitro process as the
single writer.

## 7. Data Quality and Integrity Rules

Enforced today:

- Required fields per collection (`name`/`title` plus the parent id; for comments: entityType, entityId, author, text; for sprints: goal, startDate, duration).
- Status values restricted to the lifecycle enum.
- `description` limited to `DESCRIPTION_MAX_LENGTH` (5000) characters on every collection that has one; the bound lives in `shared/validation.ts` so the editors and the API reject the same input, and a rejected write leaves the stored record untouched.
- Comment `entityType` restricted to `epic | story | task`.
- Sprint `duration` restricted to the five-value enum; `startDate` must be a real `YYYY-MM-DD` calendar date; `active` must be boolean; `endDate` is server-derived and never client-writable.
- **Single active sprint**: activating a sprint (create or update) while another is active is rejected with 409.
- **At most one sprint per story**: reassigning a story directly from one sprint to another is rejected with 409; it must be unassigned first. Deleting a sprint prunes `Story.sprintId` (the one reference that *is* cleaned up, since a dangling sprint id would corrupt board filters).
- **Ended sprints are closed to new stories**: assigning a story to a sprint whose `endDate` is before today (UTC) is rejected with 409; unassigning, or editing a story already in that sprint, is still allowed.
- **Stories must have tasks before being planned**: assigning a story to a sprint on create or update is rejected with 409 when the story has no tasks; unassigning or editing an existing assignment is unaffected.
- **Report versioning**: creating a report stores version 1 and every update stores the next version; `version` is server-managed and excluded from client input. Version snapshots are immutable: create/update/delete on `reportVersions` is rejected with 403 (internal cascades bypass the guard).
- **Research references**: a report reference must point at an existing result in the same project whose question matches; result text must be non-empty and its references an array of strings. Projects, questions and reports require an existing parent on create and update.
- **Required fields on update**: setting a required field to a blank value is rejected with 400 (this is how an empty Epic title is blocked), in addition to the create-time checks.
- **Task application traceability**: every task must reference an existing application; an optional module must belong to that application and an optional component must belong to that module. Changing the application clears module/component unless new compatible values are sent in the same write.
- **Stories with unassociated tasks stay in backlog**: moving a story to any status other than `backlog` is rejected with 409 while one of its tasks has no application (legacy records).
- Application `repositoryUrl` is optional but must be an `http(s)` URL (`validateRepositoryUrl` in `shared/validation.ts`, shared by store and editors).
- `documentIds` must be an array.
- Cascade deletion prevents orphaned ownership chains.
- Corrupt data file fails the request loudly instead of resetting the DB.

Not enforced (known weaknesses):

- **Parent existence on create**: enforced for research items (projects, questions, results, reports); the REST API still accepts dangling `productId`, `epicId`, `storyId`, etc. for the planning collections. Only the MCP layer validates those parents, so UI/AI paths can create unreachable planning records.
- **Reference cleanup on delete**: deleting an Application/Module/Component or
  Document leaves stale ids in `Story.applicationId/moduleId/componentId/documentIds`.
- **Schema migration**: no version field on the DB; shape changes rely on
  `load()` backfilling missing collections only.
- **Concurrent edits**: two server instances, or an external editor touching
  `db.json` while the server runs, cause lost updates (last save wins).

## 8. Gaps and Evolution Candidates

| Gap | Candidate direction |
| --- | --- |
| No parent validation server-side | Validate the remaining planning parent ids in `createItem` (research parents are already validated) |
| No backup/versioning of `db.json` | Write-through backups or snapshot-on-save; data is fragile and hand-edited concurrently |
| Stale references after delete | Null out or prune reference fields during cascade |
| Full-file rewrite per mutation | Acceptable at current scale; revisit (e.g. SQLite) if data grows or multi-writer access is ever needed |
| No DB schema version | Add a `meta.version` field to enable migrations |
