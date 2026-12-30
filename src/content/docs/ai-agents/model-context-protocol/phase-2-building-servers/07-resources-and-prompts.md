---
title: Resources and Prompts
description: Add the other two MCP primitives to the Order Support server - static resources and URI-template resources for read-only context, and reusable prompts with arguments - then read them from a Python client and learn when to choose a tool, a resource or a prompt.
---

**Tools let the model do things. MCP has two more primitives, resources and prompts, which give the application and the user control over context. This lesson adds both to the Order Support server.**

Many teams build MCP servers with tools only. That works, but it pushes everything through the model's decision-making, including things that should be the application's or the user's choice. Resources and prompts fill that gap.

## Three primitives, three controllers

The most useful way to tell the primitives apart is to ask **who decides when they are used**:

| Primitive | Controlled by | Typical use | Analogy |
| --- | --- | --- | --- |
| **Tool** | The **model** | Look up an order, decide a refund, send an email | A function the assistant chooses to call |
| **Resource** | The **application** | Policy documents, a database schema, a file, a record | A file the app attaches to the conversation |
| **Prompt** | The **user** | "Review this refund request", "Write in house style" | A slash command or saved template |

![Who controls each primitive: The LLM decides to call tools such as get_order and check_refund_eligibility. The host application reads and attaches resources such as policy://refund and orders://{id}. The user picks prompts such as refund_review and reply_style from a menu. All three are exposed by the order-support MCP server.](../images/mcp-primitives-control.svg)

:::tip[Resources are like GET, tools are like POST]
A rough rule from web APIs: **resources** are like `GET` endpoints. They are read-only, addressed by a URI and safe to fetch at any time. **Tools** are like `POST` endpoints, actions with parameters and possible side effects. A read-only tool (like `get_order`) is fine too. The difference is that the *model* decides to call it.
:::

## Part 1: resources

A resource is **read-only data identified by a URI**. The server decides the URI scheme. Use something meaningful, such as `policy://refund` or `orders://ORD-1001`.

### Static resources

Add these to `order_server.py`, below the tools:

```python
# ---------------------------------------------------------------- resources
@mcp.resource("policy://refund", mime_type="text/markdown")
def refund_policy() -> str:
    """The current refund and return policy (RP-2026-01)."""
    return (POLICY_DIR / "refund.md").read_text()


@mcp.resource("policy://warranty", mime_type="text/markdown")
def warranty_policy() -> str:
    """The product warranty procedure (WP-2026-02)."""
    return (POLICY_DIR / "warranty.md").read_text()
```

- The decorator argument is the **URI**. Clients see it in `list_resources()`.
- `mime_type` tells the client how to render or process the content (`text/markdown`, `application/json`, `text/plain` and so on).
- The docstring becomes the resource **description**. A host can show it in a picker.
- The function runs **on each read**. If someone edits `refund.md`, the next read returns the new text with no restart.

### Resource templates

A **template** is a family of resources with a parameter in the URI. Clients list templates separately and fill in the parameter:

```python
@mcp.resource("orders://{order_id}", mime_type="application/json")
def order_record(order_id: str) -> str:
    """A single order as JSON, addressed by its ID, for example orders://ORD-1001."""
    order = ORDERS.get(order_id.upper())
    if order is None:
        raise ResourceNotFoundError(f"No order {order_id}")
    return json.dumps(order, indent=2)
```

The `{order_id}` placeholder in the URI maps to the function parameter of the same name. `ResourceNotFoundError` (imported from `mcp.server.mcpserver.exceptions` in the previous lesson) tells the client cleanly that the URI does not exist.

### When to expose something as a resource

| Expose as a **resource** when | Expose as a **tool** when |
| --- | --- |
| The data is context to **read**, such as a policy, schema, README or config | The model needs to **compute, search, decide or change** something |
| The application or user should choose when to include it | The model should decide on its own when it is needed |
| It can be addressed by a stable URI | It needs several parameters or complex input |
| It may be large and should be attached once, not re-fetched every turn | The result depends on the current conversation |

:::caution[Not every client uses resources the same way]
Tools are supported by nearly every MCP host. Resource support varies. Some hosts let users attach resources, some read them automatically, and many agent frameworks ignore them unless you load them yourself (you do this in [Phase 3](../../phase-3-agents/10-mcp-clients-in-python/)). If the model *must* be able to fetch some data by itself, expose it as a tool too, or make sure your client loads the resource.
:::

## Part 2: prompts

A **prompt** is a reusable message template that the server offers to the user. Think of the "saved replies" or slash commands in a support tool. Prompts let the team that owns the server ship **tested instructions** together with the tools those instructions rely on.

Add these to `order_server.py`, below the resources:

```python
# ---------------------------------------------------------------- prompts
@mcp.prompt(title="Refund request review")
def refund_review(order_id: str, customer_message: str) -> list:
    """Review a customer's refund request against the policy and draft a reply."""
    return [
        UserMessage(
            f"A customer wrote about order {order_id}:\n\n> {customer_message}\n\n"
            "1. Call get_order and check_refund_eligibility.\n"
            "2. Decide: approve, reject, or escalate to a human.\n"
            "3. Draft a short, polite reply that cites the policy reference.\n"
            "Never promise a refund the tool did not confirm."
        ),
        AssistantMessage("Understood. I will check the order and the policy before drafting a reply."),
    ]


@mcp.prompt(title="Customer reply style guide")
def reply_style(tone: Literal["formal", "friendly"] = "friendly") -> str:
    """House style for customer replies."""
    return (
        f"Write in a {tone} tone. Use the customer's first name, keep it under 120 words, "
        "state the decision in the first sentence, and end with a clear next step."
    )
```

| Feature | How it works |
| --- | --- |
| Function parameters | Become **prompt arguments**. A host shows them as a form (`order_id`, `customer_message`). |
| Return a `str` | Becomes a single user message |
| Return a list of `UserMessage` / `AssistantMessage` | A multi-turn template. Here the assistant message "primes" the model to follow the procedure. |
| `title=` | A human-friendly name for menus. The function name stays the machine name. |

### MCP prompt vs a prompt in your codebase

You could keep `refund_review` as a string in your agent's code. Why serve it from MCP?

| Prompt in agent code | Prompt served by MCP |
| --- | --- |
| Copied into every app that needs it | Defined once, next to the tools it mentions |
| Changing it means redeploying each app | Update the server, and every client gets the new version |
| Can drift from tool names (`get_order` renamed, prompt not updated) | Tools and prompts are versioned and released together |
| Invisible to users | Discoverable by users in hosts like Claude Desktop or VS Code |

## Part 3: read resources and prompts from a client

Clients use separate methods for each primitive. Add this to `try_server.py`, inside the `async with Client(mcp) as c:` block, or save it as a new script:

```python
        print([ (str(x.uri), x.mime_type) for x in (await c.list_resources()).resources])
        print([x.uri_template for x in (await c.list_resource_templates()).resource_templates])
        print((await c.read_resource("policy://refund")).contents[0].text[:60])
        print((await c.read_resource("orders://ORD-1004")).contents[0].text[:60])
        try:
            await c.read_resource("orders://ORD-0000")
        except Exception as e: print("res err:", type(e).__name__, e)
        print([ (p.name, [a.name for a in p.arguments or []]) for p in (await c.list_prompts()).prompts])
        p = await c.get_prompt("refund_review", {"order_id": "ORD-1003", "customer_message": "My headphones crackle"})
        for m in p.messages: print(m.role, m.content.text[:70])
        p = await c.get_prompt("reply_style", {}); print(p.messages[0].content.text[:40])
```

Expected output:

```
[('policy://refund', 'text/markdown'), ('policy://warranty', 'text/markdown')]
['orders://{order_id}']
# Refund and Return Policy (RP-2026-01, v2.0)

1. **Change o
{
  "order_id": "ORD-1004",
  "customer_name": "Sneha Reddy"
res err: MCPError No order ORD-0000
[('refund_review', ['order_id', 'customer_message']), ('reply_style', ['tone'])]
user A customer wrote about order ORD-1003:

> My headphones crackle

1. Ca
assistant Understood. I will check the order and the policy before drafting a re
Write in a friendly tone. Use the custom
```

| Client method | Returns | Notes |
| --- | --- | --- |
| `list_resources()` | `.resources`: URI, name, description, MIME type | Static resources only |
| `list_resource_templates()` | `.resource_templates`: `uri_template` | Templates are listed separately |
| `read_resource(uri)` | `.contents`: a list with `.text` (or binary `.blob`) | Works for static URIs and filled-in templates |
| `list_prompts()` | `.prompts`: name, title, `arguments` | Arguments include their names and whether they are required |
| `get_prompt(name, args)` | `.messages`: a list of messages with `role` and `content` | Ready to send to an LLM |

A missing resource raises an **exception** on the client (`MCPError`). This differs from tools, where errors come back as a result with `is_error=True`. Wrap `read_resource` in `try`/`except` when the URI comes from user input.

:::tip[Check it visually]
Run `mcp dev order_server.py` and open the **Resources** and **Prompts** tabs in the Inspector. You can read `policy://refund`, fill in the `orders://{order_id}` template, and fill in the `refund_review` arguments to see the generated messages.
:::

## The complete server so far

Your `order_server.py` now has, in this order:

1. Imports, data loading, `OrderStatus`, `OrderId`, `READ_ONLY`
2. `mcp = MCPServer("order-support", instructions=...)`
3. `today()` and `find_order()`
4. Output models: `Order`, `OrderSummary`, `RefundDecision`
5. Tools: `get_order`, `search_orders`, `check_refund_eligibility`
6. Resources: `policy://refund`, `policy://warranty`, `orders://{order_id}`
7. Prompts: `refund_review`, `reply_style`
8. `if __name__ == "__main__": mcp.run()`

In the next lesson you replace step 8 with a `main()` function that can serve over **stdio or HTTP**.

## Check your understanding

1. Who controls each primitive: tools, resources and prompts?
2. You want the agent to see the full product catalogue (2 MB) only when the user asks for it. Resource or tool, and why?
3. What does `orders://{order_id}` give you compared with a tool `get_order_json(order_id)`?
4. Why might a team serve a prompt from MCP instead of hard-coding it in the agent?
5. How does an error reading a resource differ from a tool error on the client side?

<details>
<summary>Show answers</summary>

1. Tools are **model**-controlled, resources are **application**-controlled, and prompts are **user**-controlled.
2. A **resource** fits: it is read-only context, and the application or user decides when to attach it. If the agent must be able to look up specific products on its own, add a search **tool** that returns small results, instead of letting it pull 2 MB at a time.
3. A stable, addressable URI that applications can list, read, cache or show to users, without the model deciding to call anything. A tool is invoked only by the model's choice.
4. The prompt lives next to the tools it references, so they stay in sync. It is updated once on the server instead of in every app, and users can discover it in MCP hosts.
5. A failed `read_resource` raises an exception on the client (`MCPError`). A failed tool call returns a normal result with `is_error=True`, so the model can read the message.

</details>

## Key takeaways

- MCP has three server primitives: **tools** (the model decides), **resources** (the application decides) and **prompts** (the user decides).
- Resources are read-only and addressed by URI. Use **templates** (`orders://{order_id}`) for families of records.
- Prompts are reusable, parameterized message templates. Serve them from MCP so they ship with the tools they use.
- Clients read them with `list_resources`, `list_resource_templates`, `read_resource`, `list_prompts` and `get_prompt`.
- Host support for resources and prompts varies. Anything the model must fetch on its own belongs in a tool.

**Next:** [Transports: stdio and HTTP](../08-transports-stdio-and-http/).

## Official documentation

- [MCP specification: resources](https://modelcontextprotocol.io/specification/latest/server/resources)
- [MCP specification: prompts](https://modelcontextprotocol.io/specification/latest/server/prompts)
- [MCP: core concepts overview](https://modelcontextprotocol.io/docs/learn/server-concepts)
- [MCP Python SDK (GitHub)](https://github.com/modelcontextprotocol/python-sdk)
