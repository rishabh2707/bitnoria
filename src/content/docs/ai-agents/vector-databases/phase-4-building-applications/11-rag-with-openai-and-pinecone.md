---
title: RAG with OpenAI and Pinecone
description: Build Retrieval-Augmented Generation step by step - a framework-free RAG function with the OpenAI SDK and Pinecone, grounding prompts that say "I don't know", source citations, the same pipeline with LangChain retrieval chains, and a Flask REST API.
---

**Phase 4 – Building Applications.** In this phase you will turn vector search into real applications: a RAG API, a chatbot with memory, an AI agent with a search tool and a recommendation engine. They all use the data you ingested into `rag-main-index` in lessons 9 and 10.

## What is RAG?

A chat model such as `gpt-4o-mini` knows a lot about the world, but it has three problems for business use:

1. **It does not know your private data**: your policies, manuals and tickets.
2. **Its knowledge stops at a training cut-off**, so it misses recent changes.
3. **It can hallucinate**: it may produce a confident, fluent and wrong answer.

**Retrieval-Augmented Generation (RAG)** fixes all three. Before the model answers, you **retrieve** the most relevant chunks from your vector database and put them in the prompt. The model then **generates** an answer from that context.

![RAG flow: the user's question is embedded, Pinecone returns the top-K chunks, the chunks and the question are combined into a grounded prompt, and the chat model writes an answer with sources](../images/vdb-rag-flow.svg)

```text
question ──► embed ──► Pinecone top-K ──► prompt = rules + context + question ──► chat model ──► answer
```

RAG is the most common reason teams adopt a vector database.

## Version 1: RAG in plain Python

Build it without a framework first, so every step is visible. Save as `rag_basic.py`:

```python
import os
from dotenv import load_dotenv
from openai import OpenAI
from pinecone import Pinecone

load_dotenv()
client = OpenAI()
pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
index = pc.Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))

EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL_NAME", "text-embedding-3-small")
CHAT_MODEL = os.getenv("MODEL_NAME", "gpt-4o-mini")

SYSTEM_PROMPT = """You are a helpful customer-support assistant.
Answer ONLY from the context below.
If the answer is not in the context, say "I don't know based on the available documents."
Keep answers short and cite the sources you used in square brackets, e.g. [policy-electronics]."""


def retrieve(question: str, top_k: int = 4, min_score: float = 0.25):
    vector = client.embeddings.create(model=EMBEDDING_MODEL, input=question).data[0].embedding
    results = index.query(vector=vector, top_k=top_k, include_metadata=True)
    return [m for m in results.matches if m.score >= min_score]


def answer(question: str) -> dict:
    matches = retrieve(question)
    if not matches:
        return {"answer": "I don't know based on the available documents.", "sources": []}

    context = "\n\n".join(f"[{m.id}]\n{m.metadata['text']}" for m in matches)

    response = client.chat.completions.create(
        model=CHAT_MODEL,
        temperature=0,   # stick to the facts
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"Context:\n{context}\n\nQuestion: {question}"},
        ],
    )
    return {
        "answer": response.choices[0].message.content,
        "sources": [{"id": m.id, "score": round(m.score, 3)} for m in matches],
    }


if __name__ == "__main__":
    for q in [
        "Can I return Samsung TV after 40 days?",
        "How many days of annual leave do I get, and can I carry them over?",
        "What is the CEO's salary?",
    ]:
        result = answer(q)
        print(f"Q: {q}\nA: {result['answer']}\nSources: {result['sources']}\n")
```

```bash
python rag_basic.py
```

Example output:

```text
Q: Can I return Samsung TV after 40 days?
A: No. Electronics can only be returned within 14 days of delivery. However, all electronics
   have a 1-year manufacturer warranty, so a defect can still be repaired or replaced
   [policy-electronics] [policy-electronics-warranty].

Q: How many days of annual leave do I get, and can I carry them over?
A: You get 18 days of paid annual vacation per year. Up to 5 unused days can be carried over;
   the rest expire on 31 March [employee_handbook.md#0].

Q: What is the CEO's salary?
A: I don't know based on the available documents.
```

Compare this with the search engine in lesson 9. That one returned **policies**. This one returns an **answer** that combines two policies, applies them to the question (*40 days > 14 days*) and cites its sources.

:::note
Some newer reasoning models only accept the default `temperature`. If you set `MODEL_NAME` to such a model and get an *"Unsupported value: 'temperature'"* error, remove the `temperature` argument.
:::

### Why the prompt matters

The **system prompt** is your main defence against hallucination:

| Instruction | Purpose |
| --- | --- |
| *"Answer ONLY from the context"* | Stops the model from using outside knowledge |
| *"If the answer is not in the context, say I don't know"* | An honest fallback instead of a guess |
| *"Cite the sources"* | Users can verify the answer, and you can debug it |
| `temperature=0` | More deterministic, factual output |

There is also a **retrieval-side** guard: if no chunk passes `min_score`, the code does not call the LLM at all. That saves money and avoids answers built on irrelevant context.

## Version 2: the same pipeline with LangChain

LangChain gives you ready-made building blocks for the same flow: a **retriever**, a **prompt template** and **chains**. Save as `rag_langchain.py`:

```python
import os
from dotenv import load_dotenv
from langchain_classic.chains import create_retrieval_chain
from langchain_classic.chains.combine_documents import create_stuff_documents_chain
from langchain_core.prompts import ChatPromptTemplate
from langchain_openai import ChatOpenAI, OpenAIEmbeddings
from langchain_pinecone import PineconeVectorStore
from pinecone import Pinecone

load_dotenv()

pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
index = pc.Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))

vector_store = PineconeVectorStore(
    index=index,
    embedding=OpenAIEmbeddings(model=os.getenv("EMBEDDING_MODEL_NAME", "text-embedding-3-small")),
)
retriever = vector_store.as_retriever(search_kwargs={"k": 3})

llm = ChatOpenAI(model=os.getenv("MODEL_NAME", "gpt-4o-mini"), temperature=0)

prompt = ChatPromptTemplate.from_template("""
You are a helpful assistant.
Answer ONLY from the provided context.
If the answer is not present, say "I don't know".

Context:
{context}

Question:
{input}

Answer:
""")

combine_chain = create_stuff_documents_chain(llm, prompt)    # "stuffs" the docs into {context}
rag_chain = create_retrieval_chain(retriever, combine_chain)  # retriever -> combine_chain

response = rag_chain.invoke({"input": "Can I return Samsung TV after 40 days?"})
print(response["answer"])
for doc in response["context"]:                                # the retrieved documents
    print(" -", doc.metadata.get("title") or doc.metadata.get("source"))
```

What each piece does:

| Piece | Role |
| --- | --- |
| `vector_store.as_retriever(search_kwargs={"k": 3})` | Turns a question into the 3 closest `Document`s |
| `create_stuff_documents_chain(llm, prompt)` | Puts the documents into `{context}` and calls the LLM |
| `create_retrieval_chain(retriever, combine_chain)` | Runs retrieval, then the combine chain. Returns `input`, `context` and `answer` |

The `input` key is the user's question. `context` is filled automatically with the retrieved text.

:::tip[Plain Python or LangChain?]
Both are fine. Plain Python is easier to debug and has fewer dependencies. LangChain saves code once you add chat history (next lesson), agents and many integrations. Many teams prototype with LangChain and keep whichever version is simpler to maintain.
:::

## Version 3: a RAG REST API with Flask

Wrap the chain in an HTTP API so a website, mobile app or other service can use it. Save as `rag_api.py`:

```python
from flask import Flask, jsonify, request

from rag_basic import answer   # reuse the plain-Python RAG function from version 1

app = Flask(__name__)


@app.get("/")
def health():
    return jsonify({"status": "OpenAI + Pinecone RAG running"})


@app.post("/query")
def query():
    body = request.get_json(silent=True) or {}
    question = (body.get("question") or "").strip()
    if not question:
        return jsonify({"error": "Missing 'question'"}), 400

    try:
        result = answer(question)
        return jsonify({"question": question, **result})
    except Exception as exc:          # log this properly in production
        return jsonify({"error": str(exc)}), 500


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8000, debug=True)
```

Run it, then call it from a second terminal:

```bash
python rag_api.py
```

```bash
curl -s -X POST http://127.0.0.1:8000/query \
  -H "Content-Type: application/json" \
  -d '{"question": "How long do refunds take?"}'
```

```json
{
  "question": "How long do refunds take?",
  "answer": "Approved refunds are processed to the original payment method within 5 to 10 business days [policy-refund-time].",
  "sources": [{"id": "policy-refund-time", "score": 0.6}, {"id": "policy-damaged", "score": 0.4}]
}
```

:::note[Why port 8000?]
On macOS, port 5000 is used by the AirPlay Receiver, and browsers block port 6000. Port 8000 avoids both.
:::

## RAG failure modes and fixes

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| *"I don't know"* although the answer exists | Retrieval missed the chunk | Check the top-K results first. Tune chunking, raise `k`, try hybrid search (lesson 16) |
| The answer mixes up two policies | Too many loosely related chunks | Lower `k`, add metadata filters, add a reranker |
| The answer contains facts not in the documents | The prompt is too loose | Stricter system prompt, `temperature=0`, require citations |
| Answers are slow | Too much context, or a large model | Smaller chunks, lower `k`, a smaller or faster model |
| Answers are outdated | Stale index | Re-run ingestion on changes (lesson 10) |

**Always debug retrieval first.** Print the retrieved chunks. If the right chunk is not there, no prompt can fix the answer.

## Exercises

**Exercise 1.** Add an optional `category` field to the API request body. When it is present, only retrieve chunks from that category.

<details>
<summary>Show solution</summary>

In `rag_basic.py`, pass a filter through:

```python
def retrieve(question, top_k=4, min_score=0.25, category=None):
    vector = client.embeddings.create(model=EMBEDDING_MODEL, input=question).data[0].embedding
    flt = {"category": {"$eq": category}} if category else None
    results = index.query(vector=vector, top_k=top_k, include_metadata=True, filter=flt)
    return [m for m in results.matches if m.score >= min_score]


def answer(question, category=None):
    matches = retrieve(question, category=category)
    ...  # unchanged
```

In `rag_api.py`:

```python
result = answer(question, category=body.get("category"))
```

```bash
curl -s -X POST http://127.0.0.1:8000/query -H "Content-Type: application/json" \
  -d '{"question": "Can I send it back?", "category": "furniture"}'
```

</details>

**Exercise 2.** Stream the answer token by token in the terminal with `stream=True`, so users see text appear immediately.

<details>
<summary>Show solution</summary>

```python
def answer_stream(question: str):
    matches = retrieve(question)
    if not matches:
        print("I don't know based on the available documents.")
        return
    context = "\n\n".join(f"[{m.id}]\n{m.metadata['text']}" for m in matches)

    stream = client.chat.completions.create(
        model=CHAT_MODEL,
        temperature=0,
        stream=True,
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": f"Context:\n{context}\n\nQuestion: {question}"},
        ],
    )
    for chunk in stream:
        if chunk.choices and chunk.choices[0].delta.content:
            print(chunk.choices[0].delta.content, end="", flush=True)
    print()


answer_stream("What happens if my parcel arrives damaged?")
```

</details>

**Exercise 3.** Show *why* RAG matters. Ask the chat model *"What is NovaTech's daily meal allowance?"* **without** context, then with `answer()`. Compare the two answers.

<details>
<summary>Show solution</summary>

```python
question = "What is NovaTech's daily meal allowance?"

no_rag = client.chat.completions.create(
    model=CHAT_MODEL,
    messages=[{"role": "user", "content": question}],
).choices[0].message.content

print("Without RAG:", no_rag)                 # generic, or says it does not know this company
print("With RAG   :", answer(question)["answer"])   # "50 USD per day" with a citation
```

Without retrieval, the model can only guess or decline. It has never seen NovaTech's handbook. With RAG it answers from your document and cites the source.

</details>

**Exercise 4.** Add the retrieved chunk texts to the LangChain response so the client can display citations. Return a list of `{"source": ..., "snippet": first 150 characters}`.

<details>
<summary>Show solution</summary>

```python
response = rag_chain.invoke({"input": question})

citations = [
    {
        "source": doc.metadata.get("title") or f"{doc.metadata.get('source')}#{doc.metadata.get('chunk')}",
        "snippet": doc.page_content[:150],
    }
    for doc in response["context"]
]
print({"answer": response["answer"], "citations": citations})
```

</details>

## Key takeaways

- RAG = **retrieve** relevant chunks + **generate** an answer grounded in them. It handles private data, fresh data and hallucination.
- A strict system prompt (*answer only from context, say I don't know, cite sources*) and `temperature=0` keep answers grounded.
- Skip the LLM call when nothing relevant is retrieved.
- LangChain's `create_retrieval_chain` + `create_stuff_documents_chain` is the same pipeline in a few lines.
- When answers are wrong, inspect retrieval first.

**Next:** [Conversational RAG Chatbot](../12-conversational-rag-chatbot/).

## Official documentation

- [OpenAI: chat completions](https://platform.openai.com/docs/api-reference/chat)
- [LangChain: retrieval](https://docs.langchain.com/oss/python/langchain/retrieval)
- [Pinecone Learn: retrieval augmented generation](https://www.pinecone.io/learn/retrieval-augmented-generation/)
- [Flask quickstart](https://flask.palletsprojects.com/en/stable/quickstart/)
