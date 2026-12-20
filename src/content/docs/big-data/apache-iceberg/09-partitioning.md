---
title: Partitioning and Partition Evolution
description: Understand hidden partitioning, transforms, pruning, and how Iceberg partition layouts evolve.
---

Partitioning groups related rows into files to reduce the amount of data scanned by queries. Iceberg makes partitioning a table-level concern rather than a contract that every query must manually reproduce.

## Hidden partitioning

In traditional Hive-style partitioning, a table may expose a physical partition column such as `event_date`. Writers must populate it correctly, and queries often need to filter on it as well as the original timestamp.

Iceberg supports **hidden partitioning**. You define a transform over a source column, and Iceberg derives partition values during writes. Queries can filter on the source column; Iceberg can use the relationship to prune irrelevant files.

![Apache Iceberg hidden partitioning](./images/iceberg-hidden-partitioning.svg)

## Common partition transforms

| Transform | Purpose |
| --- | --- |
| `year(ts)` | Group timestamps by year |
| `month(ts)` | Group timestamps by month |
| `day(ts)` | Group timestamps by day |
| `hour(ts)` | Group timestamps by hour |
| `bucket(N, col)` | Hash values into N buckets |
| `truncate(L, col)` | Truncate values to a defined width |

## Create a table partitioned by day

```sql
CREATE TABLE local.demo.web_events (
  event_id BIGINT,
  event_time TIMESTAMP,
  user_id BIGINT,
  page STRING
)
USING iceberg
PARTITIONED BY (days(event_time));
```

Query it using the logical timestamp column:

```sql
SELECT page, COUNT(*)
FROM local.demo.web_events
WHERE event_time >= TIMESTAMP '2026-01-01 00:00:00'
  AND event_time <  TIMESTAMP '2026-02-01 00:00:00'
GROUP BY page;
```

You do not need to add a manually maintained `event_date` predicate.

## Choosing a partition strategy

Consider:
- Common filter predicates.
- Data volume and expected file sizes.
- Ingestion frequency.
- Cardinality of candidate partition columns.
- Whether queries are mostly time-range, point-lookups, or broad scans.

Avoid creating too many tiny partitions. High-cardinality partitioning can create excessive small files and metadata overhead.

## Partition evolution

Workloads change. A table that was initially partitioned by day may later need monthly partitioning or an additional bucket transform.

Iceberg allows the partition spec to evolve without requiring every existing data file to be rewritten immediately. Old files retain their original partition spec; new writes use the updated spec. Query planning understands the applicable specs.

Example syntax should be checked against the deployed Spark and Iceberg versions:

```sql
ALTER TABLE local.demo.web_events
ADD PARTITION FIELD months(event_time);
```

Treat partition evolution as a physical-layout change and validate its effect on file sizes and query plans.

## Key takeaways

- Partition transforms derive partition values from source columns.
- Queries can filter on logical columns rather than physical partition columns.
- Partition evolution can change future writes without an immediate full rewrite.
- Good partitioning is workload-driven, not a rule to partition every column.

**Next:** [Snapshots, time travel, and rollback](../10-snapshots-and-time-travel/).

## Official documentation

- [Partitioning](https://iceberg.apache.org/docs/latest/partitioning/)
- [Spark DDL](https://iceberg.apache.org/docs/latest/spark-ddl/)
- [Table evolution](https://iceberg.apache.org/docs/latest/evolution/)
