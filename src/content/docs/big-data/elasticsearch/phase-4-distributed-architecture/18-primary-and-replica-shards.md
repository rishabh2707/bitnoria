---
title: Primary and Replica Shards
description: Understand the roles of primary and replica shards, how copies are placed and kept in sync, how replicas are promoted, and how to size shards.
---

Every document in an index lives in exactly one **primary shard**. Each primary can have zero or more **replica shards**, which are full copies of it. Primaries and replicas are both Lucene indices. What differs is their role in the write path.

## What each copy does

| | Primary shard | Replica shard |
| --- | --- | --- |
| Indexing | Receives every write first, validates it and assigns its sequence number | Applies the same operation after the primary forwards it |
| Searching | Serves searches | Serves searches |
| Count | Fixed by `number_of_shards` at index creation | `number_of_replicas` per primary, changeable at any time |
| On failure | An in-sync replica is promoted to replace it | Rebuilt from the primary on another node |

Replicas give you two things:

1. **High availability.** If a node fails, a replica on another node takes over and no data is lost.
2. **Read throughput.** Searches can run on any copy, so more copies can serve more concurrent searches. This only helps if there is enough hardware for them.

Replicas do **not** make indexing faster. Every write must be applied to every copy, so each replica adds indexing work.

## Placement rules

The master assigns copies to nodes under a few rules:

- A replica is **never placed on the same node** as its primary, or on the same node as another copy of the same shard. Two copies on one machine would both be lost together.
- The master tries to balance shard counts and disk usage across nodes.
- Allocation filtering, data tiers, awareness attributes and disk watermarks can restrict which nodes are allowed. Lesson 22 covers these.

```mermaid
flowchart LR
  subgraph A["Node A"]
    P0["P0"]
    R1["R1"]
  end
  subgraph B["Node B"]
    P1["P1"]
    R2["R2"]
  end
  subgraph C["Node C"]
    P2["P2"]
    R0["R0"]
  end
  P0 -. replicates to .-> R0
  P1 -. replicates to .-> R1
  P2 -. replicates to .-> R2
```

If a copy cannot be placed, it stays **unassigned**. One unassigned replica is enough to turn cluster health **yellow**.

## Changing the number of replicas

`number_of_replicas` is a dynamic setting:

```http
PUT /products/_settings
{
  "index": {
    "number_of_replicas": 2
  }
}
```

When you raise it, the master allocates new replicas and they copy their data from the primaries. When you lower it, the extra copies are removed. A common bulk-load pattern is to set replicas to `0` for the initial load, then raise the count afterwards so the replicas are copied once rather than indexing every document twice.

`index.auto_expand_replicas` (for example `"0-1"` or `"0-all"`) adjusts the replica count automatically to the number of data nodes. It is useful for small, read-heavy indices that every node should hold.

## Changing the number of primaries

`number_of_shards` cannot change on a live index. A document's shard is calculated from the shard count (see lesson 19), so changing the count would move every document. Your options:

| Option | Effect |
| --- | --- |
| **Split API** | Creates a new index with more primaries. The new count must be a multiple of the original that `index.number_of_routing_shards` allows. Shards are split using hard links where possible. |
| **Shrink API** | Creates a new index with fewer primaries. The new count must be a factor of the original. All copies must first be moved to one node, and the index must be read-only. |
| **Reindex** | Copies documents into a new index with any settings and mappings you choose. This is the most flexible option and the slowest. |

All three create a *new* index. Use an alias so that clients don't need to change. Lesson 25 covers aliases.

## Keeping copies in sync

Elasticsearch tracks consistency between copies with several mechanisms:

- **In-sync allocation IDs.** The master stores the set of copies known to have every acknowledged write. Only copies in this set can be promoted to primary.
- **Primary term.** A counter that increases every time a new primary is chosen for a shard. Operations from an old, stale primary carry an older term and are rejected.
- **Sequence numbers.** The primary gives every operation an increasing sequence number.
- **Local and global checkpoints.** Each copy tracks the highest sequence number up to which it has applied every operation (its local checkpoint). The primary computes the **global checkpoint**, the point every in-sync copy has reached. Recovery uses these checkpoints to replay only the missing operations instead of copying entire files.

If a replica fails to apply a write, the primary reports it to the master. The master removes that copy from the in-sync set and marks it failed. The write is not acknowledged to the client until this has happened, so an out-of-date copy can never be promoted silently.

## Replica promotion

```mermaid
sequenceDiagram
  participant M as Master
  participant A as Node A (P0)
  participant C as Node C (R0, in-sync)
  Note over A: Node A crashes
  M->>M: Detect node A has left
  M->>C: Promote R0 to primary (primary term + 1)
  C->>C: R0 becomes P0
  M->>M: Allocate a new replica of shard 0 elsewhere
  Note over M: Health is yellow until the new replica is started
```

Promotion is fast because the replica already holds the data. Cluster health stays **yellow**, not red, because every primary is still assigned. It returns to green once the replacement replica has finished recovering.

## Shard sizing

Elastic's general guidance for shard sizing:

- **Aim for shards between 10 GB and 50 GB.** Shards of this size usually balance recovery speed, search performance and per-shard overhead well.
- **Keep each shard below about 200 million documents.** Lucene has a hard limit of roughly 2.1 billion documents per shard, and that count includes deleted documents.
- **Avoid oversharding.** Every shard has a fixed overhead, and every search has to touch every relevant shard. Thousands of tiny shards waste resources.
- By default, a node may hold at most **1,000 non-frozen shards** (`cluster.max_shards_per_node`). Treat this as a safety limit, not a target.

For time-series data, let ILM rollover control shard size (for example `max_primary_shard_size: 50gb`) instead of guessing a shard count up front. For a catalog index like `products`, estimate the final data size and divide it by your target shard size.

:::tip
Always benchmark with your own data and queries. Shard sizing advice is a starting point. Workloads that are heavy on vectors, aggregations or high write rates may need different sizes.
:::

## Key takeaways

- The primary handles every write first. Replicas copy that work, serve searches and provide failover.
- A replica is never placed on the same node as another copy of the same shard.
- `number_of_replicas` is dynamic. `number_of_shards` can only change by splitting, shrinking or reindexing into a new index.
- In-sync allocation IDs, primary terms, sequence numbers and checkpoints keep copies consistent and make recovery efficient.
- Start from 10–50 GB per shard and avoid oversharding.

**Next:** [Distributed indexing and search execution](../19-distributed-indexing-and-search-execution/).

## Official documentation

- [Reading and writing documents](https://www.elastic.co/docs/deploy-manage/distributed-architecture/reading-and-writing-documents)
- [Size your shards](https://www.elastic.co/docs/deploy-manage/production-guidance/optimize-performance/size-shards)
- [Shard allocation, relocation, and recovery](https://www.elastic.co/docs/deploy-manage/distributed-architecture/shard-allocation-relocation-recovery)
