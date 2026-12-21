---
title: Distributed Indexing and Search Execution
description: Follow a document from client to shard through routing and replication, then follow a search through the query and fetch phases.
---

From the client's point of view, Elasticsearch behaves like a single system: you send a request to any node and get one answer back. Behind that, the node you contacted acts as the **coordinating node**. It works out which shards are involved, fans the work out to them and combines the results.

## Document routing

Each document is stored in exactly one primary shard. Elasticsearch chooses that shard with a deterministic formula:

```text
routing_factor = num_routing_shards / num_primary_shards
shard_num      = (hash(_routing) % num_routing_shards) / routing_factor
```

- `_routing` defaults to the document `_id`.
- `hash` is a Murmur3 hash.
- `num_routing_shards` comes from `index.number_of_routing_shards`. It lets the index be split later without rehashing.

The formula depends on the number of primaries, and that is the reason `number_of_shards` is fixed once an index exists.

### Custom routing

You can supply your own routing value so that related documents land on the same shard:

```http
PUT /products/_doc/sku-1001?routing=brand-sonora
{
  "name": "Sonora Travel Headphones",
  "brand": "Sonora",
  "price": 89.99
}

GET /products/_search?routing=brand-sonora
{
  "query": { "term": { "brand": "Sonora" } }
}
```

A search that carries `routing` only runs on the matching shard, which cuts down the fan-out. There are trade-offs:

- Popular routing values create **hot, oversized shards**. `index.routing_partition_size` can spread one routing value over several shards.
- You must pass the same routing value on get, update and delete requests, or Elasticsearch will look in the wrong shard. You can make it mandatory with `"_routing": { "required": true }` in the mapping.

## The write path

```mermaid
sequenceDiagram
  participant Cl as Client
  participant Co as Coordinating node
  participant P as Primary (node A)
  participant R1 as Replica (node B)
  participant R2 as Replica (node C)
  Cl->>Co: PUT /products/_doc/sku-1001
  Co->>Co: Route: shard = hash(_routing) mod ...
  Co->>P: Forward to primary of shard 1
  P->>P: Validate, assign seq_no, index into Lucene buffer + translog
  par Replicate to in-sync copies
    P->>R1: Operation (seq_no, primary term)
    P->>R2: Operation (seq_no, primary term)
  end
  R1-->>P: Ack
  R2-->>P: Ack
  P-->>Co: Success
  Co-->>Cl: 201 Created
```

Step by step:

1. The coordinating node resolves the index (or alias), computes the shard number and forwards the request to the node holding that shard's **primary**.
2. The primary validates the operation. For example, it rejects a document that conflicts with the mapping. It then assigns the next sequence number and applies the operation to its Lucene index buffer and its **translog**.
3. The primary forwards the operation **in parallel** to every replica in the **in-sync set**.
4. Once every in-sync replica has acknowledged the operation, or has failed and been removed from the in-sync set, the primary reports success to the coordinating node, which replies to the client.

A successful response means the write is durable on every in-sync copy (see lesson 21 for translog durability). It does **not** mean the document is searchable yet. That happens after the next refresh (lesson 20).

### `wait_for_active_shards`

```http
PUT /products/_doc/sku-1002?wait_for_active_shards=2
{
  "name": "Sonora Studio Monitor Speakers",
  "price": 129.0
}
```

This is a **pre-flight check**. Before the write starts, Elasticsearch waits until the given number of shard copies are active, or the request times out. The default is `1`, meaning only the primary. `all` requires every copy.

It is not a quorum write and it does not guarantee how many copies the write reaches. Replication to in-sync copies always happens as described above. The check only reduces the chance of writing when too few copies are available.

## The search path: query then fetch

A search on `products` with three primaries and one replica needs to query **one copy of each shard**, so three shards in total, not six.

```mermaid
sequenceDiagram
  participant Cl as Client
  participant Co as Coordinating node
  participant S0 as Shard 0 copy
  participant S1 as Shard 1 copy
  participant S2 as Shard 2 copy
  Cl->>Co: GET /products/_search (size=10)
  Note over Co,S2: Query phase
  par
    Co->>S0: Run query, return top 10 (doc id, score/sort)
    Co->>S1: Run query, return top 10
    Co->>S2: Run query, return top 10
  end
  S0-->>Co: 10 ids + scores (+ partial aggs)
  S1-->>Co: 10 ids + scores (+ partial aggs)
  S2-->>Co: 10 ids + scores (+ partial aggs)
  Co->>Co: Merge to global top 10, reduce aggregations
  Note over Co,S2: Fetch phase
  Co->>S0: Fetch _source for 4 docs
  Co->>S2: Fetch _source for 6 docs
  S0-->>Co: Documents
  S2-->>Co: Documents
  Co-->>Cl: Final hits + aggregations
```

**Query phase.** Each shard runs the query on its local data and returns only lightweight results: document IDs plus their sort values or scores, `from + size` per shard, and partial aggregation results. The coordinating node merges these into a global ordering and **reduces** the aggregations. Reducing large aggregation results can use a lot of memory on the coordinating node.

**Fetch phase.** The coordinating node asks only the shards that hold the final hits for their `_source`, highlights and other per-hit data.

This explains why **deep pagination is expensive**. With `from: 10000, size: 10`, every shard must return 10,010 entries, and the coordinating node must sort all of them. Use `search_after` with a point in time (PIT) instead (see lesson 11).

### `dfs_query_then_fetch`

Relevance scoring (BM25) uses term statistics such as document frequency. By default each shard uses its **own local statistics**. With few documents or uneven routing, the same document can get slightly different scores depending on its shard.

```http
GET /products/_search?search_type=dfs_query_then_fetch
{
  "query": { "match": { "name": "running shoe" } }
}
```

This adds a preliminary round trip to collect global term statistics before the query phase. It is rarely needed for large indices with evenly distributed data. It mostly helps small test indices and heavily skewed routing.

## Which copy serves the search?

### Adaptive replica selection (ARS)

ARS is enabled by default. The coordinating node keeps track of how each copy has responded recently, including response time, the node's search queue and its service time. It then sends each shard request to the copy it expects to be fastest. A copy on a slow or overloaded node gets less traffic automatically.

### The `preference` parameter

`preference` overrides copy selection:

| Value | Behaviour |
| --- | --- |
| `_local` | Prefer copies on the coordinating node itself if available. |
| `_only_local` | Only use copies on the coordinating node. Partial results are possible. |
| `_shards:0,2` | Only search the listed shard numbers. Mainly useful for debugging. |
| Any custom string, for example a user or session ID | Requests with the same string go to the same copies while the cluster layout stays the same. This gives consistent ordering and better cache reuse during one session. |

```http
GET /products/_search?preference=session-7f3a
{
  "query": { "match": { "name": "jacket" } }
}
```

A custom preference string is the usual fix for "bouncing results". These happen when a user's repeated queries hit different copies whose segments, and so their tie-breaking order and deleted-document counts, differ slightly.

## Partial failures and timeouts

A search is still successful if some shards fail. Check the `_shards` section of the response:

```json
{
  "_shards": { "total": 3, "successful": 2, "skipped": 0, "failed": 1 }
}
```

Set `allow_partial_search_results=false` to make the whole search fail instead. For indexing, check `_shards.failed` in the write response too.

## Key takeaways

- A document's shard is `hash(_routing)` mapped onto the primary shards. `_routing` defaults to `_id`.
- Writes go to the primary first, then in parallel to all in-sync replicas, and are acknowledged once those have responded.
- `wait_for_active_shards` is a pre-flight availability check, not a quorum guarantee.
- Searches run in two phases. In the query phase each shard returns IDs and scores. In the fetch phase the coordinating node retrieves only the final hits.
- Adaptive replica selection picks the fastest copy. A custom `preference` string pins a session to the same copies.

**Next:** [Refresh, flush and merge](../20-refresh-flush-and-merge/).

## Official documentation

- [Reading and writing documents](https://www.elastic.co/docs/deploy-manage/distributed-architecture/reading-and-writing-documents)
- [Search shard routing](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/search-shard-routing)
- [`_routing` field](https://www.elastic.co/docs/reference/elasticsearch/mapping-reference/mapping-routing-field)
