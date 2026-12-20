---
title: Migrating Existing Tables to Iceberg
description: Plan a safe migration from Hive-style tables or existing data files to Iceberg.
---

Many organizations already have Hive tables or directories of Parquet, ORC, or Avro files. Migration to Iceberg should be treated as a data-platform change, not merely a metadata command.

## Start with an inventory

For each candidate table, capture:
- Table identifier and storage location.
- Schema and type compatibility.
- Partition columns and physical layout.
- Data formats and file counts.
- Writers, readers, and downstream dependencies.
- Required retention and recovery behavior.
- Catalog and engine versions.

## Migration approaches

Apache Iceberg documentation describes different approaches, including snapshotting an existing table, migrating a table, and adding files.

### Snapshot

A snapshot-style operation creates an Iceberg table that references existing data files while leaving the source table available. It is useful for testing and controlled reader cutover.

Because files may be shared, avoid destructive operations on the source table that could remove files still needed by the Iceberg table.

### Migrate

A migration operation replaces or transitions the source table into an Iceberg table. It may require stopping writers and coordinating catalog changes. The exact behavior and supported source formats depend on the engine and procedure.

### Add files

The `add_files` procedure can incorporate existing data files into an Iceberg table. Schema compatibility is critical; the procedure documentation warns that schema is not validated in all cases. Validate files before using this path.

## Example Spark procedure patterns

The following are illustrative. Confirm the exact procedure signature and supported source formats for your version.

```sql
-- Create an isolated Iceberg snapshot of a source table
CALL spark_catalog.system.snapshot(
  'legacy_db.orders',
  'iceberg_db.orders_test'
);
```

```sql
-- Migrate an eligible source table
CALL spark_catalog.system.migrate(
  table => 'legacy_db.orders'
);
```

## A safer migration plan

1. Inventory tables and dependencies.
2. Select a low-risk representative table.
3. Validate schema and file formats.
4. Create a test Iceberg table using a non-destructive approach.
5. Compare row counts, aggregates, and query results.
6. Test writes, schema evolution, and maintenance.
7. Plan a writer freeze or coordinated cutover if required.
8. Switch a limited set of readers.
9. Monitor correctness and performance.
10. Expand the migration and retain a rollback plan.

## Validation checklist

- Compare record counts and business aggregates.
- Validate null counts and key uniqueness expectations.
- Compare representative query results.
- Confirm partition pruning and query performance.
- Test time travel and maintenance procedures.
- Verify all production engines can read and write the migrated table.
- Document ownership, rollback, and support procedures.

**Next:** [Multi-engine architecture and production checklist](../15-multi-engine-and-production/).

## Official documentation

- [Table migration overview](https://iceberg.apache.org/docs/latest/table-migration/)
- [Spark procedures](https://iceberg.apache.org/docs/latest/spark-procedures/)
