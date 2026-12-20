---
title: Creating and Managing Iceberg Tables
description: Learn common Spark SQL DDL operations for Iceberg tables.
---

Iceberg integrates with Spark SQL's DataSource V2 interfaces. Tables are created with `USING iceberg` and are managed through a configured Iceberg catalog.

## Create a table

```sql
CREATE TABLE local.demo.events (
  event_id BIGINT,
  event_type STRING,
  event_time TIMESTAMP,
  source STRING
)
USING iceberg;
```

## Create a partitioned table

Iceberg supports transform-based partitioning. For example:

```sql
CREATE TABLE local.demo.events_by_day (
  event_id BIGINT,
  event_type STRING,
  event_time TIMESTAMP,
  source STRING
)
USING iceberg
PARTITIONED BY (days(event_time));
```

The partition transform is based on the `event_time` column. Users do not need to add and maintain a separate date column just to make the partition layout work.

## Create a table from a query

```sql
CREATE TABLE local.demo.mobile_events
USING iceberg
AS
SELECT *
FROM local.demo.events
WHERE source = 'mobile';
```

CTAS atomicity and behavior can depend on the catalog implementation. Check the Spark DDL documentation for the catalog-specific caveats.

## Alter table properties

```sql
ALTER TABLE local.demo.events
SET TBLPROPERTIES (
  'write.format.default' = 'parquet'
);
```

Only set properties after understanding their scope and defaults. Some settings are engine-specific or version-specific.

## Rename a column

```sql
ALTER TABLE local.demo.events
RENAME COLUMN event_type TO event_name;
```

Iceberg tracks schema field IDs, allowing supported renames without treating the renamed field as an unrelated column.

## Drop a table

```sql
DROP TABLE local.demo.events;
```

Dropping a table removes its catalog registration and may have data-deletion implications depending on catalog, table, and engine behavior. Understand the catalog's semantics and verify backups before dropping production tables.

## Useful DDL checklist

- Use fully qualified table names when multiple catalogs exist.
- Make partition transforms intentional and workload-driven.
- Set table properties explicitly only when needed.
- Test DDL against the actual catalog implementation.
- Treat destructive operations as production changes.

**Next:** [Reading and writing data](../07-reading-and-writing/).

## Official documentation

- [Spark DDL](https://iceberg.apache.org/docs/latest/spark-ddl/)
- [Table configuration](https://iceberg.apache.org/docs/latest/configuration/)
