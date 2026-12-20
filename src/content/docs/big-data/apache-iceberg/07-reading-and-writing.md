---
title: Reading and Writing Iceberg Data
description: Use Spark SQL and DataFrame APIs to append, overwrite, and query Iceberg tables.
---

After creating an Iceberg table, Spark can read and write it through SQL or the DataFrame API.

## Insert rows with SQL

```sql
INSERT INTO local.demo.customers VALUES
  (4, 'Noah', 'CA'),
  (5, 'Sara', 'IN');
```

## Insert from another table

```sql
INSERT INTO local.demo.customers
SELECT customer_id, customer_name, country
FROM local.demo.customer_staging
WHERE country IS NOT NULL;
```

## Read with SQL

```sql
SELECT country, COUNT(*) AS customer_count
FROM local.demo.customers
GROUP BY country;
```

## Append with the DataFrame V2 API

```scala
val incoming = spark.read
  .format("parquet")
  .load("/data/customer-batch")

incoming.writeTo("local.demo.customers").append()
```

The V2 `writeTo` API is the recommended DataFrame write approach in the Iceberg Spark documentation. Legacy write patterns may still be supported, but check the current guidance before adopting them.

## Overwrite data

An overwrite changes the table's visible state. Choose the overwrite semantics carefully: a dynamic partition overwrite and a predicate overwrite are not interchangeable in every situation.

For example, a SQL predicate overwrite:

```sql
INSERT OVERWRITE local.demo.customers
SELECT customer_id, customer_name, country
FROM local.demo.customer_staging
WHERE country = 'IN';
```

Understand the engine's overwrite behavior and test it with a disposable table before using it in a production pipeline.

## Read a table as a DataFrame

```scala
val customers = spark.table("local.demo.customers")
customers.show()
```

## Inspect snapshots after writes

```sql
SELECT
  committed_at,
  snapshot_id,
  parent_id,
  operation
FROM local.demo.customers.snapshots
ORDER BY committed_at DESC;
```

A successful write normally creates a new committed snapshot. The exact operation metadata depends on the write path.

## Operational recommendations

- Prefer append for immutable event ingestion where duplicates are handled upstream or explicitly.
- Make overwrite scope explicit.
- Use idempotency keys or deduplication logic where retries can repeat input.
- Monitor commit failures and retry behavior.
- Keep a record of the source batch or job run that produced each write.

**Next:** [Schema evolution](../08-schema-evolution/).

## Official documentation

- [Spark getting started](https://iceberg.apache.org/docs/latest/spark-getting-started/)
- [Spark writes](https://iceberg.apache.org/docs/latest/spark-writes/)
