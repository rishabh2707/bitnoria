---
title: Setting Up Your MCP Development Environment
description: Step-by-step setup for the MCP course - Python virtual environment, the MCP Python SDK v2, LangChain, Node.js for the MCP Inspector, an OpenAI API key, the project folder layout and a script that verifies everything works.
---

**Phase 1 – Foundations.** This lesson prepares your machine for the rest of the course. It takes about 15 minutes. At the end you will run a script that confirms the MCP SDK, LangChain and your API key all work.

**What you need:**

- **Python 3.10 or newer** (`python3 --version`). The course was tested with Python 3.12.
- **Node.js 18 or newer** (`node --version`), only for the MCP Inspector, a browser-based testing tool.
- A code editor. **VS Code** is recommended because lesson 13 uses its built-in MCP support.
- An **OpenAI API key** for the agent lessons (11 onwards). Building and testing servers in lessons 5–10 needs **no API key at all**.

## Step 1: Create the project folder and virtual environment

```bash
mkdir mcp-course
cd mcp-course

python3 -m venv .venv

# macOS / Linux
source .venv/bin/activate

# Windows (PowerShell)
.venv\Scripts\Activate.ps1
```

Your prompt should now start with `(.venv)`. Activate the environment again in every new terminal.

## Step 2: Install the packages

Save as `requirements.txt`:

```text
# MCP Python SDK v2 (server + client + `mcp` CLI)
mcp[cli]>=2.4,<3

# Agents (lesson 11+)
langchain>=1.7,<2
langchain-openai>=1.8
langgraph>=1.3
fastmcp>=4.2          # required by langchain.mcp.MCPAdapter

# Utilities
python-dotenv>=1.0
pydantic>=2.7

# Used in later lessons
httpx>=0.27           # lesson 16 – calling REST APIs
sqlglot>=25           # lesson 14 – SQL validation
pytest>=8             # lesson 14, 18 – tests
uvicorn>=0.30         # lesson 16, 19 – serving HTTP apps
streamlit>=1.40       # lesson 11 – optional chat UI
```

Install:

```bash
pip install --upgrade pip
pip install -r requirements.txt
```

:::tip[Using uv?]
[uv](https://docs.astral.sh/uv/) is a fast Python package manager, and the official MCP docs use it. `uv venv && uv pip install -r requirements.txt` works the same way. Use whichever your team prefers.
:::

### What each package does

| Package | Role in this course |
| --- | --- |
| `mcp` | The **official MCP Python SDK**: `MCPServer` to build servers, `Client` to connect to them, and the `mcp` CLI |
| `langchain` | Agent framework: `create_agent`, and `langchain.mcp.MCPAdapter` to load MCP tools |
| `langchain-openai` | OpenAI chat models for LangChain |
| `langgraph` | Runtime under LangChain agents: memory (checkpointers) and human-in-the-loop interrupts |
| `fastmcp` | Client library used internally by `MCPAdapter` |
| `python-dotenv` | Loads API keys from a `.env` file |

## Step 3: A note on SDK versions (read this once)

MCP and its libraries move quickly. This course uses the **current major versions**:

| You will see in this course | Older tutorials (SDK v1.x) may show |
| --- | --- |
| `from mcp.server import MCPServer` | `from mcp.server.fastmcp import FastMCP` |
| `mcp = MCPServer("name")` | `mcp = FastMCP("name")` |
| `from mcp import Client` | `ClientSession` + `stdio_client(...)` context managers |
| `from langchain.mcp import MCPAdapter` | `from langchain_mcp_adapters.client import MultiServerMCPClient` |
| Python `logging` to stderr | `ctx.info(...)` (protocol logging, now deprecated) |

The decorators you will write most often look the same in both versions: `@mcp.tool()`, `@mcp.resource(...)` and `@mcp.prompt()`. The concepts are identical too.

:::caution[Do not mix major versions]
At the time of writing, `langchain-mcp-adapters` (`MultiServerMCPClient`) requires `mcp<2` and fails to import with the v2 SDK. If your company standardises on it, pin `mcp<2` and use the v1 imports from the right-hand column. Do not install both stacks into one virtual environment.
:::

Check the installed version at any time:

```bash
mcp version
```

## Step 4: Install Node.js for the MCP Inspector

The **MCP Inspector** is the official visual tool for testing servers: you can list tools, call them with a form, and see the raw JSON-RPC messages. It runs with `npx`, so you only need Node.js:

```bash
node --version   # v18 or newer
npx @modelcontextprotocol/inspector --help
```

If you do not have Node.js, install the LTS version from [nodejs.org](https://nodejs.org/) or with your package manager (`brew install node`, `winget install OpenJS.NodeJS.LTS`). You will use the Inspector in lesson 5.

## Step 5: Get an OpenAI API key

The agent lessons use an OpenAI model through LangChain.

1. Go to [platform.openai.com](https://platform.openai.com/) and sign in.
2. Open **Settings → Billing** and add a small credit (**$5 is plenty for this course**).
3. Open **API keys → Create new secret key** and copy the key (it starts with `sk-`).

Create a file called `.env` in the project root:

```bash
OPENAI_API_KEY=sk-your-key-here
MODEL=openai:gpt-4.1-mini
```

`MODEL` uses LangChain's `provider:model` format. Every agent in the course reads it, so you can switch models without changing code.

:::tip[Other model providers]
MCP is model-agnostic. To use Anthropic Claude instead, run `pip install langchain-anthropic`, add `ANTHROPIC_API_KEY=...` to `.env` and set `MODEL=anthropic:claude-sonnet-5-6`. Azure OpenAI, Google Gemini, AWS Bedrock and local models (Ollama) work the same way through their LangChain integration packages.
:::

Protect your secrets. Create `.gitignore` now:

```text
.venv/
.env
__pycache__/
*.db
workspace/
outbox/
```

:::danger[Never commit `.env`]
API keys in git history are a common source of leaks, and bots scan public repositories within minutes. Keep keys in `.env` locally and in a secret manager in production (lesson 19).
:::

## Step 6: Create the project layout

You will add files lesson by lesson. This is where they go:

```text
mcp-course/
├── .env                    # API keys (never commit)
├── requirements.txt
├── verify_setup.py         # this lesson
├── hello/                  # lesson 5 – first server and clients
├── support/                # lessons 6–15 – the running example
│   ├── data/
│   │   ├── orders.json
│   │   └── policies/       # refund.md, warranty.md
│   ├── order_server.py     # tools, resources, prompts
│   ├── agent.py            # LangChain agent (lesson 11)
│   ├── fs_server.py        # sandboxed files (lesson 12)
│   └── outbox_server.py    # human-in-the-loop email (lesson 15)
├── inventory/              # lesson 9 – lifespan and progress
├── fintech/                # lesson 14 – read-only database server + tests
├── tickets/                # lesson 16 – wrapping a REST API
├── secure/                 # lesson 17 – authentication
├── deploy/                 # lesson 19 – Docker and production app
└── capstone/               # lesson 20
```

```bash
mkdir -p hello support/data/policies inventory fintech/tests tickets secure deploy capstone
```

## Step 7: Verify everything

Save as `verify_setup.py`:

```python
"""Check that the MCP course environment is ready."""
import asyncio
import os
import sys
import warnings
from importlib.metadata import PackageNotFoundError, version

from dotenv import load_dotenv

load_dotenv()
REQUIRED = ["mcp", "langchain", "langchain-openai", "langgraph", "fastmcp", "python-dotenv", "pydantic"]


def check_packages() -> bool:
    ok = True
    for name in REQUIRED:
        try:
            print(f"  ✓ {name:18} {version(name)}")
        except PackageNotFoundError:
            print(f"  ✗ {name:18} NOT INSTALLED")
            ok = False
    return ok


async def check_mcp() -> bool:
    from mcp import Client
    from mcp.server import MCPServer

    server = MCPServer("setup-check")

    @server.tool()
    def ping() -> str:
        """Health check."""
        return "pong"

    async with Client(server) as client:  # in-memory: no subprocess, no network
        result = await client.call_tool("ping", {})
        print(f"  ✓ MCP server and client work: ping -> {result.content[0].text}")
    return True


def check_langchain_mcp() -> bool:
    from langchain_core._api import LangChainBetaWarning

    warnings.filterwarnings("ignore", category=LangChainBetaWarning)
    from langchain.mcp import MCPAdapter  # noqa: F401

    print("  ✓ langchain.mcp.MCPAdapter is importable")
    return True


def check_openai_key() -> bool:
    key = os.getenv("OPENAI_API_KEY", "")
    if key.startswith("sk-"):
        print(f"  ✓ OPENAI_API_KEY found (…{key[-4:]}), MODEL={os.getenv('MODEL', 'openai:gpt-4.1-mini')}")
        return True
    print("  ! OPENAI_API_KEY not set - needed from lesson 11 (agents). Servers work without it.")
    return True


if __name__ == "__main__":
    print(f"Python {sys.version.split()[0]}")
    if sys.version_info < (3, 10):
        sys.exit("  ✗ Python 3.10+ is required")
    print("Packages:")
    results = [check_packages()]
    print("Checks:")
    results += [asyncio.run(check_mcp()), check_langchain_mcp(), check_openai_key()]
    print("\nAll good - you are ready for the course!" if all(results) else "\nFix the items marked ✗ above.")
```

Run it:

```bash
python verify_setup.py
```

Expected output (your versions may be newer):

```text
Python 3.12.15
Packages:
  ✓ mcp                2.4.1
  ✓ langchain          1.7.1
  ✓ langchain-openai   1.8.11
  ✓ langgraph          1.3.6
  ✓ fastmcp            4.2.12
  ✓ python-dotenv      1.2.5
  ✓ pydantic           2.14.4
Checks:
  ✓ MCP server and client work: ping -> pong
  ✓ langchain.mcp.MCPAdapter is importable
  ✓ OPENAI_API_KEY found (…a1b2), MODEL=openai:gpt-4.1-mini

All good - you are ready for the course!
```

The `check_mcp` function is already a full MCP round trip. It creates a server with one tool, connects a client to it **in memory**, and calls the tool. You will use this in-memory pattern a lot for fast tests.

:::note[About the INFO log lines]
The SDK logs each request at `INFO` level, so you may see lines like `Processing request of type CallToolRequest`. They are harmless. Lesson 9 shows how to make them quieter with `MCPServer(..., log_level="WARNING")`.
:::

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `ModuleNotFoundError: No module named 'mcp'` | The virtual environment is not active | `source .venv/bin/activate`, then reinstall |
| `ModuleNotFoundError: mcp.server.fastmcp` | A v1 tutorial import with the v2 SDK | Use `from mcp.server import MCPServer` |
| `ImportError: cannot import name 'RequestContext'` | `langchain-mcp-adapters` installed with `mcp` v2 | Uninstall it and use `langchain.mcp.MCPAdapter` (or pin `mcp<2` everywhere) |
| `ImportError ... fastmcp` when importing `MCPAdapter` | `fastmcp` not installed | `pip install fastmcp` |
| `npx: command not found` | Node.js is not installed | Install Node.js LTS |
| `OPENAI_API_KEY not set` | `.env` missing or in the wrong folder | Put `.env` in the folder you run Python from |

## Check your understanding

1. Which lessons need an OpenAI API key, and which do not?
2. What is the v2 equivalent of `from mcp.server.fastmcp import FastMCP`?
3. Why should `langchain-mcp-adapters` and `mcp>=2` not be installed together (at the time of writing)?
4. What does the `MODEL` environment variable control?

<details>
<summary>Show answers</summary>

1. Building, running and testing MCP servers and Python clients (lessons 5–10) needs no LLM key. Agents (lesson 11 onwards) need a model provider key, OpenAI by default.
2. `from mcp.server import MCPServer`, then `mcp = MCPServer("name")`.
3. The current `langchain-mcp-adapters` release requires `mcp<2` and fails to import with the v2 SDK. Choose one stack: SDK v2 with `langchain.mcp.MCPAdapter` (this course), or SDK v1 with `MultiServerMCPClient`.
4. The chat model the agents use, in LangChain's `provider:model` format, for example `openai:gpt-4.1-mini` or `anthropic:claude-sonnet-5-6`. You can change models without changing code.

</details>

## Key takeaways

- One virtual environment with **`mcp[cli]` v2**, **LangChain v1**, `langchain-openai`, `fastmcp` and `python-dotenv` covers the whole course.
- The **MCP Inspector** (`npx @modelcontextprotocol/inspector`) needs Node.js and is your main debugging tool.
- Keys live in **`.env`**, which is never committed. `MODEL` makes the LLM provider configurable.
- The SDK renamed `FastMCP` to **`MCPServer`** in v2. The concepts and decorators are the same.

**Next:** [Your First MCP Server](../../phase-2-building-servers/05-your-first-mcp-server/).

## Official documentation

- [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk)
- [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector)
- [LangChain – Model Context Protocol](https://docs.langchain.com/oss/python/langchain/mcp)
- [OpenAI API keys](https://platform.openai.com/api-keys)
