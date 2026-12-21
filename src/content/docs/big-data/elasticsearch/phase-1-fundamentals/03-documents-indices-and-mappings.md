---
title: Documents, Indices and Mappings
description: Learn how Elasticsearch models data as JSON documents in indices, and how mappings define field types.
---

Before writing queries, you need to know how Elasticsearch organizes data. Three concepts matter most: **documents**, **indices** and **mappings**.

## Documents

A document is a JSON object and the basic unit of data in Elasticsearch. Here is a product from the catalog used throughout this course:

```json
{
  "sku": "HP-1001",
  "name": "Wireless Noise Cancelling Headphones",
  "description": "Over-ear Bluetooth headphones with active noise cancellation and 30 hour battery life.",
  "brand": "Sonora",
  "category": "audio",
  "tags": ["wireless", "bluetooth", "noise-cancelling"],
  "price": 199.99,
  "rating": 4.6,
  "in_stock": true,
  "created_at": "2026-03-14T10:00:00Z"
}
```

Each stored document also has **metadata fields**, which start with an underscore:

| Field | Meaning |
| --- | --- |
| `_index` | The index the document belongs to |
| `_id` | Unique identifier within the index; supplied by you or auto-generated |
| `_source` | The original JSON body you sent, stored verbatim |
| `_seq_no`, `_primary_term` | Used for optimistic concurrency control |
| `_version` | Incremented each time the document changes |

`_source` is what you get back from searches and GET requests. The searchable structures are built **from** the document, but `_source` itself is not searched.

## Indices

An index is a named collection of documents that share a mapping and settings. Index names must be lowercase.

```http
PUT /my-first-index
```

```http
GET /_cat/indices/my-first-index?v
```

```http
DELETE /my-first-index
```

An index is a logical namespace. Physically, it is split into one or more **shards**, each of which is a Lucene index. By default, a new index in 9.x has one primary shard and one replica.

```mermaid
flowchart TB
    Index["Index: products"] --> P0["Primary shard 0"]
    P0 --> R0["Replica of shard 0"]
    Index --> Map["Mapping (field types)"]
    Index --> Set["Settings (shards, replicas, analyzers)"]
```

Unlike older versions, an index in 9.x holds exactly one kind of document: there are no "mapping types". If you have different kinds of data, use different indices.

## Mappings

A mapping is the schema of an index. It defines each field's **data type** and how it is indexed. The mapping decides, for example, whether `"2026-03-14"` is treated as a date or as a string, and whether `"Sonora"` is analyzed into words or kept as a single exact value.

Common field types:

| Type | Use for | Example |
| --- | --- | --- |
| `text` | Full-text search, analyzed into terms | Product descriptions |
| `keyword` | Exact values, filtering, sorting, aggregations | Brand, SKU, status, tags |
| `long`, `integer`, `float`, `double`, `scaled_float` | Numbers and range queries | Price, quantity |
| `date` | Timestamps and date ranges | `created_at` |
| `boolean` | True/false | `in_stock` |
| `object` | Nested JSON objects (flattened internally) | `address.city` |
| `nested` | Arrays of objects queried independently | Reviews (Phase 3) |
| `dense_vector`, `semantic_text` | Embeddings and semantic search | Phase 6 |

## Dynamic mapping

If you index a document into an index that does not exist, Elasticsearch creates the index and **guesses** field types:

```http
PUT /dynamic-demo/_doc/1
{
  "title": "Hello Elasticsearch",
  "views": 42,
  "published": "2026-01-15",
  "active": true
}
```

```http
GET /dynamic-demo/_mapping
```

```json
{
  "dynamic-demo": {
    "mappings": {
      "properties": {
        "active": { "type": "boolean" },
        "published": { "type": "date" },
        "title": {
          "type": "text",
          "fields": {
            "keyword": { "type": "keyword", "ignore_above": 256 }
          }
        },
        "views": { "type": "long" }
      }
    }
  }
}
```

Dynamic mapping is convenient for exploration, but it has drawbacks in production:

- Strings become both `text` and `keyword`, which costs extra disk space when you need only one of them.
- A field whose first value looks like a number or date may be mapped differently from what you intended.
- Unexpected fields can cause a **mapping explosion**: too many fields bloat cluster state and memory.

You can control this with the `dynamic` setting: `true` (default), `runtime`, `false` (unmapped fields are stored in `_source` but not indexed) or `strict` (unknown fields are rejected).

```http
DELETE /dynamic-demo
```

## Explicit mapping for the products index

For real applications, define the mapping up front. This is the `products` index used for the rest of the course:

```http
PUT /products
{
  "settings": {
    "number_of_shards": 1,
    "number_of_replicas": 0
  },
  "mappings": {
    "dynamic": "strict",
    "properties": {
      "sku":         { "type": "keyword" },
      "name": {
        "type": "text",
        "fields": {
          "raw": { "type": "keyword" }
        }
      },
      "description": { "type": "text" },
      "brand":       { "type": "keyword" },
      "category":    { "type": "keyword" },
      "tags":        { "type": "keyword" },
      "price":       { "type": "float" },
      "rating":      { "type": "float" },
      "in_stock":    { "type": "boolean" },
      "created_at":  { "type": "date" }
    }
  }
}
```

Notes:

- `number_of_replicas: 0` keeps the index `green` on a single-node local cluster. In production you would keep at least one replica.
- `dynamic: strict` rejects documents with fields that are not in the mapping, which catches typos early.
- `tags` is mapped as a single `keyword`. Elasticsearch has no separate array type: any field can hold one value or an array of values of the same type.

## Multi-fields

`name` is indexed twice: as `text` for full-text search on `name`, and as `keyword` for exact matching, sorting and aggregations on `name.raw`. This is called a **multi-field**. Both are built from the same value in `_source`; you send `name` once.

```mermaid
flowchart LR
    Src["name: 'Wireless Noise Cancelling Headphones'"] --> T["name (text): wireless, noise, cancelling, headphones"]
    Src --> K["name.raw (keyword): 'Wireless Noise Cancelling Headphones'"]
```

## Mappings are mostly immutable

You can **add** new fields to an existing mapping:

```http
PUT /products/_mapping
{
  "properties": {
    "color": { "type": "keyword" }
  }
}
```

But you generally **cannot change** the type of an existing field, for example from `text` to `keyword`, because existing data has already been indexed with the old type. To change a field type you create a new index with the new mapping and **reindex** into it, usually behind an alias. That workflow is covered in Phase 5.

If you ran the request above, `products` now has an extra `color` field. That is harmless: documents without a value for a field simply do not have it indexed.

## Data streams, briefly

For append-only time-series data such as logs and metrics, Elasticsearch provides **data streams**. A data stream is a single name you write to, backed by a series of hidden indices that are rolled over automatically by age or size. Each document must have an `@timestamp` field. You will use a data stream called `app-logs` in Phase 5.

| Use | Choose |
| --- | --- |
| Entities that are updated, like products or users | Regular index (often behind an alias) |
| Append-only events, like logs or metrics | Data stream |

## Key takeaways

- A document is a JSON object; Elasticsearch stores it in `_source` alongside metadata such as `_id`.
- An index is a collection of documents with one mapping and one set of settings.
- Mappings define field types; dynamic mapping is convenient, explicit mapping is safer.
- Multi-fields let you index one value in several ways, for example `text` plus `keyword`.
- You can add fields to a mapping, but changing an existing field's type requires reindexing.

**Next:** [Inverted index and tokenization](../04-inverted-index-and-tokenization/).

## Official documentation

- [Mapping](https://www.elastic.co/docs/manage-data/data-store/mapping)
- [Field data types](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/field-data-types)
- [Dynamic mapping](https://www.elastic.co/docs/manage-data/data-store/mapping/dynamic-mapping)
- [Data streams](https://www.elastic.co/docs/manage-data/data-store/data-streams)
