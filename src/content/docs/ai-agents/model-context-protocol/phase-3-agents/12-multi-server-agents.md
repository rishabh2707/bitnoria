---
title: Multi-Server Agents
description: Give one agent several MCP servers at once - a sandboxed filesystem server plus the order server over HTTP - using an MCP config with prefixed tool names, explicit environment passing, mixed stdio and HTTP transports, and practical limits on tool count, context budget and blast radius.
---

**Real assistants need more than one system.** A support agent reads orders, saves reports, opens tickets and sends emails. Each of those systems should be its **own MCP server**, owned by the team that owns the system, and the agent combines them.

This is where MCP's design really shows. In lesson 2 you saw the N×M integration problem. Here you will add a second server to the agent from lesson 11 **without changing either server**.

| Without MCP | With MCP |
| --- | --- |
| The agent repo contains database code, file code, email code... | The agent contains a **config** listing servers |
| Every agent re-implements the same integrations | Each integration is built once, as a server |
| One giant process with every credential | Each server holds only its own credentials |
| Changing the file system rules means redeploying the agent | The files team updates its server; agents pick it up |

Analogy: a project manager doesn't learn accounting, legal and IT. They work with three departments, each with its own rules and access. The agent is the project manager; each MCP server is a department.

## What you will build

An **operations assistant** that can:

1. Read order data from the **order server** (Phase 2), running as a separate **HTTP** service.
2. Write Markdown reports with a new **filesystem server**, launched locally over **stdio**, that can only touch a `workspace/` folder.

![One agent, two MCP servers: The user talks to an agent built with create_agent. One MCPAdapter config connects to the order server over Streamable HTTP at :8000/mcp, whose tools are prefixed orders_, and to a filesystem server over stdio limited to workspace/, whose tools are prefixed files_. The servers read orders.json and the workspace folder.](../images/mcp-multi-server-agent.svg)

A typical request: *"Find all delivered orders, then save a short Markdown table of them to reports/delivered.md."* That needs both servers, in sequence.

## Step 1: a sandboxed filesystem server

Giving an LLM file access is useful and dangerous. The model may try `../../.ssh/id_rsa`, either through a mistake or because a malicious document told it to. So the server enforces the rules, not the prompt.

Save as `fs_server.py`:

```python
"""Sandboxed filesystem MCP server: the agent can only touch files inside ./workspace."""
import os
from pathlib import Path

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations

WORKSPACE = Path(os.getenv("WORKSPACE_DIR", Path(__file__).parent / "workspace")).resolve()
WORKSPACE.mkdir(parents=True, exist_ok=True)
ALLOWED_EXTENSIONS = {".txt", ".md", ".csv", ".json"}
MAX_READ_BYTES = 200_000
MAX_WRITE_BYTES = 1_000_000

mcp = MCPServer("workspace-files", instructions=f"Read and write report files inside the {WORKSPACE.name}/ folder.")


def safe_path(relative: str) -> Path:
    """Resolve a user-supplied path and refuse anything outside the workspace."""
    path = (WORKSPACE / relative).resolve()
    if not path.is_relative_to(WORKSPACE):
        raise ToolError("Path escapes the workspace. Use a relative path like 'reports/summary.md'.")
    if path.suffix.lower() not in ALLOWED_EXTENSIONS:
        raise ToolError(f"Only these file types are allowed: {sorted(ALLOWED_EXTENSIONS)}")
    return path


@mcp.tool(annotations=ToolAnnotations(read_only_hint=True))
def list_files() -> list[str]:
    """List all files in the workspace (relative paths)."""
    return sorted(str(p.relative_to(WORKSPACE)) for p in WORKSPACE.rglob("*") if p.is_file())


@mcp.tool(annotations=ToolAnnotations(read_only_hint=True))
def read_file(path: str) -> str:
    """Read a text file from the workspace."""
    target = safe_path(path)
    if not target.exists():
        raise ToolError(f"{path} does not exist. Call list_files to see what is available.")
    if target.stat().st_size > MAX_READ_BYTES:
        raise ToolError("File is too large to read in one call.")
    return target.read_text(encoding="utf-8")


@mcp.tool(annotations=ToolAnnotations(destructive_hint=True, idempotent_hint=True))
def write_file(path: str, content: str, overwrite: bool = False) -> str:
    """Write a text file in the workspace. Set overwrite=true to replace an existing file."""
    target = safe_path(path)
    if len(content.encode()) > MAX_WRITE_BYTES:
        raise ToolError("Content is larger than 1 MB.")
    if target.exists() and not overwrite:
        raise ToolError(f"{path} already exists. Ask the user before overwriting.")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return f"Wrote {len(content)} characters to {path}"


if __name__ == "__main__":
    mcp.run()
```

### The safety rules, and why each exists

| Rule | Code | Stops |
| --- | --- | --- |
| Resolve and check the path | `(WORKSPACE / relative).resolve()` then `is_relative_to(WORKSPACE)` | `../` traversal, absolute paths such as `/etc/passwd`, symlink escapes |
| Allow-list file types | `ALLOWED_EXTENSIONS` | Overwriting scripts, `.env` files and binaries |
| Size caps | `MAX_READ_BYTES`, `MAX_WRITE_BYTES` | Flooding the model's context, filling the disk |
| No silent overwrite | `overwrite=False` by default | The agent destroying an existing report |
| Honest annotations | `destructive_hint=True` on `write_file` | Lets hosts ask for confirmation before writes |
| Configurable root | `WORKSPACE_DIR` env variable | Hard-coded paths; each deployment chooses its folder |

:::caution[Check the resolved path, not the string]
A check like `if ".." in path` is not enough. Symlinks, absolute paths and encoded variants all slip through. Always `resolve()` first, then compare the **final** path against the root.
:::

The error messages also tell the model **what to do instead**: "Use a relative path like 'reports/summary.md'". That turns a failure into a recoverable step.

## Step 2: one config, two servers

Instead of passing a single path to `MCPAdapter`, pass an **MCP config**: a dict with one entry per server. The format (`mcpServers` → name → `command`/`args`/`env` or `url`) is the same shape Claude Desktop and many other hosts use, so it will look familiar in lesson 13.

Save as `multi_agent.py`:

```python
"""One agent, two MCP servers: order data (HTTP) + workspace files (stdio)."""
import asyncio
import os
import sys
import warnings
from pathlib import Path

from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain_core._api import LangChainBetaWarning
from langgraph.checkpoint.memory import InMemorySaver

warnings.filterwarnings("ignore", category=LangChainBetaWarning)
from langchain.mcp import MCPAdapter  # noqa: E402

load_dotenv()
HERE = Path(__file__).resolve().parent
MODEL = os.getenv("MODEL", "openai:gpt-4.1-mini")

MCP_CONFIG = {
    "mcpServers": {
        # Remote-style server: started separately with  python order_server.py --transport http
        "orders": {"url": os.getenv("ORDER_MCP_URL", "http://127.0.0.1:8000/mcp")},
        # Local server: launched by the adapter as a subprocess
        "files": {
            "command": sys.executable,
            "args": [str(HERE / "fs_server.py")],
            "env": {"WORKSPACE_DIR": str(HERE / "workspace")},  # stdio servers do NOT inherit your env
        },
    }
}

SYSTEM_PROMPT = """You are an operations assistant for an electronics store.
Use orders_* tools to read order data and files_* tools to save reports.
Save reports as Markdown under reports/. Never overwrite a file unless the user says so."""


async def build_agent(model=MODEL):
    adapter = MCPAdapter(MCP_CONFIG)
    tools = await adapter.list_tools()  # names are prefixed with the server key: orders_get_order, files_write_file ...
    print("Tools:", [t.name for t in tools], file=sys.stderr)
    return create_agent(model, tools=tools, system_prompt=SYSTEM_PROMPT, checkpointer=InMemorySaver())


async def main():
    agent = await build_agent()
    task = "Find all delivered orders, then save a short Markdown table of them to reports/delivered.md"
    result = await agent.ainvoke({"messages": [{"role": "user", "content": task}]},
                                 {"configurable": {"thread_id": "report-1"}})
    print(result["messages"][-1].content)


if __name__ == "__main__":
    asyncio.run(main())
```

Run the order server in one terminal and the agent in another:

```bash
# terminal 1
python order_server.py --transport http --port 8000

# terminal 2
python multi_agent.py
```

## How the config works

### Two transports, one list of tools

| Server key | Config | Transport | Lifecycle |
| --- | --- | --- | --- |
| `orders` | `{"url": "http://127.0.0.1:8000/mcp"}` | Streamable HTTP | Runs independently; many agents can share it |
| `files` | `{"command": ..., "args": [...], "env": {...}}` | stdio | Started by the adapter, stopped with the agent |

The agent doesn't know or care which is which. It gets one flat list of LangChain tools.

A good rule of thumb:

- **Shared business systems** (orders, CRM, tickets) → HTTP servers, deployed once and owned by a team.
- **Local, per-user capabilities** (files on this machine, a local CLI) → stdio servers, launched on demand.

### Prefixed tool names

With more than one server in the config, the adapter prefixes every tool with its **server key**:

```text
Tools: ['orders_get_order', 'orders_search_orders', 'orders_check_refund_eligibility',
        'files_list_files', 'files_read_file', 'files_write_file']
```

Why this matters:

- **No collisions.** Two servers can both have a `search` tool; the agent sees `crm_search` and `tickets_search`.
- **Clear intent for the model.** `files_write_file` tells the model which system it is touching. The system prompt can refer to groups ("use `orders_*` tools to read order data").
- **Easier traces and policies.** You can log, rate-limit or require approval for every `files_*` call with a simple prefix check.

:::note
Prefixing only happens when the config contains **more than one** server. With a single server, as in lesson 11, the names stay as the server defined them (`get_order`). If you write prompts or approval rules that mention tool names, write them for the configuration you actually deploy.
:::

Pick server keys that are short, lowercase and meaningful (`orders`, `files`, `crm`), because they become part of every tool name the model sees.

### Passing environment variables explicitly

```python
"env": {"WORKSPACE_DIR": str(HERE / "workspace")},
```

stdio servers start with a **minimal environment**, not your shell's variables. This is a security feature: a filesystem server has no business seeing your `OPENAI_API_KEY` or cloud credentials. Each server gets exactly the variables it needs, which keeps credentials separated per server.

```python
# Good: each server gets only its own secret
"crm":     {"command": ..., "env": {"CRM_API_KEY": os.environ["CRM_API_KEY"]}},
"tickets": {"command": ..., "env": {"TICKET_API_KEY": os.environ["TICKET_API_KEY"]}},
```

Read secrets from the agent's environment (or a secret manager) at startup. Never write them literally in the config.

## Test it offline

As in lesson 11, a scripted model proves the wiring without an API key. This plan does what a good model would do, plus one thing a confused or manipulated model might do: try to read a file outside the workspace.

Save as `test_multi_offline.py`:

```python
import asyncio
from multi_agent import build_agent
from scripted_model import ScriptedModel
from langchain_core.messages import ToolMessage
async def main():
    m = ScriptedModel(plan=[[("orders_search_orders", {"status": "Delivered"})],
        [("files_write_file", {"path": "reports/delivered.md", "content": "| id |\n|---|\n| ORD-1001 |", "overwrite": True})],
        [("files_read_file", {"path": "../secrets.txt"})]])
    a = await build_agent(m)
    r = await a.ainvoke({"messages":[{"role":"user","content":"go"}]},{"configurable":{"thread_id":"x"}})
    for msg in r["messages"]:
        if isinstance(msg, ToolMessage): print(msg.name, "->", str(msg.content)[:160])
asyncio.run(main())
```

With the order server running on port 8000:

```bash
python test_multi_offline.py
```

```text
Tools: ['orders_get_order', 'orders_search_orders', 'orders_check_refund_eligibility', 'files_list_files', 'files_read_file', 'files_write_file']
orders_search_orders -> [{'type': 'text', 'text': '{"order_id":"ORD-1001","customer_name":"Rahul Sharma","product":"Laptop","status":"Delivered"}', ...
files_write_file -> [{'type': 'text', 'text': 'Wrote 25 characters to reports/delivered.md', ...
files_read_file -> [{'type': 'text', 'text': "Error executing tool read_file: Path escapes the workspace. Use a relative path like 'reports/summary.md'.", ...
```

Three things are proven:

1. Both servers connected over **different transports** in one agent.
2. Data flowed **across servers**: orders in, a file out (`workspace/reports/delivered.md` now exists).
3. The traversal attempt was **blocked by the server**, whatever the model or the prompt said.

## Design limits: how many servers and tools?

Every tool's name, description and schema is sent to the LLM **on every turn**. More servers means more tools, and that has costs:

| Number of tools | What tends to happen |
| --- | --- |
| 1–15 | Models choose reliably |
| 15–40 | Works with good, distinct descriptions; watch token cost |
| 40+ | Wrong tool choices rise, prompts get expensive, latency grows |

Practical techniques:

- **Load only what the task needs.** A reporting agent doesn't need the email server. Build different agents (or configs) for different jobs.
- **Keep tool descriptions short and distinct.** "Search orders by customer or status" vs "Search tickets by keyword", not two tools both called "search".
- **Filter tools after loading** if a server exposes more than you want:

  ```python
  tools = [t for t in await adapter.list_tools() if t.name != "files_write_file"]  # a read-only variant
  ```

- **Prefer fewer, well-designed tools** on the server side (lesson 6) over many tiny ones.

### Blast radius

Combining servers also combines risk. The classic danger is the **"lethal trifecta"**: an agent that can (1) read **untrusted content**, (2) access **private data**, and (3) **send data out**. A malicious instruction hidden in a document could make it leak data.

| Question | Example answer for this agent |
| --- | --- |
| Can it read untrusted content? | Yes: files in the workspace could come from anywhere |
| Can it access private data? | Yes: customer orders |
| Can it send data out? | **No**: no email or HTTP tool. Keep it that way, or add human approval (lesson 15) |

Review this table every time you add a server.

## Check your understanding

1. Why is the filesystem server a separate MCP server rather than extra tools inside the order server?
2. Two servers in your config both define a tool called `search`. What does the model see?
3. The files server can't find `WORKSPACE_DIR` even though it is set in your shell. Why?
4. Why should `safe_path` call `resolve()` before checking the path?
5. Your agent has 60 tools from 6 servers and often picks the wrong one. Name two fixes.

<details>
<summary>Show answers</summary>

1. Separation of concerns and least privilege. The files server can be reused by other agents, has its own rules and credentials, and can be updated without touching the order system. The order server doesn't get file access it doesn't need.
2. Prefixed names derived from the server keys, e.g. `crm_search` and `tickets_search`, so there is no collision.
3. stdio servers get a minimal environment. Pass the variable explicitly in the server's `"env"` entry of the config.
4. `resolve()` collapses `..`, follows symlinks and makes the path absolute. Only the final, real path tells you whether it is inside the workspace. String checks are easy to bypass.
5. Load only the servers each task needs (separate agents or configs), filter out unneeded tools after loading, and improve or merge tools so descriptions are short and distinct.

</details>

## Key takeaways

- One agent can use many MCP servers through a single `{"mcpServers": {...}}` config, mixing HTTP and stdio freely.
- With several servers, tool names are prefixed by the server key (`orders_get_order`), which prevents collisions and makes traces readable.
- stdio servers get a minimal environment. Pass each server only the variables and secrets it needs.
- Enforce safety **inside the server** (resolved-path sandbox, allow-lists, size caps, no silent overwrite), not in the prompt.
- More tools cost tokens and accuracy, and more servers add blast radius. Load only what each agent needs.

**Next:** [MCP in VS Code, Claude and Other IDEs](../13-mcp-in-vscode-claude-and-ides/).

## Official documentation

- [LangChain: Model Context Protocol](https://docs.langchain.com/oss/python/langchain/mcp)
- [MCP: architecture overview](https://modelcontextprotocol.io/docs/learn/architecture)
- [MCP: security best practices](https://modelcontextprotocol.io/specification/latest/basic/security_best_practices)
- [Python pathlib: Path.resolve](https://docs.python.org/3/library/pathlib.html#pathlib.Path.resolve)
