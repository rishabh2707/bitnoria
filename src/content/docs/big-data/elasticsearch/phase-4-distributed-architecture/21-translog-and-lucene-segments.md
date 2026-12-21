---
title: Translog and Lucene Segments
description: See what a Lucene segment contains, how the translog makes acknowledged writes durable, and how a shard recovers after a crash.
---

Lesson 20 covered *when* refresh, flush and merge happen. This lesson looks at the data structures underneath: the **Lucene segments** that hold the indexed data, and the **translog** that protects writes until they are committed.

## A shard is a Lucene index

Each shard is one Lucene index. A Lucene index is made of:

- A set of **segments**. Each segment is a self-contained, immutable mini-index.
- A **commit point**: the list of segments that make up the last durable state on disk.

A search runs on every searchable segment of the shard and combines their results.

```mermaid
flowchart TB
  subgraph Shard["products shard 0 (Lucene index)"]
    CP["Commit point (segments_N)"]
    S1["Segment _a (committed)"]
    S2["Segment _b (committed)"]
    S3["Segment _c (refreshed, not committed)"]
    CP --> S1
    CP --> S2
  end
  TL["Translog generation(s)"]
  Shard --- TL
```

## What is inside a segment

A segment stores several data structures, each built for a particular kind of access:

| Structure | Used for | Example file extensions |
| --- | --- | --- |
| **Inverted index** (term dictionary + postings) | Full-text and term queries: term → documents, frequencies, positions | `.tim`, `.tip`, `.doc`, `.pos` |
| **Stored fields** | Returning `_source` in the fetch phase | `.fdt`, `.fdx` |
| **Doc values** (columnar) | Sorting, aggregations, scripts | `.dvd`, `.dvm` |
| **Points** (BKD trees) | Numeric, date, IP and geo range queries | `.kdd`, `.kdi`, `.kdm` |
| **Vectors** (HNSW graph + vector data) | kNN / vector search | `.vec`, `.vex`, `.vem` and related |
| **Norms** | Field-length normalization for scoring | `.nvd`, `.nvm` |
| **Live docs** | Bitmap marking deleted documents | `.liv` |
| **Segment info** | Metadata about the segment | `.si` |

Small segments are often packed into **compound files** (`.cfs` / `.cfe`) to reduce the number of open file handles. File names and extensions are Lucene internals. They can change between versions, so never rely on them in tooling.

### Why immutability helps

- **Concurrency without locks.** Readers never see a segment change underneath them.
- **Cache-friendly.** Once a segment is in the operating system's filesystem cache, it stays valid. This is one reason Elasticsearch recommends leaving plenty of RAM outside the JVM heap (lesson 27).
- **Cheap replication and snapshots.** Recovery and snapshots can copy whole segment files, and files that haven't changed don't need to be copied again.

The cost is that deletes and updates leave tombstones in `.liv`, and merges have to run continuously to clean up.

## Inspecting segments

```http
GET _cat/segments/products?v&h=index,shard,prirep,segment,generation,docs.count,docs.deleted,size,committed,searchable,compound
```

```text
index    shard prirep segment generation docs.count docs.deleted   size committed searchable compound
products 0     p      _a              10      38012          411 16.9mb true      true       false
products 0     p      _b              11       2950            0  1.3mb true      true       true
products 0     p      _c              12         61            0 41.2kb false     true       true
```

Segment `_c` has been **refreshed but not flushed**. It is searchable, but it is not yet part of the commit point. If the node crashed now, the translog would supply its operations again.

A large `docs.deleted` relative to `docs.count` means many updates or deletes that merges have not reclaimed yet.

## The translog

Lucene commits (fsyncing segments) are expensive and can't happen on every write. Without something extra, a crash would lose everything written since the last commit. The **translog** (transaction log) closes that gap:

1. Every index, update and delete operation is appended to the shard's translog **as well as** the in-memory buffer.
2. With the default durability (`request`), the translog is **fsynced before the write is acknowledged** to the client, on the primary and on every replica.
3. When a flush creates a new Lucene commit, translog operations covered by that commit are no longer needed for local recovery, and the translog is trimmed.

### Durability settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `index.translog.durability` | `request` | `request`: fsync the translog and commit it before acknowledging every index, delete, update or bulk request. `async`: fsync in the background every `sync_interval`. |
| `index.translog.sync_interval` | `5s` | How often to fsync when durability is `async`. Minimum `100ms`. |
| `index.translog.flush_threshold_size` | `10gb` | Translog size that triggers an automatic flush. |

```http
PUT /app-logs-staging/_settings
{
  "index.translog.durability": "async",
  "index.translog.sync_interval": "10s"
}
```

:::danger
With `async` durability, a crash can lose operations that were **already acknowledged**, up to `sync_interval` worth of writes. Use it only when that loss is acceptable, for example when you can easily replay the data from its source.
:::

## Crash recovery on a single shard

```mermaid
sequenceDiagram
  participant N as Node restarts
  participant L as Lucene store
  participant T as Translog
  N->>L: Open last commit point (segments_N)
  L-->>N: Segments durable at last flush
  N->>T: Read operations after the commit
  T-->>N: Ops with seq_no > commit's max seq_no
  N->>N: Replay ops into Lucene
  N->>N: Shard ready (existing_store recovery complete)
```

When a shard starts from its own data directory (an **existing store** recovery), it opens the last Lucene commit and replays newer operations from the translog. A huge translog means a slow restart, and that is why flushes are triggered by translog size.

## Sequence numbers, soft deletes and replica catch-up

Each operation carries a **sequence number** and a **primary term** (lesson 18). Elasticsearch also keeps recently deleted documents as **soft deletes** inside Lucene, so that an operation history is still available after a flush. Shard history retention leases record which operations must be kept for copies that are still catching up.

Together these allow **operations-based peer recovery**. When a replica that was offline briefly rejoins, the primary can often send only the operations above the replica's checkpoint instead of copying every segment file. That is much faster than a full file-based copy.

## Key takeaways

- A shard is a Lucene index: immutable segments plus a commit point.
- Each segment holds an inverted index, stored fields, doc values, points, vectors, norms and a live-docs bitmap, each for a different access pattern.
- The translog records every operation. With the default `request` durability, it is fsynced before the write is acknowledged.
- A flush commits segments and trims the translog. After a crash, a shard replays the translog on top of the last commit.
- Sequence numbers, soft deletes and retention leases let returning replicas catch up by replaying operations.

**Next:** [Cluster recovery and rebalancing](../22-cluster-recovery-and-rebalancing/).

## Official documentation

- [Translog settings](https://www.elastic.co/docs/reference/elasticsearch/index-settings/translog)
- [Near real-time search](https://www.elastic.co/docs/manage-data/data-store/near-real-time-search)
- [cat segments API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-cat-segments)
- [Merge settings](https://www.elastic.co/docs/reference/elasticsearch/index-settings/merge)
