<div align="center">
  <img src="https://raw.githubusercontent.com/kspviswa/sarathy/refs/heads/main/sarathy_logo.png" alt="sarathy" width="500">
  <h1>Sarathy</h1>
  <p><strong>A local-first personal AI assistant you can read end to end.</strong></p>
  <p>
    <a href="https://pypi.org/project/sarathy/"><img src="https://img.shields.io/pypi/v/sarathy" alt="PyPI"></a>
    <img src="https://img.shields.io/badge/python-≥3.11-blue" alt="Python">
    <img src="https://img.shields.io/badge/license-MIT-green" alt="License">
  </p>
</div>

## What is Sarathy?

Sarathy is a personal AI assistant with a gateway, chat channels, tools, skills, memory, tracked jobs, and a web dashboard. It is built to run against local models and keep the whole data flow understandable. The dashboard is a first-class surface: two React apps, one for desktop and one for mobile, served by the gateway.

## Why Sarathy exists

[OpenClaw](https://github.com/openclaw/openclaw) was a revolutionary idea, but it was heavily bloated and impossible for me to understand the data flow. Inspired by [nanoclaw](https://github.com/qwibitai/nanoclaw) and [Karpathy's tweet on personalizing agents](https://x.com/karpathy/status/2024987174077432126?s=20), I forked [nanobot](https://github.com/HKUDS/nanobot) and rewrote it in Python, the language I am comfortable with.

The goal is simple: run 100% local with only the features I actually use. Sarathy means helper, guide, driver, mentor in both Sanskrit and Tamil.

## At a glance

- **Multi-channel gateway** — Telegram, Discord, Email, and Dashboard share one agent loop.
- **Two-SPA dashboard** — desktop and mobile shells with shared behavior and a parity check.
- **Skills** — built-in and workspace skills, discovered at runtime and hot-reloaded.
- **Jobs** — tracked work with a live timeline backed by SQLite.
- **Memory** — `MEMORY.md` and `USER.md` plus a SQLite FTS5 knowledge base.
- **Cron** — scheduled agent tasks, stored in the DB and managed from the CLI.
- **Voice and TTS** — dashboard voice, voice notes, and configurable TTS engines.
- **Persona consults** — case threads with per-case `session.jsonl`.
- **Ask and research** — a research view proxied to the `uttaram-backend` service.
- **Family** — give family members their own Sarathy: their own history, memory and files, only the tabs you switch on, and a one-time link instead of a password.
- **Satellite playback** — music, voice, and live internet radio through playback markers.

## Screenshots

| Desktop | Mobile |
| --- | --- |
| <img src="docs/screenshots/readme/readme-desktop-chat.png" alt="Desktop dashboard Chat view" width="720"> | <img src="docs/screenshots/readme/readme-mobile-chat.png" alt="Mobile dashboard Chat view" width="300"> |
| *Chat: left rail, transcript, and composer.* | *Chat: tab bar, transcript, and composer.* |
| <img src="docs/screenshots/readme/readme-desktop-jobs.png" alt="Desktop dashboard Jobs view" width="720"> | <img src="docs/screenshots/readme/readme-mobile-jobs.png" alt="Mobile dashboard Jobs view" width="300"> |
| *Jobs: live status and the last event.* | *Jobs: the same timeline in thumb-friendly cards.* |

Screenshots use synthetic data.

## Quick start

You need a local model server (Ollama, LM Studio, or vLLM) or an OpenAI-compatible endpoint.

### Install

```bash
pip install sarathy
```

Or with [uv](https://github.com/astral-sh/uv):

```bash
uv tool install sarathy
```

Or from source:

```bash
git clone https://github.com/kspviswa/sarathy.git
cd sarathy
pip install -e .
```

### Configure

```bash
sarathy onboard
```

The wizard writes `~/.sarathy/config.json` and creates the workspace. A minimal manual config for Ollama looks like this:

```json
{
  "agents": {
    "defaults": {
      "provider": "ollama",
      "model": "llama3"
    }
  },
  "providers": {
    "ollama": {
      "kind": "ollama",
      "apiBase": "http://localhost:11434"
    }
  }
}
```

### Run

```bash
sarathy agent -m "Hello!"
```

Or start the gateway for channels and the dashboard:

```bash
sarathy gateway start
```

The dashboard is served by the gateway when `channels.dashboard.enabled` is true. Enable it and create a pairing key with:

```bash
sarathy dashboard start
```

Next: [Architecture](#architecture) · [Configuration](#configuration) · [Channels](#channels) · [CLI reference](#cli-reference) · [Dashboard](#dashboard) · [Troubleshooting](#troubleshooting).

## Deep dive

### Architecture

```text
Channels (Telegram / Discord / Email / Dashboard / Satellites)
        |
        v
     MessageBus
        |
        v
     AgentLoop -----> LLM provider
        |                  |
        v                  v
   Tools and skills   SessionManager
        |
        v
  Jobs (SQLite) and Memory (MEMORY.md + kb.db)
```

- **Gateway** — long-running service that owns channels, cron, the dashboard, and the backend event API.
- **MessageBus** — async queues that route inbound and outbound messages between components.
- **AgentLoop** — consumes messages, calls the LLM with tools, executes tool calls, and manages memory consolidation.
- **Sessions** — conversation history keyed by `channel:chat_id`, cached in memory and persisted as JSONL.
- **Jobs** — long-running work with events, status, and a timeline in the dashboard.
- **Memory** — a small `MEMORY.md` index, a `USER.md` profile, and a SQLite knowledge base.
- **Dashboard** — desktop and mobile React shells served as static assets by the gateway.

### Configuration

Configuration lives in `~/.sarathy/config.json`. Both camelCase and snake_case keys are accepted.

| Section | What it controls |
| --- | --- |
| `agents.defaults` | Workspace, provider, model, context length, tool iterations, session limits |
| `providers` | Named provider endpoints: `ollama`, `lmstudio`, `vllm`, `custom`, or `litellm` |
| `modalities` | Provider/model pairings for `main`, `local`, and `image` work |
| `channels` | Telegram, Discord, Email, Dashboard, Satellites, and Backend |
| `tools` | Web search, shell exec, workspace restriction, and MCP servers |
| `ask` | Research proxy URL plus profile and timezone used for Ask answers |
| `voice` | TTS engine, fallback chain, voice, language, and speed |

A representative config:

```json
{
  "agents": {
    "defaults": {
      "workspace": "~/.sarathy/workspace",
      "provider": "ollama",
      "model": "llama3",
      "context_length": 8192
    }
  },
  "providers": {
    "ollama": {
      "kind": "ollama",
      "apiBase": "http://localhost:11434"
    }
  },
  "channels": {
    "dashboard": {
      "enabled": true,
      "host": "0.0.0.0",
      "port": 18790,
      "streaming": true
    }
  },
  "tools": {
    "restrict_to_workspace": true
  }
}
```

Web search supports Firecrawl and Brave. If `tools.web.search.api_key` is empty, Sarathy reads `FIRECRAWL_API_KEY` or `BRAVE_API_KEY`.

### Channels

| Channel | Enable under | Notes |
| --- | --- | --- |
| Telegram | `channels.telegram` | Bot token, `allowFrom`, proxy, replies, streaming, reactions |
| Discord | `channels.discord` | Bot token, `allowFrom`, gateway URL, intents, streaming |
| Email | `channels.email` | IMAP and SMTP settings; requires `consentGranted: true` |
| Dashboard | `channels.dashboard` | Host, port, streaming, pairing keys, optional IP allowlist |
| Satellites | `channels.satellites` | LAN voice pucks, CIDR allowlist, music and live radio playback |
| Clients | `channels.clients` | Other machines running the [Sarathy client](https://github.com/kspviswa/sarathyos); on by default, served by the dashboard at `/sc` |
| Backend | `channels.backend` | Localhost-only event API for agents and jobs; requires a bearer token |

All channels share `channels.sendProgress` and `channels.sendToolHints`. Telegram and Discord also support streaming and typing/progress updates.

### Clients

Sarathy can use tools on your other machines, such as reading a shared folder or starting a coding agent. Install the [Sarathy client](https://github.com/kspviswa/sarathyos) there, then:

1. Run `sc pair --gateway wss://<your dashboard address>/sc` on that machine. It shows a code.
2. In the dashboard, open **Settings, Clients**, compare the code, and accept.

The machine decides what Sarathy may do. It offers a fixed list of tools, never a shell, and its owner turns tools on, shares folders and approves requests there. Nothing in the dashboard or in a chat can change that.

- Plain `ws://` to another machine is refused by the client unless its config sets `gateway.allow_insecure: true`. Prefer TLS or a private network such as Tailscale.
- Accepted machines and the gateway's own key are kept in `~/.sarathy/clients/`. Back it up: with a new key, every machine has to pair again.
- Set `channels.clients.enabled` to `false` and restart to close `/sc`.

The messages are described in the client's [`docs/PROTOCOL.md`](https://github.com/kspviswa/sarathyos/blob/main/docs/PROTOCOL.md).

### CLI reference

| Command | Description |
| --- | --- |
| `sarathy onboard` | Interactive setup wizard |
| `sarathy agent [OPTIONS]` | Chat with the agent |
| `sarathy status` | Show Sarathy status |
| `sarathy gateway start\|stop\|restart\|status\|logs` | Manage the gateway |
| `sarathy channels status` | Show channel status |
| `sarathy dashboard start\|stop\|status\|key\|devices` | Manage the dashboard channel |
| `sarathy cron list\|add\|remove\|enable\|update\|status\|migrate\|run` | Manage scheduled tasks |
| `sarathy provider list\|models\|add\|set\|edit\|remove\|login` | Manage providers |
| `sarathy mcp add\|list\|remove\|clear` | Manage MCP servers |
| `sarathy tts set\|status\|note` | Manage the TTS backend |
| `sarathy --version` | Show the version |

Useful agent options:

- `-m, --message TEXT` — send one message and exit.
- `-s, --session TEXT` — session ID, default `cli:direct`.
- `--markdown / --no-markdown` — render the reply as Markdown, default on.
- `--logs / --no-logs` — show runtime logs, default off.

Useful gateway options:

- `-p, --port INTEGER` — gateway port, default `18790`.
- `-v, --verbose` — verbose output.

There is no `sarathy jobs` command. Jobs are created by the backend and viewed in the dashboard.

### Jobs and the dashboard job timeline

Jobs are stored in `~/.sarathy/workspace/jobs/jobs.db` by default. `channels.backend.jobs_db_path` can point at another location.

Each job has an ID, kind, title, status, repo, model, spec/result paths, timestamps, and a stream of events. The dashboard Jobs view reads the same database and shows the latest event for each job. A job left in `running` without a heartbeat is reported as stalled, so the UI never shows a live badge for work that died.

The job lifecycle is visible in the dashboard: planned, running, completed, failed, and verified. Events include progress, verification, and failure messages, which makes the timeline useful even after the job closes.

### Skills

Skills are directories with a `SKILL.md` file: YAML frontmatter plus Markdown instructions. Sarathy scans built-in skills and workspace skills, watches for changes, and hot-reloads them without a gateway restart.

Built-in skills:

| Skill | Description |
| --- | --- |
| `github` | Interact with GitHub through the `gh` CLI |
| `weather` | Get weather from wttr.in and Open-Meteo |
| `summarize` | Summarize URLs, files, and YouTube videos |
| `tmux` | Remote-control tmux sessions |
| `clawhub` | Search and install skills from the ClawHub registry |
| `skill-creator` | Create new skills |
| `memory` | Read and write persistent memory |
| `cron` | Schedule and manage tasks |

Workspace skills live in `~/.sarathy/workspace/skills/`. The skill format is adapted from OpenClaw.

### Memory

Sarathy keeps two human-readable memory files in the workspace:

- `memory/MEMORY.md` — durable facts, environment notes, projects, and corrections.
- `memory/USER.md` — user profile, communication style, preferences, and workflow habits.

It also keeps a SQLite knowledge base at `~/.sarathy/workspace/memory/kb.db`, with FTS5 search over facts, decisions, preferences, and provenance. The agent uses the `memory` tool for the Markdown files and the `kb` tool for the database.

The default workspace also contains `AGENTS.md`, `SOUL.md`, `TOOLS.md`, `HEARTBEAT.md`, and `memory/HISTORY.md`.

### Dashboard

The dashboard is two SPAs that share behavior:

- Desktop: `dashboard/index.html` and `dashboard/src/App.tsx`.
- Mobile: `dashboard/mobile.html` and `dashboard/src/mobile/App.tsx`.

The views cover Chat, Ask, Consult, Voice, Sessions, Files, Jobs, and Settings. The mobile shell uses the same data and controls, arranged for a phone.

Development and build commands run from `dashboard/`:

```bash
npm run dev
npm run build
npm run check:spa-parity
npm test
npm run screenshots:readme
```

`npm run build` writes the production bundle to `sarathy/channels/dashboard/static`. The gateway serves that bundle. `npm run check:spa-parity` mechanically blocks drift between the two shells.

Production dashboard setup:

```bash
sarathy dashboard start
sarathy dashboard key list
sarathy dashboard devices list
```

`dashboard start` enables the channel, creates a pairing key, and saves it to the workspace. Use `sarathy dashboard key add`, `sarathy dashboard key revoke`, `sarathy dashboard key delete`, and `sarathy dashboard devices prune` to manage access. The dashboard is served at the gateway URL, with the mobile shell at `/mobile`.

### Development and tests

Python:

```bash
pip install -e ".[dev]"
pytest
pytest tests/test_file.py::test_function_name
ruff check sarathy/
```

Dashboard:

```bash
cd dashboard
npm install
npm run dev
npm run check:spa-parity
npm test
npm run build
npm run screenshots:readme
```

The README screenshots are generated from the real app with synthetic data. The script boots Vite on a spare port, stubs the API, captures desktop and mobile Chat/Jobs views, checks the rendered text for personal identifiers, and optimizes the PNGs.

#### Contributing

This is a personal project. I am not accepting feature requests or general contributions right now. Security reports are welcome. If that changes, this section will say so.

### Troubleshooting

- **Gateway does not start** — check `sarathy gateway status` and `sarathy gateway logs`. Confirm `~/.sarathy/config.json` is valid and that port `18790` is free.
- **Dashboard is blank** — build the frontend with `npm run build`, confirm `channels.dashboard.enabled` is true, and check gateway logs. If you recently rebuilt, hard-refresh to clear the service worker.
- **Channel is not connecting** — check the token, `allowFrom` list, and network/proxy settings, then run `sarathy channels status`.
- **Jobs view is empty** — confirm the gateway is running and that `~/.sarathy/workspace/jobs/jobs.db` exists.
- **No model responses** — confirm the provider endpoint is reachable and `agents.defaults.provider` matches a key under `providers`.

## Changelog

### Recent highlights (0.22.x)

- **2026-12-01** — Consult cases are disk-first with a per-case `session.jsonl`.
- **2026-11-30** — Satellites can play music and live internet radio; server-side stop covers voice, music, and radio.
- **2026-11-30** — Dashboard mermaid diagrams fit the window and support classic or hand-drawn styling.
- **2026-11-30** — Consult renders openUI and diagrams, with follow-up answers inline.
- **2026-11-30** — Sessions show a cache/disk drift banner with an operator override.
- **2026-11-29** — Consult was rebuilt as a single chat thread with a persona picker in both dashboard shells.
- **2026-11-29** — Deleting a session no longer unlinks the dashboard transcript.
- **2026-11-28** — Channel startup retries and no longer races the gateway port on restart.
- **2026-11-20** — Usage surfaces show all enabled channels and all-time windows.
- **2026-11-19** — Satellites channel for LAN voice pucks, with CIDR auth and one-wake sessions.

Older changes are in the git history.
