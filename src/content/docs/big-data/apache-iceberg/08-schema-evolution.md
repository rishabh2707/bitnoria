---
title: Schema Evolution in Iceberg
description: Safely add, drop, rename, and update columns using Iceberg schema evolution.
---

Analytical datasets evolve. New business requirements introduce fields, old fields become obsolete, and names or types sometimes need to change.

Iceberg tracks schema fields using unique field IDs. This is important because a field's identity is not defined only by its current name or physical position.

## Add a column

```sql
ALTER TABLE local.demo.customers
ADD COLUMNS (loyalty_tier STRING);
```

Existing rows will read the new field as `NULL` unless a default or another supported mechanism supplies a value.

## Rename a column

```sql
ALTER TABLE local.demo.customers
RENAME COLUMN customer_name TO full_name;
```

A rename changes the field name while preserving the field's identity.

## Drop a column

```sql
ALTER TABLE local.demo.customers
DROP COLUMN loyalty_tier;
```

Dropping a column changes the current schema. Historical snapshots may still represent earlier schemas, subject to retention and engine support.

## Widen a type

Iceberg supports certain safe type promotions. The exact allowed promotions depend on the Iceberg type system and engine integration. Consult the schema evolution documentation before applying a type change.

## Why field IDs matter

Consider a Parquet dataset where different files were written at different times. If a system relies only on column position, a reordered schema can cause incorrect interpretation. Iceberg's field IDs provide a stable identity across supported schema changes.

## Schema evolution is not data cleansing

Adding a new field does not automatically populate historical records with correct business values. Renaming a column does not validate upstream producers. Schema evolution preserves table semantics; data quality remains an application responsibility.

## Production checklist

- Confirm all consuming engines support the schema change.
- Check downstream SQL and application contracts.
- Validate type promotion rules.
- Test historical reads across the change.
- Coordinate schema changes with producers and consumers.

**Next:** [Partitioning and partition evolution](../09-partitioning/).

## Official documentation

- [Schema evolution](https://iceberg.apache.org/docs/latest/evolution/)
- [Spark DDL](https://iceberg.apache.org/docs/latest/spark-ddl/)
