# Technology Architecture — Coronel Planner (Current)

TOGAF architecture domain: **Technology**. Companion documents in this
directory: `business-architecture.md`, `data-architecture.md`,
`application-architecture.md`.

## 1. Purpose and Scope

This document describes the current technology architecture of Coronel
Planner: the runtime platform, framework and library stack, process topology,
environment configuration, and operational constraints. Component
responsibilities and interfaces are covered in
`application-architecture.md`; persistence in `data-architecture.md`.

## 2. Technology Principles

| Principle | Rationale |
| --- | --- |
| Local-first, one owner | The tool serves one owner. PostgreSQL is required for planning data and traces; the rest of the stack stays local and containerized. |
| One framework end to end | Nuxt provides both the Vue frontend and the Nitro API server in a single codebase and process. |
| Native TypeScript execution | Node runs `.ts` files directly (type stripping), so the MCP server needs no build step or loader. |
| Pinned integration points | Ports and URLs that external configs hard-code are pinned in source, not left to defaults. |

## 3. Platform and Runtime

| Layer | Technology | Notes |
| --- | --- | --- |
| Host OS | Linux (dev machine) | No production deployment target defined yet |
| Runtime | Node.js (v26.x on the dev machine) | Runs both the Nuxt/Nitro server and the MCP server; executes TypeScript natively |
| Web framework | Nuxt 4 (`nuxt ^4.7.0`) | App code in `app/`, server code in `server/`, shared types in `shared/` |
| UI framework | Vue 3 (`vue ^3.5.46`), vue-router `5.5.1` | File-based routing under `app/pages/` |
| API server | Nitro (bundled with Nuxt) | Handlers in `server/api/`, utilities in `server/utils/` |
| Persistence | PostgreSQL; Drizzle ORM `0.45.4` over `pg 8.23.1` | Planning tables in `server/db/schema.ts`; versioned migrations in `drizzle/`; connection from `DATABASE_URL` |
| Trace database | Same PostgreSQL database | `traces`/`messages` tables accessed by `server/utils/tracedb.ts`; created lazily, independent of the Drizzle schema; best-effort |
| Containerization | Docker Engine 29.10.1, `node:26-slim` base | Multi-stage `Dockerfile` (`build` and `runtime` targets); `docker-compose.yml` with a production service and a `dev`-profile hot-reload service |
| AI provider SDK | `@anthropic-ai/sdk ^1.14.0` | Server-side only (`server/utils/ai.ts`) |
| Agent protocol SDK | `@modelcontextprotocol/sdk ^1.32.2` | MCP server over stdio transport; the event agent uses the same SDK as an MCP **client** |
| Message broker | `eclipse-mosquitto:2` container; `mqtt 5.16.1` (exact pin) clients | Planning events: Nitro publisher (`server/utils/events.ts`) → broker → agent subscriber |
| Event agent runtime | Node.js (native TS), `agent/` plain TypeScript modules | Anthropic tool-loop per MQTT event; spawns `mcp/server.ts` as a stdio child |
| Validation (MCP) | `zod 4.6.7` (exact pin) | Imported by `mcp/server.ts`; declared as a direct dependency, deduped with the copies required by the Anthropic and MCP SDKs |

## 4. Process Topology

Two processes at runtime — the planner app in a Docker container, the MCP
server on the host:

| Process | Started by | Listens on | Lifecycle |
| --- | --- | --- | --- |
| Migration job, container `coronel-planner-migrate-1` | `docker compose up` (one-shot) | none | `npm run db:migrate`; applies Drizzle migrations and exits; the planner waits for success |
| Nuxt app (frontend + Nitro API), container `coronel-planner-planner-1` | `docker compose up -d` (production image: compiled `.output` server, uid 1000) — or `docker compose --profile dev up planner-dev` / host `npm run dev` for development | HTTP port **3100**, published from the container (port pinned in `nuxt.config.ts` and in the image env) | `restart: unless-stopped`; must be running for any data access |
| MCP server | The MCP client (stdio), or `npm run mcp` for manual runs — on the **host**, not containerized | stdio (no port) | Spawned per client session; proxies HTTP to `PLANNER_BASE_URL` (port 3100) |
| Mosquitto broker, container `mosquitto` | `docker compose up -d` | 1883 internal; published on host `127.0.0.1:1884` (host's own systemd mosquitto occupies 1883) | `restart: unless-stopped`; persistence in the `mosquitto-data` volume |
| Event agent, container `planner-agent` | `docker compose up -d` (`agent/Dockerfile`) | none (MQTT + stdio child only) | `restart: unless-stopped`; `node agent/index.ts` on Node 26 native TS; `./agent/agents` bind-mounted read-only and rescanned per event, so runtime agent edits apply without restart |
| PostgreSQL, container `postgres` | `docker compose up -d` | 5432 internal only (not published) | Shared planning + trace store when `DATABASE_URL` points at it; `restart: unless-stopped`; data in the `postgres-data` volume |

```
MCP client ──stdio──► mcp/server.ts (host) ──HTTP :3100──► planner container ──► DATABASE_URL (PostgreSQL)
Browser ─────────────HTTP :3100───────────────────────────────▲
                                       Anthropic API (outbound HTTPS) ──┘ (server-side)
```

Planning data and traces are stored in PostgreSQL at `DATABASE_URL`; `.env`
is authoritative and compose passes it through. A one-shot `migrate` service
applies the Drizzle migrations before the planner starts. The production and
dev compose services both claim port 3100, so only one instance runs at a
time. Anthropic credentials come from the repo `.env` via compose `env_file`.

The dev port is pinned to 3100 because the MCP client configuration hard-codes
it and port 3000 is occupied by another application on the host. If the port
changes, `PLANNER_BASE_URL` in every MCP client config must change with it.
## 5. Environment Configuration

| Variable | Process | Default | Purpose |
| --- | --- | --- | --- |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN` | Nuxt server | — (unset) | Enables the AI chat; unset returns HTTP 503 with setup instructions |
| `ANTHROPIC_BASE_URL` | Nuxt server | provider default | Proxy/gateway for Anthropic-compatible endpoints |
| `ANTHROPIC_MODEL` | Nuxt server | `claude-sonnet-4-20250514` | Model used by the AI chat tool loop |
| `PLANNER_BASE_URL` | MCP server, event agent | `http://localhost:3000` | Base URL of the Nuxt app; **must** be set to `http://localhost:3100` in this environment since the default does not match the pinned dev port. Compose sets `http://planner:3100` for the agent |
| `MQTT_URL` | Nuxt server (publisher), event agent (subscriber) | `mqtt://localhost:1883` | Mosquitto broker URL; compose sets `mqtt://mosquitto:1883` |
| `DATABASE_URL` | Nuxt server, migration/import scripts | — (required) | PostgreSQL connection for planning data and traces; `.env` is authoritative and compose passes it through |
| `MAX_TOOL_STEPS` | Event agent | `12` | Anthropic tool-loop iteration cap per event run |

Client-side MCP registration (per `README.md`):

```json
{
  "mcpServers": {
    "coronel-planner": {
      "command": "node",
      "args": ["/absolute/path/to/coronel-planner/mcp/server.ts"],
      "env": { "PLANNER_BASE_URL": "http://localhost:3100" }
    }
  }
}
```

## 6. Build and Delivery

| Concern | Current state |
| --- | --- |
| Dependency management | npm (`package-lock.json` committed); private package, no publishing |
| Scripts | `dev`, `build`, `preview`, `generate`, `mcp` (`node mcp/server.ts`), `db:generate`, `db:check`, `db:migrate`, `db:import`, `postinstall` (`nuxt prepare`) |
| Type sharing | `shared/types.ts` compiles into both frontend and server; the MCP server defines its own contracts instead |
| Tests | vitest 5.1.2 (exact pin), `npm test` / `npm run test:watch`; the store schemas run against in-process PGlite with the real migrations, alongside schema/cascade, importer, event, and agent suites. AGENTS.md mandates unit tests for all components and TDD |
| CI/CD | None yet |
| Production deployment | Docker Compose: the `planner` service (compiled `.output` under `node`, uid 1000, port 3100, `restart: unless-stopped`) is the live instance; host dev servers and the `planner-dev` profile service are for development only |

## 7. Security Technology Posture

Deliberately minimal, matching the single-user local trust model (see
`business-architecture.md` §8):

- No authentication or authorization on any HTTP endpoint; the API is expected
  to be reachable only from localhost.
- No TLS termination (plain HTTP on the dev port).
- The Anthropic API key lives only in the server environment; it is never sent
  to the browser.
- Input hardening is at the data layer (field allow-lists, required fields,
  status enum) rather than an edge security layer.

If the app is ever exposed beyond localhost, authentication and TLS become
mandatory prerequisites.

## 8. Operational Constraints and Known Issues

| Constraint/Issue | Impact | Mitigation today |
| --- | --- | --- |
| Nuxt dev-server lock and port squatters on the host | A stale process can hold port 3100 or the lock file | Kill the stale process before restarting; port pinned in config |
| Migrations are explicit | A missing schema returns 503 until migrations run | Compose gates the planner on the one-shot `migrate` service; host runs use `npm run db:migrate` |
| Backups/import are operational tasks | No scheduled backup | `pg_dump`/`pg_restore` and `npm run db:import` are documented in the config manual |
| MCP server requires the app to be running | Tool calls fail otherwise | Actionable error message telling the user to start the app |
| `PLANNER_BASE_URL` default (3000) ≠ pinned dev port (3100) | Silent connection failure if env var omitted | Documented in README; must be set in client config |

## 9. Gaps and Evolution Candidates

| Gap | Candidate direction |
| --- | --- |
| No CI | Run the vitest suite and build on every change via a pipeline once a CI host exists |
| Test coverage is partial | Store, events, and skills loader are covered; API handlers, AI util, MCP tools, and the agent loop/tasks modules are not yet |
| No backup automation for PostgreSQL | Schedule `pg_dump` once a CI/host job exists |
| Two schema definitions (shared types vs. MCP contracts) | Generate MCP schemas from `shared/types.ts` |
