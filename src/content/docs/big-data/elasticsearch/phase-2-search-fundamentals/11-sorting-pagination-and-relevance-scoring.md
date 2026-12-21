---
title: Sorting, Pagination and Relevance Scoring (BM25)
description: Sort results by fields or score, paginate efficiently with search_after and point in time, and understand how BM25 calculates relevance.
---

Finding matching documents is only half of search. You also have to put them in the right order and return them page by page. This lesson covers sorting, pagination, and the BM25 algorithm behind `_score`.

## Default ordering: _score

Without a `sort`, hits are returned by `_score`, highest first. The score comes from query-context clauses (`must`, `should`, top-level `match`, …). Filter-context clauses do not contribute.

## Sorting by fields

Use `sort` to order by one or more fields:

```http
GET /products/_search
{
  "query": {
    "bool": {
      "filter": [ { "term": { "category": "headphones" } } ]
    }
  },
  "sort": [
    { "price": { "order": "asc" } },
    { "rating": { "order": "desc" } }
  ]
}
```

Later sort keys break ties in earlier ones. Each hit includes its `sort` values:

```json
{
  "_id": "3",
  "_score": null,
  "_source": { "name": "Studio Headphones", "price": 79.0, "rating": 4.6 },
  "sort": [79.0, 4.6]
}
```

### Which fields can you sort on?

Sorting reads per-document values from **doc values**, a columnar on-disk structure. Doc values are enabled by default for `keyword`, numeric, `date`, and `boolean` fields.

`text` fields do not have doc values and cannot be sorted by default. Sort on a `keyword` subfield instead:

```http
GET /products/_search
{
  "sort": [ { "name.raw": "asc" } ]
}
```

### Mixing _score and fields

Sort by relevance first, then by a field as a tiebreaker:

```http
GET /products/_search
{
  "query": { "match": { "name": "wireless headphones" } },
  "sort": [
    "_score",
    { "rating": "desc" }
  ]
}
```

When you sort only by fields, Elasticsearch does not compute scores (`_score` is `null`). Set `"track_scores": true` if you still need them.

### Missing values and multi-valued fields

- `missing` controls where documents without the field go: `"_last"` (the default), `"_first"`, or a custom value.
- `mode` controls which value a multi-valued field sorts by: `min`, `max`, `sum`, `avg`, or `median`.

```http
GET /products/_search
{
  "sort": [
    { "rating": { "order": "desc", "missing": "_last" } }
  ]
}
```

## Pagination with from and size

The simplest pagination uses `from` (offset) and `size` (page size):

```http
GET /products/_search
{
  "from": 20,
  "size": 10,
  "query": { "match": { "description": "wireless" } }
}
```

This works well for the first few pages, but it gets expensive deep in the results. To return hits 10,000–10,010, **every shard** must find its own top 10,010 hits, and the coordinating node must merge and sort all of them, only to throw most of them away.

```mermaid
flowchart LR
  C["Coordinating node<br/>from=10000, size=10"] --> S1["Shard 1: top 10,010"]
  C --> S2["Shard 2: top 10,010"]
  C --> S3["Shard 3: top 10,010"]
  S1 --> M["Merge 30,030 → keep 10"]
  S2 --> M
  S3 --> M
```

For this reason, `from + size` cannot exceed the `index.max_result_window` index setting, which defaults to **10,000**. Raising the limit is possible but rarely the right fix.

## Deep pagination: search_after with a point in time

For deep or "load more" pagination, use **`search_after`**. Instead of an offset, you pass the sort values of the last hit you received, and Elasticsearch continues from there. Each page then costs about the same as the first.

To keep pages consistent while documents are being indexed or deleted, combine it with a **point in time (PIT)**, which preserves a view of the index as it was when the PIT was opened.

### Step 1: Open a point in time

```http
POST /products/_pit?keep_alive=1m
```

```json
{
  "id": "46ToAwMDaWR5BXV1aWQy..."
}
```

### Step 2: Request the first page

When using a PIT, do **not** put the index name in the path: the PIT already identifies it.

```http
GET /_search
{
  "size": 10,
  "query": { "match": { "description": "wireless" } },
  "pit": {
    "id": "46ToAwMDaWR5BXV1aWQy...",
    "keep_alive": "1m"
  },
  "sort": [
    { "price": "asc" }
  ]
}
```

With a PIT, Elasticsearch automatically adds an implicit tiebreaker on `_shard_doc`, so sort values are unique. The last hit's `sort` array therefore has an extra value:

```json
{
  "_id": "8",
  "sort": [149.0, 27]
}
```

### Step 3: Request the next page

Pass the last hit's `sort` values in `search_after`. Use the `pit.id` from the latest response, because it can change between requests.

```http
GET /_search
{
  "size": 10,
  "query": { "match": { "description": "wireless" } },
  "pit": {
    "id": "46ToAwMDaWR5BXV1aWQy...",
    "keep_alive": "1m"
  },
  "sort": [
    { "price": "asc" }
  ],
  "search_after": [149.0, 27]
}
```

### Step 4: Close the point in time

A PIT keeps resources (such as old segments) alive until it expires. Close it when you are done:

```http
DELETE /_pit
{
  "id": "46ToAwMDaWR5BXV1aWQy..."
}
```

### Which method to use?

| Method | Use for | Notes |
| --- | --- | --- |
| `from` / `size` | Normal UI pages, the first few pages | Limited by `index.max_result_window` |
| `search_after` + PIT | Deep pagination, infinite scroll, exporting all results | Cannot jump to an arbitrary page number |
| `scroll` | Legacy | No longer recommended for deep pagination; use `search_after` with a PIT |

## Relevance scoring with BM25

By default, Elasticsearch scores text using **BM25** (Okapi Best Match 25). For each query term, BM25 combines three ideas:

1. **Term frequency (TF):** the more often a term appears in a field, the more relevant the document. The effect **saturates**: the tenth occurrence adds much less than the second.
2. **Inverse document frequency (IDF):** rare terms matter more. "noise-cancelling" says more about a document than "headphones" if most products are headphones.
3. **Field-length normalization:** a match in a short field (a title) counts for more than the same match in a long description.

The score for one term in one field is roughly:

```
           IDF × tf × (k1 + 1)
score = ─────────────────────────────────────
         tf + k1 × (1 − b + b × fieldLen / avgFieldLen)

IDF = ln(1 + (N − n + 0.5) / (n + 0.5))
```

Here `N` is the number of documents with the field, and `n` is the number containing the term. A document's score is the sum of the scores of its matching terms, adjusted by boosts and the query structure. In `explain` output, the constant `(k1 + 1)` factor typically appears folded into the `boost` value (2.2 with the defaults).

| Parameter | Default | Effect |
| --- | --- | --- |
| `k1` | `1.2` | How quickly term frequency saturates. Higher means repeated terms keep adding score for longer. |
| `b` | `0.75` | How strongly field length normalizes the score. `0` disables it; `1` applies it fully. |

You can tune these per field with a custom similarity, though the defaults work well for most text:

```http
PUT /articles
{
  "settings": {
    "index": {
      "similarity": {
        "short_title_bm25": { "type": "BM25", "k1": 1.2, "b": 0.3 }
      }
    }
  },
  "mappings": {
    "properties": {
      "title": { "type": "text", "similarity": "short_title_bm25" }
    }
  }
}
```

### Scores are calculated per shard

By default, term statistics such as IDF come from **each shard's own data**. On small indices or unevenly distributed data, the same document can score slightly differently depending on its shard. That is rarely a problem in production-sized indices. For testing, you can use `"search_type": "dfs_query_then_fetch"`, which gathers global term statistics first, at extra cost.

## Understanding a score with explain

To see exactly how a score was computed, add `"explain": true` to a search, or use the explain API for a single document:

```http
GET /products/_explain/1
{
  "query": { "match": { "name": "headphones" } }
}
```

```json
{
  "matched": true,
  "explanation": {
    "value": 1.38,
    "description": "weight(name:headphones in 0) [PerFieldSimilarity], result of:",
    "details": [
      { "value": 2.2, "description": "boost" },
      { "value": 0.98, "description": "idf, computed as log(1 + (N - n + 0.5) / (n + 0.5)) from:" },
      { "value": 0.64, "description": "tf, computed as freq / (freq + k1 * (1 - b + b * dl / avgdl)) from:" }
    ]
  }
}
```

The numbers above are illustrative. Explain output is verbose, so use it for debugging rather than in production queries.

## Influencing scores

### function_score

`function_score` changes scores using document values or other functions. A common pattern is to blend text relevance with popularity or freshness:

```http
GET /products/_search
{
  "query": {
    "function_score": {
      "query": { "match": { "name": "headphones" } },
      "functions": [
        {
          "field_value_factor": {
            "field": "rating",
            "modifier": "log1p",
            "missing": 1
          }
        },
        {
          "gauss": {
            "created_at": {
              "origin": "now",
              "scale": "60d",
              "decay": 0.5
            }
          }
        }
      ],
      "score_mode": "sum",
      "boost_mode": "multiply"
    }
  }
}
```

- `field_value_factor` boosts highly rated products. `log1p` dampens the effect so a few rating points don't overwhelm text relevance.
- `gauss` is a decay function: products created recently score higher, and a product 60 days old gets half the boost.
- `score_mode` combines the functions; `boost_mode` combines the result with the query score.

### boosting

The `boosting` query demotes documents rather than excluding them:

```http
GET /products/_search
{
  "query": {
    "boosting": {
      "positive": { "match": { "name": "laptop" } },
      "negative": { "term": { "tags": "refurbished" } },
      "negative_boost": 0.3
    }
  }
}
```

Refurbished laptops still appear, but their score is multiplied by `0.3`. Compare this with `must_not`, which removes them completely.

## Key takeaways

- Results sort by `_score` by default; use `sort` for fields, and `keyword` subfields for text.
- `from` / `size` is fine for shallow pages but is capped by `index.max_result_window` (default 10,000).
- Use `search_after` with a point in time for deep pagination; `scroll` is legacy for this use.
- BM25 combines saturating term frequency, inverse document frequency, and field-length normalization (`k1` = 1.2, `b` = 0.75).
- Use `explain` to debug scores, and `function_score` or `boosting` to shape them.

**Next:** [Bucket and metric aggregations](../../phase-3-advanced-querying/12-bucket-and-metric-aggregations/).

## Official documentation

- [Sort search results](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/sort-search-results)
- [Paginate search results](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/paginate-search-results)
- [Similarity settings](https://www.elastic.co/docs/reference/elasticsearch/index-settings/similarity)
- [Function score query](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-function-score-query)
