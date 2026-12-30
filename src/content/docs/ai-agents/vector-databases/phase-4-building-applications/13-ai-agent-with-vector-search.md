---
title: AI Agent with Vector Search
description: Give an AI agent a knowledge base - expose Pinecone search as a LangChain tool, let the agent decide when to search, combine several tools (policy search, handbook search, date maths), inspect tool calls, and add conversation memory.
---

In a RAG chain, retrieval **always** happens, exactly once, before the answer. An **agent** is different. The LLM **decides** whether to call a tool, which tool, with what input and how many times. Vector search becomes one of its tools.

| | RAG chain (lessons 11–12) | Agent (this lesson) |
| --- | --- | --- |
| Retrieval | Always, once | Only when the model decides, possibly several times |
| Tools | Only the retriever | Search, calculators, APIs, databases... |
| Good for | Q&A over documents | Multi-step tasks: *"Can I still return the TV I bought on 2 March?"* |
| Predictability | High | Lower. Needs good tool descriptions and guardrails |

## Step 1: A knowledge-base agent

This is a cleaned-up version of a classic pattern: one Pinecone search tool and a grounded system prompt. Save as `kb_agent.py`:

```python
import os
from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain_core.tools import tool
from langchain_openai import ChatOpenAI, OpenAIEmbeddings
from langchain_pinecone import PineconeVectorStore
from pinecone import Pinecone

load_dotenv()

pc = Pinecone(api_key=os.environ["PINECONE_API_KEY"])
index = pc.Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))
vector_store = PineconeVectorStore(index=index, embedding=OpenAIEmbeddings(model="text-embedding-3-small"))
retriever = vector_store.as_retriever(search_kwargs={"k": 3})


@tool
def search_knowledge_base(question: str) -> str:
    """Search the company knowledge base for store return/refund policies and the employee handbook.
    Use this for ANY question about policies, refunds, returns, leave, expenses or IT rules."""
    docs = retriever.invoke(question)
    if not docs:
        return "No relevant information was found."
    return "\n\n".join(
        f"Document {i + 1} (source: {d.metadata.get('title') or d.metadata.get('source')}):\n{d.page_content}"
        for i, d in enumerate(docs)
    )


agent = create_agent(
    model=ChatOpenAI(model=os.getenv("MODEL_NAME", "gpt-4o-mini"), temperature=0),
    tools=[search_knowledge_base],
    system_prompt=(
        "You are a helpful knowledge-base assistant. Use the search_knowledge_base tool to answer "
        "questions about company policies. Ground your answer in retrieved content. If the retrieved "
        "information does not contain the answer, say you do not know. Do not invent policy details."
    ),
)


def main():
    print("Knowledge Agent (type 'exit' to quit)")
    while True:
        question = input("\nYou: ").strip()
        if question.lower() in {"exit", "quit"}:
            break
        result = agent.invoke({"messages": [{"role": "user", "content": question}]})
        print("\nAgent:", result["messages"][-1].content)


if __name__ == "__main__":
    main()
```

```bash
python kb_agent.py
```

Try:

- *What is the refund window?*
- *How long do refunds take?*
- *What should I do if my item arrived damaged?*
- *Hi, who are you?* The agent answers directly, **without** searching.

### Why the tool docstring matters

The model only sees the tool's **name**, **docstring** and **argument names**. It uses them to decide when to call the tool. A vague docstring such as *"search stuff"* leads to tools being skipped or misused. Describe **what data** the tool covers and **when** to use it.

## Step 2: See what the agent did

`result["messages"]` contains the whole run: the user message, the model's tool calls, the tool results and the final answer. Print it to understand and debug the agent:

```python
result = agent.invoke({"messages": [{"role": "user", "content": "How long do refunds take?"}]})

for msg in result["messages"]:
    if msg.type == "ai" and msg.tool_calls:
        for call in msg.tool_calls:
            print(f"🔧 TOOL CALL  {call['name']}({call['args']})")
    elif msg.type == "tool":
        print(f"📄 TOOL RESULT {msg.content[:100]}...")
    elif msg.type == "ai":
        print(f"🤖 ANSWER     {msg.content}")
```

```text
🔧 TOOL CALL  search_knowledge_base({'question': 'refund processing time'})
📄 TOOL RESULT Document 1 (source: Refund Processing):
Approved refunds are processed to the original payment method within 5 to 10...
🤖 ANSWER     Approved refunds are processed within 5 to 10 business days to your original payment method.
```

Notice that the agent **rewrote the query** (*"refund processing time"*) before searching. Agents often write better search queries than users do.

## Step 3: Several tools: search plus date maths

Agents become useful when they combine tools. Embeddings cannot do arithmetic, and LLMs are unreliable at date maths, so give the agent a precise tool for it. Save as `multi_tool_agent.py`:

```python
import os
from datetime import date
from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain_core.tools import tool
from langchain_openai import ChatOpenAI, OpenAIEmbeddings
from langchain_pinecone import PineconeVectorStore
from pinecone import Pinecone

load_dotenv()
pc = Pinecone(api_key=os.environ["PINECONE_API_KEY"])
index = pc.Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))
store = PineconeVectorStore(index=index, embedding=OpenAIEmbeddings(model="text-embedding-3-small"))


def _format(docs):
    return "\n\n".join(f"[{d.metadata.get('title') or d.metadata.get('source')}] {d.page_content}"
                       for d in docs) or "Nothing found."


@tool
def search_store_policies(question: str, category: str = "") -> str:
    """Search the online store's return, refund, exchange and warranty policies.
    Optional category: electronics, clothing, furniture, grocery or general."""
    flt = {"category": {"$eq": category.lower()}} if category else None
    return _format(store.similarity_search(question, k=3, filter=flt))


@tool
def search_employee_handbook(question: str) -> str:
    """Search the NovaTech employee handbook: leave, remote work, expenses, IT equipment,
    security and onboarding rules for employees."""
    return _format(store.similarity_search(question, k=3, filter={"source": "employee_handbook.md"}))


@tool
def days_since(purchase_date: str) -> str:
    """Return how many days have passed since a date given as YYYY-MM-DD."""
    days = (date.today() - date.fromisoformat(purchase_date)).days
    return f"{days} days have passed since {purchase_date} (today is {date.today().isoformat()})."


agent = create_agent(
    model=ChatOpenAI(model=os.getenv("MODEL_NAME", "gpt-4o-mini"), temperature=0),
    tools=[search_store_policies, search_employee_handbook, days_since],
    system_prompt=(
        "You help customers and employees. Always use the search tools for policy facts and the "
        "days_since tool for any date calculation. Never guess policy details. "
        "Explain your reasoning briefly and mention which policy you used."
    ),
)

question = "I bought a laptop on 2026-11-20 and it stopped working. Can I still return it?"
result = agent.invoke({"messages": [{"role": "user", "content": question}]})
print(result["messages"][-1].content)
```

For this question, a well-behaved agent:

1. calls `days_since("2026-11-20")`,
2. calls `search_store_policies("laptop return defective", category="electronics")`,
3. compares the number of days with the 14-day window, and
4. answers either *"Yes, you are within 14 days"* or *"The return window has passed, but the 1-year warranty covers the defect"*.

That is multi-step reasoning that a fixed RAG chain cannot do.

## Step 4: Give the agent memory

Each `agent.invoke` call above is independent. To let the agent remember earlier turns, add a **checkpointer** and a `thread_id`:

```python
from langgraph.checkpoint.memory import InMemorySaver

agent = create_agent(
    model=ChatOpenAI(model="gpt-4o-mini", temperature=0),
    tools=[search_store_policies, search_employee_handbook, days_since],
    system_prompt="You help customers and employees. Use the tools for facts.",
    checkpointer=InMemorySaver(),
)

config = {"configurable": {"thread_id": "customer-42"}}   # one thread per conversation

agent.invoke({"messages": [{"role": "user", "content": "What's the return window for clothing?"}]}, config)
reply = agent.invoke({"messages": [{"role": "user", "content": "And can I swap for a bigger size?"}]}, config)
print(reply["messages"][-1].content)   # understands "swap" refers to clothing
```

`InMemorySaver` keeps the memory in RAM, which is fine for development. In production, use a persistent checkpointer (for example one backed by Postgres) so conversations survive restarts.

## Agent guardrails

| Risk | Guardrail |
| --- | --- |
| The agent answers from its own knowledge | System prompt: *"always use the search tools for policy facts"* |
| Wrong tool chosen | Clear, specific docstrings with examples of what each tool covers |
| Endless tool loops | LangChain stops after a recursion limit. Keep tools fast and their results short |
| Data leaks between users | Apply access-control **filters inside the tool**, based on the logged-in user, never on the model's input |
| Cost | Use a small model, a low `k` and short tool outputs |

## Exercises

**Exercise 1.** Run the multi-tool agent with three questions and print the tool calls for each (reuse the loop from Step 2). Does the agent pick the right tool every time?
*"How many sick days do I get?"*, *"Is the gift card refundable?"*, *"I ordered flowers on 2026-12-28 and they were wilted, what now?"*

<details>
<summary>Show solution</summary>

```python
def run(question):
    result = agent.invoke({"messages": [{"role": "user", "content": question}]})
    print(f"\n=== {question}")
    for msg in result["messages"]:
        if msg.type == "ai" and msg.tool_calls:
            for call in msg.tool_calls:
                print(f"  🔧 {call['name']}({call['args']})")
    print("  🤖", result["messages"][-1].content)


for q in ["How many sick days do I get?",
          "Is the gift card refundable?",
          "I ordered flowers on 2026-12-28 and they were wilted, what now?"]:
    run(q)
```

Expected: `search_employee_handbook` for sick days, `search_store_policies` for gift cards, and `days_since` **plus** `search_store_policies` (category `grocery` or `general`) for the flowers.

</details>

**Exercise 2.** Add a tool `list_policy_titles()` that returns all policy titles (no vector search needed, use `index.fetch` or the `POLICIES` list from lesson 9), so the agent can answer *"What kinds of policies do you have?"*.

<details>
<summary>Show solution</summary>

```python
from policies_data import POLICIES


@tool
def list_policy_titles() -> str:
    """List the titles of all store policies. Use when the user asks what policies exist."""
    return "\n".join(f"- {p['title']} ({p['category']})" for p in POLICIES)


agent = create_agent(
    model=ChatOpenAI(model="gpt-4o-mini", temperature=0),
    tools=[search_store_policies, search_employee_handbook, days_since, list_policy_titles],
    system_prompt="...same as before...",
)
```

Not every tool has to be a vector search. Exact, structured data is often better served directly.

</details>

**Exercise 3.** Make the handbook tool **access-controlled**. Only users with `role == "employee"` may search it. Build the tools inside a function `build_agent(user_role)`.

<details>
<summary>Show solution</summary>

```python
def build_agent(user_role: str):
    tools = [search_store_policies, days_since]

    if user_role == "employee":
        tools.append(search_employee_handbook)

    return create_agent(
        model=ChatOpenAI(model="gpt-4o-mini", temperature=0),
        tools=tools,
        system_prompt="Use the tools for facts. If you have no tool for a topic, say you cannot help with it.",
    )


customer_agent = build_agent("customer")
print(customer_agent.invoke(
    {"messages": [{"role": "user", "content": "What is the meal allowance?"}]}
)["messages"][-1].content)   # cannot help: it has no handbook tool
```

The customer agent does not even **have** the handbook tool, so no prompt trick can make it leak handbook data. Enforce access in code, not in the prompt.

</details>

## Key takeaways

- An agent **decides** when and how to search. Vector search becomes one tool among many.
- The tool **docstring** is the model's only guide. Describe the data and when to use the tool.
- Combine search with precise tools (dates, calculators, APIs) for multi-step questions.
- Inspect `result["messages"]` to see every tool call. Add a checkpointer and `thread_id` for memory.
- Enforce access control in code (which tools exist, which filters apply), never only in the prompt.

**Next:** [Building a Recommendation Engine](../14-recommendation-engine/).

## Official documentation

- [LangChain: agents](https://docs.langchain.com/oss/python/langchain/agents)
- [LangChain: tools](https://docs.langchain.com/oss/python/langchain/tools)
- [LangChain: short-term memory](https://docs.langchain.com/oss/python/langchain/short-term-memory)
