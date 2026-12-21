---
title: Query and Indexing Performance Optimization
description: Practical techniques to speed up searches and indexing, including caching, data modeling, shard sizing, index sorting and the profile API, plus a production checklist.
---

Performance tuning in Elasticsearch is mostly about **doing less work per request**. Search less data, compute less at query time, and avoid fighting the caches. Hardware helps, but data modeling and query design usually matter more.

This lesson brings together the earlier lessons into concrete techniques, then ends with a checklist you can use in production reviews.

## Measure first

Don't optimise blindly. Get a baseline:

- **Latency percentiles** (p50, p95, p99) and throughput for representative queries.
- **Indexing rate** and bulk rejection counts.
- **Node metrics**: CPU, heap, disk I/O and filesystem cache hit behaviour.
- **Slow logs** to find the worst queries, and **hot threads** to see what nodes are busy doing. See [the previous lessons](../26-hot-threads-and-slow-logs/).

Then explain a specific slow query with the **profile API**:

```http
GET /products/_search
{
  "profile": true,
  "query": {
    "bool": {
      "must":   [ { "match": { "name": "running shoe" } } ],
      "filter": [ { "term": { "category": "footwear" } } ]
    }
  },
  "aggs": { "brands": { "terms": { "field": "brand" } } }
}
```

The response breaks down time per shard, per query component (for example `TermQuery` or `BooleanQuery`) and per aggregation. Profiling adds significant overhead, so compare **relative** costs, not absolute times. Kibana's **Search Profiler** visualises the same output.

## Search performance

### Put non-scoring clauses in filter context

Clauses in `filter` and `must_not` don't compute scores and can be cached in the **node query cache**:

```http
GET /products/_search
{
  "query": {
    "bool": {
      "must":   [ { "match": { "description": "waterproof" } } ],
      "filter": [
        { "term":  { "in_stock": true } },
        { "range": { "price": { "lte": 150 } } }
      ]
    }
  }
}
```

A common mistake is putting exact-match conditions in `must`. Filters are cheaper and can be reused across requests.

### Make date ranges cacheable

Queries that use `now` change every millisecond, so they can't be cached. Round them:

```json
{ "range": { "created_at": { "gte": "now-1h/m", "lte": "now/m" } } }
```

All requests within the same minute now share a cache entry.

### Use the right field types

- Map identifiers such as SKUs, order IDs and status codes as **`keyword`**, even if they look numeric, when you only use `term` lookups and never `range` queries. `term` queries on keywords are often faster than on numeric fields.
- Use `constant_keyword` for a field that has the same value for every document in an index.
- Use `index_prefixes` for prefix-heavy text search and `index_phrases` for frequent phrase queries without slop.

### Search fewer fields

Each field a `multi_match` or `query_string` targets adds cost. Combine fields at index time with `copy_to` and query one field:

```http
PUT /products_v3
{
  "mappings": {
    "properties": {
      "name":        { "type": "text", "copy_to": "search_all" },
      "description": { "type": "text", "copy_to": "search_all" },
      "search_all":  { "type": "text" }
    }
  }
}
```

### Pre-compute instead of scripting

Scripts in queries, sorts and aggregations run per document at query time. If a value is known when you index, store it:

- Instead of a `range` aggregation over `price` on every request, index a `price_bucket` keyword such as `"50-100"` and use a `terms` aggregation.
- Instead of `script_score` computing popularity, index a `popularity` field and use `rank_feature` or `field_value_factor`.

### Avoid expensive query patterns

| Pattern | Why it hurts | Alternative |
| --- | --- | --- |
| Leading wildcard `*shoe` | Scans the whole term dictionary | `ngram` analyzer, or the `wildcard` field type |
| `regexp` on large fields | Similar term enumeration | Normalise or pre-index the data |
| Deep `from` + `size` | Each shard sorts `from + size` hits | `search_after` + point in time |
| Huge `terms` aggregation `size` | Heap and network usage | `composite` aggregation with pagination |
| Nested and parent-child joins | Several times to hundreds of times slower | Denormalise where possible |

### Use the caches

- **Shard request cache**: caches whole responses for `size: 0` requests, typically aggregation dashboards, per shard. It is invalidated on refresh, so it works best on indices that change rarely.
- **Node query cache**: caches filter results per segment.
- **Filesystem cache**: keep at least half of RAM for it. See the [JVM lesson](../27-jvm-heap-and-memory-management/).
- Use a consistent **`preference`** value, such as a session ID, so a user's repeated queries hit the same shard copies and their warm caches.

### Index sorting

If most queries filter or sort on the same fields, sorting segments at index time lets Lucene terminate early:

```http
PUT /app-logs-sorted
{
  "settings": {
    "index": {
      "sort.field": ["@timestamp"],
      "sort.order": ["desc"]
    }
  },
  "mappings": {
    "properties": { "@timestamp": { "type": "date" } }
  }
}
```

Index sorting makes indexing slightly slower, and it can only be set when you create the index.

### Force merge read-only indices

After an index stops receiving writes, for example after ILM rollover, merging it down to one segment makes searches more efficient:

```http
POST /app-logs-2026.11/_forcemerge?max_num_segments=1
```

**Never force merge an index that is still being written to.** Very large merged segments are not merged again efficiently, and performance can get worse.

## Shard sizing

Shard count affects both search and indexing:

- Aim for **shards between about 10 GB and 50 GB**, and keep them below about 200 million documents per shard.
- **Too many small shards** waste heap and cluster-state overhead and add per-shard search cost.
- **Too few, very large shards** slow down recovery and relocation and limit parallelism.
- For time-series data, let **ILM rollover** control shard size with `max_primary_shard_size`.
- Add **replicas** for search throughput and availability, but remember that every copy also costs indexing work.

## Indexing performance

The bulk indexing lesson covered most of these. In summary:

- Use the **Bulk API** with benchmarked request sizes and concurrent workers, and back off on `429`.
- **Raise `refresh_interval`** (for example to `30s`) on indices that are written heavily. Set it to `-1` during initial loads.
- **Set replicas to 0** for one-time initial loads, then restore them.
- **Use auto-generated IDs** when you don't need upserts.
- **Avoid mapping explosion**. Use explicit mappings, `dynamic: strict` or `false` where appropriate, and `flattened` for arbitrary keys.
- **Disable unneeded features**: `index: false` for fields you never search, `doc_values: false` for fields you never sort or aggregate, and `norms: false` for text fields that don't need length normalisation.
- **Give the indexing buffer room** on heavy-indexing nodes. `indices.memory.index_buffer_size` defaults to 10% of heap, shared across active shards. Gains beyond about 512 MB per actively indexing shard are rare.
- **Use fast local SSDs**. Merges and translog writes are I/O-heavy.
- **Separate read and write load** if needed. For example, use cross-cluster replication to a follower cluster that serves searches.

## Production performance checklist

| Area | Check | Good state |
| --- | --- | --- |
| Queries | Exact-match clauses | In `filter`, not `must` |
| Queries | Date ranges using `now` | Rounded (`now/m`, `now-1d/d`) |
| Queries | Wildcards and regex | No leading wildcards on hot paths |
| Queries | Pagination | `search_after` + PIT beyond the first pages |
| Queries | Scripts | Moved to index time where possible |
| Mapping | IDs and codes | `keyword` |
| Mapping | Dynamic mapping | Controlled: explicit mappings or `dynamic: strict` |
| Mapping | Sort and aggregation on text | Via `keyword` sub-field, never `fielddata` |
| Mapping | Multi-field search | `copy_to` a combined field |
| Shards | Shard size | ~10–50 GB, under ~200M docs |
| Shards | Shards per node | Not excessive. Small indices consolidated |
| Lifecycle | Time-series data | Data streams + ILM rollover |
| Lifecycle | Read-only indices | Force merged |
| Indexing | Bulk size and concurrency | Benchmarked. `429`s retried with backoff |
| Indexing | `refresh_interval` | Tuned to freshness needs |
| Memory | Heap | Auto-sized, or ≤50% RAM and below the oops threshold |
| Memory | Swap | Disabled or `memory_lock` |
| Memory | Filesystem cache | At least half of RAM available |
| Observability | Slow logs | Enabled via templates with sensible thresholds |
| Observability | Client tracing | `X-Opaque-Id` set by applications |
| Safety | Search timeouts | `search.default_search_timeout` configured |

## Key takeaways

- Measure with percentiles, slow logs and the profile API before tuning.
- Filter context, rounded dates and consistent `preference` values make caching effective.
- Pre-compute at index time instead of scripting at query time. Denormalise when joins become a bottleneck.
- Right-size shards (about 10–50 GB) and use ILM rollover to keep them there.
- For indexing, bulk with backpressure, relax refresh and replicas during loads, and turn off features you don't need.

**Next:** [Vector search](../../phase-6-modern-search/29-vector-search/).

## Official documentation

- [Tune for search speed](https://www.elastic.co/docs/deploy-manage/production-guidance/optimize-performance/search-speed)
- [Tune for indexing speed](https://www.elastic.co/docs/deploy-manage/production-guidance/optimize-performance/indexing-speed)
- [Size your shards](https://www.elastic.co/docs/deploy-manage/production-guidance/optimize-performance/size-shards)
- [Search profile API](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/search-profile)
