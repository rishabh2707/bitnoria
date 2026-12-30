---
title: Full-Text, Hybrid Search and Reranking
description: Learn when semantic search fails and keyword search wins, run BM25 full-text search in Pinecone, combine keyword and vector results with reciprocal rank fusion (hybrid search), and improve precision with a reranker model.
---

Semantic search is great at **meaning**, but sometimes users search for **exact tokens**: product codes, error numbers, names, legal terms. In this lesson you will add keyword (BM25) search, combine it with vector search (**hybrid search**), and then use a **reranker** to put the best result first.

![Hybrid search: BM25 and dense results fused with RRF, then reranked](../images/vdb-hybrid-rerank.svg)

## When semantic search is not enough

| Query | Dense (embeddings) | Keyword (BM25) |
| --- | --- | --- |
| *"Can I send back a broken TV?"* | ✅ matches "return damaged electronics" | ❌ shares almost no words |
| *"RMA number"* | ⚠️ "RMA" is a rare token, so the embedding is vague | ✅ exact term match |
| *"gift card GC-500"* | ⚠️ codes have little "meaning" | ✅ exact match |
| *"how long until I get my money back"* | ✅ matches "refund processing" | ⚠️ depends on wording |

**BM25** is the classic keyword relevance algorithm, used by Elasticsearch, Lucene and Pinecone full-text search. It scores a document higher when:

- it contains the query terms, more often;
- those terms are **rare** in the whole collection (rare words such as "RMA" matter more than "the" or "return");
- the document is not excessively long.

**Hybrid search** runs both kinds of search and merges the results, so you get the strengths of both.

## Setup: a separate environment

Full-text search uses Pinecone's newer **documents API**, which needs `pinecone>=11`. `langchain-pinecone`, used in earlier lessons, currently requires `pinecone<9`, so create a **separate virtual environment** for this lesson:

```bash
python -m venv .venv-fts
source .venv-fts/bin/activate          # Windows: .venv-fts\Scripts\activate
pip install -U "pinecone>=11" openai python-dotenv
```

The same `.env` file works. The new SDK still supports `pc.Index(...)` and `index.query(...)` from earlier lessons, so you can also query `rag-main-index` from this environment.

:::note
The documents API is newer than the classic vector API, and its options are still growing. If a call behaves differently in your SDK version, check the [full-text search guide](https://docs.pinecone.io/guides/search/full-text-search).
:::

## Step 1: Create a full-text + vector index

This index has a **schema**:

- `title` and `body` are declared as BM25-searchable text fields.
- `embedding` is a dense vector field for semantic search.
- Fields not declared in the schema (`category`, `days`) are stored as **metadata**, and you can filter on them.

Save as `fts_setup.py`:

```python
import os
import time
from dotenv import load_dotenv
from openai import OpenAI
from pinecone import Pinecone, SchemaBuilder

load_dotenv()
pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
client = OpenAI()

INDEX_NAME = "refund-policy-search"
NAMESPACE = "refund-policies"

schema = (
    SchemaBuilder()
    .add_string_field(name="title", full_text_search={"language": "en"})
    .add_string_field(name="body", full_text_search={"language": "en"})
    .add_dense_vector_field(name="embedding", dimension=1536, metric="cosine")
    .build()
)

existing = [item.name for item in pc.indexes.list()]
if INDEX_NAME not in existing:
    pc.indexes.create(name=INDEX_NAME, schema=schema)
    deadline = time.time() + 180
    while not pc.indexes.describe(name=INDEX_NAME).status.ready:
        if time.time() > deadline:
            raise TimeoutError("Index readiness timed out")
        time.sleep(2)
    print(f"Created index {INDEX_NAME}")
else:
    print(f"Index {INDEX_NAME} already exists; reusing it.")

documents = [
    {"_id": "policy1", "title": "Electronics Return Policy", "category": "electronics", "days": 14,
     "body": "Electronics can be returned within 14 days if damaged or defective. "
             "Customers must provide the order number and photos of damage."},
    {"_id": "policy2", "title": "Clothing Return Policy", "category": "clothing", "days": 30,
     "body": "Clothing items can be returned within 30 days if unused and with original tags attached."},
    {"_id": "policy3", "title": "Furniture Return Policy", "category": "furniture", "days": 7,
     "body": "Furniture returns are accepted within 7 days for manufacturing defects. "
             "Assembly damage must be reported promptly."},
    {"_id": "policy4", "title": "Final Sale Products", "category": "general", "days": 0,
     "body": "Final sale and clearance items cannot be returned unless they arrive defective or damaged."},
    {"_id": "policy5", "title": "Refund Processing", "category": "general", "days": 10,
     "body": "Approved refunds are processed to the original payment method within 5 to 10 business days."},
    {"_id": "policy6", "title": "Return Shipping Labels", "category": "general", "days": 0,
     "body": "Request an RMA number from support before shipping. The RMA must be written on the parcel."},
    {"_id": "policy7", "title": "Gift Cards", "category": "general", "days": 0,
     "body": "Gift cards such as GC-500 and GC-1000 are non-refundable and cannot be exchanged for cash."},
]

# Embed "title + body" for the dense field
texts = [f"{d['title']}: {d['body']}" for d in documents]
vectors = client.embeddings.create(model="text-embedding-3-small", input=texts).data
for doc, item in zip(documents, vectors):
    doc["embedding"] = item.embedding

index = pc.index(INDEX_NAME)
index.documents.upsert(namespace=NAMESPACE, documents=documents)
print(f"Upserted {len(documents)} documents")
```

```bash
python fts_setup.py
```

## Step 2: Keyword (BM25) search

Save as `fts_search.py`. You will extend it in the next steps:

```python
import os
from dotenv import load_dotenv
from openai import OpenAI
from pinecone import Pinecone, TextQuery, DenseVectorQuery, RrfFusion

load_dotenv()
pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
client = OpenAI()
index = pc.index("refund-policy-search")
NAMESPACE = "refund-policies"


def embed(text: str) -> list[float]:
    return client.embeddings.create(model="text-embedding-3-small", input=text).data[0].embedding


def show(title, response):
    print(f"\n{title}")
    for doc in response.matches:
        print(f"  {doc.score:8.4f}  {doc.id:8} {getattr(doc, 'title', '')}")


def keyword_search(query, top_k=3, filter=None):
    return index.documents.search(
        namespace=NAMESPACE,
        top_k=top_k,
        score_by=[TextQuery(query=query, fields=["title", "body"])],
        include_fields=["title", "body", "category"],
        filter=filter,
    )


if __name__ == "__main__":
    show("BM25: 'RMA number'", keyword_search("RMA number"))
    show("BM25: 'damaged electronic product return'", keyword_search("damaged electronic product return"))
    show("BM25: 'send back a broken TV'", keyword_search("send back a broken TV"))
    show("BM25 + filter category=general: 'returned'",
         keyword_search("returned", filter={"category": {"$eq": "general"}}))
```

What to notice:

- **"RMA number"** finds `policy6` immediately, because the rare term gets a high BM25 weight.
- **"send back a broken TV"** returns little or nothing useful. None of the important words appear in the policies. This is exactly where dense search helps.
- BM25 scores are **not** between 0 and 1. They are only useful for ranking within one query.

## Step 3: Dense search in the same index

Add this to `fts_search.py`:

```python
def semantic_search(query, top_k=3, filter=None):
    return index.documents.search(
        namespace=NAMESPACE,
        top_k=top_k,
        score_by=[DenseVectorQuery(values=embed(query), field="embedding")],
        include_fields=["title", "body", "category"],
        filter=filter,
    )
```

Running `semantic_search("send back a broken TV")` returns the **Electronics Return Policy** at the top, even though no words overlap.

## Step 4: Hybrid search with reciprocal rank fusion (RRF)

BM25 scores and cosine scores are on **different scales**, so you cannot simply add them. **Reciprocal rank fusion** ignores the raw scores and combines **ranks** instead:

```text
RRF_score(doc) = Σ over result lists   1 / (k + rank_in_that_list)        (k = 60 by default)
```

A document that ranks well in *both* lists wins. A document found by only one list still gets credit.

Pinecone can do the fusion on the server. Add this to `fts_search.py`:

```python
def hybrid_search(query, top_k=3, filter=None):
    return index.documents.search(
        namespace=NAMESPACE,
        top_k=top_k,
        score_by=[
            TextQuery(query=query, fields=["title", "body"]),
            DenseVectorQuery(values=embed(query), field="embedding"),
        ],
        fusion=RrfFusion(),
        include_fields=["title", "body", "category"],
        filter=filter,
    )


if __name__ == "__main__":
    for q in ["RMA number", "send back a broken TV", "gift card GC-500 refund"]:
        show(f"KEYWORD  '{q}'", keyword_search(q))
        show(f"SEMANTIC '{q}'", semantic_search(q))
        show(f"HYBRID   '{q}'", hybrid_search(q))
```

Hybrid search gets **both** the exact-term queries and the paraphrased queries right.

### Client-side RRF (works with any two result lists)

RRF is so simple that you can implement it yourself. That is useful when keyword and vector search live in **different systems**, for example Elasticsearch plus Pinecone, or `rag-main-index` plus this BM25 index:

```python
def rrf(result_lists: list[list[str]], k: int = 60, top_n: int = 5) -> list[tuple[str, float]]:
    """Each result list is a list of IDs, best first. Returns (id, fused_score) best first."""
    scores: dict[str, float] = {}
    for results in result_lists:
        for rank, doc_id in enumerate(results, start=1):
            scores[doc_id] = scores.get(doc_id, 0.0) + 1.0 / (k + rank)
    return sorted(scores.items(), key=lambda x: x[1], reverse=True)[:top_n]


keyword_ids = ["policy6", "policy1", "policy4"]       # e.g. from BM25
dense_ids = ["policy1", "policy4", "policy5"]         # e.g. from Pinecone vector query
print(rrf([keyword_ids, dense_ids]))
# [('policy1', 0.0325...), ('policy4', 0.0320...), ('policy6', 0.0164...), ('policy5', 0.0158...)]
```

`policy1` appears high in **both** lists, so it wins.

## Step 5: Reranking

Vector and keyword search are **fast but approximate**. Each compares a query vector or term list with documents that were indexed **independently** of the query. A **reranker** (a cross-encoder) reads the query **and** each candidate document **together**, and scores how well they really match. It is much more accurate, but too slow to run over millions of documents.

So the standard pattern is a two-stage retrieval:

1. **Retrieve** about 20–50 candidates fast (dense, BM25 or hybrid).
2. **Rerank** those candidates and keep the top 3–5 for the LLM.

Pinecone hosts reranking models (`bge-reranker-v2-m3`, `cohere-rerank-3.5`, `pinecone-rerank-v0`). Add this to `fts_search.py`:

```python
def rerank(query, response, top_n=3):
    docs = [{"id": d.id, "text": f"{getattr(d, 'title', '')}: {getattr(d, 'body', '')}"} for d in response.matches]
    if not docs:
        return []
    result = pc.inference.rerank(
        model="bge-reranker-v2-m3",
        query=query,
        documents=docs,
        rank_fields=["text"],
        top_n=top_n,
        return_documents=True,
    )
    return [(row.score, row.document["id"], row.document["text"]) for row in result.data]


if __name__ == "__main__":
    q = "my new sofa leg snapped when I assembled it, can I return it?"
    candidates = hybrid_search(q, top_k=7)
    for score, doc_id, text in rerank(q, candidates):
        print(f"{score:.3f}  {doc_id}  {text[:80]}")
```

The reranker scores (0–1) are much more **comparable across queries** than cosine or BM25 scores. That makes them a good basis for an *"I don't know"* threshold in RAG.

## Which search should I use?

| Situation | Use |
| --- | --- |
| Natural-language questions, paraphrases, multilingual | Dense (semantic) |
| Codes, IDs, names, error messages, legal or medical terms | Keyword (BM25) |
| General-purpose search box, RAG over business documents | **Hybrid** |
| Answer quality matters most and you can afford ~100 ms more | Hybrid **+ rerank** |

## Exercises

**Exercise 1.** Run all three methods (keyword, semantic, hybrid) over these questions from the Day 3 lab. Print a table of the top-1 ID per method. Where do the methods disagree?

```text
Can I return a damaged electronic item?
What is the return period for electronics?
How do I get a refund for a defective product?
Can I return clothing without original tags?
What is the refund processing time?
Are clearance products eligible for refunds?
What products can be returned within 14 days?
What is the return policy for furniture?
```

<details>
<summary>Show solution</summary>

```python
from fts_search import keyword_search, semantic_search, hybrid_search

QUESTIONS = [
    "Can I return a damaged electronic item?",
    "What is the return period for electronics?",
    "How do I get a refund for a defective product?",
    "Can I return clothing without original tags?",
    "What is the refund processing time?",
    "Are clearance products eligible for refunds?",
    "What products can be returned within 14 days?",
    "What is the return policy for furniture?",
]


def top1(response):
    return response.matches[0].id if response.matches else "-"


print(f"{'question':50} {'keyword':9} {'semantic':9} {'hybrid':9}")
for q in QUESTIONS:
    row = [top1(f(q, top_k=3)) for f in (keyword_search, semantic_search, hybrid_search)]
    flag = "  <-- disagree" if len(set(row)) > 1 else ""
    print(f"{q[:50]:50} {row[0]:9} {row[1]:9} {row[2]:9}{flag}")
```

Expect disagreements on questions whose words appear in several policies (for example *"defective"*, *"damaged"* and *"refund"* appear in policies 1, 3, 4 and 5). BM25 rewards whichever policy repeats the words, while dense search rewards the closest overall meaning. Hybrid usually picks the policy that both agree on.

</details>

**Exercise 2.** Make keyword matches count **twice** as much as semantic matches in the fusion. *Hint:* give every clause an `alias` and use `FusionClause(weight=...)`.

<details>
<summary>Show solution</summary>

```python
from pinecone import FusionClause, RrfFusion, TextQuery, DenseVectorQuery
from fts_search import index, NAMESPACE, embed, show

q = "RMA for a damaged laptop"
response = index.documents.search(
    namespace=NAMESPACE,
    top_k=3,
    score_by=[
        TextQuery(query=q, fields=["title", "body"], alias="lexical"),
        DenseVectorQuery(values=embed(q), field="embedding", alias="semantic"),
    ],
    fusion=RrfFusion(clauses={"lexical": FusionClause(weight=2), "semantic": FusionClause(weight=1)}),
    include_fields=["title", "body"],
)
show("Weighted hybrid", response)
```

Use a higher lexical weight for catalogues with many codes and SKUs, and a higher semantic weight for FAQs and support questions.

</details>

**Exercise 3.** Add reranking to the RAG pipeline from lesson 11. Retrieve the top 10 chunks from `rag-main-index`, rerank them, and pass only the top 3 to the LLM. Drop chunks with a rerank score below 0.1.

<details>
<summary>Show solution</summary>

```python
import os
from dotenv import load_dotenv
from openai import OpenAI
from pinecone import Pinecone

load_dotenv()
client = OpenAI()
pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
index = pc.Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))   # classic vector index


def retrieve_and_rerank(question, fetch_k=10, top_n=3, min_score=0.1):
    q_vec = client.embeddings.create(model="text-embedding-3-small", input=question).data[0].embedding
    res = index.query(vector=q_vec, top_k=fetch_k, include_metadata=True)
    docs = [{"id": m.id, "text": m.metadata.get("text", "")} for m in res.matches]
    if not docs:
        return []
    ranked = pc.inference.rerank(model="bge-reranker-v2-m3", query=question, documents=docs,
                                 rank_fields=["text"], top_n=top_n, return_documents=True)
    return [r.document for r in ranked.data if r.score >= min_score]


def answer(question):
    chunks = retrieve_and_rerank(question)
    if not chunks:
        return "I don't know based on the available documents."
    context = "\n\n".join(f"[{c['id']}] {c['text']}" for c in chunks)
    resp = client.chat.completions.create(
        model=os.getenv("MODEL_NAME", "gpt-4o-mini"),
        messages=[
            {"role": "system", "content": "Answer only from the context. Cite sources like [id]."},
            {"role": "user", "content": f"Context:\n{context}\n\nQuestion: {question}"},
        ],
    )
    return resp.choices[0].message.content


print(answer("Can I return a Samsung TV after 40 days?"))
```

</details>

**Exercise 4.** Clean up: delete the lab index when you are finished.

<details>
<summary>Show solution</summary>

```python
import os
from dotenv import load_dotenv
from pinecone import Pinecone

load_dotenv()
pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
pc.indexes.delete(name="refund-policy-search")
print([i.name for i in pc.indexes.list()])
```

</details>

## Key takeaways

- Dense search understands **meaning**. BM25 nails **exact terms** such as codes, names and rare words. Each fails where the other shines.
- **Hybrid search** runs both and merges ranks with **RRF**: `1 / (60 + rank)` summed across lists.
- A **reranker** rescores a small candidate set with a much more accurate model: *retrieve 20–50, rerank, keep 3–5*.
- Pinecone's full-text documents API needs `pinecone>=11`. Keep it in a separate environment until `langchain-pinecone` supports it.

**Next:** [Production Best Practices](../17-production-best-practices/)

## Official documentation

- [Pinecone: full-text search](https://docs.pinecone.io/guides/search/full-text-search)
- [Pinecone: hybrid search](https://docs.pinecone.io/guides/search/hybrid-search)
- [Pinecone: rerank results](https://docs.pinecone.io/guides/search/rerank-results)
- [Reciprocal Rank Fusion paper (Cormack et al., 2009)](https://plg.uwaterloo.ca/~gvcormac/cormacksigir09-rrf.pdf)
