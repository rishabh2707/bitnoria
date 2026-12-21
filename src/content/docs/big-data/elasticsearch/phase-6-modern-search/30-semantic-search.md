---
title: Semantic Search
description: Search by meaning with dense and sparse models, the inference API, and the semantic_text field that handles chunking and embeddings for you.
---

Vector search answers "which vectors are nearest?" **Semantic search** is the user-facing goal: return results that match the *intent* of a query, even when the wording differs. In the previous lesson you supplied vectors yourself. In this lesson Elasticsearch generates them.

## Lexical vs semantic

| | Lexical (BM25) | Semantic |
| --- | --- | --- |
| Matches | Tokens after analysis | Meaning, via a model |
| "laptop bag" vs "notebook sleeve" | No match without synonyms | Likely match |
| Exact IDs, SKUs, error codes | Excellent | Often weak |
| Explainability | High (term statistics) | Lower |
| Cost | Cheap | Inference at index and query time |

Neither approach wins everywhere. That is why hybrid search, the next lesson, exists.

## Dense and sparse models

Semantic search in Elasticsearch uses one of two kinds of model.

**Dense embeddings** (`text_embedding` task) produce a fixed-length vector per text, such as E5, Jina, or OpenAI and Cohere embedding models. They are stored in `dense_vector` and searched with kNN.

**Learned sparse embeddings** (`sparse_embedding` task) produce a weighted bag of terms, many of which do not appear in the original text. Elastic's **ELSER** (Elastic Learned Sparse EncodeR) is the main example. ELSER might expand "laptop bag" into terms like `laptop`, `bag`, `notebook`, `case`, `sleeve`, each with a weight. The output is stored in a `sparse_vector` field and searched with the `sparse_vector` query, using inverted-index machinery.

```mermaid
flowchart LR
  T["'waterproof hiking jacket'"] --> DM["Dense model"]
  T --> SM["Sparse model (ELSER)"]
  DM --> DV["[0.03, -0.71, 0.22, ... 384 dims]"]
  SM --> SV["{jacket: 1.9, rain: 1.2, hiking: 1.7, coat: 0.8, ...}"]
  DV --> DF[("dense_vector")]
  SV --> SF[("sparse_vector")]
```

Sparse models are often more explainable, because you can see the expanded terms, and they work well out of the box for English. Dense models offer many multilingual and multimodal options. Benchmark both on your own data.

## The inference API

The **inference API** registers an *inference endpoint*: a named handle to a model. That model can run on Elastic's ML nodes, on the Elastic Inference Service (EIS), or at a third-party provider such as OpenAI, Cohere, Azure, Google, Amazon Bedrock, Hugging Face, and others.

```http
PUT _inference/text_embedding/my-embeddings
{
  "service": "openai",
  "service_settings": {
    "model_id": "text-embedding-3-small",
    "api_key": "<your-api-key>"
  }
}
```

Supported task types include `text_embedding`, `sparse_embedding`, `rerank`, `completion`, and `chat_completion`. Elasticsearch also ships **preconfigured endpoints**, for example:

- `.elser-2-elasticsearch` and `.multilingual-e5-small-elasticsearch`: models running on your cluster's ML nodes.
- `.elser-2-elastic`: ELSER on EIS.
- `.jina-embeddings-v5-text-small`: a Jina model on EIS. It is the documented `semantic_text` default on Elastic Cloud Hosted 9.4+ and Serverless.

You can test an endpoint directly:

```http
POST _inference/text_embedding/my-embeddings
{
  "input": "waterproof hiking jacket"
}
```

Store provider API keys only in the endpoint definition, never in application code or documents. Running models on ML nodes and using some services requires an appropriate subscription, so check licensing for your deployment.

## `semantic_text`: semantic search with almost no plumbing

The `semantic_text` field type does the heavy lifting:

- It calls the inference endpoint at index time.
- It **chunks** long text automatically, with sensible defaults that you can override with `chunking_settings`.
- It stores the resulting dense or sparse vectors with the right mapping, picked from the endpoint's task type.
- It embeds the query with the same endpoint at search time.

```http
PUT /products-semantic
{
  "mappings": {
    "properties": {
      "name":        { "type": "text" },
      "brand":       { "type": "keyword" },
      "category":    { "type": "keyword" },
      "price":       { "type": "float" },
      "description": {
        "type": "text",
        "copy_to": "description_semantic"
      },
      "description_semantic": {
        "type": "semantic_text",
        "inference_id": ".elser-2-elasticsearch"
      }
    }
  }
}
```

This mapping keeps `description` as a regular `text` field for BM25 and copies it into `description_semantic` for semantic search. You could also map a single field directly as `semantic_text`.

**Set `inference_id` explicitly in production.** The default endpoint can change between versions and deployment types. If it does, indices created at different times would use different models, and their scores would not be comparable.

Index documents as usual. Inference happens transparently:

```http
POST /products-semantic/_doc/1
{
  "name": "Summit Shell Jacket",
  "brand": "Northline",
  "category": "outerwear",
  "price": 189.0,
  "description": "A breathable, fully seam-sealed shell that keeps you dry on rainy mountain trails."
}
```

Indexing is now slower, because each document triggers model inference. Use bulk requests and size ML capacity accordingly.

### Querying `semantic_text`

The recommended query is a plain `match`:

```http
GET /products-semantic/_search
{
  "query": {
    "match": {
      "description_semantic": "jacket for hiking in the rain"
    }
  },
  "highlight": {
    "fields": {
      "description_semantic": {
        "type": "semantic",
        "number_of_fragments": 2,
        "order": "score"
      }
    }
  },
  "_source": ["name", "price"]
}
```

The `semantic` highlighter returns the most relevant **chunks**. This is very useful for RAG, which needs the relevant passage rather than the whole document.

Other options:

- `knn` query on a `semantic_text` field backed by a dense model, for control over `k` and `num_candidates`.
- `sparse_vector` query on a field backed by a sparse model like ELSER.
- The older `semantic` query still works, but new projects should use `match`.
- ES|QL: `FROM products-semantic METADATA _score | WHERE description_semantic: "rain jacket" | SORT _score DESC`.

### Using `sparse_vector` directly

Without `semantic_text`, you can store ELSER output in your own `sparse_vector` field and query it explicitly:

```http
GET /products-sparse/_search
{
  "query": {
    "sparse_vector": {
      "field": "description_tokens",
      "inference_id": ".elser-2-elasticsearch",
      "query": "jacket for hiking in the rain"
    }
  }
}
```

## Chunking

Embedding models have input limits, often a few hundred tokens. A single vector for a 20-page document also blurs many topics together. `semantic_text` therefore splits text into **chunks**, embeds each chunk, and scores a document by its best-matching chunk.

- Defaults are tuned for Elastic's models. You can override them per field with `chunking_settings`, using strategies such as `sentence` or `word`, with size and overlap.
- Set `"strategy": "none"` if you already chunk the text yourself and pass an array of strings.
- Changing chunking settings only affects newly indexed documents. Reindex to apply it to existing data.

## Limitations worth knowing

- `semantic_text` cannot be used inside `nested` fields or dynamic templates.
- When reindexing, source and destination `semantic_text` fields must use the same `inference_id`.
- `_cat/indices` document counts can be inflated by hidden per-chunk documents. Use `_count` instead.

## Key takeaways

- Semantic search ranks by meaning, using dense (kNN) or learned sparse (ELSER) representations.
- The inference API connects Elasticsearch to Elastic-hosted, in-cluster, or third-party models.
- `semantic_text` automates inference, chunking, mapping, and query embedding.
- Query `semantic_text` with `match`, and pin `inference_id` explicitly.
- Semantic highlighting returns the best chunks, which is exactly what RAG needs.

**Next:** [Hybrid search](../31-hybrid-search/).

## Official documentation

- [Semantic search](https://www.elastic.co/docs/solutions/search/semantic-search)
- [Semantic search with semantic_text](https://www.elastic.co/docs/solutions/search/semantic-search/semantic-search-semantic-text)
- [semantic_text field type](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/semantic-text)
- [Sparse vector search](https://www.elastic.co/docs/solutions/search/vector/sparse-vector)
