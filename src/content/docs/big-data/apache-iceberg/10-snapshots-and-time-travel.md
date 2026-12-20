---
title: Snapshots, Time Travel, and Rollback
description: Query historical Iceberg table states and understand snapshot-based recovery.
---

Every committed change to an Iceberg table creates a new table state represented by a snapshot. Snapshots make it possible to inspect historical states and reproduce queries against a known version.

![Apache Iceberg snapshot and time travel](./images/iceberg-snapshot-time-travel.svg)

## List snapshots

```sql
SELECT
  committed_at,
  snapshot_id,
  parent_id,
  operation
FROM local.demo.customers.snapshots
ORDER BY committed_at DESC;
```

A snapshot includes the files that form the table state at that point in time.

## Time travel by snapshot ID

Spark SQL supports time-travel syntax for Iceberg tables. For example:

```sql
SELECT *
FROM local.demo.customers VERSION AS OF 1234567890123456789;
```

Replace the example identifier with a real snapshot ID from the table's metadata.

## Time travel by timestamp

```sql
SELECT *
FROM local.demo.customers TIMESTAMP AS OF '2026-12-01 10:00:00';
```

Use a timestamp that is meaningful for the table's commit history. Confirm the exact syntax and timestamp handling for your engine version.

## Roll back to a previous snapshot

Iceberg Spark procedures include snapshot management operations. A rollback changes the current table state to a previous snapshot; it does not mean that every historical file is immediately deleted or that all downstream systems are automatically reverted.

Example:

```sql
CALL local.system.rollback_to_snapshot(
  table => 'demo.customers',
  snapshot_id => 1234567890123456789
);
```

Procedure names, argument names, and catalog qualification should be checked against the deployed Iceberg version.

## Snapshot retention

Snapshots are valuable for audit, reproducibility, and recovery, but retaining every snapshot forever can increase storage usage and metadata overhead.

Retention policy should consider:
- Business recovery objectives.
- Regulatory and audit requirements.
- Long-running readers and jobs.
- Branches and tags, if used.
- The relationship between snapshot expiration and orphan-file cleanup.

## Important safety note

Snapshot expiration and file deletion are maintenance operations with potential data-loss impact. Test retention settings on non-production tables, and ensure the policy does not remove data required by readers, recovery workflows, or compliance obligations.

**Next:** [Row-level operations](../11-row-level-operations/).

## Official documentation

- [Spark queries](https://iceberg.apache.org/docs/latest/spark-queries/)
- [Spark procedures](https://iceberg.apache.org/docs/latest/spark-procedures/)
- [Table maintenance](https://iceberg.apache.org/docs/latest/maintenance/)
