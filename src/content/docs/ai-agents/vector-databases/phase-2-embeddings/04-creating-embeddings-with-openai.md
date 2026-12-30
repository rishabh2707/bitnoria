---
title: Creating Embeddings with OpenAI
description: Create embeddings with the OpenAI Python SDK and LangChain, embed in batches, count tokens and estimate cost, shorten vectors with the dimensions parameter, and cache embeddings to avoid paying twice.
---

Time to write code. Every script in this lesson runs in the `vector-db-course` folder from lesson 2, with the virtual environment active and `.env` in place.

## Your first embedding (OpenAI SDK)

Save as `first_embedding.py`:

```python
import os
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()
client = OpenAI()  # reads OPENAI_API_KEY from the environment

response = client.embeddings.create(
    model="text-embedding-3-small",
    input="I want to return a damaged product",
)

vector = response.data[0].embedding

print(type(vector), len(vector))   # <class 'list'> 1536
print(vector[:5])                  # e.g. [-0.0123, 0.0341, -0.0071, 0.0512, -0.0228]
print("Tokens used:", response.usage.total_tokens)
```

```bash
python first_embedding.py
```

That list of 1536 floats **is** the embedding of the sentence. The response has three useful parts:

| Field | Meaning |
| --- | --- |
| `response.data[i].embedding` | The vector for input number `i` |
| `response.data[i].index` | Position of the input (results come back in input order) |
| `response.usage.total_tokens` | Tokens billed for this call |

## Embed many texts in one call

Sending texts one by one is slow and wastes network round trips. Pass a **list**:

```python
sentences = [
    "The delivery was fast",
    "Shipping arrived quickly",
    "The soup was cold",
]

response = client.embeddings.create(model="text-embedding-3-small", input=sentences)
vectors = [item.embedding for item in response.data]

print(len(vectors), len(vectors[0]))   # 3 1536
```

Limits to remember:

- Each input can be at most **8,192 tokens** (roughly 6,000 words). Longer text fails, which is another reason to chunk.
- One request can contain up to **2,048 inputs**. In practice, batches of 100–500 are a good default.

## The same thing with LangChain

LangChain wraps the SDK in an `Embeddings` object that every LangChain vector store understands. You will use it from lesson 10 on.

```python
from dotenv import load_dotenv
from langchain_openai import OpenAIEmbeddings

load_dotenv()
emb = OpenAIEmbeddings(model="text-embedding-3-small")

# For a search question
q_vec = emb.embed_query("The delivery was fast and the packaging was great")

# For many texts you want to store
doc_vecs = emb.embed_documents([
    "The delivery was fast",
    "Shipping arrived quickly",
    "The soup was cold",
])

print(len(q_vec))                    # 1536
print(len(doc_vecs), len(doc_vecs[0]))  # 3 1536
```

- `embed_query(text)` returns **one** vector. Use it for the user's question.
- `embed_documents(texts)` returns a **list** of vectors and batches the API calls for you. Use it for the content you store.

For OpenAI models both methods produce the same kind of vector. Some other providers use different "query" and "document" modes, and LangChain hides that difference.

## Choosing an OpenAI embedding model

| Model | Dimensions | Relative cost | When to use |
| --- | --- | --- | --- |
| `text-embedding-3-small` | 1536 (can be shortened) | 1× | **Default.** Great quality for the price |
| `text-embedding-3-large` | 3072 (can be shortened) | about 6.5× | When retrieval quality matters more than cost |
| `text-embedding-ada-002` | 1536 | about 5× | Legacy. Do not use for new projects |

**Storage grows with dimensions.** Each dimension is a 4-byte float:

```text
1536 dims × 4 bytes ≈ 6 KB per vector
1 million chunks    ≈ 6 GB of vectors
3072 dims           ≈ 12 GB for the same data
```

### Shortening vectors with `dimensions`

The `text-embedding-3` models let you ask for **shorter** vectors. They are cheaper to store and faster to search, with a small loss in quality:

```python
short = client.embeddings.create(
    model="text-embedding-3-large",
    input="I want to return a damaged product",
    dimensions=1024,
).data[0].embedding

print(len(short))   # 1024
```

The index dimension must match whatever you request. A 1024-dimension vector needs a 1024-dimension index.

:::caution[The golden rule]
Use **one** embedding model, with **one** dimension setting, for your documents **and** your queries. If you change the model later, you must **re-embed all your data** into a new index. Vectors from different models live in different spaces and cannot be compared.
:::

## Counting tokens and estimating cost

You pay per token. Before you embed 50,000 documents, estimate the cost with `tiktoken` (already installed with `langchain-openai`):

```python
import tiktoken

encoder = tiktoken.get_encoding("cl100k_base")  # tokenizer used by text-embedding-3 models

docs = [
    "Electronics can be returned within 14 days if damaged or defective.",
    "Clothing items can be returned within 30 days if unused and with original tags.",
]

total_tokens = sum(len(encoder.encode(d)) for d in docs)
price_per_million = 0.02   # USD for text-embedding-3-small; check the current pricing page

print("Tokens:", total_tokens)
print(f"Estimated cost: ${total_tokens / 1_000_000 * price_per_million:.8f}")
```

A useful rule of thumb: **1 token ≈ 4 characters ≈ ¾ of an English word.**

## Cache embeddings so you never pay twice

Embedding the same text twice wastes money and time. A small disk cache, keyed by a hash of the text, avoids that during development:

```python
import hashlib
import json
from pathlib import Path
from openai import OpenAI
from dotenv import load_dotenv

load_dotenv()
client = OpenAI()
CACHE_FILE = Path("embedding_cache.json")
cache = json.loads(CACHE_FILE.read_text()) if CACHE_FILE.exists() else {}


def embed_cached(texts, model="text-embedding-3-small"):
    keys = [hashlib.sha256(f"{model}:{t}".encode()).hexdigest() for t in texts]
    missing = [t for t, k in zip(texts, keys) if k not in cache]

    if missing:
        response = client.embeddings.create(model=model, input=missing)
        for text, item in zip(missing, response.data):
            cache[hashlib.sha256(f"{model}:{text}".encode()).hexdigest()] = item.embedding
        CACHE_FILE.write_text(json.dumps(cache))

    print(f"{len(texts) - len(missing)} from cache, {len(missing)} from API")
    return [cache[k] for k in keys]


embed_cached(["hello world", "vector databases"])   # 0 from cache, 2 from API
embed_cached(["hello world", "vector databases"])   # 2 from cache, 0 from API
```

The model name is part of the key, so switching models never returns a stale vector. LangChain has a built-in version of the same idea, `CacheBackedEmbeddings`.

## Handle rate limits and errors

The OpenAI SDK already retries some failures automatically (2 retries by default). For large batch jobs, raise the retry count and timeout:

```python
from openai import OpenAI

client = OpenAI(max_retries=5, timeout=60)
```

Common errors:

| Error | Meaning | Fix |
| --- | --- | --- |
| `RateLimitError` (429) | Too many requests or tokens per minute | Bigger batches with fewer calls, pauses between batches, more retries |
| `BadRequestError` ... maximum context length | One input is longer than 8,192 tokens | Chunk the text first |
| `BadRequestError` ... `'$.input' is invalid` | Empty string or `None` in the input list | Remove empty texts before calling |

## Exercises

**Exercise 1.** Embed these five sentences in a **single** API call and print the first 3 numbers of each vector and the total tokens used:
`"I love pizza"`, `"Pizza is my favourite food"`, `"The stock market fell"`, `"Shares dropped sharply today"`, `"My cat sleeps all day"`.

<details>
<summary>Show solution</summary>

```python
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()
client = OpenAI()

sentences = [
    "I love pizza",
    "Pizza is my favourite food",
    "The stock market fell",
    "Shares dropped sharply today",
    "My cat sleeps all day",
]

response = client.embeddings.create(model="text-embedding-3-small", input=sentences)

for sentence, item in zip(sentences, response.data):
    print(f"{sentence:30} {[round(x, 4) for x in item.embedding[:3]]}")

print("Total tokens:", response.usage.total_tokens)
```

</details>

**Exercise 2.** OpenAI `text-embedding-3` vectors are **normalised**: their length is 1. Prove it with NumPy for one `small` vector and one `large` vector.

<details>
<summary>Show solution</summary>

```python
import numpy as np
from dotenv import load_dotenv
from openai import OpenAI

load_dotenv()
client = OpenAI()

for model in ["text-embedding-3-small", "text-embedding-3-large"]:
    v = client.embeddings.create(model=model, input="Normalised vectors").data[0].embedding
    print(model, len(v), "length =", round(float(np.linalg.norm(v)), 6))

# text-embedding-3-small 1536 length = 1.0
# text-embedding-3-large 3072 length = 1.0
```

Because the length is 1, the cosine similarity and the dot product give the same result. You will use that fact in the next lesson.

</details>

**Exercise 3.** Write `estimate_cost.py` that reads every `.txt` and `.md` file in a folder, counts tokens with `tiktoken` and prints the estimated cost for `text-embedding-3-small` ($0.02 per 1M tokens) and `text-embedding-3-large` ($0.13 per 1M tokens).

<details>
<summary>Show solution</summary>

```python
import sys
from pathlib import Path
import tiktoken

PRICES = {"text-embedding-3-small": 0.02, "text-embedding-3-large": 0.13}  # USD per 1M tokens
encoder = tiktoken.get_encoding("cl100k_base")

folder = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
files = [p for p in folder.rglob("*") if p.suffix in {".txt", ".md"}]
tokens = sum(len(encoder.encode(p.read_text(errors="ignore"))) for p in files)

print(f"{len(files)} files, {tokens:,} tokens")
for model, price in PRICES.items():
    print(f"{model:24} ${tokens / 1_000_000 * price:.4f}")
```

Run it with `python estimate_cost.py path/to/folder`.

</details>

## Key takeaways

- `client.embeddings.create(model=..., input=[...])` turns a list of texts into a list of vectors in one call.
- In LangChain, use `embed_query` for questions and `embed_documents` for stored content.
- `text-embedding-3-small` (1536 dimensions) is the default. Use `dimensions=` to shorten vectors.
- Count tokens before large jobs, cache embeddings, and never mix embedding models in one index.

**Next:** [Cosine Similarity](../05-cosine-similarity/).

## Official documentation

- [OpenAI embeddings guide](https://platform.openai.com/docs/guides/embeddings)
- [OpenAI API reference: embeddings](https://platform.openai.com/docs/api-reference/embeddings)
- [LangChain OpenAI embeddings](https://docs.langchain.com/oss/python/integrations/text_embedding/openai)
- [tiktoken](https://github.com/openai/tiktoken)
