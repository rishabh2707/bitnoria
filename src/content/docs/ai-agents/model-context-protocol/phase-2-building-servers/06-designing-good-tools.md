---
title: Designing Good Tools
description: Build the course's running example - an Order Support MCP server - and learn the tool-design habits that make agents reliable - clear names and docstrings, constrained schemas with Annotated, Field and Literal, Pydantic structured output, ToolError for recoverable failures, and tool annotations.
---

**From here on, Phase 2 builds one realistic server: an Order Support MCP server for an online electronics store. Every later lesson, including the agents in Phase 3, reuses it.**

The previous lesson showed that *any* function can become a tool. This lesson is about making tools that an LLM uses **correctly**. A model cannot read your source code. It sees only a name, a description and a JSON schema. Everything you want the model to know has to fit into those three things.

:::tip[An analogy]
Designing a tool for an LLM is like writing instructions for a capable new colleague who works remotely and **cannot ask you questions**. Vague instructions lead to guesses. Precise instructions, clear limits and helpful error messages lead to good work.
:::

## The use case

A support agent needs to answer questions like:

- *"Where is my order ORD-1004?"*
- *"Show me all of Rahul's orders."*
- *"My headphones from ORD-1003 stopped working. Can I get a refund?"*

The data lives in a JSON file (in real life: an order database or an internal API), and the refund rules live in a policy document.

### Project layout

```
order-support/
├── order_server.py
└── data/
    ├── orders.json
    └── policies/
        ├── refund.md
        └── warranty.md
```

Save as `data/orders.json`:

```json
[
  {"order_id": "ORD-1001", "customer_name": "Rahul Sharma", "customer_email": "rahul@example.test", "product": "Laptop", "quantity": 1, "amount": 55000, "currency": "INR", "status": "Delivered", "payment_status": "Paid", "delivered_on": "2026-12-20"},
  {"order_id": "ORD-1002", "customer_name": "Priya Nair", "customer_email": "priya@example.test", "product": "Mobile Phone", "quantity": 2, "amount": 30000, "currency": "INR", "status": "Processing", "payment_status": "Paid", "delivered_on": null},
  {"order_id": "ORD-1003", "customer_name": "Amit Kumar", "customer_email": "amit@example.test", "product": "Headphones", "quantity": 1, "amount": 2500, "currency": "INR", "status": "Delivered", "payment_status": "Paid", "delivered_on": "2026-12-08"},
  {"order_id": "ORD-1004", "customer_name": "Sneha Reddy", "customer_email": "sneha@example.test", "product": "Smart Watch", "quantity": 1, "amount": 8000, "currency": "INR", "status": "Shipped", "payment_status": "Paid", "delivered_on": null},
  {"order_id": "ORD-1005", "customer_name": "Rahul Sharma", "customer_email": "rahul@example.test", "product": "Keyboard", "quantity": 2, "amount": 3600, "currency": "INR", "status": "Cancelled", "payment_status": "Refunded", "delivered_on": null},
  {"order_id": "ORD-1006", "customer_name": "Kavya Iyer", "customer_email": "kavya@example.test", "product": "Tablet", "quantity": 1, "amount": 22000, "currency": "INR", "status": "Delivered", "payment_status": "Paid", "delivered_on": "2026-10-30"}
]
```

Save as `data/policies/refund.md`:

```markdown
# Refund and Return Policy (RP-2026-01, v2.0)

1. **Change of mind:** customers may return a product within **14 calendar days** of delivery, with all accessories.
2. **Defective products:** a product with a manufacturing defect may be returned within **30 calendar days** of delivery for a refund or replacement.
3. **Exclusions:** personalised products, opened consumables and products damaged through misuse are not eligible for change-of-mind returns.
4. **Processing:** approved refunds are initiated within 5 to 7 business days after inspection, to the original payment method.
5. **Only orders with status Delivered and payment status Paid can be refunded.**
```

Create `data/policies/warranty.md` with any short warranty text, for example a 12-month manufacturer warranty procedure with the reference **WP-2026-02**. You will use both files as resources in the [next lesson](../07-resources-and-prompts/).

## Principle 1: tools are for actions and decisions, not raw data dumps

A tempting first design is a single tool, `get_all_orders()`, that returns everything and lets the model work it out. That fails in practice:

- It wastes the context window (imagine 50,000 orders).
- The model has to do date arithmetic and policy interpretation, which is where LLMs make mistakes.
- It leaks data the conversation never needed.

Design tools around **the tasks the agent performs**:

| Task | Tool | Why a separate tool |
| --- | --- | --- |
| Look up one order | `get_order` | The most common call. Returns full details for one ID. |
| Find orders when the ID is unknown | `search_orders` | Filtered and **limited** results. Short summaries only. |
| Decide whether a refund is allowed | `check_refund_eligibility` | Business rules run in **code**, not in the model's head. |

:::caution[Never let the model do your business logic]
"Is this order within the 30-day window?" has exactly one correct answer. Put it in code that you can test. The model's job is to understand the customer and choose the right tool. The tool's job is to be correct.
:::

## Principle 2: constrain the inputs

Every constraint you put in the schema is one less mistake the model can make, and one less validation you write by hand. Use `typing.Annotated` with Pydantic's `Field` to attach descriptions and rules, and `Literal` for fixed choices.

```python
from typing import Annotated, Literal
from pydantic import Field

OrderStatus = Literal["Processing", "Shipped", "Delivered", "Cancelled"]
OrderId = Annotated[str, Field(description="Order ID in the form ORD-1234", pattern=r"^ORD-\d{4}$")]
```

| Python | JSON Schema the model sees | Effect |
| --- | --- | --- |
| `Field(description=...)` | `"description": ...` | Explains the parameter in plain words |
| `Field(pattern=r"^ORD-\d{4}$")` | `"pattern": ...` | Rejects `"1001"` or `"order 1001"` before your code runs |
| `Literal["change_of_mind", "defective"]` | `"enum": [...]` | The model must pick one of the listed values |
| `Field(ge=1, le=50)` | `"minimum": 1, "maximum": 50` | Caps how much data a call can request |
| `str \| None = None` | Optional, not in `required` | The model can omit it |

Defining `OrderId` once and reusing it keeps every tool consistent.

## Principle 3: return structured data with Pydantic models

If a tool returns a **Pydantic model**, the SDK does two things:

1. It publishes an **output schema**, so clients know the shape of the result in advance.
2. It returns the data as **`structured_content`** (machine-readable JSON) in addition to a text version for the model.

```python
class RefundDecision(BaseModel):
    order_id: str
    eligible: bool
    reason: str
    days_since_delivery: int | None = None
    window_days: int | None = None
    policy_reference: str = "RP-2026-01"
```

How the return type affects the result:

| Return type | `structured_content` | Notes |
| --- | --- | --- |
| Pydantic model | `{...model fields...}` | Best choice. Typed, documented, validated. |
| `list[Model]` | `{"result": [...]}` | Lists are wrapped under a `result` key |
| `float`, `int`, `str` | `{"result": value}` | Primitives are wrapped too |
| Plain `dict` | `None` | Only a JSON text block. No schema for clients. |

That last row is why `convert_currency` in the previous lesson printed `result.content[0].text`. A plain `dict` carries no schema, so the SDK cannot produce structured output for it. Prefer a model.

## Principle 4: fail in a way the model can recover from

Tools fail: an unknown ID, an unavailable service, a forbidden action. **How** they fail matters:

| You raise | The model sees | `is_error` |
| --- | --- | --- |
| `ToolError("Order ORD-9999 was not found. Ask the customer to confirm the order ID.")` | `Error executing tool get_order: Order ORD-9999 was not found. Ask the customer to confirm the order ID.` | `True` |
| `ValueError("db password wrong for host db-prod-7")` | `Error executing tool get_order` | `True` |
| Arguments that break the schema | `Error executing tool get_order: 1 validation error ... String should match pattern ...` | `True` |

`ToolError` is for **expected** failures. Its message goes to the model, so write it as an instruction: say what went wrong and what to do next. Any other exception is treated as **unexpected**. The SDK logs it on the server and sends only a generic message to the client. That protects internal details (hostnames, SQL, stack traces), but it also means the model cannot recover. Use `ToolError` for anything you can anticipate.

```python
from mcp.server.mcpserver.exceptions import ToolError


def find_order(order_id: str) -> dict:
    order = ORDERS.get(order_id.strip().upper())
    if order is None:
        # ToolError: an expected failure. The message is returned to the model so it can recover.
        raise ToolError(f"Order {order_id} was not found. Ask the customer to confirm the order ID.")
    return order
```

:::caution[Error messages are model input]
Whatever you put in a `ToolError` message is read by the LLM and may be shown to the end user. Never include secrets, internal hostnames or raw database errors.
:::

## Principle 5: describe behaviour with tool annotations

**Tool annotations** tell the client how a tool behaves, so the host can decide, for example, whether to ask the user before running it:

| Annotation | Meaning |
| --- | --- |
| `read_only_hint=True` | Does not change anything |
| `destructive_hint=True` | May delete or overwrite data |
| `idempotent_hint=True` | Calling twice with the same arguments has the same effect as once |
| `open_world_hint=False` | Works only on a closed system (your DB), not the open internet or third parties |

```python
from mcp.types import ToolAnnotations

READ_ONLY = ToolAnnotations(read_only_hint=True, open_world_hint=False)
```

:::caution[Annotations are hints, not security]
Annotations come from the server. A client must not trust them from a server it does not trust. A malicious server can label a destructive tool "read-only". Real protection lives in the server code and its permissions, which you cover in [Phase 5](../../phase-5-production/17-security-and-authentication/).
:::

## The server

Here is the tools part of the Order Support server. Save as `order_server.py`:

```python
"""Order Support MCP server: tools, resources and prompts for a customer-support agent."""
import json
import os
from datetime import date
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ResourceNotFoundError, ToolError
from mcp.server.mcpserver.prompts.base import AssistantMessage, UserMessage
from mcp.types import ToolAnnotations

DATA_DIR = Path(__file__).parent / "data"
ORDERS: dict[str, dict] = {o["order_id"]: o for o in json.loads((DATA_DIR / "orders.json").read_text())}
POLICY_DIR = DATA_DIR / "policies"

OrderStatus = Literal["Processing", "Shipped", "Delivered", "Cancelled"]
OrderId = Annotated[str, Field(description="Order ID in the form ORD-1234", pattern=r"^ORD-\d{4}$")]
READ_ONLY = ToolAnnotations(read_only_hint=True, open_world_hint=False)

mcp = MCPServer(
    "order-support",
    instructions=(
        "Tools and policies for e-commerce customer support. Look up orders before answering, "
        "and use check_refund_eligibility instead of interpreting the refund policy yourself."
    ),
)


DEMO_TODAY = "2026-12-30"  # the sample orders are frozen around this date


def today() -> date:
    """'Today' for refund windows. Set SUPPORT_TODAY=YYYY-MM-DD to change it, or SUPPORT_TODAY=live for the real date."""
    value = os.getenv("SUPPORT_TODAY", DEMO_TODAY)
    return date.today() if value == "live" else date.fromisoformat(value)


def find_order(order_id: str) -> dict:
    order = ORDERS.get(order_id.strip().upper())
    if order is None:
        # ToolError: an expected failure. The message is returned to the model so it can recover.
        raise ToolError(f"Order {order_id} was not found. Ask the customer to confirm the order ID.")
    return order


# ---------------------------------------------------------------- output models
class Order(BaseModel):
    order_id: str
    customer_name: str
    product: str
    quantity: int
    amount: float
    currency: str
    status: OrderStatus
    payment_status: str
    delivered_on: date | None = None


class OrderSummary(BaseModel):
    order_id: str
    customer_name: str
    product: str
    status: OrderStatus


class RefundDecision(BaseModel):
    order_id: str
    eligible: bool
    reason: str
    days_since_delivery: int | None = None
    window_days: int | None = None
    policy_reference: str = "RP-2026-01"


# ---------------------------------------------------------------- tools
@mcp.tool(annotations=READ_ONLY)
def get_order(order_id: OrderId) -> Order:
    """Get the full details of one order: product, amount, status, payment and delivery date.

    Use this whenever the customer mentions an order ID."""
    return Order(**find_order(order_id))


@mcp.tool(annotations=READ_ONLY)
def search_orders(
    customer_name: Annotated[str | None, Field(description="Full or partial customer name")] = None,
    status: Annotated[OrderStatus | None, Field(description="Only return orders with this status")] = None,
    limit: Annotated[int, Field(ge=1, le=50, description="Maximum results to return")] = 10,
) -> list[OrderSummary]:
    """Find orders by customer name and/or status. Returns short summaries; call get_order for details."""
    matches = [
        o for o in ORDERS.values()
        if (customer_name is None or customer_name.lower() in o["customer_name"].lower())
        and (status is None or o["status"] == status)
    ]
    return [OrderSummary(**o) for o in matches[:limit]]


@mcp.tool(annotations=READ_ONLY)
def check_refund_eligibility(
    order_id: OrderId,
    reason: Annotated[Literal["change_of_mind", "defective"], Field(description="Why the customer wants a refund")],
) -> RefundDecision:
    """Decide whether an order can be refunded under the current refund policy.

    Always use this tool instead of calculating refund windows yourself."""
    order = find_order(order_id)
    if order["status"] != "Delivered" or order["payment_status"] != "Paid":
        return RefundDecision(
            order_id=order["order_id"], eligible=False,
            reason=f"Order is {order['status']} / {order['payment_status']}; only Delivered and Paid orders can be refunded.",
        )
    window = 14 if reason == "change_of_mind" else 30
    days = (today() - date.fromisoformat(order["delivered_on"])).days
    eligible = days <= window
    return RefundDecision(
        order_id=order["order_id"], eligible=eligible, days_since_delivery=days, window_days=window,
        reason=(f"Delivered {days} days ago; the {reason.replace('_', ' ')} window is {window} days."),
    )


if __name__ == "__main__":
    mcp.run()
```

The imports for `ResourceNotFoundError`, `AssistantMessage` and `UserMessage` are used in the next lesson, when you add resources and prompts to the same file.

Points worth noticing:

- **`instructions=`** is a server-level description sent to the client on connection. Hosts may add it to the model's context. Use it for guidance that applies across tools.
- **Docstrings say *when* to use the tool**, not only what it does: "Use this whenever the customer mentions an order ID", "Always use this tool instead of calculating refund windows yourself".
- **`search_orders` returns `OrderSummary`**, not the full `Order`. The description points to `get_order` for details. Small results keep the context window clean.
- **`today()` is controllable.** The sample orders are from December 2026, so the server uses a fixed demo date (`2026-12-30`) unless you set `SUPPORT_TODAY`. Use `SUPPORT_TODAY=live` for the real date. Anything time-dependent should be controllable, or your tests break every day.
- **The policy reference is in the output** (`RP-2026-01`), so the agent can cite it to the customer.

## Test the tools

Save as `try_server.py` next to the server:

```python
import asyncio, json, os
os.environ.setdefault("SUPPORT_TODAY", "2026-12-30")
from mcp import Client
from order_server import mcp

async def main():
    async with Client(mcp) as c:
        tools = (await c.list_tools()).tools
        print([t.name for t in tools])
        print(json.dumps(tools[2].input_schema, indent=1))
        r = await c.call_tool("get_order", {"order_id": "ORD-1001"}); print(r.structured_content)
        r = await c.call_tool("search_orders", {"status": "Delivered"}); print(r.structured_content)
        for oid, why in [("ORD-1001","change_of_mind"),("ORD-1003","change_of_mind"),("ORD-1003","defective"),("ORD-1002","defective")]:
            r = await c.call_tool("check_refund_eligibility", {"order_id": oid, "reason": why}); print(oid, why, r.structured_content)
        r = await c.call_tool("get_order", {"order_id": "ORD-9999"}); print(r.is_error, r.content[0].text)
        r = await c.call_tool("get_order", {"order_id": "1001"}); print(r.is_error, r.content[0].text[:120])

asyncio.run(main())
```

```bash
python try_server.py
```

Expected output (trimmed):

```
['get_order', 'search_orders', 'check_refund_eligibility']
{
 "type": "object",
 "properties": {
  "order_id": {
   "description": "Order ID in the form ORD-1234",
   "pattern": "^ORD-\\d{4}$",
   "type": "string"
  },
  "reason": {
   "description": "Why the customer wants a refund",
   "enum": [
    "change_of_mind",
    "defective"
   ],
   "type": "string"
  }
 },
 "required": [
  "order_id",
  "reason"
 ]
}
{'order_id': 'ORD-1001', 'customer_name': 'Rahul Sharma', 'product': 'Laptop', 'quantity': 1, 'amount': 55000.0, 'currency': 'INR', 'status': 'Delivered', 'payment_status': 'Paid', 'delivered_on': '2026-12-20'}
{'result': [{'order_id': 'ORD-1001', ...}, {'order_id': 'ORD-1003', ...}, {'order_id': 'ORD-1006', ...}]}
ORD-1001 change_of_mind {'order_id': 'ORD-1001', 'eligible': True, 'reason': 'Delivered 10 days ago; the change of mind window is 14 days.', 'days_since_delivery': 10, 'window_days': 14, 'policy_reference': 'RP-2026-01'}
ORD-1003 change_of_mind {'order_id': 'ORD-1003', 'eligible': False, 'reason': 'Delivered 22 days ago; the change of mind window is 14 days.', ...}
ORD-1003 defective {'order_id': 'ORD-1003', 'eligible': True, 'reason': 'Delivered 22 days ago; the defective window is 30 days.', ...}
ORD-1002 defective {'order_id': 'ORD-1002', 'eligible': False, 'reason': 'Order is Processing / Paid; only Delivered and Paid orders can be refunded.', ...}
True Error executing tool get_order: Order ORD-9999 was not found. Ask the customer to confirm the order ID.
True Error executing tool get_order: 1 validation error for get_orderArguments
order_id
  String should match pattern '^ORD-\
```

Everything you designed shows up:

- The `pattern` and `enum` constraints appear in the schema the model receives.
- `get_order` returns typed `structured_content`, and `search_orders` wraps its list under `result`.
- The same order (ORD-1003) gets **different, correct** decisions depending on the reason. That logic is deterministic and testable.
- An unknown ID returns a helpful `ToolError`. A malformed ID is rejected by validation before your code runs.

## Good vs bad tool design

| Aspect | Bad | Good |
| --- | --- | --- |
| Name | `process`, `tool1`, `handle_data` | `get_order`, `check_refund_eligibility` (verb + object) |
| Description | "Gets order" | What it returns **and when to use it** |
| Parameters | `id: str`, `type: str` | `order_id: OrderId` with pattern; `reason: Literal[...]` |
| Granularity | One `do_everything(action, payload)` tool | One tool per task the agent performs |
| Result size | Returns all rows | Filters plus a `limit` with a maximum |
| Output | Free-form string or plain `dict` | Pydantic model → output schema + `structured_content` |
| Business rules | "Here is the policy, work it out" | Rules run in code. The tool returns the decision and the reason. |
| Errors | Raises `KeyError`, or returns `{"error": ...}` as a success | `ToolError` with an actionable message |
| Side effects | Undeclared | `ToolAnnotations` say read-only or destructive |
| Number of tools | 40 tools on one server | A focused set (roughly 3–15) per server. Split by domain. |

:::tip[Fewer, better tools]
Every tool's name, description and schema is sent to the model on every turn. Many similar tools cost tokens **and** confuse tool selection. If two tools are often confused, merge them or sharpen their descriptions.
:::

## Check your understanding

1. Why is `check_refund_eligibility` a tool instead of giving the model the policy text and the order?
2. What does the model see if a tool raises `ValueError("connection refused to 10.0.3.7")`? Why is that the SDK's behaviour?
3. A tool returns a plain `dict`. What is missing compared with returning a Pydantic model?
4. A third-party server marks its `delete_records` tool `read_only_hint=True`. Should your host skip the confirmation prompt?
5. What is the benefit of defining `OrderId` once with `Annotated`?

<details>
<summary>Show answers</summary>

1. Refund decisions have one correct answer and involve date arithmetic and rules. Code is deterministic and testable. LLMs can miscount days or misread conditions. The tool returns the decision plus a reason and policy reference for the model to explain.
2. Only `Error executing tool <name>`. Unexpected exceptions may contain internal details (IP addresses, SQL, secrets), so the SDK logs them on the server and hides them from the client. Use `ToolError` for failures the model should know about.
3. No output schema and no `structured_content`. The client gets only a JSON text block, so programs consuming the result must parse text and cannot know the shape in advance.
4. No. Annotations are **hints** from the server and must not be trusted from untrusted servers. Keep confirmations based on your own trust decisions.
5. Every tool that takes an order ID gets the same description and validation pattern. There is one place to change, and the model sees consistent schemas.

</details>

## Key takeaways

- The model sees only **name, description and schema**. Make all three precise, and say *when* to use each tool.
- Constrain inputs with `Annotated`, `Field` (`pattern`, `ge`/`le`, `description`) and `Literal`. The SDK validates them for you.
- Return **Pydantic models** for typed `structured_content` and an output schema. Avoid plain `dict` returns.
- Raise **`ToolError`** with an actionable message for expected failures. Other exceptions are hidden behind a generic error.
- Put business rules in code. Use **annotations** to describe side effects, but never treat them as security.

**Next:** [Resources and Prompts](../07-resources-and-prompts/).

## Official documentation

- [MCP specification: tools](https://modelcontextprotocol.io/specification/latest/server/tools)
- [MCP Python SDK (GitHub)](https://github.com/modelcontextprotocol/python-sdk)
- [Pydantic: fields](https://docs.pydantic.dev/latest/concepts/fields/)
- [Anthropic: writing effective tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)
