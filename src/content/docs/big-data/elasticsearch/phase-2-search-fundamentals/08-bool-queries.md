---
title: "Bool Queries: must, should, filter and must_not"
description: Combine leaf queries into real-world searches with the bool query, and control how each clause affects matching and scoring.
---

Real searches are rarely a single condition. A shopper types "wireless headphones", wants only in-stock items under $200, prefers well-rated products, and never wants refurbished stock. The `bool` query is how you express that.

## The four clauses

A `bool` query combines other queries using four clause types:

| Clause | Must match? | Contributes to `_score`? | Context |
| --- | --- | --- | --- |
| `must` | Yes | Yes | Query |
| `should` | Depends (see below) | Yes | Query |
| `filter` | Yes | No | Filter |
| `must_not` | Must **not** match | No | Filter |

Each clause takes a single query or an array of queries.

```mermaid
flowchart TD
  D["All documents"] --> F["filter + must_not<br/>(yes/no, cacheable)"]
  F --> M["must<br/>(required, scored)"]
  M --> S["should<br/>(optional, adds score)"]
  S --> R["Ranked results"]
```

This diagram describes the logic, not the execution order. Elasticsearch and Lucene decide internally how to run the clauses efficiently.

## must: required and scored

Every `must` clause has to match, and each one adds to the relevance score.

```http
GET /products/_search
{
  "query": {
    "bool": {
      "must": [
        { "match": { "name": "headphones" } },
        { "match": { "description": "wireless" } }
      ]
    }
  }
}
```

## filter: required but not scored

`filter` clauses must match too, but they do not change the score. Because scoring is skipped, filters are cheaper, and frequently used filters can be cached.

```http
GET /products/_search
{
  "query": {
    "bool": {
      "must": [
        { "match": { "name": "headphones" } }
      ],
      "filter": [
        { "term": { "in_stock": true } },
        { "range": { "price": { "lte": 200 } } }
      ]
    }
  }
}
```

Moving `in_stock` and `price` into `filter` returns the same documents as putting them in `must`, but the ranking now depends only on how well the text matches. That is usually what you want: being in stock should not make a product more relevant.

## must_not: exclusions

`must_not` removes documents that match any of its clauses. Like `filter`, it runs in filter context and does not score.

```http
GET /products/_search
{
  "query": {
    "bool": {
      "must": [
        { "match": { "name": "laptop" } }
      ],
      "must_not": [
        { "term": { "tags": "refurbished" } }
      ]
    }
  }
}
```

## should: optional boosts

`should` clauses express preferences. Matching a `should` clause adds to the score, so matching documents rank higher.

Whether `should` clauses are *required* depends on the rest of the query:

- If the `bool` has **no** `must` or `filter` clauses, at least one `should` clause must match.
- If the `bool` **has** a `must` or `filter` clause, `should` clauses are optional by default and only influence ranking.

```http
GET /products/_search
{
  "query": {
    "bool": {
      "must": [
        { "match": { "name": "headphones" } }
      ],
      "should": [
        { "term": { "brand": "Sonora" } },
        { "range": { "rating": { "gte": 4.5 } } }
      ]
    }
  }
}
```

Here every result must match "headphones". Sonora products and highly rated products rank higher, but other headphones still appear.

## minimum_should_match

`minimum_should_match` sets how many `should` clauses must match. It accepts an integer (`2`), a negative integer (`-1`, meaning "all but one"), or a percentage (`"75%"`).

```http
GET /products/_search
{
  "query": {
    "bool": {
      "should": [
        { "term": { "tags": "wireless" } },
        { "term": { "tags": "bluetooth" } },
        { "term": { "tags": "noise-cancelling" } },
        { "term": { "tags": "foldable" } }
      ],
      "minimum_should_match": 2
    }
  }
}
```

This returns products with at least two of the four tags. Products with more matching tags score higher.

## Nesting bool queries

A `bool` clause can contain another `bool`. Use nesting to express a mix of AND and OR logic, for example "(brand is Sonora OR brand is Pulse) AND in stock":

```http
GET /products/_search
{
  "query": {
    "bool": {
      "filter": [
        { "term": { "in_stock": true } },
        {
          "bool": {
            "should": [
              { "term": { "brand": "Sonora" } },
              { "term": { "brand": "Pulse" } }
            ]
          }
        }
      ]
    }
  }
}
```

The inner `bool` has only `should` clauses, so at least one must match. For a simple OR over exact values on a single field, a `terms` query is shorter: `{ "terms": { "brand": ["Sonora", "Pulse"] } }`.

## Scoring of filter-only queries

If a query has only `filter` and `must_not` clauses, nothing is scored and every hit gets the same score (`0`). If you want a constant, non-zero score instead, wrap the filter in `constant_score`:

```http
GET /products/_search
{
  "query": {
    "constant_score": {
      "filter": { "term": { "category": "keyboards" } },
      "boost": 1.0
    }
  }
}
```

## A realistic product search

Putting it all together:

```http
GET /products/_search
{
  "query": {
    "bool": {
      "must": [
        {
          "match": {
            "name": {
              "query": "wireless headphones",
              "operator": "and"
            }
          }
        }
      ],
      "filter": [
        { "term": { "in_stock": true } },
        { "terms": { "category": ["headphones", "earbuds"] } },
        { "range": { "price": { "gte": 30, "lte": 200 } } }
      ],
      "must_not": [
        { "term": { "tags": "refurbished" } }
      ],
      "should": [
        { "match_phrase": { "description": "noise cancelling" } },
        { "range": { "rating": { "gte": 4.5 } } },
        { "range": { "created_at": { "gte": "now-90d/d" } } }
      ]
    }
  }
}
```

How to read it:

1. **must:** the user's text must match.
2. **filter:** apply the facets the user picked: in stock, category, and price band.
3. **must_not:** apply a business rule that hides refurbished stock.
4. **should:** rank by preference: a phrase match, high ratings, and new arrivals.

## Named queries for debugging

To see which clauses matched each hit, give clauses a `_name`. Matching names are returned in `matched_queries`:

```http
GET /products/_search
{
  "query": {
    "bool": {
      "must": [ { "match": { "name": { "query": "headphones", "_name": "name_match" } } } ],
      "should": [ { "range": { "rating": { "gte": 4.5, "_name": "high_rating" } } } ]
    }
  }
}
```

```json
{
  "_id": "1",
  "_score": 2.87,
  "matched_queries": ["name_match", "high_rating"]
}
```

## Common mistakes

- **Putting structured constraints in `must`.** It works, but scores on attributes that should only filter. Use `filter`.
- **Expecting `should` to be required.** It is optional once a `must` or `filter` is present. Set `minimum_should_match` if you need it.
- **Deeply nested bools for simple OR logic.** Prefer `terms` for many exact values on one field.

## Key takeaways

- `must` and `should` score; `filter` and `must_not` only include or exclude.
- Put user text in `must` and structured facets in `filter`.
- `should` is required only when there is no `must` or `filter`, unless `minimum_should_match` says otherwise.
- Nest `bool` queries to mix AND and OR logic.
- Use `_name` and `matched_queries` to debug complex queries.

**Next:** [Multi-match queries](../09-multi-match-queries/).

## Official documentation

- [Boolean query](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-bool-query)
- [minimum_should_match parameter](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-minimum-should-match)
- [Query and filter context](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-filter-context)
