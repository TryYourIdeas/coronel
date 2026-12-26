# Configuration

## Environment variables

Variables live in `.env` at the repository root (see `.env.example`). The
Docker compose file passes them into the container automatically via
`env_file`; a host-run dev server (`npm run dev`) picks the same file up.

| Variable | Used by | Default | Purpose |
| --- | --- | --- | --- |
| `ANTHROPIC_API_KEY` (or `ANTHROPIC_AUTH_TOKEN`) | Nitro server | — (unset) | Enables the AI chat panel. Unset, the chat endpoint returns 503 with setup instructions. |
| `ANTHROPIC_BASE_URL` | Nitro server | provider default | Custom Anthropic-compatible endpoint (proxy/gateway). |
| `ANTHROPIC_MODEL` | Nitro server | `claude-sonnet-4-20250514` | Model used by the AI chat. |
| `DATABASE_URL` | Nitro server, migration/import scripts | — (required) | PostgreSQL connection for planning data and agent traces. `.env` is authoritative; compose passes it through. The bundled `postgres` service is used only when this URL points at it. |
| `PLANNER_BASE_URL` | MCP server, agent | `http://localhost:5000` | Base URL of the planner app. Set by compose for the agent (`http://planner:5000`). |
| `PORT` / `NITRO_HOST` | Nitro server | `5000` / `::` in the image (IPv4 and IPv6) | Listen port/interface inside the container; change only together with the compose port mapping. |
| `MQTT_URL` | Nitro server (publisher), agent (subscriber) | `mqtt://localhost:1883` | Mosquitto broker URL. Compose sets `mqtt://mosquitto:1883` for both. |
| `MAX_TOOL_STEPS` | agent | `12` | Cap on Anthropic tool-loop iterations per event run. |
| `MCP_SERVER_PATH` | agent | `<repo>/mcp/server.ts` | Path of the MCP server the agent spawns as a stdio child. |
| `SKILLS_DIR` | agent | `<repo>/agent/skills` | Directory scanned for `<name>/SKILL.md` skill folders. |
| `AGENTS_DIR` | agent | `<repo>/agent/agents` | Directory scanned for `<name>.afm.md` subagent definitions (Agent-Flavored Markdown). |

## Docker setup

The planner runs as the `planner` service in `docker-compose.yml`:

- **Image**: multi-stage `Dockerfile`; the `runtime` target runs the compiled
  `.output` server as uid 1000 (matching the host user, so writes keep host
  ownership).
- **Port**: published `5000:5000`. Set
  `PLANNER_BASE_URL` to `http://localhost:5000` in each host MCP client
  configuration.
- **Network**: the Compose network has IPv6 enabled. The containers can then
  connect to a database server that answers only on IPv6. Your machine must
  have IPv6 access to that server. If you change this setting, run
  `docker compose down` before you start the services again.
- **Data**: planning data and agent traces live in PostgreSQL at
  `DATABASE_URL`. A one-shot `migrate` service applies Drizzle migrations
  before the planner starts. The bundled `postgres` service is optional; it
  is used when `DATABASE_URL` points at `postgres:5432`.
- **Restart policy**: `unless-stopped` — the container is the live instance
  and comes back after reboots. Do not also run `npm run dev` on the host:
  both claim port 5000.

### Common operations

```bash
docker compose up -d --build        # (re)build and start the live instance
docker compose ps                   # status
docker compose logs -f planner      # follow logs
docker compose down                 # stop (data stays in PostgreSQL)
docker compose --profile dev up planner-dev   # hot-reload dev container
                                    # (stop the planner service first)
```

### First-time setup

1. Copy `.env.example` to `.env`, set `DATABASE_URL`, and fill in
   `ANTHROPIC_API_KEY` (and optionally `ANTHROPIC_BASE_URL` /
   `ANTHROPIC_MODEL`) to enable the AI chat.
2. Apply the schema (compose does this automatically via the `migrate`
   service): `npm run db:migrate`.
3. Import an existing `data/db.json` into an empty database:
   `npm run db:import -- --file data/db.json` (use `--dry-run` first).
4. `docker compose up -d --build`
5. Open `http://localhost:5000`.
6. For MCP clients, use the registration snippet from the README; it spawns
   `node mcp/server.ts` on the host with `PLANNER_BASE_URL=http://localhost:5000`.

### Backing up and restoring the plan data

Back up with `pg_dump "$DATABASE_URL" > planner.dump` and restore into an
empty database with `pg_restore --clean --if-exists -d "$DATABASE_URL"
planner.dump`. The old JSON seed file remains importable with
`npm run db:import -- --file data/db.json`; the importer refuses to overwrite
a non-empty database unless `--force` is passed.

## Event-driven agent

The stack runs an autonomous planning agent (`planner-agent` service) that
reacts to MQTT events published by the planner API whenever an epic, story or
task is created or updated (topic `planner/events/{collection}/{action}`).

- **Watch it work**: `docker compose logs -f planner-agent` — every run logs
  the event, each tool call, and the final decision.
- **Stop/start it**: `docker compose stop planner-agent` /
  `docker compose up -d planner-agent`. The planner works normally without it
  (events are fire-and-forget; a missing broker or agent never fails a write).
- **Broker**: the `mosquitto` service is published on `127.0.0.1:1884` on the
  host (port 1883 is taken by the host's own mosquitto); containers use
  `mqtt://mosquitto:1883` internally. You can observe events from the host
  with `mosquitto_sub -p 1884 -t 'planner/events/#' -v`.
- **Loop safety**: the agent ignores events with `source: "agent"` (writes it
  made itself through the MCP server, tagged via the `x-planner-source`
  header).

### Adding a skill

1. Create `agent/skills/<skill-name>/SKILL.md` with YAML frontmatter:

   ```markdown
   ---
   name: my-skill
   description: One line telling the agent when this skill matters
   ---

   Instructions the agent loads on demand...
   ```

2. Restart the agent: `docker compose up -d --build planner-agent`
   (skills are copied into the image) — or bind-mount your skills folder and
   set `SKILLS_DIR` for restart-only iteration.

No code changes are needed; the agent sees the skill name/description in its
system prompt and loads the body with its `load_skill` tool.

### Adding a subagent

Subagents are asynchronous workers the main agent delegates to with
`spawn_task`; each runs in an isolated context and returns only its final
result. Definitions follow the
[Agent-Flavored Markdown spec](https://wso2.github.io/agent-flavored-markdown/specification/)
and live in `agent/agents/<name>.afm.md`:

```markdown
---
spec_version: "0.4.0"
name: story-decomposer
description: One line telling the main agent when to delegate here
version: "1.0.0"
max_iterations: 8        # optional: overrides MAX_TOOL_STEPS for this subagent
model:
  name: "some-model"     # optional: must be served by your Anthropic-compatible endpoint
---

# Role

What this subagent is, one paragraph.

# Instructions

- How it should behave, its limits, and what to return.
```

Only the frontmatter (name, description, version, limits) is kept in memory;
the body is loaded from disk when the subagent is spawned. The main agent
sees the name/description list in its system prompt and targets one with
`spawn_task`'s `subagent` parameter (omitting it uses `general-purpose`).
Definitions are copied into the agent image, so after adding one run
`docker compose up -d --build planner-agent`.
