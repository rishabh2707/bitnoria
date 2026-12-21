---
title: CRUD Operations
description: Create, read, update and delete documents, use optimistic concurrency control, and load the sample dataset for the course.
---

This lesson covers the document APIs you will use every day, then loads the sample `products` dataset that the rest of the course builds on. It assumes the `products` index from [Documents, indices and mappings](../03-documents-indices-and-mappings/) exists.

## Create and index

There are two ways to write a document with a known ID.

**Index** (`PUT /<index>/_doc/<id>`) creates the document, or replaces it entirely if it already exists:

```http
PUT /products/_doc/1
{
  "sku": "HP-1001",
  "name": "Wireless Noise Cancelling Headphones",
  "brand": "Sonora",
  "category": "audio",
  "price": 199.99,
  "in_stock": true
}
```

```json
{
  "_index": "products",
  "_id": "1",
  "_version": 1,
  "result": "created",
  "_seq_no": 0,
  "_primary_term": 1
}
```

Sending it again returns `"result": "updated"` and increments `_version`.

**Create** (`PUT /<index>/_create/<id>`) only succeeds if the ID does not exist yet. Otherwise it returns `409 Conflict`:

```http
PUT /products/_create/1
{
  "sku": "HP-1001",
  "name": "Wireless Noise Cancelling Headphones"
}
```

To let Elasticsearch generate a unique ID, use `POST`:

```http
POST /products/_doc
{
  "sku": "TMP-0001",
  "name": "Temporary Product"
}
```

Auto-generated IDs are slightly faster to index, because Elasticsearch does not need to check whether the ID already exists. Use your own IDs when documents correspond to records in another system, so you can update them later.

## Read

```http
GET /products/_doc/1
```

```json
{
  "_index": "products",
  "_id": "1",
  "_version": 1,
  "_seq_no": 0,
  "_primary_term": 1,
  "found": true,
  "_source": {
    "sku": "HP-1001",
    "name": "Wireless Noise Cancelling Headphones",
    "brand": "Sonora",
    "category": "audio",
    "price": 199.99,
    "in_stock": true
  }
}
```

Useful variants:

```http
# Only the source, without metadata
GET /products/_source/1

# Only some fields
GET /products/_doc/1?_source_includes=name,price

# Check existence (returns 200 or 404, no body)
HEAD /products/_doc/1

# Several documents at once
GET /products/_mget
{ "ids": ["1", "2"] }
```

GET by ID is **real-time**: it returns the latest version even if the index has not been refreshed yet.

## Update

Documents in Lucene are immutable. An "update" in Elasticsearch fetches the current `_source`, applies your change, and **reindexes the whole document** as a new version, marking the old one as deleted. The Update API does this for you in a single request.

### Partial document

```http
POST /products/_update/1
{
  "doc": {
    "price": 179.99,
    "in_stock": false
  }
}
```

Fields in `doc` are merged into the existing source. If nothing actually changes, the response is `"result": "noop"` and no new version is written.

### Scripted update

Use a Painless script when the new value depends on the old one:

```http
POST /products/_update/1
{
  "script": {
    "source": "ctx._source.price = Math.round(ctx._source.price * params.factor * 100) / 100.0",
    "params": { "factor": 0.9 }
  }
}
```

Pass values through `params` instead of concatenating them into the script, so Elasticsearch can cache the compiled script.

### Upsert

Update the document if it exists, otherwise create it:

```http
POST /products/_update/99
{
  "doc": { "name": "Desk Lamp", "price": 39.0 },
  "doc_as_upsert": true
}
```

### Update and delete by query

To change or remove many documents matching a query, use `_update_by_query` and `_delete_by_query`:

```http
POST /products/_update_by_query
{
  "query": { "term": { "brand": "Sonora" } },
  "script": { "source": "ctx._source.in_stock = true" }
}
```

These run as background-capable tasks and are powerful; test the query with `_search` first.

## Delete

```http
DELETE /products/_doc/99
```

Deleted documents are only marked as deleted. The space is reclaimed later, when Lucene merges segments (Phase 4).

## Optimistic concurrency control

Two clients can read the same document and both try to update it. To avoid lost updates, Elasticsearch uses **optimistic concurrency control**: you send the `_seq_no` and `_primary_term` you read, and the write only succeeds if the document has not changed since.

```mermaid
sequenceDiagram
    participant A as Client A
    participant B as Client B
    participant ES as Elasticsearch
    A->>ES: GET /products/_doc/1
    ES-->>A: _seq_no 5, _primary_term 1
    B->>ES: GET /products/_doc/1
    ES-->>B: _seq_no 5, _primary_term 1
    A->>ES: PUT ?if_seq_no=5&if_primary_term=1
    ES-->>A: 200 OK (_seq_no 6)
    B->>ES: PUT ?if_seq_no=5&if_primary_term=1
    ES-->>B: 409 version_conflict_engine_exception
```

Replace `5` and `1` with the `_seq_no` and `_primary_term` returned by your own `GET`:

```http
PUT /products/_doc/1?if_seq_no=5&if_primary_term=1
{
  "sku": "HP-1001",
  "name": "Wireless Noise Cancelling Headphones",
  "price": 189.99
}
```

On a `409`, the client should re-read the document, reapply its change and retry. The Update API can do this automatically with `retry_on_conflict`:

```http
POST /products/_update/1?retry_on_conflict=3
{
  "doc": { "in_stock": true }
}
```

For data synced from an external system that has its own version numbers, use `version_type=external` with `version=<n>`: the write succeeds only if the supplied version is higher than the stored one.

## The refresh parameter

Writes become searchable after the next refresh, about one second by default. Write APIs accept a `refresh` parameter:

| Value | Behaviour | Use for |
| --- | --- | --- |
| `false` (default) | Return immediately; visible after the next scheduled refresh | Production writes |
| `wait_for` | Wait until a scheduled refresh makes the change visible | Tests, read-after-write UX |
| `true` | Force an immediate refresh of the affected shards | Small demos only |

`refresh=true` on every write creates many tiny segments and hurts performance. In this course it is used only so that examples are immediately searchable.

## Bulk API

Sending one HTTP request per document is slow. The `_bulk` API accepts many operations in a single request using **newline-delimited JSON** (NDJSON): an action line, followed by a source line for `index`, `create` and `update`.

```http
POST /_bulk
{ "index": { "_index": "products", "_id": "100" } }
{ "sku": "TMP-100", "name": "Temporary A" }
{ "delete": { "_index": "products", "_id": "100" } }
```

Each operation succeeds or fails independently. Always check the `errors` flag in the response and inspect the per-item results. Bulk indexing at scale is covered in Phase 5.

## Load the sample dataset

Start from a clean index so everyone has the same data. Recreate `products` with the mapping from lesson 03:

```http
DELETE /products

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
      "name":        { "type": "text", "fields": { "raw": { "type": "keyword" } } },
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

Then load ten products:

```http
POST /products/_bulk?refresh=wait_for
{ "index": { "_id": "1" } }
{ "sku": "HP-1001", "name": "Wireless Noise Cancelling Headphones", "description": "Over-ear Bluetooth headphones with active noise cancellation and 30 hour battery life.", "brand": "Sonora", "category": "audio", "tags": ["wireless", "bluetooth", "noise-cancelling"], "price": 199.99, "rating": 4.6, "in_stock": true, "created_at": "2026-03-14T10:00:00Z" }
{ "index": { "_id": "2" } }
{ "sku": "HP-1002", "name": "Wired Studio Headphones", "description": "Closed-back studio monitor headphones with a detachable cable for mixing and recording.", "brand": "Sonora", "category": "audio", "tags": ["wired", "studio"], "price": 129.0, "rating": 4.4, "in_stock": true, "created_at": "2025-11-02T09:30:00Z" }
{ "index": { "_id": "3" } }
{ "sku": "EB-2001", "name": "True Wireless Earbuds", "description": "Compact Bluetooth earbuds with charging case, noise cancellation and water resistance.", "brand": "Pulse", "category": "audio", "tags": ["wireless", "bluetooth", "waterproof"], "price": 89.5, "rating": 4.1, "in_stock": true, "created_at": "2026-05-20T14:15:00Z" }
{ "index": { "_id": "4" } }
{ "sku": "SP-3001", "name": "Portable Bluetooth Speaker", "description": "Rugged waterproof speaker with deep bass and 12 hour battery for outdoor use.", "brand": "Pulse", "category": "audio", "tags": ["wireless", "bluetooth", "waterproof", "outdoor"], "price": 59.99, "rating": 4.3, "in_stock": false, "created_at": "2025-08-11T08:00:00Z" }
{ "index": { "_id": "5" } }
{ "sku": "KB-4001", "name": "Mechanical Gaming Keyboard", "description": "RGB mechanical keyboard with hot-swappable switches and a detachable USB-C cable.", "brand": "Vertex", "category": "computers", "tags": ["gaming", "rgb", "usb-c"], "price": 149.0, "rating": 4.7, "in_stock": true, "created_at": "2026-01-09T12:00:00Z" }
{ "index": { "_id": "6" } }
{ "sku": "MS-4002", "name": "Wireless Gaming Mouse", "description": "Lightweight wireless mouse with a 26000 DPI sensor and 70 hour battery life.", "brand": "Vertex", "category": "computers", "tags": ["gaming", "wireless"], "price": 79.99, "rating": 4.5, "in_stock": true, "created_at": "2026-02-18T16:45:00Z" }
{ "index": { "_id": "7" } }
{ "sku": "MN-5001", "name": "27 inch 4K Monitor", "description": "IPS display with HDR support, USB-C power delivery and an adjustable stand.", "brand": "Lumen", "category": "computers", "tags": ["4k", "usb-c", "hdr"], "price": 349.0, "rating": 4.2, "in_stock": true, "created_at": "2025-10-27T11:20:00Z" }
{ "index": { "_id": "8" } }
{ "sku": "LT-5002", "name": "Ultralight 14 inch Laptop", "description": "Thin and light laptop with all-day battery, 16 GB RAM and a 1 TB SSD.", "brand": "Lumen", "category": "computers", "tags": ["laptop", "usb-c"], "price": 1299.0, "rating": 4.8, "in_stock": false, "created_at": "2026-06-01T09:00:00Z" }
{ "index": { "_id": "9" } }
{ "sku": "SW-6001", "name": "Fitness Smartwatch", "description": "Water resistant smartwatch with heart rate tracking, GPS and a 7 day battery.", "brand": "Pulse", "category": "wearables", "tags": ["fitness", "gps", "waterproof"], "price": 229.0, "rating": 3.9, "in_stock": true, "created_at": "2026-04-05T07:30:00Z" }
{ "index": { "_id": "10" } }
{ "sku": "CH-7001", "name": "USB-C Fast Charger", "description": "65 W GaN charger with two USB-C ports for laptops and phones.", "brand": "Vertex", "category": "accessories", "tags": ["usb-c", "charging"], "price": 39.99, "rating": 4.0, "in_stock": true, "created_at": "2025-12-12T10:10:00Z" }
```

Verify the load:

```http
GET /products/_count
```

```json
{ "count": 10 }
```

```http
GET /products/_search
{
  "query": { "match": { "description": "battery" } },
  "_source": ["name", "price"]
}
```

You now have a dataset with full-text fields (`name`, `description`), exact-value fields (`brand`, `category`, `tags`), numbers (`price`, `rating`), a boolean and a date. Phase 2 uses it to build progressively more complex searches.

## Key takeaways

- `PUT /_doc/<id>` creates or replaces; `_create` fails if the document exists; `POST /_doc` generates an ID.
- Updates reindex the whole document behind the scenes; use `doc`, `script` or `doc_as_upsert`.
- GET by ID is real-time; search is near real-time and depends on refresh.
- Use `if_seq_no` and `if_primary_term` to prevent lost updates.
- Use `_bulk` for many operations, and always check its `errors` flag.

**Next:** [Match, term and range queries](../../phase-2-search-fundamentals/07-match-term-and-range-queries/).

## Official documentation

- [Document APIs](https://www.elastic.co/docs/api/doc/elasticsearch/group/endpoint-document)
- [Update API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-update)
- [Bulk API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-bulk)
- [Optimistic concurrency control](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/optimistic-concurrency-control)
