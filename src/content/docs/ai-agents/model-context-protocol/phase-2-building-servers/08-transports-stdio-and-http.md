---
title: "Transports: stdio and HTTP"
description: Understand how MCP messages travel - stdio for local subprocess servers and Streamable HTTP for shared remote servers - make the Order Support server run on either with one flag, connect over HTTP from Python, and avoid the classic stdout and environment-variable pitfalls.
---

**So far your clients started the server themselves. Real deployments also need servers that run on their own, shared by many users and agents. This lesson covers the two standard MCP transports and when to use each.**

A **transport** is how JSON-RPC messages physically move between client and server. Your tools, resources and prompts do not change at all. Only the delivery mechanism does.

:::tip[An analogy]
The transport is like choosing between **talking to a colleague at your desk** and **calling a shared help line**. The conversation (the protocol) is the same. At your desk (stdio) it is private, instant and needs no setup, but only you can use it. The help line (HTTP) can serve the whole company, but it needs a phone number, access control and someone keeping it running.
:::

## The two transports

![MCP transports](../images/mcp-transports.svg)

| | **stdio** | **Streamable HTTP** |
| --- | --- | --- |
| How it works | The client **launches** the server as a subprocess. Messages go over stdin/stdout. | The server runs **independently** and listens on a URL such as `http://host:8000/mcp`. The client sends HTTP POSTs. |
| Who runs the server | The host (Claude Desktop, VS Code, your agent) | You, as a service (VM, container, Kubernetes) |
| Clients per server | One. Each client gets its own process. | Many clients share one server |
| Network | None. Local only. | Network, so you need TLS and authentication |
| Credentials | Usually the **user's own** (env vars, local files) | The **service's** credentials, plus per-user auth |
| Setup | Zero. Just a command. | Deployment, URL, monitoring |
| Typical use | Developer tools, local files, personal assistants, prototypes | Company-wide data services, SaaS integrations, multi-agent systems |

:::note[What about SSE?]
Older MCP servers used an "HTTP + SSE" transport with two separate endpoints. It was replaced by **Streamable HTTP**, which uses a single endpoint and may still stream with Server-Sent Events when needed. Use Streamable HTTP for anything new. The SDK keeps SSE only for compatibility.
:::

### How to choose

![Choosing a transport: If the server needs data on the user's machine, use stdio. Otherwise, if several users, agents or machines will share it, use Streamable HTTP. Otherwise, if you need central control of secrets, logs and updates, use Streamable HTTP; if not, stdio is enough.](../images/mcp-transport-decision.svg)

Most teams build one server and **support both**: stdio for local development and personal use, HTTP for the shared deployment. That is what you do next.

## Make the server support both transports

Replace the last two lines of `order_server.py` (`if __name__ == "__main__": mcp.run()`) with:

```python
def main() -> None:
    import argparse

    parser = argparse.ArgumentParser(description="Order Support MCP server")
    parser.add_argument("--transport", choices=["stdio", "http"], default="stdio")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    if args.transport == "http":
        mcp.run(transport="streamable-http", host=args.host, port=args.port)
    else:
        mcp.run()


if __name__ == "__main__":
    main()
```

- The default stays **stdio**, so hosts that launch `python order_server.py` keep working.
- `--transport http` starts a web server (Uvicorn under the hood) that serves MCP at the path **`/mcp`**.
- `--host 127.0.0.1` listens on your machine only. Use `0.0.0.0` only inside a container or behind a proxy, and only with authentication ([lesson 17](../../phase-5-production/17-security-and-authentication/)).

### Run it over HTTP

In terminal 1:

```bash
SUPPORT_TODAY=2026-12-30 python order_server.py --transport http --port 8000
```

On Windows PowerShell, set the variable first with `$env:SUPPORT_TODAY="2026-12-30"`.

```
INFO:     Started server process [22355]
INFO:     Waiting for application startup.
INFO     StreamableHTTP session manager started
INFO:     Application startup complete.
INFO:     Uvicorn running on http://127.0.0.1:8000 (Press CTRL+C to quit)
```

The server now runs on its own. Any number of clients can connect to `http://127.0.0.1:8000/mcp`.

### Connect from Python

In terminal 2, save as `http_client.py`:

```python
"""Connect to an already-running order server over Streamable HTTP."""
import asyncio
import os

from mcp import Client

URL = os.getenv("ORDER_MCP_URL", "http://127.0.0.1:8000/mcp")


async def main():
    async with Client(URL) as client:
        tools = await client.list_tools()
        print("Tools:", [t.name for t in tools.tools])

        result = await client.call_tool("get_order", {"order_id": "ORD-1004"})
        print(result.structured_content)


asyncio.run(main())
```

```bash
python http_client.py
```

Expected output:

```
Tools: ['get_order', 'search_orders', 'check_refund_eligibility']
{'order_id': 'ORD-1004', 'customer_name': 'Sneha Reddy', 'product': 'Smart Watch', 'quantity': 1, 'amount': 8000.0, 'currency': 'INR', 'status': 'Shipped', 'payment_status': 'Paid', 'delivered_on': None}
```

Terminal 1 logs each request (`"POST /mcp HTTP/1.1" 200 OK`). Notice that the client code is **the same as before**, except that `Client` receives a **URL string**. The `Client` class picks the transport from what you pass:

| You pass to `Client(...)` | Transport |
| --- | --- |
| An `MCPServer` object | In-memory (same process) |
| `StdioServerParameters(command=..., args=...)` | stdio subprocess |
| A URL string `"http://.../mcp"` | Streamable HTTP |

You can also open the Inspector (`npx @modelcontextprotocol/inspector`), choose **Streamable HTTP** as the transport type, and enter `http://127.0.0.1:8000/mcp`.

:::note[Protocol versions and `server/discover`]
The latest MCP specification (**2026-07-28**) makes the protocol **stateless**. Instead of an `initialize` handshake that sets up a session, clients call `server/discover` and send the protocol version with each request. This makes HTTP servers much easier to scale behind a load balancer. You do not have to handle this yourself: `Client` uses `mode="auto"` by default, so it tries `server/discover` and falls back to the older `initialize` handshake for servers on earlier versions (2025-11-25 and before). [Lesson 19](../../phase-5-production/19-deploying-to-production/) shows how to run the server statelessly in production.
:::

## Pitfall 1: never write to stdout in a stdio server

With stdio, **stdout is the protocol channel**. Every byte the server writes there must be a valid JSON-RPC message. A stray `print()` corrupts the stream.

Save as `bad_server.py`:

```python
from mcp.server import MCPServer
mcp = MCPServer("bad")
@mcp.tool()
def hello(name: str) -> str:
    """Say hello"""
    print(f"DEBUG: called with {name}")
    return f"Hello {name}"
if __name__ == "__main__":
    print("Server starting...")
    mcp.run()
```

Connect with a stdio client (`Client(StdioServerParameters(command=sys.executable, args=["bad_server.py"]))`) and call `hello`. The client logs an error like this:

```
pydantic_core._pydantic_core.ValidationError: 1 validation error for union[JSONRPCRequest,JSONRPCNotification,JSONRPCResponse,JSONRPCError]
  Invalid JSON: expected value at line 1 column 1 [type=json_invalid, input_value='Server starting...', input_type=str]
```

The Python client skips the bad line and still gets the answer, so this bug is easy to miss in your own tests. Other hosts are stricter: they may drop the connection, hang or show a vague "server disconnected" error. **Treat any stdout output as a bug.**

The fix is to log to **stderr**. Hosts capture stderr into their log files, which is exactly where you want debug output. Save as `good_server.py`:

```python
import logging
import sys

from mcp.server import MCPServer

logging.basicConfig(stream=sys.stderr, level=logging.INFO)
log = logging.getLogger("good")

mcp = MCPServer("good")


@mcp.tool()
def hello(name: str) -> str:
    """Say hello"""
    log.info("hello called with %s", name)  # goes to stderr, never stdout
    return f"Hello {name}"


if __name__ == "__main__":
    log.info("Server starting...")
    mcp.run()
```

| Do | Don't |
| --- | --- |
| `logging` to `sys.stderr` | `print()` anywhere in the server |
| `print(..., file=sys.stderr)` for quick debugging | Libraries that print banners or progress bars to stdout |
| Check host logs (Claude Desktop: `mcp*.log`; VS Code: the **Output** panel → MCP) | Assume "no error shown" means "no problem" |

Over **HTTP** stdout is not the protocol channel, so `print()` will not break anything there. Use logging anyway, so the same code is safe on both transports.

## Pitfall 2: stdio servers do not inherit your environment

When a client launches a stdio server, the SDK **does not pass your whole environment**. For safety it passes only a small default set of variables (such as `PATH` and `HOME`). Your `OPENAI_API_KEY`, `DATABASE_URL` or `SUPPORT_TODAY` will be **missing** in the server, even though they are set in your terminal.

Pass what the server needs explicitly:

```python
params = StdioServerParameters(
    command=sys.executable,
    args=[str(SERVER)],
    env={"SUPPORT_TODAY": "2026-12-30", "DATABASE_URL": os.environ["DATABASE_URL"]},
)
```

Host config files work the same way, with an `env` block per server (you will see this for VS Code and Claude in [lesson 13](../../phase-3-agents/13-mcp-in-vscode-claude-and-ides/)):

```json
{
  "mcpServers": {
    "orders": {
      "command": "/full/path/to/.venv/bin/python",
      "args": ["/full/path/to/order_server.py"],
      "env": { "SUPPORT_TODAY": "2026-12-30" }
    }
  }
}
```

:::caution[This is a feature, not a bug]
Not leaking every secret in your shell into every server you launch is good security. Give each server **only** the variables it needs, and never put real secrets in config files that are committed to Git.
:::

An HTTP server, by contrast, reads the environment of wherever **you** start it (your terminal, a container, a systemd unit). Configure it like any other web service.

## Troubleshooting connections

| Symptom | Transport | Likely cause |
| --- | --- | --- |
| "Connection closed" right after start | stdio | Server crashed at import. Run `python order_server.py` by hand to see the traceback. |
| `ValidationError ... Invalid JSON` in client logs | stdio | Something printed to stdout |
| `KeyError` / `None` for a config value | stdio | Variable not passed in `env` |
| `Connection refused` | HTTP | Server not running, wrong port, or bound to a different host |
| `404 Not Found` | HTTP | Wrong path. The endpoint is `/mcp`, not `/`. |
| Works locally, fails from another machine | HTTP | Server bound to `127.0.0.1`, or a firewall. Never expose it without auth. |

## Check your understanding

1. Your MCP server reads files from the user's laptop. Which transport fits, and why?
2. Five agents and twenty analysts should use one "finance data" server. Which transport, and what new concerns appear?
3. Why can a single `print("starting")` break a stdio server but not an HTTP server?
4. Your server works when you run it by hand but cannot find `DATABASE_URL` when VS Code launches it. Why?
5. What does `Client(...)` decide based on the argument you pass?

<details>
<summary>Show answers</summary>

1. **stdio**. It runs locally as the user, with access to their files and credentials. No network exposure is needed.
2. **Streamable HTTP**. One shared service serves many clients. New concerns are authentication and authorization, TLS, deployment, scaling, monitoring and protecting the service's own credentials.
3. On stdio, stdout carries the JSON-RPC messages, so any other output corrupts the stream. On HTTP, messages go over the HTTP connection and stdout is just a log.
4. stdio servers receive only a minimal default environment, not the parent's full environment. Add `DATABASE_URL` to the server's `env` in the host config, or to `StdioServerParameters(env=...)`.
5. The **transport**: an `MCPServer` object means in-memory, `StdioServerParameters` means a stdio subprocess, and a URL string means Streamable HTTP.

</details>

## Key takeaways

- A transport only moves messages. Your tools, resources and prompts work unchanged on every transport.
- **stdio** is for local, per-user servers launched by the host. **Streamable HTTP** is for shared, independently running services at `/mcp`.
- Support both with one flag, and use `mcp.run(transport="streamable-http", host=..., port=...)` for HTTP.
- On stdio, **never write to stdout**. Log to stderr.
- stdio servers get a **minimal environment**. Pass required variables explicitly with `env`.
- The latest spec (2026-07-28) is stateless (`server/discover`). The SDK client negotiates versions automatically.

**Next:** [Context, Lifespan and Progress](../09-context-lifespan-and-progress/).

## Official documentation

- [MCP specification: transports](https://modelcontextprotocol.io/specification/latest/basic/transports)
- [MCP: debugging](https://modelcontextprotocol.io/legacy/tools/debugging)
- [MCP Python SDK (GitHub)](https://github.com/modelcontextprotocol/python-sdk)
- [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector)
