---
title: Bucket and Metric Aggregations
description: Group and summarize data with terms, range, histogram and date_histogram buckets, metric aggregations, sub-aggregations, pipelines and composite paging.
---

Phase 3 moves from finding documents to answering real-world data questions: "how many products per brand?", "what is the average rating of in-stock laptops?", "which reviews mention battery life?". The goal of this phase is to **solve real-world data retrieval problems** using aggregations, nested and parent-child data models, and scripts.

## What is an aggregation?

An aggregation summarizes the documents that match a query. Elasticsearch runs aggregations in the same request as the search, over the same matching set, and returns the results in an `aggregations` section of the response.

There are three families:

| Family | What it produces | Examples |
| --- | --- | --- |
| **Bucket** | Groups of documents, each with a `doc_count` | `terms`, `range`, `histogram`, `date_histogram`, `filters`, `composite` |
| **Metric** | Numbers computed from field values | `avg`, `sum`, `min`, `max`, `stats`, `cardinality`, `percentiles` |
| **Pipeline** | Values computed from other aggregations' output | `avg_bucket`, `max_bucket`, `bucket_sort`, `derivative` |

Bucket aggregations can contain other aggregations, so you can build a tree: buckets inside buckets, with metrics at the leaves.

```mermaid
flowchart LR
  Q["Query: in_stock = true"] --> B1["terms: category"]
  B1 --> B2["terms: brand"]
  B1 --> M1["avg: price"]
  B2 --> M2["max: rating"]
```

Aggregations work on fields that have **doc values**: `keyword`, numeric, `date`, `boolean`, and similar types. A `text` field cannot be aggregated by default, which is one reason the `products` mapping keeps `name.raw` as a `keyword` sub-field.

## Aggregations only: `size: 0`

If you only need the summary and not the matching documents, set `"size": 0`. Elasticsearch still evaluates the query but skips fetching hits. This is faster and also allows the shard request cache to be used.

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "by_category": {
      "terms": { "field": "category" }
    }
  }
}
```

```json
{
  "aggregations": {
    "by_category": {
      "doc_count_error_upper_bound": 0,
      "sum_other_doc_count": 0,
      "buckets": [
        { "key": "laptops", "doc_count": 42 },
        { "key": "headphones", "doc_count": 31 },
        { "key": "monitors", "doc_count": 18 }
      ]
    }
  }
}
```

## Bucket aggregations

### `terms`

Groups documents by the unique values of a field. By default it returns the 10 buckets with the most documents. Use `size` to change that, and `order` to sort by key or by a sub-aggregation.

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "top_brands": {
      "terms": {
        "field": "brand",
        "size": 5,
        "order": { "_count": "desc" }
      }
    }
  }
}
```

### `range`

Puts numeric values into buckets you define. `from` is inclusive and `to` is exclusive.

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "price_bands": {
      "range": {
        "field": "price",
        "ranges": [
          { "key": "budget", "to": 100 },
          { "key": "mid", "from": 100, "to": 500 },
          { "key": "premium", "from": 500 }
        ]
      }
    }
  }
}
```

### `histogram`

Fixed-width numeric buckets. Use `min_doc_count: 0` to keep empty buckets, which is useful for charts.

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "price_histogram": {
      "histogram": { "field": "price", "interval": 250, "min_doc_count": 0 }
    }
  }
}
```

### `date_histogram`

Time buckets. Use `calendar_interval` for calendar-aware units (`day`, `week`, `month`, `quarter`, `year`), which handle months of different lengths and daylight saving time. Use `fixed_interval` for fixed durations such as `30m` or `12h`. The old `interval` parameter is no longer supported for date histograms.

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "products_per_month": {
      "date_histogram": {
        "field": "created_at",
        "calendar_interval": "month",
        "format": "yyyy-MM",
        "time_zone": "UTC"
      }
    }
  }
}
```

### `filters`

Each bucket is defined by its own query. Good for dashboards where categories are not values of a single field.

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "segments": {
      "filters": {
        "filters": {
          "highly_rated": { "range": { "rating": { "gte": 4.5 } } },
          "out_of_stock": { "term": { "in_stock": false } },
          "wireless": { "term": { "tags": "wireless" } }
        }
      }
    }
  }
}
```

A document can fall into more than one `filters` bucket.

## Metric aggregations

| Aggregation | Returns | Notes |
| --- | --- | --- |
| `avg`, `sum`, `min`, `max` | One number | `min`/`max` work on dates too |
| `value_count` | Number of values | Counts values, not documents |
| `stats` | count, min, max, avg, sum | `extended_stats` adds variance and std deviation |
| `cardinality` | Approximate distinct count | HyperLogLog++; tune with `precision_threshold` |
| `percentiles` | Values at given percentiles | Approximate (TDigest) |

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "price_stats": { "stats": { "field": "price" } },
    "distinct_brands": {
      "cardinality": { "field": "brand", "precision_threshold": 1000 }
    },
    "price_percentiles": {
      "percentiles": { "field": "price", "percents": [50, 90, 99] }
    }
  }
}
```

`cardinality` and `percentiles` are **approximate**. They trade a small error for bounded memory, which is what makes them usable across billions of documents. Below `precision_threshold`, cardinality counts are expected to be close to exact.

## Sub-aggregations

Put an `aggs` block inside a bucket aggregation to compute something per bucket. This example returns the average price and the best rating per category, ordered by average price.

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "by_category": {
      "terms": {
        "field": "category",
        "order": { "avg_price": "desc" }
      },
      "aggs": {
        "avg_price": { "avg": { "field": "price" } },
        "best_rating": { "max": { "field": "rating" } },
        "top_brands": { "terms": { "field": "brand", "size": 3 } }
      }
    }
  }
}
```

Deeply nested `terms` aggregations multiply bucket counts quickly. Elasticsearch caps the total number of buckets in a response with the cluster setting `search.max_buckets`.

## How the query scopes aggregations

Aggregations run on the documents that match the `query`. To compute an aggregation over a subset, wrap it in a `filter` bucket. To show facet counts that ignore the user's current selection, apply the selection with `post_filter`, which filters hits **after** aggregations are computed.

```http
GET /products/_search
{
  "query": { "match": { "description": "noise cancelling" } },
  "aggs": {
    "brands": { "terms": { "field": "brand" } },
    "in_stock_only": {
      "filter": { "term": { "in_stock": true } },
      "aggs": { "avg_price": { "avg": { "field": "price" } } }
    }
  },
  "post_filter": { "term": { "brand": "Sonora" } }
}
```

Here the hits contain only Sonora products, but the `brands` facet still shows counts for every brand that matches "noise cancelling".

## Pipeline aggregations

Pipeline aggregations read the output of other aggregations through `buckets_path`.

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "per_month": {
      "date_histogram": { "field": "created_at", "calendar_interval": "month" },
      "aggs": {
        "avg_price": { "avg": { "field": "price" } }
      }
    },
    "avg_monthly_price": {
      "avg_bucket": { "buckets_path": "per_month>avg_price" }
    }
  }
}
```

`bucket_sort` sorts or truncates the parent's buckets after they are computed. You can use it to page through a small set of buckets, or to keep only the top N by a metric.

## Terms accuracy: why counts can be approximate

A `terms` aggregation is computed on every shard first. Each shard returns its local top `shard_size` terms, and the coordinating node merges them. A term that is popular overall but just outside one shard's local top list can be undercounted or missing.

```mermaid
flowchart TB
  C["Coordinating node: merge and keep top size"] 
  S1["Shard 1: local top shard_size"] --> C
  S2["Shard 2: local top shard_size"] --> C
  S3["Shard 3: local top shard_size"] --> C
```

- `shard_size` defaults to a value larger than `size` (`size * 1.5 + 10`). Raising it improves accuracy at the cost of memory and network.
- The response's `doc_count_error_upper_bound` reports the worst-case error. Set `show_term_doc_count_error: true` to get it per bucket.
- With a single shard, or when sorting by `_key`, counts are exact.

## Paging through all buckets: `composite`

`terms` with a huge `size` is expensive and cannot be paged. To iterate over **every** combination of values, for example to export per-brand-per-category stats, use `composite`. It returns a page of buckets and an `after_key`, which you pass back as `after` to get the next page.

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "brand_category": {
      "composite": {
        "size": 100,
        "sources": [
          { "brand": { "terms": { "field": "brand" } } },
          { "category": { "terms": { "field": "category" } } }
        ]
      },
      "aggs": {
        "avg_price": { "avg": { "field": "price" } }
      }
    }
  }
}
```

```json
{
  "aggregations": {
    "brand_category": {
      "after_key": { "brand": "Sonora", "category": "monitors" },
      "buckets": [
        { "key": { "brand": "Sonora", "category": "headphones" }, "doc_count": 7, "avg_price": { "value": 129.5 } },
        { "key": { "brand": "Sonora", "category": "monitors" }, "doc_count": 3, "avg_price": { "value": 349.0 } }
      ]
    }
  }
}
```

Next page:

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "brand_category": {
      "composite": {
        "size": 100,
        "sources": [
          { "brand": { "terms": { "field": "brand" } } },
          { "category": { "terms": { "field": "category" } } }
        ],
        "after": { "brand": "Sonora", "category": "monitors" }
      }
    }
  }
}
```

Composite buckets are ordered by their keys, not by count. If you need the most popular terms, use `terms`.

## Key takeaways

- Bucket aggregations group documents, metric aggregations compute numbers, and pipeline aggregations combine other aggregations' results.
- Use `size: 0` when you only need aggregations, and aggregate on `keyword`, numeric or date fields.
- Use `calendar_interval` for calendar-aware time buckets and `fixed_interval` for fixed durations.
- `cardinality`, `percentiles` and multi-shard `terms` counts are approximate by design.
- Use `post_filter` for facets that ignore the current selection, and `composite` to page through every bucket.

**Next:** [Nested documents](../13-nested-documents/).

## Official documentation

- [Aggregations](https://www.elastic.co/docs/explore-analyze/query-filter/aggregations)
- [Terms aggregation](https://www.elastic.co/docs/reference/aggregations/search-aggregations-bucket-terms-aggregation)
- [Date histogram aggregation](https://www.elastic.co/docs/reference/aggregations/search-aggregations-bucket-datehistogram-aggregation)
- [Composite aggregation](https://www.elastic.co/docs/reference/aggregations/search-aggregations-bucket-composite-aggregation)
