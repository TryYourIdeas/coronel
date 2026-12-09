# Data Architecture — Coronel Planner (Current)

TOGAF architecture domain: **Data**. Companion documents in this directory:
`business-architecture.md`, `application-architecture.md`,
`technology-architecture.md`.

## 1. Purpose and Scope

This document describes the current data architecture of Coronel Planner: the
logical data model, physical storage, data ownership and lifecycle, integrity
rules, and known gaps. It covers planning data stored in PostgreSQL; the trace
tables share the same database and are described in §4.2. Configuration and
source code are addressed in `technology-architecture.md`.

## 2. Data Architecture Principles

| Principle | Realization |
| --- | --- |
| PostgreSQL is the plan of record | All planning entities live in relational tables defined in `server/db/schema.ts` (Drizzle ORM). The former `data/db.json` is retained only as an import/backup seed. |
| One application writer | The Nitro server (`server/utils/store.ts`) is the only component that writes planning tables. The UI, AI chat, and MCP server all go through the REST API. PostgreSQL itself supports concurrent writers; the single-writer rule is an application boundary, not a database limitation. |
| Schema as code | Every table, enum, foreign key, index, and check is declared in Drizzle; schema changes are generated and applied as versioned SQL migrations under `drizzle/`. |
| Referential integrity in the database | Foreign keys cascade or set null according to ownership; the database rejects orphans even if an application path misses a check. |
| Validate at the API boundary | The store keeps the existing field allow-lists, required-field checks, enums, and cross-entity rules, returning the same 400/403/409 responses as before. |
| Fail loudly | A missing or unmigrated database returns a clear 503 instead of silently serving an empty plan. |

## 3. Logical Data Model

### 3.1 Entity catalog

Fifteen entities, grouped into four domains. All primary keys are UUIDs.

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
| Story | epicId, title, description, status, applicationId?, moduleId?, componentId?, sprintId? | child of Epic; parent of Task; optional refs to Application/Module/Component/Sprint; documents linked through `story_documents` |
| Task | storyId, title, description, status, applicationId? (required for new writes; legacy rows may be null), moduleId?, componentId? | child of Story; references the Application it modifies plus an optional Module and Component from that application |
| Sprint | goal, startDate (`date`), duration enum, endDate (`date`, derived), active | global (not product-scoped); referenced by `Story.sprintId`; at most one active sprint |
| StoryDocument | storyId, documentId, position | join table between Story and Document (composite PK) |

**Collaboration**:

| Entity | Key attributes | Relationships |
| --- | --- | --- |
| Comment | entityType (`epic` \| `story` \| `task`), entityId, author, text, createdAt | exactly one of epicId/storyId/taskId is set (matching entityType/entityId) and cascades with the commented entity |

**Research work** (researcher product):

| Entity | Key attributes | Relationships |
| --- | --- | --- |
| Project | name, description, owner | root of a research effort; cascades questions, results, reports and versions |
| ResearchQuestion | projectId, title, description | child of Project; parent of Result |
| Result | projectId, questionId, text, references[] (JSON array of strings) | child of ResearchQuestion; projectId must match the question's project |
| WorkReport | projectId, title, content, references[] ({resultId, questionId, text}), version | child of Project; parent of ReportVersion; references validated against results |
| ReportVersion | reportId, version, title, content, references[], createdAt | immutable snapshot of WorkReport; read-only through the API |

**Artifacts**:

| Entity | Key attributes | Relationships |
| --- | --- | --- |
| Document | productId, name, type (`specification` \| `design` \| `plan` \| `other`), url?, notes? | child of Product; linked to stories through `story_documents` |

### 3.2 Entity relationships

```
Product ─┬─ Application ─── Module ─── Component
         ├─ Epic ─── Story ─── Task
         └─ Document ←── story_documents ── Story   (N:N)

Story ·····→ Application / Module / Component   (optional; ON DELETE SET NULL)
Story ·····→ Sprint                             (optional; ON DELETE SET NULL)
Comment ──→ exactly one of Epic | Story | Task  (real FKs; ON DELETE CASCADE)
Project ─┬─ ResearchQuestion ─── Result
         └─ WorkReport ─── ReportVersion
```

Solid arrows are ownership with `ON DELETE CASCADE`; dotted arrows are optional
references with `ON DELETE SET NULL`. Comments carry both the polymorphic
`entityType`/`entityId` pair used by the API and a real FK column, kept
consistent by a CHECK constraint.

### 3.3 Common record conventions

- `id`: UUID v4, generated by the application (`randomUUID()`); the column also
  defaults to `gen_random_uuid()`.
- `createdAt`: `timestamptz`, set on create; serialized as an ISO-8601 string.
- `updatedAt`: `timestamptz`, set on every update; omitted from API responses
  until the first update.
- Sprint `startDate`/`endDate`: PostgreSQL `date` columns, serialized as
  `YYYY-MM-DD`; `endDate` is derived server-side and never client-writable.
- `status`: PostgreSQL enum
  `backlog | todo | in_progress | finished | done | cancelled`; defaults to
  `backlog` on create for Epic, Story, Task.
- API reads are ordered by `created_at, id`; report versions by `version`.
- Derived view model (not stored): **Board** — per-product join of epics and
  stories, enriched with `epicTitle`, `taskTotal`, `taskDone`.

## 4. Physical Data Model and Storage

| Aspect | Current state |
| --- | --- |
| Engine | PostgreSQL 16+ (the compose service uses `postgres:16-alpine`; the configured `.env` database may be newer) |
| ORM | Drizzle ORM (`drizzle-orm@0.45.4`) over `pg` (`8.23.1`) with a connection pool |
| Schema | `server/db/schema.ts`: 16 tables (15 entities + `story_documents`), four enums |
| Migrations | Versioned SQL in `drizzle/`, generated by `drizzle-kit`; applied with `npm run db:migrate` |
| Connection | `DATABASE_URL` env var (`.env`), read lazily by `server/db/client.ts` |
| Transactions | Create/update/delete logic that touches multiple rows runs in a transaction; report updates lock the row and increment `version` in SQL |
| Concurrency | PostgreSQL MVCC plus transactions; the application still assumes a single Nitro writer |
| Durability | Database WAL and backups; no JSON whole-file rewrite |

### 4.1 Tables and constraints

| Table | Purpose | Notable constraints |
| --- | --- | --- |
| `products` | Root of structural and work data | |
| `documents` | Product documents | FK → products (cascade) |
| `applications` | Applications | FK → products (cascade); `repository_url` validated by the app |
| `modules` | Application modules | FK → applications (cascade) |
| `components` | Module components | FK → modules (cascade) |
| `epics` | Work epics | FK → products (cascade); status enum |
| `stories` | User stories | FK → epics (cascade); FK → sprints/applications/modules/components (set null) |
| `story_documents` | Story ↔ document N:N | PK (story_id, document_id); both FKs cascade |
| `tasks` | Story tasks | FK → stories (cascade); application/module/component FKs set null |
| `sprints` | Sprint calendar | CHECK end_date ≥ start_date; partial unique index `uq_sprints_active` on `active WHERE active` |
| `comments` | Comments | Exactly one of epic_id/story_id/task_id must match entity_type/entity_id (CHECK); target FKs cascade |
| `projects` | Research projects | |
| `questions` | Research questions | FK → projects (cascade) |
| `results` | Research results | FKs → projects/questions (cascade); `references` JSONB array |
| `reports` | Work reports | FK → projects (cascade); `references` JSONB; version ≥ 1 |
| `report_versions` | Immutable report snapshots | FK → reports (cascade); UNIQUE (report_id, version) |

Foreign keys are indexed; comments also carry `(entity_type, entity_id)` and
per-target indexes.

### 4.2 Trace store (same PostgreSQL database)

Agent traces live in the same database as planning data, accessed by
`server/utils/tracedb.ts` via the same `DATABASE_URL`. Tables coexist with the
planning tables:

| Table | Columns | Notes |
| --- | --- | --- |
| `traces` | id (TEXT PK), agent, label, status, created_at, finished_at, token totals, model_calls | One row per agent run |
| `messages` | id (BIGSERIAL), trace_id (FK, cascade), seq, kind, role, content, payload JSONB, usage JSONB, created_at | Ordered message sequence |

The trace schema remains lazy and idempotent (`CREATE TABLE IF NOT EXISTS`
plus `ADD COLUMN IF NOT EXISTS` upgrades). Trace persistence is best-effort:
failures are logged and never fail an agent run or a planner write. Traces are
review data, not plan data.

## 5. Data Lifecycle

| Stage | Mechanism |
| --- | --- |
| Create | `POST /api/{collection}` → store validation → transaction → insert → story document links / report version 1 snapshot → commit → MQTT event |
| Read | `GET /api/{collection}` (validated equality filters), `GET /api/{collection}/{id}`, `GET /api/boards/{id}` (derived join) |
| Update | `PUT /api/{collection}/{id}` → row lock in a transaction → cross-entity checks → update + `updatedAt` → story links / report version increment and snapshot → commit → event with old→new diff |
| Delete | `DELETE /api/{collection}/{id}` → single row delete; PostgreSQL cascades ownership and nulls optional refs (sprint deletion clears `stories.sprint_id`; comments cascade with their target) |
| Import | `npm run db:import` reads `data/db.json`, validates it, and inserts in dependency order in one transaction (refuses a non-empty target unless `--force`) |

Report version numbers are incremented in SQL under a row lock
(`SELECT … FOR UPDATE`), never computed in JavaScript; the unique
`(report_id, version)` constraint is the final guard.

## 6. Data Distribution Across Consumers

| Consumer | Path to the data | Operations |
| --- | --- | --- |
| Web UI | REST API | Full CRUD, board reads |
| AI chat (`/api/ai/chat`) | In-process async store calls (`getItem`, `createItem`, `updateItem`) | Reads/writes epics, stories, tasks |
| MCP server | REST API over HTTP (proxy; never touches the database) | List/get projects; CRUD/status for epics, stories, tasks; comments |
| Event agent | MCP server → REST API | Same as MCP |

The AI chat is the only component that bypasses HTTP and calls the store
directly; it shares the Nitro process with the writer.

## 7. Data Quality and Integrity Rules

Enforced by the database:

- Every foreign key (products/applications/modules/components/epics/stories/
  tasks/sprints/projects/questions/results/reports); orphans are rejected.
- Cascade deletes for ownership chains and comments; `SET NULL` for optional
  structural/sprint references.
- Status, document type, sprint duration, and comment entity type enums.
- At most one active sprint (partial unique index).
- Unique `(report_id, version)` report snapshots.
- Comment target consistency (CHECK).
- Sprint date ordering and report version lower bound (CHECK).
- JSONB columns must contain JSON arrays (CHECK).

Enforced by the store (API behavior):

- Required fields per collection; required fields cannot be blanked on update.
- `description` ≤ 5000 characters (`shared/validation.ts`).
- Application `repositoryUrl` must be an `http(s)` URL.
- Sprint `startDate` must be a real `YYYY-MM-DD`; `endDate` is derived;
  activating a second sprint is rejected with 409; ended sprints reject new
  story assignments; a story cannot move directly between sprints; a story
  needs at least one task before it can be assigned.
- Report references must point at an existing result in the same project whose
  question matches; report snapshots are read-only through the API.
- Task traceability: an existing application is required for new/updated
  tasks, a module must belong to that application, a component to that module,
  and changing the application clears incompatible selections. A story with a
  legacy task lacking an application cannot leave `backlog`.
- `documentIds` must be an array of document UUIDs (links replaced in a
  transaction).
- Invalid UUIDs in route params return 404/empty rather than a database error.

Legacy data exceptions:

- 105 imported tasks have `application_id = NULL` (the pre-migration rows).
  New writes require an application, and the backlog guard protects stories
  containing these rows until they are backfilled.

## 8. Gaps and Evolution Candidates

| Gap | Candidate direction |
| --- | --- |
| No CI | Run the vitest suite (PGlite) and the Nuxt build on every change once a CI host exists |
| Backup automation | Schedule `pg_dump`; the importer and migrations are manual |
| Legacy task application nulls | Backfill through the UI/MCP as work continues |
| Report references stored as JSONB | Normalize into child tables if per-reference querying is needed |
| No pagination | List endpoints return full collections |
| Single-application-writer assumption | The database supports concurrent writers, but the app is still deployed as one Nitro process |