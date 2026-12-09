<p align="center">
  <img src="https://matrix.org/images/matrix-logo-white.svg" alt="Matrix" width="80" />
  <br/>
  <strong>synapse-mcp-server</strong>
  <br/>
  A <a href="https://modelcontextprotocol.io">Model Context Protocol</a> server for <a href="https://element-hq.github.io/synapse">Matrix Synapse</a>
</p>

<p align="center">
  <a href="#installation"><img alt="npm" src="https://img.shields.io/badge/node-%3E%3D18-brightgreen" /></a>
  <a href="#license"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg" /></a>
  <a href="#tools"><img alt="43 tools" src="https://img.shields.io/badge/MCP%20tools-43-purple" /></a>
  <a href="https://spec.matrix.org/v1.13/client-server-api/"><img alt="Matrix CS API" src="https://img.shields.io/badge/Matrix%20CS%20API-v1.13-black" /></a>
</p>

---

Give AI assistants — Claude, OpenCode, Cursor, VS Code Copilot, or any MCP-compatible client — the ability to **read and send messages, manage rooms, search users, and more** on a Matrix homeserver through the standard [Client-Server API](https://spec.matrix.org/v1.13/client-server-api/).

## ✨ Highlights

- 🔧 **43 tools** covering rooms, messages, threads, users, presence, sync & notifications
- 🌐 **Dual transport** — Streamable HTTP for remote deployment, stdio for local dev
- 🐳 **Docker-ready** — Dockerfile + Compose with health checks
- 🔒 **Bearer auth** — optional token-based protection for the HTTP endpoint
- ⚡ **Zero dependencies on Matrix SDKs** — lightweight, direct HTTP calls to the Synapse API
- 📦 **TypeScript** — fully typed, built with the official `@modelcontextprotocol/sdk`

## Tools

### 🏠 Rooms — 22 tools

| Tool | Description |
|------|-------------|
| `list_joined_rooms` | List all rooms the user has joined |
| `get_room_state` | Get full state of a room (name, topic, members, power levels…) |
| `get_room_state_event` | Get a specific state event by type and state key |
| `get_event` | Get a single event by ID |
| `get_room_members` | List members with optional membership filter |
| `get_room_summary` | Human-readable summary: name, topic, member count, avatar |
| `create_room` | Create a room with preset, invites, alias, topic |
| `join_room` | Join by room ID or alias |
| `leave_room` | Leave a room |
| `forget_room` | Forget a room (stop it appearing in sync) |
| `invite_user` | Invite a user to a room |
| `kick_user` | Kick a user from a room |
| `ban_user` | Ban a user from a room |
| `unban_user` | Unban a user |
| `set_room_name` | Set the room name |
| `set_room_topic` | Set the room topic |
| `resolve_room_alias` | Resolve `#alias:server` → room ID |
| `get_room_aliases` | List all local aliases for a room |
| `create_room_alias` | Create a room alias mapping |
| `delete_room_alias` | Delete a room alias |
| `list_public_rooms` | Browse the public room directory with search |
| `get_space_hierarchy` | Traverse the space tree (child rooms) |

### 💬 Messages — 13 tools

| Tool | Description |
|------|-------------|
| `send_message` | Send a text message (supports HTML formatting) |
| `send_notice` | Send a bot notice (not highlighted) |
| `send_reply` | Reply to a specific message |
| `send_reaction` | React with an emoji |
| `get_messages` | Read message history with pagination |
| `get_event_context` | Get surrounding messages for context |
| `redact_event` | Redact (delete) an event |
| `search_messages` | Full-text search across rooms |
| `get_relations` | Get reactions, threads, edits for an event |
| `get_threads` | List thread roots in a room |
| `send_read_receipt` | Mark messages as read (public or private) |
| `set_read_marker` | Set the read marker position |
| `set_typing` | Send a typing indicator |

### 👤 Users — 6 tools

| Tool | Description |
|------|-------------|
| `whoami` | Get the authenticated user's ID and device info |
| `get_profile` | Get a user's display name and avatar |
| `set_display_name` | Set your display name |
| `search_users` | Search the user directory |
| `get_presence` | Get a user's online/offline status |
| `set_presence` | Set your presence and status message |

### 🔄 Sync — 2 tools

| Tool | Description |
|------|-------------|
| `sync` | Incremental sync — new messages, invites, state changes |
| `get_notifications` | Recent notifications with pagination |

## Installation

### From source

```bash
git clone https://github.com/YOUR_USERNAME/synapse-mcp-server.git
cd synapse-mcp-server
npm install
npm run build
```

### With Docker

```bash
docker build -t synapse-mcp-server .
```

## Quick Start

### 1. Get a Matrix access token

```bash
curl -s -X POST https://your-homeserver/_matrix/client/v3/login \
  -H "Content-Type: application/json" \
  -d '{
    "type": "m.login.password",
    "identifier": { "type": "m.id.user", "user": "YOUR_USER" },
    "password": "YOUR_PASSWORD"
  }' | jq .access_token
```

### 2. Run the server

**HTTP mode** (remote deployment):

```bash
MCP_TRANSPORT=http \
MATRIX_HOMESERVER_URL=https://your-homeserver \
MATRIX_ACCESS_TOKEN=syt_... \
MCP_AUTH_TOKEN=your-secret-token \
node dist/index.js
```

**stdio mode** (local development):

```bash
MATRIX_HOMESERVER_URL=https://your-homeserver \
MATRIX_ACCESS_TOKEN=syt_... \
node dist/index.js
```

### 3. Connect your MCP client

<details>
<summary><strong>Claude Desktop / Cursor / VS Code — remote HTTP</strong></summary>

```json
{
  "mcpServers": {
    "matrix": {
      "type": "streamable-http",
      "url": "https://your-server/mcp",
      "headers": {
        "Authorization": "Bearer your-secret-token"
      }
    }
  }
}
```

</details>

<details>
<summary><strong>Claude Desktop / Cursor / VS Code — local stdio</strong></summary>

```json
{
  "mcpServers": {
    "matrix": {
      "command": "node",
      "args": ["/path/to/synapse-mcp-server/dist/index.js"],
      "env": {
        "MATRIX_HOMESERVER_URL": "https://your-homeserver",
        "MATRIX_ACCESS_TOKEN": "syt_..."
      }
    }
  }
}
```

</details>

<details>
<summary><strong>OpenCode</strong></summary>

Add to your OpenCode MCP configuration:

```json
{
  "mcpServers": {
    "matrix": {
      "type": "streamable-http",
      "url": "https://your-server/mcp",
      "headers": {
        "Authorization": "Bearer your-secret-token"
      }
    }
  }
}
```

</details>

## Configuration

| Variable | Description | Default | Required |
|----------|-------------|---------|----------|
| `MATRIX_HOMESERVER_URL` | Synapse homeserver URL | `http://localhost:8008` | ✅ |
| `MATRIX_ACCESS_TOKEN` | Matrix access token | — | ✅ |
| `MCP_TRANSPORT` | Transport mode: `stdio` or `http` | `stdio` | — |
| `MCP_PORT` | HTTP port (http mode only) | `3100` | — |
| `MCP_AUTH_TOKEN` | Bearer token for HTTP endpoint auth | — | Recommended |

## Docker Compose

A ready-to-use Compose file is included for deploying alongside your Synapse instance:

```yaml
services:
  synapse-mcp-server:
    build: .
    container_name: synapse-mcp-server
    restart: unless-stopped
    environment:
      - MCP_TRANSPORT=http
      - MCP_PORT=3100
      - MATRIX_HOMESERVER_URL=http://synapse:8008
      - MATRIX_ACCESS_TOKEN=${MATRIX_ACCESS_TOKEN}
      - MCP_AUTH_TOKEN=${MCP_AUTH_TOKEN}
    networks:
      - internal
```

The container connects to Synapse via the Docker internal network — no public exposure needed.

### Health check

```bash
curl http://localhost:3100/health
# {"status":"ok","server":"synapse-mcp-server","version":"0.1.0","sessions":0}
```

## HTTP Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/mcp` | MCP requests (initialize, tools/call, etc.) |
| `GET` | `/mcp` | SSE stream for server notifications |
| `DELETE` | `/mcp` | Terminate a session |
| `GET` | `/health` | Health check (status, session count) |

## Architecture

```
┌─────────────────────┐
│   MCP Client        │  Claude, OpenCode, Cursor, etc.
│   (AI Assistant)    │
└─────────┬───────────┘
          │  Streamable HTTP or stdio
          │
┌─────────▼───────────┐
│  synapse-mcp-server │  43 tools
│  Express + MCP SDK  │  Bearer auth
│  Node.js            │  Stateful sessions
└─────────┬───────────┘
          │  HTTP (Matrix Client-Server API)
          │
┌─────────▼───────────┐
│  Matrix Synapse     │  Homeserver
│  /_matrix/client/*  │
└─────────────────────┘
```

## Security

- **Local-only by design** — in stdio mode, the token never leaves your machine
- **Bearer auth** — HTTP endpoint rejects requests without a valid `MCP_AUTH_TOKEN`
- **No data storage** — the server is stateless; sessions are in-memory only
- **No Matrix SDK dependency** — minimal attack surface, direct API calls
- **Docker network isolation** — the server talks to Synapse on an internal network

## Examples

**Send a message to a room:**

> _"Send 'Hello everyone!' to the room #general"_

The assistant will:
1. Call `resolve_room_alias` to get the room ID
2. Call `send_message` with the room ID and message body

**Get a summary of unread activity:**

> _"What's new in my Matrix rooms?"_

The assistant will:
1. Call `sync` to get recent activity
2. Call `get_messages` on rooms with unread events
3. Summarize the conversations

**Search for a conversation:**

> _"Find messages about the deployment issue from last week"_

The assistant will call `search_messages` with the query and present the results with timestamps and senders.

## Development

```bash
# Run in dev mode (stdio, auto-reload)
npm run dev

# Run HTTP server in dev mode
MCP_TRANSPORT=http npx tsx src/index.ts

# Build for production
npm run build

# Test with MCP Inspector
npx @modelcontextprotocol/inspector node dist/index.js
```

## Roadmap

- [ ] Media upload/download tools
- [ ] E2EE room support (via Pantalaimon proxy)
- [ ] Admin API tools (optional module)
- [ ] SSE backwards compatibility (`/sse` + `/messages` endpoints)
- [ ] npm package publishing

## Contributing

Contributions are welcome! Please open an issue or submit a pull request.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/my-tool`)
3. Add tools in `src/tools/`
4. Build and test (`npm run build`)
5. Submit a pull request

## License

[MIT](LICENSE)

---

<p align="center">
  Built with the <a href="https://modelcontextprotocol.io">Model Context Protocol</a> SDK
  <br/>
  Matrix Client-Server API <a href="https://spec.matrix.org/v1.13/client-server-api/">v1.13</a>
</p>
