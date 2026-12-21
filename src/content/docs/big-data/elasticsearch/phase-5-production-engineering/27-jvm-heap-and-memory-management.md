---
title: JVM Heap and Memory Management
description: Size the JVM heap correctly, understand off-heap filesystem cache, circuit breakers, fielddata vs doc values, and how to avoid memory pressure.
---

Elasticsearch runs on the JVM, but much of its performance comes from memory **outside** the JVM. Good memory management means balancing two consumers:

1. **JVM heap**: Elasticsearch's own data structures, such as request processing, aggregations, caches and cluster state.
2. **Operating system filesystem cache**: memory the OS uses to cache Lucene index files read from disk.

Give too little heap and you get `OutOfMemoryError`s and circuit-breaker trips. Give too much and the filesystem cache shrinks, garbage collection pauses grow, and you may lose compressed object pointers.

## Where a node's memory goes

```mermaid
flowchart LR
  RAM["Node RAM, e.g. 64 GB"] --> HEAP["JVM heap: at most 50%, below compressed-oops limit"]
  RAM --> FS["Filesystem cache: Lucene segments (the rest)"]
  RAM --> OFF["Other off-heap: direct buffers, threads, OS"]
  HEAP --> H1["Query and aggregation memory"]
  HEAP --> H2["Caches: query, request, fielddata"]
  HEAP --> H3["Indexing buffers, cluster state"]
```

Lucene segments are immutable files. Lucene reads them through memory-mapped I/O, so **frequently accessed index data is served from the OS page cache, not from the heap**. That is why the filesystem cache matters so much for search speed.

## Heap sizing rules

### 1. Prefer the automatic default

By default, Elasticsearch **automatically sizes the heap** based on the node's roles and total memory, and Elastic recommends this for most production environments. Override it only when you have a specific reason.

### 2. If you set it manually, follow the rules

- Set `-Xms` and `-Xmx` to **the same value**.
- Keep the heap at **no more than 50% of the memory available to the node**. In containers, that means the container's memory limit, not the host's.
- Keep the heap **below the compressed ordinary object pointers (compressed oops) threshold**. Under about 26 GB is safe on most systems, and the limit can be as high as about 30 GB on some. Above it, the JVM switches to 64-bit pointers and a larger heap can effectively hold *less* data.

Custom settings go in a file under `jvm.options.d/`. Never edit the root `jvm.options` file.

```text
# config/jvm.options.d/heap.options
-Xms16g
-Xmx16g
```

| Install type | Directory |
| --- | --- |
| tar.gz / zip | `config/jvm.options.d/` |
| Debian / RPM | `/etc/elasticsearch/jvm.options.d/` |
| Docker | Bind-mount into `/usr/share/elasticsearch/config/jvm.options.d/` |

Verify compressed oops is enabled:

```http
GET _nodes/_all/jvm?filter_path=nodes.*.name,nodes.*.jvm.mem.heap_max_in_bytes,nodes.*.jvm.using_compressed_ordinary_object_pointers
```

### 3. Bigger is not better

A 64 GB machine with a 30 GB heap leaves about 34 GB for the filesystem cache. A 128 GB machine still benefits from a heap of about 30 GB. The extra RAM goes to the filesystem cache, or you can run more, smaller nodes.

## Disable swapping

If the OS swaps part of the JVM heap to disk, garbage collection can take seconds instead of milliseconds, and nodes can drop out of the cluster. On self-managed nodes, use one of:

- **Disable swap entirely** (`swapoff -a`, and remove swap entries from `/etc/fstab`). This is the preferred option on dedicated hosts.
- **Set `vm.swappiness=1`** to reduce swapping.
- **Lock the heap in memory** with `bootstrap.memory_lock: true` in `elasticsearch.yml`. This also requires the OS to allow memory locking, for example `LimitMEMLOCK=infinity` for systemd or `ulimit -l unlimited`.

Check that memory locking took effect:

```http
GET _nodes?filter_path=**.mlockall
```

## Circuit breakers

Circuit breakers stop requests that would push the heap toward an `OutOfMemoryError`. When a breaker trips, the request fails with a `circuit_breaking_exception` (HTTP `429`) instead of crashing the node.

| Breaker | Setting | Default | Guards against |
| --- | --- | --- | --- |
| Parent | `indices.breaker.total.limit` | 95% of heap (with real-memory tracking) | Total memory across all breakers |
| Field data | `indices.breaker.fielddata.limit` | 40% of heap | Loading fielddata into the heap |
| Request | `indices.breaker.request.limit` | 60% of heap | Per-request structures such as aggregation buckets |
| In-flight requests | `network.breaker.inflight_requests.limit` | 100% of heap (capped by parent) | Size of incoming transport and HTTP requests |
| Script compilation | `script.max_compilations_rate` | `150/5m` | Too many script compilations |

By default the parent breaker uses **real memory usage** (`indices.breaker.total.use_real_memory: true`), so it reflects actual heap usage, not just estimates.

Inspect breaker state:

```http
GET _nodes/stats/breaker
```

Frequent breaker trips are a symptom. Don't just raise the limits. Find the request that causes them, such as a huge `terms` aggregation, a very large `size`, or fielddata on a `text` field.

## Fielddata vs doc values

Sorting, aggregating and scripting need **column-oriented** access: given a document, what is its value? The inverted index answers the opposite question.

- **Doc values** are on-disk columnar structures built at index time. They are on by default for almost all field types except `text`. They live in the filesystem cache, **not on the heap**.
- **Fielddata** is an in-heap structure built at query time, and only `text` fields need it. It is **disabled by default** because it can consume huge amounts of heap.

```http
PUT /products/_mapping
{
  "properties": {
    "name": {
      "type": "text",
      "fields": {
        "raw": { "type": "keyword" }
      }
    }
  }
}
```

Instead of enabling `fielddata: true` on `name`, aggregate and sort on `name.raw`, which uses doc values. Enabling fielddata on a `text` field is almost always the wrong fix.

## Garbage collection

Elasticsearch ships with a bundled JDK and a G1GC configuration tuned for it. In most cases:

- **Don't change the GC settings.** Tuning GC flags rarely helps and often hurts.
- Watch **old-generation GC frequency and duration**. Long or frequent old-gen collections mean the heap is under sustained pressure.
- Watch `heap.percent`. A heap that stays above about 85% and doesn't drop after collections indicates high JVM memory pressure.

```http
GET _cat/nodes?v&h=name,heap.percent,heap.max,ram.percent,ram.max

GET _nodes/stats/jvm?filter_path=nodes.*.name,nodes.*.jvm.mem.pools.old,nodes.*.jvm.gc
```

## Reducing heap pressure

When heap pressure is high, look for the cause before adding memory:

| Cause | Fix |
| --- | --- |
| Too many shards per node | Each shard costs heap. Consolidate small indices and right-size with ILM rollover |
| Large or high-cardinality aggregations | Reduce `size`, use `composite` aggregations for pagination, pre-aggregate |
| Deep pagination (`from` + `size`) | Use `search_after` with a point in time (PIT) |
| Fielddata on `text` fields | Use a `keyword` sub-field instead |
| Huge bulk requests | Reduce bulk request size |
| Expensive scripts | Precompute values at index time |
| Open scroll contexts | Clear scrolls promptly. Prefer PIT + `search_after` |

## Key takeaways

- Two consumers share RAM: the JVM heap and the filesystem cache. Both matter.
- Use the automatic heap size where possible. If you override it, set `Xms = Xmx`, at most 50% of RAM, and below the compressed oops threshold (about 26–30 GB).
- Disable swap or use `bootstrap.memory_lock` on self-managed nodes.
- Circuit breakers fail requests before they crash the node. Treat trips as a signal.
- Doc values live on disk and in the filesystem cache. Fielddata lives on the heap and should rarely be enabled.

**Next:** [Query and indexing performance optimization](../28-query-and-indexing-performance/).

## Official documentation

- [JVM settings](https://www.elastic.co/docs/reference/elasticsearch/jvm-settings)
- [Circuit breaker settings](https://www.elastic.co/docs/reference/elasticsearch/configuration-reference/circuit-breaker-settings)
- [Disable swapping](https://www.elastic.co/docs/deploy-manage/deploy/self-managed/setup-configuration-memory)
- [Troubleshoot high JVM memory pressure](https://www.elastic.co/docs/troubleshoot/elasticsearch/high-jvm-memory-pressure)
