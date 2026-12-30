---
title: Your First MCP Server
description: Build a working MCP server in Python with the official SDK - define tools with a decorator, understand how type hints become JSON schemas, run it over stdio, and test it three ways - an in-memory client, a stdio client and the MCP Inspector.
---

**Phase 2 is where you build. Over five lessons you write real MCP servers, starting with the smallest useful one and ending with a production-shaped server that has shared resources, structured data and progress reporting.**

In this lesson you write a server with two tools, then talk to it from code and from a visual debugger. The server is deliberately simple, so the focus stays on the **mechanics**: how a Python function turns into something any AI application can discover and call.

## What you are building

| Piece | File | Role |
| --- | --- | --- |
| Server | `hello_server.py` | Exposes two tools: `add` and `convert_currency` |
| In-memory client | `client_inmemory.py` | Calls the server inside the same Python process (fast checks, tests) |
| stdio client | `client_stdio.py` | Launches the server as a subprocess, the way Claude Desktop or VS Code does |
| Inspector | `mcp dev` | A browser UI to click through tools by hand |

![Three ways to talk to hello_server: The same hello_server.py can be reached by client_inmemory.py in the same process, by client_stdio.py over stdin and stdout, and by the MCP Inspector in the browser through a stdio proxy.](../images/mcp-hello-server-clients.svg)

Make sure you finished the [setup lesson](../../phase-1-foundations/04-setup/) and your virtual environment is active. Create a folder for this lesson:

```bash
mkdir hello-mcp && cd hello-mcp
```

## Step 1: write the server

Save as `hello_server.py`:

```python
"""My first MCP server: two small tools exposed over stdio."""
from mcp.server import MCPServer

mcp = MCPServer("hello-server")

# Fixed demo rates. A real server would call a rates API.
RATES_TO_USD = {"USD": 1.0, "EUR": 1.08, "GBP": 1.27, "INR": 0.012}


@mcp.tool()
def add(a: float, b: float) -> float:
    """Add two numbers and return the sum."""
    return a + b


@mcp.tool()
def convert_currency(amount: float, from_currency: str, to_currency: str) -> dict:
    """Convert an amount between USD, EUR, GBP and INR using fixed demo rates."""
    src, dst = from_currency.upper(), to_currency.upper()
    if src not in RATES_TO_USD or dst not in RATES_TO_USD:
        return {"error": f"Supported currencies: {sorted(RATES_TO_USD)}"}
    converted = amount * RATES_TO_USD[src] / RATES_TO_USD[dst]
    return {"amount": amount, "from": src, "to": dst, "converted": round(converted, 2)}


if __name__ == "__main__":
    mcp.run()  # stdio is the default transport
```

That is a complete MCP server. Here is what each part does:

| Line | What it does |
| --- | --- |
| `MCPServer("hello-server")` | Creates the server. The name is sent to clients during connection, so they can show which server a tool came from. |
| `@mcp.tool()` | Registers the function as an MCP **tool**. Clients can now discover and call it. |
| Function name | Becomes the tool name (`add`, `convert_currency`). |
| Docstring | Becomes the tool **description**. The LLM reads it to decide *when* to call the tool. |
| Type hints | Become the tool's **input schema** (JSON Schema). The SDK validates arguments against it before your code runs. |
| `mcp.run()` | Starts serving. With no arguments it uses the **stdio** transport: JSON-RPC messages over stdin/stdout. |

:::tip[Think of it like FastAPI for AI]
If you have used FastAPI, this will feel familiar. A decorator registers a function, type hints drive validation and documentation, and the framework handles the protocol. The difference is the consumer: an LLM-powered application instead of a browser or a mobile app.
:::

:::note[SDK version]
This course uses the MCP Python SDK **2.x**, where the high-level server class is `MCPServer`. Older tutorials (SDK 1.x) write `from mcp.server.fastmcp import FastMCP`. The ideas are identical, but that import no longer exists in 2.x. See the [setup lesson](../../phase-1-foundations/04-setup/) for details.
:::

### What happens if you run it directly?

```bash
python hello_server.py
```

Nothing visible happens. The process waits silently. That is correct: a stdio server waits for a **client** to write JSON-RPC messages to its stdin. Press `Ctrl+C` to stop it. You almost never run a stdio server by hand. A client launches it for you.

## Step 2: test it in memory

The quickest way to check a server is to connect a client **in the same Python process**. There is no subprocess and no network port. Save as `client_inmemory.py`:

```python
"""Talk to the server in-process: no subprocess, no port. Ideal for quick checks and tests."""
import asyncio

from mcp import Client

from hello_server import mcp


async def main():
    async with Client(mcp) as client:
        tools = await client.list_tools()
        for tool in tools.tools:
            print(f"{tool.name}: {tool.description}")
            print(f"  input schema: {tool.input_schema}")

        result = await client.call_tool("add", {"a": 2, "b": 3})
        print("add ->", result.content[0].text)

        result = await client.call_tool(
            "convert_currency", {"amount": 100, "from_currency": "EUR", "to_currency": "INR"}
        )
        print("convert ->", result.content[0].text)


asyncio.run(main())
```

Run it:

```bash
python client_inmemory.py
```

Expected output:

```
add: Add two numbers and return the sum.
  input schema: {'type': 'object', 'properties': {'a': {'type': 'number'}, 'b': {'type': 'number'}}, 'required': ['a', 'b']}
convert_currency: Convert an amount between USD, EUR, GBP and INR using fixed demo rates.
  input schema: {'type': 'object', 'properties': {'amount': {'type': 'number'}, 'from_currency': {'type': 'string'}, 'to_currency': {'type': 'string'}}, 'required': ['amount', 'from_currency', 'to_currency']}
add -> 5.0
convert -> {"amount":100.0,"from":"EUR","to":"INR","converted":9000.0}
```

Look closely at the output. It is exactly what an AI application sees:

1. **`list_tools()`** is **discovery**. The client did not know the tools in advance. It asked the server. This is what makes MCP plug-and-play: add a tool to the server, and every connected client sees it on the next listing.
2. **`input_schema`** was generated from your type hints. `float` became `"number"`, `str` became `"string"`, and parameters without defaults are `required`. An LLM uses this schema to produce valid arguments.
3. **`call_tool(name, arguments)`** executes the tool. The result comes back as a list of **content blocks**. Here there is one text block, so you read `result.content[0].text`.

:::tip[Why `Client` is async]
MCP is a message protocol. A client can have several requests in flight and receive notifications (such as progress) at any time. The Python SDK is therefore built on `asyncio`, and you use `async with` and `await`. Inside a sync script, wrap the code in `asyncio.run(main())` as shown.
:::

## Step 3: test it over stdio, like a real host

In production, hosts such as Claude Desktop, VS Code or your own agent **launch the server as a subprocess** and talk to it over stdin/stdout. Do the same from Python. Save as `client_stdio.py`:

```python
"""Launch the server as a subprocess and talk to it over stdin/stdout."""
import asyncio
import sys
from pathlib import Path

from mcp import Client, StdioServerParameters

SERVER = Path(__file__).parent / "hello_server.py"


async def main():
    params = StdioServerParameters(command=sys.executable, args=[str(SERVER)])
    async with Client(params) as client:
        tools = await client.list_tools()
        print("Tools:", [t.name for t in tools.tools])

        result = await client.call_tool("add", {"a": 40, "b": 2})
        print("40 + 2 =", result.content[0].text)


asyncio.run(main())
```

```bash
python client_stdio.py
```

Expected output:

```
Tools: ['add', 'convert_currency']
40 + 2 = 42.0
```

`StdioServerParameters` describes **how to start** the server: a command and its arguments. `sys.executable` is the Python interpreter that is running the client, so the server runs inside the same virtual environment. When the `async with` block exits, the client shuts the subprocess down.

| | In-memory `Client(mcp)` | stdio `Client(StdioServerParameters(...))` |
| --- | --- | --- |
| Speed | Instant | Starts a process (about 1 second) |
| Realism | Skips the transport | Same path as Claude Desktop / VS Code |
| Best for | Unit tests, quick checks while coding | Integration tests, checking the server starts cleanly |
| Catches | Logic bugs, schema problems | Plus import errors, missing env vars, stdout pollution |

:::caution[Use an absolute path to the server]
Hosts start your server from **their** working directory, not yours. A relative path like `args=["hello_server.py"]` breaks as soon as the client runs from a different folder. Build the path from `__file__` as above, or use a full absolute path in config files.
:::

## Step 4: explore it with the MCP Inspector

The **MCP Inspector** is the official visual debugger, a bit like Postman for MCP. It shows every tool, resource and prompt, lets you fill in arguments in a form, and displays raw responses and errors.

The SDK's CLI starts your server together with the Inspector:

```bash
mcp dev hello_server.py
```

You can also run the Inspector on its own, with Node.js installed, and point it at any server command:

```bash
npx @modelcontextprotocol/inspector python hello_server.py
```

A browser tab opens. Then:

1. Click **Connect**. The Inspector launches your server over stdio.
2. Open the **Tools** tab and click **List Tools**. You see `add` and `convert_currency` with their descriptions.
3. Select `convert_currency`, enter `amount = 250`, `from_currency = usd`, `to_currency = gbp`, and click **Run Tool**.
4. Try an unsupported currency such as `JPY` and look at the response.

| Use the Inspector when | Use a Python client when |
| --- | --- |
| You want to see exactly what a host will see | You want repeatable checks (tests, CI) |
| You are debugging descriptions and schemas | You are scripting many calls |
| You are demoing a server to a colleague | You are building the real application |

:::tip[Make the Inspector your first stop]
When an agent "does not use" your tool, or uses it wrongly, open the Inspector before blaming the model. Nine times out of ten the description is vague, a parameter name is unclear, or the schema is not what you expected.
:::

## How a tool call travels

Behind `call_tool` there is a small, predictable exchange of JSON-RPC messages:

![What happens on the wire: The client initializes and the server returns its name and capabilities. The client lists tools and receives add and convert_currency with input schemas. It calls add with a=2 and b=3; the SDK validates the arguments against the schema, runs add, and returns the text 5.0.](../images/mcp-hello-server-sequence.svg)

You never write these messages yourself. The SDK handles them on both sides. Knowing they exist helps you read Inspector logs and error messages.

## A first look at a design problem

`convert_currency` returns `{"error": ...}` for unsupported currencies. Call it with `JPY` and the client receives a **successful** result that happens to contain an error message. The model has to notice that by reading the text. This works, but there is a better way: tell the protocol that the call **failed**, so the client and model know for sure. You will fix this with `ToolError` in the [next lesson](../06-designing-good-tools/), along with other habits that separate a demo server from a production one.

## Common errors

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `ModuleNotFoundError: No module named 'mcp.server.fastmcp'` | Code written for SDK 1.x | Use `from mcp.server import MCPServer` |
| `ModuleNotFoundError: No module named 'mcp'` in the stdio client | The server started with a different Python | Use `command=sys.executable`, or the venv's full Python path |
| Client hangs, then times out | Server crashed at startup, or prints to stdout | Run `python hello_server.py` by hand to see the traceback. See [lesson 8](../08-transports-stdio-and-http/) |
| Tool missing from `list_tools()` | Forgot the `()` in `@mcp.tool()`, or the function is defined after `mcp.run()` | Use `@mcp.tool()` and define all tools before `run()` |
| `mcp: command not found` | CLI extra not installed | `pip install "mcp[cli]"` |

## Check your understanding

1. Which parts of a Python function does the SDK turn into the tool's name, description and input schema?
2. Why does `python hello_server.py` appear to "do nothing"?
3. When would you choose the in-memory client over the stdio client, and the other way round?
4. Why should a stdio client use `sys.executable` and an absolute server path?

<details>
<summary>Show answers</summary>

1. The **function name** becomes the tool name, the **docstring** becomes the description, and the **type hints** (plus defaults) become the JSON input schema.
2. A stdio server waits for JSON-RPC messages on stdin from a client. Nothing is printed because stdout is reserved for protocol messages.
3. **In-memory** is best for fast unit tests and quick checks, because it skips process start-up and transport. **stdio** is best for integration tests, because it exercises the same start-up path real hosts use. It catches import errors, missing environment variables and stdout pollution.
4. `sys.executable` makes the server run in the same virtual environment, so `mcp` is importable. An absolute path works no matter which working directory the host starts from.

</details>

## Key takeaways

- An MCP server is a normal Python program. `MCPServer` plus `@mcp.tool()` is enough to expose functions to any MCP-compatible AI application.
- **Name, docstring and type hints are the tool's interface.** The SDK generates the schema, and the LLM reads the description.
- `list_tools()` is discovery and `call_tool()` is execution. Clients learn your capabilities at runtime, so nothing is hard-coded on their side.
- Test in three layers: **in-memory** (fast), **stdio** (realistic) and the **Inspector** (visual).
- A stdio server stays silent and waits for a client. Never run it "to see if it works". Connect a client instead.

**Next:** [Designing Good Tools](../06-designing-good-tools/).

## Official documentation

- [MCP: build an MCP server](https://modelcontextprotocol.io/docs/develop/build-server)
- [MCP Python SDK (GitHub)](https://github.com/modelcontextprotocol/python-sdk)
- [MCP specification: tools](https://modelcontextprotocol.io/specification/latest/server/tools)
- [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector)
