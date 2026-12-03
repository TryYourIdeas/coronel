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
| `DATA_FILE` | Nitro server | `<cwd>/data/db.json` (host), `/data/db.json` (container) | Location of the plan database. Set by `docker-compose.yml`; only override for host runs with a non-standard location. |
| `PLANNER_BASE_URL` | MCP server, agent | `http://localhost:3000` | Base URL of the planner app. **Must be set to `http://localhost:3100`** in this environment (the app's port is pinned to 3100). Set by compose for the agent (`http://planner:3100`). |
| `PORT` / `NITRO_HOST` | Nitro server | `3100` / `0.0.0.0` in the image | Listen port/interface inside the container; change only together with the compose port mapping. |
| `MQTT_URL` | Nitro server (publisher), agent (subscriber) | `mqtt://localhost:1883` | Mosquitto broker URL. Compose sets `mqtt://mosquitto:1883` for both. |
| `MAX_TOOL_STEPS` | agent | `12` | Cap on Anthropic tool-loop iterations per event run. |
| `MCP_SERVER_PATH` | agent | `<repo>/mcp/server.ts` | Path of the MCP server the agent spawns as a stdio child. |
| `SKILLS_DIR` | agent | `<repo>/agent/skills` | Directory scanned for `<name>/SKILL.md` skill folders. |

## Docker setup

The planner runs as the `planner` service in `docker-compose.yml`:

- **Image**: multi-stage `Dockerfile`; the `runtime` target runs the compiled
  `.output` server as uid 1000 (matching the host user, so writes keep host
  ownership).
- **Port**: published `3100:3100`. The host MCP client config
  (`.qwen/settings.local.json`) points at `http://localhost:3100` and needs no
  changes.
- **Data**: `./data` is bind-mounted to `/data`; the plan file remains the
  familiar `data/db.json` on the host and can be backed up from there.
- **Restart policy**: `unless-stopped` — the container is the live instance
  and comes back after reboots. Do not also run `npm run dev` on the host:
  port 3100 and the single-writer data file allow only one instance.

### Common operations

```bash
docker compose up -d --build        # (re)build and start the live instance
docker compose ps                   # status
docker compose logs -f planner      # follow logs
docker compose down                 # stop (data stays in ./data)
docker compose --profile dev up planner-dev   # hot-reload dev container
                                    # (stop the planner service first)
```

### First-time setup

1. Copy `.env.example` to `.env` and fill in `ANTHROPIC_API_KEY` (and
   optionally `ANTHROPIC_BASE_URL` / `ANTHROPIC_MODEL`) to enable the AI chat.
2. `docker compose up -d --build`
3. Open `http://localhost:3100`.
4. For MCP clients, use the registration snippet from the README; it spawns
   `node mcp/server.ts` on the host with `PLANNER_BASE_URL=http://localhost:3100`.

### Restoring the plan data

Stop the container (`docker compose down`), replace `data/db.json` with the
backup, and start it again (`docker compose up -d`). Take a copy of the
current file before replacing it.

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
