---
title: Row-Level Operations in Iceberg
description: Understand DELETE, UPDATE, and MERGE operations and the role of delete files.
---

Data lakes traditionally favored append-oriented workloads. Modern analytical applications also need to correct records, remove data, and apply incremental changes.

Iceberg supports row-level operations through compatible compute engines. In Spark, common SQL operations include `DELETE`, `UPDATE`, and `MERGE INTO`.

## Delete rows

```sql
DELETE FROM local.demo.customers
WHERE country = 'CA';
```

## Update rows

```sql
UPDATE local.demo.customers
SET country = 'IN'
WHERE customer_id = 5;
```

## Merge incremental changes

Assume `local.demo.customer_updates` contains the latest state for a set of customer IDs:

```sql
MERGE INTO local.demo.customers AS target
USING local.demo.customer_updates AS source
ON target.customer_id = source.customer_id
WHEN MATCHED THEN
  UPDATE SET
    target.full_name = source.full_name,
    target.country = source.country
WHEN NOT MATCHED THEN
  INSERT (customer_id, full_name, country)
  VALUES (source.customer_id, source.full_name, source.country);
```

This is a common upsert pattern for change-data-capture pipelines.

## How are deletes represented?

Depending on the table format version, engine, and configured delete mode, Iceberg can represent row-level deletes using:
- **Copy-on-write:** rewrite affected data files without the deleted rows.
- **Merge-on-read:** write delete files that are applied when data is read or during later compaction.

The trade-off is between write cost and read cost. Copy-on-write can make reads simpler but may rewrite more data. Merge-on-read can reduce write amplification for some workloads but requires readers to apply delete information.

## Choosing a strategy

Evaluate:
- Frequency and size of updates/deletes.
- Query latency requirements.
- Compaction capacity.
- Engine support for the selected delete mode.
- Data file size and partition layout.

## Idempotency and CDC

A reliable CDC pipeline should define:
- A stable primary/business key.
- Event ordering and late-arriving event behavior.
- Duplicate delivery handling.
- Conflict resolution for concurrent updates.
- Replay and backfill behavior.

Iceberg provides table-level primitives; the application still needs a correct CDC contract.

**Next:** [Maintenance and performance](../12-maintenance-and-performance/).

## Official documentation

- [Spark writes](https://iceberg.apache.org/docs/latest/spark-writes/)
- [Spark queries](https://iceberg.apache.org/docs/latest/spark-queries/)
- [Table configuration](https://iceberg.apache.org/docs/latest/configuration/)
