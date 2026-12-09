# Technology Architecture — Coronel Planner (Next)

> **Superseded** for persistence: planning data moved to PostgreSQL with
> Drizzle ORM. See `../current/technology-architecture.md` for the as-built
> design; the remaining planned technology changes are still future work.

TOGAF architecture domain: **Technology**. This document describes the
*planned changes* to the technology architecture; the as-built state remains in
`../current/technology-architecture.md`. Companion change documents in this
directory: `business-architecture.md`, `data-architecture.md`,
`application-architecture.md`.

Changes are keyed to the business changes (B1–B6) and data changes (D1–D6) in
the companion documents. The stack itself (Node, Nuxt 4/Nitro, Vue 3, JSON
file store, Anthropic SDK, MCP SDK) is **retained**; nothing in the planned
changes requires new runtime technology. The `zod` dependency gap from the
current document is already fixed (declared, exact-pinned at 4.6.7).

> **Added since this plan (2026-12-03):** the stack gained `mqtt 5.16.1`
> (exact pin) and an `eclipse-mosquitto:2` container for the event-driven
> agent — see `../current/technology-architecture.md`. T1 (tests) now has an
> additional target: the agent's loop/skills/subagent modules.

## 1. Change Summary

| # | Change | Driver |
| --- | --- | --- |
| T1 | Test suite — **partially realized**: vitest 5.1.2 with store, event-publisher and agent-skills suites (`tests/`, `npm test`), mandated for all components by AGENTS.md (TDD). Still open: API smoke tests and the MCP contract test | B5 — integrity rules (D1/D2) are only trustworthy if verified; also the prerequisite for refactoring confidence |
| T2 | CI pipeline running `npm test` and build on change | Same as T1 |
| T3 | Backup automation and restore procedure (operational) | B6 / D4 |
| T4 | Single-instance guard (lock file) | D4 — prevents the two-server lost-update failure mode |
| T5 | Defined production run mode — **realized via Docker** (multi-stage `Dockerfile` + `docker-compose.yml`, `restart: unless-stopped`, uid 1000, port 3100, `./data` bind mount); supersedes the systemd plan below | Ends the "long-lived dev instance" pattern; needed for stable port/URL contracts with MCP clients |
| T6 | Migration-safe startup | D3 — schema migrations must run (and back up) before serving |

## 2. Testing and CI (T1, T2)

| Layer | Tooling | Scope |
| --- | --- | --- |
| Store unit tests | Node's built-in test runner (`node --test`) against a temp `DATA_FILE` | Validation, cascade + pruning, migrations, atomic save, priority rules |
| API smoke tests | Same runner driving the Nitro handlers (or a booted preview server) | CRUD round-trips per collection, 400/404 paths, board shape |
| MCP contract test | Spawn `mcp/server.ts` over stdio against a test instance | initialize + tools/list + one create/get per entity |

Choices favor zero new heavyweight dependencies: `node --test` matches the
existing native-TS, low-overhead principles. Test data never touches the real
`data/db.json` — every test sets `DATA_FILE` to a temporary path.

CI: a minimal pipeline (host to be decided — the repo is not currently in a
git remote workflow) running `npm ci`, tests, and `npm run build` on every
change. Until a CI host exists, T2 degrades to a local `npm test` gate
documented in the README.

## 3. Backup, Restore, and Instance Safety (T3, T4, T6)

- **Snapshots (T3)**: implemented in the store per the data doc (temp-file +
  rename writes, bounded snapshot retention under `data/backups/`).
  Operationally: `data/backups/` is excluded from any sync/commit of the plan
  and its location is configurable via env var for off-box copies.
- **Restore procedure (T3)**: documented in `docs/user-manuals/troubleshooting.md` —
  stop the server, replace `db.json` with the chosen snapshot, restart.
  Verified once by a restore test in the suite.
- **Lock file (T4)**: the server writes a PID lock next to the data file on
  startup and refuses to boot if another live instance holds it. This closes
  the last-writer-wins hazard that today relies on operator discipline.
- **Migration-safe startup (T6)**: on boot, `load()` applies pending
  migrations (D3) only after taking a pre-migration snapshot; a failed
  migration aborts startup loudly (consistent with the existing
  fail-loud-never-empty principle) and leaves the snapshot intact.

## 4. Production Run Mode (T5 — realized via Docker)

Delivered as a multi-stage `Dockerfile` plus `docker-compose.yml` (see
`docs/user-manuals/config.md` for operations):

| Aspect | Realized |
| --- | --- |
| Build | `build` stage: `npm ci` + `nuxt build` → `.output`; `runtime` stage ships only the compiled output on `node:26-slim` |
| Run | `planner` compose service: `node .output/server/index.mjs` as uid 1000, `restart: unless-stopped` |
| Port | 3100 in image env and compose mapping, keeping MCP client configs valid |
| Environment | `.env` via compose `env_file`; `DATA_FILE=/data/db.json` |
| Data | `./data` bind-mounted to `/data`; the plan file stays the host's `data/db.json` with host ownership preserved |
| MCP clients | Unchanged: host-run `mcp/server.ts` reaches the container through the published port |
| Dev mode | `planner-dev` service behind the `dev` compose profile (hot reload, source bind mount); host `npm run dev` remains possible. Only one instance may run at a time — shared port and single-writer data file |

Still open from the original T5 scope: nothing — Docker superseded the systemd
plan. Out of scope remains unchanged: TLS, authentication, multi-instance
load handling; mandatory prerequisites if ever exposed beyond localhost.

## 5. Dependency and Environment Policy

- New dependencies require a driver in these documents; current plan adds
  **none** (test runner and process manager are platform-provided).
- Registry constraint carried over: packages published within roughly the last
  7 days may fail installs (`ETARGET`); pin known-good versions when adding
  any.
- Node version: document a minimum (the version range in active use, v26.x)
  in `package.json` `engines`, since native TS execution and `node --test`
  behavior are version-sensitive.

## 6. Sequencing and Acceptance

| Phase | Items | Acceptance |
| --- | --- | --- |
| 1 | ~~T1 (store tests against current behavior)~~ — **done** for store/events/skills (vitest, `tests/`); API smoke + MCP contract tests remain | Suite green against today's store; real data untouched by tests (temp `DATA_FILE`) |
| 2 | T3, T4, T6 (backup, lock, migration startup) — ships with data changes D3/D4 | Kill-and-restart, restore-from-snapshot, and double-start scenarios all pass in the suite |
| 3 | ~~T5 (production run mode)~~ — **done**: realized via Docker (see §4) | Container is the live instance on 3100; MCP client works unchanged against it |
| 4 | T2 (CI) once a host exists | Pipeline runs tests + build on every change |

Testing infrastructure (T1) deliberately comes first: every later phase
changes data-touching behavior, and the plan data is the user's live roadmap.
