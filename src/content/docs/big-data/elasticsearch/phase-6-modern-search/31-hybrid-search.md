---
title: Hybrid Search
description: Combine lexical BM25 and semantic retrieval with retrievers, reciprocal rank fusion, linear combination, and semantic reranking.
---

Lexical search excels at exact terms: product codes, brand names, rare words. Semantic search excels at intent and paraphrase. **Hybrid search** runs both and fuses the results, which usually beats either one alone.

Take the query `Northline waterproof jacket`. BM25 nails the brand `Northline`, while the semantic side understands that "waterproof" relates to "seam-sealed shell keeps you dry".

## Why you can't just add the scores

BM25 scores are unbounded and depend on the query, so one query might produce 3.2 and another 27.9. Vector similarity scores fall into a fixed range, such as 0–1. Adding them directly lets whichever scale is larger dominate. There are two common answers:

1. **Rank-based fusion (RRF):** ignore raw scores and use only each result's *rank*.
2. **Score normalization plus weighting (linear):** rescale scores to a comparable range, then compute a weighted sum.

## Retrievers

**Retrievers** are Elasticsearch's composable abstraction for multi-stage retrieval. You send a `retriever` tree instead of a `query`:

| Retriever | Role |
| --- | --- |
| `standard` | Wraps a normal Query DSL query (for example BM25 `match`). |
| `knn` | Approximate kNN over a `dense_vector` field. |
| `rrf` | Fuses child retrievers with reciprocal rank fusion. |
| `linear` | Fuses child retrievers with a weighted sum of normalized scores. |
| `text_similarity_reranker` | Re-ranks the top results with a reranking model. |
| `rule`, `pinned`, `rescorer` | Business rules, pinned results, and rescoring. |

When you use `retriever`, top-level `query`, `knn`, `sort`, `rescore`, and `search_after` are not allowed.

## Reciprocal rank fusion (RRF)

For each document, RRF sums `1 / (rank_constant + rank)` over every child result list it appears in. Documents that rank well in several lists rise to the top.

```mermaid
flowchart LR
  Q["Query: Northline waterproof jacket"] --> L["standard retriever (BM25)"]
  Q --> S["semantic retriever (match on semantic_text)"]
  L --> R1["1. Doc A  2. Doc C  3. Doc D"]
  S --> R2["1. Doc B  2. Doc A  3. Doc E"]
  R1 --> F{"RRF: sum of 1/(60 + rank)"}
  R2 --> F
  F --> OUT["1. Doc A  2. Doc B  3. Doc C ..."]
```

Doc A is 1st in one list and 2nd in the other, so it wins even though it topped only one list.

Using the `products-semantic` index from the previous lesson:

```http
GET /products-semantic/_search
{
  "retriever": {
    "rrf": {
      "retrievers": [
        {
          "standard": {
            "query": {
              "multi_match": {
                "query": "Northline waterproof jacket",
                "fields": ["name^2", "description", "brand"]
              }
            }
          }
        },
        {
          "standard": {
            "query": {
              "match": { "description_semantic": "Northline waterproof jacket" }
            }
          }
        }
      ],
      "rank_window_size": 50,
      "rank_constant": 60
    }
  },
  "size": 10,
  "_source": ["name", "brand", "price"]
}
```

- `rank_window_size` (default 10): how many results each child contributes to fusion. It must be at least `size`. Larger windows give better fusion and cost more.
- `rank_constant` (default 60): higher values flatten the influence of top ranks.
- `filter`: applied to every child retriever, for example `in_stock: true`.
- Recent versions (9.2+) let you **weight** children by wrapping each one as `{ "retriever": {...}, "weight": 2.0 }`.

With a `dense_vector` field, a `knn` retriever can be the semantic child:

```http
GET /products-vectors/_search
{
  "retriever": {
    "rrf": {
      "retrievers": [
        { "standard": { "query": { "match": { "name": "running shoes" } } } },
        {
          "knn": {
            "field": "name_embedding",
            "query_vector": [0.90, 0.12, 0.07],
            "k": 20,
            "num_candidates": 100
          }
        }
      ],
      "filter": { "term": { "in_stock": true } }
    }
  }
}
```

There is also a **multi-field shorthand** (9.1+) that builds the lexical and semantic parts for you:

```http
GET /products-semantic/_search
{
  "retriever": {
    "rrf": {
      "query": "Northline waterproof jacket",
      "fields": ["name", "description", "description_semantic"]
    }
  }
}
```

RRF needs no score tuning, which makes it the best default when you have no relevance judgments yet. Feature availability by subscription tier has changed across releases, so check the Elastic subscriptions page for your version.

## Linear combination

When you *can* tune, for example with labelled queries, a weighted sum of normalized scores offers finer control:

```http
GET /products-semantic/_search
{
  "retriever": {
    "linear": {
      "retrievers": [
        {
          "retriever": {
            "standard": { "query": { "match": { "name": "waterproof jacket" } } }
          },
          "weight": 1.0
        },
        {
          "retriever": {
            "standard": { "query": { "match": { "description_semantic": "waterproof jacket" } } }
          },
          "weight": 2.0
        }
      ],
      "normalizer": "minmax",
      "rank_window_size": 50
    }
  }
}
```

The `normalizer` can be `minmax`, `l2_norm`, or `none`. With `none`, unbounded BM25 scores can overpower the semantic side.

## The legacy approach: `query` plus `knn`

Before retrievers, hybrid search meant sending a top-level `query` and `knn` together. Elasticsearch takes the union of both result sets and **sums** the boosted scores:

```http
GET /products-vectors/_search
{
  "query": { "match": { "name": { "query": "running shoes", "boost": 0.3 } } },
  "knn": {
    "field": "name_embedding",
    "query_vector": [0.90, 0.12, 0.07],
    "k": 10,
    "num_candidates": 100,
    "boost": 0.7
  }
}
```

This still works, but the boosts are fragile because the score scales differ. Prefer the `rrf` or `linear` retrievers.

## Semantic reranking

A **reranker** (cross-encoder) reads the query and each candidate document *together*. It is more accurate than comparing separate embeddings, but too expensive to run over the whole index. The standard pattern is to retrieve cheaply and then rerank the top N:

```http
GET /products-semantic/_search
{
  "retriever": {
    "text_similarity_reranker": {
      "retriever": {
        "rrf": {
          "retrievers": [
            { "standard": { "query": { "match": { "description": "jacket for rainy hikes" } } } },
            { "standard": { "query": { "match": { "description_semantic": "jacket for rainy hikes" } } } }
          ]
        }
      },
      "field": "description",
      "inference_text": "jacket for rainy hikes",
      "rank_window_size": 50
    }
  }
}
```

If you omit `inference_id`, the reranker uses the preconfigured `.rerank-v1-elasticsearch` endpoint (Elastic Rerank). You can point it at any `rerank` inference endpoint, such as a Cohere or Jina reranker. Keep `rank_window_size` modest, because reranking latency grows with it.

```mermaid
flowchart LR
  A["BM25 top 50"] --> F["RRF fusion"]
  B["Semantic top 50"] --> F
  F --> RR["Reranker on top 50"]
  RR --> T["Final top 10"]
```

## Evaluating hybrid relevance

Do not tune by feel:

- Build a **judgment list**: representative queries with graded relevant documents. Sources include click logs, domain experts, or LLM-assisted labelling that you spot-check.
- Measure with the **Ranking Evaluation API** (`_rank_eval`) using metrics like NDCG, MRR, or precision@k.
- Compare BM25-only, semantic-only, RRF, linear, and reranked variants on the *same* query set.
- Slice by query type. Hybrid often helps long, natural-language queries most, while exact-match queries (SKUs) may need lexical-only routing.
- Watch latency at the P95 and P99 percentiles. Each retriever and reranker adds cost.

## Key takeaways

- Hybrid search combines lexical precision with semantic recall.
- Raw BM25 and vector scores aren't comparable. Fuse by rank (RRF) or by normalized, weighted scores (linear).
- Retrievers compose multi-stage pipelines: `standard`, `knn`, `rrf`, `linear`, `text_similarity_reranker`.
- RRF is the strong default. Use linear once you have judgments to tune weights.
- Rerank only the top window, and evaluate every change with a judgment list.

**Next:** [RAG architecture](../32-rag-architecture/).

## Official documentation

- [Hybrid search](https://www.elastic.co/docs/solutions/search/hybrid-search)
- [Retrievers](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/retrievers)
- [RRF retriever](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/retrievers/rrf-retriever)
- [Semantic reranking](https://www.elastic.co/docs/solutions/search/ranking/semantic-reranking)
