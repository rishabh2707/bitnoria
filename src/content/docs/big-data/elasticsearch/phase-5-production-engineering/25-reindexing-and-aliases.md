---
title: Reindexing and Aliases
description: Copy data between indices with the Reindex API and use aliases to change mappings with zero downtime.
---

Sooner or later you need to change a mapping that cannot be changed in place. You might need to switch a field from `text` to `keyword`, change an analyzer, or change the number of primary shards. Elasticsearch doesn't rewrite existing data for you. You create a new index and **reindex** into it. **Aliases** let you swap indices without your applications noticing.

## What can and cannot change in place

| Change | In place? |
| --- | --- |
| Add a new field | Yes, with `PUT /products/_mapping` |
| Add a multi-field (for example `name.raw`) | Yes, but existing documents need an update or reindex to populate it |
| Update some mapping parameters (for example `ignore_above`) | Some, yes |
| Change a field's type | **No** |
| Change an existing field's analyzer | **No** |
| Change `number_of_shards` | **No** (split or shrink are limited alternatives) |
| Change `number_of_replicas`, `refresh_interval` | Yes, dynamic settings |

For the "No" rows, you reindex.

## The Reindex API

`_reindex` reads documents from a source (by default, using `_source`) and indexes them into a destination:

```http
POST _reindex
{
  "source": { "index": "products_v1" },
  "dest":   { "index": "products_v2" }
}
```

Important points:

- The **destination is not configured from the source**. Create `products_v2` with its mappings and settings *before* reindexing. Otherwise it is created with dynamic mappings.
- Reindex requires `_source` to be enabled on the source index.
- It is a snapshot of the source when the task starts. Writes that arrive during the reindex are not automatically included.

### Filter, transform and control conflicts

```http
POST _reindex
{
  "source": {
    "index": "products_v1",
    "query": { "term": { "in_stock": true } },
    "_source": ["name", "brand", "category", "price", "tags"]
  },
  "dest": {
    "index": "products_v2",
    "op_type": "create",
    "pipeline": "normalize-products"
  },
  "conflicts": "proceed"
}
```

- `op_type: create` only creates missing documents and skips IDs that already exist. Together with `conflicts: proceed`, this is useful for catch-up passes and for writing into data streams.
- `pipeline` runs an ingest pipeline on each document. You can also use an inline `script` to rename or modify fields.

### Long-running reindexes

Large reindexes should run as background tasks:

```http
POST _reindex?wait_for_completion=false&slices=auto
{
  "source": { "index": "products_v1", "size": 2000 },
  "dest":   { "index": "products_v2" }
}
```

The response includes a task ID such as `"task": "oTUltX4IQMOUUVeiohTt8A:12345"`. Track it, or cancel it, with the Tasks API:

```http
GET _tasks/oTUltX4IQMOUUVeiohTt8A:12345

POST _tasks/oTUltX4IQMOUUVeiohTt8A:12345/_cancel
```

- `slices=auto` parallelises the reindex. Each slice handles part of the data, and `auto` usually picks one slice per source shard.
- `source.size` sets the scroll batch size. Larger batches mean fewer round trips but more memory.
- `requests_per_second` throttles the reindex so it doesn't starve production traffic. You can change it while the task runs with `_reindex/<task_id>/_rethrottle`.
- Apply the bulk-loading tips to the destination: `refresh_interval: -1` and `number_of_replicas: 0`, then restore them afterward.

### Reindex from a remote cluster

You can pull data from another cluster, which is useful for migrations and major-version upgrades:

```http
POST _reindex
{
  "source": {
    "remote": {
      "host": "https://old-cluster.example.com:9200",
      "username": "reindex_user",
      "password": "..."
    },
    "index": "products"
  },
  "dest": { "index": "products_v2" }
}
```

The remote host must be listed in the destination cluster's `reindex.remote.whitelist` setting in `elasticsearch.yml`. Remote reindex doesn't support slicing.

## Aliases

An **alias** is a secondary name that points to one or more indices. Applications query and write through `products`, and the alias decides which physical index that means.

```http
POST _aliases
{
  "actions": [
    { "add": { "index": "products_v1", "alias": "products" } }
  ]
}
```

Aliases support:

- **Atomic swaps.** All actions in one `_aliases` request are applied together. No client ever sees a half-switched state.
- **Write index.** An alias pointing to several indices can mark one with `is_write_index: true`. Writes go there, and searches cover all of them.
- **Filtered aliases.** An alias can add a query filter, giving a restricted view:

```http
POST _aliases
{
  "actions": [
    {
      "add": {
        "index": "products_v2",
        "alias": "products-footwear",
        "filter": { "term": { "category": "footwear" } }
      }
    }
  ]
}
```

Filtered aliases help with scoping and convenience. **They are not a security boundary.** Use document-level security for access control.

## Zero-downtime mapping change

This is the standard pattern. It works because applications only ever use the alias `products`.

```mermaid
sequenceDiagram
  participant App
  participant Alias as products (alias)
  participant V1 as products_v1
  participant V2 as products_v2
  App->>Alias: reads and writes
  Alias->>V1: points to v1
  Note over V2: 1. Create v2 with new mapping
  V1-->>V2: 2. _reindex (background task)
  Note over Alias: 3. Atomic swap remove v1, add v2
  App->>Alias: reads and writes
  Alias->>V2: points to v2
  Note over V1: 4. Verify, then delete v1
```

**Step 1. Create the new index with the corrected mapping:**

```http
PUT /products_v2
{
  "settings": { "number_of_shards": 3, "number_of_replicas": 0, "refresh_interval": "-1" },
  "mappings": {
    "properties": {
      "name":     { "type": "text", "fields": { "raw": { "type": "keyword" } } },
      "brand":    { "type": "keyword" },
      "category": { "type": "keyword" },
      "price":    { "type": "scaled_float", "scaling_factor": 100 },
      "sku":      { "type": "keyword" }
    }
  }
}
```

**Step 2. Reindex in the background,** then restore the settings:

```http
POST _reindex?wait_for_completion=false&slices=auto
{
  "source": { "index": "products_v1" },
  "dest":   { "index": "products_v2" }
}

PUT /products_v2/_settings
{ "index": { "number_of_replicas": 1, "refresh_interval": null } }
```

**Step 3. Swap the alias atomically:**

```http
POST _aliases
{
  "actions": [
    { "remove": { "index": "products_v1", "alias": "products" } },
    { "add":    { "index": "products_v2", "alias": "products", "is_write_index": true } }
  ]
}
```

**Step 4. Verify document counts and queries, then delete `products_v1`.**

### Handling writes during the reindex

If applications keep writing while you reindex, documents written to v1 after the reindex started will be missing from v2. Options:

- **Pause writes** or queue them in the application or message bus, then replay them after the swap.
- **Dual-write** to both indices during the migration.
- **Catch-up reindex**: after the swap, run another reindex limited to recently updated documents, for example with a `range` on an `updated_at` field, using `op_type: create` or external versioning.

Deletes are the hardest case. A catch-up reindex will not remove documents deleted from v1. Plan for them explicitly.

Start every new index behind an alias from day one, even if you never expect to migrate. The alias costs nothing and makes future changes painless.

## Key takeaways

- Field types and analyzers cannot change in place. Create a new index and reindex.
- Create the destination index with explicit mappings before reindexing.
- Run large reindexes with `wait_for_completion=false` and `slices=auto`, and track them with `_tasks`.
- Aliases decouple applications from physical index names. `_aliases` actions are atomic.
- Use filtered aliases for convenience and `is_write_index` for write routing. Neither is access control.

**Next:** [Hot threads and slow logs](../26-hot-threads-and-slow-logs/).

## Official documentation

- [Reindex API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-reindex)
- [Aliases](https://www.elastic.co/docs/manage-data/data-store/aliases)
- [Update aliases API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-indices-update-aliases)
- [Task management API](https://www.elastic.co/docs/api/doc/elasticsearch/operation/operation-tasks-list)
