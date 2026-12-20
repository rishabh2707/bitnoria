---
title: Getting Started with Iceberg and Spark
description: Configure a local Spark environment with an Iceberg runtime and a Hadoop-backed development catalog.
---

This lesson creates a local learning environment. The example uses a Hadoop-backed catalog and a local warehouse directory to avoid requiring a cloud account.

## Version compatibility first

The Iceberg Spark runtime artifact must match:
- Your Spark version.
- Your Scala binary version.
- The Iceberg release you intend to use.

The official documentation currently lists Iceberg 1.12.0 as the latest release. Check the official getting-started page for the current artifact coordinate before running the example.

## Example Spark SQL launch

The following is an illustrative command for Spark 3.5 with Scala 2.12 and Iceberg 1.12.0. Verify that this combination is supported by the release compatibility matrix before use.

```bash
mkdir -p "$PWD/warehouse"

spark-sql \
  --packages org.apache.iceberg:iceberg-spark-runtime-3.5_2.12:1.12.0 \
  --conf spark.sql.extensions=org.apache.iceberg.spark.extensions.IcebergSparkSessionExtensions \
  --conf spark.sql.catalog.local=org.apache.iceberg.spark.SparkCatalog \
  --conf spark.sql.catalog.local.type=hadoop \
  --conf spark.sql.catalog.local.warehouse="$PWD/warehouse"
```

This configures a catalog named `local` and stores its tables under the `warehouse` directory.

## Create a namespace and table

```sql
CREATE NAMESPACE IF NOT EXISTS local.demo;

CREATE TABLE IF NOT EXISTS local.demo.customers (
  customer_id BIGINT,
  customer_name STRING,
  country STRING
)
USING iceberg;
```

## Insert sample records

```sql
INSERT INTO local.demo.customers VALUES
  (1, 'Asha', 'IN'),
  (2, 'Daniel', 'US'),
  (3, 'Mei', 'SG');
```

## Read the table

```sql
SELECT * FROM local.demo.customers;
```

## Inspect the table

```sql
DESCRIBE TABLE EXTENDED local.demo.customers;

SELECT * FROM local.demo.customers.snapshots;
```

## What did Spark do?

1. Spark resolved `local.demo.customers` through the configured catalog.
2. Iceberg loaded the table's current metadata.
3. The insert wrote data files and prepared new table metadata.
4. The catalog commit published the new table state.
5. The SELECT read from the committed snapshot.

## Common setup issues

- **NoSuchMethodError / ClassNotFoundException:** check Spark, Scala, and Iceberg runtime compatibility.
- **Catalog not found:** confirm the catalog name and class configuration.
- **Extensions not loaded:** confirm `spark.sql.extensions` is configured before the Spark session starts.
- **Permission denied:** verify filesystem permissions for the warehouse.
- **Package resolution fails:** check Maven connectivity and the exact artifact coordinate.

**Next:** [Creating and managing tables](../06-table-ddl/).

## Official documentation

- [Spark getting started](https://iceberg.apache.org/docs/latest/spark-getting-started/)
- [Spark configuration](https://iceberg.apache.org/docs/latest/spark-configuration/)
