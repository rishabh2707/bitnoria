---
title: Hot Threads and Slow Logs
description: Diagnose busy nodes and expensive queries with the hot threads API, the tasks API, thread pool stats and search and indexing slow logs.
---

When a cluster becomes slow, you need to answer two questions quickly:

1. **What is the node busy doing right now?** Use hot threads, tasks and thread pools.
2. **Which requests are expensive?** Use slow logs and the profile API.

This lesson covers the tools you reach for during a performance incident.

## A troubleshooting flow

```mermaid
flowchart TD
  A["Symptom: high latency or high CPU"] --> B["GET _cat/nodes: which node is hot?"]
  B --> C["GET _nodes/NODE/hot_threads: what code is running?"]
  B --> D["GET _cat/thread_pool: queues and rejections?"]
  C --> E["GET _tasks?detailed: which requests?"]
  E --> F["Slow logs: which queries and docs are slow over time?"]
  F --> G["Profile API: why is this query slow?"]
```

Start broad by finding the busy node, then narrow down to threads, then tasks, then individual requests.

## Step 1: find the hot node

```http
GET _cat/nodes?v&h=name,node.role,cpu,load_1m,heap.percent,ram.percent&s=cpu:desc
```

One node far busier than the others usually points to **hot spotting**. Causes include an uneven shard distribution, a shard that gets most of the traffic, or a client that sends all requests to one node.

## Step 2: hot threads

The **nodes hot threads API** samples the threads on each node and reports the ones using the most CPU, along with their stack traces:

```http
GET _nodes/hot_threads

GET _nodes/node-1/hot_threads?threads=5&interval=1s&type=cpu
```

| Parameter | Default | Meaning |
| --- | --- | --- |
| `threads` | `3` | Number of hot threads to report per node |
| `interval` | `500ms` | Sampling interval |
| `type` | `cpu` | `cpu`, `wait`, `block`, `mem` (allocations) or `gpu` |
| `ignore_idle_threads` | `true` | Skip idle threads |
| `snapshots` | `10` | Number of stack samples taken |

The response is **plain text**, not JSON:

```text
::: {node-1}{...}{10.0.0.11}
   Hot threads at 2026-12-21T10:20:00Z, interval=1s, busiestThreads=3:

   92.4% [cpu=92.4%, other=0.0%] (924ms out of 1s) cpu usage by thread
     'elasticsearch[node-1][search][T#4]'
     10/10 snapshots sharing following 22 elements
       org.apache.lucene.search.WildcardQuery...
       org.apache.lucene.search.MultiTermQuery...
```

The thread name tells you the thread pool. The stack tells you what work is running.

| Thread name contains | Likely cause |
| --- | --- |
| `[search]` | Expensive queries: wildcards, regex, scripts, large aggregations |
| `[write]` | Heavy indexing, complex ingest pipelines, analysis |
| `Lucene Merge Thread` | Segment merging after heavy indexing |
| `[refresh]` / `[flush]` | Very frequent refreshes or flushes |
| `[management]` | Stats calls, often monitoring tools polling too often |
| GC-related or many `wait` / `block` | Memory pressure or lock contention |

Run hot threads several times. A single sample can mislead, but a pattern that repeats is a reliable signal.

## Step 3: thread pools and tasks

Thread pool queues and rejections show whether the node is falling behind:

```http
GET _cat/thread_pool/search,write?v&h=node_name,name,active,queue,rejected,completed
```

A growing `queue` means requests are waiting. A rising `rejected` count means clients are receiving `429` errors.

The **tasks API** shows what is running right now, including long-running searches and reindexes:

```http
GET _tasks?actions=*search*&detailed=true

GET _cat/tasks?v&s=running_time:desc
```

With `detailed=true`, search tasks include a description of the request. Cancel a runaway task:

```http
POST _tasks/oTUltX4IQMOUUVeiohTt8A:98765/_cancel
```

If clients send the **`X-Opaque-Id`** header, it appears in tasks and slow logs. That makes it easy to trace a slow request back to the application, service or user that sent it.

## Slow logs

Hot threads and tasks show *current* activity. **Slow logs** record expensive operations over time, so you can find the worst queries after an incident.

Slow logs are **index-level settings**, configured per index (or through an index template), with one threshold per log level. **All thresholds default to `-1` (disabled).**

### Search slow log

Search runs in two phases on each shard, and each has its own thresholds:

- **query** phase: finding matching documents and scoring them.
- **fetch** phase: loading `_source`, highlights and other fields for the top hits.

```http
PUT /products/_settings
{
  "index.search.slowlog.threshold.query.warn": "5s",
  "index.search.slowlog.threshold.query.info": "2s",
  "index.search.slowlog.threshold.query.debug": "1s",
  "index.search.slowlog.threshold.query.trace": "500ms",
  "index.search.slowlog.threshold.fetch.warn": "1s",
  "index.search.slowlog.threshold.fetch.info": "800ms",
  "index.search.slowlog.include.user": true
}
```

Search slow logs are recorded **per shard**. A search across 10 shards that is slow everywhere can produce 10 entries. Each entry includes the shard, the time taken, total hits and the query source.

### Indexing slow log

```http
PUT /products/_settings
{
  "index.indexing.slowlog.threshold.index.warn": "10s",
  "index.indexing.slowlog.threshold.index.info": "5s",
  "index.indexing.slowlog.threshold.index.debug": "2s",
  "index.indexing.slowlog.source": "1000",
  "index.indexing.slowlog.reformat": true
}
```

- `source` sets how many characters of `_source` are logged (1000 by default). Set it to `false` or `0` to log none, or `true` to log the whole document.
- `reformat: true` puts the source on a single line.

Slow indexing of individual documents often points to very large documents, expensive ingest processing, or mapping explosions.

### Where the logs go

On self-managed clusters, slow logs are written to separate files in the logs directory, for example `<cluster>_index_search_slowlog.json` and `<cluster>_index_indexing_slowlog.json`. On Elastic Cloud Hosted, you can ship them to a monitoring deployment with logs and metrics enabled.

Recent 9.x releases add a **query logging** feature, in technical preview, that is intended to replace the search slow log for search activity. The indexing slow log remains the tool for indexing.

### Choosing thresholds

- Start from your **latency objectives**. If p99 search latency should be 500 ms, a `warn` at 2s and `info` at 1s catches real outliers.
- Avoid very low thresholds such as `0ms` in production. Logging every request adds I/O and noise. Turn them on briefly for targeted debugging.
- Set thresholds in your **index templates**, so new indices, including rollover indices, get them automatically.

## From slow log to fix

Once a slow log shows you a slow query, the profile API shows where it spends time. That is covered in the [performance optimization](../28-query-and-indexing-performance/) lesson:

```http
GET /products/_search
{
  "profile": true,
  "query": { "wildcard": { "name": "*shoe*" } }
}
```

Common culprits found this way include leading wildcards, regex queries, `script_score` over large result sets, deep pagination with `from` + `size`, and high-cardinality `terms` aggregations.

## Key takeaways

- Work from node to thread to task to request: `_cat/nodes`, then `hot_threads`, then `_tasks`, then slow logs, then `profile`.
- Hot threads output is text. Thread names reveal the pool: search, write, merge or management.
- Thread pool `queue` and `rejected` counts show backpressure. Rejections become `429` errors for clients.
- Slow logs are per-index settings and disabled by default. Search slow logs are recorded per shard and split into query and fetch phases.
- Use `X-Opaque-Id` to tie slow operations back to their source.

**Next:** [JVM heap and memory management](../27-jvm-heap-and-memory-management/).

## Official documentation

- [Nodes hot threads API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-nodes-hot-threads)
- [Slow log settings](https://www.elastic.co/docs/reference/elasticsearch/index-settings/slow-log)
- [Task management API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-tasks-list)
- [Troubleshoot high CPU usage](https://www.elastic.co/docs/troubleshoot/elasticsearch/high-cpu-usage)
