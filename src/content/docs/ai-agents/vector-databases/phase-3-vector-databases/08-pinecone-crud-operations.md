---
title: Pinecone CRUD Operations
description: Hands-on Pinecone with the Python SDK - connect to an index, upsert records with OpenAI embeddings in batches, inspect stats, fetch, query by vector and by ID, update vectors and metadata, delete records and namespaces, and design good record IDs.
---

This lesson covers every basic operation on a Pinecone index: **C**reate (upsert), **R**ead (fetch and query), **U**pdate and **D**elete. You will use the `rag-main-index` (1536 dimensions, cosine) from lesson 2, in a namespace called `hr`, so this lesson's data stays separate from the next lesson's.

## Connect to the index

Save as `pinecone_client.py`. Later scripts import from it:

```python
import os
from dotenv import load_dotenv
from openai import OpenAI
from pinecone import Pinecone

load_dotenv()

openai_client = OpenAI()
pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
index = pc.Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))

EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL_NAME", "text-embedding-3-small")


def embed(texts: list[str]) -> list[list[float]]:
    response = openai_client.embeddings.create(model=EMBEDDING_MODEL, input=texts)
    return [item.embedding for item in response.data]
```

`pc.Index(name)` looks up the index host the first time. In production you can pass `host=` directly (shown in the console) to skip that lookup.

## Create: upsert records

**Upsert** means *insert if the ID is new, overwrite if the ID already exists*. Pinecone has no separate "insert" and "update" calls for whole records. Save as `crud_upsert.py`:

```python
from pinecone_client import index, embed

policies = [
    {"id": "hr_policy#1", "text": "Staff are entitled to 18 days of annual vacation per year.",
     "dept": "hr", "year": 2026, "topic": "leave"},
    {"id": "hr_policy#2", "text": "Employees may take up to 8 days of paid sick leave per year.",
     "dept": "hr", "year": 2026, "topic": "leave"},
    {"id": "hr_policy#3", "text": "Maternity leave is 26 weeks of fully paid leave.",
     "dept": "hr", "year": 2025, "topic": "leave"},
    {"id": "hr_policy#4", "text": "Employees can work from home up to 2 days per week.",
     "dept": "hr", "year": 2026, "topic": "remote-work"},
    {"id": "hr_policy#5", "text": "Laptops are replaced every three years by the IT team.",
     "dept": "it", "year": 2024, "topic": "equipment"},
]

vectors = embed([p["text"] for p in policies])   # one API call for all texts

records = [
    {
        "id": p["id"],
        "values": v,
        "metadata": {k: p[k] for k in ("text", "dept", "year", "topic")},
    }
    for p, v in zip(policies, vectors)
]

response = index.upsert(vectors=records, namespace="hr")
print(response)   # {'upserted_count': 5}
```

Three things to note:

1. **Store the original text in metadata** under the key `text`. A vector alone cannot be turned back into text. LangChain also looks for the `text` key by default, so data written this way works with LangChain later.
2. **Metadata values** can be strings, numbers, booleans or lists of strings. Keep it under about 40 KB per record.
3. **Writes are eventually consistent.** A freshly upserted record usually becomes searchable within a few seconds. If a query right after an upsert returns nothing, wait a moment and try again.

### Upsert in batches

For many records, embed and upsert in batches. Pinecone recommends up to about 1,000 records or 2 MB per request, and 100–200 is a comfortable default for 1536-dimension vectors:

```python
from pinecone_client import index, embed


def upsert_in_batches(items, namespace, batch_size=100):
    """items: list of dicts with 'id', 'text' and optional extra metadata."""
    for start in range(0, len(items), batch_size):
        batch = items[start:start + batch_size]
        vectors = embed([item["text"] for item in batch])
        records = [
            {"id": item["id"], "values": vec, "metadata": {k: v for k, v in item.items() if k != "id"}}
            for item, vec in zip(batch, vectors)
        ]
        index.upsert(vectors=records, namespace=namespace)
        print(f"Upserted {start + len(batch)}/{len(items)}")
```

## Read: inspect the index

```python
from pinecone_client import index

stats = index.describe_index_stats()
print("Dimension    :", stats.dimension)
print("Total vectors:", stats.total_vector_count)
for name, ns in stats.namespaces.items():
    print(f"Namespace '{name or '(default)'}': {ns.vector_count} vectors")
```

```text
Dimension    : 1536
Total vectors: 5
Namespace 'hr': 5 vectors
```

## Read: fetch records by ID

`fetch` returns exact records by ID, with no similarity involved. Use it to inspect or debug data:

```python
from pinecone_client import index

result = index.fetch(ids=["hr_policy#1", "hr_policy#999"], namespace="hr")

for record_id, record in result.vectors.items():
    print(record_id, record.metadata)
    print("first values:", record.values[:3])
# Missing IDs (hr_policy#999) are simply absent from the result.
```

To list the IDs in a namespace (serverless indexes), use `list`. It yields IDs page by page:

```python
for id_batch in index.list(prefix="hr_policy#", namespace="hr"):
    print(id_batch)   # ['hr_policy#1', 'hr_policy#2', ...]
```

## Read: query by meaning

This is the operation everything else is built on. Embed the question and ask for the `top_k` most similar records:

```python
from pinecone_client import index, embed

question = "How many days of leave do I get?"
query_vector = embed([question])[0]

results = index.query(
    vector=query_vector,
    top_k=3,
    namespace="hr",
    include_metadata=True,    # return the stored metadata (including text)
    include_values=False,     # the raw 1536 numbers are rarely needed
)

for match in results.matches:
    print(f"{match.score:.3f}  {match.id:12}  {match.metadata['text']}")
```

```text
0.6xx  hr_policy#1   Staff are entitled to 18 days of annual vacation per year.
0.5xx  hr_policy#2   Employees may take up to 8 days of paid sick leave per year.
0.5xx  hr_policy#3   Maternity leave is 26 weeks of fully paid leave.
```

You can also **query by ID**, to find records similar to one you already stored. This is the basis of "more like this" and recommendations (lesson 14):

```python
similar = index.query(id="hr_policy#1", top_k=3, namespace="hr", include_metadata=True)
```

## Update

**Replace the whole record:** upsert again with the same ID. The vector and **all** metadata are replaced, so include every field you want to keep:

```python
from pinecone_client import index, embed

new_text = "Staff are entitled to 20 days of annual vacation per year."
index.upsert(
    vectors=[{
        "id": "hr_policy#1",
        "values": embed([new_text])[0],     # the text changed, so re-embed it
        "metadata": {"text": new_text, "dept": "hr", "year": 2027, "topic": "leave"},
    }],
    namespace="hr",
)
```

**Change only some metadata fields**, without re-embedding. `set_metadata` merges the given keys into the existing metadata:

```python
index.update(id="hr_policy#4", set_metadata={"status": "reviewed"}, namespace="hr")

print(index.fetch(ids=["hr_policy#4"], namespace="hr").vectors["hr_policy#4"].metadata)
# {'dept': 'hr', 'status': 'reviewed', 'text': '...', 'topic': 'remote-work', 'year': 2026.0}
```

:::note
Pinecone stores all numbers as floating point, so `2026` comes back as `2026.0`. Convert back with `int()` if you need to.
:::

:::caution
If the **text** changes, you must also update the **vector**. Changing only the metadata `text` leaves the old vector in place, and the record will be found by its **old** meaning.
:::

## Delete

```python
from pinecone_client import index

# Delete specific records
index.delete(ids=["hr_policy#5"], namespace="hr")

# Delete every record whose ID starts with a prefix (e.g. all chunks of one document)
for id_batch in index.list(prefix="hr_policy#", namespace="hr"):
    index.delete(ids=id_batch, namespace="hr")

# Delete everything in a namespace (cannot be undone)
index.delete(delete_all=True, namespace="hr")
```

You can also delete by metadata filter, for example `index.delete(filter={"dept": {"$eq": "it"}}, namespace="hr")`. Check the Pinecone docs for current support and limits on your index type. Deleting by **ID prefix** works everywhere and is the most predictable method.

## Designing good record IDs

IDs are how you find, update and delete records later. Make them **stable and meaningful**:

| Pattern | Example | Why |
| --- | --- | --- |
| `<document>#<chunk>` | `hr_policy.pdf#12` | Delete or re-index one document by its prefix |
| `<source>:<primary key>` | `product:SKU-1042` | Re-running ingestion overwrites instead of duplicating |
| Hash of the content | `sha256(text)[:16]` | Identical text is never stored twice |

Avoid random UUIDs for content that you might re-ingest. Each run would create **duplicates**, because nothing tells Pinecone the old records are the same content.

## Exercises

**Exercise 1.** Upsert the five HR policies, then print the vector count per namespace. Run the upsert script a **second** time. Does the count change? Why?

<details>
<summary>Show solution</summary>

```python
from pinecone_client import index
import time

time.sleep(5)   # writes are eventually consistent
print(index.describe_index_stats().namespaces)
# {'hr': {'vector_count': 5}}
```

The count stays at **5** after the second run. Upsert with the same IDs **overwrites** the records instead of adding new ones. This is why stable IDs make ingestion safe to re-run.

</details>

**Exercise 2.** Write a function `find(question, namespace="hr", top_k=3, min_score=0.3)` that returns a list of `(score, text)` tuples and drops results below `min_score`. Test it with *"Can I work remotely?"* and *"What is the parking policy?"*.

<details>
<summary>Show solution</summary>

```python
from pinecone_client import index, embed


def find(question, namespace="hr", top_k=3, min_score=0.3):
    results = index.query(
        vector=embed([question])[0],
        top_k=top_k,
        namespace=namespace,
        include_metadata=True,
    )
    return [(round(m.score, 3), m.metadata["text"]) for m in results.matches if m.score >= min_score]


print(find("Can I work remotely?"))         # the work-from-home policy
print(find("What is the parking policy?"))  # probably [] - nothing relevant is stored
```

</details>

**Exercise 3.** Add a field `"tags": ["benefits", "time-off"]` to `hr_policy#2` **without** re-embedding, then fetch the record to check it.

<details>
<summary>Show solution</summary>

```python
index.update(id="hr_policy#2", set_metadata={"tags": ["benefits", "time-off"]}, namespace="hr")
print(index.fetch(ids=["hr_policy#2"], namespace="hr").vectors["hr_policy#2"].metadata["tags"])
# ['benefits', 'time-off']
```

</details>

**Exercise 4.** Write `sync_document(doc_id, chunks)` that replaces **all** chunks of one document. It must work when the new version has **fewer** chunks than the old one (no leftover chunks).

<details>
<summary>Show solution</summary>

```python
from pinecone_client import index, embed


def sync_document(doc_id: str, chunks: list[str], namespace="hr"):
    # 1. Remove every old chunk of this document
    for id_batch in index.list(prefix=f"{doc_id}#", namespace=namespace):
        index.delete(ids=id_batch, namespace=namespace)

    # 2. Insert the new chunks with stable IDs
    vectors = embed(chunks)
    index.upsert(
        vectors=[
            {"id": f"{doc_id}#{i}", "values": v, "metadata": {"text": c, "source": doc_id}}
            for i, (c, v) in enumerate(zip(chunks, vectors))
        ],
        namespace=namespace,
    )


sync_document("leave_policy", ["Annual leave is 20 days.", "Sick leave is 8 days."])
```

Upserting alone would leave old chunks behind (for example `#2`, `#3`) when the new version is shorter. Deleting by prefix first prevents that.

</details>

## Key takeaways

- `upsert` creates or overwrites whole records. Always store the original `text` in metadata.
- `fetch` reads by ID, `query` searches by meaning (by vector or by a stored ID), and `describe_index_stats` shows counts.
- `update(set_metadata=...)` changes metadata without re-embedding. If the text changes, re-embed it.
- Use stable IDs such as `doc#chunk`, so re-ingestion overwrites instead of duplicating, and prefix deletes are easy.

**Next:** [Semantic Search and Metadata Filters](../09-semantic-search-and-metadata-filters/).

## Official documentation

- [Pinecone: upsert data](https://docs.pinecone.io/guides/index-data/upsert-data)
- [Pinecone: fetch records](https://docs.pinecone.io/guides/manage-data/fetch-data)
- [Pinecone: update records](https://docs.pinecone.io/guides/manage-data/update-data)
- [Pinecone: delete records](https://docs.pinecone.io/guides/manage-data/delete-data)
- [Pinecone: list record IDs](https://docs.pinecone.io/guides/manage-data/list-record-ids)
