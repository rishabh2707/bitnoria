---
title: Nested Queries
description: Query, score, aggregate and sort nested fields with the nested query, inner_hits, nested and reverse_nested aggregations, and nested sort.
---

[Nested documents](../13-nested-documents/) store each review as a hidden document. Normal queries only see root documents, so every search, aggregation and sort on a nested field must say **which nested path** it targets. This lesson uses the `products-with-reviews` index from that lesson.

## Sample data

```http
POST /products-with-reviews/_bulk
{ "index": { "_id": "1" } }
{ "sku": "HP-100", "name": "Sonora Wireless Headphones", "brand": "Sonora", "category": "headphones", "price": 129.0, "in_stock": true, "reviews": [ { "author": "alice", "rating": 5, "comment": "Great sound and battery life", "created_at": "2026-11-02" }, { "author": "bob", "rating": 1, "comment": "Battery died in a week", "created_at": "2026-11-20" } ] }
{ "index": { "_id": "2" } }
{ "sku": "HP-200", "name": "Zenith Studio Headphones", "brand": "zenith", "category": "headphones", "price": 249.0, "in_stock": true, "reviews": [ { "author": "carol", "rating": 4, "comment": "Comfortable, battery lasts all day", "created_at": "2026-10-15" } ] }
{ "index": { "_id": "3" } }
{ "sku": "MN-300", "name": "Sonora 27 inch Monitor", "brand": "Sonora", "category": "monitors", "price": 329.0, "in_stock": false, "reviews": [ { "author": "alice", "rating": 2, "comment": "Dead pixels on arrival", "created_at": "2026-09-30" } ] }
```

## The `nested` query

A `nested` query runs its inner query against the hidden documents at `path`. A root document matches if **at least one** nested object matches the whole inner query.

```http
GET /products-with-reviews/_search
{
  "query": {
    "nested": {
      "path": "reviews",
      "query": {
        "bool": {
          "must": [
            { "match": { "reviews.comment": "battery" } }
          ],
          "filter": [
            { "range": { "reviews.rating": { "gte": 4 } } }
          ]
        }
      }
    }
  }
}
```

This returns HP-100 (Alice's review) and HP-200 (Carol's). It does not match on Bob's review: it mentions battery but has a rating of 1.

Field names inside the inner query use the **full path** (`reviews.comment`, not `comment`).

```mermaid
flowchart LR
  Q["nested query, path: reviews"] --> H["Match hidden review docs"]
  H --> J["Join to parent block"]
  J --> R["Return root product docs"]
```

## `score_mode`: from review scores to product scores

When several reviews of a product match, `score_mode` decides the product's score:

| `score_mode` | Product score |
| --- | --- |
| `avg` (default) | Average of matching review scores |
| `max` | Best matching review |
| `min` | Worst matching review |
| `sum` | Sum, so more matching reviews give a higher score |
| `none` | No score contribution (constant) |

```http
GET /products-with-reviews/_search
{
  "query": {
    "nested": {
      "path": "reviews",
      "score_mode": "sum",
      "query": { "match": { "reviews.comment": "battery" } }
    }
  }
}
```

## `inner_hits`: which review matched?

By default you get the whole product back with **all** its reviews. `inner_hits` also returns the specific nested objects that matched, with their scores and positions.

```http
GET /products-with-reviews/_search
{
  "_source": ["sku", "name"],
  "query": {
    "nested": {
      "path": "reviews",
      "query": { "match": { "reviews.comment": "battery" } },
      "inner_hits": {
        "size": 2,
        "_source": ["reviews.author", "reviews.rating", "reviews.comment"],
        "sort": [{ "reviews.rating": "desc" }]
      }
    }
  }
}
```

```json
{
  "hits": {
    "hits": [
      {
        "_id": "1",
        "_source": { "sku": "HP-100", "name": "Sonora Wireless Headphones" },
        "inner_hits": {
          "reviews": {
            "hits": {
              "total": { "value": 2, "relation": "eq" },
              "hits": [
                {
                  "_nested": { "field": "reviews", "offset": 0 },
                  "_source": { "author": "alice", "rating": 5, "comment": "Great sound and battery life" }
                },
                {
                  "_nested": { "field": "reviews", "offset": 1 },
                  "_source": { "author": "bob", "rating": 1, "comment": "Battery died in a week" }
                }
              ]
            }
          }
        }
      }
    ]
  }
}
```

`_nested.offset` is the index of the object in the original array. Use `inner_hits` to highlight the matching review in your UI.

## Combining nested and root conditions

A `nested` query is just another clause, so you can mix it with root-level conditions in a `bool`. "In-stock Sonora products that have a review by Alice with rating 4 or more":

```http
GET /products-with-reviews/_search
{
  "query": {
    "bool": {
      "filter": [
        { "term": { "brand": "Sonora" } },
        { "term": { "in_stock": true } },
        {
          "nested": {
            "path": "reviews",
            "query": {
              "bool": {
                "filter": [
                  { "term": { "reviews.author": "alice" } },
                  { "range": { "reviews.rating": { "gte": 4 } } }
                ]
              }
            }
          }
        }
      ]
    }
  }
}
```

Be careful about where conditions go:

- **Inside one `nested` clause**: all conditions must hold for the **same** review.
- **In two separate `nested` clauses**: each condition can be satisfied by a **different** review.

"Products with any 5-star review **and** any 1-star review" needs two separate clauses:

```http
GET /products-with-reviews/_search
{
  "query": {
    "bool": {
      "filter": [
        { "nested": { "path": "reviews", "query": { "term": { "reviews.rating": 5 } } } },
        { "nested": { "path": "reviews", "query": { "term": { "reviews.rating": 1 } } } }
      ]
    }
  }
}
```

### Negation

"Products with no review below 3 stars" puts the `nested` query in `must_not`:

```http
GET /products-with-reviews/_search
{
  "query": {
    "bool": {
      "must_not": [
        {
          "nested": {
            "path": "reviews",
            "query": { "range": { "reviews.rating": { "lt": 3 } } }
          }
        }
      ]
    }
  }
}
```

Putting `must_not` *inside* the nested query means something different: "has at least one review that is not below 3 stars".

## Aggregating nested fields

Aggregations also need to step into the nested context. A `nested` aggregation switches to the review documents. A `reverse_nested` aggregation steps back to the root products.

```http
GET /products-with-reviews/_search
{
  "size": 0,
  "aggs": {
    "reviews": {
      "nested": { "path": "reviews" },
      "aggs": {
        "rating_distribution": {
          "terms": { "field": "reviews.rating", "order": { "_key": "desc" } },
          "aggs": {
            "products": {
              "reverse_nested": {},
              "aggs": {
                "brands": { "terms": { "field": "brand" } }
              }
            }
          }
        },
        "avg_review_rating": { "avg": { "field": "reviews.rating" } }
      }
    }
  }
}
```

This returns the number of **reviews** per star rating and, for each rating, the **products** (and their brands) that received it.

```mermaid
flowchart TB
  Root["Root context: products"] -->|"nested: reviews"| N["Review context"]
  N --> T["terms: reviews.rating"]
  T -->|"reverse_nested"| Back["Root context: products"]
  Back --> B["terms: brand"]
```

To aggregate only over some reviews, put a `filter` aggregation inside the `nested` one, for example only reviews from 2026.

## Sorting by a nested field

Sort products by the **highest** rating any review gave them, considering only reviews that mention battery:

```http
GET /products-with-reviews/_search
{
  "query": { "match_all": {} },
  "sort": [
    {
      "reviews.rating": {
        "order": "desc",
        "mode": "max",
        "nested": {
          "path": "reviews",
          "filter": { "match": { "reviews.comment": "battery" } }
        }
      }
    }
  ]
}
```

- `mode` (`min`, `max`, `avg`, `sum`, `median`) reduces many review values to one sort value per product.
- `nested.filter` limits which reviews count. Without it, all reviews are considered.
- Products with no matching review sort last by default. Change that with `missing`.

## Key takeaways

- Nested fields can only be reached through `nested` queries, `nested` aggregations and nested sort options.
- All conditions inside one `nested` query must match the same object. Use separate `nested` clauses for "any object A and any object B".
- `score_mode` turns nested object scores into a root score, and `inner_hits` shows which objects matched.
- Use `nested` and `reverse_nested` aggregations to move between the object and root contexts.
- Nested sort needs a `path`, a `mode`, and usually a `filter`.

**Next:** [Scripts and runtime fields](../16-scripts-and-runtime-fields/).

## Official documentation

- [Nested query](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-nested-query)
- [Retrieve inner hits](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/retrieve-inner-hits)
- [Nested aggregation](https://www.elastic.co/docs/reference/aggregations/search-aggregations-bucket-nested-aggregation)
- [Reverse nested aggregation](https://www.elastic.co/docs/reference/aggregations/search-aggregations-bucket-reverse-nested-aggregation)
