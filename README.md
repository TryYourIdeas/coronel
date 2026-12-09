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

## Database

Planning data and agent traces are stored in PostgreSQL. Set `DATABASE_URL`
in `.env` (see `.env.example`), then apply the schema and import the legacy
JSON seed once:

```bash
npm run db:migrate                           # apply Drizzle migrations
npm run db:import -- --file data/db.json --dry-run
npm run db:import -- --file data/db.json     # import the legacy JSON seed
```

The importer validates the whole file first and refuses a non-empty database
unless `--force` is passed. `data/db.json` is no longer read at runtime.

## Docker

The planner runs in Docker as the live instance:

```bash
docker compose up -d --build   # production image, serves http://localhost:3100
docker compose logs -f planner
docker compose down
```

- The production image (`Dockerfile`, `runtime` target) runs the compiled
  `.output` server as uid 1000 on port 3100 with `restart: unless-stopped`.
- Planning data and agent traces live in PostgreSQL at `DATABASE_URL` from
  `.env`. A one-shot `migrate` compose service applies Drizzle migrations
  before the planner starts; the bundled `postgres` service is optional and
  is used only when `DATABASE_URL` points at it.
- Variables from `.env` (`DATABASE_URL`, `ANTHROPIC_API_KEY`,
  `ANTHROPIC_BASE_URL`, `ANTHROPIC_MODEL`) are passed into the container via
  `env_file`.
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
  only its final result is retrievable via `get_task_result`. Subagents are
  defined as [Agent-Flavored Markdown](https://wso2.github.io/agent-flavored-markdown/specification/)
  files in `agent/agents/<name>.afm.md` (YAML frontmatter with `name`,
  `description`, optional `version`, `max_iterations`, `model.name`; body
  with `# Role` and `# Instructions`). Only the frontmatter is held in
  memory — the main agent sees the name/description index in its system
  prompt and the body is loaded from disk when the subagent is spawned.
  `spawn_task` accepts an optional `subagent` name and defaults to
  `general-purpose`. Add a definition and restart `planner-agent`; no code
  changes needed.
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

## Agent traces

Every agent run (event agent, subagents, and the UI AI chat) is persisted to
PostgreSQL for later review:

- The PostgreSQL database at `DATABASE_URL` stores a `traces` table (one row
  per run) and a `messages` table (ordered: initial message, agent messages,
  tool calls, tool responses, end-turn message) alongside the planning
  tables. The Nitro server is the only application writer; agents post traces
  through `POST/PATCH /api/traces*`.
- Trace persistence is best-effort: if PostgreSQL is down, agent runs and
  planner writes continue normally and failures are logged.
- Review traces in the UI under **Traces** (`/traces`): the list shows each
  run's initial message, agent, status and total tokens (newest first);
  selecting one shows the full message sequence with tool call/result
  payloads expandable.
- Traces record per-message token usage when the model provides it,
  aggregated run totals (input/output/total tokens, model calls), and the
  model's reasoning (`thinking`) blocks as distinct `reasoning` messages.
  Older runs without this data show it as unavailable.

## Agents area

The **Agents** nav entry (`/agents`) lists every agent available in the
system — all AFM agent definitions from `agent/agents/`, including the event
agent and the UI chat assistant themselves — with name, description, version
and icon, plus live search and loading/empty/error states. Data comes from
`GET /api/agents` (bounded by `limit`, default 100), served by the Nitro
server, which reads the same AFM files the runtimes use.

AFM agent definitions are editable at runtime from the UI:

- The **event agent ships as `agent/agents/event-agent.afm.md`** and the
  **UI chat assistant as `agent/agents/ai-chat.afm.md`**; both are
  edited/exported/imported like any other definition. The event-agent process
  rereads its definition per event (honouring `max_iterations`/`model.name`);
  the chat rebuilds its system prompt from the file on every request. If a
  file is deleted or unparsable, an embedded default prompt is used and
  everything keeps running (event agent logs `prompt source: built-in
  default`).

- **Add Agent** opens a specification form (structured fields + raw
  Agent-Flavored Markdown tab) following the
  [AFM spec](https://wso2.github.io/agent-flavored-markdown/specification/);
  required-field and format validation is shared between the form and the
  server (`shared/afm-form.ts`), so invalid specs are blocked inline and
  rejected with field-level errors.
- **Edit** opens the same form pre-populated; saves persist (renaming the
  file when the agent name changes) and cancel discards, with an
  unsaved-changes warning when leaving a dirty form.
- **Import agent** accepts an `.afm.md` file, validates it before anything
  is written, and lists the agent on success; invalid imports are rejected
  with a clear message and change nothing.
- **Export** downloads the agent's definition as `<name>.afm.md`, lossless
  enough to re-import.
- `agent/agents/` is bind-mounted into the planner (read-write) and the
  event agent (read-only) containers; the event agent rescans definitions
  per event, so new and edited agents take effect **without a restart**.
- REST surface: `POST /api/agents`, `POST /api/agents/import`,
  `GET/PUT /api/agents/{id}` (body: `{ raw }` — the full AFM document).
  Built-in agents are read-only.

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
REST API rather than touching the database itself, so the app must be running
and the Nitro server remains the only application writer.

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
