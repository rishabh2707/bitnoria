---
title: Testing, Debugging and Observability
description: Make MCP servers and agents reliable - fast pytest tests with the in-memory MCP client, offline agent tests with a scripted model, interactive debugging with the MCP Inspector, a symptom-to-fix troubleshooting table, and structured per-tool-call logging with request IDs and metrics.
---

**Phase 5, lesson 2. A server that works in a demo is not the same as a server you can change with confidence. This lesson gives you the tools to test MCP servers, debug them when they misbehave, and see what they do in production.**

MCP adds a few layers between your code and the user: a protocol, a transport, an SDK, an agent framework and a model. When something goes wrong, you need to know **which layer** to look at. The strategy is a testing pyramid:

![Testing pyramid for MCP servers and agents: From top to bottom: manual and exploratory testing with the MCP Inspector and a real model; agent wiring tests with a scripted model and real MCP servers; server tests through the protocol using the in-memory mcp.Client; and many unit tests of plain Python functions such as validators and policies.](../images/mcp-testing-pyramid.svg)

| Layer | What it proves | Speed | Needs an API key? |
| --- | --- | --- | --- |
| Unit tests | Business logic (SQL validator, refund rules) is correct | ms | No |
| **In-memory protocol tests** | Tools, schemas, annotations, errors and resources work **as a client sees them** | ms | No |
| **Agent wiring tests** | The agent finds the tools, calls them, and handles results and errors | ~1 s | No |
| Inspector / real model | Descriptions are clear enough for a real model to pick the right tool | manual | Yes |

Most of your tests should sit in the bottom two layers. They are fast, deterministic and free.

## 1. Test servers through the protocol with the in-memory client

`mcp.Client` can connect **directly to an `MCPServer` object in the same process**: no subprocess, no port, no network. Your test then talks to the server exactly like Claude, VS Code or your agent would: through `list_tools`, `call_tool` and `read_resource`, with real JSON schema validation.

Here are the tests for the read-only FinTech database server from lesson 14. The layout:

```text
fintech/
├── db_server.py
├── seed_db.py
└── tests/
    ├── conftest.py
    └── test_db_server.py
```

Save as `tests/conftest.py`:

```python
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))


@pytest.fixture(scope="session", autouse=True)
def fresh_database(tmp_path_factory):
    import os
    db = tmp_path_factory.mktemp("data") / "fintech.db"
    os.environ["FINTECH_DB"] = str(db)
    import seed_db
    seed_db.seed(db)
    yield db
```

The fixture builds a **fresh, seeded database in a temp folder** and points the server at it through `FINTECH_DB`, *before* `db_server` is imported. Tests never touch your real data.

Save as `tests/test_db_server.py`:

```python
"""Test the MCP server through a real MCP client, in memory - no subprocess, no network."""
import pytest

from mcp import Client

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client():
    import db_server
    async with Client(db_server.mcp) as c:
        yield c


async def test_lists_expected_tools(client):
    names = {t.name for t in (await client.list_tools()).tools}
    assert names == {"list_tables", "describe_table", "run_query"}


async def test_all_tools_are_read_only(client):
    for tool in (await client.list_tools()).tools:
        assert tool.annotations.read_only_hint is True


async def test_select_returns_rows(client):
    result = await client.call_tool("run_query", {"sql": "SELECT customer_id FROM customers ORDER BY customer_id"})
    assert not result.is_error
    assert result.structured_content["row_count"] == 4
    assert result.structured_content["rows"][0] == {"customer_id": "CUST001"}


async def test_limit_is_applied(client):
    result = await client.call_tool("run_query", {"sql": "SELECT * FROM transactions", "limit": 2})
    assert result.structured_content["row_count"] == 2


@pytest.mark.parametrize("sql", [
    "DELETE FROM customers",
    "UPDATE accounts SET balance = 0",
    "DROP TABLE loans",
    "SELECT 1; DROP TABLE loans",
    "SELECT * FROM sqlite_master",
])
async def test_unsafe_sql_is_rejected(client, sql):
    result = await client.call_tool("run_query", {"sql": sql})
    assert result.is_error


async def test_limit_out_of_range_is_rejected(client):
    result = await client.call_tool("run_query", {"sql": "SELECT * FROM loans", "limit": 500})
    assert result.is_error


async def test_data_is_unchanged_after_attacks(client):
    await client.call_tool("run_query", {"sql": "DELETE FROM customers"})
    result = await client.call_tool("run_query", {"sql": "SELECT COUNT(*) AS n FROM customers"})
    assert result.structured_content["rows"][0]["n"] == 4
```

Run it:

```bash
pip install pytest
pytest -q tests
```

```text
...........                                                              [100%]
11 passed in 0.42s
```

Eleven tests in under half a second, covering the **contract** (tool names, read-only annotations), the **happy path**, **limits**, **attack inputs**, and the **invariant** that data never changes.

:::tip[What to test in every MCP server]
1. **The tool list**: names, and that no tool was added or removed by accident. This catches "rug pulls" in your own code.
2. **Annotations**: read-only tools really say `read_only_hint=True`.
3. **One happy path per tool**, asserting on `structured_content`.
4. **Validation**: bad IDs, out-of-range limits and wrong enum values give `is_error=True`, not a crash.
5. **Security invariants**: dangerous inputs are rejected *and* state is unchanged afterwards.
6. **Error messages**: unknown IDs produce a helpful, model-readable message.
:::

The tests use the `anyio` pytest plugin, which is installed with `mcp` (anyio is one of its dependencies). You do not need `pytest-asyncio`.

### Seeing the real exception: `raise_exceptions=True`

When a tool crashes with an unexpected exception, the client only sees `Error executing tool X`. That is deliberate: internal details should not leak to the model. In tests, though, you want the real traceback:

```python
async with Client(db_server.mcp, raise_exceptions=True) as client:
    ...
```

With `raise_exceptions=True`, an unexpected exception inside a handler is chained as the `__cause__` of the error the client raises, so pytest shows you the original stack trace. Errors the server already turns into a response, such as a `ToolError`, still come back as `is_error=True`.

## 2. Test the agent wiring without a model

Agent tests with a real LLM are slow, cost money and are not deterministic. For **wiring** tests (does the agent discover the MCP tools, call them, and receive the results?) use a **scripted model**: a fake chat model that replays tool calls you planned.

Save as `scripted_model.py`:

```python
"""Offline stand-in for an LLM: replays a planned list of tool calls. Used only in tests."""
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, ToolMessage
from langchain_core.outputs import ChatGeneration, ChatResult


class ScriptedModel(BaseChatModel):
    plan: list  # one list of (tool_name, args) per agent step

    def bind_tools(self, tools, **kwargs):
        return self

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def _generate(self, messages, stop=None, run_manager=None, **kwargs):
        step = self._step(messages)
        if step < len(self.plan):
            calls = [{"name": n, "args": a, "id": f"call_{step}_{i}"} for i, (n, a) in enumerate(self.plan[step])]
            return ChatResult(generations=[ChatGeneration(message=AIMessage(content="", tool_calls=calls))])
        results = [m.content for m in messages if isinstance(m, ToolMessage)]
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content=f"DONE {results}"))])

    @staticmethod
    def _step(messages):
        # count AI messages since the last human message
        n = 0
        for m in reversed(messages):
            if m.type == "human":
                break
            if isinstance(m, AIMessage):
                n += 1
        return n
```

This works because `build_agent(model=...)` in lesson 11 accepts any LangChain chat model. Production passes `"openai:gpt-4.1-mini"`; tests pass a `ScriptedModel`. Everything else is real: the stdio subprocess, the MCP protocol, the `MCPAdapter` conversion and the `create_agent` loop.

Save as `tests/test_agent_offline.py` (next to `agent.py`, `order_server.py` and `scripted_model.py`):

```python
"""Test the agent wiring without an LLM: a scripted model decides the tool calls."""
import os
import sys
from pathlib import Path

import pytest
from langchain_core.messages import ToolMessage

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ["SUPPORT_TODAY"] = "2026-12-30"  # make refund windows deterministic

from agent import build_agent, tool_trace  # noqa: E402
from scripted_model import ScriptedModel  # noqa: E402

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


async def test_refund_flow_calls_the_right_tools():
    model = ScriptedModel(plan=[
        [("get_order", {"order_id": "ORD-1003"})],
        [("check_refund_eligibility", {"order_id": "ORD-1003", "reason": "defective"})],
    ])
    agent = await build_agent(model)
    result = await agent.ainvoke(
        {"messages": [{"role": "user", "content": "My headphones ORD-1003 are broken"}]},
        {"configurable": {"thread_id": "test-1"}},
    )
    assert tool_trace(result["messages"]) == [
        "get_order({'order_id': 'ORD-1003'})",
        "check_refund_eligibility({'order_id': 'ORD-1003', 'reason': 'defective'})",
    ]
    tool_results = [m for m in result["messages"] if isinstance(m, ToolMessage)]
    assert '"eligible":true' in str(tool_results[-1].content)


async def test_unknown_order_returns_a_readable_error():
    model = ScriptedModel(plan=[[("get_order", {"order_id": "ORD-9999"})]])
    agent = await build_agent(model)
    result = await agent.ainvoke(
        {"messages": [{"role": "user", "content": "Where is ORD-9999?"}]},
        {"configurable": {"thread_id": "test-2"}},
    )
    error = next(m for m in result["messages"] if isinstance(m, ToolMessage))
    assert "not found" in str(error.content)
```

```bash
pytest -q tests
```

```text
..                                                                       [100%]
2 passed in 1.40s
```

The `SUPPORT_TODAY` environment variable pins "today" for the refund-window logic. Any rule that depends on dates needs a way to freeze time, or your tests will start failing next month.

:::note[What scripted tests do not prove]
A scripted model proves the **plumbing**. It does not prove that a real model **chooses** the right tool. For that, keep a small set of real-model checks: 10–20 typical requests with the expected tool sequence. Run them before releases, not on every commit. If a real model keeps picking the wrong tool, the fix is usually a better tool **name and description** (lesson 6).
:::

## 3. Explore and debug with the MCP Inspector

The **MCP Inspector** is a browser UI that connects to any MCP server and lets you list and call tools, read resources, render prompts, and see the raw JSON-RPC messages. It is the quickest way to answer "is the bug in my server or in my agent?".

Start your server under the Inspector with the SDK's CLI:

```bash
mcp dev order_server.py
```

Or run the Inspector on its own (needs Node.js) and connect it to any server, stdio or HTTP:

```bash
npx @modelcontextprotocol/inspector
```

In the Inspector UI:

| Tab | Use it to |
| --- | --- |
| **Tools** | See each tool's input schema and annotations. Call it with hand-written arguments and see the `structuredContent` and `isError` fields. |
| **Resources** | List resources and templates (`orders://{order_id}`) and read them. |
| **Prompts** | Render a prompt with arguments and check the messages it returns. |
| **History / notifications** | Inspect the raw requests and responses, progress notifications and errors. |

Workflow: if the call works in the Inspector but not in your agent, the problem is in the client (config, env, URL, tool selection). If it fails in the Inspector too, it is in the server.

## 4. Troubleshooting table

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Client logs `Invalid JSON` / a JSON-RPC validation error with your own text inside (`input_value='Server starting...'`) | `print()` in a **stdio** server writes to stdout, which is the protocol channel | Log to **stderr** (`logging`, or `print(..., file=sys.stderr)`). Never print to stdout in a stdio server. |
| Server works when you run it in your terminal, but fails under the agent with "API key missing" or `KeyError` | stdio servers get only a **safe default environment** (PATH, HOME, …), not your shell's variables | Pass settings explicitly: `"env": {"TICKET_API_KEY": ...}` in the MCP config, or `StdioServerParameters(env=...)`. |
| HTTP client gets `404 Not Found` | The URL is missing the endpoint path | Streamable HTTP is served at **`/mcp`**: use `http://host:8000/mcp`, not `http://host:8000`. |
| Connection refused | Server not running, wrong port, or bound to `127.0.0.1` inside a container | Check the process and port. In containers, bind `0.0.0.0` and publish the port (lesson 19). |
| Calls hang, then time out | A slow backend, a blocking call inside an `async` tool, or a missing timeout | Set timeouts on HTTP clients (`httpx.AsyncClient(timeout=10)`). Use `read_timeout_seconds` on `mcp.Client`. Report progress for long jobs. Never call blocking I/O inside `async def` tools. |
| The model never calls your tool, or calls the wrong one | Vague name or description, too many similar tools, or arguments without descriptions | Rename to a verb-object name, write a one-sentence description of *when* to use it, add `Field(description=...)`, and remove overlapping tools. |
| The model sees only `Error executing tool X` | The tool raised a plain exception | Raise `ToolError("clear, actionable message")` for expected failures. |
| `ImportError: cannot import name 'RequestContext' from 'mcp.shared.context'` | `langchain-mcp-adapters` (`MultiServerMCPClient`) does not support MCP SDK 2.x | Use `langchain.mcp.MCPAdapter` (with `pip install fastmcp`), as in this course, or pin `mcp<2` if you must keep the old adapters. |
| `ModuleNotFoundError: mcp.server.fastmcp` | Code written for SDK 1.x | SDK 2.x renamed it: `from mcp.server import MCPServer`. |
| Tool names like `orders_get_order` in one place but `get_order` in another | `MCPAdapter` prefixes names with the server key **only when the config has more than one server** | Write prompts and tests against the names your config produces. Print `[t.name for t in tools]` at startup. |
| `401 Unauthorized` / an `ExceptionGroup` at connect time | Missing or wrong bearer token | Check the header (`Authorization: Bearer …`) and the token's scopes (lesson 17). |

## 5. Observability: knowing what happens in production

Once real users talk to your agent, you need to answer questions like *"Why did the agent refund this order?"*, *"Which tool is slow?"* and *"How often does `run_query` reject SQL?"*. You need three things:

| Signal | Example | Answers |
| --- | --- | --- |
| **Structured logs** | One JSON line per tool call | What happened, for whom, and with which outcome |
| **Metrics** | Call count, error rate and p95 latency per tool | Is it healthy? Is it getting worse? |
| **Traces** | Agent run → model call → tool call → DB query | Where did the time go in one request? |

### Structured logging per tool call

Save as `observed_server.py`:

```python
"""Structured, per-tool-call logging for an MCP server (JSON lines on stderr)."""
import json
import logging
import sys
import time
from contextlib import contextmanager

from mcp.server import MCPServer
from mcp.server.mcpserver import Context
from mcp.server.mcpserver.exceptions import ToolError

handler = logging.StreamHandler(sys.stderr)  # never stdout: stdout is the protocol channel on stdio
handler.setFormatter(logging.Formatter("%(message)s"))
log = logging.getLogger("mcp.audit")
log.addHandler(handler)
log.setLevel(logging.INFO)
log.propagate = False

mcp = MCPServer("observed-orders", log_level="WARNING")  # quiet the SDK's own INFO logs
ORDERS = {"ORD-1001": "Delivered", "ORD-1004": "Shipped"}


@contextmanager
def tool_span(tool: str, ctx: Context, **fields):
    """Log one line per tool call: name, request id, duration, outcome."""
    start = time.perf_counter()
    outcome = "ok"
    try:
        yield
    except ToolError:
        outcome = "tool_error"   # expected, model-facing failure
        raise
    except Exception:
        outcome = "crash"        # a bug: alert on these
        raise
    finally:
        log.info(json.dumps({
            "event": "tool_call", "tool": tool, "request_id": str(ctx.request_id),
            "duration_ms": round((time.perf_counter() - start) * 1000, 1), "outcome": outcome, **fields,
        }))


@mcp.tool()
def order_status(order_id: str, ctx: Context) -> str:
    """Return the status of an order."""
    with tool_span("order_status", ctx, order_id=order_id):
        if order_id not in ORDERS:
            raise ToolError(f"Order {order_id} not found.")
        return ORDERS[order_id]


if __name__ == "__main__":
    mcp.run()
```

Calling `order_status` once with a valid ID and once with an unknown one prints:

```text
{"event": "tool_call", "tool": "order_status", "request_id": "2", "duration_ms": 0.0, "outcome": "ok", "order_id": "ORD-1004"}
{"event": "tool_call", "tool": "order_status", "request_id": "4", "duration_ms": 0.0, "outcome": "tool_error", "order_id": "X"}
```

Design choices worth copying:

- **stderr, JSON, one line per event.** Every log platform (CloudWatch, Datadog, Loki, ELK) can parse and filter it.
- **`tool_error` vs `crash`.** A `ToolError` is an expected outcome (unknown order). A crash is a bug. Alert on crashes, and chart tool errors.
- **`ctx.request_id`** ties log lines to one MCP request. Add the caller's `client_id` from `get_access_token()` on authenticated servers (lesson 17).
- **Log identifiers, not payloads.** Log `order_id`, not the customer's address or the email body. Logs are often kept longer and seen by more people than the data itself.

:::caution[Do not use `ctx.info()` for server logs]
The protocol's *logging* capability (`ctx.info`, `ctx.log`) sends log messages **to the client**, and it is deprecated as of protocol version 2026-07-28. Use Python's `logging` to stderr for operational logs. Your log platform should collect them, not the model.
:::

The logging is also covered by tests (`tests/test_observed.py`):

```python
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mcp import Client  # noqa: E402

import observed_server  # noqa: E402

pytestmark = pytest.mark.anyio


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def audit_lines(monkeypatch):
    lines = []
    monkeypatch.setattr(observed_server.log, "info", lambda msg: lines.append(json.loads(msg)))
    return lines


async def test_success_is_logged(audit_lines):
    async with Client(observed_server.mcp) as client:
        result = await client.call_tool("order_status", {"order_id": "ORD-1001"})
    assert result.content[0].text == "Delivered"
    assert audit_lines[-1]["outcome"] == "ok"
    assert audit_lines[-1]["tool"] == "order_status"
    assert audit_lines[-1]["duration_ms"] >= 0


async def test_tool_error_is_logged(audit_lines):
    async with Client(observed_server.mcp) as client:
        result = await client.call_tool("order_status", {"order_id": "ORD-9999"})
    assert result.is_error
    assert audit_lines[-1]["outcome"] == "tool_error"
    assert audit_lines[-1]["order_id"] == "ORD-9999"
```

### Metrics worth tracking

| Metric | Why | Typical alert |
| --- | --- | --- |
| Tool calls per tool, per minute | Usage, and spotting runaway agent loops | Sudden 10× spike |
| Error rate per tool (`tool_error`, `crash`) | Broken backend or confusing tool | Crash rate > 1% |
| p50 / p95 latency per tool | Slow backends make the whole agent slow | p95 > 5 s |
| Rejected inputs (validation errors, blocked SQL) | Model confusion or attack attempts | Steady rise |
| Human approvals: requested / approved / declined | Is the agent proposing the right actions? | Decline rate rising |
| Agent steps and tokens per conversation | Cost, and loops | > N steps per request |

On the **agent side**, LangChain and LangGraph runs can be traced end to end with LangSmith or any OpenTelemetry-compatible tool. That shows each model call, each MCP tool call, and the time spent in each step.

## Check your understanding

1. Why does the course test servers through `mcp.Client(server)` in memory instead of calling the tool functions directly?
2. What does `raise_exceptions=True` change, and when should you use it?
3. A stdio server runs fine in your terminal but under the agent it says the API key is missing. Why?
4. Your agent never calls `lookup_order_status_v2`. What do you check first?
5. Why should a server distinguish `tool_error` from `crash` in its logs?

<details>
<summary>Show answers</summary>

1. The in-memory client goes through the real protocol layer: JSON schema generation, argument validation, structured output, annotations and error conversion. Calling the function directly skips all of that, which is exactly where many MCP bugs live. It is still fast, with no subprocess or network.
2. An unexpected exception inside a handler is chained to the error the client raises, so tests show the original traceback instead of only `Error executing tool X`. Use it in tests and local debugging, not in production clients.
3. stdio servers start with a minimal default environment, not your shell's variables. Pass the key explicitly via `env` in the MCP config or in `StdioServerParameters`.
4. The tool name and description, and the argument descriptions. Check it in the Inspector, and print the tool list the agent actually received. Make the name a clear verb-object (`get_order_status`) with a description of when to use it, and remove overlapping tools.
5. A `ToolError` is an expected, handled outcome (unknown ID, validation failure) that the model can recover from. A crash is a bug. They need different responses: you chart tool errors, and you alert on crashes.

</details>

## Key takeaways

- Test servers **through the protocol** with the in-memory `mcp.Client(server)`: fast, deterministic, and it covers schemas, validation and errors.
- Test **agent wiring offline** with a scripted model, and keep a small set of real-model checks for tool *selection*.
- Use the **MCP Inspector** (`mcp dev server.py` or `npx @modelcontextprotocol/inspector`) to work out whether a bug is in the server or the client.
- Most MCP bugs are **stdout prints, missing env, wrong URLs, missing timeouts and vague tool descriptions**.
- Log **one structured JSON line per tool call** to stderr, with tool, request ID, duration and outcome, and track error rate and latency per tool.

**Next:** [Deploying to Production](../19-deploying-to-production/)

## Official documentation

- [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector)
- [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk)
- [pytest documentation](https://docs.pytest.org/)
- [AnyIO pytest plugin](https://anyio.readthedocs.io/en/stable/testing.html)
- [LangSmith tracing](https://docs.smith.langchain.com/)
