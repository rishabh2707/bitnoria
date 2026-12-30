---
title: Production Best Practices
description: Take vector search from demo to production - choose models and dimensions, estimate cost, build idempotent and incremental ingestion, version embeddings, isolate tenants with namespaces, secure API keys, evaluate retrieval quality with hit@k and MRR, monitor, and troubleshoot.
---

A demo works on ten documents and five hand-picked questions. Production means thousands of documents that change every day, many users, real costs, and nobody watching the logs. This lesson is a practical checklist, with code for the parts that matter most.

## 1. Choose the model and dimensions deliberately

| Model | Dimensions | Approx. price* | When |
| --- | --- | --- | --- |
| `text-embedding-3-small` | 1536 (reducible) | ~$0.02 / 1M tokens | Default for most RAG and search |
| `text-embedding-3-large` | 3072 (reducible) | ~$0.13 / 1M tokens | Hard domains, multilingual, when evaluation shows a real gain |
| `text-embedding-3-large` with `dimensions=1024` | 1024 | same as large | Better quality than small, with smaller vectors |

\* Check the [OpenAI pricing page](https://openai.com/api/pricing/). Prices change.

Rules of thumb:

- **Pick the model with an evaluation** (section 7), not by intuition.
- The index dimension is **fixed** when you create it. Changing the model or dimensions means **re-embedding everything** (section 4).
- Storage and query cost scale with the number of vectors × dimensions. Halving dimensions roughly halves storage.

Quick cost estimate before a big ingestion:

```python
import tiktoken

enc = tiktoken.get_encoding("cl100k_base")


def estimate_cost(texts: list[str], price_per_million: float = 0.02) -> None:
    tokens = sum(len(enc.encode(t)) for t in texts)
    print(f"{len(texts)} chunks, {tokens:,} tokens, approx. ${tokens / 1_000_000 * price_per_million:.4f}")
```

## 2. Batch, retry and rate-limit

- **Embeddings:** send up to a few hundred chunks per request. The limits are 2,048 inputs and 8,192 tokens per input.
- **Upserts:** send batches of about 100–200 vectors. Use `batch_size=` or your own loop.
- **Retry** on `429` (rate limit) and `5xx` errors with **exponential backoff**. The OpenAI SDK already retries twice by default (`OpenAI(max_retries=5)` to raise it). Wrap Pinecone calls yourself:

```python
import random
import time


def with_retry(fn, *args, attempts=5, base_delay=1.0, **kwargs):
    for attempt in range(1, attempts + 1):
        try:
            return fn(*args, **kwargs)
        except Exception as exc:                       # narrow this to network/API errors in real code
            if attempt == attempts:
                raise
            delay = base_delay * 2 ** (attempt - 1) + random.random()
            print(f"Attempt {attempt} failed ({exc}); retrying in {delay:.1f}s")
            time.sleep(delay)


# with_retry(index.upsert, vectors=batch, namespace="hr")
```

## 3. Make ingestion idempotent and incremental

Two rules from lesson 10 matter even more in production:

1. **Deterministic IDs** (`source#chunk`). Re-running ingestion **overwrites** records instead of creating duplicates.
2. **Delete before re-insert** when a document changes. A shorter new version must not leave old chunks behind.

To avoid paying for embeddings of unchanged content, store a **content hash** in the metadata and skip chunks whose hash has not changed:

```python
import hashlib


def content_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def incremental_upsert(index, embed_fn, chunks: dict[str, str], namespace: str = "") -> None:
    """chunks: {chunk_id: text}. Re-embeds only new or changed chunks."""
    ids = list(chunks)
    existing = {}
    for i in range(0, len(ids), 100):                  # fetch in batches
        fetched = index.fetch(ids=ids[i:i + 100], namespace=namespace).vectors
        existing.update({vid: v.metadata.get("hash") for vid, v in fetched.items()})

    changed = [cid for cid, text in chunks.items() if existing.get(cid) != content_hash(text)]
    print(f"{len(changed)} of {len(chunks)} chunks are new or changed")
    if not changed:
        return

    vectors = embed_fn([chunks[cid] for cid in changed])
    index.upsert(
        vectors=[
            {"id": cid, "values": vec, "metadata": {"text": chunks[cid], "hash": content_hash(chunks[cid])}}
            for cid, vec in zip(changed, vectors)
        ],
        namespace=namespace,
        batch_size=100,
    )
```

Other ingestion tips:

- Keep the **original text** in metadata (`text`) so you can show sources and re-embed without the original files. Pinecone allows **40 KB of metadata per record**.
- Store useful filter fields: `source`, `doc_type`, `department`, `updated_at`, `language`, `tenant`.
- Pinecone is **eventually consistent**. A record you just upserted may take a moment to appear in queries. Do not assert on it immediately in tests.

## 4. Version your embeddings

Vectors from different models (or different `dimensions`) are **not comparable**. Never mix them in one index.

- Store `embedding_model` in the metadata of every record.
- To change models, use a **blue/green** switch:
  1. Create a new index, for example `kb-v2-large-1024`.
  2. Re-ingest everything into it, using the `text` stored in metadata.
  3. Run your evaluation against both indexes.
  4. Switch the app's `PINECONE_INDEX_NAME` environment variable to the new index.
  5. Delete the old index after a safe period.

```python
# Read the old index page by page and copy the text into the new one with new embeddings
def reembed_namespace(old_index, new_index, embed_fn, namespace="", model_name="text-embedding-3-large"):
    for id_batch in old_index.list(namespace=namespace):        # yields lists of IDs
        fetched = old_index.fetch(ids=id_batch, namespace=namespace).vectors
        items = [(vid, v.metadata) for vid, v in fetched.items()]
        vectors = embed_fn([md["text"] for _, md in items])
        new_index.upsert(
            vectors=[{"id": vid, "values": vec, "metadata": {**md, "embedding_model": model_name}}
                     for (vid, md), vec in zip(items, vectors)],
            namespace=namespace,
        )
```

## 5. Multi-tenancy: one namespace per customer

When many customers or teams share one index, put each in its own **namespace**:

- Queries are physically limited to one namespace, so there is **no risk of a forgotten filter leaking data**.
- Deleting a customer is one call: `index.delete(delete_all=True, namespace=tenant_id)`.
- Smaller namespaces mean faster, cheaper queries on serverless indexes.

Never let the client choose the namespace. Derive it from the **authenticated user** on the server:

```python
def search_for_user(index, user, query_vector, top_k=5):
    namespace = f"tenant-{user.tenant_id}"            # from your auth system, never from request input
    return index.query(vector=query_vector, top_k=top_k, namespace=namespace, include_metadata=True)
```

Use **metadata filters** for finer, non-security slicing inside a tenant, such as department, document type or date.

## 6. Security

- **API keys live on the server only**: in `.env` locally, and in a secret manager in production (AWS Secrets Manager, GCP Secret Manager, Vault, or GitHub Actions secrets). Never ship them in a browser app or mobile app.
- Use **separate keys and projects** for dev, staging and prod. Rotate keys if they leak. `.env` must be in `.gitignore`.
- Use the least privilege available: Pinecone supports API key roles, such as read-only keys for query services.
- **Retrieved text is untrusted input.** A document can contain *"ignore previous instructions..."*. Keep a strong system prompt, never give the LLM tools that can do damage without checks, and sanitize what you display.
- **Personal data:** embeddings can leak information about the text they came from. Apply the same retention and deletion rules as for the original data, and delete vectors when a user asks for deletion.

## 7. Evaluate retrieval, not just answers

Most bad RAG answers are **retrieval** failures. Build a small **golden set** of 20–100 real questions, each with the ID or source that *should* be retrieved, and measure:

- **hit@k**: the share of questions where the correct document appears in the top *k*.
- **MRR** (mean reciprocal rank): the average of `1 / rank` of the first correct result. 1.0 means it is always first.

Save as `evaluate.py`:

```python
GOLDEN = [
    {"q": "Can I return a Samsung TV after 40 days?", "expected": "policy-electronics"},
    {"q": "How long do refunds take?", "expected": "policy-refund-time"},
    {"q": "Are sale items returnable?", "expected": "policy-final-sale"},
    # ... add 20+ real questions from your users
]


def evaluate(search_fn, golden=GOLDEN, k=5):
    """search_fn(question, top_k) -> list of IDs, best first."""
    hits, rr = 0, 0.0
    for item in golden:
        ids = search_fn(item["q"], k)
        if item["expected"] in ids:
            hits += 1
            rr += 1 / (ids.index(item["expected"]) + 1)
        else:
            print(f"MISS: {item['q']!r} -> {ids[:3]}")
    n = len(golden)
    print(f"hit@{k} = {hits / n:.2f}   MRR = {rr / n:.2f}   (n={n})")
```

Run it whenever you change the chunk size, embedding model, filters, hybrid weights or reranker, and keep the configuration that scores best. Use your own policy IDs from lesson 9.

## 8. Monitor in production

Log each query with its latency, top score, number of results and the IDs returned (not the personal data). Then watch:

| Signal | What it tells you |
| --- | --- |
| Many queries with a **low top score** | Content gaps: users ask about things you have not indexed |
| Latency p95 rising | Too large `top_k`, too much metadata returned, missing namespaces |
| "I don't know" rate | Threshold too strict, or missing content |
| Thumbs-down feedback | Add these questions to the golden set |

Cache **query embeddings** for frequent queries (an LRU cache or Redis). This cuts both latency and cost.

## 9. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `Vector dimension 3072 does not match the dimension of the index 1536` | Model and index mismatch | Same model and `dimensions` for ingest and query |
| Query returns nothing | Wrong namespace, filter too strict, or eventual consistency | Check `describe_index_stats()`, remove the filter, wait a second |
| Duplicates in results | Random IDs plus re-ingestion | Deterministic IDs; delete by prefix before re-ingesting |
| Old content still answered | Changed documents not deleted | Delete-then-upsert per source (lesson 10) |
| Good chunks rank low | Chunks too large or mixed topics; jargon or codes | Smaller or structure-aware chunks; hybrid search; reranking |
| `429 Too Many Requests` | Rate limits | Batching plus exponential backoff |
| Scores all around 0.3–0.5 | Normal for OpenAI v3 embeddings | Use rankings and an evaluated threshold, not absolute expectations |

## Exercises

**Exercise 1.** Use `incremental_upsert` on the handbook from lesson 10. Run it twice: the second run should embed **0** chunks. Then edit one paragraph in the handbook and run it again. How many chunks are re-embedded?

<details>
<summary>Show solution</summary>

```python
import os
from dotenv import load_dotenv
from openai import OpenAI
from pinecone import Pinecone
from langchain_text_splitters import RecursiveCharacterTextSplitter
from production_utils import incremental_upsert   # save the section 3 code as production_utils.py

load_dotenv()
client = OpenAI()
index = Pinecone(api_key=os.getenv("PINECONE_API_KEY")).Index(os.getenv("PINECONE_INDEX_NAME"))


def embed_batch(texts):
    return [d.embedding for d in client.embeddings.create(model="text-embedding-3-small", input=texts).data]


text = open("data/employee_handbook.md", encoding="utf-8").read()
splitter = RecursiveCharacterTextSplitter(chunk_size=500, chunk_overlap=60)
chunks = {f"handbook-inc#{i}": c for i, c in enumerate(splitter.split_text(text))}

incremental_upsert(index, embed_batch, chunks, namespace="incremental-demo")
# 1st run: "7 of 7 chunks are new or changed"
# 2nd run: "0 of 7 chunks are new or changed"
# After editing one paragraph: usually 1-2 chunks change (overlap can touch a neighbour)
```

If the edit changes the **number** of chunks, all later chunk positions shift, and more chunks look "changed". Splitting by headers first (lesson 10) makes IDs more stable.

</details>

**Exercise 2.** Write the `search_fn` adapter for `evaluate()` using `search()` from lesson 9, and compare `top_k=1` with `top_k=5`. Then compare the 1536- and 512-dimension versions of `text-embedding-3-small`. *Hint:* a 512-dimension index is needed for that.

<details>
<summary>Show solution</summary>

```python
from search_policies import search          # lesson 9
from evaluate import evaluate


def search_ids(question, top_k):
    return [m.id for m in search(question, top_k=top_k, min_score=0.0)]


evaluate(search_ids, k=1)
evaluate(search_ids, k=5)
```

To compare dimensions, create `policies-512` (dimension 512, cosine), ingest with `OpenAIEmbeddings(model="text-embedding-3-small", dimensions=512)` or `client.embeddings.create(..., dimensions=512)`, and query with the **same** `dimensions=512`. Then run `evaluate` on both indexes. On small, clean datasets the difference is often negligible, which is a sign that you can save storage.

</details>

**Exercise 3.** Write a Flask endpoint `/search` that reads the tenant from an `X-Tenant` header, but only accepts tenants from an allow-list mapped to API tokens. It must reject requests where the token and tenant do not match, so that one customer can never query another's namespace.

<details>
<summary>Show solution</summary>

```python
import os
from dotenv import load_dotenv
from flask import Flask, abort, jsonify, request
from openai import OpenAI
from pinecone import Pinecone

load_dotenv()
app = Flask(__name__)
client = OpenAI()
index = Pinecone(api_key=os.getenv("PINECONE_API_KEY")).Index(os.getenv("PINECONE_INDEX_NAME"))

# In real life this comes from your auth system / database
TOKENS = {"token-acme-123": "acme", "token-globex-456": "globex"}


@app.post("/search")
def search():
    token = request.headers.get("Authorization", "").removeprefix("Bearer ").strip()
    tenant = TOKENS.get(token)
    if tenant is None:
        abort(401)
    if request.headers.get("X-Tenant") not in (None, tenant):
        abort(403)                                   # a token for acme cannot query globex

    query = (request.get_json(silent=True) or {}).get("query", "").strip()
    if not query:
        abort(400)
    vec = client.embeddings.create(model="text-embedding-3-small", input=query).data[0].embedding
    res = index.query(vector=vec, top_k=5, namespace=f"tenant-{tenant}", include_metadata=True)
    return jsonify([{"id": m.id, "score": round(m.score, 3), "text": m.metadata.get("text", "")[:300]}
                    for m in res.matches])


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=8000)
```

The namespace comes **only** from the server-side token mapping. The header is checked, but never trusted.

</details>

## Key takeaways

- Choose models and dimensions by **evaluation and cost**. The index dimension is fixed, so a model change means re-embedding (use blue/green).
- Ingestion must be **idempotent** (deterministic IDs, delete-then-upsert) and **incremental** (content hashes).
- Use **namespaces** for tenant isolation, derived from authentication and never from user input. Keep keys server-side.
- Measure retrieval with a **golden set** (hit@k, MRR), and monitor low-score queries to find content gaps.

**Next:** [Capstone Project: Company Knowledge Assistant](../18-capstone-project/)

## Official documentation

- [Pinecone: understanding indexing and consistency](https://docs.pinecone.io/guides/index-data/indexing-overview)
- [Pinecone: implement multitenancy](https://docs.pinecone.io/guides/index-data/implement-multitenancy)
- [Pinecone: database limits](https://docs.pinecone.io/reference/api/database-limits)
- [OpenAI: rate limits](https://platform.openai.com/docs/guides/rate-limits)
- [OpenAI: production best practices](https://platform.openai.com/docs/guides/production-best-practices)
