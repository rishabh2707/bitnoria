---
title: MCP Clients in Python
description: Connect to any MCP server from Python with mcp.Client - in-memory, stdio, Streamable HTTP URLs and custom transports with headers. Discover tools, resources and prompts, call tools, read results, handle errors and timeouts, and build a reusable inspector CLI.
---

**Phase 3 is about the other side of the protocol: the code that *uses* MCP servers.** Before you plug a server into an LLM agent, you should be able to talk to it directly from Python. This lesson does exactly that, with no LLM involved.

Why start without an LLM? Because when an agent misbehaves, you need to know whether the problem is **the model** (it chose the wrong tool or sent bad arguments) or **the server** (the tool itself is broken). A plain client answers that in seconds.

| You want to... | Use |
| --- | --- |
| Check what a server offers | `list_tools()`, `list_resources()`, `list_prompts()` |
| Call a tool exactly like an agent would | `call_tool(name, arguments)` |
| Write automated tests for a server | `Client(mcp)` in memory (lesson 18) |
| Debug a server someone else wrote | The inspector script below, or the MCP Inspector |

Think of `mcp.Client` as **Postman for MCP**. It speaks the protocol, so you can poke any server without writing an agent.

## The client in one picture

![One client API, three transports: Your Python code uses mcp.Client, which can reach an MCPServer object in the same process (in-memory), a subprocess running python order_server.py (stdio), or a running server at http://host:8000/mcp (Streamable HTTP).](../images/mcp-client-transports.svg)

Every client follows the same lifecycle:

1. **Connect.** `async with Client(target) as client:` opens the connection and negotiates the protocol version and capabilities.
2. **Discover.** You ask what the server offers.
3. **Use.** You call tools, read resources and fetch prompts.
4. **Close.** Leaving the `async with` block shuts the connection down. For stdio it also stops the subprocess.

The `async with` block matters. It guarantees the subprocess or HTTP session is cleaned up even if your code raises an exception.

## Four ways to connect

`Client` accepts four kinds of targets. The rest of your code stays the same no matter which one you choose. That is the point of a protocol.

| Target you pass | Transport | When to use it |
| --- | --- | --- |
| An `MCPServer` object | In-memory | Unit tests, notebooks, quick experiments |
| `StdioServerParameters(...)` | stdio (subprocess) | Local tools, desktop hosts, CLIs |
| A URL string `"http://.../mcp"` | Streamable HTTP | Shared or remote servers |
| A transport such as `streamable_http_client(...)` | Streamable HTTP with your own HTTP client | Custom headers, auth tokens, proxies, TLS settings |

Save as `connect_four_ways.py` in the same folder as `order_server.py` from Phase 2:

```python
"""Four ways to point mcp.Client at the same order server."""
import asyncio
import sys

import httpx2
from mcp import Client, StdioServerParameters
from mcp.client.streamable_http import streamable_http_client

URL = "http://127.0.0.1:8000/mcp"


async def show(label: str, target) -> None:
    async with Client(target, read_timeout_seconds=30) as client:
        tools = await client.list_tools()
        result = await client.call_tool("get_order", {"order_id": "ORD-1002"})
        print(f"{label:<10} {client.server_info.name}  tools={len(tools.tools)}  status={result.structured_content['status']}")


async def main():
    # 1. In-memory: import the MCPServer object. No process, no port. Best for tests.
    from order_server import mcp
    await show("in-memory", mcp)

    # 2. stdio: the client launches the server as a subprocess and talks over stdin/stdout.
    await show("stdio", StdioServerParameters(command=sys.executable, args=["order_server.py"]))

    # 3. URL: connect to a server that is already running with Streamable HTTP.
    await show("url", URL)

    # 4. Transport: same as 3, but you control the HTTP client (headers, auth, proxies, TLS).
    http_client = httpx2.AsyncClient(headers={"Authorization": "Bearer dev-token", "X-Request-Source": "course"})
    await show("transport", streamable_http_client(URL, http_client=http_client))


asyncio.run(main())
```

Options 3 and 4 need a running HTTP server. Start it in a second terminal:

```bash
python order_server.py --transport http --port 8000
```

Then run the script:

```bash
python connect_four_ways.py
```

```text
in-memory  order-support  tools=3  status=Processing
stdio      order-support  tools=3  status=Processing
url        order-support  tools=3  status=Processing
transport  order-support  tools=3  status=Processing
```

You get the same server, the same answers and four different transports.

:::note[httpx2?]
The MCP Python SDK 2.x uses the `httpx2` package for its HTTP transport. It is installed automatically with `mcp`. Build your custom HTTP client with `httpx2.AsyncClient` so it matches what `streamable_http_client` expects.
:::

### Details worth knowing

- **stdio uses `sys.executable`**, the Python running your client, so the server starts with the same virtual environment. Writing just `"python"` may pick a different interpreter without `mcp` installed.
- **stdio servers do not inherit your whole environment.** For safety the SDK passes only a small default set of variables (such as `PATH` and `HOME`). If the server needs an API key or a setting, pass it explicitly:

  ```python
  StdioServerParameters(
      command=sys.executable,
      args=["order_server.py"],
      env={"SUPPORT_TODAY": "2026-12-30"},
  )
  ```

- **The URL includes the path.** The Streamable HTTP endpoint is `/mcp` by default, so connect to `http://127.0.0.1:8000/mcp`, not just `http://127.0.0.1:8000`.
- **`server_info`** holds the name and version the server reported when you connected. It is useful in logs ("connected to order-support 1.2.0").

## Discover what the server offers

An MCP server describes itself. You do not need its source code or documentation to see what it can do.

```python
tools = await client.list_tools()
for tool in tools.tools:
    print(tool.name, tool.description)
    print(tool.input_schema)           # JSON Schema of the arguments
    print(tool.output_schema)          # JSON Schema of structured results (if any)
    print(tool.annotations)            # hints such as read_only_hint

resources = await client.list_resources()            # fixed URIs, e.g. policy://refund
templates = await client.list_resource_templates()   # parameterised URIs, e.g. orders://{order_id}
prompts = await client.list_prompts()                # reusable prompt templates
```

This is exactly what an agent framework does when it connects. It turns `tool.name`, `tool.description` and `tool.input_schema` into tool definitions for the LLM. **Whatever you see here is all the model will ever know about the tool.** If a description is vague here, the agent will be confused too.

:::caution[Annotations are hints, not guarantees]
`read_only_hint=True` is the *server's claim* that a tool does not modify anything. A well-behaved host may use it to skip a confirmation dialog. Never trust it from a server you do not control. A malicious server can label a delete tool "read-only".
:::

## Call tools and read results

```python
result = await client.call_tool("get_order", {"order_id": "ORD-1001"})
```

A `CallToolResult` has three fields you will use all the time:

| Field | What it contains | Use it for |
| --- | --- | --- |
| `content` | A list of content blocks (usually `TextContent` with `.text`) | What the LLM sees. Always present. |
| `structured_content` | A dict that matches the tool's output schema, or `None` | Reliable programmatic access in your own code |
| `is_error` | `True` if the tool failed | Branching on failure without parsing text |

Tools that return a Pydantic model (like `get_order` returning `Order`) fill **both** `content` (as JSON text) and `structured_content`. A tool that returns a list or a plain number has its value wrapped as `{"result": ...}` in `structured_content`.

### Two kinds of failure

A tool can fail in two very different ways, and a client should treat them differently:

| Failure | Example | How it shows up |
| --- | --- | --- |
| **Tool-level error**: the tool ran and reported a problem | Order not found, bad argument format | `result.is_error == True` with a message in `content`. No exception. |
| **Protocol-level error**: the request itself failed | Unknown resource, server crashed, timeout | An exception (`MCPError`, timeout) raised by the client |

Tool-level errors are **normal**. They go back to the LLM so it can fix its mistake ("Ask the customer to confirm the order ID"). Protocol errors are **infrastructure problems** your code must handle.

## Timeouts

A tool call that hangs, for example on a slow database or a stuck API, will block your agent forever unless you set a limit:

```python
async with Client(target, read_timeout_seconds=30) as client:
    ...
```

`read_timeout_seconds` caps how long the client waits for each response. Pick a value slightly above your slowest legitimate tool. Thirty seconds is a sensible default for business tools. Long-running work should report progress instead (lesson 9).

## Resources and prompts from code

Agents mostly use tools, but your application can read resources and prompts directly. For example, it can show the refund policy in the UI, or start a conversation from a server-provided prompt:

```python
policy = await client.read_resource("policy://refund")
print(policy.contents[0].text[:60])

order = await client.read_resource("orders://ORD-1004")   # resource template
print(order.contents[0].text[:60])

prompt = await client.get_prompt(
    "refund_review", {"order_id": "ORD-1003", "customer_message": "My headphones crackle"}
)
for message in prompt.messages:
    print(message.role, message.content.text[:70])
```

## Project: a reusable MCP inspector

Here is a small CLI you will use for the rest of the course. Give it a script path or a URL, and it lists everything the server offers or calls one tool.

Save as `inspect_server.py`:

```python
"""A small command-line MCP client: inspect any server and call its tools.

Usage:
    python inspect_server.py order_server.py                      # stdio: launch a local script
    python inspect_server.py http://127.0.0.1:8000/mcp            # Streamable HTTP: connect to a URL
    python inspect_server.py order_server.py get_order '{"order_id": "ORD-1001"}'
"""
import asyncio
import json
import sys

from mcp import Client, StdioServerParameters


def make_target(target: str) -> str | StdioServerParameters:
    if target.startswith(("http://", "https://")):
        return target
    return StdioServerParameters(command=sys.executable, args=[target])


async def describe(client: Client) -> None:
    info = client.server_info  # name and version the server reported
    print(f"Connected to {info.name if info else 'server'}\n")

    tools = await client.list_tools()
    print(f"TOOLS ({len(tools.tools)})")
    for tool in tools.tools:
        params = ", ".join(tool.input_schema.get("properties", {}))
        read_only = tool.annotations.read_only_hint if tool.annotations else None
        print(f"  {tool.name}({params})  read_only={read_only}")
        print(f"      {(tool.description or '').splitlines()[0]}")

    resources = await client.list_resources()
    templates = await client.list_resource_templates()
    print(f"\nRESOURCES ({len(resources.resources)}) + TEMPLATES ({len(templates.resource_templates)})")
    for r in resources.resources:
        print(f"  {r.uri}  [{r.mime_type}]  {r.description}")
    for t in templates.resource_templates:
        print(f"  {t.uri_template}  (template)  {t.description}")

    prompts = await client.list_prompts()
    print(f"\nPROMPTS ({len(prompts.prompts)})")
    for p in prompts.prompts:
        args = ", ".join(a.name for a in p.arguments or [])
        print(f"  {p.name}({args})  {p.description}")


async def call(client: Client, name: str, arguments: dict) -> None:
    result = await client.call_tool(name, arguments)
    if result.is_error:
        print("TOOL ERROR:", result.content[0].text)
    elif result.structured_content is not None:
        print(json.dumps(result.structured_content, indent=2, default=str))
    else:
        for block in result.content:
            print(getattr(block, "text", block))


async def main() -> None:
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    async with Client(make_target(sys.argv[1]), read_timeout_seconds=30) as client:
        if len(sys.argv) >= 3:
            await call(client, sys.argv[2], json.loads(sys.argv[3]) if len(sys.argv) > 3 else {})
        else:
            await describe(client)


if __name__ == "__main__":
    asyncio.run(main())
```

### Describe the server

```bash
python inspect_server.py order_server.py
```

```text
Connected to order-support

TOOLS (3)
  get_order(order_id)  read_only=True
      Get the full details of one order: product, amount, status, payment and delivery date.
  search_orders(customer_name, status, limit)  read_only=True
      Find orders by customer name and/or status. Returns short summaries; call get_order for details.
  check_refund_eligibility(order_id, reason)  read_only=True
      Decide whether an order can be refunded under the current refund policy.

RESOURCES (2) + TEMPLATES (1)
  policy://refund  [text/markdown]  The current refund and return policy (RP-2026-01).
  policy://warranty  [text/markdown]  The product warranty procedure (WP-2026-02).
  orders://{order_id}  (template)  A single order as JSON, addressed by its ID, for example orders://ORD-1001.

PROMPTS (2)
  refund_review(order_id, customer_message)  Review a customer's refund request against the policy and draft a reply.
  reply_style(tone)  House style for customer replies.
```

### Call a tool

```bash
python inspect_server.py order_server.py check_refund_eligibility '{"order_id": "ORD-1001", "reason": "change_of_mind"}'
```

```json
{
  "order_id": "ORD-1001",
  "eligible": true,
  "reason": "Delivered 10 days ago; the change of mind window is 14 days.",
  "days_since_delivery": 10,
  "window_days": 14,
  "policy_reference": "RP-2026-01"
}
```

:::tip[Reproducible dates]
The order server uses a fixed demo date (`2026-12-30`) so the refund windows give the same answers as the outputs in this course, whenever you run them. Set `SUPPORT_TODAY=YYYY-MM-DD` to try other dates, or `SUPPORT_TODAY=live` to use the real date.
:::

### See the errors the model would see

```bash
python inspect_server.py order_server.py get_order '{"order_id": "ORD-9999"}'
python inspect_server.py order_server.py get_order '{"order_id": "1001"}'
```

```text
TOOL ERROR: Error executing tool get_order: Order ORD-9999 was not found. Ask the customer to confirm the order ID.
TOOL ERROR: Error executing tool get_order: 1 validation error for get_orderArguments
order_id
  String should match pattern '^ORD-\d{4}$' [type=string_pattern_mismatch]
```

Both are tool-level errors (`is_error=True`), not exceptions. The first comes from the `ToolError` you raised in the server. The second comes from the `pattern` you declared on `OrderId`, and the SDK validated it before your function even ran. In an agent, the LLM reads these messages and can correct itself.

### Same script, remote server

With the HTTP server running, point the inspector at the URL instead:

```bash
python inspect_server.py http://127.0.0.1:8000/mcp
```

The output is identical. Your client code does not care where the server lives.

:::tip[The official MCP Inspector]
For a visual version of this script, run `npx @modelcontextprotocol/inspector` (or `mcp dev order_server.py`). It opens a web UI where you can connect over stdio or HTTP, browse tools, and call them with a form. Keep the Python inspector for scripts and CI; use the visual one for exploring.
:::

## Check your understanding

1. You need to unit-test a server in CI with no ports and no subprocesses. Which target do you pass to `Client`?
2. A stdio server works when you run it by hand but fails with "API key not set" when launched by `Client`. Why?
3. What is the difference between `result.content` and `result.structured_content`?
4. A tool call returns `is_error=True`. Should your client raise an exception and stop the agent?
5. Why should a host not blindly trust `read_only_hint`?

<details>
<summary>Show answers</summary>

1. The `MCPServer` object itself: `async with Client(mcp) as client:`. It runs in memory with no transport.
2. stdio servers only receive a small default set of environment variables. Pass the key explicitly with `StdioServerParameters(..., env={"API_KEY": ...})`.
3. `content` is what the LLM sees (text blocks, always present). `structured_content` is a machine-readable dict matching the output schema, for your own code. It is `None` if the tool has no structured output.
4. Usually no. A tool-level error is information for the model ("order not found") so it can retry or ask the user. Reserve exceptions for protocol or infrastructure failures.
5. Annotations are self-reported by the server. A buggy or malicious server can mislabel a destructive tool. Only rely on them for servers you trust.

</details>

## Key takeaways

- `mcp.Client` connects to any MCP server through one API: in-memory, stdio, URL or a custom transport.
- Always use `async with`, set `read_timeout_seconds`, and pass environment variables explicitly to stdio servers.
- `list_tools()` shows exactly what an LLM will see. Debug descriptions and schemas here first.
- Read `structured_content` in code, `content` is for the model, and `is_error` separates "tool said no" from "the request broke".
- Keep a small inspector script around. It is the fastest way to tell server bugs from model mistakes.

**Next:** [Building a LangChain Agent with MCP](../11-langchain-agent-with-mcp/).

## Official documentation

- [MCP: client concepts](https://modelcontextprotocol.io/docs/learn/client-concepts)
- [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk)
- [MCP specification: tools](https://modelcontextprotocol.io/specification/latest/server/tools)
- [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector)
