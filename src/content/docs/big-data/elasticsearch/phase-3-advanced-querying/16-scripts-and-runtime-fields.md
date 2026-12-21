---
title: Scripts and Runtime Fields
description: Use Painless scripts in updates, scoring and search, define runtime fields in mappings and requests, and know when to index a value instead.
---

Sometimes the value you need is not stored as a field. You might want a discounted price, a score that blends relevance with rating, or a field you forgot to map. Elasticsearch handles these with **scripts**, written in the **Painless** language, and with **runtime fields**, which are fields computed by a script at query time.

## Painless in one minute

Painless is Elasticsearch's default scripting language. It has Java-like syntax, runs in a sandbox, and is compiled to JVM bytecode for speed.

```java
double discounted = doc['price'].value * (1 - params.discount);
if (doc['in_stock'].value == false) {
  return 0;
}
return discounted;
```

How a script reads data depends on where it runs:

| Context | Read fields with | Notes |
| --- | --- | --- |
| Search, sort, aggregations, runtime fields | `doc['field'].value` | Reads doc values, fast. Use `doc['field'].size() == 0` to check for missing values |
| Update, update by query, reindex | `ctx._source.field` | Reads and modifies the JSON source |
| Scoring (`script_score`) | `doc[...]` and `_score` | `_score` is the query's relevance score |
| Ingest pipelines | `ctx.field` | Runs before indexing |

Every script is an object with `source`, an optional `lang` (default `painless`), and `params`.

## Scripts in updates

Apply a 10% price drop to one product:

```http
POST /products/_update/HP-100
{
  "script": {
    "source": "ctx._source.price = Math.round(ctx._source.price * (1 - params.discount) * 100) / 100.0",
    "params": { "discount": 0.10 }
  }
}
```

Add a tag only if it is not already present:

```http
POST /products/_update/HP-100
{
  "script": {
    "source": "if (!ctx._source.tags.contains(params.tag)) { ctx._source.tags.add(params.tag) } else { ctx.op = 'noop' }",
    "params": { "tag": "sale" }
  }
}
```

Setting `ctx.op = 'noop'` skips the write when nothing changed. Use `_update_by_query` to run the same script over every document that matches a query:

```http
POST /products/_update_by_query
{
  "query": { "term": { "brand": "Sonora" } },
  "script": {
    "source": "ctx._source.price *= (1 - params.discount)",
    "params": { "discount": 0.05 }
  }
}
```

## Params and compilation caching

Elasticsearch caches compiled scripts by their `source`. If you put changing values directly into the source, every request compiles a new script:

```json
{ "source": "doc['price'].value * 0.9" }
```

```json
{ "source": "doc['price'].value * 0.8" }
```

These are two different scripts. Compilation is expensive, and Elasticsearch rate-limits it (`script.max_compilations_rate`). Requests that exceed the limit fail with a circuit-breaking error. Always pass varying values through `params`:

```json
{ "source": "doc['price'].value * params.factor", "params": { "factor": 0.9 } }
```

For scripts you reuse often, store them once and call them by ID:

```http
PUT /_scripts/discounted-price
{
  "script": {
    "lang": "painless",
    "source": "doc['price'].value * (1 - params.discount)"
  }
}
```

## Custom scoring with `script_score`

`script_score` wraps a query and replaces each hit's score with the script's result. Boost relevant products that are also well rated:

```http
GET /products/_search
{
  "query": {
    "script_score": {
      "query": { "match": { "name": "wireless headphones" } },
      "script": {
        "source": "_score * (1 + params.weight * saturation(doc['rating'].value, params.pivot))",
        "params": { "weight": 0.5, "pivot": 3.0 }
      }
    }
  }
}
```

- The script only runs on documents that match the inner query, so keep that query selective.
- Scores must be non-negative.
- Built-in helpers include `saturation`, `sigmoid`, decay functions such as `decayDateGauss`, and vector functions such as `cosineSimilarity`.
- For simple numeric boosts, a `rank_feature` field or a `function_score` with `field_value_factor` is often cheaper than a script.

## Script fields

`script_fields` add computed values to each hit without changing the stored document:

```http
GET /products/_search
{
  "_source": ["sku", "name", "price"],
  "query": { "term": { "category": "headphones" } },
  "script_fields": {
    "price_with_tax": {
      "script": {
        "source": "doc['price'].value * (1 + params.tax)",
        "params": { "tax": 0.2 }
      }
    }
  }
}
```

You can only return script fields this way. You cannot filter, sort or aggregate on them. Runtime fields solve that.

## Runtime fields

A **runtime field** is a field defined by a script that is evaluated at query time. Once defined, you can query, filter, sort, aggregate and retrieve it like any other field. Its values are not indexed and take no disk space.

```mermaid
flowchart LR
  subgraph "Indexed field"
    W["Index time: compute and store"] --> R1["Query: read index (fast)"]
  end
  subgraph "Runtime field"
    D["Define script in mapping or request"] --> R2["Query: run script per matching doc"]
  end
```

### In the mapping

Add a runtime field to an existing index without reindexing:

```http
PUT /products/_mapping
{
  "runtime": {
    "price_band": {
      "type": "keyword",
      "script": {
        "source": "double p = doc['price'].value; if (p < 100) { emit('budget') } else if (p < 500) { emit('mid') } else { emit('premium') }"
      }
    }
  }
}
```

Runtime field scripts call `emit(value)` instead of returning a value. They can emit several values, or none. Supported types include `keyword`, `long`, `double`, `date`, `boolean`, `ip`, `geo_point`, `composite` and `lookup`.

### In a search request

Define a field for a single request with `runtime_mappings`. This is useful for experiments and ad hoc analysis:

```http
GET /products/_search
{
  "size": 0,
  "runtime_mappings": {
    "created_weekday": {
      "type": "keyword",
      "script": {
        "source": "emit(doc['created_at'].value.dayOfWeekEnum.getDisplayName(TextStyle.SHORT, Locale.ENGLISH))"
      }
    }
  },
  "aggs": {
    "by_weekday": { "terms": { "field": "created_weekday" } }
  }
}
```

### Query and aggregate them like normal fields

```http
GET /products/_search
{
  "query": {
    "bool": {
      "filter": [
        { "term": { "category": "headphones" } },
        { "term": { "price_band": "mid" } }
      ]
    }
  },
  "fields": ["sku", "name", "price_band"],
  "_source": false,
  "aggs": {
    "bands": { "terms": { "field": "price_band" } }
  }
}
```

Runtime field values are not part of `_source`. Request them with the `fields` parameter.

### Shadowing a mapped field

A runtime field with the same name as a mapped field **overrides** it at query time. This can fix bad data without reindexing, for example by clamping invalid ratings:

```http
GET /products/_search
{
  "runtime_mappings": {
    "rating": {
      "type": "double",
      "script": {
        "source": "if (doc['rating'].size() > 0) { emit(Math.min(5.0, Math.max(0.0, doc['rating'].value))) }"
      }
    }
  },
  "sort": [{ "rating": "desc" }]
}
```

## Cost: runtime vs indexed

Runtime fields move work from index time to query time. Each query runs the script for every document it has to evaluate. Filters on runtime fields cannot use the inverted index, so a filter on an indexed field is needed to keep the candidate set small.

| | Indexed field | Runtime field |
| --- | --- | --- |
| Disk usage | Yes | None |
| Index speed | Slightly slower | Unaffected |
| Query speed | Fast (index and doc values) | Slower, computed per document |
| Change definition | Reindex | Update mapping, takes effect immediately |
| Best for | Hot queries, filters on large data | Exploration, rare queries, fixing mistakes, schema-on-read |

A common lifecycle is to prototype with a runtime field, then once it proves useful, **index** it. You can use an index-time `script` on a mapped field, set the value in an ingest pipeline, or compute it in your application, then reindex.

Scripts that read `params._source` instead of `doc[...]` are much slower, because they parse the JSON source for every document. Use doc values wherever possible.

## Security and script settings

- Painless runs in a sandbox. It cannot touch the file system or network, and it can only call allowlisted classes and methods.
- `script.allowed_types` restricts which script types are allowed (`inline`, `stored`). For example, you can allow only stored scripts in production.
- `script.allowed_contexts` restricts where scripts may run, for example only `score` and `update`.
- Expensive queries, including script queries and runtime-field queries, can be blocked cluster-wide by setting `search.allow_expensive_queries` to `false`.
- Never build script `source` strings from user input. Pass user values through `params`.

## Key takeaways

- Painless reads doc values with `doc['field']` in search contexts and modifies documents with `ctx._source` in update contexts.
- Always pass changing values in `params` so compiled scripts are cached, and use stored scripts for scripts you reuse.
- `script_score` customizes relevance. `script_fields` only add values to hits.
- Runtime fields are computed at query time but can be queried, sorted and aggregated, and defined in the mapping or per request.
- Runtime fields trade query speed for flexibility. Index fields that are queried often.

**Next:** [Cluster, nodes and shards](../../phase-4-distributed-architecture/17-cluster-nodes-and-shards/).

## Official documentation

- [Scripting](https://www.elastic.co/docs/explore-analyze/scripting)
- [How to write scripts](https://www.elastic.co/docs/explore-analyze/scripting/modules-scripting-using)
- [Script score query](https://www.elastic.co/docs/reference/query-languages/query-dsl/query-dsl-script-score-query)
- [Runtime fields](https://www.elastic.co/docs/manage-data/data-store/mapping/runtime-fields)
