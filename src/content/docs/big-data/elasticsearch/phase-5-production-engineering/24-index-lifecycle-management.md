---
title: Index Lifecycle Management
description: Automate rollover, tiering, force merge, searchable snapshots and deletion of time-series indices with ILM and data stream lifecycle.
---

Time-series data such as logs, metrics and events grows without end. Its value changes with age: today's logs are searched constantly, last month's rarely, and last year's maybe never. Keeping all of it on fast hardware, in one huge index, is expensive and slow.

**Index lifecycle management (ILM)** automates what happens to an index as it ages: when to start a new index, when to move data to cheaper hardware, when to compact it, and when to delete it.

## Why not one big index?

A single ever-growing index causes problems:

- Shards grow past healthy sizes. Recovery and relocation get slower, and merges get heavier.
- You cannot delete old data cheaply. `delete_by_query` marks documents deleted one at a time and leaves merge work behind. Deleting a whole index is nearly free.
- Old and new data share the same hardware and settings.

The fix is to write to a **series of indices** and manage each one as a unit. The usual way to do that is a **data stream**.

## Data streams in brief

A data stream is a named write target, such as `app-logs`, backed by hidden indices like `.ds-app-logs-2026.12.21-000001`.

- Writes always go to the current **write index**.
- Searches against `app-logs` fan out to all backing indices.
- Documents must have an `@timestamp` field, and writes must use `create` (append-only).
- A data stream needs a matching **index template** with `"data_stream": {}`.

```mermaid
flowchart LR
  W["Writes to app-logs"] --> WI[".ds-app-logs-...-000003 (write index)"]
  S["Searches on app-logs"] --> I1[".ds-app-logs-...-000001"]
  S --> I2[".ds-app-logs-...-000002"]
  S --> WI
```

## ILM phases

An ILM policy has up to five phases. An index moves through them in order, based on its age since rollover:

| Phase | Typical purpose | Common actions |
| --- | --- | --- |
| **hot** | Actively written and queried | `rollover`, `set_priority`, `forcemerge`, `shrink` |
| **warm** | No longer written, still queried | `shrink`, `forcemerge`, `allocate`/`migrate`, `readonly` |
| **cold** | Rarely queried | `searchable_snapshot`, `allocate`/`migrate`, `readonly` |
| **frozen** | Very rarely queried, kept for compliance | `searchable_snapshot` (required) |
| **delete** | Data past retention | `wait_for_snapshot`, `delete` |

```mermaid
flowchart LR
  H["Hot: write + search, rollover"] -->|"min_age 7d"| W["Warm: shrink, forcemerge"]
  W -->|"min_age 30d"| C["Cold: searchable snapshot"]
  C -->|"min_age 90d"| F["Frozen: partially mounted snapshot"]
  F -->|"min_age 365d"| D["Delete"]
```

Key actions:

- **rollover**: creates a new write index when a condition is met.
- **shrink**: reduces the number of primary shards. Use it for indices that are no longer written.
- **forcemerge**: merges segments, often down to one, to reduce overhead for read-only data.
- **searchable_snapshot**: moves the index into a snapshot repository and mounts it from there. The cold tier fully mounts it. The frozen tier partially mounts it and caches only the parts it reads.
- **delete**: removes the index.

Phase movement into warm, cold and frozen typically follows **data tiers**. Nodes have roles such as `data_hot`, `data_warm`, `data_cold` and `data_frozen`, and ILM automatically migrates indices to the matching tier.

## Rollover conditions

Rollover triggers when **any** of the max conditions is met:

| Condition | Example | Notes |
| --- | --- | --- |
| `max_primary_shard_size` | `50gb` | Recommended main control. Keeps shards a healthy size |
| `max_age` | `30d` | Caps the time range one index covers |
| `max_docs` / `max_primary_shard_docs` | `200000000` | Caps document count |

You can also set `min_*` conditions, such as `min_docs: 1`, so empty or tiny indices are not rolled over. The built-in policies use `max_primary_shard_size: 50gb` and `max_age: 30d`, and that is a good default.

Phase timing (`min_age`) is measured **from rollover**, not from index creation. Data that sits in a hot index for 30 days before rollover reaches warm 30 days after that rollover.

## Hands-on: logs with ILM

### 1. Create the policy

```http
PUT _ilm/policy/app-logs-policy
{
  "policy": {
    "phases": {
      "hot": {
        "actions": {
          "rollover": {
            "max_primary_shard_size": "50gb",
            "max_age": "1d"
          },
          "set_priority": { "priority": 100 }
        }
      },
      "warm": {
        "min_age": "7d",
        "actions": {
          "shrink": { "number_of_shards": 1 },
          "forcemerge": { "max_num_segments": 1 },
          "set_priority": { "priority": 50 }
        }
      },
      "delete": {
        "min_age": "30d",
        "actions": {
          "delete": {}
        }
      }
    }
  }
}
```

### 2. Create an index template for the data stream

```http
PUT _index_template/app-logs-template
{
  "index_patterns": ["app-logs*"],
  "data_stream": {},
  "priority": 200,
  "template": {
    "settings": {
      "number_of_shards": 1,
      "number_of_replicas": 1,
      "index.lifecycle.name": "app-logs-policy"
    },
    "mappings": {
      "properties": {
        "@timestamp": { "type": "date" },
        "level":      { "type": "keyword" },
        "service":    { "type": "keyword" },
        "message":    { "type": "text" }
      }
    }
  }
}
```

Use a `priority` above 100 so the template wins over Elasticsearch's built-in templates for patterns like `logs-*-*`.

### 3. Write to it

The first write creates the data stream automatically:

```http
POST app-logs/_doc
{
  "@timestamp": "2026-12-21T10:15:00Z",
  "level": "ERROR",
  "service": "checkout",
  "message": "payment gateway timeout"
}
```

### 4. Inspect lifecycle progress

```http
GET app-logs/_ilm/explain
```

The response shows each backing index's current `phase`, `action` and `step`. If a step fails, you also see `failed_step` and `step_info`. After fixing the cause, retry it:

```http
POST .ds-app-logs-2026.12.21-000001/_ilm/retry
```

ILM checks conditions on a schedule (`indices.lifecycle.poll_interval`, 10 minutes by default). Transitions are not instant.

## ILM vs data stream lifecycle

Elasticsearch also has a simpler built-in mechanism called **data stream lifecycle**. You configure it directly on a data stream or template.

```http
PUT _index_template/app-logs-template
{
  "index_patterns": ["app-logs*"],
  "data_stream": {},
  "priority": 200,
  "template": {
    "lifecycle": {
      "data_retention": "30d"
    }
  }
}
```

| | ILM | Data stream lifecycle |
| --- | --- | --- |
| Applies to | Indices and data streams | Data streams only |
| Configuration | Named policy with phases | `lifecycle` block: retention and downsampling |
| Rollover | Conditions you define | Automatic, cluster-level defaults |
| Data tiers and searchable snapshots | Full control per phase | Limited. Fewer knobs |
| Serverless | Not used | The lifecycle mechanism in Elastic Cloud Serverless |

Choose **data stream lifecycle** for simple "keep N days" retention and minimal tuning. Choose **ILM** when you need explicit hot/warm/cold/frozen tiering, shrink, force merge or searchable snapshots on self-managed or Elastic Cloud Hosted clusters. If a backing index is managed by ILM, data stream lifecycle skips it by default.

## Common mistakes

- **Rolling over too often.** Tiny daily indices for low-volume data create too many small shards. Size by `max_primary_shard_size`, with `max_age` as a backstop.
- **Forgetting the template.** A policy does nothing unless indices reference it through `index.lifecycle.name`.
- **Force merging an index that is still written.** Only force merge after rollover, in warm or later.
- **No snapshot repository** for `searchable_snapshot` actions. The step fails until one is configured.

## Key takeaways

- ILM manages indices through hot, warm, cold, frozen and delete phases.
- Rollover keeps shards a healthy size. `max_primary_shard_size: 50gb` is a sensible default.
- Data streams plus an index template plus a policy is the standard setup for time-series data.
- `min_age` counts from rollover. Use `_ilm/explain` to see where an index is.
- Data stream lifecycle is a simpler alternative focused on retention, and it is what Serverless uses.

**Next:** [Reindexing and aliases](../25-reindexing-and-aliases/).

## Official documentation

- [Index lifecycle management](https://www.elastic.co/docs/manage-data/lifecycle/index-lifecycle-management)
- [Index lifecycle actions](https://www.elastic.co/docs/reference/elasticsearch/index-lifecycle-actions)
- [Rollover](https://www.elastic.co/docs/manage-data/lifecycle/index-lifecycle-management/rollover)
- [Data stream lifecycle](https://www.elastic.co/docs/manage-data/lifecycle/data-stream)
