---
title: Why Vector Databases?
description: Why brute-force search stops scaling, what a vector database adds, exact vs approximate nearest neighbour search (HNSW and IVF), vector databases vs SQL, the main products, Pinecone's core concepts, and a local FAISS vector store with LangChain.
---

**Phase 3 – Vector Databases.** In this phase you move from NumPy arrays to a real vector database. You will learn how vector search stays fast at scale, use Pinecone for create/read/update/delete, build semantic search with metadata filters, and ingest PDFs and Markdown with chunking.

## Why NumPy stops being enough

In lesson 6, search was one line: `scores = M @ q`. This is **brute-force** (exact) search: the query is compared with **every** stored vector. The work grows linearly with the data, so it is O(N).

| Vectors | Memory (1536 dims, float32) | Brute-force work per query |
| --- | --- | --- |
| 10,000 | 60 MB | Trivial |
| 1,000,000 | 6 GB | Every query reads 6 GB of numbers |
| 10,000,000 | 60 GB | Does not fit in a normal server's RAM |

Speed is not the only problem. A real application also needs:

- **Persistence.** The data must survive restarts and deploys.
- **Updates and deletes.** Documents change every day.
- **Metadata filtering.** For example *only HR documents from 2025*.
- **Concurrency.** Many users, and several app servers, share the same data.
- **Scaling, backups and security.**

A **vector database** is built for exactly this job.

## What a vector database is

A vector database stores **records**. Each record has:

- an **ID**, used to update or delete the record,
- the **vector values**, used to search, and
- **metadata**, used to filter results and to display them (often including the original text).

It builds an **ANN index** (Approximate Nearest Neighbour) so it can find the closest vectors without scanning everything.

```json
{
  "id": "hr_policy#12",
  "values": [0.021, -0.043, 0.007, "... 1536 floats ..."],
  "metadata": {
    "text": "Staff are entitled to 18 days of annual vacation per year.",
    "source": "hr_policy.pdf",
    "page": 4,
    "dept": "hr",
    "year": 2026
  }
}
```

## Exact vs approximate search

| | Exact (k-NN, brute force) | Approximate (ANN) |
| --- | --- | --- |
| How | Compare with every vector | Skip most vectors using an index |
| Accuracy | 100% | Usually 95–99% recall |
| Speed at scale | Slow | Milliseconds |
| Use when | Up to tens of thousands of vectors | Large datasets in production |

The two most common ANN index families:

![ANN indexes: HNSW is a layered graph that starts with long jumps on a sparse top layer and zooms in on denser lower layers; IVF groups vectors into clusters and only searches the clusters nearest to the query](../images/vdb-ann-indexes.svg)

- **HNSW (Hierarchical Navigable Small World)** is a layered graph. The search starts on a sparse top layer with long jumps, then moves down to denser layers and zooms in, *like finding a country, then a city, then a street*.
- **IVF (Inverted File index)** groups vectors into clusters. The search only looks inside the few clusters nearest to the query, *like walking only to the Fiction section of a library instead of checking every shelf*.

**With Pinecone you do not choose or tune any of this.** The serverless index manages the indexing for you. You only pick the dimension and the metric.

## Vector database vs relational database

| | Relational (SQL) | Vector database |
| --- | --- | --- |
| Question type | *WHERE city = 'Pune' AND price < 8000* | *"places like a quiet hill town"* |
| Matching | Exact values | Closest meaning |
| Strengths | Joins, transactions, aggregations | Similarity search on unstructured data |
| Source of truth? | Usually yes | Usually an **index** built from the truth |

**Use both.** A hotel booking app keeps rooms, prices and availability in SQL, and review vectors in Pinecone. The query *"romantic quiet stay near the lake under Rs 8000"* uses Pinecone to find *"peaceful lakeside cottage"* reviews, a metadata filter (`price <= 8000`) for the budget, and SQL to confirm live availability.

## The vector database landscape

| Product | Type | Good for |
| --- | --- | --- |
| **Pinecone** | Fully managed, serverless | No operations, fast start, scales automatically (**used in this course**) |
| Weaviate, Qdrant, Milvus | Open source or managed | Self-hosting, more control |
| pgvector | PostgreSQL extension | Teams that already run Postgres |
| Elasticsearch / OpenSearch | Search engine with vectors | Combining classic search with vectors |
| Chroma | Lightweight, embedded | Local prototypes |
| **FAISS** | A library, not a database | Fast in-memory search in one process (**used below**) |

The concepts in this course (records, metadata, top-K, filters, namespaces, chunking) carry over to all of them.

## Pinecone core concepts

![Pinecone structure: a project holds indexes; an index has a fixed dimension and metric and is split into namespaces; each namespace holds records made of an ID, vector values and metadata](../images/vdb-pinecone-structure.svg)

| Concept | What it is | Example |
| --- | --- | --- |
| **Project** | Container for indexes and API keys | `vector-db-course` |
| **Index** | The database. Fixed **dimension** and **metric** | `rag-main-index` (1536, cosine) |
| **Namespace** | An isolated partition inside an index. Queries only see one namespace | `hr`, `it`, or one per customer |
| **Record** | ID + values + metadata | `hr_policy#12` |
| **Metadata** | Key–value pairs stored with a vector, used for filtering | `{"dept": "hr", "year": 2026}` |
| **Serverless** | No servers to size. You pay for storage and usage | AWS `us-east-1` |

**Namespaces are a practical tool.** Use them to separate departments (`hr`, `it`), environments (`dev`, `prod`) or customers in a multi-tenant SaaS app (`tenant-42`). A query sent to `hr` never sees IT data, and you can delete one tenant's data with a single call.

## The write path and the read path

![Write path and read path: documents are chunked, embedded and upserted into the vector database once; each user question is embedded and used to query the index for the top-K closest chunks](../images/vdb-write-read-path.svg)

- **Write path (ingestion):** load documents, clean them, chunk them, embed the chunks and **upsert** them into the index. This runs in batches, once and then whenever documents change.
- **Read path (query):** embed the question, **query** the index, get the top-K matches with scores and metadata. This runs for every user request and must take milliseconds.

Both paths **must use the same embedding model**.

## Hands-on: a local vector store with FAISS

Before using the cloud, build a vector store in memory with FAISS and LangChain, and use it as a tool for an AI agent. Save as `faiss_agent.py`:

```python
import os
from dotenv import load_dotenv
from langchain.agents import create_agent
from langchain_community.vectorstores import FAISS
from langchain_core.tools import tool
from langchain_openai import OpenAIEmbeddings

load_dotenv()
embeddings = OpenAIEmbeddings(model=os.getenv("EMBEDDING_MODEL_NAME", "text-embedding-3-small"))

docs = [
    "Wangudu Solutions is a software development company headquartered in Hyderabad, India.",
    "They offer web development, mobile app development and digital marketing, "
    "and have 20 years of service.",
    "Their team of experienced professionals delivers high-quality products for each client.",
]

# Embeds all texts and builds an in-memory FAISS index
vector_store = FAISS.from_texts(texts=docs, embedding=embeddings)


@tool
def retrieve_info(query: str) -> str:
    """Retrieve information about Wangudu Solutions from the knowledge base."""
    results = vector_store.similarity_search(query, k=2)
    return "\n".join(doc.page_content for doc in results)


agent = create_agent(
    model=os.getenv("MODEL_NAME", "gpt-4o-mini"),
    tools=[retrieve_info],
    system_prompt="Answer using the retrieve_info tool. If the answer is not there, say you don't know.",
)

for question in ["Where is Wangudu Solutions located?",
                 "In which year did Wangudu Solutions start operating?"]:
    result = agent.invoke({"messages": [{"role": "user", "content": question}]})
    print(f"Q: {question}\nA: {result['messages'][-1].content}\n")
```

Notice the second question. The text says *"20 years of service"*, not a start year. A good agent either works it out with a clear statement of its assumption, or says it cannot be sure. **Retrieval only finds text. It does not create facts.**

FAISS lives inside your Python process. It is great for prototypes, tests and small apps, but it has no server, no sharing between processes and no built-in metadata filtering at scale. That is where Pinecone comes in, in the next lesson.

:::note
`langchain_community` may print a deprecation warning when you import it. LangChain is gradually moving integrations into separate packages, and the code still works. The warning is harmless for this course.
:::

:::tip
You can save a FAISS index to disk with `vector_store.save_local("faiss_index")` and load it with `FAISS.load_local("faiss_index", embeddings, allow_dangerous_deserialization=True)`. Only load index files that you created yourself.
:::

## Exercises

**Exercise 1 (no API cost).** Benchmark exact vs approximate search with **random** vectors. Create 100,000 random unit vectors of dimension 1536 and compare the time for 100 queries with NumPy brute force and with a FAISS HNSW index. Measure **recall@10**: how many of the true top 10 the HNSW index also finds.

<details>
<summary>Show solution</summary>

```python
import time
import numpy as np
import faiss

n, d, n_queries = 100_000, 1536, 100
rng = np.random.default_rng(0)

M = rng.standard_normal((n, d), dtype=np.float32)
M /= np.linalg.norm(M, axis=1, keepdims=True)
Q = M[:n_queries] + 0.05 * rng.standard_normal((n_queries, d), dtype=np.float32)
Q /= np.linalg.norm(Q, axis=1, keepdims=True)

# Exact search
t = time.perf_counter()
exact = np.argsort(-(Q @ M.T), axis=1)[:, :10]
print(f"Brute force: {(time.perf_counter() - t) * 1000:.0f} ms for {n_queries} queries")

# Approximate search with HNSW
index = faiss.IndexHNSWFlat(d, 32, faiss.METRIC_INNER_PRODUCT)
t = time.perf_counter()
index.add(M)
print(f"HNSW build : {time.perf_counter() - t:.1f} s (one-off cost)")

t = time.perf_counter()
_, approx = index.search(Q, 10)
print(f"HNSW search: {(time.perf_counter() - t) * 1000:.0f} ms for {n_queries} queries")

recall = np.mean([len(set(a) & set(e)) / 10 for a, e in zip(approx, exact)])
print(f"Recall@10  : {recall:.1%}")
```

You will see that HNSW answers queries many times faster with a recall close to 100%. The price is a one-off build time and extra memory for the graph. That is the ANN trade-off. Managed databases such as Pinecone handle it for you.

</details>

**Exercise 2.** Add metadata to the FAISS example. Use `FAISS.from_texts(texts, embeddings, metadatas=[...])` with a `topic` field (`location`, `services`, `team`) and print the metadata of each search result.

<details>
<summary>Show solution</summary>

```python
metadatas = [{"topic": "location"}, {"topic": "services"}, {"topic": "team"}]
vector_store = FAISS.from_texts(texts=docs, embedding=embeddings, metadatas=metadatas)

for doc, score in vector_store.similarity_search_with_score("What do they do?", k=2):
    print(round(float(score), 3), doc.metadata, doc.page_content[:60])
```

FAISS in LangChain returns a **distance** by default (lower is better), not a cosine similarity. Pinecone returns a similarity (higher is better). Always check which one a library returns.

</details>

**Exercise 3.** For each scenario, choose a SQL database, a vector database or both, and explain why:
(a) *show order #4512*, (b) *find support articles that answer "my money has not come back"*, (c) *monthly revenue by region*, (d) *"cosy cafés like this one, open now, under ₹500"*.

<details>
<summary>Show solution</summary>

- (a) **SQL.** An exact lookup by ID.
- (b) **Vector database.** Search by meaning: it should find "Refund processing times" with no shared keywords.
- (c) **SQL.** An aggregation over structured data.
- (d) **Both.** A vector search for "cosy cafés like this one", metadata filters for price, and SQL (or a live service) for opening hours and availability.

</details>

## Key takeaways

- Brute-force search is O(N). At millions of vectors, memory and latency become problems.
- A vector database stores ID + vector + metadata and uses ANN indexes (such as HNSW or IVF) for millisecond search at about 95–99% recall.
- Pinecone organises data as **project → index → namespace → record**. The dimension and the metric are fixed per index.
- FAISS is a fast in-process library for prototypes. Pinecone is a managed, shared, persistent database.

**Next:** [Pinecone CRUD Operations](../08-pinecone-crud-operations/).

## Official documentation

- [Pinecone: database architecture](https://docs.pinecone.io/guides/get-started/database-architecture)
- [Pinecone: namespaces](https://docs.pinecone.io/guides/index-data/indexing-overview#namespaces)
- [Pinecone Learn: HNSW](https://www.pinecone.io/learn/series/faiss/hnsw/)
- [LangChain FAISS integration](https://docs.langchain.com/oss/python/integrations/vectorstores/faiss)
