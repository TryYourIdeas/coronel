# Data Architecture — Coronel Planner (Next)

> **Superseded** for persistence: the JSON store described here was replaced
> by PostgreSQL + Drizzle ORM. See `../current/data-architecture.md` for the
> as-built design.

TOGAF architecture domain: **Data**. This document describes the *planned
changes* to the data architecture; the as-built state remains in
`../current/data-architecture.md`. Companion change documents in this
directory: `business-architecture.md`, `application-architecture.md`,
`technology-architecture.md`.

Changes are keyed to the business changes (B1–B6) in
`business-architecture.md`.

## 1. Change Summary

| # | Change | Business driver | Storage principle affected |
| --- | --- | --- | --- |
| D1 | Server-side parent existence validation on create | B5 | Referential integrity by cascade → referential integrity by validation *and* cascade |
| D2 | Reference cleanup on delete (prune dangling refs) | B5 | New: deletes leave no stale references |
| D3 | Database schema version + migration path | B5, B6 | New: schema is versioned and evolvable |
| D4 | Automated snapshots and restore | B6 | Durability: from none to snapshot-per-save-window |
| D5 | Priority/ordering attribute on stories and tasks | B3 | Common record conventions extended |
| D6 | Document linkage metadata | B2 | Document/Story relationship strengthened |

## 2. Logical Model Changes

### 2.1 Attribute additions

| Entity | New attribute | Definition | Default for existing records |
| --- | --- | --- | --- |
| Story | `priority` | Ordering within the parent epic; concrete representation open (see §6) | `null` (unordered) |
| Task | `priority` | Ordering within the parent story; same representation | `null` |
| Document | `status` | Lifecycle of the artifact itself: `draft` \| `current` \| `outdated` | `current` |

No new collections are introduced. The board read model gains
`priorityOrder` in its story payloads (derived, not stored).

### 2.2 Relationship changes

- **Story → Application/Module/Component**: remains optional; becomes
  *validated* on write (D1) and *pruned* when the target is deleted (D2).
  Cascading select semantics (choosing an application clears module/component)
  move from UI-only behavior into the store's update rules, so MCP/AI writes
  behave the same.
- **Story ↔ Document (`documentIds`)**: remains N:N; entries validated against
  existing documents on write (D1) and removed when a document is deleted
  (D2).
- **Product**: creation via MCP (B1) introduces no model change — products
  already exist as a collection; only the write path gains a new client.

### 2.3 Integrity rules (target state)

Enforced in `server/utils/store.ts` for **all** clients:

1. Create with a parent reference fails (400) unless the parent exists.
2. Update that changes a parent or reference id fails unless the target exists.
3. Delete cascades ownership (as today) **and** prunes references:
   `Story.applicationId/moduleId/componentId` are nulled, `documentIds`
   entries removed.
4. `priority`, when present, conforms to the chosen representation.
5. Status values remain restricted to the lifecycle enum; `Document.status`
   uses its own enum.

Consequence: the MCP server's client-side parent-existence checks become
redundant and are removed (see `application-architecture.md`).

## 3. Physical Model and Storage Changes

The single-file JSON store with single-writer access is **retained** — it
matches the scale (one owner, local) and the low-overhead driver. Changes:

| Aspect | Current | Target |
| --- | --- | --- |
| Schema version | None | Top-level `meta: { version: <int> }`; `load()` runs sequential migrations for older versions before serving (D3) |
| Backups | None | Snapshot of the previous file state kept on save (e.g. `data/backups/db-<timestamp>.json`, bounded retention), written atomically via temp-file + rename (D4) |
| Write atomicity | Direct `writeFileSync` over the live file | Temp-file + rename so a crash mid-write cannot truncate the DB (D4) |
| Concurrency | Single in-process cache | Unchanged; single-writer principle stands. A lock file guarding "one server instance per data file" is added to prevent the two-instance lost-update case (D4) |

Rejected alternative: migrating to SQLite. Revisited only if data volume or a
genuine multi-writer requirement appears; nothing in B1–B6 requires it.

## 4. Data Lifecycle Changes

| Stage | Change |
| --- | --- |
| Create | Parent validated (D1); `priority` accepted and validated (D5) |
| Read | Board API returns priority-ordered stories/tasks (D5); no other read-shape changes |
| Update | Reference ids validated (D1); reference-pruning rules applied when cascade semantics change a parent link (D2) |
| Delete | Cascade + reference pruning in one operation (D2); snapshot taken before the destructive write (D4) |
| Migrate | **New stage**: on load, if `meta.version` < code version, apply migrations in order, save, then serve (D3) |

## 5. Consumer Distribution Changes

| Consumer | Change |
| --- | --- |
| Web UI | Sends/receives `priority` and `Document.status`; no direct store access (unchanged) |
| AI chat | May set `priority` through `update_entity` once validated server-side (D1 makes this safe); editable collections unchanged for now |
| MCP server | Gains `create_project` (B1) — a *new write path into `products`*, still via REST; drops its own parent-existence guard (D1 supersedes it) |

The single-writer principle is unchanged: `store.ts` behind the Nitro process
remains the only writer of `db.json`.

## 6. Open Design Decisions

| Decision | Options | Leaning |
| --- | --- | --- |
| `priority` representation (D5) | (a) integer rank within parent, (b) enum `low/medium/high/urgent`, (c) fractional ordering key | (c) or (a): supports board reordering; enum alone cannot express "next up" |
| Snapshot trigger and retention (D4) | Every save (dedup within a window) vs. before destructive ops only vs. scheduled | Before destructive ops + a time-bounded snapshot per session; retention ~10 snapshots |
| Migration mechanics (D3) | Code-embedded sequential migrations vs. external migration files | Code-embedded, keyed by `meta.version`; the schema is small |
| Roll-up storage (B4) | Store derived epic status vs. compute on read | Compute on read (board API) — no derived state persisted |

## 7. Transition

1. **D3 first** (add `meta.version` = 1 to the current shape) so every later
   change has a migration to hang from.
2. **D1 + D2** together (validation and pruning are two halves of integrity);
   migration backfills/prunes existing dangling records and reports what it
   fixed.
3. **D4** (atomic writes, snapshots, lock file).
4. **D5 + D6** (priority, document status) once the base is safe.

Every step ships with a backup taken before first run against an existing
`db.json` (see `technology-architecture.md` for the operational procedure),
and each migration must be idempotent against an already-migrated file.
