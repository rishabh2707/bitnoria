---
title: Text vs Keyword Fields
description: Learn the difference between analyzed text fields and exact-value keyword fields, and how to choose between them.
---

String data in Elasticsearch is almost always mapped as either `text` or `keyword`. Choosing the right one decides whether a query matches, whether you can sort and aggregate, and how much disk the field uses.

## The core difference

| | `text` | `keyword` |
| --- | --- | --- |
| Analyzed? | Yes, split into terms by an analyzer | No, the whole value is one term |
| Good for | Full-text search on prose | Exact matching, filters, facets |
| Typical queries | `match`, `match_phrase`, `multi_match` | `term`, `terms`, `prefix`, `wildcard` |
| Sorting / aggregations | Not by default | Yes, via doc values |
| Relevance scoring | Meaningful | Usually used in filter context |
| Examples | Product name, description, review comment | SKU, brand, category, status, email, tag |

Given the value `"Wireless Noise Cancelling Headphones"`:

```mermaid
flowchart LR
    V["'Wireless Noise Cancelling Headphones'"] -->|"text (standard analyzer)"| T["wireless | noise | cancelling | headphones"]
    V -->|"keyword"| K["'Wireless Noise Cancelling Headphones'"]
```

You can confirm this with `_analyze` and the `keyword` analyzer, which is effectively what a `keyword` field does:

```http
POST /_analyze
{
  "analyzer": "keyword",
  "text": "Wireless Noise Cancelling Headphones"
}
```

The result is a single token containing the whole string, unchanged.

## Querying each type

The examples below assume the `products` index from the previous lesson, with one document:

```http
PUT /products/_doc/1?refresh=true
{
  "sku": "HP-1001",
  "name": "Wireless Noise Cancelling Headphones",
  "brand": "Sonora",
  "category": "audio",
  "price": 199.99,
  "in_stock": true
}
```

### Full-text search on text

`match` analyzes the query string, so case and word order do not matter:

```http
GET /products/_search
{
  "query": { "match": { "name": "HEADPHONES wireless" } }
}
```

This finds the document.

### Exact search on keyword

`term` does **not** analyze its input. It looks for exactly that term:

```http
GET /products/_search
{
  "query": { "term": { "brand": "Sonora" } }
}
```

This matches. `"sonora"` would not, because the stored keyword term is `Sonora`.

### The classic mistake: term on a text field

```http
GET /products/_search
{
  "query": { "term": { "name": "Wireless Noise Cancelling Headphones" } }
}
```

This returns **no hits**. The `name` field was analyzed into lowercase single-word terms, and there is no term equal to the full mixed-case string. Use `match` on `name`, or `term` on the keyword multi-field `name.raw`:

```http
GET /products/_search
{
  "query": { "term": { "name.raw": "Wireless Noise Cancelling Headphones" } }
}
```

### Match on a keyword field

`match` on a `keyword` field also works, but it behaves like an exact match because keyword fields use no analyzer by default. `match` on `brand` with `"sonora"` still misses.

| Query | On `text` field | On `keyword` field |
| --- | --- | --- |
| `match` | Analyzed, full-text | Effectively exact |
| `term` | Usually misses (input not analyzed) | Exact |

## Sorting and aggregations

Sorting and aggregations read doc values, which `keyword` fields have and `text` fields do not:

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "brands": { "terms": { "field": "brand" } }
  }
}
```

Running the same aggregation on `name` returns an error explaining that text fields are not optimized for this, and suggests using a keyword field instead. You can enable `fielddata` on a `text` field to allow it, but this loads data onto the JVM heap and is almost always the wrong fix. Aggregate on a keyword multi-field instead:

```http
GET /products/_search
{
  "size": 0,
  "aggs": {
    "names": { "terms": { "field": "name.raw" } }
  }
}
```

## The multi-field pattern

When you need both behaviours, index the string twice:

```json
"name": {
  "type": "text",
  "fields": {
    "raw": { "type": "keyword", "ignore_above": 256 }
  }
}
```

- Search with `match` on `name`.
- Filter, sort and aggregate on `name.raw`.

`ignore_above` skips indexing keyword values longer than the limit, which protects against very long strings. The value is still kept in `_source`. Dynamic mapping creates this pattern automatically with the subfield name `keyword`; in this course we use `raw` to make the distinction explicit.

## Normalizers: case-insensitive keywords

Sometimes you want exact matching but without case sensitivity, for example for email addresses or brand filters. A **normalizer** is like an analyzer for keyword fields that always produces a single token:

```http
PUT /normalizer-demo
{
  "settings": {
    "analysis": {
      "normalizer": {
        "lowercase_normalizer": {
          "type": "custom",
          "filter": ["lowercase", "asciifolding"]
        }
      }
    }
  },
  "mappings": {
    "properties": {
      "email": { "type": "keyword", "normalizer": "lowercase_normalizer" }
    }
  }
}
```

With this mapping, `term` queries for `Alice@Example.com` and `alice@example.com` both match, because the normalizer is applied to the stored value and to `term` query input.

```http
DELETE /normalizer-demo
```

## Choosing a type

| If the field is… | Map as |
| --- | --- |
| Prose people search with words | `text` |
| An identifier, code, status or enum | `keyword` |
| Used for facets, sorting, or exact filters | `keyword` |
| Searched as words **and** used for sorting/facets | `text` with a `keyword` multi-field |
| Very high-cardinality free text you only display | `text` with `index: false`, or not mapped at all |
| Searched with leading wildcards on large data | `wildcard` field type |

Also note that numeric-looking identifiers such as SKUs, ZIP codes or order IDs are usually better as `keyword` than as numbers. You rarely run range queries on them, and `term` lookups on `keyword` are efficient.

## Key takeaways

- `text` is analyzed into terms for full-text search; `keyword` stores the whole value as one exact term.
- `match` analyzes its input; `term` does not. Using `term` on a `text` field is a common mistake.
- Sorting and aggregations need doc values, so use `keyword`, not `text`.
- Use a multi-field when you need both full-text search and exact operations on one string.
- Normalizers give keyword fields case-insensitive exact matching.

**Next:** [CRUD operations](../06-crud-operations/).

## Official documentation

- [Text type family](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/text)
- [Keyword type family](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/keyword)
- [Multi-fields](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/multi-fields)
- [Normalizers](https://www.elastic.co/docs/reference/text-analysis/normalizers)
