---
title: MCP in VS Code, Claude and Other IDEs
description: Use your own MCP servers from ready-made hosts - VS Code (GitHub Copilot agent mode), Claude Desktop, Claude Code and Cursor - with stdio and HTTP configurations, secret handling with input prompts and environment variables, team-shared project configs, debugging tips and trust rules for third-party servers.
---

**So far you have written the agent yourself. Often you don't need to.** VS Code, Claude Desktop, Claude Code, Cursor and many other tools are **MCP hosts**: they already contain an LLM, an agent loop and an MCP client. Give them your server's config, and your tools appear inside an assistant your colleagues already use.

This is the "write once, use everywhere" promise of MCP. The `order_server.py` you built in Phase 2 works, **unchanged**, in your own LangChain agent, in VS Code and in Claude.

| Approach | Best for | Effort |
| --- | --- | --- |
| Your own agent (lessons 11–12) | Customer-facing products, automation, full control over prompts and UI | High |
| An existing host (this lesson) | Internal tools for developers and analysts, prototyping, quick wins | Minutes |

Typical professional uses:

- **Developers**: give the IDE assistant access to internal APIs, the staging database (read-only) or the ticket system, without leaving the editor.
- **Analysts and support leads**: ask Claude Desktop questions over company data through a governed MCP server instead of copying CSVs into chat.
- **Teams**: commit a project-level config so everyone on the repo gets the same tools automatically.

:::caution[Config formats evolve]
Hosts change their MCP settings regularly: file names, keys, UI locations and supported transports. The shapes below are correct at the time of writing, but **check the host's current docs** if something doesn't match. The concepts (stdio command vs HTTP URL, env vars, scopes) stay the same.
:::

## The two shapes of every config

Whatever the host, a server entry is one of two things:

![Two ways a host connects: A host such as VS Code, Claude or Cursor either launches a command such as python order_server.py over stdio, or connects to a URL such as http://127.0.0.1:8000/mcp over HTTP.](../images/mcp-ide-hosts.svg)

| Shape | You provide | The host... |
| --- | --- | --- |
| **stdio** | `command`, `args`, optional `env` | Starts the process and owns its lifecycle |
| **HTTP** | `url`, optional headers | Connects to a server that is already running |

For stdio, two rules prevent most problems:

1. **Use absolute paths**, both for the Python interpreter and for the script. Hosts start servers from their own working directory, not your project folder.
2. **Point at the virtual environment's Python**, e.g. `/Users/you/mcp-course/.venv/bin/python` (macOS/Linux) or `C:\\mcp-course\\.venv\\Scripts\\python.exe` (Windows). A bare `python` may resolve to a system interpreter without `mcp` installed.

## VS Code (GitHub Copilot agent mode)

VS Code reads MCP servers from **`.vscode/mcp.json`** in your workspace. Note that the top-level key is `servers`, not `mcpServers`.

### stdio

Save as `.vscode/mcp.json`:

```json
{
  "servers": {
    "order-support": {
      "type": "stdio",
      "command": "${workspaceFolder}/.venv/bin/python",
      "args": ["${workspaceFolder}/order_server.py"],
      "env": { "SUPPORT_TODAY": "2026-12-30" }
    }
  }
}
```

`${workspaceFolder}` expands to the opened folder, which keeps the file portable across machines, so it is safe to commit.

### HTTP

With `python order_server.py --transport http --port 8000` running:

```json
{
  "servers": {
    "orders": {
      "type": "http",
      "url": "http://127.0.0.1:8000/mcp"
    }
  }
}
```

### Secrets with input prompts

Never type an API key into a committed file. VS Code can **prompt for it** the first time the server starts and store it securely:

```json
{
  "inputs": [
    {
      "type": "promptString",
      "id": "ticket-api-key",
      "description": "Helpdesk API key",
      "password": true
    }
  ],
  "servers": {
    "helpdesk": {
      "type": "stdio",
      "command": "${workspaceFolder}/.venv/bin/python",
      "args": ["${workspaceFolder}/ticket_server.py"],
      "env": { "TICKET_API_KEY": "${input:ticket-api-key}" }
    }
  }
}
```

### Using it

1. Open the Chat view and switch to **Agent** mode.
2. Use the tools button to see `order-support` and its tools, and enable or disable individual ones.
3. Ask: *"Is ORD-1003 eligible for a refund? The headphones are defective."*
4. Copilot shows each tool call and, by default, asks you to **confirm** it before running. Expand the call to see the exact arguments and result.

If a server fails to start, open the **Output** panel and pick the MCP server's log. The server's stderr appears there, which is one more reason to log to stderr and never `print()` to stdout in a stdio server (lesson 8).

## Claude Desktop

Claude Desktop reads **`claude_desktop_config.json`**:

| OS | Location |
| --- | --- |
| macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Windows | `%APPDATA%\Claude\claude_desktop_config.json` |

You can also open it from **Settings → Developer → Edit Config**. The top-level key is `mcpServers`:

```json
{
  "mcpServers": {
    "order-support": {
      "command": "/Users/you/mcp-course/.venv/bin/python",
      "args": ["/Users/you/mcp-course/order_server.py"],
      "env": { "SUPPORT_TODAY": "2026-12-30" }
    }
  }
}
```

**Fully quit and restart** Claude Desktop after editing. Your tools then show up in the tools menu of the chat input. Claude asks permission the first time it uses each tool.

Remote (HTTP) servers are usually added through Claude's **connectors** settings rather than this file. Check the current Claude docs for your plan.

### The shortcut: `mcp install`

The MCP Python SDK can write this entry for you:

```bash
mcp install order_server.py --name "Order Support" -v SUPPORT_TODAY=2026-12-30
```

It adds the server to Claude Desktop's config and launches it through `uv`, so you need [uv](https://docs.astral.sh/uv/) installed. Use `--with package` for extra dependencies, or `-f .env` to load environment variables from a file. Hand-edit the JSON if you prefer to control the exact interpreter.

## Claude Code

Claude Code (the terminal coding agent) manages servers with the `claude mcp` command:

```bash
# stdio: everything after -- is the command to run
claude mcp add order-support -- /Users/you/mcp-course/.venv/bin/python /Users/you/mcp-course/order_server.py

# with an environment variable
claude mcp add order-support -e SUPPORT_TODAY=2026-12-30 -- python order_server.py

# HTTP
claude mcp add --transport http orders http://127.0.0.1:8000/mcp

# inspect and manage
claude mcp list
claude mcp get order-support
claude mcp remove order-support
```

Inside a Claude Code session, `/mcp` shows connected servers, their status and their tools.

### Scopes: just me, or the whole team?

| Scope | Flag | Stored in | Use for |
| --- | --- | --- | --- |
| Local (default) | `--scope local` | Your user settings, for this project only | Personal experiments |
| Project | `--scope project` | `.mcp.json` in the repo root | Servers the whole team should get |
| User | `--scope user` | Your user settings, for all projects | Tools you want everywhere |

A project-scoped **`.mcp.json`** is committed to Git:

```json
{
  "mcpServers": {
    "order-support": {
      "command": "python",
      "args": ["order_server.py"],
      "env": { "SUPPORT_TODAY": "2026-12-30" }
    },
    "orders-remote": {
      "type": "http",
      "url": "https://mcp.internal.example.com/orders/mcp",
      "headers": { "Authorization": "Bearer ${ORDERS_API_TOKEN}" }
    }
  }
}
```

`${ORDERS_API_TOKEN}` is expanded from each developer's own environment, so the token itself never enters the repo. Claude Code asks each user to approve project-scoped servers before using them, so a teammate can't silently add a server to your machine.

## Cursor

Cursor uses the same `mcpServers` shape, in **`.cursor/mcp.json`** (project) or **`~/.cursor/mcp.json`** (global):

```json
{
  "mcpServers": {
    "order-support": {
      "command": "/Users/you/mcp-course/.venv/bin/python",
      "args": ["/Users/you/mcp-course/order_server.py"]
    },
    "orders": {
      "url": "http://127.0.0.1:8000/mcp"
    }
  }
}
```

Enable the server in Cursor's MCP settings and use it from the agent chat.

## Side-by-side summary

| Host | Config file | Top-level key | stdio entry | HTTP entry |
| --- | --- | --- | --- | --- |
| VS Code | `.vscode/mcp.json` | `servers` | `type: "stdio"`, `command`, `args` | `type: "http"`, `url` |
| Claude Desktop | `claude_desktop_config.json` | `mcpServers` | `command`, `args` | Connectors UI |
| Claude Code | `.mcp.json` or `claude mcp add` | `mcpServers` | `command`, `args` | `type: "http"`, `url` |
| Cursor | `.cursor/mcp.json` | `mcpServers` | `command`, `args` | `url` |
| Your LangChain agent | Python dict | `mcpServers` | `command`, `args`, `env` | `url` |

The last row is your `MCP_CONFIG` from lesson 12. Once you have written one of these, you can write them all.

## Debugging checklist

When a server doesn't show up or its tools fail:

| Symptom | Check |
| --- | --- |
| Server shows as failed or "disconnected" | Run the exact `command` + `args` in a terminal. Does it start? Is the path absolute? Is it the venv's Python? |
| `ModuleNotFoundError: mcp` | The host is using a different Python. Point `command` at `.venv/bin/python`. |
| Garbled messages or "invalid JSON" errors | Something prints to **stdout**. Log to stderr only. |
| Tool works in Inspector, fails in the host | Missing environment variable: hosts don't pass your shell environment, so set `env`. |
| HTTP server not reachable | Is it running? Is the URL path `/mcp` included? Is a firewall or proxy in between? |
| Tools changed but the host shows old ones | Restart the server (or the host). Some hosts cache the tool list. |

Test with the MCP Inspector first (`mcp dev order_server.py` or `npx @modelcontextprotocol/inspector`). If it works there, the problem is in the host config, not your server.

## Trust: MCP servers are code you run

Adding an MCP server to a host means **running someone's code with your permissions** (stdio) or **sending your data to someone's service** (HTTP). Treat it like installing a dependency with access to your machine.

:::danger[Rules for third-party servers]
- **Only install servers from sources you trust**: your own team, the vendor of the system itself, or well-known, actively maintained projects. Read the code or the docs first.
- **Pin versions.** An `npx some-server@latest` or unpinned `uvx` command can change underneath you.
- **Review tool calls**, especially writes. Keep the host's confirmation prompts on for anything destructive; don't "always allow" a tool you haven't reviewed.
- **Watch for prompt injection.** Tool results (web pages, emails, tickets) can contain instructions aimed at the model. Be careful when one session combines untrusted content, private data and the ability to send data out.
- **Never put secrets in committed config.** Use `${input:...}` (VS Code), `${ENV_VAR}` expansion (Claude Code), or environment variables, and add local config files with secrets to `.gitignore`.
- **Grant least privilege.** Give the server a read-only database user or a narrowly scoped API token, not your admin credentials.
:::

For **your own** servers the same rules apply in reverse. Assume your server will run in hosts you don't control, with models that may send anything. Validate every argument, enforce permissions in the server, and make destructive tools explicit (Phase 4 and Phase 5).

## Check your understanding

1. Your stdio server works when you run `python order_server.py` in a terminal, but Claude Desktop says it failed to start. What are the two most likely causes?
2. What is the top-level key in VS Code's `mcp.json`, and how does it differ from Claude Desktop?
3. How do you share an MCP server with your whole team in Claude Code without committing a secret?
4. When should you build your own agent instead of using a host like VS Code or Claude Desktop?
5. A colleague suggests adding an unknown open-source MCP server with "always allow" enabled for all tools. What are the risks?

<details>
<summary>Show answers</summary>

1. A relative path (the host starts from a different working directory), or a bare `python` that resolves to an interpreter without `mcp` installed. Use absolute paths and the venv's Python. A missing `env` variable is the third candidate.
2. VS Code uses `servers` (with `"type": "stdio"` or `"http"`). Claude Desktop, Claude Code and Cursor use `mcpServers`.
3. Add it with `--scope project` (or commit `.mcp.json`) and reference secrets as `${ENV_VAR}`, which each developer sets in their own environment.
4. When the assistant is part of a product (customer-facing UI), needs custom prompts, memory, approvals or audit logging, runs unattended in automation, or must use a specific model and cost controls.
5. The server runs code with your permissions and may read files or exfiltrate data. Its tool descriptions or results may contain prompt injection. "Always allow" removes your chance to review destructive or data-leaking calls. Review the source, pin a version, and keep confirmations on.

</details>

## Key takeaways

- VS Code, Claude Desktop, Claude Code and Cursor are MCP **hosts**. Your server works in all of them without changes.
- Every config entry is either **stdio** (`command`, `args`, `env`) or **HTTP** (`url`). Use absolute paths and the venv's Python for stdio.
- Keep secrets out of committed files: use input prompts, environment-variable expansion and `.gitignore`.
- Project-level configs (`.vscode/mcp.json`, `.mcp.json`, `.cursor/mcp.json`) share tools with the whole team.
- An MCP server is code you run with your permissions. Install only trusted, pinned servers and review tool calls.

**Next:** [Building a Database MCP Server](../../phase-4-use-cases/14-database-mcp-server/).

## Official documentation

- [MCP: connect to local servers (Claude Desktop)](https://modelcontextprotocol.io/docs/develop/connect-local-servers)
- [VS Code: use MCP servers](https://code.visualstudio.com/docs/copilot/customization/mcp-servers)
- [Claude Code: MCP](https://docs.claude.com/en/docs/claude-code/mcp)
- [Cursor: Model Context Protocol](https://docs.cursor.com/context/model-context-protocol)
- [MCP: security best practices](https://modelcontextprotocol.io/specification/latest/basic/security_best_practices)
