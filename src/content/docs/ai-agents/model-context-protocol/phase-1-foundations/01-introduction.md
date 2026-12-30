---
title: Introduction to the Model Context Protocol (MCP)
description: What the Model Context Protocol is, the integration problem it solves for AI applications and agents, its building blocks, and what you will build in this hands-on course for working professionals.
---

**Phase 1 – Foundations.** This phase explains what MCP is, why it exists, and when it is (and is not) the right tool. You will learn the architecture and vocabulary, then set up the Python environment used in every later lesson.

## The problem: every AI app needs its own connectors

Your company has just shipped an AI support assistant. To be useful it has to:

- look up an order in the **orders database**,
- read the **refund policy** from the documentation system,
- open a ticket in the **helpdesk** (Jira, Zendesk, ServiceNow…), and
- **email** the customer.

The team writes four custom integrations: Python functions with hand-written JSON schemas, wired into one specific agent framework.

Three months later two more teams arrive:

- The **developer-productivity team** wants the same order data inside the IDE assistant (VS Code, Cursor, Claude Code).
- The **operations team** is building an incident agent with a different framework and model provider.

Each team rewrites the same connectors in its own way. Credentials are copied around, every connector has slightly different error handling, and a schema change in the orders database breaks three integrations in three repos.

This is the **N × M problem**: *N* AI applications × *M* tools and data sources = *N × M* integrations to build, secure and maintain.

![Without MCP, three AI applications and three systems need nine custom connectors. With MCP each application implements an MCP client once and each system exposes one MCP server, so six standard connections are enough.](../images/mcp-nxm.svg)

## The solution: one standard protocol

The **Model Context Protocol (MCP)** is an open standard that defines how AI applications connect to external tools and data. Anthropic introduced it in November 2024. It has since been adopted across the industry: OpenAI, Google, Microsoft (VS Code, Copilot), Cursor, LangChain and many others support it, and its governance is now community-led under the Linux Foundation.

The usual analogy is **USB-C for AI applications**:

| Before USB-C | With USB-C |
| --- | --- |
| Every device had its own charger and cable | One port, one cable type |
| A new laptop meant new adapters | Any USB-C device works with any USB-C laptop |
| Vendors re-invented connectors | Vendors build to one specification |

MCP does the same for AI integrations:

- **Build a capability once as an MCP server.** For example an "order support" server with `get_order` and `check_refund_eligibility` tools.
- **Use it from any MCP-compatible application.** Your LangChain agent, Claude Desktop, VS Code Copilot, Cursor and Claude Code can all use it without changes.

:::tip[MCP in one sentence]
MCP is a **contract** between an AI application (the *client* side) and a program that offers capabilities (the *server* side). The contract defines how the application discovers what the server can do, calls it, and gets results back.
:::

## What an MCP server offers

An MCP server can expose three kinds of capability. You will build all three in Phase 2.

| Capability | What it is | Who decides to use it | Example from this course |
| --- | --- | --- | --- |
| **Tools** | Functions the model can call, with typed inputs and outputs | The **model** (LLM) | `get_order(order_id)`, `check_refund_eligibility(...)` |
| **Resources** | Read-only data identified by a URI | The **application** or user | `policy://refund`, `orders://ORD-1001` |
| **Prompts** | Reusable, parameterised prompt templates | The **user** (for example a slash command) | `refund_review(order_id, customer_message)` |

Most production servers are mainly **tools**, so this course spends the most time on designing good tools.

## Who is involved: host, client, server

| Role | What it does | Examples |
| --- | --- | --- |
| **Host** | The AI application the user interacts with. It contains the LLM and manages connections. | Your agent app, Claude Desktop, VS Code, Cursor |
| **MCP client** | A connector inside the host. It keeps a 1:1 connection to one server. | `mcp.Client`, LangChain's `MCPAdapter` |
| **MCP server** | A program that exposes tools, resources and prompts. | The order-support server you build in lesson 6 |

Lesson 3 explains this architecture in detail.

## A first look at the code

This is a complete MCP server. It is a normal Python file:

```python
from mcp.server import MCPServer

mcp = MCPServer("hello-server")


@mcp.tool()
def add(a: float, b: float) -> float:
    """Add two numbers and return the sum."""
    return a + b


if __name__ == "__main__":
    mcp.run()  # stdio is the default transport
```

From these lines the SDK generates everything a client needs:

- the tool **name** (`add`),
- the **description** (from the docstring),
- an **input JSON schema** (from the type hints: two numbers, both required), and
- an **output schema**.

Any MCP client can now discover and call `add`, whether it is an agent, an IDE or a desktop app. You will run this exact server in lesson 5.

## MCP vs things you already know

| You already know… | How MCP relates |
| --- | --- |
| **REST / OpenAPI** | REST is designed for *programmers* who read docs. MCP is designed for *models* that discover capabilities at runtime. MCP servers often **wrap** REST APIs (lesson 16). |
| **Function calling / tool calling** | Function calling is how a model *asks* to call a tool. MCP standardises where tools come from and how they are executed, so tools stop being hard-coded in each app. |
| **LangChain `@tool` functions** | Great inside one Python app. An MCP server makes the same tool reusable across frameworks, languages and hosts. |
| **Plugins** (ChatGPT plugins, IDE extensions) | Vendor-specific. MCP is an open, vendor-neutral protocol. |
| **Language Server Protocol (LSP)** | The direct inspiration. LSP let any editor support any programming language; MCP lets any AI app use any tool. |

## What you will build

The whole course uses one realistic scenario: an **online electronics store** whose support team wants an AI assistant. You will build it step by step:

1. A **"hello" MCP server**, tested with the MCP Inspector and Python clients.
2. An **order-support server** with well-designed tools, resources (refund and warranty policies) and prompts.
3. **stdio and HTTP** versions of the server, plus lifespan, shared state and progress reporting.
4. **Python clients** and a **LangChain agent** that uses the server's tools, with conversation memory.
5. A **multi-server agent** that reads orders and writes reports to a sandboxed file server.
6. The same servers inside **VS Code, Claude Desktop, Claude Code and Cursor**.
7. A **read-only FinTech database server** with SQL validation and automated tests.
8. A **human-in-the-loop email server**: the AI drafts, and a human approves every send.
9. An MCP server that **wraps an existing REST API**, plus a cloud (AWS S3) example.
10. **Security** (authentication, threat model), **testing and observability**, and **production deployment** with Docker.
11. A **capstone**: an AI support desk that combines four MCP servers behind one agent.

All code in this course uses the **official MCP Python SDK (v2)** and **LangChain v1**. It is complete and runnable, not pseudo-code.

## Course roadmap

| Phase | Lessons | You will learn |
| --- | --- | --- |
| 1. Foundations | 1–4 | What MCP is, why/when/where to use it, architecture, setup |
| 2. Building servers | 5–9 | First server, tool design, resources and prompts, transports, context and lifespan |
| 3. Using MCP in agents | 10–13 | Python clients, LangChain agents, multi-server agents, IDEs and desktop hosts |
| 4. Real-world use cases | 14–16 | Database server, human-in-the-loop actions, wrapping APIs and cloud services |
| 5. Production | 17–20 | Security and auth, testing and observability, deployment, capstone |

## Check your understanding

1. What is the N × M problem, and how does MCP turn it into N + M?
2. Name the three capabilities an MCP server can expose and who controls each one.
3. What is the difference between a host and an MCP client?
4. Your team already has a REST API for orders. Why might you still build an MCP server?

<details>
<summary>Show answers</summary>

1. Without a standard, each of the *N* AI applications needs its own connector for each of the *M* systems, so there are N × M integrations. With MCP each application implements the MCP client side once (N) and each system is exposed once as an MCP server (M), so there are N + M pieces in total.
2. **Tools** are model-controlled: the LLM decides to call them. **Resources** are application-controlled: the app or the user chooses what to attach. **Prompts** are user-controlled: the user picks a template, for example a slash command.
3. The host is the whole AI application the user works with, for example Claude Desktop or your agent. An MCP client is a connector *inside* the host that holds one connection to one MCP server. A host with three servers has three clients.
4. A REST API is built for programmers. An MCP server exposes a small set of model-friendly tools with clear descriptions and schemas, keeps the API credentials on the server side, and can be reused by every MCP host (agents, IDEs, desktop apps) without writing new glue code for each one.

</details>

## Key takeaways

- MCP is an **open standard** for connecting AI applications to tools and data. It is "USB-C for AI".
- It solves the **N × M integration problem**: build each capability once as a server and use it from any MCP host.
- Servers expose **tools** (model-controlled), **resources** (app-controlled) and **prompts** (user-controlled).
- The **host** contains the LLM and one **MCP client** per **server**.

**Next:** [Why, When and Where to Use MCP](../02-why-when-where-to-use-mcp/).

## Official documentation

- [Model Context Protocol – introduction](https://modelcontextprotocol.io/docs/getting-started/intro)
- [MCP specification](https://modelcontextprotocol.io/specification/latest)
- [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk)
