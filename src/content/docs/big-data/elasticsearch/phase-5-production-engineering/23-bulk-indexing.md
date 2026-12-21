---
title: Bulk Indexing
description: Load large volumes of data efficiently with the Bulk API, handle partial failures and backpressure, and tune initial loads.
---

Phase 5 is about **operating Elasticsearch at scale**. Earlier phases covered how Elasticsearch stores, searches and distributes data. This phase covers what you do in production: loading data efficiently, managing index lifecycles, changing mappings without downtime, diagnosing slow nodes, sizing memory and tuning performance.

We start with the most common production write path, the Bulk API.

## Why bulk?

Indexing documents one at a time with `PUT /products/_doc/1` adds overhead to every document: an HTTP round trip, request parsing, routing, and a translog write and acknowledgement per request. At thousands of documents per second, that overhead becomes the bottleneck.

The Bulk API (`POST /_bulk`) sends many index, create, update and delete operations in one request. The coordinating node splits the request by target shard and forwards each group to the right primary, so many documents share one round trip.

```mermaid
flowchart LR
  A["Client: batch of N actions"] --> B["Coordinating node"]
  B -->|"shard 0 items"| P0["Primary shard 0"]
  B -->|"shard 1 items"| P1["Primary shard 1"]
  B -->|"shard 2 items"| P2["Primary shard 2"]
  P0 --> R0["Replica 0"]
  P1 --> R1["Replica 1"]
  P2 --> R2["Replica 2"]
  P0 & P1 & P2 --> B
  B -->|"per-item results"| A
```

## The NDJSON format

The bulk body is **newline-delimited JSON (NDJSON)**, not a JSON array. Each operation is an *action line*, usually followed by a *source line*:

```http
POST /_bulk
{ "index":  { "_index": "products", "_id": "1" } }
{ "name": "Trail Running Shoe", "brand": "Stridex", "category": "footwear", "price": 89.99, "in_stock": true }
{ "create": { "_index": "products", "_id": "2" } }
{ "name": "Merino Wool Socks", "brand": "Woolly", "category": "apparel", "price": 14.50, "in_stock": true }
{ "update": { "_index": "products", "_id": "1" } }
{ "doc": { "price": 79.99 } }
{ "delete": { "_index": "products", "_id": "3" } }
```

Rules to remember:

| Action | Source line? | Behaviour |
| --- | --- | --- |
| `index` | Yes, the full document | Creates or replaces the document |
| `create` | Yes, the full document | Fails if the ID already exists. Required for data streams |
| `update` | Yes: `doc`, `script` or `upsert` | Partial update |
| `delete` | No | Deletes by ID |

- Every line, **including the last one, must end with a newline** (`\n`). With `curl`, use `--data-binary` so newlines are kept, and set `Content-Type: application/x-ndjson`.
- Source lines must not be pretty-printed. A JSON object cannot span several lines.
- If every action targets one index, you can put it in the path: `POST /products/_bulk`. The action lines then omit `_index`.

```bash
curl -s -H "Content-Type: application/x-ndjson" \
  -X POST "http://localhost:9200/products/_bulk" \
  --data-binary "@products.ndjson"
```

## Partial failures: always check the response

A bulk request can return **HTTP 200 even when some items failed**. Each item succeeds or fails on its own. The response has a top-level `errors` flag and one result per action, in request order:

```json
{
  "took": 12,
  "errors": true,
  "items": [
    { "index":  { "_index": "products", "_id": "1", "status": 200, "result": "updated" } },
    { "create": { "_index": "products", "_id": "2", "status": 409,
                  "error": { "type": "version_conflict_engine_exception",
                             "reason": "[2]: version conflict, document already exists" } } },
    { "index":  { "_index": "products", "_id": "4", "status": 429,
                  "error": { "type": "es_rejected_execution_exception",
                             "reason": "rejected execution of coordinating operation" } } }
  ]
}
```

A robust loader handles failures by type:

| Item status | Meaning | What to do |
| --- | --- | --- |
| `200` / `201` | Success | Nothing |
| `400` (for example `mapper_parsing_exception`) | Bad document | Don't retry. Log it or send it to a dead-letter store |
| `409` | Version conflict or the doc already exists | Usually expected with `create`. Decide per use case |
| `429` | Rejected: the node is overloaded | Retry **only the failed items** with exponential backoff and jitter |
| `5xx` / timeouts | Transient cluster problem | Retry with backoff. Make operations idempotent with explicit IDs |

The `429` status is Elasticsearch applying **backpressure**. The write thread pool queue is full or indexing pressure limits were reached. Sending harder makes it worse. Back off, then retry.

Add `filter_path=errors,items.*.error,items.*.status` to make large responses much smaller when you only care about failures.

## Bulk with the Python client

The official clients include bulk helpers that chunk requests and handle retries:

```python
from elasticsearch import Elasticsearch, helpers

es = Elasticsearch("http://localhost:9200")

def actions(rows):
    for row in rows:
        yield {
            "_op_type": "index",
            "_index": "products",
            "_id": row["sku"],          # deterministic IDs make retries idempotent
            "_source": row,
        }

ok, failed = 0, 0
for success, info in helpers.streaming_bulk(
    es,
    actions(read_rows()),
    chunk_size=1000,                  # docs per request
    max_chunk_bytes=10 * 1024 * 1024, # cap request size in bytes
    max_retries=5,                    # retries 429s with exponential backoff
    initial_backoff=2,
    raise_on_error=False,
):
    if success:
        ok += 1
    else:
        failed += 1
        log_failure(info)             # non-retryable item errors land here

print(f"indexed={ok} failed={failed}")
```

`helpers.bulk` is the simpler wrapper. `streaming_bulk` lets you inspect each item. `parallel_bulk` uses a thread pool for concurrency.

## Sizing bulk requests

There is no universal best batch size. It depends on document size, mappings, analyzers and hardware. The official guidance is to **benchmark**:

1. Use one node and one shard.
2. Start with about 100 documents per request, then double (200, 400, 800…) until throughput stops improving.
3. If two sizes perform about the same, pick the smaller one.
4. Keep requests to at most a couple of tens of megabytes. Many large concurrent requests cause memory pressure. A few MB to about 15 MB per request is a common starting range.

Size batches by **bytes**, not only by document count. 1,000 tweets and 1,000 PDFs with extracted text are very different payloads.

## Concurrency

One client thread rarely saturates a cluster. Send bulk requests from several workers in parallel and increase the worker count gradually while watching for:

- Rising `429` rejections.
- CPU or disk I/O saturation on data nodes.
- Write thread pool rejections in `GET _cat/thread_pool/write?v`.

Stop increasing concurrency when throughput levels off or rejections appear.

## Tuning a large initial load

For a one-time load into a new index that nobody is searching yet, temporarily relax durability and visibility settings:

```http
PUT /products/_settings
{
  "index": {
    "refresh_interval": "-1",
    "number_of_replicas": 0
  }
}
```

- `refresh_interval: -1` turns off periodic refreshes, so Elasticsearch creates fewer, larger segments and does less merging.
- `number_of_replicas: 0` means each document is indexed once instead of once per copy. Replicas are rebuilt by copying segments afterward, which is cheaper. **Without replicas, a node failure can lose data**, so keep the source data until the load is verified.

After the load finishes, restore the settings:

```http
PUT /products/_settings
{
  "index": {
    "refresh_interval": null,
    "number_of_replicas": 1
  }
}
```

Setting `refresh_interval` to `null` restores the default. That default is 1s, but a shard that has not received a search in the last 30 seconds becomes *search idle* and skips scheduled refreshes. Set an explicit value such as `30s` instead if the index is searched regularly and you prefer throughput over freshness.

Other indexing speed-ups:

- **Prefer auto-generated IDs** when you don't need idempotent upserts. With explicit IDs, Elasticsearch must check each shard for an existing document.
- Avoid `?refresh=true` on bulk requests. It forces a refresh per request and creates many tiny segments.
- Use an ingest pipeline only for transformations you actually need. Every processor costs CPU.

## Key takeaways

- The Bulk API batches operations as NDJSON. Every line, including the last, ends with a newline.
- A `200` response can still contain failed items. Check `errors` and each item's `status`.
- Retry `429` and transient errors with exponential backoff. Don't retry mapping errors.
- Find batch size and concurrency by benchmarking. Cap requests at tens of MB.
- For initial loads, disable refresh and replicas, then restore them afterward.

**Next:** [Index lifecycle management](../24-index-lifecycle-management/).

## Official documentation

- [Bulk API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-bulk)
- [Tune for indexing speed](https://www.elastic.co/docs/deploy-manage/production-guidance/optimize-performance/indexing-speed)
- [Troubleshoot rejected requests and task queue backlog](https://www.elastic.co/docs/troubleshoot/elasticsearch/task-queue-backlog)
