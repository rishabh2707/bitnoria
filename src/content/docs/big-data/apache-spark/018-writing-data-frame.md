---
title: "Writing DataFrames in Apache Spark"
---

## Introduction

Apache Spark provides the `DataFrameWriter` API to write DataFrames into storage systems such as Parquet, CSV, JSON, and databases. Spark provides several options to control how data is written and organized. The important concepts are:

1. Save Modes
2. Partitioning (`partitionBy`)
3. Bucketing (`bucketBy`)
4. Writing Data into Multiple Partitions


## Save Modes

Save modes determine what Spark does when the output destination already exists.

| Mode | Description |
|---|---|
| `Append` | Adds new data to existing data. |
| `Overwrite` | Replaces existing data with new data. |
| `Ignore` | Skips writing if the destination already exists. |
| `ErrorIfExists` | Throws an exception if the destination exists. |

**Java example:**

```java
df.write()
    .mode(SaveMode.Overwrite)
    .parquet("/output/employees");
```

**When to use which?**

- `Append`: Incremental data ingestion.
- `Overwrite`: Full data refresh.
- `Ignore`: Avoid writing duplicate output to an existing destination.
- `ErrorIfExists`: Fail fast when accidental overwrites must be prevented.

## Partitioning (partitionBy)

### What is partitioning?

Partitioning divides a dataset into separate directories based on the values of one or more columns. For example, consider an employee dataset containing:

| ID | Name | Department |
|---|---|---|
| 1 | John | Engineering |
| 2 | Alice | HR |
| 3 | Bob | Engineering |
| 4 | David | Finance |

If we partition the dataset by `Department`, Spark creates separate directories for each department.

### Directory structure

```text
employees/
    Department=Engineering/
        part-00000.parquet
    Department=HR/
        part-00000.parquet
    Department=Finance/
        part-00000.parquet
```

### Java example

```java
df.write()
    .mode(SaveMode.Overwrite)
    .partitionBy("Department")
    .parquet("/output/employees");
```

### Why do we need partitioning?

- **Partition pruning:** Spark can skip irrelevant directories when filtering by partition columns.
- **Query performance:** Reduces the amount of data scanned for suitable queries.
- **Data organization:** Organizes large datasets into manageable directories.
- **Efficient reads:** Useful when queries frequently filter on partition columns.

### When should we use partitioning?

Use partitioning when:
- A dataset is large.
- Queries frequently filter on specific columns.
- Partition columns have a reasonable number of distinct values.
- Data is commonly accessed by date, region, department, or category.

**Avoid:** Partitioning by high-cardinality columns such as employee ID or transaction ID. This can create too many directories and small files.

## Multiple Column Partitioning

Spark supports partitioning by multiple columns. For example, partition employee data by `Department` and `Year`.

### Java example

```java
df.write()
    .mode(SaveMode.Overwrite)
    .partitionBy("Department", "Year")
    .parquet("/output/employees");
```

### Directory structure

```text
employees/
    Department=Engineering/
        Year=2025/
            part-00000.parquet
        Year=2026/
            part-00001.parquet

    Department=HR/
        Year=2025/
            part-00002.parquet
        Year=2026/
            part-00003.parquet
```

### How does it work?

1. Spark groups data based on the first partition column.
2. Within each directory, Spark creates subdirectories for the second partition column.
3. Data files are written inside the corresponding directories.

**Important:** Partitioning does not guarantee one file per partition directory. Multiple Spark tasks can write multiple files into the same directory.

## Bucketing (bucketBy)

### What is bucketing?

Bucketing distributes records into a predefined number of buckets using a hash function applied to one or more columns. Unlike partitioning, bucketing does not create directories for every distinct column value. For example, distribute employee records into 4 buckets based on `Department`.

### Java example

```java
df.write()
    .mode(SaveMode.Overwrite)
    .bucketBy(4, "Department")
    .sortBy("Department")
    .saveAsTable("employees_bucketed");
```

### How does it work?

1. Spark applies a hash function to the bucketing column.
2. The hash value determines the bucket number.
3. Records with the same bucketing key are assigned to the same bucket.
4. Data is distributed across the configured number of buckets.

### Directory structure

```text
employees_bucketed/
    part-00000-....parquet
    part-00001-....parquet
    part-00002-....parquet
    part-00003-....parquet
```

The actual file names and physical layout are managed by Spark.

### Why do we need bucketing?

- **Join optimization:** Can reduce shuffle during suitable joins when both sides have compatible bucketing.
- **Data distribution:** Distributes records across a fixed number of buckets.
- **Sorting:** Supports sorting data within buckets using `sortBy`.
- **Query optimization:** Can improve certain joins and aggregations.

### When should we use bucketing?

Use bucketing when:
- Large datasets frequently participate in joins.
- Join columns have suitable data distribution.
- You know the expected number of buckets.
- The datasets are reused across multiple queries.

**Important:** `bucketBy()` is used with `saveAsTable()`. It is not a replacement for `partitionBy()` when writing ordinary path-based Parquet datasets.

## Partitioning vs Bucketing

| Feature | Partitioning | Bucketing |
|---|---|---|
| API | `partitionBy()` | `bucketBy()` |
| Organization | Directory-based | Hash-based buckets |
| Distribution | Based on column values | Based on hash function |
| Number of directories | Depends on distinct values | Not created per bucket |
| Number of buckets | Not applicable | Configurable |
| Best suited for | Filter-heavy queries | Join-heavy workloads |
| High-cardinality columns | Can cause excessive directories | Can distribute values across buckets |

### Simple example

- Partitioning by `Department`: Creates separate directories for Engineering, HR, and Finance.
- Bucketing by `Department`: Distributes records into a fixed number of hash buckets based on Department.

## Writing Data into Multiple Partitions

Spark uses distributed execution to write data from multiple partitions in parallel. There are two important concepts to understand:

### A. repartition()

`repartition()` changes the number of Spark execution partitions and redistributes data across them.

```java
df.repartition(4)
    .write()
    .mode(SaveMode.Overwrite)
    .parquet("/output/employees");
```

This creates four Spark partitions before writing. Each non-empty task partition can produce an output file.

### B. partitionBy()

`partitionBy()` organizes the output into directory structures based on column values.

```java
df.write()
    .mode(SaveMode.Overwrite)
    .partitionBy("Department")
    .parquet("/output/employees");
```

### Difference between repartition() and partitionBy()

| Feature | repartition() | partitionBy() |
|---|---|---|
| Purpose | Redistributes execution data | Organizes output directories |
| Changes Spark partitions | Yes | Does not directly specify their number |
| Creates directories | No | Yes |
| Main use | Parallelism and distribution | Query pruning and data organization |

### Combining both

You can combine `repartition()` and `partitionBy()`.

```java
df.repartition(4)
    .write()
    .mode(SaveMode.Overwrite)
    .partitionBy("Department")
    .parquet("/output/employees");
```

Here:
- `repartition(4)` redistributes the DataFrame into four Spark partitions.
- `partitionBy("Department")` organizes the output into department-specific directories.

**Note:** Four Spark partitions do not necessarily mean four output files overall. The number of output files depends on how the data is distributed across the output partition columns and tasks.

## Summary

| Concept | Primary Purpose |
|---|---|
| Save Modes | Control existing output behavior |
| `partitionBy()` | Organize data into directories |
| `bucketBy()` | Distribute data into hash buckets |
| `repartition()` | Control Spark execution partitioning |
| `sortBy()` | Sort records within buckets |

## Key Takeaways

- Use **Save Modes** to control how existing output data is handled.
- Use **Partitioning** when queries frequently filter on specific columns.
- Use **Bucketing** for suitable join-heavy workloads.
- Use **repartition()** to control data distribution and parallelism.
- Use **partitionBy()** and **repartition()** together when output organization and execution distribution both matter.
- Avoid excessive partitioning because it can create small files and directory overhead.