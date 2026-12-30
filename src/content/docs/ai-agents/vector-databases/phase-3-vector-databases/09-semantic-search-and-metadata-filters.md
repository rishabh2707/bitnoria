---
title: Semantic Search and Metadata Filters
description: Build a refund-policy semantic search engine on Pinecone - ingest policy documents with metadata, answer real customer questions, combine meaning with metadata filters ($eq, $in, $gte, $and, $or), use score thresholds, and do the same with LangChain's PineconeVectorStore.
---

You will build a complete **semantic search engine** for an online store's return and refund policies. Customers will ask questions in their own words, such as *"Can I return a Samsung TV after 40 days?"*, and get the right policy back. The data goes into the **default namespace** of `rag-main-index`, which the RAG lessons in Phase 4 also use.

## Step 1: The knowledge base

Save as `policies_data.py`:

```python
POLICIES = [
    {"id": "policy-electronics", "title": "Electronics Return Policy", "category": "electronics", "days": 14,
     "text": "Electronics such as TVs, laptops and phones can be returned within 14 days of delivery "
             "if damaged or defective. Customers must provide the order number and photos of the damage."},
    {"id": "policy-electronics-warranty", "title": "Electronics Warranty", "category": "electronics", "days": 365,
     "text": "All electronics include a 1-year manufacturer warranty. After the 14-day return window, "
             "defects are repaired or replaced through the manufacturer's service centre."},
    {"id": "policy-clothing", "title": "Clothing Return Policy", "category": "clothing", "days": 30,
     "text": "Clothing items can be returned within 30 days if unused and with original tags attached."},
    {"id": "policy-clothing-exchange", "title": "Size Exchange", "category": "clothing", "days": 30,
     "text": "Clothing and shoes can be exchanged for a different size free of charge within 30 days."},
    {"id": "policy-furniture", "title": "Furniture Return Policy", "category": "furniture", "days": 7,
     "text": "Furniture returns are accepted within 7 days for manufacturing defects. "
             "Assembly damage must be reported promptly."},
    {"id": "policy-final-sale", "title": "Final Sale Products", "category": "general", "days": 0,
     "text": "Final sale and clearance items cannot be returned unless they arrive defective or damaged."},
    {"id": "policy-refund-time", "title": "Refund Processing", "category": "general", "days": 10,
     "text": "Approved refunds are processed to the original payment method within 5 to 10 business days."},
    {"id": "policy-damaged", "title": "Damaged on Arrival", "category": "general", "days": 2,
     "text": "If an item arrives damaged, report it within 48 hours with photos. "
             "We send a free replacement or issue a full refund."},
    {"id": "policy-gift-cards", "title": "Gift Cards", "category": "general", "days": 0,
     "text": "Gift cards are non-refundable and cannot be exchanged for cash."},
    {"id": "policy-shipping-cost", "title": "Return Shipping Costs", "category": "general", "days": 0,
     "text": "Return shipping is free for defective items. For change-of-mind returns, "
             "a return shipping fee of $5.99 is deducted from the refund."},
    {"id": "policy-international", "title": "International Returns", "category": "general", "days": 30,
     "text": "International orders can be returned within 30 days. Customs duties are not refundable."},
    {"id": "policy-grocery", "title": "Grocery and Perishables", "category": "grocery", "days": 0,
     "text": "Perishable goods such as fresh food and flowers cannot be returned. "
             "Contact support within 24 hours if they arrive spoiled."},
]
```

Each policy has **text** to embed plus **metadata** (`title`, `category`, `days`) to filter on and display.

## Step 2: Ingest into Pinecone

Save as `ingest_policies.py`:

```python
import os
from dotenv import load_dotenv
from openai import OpenAI
from pinecone import Pinecone
from policies_data import POLICIES

load_dotenv()
client = OpenAI()
pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
index = pc.Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))

texts = [f"{p['title']}: {p['text']}" for p in POLICIES]   # the title adds useful context
response = client.embeddings.create(model="text-embedding-3-small", input=texts)

records = [
    {
        "id": p["id"],
        "values": item.embedding,
        "metadata": {"text": p["text"], "title": p["title"], "category": p["category"], "days": p["days"]},
    }
    for p, item in zip(POLICIES, response.data)
]

index.upsert(vectors=records)   # no namespace = the default namespace
print(f"Upserted {len(records)} policies")
```

```bash
python ingest_policies.py
```

:::tip
Embedding `title + text` instead of the text alone often improves results. The title adds context that a short passage may lack.
:::

## Step 3: Search by meaning

Save as `search_policies.py`:

```python
import os
import sys
from dotenv import load_dotenv
from openai import OpenAI
from pinecone import Pinecone

load_dotenv()
client = OpenAI()
pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
index = pc.Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))


def search(query: str, top_k: int = 3, filter: dict | None = None, min_score: float = 0.25):
    vector = client.embeddings.create(model="text-embedding-3-small", input=query).data[0].embedding
    results = index.query(vector=vector, top_k=top_k, include_metadata=True, filter=filter)
    return [m for m in results.matches if m.score >= min_score]


if __name__ == "__main__":
    query = " ".join(sys.argv[1:]) or "Can I return Samsung TV after 40 days?"
    print(f"Query: {query}\n")
    for m in search(query):
        print(f"{m.score:.3f}  [{m.metadata['category']}] {m.metadata['title']}")
        print(f"       {m.metadata['text']}\n")
```

Try a few questions:

```bash
python search_policies.py "Can I return Samsung TV after 40 days?"
python search_policies.py "my money has not come back yet"
python search_policies.py "the sofa leg broke when I built it"
python search_policies.py "jeans too small, want bigger ones"
```

What you should see:

| Question | Top result | Shared keywords? |
| --- | --- | --- |
| *Can I return Samsung TV after 40 days?* | Electronics Return Policy, then Electronics Warranty | Only "return" |
| *my money has not come back yet* | Refund Processing | **None** |
| *the sofa leg broke when I built it* | Furniture Return Policy (assembly damage) | **None** |
| *jeans too small, want bigger ones* | Size Exchange | **None** |

The search returns policies. It does **not** answer *"No, the 14-day window has passed, but the 1-year warranty applies"*. Writing that answer is the chat model's job in RAG (lesson 11).

## Step 4: Metadata filters

Pure semantic search sometimes returns results from the wrong category. **Metadata filters** restrict the search to records that match exact conditions. Pinecone applies the filter **during** the search, so you still get `top_k` results that all match it.

```python
# Only electronics policies
search("can I send it back?", filter={"category": {"$eq": "electronics"}})

# Shorthand for $eq
search("can I send it back?", filter={"category": "electronics"})

# Several categories
search("return window", filter={"category": {"$in": ["clothing", "furniture"]}})

# Numeric comparison: policies with a return window of at least 14 days
search("how long do I have to return?", filter={"days": {"$gte": 14}})

# Combine conditions
search("return rules", filter={"$and": [{"category": "general"}, {"days": {"$gt": 0}}]})
```

Filter operators:

| Operator | Meaning | Example |
| --- | --- | --- |
| `$eq` / `$ne` | Equal / not equal | `{"category": {"$ne": "grocery"}}` |
| `$gt`, `$gte`, `$lt`, `$lte` | Number comparisons | `{"days": {"$lte": 7}}` |
| `$in` / `$nin` | In / not in a list | `{"category": {"$in": ["clothing", "furniture"]}}` |
| `$exists` | Field exists | `{"discount": {"$exists": True}}` |
| `$and` / `$or` | Combine conditions | `{"$or": [{"days": 0}, {"category": "grocery"}]}` |

A list metadata field such as `tags: ["sale", "summer"]` matches `{"tags": {"$in": ["sale"]}}` when any element is in the list.

**Typical real-world filters:**

- Multi-language sites: `{"language": "en"}`
- Access control: `{"allowed_groups": {"$in": user.groups}}`. **Never** rely on the LLM to hide data that the user may not see. Filter it out.
- Freshness: `{"year": {"$gte": 2025}}`
- Product search: `{"in_stock": True, "price": {"$lte": 100}}`

:::caution
Filters match **exact values**. `"Electronics"` does not match `"electronics"`. Normalise metadata (for example lowercase everything) when you ingest it.
:::

## Step 5: The same search with LangChain

LangChain's `PineconeVectorStore` wraps the same index. Because the metadata already contains a `text` field, LangChain can read the records written by the plain SDK:

```python
import os
from dotenv import load_dotenv
from langchain_openai import OpenAIEmbeddings
from langchain_pinecone import PineconeVectorStore
from pinecone import Pinecone

load_dotenv()
pc = Pinecone(api_key=os.getenv("PINECONE_API_KEY"))
index = pc.Index(os.getenv("PINECONE_INDEX_NAME", "rag-main-index"))

vector_store = PineconeVectorStore(
    index=index,
    embedding=OpenAIEmbeddings(model="text-embedding-3-small"),
    text_key="text",      # default; the metadata field that holds the text
)

# Search with scores
for doc, score in vector_store.similarity_search_with_score(
    "Can I return Samsung TV after 40 days?", k=3
):
    print(f"{score:.3f}  {doc.metadata['title']}: {doc.page_content[:70]}")

# With a filter
docs = vector_store.similarity_search(
    "can I send it back?", k=2, filter={"category": "electronics"}
)

# As a retriever: the building block for RAG chains (next phase)
retriever = vector_store.as_retriever(search_kwargs={"k": 3})
print(retriever.invoke("my money has not come back yet")[0].page_content)
```

| Plain SDK | LangChain |
| --- | --- |
| `index.query(vector=..., top_k=3)` | `similarity_search_with_score(query, k=3)` |
| `match.metadata["text"]` | `doc.page_content` |
| `match.metadata` | `doc.metadata` (without `text`) |
| `filter={...}` | `filter={...}` (same syntax) |

Use the plain SDK when you want full control and fewer dependencies. Use LangChain when you are building chains and agents.

## Exercises

**Exercise 1.** Add a `--category` option to `search_policies.py` with `argparse`, so you can run `python search_policies.py "send it back" --category electronics`.

<details>
<summary>Show solution</summary>

```python
import argparse

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Search store policies")
    parser.add_argument("query")
    parser.add_argument("--category", help="electronics, clothing, furniture, general, grocery")
    parser.add_argument("--top-k", type=int, default=3)
    args = parser.parse_args()

    flt = {"category": {"$eq": args.category.lower()}} if args.category else None
    for m in search(args.query, top_k=args.top_k, filter=flt):
        print(f"{m.score:.3f}  {m.metadata['title']}: {m.metadata['text']}")
```

</details>

**Exercise 2.** Write a filter that finds policies that **allow returns** (`days > 0`) but are **not** in the `general` category. Test it with the query *"return period"*.

<details>
<summary>Show solution</summary>

```python
flt = {"$and": [{"days": {"$gt": 0}}, {"category": {"$ne": "general"}}]}
for m in search("return period", top_k=5, filter=flt):
    print(m.metadata["category"], m.metadata["days"], m.metadata["title"])
# electronics / clothing / furniture policies only
```

</details>

**Exercise 3.** Build a mini **evaluation**. Write 6 test questions, each with the policy ID that **should** come first. Measure **hit@1** (correct ID ranked first) and **hit@3** (correct ID in the top 3).

<details>
<summary>Show solution</summary>

```python
from search_policies import search

TESTS = [
    ("Can I return Samsung TV after 40 days?", "policy-electronics"),
    ("my money has not come back yet", "policy-refund-time"),
    ("the sofa leg broke when I built it", "policy-furniture"),
    ("jeans too small, want bigger ones", "policy-clothing-exchange"),
    ("can I get cash for my gift voucher", "policy-gift-cards"),
    ("the flowers I ordered were wilted", "policy-grocery"),
]

hit1 = hit3 = 0
for question, expected in TESTS:
    ids = [m.id for m in search(question, top_k=3, min_score=0)]
    hit1 += ids[:1] == [expected]
    hit3 += expected in ids
    print(f"{'OK ' if expected in ids else 'MISS'} {question:45} -> {ids}")

print(f"\nhit@1 = {hit1 / len(TESTS):.0%}   hit@3 = {hit3 / len(TESTS):.0%}")
```

Keep a test set like this and run it every time you change the chunking, the embedding model or the prompt. It is the simplest way to know whether a change made search better or worse. Lesson 17 builds on it.

</details>

**Exercise 4.** The query *"Can I return Samsung TV after 40 days?"* returns the 14-day electronics policy first. Which **two** policies does a chat model need to write a good answer, and why should `top_k` be at least 2 here?

<details>
<summary>Show solution</summary>

It needs the **Electronics Return Policy** (the 14-day window, which has passed) **and** the **Electronics Warranty** (a 1-year warranty still covers defects). With `top_k=1`, the assistant would only say "no", which is technically correct but unhelpful. Retrieval for RAG usually uses `top_k` between 3 and 5, so related rules reach the model together.

</details>

## Key takeaways

- Semantic search finds the right policy with zero shared keywords: *"money not back"* finds *Refund Processing*.
- Store display fields and filter fields in metadata. Filters (`$eq`, `$in`, `$gte`, `$and` and so on) are applied during the search.
- Use filters for categories, languages, freshness and **access control**. Normalise values on ingest.
- LangChain's `PineconeVectorStore` reads the same records, as long as the text is stored under `text`.
- Keep a small test set and measure hit@k after every change.

**Next:** [Chunking and Ingesting Documents](../10-chunking-and-ingesting-documents/).

## Official documentation

- [Pinecone: search overview](https://docs.pinecone.io/guides/search/search-overview)
- [Pinecone: filter by metadata](https://docs.pinecone.io/guides/search/filter-by-metadata)
- [LangChain Pinecone vector store](https://docs.langchain.com/oss/python/integrations/vectorstores/pinecone)
