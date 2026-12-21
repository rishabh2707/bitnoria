---
title: Cluster, Nodes and Shards
description: Learn how an Elasticsearch cluster is organized into nodes and shards, what each node role does, and how the master manages cluster state.
---

This phase covers what happens under the hood. By the end of it you should be able to explain where a document is stored, how a search reaches every shard, why a new document is not searchable straight away, and what the cluster does when a node fails. **Goal: Understand Elasticsearch internals.**

## The three building blocks

| Concept | What it is |
| --- | --- |
| **Cluster** | A group of nodes that share the same `cluster.name` and together hold all of your data. |
| **Node** | One running Elasticsearch process (one JVM). A machine usually runs one node. |
| **Shard** | A slice of an index. Each shard is a complete Lucene index stored on one node. |

An index is a logical name. Physically, its documents are split across one or more **primary shards**, and each primary can have **replica** copies. Elasticsearch decides which node holds each shard copy and moves copies around as nodes join or leave.

```mermaid
flowchart TB
  subgraph Cluster["Cluster: shop-prod"]
    subgraph N1["Node 1"]
      P0["products P0"]
      R1["products R1"]
    end
    subgraph N2["Node 2"]
      P1["products P1"]
      R2["products R2"]
    end
    subgraph N3["Node 3"]
      P2["products P2"]
      R0["products R0"]
    end
  end
```

In this example `products` has three primaries (P0–P2) and one replica of each (R0–R2). No node holds both a primary and its own replica.

:::note
On **Elastic Cloud Serverless**, Elastic manages nodes, shards and replicas for you. Many of the settings in this phase are not available there, but the concepts still explain how your queries behave.
:::

## Why shards exist

One Lucene index on one machine is limited by that machine's disk, memory and CPU. Shards give Elasticsearch two things:

- **Horizontal scale.** You can spread an index across many nodes and add capacity by adding nodes.
- **Parallelism.** A search runs on every relevant shard at the same time, and the results are merged.

Shards also cost something. Each one uses file handles, memory and cluster-state space, and each one adds work to every search. Many tiny shards usually perform worse than fewer shards of a reasonable size. Lesson 18 covers shard sizing.

## Node roles

Each node has a list of roles in `node.roles` in `elasticsearch.yml`. If you don't set the list, the node gets every default role. Small clusters often run that way. Larger clusters give nodes dedicated roles.

```yaml
# elasticsearch.yml — a dedicated master-eligible node
node.roles: [ master ]
```

| Role | Responsibility |
| --- | --- |
| `master` | Eligible to be elected master. The master manages cluster state: index creation, mappings, shard allocation and node membership. |
| `voting_only` | A master-eligible node that votes in elections but can never become master. Use it together with `master`. |
| `data` | Holds shards and runs indexing, search and aggregations. This is the generic data role. |
| `data_content` | Data node for long-lived content that isn't time series, such as a product catalog. |
| `data_hot` / `data_warm` / `data_cold` / `data_frozen` | Data tiers for time-series data, from fast, frequently queried storage down to cheap, rarely queried storage. Used with index lifecycle management (ILM). |
| `ingest` | Runs ingest pipelines that transform documents before they are indexed. |
| `ml` | Runs machine learning jobs and trained-model inference. |
| `remote_cluster_client` | Connects to remote clusters for cross-cluster search and replication. |
| `transform` | Runs transforms. |

A node with an empty role list, `node.roles: [ ]`, is a **coordinating-only node**. It holds no data and cannot become master. It receives client requests, routes them to the right data nodes and merges their results. Every node acts as a coordinator for requests it receives. A coordinating-only node just does nothing else.

:::tip
A common production layout is three dedicated master nodes, a set of data nodes (often split into tiers), and optionally coordinating-only or ingest nodes in front of them. Dedicated masters stay responsive because heavy queries never run on them.
:::

## The elected master and cluster state

The **cluster state** is the shared metadata that every node needs. It includes:

- Cluster and index settings, mappings, templates and aliases.
- The list of nodes in the cluster.
- The **routing table**: which node holds each shard copy and whether that copy is started, initializing, relocating or unassigned.

Only the elected master changes the cluster state. It publishes each new version to all nodes, and the change is committed once a majority of master-eligible nodes accept it. Data nodes never coordinate shard placement among themselves. They follow the routing table that the master publishes.

### Master election basics

- Master-eligible nodes elect a master by **quorum**: a majority of the *voting configuration*. Elasticsearch manages the voting configuration automatically.
- With **three** master-eligible nodes, the cluster survives the loss of any one of them. With two, losing either one stops the cluster from electing a master. That is why three is the usual minimum.
- `discovery.seed_hosts` tells a node where to look for other nodes.
- `cluster.initial_master_nodes` is used **only once**, to bootstrap a brand-new cluster. Remove it after the cluster has formed.

```mermaid
sequenceDiagram
  participant C as Client
  participant M as Elected master
  participant D1 as Data node 1
  participant D2 as Data node 2
  C->>M: PUT /products (create index)
  M->>M: Build new cluster state (metadata + routing table)
  M->>D1: Publish cluster state vN
  M->>D2: Publish cluster state vN
  D1-->>M: Ack
  D2-->>M: Ack
  M->>D1: Commit vN
  M->>D2: Commit vN
  D1->>D1: Create assigned shard copies
  D2->>D2: Create assigned shard copies
  M-->>C: acknowledged: true
```

A cluster state that changes too often, or grows too large, slows the whole cluster. Common causes are mapping explosions and tens of thousands of indices. Keep both under control.

## Creating an index with explicit shards

```http
PUT /products
{
  "settings": {
    "number_of_shards": 3,
    "number_of_replicas": 1
  }
}
```

Since Elasticsearch 7.0, a new index gets **1 primary and 1 replica** unless you specify otherwise. You can change `number_of_replicas` at any time. `number_of_shards` is fixed when the index is created. To change it later you must use the split or shrink APIs, or reindex.

## Inspecting the cluster with `_cat` APIs

The `_cat` APIs return plain-text tables meant for humans. Add `?v` to include column headers.

```http
GET _cat/nodes?v&h=name,node.role,master,heap.percent,disk.used_percent
```

```text
name    node.role master heap.percent disk.used_percent
es-m1   m         *               31              12.40
es-m2   m         -               28              12.38
es-m3   m         -               30              12.41
es-d1   dh        -               62              48.10
es-d2   dh        -               58              47.92
```

In `node.role`, each letter is one role: `m` is master, `d` is data, `h` is data_hot, `i` is ingest, and so on. The `*` in the `master` column marks the elected master.

```http
GET _cat/shards/products?v
```

```text
index    shard prirep state   docs  store ip         node
products 0     p      STARTED 41023 18.2mb 10.0.0.11 es-d1
products 0     r      STARTED 41023 18.2mb 10.0.0.12 es-d2
products 1     p      STARTED 40877 18.0mb 10.0.0.12 es-d2
products 1     r      STARTED 40877 18.0mb 10.0.0.11 es-d1
products 2     p      STARTED 40990 18.1mb 10.0.0.11 es-d1
products 2     r      STARTED 40990 18.1mb 10.0.0.12 es-d2
```

Other APIs worth knowing:

| API | Use |
| --- | --- |
| `GET _cluster/health` | Overall status (green, yellow or red) and counts of active, initializing and unassigned shards. |
| `GET _cat/indices?v` | Health, document count and size of each index. |
| `GET _cat/allocation?v` | Shard count and disk usage per node. |
| `GET _cat/master?v` | The current elected master. |
| `GET _cluster/state/metadata,routing_table` | The raw cluster state. It can be large, so filter it. |

## Cluster health in one table

| Status | Meaning |
| --- | --- |
| `green` | All primary and replica shards are assigned. |
| `yellow` | All primaries are assigned, but at least one replica is not. All data is searchable, but redundancy is reduced. |
| `red` | At least one primary shard is unassigned. Some data is unavailable. |

A single-node cluster that uses the default replica count is always **yellow**. A replica can never be placed on the same node as its primary, so there is nowhere to put it.

## Key takeaways

- A cluster is a set of nodes. An index is split into primary shards, and each primary can have replicas.
- Node roles separate concerns: masters manage cluster state, data nodes store and search shards, and coordinating-only nodes route requests and merge results.
- Only the elected master changes cluster state. A quorum of master-eligible nodes is required, so run at least three.
- `number_of_shards` is fixed at index creation. `number_of_replicas` can be changed at any time.
- `_cat` and `_cluster/health` APIs are your first tools for understanding a cluster.

**Next:** [Primary and replica shards](../18-primary-and-replica-shards/).

## Official documentation

- [Clusters, nodes, and shards](https://www.elastic.co/docs/deploy-manage/distributed-architecture/clusters-nodes-shards)
- [Node roles](https://www.elastic.co/docs/deploy-manage/distributed-architecture/clusters-nodes-shards/node-roles)
- [Discovery and cluster formation](https://www.elastic.co/docs/deploy-manage/distributed-architecture/discovery-cluster-formation)
- [Cluster health API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-cluster-health)
