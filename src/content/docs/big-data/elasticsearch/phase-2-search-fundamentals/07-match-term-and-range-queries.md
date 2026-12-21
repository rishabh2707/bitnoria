---
title: Match, Term and Range Queries
description: Learn the three query families you will use most often, and when Elasticsearch scores results versus simply filtering them.
---

Phase 2 is about writing searches. By the end of it you should be comfortable combining full-text queries, exact-value filters, ranges, and sorting into the kind of complex query a real product search needs.

This lesson covers the three building blocks almost every search uses: `match` for full text, `term` for exact values, and `range` for intervals.

## Two families of queries

The Query DSL groups leaf queries into two broad families:

| Family | Examples | Analyzes the query string? | Typical fields |
| --- | --- | --- | --- |
| Full-text queries | `match`, `match_phrase`, `multi_match` | Yes, with the field's search analyzer | `text` |
| Term-level queries | `term`, `terms`, `range`, `exists`, `prefix` | No, the value is used as-is | `keyword`, numeric, date, boolean |

The distinction follows directly from the previous phase. A `text` field stores analyzed tokens in the inverted index, so the query must be analyzed the same way to match. A `keyword` field stores the whole value as a single term, so the query should be the exact value.

```mermaid
flowchart LR
  Q["Query string: 'Wireless Headphones'"] --> M{"Query type"}
  M -->|match| A["Analyze → wireless, headphones"]
  M -->|term| T["Use as-is → 'Wireless Headphones'"]
  A --> I[("Inverted index")]
  T --> I
```

## The `match` query

`match` is the standard full-text query. Elasticsearch analyzes the input, then searches for documents that contain the resulting tokens.

```http
GET /products/_search
{
  "query": {
    "match": {
      "description": "wireless noise cancelling headphones"
    }
  }
}
```

By default the tokens are combined with `OR`: a document matching any token is a hit, and documents matching more tokens (or rarer tokens) score higher. To require every token, set `operator`:

```http
GET /products/_search
{
  "query": {
    "match": {
      "description": {
        "query": "wireless noise cancelling headphones",
        "operator": "and"
      }
    }
  }
}
```

A middle ground is `minimum_should_match`, for example `"75%"`, which requires most but not all tokens. You will see it again with `bool` queries.

`match` also supports `fuzziness` for typo tolerance:

```http
GET /products/_search
{
  "query": {
    "match": {
      "name": {
        "query": "hedphones",
        "fuzziness": "AUTO"
      }
    }
  }
}
```

`AUTO` allows edit distance based on term length: zero edits for very short terms, one for medium terms, and two for longer terms.

## The `match_phrase` query

`match_phrase` requires the tokens to appear in the same order and next to each other. It uses the position information stored in the inverted index.

```http
GET /products/_search
{
  "query": {
    "match_phrase": {
      "description": "noise cancelling"
    }
  }
}
```

Use `slop` to allow words to be a few positions apart, for example `"slop": 2`.

## The `term` and `terms` queries

`term` finds documents containing an exact term. It is the right choice for `keyword`, numeric, boolean, and date fields.

```http
GET /products/_search
{
  "query": {
    "term": {
      "brand": "Sonora"
    }
  }
}
```

`terms` matches any of several exact values, similar to SQL `IN`:

```http
GET /products/_search
{
  "query": {
    "terms": {
      "category": ["headphones", "speakers"]
    }
  }
}
```

### Pitfall: `term` on a `text` field

This is the most common beginner mistake:

```http
GET /products/_search
{
  "query": {
    "term": {
      "name": "Wireless Headphones"
    }
  }
}
```

It usually returns nothing. The `name` field is `text`, so at index time "Wireless Headphones" was stored as the tokens `wireless` and `headphones`. The `term` query looks for the single, un-analyzed term `Wireless Headphones`, which does not exist in the index.

Fix it in one of two ways:

- Use `match` against the `text` field when you want full-text behavior.
- Use `term` against the `keyword` subfield (`name.raw`) when you want an exact, case-sensitive match on the whole value.

```http
GET /products/_search
{
  "query": {
    "term": {
      "name.raw": "Wireless Headphones"
    }
  }
}
```

## The `range` query

`range` matches values within bounds using `gt`, `gte`, `lt`, and `lte`.

```http
GET /products/_search
{
  "query": {
    "range": {
      "price": {
        "gte": 50,
        "lt": 200
      }
    }
  }
}
```

### Date ranges and date math

On `date` fields, `range` accepts date strings and **date math** expressions. `now` is the current time; you can add (`+`), subtract (`-`), and round down (`/`) by units such as `d` (day), `M` (month), and `y` (year).

```http
GET /products/_search
{
  "query": {
    "range": {
      "created_at": {
        "gte": "now-30d/d",
        "lt": "now/d"
      }
    }
  }
}
```

This finds products created in the last 30 full days, excluding today. You can also set an explicit `format` and `time_zone`:

```http
GET /products/_search
{
  "query": {
    "range": {
      "created_at": {
        "gte": "2026-01-01",
        "lt": "2026-07-01",
        "format": "yyyy-MM-dd",
        "time_zone": "+05:30"
      }
    }
  }
}
```

Rounding matters for caching. Elasticsearch cannot cache a filter containing a bare `now`, because its value changes every millisecond. Rounded expressions such as `now/d` stay the same for a whole day, so their results can be cached.

## Query context vs filter context

Every query clause runs in one of two contexts:

- **Query context** answers "how well does this document match?" It calculates a relevance `_score`.
- **Filter context** answers "does this document match: yes or no?" It does not calculate a score, and frequently used filters can be cached.

A leaf query such as `match` at the top level runs in query context. Clauses placed inside a `bool` query's `filter` (or `must_not`) run in filter context:

```http
GET /products/_search
{
  "query": {
    "bool": {
      "must": [
        { "match": { "description": "wireless headphones" } }
      ],
      "filter": [
        { "term": { "in_stock": true } },
        { "range": { "price": { "lte": 200 } } }
      ]
    }
  }
}
```

A good rule of thumb: put user-typed text in query context, and put structured constraints (brand, category, price, stock, dates) in filter context. The next lesson covers `bool` in depth.

A simplified response looks like this:

```json
{
  "hits": {
    "total": { "value": 3, "relation": "eq" },
    "max_score": 2.41,
    "hits": [
      {
        "_index": "products",
        "_id": "1",
        "_score": 2.41,
        "_source": {
          "name": "Wireless Headphones",
          "brand": "Sonora",
          "price": 129.99,
          "in_stock": true
        }
      }
    ]
  }
}
```

## Choosing the right query

| You want to… | Use |
| --- | --- |
| Search free text typed by a user | `match` |
| Match an exact phrase | `match_phrase` |
| Match an exact brand, SKU, status, or tag | `term` on a `keyword` field |
| Match one of several exact values | `terms` |
| Restrict prices, ratings, or dates | `range` |

## Key takeaways

- Full-text queries analyze the input; term-level queries do not.
- `match` defaults to `OR` between tokens; use `operator` or `minimum_should_match` to tighten it.
- Do not run `term` against `text` fields. Use `match`, or a `keyword` subfield.
- `range` supports date math; rounded expressions like `now/d` are cache-friendly.
- Query context scores documents; filter context only includes or excludes them.

**Next:** [Bool queries: must, should, filter and must_not](../08-bool-queries/).

## Official documentation

- [Full-text queries](https://www.elastic.co/docs/reference/query-languages/query-dsl/full-text-queries)
- [Term-level queries](https://www.elastic.co/docs/reference/query-languages/query-dsl/term-level-queries)
- [Range query](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-range-query)
- [Query and filter context](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-filter-context)
