---
title: Building a LangChain Agent with MCP
description: Turn an MCP server into an AI agent - load MCP tools with LangChain's MCPAdapter, build a tool-calling agent with create_agent, add conversation memory with a checkpointer, trace every tool call, put a Streamlit chat UI on top, and test the whole agent offline without an API key.
---

**This is the lesson where MCP pays off.** You built an Order Support server in Phase 2 and learned to call it from Python in lesson 10. Now an LLM will decide *which* tools to call, *with what arguments* and *in what order*, and it will answer customers in plain language.

The important part is what you **don't** write: no tool wrappers, no JSON schemas, no glue code per tool. The agent discovers the server's tools at startup. Add a tool to the server, restart the agent, and the agent can use it.

## The agent loop

![Agent loop with MCP](../images/mcp-agent-loop.svg)

An agent is a loop around an LLM:

1. The user asks a question.
2. The LLM sees the question plus the **list of available tools** (names, descriptions and schemas from `list_tools()`).
3. The LLM either answers directly or asks for one or more **tool calls**.
4. The framework executes each tool call. Here, that means sending `tools/call` to the MCP server.
5. The tool results go back to the LLM as new messages.
6. Steps 3–5 repeat until the LLM produces a final answer.

| Part | Who provides it | In this lesson |
| --- | --- | --- |
| The LLM | A model provider | OpenAI `gpt-4.1-mini` (any tool-calling model works) |
| The loop | Agent framework | LangChain `create_agent` |
| The tools | MCP servers | `order_server.py` from Phase 2 |
| The bridge | MCP adapter | `langchain.mcp.MCPAdapter` |
| The memory | Checkpointer | LangGraph `InMemorySaver` |

Analogy: the LLM is a new support agent on their first day. The MCP server is the company's internal systems. The adapter is the IT department giving them a login. They don't need to know how the order database works; they only need to know which buttons exist and what each does.

## Install

On top of the setup from lesson 4:

```bash
pip install "langchain>=1.7,<2" "langchain-openai>=1.8" "fastmcp>=4.2" python-dotenv
```

`MCPAdapter` lives in the `langchain.mcp` module and uses the `fastmcp` client library internally, so `fastmcp` must be installed even though your server uses the official SDK.

Create a `.env` next to your scripts (and add `.env` to `.gitignore`):

```bash
OPENAI_API_KEY=sk-...
MODEL=openai:gpt-4.1-mini
```

:::note[Other model providers]
`create_agent` accepts any `provider:model` string. For example, `MODEL=anthropic:claude-sonnet-5-6` works after `pip install langchain-anthropic` and setting `ANTHROPIC_API_KEY`. The MCP side does not change at all, because MCP is model-agnostic.
:::

## The agent

Save as `agent.py`, in the same folder as `order_server.py`:

```python
"""Customer-support agent: LangChain create_agent + the Order Support MCP server over stdio."""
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
from langchain.mcp import MCPAdapter  # noqa: E402  (beta namespace, imported after the filter)

load_dotenv()
HERE = Path(__file__).resolve().parent
MODEL = os.getenv("MODEL", "openai:gpt-4.1-mini")

SYSTEM_PROMPT = """You are a customer-support assistant for an online electronics store.
- Always look up orders with tools. Never guess order details.
- For refunds, call check_refund_eligibility and follow its decision.
- If a tool returns an error, explain it to the customer and ask for what is missing.
- Keep answers short and mention the policy reference when you decide on a refund."""


async def build_agent(model=MODEL):
    """Connect to the MCP server, discover its tools, and build the agent."""
    adapter = MCPAdapter(HERE / "order_server.py")  # a Path means: launch this script over stdio
    tools = await adapter.list_tools()
    print("MCP tools:", [t.name for t in tools], file=sys.stderr)
    return create_agent(model, tools=tools, system_prompt=SYSTEM_PROMPT, checkpointer=InMemorySaver())


def tool_trace(messages) -> list[str]:
    """The tool calls the model made, for logging and debugging."""
    return [f"{c['name']}({c['args']})" for m in messages for c in (getattr(m, "tool_calls", None) or [])]


async def main():
    agent = await build_agent()
    config = {"configurable": {"thread_id": "cli-session"}}  # one thread = one conversation memory
    print("Support agent ready. Type 'exit' to quit.")
    while True:
        question = input("\nyou> ").strip()
        if question.lower() in {"exit", "quit"}:
            break
        if not question:
            continue
        result = await agent.ainvoke({"messages": [{"role": "user", "content": question}]}, config)
        for call in tool_trace(result["messages"][-6:]):
            print("  [tool]", call)
        print("agent>", result["messages"][-1].content)


if __name__ == "__main__":
    asyncio.run(main())
```

Run it:

```bash
python agent.py
```

Try a few realistic requests:

```text
you> Hi, I'm Amit. My headphones from ORD-1003 stopped working. Can I get a refund?
you> And what about ORD-1002?
you> Can you check my order ORD-99?
```

## How it works, piece by piece

### 1. `MCPAdapter`: MCP tools become LangChain tools

```python
adapter = MCPAdapter(HERE / "order_server.py")
tools = await adapter.list_tools()
```

The adapter connects to the server, calls `list_tools()`, and wraps each MCP tool as a LangChain tool. It copies the name, the description, and the input schema the LLM will fill in. When the LLM calls a tool, the wrapper sends `tools/call` to the server and returns the result.

The argument decides the transport:

| You pass | The adapter... |
| --- | --- |
| `Path("order_server.py")` | Launches the script over **stdio** |
| `"http://127.0.0.1:8000/mcp"` | Connects over **Streamable HTTP** (a string must be an http(s) URL) |
| A config dict `{"mcpServers": {...}}` | Connects to **several servers** at once (lesson 12) |
| `fastmcp.Client(url, auth="TOKEN")` | Uses a pre-configured client, for example with a **bearer token** (lesson 17) |

To switch the agent to the HTTP server you started in lesson 8, change a single line:

```python
adapter = MCPAdapter("http://127.0.0.1:8000/mcp")
```

:::caution[Beta API]
`langchain.mcp` is marked **beta**. Importing it emits a `LangChainBetaWarning`, which the code above filters out. Expect small API changes between LangChain releases. Pin your versions (`langchain>=1.7,<2`) and read the release notes when you upgrade.
:::

:::note[Using langchain-mcp-adapters?]
Many tutorials use the separate `langchain-mcp-adapters` package. Its `MultiServerMCPClient` currently requires the MCP SDK **1.x** (`mcp<2`), so it cannot be installed alongside the 2.x SDK this course uses. If your project is on SDK 1.x, the equivalent code is:

```python
from langchain_mcp_adapters.client import MultiServerMCPClient

client = MultiServerMCPClient({
    "orders": {"transport": "stdio", "command": "python", "args": ["order_server.py"]},
})
tools = await client.get_tools()
```

Everything after that line (`create_agent`, memory, tracing) is identical.
:::

### 2. `create_agent`: the loop

```python
create_agent(model, tools=tools, system_prompt=SYSTEM_PROMPT, checkpointer=InMemorySaver())
```

`create_agent` builds the tool-calling loop from the diagram. `model` can be a string such as `"openai:gpt-4.1-mini"` or a chat model object, which is useful for tests, as you will see below.

### 3. The system prompt: policy, not plumbing

Notice what the system prompt **doesn't** contain: no tool list, no parameter descriptions, no JSON. That information comes from the MCP server. The prompt only describes **behaviour**:

- "Never guess order details". This stops the model from inventing data.
- "Call `check_refund_eligibility` and follow its decision". The business rule lives in **server code**, where it is tested and identical for every client, not in prose the model may interpret differently.
- "If a tool returns an error, explain it". This pairs with the `ToolError` messages you wrote in Phase 2.

:::tip[Put rules in tools, not prompts]
"Refunds are allowed within 14 days" written in a prompt is a *suggestion*. The same rule implemented in `check_refund_eligibility` is a *guarantee*. Use the prompt to tell the model **when** to call the tool, and let the tool make the decision.
:::

### 4. Memory with a checkpointer and `thread_id`

```python
config = {"configurable": {"thread_id": "cli-session"}}
```

The `InMemorySaver` checkpointer stores the full message history per `thread_id`. When the user asks "And what about ORD-1002?", the agent still has the earlier conversation, so it understands "what about" means "can I get a refund".

| Setting | Behaviour |
| --- | --- |
| No checkpointer | Every `ainvoke` starts fresh with no memory |
| Same `thread_id` | Continues the same conversation |
| New `thread_id` | Starts a separate conversation, e.g. one per customer or per chat tab |

`InMemorySaver` loses everything on restart. In production, use a persistent checkpointer (for example LangGraph's Postgres or SQLite savers) so conversations survive deploys.

### 5. The tool trace

```python
def tool_trace(messages) -> list[str]:
    return [f"{c['name']}({c['args']})" for m in messages for c in (getattr(m, "tool_calls", None) or [])]
```

Every `AIMessage` that asked for tools carries a `tool_calls` list. Printing it shows exactly what the model did:

```text
  [tool] get_order({'order_id': 'ORD-1003'})
  [tool] check_refund_eligibility({'order_id': 'ORD-1003', 'reason': 'defective'})
agent> Good news, Amit - your headphones (ORD-1003) are eligible for a refund ...
```

Always log this in real systems. When a customer complains about a wrong answer, the trace tells you immediately whether the model skipped a tool, sent the wrong arguments, or the tool itself returned bad data.

## What happens on the wire

![Inside a LangChain agent run: At startup the agent initializes the MCP server and lists tools. The user asks about refunding ORD-1003. The agent sends the question and three tool definitions to the LLM, which calls get_order; the agent runs it on the MCP server and returns the order. The LLM then calls check_refund_eligibility, gets eligible after 22 days under RP-2026-01, and writes the final answer.](../images/mcp-langchain-sequence.svg)

The LLM never talks to the MCP server directly. The agent framework sits in the middle, so that is where you add logging, limits and approvals.

## A chat UI with Streamlit

A terminal is fine for development. Your support team needs a browser. Install Streamlit:

```bash
pip install streamlit
```

Save as `app.py` next to `agent.py`. It reuses `build_agent` and `tool_trace` unchanged:

```python
"""Streamlit chat UI for the support agent. Run: streamlit run app.py"""
import asyncio
import uuid

import streamlit as st

from agent import build_agent, tool_trace

st.set_page_config(page_title="Order Support Agent", page_icon="🛒")
st.title("🛒 Order Support Agent")
st.caption("LangChain agent + Order Support MCP server")


@st.cache_resource  # build the agent once per Streamlit process, not on every rerun
def get_agent():
    return asyncio.run(build_agent())


def ask(question: str) -> tuple[str, list[str]]:
    config = {"configurable": {"thread_id": st.session_state.thread_id}}
    before = len(st.session_state.get("seen", []))
    result = asyncio.run(get_agent().ainvoke({"messages": [{"role": "user", "content": question}]}, config))
    trace = tool_trace(result["messages"])[before:]  # only this turn's tool calls
    st.session_state.seen = tool_trace(result["messages"])
    return result["messages"][-1].content, trace


if "thread_id" not in st.session_state:
    st.session_state.thread_id = str(uuid.uuid4())  # one conversation memory per browser session
    st.session_state.history = []

for role, text, trace in st.session_state.history:
    with st.chat_message(role):
        st.markdown(text)
        if trace:
            with st.expander(f"🔧 {len(trace)} tool call(s)"):
                st.code("\n".join(trace))

if question := st.chat_input("Ask about an order, e.g. 'Can I return ORD-1001?'"):
    st.session_state.history.append(("user", question, []))
    with st.chat_message("user"):
        st.markdown(question)
    with st.chat_message("assistant"), st.spinner("Thinking..."):
        answer, trace = ask(question)
        st.markdown(answer)
        if trace:
            with st.expander(f"🔧 {len(trace)} tool call(s)"):
                st.code("\n".join(trace))
    st.session_state.history.append(("assistant", answer, trace))
```

```bash
streamlit run app.py
```

Things to notice:

- **`@st.cache_resource`** builds the agent (and discovers MCP tools) once. Streamlit reruns the whole script on every interaction, and without the cache it would reconnect to the server on every keystroke.
- **One `thread_id` per browser session** gives each user their own memory.
- **The expander shows the tool calls** under every answer. Support staff can verify *why* the agent said what it said, which builds trust quickly.

## Test the agent offline, without an API key

Calling a real LLM in tests is slow, costs money and gives non-deterministic answers. But you still want to test the *wiring*: the server starts, the tools are discovered, arguments reach the server, and results flow back.

The trick is a **scripted model**: a fake chat model that requests a planned list of tool calls and then finishes. Everything else (the adapter, the MCP server, the agent loop) is real. Save as `scripted_model.py`:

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

Because `build_agent(model=...)` accepts any model, the test just passes the fake one. Save as `test_agent_offline.py`:

```python
import asyncio, os
os.environ["SUPPORT_TODAY"]="2026-12-30"
from agent import build_agent, tool_trace
from scripted_model import ScriptedModel

async def main():
    model = ScriptedModel(plan=[[("get_order", {"order_id": "ORD-1003"})], [("check_refund_eligibility", {"order_id": "ORD-1003", "reason": "defective"})]])
    agent = await build_agent(model)
    cfg = {"configurable": {"thread_id": "t"}}
    r = await agent.ainvoke({"messages": [{"role": "user", "content": "Refund ORD-1003, it is broken"}]}, cfg)
    print(tool_trace(r["messages"]))
    print(r["messages"][-1].content[:400])
asyncio.run(main())
```

```bash
python test_agent_offline.py
```

```text
MCP tools: ['get_order', 'search_orders', 'check_refund_eligibility']
["get_order({'order_id': 'ORD-1003'})", "check_refund_eligibility({'order_id': 'ORD-1003', 'reason': 'defective'})"]
DONE [[{'type': 'text', 'text': '{"order_id":"ORD-1003","customer_name":"Amit Kumar","product":"Headphones", ...
"eligible":true,"reason":"Delivered 22 days ago; the defective window is 30 days." ...
```

The real server ran as a subprocess, received both calls, and returned real data: ORD-1003 is eligible because it was delivered 22 days ago, inside the 30-day defective window (with today = 2026-12-30).

:::caution[The server does not see your environment]
`MCPAdapter(Path(...))` launches the server with a minimal, safe environment, **not** your shell's variables. Setting `os.environ["SUPPORT_TODAY"]` in the test above does **not** reach the server; the test works because the server falls back to its fixed demo date. To pass settings or API keys, use the config form with an explicit `env`:

```python
adapter = MCPAdapter({"mcpServers": {"orders": {
    "command": sys.executable,
    "args": [str(HERE / "order_server.py")],
    "env": {"SUPPORT_TODAY": "2026-12-30"},
}}})
```

With a single server in the config, tool names stay unprefixed (`get_order`). Lesson 12 uses this form for several servers.
:::

:::tip[Two kinds of agent tests]
- **Wiring tests** (scripted model): fast, free, deterministic. Run them on every commit.
- **Behaviour evaluations** (real model): "given this customer message, does the agent call `check_refund_eligibility`?" Run them on a fixed set of questions before releases, and track the pass rate over time.
:::

## Common problems

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `ModuleNotFoundError: fastmcp` | `MCPAdapter` needs the fastmcp client | `pip install fastmcp` |
| Agent answers without calling tools | Vague tool descriptions or system prompt | Improve docstrings (lesson 6), and say "Always look up orders with tools" |
| Agent invents order data | Tool error not explained, or no tool fits | Return clear `ToolError` messages; tell the model never to guess |
| Every call is slow | The stdio server starts for each session | Use an HTTP server for long-running apps (lesson 8) |
| Server ignores an env variable or API key | stdio servers get a minimal environment | Pass it via the config form's `"env"` |

## Check your understanding

1. You add a new `track_shipment` tool to `order_server.py`. What do you have to change in `agent.py`?
2. Why does the system prompt tell the model to call `check_refund_eligibility` instead of including the refund policy text?
3. Two customers chat with the Streamlit app at the same time. What keeps their conversations separate?
4. What does the scripted-model test prove, and what does it not prove?
5. How do you switch the agent from a local stdio server to a remote HTTP server?

<details>
<summary>Show answers</summary>

1. Nothing. Restart the agent: `adapter.list_tools()` discovers the new tool with its description and schema. At most, mention it in the system prompt if it needs special behaviour.
2. The tool implements the rule in tested code and returns a decision with a policy reference. Prompt text can be misread; code cannot. The same rule also works for every other MCP client.
3. Each browser session gets its own `thread_id` (a UUID), and the checkpointer stores memory per thread.
4. It proves the wiring: the server starts, tools are discovered, arguments reach the server and results return to the agent. It does not prove that a real LLM will choose the right tools. That needs evaluations with a real model.
5. Pass a URL instead of a path: `MCPAdapter("http://127.0.0.1:8000/mcp")`. Nothing else changes.

</details>

## Key takeaways

- `MCPAdapter` turns every tool on an MCP server into a LangChain tool automatically: no wrappers, no schemas.
- `create_agent` runs the loop: the LLM picks tools, the adapter calls the MCP server, and results go back to the LLM.
- Keep **business rules in server tools** and **behaviour guidance in the system prompt**.
- A checkpointer plus `thread_id` gives each conversation its own memory. Use a persistent checkpointer in production.
- Log the tool trace, and test the wiring offline with a scripted model before paying for real LLM calls.

**Next:** [Multi-Server Agents](../12-multi-server-agents/).

## Official documentation

- [LangChain: agents](https://docs.langchain.com/oss/python/langchain/agents)
- [LangChain: Model Context Protocol](https://docs.langchain.com/oss/python/langchain/mcp)
- [LangChain: short-term memory](https://docs.langchain.com/oss/python/langchain/short-term-memory)
- [Streamlit: build a chat app](https://docs.streamlit.io/develop/tutorials/chat-and-llm-apps/build-conversational-apps)
- [MCP: build a client](https://modelcontextprotocol.io/docs/develop/build-client)
