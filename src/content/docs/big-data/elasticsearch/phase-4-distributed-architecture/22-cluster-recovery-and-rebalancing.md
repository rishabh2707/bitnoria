---
title: Cluster Recovery and Rebalancing
description: Walk through what happens when a node fails, the different shard recovery types, how Elasticsearch rebalances shards, and how to troubleshoot yellow and red clusters.
---

Clusters change all the time. Nodes restart, disks fill up, hardware fails and capacity gets added. The elected master reacts by **allocating**, **recovering** and **rebalancing** shard copies. Understanding these processes is the key to diagnosing most yellow and red clusters.

## Walkthrough: a data node fails

Start from a three-node cluster. `products` has three primaries and one replica each.

```mermaid
sequenceDiagram
  participant M as Master
  participant A as Node A
  participant B as Node B
  participant C as Node C
  Note over A: Node A (P0, R1) disappears
  M->>M: Remove A from cluster, health → yellow
  M->>C: Promote R0 → P0 (in-sync copy)
  Note over M: R1's primary P1 is still on B, so R1 just becomes unassigned
  M->>M: Wait index.unassigned.node_left.delayed_timeout (default 1m)
  alt Node A returns within the timeout
    A->>M: Rejoin
    M->>A: Reassign its old copies, catch up via ops-based recovery
  else Timeout expires
    M->>B: Allocate new R0 (peer recovery from C)
    M->>C: Allocate new R1 (peer recovery from B)
  end
  Note over M: All copies started → health green
```

What happens, in order:

1. **Detection.** The master's fault detection notices the node has gone and publishes a new cluster state without it.
2. **Promotion.** For every primary that was on the failed node, the master promotes an **in-sync** replica. As long as one existed, every primary is assigned and health is **yellow**, not red.
3. **Delayed allocation.** The master does not rebuild missing replicas straight away. The node may only be restarting, and copying many gigabytes to replace it would be wasted effort. `index.unassigned.node_left.delayed_timeout` (default `1m`) controls how long it waits.
4. **Replacement.** If the node does not return in time, the master allocates new replicas elsewhere, and they recover from the primaries.

For planned maintenance that takes longer than a minute, raise the timeout for the duration of the work:

```http
PUT _all/_settings
{
  "settings": {
    "index.unassigned.node_left.delayed_timeout": "10m"
  }
}
```

## Shard recovery types

**Recovery** is the process of making a shard copy ready to use. `_cat/recovery` shows the type of each one:

| Type | When it happens | Source of data |
| --- | --- | --- |
| `empty_store` | A new primary for a newly created index | Nothing |
| `existing_store` | A node restarts with the shard already on disk | Local Lucene commit + translog replay |
| `peer` | A replica is created or relocated, or a node returns and its copy is stale | Another copy (the primary): operations-based if history is available, otherwise segment files |
| `snapshot` | Restoring from a snapshot repository, including searchable snapshots | Snapshot repository |
| `local_shards` | Split, shrink or clone | Shards of the source index on the same node |

```http
GET _cat/recovery/products?v&active_only=true&h=index,shard,type,stage,source_node,target_node,bytes_percent,translog_ops_percent
```

Stages run in this order: `init` → `index` (copy files) → `verify_index` → `translog` (replay operations) → `finalize` → `done`.

Recovery throughput is limited so that it doesn't overload the cluster. The main settings are `indices.recovery.max_bytes_per_sec` and `cluster.routing.allocation.node_concurrent_recoveries`, which defaults to `2` concurrent incoming and outgoing recoveries per node. Raise them carefully, and only when nodes have I/O and network capacity to spare.

## Rebalancing

**Allocation** places unassigned shards. **Rebalancing** moves *started* shards between nodes to even out the cluster, for example after you add a new node. The balancer weighs shard count per node, shard count per index, disk usage and write load. It also respects every allocation rule below.

```mermaid
flowchart LR
  subgraph Before["Before: new node D joins"]
    A1["A: 4 shards"]
    B1["B: 4 shards"]
    C1["C: 4 shards"]
    D1["D: 0 shards"]
  end
  subgraph After["After rebalancing"]
    A2["A: 3"]
    B2["B: 3"]
    C2["C: 3"]
    D2["D: 3"]
  end
  Before -- "relocate (peer recovery)" --> After
```

Main cluster-level settings:

| Setting | Default | Purpose |
| --- | --- | --- |
| `cluster.routing.allocation.enable` | `all` | Restricts which shards may be allocated: `all`, `primaries`, `new_primaries` or `none`. |
| `cluster.routing.rebalance.enable` | `all` | Restricts rebalancing in the same way. |
| `cluster.routing.allocation.allow_rebalance` | `indices_all_active` | Only rebalance once all shards are active. |
| `cluster.routing.allocation.cluster_concurrent_rebalance` | `2` | Number of shard relocations allowed at once across the cluster. |

During a **rolling restart**, a common approach is to set `cluster.routing.allocation.enable` to `primaries` before stopping a node, and back to `null` (the default) once it rejoins. This stops the cluster from copying replicas around while one node is briefly down.

```http
PUT _cluster/settings
{
  "persistent": { "cluster.routing.allocation.enable": "primaries" }
}
```

## Allocation rules that constrain placement

### Shard allocation awareness

Give each node an attribute that describes its failure domain, then tell the master to spread copies across those domains:

```yaml
# elasticsearch.yml on each node
node.attr.zone: us-east-1a
```

```http
PUT _cluster/settings
{
  "persistent": {
    "cluster.routing.allocation.awareness.attributes": "zone"
  }
}
```

The master then avoids putting a primary and its replica in the same zone, so losing a whole zone doesn't lose data. **Forced awareness** (`cluster.routing.allocation.awareness.force.zone.values`) goes further. If one zone is down, the master won't crowd all copies into the remaining zones. It leaves the missing zone's replicas unassigned instead of overloading the survivors.

### Allocation filtering and data tiers

`index.routing.allocation.include/exclude/require.*` pins indices to, or keeps them away from, particular nodes. `index.routing.allocation.include._tier_preference` places indices on data tiers. To drain a node before decommissioning it, exclude it at cluster level:

```http
PUT _cluster/settings
{
  "persistent": { "cluster.routing.allocation.exclude._name": "es-d3" }
}
```

### Disk-based watermarks

| Watermark | Default | Effect |
| --- | --- | --- |
| `low` | 85% disk used | No **new replica** shards are allocated to the node. |
| `high` | 90% | Elasticsearch tries to **relocate shards away** from the node. |
| `flood_stage` | 95% | Indices with a shard on the node get an `index.blocks.read_only_allow_delete` block. Writes fail until disk usage drops, and the block is then removed automatically. |

On very large disks, a percentage is a lot of free space, so `max_headroom` settings cap how much free space each watermark requires. Hitting `flood_stage` is a very common reason for indexing to fail with a read-only error.

## Troubleshooting yellow and red clusters

1. **Check overall health and which indices are affected.**

   ```http
   GET _cluster/health?level=indices
   GET _cat/shards?v&h=index,shard,prirep,state,unassigned.reason,node&s=state
   ```

2. **Ask the master why a specific copy is unassigned.**

   ```http
   GET _cluster/allocation/explain
   {
     "index": "products",
     "shard": 0,
     "primary": false
   }
   ```

   The response lists every node and the **deciders** that blocked allocation there. Typical reasons are `same_shard` (the node already has a copy), `disk_threshold` (a watermark was exceeded), `awareness`, `filter` and `max_retry`.

3. **Fix the cause, then let allocation run again.** Common fixes:

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Yellow on a one-node cluster | Nowhere to put replicas | Add a node, or set `number_of_replicas: 0` for development. |
| Unassigned with `disk_threshold` | Watermark exceeded | Free up disk space, add capacity or delete old indices. |
| Unassigned with `max_retry` | Allocation failed 5 times, for example because of a mapping or file problem | Fix the underlying problem, then run `POST _cluster/reroute?retry_failed=true`. |
| Unassigned with `filter` or tier deciders | No node matches the index's allocation rules | Correct the filters or tier preference, or add a node with the required role. |
| Red: primary unassigned, no valid copy | All copies of that shard were lost | Bring the original node back, or restore the index from a snapshot. As a last resort, allocate a stale or empty primary, which **loses data**. |

:::caution
`allocate_stale_primary` and `allocate_empty_primary` in the reroute API can permanently lose acknowledged writes. Use them only after you have accepted that loss and ruled out restoring from a snapshot.
:::

On **Elastic Cloud Serverless**, Elastic handles allocation, recovery and rebalancing automatically. The troubleshooting steps above apply to self-managed and Elastic Cloud Hosted deployments.

## Key takeaways

- When a node fails, the master promotes in-sync replicas and waits for `delayed_timeout` (default 1 m) before rebuilding replicas elsewhere.
- Recovery types are empty store, existing store, peer, snapshot and local shards. Peer recovery replays operations when history allows.
- Rebalancing moves started shards to even out load, within the limits of allocation filtering, awareness, data tiers and disk watermarks (85%/90%/95%).
- Disable replica allocation during rolling restarts, and use awareness attributes to survive the loss of a zone.
- To understand an unassigned shard, start with `_cluster/allocation/explain`.

**Next:** [Bulk indexing](../../phase-5-production-engineering/23-bulk-indexing/).

## Official documentation

- [Shard allocation, relocation, and recovery](https://www.elastic.co/docs/deploy-manage/distributed-architecture/shard-allocation-relocation-recovery)
- [Delaying allocation when a node leaves](https://www.elastic.co/docs/deploy-manage/distributed-architecture/shard-allocation-relocation-recovery/delaying-allocation-when-node-leaves)
- [Cluster-level shard allocation and routing settings](https://www.elastic.co/docs/reference/elasticsearch/configuration-reference/cluster-level-shard-allocation-routing-settings)
- [Red or yellow cluster health status](https://www.elastic.co/docs/troubleshoot/elasticsearch/red-yellow-cluster-status)
