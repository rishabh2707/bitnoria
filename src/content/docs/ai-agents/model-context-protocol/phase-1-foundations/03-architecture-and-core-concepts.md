---
title: MCP Architecture and Core Concepts
description: How MCP works under the hood - hosts, clients and servers, the data and transport layers, JSON-RPC messages, the connection lifecycle, capabilities, server and client primitives, and protocol versions.
---

**Phase 1 – Foundations.** Before writing code, you need a clear mental model of how the pieces talk to each other. This lesson covers the vocabulary used in every later lesson, in the MCP specification and in design reviews.

## The three participants

![The host contains the LLM and one MCP client per server. Each client keeps a one-to-one connection to a server: local servers over stdio, remote servers over Streamable HTTP. Servers talk to the real systems such as databases, folders and REST APIs.](../images/mcp-architecture.svg)

| Participant | Responsibility | Analogy |
| --- | --- | --- |
| **Host** | The AI application. It runs the LLM, holds the conversation, creates clients, enforces user consent and decides what context goes to the model. | A **laptop** |
| **MCP client** | One connection to one server. It discovers capabilities, sends requests and receives results and notifications. | The **USB-C port** |
| **MCP server** | A program exposing tools, resources and prompts for one domain. It owns the credentials and the business rules. | A **USB-C device** (drive, monitor, dock) |

Three important consequences follow:

1. **One client per server.** A host connected to an orders server, a files server and a CRM server has *three* clients. Servers never see each other.
2. **The server never sees the whole conversation.** It only receives the tool arguments the model chose to send. This is good for privacy and isolation.
3. **The LLM never talks to the server directly.** The model *proposes* a tool call; the host executes it through the client. This gives the host a place to ask for approval.

## Two layers: data and transport

MCP is split into two layers, like HTTP sitting on top of TCP:

| Layer | Defines | Details |
| --- | --- | --- |
| **Data layer** | *What* is said | JSON-RPC 2.0 messages, lifecycle, capabilities, tools, resources, prompts, notifications |
| **Transport layer** | *How* bytes move | **stdio** (local subprocess) or **Streamable HTTP** (remote), plus authentication for HTTP |

The same `tools/call` message looks identical over both transports. You can therefore develop locally over stdio and deploy remotely over HTTP **without changing your tools** (lesson 8).

## JSON-RPC: the message format

Every MCP message is a [JSON-RPC 2.0](https://www.jsonrpc.org/specification) message. There are three kinds:

| Kind | Has `id`? | Expects a reply? | Example |
| --- | --- | --- | --- |
| **Request** | Yes | Yes | `tools/call`, `resources/read` |
| **Response** | Yes (same id) | – | The result, or an error |
| **Notification** | No | No | `notifications/progress`, `notifications/tools/list_changed` |

A tool call on the wire:

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "method": "tools/call",
  "params": {
    "name": "get_order",
    "arguments": { "order_id": "ORD-1003" }
  }
}
```

The response, captured from the order server you will build in lesson 6:

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "result": {
    "content": [
      {
        "type": "text",
        "text": "{\"order_id\":\"ORD-1003\",\"customer_name\":\"Amit Kumar\",\"product\":\"Headphones\",\"status\":\"Delivered\", ...}"
      }
    ],
    "structuredContent": {
      "order_id": "ORD-1003",
      "customer_name": "Amit Kumar",
      "product": "Headphones",
      "amount": 2500.0,
      "currency": "INR",
      "status": "Delivered",
      "payment_status": "Paid",
      "delivered_on": "2026-12-08"
    },
    "isError": false
  }
}
```

Notice the two copies of the result:

- **`content`** is a list of content blocks (text, image, audio, embedded resource) that is shown to the **model**.
- **`structuredContent`** is typed JSON that matches the tool's **output schema**. **Programs** use it reliably, without parsing text.

:::note[camelCase on the wire, snake_case in Python]
The protocol uses camelCase (`inputSchema`, `structuredContent`, `isError`). The Python SDK exposes the same fields in snake_case (`tool.input_schema`, `result.structured_content`, `result.is_error`). You will see both in this course.
:::

You never write these messages by hand. The SDK does that for you. Knowing what they look like helps a lot when you debug with the MCP Inspector (lesson 18).

## How a tool is described

When a client calls `tools/list`, each tool comes back with a name, a description, JSON schemas and optional hints. Here is the real definition the SDK generates for `get_order` (shortened):

```json
{
  "name": "get_order",
  "description": "Get the full details of one order: product, amount, status, payment and delivery date. Use this whenever the customer mentions an order ID.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "order_id": {
        "type": "string",
        "description": "Order ID in the form ORD-1234",
        "pattern": "^ORD-\\d{4}$"
      }
    },
    "required": ["order_id"]
  },
  "outputSchema": { "title": "Order", "type": "object", "properties": { "...": "..." } },
  "annotations": { "readOnlyHint": true, "openWorldHint": false }
}
```

This JSON is **all the model knows** about your tool. The name, description and schema decide whether the model calls it correctly. That is why lesson 6 is all about tool design.

## The connection lifecycle

![The client connects and negotiates the protocol version and capabilities, discovers tools, resources and prompts, then calls tools and reads resources. The server returns results and may send progress or ask the user for input. Finally the connection closes.](../images/mcp-lifecycle.svg)

| Phase | What happens |
| --- | --- |
| **1. Connect** | The client and server agree on a **protocol version** and exchange **capabilities** ("I support tools and resources", "I can handle elicitation"). The server may also send **instructions** that the host can pass to the model. |
| **2. Discover** | The client lists tools, resources and prompts. Hosts usually do this at startup and cache the result. |
| **3. Operate** | The model proposes tool calls; the client sends `tools/call` and returns results. The server may send **progress** notifications or ask the user something (**elicitation**). |
| **4. Close** | For stdio the client closes the subprocess's stdin. For HTTP the session ends or simply expires. |

:::tip[Protocol versions]
MCP versions are dates. **2024-11-05**, **2025-03-26**, **2025-06-18** and **2025-11-25** start with an `initialize` handshake. The newest version, **2026-07-28**, is *stateless*: a client can call `server/discover` and send version information with each request. That makes remote servers much easier to scale. The Python SDK's `Client` handles both automatically (`mode="auto"`), so your code does not change.
:::

## Capabilities: what each side offers

During connection both sides declare **capabilities**. A feature is used only if the other side declared it.

**Server capabilities (server primitives):**

| Primitive | Purpose | Methods |
| --- | --- | --- |
| **Tools** | Actions and queries the model can invoke | `tools/list`, `tools/call` |
| **Resources** | Read-only context identified by URIs, plus URI templates | `resources/list`, `resources/templates/list`, `resources/read` |
| **Prompts** | Reusable message templates with arguments | `prompts/list`, `prompts/get` |
| **Completions** | Autocomplete for prompt and resource-template arguments | `completion/complete` |

**Client capabilities (client primitives).** The server can ask the *client* for these:

| Primitive | Purpose | Example |
| --- | --- | --- |
| **Elicitation** | Ask the **user** for input or confirmation in the middle of a tool call | "Send this email to rahul@example.com? [Approve]" (lesson 15) |
| **Sampling** | Ask the **host's LLM** to generate text, so the server needs no API key of its own | A server that asks the host's model to summarise a document |
| **Roots** | Tell the server which folders or URIs the user has allowed | An IDE sharing the open project folder |

**Notifications** keep both sides in sync without polling:

- `notifications/progress`: "processed 3 of 5 items" (lesson 9).
- `notifications/tools/list_changed`: "my tool list changed, please list again".
- `notifications/resources/updated`: "a resource you subscribed to has changed".

:::caution[Deprecated: protocol logging]
Older tutorials use `ctx.info(...)` to send log messages to the client. The **logging capability is deprecated** as of protocol version 2026-07-28. In this course servers log with Python's standard `logging` module to **stderr**, which works with every transport (lesson 8).
:::

## Who controls what

| Primitive | Controlled by | Why it matters |
| --- | --- | --- |
| **Tools** | **Model** | The LLM decides when to call them, so they need excellent descriptions and strict validation |
| **Resources** | **Application** | The host or user chooses what to attach, which makes them predictable context |
| **Prompts** | **User** | Explicit user choice, for example a `/refund_review` slash command |

This control model is a useful design guide. If the *user* should decide when something is used, make it a prompt. If the *app* should load it as context, make it a resource. If the *model* should decide, make it a tool.

## Putting it together: one request, end to end

![One question, two tool calls: The user asks whether order ORD-1003 can be returned. The host's LLM chooses get_order; the MCP client sends tools/call to the order server and returns the result. The LLM then chooses check_refund_eligibility, the server replies that the order is eligible within the 30-day defective window, and the host answers the user.](../images/mcp-refund-sequence.svg)

## Check your understanding

1. A host connects to four MCP servers. How many MCP clients does it have?
2. What is the difference between `content` and `structuredContent` in a tool result?
3. Which primitive lets a *server* ask the *user* to confirm an action?
4. Why can you switch a server from stdio to HTTP without changing its tools?
5. You want the user to explicitly start a "monthly report" workflow. Should it be a tool, a resource or a prompt?

<details>
<summary>Show answers</summary>

1. Four. Each client holds exactly one connection to one server.
2. `content` is a list of content blocks (usually text) shown to the model. `structuredContent` is typed JSON that matches the tool's output schema, for programs to use without parsing.
3. **Elicitation**, a client capability. The server sends an elicitation request and the host shows it to the user.
4. MCP separates the data layer (JSON-RPC messages, tools, resources, prompts) from the transport layer (stdio or HTTP). The tool messages are identical on both transports.
5. A **prompt**. Prompts are user-controlled templates, typically shown as slash commands. The prompt can then guide the model to call the right tools.

</details>

## Key takeaways

- **Host** (the AI app) → one **client** per server → **server** (your program). The LLM proposes calls; the host executes them.
- MCP has a **data layer** (JSON-RPC, lifecycle, primitives) and a **transport layer** (stdio or Streamable HTTP).
- Servers offer **tools, resources, prompts** (and completions). Clients can offer **elicitation, sampling and roots**.
- Tool definitions (name, description, schemas, annotations) are **everything the model knows** about a tool.
- Protocol versions are dates; the SDK negotiates them for you, including the stateless **2026-07-28** version.

**Next:** [Setting Up Your MCP Development Environment](../04-setup/).

## Official documentation

- [MCP architecture overview](https://modelcontextprotocol.io/docs/learn/architecture)
- [MCP specification – lifecycle](https://modelcontextprotocol.io/specification/latest/basic/lifecycle)
- [MCP specification – server features](https://modelcontextprotocol.io/specification/latest/server)
- [JSON-RPC 2.0 specification](https://www.jsonrpc.org/specification)
