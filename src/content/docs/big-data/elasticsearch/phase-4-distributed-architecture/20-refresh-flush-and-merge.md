---
title: Refresh, Flush and Merge
description: Learn the three background operations that make documents searchable, durable in Lucene, and efficiently stored.
---

Three background operations control a document's life inside a shard. They are easy to confuse:

| Operation | Purpose | What it does | Default trigger |
| --- | --- | --- | --- |
| **Refresh** | Makes recent writes **searchable** | Writes the in-memory buffer to a new segment and opens it for search | Every 1 second, on shards that have received a search recently |
| **Flush** | Makes recent writes **durable in Lucene** and trims the translog | Performs a Lucene commit (fsync of segments) and starts a new translog generation | Automatically, when the translog grows too large |
| **Merge** | Keeps the **segment count** manageable | Combines smaller segments into larger ones and drops deleted documents | Continuously, in the background |

## Refresh: near real-time search

When the primary or a replica indexes a document, the document goes into an in-memory **indexing buffer**, and the operation is appended to the **translog**. At this point it is not yet visible to searches.

A **refresh** turns the buffer into a new Lucene **segment** and opens it for search. The new segment goes to the filesystem cache. It is not fsynced to disk, which keeps a refresh cheap compared with a full commit.

```mermaid
flowchart LR
  W["Index request"] --> B["In-memory buffer"]
  W --> T["Translog (on disk)"]
  B -- "refresh (~1s)" --> S["New segment in filesystem cache (searchable)"]
  S -- "flush (Lucene commit)" --> D["Segments fsynced to disk"]
  D -. "translog trimmed" .-> T
```

This is why Elasticsearch is called **near real-time**. By default, a document becomes searchable within about one second of being indexed.

:::note
A **get by ID** (`GET /products/_doc/sku-1001`) is real time. It can return a document that has not been refreshed yet. Only *searches* wait for a refresh.
:::

### Refresh settings

```http
PUT /products/_settings
{
  "index": { "refresh_interval": "30s" }
}
```

- The default is `1s`. Setting `-1` disables periodic refresh, which is useful during a large one-time bulk load. Restore the setting afterwards.
- **Search-idle shards.** If you have *not* set `refresh_interval` explicitly, a shard that has received no searches for `index.search.idle.after` (default `30s`) stops refreshing periodically. The next search on that shard triggers a refresh and waits for it. This saves resources on write-heavy indices that are searched rarely. Setting `refresh_interval` explicitly turns this behaviour off.
- Every refresh creates a segment. Frequent refreshes during heavy indexing create many tiny segments, and merges have to clean those up later. Raising `refresh_interval` is one of the most effective indexing-throughput tweaks (see lesson 28).

### Controlling visibility per request

```http
POST /products/_doc?refresh=wait_for
{
  "name": "Pulse Clip-On Speaker",
  "price": 74.5
}
```

| `refresh` value | Behaviour |
| --- | --- |
| *(not set / false)* | Return immediately. The document becomes visible at the next scheduled refresh. |
| `wait_for` | Wait for the next scheduled refresh before responding. Does not force an extra refresh. |
| `true` | Force an immediate refresh of the affected shards. This is expensive under load, so avoid it in production code paths. |

You can also call `POST /products/_refresh` manually. That is handy in tests, but production code should rarely need it.

## Flush: Lucene commit and translog trim

Refreshed segments live in the filesystem cache. If the machine crashed now, those segments might be lost. That is acceptable because every operation is also in the **translog**, which has been fsynced (lesson 21).

A **flush** performs a Lucene commit:

1. Refresh any remaining buffered documents into segments.
2. **fsync** all new segments to disk and write a new commit point.
3. Start a new translog generation. Operations already in the commit no longer need to be kept for crash recovery, so the old translog can be trimmed.

Elasticsearch flushes automatically, mainly when the translog reaches `index.translog.flush_threshold_size` (default `10gb`). This keeps the translog bounded so that replaying it after a restart stays fast. Manual flushing is rarely needed:

```http
POST /products/_flush
```

A manual flush is sometimes used before a planned full-cluster restart, so that shards recover from a recent commit and have little translog to replay.

:::caution
Flush is **not** what makes a write durable. Durability comes from fsyncing the translog, which by default happens on every request. Flush makes the Lucene index itself durable, so the translog doesn't need to keep growing.
:::

## Merge: keeping segments under control

Segments are **immutable**. That has several consequences:

- **Deleting** a document does not remove it from its segment. Instead, the document is marked as deleted in a per-segment *live docs* bitmap. Searches skip it, but it still uses disk space.
- **Updating** a document is a delete of the old version plus an index of a new one. The new version goes into a new segment.
- **Refreshes** keep adding new, small segments.

Every search has to visit every segment, so a growing segment count slows searches and uses more file handles and memory. **Merging** fixes this in the background. It selects several similar-sized segments, writes one larger segment that contains only their live documents, and deletes the originals once the new segment is in use.

```mermaid
flowchart LR
  A["seg_1 (2 MB)"] --> M["Merge"]
  B["seg_2 (3 MB, 20% deleted)"] --> M
  C["seg_3 (2 MB)"] --> M
  M --> N["seg_4 (≈6.4 MB, 0 deleted)"]
```

Elasticsearch uses a **tiered merge policy**. It merges segments of similar size and avoids rewriting very large segments again and again. Merges use CPU and disk I/O, and they are throttled automatically so that they don't starve indexing and search. In most cases the defaults are the right choice.

### Force merge

```http
POST /products-2025/_forcemerge?max_num_segments=1
```

Force merge rewrites a shard into a fixed number of segments. It can speed up searches and reclaim deleted-document space, but **use it only on indices that no longer receive writes**, such as a rolled-over time-series index or a finished archive:

- A force merge into one huge segment creates a segment larger than the merge policy normally produces. If you keep writing to that index, later updates and deletes pile up in that segment, and normal merging won't reclaim them efficiently.
- It is I/O-heavy. Run it off-peak.

ILM can run force merge automatically in the warm phase (lesson 24).

## Observing these operations

```http
GET _cat/segments/products?v&h=shard,prirep,segment,docs.count,docs.deleted,size,committed,searchable
GET /products/_stats/refresh,flush,merge
```

The `committed` and `searchable` columns map directly to this lesson. A segment can be **searchable but not yet committed** (refreshed, but not yet flushed).

## Key takeaways

- **Refresh** makes new documents searchable (default 1 s) by opening a new segment from the filesystem cache. Searches are near real-time, and get by ID is real time.
- If you haven't set `refresh_interval`, search-idle shards skip periodic refreshes until they are searched again.
- **Flush** is a Lucene commit plus translog trim. It is triggered mainly by translog size and is rarely called manually.
- Segments are immutable. Deletes and updates leave dead documents behind, and **merges** reclaim them.
- Use force merge only on read-only indices.

**Next:** [Translog and Lucene segments](../21-translog-and-lucene-segments/).

## Official documentation

- [Near real-time search](https://www.elastic.co/docs/manage-data/data-store/near-real-time-search)
- [Refresh API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-indices-refresh)
- [Flush API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-indices-flush)
- [Force merge API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-indices-forcemerge)
