---
title: Context, Lifespan and Progress
description: Give MCP servers production structure - open shared resources such as database connections once with a lifespan, reach them from tools through the injected Context, report progress for long-running tools, and log safely to stderr.
---

**This is the last lesson of Phase 2. It covers the server features that turn a demo into a well-behaved service: shared resources managed over the server's lifetime, access to request information inside tools, and progress updates for slow operations.**

The Order Support server loads a JSON file at import time. That is fine for a demo, but real servers talk to databases, HTTP APIs and caches. Opening a new database connection on **every tool call** is slow and wasteful. Opening it at import time gives you no clean shutdown. A **lifespan** solves both problems.

## The use case: an inventory server

You build a small **inventory server** for the same electronics store. It has two tools:

| Tool | What it shows |
| --- | --- |
| `check_stock(sku)` | Using a shared database connection from the lifespan, through `Context` |
| `reorder_report()` | A slow tool that reports **progress** while it scans every SKU |

![Lifespan and progress in the inventory server: At startup the lifespan opens one SQLite connection. check_stock reuses that connection and returns a StockLevel. reorder_report is called with a progress token; for each SKU the server sends a progress notification, then returns the list of low-stock items. At shutdown the lifespan closes the connection.](../images/mcp-lifespan-progress.svg)

## Lifespan: set up once, clean up once

A lifespan is an **async context manager** that the server runs once at startup and once at shutdown. Whatever it `yield`s becomes available to every tool call.

| Approach | Problem |
| --- | --- |
| Connect inside each tool | Slow (a new connection per call), and it can exhaust connection limits under load |
| Connect at module import time | No clean shutdown, and import fails if the database is down, which makes tests painful |
| **Lifespan** | Opens once, shares safely, closes cleanly, and is easy to swap in tests |

:::tip[An analogy]
A lifespan is like opening a shop. In the morning you unlock the door, switch on the till and set out stock **once**. Each customer (tool call) uses what is already there. In the evening you cash up and lock the door **once**. You would never rebuild the till for every customer.
:::

## The server

Save as `inventory_server.py`:

```python
"""Inventory MCP server: shared resources via lifespan, progress reporting and safe logging."""
import asyncio
import logging
import sqlite3
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path

from pydantic import BaseModel

from mcp.server import MCPServer
from mcp.server.mcpserver import Context
from mcp.server.mcpserver.exceptions import ToolError

# Log to stderr. On stdio, stdout belongs to the protocol.
logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("inventory")

DB_PATH = Path(__file__).parent / "inventory.db"
SEED = [("SKU-LAP-01", "Laptop", 12, 5), ("SKU-PHN-02", "Mobile Phone", 3, 10),
        ("SKU-HDP-03", "Headphones", 40, 15), ("SKU-WCH-04", "Smart Watch", 0, 5),
        ("SKU-TAB-05", "Tablet", 7, 8)]


@dataclass
class AppContext:
    db: sqlite3.Connection


@asynccontextmanager
async def lifespan(server: MCPServer) -> AsyncIterator[AppContext]:
    """Runs once at startup and once at shutdown, not once per tool call."""
    db = sqlite3.connect(DB_PATH, check_same_thread=False)
    db.row_factory = sqlite3.Row
    db.execute("CREATE TABLE IF NOT EXISTS stock(sku TEXT PRIMARY KEY, product TEXT, on_hand INT, reorder_level INT)")
    db.executemany("INSERT OR IGNORE INTO stock VALUES (?,?,?,?)", SEED)
    db.commit()
    log.info("Inventory database opened: %s", DB_PATH)
    try:
        yield AppContext(db=db)
    finally:
        db.close()
        log.info("Inventory database closed")


mcp = MCPServer("inventory", lifespan=lifespan)


class StockLevel(BaseModel):
    sku: str
    product: str
    on_hand: int
    reorder_level: int
    needs_reorder: bool


def _db(ctx: Context) -> sqlite3.Connection:
    return ctx.request_context.lifespan_context.db


def _to_level(row: sqlite3.Row) -> StockLevel:
    return StockLevel(**dict(row), needs_reorder=row["on_hand"] <= row["reorder_level"])


@mcp.tool()
def check_stock(sku: str, ctx: Context) -> StockLevel:
    """Get the current stock level for one SKU, for example SKU-LAP-01."""
    row = _db(ctx).execute("SELECT * FROM stock WHERE sku = ?", (sku.upper(),)).fetchone()
    if row is None:
        raise ToolError(f"Unknown SKU {sku}. Run reorder_report to see all SKUs, or ask for the exact SKU.")
    log.info("check_stock sku=%s request_id=%s", sku, ctx.request_id)
    return _to_level(row)


@mcp.tool()
async def reorder_report(ctx: Context) -> list[StockLevel]:
    """Scan every SKU and return the ones at or below their reorder level. Reports progress."""
    rows = _db(ctx).execute("SELECT * FROM stock ORDER BY sku").fetchall()
    low: list[StockLevel] = []
    for i, row in enumerate(rows, start=1):
        await asyncio.sleep(0.2)  # stands in for a slow supplier API call per SKU
        level = _to_level(row)
        if level.needs_reorder:
            low.append(level)
        await ctx.report_progress(i, len(rows), message=f"Checked {row['sku']}")
    return low


if __name__ == "__main__":
    mcp.run()
```

:::tip[Error messages are instructions]
The `ToolError` in `check_stock` tells the model what to do next ("Run reorder_report…"). Only point to tools that really exist on the server. A hint to a missing tool sends the model down a dead end.
:::

### Walkthrough

**1. The lifespan yields a typed object.** `AppContext` is a dataclass that holds everything tools share: here one database connection. In a real server it might also hold an HTTP client, a cache and a config object. Using a dataclass (rather than a dict) gives you autocompletion and type checking in every tool.

**2. `try` / `finally` guarantees clean-up.** The code after `yield` runs when the server shuts down, even after errors. Database connections, HTTP client pools and file handles are closed properly.

**3. Tools ask for `Context` by type.** Any tool parameter annotated with `Context` is **injected by the SDK** and is **not** part of the tool's input schema. The model never sees it and cannot fake it. Check this with `list_tools()`: `check_stock` has only `sku` in its schema.

**4. `ctx.request_context.lifespan_context`** is the object your lifespan yielded. The small `_db(ctx)` helper keeps tools readable.

**5. `ctx.request_id`** identifies the current request. Put it in your logs so you can follow one call through the system.

### What `Context` gives you

| Member | Use it for |
| --- | --- |
| `ctx.request_context.lifespan_context` | Shared resources from the lifespan (DB, HTTP clients, config) |
| `await ctx.report_progress(done, total, message=...)` | Progress updates for long-running tools |
| `ctx.request_id` | Correlating logs and traces for one request |
| `await ctx.read_resource(uri)` | Reading one of the server's own resources from inside a tool |
| `await ctx.notify_tools_changed()` | Telling clients the tool list changed (for example after enabling a feature) |

There are more advanced members too (asking the user for input, sampling the client's LLM). You will use the human-in-the-loop pattern in [Phase 4](../../phase-4-use-cases/15-human-in-the-loop-actions/).

## Progress for long-running tools

Some tools take seconds or minutes: generating a report, calling a slow supplier API, processing a large file. Without feedback, users and hosts cannot tell "working" from "stuck", and some clients give up.

`await ctx.report_progress(i, total, message=...)` sends a **progress notification** to the client during the call. It is sent only if the client asked for progress on that request. Otherwise it is a cheap no-op, so you can call it unconditionally.

Save as `progress_client.py` in the same folder:

```python
"""Call a long-running tool and print progress updates as they arrive."""
import asyncio
import sys

from mcp import Client, StdioServerParameters


async def on_progress(progress: float, total: float | None, message: str | None) -> None:
    print(f"  progress {progress:.0f}/{total:.0f}: {message}")


async def main():
    params = StdioServerParameters(command=sys.executable, args=["inventory_server.py"])
    async with Client(params) as client:
        result = await client.call_tool("check_stock", {"sku": "SKU-PHN-02"})
        print("check_stock ->", result.structured_content)

        print("reorder_report:")
        result = await client.call_tool("reorder_report", {}, progress_callback=on_progress)
        for item in result.structured_content["result"]:
            print(f"  REORDER {item['sku']} ({item['product']}): {item['on_hand']} left")


asyncio.run(main())
```

Run it from the folder that contains `inventory_server.py`:

```bash
python progress_client.py
```

Expected output (the server's log lines appear on stderr in between):

```
check_stock -> {'sku': 'SKU-PHN-02', 'product': 'Mobile Phone', 'on_hand': 3, 'reorder_level': 10, 'needs_reorder': True}
reorder_report:
  progress 1/5: Checked SKU-HDP-03
  progress 2/5: Checked SKU-LAP-01
  progress 3/5: Checked SKU-PHN-02
  progress 4/5: Checked SKU-TAB-05
  progress 5/5: Checked SKU-WCH-04
  REORDER SKU-PHN-02 (Mobile Phone): 3 left
  REORDER SKU-TAB-05 (Tablet): 7 left
  REORDER SKU-WCH-04 (Smart Watch): 0 left
```

- Passing `progress_callback=` to `call_tool` tells the server this client wants progress for this call.
- Updates arrive **while** the tool runs, about every 0.2 seconds here.
- The tool returns `list[StockLevel]`, so the result is wrapped as `structured_content["result"]`, as you saw in [lesson 6](../06-designing-good-tools/).

:::tip[Progress is for humans, not the model]
Progress notifications go to the **client application**, which can show a spinner or progress bar. They are not added to the LLM's context. The final result is what the model sees.
:::

## Logging: use Python logging, not protocol logging

MCP once had a **logging capability**: servers could send log messages to the client with `ctx.info(...)`, `ctx.warning(...)` and similar. In the **2026-07-28** specification this capability is **deprecated** (SEP-2577). The SDK still has these methods, but new code should not depend on them. Modern clients receive those messages only if they explicitly opt in on each request.

Use standard Python logging instead, exactly as the inventory server does:

```python
logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("inventory")
```

| Concern | Recommendation |
| --- | --- |
| Where | **stderr** (safe for stdio). Hosts collect it into their logs. In production, ship it to your log platform. |
| What | Tool name, important arguments, `request_id`, duration, outcome |
| What not | Secrets, tokens, full customer records, personal data |
| Noise | The SDK itself logs at `INFO`. Quiet it with `MCPServer("inventory", lifespan=lifespan, log_level="WARNING")`. |

You will add structured logs and tracing in [Phase 5](../../phase-5-production/18-testing-debugging-observability/).

## Sync or async tools?

Both work. `check_stock` is a normal `def`, and `reorder_report` is `async def`.

| Use `def` when | Use `async def` when |
| --- | --- |
| The work is quick and CPU-bound or uses a sync library (like `sqlite3`) | You `await` things: `report_progress`, async HTTP clients (`httpx.AsyncClient`), async DB drivers |
| | The tool waits on I/O for a long time and other requests should keep flowing |

:::caution[Don't block the event loop]
Inside `async def`, never call slow **blocking** code such as `time.sleep()`, `requests.get()` or a long-running sync query. It freezes every other request on the server. Use the async equivalent (`asyncio.sleep`, `httpx.AsyncClient`), or keep the tool as a plain `def`.
:::

## Exercises

**Exercise 1.** Add a fast `list_low_stock()` tool that returns all SKUs needing reorder **without** the delay or progress, and update `check_stock`'s error message to suggest it.

<details>
<summary>Show solution</summary>

```python
@mcp.tool()
def list_low_stock(ctx: Context) -> list[StockLevel]:
    """List all SKUs at or below their reorder level. Fast; use reorder_report for a full scan with progress."""
    rows = _db(ctx).execute("SELECT * FROM stock WHERE on_hand <= reorder_level ORDER BY sku").fetchall()
    return [_to_level(r) for r in rows]
```

</details>

**Exercise 2.** Make the database path configurable with an `INVENTORY_DB` environment variable, falling back to `inventory.db`. How would you pass it when a host launches the server over stdio?

<details>
<summary>Show solution</summary>

```python
import os

DB_PATH = Path(os.getenv("INVENTORY_DB", Path(__file__).parent / "inventory.db"))
```

stdio servers do not inherit your shell environment ([lesson 8](../08-transports-stdio-and-http/)), so pass it explicitly:

```python
params = StdioServerParameters(command=sys.executable, args=["inventory_server.py"],
                               env={"INVENTORY_DB": "/data/inventory.db"})
```

</details>

## Check your understanding

1. What is the advantage of opening the database in a lifespan instead of inside each tool, or at import time?
2. A tool has the signature `check_stock(sku: str, ctx: Context)`. What does the model see in the input schema?
3. Your tool calls `report_progress` but the client passed no `progress_callback`. What happens?
4. Why should new servers avoid `ctx.info()` for logging?
5. Why is `time.sleep(5)` inside an `async def` tool a problem?

<details>
<summary>Show answers</summary>

1. The connection is opened **once** and shared, which is fast and respects connection limits. It is closed cleanly on shutdown (`finally`). Import does not fail when the database is down, and tests can swap the lifespan.
2. Only `sku`. `Context` is injected by the SDK and hidden from the schema, so the model cannot supply or fake it.
3. Nothing breaks. The SDK sends progress only when the client requested it for that call, so the call is a cheap no-op.
4. The protocol's logging capability is deprecated in the 2026-07-28 specification (SEP-2577), and modern clients only receive those messages if they opt in. Use Python `logging` to stderr.
5. It blocks the event loop, so the whole server freezes for 5 seconds and other requests wait. Use `await asyncio.sleep(5)` or make the tool a plain `def`.

</details>

## Key takeaways

- A **lifespan** opens shared resources once at startup and closes them at shutdown. Yield a typed `AppContext` dataclass.
- Tools get a **`Context`** by declaring a parameter typed `Context`. It is injected and hidden from the model.
- Reach shared resources through `ctx.request_context.lifespan_context`, and correlate logs with `ctx.request_id`.
- Use **`ctx.report_progress`** in long-running tools. Clients opt in with `progress_callback=`.
- Log with Python `logging` to **stderr**. Protocol logging (`ctx.info`) is deprecated as of 2026-07-28.

**Phase 2 complete.** You can now build MCP servers with well-designed tools, resources, prompts, two transports and production structure. In Phase 3 you connect them to **agents**.

**Next:** [MCP Clients in Python](../../phase-3-agents/10-mcp-clients-in-python/).

## Official documentation

- [MCP Python SDK (GitHub)](https://github.com/modelcontextprotocol/python-sdk)
- [MCP specification: progress](https://modelcontextprotocol.io/specification/latest/basic/utilities/progress)
- [MCP specification: lifecycle](https://modelcontextprotocol.io/specification/latest/basic/lifecycle)
- [Python: logging HOWTO](https://docs.python.org/3/howto/logging.html)
