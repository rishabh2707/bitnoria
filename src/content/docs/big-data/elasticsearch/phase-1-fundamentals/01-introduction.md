---
title: What is Elasticsearch?
description: Understand what Elasticsearch is, how it is built on Apache Lucene, and where it fits compared to relational databases.
---

**Phase 1 – Fundamentals.** The goal of this phase is to understand how Elasticsearch stores and searches data. By the end you will know what a document, an index and a mapping are, how an inverted index makes full-text search fast, why `text` and `keyword` fields behave differently, and how to create, read, update and delete data.

## What is Elasticsearch?

Elasticsearch is a distributed search and analytics engine built on top of **Apache Lucene**. It stores JSON documents, indexes every field so it can be searched, and exposes all of its functionality through a REST API.

In practice, Elasticsearch is used for three broad kinds of workload:

- **Search:** full-text search in websites, product catalogs, documentation and enterprise content.
- **Analytics:** aggregating large volumes of logs, metrics, traces and events in near real time.
- **Vector and AI search:** storing embeddings and running semantic, hybrid and retrieval-augmented generation (RAG) workloads.

## Lucene and Elasticsearch

Lucene is a Java library that implements the core data structures of search: inverted indexes, doc values, BKD trees for numbers and geo data, HNSW graphs for vectors, and relevance scoring. Lucene runs inside a single process and knows nothing about networks or clusters.

Elasticsearch adds everything needed to run Lucene as a service:

| Concern | Lucene | Elasticsearch |
| --- | --- | --- |
| Indexing and search data structures | ✅ | Uses Lucene |
| JSON documents and REST API | ❌ | ✅ |
| Distribution across many machines (shards) | ❌ | ✅ |
| Replication and failover | ❌ | ✅ |
| Cluster coordination and metadata | ❌ | ✅ |
| Query DSL, aggregations, ES\|QL | ❌ | ✅ |
| Security, lifecycle management, snapshots | ❌ | ✅ |

Each Elasticsearch **shard** is a self-contained Lucene index. You will study shards in detail in Phase 4.

## A simple mental model

```mermaid
flowchart LR
    App["Application / Kibana"] -->|"HTTP + JSON"| ES["Elasticsearch cluster"]
    ES --> I1["Index: products"]
    ES --> I2["Index: app-logs"]
    I1 --> S1["Shard 0 (Lucene index)"]
    I1 --> S2["Shard 1 (Lucene index)"]
```

- A **cluster** is a group of nodes that work together.
- An **index** is a logical collection of documents, similar to a table.
- A **document** is a JSON object, similar to a row.
- A **shard** is a physical slice of an index, stored as a Lucene index.

## Talking to Elasticsearch

Every operation is an HTTP request. To index a document:

```http
PUT /products/_doc/1
{
  "name": "Wireless Noise Cancelling Headphones",
  "brand": "Sonora",
  "price": 199.99
}
```

To search:

```http
GET /products/_search
{
  "query": {
    "match": { "name": "headphones" }
  }
}
```

The same API is used by Kibana Dev Tools, `curl`, and the official language clients (Java, Python, JavaScript, Go, .NET, PHP, Ruby, Rust).

## Near real-time search

Elasticsearch is described as **near real-time (NRT)**. A newly indexed document becomes visible to search after the next **refresh**, which by default happens about every second on indices that are receiving searches. Reading a single document by ID with the GET API is real-time and does not wait for a refresh.

This one-second delay is a deliberate trade-off: creating searchable Lucene segments is expensive, so Elasticsearch batches it. Refresh, flush and merge are covered in Phase 4.

## Elasticsearch vs a relational database

| | Relational database | Elasticsearch |
| --- | --- | --- |
| Data model | Normalized tables, rows, foreign keys | Denormalized JSON documents |
| Schema | Defined up front, enforced strictly | Mappings, can be dynamic |
| Primary strength | Transactions, joins, consistency | Full-text search, relevance, aggregations at scale |
| Transactions | Multi-row ACID transactions | Single-document atomicity only |
| Joins | Native | Limited (nested, join field, ES\|QL `LOOKUP JOIN`) |
| Scaling | Usually vertical, sharding is extra work | Horizontal sharding built in |
| Search visibility | Immediately after commit | After refresh (near real-time) |

Elasticsearch is frequently used **alongside** a relational or transactional database rather than instead of it. A common architecture keeps the database as the source of truth and synchronizes data into Elasticsearch for search.

```mermaid
flowchart LR
    DB["Primary database (source of truth)"] -->|"CDC / sync job"| ES["Elasticsearch (search index)"]
    User["User"] -->|"writes"| DB
    User -->|"search"| ES
```

## Where it fits in the Elastic Stack

Elasticsearch is the storage and query engine at the center of the Elastic Stack:

- **Kibana** – UI for exploring data, dashboards, and the Dev Tools console.
- **Elastic Agent, Beats, Logstash, OpenTelemetry** – collect and ship data.
- **Ingest pipelines** – transform documents inside Elasticsearch before indexing.
- **Solutions** – Search, Observability and Security are built on top of Elasticsearch.

Elasticsearch can be run self-managed, on Elastic Cloud Hosted, on Kubernetes with ECK, or as Elastic Cloud Serverless. This course uses a local self-managed setup, and the APIs it teaches apply across all of them, with a few operational APIs unavailable on Serverless.

## When is Elasticsearch a good fit?

Good fit:

- Full-text search with relevance ranking, typo tolerance and highlighting.
- Filtering and faceting over many fields.
- Log, metric and event analytics over large, append-heavy data.
- Vector, semantic and hybrid search.

Poor fit:

- Being the only store for data that needs multi-document transactions.
- Heavily relational data that depends on arbitrary joins.
- Workloads that require a write to be searchable immediately on every request.

## Key takeaways

- Elasticsearch is a distributed search and analytics engine built on Apache Lucene.
- It stores JSON documents in indices, and splits each index into shards that are Lucene indices.
- All interaction happens through a REST API with JSON request bodies.
- Search is near real-time: new documents appear after a refresh, about every second by default.
- It complements, rather than replaces, transactional databases.

**Next:** [Setting up Elasticsearch locally](../02-local-setup/).

## Official documentation

- [Elasticsearch documentation](https://www.elastic.co/docs/solutions/search)
- [Distributed architecture](https://www.elastic.co/docs/deploy-manage/distributed-architecture)
- [Near real-time search](https://www.elastic.co/docs/manage-data/data-store/near-real-time-search)
