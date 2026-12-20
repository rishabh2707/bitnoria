---
title: Hands-On Project Build an Iceberg Analytics Table
description: Apply Iceberg concepts in a small end-to-end Spark SQL project.
---

This project combines table creation, ingestion, schema evolution, partitioning, snapshots, and maintenance. Run it in a disposable development environment.

## Scenario

You are building an analytics table for application events. Each event has an ID, user ID, event type, timestamp, and source.

## Step 1: Create a namespace

```sql
CREATE NAMESPACE IF NOT EXISTS local.lab;
```

## Step 2: Create a partitioned table

```sql
CREATE TABLE local.lab.app_events (
  event_id BIGINT,
  user_id BIGINT,
  event_type STRING,
  event_time TIMESTAMP,
  source STRING
)
USING iceberg
PARTITIONED BY (days(event_time));
```

## Step 3: Load sample data

```sql
INSERT INTO local.lab.app_events VALUES
  (1001, 501, 'login',   TIMESTAMP '2026-12-01 09:00:00', 'web'),
  (1002, 502, 'purchase',TIMESTAMP '2026-12-01 09:05:00', 'mobile'),
  (1003, 501, 'logout',  TIMESTAMP '2026-12-01 09:30:00', 'web'),
  (1004, 503, 'login',   TIMESTAMP '2026-12-02 10:00:00', 'mobile');
```

## Step 4: Query the data

```sql
SELECT event_type, COUNT(*) AS total_events
FROM local.lab.app_events
GROUP BY event_type
ORDER BY total_events DESC;
```

## Step 5: Evolve the schema

```sql
ALTER TABLE local.lab.app_events
ADD COLUMNS (device_type STRING);
```

Insert a new row using the evolved schema:

```sql
INSERT INTO local.lab.app_events
  (event_id, user_id, event_type, event_time, source, device_type)
VALUES
  (1005, 504, 'login', TIMESTAMP '2026-12-03 08:00:00', 'mobile', 'tablet');
```

## Step 6: Inspect snapshots

```sql
SELECT committed_at, snapshot_id, parent_id, operation
FROM local.lab.app_events.snapshots
ORDER BY committed_at DESC;
```

Record a snapshot ID and run a time-travel query using that ID:

```sql
SELECT *
FROM local.lab.app_events VERSION AS OF <snapshot_id>;
```

Replace `<snapshot_id>` with a real value. The syntax is shown as a template, not literal SQL.

## Step 7: Apply a row-level change

```sql
UPDATE local.lab.app_events
SET source = 'web'
WHERE event_id = 1002;
```

Then inspect the latest snapshot and compare the current table with a historical snapshot.

## Step 8: Review metadata

Explore the table's `files`, `manifests`, and `snapshots` metadata tables:

```sql
SELECT * FROM local.lab.app_events.files;
SELECT * FROM local.lab.app_events.manifests;
SELECT * FROM local.lab.app_events.snapshots;
```

## Step 9: Write a short operational plan

Document:
- How frequently data arrives.
- Whether the workload needs append, merge, or delete.
- What partition strategy is appropriate.
- How long snapshots should be retained.
- When compaction should run.
- Which engines need read or write access.
- How you will detect duplicate ingestion and commit conflicts.

## Stretch exercises

1. Create a staging table and use `MERGE INTO` to upsert records.
2. Compare daily partitioning with an unpartitioned table for your query workload.
3. Add a new partition field and observe how old and new files coexist.
4. Run a file rewrite procedure on a disposable table.
5. Test two concurrent writers and document conflict behavior.
6. Design a migration plan for a legacy Parquet dataset.

## Completion criteria

You should be able to explain how the catalog locates the table, how metadata points to data files, why a write creates a snapshot, and how Iceberg supports schema and partition evolution without making every query depend on the physical directory layout.

## Further reading

- [Apache Iceberg documentation](https://iceberg.apache.org/docs/latest/)
- [Spark getting started](https://iceberg.apache.org/docs/latest/spark-getting-started/)
- [Iceberg specification](https://iceberg.apache.org/spec/)
