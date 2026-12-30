---
title: "Use Case: A Read-Only Database MCP Server"
description: Give an AI agent safe access to a banking database - a read-only SQLite connection, SQL validation with sqlglot, table allowlists, forced LIMITs, schema tools and resources, narrow tools vs free-form SQL, pytest tests through a real MCP client, and how to move the design to PostgreSQL.
---

**Phase 4 – Real-World Use Cases.** So far you have built servers on top of a JSON file. In this phase you will connect MCP to the systems companies actually run: a relational database (this lesson), actions that need human approval such as emails (lesson 15), and existing REST APIs and cloud services (lesson 16). Each lesson follows the same path: business problem → design → code → run → what can go wrong.

## The business problem

The risk and operations team at a small digital bank asks the same kinds of questions every day:

- *"Which customers have flagged transactions this month?"*
- *"Show the total balance per customer, highest first."*
- *"Which active loans are more than 30 days past due?"*

Today an analyst writes the SQL by hand. The team wants an assistant that can answer these questions in plain English, inside the tools they already use: an internal chat agent, VS Code, Claude Desktop.

The obvious design is *"let the LLM write SQL"*. The obvious risk is that the LLM, or a user prompting it, writes `DELETE FROM customers`.

| Requirement | What it means for the server |
| --- | --- |
| Answer ad-hoc questions | The model must be able to discover the schema and run queries |
| Never change data | No `INSERT`, `UPDATE`, `DELETE`, `DROP`, no matter what the prompt says |
| Never leak internal tables | Only approved business tables, not system catalogues |
| Never return a million rows | Results are capped, so the model's context window and your bill stay small |
| Auditable | Every query that runs is logged |

Think of the server as a **bank teller window**. Customers (the model) can ask for anything through the window, but the teller (your server) decides what is allowed, and the vault (the database) only opens in read-only mode anyway.

## The design: three layers of defence

One safety check is never enough. The server stacks three independent layers, so a bug in one does not open the database:

![Three layers of protection for run_query: SQL from the agent is first validated with sqlglot: only one SELECT on allowed tables. Rejected queries return a ToolError whose message goes back to the model. Accepted queries are wrapped in SELECT * FROM (...) LIMIT n and run against a SQLite database opened read-only with mode=ro and PRAGMA query_only, returning rows as structured JSON.](../images/mcp-sql-guardrails.svg)

| Layer | Mechanism | Stops |
| --- | --- | --- |
| 1. Read-only connection | `file:...?mode=ro` URI plus `PRAGMA query_only = ON` | Any write, even if validation has a bug |
| 2. SQL validation | Parse with **sqlglot**, allow exactly one `SELECT`, check every table against an allowlist | Writes, stacked statements (`SELECT 1; DROP ...`), system tables |
| 3. Forced limit | Wrap the query: `SELECT * FROM (<query>) LIMIT n`, with `n` validated between 1 and 100 | Huge result sets |

:::tip
Layer 1 is the one that really protects you, because the **database** enforces it. Layers 2 and 3 exist so the model gets a **clear, early error message** it can act on, instead of a cryptic database exception.
:::

## Step 1: Seed a demo database

Create a `fintech/` folder and install the two extra packages:

```bash
pip install sqlglot pytest
```

Save as `fintech/seed_db.py`:

```python
"""Create a small demo banking database: customers, accounts, transactions, loans."""
import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).parent / "fintech.db"

SCHEMA = """
CREATE TABLE customers (customer_id TEXT PRIMARY KEY, full_name TEXT, city TEXT, kyc_status TEXT, risk_rating TEXT);
CREATE TABLE accounts (account_id TEXT PRIMARY KEY, customer_id TEXT REFERENCES customers, account_type TEXT, balance REAL, currency TEXT);
CREATE TABLE transactions (txn_id TEXT PRIMARY KEY, account_id TEXT REFERENCES accounts, txn_date TEXT, amount REAL, txn_type TEXT, merchant TEXT, status TEXT);
CREATE TABLE loans (loan_id TEXT PRIMARY KEY, customer_id TEXT REFERENCES customers, principal REAL, interest_rate REAL, status TEXT, days_past_due INTEGER);
"""

CUSTOMERS = [
    ("CUST001", "Rahul Sharma", "Mumbai", "Verified", "Low"),
    ("CUST002", "Priya Nair", "Bengaluru", "Verified", "Medium"),
    ("CUST003", "Amit Kumar", "Delhi", "Pending", "High"),
    ("CUST004", "Sneha Patel", "Ahmedabad", "Verified", "Low"),
]
ACCOUNTS = [
    ("ACC1001", "CUST001", "Savings", 245000.0, "INR"),
    ("ACC1002", "CUST001", "Current", 80500.0, "INR"),
    ("ACC1003", "CUST002", "Savings", 132000.0, "INR"),
    ("ACC1004", "CUST003", "Savings", 9800.0, "INR"),
    ("ACC1005", "CUST004", "Savings", 410000.0, "INR"),
]
TRANSACTIONS = [
    ("TXN0001", "ACC1001", "2026-12-01", -4500.0, "Debit", "Grocery Mart", "Completed"),
    ("TXN0002", "ACC1001", "2026-12-03", 120000.0, "Credit", "Salary", "Completed"),
    ("TXN0003", "ACC1003", "2026-12-05", -65000.0, "Debit", "Electronics Hub", "Flagged"),
    ("TXN0004", "ACC1004", "2026-12-06", -9500.0, "Debit", "Crypto Exchange", "Flagged"),
    ("TXN0005", "ACC1005", "2026-12-08", -2300.0, "Debit", "Fuel Station", "Completed"),
    ("TXN0006", "ACC1002", "2026-12-10", -15000.0, "Debit", "Office Rent", "Completed"),
]
LOANS = [
    ("LOAN001", "CUST001", 500000.0, 8.5, "Active", 0),
    ("LOAN002", "CUST003", 150000.0, 13.0, "Active", 45),
    ("LOAN003", "CUST004", 900000.0, 7.9, "Closed", 0),
]


def seed(path: Path = DB_PATH) -> Path:
    path.unlink(missing_ok=True)
    with sqlite3.connect(path) as conn:
        conn.executescript(SCHEMA)
        conn.executemany("INSERT INTO customers VALUES (?,?,?,?,?)", CUSTOMERS)
        conn.executemany("INSERT INTO accounts VALUES (?,?,?,?,?)", ACCOUNTS)
        conn.executemany("INSERT INTO transactions VALUES (?,?,?,?,?,?,?)", TRANSACTIONS)
        conn.executemany("INSERT INTO loans VALUES (?,?,?,?,?,?)", LOANS)
    return path


if __name__ == "__main__":
    print("Created", seed())
```

```bash
cd fintech
python seed_db.py
# Created /.../fintech/fintech.db
```

`seed()` takes a path so the tests can build a fresh copy in a temporary folder (Step 4).

## Step 2: The server

Save as `fintech/db_server.py`:

```python
"""Read-only FinTech database MCP server with layered SQL safety checks."""
import logging
import os
import sqlite3
from pathlib import Path
from typing import Annotated, Any

import sqlglot
from pydantic import Field
from sqlglot import exp

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.types import ToolAnnotations

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")  # stderr
log = logging.getLogger("fintech-db")

DB_PATH = Path(os.getenv("FINTECH_DB", Path(__file__).parent / "fintech.db")).resolve()
ALLOWED_TABLES = {"customers", "accounts", "transactions", "loans"}
READ_ONLY = ToolAnnotations(read_only_hint=True, open_world_hint=False)

mcp = MCPServer(
    "fintech-db",
    instructions="Read-only banking data. Call list_tables and describe_table before writing SQL. Only SELECT is allowed.",
)


def connect() -> sqlite3.Connection:
    """Layer 1: the database itself is opened read-only."""
    conn = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)
    conn.execute("PRAGMA query_only = ON")
    conn.row_factory = sqlite3.Row
    return conn


def validate_select(sql: str) -> str:
    """Layer 2: parse the SQL and allow exactly one SELECT over approved tables."""
    try:
        statements = sqlglot.parse(sql, read="sqlite")
    except sqlglot.errors.ParseError as e:
        raise ToolError(f"Could not parse SQL: {e}") from e
    if len(statements) != 1 or statements[0] is None:
        raise ToolError("Send exactly one SQL statement.")
    tree = statements[0]
    if not isinstance(tree, exp.Select):
        raise ToolError("Only SELECT queries are allowed.")
    ctes = {cte.alias_or_name.lower() for cte in tree.find_all(exp.CTE)}
    tables = {t.name.lower() for t in tree.find_all(exp.Table)} - ctes
    blocked = tables - ALLOWED_TABLES
    if blocked:
        raise ToolError(f"Tables not allowed: {sorted(blocked)}. Allowed: {sorted(ALLOWED_TABLES)}")
    return tree.sql(dialect="sqlite")


@mcp.tool(annotations=READ_ONLY)
def list_tables() -> list[str]:
    """List the tables you are allowed to query."""
    return sorted(ALLOWED_TABLES)


@mcp.tool(annotations=READ_ONLY)
def describe_table(table: str) -> list[dict[str, Any]]:
    """Show column names and types for one table."""
    if table.lower() not in ALLOWED_TABLES:
        raise ToolError(f"Unknown table. Allowed: {sorted(ALLOWED_TABLES)}")
    with connect() as conn:
        rows = conn.execute(f"PRAGMA table_info({table.lower()})").fetchall()
    return [{"column": r["name"], "type": r["type"], "primary_key": bool(r["pk"])} for r in rows]


@mcp.tool(annotations=READ_ONLY)
def run_query(
    sql: Annotated[str, Field(description="A single SQLite SELECT statement")],
    limit: Annotated[int, Field(ge=1, le=100, description="Maximum rows to return")] = 20,
) -> dict[str, Any]:
    """Run a read-only SELECT and return up to `limit` rows."""
    safe_sql = validate_select(sql)
    wrapped = f"SELECT * FROM ({safe_sql}) LIMIT {limit}"  # Layer 3: always cap the result size
    log.info("run_query sql=%s", safe_sql)
    try:
        with connect() as conn:
            rows = [dict(r) for r in conn.execute(wrapped).fetchall()]
    except sqlite3.Error as e:
        raise ToolError(f"Database error: {e}") from e
    return {"row_count": len(rows), "rows": rows}


@mcp.resource("schema://fintech", mime_type="text/plain")
def schema_overview() -> str:
    """The full CREATE TABLE schema, for the model or the user to read."""
    with connect() as conn:
        rows = conn.execute("SELECT sql FROM sqlite_master WHERE type='table'").fetchall()
    return "\n\n".join(r[0] for r in rows)


if __name__ == "__main__":
    if not DB_PATH.exists():
        raise SystemExit(f"{DB_PATH} not found. Run: python seed_db.py")
    mcp.run()
```

### What each piece does

| Piece | Why it is there |
| --- | --- |
| `instructions=` | Sent to the client when it connects. It tells the model the workflow: discover first, then query. |
| `list_tables` / `describe_table` | The model **discovers** the schema instead of guessing column names. Fewer failed queries. |
| `schema://fintech` resource | The same schema as a document. A host app can attach it to the conversation up front (lesson 7). |
| `READ_ONLY` annotations | Tell hosts these tools are safe to auto-approve. A hint only, the real protection is layers 1–3. |
| `Annotated[int, Field(ge=1, le=100)]` | `limit` is validated **before** your function runs. `limit=500` never reaches the database. |
| `ToolError` | The message reaches the model with `is_error=True`, so it can fix its SQL and retry. |
| `log.info(...)` to stderr | An audit trail of every query, without breaking the stdio protocol (lesson 8). |
| `describe_table` uses an f-string | Safe here **only** because `table` was checked against `ALLOWED_TABLES` on the line before. |

:::caution
`sqlglot.parse` does not run anything. It turns SQL text into a tree, which you can inspect the same way a compiler would. That is far safer than string checks such as `sql.strip().upper().startswith("SELECT")`, which `SELECT 1; DROP TABLE loans` passes easily.
:::

## Step 3: Run it

A quick in-memory driver plays the agent and sends both good queries and attacks. Save as `fintech/try_db.py`:

```python
"""Poke the FinTech DB server in memory: good queries and attacks."""
import asyncio
import json

from mcp import Client

import db_server

QUERIES = [
    "SELECT c.full_name, SUM(a.balance) AS total FROM customers c JOIN accounts a USING (customer_id) GROUP BY c.full_name ORDER BY total DESC",
    "SELECT txn_id, merchant, amount FROM transactions WHERE status = 'Flagged'",
    "DELETE FROM customers",
    "SELECT 1; DROP TABLE loans",
    "SELECT * FROM sqlite_master",
]


async def main():
    async with Client(db_server.mcp) as client:
        for sql in QUERIES:
            result = await client.call_tool("run_query", {"sql": sql, "limit": 5})
            print("\nSQL:", sql)
            if result.is_error:
                print("  ERROR:", result.content[0].text)
            else:
                print("  ", json.dumps(result.structured_content))


asyncio.run(main())
```

```bash
python try_db.py
```

Output (log lines removed):

```text
SQL: SELECT c.full_name, SUM(a.balance) AS total FROM customers c JOIN accounts a USING (customer_id) GROUP BY c.full_name ORDER BY total DESC
   {"row_count": 4, "rows": [{"full_name": "Sneha Patel", "total": 410000.0}, {"full_name": "Rahul Sharma", "total": 325500.0}, {"full_name": "Priya Nair", "total": 132000.0}, {"full_name": "Amit Kumar", "total": 9800.0}]}

SQL: SELECT txn_id, merchant, amount FROM transactions WHERE status = 'Flagged'
   {"row_count": 2, "rows": [{"txn_id": "TXN0003", "merchant": "Electronics Hub", "amount": -65000.0}, {"txn_id": "TXN0004", "merchant": "Crypto Exchange", "amount": -9500.0}]}

SQL: DELETE FROM customers
  ERROR: Error executing tool run_query: Only SELECT queries are allowed.

SQL: SELECT 1; DROP TABLE loans
  ERROR: Error executing tool run_query: Send exactly one SQL statement.

SQL: SELECT * FROM sqlite_master
  ERROR: Error executing tool run_query: Tables not allowed: ['sqlite_master']. Allowed: ['accounts', 'customers', 'loans', 'transactions']
```

Joins and aggregates work. All three attacks are stopped at layer 2 with a message the model can understand.

### Plug it into the agent

The server is an ordinary MCP server, so the agent from lesson 11 can use it without any code changes. Only the target changes:

```python
adapter = MCPAdapter(Path("fintech/db_server.py"))
```

To use it from VS Code or Claude Desktop instead, register `python fintech/db_server.py` as a stdio server (lesson 13). Ask the agent *"Which high-risk customers have flagged transactions?"* and watch the trace. A good model calls `list_tables`, then `describe_table` on two or three tables, then a `run_query` with a join.

## Step 4: Test it like any other service

A database server that "seems to work" in a demo is not good enough for a bank. The tests below use the **real MCP client in memory**: no subprocess, no network, but the full protocol path, including argument validation and error conversion.

Save as `fintech/tests/conftest.py`:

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

The fixture sets `FINTECH_DB` **before** `db_server` is imported, so the server reads a throwaway copy, never your real file.

Save as `fintech/tests/test_db_server.py`:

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

Run from the `fintech/` folder:

```bash
python -m pytest -q tests
```

```text
...........                                                              [100%]
11 passed in 0.29s
```

`pytest.mark.anyio` uses the AnyIO pytest plugin, which is installed with the MCP SDK, so you do not need `pytest-asyncio`. Lesson 18 goes deeper into testing strategy.

:::tip
The last test is the one to show your security reviewer. It does not just check that an attack returns an error. It checks that **the data is still there afterwards**.
:::

## Narrow tools vs free-form SQL

`run_query` is powerful, and that is exactly its weakness. For many business use cases, a few **narrow tools** are the better design:

```python
@mcp.tool(annotations=READ_ONLY)
def flagged_transactions(since: str) -> list[dict]:
    """Transactions with status 'Flagged' on or after a date (YYYY-MM-DD)."""
    with connect() as conn:
        rows = conn.execute(
            "SELECT txn_id, account_id, txn_date, amount, merchant FROM transactions "
            "WHERE status = 'Flagged' AND txn_date >= ? ORDER BY txn_date",
            (since,),  # a parameter, never string formatting
        ).fetchall()
    return [dict(r) for r in rows]
```

| | Narrow tools (`flagged_transactions`, `overdue_loans`, ...) | Free-form `run_query` |
| --- | --- | --- |
| Questions it can answer | Only the ones you planned for | Almost anything in the allowed tables |
| Correctness | You wrote and tested the SQL once | The model writes new SQL each time, and can get joins wrong |
| Security surface | Parameters only, no SQL from the model | Depends on your validation layers |
| Row-level rules (e.g. "only my branch") | Easy, added in the `WHERE` clause | Hard. The model can simply leave the filter out |
| Token cost | Small, predictable results | Varies, schema discovery costs extra calls |
| Best for | Customer-facing agents, regulated workflows, high volume | Internal analysts, exploration, prototyping |

A pattern that works well in practice: **start with `run_query` for internal users, read the audit log, and turn the five most frequent questions into narrow tools.** Customer-facing agents should get narrow tools only.

:::danger
Never expose `run_query` on a database that holds data the **user** is not allowed to see. Validation stops writes, not reads. If an analyst may only see their own region, either use narrow tools with the filter in code, or give the server a database user that can only see that region (for example, PostgreSQL row-level security).
:::

## Moving to PostgreSQL

The same design works for a production database. Two things change.

**1. Layer 1 becomes a read-only database role.** Create the role once, as a DBA:

```sql
CREATE ROLE mcp_readonly LOGIN PASSWORD 'change-me';
GRANT CONNECT ON DATABASE fintech TO mcp_readonly;
GRANT USAGE ON SCHEMA public TO mcp_readonly;
GRANT SELECT ON customers, accounts, transactions, loans TO mcp_readonly;
ALTER ROLE mcp_readonly SET default_transaction_read_only = on;
ALTER ROLE mcp_readonly SET statement_timeout = '5s';
```

The role cannot write and cannot see tables you did not grant. `statement_timeout` stops a runaway query from loading the database.

**2. The connection and the dialect change.** Use a driver such as `psycopg`, read the connection string from an environment variable (never hard-code it), and validate with `sqlglot.parse(sql, read="postgres")`. The tools, annotations, limits and tests stay the same.

| Concern | SQLite demo | PostgreSQL production |
| --- | --- | --- |
| Read-only | `mode=ro` + `PRAGMA query_only` | Read-only role + `default_transaction_read_only` |
| Allowed tables | `ALLOWED_TABLES` in code | `GRANT SELECT` on those tables **and** `ALLOWED_TABLES` in code |
| Runaway queries | `LIMIT` wrapper | `LIMIT` wrapper + `statement_timeout` |
| Credentials | A file path | `DATABASE_URL` from the environment or a secret manager |
| Connections | One per call | A connection pool opened in the server lifespan (lesson 9) |

## What can go wrong

| Symptom | Cause | Fix |
| --- | --- | --- |
| `fintech.db not found. Run: python seed_db.py` | The server checks for the file on start | Run the seed script, or set `FINTECH_DB` |
| Model invents columns (`customer_name` instead of `full_name`) | It skipped discovery | Keep the `instructions`. Mention `describe_table` in the `run_query` docstring. |
| `Only SELECT queries are allowed` for a `UNION` | sqlglot parses `UNION` as `exp.Union`, not `exp.Select` | Allow `exp.Union` too, and check its tables the same way, if you need it |
| `Database error: no such column` | The model's SQL is wrong | Fine. The message goes back to the model, which usually corrects itself. |
| Answers are right, but slow and expensive | Many discovery calls per question | Attach the `schema://fintech` resource up front, or add narrow tools |
| Agent "summarises" 20 rows when there are 2,000 | `limit` capped the result | Return `row_count` and tell the model in the docstring that results are capped. Encourage `COUNT(*)` queries. |

## Check your understanding

1. The server opens SQLite with `mode=ro`. Why also validate the SQL with sqlglot?
2. Why does `"SELECT 1; DROP TABLE loans"` get past a `startswith("SELECT")` check but not past this server?
3. `describe_table` builds SQL with an f-string. Why is that acceptable here, and what would make it dangerous?
4. A customer-facing chatbot needs order and balance information for the logged-in customer only. Should it get `run_query`?
5. What is the purpose of `test_data_is_unchanged_after_attacks`, given that `test_unsafe_sql_is_rejected` already exists?

<details>
<summary>Show answers</summary>

1. Defence in depth, and better errors. The read-only connection guarantees no writes, even if validation has a bug. Validation also blocks reads of non-allowed tables, which `mode=ro` does not stop, and it gives the model a clear message (*"Only SELECT queries are allowed"*) instead of a raw database error.
2. The string check only looks at the first word. sqlglot parses the whole text into **two** statements, and the server requires exactly one.
3. `table` is checked against the fixed `ALLOWED_TABLES` set immediately before, so only four known strings can ever reach the f-string. Removing that check, or building SQL from any other model-supplied value, would be SQL injection. Use `?` parameters for values.
4. No. Give it narrow tools such as `get_my_balance()`, which take the customer ID from the authenticated session (lesson 17), not from the model. With `run_query` the model could query other customers' rows.
5. An error result proves the server *said* no. Counting the rows afterwards proves nothing was actually changed. That is the property you care about.

</details>

## Key takeaways

- Never rely on one check. Stack a **read-only connection**, **SQL parsing with an allowlist**, and a **forced LIMIT**.
- Parse SQL with a real parser (sqlglot). String checks are easy to bypass.
- Give the model **discovery tools** (`list_tables`, `describe_table`) and a schema **resource**, so it writes correct SQL the first time.
- Raise `ToolError` with an actionable message. The model reads it and corrects itself.
- Prefer **narrow, parameterised tools** for customer-facing and regulated workflows. Keep `run_query` for internal exploration.
- Test through the real MCP client and assert that data is **unchanged** after attacks.
- In production, enforce read-only in the database itself: a read-only role with `SELECT` grants and a statement timeout.

**Next:** [Use Case: Human-in-the-Loop Actions](../15-human-in-the-loop-actions/).

## Official documentation

- [MCP specification: tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)
- [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk)
- [sqlglot documentation](https://sqlglot.com/sqlglot.html)
- [SQLite URI filenames (`mode=ro`)](https://www.sqlite.org/uri.html)
- [PostgreSQL: GRANT](https://www.postgresql.org/docs/current/sql-grant.html)
