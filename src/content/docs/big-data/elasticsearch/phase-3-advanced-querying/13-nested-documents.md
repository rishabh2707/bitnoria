---
title: Nested Documents
description: Understand why arrays of objects are flattened, how the nested field type keeps objects independent, and the costs and alternatives.
---

Real data is rarely flat. A product has many reviews, an order has many line items, a user has many addresses. Elasticsearch can store arrays of objects inside a document, but by default it **does not keep the fields of each object together**. This lesson explains why, and how the `nested` field type fixes it.

## The object array flattening problem

Create an index where `reviews` is a plain `object` (the default when you send JSON objects):

```http
PUT /products-flat-reviews
{
  "mappings": {
    "properties": {
      "sku": { "type": "keyword" },
      "name": { "type": "text" },
      "reviews": {
        "properties": {
          "author": { "type": "keyword" },
          "rating": { "type": "integer" },
          "comment": { "type": "text" }
        }
      }
    }
  }
}
```

```http
PUT /products-flat-reviews/_doc/1
{
  "sku": "HP-100",
  "name": "Sonora Wireless Headphones",
  "reviews": [
    { "author": "alice", "rating": 5, "comment": "Great sound" },
    { "author": "bob", "rating": 1, "comment": "Battery died in a week" }
  ]
}
```

Internally, Lucene has no concept of an inner object. Elasticsearch flattens the array into multi-value fields:

```json
{
  "sku": "HP-100",
  "reviews.author": ["alice", "bob"],
  "reviews.rating": [5, 1],
  "reviews.comment": ["great", "sound", "battery", "died", "in", "a", "week"]
}
```

The link between `alice` and `5` is gone. Now ask: "products where **alice** gave a **1-star** review":

```http
GET /products-flat-reviews/_search
{
  "query": {
    "bool": {
      "filter": [
        { "term": { "reviews.author": "alice" } },
        { "term": { "reviews.rating": 1 } }
      ]
    }
  }
}
```

This **matches** document 1, even though Alice gave 5 stars. Each condition matched a different review. This is called **cross-object matching**.

```mermaid
flowchart LR
  subgraph "Object type (flattened)"
    A["reviews.author: alice, bob"]
    R["reviews.rating: 5, 1"]
  end
  Q["author = alice AND rating = 1"] --> A
  Q --> R
  A --> M["Match (wrong)"]
  R --> M
```

## The `nested` field type

Mapping `reviews` as `nested` tells Elasticsearch to index each review as its own hidden document, so conditions can be evaluated **within one review**.

```http
PUT /products-with-reviews
{
  "mappings": {
    "properties": {
      "sku": { "type": "keyword" },
      "name": {
        "type": "text",
        "fields": { "raw": { "type": "keyword" } }
      },
      "brand": { "type": "keyword" },
      "category": { "type": "keyword" },
      "price": { "type": "float" },
      "in_stock": { "type": "boolean" },
      "reviews": {
        "type": "nested",
        "properties": {
          "author": { "type": "keyword" },
          "rating": { "type": "integer" },
          "comment": { "type": "text" },
          "created_at": { "type": "date" }
        }
      }
    }
  }
}
```

```http
PUT /products-with-reviews/_doc/1
{
  "sku": "HP-100",
  "name": "Sonora Wireless Headphones",
  "brand": "Sonora",
  "category": "headphones",
  "price": 129.0,
  "in_stock": true,
  "reviews": [
    { "author": "alice", "rating": 5, "comment": "Great sound", "created_at": "2026-11-02" },
    { "author": "bob", "rating": 1, "comment": "Battery died in a week", "created_at": "2026-11-20" }
  ]
}
```

Nested fields must be queried with a `nested` query, which is covered in [Nested queries](../15-nested-queries/):

```http
GET /products-with-reviews/_search
{
  "query": {
    "nested": {
      "path": "reviews",
      "query": {
        "bool": {
          "filter": [
            { "term": { "reviews.author": "alice" } },
            { "term": { "reviews.rating": 1 } }
          ]
        }
      }
    }
  }
}
```

This returns **no hits**, which is the correct answer.

## How nested documents are stored

Each nested object becomes a separate Lucene document, stored in the same block as its parent. The parent is written last in the block. This contiguous "block join" layout is what lets Elasticsearch move from a matching review to its product cheaply.

```mermaid
flowchart LR
  N1["Hidden doc: alice, 5, Great sound"] --> N2["Hidden doc: bob, 1, Battery died"] --> P["Root doc: HP-100 Sonora Wireless Headphones"]
```

Consequences of this layout:

- **Hidden documents count toward index size.** A product with 200 reviews is 201 Lucene documents. `_cat/indices` shows the Lucene count in `docs.count`, while `_count` returns only top-level documents.
- **The whole block is rewritten on any change.** Adding one review means reindexing the product and all its reviews, because Lucene documents are immutable and the block must stay contiguous.
- **Nested objects are always in the same shard as their parent**, so no routing is needed.
- **The `_source` is unchanged.** You still get back the original JSON with the `reviews` array.

## Limits that protect the cluster

Because nested objects multiply document counts, Elasticsearch enforces index-level limits:

| Setting | Default | Meaning |
| --- | --- | --- |
| `index.mapping.nested_fields.limit` | 50 | Maximum number of distinct `nested` mappings in an index |
| `index.mapping.nested_objects.limit` | 10000 | Maximum nested objects across all nested fields in one document |

Raising these is possible but usually a sign the data model should change. A product with tens of thousands of reviews will be slow to update and slow to query.

## Nested inside nested

`nested` fields can contain other `nested` fields, for example `orders.items`. Each level adds more hidden documents and more query complexity. Keep nesting shallow, ideally one level.

## When `nested` is the right tool

Use `nested` when **all** of these are true:

- You need to match several conditions against the **same** inner object.
- The number of inner objects per document is modest (tens or low hundreds).
- Inner objects change about as often as the parent, or rarely.

## Alternatives

| Approach | How it works | Good for |
| --- | --- | --- |
| **Object type (default)** | Flattened multi-value fields | Arrays where cross-object matching does not matter, such as a list of tags or single-object fields |
| **Denormalize** | Index one document per review, copying product fields into each | Many children, frequent child updates, review-centric search |
| **Pre-computed fields** | Store `review_count`, `avg_rating`, `has_one_star_review` on the product | Filters and sorts that only need summaries |
| **`flattened` type** | Maps a whole object as one field of keyword values | Objects with many unknown or dynamic keys, such as labels or metadata |
| **Join field** | Parent and child are separate documents on the same shard | Many children that are updated independently (next lesson) |

The `flattened` type is not a fix for cross-object matching: it also loses the association between values in different objects of an array. Its purpose is preventing a mapping explosion from arbitrary keys.

A common pattern is to combine approaches: keep `reviews` nested for the latest few reviews shown on a product page, plus pre-computed summary fields for filtering and sorting.

## Key takeaways

- Arrays of plain objects are flattened, so queries can match conditions across different objects.
- The `nested` type indexes each object as a hidden Lucene document next to its parent, keeping fields together.
- Nested documents increase index size and force the whole block to be reindexed on any change.
- `nested_fields.limit` and `nested_objects.limit` guard against runaway nesting.
- Consider denormalization, summary fields or a join field when inner objects are numerous or change often.

**Next:** [Parent-child relationships](../14-parent-child-relationships/).

## Official documentation

- [Nested field type](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/nested)
- [Mapping limit settings](https://www.elastic.co/docs/reference/elasticsearch/index-settings/mapping-limit)
- [Flattened field type](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/flattened)
