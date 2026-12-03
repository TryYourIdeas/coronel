# Nuxt Minimal Starter

Look at the [Nuxt documentation](https://nuxt.com/docs/getting-started/introduction) to learn more.

## Setup

Make sure to install dependencies:

```bash
# npm
npm install

# pnpm
pnpm install

# yarn
yarn install

# bun
bun install
```

## Development Server

Start the development server on `http://localhost:3100`:

```bash
# npm
npm run dev

# pnpm
pnpm dev

# yarn
yarn dev

# bun
bun run dev
```

## Docker

The planner runs in Docker as the live instance:

```bash
docker compose up -d --build   # production image, serves http://localhost:3100
docker compose logs -f planner
docker compose down
```

- The production image (`Dockerfile`, `runtime` target) runs the compiled
  `.output` server as uid 1000 on port 3100 with `restart: unless-stopped`.
- `./data` is bind-mounted to `/data` and the server uses
  `DATA_FILE=/data/db.json`, so the plan file stays the same
  `data/db.json` on the host.
- Variables from `.env` (`ANTHROPIC_API_KEY`, `ANTHROPIC_BASE_URL`,
  `ANTHROPIC_MODEL`) are passed into the container via `env_file`.
- For hot-reload development in a container, stop the production service
  first (both claim port 3100 and the same data file — never run them
  together), then:

  ```bash
  docker compose --profile dev up planner-dev
  ```

- The MCP server is *not* containerized: it keeps running on the host
  (`node mcp/server.ts`) and reaches the app through the published port, so
  the client configuration below needs no changes.

## Event-driven agent

The compose stack includes an autonomous planning agent (`agent/`) and a
Mosquitto broker:

- The planner API publishes an MQTT event whenever an **epic, story or task**
  is created or updated: topic `planner/events/{collection}/{action}`, JSON
  payload `{collection, action, id, at, source, entity, changes?}`. Deletes
  are not published. Publishing is fire-and-forget — a down broker never
  fails a planner write.
- `planner-agent` subscribes to `planner/events/#` and runs one Anthropic
  Messages tool-loop per event (serialized, one run at a time). It acts on
  the plan through the MCP server (spawned as a stdio child inside the
  container), following markdown skills in `agent/skills/<name>/SKILL.md`
  loaded on demand with its `load_skill` tool.
- **Loop protection**: writes made through MCP carry `x-planner-source:
  agent`, so events caused by the agent itself have `source: "agent"` and are
  skipped.
- **Subagents**: the agent can delegate self-contained work with
  `spawn_task`; the subagent runs asynchronously in an isolated context and
  only its final result is retrievable via `get_task_result`.
- **Skills**: add `agent/skills/<name>/SKILL.md` (YAML frontmatter with
  `name` and `description`) and restart `planner-agent` — no code changes.
  The built-in skills are `planner-conventions` (domain rules and when to
  act or stay out of the way), `decompose-epics` (how to break an epic
  into stories), and `decompose-stories` (how to break a story into tasks).
- The broker is published on host port `127.0.0.1:1884` (the host's own
  mosquitto service occupies 1883); containers use the internal
  `mqtt://mosquitto:1883`.

Agent environment: `ANTHROPIC_*` (from `.env`), `MQTT_URL`,
`PLANNER_BASE_URL`, optional `MAX_TOOL_STEPS` (default 12).

## Production

Build the application for production:

```bash
# npm
npm run build

# pnpm
pnpm build

# yarn
yarn build

# bun
bun run build
```

Locally preview production build:

```bash
# npm
npm run preview

# pnpm
pnpm preview

# yarn
yarn preview

# bun
bun run preview
```

Check out the [deployment documentation](https://nuxt.com/docs/getting-started/deployment) for more information.

## MCP server

`mcp/server.ts` exposes the plan to MCP clients over stdio. It proxies the Nitro
REST API rather than touching `data/db.json` itself, so the app must be running
and there is a single writer to the data file.

Tools: `list_projects`, `get_project`, `list_epics`, `get_epic`,
`create_epic`, `update_epic`, `set_epic_status`, `list_stories`, `get_story`,
`create_story`, `update_story`, `set_story_status`, `list_tasks`, `get_task`,
`create_task`, `update_task`, `set_task_status`. Statuses are `backlog`,
`todo`, `in_progress`, `finished`, `done`, `cancelled`. Projects have no
status of their own and cannot be created through MCP. The `create_*` tools
verify the parent exists first, because the REST API accepts dangling parent
ids. Every request the MCP server sends carries `x-planner-source: agent`,
which the planner tags onto its MQTT events so the event-driven agent below
ignores agent-caused changes instead of looping on them.

Client configuration:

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

The dev server port is pinned to 3100 in `nuxt.config.ts` so the above stays
valid. `PLANNER_BASE_URL` defaults to `http://localhost:3000`, so keep the two
in sync if you change the port. Run the server by hand with `npm run mcp`.
