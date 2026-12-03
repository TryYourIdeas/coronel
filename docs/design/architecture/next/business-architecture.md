# Business Architecture — Coronel Planner (Next)

TOGAF architecture domain: **Business**. This document describes the *planned
changes* to the business architecture; the as-built state remains in
`../current/business-architecture.md`. Companion change documents in this
directory: `data-architecture.md`, `application-architecture.md`,
`technology-architecture.md`.

All roadmap epics for Coronel Planner are delivered (`done`), so the changes
below consolidate the gaps and evolution candidates identified in the current
architecture documents. Each change lists its business motivation; none is
committed work until promoted into the roadmap as epics/stories.

> **Realized ahead of this plan (2026-12-03):** an event-driven autonomous
> planning agent is now as-built — capability **C12** in
> `../current/business-architecture.md`. It partially delivers B1's spirit
> (agents acting on the plan) but does **not** include MCP product creation;
> B1's guard (explicit human product bootstrap) remains open. Its loop-safety
> governance (self-caused events tagged and skipped) is described in the
> current docs' governance section.

## 1. Change Summary

| # | Change | Capabilities affected | Motivation (business driver) |
| --- | --- | --- | --- |
| B1 | AI agents can bootstrap a new product plan | C1, C8 | An assistant onboarding a new codebase today must ask the human to create the product in the UI first — a break in the AI-native planning driver |
| B2 | Document-driven traceability becomes a real workflow | C6, C3 | The traceability driver is only partially met: documents exist as records but are not woven into planning |
| B3 | Explicit prioritization | C3, C4, C5 | The owner currently prioritizes implicitly via status; agents and boards cannot distinguish "next" from "someday" within `backlog`/`todo` |
| B4 | Progress roll-up becomes trustworthy | C4, C5 | Epic status is hand-maintained and can drift from its stories/tasks, weakening the review-progress stage of the value stream |
| B5 | Data integrity is guaranteed by the system, not by client discipline | all | Dangling parents and stale references can silently corrupt the plan — the single source of truth driver depends on integrity the REST API does not currently enforce |
| B6 | The plan is protected against loss | all | The data file is fragile and irreplaceable (it *is* the roadmap); low operational overhead must not mean no safety net |

## 2. Updated Capability Map (delta)

| Capability | Current | Target | Change |
| --- | --- | --- | --- |
| C1 Product portfolio management | Operational; products cannot be created via MCP | Operational; agents can create products with guarded validation | B1 |
| C3 Work decomposition | Operational | Stories/tasks carry an explicit priority/order within their parent | B3 |
| C4 Work status management | Statuses maintained explicitly at every level | Task/story progress optionally rolls up to parent status (derived or prompted, never silently overwritten) | B4 |
| C5 Progress visualization | Board shows task counts | Board respects priority ordering; epic cards show derived roll-up state | B3, B4 |
| C6 Document management | Data model present; minimal workflow | Documents are first-class in product and story workflows: linked at story creation, surfaced on boards, type-filtered | B2 |
| C10 Plan integrity assurance (**new**) | Implicit, client-side | The system rejects dangling parents and cleans stale references; integrity holds for every client (UI, AI chat, MCP) | B5 |
| C11 Plan protection (**new**) | None | Automated snapshots/backups of the plan with a documented restore procedure | B6 |

## 3. Updated Value Stream (delta)

The primary value stream **Capture idea → Structure product → Plan work →
Execute & update → Review progress** gains:

- **Capture idea**: AI assistants can perform the capture end-to-end (B1). The
  guard: product creation via MCP requires an explicit name and returns the
  created product for the human to confirm in the UI.
- **Plan work**: stories/tasks are ordered by priority within their parent, so
  "plan work" produces a sequence, not just a set (B3). Documents (spec,
  design, plan) are linked during decomposition, making traceability part of
  planning rather than an afterthought (B2).
- **Execute & update**: status changes at task level can propagate upward as
  suggestions/derivations (B4); every mutation is integrity-checked
  server-side regardless of client (B5).
- **Review progress**: boards present priority-ordered, roll-up-consistent
  views (B3, B4).

A new supporting process appears: **Protect plan** — snapshot on change,
restore on demand (B6) — owned by the system, invoked by the owner.

Status lifecycle semantics are unchanged:
`backlog → todo → in_progress → finished → done`, with `cancelled` terminal.
Roll-up (B4) may only *suggest or derive* parent statuses; the lifecycle itself
does not change.

## 4. Actors and Governance (delta)

- The **AI assistant (MCP client)** actor gains product-creation authority
  (B1), keeping its existing boundary otherwise. Trust model remains
  single-owner, no authentication; the compensating control is that all
  integrity rules move server-side (B5).
- Governance additions:
  - **Integrity is a system invariant**: no client can create orphaned or
    dangling records (B5).
  - **The plan is never more than one snapshot old**: automated backups with a
    tested restore path (B6).
  - **Derived state is marked as derived**: roll-ups must be distinguishable
    from owner-set statuses (B4).

## 5. Out of Scope (unchanged)

Multi-user collaboration, authentication/authorization, scheduling/dates,
estimation, and reporting beyond boards remain out of scope. B3 (priority) is
explicitly ordering, not scheduling.

## 6. Transition and Sequencing

| Phase | Changes | Rationale |
| --- | --- | --- |
| 1 | B5, B6 | Integrity and protection are prerequisites for safely extending agent authority |
| 2 | B1, B4 | Agent product bootstrap and roll-up build on server-side validation |
| 3 | B3, B2 | Priority and document workflows are additive UX/data changes on a stable base |

Business acceptance for each phase: the owner can demonstrate the affected
value-stream stage end-to-end, including via an MCP client where relevant.

## 7. Open Questions

- Roll-up (B4): derive epic status automatically, or only surface a
  "children suggest X" hint? Automatic derivation risks overriding deliberate
  human choices.
- Priority (B3): numeric rank, small enum (`low/medium/high/urgent`), or
  ordered position within parent? Affects data and application design.
- Backups (B6): snapshot-on-save vs. scheduled; retention policy; stored where
  (alongside `data/`, outside the repo working tree)?
