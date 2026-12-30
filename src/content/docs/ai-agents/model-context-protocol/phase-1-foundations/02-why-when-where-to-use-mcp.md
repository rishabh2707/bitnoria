---
title: Why, When and Where to Use MCP
description: A practical decision guide for MCP - the business and engineering reasons to adopt it, when a plain function or REST call is the better choice, common enterprise use cases, and the costs and risks to plan for.
---

**Phase 1 – Foundations.** MCP is powerful, but it is not the answer to every integration. This lesson gives you a decision framework you can use in design reviews: **why** teams adopt MCP, **when** it pays off, **where** it fits in real systems, and when you should **not** use it.

## Why use MCP?

### 1. Build once, use everywhere

You write a capability once, for example "look up customer orders". It then works in:

- your own **LangChain / LangGraph agent**,
- **IDE assistants** (VS Code Copilot, Cursor, Claude Code, JetBrains),
- **desktop assistants** (Claude Desktop, ChatGPT desktop connectors), and
- any **future** MCP-compatible host, with no new glue code.

### 2. Decouple tools from agents

Without MCP, tools are Python functions inside the agent's codebase. With MCP they live in a separate process with its own:

| Concern | Without MCP (tools inside the agent) | With MCP (tools in a server) |
| --- | --- | --- |
| **Release cycle** | Changing a tool means redeploying the agent | The server is versioned and deployed on its own |
| **Ownership** | The agent team owns every integration | The *data owner* (orders team, finance team) owns its server |
| **Language** | Same language as the agent | Any language (Python, TypeScript, Java, Go, C#…) |
| **Credentials** | The agent holds every API key | Each server holds only its own keys |
| **Reuse** | Copy-paste between projects | Point any client at the server |

### 3. Dynamic discovery

Clients ask the server *"what can you do?"* at runtime (`tools/list`). When the orders team adds a `track_shipment` tool, every connected agent sees it at its next connection, with no change on the agent side.

### 4. A security and governance boundary

Every action an AI takes goes through a server you control. That gives you **one place** to:

- validate inputs,
- enforce read-only access,
- require human approval,
- log and audit calls, and
- apply authentication and rate limits.

You will build each of these controls in Phases 4 and 5.

### 5. An open ecosystem

Thousands of MCP servers already exist for common systems: GitHub, Slack, Postgres, filesystems, browsers, cloud providers and more. Often you can **reuse** an official server instead of writing one (lesson 16 covers how to vet them).

## When to use MCP (and when not)

Use this table in design discussions:

| Situation | Use MCP? | Why |
| --- | --- | --- |
| The same capability is needed by **several** AI apps or teams | ✅ Yes | This is the N × M problem MCP solves |
| You want the capability in **IDEs or desktop assistants** | ✅ Yes | These hosts speak MCP natively |
| The tool needs **its own credentials**, scaling or owner | ✅ Yes | A server isolates secrets and responsibilities |
| You want **centralised guardrails and audit** for AI actions | ✅ Yes | All calls pass through your server |
| You are exposing an **existing API** to many agents | ✅ Yes | Wrap it once with model-friendly tools |
| A **single** script with one or two helper functions | ❌ Not needed | A local `@tool` function is simpler |
| **Ultra-low-latency** inner loops (thousands of calls per second) | ❌ Usually not | The protocol hop adds overhead; call the library directly |
| A **fixed, deterministic** pipeline with no LLM deciding anything | ❌ No | Plain code or a workflow engine is clearer |
| Service-to-service traffic between normal backends | ❌ No | REST or gRPC is the right tool; MCP is for AI ↔ tools |
| Bulk data movement (ETL, large exports) | ❌ No | Use data pipelines; MCP tools should return small, focused results |

:::tip[Rule of thumb]
Start with a local tool function while you prototype. Move it into an MCP server when a **second consumer** appears, when it needs **its own credentials**, or when you want it in an **IDE or desktop assistant**.
:::

## Where MCP fits: common use cases

| Domain | Example MCP server | Typical tools | Covered in lesson |
| --- | --- | --- | --- |
| **Customer support** | Order and policy server | `get_order`, `check_refund_eligibility`, refund-policy resource | 6, 7, 11 |
| **Data and analytics** | Read-only SQL server | `list_tables`, `describe_table`, `run_query` (SELECT only) | 14 |
| **Banking / FinTech** | Customer, account and loan data | Read-only queries over KYC and transactions | 14 |
| **Communication** | Email / Slack server with approval | `create_draft`, `send_draft` (human-approved) | 15 |
| **IT service management** | Ticketing API wrapper | `list_open_tickets`, `create_ticket` | 16 |
| **Cloud operations** | AWS S3 / Kubernetes server | `list_buckets`, `list_objects`, `get_pod_logs` | 16 |
| **Document workflows** | Sandboxed file server | `list_files`, `read_file`, `write_file` | 12 |
| **Software engineering** | GitHub, CI, code search servers | `search_code`, `create_pull_request` | 13 |
| **Knowledge / RAG** | Vector-search server | `search_knowledge_base(query, top_k)` | see the Vector Databases course |

### A typical enterprise picture

![Many hosts, shared MCP servers: Three hosts (a LangChain support agent, VS Code or Cursor, and Claude Desktop) connect to MCP servers owned by data teams. The support agent uses the orders, knowledge base and helpdesk servers; VS Code uses the orders server; Claude Desktop uses the knowledge base server. Each server wraps one system: the orders database, a vector database and a ticketing REST API.](../images/mcp-hosts-and-servers.svg)

Each server is owned by the team that owns the data. Agents and assistants simply **connect**.

## What MCP costs you

MCP is not free. Plan for these trade-offs:

| Cost / risk | What it means | How to handle it (lesson) |
| --- | --- | --- |
| **Another moving part** | A process or service to run, monitor and upgrade | stdio for local tools; deploy HTTP servers properly (19) |
| **Context-window budget** | Every tool's name, description and schema is sent to the model | Expose few, focused tools; split servers by domain (6, 12) |
| **Tool-selection errors** | Too many similar tools confuse the model | Clear names and descriptions, narrow tools (6) |
| **Security surface** | A model can now *act* on real systems | Read-only by default, validation, approval, auth (14, 15, 17) |
| **Untrusted servers** | A third-party server can return malicious instructions | Only install servers you trust; review tool calls (13, 17) |
| **Fast-moving spec** | Versions such as 2025-06-18, 2025-11-25 and 2026-07-28 changed details | Pin SDK versions; read release notes (4) |

:::caution[The model is not your security layer]
A system prompt like *"never delete data"* is a **request**, not a control. Real safety comes from what the server **allows**: read-only connections, input validation, allowlists and human approval. Build guardrails into the server.
:::

## A quick decision checklist

Before building an MCP server, answer these questions:

1. **Who will use it?** One app, or several apps, teams or hosts?
2. **What will the model do with it?** Read data, or take actions with side effects?
3. **What is the smallest set of tools** that covers the job? (Aim for 3–10 per server.)
4. **What must never happen?** For example: writes to production, emails without approval, reading files outside a folder.
5. **Where will it run?** Locally for one user (stdio), or shared and remote (HTTP with authentication)?
6. **Who owns it** in production: on-call, upgrades, credentials?

If the answers are "several consumers" and "clear owner", MCP is usually the right call.

## Check your understanding

1. Give three reasons to move a tool from inside an agent into an MCP server.
2. Your team has one internal script that calls two helper functions with an LLM. Should you build an MCP server? Why or why not?
3. Why does exposing 60 tools from one server hurt agent quality?
4. Why is a system prompt not a security boundary, and where should guardrails live instead?

<details>
<summary>Show answers</summary>

1. Any three of: reuse across several agents and hosts; independent deployment and versioning; ownership by the data team; credentials isolated in the server; any implementation language; one central place for validation, approval and audit; dynamic discovery of new tools.
2. Probably not yet. With a single consumer, local tool functions are simpler and faster. Move to MCP when a second consumer appears, the tools need their own credentials, or you want them in an IDE or desktop assistant.
3. Every tool definition uses context-window tokens on every request, and many similar tools make it harder for the model to choose the right one. Accuracy drops and cost rises. Keep servers focused and split by domain.
4. The model can ignore or be tricked out of instructions, for example by prompt injection in data it reads. Guardrails must be enforced in code the model cannot change: in the MCP server, through read-only access, validation, allowlists, authentication and human approval.

</details>

## Key takeaways

- **Why:** build once, use everywhere; decouple tools from agents; discover capabilities at runtime; one place for guardrails.
- **When:** several consumers, IDE or desktop hosts, separate credentials or owners. **Not** for one-off scripts, hot loops, deterministic pipelines or service-to-service APIs.
- **Where:** support, data and analytics, FinTech, communication, ITSM, cloud ops, documents, engineering and RAG.
- **Costs:** an extra component, context budget, tool-selection errors and a bigger security surface. Design the server to manage them.

**Next:** [MCP Architecture and Core Concepts](../03-architecture-and-core-concepts/).

## Official documentation

- [Model Context Protocol – introduction](https://modelcontextprotocol.io/docs/getting-started/intro)
- [MCP example servers](https://modelcontextprotocol.io/examples)
- [MCP security best practices](https://modelcontextprotocol.io/specification/latest/basic/security_best_practices)
