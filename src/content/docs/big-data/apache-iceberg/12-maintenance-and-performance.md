---
title: Iceberg Maintenance and Performance
description: Learn file compaction, snapshot expiration, orphan cleanup, and metadata-driven query optimization.
---

Iceberg tracks table files and metadata, but a production table still needs regular maintenance. Streaming ingestion, frequent small writes, and long retention windows can create operational overhead.

## The small-file problem

A pipeline that writes many tiny batches may create a large number of small data files. This can increase:
- File-open overhead.
- Planning time.
- Metadata size.
- Object-store request volume.
- Query execution overhead.

Compaction rewrites data into a healthier file layout.

![Apache Iceberg maintenance lifecycle](./images/iceberg-maintenance-lifecycle.svg)

## Rewrite data files

Iceberg Spark procedures include `rewrite_data_files`. An illustrative invocation:

```sql
CALL local.system.rewrite_data_files(
  table => 'demo.web_events'
);
```

The procedure supports additional options for filtering, sizing, and strategy selection. Consult the current procedure reference before configuring production jobs.

## Expire old snapshots

Snapshot expiration removes snapshots outside the chosen retention policy and can make files eligible for deletion when they are no longer referenced.

```sql
CALL local.system.expire_snapshots(
  table => 'demo.web_events',
  older_than => TIMESTAMP '2026-11-01 00:00:00'
);
```

Do not copy this retention date into production without checking recovery, compliance, and long-running-reader requirements.

## Remove orphan files

Orphan files are storage files that are not referenced by table metadata. The `remove_orphan_files` procedure can clean up eligible files.

This operation is potentially destructive. Use conservative age thresholds, understand how concurrent writers and external processes behave, and test in a non-production environment first.

## Query planning and pruning

Iceberg uses metadata and file-level statistics to reduce unnecessary reads. Query performance depends on:
- Predicate selectivity.
- Partition transforms.
- Data file size and distribution.
- Column statistics availability.
- Sort order and write layout.
- Engine scan planning and runtime behavior.

## Operational metrics to monitor

- Number and average size of data files.
- Manifest count and metadata growth.
- Snapshot count and age.
- Commit duration and failures.
- Scan planning duration.
- Bytes and files scanned per query.
- Compaction backlog.
- Orphan-file cleanup volume.

## Suggested maintenance workflow

1. Observe file-size distribution and query patterns.
2. Decide whether compaction is needed.
3. Run compaction with bounded resources.
4. Validate query performance and table correctness.
5. Apply snapshot expiration according to policy.
6. Run orphan cleanup only after a safe retention interval.
7. Record maintenance outcomes and failures.

**Next:** [Concurrency and reliability](../13-concurrency-and-reliability/).

## Official documentation

- [Table maintenance](https://iceberg.apache.org/docs/latest/maintenance/)
- [Performance](https://iceberg.apache.org/docs/latest/performance/)
- [Spark procedures](https://iceberg.apache.org/docs/latest/spark-procedures/)
